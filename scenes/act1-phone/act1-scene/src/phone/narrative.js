// 第一幕的目标链：电话那头的人一直在换地方，你一直追不上。
//
// 结构：每段 = 过场（自动举起手机看消息）→ 光点出现 → 走到跟前 → 下一段。
// 过场期间键鼠全部阻塞，结束后恢复。

import { CFG } from '../config.js';
import { messages } from './messages.js';

const CHUNK = CFG.chunk;
const FLOOR_H = CFG.floorH;

// 楼层映射：代码 index 0=一楼 / 1=二楼 / 2=三楼 / 3=四楼 / 4=五楼
// 出生在五楼（index 4）；光点依次在 四楼(3) → 三楼(2) → 一楼(0)
//   第一次下 1 层，第二次下 1 层，最后一次连下 2 层
//
// ★ zOff 全为 0（2026-11-13，Lead 指令）：剧情点必须落在**走廊中心线 z=12**。
//   旧值 6.7 → 世界 z≈18.7，在走廊外的房间/楼梯带里，光球飞到走廊尽头就不知道该往哪走
//   （用户设计"全程走廊只有左右"）。_worldPos 里 0.5*CHUNK + 0 = 12 = 走廊中心。
const BEATS = [
  {
    floor: 3, cx: 2, zOff: 0, radius: 8, group: 'f1',
    lines: [
      { from: '我', me: true, kind: 'story', text: '你充电宝借我用下呗，手机快没电了' },
      { from: '林小雨', kind: 'story', text: '我在四楼自习室，你来四楼吧' },
    ],
  },
  {
    floor: 2, cx: -2, zOff: 0, radius: 8, group: 'f1',
    lines: [{ from: '林小雨', kind: 'story', text: '我去上个厕所，你来三楼找我吧' }],
  },
  {
    floor: 0, cx: 5, zOff: 0, radius: 8, group: 'f1',
    lines: [
      { from: '林小雨', kind: 'story', text: '我刚上完厕所，我在教学楼一楼大门口' },
      { from: '我', me: true, kind: 'story', text: '你能不能别再动了，手机真要没电了' },
      { from: '林小雨', kind: 'story', text: '好的好的' },
    ],
  },
];

const SEARCH = 0;
const CUTSCENE = 1;
const FINAL = 2;
const TRIP = 3; // 绊倒 → 直坠 → 黑场（无限向下后的收尾，不再依赖具体楼层）

// 三段过场的触发时间（秒，第一幕 elapsed；0→120s 对应电量 21%→1%）。
// 用户/Lead 定的节奏：10 / 45 / 85 —— 最后 35 秒留给"光球引导走位 → 走进楼梯间摔倒"。
// 规则：第 i 段过场不早于 CUT_AT[i]；如果玩家先走到光球，会等时间点到了再切过场。
const CUT_AT = [10, 45, 85];

// 电量阈值（旧设计 §4.7；2026-11-12 用户指令后**已全部停用**，只保留常量供旧测试引用）
//   现在的电量是严格时间曲线（story.js：120s 21%→1%），快走/倒计时/自动摔倒都已移除；
//   摔倒只由 act1-world 在玩家走进楼梯间时调用 triggerTrip()。
const FAST_BATTERY = 10;
const TRIP_BATTERY = 3;
const TRIP_COUNTDOWN = 35;
const TRIP_FADE_AT = 0.9; // trip 开始多少秒后切黑场
const FAST_MUL = 1.55;

import { setLookOverride } from './overrideLog.js';

export class Narrative {
  constructor({ story, phone, player, input, beacon, camera }) {
    this.story = story;
    this.phone = phone;
    this.player = player;
    this.input = input;
    this.beacon = beacon;
    this.camera = camera;

    this.state = SEARCH;
    this.beat = 0;
    this.started = false;
    this.seq = [];
    this.seqT = 0;
    this.finalT = 0;
    this.onBeat = null; // (index) => void，给内容层的钩子

    // 由 main.js 在两行里注入（不注入也能跑：退化 = 不确保楼梯 / 不走 trip 转场）
    this.world = null;
    this.outro = null;

    this._fastWalk = false;
    this._countdownAt = 0;
    this._lastStairCheck = 0;
    this._tripStart = 0;
    this._outroStarted = false;
    this.stairInfo = null;
    this._tripLatched = false; // 1% + 任意楼梯 触发摔倒只一次
  }

  /** 兼容旧字段：低电量快走已取消（用户 2026-11-12 指令），恒 false */
  get fastWalk() {
    return false;
  }

  get currentBeat() {
    return BEATS[this.beat] || null;
  }

  _worldPos(b) {
    return {
      x: (b.cx + 0.5) * CHUNK,
      y: b.floor * FLOOR_H + 1.6,
      z: (b.zOff === 0 ? 0.5 : 0.5) * CHUNK + b.zOff,
    };
  }

  /**
   * 当前叙事目标的世界坐标（引导寻路用）。
   * 光球（orb.js）自己会沿路径飞行，所以这里给出的是**剧情节点**的位置，
   * 不是光球当前位置——否则 guide 会拿光球当目标，路径会绕着光球转。
   */
  get targetPos() {
    const b = this.currentBeat;
    return b ? this._worldPos(b) : { ...this.beacon.pos };
  }

  /**
   * 剧情提示（2026-11-13 用户指令：**去掉一切"剧本特殊处理"**）。
   *
   * 旧实现：强制进玩手机模式 / 自动 __QQ.open 打开会话 / 5.4s 后自动 close /
   *         锁键鼠 5.9s / 自己控制 lookOverride —— 和新的视线驱动状态机冲突，
   *         用户实测表现就是"林小雨那段消息之后手机动画卡住"。
   *
   * 现在只做一件事：把这段剧情消息按**和普通消息完全相同的路径** push 进 messages 队列
   * （同一个队列、同一套横幅/动画时序、同一个上限），然后等 2.2s 让横幅自然出现/消失。
   * 不锁输入、不碰手机姿态、不切 view —— 文案/发送者不同而已。
   */
  _startCutscene() {
    this.state = CUTSCENE;
    this.started = true;
    this.seqT = 0;
    this.seqStart = performance.now();
    const b = this.currentBeat;

    this.seq = [
      [0.0, () => {
        if (b.lines && b.lines.length) {
          for (const line of b.lines) messages.push(b.group, { ...line, time: '' });
        }
        if (this.onBeat) this.onBeat(this.beat);
      }],
      [2.2, () => {
        this._clearLookOverride('cutscene-end');
        const w = this._worldPos(b);
        this.beacon.show(w.x, w.y, w.z, 1.2);
        // 最后一个光点是"追不到"的：进入 FINAL，之后每帧后退
        if (this.beat >= BEATS.length - 1) {
          this.state = FINAL;
          this.finalT = 0;
          this._finStarted = false;
        } else {
          this.state = SEARCH;
        }
      }],
    ];
  }

  /** 过场/终局结束：lookOverride 必须为 null（不是 falsy）；泄漏则清掉并计数 */
  _clearLookOverride(tag) {
    const p = this.player;
    if (!p) return;
    if (p.lookOverride !== null && p.lookOverride !== undefined) {
      console.warn('[narrative] lookOverride leaked at', tag, p.lookOverride);
      if (typeof window !== 'undefined') window.__IX_LEAK = (window.__IX_LEAK || 0) + 1;
      setLookOverride(p, 'narrative-clear:' + tag, null);
      p.targetYaw = p.yaw;
      p.targetPitch = p.pitch;
    }
  }

  _finale() {
    this._clearLookOverride('finale');
    this.state = FINAL;
    this.finalT = 0;
    this.beacon.hide();
  }

  update(dt) {
    // 绊倒/直坠期间不再推进任何剧情，只走 trip 自己的时间轴
    if (this.state === TRIP) {
      this._updateTrip();
      return;
    }

    // ★ 摔倒：电量到 1% 后，走到**任意一段楼梯**就触发（只一次）。
    //   时间之外不再有任何地点依赖（用户 2026-11-13 指令：光球只是陪走，地点不重要）。
    if (!this._tripLatched && this.story.battery <= 1 && this._onStairsNow()) {
      this._tripLatched = true;
      this.triggerTrip('stairs');
      return;
    }

    if (this.state === CUTSCENE) {
      // 用真实时间推进，低帧率下过场不会拖成几十秒
      this.seqT = (performance.now() - this.seqStart) / 1000;
      for (const [t, fn] of this.seq) {
        if (this.seqT >= t) {
          fn();
          fn.done = true;
        }
      }
      // 执行过的一次性步骤剔除
      this.seq = this.seq.filter(([t, fn]) => !fn.done);
      this._updateBatteryEvents();
      return;
    }

    if (this.state === SEARCH) {
      this._updateBatteryEvents();
      // ★ 纯按时间：下一段过场到点就触发，**不管玩家在哪**（走到哪/站着不动都一样）。
      //   旧逻辑"走到光球(_atBeacon)才推进"已删除（用户 2026-11-13 指令）。
      const nextIdx = this.beat + 1;
      if (nextIdx < BEATS.length && this.story.elapsed >= CUT_AT[nextIdx]) {
        this.beat = nextIdx;
        this._startCutscene();
      }
      return;
    }

    if (this.state === FINAL) {
      this.finalT += dt;
      // 追不到的光点：永远保持在玩家前方 26 米，靠近只会让它后退
      const minX = this.player.pos.x + 26;
      if (this.beacon.pos.x < minX) this.beacon.pos.x = minX;
      // ★ 无限向下：不再依赖"下到 floor 0"。
      // 收尾**不再由电量驱动**（用户 2026-11-12 指令）：电量到 1% 后一直停在 1%，
      // 摔倒只由 act1-world 在玩家按光球引导走进楼梯间时调用 triggerTrip()。
      this._updateBatteryEvents();
    }
  }

  /**
   * 电量不再驱动任何自动行为（用户 2026-11-12 指令）：
   *   · 取消 <10% 快走（含楼梯保证的自动替玩家前进）
   *   · 取消 <3% 倒计时自动掉电
   *   · 取消"电量归零 → 自动摔倒"
   *   · 电量只作为画面/UI 的时间轴（story.js 严格 120s：21% → 1%）
   *
   * 摔倒（trip）现在**只由 act1-world 触发**：玩家按光球引导走进楼梯间时调用
   *   narrative.triggerTrip('stair')
   * triggerTrip() 本身保留不动（含 onTrip 钩子 / 运镜 / 黑场兜底）。
   *
   * 保留本方法是为了兼容 update() 里的既有调用点，避免改 main.js。
   */
  _updateBatteryEvents() {
    this._fastWalk = false;
    if (this.player) this.player.walkSpeedMul = 1;
  }

  /**
   * 确保玩家前进方向 1~2 列内一定有楼梯可下（无限向下的核心契约）。
   * 接口由 act1-world 提供：
   *   world.ensureStairAhead({ x, z, feet, dirX, dirZ, maxCols = 2 })
   *     → { ok: boolean, targets: [{ x, z, f, kind: 'stair' }] }
   * 没注入 world / 接口不存在时返回 false（退化，不报错）。
   */
  _ensureStairs() {
    const w = this.world;
    if (!w || typeof w.ensureStairAhead !== 'function') return false;
    const p = this.player;
    const dirX = -Math.sin(p.yaw);
    const dirZ = -Math.cos(p.yaw);
    try {
      const r = w.ensureStairAhead({
        x: p.pos.x, z: p.pos.z, feet: p.feet, dirX, dirZ, maxCols: 2,
      });
      this.stairInfo = r || null;
      return !!(r && r.ok);
    } catch (e) {
      console.warn('[narrative] ensureStairAhead failed', e);
      return false;
    }
  }

  /**
   * 绊倒 → 楼梯间直坠 → 快切黑。幂等，act1-actors 的"撞人"也可以直接调它。
   * 先做黑场版：失衡（抬头 + 侧倾）→ 相机下沉 → outro fast 黑场。
   * 运镜版等美术资产到位后再替换这一段。
   */
  triggerTrip(reason = '') {
    if (this.state === TRIP) return;
    console.log('[narrative] trip:', reason);
    this.state = TRIP;
    this.tripReason = reason;
    this._tripStart = performance.now();
    this._outroStarted = false;
    // 键鼠全部阻塞：玩家不能再控制
    this.input.keysEnabled = false;
    this.input.enabled = false;
    this.beacon.hide();
    // 失衡：抬头 + 侧倾（lookOverride 会无视 pitchLimit 与鼠标）
    const p = this.player;
    setLookOverride(p, 'narrative-trip', { yaw: p.yaw + 0.42, pitch: Math.min(0.16, p.pitch + 0.62), rate: 9 });
    // 手机仍然举在眼前（黑屏前它一直在视野里，设计 §4.7）
    if (this.phone) this.phone.raiseTarget = 1;
    // act1-actors 的运镜检查点：挂上 onTrip 就由它接管坠落运镜（没挂时走下面的占位黑场版）
    if (this.onTrip) { this.onTrip(this); return; }
  }

  _updateTrip() {
    // 运镜版接管后，这里不再推进自己的时间轴
    if (this.onTrip) return;
    const t = (performance.now() - this._tripStart) / 1000;
    // 0.2s 后开始坠：相机快速下沉（fallOffset 只影响相机，不动物理）
    const fall = Math.min(1, Math.max(0, (t - 0.2) / 0.55));
    this.player.fallOffset = -2.4 * fall * fall;
    // 镜头滚一点，模拟失衡
    this.player.roll = (this.player.roll || 0) - 0.02 * fall;

    // fallback 路径也必须清 lookOverride（正常路径由 trip.js 接管清除）
    if (this._outroStarted) this._clearLookOverride('trip-fallback');
    if (t >= TRIP_FADE_AT && !this._outroStarted) {
      this._outroStarted = true;
      const url = new URLSearchParams(location.search).get('next') || window.__ACT1_END_URL || null;
      if (this.outro) this.outro.start(url, { fast: true });
      else document.body.classList.add('act1-ended');
    }
  }

  /** 第一段过场：纯按时间点触发（不看电量、不看位置；用户 2026-11-13 指令） */
  maybeStart() {
    if (this.started || this.state !== SEARCH) return;
    if (this.story.elapsed < CUT_AT[0]) return;
    this._startCutscene();
  }

  /** 当前是否站在任意楼梯段上（act1-world 的 world.isOnStairs；退化用 feet 判据） */
  _onStairsNow() {
    const p = this.player;
    if (!p) return false;
    const w = this.world;
    if (w && typeof w.isOnStairs === 'function') {
      try { return !!w.isOnStairs(p.pos.x, p.pos.z, p.feet); } catch (e) { /* 退化 */ }
    }
    const h = FLOOR_H;
    const off = Math.abs(p.feet - Math.round(p.feet / h) * h);
    return off > 0.45 && off < h - 0.45;
  }
}
