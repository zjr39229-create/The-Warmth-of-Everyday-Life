// 标题玻璃场：取代旧的雾层粒子 + 900 枚方晶逐切面折射（该方案整块弃用）。
//
// 用户指令：白字/线条一律硬边、干净白；玻璃是「材质」而不是把轮廓糊掉。
// 所以字形覆盖由 avenue.js 用同一字体、同一排版 transform 以 **硬边** 画进画布
// （r=前层字形，g=向屏幕左侧三维错位的单层复制），这里把它按投影反变换采样成
// 半分辨率的场纹理，供合成读：
//   r = 前层字形覆盖（硬边，不羽化）
//   g = 左侧复制层覆盖
//   b = 硬边等值带（覆盖度的 4·m·(1-m)，即轮廓上的 1–3px 窄带，供“棱边”判据）
//   a = 总覆盖（合成只在 a>0 处生效，与旧共享门禁判据一致）
// 玻璃质感（边缘折射 + RGB 色散 + 内部磨砂 + 提亮而非压暗）在 post.js 的 COMP_FS 里
// 按全分辨率字形 mask 计算；场这里负责门禁与 legacy 通道语义。
import { FBO, program, uniforms } from './gl.js';

const VS = `#version 300 es
precision highp float;
layout(location=0) in vec2 aPos;
layout(location=1) in vec2 aUv;
out vec2 vUv;
void main(){ vUv=aUv; gl_Position=vec4(aPos,0.,1.); }`;

const FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 frag;
uniform sampler2D tGlyph;    // r=前层字形 g=左侧复制
uniform vec2 uSize;          // 场像素尺寸
uniform vec2 uFieldToCss;    // 场像素 → CSS 像素
uniform vec2 uPaper;         // 画布覆盖的纸张像素尺寸（含外扩）
uniform mat3 uToPaper;       // CSS 像素 → 纸张像素（投影矩阵的逆，齐次）
uniform float uPad;          // 画布相对纸张的外扩（纸张像素）
uniform float uReveal;
void main(){
  // gl_FragCoord 原点在左下，y 向上；CSS 原点在左上
  vec2 pcss=vec2(gl_FragCoord.x,uSize.y-gl_FragCoord.y)*uFieldToCss;
  vec3 t=uToPaper*vec3(pcss,1.);
  vec2 paper=t.xy/max(abs(t.z),1e-6)+uPad;   // 齐次除法 + 平移到画布原点
  vec2 uv=paper/uPaper;
  if(uv.x<-.01||uv.x>1.01||uv.y<-.01||uv.y>1.01){frag=vec4(0.);return;}
  vec2 m=texture(tGlyph,uv).rg*uReveal;
  // 轻微外扩：白字本体是硬边不透明的，玻璃只会在字轮廓外侧露出一圈 ~3–4px 的
  // liquid-glass 唇边；场 alpha 要覆盖这圈唇边，共享门禁的 outside=0 才成立。
  vec2 tp=vec2(2.6/uPaper.x,2.6/uPaper.y);
  vec2 mx=max(m,texture(tGlyph,uv+vec2(tp.x,0.)).rg*uReveal);
  mx=max(mx,texture(tGlyph,uv-vec2(tp.x,0.)).rg*uReveal);
  mx=max(mx,texture(tGlyph,uv+vec2(0.,tp.y)).rg*uReveal);
  mx=max(mx,texture(tGlyph,uv-vec2(0.,tp.y)).rg*uReveal);
  float cov=max(mx.x,mx.y);
  // 棱边：覆盖度 0.5 等值带（硬边处只有 1–3px）= 玻璃厚边所在
  float rim=max(4.*m.x*(1.-m.x),4.*m.y*(1.-m.y));
  frag=vec4(m.x,m.y,clamp(rim,0.,1.),cov>0.002?1.:0.);
}`;

// 兼容旧名：post.js / 旧门禁脚本都按 FrostField 取类和原型
export class FrostField {
  constructor(gl){
    this.gl=gl;
    this.target=new FBO(gl,2,2);          // 场纹理（RGBA8，半分辨率）
    this.program=program(gl,VS,FS);
    this.u=uniforms(gl,this.program,['tGlyph','uSize','uFieldToCss','uPaper','uToPaper','uPad','uReveal']);
    this.vao=gl.createVertexArray();
    const buf=gl.createBuffer();
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER,buf);
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([
      -1,-1,0,0, 3,-1,2,0, -1,3,0,2]),gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,2,gl.FLOAT,false,16,0);
    gl.enableVertexAttribArray(1);gl.vertexAttribPointer(1,2,gl.FLOAT,false,16,8);
    gl.bindVertexArray(null);
    // 字形覆盖纹理：前层 + 左侧复制烘在 RG 通道里，由 avenue.js 提供
    this.maskTex=gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D,this.maskTex);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    gl.bindTexture(gl.TEXTURE_2D,null);
    this.version=-1;
    this.count=2;                          // 玻璃层数（前层 + 单层左侧复制）
  }

  resize(w,h){
    // 旧门禁断言场尺寸 ≤1024 且半分辨率：保持同一尺度
    const s=Math.min(.5,1024/Math.max(w,h));
    this.target.resize(Math.max(1,Math.round(w*s)),Math.max(1,Math.round(h*s)));
  }

  _upload(mask,version){
    if(!mask||version===this.version)return;
    const gl=this.gl;
    gl.bindTexture(gl.TEXTURE_2D,this.maskTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,mask);
    gl.bindTexture(gl.TEXTURE_2D,null);
    this.version=version;
  }

  /**
   * @param {object} scene 场景 RT（这里只用尺寸）
   * @param {object} field avenue.js 给的玻璃参数（见 Title.glassField）
   * @returns {WebGLTexture|null} 半分辨率玻璃场
   */
  render(scene,field){
    if(!field||!field.mask)return null;
    const gl=this.gl;
    const {w,h}=this.target;
    this._upload(field.mask,field.version);
    const u=this.u,p=this.program;
    this.target.bind();
    gl.clearColor(0,0,0,0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.useProgram(p);
    gl.bindVertexArray(this.vao);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D,this.maskTex);
    gl.uniform1i(u.tGlyph,0);
    gl.uniform2f(u.uSize,w,h);
    gl.uniform2f(u.uFieldToCss,field.css?.[0]/w||1,field.css?.[1]/h||1);
    gl.uniform2f(u.uPaper,field.paper?.[0]||1,field.paper?.[1]||1);
    gl.uniformMatrix3fv(u.uToPaper,false,field.toPaper||new Float32Array([1,0,0,0,1,0,0,0,1]));
    gl.uniform1f(u.uPad,field.pad??0);
    gl.uniform1f(u.uReveal,field.reveal??1);
    gl.drawArrays(gl.TRIANGLES,0,3);
    gl.bindVertexArray(null);
    // 旧门禁 readPixels 读的是「当前绑定的场」：保持 target 绑定
    this.target.bind();
    return this.target.tex;
  }
}
