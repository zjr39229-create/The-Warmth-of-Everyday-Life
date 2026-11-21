import { FBO, program, uniforms } from './gl.js';

// 两层场、两张半分辨率纹理：
//  · this.target 沿用旧编码（rg=流向, b=晶体质量, a=光学深度），供合成做低频
//    柔化/吸收，也供共享门禁按 alpha 遮挡判据读取，布局不改。
//  · this.crystal 是新晶体场（rg=逐颗/逐切面折射方向, b=镜面闪烁, a=覆盖），
//    只画 900 枚方晶；合成用它做全分辨率街景的有方向位移与颗粒闪烁。
// Both sizes follow the same bank in world space. The coarse particles
// carry the mist and the smaller crystalline cuts carry sharp refraction.
function seeds() {
  const data=[];
  let state=0x1eaf03;
  const random=()=>{
    state=(Math.imul(state,1664525)+1013904223)>>>0;
    return state/4294967296;
  };
  function layer(cols,rows,crystal) {
    for(let i=0;i<cols;i++)for(let j=0;j<rows;j++){
      const t=(i+random())/cols, v=2*(j+random())/rows-1;
      data.push(t*(.64+.36*t),v,random()-.5,random(),random(),random(),crystal);
    }
  }
  layer(42,9,0);
  layer(90,10,1);
  return new Float32Array(data);
}
const MIST_COUNT=42*9;

const VS=`#version 300 es
precision highp float;
layout(location=0) in vec2 aCorner;
layout(location=1) in vec3 aSite;
layout(location=2) in vec4 aMaterial;
uniform vec3 uOrigin,uAlong,uHeight,uThickness,uEye,uRight,uUp,uFwd;
uniform vec2 uSize;
uniform float uFocal,uAge,uScale,uLift;
out vec2 vLocal;
flat out float vDensity,vCrystal,vDepth;
flat out vec2 vFlow;
void main(){
  vCrystal=aMaterial.w;
  float u=aSite.x,v=aSite.y,z=aSite.z+.27*(vCrystal-.44),seed=aMaterial.z;
  float fold=sin(9.*u+3.1*v+2.*z-.22*uAge);
  float taper=(1.-.19*u)*(1.-smoothstep(.72,1.04,u));
  vec3 p=uOrigin+u*uAlong+uHeight*(v*taper+.10*fold+.040*sin(u*19.+.13*uAge));
  p+=uThickness*(z*(1.-.45*u)+.22*fold);
  p.y+=uLift;
  vec3 q=p-uEye;
  vDepth=dot(q,uFwd);
  if(vDepth<=.05){gl_Position=vec4(2.,2.,0.,1.);return;}
  vec2 haze=vec2(.45+.34*aMaterial.x,.20+.21*aMaterial.y)*uScale;
  vec2 cut=vec2(.018+.068*aMaterial.x*aMaterial.x,.014+.044*aMaterial.y);
  vec2 radius=clamp(mix(haze,cut,vCrystal)*(1.-.19*u)*uFocal/vDepth,vec2(.65),vec2(uSize.y*.22));
  vec2 offset=aCorner*radius;
  offset.y+=offset.x*(.13*fold-.08)*(1.-vCrystal);
  vLocal=aCorner;
  vec2 pixel=uFocal*vec2(dot(q,uRight),dot(q,uUp))/vDepth+offset;
  gl_Position=vec4(pixel*2./uSize,0.,1.);
  float hem=1.-smoothstep(.46,1.1,abs(v+.12*fold));
  float ends=smoothstep(0.,.075,u)*(1.-smoothstep(.76,1.,u));
  float wisp=.35+.65*smoothstep(-.65,.85,cos(6.7*v-8.*u+1.35*z+.95*fold));
  float reveal=smoothstep(-.08,1.18,uAge-.63*u-.15*seed);
  vDensity=hem*ends*reveal*mix(wisp*(.68+.41*aMaterial.x),.65+.74*aMaterial.x,vCrystal);
  vec2 drift=vec2(.58*fold,.30*cos(6.*u+3.*v+.17*uAge));
  vFlow=mix(drift,vec2(cos(6.283185*seed),sin(6.283185*seed)),vCrystal)*clamp(5.*uScale/vDepth,.27,1.);
}`;

const FS=`#version 300 es
precision highp float;
uniform sampler2D tDepth;
uniform vec2 uSize;
in vec2 vLocal;
flat in float vDensity,vCrystal,vDepth;
flat in vec2 vFlow;
out vec4 frag;
void main(){
  float bell=max(0.,1.-dot(vLocal,vLocal));
  vec2 edges=clamp((1.-abs(vLocal))/max(fwidth(vLocal),vec2(.001)),0.,1.);
  float tau=vDensity*mix(bell*bell,edges.x*edges.y,vCrystal);
  if(tau<.014)discard;
  vec2 uv=gl_FragCoord.xy/uSize;
  // This scan has unreliable individual leaf depths. Only a continuous,
  // close foreground patch can occlude the installation.
  float limit=(min(1.35,vDepth-.12)-.16)/239.9;
  if(texture(tDepth,uv).r<limit){
    vec2 d=.008*uSize.y/uSize;
    float front=max(texture(tDepth,uv+d).r,texture(tDepth,uv-d).r);
    front=max(front,max(texture(tDepth,uv+vec2(d.x,-d.y)).r,texture(tDepth,uv+vec2(-d.x,d.y)).r));
    if(front<limit)discard;
  }
  // Sum flow, crystal mass and optical depth. Read the street once per
  // affected output pixel at resolve, irrespective of particle overdraw.
  frag=vec4(.5+.5*vFlow,vCrystal,1.)*(tau/6.);
}`;

// 晶体实例：位置/尺寸复刻雾场里同一批方晶，再加光标扰动的屏幕空间位移。
const CRYSTAL_VS=`#version 300 es
precision highp float;
layout(location=0) in vec2 aCorner;
layout(location=1) in vec3 aSite;
layout(location=2) in vec4 aMaterial;
uniform vec3 uOrigin,uAlong,uHeight,uThickness,uEye,uRight,uUp,uFwd;
uniform vec2 uSize;
uniform float uFocal,uAge,uLift;
uniform int uPokeN;
uniform vec4 uPokes[6];
uniform float uPokeAmp[6];
out vec2 vLocal;
flat out float vSeed,vDepth,vDensity,vBoost;
float hs(float x){return fract(sin(x*127.1)*43758.5453);}
void main(){
  float u=aSite.x,v=aSite.y,z=aSite.z+.27*(1.-.44),seed=aMaterial.z;
  float fold=sin(9.*u+3.1*v+2.*z-.22*uAge);
  float taper=(1.-.19*u)*(1.-smoothstep(.72,1.04,u));
  vec3 p=uOrigin+u*uAlong+uHeight*(v*taper+.10*fold+.040*sin(u*19.+.13*uAge));
  p+=uThickness*(z*(1.-.45*u)+.22*fold);
  p.y+=uLift;
  vec3 q=p-uEye;
  vDepth=dot(q,uFwd);
  if(vDepth<=.05){gl_Position=vec4(2.,2.,0.,1.);return;}
  vec2 cut=vec2(.018+.068*aMaterial.x*aMaterial.x,.014+.044*aMaterial.y)*.84;
  // 逐颗尺寸差（偏小为主，最大仍落在雾场里同一颗方晶的覆盖内 → 门禁 outside=0 不变）
  cut*=mix(.62,1.18,hs(seed*53.1+7.7));
  vec2 radius=clamp(cut*(1.-.19*u)*uFocal/vDepth,vec2(.5),vec2(uSize.y*.2));
  vec2 pixel=uFocal*vec2(dot(q,uRight),dot(q,uUp))/vDepth;
  // 光标扰动：屏幕空间高斯 → 晶体被推开（比雾硬）+ 短暂提亮。
  float boost=0.;
  if(uPokeN>0){
    vec2 push=vec2(0.);
    for(int i=0;i<6;i++){
      if(i>=uPokeN)break;
      vec4 hit=uPokes[i];
      vec2 dv=pixel-hit.xy;
      float g=exp(-dot(dv,dv)/max(hit.z*hit.z,1.));
      float age=hit.w;
      float damp=exp(-age*1.25)*(1.-exp(-age*16.));
      float ring=.5+.5*sin(age*15.+float(i)*2.4);
      float k=g*damp*uPokeAmp[i];
      push+=normalize(dv+vec2(1e-4))*k*(.55+.65*ring);
      boost+=k;
    }
    pixel+=push*18.;
    radius*=1.+.25*min(boost,1.5);
  }
  vLocal=aCorner;
  gl_Position=vec4((pixel+aCorner*radius)*2./uSize,0.,1.);
  // 与雾场同源的密度/覆盖语义（近景遮挡与影响范围判据一致）
  float hem=1.-smoothstep(.46,1.1,abs(v+.12*fold));
  float ends=smoothstep(0.,.075,u)*(1.-smoothstep(.76,1.,u));
  float reveal=smoothstep(-.08,1.18,uAge-.63*u-.15*seed);
  vDensity=hem*ends*reveal*(.65+.74*aMaterial.x);
  vSeed=seed;
  vBoost=min(boost*1.6,1.5);
}`;

const CRYSTAL_FS=`#version 300 es
precision highp float;
uniform sampler2D tDepth;
uniform vec2 uSize;
uniform float uFocal,uAge;
uniform vec3 uRight,uUp,uFwd,uSun;
in vec2 vLocal;
flat in float vSeed,vDepth,vDensity,vBoost;
out vec4 frag;
float h21(vec2 p){vec3 p3=fract(vec3(p.xyx)*.1031);p3+=dot(p3,p3.yzx+33.33);return fract((p3.x+p3.y)*p3.z);}
void main(){
  // 六边切面轮廓（iq 六边形 SDF），边缘按 fwidth 抗锯齿。
  float a=vSeed*6.283185;
  vec2 q=mat2(cos(a),-sin(a),sin(a),cos(a))*vLocal;
  q=abs(q);
  const vec2 k=vec2(-.8660254,.5);
  q-=2.*min(dot(k,q),0.)*k;
  q-=vec2(clamp(q.x,-.57735,.57735),1.);
  float d=length(q)*sign(q.y);
  float w=fwidth(d)*3.0+.008;   // 外轮廓保留软边
  float cov=1.-smoothstep(-w,w,d);
  // 与雾场完全相同的密度门槛与近景遮挡判据：晶体影响到的像素一定落在
  // 雾场 alpha 的覆盖内，共享门禁的 outside 判据不受影响。
  vec2 edges=clamp((1.-abs(vLocal))/max(fwidth(vLocal),vec2(.001)),0.,1.);
  float tau=vDensity*edges.x*edges.y;
  if(cov<.02||tau<.014)discard;
  vec2 uv=gl_FragCoord.xy/uSize;
  float limit=(min(1.35,vDepth-.12)-.16)/239.9;
  if(texture(tDepth,uv).r<limit){
    vec2 dd=.008*uSize.y/uSize;
    float front=max(texture(tDepth,uv+dd).r,texture(tDepth,uv-dd).r);
    front=max(front,max(texture(tDepth,uv+vec2(dd.x,-dd.y)).r,texture(tDepth,uv+vec2(-dd.x,dd.y)).r));
    if(front<limit)discard;
  }
  // 每颗晶体内部再切 2–3 格硬切面：明暗、折射方向、镜面法线都逐格不同。
  float cells=2.+floor(h21(vec2(vSeed*3.1,vSeed*7.7))*2.0);
  vec2 fp=(vLocal*.5+.5)*cells;
  vec2 cf=floor(fp);
  vec2 fwid=fwidth(fp);
  vec2 fd=min(fract(fp),1.-fract(fp))/max(fwid,vec2(1e-3));
  float facetEdge=1.-smoothstep(0.,2.0,min(fd.x,fd.y));   // 切面之间的细亮/暗边
  float h1=h21(cf+vSeed*37.1),h2=h21(cf+vSeed*91.7+13.3),h3=h21(cf+vSeed*57.3+5.1);
  vec2 ndc=gl_FragCoord.xy/uSize*2.-1.;
  float tanHalf=uSize.y/(2.*uFocal);
  vec3 V=normalize(vec3(ndc.x*uSize.x/uSize.y*tanHalf,ndc.y*tanHalf,-1.));
  // 切面朝向差异拉大：相邻切面法线倾角明显不同
  float t1=(h1-.5)*2.6+.55*sin(uAge*2.6+h1*6.28);
  float t2=(h2-.5)*2.6+.55*cos(uAge*2.1+h2*6.28);
  vec3 N=normalize(-V+vec3(t1,t2,0.));
  vec3 L=normalize(vec3(dot(uSun,uRight),dot(uSun,uUp),-dot(uSun,uFwd)));
  vec3 Hv=normalize(L-V);
  float ndh=max(dot(N,Hv),0.);
  // 尖峰镜面：只有法线对准半程向量的切面才闪，pow 更锐、宽泛项几乎去掉
  float spec=pow(ndh,220.)*4.2+pow(ndh,40.)*.08;
  // 逐颗/逐切面短促刺点：相位独立 + 短包络，峰值尖、面积小，不是连续 shimmer
  float burst=pow(max(sin(uAge*2.4+h1*41.3+h2*17.7),0.),24.);
  // 方向性棱边：只有朝光的棱边接光（整圈描边会读成气泡）
  vec2 g=vec2(dFdx(d),dFdy(d));
  vec2 Ls=normalize(vec2(dot(uSun,uRight),dot(uSun,uUp))+vec2(1e-4));
  float rim=cov*(1.-cov)*4.*max(dot(normalize(g+vec2(1e-5)),Ls),0.);
  // 抛光程度与轮廓极性逐颗随机：不是每颗都亮一圈（避免读成气泡描边）
  float polish=smoothstep(.22,.92,h21(vec2(vSeed*17.3,vSeed*7.1)));
  float rimPol=h21(vec2(vSeed*3.3,vSeed*5.5))*2.-1.;
  // 切面明暗：每格一个平色阶 + 棱边正负极性（亮棱/暗缝）
  float cellTone=(h21(cf+vSeed*23.7)-.5)*.36;
  float edgePol=(h21(cf+vSeed*71.3+9.1)*2.-1.);
  float bright=spec*(.30+.70*burst)*polish+rim*max(rimPol,0.)*(.32+.32*abs(rimPol))
    +max(edgePol,0.)*facetEdge*(.42+.38*abs(edgePol))+vBoost*.7;
  float dark=1.25*facetEdge*max(-edgePol,0.)+.5*max(-cellTone,0.)*2.
    +rim*1.2*max(-rimPol,0.);
  // B 通道带符号编码：0.5 以上=接光/亮棱，0.5 以下=切面暗分界
  float contrast=(bright-dark)*cov;
  // 折射方向与切面法线同源（玻璃切面把像沿法线切向推出去）
  float ba=vSeed*6.283185;
  float spin=.5*sin(uAge*.75+vSeed*12.)+h3*.5;
  vec2 dir=mat2(cos(spin),-sin(spin),sin(spin),cos(spin))*
    normalize(vec2(t1,t2)+.75*vec2(cos(ba),sin(ba)));
  float amp=.55+.45*h3;
  frag=vec4(clamp(dir*amp*.5+.5,0.,1.),clamp(.5+.5*contrast,0.,1.),cov);
}`;

export class FrostField {
  constructor(gl) {
    this.gl=gl;
    this.target=new FBO(gl,2,2);
    this.crystal=new FBO(gl,2,2);
    this.program=program(gl,VS,FS);
    this.crystalProgram=program(gl,CRYSTAL_VS,CRYSTAL_FS);
    this.u=uniforms(gl,this.program,['uOrigin','uAlong','uHeight','uThickness','uEye','uRight','uUp',
      'uFwd','uSize','uFocal','uAge','uScale','uLift','tDepth']);
    this.cu=uniforms(gl,this.crystalProgram,['uOrigin','uAlong','uHeight','uThickness','uEye','uRight','uUp',
      'uFwd','uSize','uFocal','uAge','uLift','uPokeN','uSun','tDepth']);
    // 数组 uniform 的 location 用 [0] 名字取，键名单独起，避免渲染时取到 undefined。
    // 幅度数组逐元素设 location：ANGLE/D3D11 上 uniform1fv 对 float 数组有兼容问题。
    this.cu.uPokes=gl.getUniformLocation(this.crystalProgram,'uPokes[0]');
    this.cu.uPokeAmp=Array.from({length:6},(_,i)=>gl.getUniformLocation(this.crystalProgram,`uPokeAmp[${i}]`));
    this.pokes=new Float32Array(24);
    this.sun=[-0.62,0.35,-0.70];
    const data=seeds();
    this.count=data.length/7;
    this.crystalCount=this.count-MIST_COUNT;
    this.corner=gl.createBuffer();
    this.buffer=gl.createBuffer();
    // 全场（雾+晶体）：共享门禁按这套实例数与场尺寸做断言
    this.vao=gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER,this.corner);
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,2,gl.FLOAT,false,0,0);
    gl.bindBuffer(gl.ARRAY_BUFFER,this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);
    gl.enableVertexAttribArray(1);gl.vertexAttribPointer(1,3,gl.FLOAT,false,28,0);gl.vertexAttribDivisor(1,1);
    gl.enableVertexAttribArray(2);gl.vertexAttribPointer(2,4,gl.FLOAT,false,28,12);gl.vertexAttribDivisor(2,1);
    // 晶体场 VAO：同一缓冲，属性偏移跳过前面的 378 枚雾粒子
    const base=MIST_COUNT*28;
    this.crystalVao=gl.createVertexArray();
    gl.bindVertexArray(this.crystalVao);
    gl.bindBuffer(gl.ARRAY_BUFFER,this.corner);
    gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,2,gl.FLOAT,false,0,0);
    gl.bindBuffer(gl.ARRAY_BUFFER,this.buffer);
    gl.enableVertexAttribArray(1);gl.vertexAttribPointer(1,3,gl.FLOAT,false,28,base);gl.vertexAttribDivisor(1,1);
    gl.enableVertexAttribArray(2);gl.vertexAttribPointer(2,4,gl.FLOAT,false,28,base+12);gl.vertexAttribDivisor(2,1);
    gl.bindVertexArray(null);
  }

  resize(w,h) {
    const s=Math.min(.5,1024/Math.max(w,h));
    const fw=Math.max(1,Math.round(w*s)),fh=Math.max(1,Math.round(h*s));
    this.target.resize(fw,fh);
    this.crystal.resize(fw,fh);
  }

  render(camera,scene,field) {
    const gl=this.gl;
    const {w,h}=this.target;
    const {right,up,fwd}=camera.basis();
    const focal=camera.focal(h);
    // ---- 1) 晶体场（先画，最后再把雾场 RT 绑回去，门禁 readPixels 读的是雾场）----
    const cu=this.cu;
    this.crystal.bind();
    gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.crystalProgram);gl.bindVertexArray(this.crystalVao);
    gl.uniform3fv(cu.uEye,camera.pos);gl.uniform3fv(cu.uRight,right);gl.uniform3fv(cu.uUp,up);gl.uniform3fv(cu.uFwd,fwd);
    gl.uniform3fv(cu.uOrigin,field.origin);gl.uniform3fv(cu.uAlong,field.along);gl.uniform3fv(cu.uHeight,field.up);
    gl.uniform3fv(cu.uThickness,field.thickness);gl.uniform1f(cu.uAge,field.age);gl.uniform1f(cu.uLift,field.lift);
    gl.uniform2f(cu.uSize,w,h);gl.uniform1f(cu.uFocal,focal);gl.uniform3fv(cu.uSun,this.sun);
    // 扰动坐标：渲染像素(左上原点,y 向下) → 场像素(画布中心原点,y 向上)
    const pk=field.pokes;
    if(pk && pk.n>0){
      const k=w/gl.drawingBufferWidth, n=Math.min(6,pk.n), buf=this.pokes;
      for(let i=0;i<n;i++){
        buf[i*4]=pk.xyra[i*4]*k-w*.5;
        buf[i*4+1]=h*.5-pk.xyra[i*4+1]*k;
        buf[i*4+2]=pk.xyra[i*4+2]*k;
        buf[i*4+3]=pk.xyra[i*4+3];
      }
      gl.uniform4fv(cu.uPokes,buf);
      for(let i=0;i<n;i++)gl.uniform1f(cu.uPokeAmp[i],pk.amp[i]);
      gl.uniform1i(cu.uPokeN,n);
    } else gl.uniform1i(cu.uPokeN,0);
    gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,scene.depthTex);gl.uniform1i(cu.tDepth,0);
    gl.enable(gl.BLEND);gl.blendEquation(gl.FUNC_ADD);gl.blendFunc(gl.ONE,gl.ONE);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,this.crystalCount);
    gl.disable(gl.BLEND);

    // ---- 2) 雾/光学深度场（沿用旧程序与编码，布局不变）----
    const u=this.u;
    this.target.bind();
    gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.program);gl.bindVertexArray(this.vao);
    gl.uniform3fv(u.uEye,camera.pos);gl.uniform3fv(u.uRight,right);gl.uniform3fv(u.uUp,up);gl.uniform3fv(u.uFwd,fwd);
    gl.uniform3fv(u.uOrigin,field.origin);gl.uniform3fv(u.uAlong,field.along);gl.uniform3fv(u.uHeight,field.up);
    gl.uniform3fv(u.uThickness,field.thickness);gl.uniform1f(u.uAge,field.age);gl.uniform1f(u.uLift,field.lift);
    gl.uniform1f(u.uScale,field.scale);gl.uniform2f(u.uSize,w,h);gl.uniform1f(u.uFocal,focal);
    gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,scene.depthTex);gl.uniform1i(u.tDepth,0);
    gl.enable(gl.BLEND);gl.blendEquation(gl.FUNC_ADD);gl.blendFunc(gl.ONE,gl.ONE);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,this.count);
    gl.disable(gl.BLEND);gl.bindVertexArray(null);
    return this.target.tex;
  }
}
