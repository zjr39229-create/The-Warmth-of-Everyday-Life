// C1 · 第三幕"演出 / 布局 / 几何 / 点云"总门禁
//
// 两段：
//  ① 离线入口（viewer-local.js 预构建包）——**走本脚本自建的 http 服务**（不再用 file://）。
//     用 /offline/ 前缀：viewer.html 被注入 `offline=true`，points.bin 由服务端返回 500，
//     从而进入"选择本目录 points.bin"的离线路径，同时验证坏文件提示与整包就绪。
//     开头强制校验 viewer-local.js 与 src/ 的 mtime：包旧了直接 fail（否则会绿着测旧代码）。
//  ② 完整 http 流程（src/main.js）：notice→messages→打字→发送→放下手机→光球→标题→竖屏。
//     吸收原 curb-composition.mjs（拱廊几何 30 条）与 avenue-coverage.mjs（点云开洞）两个模块。
//
// 端口：自带 server（listen 0），不依赖 8123/8124/8134。
// 时间锚点：一律相对 clickT（放下手机那一刻），不再写死绝对秒数。
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createReadStream} from 'node:fs';
import {mkdir,readFile,readdir,stat} from 'node:fs/promises';
import {createRequire} from 'node:module';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {measureCoverage} from './avenue-coverage.mjs';
import {checkCurbComposition} from './curb-composition.mjs';

const root=fileURLToPath(new URL('../',import.meta.url)), out=path.join(root,'../../.tmp/avenue-curb');
const {chromium}=createRequire(new URL('../../act1-phone/act1-scene/package.json',import.meta.url))('playwright-core');
const MIME={'.js':'text/javascript','.mjs':'text/javascript','.html':'text/html','.css':'text/css','.jpg':'image/jpeg','.jpeg':'image/jpeg','.png':'image/png','.json':'application/json','.svg':'image/svg+xml','.bin':'application/octet-stream'};

// ---- 0. 预构建包必须比 src/ 新（README：改 JS 必须 node tools/build-local.mjs）----
async function newestSrcMtime(){
  let newest=0;
  const walk=async dir=>{
    for(const entry of await readdir(dir,{withFileTypes:true})){
      const file=path.join(dir,entry.name);
      if(entry.isDirectory()){await walk(file);continue;}
      if(!/\.(m?js|css|json)$/.test(entry.name))continue;
      newest=Math.max(newest,(await stat(file)).mtimeMs);
    }
  };
  await walk(path.join(root,'src'));
  return newest;
}
const bundlePath=path.join(root,'viewer-local.js');
const bundleInfo=await stat(bundlePath).catch(()=>null);
if(!bundleInfo){console.error('FAIL viewer-local.js 不存在：先跑 node tools/build-local.mjs');process.exit(1);}
const srcNewest=await newestSrcMtime();
if(bundleInfo.mtimeMs<srcNewest){
  console.error('FAIL viewer-local.js 比 src/ 旧（bundle '+new Date(bundleInfo.mtimeMs).toISOString()
    +' < src '+new Date(srcNewest).toISOString()+'）——先跑 node tools/build-local.mjs');
  process.exit(1);
}
console.log('bundle fresh:',(bundleInfo.mtimeMs/1000).toFixed(3),'>= src',(srcNewest/1000).toFixed(3));

// 离线入口：/offline/viewer.html 注入 offline=true；/offline/points.bin 返回 500，
// 把 loadAvenue 逼进"选本地文件"分支（这正是 file:// 旧写法的覆盖点）。
const server=createServer(async(req,res)=>{
  const url=new URL(req.url,'http://localhost');
  const offlinePath=url.pathname.startsWith('/offline/')?url.pathname.slice('/offline'.length):null;
  if(offlinePath==='/points.bin'){res.writeHead(500,{'Cache-Control':'no-store'}).end('offline: use the local file picker');return;}
  const target=offlinePath??url.pathname;
  const file=path.resolve(root,'.'+target);
  if(!file.startsWith(path.resolve(root)+path.sep)){res.writeHead(403).end();return;}
  try{
    const info=await stat(file);
    if(file.endsWith(path.join(root,'viewer.html'))&&offlinePath){
      const html=(await readFile(file,'utf8')).replace("const offline = location.protocol === 'file:';","const offline = true;");
      res.writeHead(200,{'Content-Length':Buffer.byteLength(html),'Content-Type':'text/html','Cache-Control':'no-store'});
      res.end(html);return;
    }
    res.writeHead(200,{'Content-Length':info.size,'Content-Type':MIME[path.extname(file)]||'application/octet-stream','Cache-Control':'no-store'});
    createReadStream(file).pipe(res);
  }
  catch{res.writeHead(404).end();}
});
await mkdir(out,{recursive:true});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
let browser;
try{
  const args=['--use-angle=d3d11'];
  browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',args});
  const page=await browser.newPage({viewport:{width:960,height:540}});
  // 20 s：1920×1080 的 coverage + 21.9 MB 点云在慢机器/并发下 7.5 s 会假红。
  page.setDefaultTimeout(30000);
  const errors=[];page.on('pageerror',e=>errors.push(String(e)));
  await page.addInitScript(()=>{window.requestAnimationFrame=callback=>{window.nextSceneFrame=callback;return 1;};});

  // ---- ① 离线入口（http + viewer-local.js）----
  await page.goto(origin+'/offline/viewer.html?scale=.4&cards=0');
  assert(await page.evaluate(()=>[...document.scripts].some(s=>/viewer-local\.js$/.test(s.src))),'offline entry must load the prebuilt viewer-local.js');
  await page.locator('#localPick').waitFor({state:'visible'});
  await page.locator('#pointFile').setInputFiles({name:'truncated.bin',mimeType:'application/octet-stream',buffer:Buffer.alloc(16)});
  assert.match(await page.locator('#pickText').textContent(),/文件大小不符/);
  await page.locator('#pointFile').setInputFiles(path.join(root,'points.bin'));
  await page.waitForFunction(()=>window.__act3?.ready(),{},{polling:80});
  assert.equal(await page.locator('#pick').isVisible(),false);
  assert(await page.locator('.keepsake figure').evaluate(el=>el.hidden));
  await page.waitForFunction(()=>window.__act3.state.started && typeof window.nextSceneFrame==='function',{},{polling:50});
  assert(await page.evaluate(()=>{const before=window.__act3.state.frames;window.nextSceneFrame(performance.now());return window.__act3.state.frames>before;}));

  // ---- ② 完整 http 流程（src/main.js）----
  await page.goto(origin+'/viewer.html?preload=1&scale=0.85&cards=0');
  await page.waitForFunction(()=>window.__act3?.ready() || document.querySelector('#err').textContent,{},{polling:100});
  assert.equal(await page.locator('#err').textContent(),'');
  const photo=JSON.parse(await readFile(path.join(root,'test/fixtures/act2-photo.json'))).dataURL;
  await page.evaluate(url=>{for(const [type,payload] of [['photo',{dataURL:url}],['activate',{}]])window.postMessage({v:1,type,payload},location.origin);},photo);
  await page.waitForFunction(()=>window.__act3.state.started && document.querySelector('#screenPhoto').src.startsWith('data:'),{},{polling:20});
  const seek=async(time)=>page.evaluate(time=>window.__act3.advanceTo(time),time);
  const phase=()=>page.evaluate(()=>window.__act3.state.phase);
  await seek(.6);assert(await page.locator('body').evaluate(el=>el.classList.contains('white-hold')));
  await seek(8);assert.equal(await phase(),'notice');
  const button=await page.locator('.notice').boundingBox();await page.mouse.click(button.x+button.width/2,button.y+button.height/2);
  assert.equal(await phase(),'messages');await seek(10.4);
  await page.locator('#reply').focus();await page.keyboard.insertText('这就来。');
  await seek(10.46);
  await page.evaluate(()=>{
    document.body.getBoundingClientRect();
    for(const anim of document.getAnimations()){
      if(Number.isFinite(anim.effect.getComputedTiming().endTime))anim.finish();
    }
  });
  assert.equal(await page.locator('#screen .chat-bubble.on').count(),2);
  // opacity 用 >0.99：过渡没跑完时可能是 0.98x，卡 '1' 会假红。
  const replybar=await page.locator('#replybar').evaluate(el=>[el.className,+getComputedStyle(el).opacity]);
  assert.equal(replybar[0],'on');assert(replybar[1]>0.99,'replybar opacity: '+replybar[1]);
  await page.screenshot({path:path.join(out,'typing.jpg')});await page.keyboard.press('Enter');
  assert.equal(await phase(),'sent');
  const clickT=await (async()=>{await seek(12.5);await page.mouse.click(30,200);return page.evaluate(()=>window.__act3.state.clickT);})();
  assert.equal(await phase(),'raise');assert(Number.isFinite(clickT)&&clickT>0,'clickT must be recorded');
  // 光球窗口 = clickT+0.35 … clickT+2.95；取中段。位置/可见性都相对视口。
  const view=page.viewportSize();
  await seek(clickT+1.5);
  const flare=await page.locator('#echo').evaluate(el=>{const r=el.getBoundingClientRect();return {hidden:el.hidden,x:r.x,y:r.y};});
  assert(!flare.hidden && flare.x>0 && flare.x<view.width,'orb flare must be on screen at clickT+1.5: '+JSON.stringify(flare));
  await page.screenshot({path:path.join(out,'flare.jpg')});
  const titleT=clickT+7.5; // 旧版绝对 20 s 的等价点；clickT 固定为 12.5
  await seek(titleT);assert.equal(await phase(),'title');
  await checkCurbComposition(page);
  assert.equal(await page.locator('#print-reply').textContent(),'这就来。');
  assert(await page.locator('#print-photo').evaluate((im,src)=>im.src===src && im.naturalWidth>0,photo));
  await page.screenshot({path:path.join(out,'title.jpg')});
  const ink=page.locator('#inscription g text').first();
  await page.screenshot({path:path.join(out,'ink.png')});await ink.evaluate(el=>el.style.visibility='hidden');
  await page.screenshot({path:path.join(out,'no-ink.png')});await ink.evaluate(el=>el.style.visibility='');
  const inkFrames=await Promise.all(['ink.png','no-ink.png'].map(async name=>(await readFile(path.join(out,name))).toString('base64')));
  const inkHeight=await page.evaluate(async frames=>{
    const arrays=await Promise.all(frames.map(async data=>{
      const image=new Image();image.src='data:image/png;base64,'+data;await image.decode();
      const canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height;
      const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);return ctx.getImageData(0,0,image.width,image.height).data;
    }));
    let first=innerHeight,last=-1;
    for(let pos=1;pos<arrays[0].length;pos+=4)if(Math.abs(arrays[0][pos]-arrays[1][pos])>24){const row=Math.floor((pos>>2)/innerWidth);first=Math.min(first,row);last=Math.max(last,row);}
    return {rows:last-first+1,h:innerHeight};
  },inkFrames);
  // 相对判据：首字墨高至少占视口高的 1/3（旧版写死 180px@540，换视口/字号就假红）。
  assert(inkHeight.rows>=inkHeight.h/3,'first glyph ink height '+inkHeight.rows+'px must be >= '+Math.round(inkHeight.h/3)+'px (1/3 viewport)');
  console.log('first glyph ink height:',inkHeight.rows,'/',inkHeight.h,'=',(inkHeight.rows/inkHeight.h).toFixed(3));
  // Test the projected arcs, then sweep across a visible string at its actual
  // screen coordinates. A shape that merely converges on the curb fails this.
  const edges=await page.evaluate(()=>{
    const lines=[...document.querySelectorAll('#strings .curb-left')];
    const atY=(path,y)=>{
      let lo=0,hi=path.getTotalLength()*.48;
      const startsAbove=path.getPointAtLength(0).y<y;
      for(let i=0;i<22;i++){
        const mid=(lo+hi)/2;
        if((path.getPointAtLength(mid).y<y)===startsAbove)lo=mid;else hi=mid;
      }
      return path.getPointAtLength((lo+hi)/2);
    };
    const target=atY(lines[3],innerHeight*.85);
    for(const dy of [-20,20])window.dispatchEvent(new PointerEvent('pointermove',{clientX:target.x,clientY:target.y+dy}));
    return [atY(lines[0],0).x,atY(lines[4],innerHeight).x].map(x=>x/innerWidth);
  });
  assert(edges.every(x=>x>0 && x<.3),'near arcs enter at the upper and lower left: '+edges);
  await seek(titleT+.1);
  const ringing=()=>page.locator('.resonance').evaluateAll(paths=>paths.some(p=>p.getAttribute('d')));
  assert(await ringing());await seek(titleT+2.6);assert(!await ringing());
  await page.evaluate(()=>{
    const path=document.querySelector('.curb-right');
    const target=[innerWidth*.62,innerHeight*.86];
    let closest=Infinity,point;
    for(let i=0;i<=100;i++){
      const p=path.getPointAtLength(path.getTotalLength()*.0048*i);
      const d=Math.hypot(p.x-target[0],p.y-target[1]);
      if(d<closest){closest=d;point=p;}
    }
    for(const dy of [-18,18])window.dispatchEvent(new PointerEvent('pointermove',{clientX:point.x,clientY:point.y+dy}));
  });
  await seek(titleT+2.72);assert(await page.locator('.curb-right + .resonance').first().getAttribute('d'));
  await page.mouse.move(view.width-1,view.height-1);await seek(titleT+6);assert(!await ringing());
  await checkCurbComposition(page);
  const coverage=await measureCoverage(page);console.table(coverage);
  assert(coverage.every(row=>row.region>1000 && row.newlyOpen===0 && row.newPct<=row.oldPct));await seek(titleT+19.5);
  assert.equal(await phase(),'title');assert(!await page.evaluate(()=>window.__act3.messages().some(message=>message.type==='end')));
  await page.setViewportSize({width:390,height:844});
  await page.waitForFunction(()=>window.__act3.state.css[0]===390,{},{polling:30});
  await page.mouse.move(195,422);await seek(titleT+21.5);
  await checkCurbComposition(page);
  assert(await page.locator('#inscription.vertical').count());
  const glyphs=await page.locator('#inscription g text').evaluateAll(nodes=>nodes.map(n=>{
    const r=n.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};
  }));
  assert(glyphs.every(p=>p.x>0 && p.x<390 && p.y>0 && p.y<844));
  assert(glyphs[0].x>glyphs[2].x && glyphs[0].y<glyphs[1].y && glyphs[2].y<glyphs[3].y);
  assert(!await page.evaluate(()=>window.__act3.setPhoto('data:image/png;base64,AAAA')));
  assert(await page.locator('#print-photo').evaluate((im,src)=>im.src===src,photo));
  const replacement='data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';
  assert(await page.evaluate(src=>window.__act3.setPhoto(src),replacement));
  assert(await page.locator('#print-photo').evaluate((im,src)=>im.src===src,replacement));
  assert.deepEqual(errors,[]);console.log('PASS white hold, persistent notice, photo, click, typing, send, lift, persistent title');
}finally{await browser?.close();server.closeAllConnections();server.close();}
