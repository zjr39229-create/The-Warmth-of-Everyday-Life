import assert from 'node:assert/strict';
import {measureInk} from './frost-readability.mjs';

// Geometry of the arcade as composed for the current viewport. Every joint is
// checked as a real contact: the arch springs from the post, both halves meet
// at the crown, and the oculus touches the post and the arch. The foot of each
// post is a pinned sample on a string, so the pluck dies exactly there.
async function checkArcadeGeometry(page) {
  const result=await page.evaluate(async()=>{
    const {composeCurb}=await import('./src/ui/curb.js');
    const w=innerWidth,h=innerHeight,camera=window.__act3.camera;
    const curb=composeCurb(w,h);
    const {paths,marks,span,radius,spring,foot,stretch}=curb;
    const dist=(a,b)=>Math.hypot(...a.map((v,k)=>v-b[k]));
    const toSegment=(p,a,b)=>{
      const v=b.map((x,k)=>x-a[k]);
      const t=Math.max(0,Math.min(1,v.reduce((s,x,k)=>s+x*(p[k]-a[k]),0)/dist(a,b)**2));
      return dist(p,a.map((x,k)=>x+t*v[k]));
    };
    const poly=arr=>arr.map(s=>s.p);
    const at=(part,bay)=>marks.find(m=>m.part===part && m.bay===bay);
    const bays=marks.filter(m=>m.part==='arch-left').length;
    const pins=paths.flatMap(path=>path.samples.filter(s=>s.mobility===0).map(s=>s.p));
    const spans=[],pitches=[],crowns=[];
    let feetGap=0,springGap=0,jointError=0,ringTangency=0,
      ringOnPost=0,ringRound=0,plinthGap=0,corniceGap=0,ridgeGap=0,archSpring=0,springTangent=0;
    const feet=[],springs=[];
    // The ties below are the drawing's longitudinal members: their sections
    // must aim at the road's vanishing point like the two right rails do.
    const roadAxis=[.2/Math.hypot(1,.2),0,-1/Math.hypot(1,.2)];
    const topOf=pt=>Math.max(...pt.map(q=>q.y));
    for(let bay=0;bay<bays;bay++){
      const left=poly(at('arch-left',bay).samples),right=poly(at('arch-right',bay).samples);
      const postL=poly(at('post-left',bay).samples),postR=poly(at('post-right',bay).samples);
      const ring=poly(at('oculus',bay).samples);
      const plinth=marks.filter(m=>m.part==='foot' && m.bay===bay).flatMap(m=>poly(m.samples));
      const onPoly=(p,line)=>Math.min(...line.slice(1).map((q,k)=>toSegment(p,line[k],q)));
      spans.push(dist(left[0],right[0]));
      if(bay)pitches.push(dist(left[0],poly(at('arch-left',bay-1).samples)[0]));
      // Both halves share the crown exactly, with a horizontal tangent.
      jointError=Math.max(jointError,dist(left.at(-1),right.at(-1)));
      crowns.push(camera.project(left.at(-1),w,h));
      // The arch springs from the springing line of its post: same point, and
      // the section leaves it vertically. Two chords extrapolate the tangent,
      // so a steep-but-slanted departure cannot pass as a vertical one.
      archSpring=Math.max(archSpring,dist(left[0],postL.at(-1)),onPoly(right[0],postR));
      const slope=(k)=>(left[k][0]-left[0][0])/(left[k][1]-left[0][1]);
      springTangent=Math.max(springTangent,Math.abs(2*slope(1)-slope(2)));
      // The oculus is a true circle, tangent to the post and to the arch.
      ringOnPost=Math.max(ringOnPost,Math.min(...ring.map(p=>onPoly(p,postR))));
      ringTangency=Math.max(ringTangency,Math.min(...ring.map(p=>onPoly(p,right))));
      const circle=at('oculus',bay).circle;
      ringRound=Math.max(ringRound,Math.max(...ring.map(p=>Math.abs(dist(p,circle.centre)-circle.radius))));
      feet.push(postL[0],postR[0]);springs.push(left[0]);
      // The plinth stone runs through the foot, the cornice through the top of
      // the right post and the ridge through the crown.
      plinthGap=Math.max(plinthGap,onPoly(postL[0],plinth),onPoly(postR[0],plinth));
      ridgeGap=Math.max(ridgeGap,Math.min(...poly(at('ridge',0).samples).map(p=>dist(p,left.at(-1)))));
      corniceGap=Math.max(corniceGap,onPoly(postR.at(-1),poly(at('cornice',0).samples)));
    }
    for(const footPt of feet)feetGap=Math.max(feetGap,Math.min(...pins.map(p=>dist(p,footPt))));
    for(const springPt of springs)springGap=Math.max(springGap,Math.min(...pins.map(p=>dist(p,springPt))));
    // No transverse bar across the spandrel. Curved members are exempt (a
    // circle has horizontal chords); every straight member that runs level
    // must run along the road, so only the cornice and the ridge do.
    let crossBar=0;
    for(const mark of marks){
      if(mark.part==='oculus'||mark.part.startsWith('arch-'))continue;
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
    // ties, tier 3 the cornice, the ridge, the oculus and the cables.
    const widths=[],alphas=[];
    for(const m of marks)widths.push([m.part,m.width]),alphas.push([m.part,m.alpha]);
    for(const p of paths)widths.push(['string',p.width]),alphas.push(['string',p.alpha]);
    const tier=(list,names)=>list.filter(([part])=>names.includes(part)).map(([,v])=>v);
    const tiers={
      one:tier(widths,['arch-left','arch-right']),
      two:tier(widths,['post-left','post-right','foot']).concat(paths.filter(p=>p.side==='left'&&p.pinned).map(p=>p.width),
        paths.filter(p=>p.side==='right'&&p.pinned).map(p=>p.width)),
      three:tier(widths,['oculus','ridge','cornice']).concat(paths.filter(p=>!p.pinned).map(p=>p.width)),
    };
    const tierAlpha={
      one:tier(alphas,['arch-left','arch-right']),
      two:tier(alphas,['post-left','post-right','foot']).concat(paths.filter(p=>p.side==='left'&&p.pinned).map(p=>p.alpha),
        paths.filter(p=>p.side==='right'&&p.pinned).map(p=>p.alpha)),
      three:tier(alphas,['oculus','ridge','cornice']).concat(paths.filter(p=>!p.pinned).map(p=>p.alpha)),
    };
    const net=(spring+stretch*radius)-foot;
    const visibleCrowns=crowns.filter(({x,y,behind})=>!behind && x>=0 && x<=w && y>=0 && y<=h).length;
    const label=document.querySelector('.folio div').getBoundingClientRect();
    const rings=marks.filter(m=>m.part==='oculus').map(m=>{
      const pts=m.samples.map(s=>camera.project(s.p,w,h));
      return {left:Math.min(...pts.map(p=>p.x)),right:Math.max(...pts.map(p=>p.x)),
        top:Math.min(...pts.map(p=>p.y)),bottom:Math.max(...pts.map(p=>p.y))};
    });
    const labelGap=Math.min(...rings.map(r=>Math.hypot(
      Math.max(0,r.left-label.right,label.left-r.right),
      Math.max(0,r.top-label.bottom,label.top-r.bottom))));
    // The literal 1:2 from the brief: opening twice as tall as it is wide.
    const literal=composeCurb(w,h,{archAspect:2});
    const literalNet=(literal.spring+literal.stretch*literal.radius)-literal.foot;
    const literalCrowns=literal.marks.filter(m=>m.part==='arch-left')
      .map(m=>camera.project(m.samples.at(-1).p,w,h));
    const hasCapital=marks.some(m=>m.part==='capital');
    return {hasCapital,bays,jointError,archSpring,springTangent,ringTangency,ringOnPost,ringRound,plinthGap,
      corniceGap,ridgeGap,feetGap,springGap,crossBar,straightError,clearance:net,
      stretch,openingRatio:net/span,visibleCrowns,labelGap,folds:tiers,tierAlpha,
      firstCrownY:crowns[0].y/h,lastCrownY:crowns.at(-1).y/h,
      spacingError:Math.max(Math.max(...pitches)-Math.min(...pitches),Math.max(...spans)-Math.min(...spans)),
      literalRatio:literalNet/literal.span,
      literalCrownsOffTop:literalCrowns.every(c=>c.behind||c.y<0),
      stagger:widths.length,
      marks:marks.length,strings:paths.length};
  });
  assert.equal(result.bays,4,'four transverse portals');
  assert(result.jointError<1e-9,'arch halves meet at the crown with a horizontal tangent');
  assert(result.archSpring<1e-9,'the arch springs from the springing point of its post');
  assert(result.springTangent<1e-4,'the arch leaves the post strictly vertical, not merely steep');
  assert(result.ringTangency<1e-9,'the oculus is tangent to the arch');
  assert(result.ringOnPost<1e-9,'the oculus is tangent to the post');
  assert(result.ringRound<1e-9,'the oculus stays a circle');
  assert(result.plinthGap<1e-9,'the plinth runs through both feet');
  assert(result.corniceGap<1e-9,'the cornice runs through the capitals');
  assert(result.ridgeGap<1e-9,'the ridge runs through the crowns');
  assert(result.feetGap<1e-9,'every foot is a pinned sample of a string');
  assert(result.springGap<1e-9,'the springing tie is pinned at the springing points');
  assert.equal(result.hasCapital,false,'the bracket stub above the capital is gone');
  assert(result.crossBar<1e-9,'no transverse horizontal bar across the spandrel');
  assert(result.spacingError<1e-9,'equal spans on an equal beat');
  assert(result.straightError<.15,'every longitudinal line meets the road vanishing point');
  assert.equal(result.marks,30,'four portals: two arch halves, two posts, two feet and one oculus each, plus two ties');
  assert.equal(result.strings,7,'five left strings and two right rails');
  const {width,height}=page.viewportSize();
  const aspect=width/height;
  const folds=result.folds,tierAlpha=result.tierAlpha;
  assert(Math.min(...folds.one)>Math.max(...folds.two),'the arch is the heaviest line');
  assert(Math.min(...folds.two)>Math.max(...folds.three),'posts outweigh ties and braces');
  assert(Math.min(...tierAlpha.one)>Math.max(...tierAlpha.two),'the arch is the most opaque line');
  assert(Math.min(...tierAlpha.two)>Math.max(...tierAlpha.three),'posts are more opaque than ties and braces');
  if(aspect>=1.7 && aspect<=1.9){
    assert.equal(result.stretch,2,'16:9 takes the design rise: one span of vertical radius');
    assert(result.openingRatio>1.24 && result.openingRatio<1.32,
      'the opening is about 1.28 times taller than it is wide, the readable take on 1:2');
    assert(result.clearance>=4.5,'the opening clears four and a half metres');
    assert(result.firstCrownY<0 && result.visibleCrowns===2,
      'the near two crowns rise out of frame, the far two settle into the canopy');
    assert(Math.abs(result.literalRatio-2)<1e-12,'the literal reading is exactly 1:2');
    assert(result.literalCrownsOffTop,'the literal 1:2 lifts every crown off the top of the frame');
  }else if(aspect>=.43 && aspect<=.50){
    assert(result.stretch<1.1,'the portrait frame is already full height, so the rise is capped');
    assert(result.clearance>=2.9 && result.visibleCrowns===4,'portrait should contain all four crowns');
  }
  assert(result.labelGap>3,'no shoulder ring should touch the folio lettering');
  return result;
}

export async function checkCurbComposition(page) {
  const arcade=await checkArcadeGeometry(page);
  // Compare compositor output with only the right installation switched off.
  // The simulation clock, splat frame, typography and left strings stay fixed.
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

  // Compare the complete material on/off at the same simulation time.
  // Only pixels reached by the bilinearly sampled field may change.
  const frost=await page.evaluate(async()=>{
    const {FrostField}=await import('./src/gfx/frost-field.js');
    const gl=document.querySelector('canvas#c').getContext('webgl2');
    const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight;
    const draw=()=>window.__act3.advanceTo(window.__act3.state.t);
    const pixels=(width,height)=>{
      const data=new Uint8Array(width*height*4);
      gl.readPixels(0,0,width,height,gl.RGBA,gl.UNSIGNED_BYTE,data);
      return data;
    };
    let layer,fw,fh,instances,withMist,withoutMist;
    const original=FrostField.prototype.render;
    FrostField.prototype.render=function(...args){
      const texture=original.apply(this,args);
      fw=this.target.w;fh=this.target.h;instances=this.count;layer=pixels(fw,fh);
      return texture;
    };
    try{
      draw();withMist=pixels(w,h);
      FrostField.prototype.render=()=>null;draw();withoutMist=pixels(w,h);
    }finally{FrostField.prototype.render=original;draw();}
    let changed=0,outside=0,streetEdge=0,wet=0,cuts=0,soft=0;
    for(let i=0;i<layer.length;i+=4){
      const tau=layer[i+3];
      if(tau<=5)continue;
      wet++;
      if(layer[i+2]/tau>.25)cuts++;
      if(layer[i+2]===0)soft++;
    }
    const alpha=(x,y)=>layer[(Math.min(fh-1,Math.max(0,y))*fw+Math.min(fw-1,Math.max(0,x)))*4+3];
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const i=(y*w+x)*4;
      const diff=Math.max(Math.abs(withMist[i]-withoutMist[i]),Math.abs(withMist[i+1]-withoutMist[i+1]),
        Math.abs(withMist[i+2]-withoutMist[i+2]));
      if(diff<=3)continue;
      if(diff>8)changed++;
      // Leave the right-hand avenue in landscape and the near road at the
      // bottom of the two-column portrait print open to the scan.
      if(w>h ? x>w*.82 : y<h*.08)streetEdge++;
      const fx=Math.floor((x+.5)*fw/w-.5),fy=Math.floor((y+.5)*fh/h-.5);
      if(!(alpha(fx,fy)||alpha(fx+1,fy)||alpha(fx,fy+1)||alpha(fx+1,fy+1)))outside++;
    }
    return {instances,field:[fw,fh],changedPct:100*changed/(w*h),outside,streetEdge,
      softPct:100*soft/wet,cutPct:100*cuts/wet};
  });
  const ink=await measureInk(page);
  console.log('curb composition',page.viewportSize(),{...lines,...frost,...arcade,ink:ink.all});
  assert(lines.strokes>120,'some of the right installation should be on screen');
  assert.equal(lines.overType,0,'right lines crossed the title');
  assert(frost.instances>0 && frost.instances<1600 && Math.max(...frost.field)<=1024);
  assert(frost.changedPct>1 && frost.changedPct<75 && frost.outside===0,'mist should affect only its part of the avenue');
  assert.equal(frost.streetEdge,0,'the open street outside the title should retain its colour and detail');
  assert(frost.softPct>10 && frost.cutPct>1,'both diffuse mist and refracting facets should be present');
  assert(ink.all.median>2.6 && ink.all.weakPct<15,'sunlit foliage should separate from the white ink');
  assert(ink.glyphs.every(g=>g.pixels>150 && g.median>2.3));
}
