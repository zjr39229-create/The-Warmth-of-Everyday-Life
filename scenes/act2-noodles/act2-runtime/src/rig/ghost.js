// NPC 粒子拖尾（"自己身上的粒子散落到后面，然后自然消失"）。
//
// 不是"在身后贴一层白光"，也不是把整个身体复制几份 —— 那会读成重影/光晕。
// 这里做的是：**每个点自己决定"它是什么时候离开身体的"**，
// 然后画在它"离开时"的那个位置，越旧越淡、越旧散得越开。
//
// 实现：
//   1. 环形缓冲存 K 帧骨骼矩阵（蒙皮走 DataTexture，一帧就是 N×16 个 float），
//      把它们**拼进一张 4×(N·K) 的纹理**；
//   2. 每个点用自己种子的哈希挑一个 slot（= 它"滞后"了多少帧），
//      于是同一帧里不同点的"滞后量"完全不同 —— 不会拼成一个完整的人影；
//   3. 再按滞后量给每个点加横向抖动，越旧飘得越远 → 散开；
//   4. 只保留一部分点（uTrailSelect），其余直接丢弃 → 稀疏的粒子雾，不是实心拖影。
//
// 渲染用加法混合、不写深度：只加光，不破坏"不透明点云 + 写深度"的地基。
// 静止的人速度为 0，整个拖尾强度为 0（坐着、搅锅的人不会有任何拖影）。
import * as THREE from 'three';
import { CONFIG } from '../core/config.js';
import { makeTrailMaterial } from '../gfx/materials.js';

/** 环形缓冲上限。CONFIG.npc.ghost.count 只能在 0..MAX_SLOTS 之间取，
 *  这样调参台拖滑条时不需要重建纹理。 */
export const MAX_SLOTS = 8;

export class GhostTrail {
  /**
   * @param {object} o
   * @param {THREE.BufferGeometry} o.geometry  与本体共享几何（含 aJoints/aWeights）
   * @param {object} o.skel  Skeleton（读 skinData / n）
   * @param {object} o.inst  RigInstance（读 origin）
   * @param {string} o.id    props 里的 id
   */
  constructor({ geometry, skel, inst, id }) {
    this.skel = skel;
    this.inst = inst;
    this.k = MAX_SLOTS;
    const n = skel.n;
    this.n = n;
    // 一张 4×(N·K) 的骨矩阵纹理：第 slot 段存"第 slot 次采样时"的姿势
    this.ring = new Float32Array(n * 16 * this.k);
    this.tex = new THREE.DataTexture(this.ring, 4, Math.max(1, n * this.k),
      THREE.RGBAFormat, THREE.FloatType);
    this.tex.minFilter = THREE.NearestFilter;
    this.tex.magFilter = THREE.NearestFilter;
    this.tex.generateMipmaps = false;
    this.tex.needsUpdate = true;

    this.origins = [];
    for (let i = 0; i < this.k; i++) this.origins.push(new THREE.Vector3());
    this.ages = new Float32Array(this.k);      // 0 = 太旧不可见, 1 = 刚离开身体
    this.times = new Float32Array(this.k).fill(-1e9);

    this.mat = makeTrailMaterial(this.tex, this.k, n);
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

  /** 供 layout 注册到 stage（只有一个 draw，不管几层） */
  get object() { return this.pts; }

  _slotRange(slot) { return slot * this.n * 16; }

  /** 采样一帧姿势进环形缓冲。按 life/count 定间隔采样，帧率再高也不会把同一瞬间塞满。 */
  capture(nowSec) {
    const cfg = CONFIG.npc.ghost;
    const count = Math.min(MAX_SLOTS, Math.max(0, Math.round(cfg.count)));
    if (count <= 0) return;
    const interval = Math.max(0.008, cfg.life / count);
    if (this.lastCapture >= 0 && nowSec - this.lastCapture < interval) return;
    this.lastCapture = nowSec;
    const slot = this.head;
    this.ring.set(this.skel.skinData, this._slotRange(slot));
    this.tex.needsUpdate = true;
    this.origins[slot].copy(this.inst.origin);
    this.times[slot] = nowSec;
    this.head = (this.head + 1) % this.k;
  }

  /**
   * 每帧刷显隐与强度。
   * @param {number} nowSec   与 instance.update 同一个时钟（秒）
   * @param {number} strength 0..1：由速度 × 本体淡入淡出算好（静止时 = 0）
   */
  update(nowSec, strength) {
    const cfg = CONFIG.npc.ghost;
    const count = Math.min(MAX_SLOTS, Math.max(0, Math.round(cfg.count)));
    const life = Math.max(0.02, cfg.life);
    let alive = 0;
    for (let i = 0; i < this.k; i++) {
      // 只让前 count 个 slot 参与（其余年龄记 0，等于不画）
      const used = i < count && this.times[i] > -1e8;
      const age = used ? Math.max(0, 1 - (nowSec - this.times[i]) / life) : 0;
      this.ages[i] = age * age;              // k²：越旧掉得越快，尾巴收得住
      if (age > 0.02) alive++;
    }
    this.visibleLayers = alive;
    const on = alive > 0 && strength > 0.004;
    this.pts.visible = on;
    if (!on) return;
    const u = this.mat.uniforms;
    u.uTrailStrength.value = strength * (cfg.alpha ?? 0.3) * (cfg.gain ?? 1);
    u.uTrailSelect.value = Math.max(0, Math.min(1, cfg.select ?? 0.55));
    u.uTrailSpread.value = cfg.spread ?? 0.06;
    u.uTrailSize.value = cfg.size ?? 0.6;
    u.uTrailAge.value.set(this.ages);
    for (let i = 0; i < this.k; i++) u.uTrailOrigin.value[i].copy(this.origins[i]);
  }
}
