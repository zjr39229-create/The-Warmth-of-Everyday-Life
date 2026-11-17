// NPC 粒子拖尾（"身上的粒子散落到身后，然后慢慢消失"）。
//
// 这一版刻意做得简单：不要环形缓冲、不要历史姿势。
// 每个点有一个自己的相位 ph ∈ [0,1) 随时间循环：
//   位置 = 当前姿势的点 − 运动方向 × (ph × 拖尾长度)
//   alpha = sin(ph·π)  → 刚离开身体时是 0（不会糊在身上）、中间最亮、最后回到 0
// 于是同一帧里既有"刚离开的"、也有"飘远的"，看起来是一串粒子落在身后，
// 而不是一个完整人影在平移；相位回绕时 alpha 已经是 0，看不到跳变。
//
// 颜色 = 这个人自己的颜色（同一个 bin）× 不大的增益；普通 alpha 混合（不用加法，
// 加法会把重叠粒子叠到发白）。深度测试关掉（见 materials.js 的说明），
// 否则 NPC 走远时整条拖尾会被自己的躯干挡住，只剩脚边几颗。
import * as THREE from 'three';
import { CONFIG } from '../core/config.js';
import { makeTrailMaterial } from '../gfx/materials.js';

export class GhostTrail {
  /**
   * @param {object} o
   * @param {THREE.BufferGeometry} o.geometry 与本体共享几何（含 aJoints/aWeights）
   * @param {object} o.skel  Skeleton（共用它的骨矩阵纹理：拖尾永远跟当前姿势同步）
   * @param {object} o.inst  RigInstance（读 origin / fwd）
   * @param {string} o.id
   */
  constructor({ geometry, skel, inst, id }) {
    this.skel = skel;
    this.inst = inst;
    this.mat = makeTrailMaterial(skel.tex, skel.n);
    this.pts = new THREE.Points(geometry, this.mat);
    this.pts.frustumCulled = false;
    this.pts.visible = false;
    this.pts.userData = {
      id: `${id}:trail`,
      isNpc: true, isGhost: true,
      drift: 0, fade: 1, dotPx: CONFIG.npc.dotPx, scatter: 0,
    };
    this.dir = new THREE.Vector3(0, 0, 1);
    this.visibleLayers = 0;
  }

  /** 供 layout 注册到 stage */
  get object() { return this.pts; }

  /**
   * @param {number} nowSec   与 instance.update 同一个时钟（秒）；这里只用来看弱变化
   * @param {number} strength 0..1：速度 × 本体淡入淡出（静止时 = 0）
   */
  update(nowSec, strength) {
    const cfg = CONFIG.npc.ghost;
    const on = !!cfg.enabled && strength > 0.004;
    this.pts.visible = on;
    this.visibleLayers = on ? 1 : 0;
    if (!on) return;
    const u = this.mat.uniforms;
    // 运动方向：沿这个人自己的前向（世界空间，已投影到地面）
    this.dir.copy(this.inst.fwd || this.dir);
    u.uTrailDir.value.copy(this.dir);
    u.uOrigin.value.copy(this.inst.origin);
    u.uTrailLen.value = cfg.length ?? 0.45;
    u.uTrailRate.value = Math.max(0.02, (cfg.rate ?? 0.35));
    u.uTrailSpread.value = cfg.spread ?? 0.10;
    u.uTrailSize.value = cfg.size ?? 0.75;
    u.uTrailGain.value = cfg.gain ?? 1.0;
    u.uTrailSelect.value = Math.max(0.02, Math.min(1, cfg.select ?? 0.35));
    u.uTrailStrength.value = strength * (cfg.alpha ?? 0.35);
  }
}
