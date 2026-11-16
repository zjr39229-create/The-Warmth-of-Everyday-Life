// 裸 WebGL2 小工具层：程序编译 / FBO（颜色 + 深度纹理）/ 全屏三角 / 能力探测。
const ls = (gl, sh) => {
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh) || '';
    throw new Error('shader compile: ' + log);
  }
};

export function makeGL(canvas) {
  const gl = canvas.getContext('webgl2', {
    antialias: false, alpha: false, depth: true, stencil: false,
    dither: false, desynchronized: true, powerPreference: 'high-performance',
    preserveDrawingBuffer: false,
  });
  if (!gl) throw new Error('WebGL2 不可用');
  const caps = {
    colorFloat: !!gl.getExtension('EXT_color_buffer_float'),
    colorHalf: !!gl.getExtension('EXT_color_buffer_half_float'),
    floatBlend: !!gl.getExtension('EXT_float_blend'),
    pointSize: gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE),
    maxTex: gl.getParameter(gl.MAX_TEXTURE_SIZE),
  };
  caps.hdr = caps.colorFloat || caps.colorHalf;
  return { gl, caps };
}

export function compile(gl, type, src) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  ls(gl, sh);
  return sh;
}

export function program(gl, vsSrc, fsSrc) {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vsSrc));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fsSrc));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    throw new Error('program link: ' + (gl.getProgramInfoLog(p) || ''));
  }
  return p;
}

export function uniforms(gl, prog, names) {
  const u = {};
  for (const n of names) u[n] = gl.getUniformLocation(prog, n);
  return u;
}

/** 全屏三角（覆盖 [-1,1]²，uv 0..1） */
export function fullscreenTriVAO(gl) {
  const vao = gl.createVertexArray();
  const buf = gl.createBuffer();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  // position(x,y) + uv
  const data = new Float32Array([
    -1, -1, 0, 0,
    3, -1, 2, 0,
    -1, 3, 0, 2,
  ]);
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 16, 0);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 16, 8);
  gl.bindVertexArray(null);
  return vao;
}

export function drawFullscreen(gl, vao) {
  gl.bindVertexArray(vao);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.bindVertexArray(null);
}

const TEX_FILTER = (gl) => gl.LINEAR;

export class FBO {
  /**
   * @param {WebGL2RenderingContext} gl
   * @param {number} w @param {number} h
   * @param {{hdr?:boolean, depth?:boolean}} opts
   */
  constructor(gl, w, h, opts = {}) {
    this.gl = gl;
    this.hdr = !!opts.hdr;
    this.hasDepth = !!opts.depth;
    this.fb = gl.createFramebuffer();
    this.tex = gl.createTexture();
    this.depthTex = null;
    this.w = 0;
    this.h = 0;
    this.resize(w, h);
  }

  resize(w, h) {
    const gl = this.gl;
    w = Math.max(1, Math.floor(w));
    h = Math.max(1, Math.floor(h));
    if (w === this.w && h === this.h) return;
    this.w = w; this.h = h;
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, this.hdr ? gl.RGBA16F : gl.RGBA8, w, h, 0,
      gl.RGBA, this.hdr ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, TEX_FILTER(gl));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, TEX_FILTER(gl));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (this.hasDepth) {
      if (!this.depthTex) this.depthTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.depthTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, w, h, 0,
        gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.tex, 0);
    if (this.hasDepth) {
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.depthTex, 0);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  bind() {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb);
    gl.viewport(0, 0, this.w, this.h);
  }

  dispose() {
    const gl = this.gl;
    gl.deleteFramebuffer(this.fb);
    gl.deleteTexture(this.tex);
    if (this.depthTex) gl.deleteTexture(this.depthTex);
  }
}

export function unbind(gl) {
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
}
