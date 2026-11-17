// 第二幕入场（设计 §5.1）：黑场 → 手机边缘反光 → 模糊+色散里地面点云浮现 → 交还操作。
// 全部走真实管线（PostFX 的 uEntryBlack/uEntryBlur/uEntryChrom + 3D 反光覆盖层），
// 不用 CSS 蒙版。时长 5.6s，可由 ?noIntro=1 跳过（freeze 截图自动跳过）。
//
// ⚠ 入场钟按「帧间隔累加」，不读墙钟（2026-11-17 修，用户报「看不到黑场过渡」）：
//   t0 是在第一帧的 update() 里刻下的，而这一帧真正的重活（shader 编译 / 21MB 点云上传）
//   发生在它之后的 stage.frame()。以前用 t = (now - t0)：首帧花多久，入场就被吃掉多久，
//   黑场平台（0~0.8s）整段没上过屏 —— 实测卡 1.2s 时 black 从 0.740 直接跳到 0.732(t=1.27s)，
//   卡 6s 时整个 5.6s 入场只剩 1 帧。现在每帧只推进 min(MAX_STEP, 实际帧间隔)，
//   卡顿只会让入场"停一下"，不会跳段。
import * as THREE from 'three';

const DUR = 5.6;
// 单帧最多推进多少秒：GC / 切后台回来 / 掉帧时，入场不会一次跳掉一大段
const MAX_STEP = 0.05;

const EDGE_VERT = /* glsl */`
precision highp float;
in vec3 position;
uniform vec3 uEye, uRight, uUp, uFwd;
uniform float uFocal, uW, uH, uDpr, uIntensity;
out float vA;
void main(){
  // position.xy = 相机平面里的偏移（米），放在贴脸 0.16 m 处
  vec3 p = uEye + uRight * position.x + uUp * position.y + uFwd * 0.16;
  vec3 q = p - uEye; float z = dot(q, uFwd);
  gl_Position = vec4(uFocal * dot(q,uRight) / z / (uW*0.5),
                     uFocal * dot(q,uUp) / z / (uH*0.5), 0.0, 1.0);
  gl_PointSize = clamp(4.0 * uDpr, 1.5, 8.0);
  vA = uIntensity * position.z;   // position.z 里存了沿边缘的亮度权重
}`;

const EDGE_FRAG = /* glsl */`
precision highp float;
in float vA; out vec4 o;
void main(){
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.05, d) * vA;
  o = vec4(vec3(1.0, 0.94, 0.86) * a * 1.8, a * 1.8);
}`;

export class EntryIntro {
  constructor({ up }) {
    this.up = up.clone();
    this.t0 = null;
    this.active = false;   // 由外壳 activate / 独立模式启动，不在 onload 就播
    this.started = false;
    this.done = false;
    this.time = 0;         // 入场钟（按帧累加，不是墙钟）
    this.last = null;      // 上一帧的 now，用来算帧间隔
    // 手机边缘反光：一条略带弧度的细线 + 沿线的亮度权重
    const N = 90;
    const pos = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      const u = i / (N - 1);              // 0..1 沿边缘
      const y = -0.095 + 0.19 * u;
      const x = -0.062 + 0.0045 * Math.cos(u * 7.0);
      const w = Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, (u - 0.12) / 0.76))), 1.6);
      pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = 0.25 + 0.75 * w;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.mat = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: EDGE_VERT, fragmentShader: EDGE_FRAG,
      uniforms: {
        uEye: { value: new THREE.Vector3() }, uRight: { value: new THREE.Vector3() },
        uUp: { value: new THREE.Vector3() }, uFwd: { value: new THREE.Vector3() },
        uFocal: { value: 1000 }, uW: { value: 1 }, uH: { value: 1 }, uDpr: { value: 1 },
        uIntensity: { value: 0 },
      },
      transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.pts = new THREE.Points(g, this.mat);
    this.pts.frustumCulled = false;
    this.scene = new THREE.Scene();
    this.scene.add(this.pts);
    this.cam = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
    this.fx = { black: 1, blur: 0, chrom: 0 };
    this._intensity = 0;
  }

  /** 复位到「还没开始」：重进第二幕时能让入场完整重播一遍 */
  reset() {
    this.started = false;
    this.active = false;
    this.done = false;
    this.time = 0;
    this.last = null;
    this.t0 = null;
    this._intensity = 0;
    this.fx = { black: 1, blur: 0, chrom: 0 };
  }

  /**
   * 由外壳 activate（或独立模式启动）调用。
   * · 正在播的时候重复调用无副作用（外壳的两个 message 监听会各调一次）；
   * · 播完之后再调 = 重播（第二次进第二幕也会重新黑场，不再"只播一次"）。
   */
  start() {
    if (this.active) return false;
    this.reset();
    this.started = true;
    this.active = true;
    return true;
  }

  /** 返回 { black, blur, chrom } */
  update(now, view) {
    if (!this.started) return { black: 0, blur: 0, chrom: 0 };
    if (!this.active) return { black: 0, blur: 0, chrom: 0 };
    // 入场钟：按帧间隔累加（详见文件头的说明）。
    // 第一帧只对齐 t0/last，t 从 0 起；之后每帧最多推进 MAX_STEP。
    if (this.t0 === null) {
      this.t0 = now;
      this.last = now;
      this.time = 0;
    }
    const dt = Math.min(MAX_STEP, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    this.time += dt;
    const t = this.time;
    const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
    const ease = (v) => v * v * (3 - 2 * v);

    // U21 v2：从眩晕里恢复 —— 起点"暗而发散"，色散在收拢中自然消失，亮度回正晚于清晰
    // t0–0.8   暗 + 最强模糊/色散 + 轻微旋转/暗角（有内容但看不清）
    // 0.8–1.8  开始收拢（模糊/色散下降、旋转衰减）
    // 1.8–3.0  继续收拢，形状逐渐浮现
    // 3.0–3.8  基本清晰（亮度仍压着）
    // 3.8–4.6  亮度回正（比清晰晚约 0.5s）
    let black = 0.74, blur = 0.95, chrom = 0.30, edge = 0;
    let rotAmp = 0.030;   // ~1.7°
    if (t < 0.8) {
      const k = clamp01(t / 0.8);
      black = 0.74 + 0.02 * k;
      blur = 0.95; chrom = 0.30;
      rotAmp = 0.030;
    } else if (t < 1.8) {
      const k = clamp01((t - 0.8) / 1.0);
      const e = ease(k);
      black = 0.76 - 0.06 * e;
      blur = 0.95 - 0.17 * e;
      chrom = 0.30 - 0.10 * e;
      rotAmp = 0.030 - 0.016 * e;
    } else if (t < 3.0) {
      const k = clamp01((t - 1.8) / 1.2);
      const e = ease(k);
      black = 0.70 - 0.12 * e;
      blur = 0.78 - 0.48 * e;        // → 0.30
      chrom = 0.20 - 0.14 * e;       // → 0.06
      rotAmp = 0.014 - 0.011 * e;
    } else if (t < 3.8) {
      const k = clamp01((t - 3.0) / 0.8);
      const e = ease(k);
      black = 0.58 - 0.06 * e;
      blur = 0.30 * (1 - e);
      chrom = 0.06 * (1 - e);
      rotAmp = 0.003 * (1 - e);
    } else if (t < 4.6) {
      const k = clamp01((t - 3.8) / 0.8);
      const e = ease(k);
      black = 0.52 * (1 - e);        // 亮度回正
      blur = 0; chrom = 0; rotAmp = 0;
    } else {
      black = 0; blur = 0; chrom = 0; rotAmp = 0;
    }
    // 晃动用累加的 t，不用墙钟：卡顿后不会突然甩一下
    const rot = Math.sin(t * Math.PI * 1.0) * rotAmp;
    const vig = Math.min(1, black * 1.2);
    this.fx = { black, blur, chrom, rot, vig };
    this._intensity = edge;

    const u = this.mat.uniforms;
    const { fwd, right, up } = view.basis();
    u.uEye.value.copy(view.eye);
    u.uRight.value.copy(right); u.uUp.value.copy(up); u.uFwd.value.copy(fwd);
    u.uFocal.value = (innerHeight * 0.5) / Math.tan(view.fov * Math.PI / 360);
    u.uW.value = innerWidth; u.uH.value = innerHeight; u.uDpr.value = 1;
    u.uIntensity.value = edge;

    if (t >= DUR) {
      this.active = false;
      this.done = true;
      this._intensity = 0;
      this.fx = { black: 0, blur: 0, chrom: 0 };
      window.dispatchEvent(new CustomEvent('act2-entry-done', { detail: {} }));
    }
    return this.fx;
  }

  /** 合成之后把"手机边缘反光"加法叠到画布上（黑场里也能看见） */
  render(renderer) {
    if (!this.active || this._intensity <= 0.001) return;
    const ac = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setRenderTarget(null);
    renderer.render(this.scene, this.cam);
    renderer.autoClear = ac;
  }
}
