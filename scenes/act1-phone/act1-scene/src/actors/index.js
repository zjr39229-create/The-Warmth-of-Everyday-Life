// 第一幕·演出层总装（act1-actors 的写入范围）
//
// 三个子系统：
//   A. Shadows —— 灰影行人（模糊、低对比、绕行/撞人）
//   B. Subtitles —— 字幕发射器（src/ui/subtitles.js，黑体/宋体共用参数化发射器）
//   C. TripDirector + CameraFX —— 撞人镜头语言 / 绊倒直坠运镜
//
// 接线约定（main.js 已接好）：
//   const actors = new Actors({ scene, camera, world, player, phone, post, env,
//                               narrative, outro, engine, subtitles });
//   narrative.onTrip = (n) => actors.beginTrip(n);
//   // tick：player.update 之后、DOF 赋值之后、post.render 之前
//   actors.update(dt);
//
// 顺序要求（别调换）：
//   update 内部先跑行人（可能触发撞人 → 瞬时发射字幕 + 启动撞击镜头），
//   再跑镜头（撞人 or 绊倒运镜），最后更新字幕（用本帧最终相机做投影）。
import { Shadows } from './shadows.js';
import { CameraFX } from './cameraFX.js';
import { TripDirector, TRIP_PRESETS } from './trip.js';
import { pickImpactLine } from './lines.js';
import { createLumaSampler } from './luma.js';
import { STYLES } from '../ui/subtitles.js';

export { TRIP_PRESETS, STYLES };

export class Actors {
  constructor({
    scene, camera, world, player, phone = null, post = null, env = null,
    narrative = null, outro = null, engine = null, subtitles = null,
  } = {}) {
    this.scene = scene;
    this.camera = camera;
    this.world = world;
    this.player = player;
    this.phone = phone;
    this.post = post;
    this.env = env;
    this.narrative = narrative;
    this.outro = outro;
    this.engine = engine;
    this.subtitles = subtitles;

    this.stats = { impacts: 0, trips: 0 };
    this.lastImpact = null;

    this.shadows = new Shadows({
      scene, camera, world, player, narrative,
      onImpact: (e) => this.triggerImpact(e),
    });
    this.fx = new CameraFX();
    this.trip = new TripDirector({
      camera, player, post, phone, outro, world, narrative,
      shadows: this.shadows, env,
    });

    // 明度自适应采样器：字幕按"背后成片的局部亮度"选深/浅色 + 决定正片叠底是否可用。
    // 注：复用 post.finalMat 渲染 24×14 小图（延迟 1 帧），限流 5Hz；?luma=0 可关。
    if (subtitles && typeof subtitles.setLumaSampler === 'function' && post && engine && engine.renderer) {
      const q = new URLSearchParams(location.search);
      if (q.get('luma') !== '0') {
        try {
          const sampler = createLumaSampler({ renderer: engine.renderer, post });
          if (sampler) subtitles.setLumaSampler(sampler);
        } catch (e) { console.warn('[actors] luma sampler failed', e); }
      }
    }

    // 测试出口（main.js 也会写一次，双保险；不依赖 main 是否接线）
    window.__ACTORS = this;
  }

  // ---------------------------------------------------------------- 撞人
  /**
   * 灰影撞上玩家：镜头语言 + 头部字幕（不惩罚，不扣电/不减速/不阻挡）。
   *
   * ★ U16（用户 2026-11-13）：**撞人绝不触发 trip / 摔倒**。
   *   trip 只有一条路：narrative.triggerTrip()（battery<=1 && world.isOnStairs()）→ 本类 beginTrip()。
   *   本方法里不允许出现 narrative.triggerTrip / beginTrip / story 的任何剧情调用。
   */
  triggerImpact({ anchor = null, ped = null, index = -1 } = {}) {
    if (this.trip.active) return;
    this.stats.impacts++;
    this.fx.impact({ intensity: 1 });
    const line = pickImpactLine(this._battery());
    this.lastImpact = { text: line.text, at: performance.now(), index };
    if (this.subtitles) {
      this.subtitles.emit({ text: line.text, anchor: anchor || (ped ? {
        x: ped.x, y: ped.feetY + ped.height * 0.92, z: ped.z,
      } : null), style: 'hei', delay: 0.04 });
    }
    return this.lastImpact;
  }

  _battery() {
    const s = this.narrative && this.narrative.story;
    return s && Number.isFinite(s.battery) ? s.battery : 21;
  }

  // ---------------------------------------------------------------- 绊倒
  /**
   * narrative.triggerTrip() → narrative.onTrip(n) → 这里。
   * @returns {boolean} true = 已接管（false 时 narrative 会回落它自己的黑场版）
   */
  beginTrip(narrative) {
    this.stats.trips++;
    const ok = this.trip.begin(narrative || this.narrative);
    if (ok) {
      this.fx.reset();
      if (this.shadows) this.shadows.fadeAll(0.25);
      if (this.subtitles) this.subtitles.clear();   // 绊倒不出字幕（黑太快）
    }
    return ok;
  }

  // ---------------------------------------------------------------- 每帧
  update(dt) {
    if (!this.player) return;
    const d = Math.min(dt, 0.1);

    // A. 行人（撞人会同步触发字幕发射 + 撞击镜头）
    if (this.shadows) this.shadows.update(d);

    // C. 镜头：绊倒接管整台相机，否则只叠加撞击偏移
    if (this.trip.active) {
      this.trip.update(d);
    } else {
      this.fx.update(d, { camera: this.camera, phone: this.phone, post: this.post });
    }

    // B. 字幕（投影用本帧最终相机）
    if (this.subtitles) this.subtitles.update(d);
  }

  // ---------------------------------------------------------------- 调试
  getStats() {
    return {
      shadows: this.shadows ? this.shadows.getStats() : null,
      impact: this.fx.active ? { t: +this.fx.t.toFixed(2), I: this.fx.I } : null,
      trip: this.trip.getStats(),
      subtitles: this.subtitles ? this.subtitles.getStats() : null,
      stats: { ...this.stats },
    };
  }

  /** 测试用：直接打一次撞人（不依赖真的走到灰影身上） */
  forceImpact(anchor = null) {
    return this.triggerImpact({ anchor });
  }

  setShadowsEnabled(v) {
    if (this.shadows) this.shadows.setEnabled(v);
  }

  dispose() {
    if (this.shadows) this.shadows.dispose();
    if (this.subtitles) this.subtitles.dispose();
  }
}
