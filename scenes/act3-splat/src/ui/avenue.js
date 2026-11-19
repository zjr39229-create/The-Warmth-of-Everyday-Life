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
const groundLine = (depth, height, index) => {
  const bend = Math.pow(Math.max(0,1-(depth-.5)/3.0),3);
  return [-2.36 + bend*(1.8+index*.16),height,0.796-depth];
};

export class Title {
  constructor(el) {
    this.el=el;
    this.paper=el.querySelector('#inscription');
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
        return groundLine(depth,height,index);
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
    const near=3.60*frame,far=8.85*frame;
    const corners=[[near,2.20],[far,2.20],[far,1.24],[near,1.24]].map(([depth,y])=>{
      const p=camera.project([-2.36+Math.sin(age*.4)*.012,y-1.43+float,.796-depth],width,height);
      return [p.x,p.y];
    });
    const mat=solveHomography(480,160,corners);
    if(mat)this.paper.style.transform='matrix3d('+[mat[0],mat[3],0,mat[6],mat[1],mat[4],0,mat[7],0,0,1,0,mat[2],mat[5],0,1].join(',')+')';
    this.strokes.forEach(({path,delay})=>path.style.strokeDashoffset=1-unit((age-.28-delay)/.46));
    this.characters.forEach(({finish,delay})=>finish.style.opacity=unit((age-delay)/.28));
    this.el.style.setProperty('--ink',unit(age*1.5));
    this.el.querySelectorAll('.colophon>*').forEach((item,index)=>item.style.opacity=unit((age-3.6-index*.5)/.85));
    this.lines.forEach((line,index)=>{
      line.hits=line.hits.filter(hit=>time-hit.time<1.8);
      line.screen=line.samples.map(([x,y,z])=>camera.project([x,y-1.43,.796+(z-.796)*frame],width,height));
      const count=1+Math.floor(unit((age-index*.07)/1.55)*(line.screen.length-1));
      line.path.setAttribute('d',line.screen.slice(0,count).map((p,step)=>{
        let y=p.y;
        for(const hit of line.hits){
          const dt=time-hit.time,wave=Math.abs(step-hit.index)-dt*22;
          y+=hit.power*Math.exp(-dt*2.2-wave*wave/35)*Math.sin(wave*.82);
        }
        return (step?'L':'M')+p.x.toFixed(2)+' '+y.toFixed(2);
      }).join(''));
      line.path.style.opacity=.39+.032*Math.sin(time*(3+index)+Math.sin(time*7.2+index));
    });
  }
}
