// 料碟加料：辣椒/葱花粒子从碟子飞进碗里（弧线），落进碗后碗内料永久增加。
import * as THREE from 'three';

const VERT = /* glsl */`
precision highp float;
in vec3 position; in vec3 aCol; in float aJit; in float aLife;
uniform vec3 uEye,uRight,uUp,uFwd,uFrom,uTo;
uniform float uTime,uFocal,uW,uH,uDpr,uFly;
out vec3 vC; out float vA;
void main(){
  float t = clamp(uTime, 0.0, 1.0);
  vec3 p;
  if (uFly > 0.5) {
    p = mix(uFrom, uTo, t);
    p += uUp * (sin(3.14159 * t) * (0.035 + 0.03 * aJit));
    p += uRight * (aJit - 0.5) * 0.02;
    vA = smoothstep(0.0, 0.12, t) * smoothstep(1.0, 0.75, t);
    gl_PointSize = clamp((5.0 - 2.2 * t) * uDpr, 1.5, 9.0);
  } else {
    p = position;
    vA = 1.0;
    gl_PointSize = clamp(2.6 * uDpr, 1.2, 4.0);
  }
  vec3 q = p - uEye; float z = dot(q, uFwd);
  if (z <= 0.05) { gl_Position = vec4(2.0); gl_PointSize = 0.0; vA = 0.0; return; }
  vec2 scr = vec2(uFocal * dot(q,uRight) / z, uFocal * dot(q,uUp) / z);
  gl_Position = vec4(scr.x/(uW*0.5), scr.y/(uH*0.5), 0.0, 1.0);
  vC = aCol;
}`;
const FRAG = /* glsl */`
precision highp float;
in vec3 vC; in float vA; out vec4 o;
void main(){
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.08, d) * vA;
  o = vec4(vC, a);
}`;

const MAX_PERSIST = 320;

export class SaucerFx {
  constructor() {
    // 飞行粒子
    const N = 80;
    const pos = new Float32Array(N * 3);
    const col = new Float32Array(N * 3);
    const jit = new Float32Array(N);
    const life = new Float32Array(N);
    let s = 424242;
    const rnd = () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    for (let i = 0; i < N; i++) {
      jit[i] = rnd(); life[i] = rnd();
      const spicy = rnd() < 0.62;
      const c = spicy ? [0.62, 0.10, 0.05] : [0.14, 0.42, 0.10];
      col[i * 3] = c[0]; col[i * 3 + 1] = c[1]; col[i * 3 + 2] = c[2];
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aCol', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aJit', new THREE.BufferAttribute(jit, 1));
    g.setAttribute('aLife', new THREE.BufferAttribute(life, 1));
    this.matFly = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader: FRAG,
      uniforms: {
        uEye: { value: new THREE.Vector3() }, uRight: { value: new THREE.Vector3() },
        uUp: { value: new THREE.Vector3() }, uFwd: { value: new THREE.Vector3() },
        uFrom: { value: new THREE.Vector3() }, uTo: { value: new THREE.Vector3() },
        uTime: { value: 0 }, uFocal: { value: 1000 }, uW: { value: 1 }, uH: { value: 1 },
        uDpr: { value: 1 }, uFly: { value: 1 },
      },
      transparent: true, depthTest: false, depthWrite: false, blending: THREE.NormalBlending,
    });
    this.fly = new THREE.Points(g, this.matFly);
    this.fly.frustumCulled = false;
    this.fly.visible = false;

    // 碗里永久增加的料（按次 append）
    const gp = new Float32Array(MAX_PERSIST * 3);
    const gc = new Float32Array(MAX_PERSIST * 3);
    const gj = new Float32Array(MAX_PERSIST);
    const gl = new Float32Array(MAX_PERSIST);
    const gpGeo = new THREE.BufferGeometry();
    gpGeo.setAttribute('position', new THREE.BufferAttribute(gp, 3));
    gpGeo.setAttribute('aCol', new THREE.BufferAttribute(gc, 3));
    gpGeo.setAttribute('aJit', new THREE.BufferAttribute(gj, 1));
    gpGeo.setAttribute('aLife', new THREE.BufferAttribute(gl, 1));
    gpGeo.setDrawRange(0, 0);
    this.matPersist = this.matFly.clone();
    this.matPersist.uniforms.uFly.value = 0;
    this.persist = new THREE.Points(gpGeo, this.matPersist);
    this.persist.frustumCulled = false;
    this.persistCount = 0;
    this.persistPos = gp; this.persistCol = gc;
    this.geoP = gpGeo;
    this.rng = rnd;
    this.t0 = null;
    this.dur = 0.9;
    this._rnd = rnd;
  }

  sprinkle(now, from, to) {
    this.t0 = now;
    this.fly.visible = true;
    this.matFly.uniforms.uFrom.value.copy(from);
    this.matFly.uniforms.uTo.value.copy(to);
  }

  _addPersist(n) {
    const rnd = this._rnd;
    for (let k = 0; k < n && this.persistCount < MAX_PERSIST; k++) {
      const i = this.persistCount++;
      const a = rnd() * Math.PI * 2, r = rnd() * 0.05;
      this.persistPos[i * 3] = this.matFly.uniforms.uTo.value.x + r * Math.cos(a);
      this.persistPos[i * 3 + 1] = this.matFly.uniforms.uTo.value.y + r * Math.sin(a);
      this.persistPos[i * 3 + 2] = this.matFly.uniforms.uTo.value.z + 0.012 + rnd() * 0.012;
      const spicy = rnd() < 0.6;
      this.persistCol[i * 3] = spicy ? 0.62 : 0.14;
      this.persistCol[i * 3 + 1] = spicy ? 0.10 : 0.42;
      this.persistCol[i * 3 + 2] = spicy ? 0.05 : 0.10;
    }
    this.geoP.setDrawRange(0, this.persistCount);
    this.geoP.attributes.position.needsUpdate = true;
    this.geoP.attributes.aCol.needsUpdate = true;
  }

  update(now, view) {
    const u = this.matFly.uniforms;
    const { fwd, right, up } = view.basis();
    for (const m of [this.matFly, this.matPersist]) {
      const uu = m.uniforms;
      uu.uEye.value.copy(view.eye);
      uu.uRight.value.copy(right); uu.uUp.value.copy(up); uu.uFwd.value.copy(fwd);
      uu.uFocal.value = (innerHeight * 0.5) / Math.tan(view.fov * Math.PI / 360);
      uu.uW.value = innerWidth; uu.uH.value = innerHeight; uu.uDpr.value = 1;
    }
    if (this.t0 === null) return;
    const t = (now - this.t0) / 1000;
    u.uTime.value = Math.min(t / this.dur, 1);
    if (t >= this.dur) {
      if (this.fly.visible) this._addPersist(36);
      this.t0 = null;
      this.fly.visible = false;
    }
  }
}
