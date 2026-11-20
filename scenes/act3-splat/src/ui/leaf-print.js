// Small, one-colour botanical drawing. The veins share five ribs and are
// clipped by the serrated blade, so the fine marks read as one impression.
export function drawLeaf(canvas) {
  const ctx=canvas.getContext('2d');
  if(!ctx)return;
  canvas.width=264;canvas.height=246;
  ctx.scale(2,2);
  const blade=new Path2D('M64 88 Q54 94 43 91 L44 87 Q33 87 24 82 L28 78 Q16 73 8 62 L19 63 17 57 31 61 Q26 51 25 46 L18 28 Q31 35 40 38 L40 32 48 41 51 27 54 29 Q58 17 65 3 Q68 19 74 25 L77 21 80 39 Q91 32 99 22 L97 34 105 30 Q101 46 95 54 L104 51 102 57 121 53 Q111 67 101 73 L105 75 90 81 94 84 Q78 90 68 87 Z');
  ctx.fillStyle='rgba(255,252,239,.10)';ctx.fill(blade);
  ctx.strokeStyle='rgba(255,253,242,.88)';ctx.lineWidth=.88;ctx.stroke(blade);
  ctx.save();ctx.clip(blade);
  const root=[65,88];
  for(const [x,y,spread] of [[8,62,10],[18,28,13],[65,3,15],[100,22,12],[121,53,10]]){
    const dx=x-root[0],dy=y-root[1],len=Math.hypot(dx,dy);
    ctx.beginPath();ctx.moveTo(...root);ctx.quadraticCurveTo(root[0]+dx*.55-2,root[1]+dy*.38,x,y);
    ctx.strokeStyle='rgba(255,252,239,.9)';ctx.lineWidth=1.05;ctx.stroke();
    for(let k=1;k<10;k++){
      const t=k/10;
      const bx=root[0]+dx*t-4*t*(1-t), by=root[1]+dy*(.76*t+.24*t*t);
      for(const side of [-1,1]){
        const span=spread*(.24+.8*Math.sin(Math.PI*t))*(side===1?.9:1);
        const ex=bx+dx*.14-side*dy/len*span,ey=by+dy*.14+side*dx/len*span;
        ctx.beginPath();ctx.moveTo(bx,by);ctx.quadraticCurveTo((bx+ex)/2,by+dy*.09,ex,ey);
        ctx.strokeStyle='rgba(255,252,239,.65)';ctx.lineWidth=.58;ctx.stroke();
      }
    }
  }
  ctx.restore();ctx.beginPath();ctx.moveTo(66,86);ctx.bezierCurveTo(63,96,58,104,46,115);
  ctx.strokeStyle='#fffbed';ctx.lineWidth=1.45;ctx.stroke();
}
