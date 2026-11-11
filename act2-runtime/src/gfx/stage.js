// 相机模型 + 渲染舞台。
// View 只负责"眼睛在哪、看哪、多大视角"，与 three 的相机无关（投影是我们自己算的）。
import * as THREE from 'three';

export class View {
  constructor(up, eye0, yaw0) {
    this.up = up.clone().normalize();
    this.eyeBase = eye0.clone();
    this.yaw = yaw0;
    this.pitch = 0;
    this.fov = 50;
    this.eye = eye0.clone();
  }

  setPose(eye, yaw, pitch, fov) {
    this.eye.copy(eye); this.yaw = yaw; this.pitch = pitch;
    if (fov !== undefined) this.fov = fov;
  }

  basis() {
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const fwd = new THREE.Vector3(sy * cp, -sp, cy * cp).normalize();
    const right = new THREE.Vector3().crossVectors(fwd, this.up).normalize();
    const up = new THREE.Vector3().crossVectors(right, fwd).normalize();
    return { fwd, right, up };
  }

  bearingTo(p) {
    const d = p.clone().sub(this.eye);
    const upc = d.dot(this.up);
    const horiz = Math.sqrt(Math.max(1e-6, d.lengthSq() - upc * upc));
    return { yaw: Math.atan2(d.x, d.z), pitch: -Math.atan2(-upc, horiz) };
  }

  // 供 director 的 aim 用：k=0 不动，k=1 到位
  easeTo(yaw, pitch, k) {
    let dy = yaw - this.yaw;
    while (dy > Math.PI) dy -= 2 * Math.PI;
    while (dy < -Math.PI) dy += 2 * Math.PI;
    this.yaw += dy * k;
    this.pitch += (pitch - this.pitch) * k;
  }

  angleTo(p) {
    const b = this.bearingTo(p);
    const { fwd } = this.basis();
    const d = p.clone().sub(this.eye).normalize();
    return Math.acos(Math.max(-1, Math.min(1, d.dot(fwd)))) * 180 / Math.PI;
  }
}

export class Stage {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({
      canvas, antialias: false, alpha: false, depth: true,
      powerPreference: 'high-performance', preserveDrawingBuffer: false,
    });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    this.renderer.setClearColor(0x050505, 1);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);  // 只为了让 three 能渲染
    this.points = [];    // 需要每帧刷 uniform 的点云
  }

  add(pts, role = 'prop') {
    pts.frustumCulled = false;
    if (!pts.userData.role) pts.userData.role = role;
    this.scene.add(pts);
    this.points.push(pts);
    return pts;
  }

  resize(renderScale = 1) {
    const w = innerWidth, h = innerHeight;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5) * renderScale);
    this.renderer.setSize(w, h, false);
    this.canvas.style.width = w + 'px';
    this.canvas.style.height = h + 'px';
  }

  // 每帧调用：把 view + 通道值写进所有材质
  frame(view, channels, time) {
    const w = this.canvas.width, h = this.canvas.height;
    const dpr = this.renderer.getPixelRatio();
    const focal = h * 0.5 / Math.tan(view.fov * Math.PI / 360);
    const { fwd, right, up } = view.basis();
    for (const pts of this.points) {
      const u = pts.material.uniforms;
      if (!u || !u.uEye) continue;
      u.uEye.value.copy(view.eye);
      u.uRight.value.copy(right); u.uUp.value.copy(up); u.uFwd.value.copy(fwd);
      u.uFocal.value = focal; u.uW.value = w; u.uH.value = h; u.uDpr.value = dpr;
      u.uTime.value = time;
      if (u.uFog) {
        u.uFog.value = channels.fog;
        u.uExposure.value = channels.exposure;
        u.uFar.value = channels.far;
        // 每物件一个点径上限；"不大于/不小于间距"的守卫在着色器里（materials.js）
        u.uDotPx.value = pts.userData.dotPx ?? 9;
        u.uDrift.value = channels.drift ?? 1;
        u.uFade.value = pts.userData.fade ?? 1;
      }
      if (u.uSteam) u.uSteam.value = channels.steam ?? 0;
    }
    this.renderer.render(this.scene, this.camera);
  }
}
