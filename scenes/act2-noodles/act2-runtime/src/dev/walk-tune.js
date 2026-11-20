// 「街上走路的 NPC」步态调参台 —— 2026-11-21 重做版。
//
// 这一版和旧版的区别（三条都是用户提的）：
//   ① **最上面就能换人 / 挪镜头 / 定起终点**，不用再改 URL 刷新：
//      · 对象：走路的那几个人（下拉框，换人整块面板重建，只显示这个人真有的旋钮）
//      · 镜头：W/A/S/D 平移 + Q/E 升降（复用 dev/view-dolly.js，和摆位台同一套；
//        面板上不写一个字，功能在）
//      · 起点 / 终点：**相对「打开面板那一刻的位置」的偏移** u v z，和 ?tune=npcplace
//        的 u/v/z 完全同一种算法（base + u·U + v·V + z·UP，打开时读 0）—— 见 WALK_UI 的注释。
//        落盘的绝对值（at / yaw / length / dh）由 applyPath 算好放进 [复制 JSON]，
//        两个端点的世界坐标也一直印在状态行上。
//   ② 参数按"重要程度"重排，并补上 zzh-lab（队友那份）里被证明重要的几条：
//      步频×步幅解耦（速度 = 步频/60 × 步幅）、支撑占比、脚掌三段滚动、落地/离地软化、
//      骨盆权威曲线、脚锁的腿长使用比例。试错期用的内部量（hipBlend / hipSmooth /
//      hipClear / stepWidth / alignHips）不再上桌面 —— 值还在 props 里，只是不让你手抖。
//   ③ 位置写回走 scene/npc-place.js 的 place()（和摆位台同一条路径），所以 uOrigin /
//      uBasis / 影子 / 残影 / 视线全部跟着走，不需要额外通知。
//
// ★ 坐标系（为什么"下陷"这件事以前会发生）：
//   场景的**地面是一个平面**（gfx/lightrig 的 ground.n），它正好 ⊥ UP，而且 n = −UP。
//   走路的位移方向 fwd 已经投到 ⊥UP 的平面上 ⇒ 只要**起点在地面上**，整条路天然贴地。
//   旧版把新角色的 at.y 抄了老角色的值，但 (x,z) 换了地方 —— 地面在那边更低，人就被埋了。
//   所以这里的 z 一律按"离地高度"算，0 = 贴地，再不会被抄错。
//
// ★ 2026-11-21 修的两个真 bug（用户报「拖起点人不动、终点却被挪了」）：
//   ① applyPath 只认 `ctx.npcPlace.place()`，而 scene/npc-place.js 忘了把这个函数放进
//      返回对象 ⇒ 每次都静悄悄走了"只写 props"的 else 分支：pr.at 改了，instance.baseOrigin
//      没改，于是人站在原地、被**新朝向**推着往斜里走（layout 每帧从 pr.yaw 重算 fwd）。
//      现在：正路优先 + 本地兜底（writeOwn），任何一路断了画面里那一具都必须动。
//   ② [复制 JSON] 里没有 path.length / path.dh（它们不在任何滑条上），抄回 props.json
//      等于没改位置。现在 decorateWalk 一定补齐这两项。
//
// ★ 2026-11-21 第三次（用户：「起点终点的 uv 坐标实际上是世界的 xy 坐标」）：
//   原来那六格是**绝对坐标**（沿两条地面轴从世界原点量起），所以数字是一串 -4.86 / 2.47
//   这种"世界量"，和别处调参台的手感完全不同。现在改成和 npcplace / place / seat
//   一样的"相对基准的偏移"：打开时全 0，拖多少挪多少。见 WALK_UI 的注释。
import * as THREE from 'three';
import { WALK_DEFAULTS } from '../rig/motions/walk.js';
import { RIG } from '../gfx/lightrig.js';
import { basisFromYaw } from '../scene/layout.js';

const UP = new THREE.Vector3().fromArray(RIG.up || [0, -1, 0]).normalize();
const GD = RIG.ground ? RIG.ground.d : -1.1194034432406412;   // 地面：UP·P = GD
const _U = new THREE.Vector3();
const _V = new THREE.Vector3();
const _P = new THREE.Vector3();

/** 面板专用状态：**不进导出**（tuner 的 collect()/snapshot() 跳过带 root 的条目）。
 *  zzh-lab 的 D 候选就是这么分工的：手里的旋钮是真的，UI 状态不污染数据。
 *
 *  ★ 坐标语义（2026-11-21 第二次修，用户原话：「现在起点终点的 uv 坐标实际上是世界的
 *    xy 坐标，纠正方法参考 NPCPLACE 调参台，把他们对坐标的调整复现过来」）：
 *    u/v/h 是**相对基准的偏移**，不是世界坐标 —— 和 scene/placement.js:116
 *    `u: s.u || 0, v: s.v || 0, z: s.z || 0 // 相对基准的偏移（就是滑条上的值）`
 *    以及 ?tune=npcplace 的 npcPlace.u/v/z 完全同一种算法：
 *      · base  = 打开面板（或换人、或点 ⇄ 反向）那一刻，两个端点的**世界坐标**
 *      · 拖滑条 → at = base + u·U + v·V + h·UP   （U/V 就是 npcplace 那两条地面轴）
 *      · 所以面板打开时三格都是 0；拖多少就是挪多少；改回来就是 0。
 *    落盘要的绝对值仍然由 applyPath 算出来（at / yaw / length / dh 在 [复制 JSON] 里），
 *    两个端点的世界坐标也一直印在状态行上，方便和 props.json 对账。 */
export const WALK_UI = {
  sel: null,
  paused: false,
  decouple: true,
  cadence: 92,
  base: { start: [0, 0, 0], end: [0, 0, 0] },   // 两个端点的世界坐标（基准）
  start: { u: 0, v: 0, h: 0 },                  // 相对基准的偏移（滑条上的值）
  end: { u: 0, v: 0, h: 0 },
};

export const WALK_LABEL = {
  npc_leqian_01: '乐谦（蓝条纹衬衫 1.65）',
  npc_blackblue_01: '黑蓝外套（1.70）',
  npc_walk_01: '老角色（撑伞，1.75）',
};
export const walkLabel = (id) => WALK_LABEL[id] || id || '(none)';

/** 场景两条地面轴（和 ?tune=npcplace 的 u/v 同一套，见 main.js 的 _shiftDirW/_shiftFwdW） */
function axesOf(ctx) {
  const a = ctx && ctx.npcPlace && ctx.npcPlace.axes ? ctx.npcPlace.axes() : null;
  if (a && a.u && a.u.lengthSq() > 1e-6) {
    _U.copy(a.u).normalize();
    _V.copy(a.v).normalize();
  } else {
    _U.fromArray(RIG.right || [1, 0, 0]).normalize();
    _V.crossVectors(UP, _U).normalize();
  }
  return { u: _U, v: _V };
}

/** 世界点 → (u, v, h)：沿场景两条地面轴量出来的**绝对**坐标 + 脚底离地。
 *  现在只有状态行（和需要绝对值的场合）用得到；滑条上是相对 base 的偏移。 */
export function uvhOf(P) {
  return { u: P.dot(_U), v: P.dot(_V), h: P.dot(UP) - GD };
}

/** (u, v, h) → 世界点。h = 0 时落在**地面平面上**，这就是"不会再陷进地里"的保证。 */
export function atOf(u, v, h) {
  return new THREE.Vector3()
    .addScaledVector(_U, u).addScaledVector(_V, v).addScaledVector(UP, GD + (h || 0));
}

/** 滑条上的 (u,v,h) + 基准点 → 世界点。和 npcPlace.apply() 的
 *  `at = base + u·A.u + v·A.v + z·UP` 是同一行算法（z 沿世界 UP，不是世界 y）。 */
export function atFromBase(base, o) {
  return new THREE.Vector3().fromArray(base)
    .addScaledVector(_U, o.u || 0)
    .addScaledVector(_V, o.v || 0)
    .addScaledVector(UP, o.h || 0);
}

/** 世界方向 → props 的 yaw（度）。反解 basisFromYaw：f = normalize(u0 − UP(u0·UP))，
 *  u0 = (sin a, 0, cos a)。所以 u0 ∝ f − UP·(f.y / UP.y)，取 α = 1 就够，不用迭代。 */
export function yawOfDir(f) {
  const g = f.clone().addScaledVector(UP, -f.dot(UP));
  if (g.lengthSq() < 1e-12) return 0;
  g.normalize();
  const u0 = g.clone().addScaledVector(UP, -g.y / (UP.y || -1));
  return ((Math.atan2(u0.x, u0.z) * 180 / Math.PI) + 360) % 360;
}

const cadenceOf = (p) => (p && p.stride > 1e-3 ? (p.speed || 0) * 120 / p.stride : 0);

/** 面板默认只列这两个新人。为什么写死一份名单：props 里的 `_preview` 标记
 *  别的会话扫 props.json 时会被顺手带走（11-21 就没了），而"选择框里只该有这两个
 *  走路的人"是用户点名的需求 —— 名单在代码里，别人扫不到。 */
const WALK_FAV = ['npc_leqian_01', 'npc_blackblue_01'];

/** 可以调的走路 NPC。优先 `_preview: true` 的那几个，其次 WALK_FAV，
 *  一条都没有时退回"所有带 rig 和路径的 walker"，不至于面板空着。 */
export function walkIds(ctx) {
  const items = (ctx && ctx.layout && ctx.layout.items) || [];
  const all = items.filter((r) => r.isRig && r.pr && r.pr.rig
    && r.pr.motion && r.pr.motion.name === 'walk' && r.pr.motion.path);
  const prev = all.filter((r) => r.pr._preview === true);
  const fav = all.filter((r) => WALK_FAV.includes(r.pr.id));
  return (prev.length ? prev : (fav.length ? fav : all)).map((r) => r.pr.id);
}

/** 面板打开 / 换人时：补默认值、把 (u,v,h) 从 props 的 at/yaw/length 反推出来 */
export function prepareWalk(rec, ctx) {
  const m = rec && rec.pr && rec.pr.motion;
  if (!m || !m.params) return;
  for (const k of Object.keys(WALK_DEFAULTS)) {
    if (m.params[k] === undefined) m.params[k] = WALK_DEFAULTS[k];
  }
  axesOf(ctx);
  WALK_UI.sel = rec.pr.id;
  WALK_UI.paused = !!(rec.instance && rec.instance.paused);
  WALK_UI.decouple = true;
  WALK_UI.cadence = +cadenceOf(m.params).toFixed(1);
  syncEnds(rec);
}

/** 从 props 的 at / yaw / path.length / path.dh 反推起点和终点（打开面板、或外面改了 props 之后调） */
export function syncEnds(rec) {
  const at = new THREE.Vector3().fromArray((rec && rec.pr && rec.pr.at) || [0, 0, 0]);
  const path = (rec && rec.pr && rec.pr.motion && rec.pr.motion.path) || {};
  const { f } = basisFromYaw(Number(rec.pr && rec.pr.yaw) || 0, UP);
  const len = Math.max(0.02, Number(path.length) || 1);
  const dh = Number(path.dh) || 0;
  // 基准 = 现在这两个端点的**世界坐标**；滑条上的三对数字一律归零（"0 = 一点没动"，
  // 和 ?tune=npcplace 打开时 u/v/z 都是 0 完全一致）。
  // 终点基准要把坡度算进去：f 已投到 ⊥UP 平面上，沿它走高度不变，dh 只能靠 UP 补。
  WALK_UI.base = {
    start: at.toArray().map((v) => +v.toFixed(6)),
    end: at.clone().addScaledVector(f, len).addScaledVector(UP, dh)
      .toArray().map((v) => +v.toFixed(6)),
  };
  WALK_UI.start = { u: 0, v: 0, h: 0 };
  WALK_UI.end = { u: 0, v: 0, h: 0 };
}

/** 现在这条路径的两个端点（世界坐标）：基准 + 滑条上的偏移。 */
export function endsOf() {
  const b = WALK_UI.base || { start: [0, 0, 0], end: [0, 0, 0] };
  return {
    at0: atFromBase(b.start, WALK_UI.start),
    at1: atFromBase(b.end, WALK_UI.end),
  };
}

/** 兜底：把 (at, yaw) 直接写进**运行期**（props + 骨架矩阵 + 实例的基准点/前向）。
 *  为什么需要它：2026-11-21 之前 applyPath 只认 `npcPlace.place()`，而 npc-place.js
 *  根本没导出 place ⇒ 每次都走了一个"只改 props"的 else 分支，人钉在老起点不动。
 *  现在正路优先、兜底必备：不管摆位台那一路是否可用，画面里的这一具都必须动。 */
function writeOwn(rec, at, yaw) {
  const pr = rec.pr;
  pr.at = [at.x, at.y, at.z];
  pr.yaw = yaw;
  const { r: right, f } = basisFromYaw(yaw, UP);
  const u = rec.mat && rec.mat.uniforms;
  if (u && u.uOrigin) u.uOrigin.value.copy(at);
  if (u && u.uBasis) {
    u.uBasis.value.set(
      right.x, -f.x, UP.x,
      right.y, -f.y, UP.y,
      right.z, -f.z, UP.z);
  }
  if (rec.instance) {
    rec.instance.baseOrigin.copy(at);
    rec.instance.origin.copy(at);
    rec.instance.fwd.copy(f);
  }
}

/** 终点−起点 → 写回 props(at / yaw / path.length / path.dh) + 运行期（baseOrigin / fwd / uBasis）。
 *  两个端点 = 基准 + 滑条偏移（见 WALK_UI 的注释），所以这里的入参是**算出来的绝对值**。 */
export function applyPath(rec, ctx) {
  if (!rec || !rec.pr || !rec.pr.motion) return false;
  axesOf(ctx);                        // ★ endsOf/atOf 用的是这一对轴，别指望"上次调用"替我们留住
  const { at0, at1 } = endsOf();
  _P.copy(at1).sub(at0);
  const flat = _P.clone().addScaledVector(UP, -_P.dot(UP));
  const len = Math.max(0.02, flat.length());
  // 起点终点重合时没有方向可言：保住原朝向，别把 yaw 算成 0（人会瞬间转向镜头）
  const yaw = flat.lengthSq() > 1e-8 ? yawOfDir(flat) : (Number(rec.pr.yaw) || 0);
  const path = rec.pr.motion.path || (rec.pr.motion.path = {});
  path.length = +len.toFixed(3);
  // 坡度用**两点的高差**算，不是滑条上的 h 之差 —— 基准点本身就可能不是一个高度
  path.dh = +(_P.dot(UP)).toFixed(4);                        // 正 = 终点更高
  const pl = ctx && ctx.npcPlace;
  const placed = (pl && pl.place) ? pl.place(rec.pr.id, at0, yaw) : null;
  if (placed) {
    // 摆位台的基准点是"滑条从哪量起"，walk 把这一具挪走了它就得跟上，
    // 否则下次开 ?tune=npcplace 拖第一下，人会跳回这里之前的旧位置。
    if (pl.rebase) pl.rebase(rec.pr.id);
  } else {
    console.warn('[tune=walk] npcPlace.place 不可用，改用本地写入（位置仍会生效，但摆位台基准点没跟上）');
    writeOwn(rec, at0, yaw);
  }
  const inst = rec.instance;
  if (inst) {
    inst.path = path;
    inst.resetPath();
    inst.fade = 1;
    inst.state = 'walk';
    inst.timer = 0;
  }
  return true;
}

/** ⇄ 反向：把两个端点对调（不是新参数，就是"从另一头走"）。
 *  做法：交换基准点 + 滑条归零 + 重算 ⇒ 朝向自动 +180、坡度反号；
 *  之后拖滑条仍然从**新的起点**量起，和刚打开面板时一模一样。 */
export function swapEnds(rec, ctx) {
  if (!rec || !rec.pr || !rec.pr.motion) return false;
  axesOf(ctx);
  const { at0, at1 } = endsOf();
  WALK_UI.base = {
    start: at1.toArray().map((v) => +v.toFixed(6)),
    end: at0.toArray().map((v) => +v.toFixed(6)),
  };
  WALK_UI.start = { u: 0, v: 0, h: 0 };
  WALK_UI.end = { u: 0, v: 0, h: 0 };
  applyPath(rec, ctx);
  syncEnds(rec);      // 从写回后的 props / 运行期重新取基准，保证滑条数字和画面一致
  return true;
}

/** 暂停 / 继续（面板勾选框和 P 键都走这里） */
export function setWalkPaused(rec, on) {
  if (!rec || !rec.instance) return;
  rec.instance.paused = !!on;
  WALK_UI.paused = !!on;
}

/** 单帧步进 1/64 圈（暂停状态下逐格看步态；travel 保持不变 = 原地换姿势） */
export function stepWalkPhase(rec, dir) {
  const inst = rec && rec.instance;
  if (!inst || !inst.motion) return;
  setWalkPaused(rec, true);
  const stride = inst.motion.p.stride || 1;
  const travel = (inst.laps + inst.phase) * stride;
  let ph = inst.phase + dir / 64;
  ph -= Math.floor(ph);
  inst.phase = ph;
  inst.laps = travel / stride - ph;
}

/** 任何一条改动后调用。返回 true = 需要把面板刷一遍（有几项是被别的项算出来的）。 */
export function applyWalk(rec, changedPath, ctx) {
  if (!rec || !rec.instance) return false;
  const inst = rec.instance;
  if (changedPath === 'paused') { inst.paused = !!WALK_UI.paused; return false; }
  const m = inst.motion;
  if (!m || !rec.pr.motion) return false;
  const p = String(changedPath || '');
  const params = rec.pr.motion.params;

  // ① 起点 / 终点：整条路径重算（at / yaw / length / dh / 坡度）
  //    '*' = [恢复快照] / [重置默认]：位置那几格也在快照里，所以路径同样要重算，
  //    重算完继续往下同步动作参数（以前 '*' 什么都不做 ⇒ 恢复快照后人不挪窝）。
  const isPath = p.startsWith('start.') || p.startsWith('end.');
  if (isPath || p === '*') applyPath(rec, ctx);
  if (isPath) return false;

  // ② 步频 / 步幅 / 速度三向锁定（zzh-lab 的「速度 = 步频/60 × 步幅」，单位：步/分、米/步）
  let needSync = (p === '*');
  if (WALK_UI.decouple) {
    if (p === 'cadence' || p === 'params.stride') {
      params.speed = +(params.stride * WALK_UI.cadence / 120).toFixed(3);
      needSync = true;
    } else if (p === 'params.speed') {
      WALK_UI.cadence = +(params.speed * 120 / Math.max(1e-3, params.stride)).toFixed(1);
      needSync = true;
    }
  } else if (p === 'cadence' || p === 'params.stride' || p === 'params.speed') {
    WALK_UI.cadence = +cadenceOf(params).toFixed(1);   // 非解耦：步频只是读数
    needSync = true;
  }

  // ③ 写回正在跑的那个 motion（它的 p 是构造时拷的一份，必须显式同步）
  const before = { reach: m.p.reach, ankleZ: m.p.ankleZ };
  Object.assign(m.p, params);
  inst.path = rec.pr.motion.path;
  if (m.p.reach !== before.reach || m.p.ankleZ !== before.ankleZ) m.enter(inst.sk, inst);
  return needSync;
}

// ─────────────────────────────────────────────────────────── schema
const S = (path, label, min, max, step, fmt, unit, hint) =>
  ({ path, label, min, max, step, fmt: fmt ?? 2, unit, hint });
/** 挂在 WALK_UI 上的滑条（面板状态，不写 props）。位置那三对必须用它 —— S() 默认挂
 *  motion 根，写成 S('start.u') 会往 motion 里塞一个没人读的 start.u，拖了完全不动。 */
const P = (path, label, min, max, step, fmt, unit, hint) =>
  ({ root: WALK_UI, path, label, min, max, step, fmt: fmt ?? 2, unit, hint });

/** 面板 schema。换人时整块重建（mount-tuners 里 build()），所以 note 里的"当前是谁"永远准。 */
export function makeWalkSchema(ctx) {
  const ids = walkIds(ctx);
  const sel = WALK_UI.sel;
  const rec = (ctx && ctx.layout && ctx.layout.items || [])
    .find((r) => r.isRig && r.pr && r.pr.id === sel);
  const p = (rec && rec.pr && rec.pr.motion && rec.pr.motion.params) || {};
  const cad = +cadenceOf(p).toFixed(1);
  const ds = +(2 * (p.duty ?? 0.62) - 1).toFixed(2);

  return {
    groups: [
      // ── 1. 对象 ────────────────────────────────────────────────
      {
        name: '对象',
        items: [
          { type: 'note',
            text: `当前：${walkLabel(sel)}（${sel || '—'}）\n`
                + `下面每一个旋钮都只作用在这一个人身上；换人会整块重建面板。` },
          { type: 'select', root: WALK_UI, path: 'sel', label: '走路的谁',
            options: () => ids.map((id) => ({ value: id, label: walkLabel(id) })),
            hint: '名单只有街上这两位新人（撑伞那位仍是老参数，没有进这份名单）' },
        ],
      },
      // ── 2. 起点 / 终点（相对基准的偏移）──────────────────────
      {
        name: '起点 / 终点（相对挪动）',
        items: [
          { type: 'note',
            text: '这六格是**相对「打开面板那一刻的位置」的偏移**，和 ?tune=npcplace 的 u/v/z 同一套算法：\n'
                + '打开时全是 0；u = 沿店面前排、v = 进深、z = 沿世界上方向抬降（米）。\n'
                + '拖起点时终点钉在原地不动，所以朝向 / 长度会跟着变；人立刻搬到新起点、从那里重走。\n'
                + '状态行第二行印着两个端点的**世界坐标**，和 props.json 对账用；[复制 JSON] 里给的\n'
                + '也是算好的 at / yaw / length / dh（绝对值）—— 滑条上的偏移不用抄。' },
          P('start.u', '起点 沿店 u', -10, 10, 0.01, 2, 'm', '相对基准：正 = 往原来拼桌那一侧横着挪'),
          P('start.v', '起点 进深 v', -10, 10, 0.01, 2, 'm', '相对基准：正 = 往柜台 / 远离碗'),
          P('start.h', '起点 抬高 z', -1.5, 1.5, 0.005, 3, 'm',
            '沿**世界 UP**（不是世界 y —— 地面有 7° 倾角）'),
          P('end.u', '终点 沿店 u', -10, 10, 0.01, 2, 'm', '相对基准'),
          P('end.v', '终点 进深 v', -10, 10, 0.01, 2, 'm', '相对基准'),
          P('end.h', '终点 抬高 z', -1.5, 1.5, 0.005, 3, 'm',
            '和起点不同 = 带坡走（沿路径线性升降）'),
          { type: 'note',
            text: '想让人反向走：底部「⇄ 反向（交换起终点）」—— 把两个端点对调，滑条归零，\n'
                + '之后仍然从"新的起点"量起（朝向自动 +180、坡度反号）。' },
        ],
      },
      // ── 3. 步伐（速度 = 步频 × 步幅）──────────────────────────
      {
        name: '步伐',
        items: [
          { type: 'note',
            text: '物理关系：速度 = 步频 ÷ 60 × 步幅（步频 步/分，步幅 米/两步）。\n'
                + '勾上"解耦"后三者互相咬合：拖任一个，另外两个自动跟上 —— 这就是 zzh-lab 的\n'
                + '`setGait({cadence, stride})`，用来做"同一个速度、不同节奏"的走姿。\n'
                + '不勾 = 旧行为（速度自己说、步频跟着变）。' },
          { type: 'check', root: WALK_UI, path: 'decouple', label: '解耦（步频 × 步幅 = 速度）' },
          { type: 'range', root: WALK_UI, path: 'cadence', label: '步频', min: 40, max: 160,
            step: 1, fmt: 0, unit: '步/分',
            hint: '真人闲逛 90–115。步幅不变时步频↑ = 走得快' },
          S('params.stride', '步幅（两步）', 0.5, 1.6, 0.01, 2, 'm',
            '一个完整循环走多远。越大腿越斜、触地髋高越低'),
          S('params.speed', '速度', 0.2, 2.0, 0.01, 3, 'm/s',
            `当前步频 ${cad} 步/分（解耦时拖它会反过来改步频）`),
          S('params.duty', '支撑期占比', 0.5, 0.75, 0.01, 2, '',
            `0.5 = 没有双支撑（竞走/跑）；0.62 最像普通人。现在双支撑 ${ds}`),
        ],
      },
      // ── 4. 脚掌 / 触地 ───────────────────────────────────────
      {
        name: '脚掌 / 触地',
        items: [
          { type: 'note',
            text: '三段滚动：绕脚跟 → 全掌走直线 → 绕前掌；每段支点都钉在地上，所以支撑期\n'
                + '接触点的世界速度是 0（不滑）。zzh-lab 的脚锁是"水平钉住、高度交给 clip"，\n'
                + '我们这里反过来：高度由脚掌角解析出来，水平由 IK 钉住 —— 两者都不滑脚。' },
          S('params.heelStrike', '脚跟着地角', -30, 0, 0.5, 1, '°', '负 = 脚尖上翘；0 = 平脚落地（生硬）'),
          S('params.toeOff', '前掌蹬地角', 0, 40, 0.5, 1, '°'),
          S('params.stepH', '抬脚高度', 0.01, 0.12, 0.005, 3, 'm', '摆动期踝的抬升量。真人在 3–8 cm'),
          S('params.heelBack', '脚跟支点后移', 0.02, 0.12, 0.005, 3, 'm', '从踝往后的距离，按鞋长量'),
          S('params.ballFwd', '前掌支点前移', 0.06, 0.22, 0.005, 3, 'm'),
          S('params.flatIn', '落到全掌', 0.05, 0.45, 0.01, 2, '', '支撑期内走到这个进度就全掌着地'),
          S('params.flatOut', '开始抬跟', 0.4, 0.95, 0.01, 2, ''),
          S('params.swingDorsi', '摆动期脚尖上抬', 0, 25, 0.5, 1, '°', '净空 + 落地前的"预备"；太大会变踮脚'),
          S('params.landSoft', '落地软化', 0, 1, 0.05, 2, '',
            '1 = 触地竖直速度≈0（"放下脚"）；0 = 旧版 sin（砸地）。0.7–0.9 保留一点重量感'),
          S('params.toeTrail', '离地/触地拖尾', 0, 1.5, 0.05, 2, '',
            '1 = 触地那一刻脚相对地面速度为 0（不会"滑进去再粘住"）'),
        ],
      },
      // ── 5. 骨盆 ──────────────────────────────────────────────
      {
        name: '骨盆',
        items: [
          { type: 'note',
            text: '骨盆高度不是随便定的：它必须 ≤ 两条腿**够得着**的上限，而那条上限在双支撑处\n'
                + '是一个尖 → 贴着走就是每秒被砸两下（"跺脚"）。hipDip 用一个更宽的核把尖角\n'
                + '换成弧（真人靠屈膝吃掉这段 = weight acceptance），settle 再加一点"压到脚上"。' },
          S('params.pelvisSway', '骨盆左右摆', 0, 0.05, 0.002, 3, 'm', '真人 2–4 cm'),
          S('params.pelvisYaw', '骨盆扭转', 0, 8, 0.25, 2, '°', '真人约 4°（每侧）；能顺带加一点步幅'),
          S('params.pelvisRoll', '骨盆侧倾', 0, 6, 0.25, 2, '°'),
          S('params.pelvisTilt', '骨盆静态倾斜（补腿长差）', -4, 6, 0.25, 2, '°',
            '正 = 抬高左髋。老骨架左腿长 6.5 mm 所以要 2°；新角色只差 1.4 mm ⇒ 必须 0'),
          S('params.settle', '落地缓冲深度', 0, 0.02, 0.001, 3, 'm',
            '真人触地**之后**才沉到最低。靠近伸直时 5 mm ≈ 膝弯 9°，别给大'),
          S('params.settleLag', '缓冲延迟', 0, 0.3, 0.01, 2, '', '峰值相对触地的相位延迟，真人 0.08–0.15'),
          S('params.hipDip', '骨盆下压宽度', 0, 14, 0.5, 1, '',
            '0 = 旧算法（峰加速度 36.6 m/s²）；6 ≈ 6.4（真人≈4）'),
        ],
      },
      // ── 6. 上半身 ────────────────────────────────────────────
      {
        name: '上半身',
        items: [
          { type: 'note',
            text: 'zzh-lab 的 walk（A 候选）在四项结构量上错得最狠的就是这里：摆臂 7°（人 22°）、\n'
                + '髋肩反向 3°（人 14.8°）、膝范围 28°（人 61°）。摆臂和髋肩这两条就靠下面这几格。' },
          S('params.lean', '躯干前倾', -4, 12, 0.25, 2, '°'),
          S('params.shoulderCounter', '肩髋反向', 0, 1.2, 0.05, 2, '', '脊柱反向扭转系数。人手 0.5–0.8'),
          S('params.bodyLag', '上半身延迟', 0, 0.18, 0.005, 3, '',
            '胸腔→颈→头依次慢半拍（0.35/0.65/1.0）。腿不吃延迟；0 = 上身一体同步（僵）'),
          S('params.chestBob', '胸腔起伏', 0, 3, 0.05, 2, '°', '随步频（一圈 2 次）的俯仰'),
          S('params.headBob', '头部反向起伏', 0, 3, 0.05, 2, '°', '真人走路会稳视线，头比胸口稳'),
          S('params.headStab', '头部稳定', 0, 1, 0.05, 2, '', '1 = 头完全不动；0 = 跟着肩膀晃'),
        ],
      },
      // ── 7. 手臂 ──────────────────────────────────────────────
      {
        name: '手臂',
        items: [
          S('params.armSwing', '摆臂幅度', 0, 30, 0.5, 1, '°',
            '真人闲逛 12–18°（CMU 02_01 量到 22°）。太小 = "端着"，就是旧版那个僵硬感'),
          S('params.elbowSwing', '前臂随摆', 0, 30, 0.5, 1, '°', '前摆时肘弯得多一点（真人的肘不是一根棍）'),
          S('params.elbow', '肘部常弯', 0, 25, 0.5, 1, '°'),
          S('params.armOut', '手臂外张', 0, 8, 0.25, 2, '°'),
          { type: 'note',
            text: '这两个新角色手上是空的（旧的"左手插兜 / 右手撑伞"已经关掉）。\n'
                + '插兜 / 持物那套参数还在 props 里，给撑伞那位留着。' },
        ],
      },
      // ── 8. 腿 / 脚锁 ─────────────────────────────────────────
      {
        name: '腿 / 脚锁',
        items: [
          S('params.reach', '腿长使用比例', 0.95, 1.0, 0.001, 3, '',
            '1.0 = 直腿走到极限；0.98 以下会全程屈膝。zzh-lab 的脚锁用 maxReach 0.96 来防"膝盖弹直"，\n'
            + '但我们这边更在意"站直"：保持 1.0，够不着时靠 settle 收目标'),
          S('params.ankleZ', '踝高', 0.06, 0.16, 0.001, 3, 'm',
            '**必须等于烘焙时的绑定值**（rig.json 的 ankleZ）。改它会重算腿长并重置相位'),
          S('params.kneeOut', '膝盖外张', 0, 1, 0.05, 2, '', '0 = 纯膝朝前；走姿一般留 0'),
        ],
      },
      // ── 9. 路径循环 ──────────────────────────────────────────
      {
        name: '路径循环',
        items: [
          S('path.fadeIn', '淡入', 0.05, 3, 0.05, 2, 's'),
          S('path.fadeOut', '淡出', 0.05, 3, 0.05, 2, 's'),
          S('path.pause', '隐身等待', 0, 20, 0.5, 1, 's', '这段时间人不可见（淡出结束后才传回起点）'),
        ],
      },
      // ── 10. 调试 ─────────────────────────────────────────────
      {
        name: '调试',
        items: [
          { type: 'note',
            text: '暂停 = 冻结走位/相位/转头，但**姿势每帧照常重摆**（apply(dt=0)），\n'
                + '所以暂停之后拖任何滑条都能在同一帧立刻看到变化 —— 调步态最快的用法。\n'
                + '底部「◀ 单帧 / 单帧 ▶」每次挪 1/64 圈，可以一格一格看完整个循环。' },
          { type: 'check', root: WALK_UI, path: 'paused', label: '暂停 NPC（P 键）' },
        ],
      },
    ],
  };
}

/** 每帧状态行。原则：只要"不对"就必须看得见（离地、够不着、峰加速度超标）。 */
export function makeWalkStatus(rec, ctx) {
  return () => {
    if (!rec || !rec.instance) return '（没找到这具 NPC）';
    const inst = rec.instance;
    const m = inst.motion;
    const p = (m && m.p) || {};
    const st = inst.hipStat || (m && m._hipStat);
    const len = (inst.path && inst.path.length) || 0;
    const dh = (inst.path && inst.path.dh) || 0;
    // ★ 离地高度量的是**起点**（baseOrigin）。带坡的路径 origin 本来就该随 travel 升高，
    //   拿 origin 去比 0 会全程报 ⚠ —— 那是 dh 在正常工作，不是人浮起来了。
    const h0 = inst.baseOrigin.dot(UP) - GD;
    const hBad = Math.abs(h0) > 0.005;
    const lip = m && Number.isFinite(m._hipZ) ? m._hipZ.toFixed(3) : '—';
    const cad = cadenceOf(p);
    const ds = 2 * (p.duty ?? 0.62) - 1;
    const over = (inst.reachOver || 0) * 1000;
    // -0.000 很丑：先抹掉浮点噪音再决定符号
    const sgn = (n) => (Math.abs(n) < 5e-4 ? '0.000' : (n > 0 ? '+' : '') + n.toFixed(3));
    // 端点的**世界坐标**（滑条上是相对基准的偏移，这里给绝对值，方便和 props.json 对账）
    const ends = endsOf();
    const f3 = (v) => `(${v.x.toFixed(2)}, ${v.y.toFixed(2)}, ${v.z.toFixed(2)})`;
    const lines = [
      `<b>${walkLabel(rec.pr.id)}</b>　状态 <b>${inst.paused ? '⏸ 暂停' : inst.state}</b>`
        + `　走位 ${inst.travel.toFixed(2)} / ${len.toFixed(2)} m　相位 ${inst.phase.toFixed(2)}`,
      `起点离地 <b>${sgn(h0)}</b> m`
        + (hBad ? '　⚠ 不是 0 ⇒ 会陷进地里 / 浮起来（拖「起点 抬高 z」）' : '　✓ 贴地')
        + `　朝向 <b>${(Number(rec.pr.yaw) || 0).toFixed(1)}</b>°`
        + (Math.abs(dh) > 1e-4 ? `　坡度 ${dh >= 0 ? '+' : ''}${dh.toFixed(2)} m` : ''),
      `起点 ${f3(ends.at0)} → 终点 ${f3(ends.at1)}　世界坐标`,
      `髋高 ${lip}　够不着 <b>${over.toFixed(1)}</b> mm`
        + (over > 1 ? '　⚠ 腿不够长，脚被拉到极限' : ''),
      st ? `骨盆曲线 bob <b>${(st.bob * 1000).toFixed(1)}</b> mm　峰速 ${st.vmax.toFixed(2)} m/s`
           + `　峰加速度 <b>${st.amax.toFixed(1)}</b> m/s²（真人≈4）` : '骨盆曲线：（还没建表）',
      `速度 <b>${(inst.speed || 0).toFixed(2)}</b> × ${(inst.speedScale ?? 1).toFixed(2)} m/s`
        + `　步频 <b>${cad.toFixed(0)}</b> 步/分　双支撑 <b>${ds.toFixed(2)}</b>`,
    ];
    return lines.join('\n');
  };
}

/** 导出补丁：把 at / yaw / path.length / path.dh 也带上。
 *  前三项在 props 顶层（schema 够不到）；length / dh 是**算出来的**、不在任何滑条上
 *  ——不在这里补，[复制 JSON] 出来的 path 就只剩淡入淡出，抄回 props.json 等于没改位置。 */
export function decorateWalk(out, rec) {
  if (!rec || !rec.pr) return out;
  const pr = rec.pr;
  out.at = (pr.at || []).map((v) => +Number(v).toFixed(4));
  out.yaw = +(Number(pr.yaw) || 0).toFixed(2);
  const p = (pr.motion && pr.motion.path) || {};
  out.path = Object.assign({}, out.path || {}, {
    length: +Number(p.length || 0).toFixed(3),
    dh: +Number(p.dh || 0).toFixed(4),
  });
  // ★ 无损：schema 只覆盖"该调的"那几格，试错期的内部量（hipBlend / hipSmooth / hipClear /
  //   stepWidth / alignHips / pocket / steadyHand …）留在 props 里、没上桌面。
  //   不合并的话，[复制 JSON] 抄回 props.json 会把这些 key **丢掉**、让它们回到
  //   WALK_DEFAULTS（hipSmooth 3.5 / hipDip 6 / hipClear 0.002 ≠ 现在调好的 2.5 / 4 / 0.001），
  //   下次载入步态就悄悄换了一个人。这里"活的 params 打底、面板值覆盖"。
  out.params = Object.assign({}, (pr.motion && pr.motion.params) || {}, out.params || {});
  return out;
}
