import { FBO,program,uniforms,drawFullscreen } from '../gfx/gl.js';
import { grid,measureCanopy,lightField } from './canopy.js';

const azimuth=-54*Math.PI/180, elevation=31*Math.PI/180;
export const SUN=[Math.cos(azimuth)*Math.cos(elevation),Math.sin(elevation),Math.sin(azimuth)*Math.cos(elevation)];
const vertex=`#version 300 es
layout(location=0) in vec2 aPos;
layout(location=1) in vec2 aUv;
out vec2 uv;
void main(){uv=aUv;gl_Position=vec4(aPos,0.,1.);}`;
const fragment=`#version 300 es
precision highp float;
precision highp sampler3D;
in vec2 uv;
out vec4 color;
uniform sampler3D field;
uniform sampler2D depth;
uniform vec3 eye,rightAxis,upAxis,forwardAxis,origin,extent;
uniform vec2 lens;
uniform float amount;
void main(){
  vec3 ray=forwardAxis+(uv.x-.5)*lens.x*rightAxis+(uv.y-.5)*lens.y*upAxis;
  float range=min(23.,texture(depth,uv).r*239.9+.1);
  float stepSize=range/24.;
  float scattering=0.;
  for(int step=0;step<24;step++){
    float distance=(float(step)+.5)*stepSize;
    vec3 pos=eye+ray*distance;
    vec3 coord=(pos-origin)/extent;
    float direct=texture(field,clamp(coord,0.,1.)).r;
    float mist=exp(-max(0.,pos.y-.4)*.28);
    scattering+=exp(-distance*.077)*stepSize*mist*(.0018+.015*direct*direct);
  }
  color=vec4(vec3(1.,.95,.84)*scattering*amount,1.);
}`;
export class AvenueLight {
  constructor(gl,vao,caps,buffer){
    this.gl=gl;this.vao=vao;
    this.rt=new FBO(gl,2,2,{hdr:!!caps.hdr});
    this.prog=program(gl,vertex,fragment);
    this.u=uniforms(gl,this.prog,['field','depth','eye','rightAxis','upAxis','forwardAxis','origin','extent','lens','amount']);
    const voxels=lightField(measureCanopy(buffer).density,SUN);
    this.field=gl.createTexture();gl.bindTexture(gl.TEXTURE_3D,this.field);
    gl.texImage3D(gl.TEXTURE_3D,0,gl.R8,...grid.size,0,gl.RED,gl.UNSIGNED_BYTE,voxels);
    for(const axis of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T,gl.TEXTURE_WRAP_R])gl.texParameteri(gl.TEXTURE_3D,axis,gl.CLAMP_TO_EDGE);
    for(const filter of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_3D,filter,gl.LINEAR);
  }
  resize(w,h){this.rt.resize(Math.max(1,w>>1),Math.max(1,h>>1));}
  render(camera,w,h,depth,amount){
    const gl=this.gl,u=this.u,{right,up,fwd}=camera.basis();
    this.rt.bind();gl.disable(gl.DEPTH_TEST);gl.disable(gl.BLEND);gl.useProgram(this.prog);
    gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_3D,this.field);gl.uniform1i(u.field,0);
    gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,depth);gl.uniform1i(u.depth,1);
    gl.uniform3fv(u.eye,camera.pos);gl.uniform3fv(u.rightAxis,right);gl.uniform3fv(u.upAxis,up);gl.uniform3fv(u.forwardAxis,fwd);
    gl.uniform3fv(u.origin,grid.origin);gl.uniform3fv(u.extent,grid.size.map(count=>count*grid.pitch));
    gl.uniform2f(u.lens,w/camera.focal(h),h/camera.focal(h));gl.uniform1f(u.amount,amount);
    drawFullscreen(gl,this.vao);
    return this.rt.tex;
  }
}
