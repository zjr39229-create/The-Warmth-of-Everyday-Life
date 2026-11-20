// 步态指标探针（`?gait=check`）：把"看着还行"变成数字。
//
// 口径照 zzh-lab 的 `docs/30-METRICS.md`（21 项里挑了 9 项能在这里量、且真的会暴露问题的），
// 区间和人参考值也抄它那张总表，判定线用同一套"优秀/合格/不合格"。
//
// ★ 为什么自己在页面里算、而不是拉一份 trace 出来后处理：
//   这些量都是**每帧都有**的，出问题时要能当场看见（改一个参数 → 数字立刻动），
//   而不是跑一遍评测脚本再等结论。所以这里只保留最近 ~4 s 的环形缓冲，4 Hz 出结果。
//
// ★ 世界坐标怎么来的：点云的世界位置 = uBasis · 模型 + uOrigin（见 gfx/materials 的顶点着色器）。
//   支撑脚滑移必须在**世界**里量（模型空间里脚本来就在往后退），所以这里把脚踝换算过去；
//   纯旋转不改变长度，所以 pelvis/膝盖这些"峰峰值"直接在模型空间取，省一次换算。
//
// 用法：
//   ?gait=check            HUD 左下角；`window.__gaitCheck.dump()` 打印当前快照
//   ?gait=check&gc=0       只算不画（脚本里取数）
import * as THREE from 'three';

const WIN = 4.0;          // 统计窗口（秒）
const OUT_HZ = 4;         // 出结果的频率

/** 人参考区间与判定线（docs/30 §1 总表）。good = [lo, hi] 优秀区。 */
const SPEC = {
  slide:     { label: '脚滑(净)', unit: 'mm/s', good: [0, 30], ok: [0, 60], lo: 0, hi: 200 },
  jitter:    { label: '脚抖(逐帧)', unit: 'mm/s', good: [0, 60], ok: [0, 120], lo: 0, hi: 400 },
  rootVar:   { label: '根速窜', unit: 'm/s', good: [0, 0.05], ok: [0, 0.15], lo: 0, hi: 1 },
  rootBack:  { label: '根速退', unit: 'm/s', good: [0, 0.02], ok: [0, 0.05], lo: 0, hi: 0.5 },
  cadence:   { label: '步频', unit: '步/分', good: [105, 118], ok: [100, 120], lo: 60, hi: 160 },
  stride:    { label: '步幅', unit: 'm', good: [0.72, 0.82], ok: [0.65, 0.90], lo: 0.3, hi: 1.2 },
  doubleSup: { label: '双支撑', unit: '', good: [0.20, 0.25], ok: [0.18, 0.28], lo: 0, hi: 0.5 },
  bob:       { label: '骨盆起伏', unit: 'm', good: [0.040, 0.060], ok: [0.030, 0.070], lo: 0, hi: 0.12 },
  sway:      { label: '骨盆摆', unit: 'm', good: [0.020, 0.040], ok: [0.015, 0.050], lo: 0, hi: 0.09 },
  hipSh:     { label: '髋肩扭转', unit: '°', good: [6, 12], ok: [4, 15], lo: 0, hi: 25 },
  arm:       { label: '摆臂', unit: '°', good: [25, 40], ok: [20, 45], lo: 0, hi: 60 },
  kneeSwing: { label: '摆动膝屈', unit: '°', good: [55, 70], ok: [50, 75], lo: 20, hi: 100 },
  kneeCont:  { label: '触地膝屈', unit: '°', good: [5, 10], ok: [3, 15], lo: 0, hi: 25 },
  clearance: { label: '摆动离地', unit: 'm', good: [0.010, 0.025], ok: [0.005, 0.040], lo: 0, hi: 0.06 },
  speedErr:  { label: '速度误差', unit: 'm/s', good: [0, 0.05], ok: [0, 0.15], lo: 0, hi: 0.4 },
};

const CSS = `
#gc{position:fixed;left:10px;bottom:10px;z-index:59;background:rgba(8,10,12,.9);
  color:#cfd6d3;border:1px solid #2a3138;border-radius:4px;padding:6px 8px;
  font:11px/1.5 Consolas,"Microsoft YaHei",monospace;user-select:none;min-width:250px}
#gc .hd{color:#dfe;letter-spacing:.06em;margin-bottom:3px;display:flex;justify-content:space-between;gap:8px}
#gc .hd b{font-weight:400;color:#8f9a97}
#gc table{border-collapse:collapse}
#gc td{padding:0 4px 0 0;white-space:nowrap}
#gc td.k{color:#9aa8a5}
#gc td.v{text-align:right;color:#e8f0ec}
#gc td.r{text-align:right;color:#5c6b68;font-size:10px}
#gc .g{color:#8fd6a0}#gc .o{color:#e8c26a}#gc .b{color:#e07070}
#gc .ft{margin-top:3px;color:#7f8c8a;font-size:10px}
`;

const num = (v, n = 2) => (Number.isFinite(v) ? v.toFixed(n) : '—');

export function mountGaitCheck({ layout, QS }) {
  if (typeof window === 'undefined') return null;
  const draw = !(QS && QS.get('gc') === '0');

  document.head.insertAdjacentHTML('beforeend', `<style>${CSS}</style>`);
  const el = document.createElement('div');
  el.id = 'gc';
  document.body.appendChild(el);
  if (!draw) el.style.display = 'none';

  const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4();
  const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3();

  /** 每具走路 NPC 一个统计器 */
  class Track {
    constructor(rec) {
      this.rec = rec;
      this.frames = [];       // {t, footW:{L,R}, hips:{x,y,z}, chestYaw, hipYaw, armL, armR, knee:{L,R}, contact:{L,R}, travel, speed}
      this.steps = 0;
      this.lastContact = { L: false, R: false };
      this.prevTrav = null;
      this.lastT = 0;
      this.out = null;
    }

    /** 世界坐标 = uBasis·模型 + uOrigin（和顶点着色器同一条式子） */
    toWorld(out, pModel, u) {
      const B = u.uBasis.value;
      out.set(
        B.elements[0] * pModel.x + B.elements[3] * pModel.y + B.elements[6] * pModel.z,
        B.elements[1] * pModel.x + B.elements[4] * pModel.y + B.elements[7] * pModel.z,
        B.elements[2] * pModel.x + B.elements[5] * pModel.y + B.elements[8] * pModel.z);
      return out.add(u.uOrigin.value);
    }

    sample(t, now) {
      const it = this.rec, sk = it.rig, inst = it.instance, u = it.mat.uniforms;
      if (!sk || !inst) return;
      const dbg = inst.gaitDbg || {};
      if (!dbg.contact) return;          // 这一帧不归 gait 管（等它跑起来再统计）
      const fL = sk.bone('Foot.L'), fR = sk.bone('Foot.R');
      const hips = sk.bone('Hips'), chest = sk.bone('Chest');
      const ua = ['UpperArm.L', 'UpperArm.R'].map((n) => sk.bone(n));
      const la = ['LowerArm.L', 'LowerArm.R'].map((n) => sk.bone(n));
      const ul = ['UpperLeg.L', 'UpperLeg.R'].map((n) => sk.bone(n));
      const sh = ['Shoulder.L', 'Shoulder.R'].map((n) => sk.bone(n));
      const ll = ['LowerLeg.L', 'LowerLeg.R'].map((n) => sk.bone(n));
      const fr = {
        t: now,
        contact: { L: !!(dbg.contact && dbg.contact.L), R: !!(dbg.contact && dbg.contact.R) },
        footW: { L: new THREE.Vector3(), R: new THREE.Vector3() },
        hips: new THREE.Vector3(), hipAz: NaN, shAz: NaN,
        arms: [0, 0], knees: [0, 0], travel: inst.travel || 0, speed: inst.speed || 0,
        st: inst.state, gw: inst.gazeW || 0,
      };
      if (fL >= 0) this.toWorld(fr.footW.L, sk.pos(fL, _p), u);
      if (fR >= 0) this.toWorld(fr.footW.R, sk.pos(fR, _p), u);
      if (hips >= 0) sk.pos(hips, fr.hips);
      // 髋线 / 肩线的方位角。
      // ⚠ 不要用"骨的 x 轴方位"（第一版）：骨骼的 x 轴带 roll/pitch，投影到水平面会被别轴污染，
      //   量出来 18°（人 6–12°）。髋肩扭转的定义是**两条线在水平面上的夹角**：
      //     · 髋线 = UpperLeg.L → UpperLeg.R（髋关节位置）
      //     · 肩线 = Shoulder.L → Shoulder.R（肩关节位置）
      //   位置只受父链平移+旋转影响，没有"轴朝向"的歧义。
      //   模型空间：x = 右、y = 后、z = 上 → 水平面就是 (x, y)。
      const azim = (ia, ib) => {
        if (ia < 0 || ib < 0) return NaN;
        _v1.copy(sk.pos(ia, _p)).sub(sk.pos(ib, _v2));
        return Math.atan2(_v1.y, _v1.x) * 180 / Math.PI;
      };
      fr.hipAz = azim(ul[0], ul[1]);
      fr.shAz = azim(sh[0], sh[1]);
      // 上臂前后摆角：肩→肘方向在 (y=后, z=上) 平面里的角
      for (let s = 0; s < 2; s++) {
        if (ua[s] < 0 || la[s] < 0) continue;
        _v1.copy(sk.pos(la[s], _p)).sub(sk.pos(ua[s], _v2));
        fr.arms[s] = Math.atan2(-_v1.y, -_v1.z) * 180 / Math.PI;
      }
      // 膝屈角：**大腿方向 × 小腿方向**的夹角（0 = 伸直）。
      //   ⚠ 骨的世界位置是"关节位置"：UpperLeg 是髋关节、LowerLeg 是膝关节、Foot 是踝。
      //   所以大腿 = LowerLeg − UpperLeg，小腿 = Foot − LowerLeg（第一版写成"髋→大腿"，
      //   量出来 100°，那是髋的侧向量在跟大腿比）。
      for (let s = 0; s < 2; s++) {
        const foot = s === 0 ? fL : fR;
        if (ul[s] < 0 || ll[s] < 0 || foot < 0) continue;
        _v1.copy(sk.pos(ll[s], _p)).sub(sk.pos(ul[s], _v2)).normalize();    // 大腿（髋→膝）
        _v2.copy(sk.pos(foot, _p)).sub(sk.pos(ll[s], _v3)).normalize();     // 小腿（膝→踝）
        // 伸直时两个方向同向 → 夹角 0°；弯 60° → 夹角 60°。所以**屈曲角就是夹角本身**
        // （第一版写成 180−夹角，伸直会量出 178°，正好反了）。
        fr.knees[s] = Math.acos(Math.max(-1, Math.min(1, _v1.dot(_v2)))) * 180 / Math.PI;
      }
      // 步数改在 compute 里从滑窗数上升沿 —— 这里不要计数（窗口口径才对得上 cadence）
      this.frames.push(fr);
      while (this.frames.length && now - this.frames[0].t > WIN) this.frames.shift();
    }

    compute(now) {
      // 只用**步态段**（state === 'walk'）统计：停步/淡出期速度在降，混进来会把
      // 根速退、脚滑、脚抖全部拉红（实测停步那 1.7 s 能把 根速退 顶到 0.3）。
      const ALL = this.frames;
      const F = ALL.filter((f) => f.st === 'walk');
      if (F.length < 6) return null;
      const t0 = F[0].t, dt = F[F.length - 1].t - t0;   // 只用 walk 段的跨度（别把停步时间算进步频）
      const p2p = (get, arr = F) => {
        let lo = Infinity, hi = -Infinity;
        for (const f of arr) { const v = get(f); if (Number.isFinite(v)) { lo = Math.min(lo, v); hi = Math.max(hi, v); } }
        return hi > lo ? hi - lo : 0;
      };
      // 脚滑：按**支撑段**量（同一只脚连续 contact 的一整段）。
      //   · slip = |这一段脚踝的净位移| / 时长 → 真正的"在地上蹭"
      //   · jitter = 段内逐帧 |Δ| 的 RMS → 采样抖动（30 fps 片段在 60 fps 上跑，本来就有）
      //   两个必须分开：合成一个数会把采样抖动当成滑步（第一版就是这么虚高到 600 mm/s 的）。
      let sn = 0, ss = 0, jn = 0, js = 0;
      const run = { L: null, R: null };   // {t, x, z, prevX, prevZ, prevT}
      for (const f of F) {
        for (const side of ['L', 'R']) {
          const w = f.footW[side];
          if (f.contact[side]) {
            const r = run[side];
            if (!r) { run[side] = { t: f.t, x: w.x, z: w.z, pt: f.t, px: w.x, pz: w.z }; }
            else {
              const dtt = f.t - r.pt;
              if (dtt > 1e-4) { js += (Math.hypot(w.x - r.px, w.z - r.pz) / dtt * 1000) ** 2; jn++; }
              r.pt = f.t; r.px = w.x; r.pz = w.z;
            }
          } else if (run[side]) {
            const r = run[side], dur = f.t - r.t;
            // 段尾：用最后一段接触帧的位置（这里 f 已经离开，用 r.p 存的最新值）
            if (dur > 0.05) { ss += (Math.hypot(r.px - r.x, r.pz - r.z) / dur * 1000) ** 2; sn++; }
            run[side] = null;
          }
        }
      }
      for (const side of ['L', 'R']) {
        const r = run[side];
        if (!r) continue;
        const dur = F[F.length - 1].t - r.t;
        if (dur > 0.05) { ss += (Math.hypot(r.px - r.x, r.pz - r.z) / dur * 1000) ** 2; sn++; }
      }
      const slide = sn ? Math.sqrt(ss / sn) : 0;
      const jitter = jn ? Math.sqrt(js / jn) : 0;
      const hz = p2p((f) => f.hips.z);
      const hx = p2p((f) => f.hips.x);
      // 扭转 = 髋线方位 − 肩线方位。先减去首帧当基准，避免 ±180° 回绕把 p2p 撑爆。
      const wrap180 = (d) => { let x = d; while (x > 180) x -= 360; while (x < -180) x += 360; return x; };
      // 髋肩扭转：**排除转头看人的那些帧**（gaze 会把 Chest 转 15%，扭转变大是"在看人"，
      // 不是走姿问题）。安静帧不足 6 帧才退回全部帧。
      const calm = F.filter((f) => (f.gw || 0) < 0.2);
      const FT = calm.length >= 6 ? calm : F;
      const bHip = FT[0].hipAz, bSh = FT[0].shAz;
      const twist = p2p((f) => wrap180((f.hipAz - bHip) - (f.shAz - bSh)), FT);
      const arm = Math.max(p2p((f) => f.arms[0]), p2p((f) => f.arms[1]));
      // 膝关节：**触地瞬间**（接触上升沿）取一次；摆动相取最大
      let kc = 0, nkc = 0, ks = 0;
      let steps = 0, ds = 0, clearance = 0;
      const prev = { L: null, R: null };
      for (let i = 0; i < F.length; i++) {
        const f = F[i];
        for (let s = 0; s < 2; s++) {
          const side = s === 0 ? 'L' : 'R';
          const c = f.contact[side];
          if (c && prev[side] === false) { steps++; kc += f.knees[s]; nkc++; }
          if (!c && f.knees[s] > ks) ks = f.knees[s];
          prev[side] = c;
        }
        if (f.contact.L && f.contact.R) ds++;
      }
      const trav = F[F.length - 1].travel - F[0].travel;
      // 根速度的**逐帧**分布：这一条是"身体会不会顿"的唯一直接指标。
      // 2026-11-21 的脚锁事故就是它抓的：中位 1.19 / p95 2.11 / 最小 −0.34（倒着走），
      // 而当时只看"滑移"和"抖动"两条完全看不出来 —— 那两条量的是**脚**，不是**身体**。
      const bs = [];
      for (let i = 1; i < F.length; i++) {
        const d = F[i].t - F[i - 1].t;
        if (d > 1e-4) bs.push((F[i].travel - F[i - 1].travel) / d);
      }
      bs.sort((a, b) => a - b);
      const q = (p) => (bs.length ? bs[Math.min(bs.length - 1, Math.floor(p * (bs.length - 1)))] : 0);
      const rootMed = q(0.5);
      const rootVar = q(0.95) - rootMed;      // 正向：会不会"窜"
      const rootBack = rootMed - q(0.02);     // 反向：会不会"倒"
      const stride = steps > 0 ? Math.abs(trav) / steps : 0;
      const cadence = dt > 0.2 ? (steps / dt) * 60 : 0;
      const spd = F[F.length - 1].speed || 0;
      const actual = dt > 0.2 ? Math.abs(trav) / dt : 0;
      return {
        slide, jitter, rootVar, rootBack, cadence, stride, doubleSup: ds / F.length,
        bob: hz, sway: hx, hipSh: twist, arm,
        kneeSwing: ks, kneeCont: nkc ? kc / nkc : 0,
        clearance,
        speedErr: Math.abs(actual - spd),
        speed: spd, steps, win: dt,
      };
    }
  }

  const tracks = new Map();
  let lastOut = 0;
  let raf = 0;
  let alive = true;

  function ensure() {
    for (const it of (layout.items || [])) {
      if (!it.isRig || !it.pr || !it.pr.motion) continue;
      if (it.pr.motion.name !== 'gait' && !(it.instance && it.instance.motion && it.instance.motion.name === 'gait')) continue;
      if (!tracks.has(it.pr.id)) tracks.set(it.pr.id, new Track(it));
    }
  }

  const rows = [];
  function render(now) {
    const lines = [];
    const snapshot = {};
    for (const [id, tr] of tracks) {
      const r = tr.out;
      if (!r) continue;
      snapshot[id] = r;
      if (!rows.length || !rows.find((x) => x.id === id)) {
        const box = document.createElement('div');
        box.dataset.id = id;
        box.innerHTML = `<div class="hd"><span>${id.replace(/^npc_|_01$/g, '')}</span><b></b></div><table></table>`;
        el.appendChild(box);
        rows.push({ id, box, tbody: box.querySelector('table'), cells: {} });
      }
      const row = rows.find((x) => x.id === id);
      row.box.querySelector('b').textContent =
        `${num(r.speed)} m/s · ${num(r.cadence, 0)} 步/分 · 窗 ${num(r.win, 1)} s`;
      let html = '';
      for (const k of ['rootVar', 'rootBack', 'slide', 'jitter', 'cadence', 'stride', 'doubleSup', 'bob', 'sway', 'hipSh', 'arm', 'kneeSwing', 'kneeCont', 'speedErr']) {
        const sp = SPEC[k];
        const v = r[k];
        const cls = !Number.isFinite(v) ? ''
          : (v >= sp.good[0] && v <= sp.good[1]) ? 'g'
          : (v >= sp.ok[0] && v <= sp.ok[1]) ? 'o' : 'b';
        const shown = k === 'doubleSup' ? num(v * 100, 0) + '%' : num(v, k === 'bob' || k === 'sway' || k === 'stride' ? 3 : (k === 'slide' ? 0 : 1));
        html += `<tr><td class="k">${sp.label}</td><td class="v ${cls}">${shown}</td>`
             +  `<td class="r">${sp.unit}${k === 'doubleSup' ? '' : ' '}${sp.good[0]}–${sp.good[1]}</td></tr>`;
      }
      row.tbody.innerHTML = html;
    }
    if (draw) el.querySelector('.ft') || (el.insertAdjacentHTML('beforeend', '<div class="ft">绿=优秀 黄=合格 红=不合格（区间见 docs/30）</div>'));
    return snapshot;
  }

  function frame(nowMs) {
    if (!alive) return;
    const now = nowMs / 1000;
    ensure();
    for (const tr of tracks.values()) {
      if (tr.rec.instance && tr.rec.instance.state !== 'wait') tr.sample(0, now);
    }
    if (now - lastOut > 1 / OUT_HZ) {
      lastOut = now;
      for (const tr of tracks.values()) tr.out = tr.compute(now);
      render(now);                        // ← 忘了这一句，HUD 就一直是空框（只有 dump() 才出表格）
    }
    raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);

  return {
    get snapshot() { return render(performance.now() / 1000); },
    dump() {
      const s = render(performance.now() / 1000);
      console.table(Object.entries(s).map(([id, r]) => ({ id, ...r })));
      return s;
    },
    destroy() { alive = false; if (raf) cancelAnimationFrame(raf); el.remove(); },
  };
}
