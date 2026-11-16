// 丁达尔光柱（屏幕空间、以世界太阳方向为准）：从太阳屏幕位置发散的几束柔光。
// - 与 SUN_DIR 一致（太阳屏幕位置由 camera.project 世界方向得到，视差时一起移动）；
// - 落地与扫描里的地面光斑同向（配 scene 里配置的 SUN_DIR）；
// - 叠加时按背景亮度衰减（亮处少加，暗处/叶隙更明显），避免整屏发白。
import { FBO, program, uniforms, drawFullscreen, unbind } from '../gfx/gl.js';

const VS = `#version 300 es
precision highp float;
layout(location=0) in vec2 aPos;
layout(location=1) in vec2 aUv;
out vec2 vUv;
void main(){ vUv = aUv; gl_Position = vec4(aPos, 0.0, 1.0); }`;

const FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform vec2 uSun;        // 太阳屏幕 UV
uniform float uAspect;    // W/H
uniform float uTime;
uniform float uAmount;
uniform vec2 uRes;

float hash(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float noise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
             mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}

void main(){
  vec2 dir = vUv - uSun;
  dir.x *= uAspect;
  float dist = length(dir);
  float ang = atan(dir.y, dir.x);
  // 光柱方向：以"太阳 → 画面中心"为基准角，两侧散布（3–4 条，边缘柔）
  float baseAng = atan(0.5 - uSun.y, (0.5 - uSun.x) * uAspect);
  const int N = 4;
  float deltas[4] = float[4](-0.17, 0.01, 0.19, 0.36);
  float widths[4] = float[4](0.055, 0.085, 0.060, 0.040);
  float amps[4]   = float[4](0.62, 0.95, 0.70, 0.38);
  float a = 0.0;
  for (int i = 0; i < N; i++){
    float d = abs(ang - (baseAng + deltas[i]));
    a += exp(-pow(d / widths[i], 2.0)) * amps[i];
  }
  // 沿传播方向：离太阳太近柔化、太远淡出
  a *= smoothstep(0.02, 0.18, dist);
  a *= 1.0 - smoothstep(0.55, 1.45, dist);
  // 极轻的时间呼吸 + 低频噪声（打断"镜头拉丝"感，保持柔和）
  a *= 0.90 + 0.10 * sin(uTime * 0.27 + ang * 1.6);
  float n = hash(floor(vUv * uRes / 6.0)) * 0.5 + 0.5;
  float breakup = 0.70 + 0.30 * noise(vec2(ang * 14.0, dist * 4.5 - uTime * 0.04));
  a *= (0.86 + 0.14 * n) * breakup;
  a = max(a, 0.0) * uAmount;
  o = vec4(vec3(1.0, 0.93, 0.80) * a, 1.0);
}`;

export class LightShafts {
  constructor(gl, triVAO, caps) {
    this.gl = gl;
    this.vao = triVAO;
    this.prog = program(gl, VS, FS);
    this.u = uniforms(gl, this.prog, ['uSun', 'uAspect', 'uTime', 'uAmount', 'uRes']);
    this.rt = new FBO(gl, 2, 2, { hdr: !!caps.hdr });
    this.sunDir = [-0.62, 0.35, -0.70];
    this.amount = 1.0;
  }

  resize(w, h) {
    this.rt.resize(Math.max(1, w >> 1), Math.max(1, h >> 1));
  }

  /** 计算太阳屏幕 UV（太阳在画面外时把它拉到边框附近，保证光柱从正确方向穿进画面） */
  sunUV(camera, W, H) {
    const l = Math.hypot(...this.sunDir) || 1;
    const d = this.sunDir.map((v) => v / l);
    const p = [
      camera.pos[0] + d[0] * 120,
      camera.pos[1] + d[1] * 120,
      camera.pos[2] + d[2] * 120,
    ];
    const pr = camera.project(p, W, H);
    if (pr.behind) return null;
    let ux = pr.x / W;
    let uy = 1 - pr.y / H;
    // 把太阳限制在画面外圈 0.62 以内（保持方向）
    const dx = ux - 0.5, dy = uy - 0.5;
    const m = Math.max(Math.abs(dx), Math.abs(dy));
    if (m > 0.60) {
      const k = 0.60 / m;
      ux = 0.5 + dx * k;
      uy = 0.5 + dy * k;
    }
    return [ux, uy];
  }

  /** 渲染光束到半分辨率 RT，返回纹理 */
  render(camera, W, H, time, amount) {
    const gl = this.gl;
    const uv = this.sunUV(camera, W, H);
    if (!uv) return null;
    this.rt.bind();
    gl.useProgram(this.prog);
    gl.uniform2f(this.u.uSun, uv[0], uv[1]);
    gl.uniform1f(this.u.uAspect, W / H);
    gl.uniform1f(this.u.uTime, time);
    gl.uniform1f(this.u.uAmount, amount);
    gl.uniform2f(this.u.uRes, this.rt.w, this.rt.h);
    drawFullscreen(gl, this.vao);
    unbind(gl);
    return this.rt.tex;
  }
}
