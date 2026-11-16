// 背街车辆（A 方案）：沿背街车道行驶 + 接触暗部 + 车流声起止
import * as THREE from 'three';

export class Vehicle {
  constructor(rec, { from, to, dur = 6.0, forceNow = false }) {
    this.rec = rec;
    this.pts = rec.pts;
    // 路径坐标只由 main 定义（绝对世界坐标），不叠加 props.at
    this.from = from.clone();
    this.to = to.clone();
    this.dur = dur;
    this.next = forceNow ? 0 : performance.now() + 4000 + Math.random() * 6000;
    this.t0 = null;
    this.pts.visible = false;
    this._rnd = () => 15000 + Math.random() * 10000;

    // 接触暗部（车底影）：暗色椭圆点云，跟随车身
    const N = 220;
    const pos = new Float32Array(N * 3);
    const pack = new Uint8Array(N * 4);
    const sb = 237;   // spacing≈0.08m
    let s = 1234567;
    const rnd = () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    for (let i = 0; i < N; i++) {
      const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd());
      pos[i * 3] = r * 1.9 * Math.cos(a);
      pos[i * 3 + 1] = r * 0.95 * Math.sin(a);
      pos[i * 3 + 2] = 0;
      pack[i * 4] = 6; pack[i * 4 + 1] = 6; pack[i * 4 + 2] = 7; pack[i * 4 + 3] = sb;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aPacked', new THREE.BufferAttribute(pack, 4, true));
    const mat = rec.pts.material.clone();
    mat.uniforms.uDrift.value = 0;
    mat.uniforms.uOrigin.value.copy(from);
    this.shadow = new THREE.Points(g, mat);
    this.shadow.frustumCulled = false;
    this.shadow.visible = false;

    // 车灯地面倒影：沿行驶方向拉长的竖向光带（前灯暖白 + 尾灯弱红）
    const RN = 160;
    const rp = new Float32Array(RN * 3);
    const rpack = new Uint8Array(RN * 4);
    let r2 = 987654321;
    const rnd2 = () => (r2 = (r2 * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    for (let i = 0; i < RN; i++) {
      const front = i < RN * 0.72;
      const t = rnd2();
      const x0 = front ? 1.6 : -1.6;
      const dir = front ? 1 : -1;            // 本地 +x 是车头，世界 -x = 行驶方向
      const len = front ? (1.2 + t * 0.8) : (0.8 + t * 0.6);   // 前灯 1.2–2.0m，尾灯 0.8–1.4m
      rp[i * 3] = x0 + dir * len;
      // 离车灯越远越宽（透视扩散）
      rp[i * 3 + 1] = (rnd2() - 0.5) * (0.18 + 0.55 * t);
      rp[i * 3 + 2] = 0;
      const fade = 1.0 - 0.72 * t;            // 远端更暗
      if (front) {
        rpack[i * 4] = Math.min(255, Math.round(230 * fade));
        rpack[i * 4 + 1] = Math.min(255, Math.round(190 * fade));
        rpack[i * 4 + 2] = Math.min(255, Math.round(135 * fade));
      } else {
        rpack[i * 4] = Math.min(255, Math.round(130 * fade));
        rpack[i * 4 + 1] = Math.min(255, Math.round(16 * fade));
        rpack[i * 4 + 2] = Math.min(255, Math.round(12 * fade));
      }
      rpack[i * 4 + 3] = 200;                // size ≈0.02m 点
    }
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.BufferAttribute(rp, 3));
    rg.setAttribute('aPacked', new THREE.BufferAttribute(rpack, 4, true));
    const rmat = rec.pts.material.clone();
    rmat.uniforms.uDrift.value = 0;
    rmat.uniforms.uOrigin.value.copy(from);
    rmat.uniforms.uDotRatio.value = 1.0;
    rmat.transparent = true;
    rmat.depthWrite = false;
    rmat.depthTest = false;
    rmat.renderOrder = 5;
    rmat.blending = THREE.AdditiveBlending;
    this.reflection = new THREE.Points(rg, rmat);
    this.reflection.frustumCulled = false;
    this.reflection.visible = false;
  }

  _audio(action) {
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({ v: 1, type: 'audio', act: 'act2', payload: { bus: 'street', id: 'car_pass', action, gain: 0.5, pan: this._pan ?? -0.8 } }, '*');
      }
    } catch (e) { /* 静音降级 */ }
  }

  _kick(t) {
    this.t0 = t;
    this.pts.material.uniforms.uOrigin.value.copy(this.from);
    this.pts.visible = true;
    this.shadow.visible = true;
    this.shadow.material.uniforms.uOrigin.value.copy(this.from);
    this.reflection.visible = true;
    this.reflection.material.uniforms.uOrigin.value.copy(this.from);
    this._audio('play');
  }

  update(now) {
    if (this.t0 === null) {
      if (now >= this.next) this._kick(now);
      return;
    }
    const k = Math.min(Math.max((now - this.t0) / 1000 / this.dur, 0), 1);
    const e = Math.pow(k, 1.8);
    const u = this.pts.material.uniforms.uOrigin.value;
    u.copy(this.from).lerp(this.to, e);
    u.y += Math.sin(Math.PI * e) * 0.01;
    this.shadow.material.uniforms.uOrigin.value.copy(u);
    this.reflection.material.uniforms.uOrigin.value.copy(u);
    // 声像平移：把当前车心投影到路径 from→to，t∈[0,1] 映射 pan −0.8 → +0.8（右为正）。
    // 不要写死 12/14：路径由 main.js 给，这里只做投影，换路线不用改这行。
    const dx = this.to.x - this.from.x, dz = this.to.z - this.from.z;
    const l2 = dx * dx + dz * dz || 1;
    const nx = Math.min(1, Math.max(0, ((u.x - this.from.x) * dx + (u.z - this.from.z) * dz) / l2));
    this._pan = -0.8 + 1.6 * nx;
    window.__carPan = this._pan;   // 调试/采样
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({ v: 1, type: 'audio', act: 'act2', payload: { action: 'pan', id: 'car_pass', pan: this._pan, fade: 60 } }, '*');
      }
    } catch (e) { /* 静音降级 */ }
    if (k >= 1) {
      this.pts.visible = false;
      this.shadow.visible = false;
      this.reflection.visible = false;
      this.t0 = null;
      this.next = now + this._rnd();
      this._audio('stop');
    }
  }
}
