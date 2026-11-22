// 第二幕可交互物注册表（B 回合）。
//
// 设计目的：把「哪些东西能点/能聚焦、提示文案是什么、白 outline 给谁」从 main.js 的
// 硬编码角度判断里抽出来，同时给外壳/光球一条稳定的接口：
//
//   const it = interact.register({ id, points, anchor, angle, label, enabled, onActivate });
//   interact.update(view)          // 每帧：算焦点（并在焦点变化时发 bus 事件）
//   interact.highlight(id, on)     // 光球吸附时点亮（独立于玩家焦点）
//   interact.anchors(view, w, h)   // 光球飞行落点：{ id, worldPos, screenPos }
//   interact.outlineItems()        // 需要画白 outline 的物件（focus ∪ highlight）
//   interact.activate()            // 触发当前焦点（键/点击由外壳或 main 调）
//
// 约定：
// - points 是 THREE.Points（点云物件），供 outline pass 复用几何与共享 uniform；
// - 只负责「焦点/点亮/触发」，具体动作（吃面/凝视/充电）由 onActivate 传进来，
//   保证光球/外壳不需要知道第二幕的状态机；
// - 屏幕坐标按 CSS 像素返回（y 向下，原点左上），外壳用自己的 2D canvas 画光球。
//
// ⚠ 本文件**刻意不 import three**：几何对象一律由调用方传进来（只用到 clone/copy/set/
//   toArray/sub/dot 这几个方法）。这样整个交互表（含时间锁）能在纯 node 里跑 ——
//   test/accept-act2.mjs 的无头剧情台用的就是**这个真类**，不是替身。
import { emit, EVENTS } from '../core/bus.js';

/**
 * 交互的**时间锁**（2026-11-21）：连续点两下不该出两份效果。
 *
 * 三层门，越往下越严：
 *   ① 单体冷却 perItem：同一件东西 N 秒内只能点一次（抽纸/加料靠这个防连点）
 *   ② 全局锁   lockSec：触发任何一次之后，**所有**交互静默一小会儿 ——
 *      玩家点完碗立刻转头点纸巾，在现实里是"手忙不过来"的，画面上也该有个停顿
 *   ③ enabled（闸门/剧情）：谁"现在能不能点"，那是情节层的活，和这条时间锁无关
 *
 * 关键取舍：锁住的期间**焦点也算不出来** —— 于是白 outline、宋体提示、外壳的
 * 'act2-focus' 事件全都自然消失。这比"能聚焦但点了没反应"清楚得多（后者像卡了）。
 * 锁到期的瞬间发 INTERACT_READY，外壳想让白环抖一下就有钩子。
 */
const DEFAULT_LOCK = { lockSec: 0.9, perItemSec: 1.6 };

/** screenBounds 用的采样点数：够密（碗 8007 点 → 1024 个等距采样，边缘误差 < 1%）。 */
const AIM_SAMPLES = 1024;

/**
 * 点云的等距采样（每具几何只扫一遍，缓存在 `geometry.userData` 上）。
 * 为什么要缓存：每帧都要算屏幕外接框，不能每帧遍历 8k~35k 个点；
 * 也不能用 `geometry.boundingBox`（扁的物件会把空气算进去，见 screenBounds 的注释）。
 * @returns {{pos: Float32Array, count: number}|null} 展平的 xyz；拿不到几何返回 null
 */
function aimPointCache(geo) {
  if (geo.userData && geo.userData.__aimPts !== undefined) return geo.userData.__aimPts;
  const attr = geo.attributes && geo.attributes.position;
  let cache = null;
  if (attr && attr.count > 0) {
    const n = Math.min(AIM_SAMPLES, attr.count);
    const pos = new Float32Array(n * 3);
    const stride = attr.count / n;
    for (let k = 0; k < n; k++) {
      const i = Math.min(attr.count - 1, Math.floor(k * stride));
      pos[k * 3] = attr.getX(i);
      pos[k * 3 + 1] = attr.getY(i);
      pos[k * 3 + 2] = attr.getZ(i);
    }
    cache = { pos, count: n };
  }
  if (geo.userData) geo.userData.__aimPts = cache;
  return cache;
}

export class Interactables {
  constructor(opts = {}) {
    this.items = [];
    this.focus = null;
    this.highlights = new Set();   // 光球吸附点亮（独立于玩家焦点）
    this.view = null;              // 最近一帧的 View（anchors/投影用）
    this.viewport = { w: 1, h: 1 };
    // 时间锁
    this.lockSec = opts.lockSec ?? DEFAULT_LOCK.lockSec;
    this.perItemSec = opts.perItemSec ?? DEFAULT_LOCK.perItemSec;
    this.nowMs = 0;                // 由 update() 写入（毫秒）
    this.lockUntil = 0;
    this.itemUntil = new Map();    // id → 到期毫秒
    this.lastLockId = null;
    this._lockEmitted = false;     // 这一次锁只发一次 INTERACT_LOCK
    this.lockedCount = 0;          // 统计：被挡掉的点击次数（调参/验收读）
  }

  /** 调整时间锁（0 = 关掉）。CONFIG.interaction 在 boot 里注进来，调参台也能改 */
  setLock({ lockSec, perItemSec } = {}) {
    if (Number.isFinite(lockSec)) this.lockSec = Math.max(0, lockSec);
    if (Number.isFinite(perItemSec)) this.perItemSec = Math.max(0, perItemSec);
    return this;
  }

  /** 立刻解掉所有锁（切幕/开场/调试用） */
  clearLock() {
    this.lockUntil = 0;
    this.itemUntil.clear();
    this._lockEmitted = false;
    this.lastLockId = null;
    return this;
  }

  /** 这一刻还能不能动（id 省略 = 只看全局锁） */
  isLocked(id) {
    const now = this.nowMs;
    if (now < this.lockUntil) return true;
    if (id != null) {
      const u = this.itemUntil.get(id);
      if (u && now < u) return true;
    }
    return false;
  }

  /** 还剩多少毫秒才解锁（自动验收/外壳反馈用） */
  lockLeftMs(id) {
    const now = this.nowMs;
    let left = Math.max(0, this.lockUntil - now);
    if (id != null) {
      const u = this.itemUntil.get(id);
      if (u) left = Math.max(left, u - now);
    }
    return left;
  }

  /** 触发成功之后就上锁（内部） */
  _arm(id) {
    const now = this.nowMs;
    this.lockUntil = now + this.lockSec * 1000;
    if (id != null) this.itemUntil.set(id, now + this.perItemSec * 1000);
    this.lastLockId = id ?? null;
    this._lockEmitted = false;
  }

  register(item) {
    const rec = {
      id: item.id,
      points: item.points || [],             // THREE.Points 或数组
      anchor: item.anchor.clone(),           // 世界坐标（焦点判定 / 光球落点）
      angle: item.angle ?? 8,                // 视线夹角阈值（度）
      label: item.label || '',
      enabled: item.enabled !== false,
      onActivate: item.onActivate || null,
      silent: !!item.silent,   // 静默焦点：仍然可聚焦/可点，但不向外壳发 focus 事件（NPC 用）
    };
    this.items.push(rec);
    return rec;
  }

  get(id) { return this.items.find((i) => i.id === id) || null; }

  setEnabled(id, on) {
    const it = this.get(id);
    if (it) it.enabled = !!on;
    return it;
  }

  /**
   * 「这一件用完了」（次数上限到了：加料 2 次 / 抽纸 5 次…）。
   *
   * 和 setEnabled(id,false) 的区别：用完是一次性的，**闸门每帧重算也不能把它再点亮**。
   * 情节层的 `_applyGates` 会跳过 exhausted 的物件，所以白框/提示不会"点不动却一直亮"。
   * 想重新开始（重播/切幕）用 `reset(id)`。
   */
  exhaust(id) {
    const it = this.get(id);
    if (it) { it.enabled = false; it.exhausted = true; }
    return it;
  }

  /** 清掉"用完了"的标记（重播/切幕时用） */
  reset(id) {
    const it = this.get(id);
    if (it) it.exhausted = false;
    return it;
  }

  /**
   * 光球吸附时点亮；与玩家焦点互不影响，两者并集进 outline。
   * - id 不存在 / enabled=false：安全 no-op（外壳可在启用前提前登记）
   * - highlight(null, false)：清掉所有点亮
   */
  highlight(id, on) {
    if (on && id != null) {
      const it = this.get(id);
      if (!it || !it.enabled) return false;
      this.highlights.add(id);
      return true;
    }
    if (on && id == null) return false;
    if (id == null) { const n = this.highlights.size; this.highlights.clear(); return n > 0; }
    this.highlights.delete(id);
    return true;
  }

  /** 外壳切幕/离开前兜底：清掉全部点亮，返回被清掉的 id 数组 */
  clearHighlights() {
    const ids = [...this.highlights];
    this.highlights.clear();
    return ids;
  }

  isHighlighted(id) { return this.highlights.has(id); }

  /**
   * 每帧调用：算焦点（视线夹角最小且 <= angle）。
   * 锁住的期间**不产生焦点** —— 白框/提示/事件一起消失（见文件头的时间锁说明）。
   * @param {object} view
   * @param {{w:number,h:number}} [viewport]
   * @param {number} [nowMs] 不传就用 performance.now()
   * @returns 焦点 item 或 null
   */
  update(view, viewport, nowMs) {
    if (view) this.view = view;
    if (viewport) this.viewport = viewport;
    this.nowMs = Number.isFinite(nowMs) ? nowMs
      : (typeof performance !== 'undefined' ? performance.now() : this.nowMs);

    // 锁到期那一刻发一次"解锁"（外壳可以拿它做一点反馈；没订阅也没副作用）
    const locked = this.isLocked();
    if (!locked && this.lastLockId !== null && this._lockEmitted === false && this.lockUntil > 0
        && this.nowMs >= this.lockUntil) {
      emit(EVENTS.INTERACT_READY, { id: this.lastLockId });
      this.lockUntil = 0;
      this._lockEmitted = true;
    }

    let best = null, bestAng = Infinity;
    for (const it of this.items) {
      if (!it.enabled) continue;
      if (this.isLocked(it.id)) continue;         // ← 时间锁：连焦点都不给
      const ang = this.view ? this.view.angleTo(it.anchor) : 180;
      if (ang <= it.angle && ang < bestAng) { best = it; bestAng = ang; }
    }
    if (best !== this.focus) {
      const prev = this.focus;
      this.focus = best;
      if (prev && !prev.silent) emit(EVENTS.FOCUS_EXIT, { id: prev.id, label: prev.label });
      if (best && !best.silent) emit(EVENTS.FOCUS_ENTER, { id: best.id, label: best.label });
    }
    return this.focus;
  }

  clearFocus() {
    if (!this.focus) return;
    const prev = this.focus;
    this.focus = null;
    if (!prev.silent) emit(EVENTS.FOCUS_EXIT, { id: prev.id, label: prev.label });
  }

  /** 当前焦点能不能触发（外壳点击 / E 键） */
  activate() {
    // 入场未播放完时，程序化调用也不能绕过逐帧门禁
    if (typeof window !== 'undefined' && window.__act2 && window.__act2.intro && window.__act2.intro.active) return false;
    const f = this.focus;
    if (!f || !f.enabled || typeof f.onActivate !== 'function') return false;
    if (this.isLocked(f.id)) {
      // 锁期内即使还握着焦点也不许触发（focus 每帧会被清掉，但同一帧内可能还没轮到）
      this.lockedCount++;
      emit(EVENTS.INTERACT_LOCK, { id: f.id, leftMs: Math.round(this.lockLeftMs(f.id)),
        lockMs: Math.round(this.lockSec * 1000), perItemMs: Math.round(this.perItemSec * 1000) });
      return false;
    }
    this._arm(f.id);
    f.onActivate();
    return true;
  }

  /** 按 id 直接触发（外壳光球点选/测试用；同样受入场门禁、enabled 与时间锁约束） */
  activateById(id) {
    if (typeof window !== 'undefined' && window.__act2 && window.__act2.intro && window.__act2.intro.active) return false;
    const it = this.get(id);
    if (!it || !it.enabled || typeof it.onActivate !== 'function') return false;
    if (this.isLocked(id)) {
      this.lockedCount++;
      emit(EVENTS.INTERACT_LOCK, { id, leftMs: Math.round(this.lockLeftMs(id)),
        lockMs: Math.round(this.lockSec * 1000), perItemMs: Math.round(this.perItemSec * 1000) });
      return false;
    }
    this._arm(id);
    it.onActivate();
    return true;
  }

  /** 参与 outline 的物件：焦点 ∪ 光球点亮 */
  outlineItems() {
    const ids = new Set(this.highlights);
    if (this.focus) ids.add(this.focus.id);
    return this.items.filter((it) => ids.has(it.id) && it.enabled);
  }

  /** 世界坐标 → 屏幕 CSS 像素（外壳画光球用） */
  project(worldPos, view = this.view, viewport = this.viewport) {
    if (!view) return { x: 0, y: 0, z: -1, visible: false };
    const q = worldPos.clone().sub(view.eye);
    const { fwd, right, up } = view.basis();
    const z = q.dot(fwd);
    const focal = (viewport.h * 0.5) / Math.tan(view.fov * Math.PI / 360);
    const x = viewport.w * 0.5 + focal * q.dot(right) / z;
    const y = viewport.h * 0.5 - focal * q.dot(up) / z;
    return { x, y, z, visible: z > 0.05 };
  }

  /**
   * 物件在屏幕上的**外接矩形**（CSS px，y 向下）—— 提示框"贴在物件下方"就靠它。
   *
   * ⚠ 2026-11-22 修：原来投的是**包围盒的 8 个角**。对扁的东西这是错的 ——
   *   碗是一个 0.20×0.10×0.20 的盘，盒子那 8 个角里有 6 个落在**空的空气**里
   *   （min-y 配 max-z 这种组合根本不存在），投出来比碗本身大一倍。
   *   实测（默认机位 1280×720）：碗的真实点在屏幕上占 252 px 高，包围盒 8 角投出 461 px ——
   *   于是提示框挂在碗下方 100 多 px 的空桌上（导演："没有跟着面碗边沿"）。
   *   现在改成投**点云自己**：每具几何第一次用到时扫一遍、等距缓存最多 1024 个点，
   *   之后每帧只做投影（1024 次点乘，可以忽略）。local-space 道具照样先过 uBasis/uOrigin。
   *
   * @returns {{x0:number,x1:number,y0:number,y1:number,visible:boolean}|null}
   *          拿不到点云（蒸汽只有特效）返回 null，调用方自己兜底
   */
  screenBounds(item, view = this.view, viewport = this.viewport) {
    const pts = Array.isArray(item.points) ? item.points[0] : item.points;
    const geo = pts && pts.geometry;
    if (!geo || !view) return null;
    const cloud = aimPointCache(geo);
    if (!cloud) return null;
    const u = (pts.material && pts.material.uniforms) || {};
    const m = u.uBasis && u.uBasis.value && u.uBasis.value.elements;
    const o = (u.uOrigin && u.uOrigin.value) || { x: 0, y: 0, z: 0 };
    const B = view.basis();
    const w = viewport.w, h = viewport.h;
    const focal = (h * 0.5) / Math.tan(view.fov * Math.PI / 360);
    const P = cloud.pos;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, seen = 0;
    for (let k = 0, n = cloud.count; k < n; k++) {
      const lx = P[k * 3], ly = P[k * 3 + 1], lz = P[k * 3 + 2];
      // 列主序 3×3：world = uBasis · local + uOrigin
      const wx = m ? m[0] * lx + m[3] * ly + m[6] * lz + o.x : lx;
      const wy = m ? m[1] * lx + m[4] * ly + m[7] * lz + o.y : ly;
      const wz = m ? m[2] * lx + m[5] * ly + m[8] * lz + o.z : lz;
      const dx = wx - view.eye.x, dy = wy - view.eye.y, dz = wz - view.eye.z;
      const zc = dx * B.fwd.x + dy * B.fwd.y + dz * B.fwd.z;
      if (!(zc > 0.05)) continue;                     // 这个点在眼睛后面：跳过
      const sx = w * 0.5 + focal * (dx * B.right.x + dy * B.right.y + dz * B.right.z) / zc;
      const sy = h * 0.5 - focal * (dx * B.up.x + dy * B.up.y + dz * B.up.z) / zc;
      if (sx < x0) x0 = sx; if (sx > x1) x1 = sx;
      if (sy < y0) y0 = sy; if (sy > y1) y1 = sy;
      seen++;
    }
    if (!seen) return { x0: 0, x1: 0, y0: 0, y1: 0, visible: false };
    return { x0, x1, y0, y1, visible: true };
  }

  /**
   * 光球飞行落点列表：{ id, worldPos, screenPos, label, enabled, locked }
   * 外壳拿到 screenPos 后自己决定悬浮/吸附动画。
   * locked = 这一件正在冷却（还在表里，但点了不会有反应）—— 外壳想变灰就靠它。
   * screenBox 是物件的屏幕外接框（提示框/光球想"贴着物件"时用得到，没有就 null）。
   */
  anchors(view = this.view, viewport = this.viewport) {
    return this.items
      .filter((it) => it.enabled)
      .map((it) => ({
        id: it.id,
        label: it.label,
        locked: this.isLocked(it.id),
        lockLeftMs: Math.round(this.lockLeftMs(it.id)),
        worldPos: it.anchor.toArray(),
        screenPos: this.project(it.anchor, view, viewport),
        screenBox: this.screenBounds(it, view, viewport),
      }));
  }

  /** 时间锁的读数（调参台/自动验收读这一个） */
  lockInfo() {
    return {
      lockSec: this.lockSec,
      perItemSec: this.perItemSec,
      locked: this.isLocked(),
      leftMs: Math.round(this.lockLeftMs()),
      blocked: this.lockedCount,
      cooling: [...this.itemUntil].filter(([, u]) => u > this.nowMs).map(([id]) => id),
    };
  }
}
