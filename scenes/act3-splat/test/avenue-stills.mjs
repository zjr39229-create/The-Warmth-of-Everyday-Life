import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createReadStream} from 'node:fs';
import {mkdir,readFile,stat} from 'node:fs/promises';
import {createRequire} from 'node:module';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url)), out=path.join(root,'../../.tmp/avenue-amber');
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
  browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',args:['--use-angle=d3d11']});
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
  await page.screenshot({path:path.join(out,'title.jpg')});await seek(32);
  assert.equal(await phase(),'title');assert(!await page.evaluate(()=>window.__act3.messages().some(message=>message.type==='end')));
  assert.deepEqual(errors,[]);console.log('PASS white hold, persistent notice, photo, click, typing, send, lift, persistent title');
}finally{await browser?.close();server.closeAllConnections();server.close();}
