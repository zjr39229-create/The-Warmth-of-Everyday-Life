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
// Centre along / height, longitudinal span, height, thickness, side offset,
// bank and yaw in degrees. The near pieces leave wider gaps between facets.
const crystalCuts=[
  [.073,-.15,.122,.87,.23,-.17,  8, -7],
  [.150, .64,.122,.31,.16,-.28,-13, 12],
  [.251,-.40,.101,.37,.18,-.18, -8, 16],
  [.365, .18,.132,.59,.18,-.28, 12,-14],
  [.535,-.13,.119,.37,.14,-.22,-10, 19],
  [.708, .13,.087,.24,.11,-.19, 15,-17],
  [.882,-.03,.071,.18,.09,-.14, -6, 21],
];
export const crystalCount=crystalCuts.length;

function stringSamples(controls,tail) {
  const samples=[];
  function add(p){
    const last=samples[samples.length-1];
    samples.push({p,s:last ? last.s+Math.hypot(p[0]-last.p[0],p[2]-last.p[2]) : 0});
  }
  for(let i=0;i<=56;i++)add(controls[0].map((v,k)=>cubic(v,controls[1][k],controls[2][k],controls[3][k],i/56)));
  for(let i=1;i<=68;i++)add(tail(i/68));
  return samples;
}

// Intersect the resting view ray with a string's horizontal plane. These
// anchors are installed once; responsive composition never tracks the mouse.
function onLevel(camera,w,h,u,v,y) {
  const {right,up,fwd}=camera.basis(), focal=camera.focal(h);
  const ray=fwd.map((f,i)=>f+right[i]*(u-.5)*w/focal+up[i]*(.5-v)*h/focal);
  const t=(y-camera.pos[1])/ray[1];
  return ray.map((r,i)=>camera.pos[i]+r*t);
}

function rightSide(camera,w,h,wide) {
  const specs=[
    {y:-.58,start:[mix(-.54,.43,wide),1.15],handle:[mix(-.28,.55,wide),mix(.82,.88,wide)],gap:2.76,width:.011,alpha:.53},
    {y:-.68,start:[mix(-.39,.53,wide),1.18],handle:[mix(-.27,.59,wide),mix(.81,.90,wide)],gap:2.99,width:.008,alpha:.36},
    {y:-.46,start:[1.23,.82],handle:[1.07,.70],gap:3.62,width:.012,alpha:.51},
    {y:.32,start:[1.24,.20],handle:[1.06,.31],gap:3.56,width:.008,alpha:.33},
  ];
  const paths=specs.map(({y,start,handle,gap,width,alpha})=>{
    const rail=d=>{const p=road(d,y);p[0]+=gap;return p;};
    const join=7.2;
    const controls=[onLevel(camera,w,h,...start,y),onLevel(camera,w,h,...handle,y),rail(4.9),rail(join)];
    return {side:'right',width,alpha,samples:stringSamples(controls,t=>rail(join*Math.pow(80/join,t)))};
  });

  // Root the drawn metalwork on the outer string itself. A straight stem
  // turns through a half-circle, leaving its far leg open to the tree.
  const compact=w/h<=.82;
  const rootAt=(rail,d,screenX)=>{
    // In portrait the distant sidewalk leaves the crop. Use a nearer point on
    // the inner string for the two foreground details, keeping both feet tied.
    const nearCrop=compact && screenX!==undefined;
    const points=paths[nearCrop?1:rail].samples;
    const error=p=>nearCrop ? Math.abs(camera.project(p,w,h).x/w-screenX) : Math.abs(.796-p[2]-d);
    return points.reduce((best,{p})=>error(p)<error(best)?p:best,points[0].p);
  };
  const direction=[-.86,0,-.51];
  const marks=[];
  function trace(base,profile,width,alpha,delay) {
    const size=compact ? .15 : mix(.56,1,wide);
    let length=0;
    const samples=profile.map(([x,y],i)=>{
      if(i)length+=Math.hypot(x-profile[i-1][0],y-profile[i-1][1]);
      return {p:[base[0]+direction[0]*x*size,base[1]+y*size,base[2]+direction[2]*x*size],s:length*size};
    });
    marks.push({samples,width:width*Math.sqrt(size),alpha,delay,length:length*size});
  }
  const arch=[[0,0],[0,.69]];
  for(let i=1;i<=28;i++){
    const a=.84*Math.PI*i/28;
    arch.push([.32*(1-Math.cos(a)),.69+.245*Math.sin(a)]);
  }
  trace(rootAt(2,5.7,.975),arch,.010,.57,1.24);
  const stem=rootAt(1,5.9,.82);
  trace(stem,[[0,0],[0,.49]],.010,.49,1.52);
  const ring=[];
  for(let i=0;i<=40;i++){
    const a=i*Math.PI/20;
    ring.push([.092*(1-Math.cos(a)),.37+.092*Math.sin(a)]);
  }
  trace(stem,ring,.009,.60,1.84);
  trace(rootAt(2,13.9),[[0,0],[0,.41]],.014,.48,1.72);
  return {paths,marks};
}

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
    const controls=[[ref.pos[0]-.12*scale,y,.796-firstDepth],[(lo+hi)/2,y,.796-handleDepth],handle,end];
    return {...spec,side:'left',samples:stringSamples(controls,t=>road(join*Math.pow(80/join,t),y))};
  });
  const right=rightSide(ref,w,h,wide);
  // Separate pieces enclose a taper through negative space. u and span follow
  // the type plane; bank tips a long edge up, yaw turns a facet toward the eye.
  function prism(u,y,span,height,thickness,side,bank,yaw) {
    const b=bank*Math.PI/180,a=yaw*Math.PI/180;
    const long=along.map((v,i)=>Math.cos(a)*v+Math.sin(a)*across[i]);
    const sideAxis=across.map((v,i)=>Math.cos(a)*v-Math.sin(a)*along[i]);
    const up=long.map((v,i)=>(i===1?Math.cos(b):0)-v*Math.sin(b));
    const axis=long.map((v,i)=>v*Math.cos(b)+(i===1?Math.sin(b):0));
    return {center:point(u,y,side*mix(.55,1,wide)),half:[thickness/2,height*scale*mix(.7,1,wide)/2,span*(far-near)*norm/2],axes:[sideAxis,up,axis]};
  }
  const pieces=crystalCuts.map(cut=>prism(...cut));
  return {point,paths:paths.concat(right.paths),marks:right.marks,pieces,scale};
}
