import assert from 'node:assert/strict';

export async function checkCurbComposition(page) {
  // Compare compositor output with only the right installation switched off.
  // The simulation clock, splat frame, typography and left strings stay fixed.
  const group=page.locator('#strings g[mask]');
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

  // Same rendered instant, toggling the crystal material only on the final
  // fullscreen draw. This measures visible refraction/tint above 8/255.
  const glassPct=await page.evaluate(()=>{
    const gl=document.querySelector('canvas#c').getContext('webgl2');
    const draw=()=>window.__act3.advanceTo(window.__act3.state.t);
    const pixels=()=>{
      const data=new Uint8Array(gl.drawingBufferWidth*gl.drawingBufferHeight*4);
      gl.readPixels(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight,gl.RGBA,gl.UNSIGNED_BYTE,data);
      return data;
    };
    draw();const before=pixels(),program=gl.getParameter(gl.CURRENT_PROGRAM);
    const amount=gl.getUniformLocation(program,'uGlassAmount');
    if(!amount)throw Error('Expected title glass in the composite program');
    const original=gl.drawArrays;
    gl.drawArrays=function(...args){
      if(gl.getParameter(gl.CURRENT_PROGRAM)===program)gl.uniform2f(amount,0,0);
      original.apply(this,args);
    };
    let after;
    try{draw();after=pixels();}finally{delete gl.drawArrays;draw();}
    let changed=0;
    for(let i=0;i<before.length;i+=4)if(Math.max(...[0,1,2].map(k=>Math.abs(before[i+k]-after[i+k])))>8)changed++;
    return 400*changed/before.length;
  });
  console.log('curb composition',page.viewportSize(),{...lines,glassPct});
  assert(lines.strokes>120,'some of the right installation should be on screen');
  assert.equal(lines.overType,0,'right lines crossed the title');
  assert(glassPct>.25 && glassPct<27,'crystals should refract a local part of the avenue');
}
