import assert from 'node:assert/strict';

export async function checkCurbComposition(page) {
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
  console.log('curb composition',page.viewportSize(),{...lines,...frost});
  assert(lines.strokes>120,'some of the right installation should be on screen');
  assert.equal(lines.overType,0,'right lines crossed the title');
  assert(frost.instances>1000 && frost.changedPct>.25 && frost.changedPct<27);
  assert(frost.clearInteriorPct>3 && frost.clearInteriorPct<90,'expect distinct square grains throughout the wedge');
  assert(frost.meanOpacity>.12 && frost.meanOpacity<.8,'the grains should transmit the background');
}
