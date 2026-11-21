// 腿部探针（`?gait=legs`）：**脚到底有没有踩在地上**。
//
// 为什么还要一个探针：`?gait=check` 量的是"脚在地面上有没有横向蹭"（脚滑/脚抖）和
// "身体有没有窜"，它几条全是绿的，人看着还是"踩在沙滩上飘"。差的那一条是：
//   支撑脚的**鞋底离地多高**、离地高度一帧变多少、两只脚谁在决定骨盆高度。
// 沙滩感的来源就是这三条：脚不是"钉住"，是"浮在一个软面上跟着身体上下蹭"。
//
// 两个用法：
//   window.__legProbe.profile('npc_orange_coat')   ← 离线扫一圈相位（推荐先看这个）
//       把一整个循环按 N 等分逐相位摆一遍（走的是**真实的** apply，只是 dt=0，
//       于是贴地走"当帧精确"分支，没有低通滞后），记录：
//         · 每只脚鞋底的高度曲线（脚跟/趾尖两个点，几何由烘焙点云现算，不猜参数）
//         · 该相位"要让最低点落地得抬多高"这条 wish 曲线本身有多尖（拐点 = 身体被弹）
//         · 支撑相里鞋底离地多少、摆动相净空多少、脚掌俯仰（脚跟着地角/蹬地角）
//       再用**真实的低通 + 3 mm 限幅**跑几圈，把"滞后误差"量出来 —— 这就是沙滩感的毫米数。
//   window.__legProbe.live('npc_orange_coat')      ← 实时采样（跑起来之后 dump）
//       只统计 state==='walk' 帧：支撑脚离地 p50/p95、双脚同时离地的帧占比、骨盆逐帧 Δ。
//
// 口径：模型空间 z = 上，鞋底 z = 0 就是地面（uBasis 把模型 +z 映到 UP，原点在地面上）。
// 不依赖 contact 标记 —— 那个标记是烘焙时按"离最低点 3.5 cm 以内"给的（见
// tools/retarget_cmu_act2.py 的 --band），**3.5 cm 悬浮也算触地**，正好会把这个问题盖掉。
import * as THREE from 'three';

const _q = new THREE.Quaternion(), _qr = new THREE.Quaternion();
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3();

const num = (v, n = 1) => (Number.isFinite(v) ? v.toFixed(n) : '—');

export function mountLegProbe({ layout, QS }) {
  if (typeof window === 'undefined') return null;

  const recOf = (id) => (layout.items || []).find((it) => it.pr && it.pr.id === id && it.isRig && it.rig);

  /** 鞋底几何：从**烘焙点云**里现算，不靠参数猜。
   *  做法：找出以 Foot/Toe 为主动骨的顶点，取最低的那一层（z < minZ+6 mm）当鞋底，
   *  在这一层里量它的前后范围（模型空间 y = 后），并用踝关节位置做基准。
   *  @returns {{ankleZ:number, soleZ:number, heelBack:number, toeFwd:number, count:number}|null} */
  function footGeom(it) {
    const sk = it.rig, g = it.pts && it.pts.geometry;
    if (!sk || !g) return null;
    const pos = g.getAttribute('position');
    const aw = g.getAttribute('aWeights');
    const aj = g.getAttribute('aJoints');
    if (!pos || !aw || !aj) return null;
    // ⚠ 必须先回 rest 再量：点云是**绑定姿势**下的坐标，骨骼位置却是当前姿势的
    //   （第一版忘了这一步，拿"抬着腿的踝"去减"站着的鞋底"，量出脚跟后 379 mm 这种鬼数）。
    sk.reset();
    sk.update();
    const n = pos.count;
    const P = pos.array, W = aw.array, J = aj.array;
    const boneIdx = [];
    for (const s of ['L', 'R']) {
      const ids = [sk.bone('Foot.' + s), sk.bone('Toe.' + s)].filter((i) => i >= 0);
      boneIdx.push(ids.length ? ids : [-1]);
    }
    const out = {};
    for (let s = 0; s < 2; s++) {
      const side = s === 0 ? 'L' : 'R';
      const ids = new Set(boneIdx[s]);
      if (ids.has(-1)) continue;
      // 第一遍：这一侧脚上所有点的最低 z
      let minZ = Infinity;
      for (let i = 0; i < n; i++) {
        const o = i << 2;
        let bi = -1, bw = -1;
        for (let k = 0; k < 4; k++) { const w = W[o + k]; if (w > bw) { bw = w; bi = J[o + k]; } }
        if (!ids.has(bi)) continue;
        const z = P[i * 3 + 2];
        if (z < minZ) minZ = z;
      }
      if (!Number.isFinite(minZ)) continue;
      // 第二遍：鞋底那一层的 y 范围
      let maxY = -Infinity, minY = Infinity, cnt = 0;
      for (let i = 0; i < n; i++) {
        const o = i << 2;
        let bi = -1, bw = -1;
        for (let k = 0; k < 4; k++) { const w = W[o + k]; if (w > bw) { bw = w; bi = J[o + k]; } }
        if (!ids.has(bi)) continue;
        const y = P[i * 3 + 1], z = P[i * 3 + 2];
        if (z > minZ + 0.006) continue;
        if (y > maxY) maxY = y;
        if (y < minY) minY = y;
        cnt++;
      }
      const fi = sk.bone('Foot.' + side);
      const ank = fi >= 0 ? sk.pos(fi, new THREE.Vector3()) : new THREE.Vector3();
      out[side] = {
        ankleZ: ank.z - minZ,            // 踝关节离鞋底多高（贴地基准）
        heelBack: maxY - ank.y,          // 脚跟支点在踝后方
        toeFwd: ank.y - minY,            // 趾尖在踝前方
        footY: ank.y,
        count: cnt,
      };
    }
    return out;
  }

  /** 两只脚的**鞋底支撑点**（模型空间）：脚跟 + 趾尖，都压到鞋底高度。
   *  跟着 Foot 骨的世界朝向转 —— 和 walk.js 的 `_stance` 用的是同一套几何。
   *  顺带给出**脚掌俯仰**：直接从"脚跟→趾尖"这条连线算，不碰骨骼局部轴
   *  （骨的局部轴是 rig.json 里的 rest.q 定的，跟模型空间不是一回事 —— 第一版
   *   拿世界四元数去转模型空间的 (0,−1,0)，量出 −85° 这种不可能的角）。 */
  function soleOf(sk, side, fg, out) {
    const i = sk.bone('Foot.' + side);
    if (i < 0 || !fg) return null;
    // ⚠ 用的是"相对 rest 的**世界增量**" q_now·q_rest⁻¹，不是 q_now：
    //   骨骼的世界四元数是"骨局部 → 模型空间"的映射，它把模型空间的偏移量转错了
    //   （第一版直接 q_now 去转 (0,+heelBack,−ankleZ)，脚掌俯仰量出 −85°，鞋底飞到 7 cm 高）。
    sk.worldQuat(i, _q).multiply(_qr.copy(sk.restWorldQ[i]).invert());
    const ank = sk.pos(i, _v);
    // 局部：y = 后、z = 上（模型空间），所以脚跟 = +heelBack，趾尖 = −toeFwd
    out.heel.copy(ank).add(_v2.set(0, fg.heelBack, -fg.ankleZ).applyQuaternion(_q));
    out.toe.copy(ank).add(_v2.set(0, -fg.toeFwd, -fg.ankleZ).applyQuaternion(_q));
    out.ank.copy(ank);
    out.sole = Math.min(out.heel.z, out.toe.z);
    // 俯仰（度）：正 = 趾尖比脚跟低（蹬地），负 = 脚尖上翘（脚跟着地）
    const dx = out.toe.x - out.heel.x, dy = out.toe.y - out.heel.y;
    out.pitch = Math.atan2(out.heel.z - out.toe.z, Math.hypot(dx, dy)) * 180 / Math.PI;
    return out;
  }

  function kneeOf(sk, side) {
    const a = sk.bone('UpperLeg.' + side), b = sk.bone('LowerLeg.' + side), c = sk.bone('Foot.' + side);
    if (a < 0 || b < 0 || c < 0) return NaN;
    const t = sk.pos(b, new THREE.Vector3()).sub(sk.pos(a, _v2)).normalize();
    const s = sk.pos(c, _v).sub(sk.pos(b, new THREE.Vector3())).normalize();
    return Math.acos(Math.max(-1, Math.min(1, t.dot(s)))) * 180 / Math.PI;
  }

  const mkSole = () => ({ heel: new THREE.Vector3(), toe: new THREE.Vector3(), ank: new THREE.Vector3(), sole: 0, pitch: 0 });

  /**
   * 离线扫一圈相位。
   * @param {string} id  props 里的 npc id
   * @param {object} o   { n=240 圈内采样数, sim=true 要不要模拟真实的低通滞后 }
   */
  function profile(id, o = {}) {
    const it = recOf(id);
    if (!it) return { error: `找不到 ${id}（或它不是蒙皮 NPC）` };
    const inst = it.instance, sk = it.rig, m = inst.motion;
    if (!m || m.name !== 'gait') return { error: `${id} 现在不是 gait（是 ${m && m.name}）` };
    const pack = window.__gaitPack;
    const clip = pack && pack.clips[m.p.clip];
    if (!clip) return { error: `片段 ${m.p.clip} 不在库里` };
    const g = m._prep(sk);
    if (!g) return { error: '_prep 失败' };
    const fg = footGeom(it);
    if (!fg || !fg.L || !fg.R) return { error: '读不到鞋底几何（点云上没有脚骨权重）' };

    const N = Math.max(48, o.n || 240);
    const L = mkSole(), R = mkSole();
    const save = {
      phase: inst.phase, travel: inst.travel, state: inst.state, speed: inst.speed,
      w: m._w, gz: m._gz, justReset: inst._justReset, squeeze: inst.speedScale,
      groundTab: m.p.groundTab,
    };
    const rows = [];
    m._w = 1;
    // 扫相位时要"当帧精确"的贴地（dt=0 时老路径就是直接赋值、没有滞后），
    // 这样量到的是**需求曲线**本身，而不是相位表已经落地之后的残差。
    m.p.groundTab = 0;
    inst.state = 'walk';
    inst.speedScale = 1;
    inst._justReset = false;
    m._gz = null;
    for (let i = 0; i < N; i++) {
      inst.phase = i / N;
      sk.reset();
      m.apply(sk, inst, 0);          // dt = 0 ⇒ 贴地走"当帧精确"分支：没有滞后、没有限幅
      sk.update();
      soleOf(sk, 'L', fg.L, L);
      soleOf(sk, 'R', fg.R, R);
      const hips = sk.bone('Hips');
      rows.push({
        ph: i / N, gz: m._gz,
        sL: L.sole, sR: R.sole,
        hz: hips >= 0 ? sk.pos(hips, _v2).z : NaN,
        pL: L.pitch, pR: R.pitch,
        kL: kneeOf(sk, 'L'), kR: kneeOf(sk, 'R'),
        cL: !!(clip.contactL && clip.contactL[Math.min(clip.nFrames - 1, Math.round((i / N) * (clip.nFrames - 1)))]),
        cR: !!(clip.contactR && clip.contactR[Math.min(clip.nFrames - 1, Math.round((i / N) * (clip.nFrames - 1)))]),
        // 支点（脚跟 or 趾尖）+ 踝的水平坐标（滑移用踝，见下面 flatOf 的注释）
        pvL: L.heel.z <= L.toe.z ? 'h' : 't', pvR: R.heel.z <= R.toe.z ? 'h' : 't',
        yL: L.heel.z <= L.toe.z ? L.heel.y : L.toe.y, xL: L.heel.z <= L.toe.z ? L.heel.x : L.toe.x,
        yR: R.heel.z <= R.toe.z ? R.heel.y : R.toe.y, xR: R.heel.z <= R.toe.z ? R.heel.x : R.toe.x,
        ayL: L.ank.y, axL: L.ank.x, ayR: R.ank.y, axR: R.ank.x,
      });
    }
    // 还原（下一帧 instance 会 sk.reset() 重摆，这里只是不让探针留下脏状态）
    inst.phase = save.phase; inst.travel = save.travel; inst.state = save.state;
    inst.speed = save.speed; inst.speedScale = save.squeeze;
    m._w = save.w; m._gz = save.gz; inst._justReset = save.justReset;
    m.p.groundTab = save.groundTab;

    // ---- 统计 ----
    const pct = (arr, p) => {
      const a = arr.filter((v) => Number.isFinite(v)).sort((x, y) => x - y);
      return a.length ? a[Math.min(a.length - 1, Math.floor(p * (a.length - 1)))] : NaN;
    };
    const lift = rows.map((r) => -r.gz);           // wish：要让最低点落地得抬多高
    const sAll = rows.map((r) => Math.min(r.sL, r.sR));
    let kink = 0, kink2 = 0;
    for (let i = 1; i < lift.length; i++) kink = Math.max(kink, Math.abs(lift[i] - lift[i - 1]));
    for (let i = 1; i < lift.length - 1; i++) {
      kink2 = Math.max(kink2, Math.abs(lift[i + 1] - 2 * lift[i] + lift[i - 1]));
    }
    const f60 = (clip.nFrames - 1);                // 一圈 = 129 帧 @60fps
    const perFrame = (kink / N) * f60 * 1000;      // mm/帧（60 fps 下）
    const perFrame2 = (kink2 / (N * N)) * f60 * f60 * 1000;

    // 谁在决定高度：每帧"更深的那只脚"
    const deepIsL = rows.filter((r) => r.sL < r.sR).length / N;
    // 支撑相（按片段 contact 标记）里，那只脚离地多高
    const stat = (side) => {
      const s = side === 'L' ? 'sL' : 'sR', c = side === 'L' ? 'cL' : 'cR', pk = side === 'L' ? 'pL' : 'pR';
      const kk = side === 'L' ? 'kL' : 'kR';
      const on = rows.filter((r) => r[c]);
      const off = rows.filter((r) => !r[c]);
      return {
        contactPct: on.length / N * 100,
        soleOn: { p50: pct(on.map((r) => r[s]), 0.5), p95: pct(on.map((r) => r[s]), 0.95), max: pct(on.map((r) => r[s]), 1) },
        clearOff: { p50: pct(off.map((r) => r[s]), 0.5), max: pct(off.map((r) => r[s]), 1) },
        pitch: { min: pct(rows.map((r) => r[pk]), 0), max: pct(rows.map((r) => r[pk]), 1) },
        knee: { min: pct(rows.map((r) => r[kk]), 0), max: pct(rows.map((r) => r[kk]), 1) },
      };
    };

    // ---- 「全掌踩地的那 0.15 s 里，脚还挪了多少」----
    // 世界前向 F = sp·t − model.y，横向 L = model.x（模型 +y 是"后"，见 skeleton.js）。
    const autoSp = m._stanceSpeed(sk, g, clip);
    const rateP = Number.isFinite(m.p.rate) && m.p.rate > 0 ? m.p.rate : 1;
    const sp = (Number.isFinite(m.p.speed) && m.p.speed > 0 ? m.p.speed : autoSp) * rateP;
    const totS = (clip.nFrames - 1) / (clip.fps || 60);      // 一圈的秒数
    const dtPh = totS / N;                                    // 每个采样步的秒数
    // 为什么量**踝**而不是支点：脚掌滚动的时候踝本来就该绕支点走一段（那是滚动，不是滑），
    // 但脚掌一旦**放平**，踝就刚性立在鞋底上方 —— 这时候踝在世界里动多少，鞋底就滑多少。
    // 所以只在 |俯仰| < 10° 且鞋底 < 5 mm 的那些相位里找最安静的一段窗口。
    // （第一版量的是支点，而放平时脚跟/趾尖哪个更低会在两者间反复跳，段被切得只剩 2–3 帧，
    //   量出来的数没有意义。）
    const WIN_S = 0.15;
    const FLAT_DEG = 10, PLANT = 0.005;
    const flatOf = (side, spv = sp) => {
      const s = side === 'L' ? 'sL' : 'sR', pk = side === 'L' ? 'pL' : 'pR';
      const ay = side === 'L' ? 'ayL' : 'ayR', ax = side === 'L' ? 'axL' : 'axR';
      const W = Math.max(2, Math.round(WIN_S / dtPh));
      const per = [];
      let run = [];
      const flush = () => {
        if (run.length >= W) {
          let best = Infinity;
          for (let a = 0; a + W <= run.length; a++) {
            let fmin = Infinity, fmax = -Infinity, lmin = Infinity, lmax = -Infinity;
            for (let k = a; k < a + W; k++) {
              const r = run[k];
              const F = spv * (r.ph * totS) - r[ay], Lc = r[ax];
              if (F < fmin) fmin = F; if (F > fmax) fmax = F;
              if (Lc < lmin) lmin = Lc; if (Lc > lmax) lmax = Lc;
            }
            best = Math.min(best, Math.hypot(fmax - fmin, lmax - lmin));
          }
          if (Number.isFinite(best)) per.push(best);
        }
        run = [];
      };
      for (const r of rows) {
        if (r[s] < PLANT && Math.abs(r[pk]) < FLAT_DEG) run.push(r);
        else flush();
      }
      flush();
      return { p50: pct(per, 0.5), max: pct(per, 1), min: pct(per, 0), n: per.length };
    };
    // flat 的三组对照在 spSeed 之后算（要用那三个候选根速）

    // ---- 根速度到底该取多少？三种"支撑相"口径的对照 ----
    // 现在的 autoSp 是用**片段里那个 3.5 cm 触地带**的帧平均出来的（见 _stanceSpeed）。
    // 那个带子把"已经离地 3 cm、正往前甩"的帧也算成触地，于是均值被那些帧拽偏。
    // 这里用同一圈数据按三种口径各算一遍：只取"全掌放平且贴地"的帧才是真正的支撑速度。
    const spOf = (mask) => {
      let sum = 0, n = 0;
      for (const side of ['L', 'R']) {
        const s = side === 'L' ? 'sL' : 'sR', pk = side === 'L' ? 'pL' : 'pR';
        const ay = side === 'L' ? 'ayL' : 'ayR';
        for (let i = 0; i < N; i++) {
          const a = rows[i], b = rows[(i + 1) % N];
          if (!mask(a, s, pk, side)) continue;
          sum += (b[ay] - a[ay]) / dtPh; n++;      // 模型 +y = 后，所以支撑期这个数是正的
        }
      }
      return n ? sum / n : NaN;
    };
    const spSeed = {
      band: spOf((a, s, pk, side) => (side === 'L' ? a.cL : a.cR)),
      flat: spOf((a, s, pk) => a[s] < PLANT && Math.abs(a[pk]) < FLAT_DEG),
      deep: spOf((a, s, pk, side) => (side === 'L' ? a.sL <= a.sR : a.sR < a.sL) && a[s] < 0.012),
    };
    // 「一圈里脚在地上扫过的总长 / 一圈时长」—— 和烘焙时算 naturalSpeed 的口径一致
    // （tools/retarget_cmu_act2.py: travel += max(0, 前帧 − 后帧)，再 / 一圈时长）。
    // 摆动期踝是往前走的（负增量），max(0,·) 把它剔掉，只留支撑期真正扫过的那段。
    {
      let sweep = 0;
      for (const side of ['L', 'R']) {
        const ay = side === 'L' ? 'ayL' : 'ayR';
        for (let i = 0; i < N; i++) {
          const a = rows[i], b = rows[(i + 1) % N];
          sweep += Math.max(0, b[ay] - a[ay]);
        }
      }
      spSeed.sweep = sweep / totS;
    }
    // 换根速之后，全掌那 0.15 s 的残余滑移会变成多少？（只改速度、不动姿势的预测）
    const flat = {
      L: flatOf('L'), R: flatOf('R'),
      atFlat: { L: flatOf('L', spSeed.flat), R: flatOf('R', spSeed.flat) },
      atSweep: { L: flatOf('L', spSeed.sweep), R: flatOf('R', spSeed.sweep) },
    };
    // 所以"身体该走多快"= 支点在世界里不动的那个速度 = 支点在模型空间的后移速度。
    // 支点在脚跟/趾尖之间切换的那一帧跳过（两点相距 20 cm，差分会炸）。
    {
      const v = [];
      for (const side of ['L', 'R']) {
        const pv = side === 'L' ? 'pvL' : 'pvR', s = side === 'L' ? 'sL' : 'sR';
        const yy = side === 'L' ? 'yL' : 'yR';
        for (let i = 0; i < N; i++) {
          const a = rows[i], b = rows[(i + 1) % N];
          if (a[pv] !== b[pv] || a[s] > 0.008 || b[s] > 0.008) continue;
          v.push((b[yy] - a[yy]) / dtPh);
        }
      }
      spSeed.pivotP50 = pct(v, 0.5);
      spSeed.pivotP95 = pct(v, 0.95);
      spSeed.pivotN = v.length;
    }

    // ---- 方案模拟：把 wish(φ) 做成"整圈预计算 + 环形低通 + 加宽回压"的相位表 ----
    // 这是 walk.js 里 `_hipTableDip` 的同一套办法（只是符号反过来：那边是"必须 ≤ 几何上限"，
    // 这边是"必须 ≥ 需要抬的高度"）。相位是确定量 ⇒ 可以非因果滤波 ⇒ 零延迟、可周期化。
    const gaussCyc = (src, sig) => {
      const M = src.length, out = new Float64Array(M);
      if (!(sig > 0.05)) { out.set(src); return out; }
      const K = Math.max(1, Math.ceil(sig * 3));
      const w = new Float64Array(2 * K + 1);
      let sum = 0;
      for (let k = -K; k <= K; k++) { const e = Math.exp(-0.5 * (k / sig) ** 2); w[k + K] = e; sum += e; }
      for (let i = 0; i < M; i++) {
        let acc = 0;
        for (let k = -K; k <= K; k++) acc += src[(i + k + M * 4) % M] * w[k + K];
        out[i] = acc / sum;
      }
      return out;
    };
    const tabPlan = (sigBase = 2, sigRaise = 6) => {
      const M = N;
      const raw = Float64Array.from(lift);
      const base = gaussCyc(raw, sigBase);
      const over = new Float64Array(M);
      for (let i = 0; i < M; i++) over[i] = Math.max(0, raw[i] - base[i]);
      const raise = gaussCyc(over, sigRaise);
      let need = 0;
      for (let i = 0; i < M; i++) if (over[i] > 1e-9) need = Math.max(need, over[i] / Math.max(raise[i], 1e-9));
      const tab = new Float64Array(M);
      for (let i = 0; i < M; i++) tab[i] = base[i] + raise[i] * need * 1.02;
      let pen = 0, k1 = 0, k2 = 0;
      const hv = [];
      for (let i = 0; i < M; i++) {
        pen = Math.max(pen, raw[i] - tab[i]);            // 负 = 仍然穿地
        hv.push(tab[i] - raw[i]);                        // 正 = 脚比地面高（悬空）
        const a = (i - 1 + M) % M, b = (i + 1) % M;
        k1 = Math.max(k1, Math.abs(tab[b] - tab[a]) / 2);
        k2 = Math.max(k2, Math.abs(tab[b] - 2 * tab[i] + tab[a]));
      }
      return {
        tab,
        penMm: pen * 1000, hoverP50: pct(hv, 0.5) * 1000, hoverP95: pct(hv, 0.95) * 1000, hoverMax: pct(hv, 1) * 1000,
        perFrameMm: (k1 / N) * f60 * 1000, accel: (k2 / (N * N)) * f60 * f60 * 1000,
      };
    };
    const plan = { s2: tabPlan(2, 6), s1: tabPlan(1, 4) };

    // ---- 平滑宽度扫描：「落地那一瞬间震一下」= 需要值曲线在触地处是个 V 形谷底 ----
    // walk.js 头注释把这条写死了：几何上限在双支撑处是**尖**，贴着它走 ⇒ 骨盆谷底是 V 形，
    // 二阶导 30+ m/s²，每秒被砸两下 =「跺脚」；真人这里接近正弦（≈4 m/s²）。
    // 这里按"一圈的几分之一"扫 base 宽度，看 加速度 / 悬空 怎么换。
    const planSweep = (() => {
      const out = [];
      for (const cyc of [0.004, 0.008, 0.015, 0.025, 0.035, 0.055]) {
        const r = tabPlan(cyc * N, Math.max(0.02, cyc * 3) * N);
        // 峰加速度出在哪个相位（应该贴近触地）
        let amax = 0, at = 0;
        for (let i = 0; i < N; i++) {
          const a = (i - 1 + N) % N, b = (i + 1) % N;
          const v = Math.abs(r.tab[b] - 2 * r.tab[i] + r.tab[a]);
          if (v > amax) { amax = v; at = i / N; }
        }
        out.push({
          cyc, accel: r.accel, perFrame: r.perFrameMm, pen: r.penMm,
          hovP50: r.hoverP50, hovP95: r.hoverP95, hovMax: r.hoverMax, at: +at.toFixed(3),
          // 加速度换成 m/s²（60 fps 下）：mm/帧² × 3600 / 1000
          ms2: r.accel * 3.6,
        });
      }
      return out;
    })();

    // ---- 模拟真实低通（和 gait.js 的 grounded() 同一条式子）----
    let sim = null;
    if (o.sim !== false) {
      const dt = 1 / 60;
      let gz = null;
      let worst = 0, worstP = 0;
      const nErr = [], nSgn = [];
      let prevHz = NaN, hzMax = 0;
      const tau = Math.max(0, m.p.groundSmooth ?? 0.05);
      const cap = Math.max(0, m.p.groundMaxStep ?? 0.003);
      // 跑 3 圈，只统计后 2 圈（第一圈是启动过渡）
      const total = Math.round(3 * (clip.nFrames - 1));
      for (let f = 0; f < total; f++) {
        const ph = (f % (clip.nFrames - 1)) / (clip.nFrames - 1);
        const i = Math.round(ph * N) % N;
        const want = -lift[i];                        // 当帧理想值（负 = 抬）
        const k = Math.min(1, dt / tau);
        if (gz == null) gz = want;
        const stp = (want - gz) * k;
        gz += cap > 0 ? Math.max(-cap, Math.min(cap, stp)) : stp;
        if (f > clip.nFrames - 1) {
          const err = gz - want;                      // 正 = 抬多了（脚离地）／负 = 抬少了（脚穿地）
          nErr.push(Math.abs(err) * 1000);
          nSgn.push(err * 1000);
          if (Math.abs(err) * 1000 > worst) { worst = Math.abs(err) * 1000; worstP = ph; }
          // 骨盆高度 = 理想骨盆 − 这个误差（grounded 里是 hips.z -= gz）
          const hzSim = rows[i].hz - err;
          if (Number.isFinite(prevHz)) hzMax = Math.max(hzMax, Math.abs(hzSim - prevHz) * 1000);
          prevHz = hzSim;
        }
      }
      sim = {
        liftErrP50: pct(nErr, 0.5), liftErrP95: pct(nErr, 0.95), liftErrMax: worst, liftErrAt: worstP,
        hipStepMax: hzMax,
        // 正 = 抬多（脚悬空）/ 负 = 抬少（脚穿地）的占比
        overPct: nSgn.filter((e) => e > 0).length / Math.max(1, nSgn.length) * 100,
      };
    }

    const fmt = (v, n = 1) => num(v, n);
    const text = [
      `${id}  ${clip.name}  ${clip.nFrames} 帧 @${clip.fps}fps（一圈 ${((clip.nFrames - 1) / clip.fps).toFixed(2)} s）  采样 ${N} 相位`,
      `鞋底几何（点云现算）  L: 踝高 ${fmt(fg.L.ankleZ * 1000)} mm  脚跟后 ${fmt(fg.L.heelBack * 1000)}  趾前 ${fmt(fg.L.toeFwd * 1000)}  (${fg.L.count} pt)`
        + `   R: ${fmt(fg.R.ankleZ * 1000)} / ${fmt(fg.R.heelBack * 1000)} / ${fmt(fg.R.toeFwd * 1000)}`,
      `wish(φ)=要让最低点落地需抬多高： 峰峰 ${fmt((pct(lift, 1) - pct(lift, 0)) * 1000)} mm`
        + `  最大逐帧 ${fmt(perFrame)} mm/帧  二阶 ${fmt(perFrame2)} mm/帧²`,
      `决定高度的是哪只脚： L 深 ${fmt(deepIsL * 100)}% / R 深 ${fmt((1 - deepIsL) * 100)}%`,
      `L 触地(片段标) ${fmt(stat('L').contactPct, 0)}%  支撑相鞋底 p50 ${fmt(stat('L').soleOn.p50 * 1000)} mm p95 ${fmt(stat('L').soleOn.p95 * 1000)} max ${fmt(stat('L').soleOn.max * 1000)}`
        + `  离地净空 p50 ${fmt(stat('L').clearOff.p50 * 1000)} max ${fmt(stat('L').clearOff.max * 1000)}`,
      `R 触地(片段标) ${fmt(stat('R').contactPct, 0)}%  支撑相鞋底 p50 ${fmt(stat('R').soleOn.p50 * 1000)} mm p95 ${fmt(stat('R').soleOn.p95 * 1000)} max ${fmt(stat('R').soleOn.max * 1000)}`
        + `  离地净空 p50 ${fmt(stat('R').clearOff.p50 * 1000)} max ${fmt(stat('R').clearOff.max * 1000)}`,
      `脚掌俯仰 L ${fmt(stat('L').pitch.min)}°…${fmt(stat('L').pitch.max)}°  R ${fmt(stat('R').pitch.min)}°…${fmt(stat('R').pitch.max)}°`
        + `   膝屈 L ${fmt(stat('L').knee.min)}°…${fmt(stat('L').knee.max)}°  R ${fmt(stat('R').knee.min)}°…${fmt(stat('R').knee.max)}°`,
      `底速：根 ${fmt(sp, 2)} m/s（= 片段实测 ${fmt(autoSp, 2)} 的 ${fmt(sp / (autoSp || 1) * 100, 0)}%）`
        + `　全掌踩地时段占 L ${fmt(flat.L.n, 0)} 段 / R ${fmt(flat.R.n, 0)} 段`,
      `支撑速度的三种口径（差多少 = 根速差多少 = 脚平均滑多少）：`
        + ` 片段触地带 ${fmt(spSeed.band, 3)} · 全掌贴地 ${fmt(spSeed.flat, 3)} · 最低那只脚 ${fmt(spSeed.deep, 3)} m/s`,
      `支点速度（脚掌滚动时真正钉地那个点）： p50 ${fmt(spSeed.pivotP50, 3)} p95 ${fmt(spSeed.pivotP95, 3)} m/s（${spSeed.pivotN} 个采样）`,
      `扫过口径（= 烘焙 naturalSpeed 的定义，一圈扫过的总长 / 一圈时长）： ${fmt(spSeed.sweep, 3)} m/s`,
      `全掌放平时（|俯仰|<${FLAT_DEG}°、鞋底<${PLANT * 1000}mm）**最安静的 0.15 s 里脚还滑了多少**：`
        + ` L ${fmt(flat.L.p50 * 1000, 0)} mm（最差 ${fmt(flat.L.max * 1000, 0)}）`
        + `   R ${fmt(flat.R.p50 * 1000, 0)} mm（最差 ${fmt(flat.R.max * 1000, 0)}）`,
      `　换成"全掌贴地"速度后： L ${fmt(flat.atFlat.L.p50 * 1000, 0)} / R ${fmt(flat.atFlat.R.p50 * 1000, 0)} mm`
        + `　换成"扫过"速度后： L ${fmt(flat.atSweep.L.p50 * 1000, 0)} / R ${fmt(flat.atSweep.R.p50 * 1000, 0)} mm`,
      sim ? `真实低通（τ=${m.p.groundSmooth}s，限幅 ${fmt(m.p.groundMaxStep * 1000)} mm/帧）滞后误差： p50 ${fmt(sim.liftErrP50)} mm  p95 ${fmt(sim.liftErrP95)} mm  max ${fmt(sim.liftErrMax)} mm`
        + `　抬多(脚悬空)占 ${fmt(sim.overPct, 0)}%  骨盆逐帧最大 ${fmt(sim.hipStepMax)} mm` : '',
      `方案·相位表（σ基础=${2}/回压=${6}）： 穿地 ${fmt(plan.s2.penMm)} mm  悬空 p50 ${fmt(plan.s2.hoverP50)} p95 ${fmt(plan.s2.hoverP95)} max ${fmt(plan.s2.hoverMax)} mm`
        + `  逐帧 ${fmt(plan.s2.perFrameMm)} mm/帧  二阶 ${fmt(plan.s2.accel)} mm/帧²`,
      `方案·相位表（σ基础=1/回压=4）： 穿地 ${fmt(plan.s1.penMm)} mm  悬空 p50 ${fmt(plan.s1.hoverP50)} p95 ${fmt(plan.s1.hoverP95)} max ${fmt(plan.s1.hoverMax)} mm`
        + `  逐帧 ${fmt(plan.s1.perFrameMm)} mm/帧  二阶 ${fmt(plan.s1.accel)} mm/帧²`,
      `平滑宽度扫描（base 的宽度；峰加速度对照真人 ≈4 m/s²）：`,
      ...planSweep.map((r) => `　σ=${(r.cyc * 100).toFixed(1)}% 圈： 峰 ${fmt(r.ms2)} m/s²（相位 ${fmt(r.at, 3)}）`
        + ` · 悬空 p95 ${fmt(r.hovP95)} max ${fmt(r.hovMax)} mm · 穿地 ${fmt(r.pen)} mm`),
    ].filter(Boolean);

    const out = {
      id, clip: clip.name, nFrames: clip.nFrames, fps: clip.fps, N,
      fg, lift, soleL: rows.map((r) => r.sL), soleR: rows.map((r) => r.sR),
      liftP2P: pct(lift, 1) - pct(lift, 0), liftPerFrame: perFrame, liftAccel: perFrame2,
      deepIsL, L: stat('L'), R: stat('R'), sim, flat, sp, autoSp, spSeed, plan: { s1: plan.s1, s2: plan.s2 }, rows, text,
    };
    console.log(text.join('\n'));
    return out;
  }

  // ---------------- 实时采样 ----------------
  const tracks = new Map();
  let raf = 0;

  function live(id) {
    const it = recOf(id);
    if (!it) return { error: `找不到 ${id}` };
    const tr = { it, frames: [], fg: footGeom(it) };
    tracks.set(id, tr);
    if (!raf) raf = requestAnimationFrame(step);
    return { ok: true, note: `${id} 开始采样（跑几秒后 __legProbe.liveDump() 看结果）` };
  }

  const _L = mkSole(), _R = mkSole(), _w = new THREE.Vector3(), _up = new THREE.Vector3(0, 0, 1);
  function step() {
    const now = performance.now() / 1000;
    for (const tr of tracks.values()) {
      const it = tr.it, sk = it.rig, inst = it.instance;
      if (!tr.fg || !sk || !inst) continue;
      if (inst.state !== 'walk') continue;          // 只统计走路帧（停步/淡出期速度在降）
      sk.update();
      soleOf(sk, 'L', tr.fg.L, _L);
      soleOf(sk, 'R', tr.fg.R, _R);
      const u = it.mat.uniforms;
      const B = u.uBasis.value;
      const hz = (p) => p.x * B.elements[6] + p.y * B.elements[7] + p.z * B.elements[8]; // 模型 z 在世界里的竖直分量
      const hips = sk.bone('Hips');
      tr.frames.push({
        t: now, sL: _L.sole, sR: _R.sole,
        pL: _L.pitch, pR: _R.pitch,
        hz: hips >= 0 ? sk.pos(hips, _w).z : NaN,
        travel: inst.travel, speed: inst.speed,
        cL: !!(inst.gaitDbg && inst.gaitDbg.contact && inst.gaitDbg.contact.L),
        cR: !!(inst.gaitDbg && inst.gaitDbg.contact && inst.gaitDbg.contact.R),
        upZ: hz(_up),    // 校验：模型 +z 映到世界竖直方向的分量应≈±1
      });
      while (tr.frames.length && now - tr.frames[0].t > 8) tr.frames.shift();
    }
    raf = requestAnimationFrame(step);
  }

  function liveDump(id) {
    const pct = (arr, p) => {
      const a = arr.filter((v) => Number.isFinite(v)).sort((x, y) => x - y);
      return a.length ? a[Math.min(a.length - 1, Math.floor(p * (a.length - 1)))] : NaN;
    };
    const res = {};
    for (const [k, tr] of tracks) {
      if (id && k !== id) continue;
      const F = tr.frames.filter((f) => f.t > 0);
      if (F.length < 10) { res[k] = { error: '样本太少（先在场景里跑几秒）' }; continue; }
      const dts = [];
      for (let i = 1; i < F.length; i++) dts.push(F[i].t - F[i - 1].t);
      const onL = F.filter((f) => f.cL), onR = F.filter((f) => f.cR);
      const both = F.filter((f) => !f.cL && !f.cR);
      let hstep = 0;
      for (let i = 1; i < F.length; i++) hstep = Math.max(hstep, Math.abs(F[i].hz - F[i - 1].hz) * 1000);
      res[k] = {
        n: F.length, win: +(F[F.length - 1].t - F[0].t).toFixed(2),
        dtMed: +pct(dts, 0.5).toFixed(4),
        upZ: +pct(F.map((f) => f.upZ), 0.5).toFixed(3),
        stanceL_sole_mm: { p50: +(pct(onL.map((f) => f.sL), 0.5) * 1000).toFixed(1), p95: +(pct(onL.map((f) => f.sL), 0.95) * 1000).toFixed(1), max: +(pct(onL.map((f) => f.sL), 1) * 1000).toFixed(1) },
        stanceR_sole_mm: { p50: +(pct(onR.map((f) => f.sR), 0.5) * 1000).toFixed(1), p95: +(pct(onR.map((f) => f.sR), 0.95) * 1000).toFixed(1), max: +(pct(onR.map((f) => f.sR), 1) * 1000).toFixed(1) },
        // 两只脚都算"没踩地"的帧占比（鞋底 > 4 mm）
        airborne: +(both.length / F.length * 100).toFixed(1),
        hipsStepMax_mm: +hstep.toFixed(1),
        hipsBob_mm: +((pct(F.map((f) => f.hz), 1) - pct(F.map((f) => f.hz), 0)) * 1000).toFixed(1),
      };
    }
    console.table(Object.entries(res).map(([k, v]) => ({ id: k, ...v })));
    return res;
  }

  const api = { profile, live, liveDump, footGeom: (id) => footGeom(recOf(id)), tracks };
  window.__legProbe = api;
  return api;
}
