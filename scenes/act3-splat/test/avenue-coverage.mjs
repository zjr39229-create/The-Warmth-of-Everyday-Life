export async function measureCoverage(page) {
  return page.evaluate(async()=>{
    const {Camera,horizontalFwd}=await import('/src/core/camera.js');
    const {CAM,META,LOOK}=await import('/src/core/params.js');
    const {PointCloud,decodePoints}=await import('/src/gfx/points.js?coverage');
    const buffer=await (await fetch('/points.bin')).arrayBuffer();
    const canvas=document.createElement('canvas');
    const gl=canvas.getContext('webgl2',{antialias:false,alpha:true});
    const cloud=new PointCloud(gl,decodePoints(buffer));
    const camera=new Camera(), axis=horizontalFwd(META.yaw);
    camera.pos=[META.pos[0]+axis[0]*CAM.forward-axis[2]*CAM.sidewalk,META.pos[1]+CAM.eyeH,META.pos[2]+axis[2]*CAM.forward+axis[0]*CAM.sidewalk];camera.fov=CAM.fov;
    const src=new Float32Array(buffer),words=new Uint32Array(buffer),rows=[];
    for(const [W,H,turn,time] of [[960,540,0,20],[1920,1080,-1,26],[1920,1080,1,32]]){
      camera.yaw=META.yaw+CAM.yawOffset+turn*CAM.parallaxYaw;camera.pitch=CAM.pitch+turn*CAM.parallaxPitch;
      const {fwd}=camera.basis(),near=new Uint32Array(words.length);let end=0;
      for(let off=0;off<src.length;off+=4){
        const depth=(src[off]-camera.pos[0])*fwd[0]+(src[off+1]-camera.pos[1])*fwd[1]+(src[off+2]-camera.pos[2])*fwd[2];
        if(depth<7.55){near.set(words.subarray(off,off+4),end);end+=4;}
      }
      const foreground=new PointCloud(gl,{buffer:near.subarray(0,end),count:end/4});
      canvas.width=W;canvas.height=H;gl.viewport(0,0,W,H);gl.enable(gl.DEPTH_TEST);gl.clearColor(0,0,0,0);
      function mask(object,detail,scale){
        gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
        object.draw({camera,W,H,time,dpr:1,sizeMul:1.12*scale,look:LOOK,detail});
        const pixels=new Uint8Array(W*H*4);gl.readPixels(0,0,W,H,gl.RGBA,gl.UNSIGNED_BYTE,pixels);return pixels;
      }
      const before=mask(cloud,0,1),after=mask(cloud,1,1),support=mask(cloud,0,1.25),exclude=mask(foreground,0,1.25);
      let region=0,oldHoles=0,newHoles=0,newlyOpen=0,allSky=0;
      for(let row=0;row<H;row++)for(let col=0;col<W;col++){
        const alpha=(row*W+col)*4+3;if(!after[alpha])allSky++;
        if(row<H*.1||row>=H*.9||col<W*.1||col>=W*.9||!support[alpha]||exclude[alpha])continue;
        region++;if(!before[alpha])oldHoles++;if(!after[alpha])newHoles++;if(before[alpha]&&!after[alpha])newlyOpen++;
      }
      rows.push({W,H,turn,time,region,oldHoles,newHoles,newlyOpen,allSky,oldPct:100*oldHoles/region,newPct:100*newHoles/region,rawSkyPct:100*allSky/(W*H)});
      gl.deleteBuffer(foreground.buf);gl.deleteVertexArray(foreground.vao);
    }
    gl.getExtension('WEBGL_lose_context')?.loseContext();return rows;
  });
}
