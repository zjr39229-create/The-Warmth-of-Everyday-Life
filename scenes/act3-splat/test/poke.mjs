// 终景鼠标扰动的可复现回归：
//   1) 只有标题阶段接受扰动（手机段 poke 返回 0）；
//   2) 光标处帧差集中在扰动半径内，远处几乎不动（说明是局部冲击而非整屏晃）；
//   3) 扰动约 2.5 s 内衰减完：同一时刻（t=24）无扰动页与「20 s 打过扰动」页逐像素一致；
//   4) 真实 pointermove 路径能触发扰动；pageerror=0。
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createReadStream} from 'node:fs';
import {mkdir,writeFile,stat} from 'node:fs/promises';
import {createRequire} from 'node:module';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../',import.meta.url));
const out=path.join(root,'../../.tmp/poke');
const {chromium}=createRequire(new URL('../../act1-phone/act1-scene/package.json',import.meta.url))('playwright-core');

const server=createServer(async(req,res)=>{
  const file=path.resolve(root,'.'+new URL(req.url,'http://localhost').pathname);
  if(!file.startsWith(path.resolve(root)+path.sep)){res.writeHead(403).end();return;}
  try{
    const info=await stat(file);
    res.writeHead(200,{'Content-Length':info.size,'Content-Type':({'.js':'text/javascript','.html':'text/html','.css':'text/css','.jpg':'image/jpeg'})[path.extname(file)]||'application/octet-stream'});
    createReadStream(file).pipe(res);
  }catch{res.writeHead(404).end();}
});

await mkdir(out,{recursive:true});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
let browser;
try{
  browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',args:['--use-angle=d3d11']});
  const ctx=await browser.newContext({viewport:{width:960,height:540}});
  await ctx.addInitScript(()=>{window.requestAnimationFrame=callback=>{window.nextSceneFrame=callback;return 1;};});
  const errors=[];
  const open=async()=>{
    const page=await ctx.newPage();
    page.setDefaultTimeout(20000);
    page.on('pageerror',e=>errors.push(String(e)));
    await page.goto(origin+'/viewer.html?preload=1&scale=0.85');
    await page.waitForFunction(()=>window.__act3?.ready()||document.querySelector('#err').textContent,{},{polling:100});
    assert.equal(await page.locator('#err').textContent(),'');
    await page.evaluate(()=>window.postMessage({v:1,type:'activate',payload:{}},location.origin));
    await page.waitForFunction(()=>window.__act3.state.started,{},{polling:60});
    // 手机段不接受扰动
    assert.equal(await page.evaluate(()=>window.__act3.poke(480,270,1.5)),0,'phone segment must ignore pokes');
    await page.evaluate(()=>window.__act3.jump('title'));
    await page.waitForFunction(()=>window.__act3.state.phase==='title',{},{polling:60});
    return page;
  };
  const seek=(page,t)=>page.evaluate(t=>window.__act3.advanceTo(t),t);
  const shot=async(page)=>(await page.screenshot()).toString('base64');
  const diff=(page,pair,rect)=>page.evaluate(async([a,b,cx,cy,rNear,rFar])=>{
    const load=async src=>{
      const im=new Image();im.src='data:image/png;base64,'+src;await im.decode();
      const c=document.createElement('canvas');c.width=im.width;c.height=im.height;
      const x=c.getContext('2d',{willReadFrequently:true});x.drawImage(im,0,0);
      return x.getImageData(0,0,im.width,im.height);
    };
    const [A,B]=await Promise.all([load(a),load(b)]);
    const w=A.width,h=A.height;let near=0,far=0,all=0,max=0;
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const i=(y*w+x)*4;
      const d=Math.max(Math.abs(A.data[i]-B.data[i]),Math.abs(A.data[i+1]-B.data[i+1]),Math.abs(A.data[i+2]-B.data[i+2]));
      if(d>3){all++;const dist=Math.hypot(x-cx,y-cy);if(dist<=rNear)near++;else if(dist>rFar)far++;}
      if(d>max)max=d;
    }
    const nearArea=Math.PI*rNear*rNear,farArea=w*h-nearArea;
    return {allPct:+(100*all/(w*h)).toFixed(3),nearPct:+(100*near/nearArea).toFixed(2),
      farPct:+(100*far/farArea).toFixed(3),max};
  },pair);

  // 参照页：完全不扰动，直接到 t=24
  const ref=await open();
  await seek(ref,24);
  const ref24=await shot(ref);
  await ref.close();

  // 扰动页：t=20 打一次，0.04 s 后取"冲击帧"；再到 t=24 取"衰减后帧"
  const page=await open();
  await seek(page,20);
  const base20=await shot(page);
  await page.screenshot({path:path.join(out,'base20.jpg'),quality:92,type:'jpeg'});
  assert.equal(await page.evaluate(()=>window.__act3.state.phase),'title');
  const n=await page.evaluate(()=>window.__act3.poke(480,270,1.5));
  assert(n>0,'title segment should accept pokes');
  assert.equal(await page.evaluate(()=>window.__act3.pokeData().n),1);
  await seek(page,20.04);
  const impulse=await shot(page);
  await page.screenshot({path:path.join(out,'impulse.jpg'),quality:92,type:'jpeg'});
  const near=await diff(page,[base20,impulse,480,270,260,430]);
  console.log('impulse diff',near);
  assert(near.nearPct>6,'a poke should visibly disturb the leaves near the cursor');
  assert(near.farPct<Math.max(.4,near.nearPct*.12),'the disturbance must stay local: '+JSON.stringify(near));

  await seek(page,24);
  const decayed=await shot(page);
  await page.screenshot({path:path.join(out,'decayed.jpg'),quality:92,type:'jpeg'});
  const decay=await diff(page,[ref24,decayed,480,270,260,430]);
  console.log('decayed diff',decay);
  assert(decay.allPct<.02,'pokes should be fully gone by ~2.5 s (wind phase is deterministic): '+JSON.stringify(decay));

  // 真实 pointermove 路径
  await seek(page,20.4);
  await page.mouse.move(300,200);
  await page.mouse.move(360,250,{steps:4});
  const live=await page.evaluate(()=>({count:window.__act3.pokeCount,n:window.__act3.pokeData().n}));
  console.log('pointer move pokes',live);
  assert(live.n>0,'pointermove should feed the poke channel');
  await page.screenshot({path:path.join(out,'pointer.jpg'),quality:90,type:'jpeg'});

  await writeFile(path.join(out,'metrics.json'),JSON.stringify({impulse:near,decayed:decay,live},null,2));
  assert.deepEqual(errors,[]);
  console.log('PASS poke: title-only, local impulse, full decay, real pointer path');
}finally{
  await browser?.close();
  server.closeAllConnections();server.close();
}
