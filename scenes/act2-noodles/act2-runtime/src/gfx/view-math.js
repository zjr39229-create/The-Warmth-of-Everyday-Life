// 视线数学：**一个依赖都没有**（不 import three），所以浏览器和 node 能共用同一份。
//
// 为什么单拆这个文件（2026-11-22）：
//   View.basis() 和 View.bearingTo() 是两个方向的换算，原来各写各的、而且**参考系不一样**：
//     · basis()  的 fwd = (sin y·cos p, −sin p, cos y·cos p) —— 俯仰是绕**世界 Y** 转的；
//     · bearingTo() 却用 `d·UP` 量仰角 —— 本场景的点云是斜的（UP 与世界 −Y 差 7.19°）。
//   于是 `basis(bearingTo(p))` 并不指向 p：对准面碗时实测偏 5.09°，最坏 7.19°。
//   玩家感觉不到（鼠标 → look → basis 是同一套闭环，准心判定也用 basis），
//   但凡是"**反推**朝向"的地方都偏了：视角限制的圆心、director 的 aim/dolly 步、
//   ?phoneClose、调参台的[圆心=当前朝向]。
//   修法：bearing 做成 basis 的**严格逆运算**（下面两行就是互逆关系），
//   并让 gfx/stage.js 的 View 和 test/_story-harness.mjs 的 View 都用这一份 ——
//   以前是两份手抄的拷贝，"改了其中一个记得同步另一个"（那边注释里就写着这句）。
//
// 互逆关系（test/view-math.test.mjs 逐点验证，容差 1e-9）：
//   bearingFrom(p − eye) = {yaw, pitch}  ⇒  viewBasis(yaw, pitch, up).fwd ≡ normalize(p − eye)
//
// 注意 basis() 里 right/up 仍然用**场景的 UP** 摆正：点云整体是斜的，
// 机位必须跟着斜，否则地平线/桌面在画面里是歪的。这一条没改（画面一个像素都没动）。

/** 归一化（不改入参） */
function norm(v) {
  const l = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / l, y: v.y / l, z: v.z / l };
}

/** 叉积（右手系；不分配临时对象，返回值都是新的） */
function cross(a, b) {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

/**
 * yaw/pitch/UP → 相机的三根轴。
 * @param {number} yaw   绕世界 Y 的偏航（弧度）
 * @param {number} pitch 俯仰（弧度，**正 = 抬头**）
 * @param {{x:number,y:number,z:number}} up 场景的竖直方向（本场景不是世界 Y，见文件头）
 * @returns {{fwd:{x,y,z}, right:{x,y,z}, up:{x,y,z}}} 三个单位向量
 */
export function viewBasis(yaw, pitch, up) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const fwd = norm({ x: sy * cp, y: -sp, z: cy * cp });
  const right = norm(cross(fwd, up));
  const camUp = norm(cross(right, fwd));
  return { fwd, right, up: camUp };
}

/**
 * 方向向量（**不必归一化**）→ yaw/pitch，viewBasis() 的严格逆运算。
 *
 * d 的分量就是"眼 → 目标"在世界里的差，所以调用方直接传 `target − eye` 即可。
 * 退化情况（d ≈ 0：目标贴在眼睛上、或坐标还没加载好）返回 fallback，
 * 别让它算出 yaw=0/pitch=0 把镜头甩到世界原点去（这一条以前坑过：圆心跑到 0° 附近）。
 *
 * @param {{x:number,y:number,z:number}} d 眼 → 目标的方向
 * @param {number} [fallbackYaw] 退化时返回的偏航（一般传当前的 yaw）
 * @param {number} [fallbackPitch] 退化时返回的俯仰（一般传当前的 pitch）
 */
export function bearingFrom(d, fallbackYaw = 0, fallbackPitch = 0) {
  const horiz = Math.hypot(d.x, d.z);
  const len = Math.hypot(horiz, d.y);
  if (!(len > 1e-9)) return { yaw: fallbackYaw, pitch: fallbackPitch };
  // pitch = asin(−d̂.y)：basis 里 fwd.y = −sin p，所以两者互为逆运算。
  // 正上方（horiz ≈ 0）也成立：atan2(±1, 0) = ±90°，正好是"抬头看天"。
  return { yaw: Math.atan2(d.x, d.z), pitch: Math.atan2(-d.y, horiz) };
}

/**
 * 两个方向之间的夹角（度）。d 不必归一化。
 * 这是"准心判定"的唯一口径：夹角 ≤ 交互项的 angle 就点亮。
 */
export function angleBetweenDeg(a, b) {
  const na = norm(a), nb = norm(b);
  const c = na.x * nb.x + na.y * nb.y + na.z * nb.z;
  return Math.acos(Math.max(-1, Math.min(1, c))) * 180 / Math.PI;
}
