import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createReadStream} from 'node:fs';
import {mkdir,readFile,stat} from 'node:fs/promises';
import {createRequire} from 'node:module';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {measureCoverage} from './avenue-coverage.mjs';
import {checkCurbComposition} from './curb-composition.mjs';
import {measureFrostGpu} from './frost-gpu.mjs';
const root=fileURLToPath(new URL('../',import.meta.url)), out=path.join(root,'../../.tmp/avenue-curb');
const {chromium}=createRequire(new URL('../../act1-phone/act1-scene/package.json',import.meta.url))('playwright-core');
const server=createServer(async(req,res)=>{
  const file=path.resolve(root,'.'+new URL(req.url,'http://localhost').pathname);
  if(!file.startsWith(path.resolve(root)+path.sep)){res.writeHead(403).end();return;}
  try{const info=await stat(file);res.writeHead(200,{'Content-Length':info.size,'Content-Type':({'.js':'text/javascript','.html':'text/html','.css':'text/css','.jpg':'image/jpeg'})[path.extname(file)]||'application/octet-stream'});createReadStream(file).pipe(res);}
  catch{res.writeHead(404).end();}
});
await mkdir(out,{recursive:true});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
let browser;
try{
  const timeFrost=process.argv.includes('--frost-gpu');
  const args=['--use-angle=d3d11'];
  if(timeFrost)args.push('--enable-webgl-developer-extensions');
  browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',args});
  const page=await browser.newPage({viewport:{width:960,height:540}});
  page.setDefaultTimeout(7500);
  const errors=[];page.on('pageerror',e=>errors.push(String(e)));
  await page.addInitScript(()=>{window.requestAnimationFrame=callback=>{window.nextSceneFrame=callback;return 1;};});
  await page.goto(new URL('../viewer.html?scale=.4',import.meta.url).href);
  await page.locator('#localPick').waitFor({state:'visible'});
  await page.locator('#pointFile').setInputFiles({name:'truncated.bin',mimeType:'application/octet-stream',buffer:Buffer.alloc(16)});
  assert.match(await page.locator('#pickText').textContent(),/文件大小不符/);
  await page.locator('#pointFile').setInputFiles(path.join(root,'points.bin'));
  await page.waitForFunction(()=>window.__act3?.ready(),{},{polling:80});
  assert.equal(await page.locator('#pick').isVisible(),false);
  assert(await page.locator('.keepsake figure').evaluate(el=>el.hidden));
  await page.waitForFunction(()=>window.__act3.state.started && typeof window.nextSceneFrame==='function',{},{polling:50});
  assert(await page.evaluate(()=>{const before=window.__act3.state.frames;window.nextSceneFrame(performance.now());return window.__act3.state.frames>before;}));
  await page.goto('http://127.0.0.1:'+server.address().port+'/viewer.html?preload=1&scale=0.85');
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
  assert.deepEqual(await page.locator('#replybar').evaluate(el=>[el.className,getComputedStyle(el).opacity]),['on','1']);
  await page.screenshot({path:path.join(out,'typing.jpg')});await page.keyboard.press('Enter');
  assert.equal(await phase(),'sent');await seek(12.5);await page.mouse.click(30,200);
  assert.equal(await phase(),'raise');await seek(15.24);
  const flare=await page.locator('#echo').evaluate(el=>({hidden:el.hidden,x:el.getBoundingClientRect().x}));
  assert(!flare.hidden && flare.x>0 && flare.x<960);
  await page.screenshot({path:path.join(out,'flare.jpg')});
  await seek(20);assert.equal(await phase(),'title');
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
    return last-first+1;
  },inkFrames);assert(inkHeight>=180);console.log('first glyph ink height:',inkHeight,'/ 540');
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
  await seek(20.1);
  const ringing=()=>page.locator('.resonance').evaluateAll(paths=>paths.some(p=>p.getAttribute('d')));
  assert(await ringing());await seek(22.6);assert(!await ringing());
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
  await seek(22.72);assert(await page.locator('.curb-right + .resonance').first().getAttribute('d'));
  await page.mouse.move(959,539);await seek(26);assert(!await ringing());
  await checkCurbComposition(page);
  const coverage=await measureCoverage(page);console.table(coverage);
  assert(coverage.every(row=>row.region>1000 && row.newlyOpen===0 && row.newPct<=row.oldPct));await seek(32);
  assert.equal(await phase(),'title');assert(!await page.evaluate(()=>window.__act3.messages().some(message=>message.type==='end')));
  await page.setViewportSize({width:390,height:844});
  await page.waitForFunction(()=>window.__act3.state.css[0]===390,{},{polling:30});
  await page.mouse.move(195,422);await seek(34);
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
  if(timeFrost){
    await page.evaluate(()=>{window.__act3.params.GFX.scale=1;});
    await page.setViewportSize({width:1920,height:1080});
    await page.waitForFunction(()=>window.__act3.state.size[0]===1920,{},{polling:30});
    await page.mouse.move(960,540);await seek(38);
    console.log('title material GPU timing',JSON.stringify(await measureFrostGpu(page)));
  }
  assert.deepEqual(errors,[]);console.log('PASS white hold, persistent notice, photo, click, typing, send, lift, persistent title');
}finally{await browser?.close();server.closeAllConnections();server.close();}
