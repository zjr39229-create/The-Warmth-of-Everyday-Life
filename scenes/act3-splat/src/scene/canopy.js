export const grid = {origin:[-16,-.5,-23], size:[72,20,54], pitch:.5};
const [nx,ny,nz]=grid.size;
const index=(x,y,z)=>x+nx*(y+ny*z);

export function measureCanopy(buffer) {
  const xyz=new Float32Array(buffer), bytes=new Uint8Array(buffer);
  const mass=new Float32Array(nx*ny*nz), floor=new Float32Array(nx*nz), counts=new Uint32Array(nx*nz);
  for(let offset=0;offset<xyz.length;offset+=4){
    const x=Math.floor((xyz[offset]+16)*2),height=xyz[offset+1],y=Math.floor((height+.5)*2),z=Math.floor((xyz[offset+2]+23)*2);
    if(x<0||x>=nx||z<0||z>=nz||y<0||y>=ny)continue;
    const byte=offset*4,red=bytes[byte+12],green=bytes[byte+13],blue=bytes[byte+14],packed=bytes[byte+15];
    if(height>-.42 && height<.10){
      floor[x+nx*z]+=(.213*red+.715*green+.072*blue)/255;
      counts[x+nx*z]++;
    }
    if(height<.28 || blue>green*1.05 || Math.min(red,green,blue)>196)continue;
    const crown=height>1.35 && green>blue*1.10 && green>red*.56;
    const wood=red>green*.97 && green>blue*.94 && red<156;
    if(crown || wood)mass[index(x,y,z)]+= (packed&128)?2:1;
  }
  const density=new Float32Array(mass.length);
  for(let z=1;z<nz-1;z++)for(let y=1;y<ny-1;y++)for(let x=1;x<nx-1;x++){
    const at=index(x,y,z);
    const support=mass[at-nx]+mass[at+nx]+mass[at-1]+mass[at+1]+mass[at-nx*ny]+mass[at+nx*ny];
    if(support>12)density[at]=Math.min(1,Math.log1p(mass[at])*.16)*Math.min(1,support/80);
  }
  return {density,floor,counts};
}

export function lightField(density,sun){
  const out=new Uint8Array(density.length);
  for(let z=0;z<nz;z++)for(let y=0;y<ny;y++)for(let x=0;x<nx;x++){
    let optical=0;
    for(let step=.55;step<38;step++){
      const sx=Math.round(x+sun[0]*step),sy=Math.round(y+sun[1]*step),sz=Math.round(z+sun[2]*step);
      if(sx<0||sx>=nx||sy>=ny||sz<0||sz>=nz)break;
      optical+=density[index(sx,sy,sz)]*.53;
      if(optical>5)break;
    }
    out[index(x,y,z)]=Math.round(255*Math.exp(-optical));
  }
  return out;
}
