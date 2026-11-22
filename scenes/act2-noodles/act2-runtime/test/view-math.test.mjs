// 视线数学 · 纯逻辑测试（不开浏览器、不需要 three）
//
// 这里锁的是"改之前一直是错的、但画面上看不出来"的一件事：
//   **bearingTo 必须是 basis 的严格逆运算。**
//   旧版 bearingTo 用 `d·UP` 量仰角，而 basis 的 fwd 是绕世界 Y 转出来的 ——
//   本场景的点云整体是斜的（UP 与世界 −Y 差 7.19°），于是
//   `basis(bearingTo(p))` 并不指向 p：对准桌面偏 3.9°、朝向正对倾斜方向时偏满 7.2°。
//
//   为什么画面没歪：鼠标 → look → view.pitch → basis 是一条闭环，玩家瞄准和准心判定都是自洽的。
//   偏的是**反推朝向**的那几处：视角限制的圆心（story._centerFor）、director 的 aim/dolly、
//   ?phoneClose、调参台的[圆心=当前朝向]。这些地方"看着物件"其实差了半个头的位置。
//
// 跑法： node test/view-math.test.mjs
import { viewBasis, bearingFrom, angleBetweenDeg } from '../src/gfx/view-math.js';
import { View as HarnessView, Vec3 } from './_story-harness.mjs';

let pass = 0, fail = 0;
const ok = (cond, msg) => {
  if (cond) { pass++; return; }
  fail++;
  console.error('  ✗ ' + msg);
};
const near = (a, b, eps) => Math.abs(a - b) <= eps;
const DEG = Math.PI / 180;

// 本场景的竖直方向：点云是斜的（UP = 世界 −Y 再转 7.19°）
const UPV = { x: 0.0063, y: -0.9921, z: -0.1250 };
const UL = Math.hypot(UPV.x, UPV.y, UPV.z);
const up = { x: UPV.x / UL, y: UPV.y / UL, z: UPV.z / UL };
const UP_TILT_DEG = Math.acos(Math.abs((UPV.y) / UL)) / DEG;

// 默认机位（?noIntro=1 实测）：眼在这里，低头看桌面
const EYE = { x: 3.003, y: 0.346, z: -0.841 };
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const nrm = (v) => { const l = Math.hypot(v.x, v.y, v.z) || 1; return { x: v.x / l, y: v.y / l, z: v.z / l }; };
const dirTo = (p) => ({ x: p.x - EYE.x, y: p.y - EYE.y, z: p.z - EYE.z });
// acos 在 0 附近只有 ~1e-8 rad 的精度，所以角度断言一律用 1e-4° 做门限
const angDeg = (a, b) => Math.acos(Math.max(-1, Math.min(1, dot(nrm(a), nrm(b))))) * 180 / Math.PI;

/** 方位 az、低于水平 dn 度的一个方向（Y 向下：正 pitch = 抬头 ⇒ fwd.y = −sin p） */
const lookDir = (azDeg, downDeg) => ({
  x: Math.sin(azDeg * DEG) * Math.cos(downDeg * DEG),
  y: Math.sin(downDeg * DEG),
  z: Math.cos(azDeg * DEG) * Math.cos(downDeg * DEG),
});
const TABLE_D = lookDir(50, 42);                       // ≈ 默认机位看桌面的方向
const TABLE_P = { x: EYE.x + TABLE_D.x, y: EYE.y + TABLE_D.y, z: EYE.z + TABLE_D.z };

console.log(`\n（本场景 UP 与世界 −Y 差 ${UP_TILT_DEG.toFixed(2)}°）`);

// ---------------------------------------------------------------- 1. 往返
console.log('\n[1] bearingTo 是 basis 的严格逆运算（任意方向）');
{
  let worst = 0, worstAt = null;
  for (let yi = 0; yi < 24; yi++) {
    for (let pi = -80; pi <= 80; pi += 8) {
      const yaw = (yi / 24) * 2 * Math.PI, pitch = pi * DEG;
      const d = { x: Math.sin(yaw) * Math.cos(pitch), y: -Math.sin(pitch), z: Math.cos(yaw) * Math.cos(pitch) };
      const b = bearingFrom(d);
      const e = angDeg(viewBasis(b.yaw, b.pitch, up).fwd, d);
      if (e > worst) { worst = e; worstAt = [yaw * 180 / Math.PI, pitch * 180 / Math.PI]; }
    }
  }
  ok(worst < 1e-4, `1152 个方向往返误差最大 ${worst.toExponential(1)}°（< 1e-4）`);
  if (worst >= 1e-4) console.error('    最差点 yaw/pitch =', worstAt);

  const bTable = bearingFrom(dirTo(TABLE_P));
  const e = angDeg(viewBasis(bTable.yaw, bTable.pitch, up).fwd, TABLE_D);
  ok(e < 1e-4, `对准桌面那个方向：往返误差 ${e.toExponential(1)}°`);
}

// ---------------------------------------------------------------- 2. 旧公式的偏差（回归防线）
console.log('\n[2] 旧公式（仰角用 d·UP）偏多少 —— 谁改回去谁红');
{
  const err = (d) => {
    const upc = dot(d, up);
    const horiz = Math.sqrt(Math.max(1e-6, dot(d, d) - upc * upc));
    const oldPitch = Math.atan2(upc, horiz);
    return angDeg(viewBasis(Math.atan2(d.x, d.z), oldPitch, up).fwd, d);
  };
  const tableErr = err(TABLE_D);
  ok(tableErr > 3 && tableErr < 5,
    `对准桌面（方位 50°）偏 ${tableErr.toFixed(2)}° —— 就是被修掉的那个 bug`);
  const worstDir = lookDir(0, 30);          // 方位正对倾斜方向时最差
  ok(err(worstDir) > 7 && err(worstDir) < 7.3,
    `方位 0° 时偏满 ${err(worstDir).toFixed(2)}°（= UP 的倾斜角 ${UP_TILT_DEG.toFixed(2)}°）`);
  const sideDir = lookDir(90, 30);          // 与倾斜方向垂直时几乎不偏（所以平时看不出来）
  ok(err(sideDir) < 1, `方位 90° 时只偏 ${err(sideDir).toFixed(2)}° —— 为什么这个 bug 一直没被发现`);
}

// ---------------------------------------------------------------- 3. 基
console.log('\n[3] viewBasis：单位 / 正交 / 手系 / 俯仰轴是世界 Y');
{
  for (const [yaw, pitch] of [[0, 0], [0.7, -0.83], [-2.4, 1.2], [3.13, 0.01]]) {
    const B = viewBasis(yaw, pitch, up);
    ok(near(Math.hypot(B.fwd.x, B.fwd.y, B.fwd.z), 1, 1e-12), `fwd 是单位向量（yaw=${yaw}）`);
    ok(near(dot(B.right, B.fwd), 0, 1e-12) && near(dot(B.up, B.fwd), 0, 1e-12)
      && near(dot(B.right, B.up), 0, 1e-12), `三轴两两正交（yaw=${yaw}）`);
    // 手系：针孔相机是 (right, up, −fwd) 右手系 —— 等价于 det(right, up, fwd) = −1。
    //   （相机页踩过的镜像坑就是这里拿了 +1 的那一列；stage.js 的投影按这套走，别翻。）
    const cr = {
      x: B.right.y * B.up.z - B.right.z * B.up.y,
      y: B.right.z * B.up.x - B.right.x * B.up.z,
      z: B.right.x * B.up.y - B.right.y * B.up.x,
    };
    ok(near(dot(cr, B.fwd), -1, 1e-9), `(right, up, −fwd) 是右手系（det = −1，yaw=${yaw}）`);
  }
  // 俯仰轴是**世界 Y**（这一条没改：取景/四态机位全按这个口径调过，改它的画面会变）。
  // 机位的 roll 才用 UP 摆正（点云是斜的，不摆地平线就歪）。
  const B0 = viewBasis(0.9, 0, up);
  ok(Math.abs(dot(B0.fwd, { x: 0, y: 1, z: 0 })) < 1e-12, 'pitch=0 时 fwd ⟂ 世界 Y（俯仰从世界水平面量）');
  ok(Math.abs(dot(B0.fwd, up)) > 0.05,
    '同一条 fwd 与场景 UP 不垂直 —— 这就是旧版 bearingTo 用 d·UP 量仰角会偏的根源');
  // 相机的 up 轴 = 场景 UP 在 ⟂fwd 平面上的投影（所以它一定 ⟂ fwd，也和 UP 差一点点）
  const camUpDotUp = dot(B0.up, up) / Math.hypot(B0.up.x, B0.up.y, B0.up.z);
  ok(camUpDotUp > 0.99, `相机 up 与场景 UP 同向（cos = ${camUpDotUp.toFixed(4)}，差 ${(Math.acos(Math.min(1, camUpDotUp)) / DEG).toFixed(2)}° = |fwd·UP| 那点投影损失）`);
}

// ---------------------------------------------------------------- 4. 退化与边界
console.log('\n[4] bearingFrom：退化输入 / 正上正下 / 与距离无关');
{
  const f = bearingFrom({ x: 0, y: 0, z: 0 }, 1.234, -0.567);
  ok(near(f.yaw, 1.234, 0) && near(f.pitch, -0.567, 0), '目标贴在眼睛上 → 原样返回 fallback（不甩到 0°）');
  ok(near(bearingFrom({ x: 0, y: -2, z: 0 }).pitch, Math.PI / 2, 1e-12), '正上方 → pitch = +90°');
  ok(near(bearingFrom({ x: 0, y: 2, z: 0 }).pitch, -Math.PI / 2, 1e-12), '正下方 → pitch = −90°');
  const a1 = bearingFrom({ x: 0.3, y: -0.4, z: 0.5 });
  const a2 = bearingFrom({ x: 3, y: -4, z: 5 });
  ok(near(a1.yaw, a2.yaw, 1e-12) && near(a1.pitch, a2.pitch, 1e-12), '只和方向有关，与距离无关（传 target−eye 就行）');
}

// ---------------------------------------------------------------- 5. 夹角
console.log('\n[5] angleBetweenDeg（准心判定的唯一口径）');
{
  ok(near(angleBetweenDeg({ x: 0, y: 0, z: -1 }, { x: 0, y: 0, z: -2 }), 0, 1e-6), '同向 = 0°');
  ok(near(angleBetweenDeg({ x: 0, y: 0, z: -1 }, { x: 1, y: 0, z: 0 }), 90, 1e-9), '垂直 = 90°');
  ok(near(angleBetweenDeg({ x: 0, y: 0, z: -1 }, { x: 0, y: 0, z: 1 }), 180, 1e-9), '反向 = 180°（夹不出 NaN）');
  ok(near(angleBetweenDeg({ x: 0, y: 1, z: 0 }, { x: 0, y: -1, z: 0 }), 180, 1e-9), '反向（y 轴）= 180°');
}

// ---------------------------------------------------------------- 6. 无头剧情台的 View 走的是同一份
console.log('\n[6] test/_story-harness.mjs 的 View（一键验收用的那个）');
{
  const v = new HarnessView(new Vec3(up.x, up.y, up.z), new Vec3(EYE.x, EYE.y, EYE.z));
  const table = new Vec3(TABLE_P.x, TABLE_P.y, TABLE_P.z);
  v.lookAt(table);
  ok(v.angleTo(table) < 1e-4, `lookAt(桌面) 之后 angleTo = ${v.angleTo(table).toExponential(1)}°（旧版这里是 3.9°）`);
  ok(v.angleTo(table) <= 8, '对准时必然在 8° 判定圈的正中心（不可能卡在边界上）');
  // basis 与 gfx/stage.js 同一条公式：fwd = (sin y·cos p, −sin p, cos y·cos p)
  const B = v.basis();
  ok(near(B.fwd.x, Math.sin(v.yaw) * Math.cos(v.pitch), 1e-12)
    && near(B.fwd.y, -Math.sin(v.pitch), 1e-12)
    && near(B.fwd.z, Math.cos(v.yaw) * Math.cos(v.pitch), 1e-12), 'fwd 公式与 gfx/stage.js 一致');
  // 左右转 10°：夹角 ≈ 10°·cos(俯仰) —— 判定圈是**三维的锥**，镜头越低头，同样的左右转角
  // 在锥面上跨过的角度越小（这就是为什么"低头看桌子"时容错显得更窄）。
  const expect = 10 * Math.cos(42 * DEG);
  v.yaw += 10 * DEG;
  ok(Math.abs(v.angleTo(table) - expect) < 0.2,
    `转开 10° → 夹角 ${v.angleTo(table).toFixed(2)}°（预期 10·cos42° = ${expect.toFixed(2)}°）`);
}

console.log(`\n${fail === 0 ? '✅' : '❌'} view-math：${pass} 通过 / ${fail} 失败`);
process.exit(fail === 0 ? 0 : 1);
