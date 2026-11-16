// 静态接触阴影：把碗的投影一次性烘进桌面的点颜色里。
// 固定机位、固定光、物体不动 → 阴影是常量，烘一次比每帧算便宜得多。
import * as THREE from 'three';

/** 射线 p + t·L 与圆柱（底心 center、轴 axis、半径 r、高 h）是否相交，返回最小 t 或 -1 */
function hitCylinder(p, L, Lp, lp2, center, a, r, h) {
  const q = p.clone().sub(center);
  const along = q.dot(a);
  const perp = q.clone().addScaledVector(a, -along);
  const b = perp.dot(Lp);
  const c = perp.lengthSq() - r * r;
  const disc = b * b - lp2 * c;
  if (disc <= 0) return -1;
  const t = (-b - Math.sqrt(disc)) / lp2;
  if (t <= 0) return -1;
  const hitAlong = along + t * L.dot(a);
  if (hitAlong < 0 || hitAlong > h) return -1;
  return t;
}

/**
 * @param pts    桌面点云（世界坐标）
 * @param opts   { center, axis, radius, height, lightDir, strength }
 * @returns 被压暗的点数
 */
export function bakeCylinderShadow(pts, opts) {
  const {
    center, axis, radius, height, lightDir,
    strength = 0.55,     // 硬影强度
    penumbra = 0.12,     // 外扩比例，做一圈半影
  } = opts;

  const g = pts.geometry;
  const pack = g.getAttribute('aPacked');
  const pos = g.getAttribute('position');
  const n = pos.count;
  const a = axis.clone().normalize();
  const L = lightDir.clone().normalize();
  const Lp = L.clone().addScaledVector(a, -L.dot(a));
  const lp2 = Lp.lengthSq();
  if (lp2 < 1e-9) return 0;

  let hits = 0;
  const p = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    p.fromBufferAttribute(pos, i);
    let k = 0;
    if (hitCylinder(p, L, Lp, lp2, center, a, radius, height) > 0) k = strength;
    else if (penumbra > 0 && hitCylinder(p, L, Lp, lp2, center, a, radius * (1 + penumbra), height) > 0) k = strength * 0.45;
    if (k <= 0) continue;
    const r0 = pack.getX(i), g0 = pack.getY(i), b0 = pack.getZ(i);
    pack.setXYZ(i, r0 * (1 - k), g0 * (1 - k), b0 * (1 - k));
    hits++;
  }
  pack.needsUpdate = true;
  return hits;
}
