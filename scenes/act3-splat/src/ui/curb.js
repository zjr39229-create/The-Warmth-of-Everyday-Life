import { Camera, horizontalFwd } from '../core/camera.js';
import { CAM, META, qf } from '../core/params.js';

// Points across a portal lie in a plane perpendicular to the measured curb.
const slope=.20, norm=Math.hypot(1,slope);
const across=[1/norm,0,slope/norm];
const road=(depth,y,side=0)=>[-3.20+slope*depth+across[0]*side,y,.796-depth+across[2]*side];
const mix=(a,b,t)=>a+(b-a)*t;
const clamp=t=>Math.max(0,Math.min(1,t));
const cubic=(a,b,c,d,t)=>mix(mix(mix(a,b,t),mix(b,c,t),t),mix(mix(b,c,t),mix(c,d,t),t),t);
const difference=(a,b)=>a.map((v,i)=>v-b[i]);

// The drawing has three weights. Tier 1 carries the masonry: the arch itself.
// Tier 2 carries the posts and the stones they stand on. Tier 3 carries the
// ties, the cornice and the oculus. Widths are world diameters in metres,
// alpha is the resting opacity the title animates to.
const ink={
  arch:[.019,.70], post:[.0125,.56], respond:[.013,.58], plinth:[.0145,.50],
  ring:[.0075,.46], cornice:[.0075,.40], ridge:[.0065,.32],
};
// The strings are the same structure seen along the road: two column ties,
// one springing tie, and the suspension cables that carry the title.
const tie={
  base:[.017,.66], baseRight:[.0155,.62], springing:[.0125,.55],
  inner:[.009,.36], high:[.011,.44], mid:[.0095,.38], low:[.0085,.33],
};

// A portal is a straight post carrying a true semicircle: the crown is a half
// circle of radius span/2 whose centre sits on the springing line, so both
// sides run dead vertical and meet the arch with a vertical tangent. The 16:9
// frame asks for an opening one and a half spans tall — a post one span high
// under the half span of the arch. A portrait frame is taller than it is wide
// and already full height, so there the post only grows until the nearest
// crown reaches the top margin; the four crowns stay inside the frame.
const OPENING=1.5;
const CAP_RISE=.40;         // capital rise, as a fraction of the half span
const CROWN_MARGIN=.04;     // portrait: keep this much frame above the near crown
const gaugeFor=span=>mix(.73,1,clamp((span-1.1)/2));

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
  return {side,offset,height,width,alpha,samples,pinned:stations.length};
}

// Four transverse portals of equal span. The nearest one passes overhead, the
// farther three settle into the canopy. The crowns and the capitals are joined
// along the road by a single continuous tie on each row.
function arcade(stations,{span,foot,spring}) {
  const radius=span/2, gauge=gaugeFor(span);
  const capRise=CAP_RISE*radius, capTop=spring+capRise;
  // The oculus is a true circle in the left spandrel, tangent to the post, to
  // the cornice level and to the arch, whose centre is the arch centre. A
  // circle of radius r at (R-r, H-r) from that centre satisfies
  // (R-r)^2+(H-r)^2=(R+r)^2, which has the closed form below. It sits on the
  // left shoulder because the right one now carries the capital and the
  // cornice, and the folio occupies that corner of the 16:9 frame: the ring
  // there would slide under the lettering as the pointer parallaxes.
  const ringRadius=radius*(Math.sqrt(1+capRise/radius)-1)**2;
  const contact=Math.atan2(capRise-ringRadius,radius-ringRadius);
  const ringCentre=[ringRadius,spring+capRise-ringRadius];
  // Keep the exact contact station on both curves so the section is tangent
  // to machine precision, not to within a sampling step.
  const unique=list=>{
    const out=[];
    for(const value of list.sort((a,b)=>a-b))
      if(!out.length || value-out[out.length-1]>1e-9)out.push(value);
    return out;
  };
  const angles=[contact],circleAngles=[0,contact,Math.PI/2,Math.PI,3*Math.PI/2];
  for(let i=0;i<=36;i++)angles.push(i*Math.PI/72);
  for(let i=0;i<=48;i++)circleAngles.push(i*Math.PI/24);
  // The touch station is on the far side of the ring centre from the arch.
  circleAngles.push(2*Math.PI-contact);
  const archAngles=unique(angles), ringAngles=unique(circleAngles);
  const marks=[];
  const width=name=>ink[name][0]*gauge, alpha=name=>ink[name][1];
  function mark(bay,part,points,name,delay,duration) {
    const samples=samplesFrom(points);
    marks.push({bay,part,samples,width:width(name),alpha:alpha(name),
      delay,duration,length:samples[samples.length-1].s});
  }
  stations.forEach((depth,bay)=>{
    const at=(x,y)=>road(depth,y,x);
    const start=1.17+bay*.29;
    for(const sign of [-1,1]){
      const leg=sign<0?0:span;
      const curve=archAngles.map(t=>at(radius+sign*radius*Math.cos(t),spring+radius*Math.sin(t)));
      mark(bay,sign<0?'arch-left':'arch-right',curve,'arch',start,.90);
      // Both posts are dead vertical and both carry the capital up to the
      // cornice level: the arch springs from the springing point on the shaft,
      // and no bar crosses the top of either bracket, so the spandrels stay
      // open. The oculus then has a post to touch on the left shoulder.
      const post=[at(leg,foot),at(leg,spring),at(leg,capTop)];
      mark(bay,sign<0?'post-left':'post-right',post,sign<0?'post':'respond',start-.12,.26);
    }
    for(const side of [0,span]){
      mark(bay,'foot',[road(depth-.095,foot,side),road(depth+.095,foot,side)],'plinth',start-.12,.24);
    }
    const ring=ringAngles.map(t=>at(ringCentre[0]+ringRadius*Math.cos(t),
      ringCentre[1]+ringRadius*Math.sin(t)));
    mark(bay,'oculus',ring,'ring',start+1.13,.55);
    // Keep the centre so the section can be checked as a true circle.
    marks[marks.length-1].circle={centre:at(ringCentre[0],ringCentre[1]),radius:ringRadius,level:capTop};
  });
  mark(0,'ridge',stations.map(d=>road(d,spring+radius,radius)),'ridge',2.06,.86);
  mark(0,'cornice',stations.map(d=>road(d,capTop,span)),'cornice',2.10,.90);
  return marks;
}

// Compose in the resting camera only on resize. Playing and plucking use
// the live camera to project this same installation.
export function composeCurb(w,h,options={}) {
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
  const foot=-.71*scale,radius=span/2;
  // Height of the straight post, foot to springing line. `archAspect` is a
  // debug switch: give it n and the opening becomes n spans tall in both
  // frames (n=1.5 is the 16:9 design, n=1.7 the tallest a portrait can hold).
  const aspect=options.archAspect ?? qf('archAspect',0);
  let post=OPENING*span-radius;
  if(aspect>0)post=aspect*span-radius;
  else if(w<=h){
    const crownAt=height=>ref.project(road(stations[0],foot+height+radius,radius),w,h).y;
    let lo=0,hi=8*span;
    for(let i=0;i<30;i++){
      const grow=(lo+hi)/2;
      if(crownAt(grow)>h*CROWN_MARGIN)lo=grow;else hi=grow;
    }
    post=(lo+hi)/2;
  }
  const spring=foot+post;
  const gauge=gaugeFor(span);
  const heights=[.83*scale,spring,-.28*scale,foot,-.82*scale];
  const specs=[
    {name:'high',entry:.055},
    {name:'springing',entry:-.44,pinned:true},
    {name:'mid',entry:-.28},
    {name:'base',entry:.01,pinned:true,bearing:true},
    {name:'low',entry:.105},
  ];
  const paths=specs.map(({name,entry,pinned,bearing},i)=>{
    const [resting,alpha]=tie[name],width=resting*gauge;
    const height=heights[i];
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
    return rail({side:'left',offset:0,height,width,alpha,start:join,
      approach,stations:pinned?stations:[]});
  });
  paths.push(
    rail({side:'right',offset:span-mix(.20,.97,wide),height:foot,width:tie.inner[0]*gauge,alpha:tie.inner[1],start:1.40}),
    rail({side:'right',offset:span,height:foot,width:tie.baseRight[0]*gauge,alpha:tie.baseRight[1],start:1.40,stations}),
  );
  // Run the mist past the last glyph so its tip fades in the street. These
  // are the centreline, vertical radius and depth of the bank, in world space.
  const origin=point(-.105,.04,-.42),top=point(-.105,1.19,-.42),tip=point(1.39,.02,-.30);
  const frost={origin,up:difference(top,origin),along:difference(tip,origin),
    thickness:across.map(v=>v*.51),scale};
  return {point,paths,marks:arcade(stations,{span,foot,spring}),frost,scale,gauge,
    span,spring,foot,radius,post,stations};
}
