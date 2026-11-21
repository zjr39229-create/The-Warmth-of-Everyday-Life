import assert from 'node:assert/strict';

async function checkArcadeGeometry(page) {
  const result=await page.evaluate(async()=>{
    const {composeCurb}=await import('./src/ui/curb.js');
    const w=innerWidth,h=innerHeight,camera=window.__act3.camera;
    const {paths,marks}=composeCurb(w,h);
    const dist=(a,b)=>Math.hypot(...a.map((v,k)=>v-b[k]));
    const span=[],pitch=[],crowns=[];
    const legs=marks.filter(m=>m.part==='left-rib');
    let jointError=0;
    for(const leg of legs){
      const part=name=>marks.find(m=>m.bay===leg.bay && m.part===name).samples.map(s=>s.p);
      const left=part('left-rib'),right=part('right-rib'),ring=part('oculus'),cap=part('capital');
      span.push(dist(left[0],right[0]));
      if(leg.bay)pitch.push(dist(left[0],legs[leg.bay-1].samples[0].p));
      for(const foot of [left[0],right[0]]){
        const pins=paths.flatMap(p=>p.samples.filter(s=>s.mobility===0));
        jointError=Math.max(jointError,Math.min(...pins.map(s=>dist(s.p,foot))));
      }
      const toSegment=(p,a,b)=>{
        const v=b.map((x,k)=>x-a[k]);
        const t=Math.max(0,Math.min(1,v.reduce((s,x,k)=>s+x*(p[k]-a[k]),0)/dist(a,b)**2));
        return dist(p,a.map((x,k)=>x+t*v[k]));
      };
      jointError=Math.max(jointError,dist(left.at(-1),right.at(-1)),
        Math.min(...ring.map(p=>toSegment(p,cap[0],cap[1]))),
        Math.min(...ring.map(p=>toSegment(p,cap[1],cap[2]))),
        Math.min(...ring.map(p=>Math.min(...right.map(q=>dist(p,q))))));
      crowns.push(camera.project(left.at(-1),w,h));
    }
    // Recover the centre of each *drawn* SVG ribbon from its two edges. The
    // analytical vanishing point catches straight but differently aimed rails.
    let straightError=0;
    const vp=camera.project([camera.pos[0]+.2,camera.pos[1],camera.pos[2]-1],w,h);
    for(const path of document.querySelectorAll('.curb-right')){
      const n=path.getAttribute('d').match(/-?[\d.]+/g).map(Number),centres=[];
      for(let k=0;k<n.length/2;k+=2)centres.push([(n[k]+n[n.length-2-k])/2,(n[k+1]+n[n.length-1-k])/2]);
      const [ax,ay]=centres[0],dx=vp.x-ax,dy=vp.y-ay;
      for(const [x,y] of centres)straightError=Math.max(straightError,Math.abs(dx*(y-ay)-dy*(x-ax))/Math.hypot(dx,dy));
    }
    const clearance=legs[0].samples.at(-1).p[1]-legs[0].samples[0].p[1];
    const visibleCrowns=crowns.filter(({x,y,behind})=>!behind && x>=0 && x<=w && y>=0 && y<=h).length;
    const label=document.querySelector('.folio div').getBoundingClientRect();
    const shoulder=document.querySelector('.oculus').getBoundingClientRect();
    const labelGap=Math.hypot(Math.max(0,shoulder.left-label.right,label.left-shoulder.right),
      Math.max(0,shoulder.top-label.bottom,label.top-shoulder.bottom));
    return {bays:span.length,jointError,straightError,clearance,visibleCrowns,labelGap,
      spacingError:Math.max(Math.max(...pitch)-Math.min(...pitch),Math.max(...span)-Math.min(...span)),
      firstCrownY:crowns[0].y/h,lastCrownY:crowns.at(-1).y/h};
  });
  assert.equal(result.bays,4);assert(result.jointError<1e-7 && result.spacingError<1e-7);
  assert(result.straightError<.15,'projected straight rails should meet the road vanishing point');
  assert(result.firstCrownY<result.lastCrownY);
  const {width,height}=page.viewportSize();
  const aspect=width/height;
  if(aspect>=1.7 && aspect<=1.9){
    assert(result.clearance>=2.65 && result.firstCrownY<0 && result.visibleCrowns===3,
      'the near crown should pass overhead while the three farther crowns stay in view');
    assert(result.labelGap>3,'the nearest shoulder ring should clear the folio lettering');
  }else if(aspect>=.43 && aspect<=.50){
    assert(result.clearance>=2.8 && result.visibleCrowns===4,'portrait should contain all four crowns');
  }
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

  // Suppress only the instanced frost draw. Read the real scattering target
  // to distinguish open air and translucent particles inside the triangle.
  const frost=await page.evaluate(()=>{
    const gl=document.querySelector('canvas#c').getContext('webgl2');
    const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight;
    const draw=()=>window.__act3.advanceTo(window.__act3.state.t);
    const pixels=()=>{
      const data=new Uint8Array(gl.drawingBufferWidth*gl.drawingBufferHeight*4);
      gl.readPixels(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight,gl.RGBA,gl.UNSIGNED_BYTE,data);
      return data;
    };
    let layer,triangle,instances=0,suppress=false;
    const original=gl.drawArraysInstanced;
    gl.drawArraysInstanced=function(...args){
      const program=gl.getParameter(gl.CURRENT_PROGRAM);
      const location=gl.getUniformLocation(program,'uThickness');
      if(!location)return original.apply(this,args);
      if(suppress)return;
      original.apply(this,args);
      layer=pixels();instances=args[3];
      const uniform=name=>gl.getUniform(program,gl.getUniformLocation(program,name));
      const origin=uniform('uOrigin');origin[1]+=uniform('uLift');
      triangle=[[0,0,0],uniform('uHeight'),uniform('uAlong')].map(delta=>{
        const p=window.__act3.camera.project(origin.map((v,i)=>v+delta[i]),w,h);
        return [p.x,h-p.y];
      });
    };
    let before,after;
    try{draw();before=pixels();suppress=true;draw();after=pixels();}
    finally{delete gl.drawArraysInstanced;draw();}
    if(!layer)throw Error('Expected the frosted particle draw');
    const side=(a,b,x,y)=>(b[0]-a[0])*(y-a[1])-(b[1]-a[1])*(x-a[0]);
    const [a,b,c]=triangle,area=side(a,b,...c);
    let changed=0,interior=0,open=0,opacity=0;
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const i=(y*w+x)*4;
      if(Math.max(Math.abs(before[i]-after[i]),Math.abs(before[i+1]-after[i+1]),Math.abs(before[i+2]-after[i+2]))>8)changed++;
      if(Math.min(side(a,b,x,y)/area,side(b,c,x,y)/area,side(c,a,x,y)/area)<.075)continue;
      interior++;
      if(layer[i+3]===0)open++;
      else opacity+=.88*(1-Math.exp(-8*layer[i+3]/255));
    }
    return {instances,changedPct:100*changed/(w*h),clearInteriorPct:100*open/interior,meanOpacity:opacity/(interior-open)};
  });
  console.log('curb composition',page.viewportSize(),{...lines,...frost,...arcade});
  assert(lines.strokes>120,'some of the right installation should be on screen');
  assert.equal(lines.overType,0,'right lines crossed the title');
  assert(frost.instances>1000 && frost.changedPct>.25 && frost.changedPct<27);
  assert(frost.clearInteriorPct>3 && frost.clearInteriorPct<90,'expect distinct square grains throughout the wedge');
  assert(frost.meanOpacity>.12 && frost.meanOpacity<.8,'the grains should transmit the background');
}
