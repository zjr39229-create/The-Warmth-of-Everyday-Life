import { FBO, program, uniforms } from './gl.js';

// Jitter one sample in each triangular grid cell. Its depth, optical density
// and cut size stay with that particle when the viewport or camera changes.
function seeds() {
  const data=[];
  let state=0x1eaf03;
  const random=()=>{
    state=(Math.imul(state,1664525)+1013904223)>>>0;
    return state/4294967296;
  };
  for(let i=0;i<108;i++)for(let j=0;j<46;j++){
    const u=(i+random())/108,v=(j+random())/46;
    if(u+v>1)continue;
    data.push(u,v,random()-.5,random(),random(),random());
  }
  return new Float32Array(data);
}

const VS=`#version 300 es
precision highp float;
layout(location=0) in vec2 aCorner;
layout(location=1) in vec3 aSite;
layout(location=2) in vec3 aMaterial;
uniform vec3 uOrigin,uAlong,uHeight,uThickness,uEye,uRight,uUp,uFwd;
uniform vec2 uSize;
uniform float uFocal,uAge,uScale,uLift;
out vec2 vLocal;
flat out float vWidth,vDensity,vRough,vDepth;
flat out vec2 vShift;
void main(){
  float u=aSite.x,v=aSite.y,seed=aMaterial.z;
  float body=1.-.8*u;
  float drift=sin(uAge*.37+u*7.-v*3.);
  vec3 p=uOrigin+u*uAlong+v*uHeight+uThickness*(body*aSite.z+.024*drift);
  p.y+=uLift+.009*uScale*sin(uAge*.32+u*5.+aSite.z*.7);
  vec3 q=p-uEye;
  vDepth=dot(q,uFwd);
  if(vDepth<=.05){gl_Position=vec4(2.,2.,0.,1.);return;}
  float metre=(.022+.034*aMaterial.x*aMaterial.x+.013*step(.91,seed))*sqrt(uScale);
  vWidth=max(.7,uFocal*metre/vDepth);
  vLocal=aCorner*(vWidth+1.)*.5;
  vec2 pixel=uFocal*vec2(dot(q,uRight),dot(q,uUp))/vDepth+vLocal;
  gl_Position=vec4(pixel*2./uSize,0.,1.);
  float edge=min(min(u,v),1.-u-v);
  float reveal=smoothstep(.18,.98,uAge-.80*u-.19*seed);
  vDensity=(.65+.78*aMaterial.y)*mix(.76,1.,smoothstep(0.,.035,edge))*reveal;
  vRough=.40+.50*aMaterial.x;
  vShift=vec2(cos(6.283185*seed),sin(6.283185*seed))*vWidth*(.21+.19*aMaterial.y);
}`;

const FS=`#version 300 es
precision highp float;
uniform sampler2D tStreet,tDepth;
uniform vec2 uSize;
in vec2 vLocal;
flat in float vWidth,vDensity,vRough,vDepth;
flat in vec2 vShift;
out vec4 frag;
void main(){
  vec2 coverage=clamp(.5*vWidth+.5-abs(vLocal),0.,1.);
  float tau=vDensity*coverage.x*coverage.y;
  if(tau<.008)discard;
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
  vec2 at=uv+vShift/uSize, blur=(1.2+vWidth*.61)*vRough/uSize;
  vec3 through=texture(tStreet,at).rgb*.24;
  through+=.19*(texture(tStreet,at+blur).rgb+texture(tStreet,at-blur).rgb+
    texture(tStreet,at+vec2(blur.x,-blur.y)).rgb+texture(tStreet,at+vec2(-blur.x,blur.y)).rgb);
  // A slightly cool, diffuse return makes the cut legible in warm skylight
  // as well as in the foliage. The street still supplies the transmitted hue.
  vec3 frosted=mix(through,vec3(.68,.74,.71),.43+.24*vRough);
  // Accumulate scattering colour and optical depth together in RGBA8.
  // The composite resolves transmission once, independently of draw order.
  frag=vec4(frosted,1.)*(tau/8.);
}`;

export class FrostField {
  constructor(gl) {
    this.gl=gl;
    this.target=new FBO(gl,2,2);
    this.program=program(gl,VS,FS);
    this.u=uniforms(gl,this.program,['uOrigin','uAlong','uHeight','uThickness','uEye','uRight','uUp',
      'uFwd','uSize','uFocal','uAge','uScale','uLift','tStreet','tDepth']);
    this.vao=gl.createVertexArray();
    const data=seeds();
    this.count=data.length/6;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,2,gl.FLOAT,false,0,0);
    this.buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);
    for(let i=0;i<2;i++){
      gl.enableVertexAttribArray(i+1);
      gl.vertexAttribPointer(i+1,3,gl.FLOAT,false,24,12*i);
      gl.vertexAttribDivisor(i+1,1);
    }
    gl.bindVertexArray(null);
  }

  render(camera,scene,field) {
    const gl=this.gl,u=this.u;
    this.target.resize(scene.w,scene.h);
    this.target.bind();
    gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.program);gl.bindVertexArray(this.vao);
    const {right,up,fwd}=camera.basis();
    gl.uniform3fv(u.uEye,camera.pos);gl.uniform3fv(u.uRight,right);gl.uniform3fv(u.uUp,up);gl.uniform3fv(u.uFwd,fwd);
    gl.uniform3fv(u.uOrigin,field.origin);gl.uniform3fv(u.uAlong,field.along);gl.uniform3fv(u.uHeight,field.up);
    gl.uniform3fv(u.uThickness,field.thickness);gl.uniform1f(u.uAge,field.age);gl.uniform1f(u.uLift,field.lift);
    gl.uniform1f(u.uScale,field.scale);gl.uniform2f(u.uSize,scene.w,scene.h);gl.uniform1f(u.uFocal,camera.focal(scene.h));
    gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,scene.tex);gl.uniform1i(u.tStreet,0);
    gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,scene.depthTex);gl.uniform1i(u.tDepth,1);
    gl.enable(gl.BLEND);gl.blendEquation(gl.FUNC_ADD);gl.blendFunc(gl.ONE,gl.ONE);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,this.count);
    gl.disable(gl.BLEND);gl.bindVertexArray(null);
    return this.target.tex;
  }
}
