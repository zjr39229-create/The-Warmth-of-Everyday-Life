import { glassSpace } from '../ui/curb.js';

export const glassUniforms=['uGlassView','uGlassEye','uGlassHalf','uGlassLens','uGlassBounds','uGlassAmount'];
export function bindTitleGlass(gl,u,glass,camera,w,h) {
  gl.uniform2f(u.uGlassAmount,glass?.amount ?? 0,glass?.age ?? 0);
  if(!glass?.amount)return;
  const center=glass.center.slice();
  center[1]+=glass.lift;
  const eye=glassSpace(camera.pos.map((v,i)=>v-center[i]));
  const {right,up,fwd}=camera.basis();
  const axes=[right,up,fwd].map(glassSpace);
  const focal=camera.focal(h);
  let left=1,bottom=1,rightEdge=0,top=0;
  for(const x of [-1,1])for(const y of [-1,1])for(const z of [-1,1]){
    const v=[x*glass.half[0]-eye[0],y*glass.half[1]-eye[1],z*glass.half[2]-eye[2]];
    const dot=a=>a[0]*v[0]+a[1]*v[1]+a[2]*v[2];
    const f=focal/Math.max(.01,dot(axes[2]));
    const px=.5+dot(axes[0])*f/w, py=.5+dot(axes[1])*f/h;
    left=Math.min(left,px);bottom=Math.min(bottom,py);rightEdge=Math.max(rightEdge,px);top=Math.max(top,py);
  }
  gl.uniform4f(u.uGlassBounds,left,bottom,rightEdge,top);
  gl.uniformMatrix3fv(u.uGlassView,false,axes.flat());
  gl.uniform3fv(u.uGlassEye,eye);gl.uniform3fv(u.uGlassHalf,glass.half);
  gl.uniform2f(u.uGlassLens,w/focal,h/focal);
}

export const titleGlassShader=`
uniform mat3 uGlassView;
uniform vec3 uGlassEye, uGlassHalf;
uniform vec2 uGlassLens;
uniform vec4 uGlassBounds;
uniform vec2 uGlassAmount;

vec3 glassColor(vec2 uv, vec3 clearColor) {
  if(uGlassAmount.x<=0.0 || any(lessThan(uv,uGlassBounds.xy)) || any(greaterThan(uv,uGlassBounds.zw)))return clearColor;
  vec3 incident=normalize(uGlassView*vec3((uv-.5)*uGlassLens,1.));
  vec3 invDir=sign(incident)/max(abs(incident),vec3(1e-6));
  vec3 first=(-uGlassHalf-uGlassEye)*invDir, last=(uGlassHalf-uGlassEye)*invDir;
  vec3 nearT=min(first,last), farT=max(first,last);
  float enter=max(nearT.x,max(nearT.y,nearT.z)),leave=min(farT.x,min(farT.y,farT.z));
  if(leave<=max(enter,0.))return clearColor;
  // At the curb, the scan projects sky/leaf fragments forward into the type.
  // Trust only a contiguous near-field occluder in front of the print group.
  float frontZ=min(1.35,enter*dot(incident,uGlassView[2])-.12);
  float depth=texture(tDepth,uv).r;
  if(depth*239.9+.16<frontZ){
    vec2 delta=.008*uRes.y/uRes;
    depth=max(depth,max(texture(tDepth,uv+delta).r,texture(tDepth,uv-delta).r));
    depth=max(depth,max(texture(tDepth,uv+vec2(delta.x,-delta.y)).r,texture(tDepth,uv+vec2(-delta.x,delta.y)).r));
    if(depth*239.9+.16<frontZ)return clearColor;
  }
  vec3 normal=-sign(incident)*step(vec3(enter),nearT);
  vec3 hit=uGlassEye+incident*enter;
  vec3 inside=refract(incident,normal,1./1.47);
  vec3 exitT=(sign(inside)*uGlassHalf-hit)*sign(inside)/max(abs(inside),vec3(1e-6));
  float travel=min(exitT.x,min(exitT.y,exitT.z));
  vec3 exitView=transpose(uGlassView)*(hit+inside*max(travel,0.)-uGlassEye);
  vec2 shift=clamp(exitView.xy/(exitView.z*uGlassLens)+.5-uv,vec2(-.025),vec2(.025));
  vec2 sampleUV=uv+shift*.82;
  // Five scene taps across the ground surface of the glass. At the seam the
  // refracted distance tends to zero, so the near lip stays optically sharp.
  vec2 blur=(.0014+min(travel,.6)*.004)*uRes.y/uRes;
  vec3 through=texture(tScene,sampleUV).rgb*.32;
  through+=.17*(texture(tScene,sampleUV+blur).rgb+texture(tScene,sampleUV-blur).rgb
              + texture(tScene,sampleUV+vec2(blur.x,-blur.y)).rgb+texture(tScene,sampleUV+vec2(-blur.x,blur.y)).rgb);
  vec3 margins=uGlassHalf-abs(hit)+abs(normal)*20.;
  float edge=min(margins.x,min(margins.y,margins.z));
  float lip=1.-smoothstep(0.,.018,edge);
  float fresnel=pow(1.-abs(dot(incident,normal)),3.);
  // Only the cut end carries three fine grinding marks, inset from its lip.
  float marks=abs(normal.z)*(1.-smoothstep(.002,.007,abs(mod(hit.x+.11,.039)-.0195)))
              *smoothstep(.025,.06,edge);
  vec3 polished=mix(through,vec3(.90,.85,.74),.09+.09*fresnel+.07*abs(normal.z));
  float catchLight=1.-smoothstep(.015,.19,abs(.5+.5*hit.z/uGlassHalf.z-(uGlassAmount.y-.68)*.91));
  polished+=vec3(.15,.143,.122)*(lip*(1.+2.1*catchLight)+.46*marks)+.052*max(normal.y,0.);
  return mix(clearColor,polished,uGlassAmount.x*smoothstep(0.,.025,leave-enter));
}`;
