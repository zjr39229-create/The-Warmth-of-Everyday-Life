// 蒙皮 NPC 的**摆位**（`?tune=npcplace` 用）—— 拖动、转向、导出 at/yaw。
//
// 为什么不能直接复用 scene/placement.js：
//   静态道具的位姿只活在 `uOrigin / uBasis` 两个 uniform 上，写它们就够了；
//   而蒙皮 NPC 的 `uOrigin` **每帧**被 layout.updateFrames 用 `instance.origin` 覆盖，
//   `uBasis` 在 addRig 那一刻就按 pr.yaw 定死了 —— 只改 uniform 的话下一帧就被打回原样
//   （placement.js 的 list() 里那句 `if (r.isRig) continue` 就是因为这个）。
//
// 所以这里同时改**两个地方**：
//   数据源：pr.at / pr.yaw        ← 导出的 JSON 从这里来，重启后还是它
//   运行期：instance.baseOrigin / instance.fwd / uBasis   ← 这一帧就能看见
// 影子（proxy-shadow）读的是 uBasis + 骨位置，残影读的是 instance.origin，
// 两边都会自己跟上，不需要额外通知。
import * as THREE from 'three';
import { basisFromYaw } from './layout.js';
import { RIG } from '../gfx/lightrig.js';

const UP = new THREE.Vector3().fromArray(RIG.up || [0, -1, 0]);
const GROUND_C = RIG.ground ? -RIG.ground.d : 1.1194034432406412;

export function makeNpcPlacement({ layout, axes, look, view }) {
  /** 可以摆的蒙皮 NPC（有骨架、有点云、有 pr） */
  const recs = () => (layout.items || []).filter((r) => r.isRig && r.pts && r.pr && r.pr.id);
  const byId = (id) => recs().find((r) => r.pr.id === id) || null;

  // 开台/换人时记一份"基准位置"：滑条是相对它的增量，换人不会把上一个人累积的位移带过来
  const base = new Map();     // id → { at: Vector3, yaw: number }

  function list() {
    return recs().map((r) => r.pr.id);
  }

  function select(id) {
    const r = byId(id);
    if (!r) return false;
    if (!base.has(id)) {
      base.set(id, {
        at: new THREE.Vector3().fromArray(r.pr.at || [0, 0, 0]),
        yaw: Number.isFinite(r.pr.yaw) ? r.pr.yaw : 0,
      });
    }
    return true;
  }

  /** 把 at/yaw 同时写进 props 数据与运行期副本（**绝对**坐标）。
   *
   *  ★ 2026-11-21：这个函数以前忘了放进下面 return 的对象里，于是
   *    `?tune=walk` 里那句 `if (place && place.place) place.place(...)` 永远走 else 分支：
   *    props 的 at/yaw 改了、画面里的 baseOrigin 没改 —— 人站在老起点、被新朝向推着斜走。
   *    凡是"对外承诺能摆位"的函数，必须出现在 return 里，别让调用方静默降级。 */
  function place(id, at, yawDeg) {
    const r = byId(id);
    if (!r) return null;
    const yaw = Number.isFinite(yawDeg) ? yawDeg : (Number(r.pr.yaw) || 0);
    r.pr.at = [at.x, at.y, at.z];
    r.pr.yaw = yaw;
    r.mat.uniforms.uOrigin.value.copy(at);
    if (r.instance) {
      r.instance.baseOrigin.copy(at);
      r.instance.origin.copy(at);
    }
    const { r: right, f } = basisFromYaw(yaw, UP);
    r.mat.uniforms.uBasis.value.set(
      right.x, -f.x, UP.x,
      right.y, -f.y, UP.y,
      right.z, -f.z, UP.z);
    if (r.instance) r.instance.fwd.copy(f);    // 走路 NPC 的位移方向；站着的人用不到，但保持一致
    return r;
  }

  /**
   * 「坐在某把椅子上」的那具：at 由**椅子**推出来（和 layout._applySeatRef 同一个公式）。
   * 为什么这里还要再算一遍：拖朝向滑条时如果只转不挪，人是绕着脚底转的 —— 屁股会甩出凳子
   * （实测：转 180° 屁股离凳心 0.70 m，画面上就是"坐在空气里"）。
   * 按椅子重算以后，无论转多少度、凳子被挪到哪，屁股始终在凳面上。
   * 找不到那把椅子（改错 id / 还没建出来）→ 返回 null，调用方退回原来的基准点。
   */
  function seatAnchor(pr, yawDeg) {
    const s = pr && pr.seat;
    if (!s || !s.id) return null;
    const c = layout && layout.getRec ? layout.getRec(s.id) : null;
    const cat = c && c.pr && c.pr.at;
    if (!Array.isArray(cat)) return null;
    const back = Number.isFinite(s.back) ? s.back : 0.28;
    const side = Number.isFinite(s.side) ? s.side : 0;
    const { r, f } = basisFromYaw(Number.isFinite(yawDeg) ? yawDeg : (Number(pr.yaw) || 0), UP);
    return new THREE.Vector3(
      cat[0] + f.x * back + r.x * side,
      cat[1] + f.y * back + r.y * side,
      cat[2] + f.z * back + r.z * side);
  }

  /**
   * @param {{u?:number, v?:number, z?:number, yaw?:number, id?:string, sel?:string}} o
   *   u/v 沿场景自己的两条轴（米，见 main.js 的 _shiftDirW/_shiftFwdW），
   *   z 沿**世界上方向**（米，正 = 抬高；用来把脚踩到地面上），yaw 是**绝对**朝向角
   */
  function apply(o = {}) {
    const id = o.id || (o.sel) || null;
    if (!id || !select(id)) return null;
    const b = base.get(id);
    const r0 = byId(id);
    const yaw = Number.isFinite(o.yaw) ? o.yaw : b.yaw;
    const A = (axes && axes()) || null;
    // 有 seat 的：基准点跟着**当前朝向**从椅子重算（转多少度屁股都在凳面上）
    const at = (r0 && seatAnchor(r0.pr, yaw)) || b.at.clone();
    if (A) {
      if (o.u) at.addScaledVector(A.u, o.u);
      if (o.v) at.addScaledVector(A.v, o.v);
    }
    if (o.z) at.addScaledVector(UP, o.z);
    const r = place(id, at, yaw);
    return r;
  }

  /** 读回当前状态（面板状态行 / 导出用） */
  function info(id) {
    const r = byId(id);
    if (!r) return null;
    const at = new THREE.Vector3().fromArray(r.pr.at || [0, 0, 0]);
    return {
      id: r.pr.id,
      at: [ +at.x.toFixed(4), +at.y.toFixed(4), +at.z.toFixed(4) ],
      yaw: +((Number(r.pr.yaw) || 0)).toFixed(1),
      h: +(at.dot(UP) + GROUND_C).toFixed(4),   // 脚底离地高度（应为 0 附近）
      motion: (r.pr.motion && r.pr.motion.name) || '(none)',
    };
  }

  /** 基准位置可以重置（把滑条归零不会动它，这一点和 place-tune 一致） */
  function rebase(id) {
    base.delete(id);
    return select(id);
  }

  /** 把镜头对准这具 NPC 的胸口（面板上的 [对准] 按钮）。
   *  相机 yaw/pitch 的约定见 View.basis：fwd = (sin y·cos p, −sin p, cos y·cos p)。
   *  look 允许传对象或 getter —— main.js 里 LookController 是在装配完成后才创建的，
   *  直接传对象会拿到 undefined（TDZ），传 `() => look` 才安全。 */
  function aim(id) {
    const r = byId(id);
    const L = (typeof look === 'function') ? look() : look;
    if (!r || !L || !L.set || !view || !view.eye) return false;
    const at = new THREE.Vector3().fromArray(r.pr.at || [0, 0, 0]).addScaledVector(UP, 1.15);
    const d = at.sub(view.eye);
    const len = d.length() || 1;
    const yaw = Math.atan2(d.x, d.z);
    const pitch = -Math.asin(Math.max(-1, Math.min(1, d.y / len)));
    L.set(yaw, pitch);
    return true;
  }

  return { list, select, apply, place, info, rebase, aim, byId,
    /** 场景的两条地面轴（u = 沿店面前排、v = 进深）。给别处复用同一套坐标，
     *  免得"调参台的 u/v"和"这个文件的 u/v"各算一套。 */
    axes: () => (axes && axes()) || null };
}
