// 手机 3D 设备层（第一幕 · 跨幕基准）—— 由一个独立的 WebGLRenderer 只画 K100 机身。
//
// 职责
//   1. 独立 canvas(#phone) + 独立 renderer（不能并进 #view：主画面要过桶形/颗粒/DOF，
//      机身倒角和边框会被降采样糊掉；且手机是"实物"，必须走自己的 ACES/DPR/抗锯齿）；
//   2. 加载 assets/k100.glb（模型单位 mm → 场景单位 m，scale 0.001），套 TUNE_WHITE 分层 PBR；
//   3. 姿态**只**由 control 快照驱动（FLAT ↔ USE 连续插值 + 楼梯右偏 22°），本模块不保存
//      "玩家想不想看手机"这类状态；没有 Q/E、没有 legacy 双模型；
//   4. 走廊环境图（PMREM）：机身/玻璃的反射里能看到与场景一致的窗洞/灯带；
//   5. 演出接口：shake(intensity,dur) 撞人/摔倒抖动、setScreenFade(v) 屏幕黑场唯一写入口、
//      setSelfEmission(v) 机身变剪影；
//   6. 低电量屏幕变暗曲线（作为 DOM filter 交给 screen.js 应用，不改场景曝光）。
//
// 接口（契约 ACT1-REWRITE-CONTRACTS.md §15.4）
//   new PhoneDevice({ camera, input })
//   device.ready / device.error / device.screenArea / device.triangles / device.loadMs
//   device.update(dt, { player, control, clock, env? })   // 唯一姿态写入口；只读入参
//   device.render() / device.resize() / device.shake(i,d) / device.setScreenFade(v)
//   device.setSelfEmission(v) / device.snapshot()
//   device.focusDistance  // 给 DOF 的对焦距离（米）
//   device.screenRect     // 屏幕 DOM 在页面里的 CSS 像素矩形（由 screen.js 每帧原地写入）
//   device.view           // 给 screen.js 的只读视图状态（opacity/clarity/cursor/...）
//   device.tintLight(envState)  // 可选：App 也可用 ctx.env 传
//
// control 快照字段（只读；缺省/NaN 全部有兜底）
//   phoneIn        0..1   平地 -12°→-38° / 楼梯 -48°→-78° 的连续值（FLAT↔USE）
//   stairsMix      0..1   楼梯混合（楼梯右偏 = 22° * stairsMix）
//   stairsSideAngle rad   可选；由 control 直接给"已混合"的右偏角（弧度）。缺省 = 22°*stairsMix
//   phoneOpacity   0..1   手机整体不透明度（抬头看路 → 0）
//   clarity        0..1   手机清晰度（1=对焦手机；screen.js 据此做 CSS blur）
//   sink           0..1   脱扣瞬间的轻微下沉脉冲
//   cursorMode     'hidden'|'screen'|'global'
//   cursor         {x,y}  CSS px（虚拟光标）
//   cursorAlpha    0..1
//   edgeHint       0..1   光标顶到屏幕上沿的提示强度
//   embedded       bool   是否在 iframe 外壳里（决定屏内环是否自绘）
//
// 不变量
//   · 姿态单写者：pivot.position/rotation 只在本文件 update() 里写；
//   · 每帧必须收敛的量（shake 计时、brightness、view 默认值）都在 early-return 之前推进；
//   · 所有进 update 的数值先做 Number.isFinite 兜底，NaN 归零（公式里不出现 NaN）；
//   · 热路径零分配：update/render 不 new 对象、不建数组（Three 的 set/copy 全部复用临时量）。
//
// 调试开关
//   ?dpr=1        强制 DPR（弱机/无头截图）
//   ?shadow=1     打开机身后的伪接触阴影（默认关：会在手机周围形成黑晕）
//   ?env=0        关闭走廊环境图（对照用）
//   window.__PHONE = device（调试出口，和 __TEST/__QQ 同一套约定）

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import glbBase64 from '../../assets/k100.glb';
import { screenBrightnessAt } from './screen.js';
import { PhoneGrip } from './grip.js';

const DEG = Math.PI / 180;

// ---------------------------------------------------------------------------
// 姿态表（视空间；rig 每帧复制相机世界变换，所以这里的位置就是"相对眼睛"的位置）
//   FLAT = 抬眼看路时：放平在手里、离眼睛更远更小、位置下移（只露下半）
//   USE  = 低头看手机：居中、放大（约屏高 86%）、几乎不晃
//   数值来自旧实现实测（用户认可"占据视野"），跨幕基准不改。
// ---------------------------------------------------------------------------
// round5：放下 = **向下滑**（不是躺平）——机身下半滑出屏幕下边缘，上半（状态栏+顶部群聊/通知位）常显；
// pos 下移 + 旋转更"立"（屏幕仍可读）；投影实测：屏幕顶 580px、可见高 ~140px（上半 51% 可见）。
const FLAT = {
  pos: new THREE.Vector3(0.04, -0.22, -0.42),
  rot: new THREE.Euler(-0.70, -0.12, 0.04, 'YXZ'),
};
const USE = {
  pos: new THREE.Vector3(-0.0012, -0.0038, -0.17),
  rot: new THREE.Euler(-0.04, -0.09, 0.02, 'YXZ'),
};
// 过渡中段上抬补偿：避免旋转过程中机身底边短暂出画（旧实现实拍验证）
const MID_LIFT = 0.012;

// 楼梯姿态（round2 修正 bug3：手机应"朝向画面中心"，不是向外侧偏斜）
//   control 侧契约不变：stairsSideAngle = +22° * stairsMix（"向右偏"的**大小**，符号不动）。
//   device 负责把它映射成正确的视觉方向：
//     · yaw 向内（朝画面中心/眼睛）→ 屏幕法线朝内，而不是继续朝右偏；
//     · roll 轻微向内（顶边朝中心倾）；
//     · 横向位移向右收小（0.012m，比上一版 0.018 更靠中心），回平地 0.5s 内回正。
//   远处看是"右手持机、手腕向内"的自然姿态；nz≈0.96 保证 QQ 文字可读（不拧成怪角度）。
export const STAIRS_SIDE_ANGLE = 22 * DEG; // control 的满量程（rad）：只作比例参考，不改语义
const STAIRS_YAW_IN = 10 * DEG;            // 满 stairsMix 时 yaw **向内**角度（朝画面中心）
const STAIRS_ROLL_IN = 3 * DEG;            // 满 stairsMix 时 roll 向内角度（顶边向中心轻倾）
const STAIRS_SHIFT_X = 0.012;              // m（视空间）：向右偏移，但比旧版更靠中心

// 姿态/晃动平滑速率（1/s）
// round3：用户反馈"重量感抖动过狠且过生硬 / 手机运动必须约束在合理范围内" →
// 幅度整体降 35–50%、曲线柔化（没有台阶脉冲），并配合下面的姿态硬包络。
const POSE_RATE = 14;
const SPRING_RATE = 28;   // round5：11→28，FLAT↔USE 快速到位（不做速度限制、不过冲）
const BOB_FREQ = 3.8;       // 走路 bob 基频（rad/s，×2 后约 1.2Hz）：慢 → 有重量
const BOB_Y_AMP = 0.0028;   // round5 再降：0.0045 → 0.0028（"颤抖着飘"主要来自这里）
const BOB_X_AMP = 0.0016;   // round5：0.0028 → 0.0016
const STEP_DIP = 0.0009;    // round5：0.0016 → 0.0009
const SWAY_MAX = 0.02;      // round5：0.032 → 0.02
const SWAY_GAIN = 0.010;    // round5：0.016 → 0.010

// 相机→手机 rig（round5 重写）：**刚性跟随 + 仅高频防抖**，不再有速度/角度限幅/慢弹簧滞后。
//   · 低频/中频（走路、转身、上下楼、身体物理）完全同步 → "手里的一件重物"；
//   · 只把相机运动里 >~4Hz 的高频分量分离出来并压掉 90%（防抖，不拖慢整体动作）；
//   · 大跳变（setPose/seek/trip）直接对齐，无缓动。
const RIG_HP_TAU = 0.05;      // 高频分离低通时间常数（s）：分界 ≈3Hz（一阶高通相位一致）
const RIG_HP_SUPPRESS = 0.9;  // 高频分量抑制比例（0=不防抖，1=完全去掉高频）
const RIG_HP_ORDER = 1;      // 一阶高通：1.2Hz 走路/转身几乎不衰减（振幅 ≈100%），20Hz 抖动压到 ~19%
const RIG_SNAP_ROT_DEG = 60;  // 大跳变直接 snap
const RIG_SNAP_POS_M = 0.3;

// 姿态硬包络（_updatePose 末尾）：手机最终姿态必须落在"合理运动范围"内。
// 用 FLAT/USE 两个端点 + 余量构成**绝对包络**（不是相对每帧目标的 ±3cm——那会和抬/放过渡的
// 正常滞后冲突，导致每帧都 clamp）；shake/stepDip/sway/bob 全部受此约束。
// NaN 兜底回目标姿态；越界 clamp 并累计 boundsViolations（snapshot/QA 可见）。
const POSE_ENV = Object.freeze({
  xMin: Math.min(FLAT.pos.x, USE.pos.x) - 0.03,
  xMax: Math.max(FLAT.pos.x, USE.pos.x) + 0.03,
  yMin: Math.min(FLAT.pos.y, USE.pos.y) - 0.03,
  yMax: Math.max(FLAT.pos.y, USE.pos.y) + 0.03,
  zMin: Math.max(Math.min(FLAT.pos.z, USE.pos.z) - 0.02, -0.44),
  zMax: Math.min(Math.max(FLAT.pos.z, USE.pos.z) + 0.02, -0.14),
  rxMin: Math.min(FLAT.rot.x, USE.rot.x) - 0.25,
  rxMax: Math.max(FLAT.rot.x, USE.rot.x) + 0.25,
  ryMin: Math.min(FLAT.rot.y, USE.rot.y) - 0.25 - STAIRS_YAW_IN,
  ryMax: Math.max(FLAT.rot.y, USE.rot.y) + 0.25 + STAIRS_YAW_IN,
  rzMin: Math.min(FLAT.rot.z, USE.rot.z) - 0.25 - STAIRS_ROLL_IN,
  rzMax: Math.max(FLAT.rot.z, USE.rot.z) + 0.25 + STAIRS_ROLL_IN,
});

// 撞墙/落地推挤（shake）：单次推挤 + 过阻尼回位（不是正弦来回弹）
const SHAKE_W0 = 13;        // 弹簧角频率（rad/s，dur=0.45 时约 0.35s 收敛）
const SHAKE_ZETA = 0.92;    // 阻尼比：接近临界，最多一次极小过冲（无"回弹感"）
const SHAKE_VY = 0.085;     // amp=1 的垂直初速度（m/s）：0.14 → 0.085（-39%）
const SHAKE_VX = 0.030;     // amp=1 的水平初速度（m/s）：0.05 → 0.03
const SHAKE_VR = 0.20;      // amp=1 的旋转初速度（rad/s）：0.35 → 0.20（-43%）
const SHAKE_POS_SCALE = 1;  // 位移直接使用弹簧偏移（m）
const SHAKE_ROT_SCALE = 1;  // 旋转直接使用弹簧偏移（rad）
// 推挤偏移硬上限（round3：2.2cm/5.5° → 1.2cm/3°）
const SHAKE_POS_MAX = 0.012;
const SHAKE_ROT_MAX = 3 * DEG;

// 低电量屏幕变暗曲线在 screen.js（纯函数 screenBrightnessAt，可在 node 里单测）；
// device 只负责从 clock.battery 算出来并推给 screen.js 应用。

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (t) => t * t * (3 - 2 * t);
const lerp = (a, b, t) => a + (b - a) * t;
const finite = (v, d = 0) => (Number.isFinite(v) ? v : d);

// ===========================================================================
// 纯函数（device 内部使用；导出供 test/unit/phone-rig.mjs 用 esbuild 打包后单测）
// ===========================================================================

/** 抬起抑制：lagScale = (1-u)^1.5。u=phoneIn（0 看路 / 1 看手机）。
 *  u→1（看手机）时为 0 → rig 完全贴合相机、手机绝对稳定（无惯性摆动）。 */
/** @deprecated round5：rig 已无惯性滞后（刚性跟随），保留导出仅为兼容旧调用；恒返回 0。 */
export function rigLagScale() { return 0; }

/** 四元数夹角（rad） */
function quatAngle(a, b) {
  const d = Math.abs(a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w);
  return 2 * Math.acos(clamp(d, 0, 1));
}

/**
 * 低通系数（EMA）：把相机运动分解为"低/中频"与"高频残差"的分离器。
 * rig 只用它做高频防抖，不做跟随滞后 —— 低频段 alpha→1（完全同步）。
 */
export function hpLowPassAlpha(dt, tau = RIG_HP_TAU) {
  const d = Math.max(0, finite(dt, 0));
  const t = finite(tau, RIG_HP_TAU);
  if (!(t > 0)) return 1;
  return 1 - Math.exp(-d / t);
}

const _hpPos = { x: 0, y: 0, z: 0 };
const _qInv = new THREE.Quaternion();
const _qHp = new THREE.Quaternion();
const _qSuppressed = new THREE.Quaternion();

/**
 * rig = 相机刚性跟随，只压掉高频分量（一阶高通，不拖慢低/中频动作）。
 *   lp = LP(相机)；hp = 相机 - lp
 *   位置：rig = 相机 - suppress·hp
 *   旋转：q_hp = 相机·lp⁻¹；rig = lp · q_hp^(1-suppress)
 * 实测：1.2Hz 走路振幅 ≈100%（相位滞后 <20°），20Hz 颤抖剩 ~19%（防抖）。
 * @returns {{residualPosM:number,residualDeg:number,hpAlpha:number}}
 */
export function suppressCameraHighFreq(
  rigPos, rigQuat, camPos, camQuat,
  lp1Pos, lp1Quat, lp2Pos, lp2Quat, dt, out = {},
) {
  const al = hpLowPassAlpha(dt);
  lp1Pos.lerp(camPos, al);
  lp1Quat.slerp(camQuat, al);
  // lp2 保留（二阶接口兼容；本实现只用一阶）
  lp2Pos.lerp(lp1Pos, al);
  lp2Quat.slerp(lp1Quat, al);
  _hpPos.x = camPos.x - lp1Pos.x;
  _hpPos.y = camPos.y - lp1Pos.y;
  _hpPos.z = camPos.z - lp1Pos.z;
  rigPos.set(
    camPos.x - _hpPos.x * RIG_HP_SUPPRESS,
    camPos.y - _hpPos.y * RIG_HP_SUPPRESS,
    camPos.z - _hpPos.z * RIG_HP_SUPPRESS,
  );
  _qInv.copy(lp1Quat).invert();
  _qHp.copy(camQuat).multiply(_qInv);
  _qSuppressed.identity().slerp(_qHp, 1 - RIG_HP_SUPPRESS);
  rigQuat.copy(lp1Quat).multiply(_qSuppressed);
  const dot = Math.abs(rigQuat.x * camQuat.x + rigQuat.y * camQuat.y + rigQuat.z * camQuat.z + rigQuat.w * camQuat.w);
  out.residualDeg = 2 * Math.acos(clamp(dot, 0, 1)) * 180 / Math.PI;
  out.residualPosM = Math.hypot(_hpPos.x, _hpPos.y, _hpPos.z) * RIG_HP_SUPPRESS;
  out.hpAlpha = al;
  return out;
}

/**
 * 姿态硬包络（round3 新增）：把 pivot 局部姿态夹在"合理运动范围"内，NaN/Infinity 兜底。
 * 包络 = FLAT/USE 端点 + 余量 的绝对范围（见 POSE_ENV）；不是相对每帧目标的窄框，
 * 否则抬/放过渡的正常平滑滞后会被逐帧 clamp（会把过渡动画做坏）。
 * pos/rot 会被原地修正；targetPos/targetRot 只在 NaN 兜底与统计时使用。
 * @returns {{violations:number, posDistM:number, rotMaxRad:number, nan:boolean}}
 */
export function clampPoseBounds(pos, rot, targetPos, targetRot, out = {}) {
  let violations = 0;
  const bad = !Number.isFinite(pos.x) || !Number.isFinite(pos.y) || !Number.isFinite(pos.z)
    || !Number.isFinite(rot.x) || !Number.isFinite(rot.y) || !Number.isFinite(rot.z);
  if (bad) {
    pos.x = finite(targetPos.x, 0); pos.y = finite(targetPos.y, 0); pos.z = finite(targetPos.z, 0);
    rot.x = finite(targetRot.x, 0); rot.y = finite(targetRot.y, 0); rot.z = finite(targetRot.z, 0);
    out.violations = 1;
    out.posDistM = 0;
    out.rotMaxRad = 0;
    out.nan = true;
    return out;
  }
  const bx = (v, lo, hi) => {
    if (v < lo) { violations++; return lo; }
    if (v > hi) { violations++; return hi; }
    return v;
  };
  pos.x = bx(pos.x, POSE_ENV.xMin, POSE_ENV.xMax);
  pos.y = bx(pos.y, POSE_ENV.yMin, POSE_ENV.yMax);
  pos.z = bx(pos.z, POSE_ENV.zMin, POSE_ENV.zMax);
  rot.x = bx(rot.x, POSE_ENV.rxMin, POSE_ENV.rxMax);
  rot.y = bx(rot.y, POSE_ENV.ryMin, POSE_ENV.ryMax);
  rot.z = bx(rot.z, POSE_ENV.rzMin, POSE_ENV.rzMax);
  out.violations = violations;
  out.posDistM = Math.hypot(
    pos.x - finite(targetPos.x, pos.x),
    pos.y - finite(targetPos.y, pos.y),
    pos.z - finite(targetPos.z, pos.z),
  );
  out.rotMaxRad = Math.max(
    Math.abs(rot.x - finite(targetRot.x, rot.x)),
    Math.abs(rot.y - finite(targetRot.y, rot.y)),
    Math.abs(rot.z - finite(targetRot.z, rot.z)),
  );
  out.nan = false;
  return out;
}

// 热路径复用的目标姿态/限幅临时对象（避免每帧 new）
const AREA_RATIO_MAX = 1.14; // Legacy diagnostic threshold.

/** 供测试/调试：当前 rig 限幅参数（改数值前先看这里） */
export const RIG_LIMITS = Object.freeze({
  RIGID: true,              // round5：rig 刚性跟随（无速度/角度限幅、无滞后弹簧）
  HP_TAU: RIG_HP_TAU,
  HP_ORDER: RIG_HP_ORDER,
  HP_SUPPRESS: RIG_HP_SUPPRESS,
  SNAP_ROT_DEG: RIG_SNAP_ROT_DEG,
  SNAP_POS_M: RIG_SNAP_POS_M,
  POSE_ENV,
  AREA_RATIO_MAX,
  SHAKE_POS_MAX,
  SHAKE_ROT_MAX,
});

/** phoneGrade → #phone canvas 的 CSS filter（与主画面一致的最终色彩；纯函数，node 可单测） */
/**
 * phoneGrade（render-visual 冻结接口）→ #phone canvas 的 CSS filter，与主画面最终色彩一致。
 * 字段：exposureMul（曝光乘子，暗场景 >1）、satMul（饱和 0..1）、darkK（压黑 0..1，1=正常 0=融入黑场）。
 * 数学：brightness = exposureMul·darkK（darkK 最后乘 → 近黑阶段手机不亮边）；saturate = satMul。
 * 屏幕 DOM 不在 filter 内 → 看手机时屏仍可读。
 */
export function phoneGradeCss(grade) {
  const g = grade || {};
  const exposureMul = clamp(finite(g.exposureMul !== undefined ? g.exposureMul : g.exposure, 1), 0, 4);
  const satMul = clamp(finite(g.satMul !== undefined ? g.satMul : g.saturate, 1), 0, 2);
  const darkK = clamp(finite(g.darkK !== undefined ? g.darkK : (1 - finite(g.darkness, 0)), 1), 0, 1);
  const bright = clamp(exposureMul * darkK, 0, 4);
  return 'brightness(' + bright.toFixed(3) + ') saturate(' + satMul.toFixed(3) + ')';
}

/** 姿态表（测试/QA 读；FLAT 是 round5 的"下滑常显"姿态） */
export const PHONE_POSES = Object.freeze({
  FLAT: Object.freeze({ x: FLAT.pos.x, y: FLAT.pos.y, z: FLAT.pos.z, rx: FLAT.rot.x, ry: FLAT.rot.y, rz: FLAT.rot.z }),
  USE: Object.freeze({ x: USE.pos.x, y: USE.pos.y, z: USE.pos.z, rx: USE.rot.x, ry: USE.rot.y, rz: USE.rot.z }),
});

export class PhoneDevice {
  constructor({ camera, input, env = null } = {}) {
    this.camera = camera || null;
    this.input = input || null;
    // 场景光照状态的来源（可选）：env 实例/纯对象，或 () => state 的取数函数。
    // 优先级：update ctx.env > 构造时注入的 env。都缺省时手机用初始"黄昏"环境，不跟随昼夜。
    this._env = env || null;
    this.ready = false;
    this.error = null;
    this.triangles = 0;
    this.loadMs = 0;
    this.phone = null;          // GLB 根
    this.screenArea = null;     // GLB 定位点（屏幕四角锚点）
    this.loaded = false;        // 与 ready 同义，兼容旧调用点

    // 只读入参快照（每帧原地覆盖，不持有调用方对象之外的引用）
    this.player = null;
    this.control = null;
    this.clock = null;

    // ---- 给 screen.js 的只读视图状态（每帧原地更新）----
    this.view = {
      phoneIn: 0,
      stairsMix: 0,
      phoneOpacity: 0,
      clarity: 0,
      cursorMode: 'hidden',
      cursor: { x: 0, y: 0 },
      cursorAlpha: 0,
      edgeHint: 0,
      embedded: false,
    };
    this.screenRect = { x: 0, y: 0, w: 0, h: 0 };
    this.brightness = 1;         // 低电量亮度（0..1）
    this.screenFade = 0;         // 0 正常 → 1 全黑（唯一屏幕遮盖状态）
    this.selfEmission = 1;       // 1 正常 → 0 剪影
    this.screen = null;          // screen.js 注册进来（可选）

    // 姿态状态（唯一写者 = 本文件）
    this._pos = FLAT.pos.clone();
    this._rot = FLAT.rot.clone();
    this._poseInit = false;
    this._grip = new PhoneGrip();
    this._gripPresented = false;
    this._gripImpulse = { x: 0, y: 0, roll: 0 };
    this._focusPoint = new THREE.Vector3();
    this._focusDistance = null;
    this._fallAim = new THREE.Quaternion();
    this._fallEuler = new THREE.Euler(0, 0, 0, 'YXZ');
    this._fallOffset = new THREE.Vector3();
    this._sway = 0;
    this._lastYaw = 0;
    this._phase = 0;
    this._stepPhase = 0;
    this._t = 0;                 // 本机累计时间（抖动/呼吸用；不用累加 dt 做剧情）
    this._dt = 0;                // 最近一帧 dt（render() 里给 rig 惯性用）
    this._hardHidden = false;    // trip 硬切：立即停渲染 + 屏幕层全隐（无淡出无残留）

    // 相机 → 手机惯性（优化 9：质量感）：rig 位置/朝向用软弹簧跟随相机
    this._rigInit = false;
    this._rigPos = new THREE.Vector3();
    this._rigQuat = new THREE.Quaternion();
    this._camPos = new THREE.Vector3();
    this._camQuat = new THREE.Quaternion();
    this._scaleTmp = new THREE.Vector3();
    this._rigLagPosM = 0;        // 当前位置滞后（m，自检）
    this._rigLagDeg = 0;         // 当前朝向滞后（度，自检）
    this._prevCamQuat = null;    // 上一帧相机朝向（算相机角速度用）
    this._camRateDeg = 0;        // 相机角速度（deg/s；>~2 说明相机还在动，惯性滞后是设计行为）
    this._rigSettled = true;     // 惯性收敛判定：滞后<0.8° 且 相机基本静止
    this._rigLagScale = 1;       // @deprecated round5：无惯性滞后；snapshot 兼容字段恒 1
    this._rigSnapped = false;    // 本帧是否因大跳变直接 snap
    // round3 姿态硬包络违规计数（调试/QA）：累计 + 本帧
    this._boundsViolations = 0;
    this._lastBoundsViolations = 0;
    this._poseU = 0;
    // 撞墙/落地推挤（shake）：单次推挤 + 过阻尼回位；state 是弹簧偏移/速度
    this._shX = 0; this._shVX = 0;
    this._shY = 0; this._shVY = 0;
    this._shR = 0; this._shVR = 0;
    this._shAmp = 0;             // 当前推挤强度（0..2.5，单调衰减，给 snapshot/判定）
    this._shT = 0;
    this._shDur = 0;
    this._shakeOut = 0;          // 0..~2 当前震动幅度（snapshot/自检；峰值≈amp）

    // 临时量（热路径复用，避免每帧 new）
    this._tmpV = new THREE.Vector3();
    this._envElev = -999;
    this._envRev = 0;

    this.canvas = typeof document !== 'undefined' ? document.getElementById('phone') : null;
    if (!this.canvas) {
      this.error = '#phone canvas missing';
      throw new Error('[phone] #phone canvas missing');
    }
    // 防御：同一 canvas 只允许一个 WebGL renderer 上下文（重复 boot/HMR 会让两层抢同一 canvas）
    if (this.canvas.__dshPhoneDevice) {
      console.warn('[phone] duplicate PhoneDevice on #phone canvas（旧实例未 dispose？）');
    }
    this.canvas.__dshPhoneDevice = this;

    const q = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();
    // ?dpr=1 可强制降分辨率（弱机兜底 + 无头自检用）
    this._baseDprCap = q.get('dpr') ? Math.max(0.5, Number(q.get('dpr'))) : 2;
    this._dprCap = this._baseDprCap;
    this._qualityTier = 2;
    this._tripHold = false;
    this._shadowWanted = q.get('shadow') === '1';
    this._envEnabled = q.get('env') !== '0';
    // ?render=0：只跑姿态/曲线不画（取证时隔离手机层 / 弱机兜底）
    this._renderEnabled = q.get('render') !== '0';
    // 是否在外壳 iframe 里（常量；screen.js 用来决定"屏内环 vs 外壳环"）
    this._embedded = (() => {
      try { return !!(typeof window !== 'undefined' && window.parent && window.parent !== window); } catch (e) { return false; }
    })();

    // 独立渲染器：alpha 透明（手机下面是主画面）、ACES、SRGB
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      alpha: true,
      antialias: true,
      premultipliedAlpha: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(this._dpr());
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = this._baseExposure = 1.05;
    this.renderer.setClearColor(0x000000, 0);

    // 诊断钩子：ANGLE/D3D11 后端下 shader 链接失败时 WebGL 只给空 log，
    // 真机复现时能直接定位是哪个 program（SwiftShader 下不触发）。
    this.renderer.debug.onShaderError = (gl, program, glVS, glFS) => {
      try {
        const head = (src) => (gl.getShaderSource(src) || '')
          .split('\n').filter((l) => l.trim() && !l.trim().startsWith('//')).slice(0, 8).join(' | ');
        const sig = (src) => (src.match(/#define [A-Z0-9_]+/g) || []).slice(0, 14).join(',');
        console.error('[phone][shaderError]', {
          progLog: gl.getProgramInfoLog(program) || '(empty)',
          vsLog: gl.getShaderInfoLog(glVS) || '(empty)',
          fsLog: gl.getShaderInfoLog(glFS) || '(empty)',
          vsDefines: sig(gl.getShaderSource(glVS) || ''),
          fsDefines: sig(gl.getShaderSource(glFS) || ''),
          vsHead: head(glVS),
          fsHead: head(glFS),
        });
      } catch (e) { /* 诊断本身不能影响渲染 */ }
    };

    this.scene = new THREE.Scene();
    // 走廊环境图（PMREM）；elevation 变化 >2° 时重烘（限流见 tintLight）
    if (this._envEnabled) this._rebuildEnv({ elevation: 9, sunColor: new THREE.Color(1.0, 0.92, 0.8) });
    this.scene.environmentIntensity = 0.85;

    // 绝不能 camera.add(pivot)：相机不在这个 scene 的图里，three 不会遍历到它的子节点。
    // 正确做法：rig 每帧复制相机的世界变换，pivot（手机姿态）挂在 rig 下。
    this.rig = new THREE.Group();
    this.scene.add(this.rig);
    this.pivot = new THREE.Group();
    this.pivot.position.copy(FLAT.pos);
    this.pivot.rotation.copy(FLAT.rot);
    this.rig.add(this.pivot);

    // 白机身的打光：半球光给中性偏冷的地面色（不能用暖棕，否则白墙前会染脏黄）
    const hemi = new THREE.HemisphereLight(0xf4f6fa, 0x9a958c, 1.15);
    this.pivot.add(hemi);
    const key = new THREE.DirectionalLight(0xfff2e2, 2.1);
    key.position.set(0.45, 0.85, 0.75);
    this.pivot.add(key);
    const rim = new THREE.DirectionalLight(0xc8d8ff, 0.9);
    rim.position.set(-0.7, -0.2, -0.6);
    this.pivot.add(rim);
    this._hemi = hemi;
    this._key = key;
    this._rim = rim;

    // 伪接触阴影（默认关：会在手机周围形成黑晕，观感不好）；?shadow=1 打开
    this._shadow = this._makeShadow();
    this._shadow.visible = this._shadowWanted;
    this.pivot.add(this._shadow);

    this.resize();
    this._load();
  }

  _dpr() {
    const d = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
    return Math.min(d, this._dprCap);
  }

  // -------------------------------------------------------------------------
  // 加载 / 材质
  // -------------------------------------------------------------------------

  _load() {
    const t0 = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    let bytes;
    try {
      const bin = atob(glbBase64);
      bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    } catch (e) {
      this.error = 'base64 decode failed: ' + e.message;
      console.error('[phone]', this.error);
      return;
    }

    const loader = new GLTFLoader();
    loader.parse(
      bytes.buffer,
      '',
      (gltf) => {
        const phone = gltf.scene;
        phone.scale.setScalar(0.001); // mm -> m
        this.pivot.add(phone);
        this.phone = phone;
        // GLB 里屏幕四角的定位空节点（前表面 z=+4.325mm）→ screen.js 的单应锚点
        this.screenArea = phone.getObjectByName('screen_area') || null;

        let tris = 0;
        phone.traverse((o) => {
          if (!o.isMesh || !o.geometry) return;
          const g = o.geometry;
          tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
        });
        this.triangles = Math.round(tris);
        this._applyMaterials(phone);
        this.ready = true;
        this.loaded = true;
        this.loadMs = Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0);
        console.log(`[phone] loaded in ${this.loadMs}ms, ${this.triangles} tris, screen_area=${!!this.screenArea}`);
        if (!this.screenArea) console.warn('[phone] screen_area anchor missing → DOM 屏无法贴合');
      },
      (err) => {
        this.error = String(err && err.message ? err.message : err);
        console.error('[phone] parse failed', err);
      }
    );
  }

  /**
   * 分层 PBR（GLB 无 UV、7 个材质未写 metallicFactor 按 glTF 缺省=1.0 全金属，
   * 所以每个材质都必须显式给 metalness）。
   *
   * ★ TUNE_WHITE 是**跨幕基准**（docs/手机跨幕一致性.md §一）：
   *   背板 #E6E4DE / 中框 #C8C6C1 / 倒角 #E2E0DB / 侧边 #E0DDD7，
   *   二/三幕按这几个 albedo 与 PBR 数值对齐。任何改动都必须先通知 Lead 转告 act2/act3。
   */
  _applyMaterials(root) {
    // 非白色部件（黑玻璃/镜头/接口/印刷/天线/密封）保持原样，只收紧标量
    const TUNE_BASE = {
      'MAT-Black cover glass': { metalness: 0.0, roughness: 0.035, env: 1.35, clearcoat: 1.0, clearcoatRoughness: 0.03 },
      'MAT-Optical blue': { metalness: 0.9, roughness: 0.08, env: 1.8 },
      'MAT-USB brushed steel': { metalness: 1.0, roughness: 0.34, env: 1.2 },
      'MAT-USB contacts': { metalness: 1.0, roughness: 0.22, env: 1.3 },
      'MAT-Black seals': { metalness: 0.0, roughness: 0.85, env: 0.5 },
      'MAT-Flash diffuser': { metalness: 0.0, roughness: 0.45, env: 1.0 },
    };
    // 白色方案（跨幕基准，不得改数值）
    const TUNE_WHITE = {
      'MAT-Green satin back': {
        color: '#e6e4de', metalness: 0.0, roughness: 0.40, env: 1.0,
        clearcoat: 0.5, clearcoatRoughness: 0.36, ior: 1.5,
      },
      'MAT-Green anodized frame': {
        color: '#c8c6c1', metalness: 1.0, roughness: 0.32, env: 1.25, clearcoat: 0.0,
      },
      'MAT-Polished green rim': {
        color: '#e2e0db', metalness: 1.0, roughness: 0.14, env: 1.45,
      },
      'MAT-Camera green': {
        color: '#e0ddd7', metalness: 0.0, roughness: 0.38, env: 1.0,
        clearcoat: 0.35, clearcoatRoughness: 0.4,
      },
      'MAT-Printed silver': { color: '#8e8c88', metalness: 0.35, roughness: 0.45, env: 1.0 },
      'MAT-Antenna dark green polymer': { color: '#2c2b29', metalness: 0.0, roughness: 0.75, env: 0.6 },
    };
    root.traverse((o) => {
      if (!o.isMesh) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (!m) continue;
        const t = TUNE_WHITE[m.name] || TUNE_BASE[m.name];
        if (!t) continue;
        if (t.color) m.color.set(t.color); // sRGB 十六进制 → three 自行转线性
        if (t.metalness !== undefined) m.metalness = t.metalness;
        if (t.roughness !== undefined) m.roughness = t.roughness;
        if (t.clearcoat !== undefined && 'clearcoat' in m) m.clearcoat = t.clearcoat;
        if (t.clearcoatRoughness !== undefined && 'clearcoatRoughness' in m) m.clearcoatRoughness = t.clearcoatRoughness;
        if (t.ior !== undefined && 'ior' in m) m.ior = t.ior;
        if (t.env !== undefined) m.envMapIntensity = t.env;
        m.needsUpdate = true;
      }
    });
  }

  // -------------------------------------------------------------------------
  // 走廊环境图（等距柱状 → PMREM）
  // -------------------------------------------------------------------------

  /**
   * 造一张等距柱状环境图：顶灯 / 窗墙 / 地面三段。
   * ★ 分辨率是硬约束：屏幕水平约占 50° 视场，512 宽只分到 71px（必然糊），2048 宽 ≈1:1。
   * ★ 结构必须铺满 360°：玻璃反射方向 ≈ -视线方向，会随玩家朝向旋转。
   */
  _makeEquirect(state) {
    const W = 2048;
    const H = 1024;
    const c = this._envCanvas || (this._envCanvas = document.createElement('canvas'));
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    const g = c.getContext('2d');

    const grd = g.createLinearGradient(0, 0, 0, H);
    grd.addColorStop(0.0, '#f2ece1'); // 吸顶灯附近的暖白
    grd.addColorStop(0.22, '#dad7d1');
    grd.addColorStop(0.34, '#c3beb5');
    grd.addColorStop(0.46, '#b6b0a7');
    grd.addColorStop(0.5, '#f3f7fd'); // 地平线：窗外冷白，最亮的一条
    grd.addColorStop(0.56, '#c4bdb1');
    grd.addColorStop(0.76, '#a79f94');
    grd.addColorStop(1.0, '#7c766e'); // 地面（浅色水磨石；太暗反射会脏）
    g.fillStyle = grd;
    g.fillRect(0, 0, W, H);

    const N = 24; // 一整圈 24 个开间
    const winTop = H * 0.20;
    const winH = H * 0.30;
    for (let i = 0; i < N; i++) {
      const u = (i / N) * W;
      const w = W / N;
      const wg = g.createLinearGradient(0, winTop, 0, winTop + winH);
      wg.addColorStop(0, 'rgba(255,255,255,0.98)');
      wg.addColorStop(0.52, 'rgba(230,240,255,0.95)');
      wg.addColorStop(1, 'rgba(166,182,202,0.9)');
      g.fillStyle = wg;
      g.fillRect(u + w * 0.11, winTop, w * 0.78, winH);
      g.fillStyle = 'rgba(54,51,47,0.92)';
      g.fillRect(u + w * 0.11 + w * 0.78 - W * 0.0012, winTop, W * 0.0024, winH);
      g.fillRect(u + w * 0.11, winTop, w * 0.78, H * 0.0045);
      g.fillRect(u + w * 0.11, winTop + winH - H * 0.0045, w * 0.78, H * 0.0045);
      g.fillStyle = 'rgba(94,88,81,0.9)';
      g.fillRect(u - w * 0.045, H * 0.16, w * 0.09, H * 0.38);
    }
    g.fillStyle = 'rgba(118,110,100,0.8)';
    g.fillRect(0, H * 0.505, W, H * 0.012);

    // 天顶灯带
    for (let i = 0; i < N; i++) {
      const u = (i / N) * W + (W / N) * 0.5;
      const lx = u - W * 0.012;
      const lw = W * 0.024;
      const ly = H * 0.09;
      const lh = H * 0.03;
      const lg = g.createLinearGradient(0, ly, 0, ly + lh);
      lg.addColorStop(0, 'rgba(255,250,238,1)');
      lg.addColorStop(0.7, 'rgba(255,246,228,0.95)');
      lg.addColorStop(1, 'rgba(255,240,215,0.5)');
      g.fillStyle = lg;
      g.fillRect(lx, ly, lw, lh);
      const halo = g.createRadialGradient(lx + lw / 2, ly + lh / 2, 1, lx + lw / 2, ly + lh / 2, W * 0.03);
      halo.addColorStop(0, 'rgba(255,246,228,0.45)');
      halo.addColorStop(1, 'rgba(255,246,228,0)');
      g.fillStyle = halo;
      g.fillRect(lx - W * 0.03, ly - H * 0.05, lw + W * 0.06, lh + H * 0.12);
    }

    // 太阳 / 月亮（按方位角和高度角打高光斑）
    const elev = state?.elevation ?? 9;
    const az = ((168 % 360) / 360) * W;
    const sy = ((90 - elev) / 180) * H;
    const sc = state?.sunColor;
    const sr = Math.round(clamp(sc ? sc.r : 1, 0, 1) * 255);
    const sg = Math.round(clamp(sc ? sc.g : 0.95, 0, 1) * 255);
    const sb = Math.round(clamp(sc ? sc.b : 0.85, 0, 1) * 255);
    const sunRad = g.createRadialGradient(az, sy, 1, az, sy, W * 0.05);
    sunRad.addColorStop(0, `rgba(${sr},${sg},${sb},1)`);
    sunRad.addColorStop(0.35, `rgba(${sr},${sg},${sb},0.35)`);
    sunRad.addColorStop(1, `rgba(${sr},${sg},${sb},0)`);
    g.fillStyle = sunRad;
    g.fillRect(0, 0, W, H);

    const tex = this._envInput || (this._envInput = new THREE.CanvasTexture(c));
    tex.needsUpdate = true;
    tex.mapping = THREE.EquirectangularReflectionMapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  _rebuildEnv(state) {
    try {
      const tex = this._makeEquirect(state);
      const pmrem = this._pmrem || (this._pmrem = new THREE.PMREMGenerator(this.renderer));
      const rt = pmrem.fromEquirectangular(tex,this._envRT || null);
      this._envRT = rt;
      this.scene.environment = rt.texture;
      // 给玻璃反射层（GlassGlare）的失效标记：env 换了，预渲染的反射图必须重烘
      this._envRev++;

    } catch (e) {
      console.error('[phone] env build failed', e);
    }
  }

  /** 跟着场景的太阳走，避免手机像贴上去的。App 可在 update 的 ctx.env 里传，也可直接调 */
  tintLight(state) {
    if (!state) return;
    const e = finite(state.elevation, 30);
    const k = clamp((e + 6) / 42, 0.12, 1);
    if (this._key && state.sunColor) this._key.color.copy(state.sunColor);
    if (this._key) this._key.intensity = 0.55 + 0.6 * k;
    if (this._hemi) this._hemi.intensity = 0.5 + 0.55 * k;
    if (this._rim) this._rim.intensity = 0.22 + 0.4 * k;
    this.scene.environmentIntensity = 0.5 + 0.4 * k;
    if (this._shadow) this._shadow.material.opacity = 1.15 - 0.5 * k;
    // 太阳角度变了才重烘环境图（>2° 且间隔≥200ms，避免仰角连续变化时的卡顿尖峰）
    if (this._envEnabled && Math.abs(e - this._envElev) > 2) {
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (now - (this._envAt || -1e9) > 200) {
        this._envAt = now;
        this._envElev = e;
        this._rebuildEnv(state);
      }
    }
  }

  _makeShadow() {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d');
    const grd = g.createRadialGradient(128, 128, 8, 128, 128, 126);
    grd.addColorStop(0.0, 'rgba(0,0,0,0.85)');
    grd.addColorStop(0.42, 'rgba(0,0,0,0.5)');
    grd.addColorStop(0.75, 'rgba(0,0,0,0.16)');
    grd.addColorStop(1.0, 'rgba(0,0,0,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 256, 256);
    const tex = new THREE.CanvasTexture(c);
    const mat = new THREE.MeshBasicMaterial({
      map: tex, transparent: true, depthWrite: false, toneMapped: false, opacity: 0.9,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.215, 0.315), mat);
    mesh.position.set(0, 0, -0.024);
    mesh.renderOrder = -1;
    return mesh;
  }

  // -------------------------------------------------------------------------
  // 演出接口
  // -------------------------------------------------------------------------

  /**
   * 撞墙 / 撞边 / 落地 / 撞人 的手机推挤（优化 9"质量感"，app/actors 统一调这个）。
   * 语义：**单次推挤** —— 给手机一个初速度冲量，然后用过阻尼弹簧回位（位移先出去再平滑回来），
   * 不是正弦来回弹；可连续调用叠加（amp 上限 2，位置/角度各自限幅，不会飞出去）。
   * @param {number} amp 强度：1 ≈ 一次撞人/撞墙；0.3~0.5 ≈ 脚步/轻碰
   * @param {number} dur 回位时长（秒，默认 0.45；越小越"硬/脆"，越大越"重/钝"）
   */
  shake(amp = 1, dur = 0.45) {
    const a = clamp(finite(amp, 1), 0, 2);
    const d = clamp(finite(dur, 0.45), 0.05, 1.2);
    const s = Math.min(1.2, a);
    this._shVY += SHAKE_VY * s;
    this._shVX += SHAKE_VX * s * (this._t % 2 < 1 ? 1 : -1); // 左右交替（确定性，不随机）
    this._shVR += SHAKE_VR * s;
    this._shAmp = clamp(this._shAmp + a, 0, 2.5);
    this._shDur = Math.max(this._shDur, d);
    this._shT = 0;
    this._shakeOut = Math.max(this._shakeOut, a);
    return this;
  }

  /** 兼容别名：语义同 shake（推挤），供"冲击"语义调用点使用 */
  impulse(amp = 1, dur = 0.45) { return this.shake(amp, dur); }

  /** 屏幕黑场唯一写入口：0 正常 → 1 全黑（trip/outro 驱动）。同步给 screen.js 的遮盖层。 */
  /** app 接线：post 实例（提供 phoneGrade()）；未接线时 update 也会尝试 ctx.post / __TEST.post */
  attachPost(post) { this.post = post || null; return this; }

  /**
   * round5：应用剧情后处理（post.phoneGrade()：曝光/饱和/暗度）到手机独立渲染。
   * - renderer.toneMappingExposure（机身亮度）
   * - 场景灯光基础强度（近黑阶段轮廓融入环境，不再"明显亮边"）
   * - 材质 envMapIntensity
   * - #phone canvas 的 CSS filter（brightness/saturate）交给 screen.js 与主画面合成
   * 屏幕 DOM 不受此 grade 影响 → 看手机时屏仍可读。
   */
  setPhoneGrade(grade) {
    if (!grade || typeof grade !== 'object') return this;
    const g = this._grade || (this._grade = { exposureMul: 1, satMul: 1, darkK: 1, nearBlack: 0 });
    // render-visual 冻结接口：exposureMul / satMul / darkK（兼容旧字段名）
    g.exposureMul = clamp(finite(grade.exposureMul !== undefined ? grade.exposureMul : grade.exposure, 1), 0, 4);
    g.satMul = clamp(finite(grade.satMul !== undefined ? grade.satMul : grade.saturate, 1), 0, 2);
    g.darkK = clamp(finite(grade.darkK !== undefined ? grade.darkK : (1 - finite(grade.darkness, 0)), 1), 0, 1);
    g.nearBlack = clamp(finite(grade.nearBlack, 0), 0, 1);
    g.drained = !!grade.drained;
    g.progress = clamp(finite(grade.progress, 0), 0, 1);
    const vis = clamp(g.exposureMul * g.darkK, 0.02, 4); // darkK 最后乘：近黑融入环境
    if (this.renderer) {
      if (!Number.isFinite(this._baseExposure)) this._baseExposure = this.renderer.toneMappingExposure || 1;
      this.renderer.toneMappingExposure = (this._baseExposure || 1) * vis;
    }
    if (!this._lightBases && this.scene) {
      this._lightBases = [];
      this.scene.traverse((o) => {
        if (o.isLight && Number.isFinite(o.intensity)) this._lightBases.push({ light: o, base: o.intensity });
      });
    }
    if (this._lightBases) {
      const k = clamp(0.15 + 0.85 * vis, 0.02, 3);
      for (const it of this._lightBases) it.light.intensity = it.base * k;
    }
    if (this.phone) {
      this.phone.traverse((o) => {
        const m = o.material;
        if (!m) return;
        if (m.envMapIntensity !== undefined) {
          if (!Number.isFinite(m.userData.__baseEnv)) m.userData.__baseEnv = m.envMapIntensity;
          m.envMapIntensity = Math.max(0, m.userData.__baseEnv * vis);
        }
      });
    }
    this._gradeCss = phoneGradeCss(g);
    this._gradeVis = vis;
    if (this.view) {
      this.view.gradeCss = this._gradeCss;
      this.view.screenSaturation = g.satMul;
    }
    return this;
  }

  setScreenFade(v) {
    const f = clamp(finite(v, 0), 0, 1);
    this.screenFade = f;
    if (this.screen && typeof this.screen.setOverlayOpacity === 'function') {
      this.screen.setOverlayOpacity(1 - f);
    }
    return this;
  }

  /** 机身自发光：1 正常 → 0 只剩剪影（黑场前的"世界熄灯了"）。 */
  setSelfEmission(v) {
    const e = clamp(finite(v, 1), 0, 1);
    this.selfEmission = e;
    this.renderer.toneMappingExposure = this._baseExposure * (1 - 0.85 * (1 - e));
    return this;
  }

  /**
   * 终局硬切隐形（优化 8，trip 冲击帧调用）：**立即**停手机渲染并隐藏屏幕层。
   * on=true：render() 短路、#phone canvas 隐藏；screen.setHardHidden(true) → .screen-overlay/
   *           .so-ui/.so-glass/.so-dust/#act1-ring 全隐，screen.update 整体短路（不再写 matrix/opacity，
   *           所以硬切后不会冒出一帧手机）。同时不依赖任何淡出状态。
   * on=false：下一帧恢复（_rigInit 复位，避免用坠落期间的旧惯性位置突然甩入）。
   */
  setHardHidden(on) {
    const v = !!on;
    if (v === this._hardHidden) return this;
    this._hardHidden = v;
    if (this.canvas) {
      this.canvas.style.visibility = v ? 'hidden' : '';
    }
    if (this.screen && typeof this.screen.setHardHidden === 'function') {
      try { this.screen.setHardHidden(v); } catch (e) { /* 视觉层失败不阻断硬切 */ }
    }
    if (!v) this._rigInit = false; // 恢复时直接对齐相机，不继承坠落期的滞后
    return this;
  }

  /** screen.js 注册自己（setScreenFade ↗ setOverlayOpacity 的联动入口） */
  attachScreen(view) {
    this.screen = view || null;
    if (view && typeof view.setOverlayOpacity === 'function') view.setOverlayOpacity(1 - this.screenFade);
    if (view && typeof view.setHardHidden === 'function') view.setHardHidden(this._hardHidden);
    return this;
  }

  /**
   * control 的唯一写入口（契约 §5 `control.applySnapshot(phone)`）：
   * 接收预分配的 pose 快照**引用**（只读、不拷贝、不持有第二份状态）。
   * 传了它之后 update 优先读 pose（字段：phoneIn/stairsMix/stairsSideAngle/phoneOpacity/
   * clarityPhone/cursor/cursorMode/cursorAlpha/edgeHint）；未接线时退回读 ctx.control。
   */
  setControlPose(pose) {
    if (pose && typeof pose === 'object') this._controlPose = pose;
    return this;
  }

  /**
   * Capture the last displayed pose before the fall camera takes control.
   */
  setTripHold(on, fallStart = null) {
    if (on && !this._tripHold && this.pivot && this.ready) {
      this.pivot.updateWorldMatrix(true, false);
      this._release = {
        origin: this.pivot.getWorldPosition(new THREE.Vector3()),
        orientation: this.pivot.getWorldQuaternion(new THREE.Quaternion()),
        velocity: new THREE.Vector3(),
        axis: new THREE.Vector3(-.92,.28,.21).normalize(),
        time: 0,
      };
      if (this._gripPresented) {
        this._release.velocity.addScaledVector(this._grip.velocity.clone().clampLength(0, 1.2), 0.65);
      }
      if (Number.isFinite(fallStart)) {
        const aim = this._fallAim.setFromEuler(this._fallEuler.set(this.camera.rotation.x, this.camera.rotation.y, 0));
        this._release.startOffset = this._release.origin.clone().sub(this.camera.position).applyQuaternion(aim.invert());
        this._release.fallStart = fallStart;
      }
    }
    if (!on) {
      this._release = null;
      if (this.rig) this.rig.visible = true;
    }
    this._tripHold = !!on;
    return this;
  }

  setReleaseTime(seconds) {
    if (this._release) this._release.time = Math.max(0, seconds);
  }

  setQualityTier(tier) {
    const t = Math.max(0, Math.min(2, Number(tier) || 0)) | 0;
    this._qualityTier = t;
    const factor = t === 0 ? 0.75 : t === 1 ? 1 : 1.25;
    this._dprCap = Math.max(0.5, Math.min(2, (this._baseDprCap || 2) * factor));
    this.resize();
    return this;
  }

  /** 兼容别名（不同版本 quality.js 的两种叫法） */
  setQuality(tier) { return this.setQualityTier(tier); }

  /** 手机到相机的距离（米），给 DOF 对焦用 */
  get focusDistance() {
    return this._focusDistance ?? Math.max(0.05, -this._pos.z);
  }

  // -------------------------------------------------------------------------
  // 每帧
  // -------------------------------------------------------------------------

  /**
   * @param {number} dt
   * @param {{player?:object, control?:object, clock?:object, env?:object}} ctx
   *   control 只读快照（字段见文件头）；player 只用来取速度/朝向做晃动，绝不改它。
   */
  update(dt, ctx) {
    const d = clamp(finite(dt, 0), 0, 0.1);
    this._t += d;
    this._dt = d;
    const c = this._controlPose || (ctx && ctx.control) || this.control || EMPTY_CONTROL;
    const player = (ctx && ctx.player) || this.player || null;
    const clock = (ctx && ctx.clock) || this.clock || null;
    this.player = player;
    // raw control 只用于 screen → control.setRect(rect) 的回写（phone-control 的接口）
    this.control = (ctx && ctx.control) || this.control || null;
    this.clock = clock;

    // ① 每帧必须收敛的量（在任何 early-return 之前）：推挤弹簧 / 亮度曲线 / 视图默认值
    this._integrateShake(d);

    // 场景光照：让手机反射/受光跟着昼夜走（"手机像是贴在画面上"的根因）
    // round5：phoneGrade（render-visual 提供的剧情后处理曲线）→ 手机独立渲染
const post = (ctx && ctx.post) || this.post
    || (typeof window !== 'undefined' && window.__TEST && window.__TEST.post) || null;
if (post && typeof post.phoneGrade === 'function') {
  try {
    const g = post.phoneGrade();
    if (g) this.setPhoneGrade(g);
  } catch (e) { /* grade 失败不影响主流程 */ }
}
const envState = (ctx && ctx.env)
      || (typeof this._env === 'function' ? this._env() : this._env);
    if (envState) this.tintLight(envState.state || envState);

    // 低电量亮度：clock.battery 的纯函数（clock 可能是 ShowClock 或 {battery,t}）
    const battery = clock ? finite(clock.battery, 21) : 21;
    const showT = clock ? finite(clock.t !== undefined ? clock.t : clock.elapsed, 0) : 0;
    const bright = screenBrightnessAt(battery, showT);
    if (Math.abs(bright - this.brightness) > 1e-4) {
      this.brightness = bright;
      if (this.screen && typeof this.screen.setScreenBrightness === 'function') {
        this.screen.setScreenBrightness(bright);
      }
    }

    // ② 视图状态（screen.js 读）：全部带兜底，NaN 归零
    const v = this.view;
    v.phoneIn = clamp(finite(c.phoneIn, 0), 0, 1);
    v.stairsMix = clamp(finite(c.stairsMix, 0), 0, 1);
    // round5：放下手机不再半透明（用户要求 phoneOpacity 恒 1）——放下也常显，只有 trip/outro 的黑场遮盖。
v.phoneOpacity = 1;
    v.clarity = clamp(finite(c.clarity !== undefined ? c.clarity : c.clarityPhone, v.phoneIn), 0, 1);
    const cm = c.cursorMode;
    v.cursorMode = (cm === 'screen' || cm === 'global' || cm === 'hidden') ? cm : 'hidden';
    // 光标坐标原地拷贝（不持有调用方对象的引用）
    if (c.cursor && Number.isFinite(c.cursor.x) && Number.isFinite(c.cursor.y)) {
      v.cursor.x = c.cursor.x;
      v.cursor.y = c.cursor.y;
    }
    v.cursorAlpha = clamp(finite(c.cursorAlpha, 0), 0, 1);
    v.edgeHint = clamp(finite(c.edgeHint, 0), 0, 1);
    // embedded 在页面生命周期内是常量：构造时算一次，别在每帧路径里建闭包
    v.embedded = (typeof c.embedded === 'boolean') ? c.embedded : this._embedded;

    // 硬切隐形（trip 冲击帧后）：不碰 pivot/renderer，下一帧起也不再有手机画面
    // ?render=0 / 未加载：姿态数值仍收敛，但不碰 pivot/renderer
    if (!this.ready || this._renderEnabled === false || this._hardHidden) return;

    // ③ 姿态（唯一写入口）：FLAT ↔ USE 连续插值 + 楼梯"朝画面中心"偏转
    if (!this._release) {
      if (player?.bodyMotion) this._updateGrip(d, player.bodyMotion);
      else this._updatePose(d, player, c);
    }

    // ④ 屏幕几何给 control 的光标 clamp（screen.js 每帧把矩形原地写进 screenRect）
  }

  _updateGrip(dt, body) {
    const impulse = this._gripImpulse;
    impulse.x = this._shX * SHAKE_POS_SCALE;
    impulse.y = this._shY * SHAKE_POS_SCALE;
    impulse.roll = this._shR * SHAKE_ROT_SCALE;
    const grip = this._grip.update(body, this.view.phoneIn, this.view.stairsMix, dt, impulse);
    this.rig.position.copy(body.origin);
    this.rig.quaternion.copy(grip.bodyRotation);
    this.pivot.position.copy(grip.position);
    this.pivot.quaternion.copy(grip.rotation);
    this._pos.copy(grip.position);
    this._rot.setFromQuaternion(grip.rotation, 'YXZ');
    this._poseU = this.view.phoneIn;
    this._gripPresented = true;
    if (this.screenArea) {
      this.screenArea.getWorldPosition(this._focusPoint);
      this._focusDistance = Math.max(0.05, this._focusPoint.distanceTo(this.camera.position));
    }
  }

  _updatePose(dt, player, c) {
    const u = smooth(clamp(this.view.phoneIn, 0, 1));
    const sm = this.view.stairsMix;
    // control 契约不变：stairsSideAngle = +22°*stairsMix，是「向右偏」的**大小**（符号不动）。
    // device 在这里把它映射成正确的视觉方向（bug3 修正）：yaw/roll **朝画面中心**、位移略收。
    const rawSide = (Number.isFinite(c.stairsSideAngle) && c.stairsSideAngle !== 0)
      ? clamp(c.stairsSideAngle, -STAIRS_SIDE_ANGLE, STAIRS_SIDE_ANGLE)
      : STAIRS_SIDE_ANGLE * sm;
    const sideSign = rawSide < 0 ? -1 : 1; // 当前 control 恒 +22°*sm（右偏=+1）
    const sideMix = STAIRS_SIDE_ANGLE > 1e-6 ? clamp(Math.abs(rawSide) / STAIRS_SIDE_ANGLE, 0, 1) : 0;
    this._sideAngle = rawSide;  // 保留 control 原始语义（snapshot/兼容用）
    this._sideMix = sideMix;
    const sink = clamp(finite(c.sink, 0), 0, 1);

    // 目标姿态
    const tx = lerp(FLAT.pos.x, USE.pos.x, u) + STAIRS_SHIFT_X * sideMix;
    const ty = lerp(FLAT.pos.y, USE.pos.y, u)
      + MID_LIFT * Math.sin(Math.PI * u)   // 过渡中段上抬，避免机身底边短暂出画
      - 0.0008 * sink;                      // 脱扣瞬间的轻微下沉（像"手让开了"）
    const tz = lerp(FLAT.pos.z, USE.pos.z, u);
    let rx = lerp(FLAT.rot.x, USE.rot.x, u);
    // ★ yaw 向内（朝画面中心/眼睛）：屏幕法线从"向外侧偏"改为"朝内偏"
    const ry = lerp(FLAT.rot.y, USE.rot.y, u) - sideSign * STAIRS_YAW_IN * sideMix;
    // ★ roll 向内轻倾（顶边朝中心）：让"歪"读作偏向中心而不是外翻
    const rz = lerp(FLAT.rot.z, USE.rot.z, u) - sideSign * STAIRS_ROLL_IN * sideMix;
    this._stairsVisual = {
      yawInDeg: +(sideSign * STAIRS_YAW_IN * sideMix * 180 / Math.PI).toFixed(2),
      rollInDeg: +(sideSign * STAIRS_ROLL_IN * sideMix * 180 / Math.PI).toFixed(2),
      shiftX: +(STAIRS_SHIFT_X * sideMix).toFixed(4),
    };

    // 走路 bob / 落脚：更慢更重（优化 9"质量感"）；玩手机时收敛，trip 期间零晃动
    // round3：幅度降 35–50%，落脚脉冲从 POW10 台阶改成平滑钟形（不生硬）
    const calm = this._tripHold ? 0 : (1 - 0.92 * u);
    const speed = player ? Math.hypot(finite(player.vel?.x, 0), finite(player.vel?.z, 0)) : 0;
    const sp = clamp(speed / 4.35, 0, 1);
    this._phase += dt * (BOB_FREQ + speed * 1.7);
    const bobY = Math.sin(this._phase * 2) * BOB_Y_AMP * sp * calm;
    const bobX = Math.cos(this._phase) * BOB_X_AMP * sp * calm;
    // 落脚脉冲：每步一次单向下沉（"落"的重量）。foot∈[0,1]，用 smoothstep 钟形（无台阶）
    this._stepPhase += dt * (BOB_FREQ + speed * 1.7) * 2;
    const foot = Math.max(0, Math.sin(this._stepPhase));
    const footK = clamp((foot - 0.45) / 0.55, 0, 1);
    const stepPulse = footK * footK * (3 - 2 * footK); // smooth bell 0→1→0
    const stepDip = -STEP_DIP * stepPulse * sp * calm;
    this._bobY = bobY; this._bobX = bobX; this._stepDip = stepDip;
    this._poseU = u;

    // 转身侧倾（yaw 角速度 → roll）；dt=0 时不做除法
    let dYaw = 0;
    if (player && Number.isFinite(player.yaw)) {
      let dy = player.yaw - this._lastYaw;
      while (dy > Math.PI) dy -= Math.PI * 2;
      while (dy < -Math.PI) dy += Math.PI * 2;
      dYaw = dt > 1e-6 ? dy / dt : 0;
      this._lastYaw = player.yaw;
    }
    const swayTarget = clamp(-dYaw * SWAY_GAIN, -SWAY_MAX, SWAY_MAX) * calm;
    this._sway += (swayTarget - this._sway) * (1 - Math.exp(-POSE_RATE * dt));

    // 视线带动（玩手机时收敛掉，否则低头会一直把手机往下推）
    const lookX = (player ? finite(player.pitch, 0) * 0.16 : 0) * (1 - u);
    const lookY = (player ? finite(player.pitch, 0) * 0.012 : 0) * (1 - u);

    // 撞墙/撞边/落地推挤（优化 9）：单次推挤的弹簧偏移直接加到姿态上（无正弦回弹）
    const shX = this._shX * SHAKE_POS_SCALE;
    const shY = this._shY * SHAKE_POS_SCALE;
    const shR = this._shR * SHAKE_ROT_SCALE;

    const k = 1 - Math.exp(-(this._poseInit ? SPRING_RATE : 9999) * dt);
    rx += lookX + shR;
    this._pos.x += (tx + bobX + this._sway * 0.35 + shX - this._pos.x) * k;
    this._pos.y += (ty + bobY + stepDip - lookY + shY - this._pos.y) * k;
    this._pos.z += (tz - this._pos.z) * k;
    this._rot.x += (rx - this._rot.x) * k;
    this._rot.y += (ry - this._rot.y) * k;
    this._rot.z += (rz + this._sway + shR * 0.6 - this._rot.z) * k;
    if (!this._poseInit) this._poseInit = true;

    this.pivot.position.copy(this._pos);
    this.pivot.rotation.set(this._rot.x, this._rot.y, this._rot.z, 'YXZ');
  }

  /**
   * 推挤弹簧积分（每帧收敛，任何 early-return 之前调用）。
   * 单次推挤 = 初速度冲量 + 过阻尼弹簧回位：位移先出去再平滑回来，只有极小过冲（无"来回弹"）。
   */
  _integrateShake(dt) {
    if (dt <= 0) return;
    const dur = clamp(this._shDur || 0.45, 0.05, 1.2);
    const w0 = clamp(13 * (0.45 / dur), 8, 22);
    const zeta = SHAKE_ZETA;
    const kSpring = w0 * w0;
    const cDamp = 2 * zeta * w0;
    // 子步积分（大 dt 也稳定）；dt≤0.1，3 子步足够
    const sub = 3;
    const h = dt / sub;
    for (let i = 0; i < sub; i++) {
      // x
      this._shVX += (-kSpring * this._shX - cDamp * this._shVX) * h;
      this._shX += this._shVX * h;
      // y
      this._shVY += (-kSpring * this._shY - cDamp * this._shVY) * h;
      this._shY += this._shVY * h;
      // r（俯仰/侧滚共用）
      this._shVR += (-kSpring * this._shR - cDamp * this._shVR) * h;
      this._shR += this._shVR * h;
    }
    // 限幅：撞墙/落地最多把手机推出 ~1.2cm / 3°（round3：2.2cm/5.5° → 1.2cm/3°，更柔）
    this._shX = clamp(this._shX, -SHAKE_POS_MAX, SHAKE_POS_MAX);
    this._shY = clamp(this._shY, -SHAKE_POS_MAX, SHAKE_POS_MAX);
    this._shR = clamp(this._shR, -SHAKE_ROT_MAX, SHAKE_ROT_MAX);
    // 幅度（自检/衰减判定）：用位移+旋转归一化，峰值≈amp
    const ampNow = Math.max(
      Math.abs(this._shY) / 0.006,
      Math.abs(this._shX) / 0.004,
      Math.abs(this._shR) / 0.015,
    );
    this._shakeOut = ampNow;
    // 弹簧能量耗尽后彻底归零（保证"单次"而不是永久微抖）
    if (ampNow < 0.004) {
      this._shX = 0; this._shY = 0; this._shR = 0;
      this._shVX = 0; this._shVY = 0; this._shVR = 0;
      this._shakeOut = 0;
      this._shDur = 0;
      this._shAmp = 0;
    } else {
      // 幅度单调衰减（给外部/测试一个单调量；真实姿态看 _shX/_shY/_shR）
      this._shAmp = Math.max(this._shAmp * Math.exp(-dt * 2.2), 0);
    }
    this._shT += dt;
  }

  // -------------------------------------------------------------------------
  // 渲染 / 尺寸
  // -------------------------------------------------------------------------

  resize() {
    const w = (typeof window !== 'undefined' && window.innerWidth) || 1280;
    const h = (typeof window !== 'undefined' && window.innerHeight) || 720;
    this.renderer.setPixelRatio(this._dpr());
    this.renderer.setSize(w, h, false);
  }

  /** 每帧在场景渲染之后调用 */
  render() {
    if (!this.ready || this._renderEnabled === false || this._hardHidden) return;
    this._syncRig();
    // 完全看路（phoneOpacity≈0）时手机不可见：跳过独立渲染省一次 draw
    if (this.view.phoneOpacity < 0.01) {
      return;
    }
    this.renderer.render(this.scene, this.camera);
  }

  /**
   * 握持由肩腕姿态驱动，脱手后由世界空间弹道驱动。
   */
  _syncRig() {
    const released = this._release;
    if (released) {
      const t = released.time;
      let roll = 3.6 * t;
      if (released.startOffset) {
        const fall = Math.max(0, t - released.fallStart);
        const drift = fall * fall / (1 + 0.75 * fall);
        const align = 1 - (1 + 6.5 * t) * Math.exp(-6.5 * t);
        const basis = this._fallAim.setFromEuler(this._fallEuler.set(this.camera.rotation.x, this.camera.rotation.y, 0));
        const start = released.startOffset;
        this._fallOffset.set(start.x + 0.044 * drift, start.y * (1 - 0.66 * align) - 0.024 * drift, start.z - 0.255 * drift);
        this.rig.position.copy(this.camera.position).add(this._fallOffset.applyQuaternion(basis));
        this.rig.position.addScaledVector(released.velocity, 0.3 * t * Math.exp(-4.5 * t));
        this.rig.position.y -= 0.038 * drift;
        roll = 0.40 * fall + 0.24 * fall * fall + 0.11 * t;
      } else {
        this.rig.position.copy(released.origin).addScaledVector(released.velocity, t);
        this.rig.position.y -= 4.905 * t * t;
      }
      this.rig.quaternion.copy(released.orientation);
      this.pivot.position.set(0,0,0);
      this.pivot.quaternion.setFromAxisAngle(released.axis, roll);
      const eye = this.camera.position, end = this.rig.position;
      this.rig.visible = !!released.startOffset || !this.player?.world?.segmentBlocked?.(eye.x,eye.y,eye.z,end.x,end.y,end.z);
      return;
    }
    if (this._gripPresented) return;
    this.camera.updateMatrixWorld();
    this.camera.matrixWorld.decompose(this._rigPos, this._rigQuat, this._scaleTmp);
    this.rig.position.copy(this._rigPos);
    this.rig.quaternion.copy(this._rigQuat);
    this._rigInit = true;
  }

  // 自检（测试/验收用；不在热路径）
  // -------------------------------------------------------------------------

  /** 手机在画面里的 CSS 像素包围盒 */
  screenBounds() {
    if (!this.phone || !this.camera) return null;
    this.camera.updateMatrixWorld();
    const W = (typeof window !== 'undefined' && window.innerWidth) || 1280;
    const H = (typeof window !== 'undefined' && window.innerHeight) || 720;
    const v = this._tmpV;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    this.phone.updateWorldMatrix(true, true);
    this.phone.traverse((o) => {
      if (!o.isMesh || o === this._shadow || !o.visible) return;
      const g = o.geometry;
      if (!g) return;
      if (!g.boundingBox) g.computeBoundingBox();
      const b = g.boundingBox;
      for (let i = 0; i < 8; i++) {
        v.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z);
        v.applyMatrix4(o.matrixWorld).project(this.camera);
        const sx = (v.x * 0.5 + 0.5) * W, sy = (-v.y * 0.5 + 0.5) * H;
        x0 = Math.min(x0, sx); x1 = Math.max(x1, sx);
        y0 = Math.min(y0, sy); y1 = Math.max(y1, sy);
      }
    });
    if (!Number.isFinite(x0)) return null;
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0, bottom: y1, heightPct: ((y1 - y0) / H) * 100 };
  }

  /** 手机当前占画面高度的比例（0..1），用于自检尺寸 */
  screenCoverage() {
    const b = this.screenBounds();
    return b ? b.heightPct / 100 : 0;
  }

  /** App.dispose 用：释放 env RT / 渲染器上下文 / canvas 标记（可重复调用） */
  dispose() {
    this._envInput?.dispose();
    this._pmrem?.dispose();
    try { if (this._envRT) this._envRT.dispose(); } catch (e) { /* 忽略 */ }
    this._envRT = null;
    try { if (this._shadow && this._shadow.material) { this._shadow.material.map?.dispose(); this._shadow.material.dispose(); this._shadow.geometry.dispose(); } } catch (e) { /* 忽略 */ }
    try { if (this.renderer) this.renderer.dispose(); } catch (e) { /* 忽略 */ }
    if (this.canvas) { try { delete this.canvas.__dshPhoneDevice; } catch (e) { this.canvas.__dshPhoneDevice = null; } }
    this.ready = false;
    this.screen = null;
    return this;
  }

  /**
   * 测试/QA：屏幕四角在 viewport 的投影 + 法线/中心/倾斜等可观测几何（非热路径，允许分配）。
   * 供 e2e 断言"楼梯上手机朝向画面中心"：normal.x<0 表示屏幕法线朝内（朝画面中心）。
   * @returns {null|{corners:Array,center:object,centerDx:number,centerDy:number,
   *   normal:object,normalHorizontalDeg:number,topSlopePx:number,leftRightRatio:number,areaPx2:number}}
   */
  screenQuad() {
    if (!this.screenArea || !this.camera || !this.ready) return null;
    const cam = this.camera;
    cam.updateMatrixWorld();
    const V3 = cam.position.constructor;
    const anchor = this.screenArea;
    anchor.updateWorldMatrix(true, false);
    this.pivot.updateWorldMatrix(true, false);
    const w = (typeof window !== 'undefined' && window.innerWidth) || 1280;
    const h = (typeof window !== 'undefined' && window.innerHeight) || 720;
    // ★ 单位：screen_area 的 matrixWorld 已包含 GLB 的 0.001 缩放（GLB 里是 mm），
    //   所以四角直接用 mm 值（与 screen.js 的 SCREEN_W/H 同口径），不要再乘 0.001。
    const hw = 72.73 / 2;
    const hh = 157.49 / 2;
    const local = [[-hw, hh, 0], [hw, hh, 0], [hw, -hh, 0], [-hw, -hh, 0]]; // TL TR BR BL
    const corners = local.map(([x, y, z]) => {
      const v = new V3(x, y, z).applyMatrix4(anchor.matrixWorld);
      v.applyMatrix4(cam.matrixWorldInverse);
      v.applyMatrix4(cam.projectionMatrix);
      return { x: (v.x * 0.5 + 0.5) * w, y: (-v.y * 0.5 + 0.5) * h };
    });
    const cx = corners.reduce((a, c) => a + c.x, 0) / 4;
    const cy = corners.reduce((a, c) => a + c.y, 0) / 4;
    const [TL, TR, BR, BL] = corners;
    const leftLen = Math.hypot(BL.x - TL.x, BL.y - TL.y);
    const rightLen = Math.hypot(BR.x - TR.x, BR.y - TR.y);
    const n = new V3(0, 0, 1).applyQuaternion(this.pivot.quaternion);
    const nl = Math.hypot(n.x, n.y, n.z) || 1;
    let area = 0;
    for (let i = 0; i < 4; i++) {
      const a = corners[i];
      const b = corners[(i + 1) % 4];
      area += a.x * b.y - b.x * a.y;
    }
    return {
      corners,
      center: { x: +cx.toFixed(1), y: +cy.toFixed(1) },
      centerDx: +(cx - w / 2).toFixed(1),
      centerDy: +(cy - h / 2).toFixed(1),
      normal: { x: +(n.x / nl).toFixed(4), y: +(n.y / nl).toFixed(4), z: +(n.z / nl).toFixed(4) },
      normalHorizontalDeg: +(Math.atan2(n.x, n.z) * 180 / Math.PI).toFixed(2),
      topSlopePx: +(TR.y - TL.y).toFixed(1),
      leftRightRatio: +(leftLen / Math.max(1e-3, rightLen)).toFixed(3),
      areaPx2: +Math.abs(area / 2).toFixed(0),
    };
  }

  snapshot() {
    return {
      ready: this.ready,
      error: this.error,
      triangles: this.triangles,
      loadMs: this.loadMs,
      hasScreenArea: !!this.screenArea,
      phoneIn: +this.view.phoneIn.toFixed(4),
      stairsMix: +this.view.stairsMix.toFixed(4),
      stairsSideAngleDeg: +((this._sideAngle || 0) * 180 / Math.PI).toFixed(2),
      stairsSideMix: +(this._sideMix || 0).toFixed(4),
      poseYawDeg: +(this._rot.y * 180 / Math.PI).toFixed(2),
      opacity: +this.view.phoneOpacity.toFixed(4),
      clarity: +this.view.clarity.toFixed(4),
      brightness: +this.brightness.toFixed(4),
      screenFade: +this.screenFade.toFixed(4),
      selfEmission: +this.selfEmission.toFixed(4),
      hardHidden: !!this._hardHidden,
      shake: +this._shakeOut.toFixed(4),
      shakeOffset: {
        x: +(this._shX * 1000).toFixed(2), y: +(this._shY * 1000).toFixed(2), rDeg: +(this._shR * 180 / Math.PI).toFixed(2),
      },
      // round5：rig 已是刚性跟随（无速度/角度限幅），lag 只是"被抑制掉的高频残差"
      rigid: true,
      flatPose: { x: +FLAT.pos.x.toFixed(3), y: +FLAT.pos.y.toFixed(3), z: +FLAT.pos.z.toFixed(3), rx: +FLAT.rot.x.toFixed(3) },
      phoneGrade: this._grade ? {
        exposureMul: +this._grade.exposureMul.toFixed(3),
        satMul: +this._grade.satMul.toFixed(3),
        darkK: +this._grade.darkK.toFixed(3),
        nearBlack: +this._grade.nearBlack.toFixed(3),
        css: this._gradeCss || '',
      } : null,
      rigLag: {
        posMm: +(this._rigLagPosM * 1000).toFixed(2),
        deg: +this._rigLagDeg.toFixed(2),
        camRateDeg: +this._camRateDeg.toFixed(2), // 相机角速度（deg/s）；>2 表示相机仍在动
        settled: !!this._rigSettled,              // 滞后<0.8° 且 相机静止 → 惯性已收敛
        lagScale: 1, // @deprecated round5：刚性跟随（无惯性滞后）
        snapped: !!this._rigSnapped,              // 本帧是否因大跳变直接 snap
      },
      // round3：姿态硬包络（"手机运动必须约束在合理范围内"）违规计数
      boundsViolations: this._boundsViolations | 0,
      lastBoundsViolations: this._lastBoundsViolations | 0,
      poseU: +(this._poseU || 0).toFixed(3),
      motion: { released: !!this._release, releaseTime: this._release?.time || 0 },
      bob: {
        yMm: +((this._bobY || 0) * 1000).toFixed(2),
        xMm: +((this._bobX || 0) * 1000).toFixed(2),
        stepMm: +((this._stepDip || 0) * 1000).toFixed(2),
      },
      stairsVisual: this._stairsVisual || null,
      pose: {
        x: +this._pos.x.toFixed(5), y: +this._pos.y.toFixed(5), z: +this._pos.z.toFixed(5),
        rx: +this._rot.x.toFixed(5), ry: +this._rot.y.toFixed(5), rz: +this._rot.z.toFixed(5),
      },
      screenRect: { ...this.screenRect },
      cursorMode: this.view.cursorMode,
    };
  }
}

// update 的兜底快照（不分配：模块级常量）
const EMPTY_CONTROL = Object.freeze({
  phoneIn: 0, stairsMix: 0, phoneOpacity: 0, clarity: 0,
  cursorMode: 'hidden', cursor: null, cursorAlpha: 0, edgeHint: 0,
});
