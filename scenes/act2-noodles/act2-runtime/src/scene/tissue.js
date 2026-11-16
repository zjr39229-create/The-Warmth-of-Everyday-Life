// 抽纸的视觉效果：抽出瞬间的一小簇白色纸屑/折角（加法点，1.2s 内上抛淡出）
import * as THREE from 'three';

const VERT = /* glsl */`
precision highp float;
in vec3 position; in vec3 aDir; in float aPh;
uniform vec3 uEye,uRight,uUp,uFwd,uOrigin;
uniform float uTime,uFocal,uW,uH,uDpr,uOn;
out float vA;
void main(){
  float t = clamp(uTime, 0.0, 1.0);
  vec3 p = uOrigin + aDir * (0.02 + 0.11 * t) + uUp * (0.05 * t - 0.03 * t * t);
  vec3 q = p - uEye; float z = dot(q, uFwd);
  if (z <= 0.05 || uOn < 0.5) { gl_Position = vec4(2.0); gl_PointSize = 0.0; vA = 0.0; return; }
  vec2 scr = vec2(uFocal * dot(q,uRight) / z, uFocal * dot(q,uUp) / z);
  gl_Position = vec4(scr.x/(uW*0.5), scr.y/(uH*0.5), 0.0, 1.0);
  gl_PointSize = clamp((4.2 - 2.0 * t) * uDpr, 1.5, 8.0);
  vA = (0.85 - 0.6 * t) * (0.7 + 0.3 * sin(aPh * 6.2831 + uTime * 9.0));
}`;
const FRAG = /* glsl */`
precision highp float;
in float vA; out vec4 o;
void main(){ float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.05, d) * vA; o = vec4(vec3(1.0,0.985,0.95) * a, a); }`;

export class PaperBurst {
  constructor() {
    const N = 110;
    const pos = new Float32Array(N * 3);
    const dir = new Float32Array(N * 3);
    const ph = new Float32Array(N);
    let s = 1234567;
    const rnd = () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    for (let i = 0; i < N; i++) {
      const u = rnd() * 2 - 1, a = rnd() * Math.PI * 2, r = Math.sqrt(1 - u * u);
      dir[i * 3] = r * Math.cos(a) * 0.7; dir[i * 3 + 1] = r * Math.sin(a) * 0.7; dir[i * 3 + 2] = u * 0.35;
      ph[i] = rnd();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aDir', new THREE.BufferAttribute(dir, 3));
    g.setAttribute('aPh', new THREE.BufferAttribute(ph, 1));
    this.mat = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader: FRAG,
      uniforms: {
        uEye: { value: new THREE.Vector3() }, uRight: { value: new THREE.Vector3() },
        uUp: { value: new THREE.Vector3() }, uFwd: { value: new THREE.Vector3() },
        uOrigin: { value: new THREE.Vector3() }, uTime: { value: 0 },
        uFocal: { value: 1000 }, uW: { value: 1 }, uH: { value: 1 }, uDpr: { value: 1 },
        uOn: { value: 0 },
      },
      transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.pts = new THREE.Points(g, this.mat);
    this.pts.frustumCulled = false;
    this.pts.visible = false;
    this.t0 = null;
    this.dur = 1.2;
  }

  pull(now, origin) {
    this.t0 = now;
    this.pts.visible = true;
    this.mat.uniforms.uOrigin.value.copy(origin);
  }

  update(now, view) {
    if (this.t0 === null) return;
    const t = (now - this.t0) / 1000;
    if (t > this.dur) { this.t0 = null; this.pts.visible = false; return; }
    const u = this.mat.uniforms;
    const { fwd, right, up } = view.basis();
    u.uEye.value.copy(view.eye);
    u.uRight.value.copy(right); u.uUp.value.copy(up); u.uFwd.value.copy(fwd);
    u.uFocal.value = (innerHeight * 0.5) / Math.tan(view.fov * Math.PI / 360);
    u.uW.value = innerWidth; u.uH.value = innerHeight; u.uDpr.value = 1;
    u.uTime.value = t / this.dur;
    u.uOn.value = 1;
  }
}
