// 「街上走路的 NPC」调参台 —— 2026-11-21 **重写**（`?tune=walk`）。
//
// 为什么重写而不是接着改：上一版是围绕正弦步态 walk.js 的 40 个参数长出来的
// （步频/步幅/支撑占比/三段滚动/骨盆权威…），现在 motion 换成了真人片段 gait，
// 那些旋钮一个都不存在了；面板却还在按旧 schema 找字段 —— 表现为"打开了，但
// 要么找不到对象、要么拖什么都不动"。与其在旧骨架上打补丁，不如按现在真正
// 需要调的六件事重排。
//
// 这一版只做六件事（用户点名要的四件在最上面）：
//   ① 选人：走路的那几具（下拉框；换人整套重建）
//   ② 时间周期：cycle / 窗口 [a,b) / 淡入 / 淡出（附一条本轮进度条）
//   ③ 起点终点：两个**世界坐标**端点，拖完自动反解 yaw / path.length / path.dh
//   ④ 镜头：W/A/S/D 平移 + Q/E 升降 + Shift 加速 + R 归零（dev/view-dolly.js）
//   ⑤ 步态：片段 / 速度（0=自动，用实测支撑脚速度）/ 播放倍率 / 步幅偏好 /
//      前倾 / 摆臂 / 骨盆摆 / 低头 / 外八 / 起走混合（全部来自 gait.js 的 DEFAULTS）
//   ⑥ 导出：[复制 JSON] 出 props.json 那一条的片段（at / yaw / motion.params / motion.path）
//
// ★ 坐标系（复用 npc-place.js 那一套，别再自己推）：
//   地面是 ⊥ UP 的一个平面，UP·P = GD。所以「脚贴地」= h = 0，
//   at = U·u + V·v + UP·(GD + h)。u/v 是场景自己的两条地面轴（npcPlace.axes()）。
//   走路方向 fwd 已经投到 ⊥UP 的平面上，所以只要起点贴地，整条路天然贴地；
//   起点和终点**离地高度不同**时才用 path.dh（终点比起点高多少，米）。
//
// ★ 为什么"拖起点"要同时改三样东西：pr.at（数据）/ instance.baseOrigin（这一帧站哪）/
//   instance.fwd + uBasis（朝哪走）。三者缺一个，人就会"站在原地被新朝向推着斜走"。
//   这三样 npcPlace.place() 一次全写，所以本文件**只调它**，不自己写 uniform。
import * as THREE from 'three';
import { CONFIG } from '../core/config.js';
import { RIG } from '../gfx/lightrig.js';
import { gaitPack } from '../rig/gaitdb.js';
import { mountViewDolly } from './view-dolly.js';

const UP = new THREE.Vector3().fromArray(RIG.up || [0, -1, 0]).normalize();
const GD = RIG.ground ? RIG.ground.d : -1.1194034432406412;   // 地面：UP·P = GD

const _U = new THREE.Vector3(), _V = new THREE.Vector3();
/** 街道轴的朝向（度，u 的方向）与"两具起点相距"，只给面板显示用。 */
let _streetYaw = 0, _streetSpan = 0;

/**
 * ★ 2026-11-21 修：u/v 必须是**街道的**两条轴，不是摆位台（npcPlace）的那两条。
 *
 *   摆位台的 u/v 是**桌子**的轴（main.js 里 `_shiftDirW/_shiftFwdW`，桌面 yaw 44.5°），
 *   实测它和这条走廊的夹角是 **86°** —— 也就是说"u"基本是**横穿街道**的方向，
 *   拖 u 等于把人往墙上推（用户报的「乐骞那边的 uv 像是 xy 坐标」就是这个）。
 *   地面是个无限平面，所以推出去的人**依然贴地**，看起来就更像"坐标算错了"。
 *
 *   这里改成走廊自己的轴：
 *     u = 沿街（两具走路 NPC 起点连线 = 那条走廊的方向，+u 是 A→B）
 *     v = 横向右（cross(u, UP)，和 layout 里 right = cross(fwd, UP) 同一个顺序）
 *     h = 离地
 *   两具共用同一套（所以"拖 u"在两个人身上都表示"沿街挪"，与是谁无关）。
 */
function streetInto(ctx) {
  const recs = (ctx.layout.items || [])
    .filter((r) => r.isRig && r.pts && r.pr && r.pr.motion && r.pr.motion.path && r.instance);
  // ① 走廊 = 最远的一对起点（现在就是乐骞 ↔ 黑蓝）
  let best = null, bestLen = -1;
  for (let i = 0; i < recs.length; i++) {
    for (let j = i + 1; j < recs.length; j++) {
      const d = recs[j].instance.baseOrigin.clone().sub(recs[i].instance.baseOrigin);
      d.addScaledVector(UP, -d.dot(UP));
      if (d.length() > bestLen) { bestLen = d.length(); best = d; }
    }
  }
  if (best && bestLen > 0.5) {
    _U.copy(best).normalize();
  } else if (recs.length) {
    // ② 只有一具：用它自己的前进方向（`instance.fwd` 已经投到 ⊥UP 平面上）
    _U.copy(recs[0].instance.fwd);
    _U.addScaledVector(UP, -_U.dot(UP)).normalize();
  } else {
    _U.fromArray(RIG.right || [1, 0, 0]).normalize();
  }
  _V.crossVectors(_U, UP).normalize();
  _streetYaw = ((Math.atan2(_U.x, _U.z) * 180 / Math.PI) + 360) % 360;
  _streetSpan = Math.max(0, bestLen);
  return { u: _U, v: _V, yaw: _streetYaw, span: _streetSpan };
}

/** 世界点 → 贴地高度（米，0 = 脚在地面上）。 */
const hOf = (P) => P.dot(UP) - GD;

/** (u, v, h) → 世界点。h = 0 落在地面平面上。 */
function atOf(u, v, h) {
  return new THREE.Vector3()
    .addScaledVector(_U, u).addScaledVector(_V, v).addScaledVector(UP, GD + (h || 0));
}

/** 世界点 → (u, v, h)（绝对，用于状态行对账）。 */
function uvhOf(P) {
  return { u: P.dot(_U), v: P.dot(_V), h: hOf(P) };
}

/** 世界方向 → props 的 yaw（度）。反解 basisFromYaw：u0 = (sin a, 0, cos a)。 */
function yawOfDir(f) {
  const g = f.clone().addScaledVector(UP, -f.dot(UP));
  if (g.lengthSq() < 1e-12) return 0;
  g.normalize();
  const u0 = g.clone().addScaledVector(UP, -g.y / (UP.y || -1));
  return ((Math.atan2(u0.x, u0.z) * 180 / Math.PI) + 360) % 360;
}

const fmt = (v, n = 2) => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(n);
const num = (v, n = 2) => (Number.isFinite(v) ? v.toFixed(n) : '—');

const CSS = `
#wk{position:fixed;right:10px;top:10px;width:318px;max-height:calc(100vh - 20px);
  overflow-y:auto;z-index:61;background:rgba(10,12,14,.95);color:#cfd6d3;
  border:1px solid #2a3138;border-radius:4px;padding:8px 10px 10px;
  font:12px/1.45 Consolas,"Microsoft YaHei",monospace;user-select:none}
#wk.collapsed{max-height:none;overflow:visible}#wk.collapsed .body{display:none}
#wk .head{display:flex;justify-content:space-between;align-items:center;cursor:pointer;
  color:#dfe;letter-spacing:.06em;position:sticky;top:-8px;z-index:2;
  background:rgba(10,12,14,.97);padding:2px 0}
#wk .head small{color:#7f8c8a;font-size:10px;letter-spacing:0}
#wk h4{margin:9px 0 3px;font-size:11px;color:#7f8c8a;letter-spacing:.08em;font-weight:400;
  border-top:1px solid #232a30;padding-top:7px}#wk h4:first-of-type{border-top:none;padding-top:2px}
#wk .row{display:flex;align-items:center;gap:6px;margin:2px 0}
#wk .row label{flex:0 0 86px;color:#9aa8a5;font-size:11px;overflow:hidden;
  text-overflow:ellipsis;white-space:nowrap}
#wk .row input[type=range]{flex:1;height:14px;min-width:56px}
#wk .row input[type=range]:disabled{opacity:.35}
#wk .row .v{flex:0 0 54px;text-align:right;color:#e8f0ec;font-size:11px}
#wk select{width:100%;height:20px;background:#0d1114;color:#e8f0ec;border:1px solid #2a3138;
  border-radius:3px;font:11px Consolas,"Microsoft YaHei",monospace;padding:0 3px;margin:2px 0}
#wk .note{color:#8f9a97;font-size:10px;line-height:1.5;margin:3px 0}
#wk .bar{position:relative;height:9px;background:#141a1e;border:1px solid #232a30;
  border-radius:2px;margin:5px 0 3px;overflow:hidden}
#wk .bar i{position:absolute;top:0;bottom:0;background:#2f5d43}
#wk .bar b{position:absolute;top:0;bottom:0;width:2px;background:#e8b96a}
#wk .stat{color:#9fb;font-size:11px;white-space:pre-line;margin:6px 0 0;
  border-top:1px solid #232a30;padding-top:6px}
#wk .stat b{color:#fff;font-weight:400}
#wk .warn{color:#e8b96a}
#wk button{background:#1b2228;color:#cfe;border:1px solid #303a42;border-radius:3px;
  padding:3px 7px;margin:5px 5px 0 0;font:11px Consolas,monospace;cursor:pointer}
#wk button:hover{background:#243039}#wk button.on{background:#243039;border-color:#4a5a66}
#wk textarea{width:100%;height:84px;margin-top:5px;background:#0d1114;color:#bcd;
  border:1px solid #2a3138;border-radius:3px;font:10px/1.4 Consolas,monospace;
  resize:vertical;box-sizing:border-box}
`;

/** 一个滑条控件。返回 {sync}，sync 把宿主里的当前值刷回 DOM（换人/重置后用）。 */
function slider(parent, o) {
  const row = document.createElement('div'); row.className = 'row';
  const lab = document.createElement('label'); lab.textContent = o.label;
  if (o.title) lab.title = o.title;
  const inp = document.createElement('input');
  inp.type = 'range'; inp.min = o.min; inp.max = o.max; inp.step = o.step;
  const val = document.createElement('span'); val.className = 'v';
  const show = (v) => (o.fmt ? o.fmt(v) : v.toFixed(o.step < 0.01 ? 3 : 2));
  inp.addEventListener('input', () => { val.textContent = show(+inp.value); o.set(+inp.value); });
  inp.addEventListener('change', () => o.set(+inp.value, true));
  row.append(lab, inp, val); parent.appendChild(row);
  const sync = () => {
    const v = o.get();
    if (document.activeElement !== inp) inp.value = v;
    val.textContent = show(v);
  };
  sync();
  return { inp, sync };
}

export function mountWalkTune(ctx) {
  const { layout, look, view } = ctx;
  if (typeof document === 'undefined' || !layout) return null;

  /** 走路的 NPC（有骨架 + 有 path）：只有这些才有"走到哪"的概念 */
  const walkRecs = () => (layout.items || [])
    .filter((r) => r.isRig && r.pts && r.pr && r.pr.motion && r.pr.motion.path);

  // 街道轴要在 walkRecs 之后才能算（它读的是两具 NPC 的起点）—— 见 streetInto 的头注释
  streetInto(ctx);

  const S = {
    sel: null,
    base: null,             // 打开时的两个端点（世界坐标）+ 当时的值
    start: { u: 0, v: 0, h: 0 },
    end: { u: 0, v: 0, h: 0 },
    paused: false,
  };

  const rec = () => walkRecs().find((r) => r.pr.id === S.sel) || null;
  const inst = () => { const r = rec(); return r && r.instance; };
  const path = () => { const r = rec(); return r && r.pr.motion.path; };

  // ---------------------------------------------------------------- DOM
  document.head.insertAdjacentHTML('beforeend', `<style>${CSS}</style>`);
  const el = document.createElement('div');
  el.id = 'wk';
  el.innerHTML = `<div class="head"><span>走路 NPC</span><small id="wk-fps">–</small></div>
    <div class="body"></div>`;
  document.body.appendChild(el);
  const body = el.querySelector('.body');
  el.querySelector('.head').addEventListener('click', () => el.classList.toggle('collapsed'));

  const sec = (title) => {
    const h = document.createElement('h4'); h.textContent = title; body.appendChild(h);
    return h;
  };
  const note = (t) => { const d = document.createElement('div'); d.className = 'note'; d.textContent = t; body.appendChild(d); return d; };
  const button = (label, fn, parent = body) => {
    const b = document.createElement('button'); b.textContent = label;
    b.addEventListener('click', fn); (parent || body).appendChild(b); return b;
  };

  const syncers = [];
  const sync = () => { for (const s of syncers) s.sync(); };

  // ---------------------------------------------------------------- ① 对象
  sec('对象');
  const selEl = document.createElement('select');
  body.appendChild(selEl);
  selEl.addEventListener('change', () => select(selEl.value));

  // ---------------------------------------------------------------- ② 时间
  sec('时间周期');
  const bar = document.createElement('div'); bar.className = 'bar';
  const barWin = document.createElement('i'), barNow = document.createElement('b');
  bar.append(barWin, barNow); body.appendChild(bar);
  const timeInfo = document.createElement('div'); timeInfo.className = 'note';
  body.appendChild(timeInfo);

  // ★ 周期是**全局**的：两具走路 NPC 必须同一个 cycle，否则"时间错位"这个前提就不成立
  //   （各自的窗口是同一轮里的区间，轮长不同 = 两者的绝对时间会缓慢错开，迟早同时在线）。
  //   所以这一条没有"分人"的版本：拖一次改所有人，拖完把窗口夹进新的轮长。
  syncers.push(slider(body, {
    label: '共用周期', min: 4, max: 90, step: 0.5,
    get: () => sharedCycle(),
    set: (v, commit) => { setSharedCycle(v); if (commit) refreshExport(); },
    fmt: (v) => v.toFixed(1) + ' s',
    title: '所有走路 NPC 共用的轮长。两具靠"时间错位"共用一条走廊，轮长不一致就迟早撞上。',
  }));
  const winNote = document.createElement('div'); winNote.className = 'note';
  body.appendChild(winNote);
  syncers.push(slider(body, {
    label: '窗口起 a', min: 0, max: 60, step: 0.5,
    get: () => (Array.isArray(path() && path().win) ? path().win[0] : 0),
    set: (v, commit) => { const P = path(); if (P) { P.win = [v, Math.max(v + 0.5, P.win ? P.win[1] : v + 11)]; if (commit) refreshExport(); } },
    fmt: (v) => v.toFixed(1) + ' s',
    title: '本轮里这具"该出现"的起点。窗外隐身 + 不提交绘制。',
  }));
  syncers.push(slider(body, {
    label: '窗口止 b', min: 0.5, max: 60, step: 0.5,
    get: () => (Array.isArray(path() && path().win) ? path().win[1] : 22),
    set: (v, commit) => { const P = path(); if (P) { const a = Array.isArray(P.win) ? P.win[0] : 0; P.win = [Math.min(a, v - 0.5), v]; if (commit) refreshExport(); } },
    fmt: (v) => v.toFixed(1) + ' s',
  }));
  syncers.push(slider(body, {
    label: '停步 stop', min: 0, max: 3, step: 0.05,
    get: () => {
      const P0 = path(); if (!P0) return 0;
      if (P0.stop != null) return P0.stop;
      const i = inst();
      return i && i.motion && i.motion.stopDuration ? +i.motion.stopDuration(i.speed || 1).toFixed(2) : 1.7;
    },
    set: (v, commit) => { const P0 = path(); if (P0) { P0.stop = v; if (commit) refreshExport(); } },
    fmt: (v) => (v <= 0.01 ? '关' : v.toFixed(2) + ' s'),
    title: '到终点前留出的停步时长（0 = 直接淡出）。不手动设时 = 停步片段自己的长度。' +
           '减速是 smoothstep，走的距离正好是 v·T/2，所以他停在 path.length 上。',
  }));
  {
    const row = document.createElement('div');
    button('停步时长=自动', () => { const P0 = path(); if (P0) { delete P0.stop; sync(); refreshExport(); } }, row);
    body.appendChild(row);
  }
  syncers.push(slider(body, {
    label: '淡入 fadeIn', min: 0, max: 4, step: 0.05,
    get: () => (path() && path().fadeIn != null ? path().fadeIn : 1.2),
    set: (v, commit) => { const P = path(); if (P) { P.fadeIn = v; if (commit) refreshExport(); } },
    fmt: (v) => v.toFixed(2) + ' s',
    title: '逐点溶解的时长（smoothstep，两端导数为 0）。',
  }));
  syncers.push(slider(body, {
    label: '淡出 fadeOut', min: 0, max: 4, step: 0.05,
    get: () => (path() && path().fadeOut != null ? path().fadeOut : 1.2),
    set: (v, commit) => { const P = path(); if (P) { P.fadeOut = v; if (commit) refreshExport(); } },
    fmt: (v) => v.toFixed(2) + ' s',
  }));
  {
    const row = document.createElement('div');
    button('⏮ 回到本轮开头', () => restartCycle(true), row);
    const b = button('⏸ 暂停', () => { S.paused = !S.paused; if (inst()) inst().paused = S.paused; b.classList.toggle('on', S.paused); b.textContent = S.paused ? '▶ 继续' : '⏸ 暂停'; }, row);
    body.appendChild(row);
  }

  // ---------------------------------------------------------------- ③ 起终点
  sec('起点 / 终点（街道 u/v，拖完反解 yaw / 长度 / 落差）');
  const axesNote = note('');
  note('u = 沿街（+ 是走廊 A→B 那一头），v = 街道横向（+ 是右边），h = 离地高度。' +
       '起点决定"从哪儿开始走"，终点决定"朝哪走、走多远"，所以拖终点 = 同时改朝向和长度。' +
       '两具共用同一套街道轴 —— 和世界 x/y 无关，拖 u 就是沿街走。');
  const startRow = document.createElement('div'); body.appendChild(startRow);
  const endRow = document.createElement('div'); body.appendChild(endRow);
  const mk = (parent, which, k, label, min, max, step) =>
    syncers.push(slider(parent, {
      label, min, max, step,
      get: () => S[which][k],
      set: (v, commit) => { S[which][k] = v; applyPath(); if (commit) refreshExport(); },
      fmt: (v) => fmt(v, 2) + ' m',
    }));
  mk(startRow, 'start', 'u', '起点 u', -6, 6, 0.01);
  mk(startRow, 'start', 'v', '起点 v', -6, 6, 0.01);
  mk(startRow, 'start', 'h', '起点 h', -0.5, 2, 0.01);
  mk(endRow, 'end', 'u', '终点 u', -6, 6, 0.01);
  mk(endRow, 'end', 'v', '终点 v', -6, 6, 0.01);
  mk(endRow, 'end', 'h', '终点 h', -0.5, 2, 0.01);
  {
    const row = document.createElement('div'); body.appendChild(row);
    button('起点贴地', () => { S.start.h = 0; applyPath(); sync(); }, row);
    button('终点贴地', () => { S.end.h = 0; applyPath(); sync(); }, row);
    button('⇄ 反向', () => swapEnds(), row);
    button('对准这具', () => aim(), row);
    button('归零', () => { S.start = { u: 0, v: 0, h: 0 }; S.end = { u: 0, v: 0, h: 0 }; applyPath(); sync(); }, row);
    button('重算街道轴', () => { streetInto(ctx); reframe(); refreshAxesNote(); sync(); }, row);
  }

  // ---------------------------------------------------------------- ⑤ 步态
  sec('步态（真人片段）');
  const clipSel = document.createElement('select');
  body.appendChild(clipSel);
  clipSel.addEventListener('change', () => setParam('clip', clipSel.value, true));
  const env = document.createElement('div'); env.className = 'note'; body.appendChild(env);

  syncers.push(slider(body, {
    label: '速度 speed', min: 0, max: 2, step: 0.01,
    get: () => (P('speed') | 0),
    set: (v, commit) => { setParam('speed', v, commit); },
    fmt: (v) => (v <= 0 ? '自动' : v.toFixed(2) + ' m/s'),
    title: '0 = 自动：用"这具骨架实测的支撑脚速度"（步幅最大、最像真人）。'
         + '>0 是手动值：相位速率会跟着根速度一起变（effRate = speed/自动），所以**不会打滑**，'
         + '只是步频被拉快拉慢。',
  }));
  syncers.push(slider(body, {
    label: '旧·低通宽度', min: 0, max: 6, step: 0.1,
    get: () => (P('liftSmooth', 0.004) * 100),
    set: (v, c) => setParam('liftSmooth', +(v / 100).toFixed(4), c),
    fmt: (v) => v.toFixed(1) + '% 圈',
    title: '贴地相位表的基础低通宽度（一圈的百分之几）。这是「落地那一瞬间震一下」唯一的旋钮：\n'
         + '· 窄（0.4%）= 脚踩得实，但骨盆谷底还带着 V 形尖，峰加速度 4 m/s²（= 真人数值）\n'
         + '· 宽（1.5%）= 峰加速度降到 1.1 m/s²，但支撑脚会**悬空 14 mm**\n'
         + '见 motions/walk.js 头注释 ③ 与 README「贴地修正必须平滑」：这条曲线在触地处是尖的，'
         + '磨平就得接受脚比地面高一点。',
  }));
  syncers.push(slider(body, {
    label: '旧·回压宽度', min: 1, max: 8, step: 0.1,
    get: () => (P('liftDip', 0.018) * 100),
    set: (v, c) => setParam('liftDip', +(v / 100).toFixed(4), c),
    fmt: (v) => v.toFixed(1) + '% 圈',
    title: '把「被磨低的那部分」加回去用的核宽度。加宽 = 身体被**提前**托起来（柔），'
         + '收窄 = 更贴几何（硬）。改完立刻看得见，不用重烘。',
  }));
  syncers.push(slider(body, {
    label: '播放倍率', min: 0.4, max: 1.6, step: 0.01,
    get: () => P('rate', 1), set: (v, c) => setParam('rate', v, c),
    fmt: (v) => '×' + v.toFixed(2),
    title: '乘在速度上的第二个倍率（sp = 速度 × rate）。日常调速度请用上面那一条，这条留着做对比。',
  }));
  {
    // 注意方向：**不是**运行期拿 speed 去反推，而是这一刻算出目标速度写进 speed —— 
    // 之后仍由 gait 的 sp/effRate 保证脚不打滑。所以它只是"替你算一下，省得手调"。
    const row = document.createElement('div'); body.appendChild(row);
    button('按窗口配速', () => {
      const r = rec(); if (!r) return;
      const P0 = r.pr.motion.path;
      const winLen = Array.isArray(P0.win) ? P0.win[1] - P0.win[0] : (P0.cycle || 0);
      const T = Math.max(0.5, winLen - (P0.fadeOut ?? 1.2));
      const v = Math.round(((P0.length || 0) / T) * 100) / 100;
      setParam('speed', v, true);
      sync();
    }, row);
    button('回到自动速度', () => { setParam('speed', 0, true); sync(); }, row);
    const cd = document.createElement('span');
    cd.className = 'note';
    row.appendChild(cd);
    syncers.push({ sync: () => {
      const i = inst(), r = rec();
      if (!i || !r) return;
      const s = i.speed || 0;
      const clip = gaitPack() && gaitPack().clips && gaitPack().clips[P('clip', '')];
      const cad = clip && clip.cadence && s > 0 ? (clip.cadence * s / Math.max(0.05, (clip.naturalSpeed || s))) : 0;
      cd.textContent = cad ? `→ ${cad.toFixed(0)} 步/分` : '';
    } });
  }
  syncers.push(slider(body, {
    label: '步幅偏好', min: 0.6, max: 1.6, step: 0.01,
    get: () => P('strideBias', 1), set: (v, c) => setParam('strideBias', v, c),
    fmt: (v) => v.toFixed(2),
    title: '>1 步幅更大、步频更慢（总速度不变）。',
  }));
  syncers.push(slider(body, {
    label: '前倾 lean', min: -10, max: 25, step: 0.5,
    get: () => P('lean', 0), set: (v, c) => setParam('lean', v, c),
    fmt: (v) => v.toFixed(1) + '°',
  }));
  syncers.push(slider(body, {
    label: '摆臂', min: 0, max: 2, step: 0.02,
    get: () => P('armSwingAmp', 1), set: (v, c) => setParam('armSwingAmp', v, c),
    fmt: (v) => '×' + v.toFixed(2),
  }));
  syncers.push(slider(body, {
    label: '骨盆摆', min: 0, max: 15, step: 0.5,
    get: () => P('sway', 0), set: (v, c) => setParam('sway', v, c),
    fmt: (v) => v.toFixed(1) + '°',
  }));
  syncers.push(slider(body, {
    label: '低头', min: -10, max: 30, step: 0.5,
    get: () => P('headDown', 0), set: (v, c) => setParam('headDown', v, c),
    fmt: (v) => v.toFixed(1) + '°',
  }));
  syncers.push(slider(body, {
    label: '外八', min: -10, max: 25, step: 0.5,
    get: () => P('toeOut', 0), set: (v, c) => setParam('toeOut', v, c),
    fmt: (v) => v.toFixed(1) + '°',
  }));
  syncers.push(slider(body, {
    label: '起走混合', min: 0, max: 1.5, step: 0.02,
    get: () => P('blend', 0.3), set: (v, c) => setParam('blend', v, c),
    fmt: (v) => v.toFixed(2) + ' s',
    title: '从 rest 混进步态用多久。混合期间不推位移（否则"姿势没动、人已滑出半米"）。',
  }));
  {
    const n = document.createElement('div'); n.className = 'note';
    n.textContent = '── 贴地 / 膝盖（现在的这一套）──';
    body.appendChild(n);
  }
  // 贴地的两个预算（第三版）：身体多平滑 vs 脚多贴地，这一对旋钮就是那条权衡曲线。
  // 拖完要重建相位表 —— 参数进了 _liftSigOf，下一次 apply 会自动重建，但重建要摆 128 次姿势，
  // 放在拖动过程中会卡，所以这里只在松手（change）时把表作废。
  syncers.push(slider(body, {
    label: '贴地平滑', min: 0.005, max: 0.12, step: 0.005,
    get: () => P('liftSmooth2', 0.02),
    set: (v, commit) => { setParam('liftSmooth2', v, commit); if (commit) dropLiftTab(); },
    fmt: (v) => (v * 100).toFixed(1) + '% 圈',
    title: '相位表的平滑窗口（整圈比例）。越大身体越顺，代价是脚最多悬空 liftHover 那么多。',
  }));
  syncers.push(slider(body, {
    label: '允许悬空', min: 0, max: 0.04, step: 0.001,
    get: () => P('liftHover', 0.006),
    set: (v, commit) => { setParam('liftHover', v, commit); if (commit) dropLiftTab(); },
    fmt: (v) => (v * 1000).toFixed(1) + ' mm',
    title: '脚最多离地多少（换身体不被尖峰顶起来）。0 = 脚绝对贴地，但身体会跟着片段的尖峰跳。',
  }));
  syncers.push(slider(body, {
    label: '允许穿地', min: 0, max: 0.02, step: 0.001,
    get: () => P('liftSink', 0.004),
    set: (v, commit) => { setParam('liftSink', v, commit); if (commit) dropLiftTab(); },
    fmt: (v) => (v * 1000).toFixed(1) + ' mm',
    title: '脚最多陷进地面多少。几毫米穿地在夜里看不出来，比"身体被顶起来 3 cm"便宜得多。',
  }));
  {
    const row = document.createElement('div'); body.appendChild(row);
    button('重建贴地相位表', () => { dropLiftTab(); sync(); }, row);
  }
  syncers.push(slider(body, {
    label: '膝盖吸收', min: 0, max: 1, step: 0.01,
    get: () => P('kneeSoak', 0),
    set: (v, commit) => { setParam('kneeSoak', v, commit); if (commit) dropLiftTab(); },
    fmt: (v) => (v * 100).toFixed(0) + '%',
    title: '骨盆的起伏交给膝盖多少。0 = 全靠骨盆（身体跟着脚上下窜）；1 = 骨盆尽量平、膝盖只做伸。\n'
         + '下面那条站直（支撑腿）就是让骨盆再抬一点、把着地腿伸直的偏置：想要落地腿更直就拖它。',
  }));
  syncers.push(slider(body, {
    label: '站直（支撑腿）', min: 0, max: 0.03, step: 0.001,
    get: () => P('kneeStraight', 0),
    set: (v, commit) => { setParam('kneeStraight', v, commit); if (commit) dropLiftTab(); },
    fmt: (v) => (v * 1000).toFixed(0) + ' mm',
    title: '支撑腿额外站直多少：骨盆多抬这么多，膝盖随之伸直（IK 到腿长上限就不再抬）。0 = 不干预。',
  }));
  syncers.push(slider(body, {
    label: '腿长上限', min: 0.9, max: 1.0, step: 0.005,
    get: () => P('kneeSoakReach', 0.985),
    set: (v, commit) => { setParam('kneeSoakReach', v, commit); if (commit) dropLiftTab(); },
    fmt: (v) => (v * 100).toFixed(1) + '%',
    title: '两骨 IK 允许的腿长比例。1.0 = 允许完全伸直（可能"锁死"）；0.985 = 留 1.5% 余量。',
  }));
  syncers.push(slider(body, {
    label: '吸收宽度', min: 0.005, max: 0.08, step: 0.005,
    get: () => P('kneeSoakBand', 0.02),
    set: (v, commit) => { setParam('kneeSoakBand', v, commit); if (commit) dropLiftTab(); },
    fmt: (v) => (v * 100).toFixed(1) + '% 圈',
    title: '那条"平曲线"的宽度。越大，落地那一下的凹陷被抬得越平（膝盖伸得越多）。',
  }));
  {
    const row = document.createElement('div'); body.appendChild(row);
    const b = button('逐帧贴地：开', () => {
      const on = !(P('groundRef', 1) > 0);
      setParam('groundRef', on ? 1 : 0);
      b.textContent = '逐帧贴地：' + (on ? '开' : '关');
      b.classList.toggle('on', on);
    }, row);
    b.classList.toggle('on', P('groundRef', 1) > 0);
    const lb = button('脚锁：关', () => {
      const on = !(P('footLock', 0) > 0);
      setParam('footLock', on ? 1 : 0);
      lb.textContent = '脚锁：' + (on ? '开' : '关');
      lb.classList.toggle('on', on);
    }, row);
    lb.classList.toggle('on', P('footLock', 0) > 0);
    button('重走一趟', () => { if (inst()) { inst().paused = false; S.paused = false; restartCycle(true); } }, row);
  }

  // ---------------------------------------------------------------- 路过停顿
  sec('路过停顿（走到某具 NPC 旁边停一下，停完接着走）');
  const pauseNote = document.createElement('div'); pauseNote.className = 'note'; body.appendChild(pauseNote);
  {
    // 触发模式：随机（正常）/ 必停 / 不停 —— 后两个只改运行期，不写数据
    const row = document.createElement('div'); body.appendChild(row);
    const lab = document.createElement('label'); lab.textContent = '触发';
    lab.style.cssText = 'flex:0 0 46px;color:#9aa8a5;font-size:11px';
    const sel = document.createElement('select'); sel.style.cssText = 'flex:1;height:20px';
    for (const [v, t] of [['', '随机（每趟掷骰）'], ['always', '必停（每一趟）'], ['never', '不停']]) {
      const o = document.createElement('option'); o.value = v; o.textContent = t; sel.appendChild(o);
    }
    sel.addEventListener('change', () => {
      const i = inst(); if (!i) return;
      i.pauseOverride = sel.value || undefined;
      i.pauseArmed = i._rollPause(i.winInfo().wid);   // 立刻重掷，不用等下一轮
      i.pauseDone = false;
      sync();
    });
    row.append(lab, sel);
    syncers.push({ sync: () => {
      const i = inst();
      if (document.activeElement !== sel) sel.value = i && i.pauseOverride ? i.pauseOverride : '';
      const pc = rec() && rec().pr.motion.pause;
      pauseNote.textContent = pc
        ? `停点 ${pc.at != null ? pc.at.toFixed(2) + ' m' : '（未解析）'}`
          + (pc.lateral != null ? `　距 ${pc.near} 侧向 ${pc.lateral.toFixed(2)} m` : '')
          + (i ? `　骰子 ${(i.pauseRoll ?? 1).toFixed(2)} / 概率 ${(Number.isFinite(+i.pauseOverride) ? +i.pauseOverride : (pc.chance ?? 0.3)).toFixed(2)}` : '')
          + (i && i.pauseArmed ? '　→ 本趟会停' : '　→ 本趟不停')
        : '这一具没有配置 pause（props 里 motion.pause）';
    } });
  }
  syncers.push(slider(body, {
    label: '停顿概率', min: 0, max: 1, step: 0.01,
    get: () => { const pc = rec() && rec().pr.motion.pause; return pc ? (pc.chance ?? 0.3) : 0; },
    set: (v, commit) => {
      const pc = rec() && rec().pr.motion.pause; if (!pc) return;
      pc.chance = v;
      const i = inst();
      if (i && !i.pauseOverride) i.pauseArmed = i._rollPause(i.winInfo().wid);
      sync();
      if (commit) refreshExport();
    },
    fmt: (v) => Math.round(v * 100) + '%',
  }));
  syncers.push(slider(body, {
    label: '看后延迟', min: 0, max: 2, step: 0.05,
    get: () => { const pc = rec() && rec().pr.motion.pause; return pc ? (pc.afterGaze ?? 0.5) : 0; },
    set: (v, commit) => { const pc = rec() && rec().pr.motion.pause; if (pc) { pc.afterGaze = v; if (commit) refreshExport(); } },
    fmt: (v) => v.toFixed(2) + ' s',
    title: '注视线开始之后多少秒开始减速（\u003c0 = 关，改用"沿路距离"触发）。'
         + '注视线在 2.7 m 外就开了，所以这个数越大，他站得离目标越近。',
  }));
  syncers.push(slider(body, {
    label: '驻足 dwell', min: 0, max: 2.5, step: 0.05,
    get: () => { const pc = rec() && rec().pr.motion.pause; return pc ? (pc.dwell ?? 1.0) : 0; },
    set: (v, commit) => { const pc = rec() && rec().pr.motion.pause; if (pc) { pc.dwell = v; if (commit) refreshExport(); } },
    fmt: (v) => v.toFixed(2) + ' s',
    title: '站住的时长。减速/加速各损失一半时间，总占用 = dwell + (decel+accel)/2。',
  }));
  syncers.push(slider(body, {
    label: '再起步 accel', min: 0.2, max: 2, step: 0.05,
    get: () => { const pc = rec() && rec().pr.motion.pause; return pc ? (pc.accel ?? 0.7) : 0; },
    set: (v, commit) => { const pc = rec() && rec().pr.motion.pause; if (pc) { pc.accel = v; if (commit) refreshExport(); } },
    fmt: (v) => v.toFixed(2) + ' s',
    title: '从站定混回步态、速度 0→v 的时长。起步那一帧会把相位对齐到最近的触地帧。',
  }));

  // ---------------------------------------------------------------- ⑥ 窗口 / 事件（聆听驱动）
  // 「她什么时候出现、站多久、什么时候抬头」——这一组只对**有 cue 的人**（橙袄姑娘）有意义。
  // 数据全部读写 props 那一条本身（pr.motion.cue / .stand / .pause.hold / .pause.lookAt），
  // 所以面板上拖完，导出的 JSON 就是可直接粘回 props.json 的那一份。
  sec('窗口 / 事件（聆听驱动）');
  const evNote = document.createElement('div'); evNote.className = 'note'; body.appendChild(evNote);
  {
    const row = document.createElement('div'); body.appendChild(row);
    button('① 第1段听完', () => { const w = window.__walkIn; if (w) w.simulate('auntie-1', 'end'); evTick(); }, row);
    button('② 第2段开始', () => { const w = window.__walkIn; if (w) w.simulate('auntie-2', 'start'); evTick(); }, row);
    button('③ 第2段结束', () => { const w = window.__walkIn; if (w) w.simulate('auntie-2', 'end'); evTick(); }, row);
  }
  button('把她放回"还没出现"', () => {
    const i = inst(); if (!i) return;
    i.walkInAt = null; i.state = 'wait'; i.fade = 0; i.travel = 0;
    i.holdDone = false; i.holdT = 0; i.holdReleaseAt = null; i.headLookWant = 0;
    i.standing = false; i.gone = false; i._headW = 0; i._standW = 0;
    i.resetPath();
    evTick();
  });
  const evStat = document.createElement('div'); evStat.className = 'note'; body.appendChild(evStat);

  const MOT = () => (rec() && rec().pr.motion) || null;
  /** 只读：**绝不创建**。给其它走路 NPC 建出一个空 cue 会让它们被当成"事件驱动"，轮长就丢了。 */
  const peek = (key, parentKey) => {
    const m = MOT(); if (!m) return null;
    const p = parentKey ? m[parentKey] : m;
    if (!p || typeof p !== 'object') return null;
    const o = p[key];
    return (o && typeof o === 'object') ? o : null;
  };
  /** 写：缺就建。 */
  const make = (key, parentKey) => {
    const m = MOT(); if (!m) return null;
    const p = parentKey ? (m[parentKey] || (m[parentKey] = {})) : m;
    return p[key] || (p[key] = {});
  };
  const cueG = () => peek('cue'), cueM = () => make('cue');
  const standG = () => peek('stand'), standM = () => make('stand');
  const holdG = () => peek('hold', 'pause'), holdM = () => make('hold', 'pause');
  const lookG = () => peek('lookAt', 'pause'), lookM = () => make('lookAt', 'pause');
  const val = (o, k, d) => (o && Number.isFinite(o[k]) ? o[k] : d);
  /** 事件层的 scan() 把 after / releaseAfter 抄成了标量，改完要重扫一次才生效。 */
  const rescan = () => { const w = window.__walkIn; if (w && w.scan) w.scan(); };

  syncers.push(slider(body, {
    label: '出现延迟 after', min: 0, max: 5, step: 0.1,
    get: () => val(cueG(), 'after', 1.0),
    set: (v, c) => { const o = cueM(); if (!o) return; o.after = v; if (c) { rescan(); refreshExport(); } },
    fmt: (v) => v.toFixed(1) + ' s',
    title: '听完那一槽之后再过多久才淡入。0 = 一放完就出现。',
  }));
  syncers.push(slider(body, {
    label: '站窗·放行延时', min: 0, max: 3, step: 0.05,
    get: () => val(holdG(), 'releaseAfter', 0.8),
    set: (v, c) => { const o = holdM(); if (!o) return; o.releaseAfter = v; if (c) { rescan(); refreshExport(); } },
    fmt: (v) => v.toFixed(2) + ' s',
    title: '第 2 段放完 → 头回正 → 再等多久继续走。给 0 会一边回正一边起步。',
  }));
  syncers.push(slider(body, {
    label: '二段终点 length', min: 0.5, max: 25, step: 0.1,
    get: () => val(path() || {}, 'length', 7.5),
    set: (v, c) => { const P = path(); if (!P) return; P.length = v; if (c) refreshExport(); },
    fmt: (v) => v.toFixed(1) + ' m',
    title: '整条路的总长（= 第二个阶段的终点）：她从起点走这么远，然后淡出、不再出现。' +
           '方向由 at/yaw 定（平行店面），所以"设终点"实际上只是设这个数。',
  }));
  syncers.push(slider(body, {
    label: '发呆多久', min: 1, max: 20, step: 0.5,
    get: () => val(standG(), 'dazeSec', 7),
    set: (v, c) => { const o = standM(); if (!o) return; o.dazeSec = v; if (c) refreshExport(); },
    fmt: (v) => v.toFixed(1) + ' s',
    title: '站窗里"发呆"持续多久，然后才扭头张望一次。',
  }));
  syncers.push(slider(body, {
    label: '扭头角 lookRight', min: 0, max: 70, step: 1,
    get: () => val(standG(), 'lookRight', 42),
    set: (v, c) => { const o = standM(); if (!o) return; o.lookRight = v; if (c) refreshExport(); },
    fmt: (v) => v.toFixed(0) + '°',
    title: '张望那一下向**她的右手边**转多少度（正数 = 向右，内部自己取负）。',
  }));
  syncers.push(slider(body, {
    label: '扭头·停', min: 0.2, max: 6, step: 0.1,
    get: () => val(standG(), 'lookRightSec', 2.4),
    set: (v, c) => { const o = standM(); if (!o) return; o.lookRightSec = v; if (c) refreshExport(); },
    fmt: (v) => v.toFixed(1) + ' s',
  }));
  syncers.push(slider(body, {
    label: '扭头·转过去', min: 0.2, max: 3, step: 0.05,
    get: () => val(standG(), 'lookRightIn', 0.9),
    set: (v, c) => { const o = standM(); if (!o) return; o.lookRightIn = v; if (c) refreshExport(); },
    fmt: (v) => v.toFixed(2) + ' s',
  }));
  syncers.push(slider(body, {
    label: '扭头·转回来', min: 0.2, max: 3, step: 0.05,
    get: () => val(standG(), 'lookRightOut', 1.1),
    set: (v, c) => { const o = standM(); if (!o) return; o.lookRightOut = v; if (c) refreshExport(); },
    fmt: (v) => v.toFixed(2) + ' s',
  }));
  syncers.push(slider(body, {
    label: '呼吸 breath', min: 0, max: 3, step: 0.1,
    get: () => val(standG(), 'breath', 0.9),
    set: (v, c) => { const o = standM(); if (!o) return; o.breath = v; if (c) refreshExport(); },
    fmt: (v) => v.toFixed(1) + '°',
    title: '站着时的呼吸起伏（Spine 60% / Chest 40%）。0 = 一张静止的照片。',
  }));
  syncers.push(slider(body, {
    label: '抬头·偏移 up', min: -0.3, max: 0.6, step: 0.01,
    get: () => val(lookG(), 'up', 0),
    set: (v, c) => { const o = lookM(); if (!o) return; o.up = v; if (c) refreshExport(); },
    fmt: (v) => fmt(v, 2) + ' m',
    title: '瞄阿姨的头骨根部再往上多少米。0 = 正好看头（你要的"偏移改成 0"）。',
  }));
  syncers.push(slider(body, {
    label: '抬头·抬起', min: 0.1, max: 2, step: 0.05,
    get: () => val(lookG(), 'in', 0.5),
    set: (v, c) => { const o = lookM(); if (!o) return; o.in = v; if (c) refreshExport(); },
    fmt: (v) => v.toFixed(2) + ' s',
  }));
  syncers.push(slider(body, {
    label: '抬头·回正', min: 0.1, max: 2, step: 0.05,
    get: () => val(lookG(), 'out', 0.9),
    set: (v, c) => { const o = lookM(); if (!o) return; o.out = v; if (c) refreshExport(); },
    fmt: (v) => v.toFixed(2) + ' s',
  }));

  /** 这一组的状态行：演到哪一步了（"她还在等 / 在走 / 站着 / 抬头 / 走了 / 没了"） */
  function evTick() {
    const i = inst();
    const m = MOT();
    if (!i || !m) { evNote.textContent = '（先在上面选一具）'; evStat.textContent = ''; return; }
    if (!(m.cue && m.cue.onListen)) {
      evNote.textContent = '这一具不是事件驱动（path.cue）；这一组只对"等聆听事件"的人有用。';
      evStat.textContent = '';
      return;
    }
    const hd = i.headDbg || {};
    const wait = i.walkInAt == null ? '（还没被叫）'
      : (i.walkInAt - i.time > 0 ? `还有 ${(i.walkInAt - i.time).toFixed(2)} s` : '到点了');
    const step = i.gone ? '演完，不再出现'
      : (i.state === 'wait' ? `隐身等出现 ${wait}`
        : (i.state === 'in' ? '正在淡入'
          : (i.standing ? `站着（${(i.holdT || 0).toFixed(2)} s，发呆/张望）`
            : (i.state === 'pause' ? '在柜台前减速/再起步' : i.state))));
    evNote.textContent = `${i.state}　${step}　${i.holdDone ? '站窗已放行' : (i.holdReleaseAt != null ? `放行于 ${i.holdReleaseAt.toFixed(2)}s` : '站窗未放行')}`;
    evStat.textContent = `抬头权重 ${((i._headW || 0)).toFixed(2)}　头：转 ${num(hd.turn, 1)}° / 低 ${num(hd.pitch, 1)}°　站姿权重 ${num(hd.sw, 2)}`;
  }

  // ---------------------------------------------------------------- ⑦ 状态 / 导出
  const stat = document.createElement('div'); stat.className = 'stat'; body.appendChild(stat);
  const ta = document.createElement('textarea'); body.appendChild(ta);
  {
    const row = document.createElement('div'); body.appendChild(row);
    button('复制 JSON', () => {
      const s = exportJson();
      ta.value = s;
      try { navigator.clipboard.writeText(s); } catch { /* 无痕/无权限就不复制，textarea 里能手动抄 */ }
    }, row);
    button('打印到控制台', () => console.log('[walk] ' + exportJson()), row);
  }

  // ---------------------------------------------------------------- 逻辑
  function P(k, dflt) {
    const r = rec();
    const mo = r && r.instance && r.instance.motion;
    const v = mo && mo.p ? mo.p[k] : (r && r.pr.motion.params ? r.pr.motion.params[k] : undefined);
    return v === undefined || v === null ? dflt : v;
  }

  /** 参数写两处：数据源 pr.motion.params（导出用）+ 运行中的 motion.p（这一帧生效）。 */
  function setParam(k, v, commit) {
    const r = rec(); if (!r) return;
    r.pr.motion.params = r.pr.motion.params || {};
    r.pr.motion.params[k] = v;
    const mo = r.instance && r.instance.motion;
    if (mo) {
      if (!mo.p) mo.p = {};
      mo.p[k] = v;
      // 换片段：步态缓存（实测支撑脚速度）是按片段算的，不用清 —— 键就是片段名。
      if (k === 'speed' && v > 0) mo.p.speed = v;
    }
    if (commit) refreshExport();
  }

  /** 作废贴地/根速相位表：下一次 apply 会按新参数重建（摆 128 次姿势，别在拖动中调）。 */
  function dropLiftTab() {
    const r = rec(); const mo = r && r.instance && r.instance.motion;
    if (mo) { mo._liftOwner = null; mo._liftSig = ''; mo._rateTab = null; mo._liftTab = null; }
  }

  /** 两个端点 → 路径（yaw / length / dh）并落到画面上。 */
  function applyPath() {
    const r = rec(); if (!r || !S.base) return;
    // ★ 这里**不能**再读 npcPlace.axes()：那是桌子的轴（和走廊差 86°，见 streetInto），
    //   以前每次调用都把它抄回 _U/_V，等于把街道轴又覆盖掉了 —— 用户看到的"像 xy 坐标"
    //   就是这一行。街道轴只在建台 / reframe 时由 streetInto() 定一次。
    const s = atOf(S.base.start.u + S.start.u, S.base.start.v + S.start.v, S.base.start.h + S.start.h);
    const e = atOf(S.base.end.u + S.end.u, S.base.end.v + S.end.v, S.base.end.h + S.end.h);
    const d = e.clone().sub(s);
    const dh = d.dot(UP);
    const horiz = d.clone().addScaledVector(UP, -dh);
    const len = Math.max(0.05, horiz.length());
    const yaw = yawOfDir(horiz);
    // 三条一起写：数据（pr.at/pr.yaw）、这一帧站哪（baseOrigin）、朝哪走（fwd/uBasis）
    if (ctx.npcPlace && ctx.npcPlace.place) ctx.npcPlace.place(r.pr.id, s, yaw);
    else {
      r.pr.at = [s.x, s.y, s.z]; r.pr.yaw = yaw;
      if (r.instance) { r.instance.baseOrigin.copy(s); r.instance.origin.copy(s); }
    }
    r.pr.motion.path.length = +len.toFixed(4);
    r.pr.motion.path.dh = +dh.toFixed(4);
    if (r.instance) { r.instance.resetPath(); if (r.instance.state === 'wait') r.instance.fade = 0; }
    refreshAxesNote();      // 拖完顺手更新"这条路是不是还沿街"
    return r;
  }

  /** 所有走路 NPC 里最大的轮长（换台/开机时用它统一，免得把别人已经调好的窗口截短）。
   *  ★ 事件驱动的人（path.cue）**没有轮长**，不参与：她的窗口是"等玩家"等出来的。 */
  function sharedCycle() {
    let v = 0;
    for (const r of walkRecs()) {
      if (r.pr.motion.cue) continue;
      v = Math.max(v, Number(r.pr.motion.path.cycle) || 0);
    }
    return v || 22;
  }

  /** 强行把所有走路 NPC 的轮长设成同一个值，并把窗口夹进 [0, cycle]。
   *  理由：两具的窗口是**同一轮里的区间**，轮长不同 = 绝对时间会缓慢错开，
   *  迟早出现"两人同时在线上"——那正是这条走廊唯一约束不了的事（宽 0.6 m）。 */
  function setSharedCycle(v) {
    const cyc = Math.max(1, v);
    let changed = false;
    for (const r of walkRecs()) {
      const P = r.pr.motion.path;
      if (r.pr.motion.cue) continue;          // 事件驱动的人没有轮长/窗口，别给她加
      if (Math.abs((Number(P.cycle) || 0) - cyc) > 1e-9) changed = true;
      P.cycle = cyc;
      if (Array.isArray(P.win)) {
        const a = Math.max(0, Math.min(P.win[0], cyc - 0.5));
        const b = Math.max(a + 0.5, Math.min(P.win[1], cyc));
        if (Math.abs(a - P.win[0]) > 1e-9 || Math.abs(b - P.win[1]) > 1e-9) changed = true;
        P.win = [+a.toFixed(2), +b.toFixed(2)];
      }
    }
    // 轮长真的变了才重新对齐时间轴（没变就别打断正在跑的相位）
    if (changed) for (const r of walkRecs()) realign(r.instance);
    refreshWinNote();
    return cyc;
  }

  /** 把一具的时间轴归到本轮 t=0（和开机时同一套初始化，见 instance.initWindow）。 */
  function realign(i) {
    if (!i) return;
    i.time = 0;
    i.timer = 0;
    i._startedWin = undefined;
    i.state = 'wait';
    i.fade = 0;
    i.resetPath();
    if (i.initWindow) i.initWindow();
  }

  /** 窗口体检：重叠 / 空档，直接写在面板上（这是唯一会让人"撞上"或"街空着"的地方）。 */
  function refreshWinNote() {
    const list = walkRecs().map((r) => ({
      id: r.pr.id,
      ev: !!(r.pr.motion.cue && r.pr.motion.cue.onListen),
      win: Array.isArray(r.pr.motion.path.win) ? r.pr.motion.path.win : [0, 0],
    })).sort((a, b) => a.win[0] - b.win[0]);
    const cyc = sharedCycle();
    const evs = list.filter((o) => o.ev);
    const timed = list.filter((o) => !o.ev);
    const parts = timed.map((o) => `${o.id.replace(/^npc_|_01$/g, '')} [${o.win[0]}, ${o.win[1]})`);
    let bad = '';
    for (let k = 1; k < timed.length; k++) {
      const prev = timed[k - 1].win, cur = timed[k].win;
      if (cur[0] < prev[1] - 1e-6) bad += `　⚠ ${timed[k - 1].id} 与 ${timed[k].id} 窗口重叠（会撞上）`;
      else if (cur[0] - prev[1] > 1.0) bad += `　· 空档 ${(cur[0] - prev[1]).toFixed(1)} s（街上没人）`;
    }
    if (timed.length) {
      const last = timed[timed.length - 1].win;
      if (cyc - last[1] > 1.0) bad += `　· 尾部空档 ${(cyc - last[1]).toFixed(1)} s`;
    }
    const evText = evs.length
      ? `　｜ 事件驱动 ${evs.map((o) => o.id.replace(/^npc_|_01$/g, '') + '（等聆听）').join('、')}`
      : '';
    winNote.textContent = `轮长 ${cyc.toFixed(1)} s（全体共用）　${parts.join('　')}` + bad + evText;
  }

  /** 两个端点对调（反向走）：先按当前世界端点算好，再把基准换成它们。 */
  function swapEnds() {
    const r = rec(); if (!r) return;
    const s = atWorld('start'), e = atWorld('end');
    S.base = { start: uvhOf(e), end: uvhOf(s) };
    S.start = { u: 0, v: 0, h: 0 };
    S.end = { u: 0, v: 0, h: 0 };
    applyPath(); sync(); refreshExport();
  }

  function atWorld(which) {
    const b = S.base[which];
    return atOf(b.u + S[which].u, b.v + S[which].v, b.h + S[which].h);
  }

  /** 本轮回到 t=0 并重新对齐窗口。**所有人一起归零** —— 两具的相位是同一轮里的相对关系，
   *  只归零一具等于把它们错到同一个窗口里去。 */
  function restartCycle(reset) {
    for (const r of walkRecs()) {
      realign(r.instance);
      if (r.instance) r.instance.paused = S.paused;
    }
    if (reset) {
      S.paused = false;
      for (const r of walkRecs()) if (r.instance) r.instance.paused = false;
    }
    sync(); refreshExport();
  }

  /** 把镜头对准这具（人常常在画外） */
  function aim() {
    const r = rec(); if (!r || !look || !look.set || !view) return;
    const at = r.instance.origin.clone().addScaledVector(UP, 1.15);
    const d = at.sub(view.eye);
    const len = d.length() || 1;
    look.set(Math.atan2(d.x, d.z), -Math.asin(Math.max(-1, Math.min(1, d.y / len))));
  }

  function clipOptions() {
    const pack = gaitPack();
    clipSel.innerHTML = '';
    if (!pack) {
      const o = document.createElement('option');
      o.textContent = '（片段库没加载）'; o.value = P('clip', '');
      clipSel.appendChild(o); return;
    }
    const names = Object.keys(pack.clips).filter((n) => /walk/.test(n)).sort();
    for (const n of names) {
      const c = pack.clips[n];
      const o = document.createElement('option');
      o.value = n;
      o.textContent = `${n} · ${num(c.naturalSpeed, 2)} m/s · ${num(c.cadence, 0)} 步/分`;
      clipSel.appendChild(o);
    }
    const cur = String(P('clip', ''));
    if (cur && !names.includes(cur)) {
      const o = document.createElement('option'); o.value = cur; o.textContent = cur + '（不在库里）';
      clipSel.appendChild(o);
    }
    clipSel.value = cur;
    const c = pack.clips[clipSel.value];
    env.textContent = c
      ? `片段自身 ${num(c.naturalSpeed, 2)} m/s / ${num(c.cadence, 0)} 步/分；接缝 ${num(c.seamDeg, 1)}°`
      : '';
  }

  // 每帧（rAF）刷新状态行 + 时间条。面板关掉自动停。
  let rafId = 0, alive = true, fpsT = 0, fpsN = 0, fpsV = 0, evT = 0;
  const tick = (now) => {
    if (!alive) return;
    const i = inst(), P0 = path();
    if (i && P0) {
      const cyc = P0.cycle > 0 ? P0.cycle : 0;
      const win = Array.isArray(P0.win) ? P0.win : [0, cyc];
      if (cyc) {
        const t = ((i.time % cyc) + cyc) % cyc;
        barWin.style.left = (Math.max(0, Math.min(1, win[0] / cyc)) * 100) + '%';
        barWin.style.width = (Math.max(0, Math.min(1, (win[1] - win[0]) / cyc)) * 100) + '%';
        barNow.style.left = (Math.min(1, t / cyc) * 100) + '%';
        timeInfo.textContent = `本轮 t=${t.toFixed(2)} / ${cyc} s　窗口 [${win[0]}, ${win[1]})`;
      } else {
        barNow.style.left = '0%'; barWin.style.width = '100%';
        timeInfo.textContent = '（没有 cycle：走完淡出 → 等 pause → 淡入，无限循环）';
      }
      const s = i.speed || 0;
      const spd = s > 0 ? s.toFixed(2) + ' m/s' : '—';
      // 时间账：他走完这条路要多久、窗口给的时间够不够。
      // 速度**不是**由路程/窗口反算的（见文末"速度从哪来"），所以这两个数经常对不上 ——
      // 对不上就会出现"提前站定等窗口"或"走到一半被窗口掐掉"，这里直接把差值写出来。
      const winLen = Array.isArray(P0.win) ? P0.win[1] - P0.win[0] : (P0.cycle || 0);
      const walkT = s > 0.02 ? (P0.length || 0) / s : 0;
      const slack = winLen - walkT - (P0.fadeOut ?? 1.2);
      const budget = walkT > 0
        ? `\n走完 <b>${walkT.toFixed(2)}</b> s / 窗口 ${winLen.toFixed(2)} s　` +
          (slack >= 0
            ? `空街 <b>${slack.toFixed(2)}</b> s`
            : `<span class="warn">⚠ 窗口差 ${(-slack).toFixed(2)} s（会被掐断）</span>`)
        : '';
      stat.innerHTML =
        `<b>${i.state}</b>　fade <b>${(i.fade).toFixed(2)}</b>　速度 <b>${spd}</b>\n` +
        `行程 <b>${(i.travel).toFixed(2)}</b> / ${num(P0.length, 2)} m　` +
        `离地 <b>${num(hOf(i.origin), 3)}</b> m\n` +
        `at [${i.baseOrigin.toArray().map((v) => v.toFixed(3)).join(', ')}]　yaw ${num(S.base ? yawOfDir(i.fwd) : 0, 1)}°` +
        budget +
        (i.paused ? '\n<span class="warn">已暂停（P 继续）</span>' : '');
    }
    fpsN++;
    if (now - fpsT > 500) { fpsV = Math.round((fpsN * 1000) / (now - fpsT)); fpsN = 0; fpsT = now; }
    if (now - evT > 250) { evT = now; evTick(); }
    const fe = document.getElementById('wk-fps');
    if (fe) fe.textContent = fpsV + ' fps';
    rafId = requestAnimationFrame(tick);
  };

  /** 街道轴的说明行 + 这条路跟街道的偏差（轴本身只在建台 / 点「重算街道轴」时定，见 streetInto）。 */
  function refreshAxesNote() {
    if (!axesNote) return;
    // 这条路是不是"沿街"：路径方向与街道轴的夹角，取到 0° / 180° 的最小偏差。
    // >12° 就是"斜着穿墙走"，一眼能看出来，不用等画面。
    let warn = '';
    const r = rec();
    if (r && r.instance) {
      const d = yawOfDir(r.instance.fwd);
      const dev = Math.abs(((d - _streetYaw + 540) % 360) - 180);
      if (dev > 12) warn = `　⚠ 路径偏离街道 ${dev.toFixed(0)}°（斜穿）`;
    }
    axesNote.textContent =
      `街道轴：u = ${_streetYaw.toFixed(1)}°（沿走廊，两具起点相距 ${_streetSpan.toFixed(2)} m）· ` +
      `v = ${((_streetYaw + 90) % 360).toFixed(1)}°（横向右）` + warn;
  }

  function reframe() {
    const r = rec(); if (!r) return;
    const i = r.instance;
    // 基准 = 当前两个端点（世界坐标，拆成街道 u/v/h），滑条从 0 开始
    const s = i.baseOrigin.clone();
    const len = r.pr.motion.path.length ?? 4;
    const dh = r.pr.motion.path.dh ?? 0;
    const f = i.fwd.clone().multiplyScalar(len).addScaledVector(UP, dh);
    const e = s.clone().add(f);
    S.base = { start: uvhOf(s), end: uvhOf(e) };
    S.start = { u: 0, v: 0, h: 0 };
    S.end = { u: 0, v: 0, h: 0 };
    S.paused = !!i.paused;
  }

  function select(id) {
    const list = walkRecs();
    if (!list.length) {
      stat.innerHTML = '<span class="warn">场景里没有带 path 的蒙皮 NPC</span>';
      return;
    }
    S.sel = list.some((r) => r.pr.id === id) ? id : list[0].pr.id;
    selEl.innerHTML = '';
    for (const r of list) {
      const o = document.createElement('option');
      o.value = r.pr.id;
      o.textContent = `${r.pr.id}　${r.instance && r.instance.motion ? '· ' + r.instance.motion.name : ''}`;
      selEl.appendChild(o);
    }
    selEl.value = S.sel;
    try { localStorage.setItem('act2.walk.sel', S.sel); } catch { /* 无痕 */ }
    reframe();
    clipOptions();
    refreshWinNote();
    sync();
    refreshExport();
  }

  function exportJson() {
    const r = rec(); if (!r) return '{}';
    const p = r.pr.motion.params || {};
    const P0 = r.pr.motion.path || {};
    const o = {
      id: r.pr.id,
      at: (r.pr.at || []).map((v) => +(+v).toFixed(5)),
      yaw: +(Number(r.pr.yaw) || 0).toFixed(2),
      motion: {
        name: 'gait',
        params: {
          clip: p.clip,
          speed: +(p.speed || 0),
          rate: +(p.rate ?? 1),
          strideBias: +(p.strideBias ?? 1),
          lean: +(p.lean || 0),
          armSwingAmp: +(p.armSwingAmp ?? 1),
          sway: +(p.sway || 0),
          headDown: +(p.headDown || 0),
          toeOut: +(p.toeOut || 0),
          groundRef: +(p.groundRef ?? 1),
          blend: +(p.blend ?? 0.3),
          stopBlend: +(p.stopBlend ?? 0.25),
        },
        path: {
          length: +(P0.length ?? 4).toFixed(4),
          fadeOut: +(P0.fadeOut ?? 1.2),
          pause: +(P0.pause ?? 3),
          fadeIn: +(P0.fadeIn ?? 1.2),
          ...(P0.stop != null ? { stop: +(P0.stop).toFixed(2) } : {}),
          ...(P0.once ? { once: 1 } : {}),
          ...(P0.cycle ? { cycle: +(P0.cycle ?? 0) } : {}),
          ...(Array.isArray(P0.win) ? { win: P0.win.map((v) => +(+v).toFixed(2)) } : {}),
          ...(P0.dh ? { dh: +(P0.dh).toFixed(4) } : {}),
        },
        // 事件驱动的那些字段：原样带出来（面板上拖的就是它们）
        ...(r.pr.motion.cue ? { cue: { ...r.pr.motion.cue } } : {}),
        ...(r.pr.motion.stand ? { stand: { ...r.pr.motion.stand } } : {}),
        ...(r.pr.motion.pause ? {
          pause: {
            near: r.pr.motion.pause.near || '',
            chance: +(r.pr.motion.pause.chance ?? 0.3),
            ...(r.pr.motion.pause.afterGaze != null ? { afterGaze: +(r.pr.motion.pause.afterGaze).toFixed(2) } : {}),
            dwell: +(r.pr.motion.pause.dwell ?? 1.0),
            decel: +(r.pr.motion.pause.decel ?? 0),
            accel: +(r.pr.motion.pause.accel ?? 0.7),
            ...(r.pr.motion.pause.hold ? { hold: { ...r.pr.motion.pause.hold } } : {}),
            ...(r.pr.motion.pause.lookAt ? { lookAt: { ...r.pr.motion.pause.lookAt } } : {}),
          },
        } : {}),
      },
    };
    return JSON.stringify(o, null, 2);
  }
  function refreshExport() { if (document.activeElement !== ta) ta.value = exportJson(); }

  // ---- 观察镜头（WASD + QE + Shift + R）。和摆位台同一套，不进任何导出。
  const dolly = mountViewDolly({ view });
  // 调参时要能把人看全，把"只许在坐姿那点角度里看"的回拽临时关掉（面板卸了还原）。
  const lookCfg = CONFIG && CONFIG.look;
  const pullR0 = lookCfg ? lookCfg.pullR : undefined;
  if (lookCfg && pullR0) lookCfg.pullR = 0;

  // P 键暂停（手在滑条上时不用回面板顶端）
  const onKey = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (String(e.key).toLowerCase() !== 'p') return;
    const tag = e.target && e.target.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    S.paused = !S.paused;
    const i = inst(); if (i) i.paused = S.paused;
    refreshExport();
  };
  window.addEventListener('keydown', onKey);

  // 初始对象：?npc= > localStorage > 第一具
  const want = (ctx.qs && ctx.qs.get && (ctx.qs.get('npc') || ctx.qs.get('npcsel')))
    || (() => { try { return localStorage.getItem('act2.walk.sel'); } catch { return null; } })();
  // ★ 强行统一轮长：两具的窗口是同一轮里的区间，轮长不同迟早同时在线。
  //   取**最大值**（最少破坏：别人已经把窗口拖到 28 s 了，不该被压回 22）。
  streetInto(ctx);
  refreshAxesNote();
  setSharedCycle(sharedCycle());
  select(want || null);
  if (!ctx.qs || !ctx.qs.has('yaw')) aim();
  rafId = requestAnimationFrame(tick);

  return {
    get selected() { return S.sel; },
    select,
    sync,
    exportJson,
    restartCycle,
    applyPath,
    destroy() {
      alive = false;
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', onKey);
      if (dolly) dolly.destroy();
      if (lookCfg && pullR0) lookCfg.pullR = pullR0;
      el.remove();
    },
  };
}
