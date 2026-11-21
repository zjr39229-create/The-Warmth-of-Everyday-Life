import { solveHomography } from '../gfx/screen.js';
import { emit, AUDIO } from '../core/bus.js';
import { composeCurb } from './curb.js';
import { drawLeaf } from './leaf-print.js';

const ns = 'http://www.w3.org/2000/svg';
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
function drawMark(mark,project,focal,age) {
  const end=mark.length*smooth((age-mark.delay)/mark.duration);
  if(end<=0){mark.path.setAttribute('d','');return;}
  const points=[];
  for(let i=0;i<mark.samples.length;i++){
    const sample=mark.samples[i];
    if(sample.s<=end){points.push(project(sample));continue;}
    const last=mark.samples[i-1],t=(end-last.s)/(sample.s-last.s);
    points.push(project({p:last.p.map((p,k)=>p+(sample.p[k]-p)*t)}));
    break;
  }
  const left=[],right=[];
  for(let i=0;i<points.length;i++){
    const p=points[i],prev=points[Math.max(0,i-1)],next=points[Math.min(i+1,points.length-1)];
    const a=Math.hypot(p.x-prev.x,p.y-prev.y)||1,b=Math.hypot(next.x-p.x,next.y-p.y)||1;
    const ax=(prev.y-p.y)/a,ay=(p.x-prev.x)/a,bx=(p.y-next.y)/b,by=(next.x-p.x)/b;
    // Miter a square capital even when a long straight meets a short arc.
    const r=focal*mark.width/(2*p.z*Math.max(.5,1+ax*bx+ay*by));
    const dx=(ax+bx)*r,dy=(ay+by)*r;
    left.push((p.x+dx).toFixed(2)+' '+(p.y+dy).toFixed(2));
    right.push((p.x-dx).toFixed(2)+' '+(p.y-dy).toFixed(2));
  }
  mark.path.setAttribute('d','M'+left.concat(right.reverse()).join('L')+'Z');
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
    // 单层字的半透明毛玻璃：字形内做背景磨砂（硬边、平面），白字半透明叠在上面
    this.frostOff=new URLSearchParams(location.search).get('frost')==='0';
    if(this.frostOff)document.body.classList.add('frost-off');
    const frost=document.createElement('div');
    frost.className='frost-type';
    frost.style.opacity='0';
    for(let i=0;i<2;i++){
      const im=document.createElement('img');
      im.className='frost-img';im.decoding='async';im.alt='';
      frost.append(im);
    }
    const milk=document.createElement('div');
    milk.className='frost-milk';
    frost.append(milk);
    el.insertBefore(frost,this.paper);
    this.frostDiv=frost;
    this.frostImgs=[...frost.querySelectorAll('img')];
    this.frostImgAt=-1;this.frostBusy=false;this.frostShotDone=false;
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
    defs.append(feather,mask,ribMask);this.strings.append(defs,ribs);
    ribs.classList.add('arcade');
    ribs.setAttribute('mask','url(#arcade-clearance)');
    right.setAttribute('mask','url(#right-curb-clearance)');this.creditBounds=null;
    this.lines=this.curb.paths.map(spec=>{
      const path=svgNode('path'),glint=svgNode('path');
      glint.classList.add('resonance');
      path.classList.add('curb-'+spec.side);
      (spec.side==='right' ? right : this.strings).append(path,glint);
      return {...spec,path,glint,screen:[],hits:[],count:0};
    });
    this.strings.append(right);
    this.marks=this.curb.marks.map(spec=>{
      const path=svgNode('path');ribs.append(path);path.classList.add('curb-mark',spec.part);
      path.style.opacity=spec.alpha;
      return {...spec,path};
    });
    this.buildFrostClip();
    this.frostShotDone=false;
  }
  /**
   * 毛玻璃裁切：不再用 PNG mask（会和 DOM 字形有字体/度量偏差 → 看起来像第二层）。
   * 改为在 #inscription 的 SVG 里建 <clipPath>，内容克隆自同一批 <g><text mask=...>，
   * 因此字体、字形、每字/每笔的书写遮罩动画都与白字完全同源；外层再用
   * translate(offX,offY) scale(k) 把 viewBox 坐标映射到纸张 CSS px（frost 元素的本地坐标）。
   */
  buildFrostClip() {
    const vertical=this.vertical;
    const W=vertical?218:480, H=vertical?228:160;
    const padX=vertical?7:12, padY=vertical?4:5;
    const svgH=vertical?193:109, vbW=vertical?206:428, vbH=vertical?202:100;
    const contentW=W-2*padX;
    const k=Math.min(contentW/vbW, svgH/vbH);
    const offX=padX+(contentW-vbW*k)/2;
    const offY=padY+(svgH-vbH*k)/2;
    this.frostDiv.style.width=W+'px';
    this.frostDiv.style.height=H+'px';
    let clip=this.frostClip;
    if(!clip){
      clip=svgNode('clipPath');
      clip.id='frost-clip';
      clip.setAttribute('clipPathUnits','userSpaceOnUse');
      this.face.append(clip);
      this.frostClip=clip;
      this.frostDiv.style.clipPath='url(#frost-clip)';
      this.frostDiv.style.webkitClipPath='url(#frost-clip)';
    }
    const g=svgNode('g');
    g.setAttribute('transform','translate('+offX.toFixed(3)+','+offY.toFixed(3)+') scale('+k.toFixed(5)+')');
    this.characters.forEach(({character})=>{
      g.append(character.cloneNode(true));   // 保留 mask=url(#avenue-ink-*) → 书写动画同步
    });
    clip.replaceChildren(g);
  }
  /**
   * 磨砂底图：把当前 WebGL 画面按纸张空间重采样（480×160），模糊后在 frost 层里交叉淡入。
   * 用真实图像而不是 backdrop-filter —— 后者在被 clip 的元素上会被浏览器丢掉（只剩半透明）。
   * 两张 img 交替，避免换图时的闪。
   */
  refreshFrostImage() {
    if (this.frostOff || this.frostBusy) return;
    const gl = document.getElementById('c');
    if (!gl || !this.frostCorners) return;
    const vertical = this.vertical;
    const paperW = vertical ? 218 : 480, paperH = vertical ? 228 : 160;
    const corners = this.frostCorners;
    // 纸张 → 屏幕 2D 仿射（最小二乘，4 角）
    const fit = (pts, s) => {
      let sxx = 0, sxy = 0, syy = 0, sx = 0, sy = 0, ux = 0, uy = 0, vx = 0, vy = 0, su = 0, sv = 0;
      for (let i = 0; i < 4; i++) {
        const [x, y] = pts[i], [u, v] = s[i];
        sxx += x * x; sxy += x * y; syy += y * y; sx += x; sy += y;
        ux += u * x; uy += u * y; vx += v * x; vy += v * y; su += u; sv += v;
      }
      const det = sxx * (syy * 4 - sy * sy) - sxy * (sxy * 4 - sy * sx) + sx * (sxy * sy - syy * sx);
      if (Math.abs(det) < 1e-6) return null;
      const inv = [
        (syy * 4 - sy * sy) / det, (sx * sy - sxy * 4) / det, (sxy * sy - syy * sx) / det,
        (sy * sx - sxy * 4) / det, (sxx * 4 - sx * sx) / det, (sxy * sx - sxx * sy) / det,
        (sxy * sy - syy * sx) / det, (sxx * sy - sxy * sx) / det, (sxx * syy - sxy * sxy) / det,
      ];
      return [
        inv[0] * ux + inv[1] * uy + inv[2] * su,
        inv[3] * ux + inv[4] * uy + inv[5] * su,
        inv[6] * ux + inv[7] * uy + inv[8] * su,
        inv[0] * vx + inv[1] * vy + inv[2] * sv,
        inv[3] * vx + inv[4] * vy + inv[5] * sv,
        inv[6] * vx + inv[7] * vy + inv[8] * sv,
      ];
    };
    const A = fit([[0, 0], [paperW, 0], [paperW, paperH], [0, paperH]], corners);
    if (!A) return;
    const srcW = gl.width, srcH = gl.height;
    const raw = this.frostRaw ?? (this.frostRaw = document.createElement('canvas'));
    if (raw.width !== srcW || raw.height !== srcH) { raw.width = srcW; raw.height = srcH; }
    const rctx = raw.getContext('2d', { willReadFrequently: true });
    rctx.setTransform(1, 0, 0, 1, 0, 0);
    rctx.drawImage(gl, 0, 0);
    const srcData = rctx.getImageData(0, 0, srcW, srcH).data;
    const snap = this.frostSnap ?? (this.frostSnap = document.createElement('canvas'));
    snap.width = paperW; snap.height = paperH;
    const sctx = snap.getContext('2d');
    const img = sctx.createImageData(paperW, paperH);
    const d = img.data;
    for (let y = 0; y < paperH; y++) {
      for (let x = 0; x < paperW; x++) {
        const u = A[0] * x + A[1] * y + A[2];
        const v = A[3] * x + A[4] * y + A[5];
        const sx = Math.max(0, Math.min(srcW - 1, Math.round(u)));
        const sy = Math.max(0, Math.min(srcH - 1, Math.round(v)));
        const si = (sy * srcW + sx) * 4, di = (y * paperW + x) * 4;
        d[di] = srcData[si]; d[di + 1] = srcData[si + 1]; d[di + 2] = srcData[si + 2]; d[di + 3] = 255;
      }
    }
    sctx.putImageData(img, 0, 0);
    // 空帧校验：WebGL canvas 偶尔读回全黑，下一帧重试，避免一次黑图造成闪烁
    let mean = 0, count = 0;
    for (let i = 0; i < d.length; i += 4 * 97) { mean += (d[i] + d[i + 1] + d[i + 2]) / 3; count++; }
    if (mean / Math.max(1, count) < 8) return;
    const blurred = this.frostBlurCanvas ?? (this.frostBlurCanvas = document.createElement('canvas'));
    blurred.width = paperW; blurred.height = paperH;
    const bctx = blurred.getContext('2d');
    bctx.setTransform(1, 0, 0, 1, 0, 0);
    bctx.clearRect(0, 0, paperW, paperH);
    bctx.filter = 'blur(12px) saturate(1.05) brightness(1.16)';
    bctx.drawImage(snap, 0, 0);
    bctx.filter = 'none';
    this.frostBusy = true;
    blurred.toBlob(blob => {
      if (!blob) { this.frostBusy = false; return; }
      const im = new Image();
      im.onload = () => {
        const next = (this.frostImgAt + 1) % 2;
        const show = this.frostImgs[next], hide = this.frostImgs[this.frostImgAt];
        if (show) show.src = im.src;
        if (show) show.style.opacity = '1';
        if (hide) hide.style.opacity = '0';
        this.frostImgAt = next;
        this.frostBusy = false;
        this.frostShotDone = true;
        if (this.frostUrl) URL.revokeObjectURL(this.frostUrl);
        this.frostUrl = im.src;
      };
      im.onerror = () => { this.frostBusy = false; };
      im.src = URL.createObjectURL(blob);
    }, 'image/png');
  }
  update(camera,width,height,time) {
    this.clock=time;
    const age=time-this.start;
    if(this.width!==width || this.height!==height)this.layout(width,height);
    const float=Math.sin(age*.61)*.014;
    const point=(u,y)=>this.curb.point(u,y+float,Math.sin(age*.41)*.012);
    const top=this.vertical?1.11:1.21, foot=this.vertical?-.96:-.91;
    const frostCorners=[point(0,top),point(1,top),point(1,foot),point(0,foot)]
      .map(p=>{const q=camera.project(p,width,height);return [q.x,q.y];});
    this.frostCorners=frostCorners;
    pin(this.paper,camera,width,height,[point(0,top),point(1,top),point(1,foot),point(0,foot)],
      this.vertical?218:480,this.vertical?228:160);
    if(this.frostDiv&&this.paper.style.transform)this.frostDiv.style.transform=this.paper.style.transform;
    if(!this.frostOff&&!this.frostShotDone&&age>2.6)this.refreshFrostImage();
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
      this.el.style.setProperty('--ink',smooth((age-.26)/.82));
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
    // 只有一层字：frost 层与白字共用同一批 text/mask，出现动画（逐笔书写/渐显）完全同步，
    // 整体透明度也跟随 --ink，所以不会出现“先有一层再出现第二层”。
    if(this.frostDiv){
      const frostFade=this.frostOff?0:smooth((age-.26)/.82);
      this.frostDiv.style.opacity=frostFade.toFixed(3);
    }
    const focal=camera.focal(height),basis=camera.basis();
    const eye=camera.pos;
    const project=({p,s})=>{
      const x=p[0]-eye[0],y=p[1]-eye[1],z=p[2]-eye[2];
      const dot=v=>v[0]*x+v[1]*y+v[2]*z;
      const depth=dot(basis.fwd);
      return {x:width*.5+focal*dot(basis.right)/depth,y:height*.5-focal*dot(basis.up)/depth,z:depth,s};
    };
    this.lines.forEach((line,index)=>{
      line.hits=line.hits.filter(hit=>time-hit.time<2.3);
      line.screen=line.samples.map(project);
      line.count=1+Math.floor(smooth((age-index*.075)/1.58)*(line.screen.length-1));
      const upper=[],lower=[],lights=[];
      let flashUpper=[],flashLower=[];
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
      finishFlash();line.glint.setAttribute('d',lights.join(''));
      line.path.setAttribute('d','M'+upper.concat(lower.reverse()).join('L')+'Z');
      line.path.style.opacity=line.alpha+.014*Math.sin(time*(2+index)+Math.sin(time*4.2+index));
    });
    for(const mark of this.marks)drawMark(mark,project,focal,age);
  }
}
