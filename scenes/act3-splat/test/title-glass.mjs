// 标题玻璃字的验收：可读性不再依赖「实心白像素」。
//
// 旧判据（measureInk）要求 r,g,b>244 的实心白，字一旦半透明 + 模糊就取不到样本。
// 新判据用三层同帧图：
//  1) composite   ：玻璃衬底 + 前层白字（真实出片）
//  2) substrate   ：只藏 DOM 白字，玻璃层仍在（canvas 里的玻璃与 DOM 无关）
//  3) street      ：关掉玻璃层（GFX.glassOn=false）并藏整块题签 = 裸街景
// 再注入纯色把所有字形临时填实，得到与投影一致的「字形掩膜」。
// 于是可读性 = 字形像素上 (composite / substrate) 的亮度比：白字必须从它自己的
// 玻璃衬底里分离出来；同时报告 (substrate / street)，即玻璃衬底对亮叶的吸收量。
//
// 另测：玻璃层开/关的同帧差分（证明背后街景真的被磨砂/错位）、硬 clip 白块。
import assert from 'node:assert/strict';

export const MEASURE_JS = async ([comp,sub,street,maskFrame,opt]) => {
  const load=async data=>{
    const im=new Image();im.src='data:image/png;base64,'+data;await im.decode();
    const c=document.createElement('canvas');c.width=im.width;c.height=im.height;
    const ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(im,0,0);
    return ctx.getImageData(0,0,im.width,im.height).data;
  };
  const [A,B,C,M]=await Promise.all([comp,sub,street,maskFrame].map(load));
  const w=opt.width,h=opt.height;
  const linear=Array.from({length:256},(_,v)=>v<=10?v/3294.6:((v/255+.055)/1.055)**2.4);
  const lum=(r,g,b)=>.2126*linear[r]+.7152*linear[g]+.0722*linear[b];
  const groups=[[],[],[],[]],over=[[],[],[],[]],sub2=[[],[],[],[]];
  let pixels=0,hard=0,hardOut=0,glassPix=0;
  const mask=new Uint8Array(w*h);
  for(let i=0,p=0;i<M.length;i+=4,p++){
    const r=M[i],g=M[i+1],b=M[i+2];
    let k=-1;
    if(r>200&&g<40&&b<40)k=0;
    else if(g>200&&r<40&&b<40)k=1;
    else if(b>200&&r<40&&g<40)k=2;
    else if(r>200&&g>200&&b>200)k=3;
    if(k<0)continue;
    mask[p]=1;pixels++;
    const ratio=(lum(A[i],A[i+1],A[i+2])+.05)/(lum(B[i],B[i+1],B[i+2])+.05);
    groups[k].push(ratio);
    over[k].push((lum(A[i],A[i+1],A[i+2])+.05)/(lum(C[i],C[i+1],C[i+2])+.05));
    sub2[k].push((lum(B[i],B[i+1],B[i+2])+.05)/(lum(C[i],C[i+1],C[i+2])+.05));
  }
  // 硬 clip：不在字形（外扩 4px）内的像素，三个通道都 ≥252 = 白块
  const near=new Uint8Array(w*h);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    if(!mask[y*w+x])continue;
    for(let dy=-4;dy<=4;dy++)for(let dx=-4;dx<=4;dx++){
      const yy=y+dy,xx=x+dx;
      if(yy>=0&&yy<h&&xx>=0&&xx<w)near[yy*w+xx]=1;
    }
  }
  // 玻璃区：字形外扩 56px 的盒子（玻璃模糊/错位只会在这里）
  let minx=w,maxx=0,miny=h,maxy=0;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(mask[y*w+x]){
    if(x<minx)minx=x;if(x>maxx)maxx=x;if(y<miny)miny=y;if(y>maxy)maxy=y;
  }
  const box=[Math.max(0,minx-56),Math.max(0,miny-56),Math.min(w-1,maxx+56),Math.min(h-1,maxy+56)];
  for(let y=box[1];y<=box[3];y++)for(let x=box[0];x<=box[2];x++){
    const i=(y*w+x)*4;glassPix++;
    if(Math.min(A[i],A[i+1],A[i+2])>=252&&!near[y*w+x])hardOut++;
    if(Math.min(A[i],A[i+1],A[i+2])>=252)hard++;
  }
  const sum=values=>{
    if(!values.length)throw Error('no glyph pixels in the projected glyph');
    const s=values.slice().sort((a,b)=>a-b);
    const mean=values.reduce((a,b)=>a+b,0)/values.length;
    return {pixels:values.length,median:+s[Math.floor(s.length*.5)].toFixed(2),
      mean:+mean.toFixed(2),weakPct:+(100*values.filter(v=>v<1.5).length/values.length).toFixed(2)};
  };
  return {
    all:sum(groups.flat()),glyphs:groups.map(sum),maskPixels:pixels,
    overStreet:sum(over.flat()),substrateVsStreet:sum(sub2.flat()),
    glassRegion:{pixels:glassPix,hardPct:+(100*hard/glassPix).toFixed(2),
      hardOutsideInkPct:+(100*hardOut/glassPix).toFixed(3)},
  };
};

async function grab(page){return (await page.screenshot()).toString('base64');}
/** 等两帧合成：canvas 是 desynchronized，截图前要保证本帧已提交 */
async function settle(page){
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
}

/** 跑完三层同帧 + 掩膜，返回可读性指标（调用前应把时间冻住：TIME.speed=0） */
export async function measureTitleGlass(page){
  const size=page.viewportSize();
  const t=await page.evaluate(()=>window.__act3.state.t);
  const redraw=async()=>page.evaluate(t=>window.__act3.advanceTo(t),t);
  const face=page.locator('#inscription svg');
  // 1) 出片（玻璃 + 白字）
  await settle(page);
  const comp=await grab(page);
  // 2) 玻璃衬底（藏 DOM 白字）
  await face.evaluate(n=>{n.style.visibility='hidden';});
  await settle(page);
  const substrate=await grab(page);
  await face.evaluate(n=>{n.style.removeProperty('visibility');});
  // 3) 裸街景（关玻璃 + 藏整块题签）
  const gfx=await page.evaluate(()=>{
    const G=window.__act3.params.GFX;const prev=G.glassOn;G.glassOn=false;return prev??null;
  });
  const insc=page.locator('#inscription');
  await insc.evaluate(n=>{n.style.visibility='hidden';});
  await redraw();
  await settle(page);
  const street=await grab(page);
  // 4) 纯色掩膜（与投影同位置的字形；先把题签恢复可见）
  await insc.evaluate(n=>{n.style.removeProperty('visibility');});
  const key=await page.addStyleTag({content:`
    #c{visibility:hidden}
    #coda{background:#000}
    #strings,.folio,.colophon,#echo,#inscription small,#inscription footer{visibility:hidden}
    #inscription svg text{opacity:1!important;filter:none!important}
    #inscription g:nth-of-type(1) text{fill:#f00}
    #inscription g:nth-of-type(2) text{fill:#0f0}
    #inscription g:nth-of-type(3) text{fill:#00f}
    #inscription g:nth-of-type(4) text{fill:#fff}
  `});
  await redraw();
  await settle(page);
  const mask=await grab(page);
  await key.evaluate(n=>n.remove());
  // 复原
  await page.evaluate(prev=>{window.__act3.params.GFX.glassOn=prev??true;},gfx);
  await redraw();
  const result=await page.evaluate(MEASURE_JS,[comp,substrate,street,mask,
    {width:size.width,height:size.height}]);
  return result;
}

/** 玻璃层开/关的同帧差分：返回变化面积比与变化范围（同帧、时间冻结） */
export async function measureGlassDelta(page){
  const t=await page.evaluate(()=>window.__act3.state.t);
  const redraw=async()=>page.evaluate(t=>window.__act3.advanceTo(t),t);
  await settle(page);
  const on=(await page.screenshot()).toString('base64');
  await page.evaluate(()=>{window.__act3.params.GFX.glassOn=false;});
  await redraw();
  await settle(page);
  const off=(await page.screenshot()).toString('base64');
  await page.evaluate(()=>{window.__act3.params.GFX.glassOn=true;});
  await redraw();
  return page.evaluate(async([a,b])=>{
    const load=async data=>{
      const im=new Image();im.src='data:image/png;base64,'+data;await im.decode();
      const c=document.createElement('canvas');c.width=im.width;c.height=im.height;
      const x=c.getContext('2d',{willReadFrequently:true});x.drawImage(im,0,0);
      return x.getImageData(0,0,im.width,im.height).data;
    };
    const [A,B]=await Promise.all([load(a),load(b)]);
    let changed=0,sumDelta=0,maxx=0,maxy=0,minx=1e9,miny=1e9;
    for(let i=0,p=0;i<A.length;i+=4,p++){
      const d=Math.max(Math.abs(A[i]-B[i]),Math.abs(A[i+1]-B[i+1]),Math.abs(A[i+2]-B[i+2]));
      if(d<=3)continue;
      changed++;sumDelta+=d;
      const x=p%innerWidth,y=Math.floor(p/innerWidth);
      if(x<minx)minx=x;if(x>maxx)maxx=x;if(y<miny)miny=y;if(y>maxy)maxy=y;
    }
    return {changedPct:+(100*changed/(A.length/4)).toFixed(1),
      meanDelta:+(sumDelta/Math.max(1,changed)).toFixed(1),
      bounds:[minx,miny,maxx,maxy]};
  },[on,off]);
}

// ------------------------------------------------------------------ 命令行
// node test/title-glass.mjs [--out=dir]
// 必须在 run-browser-test.ps1 下跑：pwsh -NoProfile -File E:\Integration\_work\tools\run-browser-test.ps1 -Name glass -TimeoutSec 900 -Command "node test/title-glass.mjs"
async function main(){
  const {createServer}=await import('node:http');
  const {createReadStream}=await import('node:fs');
  const {mkdir,readFile,copyFile}=await import('node:fs/promises');
  const {createRequire}=await import('node:module');
  const path=await import('node:path');
  const {fileURLToPath}=await import('node:url');
  const root=fileURLToPath(new URL('../',import.meta.url));
  const outArg=process.argv.find(a=>a.startsWith('--out='));
  const out=outArg?outArg.slice(6):path.join(root,'../../.tmp/act3-print/glass');
  await mkdir(out,{recursive:true});
  const before=path.join(root,'../../.tmp/act3-print/final-r3-stills');
  for(const [src,dst] of [['wide.jpg','before-wide-1440x810.jpg'],['narrow.jpg','before-narrow-390x844.jpg']]){
    await copyFile(path.join(before,src),path.join(out,dst)).catch(()=>{});
  }
  const {chromium}=createRequire(new URL('../../act1-phone/act1-scene/package.json',import.meta.url))('playwright-core');
  const server=createServer(async(req,res)=>{
    const file=path.resolve(root,'.'+new URL(req.url,'http://localhost').pathname);
    if(!file.startsWith(path.resolve(root)+path.sep)){res.writeHead(403).end();return;}
    try{
      const info=await (await import('node:fs/promises')).stat(file);
      res.writeHead(200,{'Content-Length':info.size,'Content-Type':({'.js':'text/javascript','.html':'text/html','.css':'text/css','.jpg':'image/jpeg','.png':'image/png','.bin':'application/octet-stream','.json':'application/json'})[path.extname(file)]||'application/octet-stream'});
      createReadStream(file).pipe(res);
    }catch{res.writeHead(404).end();}
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  let browser;
  try{
    browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',args:['--use-angle=d3d11']});
    const report={};
    for(const [name,w,h] of [['wide-1440x810',1440,810],['narrow-390x844',390,844]]){
      const page=await browser.newPage({viewport:{width:w,height:h}});
      page.setDefaultTimeout(20000);
      const errors=[];page.on('pageerror',e=>errors.push(String(e)));
      await page.goto('http://127.0.0.1:'+server.address().port+'/viewer.html?preload=1&scale=0.85');
      await page.waitForFunction(()=>window.__act3?.ready()||document.querySelector('#err').textContent,{},{polling:100});
      const err=await page.locator('#err').textContent();
      if(err)throw Error('page error: '+err);
      const photo=JSON.parse(await readFile(path.join(root,'test/fixtures/act2-photo.json'))).dataURL;
      await page.evaluate(url=>{for(const [type,payload] of [['photo',{dataURL:url}],['activate',{}]])window.postMessage({v:1,type,payload},location.origin);},photo);
      await page.waitForFunction(()=>window.__act3.state.started&&document.querySelector('#screenPhoto').src.startsWith('data:'),{},{polling:20});
      const seek=(time)=>page.evaluate(t=>window.__act3.advanceTo(t),time);
      // 走一遍真实时间轴（与 avenue-stills 同路径），再停在落定后的标题
      await seek(8);
      const button=await page.locator('.notice').boundingBox();
      await page.mouse.click(button.x+button.width/2,button.y+button.height/2);
      await seek(10.4);
      await page.locator('#reply').focus();
      await page.keyboard.insertText('这就来。');
      await seek(10.46);
      await page.keyboard.press('Enter');
      await seek(12.5);
      await page.mouse.click(30,Math.min(h-40,200));
      await seek(16.3);
      await page.evaluate(()=>{window.__act3.params.TIME.speed=0;});
      await page.evaluate(()=>window.__act3.advanceTo(window.__act3.state.t));
      await settle(page);
      await page.screenshot({path:path.join(out,name+'-writing.jpg')});
      await page.evaluate(()=>{window.__act3.params.TIME.speed=1;});
      await seek(20);
      // 冻住时间：之后的每一帧都是同一张图，同帧差分才有意义
      await page.evaluate(()=>{window.__act3.params.TIME.speed=0;});
      await page.evaluate(()=>window.__act3.advanceTo(window.__act3.state.t));
      report[name]={phase:await page.evaluate(()=>window.__act3.state.phase)};
      // ---- 定帧 ----
      await settle(page);
      await page.screenshot({path:path.join(out,name+'.jpg')});
      await page.screenshot({path:path.join(out,name+'-title-1x.png'),
        clip:{x:Math.round(w*.17),y:Math.round(h*.16),width:Math.min(760,w-Math.round(w*.17)-8),height:Math.min(430,h-Math.round(h*.16)-8)}});
      // 玻璃关
      await page.evaluate(()=>{window.__act3.params.GFX.glassOn=false;});
      await page.evaluate(()=>window.__act3.advanceTo(window.__act3.state.t));
      await settle(page);
      await page.screenshot({path:path.join(out,name+'-glassoff.jpg')});
      await page.evaluate(()=>{window.__act3.params.GFX.glassOn=true;});
      await page.evaluate(()=>window.__act3.advanceTo(window.__act3.state.t));
      // 玻璃层开/关差分图
      const delta=await measureGlassDelta(page);
      report[name].delta=delta;
      // 可读性
      const glass=await measureTitleGlass(page);
      report[name].glass=glass;
      // 差分图落盘
      const offSrc=await readFile(path.join(out,name+'-glassoff.jpg'));
      const onSrc=await readFile(path.join(out,name+'.jpg'));
      const png=await page.evaluate(async([a,b,d])=>{
        const load=async data=>{const im=new Image();im.src='data:image/jpeg;base64,'+data;await im.decode();
          const c=document.createElement('canvas');c.width=im.width;c.height=im.height;
          const x=c.getContext('2d',{willReadFrequently:true});x.drawImage(im,0,0);return x.getImageData(0,0,im.width,im.height);};
        const [A,B]=await Promise.all([load(a),load(b)]);
        const o=new ImageData(A.width,A.height);
        for(let i=0;i<A.data.length;i+=4){
          const dr=Math.abs(A.data[i]-B.data[i]),dg=Math.abs(A.data[i+1]-B.data[i+1]),db=Math.abs(A.data[i+2]-B.data[i+2]);
          const m=(dr+dg+db)/3;
          o.data[i]=Math.min(255,m*4); o.data[i+1]=Math.min(255,m*2); o.data[i+2]=Math.min(255,m*1);
          o.data[i+3]=255;
        }
        const c=document.createElement('canvas');c.width=A.width;c.height=A.height;
        c.getContext('2d').putImageData(o,0,0);
        return c.toDataURL('image/png');
      },[onSrc.toString('base64'),offSrc.toString('base64')]);
      await (await import('node:fs/promises')).writeFile(path.join(out,name+'-glass-diff.png'),
        Buffer.from(png.split(',')[1],'base64'));
      if(errors.length)report[name].errors=errors;
      await page.close();
    }
    console.log('REPORT '+JSON.stringify(report,null,2));
    await (await import('node:fs/promises')).writeFile(path.join(out,'report.json'),JSON.stringify(report,null,2));
    // ---- 断言 ----
    for(const [name] of [['wide-1440x810'],['narrow-390x844']]){
      const r=report[name];
      assert.equal(r.phase,'title',name+' should settle on the title');
      assert.deepEqual(r.errors??[],[]);
      assert(r.glass.all.median>2.6,'white type must separate from its glass substrate: '+r.glass.all.median);
      assert(r.glass.all.weakPct<15,'too many glyph pixels below 1.5:1');
      assert(r.glass.glyphs.every(g=>g.pixels>150&&g.median>2.3),'every glyph readable: '+JSON.stringify(r.glass.glyphs));
      assert(r.glass.glassRegion.hardOutsideInkPct<0.25,'no hard white clips outside the type: '+r.glass.glassRegion.hardOutsideInkPct);
      assert(r.glass.substrateVsStreet.median<1.25,'the glass substrate must absorb the bright street: '+r.glass.substrateVsStreet.median);
      assert(r.delta.changedPct>1&&r.delta.changedPct<45,'glass layer must visibly change the street, confined to the title');
      const [x0,y0,x1,y1]=r.delta.bounds;
      assert(r.delta.meanDelta>5,'the glass must be visible');
      if(name==='wide-1440x810'){
        assert(x1<1440*.8&&x0>=-1,'landscape: the glass stays left of the open right-hand avenue');
        assert(y1-y0<810*.8,'landscape: the glass stays in the title band');
      }
      console.log('PASS '+name,JSON.stringify({readability:r.glass.all,overStreet:r.glass.overStreet,
        substrate:r.glass.substrateVsStreet,hard:r.glass.glassRegion,delta:r.delta}));
    }
  }finally{await browser?.close();server.closeAllConnections();server.close();}
}
if(String(process.argv[1]||'').replace(/\\/g,'/').endsWith('/test/title-glass.mjs')){
  await main();
}
