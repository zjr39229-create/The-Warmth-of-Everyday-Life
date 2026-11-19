// 程序化暮色天空：暖白地平线 + 浅冷天顶（lead：上部掺一点点冷色，别变成 C3 的蓝）
// + 太阳盘/辉光 + 地平线雾 + 很轻的低频云。
import { program, uniforms, drawFullscreen } from './gl.js';

const VS = `#version 300 es
precision highp float;
layout(location=0) in vec2 aPos;
layout(location=1) in vec2 aUv;
out vec2 vUv;
void main(){ vUv = aUv; gl_Position = vec4(aPos, 0.9999, 1.0); }`;

const FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform vec3 uRight, uUp, uFwd, uSunDir;
uniform vec3 uHorizon, uZenith, uCool, uSunCol;
uniform float uW, uH, uFocal, uTime, uSunDisc;

float hash(vec2 p){ return fract(sin(dot(p, vec2(41.31, 289.17))) * 43758.5453); }
float noise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1,0)), f.x),
             mix(hash(i + vec2(0,1)), hash(i + vec2(1,1)), f.x), f.y);
}
float fbm(vec2 p){
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++){ v += a * noise(p); p *= 2.03; a *= 0.5; }
  return v;
}
void main(){
  vec2 ndc = vUv * 2.0 - 1.0;
  float tanH = (uH * 0.5) / uFocal;
  vec3 d = normalize(uRight * ndc.x * (uW / uH) * tanH + uUp * ndc.y * tanH + uFwd);
  float el = clamp(d.y, -1.0, 1.0);
  float g = pow(clamp(el, 0.0, 1.0), 0.55);
  vec3 c = mix(uHorizon, uZenith, g);
  // 天顶轻冷（很轻：越靠上越多，最多 28%）
  c = mix(c, uCool, smoothstep(0.30, 0.95, el) * 0.28);
  // 地平线以下：暖灰雾，不要黑
  c = mix(c, vec3(105.,83.,71.) / 255., 1. - smoothstep(-.17,.018,el));
  // 低频云（极轻的明暗，避免"廉价纯渐变"）
  float n = fbm(d.xz * 2.6 + vec2(d.y * 1.7) + uTime * 0.004);
  c *= 0.965 + n * 0.07;
  // 太阳
  float s = max(dot(d, uSunDir), 0.0);
  c += uSunCol * pow(s, 900.0) * uSunDisc;
  c += uSunCol * pow(s, 22.0) * 0.13;
  o = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

const PALETTES = {
  pale: {
    horizon: [0.930, 0.885, 0.830],
    zenith: [0.735, 0.780, 0.855],
    cool: [0.610, 0.675, 0.795],
    sunCol: [1.0, 0.905, 0.735],
  },
  paledusk: {
    horizon: [0.945, 0.835, 0.715],
    zenith: [0.720, 0.750, 0.815],
    cool: [0.580, 0.645, 0.760],
    sunCol: [1.0, 0.865, 0.665],
  },
  dusk: {
    horizon: [0.930, 0.690, 0.490],
    zenith: [0.430, 0.490, 0.620],
    cool: [0.390, 0.455, 0.590],
    sunCol: [1.0, 0.750, 0.450],
  },
  day: {
    horizon: [0.760, 0.815, 0.875],
    zenith: [0.385, 0.545, 0.755],
    cool: [0.320, 0.490, 0.750],
    sunCol: [1.0, 0.965, 0.900],
  },
};

export class Sky {
  constructor(gl, triVAO) {
    this.gl = gl;
    this.vao = triVAO;
    this.prog = program(gl, VS, FS);
    this.u = uniforms(gl, this.prog, [
      'uRight', 'uUp', 'uFwd', 'uSunDir', 'uHorizon', 'uZenith', 'uCool', 'uSunCol',
      'uW', 'uH', 'uFocal', 'uTime', 'uSunDisc',
    ]);
    this.palette = 'pale';
    this.sunDir = [-0.62, 0.35, -0.70];
    this.sunDisc = 1.6;
  }

  setPalette(name) {
    if (PALETTES[name]) this.palette = name;
  }

  draw({ camera, W, H, time }) {
    const gl = this.gl;
    const u = this.u;
    const { right, up, fwd } = camera.basis();
    const p = PALETTES[this.palette];
    const l = Math.hypot(...this.sunDir) || 1;
    gl.useProgram(this.prog);
    gl.uniform3fv(u.uRight, right);
    gl.uniform3fv(u.uUp, up);
    gl.uniform3fv(u.uFwd, fwd);
    gl.uniform3fv(u.uSunDir, this.sunDir.map((v) => v / l));
    gl.uniform3fv(u.uHorizon, p.horizon);
    gl.uniform3fv(u.uZenith, p.zenith);
    gl.uniform3fv(u.uCool, p.cool);
    gl.uniform3fv(u.uSunCol, p.sunCol);
    gl.uniform1f(u.uW, W);
    gl.uniform1f(u.uH, H);
    gl.uniform1f(u.uFocal, camera.focal(H));
    gl.uniform1f(u.uTime, time);
    gl.uniform1f(u.uSunDisc, this.sunDisc);
    drawFullscreen(gl, this.vao);
  }
}
