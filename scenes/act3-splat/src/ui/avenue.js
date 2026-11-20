import { solveHomography } from '../gfx/screen.js';
import { emit, AUDIO } from '../core/bus.js';

const ns = 'http://www.w3.org/2000/svg';
const glyphs = [
 ['M46 10L53 19','M10 28H88','M22 46H77V77Q77 81 67 79','M22 46V81','M50 31V92'],
 ['M11 33H89','M7 59H93','M37 12V47Q38 73 21 90','M66 11V91'],
 ['M18 34L20 49','M33 30L25 44','M26 12V54Q26 77 9 88','M24 62L35 78','M41 18V88','M42 18H89V88','M48 45H82','M65 29Q65 63 49 72','M65 51L79 70','M42 84H88'],
 ['M23 32Q22 45 15 51','M82 26Q77 38 68 44','M52 10Q55 66 12 89','M52 45Q60 73 89 89'],
];
const svgNode = tag => document.createElementNS(ns,tag);
const unit = value => Math.min(1,Math.max(0,value));
const road = (depth,height,offset=0) => [-2.53+.20*(depth-3.35)+offset,height,.796-depth+.20*offset];
function pin(element,camera,width,height,points) {
  const corners=points.map(point=>{const p=camera.project(point,width,height);return [p.x,p.y];});
  const mat=solveHomography(480,160,corners);
  if(mat)element.style.transform='matrix3d('+[mat[0],mat[3],0,mat[6],mat[1],mat[4],0,mat[7],0,0,1,0,mat[2],mat[5],0,1].join(',')+')';
}

export class Title {
  constructor(el) {
    this.el=el;
    this.paper=el.querySelector('#inscription');
    this.glass=Array.from({length:6},()=>{
      const face=document.createElement('div');face.className='glass-face';el.insertBefore(face,this.paper);return face;
    });
    const face=this.paper.querySelector('svg');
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
      character.setAttribute('transform','translate('+col*109+',0)');
      character.append(ink);face.append(character);
      this.characters.push({finish,delay:order*.078+col*.13+.52});
    });
    this.lines=[1.86,1.06,.95,.69,.62].map((height,index)=>{
      const path=svgNode('path');
      el.querySelector('#strings').append(path);
      const samples=Array.from({length:85},(_,step)=> {
        const depth=.51*Math.pow(100,step/84);
        const bend=Math.max(0,1-(depth-.5)/3.0)**3;
        return road(depth,height-1.43,bend*(2.9+index*.16));
      });
      return {path,samples,screen:[],hits:[]};
    });
    window.addEventListener('pointermove',event=>this.pluck(event));
  }
  pluck(event) {
    if(this.el.hidden) return;
    const now=event.timeStamp, prev=this.pointer;
    this.pointer=[event.clientX,event.clientY,now];
    if(!prev || now-prev[2]>160) return;
    const speed=Math.hypot(event.clientX-prev[0],event.clientY-prev[1])/Math.max(1,now-prev[2]);
    for(const line of this.lines) {
      if(this.clock-(line.last??-10)<.16) continue;
      for(let index=1;index<line.screen.length;index++) {
        const start=line.screen[index-1], end=line.screen[index];
        const dx=end.x-start.x,dy=end.y-start.y;
        const side=(x,y)=>dx*(y-start.y)-dy*(x-start.x);
        const oldSide=side(prev[0],prev[1]),newSide=side(event.clientX,event.clientY);
        if(oldSide*newSide>0 || oldSide===newSide) continue;
        const alpha=oldSide/(oldSide-newSide);
        const along=((prev[0]+alpha*(event.clientX-prev[0])-start.x)*dx+(prev[1]+alpha*(event.clientY-prev[1])-start.y)*dy)/(dx*dx+dy*dy||1);
        if(along<0 || along>1) continue;
        line.hits.push({index:index-1+along,time:this.clock,power:Math.min(9,1+speed*3)});
        line.last=this.clock; break;
      }
    }
  }
  show(time) {this.start=time;this.el.hidden=false;emit(AUDIO.TITLE,{});}
  update(camera,width,height,time) {
    this.clock=time;
    const age=time-this.start;
    const float=Math.sin(age*.65)*.016;
    const frame=Math.max(1,1.58*height/width);
    const near=3.35*frame,far=12.8*frame;
    const point=(along,y,side=0)=>road(near+(far-near)*along,y*frame+float,side+Math.sin(age*.4)*.012);
    pin(this.paper,camera,width,height,[point(0,1.31),point(1,1.31),point(1,-.81),point(0,-.81)]);
    const glass=(end,top,back)=>point(end ? .31 : .018,top ? .39 : -.48,back ? -.28 : -.06);
    const front=[glass(0,1,0),glass(1,1,0),glass(1,0,0),glass(0,0,0)];
    const back=[glass(0,1,1),glass(1,1,1),glass(1,0,1),glass(0,0,1)];
    const faces=[back,[front[1],back[1],back[2],front[2]],[front[3],front[2],back[2],back[3]],[back[0],back[1],front[1],front[0]],[back[0],front[0],front[3],back[3]],front];
    faces.forEach((face,index)=>pin(this.glass[index],camera,width,height,face));
    this.strokes.forEach(({path,delay})=>path.style.strokeDashoffset=1-unit((age-.28-delay)/.46));
    this.characters.forEach(({finish,delay})=>finish.style.opacity=unit((age-delay)/.28));
    this.el.style.setProperty('--ink',unit(age*1.5));
    this.el.querySelectorAll('.colophon>*').forEach((item,index)=>item.style.opacity=unit((age-3.6-index*.5)/.85));
    const focal=camera.focal(height),basis=camera.basis();
    this.lines.forEach((line,index)=>{
      line.hits=line.hits.filter(hit=>time-hit.time<1.8);
      line.screen=line.samples.map(point=>camera.project(point,width,height));
      const count=1+Math.floor(unit((age-index*.07)/1.55)*(line.screen.length-1));
      const upper=[],lower=[];
      line.screen.slice(0,count).forEach((p,step)=>{
        let offset=0;
        for(const hit of line.hits){
          const dt=time-hit.time,wave=Math.abs(step-hit.index)-dt*22;
          offset+=.004*hit.power*Math.exp(-dt*2.2-wave*wave/35)*Math.sin(wave*.82);
        }
        const half=index===3 ? .009 : .006;
        for(const [edge,dy] of [[upper,half],[lower,-half]]){
          const lift=offset+dy,depth=p.z+lift*basis.fwd[1];
          const x=width*.5+((p.x-width*.5)*p.z+focal*lift*basis.right[1])/depth;
          const y=height*.5+((p.y-height*.5)*p.z-focal*lift*basis.up[1])/depth;
          edge.push(x.toFixed(2)+' '+y.toFixed(2));
        }
      });
      line.path.setAttribute('d','M'+upper.concat(lower.reverse()).join('L')+'Z');
      line.path.style.opacity=.48+.028*Math.sin(time*(3+index)+Math.sin(time*7.2+index));
    });
  }
}
