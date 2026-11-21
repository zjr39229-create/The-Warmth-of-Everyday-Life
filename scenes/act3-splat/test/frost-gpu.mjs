// Isolate the material and the final composite. Replay one frozen street
// texture; alternate the A/B order to reduce power-state and clock bias.
export async function measureFrostGpu(page) {
  return page.evaluate(async()=>{
    const gl=document.querySelector('#c').getContext('webgl2');
    const timer=gl.getExtension('EXT_disjoint_timer_query_webgl2');
    if(!timer)return {unavailable:'EXT_disjoint_timer_query_webgl2'};
    const {Post}=await import('./src/gfx/post.js');
    const {FrostField}=await import('./src/gfx/frost-field.js');
    const render=Post.prototype.render, field=FrostField.prototype.render;
    let post,args;
    Post.prototype.render=function(...a){post=this;args=a;return render.apply(this,a);};
    try{window.__act3.advanceTo(window.__act3.state.t);}finally{Post.prototype.render=render;}
    if(!args[4].frost)throw Error('Expected the title material during GPU timing');
    let enabled,query;
    const on=[],off=[];
    FrostField.prototype.render=function(...a){
      gl.beginQuery(timer.TIME_ELAPSED_EXT,query);
      return enabled?field.apply(this,a):null;
    };
    try{
      for(let i=0;i<30;i++)for(const active of (i%2?[false,true]:[true,false])){
        enabled=active;query=gl.createQuery();render.apply(post,args);
        gl.endQuery(timer.TIME_ELAPSED_EXT);gl.flush();
        const deadline=performance.now()+3000;
        while(!gl.getQueryParameter(query,gl.QUERY_RESULT_AVAILABLE)){
          if(performance.now()>deadline)throw Error('GPU timing query did not complete');
          await new Promise(resolve=>setTimeout(resolve,2));
        }
        const ms=gl.getQueryParameter(query,gl.QUERY_RESULT)/1e6;
        gl.deleteQuery(query);
        if(i>=6 && !gl.getParameter(timer.GPU_DISJOINT_EXT))(active?on:off).push(ms);
      }
    }finally{FrostField.prototype.render=field;window.__act3.advanceTo(window.__act3.state.t);}
    const summarize=values=>{
      values.sort((a,b)=>a-b);
      return {n:values.length,median:values[Math.floor(values.length*.5)],p90:values[Math.floor(values.length*.9)]};
    };
    const info=gl.getExtension('WEBGL_debug_renderer_info');
    return {size:[gl.drawingBufferWidth,gl.drawingBufferHeight],renderer:info?gl.getParameter(info.UNMASKED_RENDERER_WEBGL):'unknown',
      milliseconds:{on:summarize(on),off:summarize(off)}};
  });
}
