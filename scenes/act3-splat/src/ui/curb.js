import { Camera, horizontalFwd } from '../core/camera.js';
import { CAM, META } from '../core/params.js';

// Points across a portal lie in a plane perpendicular to the measured curb.
const slope=.20, norm=Math.hypot(1,slope);
const across=[1/norm,0,slope/norm];
const road=(depth,y,side=0)=>[-3.20+slope*depth+across[0]*side,y,.796-depth+across[2]*side];
const mix=(a,b,t)=>a+(b-a)*t;
const clamp=t=>Math.max(0,Math.min(1,t));
const cubic=(a,b,c,d,t)=>mix(mix(mix(a,b,t),mix(b,c,t),t),mix(mix(b,c,t),mix(c,d,t),t),t);
const difference=(a,b)=>a.map((v,i)=>v-b[i]);

function samplesFrom(points) {
  let s=0;
  return points.map((p,i)=>{
    if(i)s+=Math.hypot(...difference(p,points[i-1]));
    return {p,s};
  });
}

// All structural lengths are sampled on their straight axis. Insert the
// *exact* stations amongst the wave samples so a foot is also a pinned node.
function rail({side,offset,height,width,alpha,start,stations=[],approach=[]}) {
  const depths=new Set(stations);
  for(let i=0;i<=88;i++)depths.add(start*Math.pow(80/start,i/88));
  const tail=[...depths].sort((a,b)=>a-b);
  const samples=samplesFrom(approach.concat(tail.map(d=>road(d,height,offset))));
  for(let i=0;i<samples.length;i++){
    const d=tail[i-approach.length];
    const t=d===undefined || !stations.length ? 1 : clamp(Math.min(...stations.map(s=>Math.abs(s-d)))/.38);
    samples[i].mobility=t*t*(3-2*t);
  }
  return {side,width,alpha,samples};
}

// Four transverse ribs of equal span, on two parallel tracks. The crown and
// the right capitals are joined along the road, only as far as their posts.
function arcade(stations,span,foot,spring) {
  const radius=span/2, capRise=.40*radius;
  // A circle tangent to the jamb, the short horizontal cap and the outside
  // of the arch has (R-r)^2+(H-r)^2=(R+r)^2 in this cross-section.
  const ringRadius=radius*(Math.sqrt(1+capRise/radius)-1)**2;
  const contact=Math.atan2(capRise-ringRadius,radius-ringRadius);
  const capAngle=Math.asin(capRise/radius);
  const angles=[capAngle,contact], circleAngles=[Math.PI+contact];
  for(let i=0;i<=36;i++)angles.push(i*Math.PI/72);
  for(let i=0;i<=48;i++)circleAngles.push(i*Math.PI/24);
  angles.sort((a,b)=>a-b);circleAngles.sort((a,b)=>a-b);
  const marks=[];
  function mark(bay,part,points,width,alpha,delay,duration) {
    const samples=samplesFrom(points);
    marks.push({bay,part,samples,width,alpha,delay,duration,length:samples[samples.length-1].s});
  }
  stations.forEach((depth,bay)=>{
    const at=(x,y)=>road(depth,y,x);
    const start=1.17+bay*.29;
    const gauge=mix(.73,1,clamp((span-1.1)/2));
    for(const sign of [-1,1]){
      const leg=sign<0?0:span;
      const curve=angles.map(a=>at(radius+sign*radius*Math.cos(a),spring+radius*Math.sin(a)));
      mark(bay,sign<0?'left-rib':'right-rib',[at(leg,foot),...curve],.013*gauge,.66-.04*bay,start,.90);
    }
    const cap=at(span,spring+capRise),crown=at(radius,spring+radius);
    for(const side of [0,span]){
      mark(bay,'foot',[road(depth-.095,foot,side),road(depth+.095,foot,side)],
        .023*gauge,.68,start-.12,.24);
    }
    mark(bay,'capital',[at(span,spring),cap,at(radius+radius*Math.cos(capAngle),spring+capRise)],
      .009*gauge,.48,start+.62,.50);
    const ring=circleAngles.map(a=>at(span-ringRadius+ringRadius*Math.cos(a),
      spring+capRise-ringRadius+ringRadius*Math.sin(a)));
    mark(bay,'oculus',ring,.009*gauge,.61-.04*bay,start+1.13,.55);
    if(bay>0){
      mark(bay,'ridge',[road(stations[bay-1],spring+radius,radius),crown],
        .008*gauge,.34,start+.91,.54);
      mark(bay,'eave',[road(stations[bay-1],spring+capRise,span),cap],
        .008*gauge,.38,start+.94,.55);
    }
  });
  return marks;
}

// Compose in the resting camera only on resize. Playing and plucking use
// the live camera to project this same installation.
export function composeCurb(w,h) {
  const ref=new Camera(), fwd=horizontalFwd(META.yaw);
  ref.set({yaw:META.yaw+CAM.yawOffset,pitch:CAM.pitch,fov:CAM.fov,pos:[
    META.pos[0]+fwd[0]*CAM.forward-fwd[2]*CAM.sidewalk,META.pos[1]+CAM.eyeH,
    META.pos[2]+fwd[2]*CAM.forward+fwd[0]*CAM.sidewalk,
  ]});
  const wide=clamp((w/h-.65)/1.05);
  function depthAt(x) {
    let lo=1.5,hi=45;
    for(let i=0;i<21;i++){
      const d=(lo+hi)/2;
      if(ref.project(road(d,0),w,h).x<x*w)lo=d;else hi=d;
    }
    return (lo+hi)/2;
  }
  const near=depthAt(mix(.045,.108,wide)),far=depthAt(mix(.92,.66,wide));
  const scale=(near+.35)/3.70;
  const point=(u,y,side=0)=>road(mix(near,far,u),y*scale,side);
  const span=mix(1.12,3.56,wide),pitch=mix(1.30,3.65,wide);
  const first=mix(near*1.02,5.55,wide);
  const stations=Array.from({length:4},(_,i)=>first+i*pitch/norm);
  const foot=-.71*scale,spring=mix(1.24,.29,wide);
  const specs=[
    {y:.83, entry:.055,width:.014,alpha:.61},
    {y:.31, entry:-.44,width:.009,alpha:.33},
    {y:-.28,entry:-.28,width:.010,alpha:.38},
    {y:-.71,entry:.01,width:.017,alpha:.65},
    {y:-.82,entry:.105,width:.010,alpha:.45},
  ];
  const paths=specs.map(({y,entry,width,alpha},i)=>{
    const bearing=i===3,height=y*scale;
    const join=bearing?Math.min(near*1.21,first-.18):near*1.21;
    const tip=road(join,height),tangent=road(join*.71,height);
    const firstDepth=.25*scale,handleDepth=join*.36;
    let lo=ref.pos[0]-8,hi=ref.pos[0]+2;
    for(let k=0;k<18;k++){
      const x=(lo+hi)/2;
      if(ref.project([x,0,.796-handleDepth],w,h).x<entry*w)lo=x;else hi=x;
    }
    const controls=[[ref.pos[0]-.12*scale,height,.796-firstDepth],[(lo+hi)/2,height,.796-handleDepth],tangent,tip];
    // The old lens-hugging approach ends before the first architectural joint.
    const approach=Array.from({length:56},(_,step)=>controls[0].map((v,k)=>
      cubic(v,controls[1][k],controls[2][k],controls[3][k],step/56)));
    return rail({side:'left',offset:0,height,width,alpha,start:join,approach,stations:bearing?stations:[]});
  });
  paths.push(
    rail({side:'right',offset:span-mix(.20,.97,wide),height:foot,width:.010,alpha:.44,start:1.40}),
    rail({side:'right',offset:span,height:foot,width:.015,alpha:.61,start:1.40,stations}),
  );
  // Run the mist past the last glyph so its tip fades in the street. These
  // are the centreline, vertical radius and depth of the bank, in world space.
  const origin=point(-.105,.04,-.42),top=point(-.105,1.19,-.42),tip=point(1.39,.02,-.30);
  const frost={origin,up:difference(top,origin),along:difference(tip,origin),
    thickness:across.map(v=>v*.51),scale};
  return {point,paths,marks:arcade(stations,span,foot,spring),frost,scale};
}
