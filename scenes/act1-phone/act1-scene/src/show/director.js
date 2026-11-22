// 第一幕 · 导演（Director）—— 剧情/演出的唯一时间裁决点
//
// 职责（且仅此）：
//   1. 推进 ShowClock（真实时间，可 seek）；
//   2. 按确定性时间表把消息推进 messages（过场台词与噪声任务**同一条队列**，用户 U5 硬要求）；
//   3. 三段过场 cue（震动/提示音/视线拉扯/光球反应），**不锁输入、不切镜头、不碰手机姿态**；
//   4. 把 clock 派生成 env/post 的视觉曲线（唯一写入口）；
//   5. 低电量提示、行人停生成（t≥66s 由时间驱动）；
//   6. 电量耗尽（t≥120s）后：任意楼梯 → trip.begin()（只一次）。
//
// 不负责：相机运动、手机姿态、光球位置、行人模拟、字幕投影、渲染 —— 那些由各自模块每帧自行更新，
// Director 只调用它们的窄接口（可选链调用，模块缺失时降级不崩，便于分阶段集成）。

import { SHOW, batteryAt, sunTAt, cutsceneIndexAt } from '../core/clock.js';

// R14：低电量自动快走（R13 保留）；硬保底传送已删除（用户硬要求：不传送，玩家自然走进楼梯）
const WALK_FAST_MUL = 1.35;          // 低电量自动快走倍率（与 Shift 4.35 相乘 ≈5.87）
const WALK_FAST_RAMP = 0.175;        // 每秒变化率（0.35 / 2s）
import { SCENARIO, NO_PEDESTRIAN_T, SHOW_TUNING } from './scenario.js';

export class Director {
  constructor({ clock, scenario = SCENARIO, parts = {}, params = null }) {
    this.clock = clock;
    this.scenario = scenario;
    this.parts = parts;
    this.params = params || (typeof location !== 'undefined' ? new URLSearchParams(location.search) : null);
    this.manualSun = !!(this.params && this.params.get('sun') === 'manual');

    this.phase = 'idle';        // idle | run | trip | end
    this.beatIndex = -1;        // 已触发的过场数 - 1
    this.drained = false;
    this.started = false;

    this._msgCursor = 0;        // 已推送到的 plan 下标
    this._cueCursor = 0;        // 已触发的过场下标
    this._batteryCueMax = 0;    // 已触发的低电量提示档数
    this._pedOff = false;
    this._drainAnnounced = false;

    this.log = [];              // 调试：最近 32 条事件（{t,kind,info}）
    this._lastBatteryPct = SHOW.batteryStart;
  }

  // ---------------------------------------------------------------- 生命周期
  /** 点「进入」：开始计时。幂等（重复调用不重置时钟）。 */
  begin() {
    if (this.started) return;
    this.started = true;
    this.phase = 'run';
    this.clock.start();
    this.parts.orb?.spawnAhead?.(this.parts.player, true);
    this._envPost(0);
    this._log('begin', 0);
  }

  /** 调试/测试：跳到 t，确定性重建所有时间轴状态（消息、cue、行人开关、env/post） */
  seek(t) {
    this.started = true;
    this.phase = 'run';
    const tt = this.clock.seek(t);
    this._rebuild(tt);
    return tt;
  }

  /** 暂停（外壳 pause / 页面隐藏）：不推进时间，但视觉曲线维持当前 t */
  setPaused(p) {
    if (p) this.clock.pause(); else this.clock.resume();
  }

  // ---------------------------------------------------------------- 每帧
  /** @param dt 帧间隔（秒，仅用于子模块；时间轴由 ShowClock 用真实时间推进）
   *  @param now 可选：注入真实时间戳（测试/确定性重建用；不传则取 performance.now） */
  update(dt, now) {
    const clock = this.clock;
    clock.update(now === undefined ? undefined : now, dt);
    const t = clock.t;
    this._lastBatteryPct = batteryAt(t);

    if (!this.started) return;            // 预载/启动层期间：不产生任何剧情

    // ① 消息计划（台词 + 任务，同一队列，唯一路径）
    this._pumpMessages(t);

    // ② 过场 cue
    this._pumpCutscenes(t);

    // ③ 视觉曲线（env/post 唯一写入口）
    this._envPost(t);

    // ④ 低电量提示
    this._pumpBatteryCues(t);

    // ⑤ 行人停生成（时间驱动，t≥66s）
    if (!this._pedOff && t >= NO_PEDESTRIAN_T) {
      this._pedOff = true;
      const ped = this.parts.pedestrians;
      if (ped && typeof ped.setSpawnEnabled === 'function') ped.setSpawnEnabled(false);
      this._log('pedestrians-off', t);
    }

    // ⑥ 电量耗尽 + 任意楼梯 → 绊倒（唯一触发路径；只一次）
    if (!this.drained && clock.drained) {
      this.drained = true;
      this._log('drained', t);
      // 低电量 1% 的提示音已由 batteryCues 在 battery<=1 时触发，这里只加"张力峰值"
      this._cue('audio', 'tension-peak');
    }
    if (this.drained && !this._tripActive()) this._maybeTrip(t);

    // ⑦ 移动单写者：低电量自动快走（仅 director 写 player.walkSpeedMul）
    this._updateWalkSpeed(dt, t);

    // ⑧ phase
    if (this._tripActive()) this.phase = 'trip';
    if (this._outroDone()) this.phase = 'end';
  }

  // ---------------------------------------------------------------- 内部
  /** 消息队列取数：顶层 parts.messages 与 parts.phone.messages 两种装配形态都支持
   *  （assemble 把 messages 放在 phone bundle 下；契约 §15.1 也允许顶层注入）。
   *  历史事故：director 只读顶层 → 过场/任务消息全部静默丢失（qa-perf e2e-cutscenes 抓到）。 */
  _messages() {
    const parts = this.parts || {};
    if (parts.messages && typeof parts.messages.push === 'function') return parts.messages;
    const phone = parts.phone;
    if (phone && phone.messages && typeof phone.messages.push === 'function') return phone.messages;
    return null;
  }

  _pumpMessages(t) {
    const plan = this.scenario.messagePlan || [];
    const messages = this._messages();
    if (!messages || typeof messages.push !== 'function') {
      // 没消息模块也要推进游标，避免每帧重复尝试
      while (this._msgCursor < plan.length && plan[this._msgCursor].at <= t) this._msgCursor++;
      return;
    }
    while (this._msgCursor < plan.length && plan[this._msgCursor].at <= t) {
      const item = plan[this._msgCursor++];
      try {
        messages.push(item.group, { ...item.line });
      } catch (e) { this._log('msg-push-fail', t, String(e)); }
    }
  }

  _pumpCutscenes(t) {
    const cutscenes = this.scenario.cutscenes || [];
    while (this._cueCursor < cutscenes.length && cutscenes[this._cueCursor].at <= t) {
      const idx = this._cueCursor++;
      const c = cutscenes[idx];
      this.beatIndex = idx;
      const cue = c.cue || {};
      // 震动/提示音/视线轻拉（不锁输入、不碰手机姿态）
      this._cue('audio', cue.audio || 'notify');
      const control = this.parts.phone && this.parts.phone.control;
      if (cue.gazePull && control && typeof control.pullAttention === 'function') {
        control.pullAttention({ hold: cue.hold ?? SHOW_TUNING.cutsceneHoldSec });
      }
      // 光球反应
      const orb = this.parts.orb;
      if (orb) {
        try {
          if (cue.orb === 'spawn' && typeof orb.spawnAhead === 'function') orb.spawnAhead(this.parts.player);
          else if (typeof orb.hold === 'function') orb.hold(cue.hold ?? 0.9, idx === (cutscenes.length - 1) ? 'sink' : 'hold');
        } catch (e) { this._log('orb-cue-fail', t, String(e)); }
      }
      this._log('cutscene', t, idx);
    }
  }

  _envPost(t) {
    const { env, post } = this.parts;
    if (env && typeof env.setT === 'function' && !this.manualSun) {
      const want = sunTAt(t);
      if (Math.abs(want - env.sunT) > 0.0006) env.setT(want);
    }
    if (post) {
      const progress = t / SHOW.duration;
      const unread = this._unread();
      if (typeof post.applyStory === 'function') {
        post.applyStory(Math.min(1, progress), unread, this.clock.drained);
      } else {
        // 过渡期兼容：render-visual 的 applyStory 落地前用旧入口
        if (typeof post.setStoryTime === 'function') post.setStoryTime(Math.min(1, progress));
        if (typeof post === 'object' && 'focus' in post) post.focus = Math.max(0.55, 1 - 0.02 * unread);
      }
    }
  }

  _pumpBatteryCues(t) {
    const cues = this.scenario.batteryCues || [];
    const battery = batteryAt(t);
    while (this._batteryCueMax < cues.length && battery <= cues[this._batteryCueMax].pct) {
      this._cue('audio', cues[this._batteryCueMax].cue);
      this._batteryCueMax++;
    }
  }

  _maybeTrip(t) {
    const { player, world, trip } = this.parts;
    if (!player || !world || !trip || typeof trip.begin !== 'function') return;
    if (!SHOW_TUNING.tripRequiresDrained) return;
    if (!(player.vy < -0.05) || !player.vel || Math.hypot(player.vel.x, player.vel.z) < 0.12) return;
    let onStairs = false;
    try {
      onStairs = !!(world.isOnStairs && world.isOnStairs(player.pos.x, player.pos.z, player.feet));
    } catch (e) { onStairs = false; }
    if (!onStairs) return;
    try {
      trip.begin({ reason: 'stairs', t });
      this.phase = 'trip';
      this._cue('audio', 'trip');
      this._log('trip', t);
    } catch (e) { this._log('trip-fail', t, String(e)); }
  }

  /** R13：低电量自动快走（唯一写者；2s ramp 到 1.35；trip 时归 1） */
  _updateWalkSpeed(dt, t) {
    const pl = this.parts && this.parts.player;
    if (!pl) return;
    if (this._tripActive()) { pl.walkSpeedMul = 1; return; }
    const target = batteryAt(t) <= 10 ? WALK_FAST_MUL : 1;
    const cur = Number.isFinite(pl.walkSpeedMul) ? pl.walkSpeedMul : 1;
    const step = WALK_FAST_RAMP * Math.max(0, Math.min(0.1, Number(dt) || 0));
    let next = cur + Math.max(-step, Math.min(step, target - cur));
    if (Math.abs(next - target) < 0.004) next = target;
    pl.walkSpeedMul = next;
  }

  // ---------------------------------------------------------------- 重建（seek）
  _rebuild(t) {
    const messages = this._messages();
    if (messages && typeof messages.seek === 'function') {
      messages.seek(t, this.scenario.messagePlan);
      this._msgCursor = 0;
      const plan = this.scenario.messagePlan || [];
      while (this._msgCursor < plan.length && plan[this._msgCursor].at <= t) this._msgCursor++;
    } else {
      this._msgCursor = 0;
      this._pumpMessages(t);
    }

    // 过场：已发生的过场标记为已触发（不重复播放 cue）
    const cutscenes = this.scenario.cutscenes || [];
    this._cueCursor = 0;
    while (this._cueCursor < cutscenes.length && cutscenes[this._cueCursor].at <= t) this._cueCursor++;
    this.beatIndex = this._cueCursor - 1;

    // 低电量提示档数
    const battery = batteryAt(t);
    const cues = this.scenario.batteryCues || [];
    this._batteryCueMax = cues.filter((c) => battery <= c.pct).length;

    // 行人开关
    this._pedOff = t >= NO_PEDESTRIAN_T;
    const ped = this.parts.pedestrians;
    if (ped && typeof ped.setSpawnEnabled === 'function') ped.setSpawnEnabled(!this._pedOff);

    // 光球在入场时已经出现，跳时回看同样从当前玩家位置初始化。
    {
      const orb = this.parts.orb;
      if (orb && typeof orb.spawnAhead === 'function' && typeof orb.isVisible === 'function' && !orb.isVisible()) {
        try { orb.spawnAhead(this.parts.player, true); } catch (e) { /* 调试路径降级 */ }
      }
    }

    this.drained = t >= SHOW.duration;
    this._drainAnnounced = this.drained;
    // R14：seek 重建 75s 新时间轴状态（快走确定性重置；不再有硬保底传送）
    {
      const pl = this.parts && this.parts.player;
      if (pl) pl.walkSpeedMul = batteryAt(t) <= 10 ? WALK_FAST_MUL : 1;
    }
    this._envPost(t);
    this._log('seek', t);
  }

  // ---------------------------------------------------------------- 辅助
  _unread() {
    const m = this._messages();
    return m && Number.isFinite(m.unread) ? m.unread : 0;
  }

  _tripActive() {
    const trip = this.parts.trip;
    return !!(trip && trip.active);
  }

  _outroDone() {
    const outro = this.parts.outro;
    return !!(outro && outro.done);
  }

  _cue(kind, name) {
    if (kind === 'audio') {
      const audio = this.parts.audio;
      if (audio && typeof audio.cue === 'function') {
        try { audio.cue(name); } catch (e) { this._log('audio-fail', this.clock.t, name); }
      }
    }
  }

  _log(kind, t, info) {
    this.log.push({ kind, t: Math.round((t || 0) * 1000) / 1000, info: info ?? null });
    if (this.log.length > 32) this.log.shift();
  }

  /** 可序列化快照（测试/回归用） */
  snapshot() {
    return {
      phase: this.phase,
      t: this.clock.t,
      progress: this.clock.progress,
      battery: this.clock.battery,
      drained: this.drained,
      beatIndex: this.beatIndex,
      tripActive: this._tripActive(),
      messages: this._msgCursor,
      pedestriansOn: !this._pedOff,
    };
  }
}
