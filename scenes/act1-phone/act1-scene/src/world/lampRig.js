// lampRig —— 灯亮度状态 → 材质/顶点色的**唯一写入口**（纯 JS，不依赖 THREE / WebGL / DOM）。
//
// 职责
//   1. 把 guidance.js 算出的目标亮度（fixture 粒度 + chunk 级装饰亮度）平滑成当前亮度，
//      并按真实 dt 写进 lamp batch 的顶点色（color = lampColorBase × glow）与 per-chunk
//      材质色（= 环境灯色）。
//   2. 单帧颜色变化硬上限 COLOR_SLEW × dt（seek 重建除外），从结构上消灭"灯闪/硬跳"。
//   3. 顶点归属（rec.lampVertexOwner，由 kit.finalize 用空间最近 fixture 计算）决定每个
//      顶点听哪盏灯；未归属顶点算"装饰发光"，只听 chunk 级装饰亮度。
//
// 不变量
//   · 运行时除本模块外**没有任何代码写** lampColorAttr / lampMaterial.color（构造期除外）。
//   · 新 chunk 首帧直接 snap 到目标（避免整块白灯闪一帧），之后一律平滑 + 限速。
//   · 渐变过程中 attr.array 与内部 prev 缓冲始终一致；只有真的变了才置 needsUpdate。
//
// 调试开关
//   · ?lampDebug=1 在 window.__LAMP_RIG 暴露本实例（由 guidance 接线）。
export const RIG_DEFAULTS = {
  // 亮度指数逼近速率（1/s）。第二轮 7-a：光球转向时灯流要"连续过渡、不跳变"，
  // 时间常数 tau = 1/rate = 0.286s（落在用户要求的 0.25–0.4s 区间；第一轮 5.0 = 0.2s 偏快）。
  rate: 3.5,
  eps: 0.0015,      // 亮度差小于此值直接吸附到目标（避免无限小步长）
  slew: 40,         // 颜色最大变化速度（units / s），与 lampLogic.COLOR_SLEW 同源
  writeEps: 1e-6,   // 顶点色写入阈值
};

const _clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

export class LampRig {
  constructor(opts = {}) {
    this.rate = opts.rate ?? RIG_DEFAULTS.rate;
    this.eps = opts.eps ?? RIG_DEFAULTS.eps;
    this.slew = opts.slew ?? RIG_DEFAULTS.slew;
    this.writeEps = opts.writeEps ?? RIG_DEFAULTS.writeEps;
    this._color = { r: 1, g: 1, b: 1 };
    this._hasColor = false;
    this.stats = { chunks: 0, fixtures: 0, wroteChunks: 0, wroteVerts: 0, snapChunks: 0 };
  }

  /** 停靠一个 chunk：按当前 fixture/顶点数建立（或复用）亮度状态；顶点归属只算一次。 */
  attach(rec) {
    const nFx = rec.fixtures ? rec.fixtures.length : 0;
    const nV = rec.lampVertexCount || (rec.lampColorAttr ? rec.lampColorAttr.count : 0);
    let st = rec.lampState;
    if (st && st.nFx === nFx && st.nV === nV && st.owner) return st;
    const owner = this._ownerOf(rec, nFx, nV);
    const base = rec.lampColorBase;
    st = rec.lampState = {
      nFx, nV, owner,
      glow: new Float32Array(nFx),
      targets: new Float32Array(nFx),
      decor: 0.06,
      decorTarget: 0.06,
      prev: base && base.length === nV * 3 ? new Float32Array(base) : new Float32Array(nV * 3),
      init: false,
    };
    return st;
  }

  /** 顶点归属：优先用 kit.finalize 的空间归属；缺省时退回 fixture 区间（旧/合成 world）。 */
  _ownerOf(rec, nFx, nV) {
    if (rec.lampVertexOwner && rec.lampVertexOwner.length === nV) return rec.lampVertexOwner;
    const owner = new Int16Array(nV).fill(-1);
    const fixtures = rec.fixtures || [];
    for (let i = 0; i < nFx; i++) {
      const fx = fixtures[i];
      const a = Math.max(0, fx.vStart | 0);
      const b = Math.min(nV, fx.vEnd === undefined ? nV : fx.vEnd | 0);
      for (let v = a; v < b; v++) if (owner[v] < 0) owner[v] = i;
    }
    return owner;
  }

  /** 环境灯色的限速逼近（所有 per-chunk 材质色共用一个值）。 */
  _envColor(envColor, dt) {
    if (!envColor) return this._hasColor ? this._color : null;
    const r = +envColor.r, g = +envColor.g, b = +envColor.b;
    if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) {
      return this._hasColor ? this._color : null;
    }
    if (!this._hasColor) {
      this._color.r = r; this._color.g = g; this._color.b = b;
      this._hasColor = true;
      return this._color;
    }
    const lim = this.slew * dt;
    this._color.r += _clamp(r - this._color.r, -lim, lim);
    this._color.g += _clamp(g - this._color.g, -lim, lim);
    this._color.b += _clamp(b - this._color.b, -lim, lim);
    return this._color;
  }

  /**
   * 每帧收敛 + 写色（唯一写入口）。**必须在任何 early-return 之前调用**。
   * @param {number} dt 真实帧间隔（秒，已由调用方消毒）
   * @param {{chunks:Map}} world
   * @param {{r:number,g:number,b:number}|null} envColor 环境灯色（env.state.lampColor）
   * @returns {{chunks:number,fixtures:number,wroteChunks:number,wroteVerts:number,snapChunks:number}}
   */
  step(dt, world, envColor) {
    return this._run(dt, world, envColor, false);
  }

  /** seek / 重建：不做平滑与限速，立刻把当前目标写成最终色（确定性重建，无历史依赖）。 */
  snap(world, envColor) {
    return this._run(0, world, envColor, true);
  }

  _run(dt, world, envColor, snap) {
    const stats = this.stats;
    stats.chunks = 0; stats.fixtures = 0; stats.wroteChunks = 0; stats.wroteVerts = 0; stats.snapChunks = 0;
    if (!world || !world.chunks) return stats;
    const color = snap
      ? (envColor && Number.isFinite(+envColor.r) ? (this._color.r = +envColor.r, this._color.g = +envColor.g, this._color.b = +envColor.b, this._hasColor = true, this._color) : this._envColor(null, 0))
      : this._envColor(envColor, dt);
    const maxStep = snap ? Infinity : this.slew * dt;
    const k = snap ? 1 : 1 - Math.exp(-this.rate * Math.max(0, dt));
    for (const rec of world.chunks.values()) {
      if (!rec.hasLamp || !rec.lampColorAttr || !rec.lampColorBase || !rec.lampMaterial) continue;
      const st = this.attach(rec);
      if (st.nV <= 0) continue;
      stats.chunks++;
      stats.fixtures += st.nFx;
      let teleport = snap;
      if (teleport) {
        // seek/重建 或 新 chunk：直接落到目标（不做历史平滑，保证确定性重建）
        st.glow.set(st.targets);
        st.decor = st.decorTarget;
        if (!st.init) { st.init = true; stats.snapChunks++; }
      } else if (!st.init) {
        // 新 chunk：首帧直接落到目标，绝不整块白灯闪一帧
        st.glow.set(st.targets);
        st.decor = st.decorTarget;
        st.init = true;
        teleport = true;
        stats.snapChunks++;
      } else {
        for (let i = 0; i < st.nFx; i++) {
          const t = st.targets[i];
          let g = st.glow[i] + (t - st.glow[i]) * k;
          if (Math.abs(t - g) <= this.eps) g = t;
          st.glow[i] = g;
        }
        let d = st.decor + (st.decorTarget - st.decor) * k;
        if (Math.abs(st.decorTarget - d) <= this.eps) d = st.decorTarget;
        st.decor = d;
      }
      const wrote = this._write(rec, st, color, teleport ? Infinity : maxStep);
      if (wrote > 0) { stats.wroteChunks++; stats.wroteVerts += wrote; }
    }
    return stats;
  }

  /** 把当前亮度写进顶点色 + 材质色；返回实际变动的顶点数（0 = 无需 needsUpdate）。 */
  _write(rec, st, color, maxStep) {
    const attr = rec.lampColorAttr;
    const base = rec.lampColorBase;
    const arr = attr.array;
    const prev = st.prev;
    const owner = st.owner;
    const nV = st.nV;
    const glow = st.glow;
    const decor = st.decor;
    const eps = this.writeEps;
    let changed = 0;
    for (let v = 0; v < nV; v++) {
      const o = owner[v];
      const g = o >= 0 ? glow[o] : decor;
      const i3 = v * 3;
      for (let c = 0; c < 3; c++) {
        const k = i3 + c;
        let target = base[k] * g;
        const p = prev[k];
        let d = target - p;
        if (d > maxStep) d = maxStep; else if (d < -maxStep) d = -maxStep;
        if (d > eps || d < -eps) {
          const nv = p + d;
          arr[k] = nv;
          prev[k] = nv;
          changed++;
        } else if (arr[k] !== p) {
          arr[k] = p;
        }
      }
    }
    if (changed) attr.needsUpdate = true;
    if (color && rec.lampMaterial.color) {
      rec.lampMaterial.color.copy(color);
    }
    return changed;
  }

  /** 调试/测试快照：chunk 级目标与当前亮度。 */
  snapshot(world) {
    const lamps = { chunks: [], chunksWithLamp: 0, fixtures: 0, decorated: 0, wroteChunks: 0, wroteVerts: 0 };
    if (!world || !world.chunks) return lamps;
    for (const rec of world.chunks.values()) {
      if (!rec.hasLamp || !rec.lampColorAttr) continue;
      lamps.chunksWithLamp++;
      const st = rec.lampState;
      if (!st) continue;
      lamps.fixtures += st.nFx;
      let decorated = 0;
      for (let v = 0; v < st.nV; v++) if (st.owner[v] < 0) decorated++;
      if (decorated) lamps.decorated += decorated;
      lamps.chunks.push({
        key: rec.cx + ',' + rec.f,
        targets: Array.from(st.targets),
        glow: Array.from(st.glow),
        decor: +st.decor.toFixed(4),
        decorTarget: +st.decorTarget.toFixed(4),
        decorated,
      });
    }
    lamps.wroteChunks = this.stats.wroteChunks;
    lamps.wroteVerts = this.stats.wroteVerts;
    return lamps;
  }
}

/** 单例式便利构造（guidance 内部默认用它，也可由 App 注入自己的实例）。 */
export function createLampRig(opts) {
  return new LampRig(opts);
}
