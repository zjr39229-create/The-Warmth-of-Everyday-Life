// NPC 残影（"流星"）：把过去若干帧的骨骼矩阵 + 原点重画成加法混合的淡影。
//
// 为什么这么便宜：蒙皮走的是 DataTexture（4 列 × N 行 RGBA32F），一帧姿势就是 N×16 个 float。
// 开一个 K 槽的环形缓冲，每次 copy 一份 + 换一张纹理，就得到"过去某个时刻的完整姿势"——
// 不用存几何、不用重建 Points、也不用回读顶点。
//
// 为什么用加法混合而不是半透明：全场景是"不透明点云 + 写深度"的地基。
// 真半透明会引入排序问题（残影和雾、蒸汽、地面反射打架），还会让 depthWrite 的约定失效。
// 加法混合只加光、不碰深度：暗处加一点暖光，亮处几乎看不出来——正好是"墨迹拖尾"。
//
// 触发：只跟速度走。走路 1.2 m/s 时身后约 0.2 s ≈ 24 cm；坐着、搅锅的速度是 0，
// 残影严格为 0（不然手一动就像"抖"）。
import * as THREE from 'three';
import { CONFIG } from '../core/config.js';
import { makeSkinnedPointMaterial } from '../gfx/materials.js';

/** 环形缓冲上限。CONFIG.npc.ghost.count 只能在 0..MAX_SLOTS 之间取，
 *  这样调参台拖滑条时不需要重建纹理（重建会掉帧，也会打断正在看的拖尾）。 */
export const MAX_SLOTS = 8;

export class GhostTrail {
  /**
   * @param {object} o
   * @param {THREE.BufferGeometry} o.geometry  与本体共享几何（含 aJoints/aWeights）
   * @param {THREE.RawShaderMaterial} o.liveMat 本体材质：抄 uBasis / uCutBelow / uDotRatio
   * @param {object} o.skel  Skeleton（读 skinData / n）
   * @param {object} o.inst  RigInstance（读 origin）
   * @param {string} o.id    props 里的 id（残影的 userData.id 用）
   */
  constructor({ geometry, liveMat, skel, inst, id }) {
    this.skel = skel;
    this.inst = inst;
    this.slots = [];
    for (let i = 0; i < MAX_SLOTS; i++) {
      const data = new Float32Array(skel.skinData.length);
      const tex = new THREE.DataTexture(data, 4, Math.max(1, skel.n), THREE.RGBAFormat, THREE.FloatType);
      tex.minFilter = THREE.NearestFilter;
      tex.magFilter = THREE.NearestFilter;
      tex.generateMipmaps = false;
      tex.needsUpdate = true;

      const mat = makeSkinnedPointMaterial(tex, { drift: CONFIG.drift });
      // 静态参数抄一份：残影必须和本体用同一个朝向 / 同一个柜台裁剪
      mat.uniforms.uBasis.value.copy(liveMat.uniforms.uBasis.value);
      if (liveMat.uniforms.uCutBelow) mat.uniforms.uCutBelow.value = liveMat.uniforms.uCutBelow.value;
      if (liveMat.uniforms.uDotRatio) mat.uniforms.uDotRatio.value = liveMat.uniforms.uDotRatio.value;
      mat.uniforms.uGhost.value = 0;
      mat.transparent = true;      // 让 three 把它排在不透明物体之后
      mat.depthWrite = false;      // 只加光，不改深度：不参与遮挡，也不会被自己挡住
      mat.blending = THREE.AdditiveBlending;

      const pts = new THREE.Points(geometry, mat);
      pts.frustumCulled = false;
      pts.visible = false;
      pts.userData = {
        id: `${id}:ghost`,
        isNpc: true, isGhost: true,
        drift: 0, fade: 1, dotPx: CONFIG.npc.dotPx, scatter: 0,
      };
      this.slots.push({ data, tex, mat, pts, origin: new THREE.Vector3(), t: -1 });
    }
    this.head = 0;
    this.lastCapture = -1;
  }

  /** 供 layout 往 stage 里注册（每层一个 Points，共享几何、独立材质/纹理） */
  get objects() { return this.slots.map((s) => s.pts); }

  /** 采样一帧姿势进环形缓冲。按 life/count 定间隔采样，帧率再高也不会把缓冲塞满"同一瞬间"。 */
  capture(nowSec) {
    const cfg = CONFIG.npc.ghost;
    const count = Math.min(MAX_SLOTS, Math.max(0, Math.round(cfg.count)));
    if (count <= 0) return;
    const interval = Math.max(0.008, cfg.life / count);
    if (this.lastCapture >= 0 && nowSec - this.lastCapture < interval) return;
    this.lastCapture = nowSec;
    const s = this.slots[this.head];
    s.data.set(this.skel.skinData);
    s.tex.needsUpdate = true;
    s.origin.copy(this.inst.origin);
    s.t = nowSec;
    this.head = (this.head + 1) % MAX_SLOTS;
  }

  /**
   * 每帧刷显隐与亮度。
   * @param {number} nowSec   与 instance.update 同一个时钟（秒）
   * @param {number} strength 0..1：由速度 + 本体淡入淡出算好（静止时 = 0）
   */
  update(nowSec, strength) {
    const cfg = CONFIG.npc.ghost;
    const count = Math.min(MAX_SLOTS, Math.max(0, Math.round(cfg.count)));
    const life = Math.max(0.02, cfg.life);
    for (let d = 1; d <= MAX_SLOTS; d++) {
      // 从"上一帧"开始往回数：最新的那一帧就是本体自己，画出来只会把人加亮一倍。
      const s = this.slots[(this.head - d + MAX_SLOTS * 2) % MAX_SLOTS];
      const shown = d <= count && s.t >= 0 && strength > 0.004;
      if (!shown) {
        s.pts.visible = false;
        s.mat.uniforms.uGhost.value = 0;
        continue;
      }
      const age = nowSec - s.t;
      const k = Math.max(0, 1 - age / life);       // 1 = 刚经过，0 = 已经太旧
      const a = cfg.alpha * k * k * strength;      // k²：越旧掉得越快，尾巴才收得住
      // 加法混合的颜色倍率：衣服本来就暗，纯加法几乎看不见，所以再乘一个 gain
      const boost = a * (cfg.gain ?? 1);
      s.pts.visible = boost > 0.004;
      s.mat.uniforms.uGhost.value = boost;
      s.mat.uniforms.uOrigin.value.copy(s.origin);
    }
  }
}
