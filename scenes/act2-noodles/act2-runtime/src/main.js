// 第二幕运行时 —— 只做接线，具体逻辑在 core / gfx / scene / play 里。
// 扩展方式：
//   加资产   → props.json 加一条
//   加节奏   → CONFIG.eat / CONFIG.ending 改数据
//   加转场   → CONFIG.ending.steps 加一步，或 director.register 新 type
//   加通道   → CONFIG.world 加一行，stage.frame 自动应用
import * as THREE from 'three';
import { CONFIG, RIG, UP, EYE0, F0, V3, postureEye, applyOverrides, setEyeShift } from './core/config.js';
// 观感参数集中层：默认值 + URL 覆盖（物理光圈 DOF / 粒子尺度 / 后处理栈）
import { LOOK, applyLookTuning } from './core/look-tuning.js';
// 点击跳过（2026-11-22）：第二次点击作为保险位，直接跳过当前等待
import { skip, SkipHint, drainTimeline } from './scene/skip.js';
// 手持物理相机（2026-11-22）：第一幕那套身体弹簧/两段臂/滚转/手持噪声的移植版
import { HandheldCamera } from './scene/camera-physics.js';
// 情节交互层：只在 ?tune=interaction 时创建（见 STORY_MODE），不创建 = 现有行为一字不变。
// 数据和逻辑都在 core/story.js + core/story-data.js，main 只负责注入依赖。
import { StoryLayer } from './core/story.js';
// "听完这段就有人走过来"：把聆听事件换算成一次进场时刻（街道让行的排点在 rig/traffic.js）。
import { createWalkInCues } from './rig/walk-in.js';
import { setEyeSource, setLookTargetSource, setInstanceSource } from './rig/eye.js';
import { loadGaitPack } from './rig/gaitdb.js';
import { setGaitForceOld } from './rig/motions/index.js';
import { on, emit, EVENTS, setEventLogging, setEventStrict, contractTable, eventLogState } from './core/bus.js';
import { View, Stage } from './gfx/stage.js';
import { makeSteamMaterial, SHADOW_U } from './gfx/materials.js';
import { Layout } from './scene/layout.js';
import { ProxyShadow } from './scene/proxy-shadow.js';
import { GroundReflection } from './gfx/reflection.js';
import { BinNoodles } from './scene/noodles.js';
import { Interactables } from './scene/interact.js';
import { ChargeTimeline, makeChargeSparkle } from './scene/charge.js';
import { CameraMode } from './scene/camera.js';
import { EntryIntro } from './scene/entry.js';
import { Vehicle } from './scene/vehicle.js';
import { makePlacementTools } from './scene/placement.js';
import { makeNpcPlacement } from './scene/npc-place.js';
import { makeChildRig } from './scene/child-rig.js';
import {
  registerTableInteractions, makeNpcTalk, registerChargeInteractions, runDialogueTest,
} from './scene/interactions.js';
import { LookController } from './scene/look.js';
// 调参台的挂载点**不再是静态 import**：它也走 importFresh，这样 dev/ 下的文件改完
// 普通刷新就是新版（原因见 dev/fresh-import.js 的头注释；以前这里漏了它，
// 于是出现"新 schema + 旧接线"这种最难查的半更新状态）。
import { importFresh } from './dev/fresh-import.js';
// 碗的接触阴影/AO 已移到离线烘焙（tools/bake_props_lit.py 从碗点云实测底心/半径/高度），
// 运行时不再用 shadow.js 的解析圆柱（那套会因手填坐标/无接触环而"影子和碗分离"）。
import { Director, installDefaultSteps } from './play/director.js';
import { eatSchedule, eatTakeFor } from './play/eat-timeline.js';
import { runDemo } from './play/demo.js';
import { createAudio } from './audio/index.js';
import {
  initCache, fetchJSON, pruneCache, assetVersion, cacheStats,
} from './core/assetcache.js';

// ---------------------------------------------------------------- 上下文
const canvas = document.getElementById('c');
const hud = document.getElementById('hud');
const promptEl = document.getElementById('prompt');
const washEl = document.getElementById('wash');
const vigEl = document.getElementById('vig');

applyOverrides();

const QS = new URLSearchParams(location.search);
// 观感参数集中层：先灌默认值，再吃 URL 覆盖（?fstop/?focal/?sizeProp/?grain/...）
const LOOKCFG = applyLookTuning(CONFIG, QS);

// —— 手持物理相机：?camphys=0 一键回退旧观感（A/B）——
const CAMPHYS = QS.get('camphys') !== '0';
const camPhys = new HandheldCamera();
const camImpulses = [];
const kickCam = (kind) => { if (CAMPHYS) camImpulses.push({ kind }); };
// 缓慢平移（视差）：左右约 ±0.34m ≈ 一个人左右挪动的范围，前后 ±0.12m；周期 40–90s，无跳变
const CAMSWAY = {
  amp: QS.has('sway') ? +QS.get('sway') : 0.12,
  hz: QS.has('swayHz') ? +QS.get('swayHz') : 0.011,
  hz2: 0.027,
  push: QS.has('swayPush') ? +QS.get('swayPush') : 0.12,
};
addEventListener('act2-entry-done', () => kickCam('sit'));
addEventListener('act2-shot', () => kickCam('shot'));
addEventListener('act2-whiteout', () => kickCam('whiteout'));
addEventListener('act2-camera-exit', () => kickCam('title'));
on('eat:arrive', () => kickCam('eat'));
on('eat:free', () => kickCam('eatDone'));
// 白边/白斑排查用的光照隔离开关（?rim=0 ?sheenK=0 ?specK=0 ?env= ?ao= ?bounce= ?hemiUp= ?hemiDown=）
if (CONFIG.litProp) {
  const LP = CONFIG.litProp;
  if (QS.has('rim')) LP.rim = +QS.get('rim');
  if (QS.has('sheenK')) LP.sheenK = +QS.get('sheenK');
  if (QS.has('specK')) LP.specK = +QS.get('specK');
  if (QS.has('env')) LP.env = +QS.get('env');
  if (QS.has('ao')) LP.ao = +QS.get('ao');
  if (QS.has('bounce')) LP.bounce.gain = +QS.get('bounce');
  if (QS.has('hemiUp')) LP.hemi.up = +QS.get('hemiUp');
  if (QS.has('hemiDown')) LP.hemi.down = +QS.get('hemiDown');
}

// —— 点击跳过：两次点击内触发（第一次不跳，第二次直接跳），并接管提示条 ——
const skipHint = new SkipHint({ registry: skip, label: '再点一次跳过' });

// —— 电池 UI billboard（契约 scenes/act1-phone/act1-scene/docs/ACT1-BATTERY-ANCHOR.md）——
// 白色电池图标：常驻在手机与充电宝上方；悬浮发光；电量 >=60%（转场阈值）发光。
const battEls = {};
{
  const st = document.createElement('style');
  st.textContent = '#batt-layer{position:fixed;inset:0;pointer-events:none;z-index:8}'
    + '.batt{position:absolute;width:52px;height:20px;transform:translate(-50%,-130%);border:2px solid rgba(232,236,240,.92);border-radius:3px;box-sizing:border-box;opacity:0;transition:opacity .25s ease,filter .18s ease;filter:drop-shadow(0 0 3px rgba(0,0,0,.6))}'
    + '.batt::after{content:"";position:absolute;right:-6px;top:5px;width:4px;height:8px;background:rgba(232,236,240,.92);border-radius:1px}'
    + '.batt i{position:absolute;left:2px;top:2px;bottom:2px;width:0;background:rgba(236,240,244,.95);border-radius:1px;transition:width .2s linear}'
    + '.batt.low i{background:rgba(255,120,96,.95)}'
    + '.batt.hover{filter:drop-shadow(0 0 8px rgba(255,255,255,.9)) drop-shadow(0 0 3px rgba(0,0,0,.6))}'
    + '.batt.ready{filter:drop-shadow(0 0 11px rgba(255,255,255,1)) drop-shadow(0 0 3px rgba(0,0,0,.6))}';
  document.head.appendChild(st);
  const layer = document.createElement('div'); layer.id = 'batt-layer'; document.body.appendChild(layer);
  // 只保留手机上的一个徽章（充电时手机压在充电宝上，两个徽章会叠成重影）
  for (const id of ['phone']) { const el = document.createElement('div'); el.className = 'batt'; el.innerHTML = '<i></i>'; layer.appendChild(el); battEls[id] = el; }
}
let _outlineRadInit = false;
let _battEver = false;   // 一旦开始充电/充满，徽章常驻（之后不再消失）
function updateBattBadges(show, level, focusId, ready) {
  for (const id of ['phone']) {
    const el = battEls[id]; if (!el) continue;
    if (!show) { el.style.opacity = '0'; continue; }
    // 注意：不能用 interact.anchors()——它只返回 enabled 的项。
    // 充电时充电宝已禁用、手机要到 60% 才启用，所以旧实现永远拿不到锚点。
    let it = null, sp = null, sb = null;
    try {
      it = interact && interact.get ? interact.get(id) : null;
      if (it) { sp = interact.project(it.anchor); sb = interact.screenBounds(it); }
    } catch (e) { it = null; }
    if (!it || !sp || !sp.visible) { el.style.opacity = '0'; continue; }
    el.style.left = `${sp.x}px`;
    el.style.top = `${sb && sb.y0 ? sb.y0 : sp.y}px`;
    el.style.opacity = '1';
    el.classList.toggle('hover', !ready && focusId === id);
    el.classList.toggle('ready', !!ready);
    el.classList.toggle('low', level < 0.30);
    const fill = el.firstChild;
    if (fill) fill.style.width = `${Math.round(Math.max(0, Math.min(1, level)) * 42)}px`;
  }
}
let _skipClickAt = 0;
let _skipCooldownUntil = 0;
let _skipListenH = null, _skipEatH = null, _skipEntryH = null, _skipCamH = null;
addEventListener('click', (e) => {
  if (!skip.hasSkippable()) return;
  const tnow = performance.now();
  if (tnow < _skipCooldownUntil) return;
  if (tnow - _skipClickAt < 1100) { _skipClickAt = 0; skip.trigger(); _skipCooldownUntil = tnow + 700; }
  else { _skipClickAt = tnow; }
  // 注意：**不能** preventDefault/stopPropagation（2026-11-22 用户复现）：
  // 吞掉点击会让浏览器不把这次当作"用户手势"，第二幕的 pointer lock 拿不回来，
  // 表现就是跳过吃面后点击失灵、离开 focus 再回来才有概率恢复。
}, true);
// 失焦时清掉"双击计时"，避免回来后的第一次点击误触发跳过
addEventListener('blur', () => { _skipClickAt = 0; });
const SPEED = Math.max(0.1, +(QS.get('speed') || 1));   // ?speed=4 快放，调试用
// 情节交互层 = **默认行为**（2026-11-21 转正）。
//   · 不带参数              → 情节层开。这是正片，也是外壳走的那条路
//                             （外壳只透传白名单参数、从不带 ?story，所以只有把"无参数"改默认才生效）
//   · `?tune=nointeraction` → 情节层关 = 旧版第二幕（吃三口 + 凝视）。看静物 / NPC 的干净起点
//   · `?story=1` / `?story=0` → 显式开 / 显式关，优先级最高（自动验收、A/B 用）
//   · `?tune=interaction` / `?tune=stage` / `?tune=bed` → 仍然开（历史写法，保留；
//       stage 还要挂视角台，bed 要听真实的 S0→S3 分档，所以都不能关情节层）
//   · 其它 `?tune=<子系统>`（place / pink / npcplace / charge / dof…）→ 情节层关：
//       摆位台和出图要的是"没有闸门、没有 s0 暗角"的干净场景。
//       要两者同时开，用 `?story=1&tune=npcplace`（story 那条分支优先）。
// 不创建时本文件的所有新分支都是死代码，NPC / 光照 / 调参台继续按原样工作。
const TUNE_PARAM = QS.get('tune');
const STORY_MODE = QS.has('story') ? QS.get('story') !== '0'
  : (!QS.has('tune') || TUNE_PARAM === 'interaction' || TUNE_PARAM === 'stage' || TUNE_PARAM === 'bed');

// 聆听（2026-11-21）：正片里"什么时候能听"由情节层的闸门（core/listen-rules.js）决定；
// **没有情节层的模式**（`?tune=<子系统>` / `?tune=nointeraction`）里也挂一份"只管聆听"的宿主
// —— 同一张 listen 表、同一套播放 / 声音锁 / 推镜，只是不推进电量 / 状态 / 蒸汽。
// 于是"走到小孩跟前按【聆 听】"在摆位、走路、出光这些模式里都能用（奶奶的进场就挂在这上面）。
//   ?listen=0       关掉（只影响没有情节层的模式）
//   ?listen=always  正片里也放开闸门（调试用：不用先充电、吃面就能听）
const LISTEN_PARAM = QS.get('listen') || '';
const LISTEN_OFF = LISTEN_PARAM === '0';
const LISTEN_ALWAYS = LISTEN_PARAM === 'always';
// 情节层依赖充电（"心力"只有充电宝这一个入口，且第一口面要求电量 ≥3%）。
// 但 NPC 施工期间 CONFIG.charge.enabled 被关掉了 —— 这里只对情节模式强制打开，
// 默认模式仍然完全听 CONFIG 的（关着就是关着）。
if (STORY_MODE && CONFIG.charge && !CONFIG.charge.enabled) {
  CONFIG.charge.enabled = true;
  console.log('[story] 已强制打开 CONFIG.charge.enabled（情节层依赖充电）');
}
// 静物光照分解视图（P0 诊断台）：把四个分量拆开单独看，否则只能靠猜。
//   ?litdbg=1 环境　2 直射　3 AO　4 阴影可见度　5 半球因子　6 桌面反弹
if (QS.has('litdbg')) CONFIG.litProp.dbg = Math.max(0, Math.min(6, +QS.get('litdbg') || 0));
const demoLines = [];
// 资源缓存：默认开（Cache API，服务器发不发 Cache-Control 都生效）。
// ?nocache=1 关掉 —— 改完 bin 又懒得清缓存时用。
initCache({ disabled: QS.has('nocache') });

// 音频：可用 ?mute=1 关掉；没有音频文件时自动静默。
// 接线是**表驱动**的（src/audio/index.js 读 core/bus.js 的 EVENT_CONTRACT.cue），
// 所以"加一条交互音"不用改这里，也不改 audio/index.js。
// 背景音两个 A/B 开关（2026-11-21）：
//   ?bedFx=0     关掉"闷 / 噪点 / 抖动"整条质感链（听原声）
//   ?bedXfade=0  关掉循环接缝的交叉淡化（整段硬循环）
const audio = createAudio({
  disabled: QS.has('mute'),
  fx: QS.get('bedFx') !== '0',
  xfade: QS.get('bedXfade') !== '0',
  mix: CONFIG.mix,          // 总控（MIX 台最上面那层）；引擎持的是同一个对象
});
// ready = 清单加载完（4 条 bed 的 decode 也在里面）。?tune=bed 会等它 —— 背景音没到齐时
// 面板上的滑块没有对象可写，先等齐再挂，省得满屏红色 ⚠。
audio.ready = audio.load('./audio.json').catch(e => console.warn('[audio]', e.message));

// 事件契约的调试开关（契约表在 core/bus.js，说明书在 docs/EVENTS.md）：
//   ?events=log     每条总线事件打一行到控制台 —— 音频/转场同学查"这一刻该响什么"用这个
//   ?events=strict  只做载荷校验、不打日志：未登记的事件名、缺字段、once 发了第二次都会 warn
//   ?events=off     两个都关（默认就是关：emit 只多一次 Map 自增，行为与改前一致）
if (QS.has('events')) {
  const v = QS.get('events') || 'log';
  const logging = v === 'log';
  const strict = v === 'strict';
  setEventLogging(logging);
  setEventStrict(strict);
  console.log(`[events] 日志 ${logging ? '开' : '关'}／严格校验 ${strict ? '开' : '关'}`
    + `（契约 ${contractTable().length} 条；__act2.events.table() 看全部）`);
}

// 契约事件 → 外壳（详细说明见 docs/EVENTS.md）：
//   ① window 上一律发 `act2-event`，detail = { type, payload } —— 外壳/调试器可以
//      `iframe.contentWindow.addEventListener('act2-event', …)`，和现有的 'act2-focus' 一个套路；
//   ② 在 iframe 里再 postMessage 一份 {v:1, type:'event', act:'act2', name, payload}，
//      给"外壳不在同一个 window 上听"的情况（和 act2-transition-request 一致）。
//   只转发 scope:'out' 的事件：内部节拍（eat:swap 之类）没必要惊动外壳。
//   ?forward=0 关掉（外壳还不认识这些事件时用，行为与改前完全一致）。
if (QS.get('forward') !== '0') {
  for (const row of contractTable()) {
    if (row.scope !== 'out') continue;
    on(row.event, (payload) => forwardToShell(row.event, payload));
  }
}
function forwardToShell(name, payload) {
  try {
    window.dispatchEvent(new CustomEvent('act2-event', { detail: { type: name, payload } }));
  } catch (e) { /* 非浏览器环境 */ }
  try {
    if (window.parent && window.parent !== window) {
      window.parent.postMessage({ v: 1, type: 'event', act: 'act2', name, payload }, '*');
    }
  } catch (e) { /* 跨域被拒：不影响本幕 */ }
}

const view = new View(UP, EYE0, RIG.yaw);
// 「转头看镜头」的注入点（见 rig/eye.js）：motion 不持有 view，只能从这里取当前眼位。
// 给 getter 而不是快照 —— view.eye 每帧都在变（机位过渡、?tune=place 里挪眼睛）。
setEyeSource(() => view.eye);
// 出图调试：?eye=x,y,z 把眼位钉死在世界坐标（俯视图/正视定位用；正常流程不传）
const EYE_OVERRIDE = QS.has('eye') ? V3(QS.get('eye').split(',').map(Number)) : null;
const stage = new Stage(canvas);
const layout = new Layout(stage, UP, emit);

// 「望着场景里另一个人」的注入点（见 rig/eye.js）：按 id 取那具 NPC 的**头**在世界里的位置。
// 为什么不留固定抬头角：黄袄姑娘发呆时要看煮面阿姨，阿姨一挪位/换人，写死的角度就废了。
// 变换和 proxy-shadow / uBasis 完全一致：world = origin + r·x + (−f)·y + UP·z（模型空间 Z 上）。
const _lookHead = new THREE.Vector3();
const _lookRight = new THREE.Vector3();
setLookTargetSource((id) => {
  const r = layout.getRec(id);
  const inst = r && r.instance;
  if (!inst || !inst.sk) return null;
  const hi = inst.sk.bone('Head');
  if (hi < 0) return null;
  const p = inst.sk.pos(hi, _lookHead);          // 模型空间（头骨根部）
  _lookRight.crossVectors(UP, inst.fwd).normalize();
  return {
    x: inst.origin.x + _lookRight.x * p.x - inst.fwd.x * p.y + UP.x * p.z,
    y: inst.origin.y + _lookRight.y * p.x - inst.fwd.y * p.y + UP.y * p.z,
    z: inst.origin.z + _lookRight.z * p.x - inst.fwd.z * p.y + UP.z * p.z,
  };
});
// 「和另一个人对上时间轴」的注入点（见 rig/eye.js / motions/seat.js 的 syncTo）：
// 蓝袄小伙那三段必须和黄袄姑娘的周期严格同相，读的是**对方实例的 time**，不是各自从 0 数。
setInstanceSource((id) => {
  const r = layout.getRec(id);
  return (r && r.instance) || null;
});

// 后期 / bloom 调试参数（A/B 用）：
//   ?post=0            严格直出（关掉离屏与 bloom），用于"改前"对照
//   ?bloom=0           走离屏但不加 bloom（只有合成 pass）
//   ?bloomStrength=N   0..1，默认 0.25（0.15 克制 / 0.40 偏强）
//   ?bloomThr / ?bloomKnee / ?bloomRadius / ?bloomWide  细节调参
//   ?rolloff=0         关掉高光滚降（默认 1 开）；?rolloffKnee=0.9 调膝点
//   ?curve=0..1        胶片 S 曲线强度：0=关，弱 0.25 / 中 0.45（默认）/ 强 0.65
//   ?world=mid|p99|open|old   亮度档（默认 open：曝光 1.05 + 曲线压暗；old = 改前档，只给 A/B）
//   ?freeze=1          冻结时间（drift 不动），保证同机位对比图逐像素可比
const WORLD_KEY = QS.get('world') || 'open';
const WORLD = CONFIG.worldPresets[WORLD_KEY] || CONFIG.world;
{
  const bloomOff = QS.get('bloom') === '0' || QS.get('post') === '0';
  //   ?bloomStrength=N   0..1，默认 0.34（0.25 克制 / 0.40 偏强）
  //   2026-11-17：0.25 → 0.34，让灯箱的暖光"溢"出来一点 —— 治愈感靠光晕，不靠亮度
  const strength = QS.has('bloomStrength') ? +QS.get('bloomStrength') : (bloomOff ? 0 : 0.30);
  stage.post.enabled = QS.get('post') !== '0';
  stage.post.configure({
    strength,
    // bloom 阈值跟曝光联动：0.838 = 0.88 / 1.05，即"世界全开"档的标定值换算到当前曝光。
    // 曲线只压中间调、不动亮部，所以默认 open 档下阈值仍是 0.88。
    threshold: QS.has('bloomThr') ? +QS.get('bloomThr') : 0.838 * WORLD.exposure,
    knee: QS.has('bloomKnee') ? +QS.get('bloomKnee') : undefined,
    radius: QS.has('bloomRadius') ? +QS.get('bloomRadius') : undefined,
    wide: QS.has('bloomWide') ? +QS.get('bloomWide') : undefined,
    rolloff: QS.get('rolloff') === '0' ? 0 : 1,
    rolloffKnee: QS.has('rolloffKnee') ? +QS.get('rolloffKnee') : undefined,
    curve: QS.has('curve') ? +QS.get('curve') : undefined,
    // 纸感三件（默认全关；A/B 用）：?dither=1 抗暗部 banding、?fiber=0.5 纸纤维、?warmShift=0.5 暖色抬升
    dither: QS.has('dither') ? +QS.get('dither') : undefined,
    fiber: QS.has('fiber') ? +QS.get('fiber') : undefined,
    warmShift: QS.has('warmShift') ? +QS.get('warmShift') : undefined,
  });

  // 完整后处理栈默认值（LOOK.post；?grain/?ca/?grade/?contrast/?sat/?temp 现场覆盖）
  stage.post.setExtras({
    grain: CONFIG.post.grain, ca: CONFIG.post.ca, grade: CONFIG.post.grade,
    contrast: CONFIG.post.contrast, saturation: CONFIG.post.saturation,
    temperature: CONFIG.post.temperature,
  });

  // 景深 / 暗角（P0–P2）：默认值在 CONFIG，URL 只做 A/B 覆盖，不参与常规流程。
  //   ?dof=0 关　?dof=2 极限档（半径 ×1.8，验证深度是否真的通）
  //   ?dofMax=N 直接给半径　?dofBloom=1 让 bloom 吃虚化图（两版对照）
  //   ?dofDbg=1 CoC 可视化（红 = 近虚，蓝 = 远虚）
  //   ?vig=0 关　?vig=css 回退 DOM 那层渐变（旧观感的基准）　?vigStr=0.3
  const DV = QS.get('dof');
  // ?dof=0 顺手把 CONFIG 也关掉：这样 ?tune=dof 的勾选框会如实显示"关"，
  // 而不是显示"开"却控制着一个已经关死的路径。
  if (DV === '0') CONFIG.dof.enabled = false;
  const dofOn = CONFIG.dof.enabled;
  //   ?dofMode=auto|bowl|fixed 切焦点策略（A/B"锁碗"和"跟俯仰"用）
  if (QS.has('dofMode')) CONFIG.dof.mode = QS.get('dofMode');
  if (QS.has('dofFar')) CONFIG.dof.farDist = +QS.get('dofFar');
  stage.post.setDofParams({
    on: dofOn,
    maxCoc: QS.has('dofMax') ? +QS.get('dofMax') : CONFIG.dof.maxCoc,
    rad: DV === '2' ? 1.8 : 1,
    bloom: QS.has('dofBloom') ? QS.get('dofBloom') === '1' : CONFIG.dof.bloom,
    dbg: QS.has('dofDbg'),
    nearK: CONFIG.dof.nearK,
    farK: CONFIG.dof.farK,
    physical: CONFIG.dof.physical,
    focalMm: CONFIG.dof.focalMm, fNumber: CONFIG.dof.fNumber,
    sensorHeightMm: CONFIG.dof.sensorHeightMm, bokeh: CONFIG.dof.bokeh,
    physMaxCoc: CONFIG.dof.physMaxCoc, physNearK: CONFIG.dof.physNearK, physFarK: CONFIG.dof.physFarK,
  });
  stage.post.setDofSmooth(QS.has('dofSmooth') ? +QS.get('dofSmooth') : CONFIG.dof.smooth);
  const VIG = QS.get('vig') || 'shader';
  CONFIG.vig.css = VIG === 'css';
  CONFIG.vig.on = CONFIG.vig.on && VIG !== '0';
  if (QS.has('vigStr')) CONFIG.vig.strength = +QS.get('vigStr');
  if (QS.has('vigIn')) CONFIG.vig.inner = +QS.get('vigIn');
  if (QS.has('vigOut')) CONFIG.vig.outer = +QS.get('vigOut');
  stage.post.setVignette({ ...CONFIG.vig, dbg: QS.has('vigDbg') });
}

// 调参台改的是 CONFIG，但 uniform 在 PostFX 里 —— 这一层负责把"值"翻译成"参数"。
// 面板本身不认识任何 uniform 名字（和 lit/shadow/refl 那几台是同一套分工）。
function pushDof() {
  if (!stage || !stage.post || !stage.post.setDofParams) return;
  stage.post.setDofParams({
    on: CONFIG.dof.enabled,
    maxCoc: CONFIG.dof.maxCoc,
    nearK: CONFIG.dof.nearK,
    farK: CONFIG.dof.farK,
    bloom: CONFIG.dof.bloom,
    physical: CONFIG.dof.physical,
    focalMm: CONFIG.dof.focalMm, fNumber: CONFIG.dof.fNumber,
    sensorHeightMm: CONFIG.dof.sensorHeightMm, bokeh: CONFIG.dof.bokeh,
    physMaxCoc: CONFIG.dof.physMaxCoc, physNearK: CONFIG.dof.physNearK, physFarK: CONFIG.dof.physFarK,
  });
  stage.post.setDofSmooth(CONFIG.dof.smooth);
}
function pushVig() {
  if (stage && stage.post && stage.post.setVignette) stage.post.setVignette(CONFIG.vig);
}

// ---------------------------------------------------------------- 景深焦点锁定（NPC 交互）
// 语义：**完全盖掉** auto/bowl/fixed —— 焦点死跟一个世界点，虚化整体 ×gain
// （CONFIG.dof.lock.gain）。对话/特写开始时调 dofFocusOn，结束时 dofFocusOff。
//
// 为什么要 id：将来很可能出现"A 说话时 B 插一句"，或者特写结束顺带触发下一段对话。
// 不带 id 的写法里，先结束的那个会把后开的那个一起解掉（焦点突然弹回 auto）；
// 带 id 就只解自己，别人的锁不受影响。
//
// 为什么不写进 interact.js：景深是"看"的事，交互是"做什么"的事。让交互那边
// 直接 emit('dof:focus', …) 或调 __act2.dofLock(…)，两边都不用知道对方的内部结构。
const _dofLock = { id: null, at: null, gain: null };

/** 任意"点状物" → [x,y,z]：数组 / THREE.Vector3 / {at} / {anchor} / interact 记录都认 */
function dofPoint(v) {
  if (!v) return null;
  if (Array.isArray(v)) return Number.isFinite(v[0]) ? [v[0], v[1], v[2]] : null;
  if (typeof v.x === 'number' && typeof v.z === 'number') return [v.x, v.y, v.z];
  if (v.at) return dofPoint(v.at);
  if (v.anchor) return dofPoint(v.anchor);
  return null;
}

/** 把景深焦点锁到某个东西上。
 *  @param {string} [id]  谁锁的（只解自己那一把）；省略则用 'lock'
 *  @param {*} target     世界坐标：数组 / Vector3 / {at} / {anchor}
 *  @param {{gain?:number}} [opts] 虚化放大倍率；省略用 CONFIG.dof.lock.gain
 *  @returns {boolean}    目标认不出来就是 false（不会把相机锁到 0,0,0） */
function dofFocusOn(id, target, opts = {}) {
  const at = dofPoint(target);
  if (!at) return false;
  _dofLock.id = id ?? 'lock';
  _dofLock.at = at;
  _dofLock.gain = Number.isFinite(opts.gain) ? opts.gain : null;
  channels.dofLock = _dofLock;
  emit('dof:focus', { id: _dofLock.id, at: at.slice(), gain: _dofLock.gain ?? CONFIG.dof.lock.gain });
  return true;
}

/** 解除锁定。传 id 时只在"当前是它锁的"才解（A 释放不会解掉 B 的锁）。*/
function dofFocusOff(id) {
  if (id != null && _dofLock.id !== id) return false;
  const was = _dofLock.id;
  _dofLock.id = null; _dofLock.at = null; _dofLock.gain = null;
  emit('dof:release', { id: was });
  return true;
}

const FREEZE = QS.has('freeze');
// 静止晃动（相机呼吸）默认关（CONFIG.look.sway.enabled=false，原因见 config 里那段注释：
// 它是亚像素位移，看不出"相机在动"，却会把 190 万个硬边方点逐帧重采样成"整场震动"）。
//   ?sway=1 强制打开；?sway=0 强制关闭；?tune=1 里也有实时开关。
if (QS.has('sway')) CONFIG.look.sway.enabled = +QS.get('sway') !== 0;
let swayOn = CONFIG.look.sway.enabled !== false;   // 调参台/URL 都能实时改
// B 出 A/B：?outline=0 关掉白 outline（同机位对照）
stage.outlineEnabled = QS.get('outline') !== '0';
// 粒子拖尾：?trail=0 关掉（A/B 对照）、?trail=debug 出纯品红定位图（看清它到底铺在哪）
if (QS.has('trail')) {
  const tv = QS.get('trail');
  CONFIG.npc.ghost.enabled = tv !== '0';
  CONFIG.npc.ghost.debug = tv === 'debug';
}
// ?steamDepth=0：关掉软粒子的深度遮挡/散射（诊断用，对比"有/无深度"的观感差异）
stage.post.steamDepth = QS.get('steamDepth') !== '0';
// 正式演出默认不挂 debug HUD（?hud=1 才显示；?hud=0 兼容旧的出图脚本）
if (QS.get('hud') !== '1') hud.style.display = 'none';
// 嵌在外壳里运行时隐藏「点击画面锁定视角」提示：正片里由外壳统一接管光标/交互，
// 这行提示是 standalone 调试用的（2026-11-22：用户反馈正式演出不该出现）。
if (window.parent !== window) {
  const lockEl = document.getElementById('lock');
  if (lockEl) lockEl.style.display = 'none';
}
// ?prompt=0：外壳接管字幕层时，关掉本场景自带的提示文案
const HIDE_PROMPT = QS.get('prompt') === '0';

const channels = {
  lean: 0,               // 0 = 常态姿态, 1 = 吃面弯腰
  fovLean: 0,            // FOV 用的"慢半拍"跟随量（见 loop 里的 fovLagSec）
  steam: 0,              // 蒸汽强度
  drift: 1,              // 逐点漂浮的"开关/强度"（0 = 完全静止）
  driftScale: 1,         // ?drift= 的全局缩放（与 drift 分开，避免被姿态覆盖）
  driftAmp: CONFIG.drift.amp,  // 当前帧的基础幅度（米），每帧把慢呼吸算进去
  // NPC 点阵质感参数（点径/颗粒噪声/运动散射/残影）：直接引用 CONFIG.npc，
  // 调参台改一下，下一帧 applyUniforms 就读到新值，不需要重启。
  npc: CONFIG.npc,
  litProp: CONFIG.litProp,
  // 会走的蒙皮 NPC 的"按位置实时算"的环境光（见 gfx/litfield.js / config.litLive）。
  // 逐件开关在 props.json 的 litLive；这里传的是**对象引用**，调参台拖一下下一帧就变。
  litLive: CONFIG.litLive,
  // 景深：dof 是参数（CONFIG.dof 的引用，面板改一下下一帧生效），
  // dofTarget 是"焦点跟谁"——默认碗，结尾凝视时换成灶口（见 startGaze）。
  // dofLock 是"对话/特写锁定"的那把锁（at 非空就完全接管焦点），见 dofFocusOn/Off。
  dof: CONFIG.dof,
  dofTarget: CONFIG.refs.bowl,
  dofLock: _dofLock,
  fog: WORLD.fog,
  exposure: WORLD.exposure,
  far: WORLD.far,
  // 亮度 / 暖度 / 暗部抬升：数值来自 CONFIG.mood.keys 的关键帧，
  // 由 director 的 'mood' 步在吃面各阶段之间平滑推动（见 eatSteps / CONFIG.ending）。
  // 开场 = 第一口之前那一帧。
  bright: CONFIG.mood.keys.b1pre.bright,
  warmth: CONFIG.mood.keys.b1pre.warmth,
  lift: CONFIG.mood.keys.b1pre.lift,
  // 调试接管（?mood=1 的"实时接管"）：非 null 时直接覆盖上面三个值，
  // 不参与时间轴、也不会污染 ramp 的起点 —— 关掉（null）就立刻交还给时间轴。
  brightOverride: null,
  warmthOverride: null,
  liftOverride: null,
};
// 调试：?bright=1.2&warmth=0.5&lift=0.3 直接锁死三通道（走 override，不吃时间轴），
// 出静态对比图用。注意不能用"直接改 channels"，时间轴下一帧就会把它覆盖掉。
if (QS.has('warmth')) channels.warmthOverride = +QS.get('warmth');
if (QS.has('lift')) channels.liftOverride = +QS.get('lift');
if (QS.has('bright')) channels.brightOverride = +QS.get('bright');

const state = {
  bites: 0, busy: false, ending: false, focus: null,
  phase: (CONFIG.story && CONFIG.story.initial) || 'eat',   // 默认 eat → steam → ending
  time: 0,
};

// 阶段流转统一入口。默认剧情表在 CONFIG.story；改阶段只改数据，不改这里。
// 依赖：state.bites / state.phase；when 条件在 advancePhase 里解释。
function setPhase(name) {
  if (!name || state.phase === name) return false;
  const prev = state.phase;
  state.phase = name;
  state.ending = name === 'ending';
  if (QS.has('phaseLog')) console.log('[phase]', prev, '->', name);
  emit('phase:enter', { phase: name, prev });
  try { window.dispatchEvent(new CustomEvent('act2-phase', { detail: { phase: name, prev } })); } catch (e) { /* 非浏览器环境 */ }
  return true;
}

function advancePhase(eventName) {
  const table = (CONFIG.story && CONFIG.story.transitions) || [];
  for (const t of table) {
    if (t.on !== eventName) continue;
    if (t.from && t.from !== '*' && t.from !== state.phase) continue;
    if (t.when === 'all-bites' && state.bites < CONFIG.eat.bites) continue;
    if (setPhase(t.to)) return t.to;
    return null;      // 条件命中但状态没变（已经是目标阶段）
  }
  return null;
}

const BOWL_POS = V3(CONFIG.refs.bowl || [3.064, 0.730, -0.362]);
const STEAM_POS = V3(CONFIG.refs.steam);

// ---- 桌上一组东西的整体平移（桌子本身不动，见 boot）
// 四件小物件 + 人眼位一起走同一个位移向量，所以它们彼此的相对关系、以及跟人的相对关系都不变。
const SHIFT_IDS = ['B01', 'SAUCER', 'TISSUE', 'PHN', 'PWR'];
// 可以单独再推一层的物件（?tune=shift 的"单个物件"组）。顺序无关紧要，但必须在 SHIFT_IDS 里，
// 否则整组平移不会先把它写到基准位置，叠加就会错。
const ITEM_SHIFT_IDS = ['PWR', 'PHN'];
const _itemCur = new THREE.Vector3();
const _shiftDirW = new THREE.Vector3();      // 桌宽方向
const _shiftFwdW = new THREE.Vector3();      // 桌深方向
const _shiftBase = new Map();                // id → 物件的基准 uOrigin
const _shiftAtBase = new Map();              // id → 物件的基准 pr.at（PBR 手机/交互锚点读它）
const _shiftBowlBase = new THREE.Vector3();  // 碗位基准（面条/交互锚点都挂在它上面）
const _shiftCur = new THREE.Vector3();
const _eyeCur = new THREE.Vector3();         // 眼位平移（和 _shiftCur 分开：up 只加在这一份上）

/** along = 沿桌宽，across = 沿桌深（米），up = 沿世界 UP 抬降（米，只对眼位有效）。
 *  幂等：每次都从基准位置重算，不会越拖越偏。
 *  props / eye 两个开关分开：desk 调"桌上的东西"，view 调"人眼位"，互不影响。 */
function applyShift(along, across, what = 'both', up = 0) {
  const d = _shiftCur.set(0, 0, 0)
    .addScaledVector(_shiftDirW, along)
    .addScaledVector(_shiftFwdW, across);
  if (what === 'both' || what === 'props') {
    for (const id of SHIFT_IDS) {
      // ⚠ 是 getRec 不是 get：get() 返回 THREE.Points（没有 .mat），
      // 用它的话这里会静默跳过 —— 表现就是"滑条只动了视角、静物不动"（2026-11-18 用户抓到）。
      const r = layout.getRec ? layout.getRec(id) : null;
      const b = _shiftBase.get(id);
      if (r && b && r.mat && r.mat.uniforms && r.mat.uniforms.uOrigin) {
        r.mat.uniforms.uOrigin.value.copy(b).add(d);
      }
      // pr.at 必须同步：PBR 手机的位置、纸巾/料碟的交互锚点、充电时间线都读它。
      const a0 = _shiftAtBase.get(id);
      if (r && a0 && r.pr && Array.isArray(r.pr.at)) {
        r.pr.at[0] = a0[0] + d.x; r.pr.at[1] = a0[1] + d.y; r.pr.at[2] = a0[2] + d.z;
      }
    }
    BOWL_POS.copy(_shiftBowlBase).add(d);
    if (noodles && noodles.setBowl) noodles.setBowl(BOWL_POS);   // 面/汤/料跟着碗走
    // 单车物件微调（充电宝 / 手机）：在整组位移之上再叠一层。
    // 必须放在"整组已写回基准 + d"之后，这样每次都是从基准重算 → 幂等，滑条不会越拖越偏。
    for (const id of ITEM_SHIFT_IDS) {
      const o = CONFIG.itemShift && CONFIG.itemShift[id];
      if (!o) continue;
      const r = layout.getRec ? layout.getRec(id) : null;
      if (!r || !r.mat || !r.mat.uniforms || !r.mat.uniforms.uOrigin) continue;
      const e = _itemCur.set(0, 0, 0)
        .addScaledVector(_shiftDirW, o.along || 0)
        .addScaledVector(_shiftFwdW, o.across || 0)
        .addScaledVector(UP, o.up || 0);          // up 是竖直方向，不是世界 y
      r.mat.uniforms.uOrigin.value.add(e);
      if (r.pr && Array.isArray(r.pr.at)) {
        r.pr.at[0] += e.x; r.pr.at[1] += e.y; r.pr.at[2] += e.z;
      }
    }
  }
  // 眼位：两条水平轴 + 竖直的 up。**只换眼睛、不换朝向** —— 拖它相当于人往前/后/左/右挪一下。
  if (what === 'both' || what === 'view') {
    setEyeShift(_eyeCur.copy(d).addScaledVector(UP, up || 0));
  }
  refreshAnchors();
  return d;
}

/** 交互锚点在 register 时是 clone 的一份，拖滑条不会自己跟 —— 这里重新对一次。
 *  ⚠ 偏移量**只从 CONFIG.aim 取**（2026-11-22 之前这里又抄了一遍 0.09/0.07/0.03，
 *    改了注册处忘了这里，锚点就会被拖回旧值 —— 准心偏高的 bug 有一半是这个）。 */
function refreshAnchors() {
  if (!interact || !interact.get || !interact.get('bowl')) return;
  const AIM = CONFIG.aim || {};
  const dy = (k, fb) => (Number.isFinite(AIM[k]) ? AIM[k] : fb);
  const bump = (id, up) => {
    const r = layout.getRec(id);
    const it = interact.get(id);
    if (r && it && Array.isArray(r.pr.at)) it.anchor.copy(V3(r.pr.at)).addScaledVector(UP, up);
  };
  interact.get('bowl').anchor.copy(BOWL_POS).addScaledVector(UP, dy('bowl', 0.047));
  bump('tissue', dy('tissue', 0.043));
  bump('saucer', dy('saucer', 0.006));
  if (charge) {
    try {
      const c = charge.centers();
      const pb = interact.get('powerbank'), ph = interact.get('phone');
      if (pb && c && c.power) pb.anchor.copy(c.power);
      if (ph && c && c.phone) ph.anchor.copy(c.phone);
    } catch (e) { /* charge 还没绑定时忽略 */ }
  }
}

/** ---------------------------------------------------------------- 可交互提示框的定位
 *
 * 2026-11-22（第二版，按导演口径改）：
 *   "UI 可以跟随实际物体，但 ① 淡入淡出、缓慢移动 ② 大小和改之前差不多 ③ 统一放在交互物下方"
 *
 * 三条规则：
 *   ① **位置跟物件，但慢慢追**：目标 = 物件屏幕外接框的**下沿** + 14 px（外接框来自
 *      interact.screenBounds()，投影点云 bbox 的 8 个角），真正画出来的位置每帧朝目标做
 *      指数插值（时间常数 0.22 s，帧率无关）—— 镜头一转，字是"飘"过去的，不是瞬移。
 *      第一次出现 / 换了一件东西（目标跳 > 260 px）就直接到位，否则会从上一个物件飞过来。
 *      隐藏时不做插值，所以下次出现是从正确位置淡进来，不会先闪一下老位置。
 *   ② 淡入淡出交给 CSS（`#prompt` 的 opacity 过渡 0.55 s），这里只管位置。
 *   ③ 统一放在物件**下方**（画面上偏下的那一半），横向夹在视口里、纵向不许掉出屏幕。
 *      不用固定像素偏移：物件大小差太多（碗 104 px 高、料碟 24 px、充电宝 46 px）。
 */
const PROMPT_GAP = 14;         // 提示框与物件下沿之间的空隙（px）
const PROMPT_EDGE = 10;        // 离视口左右边缘至少留多少 px
const PROMPT_BOTTOM_SAFE = 64; // 底部给"点击画面锁定视角"那行留出的高度（px）
const PROMPT_TAU = 0.22;       // 跟随的时间常数（秒）：越大越黏、越小越跟手
const PROMPT_SNAP_PX = 260;    // 目标跳这么远（换了一件东西）就不插值，直接到位
let promptW = 0, promptH = 0;  // 最近量到的框尺寸（只在换文案时量，别每帧强制布局）
let promptText = '';
let promptX = 0, promptY = 0;  // 当前**画出来**的位置（每帧朝目标插值）
let promptShown = false;       // 上一帧可见吗（不可见时不做过渡）

/** 把当前焦点件的提示框摆到它下方。@param {object} item interact 的焦点记录
 *  @param {number} [dt] 本帧时长（秒）—— 缓动按它算，掉帧也不会变快 */
function placePrompt(item, dt = 1 / 60) {
  if (!item || !interact || !view) return;
  const vp = { w: innerWidth, h: innerHeight };
  const box = interact.screenBounds(item, view, vp);          // 物件在屏幕上的外接框
  const a = interact.project(item.anchor, view, vp);          // 兜底 / 横向对中都用锚点
  if (!a.visible) return;
  const ok = !!(box && box.visible);
  let top = (ok ? box.y1 : a.y) + PROMPT_GAP;                 // ← 物件**下方**
  // 快掉出屏幕 / 压到底部那行提示就往上顶（物件很大、贴到画面下沿时会发生）
  const maxTop = vp.h - promptH - PROMPT_BOTTOM_SAFE;
  if (top > maxTop) top = Math.max(PROMPT_EDGE, maxTop);
  const half = promptW * 0.5 + PROMPT_EDGE;
  const left = Math.min(Math.max(a.x, half), Math.max(half, vp.w - half));

  if (!promptShown || Math.hypot(left - promptX, top - promptY) > PROMPT_SNAP_PX) {
    promptX = left; promptY = top;                            // 第一次 / 换件：直接到位
  } else {
    const k = 1 - Math.exp(-Math.max(0, dt) / PROMPT_TAU);     // 帧率无关的指数缓动
    promptX += (left - promptX) * k;
    promptY += (top - promptY) * k;
  }
  promptEl.style.left = `${promptX.toFixed(1)}px`;
  promptEl.style.top = `${promptY.toFixed(1)}px`;
  promptEl.style.transform = 'translate(-50%,0)';
}

// ---------------------------------------------------------------- 摆位工具（凳子 / 任意静物 / 准星拾取）
// 数学、以及"为什么这么写"的坑，全在 scene/placement.js；这里只做注入。
//   ・axes 是 getter：桌面两条轴由下面 applyShift 那段按桌子的朝算出来，现在还是零向量；
//   ・getLook 也必须是 getter：look 是 const，且在本行之后才初始化，直接取值会踩 TDZ。
// 两个实例（seat = 孩子那张米色凳 / edit = 任意静物）在工厂里建好，boot 之前不调用任何方法。
const place = makePlacementTools({
  layout, view, canvas,
  getLook: () => look,
  axes: () => ({ u: _shiftDirW, v: _shiftFwdW }),
});
// 蒙皮 NPC 的摆位（?tune=npcplace）：和静物走两条写入路径，见 scene/npc-place.js 的头注释。
// look 用 getter 传：LookController 在装配完成之后才创建。
const npcPlace = makeNpcPlacement({
  layout, view,
  look: () => look,
  axes: () => ({ u: _shiftDirW, v: _shiftFwdW }),
});
const {
  stoolPos, applyStool, initStool, stoolInfo,
  pinkPos, applyPink, initPink, pinkInfo,
  aimAtStool, aimAtPink, doPick,
} = place;


// ---------------------------------------------------------------- 幼童 NPC 的实时覆盖（?tune=child）
// 朝向 / 坐高 / 手 / 光值 / 影子倍率的全部实现都在 scene/child-rig.js（连同两条必须守住的约定）。
// 这里只做注入：stoolPos 来自摆位工具，getLook 是 getter（look 是 const，初始化还在后面）。
const child = makeChildRig({ layout, stoolPos, getLook: () => look });
const {
  rec: childRec, pelvis: childPelvis,
  apply: applyChild, seatCheck: childSeatCheck,
  elbow: childElbow, shadeProbe: childShadeProbe, aim: aimAtChild,
} = child;


let noodles = null;
let steamPts = null;
let interact = null;       // B：可交互物注册表（boot 里建）
let charge = null;         // C：充电宝/手机时间线（boot 里建）
let sparkle = null;        // C：充好电后的白色粒子高光
let camera = null;         // 第三批：相机页转场（取景 RT + 屏幕 quad）
let intro = null;          // 入场状态机（§5.1）
let paperBurst = null;     // 抽纸的纸屑反馈
let saucerFx = null;       // 料碟撒料的飞行/落料
let vehicle = null;        // 后街车辆
// NPC 台词 + 锚点跟随便利对象（handle 见 scene/interactions.js 的 makeNpcTalk）
let talk = null;
let proxyShadow = null;    // 代理阴影：骨头胶囊 → 场景点压暗（见 scene/proxy-shadow.js）
let reflection = null;     // 地面湿反射：运行时 envmap 查表（见 gfx/reflection.js）
let story = null;          // 情节交互层（正片 = 完整；其它模式见 listenHost）
let listenHost = null;     // "只管聆听"的同款宿主（!STORY_MODE 时创建，见 LISTEN_OFF）
let walkInCues = null;     // "听完这段就有人走过来"的排点层（见 rig/walk-in.js）

// ---------------------------------------------------------------- 演出
const director = new Director({
  camera: view,
  channels,
  up: UP,
  refs: { steam: STEAM_POS, bowl: BOWL_POS },
  moodKeys: CONFIG.mood.keys,   // 'mood' 步用的关键帧表（改 config 即时生效）
  emit: (name, payload) => emit(name, payload),
  wash: (color, p) => { washEl.style.background = color; washEl.style.opacity = String(p); },
});
installDefaultSteps(director);

// 吃面时间轴：节奏在 CONFIG.eat，亮度/暖度的锚点在 CONFIG.mood.keys。
// 每一口走三拍：口前（b{n}pre）→ 口中（b{n}mid）→ 口后（b{n}post），
// 三拍之间靠 director 的 'mood' 步做 smoothstep（和前倾 lean 同进同出 0.6 s 进 / 1.3 s 出）。
// 口与口之间再补一条 preSec 的回落，把世界收到"下一口之前"的锚点（默认与上一口 post 相同，
// 所以数值上等于没有动作；只有你手动把 b2pre 调得和 b1post 不一样时才看得出来）。
const eatSteps = () => {
  const M = CONFIG.mood, K = M.keys;
  const n = Math.max(1, Math.min(CONFIG.eat.bites, state.bites + 1));   // 这是第几口
  // 时间点全部从 play/eat-timeline.js 推（三口音效长度不同，不能再手写减法对表）
  const sch = eatSchedule(CONFIG.eat, eatTakeFor(CONFIG.eat.audio.takes, n));
  const midKey = `b${n}mid`;
  const postKey = `b${n}post`;
  // 一口吃完后要落到的"下一口之前"：最后一口落到 steamIn（等凝视那一刻）
  const nextPreKey = n < CONFIG.eat.bites ? `b${n + 1}pre` : 'steamIn';
  // 亮度用 smoothstep 而不是线性：起手轻、收尾软，0.6 s 内 +6% 不会"啪"一下亮起来
  const ease = (p) => p * p * (3 - 2 * p);
  const steps = [
    // 两条通道同时进（parallel）。不能写成顺序步骤 —— director 是顺序执行的，
    // 0.6 s 会累成 1.2 s，把 eat:swap 整体推后。
    { type: 'parallel', dur: CONFIG.eat.in, steps: [
      { type: 'ramp', channel: 'lean', to: 1, dur: CONFIG.eat.in, ease },
      { type: 'mood', to: midKey, ease },
    ] },
    // ★ 镜头到位（lean=1）的这一刻：嗦面音效从这里起、料从这里开始消失。
    //   导演口径："运镜得运到位、到达碗边了，才能够播放吃面的音效，不然就错位了。"
    { type: 'emit', name: 'eat:arrive' },
    { type: 'wait', dur: sch.swapAt - sch.arriveAt },
    { type: 'emit', name: 'eat:swap' },
    { type: 'wait', dur: sch.doneAt - sch.swapAt },
    { type: 'emit', name: 'eat:done' },
    // 嗦完（arrive + particleSec）开始回正；咀嚼/吧唧就落在这 1.3 s 里
    { type: 'wait', dur: Math.max(0, sch.outStart - sch.doneAt) },
    // 回落后：比吃面中暗一点，但正好是下一口的起点
    { type: 'parallel', dur: CONFIG.eat.out, steps: [
      { type: 'ramp', channel: 'lean', to: 0, dur: CONFIG.eat.out, ease },
      { type: 'mood', to: postKey, ease },
    ] },
    { type: 'emit', name: 'eat:free' },
  ];
  // 口间回落放在 eat:free 之后：玩家可以立刻咬下一口（director 被新序列替换，
  // 这条回落自然中断，值从当前位置继续，不跳）。
  if (M.preSec > 0) steps.push({ type: 'mood', to: nextPreKey, dur: M.preSec, ease });
  return steps;
};

// ★ 一口面的"到点"动作：镜头刚到位（0.6 s）—— 嗦面音效 + 料开始消失。
// 为什么不在 startEat 里做：startEat 是"点了"，这一条是"低头到位"，
// 两者差 0.6 s，音效早起会听起来像"还没低头就嗦上了"（导演 2026-11-21）。
on('eat:arrive', () => {
  const n = Math.max(1, Math.min(CONFIG.eat.bites, state.bites + 1));
  const take = eatTakeFor(CONFIG.eat.audio.takes, n);
  // ?eatFx=0：关掉全部"播放侧修音"（软压缩 + 滤波）做 A/B；?eatFade=1.5：淡入淡出整体乘一个系数，
  // 用来现场对"够不够柔和"—— 都不用改数据表。
  // 淡入淡出另外还要乘总控的 CONFIG.mix.fade（MIX 台最上面那条"总淡化"）。
  const fxOn = QS.get('eatFx') !== '0';
  const mixFade = Math.max(0.05, Number.isFinite(+CONFIG.mix.fade) ? +CONFIG.mix.fade : 1);
  const fadeMul = (QS.has('eatFade')
    ? Math.max(0.1, Math.min(4, +QS.get('eatFade') || 1))
    : 1) * mixFade;
  // 嗦面音效：走**和聆听同一条通道** —— playWindow + exempt（直连 master，不被声音锁压）
  if (take && audio) {
    audio.playWindow({
      src: take.src, from: take.from, dur: take.dur, gain: take.gain,
      fadeIn: (take.fadeIn || 0) * fadeMul, fadeOut: (take.fadeOut || 0) * fadeMul,
      fadeShape: take.fadeShape || 'linear',   // 'cos' = 起收没有折角（消"硬切"）
      tame: fxOn ? (take.tame || null) : null, // 只看播放的软压缩（压"太炸"的那几下，文件不动）
      filter: fxOn ? (take.filter || null) : null,   // 播放侧频率整形（压一点高频，文件不动）
      exempt: true,
    }).then((h) => { state.eatAudio = h; }).catch(() => {});
  }
  // 料消失的总时长 = 嗦面那一段（CONFIG.eat.particleSec，三口统一 3 s）
  if (saucerFx) saucerFx.eatAway(performance.now(), CONFIG.eat.particleSec);
});

on('eat:swap', () => { if (noodles) noodles.setState(noodles.state + 1); });
on('eat:done', () => {
  state.bites++;
  // 世界亮度不再随吃面变化（设计 §5.4）；这里只推进咬数与面条状态。
  emit(EVENTS.BITE, { index: state.bites, total: CONFIG.eat.bites });
  if (interact && state.bites >= CONFIG.eat.bites) interact.setEnabled('bowl', false);
});
// 最后一口"回位"结束后才进入蒸汽阶段。
// 不能直接在 eat:done 里开新序列：director 是单序列的，eat 的前倾还没回位。
on('eat:free', () => {
  state.busy = false;
  if (story) story.onBiteEnd();          // 情节层：推进状态 / 起蒸汽台阶 / 记口末时刻
  // 阶段推进要**无条件**执行（mood / 蒸汽 / 旧版凝视都看它），副作用先拿到手。
  const phaseNow = advancePhase('eat:free');
  // 【凝视】只属于旧版（无情节层）：一开，灶口就出白框，一点就推镜转场。
  // 情节层里 2→3 幕换成了【拿起手机】（STORY.gates 的 transition 闸门在 60% 时点亮），
  // 所以这里必须让位，否则闸门不管它（gates 里已经没有 steam 这一项）会一直亮着。
  if (!story && phaseNow === 'steam' && interact) interact.setEnabled('steam', true);
});
on(EVENTS.ENDING_BEGIN, () => { advancePhase('ending:begin'); });

// 凝视灶口：推镜 + 蒸汽升满 + 泛白停住（不转黑）
function startGaze() {
  if (state.ending) return;
  state.busy = true;
  state.focus = null;
  promptEl.classList.remove('on');
  // 景深：结尾推镜是"看蒸汽"，焦点要跟着挪过去 ——
  // 不然镜头推到 2 m 处、焦点还锁在碗上，蒸汽是糊的、碗反而最清楚，整段反了。
  // 同时切成 bowl 模式（死跟目标）：推镜过程中眼到灶口的距离一直在变，auto 的俯仰映射不适用。
  channels.dofTarget = CONFIG.refs.steam;
  CONFIG.dof.mode = 'bowl';
  emit(EVENTS.ENDING_BEGIN);
  director.play(CONFIG.ending.steps, () => {
    document.title = 'END';
    notifyParentTransition();
  });
}

// 世界亮度恒定：开场即"全开"，之后不再变化。
// 保留 layout.applyClarity / audio.setClarity 的调用，避免留下中途断掉的接线。
function applyWorld() {
  // ?freeze=1 时关掉暗角的 1.2 s CSS 过渡：对比图必须逐像素可复现
  if (FREEZE) vigEl.style.transition = 'none';
  // 暗角默认已搬进合成 shader（CONFIG.vig）；DOM 那层只在 ?vig=css 时用，
  // 其余情况必须显式藏掉，否则会和 shader 那圈叠成"压两次"。
  vigEl.style.opacity = CONFIG.vig.css ? WORLD.vignette.toFixed(3) : '0';
  layout.applyClarity(1);
  audio.setClarity(1);
  // L2 地面光池：中心 = 灶口，强度来自 CONFIG.mood；?pool=0 可关（A/B 用）
  // 防御：stage.pool 是 2026-11-17 新加在 Stage 构造里的。浏览器若缓存了旧 stage.js，
  // 这里直接赋值会抛 TypeError 并中断 boot（实测黑屏，Console 指向本行）。
  if (stage.pool) {
    stage.pool.pos = CONFIG.refs.steam;
    stage.pool.gain = QS.get('pool') === '0' ? 0 : CONFIG.mood.poolGain;
  }
}



// ---------------------------------------------------------------- 输入
// 视角：标准 FPS 逻辑——点一下画面锁定指针，之后鼠标动多少就转多少。
// 没锁定时保留拖拽作为兜底（浏览器拒绝 pointerlock 时还能玩）。
// B：鼠标白环由外壳统一提供，本场景不再自己画准星/光标。
const DEG = Math.PI / 180;
// 视角控制器：鼠标只写 target，view.yaw/pitch 由它统一同步（S1 无平滑，行为与旧代码一致）。
// 之后加平滑/静止晃动/仰角软边界都只改 src/scene/look.js，不再散落到各个赋值点。
const look = new LookController(view, CONFIG.look, RIG.yaw, CONFIG.startPitch * DEG);
let FOV_OVERRIDE = 0;                        // ?phoneClose 等调试机位用（0 = 用姿态 FOV）
let CLOSE_PHONE = null;                      // ?phoneClose=1 时把眼位抬到手机上方俯视
let drag = false, px = 0, py = 0;
let dragDistance = 0;
let skipMove = false;                        // 刚锁定指针时浏览器会甩一个大 delta，丢掉它

const locked = () => document.pointerLockElement === canvas;

function lookBy(dx, dy) {
  if (state.busy || state.ending || camera?.frozen) return;
  // 灵敏度按 FOV 缩放：吃面收窄到 42° 时同步放慢，避免"碗看起来在抖"。
  look.look(dx, dy, view.fov / CONFIG.fov);
}

canvas.addEventListener('click', () => {
  if (!locked()) {
    const wasDrag = dragDistance > 4;
    dragDistance = 0;
    if (wasDrag) return;
    // 相机页会清掉普通焦点，直接把短按交给快门。
    if (!camera?.active) {
      try {
        const request = canvas.requestPointerLock?.();
        request?.catch(() => {});
      } catch { /* 仍可拖动转视角 */ }
    }
  }
  onClickActivate();
});
canvas.addEventListener('mousedown', e => {
  if (e.button !== 0) return;
  drag = true;
  dragDistance = 0;
  px = e.clientX;
  py = e.clientY;
});
addEventListener('mouseup', e => { if (e.button === 0) drag = false; });
addEventListener('mousemove', e => {
  if (locked()) {
    if (skipMove) { skipMove = false; return; }
    lookBy(e.movementX || 0, e.movementY || 0);
    return;
  }
  if (!drag || state.busy || state.ending || camera?.frozen) return;
  const dx = e.clientX - px, dy = e.clientY - py;
  dragDistance += Math.hypot(dx, dy);
  lookBy(dx, dy);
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
// 左键单击触发当前交互，或在相机页按快门。
function onClickActivate() {
  if (state.busy || state.ending) return;
  if (camera && camera.active) { camera.shutter(performance.now()); return; }
  if (interact) interact.activate();
}

// 第三批：外壳转发快门（与 __act2.camera.shutter() 双入口幂等：state!=='camera' 时不生效）
addEventListener('act2-shutter', () => {
  if (camera) camera.shutter(performance.now());
});

// 老板抬头：情节层（或外壳）一句 dispatchEvent(new Event('act2-boss-look')) 即可。
// 动作本身是叠在脖子上的曲线，不是切 motion —— 所以任何时候触发都不会跳。
addEventListener('act2-boss-look', () => {
  const rec = (layout.items || []).find((x) => x.isRig && x.pr.id === 'npc_boss');
  const m = rec && rec.instance && rec.instance.motion;
  if (m && m.forceLookUp) m.forceLookUp();
});

function startEat() {
  state.busy = true;
  promptEl.classList.remove('on');
  state.focus = null;
  if (interact) interact.clearFocus();
  // 这一口的时间表（低头 0.6 → 起声 → 嗦完回正 → 放开手）；三口的音效长度不同
  const n = Math.max(1, Math.min(CONFIG.eat.bites, state.bites + 1));
  const take = eatTakeFor(CONFIG.eat.audio.takes, n);
  const sch = eatSchedule(CONFIG.eat, take);
  const total = sch.freeAt;                       // 这一口"到手"的总时长
  if (story) story.onBiteStart(total);            // 情节层：吃满系数 / 状态渐变都按真实时长走
  // 声音锁：压到 max(回正结束, 最后一段声音结束)，到点自动松（引用计数，不和聆听互相踩）
  const A = CONFIG.eat.audio;
  const duckHost = story || listenHost;
  if (duckHost && typeof duckHost.duckHold === 'function') {
    duckHost.duckHold('eat', sch.duckUntil, {      // 从"点击"算起，duckUntil 与它同一根轴
      to: A.duckTo, inSec: A.duckInSec, outSec: A.duckOutSec,
      shell: A.shell, shellFadeSec: A.shellFadeSec,
    });
  }
  // 料消失与音效都挪到 eat:arrive（镜头到位那一刻），见下面的 on('eat:arrive')
  director.play(eatSteps());
}

// ---------------------------------------------------------------- 启动
async function boot() {
  // 真人步态片段包（tools/retarget_cmu_act2.py 的产物）：走路 NPC 的姿势来源。  // 必须在 layout.load 之前 —— 建人的时候 createMotion 就要读它。
  // 读不到不报错：gait.js 会停在 rest 姿势（不动，但整幕照常跑）。
  await loadGaitPack('./data/clips/index.json');
  setGaitForceOld(QS.get('gait') === 'old');   // A/B：?gait=old 把 gait 全打回正弦步态
  // 并发取 bin（默认 6），并把字节写进本地缓存 —— 见 core/assetcache.js
  await layout.load('./props.json', { concurrency: CONFIG.net.concurrency });

  // ?pause=always|never|<0..1>："路过停顿"的触发覆盖（正常是每趟按 (id,轮次) 确定性掷骰）。
  // 出图/验收要"这趟一定停"或"一定不停"，就别去改 props。
  if (QS.has('pause')) {
    const pv = QS.get('pause');
    for (const r of layout.items) if (r.isRig && r.instance) r.instance.pauseOverride = pv;
  }

  // ---------------------------------------------------------- 桌上一组东西的整体平移
  // 桌子本身不动；只挪「碗 / 纸巾 / 手机 / 充电宝」+ 人眼位，四件东西彼此、以及跟眼位
  // 的相对关系保持不变。位移沿**桌子自己的两条轴**分解（yaw 44.5°，跟世界 xy 不平行）。
  // 调参：?tune=shift（滑条实时生效），或 URL 覆盖 ?shiftAlong=/?shiftAcross=。
  {
    const YAW_T = 44.5 * Math.PI / 180;
    const fwdT = new THREE.Vector3(Math.sin(YAW_T), 0, Math.cos(YAW_T));
    fwdT.addScaledVector(UP, -fwdT.dot(UP)).normalize();
    _shiftDirW.copy(fwdT).negate();                       // 桌宽方向（= 原来拼桌那张的方向）
    _shiftFwdW.crossVectors(UP, _shiftDirW).negate();     // 桌深方向
    for (const id of SHIFT_IDS) {
      const r = layout.getRec ? layout.getRec(id) : null;
      if (r && r.mat && r.mat.uniforms && r.mat.uniforms.uOrigin) {
        _shiftBase.set(id, r.mat.uniforms.uOrigin.value.clone());
      }
      if (r && r.pr && Array.isArray(r.pr.at)) _shiftAtBase.set(id, r.pr.at.slice());
    }
    _shiftBowlBase.copy(BOWL_POS);
    const qa = QS.has('shiftAlong') ? +QS.get('shiftAlong') : CONFIG.propShift.along;
    const qc = QS.has('shiftAcross') ? +QS.get('shiftAcross') : CONFIG.propShift.across;
    applyShift(Number.isFinite(qa) ? qa : 0, Number.isFinite(qc) ? qc : 0, 'props');
    applyShift(CONFIG.eyeShift.along || 0, CONFIG.eyeShift.across || 0, 'view',
             CONFIG.eyeShift.up || 0);
  }
  // ---------------------------------------------------------- 孩子那张凳子（S02_D）
  // 位置 = 原来被删掉的拼桌中心；?tune=seat 可实时拖动，?seatU/?seatV/?seatYaw 直接钉值出图。
  {
    if (QS.has('seatU')) CONFIG.stool.u = +QS.get('seatU') || 0;
    if (QS.has('seatV')) CONFIG.stool.v = +QS.get('seatV') || 0;
    if (QS.has('seatYaw')) CONFIG.stool.yaw = +QS.get('seatYaw') || 0;
    const p = initStool();
    if (p) {
      const i = stoolInfo();
      console.log(`[stool] ${i.id} at (${i.at.map((v) => v.toFixed(3)).join(', ')}) ` +
                  `U ${i.u.toFixed(2)} V ${i.v.toFixed(2)} h ${i.h.toFixed(3)} 距眼 ${i.dist.toFixed(2)} m`);
    } else {
      console.warn(`[stool] props.json 里没有 ${CONFIG.stool.id}，凳子摆位调参台会空转`);
    }
  }
  // ---------------------------------------------------------- 物件摆位编辑器（?tune=pink）
  // 默认选中 pink_stool；面板上可以切到场景里任何一件静物（CONFIG.pink.sel）。
  // ?pinkSel=ID 直接钉住要调的那件，?pinkU/?pinkV/?pinkYaw 钉偏移，?pinkOn=0 收起。
  {
    if (QS.has('pinkSel')) CONFIG.pink.sel = QS.get('pinkSel');
    if (QS.has('pinkU')) CONFIG.pink.u = +QS.get('pinkU') || 0;
    if (QS.has('pinkV')) CONFIG.pink.v = +QS.get('pinkV') || 0;
    if (QS.has('pinkYaw')) CONFIG.pink.yaw = +QS.get('pinkYaw') || 0;
    if (QS.has('pinkOn')) CONFIG.pink.on = QS.get('pinkOn') !== '0';
    const p = initPink();
    if (p) {
      const i = pinkInfo();
      console.log(`[place] 选中 ${i.id} at (${i.at.map((v) => v.toFixed(3)).join(', ')}) ` +
                  `U ${i.u.toFixed(2)} V ${i.v.toFixed(2)} yaw ${i.yaw}° h ${i.h.toFixed(3)} ` +
                  `距眼 ${i.dist.toFixed(2)} m　可摆 ${i.count} 件`);
    } else {
      console.warn('[place] 没选中任何可摆物件（props.json 里没有 pink_stool？）');
    }
  }
  // ---------------------------------------------------------- 幼童 NPC（child_01）
  // 默认值就是出厂值，所以这里调不调都一样；?tune=child 打开后才能真正用得上。
  {
    if (applyChild()) {
      const s = childShadeProbe();
      console.log(`[child] yaw ${CONFIG.child.yaw}°  光影 正/顶/侧 ${s.front}/${s.top}/${s.side}  对比 ${s.contrast}:1`);
    } else {
      // 这句话以前写的是"props.json 里没有 child_01" —— 其实绝大多数情况是**在 props 里、
      // 但那一件的 bin 没载进来**（layout 单件失败会留占位）。把失败列表一起打出来，省得查错方向。
      const failed = (layout.failed || []).map((f) => f.id);
      console.warn(`[child] ${CONFIG.child.id} 没能用上`
        + `（props 里${layout.getRec(CONFIG.child.id) ? '有' : '没有'}这件；layout 失败：${failed.join('、') || '无'}）`
        + '　—— 他身上的【聆 听】也会跟着没有');
    }
  }
  // 桌面反弹光（"真光源"）：位置 = T01 的世界包围盒中心（桌子是世界坐标烘死的，没有 uBasis）。
  // 强度不在这里定死 —— stage.applyUniforms 每帧乘 mood.bright，吃面提亮时反弹一起变强。
  const t01pts = layout.get('T01');       // layout.get 返回的是 Points 本身，不是 rec
  if (t01pts && t01pts.geometry) {
    const bb = new THREE.Box3().setFromBufferAttribute(t01pts.geometry.getAttribute('position'));
    const bc = bb.getCenter(new THREE.Vector3());
    const B = CONFIG.litProp.bounce || {};
    stage.bounce = {
      pos: [bc.x, bc.y, bc.z],
      colour: B.colour || [1.0, 0.97, 0.90],
      gain: B.on === false ? 0 : (B.gain ?? 0.55),
      falloff: B.falloff ?? 1.6,
    };
    console.log('[bounce] table', bc.toArray().map((v) => +v.toFixed(2)), 'gain', stage.bounce.gain);
  }
  // 代理阴影：每帧按骨骼位置生成胶囊，场景点被挡住 sign 光时压暗。
  //   ?pshadow=0 关（干净 A/B）　?pshadow=2 诊断视图（遮挡率画成品红）
  proxyShadow = new ProxyShadow(CONFIG.shadow);
  if (QS.get('pshadow') === '0') proxyShadow.setEnabled(false);
  // 点溅射阴影图（P3）：静物用自己的点集沿光线投影 —— 影子是物件自己的形状。
  // 没有 float RT 支持的机器静默回退到 OBB 盒子投影（那条还在，只是默认让位）。
  //   ?smap=0 关掉回退盒子　?obb=1 强制盒子（A/B 用）
  if (CONFIG.shadow.map && CONFIG.shadow.map.enabled !== false && QS.get('smap') !== '0') {
    const { SplatShadowMap, splatShadowSupported } = await import('./gfx/shadowmap.js');
    if (splatShadowSupported(stage.renderer)) {
      const smap = new SplatShadowMap(stage.renderer, CONFIG.shadow.map);
      const casterRecs = layout.items
        .filter((r) => !r.isRig && r.pts && r.pr && r.pr.shadow !== 0
                    && r.pts.userData && r.pts.userData.shadowReceive
                    && r.pr.id !== 'scene' && r.pts.geometry
                    && r.pr.role !== 'vehicle')      // 车在街对面，投进来只会把包围球撑大
        .map((r) => ({ pts: r.pts, mat: r.mat, id: r.pr.id }));
      smap.setCasters(casterRecs);
      stage.shadowMap = smap;
      SHADOW_U.uShObbOn.value = 0;         // 盒子投影退场（?obb=1 可以把它叫回来做 A/B）
      console.log('[shadowmap] casters', casterRecs.length, casterRecs.map((c) => c.id).join(','),
                  JSON.stringify(smap.stats()));
    } else {
      console.warn('[shadowmap] 这台机器没有 float 颜色附件，回退 OBB 盒子投影');
    }
  }
  if (QS.get('obb') === '1') SHADOW_U.uShObbOn.value = 1;
  if (QS.get('pshadow') === '2') proxyShadow.setDebug(true);
  // P2 地面接触阴影（老版本：加载时把静物 OBB 投进 scene 点色）**已退役**。
  // 退役原因有两条：
  //   ① 它烘的是"点色"，而地面光池是运行时 `c += 暖光`，加法在压暗之后 ——
  //      影子每帧都被重新填满（凳子/桌子脚下一条影都看不见，用户就是这个反馈）；
  //   ② 烘死之后不跟 mood：吃面段提亮，影子的绝对量不动，相对占比掉没。
  // 现在静物的接触影走 ProxyShadow 的"接触暗斑"通道（每帧、在加法之后压暗），
  // 老的 groundshadow.js 已删除，别再把两条路同时打开（会双重压暗）。
  // P3：地面湿反射 —— 运行时 envmap 查表（顶点里算，没有新 pass）。
  //   ?refl=0 关　?refl=2 诊断视图（反射贡献画成品红）　?tune=refl 调参
  reflection = new GroundReflection(CONFIG.refl);
  if (QS.get('refl') === '2') reflection.setDebug(true);
  // ① PBR 手机（默认启用；?pbrOff=1 用于对照/排障，届时手机位置为空）
  // 手机显隐的唯一权威是 props.json 的 pr.visible（charge 时间线会把它打开），
  // 这里不再顺手改 pts.visible —— 那样会在 PBR 载入/失败的瞬间把手机吃掉。
  window.__phnRec = layout.getRec('PHN');
  window.__timings = window.__timings || {};
  window.__timings.ready = performance.now();
  // 注意：这里**不要**因为"PBR 启用"而隐藏点云手机。
  // PBR 网格在主管线里画不出来（见下面 loop 里那段注释），隐藏点云 = 桌面上彻底没有手机。
  if (!QS.has('pbrOff')) {
    // 懒加载：场景就绪后再载 3MB GLB，避免拖慢入场；freeze 取证时同步加载
    const loadPbr = async () => {
      try {
        const t0 = performance.now();
        const { GLTFLoader } = await import('../vendor/three/loaders/GLTFLoader.js');
        const loader = new GLTFLoader();
        const gltf = await loader.loadAsync('../../../scenes/act1-phone/act1-scene/assets/k100.glb');
        const root = gltf.scene;
        const pmrem = new THREE.PMREMGenerator(stage.renderer);
        // 优先用现成 envmap（equirect → PMREM）；失败再退回自造环境
        let env = null;
        try {
          // M0：环境图从当前 scene.bin 在手机位置烘出来，已入库；
          // 不再依赖队友机器的 _work/ref-act2-scene 路径。
          const tex = await new THREE.TextureLoader().loadAsync('./assets/env_phone.png');
          tex.mapping = THREE.EquirectangularReflectionMapping;
          tex.colorSpace = THREE.SRGBColorSpace;
          env = pmrem.fromEquirectangular(tex).texture;
          console.log('[pbrPhone] assets/env_phone.png → PMREM ok');
        } catch (e) {
          const envScene = new THREE.Scene();
          const mk = (col, x, y, z, sz) => {
            const m = new THREE.Mesh(new THREE.PlaneGeometry(sz, sz), new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide }));
            m.position.set(x, y, z); m.lookAt(0, 0, 0); envScene.add(m);
          };
          mk(0xffd7a8, -2, 1, 1, 3); mk(0x8899bb, 2, 0.5, -1, 2); mk(0x442211, 0, -1, 0, 4);
          env = pmrem.fromScene(envScene, 0.05).texture;
          console.log('[pbrPhone] envmap fallback (procedural)');
        }
        const lights = new THREE.Group();
        lights.add(new THREE.AmbientLight(0xffe6cc, 0.35));
        const key = new THREE.DirectionalLight(0xffd9b0, 1.2); key.position.set(3, 4, -2); lights.add(key);
        const fill = new THREE.PointLight(0x9fb6d8, 0.8, 8); fill.position.set(-2, 2, 2); lights.add(fill);
        stage.scene.add(lights);
        root.traverse((o) => {
          if (o.isMesh && o.material) {
            o.material.envMap = env; o.material.envMapIntensity = 0.9;
            o.material.needsUpdate = true;
          }
        });
        const screenDir = UP.clone().negate().normalize();
        const f = new THREE.Vector3(0, 0, 1);
        const r = new THREE.Vector3().crossVectors(screenDir, f).normalize();
        const f2 = new THREE.Vector3().crossVectors(r, screenDir).normalize();
        const m4 = new THREE.Matrix4().makeBasis(r, f2, screenDir);
        root.quaternion.setFromRotationMatrix(m4);
        const phn = layout.getRec('PHN');
        root.position.copy(phn ? V3(phn.pr.at) : new THREE.Vector3(3.24, 0.729, -0.472));
        root.userData.phoneRoot = true;
        stage.scene.add(root);
        // 只记下引用，**不动点云手机的显隐**（那由 props.visible + charge 时间线说了算）
        if (phn) window.__phnRec = phn;
        window.__pbrPhone = root;
        window.__timings.pbrLoaded = performance.now();
        console.log('[pbrPhone] loaded', root.children.length, 'in', Math.round(performance.now() - t0), 'ms');
      } catch (e) {
        console.warn('[pbrPhone] failed', e);
        // 失败兜底：恢复点云手机，避免桌面上"手机消失"
        if (window.__phnRec) window.__phnRec.pts.visible = true;
      }
    };
    if (FREEZE) await loadPbr();          // freeze 只渲染 3 帧：必须先把 PBR 载入
    else setTimeout(loadPbr, 1200);
  }

  // 调试：?hide=ID1,ID2 隐藏指定道具（隔离识别用）
  // 必须走 layout.hide()：后面 applyWorld() → applyClarity(1) 会重算 visible，
  // 直接改 pts.visible 会被它覆盖（以前就是这么被"点亮"回来的）。
  if (QS.has('hide')) layout.hide(QS.get('hide').split(',').filter(Boolean));
  // 调试：?drift=N 全局缩放逐点漂浮（A/B 对照用）。
  // 注意不能直接改 material.uniforms.uDrift —— applyUniforms 每帧都会覆盖它，
  // 必须走 channels.driftScale 这条每帧参与计算的通道。
  if (QS.has('drift')) channels.driftScale = +QS.get('drift');
  // 面条：Astra 的真资产（四态 × 面/汤/配料/残渣）
  // 面条的 16 个 bin 不在 props.json 里，所以缓存版本要再掺一份 noodles.json 的哈希，
  // 否则"只重烘面条"会读到旧缓存（props.json 没变 → 版本没变）。
  const { data: noodleCfg, hash: noodleHash } = await fetchJSON('./noodles.json');
  noodles = new BinNoodles(stage, BOWL_POS, UP, noodleCfg);
  await noodles.load({
    concurrency: CONFIG.net.concurrency,
    version: `${assetVersion()}.n${noodleHash}`,
  });

  // 调试：?state=0..3 直接看某一态；?tour=1 每 1.6 秒轮播
  if (QS.has('state')) noodles.setState(+QS.get('state') || 0);
  if (QS.has('tour')) {
    let k = +QS.get('state') || 0;
    setInterval(() => { k = (k + 1) % 4; noodles.setState(k); }, 1600);
  }

  // 桌面色/阴影都在离线烘焙里（tools/bake_props_lit.py）：
  //   默认 = 2026-11-19 定稿的扫描绿桌（T01_green_rt.bin：Tripo 扫描件 + 2048² 贴图，309k 点）；
  //   ?table=old   = 上一版（props 的 T01，M_TableGreen + despeckle，2334 顶点色插值）；
  //   ?table=green = 同 ?table=old 的显式旧写法（保留兼容）；?table=flat = 白桌·无纹理版（A/B before）。
  //   ?table=scan  = 默认值的显式写法（保留兼容，以前必须敲它才看得到新桌）。
  // 2026-11-19：扫描桌定稿后从"要加参数才看得到"改成**默认**。
  //   理由很实际：默认网址打开看到的必须是定稿那张，否则每次验收都要记得敲参数，
  //   而"改了但看起来没改"会被误判成缓存问题（真事：2026-11-19 用户报"桌子没变"）。
  const tableMode = QS.get('table');
  // 扫描版绿桌：桌面 2mm / 腿框 4mm，309k 点，带逐点 roughness/metalness。
  // 点径必须走 dotRatio 而不是绝对 px：绝对 px 的 cap 在近景没有约束力，
  // ps 会被算成 3 倍点距，点互相覆盖 → 桌面又糊回一块（这正是老桌"像光滑贴图"的成因之一）。
  const SCAN_BIN = './data/T01_green_rt.bin';
  // ?tableBin=./data/_t01/xxx.bin  通用调试口：任意 bin 当 T01_alt 载入（调桌面用，不动原始 bin）
  const tableBin = QS.get('tableBin');
  // tableAlt = 另加一张 T01_alt 并隐藏本体（null = 直接用 props 里的 T01 本体）。
  //   没写 table 参数 = scan；?table=old = 不加 alt，直接看老桌。
  const tableAlt = (tableBin || tableMode === 'old') ? null
    : (tableMode === 'green' || tableMode === 'flat') ? tableMode
      : 'scan';
  const isScan = tableAlt === 'scan';
  if (tableAlt) {
    // 关掉本体要走 pr.visible，不能只写 pts.visible：
    // applyClarity 每帧按 pr.visible 重算可见性，直接改 pts.visible 会被它覆盖回来，
    // 结果是两张桌子同时在场、共面 z-fighting（?table=green 从上线起就是这个状态）。
    // 写成 pr.visible=false 之后 applyClarity 会跳过它，pts 保持 add 时的 false。
    const baseRec = layout.getRec('T01');
    if (baseRec) { baseRec.pr.visible = false; baseRec.pts.visible = false; }
    const bin = tableBin || (isScan ? SCAN_BIN
      : (tableAlt === 'green' ? './data/T01_table_lit.bin' : './data/T01_table_lit_white_flat.bin'));
    // 点径策略：扫描件按「点径≈间距的倍数」，其余沿用原来的绝对 px
    const dot = isScan ? { dotRatio: 1.25 } : { dotPx: 14 };
    // lit 必须显式传：geometryFromBin 靠它决定 20 B 还是 16 B 的步长。
    // 漏掉会按 16 B 去读 20 B 的 bin —— 点数变成 n·1.25、位置全是错的，
    // 而画面看起来只是"桌子有点糊"，很难发现（?table=green 长期踩了这个坑）。
    // 受光参数一律从 T01 本体抄，避免两版桌子曝光/反光不一致。
    const t01pr = (layout.getRec('T01') || {}).pr || {};
    const litOpts = {
      lit: t01pr.lit || 'runtime',
      litAmb: t01pr.litAmb, litDir: t01pr.litDir, litSheen: t01pr.litSheen,
      litGain: t01pr.litGain,
    };
    // 桌子是**世界坐标预烘**的（at 0,0,0 / 无 space:local），但它自己转了 44.5°。
    // 影子要按桌子自身的朝向盒量，否则世界 AABB 会大一圈（桌前沿外多 0.28 m 方角）。
    // ?tableYaw= 可覆盖（换摆位/换模型时用）。
    const tableYaw = QS.has('tableYaw') ? +QS.get('tableYaw') : 44.5;
    const tableOpts = { at: [0, 0, 0], yaw: 0, shadowYaw: tableYaw, ...litOpts, ...dot, kind: 'prop' };
    await layout.add({ id: 'T01_alt', bin, ...tableOpts });
  }
  const table = layout.getRec(tableAlt ? 'T01_alt' : 'T01');
  if (table) {
    // 2026-11-17：默认已从白桌改成绿桌（props 的 T01.bin），日志不能再写死 "white(textured)"，
    // 直接打实际 bin 路径 —— 排查"桌子颜色不对"时这行是第一现场。
    console.log('[table] mode =', tableBin ? 'tableBin' : (tableMode || 'scan(default)'), '·', table.pr.bin || '(no bin)');
  }

  // 蒸汽几何（A3：两层粒子 + 软粒子/遮挡/散射，材质见 gfx/materials.js 的 STEAM_*）
  //   hot  = 灶口热核：小、快、亮、上升快
  //   cool = 外围冷雾：大、慢、淡、扩散大
  const steamCfg = CONFIG.steam || {};
  const N_HOT = steamCfg.hot ?? 520, N_COOL = steamCfg.cool ?? 900;
  const N = N_HOT + N_COOL;
  const arr = new Float32Array(N * 3), layer = new Float32Array(N);
  const rng = mulberrySeq(777);
  let k = 0;
  for (let i = 0; i < N; i++) {
    const hot = i < N_HOT;
    const spread = hot ? 0.16 : 0.40;                    // 横向分布（world 单位，后面乘 grow）
    arr[k*3] = (rng() - 0.5) * 2 * spread;
    arr[k*3+1] = (rng() - 0.5) * 2 * spread;
    arr[k*3+2] = hot ? (0.030 + rng() * 0.045) : (0.055 + rng() * 0.080);  // 基础尺寸
    layer[k] = hot ? 0 : 1;
    k++;
  }
  const steamGeo = new THREE.BufferGeometry();
  steamGeo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
  steamGeo.setAttribute('aLayer', new THREE.BufferAttribute(layer, 1));
  steamGeo.boundingSphere = new THREE.Sphere(STEAM_POS.clone(), 6);
  steamPts = new THREE.Points(steamGeo, makeSteamMaterial(STEAM_POS, {
    soft: steamCfg.soft ?? 0.22,
    scatter: steamCfg.scatter ?? 0.22,
    warm: steamCfg.warm ?? [1.0, 0.96, 0.90],
    intensity: steamCfg.intensity ?? 1.0,
  }));
  steamPts.frustumCulled = false;
  // 蒸汽浓度滑块（CONFIG.steam.intensity），?steamIntensity=N 覆盖（出对比图用，不改默认）
  if (QS.has('steamIntensity')) {
    steamPts.material.uniforms.uIntensity.value = +QS.get('steamIntensity');
  }
  // 诊断：?steamDebug=1 输出遮挡率灰图；?steamFlip=1 翻转深度采样方向（排查朝向）
  if (QS.has('steamDebug')) steamPts.material.uniforms.uDebug.value = 1;
  if (QS.has('steamFlip')) steamPts.material.uniforms.uFlipDepth.value = 1;
  stage.add(steamPts, 'steam');

  // D0：两张拼桌（接缝）+ 远处一张：复用 T01 的世界坐标点云，克隆材质并平移
  const t01 = layout.get('T01');
  if (t01) {
    const UPv = UP;
    const dir = new THREE.Vector3().crossVectors(UPv, new THREE.Vector3(Math.sin(44.5 * Math.PI / 180), 0, Math.cos(44.5 * Math.PI / 180))).normalize();
    const addTable = (offset) => {
      const m = t01.material.clone();
      m.uniforms.uOrigin.value.copy(t01.material.uniforms.uOrigin.value).add(offset);
      const pts = new THREE.Points(t01.geometry, m);
      pts.frustumCulled = false;
      // ⚠ 别只写 id：这些是**拼桌副本**，光影语义必须和主桌一致 ——
      //   缺 shadowReceive 就不接投影，缺 litEnv0/litDir0 就吃不到 ?tune=lit 的全局倍率
      //   （2026-11-18 踩过：调大环境光，桌子纹丝不动，因为它们不是同一个 userData）。
      pts.userData = { ...t01.userData, id: 'table_dup' };
      stage.add(pts, 'prop');
      return pts;
    };
    // 2026-11-18 用户：保留左边两块板子（= T01 本体，折叠桌自带的那两片），
    // 右边拼接的那张去掉，给身后的 NPC 让位。
    // 保留成开关而不是删代码：以后想把桌子摆回来，改这里一行即可。
    if (CONFIG.table && CONFIG.table.dup) addTable(dir.multiplyScalar(CONFIG.table.dupOffset ?? 0.61));
    // 第三张（远处）：2026-11-16 用户指出它正好落在 S02 凳子后方、绿色桌腿露在画面里，
    // 判定为"不该有的桌子"，直接删除（不是隐藏，是不再创建）。
    // addTable(new THREE.Vector3(0.8, -0.55, 4.4));
  }


  // ---------------------------------------------------------------- B：可交互物注册表
  // 碗 / 蒸汽 / 纸巾 / 料碟 的注册在 scene/interactions.js；
  // 这里只把状态机和几个锚点注进去，返回的纸屑/撒料特效交给 loop 逐帧驱动。
  interact = new Interactables(CONFIG.interaction || {});
  {
    const fx = registerTableInteractions({
      interact, layout, stage, state, startEat, startGaze, BOWL_POS, STEAM_POS,
    });
    paperBurst = fx.paperBurst;
    saucerFx = fx.saucerFx;
  }

  // F：后街车辆（15–25s 一辆，偶尔驶过；头尾灯是夜景唯一强光点）
  // 路径在玩家**背后**的斜带里：终点固定 B(5,-7)，起点由 CONFIG.vehicle 决定。
  // 两个 y 都由 h(p)=p·UP+1.1194034=0 反解（世界 Y 向下、地面是斜面，固定 y 会浮/穿）。
  // 车头朝向不在这里：由 props.json 的 VEH.yaw 决定（-156.8° = atan2(dz,-dx)）。
  // 换车开关：默认校车；?veh=old 回到大运（干净回退），?veh=lit 用运行时受光版。
  // 三条资产都在 props.json 里，路径/刷新机制/淡入淡出完全不变。
  /** 从 CONFIG.vehicle 算这一趟的起点 / 终点 / 时长。
   *  ★ 只有**起点**可调：终点 B 焊死（用户要求），速度固定 ——
   *    起点往后拉多少，路径就长多少，时长按 speed 自动跟着变，观感速度不变。
   *  ★ 起点沿"路径自己的方向"退，不是世界 X/Z：这条斜带和世界轴差着一个角度，
   *    按世界轴退会斜着走（和凳子那两条轴一个道理）。 */
  function vehPathFromConfig() {
    const c = CONFIG.vehicle || {};
    const A0 = new THREE.Vector3(-2.0, 1.6196, -4.0);
    const B = new THREE.Vector3(5.0, 2.0417, -7.0);
    const f = new THREE.Vector3().subVectors(B, A0);
    f.addScaledVector(UP, -f.dot(UP)).normalize();          // 路径方向（投到地面）
    const r = new THREE.Vector3().crossVectors(UP, f).normalize();  // 路径右手
    const A = A0.clone()
      .addScaledVector(f, -(c.startBack || 0))
      .addScaledVector(r, (c.startLat || 0));
    // 车底贴地：h(p) = p·UP + 1.1194034 = 0 → 反解 y
    A.y = (A.x * UP.x + A.z * UP.z + 1.1194034432406412) / (-UP.y);
    const len = A.distanceTo(B);
    const speed = Math.max(0.2, c.speed || 2.935);
    return { from: A, to: B.clone(), dur: Math.max(0.5, len / speed), len, speed };
  }
  const vehSel = QS.get('veh') || 'bus';
  const vehId = vehSel === 'old' ? 'VEH' : (vehSel === 'lit' ? 'BUS_LIT' : 'BUS');
  const vehRec = layout.getRec(vehId);
  if (vehRec) {
    const path0 = vehPathFromConfig();
    vehicle = new Vehicle(vehRec, {
      from: path0.from,
      to: path0.to,
      dur: path0.dur,
      forceNow: QS.has('vehicleNow'),
      // 车声：走本幕自己的引擎（和聆听同一个 playWindow），不走外壳那条被丢弃的 postMessage。
      // 眼位用 getter —— 吃面/聆听时 view.eye 会动，"正后方"要按当下的眼位算。
      audio,
      audioCfg: QS.get('vehAudio') === '0'
        ? { ...CONFIG.vehicleAudio, enabled: false }
        : CONFIG.vehicleAudio,
      getEye: () => view.eye,
    });
    stage.add(vehicle.pts, 'prop');
    stage.add(vehicle.shadow, 'prop');
    stage.add(vehicle.reflection, 'prop');
    window.__vehicle = vehicle;
    window.__timings = window.__timings || {}; window.__timings.vehicle = performance.now();
  }

  // G：NPC 对话（每个 NPC 一句；焦点只亮最近一个，不长期满屏 outline）
  // 台词读取、注册条件、锚点跟随全在 scene/interactions.js 的 makeNpcTalk 里
  // （含"不再要求 id 以 npc_ 开头"的来龙去脉）。这里只建实例 + 交给 loop 驱动。
  talk = makeNpcTalk({ interact, layout });
  await talk.load();
  talk.registerAll();
  // 调试句柄：__talk.label.say(['一句话'], __act2.layout.getRec('child_01').instance.origin.clone())
  // 手动试台词 / 查 talk.followers 有几个锚点在跟人走。
  window.__talk = talk;

  window.__interact = interact;                                 // 外壳/光球读写入口
  if (QS.has('highlight')) interact.highlight(QS.get('highlight'), true);   // 出图调试

  // ---------------------------------------------------------------- C：充电宝 / 手机时间线
  // 独立状态机（不进 director）：点击 → 六个节拍的编排（升起/倾斜/就位/转回/落桌/下倒）
  //   → 等真实 2 分钟 → 白色粒子高光。编排本身在 scene/charge-choreo.js，这里只接线。
  // ⚠ 默认仍是停用（CONFIG.charge.enabled = false）：手机和充电宝就是桌面上两件普通静物。
  //   打开的三条路：① CONFIG.charge.enabled = true；② 情节模式（main 顶部会强制打开）；
  //                 ③ 加 ?charge=1（出图/验收用，不动 config）。
  const pwrRec = layout.getRec('PWR');
  const phnRec = layout.getRec('PHN');
  // ?charge=1 临时打开充电（不动 config，出图/验收用）
  const chargeOn = QS.has('charge') ? QS.get('charge') !== '0'
    : !!(CONFIG.charge && CONFIG.charge.enabled);
  if (pwrRec && phnRec && chargeOn) {
    const chargeSec = QS.has('chargeSec') ? Math.max(0, +QS.get('chargeSec')) : 120;
    sparkle = makeChargeSparkle(pwrRec);
    stage.add(sparkle, 'prop');
    charge = new ChargeTimeline({
      chargeMs: chargeSec * 1000,
      up: UP,
      // 编排配方：CONFIG.chargeChoreo 的**引用**（调参台拖滑条下一帧生效，不用重建）
      choreo: CONFIG.chargeChoreo,
      onReady: () => {
        // 旧版（无情节层）：充完电就能拿手机 —— 相机页是"第三批功能"，随便玩。
        // 情节层：手机是**2→3 幕的出口**，只在电量 60% 时由闸门点亮。
        // 这里不能抢：闸门每帧都会把 enabled 重算一遍，抢了只会闪一帧。
        if (!story) interact.setEnabled('phone', true);
        // 充好电：手机与充电宝"马上亮起"（不依赖靠近/焦点），并把旧的闪烁粒子关掉
        try { interact.highlight('phone', true); interact.highlight('powerbank', true); } catch (e) {}
        if (sparkle) sparkle.visible = false;
        // 出图调试：到点后按 ?highlight=<id> 强制点亮（boot 时 phone 还没 enable，会被 no-op）
        if (QS.has('highlight')) interact.highlight(QS.get('highlight'), true);
        // 到点：两者亮起白色粒子高光（sparkle 已在时间线里 visible=true）
        window.dispatchEvent(new CustomEvent('act2-charge-ready', { detail: { id: 'phone' } }));
      },
    });
    charge.bind({ power: pwrRec, phone: phnRec, sparkle });
    window.__chargeDefaults = { ...CONFIG.chargeChoreo };   // 调参台[复位配方]用
    const m = charge.choreo ? charge.choreo.metrics() : null;
    if (m) {
      console.log(`[charge] 编排 ${m.totalSec}s · 升起 ${(m.riseH * 1000).toFixed(1)}mm · `
        + `倾斜 ${m.tiltDeg}°（想要 ${m.tiltDegWant}°${m.tiltCapped ? '，被升起预算收小' : ''}）· `
        + `最后下倒 ${m.tipDeg}° · 远端落地 ${(m.farEdgeH * 1000).toFixed(2)}mm`);
    }
    if (QS.has('chargeAuto')) {
      setTimeout(() => {
        if (charge.start(performance.now())) interact.setEnabled('powerbank', false);
      }, 300);
    }
  }
  // C 的两个交互（充电宝 / 手机）也归交互模块统一注册 —— 见 scene/interactions.js。
  // 手机那个 register 在充电块**外面**（两者开关独立），所以调用点放在这里。
  registerChargeInteractions({
    interact, charge, getCamera: () => camera, QS, pwrRec, phnRec, chargeOn,
  });

  // 第三批：相机页转场（手机在 C 的 props 里；取景 RT/屏幕 quad 在 CameraMode 内）
  if (phnRec) {
    camera = new CameraMode({ phoneRec: phnRec, up: UP, scene: stage.scene });
    stage.cameraMode = camera;
  }

  stage.resize();
  // 预热一帧：把 shader 编译 / 21MB 点云上传的首帧开销在这里吃掉。
  // 为什么必须预热：入场的 t0 是在第一帧的 update() 里刻下的，而这一帧的重活发生在它
  // 之后的 stage.frame()，画面还没上屏、入场钟已经起跑 —— 首帧花 1.2s，入场就直接跳掉 1.2s，
  // 黑场平台（0~0.8s）整段上不了屏。预热时 #load 还盖着，不会闪一下全亮。
  warmupFrame();
  // 注意：#load 是在 boot 最末尾才揭开的（见 applyWorld 之后），不是这里。
  // 理由：外壳的「就绪」探针看的就是 #load 是否 display:none，而 activate 要靠本函数
  // 末尾注册的 message 监听才会生效。早揭开 = 外壳可能提前发 activate 而这里还没接住。
  // 入场：黑场→手机边缘反光→模糊+色散→浮现（截图/调试可跳过）
  intro = (FREEZE || QS.has('noIntro')) ? null : new EntryIntro({ up: UP });
  // 预载时不在隐藏 iframe 里自播：等外壳 activate（{v:1,type:'activate',act:'act2'}）。
  // 独立打开（window.parent === window）时 ?preload=1 没有意义：没人会发 activate，
  // 页面会永远冻在待机帧上 —— 以前在控制台里复制带 preload=1 的地址就会踩到。
  const PRELOAD = QS.has('preload') && window.parent !== window;
  if (intro) {
    if (!PRELOAD) intro.start();
    window.addEventListener('message', (ev) => {
      const d = ev.data;
      if (!d || d.v !== 1) return;
      if (d.type === 'activate' && (!d.act || d.act === 'act2')) intro.start();
    });
  }
  // 调试/出图：?pitch=-20&yaw=50.6 直接定机位（A8 截图工具的基础）
  // 走 look.set：直接落位、不经过平滑，出图才可复现。
  if (QS.has('pitch')) look.set(undefined, (+QS.get('pitch')) * DEG);
  // 出图：?fov=N 真正改渲染 FOV。以前只改了 CONFIG.fov（灵敏度用），没接到 view.fov，
  // 所以 ?fov 一直是假参数；出俯视图时投影全错，2026-11-16 修。
  if (QS.has('fov')) FOV_OVERRIDE = +QS.get('fov');
  if (QS.has('yaw')) look.set((+QS.get('yaw')) * Math.PI / 180, undefined);
  if (QS.has('sens')) CONFIG.look.sens = +QS.get('sens');   // 鼠标灵敏度，调手感用
  // 视角平滑：默认 CONFIG.look.smoothTime（0.10s）。?smooth=0 回退"立刻跟随"，
  // ?smooth=0.2 试更重的阻尼 —— 手感对比不用改代码。
  if (QS.has('smooth')) look.smoothTime = +QS.get('smooth');
  if (QS.has('lean')) channels.lean = +QS.get('lean');      // ?lean=1 锁在吃面姿态，出图用
  // ?fovLag=N：吃面时 FOV 比身体慢半拍的时间常数（0 = 和身体同步，旧行为）。
  // 导演口径"身体先动、镜头跟上"；A/B 时 ?fovLag=0 就能回到改前那一下的"急"。
  if (QS.has('fovLag')) CONFIG.posture.fovLagSec = Math.max(0, +QS.get('fovLag') || 0);
  // ?pin=0/1：临时把"焦点钉死"权重钉住（排障/出图用；正片里由 STORY 每帧写）
  if (QS.has('pin')) CONFIG.dof.pin = Math.min(1, Math.max(0, +QS.get('pin') || 0));
  // ?gaze=1 直接跳到结尾（跳过三口），用来单独验证推镜与白屏
  // ?clip=npc_boss:look_up —— 调试：boot 后播一次指定 clip。
  // 单次 clip（loop:false）播完会按 props.json 的 onEnd 自动切回；用于验证动作与过渡。
  if (QS.has('clip')) {
    const [cid, cname] = QS.get('clip').split(':');
    setTimeout(() => {
      // ?clipFast=1：把该 clip 的帧间隔压到 0.01 s。headless 的 rAF 次数很少，
      // 这是唯一能在截图预算内跑完一条单次 clip、验证 clip:end / onEnd 的手段。
      if (QS.has('clipFast')) {
        const rec = layout.getRec(cid);
        if (rec && rec.clips && rec.clips[cname]) rec.clips[cname].frameSec = 0.01;
      }
      layout.playClip(cid, cname, { restart: true });
    }, 500);
  }

  // ?dlgTest=npc_stand_01 —— 调试：给该 NPC 播三条示例台词（验证多行机制）。
  // 只往 DOM 里塞 .dlgline，不读不改 npc_dialogue.json，所以不会污染内容。
  if (QS.has('dlgTest')) runDialogueTest({ talk, layout, QS });

  if (QS.has('gaze')) {
    setTimeout(() => {
      state.bites = CONFIG.eat.bites;
      startGaze();
    }, 600);
  }
  // ?gazeEnd=1 定格在推镜终点（蒸汽拉满），用来单帧看落点。
  // 同步执行（不走 setTimeout）：?freeze=1 时主循环只画 3 帧就停，晚到的相机改动会没有帧可显示。
  if (QS.has('gazeEnd')) {
    state.bites = CONFIG.eat.bites;
    setPhase('ending');
    const back = view.eye.clone().sub(STEAM_POS);
    back.addScaledVector(UP, -back.dot(UP)).normalize();
    view.eye.copy(STEAM_POS)
      .addScaledVector(back, CONFIG.gaze.dollyDist)
      .addScaledVector(UP, CONFIG.gaze.dollyDy);
    const b = view.bearingTo(STEAM_POS);
    view.yaw = b.yaw; view.pitch = b.pitch;
    channels.steam = 1;
    promptEl.classList.remove('on');
  }
  // ?steam=N 放在 gaze/gazeEnd 之后：这样 ?gazeEnd=1&steam=0 能出"同一落点、无汽"的对照
  if (QS.has('steam')) channels.steam = +QS.get('steam');    // ?steam=1 蒸汽拉满，单独看粒子
  // 相机页出图/联调：?camera=1 直接进取景；?cameraShot=1 进相机后自动按快门
  if (QS.has('camera')) {
    if (interact) interact.setEnabled('phone', true);
    // 相机页需要看得见手机：pr.visible 也要一起打开（多帧分支按它重算，只改 pts 会被盖回去）
    if (phnRec) { phnRec.pr.visible = true; phnRec.pts.visible = true; }
    if (camera) camera.enter(performance.now());
    if (QS.has('cameraShot')) {
      setTimeout(() => { if (camera) camera.shutter(performance.now()); }, 1600);
    }
  }
  // ?phoneClose=1：把机位对准手机、长焦拉近，给跨幕一致性审计拍特写（配合 ?freeze=1&hud=0）
  if (QS.has('phoneClose') && phnRec) {
    const tgt = charge ? charge.centers().phone : new THREE.Vector3(...phnRec.pr.at);
    const b = view.bearingTo(tgt);
    look.set(b.yaw, b.pitch);
    FOV_OVERRIDE = QS.has('phoneFov') ? +QS.get('phoneFov') : 26;
    CLOSE_PHONE = tgt.clone();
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
  // ?pick=1：只开准星拾取（不开面板）。按 P 把准星对着的场景点打出来。
  if (QS.get('pick') === '1') {
    window.addEventListener('keydown', (e) => { if (e.key === 'p' || e.key === 'P') doPick(); });
  }
  // 调参台共用场景的实时配置，只在相应的调试入口加载。
  const wantsTuners = QS.has('tune') || QS.has('mood') || QS.get('mhud') === 'child'
    || ['check', 'legs'].includes(QS.get('gait'));
  if (wantsTuners) {
    try {
      const { mountTuners } = await importFresh(new URL('./dev/mount-tuners.js', import.meta.url).href);
      await mountTuners({
        CONFIG, QS, layout, look, view, canvas, channels, stage,
        proxyShadow, reflection, vehicle, audio,
        pushDof, pushVig, dofFocusOn, dofFocusOff, postureEye,
        applyShift, stoolPos, stoolInfo, applyStool, aimAtStool, doPick, getPick: () => place.lastPick,
        pinkPos, pinkInfo, applyPink, aimAtPink,
        // 摆位改动后，用当前位置更新注册时复制的交互锚点。
        refreshAnchors,
        editList: () => place.edit.list(), editPick: () => place.edit.pick(),
        childRec, childSeatCheck, childElbow, childShadeProbe, applyChild, aimAtChild,
        vehPathFromConfig,
        npcPlace,
        setSwayOn: (v) => { swayOn = v; },
      });
    } catch (e) {
      console.warn('[tune] 调参台加载失败', e);
    }
  }

  // 音量调参台（MIX）—— 挂不挂**只有一个开关**：`CONFIG.dev.mixConsole`（core/config.js）。
  // 从默认界面摘掉时把那个 true 改成 false 就行，不要删这里的代码。
  // URL 覆盖（两个方向都可以）：
  //   ?mix=1 → 强制开（config 写了 false 也开，方便临场再看一眼）
  //   ?mix=0 → 强制关
  //   ?hud=0（出图 / 验收）→ 默认不开（?mix=1 仍可顶开）
  // 只调第二幕自己的参数（beds / eat / listen / bus），shell 的文件一个都不动。
  // 等 audio.ready 再挂：bed 那几条滑条写的是 audio.json 的对象，清单没到就没有对象可写。
  const mixQ = QS.get('mix');
  const mixOn = mixQ === '1' ? true
    : mixQ === '0' ? false
      : !!(CONFIG.dev && CONFIG.dev.mixConsole === true && QS.get('hud') !== '0');
  if (mixOn) {
    audio.ready
      .then(() => importFresh(new URL('./dev/mix-console.js', import.meta.url).href))
      .then((m) => { window.__mix = m.mountMixConsole({ CONFIG, audio, QS }); })
      .catch((e) => console.warn('[mix] 音量台挂载失败', e));
  }

  // ?litTest=1：路线 A 的双轨验收探针 —— 桌上并排两个一样的盒子：
  //   左 16 字节/点（颜色在 CPU 按 rig 烘死，走现有烘焙材质）
  //   右 20 字节/点（反照率 + 八面体法线，走运行时受光材质）
  // 两者用同一个公式，画面上应当看不出差别；差别在于右边可以动、可以换视角。
  if (QS.has('litTest')) {
    const { makeLitProbe } = await import('./scene/lit-probe.js');
    const { RIG: LR } = await import('./gfx/lightrig.js');
    const right = new THREE.Vector3().fromArray(LR.right).normalize();
    const upT = new THREE.Vector3().fromArray(LR.up).normalize();  // UP 本身就是"上"（世界是 Y 向下）
    const eyeAt = postureEye(CONFIG.posture.A).toArray();   // 出图机位：烘焙的 rim 才对得上
    const gain = QS.has('litGain') ? +QS.get('litGain') : 1;
    const half = QS.has('litHalf') ? +QS.get('litHalf') : 0.075;
    const albedo = QS.has('litAlbedo')
      ? QS.get('litAlbedo').split(',').map(Number)
      : [0.60, 0.58, 0.55];
    const shape = QS.get('litShape') === 'box' ? 'box' : 'sphere';
    // 碗底心 = 桌面高度；球心抬到半径高度，底边贴桌面
    const base = new THREE.Vector3().fromArray(CONFIG.refs.bowl).addScaledVector(upT, half);
    // ?litOnly=baked|runtime：只放一个、放在同一位置 —— 用来做逐像素 A/B。
    // 并排摆放会被 rim / practical 的位置差污染，严格对比必须同位置单独出图。
    const only = QS.get('litOnly');
    const list = only
      ? [[`lit_${only}`, 0, only === 'runtime']]
      : [['lit_baked', -1, false], ['lit_runtime', 1, true]];
    for (const [id, side, lit] of list) {
      const center = base.clone().addScaledVector(right, side * (half * 3.4)).toArray();
      const probe = makeLitProbe({ center, shape, half, albedo, eye: eyeAt });
      await layout.add({
        id, kind: 'prop',
        buffer: lit ? probe.runtime : probe.baked,
        lit: lit ? 'runtime' : undefined,
        litGain: gain,
        dotPx: 4,
      });
    }
  }
  // ?npcLit=all|<id>：把指定 NPC 换成"运行时受光"的孪生资产（*_lit.bin / .skin.bin / .rig.json）。
  // 原资产一个字节不动 —— 这就是双轨制的意义：换坏了，去掉这个参数就回到烘焙版。
  // 孪生版每个点 20 字节（反照率 + 八面体法线），法线跟着骨骼转，所以摆姿势时明暗是对的。
  if (QS.has('npcLit')) {
    const sel = QS.get('npcLit') || 'all';
    const rigs = layout.items.filter((r) => r.isRig);
    let swapped = 0;
    for (const rec of rigs) {
      const pr = rec.pr;
      if (sel !== 'all' && sel !== pr.id) continue;
      // 已经是受光版的直接跳过：再换一次会去找 `*_lit_lit.*`，必然 404 并刷一条 warn。
      if (pr.lit === 'runtime') continue;
      const base = String(pr.rig).replace(/\.rig\.json$/, '_lit');
      try {
        await layout.addRig({
          ...pr, id: `${pr.id}_lit`, lit: 'runtime',
          rig: `${base}.rig.json`, bin: `${base}.bin`, skin: `${base}.skin.bin`,
        });
        layout.hide([pr.id]);
        swapped++;
      } catch (e) {
        console.warn('[npcLit] 换受光版失败', pr.id, e && e.message);
      }
    }
    console.log('[npcLit] 受光版 NPC', swapped, '/', rigs.length);
  }
  // 可验证的读数：场景点数必须是 135 万，否则就是没加载。
  // 残影 / 深层补点都是"同一份几何多画几遍"，不算进对象数/总点数，否则 HUD 上的数字会虚高。
  const solid = stage.points.filter((p) => !p.userData.isGhost && !p.userData.isFill);
  const stats = {
    scene: layout.scenePoints || 0,
    props: solid.length,
    total: solid.reduce((s, p) => s + p.geometry.getAttribute('position').count, 0),
  };
  window.__stats = stats;
  // 情节交互层：所有依赖都就位了（交互表 / 充电时间线 / 台词 / 相机）才创建。
  //   · 正片（STORY_MODE）         → 完整情节层（电量 / 状态 / 闸门 / 蒸汽 / 聆听）
  //   · 没有情节层的模式（!STORY_MODE）→ **只管聆听**的同一个类（listenOnly）：
  //     聆听项照样注册、照样播、照样压环境音和推镜，但不推进电量 / 状态 / 蒸汽。
  //     以前这些模式里连【聆 听】都没有，于是"奶奶什么时候进来"根本没法在现场触发。
  if (STORY_MODE || !LISTEN_OFF) {
    const storyCtx = {
      story: CONFIG.story.data,
      state, channels, view, look, config: CONFIG, stage, interact, layout, charge, audio,
      // 总控（MIX 台最上面那层）：聆听切口的淡入淡出乘它。
      mix: CONFIG.mix,
      up: UP.toArray(),
      V3,
      // 调试直达：?storyState=2&battery=30 —— 四段出图 / 自动走查用，默认 0（不影响正常启动）
      startState: QS.has('storyState') ? +QS.get('storyState') : 0,
      startBattery: QS.has('battery') ? +QS.get('battery') : NaN,
      // ?biteLight=0：关掉"吃面前后的明暗过渡"（A/B 对照用）
      biteLightOff: QS.get('biteLight') === '0',
      // ?listenDbg=1：聆听开关一变就在控制台报"为什么亮/为什么灭"
      listenDbg: QS.has('listenDbg'),
      // ?listen=always：正片里也放开聆听的叙事闸门（其余照常）
      listenAlways: LISTEN_ALWAYS,
      // ?duck=0：关掉聆听时的"声音锁"（A/B 对照用）
      duckEnabled: QS.get('duck') !== '0',
      dofOn: (id, at, opts) => dofFocusOn(id, at, opts),
      dofOff: (id) => dofFocusOff(id),
      getSaucerUses: () => window.__saucerUses || 0,
      getTissueUses: () => window.__tissueUses || 0,   // 抽纸也加电量（2026-11-22，每张 +0.2%）
      introActive: () => !!(intro && intro.active),
      emit: (name, payload) => emit(name, payload),
    };
    if (STORY_MODE) {
      story = new StoryLayer(storyCtx);
      console.log('[story] 情节交互层已启用（正片 / ?tune=interaction）');
    } else {
      listenHost = new StoryLayer({ ...storyCtx, listenOnly: true });
      console.log('[listen] 聆听宿主已挂上（本模式没有情节层，只开聆听）');
    }
  }
  // 谁"听完某段就走进来"：数据写在 props.json 的 motion.cue（现在只有奶奶 ← child-1）。
  // 这层只算**出发时刻**（街道让行），怎么走进来由那具 NPC 自己的 motion 负责。
  if (layout) {
    walkInCues = createWalkInCues({ layout, up: UP.toArray(), on });
    window.__walkIn = walkInCues;
  }
  // 外壳/光球调试入口（只读为主）：interact 在 boot 早段创建，这里拿到同一个实例
  window.__act2 = {
    view, state, stage, channels,          // channels：亮度/暖度/蒸汽等实时通道（调试面板读它）
    get story() { return story; },          // 正片时的情节层（info() 看电量/状态/闸门）
    // 聆听宿主：正片 = story 本身；其它模式 = 只管聆听的那一份。
    //   __act2.listen.listenInfo()      每个槽此刻能不能点 + 为什么
    //   __act2.listen.interact.activateById('listen:child-1')   直接触发（绕过聚焦）
    get listen() { return story || listenHost; },
    // "听完这段谁走过来"：__act2.walkIn.info() 看排点；.start({slot:'child-1',dur:6}) 手动演一遍
    get walkIn() { return walkInCues; },
    get layout() { return layout; },          // 蒙皮 NPC 调试：__act2.layout.items.filter(x=>x.isRig)
    get interact() { return interact; },
    // 音频引擎（调试/验收用）：__act2.audio.duckNow 看声音锁目标，.playWindow({...}) 手试一段窗口
    get audio() { return audio; },
    get charge() { return charge; },
    get camera() { return camera; },
    get intro() { return intro; },
    startIntro: () => { if (intro) intro.start(); },
    startEat,
    get look() { return look; },
    // 事件契约（给音频 / 外壳 / 转场同学）：
    //   __act2.events.table()     全部事件 + 载荷字段 + 挂的 cue（和 docs/EVENTS.md 同源）
    //   __act2.events.counts()    本页各事件已发次数（查"某条到底发了没有"）
    //   __act2.events.log(false)  关掉 ?events=log 的刷屏
    events: {
      table: contractTable,
      state: eventLogState,
      counts: () => eventLogState().counts,
      log: (v = true) => setEventLogging(v),
      strict: (v = true) => setEventStrict(v),
    },
    // 桌面两件特效（加料 / 抽纸）：出图与自动验收要读到相位（t0/busy），只读暴露
    get fx() { return { paperBurst, saucerFx }; },
    get shadow() { return proxyShadow; },      // 代理阴影调试：__act2.shadow.setEnabled(false)
    // 幼童（?tune=child）：__act2.child.apply() / .probe() / .aim()
    child: {
      get cfg() { return CONFIG.child; },
      apply: () => applyChild() && true,
      probe: () => childShadeProbe(),
      aim: () => aimAtChild(),
      pelvis: () => childPelvis().toArray(),
      seatCheck: () => childSeatCheck(),
      get rec() { return childRec(); },
    },
    // 孩子那张凳子的摆位（?tune=seat）：__act2.stool.set(u, v, yaw) / __act2.stool.info()
    stool: {
      get cfg() { return CONFIG.stool; },
      info: () => stoolInfo(),
      pos: () => stoolPos().toArray(),
      aim: () => aimAtStool(),
      pick: () => doPick(),
      get lastPick() { return place.lastPick; },
      set: (u, v, yaw) => {
        if (Number.isFinite(u)) CONFIG.stool.u = u;
        if (Number.isFinite(v)) CONFIG.stool.v = v;
        if (Number.isFinite(yaw)) CONFIG.stool.yaw = yaw;
        return applyStool() && stoolInfo();
      },
    },
    // 物件摆位编辑器（?tune=pink）：__act2.pink.select('VEH') / .set(u,v,yaw) / .show(false)
    //   list() 返回场景里所有可摆的静物 id；pick() = 选"准星最近的那件"
    pink: {
      get cfg() { return CONFIG.pink; },
      info: () => pinkInfo(),
      list: () => place.edit.list(),
      select: (id) => { const ok = place.edit.select(id); applyPink(); return ok && pinkInfo(); },
      pick: () => { const id = place.edit.pick(); applyPink(); return id; },
      pos: () => pinkPos().toArray(),
      aim: () => aimAtPink(),
      get rec() { return place.edit.rec; },
      show: (on) => { CONFIG.pink.on = on !== false; return applyPink() && pinkInfo(); },
      set: (u, v, yaw) => {
        if (Number.isFinite(u)) CONFIG.pink.u = u;
        if (Number.isFinite(v)) CONFIG.pink.v = v;
        if (Number.isFinite(yaw)) CONFIG.pink.yaw = yaw;
        return applyPink() && pinkInfo();
      },
    },
    get refl() { return reflection; },          // 地面湿反射调试：__act2.refl.setEnabled(false)
    // 景深焦点锁定（NPC 交互用）：
    //   __act2.dofLock('npc_a', 点或 {at}/{anchor}/Vector3, 1.6)   ← 锁
    //   __act2.dofUnlock('npc_a')                                  ← 只解自己那一把
    dofLock: (id, at, gain) => dofFocusOn(id, at, { gain }),
    dofUnlock: (id) => dofFocusOff(id),
    // 平移（?tune=shift）：__act2.shift(along, across, 'props'|'view'|'both')
    shift: (along = 0, across = 0, what = 'both', up = 0) => applyShift(along, across, what, up),
    // 调试：模拟一次鼠标输入，按 fps 步进到 98% 到位，返回耗时。
    // 不依赖 rAF，headless 也能量化"平滑有多重"（S2 验收用）。
    lookProbe: (dx = 500, fps = 60) => {
      const y0 = look.yaw, p0 = look.pitch, yt0 = look.yawTarget;
      look.look(dx, 0, 1);
      look.applyInputNow();           // 探针量的是"弹簧有多重"，所以输入 1:1 落位、不走回拽
      const target = look.yawTarget;
      const total = Math.abs(target - yt0);
      let n = 0;
      while (n < 600 && Math.abs(look.yaw - target) > total * 0.02) { look.update(1 / fps, { sway: false }); n++; }
      const out = { steps: n, ms: Math.round((n * 1000) / fps), totalDeg: +(total * 180 / Math.PI).toFixed(2) };
      look.set(y0, p0);
      return out;
    },
  };
  console.log('[boot] 场景点', stats.scene.toLocaleString(), '｜对象', stats.props, '｜总点数', stats.total.toLocaleString());
  window.addEventListener('message', (ev) => {
    const d = ev.data;
    if (!d || d.v !== 1) return;
    if (d.type === 'activate' && (!d.act || d.act === 'act2')) {
      resetTimeline();
      if (intro) intro.start();     // 重进第二幕：入场从头重播（EntryIntro.start 自带 reset）
      startLoop();                  // 同时复位 loopPaused
    } else if (d.type === 'pause') {
      loopPaused = true;
    } else if (d.type === 'resume') {
      startLoop();                  // 只复位 loopPaused，不动时间轴
    }
  });
  document.addEventListener('visibilitychange', () => { loopPaused = document.hidden; });

  applyWorld();          // 世界亮度恒定（设计 §5.4）：档位由 ?world= 决定，默认 mid
  // 缓存统计挂到 window：验收时直接看 __act2Cache（命中数 / 下载字节）。
  // pruneCache 只清别的版本留下的条目，异步跑，不挡首帧。
  window.__act2Cache = cacheStats;
  console.log(`[cache] 命中 ${cacheStats.hit} / 下载 ${cacheStats.miss}（${(cacheStats.bytes / 1048576).toFixed(1)} MB）/ 写入 ${cacheStats.put}`);
  pruneCache();
  // 到这里：几何体齐了、shader 编译过了、消息监听也挂好了 —— 才揭开加载遮罩。
  // 遮罩后面是"预热后清成黑场"的画布，所以揭开时看到的就是黑的（不会被全亮帧闪一下）。
  document.getElementById('load').style.display = 'none';
  // 车声提前解码：6 MB 的 wav 首次要走 fetch+decode ≈1.2 s —— 不预热的话，
  // 第一趟会比"车在用户正后方"晚 1.2 s 才响（第二趟走缓存只差 0.02 s，实测）。
  // 放在遮罩揭开之后：不拖慢首屏，而入场还有 5.6 s，够它解码完。
  if (CONFIG.vehicleAudio && CONFIG.vehicleAudio.enabled && QS.get('vehAudio') !== '0' && !QS.has('mute')) {
    audio.preloadWindow(CONFIG.vehicleAudio.src);
  }
  // 嗦面音效同理，而且更急：第一口面在入场 10 s 后就能点，2.6 MB + 3.1 MB 两个文件
  // 首次 fetch+decode 要 1 s 上下 —— 不预热的话第一口的"嗦"会晚起，直接错位。
  if (!QS.has('mute') && CONFIG.eat.audio && Array.isArray(CONFIG.eat.audio.takes)) {
    for (const t of CONFIG.eat.audio.takes) if (t.src) audio.preloadWindow(t.src);
  }
  emit(EVENTS.READY);
  // 蒙皮调参台：只在 ?rig=debug 时懒加载（正常播放零开销）
  if (QS.get('rig') === 'debug') {
    importFresh(new URL('./dev/panel.js', import.meta.url).href)
      .then((m) => m.openRigPanel(layout, view))
      .catch((e) => console.warn('[rig] panel 加载失败', e));
  }
  if (PRELOAD) startStandby(); else startLoop();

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


// 凝视转场结束：通知外壳做「白场 → 激活第三幕 → 揭开」。
// 独立运行时 window.parent === window，直接跳过。
function notifyParentTransition() {
  const payload = { to: 'white', duration: 500, hold: 0, next: 'act3' };
  try {
    window.dispatchEvent(new CustomEvent('act2-transition-request', { detail: payload }));
    if (window.parent && window.parent !== window) {
      window.parent.postMessage({ v: 1, type: 'transition', act: 'act2', payload }, '*');
    }
  } catch (e) {
    console.warn('[act2] transition postMessage failed', e);
  }
}

// ---------------------------------------------------------------- 主循环 / 生命周期
// 预载：不启动 rAF（否则 state.time、NPC 帧、蒸汽相位会在隐藏 iframe 里跑）；
// 收到 activate 才归零并启动 loop；pause 时暂停（标签页切走也暂停）。
let loopStarted = false;
let loopPaused = false;

function startLoop() {
  // 关键：**每次** activate / resume 都要先把 loopPaused 复位。
  // 以前复位写在 `if (loopStarted) return;` 之后，第二次 activate 永远走不到那一行，
  // 结果「pause 过一次之后重进第二幕永久停帧」——画面停在入场最暗最糊的那一帧（实测复现）。
  loopPaused = false;
  if (loopStarted) return;      // rAF 已经在排队，复位 loopPaused 后自己就恢复了
  loopStarted = true;
  requestAnimationFrame(loop);
}

// 预热一帧：只做一次，把 shader 编译 / 顶点上传的开销从「入场第一帧」挪到「#load 还盖着」的时候。
// 画完立刻清成黑场：这张预热帧是全亮的，绝不能让它漏到观众眼前（会变成"亮闪一下再变暗"）。
// 渲染失败不致命：真出问题是 stage.frame 自己会抛，这里只保证启动不被拖死。
let warmedUp = false;
function warmupFrame() {
  if (warmedUp) return false;
  warmedUp = true;
  try {
    stage.frame(view, channels, 0);
    const r = stage.renderer;
    r.setRenderTarget(null);
    r.clear(true, true, true);
    return true;
  } catch (e) {
    console.warn('[warmup] 首帧预热失败（不影响启动）', e);
    return false;
  }
}

function resetTimeline() {
  state.time = 0;
  if (layout) layout.updateFrames(0);
  if (noodles) noodles.setState(0);
}

function startStandby() {
  // 预载时只画一帧待机画面，用来保证尺寸/上下文就绪（预热已经画过就不再画）
  warmupFrame();
}
let last = performance.now(), acc = 0, frames = 0;
let frozenFrames = 0;

function loop(now) {
  if (loopPaused) { requestAnimationFrame(loop); return; }
  // ?freeze=1：时间停在 0（drift/呼吸都不动），渲染 3 帧后停掉 rAF。
  // 这样出图脚本不会空转，也不会每帧白跑一遍后期 RT；正常播放不受影响。
  if (FREEZE) {
    if (++frozenFrames <= 3) requestAnimationFrame(loop);
  } else {
    requestAnimationFrame(loop);
  }
  // 时间停在 0，drift/呼吸都不动 → A/B 对比图逐像素稳定
  const dt = FREEZE ? 0 : Math.min(0.05, (now - last) / 1000) * SPEED;
  last = now;
  if (camera?.frozen) {
    // 保留拍摄时的场景和视角，继续推进声音与相机转场。
    (story || listenHost)?.update(dt);
    audio.tick(dt);
    stage.frame(view, channels, state.time);
    return;
  }
  state.time += dt;

  director.update(dt);
  // 情节交互层（正片）或"只管聆听"的宿主（其它模式）：推进时钟 + 把参数下发到各子系统。
  // 必须在 director 之后 —— 亮度三通道要盖掉旧 mood 关键帧；look 参数要赶在 look.update 之前。
  if (story) { story.update(dt); story.apply(); }
  // —— 跳过等待注册（聆听 / 吃面 / 入场 / 相机页）：有等待才挂，结束即注销 ——
  if (story && story.listen) {
    if (!_skipListenH) _skipListenH = skip.register('listen', {
      skipMs: 22000, canSkip: () => !!(story && story.listen),
      fastForward: () => (story && story.skipListen ? story.skipListen() : false),
    });
  } else if (_skipListenH) { skip.unregister('listen'); _skipListenH = null; }
  if (state.busy && !state.ending && !(camera && camera.active) && !(story && story.listen)) {
    if (!_skipEatH) _skipEatH = skip.register('eat', {
      skipMs: 4900, canSkip: () => state.busy,
      // 关键：不能依赖 director.running（跳过瞬间它可能已是 false → 序列没跑完、eat:free 不发），
      // 直接推进到 state.busy 被 eat:free 处理器释放为止，并立刻注销，避免重复注册/卡住。
      fastForward: () => {
        // 1) 先把这一口的时间轴真跑完（事件按序补发：eat:arrive → eat:free）
        for (let i = 0; i < 900 && state.busy && director; i++) director.update(1 / 30);
        // 2) 若事件没发出来（跳过瞬间的边界），手动补一次 eat:free 的收尾，与自然结束同源
        if (state.busy) {
          state.busy = false;
          if (story) story.onBiteEnd();
          advancePhase('eat:free');
        }
        // 3) 焦点/交互表重置：保证下一口能重新瞄准碗
        state.focus = null;
        if (interact) { interact.clearFocus(); if (state.bites < CONFIG.eat.bites) interact.setEnabled('bowl', true); }
        skip.unregister('eat'); _skipEatH = null;
        return true;
      },
    });
  } else if (_skipEatH && !state.busy) { skip.unregister('eat'); _skipEatH = null; }
  if (intro && intro.active) {
    if (!_skipEntryH) _skipEntryH = skip.register('entry', {
      skipMs: 5600, canSkip: () => !!(intro && intro.active),
      fastForward: () => { intro.time = 5.6; intro.last = performance.now(); return true; },
    });
  } else if (_skipEntryH) { skip.unregister('entry'); _skipEntryH = null; }
  if (camera && camera.active) {
    if (!_skipCamH) _skipCamH = skip.register('camera', {
      skipMs: 2030, canSkip: () => !!(camera && camera.active && camera.state !== 'exit'),
      fastForward: () => { let tt = performance.now(); for (let i = 0; i < 10 && camera.state !== 'exit'; i++) { tt += 800; camera.updatePost(tt, view); } return camera.state === 'exit'; },
    });
  } else if (_skipCamH) { skip.unregister('camera'); _skipCamH = null; }
  else if (listenHost) { listenHost.update(dt); listenHost.apply(); }
  audio.tick(dt);
  if (noodles) noodles.update(dt);

  // 吃完之后，灶口自己冒汽（常驻强度，带一点呼吸），一直等玩家来看
  // 情节层接管时蒸汽由 STORY.steam 三档驱动，这里让位（否则两处一起写）
  if (!story && state.phase === 'steam' && !state.ending) {
    const tgt = CONFIG.gaze.steamIdle * (1 + CONFIG.gaze.breathe * Math.sin(state.time * 0.9));
    channels.steam += (tgt - channels.steam) * Math.min(1, dt * CONFIG.gaze.idleLerp);
  }

  // 姿态：由 lean 通道驱动，眼睛沿 UP 前移下沉。
  // 结尾的推镜由 director 接管相机，这里就别再覆盖它。
  const A = CONFIG.posture.A, B = CONFIG.posture.B, l = channels.lean;
  if (!state.ending) {
    // 晃动门控：吃面（busy）/ 相机页 / 入场 / 出图（freeze）一律关。
    // ending（凝视推镜）由外层 !state.ending 已经排除。
    // swayOn 可被 ?sway= / ?tune=1 调参台实时改。
    const couldSway = !state.busy
      && !(camera && camera.active)
      && !(intro && intro.active)
      && !FREEZE && swayOn;
    look.update(dt, { sway: couldSway });
    view.eye.copy(postureEye(A)).lerp(postureEye(B), l);
    // FOV 比身体**慢半拍**（2026-11-22，导演："身体先动、镜头跟上"）。
    // 一阶跟随：channels.fovLean 每帧追 lean，τ = CONFIG.posture.fovLagSec（默认 0.22 s）。
    // 效果：身体 0.6 s 到位，FOV 还要再花 ~0.4 s 追上 → 那 8° 的收窄被摊薄，
    // 峰值角速度从 20 °/s 掉下来，"进"那一下不再显得急。0 = 和 lean 完全同步（旧行为）。
    const fovLag = Math.max(0, CONFIG.posture.fovLagSec || 0);
    if (fovLag <= 0) channels.fovLean = l;
    else channels.fovLean += (l - channels.fovLean) * (1 - Math.exp(-dt / fovLag));
    view.fov = FOV_OVERRIDE || (A.fov + (B.fov - A.fov) * channels.fovLean);
    // 情节层：yaw 限制 + 聆听时的轻微拉近。
    // 必须压在这一帧的 eye/fov 之后 —— 否则姿态会把它盖掉。
    if (story) story.postLook();
    else if (listenHost) listenHost.postLook();
    // 手持物理相机：把已算好的理想眼位变成\"人拿着相机跟过去\"的眼位/朝向（不动 lean/FOV）
    if (CAMPHYS && !FREEZE && !(camera && camera.active)) {
      const phys = camPhys.update(dt, {
        eyeTarget: view.eye, yaw: view.yaw, lean: l,
        breathing: state.busy ? 0.45 : 1,
        impulse: camImpulses,
        enabled: true,
      });
      view.eye.copy(phys.eye);
      view.pitch += phys.pitchOffset;
      view.yaw += phys.yawOffset;
      // 缓慢的左右/前后平移（展示视差）：两条不同周期正弦叠加，避免机械往返感
      const bs = (typeof view.basis === 'function') ? view.basis() : null;
      const rx = bs && bs.right ? bs.right.x : Math.cos(view.yaw);
      const rz = bs && bs.right ? bs.right.z : -Math.sin(view.yaw);
      const fx = bs && bs.fwd ? bs.fwd.x : -Math.sin(view.yaw);
      const fz = bs && bs.fwd ? bs.fwd.z : -Math.cos(view.yaw);
      const tt = performance.now() / 1000;
      const lat = CAMSWAY.amp * (0.70 * Math.sin(tt * 2 * Math.PI * CAMSWAY.hz)
        + 0.30 * Math.sin(tt * 2 * Math.PI * CAMSWAY.hz2 + 1.1));
      const push = CAMSWAY.push * (0.60 * Math.sin(tt * 2 * Math.PI * CAMSWAY.hz * 0.7 + 0.7)
        + 0.40 * Math.sin(tt * 2 * Math.PI * CAMSWAY.hz2 * 0.8 + 2.0));
      view.eye.x += rx * lat + fx * push;
      view.eye.z += rz * lat + fz * push;
    }
  }
  if (EYE_OVERRIDE && !state.ending) view.eye.copy(EYE_OVERRIDE);   // ?eye= 钉死眼位
  // ?phoneClose=1：眼位抬到手机正上方俯视（给跨幕一致性审计拍特写）
  if (CLOSE_PHONE && !state.ending) {
    const horiz = CLOSE_PHONE.clone().sub(EYE0);    horiz.addScaledVector(UP, -horiz.dot(UP)).normalize();
    view.eye.copy(CLOSE_PHONE).addScaledVector(horiz, -0.16).addScaledVector(UP, 0.56);
    look.set(Math.atan2(horiz.x, horiz.z), -Math.atan2(0.56, 0.16));
    view.fov = FOV_OVERRIDE || 26;
  }
  // 点径不随姿态缩放：看得更清只能靠 FOV 收窄 + 漂移减小，不能靠把点画小
  channels.drift = 1 - 0.75 * l;
  // 逐点漂浮的慢呼吸：参考实现 uIdle = 0.012 + 0.006*sin(t*0.4)，
  // 换算成 CONFIG.drift 的 amp + breathAmp*sin(2π·breathHz·t)（breathHz=0.064 ≈ 0.4 rad/s）。
  const dc = CONFIG.drift;
  channels.driftAmp = dc.amp + dc.breathAmp * Math.sin(state.time * Math.PI * 2 * dc.breathHz);

  // 交互（B）：注册表每帧算焦点、驱动白 outline；光球/外壳通过 interact.anchors() 取落点。
  // 走路 NPC：A/B 两帧每 frameSec 交替（同一原点，只切 visible）
  layout.updateFrames(performance.now(), FREEZE);
  // 代理阴影要在骨架更新之后、渲染之前算：它读的是本帧的骨骼位置。
  // 注意：**不传相机**了 —— 谁在场景里谁就有影子，不看镜头（见 proxy-shadow.js 的头注释）。
  if (proxyShadow) proxyShadow.update(layout.items);
  if (paperBurst) paperBurst.update(performance.now(), view);
  if (saucerFx) saucerFx.update(performance.now(), view);
  if (vehicle) vehicle.update(performance.now());
  // PBR 手机：位姿跟随点云手机动画（拿起/翻转/相机页仍走原 CameraMode）
  // ⚠ 这里**不要再把点云手机压回 false**：PBR 网格在主管线里画不出来（stage.camera 只为了
  //   three 能渲染而存在，从未跟 view 同步；而且点云写的是线性深度、网格写的是透视深度，
  //   两者共用一张深度缓冲，网格会被桌子整片遮住）。所以桌面/充电时看得见的是点云手机。
  if (window.__pbrPhone && window.__phnRec) {
    const u = window.__phnRec.mat.uniforms;
    const m3 = u.uBasis.value;
    const e = m3.elements;
    const m4 = new THREE.Matrix4().set(
      e[0], e[3], e[6], u.uOrigin.value.x,
      e[1], e[4], e[7], u.uOrigin.value.y,
      e[2], e[5], e[8], u.uOrigin.value.z,
      0, 0, 0, 1);
    window.__pbrPhone.position.copy(u.uOrigin.value);
    window.__pbrPhone.quaternion.setFromRotationMatrix(m4);
    window.__pbrPhone.visible = true;
  }
  if (talk) talk.update(performance.now(), view);

  // 入场状态机：黑场 / 模糊 / 色散（真实后处理，不是 CSS 蒙版）
  const introOn = !!(intro && intro.active);
  if (intro) {
    const fx = intro.update(performance.now(), view);
    // 开场紫闪：入场自带色散直接归零（2026-11-22 用户：仍会闪一下）——紫边唯一稳定来源
  stage.post.setEntry(fx.black, fx.blur, 0, fx.rot, fx.vig);
  } else {
    stage.post.setEntry(0, 0, 0);
  }

  const camOn = !!(camera && camera.active);
  if (interact && (camOn || introOn)) {
    // 相机模式 / 入场：关闭所有可交互焦点/outline/提示
    interact.clearFocus();
    stage.outlineItems = [];
    promptEl.classList.remove('on');
    state.focus = null;
  } else if (interact) {
    // C：充电时间线先更新（uOrigin 在 stage.frame 前写好，outline mask 同帧同步）
    if (charge) {
      charge.update(performance.now());
      const c = charge.centers();
      const ip = interact.get('powerbank'); if (ip) ip.anchor.copy(c.power);
      const ih = interact.get('phone'); if (ih) ih.anchor.copy(c.phone);
    }
    // 会动的 NPC：锚点跟着 rig 实例的原点走（和上面 charge 同步左右声道锚点是同一个道理）
    if (talk) talk.updateAnchors();
    interact.update(view, { w: innerWidth, h: innerHeight }, performance.now());
    const f = (state.busy || state.ending) ? null : interact.focus;
    if (!HIDE_PROMPT) {
      // U23：label 为空（NPC）时不显示提示框；NPC 靠 outline 微亮作为"可点"的暗示
      const show = !!(f && f.label);
      if (show) {
        if (f.label !== promptText) {          // 换文案才量尺寸（offsetWidth 会强制布局）
          promptText = f.label;
          promptEl.textContent = f.label;
          promptW = promptEl.offsetWidth;
          promptH = promptEl.offsetHeight;
        }
        placePrompt(f, dt);                    // 贴在物件下方，缓慢跟随
      } else {
        promptText = '';
        promptEl.textContent = '';
      }
      promptEl.classList.toggle('on', show);
      promptShown = show;
    }
    state.focus = f ? f.id : null;
    // 充满后：先把手机/充电宝挂上 highlight（必须在 outlineItems 之前，本帧 outline 就亮）
    if (charge && charge.state === 'ready') {
      try { interact.highlight('phone', true); interact.highlight('powerbank', true); } catch (e) {}
    }
    stage.outlineItems = (f || interact.highlights.size) ? interact.outlineItems() : [];
  // outline 平滑：鼠标移入/移出不再一帧跳变；半径可 ?outlineRad= 调
  const wantOl = (f || interact.highlights.size) ? 1 : 0;
  window.__olK = (window.__olK ?? 0) + (wantOl - (window.__olK ?? 0)) * 0.16;
  {
    const uu = stage.post && stage.post.matComposite && stage.post.matComposite.uniforms;
    if (uu) {
      uu.uOutline.value = 1;
      if (uu.uOutlineAmt) uu.uOutlineAmt.value = window.__olK;
      if (!_outlineRadInit && uu.uOutlineRad) { uu.uOutlineRad.value = QS.has('outlineRad') ? +QS.get('outlineRad') : 10; _outlineRadInit = true; }
    }
  }
  // 电池 billboard：充上电之后常驻（story.battery > 2），手机/充电宝两个锚点
  // 显示时机：充上电之后（充电中/充满后）常驻；不按电量数字判断（初始 21% 会误显示）
  // 状态机：idle → play → charging → ready；一接上电（play/charging）就显示，充满后继续显示，
  // 拿手机（camera.active = 拔电）后消失。
  if (charge && (charge.state === 'play' || charge.state === 'charging' || charge.state === 'ready')) _battEver = true;
  const battLvl = Math.max(0, Math.min(1, (story && Number.isFinite(story.battery) ? story.battery : 21) / 100));
  const battOn = _battEver && !(camera && camera.active);
  updateBattBadges(battOn, battLvl, f ? f.id : null, !!(story && story.battery >= 60));
  // 充满后手机/充电宝的白色 outline 每帧强制保持（story 的闸门重算会清掉 highlight）
  if (charge && charge.state === 'ready' && interact) {
    try { interact.highlight('phone', true); interact.highlight('powerbank', true); } catch (e) {}
  }
    // 外壳字幕层：焦点变化事件（宋体文案由外壳渲染；本场景的 #prompt 只是兜底）
    const fid = f ? f.id : null;
    if (fid !== window.__lastFocusId) {
      window.__lastFocusId = fid;
      window.dispatchEvent(new CustomEvent('act2-focus', {
        detail: { id: fid, label: f ? f.label : '' },
      }));
    }
  } else {
    stage.outlineItems = [];
  }

  stage.frame(view, channels, state.time);
  if (intro) intro.render(stage.renderer);

  frames++; acc += dt;
  if (acc > 0.4) {
    const st = window.__stats || {};
    hud.textContent = `${(frames/acc).toFixed(0)} fps　吃面 ${state.bites}/${CONFIG.eat.bites}　`
      + (story ? `电量 ${story.info().battery.toFixed(0)}%　状态 ${story.info().state}　` : '')
      + `世界 恒亮(${WORLD_KEY} exp ${WORLD.exposure})　FOV ${view.fov.toFixed(0)}°`
      + `　Bloom ${stage.post.enabled ? stage.post.strength.toFixed(2) : 'off'}`
      + `　Rolloff ${stage.post.rolloff ? 'on' : 'off'}　曲线 ${stage.post.params.curve.toFixed(2)}`
      + `\n蒸汽 ${(channels.steam*100).toFixed(0)}%　阶段 ${state.phase}`
      + `\n场景 ${(st.scene||0).toLocaleString()} 点　总计 ${(st.total||0).toLocaleString()} 点`
      + (demoLines.length ? '\n' + demoLines.join('\n') : '');
    frames = 0; acc = 0;
  }
}

addEventListener('resize', () => stage.resize());
boot().catch(e => {
  // 兜底：boot 尾段（#load 已 display:none 之后）抛错时，错误必须还能看见。
  // 否则表现是「纯黑屏 + 控制台里一行红字」，排查起来等于瞎子（2026-11-17 记）。
  const el = document.getElementById('load');
  el.style.display = 'flex';
  el.textContent = '载入失败：' + e.message;
  console.error(e);
});

