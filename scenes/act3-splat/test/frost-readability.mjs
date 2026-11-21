// Use the actual projected glyphs. Measuring the title's bounding rectangle
// includes a great deal of open street, especially in the portrait layout.
export async function measureInk(page) {
  const face=page.locator('#inscription svg');
  await face.evaluate(node=>node.style.visibility='hidden');
  let backdrop;
  try { backdrop=await page.screenshot(); }
  finally { await face.evaluate(node=>node.style.removeProperty('visibility')); }
  const key=await page.addStyleTag({content:`
    #coda{background:#000}
    #strings,.folio,.colophon,#inscription small,#inscription footer{visibility:hidden}
    #inscription g:nth-of-type(1) text{fill:#f00}
    #inscription g:nth-of-type(2) text{fill:#0f0}
    #inscription g:nth-of-type(3) text{fill:#00f}
    #inscription g:nth-of-type(4) text{fill:#fff}
  `});
  let mask;
  try { mask=await page.screenshot(); }
  finally { await key.evaluate(node=>node.remove()); }
  return page.evaluate(async frames=>{
    const [back,ink]=await Promise.all(frames.map(async src=>{
      const im=new Image();im.src='data:image/png;base64,'+src;await im.decode();
      const canvas=document.createElement('canvas');canvas.width=im.width;canvas.height=im.height;
      const ctx=canvas.getContext('2d');ctx.drawImage(im,0,0);
      return ctx.getImageData(0,0,im.width,im.height).data;
    }));
    const linear=Array.from({length:256},(_,v)=>v<=10?v/3294.6:((v/255+.055)/1.055)**2.4);
    const lum=(r,g,b)=>.2126*linear[r]+.7152*linear[g]+.0722*linear[b];
    const white=lum(255,253,245)+.05,groups=[[],[],[],[]];
    for(let i=0;i<ink.length;i+=4){
      const r=ink[i],g=ink[i+1],b=ink[i+2];
      let k=-1;
      if(r>244 && g>244 && b>244)k=3;
      else if(r>244 && g<12 && b<12)k=0;
      else if(g>244 && r<12 && b<12)k=1;
      else if(b>244 && r<12 && g<12)k=2;
      if(k>=0)groups[k].push(white/(lum(back[i],back[i+1],back[i+2])+.05));
    }
    function summarize(values) {
      if(!values.length)throw Error('No solid ink pixels in the projected glyph');
      values.sort((a,b)=>a-b);
      return {pixels:values.length,median:+values[Math.floor(values.length*.5)].toFixed(2),
        weakPct:+(100*values.filter(x=>x<1.5).length/values.length).toFixed(2)};
    }
    return {all:summarize(groups.flat()),glyphs:groups.map(summarize)};
  },[backdrop,mask].map(b=>b.toString('base64')));
}
