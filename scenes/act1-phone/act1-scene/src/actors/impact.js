// 第一幕 · 撞人编排（唯一入口）
//
// 职责（且仅此）
//   把"灰影撞上玩家"这一件事，编排成用户的四件套反馈：
//     ① 镜头：camera.impact({ intensity }) —— 来自 src/show/camera.js（Lead 实现）
//        内含 上抬 pitch / 阻尼侧滚 roll / 眼睛下沉 / 后撤 dolly + **重新对焦**（DOF base→3m→base）；
//     ② 手机：device.shake(intensity, dur) —— 撞人时手机一晃（未落地时静默降级）；
//     ③ 文字：优先真 3D 世界空间字体（this.text3d.spawn → 朝相机前方发射）；无 3D 时回退
//        subtitles.emit({ text, anchor }) —— 旧 DOM 黑体字幕（hei，multiply + mask）；
//     ④ 音频：audio.cue('impact') —— 外壳总线 / standalone 程序化（失败静默）。
//
// 不惩罚（用户 U16 明确）：**不扣电、不减速、不摔倒、绝不触发 trip / 任何剧情状态**。
// 本文件不 import trip / director / narrative；`test/unit/actors-impact.mjs` 用静态扫描守住这条。
//
// 冷却
//   · 同一行人 2s 内不重复（契约 §8）；
//   · 全局 0.3s（同帧/连续两帧只编排一次，防止镜头包络被连发重置）。
//
// 接口
//   new Impact({ camera, phone, subtitles, audio, battery | getBattery | clock, now? })
//     camera  = src/show/camera.js 的 CameraFX 实例（有 impact({intensity}) 即可）
//     phone   = PhoneDevice 或 { device }（取 .shake(intensity, dur)）
//     battery = 数字或 () => 数字；也接受 clock（读 clock.battery）；缺省 21
//     now     = () => 秒（默认 performance.now()/1000；测试注入假时钟）
//   impact.trigger({ anchor, intensity = 1, pedId = -1 }) → boolean（真正编排了才 true）
//   impact.handle(event)        → trigger(event) 的别名（pedestrians.update 返回的事件可直接喂）
//   impact.snapshot() / impact.reset()
import { clamp } from '../core/math.js';
import { pickImpactLine } from './lines.js';

export const IMPACT = Object.freeze({
  INTENSITY: 1,          // 撞人强度（trip 的 1.7 不走这里）
  GLOBAL_CD: 0.3,        // 全局冷却（秒）
  PED_CD: 2.0,           // 同一行人冷却（秒）—— 契约 §8
  SHAKE_INTENSITY: 1.0,  // 手机晃动强度
  SHAKE_DUR: 0.55,       // 手机晃动时长（秒）
  MAX_PED_SLOTS: 16,     // pedId → 冷却表大小（行人上限 6，留余量）
});

function defaultNow() {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') return performance.now() / 1000;
  return Date.now() / 1000;
}

export class Impact {
  constructor({
    camera = null, phone = null, subtitles = null, audio = null,
    text3d = null,   // 可选：ImpactText3D（真 3D 世界空间文字；app/assemble 注入，**不静态 import**）
    battery = 21, getBattery = null, clock = null, now = null, rng = null,
  } = {}) {
    this.camera = camera;        // src/show/camera.js 的 CameraFX（撞人镜头包络 + 重新对焦）
    this.phone = phone;          // PhoneDevice 或 {device}
    this.subtitles = subtitles;  // src/ui/subtitles.js 的 Subtitles（3D 不可用时的回退）
    this.text3d = text3d;        // 可选：impactText3d.ImpactText3D（app/assemble 注入）
    this.audio = audio;          // audio/engine.js（cue('impact')）
    this.clock = clock;

    if (typeof getBattery === 'function') this._getBattery = getBattery;
    else if (typeof battery === 'function') this._getBattery = battery;
    else {
      const fixed = Number.isFinite(battery) ? battery : 21;
      this._getBattery = () => fixed;
    }

    this._now = typeof now === 'function' ? now : defaultNow;
    this._rng = typeof rng === 'function' ? rng : Math.random;   // 可注入确定性随机（取证/seek）
    this._lastAt = -1e9;
    // pedId → 上次撞击时间（Float64Array 预分配，冷却查询零分配）
    this._pedAt = new Float64Array(IMPACT.MAX_PED_SLOTS);
    this._pedAt.fill(-1e9);

    this.stats = { impacts: 0, rejected: 0, lastText: null, lastPed: -1 };
    this.lastEvent = null;
  }

  /** 当前电量（<10% 时文案只出「……」，与 lines.js 一致） */
  _battery() {
    try {
      if (this.clock && Number.isFinite(this.clock.battery)) return this.clock.battery;
      return this._getBattery();
    } catch (e) {
      return 21;
    }
  }

  /**
   * 编排一次撞人。
   * @param {object} o { anchor:{x,y,z}|null, intensity?:number, pedId?:number }
   * @returns {boolean} true = 真的播放了反馈；false = 被冷却拒绝（调用方无需处理）
   */
  trigger({ anchor = null, intensity = IMPACT.INTENSITY, pedId = -1 } = {}) {
    const now = this._now();
    const I = clamp(Number.isFinite(intensity) ? intensity : IMPACT.INTENSITY, 0.25, 2);

    // 冷却（同一行人 2s；全局 0.3s）。pedId 容错：null/undefined/对象/越界 → 只走全局冷却
    const pid = Number(pedId);
    const slot = Number.isInteger(pid) && pid >= 0 && pid < IMPACT.MAX_PED_SLOTS ? pid : -1;
    if (now - this._lastAt < IMPACT.GLOBAL_CD) { this.stats.rejected++; return false; }
    if (slot >= 0 && now - this._pedAt[slot] < IMPACT.PED_CD) { this.stats.rejected++; return false; }

    // ① 镜头：弹性包络 + 重新对焦（camera.js 内已处理 DOF；不允许这里再写 post）
    if (this.camera && typeof this.camera.impact === 'function') {
      try { this.camera.impact({ intensity: I, anchor }); } catch (e) { /* 镜头失败不阻塞演出 */ }
    }

    // ② 手机晃（未落地/接口缺失 → 静默降级，不崩）
    const dev = this.phone && (this.phone.device || this.phone);
    if (dev && typeof dev.shake === 'function') {
      try { dev.shake(IMPACT.SHAKE_INTENSITY * I, IMPACT.SHAKE_DUR); } catch (e) { /* 降级 */ }
    }

    // ③ 文字：优先真 3D 世界空间字体（朝玩家视野发射；见 actors/impactText3d.js）。
    //     Impact 不静态 import 该模块（保持 node 单测无 DOM/THREE 依赖），由 app/assemble 注入。
    const line = pickImpactLine(this._battery(), this._rng);
    let text3dSpawned = false;
    if (this.text3d && typeof this.text3d.spawn === 'function') {
      try {
        text3dSpawned = !!this.text3d.spawn({ anchor, phrase: line.text, intensity: I });
      } catch (e) { text3dSpawned = false; }
    }
    // ③b 回退：旧 DOM 字幕（3D 缺失/初始化失败/无场景时保留兼容）
    if (!text3dSpawned && this.subtitles && typeof this.subtitles.emit === 'function') {
      try {
        if (anchor && Number.isFinite(anchor.x)) {
          this.subtitles.emit({ text: line.text, anchor, style: 'hei' });
        } else {
          // 无世界锚点（调试 forceImpact）：退到屏幕中心略上
          const W = typeof window !== 'undefined' ? window.innerWidth : 1280;
          const H = typeof window !== 'undefined' ? window.innerHeight : 720;
          this.subtitles.emit({ text: line.text, anchor: null, screen: { x: W * 0.5, y: H * 0.6 }, style: 'hei' });
        }
      } catch (e) { /* 字幕失败不阻塞演出 */ }
    }

    // ④ 音频
    if (this.audio && typeof this.audio.cue === 'function') {
      try { this.audio.cue('impact', { intensity: I }); } catch (e) { /* 音频失败静默降级 */ }
    }

    this._lastAt = now;
    if (slot >= 0) this._pedAt[slot] = now;
    this.stats.impacts++;
    this.stats.lastText = line.text;
    this.stats.lastPed = pedId;
    this.lastEvent = {
      at: now,
      pedId,
      intensity: I,
      text: line.text,
      anchor: anchor ? { x: anchor.x, y: anchor.y, z: anchor.z } : null,
      camera: !!(this.camera && this.camera.impact),
      phone: !!(dev && dev.shake),
      audio: !!(this.audio && this.audio.cue),
      text3d: text3dSpawned,
    };
    return true;
  }

  /** pedestrians.update() 返回的事件可直接喂进来 */
  handle(event) {
    return this.trigger(event || {});
  }

  /** 调试/seek：清空冷却（不影响已播放的镜头包络） */
  reset() {
    this._lastAt = -1e9;
    this._pedAt.fill(-1e9);
  }

  snapshot() {
    return {
      impacts: this.stats.impacts,
      rejected: this.stats.rejected,
      lastText: this.stats.lastText,
      lastPed: this.stats.lastPed,
      sinceLast: +(this._now() - this._lastAt).toFixed(2),
      last: this.lastEvent,
    };
  }
}
