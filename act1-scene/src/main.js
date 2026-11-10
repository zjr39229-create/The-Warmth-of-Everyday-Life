import * as THREE from 'three';
import { CFG } from './config.js';
import { env } from './env.js';
import { Engine } from './render/engine.js';
import { Post } from './render/post.js';
import { Sky } from './render/sky.js';
import { Dust } from './render/particles.js';
import { World } from './world/stream.js';
import { Player } from './player.js';
import { Input } from './input.js';
import { UI } from './ui.js';
import { PhoneLayer } from './phone/PhoneLayer.js';
import { ScreenOverlay } from './phone/ScreenOverlay.js';
import { mountPhoneUI } from './phone/ui/mount.js';
import { story } from './phone/story.js';
import { Outro } from './phone/outro.js';
import { Beacon } from './world/beacon.js';
import { Narrative } from './phone/narrative.js';
import { messages } from './phone/messages.js';

const params = new URLSearchParams(location.search);
const DEBUG = params.get('debug') === '1';

// ---------------------------------------------------------------------------
// boot
// ---------------------------------------------------------------------------
const canvas = document.getElementById('view');
const engine = new Engine(canvas);
const post = new Post(engine.renderer);
engine.post = post;
post.resize(engine.internalWidth, engine.internalHeight);

const sky = new Sky(engine.renderer);
sky.update(env.state, 0, true);
engine.scene.background = sky.rt.texture;
engine.scene.backgroundIntensity = 1;

const dust = new Dust(engine.renderer, engine.scene);
dust.setViewportHeight(engine.internalHeight);
window.addEventListener('resize', () => dust.setViewportHeight(engine.internalHeight));

const world = new World(engine.scene);
const player = new Player(engine.camera, world);
const input = new Input(canvas);

// 出生：四层教室内部，第 3/4 排之间的过道、靠窗一侧，面朝讲台（西）。
// 尺寸依据（rooms.js + props.js）：
//   第 3 排椅子碰撞盒到 x = 12.17，第 4 排桌子从 x = 13.68 开始 → 过道 1.51m 宽
//   玩家半径 0.45，所以 x 的可站区间是 [12.62, 13.23]，取正中 12.92
//   z = 20.8：B 区桌阵中部，靠近窗户那面（+Z）
// 注意：这条过道沿 Z 延伸，所以朝西（讲台）走会被前排名椅子挡住，横向移动是通畅的。
const SPAWN = { cx: 0, cz: 0, f: 4, xOff: 0.92, zOff: 8.8, yaw: Math.PI / 2, pitch: -0.55 };
player.setPose(
  (SPAWN.cx + 0.5) * CFG.chunk + SPAWN.xOff,
  SPAWN.f * CFG.floorH,
  (SPAWN.cz + 0.5) * CFG.chunk + SPAWN.zOff,
  SPAWN.yaw,
  SPAWN.pitch
);

// 手机图层：独立 canvas + 独立渲染器，挂在相机下（手持）
const phone = params.get('phone') === '0' ? null : new PhoneLayer(engine.camera);
if (phone) phone.input = input; // 玩手机模式要能释放 / 重新获取指针锁
// 入场时手机是收起来的：等抬头动画结束再"替玩家按一下 Q"弹出来
if (phone) { phone.setRaise(0); phone.raise = 0; }
// 屏幕 DOM 贴合层（S4）：每帧把界面用单应矩阵贴到屏幕四角
const screenUI = phone && params.get('screen') !== '0' ? new ScreenOverlay(phone) : null;
// 把 QQ 界面挂进屏幕容器（?screen=test 时容器不存在，挂到测试图上会报错）
if (screenUI && screenUI.ui) mountPhoneUI(screenUI.ui);
// S7：电量归零后的黑场转场（结束时可跳到第二幕）
const outro = new Outro({ phone, post, screenUI });
// 目标光点 + 剧情链
const beacon = new Beacon(engine.scene);
const narrative = new Narrative({ story, phone, player, input, beacon, camera: engine.camera });
window.addEventListener('resize', () => { if (phone) phone.resize(); if (screenUI) screenUI.update(); });

// 开场镜头：低头看手机 → 三秒内缓慢抬起头，露出教室。
// 用 lookOverride 走脚本，期间不响应鼠标；结束时交还。
let introT = -1;
let introStart = 0;
// 落点 -0.30（约 -17°）：比玩手机模式的进入阈值 -15° 更低，
// 所以入场动画结束后可以直接按 E 进玩手机，不需要再低头。
const INTRO_PITCH = -0.3;
function beginIntro() {
  if (introT >= 0) return;
  introT = 0; // 0 = 等淡入完成，1 = 抬头动画进行中
  introStart = performance.now();
}

const ui = new UI({ onStart: beginIntro });

input.enabled = true;
input.onLockChange = (locked) => ui.setLocked(locked);
input.onFirstInteract = () => { };

document.getElementById('enterBtn').addEventListener('click', () => {
  ui.started = true;
  input.lock();
});
document.getElementById('start').addEventListener('click', () => {
  if (!ui.started) return;
  input.lock();
});
// after Esc (pointer unlocked) clicking the canvas resumes walking
canvas.addEventListener('click', () => {
  if (ui.started && !input.locked) input.lock();
});

// debug params
if (DEBUG) document.body.classList.add('debug');
const debugEl = document.getElementById('debug');

// ---------------------------------------------------------------------------
// main loop
// ---------------------------------------------------------------------------
let last = performance.now();
let time = 0;
let frames = 0;
let booted = false;
let startShown = false;
let bootStart = performance.now();
let lastChunkCount = -1;
const perf = { frames: [], fps: 0, avgMs: 0 };
const cpu = { world: 0, player: 0, lights: 0, post: 0, frame: 0 };
let lightTick = 0;

// 走廊灯光引导：和目标光点同一层时，朝光点那一侧的灯调亮、背离那侧调暗。
// 每个区块有独立的 lampMaterial（MeshBasicMaterial），所以只能在 24m 的区块粒度上做分段变化。
// 注意：黄昏时走廊灯是关着的，这个效果主要在入夜后（电量低、以及一楼）才看得出来。
const LAMP_GAIN_AHEAD = 2.5; // 朝向光点的区块：+150%
function applyLampGuide(dt = 0.016) {
  const step = Math.min(dt, 0.1);
  const b = narrative.currentBeat;
  // 寻找阶段（0）和最后一段（2）都生效
  if (!b || (narrative.state !== 0 && narrative.state !== 2)) return;
  const pf = Math.round(player.pos.y / CFG.floorH);
  if (b.floor !== pf) return; // 跨层不生效
  const dir = Math.sign(beacon.pos.x - player.pos.x);
  if (!dir) return;
  const half = CFG.chunk / 2;
  for (const rec of world.chunks.values()) {
    const m = rec.lampMaterial;
    if (!m) continue;
    const cx = (rec.cx + 0.5) * CFG.chunk;
    // 按区块的"近边/远边"判断位置关系，而不是按中心：
    //   整块在身后 → 渐灭；玩家正在里面 → 正常亮度；整块在前方 → 提亮
    const dNear = (cx - half - player.pos.x) * dir;
    const dFar = (cx + half - player.pos.x) * dir;
    let target;
    if (dFar < 0) target = Math.max(0, 1 + dFar / 12); // 整块在身后：12 米内渐灭到 0
    else if (dNear <= 0) target = 1; // 玩家就在这一块：恢复正常亮度
    else target = 1 + (LAMP_GAIN_AHEAD - 1) * Math.min(1, dNear / 30); // 前方：渐亮
    if (rec.guide === undefined) rec.guide = target;
    rec.guide += (target - rec.guide) * (1 - Math.exp(-6 * step));
    // 直接写亮度，绕过 26m 传感器：传感器只让身边的灯亮（基础亮度 6%），
    // 引导如果只乘在这 6% 上，两侧看起来会一样暗 —— 这就是之前"没做进去"的原因。
    m.color.copy(env.state.lampColor).multiplyScalar(rec.guide);
  }
}

const _clock = null; // kept for reference; the loop uses performance.now()

function tick() {
  const now = performance.now();
  let dt = (now - last) / 1000;
  last = now;
  if (dt > 0.1) dt = 0.1;
  time += dt;

  // world streaming
  const tA = performance.now();
  world.update(player.pos.x, player.pos.y, player.pos.z);
  applyLampGuide(dt);
  if (world.chunks.size !== lastChunkCount || world.stats.lastBuilt > 0) {
    engine.shadowDirty = true;
    lastChunkCount = world.chunks.size;
    world.stats.lastBuilt = 0;
  }
  const tB = performance.now();
  // 开场镜头：先等淡入完成（否则抬头动画和黑场重叠，看不到"清晰的视角"），
  // 再抬头；抬头结束的瞬间弹出手机。
  if (introT === 0) {
    // 淡入完成再开始抬头；60 秒还没淡完就直接开始，避免卡死
    if (post.fade > 0.95 || performance.now() - introStart > 3000) {
      introT = 1;
      introStart = performance.now();
      player.lookOverride = { yaw: SPAWN.yaw, pitch: INTRO_PITCH, rate: 1.9 };
    }
  } else if (introT > 0) {
    const el = (performance.now() - introStart) / 1000;
    const arrived = Math.abs(player.pitch - INTRO_PITCH) < 0.06;
    if ((el > 1.6 && arrived) || el > 4) {
      // 兜底：极低帧率下缓动没跑完，直接把角度钉到落点，
      // 保证进场结束后一定停在「可以直接按 E」的位置
      if (!arrived) player.pitch = INTRO_PITCH;
      player.targetPitch = INTRO_PITCH;
      introT = -1;
      if (player.lookOverride) player.lookOverride = null;
      // 抬头结束的瞬间把手机弹出来（等价于玩家按 Q），景深随即把背景糊掉
      if (phone) phone.raiseTarget = 1;
      // 键盘同一时刻解禁：手机弹出 = 鼠标可用 = 键盘可用
      input.keysEnabled = true;
    }
  }
  // 手机必须在 player 之前更新：它要设置 player.pitchLimit
  if (phone) phone.update(dt, player);
  // 未确认消息只影响视野，不影响移动速度
  player.speedScale = 1;
  player.update(dt, input);
  const tC = performance.now();

  // 消息调度：过场期间暂停推送
  messages.update(dt, { paused: narrative.state === 1 });
  // 未确认消息 → 视野椭圆（平滑过渡，不要瞬间收缩/放开）
  const wantFocus = story.visionRadius;
  post.focus += (wantFocus - post.focus) * (1 - Math.exp(-2.2 * dt));
  // 电量 10% 以下：画面量化成 4 档，越接近 0 越强
  post.binary = story.battery < 10 ? Math.min(1, (10 - story.battery) / 8) : 0;

  // 剧情链：电量报警开始第一段，之后靠光点推进
  story.floor = [15, 10, 4][narrative.beat] ?? 0;
  narrative.maybeStart(dt);
  narrative.update(dt);
  // 亮场景（黄昏白墙）→ 冷白光点 + 重暗边；暗场景 → 金色光点
  const bright = Math.min(1, Math.max(0, (env.elevation + 3) / 10));
  beacon.update(dt, engine.camera, bright);

  // S6：故事时钟。电量是唯一的时间压力，同时驱动昼夜。
  // ?sun=manual 时保留太阳滑杆调试（不接管 env）。
  story.update(dt, {
    using: phone ? phone._use > 0.5 : false,
    walking: Math.hypot(player.vel.x, player.vel.z) > 0.4,
  });
  if (params.get('sun') !== 'manual' && !story.dead) {
    const want = story.sunT;
    if (Math.abs(want - env.sunT) > 0.0006) env.setT(want);
  }

  // S7：电量归零 → 黑场转场。
  // 下一幕地址：?next=... 或宿主页面提前设置的 window.__ACT1_END_URL
  if (story.dead && !outro.started) {
    outro.start(params.get('next') || window.__ACT1_END_URL || null);
  }
  outro.update(dt);

  // S3：手机跟着场景光照走，并把景深对焦拉到手机上
  // 手持和玩手机用两档景深：手持稍弱（还看得清路），玩手机加深（背景彻底糊掉）
  if (phone) {
    phone.tintLight(env.state);
    const pr = phone.raise;   // 举起程度
    const pu = phone._use;    // 玩手机程度
    post.dof.focusDistance = 5.0 + (phone.focusDistance - 5.0) * pr;
    post.dof.strength = 0.008 + 0.003 * pr + 0.009 * pu;
    post.dof.maxCoc = 0.007 + 0.002 * pr + 0.005 * pu;
  }

  // environment / lights (light pools refresh a few times per second, not each frame)
  engine.syncEnvLighting(player.pos, env.state);
  if ((lightTick++ % 3) === 0) {
    engine.updateWindowLights(world, player.pos);
    engine.updateLampPool(world, player.pos);
  }
  engine.updateInteriorFill(engine.camera, player.pos, env.state);
  sky.update(env.state, time);
  dust.update(engine.camera, dt, env.state);
  if (engine.scene.background !== sky.rt.texture) engine.scene.background = sky.rt.texture;
  const tD = performance.now();

  // render
  post.render(engine.scene, engine.camera, dt, engine);
  if (phone) phone.render();
  if (screenUI) screenUI.update();
  const tE = performance.now();
  cpu.world += (tB - tA - cpu.world) * 0.05;
  cpu.player += (tC - tB - cpu.player) * 0.05;
  cpu.lights += (tD - tC - cpu.lights) * 0.05;
  cpu.post += (tE - tD - cpu.post) * 0.05;
  cpu.frame += (tE - tA - cpu.frame) * 0.05;
  frames++;

  // frame stats
  if (frames > 30) {
    perf.frames.push(dt * 1000);
    if (perf.frames.length > 120) perf.frames.shift();
    const avg = perf.frames.reduce((a, b) => a + b, 0) / perf.frames.length;
    perf.avgMs = avg;
    perf.fps = 1000 / avg;
  }

  // boot sequence
  if (!booted && frames > 2 && world.pending() < 90) {
    booted = true;
    ui.hideBoot();
    setTimeout(() => ui.showStartOverlay(), 250);
    startShown = true;
  }
  if (!booted && now - bootStart > 9000) {
    booted = true;
    ui.hideBoot();
    ui.showStartOverlay();
  }

  if (DEBUG && frames % 20 === 0) {
    const info = engine.renderer.info;
    debugEl.textContent =
      `fps ${perf.fps.toFixed(1)}  ms ${perf.avgMs.toFixed(2)}\n` +
      `res ${post.width}x${post.height}  css ${window.innerWidth}x${window.innerHeight}\n` +
      `calls ${info.render.calls}  tris ${(info.render.triangles / 1000).toFixed(0)}k\n` +
      `chunks ${world.numChunks()} pending ${world.pending()}\n` +
      `pos ${player.pos.x.toFixed(1)}, ${player.pos.y.toFixed(1)}, ${player.pos.z.toFixed(1)}  floor ${player.floor ?? '-'}\n` +
      `elev ${env.elevation.toFixed(1)}  lamp ${env.state.lampPower.toFixed(2)}\n` +
      (phone
        ? `phone ${phone.ready ? 'ok' : phone.error ? 'ERR' : 'loading'}  tris ${(phone.triangles / 1000).toFixed(1)}k  raise ${phone.raise.toFixed(2)}  use ${phone._use.toFixed(2)}${phone._using ? '(E)' : ''}  E:${phone._canUse ? 'ready' : '--'}  spd ${(player.speedScale ?? 1).toFixed(2)}`
        : 'phone off');
  }

  requestAnimationFrame(tick);
}

// ---------------------------------------------------------------------------
// test / capture API
// ---------------------------------------------------------------------------
window.__TEST = {
  get ready() { return true; },
  get frames() { return frames; },
  get story() { return story; },
  get input() { return input; },
  get narrative() { return narrative; },
  get beacon() { return beacon; },
  get messages() { return messages; },
  get env() { return env; },
  get booted() { return booted; },
  get world() { return world; },
  get player() { return player; },
  get post() { return post; },
  get engine() { return engine; },
  get phone() { return phone; },
  setSun(t) { env.setT(t); sky.update(env.state, time, true); },
  setPose(x, y, z, yaw, pitch) {
    player.setPose(x, y, z, yaw ?? player.yaw, pitch ?? player.pitch);
  },
  teleport(cx, cz, f, yaw = -Math.PI / 2, pitch = 0.01, dx = 0, dz = 0) {
    const x = (cx + 0.5) * CFG.chunk + dx;
    const z = (cz + 0.5) * CFG.chunk + dz;
    const y = f * CFG.floorH;
    player.setPose(x, y, z, yaw, pitch);
  },
  lookAt(x, y, z) {
    const dx = x - player.pos.x, dy = y - (player.feet + player.eyeHeight), dz = z - player.pos.z;
    const yaw = Math.atan2(-dx, -dz);
    const pitch = Math.atan2(dy, Math.hypot(dx, dz));
    player.setPose(player.pos.x, player.feet, player.pos.z, yaw, pitch);
  },
  /** teleport into the nearest loaded chunk of a given world type */
  gotoType(type, inset = 0.5) {
    let best = null;
    for (const rec of world.chunks.values()) {
      if (rec.type !== type) continue;
      const dx = rec.wx - player.pos.x, dz = rec.wz - player.pos.z;
      const d = dx * dx + dz * dz;
      if (!best || d < best.d) best = { rec, d };
    }
    if (!best) return null;
    const r = best.rec;
    player.setPose(r.wx + inset, r.f * CFG.floorH, r.wz, -Math.PI / 2, 0.01);
    return { cx: r.cx, cz: r.cz, f: r.f, type: r.type };
  },
  typesAround() {
    const m = {};
    for (const rec of world.chunks.values()) m[rec.type] = (m[rec.type] || 0) + 1;
    return m;
  },
  chunkInfo(cx, cz, f) {
    const rec = world.chunks.get(cx + ',' + cz + ',' + f);
    return rec ? { type: rec.type, cx, cz, f, genMs: rec.genMs, windows: rec.windows.length, fixtures: rec.fixtures.length } : null;
  },
  freezeHandheld(b) { player.frozenHandheld = b; },
  setViewMode(m) { post.finalMat.uniforms.uViewMode.value = m; },
  setFogEnabled(b) { post.fogEnabled = !!b; },
  // raycast into the merged world meshes (for debugging geometry, in page)
  pick(px, py) {
    const ndc = new THREE.Vector2((px / window.innerWidth) * 2 - 1, -(py / window.innerHeight) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, engine.camera);
    const meshes = [];
    for (const rec of world.chunks.values()) {
      if (rec.meshes) for (const m of rec.meshes) meshes.push(m);
    }
    const hits = ray.intersectObjects(meshes, false);
    if (!hits.length) return null;
    const h = hits[0];
    return {
      x: +h.point.x.toFixed(2), y: +h.point.y.toFixed(2), z: +h.point.z.toFixed(2),
      d: +h.distance.toFixed(2),
      mat: (h.object.material && h.object.material.name) || null,
      n: h.face ? [+h.face.normal.x.toFixed(2), +h.face.normal.y.toFixed(2), +h.face.normal.z.toFixed(2)] : null,
    };
  },
  setLook(o = {}) {
    if (o.exposure !== undefined) post.exposureScale = o.exposure;
    if (o.fogSigma !== undefined) post.fog.sigmaScale = o.fogSigma;
    if (o.fogSun !== undefined) post.fog.sunScale = o.fogSun;
    if (o.fogAmb !== undefined) post.fog.ambScale = o.fogAmb;
    if (o.lamp !== undefined) engine.lampScale = o.lamp;
    if (o.rect !== undefined) engine.rectScale = o.rect;
    if (o.gi !== undefined) post.giEnabled = !!o.gi;
    if (o.giAmount !== undefined) post.giAmount = o.giAmount;
    if (o.aoAmount !== undefined) post.aoAmount = o.aoAmount;
    if (o.grain !== undefined) post.grain = o.grain;
    if (o.vignette !== undefined) post.vignette = o.vignette;
    if (o.sat !== undefined) post.satScale = o.sat;
    if (o.hemi !== undefined) engine.hemiScale = o.hemi;
    if (o.bloom !== undefined) post.bloomEnabled = !!o.bloom;
    if (o.bloomStrength !== undefined) post.bloomStrength = o.bloomStrength;
    if (o.bloomThreshold !== undefined) post.bloom.setThreshold(o.bloomThreshold);
    if (o.auto !== undefined) post.finalMat.uniforms.uAutoStrength.value = o.auto;
    if (o.autoMin !== undefined) post.exposure.minExposure = o.autoMin;
    if (o.autoMax !== undefined) post.exposure.maxExposure = o.autoMax;
    if (o.sun !== undefined) engine.sunScale = o.sun;
  },
  hideUI() {
    for (const id of ['start', 'sun', 'boot']) {
      const el = document.getElementById(id);
      if (el) { el.style.display = 'none'; }
    }
  },
  showUI() {
    for (const id of ['start', 'sun', 'boot']) {
      const el = document.getElementById(id);
      if (el) { el.style.display = ''; }
    }
  },
  skipFade() { post.fade = 1; },
  resetPerf() { perf.frames.length = 0; },
  getPerf() {
    return {
      fps: perf.fps, avgMs: perf.avgMs,
      internal: [post.width, post.height], css: [window.innerWidth, window.innerHeight],
      calls: post.stats ? post.stats.calls : 0,
      triangles: post.stats ? post.stats.triangles : 0,
      chunks: world.numChunks(), pending: world.pending(),
      types: countTypes(world),
      player: { x: player.pos.x, y: player.feet, z: player.pos.z, yaw: player.yaw, pitch: player.pitch },
      elev: env.elevation,
      gpu: post.profiler ? post.profiler.stats : {},
      cpu: { world: +cpu.world.toFixed(2), player: +cpu.player.toFixed(2), lights: +cpu.lights.toFixed(2), post: +cpu.post.toFixed(2), frame: +cpu.frame.toFixed(2) },
    };
  },
  async waitFrames(n) {
    const start = frames;
    await new Promise((resolve) => {
      const check = () => (frames - start >= n ? resolve() : requestAnimationFrame(check));
      check();
    });
  },
  async waitChunks(maxFrames = 400) {
    let n = 0;
    while ((world.pending() > 0 || world.numChunks() < 100) && n < maxFrames) {
      await new Promise((r) => requestAnimationFrame(r));
      n++;
    }
    return { frames: n, chunks: world.numChunks(), pending: world.pending() };
  },
};

function countTypes(w) {
  const m = {};
  for (const rec of w.chunks.values()) m[rec.type] = (m[rec.type] || 0) + 1;
  return m;
}

// start!
ui.showStartOverlay();
requestAnimationFrame(tick);
window.__READY = true;
