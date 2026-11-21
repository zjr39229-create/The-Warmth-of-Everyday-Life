// 标题玻璃场：取代旧的雾层粒子 + 900 枚方晶逐切面折射（该方案整块弃用）。
//
// 现在的做法来自用户指令 A：「将字形向后复制一份，把字体渲染成立体的折射玻璃」。
// avenue.js 在 DOM 里用同一套字形（同一字体/同一排版 transform）把三层覆盖画进一张
// 画布（r=前层字形，g=向后复制的两层字形——各自大模糊 + 缩小 + 向消失点错位），
// 这里把它按投影反变换采样到半分辨率的场纹理里，供合成做全分辨率街景的折射/磨砂：
//   r = 前层玻璃体覆盖（字形本体）
//   g = 后层复制字形的合成覆盖（多层玻璃的透明质感）
//   b = 玻璃棱边（silhouette 附近的硬边高光/暗边，撑起“立体”切面）
//   a = 总覆盖（合成只在 a>0 的像素上生效，与旧共享门禁判据一致）
// 折射方向不占通道：合成用 uGlassVp（世界竖面的消失点）逐像素推出。
//
// 场纹理沿用旧布局尺度（≤1024、半分辨率），旧门禁按 alpha 判「只允许场内像素变化」。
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
uniform sampler2D tGlyph;    // r=前层字形 g=后层复制 b=预留
uniform vec2 uSize;          // 场像素尺寸
uniform vec2 uFieldToCss;    // 场像素 → CSS 像素
uniform vec2 uPaper;         // 画布覆盖的纸张像素尺寸（含外扩）
uniform mat3 uToPaper;       // CSS 像素 → 纸张像素（投影矩阵的逆，齐次）
uniform float uPad;          // 画布相对纸张的外扩（纸张像素）
uniform float uReveal, uGhostGain, uRimGain;
void main(){
  // gl_FragCoord 原点在左下，y 向上；CSS 原点在左上
  vec2 pcss=vec2(gl_FragCoord.x,uSize.y-gl_FragCoord.y)*uFieldToCss;
  vec3 t=uToPaper*vec3(pcss,1.);
  vec2 paper=t.xy/max(abs(t.z),1e-6)+uPad;   // 齐次除法 + 平移到画布原点
  vec2 uv=paper/uPaper;
  // 越界不采样（CLAMP 会把字形拖到画面外）
  if(uv.x<-.01||uv.x>1.01||uv.y<-.01||uv.y>1.01){frag=vec4(0.);return;}
  vec3 m=texture(tGlyph,uv).rgb;
  float front=m.r*uReveal;
  float ghost=m.g*uReveal*uGhostGain;
  // 棱边：覆盖度的 0.5 等值带 = 字形 silhouette（含各复制层的轮廓）
  float rim=4.*front*(1.-front)+2.*ghost*(1.-ghost)*uRimGain;
  float cov=max(front,ghost);
  frag=vec4(front,ghost,clamp(rim,0.,1.),smoothstep(.002,.020,cov));
}`;

// 兼容旧名：post.js / 旧门禁脚本都按 FrostField 取类和原型
export class FrostField {
  constructor(gl){
    this.gl=gl;
    this.target=new FBO(gl,2,2);          // 场纹理（RGBA8，半分辨率）
    this.program=program(gl,VS,FS);
    this.u=uniforms(gl,this.program,['tGlyph','uSize','uFieldToCss','uPaper','uToPaper','uPad',
      'uReveal','uGhostGain','uRimGain']);
    this.vao=gl.createVertexArray();
    const buf=gl.createBuffer();
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER,buf);
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([
      -1,-1,0,0, 3,-1,2,0, -1,3,0,2]),gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,2,gl.FLOAT,false,16,0);
    gl.enableVertexAttribArray(1);gl.vertexAttribPointer(1,2,gl.FLOAT,false,16,8);
    gl.bindVertexArray(null);
    // 字形覆盖纹理：三层拷贝烘在 RGB 通道里，由 avenue.js 逐帧提供
    this.maskTex=gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D,this.maskTex);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    gl.bindTexture(gl.TEXTURE_2D,null);
    this.version=-1;
    this.count=0;                          // 玻璃层数（= 字形向后复制的层数 + 前层）
    this.layers=0;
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
   * @param {object} field avenue.js 给的玻璃参数（见 Title.update）
   * @returns {WebGLTexture|null} 半分辨率玻璃场
   */
  render(scene,field){
    if(!field||!field.mask)return null;
    const gl=this.gl;
    const {w,h}=this.target;
    this._upload(field.mask,field.version);
    this.count=3;                       // 前层 + 两层向后复制（门禁读的实例数）
    this.layers=2;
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
    gl.uniform1f(u.uGhostGain,field.ghostGain??1);
    gl.uniform1f(u.uRimGain,field.rimGain??1);
    gl.drawArrays(gl.TRIANGLES,0,3);
    gl.bindVertexArray(null);
    // 旧门禁 readPixels 读的是「当前绑定的场」：保持 target 绑定
    this.target.bind();
    return this.target.tex;
  }
}
