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

export class Title {
  constructor(el) {
    this.el=el;
    this.paper=el.querySelector('#inscription');
    drawLeaf(el.querySelector('.leaf-print'));
    this.credits=[...el.querySelector('.colophon').children];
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
    this.lines=this.curb.paths.map(spec=>{
      const path=svgNode('path'),glint=svgNode('path');
      glint.classList.add('resonance');
      this.strings.append(path,glint);
      return {...spec,path,glint,screen:[],hits:[],count:0};
    });
  }
  update(camera,width,height,time) {
    this.clock=time;
    const age=time-this.start;
    if(this.width!==width || this.height!==height)this.layout(width,height);
    const float=Math.sin(age*.61)*.014;
    const point=(u,y)=>this.curb.point(u,y+float,Math.sin(age*.41)*.012);
    const top=this.vertical?1.11:1.21, foot=this.vertical?-.96:-.91;
    pin(this.paper,camera,width,height,[point(0,top),point(1,top),point(1,foot),point(0,foot)],
      this.vertical?218:480,this.vertical?228:160);
    this.glass={...this.curb.glass,amount:smooth((age-.44)/1.2),lift:float*this.curb.scale,age};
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
        const edge=dy=>{
          const lift=offset+dy,depth=p.z+lift*basis.fwd[1];
          const x=p.x+lift*(focal*basis.right[1]-(p.x-width*.5)*basis.fwd[1])/depth;
          const y=p.y-lift*(focal*basis.up[1]+(p.y-height*.5)*basis.fwd[1])/depth;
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
  }
}
