// 晶体层验收：半分辨率晶体场统计 + 折射偏移/闪烁开关对照 + 时间颗粒度 +
// 与共享门禁同源的 field 语义/影响范围 + 墨迹对比 + GPU 计时。
//
// 必须是 title 阶段、FrostField 在场才能量。单独运行（浏览器全局锁内）：
//   pwsh -NoProfile -File E:\Integration\_work\tools\run-browser-test.ps1 -Name crystal -TimeoutSec 900 ^
//        -Command "cd 'E:\Integration\scenes\act3-splat'; node test/crystal-material.mjs"
// 也可只 import measureCrystal(page) 到别的门禁里用。
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createReadStream} from 'node:fs';
import {mkdir, readFile, stat, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {measureInk} from './frost-readability.mjs';
import {measureFrostGpu} from './frost-gpu.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const out=fileURLToPath(new URL('../../../.tmp/act3-print/crystal/',import.meta.url));

/** 晶体场读回：覆盖/棱边/方向离散/镜面强度。 */
export async function measureCrystalField(page) {
  return page.evaluate(async()=>{
    const {FrostField}=await import('./src/gfx/frost-field.js');
    const gl=document.querySelector('canvas#c').getContext('webgl2');
    const orig=FrostField.prototype.render;
    let data=null,cw=0,ch=0,count=0,tw=0,th=0;
    FrostField.prototype.render=function(...args){
      const tex=orig.apply(this,args);
      cw=this.crystal.w;ch=this.crystal.h;count=this.count;tw=this.target.w;th=this.target.h;
      data=new Uint8Array(cw*ch*4);
      gl.bindFramebuffer(gl.FRAMEBUFFER,this.crystal.fb);
      gl.readPixels(0,0,cw,ch,gl.RGBA,gl.UNSIGNED_BYTE,data);
      return tex;
    };
    try{window.__act3.advanceTo(window.__act3.state.t);}
    finally{FrostField.prototype.render=orig;window.__act3.advanceTo(window.__act3.state.t);}
    let covPix=0,edge=0,bright=0,dark=0,contrast=0,sx=0,sy=0,ws=0,amp=0,meanCov=0;
    for(let i=0;i<data.length;i+=4){
      const a=data[i+3]/255;
      if(a<=.004)continue;
      covPix++;meanCov+=a;
      if(a>.05&&a<.95)edge++;
      // B 带符号：0.5 以上=接光/亮棱，0.5 以下=切面暗分界
      const b=data[i+2]/255,gs=Math.abs(b-.5)*2;
      contrast+=gs;
      if(gs>.12&&b>.5)bright++;
      if(gs>.12&&b<.5)dark++;
      const dx=data[i]/255*2-1,dy=data[i+1]/255*2-1,l=Math.hypot(dx,dy);
      if(l>.05){sx+=dx/l;sy+=dy/l;ws++;amp+=l;}
    }
    return {field:[tw,th],crystalSize:[cw,ch],count,
      crystalCoverPct:+(100*covPix/(cw*ch)).toFixed(2),
      meanCoverage:+(meanCov/Math.max(1,covPix)).toFixed(3),
      edgePct:+(100*edge/Math.max(1,covPix)).toFixed(1),
      meanContrast:+(contrast/Math.max(1,covPix)).toFixed(3),
      brightPct:+(100*bright/Math.max(1,covPix)).toFixed(2),
      darkPct:+(100*dark/Math.max(1,covPix)).toFixed(2),
      directionConsistency:+(ws?Math.hypot(sx,sy)/ws:1).toFixed(3),
      meanAmp:+(ws?amp/ws:0).toFixed(3)};
  });
}

/** 晶体内/外的逐帧变化比（胶片颗粒关掉，避免掩盖时间信号）。 */
export async function measureCrystalSparkle(page,dt=0.07,n=4) {
  return page.evaluate(async({dt,n})=>{
    const look=window.__act3.params.LOOK,grain0=look.grain;look.grain=0;
    const {FrostField}=await import('./src/gfx/frost-field.js');
    const gl=document.querySelector('canvas#c').getContext('webgl2');
    const orig=FrostField.prototype.render;
    const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight;
    let mask=null,cw=0,ch=0;
    FrostField.prototype.render=function(...a){
      const t=orig.apply(this,a);
      if(!mask){
        cw=this.crystal.w;ch=this.crystal.h;
        const d=new Uint8Array(cw*ch*4);
        gl.bindFramebuffer(gl.FRAMEBUFFER,this.crystal.fb);
        gl.readPixels(0,0,cw,ch,gl.RGBA,gl.UNSIGNED_BYTE,d);
        mask=d;
      }
      return t;
    };
    const readPix=()=>{
      const d=new Uint8Array(w*h*4);
      gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,d);
      return d;
    };
    const frames=[];
    try{for(let k=0;k<n;k++){window.__act3.advanceTo(window.__act3.state.t+(k?dt:0));frames.push(readPix());}}
    finally{FrostField.prototype.render=orig;look.grain=grain0;window.__act3.advanceTo(window.__act3.state.t);}
    const inside=(x,y)=>{
      const fx=Math.min(cw-1,Math.floor(x*cw/w)),fy=Math.min(ch-1,Math.floor(y*ch/h));
      return mask[(fy*cw+fx)*4+3]/255>.05;
    };
    const acc=new Float32Array(w*h);
    let inSum=0,inN=0,outSum=0,outN=0,globalMean=0,tot=0,changed8=0;
    for(let k=1;k<n;k++){
      const A=frames[k-1],B=frames[k];
      for(let y=0;y<h;y++)for(let x=0;x<w;x++){
        const i=(y*w+x)*4;
        const v=0.2126*(B[i]-A[i])+0.7152*(B[i+1]-A[i+1])+0.0722*(B[i+2]-A[i+2]);
        const m=Math.abs(v);acc[y*w+x]+=m/(n-1);
        if(inside(x,y)){inSum+=m;inN++;if(m>8)changed8++;}else{outSum+=m;outN++;}
        globalMean+=v;tot++;
      }
    }
    let hf=0,sumAbs=0;const R=2;
    for(let i=0;i<w*h;i++)sumAbs+=acc[i];
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      let s=0,c=0;
      for(let dy=-R;dy<=R;dy++)for(let dx=-R;dx<=R;dx++){
        const xx=x+dx,yy=y+dy;if(xx<0||yy<0||xx>=w||yy>=h)continue;s+=acc[yy*w+xx];c++;
      }
      hf+=Math.abs(acc[y*w+x]-s/c);
    }
    return {maskPct:+(100*inN/tot).toFixed(2),
      insideMeanAbs:+(inSum/Math.max(1,inN)).toFixed(3),
      outsideMeanAbs:+(outSum/Math.max(1,outN)).toFixed(3),
      ratio:+((inSum/Math.max(1,inN))/(outSum/Math.max(1,outN))).toFixed(3),
      insideChanged8Pct:+(100*changed8/Math.max(1,inN)).toFixed(2),
      globalMean:+(globalMean/tot).toFixed(4),
      grainRatio:+(hf/(sumAbs||1e-6)).toFixed(3)};
  },{dt,n});
}

/** 与 test/curb-composition.mjs 同源的 field 语义与影响范围（不含弓弦几何断言）。 */
export async function measureFrostFieldGate(page) {
  return page.evaluate(async()=>{
    const {FrostField}=await import('./src/gfx/frost-field.js');
    const gl=document.querySelector('canvas#c').getContext('webgl2');
    const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight;
    const draw=()=>window.__act3.advanceTo(window.__act3.state.t);
    const pixels=(width,height)=>{
      const data=new Uint8Array(width*height*4);
      gl.readPixels(0,0,width,height,gl.RGBA,gl.UNSIGNED_BYTE,data);
      return data;
    };
    let layer,fw,fh,instances,withMist,withoutMist;
    const original=FrostField.prototype.render;
    FrostField.prototype.render=function(...args){
      const texture=original.apply(this,args);
      fw=this.target.w;fh=this.target.h;instances=this.count;layer=pixels(fw,fh);
      return texture;
    };
    try{
      draw();withMist=pixels(w,h);
      FrostField.prototype.render=()=>null;draw();withoutMist=pixels(w,h);
    }finally{FrostField.prototype.render=original;draw();}
    let changed=0,outside=0,streetEdge=0,wet=0,cuts=0,soft=0;
    for(let i=0;i<layer.length;i+=4){
      const tau=layer[i+3];
      if(tau<=5)continue;
      wet++;
      if(layer[i+2]/tau>.25)cuts++;
      if(layer[i+2]===0)soft++;
    }
    const alpha=(x,y)=>layer[(Math.min(fh-1,Math.max(0,y))*fw+Math.min(fw-1,Math.max(0,x)))*4+3];
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const i=(y*w+x)*4;
      const diff=Math.max(Math.abs(withMist[i]-withoutMist[i]),Math.abs(withMist[i+1]-withoutMist[i+1]),
        Math.abs(withMist[i+2]-withoutMist[i+2]));
      if(diff<=3)continue;
      if(diff>8)changed++;
      if(w>h?x>w*.82:y<h*.08)streetEdge++;
      const fx=Math.floor((x+.5)*fw/w-.5),fy=Math.floor((y+.5)*fh/h-.5);
      if(!(alpha(fx,fy)||alpha(fx+1,fy)||alpha(fx,fy+1)||alpha(fx+1,fy+1)))outside++;
    }
    return {instances,field:[fw,fh],changedPct:+(100*changed/(w*h)).toFixed(2),outside,streetEdge,
      softPct:+(100*soft/Math.max(1,wet)).toFixed(2),cutPct:+(100*cuts/Math.max(1,wet)).toFixed(2)};
  });
}

/** 晶体开关/折射量对照：同一时刻截图差分（luma）。 */
export async function measureCrystalContribution(page) {
  const shot=async({on=true,refr=6}={})=>{
    await page.evaluate(({on,refr})=>{
      window.__act3.params.GFX.crystalOn=on;
      window.__act3.params.GFX.refrPx=refr;
      window.__act3.advanceTo(window.__act3.state.t);
    },{on,refr});
    return page.screenshot();
  };
  const diff=async(a,b)=>page.evaluate(async({a,b})=>{
    const decode=async src=>{
      const im=new Image();im.src='data:image/png;base64,'+src;await im.decode();
      const c=document.createElement('canvas');c.width=im.width;c.height=im.height;
      const x=c.getContext('2d');x.drawImage(im,0,0);
      return {d:x.getImageData(0,0,im.width,im.height).data,w:im.width,h:im.height};
    };
    const [A,B]=await Promise.all([decode(a),decode(b)]);
    const n=A.w*A.h;let sumAbs=0,changed=0,changed8=0;
    for(let i=0,p=0;i<n;i++,p+=4){
      const v=0.2126*(B.d[p]-A.d[p])+0.7152*(B.d[p+1]-A.d[p+1])+0.0722*(B.d[p+2]-A.d[p+2]);
      sumAbs+=Math.abs(v);if(Math.abs(v)>3)changed++;if(Math.abs(v)>8)changed8++;
    }
    return {meanAbs:+(sumAbs/n).toFixed(3),changedPct:+(100*changed/n).toFixed(3),
      changed8Pct:+(100*changed8/n).toFixed(3)};
  },{a:a.toString('base64'),b:b.toString('base64')});
  const on=await shot();
  const off=await shot({on:false});
  const refr0=await shot({on:true,refr:0});
  const refr6=await shot({on:true,refr:6});
  const refr10=await shot({on:true,refr:10});
  await page.evaluate(()=>{window.__act3.params.GFX.crystalOn=undefined;window.__act3.params.GFX.refrPx=undefined;});
  return {on,off,refr0,refr6,refr10,onOff:await diff(off,on),refrZero:await diff(refr0,on)};
}

async function main(){
  await mkdir(out,{recursive:true});
  const {chromium}=createRequire(new URL('../../act1-phone/act1-scene/package.json',import.meta.url))('playwright-core');
  const server=createServer(async(req,res)=>{
    const file=path.resolve(root,'.'+new URL(req.url,'http://localhost').pathname);
    if(!file.startsWith(path.resolve(root)+path.sep)){res.writeHead(403).end();return;}
    try{const info=await stat(file);res.writeHead(200,{'Content-Length':info.size,
      'Cross-Origin-Opener-Policy':'same-origin','Cross-Origin-Embedder-Policy':'require-corp',
      'Content-Type':({'.js':'text/javascript','.html':'text/html','.css':'text/css','.jpg':'image/jpeg'})[path.extname(file)]||'application/octet-stream'});createReadStream(file).pipe(res);}
    catch{res.writeHead(404).end();}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',
    args:['--use-angle=d3d11','--enable-webgl-developer-extensions']});
  try{
    const page=await browser.newPage({viewport:{width:1440,height:810}});
    page.setDefaultTimeout(7500);
    const errors=[];page.on('pageerror',e=>errors.push(String(e)));
    await page.addInitScript(()=>{window.requestAnimationFrame=callback=>{window.nextFrame=callback;return 1;};});
    await page.goto('http://127.0.0.1:'+server.address().port+'/viewer.html?preload=1');
    await page.waitForFunction(()=>window.__act3?.ready()||document.querySelector('#err').textContent,{},{polling:80});
    assert.equal(await page.locator('#err').textContent(),'');
    const photo=JSON.parse(await readFile(path.join(root,'test/fixtures/act2-photo.json'))).dataURL;
    await page.evaluate(url=>window.__act3.setPhoto(url),photo);
    await page.evaluate(()=>postMessage({v:1,type:'activate',payload:{}},'*'));
    await page.waitForFunction(()=>window.__act3.state.started,{},{polling:50});
    const seek=t=>page.evaluate(t=>window.__act3.advanceTo(t),t);
    await seek(2);await page.locator('.notice').dispatchEvent('click');await seek(4.4);
    await page.locator('#reply').focus();await page.keyboard.insertText('好，老地方见。');await page.keyboard.press('Enter');
    await seek(6.7);await page.mouse.click(700,378);

    const report={ink:{},crystal:{},field:{},sparkle:null,contribution:null,perf:null};
    for(const [name,w,h,x,y,t] of [['wide',1440,810,700,378,18],['turn',1440,810,1439,700,23],['narrow',390,844,195,422,27]]){
      await page.setViewportSize({width:w,height:h});
      await page.waitForFunction(w=>window.__act3.state.css[0]===w,w,{polling:30});
      await page.mouse.move(x,y);await seek(t);
      report.ink[name]=(await measureInk(page)).all;
      await page.screenshot({path:path.join(out,name+'.png')});
      report.crystal[name]=await measureCrystalField(page);
      report.field[name]=await measureFrostFieldGate(page);
      if(name==='wide'){
        // 开/关与时间颗粒必须在同一机位/同一时刻量，否则会混进相机与雾的慢运动。
        const contribution=await measureCrystalContribution(page);
        await writeFile(path.join(out,'wide-crystal-off.png'),contribution.off);
        await writeFile(path.join(out,'crystal-refr6.png'),contribution.refr6);
        await writeFile(path.join(out,'crystal-refr10.png'),contribution.refr10);
        await writeFile(path.join(out,'field.png'),contribution.on);
        report.contribution={onOff:contribution.onOff,refrZero:contribution.refrZero};
        report.sparkle=await measureCrystalSparkle(page,0.07,4);
      }
    }

    await page.evaluate(()=>{window.__act3.params.GFX.scale=1;});
    await page.setViewportSize({width:1920,height:1080});
    await page.waitForFunction(()=>window.__act3.state.size[0]===1920,{},{polling:30});
    await page.mouse.move(960,540);await seek(30);
    report.perf=await measureFrostGpu(page);
    report.errors=errors;
    await writeFile(path.join(out,'measure.json'),JSON.stringify(report,null,2));

    assert.deepEqual(errors,[]);
    assert(Object.values(report.ink).every(r=>r.median>=2.6&&r.weakPct<15),
      'white ink must keep separating from the street: '+JSON.stringify(report.ink));
    for(const [name,c] of Object.entries(report.crystal)){
      assert(c.count>0&&c.count<1600,'crystal instance budget');
      assert(Math.max(...c.field)<=1024&&Math.max(...c.crystalSize)<=1024,'field size ≤1024');
      assert(c.crystalCoverPct>1&&c.crystalCoverPct<60,'crystal coverage visible: '+name+' '+c.crystalCoverPct);
      assert(c.directionConsistency<.6,'refraction direction varies per facet: '+name+' '+c.directionConsistency);
      assert(c.meanContrast>.1,'facet contrast present: '+name+' '+c.meanContrast);
      assert(c.brightPct>1,'bright facet/edge glints present: '+name+' '+c.brightPct);
      assert(c.darkPct>1,'dark facet seams present: '+name+' '+c.darkPct);
      assert(c.edgePct>3,'crystal rims resolvable: '+name+' '+c.edgePct);
    }
    for(const [name,g] of Object.entries(report.field)){
      assert(g.instances>0&&g.instances<1600&&Math.max(...g.field)<=1024,'field/gate budget');
      assert.equal(g.outside,0,'frost must not change pixels outside its bilinear field: '+name);
      assert.equal(g.streetEdge,0,'open avenue must stay untouched: '+name);
      assert(g.changedPct>1&&g.changedPct<75,'material footprint: '+name+' '+g.changedPct);
      assert(g.softPct>10&&g.cutPct>1,'diffuse mist and crystal mass both present: '+name);
    }
    const co=report.contribution;
    assert(co.onOff.changed8Pct>1,'crystal layer must visibly change the street: '+JSON.stringify(co));
    assert(co.refrZero.meanAbs<co.onOff.meanAbs*.6,'displaced sampling drives most of the change: '+JSON.stringify(co));
    const sp=report.sparkle;
    assert(sp.maskPct>2&&sp.ratio>1.2,'crystal twinkle above the moving mist: '+JSON.stringify(sp));
    assert(sp.insideChanged8Pct>6,'facet brightness modulates visibly: '+JSON.stringify(sp));
    assert(sp.grainRatio>.55,'sparkle is grain, not whole-screen breathing: '+JSON.stringify(sp));
    assert(Math.abs(sp.globalMean)<.08,'no global frame-wide breathing: '+JSON.stringify(sp));
    assert(report.perf&&report.perf.milliseconds,'GPU timing unavailable');
    const on=report.perf.milliseconds.on,off=report.perf.milliseconds.off;
    assert(on.median-off.median<=1.5,'1920x1080 frost+composite increment budget: '+(on.median-off.median));
    console.log('PASS crystal layer');
    console.log(JSON.stringify({ink:report.ink,crystal:report.crystal,field:report.field,
      sparkle:sp,contribution:co,perf:{size:report.perf.size,on,off,
      incrementMedian:+(on.median-off.median).toFixed(3)}},null,2));
  }finally{
    await browser?.close();
    server.closeAllConnections();server.close();
  }
}

if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url)await main();
