// 观察用镜头（dolly）：W/A/S/D 平移、Q/E 升降、Shift 加速、R 归零。
//
// 只给两块调参台挂：?tune=place（静物摆位）和 ?tune=npcplace（NPC 摆位 / 动作）。
// 为什么需要它：默认机位是低头看碗的（俯角 48°），要调的人和物经常在画外，
// 以前只能改 URL 的 ?eye= 再刷新一次 —— 一次几秒钟，调十个位置就是一分钟。
//
// ★ 它**不进任何导出**（用户原话：「只服务于我们观察 NPC 和静物，
//   不服务于真正的调节参数返回 JSON 那套逻辑」）：
//   偏移存在 config.js 的 OBS_SHIFT 里，一个裸 THREE.Vector3、不在 CONFIG 的 schema 路径上；
//   openTuner 的 collect() 只按 schema 路径取值，所以 [复制 JSON] 里永远看不到它。
//   同理也不碰 CONFIG.eyeShift —— 那三个数是要抄回 config 的，"用户（镜头）"滑条照旧。
//
// ★ 轴向按用户原话定：「以用户的初始默认面向的视角为前方 w」：
//   基是**固定的**（F0 的水平投影 + 世界 UP），不跟 mouselook 转。
//   于是转头看别处再按 W，仍然是"朝摊子那边走"，而不是"往现在看的方向钻"——
//   观察的时候前者才是想要的（后者会让人越挪越偏、还找不回原来的机位）。
//   屏幕右 = cross(UP, fwd)，和 scene/camera.js 里 uRight 的算法逐字一致（D 才是画面右边）。
//
// 和其它调参台的关系：完全不改 look / fov / eyeShift 的任何一项，
// 面板上那几条滑条、状态行、导出都不受影响；R 键（或 [镜头归零]）一键回真实眼位。
import * as THREE from 'three';
import { F0, UP, getObsShift } from '../core/config.js';

const SPEED = 1.2;        // m/s（默认）
const FAST_MUL = 3.0;     // 按住 Shift 的倍率
const MAX_H = 12;         // 水平离开眼位的上限（米）
const MAX_UP = 6;         // 往上最多 6 m（够绕到摊子上方看布置）
const MIN_UP = -1.4;      // 往下最多 1.4 m（够蹲下看碗底，又不至于穿到地面下）

const KEYMAP = { KeyW: 'w', KeyA: 'a', KeyS: 's', KeyD: 'd', KeyQ: 'q', KeyE: 'e' };

/** 文本输入类控件里不抢键：面板上有 JSON 文本框、下拉框、勾选框和 range。
 *  range/checkbox 也算"可以边拖边按 WASD"——拖完滑条不用再点一次画面。 */
function isTyping(t) {
  if (!t || !t.tagName) return false;
  const tag = t.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (t.isContentEditable) return true;
  if (tag !== 'INPUT') return false;
  const ty = String(t.type || 'text').toLowerCase();
  return !(ty === 'range' || ty === 'checkbox' || ty === 'radio' || ty === 'button');
}

/**
 * 挂上观察镜头。同一页面调一次就够（两块调参台共用一份偏移，换面板不会把人晃回去）。
 * @param {{ el?: HTMLElement }} [opts] 预留：以后要给某个容器单独限权时用
 * @returns {{offset: any, reset: () => void, statusLine: () => string,
 *            group: () => object, speed: (n?: number) => number, destroy: () => void } | null}
 */
export function mountViewDolly(opts = {}) {
  if (typeof window === 'undefined') return null;

  // 直接操作 config.js 里那个活向量：postureEye() 每帧都在 add 它，不用再往 main.js 里传一份
  const off = getObsShift();
  off.set(0, 0, 0);

  // 固定基：W = 初始朝向（F0 去掉沿 UP 的分量）；右 = cross(UP, fwd)（同 camera.js 的 uRight）
  const fwd = F0.clone().addScaledVector(UP, -F0.dot(UP)).normalize();
  const right = new THREE.Vector3().crossVectors(UP, fwd).normalize();

  let speed = SPEED;
  const held = new Set();
  let fast = false;

  const clamp = () => {
    const upPart = off.dot(UP);
    const horiz = off.clone().addScaledVector(UP, -upPart);
    const h = horiz.length();
    if (h > MAX_H) horiz.multiplyScalar(MAX_H / h);
    off.copy(horiz).addScaledVector(UP, Math.max(MIN_UP, Math.min(MAX_UP, upPart)));
  };

  const reset = () => { off.set(0, 0, 0); };

  // ---- 键盘：只认 e.code（和键盘布局无关），并让 Shift 当加速键
  const onDown = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;      // Ctrl+W 关标签页 / Ctrl+S 存盘别抢
    if (isTyping(e.target)) return;
    if (e.shiftKey) fast = true;
    const k = KEYMAP[e.code];
    if (k) {
      held.add(k);
      if (e.preventDefault) e.preventDefault();          // 别让页面顺手滚一下
      return;
    }
    if (e.code === 'KeyR' && !e.repeat) { reset(); }
  };
  const onUp = (e) => {
    fast = e.shiftKey;
    const k = KEYMAP[e.code];
    if (k) held.delete(k);
  };
  // 切窗口回来时按键可能"卡住"（keyup 收不到）—— 失焦就全部松开
  const onBlur = () => { held.clear(); fast = false; };

  // ---- 每帧积分：dt 夹在 50 ms 内，切后台回来不会瞬移半个场景
  let alive = true;
  let last = 0;
  let raf = 0;
  const step = (now) => {
    if (!alive) return;
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
    last = now;
    if (held.size) {
      let f = 0, r = 0, u = 0;
      if (held.has('w')) f += 1;
      if (held.has('s')) f -= 1;
      if (held.has('d')) r += 1;
      if (held.has('a')) r -= 1;
      if (held.has('q')) u += 1;
      if (held.has('e')) u -= 1;
      if (f || r || u) {
        const v = speed * (fast ? FAST_MUL : 1) * dt;
        off.addScaledVector(fwd, f * v)
           .addScaledVector(right, r * v)
           .addScaledVector(UP, u * v);
        clamp();
      }
    }
    raf = requestAnimationFrame(step);
  };
  raf = requestAnimationFrame(step);

  window.addEventListener('keydown', onDown);
  window.addEventListener('keyup', onUp);
  window.addEventListener('blur', onBlur);

  const sgn = (n) => (n >= 0 ? '+' : '−') + Math.abs(n).toFixed(2);

  /** 状态行：只在真的挪过的时候报具体数字，默认位就一行提示（别占地方） */
  const statusLine = () => {
    if (off.lengthSq() < 1e-8) {
      return '\n镜头：默认位（W/A/S/D 平移 · Q/E 升降 · Shift 快 · R 归零）';
    }
    const u = off.dot(UP);
    const horiz = off.clone().addScaledVector(UP, -u);
    return `\n镜头 dolly：前 ${sgn(horiz.dot(fwd))} / 右 ${sgn(horiz.dot(right))} / 上 ${sgn(u)} m` +
           '　（R 归零 · 不进 JSON）';
  };

  /** 面板里那条 note：纯说明，没有路径 → 不会被 collect() 导出 */
  const group = () => ({
    name: '观察镜头（不进 JSON）',
    items: [
      { type: 'note',
        text: 'W/A/S/D 平移（W = 初始默认朝向，固定轴，不跟转头）· Q/E 升降 · Shift 加速 · R 归零。\n' +
              '这套只挪「看」的位置：不写 CONFIG、不进 [复制 JSON]；「用户（镜头）」那组 eyeShift 滑条也一点不动。' },
    ],
  });

  return {
    offset: off,
    reset,
    statusLine,
    group,
    speed: (n) => {
      if (Number.isFinite(n) && n > 0) speed = n;
      return speed;
    },
    destroy: () => {
      alive = false;
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', onBlur);
      held.clear();
      off.set(0, 0, 0);        // 面板卸了就把镜头还回去，别留一个"看不见的偏移"在死后继续生效
    },
  };
}
