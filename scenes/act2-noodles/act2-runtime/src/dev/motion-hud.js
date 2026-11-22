// 动作状态标识（?hud=<id>；?tune=child 时自动附带）——「他现在到底在演什么」。
//
// 为什么需要它：
//   ① 三个动作的幅度是厘米级的，8 s 一段轮播 —— 人眼很难等到，等到了也可能正好没看；
//   ② 光看画面分不清两种完全不同的故障：
//        「没排到这一段 / 代码没跑」  和  「排到了、也做了，但幅度太小看不见」。
//      这两种要改的地方完全不同，猜是猜不出来的。
//
// 所以同时给两组数：
//   驱动值（beat）  —— motion 这一帧算出来的节奏曲线（lift/turn/pitch…）。
//                      它动了 = 「这一段在演」这件事已经发生。
//   实测值（cm/px） —— 骨头真的挪了多少：模型空间几厘米、**屏幕上几像素**。
//                      驱动动了而实测不动 ⇒ 问题在 IK / 骨骼名 / 姿态写回；
//                      两者都在动但 px 很小 ⇒ 就是幅度太小，该加大或换朝向。
//
// 读的是 motion.debugState()（motion 自己给的快照），不是私有字段 ——
// 以后换别的 motion 只要也实现 debugState()，这个 HUD 不用改就能用。
import * as THREE from 'three';

// 变体的中文名 / 颜色。motion 增加新变体时在这里补一行即可；opts.labels 可以覆盖。
const CN0 = { idle: '发呆', finger: '吃手指', gaze: '四处张望', eat: '吃面', phone: '看手机', walk: '走' };
const CL0 = { idle: '#8d9b98', finger: '#f0b45c', gaze: '#6fc6ea', eat: '#a4cf78', phone: '#c9a8e8' };

// 模型空间的方向（和 rig 的约定一致：x=右 y=后 z=上）。只用来量"头转了多少度"。
const FWD = new THREE.Vector3(0, -1, 0);

// 屏幕上多少像素以内算"看不见"。点云人像 ~40 px 宽，这一点是量出来的经验值：
// 手部 8 px 以内的位移在 240 fps 的连续画面里几乎读不出来，只会在静帧对比里看得出来。
const PX_SILENT = 8;
const PX_WEAK = 20;

const CSS = `
#motion-hud{position:fixed;z-index:55;pointer-events:none;transform:translate(-50%,-100%);
  background:rgba(8,10,12,.88);border:1px solid #2c343b;border-radius:5px;padding:6px 9px 7px;
  color:#cfd6d3;font:12px/1.5 Consolas,"Microsoft YaHei",monospace;min-width:216px;
  box-shadow:0 3px 12px rgba(0,0,0,.55);left:-9999px;top:-9999px}
#motion-hud .mh-top{display:flex;align-items:baseline;gap:6px}
#motion-hud .mh-dot{width:9px;height:9px;border-radius:50%;background:#666;flex:0 0 auto;
  align-self:center;box-shadow:0 0 6px currentColor;color:#666;transition:background .15s,color .15s}
#motion-hud .mh-name{font-size:19px;line-height:1.2;letter-spacing:.04em;color:#fff;font-weight:600}
#motion-hud .mh-seg{margin-left:auto;color:#8b9794;font-size:11px;font-style:normal}
#motion-hud .mh-bar{height:3px;background:#1c2228;border-radius:2px;margin:5px 0 4px;overflow:hidden}
#motion-hud .mh-bar i{display:block;height:100%;width:0;background:#f0b45c}
#motion-hud .mh-r{display:flex;gap:6px;white-space:nowrap}
#motion-hud .mh-r label{flex:0 0 32px;color:#7f8c8a}
#motion-hud .mh-r span{color:#dfe8e4}
#motion-hud .mh-r em{font-style:normal;color:#8b9794}
#motion-hud .mh-tl{display:flex;gap:2px;margin:6px 0 2px}
#motion-hud .mh-tl i{height:6px;border-radius:1px;background:#2b343c;flex:1 1 auto}
#motion-hud .mh-tl i.on{background:#8f6a2e}
#motion-hud .mh-acc{color:#8f9a97;font-size:11px;white-space:pre;margin-top:3px;
  border-top:1px solid #232a30;padding-top:4px}
#motion-hud .mh-btns{display:flex;gap:3px;margin-top:5px;pointer-events:auto;flex-wrap:wrap}
#motion-hud .mh-btns button{background:#1b2228;color:#cfe;border:1px solid #303a42;
  border-radius:3px;padding:1px 6px;font:11px Consolas,"Microsoft YaHei",monospace;cursor:pointer}
#motion-hud .mh-btns button:hover{background:#26313a}
#motion-hud .mh-btns button.on{background:#2d3b46;border-color:#5b7285;color:#fff}
#motion-hud .mh-off{color:#e8b96a}
`;

/** 屏幕投影（与点云的 POINT_VERT 同一套：自己的焦点、自己的基，不走 three 的相机矩阵）。 */
function project(view, p, W, H, out) {
  const b = view.basis();
  const qx = p.x - view.eye.x, qy = p.y - view.eye.y, qz = p.z - view.eye.z;
  const z = qx * b.fwd.x + qy * b.fwd.y + qz * b.fwd.z;
  if (!(z > 0.05)) { out.ok = false; return out; }
  const focal = (H * 0.5) / Math.tan(view.fov * Math.PI / 360);
  out.x = W * 0.5 + focal * (qx * b.right.x + qy * b.right.y + qz * b.right.z) / z;
  out.y = H * 0.5 - focal * (qx * b.up.x + qy * b.up.y + qz * b.up.z) / z;
  out.z = z;
  out.ok = true;
  return out;
}

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
/** 带符号的数字，且不出现 "-0"（−0.04° 显示成 -0° 会看着像坏了） */
const sg = (v, d) => {
  const x = Math.abs(v) < 0.5 * Math.pow(10, -d) ? 0 : v;
  return (x > 0 ? '+' : '') + x.toFixed(d);
};

/**
 * @param {object} opts
 * @param {() => object|null} opts.rec     取这个 NPC 的 layout 记录（rec.rig / rec.instance / rec.mat）
 * @param {object}  opts.view              场景 View（有 eye / fov / basis()）
 * @param {object} [opts.labels]           变体中文名覆盖
 * @param {object} [opts.colors]           变体颜色覆盖
 * @param {string} [opts.title]            左上角小标题
 * @param {number} [opts.avoidRight]       右侧要避开的像素宽（调参面板占位）
 */
export function openMotionHud(opts = {}) {
  if (typeof document === 'undefined') return null;
  const recOf = opts.rec;
  const view = opts.view;
  const CN = Object.assign({}, CN0, opts.labels || {});
  const CL = Object.assign({}, CL0, opts.colors || {});
  const avoidRight = opts.avoidRight || 0;

  // ---------------------------------------------------------------- DOM
  if (!window.__motionHudCss) {
    document.head.insertAdjacentHTML('beforeend', `<style>${CSS}</style>`);
    window.__motionHudCss = true;
  }
  const el = document.createElement('div');
  el.id = 'motion-hud';
  el.innerHTML = `
    <div class="mh-top"><i class="mh-dot"></i><b class="mh-name">—</b><em class="mh-seg"></em></div>
    <div class="mh-bar"><i></i></div>
    <div class="mh-r"><label>手</label><span class="mh-hand">—</span></div>
    <div class="mh-r"><label>转头</label><span class="mh-head">—</span></div>
    <div class="mh-r"><label>驱动</label><span class="mh-beat">—</span></div>
    <div class="mh-r"><label>下一段</label><span class="mh-next">—</span></div>
    <div class="mh-tl"></div>
    <div class="mh-acc"></div>
    <div class="mh-btns"></div>`;
  document.body.appendChild(el);
  const $ = (s) => el.querySelector(s);
  const uName = $('.mh-name'), uSeg = $('.mh-seg'), uDot = $('.mh-dot');
  const uBar = $('.mh-bar i'), uHand = $('.mh-hand'), uHead = $('.mh-head');
  const uBeat = $('.mh-beat'), uNext = $('.mh-next'), uTl = $('.mh-tl'), uAcc = $('.mh-acc');

  // ---------------------------------------------------------------- 采样累加器
  // 一个"段"的幅度 = 这一段内手的位置峰峰值。段一变就清零重算；
  // 每个变体保留历史最大值（所以等一轮 42 s，就能读到「发呆 1.4 cm / 吃手指 11 cm」）。
  const acc = new Map();          // variant → { cm, px, head, n }
  const cur = {
    key: '', variant: '', n: 0, t0: 0, prevT: 0,
    hMin: [0, 0, 0], hMax: [0, 0, 0],
    pMin: [0, 0], pMax: [0, 0],
    yMin: 0, yMax: 0,
    handPrev: new THREE.Vector3(), handOk: false,
  };
  // 起量前的热身：换段 / 强制变体 / 刚加载这三件事都会让姿势**跳**一下
  //（页面第一帧时骨架还没算过 FK；强制变体是 IK 目标瞬间换位）。
  // 那一下的位移会被当成"这一段动了 27 cm"记进累计表 —— 比不显示更误导。
  // 所以每次重置后 0.15 s 内只做基线（min=max=当前），不累计。
  const WARMUP = 0.15;
  const _vHand = new THREE.Vector3();
  const _vHead = new THREE.Vector3();
  const _vWorld = new THREE.Vector3();
  const _vUp = new THREE.Vector3();
  const _qHead = new THREE.Quaternion();
  const _vF = new THREE.Vector3();
  const _px = { x: 0, y: 0, z: 0, ok: false };
  const _pxHead = { x: 0, y: 0, z: 0, ok: false };
  // 卡片锚点比头骨高多少米（头骨在颅底）。幼童头高约 0.14 m，0.12 刚好露出整个头。
  const headLift = opts.headLift != null ? opts.headLift : 0.12;

  const state = {
    ok: false, reason: '', label: '—', color: '#8d9b98',
    variant: '', segIndex: -1, segCount: 0, segT: 0, segDur: 0, next: 0,
    cycleT: 0, cycleDur: 0,
    handCm: 0, handPx: 0, headNow: 0, headLo: 0, headHi: 0,
    lift: 0, turn: 0, pitch: 0,
    accRows: [], forced: null, seqOn: false, segments: null,
  };

  function resetSeg(key, variant) {
    cur.key = key; cur.variant = variant; cur.n = 0;
    cur.t0 = performance.now() / 1000;
    cur.prevT = cur.t0;
    cur.handOk = false;
    cur.yMin = 1e9; cur.yMax = -1e9;
  }

  function sample() {
    const r = recOf && recOf();
    state.forced = forced;
    if (!r || !r.instance || !r.rig) {
      state.ok = false; state.reason = '场景里还没有这个 NPC'; return state;
    }
    const m = r.instance.motion;
    if (!m || typeof m.debugState !== 'function') {
      state.ok = false; state.reason = '这个 motion 没有 debugState()'; return state;
    }
    const st = m.debugState();
    const u = r.mat && r.mat.uniforms;
    state.ok = true;
    state.variant = st.variant;
    state.seqOn = st.seqOn;
    state.segments = st.segments;
    state.segIndex = st.segIndex;
    state.segCount = st.segCount;
    state.segT = st.segT;
    state.segDur = st.segDur;
    state.next = Math.max(0, st.segDur - st.segT);
    state.cycleDur = st.cycleDur;
    state.cycleT = r.instance.time % (st.cycleDur || 1);
    state.label = CN[st.variant] || st.variant;
    state.color = CL[st.variant] || '#8d9b98';
    // beat 只有一部分动作给（吃面/吃手指那种"节奏曲线"）；坐着的动作没有 → 当 0 处理，
    // 不然 ?hud=npc_grandma 会在这一行直接抛异常（整张卡片不显示）。
    const bt = st.beat || {};
    state.lift = bt.lift || 0;
    state.turn = bt.turn || 0;
    state.pitch = bt.pitch || 0;
    if (!u) return state;

    // ── 实测：骨头在模型空间的位置 → 过 uBasis/uOrigin 变世界 → 投影成像素
    let handOk = false, headOk = false;
    if (st.handIdx >= 0) {
      r.rig.pos(st.handIdx, _vHand);
      _vWorld.copy(_vHand).applyMatrix3(u.uBasis.value).add(u.uOrigin.value);
      project(view, _vWorld, innerWidth, innerHeight, _px);
      handOk = _px.ok;
    }
    if (st.headIdx >= 0) {
      r.rig.pos(st.headIdx, _vHead);
      // 头转了多少度：取头骨的朝向，量它绕"上"轴偏离正前方多少（正 = 朝他的右）
      r.rig.worldQuat(st.headIdx, _qHead);
      _vF.copy(FWD).applyQuaternion(_qHead);
      state.headNow = Math.atan2(_vF.x, -_vF.y) * 180 / Math.PI;
      _vWorld.copy(_vHead).applyMatrix3(u.uBasis.value).add(u.uOrigin.value);
      project(view, _vWorld, innerWidth, innerHeight, _pxHead);
      headOk = _pxHead.ok;
    }

    const key = st.variant + '#' + st.segIndex;
    if (key !== cur.key) resetSeg(key, st.variant);
    cur.n++;

    // ── 什么时候只做基线、不累计（这三种都会"一步跳很远"，记进去比不显示更误导）：
    //   ① 刚重置的前 0.15 s —— 页面刚开时骨架可能还没算过 FK，第一帧是绑定姿势；
    //   ② 掉帧（两帧间隔 > 0.25 s）—— boot 上传 180 万点时主线程会卡几百毫秒，
    //      相邻两帧的姿势差不是"这一段的幅度"；
    //   ③ 单帧位移超过 3 m/s —— 那是瞬移（强制换变体、绑定姿势→坐姿）。
    //      这个动作里最快的是抬手 11 cm 用 1.2 s ≈ 0.09 m/s，碰不到这个阈。
    const nowS = performance.now() / 1000;
    const gap = nowS - cur.prevT;
    cur.prevT = nowS;
    const jump = (handOk && cur.handOk) ? _vHand.distanceTo(cur.handPrev) : 0;
    const base = cur.n === 1 || (nowS - cur.t0) < WARMUP
      || gap > 0.25 || jump > 3.0 * Math.max(gap, 1 / 120);

    if (base) {
      // 基线：从现在这一个姿势重新开始量
      cur.yMin = cur.yMax = state.headNow;
      if (handOk) {
        cur.hMin[0] = cur.hMax[0] = _vHand.x;
        cur.hMin[1] = cur.hMax[1] = _vHand.y;
        cur.hMin[2] = cur.hMax[2] = _vHand.z;
        cur.pMin[0] = cur.pMax[0] = _px.x;
        cur.pMin[1] = cur.pMax[1] = _px.y;
      }
    } else {
      if (headOk) {
        if (state.headNow < cur.yMin) cur.yMin = state.headNow;
        if (state.headNow > cur.yMax) cur.yMax = state.headNow;
      }
      if (handOk) {
        for (let k = 0; k < 3; k++) {
          const v = k === 0 ? _vHand.x : k === 1 ? _vHand.y : _vHand.z;
          if (v < cur.hMin[k]) cur.hMin[k] = v;
          if (v > cur.hMax[k]) cur.hMax[k] = v;
        }
        if (_px.x < cur.pMin[0]) cur.pMin[0] = _px.x;
        if (_px.x > cur.pMax[0]) cur.pMax[0] = _px.x;
        if (_px.y < cur.pMin[1]) cur.pMin[1] = _px.y;
        if (_px.y > cur.pMax[1]) cur.pMax[1] = _px.y;
      }
    }
    if (handOk) { cur.handPrev.copy(_vHand); cur.handOk = true; }
    state.handCm = Math.hypot(cur.hMax[0] - cur.hMin[0], cur.hMax[1] - cur.hMin[1], cur.hMax[2] - cur.hMin[2]) * 100;
    state.handPx = Math.hypot(cur.pMax[0] - cur.pMin[0], cur.pMax[1] - cur.pMin[1]);
    state.headLo = cur.yMin;
    state.headHi = cur.yMax;

    // 每个变体的历史最大幅度：每帧 merge（max 是幂等的，不需要"段结束"那一刻）
    if (cur.n >= 8) {
      const e = acc.get(st.variant) || { cm: 0, px: 0, head: 0, n: 0 };
      e.cm = Math.max(e.cm, state.handCm);
      e.px = Math.max(e.px, state.handPx);
      e.head = Math.max(e.head, state.headHi - state.headLo);
      e.n++;
      acc.set(st.variant, e);
    }
    state.accRows = [...acc.entries()].map(([v, e]) => ({
      variant: v, label: CN[v] || v, cm: e.cm, px: e.px, head: e.head,
    }));
    return state;
  }

  // ---------------------------------------------------------------- 强制某一态
  function force(v) {
    const r = recOf && recOf();
    const m = r && r.instance && r.instance.motion;
    if (!m || typeof m.forceVariant !== 'function') return;
    m.forceVariant(v);
    forced = v;
    acc.clear();                       // 强制是"单独看一种"，累计表跟着重来，免得两次混在一起
    resetSeg('force#' + Date.now(), v || '');
    draw();
  }
  let forced = null;

  // ---------------------------------------------------------------- 按钮
  const btnDefs = (opts.forceOptions || [
    { v: 'idle', label: '发呆' }, { v: 'finger', label: '吃手指' }, { v: 'gaze', label: '张望' },
  ]).concat([{ v: null, label: '恢复轮播' }, { v: 'reset', label: '清零' }]);
  const btns = [];
  for (const d of btnDefs) {
    const b = document.createElement('button');
    b.textContent = d.label;
    b.onclick = () => {
      if (d.v === 'reset') { acc.clear(); resetSeg('\0', ''); draw(); return; }
      force(d.v);
    };
    $('.mh-btns').appendChild(b);
    btns.push({ b, v: d.v });
  }

  // ---------------------------------------------------------------- 渲染
  let tlSig = '';
  function draw() {
    const s = state;
    el.style.borderColor = s.ok ? 'rgba(90,105,115,.9)' : '#5a3a20';
    uName.textContent = s.ok ? s.label : '找不到';
    uName.style.color = s.ok ? '#fff' : '#e8b96a';
    uDot.style.background = s.ok ? s.color : '#e8b96a';
    uDot.style.color = s.ok ? s.color : '#e8b96a';
    // 含住/抬手的瞬间把点放大一点：余光里也能看出"这一下在动"
    const pulse = s.ok ? 1 + 0.9 * Math.min(1, Math.max(0, s.lift)) : 1;
    uDot.style.transform = `scale(${pulse.toFixed(2)})`;

    if (!s.ok) {
      uSeg.textContent = '';
      uHand.innerHTML = `<em>${s.reason}</em>`;
      uHead.textContent = ''; uBeat.textContent = ''; uNext.textContent = '';
      uAcc.textContent = ''; uTl.innerHTML = '';
      return;
    }
    uSeg.textContent = s.seqOn ? `${s.segIndex + 1}/${s.segCount} · ${s.cycleT.toFixed(1)}/${s.cycleDur.toFixed(0)} s` : '单变体';
    uBar.style.width = (s.segDur > 0 ? clamp(s.segT / s.segDur, 0, 1) * 100 : 0).toFixed(1) + '%';
    uBar.style.background = s.color;

    // 手：模型空间峰峰（与机位无关）+ 屏幕像素（这个才是"看不看得见"）
    const pxTxt = s.handPx < PX_SILENT ? `${s.handPx.toFixed(0)} px <em>← 这个幅度看不见</em>`
      : s.handPx < PX_WEAK ? `${s.handPx.toFixed(0)} px <em>（勉强）</em>`
      : `<b>${s.handPx.toFixed(0)} px</b>`;
    uHand.innerHTML = `${s.handCm.toFixed(1)} cm · ${pxTxt}`;
    uHead.innerHTML = `${sg(s.headNow, 1)}°　<em>本段 ${sg(s.headLo, 0)} … ${sg(s.headHi, 0)}°</em>`;
    uBeat.innerHTML = `lift ${s.lift.toFixed(2)} · pitch ${sg(s.pitch, 1)}°`;
    uNext.textContent = s.seqOn ? `${s.next.toFixed(1)} s` : '—';

    // 时间轴：一段一块，宽度按时长，当前段高亮
    const sig = s.segments ? s.segments.map((x) => x.variant + ':' + x.sec).join('|') : '';
    if (sig !== tlSig) {
      tlSig = sig;
      uTl.innerHTML = '';
      if (s.segments) {
        for (const x of s.segments) {
          const i = document.createElement('i');
          i.style.flexGrow = String(x.sec);
          i.dataset.v = x.variant;
          i.title = (CN[x.variant] || x.variant) + ' ' + x.sec + ' s';
          if (CL[x.variant]) i.style.boxShadow = 'inset 0 0 0 1px ' + CL[x.variant] + '55';
          uTl.appendChild(i);
        }
      }
    }
    const blocks = uTl.children;
    for (let i = 0; i < blocks.length; i++) {
      blocks[i].className = i === s.segIndex ? 'on' : '';
      if (i === s.segIndex) blocks[i].style.background = s.color;
      else blocks[i].style.background = '';
    }

    uAcc.textContent = s.accRows.length
      ? '累计（每段最大幅度）\n' + s.accRows.map((r) =>
        `${r.label.padEnd(4, '　')} 手 ${r.cm.toFixed(1).padStart(5)} cm / ${r.px.toFixed(0).padStart(3)} px　头 ${r.head.toFixed(0).padStart(3)}°`)
        .join('\n')
      : '累计：等一段演完就有数';

    for (const { b, v } of btns) {
      if (v === 'reset') { b.className = ''; continue; }
      b.className = (s.forced || null) === (v || null) ? 'on' : '';
    }
  }

  // ---------------------------------------------------------------- 定位（挂在头顶上方）
  function place() {
    const r = recOf && recOf();
    const u = r && r.mat && r.mat.uniforms;
    if (!u) return;
    let hx = -1, hy = -1;
    const st = r.instance && r.instance.motion && r.instance.motion.debugState
      ? r.instance.motion.debugState() : null;
    if (st && st.headIdx >= 0) {
      r.rig.pos(st.headIdx, _vHead);
      // 头骨落在颅底，卡片直接压上去会盖住半边脑袋 —— 沿**这个 NPC 自己的上方向**
      //（uBasis 的第三列，即模型空间 +z）抬一个头高再投影。用模型轴而不是世界 UP，
      // 这样换个歪着摆的 NPC 也不会偏。
      const e = u.uBasis.value.elements;
      _vWorld.copy(_vHead).applyMatrix3(u.uBasis.value).add(u.uOrigin.value)
        .addScaledVector(_vUp.set(e[6], e[7], e[8]).normalize(), headLift);
      project(view, _vWorld, innerWidth, innerHeight, _pxHead);
      if (_pxHead.ok) { hx = _pxHead.x; hy = _pxHead.y; }
    }
    const h = el.offsetHeight || 180;
    let x, y;
    if (hx >= 0 && hy >= 0) {
      // 头顶上方 1 个卡片高 + 一点余量
      x = hx; y = hy - 14;
      x = clamp(x, 130, Math.max(130, innerWidth - 130 - avoidRight));
      y = clamp(y, h + 8, innerHeight - 8);
    } else {
      // 孩子在画面外：钉在左下角，仍然能读到状态
      x = 130; y = innerHeight - 8;
    }
    el.style.left = x.toFixed(0) + 'px';
    el.style.top = y.toFixed(0) + 'px';
  }

  // ---------------------------------------------------------------- 主循环
  let lastDraw = 0;
  let raf = 0;
  function tick() {
    raf = requestAnimationFrame(tick);
    sample();                                  // 每帧采样（峰峰要抓住瞬时峰值）
    const now = performance.now();
    if (now - lastDraw > 45) {                 // DOM 只写 ~20 Hz，采样不受影响
      lastDraw = now;
      draw();
      place();
    }
  }
  draw();
  place();
  tick();

  return {
    el,
    state,
    force,
    toggle() { el.style.display = el.style.display === 'none' ? '' : 'none'; },
    show(on = true) { el.style.display = on ? '' : 'none'; },
    /** 面板要用同一份数，别再采一次 —— 复用这一帧的快照 */
    read() { return state; },
    reset() { acc.clear(); resetSeg('\0', ''); draw(); },
    destroy() { cancelAnimationFrame(raf); el.remove(); },
  };
}
