import { solveHomography } from '../gfx/screen.js';
import { emit, AUDIO } from '../core/bus.js';
import { composeCurb } from './curb.js';
import { drawLeaf } from './leaf-print.js';
import { FLOW, seed, linePresence, lineWave, blobAt, streakD, dougongD } from './flow.js';

const ns = 'http://www.w3.org/2000/svg';
// 运行时总开关：测试里窗口置 __flowOff=true 可临时回到静态线（几何/结构断言需要稳定不透明度）
const flowOn = () => FLOW.on && !(typeof window !== 'undefined' && window.__flowOff);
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
    this.lines=this.curb.paths.map((spec,index)=>{
      const path=svgNode('path'),glint=svgNode('path');
      glint.classList.add('resonance');
      path.classList.add('curb-'+spec.side);
      (spec.side==='right' ? right : this.strings).append(path,glint);
      return {...spec,path,glint,screen:[],hits:[],count:0,seed:seed(index+(spec.side==='right'?7:0))};
    });
    this.strings.append(right);
    // 曲线上的流动光斑（拱、环、脊、檐共用一条 additive 路径）
    this.markGlint=svgNode('path');
    this.markGlint.classList.add('mark-glint');
    ribs.append(this.markGlint);
    this.flowGlint=svgNode('path');
    this.flowGlint.classList.add('flow-glint');
    ribs.append(this.flowGlint);
    this.markSeeds=[];
    // 沿引导线缓慢前后扫描的斗拱（数量与速度可 URL 调）
    this.dougong=[];
    if(flowOn()){
      const count=Math.min(FLOW.dougong,8);
      for(let i=0;i<count;i++){
        const path=svgNode('path');
        path.classList.add('dougong');
        ribs.append(path);
        const tracks=[1,5,3,6,0,4];
        this.dougong.push({path,track:tracks[i%tracks.length],
          seed:seed(40+i),speed:.045+((i*37)%9)/9*.075,dir:i%2?1:-1,scale:.9+((i*13)%7)/7*.5});
      }
    }
    this.marks=this.curb.marks.map(spec=>{
      const path=svgNode('path');ribs.append(path);path.classList.add('curb-mark',spec.part);
      path.style.opacity=spec.alpha;
      return {...spec,path};
    });
  }
  /**
   * 把标题注册到可复用毛玻璃层：遮罩在“纸面坐标”里光栅（字形正立），
   * 由 quad（纸面四角屏幕投影）在 shader 里逐像素反投影 —— 与 DOM 的 3D 贴面同一投影。
   */
  frostShapes(layer) {
    if (!layer) return;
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
    // 校准：实测 DOM 字形墨迹比 maskRect 顶边高 <small> 的高度（12px）→ 遮罩按修正后的 y 光栅
    const smallEl = this.paper.querySelector('small');
    const smallShift = smallEl ? smallEl.offsetHeight : 0;
    const sx = this.maskRect.x, sy = this.maskRect.y - smallShift;
    window.__maskRect = this.maskRect;
    const contentW = this.maskRect.w, svgH = this.maskRect.h;
    const rectKey = [sx, sy, contentW, svgH].map(v => v.toFixed(2)).join(',');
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
      const markup = '<svg xmlns="http://www.w3.org/2000/svg" width="' + contentW + '" height="' + svgH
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
      opacity: 1.0 * fade,
      milk: 0.14,
      draw: (ctx) => {
        if (!maskImg.complete || !maskImg.naturalWidth) return;
        ctx.drawImage(maskImg, sx, sy, contentW, svgH);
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
    const focal=camera.focal(height),basis=camera.basis();
    const eye=camera.pos;
    const project=({p,s})=>{
      const x=p[0]-eye[0],y=p[1]-eye[1],z=p[2]-eye[2];
      const dot=v=>v[0]*x+v[1]*y+v[2]*z;
      const depth=dot(basis.fwd);
      return {x:width*.5+focal*dot(basis.right)/depth,y:height*.5-focal*dot(basis.up)/depth,z:depth,s};
    };
    let flowD='';
    this.lines.forEach((line,index)=>{
      line.hits=line.hits.filter(hit=>time-hit.time<2.3);
      line.screen=line.samples.map(project);
      line.count=1+Math.floor(smooth((age-index*.075)/1.58)*(line.screen.length-1));
      const sf=line.seed||(line.seed=seed(index));
      // 呼吸：每条线按自己的周期在 0..1 之间涨落，约一半时间接近消失
      const presence=flowOn()?linePresence(time,sf,FLOW.gain):1;
      const thick=flowOn()?.10+.90*presence:1;
      const alphaMul=flowOn()?.06+.94*presence:1;
      const lineLen=line.samples.length?line.samples[line.samples.length-1].s:1;
      const blobs=flowOn()?blobAt(time,sf):[];
      const N=line.samples.length;
      if(flowOn()&&(!line.flow||flowTick%2===0)){
        const off=new Float32Array(N),mul=new Float32Array(N);
        for(let i=0;i<N;i++){
          const sm=line.samples[i];
          off[i]=lineWave(time,sf,sm.s,FLOW.sway)*sm.mobility;
          let glow=0;
          if(lineLen>0)for(const blob of blobs){
            const gap=(sm.s/lineLen-blob.u)/blob.sigma;
            glow=Math.max(glow,Math.exp(-gap*gap));
          }
          mul[i]=1+.55*glow*FLOW.blob;
        }
        line.flow={off,mul};
      }
      const flowOffsets=line.flow?line.flow.off:null,flowMuls=line.flow?line.flow.mul:null;
      const upper=[],lower=[],lights=[],flowLights=[];
      let flashUpper=[],flashLower=[];
      // 光斑：屏幕空间短亮条（世界尺寸只有 1~2px，必须按像素画才看得见）
      if(flowOn()&&blobs.length&&lineLen>0&&line.screen.length>2){
        for(const blob of blobs){
          const target=blob.u*lineLen;
          let k=0;
          while(k<line.screen.length-2&&line.samples[k+1].s<target)k++;
          const pa=line.screen[Math.max(0,k)],pb=line.screen[Math.min(line.screen.length-1,k+1)];
          const px=(pa.x+pb.x)*.5,py=(pa.y+pb.y)*.5;
          const lenPx=Math.max(5,Math.min(20,focal*.085/Math.max(.6,pa.z)));
          const bright=(.55+.45*Math.sin(time*1.7+sf.phase2))*FLOW.blob;
          if(bright>.06){
            const tx=pb.x-pa.x,ty=pb.y-pa.y;
            flowLights.push(streakD(px,py,tx,ty,lenPx*1.65,lenPx*.42));
            flowLights.push(streakD(px,py,tx,ty,lenPx,lenPx*(.18+.08*bright)));
          }
        }
      }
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
        if(flowOffsets)offset+=flowOffsets[step];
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
        const half=line.width*.5*thick*(flowMuls?flowMuls[step]:1);
        upper.push(edge(half));lower.push(edge(-half));
        if(shine>.045){
          flashUpper.push(edge(half*shine*1.6));flashLower.push(edge(-half*shine*1.6));
        }else if(flashUpper.length)finishFlash();
      }
      finishFlash();
      line.glint.setAttribute('d',lights.join(''));
      if(flowLights.length&&this.flowGlint)flowD+=flowLights.join('');
      line.path.setAttribute('d','M'+upper.concat(lower.reverse()).join('L')+'Z');
      if(flowTick%3===0)line.path.style.opacity=(line.alpha+.014*Math.sin(time*(2+index)+Math.sin(time*4.2+index)))*alphaMul;
    });
    if(this.flowGlint)this.flowGlint.setAttribute('d',flowD);
    for(const mark of this.marks)drawMark(mark,project,focal,age);
    // 曲线上的流动光斑：拱/环/脊/檐各有一颗，沿各自长度缓慢循环
    if(flowOn()&&this.markGlint&&flowTick%2===0){
      let d='';
      for(let i=0;i<this.marks.length;i++){
        const mark=this.marks[i];
        const sf=this.markSeeds[i]||(this.markSeeds[i]=seed(80+i));
        if(!mark.samples.length)continue;
        const u=((time*sf.blobSpeed*1.45+sf.blobPhase)%1+1)%1;
        const target=u*mark.length;
        const ss=mark.samples;
        let k=0;
        while(k<ss.length-2&&ss[k+1].s<target)k++;
        const pa=project(ss[Math.max(0,k-1)]),pb=project(ss[Math.min(ss.length-1,k+1)]);
        const tx=pb.x-pa.x,ty=pb.y-pa.y;
        const px=(pa.x+pb.x)*.5,py=(pa.y+pb.y)*.5;
        if(i%2)continue;
        const lenPx=Math.max(5,Math.min(26,focal*.095/Math.max(.6,pa.z)));
        if(!(lenPx>1))continue;
        d+=streakD(px,py,tx,ty,lenPx*1.6,lenPx*.40);
        d+=streakD(px,py,tx,ty,lenPx,lenPx*.24);
      }
      this.markGlint.setAttribute('d',d);
    }
    // 移动斗拱：把引导线当轨道，前后缓慢扫描（端点自然淡出）
    if(flowTick%4!==0)return;
    for(const g of this.dougong){
      const line=this.lines[g.track%this.lines.length];
      if(!line||!line.screen||line.screen.length<3){g.path.setAttribute('d','');continue;}
      const wave=.5+.5*Math.sin(time*Math.PI*2*g.speed+g.seed.phase);
      const u=Math.max(0,Math.min(1,.5+(wave-.5)*.92*g.dir));
      const idx=Math.max(1,Math.min(line.screen.length-2,Math.round(u*(line.screen.length-1))));
      const p=line.screen[idx],p0=line.screen[idx-1],p1=line.screen[idx+1];
      const scale=Math.max(8,Math.min(15,focal*.10/Math.max(.6,p.z)))*(g.scale||1);
      if(!(scale>.25&&scale<90)){g.path.setAttribute('d','');continue;}
      g.path.setAttribute('d',dougongD(p.x,p.y,p1.x-p0.x,p1.y-p0.y,scale,g.seed.phase+time*.35));
      const edgeFade=Math.min(1,Math.min(u,.92-u)/.10);
      g.path.style.opacity=(.55+.22*wave)*(edgeFade>0?Math.max(0,edgeFade):0);
    }
  }
}
