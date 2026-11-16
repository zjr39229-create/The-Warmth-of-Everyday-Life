// 绊倒 → 楼梯间直坠 → 快切黑（第一幕收尾运镜）
//
// 入口：narrative.triggerTrip(reason) → narrative.onTrip(n) → actors.beginTrip(n) → 本模块
// 职责：接管相机（player.update 之后、post.render 之前每帧覆写）、接管 post.fade 做硬切、
//       在 cut 瞬间调 outro.start(url, {fast:true})（手机曝光/屏幕淡出/跳转交给它）。
//
// 三套参数（TRIP_PRESETS，默认 v1）：
//   v1 直坠·快切     —— 默认：失衡 0.30s → 加速直坠 1.0s → 1.30s 快切黑
//   v2 失重翻滚·晕眩 —— 失重悬停 + 桶滚，2.0s 切黑，更晕更慢
//   v3 楼梯井·光闪   —— 最快最直，1.15s 切黑；几何出问题时的兜底
//
// 路径物理：从楼梯平台踏空 → 沿第二跑（flight B）滑落 → 翻过中平台北缘栏杆 →
// 进入 x=ox、z≈oz+8.1 的竖直井道（各层中平台与北墙之间的空档，全程不穿墙）。
// 若玩家离楼梯太远（trip 由倒计时/电量兜底触发时可能发生），退化为 flat 模式：
// 原地失衡后垂直坠落，靠运动模糊 + 快切遮掉穿模。
import { clamp01, damp, sampleKeys } from './util.js';
import { setLookOverride } from '../phone/overrideLog.js';
import { impactSample } from './cameraFX.js';

export const TRIP_PRESETS = {
  v1: {
    label: '直坠·快切',
    // U16 前置：踏空前 0.38s 的摇晃/失衡（用户："需要再顿一下、摇晃一下告诉玩家要摔倒了"）
    pre: 0.38, stumble: 0.30, cut: 1.68, total: 1.78,
    dropAtCut: 8.5,
    pitchA: -0.85, pitchMid: -1.15, pitchEnd: -1.45,
    rollMax: 2.45, yawMax: 0.35,
    focusEnd: 0.75, motion: 1.0, coc: 1.8, exp: 0.85,
    fadeDur: 0.10,
  },
  v2: {
    label: '失重翻滚·晕眩',
    pre: 0.42, stumble: 0.30, cut: 2.42, total: 2.52,
    dropAtCut: 7.0,
    pitchA: -0.75, pitchMid: -1.20, pitchEnd: -1.50,
    rollMax: 2.85, yawMax: 1.22,          // 160° 桶滚 + 70° 偏航
    focusEnd: 0.40, motion: 0.75, coc: 2.2, exp: 0.78,
    hang: 0.18,                           // 失重悬停：加速度从 0.3g 爬升
    fadeDur: 0.14,
    pitchWobble: 0.10,
  },
  v3: {
    label: '楼梯井·光闪',
    pre: 0.32, stumble: 0.28, cut: 1.47, total: 1.57,
    dropAtCut: 8.3,
    pitchA: -0.95, pitchMid: -1.25, pitchEnd: -1.44,
    rollMax: 0.79, yawMax: 0.35,
    focusEnd: 0.75, motion: 1.0, coc: 1.8, exp: 0.85,
    fadeDur: 0.10,
  },
};

const FOOT_OFFSET = 1.62;   // 相机眼高（CFG.eyeHeight）

export class TripDirector {
  constructor({ camera, player, post, phone, outro, world, narrative, shadows, env } = {}) {
    this.camera = camera;
    this.player = player;
    this.post = post;
    this.phone = phone;
    this.outro = outro;
    this.world = world;
    this.narrative = narrative;
    this.shadows = shadows;
    this.env = env;

    const q = new URLSearchParams(location.search);
    this.presetName = TRIP_PRESETS[q.get('trip')] ? q.get('trip') : 'v1';
    this.preset = TRIP_PRESETS[this.presetName];

    this.state = 'idle';   // idle | fall | hold
    this.mode = 'stair';
    this.t = 0;
    this.stair = null;
    this.lastCut = null;
  }

  get active() {
    return this.state !== 'idle';
  }

  /** @returns {boolean} true = 已接管（narrative 不再跑它自己的黑场版） */
  begin(narrative) {
    if (this.active) return true;
    const P = this.preset;
    const p = this.player;
    const cam = this.camera;

    this.t = 0;
    this.state = 'fall';
    this.cutT = null;
    this.fadeT = 0;
    this.outroStarted = false;
    this.cutValues = null;

    this.start = {
      x: cam.position.x, y: cam.position.y, z: cam.position.z,
      yaw: p.yaw, pitch: p.pitch,
    };
    // 相机脚本接管期间不参与 lookOverride / 鼠标
    setLookOverride(p, 'trip-takeover-clear', null);
    p.targetYaw = p.yaw;
    p.targetPitch = p.pitch;
    p.vel.set(0, 0, 0);
    p.vy = 0;
    p.walkSpeedMul = 1;

    this.stair = this._resolveStair(narrative);
    this.mode = 'flat';
    if (this.stair) {
      const ox = this.stair.ox, L = this.stair.landingZ;
      const dx = Math.abs(this.start.x - ox);
      const dz = Math.abs(this.start.z - L);
      const dy = Math.abs(this.start.y - FOOT_OFFSET - this.stair.f * 4.2);
      // 玩家已经走进楼梯间（可能正踩在梯段/中平台上）→ 就地踏空，避免摄像机瞬移到楼梯口穿模。
      // 注意：站在楼梯口的平地上（z≈landingZ、高度=本层地面）仍然走 stair 模式。
      const onStairs = Math.abs(this.start.y - FOOT_OFFSET - this.stair.f * 4.2) > 0.8;
      const inBay = dx < 2.35 && this.start.z > L - 0.4 && this.start.z < L + 8.9;
      if (inBay && (onStairs || this.start.z > L + 1.2) && dy < 6.0) this.mode = 'shaft';
      else if (dx < 9.5 && dz < 9.5 && dy < 3.2) this.mode = 'stair';
    }
    this._buildPath();

    // 记录后期基准值：每帧写绝对值，避免和 main/outro 的写入互相乘除累积
    const dof = this.post && this.post.dof;
    this.base = {
      focus: dof ? dof.focusDistance : 0.22,
      strength: dof ? dof.strength : 0.008,
      maxCoc: dof ? dof.maxCoc : 0.007,
      motion: dof ? (dof.motionBlur || 0) : 0,
      exposure: this.post ? this.post.exposureScale : 0.365,
      sat: this.post ? (this.post.satScale ?? 1.02) : 1.02,
    };
    // 灰影在楼梯间里会穿帮：全部淡出
    if (this.shadows) this.shadows.fadeAll(0.25);
    if (this.phone) this.phone.raiseTarget = 1;
    return true;
  }

  _resolveStair(narrative) {
    const t = narrative && narrative.stairInfo && narrative.stairInfo.targets
      ? narrative.stairInfo.targets[0] : null;
    if (t && Number.isFinite(t.x)) {
      return { ox: t.x, oz: 12, f: t.f ?? 0, landingZ: Number.isFinite(t.z) ? t.z : 14.68 };
    }
    if (!this.world || !this.world.chunks) return null;
    let best = null;
    for (const rec of this.world.chunks.values()) {
      if (rec.type !== 'stair') continue;
      const d = Math.hypot(rec.wx - this.player.pos.x,
                           rec.f * 4.2 - this.player.pos.y) + Math.abs(rec.wz - 12);
      if (!best || d < best.d) best = { rec, d };
    }
    if (!best) return null;
    return { ox: best.rec.wx, oz: 12, f: best.rec.f, landingZ: 14.68 };
  }

  _buildPath() {
    const P = this.preset;
    const s = this.start;
    if (this.mode === 'shaft') {
      // 已经在楼梯间里：原地失衡 0.22m，然后从当前位置直接落入井道（不横移、不瞬移）
      const L = this.stair.landingZ;
      const zIn = Math.min(L + 8.2, Math.max(L + 3.6, s.z));
      this.path = {
        zB: zIn, zC: zIn, zD: L + 5.30, zE: L + 5.42,
        xB: this.stair.ox, xC: this.stair.ox, xD: this.stair.ox, xE: this.stair.ox,
      };
      this.y0 = s.y;
      this.yEdge = s.y - 0.22;
      this.ox = this.stair.ox;
      this.g = 2 * P.dropAtCut / Math.pow(P.cut - (P.pre || 0) - P.stumble, 2);
      return;
    }
    const ox = this.mode === 'stair' ? this.stair.ox : s.x;
    const L = this.mode === 'stair' ? this.stair.landingZ : s.z;
    // 楼梯局部路径（世界坐标）
    this.path = {
      zA: L, zB: L + 1.55, zC: L + 4.05, zD: L + 5.30, zE: L + 5.45,
      xA: s.x, xB: ox + 1.18, xC: ox + 1.18, xD: ox + 0.55, xE: ox + 0.42,
    };
    this.y0 = s.y;
    this.yEdge = s.y - 0.55;
    this.g = 2 * P.dropAtCut / Math.pow(P.cut - (P.pre || 0) - P.stumble, 2);
    this.ox = ox;
  }

  // ---------------------------------------------------------------- update
  update(dt) {
    if (!this.active) return;
    dt = Math.min(dt, 0.1);
    this.t += dt;
    const P = this.preset;
    const t = this.t;
    const cam = this.camera;
    const p = this.player;

    if (this.state === 'hold') {
      // 已切黑：相机冻结在坠落终点，post.fade 锁 0，等第二幕接管
      this._applyFrozen();
      this._holdBlack();
      return;
    }

    // ---- cut
    if (t >= P.cut) {
      if (this.cutT == null) {
        this.cutT = t;
        this.cutValues = this._poseAt(P.cut);
        this._startOutro();
        this.state = 'hold';
      }
      this._applyFrozen();
      this._holdBlack();
      return;
    }

    // ---- 相机路径
    const pose = this._poseAt(t);
    cam.position.set(pose.x, pose.y, pose.z);
    cam.rotation.set(pose.pitch, pose.yaw, pose.roll);

    // 让灯池 / 阴影 / 雾跟着往下走（player.update 在下一帧会接着这个高度算重力）
    p.pos.y = pose.y - FOOT_OFFSET;
    p.feet = p.pos.y;
    p.viewFeet = p.pos.y;
    p.vy = 0;

    // ---- 后期
    if (this.post) {
      const u = clamp01(t / 0.32);
      const d = this.post.dof;
      if (d) {
        const pm = this.mode === 'flat' ? 0.6 : P.focusEnd;
        d.focusDistance = this.base.focus + (pm - this.base.focus) * u;
        d.strength = this.base.strength * (1 + 0.5 * u);
        d.maxCoc = this.base.maxCoc * (1 + (P.coc - 1) * u);
        d.motionBlur = Math.max(this.base.motion, this.base.motion + (P.motion - this.base.motion) * u);
      }
      this.post.exposureScale = this.base.exposure * (1 - (1 - P.exp) * u);
      this.post.satScale = this.base.sat * (1 - 0.25 * u);
      if (d) d.strength = Math.max(d.strength, 0.001);
    }
  }

  _poseAt(t) {
    const P = this.preset;
    const s = this.start;
    const path = this.path;
    const pre = P.pre || 0;

    // ---- U16 前置：踏空前 0.32~0.42s 的"摇晃 + 失衡 + 顿"
    // 用户批评："需要再顿一下、摇晃一下告诉玩家要摔倒了"
    // 曲线设计（按"人失衡会先试图站稳"来）：
    //   0~16%   还基本站着（dip 0.15）
    //   16~50%  倒下去 60%~100%（快，但用平滑曲线）
    //   50~66%  **停住**（dip 0.96~1.0，几乎不动 = 那一"顿"）
    //   66~86%  回一点（dip 0.32，"想站稳"）
    //   86~100% 继续回到 0，衔接 stumble/坠落；同时 roll 双摆
    if (t < pre) {
      const u = clamp01(t / pre);
      const dip = sampleKeys([[0, 0], [0.16, 0.15], [0.50, 1.0], [0.66, 0.96], [0.86, 0.32], [1, 0]], u, true);
      const wob = Math.sin(u * Math.PI * 2.4) * dip;          // 左右各摆一次
      return {
        x: s.x + 0.045 * wob,
        y: s.y - 0.10 * dip,
        z: s.z + 0.06 * dip,
        pitch: s.pitch - 0.16 * dip,
        yaw: s.yaw + 0.05 * wob,
        roll: -0.11 * dip + 0.02 * wob,
      };
    }

    const t2 = t - pre;
    const hit = impactSample(t2, 1.7);     // 绊倒第一段复用撞击语言（强度 1.7）

    // ---- y：失衡期插值，之后弹道
    let y;
    const st = P.stumble;
    if (t2 < st) {
      const u = clamp01(t2 / st);
      const e = u * u * (3 - 2 * u);
      y = s.y + (this.yEdge - s.y) * e + hit.eyeDrop;
    } else {
      const tf = t2 - st;
      // v2：先失重悬停（等效加速度从 0.3g 爬升），再做自由落体
      let drop;
      if (P.hang) {
        const hang = P.hang;
        if (tf < hang) {
          const u = tf / hang;
          drop = 0.5 * this.g * 0.15 * tf * tf * u * 0.5;
        } else {
          const a0 = tf - hang;
          const v0 = this.g * 0.15 * hang * 0.25;
          drop = this.g * 0.15 * hang * hang * 0.125 + v0 * a0 + 0.5 * this.g * a0 * a0;
        }
      } else {
        drop = 0.5 * this.g * tf * tf;
      }
      y = this.yEdge - drop + hit.eyeDrop * Math.exp(-tf / 0.3);
    }

    // ---- x / z：踏空 → 第二跑 → 中平台北缘 → 井道（shaft 模式：原地落井）
    const uF = clamp01((t2 - st) / Math.max(1e-4, P.cut - pre - st));
    // 失衡期：从当前站位挪到路径起点（stair=楼梯口 / shaft=井道内 / flat=原地）
    const uA = clamp01(t2 / st);
    const eA = uA * uA * (3 - 2 * uA);
    let x, z;
    if (this.mode === 'stair') {
      x = s.x + (path.xB - s.x) * eA;
      z = s.z + (path.zB - s.z) * eA;
      if (t2 >= st) {
        x = sampleKeys([[0, path.xB], [0.22, path.xB], [0.55, path.xD], [1, path.xE]], uF, true);
        z = sampleKeys([[0, path.zB], [0.42, path.zC], [0.60, path.zD], [1, path.zE]], uF, true);
      }
    } else if (this.mode === 'shaft') {
      x = s.x + (path.xB - s.x) * eA;
      z = s.z + (path.zB - s.z) * eA;
      if (t2 >= st) {
        x = path.xB;
        z = sampleKeys([[0, path.zB], [0.5, path.zD], [1, path.zE]], uF, true);
      }
    } else {
      x = s.x + hit.sideX;
      z = s.z;
    }
    x += hit.sideX * 0.6;
    // v3 的"楼梯井光闪"：横向几乎不转，靠竖直镜头掠过窗带
    // ---- pitch / yaw / roll
    let pitch, yaw, roll;
    if (t2 < st) {
      pitch = s.pitch + (P.pitchA - s.pitch) * eA + hit.pitch;
      yaw = s.yaw + 0.05 * eA + hit.yaw;
      roll = hit.roll;
    } else {
      pitch = sampleKeys([[0, P.pitchA], [0.45, P.pitchMid], [1, P.pitchEnd]], uF, true) + hit.pitch * Math.exp(-7 * (t2 - st));
      yaw = s.yaw + 0.05 + P.yawMax * Math.pow(uF, 1.4);
      roll = hit.roll + (P.rollMax - hit.roll) * Math.pow(uF, 1.7);
      if (P.pitchWobble) pitch += Math.sin(uF * Math.PI * 2.2) * P.pitchWobble * uF;
      // 坠落时的轻微高频抖动（速度感）
      roll += Math.sin(t2 * 37) * 0.006 * uF;
      pitch += Math.sin(t2 * 29 + 1.3) * 0.004 * uF;
    }
    return { x, y, z, pitch, yaw, roll };
  }

  _applyFrozen() {
    if (!this.cutValues) return;
    const c = this.cutValues;
    this.camera.position.set(c.x, c.y, c.z);
    this.camera.rotation.set(c.pitch, c.yaw, c.roll);
    const p = this.player;
    p.pos.y = c.y - FOOT_OFFSET;
    p.feet = p.pos.y;
    p.viewFeet = p.pos.y;
    p.vy = 0;
  }

  _startOutro() {
    if (this.outroStarted) return;
    this.outroStarted = true;
    if (this.post) this.post.fadeLock = true;
    const url = new URLSearchParams(location.search).get('next') || window.__ACT1_END_URL || null;
    if (this.outro) this.outro.start(url, { fast: true });
    else if (document.body.classList.contains('act1-ended') === false && !url) {
      document.body.classList.add('act1-ended');
    }
  }

  /** 硬切黑：post.fade 由我们每帧写死（outro 的渐隐会被这一行覆盖） */
  _holdBlack() {
    if (!this.post) return;
    const P = this.preset;
    const d = this.cutT == null ? 0 : (this.t - this.cutT);
    const k = clamp01(1 - d / (P.fadeDur || 0.1));
    this.post.fadeLock = true;
    this.post.fade = Math.min(this.post.fade, k);
    if (this.post.dof) this.post.dof.motionBlur = 0;
  }

  getStats() {
    return {
      active: this.active,
      state: this.state,
      mode: this.mode,
      preset: this.presetName,
      t: +this.t.toFixed(2),
      cutT: this.cutT == null ? null : +this.cutT.toFixed(2),
      camY: +this.camera.position.y.toFixed(2),
      camRoll: +this.camera.rotation.z.toFixed(3),
      camPitch: +this.camera.rotation.x.toFixed(3),
      fade: this.post ? +this.post.fade.toFixed(3) : null,
      outroStarted: !!this.outroStarted,
      end: this.outro ? !!this.outro.done : false,
    };
  }
}

