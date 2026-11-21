import { FBO, program, uniforms } from './gl.js';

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

export class FrostField {
  constructor(gl) {
    this.gl=gl;
    this.target=new FBO(gl,2,2);
    this.program=program(gl,VS,FS);
    this.u=uniforms(gl,this.program,['uOrigin','uAlong','uHeight','uThickness','uEye','uRight','uUp',
      'uFwd','uSize','uFocal','uAge','uScale','uLift','tDepth']);
    this.vao=gl.createVertexArray();
    const data=seeds();
    this.count=data.length/7;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,2,gl.FLOAT,false,0,0);
    this.buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);
    gl.enableVertexAttribArray(1);gl.vertexAttribPointer(1,3,gl.FLOAT,false,28,0);gl.vertexAttribDivisor(1,1);
    gl.enableVertexAttribArray(2);gl.vertexAttribPointer(2,4,gl.FLOAT,false,28,12);gl.vertexAttribDivisor(2,1);
    gl.bindVertexArray(null);
  }

  resize(w,h) {
    const s=Math.min(.5,1024/Math.max(w,h));
    this.target.resize(w*s,h*s);
  }

  render(camera,scene,field) {
    const gl=this.gl,u=this.u;
    const {w,h}=this.target;
    this.target.bind();
    gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.program);gl.bindVertexArray(this.vao);
    const {right,up,fwd}=camera.basis();
    gl.uniform3fv(u.uEye,camera.pos);gl.uniform3fv(u.uRight,right);gl.uniform3fv(u.uUp,up);gl.uniform3fv(u.uFwd,fwd);
    gl.uniform3fv(u.uOrigin,field.origin);gl.uniform3fv(u.uAlong,field.along);gl.uniform3fv(u.uHeight,field.up);
    gl.uniform3fv(u.uThickness,field.thickness);gl.uniform1f(u.uAge,field.age);gl.uniform1f(u.uLift,field.lift);
    gl.uniform1f(u.uScale,field.scale);gl.uniform2f(u.uSize,w,h);gl.uniform1f(u.uFocal,camera.focal(h));
    gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,scene.depthTex);gl.uniform1i(u.tDepth,0);
    gl.enable(gl.BLEND);gl.blendEquation(gl.FUNC_ADD);gl.blendFunc(gl.ONE,gl.ONE);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,this.count);
    gl.disable(gl.BLEND);gl.bindVertexArray(null);
    return this.target.tex;
  }
}
