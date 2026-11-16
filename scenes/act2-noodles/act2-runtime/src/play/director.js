// 时间轴 / 演出序列。
// 一步一个对象：{ type, dur, ...args }，type 由 handler 注册表决定。
// 加新逻辑 = 注册一个新 type，或往 CONFIG.ending.steps 里加一步；不用改这个文件。
export class Director {
  constructor(ctx) {
    this.ctx = ctx;
    this.handlers = new Map();
    this.seq = null; this.idx = 0; this.t = 0; this.onDone = null;
    this.running = false;
    this.seed = Math.random() * 1000;
  }

  register(type, fn) { this.handlers.set(type, fn); return this; }

  play(steps, onDone = null) {
    // 深拷贝一层并清掉上一次运行残留的 _from/_to，
    // 否则 parallel 里的子步骤（不会被 {...s} 复制到）会带着旧起点重播。
    const clone = (s) => {
      const c = { ...s };
      delete c._from; delete c._to;
      if (s.steps) c.steps = s.steps.map(clone);
      return c;
    };
    this.seq = steps.map(clone);
    this.idx = 0; this.t = 0; this.onDone = onDone; this.running = true;
  }

  stop() { this.seq = null; this.running = false; }

  update(dt) {
    if (!this.running || !this.seq) return;
    let guard = 0;
    while (this.running && this.idx < this.seq.length && guard++ < 64) {
      const st = this.seq[this.idx];
      this.t += dt;
      const p = st.dur > 0 ? Math.min(1, this.t / st.dur) : 1;
      this._run(st, p);
      if (p < 1) return;                       // 还没走完，下一帧继续
      this.t = 0; this.idx++;
      dt = 0;                                   // 同一帧内连跑零时长步骤
    }
    if (this.running && this.idx >= this.seq.length) {
      this.seq = null; this.running = false;
      const cb = this.onDone; this.onDone = null;
      if (cb) cb();
    }
  }

  _run(st, p) {
    if (st.type === 'parallel') {
      for (const sub of st.steps) this._run(sub, p);
      return;
    }
    const h = this.handlers.get(st.type);
    if (h) h(p, this.ctx, st);
    else if (st.type !== 'wait') console.warn('[director] 未注册的步骤类型:', st.type);
  }
}

// --- 内置步骤 ------------------------------------------------------------
const smooth = (p) => p * p * (3 - 2 * p);   // 缓入缓出

export function installDefaultSteps(director) {
  // 相机对准某点（ctx.refs 里的名字），用最短弧
  director.register('aim', (p, ctx, st) => {
    const target = ctx.refs[st.at];
    if (!target || !ctx.camera) return;
    const { yaw, pitch } = ctx.camera.bearingTo(target);
    const k = st.ease ? st.ease(p) : p;
    ctx.camera.easeTo(yaw, pitch, k);
  });

  // 推镜：把眼睛从当前位置沿直线推到"目标点 + 水平后退 dist + 高度 dy"，
  // 全程对准目标。起点在第一帧记下来（步骤对象每次 play 都会重新克隆）。
  director.register('dolly', (p, ctx, st) => {
    const cam = ctx.camera, target = ctx.refs[st.at], up = ctx.up;
    if (!cam || !target || !up) return;
    if (!st._from) {
      const back = cam.eye.clone().sub(target);
      back.addScaledVector(up, -back.dot(up));        // 只留水平分量
      if (back.lengthSq() < 1e-8) back.set(0, 0, 1);
      back.normalize();
      st._from = cam.eye.clone();
      st._to = target.clone()
        .addScaledVector(back, st.dist ?? 2.0)
        .addScaledVector(up, st.dy ?? 0.03);
    }
    const k = smooth(p);
    cam.eye.copy(st._from).lerp(st._to, k);
    const { yaw, pitch } = cam.bearingTo(target);
    cam.yaw = yaw; cam.pitch = pitch;                  // 边走边对准
  });

  // 通道线性变化（steam / fog / 任意自定义通道）
  // from 必须在第一帧固定住，否则每帧都把当前值当起点，曲线会走样。
  director.register('ramp', (p, ctx, st) => {
    if (st._from === undefined) st._from = st.from ?? ctx.channels[st.channel] ?? 0;
    const k = st.ease ? st.ease(p) : p;
    ctx.channels[st.channel] = st._from + (st.to - st._from) * k;
  });

  // 全屏色块
  director.register('wash', (p, ctx, st) => {
    if (!ctx.wash) return;
    ctx.wash(st.color || '#fff', st.dur > 0 ? p : 1);
  });

  director.register('emit', (p, ctx, st) => {
    if (p >= 1 && ctx.emit) ctx.emit(st.name, st.payload);
  });

  director.register('wait', () => {});
}
