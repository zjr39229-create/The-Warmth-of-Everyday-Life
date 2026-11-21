// 第三批 · 相机页转场（主链路）：取景 RT + 手机屏幕 quad + 拿起/翻转 + 快门冻结/白闪/存图
//
// 边界（Lead 拍板）：
//   - 场景只做 3D 手机/翻转/取景/白闪；2D 取景页 UI 归外壳；
//   - 两次真实渲染：手机位相机 → phoneRT（清晰），主视角再把手机屏幕 quad 采样 phoneRT 显示；
//   - 取景 RT 宽高比 = 手机屏幕物理比例（本模型屏幕 68×142 mm ≈ 0.479，用 480×1002）；
//   - 拍下的那一帧存成 JPEG dataURL，随 act2-shot 事件交给外壳/第三幕；
//   - 鸟群/压黑/泛白是下一段（本文件先不做），状态到 'frozen' 停住。
import * as THREE from 'three';
import { emit } from '../core/bus.js';
import { cameraBasis, phoneLocalX, quadFlipX, handedness } from './viewfinder-basis.js';

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const ease = (t) => t * t * (3 - 2 * t);
const EASE = ease;

// 手机屏幕物理尺寸（米）：与第一幕 K100 GLB 的屏幕面一致（72.73 × 157.49 mm，
// 宽高比 0.4618）。此前 68×142 是手工估的，导致第二幕屏幕横向偏宽 ~3.7%，已修正。
const SCREEN_W = 0.07273;
const SCREEN_H = 0.15749;
const RT_W = 480;         // 480×1039 ≈ 0.462，与屏幕物理宽高比一致
const RT_H = Math.round(RT_W * SCREEN_H / SCREEN_W);   // ≈1039

const QUAD_VERT = /* glsl */`
precision highp float;
in vec3 position;
in vec2 uv;
uniform vec3 uEye, uRight, uUp, uFwd, uOrigin;
uniform mat3 uBasis;
uniform vec2 uSize;
uniform float uFocal, uW, uH, uFar;
out vec2 vUv;
void main(){
  vec3 local = vec3(position.xy * uSize, 0.0004);
  vec3 p = uOrigin + uBasis * local;
  vec3 q = p - uEye; float z = dot(q, uFwd);
  // 与点云同一套深度映射，否则屏幕 quad 的 NDC z=0 会被当成"远"而被手机点云遮住
  float ndcZ = clamp((z - 0.1) / (uFar - 0.1) * 2.0 - 1.0, -1.0, 1.0);
  gl_Position = vec4(uFocal * dot(q, uRight) / z / (uW * 0.5),
                     uFocal * dot(q, uUp) / z / (uH * 0.5), ndcZ, 1.0);
  vUv = uv;
}`;

const QUAD_FRAG = /* glsl */`
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D tView;
uniform float uFlipX;
void main(){
  vec2 uv = vUv;
  if (uFlipX > 0.5) uv.x = 1.0 - uv.x;
  vec3 c = texture(tView, uv).rgb;
  // 取景画面比背景（经过胶片曲线/暗角）更亮、更通透一点：观众一眼能看出"屏幕里是相机取的景"
  c = clamp(c * 1.27 + 0.015, 0.0, 1.0);
  c = clamp((c - 0.5) * 1.02 + 0.5, 0.0, 1.0);
  // 屏幕玻璃的轻微暗角，让画面"嵌"在手机平面上
  float vig = 1.0 - 0.16 * pow(length(vUv - 0.5) * 1.4, 2.0);
  o = vec4(c * vig, 1.0);
}`;

export class CameraMode {
  constructor({ phoneRec, up, scene }) {
    this.phone = phoneRec;
    this.up = up.clone();
    this.active = false;
    this.state = 'idle';          // idle → picking → camera → shutter → frozen
    this.flash = 0;
    this.photo = null;
    this.t0 = 0;
    this.enterCount = 0;

    this.rt = new THREE.WebGLRenderTarget(RT_W, RT_H, {
      type: THREE.UnsignedByteType, format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
      depthBuffer: true, stencilBuffer: false,
    });
    this.cam = new THREE.PerspectiveCamera(55, RT_W / RT_H, 0.1, 100);

    // 屏幕 quad：自定义投影（与点云同一套），挂在场景里，per-frame 用 phone 的 uBasis/uOrigin 摆位
    const g = new THREE.PlaneGeometry(1, 1);
    this.mat = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: QUAD_VERT, fragmentShader: QUAD_FRAG,
      uniforms: {
        tView: { value: this.rt.texture },
        // 每帧由 update() 按手机姿态现算（见 scene/viewfinder-basis.js 铁律 ②），这里只是初值
        uFlipX: { value: 1 },
        uEye: { value: new THREE.Vector3() }, uRight: { value: new THREE.Vector3() },
        uUp: { value: new THREE.Vector3() }, uFwd: { value: new THREE.Vector3() },
        uOrigin: { value: new THREE.Vector3() }, uBasis: { value: new THREE.Matrix3() },
        uSize: { value: new THREE.Vector2(SCREEN_W, SCREEN_H) },
        uFocal: { value: 1000 }, uW: { value: 1 }, uH: { value: 1 }, uFar: { value: 60 },
      },
      side: THREE.DoubleSide, depthTest: false, depthWrite: false, transparent: false,
      blending: THREE.NoBlending,
    });
    this.quad = new THREE.Mesh(g, this.mat);
    this.quad.frustumCulled = false;
    this.quad.matrixAutoUpdate = false;
    this.quad.visible = false;
    this.quad.renderOrder = 10;
    scene.add(this.quad);

    // 鸟群 v3：7 个成簇的鸟群（每群共同方向+簇内小抖动）、3 段短拖尾、先快后慢
    const NCLUST = 7, PER = 115, TRAIL = 3, NB = NCLUST * PER, NT = NB * TRAIL;
    const bp = new Float32Array(NT * 3);
    const bOff = new Float32Array(NT * 2), bAng = new Float32Array(NT), bJit = new Float32Array(NT);
    const bPhase = new Float32Array(NT), bTrail = new Float32Array(NT), bSpeed = new Float32Array(NT);
    const rnd = (() => { let s = 987654321; return () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff; })();
    const clusterAng = Array.from({ length: NCLUST }, (_, i) => (i / NCLUST) * Math.PI * 2 + rnd() * 0.5);
    let k = 0;
    for (let c = 0; c < NCLUST; c++) {
      const ca = (c / NCLUST) * Math.PI * 2 + rnd() * 0.4;
      const cx = Math.cos(ca) * (0.010 + rnd() * 0.015), cy = Math.sin(ca) * (0.010 + rnd() * 0.015);
      const spd = 0.55 + rnd() * 0.35;
      for (let i = 0; i < PER; i++) {
        const jx = (rnd() - 0.5) * 0.010, jy = (rnd() - 0.5) * 0.010;
        const ang = clusterAng[c] + (rnd() - 0.5) * 0.18;
        const jit = rnd();
        for (let t = 0; t < TRAIL; t++) {
          bOff[k * 2] = cx + jx; bOff[k * 2 + 1] = cy + jy;
          bAng[k] = ang; bJit[k] = jit; bPhase[k] = rnd(); bSpeed[k] = spd;
          bTrail[k] = t / (TRAIL - 1); k++;
        }
      }
    }
    const bg = new THREE.BufferGeometry();
    bg.setAttribute('position', new THREE.BufferAttribute(bp, 3));
    bg.setAttribute('aOff', new THREE.BufferAttribute(bOff, 2));
    bg.setAttribute('aAng', new THREE.BufferAttribute(bAng, 1));
    bg.setAttribute('aJit', new THREE.BufferAttribute(bJit, 1));
    bg.setAttribute('aPhase', new THREE.BufferAttribute(bPhase, 1));
    bg.setAttribute('aTrail', new THREE.BufferAttribute(bTrail, 1));
    bg.setAttribute('aSpeed', new THREE.BufferAttribute(bSpeed, 1));
    const BIRD_VERT = `precision highp float;
in vec3 position; in vec2 aOff; in float aAng, aJit, aPhase, aTrail, aSpeed;
uniform vec3 uEye,uRight,uUp,uFwd,uOrigin;
uniform float uTime,uFocal,uW,uH,uDpr;
out float vA;
void main(){
  // 拖尾每段回退 0.03s；先快后慢（ease-out）
  float trailT = aTrail * 0.030;
  float tt = max(uTime - trailT, 0.0);
  float k = tt / 3.0;
  float dist = aSpeed * 0.50 * (1.0 - pow(1.0 - min(k, 1.0), 1.8));
  float a = aAng + (aJit - 0.5) * 0.18;
  vec3 dir = uRight * cos(a) + uUp * sin(a);
  vec3 side = uRight * (-sin(a)) + uUp * cos(a);
  vec3 start = uOrigin + uRight * aOff.x + uUp * aOff.y;
  // 卷曲：沿运动方向的横向正弦偏移，让轨迹是弧线而不是直线
  float curl = 0.0040 * sin(6.2831 * 2.0 * tt + aPhase * 6.2831);
  vec3 p = start + dir * dist + side * curl + uUp * (-0.03 * k * k);
  vec3 q = p - uEye; float z = dot(q, uFwd);
  if (z <= 0.05) { gl_Position = vec4(2.0,2.0,2.0,1.0); gl_PointSize=0.0; vA=0.0; return; }
  vec2 scr = vec2(uFocal * dot(q,uRight) / z, uFocal * dot(q,uUp) / z);
  gl_Position = vec4(scr.x/(uW*0.5), scr.y/(uH*0.5), 0.0, 1.0);
  float trailFade = 1.0 - aTrail * 0.55;
  gl_PointSize = clamp(9.0 * trailFade * uDpr, 2.0, 14.0);
  vA = 0.95 * trailFade * (0.55 + 0.45 * sin(aPhase * 6.2831 + uTime * 8.0));
}`;
    const BIRD_FRAG = `precision highp float;
in float vA; out vec4 o;
void main(){ float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.12, d) * vA; o = vec4(vec3(1.0,0.97,0.90) * a, a); }`;
    this.birds = new THREE.Points(bg, new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: BIRD_VERT, fragmentShader: BIRD_FRAG,
      uniforms: {
        uEye: { value: new THREE.Vector3() }, uRight: { value: new THREE.Vector3() },
        uUp: { value: new THREE.Vector3() }, uFwd: { value: new THREE.Vector3() },
        uOrigin: { value: new THREE.Vector3() }, uTime: { value: 0 },
        uFocal: { value: 1000 }, uW: { value: 1 }, uH: { value: 1 }, uDpr: { value: 1 },
      },
      transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    this.birds.frustumCulled = false;
    this.birds.visible = false;
    this.birdScene = new THREE.Scene();
    this.birdScene.add(this.birds);
    this.dof = 0; this.dark = 0; this.white = 0; this.bloomMul = 1;
    this._birdsT0 = 0;

    this._q0 = new THREE.Quaternion();
    this._q1 = new THREE.Quaternion();
    this._p0 = new THREE.Vector3();
    this._heldPos = new THREE.Vector3();
    this._heldBasis = new THREE.Matrix3();
    this._tmpM4 = new THREE.Matrix4();
    this._corners = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    this._flashT = 0;
  }

  get aspect() { return SCREEN_W / SCREEN_H; }
  get screenSize() { return { w: SCREEN_W, h: SCREEN_H }; }

  /**
   * 诊断/验收用（不参与渲染）：取景基此刻是不是右手系、屏幕该不该翻。
   * 排障入口：__act2.camera.viewfinderInfo(__act2.view)
   *   handedness = dot(fwd × up, right) —— +1 才是正常照片（-1 = 拿手机局部 +x 当 right，画面会镜像）
   *   flipX      = 屏幕 quad 该翻的方向（和 update() 里写进 uniform 的是同一个判据）
   */
  viewfinderInfo(view) {
    const u = this.phone ? this.phone.mat.uniforms : null;
    if (!u) return null;
    const e = u.uBasis.value.elements;
    const cb = cameraBasis(e);
    const px = phoneLocalX(e);
    const { right } = view.basis();
    return {
      right: cb.right, up: cb.up, fwd: cb.fwd, phoneX: px,
      handedness: handedness(cb.right, cb.up, cb.fwd),
      flipX: quadFlipX(px, right.toArray()),
      sameAsPhoneX: cb.right[0] * px[0] + cb.right[1] * px[1] + cb.right[2] * px[2],
    };
  }

  /** 从桌面状态拿起手机；返回是否成功 */
  enter(now) {
    if (this.active || !this.phone) return false;
    this.active = true;
    this.state = 'picking';
    this.t0 = now;
    // 记录起点（手机当前 pose）
    const u = this.phone.mat.uniforms;
    this._p0.copy(u.uOrigin.value);
    this._q0.setFromRotationMatrix(this._basisToM4(u.uBasis.value));
    this.phone.pts.visible = !window.__pbrPhone;   // PBR 手机由 mesh 负责显示
    this.quad.visible = false;
    // 让手机可见并当作相机道具
    return true;
  }

  _basisToM4(b3) {
    const e = b3.elements;  // 列主序
    const m = new THREE.Matrix4();
    m.set(e[0], e[3], e[6], 0,
          e[1], e[4], e[7], 0,
          e[2], e[5], e[8], 0,
          0, 0, 0, 1);
    return m;
  }

  /** 每帧：算 held pose（跟随视角），picking 时插值；返回是否要继续渲染取景 */
  update(now, view) {
    if (!this.active) return false;
    const u = this.phone.mat.uniforms;
    const { fwd, right, up } = view.basis();
    // 手机姿态：屏幕大致朝向相机、略转向一侧；整机必须在画内留边距（>=5%），不能被底边切掉。
    const fwdT = fwd.clone().addScaledVector(right, 0.18).addScaledVector(up, -0.04).normalize();
    const rightT = new THREE.Vector3().crossVectors(up, fwdT).normalize();
    const upT = new THREE.Vector3().crossVectors(fwdT, rightT).normalize();
    const m3 = new THREE.Matrix3();
    m3.set(rightT.x, upT.x, fwdT.x,
           rightT.y, upT.y, fwdT.y,
           rightT.z, upT.z, fwdT.z);
    // 0.34 m：整机 163 mm 在 50° 垂直视野里约占 48%，上下都留得下边距；偏右下但不触边。
    const heldPos = view.eye.clone()
      .addScaledVector(fwd, 0.34).addScaledVector(up, -0.040).addScaledVector(right, 0.010);
    const q1 = new THREE.Quaternion().setFromRotationMatrix(this._basisToM4(m3));

    let justEntered = false;
    if (this.state === 'picking') {
      const s = clamp01((now - this.t0) / 900);
      const e = EASE(s);
      this._pickEase = e;
      this.dof = e;
      u.uOrigin.value.copy(this._p0).lerp(heldPos, e);
      const q = this._q0.clone().slerp(q1, e);
      u.uBasis.value.setFromMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(q));
      if (s >= 1) {
        this.state = 'camera';
        this.quad.visible = true;
        u.uOrigin.value.copy(heldPos);
        u.uBasis.value.copy(m3);
        justEntered = true;
      }
    } else {
      // camera / shutter / birds / dark / whiteout / exit：背景保持失焦
      this.dof = 1;
      const sway = Math.sin(now * 0.0016) * 0.0015;
      u.uOrigin.value.copy(heldPos).addScaledVector(up, sway);
      u.uBasis.value.copy(m3);
    }
    // 快门白闪衰减
    if (this._flashT > 0) {
      const dt = now - this._flashT;
      this.flash = Math.max(0, 1 - dt / 160);
    } else {
      this.flash = 0;
    }
    // quad 的 uniform 同步
    const qu = this.mat.uniforms;
    qu.uEye.value.copy(view.eye);
    qu.uRight.value.copy(right); qu.uUp.value.copy(up); qu.uFwd.value.copy(fwd);
    qu.uOrigin.value.copy(u.uOrigin.value);
    qu.uBasis.value.copy(u.uBasis.value);
    // 屏幕要不要左右翻 uv.x：看手机局部 +x 落在观众哪一侧（现算，不写死）
    qu.uFlipX.value = quadFlipX(phoneLocalX(u.uBasis.value.elements), right.toArray());
    const focal = (innerHeight * 0.5) / Math.tan(view.fov * Math.PI / 360);
    qu.uFocal.value = focal; qu.uW.value = innerWidth; qu.uH.value = innerHeight;
    qu.uFar.value = 60;
    if (justEntered) this._emitEnter(view);
    return true;
  }

  _emitEnter(view) {
    const rect = this.screenRect(view);
    const focal = (innerHeight * 0.5) / Math.tan(view.fov * Math.PI / 360);
    const u = this.phone.mat.uniforms;
    const q = u.uOrigin.value.clone().sub(view.eye);
    const { fwd } = view.basis();
    const z = Math.max(0.05, q.dot(fwd));
    const cornerRadius = focal * 0.004 / z;   // 屏幕圆角 ~4 mm（物理），按屏幕处的视深投影成 CSS px
    window.dispatchEvent(new CustomEvent('act2-camera-enter', {
      detail: { screenRect: rect, aspect: this.aspect, rt: [RT_W, RT_H], cornerRadius },
    }));
  }

  /** 手机屏幕在 CSS px 的矩形（外壳对齐取景框用） */
  screenRect(view) {
    const u = this.phone.mat.uniforms;
    const o = u.uOrigin.value, b = u.uBasis.value;
    const e = b.elements;
    const bRight = new THREE.Vector3(e[0], e[1], e[2]);
    const bUp = new THREE.Vector3(e[3], e[4], e[5]);
    const W = innerWidth, H = innerHeight;
    const focal = (H * 0.5) / Math.tan(view.fov * Math.PI / 360);
    const { fwd, right, up } = view.basis();
    const proj = (lx, ly) => {
      const p = o.clone().addScaledVector(bRight, lx).addScaledVector(bUp, ly);
      const q = p.sub(view.eye); const z = q.dot(fwd);
      return { x: W * 0.5 + focal * q.dot(right) / z, y: H * 0.5 - focal * q.dot(up) / z };
    };
    const hw = SCREEN_W / 2, hh = SCREEN_H / 2;
    const pts = [proj(-hw, -hh), proj(hw, -hh), proj(hw, hh), proj(-hw, hh)];
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
    return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  }

  /** 手机位相机取景：由 Stage 在每帧主渲染前调用 */
  renderViewfinder(renderer, scene, allPoints, applyView, mainView) {
    if (!this.active || this.state === 'idle') return;
    this._renderer = renderer;
    const u = this.phone.mat.uniforms;
    // ★ 取景基必须右手系（right = fwd × up）：手机 uBasis 的第 0 列是它自己的局部 +x，
    //   屏幕朝观众时指向观众**左侧**，直接当 uRight 用 ⇒ 取景 RT 左右镜像（导演 2026-11-22 报的 bug）。
    //   详见 scene/viewfinder-basis.js 的铁律 ① / ③。
    const b = u.uBasis.value.elements;
    const cb = cameraBasis(b);
    const right = new THREE.Vector3().fromArray(cb.right);
    const up = new THREE.Vector3().fromArray(cb.up);
    const fwd = new THREE.Vector3().fromArray(cb.fwd);   // local z：远离眼睛
    const eye = u.uOrigin.value.clone().addScaledVector(fwd, 0.002);
    const phoneView = {
      eye, fov: 88,
      basis() { return { fwd: fwd.clone(), right: right.clone(), up: up.clone() }; },
    };
    const phonePts = this.phone.pts;
    const wasVisible = phonePts.visible;
    phonePts.visible = false;
    this.quad.visible = false;
    // ★ 取景渲染必须用它自己的投影参数：视口 = RT 尺寸、aspect = RT 宽高比、
    //   点径按 RT 高度换算（否则画面被拉伸——第二次渲染不能复用主视口）。
    const dprRT = renderer.getPixelRatio() * (RT_H / Math.max(1, innerHeight));
    applyView(phoneView, { w: RT_W, h: RT_H, dpr: dprRT });
    renderer.setRenderTarget(this.rt);
    renderer.clear();
    renderer.render(scene, this.cam);
    renderer.setRenderTarget(null);
    phonePts.visible = wasVisible;
    this.quad.visible = this.state !== 'picking';
    applyView(mainView);
  }

  /** 快门：冻结 + 白闪 + 存图 + act2-shot */
  shutter(now) {
    if (this.state !== 'camera') return false;
    this.state = 'shutter';
    this.t0 = now;
    this._flashT = now;
    this.photo = this._capture();
    window.dispatchEvent(new CustomEvent('act2-shot', {
      detail: { t: now, frozen: true, photo: this.photo, rt: [RT_W, RT_H], aspect: this.aspect },
    }));
    return true;
  }

  _capture() {
    try {
      const buf = new Uint8Array(RT_W * RT_H * 4);
      const renderer = this._renderer;
      if (!renderer) return null;
      renderer.readRenderTargetPixels(this.rt, 0, 0, RT_W, RT_H, buf);
      const cv = document.createElement('canvas');
      cv.width = RT_W; cv.height = RT_H;
      const ctx = cv.getContext('2d');
      const img = ctx.createImageData(RT_W, RT_H);
      for (let y = 0; y < RT_H; y++) {
        const src = (RT_H - 1 - y) * RT_W * 4;
        img.data.set(buf.subarray(src, src + RT_W * 4), y * RT_W * 4);
      }
      ctx.putImageData(img, 0, 0);
      return cv.toDataURL('image/jpeg', 0.85);
    } catch (e) {
      console.warn('[camera] capture failed', e);
      return null;
    }
  }

  updatePost(now, view) {
    const dt = now - this.t0;
    if (this.state === 'shutter' && dt > 350) {
      this.state = 'birds';
      this.t0 = now;
      this._birdsT0 = now;
      this.birds.visible = true;
    } else if (this.state === 'birds') {
      this._updateBirds(now, view);
      if (now - this.t0 > 500) { this.state = 'dark'; this.t0 = now; }
    } else if (this.state === 'dark') {
      this.dark = clamp01((now - this.t0) / 180);
      if (this.dark >= 1) {
        this.state = 'whiteout';
        this.t0 = now;
        this.birds.visible = false;
        window.dispatchEvent(new CustomEvent('act2-whiteout', { detail: {} }));
      }
    } else if (this.state === 'whiteout') {
      this.white = clamp01((now - this.t0) / 1000);
      this.flash = this.white;
      this.bloomMul = 1 + 1.7 * this.white;
      if (this.white >= 1) {
        this.state = 'exit';
        this.phone.pts.visible = false;
        this.quad.visible = false;
        window.dispatchEvent(new CustomEvent('act2-camera-exit', { detail: { next: 'act3', cut: 'hard' } }));
      }
    }
  }

  _updateBirds(now, view) {
    const u = this.birds.material.uniforms;
    const { fwd, right, up } = view.basis();
    u.uEye.value.copy(view.eye);
    u.uRight.value.copy(right); u.uUp.value.copy(up); u.uFwd.value.copy(fwd);
    u.uOrigin.value.copy(this.phone.mat.uniforms.uOrigin.value);
    u.uTime.value = (now - this._birdsT0) / 1000;
    u.uFocal.value = (innerHeight * 0.5) / Math.tan(view.fov * Math.PI / 360);
    u.uW.value = innerWidth; u.uH.value = innerHeight; u.uDpr.value = 1;
  }

  /** 鸟群覆盖层：压黑段之后仍要亮，所以合成后再加法叠到画布上 */
  renderBirdsOverlay(renderer) {
    if (!this.birds.visible) return;
    const ac = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setRenderTarget(null);
    renderer.render(this.birdScene, this.cam);
    renderer.autoClear = ac;
  }

  /** 手机屏幕矩形（uv 空间，原点左下，PostFX 失焦用） */
  phoneRectUV(view) {
    const r = this.screenRect(view);
    return new THREE.Vector4(
      r.x / innerWidth,
      1 - (r.y + r.h) / innerHeight,
      r.w / innerWidth,
      r.h / innerHeight,
    );
  }
}

export { RT_W, RT_H, SCREEN_W, SCREEN_H };
