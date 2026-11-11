// 第二幕运行时 —— 只做接线，具体逻辑在 core / gfx / scene / play 里。
// 扩展方式：
//   加资产   → props.json 加一条
//   加节奏   → CONFIG.eat / CONFIG.ending 改数据
//   加转场   → CONFIG.ending.steps 加一步，或 director.register 新 type
//   加通道   → CONFIG.clarity 加一行，stage.frame 自动应用
import * as THREE from 'three';
import { CONFIG, RIG, UP, EYE0, F0, V3, postureEye, applyOverrides } from './core/config.js';
import { on, emit, EVENTS } from './core/bus.js';
import { View, Stage } from './gfx/stage.js';
import { makeSteamMaterial } from './gfx/materials.js';
import { Layout } from './scene/layout.js';
import { BinNoodles } from './scene/noodles.js';
import { bakeCylinderShadow } from './scene/shadow.js';
import { Director, installDefaultSteps } from './play/director.js';
import { runDemo } from './play/demo.js';
import { createAudio } from './audio/index.js';

// ---------------------------------------------------------------- 上下文
const canvas = document.getElementById('c');
const hud = document.getElementById('hud');
const promptEl = document.getElementById('prompt');
const washEl = document.getElementById('wash');
const vigEl = document.getElementById('vig');

applyOverrides();

const QS = new URLSearchParams(location.search);
const SPEED = Math.max(0.1, +(QS.get('speed') || 1));   // ?speed=4 快放，调试用
const demoLines = [];

// 音频：可用 ?mute=1 关掉；没有音频文件时自动静默
const audio = createAudio({ disabled: QS.has('mute') });
audio.load('./audio.json').catch(e => console.warn('[audio]', e.message));

const view = new View(UP, EYE0, RIG.yaw);
const stage = new Stage(canvas);
const layout = new Layout(stage, UP);

const channels = {
  lean: 0,               // 0 = 常态姿态, 1 = 吃面弯腰
  steam: 0,              // 蒸汽强度
  drift: 1,
  fog: CONFIG.clarity.fog.from,
  exposure: CONFIG.clarity.exposure.from,
  far: CONFIG.clarity.far.from,
};

const state = {
  bites: 0, clarity: 0, busy: false, ending: false, focus: null,
  phase: 'eat',            // eat → steam（吃完，等凝视）→ ending（推镜中）
  time: 0,
};

const BOWL_POS = V3(CONFIG.refs.bowl || [3.064, 0.730, -0.362]);
const STEAM_POS = V3(CONFIG.refs.steam);

let noodles = null;
let steamPts = null;

// ---------------------------------------------------------------- 演出
const director = new Director({
  camera: view,
  channels,
  up: UP,
  refs: { steam: STEAM_POS, bowl: BOWL_POS },
  emit: (name, payload) => emit(name, payload),
  wash: (color, p) => { washEl.style.background = color; washEl.style.opacity = String(p); },
});
installDefaultSteps(director);

// 吃面时间轴：节奏全在数据里
const eatSteps = () => [
  { type: 'ramp', channel: 'lean', to: 1, dur: CONFIG.eat.in },
  { type: 'wait', dur: CONFIG.eat.swap - CONFIG.eat.in },
  { type: 'emit', name: 'eat:swap' },
  { type: 'wait', dur: CONFIG.eat.end - CONFIG.eat.swap },
  { type: 'emit', name: 'eat:done' },
  { type: 'wait', dur: CONFIG.eat.hold - CONFIG.eat.end },
  { type: 'ramp', channel: 'lean', to: 0, dur: CONFIG.eat.out },
  { type: 'emit', name: 'eat:free' },
];

on('eat:swap', () => { if (noodles) noodles.setState(noodles.state + 1); });
on('eat:done', () => {
  state.bites++;
  setClarity(state.bites / CONFIG.eat.bites);
  emit(EVENTS.BITE, { index: state.bites, total: CONFIG.eat.bites });
});
// 最后一口"回位"结束后才进入蒸汽阶段。
// 不能直接在 eat:done 里开新序列：director 是单序列的，eat 的前倾还没回位。
on('eat:free', () => {
  state.busy = false;
  if (state.bites >= CONFIG.eat.bites) state.phase = 'steam';
});
on(EVENTS.ENDING_BEGIN, () => { state.ending = true; state.phase = 'ending'; });

// 凝视灶口：推镜 + 蒸汽升满 + 泛白停住（不转黑）
function startGaze() {
  if (state.ending) return;
  state.busy = true;
  state.focus = null;
  promptEl.classList.remove('on');
  crossEl.classList.remove('on');
  emit(EVENTS.ENDING_BEGIN);
  director.play(CONFIG.ending.steps, () => { document.title = 'END'; });
}

function setClarity(c) {
  state.clarity = Math.max(0, Math.min(1, c));
  for (const [k, cfg] of Object.entries(CONFIG.clarity)) {
    const v = cfg.from + (cfg.to - cfg.from) * state.clarity;
    if (cfg.css) {
      if (k === 'vignette') vigEl.style.opacity = v.toFixed(3);
    } else channels[k] = v;
  }
  layout.applyClarity(state.clarity);
  audio.setClarity(state.clarity);
  emit(EVENTS.CLARITY, { value: state.clarity, step: Math.round(state.clarity * 3) });
}

// ---------------------------------------------------------------- 输入
// 视角：标准 FPS 逻辑——点一下画面锁定指针，之后鼠标动多少就转多少，准星永远在正中。
// 没锁定时保留拖拽作为兜底（浏览器拒绝 pointerlock 时还能玩）。
const crossEl = document.getElementById('cross');
const DEG = Math.PI / 180;
let lookPitch = CONFIG.startPitch * DEG;     // 玩家自己的俯仰，与姿态插值分开存
let drag = false, px = 0, py = 0;
let skipMove = false;                        // 刚锁定指针时浏览器会甩一个大 delta，丢掉它

const locked = () => document.pointerLockElement === canvas;

function lookBy(dx, dy) {
  if (state.busy || state.ending) return;
  const k = CONFIG.look.sens * (view.fov / CONFIG.fov);   // FOV 收窄时同步放慢
  // fwd = (sin yaw, …, cos yaw)：yaw 增大 = 转向 +X = 屏幕右。
  // 所以鼠标右移（dx>0）必须让 yaw 增大，否则左右是反的。
  view.yaw += dx * k;
  lookPitch -= dy * k;
  lookPitch = Math.max(CONFIG.look.pitchMin, Math.min(CONFIG.look.pitchMax, lookPitch));
}

canvas.addEventListener('click', () => {
  if (locked()) return;
  const r = canvas.requestPointerLock?.();
  if (r && r.catch) r.catch(() => {});            // 新版 Chrome 返回 Promise
});
canvas.addEventListener('mousedown', e => { drag = true; px = e.clientX; py = e.clientY; });
addEventListener('mouseup', () => { drag = false; });
addEventListener('mousemove', e => {
  if (locked()) {
    if (skipMove) { skipMove = false; return; }
    lookBy(e.movementX || 0, e.movementY || 0);
    return;
  }
  if (!drag || state.busy || state.ending) return;
  lookBy(e.clientX - px, e.clientY - py);
  px = e.clientX; py = e.clientY;
});
document.addEventListener('pointerlockchange', () => {
  const on = locked();
  document.body.classList.toggle('locked', on);
  skipMove = on;
});
document.addEventListener('pointerlockerror', () => {
  const el = document.getElementById('lock');
  if (el) el.textContent = '浏览器拒绝了指针锁定　·　按住鼠标左键拖动也能转视角';
});
addEventListener('keydown', e => {
  if (e.code !== 'KeyE' || state.busy || state.ending) return;
  if (state.focus === 'bowl' && state.bites < CONFIG.eat.bites) startEat();
  else if (state.focus === 'steam') startGaze();
});

function startEat() {
  state.busy = true;
  promptEl.classList.remove('on');
  crossEl.classList.remove('on');
  state.focus = null;
  director.play(eatSteps());
}

// ---------------------------------------------------------------- 启动
async function boot() {
  await layout.load('./props.json');
  // 面条：Astra 的真资产（四态 × 面/汤/配料/残渣）
  const noodleCfg = await (await fetch('./noodles.json', { cache: 'no-store' })).json();
  noodles = new BinNoodles(stage, BOWL_POS, UP, noodleCfg);
  await noodles.load();

  // 调试：?state=0..3 直接看某一态；?tour=1 每 1.6 秒轮播
  if (QS.has('state')) noodles.setState(+QS.get('state') || 0);
  if (QS.has('tour')) {
    let k = +QS.get('state') || 0;
    setInterval(() => { k = (k + 1) % 4; noodles.setState(k); }, 1600);
  }

  // 静态接触阴影：碗的投影一次性烘进桌面点色
  const table = layout.get('T01');
  if (table) {
    const hits = bakeCylinderShadow(table, {
      center: BOWL_POS.clone(),
      axis: UP,
      radius: 0.102,
      height: 0.086,
      lightDir: new THREE.Vector3(...RIG.light.dir).negate(),
      strength: 0.5,
    });
    console.log('[shadow] 桌面被压暗的点:', hits);
  }

  // 蒸汽几何（纯视觉，与资产无关；位置来自 CONFIG.refs.steam）
  const N = 260, arr = new Float32Array(N * 3), rng = mulberrySeq(777);
  for (let i = 0; i < N; i++) {
    arr[i*3] = (rng() - 0.5) * 0.7;
    arr[i*3+1] = (rng() - 0.5) * 0.7;
    arr[i*3+2] = 0.07 + rng() * 0.12;
  }
  const steamGeo = new THREE.BufferGeometry();
  steamGeo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
  steamGeo.boundingSphere = new THREE.Sphere(STEAM_POS.clone(), 4);
  steamPts = new THREE.Points(steamGeo, makeSteamMaterial(STEAM_POS));
  steamPts.frustumCulled = false;
  steamPts.renderOrder = 10;
  stage.add(steamPts, 'steam');

  stage.resize();
  document.getElementById('load').style.display = 'none';
  // 调试/出图：?pitch=-20&yaw=50.6 直接定机位（A8 截图工具的基础）
  if (QS.has('pitch')) lookPitch = (+QS.get('pitch')) * DEG;
  if (QS.has('yaw')) view.yaw = (+QS.get('yaw')) * Math.PI / 180;
  if (QS.has('sens')) CONFIG.look.sens = +QS.get('sens');   // 鼠标灵敏度，调手感用
  if (QS.has('lean')) channels.lean = +QS.get('lean');      // ?lean=1 锁在吃面姿态，出图用
  if (QS.has('steam')) channels.steam = +QS.get('steam');    // ?steam=1 蒸汽拉满，单独看粒子
  // ?gaze=1 直接跳到结尾（跳过三口），用来单独验证推镜与白屏
  if (QS.has('gaze')) {
    setTimeout(() => {
      state.bites = CONFIG.eat.bites;
      setClarity(1);                 // 世界全开，推镜时不会撞雾
      startGaze();
    }, 600);
  }
  // ?gazeEnd=1 定格在推镜终点（蒸汽拉满），用来单帧看落点
  if (QS.has('gazeEnd')) {
    setTimeout(() => {
      state.bites = CONFIG.eat.bites;
      state.ending = true; state.phase = 'ending';
      setClarity(1);
      const back = view.eye.clone().sub(STEAM_POS);
      back.addScaledVector(UP, -back.dot(UP)).normalize();
      view.eye.copy(STEAM_POS)
        .addScaledVector(back, CONFIG.gaze.dollyDist)
        .addScaledVector(UP, CONFIG.gaze.dollyDy);
      const b = view.bearingTo(STEAM_POS);
      view.yaw = b.yaw; view.pitch = b.pitch;
      channels.steam = 1;
      promptEl.classList.remove('on');
      crossEl.classList.remove('on');
    }, 500);
  }
  // 点径调试：?dot=N 强制所有物件上限；?size=N 乘全局点径（1 = 原始）
  if (QS.has('dot') || QS.has('size')) {
    const d = QS.has('dot') ? +QS.get('dot') : null;
    const s = QS.has('size') ? +QS.get('size') : null;
    for (const pts of stage.points) {
      if (d !== null) pts.userData.dotPx = d;
      if (s !== null && pts.material.uniforms.uSizeMul) pts.material.uniforms.uSizeMul.value = s;
    }
  }
  // 可验证的读数：场景点数必须是 135 万，否则就是没加载
  const stats = {
    scene: layout.scenePoints || 0,
    props: stage.points.length,
    total: stage.points.reduce((s, p) => s + p.geometry.getAttribute('position').count, 0),
  };
  window.__stats = stats;
  console.log('[boot] 场景点', stats.scene.toLocaleString(), '｜对象', stats.props, '｜总点数', stats.total.toLocaleString());
  setClarity(0);
  emit(EVENTS.READY);
  requestAnimationFrame(loop);

  if (QS.has('demo')) {
    runDemo({
      startEat, startGaze, state,
      log: (line) => { demoLines.push(line); if (demoLines.length > 3) demoLines.shift(); },
    }).catch(e => console.error('[demo]', e));
  }
}

function mulberrySeq(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- 主循环
let last = performance.now(), acc = 0, frames = 0;

function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.05, (now - last) / 1000) * SPEED;
  last = now;
  state.time += dt;

  director.update(dt);
  audio.tick(dt);
  if (noodles) noodles.update(dt);

  // 吃完之后，灶口自己冒汽（常驻强度，带一点呼吸），一直等玩家来看
  if (state.phase === 'steam' && !state.ending) {
    const tgt = CONFIG.gaze.steamIdle * (1 + CONFIG.gaze.breathe * Math.sin(state.time * 0.9));
    channels.steam += (tgt - channels.steam) * Math.min(1, dt * CONFIG.gaze.idleLerp);
  }

  // 姿态：由 lean 通道驱动，眼睛沿 UP 前移下沉。
  // 结尾的推镜由 director 接管相机，这里就别再覆盖它。
  const A = CONFIG.posture.A, B = CONFIG.posture.B, l = channels.lean;
  if (!state.ending) {
    view.eye.copy(postureEye(A)).lerp(postureEye(B), l);
    view.fov = A.fov + (B.fov - A.fov) * l;
    view.pitch = lookPitch;                 // 俯仰归玩家（鼠标）
  }
  // 点径不随姿态缩放：看得更清只能靠 FOV 收窄 + 漂移减小，不能靠把点画小
  channels.drift = 1 - 0.75 * l;

  // 对焦：吃面阶段看碗；吃完之后碗不再可交互，改看灶口（凝视）
  if (!state.busy && !state.ending) {
    let target = null;
    if (state.phase === 'steam') {
      if (view.angleTo(STEAM_POS) < CONFIG.gaze.steamAngle) target = 'steam';
    } else if (state.bites < CONFIG.eat.bites
               && view.angleTo(BOWL_POS) < CONFIG.eat.promptAngle) {
      target = 'bowl';
    }
    if (target !== state.focus) {
      state.focus = target;
      promptEl.classList.toggle('on', !!target);
      promptEl.textContent = target === 'steam' ? 'E　　凝 视' : 'E　　吃 面';
      crossEl.classList.toggle('on', !!target);
      emit(target ? EVENTS.FOCUS_ENTER : EVENTS.FOCUS_EXIT);
    }
  }

  stage.frame(view, channels, state.time);

  frames++; acc += dt;
  if (acc > 0.4) {
    const st = window.__stats || {};
    hud.textContent = `${(frames/acc).toFixed(0)} fps　吃面 ${state.bites}/${CONFIG.eat.bites}　`
      + `开阔度 ${(state.clarity*100).toFixed(0)}%　FOV ${view.fov.toFixed(0)}°`
      + `\n蒸汽 ${(channels.steam*100).toFixed(0)}%　阶段 ${state.phase}`
      + `\n场景 ${(st.scene||0).toLocaleString()} 点　总计 ${(st.total||0).toLocaleString()} 点`
      + (demoLines.length ? '\n' + demoLines.join('\n') : '');
    frames = 0; acc = 0;
  }
}

addEventListener('resize', () => stage.resize());
boot().catch(e => {
  document.getElementById('load').textContent = '载入失败：' + e.message;
  console.error(e);
});
