import assert from 'node:assert/strict';

// Geometry of the arcade as composed for the current viewport. Every joint is
// checked as a real contact: the post is dead vertical, the crown is a true
// semicircle of radius span/2 sitting on the springing line, and the oculus is
// a circle tangent to both. The foot of each post is a pinned sample on a
// string, so the pluck dies exactly there.
async function checkArcadeGeometry(page) {
  const result=await page.evaluate(async()=>{
    const {composeCurb}=await import('./src/ui/curb.js');
    const w=innerWidth,h=innerHeight,camera=window.__act3.camera;
    const curb=composeCurb(w,h);
    const {paths,marks,span,radius,spring,foot,stations}=curb;
    const dist=(a,b)=>Math.hypot(...a.map((v,k)=>v-b[k]));
    const toSegment=(p,a,b)=>{
      const v=b.map((x,k)=>x-a[k]);
      const t=Math.max(0,Math.min(1,v.reduce((s,x,k)=>s+x*(p[k]-a[k]),0)/dist(a,b)**2));
      return dist(p,a.map((x,k)=>x+t*v[k]));
    };
    const poly=arr=>arr.map(s=>s.p);
    const at=(part,bay)=>marks.find(m=>m.part===part && m.bay===bay);
    const onPoly=(p,line)=>Math.min(...line.slice(1).map((q,k)=>toSegment(p,line[k],q)));
    const bays=marks.filter(m=>m.part==='portal').length;
    const pins=paths.flatMap(path=>path.samples.filter(s=>s.mobility===0).map(s=>s.p));
    const spans=[],pitches=[],crowns=[],feet=[],springs=[];
    let feetGap=0,springGap=0,jointError=0,
      plinthGap=0,corniceGap=0,ridgeGap=0,archSpring=0,springTangent=0,
      verticalPost=0,semiCircle=0,springLevel=0,portalLenError=0;
    // Every horizontal straight member must run along the road; only the
    // cornice and the ridge do, so nothing crosses the spandrel level.
    const roadAxis=[.2/Math.hypot(1,.2),0,-1/Math.hypot(1,.2)];
    for(let bay=0;bay<bays;bay++){
      const portal=at('portal',bay);
      const piece=part=>portal.pieces.find(x=>x.part===part);
      const left=poly(piece('arch-left').samples),right=poly(piece('arch-right').samples);
      const postL=poly(piece('post-left').samples),postR=poly(piece('post-right').samples);
      const plinth=marks.filter(m=>m.part==='foot' && m.bay===bay).flatMap(m=>poly(m.samples));
      // The crown is a half circle of radius span/2 about a centre on the
      // springing line, and both quarters stop at the springing points.
      const centre=[-3.20+.20*stations[bay]+(1/Math.hypot(1,.2))*radius,spring,
        .796-stations[bay]+(.2/Math.hypot(1,.2))*radius];
      for(const point of [...left,...right]){
        semiCircle=Math.max(semiCircle,Math.abs(dist(point,centre)-radius));
        springLevel=Math.max(springLevel,spring-point[1]);
      }
      spans.push(dist(left[0],right[0]));
      if(bay)pitches.push(dist(left[0],poly(at('portal',bay-1).pieces.find(x=>x.part==='arch-left').samples)[0]));
      jointError=Math.max(jointError,dist(left.at(-1),right.at(-1)),
        dist(left.at(-1),centre.map((v,k)=>v+(k===1?radius:0))));
      crowns.push(camera.project(left.at(-1),w,h));
      // The post is a straight vertical: its x never moves. The arch springs
      // from the top of the post and leaves it vertically — two chords
      // extrapolate the tangent, so "steep but slanted" cannot pass.
      for(const post of [postL,postR])for(const point of post)
        verticalPost=Math.max(verticalPost,Math.abs(point[0]-post[0][0]));
      archSpring=Math.max(archSpring,dist(left[0],postL[1]),onPoly(right[0],postR));
      const slope=k=>(left[k][0]-left[0][0])/(left[k][1]-left[0][1]);
      springTangent=Math.max(springTangent,Math.abs(2*slope(1)-slope(2)));
      feet.push(postL[0],postR[0]);springs.push(left[0]);
      // The plinth stone runs through the foot, the cornice through the top of
      // the right post and the ridge through the crown.
      plinthGap=Math.max(plinthGap,onPoly(postL[0],plinth),onPoly(postR[0],plinth));
      ridgeGap=Math.max(ridgeGap,Math.min(...poly(at('ridge',0).samples).map(p=>dist(p,left.at(-1)))));
      // The cornice runs through the capitals, which are no longer drawn: use the
      // stored capital points instead of the (now spring-terminated) post tops.
      corniceGap=Math.max(corniceGap,onPoly(portal.capital.right,poly(at('cornice',0).samples)));
    }
    for(const point of feet)feetGap=Math.max(feetGap,Math.min(...pins.map(p=>dist(p,point))));
    for(const point of springs)springGap=Math.max(springGap,Math.min(...pins.map(p=>dist(p,point))));
    let crossBar=0;
    for(const mark of marks){
      if(mark.part==='portal')continue;
      if(mark.part==='ridge'||mark.part==='cornice'||mark.part==='foot'){/* checked below */}
      for(let k=1;k<mark.samples.length;k++){
        const a=mark.samples[k-1].p,b=mark.samples[k].p;
        const d=b.map((v,i)=>v-a[i]),len=Math.hypot(...d)||1;
        if(Math.abs(d[1])<1e-9)crossBar=Math.max(crossBar,1-Math.abs(d.reduce((s,v,i)=>s+v*roadAxis[i],0)/len));
      }
    }
    // Recover the centre of each *drawn* SVG ribbon from its two edges. The
    // left strings bend near the lens (56 approach samples) and then run
    // straight; only the straight part may be compared with the vanishing point.
    const vp=camera.project([camera.pos[0]+.2,camera.pos[1],camera.pos[2]-1],w,h);
    let straightError=0;
    for(const path of document.querySelectorAll('#strings path.curb-left, #strings path.curb-right')){
      const attr=path.getAttribute('d');
      if(!attr)continue;
      const n=attr.match(/-?[\d.]+/g).map(Number),centres=[];
      for(let k=0;k<n.length/2;k+=2)centres.push([(n[k]+n[n.length-2-k])/2,(n[k+1]+n[n.length-1-k])/2]);
      const skip=path.classList.contains('curb-left')?58:0;
      const [ax,ay]=centres[skip],dx=vp.x-ax,dy=vp.y-ay;
      for(const [x,y] of centres.slice(skip))
        straightError=Math.max(straightError,Math.abs(dx*(y-ay)-dy*(x-ax))/Math.hypot(dx,dy));
    }
    // The three line weights. Tier 1 is the arch, tier 2 the posts and their
    // ties, tier 3 the cornice, the ridge and the cables.
    const pieces=marks.flatMap(m=>m.pieces||[]);
    const pick=(part,key)=>pieces.filter(p=>p.part===part).map(p=>p[key]);
    const tiers={
      one:[...pick('arch-left','width'),...pick('arch-right','width')],
      two:[...pick('post-left','width'),...pick('post-right','width'),
        ...marks.filter(m=>m.part==='foot').map(m=>m.width),
        ...paths.filter(p=>p.pinned).map(p=>p.width)],
      three:marks.filter(m=>['ridge','cornice'].includes(m.part)).map(m=>m.width)
        .concat(paths.filter(p=>!p.pinned).map(p=>p.width)),
    };
    const tierAlpha={
      one:[...pick('arch-left','alpha'),...pick('arch-right','alpha')],
      two:[...pick('post-left','alpha'),...pick('post-right','alpha'),
        ...marks.filter(m=>m.part==='foot').map(m=>m.alpha),
        ...paths.filter(p=>p.pinned).map(p=>p.alpha)],
      three:marks.filter(m=>['ridge','cornice'].includes(m.part)).map(m=>m.alpha)
        .concat(paths.filter(p=>!p.pinned).map(p=>p.alpha)),
    };
    // A portal is one continuous polyline now: its length is exactly the two
    // posts plus the semicircle, with no double-counted springing joint.
    for(const m of marks){
      if(m.part!=='portal')continue;
      const len=part=>m.pieces.find(x=>x.part===part).samples.at(-1).s;
      const expected=len('post-left')+len('arch-left')+len('arch-right')+len('post-right');
      portalLenError=Math.max(portalLenError,Math.abs(m.length-expected));
    }
    const net=(spring+radius)-foot;
    const visibleCrowns=crowns.filter(({x,y,behind})=>!behind && x>=0 && x<=w && y>=0 && y<=h).length;
    const hasCapital=marks.some(m=>m.part==='capital');
    return {hasCapital,bays,jointError,archSpring,springTangent,verticalPost,semiCircle,
      springLevel,portalLenError,plinthGap,corniceGap,ridgeGap,
      feetGap,springGap,crossBar,straightError,clearance:net,openingRatio:net/span,
      visibleCrowns,folds:tiers,tierAlpha,
      crownY:crowns.map(c=>+c.y.toFixed(1)),
      firstCrownY:crowns[0].y/h,lastCrownY:crowns.at(-1).y/h,
      spacingError:Math.max(Math.max(...pitches)-Math.min(...pitches),Math.max(...spans)-Math.min(...spans)),
      marks:marks.length,strings:paths.length};
  });
  assert.equal(result.bays,4,'four transverse portals');
  assert.equal(result.marks,14,'one inverted-U portal and two feet per bay, plus the ridge and the cornice');
  assert.equal(result.strings,7,'five left strings and two right rails');
  assert(result.verticalPost<1e-12,'the posts are dead vertical');
  assert(result.springTangent<1e-4,'the arch leaves the post strictly vertical, not merely steep');
  assert(result.semiCircle<1e-6,'the crown is one semicircle of radius span/2 about a centre on the springing line');
  assert(result.springLevel<1e-9,'the arch is the upper half of that circle only');
  assert(result.jointError<1e-9,'both quarters meet at the crown and end on the springing line');
  assert(result.archSpring<1e-9,'the arch springs from the springing point of its post');
  assert(result.portalLenError<1e-6,'the inverted-U portal is one polyline: two posts + one semicircle, no junction gap: '+result.portalLenError);
  assert(result.plinthGap<1e-9,'the plinth runs through both feet');
  assert(result.corniceGap<1e-9,'the cornice runs through the capitals');
  assert(result.ridgeGap<1e-9,'the ridge runs through the crowns');
  assert(result.feetGap<1e-9,'every foot is a pinned sample of a string');
  assert(result.springGap<1e-9,'the springing tie is pinned at the springing points');
  assert.equal(result.hasCapital,false,'the bracket stub above the capital is gone');
  assert(result.crossBar<1e-9,'no transverse horizontal bar across the spandrel');
  assert(result.spacingError<1e-9,'equal spans on an equal beat');
  assert(result.straightError<.15,'every longitudinal line meets the road vanishing point');
  assert(Math.min(...result.folds.one)>Math.max(...result.folds.two),'the arch is the heaviest line');
  assert(Math.min(...result.folds.two)>Math.max(...result.folds.three),'posts outweigh ties and braces');
  assert(Math.min(...result.tierAlpha.one)>Math.max(...result.tierAlpha.two),'the arch is the most opaque line');
  assert(Math.min(...result.tierAlpha.two)>Math.max(...result.tierAlpha.three),'posts are more opaque than ties and braces');
  const {width,height}=page.viewportSize();
  const aspect=width/height;
  if(aspect>=1.7 && aspect<=1.9){
    assert(Math.abs(result.openingRatio-1.5)<=.05,
      'the 16:9 opening is one and a half times taller than it is wide: '+result.openingRatio);
    assert(result.clearance>=5.3,'the 16:9 opening clears five metres');
  }else if(aspect>=.43 && aspect<=.50){
    // The portrait frame is taller than the 16:9 design lets it be: the post
    // grows to the tallest value that still keeps all four crowns inside, so
    // the ratio comes out above 1:1.5 — reported, not bent into the 16:9 one.
    assert(result.openingRatio>1.5,'portrait keeps a taller-than-wide opening');
    assert(result.visibleCrowns===4,'portrait should contain all four crowns');
    assert(result.clearance>2.8,'portrait keeps a tall opening');
  }
  return result;
}

export async function checkCurbComposition(page) {
  const arcade=await checkArcadeGeometry(page);
  // Compare compositor output with only the right installation switched off.
  // The simulation clock, the street frame and the left strings stay fixed.
  const group=page.locator('#strings g[mask="url(#right-curb-clearance)"]');
  const withLines=await page.screenshot();
  await group.evaluate(el=>el.style.visibility='hidden');
  const withoutLines=await page.screenshot();
  await group.evaluate(el=>el.style.visibility='');
  const lines=await page.evaluate(async images=>{
    const w=innerWidth,h=innerHeight;
    const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    const [a,b]=await Promise.all(images.map(async data=>{
      const im=new Image();im.src='data:image/png;base64,'+data;await im.decode();
      ctx.drawImage(im,0,0);return ctx.getImageData(0,0,w,h).data;
    }));
    const corners=[...document.querySelector('#right-curb-clearance polygon').points];
    const cx=corners.reduce((s,p)=>s+p.x,0)/4,cy=corners.reduce((s,p)=>s+p.y,0)/4;
    ctx.clearRect(0,0,w,h);ctx.beginPath();
    for(const {x,y} of corners)ctx.lineTo(cx+.98*(x-cx),cy+.98*(y-cy));
    ctx.closePath();ctx.fill();
    const title=ctx.getImageData(0,0,w,h).data;
    let strokes=0,overType=0;
    for(let i=0;i<a.length;i+=4){
      if(Math.max(Math.abs(a[i]-b[i]),Math.abs(a[i+1]-b[i+1]),Math.abs(a[i+2]-b[i+2]))<=3)continue;
      strokes++;
      if(title[i+3]===255)overType++;
    }
    return {strokes,overType};
  },[withLines,withoutLines].map(x=>x.toString('base64')));
  console.log('curb composition',page.viewportSize(),{...lines,...arcade});
  assert(lines.strokes>120,'some of the right installation should be on screen');
  assert.equal(lines.overType,0,'right lines crossed the title');
}
