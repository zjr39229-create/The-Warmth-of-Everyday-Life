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
import * as THREE from 'three';
import { emit, EVENTS } from '../core/bus.js';

export class Interactables {
  constructor() {
    this.items = [];
    this.focus = null;
    this.highlights = new Set();   // 光球吸附点亮（独立于玩家焦点）
    this.view = null;              // 最近一帧的 View（anchors/投影用）
    this.viewport = { w: 1, h: 1 };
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
   * @returns 焦点 item 或 null
   */
  update(view, viewport) {
    if (view) this.view = view;
    if (viewport) this.viewport = viewport;
    let best = null, bestAng = Infinity;
    for (const it of this.items) {
      if (!it.enabled) continue;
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
    f.onActivate();
    return true;
  }

  /** 按 id 直接触发（外壳光球点选/测试用；同样受入场门禁与 enabled 约束） */
  activateById(id) {
    if (typeof window !== 'undefined' && window.__act2 && window.__act2.intro && window.__act2.intro.active) return false;
    const it = this.get(id);
    if (!it || !it.enabled || typeof it.onActivate !== 'function') return false;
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
   * 光球飞行落点列表：{ id, worldPos, screenPos, label, enabled }
   * 外壳拿到 screenPos 后自己决定悬浮/吸附动画。
   */
  anchors(view = this.view, viewport = this.viewport) {
    return this.items
      .filter((it) => it.enabled)
      .map((it) => ({
        id: it.id,
        label: it.label,
        worldPos: it.anchor.toArray(),
        screenPos: this.project(it.anchor, view, viewport),
      }));
  }
}
