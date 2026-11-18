// 代理阴影（路线 A 的"投影"）：把每个 NPC 的骨架换成**一串骨头胶囊**，
// 场景点被胶囊挡住 sign 光时压暗 —— 人走路/抬手/坐下，影子自动跟着变。
//
// 为什么不走阴影贴图：
//   * 我们的场景是点云，没有面，也没有"物体 + 材质"的常规渲染路径；
//   * 胶囊求交是解析式（O(1)、无采样噪声、无分辨率），而且在顶点着色器里做，
//     和现有管线零冲突 —— 不需要额外的 pass、不需要深度图、不占 RT。
//
// 预算：每帧只处理离眼睛最近的 maxNpc 具；每具 bones.length 个胶囊；
// 总数不超过 MAX_SHADOW。着色器里还有一次水平包围圆早退，绝大多数点不进循环。
//
// 数据流：本文件只写 SHADOW_U（materials.js 里的模块级共享 uniform 对象），
// 所有点云材质读到的是同一份数据，改一次全网生效。
import * as THREE from 'three';
import { CONFIG } from '../core/config.js';
import { SHADOW_U, MAX_SHADOW } from '../gfx/materials.js';
import { RIG } from '../gfx/lightrig.js';

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _wa = new THREE.Vector3();
const _wb = new THREE.Vector3();

export class ProxyShadow {
  constructor(cfg = CONFIG.shadow) {
    this.cfg = cfg || {};
    this.enabled = this.cfg.enabled !== false;
    this._bones = new WeakMap();     // Skeleton → [{ ia, ib, r }]，骨名只在第一次查一次
    // 阴影方向 = 指向光源 = −sign.dir（近垂直的灯箱光）。
    // 不能用 key：key 是掠射的，影子会投成一道水平长条（仓库里踩过，见 lightrig.js 的注释）。
    const d = RIG.sign.direction;
    SHADOW_U.uShDir.value.set(-d[0], -d[1], -d[2]).normalize();
    this._applyStatic();
  }

  setEnabled(on) {
    this.enabled = !!on;
    if (!this.enabled) SHADOW_U.uShN.value = 0;
  }

  /** 把 cfg 里的数值刷进共享 uniform。改完参数（调参台 / __act2.shadow.cfg）调一次即可。 */
  apply() {
    const c = this.cfg;
    SHADOW_U.uShSoft.value = c.soft ?? 0.30;
    SHADOW_U.uShRayLen.value = c.rayLen ?? 2.0;
    SHADOW_U.uShStrength.value = c.strength ?? 0.85;
    SHADOW_U.uShMinDelta.value = c.minDelta ?? 0.035;
    const pool = c.pool || {};
    SHADOW_U.uShPoolOn.value = pool.on === false ? 0 : 1;
    SHADOW_U.uShPoolR.value = pool.radius ?? 0.62;
    SHADOW_U.uShPoolH.value = pool.height ?? 0.45;
    SHADOW_U.uShDebug.value = c.debug ? 1 : 0;
  }
  _applyStatic() { this.apply(); }

  /** ?pshadow=2 诊断视图：遮挡率画成品红（不影响其它任何东西） */
  setDebug(on) { this.cfg.debug = !!on; SHADOW_U.uShDebug.value = on ? 1 : 0; }

  /** 给调参台 / 控制台看的一行读数 */
  stats() {
    return {
      n: SHADOW_U.uShN.value,
      r: +SHADOW_U.uShR.value.toFixed(2),
      c: SHADOW_U.uShC.value.toArray().map((v) => +v.toFixed(2)),
      strength: SHADOW_U.uShStrength.value,
      minDelta: SHADOW_U.uShMinDelta.value,
      pool: [SHADOW_U.uShPoolOn.value, SHADOW_U.uShPoolR.value, SHADOW_U.uShPoolH.value],
    };
  }

  _index(skel) {
    let list = this._bones.get(skel);
    if (list) return list;
    list = [];
    for (const c of this.cfg.bones || []) {
      const ia = skel.bone(c.bone);
      if (ia < 0) continue;
      const ib = c.child ? skel.bone(c.child) : ia;
      list.push({ ia, ib: ib < 0 ? ia : ib, r: c.r ?? 0.08 });
    }
    this._bones.set(skel, list);
    return list;
  }

  /**
   * @param {Array} recs  layout.items
   * @param {object} view 相机（要有 eye 和 angleTo）——用来挑"画面里最值得投的那几具"
   */
  update(recs, view) {
    if (!this.enabled) { SHADOW_U.uShN.value = 0; return 0; }
    const cfg = this.cfg;
    const maxNpc = Math.max(0, cfg.maxNpc | 0);
    const maxCaps = Math.min(MAX_SHADOW, Math.max(0, cfg.maxCaps | 0));
    const eye = view.eye;

    // 挑选顺序：**先看"在不在画面里"**，再看远近。
    // 只按距离排会把"镜头正对着的走路 NPC"挤掉（它往往离得最远），
    // 结果就是"看得见的人没影子、看不见的人有影子"。
    const cand = [];
    for (const rec of recs) {
      if (!rec.isRig || !rec.pts || rec.pts.visible === false) continue;
      const inst = rec.instance;
      if (!inst || !inst.origin) continue;
      if ((inst.fade ?? 1) <= 0.02) continue;
      const ang = view.angleTo ? view.angleTo(inst.origin) : 0;   // 度
      cand.push({ rec, ang, d: inst.origin.distanceToSquared(eye) });
    }
    if (!cand.length) { SHADOW_U.uShN.value = 0; return 0; }
    // 视锥内（>50° 基本在画面外）优先；同档再按距离
    cand.sort((p, q) => {
      const pa = p.ang > 50 ? 1 : 0, qa = q.ang > 50 ? 1 : 0;
      if (pa !== qa) return pa - qa;
      return p.d - q.d;
    });

    const A = SHADOW_U.uShA.value;
    const B = SHADOW_U.uShB.value;
    let n = 0;
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    let maxR = 0;

    for (let ci = 0; ci < cand.length && ci < maxNpc; ci++) {
      const rec = cand[ci].rec;
      const sk = rec.rig;
      const u = rec.mat.uniforms;
      const basis = u.uBasis.value, origin = u.uOrigin.value;
      const fade = Math.max(0.35, Math.min(1, rec.instance.fade ?? 1));
      for (const c of this._index(sk)) {
        if (n >= maxCaps) break;
        sk.pos(c.ia, _a); sk.pos(c.ib, _b);
        _wa.copy(_a).applyMatrix3(basis).add(origin);
        _wb.copy(_b).applyMatrix3(basis).add(origin);
        const o = n * 4;
        A[o] = _wa.x; A[o + 1] = _wa.y; A[o + 2] = _wa.z; A[o + 3] = c.r * fade;
        B[o] = _wb.x; B[o + 1] = _wb.y; B[o + 2] = _wb.z; B[o + 3] = 0;
        if (_wa.x < minX) minX = _wa.x; if (_wa.x > maxX) maxX = _wa.x;
        if (_wa.y < minY) minY = _wa.y; if (_wa.y > maxY) maxY = _wa.y;
        if (_wa.z < minZ) minZ = _wa.z; if (_wa.z > maxZ) maxZ = _wa.z;
        if (_wb.x < minX) minX = _wb.x; if (_wb.x > maxX) maxX = _wb.x;
        if (_wb.y < minY) minY = _wb.y; if (_wb.y > maxY) maxY = _wb.y;
        if (_wb.z < minZ) minZ = _wb.z; if (_wb.z > maxZ) maxZ = _wb.z;
        if (c.r > maxR) maxR = c.r;
        n++;
      }
      if (n >= maxCaps) break;
    }

    if (!n) { SHADOW_U.uShN.value = 0; return 0; }
    const cx = (minX + maxX) * 0.5, cy = (minY + maxY) * 0.5, cz = (minZ + maxZ) * 0.5;
    let r2 = 0;
    for (let i = 0; i < n; i++) {
      const o = i * 4;
      const dx = A[o] - cx, dy = A[o + 1] - cy, dz = A[o + 2] - cz;
      r2 = Math.max(r2, dx * dx + dy * dy + dz * dz);
      const ex = B[o] - cx, ey = B[o + 1] - cy, ez = B[o + 2] - cz;
      r2 = Math.max(r2, ex * ex + ey * ey + ez * ez);
    }
    SHADOW_U.uShC.value.set(cx, cy, cz);
    // 包围圆必须把"贴地暗区"也圈进去：暗区半径可能比最远的骨头还远，
    // 圈小了会被早退切掉，原地出现一条笔直的暗边（看起来像贴图错位）。
    const poolR = (cfg.pool && cfg.pool.on !== false) ? (cfg.pool.radius ?? 0.62) : 0;
    SHADOW_U.uShR.value = Math.sqrt(r2) + maxR + (this.cfg.soft ?? 0.3) * 2 + poolR;
    SHADOW_U.uShN.value = n;
    return n;
  }
}
