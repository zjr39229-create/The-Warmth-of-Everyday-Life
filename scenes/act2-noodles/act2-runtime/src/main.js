// 第二幕运行时 —— 只做接线，具体逻辑在 core / gfx / scene / play 里。
// 扩展方式：
//   加资产   → props.json 加一条
//   加节奏   → CONFIG.eat / CONFIG.ending 改数据
//   加转场   → CONFIG.ending.steps 加一步，或 director.register 新 type
//   加通道   → CONFIG.world 加一行，stage.frame 自动应用
import * as THREE from 'three';
import { CONFIG, RIG, UP, EYE0, F0, V3, postureEye, applyOverrides, setEyeShift } from './core/config.js';
import { on, emit, EVENTS } from './core/bus.js';
import { View, Stage } from './gfx/stage.js';
import { makeSteamMaterial } from './gfx/materials.js';
import { Layout, basisFromYaw } from './scene/layout.js';
import { ProxyShadow } from './scene/proxy-shadow.js';
import { GroundReflection } from './gfx/reflection.js';
import { BinNoodles } from './scene/noodles.js';
import { Interactables } from './scene/interact.js';
import { ChargeTimeline, makeChargeSparkle } from './scene/charge.js';
import { CameraMode } from './scene/camera.js';
import { EntryIntro } from './scene/entry.js';
import { PaperBurst } from './scene/tissue.js';
import { SaucerFx } from './scene/dish.js';
import { Vehicle } from './scene/vehicle.js';
import { DialogueLabel } from './scene/dialogue.js';
import { LookController } from './scene/look.js';
// 碗的接触阴影/AO 已移到离线烘焙（tools/bake_props_lit.py 从碗点云实测底心/半径/高度），
// 运行时不再用 shadow.js 的解析圆柱（那套会因手填坐标/无接触环而"影子和碗分离"）。
import { Director, installDefaultSteps } from './play/director.js';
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
const SPEED = Math.max(0.1, +(QS.get('speed') || 1));   // ?speed=4 快放，调试用
const demoLines = [];
// 资源缓存：默认开（Cache API，服务器发不发 Cache-Control 都生效）。
// ?nocache=1 关掉 —— 改完 bin 又懒得清缓存时用。
initCache({ disabled: QS.has('nocache') });

// 音频：可用 ?mute=1 关掉；没有音频文件时自动静默
const audio = createAudio({ disabled: QS.has('mute') });
audio.load('./audio.json').catch(e => console.warn('[audio]', e.message));

const view = new View(UP, EYE0, RIG.yaw);
// 出图调试：?eye=x,y,z 把眼位钉死在世界坐标（俯视图/正视定位用；正常流程不传）
const EYE_OVERRIDE = QS.has('eye') ? V3(QS.get('eye').split(',').map(Number)) : null;
const stage = new Stage(canvas);
const layout = new Layout(stage, UP, emit);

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
if (QS.get('hud') === '0') hud.style.display = 'none';   // 出对比图时藏 HUD
// ?prompt=0：外壳接管字幕层时，关掉本场景自带的提示文案
const HIDE_PROMPT = QS.get('prompt') === '0';

const channels = {
  lean: 0,               // 0 = 常态姿态, 1 = 吃面弯腰
  steam: 0,              // 蒸汽强度
  drift: 1,              // 逐点漂浮的"开关/强度"（0 = 完全静止）
  driftScale: 1,         // ?drift= 的全局缩放（与 drift 分开，避免被姿态覆盖）
  driftAmp: CONFIG.drift.amp,  // 当前帧的基础幅度（米），每帧把慢呼吸算进去
  // NPC 点阵质感参数（点径/颗粒噪声/运动散射/残影）：直接引用 CONFIG.npc，
  // 调参台改一下，下一帧 applyUniforms 就读到新值，不需要重启。
  npc: CONFIG.npc,
  litProp: CONFIG.litProp,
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
const _shiftDirW = new THREE.Vector3();      // 桌宽方向
const _shiftFwdW = new THREE.Vector3();      // 桌深方向
const _shiftBase = new Map();                // id → 物件的基准 uOrigin
const _shiftAtBase = new Map();              // id → 物件的基准 pr.at（PBR 手机/交互锚点读它）
const _shiftBowlBase = new THREE.Vector3();  // 碗位基准（面条/交互锚点都挂在它上面）
const _shiftCur = new THREE.Vector3();

/** along = 沿桌宽，across = 沿桌深（米）。幂等：每次都从基准位置重算，不会越拖越偏。
 *  props / eye 两个开关分开：desk 调"桌上的东西"，view 调"人眼位"，互不影响。 */
function applyShift(along, across, what = 'both') {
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
  }
  if (what === 'both' || what === 'view') setEyeShift(d);
  refreshAnchors();
  return d;
}

/** 交互锚点在 register 时是 clone 的一份，拖滑条不会自己跟 —— 这里重新对一次。 */
function refreshAnchors() {
  if (!interact || !interact.get || !interact.get('bowl')) return;
  const bump = (id, up) => {
    const r = layout.getRec(id);
    const it = interact.get(id);
    if (r && it && Array.isArray(r.pr.at)) it.anchor.copy(V3(r.pr.at)).addScaledVector(UP, up);
  };
  interact.get('bowl').anchor.copy(BOWL_POS).addScaledVector(UP, 0.09);
  bump('tissue', 0.07);
  bump('saucer', 0.03);
  if (charge) {
    try {
      const c = charge.centers();
      const pb = interact.get('powerbank'), ph = interact.get('phone');
      if (pb && c && c.power) pb.anchor.copy(c.power);
      if (ph && c && c.phone) ph.anchor.copy(c.phone);
    } catch (e) { /* charge 还没绑定时忽略 */ }
  }
}

// ---------------------------------------------------------------- 可自由摆位的物件（?tune=seat / ?tune=pink）
// 为什么不并进 applyShift：凳子不属于"桌面一组"，它要能被自由摆到空地上任何地方。
// 但走的是同一套"改 uOrigin + 同步 pr.at"，所以静物的 OBB 影子会自动跟着走
// （proxy-shadow 每帧用当前 uOrigin 变换缓存的本地 bbox）。
//
// ★ 两条轴是**场景自己的轴**（桌宽 / 桌深，yaw 44.5°），不是世界 x/z 投到地面：
//  世界 X 投到地面那条轴和桌宽差 45°，拖"左右"会斜着走（2026-11-18 用户抓到）。
//  这里直接复用 applyShift 用的 `_shiftDirW` / `_shiftFwdW`，全仓库只有一套"桌面轴"定义。
//
// 做成工厂：CONFIG 里加一段 { id, on, u, v, yaw } 就能再挂一件，
// 不用把 pos/apply/info 那套抄一遍 —— 粉色凳子就是第二个实例。
function makePlacement(key) {
  const base = new THREE.Vector3();
  const U = new THREE.Vector3();       // 桌宽方向（场景轴，不是世界 X）
  const V = new THREE.Vector3();       // 桌深方向
  let rec = null;
  const cfg = () => CONFIG[key] || (CONFIG[key] = {});

  /** 两条"桌面轴"。全仓库只有这一处定义。 */
  function axes() {
    if (_shiftDirW.lengthSq() > 0.5) {
      U.copy(_shiftDirW).normalize();
      V.copy(_shiftFwdW).normalize();
    } else {
      // 兜底：万一 applyShift 那段没跑（顺序变了），自己按 yaw 44.5° 重建一次
      const Y = 44.5 * Math.PI / 180;
      U.set(Math.sin(Y), 0, Math.cos(Y)).addScaledVector(UP, -U.dot(UP)).normalize().negate();
      V.crossVectors(UP, U).negate().normalize();
    }
  }

  /** 当前世界位置（面板读数 / 导出 / 座位锚点都用它） */
  function pos(out = new THREE.Vector3()) {
    const s = cfg();
    return out.copy(base)
      .addScaledVector(U, s.u || 0)
      .addScaledVector(V, s.v || 0);
  }

  /** 换一件物件当目标：基准 = 它**当前**的 uOrigin。
   *  不能拿 pr.at 当基准 —— 世界坐标烘死的物件（桌、路）at 是 [0,0,0]，
   *  而它的几何本身就在世界坐标里，只有 uOrigin 才是"这件东西现在在哪"。 */
  function retarget(r) {
    if (!r || !r.mat || !r.mat.uniforms || !r.mat.uniforms.uOrigin) { rec = null; return false; }
    rec = r;
    axes();
    base.copy(r.mat.uniforms.uOrigin.value);
    return true;
  }

  function apply() {
    const r = rec;
    if (!r) return null;
    const s = cfg();
    const p = pos();
    r.mat.uniforms.uOrigin.value.copy(p);
    if (Array.isArray(r.pr.at)) { r.pr.at[0] = p.x; r.pr.at[1] = p.y; r.pr.at[2] = p.z; }
    // 圆凳转不转看不出来，但将来换方凳/高凳就要用；顺手也把 uBasis 刷成同一套约定
    const { r: rr, f } = basisFromYaw(s.yaw || 0, UP);
    r.mat.uniforms.uBasis.value.set(rr.x, -f.x, UP.x,
                                    rr.y, -f.y, UP.y,
                                    rr.z, -f.z, UP.z);
    // 显隐（只有写了 on 的物件才管）：收起时 OBB 影子跟着消失，因为 proxy-shadow 也看 pts.visible。
    // 注意 pr.visible=false 会让 layout.applyClarity() 跳过它（不再重算 visible），
    // 所以重新打开时必须自己把 pts.visible 点回来 —— 下面这一行就是干这个的。
    if (s.on !== undefined) {
      const on = s.on !== false;
      r.pr.visible = on;
      r.pts.visible = on;
    }
    return p;
  }

  /** 认位 + 把 CONFIG[key] 的偏移应用上去（boot 里调一次；之后面板改值走 apply()） */
  function init() {
    const s = cfg();
    const r0 = layout.getRec ? layout.getRec(s.id) : null;
    if (!retarget(r0)) return null;
    return apply();
  }

  /** 面板读数：位置 / 沿桌宽·桌深的偏移 / 离地高度 / 到眼睛的距离 */
  function info() {
    const s = cfg();
    const p = pos();
    const eye = postureEye({ fwd: 0, drop: 0 });
    return {
      ok: !!rec,
      id: s.id,
      at: p.toArray(),
      u: s.u || 0, v: s.v || 0,           // 相对基准的偏移（就是滑条上的值）
      h: p.dot(UP) - (RIG.ground ? RIG.ground.d : -1.1194034432406412),
      dist: p.distanceTo(eye),
      on: s.on !== false,
    };
  }

  return { pos, apply, init, info, retarget, axes, get rec() { return rec; } };
}

// 孩子那张米色凳子（?tune=seat）
const _seat = makePlacement('stool');
// 任意物件的摆位编辑（?tune=pink）—— 同一套数学，但"选哪件"由 CONFIG.pink.sel 决定
const _edit = makeEditor('pink');

const stoolPos = (out) => _seat.pos(out);
const applyStool = () => _seat.apply();
const initStool = () => _seat.init();
const stoolInfo = () => _seat.info();

/**
 * 物件摆位编辑器：比 makePlacement 多两件事 ——
 *   ① **能换目标**：CONFIG.<key>.sel 一变，就重新认基准（位置 / 朝向都以那件物件"现在"为准）；
 *   ② **能列清单**：面板的下拉框从这里拿"场景里所有可摆的静物"。
 *
 * 为什么不做射线拾取：我们的点云没有面、也没有物体 id，pickScene 只能打到 scene 点云上。
 * 所以"拾取"= 把每件物件的**包围盒中心**投到屏幕，取离准星最近的那个。
 * 对这件工具够用，而且不用在渲染管线里加一层 id buffer。
 */
function makeEditor(key) {
  const inner = makePlacement(key);
  let sel = null;
  const cfg = () => CONFIG[key] || (CONFIG[key] = {});

  /** 场景里"可摆"的物件：非蒙皮、不是 scene、不是多帧 clip 的从属帧、不是每帧被剧情驱动的（车）。
   *
   *  ⚠ 两个坑：
   *   ① layout 里**每一件**道具都带 `clips`（单帧的也有一个 default clip），
   *      只有多帧物件的"从属帧"才没有 —— 所以要留的是**有** clips 的那条记录。
   *   ② 车（role=vehicle）的 uOrigin 每帧由 scene/vehicle.js 重写，在这里拖了也会被盖回去。 */
  function list() {
    const out = [];
    for (const r of layout.items || []) {
      if (!r || r.isRig || !r.pts || !r.mat || !r.mat.uniforms || !r.mat.uniforms.uOrigin) continue;
      if (!r.pr || !r.pr.id || r.pr.id === 'scene') continue;
      if (!r.clips) continue;                      // 从属帧：和它的大哥共用几何，别单独挪
      if (r.pr.role === 'vehicle') continue;       // 每帧被 vehicle.js 驱动，拖不动
      out.push(r.pr.id);
    }
    return out;
  }

  /** 认一个物件当目标：基准 = 它**当前**的 uOrigin，滑条归零，朝向取它当前的绝对 yaw */
  function select(id, keepOn = false) {
    const r = layout.getRec ? layout.getRec(id) : null;
    const ok = !!inner.retarget(r);
    sel = ok ? id : null;
    const s = cfg();
    s.sel = sel;
    s.u = 0; s.v = 0;
    s.yaw = (ok && r.pr && Number.isFinite(r.pr.yaw)) ? r.pr.yaw : 0;
    if (!keepOn) s.on = true;                      // 换目标时别把它藏起来（boot 时不覆盖 CONFIG）
    return ok;
  }

  /** 准星拾取：选"包围盒中心在屏幕上离准星最近"的那件 */
  function pick() {
    const W = canvas.width, H = canvas.height;
    const focal = (H * 0.5) / Math.tan(view.fov * Math.PI / 360);
    const { fwd, right, up } = view.basis();
    const c = new THREE.Vector3();
    let best = null, bestD = Infinity;
    for (const id of list()) {
      if (!propCenter(layout.getRec(id), c)) continue;
      const q = c.clone().sub(view.eye);
      const z = q.dot(fwd);
      if (z <= 0.05) continue;
      const sx = W * 0.5 + focal * q.dot(right) / z;
      const sy = H * 0.5 - focal * q.dot(up) / z;
      const d = Math.hypot(sx - W * 0.5, sy - H * 0.5);
      if (d < bestD) { bestD = d; best = id; }
    }
    if (best && bestD < Math.min(W, H) * 0.45) { select(best); return best; }
    return null;
  }

  function apply() {
    const s = cfg();
    if (s.sel && s.sel !== sel) select(s.sel);
    return inner.apply();
  }

  function init() {
    const s = cfg();
    if (!select(s.sel || s.id, true)) return null;   // keepOn：别把 CONFIG 里的 on=false 覆盖掉
    return apply();
  }

  function info() {
    const s = cfg();
    const i = inner.info();
    const r = inner.rec;
    const lt = !!(r && r.mat && r.mat.defines && 'LIT' in r.mat.defines);
    return {
      ...i,
      sel: sel || s.sel,
      id: sel || s.id,
      on: s.on !== false,
      yaw: s.yaw || 0,
      lit: lt,
      shadow: !!(r && r.pts && r.pts.userData && r.pts.userData.shadowReceive),
      count: list().length,
    };
  }

  return {
    list, select, pick, apply, init, info,
    pos: (out) => inner.pos(out),
    get rec() { return inner.rec; },
  };
}

/** 物件本地包围盒中心 → 世界坐标（每件只算一次）。给"准星拾取"和"对准选中"用。 */
const _bbCache = new WeakMap();
function propCenter(rec, out) {
  if (!rec || !rec.pts) return null;
  const g = rec.pts.geometry;
  let bb = _bbCache.get(g);
  if (!bb) {
    const posA = g.getAttribute('position');
    if (!posA || !posA.count) return null;
    const a = posA.array;
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < posA.count; i++) {
      const x = a[i * 3], y = a[i * 3 + 1], z = a[i * 3 + 2];
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (z < z0) z0 = z; if (z > z1) z1 = z;
    }
    bb = { x: (x0 + x1) * 0.5, y: (y0 + y1) * 0.5, z: (z0 + z1) * 0.5 };
    _bbCache.set(g, bb);
  }
  const u = rec.mat.uniforms;
  out.set(bb.x, bb.y, bb.z).applyMatrix3(u.uBasis.value).add(u.uOrigin.value);
  return out;
}

const pinkPos = (out) => _edit.pos(out);
const applyPink = () => _edit.apply();
const initPink = () => _edit.init();
const pinkInfo = () => _edit.info();

/** 把镜头对准某件物件（瞄"面"的高度，不是地面）。
 *  boot 时调一次只是为了给个起点；真正好用的是面板上的 [对准…] 按钮 ——
 *  启动阶段入场/姿态还会覆盖一次 yaw/pitch，点按钮时那些已经结算完了，才真的钉得住。 */
function aimAtPoint(p) {
  if (!look || !look.set) return;
  const e = postureEye({ fwd: 0, drop: 0 });
  const d = p.clone().sub(e);
  const len = Math.max(1e-6, d.length());
  // ⚠ 俯仰必须按**世界 up** 投影算，不能直接用 d.y：世界是 Y 向下、而且 UP ≠ −Y（z 还有 −0.125），
  //   用原始 y 分量会把高差算大一圈（实测 -43°，正确的是 -26°，凳子直接顶到画面边上去）。
  const up = d.dot(UP);
  look.set(Math.atan2(d.x - UP.x * up, d.z - UP.z * up),
           Math.asin(Math.max(-1, Math.min(1, up / len))));
}

/** 对准凳子（凳面高度） */
function aimAtStool() { aimAtPoint(stoolPos().addScaledVector(UP, 0.30)); }
/** 对准"当前选中的那件物件"（瞄它的包围盒中心，不是地面点） */
function aimAtPink() {
  const c = new THREE.Vector3();
  if (!propCenter(_edit.rec, c)) { aimAtPoint(pinkPos()); return; }
  aimAtPoint(c);
}

// ---------------------------------------------------------------- 准星拾取（?pick=1 / ?tune=seat 下按 P）
// 为什么需要它：scene.bin 是人眼重建的，同一块"黑粒子"没法靠"把凳子拖过去重叠"来定位 ——
// 屏幕重叠只说明遮挡关系，定不了深度。这里直接做**反投影**：把准星对准那块、按 P，
// 就把屏幕上那一点对应的场景点找出来，再把它周围一圈离地的点聚成盒子打出去。
// 拿到盒子就能用 tools/squash_region.py 压平。
let _pick = null;                 // 最近一次拾取的结果（面板会读它）

/** 屏幕中心（或给定像素）拾取：找投影落在这个像素附近、且离眼睛最近的场景点。 */
function pickScene(cx, cy, tolPx = 10) {
  const rec = layout.getRec ? layout.getRec('scene') : null;
  if (!rec || !rec.pts) return null;
  const g = rec.pts.geometry;
  const pos = g.getAttribute('position');
  const n = pos.count;
  const W = canvas.width, H = canvas.height;
  const focal = (H * 0.5) / Math.tan(view.fov * Math.PI / 360);
  const { fwd, right, up } = view.basis();
  const ex = view.eye.x, ey = view.eye.y, ez = view.eye.z;
  let best = -1, bestZ = Infinity, bx = 0, by = 0, bz = 0;
  const arr = pos.array;
  for (let i = 0; i < n; i++) {
    const qx = arr[i * 3] - ex, qy = arr[i * 3 + 1] - ey, qz = arr[i * 3 + 2] - ez;
    const z = qx * fwd.x + qy * fwd.y + qz * fwd.z;
    if (z <= 0.05) continue;
    const sx = W * 0.5 + focal * (qx * right.x + qy * right.y + qz * right.z) / z;
    const sy = H * 0.5 - focal * (qx * up.x + qy * up.y + qz * up.z) / z;
    if (Math.abs(sx - cx) > tolPx || Math.abs(sy - cy) > tolPx) continue;
    if (z < bestZ) { bestZ = z; best = i; bx = arr[i * 3]; by = arr[i * 3 + 1]; bz = arr[i * 3 + 2]; }
  }
  if (best < 0) return null;
  // 以命中点为中心，把 1.0 m 内、离地 >0.04 m 的点收成一个盒子
  const gc = RIG.ground ? -RIG.ground.d : 1.1194034432406412;
  const hh = (x, y, z) => x * UP.x + y * UP.y + z * UP.z + gc;
  const eu = new THREE.Vector3(1, 0, 0).addScaledVector(UP, -UP.x).normalize();   // 仅用于比较（非场景轴）
  const ev = new THREE.Vector3().crossVectors(UP, eu).normalize();
  const bu = bx * eu.x + by * eu.y + bz * eu.z;
  const bv = bx * ev.x + by * ev.y + bz * ev.z;
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity, h0 = Infinity, h1 = -Infinity, cnt = 0;
  for (let i = 0; i < n; i++) {
    const x = arr[i * 3], y = arr[i * 3 + 1], z = arr[i * 3 + 2];
    const pu = x * eu.x + y * eu.y + z * eu.z, pv = x * ev.x + y * ev.y + z * ev.z;
    if ((pu - bu) * (pu - bu) + (pv - bv) * (pv - bv) > 1.0) continue;
    const ph = hh(x, y, z);
    if (ph < 0.04) continue;
    cnt++;
    if (pu < u0) u0 = pu; if (pu > u1) u1 = pu;
    if (pv < v0) v0 = pv; if (pv > v1) v1 = pv;
    if (ph < h0) h0 = ph; if (ph > h1) h1 = ph;
  }
  return {
    hit: [+bx.toFixed(3), +by.toFixed(3), +bz.toFixed(3)],
    hitH: +hh(bx, by, bz).toFixed(3),
    dist: +bestZ.toFixed(2),
    pts: cnt,
    box: cnt ? [+u0.toFixed(2), +u1.toFixed(2), +v0.toFixed(2), +v1.toFixed(2), +h0.toFixed(2), +h1.toFixed(2)] : null,
  };
}

function doPick() {
  _pick = pickScene(canvas.width * 0.5, canvas.height * 0.5);
  window.__lastPick = _pick;
  if (_pick) {
    console.log('[pick] 命中', _pick.hit, 'h=' + _pick.hitH, '距离', _pick.dist, 'm');
    console.log('[pick] 周围 1 m 内离地点', _pick.pts, '盒子 u0,u1,v0,v1,h0,h1 =',
                _pick.box && _pick.box.join(','));
  } else {
    console.log('[pick] 准星没打到任何场景点');
  }
  return _pick;
}

// ---------------------------------------------------------------- 幼童 NPC 的实时覆盖（?tune=child）
// 为什么单独做一块：这个 NPC 是唯一一具"坐矮凳、脚悬空、体型只有成人一半"的角色，
// 朝向、坐高、以及"他在这个暗位置够不够亮"三件事都只能靠眼睛定，靠数值推不出来。
// 覆盖项全部写在 CONFIG.child 上，applyChild() 负责把它们写进材质 uniform / 骨架参数 / 影子倍率。
const _childBase = { yaw: 0, amb: null, dir: 1, sheen: 0, gain: 1 };
let _childRec = null;

function childRec() {
  if (_childRec) return _childRec;
  const r = layout.getRec ? layout.getRec(CONFIG.child.id) : null;
  _childRec = (r && r.isRig) ? r : null;
  return _childRec;
}

/** 凳子的座面高度 —— 直接从凳子自己的几何量（模型空间 z 的最大值），不手填。
 *  换一张凳子、或者凳子被重新烘过，"屁股坐多高"都会自动跟上。 */
let _seatTop = null;
function seatTop() {
  if (_seatTop != null) return _seatTop;
  const r = layout.getRec ? layout.getRec(CONFIG.stool.id) : null;
  if (!r || !r.pts) return (_seatTop = 0.30);
  const pos = r.pts.geometry.getAttribute('position');
  let m = 0;
  for (let i = 0; i < pos.count; i++) m = Math.max(m, pos.getZ(i));
  return (_seatTop = m);
}

/** 当前朝向下的水平前向：模型 −y 是正面 → 世界 +f */
function childFacing(out = new THREE.Vector3()) {
  const a = CONFIG.child.yaw * Math.PI / 180;
  out.set(Math.sin(a), 0, Math.cos(a));
  return out.addScaledVector(UP, -out.dot(UP)).normalize();
}

/** 屁股（骨盆关节）的世界坐标 —— 面板靠它判断"到底有没有坐在凳子上" */
function childPelvis(out = new THREE.Vector3()) {
  const r = childRec();
  if (!r) return out.set(0, 0, 0);
  return r.rig.pos(r.rig.bone('Hips'), out);
}

/** 把 CONFIG.child 写进场景。
 *
 *  ★ 锚点是**屁股**，不是脚。骨架里骨盆在模型空间 (0, hipBack, seatH)，而模型原点在脚底 ——
 *    所以"改朝向 / 改脚的位置"如果只动 uBasis，转的就是**脚**那个点，屁股会绕圈跑。
 *    这里的做法反过来：先把骨盆钉在座面正上方，再由它反推模型原点（脚底）写回 at/origin。
 *    ⇒ 转朝向 = 绕屁股转；改脚 = 脚动、屁股不动。
 *
 *  幂等：每次都从凳心和座面重算，不会累积。 */
function applyChild() {
  const r = childRec();
  if (!r) return null;
  const c = CONFIG.child;
  const u = r.mat.uniforms;

  const top = seatTop();
  const seatH = top + c.hipOffset;            // 骨盆离地高度 = 座面 + 屁股那层厚度
  const f = childFacing();
  const stool = stoolPos();                   // S02_D 的原点（地面点）
  // 骨盆坐点：座面正上方。**式子里没有 f** —— 所以转朝向时屁股原地不动。
  const pelvisWorld = stool.clone().addScaledVector(UP, seatH);
  // 反推模型原点：world_pelvis = at − f·hipBack + UP·seatH
  const at = pelvisWorld.clone().addScaledVector(f, c.hipBack).addScaledVector(UP, -seatH);
  // 化简后 at = 凳心 + f·hipBack，是一个地面点；脚就落在它附近（高度由 ankleZ 定）

  const inst = r.instance;
  if (inst) { inst.baseOrigin.copy(at); inst.origin.copy(at); }
  if (r.pr) r.pr.at = at.toArray();

  // 朝向：uBasis 三列 = (r, −f, UP)，中列取负的原因见 layout.basisFromYaw
  const { r: rr } = basisFromYaw(c.yaw, UP);
  u.uBasis.value.set(rr.x, -f.x, UP.x,
                     rr.y, -f.y, UP.y,
                     rr.z, -f.z, UP.z);

  // 坐姿：只喂"骨盆高度 + 脚在哪"，脚怎么弯由 IK 解 —— 这两项都不会挪屁股
  const m = inst && inst.motion;
  if (m && m.p) {
    m.p.seatH = seatH;
    m.p.hipBack = c.hipBack;
    m.p.ankleZ = c.ankleZ;
    // 手"没事干"时放哪（发呆 / 张望 / 另一只手在吃手）。同样只喂参数，位置由 IK 解。
    m.p.restThigh = c.restThigh;
    m.p.restThighUp = c.restThighUp;
    m.p.restThighFwd = c.restThighFwd;
    m.p.restThighSide = c.restThighSide;
    m.p.elbowBend = c.elbowBend;   // 大臂↔小臂的夹角：IK 之后再折多少度
  }

  // 受光：NPC 的 shadowReceive=false，所以 stage 每帧**不会**覆盖这几个 uniform，
  // 写一次就一直有效（静物那条路是每帧按 litProp 覆盖的，两者互不影响）。
  u.uLitGain.value = c.litGain;
  u.uLDir.value = c.dirK;
  u.uLEnv.value.set(c.envAdd, c.envAdd, c.envAdd);
  if (u.uLSheen) u.uLSheen.value = c.sheen;
  // 影子：proxy-shadow 优先读 pr.shadowScale
  if (r.pr) r.pr.shadowScale = c.shadowScale;
  return r;
}

/** 屁股 ↔ 凳心的读数：水平距离应该**恒等于 0**（= 真的坐在上面），
 *  高度应该 = 座面 + 厚度。转朝向时这两个数都不该变。
 *  ⚠ 骨架 `rig.pos()` 给的是**模型空间**，必须过一遍 uBasis+uOrigin 才是世界坐标
 *    （直接拿模型坐标去减凳心会得到 5 m 这种离谱值）。 */
function childSeatCheck() {
  const r = childRec();
  if (!r) return null;
  const u = r.mat.uniforms;
  const world = childPelvis().applyMatrix3(u.uBasis.value).add(u.uOrigin.value);
  const d = world.clone().sub(stoolPos());
  const up = d.dot(UP);
  return {
    horiz: +d.clone().addScaledVector(UP, -up).length().toFixed(4),
    height: +up.toFixed(4),
    seatTop: +seatTop().toFixed(3),
    pelvis: world.toArray().map((v) => +v.toFixed(3)),
  };
}

/** 肘角读数（度）：肩→肘 与 肘→腕 两根骨之间的夹角。180° = 完全伸直。
 *  为什么要读它：两骨 IK 的肘角**只能**由"肩到手的距离"决定，手放腿上时那个距离
 *  正好卡在臂展边缘，于是手臂被解成一条直线 —— 光看手臂粗细看不出"是不是伸直了"，
 *  有个数就能把 elbowBend 调到想要的角度。 */
const _elA = new THREE.Vector3();
const _elB = new THREE.Vector3();
const _elC = new THREE.Vector3();
const _elD = new THREE.Vector3();
const _elE = new THREE.Vector3();
function childElbow() {
  const r = childRec();
  if (!r) return null;
  const sk = r.rig;
  const out = {};
  for (const side of ['L', 'R']) {
    const ua = sk.bone(`UpperArm.${side}`), la = sk.bone(`LowerArm.${side}`), hd = sk.bone(`Hand.${side}`);
    if (ua < 0 || la < 0 || hd < 0) { out[side] = null; continue; }
    sk.pos(ua, _elA); sk.pos(la, _elB); sk.pos(hd, _elC);
    const a = _elD.copy(_elA).sub(_elB).normalize();   // 肘 → 肩
    const b = _elE.copy(_elC).sub(_elB).normalize();   // 肘 → 腕
    out[side] = +(Math.acos(Math.max(-1, Math.min(1, a.dot(b)))) * 180 / Math.PI).toFixed(1);
  }
  return out;
}

/** 光影读数：用材质里**当前**那组 uniform 手算三个朝向的亮度，给出明暗比。
 *  这不是从屏幕取色（点云没有 readback），而是同一个 litShade 公式在 CPU 上的复算。
 *  为什么不只看"总亮度"：他面朝镜头、光从头顶来，正面几乎吃不到方向光 ——
 *  只看平均亮度会以为"还行"，实际是「顶亮脸黑」的剪影。 */
const _cpA = new THREE.Vector3();
const _cpB = new THREE.Vector3();
const _cpN = new THREE.Vector3();
const _cpD = new THREE.Vector3();   // ⚠ 必须和 _cpN 分开：lum() 里要 copy 光方向，
                                    //   共用会把传进来的法线覆盖掉（顶面读数曾因此翻倍）。
function childShadeProbe() {
  const r = childRec();
  if (!r) return null;
  const u = r.mat.uniforms;
  const amb = u.uLAmb.value, keyC = u.uLKeyC.value, keyD = u.uLKeyD.value;
  const sgnC = u.uLSgnC.value, sgnD = u.uLSgnD.value, env = u.uLEnv.value;
  const keyI = u.uLKeyI.value, sgnI = u.uLSgnI.value, dirK = u.uLDir.value, gain = u.uLitGain.value;
  const yaw = CONFIG.child.yaw * Math.PI / 180;
  _cpA.set(Math.sin(yaw), 0, Math.cos(yaw)).addScaledVector(UP, -_cpA.dot(UP)).normalize();  // 正面
  _cpB.crossVectors(UP, _cpA).normalize();                                                   // 侧面
  const lum = (n) => {
    const lam = Math.max(0, n.dot(_cpD.copy(keyD).negate()));
    const top = Math.max(0, n.dot(_cpD.copy(sgnD).negate()));
    const R = env.x + dirK * (amb.x + keyC.x * lam * keyI + sgnC.x * top * sgnI);
    const G = env.y + dirK * (amb.y + keyC.y * lam * keyI + sgnC.y * top * sgnI);
    const B = env.z + dirK * (amb.z + keyC.z * lam * keyI + sgnC.z * top * sgnI);
    return (0.2126 * R + 0.7152 * G + 0.0722 * B) * gain;
  };
  const front = lum(_cpA);
  const top = lum(_cpN.copy(UP));
  const side = (lum(_cpB) + lum(_cpB.negate())) * 0.5;
  return {
    front: +front.toFixed(3), top: +top.toFixed(3), side: +side.toFixed(3),
    // 脸 vs 侧：判断"脸是不是在阴影里"最直接的一对数（两者都是竖直面）
    faceSide: +(front / Math.max(side, 1e-4)).toFixed(2),
    // 脸 vs 顶：判断"是不是只剩剪影"
    faceTop: +(front / Math.max(top, 1e-4)).toFixed(2),
  };
}

/** 把镜头对准孩子（瞄准胸口，不是脚底） */
function aimAtChild() {
  const r = childRec();
  if (!r || !look || !look.set) return;
  const c = r.instance.origin.clone().addScaledVector(UP, 0.55);
  const e = postureEye({ fwd: 0, drop: 0 });
  const d = c.sub(e);
  const len = Math.max(1e-6, d.length());
  const up = d.dot(UP);
  look.set(Math.atan2(d.x - UP.x * up, d.z - UP.z * up),
           Math.asin(Math.max(-1, Math.min(1, up / len))));
}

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
let dialogueLabel = null;  // NPC 台词（世界锚点）
let proxyShadow = null;    // 代理阴影：骨头胶囊 → 场景点压暗（见 scene/proxy-shadow.js）
let reflection = null;     // 地面湿反射：运行时 envmap 查表（见 gfx/reflection.js）
// 会动的 NPC：交互锚点每帧跟着 rig 实例的原点走。注册时给的 anchor 会被 interact.register
// clone 一份冻住 —— 走路 NPC 走出 10 m 后焦点锥还留在出生点，于是"看着空地也亮白框、
// 看着人反而不亮"。这里存 { rec, item, dy }，由 loop() 每帧重算。
const NPC_FOLLOW = [];
const _npcAnchor = new THREE.Vector3();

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
    { type: 'wait', dur: CONFIG.eat.swap - CONFIG.eat.in },
    { type: 'emit', name: 'eat:swap' },
    { type: 'wait', dur: CONFIG.eat.end - CONFIG.eat.swap },
    { type: 'emit', name: 'eat:done' },
    { type: 'wait', dur: CONFIG.eat.hold - CONFIG.eat.end },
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
  if (advancePhase('eat:free') === 'steam' && interact) interact.setEnabled('steam', true);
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

// ---------------------------------------------------------------- 数据归一化
/** NPC 台词归一：string / string[] / {lines, gapMs, angle, anchorDy, once} 三种写法都认。
 *  返回 null 表示"这个 NPC 不说话"（不进 interact 注册表）。 */
function normalizeNpcLine(v) {
  if (!v) return null;
  const D = { angle: 12, anchorDy: 1.25, gapMs: 0, once: false };
  if (typeof v === 'string') return v ? { ...D, lines: [v] } : null;
  if (Array.isArray(v)) {
    const lines = v.filter(x => typeof x === 'string' && x);
    return lines.length ? { ...D, lines } : null;
  }
  if (typeof v === 'object') {
    const lines = Array.isArray(v.lines) ? v.lines.filter(x => typeof x === 'string' && x)
      : (typeof v.line === 'string' && v.line ? [v.line] : []);
    if (!lines.length) return null;
    return {
      lines,
      angle: v.angle ?? D.angle,
      anchorDy: v.anchorDy ?? D.anchorDy,
      gapMs: v.gapMs ?? D.gapMs,
      once: v.once ?? D.once,
    };
  }
  return null;
}

/** NPC 交互锚点：会走的 NPC 用 rig 实例的**当前**原点，否则退回 props 里的 at。
 *  dy 是沿 UP 抬多高（1.25 ≈ 头部）。写进 out 以免每帧 new。 */
function npcAnchor(rec, dy, out = new THREE.Vector3()) {
  const o = (rec.instance && rec.instance.origin) || V3(rec.pr.at);
  return out.copy(o).addScaledVector(UP, dy);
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
let skipMove = false;                        // 刚锁定指针时浏览器会甩一个大 delta，丢掉它

const locked = () => document.pointerLockElement === canvas;

function lookBy(dx, dy) {
  if (state.busy || state.ending) return;
  // 灵敏度按 FOV 缩放：吃面收窄到 42° 时同步放慢，避免"碗看起来在抖"。
  look.look(dx, dy, view.fov / CONFIG.fov);
}

canvas.addEventListener('click', () => {
  const hadFocus = !!(interact && interact.focus);
  if (!locked()) {
    const r = canvas.requestPointerLock?.();
    if (r && r.catch) r.catch(() => {});          // 新版 Chrome 返回 Promise
    // 第一下点击：既锁指针，也触发已经聚焦的物件（避免"点了没反应"）
    if (hadFocus) onClickActivate();
    return;
  }
  onClickActivate();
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
// X1：交互一律鼠标左键（不再有 E 键）。未锁指针时第一下点击只锁指针。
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
  director.play(eatSteps());
}

// ---------------------------------------------------------------- 启动
async function boot() {
  // 并发取 bin（默认 6），并把字节写进本地缓存 —— 见 core/assetcache.js
  await layout.load('./props.json', { concurrency: CONFIG.net.concurrency });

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
    applyShift(CONFIG.eyeShift.along || 0, CONFIG.eyeShift.across || 0, 'view');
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
  // 默认值就是出厂值，所以这里调不调都一样；?tune=child 打开后才真正用得上。
  {
    if (applyChild()) {
      const s = childShadeProbe();
      console.log(`[child] yaw ${CONFIG.child.yaw}°  光影 正/顶/侧 ${s.front}/${s.top}/${s.side}  对比 ${s.contrast}:1`);
    } else {
      console.warn(`[child] props.json 里没有 ${CONFIG.child.id}`);
    }
  }
  // 代理阴影：每帧按骨骼位置生成胶囊，场景点被挡住 sign 光时压暗。
  //   ?pshadow=0 关（干净 A/B）　?pshadow=2 诊断视图（遮挡率画成品红）
  proxyShadow = new ProxyShadow(CONFIG.shadow);
  if (QS.get('pshadow') === '0') proxyShadow.setEnabled(false);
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
  window.__phnRec = layout.getRec('PHN');
  window.__timings = window.__timings || {};
  window.__timings.ready = performance.now();
  // PBR 默认启用时才隐藏点云；pbrOff 时点云手机保留作为回退
  if (!QS.has('pbrOff') && window.__phnRec) window.__phnRec.pts.visible = false;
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
        if (phn) {
          phn.pts.visible = false;
          window.__phnRec = phn;
        }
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
  //   默认 = 绿桌（props 的 T01.bin = T01_table_lit.bin，M_TableGreen + despeckle）；
  //   ?table=green 是同一份 bin 的显式写法（保留兼容）；?table=flat 白桌·无纹理版（A/B before）。
  //   ?table=scan  = 2026-11-19 接入的组里绿桌（Tripo 扫描件 + 2048² 贴图）。
  const tableMode = QS.get('table');
  // 扫描版绿桌：桌面 2mm / 腿框 4mm，309k 点，带逐点 roughness/metalness。
  // 点径必须走 dotRatio 而不是绝对 px：绝对 px 的 cap 在近景没有约束力，
  // ps 会被算成 3 倍点距，点互相覆盖 → 桌面又糊回一块（这正是老桌"像光滑贴图"的成因之一）。
  const SCAN_BIN = './data/T01_green_rt.bin';
  const isScan = tableMode === 'scan';
  // ?tune=bump：粗糙度调参。**每一档都是单独烘的真 bin**，下拉切换整套几何。
  // 试过用一份 22 B 双法线 bin 在着色器里插值，但半档会让桌面 sheen 扫过一条亮
  // 反射带，亮度先升后降，反而看不出糙不糙 —— 真烘焙才是所见即所得。
  const wantBump = QS.get('tune') === 'bump';
  // ?tableBin=./data/_t01/xxx.bin  通用调试口：任意 bin 当 T01_alt 载入（调桌面用，不动原始 bin）
  const tableBin = QS.get('tableBin');
  const useBumpVariants = isScan && wantBump && !tableBin;
  const bumpVariants = useBumpVariants ? (await import('./dev/bump-tune.js')).BUMP_VARIANTS : null;
  // 默认档 = config 里的 bump.preset（发布版是 p3）。它占 T01_alt，其余各占一件。
  const bumpDefaultId = (CONFIG.bump && CONFIG.bump.preset) || 'p3';
  const bumpIds = bumpVariants
    ? bumpVariants.map((v) => (v.id === bumpDefaultId ? 'T01_alt' : `T01_bump_${v.id}`))
    : null;
  if (tableMode === 'green' || tableMode === 'flat' || isScan || tableBin) {
    // 关掉本体要走 pr.visible，不能只写 pts.visible：
    // applyClarity 每帧按 pr.visible 重算可见性，直接改 pts.visible 会被它覆盖回来，
    // 结果是两张桌子同时在场、共面 z-fighting（?table=green 从上线起就是这个状态）。
    // 写成 pr.visible=false 之后 applyClarity 会跳过它，pts 保持 add 时的 false。
    const baseRec = layout.getRec('T01');
    if (baseRec) { baseRec.pr.visible = false; baseRec.pts.visible = false; }
    const bin = tableBin || (isScan ? (useBumpVariants
        ? (bumpVariants.find((v) => v.id === bumpDefaultId) || bumpVariants[0]).bin
        : SCAN_BIN)
      : (tableMode === 'green' ? './data/T01_table_lit.bin' : './data/T01_table_lit_white_flat.bin'));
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
    // 其余档位各占一件（同一批点位，只差反照率与法线），默认全关，由调参台按选择点亮
    if (useBumpVariants) {
      for (const v of bumpVariants) {
        if (v.id === bumpDefaultId) continue;
        await layout.add({ id: `T01_bump_${v.id}`, bin: v.bin, ...tableOpts });
      }
    }
  }
  const table = layout.getRec((tableMode === 'green' || tableMode === 'flat' || isScan || tableBin) ? 'T01_alt' : 'T01');
  if (table) {
    // 2026-11-17：默认已从白桌改成绿桌（props 的 T01.bin），日志不能再写死 "white(textured)"，
    // 直接打实际 bin 路径 —— 排查"桌子颜色不对"时这行是第一现场。
    console.log('[table] mode =', tableMode || (tableBin ? 'tableBin' : 'default'), '·', table.pr.bin || '(no bin)');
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

  // NPC 对话数据（短句，一句一个；外壳用 act2-focus 的 label 走宋体字幕）
  let npcLines = {};
  try {
    npcLines = await (await fetch('./data/npc_dialogue.json')).json();
  } catch (e) { console.warn('[npc] dialogue load failed', e); }
  // ---------------------------------------------------------------- B：可交互物注册表
  // 只登记「能聚焦/能触发」的东西；动作通过 onActivate 回调，注册表本身不碰状态机。
  // 光球/外壳用 window.__interact.anchors() 取落点、highlight(id,on) 点亮。
  interact = new Interactables();
  interact.register({
    id: 'bowl',
    points: layout.get('B01'),                                  // 碗点云 → 画白 outline
    anchor: BOWL_POS.clone().addScaledVector(UP, 0.09),         // 碗沿中心
    angle: CONFIG.eat.promptAngle,
    label: '吃 面',
    onActivate: () => { if (state.bites < CONFIG.eat.bites && !state.busy) startEat(); },
  });
  interact.register({
    id: 'steam',
    points: [],                                                 // 蒸汽是特效，不进 outline
    anchor: STEAM_POS.clone().addScaledVector(UP, 0.55),        // 灶口蒸汽柱中部
    angle: CONFIG.gaze.steamAngle,
    label: '凝 视',
    enabled: false,
    onActivate: () => { if (state.phase === 'steam' && !state.ending) startGaze(); },
  });
  // D：抽纸盒（点一下抽一张，最多 3 次；纸屑上抛 + 白 outline + 宋体提示）
  const tisRec = layout.getRec('TISSUE');
  if (tisRec) {
    paperBurst = new PaperBurst();
    stage.add(paperBurst.pts, 'prop');
    let pulls = 0;
    window.__tissuePulls = 0;
    interact.register({
      id: 'tissue',
      points: tisRec.pts,
      anchor: V3(tisRec.pr.at).addScaledVector(UP, 0.07),
      angle: 8,
      label: '抽 纸',
      onActivate: () => {
        if (pulls >= 3) return;
        pulls++;
        window.__tissuePulls = pulls;
        paperBurst.pull(performance.now(), V3(tisRec.pr.at).addScaledVector(UP, 0.055));
        if (pulls >= 3) interact.setEnabled('tissue', false);
      },
    });
  }

  // E：料碟（点一下，辣椒/葱花粒子飞进碗里，碗内料永久增加）
  const sauRec = layout.getRec('SAUCER');
  if (sauRec) {
    saucerFx = new SaucerFx();
    stage.add(saucerFx.fly, 'prop');
    stage.add(saucerFx.persist, 'prop');
    window.__saucerUses = 0;
    let uses = 0;
    interact.register({
      id: 'saucer',
      points: sauRec.pts,
      anchor: V3(sauRec.pr.at).addScaledVector(UP, 0.03),
      angle: 8,
      label: '加 料',
      onActivate: () => {
        if (uses >= 5) return;
        uses++;
        window.__saucerUses = uses;
        saucerFx.sprinkle(performance.now(),
          V3(sauRec.pr.at).addScaledVector(UP, 0.020),
          BOWL_POS.clone().addScaledVector(UP, 0.055));
      },
    });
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
    });
    stage.add(vehicle.pts, 'prop');
    stage.add(vehicle.shadow, 'prop');
    stage.add(vehicle.reflection, 'prop');
    window.__vehicle = vehicle;
    window.__timings = window.__timings || {}; window.__timings.vehicle = performance.now();
  }

  // G：NPC 对话（每个 NPC 一句；焦点只亮最近一个，不长期满屏 outline）
  // 台词数据两种写法都支持（见 data/npc_dialogue.json）：
  //   旧：  "npc_sit_01": "你先吃，我不急。"
  //   新：  "npc_sit_01": { "lines": ["…", "…"], "gapMs": 2600, "angle": 12, "anchorDy": 1.25, "once": false }
  // 注册逻辑不认具体 NPC 名字，只认 id 前缀与数据形状 → 加 NPC 不用改这里。
  dialogueLabel = new DialogueLabel();
  {
    const registered = new Set();
    for (const rec of layout.items) {
      const id = rec.pr && rec.pr.id;
      if (!id || !id.startsWith('npc_') || registered.has(id) || !rec.pts) continue;
      registered.add(id);
      const spec = normalizeNpcLine(npcLines[id]);
      if (!spec) continue;
      let spent = false;
      // 锚点给一份初值就行，之后每帧由 loop() 按 rig 实例原点重算（见 npcAnchor）。
      // 不能再把 V3(rec.pr.at) 当成"这个 NPC 在哪"——走路 NPC 的原点每帧都在动。
      const anchorBase = npcAnchor(rec, spec.anchorDy);
      const it = interact.register({
        id,
        points: rec.pts,
        anchor: anchorBase,
        angle: spec.angle,
        label: '',   // U23：NPC 不要可交互提示大字（用户明确说多余）
        silent: true, // ③ 不发 act2-focus，避免外壳把 id 当调试标签画出来（npc_walk_01）
        onActivate: () => {
          if (spec.once && spent) return;
          spent = true;
          // X2：世界锚点台词（淡入上飘 + 鼠标离开停留 1s 再淡出）
          // 锚点在触发这一刻才算：台词要跟着人，不能飘在出生点
          const sayAt = npcAnchor(rec, spec.anchorDy - 0.10);
          if (dialogueLabel) dialogueLabel.say(spec.lines, sayAt, performance.now(), spec.gapMs);
        },
      });
      NPC_FOLLOW.push({ rec, item: it, dy: spec.anchorDy });
    }
  }

  window.__interact = interact;                                 // 外壳/光球读写入口
  if (QS.has('highlight')) interact.highlight(QS.get('highlight'), true);   // 出图调试

  // ---------------------------------------------------------------- C：充电宝 / 手机时间线
  // 独立状态机（不进 director）：点击 → 手机接上 → 右移 → 等真实 2 分钟 → 白色粒子高光。
  const pwrRec = layout.getRec('PWR');
  const phnRec = layout.getRec('PHN');
  if (pwrRec && phnRec) {
    const { r } = basisFromYaw(pwrRec.pr.yaw, UP);
    const slideDir = r.clone().multiplyScalar(-1);              // 屏幕右 ≈ 桌面 -r
    const chargeSec = QS.has('chargeSec') ? Math.max(0, +QS.get('chargeSec')) : 120;
    sparkle = makeChargeSparkle(pwrRec);
    stage.add(sparkle, 'prop');
    charge = new ChargeTimeline({
      chargeMs: chargeSec * 1000,
      up: UP,
      slideDir,
      slideDist: 0.085,                                       // 右移到桌侧（约 8.5 cm，屏幕上 ~80px）
      onReady: () => {
        interact.setEnabled('phone', true);
        // 出图调试：到点后按 ?highlight=<id> 强制点亮（boot 时 phone 还没 enable，会被 no-op）
        if (QS.has('highlight')) interact.highlight(QS.get('highlight'), true);
        // 到点：两者亮起白色粒子高光（sparkle 已在时间线里 visible=true）
        window.dispatchEvent(new CustomEvent('act2-charge-ready', { detail: { id: 'phone' } }));
      },
    });
    charge.bind({ power: pwrRec, phone: phnRec, sparkle });
    interact.register({
      id: 'powerbank',
      points: pwrRec.pts,
      anchor: charge.centers().power,
      angle: 10,
      label: '充 电',
      onActivate: () => {
        if (charge.start(performance.now())) interact.setEnabled('powerbank', false);
      },
    });
    interact.register({
      id: 'phone',
      points: phnRec.pts,
      anchor: charge.centers().phone,
      angle: 10,
      label: '拿 起 手 机',
      enabled: false,
      onActivate: () => {
        window.dispatchEvent(new CustomEvent('act2-phone-pickup', { detail: { id: 'phone' } }));
        if (camera) camera.enter(performance.now());
      },
    });
    if (QS.has('chargeAuto')) {
      setTimeout(() => {
        if (charge.start(performance.now())) interact.setEnabled('powerbank', false);
      }, 300);
    }
  }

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
  if (QS.has('dlgTest') && dialogueLabel) {
    const cid = QS.get('dlgTest') || 'npc_stand_01';
    const rec = layout.getRec(cid);
    if (rec) {
      setTimeout(() => {
        dialogueLabel.say(['测试台词一', '测试台词二', '测试台词三'],
          V3(rec.pr.at).addScaledVector(UP, 1.15), performance.now(), 0);
        console.log('[dlgTest] said 3 lines for', cid);
      }, 800);
    }
  }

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
    if (phnRec && !window.__pbrPhone) phnRec.pts.visible = true;   // 仅 PBR 不可用时才回退点云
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
  // ?tune=npc：NPC 点阵质感调参台（点径 / 颗粒噪声 / 漂浮 / 运动散射 / 残影）。
  // schema 在 dev/npc-tune.js，面板本体仍是 dev/tuner.js —— 加一条就是加一行数据。
  if (QS.get('tune') === 'npc') {
    const [{ openTuner }, N] = await Promise.all([
      import('./dev/tuner.js'), import('./dev/npc-tune.js'),
    ]);
    window.__npcTuner = openTuner(CONFIG, N.NPC_SCHEMA, {
      title: 'NPC 点阵 / 残影',
      status: N.makeNpcStatus(layout),
    });
  }
  // ?tune=shift：桌上一组东西 + 眼位的整体平移（滑条实时生效）。
  if (QS.get('tune') === 'shift') {
    const [{ openTuner }, S] = await Promise.all([
      import('./dev/tuner.js'), import('./dev/shift-tune.js'),
    ]);
    window.__shiftTuner = openTuner(CONFIG, S.SHIFT_SCHEMA, {
      title: 'SHIFT 桌子这一组',
      onChange: (path) => {
        // 两组滑条各自只动自己那一半：拖"视角"不会带着碗跑，反之亦然。
        if (!path || path === '*' || path.startsWith('eyeShift')) {
          applyShift(CONFIG.eyeShift.along || 0, CONFIG.eyeShift.across || 0, 'view');
        }
        if (!path || path === '*' || path.startsWith('propShift')) {
          applyShift(CONFIG.propShift.along || 0, CONFIG.propShift.across || 0, 'props');
        }
      },
    });
  }
  // ?pick=1：只开准星拾取（不开面板）。按 P 把准星对着的场景点打出来。
  if (QS.get('pick') === '1') {
    window.addEventListener('keydown', (e) => { if (e.key === 'p' || e.key === 'P') doPick(); });
  }
  // ?tune=seat：孩子那张米色凳子的**摆位调参台**（平面位置 + 朝向）。
  // schema 在 dev/seat-tune.js；改完 [复制 JSON]，里面的 stool.at 抄回 props.json 的 S02_D。
  if (QS.get('tune') === 'seat') {
    // 开台时把镜头对准凳子 —— 默认机位是低头看碗的，凳子正好在画外，
    // 不给一个"起点"的话用户第一眼找不到可以拖的东西。
    if (!QS.has('yaw') && !QS.has('pitch') && look && look.set) aimAtStool();
    const [{ openTuner }, S] = await Promise.all([
      import('./dev/tuner.js'), import('./dev/seat-tune.js'),
    ]);
    window.__seatTuner = openTuner(CONFIG, S.SEAT_SCHEMA, {
      title: 'SEAT 孩子凳子',
      status: S.makeSeatStatus(stoolInfo),
      onChange: () => { applyStool(); },
      // 导出时把"算出来的世界坐标"一起带上 —— 复制出去就能直接贴进 props.json
      decorate: (out) => {
        if (out.stool) out.stool.at = stoolPos().toArray().map((v) => +v.toFixed(4));
        if (_pick) out.pick = _pick;          // 最近一次准星拾取（给"压平这块"用）
      },
      footerButtons: [
        { label: '对准凳子', fn: () => aimAtStool() },
        { label: '拾取准星 P', fn: () => doPick() },
        { label: '回到拼桌原位', fn: () => { CONFIG.stool.u = 0; CONFIG.stool.v = 0; applyStool(); } },
      ],
    });
    window.addEventListener('keydown', (e) => { if (e.key === 'p' || e.key === 'P') doPick(); });
  }
  // ?tune=pink：**任意静物**的摆位调参台（选中哪件 → 位置 u/v 沿桌面两轴 / 绝对朝向 / 显示收起）。
  // 名字保留 pink 是因为它最早是给粉色凳子做的；现在它是"场景里所有静物的位置工具"。
  // schema 在 dev/place-tune.js；改完 [复制 JSON]，把 pink.at 抄回 props.json 里那条的 at。
  if (QS.get('tune') === 'pink' || QS.get('tune') === 'place') {
    if (!QS.has('yaw') && !QS.has('pitch') && look && look.set) aimAtPink();
    const [{ openTuner }, P] = await Promise.all([
      import('./dev/tuner.js'), import('./dev/place-tune.js'),
    ]);
    window.__pinkTuner = openTuner(CONFIG, P.makePlaceSchema(() => _edit.list()), {
      title: 'PLACE 物件摆位',
      status: P.makePlaceStatus(pinkInfo),
      onChange: () => { applyPink(); },
      // 导出时把"算出来的世界坐标"一起带上 —— 复制出去就能直接贴进 props.json
      decorate: (out) => {
        if (out.pink) out.pink.at = pinkPos().toArray().map((v) => +v.toFixed(4));
      },
      footerButtons: [
        { label: '对准选中', fn: () => aimAtPink() },
        { label: '拾取准星 P', fn: () => { if (_edit.pick()) applyPink(); } },
        { label: '归零 u/v', fn: () => { CONFIG.pink.u = 0; CONFIG.pink.v = 0; applyPink(); } },
      ],
    });
    window.addEventListener('keydown', (e) => {
      if (e.key === 'p' || e.key === 'P') { if (_edit.pick()) applyPink(); }
    });
  }
  // ?mhud=child：只挂「他现在到底在演什么」的实时标识，不带动参数的面板。
  // ?tune=child 会自动带上它 —— 调朝向 / 光的时候本来就得同时看见动作状态。
  // 为什么不复用 ?hud=：`?hud=0` 已经用来隐藏画面上那层信息 HUD 了，同名两个含义会打架。
  let childHud = null;
  if (QS.get('mhud') === 'child' || QS.get('tune') === 'child') {
    if (!QS.has('yaw') && !QS.has('pitch') && look && look.set) aimAtChild();
    const M = await import('./dev/motion-hud.js');
    childHud = M.openMotionHud({
      rec: childRec,
      view,
      // 变体中文名由坐姿 motion 定，HUD 不猜；这里只覆盖孩子身上真会演到的那三种
      labels: { idle: '发呆', finger: '吃手指', gaze: '四处张望' },
      avoidRight: QS.get('tune') === 'child' ? 330 : 0,
    });
    window.__childHud = childHud;
  }
  // ?tune=child：幼童 NPC 的调参台（朝向 / 坐姿 / 光影对比 / 影子倍率）。
  // schema 在 dev/child-tune.js；改完 [复制 JSON]，把 yawAbs 与光值抄回 props.json 的 child_01。
  if (QS.get('tune') === 'child') {
    const [{ openTuner }, C] = await Promise.all([
      import('./dev/tuner.js'), import('./dev/child-tune.js'),
    ]);
    window.__childTuner = openTuner(CONFIG, C.CHILD_SCHEMA, {
      title: 'CHILD 幼童',
      status: C.makeChildStatus(childShadeProbe, () => {
        const r = childRec();
        if (!r) return null;
        const e = postureEye({ fwd: 0, drop: 0 });
        return { dist: r.instance.origin.distanceTo(e), seat: childSeatCheck(), elbow: childElbow() };
      }, childHud ? () => childHud.state : null),
      onChange: () => { applyChild(); },
      decorate: (out) => {
        if (out.child) out.child.yawAbs = +CONFIG.child.yaw.toFixed(1);
      },
      footerButtons: [
        { label: '对准孩子', fn: () => aimAtChild() },
        { label: '动作标识 开/关', fn: () => { if (childHud) childHud.toggle(); } },
        { label: 'A/B 关影子', fn: () => { if (proxyShadow) proxyShadow.setEnabled(!proxyShadow.enabled); } },
      ],
    });
    aimAtChild();
  }
  // ?tune=bump：贴图法线微扰（粗糙度）调参台。需要配合 ?table=scan ——
  // 那时会把每一档各烘的 bin 都载进来，下拉切换整套几何（同一批点位，只差法线）。
  // schema 在 dev/bump-tune.js；调完报选中的档位，我重烘 20 B 发布版。
  if (wantBump) {
    const [{ openTuner }, BT] = await Promise.all([
      import('./dev/tuner.js'), import('./dev/bump-tune.js'),
    ]);
    if (!useBumpVariants) {
      console.warn('[bump] 需要 ?table=scan 才会载入多档 bin，当前下拉不会有反应');
    }
    const ids = bumpIds;
    const applyVariant = () => {
      const cur = String((CONFIG.bump && CONFIG.bump.preset) || 'p3');
      BT.BUMP_VARIANTS.forEach((v, i) => {
        const r = layout.getRec(ids[i]);
        if (!r) return;
        const on = (v.id === cur);
        r.pr.visible = on; r.pts.visible = on;
      });
    };
    window.__bumpTuner = openTuner(CONFIG, BT.BUMP_SCHEMA, {
      title: 'BUMP 贴图法线微扰',
      status: BT.makeBumpStatus(layout, ids),
      onChange: applyVariant,
    });
    applyVariant();
  }
  // ?tune=lit：静物受光调参台（整体亮度 / 环境光 / 方向项，全局倍率，实时生效）。
  // schema 在 dev/lit-tune.js；调完 [复制 JSON] 贴回 config.js 的 litProp 段。
  if (QS.get('tune') === 'lit') {
    const [{ openTuner }, LT] = await Promise.all([
      import('./dev/tuner.js'), import('./dev/lit-tune.js'),
    ]);
    window.__litTuner = openTuner(CONFIG, LT.LIT_SCHEMA, {
      title: 'LIT 静物受光',
      status: LT.makeLitStatus(layout),
    });
  }
  // ?tune=refl：地面湿反射调参台（增益 / 上限 / 贴地高度 / 距离 / 湿度）。
  // schema 在 dev/refl-tune.js；改完 [复制 JSON] 贴回 config.js 的 refl 段。
  if (QS.get('tune') === 'refl') {
    const [{ openTuner }, R] = await Promise.all([
      import('./dev/tuner.js'), import('./dev/refl-tune.js'),
    ]);
    window.__reflTuner = openTuner(CONFIG, R.REFL_SCHEMA, {
      title: 'REFL 地面湿反射',
      status: R.makeReflStatus(reflection),
      onChange: () => { if (reflection) reflection.apply(); },
      footerButtons: [
        { label: 'A/B 关掉反射', fn: () => { if (reflection) reflection.setEnabled(!reflection.enabled); } },
      ],
    });
  }
  // ?tune=shadow：代理阴影调参台（强度 / 最小亮度差 / 贴地暗区 / 软边）。
  // schema 在 dev/shadow-tune.js；改完 [复制 JSON] 贴回 config.js 的 shadow 段。
  // 面板上还有两个"看"的按钮：诊断视图（遮挡率画成品红）、A/B 关掉阴影。
  if (QS.get('tune') === 'shadow') {
    const [{ openTuner }, S] = await Promise.all([
      import('./dev/tuner.js'), import('./dev/shadow-tune.js'),
    ]);
    window.__shadowTuner = openTuner(CONFIG, S.SHADOW_SCHEMA, {
      title: 'SHADOW 代理阴影',
      status: S.makeShadowStatus(proxyShadow),
      onChange: () => { if (proxyShadow) proxyShadow.apply(); },
      footerButtons: [
        { label: '诊断视图 开/关', fn: () => { if (proxyShadow) proxyShadow.setDebug(!proxyShadow.cfg.debug); } },
        { label: 'A/B 关掉阴影', fn: () => { if (proxyShadow) proxyShadow.setEnabled(!proxyShadow.enabled); } },
      ],
    });
  }
  // ?tune=veh：校车起点调参台（起点后延 / 横移 / 车速）。
  // 终点 B(5,-7) 焊死，速度默认不变 —— 起点往后拉只会让路径变长、车更早出现。
  // 滑条改的是 CONFIG.vehicle，onChange 里立刻重算路径并喂给车辆（跑着的这一趟也生效）。
  if (QS.get('tune') === 'veh') {
    const [{ openTuner }, V] = await Promise.all([
      import('./dev/tuner.js'), import('./dev/veh-tune.js'),
    ]);
    window.__vehTuner = openTuner(CONFIG, V.VEH_SCHEMA, {
      title: 'VEH 校车起点',
      status: V.makeVehStatus(vehPathFromConfig),
      onChange: () => { if (vehicle) vehicle.setPath(vehPathFromConfig()); },
      footerButtons: [
        { label: '立刻重开一趟', fn: () => { if (vehicle) { vehicle.t0 = null; vehicle.next = 0; } } },
      ],
    });
  }
  // ?tune=dof：景深调参台（焦点策略 / 虚化强度 / bloom）。
  // schema 在 dev/dof-tune.js；改完 [复制 JSON] 贴回 config.js 的 dof 段。
  if (QS.get('tune') === 'dof') {
    const [{ openTuner }, S] = await Promise.all([
      import('./dev/tuner.js'), import('./dev/dof-tune.js'),
    ]);
    window.__dofTuner = openTuner(CONFIG, S.DOF_SCHEMA, {
      title: 'DOF 景深',
      status: S.makeDofStatus(stage.post),
      onChange: () => pushDof(),
      footerButtons: [
        { label: 'A/B 关/开景深', fn: () => { CONFIG.dof.enabled = !CONFIG.dof.enabled; pushDof(); } },
        { label: '切焦点模式', fn: () => {
          const order = ['auto', 'bowl', 'fixed'];
          CONFIG.dof.mode = order[(order.indexOf(CONFIG.dof.mode) + 1) % order.length];
          pushDof();
        } },
        // 锁定效果的现场演示：锁到灶口（6 m 外），桌上一片立刻就虚了
        { label: '试锁灶口', fn: () => { dofFocusOn('demo', CONFIG.refs.steam); } },
        { label: '解除锁定', fn: () => { dofFocusOff(); } },
      ],
    });
  }
  // ?tune=vig：暗角调参台（半径 / 强度 / 中心 / 暖黑）。
  // schema 在 dev/vig-tune.js；改完 [复制 JSON] 贴回 config.js 的 vig 段。
  if (QS.get('tune') === 'vig') {
    const [{ openTuner }, S] = await Promise.all([
      import('./dev/tuner.js'), import('./dev/vig-tune.js'),
    ]);
    window.__vigTuner = openTuner(CONFIG, S.VIG_SCHEMA, {
      title: 'VIG 暗角',
      status: S.makeVigStatus(),
      onChange: () => pushVig(),
      footerButtons: [
        { label: 'A/B 关/开暗角', fn: () => { CONFIG.vig.on = !CONFIG.vig.on; pushVig(); } },
        { label: '回正中', fn: () => { CONFIG.vig.centerX = 0.5; CONFIG.vig.centerY = 0.5; pushVig(); } },
        // 把"压掉多少"本身画出来：白 = 压满，黑 = 不动 —— 一眼看出椭圆贴没贴边
        { label: '形状可视化', fn: () => {
          const on = !stage.post.matComposite.uniforms.uVigDbg.value;
          stage.post.setVigDebug(!!on);
        } },
      ],
    });
  }
  // ?tune=1：镜头调参台（平滑 / 俯仰极限 / 静止晃动全部可调，改完 [复制 JSON] 贴回来即可落盘）。
  // schema 在 dev/look-tune.js，面板本体在 dev/tuner.js —— 两者都是数据驱动，
  // 以后要给别的子系统做调参台，复用 openTuner 即可，不用改这里。
  if (QS.has('tune') && !['npc', 'shadow', 'refl', 'lit', 'bump', 'shift', 'seat', 'pink', 'place', 'child', 'dof', 'vig', 'veh'].includes(QS.get('tune'))) {
    const [{ openTuner }, { LOOK_SCHEMA, makeLookStatus }] = await Promise.all([
      import('./dev/tuner.js'), import('./dev/look-tune.js'),
    ]);
    window.__tuner = openTuner(CONFIG, LOOK_SCHEMA, {
      title: 'LOOK 镜头',
      status: makeLookStatus(look, view, canvas),
      onChange: (path) => {
        // 调参台改的就是 CONFIG，这里只需要把派生状态同步过来
        if (path === '*' || path === 'look.sway.enabled') swayOn = CONFIG.look.sway.enabled !== false;
      },
    });
  }
  // ?mood=1：亮度 / 温暖程度调参台。
  // 关键帧在 CONFIG.mood.keys（第一口前中后 / 第二口 / 第三口 / 蒸汽转场起终），
  // 过渡仍然是 director 的 smoothstep，面板只改锚点。
  if (QS.has('mood')) {
    const [{ openTuner }, M] = await Promise.all([
      import('./dev/tuner.js'), import('./dev/mood-tune.js'),
    ]);
    const live = M.makeLiveState(channels);
    const ref = { current: null };
    window.__moodLive = live;
    ref.current = openTuner(CONFIG, M.makeMoodSchema(live), {
      title: 'MOOD 亮度 / 温暖',
      status: M.makeMoodStatus(channels, live),
      onChange: () => M.applyLive(channels, live),
      footerButtons: M.makePreviewButtons(channels, live, ref),   // 11 个关键帧预览，挂在面板最底部
    });
    window.__moodTuner = ref.current;
    M.applyLive(channels, live);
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
  // 外壳/光球调试入口（只读为主）：interact 在 boot 早段创建，这里拿到同一个实例
  window.__act2 = {
    view, state, stage, channels,          // channels：亮度/暖度/蒸汽等实时通道（调试面板读它）
    get layout() { return layout; },          // 蒙皮 NPC 调试：__act2.layout.items.filter(x=>x.isRig)
    get interact() { return interact; },
    get charge() { return charge; },
    get camera() { return camera; },
    get intro() { return intro; },
    startIntro: () => { if (intro) intro.start(); },
    startEat,
    get look() { return look; },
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
      get lastPick() { return _pick; },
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
      list: () => _edit.list(),
      select: (id) => { const ok = _edit.select(id); applyPink(); return ok && pinkInfo(); },
      pick: () => { const id = _edit.pick(); applyPink(); return id; },
      pos: () => pinkPos().toArray(),
      aim: () => aimAtPink(),
      get rec() { return _edit.rec; },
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
    shift: (along = 0, across = 0, what = 'both') => applyShift(along, across, what),
    // 调试：模拟一次鼠标输入，按 fps 步进到 98% 到位，返回耗时。
    // 不依赖 rAF，headless 也能量化"平滑有多重"（S2 验收用）。
    lookProbe: (dx = 500, fps = 60) => {
      const y0 = look.yaw, p0 = look.pitch, yt0 = look.yawTarget;
      look.look(dx, 0, 1);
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
  emit(EVENTS.READY);
  // 蒙皮调参台：只在 ?rig=debug 时懒加载（正常播放零开销）
  if (QS.get('rig') === 'debug') {
    import('./dev/panel.js')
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
    // 晃动门控：吃面（busy）/ 相机页 / 入场 / 出图（freeze）一律关。
    // ending（凝视推镜）由外层 !state.ending 已经排除。
    // swayOn 可被 ?sway= / ?tune=1 调参台实时改。
    const couldSway = !state.busy
      && !(camera && camera.active)
      && !(intro && intro.active)
      && !FREEZE && swayOn;
    look.update(dt, { sway: couldSway });
    view.eye.copy(postureEye(A)).lerp(postureEye(B), l);
    view.fov = FOV_OVERRIDE || (A.fov + (B.fov - A.fov) * l);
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
  // 主角桌的点径比（?tune=bump 的滑条）：桌面 2mm 点距在近景只有 ~1.6 px，
  // 1.25 倍时点间露缝、背景透上来读成麻点 —— 这是"糙"的主要来源，而且不用重烘。
  // 每帧推一次（userData 会被 stage 读走），只碰 T01 系列，别影响到别的道具。
  {
    const dr = (CONFIG.table && CONFIG.table.dotRatio) || 0;
    if (dr > 0) {
      for (const it of layout.items) {
        const ud = it.pts && it.pts.userData;
        // 只碰"当前在用的那张桌子"（T01_alt / 调参台的各档），不碰被隐藏的 T01 本体
        if (ud && typeof ud.id === 'string'
            && (ud.id === 'T01_alt' || ud.id.startsWith('T01_bump_'))) ud.dotRatio = dr;
      }
    }
  }
  if (paperBurst) paperBurst.update(performance.now(), view);
  if (saucerFx) saucerFx.update(performance.now(), view);
  if (vehicle) vehicle.update(performance.now());
  // PBR 手机：位姿跟随点云手机动画（拿起/翻转/相机页仍走原 CameraMode）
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
    // 任何流程（拿起/相机页/充电）都不得再把点云手机显示出来
    window.__phnRec.pts.visible = false;
  }
  if (dialogueLabel) dialogueLabel.update(performance.now(), view);

  // 入场状态机：黑场 / 模糊 / 色散（真实后处理，不是 CSS 蒙版）
  const introOn = !!(intro && intro.active);
  if (intro) {
    const fx = intro.update(performance.now(), view);
    stage.post.setEntry(fx.black, fx.blur, fx.chrom, fx.rot, fx.vig);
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
    for (const nf of NPC_FOLLOW) nf.item.anchor.copy(npcAnchor(nf.rec, nf.dy, _npcAnchor));
    interact.update(view, { w: innerWidth, h: innerHeight });
    const f = (state.busy || state.ending) ? null : interact.focus;
    if (!HIDE_PROMPT) {
      // U23：label 为空（NPC）时不显示提示框；NPC 靠 outline 微亮作为"可点"的暗示
      const show = !!(f && f.label);
      promptEl.classList.toggle('on', show);
      promptEl.textContent = show ? f.label : '';
    }
    state.focus = f ? f.id : null;
    stage.outlineItems = (f || interact.highlights.size) ? interact.outlineItems() : [];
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

