// 标题玻璃场（SDF 版）。取代旧的雾层粒子 + 900 枚方晶逐切面折射。
//
// avenue.js 用同一字体/同一排版 transform 以硬边把字形覆盖画进画布，并烘焙一张
// 8SSEDT 有符号距离场（tSdf：R=距离 ±16 paper px，G/B=paper 空间梯度）。
// 这里把覆盖按各自的投影反变换采样成半分辨率的场纹理，供合成做门禁与 legacy 通道：
//   r = 前层字形覆盖（硬边 + 2.6 paper px 外扩，让 1–2px 玻璃唇边落在门禁内）
//   g = 左侧三维副本覆盖（用副本自己的单应 uToPaperCopy 采样同一张覆盖）
//   b = 棱边（覆盖 0.5 等值带）
//   a = 总覆盖门禁（前层 ∪ 副本）
// 玻璃材质（倒角/折射/色散/高光/rim）在 post.js 的 COMP_FS 里按 SDF 计算。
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
uniform sampler2D tGlyph;
uniform vec2 uSize;          // 场像素尺寸
uniform vec2 uFieldToCss;    // 场像素 → CSS 像素
uniform vec2 uPaper;         // 画布覆盖的纸张像素尺寸（含外扩）
uniform mat3 uToPaper;       // CSS 像素 → 纸张像素（前层，齐次）
uniform mat3 uToPaperCopy;   // CSS 像素 → 纸张像素（左侧三维副本）
uniform float uPad;
uniform float uReveal;

vec2 paperOf(mat3 M, vec2 pcss){
  vec3 t=M*vec3(pcss,1.);
  return t.xy/max(abs(t.z),1e-6);
}
float covAt(vec2 guv){
  if(guv.x<-.01||guv.x>1.01||guv.y<-.01||guv.y>1.01)return 0.;
  return texture(tGlyph,guv).r*uReveal;
}
void main(){
  vec2 pcss=vec2(gl_FragCoord.x,uSize.y-gl_FragCoord.y)*uFieldToCss;
  vec2 g1=(paperOf(uToPaper,pcss)+uPad)/uPaper;
  vec2 g2=(paperOf(uToPaperCopy,pcss)+uPad)/uPaper;
  // 外扩 2.6 paper px：玻璃唇边/rim 只会在轮廓外 1–2px，门禁要包住它
  vec2 tp=vec2(2.6/uPaper.x,2.6/uPaper.y);
  float m1=covAt(g1+vec2(tp.x,0.)),m2=covAt(g1-vec2(tp.x,0.));
  float m3=covAt(g1+vec2(0.,tp.y)),m4=covAt(g1-vec2(0.,tp.y));
  float front=max(covAt(g1),max(max(m1,m2),max(m3,m4)));
  float c1=covAt(g2+vec2(tp.x,0.)),c2=covAt(g2-vec2(tp.x,0.));
  float c3=covAt(g2+vec2(0.,tp.y)),c4=covAt(g2-vec2(0.,tp.y));
  float copy=max(covAt(g2),max(max(c1,c2),max(c3,c4)));
  float gate=max(front,copy);
  float rim=max(4.*front*(1.-front),4.*copy*(1.-copy));
  // alpha 带上 reveal（0→1），让玻璃层随书写结束平滑浮现；合成端按 gate.a 加权
  frag=vec4(front,copy,clamp(rim,0.,1.),clamp(gate,0.,1.));
}`;

// 兼容旧名：post.js / 旧门禁脚本都按 FrostField 取类和原型
export class FrostField {
  constructor(gl){
    this.gl=gl;
    this.target=new FBO(gl,2,2);          // 场纹理（RGBA8，半分辨率）
    this.program=program(gl,VS,FS);
    this.u=uniforms(gl,this.program,['tGlyph','uSize','uFieldToCss','uPaper',
      'uToPaper','uToPaperCopy','uPad','uReveal']);
    this.vao=gl.createVertexArray();
    const buf=gl.createBuffer();
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER,buf);
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([
      -1,-1,0,0, 3,-1,2,0, -1,3,0,2]),gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,2,gl.FLOAT,false,16,0);
    gl.enableVertexAttribArray(1);gl.vertexAttribPointer(1,2,gl.FLOAT,false,16,8);
    gl.bindVertexArray(null);
    this.maskTex=this._texture();
    this.sdfTex=this._texture();
    this.maskVersion=-1;this.sdfVersion=-1;
    this.count=2;                          // 玻璃层数（前层 + 左侧三维副本）
  }
  _texture(){
    const gl=this.gl,tex=gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D,tex);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    gl.bindTexture(gl.TEXTURE_2D,null);
    return tex;
  }
  resize(w,h){
    // 旧门禁断言场尺寸 ≤1024 且半分辨率：保持同一尺度
    const s=Math.min(.5,1024/Math.max(w,h));
    this.target.resize(Math.max(1,Math.round(w*s)),Math.max(1,Math.round(h*s)));
  }
  _upload(tex,canvas,version,last){
    if(!canvas||version===last)return last;
    const gl=this.gl;
    gl.bindTexture(gl.TEXTURE_2D,tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,canvas);
    gl.bindTexture(gl.TEXTURE_2D,null);
    return version;
  }
  render(scene,field){
    if(!field||!field.mask)return null;
    const gl=this.gl;
    const {w,h}=this.target;
    this.maskVersion=this._upload(this.maskTex,field.mask,field.maskVersion,this.maskVersion);
    this.sdfVersion=this._upload(this.sdfTex,field.sdf,field.sdfVersion,this.sdfVersion);
    const u=this.u,p=this.program,ident=new Float32Array([1,0,0,0,1,0,0,0,1]);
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
    gl.uniformMatrix3fv(u.uToPaper,false,field.toPaper||ident);
    gl.uniformMatrix3fv(u.uToPaperCopy,false,field.toPaperCopy||field.toPaper||ident);
    gl.uniform1f(u.uPad,field.pad??0);
    gl.uniform1f(u.uReveal,field.reveal??1);
    gl.drawArrays(gl.TRIANGLES,0,3);
    gl.bindVertexArray(null);
    // 旧门禁 readPixels 读的是「当前绑定的场」：保持 target 绑定
    this.target.bind();
    return this.target.tex;
  }
}
