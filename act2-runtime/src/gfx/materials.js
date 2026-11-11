import * as THREE from 'three';

// ---------------------------------------------------------------- 点云
// 点径三级策略：下界守"不漏孔"，上界给每件东西自己的粗细。
//   下界 lo = sPx = focal·scale/z  —— 屏幕上相邻两点的间距（scale 是烘死的采样间距）
//   上界 hi = uDotPx               —— props.json / noodles.json 里每件一个
//   自然值 = 3·sPx                 —— 1×1 过绘，留一点余量
// 于是"近处细、远处粗"是自动的：z 变大 → sPx 变大 → 点跟着变大。
// 把 uDotPx 调得比 sPx 还小也不会碎：引擎会把点径抬回间距，只是"没变细"。
export const POINT_VERT = /* glsl */`
precision highp float;
in vec3 position;
in vec4 aPacked;
uniform vec3 uEye, uRight, uUp, uFwd;
uniform mat3 uBasis;
uniform vec3 uOrigin;
uniform float uFocal, uW, uH, uSizeMul, uDpr, uDotPx;
uniform float uTime, uDrift, uFog, uExposure, uFade, uFar;
out vec4 vCol;
const float LNLO = -7.824046, LNSC = 5.703782;
void main(){
  vec3 p = uBasis * position + uOrigin;
  float t = aPacked.a;
  float scale = exp(LNLO + t * LNSC);          // 这个点负责的世界尺寸（= 采样间距）
  float ph = fract(sin(dot(position, vec3(12.9898,78.233,37.719))) * 43758.5453) * 6.2831;

  // 状态交叉过渡：按确定性哈希逐点丢弃，不缩小点。
  // 缩点会让点小于采样间距，过渡的 0.25 s 里整碗面会变成雪花。
  if (uFade < 0.999 && ph * 0.159155 > uFade) {
    gl_Position = vec4(2.0); gl_PointSize = 0.0; vCol = vec4(0.0); return;
  }

  p += uDrift * 0.012 * vec3(sin(uTime*0.7 + ph),
                             sin(uTime*0.9 + ph*1.7) * 0.6,
                             sin(uTime*1.1 + ph*2.3));
  vec3 q = p - uEye;
  float z = dot(q, uFwd);
  if (z <= 0.05) { gl_Position = vec4(2.0); gl_PointSize = 0.0; vCol = vec4(0.0); return; }
  vec2 scr = vec2(uFocal * dot(q,uRight) / z, uFocal * dot(q,uUp) / z);
  gl_Position = vec4(scr.x/(uW*0.5), scr.y/(uH*0.5),
                     clamp((z-0.1)/(uFar-0.1)*2.0-1.0, -1.0, 1.0), 1.0);

  float sPx = uFocal * scale / z;              // 屏幕上相邻两点的间距（物理 px）
  float cap = uDotPx * uDpr;                   // 上限按 CSS px 给，换算成物理 px
  float lo  = sPx * 1.1;                       // 下界：略大于间距，保证不透黑
  float ps  = clamp(uFocal * scale * 3.0 / z, lo, max(cap, lo)) * uSizeMul;
  gl_PointSize = ps;

  vec3 c = aPacked.rgb * uExposure * exp(-uFog * max(0.0, z - 1.5));
  vCol = vec4(c, ps > 0.01 ? 1.0 : 0.0);
}`;

export const POINT_FRAG = /* glsl */`
precision highp float;
in vec4 vCol;
out vec4 o;
void main(){ if (vCol.a < 0.5) discard; o = vec4(vCol.rgb, 1.0); }`;

export function makePointMaterial() {
  return new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: POINT_VERT, fragmentShader: POINT_FRAG,
    uniforms: {
      uEye: { value: new THREE.Vector3() },
      uRight: { value: new THREE.Vector3(1,0,0) },
      uUp: { value: new THREE.Vector3(0,1,0) },
      uFwd: { value: new THREE.Vector3(0,0,1) },
      uBasis: { value: new THREE.Matrix3() },
      uOrigin: { value: new THREE.Vector3() },
      uFocal: { value: 1000 }, uW: { value: 1 }, uH: { value: 1 },
      uSizeMul: { value: 1.1 }, uDpr: { value: 1 }, uDotPx: { value: 9 },
      uTime: { value: 0 }, uDrift: { value: 1 }, uFog: { value: 0.1 },
      uExposure: { value: 1 }, uFade: { value: 1 }, uFar: { value: 60 },
    },
    depthTest: true, depthWrite: true, blending: THREE.NoBlending, transparent: false,
  });
}

// ---------------------------------------------------------------- 蒸汽
export const STEAM_VERT = /* glsl */`
precision highp float;
in vec3 position;          // x, y = 横向偏移, z = 基础尺寸
uniform vec3 uEye, uRight, uUp, uFwd, uPot;
uniform float uFocal, uW, uH, uDpr, uTime, uSteam, uFar;
out float vA;
void main(){
  float life = fract(uTime * 0.10 + position.x * 3.7 + position.y * 1.9);
  float grow = 0.35 + 1.15 * life;
  vec3 p = uPot + uUp * (life * 2.0)
         + uRight * (position.x * grow) + uFwd * (position.y * grow);
  vec3 q = p - uEye; float z = dot(q, uFwd);
  if (z <= 0.05) { gl_Position = vec4(2.0,2.0,2.0,1.0); gl_PointSize = 0.0; vA = 0.0; return; }
  vec2 scr = vec2(uFocal*dot(q,uRight)/z, uFocal*dot(q,uUp)/z);
  gl_Position = vec4(scr.x/(uW*0.5), scr.y/(uH*0.5),
                     clamp((z-0.1)/(uFar-0.1)*2.0-1.0,-1.0,1.0), 1.0);
  float size = position.z * (0.5 + 3.4 * life);
  gl_PointSize = clamp(uFocal * size / z, 2.0, 420.0) * uDpr;
  vA = pow(sin(3.14159 * life), 0.8) * uSteam;
}`;

export const STEAM_FRAG = /* glsl */`
precision highp float;
in float vA;
out vec4 o;
void main(){
  vec2 d = gl_PointCoord - 0.5;
  float a = smoothstep(1.0, 0.05, length(d) * 2.0) * vA;
  if (a < 0.003) discard;
  o = vec4(vec3(1.0, 0.95, 0.88) * a, a);
}`;

export function makeSteamMaterial(pot) {
  return new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: STEAM_VERT, fragmentShader: STEAM_FRAG,
    uniforms: {
      uEye: { value: new THREE.Vector3() },
      uRight: { value: new THREE.Vector3() },
      uUp: { value: new THREE.Vector3() },
      uFwd: { value: new THREE.Vector3() },
      uPot: { value: pot.clone() },
      uFocal: { value: 1000 }, uW: { value: 1 }, uH: { value: 1 }, uDpr: { value: 1 },
      uTime: { value: 0 }, uSteam: { value: 0 }, uFar: { value: 60 },
    },
    transparent: true, depthWrite: false, depthTest: false,
    blending: THREE.AdditiveBlending,
  });
}
