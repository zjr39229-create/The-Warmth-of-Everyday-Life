// 第一幕的目标链：电话那头的人一直在换地方，你一直追不上。
//
// 结构：每段 = 过场（自动举起手机看消息）→ 光点出现 → 走到跟前 → 下一段。
// 过场期间键鼠全部阻塞，结束后恢复。

import { CFG } from '../config.js';

const CHUNK = CFG.chunk;
const FLOOR_H = CFG.floorH;

// 楼层映射：代码 index 0=一楼 / 1=二楼 / 2=三楼 / 3=四楼 / 4=五楼
// 出生在五楼（index 4）；光点依次在 四楼(3) → 三楼(2) → 一楼(0)
//   第一次下 1 层，第二次下 1 层，最后一次连下 2 层
const BEATS = [
  {
    floor: 3, cx: 2, zOff: 6.7, radius: 8, group: 'f1',
    lines: [
      { from: '我', me: true, kind: 'story', text: '你充电宝借我用下呗，手机快没电了' },
      { from: '林小雨', kind: 'story', text: '我在四楼自习室，你来四楼吧' },
    ],
  },
  {
    floor: 2, cx: -2, zOff: 6.7, radius: 8, group: 'f1',
    lines: [{ from: '林小雨', kind: 'story', text: '我去上个厕所，你来三楼找我吧' }],
  },
  {
    floor: 0, cx: 5, zOff: 6.7, radius: 8, group: 'f1',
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

  /** 过场：进玩手机模式 → 消息一条条出现 → 回列表 → 退出玩手机模式 → 亮起光点 */
  _startCutscene() {
    this.state = CUTSCENE;
    this.started = true;
    this.seqT = 0;
    this.seqStart = performance.now();

    const ph = this.phone;
    const p = this.player;
    this.pre = { raise: ph ? ph.raiseTarget : 0, using: ph ? ph._using : false };
    const hold = { yaw: p.yaw, pitch: p.pitch, rate: 8 };

    this.seq = [
      [0.0, () => {
        // 键鼠全部阻塞
        this.input.keysEnabled = false;
        p.lookOverride = { ...hold };
        this.beacon.hide();
        if (ph) {
          if (ph.raiseTarget < 0.5) ph.raiseTarget = 1; // 收起 → 替玩家按 Q
          // 无论如何都进玩手机模式：景深、姿态、屏幕尺寸都和玩家自己用时一致
          if (!ph._using) ph._enterUse({ keepLook: true, silent: true });
        }
        // 剧情消息：先落进聊天记录，过场扣 1%
        const b = this.currentBeat;
        if (b.lines && b.lines.length) {
          for (const line of b.lines) window.__QQ && window.__QQ.push(b.group, { ...line, time: '' });
        }
        this.story.spendMessage('story');
        if (this.onBeat) this.onBeat(this.beat);
      }],
      // 程序自动点开消息，从 0 条开始一条条揭示
      [0.9, () => {
        const b = this.currentBeat;
        const total = window.__QQ ? window.__QQ.messages.listOf(b.group).length : 0;
        const from = Math.max(0, total - (b.lines ? b.lines.length : 0));
        window.__QQ && window.__QQ.open(b.group, from);
      }],
      [5.4, () => { window.__QQ && window.__QQ.close(); }],
      [5.9, () => {
        // 退出玩手机模式，但手机保持举起 —— 不替玩家收回去
        if (ph && !this.pre.using) ph._exitUse({ keepLook: true, silent: true });

        const b = this.currentBeat;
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
        p.lookOverride = null;
        this.input.keysEnabled = true;
      }],
    ];
  }

  _advanceBeat() {
    this.beat++;
    this._startCutscene();
  }

  _finale() {
    this.state = FINAL;
    this.finalT = 0;
    this.beacon.hide();
  }

  update(dt) {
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
      return;
    }

    if (this.state === SEARCH) {
      const b = this.currentBeat;
      if (!b) return;
      const w = this._worldPos(b);
      const dx = this.player.pos.x - w.x;
      const dz = this.player.pos.z - w.z;
      const dy = this.player.pos.y - (b.floor * FLOOR_H);
      const flat = Math.hypot(dx, dz);
      if (flat < b.radius && Math.abs(dy) < 2.5) this._advanceBeat();
      return;
    }

    if (this.state === FINAL) {
      this.finalT += dt;
      // 追不到的光点：永远保持在玩家前方 26 米，靠近只会让它后退
      const minX = this.player.pos.x + 26;
      if (this.beacon.pos.x < minX) this.beacon.pos.x = minX;
      // 只有真正下到底层才开始掉电倒计时，保证"到一楼"这件事一定发生
      const pf = Math.round(this.player.pos.y / FLOOR_H);
      if (!this._finStarted && pf === 0) {
        this._finStarted = true;
        this.story.startFinalCountdown(35);
      }
    }
  }

  /** 电量报警后延迟 1 秒再进剧情，先让玩家看清"电量不足" */
  maybeStart(dt = 0) {
    if (this.started || this.state !== SEARCH) return;
    if (this.story.battery > 20) return;
    this._alarmT = (this._alarmT || 0) + dt;
    if (this._alarmT >= 1.0) this._startCutscene();
  }
}
