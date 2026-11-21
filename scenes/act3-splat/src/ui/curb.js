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

// A portal is drawn in one flat section and then stretched vertically about
// the springing line. The stretch is affine, so every contact of the section
// survives it: a circle stays tangent to the members it touched, a vertical
// stays vertical. That is how the oculus keeps touching the post and the arch
// while the opening gets taller than it is wide.
const CAP_RISE=.40;        // capital rise, as a fraction of the half span
const STRETCH_WIDE=2.00;   // 16:9 — the opening is 1.28 times taller than wide...
const STRETCH_NARROW=1.05; // ...but the portrait frame is already full height.
// One gauge for the whole drawing, so line weights stay a hierarchy in both
// frames: the arch is always the heaviest line, the ties always the lightest.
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
// farther three settle into the canopy. The crown and the capitals are joined
// along the road by a single continuous tie on each row.
function arcade(stations,{span,foot,spring,stretch}) {
  const radius=span/2, gauge=gaugeFor(span);
  const capRise=CAP_RISE*radius;
  const lift=y=>spring+stretch*(y-spring);
  const capTop=lift(spring+capRise);
  const half=radius, rise=stretch*radius;
  // The oculus stays a true circle, tangent to the post and to the arch. In
  // this section the arch is an ellipse (a, b), so the contact station is
  // found rather than constructed: the centre sits one radius off the post,
  // and the contact point is where the ellipse normal points at that centre.
  const ringRadius=.017*span;
  const normal=t=>{
    const m=Math.hypot(Math.cos(t)/half,Math.sin(t)/rise);
    return [Math.cos(t)/half/m,Math.sin(t)/rise/m];
  };
  const offPost=t=>half*(Math.cos(t)-1)+ringRadius*(1+normal(t)[0]);
  let lo=0,hi=Math.PI/2;
  for(let i=0;i<64;i++){const t=(lo+hi)/2;if(offPost(t)>0)lo=t;else hi=t;}
  const contact=(lo+hi)/2, n=normal(contact);
  const touch=[half+half*Math.cos(contact),spring+rise*Math.sin(contact)];
  const centre=[2*half-ringRadius,touch[1]+ringRadius*n[1]];
  const ringAngle=Math.atan2(-n[1],-n[0]);
  // Keep the exact contact station on both curves so the section is tangent
  // to machine precision, not to within a sampling step.
  const angles=[contact];
  const circleAngles=[0,Math.PI/2,ringAngle];
  for(let i=0;i<=36;i++)angles.push(i*Math.PI/72);
  for(let i=0;i<=48;i++)circleAngles.push(i*Math.PI/24);
  angles.sort((a,b)=>a-b);circleAngles.sort((a,b)=>a-b);
  const marks=[];
  const width=name=>ink[name][0]*gauge, alpha=name=>ink[name][1];
  function mark(bay,part,points,name,delay,duration) {
    const samples=samplesFrom(points);
    marks.push({bay,part,samples,width:width(name),alpha:alpha(name),
      delay,duration,length:samples[samples.length-1].s});
  }
  stations.forEach((depth,bay)=>{
    const at=(x,y)=>road(depth,lift(y),x);
    const start=1.17+bay*.29;
    for(const sign of [-1,1]){
      const leg=sign<0?0:span;
      const curve=angles.map(t=>at(radius+sign*radius*Math.cos(t),spring+radius*Math.sin(t)));
      mark(bay,sign<0?'arch-left':'arch-right',curve,'arch',start,.90);
      // The post runs down to its foot. On the right it continues past the
      // springing as the capital, whose top is the cornice the oculus hangs
      // from — there is no bar across the top of the bracket.
      const post=sign<0
        ? [road(depth,foot,leg),at(leg,spring)]
        : [road(depth,foot,leg),at(leg,spring),at(leg,spring+capRise)];
      mark(bay,sign<0?'post-left':'post-right',post,sign<0?'post':'respond',start-.12,.26);
    }
    for(const side of [0,span]){
      mark(bay,'foot',[road(depth-.095,foot,side),road(depth+.095,foot,side)],'plinth',start-.12,.24);
    }
    const ring=circleAngles.map(t=>road(depth,centre[1]+ringRadius*Math.sin(t),
      centre[0]+ringRadius*Math.cos(t)));
    mark(bay,'oculus',ring,'ring',start+1.13,.55);
    // The oculus is a circle in the portal plane, not a stretched oval: keep
    // its centre so the section can be checked as a true circle.
    marks[marks.length-1].circle={centre:road(depth,centre[1],centre[0]),radius:ringRadius};
    // Bay zero carries no bay-to-bay tie of its own: the two long ties added
    // below run the whole arcade, so only they aim at the road's vanishing point.
  });
  mark(0,'ridge',stations.map(d=>road(d,lift(spring+radius),radius)),'ridge',2.06,.86);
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
  const foot=-.71*scale,spring=mix(1.24,.29,wide),radius=span/2;
  // The opening height target. `archAspect` is a debug switch: 0 keeps the
  // design ratio, a number n asks for an opening n times as tall as it is
  // wide (n=2 is the literal 1:2 from the brief, which lifts every crown off
  // the top of the 16:9 frame and leaves the posts alone in view).
  const aspect=options.archAspect ?? qf('archAspect',0);
  const stretch=aspect>0
    ? Math.max(.40,(aspect*span-spring+foot)/radius)
    : mix(STRETCH_NARROW,STRETCH_WIDE,wide);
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
  return {point,paths,marks:arcade(stations,{span,foot,spring,stretch,gauge}),frost,scale,gauge,
    span,spring,foot,radius,stretch,stations};
}
