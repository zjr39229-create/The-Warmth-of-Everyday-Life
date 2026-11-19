import {readFileSync} from 'node:fs';
import {measureCanopy,grid} from '../src/scene/canopy.js';
const bytes=readFileSync(new URL('../points.bin',import.meta.url));
const {floor,counts,density}=measureCanopy(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength));
const [nx,ny,nz]=grid.size;
const samples=[];
for(let z=1;z<nz-1;z++)for(let x=1;x<nx-1;x++){
  const at=x+nx*z;
  if(counts[at]<24)continue;
  samples.push([x,z,floor[at]/counts[at]]);
}
let best={score:-1};
for(let az=-28;az<=28;az+=2)for(let el=16;el<=72;el+=2){
  const rad=Math.PI/180,dir=[Math.cos(az*rad)*Math.cos(el*rad),Math.sin(el*rad),Math.sin(az*rad)*Math.cos(el*rad)];
  let cross=0,sq=0,lsq=0,pairs=0;
  const litMap=new Map();
  for(const [x,z,luma] of samples){
    let optical=0;
    for(let step=1;step<38;step++){
      const sx=Math.round(x+dir[0]*step),sy=Math.round(.5+dir[1]*step),sz=Math.round(z+dir[2]*step);
      if(sx>=nx||sy>=ny||sz<0||sz>=nz)break;
      optical+=density[sx+nx*(sy+ny*sz)]*.53;
    }
    const lit=Math.exp(-optical);
    litMap.set(x+nx*z,lit);
  }
  for(const [x,z,luma] of samples)for(const delta of [1,nx,2,2*nx]){
    const at=x+nx*z,next=at+delta;
    if(!litMap.has(next))continue;
    const light=litMap.get(next)-litMap.get(at),diff=floor[next]/counts[next]-luma;
    cross+=light*diff;sq+=light*light;lsq+=diff*diff;pairs++;
  }
  const count=pairs,score=cross/Math.sqrt(sq*lsq);
  if(score>best.score)best={az,el,dir,score,count};
}
const cell=.125,width=272,height=208;
const light=new Float32Array(width*height),seen=new Uint32Array(light.length);
for(let offset=0;offset<bytes.length;offset+=16){
  const y=bytes.readFloatLE(offset+4);
  if(y<-.42||y>.10)continue;
  const x=Math.floor((bytes.readFloatLE(offset)+16)/cell),z=Math.floor((bytes.readFloatLE(offset+8)+23)/cell);
  if(x<0||z<0||x>=width||z>=height)continue;
  light[z*width+x]+=(.213*bytes[offset+12]+.715*bytes[offset+13]+.072*bytes[offset+14])/255;
  seen[z*width+x]++;
}
let groundAxis={contrast:-Infinity};
for(let angle=-55;angle<=55;angle++){
  let along=0,across=0,count=0;
  for(let radius=4;radius<=11;radius++){
    const dx=Math.round(radius*Math.cos(angle*Math.PI/180)),dz=Math.round(radius*Math.sin(angle*Math.PI/180));
    for(let at=0;at<light.length;at++){
      if(seen[at]<9)continue;
      const indices=[at+dx+width*dz,at-dx-width*dz,at-dz+width*dx,at+dz-width*dx];
      if(indices.some(index=>!(seen[index]>=9)))continue;
      const lum=light[at]/seen[at];
      const delta=indices.map(index=>Math.min(.35,Math.abs(lum-light[index]/seen[index])));
      along+=delta[0]+delta[1];across+=delta[2]+delta[3];count++;
    }
  }
  const contrast=(across-along)/count;
  if(contrast>groundAxis.contrast)groundAxis={angle,contrast,count};
}
console.log(JSON.stringify({groundAxis,proxyCorrelation:best}));
