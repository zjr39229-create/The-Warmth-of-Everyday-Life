// 第一幕 · 静态接线表（App 的唯一模块构造点）
//
// 分工（契约 §15.6）：
//   · app.js      = 生命周期 / 帧序 / 异常隔离 / DOM 契约的唯一落点；
//   · assemble.js = **模块 import 与构造顺序**的唯一落点（本文件）。
//   两者合起来构成契约要求的"唯一组合根 App"；拆开的唯一目的：分阶段集成时未落地模块可留 null 槽
//   （运行时防御降级），而不让 esbuild 因缺 import 报红。
//
// 构造顺序（recon 03 §1.3 历史顺序 + 契约 §2；顺序本身是不变量，不要改）：
//   1) clock → 2) engine/post（post 必须在 engine.resize 前赋值——历史事故）→ 3) sky/dust
//   → 4) world → 5) ledClock → 6) player/input/出生姿态/CameraFX → 7) ui → 8) messages
//   → 9) phone device/screen（QQ UI 挂载）→ 10) control（唯一交互模型）→ 11) outro
//   → 12) orb（光球 + 后置绘制 overlay）→ 13) guidance → 14) subtitles(+__ACTORS) → 15) pedestrians
//   → 16) impact（撞人编排，需 CameraFX）→ 17) trip（需 camfx/outro）→ 18) audio
//   → 19) quality（需 post/engine/device/dust）→ 20) director（需全部 parts）。
//
// 外部依赖注入约定（Lead 2026-11-17 核对过的真实签名）：见各构造调用处注释。

import { ShowClock, SHOW } from '../core/clock.js';
import { SCENARIO } from '../show/scenario.js';
import { Director } from '../show/director.js';
import { CameraFX } from '../show/camera.js';
import * as THREE from 'three';
import { env } from '../env.js';
import { Engine } from '../render/engine.js';
import { Post } from '../render/post.js';
import { Sky } from '../render/sky.js';
import { Dust } from '../render/particles.js';
import { World } from '../world/stream.js';
import { ClockLayer } from '../props/clock.js';
import { Player } from '../player.js';
import { Input } from '../input.js';
import { UI } from '../ui.js';
import { Messages } from '../phone/messages.js';
import { PhoneControl } from '../phone/control.js';
import { PhoneDevice } from '../phone/device.js';
import { ScreenView } from '../phone/screen.js';
import { mountPhoneUI } from '../phone/ui/mount.js';
import { Outro } from '../phone/outro.js';
import { Guidance } from '../world/guidance.js';
import { Pedestrians } from '../actors/pedestrians.js';
import { Impact } from '../actors/impact.js';
import { ImpactText3D } from '../actors/impactText3d.js';
import { Subtitles } from '../ui/subtitles.js';
import { Trip } from '../actors/trip.js';
import { Quality } from '../render/quality.js';
import { AudioEngine } from '../audio/engine.js';
import { Orb } from '../world/orb.js';
import { SPAWN, spawnPose, resetPlayerPose, PENDING_MODULES, assemblyStatus } from './meta.js';


/** 旧 ClockLayer 接的是 `{ clock: '18:30' }`（story 对象）；这里给它只读转发适配器，不产生第二真相源 */
function clockTextAdapter(clock) {
  return {
    get clock() { return clock ? clock.clockText : '18:30'; },
    get storyTime() { return clock && Number.isFinite(clock.progress) ? clock.progress : 0; },
  };
}

/** 是否嵌入外壳（唯一判据：window.parent !== window；与 audio/outro 一致） */
function isEmbedded(win) {
  try { return !!(win && win.parent && win.parent !== win); } catch (e) { return false; }
}

/**
 * 构造全部模块。
 * @param {object} ctx
 * @param {HTMLCanvasElement} ctx.canvas  #view 画布
 * @param {URLSearchParams}  ctx.params  location.search 解析结果
 * @param {Document}         ctx.doc
 * @param {Window}           ctx.win
 * @param {object}           ctx.port    msg.js 的 PostPort（上行消息唯一 seq 持有者；当前主要给测试/诊断）
 * @returns {object} parts（含 missing 列表：降级/缺模块诊断）
 */
export function createParts({ canvas, params, doc, win, port }) {
  const missing = [];
  const noteMissing = (label, err) => missing.push({ label, error: err ? String(err) : 'unavailable' });
  const embedded = isEmbedded(win);

  // 1) 时钟（纯）：时间唯一控制器
  const clock = new ShowClock({ duration: SHOW.duration });

  // 2) 渲染器 / 后期（顺序事故：post 必须在 engine 的第一次 resize 之前挂上）
  const engine = new Engine(canvas);
  const post = new Post(engine.renderer, { profile: params.get('profile') === '1' });
  engine.post = post;
  post.resize(engine.internalWidth, engine.internalHeight);

  // 3) 天空 / 尘埃
  const sky = new Sky(engine.renderer);
  sky.update(env.state, 0, true);
  engine.scene.background = sky.rt.texture;
  engine.scene.backgroundIntensity = 1;
  post.airborneScene = new THREE.Scene();
  const dust = new Dust(engine.renderer, post.airborneScene);
  dust.setViewportHeight(engine.internalHeight);

  // 4) 世界（无限教学楼流式生成）
  const world = new World(engine.scene);
  post.gi.world = world;

  // 5) 红色数码管钟（第一幕唯一饱和色锚点；props/clock 属 Lead 的只读模块，用适配器接新时钟）
  let ledClock = null;
  try { ledClock = new ClockLayer({ scene: engine.scene, story: clockTextAdapter(clock) }); }
  catch (e) { noteMissing('ClockLayer', e); }

  // 6) 玩家 / 输入 / 出生姿态 / 撞人镜头包
  const player = new Player(engine.camera, world);
  const input = new Input(canvas, { win, doc });
  resetPlayerPose(player);
  // CameraFX：纯叠加层（player.update 之后、trip 之前）；Impact 需要它，故必须更早构造
  const camera = new CameraFX({ player, camera: engine.camera, post });

  // 7) UI（启动层/加载层/锁丢失提示的 DOM 状态类名唯一写入口）
  const ui = new UI({ win, doc });

  // 8) 消息队列（纯数据/队列；剧情调度在 director）
  let messages = null;
  try { messages = new Messages({}); } catch (e) { noteMissing('Messages', e); }

  // 9) 手机视觉层：PhoneDevice（独立 renderer + K100）+ ScreenView（DOM 单应贴合 + QQ UI）
  const phoneOn = params.get('phone') !== '0';
  const screenOn = phoneOn && params.get('screen') !== '0';
  let device = null, screen = null, unmountPhoneUI = null;
  if (phoneOn) {
    try { device = new PhoneDevice({ camera: engine.camera, input }); } catch (e) { noteMissing('PhoneDevice', e); }
  }
  if (device && screenOn) {
    try {
      screen = new ScreenView({
        phone: device,
        // QQ UI 数据面：messages 显式注入（唯一真相源）；clock 交给 ui/data.js 的
        // resolveClock 适配器只读轮询 __TEST.clock（不在装配期写第二份时钟状态）
        mount: (uiEl) => { unmountPhoneUI = mountPhoneUI(uiEl, { messages }); },
      });
    } catch (e) { noteMissing('ScreenView', e); }
  }

  // 10) 手机交互唯一模型（鼠标拆分/姿态/光标/DOF 的唯一写入口；需要 world 做楼梯判定）
  let control = null;
  if (phoneOn) {
    try {
      control = new PhoneControl({ player, input, phone: device, messages, world, win, doc });
      control.embedded = embedded;
    } catch (e) { noteMissing('PhoneControl', e); }
  }
  if (device && control) device.control = control; // 姿态单一写入口：device 只读 control 快照
  // 10b) R5 接线（phone-visual 请求）：device 的 setPhoneGrade/attachPost 需要 post 的 phoneGrade()
  //      先前靠 __TEST.post 兜底；正式构建里把 post 直连给 device（防御可选，老 device 无此方法则跳过）。
  if (device && post && typeof device.attachPost === 'function') {
    try { device.attachPost(post); } catch (e) { noteMissing('device.attachPost', e); }
  }

  // 11) 收尾（黑场交接；postMessage 由 Outro 内部用 window.parent 发出）
  let outro = null;
  if (phoneOn) {
    try { outro = new Outro({ phone: device, device, post, screenUI: screen }); }
    catch (e) { noteMissing('Outro', e); }
  }

  // 12) 光球（引路者）：构造后不立刻 spawn（过场 1 由 director cue spawnAhead）
  let orb = null;
  try {
    orb = new Orb({ scene: engine.scene, world, player, camera: engine.camera, params });
    orb.bind({ env }); // 场景明暗（冷白 ↔ 金黄）读 env.elevation
  } catch (e) { noteMissing('Orb', e); }
  if (orb && orb.overlay && post && typeof post.setOrbOverlay === 'function') {
    post.fog.orbLight = orb.light;
    try { post.setOrbOverlay(orb.overlay); } catch (e) { noteMissing('orbOverlay', e); }
  }

  // 13) 引导（路线灯 / 雾封 / 空气墙；唯一写灯入口。orb 未落地时 ctx.path=null 也能跑）
  let guidance = null;
  try { guidance = new Guidance({ world, player, env }); } catch (e) { noteMissing('Guidance', e); }

  // 14) 字幕（根节点必须是 #act-subs；外壳 verify-subtitles 依赖 window.__ACTORS.subtitles）
  let subtitles = null;
  try { subtitles = new Subtitles({ camera: engine.camera }); } catch (e) { noteMissing('Subtitles', e); }
  // 夜间字幕明度采样（actors-show 要求）：不接的话字幕用常量 0.5，暗背景几乎看不见
  if (subtitles && typeof subtitles.attachLuma === 'function') {
    try { subtitles.attachLuma({ renderer: engine.renderer, post }); } catch (e) { noteMissing('subtitles.attachLuma', e); }
  }
  if (win && subtitles) {
    try { win.__ACTORS = { subtitles }; } catch (e) { /* noop */ }
  }

  // 15) 行人（灰影；返回本帧撞击事件，由 App 分发给 impact —— 不再用 onImpact 双路径）
  let pedestrians = null;
  try {
    // R8：NPC 移到主场景，走完整 post 管线（曝光/调色/雾/DOF），并参与 env 光照
    pedestrians = new Pedestrians({
      scene: engine.scene, camera: engine.camera, world, player,
      enabled: params.get('actors') !== '0',
    });
    if (pedestrians && typeof pedestrians.setViewportHeight === 'function' && engine.internalHeight) {
      try { pedestrians.setViewportHeight(engine.internalHeight); } catch (e) { /* 用默认 720 */ }
    }
    if (pedestrians && typeof pedestrians.setLighting === 'function' && env && env.state) {
      try { pedestrians.setLighting(env.state); } catch (e) { /* env 未就绪时 app 每帧会再传 */ }
    }
  } catch (e) { noteMissing('Pedestrians', e); }

  // 15b) 撞击 3D 文字：真世界空间字体（Canvas 纹理 + scene 内渲染 + 面向相机悬浮淡出）
  let impactText = null;
  try {
    impactText = new ImpactText3D({ scene: engine.scene, camera: engine.camera });
  } catch (e) { noteMissing('ImpactText3D', e); }

  // 16) 撞人编排（镜头包络 + 手机晃 + 重新对焦 + 3D 文字[回退 DOM 字幕] + 音频 cue）
  let impact = null;
  try {
    impact = new Impact({ camera, phone: device, subtitles, audio: null, clock, text3d: impactText });
  } catch (e) { noteMissing('Impact', e); }

  // 17) 绊倒/直坠（完全接管相机；黑场由它带 outro 走完）
  let trip = null;
  try {
    trip = new Trip({
      camera: engine.camera, camfx: camera, player, post,
      phone: device, device, outro, world, subtitles, screenUI: screen,
      params, preset: params.get('trip') || null,
    });
  } catch (e) { noteMissing('Trip', e); }

  // 18) 音频（嵌入外壳 = 0 AudioContext，只发 audio 消息；standalone 程序化合成）
  let audio = null;
  try { audio = new AudioEngine({ embedded, window: win }); } catch (e) { noteMissing('AudioEngine', e); }
  if (impact) impact.audio = audio;

  // 19) 画质分级（唯一降级裁决点；需 post/engine/device/dust）
  let quality = null;
  try { quality = new Quality({ post, engine, phone: device, renderer: engine.renderer, dust, params }); }
  catch (e) { noteMissing('Quality', e); }

  // 20) 导演（剧情/演出唯一时间裁决点）—— 必须在所有 part 之后构造
  // 注意：director 读 `this.parts.messages`（消息队列唯一真相源）与 `this.parts.phone.control`，
  // 所以 messages 必须在**顶层**出现一次（P0：只放 phone.messages 会导致剧情/任务消息全部丢失）。
  const phoneBundle = { control, messages, device, screen };
  const directorParts = {
    player, input, world, orb, guidance, pedestrians, camera, trip, subtitles, audio,
    messages,
    phone: phoneBundle, env, post, outro, impact,
  };
  const director = new Director({ clock, scenario: SCENARIO, parts: directorParts, params });

  const parts = {
    clock, director, camera, engine, post, sky, dust, world, player, input, ui, env, ledClock, port,
    messages, device, screen, control, outro, orb, guidance, pedestrians, impact, impactText, subtitles, trip,
    audio, quality, phone: phoneBundle, unmountPhoneUI, params, embedded, missing,
  };
  return parts;
}

// 元数据统一从 meta.js 再导出（单测/诊断用）
export { SPAWN, spawnPose, resetPlayerPose, PENDING_MODULES, assemblyStatus };
