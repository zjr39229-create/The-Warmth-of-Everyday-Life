// NPC 粒子拖尾。
//
// 用户要的语义：粒子"缓慢出现 → 与本体失去关系 → 冻在出生的绝对坐标做小幅位移 → 缓慢消失"。
//
// 关键：粒子必须停在**出生的世界坐标**上，不能再跟着人走。
// 所以环形缓冲只存 K 个**原点**（这个人当时站在哪）+ 时间戳；姿势仍用当前帧的
// （走路时肢体摆动远小于整段位移，看不出来；这样也不用存 K 份骨矩阵、
//   更不会出现"循环覆盖时粒子整体跳一下"）。
//
//   出生位置 = 当前姿势的蒙皮点 + 那一格记录的原点
//   之后本体走开，粒子就留在原地 → 失去关系
//   alpha = sin(年龄·π)：出生为 0（缓慢出现）→ 中途最亮 → 覆盖前回 0（缓慢消失）
//   位置再加一点固定随机方向的漂移 + 上浮 = 小幅位移
//
// 颜色：和本体完全一致（同一个 bin、同一套 exposure/fog/暖化），**不提亮**。
import * as THREE from 'three';
import { CONFIG } from '../core/config.js';
import { makeTrailMaterial } from '../gfx/materials.js';

/** 环形缓冲上限；CONFIG.npc.ghost.slots 只能在 0..MAX_SLOTS 之间取 */
export const MAX_SLOTS = 8;

export class GhostTrail {
  /**
   * @param {object} o
   * @param {THREE.BufferGeometry} o.geometry 与本体共享几何（含 aJoints/aWeights）
   * @param {object} o.skel  Skeleton（共用骨矩阵纹理：姿势永远跟本体同步）
   * @param {object} o.inst  RigInstance（读 origin / fwd）
   * @param {THREE.Vector3} o.up 世界上方
   * @param {THREE.RawShaderMaterial} o.liveMat 本体材质（抄 uBasis / uCutBelow / uDotRatio）
   * @param {string} o.id
   */
  constructor({ geometry, skel, inst, id, up, liveMat }) {
    this.skel = skel;
    this.inst = inst;
    this.k = MAX_SLOTS;
    this.up = up ? up.clone() : new THREE.Vector3(0, -1, 0);
    this.origins = Array.from({ length: this.k }, () => new THREE.Vector3());
    this.times = new Float32Array(this.k).fill(-1e9);
    this.ages = new Float32Array(this.k).fill(1);

    this.mat = makeTrailMaterial(skel.tex, skel.n);
    // 必须抄本体的 uBasis（模型空间 → 世界的旋转）。
    // 漏了这一句，拖尾材质就是单位矩阵：模型空间"上"是 +z、世界"上"是 −y，
    // 整份点云被放平摊在地上 —— 这就是"粒子全堆在脚下"的真因。
    if (liveMat) {
      this.mat.uniforms.uBasis.value.copy(liveMat.uniforms.uBasis.value);
      if (liveMat.uniforms.uCutBelow) this.mat.uniforms.uCutBelow.value = liveMat.uniforms.uCutBelow.value;
      if (liveMat.uniforms.uDotRatio) this.mat.uniforms.uDotRatio.value = liveMat.uniforms.uDotRatio.value;
    }

    this.pts = new THREE.Points(geometry, this.mat);
    this.pts.frustumCulled = false;
    this.pts.visible = false;
    this.pts.userData = {
      id: `${id}:trail`,
      isNpc: true, isGhost: true,
      drift: 0, fade: 1, dotPx: CONFIG.npc.dotPx, scatter: 0,
    };
    this.head = 0;
    this.lastCapture = -1;
    this.visibleLayers = 0;
  }

  get object() { return this.pts; }

  /** 采样一次"这个人现在站在哪"。按 life/slots 定间隔，帧率再高也不会把同一瞬间塞满。 */
  capture(nowSec) {
    const cfg = CONFIG.npc.ghost;
    const slots = Math.min(MAX_SLOTS, Math.max(0, Math.round(cfg.slots ?? 0)));
    if (!cfg.enabled || slots <= 0) return;
    const interval = Math.max(0.01, (cfg.life ?? 1.2) / slots);
    if (this.lastCapture >= 0 && nowSec - this.lastCapture < interval) return;
    this.lastCapture = nowSec;
    this.origins[this.head].copy(this.inst.origin);
    this.times[this.head] = nowSec;
    this.head = (this.head + 1) % this.k;
  }

  /**
   * @param {number} nowSec
   * @param {number} strength 0..1：速度 × 本体淡入淡出（静止时 = 0）
   */
  update(nowSec, strength) {
    const cfg = CONFIG.npc.ghost;
    const slots = Math.min(MAX_SLOTS, Math.max(0, Math.round(cfg.slots ?? 0)));
    const life = Math.max(0.05, cfg.life ?? 1.2);
    let alive = 0;
    for (let i = 0; i < this.k; i++) {
      const used = i < slots && this.times[i] > -1e8;
      const a = used ? Math.min(1, Math.max(0, (nowSec - this.times[i]) / life)) : 1;
      this.ages[i] = a;
      if (used && a < 0.999) alive++;
    }
    this.visibleLayers = alive;
    const on = slots > 0 && alive > 0 && strength > 0.004;
    this.pts.visible = on;
    if (!on) return;
    const u = this.mat.uniforms;
    u.uTrailK.value = slots;
    u.uTrailAge.value.set(this.ages);
    for (let i = 0; i < this.k; i++) u.uTrailOrigin.value[i].copy(this.origins[i]);
    u.uTrailUp.value.copy(this.up);
    u.uTrailDrift.value = cfg.drift ?? 0.05;
    u.uTrailRise.value = cfg.rise ?? 0.03;
    u.uTrailSize.value = cfg.size ?? 0.7;
    u.uTrailSelect.value = Math.max(0.02, Math.min(1, cfg.select ?? 0.35));
    u.uTrailStrength.value = strength * (cfg.alpha ?? 0.9);
    u.uTrailDebug.value = cfg.debug ? 1 : 0;
  }
}
