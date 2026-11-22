// 终景鼠标“拉扯”扰动的可复现回归：
//   1) 只有标题阶段接受扰动（手机段 poke 返回 0）；
//   2) 扰动只发生在划过轨迹的窄带里：变化集中在轨迹附近，带外几乎不动；
//   3) 约 1.2 s 内衰减完：同一时刻无扰动页与“划过扰动”页逐像素一致；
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
const TRAIL_Y=270;                 // 划过的水平轨迹（CSS px）
const TRAIL_X=[300,360,420,480,540];
const BAND=110;                    // 视为“轨迹附近”的半高
const OUTSIDE=200;                 // 视为“轨迹外”的距离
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
    await page.goto(origin+'/viewer.html?preload=1&scale=0.85&cards=0');
    await page.waitForFunction(()=>window.__act3?.ready()||document.querySelector('#err').textContent,{},{polling:100});
    assert.equal(await page.locator('#err').textContent(),'');
    await page.evaluate(()=>window.postMessage({v:1,type:'activate',payload:{}},location.origin));
    await page.waitForFunction(()=>window.__act3.state.started,{},{polling:60});
    assert.equal(await page.evaluate(()=>window.__act3.poke(480,270,1.5)),0,'phone segment must ignore pokes');
    await page.evaluate(()=>window.__act3.jump('title'));
    await page.waitForFunction(()=>window.__act3.state.phase==='title',{},{polling:60});
    return page;
  };
  const seek=(page,t)=>page.evaluate(t=>window.__act3.advanceTo(t),t);
  const shot=async(page)=>(await page.screenshot()).toString('base64');
  // 轨迹附近 / 轨迹外 的逐像素差分统计
  const diff=(page,pair)=>page.evaluate(async([a,b,y0,band,outside])=>{
    const load=async src=>{
      const im=new Image();im.src='data:image/png;base64,'+src;await im.decode();
      const c=document.createElement('canvas');c.width=im.width;c.height=im.height;
      const x=c.getContext('2d',{willReadFrequently:true});x.drawImage(im,0,0);
      return x.getImageData(0,0,im.width,im.height);
    };
    const [A,B]=await Promise.all([load(a),load(b)]);
    const w=A.width,h=A.height;
    let all=0,bandN=0,outN=0,bandAll=0,outAll=0,max=0;
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const i=(y*w+x)*4;
      const d=Math.max(Math.abs(A.data[i]-B.data[i]),Math.abs(A.data[i+1]-B.data[i+1]),Math.abs(A.data[i+2]-B.data[i+2]));
      const inBand=Math.abs(y-y0)<=band;
      if(inBand)bandAll++;else outAll++;
      if(d>3){
        all++;
        if(inBand)bandN++;else if(Math.abs(y-y0)>outside)outN++;
      }
      if(d>max)max=d;
    }
    return {allPct:+(100*all/(w*h)).toFixed(3),bandPct:+(100*bandN/bandAll).toFixed(2),
      outPct:+(100*outN/outAll).toFixed(3),max,
      concentration:+(bandN/Math.max(1,all)).toFixed(3)};
  },pair);
  const sweep=(page)=>page.evaluate(([xs,y])=>{
    for(const x of xs)window.__act3.poke(x,y,1.5);
    return window.__act3.pokeCount;
  },[TRAIL_X,TRAIL_Y]);

  // 参照页：完全不扰动，直接到 t=22.7
  const ref=await open();
  await seek(ref,22.7);
  const refLate=await shot(ref);
  await ref.close();

  const page=await open();
  await seek(page,20);
  const base20=await shot(page);
  await page.screenshot({path:path.join(out,'base20.jpg'),quality:92,type:'jpeg'});
  assert((await sweep(page))>0,'title segment should accept pokes');
  // 同一模拟时刻重画：风机位/漂移/晶体闪都不随时间变化，帧差只来自扰动本身
  await seek(page,20);
  const impulse=await shot(page);
  await page.screenshot({path:path.join(out,'impulse.jpg'),quality:92,type:'jpeg'});
  const near=await diff(page,[base20,impulse,TRAIL_Y,BAND,OUTSIDE]);
  console.log('drag diff',near);
  assert(near.bandPct>4,'the swept band should visibly pull the leaves');
  assert(near.outPct<.5,'the pull must stay local: '+JSON.stringify(near));
  assert(near.concentration>.5,'most of the change should sit in the swept band: '+JSON.stringify(near));

  await seek(page,22.7);
  const decayed=await shot(page);
  await page.screenshot({path:path.join(out,'decayed.jpg'),quality:92,type:'jpeg'});
  const decay=await diff(page,[refLate,decayed,TRAIL_Y,BAND,OUTSIDE]);
  console.log('decayed diff',decay);
  assert(decay.allPct<.02,'pokes should be gone by ~2.4 s (wind phase is deterministic): '+JSON.stringify(decay));

  // 真实 pointermove 路径：斜向划过
  await seek(page,22.8);
  await page.mouse.move(300,200);
  for(let i=1;i<=8;i++)await page.mouse.move(300+i*40,200+i*22);
  const live=await page.evaluate(()=>({count:window.__act3.pokeCount,n:window.__act3.pokeData().n}));
  console.log('pointer move pokes',live);
  assert(live.n>0,'pointermove should feed the poke channel');
  await seek(page,21.65);
  await page.screenshot({path:path.join(out,'pointer.jpg'),quality:92,type:'jpeg'});

  await writeFile(path.join(out,'metrics.json'),JSON.stringify({drag:near,decayed:decay,live},null,2));
  assert.deepEqual(errors,[]);
  console.log('PASS poke: title-only, narrow swept-band drag, full decay, real pointer path');
}finally{
  await browser?.close();
  server.closeAllConnections();server.close();
}
