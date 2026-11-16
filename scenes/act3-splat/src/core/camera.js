// 相机：yaw/pitch（度）→ 正交基。**right = cross(fwd, UP)**（右手基，修正镜像）。
// fwd = (sin(yaw)cos(pitch), sin(pitch), cos(yaw)cos(pitch))，与 meta.json 的 yaw/pitch 约定一致。
const DEG = Math.PI / 180;
const UP = [0, 1, 0];

const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const norm = (v) => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};

export function forwardFromYawPitch(yawDeg, pitchDeg) {
  const y = yawDeg * DEG, p = pitchDeg * DEG;
  return norm([Math.sin(y) * Math.cos(p), Math.sin(p), Math.cos(y) * Math.cos(p)]);
}

/** yaw 的水平朝向（不含俯仰），用于"沿朝向走" */
export function horizontalFwd(yawDeg) {
  const y = yawDeg * DEG;
  return norm([Math.sin(y), 0, Math.cos(y)]);
}

export class Camera {
  constructor() {
    this.pos = [0, 0, 0];
    this.yaw = 0; // 度
    this.pitch = 0; // 度
    this.fov = 45; // 垂直 fov（度）
    this.up = UP;
  }

  set({ pos, yaw, pitch, fov }) {
    if (pos) this.pos = pos.slice();
    if (yaw !== undefined) this.yaw = yaw;
    if (pitch !== undefined) this.pitch = pitch;
    if (fov !== undefined) this.fov = fov;
    return this;
  }

  basis() {
    const fwd = forwardFromYawPitch(this.yaw, this.pitch);
    const right = norm(cross(fwd, UP)); // 右手基（镜像修正点）
    const up = norm(cross(right, fwd));
    return { right, up, fwd };
  }

  /** 焦距（像素），H 为渲染高度（物理像素） */
  focal(H) {
    return (H * 0.5) / Math.tan((this.fov * DEG) / 2);
  }

  /**
   * 世界点 → 屏幕像素（CSS px，左上原点）。
   * @returns {{x:number,y:number,z:number,behind:boolean}}
   */
  project(p, W, H) {
    const { right, up, fwd } = this.basis();
    const q = [p[0] - this.pos[0], p[1] - this.pos[1], p[2] - this.pos[2]];
    const z = q[0] * fwd[0] + q[1] * fwd[1] + q[2] * fwd[2];
    const f = this.focal(H);
    const x = (q[0] * right[0] + q[1] * right[1] + q[2] * right[2]) * f / z;
    const y = (q[0] * up[0] + q[1] * up[1] + q[2] * up[2]) * f / z;
    return { x: W * 0.5 + x, y: H * 0.5 - y, z, behind: z <= 0.02 };
  }

  /** 投影到"以 720p 为基准"的屏幕空间（DOM 层用 CSS px，所以 W/H 传 CSS 尺寸） */
  projectCSS(p, W, H) {
    return this.project(p, W, H);
  }

  /**
   * 开场"蹲着捡手机 → 站起来"的眼高过渡（0.6s，ease-out）。
   * - 起点 0.35m（蹲姿），终点 targetH（CAM.eyeH，默认 1.328）；
   * - 前 0.35 段叠加 ≤2cm 的轻微下沉再抬升（拾起动作的重量感，不做弹簧）；
   * - targetH ≤ 0.01（?eyeh=0）时完全跳过，保持旧机位。
   */
  eyeTransition(baseY, targetH, t) {
    if (!(targetH > 0.01)) { this.pos[1] = baseY + targetH; return; }
    const T = 0.6, from = 0.35;
    const k = Math.min(1, Math.max(0, t / T));
    const e = 1 - Math.pow(1 - k, 3);              // ease-out：起步快、落定慢
    let h = from + (targetH - from) * e;
    if (k < 0.35) h -= Math.sin((k / 0.35) * Math.PI) * 0.015; // 先下沉≈1.5cm
    this.pos[1] = baseY + h;
  }
}

export { cross, norm, UP, DEG };
