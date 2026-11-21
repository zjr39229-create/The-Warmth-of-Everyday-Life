// 点云渲染器：场景点云（identity model）与手机点云（uModel）共用同一套 16B 记录格式。
// 记录：xyz f32×3 | rgb u8×3 | packed u8（bit7=树叶，低7位=对数尺寸码）
// 手性：right = cross(fwd, UP) 由 Camera 提供（镜像修正后的基）。
import { program, uniforms } from './gl.js';

const VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in uvec4 aPacked;
layout(location=2) in float aRand;
uniform vec3 uEye,uRight,uUp,uFwd;
uniform mat4 uModel;
uniform float uFocal,uW,uH,uSizeMul,uDpr,uTime,uDrift,uWind,uDebug;
uniform float uFogOn,uFogDist,uFogMax,uDissolve;
uniform float uSizeScale;
uniform float uDetail;
uniform float uDotRatio;
// 鼠标扰动：每槽 (屏幕px x, 屏幕px y, 半径px, 年龄s) + 振幅 + 划动方向；只在标题阶段传入
uniform vec4 uPokes[6];
uniform float uPokeAmp[6];
uniform vec2 uPokeDir[6];
uniform int uPokeCount;
out vec3 vCol;
out float vFog;
out float vFade;
const float LNLO = -7.824046, LNSC = 5.703782;
void main(){
  vec3 p = (uModel * vec4(aPos, 1.0)).xyz;
  vec3 col = vec3(aPacked.rgb) / 255.0;
  uint pak = aPacked.a;
  bool foliage = (pak & 128u) != 0u;
  if (uDebug > 0.5 && foliage) col = vec3(1.0, 0.0, 1.0);
  float t = float(pak & 127u) / 126.0;
  float scale = exp(LNLO + t * LNSC);
  float ph = fract(sin(dot(aPos, vec3(12.9898, 78.233, 37.719))) * 43758.5453) * 6.2831;
  // 全局微漂移（点云呼吸）
  p += uDrift * 0.010 * vec3(sin(uTime * 0.7 + ph), sin(uTime * 0.9 + ph * 1.7) * 0.6, sin(uTime * 1.1 + ph * 2.3));
  float ochre = smoothstep(.015,.095,col.g-col.b) * smoothstep(.53,.78,col.g/max(col.r,.01));
  float leaf = smoothstep(.92,2.05,p.y) * max(.8*float(foliage),ochre) * (1.-smoothstep(.060,.115,scale));
  if (leaf*uWind > .001) {
    float front = dot(p.xz,vec2(.86,.50));
    float wave = sin(front*1.35-uTime*1.72+ph*.09);
    float gust = leaf * (.10 + .90*pow(.5+.5*sin(front*.55-uTime*.78),4.));
    p.xz += uWind * 0.045 * wave * gust * vec2(0.55, 0.83);
    p.y  += uWind * 0.022 * wave * gust;
  }
  // 手机粒子溶解：整体上飘 + 向外散开，尺寸衰减
  float fade = 1.0;
  if (uDissolve > 0.0) {
    float d = uDissolve;
    vec3 dir = normalize(vec3(sin(aRand * 6.2831) * 0.8, 1.0, cos(aRand * 6.2831 * 1.7) * 0.6));
    p += dir * (d * 0.70) * (0.35 + aRand * 0.65);
    p.y += d * d * 0.25;
    fade = clamp(1.0 - d * 1.05, 0.0, 1.0);
    scale *= (1.0 - d * 0.80);
  }
  vec3 q = p - uEye;
  float z = dot(q, uFwd);
  if (z <= 0.05) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
  vec2 scr = vec2(uFocal * dot(q, uRight) / z, uFocal * dot(q, uUp) / z);
  gl_Position = vec4(scr.x / (uW * 0.5), scr.y / (uH * 0.5), clamp((z - 0.10) / 239.9 * 2.0 - 1.0, -1.0, 1.0), 1.0);
  // 点径规则（与 act2 统一的"道具清晰度"算法）：
  //   uDotRatio > 0  → 上界 = 屏幕投影间距 × dotRatio（远近距离都不糊，手机/充电宝 1.35）
  //   uDotRatio = 0  → 整场景旧规则（clamp(2.6×投影, 1, 8)），第三幕街景继续用
  float projSpan = uFocal * scale / z;
  float sizePx;
  if (uDotRatio > 0.0) {
    sizePx = clamp(projSpan * 3.0, projSpan * 1.1, projSpan * uDotRatio);
  } else {
    sizePx = clamp(uFocal * scale * 2.6 / z, 1.0, 8.0);
    sizePx *= mix(1.0,mix(.88,1.02,smoothstep(2.5,7.5,z)),uDetail);
  }
  gl_PointSize = sizePx * uSizeMul * uDpr * uSizeScale;
  // 鼠标扰动：只把光标划过的一小片叶子朝划动方向"拉扯"一下，快速阻尼回位。
  // 半径很窄（约 46 CSS px），远处与静止处不受影响；风场继续叠加。
  if (uPokeCount > 0) {
    vec2 sp = vec2(uW * 0.5 + scr.x, uH * 0.5 - scr.y);
    float loose = mix(0.10, 1.0, float(foliage));
    vec2 push = vec2(0.0);
    float swell = 0.0;
    for (int i = 0; i < 6; i++) {
      if (i >= uPokeCount) break;
      vec4 pk = uPokes[i];
      vec2 d = sp - pk.xy;
      float dist = length(d);
      float fall = exp(-dist * dist / (2.0 * pk.z * pk.z));
      if (fall < 0.004) continue;
      float env = exp(-pk.w * 3.4);
      // 回摆：先被带走、再弹回原位并越过一点，约 0.9 s 归零
      float osc = cos(pk.w * 12.0 + ph * 0.7);
      vec2 drag = uPokeDir[i];
      vec2 inward = dist > 0.5 ? -d / dist : vec2(0.0);
      vec2 pull = drag * 0.82 + inward * 0.32;
      float pl = length(pull);
      pull = pl > 1e-4 ? pull / pl : drag;
      float a = uPokeAmp[i] * fall * env * osc * loose;
      push += pull * a * 42.0;
      swell += abs(a);
    }
    gl_Position.xy += push * 2.0 / vec2(uW, uH);
    gl_PointSize *= clamp(1.0 + 0.22 * swell, 0.6, 1.5);
  }
  vCol = col;
  vFog = uFogOn * clamp((1.0 - exp(-z / uFogDist)) * 1.25, 0.0, uFogMax);
  vFade = fade;
}`;

const FS = `#version 300 es
precision highp float;
in vec3 vCol;
in float vFog;
in float vFade;
uniform vec3 uFogColor;
uniform float uNearContrast, uNearSat, uDebug;
out vec4 o;
const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
void main(){
  if (vFade <= 0.001) discard;
  vec3 c = vCol;
  // 大气散射：远 → 变淡/变亮/偏冷
  c = mix(c, uFogColor, vFog);
  // 近景对比回收（lead：10–15%），雾权重越低越强
  float near = 1.0 - vFog;
  c = c + (c - 0.5) * uNearContrast * near;
  float l = dot(c, LUMA);
  c = mix(vec3(l), c, 1.0 + uNearSat * near);
  o = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

export class PointCloud {
  /**
   * @param {WebGL2RenderingContext} gl
   * @param {{buffer:ArrayBuffer, count:number, rand?:Float32Array, isPhone?:boolean}} opts
   */
  constructor(gl, opts) {
    this.gl = gl;
    this.count = opts.count;
    this.isPhone = !!opts.isPhone;
    this.vao = gl.createVertexArray();
    this.buf = gl.createBuffer();
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.bufferData(gl.ARRAY_BUFFER, opts.buffer, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 16, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribIPointer(1, 4, gl.UNSIGNED_BYTE, 16, 12);
    if (this.isPhone && opts.rand) {
      this.randBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.randBuf);
      gl.bufferData(gl.ARRAY_BUFFER, opts.rand, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 0, 0);
    } else {
      gl.disableVertexAttribArray(2);
      gl.vertexAttrib1f(2, 0.5);
    }
    gl.bindVertexArray(null);
    this.prog = null;
  }

  static createProgram(gl) {
    // 延迟到第一个点云实例（只编译一次）
    if (PointCloud._prog) return PointCloud._prog;
    const p = program(gl, VS, FS);
    const u = uniforms(gl, p, [
      'uEye', 'uRight', 'uUp', 'uFwd', 'uModel', 'uFocal', 'uW', 'uH',
      'uSizeMul', 'uDpr', 'uTime', 'uDrift', 'uWind', 'uDebug',
      'uFogOn', 'uFogDist', 'uFogMax', 'uFogColor', 'uNearContrast', 'uNearSat',
      'uDissolve', 'uSizeScale', 'uDotRatio', 'uDetail', 'uPokes', 'uPokeAmp', 'uPokeDir', 'uPokeCount',
    ]);
    PointCloud._prog = p;
    PointCloud._u = u;
    return p;
  }

  draw(pass) {
    const gl = this.gl;
    const p = PointCloud.createProgram(gl);
    const u = PointCloud._u;
    gl.useProgram(p);
    const { camera, W, H, look, time, dpr, sizeMul, fogOn } = pass;
    const { right, up, fwd } = camera.basis();
    const focal = camera.focal(H);
    gl.uniform3fv(u.uEye, camera.pos);
    gl.uniform3fv(u.uRight, right);
    gl.uniform3fv(u.uUp, up);
    gl.uniform3fv(u.uFwd, fwd);
    gl.uniform1f(u.uFocal, focal);
    gl.uniform1f(u.uW, W);
    gl.uniform1f(u.uH, H);
    gl.uniform1f(u.uSizeMul, sizeMul);
    gl.uniform1f(u.uDpr, dpr);
    gl.uniform1f(u.uTime, time);
    gl.uniform1f(u.uDrift, pass.drift ?? 1);
    gl.uniform1f(u.uWind, pass.wind ?? 1.5);
    gl.uniform1f(u.uDebug, 0);
    gl.uniform1f(u.uFogOn, fogOn ? 1 : 0);
    gl.uniform1f(u.uFogDist, look.fogDist);
    gl.uniform1f(u.uFogMax, look.fogMax);
    gl.uniform3fv(u.uFogColor, look.fogColor);
    gl.uniform1f(u.uNearContrast, look.nearContrast);
    gl.uniform1f(u.uNearSat, look.nearSat);
    gl.uniformMatrix4fv(u.uModel, false, pass.model || IDENTITY);
    gl.uniform1f(u.uDissolve, pass.dissolve || 0);
    gl.uniform1f(u.uSizeScale, pass.sizeScale ?? 1);
    gl.uniform1f(u.uDetail, this.isPhone ? 0 : (pass.detail ?? 1));
    gl.uniform1f(u.uDotRatio, pass.dotRatio ?? 0);
    // 扰动槽位：没有扰动时把数量设为 0，VS 里整段跳过（道具/手机不吃）
    const poke = pass.pokes;
    if (poke && poke.n > 0) {
      gl.uniform4fv(u.uPokes, poke.xyra);
      gl.uniform1fv(u.uPokeAmp, poke.amp);
      gl.uniform2fv(u.uPokeDir, poke.dir);
      gl.uniform1i(u.uPokeCount, poke.n | 0);
    } else {
      gl.uniform1i(u.uPokeCount, 0);
    }
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.POINTS, 0, this.count);
    gl.bindVertexArray(null);
  }
}

const IDENTITY = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

// 由 points.bin 的 ArrayBuffer 解码（零拷贝视图）→ {buffer, count}
export function decodePoints(buf) {
  return { buffer: buf, count: Math.floor(buf.byteLength / 16) };
}

// 供手机点云生成用：世界尺寸(m) → 7bit 尺寸码
export function sizeToCode(sizeM) {
  const t = (Math.log(Math.max(0.0004, sizeM)) - Math.log(0.0004)) / Math.log(0.12 / 0.0004);
  return Math.max(1, Math.min(127, Math.round(t * 126)));
}

