import { solveHomography } from '../gfx/screen.js';
import { emit, AUDIO } from '../core/bus.js';
import { composeCurb } from './curb.js';
import { drawLeaf } from './leaf-print.js';
import { SpotField, cumulative, pointOnPolyline } from './line-noise.js';
import { LightSheet } from './light-sheet.js';
import { GlyphCards, CARDS } from './glyph-cards.js';

const ns = 'http://www.w3.org/2000/svg';
const clamp01 = v => v < 0 ? 0 : v > 1 ? 1 : v;
// 拨动后的“点亮量”：只随时间单调衰减（与波纹相位无关），避免衰减过程里亮度来回抖
const litOf = (hits, time, tau = 1.6) => {
  let m = 0;
  for (const h of hits || []) {
    const age = time - h.time;
    if (age < 0) continue;
    m = Math.max(m, Math.min(1, h.power / 3) * Math.exp(-age / tau));
  }
  return m;
};

// 固化后的光斑参数（v5 定稿；URL 只保留倍率开关，不再改结构）
const TUNED = {
  line: { countLeft: 9, countRight: 6, speed: .85, size: .030, life: 11, wander: .24, spawn: 2.8, gain: 1.1, base: .12 },
  mark: { longCount: 4, shortCount: 3, speed: .7, longSize: .05, shortSize: .10, life: 10, wander: .22, spawn: 1.8, gain: 1.2, thickness: .9, base: .14 },
  hover: { gain: 6.0, basePulse: .02, tau: 1.6 },
};
const glyphs = [
 ['M46 10L53 19','M10 28H88','M22 46H77V77Q77 81 67 79','M22 46V81','M50 31V92'],
 ['M11 33H89','M7 59H93','M37 12V47Q38 73 21 90','M66 11V91'],
 ['M18 34L20 49','M33 30L25 44','M26 12V54Q26 77 9 88','M24 62L35 78','M41 18V88','M42 18H89V88','M48 45H82','M65 29Q65 63 49 72','M65 51L79 70','M42 84H88'],
 ['M23 32Q22 45 15 51','M82 26Q77 38 68 44','M52 10Q55 66 12 89','M52 45Q60 73 89 89'],
];
const svgNode = tag => document.createElementNS(ns,tag);
const unit = value => Math.min(1,Math.max(0,value));
const smooth = value => {const t=unit(value);return t*t*(3-2*t);};
function pin(element,camera,width,height,points,paperWidth,paperHeight) {
  const corners=points.map(point=>{const p=camera.project(point,width,height);return [p.x,p.y];});
  const mat=solveHomography(paperWidth,paperHeight,corners);
  if(mat)element.style.transform='matrix3d('+[mat[0],mat[3],0,mat[6],mat[1],mat[4],0,mat[7],0,0,1,0,mat[2],mat[5],0,1].join(',')+')';
}

// A camera-facing ribbon with a world-space diameter. A vertical world
// segment needs a horizontal screen normal, unlike the pluckable strings.
function drawMark(mark,project,focal,age,time=0) {
  const end=mark.length*smooth((age-mark.delay)/mark.duration);
  if(end<=0){mark.path.setAttribute('d','');if(mark.glint)mark.glint.setAttribute('d','');return;}
  mark.hits=(mark.hits||[]).filter(hit=>time-hit.time<2.3);
  const points=[];
  for(let i=0;i<mark.samples.length;i++){
    const sample=mark.samples[i];
    if(sample.s<=end){points.push(project(sample));continue;}
    const last=mark.samples[i-1],t=(end-last.s)/(sample.s-last.s);
    points.push(project({p:last.p.map((p,k)=>p+(sample.p[k]-p)*t)}));
    break;
  }
  const left=[],right=[];
  const lit=litOf(mark.hits,time,TUNED.hover.tau);
  let flashD='',flashUp=[],flashLow=[];
  const flush=()=>{if(flashUp.length>1)flashD+='M'+flashUp.concat(flashLow.reverse()).join('L')+'Z';flashUp=[];flashLow=[];};
  for(let i=0;i<points.length;i++){
    const p=points[i],prev=points[Math.max(0,i-1)],next=points[Math.min(i+1,points.length-1)];
    const a=Math.hypot(p.x-prev.x,p.y-prev.y)||1,b=Math.hypot(next.x-p.x,next.y-p.y)||1;
    const ax=(prev.y-p.y)/a,ay=(p.x-prev.x)/a,bx=(p.y-next.y)/b,by=(next.x-p.x)/b;
    // 与线条同一套：世界偏移 → 屏幕像素（focal/z），包络/相位公式完全一致
    let offset=0,shine=0;
    for(const hit of mark.hits){
      const dt=time-hit.time, phase=Math.abs(p.s-hit.s)-dt*3.8;
      const envelope=Math.exp(-1.65*dt-phase*phase/.48);
      offset+=.010*hit.power*envelope*Math.cos(phase*6);
      shine=Math.max(shine,envelope*Math.min(1,hit.power*.22));
    }
    const shift=offset*focal/Math.max(.5,p.z);
    const px=p.x+ax*shift, py=p.y+ay*shift;
    // Miter a square capital even when a long straight meets a short arc.
    const r=focal*mark.width/(2*p.z*Math.max(.5,1+ax*bx+ay*by));
    const dx=(ax+bx)*r,dy=(ay+by)*r;
    left.push((px+dx).toFixed(2)+' '+(py+dy).toFixed(2));
    right.push((px-dx).toFixed(2)+' '+(py-dy).toFixed(2));
    // 闪光带：和线条一样，取半宽的 1.6×shine，作为一条独立的亮带
    if(shine>.045){
      const k=1.6*shine;
      flashUp.push((px+dx*k).toFixed(2)+' '+(py+dy*k).toFixed(2));
      flashLow.push((px-dx*k).toFixed(2)+' '+(py-dy*k).toFixed(2));
    }else if(flashUp.length)flush();
  }
  flush();
  mark.path.setAttribute('d','M'+left.concat(right.reverse()).join('L')+'Z');
  if(mark.glint)mark.glint.setAttribute('d',flashD);
  // 与线条同样的悬停点亮：平时很淡，拨到时回到原本的完整亮度
  mark.path.style.opacity=(mark.alpha*(TUNED.mark.base+(1-TUNED.mark.base)*Math.min(1,lit))).toFixed(3);
}

function insideQuad(x,y,quad) {
  let neg=false,pos=false;
  for(let i=0;i<4;i++){
    const a=quad[i],b=quad[(i+1)%4],d=(b.x-a.x)*(y-a.y)-(b.y-a.y)*(x-a.x);
    if(d<0)neg=true;else if(d>0)pos=true;
  }
  return !(neg && pos);
}

export class Title {
  constructor(el) {
    this.el=el;
    this.paper=el.querySelector('#inscription');
    drawLeaf(el.querySelector('.leaf-print'));
    this.colophon=el.querySelector('.colophon');
    this.credits=[...this.colophon.children];
    new ResizeObserver(()=>{this.creditBounds=null;}).observe(this.colophon);
    this.folio=el.querySelector('.folio');
    this.print=el.querySelector('#print-photo');
    const face=this.face=this.paper.querySelector('svg');
    this.footer=this.paper.querySelector('footer');
    // 毛玻璃由 gfx/frost-layer.js 在渲染管线里做（真实模糊 + 屏幕空间形状遮罩）
    this.frostOff=new URLSearchParams(location.search).get('frost')==='0';
    if(this.frostOff)document.body.classList.add('frost-off');
    this.strokes=[];
    let order=0;
    const defs=svgNode('defs');
    face.append(defs);
    this.characters=[];
    glyphs.forEach((glyph,col)=>{
      const mask=svgNode('mask'), ink=svgNode('text'), finish=svgNode('rect');
      const id='avenue-ink-'+col;
      mask.id=id; mask.setAttribute('maskUnits','userSpaceOnUse');
      mask.setAttribute('x',0); mask.setAttribute('y',0);
      mask.setAttribute('width',100); mask.setAttribute('height',100);
      for(const shape of glyph){
        const path=svgNode('path');
        path.setAttribute('d',shape);path.setAttribute('pathLength','1');
        path.setAttribute('stroke-width','24');path.style.strokeDashoffset=1;
        mask.append(path);this.strokes.push({path,delay:order++*.078+col*.13});
      }
      finish.setAttribute('width',100);finish.setAttribute('height',100);
      finish.setAttribute('fill','white');finish.style.opacity=0;
      mask.append(finish);defs.append(mask);
      ink.setAttribute('x',50);ink.setAttribute('y',85);ink.setAttribute('text-anchor','middle');
      ink.textContent='市井烟火'[col];ink.setAttribute('mask','url(#'+id+')');
      const character=svgNode('g');
      character.append(ink);face.append(character);
      this.characters.push({character,finish,delay:order*.078+col*.13+.52});
    });
    this.strings=el.querySelector('#strings');
    // 逐字卡片表演层（?cards=1 才启用；默认布局/观感完全不变）
    this.cardsOn=new URLSearchParams(location.search).get('cards')==='1';
    this.cards=this.cardsOn?new GlyphCards(this):null;
    if(this.cardsOn)window.__cards=this.cards;
    window.addEventListener('pointermove',event=>this.pluck(event));
  }
  pluck(event) {
    if(this.el.hidden) return;
    const now=event.timeStamp, prev=this.pointer;
    this.pointer=[event.clientX,event.clientY,now];
    if(!prev || now-prev[2]>160) return;
    const speed=Math.hypot(event.clientX-prev[0],event.clientY-prev[1])/Math.max(1,now-prev[2]);
    for(const line of this.lines ?? []) {
      if(this.clock-(line.last??-10)<.16) continue;
      for(let index=1;index<line.count;index++) {
        const start=line.screen[index-1], end=line.screen[index];
        const dx=end.x-start.x,dy=end.y-start.y;
        const side=(x,y)=>dx*(y-start.y)-dy*(x-start.x);
        const oldSide=side(prev[0],prev[1]),newSide=side(event.clientX,event.clientY);
        if(oldSide*newSide>0 || oldSide===newSide) continue;
        const alpha=oldSide/(oldSide-newSide);
        const along=((prev[0]+alpha*(event.clientX-prev[0])-start.x)*dx+(prev[1]+alpha*(event.clientY-prev[1])-start.y)*dy)/(dx*dx+dy*dy||1);
        if(along<0 || along>1) continue;
        if(line.side==='right'){
          const x=start.x+along*dx,y=start.y+along*dy,box=this.creditBounds;
          if(insideQuad(x,y,this.titleBounds) || (box && x>=box.left && y>=box.top && x<=box.right && y<=box.bottom))continue;
        }
        const s=start.s+along*(end.s-start.s);
        line.hits.push({s,time:this.clock,power:Math.min(9,1+speed*3)});
        line.last=this.clock; break;
      }
    }
    // 斗拱/拱/柱/环也一样可以“拨动”
    for(const mark of this.marks ?? []) {
      if(!mark.screen||this.clock-(mark.last??-10)<.16) continue;
      for(let index=1;index<mark.screen.length;index++) {
        const start=mark.screen[index-1], end=mark.screen[index];
        const dx=end.x-start.x,dy=end.y-start.y;
        const side=(x,y)=>dx*(y-start.y)-dy*(x-start.x);
        const oldSide=side(prev[0],prev[1]),newSide=side(event.clientX,event.clientY);
        if(oldSide*newSide>0 || oldSide===newSide) continue;
        const alpha=oldSide/(oldSide-newSide);
        const along=((prev[0]+alpha*(event.clientX-prev[0])-start.x)*dx+(prev[1]+alpha*(event.clientY-prev[1])-start.y)*dy)/(dx*dx+dy*dy||1);
        if(along<0 || along>1) continue;
        const s=start.s+along*(end.s-start.s);
        (mark.hits=mark.hits||[]).push({s,time:this.clock,power:Math.min(9,1+speed*3)});
        mark.last=this.clock;
        break;
      }
    }
  }
  setPhoto(url) {
    this.print.src=url;
    this.print.parentElement.hidden=false;
  }
  show(time,reply,friend) {
    this.start=time;this.el.hidden=false;
    this.el.querySelector('#print-reply').textContent=reply;
    this.footer.textContent=friend;
    emit(AUDIO.TITLE,{});
  }
  layout(width,height) {
    this.maskRect = null;
    this.width=width;this.height=height;
    this.vertical=width/height<=.82;
    this.paper.classList.toggle('vertical',this.vertical);
    this.face.setAttribute('viewBox',this.vertical?'0 0 206 202':'0 0 428 100');
    const edges=[0,83,182,296,428];
    this.characters.forEach(({character},i)=>{
      const pose=this.vertical
        ? `translate(${i<2?106:0},${i%2*102})`
        : `translate(${edges[i]},0) scale(${(edges[i+1]-edges[i])*.0096},1)`;
      character.setAttribute('transform',pose);
    });
    this.curb=composeCurb(width,height);
    // 逐字卡片的纸面矩形：和 maskRect 同一套「临时去掉 matrix3d 量布局」的做法
    if(this.cards){
      const face=this.face;
      const paperW=this.vertical?218:480, paperH=this.vertical?228:160;
      const tr=this.paper.style.transform;
      this.paper.style.transform='none';
      const pr=this.paper.getBoundingClientRect();
      const sr=face.getBoundingClientRect();
      const vb=(face.getAttribute('viewBox')||'0 0 428 100').split(/\s+/).map(Number);
      const gs=this.characters.map(({character})=>{
        const t=character.querySelector('text');
        const r=t.getBoundingClientRect();
        return {x:r.left-pr.left,y:r.top-pr.top,w:r.width,h:r.height,
          transform:character.getAttribute('transform'),tx:t.getAttribute('x'),ty:t.getAttribute('y'),ch:t.textContent};
      });
      const rects=gs.map(g=>({x:g.x,y:g.y,w:g.w,h:g.h}));
      this.paper.style.transform=tr;
      if(rects.every(r=>r.w>1&&r.h>1)){
        this.cards.layout(rects,gs.map(g=>({transform:g.transform,x:g.tx,y:g.ty,ch:g.ch})),
          [vb[2],vb[3]],sr.width,sr.height,{x:sr.left-pr.left,y:sr.top-pr.top},paperW,paperH);
        this.cards.cards.forEach((c,i)=>{c.paperG=this.characters[i].character;});
        this.cards.paperW=paperW;this.cards.paperH=paperH;
      }
    }
    this.strings.replaceChildren();
    const mask=svgNode('mask'),background=svgNode('rect');
    mask.id='right-curb-clearance';mask.setAttribute('maskUnits','userSpaceOnUse');
    for(const node of [mask,background]){
      node.setAttribute('x',0);node.setAttribute('y',0);
      node.setAttribute('width',width);node.setAttribute('height',height);
    }
    background.setAttribute('fill','white');
    this.titleHole=svgNode('polygon');
    this.creditHole=svgNode('rect');
    const feather=svgNode('filter'),blur=svgNode('feGaussianBlur');
    feather.id='credit-feather';blur.setAttribute('stdDeviation','4');
    feather.append(blur);this.creditHole.setAttribute('filter','url(#credit-feather)');
    mask.append(background,this.titleHole,this.creditHole);
    // Transverse ribs pass behind the type. Keep a faint continuous line
    // in its negative space; punching out the entire print would cut its feet.
    const ribMask=mask.cloneNode(false);
    ribMask.id='arcade-clearance';
    this.ribVeil=svgNode('polygon');this.ribVeil.setAttribute('fill','#898989');
    const creditUse=svgNode('use');this.creditHole.id='curb-credit-hole';
    creditUse.setAttribute('href','#curb-credit-hole');
    ribMask.append(background.cloneNode(false),this.ribVeil,creditUse);
    const defs=svgNode('defs'),right=svgNode('g'),ribs=svgNode('g');
    defs.append(feather,mask,ribMask);
    this.strings.append(defs);
    // 所有会动的线/记号放在一个分组里，泛光层用 <use> 引用它（不复制几何）
    const live=svgNode('g');live.id='curb-lines';this.live=live;
    this.strings.append(live);
    live.append(ribs);
    ribs.classList.add('arcade');
    ribs.setAttribute('mask','url(#arcade-clearance)');
    right.setAttribute('mask','url(#right-curb-clearance)');this.creditBounds=null;
    this.lines=this.curb.paths.map((spec,index)=>{
      const path=svgNode('path'),glint=svgNode('path');
      glint.classList.add('resonance');
      path.classList.add('curb-'+spec.side);
      (spec.side==='right' ? right : live).append(path,glint);
      return {...spec,path,glint,screen:[],hits:[],count:0,depthPrev:.5};
    });
    // 光斑场（纺锤亮点）+ Canvas 叠加层：线条的“可见性”由光斑决定，
    // SVG 线只是很淡的结构底稿，不再承担呼吸/流动
    this.spots=this.spots||new SpotField(0x5eed);
    this.light=this.light||new LightSheet(this.el,this.paper);
    this.lightDpr=Math.min(2,window.devicePixelRatio||1);
    if(this.lightW!==width||this.lightH!==height||this.lightD!==this.lightDpr){this.lightW=width;this.lightH=height;this.lightD=this.lightDpr;this.light.resize(width,height,this.lightDpr);}
    live.append(right);
    this.marks=this.curb.marks.map((spec,mi)=>{
      const path=svgNode('path'),glint=svgNode('path');
      glint.classList.add('resonance');
      ribs.append(path,glint);
      path.classList.add('curb-mark',spec.part);
      path.style.opacity=spec.alpha*TUNED.mark.base;
      const out={...spec,path,glint,hits:[],last:-10};
      if(spec.part==='portal'){
        // 柱脚向下渐隐：用一层线性渐变 mask 盖在主线与闪光带上，
        // 优先级最高——波纹/亮斑都穿不过去，下端和水平引导线断开、形成悬空感。
        const mask=svgNode('mask'),grad=svgNode('linearGradient'),rect=svgNode('rect');
        mask.id='portal-fade-'+mi;
        mask.setAttribute('maskUnits','userSpaceOnUse');
        for(const [k,v] of Object.entries({x:0,y:0,width,height}))mask.setAttribute(k,v);
        grad.id='portal-fade-grad-'+mi;
        grad.setAttribute('gradientUnits','userSpaceOnUse');
        grad.setAttribute('x1',0);grad.setAttribute('y1',0);grad.setAttribute('x2',0);grad.setAttribute('y2',1);
        const st0=svgNode('stop'),st1=svgNode('stop');
        st0.setAttribute('offset','0');st0.setAttribute('stop-color','black');
        st1.setAttribute('offset','1');st1.setAttribute('stop-color','white');
        grad.append(st0,st1);
        rect.setAttribute('x',0);rect.setAttribute('y',0);
        rect.setAttribute('width',width);rect.setAttribute('height',height);
        rect.setAttribute('fill','url(#'+grad.id+')');
        mask.append(rect);
        defs.append(mask,grad);
        path.setAttribute('mask','url(#'+mask.id+')');
        glint.setAttribute('mask','url(#'+mask.id+')');
        const post=spec.pieces&&spec.pieces[0];
        const postLen=post&&post.samples.length?post.samples[post.samples.length-1].s:1;
        out.fadeMask=mask;out.fadeGrad=grad;
        out.fadeS=Math.max(.2,postLen*.18);
      }
      return out;
    });
  }
  /**
   * 把标题注册到可复用毛玻璃层：遮罩在“纸面坐标”里光栅（字形正立），
   * 由 quad（纸面四角屏幕投影）在 shader 里逐像素反投影 —— 与 DOM 的 3D 贴面同一投影。
   */
  frostShapes(layer) {
    if (!layer) return;
    this.frostLayer=layer;
    if (this.frostOff || this.el.hidden) { layer.remove('title'); return; }
    const age = this.clock - this.start;
    if (age < 2.6) { layer.remove('title'); return; }
    const vertical = this.vertical;
    const paperW = vertical ? 218 : 480, paperH = vertical ? 228 : 160;
    const vbW = vertical ? 206 : 428, vbH = vertical ? 202 : 100;
    const svg = this.face;
    // 标定 <svg> 在题签内的真实布局矩形：临时去掉 matrix3d 量取（transform 不影响布局，同步恢复）
    if (!this.maskRect) {
      const tr = this.paper.style.transform;
      this.paper.style.transform = 'none';
      const pr = this.paper.getBoundingClientRect();
      const sr = svg.getBoundingClientRect();
      this.maskRect = { x: sr.left - pr.left, y: sr.top - pr.top, w: sr.width, h: sr.height };
      this.paper.style.transform = tr;
    }
    // 遮罩直接画在 <svg> 自己的布局矩形上（两者 viewBox/尺寸一致 = 同一像素映射）。
    // 曾用 maskRect.y - <small>.offsetHeight 做“校准”，那是被 frost-map 测试的
    // display:none（去掉 small 会让整个 svg 上移 12px）带出来的假对齐；真机上是
    // 11.6 纸面 px（屏幕上 ~50px）的竖直偏移。不要再用任何经验值。
    const sx = this.maskRect.x, sy = this.maskRect.y;
    window.__maskRect = this.maskRect;
    const contentW = this.maskRect.w, svgH = this.maskRect.h;
    // 遮罩光栅倍率：1:1 光栅会在 4x 放大的贴面上把字形边缘糊成 ~4px。
    // 倍率同时作用在 SVG 源（真矢量光栅，清晰边缘）和 atlas 槽位（见 frost-layer.js）。
    const MASK_SCALE = 2;
    const rectKey = [sx, sy, contentW, svgH, MASK_SCALE].map(v => v.toFixed(2)).join(',');
    if (!this.frostMaskImg || this.frostMaskLayout !== (vertical ? 'v' : 'h') || this.frostMaskKey !== rectKey) {
      this.frostMaskLayout = vertical ? 'v' : 'h';
      this.frostMaskKey = rectKey;
      const cs = getComputedStyle(svg.querySelector('text'));
      const chars = this.characters.map(({ character }) => {
        const t = character.querySelector('text');
        return '<g transform="' + character.getAttribute('transform') + '">'
          + '<text x="' + t.getAttribute('x') + '" y="' + t.getAttribute('y') + '" text-anchor="middle" fill="#fff">'
          + t.textContent + '</text></g>';
      }).join('');
      const markup = '<svg xmlns="http://www.w3.org/2000/svg" width="' + (contentW * MASK_SCALE) + '" height="' + (svgH * MASK_SCALE)
        + '" viewBox="0 0 ' + vbW + ' ' + vbH + '"><style>text{font:600 92px ' + cs.fontFamily.replace(/"/g, "'")
        + ';}</style>' + chars + '</svg>';
      const img = new Image();
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(markup);
      this.frostMaskImg = img;
      window.__frostMaskState = { markupLen: markup.length, src: img.src.slice(0, 40) };
      img.onload = () => { window.__frostMaskState.loaded = true; window.__frostMaskState.nw = img.naturalWidth; };
      img.onerror = () => { window.__frostMaskState.error = true; };
    }
    const maskImg = this.frostMaskImg;
    const fade = smooth((age - 2.6) / 0.6);
    const maskReady = !!(maskImg && maskImg.complete && maskImg.naturalWidth > 0);
    // 注意：场景时间可能被冻结（截图/测试），节流必须用真实时间，否则图像加载完成后永不重建
    const now = (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;
    const needRebuild = !maskReady || (now - (this.frostRebuildAt || -9) > 0.35);
    if (needRebuild) this.frostRebuildAt = now;
    layer.set('title', {
      size: [paperW, paperH],
      quad: this.frostCorners,
      rebuild: needRebuild,
      // 字离面浮起时，整块标题毛玻璃先淡出，把玻璃交给逐字卡片自己的面板
      opacity: 1.0 * fade * (1 - 0.9 * (this.cards ? this.cards.weight() : 0)),
      milk: 0.14,
      scale: MASK_SCALE,
      draw: (ctx, w, h, sc) => {
        if (!maskImg.complete || !maskImg.naturalWidth) return;
        ctx.drawImage(maskImg, sx * sc, sy * sc, contentW * sc, svgH * sc);
      },
    });
  }
  update(camera,width,height,time) {
    this.clock=time;
    this.flowTick=(this.flowTick||0)+1;
    const flowTick=this.flowTick;
    const age=time-this.start;
    if(this.width!==width || this.height!==height)this.layout(width,height);
    const float=Math.sin(age*.61)*.014;
    const point=(u,y)=>this.curb.point(u,y+float,Math.sin(age*.41)*.012);
    const top=this.vertical?1.11:1.21, foot=this.vertical?-.96:-.91;
    this.frostCorners=[point(0,top),point(1,top),point(1,foot),point(0,foot)]
      .map(p=>{const q=camera.project(p,width,height);return [q.x,q.y];});
    pin(this.paper,camera,width,height,[point(0,top),point(1,top),point(1,foot),point(0,foot)],
      this.vertical?218:480,this.vertical?228:160);
    // 逐字卡片：纸面 (px,py) → 世界点，和 pin() 用的是同一个 point()
    if(this.cards&&this.cards.enabled){
      const pw=this.vertical?218:480, ph=this.vertical?228:160;
      this.cards.update({camera,W:width,H:height,time,dt:Math.max(0,Math.min(.5,time-(this.lastTime??time))),
        corners:this.frostCorners, layer:this.frostLayer, ink:this.inkOpacity??1,
        map:(px,py)=>point(px/pw,top+(py/ph)*(foot-top))});
    }
    this.titleBounds=[point(-.015,top+.035),point(1.02,top+.035),point(1.02,foot-.035),point(-.015,foot-.035)]
      .map(p=>camera.project(p,width,height));
    const outline=this.titleBounds.map(({x,y})=>x.toFixed(2)+','+y.toFixed(2)).join(' ');
    this.titleHole.setAttribute('points',outline);this.ribVeil.setAttribute('points',outline);
    if(!this.creditBounds){
      const r=this.colophon.getBoundingClientRect(),pad=8;
      this.creditBounds={left:r.left-pad,top:r.top-pad,right:r.right+pad,bottom:r.bottom+pad};
      for(const [key,value] of Object.entries({x:r.x-pad,y:r.y-pad,width:r.width+2*pad,height:r.height+2*pad}))
        this.creditHole.setAttribute(key,value);
    }
    if(!this.settled) {
      this.strokes.forEach(({path,delay})=>path.style.strokeDashoffset=1-smooth((age-.44-delay)/.49));
      this.characters.forEach(({finish,delay})=>finish.style.opacity=smooth((age-.25-delay)/.37));
      this.inkOpacity=smooth((age-.26)/.82);
      this.el.style.setProperty('--ink',this.inkOpacity);
      this.footer.style.opacity=smooth((age-2.94)/1.12);
      this.folio.style.opacity=smooth((age-2.6)/1.55);
      this.folio.style.setProperty('--impress',(smooth((age-2.4)/1.6)*130-15)+'%');
      this.el.style.setProperty('--develop',smooth((age-3.65)/1.55));
      this.credits.forEach((item,index)=>{
        const f=smooth((age-3.7-index*.46)/1.05);
        item.style.opacity=f;item.style.transform=`translateY(${(1-f)*6}px)`;
      });
      this.settled=age>5.8;
    }
    const focal=camera.focal(height),basis=camera.basis();
    const eye=camera.pos;
    const project=({p,s})=>{
      const x=p[0]-eye[0],y=p[1]-eye[1],z=p[2]-eye[2];
      const dot=v=>v[0]*x+v[1]*y+v[2]*z;
      const depth=dot(basis.fwd);
      return {x:width*.5+focal*dot(basis.right)/depth,y:height*.5-focal*dot(basis.up)/depth,z:depth,s};
    };
    const dt=Math.max(0,Math.min(.5,time-(this.lastTime??time)));
    const spotFade=smooth((age-.15)/1.15);   // 光斑整体跟着标题淡入
    this.lastTime=time;
    if(this.light)this.light.begin();
    this.lines.forEach((line,index)=>{
      line.hits=line.hits.filter(hit=>time-hit.time<2.3);
      line.screen=line.samples.map(project);
      line.count=1+Math.floor(smooth((age-index*.075)/1.58)*(line.screen.length-1));
      // 每个光斑沿这条线自己的参数 u 游走；同一条线上同时有多个、各自随机生灭
      const spots=this.spots.update('line'+index,{
        count:index<5?TUNED.line.countLeft:TUNED.line.countRight,speed:TUNED.line.speed,size:TUNED.line.size,life:TUNED.line.life,wander:TUNED.line.wander,spawn:TUNED.line.spawn,
      },time,dt);
      const pts=line.screen.map(p=>({x:p.x,y:p.y}));
      const cum=cumulative(pts);
      const total=cum[cum.length-1]||1;
      // 可见子段（屏幕内）——光斑只在看得见的部分游走
      let first=-1,last=-1;
      for(let k=0;k<pts.length;k++){
        const q=pts[k];
        if(q.x>-40&&q.x<width+40&&q.y>-40&&q.y<height+40){if(first<0)first=k;last=k;}
      }
      const vis0=first<0?0:cum[first]/total,vis1=last<0?1:cum[last]/total;
      const mid=line.screen[line.screen.length>>1];
      const baseWidth=focal*line.width/(2*Math.max(.5,mid?mid.z:8));
      // 光斑跟随“向远处延伸”的书写动画：只有画到的部分才有光斑
      const drawn=(line.count-1)/Math.max(1,line.screen.length-1);
      const limit=(vis1>vis0)?Math.max(0,Math.min(1,(drawn-vis0)/Math.max(1e-6,(vis1-vis0)))):0;
      if(this.light&&total>2)this.light.drawSpots(pts,cum,spots,baseWidth,{
        vis0,vis1,gain:TUNED.line.gain*spotFade,limit,maxHalf:Math.max(2,(vis1-vis0)*total*0.45),
      });
      if(window.__lineDebug){
        this._dbg=this._dbg||{lines:[],marks:[]};
        this._dbg.lines[index]=spots.map(s2=>({u:+s2.u.toFixed(3),a:+s2.alpha.toFixed(3),size:+s2.size.toFixed(3)}));
        this._dbg.t=time;this._dbg.spawns=this.spots.spawnCount;this._dbg.groups=this.spots.groups.size;
        window.__lineSpots=this._dbg;
      }
      const upper=[],lower=[],lights=[];
      let flashUpper=[],flashLower=[];
      const lit=litOf(line.hits,time,TUNED.hover.tau);
      const finishFlash=()=>{
        if(flashUpper.length>1)lights.push('M'+flashUpper.concat(flashLower.reverse()).join('L')+'Z');
        flashUpper=[];flashLower=[];
      };
      for(let step=0;step<line.count;step++){
        const p=line.screen[step];
        let offset=0,shine=0;
        for(const hit of line.hits){
          const dt=time-hit.time, phase=Math.abs(p.s-hit.s)-dt*3.8;
          const envelope=Math.exp(-1.65*dt-phase*phase/.48);
          offset+=.010*hit.power*envelope*Math.cos(phase*6);
          shine=Math.max(shine,envelope*Math.min(1,hit.power*.22));
        }
        offset*=line.samples[step].mobility;
        let nx=0,ny=0;
        if(line.side==='right'){
          const a=line.screen[Math.max(0,step-1)],b=line.screen[Math.min(step+1,line.screen.length-1)];
          const px=b.x-a.x,py=b.y-a.y;
          const k=focal/(p.z*(Math.hypot(px,py)||1));
          nx=-py*k;ny=px*k;
        }
        const edge=dy=>{
          const lift=line.side==='right'?offset:offset+dy,depth=p.z+lift*basis.fwd[1];
          const x=p.x+lift*(focal*basis.right[1]-(p.x-width*.5)*basis.fwd[1])/depth+nx*dy;
          const y=p.y-lift*(focal*basis.up[1]+(p.y-height*.5)*basis.fwd[1])/depth+ny*dy;
          return x.toFixed(1)+' '+y.toFixed(1);
        };
        const half=line.width*.5;
        upper.push(edge(half));lower.push(edge(-half));
        if(shine>.045){
          flashUpper.push(edge(half*shine*1.6));flashLower.push(edge(-half*shine*1.6));
        }else if(flashUpper.length)finishFlash();
      }
      finishFlash();
      line.glint.setAttribute('d',lights.join(''));
      line.path.setAttribute('d','M'+upper.concat(lower.reverse()).join('L')+'Z');
      // 底稿亮度：平时 0.12；指针扫过（波纹）时回到原来的完整亮度
      const hover=Math.min(1,lit);
      const base=TUNED.line.base+TUNED.hover.basePulse*Math.sin(time*.9+index);
      line.path.style.opacity=(line.alpha*(base+(1-base)*hover)).toFixed(3);
      const midNow=line.screen[Math.floor(line.screen.length/2)];
      if(midNow)line.depthPrev=Math.min(1,Math.max(0,(midNow.z-3)/24));
    });
    this.marks.forEach((mark,mi)=>{
      mark.screen=mark.samples.map(project);
      if(mark.fadeGrad){
        const fadeS=mark.fadeS||.2;
        const bottom=mark.screen[0];
        let top=null;
        for(let k=0;k<mark.samples.length;k++)if(mark.samples[k].s>=fadeS){top=mark.screen[k];break;}
        if(bottom&&top){
          const g=mark.fadeGrad;
          g.setAttribute('x1',bottom.x.toFixed(1));g.setAttribute('y1',bottom.y.toFixed(1));
          g.setAttribute('x2',top.x.toFixed(1));g.setAttribute('y2',top.y.toFixed(1));
        }
      }
      drawMark(mark,project,focal,age,time);
      if(!this.light)return;
      const long=mark.length>1.0;
      const spots=this.spots.update('mark'+mi,{
        count: long?TUNED.mark.longCount:TUNED.mark.shortCount,speed:TUNED.mark.speed,
        size: long?TUNED.mark.longSize:TUNED.mark.shortSize,life:TUNED.mark.life,
        wander:TUNED.mark.wander,spawn:TUNED.mark.spawn,
      },time,dt);
      const reveal=smooth((age-mark.delay)/mark.duration);
      const pts=mark.screen.map(p=>({x:p.x,y:p.y}));
      const cum=cumulative(pts);
      const total=cum[cum.length-1]||1;
      const mid=mark.screen[mark.screen.length>>1];
      const baseWidth=focal*mark.width/(2*Math.max(.5,mid?mid.z:8));
      const fadeS=mark.fadeS||0;
      const tailFade=u=>{
        if(!fadeS)return 1;
        const sW=u*total;
        const a=Math.min(1,Math.max(0,sW/fadeS)),b=Math.min(1,Math.max(0,(total-sW)/fadeS));
        return a*a*(3-2*a)*b*b*(3-2*b);
      };
      if(total>2)this.light.drawSpots(pts,cum,spots,baseWidth,{
        vis0:0,vis1:1,gain:TUNED.mark.gain*spotFade,thickness:TUNED.mark.thickness,limit:reveal,
        maxHalf:Math.max(2,total*0.45*(0.15+0.85*reveal)),spotFade:tailFade,
      });
      if(window.__lineDebug&&this._dbg&&mark.part==='portal'&&mark.fadeGrad&&mark.screen[0]){
        this._dbg.fade=this._dbg.fade||[tailFade(0),tailFade(0.5),tailFade(1)];
        this._dbg.fadeMask=!!mark.fadeMask;
        this._dbg.fadeBottomY=Math.round(mark.screen[0].y);
      }
      if(window.__lineDebug&&this._dbg){
        this._dbg.marks[mi]=spots.length;
        this._dbg.marksMid=this._dbg.marksMid||[];
        this._dbg.posts=this._dbg.posts||[];
        const ms=mark.screen[mark.screen.length>>1];
        if(ms)this._dbg.marksMid[mi]={x:Math.round(ms.x),y:Math.round(ms.y)};
        // 倒 U 的两根柱：取折线首尾附近的采样点，供“竖向波纹”门禁用
        if(mark.part==='portal'){
          const a=mark.screen[2], b=mark.screen[mark.screen.length-3];
          if(a&&b)this._dbg.posts.push({x:Math.round(a.x),y:Math.round(a.y),x2:Math.round(b.x),y2:Math.round(b.y),h:Math.round(mark.screen[mark.screen.length>>1].y)});
        }
      }
    });
    if(this.light)this.light.end();
    // 斗拱/拱等结构底稿：统一很淡（点亮由光斑负责，指针波纹只作用于线条）
    if(flowTick%6===0)for(const mark of this.marks)mark.path.style.opacity=(mark.alpha*.14).toFixed(3);

  }
}
