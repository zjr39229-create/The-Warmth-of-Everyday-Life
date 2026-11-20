import { Camera, horizontalFwd } from '../core/camera.js';
import { CAM, META } from '../core/params.js';

// The measured curb gains 20 cm towards +X per metre down the avenue.
const slope = .2;
const norm = Math.hypot(1, slope);
const along = [slope / norm, 0, -1 / norm];
const across = [1 / norm, 0, slope / norm];
const road = (depth, y) => [-3.20 + slope * depth, y, .796 - depth];
const mix = (a,b,t) => a + (b-a)*t;
const clamp = t => Math.max(0,Math.min(1,t));
const cubic = (a,b,c,d,t) => mix(mix(mix(a,b,t),mix(b,c,t),t),mix(mix(b,c,t),mix(c,d,t),t),t);

// Compose once in the resting camera. The installed pieces then stay in world
// space while the live camera breathes or follows the pointer.
export function composeCurb(w,h) {
  const ref = new Camera();
  const fwd = horizontalFwd(META.yaw);
  ref.set({yaw:META.yaw+CAM.yawOffset,pitch:CAM.pitch,fov:CAM.fov,pos:[
    META.pos[0]+fwd[0]*CAM.forward-fwd[2]*CAM.sidewalk, META.pos[1]+CAM.eyeH,
    META.pos[2]+fwd[2]*CAM.forward+fwd[0]*CAM.sidewalk,
  ]});
  const wide = clamp((w/h-.65)/1.05);
  function depthAt(x) {
    let lo=1.5, hi=45;
    for(let i=0;i<21;i++){
      const d=(lo+hi)/2;
      if(ref.project(road(d,0),w,h).x < x*w) lo=d; else hi=d;
    }
    return (lo+hi)/2;
  }
  const near=depthAt(mix(.045,.108,wide)), far=depthAt(mix(.92,.66,wide));
  const scale=(near+.35)/3.70;
  const point=(u,y,side=0) => {
    const p=road(mix(near,far,u),y*scale);
    return [p[0]+across[0]*side,p[1],p[2]+across[2]*side];
  };
  // Each string approaches from beside the eye before taking the tangent
  // of the curb. The inner handles fan out; the exit handle is on the road.
  const specs=[
    {height:.83, entry:.055, width:.014, alpha:.61},
    {height:.31, entry:-.44, width:.009, alpha:.33},
    {height:-.28, entry:-.28, width:.010, alpha:.38},
    {height:-.71, entry:.01, width:.017, alpha:.65},
    {height:-.82, entry:.105, width:.010, alpha:.45},
  ];
  const paths=specs.map(spec=>{
    const y=spec.height*scale, join=near*1.21;
    const end=road(join,y), handle=road(join*.71,y);
    const firstDepth=.25*scale, handleDepth=join*.36;
    // At handleDepth, find a side control in the *resting* view for this aspect.
    let lo=ref.pos[0]-8, hi=ref.pos[0]+2;
    for(let i=0;i<18;i++){
      const x=(lo+hi)/2;
      if(ref.project([x,0,.796-handleDepth],w,h).x<spec.entry*w)lo=x;else hi=x;
    }
    const samples=[];
    function add(p){
      const last=samples[samples.length-1];
      const s=last ? last.s+Math.hypot(p[0]-last.p[0],p[2]-last.p[2]) : 0;
      samples.push({p,s});
    }
    for(let i=0;i<=56;i++){
      const t=i/56;
      add([cubic(ref.pos[0]-.12*scale,(lo+hi)/2,handle[0],end[0],t),y,
        cubic(.796-firstDepth,.796-handleDepth,handle[2],end[2],t)]);
    }
    for(let i=1;i<=68;i++)add(road(join*Math.pow(80/join,i/68),y));
    return {...spec,samples};
  });
  const glassStart=.075,glassEnd=.40;
  const glass={
    center:point((glassStart+glassEnd)/2,-.24,-.176),
    half:[.125,.475*scale,(far-near)*(glassEnd-glassStart)*norm/2],
  };
  return {point,paths,glass,scale};
}

// Box axes: local X is across the avenue, Y is up, Z is down the curb.
export function glassSpace(v) {
  return [v[0]*across[0]+v[2]*across[2],v[1],v[0]*along[0]+v[2]*along[2]];
}
