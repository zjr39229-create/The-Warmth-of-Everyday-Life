// 代理阴影（路线 A 的"投影"）：把每个 NPC 的骨架换成**一串骨头胶囊**，
// 场景点被胶囊挡住 sign 光时压暗 —— 人走路/抬手/坐下，影子自动跟着变。
//
// 为什么不走阴影贴图：
//   * 我们的场景是点云，没有面，也没有"物体 + 材质"的常规渲染路径；
//   * 胶囊求交是解析式（O(1)、无采样噪声、无分辨率），而且在顶点着色器里做，
//     和现有管线零冲突 —— 不需要额外的 pass、不需要深度图、不占 RT。
//
// ★ 选择规则（2026-11-18 用户反馈后改的）：
//   **只要这个 NPC 存在（可见、且淡入完成），就一定有影子。**
//   以前的版本按"在不在画面里 → 离眼睛远近"挑前 maxNpc 个 —— 镜头一转，选中的集合就变了，
//   表现就是影子忽有忽无。现在不挑：按 id 排序（稳定，不随镜头变），
//   上限 MAX_SH_NPC 只是着色器数组的安全阀，正常情况永远取不满。
//   被排除的情况只有三种：不可见、淡入没开始、以及 props.json 里显式写了 "shadow": 0。
//
// 数据流：本文件只写 SHADOW_U（materials.js 里的模块级共享 uniform 对象），
// 所有点云材质读到的是同一份数据，改一次全网生效。
//
// 预算：capsule 在数组里**按 NPC 分段**（每具 SHADOW_STRIDE 个槽），着色器里先拿每具
// 自己的包围球做早退，所以"每个 NPC 都给"并不会变成"每点测 40 个胶囊"。
import * as THREE from 'three';
import { CONFIG } from '../core/config.js';
import { SHADOW_U, MAX_SH_NPC, SHADOW_STRIDE } from '../gfx/materials.js';
import { RIG } from '../gfx/lightrig.js';

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _wa = new THREE.Vector3();
const _wb = new THREE.Vector3();

/** 明确不投影的物件（老板：柜台把他整个人挡死了，影子只会投在柜台里侧，永远看不见）。
 *  也可以在 props.json 里对这个物件写 "shadow": 0 —— 数据驱动的做法优先，
 *  这里只是给"没有 props 覆盖"的情况兜底。 */
const DEFAULT_SKIP = [];

export class ProxyShadow {
  constructor(cfg = CONFIG.shadow) {
    this.cfg = cfg || {};
    this.enabled = this.cfg.enabled !== false;
    this._bones = new WeakMap();     // Skeleton → [{ ia, ib, r }]，骨名只在第一次查一次
    // 阴影方向 = 指向光源 = −sign.dir（近垂直的灯箱光）。
    // 不能用 key：key 是掠射的，影子会投成一道水平长条（仓库里踩过，见 lightrig.js 的注释）。
    const d = RIG.sign.direction;
    SHADOW_U.uShDir.value.set(-d[0], -d[1], -d[2]).normalize();
    this._skip = new Set([...(this.cfg.skip || []), ...DEFAULT_SKIP]);
    this._warned = false;
    this.apply();
  }

  setEnabled(on) {
    this.enabled = !!on;
    if (!this.enabled) { SHADOW_U.uShN.value = 0; SHADOW_U.uShNpcN.value = 0; }
  }

  /** 把 cfg 里的数值刷进共享 uniform。改完参数（调参台 / __act2.shadow.cfg）调一次即可。 */
  apply() {
    const c = this.cfg;
    SHADOW_U.uShSoft.value = c.soft ?? 0.11;
    SHADOW_U.uShRayLen.value = c.rayLen ?? 2.0;
    SHADOW_U.uShStrength.value = c.strength ?? 0.75;
    SHADOW_U.uShMinDelta.value = c.minDelta ?? 0.04;
    const pool = c.pool || {};
    SHADOW_U.uShPoolOn.value = pool.on === false ? 0 : 1;
    SHADOW_U.uShPoolR.value = pool.radius ?? 0.16;
    SHADOW_U.uShPoolH.value = pool.height ?? 0.19;
    SHADOW_U.uShDebug.value = c.debug ? 1 : 0;
    this._skip = new Set([...(c.skip || []), ...DEFAULT_SKIP]);
  }
  _applyStatic() { this.apply(); }

  /** ?pshadow=2 诊断视图：遮挡率画成品红（不影响其它任何东西） */
  setDebug(on) { this.cfg.debug = !!on; SHADOW_U.uShDebug.value = on ? 1 : 0; }

  /** 给调参台 / 控制台看的一行读数 */
  stats() {
    const n = SHADOW_U.uShNpcN.value;
    const C = SHADOW_U.uShNpcC.value;
    const circles = [];
    for (let i = 0; i < n; i++) {
      circles.push({
        r: +C[i * 4 + 3].toFixed(2),
        k: SHADOW_U.uShNpcK.value[i] | 0,
      });
    }
    return {
      npc: n,
      caps: SHADOW_U.uShN.value,
      circles,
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
    if (list.length > SHADOW_STRIDE && !this._warned) {
      this._warned = true;
      console.warn(`[shadow] CONFIG.shadow.bones 有 ${list.length} 根，超过每具 ${SHADOW_STRIDE} 个槽，多的会被丢掉`);
    }
    this._bones.set(skel, list);
    return list;
  }

  /** 这具要不要投影 */
  _want(rec) {
    if (!rec.isRig || !rec.pts || rec.pts.visible === false) return false;
    const pr = rec.pr || {};
    if (pr.shadow === 0 || pr.shadow === false || pr.noShadow) return false;   // props 里显式关掉
    if (this._skip.has(String(pr.id))) return false;
    const inst = rec.instance;
    if (!inst || !inst.origin) return false;
    if ((inst.fade ?? 1) <= 0.02) return false;       // 还没淡入 / 已经淡出
    return true;
  }

  /**
   * 每帧刷新。**不再看相机**：谁在场景里，谁就有影子。
   * @param {Array} recs layout.items
   */
  update(recs) {
    if (!this.enabled) { SHADOW_U.uShN.value = 0; SHADOW_U.uShNpcN.value = 0; return 0; }
    const cfg = this.cfg;
    const capNpc = Math.min(MAX_SH_NPC, Math.max(0, (cfg.maxNpc ?? MAX_SH_NPC) | 0));

    const cand = [];
    for (const rec of recs) if (this._want(rec)) cand.push(rec);
    // 稳定排序：同一批 NPC 每帧的顺序不变，选中的集合就不会随镜头/走位跳变。
    cand.sort((a, b) => String(a.pr.id).localeCompare(String(b.pr.id)));

    const A = SHADOW_U.uShA.value;
    const B = SHADOW_U.uShB.value;
    const C = SHADOW_U.uShNpcC.value;
    const K = SHADOW_U.uShNpcK.value;
    const poolR = (cfg.pool && cfg.pool.on !== false) ? (cfg.pool.radius ?? 0.16) : 0;
    const soft = cfg.soft ?? 0.11;

    let nNpc = 0, nCaps = 0;
    for (const rec of cand) {
      if (nNpc >= capNpc) break;
      const list = this._index(rec.rig);
      if (!list.length) continue;
      const u = rec.mat.uniforms;
      const basis = u.uBasis.value, origin = u.uOrigin.value;
      const fade = Math.max(0.35, Math.min(1, rec.instance.fade ?? 1));
      const base = nNpc * SHADOW_STRIDE;

      let cnt = 0, maxR = 0;
      let minX = Infinity, minY = Infinity, minZ = Infinity;
      let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
      for (const c of list) {
        if (cnt >= SHADOW_STRIDE) break;
        rec.rig.pos(c.ia, _a); rec.rig.pos(c.ib, _b);
        _wa.copy(_a).applyMatrix3(basis).add(origin);
        _wb.copy(_b).applyMatrix3(basis).add(origin);
        const o = (base + cnt) * 4;
        A[o] = _wa.x; A[o + 1] = _wa.y; A[o + 2] = _wa.z; A[o + 3] = c.r * fade;
        B[o] = _wb.x; B[o + 1] = _wb.y; B[o + 2] = _wb.z; B[o + 3] = 0;
        if (_wa.x < minX) minX = _wa.x; if (_wa.x > maxX) maxX = _wa.x;
        if (_wa.y < minY) minY = _wa.y; if (_wa.y > maxY) maxY = _wa.y;
        if (_wa.z < minZ) minZ = _wa.z; if (_wa.z > maxZ) maxZ = _wa.z;
        if (_wb.x < minX) minX = _wb.x; if (_wb.x > maxX) maxX = _wb.x;
        if (_wb.y < minY) minY = _wb.y; if (_wb.y > maxY) maxY = _wb.y;
        if (_wb.z < minZ) minZ = _wb.z; if (_wb.z > maxZ) maxZ = _wb.z;
        if (c.r > maxR) maxR = c.r;
        cnt++;
      }
      if (!cnt) continue;

      // 这具自己的包围球：端点包围盒的半对角线 + 最粗的胶囊 + 软边 + 贴地暗区
      // （暗区可能比最远的骨头还伸出去，圈小了会被早退切掉，原地出现一条笔直的暗边）
      const cx = (minX + maxX) * 0.5, cy = (minY + maxY) * 0.5, cz = (minZ + maxZ) * 0.5;
      const hx = (maxX - minX) * 0.5, hy = (maxY - minY) * 0.5, hz = (maxZ - minZ) * 0.5;
      C[nNpc * 4] = cx; C[nNpc * 4 + 1] = cy; C[nNpc * 4 + 2] = cz;
      C[nNpc * 4 + 3] = Math.sqrt(hx * hx + hy * hy + hz * hz) + maxR + soft * 2 + poolR;
      K[nNpc] = cnt;
      nNpc++;
      nCaps += cnt;
    }

    SHADOW_U.uShN.value = nCaps;
    SHADOW_U.uShNpcN.value = nNpc;
    return nCaps;
  }
}
