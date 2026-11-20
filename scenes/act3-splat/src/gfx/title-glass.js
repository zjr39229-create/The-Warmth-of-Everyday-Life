import { crystalCount as count } from '../ui/curb.js';
const views=new Float32Array(count*9),eyes=new Float32Array(count*3);
const halves=new Float32Array(count*3),bounds=new Float32Array(count*4);
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
export const glassUniforms=['uGlassView','uGlassEye','uGlassHalf','uGlassLens','uPieceBounds','uGlassBounds','uGlassAmount'];
export function bindTitleGlass(gl,u,glass,camera,w,h) {
  gl.uniform2f(u.uGlassAmount,glass?.amount ?? 0,glass?.age ?? 0);
  if(!glass?.amount)return;
  const {right,up,fwd}=camera.basis();
  const focal=camera.focal(h);
  let xmin=1,ymin=1,xmax=0,ymax=0;
  glass.pieces.forEach(({center,half,axes},i)=>{
    const local=v=>axes.map(axis=>dot(axis,v));
    const offset=camera.pos.map((v,k)=>v-center[k]);
    offset[1]-=glass.lift;
    const eye=local(offset), view=[right,up,fwd].map(local);
    views.set(view.flat(),i*9);eyes.set(eye,i*3);halves.set(half,i*3);
    let left=1,bottom=1,rightEdge=0,top=0;
    for(const x of [-1,1])for(const y of [-1,1])for(const z of [-1,1]){
      const v=[x*half[0]-eye[0],y*half[1]-eye[1],z*half[2]-eye[2]];
      const f=focal/Math.max(.01,dot(v,view[2]));
      const px=.5+dot(v,view[0])*f/w,py=.5+dot(v,view[1])*f/h;
      left=Math.min(left,px);bottom=Math.min(bottom,py);rightEdge=Math.max(rightEdge,px);top=Math.max(top,py);
    }
    bounds.set([left,bottom,rightEdge,top],i*4);
    xmin=Math.min(xmin,left);ymin=Math.min(ymin,bottom);xmax=Math.max(xmax,rightEdge);ymax=Math.max(ymax,top);
  });
  gl.uniform4f(u.uGlassBounds,xmin,ymin,xmax,ymax);gl.uniform4fv(u.uPieceBounds,bounds);
  gl.uniformMatrix3fv(u.uGlassView,false,views);
  gl.uniform3fv(u.uGlassEye,eyes);gl.uniform3fv(u.uGlassHalf,halves);
  gl.uniform2f(u.uGlassLens,w/focal,h/focal);
}

export const titleGlassShader=`
const int PIECES=${count};
uniform mat3 uGlassView[PIECES];
uniform vec3 uGlassEye[PIECES], uGlassHalf[PIECES];
uniform vec4 uPieceBounds[PIECES];
uniform vec2 uGlassLens;
uniform vec4 uGlassBounds;
uniform vec2 uGlassAmount;

vec3 glassColor(vec2 uv, vec3 clearColor) {
  if(uGlassAmount.x<=0.0 || any(lessThan(uv,uGlassBounds.xy)) || any(greaterThan(uv,uGlassBounds.zw)))return clearColor;
  vec3 ray=normalize(vec3((uv-.5)*uGlassLens,1.));
  float enter=1e6,leave=0.;
  int piece=-1;
  vec3 incident=vec3(0.),normal=vec3(0.);
  for(int i=0;i<PIECES;i++){
    vec4 rect=uPieceBounds[i];
    if(any(lessThan(uv,rect.xy)) || any(greaterThan(uv,rect.zw)))continue;
    vec3 dir=uGlassView[i]*ray;
    vec3 invDir=mix(vec3(-1.),vec3(1.),greaterThanEqual(dir,vec3(0.)))/max(abs(dir),vec3(1e-6));
    vec3 a=(-uGlassHalf[i]-uGlassEye[i])*invDir,b=(uGlassHalf[i]-uGlassEye[i])*invDir;
    vec3 nearT=min(a,b),farT=max(a,b);
    float t=max(nearT.x,max(nearT.y,nearT.z)),end=min(farT.x,min(farT.y,farT.z));
    if(end<=max(t,0.) || t>=enter)continue;
    enter=t;leave=end;piece=i;incident=dir;
    normal=-sign(dir)*(nearT.x>=t ? vec3(1,0,0) : nearT.y>=t ? vec3(0,1,0) : vec3(0,0,1));
  }
  if(piece<0)return clearColor;
  vec3 eye=uGlassEye[piece],extent=uGlassHalf[piece];
  // At the curb, the scan projects sky/leaf fragments forward into the type.
  // Trust only a contiguous near-field occluder in front of the print group.
  float frontZ=min(1.35,enter*ray.z-.12);
  float depth=texture(tDepth,uv).r;
  if(depth*239.9+.16<frontZ){
    vec2 delta=.008*uRes.y/uRes;
    depth=max(depth,max(texture(tDepth,uv+delta).r,texture(tDepth,uv-delta).r));
    depth=max(depth,max(texture(tDepth,uv+vec2(delta.x,-delta.y)).r,texture(tDepth,uv+vec2(-delta.x,delta.y)).r));
    if(depth*239.9+.16<frontZ)return clearColor;
  }
  vec3 hit=eye+incident*enter;
  vec3 inside=refract(incident,normal,1./1.47);
  vec3 exitT=(extent-hit*sign(inside))/max(abs(inside),vec3(1e-6));
  float travel=min(exitT.x,min(exitT.y,exitT.z));
  vec3 exitView=transpose(uGlassView[piece])*(hit+inside*max(travel,0.)-eye);
  vec2 shift=clamp(exitView.xy/(exitView.z*uGlassLens)+.5-uv,vec2(-.025),vec2(.025));
  vec2 sampleUV=uv+shift*.82;
  // Five scene taps across the ground surface of the glass. At the seam the
  // refracted distance tends to zero, so the near lip stays optically sharp.
  vec2 blur=(.0014+min(travel,.6)*.004)*uRes.y/uRes;
  vec3 through=texture(tScene,sampleUV).rgb*.32;
  through+=.17*(texture(tScene,sampleUV+blur).rgb+texture(tScene,sampleUV-blur).rgb
              + texture(tScene,sampleUV+vec2(blur.x,-blur.y)).rgb+texture(tScene,sampleUV+vec2(-blur.x,blur.y)).rgb);
  vec3 margins=extent-abs(hit)+abs(normal)*20.;
  float edge=min(margins.x,min(margins.y,margins.z));
  float bevel=min(.023,extent.x*.2);
  float lip=1.-smoothstep(0.,bevel,edge);
  float fresnel=pow(1.-abs(dot(incident,normal)),3.);
  // Only the cut end carries three fine grinding marks, inset from its lip.
  float marks=(piece==0 ? 1.:0.)*abs(normal.z)*(1.-smoothstep(.002,.007,abs(mod(hit.x+.11,.039)-.0195)))
              *smoothstep(.025,.06,edge);
  vec3 polished=mix(through,vec3(.90,.88,.79),.115+.13*fresnel+.09*abs(normal.z));
  float arrival=uGlassAmount.y-.10*float(piece);
  float catchLight=1.-smoothstep(.015,.19,abs(.5+.5*hit.z/extent.z-(arrival-.68)*.91));
  polished+=vec3(.24,.226,.195)*(lip*(1.+1.4*catchLight)+.28*marks)+.065*max(normal.y,0.);
  return mix(clearColor,polished,uGlassAmount.x*smoothstep(.12,.95,arrival)*smoothstep(0.,.016,leave-enter));
}`;
