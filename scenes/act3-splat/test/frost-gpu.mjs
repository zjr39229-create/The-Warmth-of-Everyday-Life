// 标题玻璃层的 GPU 开销：同一帧交替「玻璃开/关」，用 EXT_disjoint_timer_query_webgl2
// 量整段合成（Post.render）的耗时。旧晶体层（900 方晶 + 两张半分辨率场）已经弃用，
// 这里量的是替代方案：半分辨率玻璃场 + 街景磨砂预过滤 + 全分辨率合成。
export async function measureFrostGpu(page) {
  return page.evaluate(async () => {
    const gl = document.querySelector('#c').getContext('webgl2');
    const timer = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    if (!timer) return { unavailable: 'EXT_disjoint_timer_query_webgl2' };
    const { Post } = await import('./src/gfx/post.js');
    const render = Post.prototype.render;
    let post, args;
    Post.prototype.render = function (...a) { post = this; args = a; return render.apply(this, a); };
    try {
      window.__act3.advanceTo(window.__act3.state.t);
    } finally {
      Post.prototype.render = render;
    }
    if (!args[4] || !args[4].frost) throw Error('Expected the glass field during the title');
    const gfx = window.__act3.params.GFX;
    const on = [], off = [];
    try {
      for (let i = 0; i < 30; i++) for (const active of (i % 2 ? [false, true] : [true, false])) {
        gfx.glassOn = active;
        const query = gl.createQuery();
        gl.beginQuery(timer.TIME_ELAPSED_EXT, query);
        render.apply(post, args);
        gl.endQuery(timer.TIME_ELAPSED_EXT);
        gl.flush();
        const deadline = performance.now() + 3000;
        while (!gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) {
          if (performance.now() > deadline) throw Error('GPU timing query did not complete');
          await new Promise(r => setTimeout(r, 2));
        }
        const ms = gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6;
        gl.deleteQuery(query);
        if (i >= 6 && !gl.getParameter(timer.GPU_DISJOINT_EXT)) (active ? on : off).push(ms);
      }
    } finally {
      gfx.glassOn = true;
      window.__act3.advanceTo(window.__act3.state.t);
    }
    const summarize = values => {
      values.sort((a, b) => a - b);
      return { n: values.length, median: values[Math.floor(values.length * .5)], p90: values[Math.floor(values.length * .9)] };
    };
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    return {
      size: [gl.drawingBufferWidth, gl.drawingBufferHeight],
      renderer: info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : 'unknown',
      milliseconds: { on: summarize(on), off: summarize(off) },
    };
  });
}
