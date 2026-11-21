import { solveHomography } from '../gfx/screen.js';
import { emit, AUDIO } from '../core/bus.js';
import { composeCurb } from './curb.js';
import { drawLeaf } from './leaf-print.js';

const ns = 'http://www.w3.org/2000/svg';
// 与 avenue.css 的 --song 同栈：canvas 里画同一字体才能和 DOM 字形对齐
const SONG='"STZhongsong","Songti SC","Noto Serif CJK SC","Source Han Serif SC","SimSun",serif';
const glyphs = [
 ['M46 10L53 19','M10 28H88','M22 46H77V77Q77 81 67 79','M22 46V81','M50 31V92'],
 ['M11 33H89','M7 59H93','M37 12V47Q38 73 21 90','M66 11V91'],
 ['M18 34L20 49','M33 30L25 44','M26 12V54Q26 77 9 88','M24 62L35 78','M41 18V88','M42 18H89V88','M48 45H82','M65 29Q65 63 49 72','M65 51L79 70','M42 84H88'],
 ['M23 32Q22 45 15 51','M82 26Q77 38 68 44','M52 10Q55 66 12 89','M52 45Q60 73 89 89'],
];
const svgNode = tag => document.createElementNS(ns,tag);
const unit = value => Math.min(1,Math.max(0,value));
const smooth = value => {const t=unit(value);return t*t*(3-2*t);};
// 单应：解出的 8 元 b 按 row-major 组成 [[b0,b1,b2],[b3,b4,b5],[b6,b7,1]]，
// 与 CSS matrix3d 打包一致（见下方 pin）。
function applyH(m,x,y){const d=m[6]*x+m[7]*y+1;return [(m[0]*x+m[1]*y+m[2])/d,(m[3]*x+m[4]*y+m[5])/d];}
function invertH(m){
  // m 行主序 [a b c; d e f; g h 1]：screen = (m·(x,y,1)) / (g x + h y + 1)
  const a=m[0],b=m[1],c=m[2],d=m[3],e=m[4],f=m[5],g=m[6],h=m[7];
  const det=a*(e-f*h)-b*(d-f*g)+c*(d*h-e*g);
  if(!det)return null;
  const k=1/det;
  return [
    (e-f*h)*k, (c*h-b)*k, (b*f-c*e)*k,
    (f*g-d)*k, (a-c*g)*k, (c*d-a*f)*k,
    (d*h-e*g)*k, (b*g-a*h)*k, (a*e-b*d)*k,
  ];
}
// 行主序 3x3 单应相乘（用于 matCopy = T · mat）
function mulH(a,b){
  const o=new Array(9);
  for(let r=0;r<3;r++)for(let c=0;c<3;c++){
    o[r*3+c]=a[r*3]*b[c]+a[r*3+1]*b[3+c]+a[r*3+2]*b[6+c];
  }
  return o;
}
function pin(element,camera,width,height,points,paperWidth,paperHeight) {
  const corners=points.map(point=>{const p=camera.project(point,width,height);return [p.x,p.y];});
  const mat=solveHomography(paperWidth,paperHeight,corners);
  if(mat)element.style.transform='matrix3d('+[mat[0],mat[3],0,mat[6],mat[1],mat[4],0,mat[7],0,0,1,0,mat[2],mat[5],0,1].join(',')+')';
  return mat;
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
    // 立体 liquid glass：前层字形覆盖 + 8SSEDT 距离场（见 buildGlass/bakeSdf）；
    // 左侧副本 = 屏幕空间左移 Δ 的单应 matCopy 采样同一张覆盖（同形同大小，不烘进画布）。
    this.glassVersion=0;
    this.glassDirty=true;
    this.glassCanvas=document.createElement('canvas');
    // 副本屏幕左移量（× 题签屏幕宽）；URL 可调 ?glassCopyX=0.2
    const gq=new URLSearchParams(location.search);
    this.glassCopyX=gq.has('glassCopyX')&&Number.isFinite(+gq.get('glassCopyX'))?+gq.get('glassCopyX'):.24;
    window.addEventListener('pointermove',event=>this.pluck(event));
  }
  /** 玻璃层：纸张像素下的画布外扩 pad（容模糊与复制层溢出） */
  glassBox(){
    return this.vertical
      ? {w:218,h:228,padX:7,padY:4,svgH:193,vbW:206,vbH:202}
      : {w:480,h:160,padX:12,padY:5,svgH:109,vbW:428,vbH:100};
  }
  /**
   * 玻璃层字形覆盖（硬边，不羽化）：只画前层字形（R 通道），再从这里烘焙
   * 8SSEDT 有符号距离场（tSdf：R=距离编码 ±16 paper px，G/B=paper 空间梯度）。
   * 左侧副本不再烘进画布——它是屏幕空间左移 Δ 后的单应 matCopy 采样同一张覆盖。
   */
  buildGlass(){
    const box=this.glassBox(),pad=34,k=Math.min((box.w-2*box.padX)/box.vbW,box.svgH/box.vbH);
    const offX=box.padX+(box.w-2*box.padX-box.vbW*k)/2;
    const offY=box.padY+(box.svgH-box.vbH*k)/2;
    const paperW=box.w+2*pad,paperH=box.h+2*pad;
    const scale=2;                                  // 每纸张像素 2 画布像素
    const cw=Math.round(paperW*scale),ch=Math.round(paperH*scale);
    const cv=this.glassCanvas;
    if(cv.width!==cw||cv.height!==ch){cv.width=cw;cv.height=ch;}
    const ctx=cv.getContext('2d');
    ctx.setTransform(1,0,0,1,0,0);
    ctx.clearRect(0,0,cw,ch);
    ctx.textAlign='center';
    ctx.textBaseline='alphabetic';
    ctx.font='600 92px '+SONG;
    ctx.fillStyle='#ffffff';
    ctx.setTransform(2*k,0,0,2*k,scale*(pad+offX),scale*(pad+offY));
    glyphs.forEach((glyph,col)=>{
      const pose=this.vertical
        ? {tx:col<2?106:0,ty:(col%2)*102,sx:1}
        : {tx:[0,83,182,296][col],ty:0,sx:([83,99,114,132][col])*.0096};
      ctx.save();
      ctx.translate(pose.tx,pose.ty);
      ctx.scale(pose.sx,1);
      ctx.fillText('市井烟火'[col],50,85);
      ctx.restore();
    });
    ctx.setTransform(1,0,0,1,0,0);
    this.bakeSdf(cw,ch);
    this.glassVersion++;
    this.glassPaperW=paperW;this.glassPaperH=paperH;
  }
  /**
   * 8SSEDT 有符号距离场（canvas px，2x paper）。两次两遍扫描得到「到最近异类像素」的
   * 向量场；输出 RGBA8：R=0.5+d_paper/32（d∈[-16,16] paper px，正=字形内部），
   * G/B=0.5+∇d/2（paper 空间梯度）。只在这张画布重建时跑一次。
   */
  bakeSdf(w,h){
    const cv=this.sdfCanvas??(this.sdfCanvas=document.createElement('canvas'));
    if(cv.width!==w||cv.height!==h){cv.width=w;cv.height=h;}
    const src=this.glassCanvas.getContext('2d').getImageData(0,0,w,h).data;
    const n=w*h;
    const inside=new Uint8Array(n);
    for(let p=0;p<n;p++)inside[p]=src[p*4]>127?1:0;
    const distTo=(wantEdgeOfInside)=>{
      const srcClass=wantEdgeOfInside?0:1;   // 内部点找外部像素 / 外部点找内部像素
      const vx=new Int16Array(n),vy=new Int16Array(n);
      const BIG=4096;
      for(let p=0;p<n;p++){
        if(inside[p]===srcClass){vx[p]=0;vy[p]=0;}else{vx[p]=BIG;vy[p]=BIG;}
      }
      const cmp=(p,qx,qy)=>{
        const q=qy*w+qx;
        const ox=vx[q]+qx,oy=vy[q]+qy;
        const cx=vx[p],cy=vy[p];
        if(ox*ox+oy*oy<cx*cx+cy*cy){vx[p]=ox;vy[p]=oy;}
      };
      for(let y=1;y<h;y++)for(let x=1;x<w-1;x++){
        const p=y*w+x;cmp(p,x-1,y);cmp(p,x,y-1);cmp(p,x-1,y-1);cmp(p,x+1,y-1);
      }
      for(let y=h-2;y>=0;y--)for(let x=w-2;x>=1;x--){
        const p=y*w+x;cmp(p,x+1,y);cmp(p,x,y+1);cmp(p,x+1,y+1);cmp(p,x-1,y+1);
      }
      const out=new Float32Array(n);
      for(let p=0;p<n;p++)out[p]=Math.hypot(vx[p],vy[p]);
      return out;
    };
    const dIn=distTo(true),dOut=distTo(false);
    const d=new Float32Array(n);
    for(let p=0;p<n;p++)d[p]=inside[p]?dIn[p]:-dOut[p];
    const ctx=cv.getContext('2d');
    const img=ctx.createImageData(w,h);
    const data=img.data;
    const enc=v=>Math.max(0,Math.min(255,Math.round((.5+v*0.5)*255)));
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const p=y*w+x,i=p*4;
      const dp=d[p]*.5;                          // canvas px → paper px
      let gx=0,gy=0;
      if(x>0&&x<w-1)gx=(d[p+1]-d[p-1])*.5;       // ∂d_paper/∂paper_x
      if(y>0&&y<h-1)gy=(d[p+w]-d[p-w])*.5;
      data[i]=enc(dp/16);                        // R: ±16 paper px
      data[i+1]=enc(gx);                         // G: paper 空间梯度 x
      data[i+2]=enc(gy);                         // B: paper 空间梯度 y
      data[i+3]=255;
    }
    ctx.putImageData(img,0,0);
    this.sdfVersion=this.glassVersion+1;
  }
  /**
   * 玻璃层的每帧参数：前层单应 + **左侧三维副本**单应（四角沿世界相机右轴取负平移 Δ
   * 后重新解单应）+ 已烘好的覆盖/SDF。post.js 只用这些数据。
   * @param {number[][]} corners 题签四角的世界坐标
   * @param {object[]} proj 四角的屏幕投影（含 z 深度）
   */
  glassField(corners,proj,mat,age,paperW,paperH,width,height,camera){
    const pad=34;
    const inv=mat?invertH(mat):null;
    this.lastMat=mat;
    if(this.glassDirty){this.buildGlass();this.glassDirty=false;}
    // ---- 左侧玻璃层：**屏幕空间纯左平移** matCopy = T(-Δpx,0) · mat ----
    // 副本与白字完全同形同大小（不缩放、无剪切、无纵深），只是向左错开一层。
    const {fwd}=camera.basis();
    const eye=camera.pos;
    const center=[(corners[0][0]+corners[2][0])/2,(corners[0][1]+corners[2][1])/2,(corners[0][2]+corners[2][2])/2];
    const zc=Math.max(.1,(center[0]-eye[0])*fwd[0]+(center[1]-eye[1])*fwd[1]+(center[2]-eye[2])*fwd[2]);
    const focal=camera.focal(height);
    const titleW=Math.hypot(proj[1].x-proj[0].x,proj[1].y-proj[0].y);   // 上边屏幕宽度
    const copyX=this.glassCopyX??.24;
    const targetPx=copyX*titleW;
    const matCopy=mat?mulH([1,0,-targetPx, 0,1,0, 0,0,1],mat):null;
    const invCopy=matCopy?invertH(matCopy):null;
    const projCopy=proj.map(p=>({x:p.x-targetPx,y:p.y,z:p.z}));
    const pack=m=>m?new Float32Array([m[0],m[3],m[6],m[1],m[4],m[7],m[2],m[5],m[8]]):null;
    this.glass={
      mask:this.glassCanvas,maskVersion:this.glassVersion,
      sdf:this.sdfCanvas,sdfVersion:this.sdfVersion,
      css:[width,height],paper:[paperW+2*pad,paperH+2*pad],pad,
      toPaper:pack(inv),toPaperCopy:pack(invCopy),
      // 玻璃层在书写完成后再浮现（age≈2.3 起约 1s 渐入），避免书写期间出现未成字的玻璃影
      reveal:smooth((age-2.30)/1.05),
      // 只读调试/验收数据（Lead 会独立量化副本的三维性）
      debug:{
        frontCorners:proj.map(p=>[+p.x.toFixed(2),+p.y.toFixed(2),+p.z.toFixed(3)]),
        copyCorners:projCopy.map(p=>[+p.x.toFixed(2),+p.y.toFixed(2),+p.z.toFixed(3)]),
        copyMode:'screen-left',copyDeltaPx:+targetPx.toFixed(2),
        titleW:+titleW.toFixed(2),copyTargetPx:+targetPx.toFixed(2),copyX,
        zc:+zc.toFixed(3),focal:+focal.toFixed(2),
        toPaper:Array.from(pack(inv)||[]),toPaperCopy:Array.from(pack(invCopy)||[]),
        sdf:[this.glassCanvas.width,this.glassCanvas.height],
      },
    };
    if(typeof window!=='undefined')window.__glassView=this;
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
    // 字号/版面变了：玻璃层的字形覆盖要重画
    this.glassDirty=true;
  }
  update(camera,width,height,time) {
    this.clock=time;
    const age=time-this.start;
    if(this.width!==width || this.height!==height)this.layout(width,height);
    const float=Math.sin(age*.61)*.014;
    const point=(u,y)=>this.curb.point(u,y+float,Math.sin(age*.41)*.012);
    const top=this.vertical?1.11:1.21, foot=this.vertical?-.96:-.91;
    const corners=[point(0,top),point(1,top),point(1,foot),point(0,foot)];
    const paperW=this.vertical?218:480,paperH=this.vertical?228:160;
    const proj=corners.map(p=>camera.project(p,width,height));
    const corners2d=proj.map(p=>[p.x,p.y]);
    const mat=solveHomography(paperW,paperH,corners2d);
    if(mat)this.paper.style.transform='matrix3d('+[mat[0],mat[3],0,mat[6],mat[1],mat[4],0,mat[7],0,0,1,0,mat[2],mat[5],0,1].join(',')+')';
    this.glassField(corners,proj,mat,age,paperW,paperH,width,height,camera);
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
    this.frost={...this.curb.frost,lift:float*this.curb.scale,age,...(this.glass||{})};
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
