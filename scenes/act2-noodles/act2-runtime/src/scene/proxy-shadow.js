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
import { SHADOW_U, MAX_SH_NPC, SHADOW_STRIDE, MAX_SH_POOL, MAX_SH_OBB } from '../gfx/materials.js';
import { RIG } from '../gfx/lightrig.js';
import { basisFromYaw } from './layout.js';

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _wa = new THREE.Vector3();
const _wb = new THREE.Vector3();
const _corner = new THREE.Vector3();
const UP_V = new THREE.Vector3().fromArray(RIG.up || [0, -1, 0]).normalize();
const GROUND_C = RIG.ground ? -RIG.ground.d : 1.1194034432406412;

/** 明确不投影的物件（老板：柜台把他整个人挡死了，影子只会投在柜台里侧，永远看不见）。
 *  也可以在 props.json 里对这个物件写 "shadow": 0 —— 数据驱动的做法优先，
 *  这里只是给"没有 props 覆盖"的情况兜底。 */
const DEFAULT_SKIP = [];

/** 体型比例 k 的标定：CONFIG.shadow.bones[].r 是按 1.76 m 成人写死的（髋 0.17 m ≈ 身高 10%）。
 *  同一串半径套到 0.98 m 的幼童身上，髋/胸会占身高 17%/16%，影子明显"胖一圈"。
 *  所以每具按自己的几何高度等比例缩放胶囊半径与贴地暗斑 —— 只缩放影子，不动骨架和点云。 */
const ADULT_H = 1.76;                       // 成人基准身高（米），与 bones[].r 的标定同源
const SCALE_MIN = 0.35, SCALE_MAX = 1.6;    // 钳制：异常几何不许把影子放大/缩小到荒谬
// 成人中性带：实测现有三具成人 NPC 的 bin 高度是 1.6997~1.7009 m（烘焙时就不是 1.76），
// 照 h/1.76 算会得到 0.966 —— 半径全体缩 3.4%，与"现有观感一像素不变"直接冲突。
// 带内一律取 1.0（乘 1.0 逐位不变），只有明显偏离成人身高（幼童 0.979）才真正缩放。
const ADULT_K_LO = 0.94, ADULT_K_HI = 1.06; // 1.76 m × 这两档 = 1.65~1.87 m

export class ProxyShadow {
  constructor(cfg = CONFIG.shadow) {
    this.cfg = cfg || {};
    this.enabled = this.cfg.enabled !== false;
    this._bones = new WeakMap();     // Skeleton → [{ ia, ib, r }]，骨名只在第一次查一次
    this._box = new WeakMap();       // BufferGeometry → 本地包围盒（静物只算一次）
    this._boxYaw = new WeakMap();    // BufferGeometry → 按物件自身朝向量的包围盒（见 _bboxYaw）
    this._ks = [];                   // 上一帧每具 NPC 的体型比例 k（stats() 读，顺序同 cand）
    // 阴影方向 = 指向光源 = −sign.dir（近垂直的灯箱光）。
    // 不能用 key：key 是掠射的，影子会投成一道水平长条（仓库里踩过，见 lightrig.js 的注释）。
    const d = RIG.sign.direction;
    SHADOW_U.uShDir.value.set(-d[0], -d[1], -d[2]).normalize();
    this._skip = new Set([...(this.cfg.skip || []), ...DEFAULT_SKIP]);
    this._warnedKeys = new Set();    // 预算溢出告警的"只响一次"台账（见 _warnOnce）
    this._overflow = { npc: [], obb: [] };   // 上一帧因为超预算而被丢掉的物件 id（stats 用）
    this.apply();
  }

  setEnabled(on) {
    this.enabled = !!on;
    if (!this.enabled) {
      SHADOW_U.uShN.value = 0; SHADOW_U.uShNpcN.value = 0;
      this._ks = [];                 // 关掉后 stats() 不该还留着上一帧的 k
    }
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

  /** 超出预算时的告警：**每种原因只响一次**，之后静默（否则每帧刷屏，反而没人看）。 */
  _warnOnce(key, msg) {
    if (this._warnedKeys.has(key)) return;
    this._warnedKeys.add(key);
    console.warn('[shadow] ' + msg);
  }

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
      obbs: SHADOW_U.uShObbN.value,            // 静物投射体（形状投出来的影）
      pools: SHADOW_U.uShPoolN.value,          // 接触暗斑条数（目前只有人）
      circles,
      // 每具的体型比例 k（1 = 按成人原尺寸，幼童 ≈0.55）。顺序与 circles 一一对应 ——
      // 调参台里看"这具缩了多少"就看这一项；circles[].k 仍是胶囊根数，保持原样。
      k: this._ks.map((x) => +x.toFixed(3)),
      strength: SHADOW_U.uShStrength.value,
      minDelta: SHADOW_U.uShMinDelta.value,
      pool: [SHADOW_U.uShPoolOn.value, SHADOW_U.uShPoolR.value, SHADOW_U.uShPoolH.value],
      // 上一帧因为超预算被丢掉的物件：任何一项非空 = 场景已经"少影子"了，该抬宏或减物件
      dropped: { npc: this._overflow.npc.slice(), obb: this._overflow.obb.slice() },
      budget: { npc: MAX_SH_NPC, caps: SHADOW_STRIDE * MAX_SH_NPC, obb: MAX_SH_OBB },
    };
  }

  _index(skel, pr) {
    let list = this._bones.get(skel);
    if (list) return list;
    list = [];
    for (const c of this.cfg.bones || []) {
      const ia = skel.bone(c.bone);
      if (ia < 0) continue;
      const ib = c.child ? skel.bone(c.child) : ia;
      list.push({ ia, ib: ib < 0 ? ia : ib, r: c.r ?? 0.08 });
    }
    // 手里那件大东西（撑伞的伞面）：绑一根骨 + 一个模型空间偏移，做成"球"（A==B）。
    // 不加这个的话，1 m 宽的伞面在地上一片暗都没有 —— 只有人的窄影。
    const disc = pr && pr.shadowDisc;
    if (disc && disc.bone) {
      const bi = skel.bone(disc.bone);
      if (bi >= 0) {
        list.push({ ia: bi, ib: bi, r: disc.r ?? 0.5, off: disc.at || null });
      }
    }
    if (list.length > SHADOW_STRIDE) {
      this._warnOnce('bones', `CONFIG.shadow.bones 有 ${list.length} 项，超过每具 ${SHADOW_STRIDE} 个槽，多的会被丢掉`);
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

  /** 静物要不要投接触影：有几何、不隐、不是场景本身、没被显式关掉 */
  _wantProp(rec) {
    if (rec.isRig) return false;
    const pts = rec.pts, pr = rec.pr;
    if (!pts || !pr) return false;
    if (pts.visible === false) return false;
    if (pts.userData && (pts.userData.role === 'scene' || !pts.userData.shadowReceive)) return false;
    if (pr.shadow === 0 || pr.shadow === false || pr.noShadow) return false;
    if (this._skip.has(String(pr.id))) return false;
    return true;
  }

  /** 本地包围盒（每个几何只算一次）。物件会动（手机被拿起、车开走），
   *  所以存**本地**的、每帧再用当前 uBasis/uOrigin 变换 8 个角 —— 影子跟着物件走。 */
  _bbox(pts) {
    let b = this._box.get(pts.geometry);
    if (b) return b;
    const pos = pts.geometry.getAttribute('position');
    const n = pos.count;
    const arr = pos.array;
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < n; i++) {
      const x = arr[i * 3], y = arr[i * 3 + 1], z = arr[i * 3 + 2];
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (z < z0) z0 = z; if (z > z1) z1 = z;
    }
    // ★ 空几何（资产没加载出来 / bin 是 0 字节）会留下 min=+∞、max=−∞，
    //   往下算 (x0+x1)*0.5 就是 NaN。NaN 一旦写进 uShObbC 的**第 0 个元素**，
    //   three 上传 vec4[] 时会抛 `firstElem.toArray is not a function`，
    //   而那个异常发生在渲染里 ⇒ 整页黑屏、每帧都抛（2026-11-19 用户遇到的真凶）。
    //   这里直接退化成一个边长 0.2 m 的小盒子，别让非有限值流出去。
    if (!(n > 0) || !Number.isFinite(x0 + y0 + z0 + x1 + y1 + z1)) {
      this._warnOnce('bbox', '有物件的点云是空的（资产没加载出来？），影子按 0.2 m 小盒兜底');
      x0 = y0 = z0 = -0.1; x1 = y1 = z1 = 0.1;
    }
    b = { x0, y0, z0, x1, y1, z1 };
    this._box.set(pts.geometry, b);
    return b;
  }

  /** 世界坐标烘焙的物件（主角桌就是这个）用它量包围盒。
   *
   *  为什么需要：桌子是**世界坐标预烘**的（props 里 at:[0,0,0]、uBasis=I），
   *  它自己转了 44.5°。直接对世界坐标取 AABB 会得到 1.17×1.21 的盒子，
   *  而桌子实际是 1.13×0.65 —— 影子会在桌前沿外多出一圈 0.28 m 的方角。
   *  这里按 props 的 shadowYaw 把点投到 (r, -f, up) 上再取 min/max，
   *  坐标架与 layout 的 space:'local' 同序（x=r, y=-f, z=up）。
   */
  _bboxYaw(pts, yaw) {
    const g = pts.geometry;
    const hit = this._boxYaw.get(g);
    if (hit && hit.yaw === yaw) return hit.bb;
    const { r, f } = basisFromYaw(yaw, UP_V);
    const pos = g.getAttribute('position'), arr = pos.array, n = pos.count;
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < n; i++) {
      const px = arr[i * 3], py = arr[i * 3 + 1], pz = arr[i * 3 + 2];
      const u = px * r.x + py * r.y + pz * r.z;
      const v = -(px * f.x + py * f.y + pz * f.z);
      const w = px * UP_V.x + py * UP_V.y + pz * UP_V.z;
      if (u < x0) x0 = u; if (u > x1) x1 = u;
      if (v < y0) y0 = v; if (v > y1) y1 = v;
      if (w < z0) z0 = w; if (w > z1) z1 = w;
    }
    const bb = { x0, y0, z0, x1, y1, z1, r, f };
    this._boxYaw.set(g, { yaw, bb });
    return bb;
  }

  /** 这具体型比例 k：几何包围盒高度 / 1.76 m（成人基准），用于缩放胶囊半径和贴地暗斑。
   *
   *  高度取**模型空间的 z**（`_bbox` 的 z1 − z0，不是 y）：layout.js 里 uCutBelow 就是拿
   *  localP.z 跟柜台沿 1.12 m 比较，模型空间是 z 向上；uBasis 的第 3 列 = up，
   *  所以 yaw 旋转不会改变这个高度，也不需要换到世界空间再量。
   *
   *  _bbox 按 geometry 缓存（每具只扫一遍点云），这里每帧只做一次减法 + 除法，不是热点。
   *  props.json 的 shadowScale 优先（调试特殊体型不用重烘 bin），但同样过钳制。
   *  成人带内返回精确的 1.0 —— 保证现有三具 NPC 的 uniform 数值逐位不变。
   */
  _scale(rec) {
    const pr = rec.pr || {};
    const ov = pr.shadowScale;
    if (ov !== undefined && ov !== null && Number.isFinite(+ov)) {
      // 数据驱动优先：props.json 写 "shadowScale": 0.5 就直接用 0.5（仍然防手滑写出 10 倍影子）
      return Math.min(SCALE_MAX, Math.max(SCALE_MIN, +ov));
    }
    const bb = this._bbox(rec.pts);
    const raw = (bb.z1 - bb.z0) / ADULT_H;
    if (!Number.isFinite(raw) || raw <= 0) return 1;      // 空几何 / 异常值：按成人兜底
    if (raw >= ADULT_K_LO && raw <= ADULT_K_HI) return 1; // 成人带：恒等，肉眼/像素都不变
    return Math.min(SCALE_MAX, Math.max(SCALE_MIN, raw));
  }

  /** 把一条"接触暗斑"写进 uniform：中心（水平）、半径、落脚平面高度。
   *  非有限值不许进 uniform —— 见 _sanitize() 的注释（会让 three 抛异常、整页黑屏）。 */
  _pushPool(nPool, cx, cy, cz, r, baseH) {
    const C = SHADOW_U.uShPoolC.value;
    if (!Number.isFinite(cx + cy + cz + r + baseH)) {
      this._warnOnce('pool', '接触暗斑出现非有限值，已按 0 处理');
      cx = cy = cz = r = baseH = 0;
    }
    SHADOW_U.uShPoolB.value[nPool] = baseH;
    C[nPool * 4] = cx; C[nPool * 4 + 1] = cy; C[nPool * 4 + 2] = cz; C[nPool * 4 + 3] = r;
  }

  /** 兜底：three 上传 `vec4 uShA[72]` 这种数组 uniform 时，只看 `value[0]` 是不是数字；
   *  一旦是 NaN/Infinity 就退化成"当作对象数组"去调 `firstElem.toArray` ⇒
   *  `TypeError: firstElem.toArray is not a function`，而且是在渲染里抛的，
   *  于是**每一帧都抛、整页黑屏**（2026-11-19 用户遇到的就是这个）。
   *  所以这里在交给 three 之前把非有限值清掉：代价是这一帧少一块影子，比崩掉强得多。 */
  _sanitize() {
    const checks = [
      ['uShA', SHADOW_U.uShA.value], ['uShB', SHADOW_U.uShB.value],
      ['uShNpcC', SHADOW_U.uShNpcC.value], ['uShPoolC', SHADOW_U.uShPoolC.value],
      ['uShObbC', SHADOW_U.uShObbC.value], ['uShObbH', SHADOW_U.uShObbH.value],
      ['uShObbX', SHADOW_U.uShObbX.value], ['uShObbY', SHADOW_U.uShObbY.value],
      ['uShObbZ', SHADOW_U.uShObbZ.value],
    ];
    for (const [name, arr] of checks) {
      if (!Number.isFinite(arr[0])) {
        arr.fill(0);
        this._warnOnce('sanitize:' + name, `阴影数组 ${name}[0] 不是有限数，已清零（这一帧少一块影子）`);
      }
    }
  }

  /**
   * 每帧刷新。**不再看相机**：谁在场景里，谁就有影子。
   * @param {Array} recs layout.items
   */
  update(recs) {
    if (!this.enabled) {
      SHADOW_U.uShN.value = 0; SHADOW_U.uShNpcN.value = 0; SHADOW_U.uShPoolN.value = 0;
      SHADOW_U.uShObbN.value = 0;
      this._sanitize();          // 关掉的时候也不能把上一次的 NaN 留在 uniform 里
      this._ks = [];
      return 0;
    }
    const cfg = this.cfg;
    const capNpc = Math.min(MAX_SH_NPC, Math.max(0, (cfg.maxNpc ?? MAX_SH_NPC) | 0));
    const poolOn = !(cfg.pool && cfg.pool.on === false);
    const propsCfg = cfg.props || {};
    const propsOn = propsCfg.on !== false;
    const poolH = (cfg.pool && cfg.pool.height) || 0.19;

    const cand = [];
    for (const rec of recs) if (this._want(rec)) cand.push(rec);
    // 稳定排序：同一批 NPC 每帧的顺序不变，选中的集合就不会随镜头/走位跳变。
    cand.sort((a, b) => String(a.pr.id).localeCompare(String(b.pr.id)));

    const A = SHADOW_U.uShA.value;
    const B = SHADOW_U.uShB.value;
    const C = SHADOW_U.uShNpcC.value;
    const K = SHADOW_U.uShNpcK.value;
    const OBB_C = SHADOW_U.uShObbC.value;
    const OBB_H = SHADOW_U.uShObbH.value;
    const Xo = SHADOW_U.uShObbX.value;
    const Yo = SHADOW_U.uShObbY.value;
    const Zo = SHADOW_U.uShObbZ.value;
    const poolR = poolOn ? (cfg.pool.radius ?? 0.16) : 0;
    const soft = cfg.soft ?? 0.11;
    // 静物影子的两个可调量（?tune=shadow 里有滑条）：
    //   soft   边缘渐变宽度 —— 从物件边界往外越来越浅，和人影的软边同一个观感
    //   inflate 盒子往外胀/往里收，直接改影子大小（负值收，正值胀）
    const obbCfg = cfg.obb || {};
    const obbPad = soft + (obbCfg.inflate ?? 0);
    SHADOW_U.uShObbSoft.value = Math.max(0.005, obbCfg.soft ?? 0.14);

    let nNpc = 0, nCaps = 0, nPool = 0, nObb = 0;
    const ks = [];        // 这一帧每具的 k，顺序和写入 uShNpcC 的顺序一致（stats 用）

    // 预算溢出：先算清楚"本来该投几具 / 几件"，再决定要不要喊。
    // 以前这里是静默 break —— 多出来的那个物件会**无声地没有影子**，排查起来极费劲。
    const overNpc = cand.slice(capNpc).map((r) => String(r.pr.id));
    this._overflow.npc = overNpc;
    if (overNpc.length) {
      this._warnOnce('npc', `NPC 影子上限 ${capNpc} 具，超出的被跳过：${overNpc.join(', ')}（调 CONFIG.shadow.maxNpc 或 MAX_SH_NPC）`);
    }
    let overObb = [];
    if (propsOn) {
      const eligible = [];
      for (const rec of recs) if (this._wantProp(rec)) eligible.push(rec);
      if (eligible.length > MAX_SH_OBB) {
        overObb = eligible.slice(MAX_SH_OBB).map((r) => String(r.pr.id));
        this._warnOnce('obb', `静物投影上限 ${MAX_SH_OBB} 件，超出的被跳过：${overObb.join(', ')}（调大 MAX_SH_OBB）`);
      }
    }
    this._overflow.obb = overObb;

    for (const rec of cand) {
      if (nNpc >= capNpc) break;
      const list = this._index(rec.rig, rec.pr);
      if (!list.length) continue;
      const k = this._scale(rec);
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
        // 手里物件的偏移（伞面的球心 = 手的位置 + 模型空间偏移）
        if (c.off) {
          _a.x += c.off[0]; _a.y += c.off[1]; _a.z += c.off[2];
          _b.x += c.off[0]; _b.y += c.off[1]; _b.z += c.off[2];
        }
        _wa.copy(_a).applyMatrix3(basis).add(origin);
        _wb.copy(_b).applyMatrix3(basis).add(origin);
        const r = c.r * k;                 // 体型缩放只作用在半径上；k=1 时 r ≡ c.r（乘 1 精确）
        const o = (base + cnt) * 4;
        // 骨头位置理论上一定有限，但蒙皮矩阵一旦出一个 NaN 就会顺着流进 uniform。
        // 宁可这根胶囊没影子，也不要让 NaN 传到 three 的 uniform 上传里（那一抛就是黑屏）。
        if (!Number.isFinite(_wa.x + _wa.y + _wa.z + _wb.x + _wb.y + _wb.z + r)) {
          this._warnOnce('cap', '某个骨头胶囊出现非有限值，已跳过');
          A[o] = A[o + 1] = A[o + 2] = A[o + 3] = 0;
          B[o] = B[o + 1] = B[o + 2] = B[o + 3] = 0;
          cnt++;
          continue;
        }
        A[o] = _wa.x; A[o + 1] = _wa.y; A[o + 2] = _wa.z; A[o + 3] = r * fade;
        B[o] = _wb.x; B[o + 1] = _wb.y; B[o + 2] = _wb.z; B[o + 3] = 0;
        if (_wa.x < minX) minX = _wa.x; if (_wa.x > maxX) maxX = _wa.x;
        if (_wa.y < minY) minY = _wa.y; if (_wa.y > maxY) maxY = _wa.y;
        if (_wa.z < minZ) minZ = _wa.z; if (_wa.z > maxZ) maxZ = _wa.z;
        if (_wb.x < minX) minX = _wb.x; if (_wb.x > maxX) maxX = _wb.x;
        if (_wb.y < minY) minY = _wb.y; if (_wb.y > maxY) maxY = _wb.y;
        if (_wb.z < minZ) minZ = _wb.z; if (_wb.z > maxZ) maxZ = _wb.z;
        if (r > maxR) maxR = r;
        cnt++;
      }
      if (!cnt) continue;

      // 这具自己的包围球：端点包围盒的半对角线 + 最粗的胶囊 + 软边 + 贴地暗区
      // （暗区可能比最远的骨头还伸出去，圈小了会被早退切掉，原地出现一条笔直的暗边）
      const cx = (minX + maxX) * 0.5, cy = (minY + maxY) * 0.5, cz = (minZ + maxZ) * 0.5;
      const hx = (maxX - minX) * 0.5, hy = (maxY - minY) * 0.5, hz = (maxZ - minZ) * 0.5;
      C[nNpc * 4] = cx; C[nNpc * 4 + 1] = cy; C[nNpc * 4 + 2] = cz;
      // 早退球必须用**缩放后**的暗斑半径，否则幼童（k<1）的球偏大、k>1 时球偏小会切掉影子边
      C[nNpc * 4 + 3] = Math.sqrt(hx * hx + hy * hy + hz * hz) + maxR + soft * 2 + poolR * k;
      K[nNpc] = cnt;
      ks.push(k);
      nNpc++;
      nCaps += cnt;

      // 人自己也是一条接触暗斑：脚底 + 地面。半径跟着体型缩（幼童 0.55 × 成人圈）
      if (poolR > 0 && nPool < MAX_SH_POOL) {
        const o = origin;
        this._pushPool(nPool++, o.x, o.y, o.z, poolR * k, 0);
      }
    }

    // 静物：一个物件 = 一个 OBB（本地包围盒 × 它自己的坐标架）。
    // 影子不再是"围着它画个圆"，而是把盒子的体积沿光线投到承接面上 ——
    // 纸巾盒和椅子自然就是两个不同大小、不同形状的影子。
    if (propsOn) {
      for (const rec of recs) {
        if (nObb >= MAX_SH_OBB) break;
        if (!this._wantProp(rec)) continue;
        const pts = rec.pts;
        if (pts.visible === false) continue;
        const u = rec.mat.uniforms;
        const basis = u.uBasis.value, origin = u.uOrigin.value;
        // 世界坐标烘焙的物件（props 里写 shadowYaw）先按自身朝向量盒，其余仍是本地 AABB × 坐标架
        const syaw = rec.pr.shadowYaw;
        let bb, e3;
        if (syaw !== undefined && syaw !== null && Number.isFinite(+syaw)) {
          bb = this._bboxYaw(pts, +syaw);
          const r = bb.r, f = bb.f;
          e3 = [r.x, r.y, r.z, -f.x, -f.y, -f.z, UP_V.x, UP_V.y, UP_V.z];
          const ax = (bb.x0 + bb.x1) * 0.5, ay = (bb.y0 + bb.y1) * 0.5, az = (bb.z0 + bb.z1) * 0.5;
          _wa.set(r.x * ax - f.x * ay + UP_V.x * az,
                  r.y * ax - f.y * ay + UP_V.y * az,
                  r.z * ax - f.z * ay + UP_V.z * az);
        } else {
          bb = this._bbox(pts);
          e3 = basis.elements;                     // 列主序：列 0/1/2 = 本地 x/y/z 轴
          const cx0 = (bb.x0 + bb.x1) * 0.5, cy0 = (bb.y0 + bb.y1) * 0.5, cz0 = (bb.z0 + bb.z1) * 0.5;
          _wa.set(cx0, cy0, cz0).applyMatrix3(basis).add(origin);
        }
        const hx = (bb.x1 - bb.x0) * 0.5 + obbPad;
        const hy = (bb.y1 - bb.y0) * 0.5 + obbPad;
        const hz = (bb.z1 - bb.z0) * 0.5 + obbPad;
        // 盒子沿 UP 的半高（用于"承接面门槛"与影子拖出去的长度）
        const hUp = Math.abs(e3[2]) * hx + Math.abs(e3[5]) * hy + Math.abs(e3[8]) * hz;
        const cH = _wa.dot(UP_V) + GROUND_C;
        const bboxBottom = cH - hUp;
        // 贴着地面的物件一律按 h=0（桌腿插进地面 15 cm，直接用 bbox 底会把地面漏掉）
        const bottomH = Math.abs(bboxBottom) < 0.30 ? 0 : bboxBottom;
        if (bottomH < -0.5 || bottomH > 2.0) continue;

        const o = nObb * 3;
        // 同一个理由：非有限值不许进 uniform（uShObbC[0] 是 NaN 就会整页黑屏）。
        if (!Number.isFinite(_wa.x + _wa.y + _wa.z + hx + hy + hz + bottomH)) {
          this._warnOnce('obb-nan', '某个静物的投影体出现非有限值，已跳过（物件本身不受影响）');
          continue;
        }
        Xo[o] = e3[0]; Xo[o + 1] = e3[1]; Xo[o + 2] = e3[2];
        Yo[o] = e3[3]; Yo[o + 1] = e3[4]; Yo[o + 2] = e3[5];
        Zo[o] = e3[6]; Zo[o + 1] = e3[7]; Zo[o + 2] = e3[8];
        const q = nObb * 4;
        OBB_C[q] = _wa.x; OBB_C[q + 1] = _wa.y; OBB_C[q + 2] = _wa.z;
        // 早退半径：半对角线 + 影子沿光线拖出去的那一段
        OBB_C[q + 3] = Math.sqrt(hx * hx + hy * hy + hz * hz) + hUp * 0.9;
        OBB_H[q] = hx; OBB_H[q + 1] = hy; OBB_H[q + 2] = hz;
        OBB_H[q + 3] = bottomH;       // 只有"不高于物件底面"的点才吃它的影（防自遮蔽）
        nObb++;
      }
    }

    SHADOW_U.uShN.value = nCaps;
    SHADOW_U.uShNpcN.value = nNpc;
    SHADOW_U.uShPoolN.value = nPool;
    SHADOW_U.uShPoolH.value = poolH;
    SHADOW_U.uShObbN.value = nObb;
    this._sanitize();
    this._ks = ks;
    return nCaps;
  }
}
