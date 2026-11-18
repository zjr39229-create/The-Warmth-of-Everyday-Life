// NPC 粒子拖尾。
//
// 语义：粒子"缓慢出现 → 与本体失去关系 → 冻在出生的绝对坐标（含**当时姿势**）→ 小幅位移 → 缓慢消失"。
//
// 为什么连姿势一起冻：只冻结原点的话，躯干（只有平移）看起来对，
// 但手臂/腿这些"相对身体自己在动"的部位，粒子会继续跟着摆 —— 那正是"绑在身上"的来源。
//
// 环形缓冲：K 格，每格存 **该次采样时的骨骼矩阵**（N×16 个 float）+ **原点** + 时间戳。
//   所有格拼成一张 4×(N·K) 的 DataTexture，拖尾一次 draw 就能按粒子的 slot 取到各自的出生姿势。
//   一格被新采样覆盖时，这一格的粒子 age 归 0、alpha = sin(0) = 0 → 看不见跳变。
//
// 颜色：与本体完全一致（同一个 bin、同一套 exposure/fog/暖化），**不提亮**。
import * as THREE from 'three';
import { CONFIG } from '../core/config.js';
import { makeTrailMaterial } from '../gfx/materials.js';

/** 环形缓冲上限；CONFIG.npc.ghost.slots 只能在 0..MAX_SLOTS 之间取 */
export const MAX_SLOTS = 8;

export class GhostTrail {
  /**
   * @param {object} o
   * @param {THREE.BufferGeometry} o.geometry 与本体共享几何（含 aJoints/aWeights）
   * @param {object} o.skel  Skeleton（读 skinData / n）
   * @param {object} o.inst  RigInstance（读 origin）
   * @param {THREE.Vector3} o.up 世界上方
   * @param {THREE.RawShaderMaterial} o.liveMat 本体材质（抄 uBasis / uCutBelow / uDotRatio）
   * @param {string} o.id
   */
  constructor({ geometry, skel, inst, id, up, liveMat }) {
    this.skel = skel;
    this.inst = inst;
    this.k = MAX_SLOTS;
    this.n = skel.n;
    this.up = up ? up.clone() : new THREE.Vector3(0, -1, 0);

    // 4 × (N·K) 的骨矩阵环：第 slot 段 = 第 slot 次采样时的姿势
    this.ring = new Float32Array(this.n * 16 * this.k);
    this.tex = new THREE.DataTexture(this.ring, 4, Math.max(1, this.n * this.k),
      THREE.RGBAFormat, THREE.FloatType);
    this.tex.minFilter = THREE.NearestFilter;
    this.tex.magFilter = THREE.NearestFilter;
    this.tex.generateMipmaps = false;
    this.tex.needsUpdate = true;

    this.origins = Array.from({ length: this.k }, () => new THREE.Vector3());
    this.times = new Float32Array(this.k).fill(-1e9);
    this.ages = new Float32Array(this.k).fill(1);

    this.mat = makeTrailMaterial(this.tex, this.n, liveMat);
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

  /** 采样一次"此刻的姿势 + 站在哪"。按 life/slots 定间隔，帧率再高也不会把同一瞬间塞满。 */
  capture(nowSec) {
    const cfg = CONFIG.npc.ghost;
    const slots = Math.min(MAX_SLOTS, Math.max(0, Math.round(cfg.slots ?? 0)));
    if (!cfg.enabled || slots <= 0) return;
    const interval = Math.max(0.01, (cfg.life ?? 1.2) / slots);
    if (this.lastCapture >= 0 && nowSec - this.lastCapture < interval) return;
    this.lastCapture = nowSec;

    const slot = this.head;
    this.ring.set(this.skel.skinData, slot * this.n * 16);   // 出生时的姿势
    this.tex.needsUpdate = true;
    this.origins[slot].copy(this.inst.origin);               // 出生时的位置
    this.times[slot] = nowSec;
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
    u.uTrailAgeVar.value = cfg.ageJitter ?? 0.30;
    u.uTrailAlphaVar.value = cfg.alphaJitter ?? 0.45;
    u.uTrailSizeVar.value = cfg.sizeJitter ?? 0.40;
    u.uTrailDriftVar.value = cfg.driftJitter ?? 0.70;
    u.uTrailBirthJitter.value = cfg.birthJitter ?? 0.02;
    u.uTrailSize.value = cfg.size ?? 0.7;
    u.uTrailSelect.value = Math.max(0.02, Math.min(1, cfg.select ?? 0.35));
    u.uTrailStrength.value = strength * (cfg.alpha ?? 0.9);
    u.uTrailDebug.value = cfg.debug ? 1 : 0;
  }
}
