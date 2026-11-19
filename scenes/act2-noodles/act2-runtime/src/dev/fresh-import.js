// 「拿最新版」的 dev 模块加载器。
//
// 为什么需要它（2026-11-19 踩的）：
//   调参台是一堆**动态 import** 的模块（./npc-place-tune.js、./motion-tune.js …）。
//   改完这些文件、普通刷新，浏览器有可能仍用旧模块 —— 于是出现"面板换了一半"：
//   mount-tuners（启动时静态加载）是新的，npc-place-tune（动态加载）还是旧的。
//   表现特别迷惑：面板标题还是旧的、每个滑条都停在**最小值** ——
//   因为旧 schema 读的是已经不存在的 CONFIG.stand，resolve 失败就当 0。
//
// 做法：HEAD 一下拿 Last-Modified / ETag，把它拼进 import 的 query。
//   文件一变，URL 就变，模块缓存自然失效 —— 不用改版本号、也不用人去硬刷新。
//   HEAD 失败（file:// 之类）就退回普通 import，行为与以前一致。
const stamp = new Map();

export async function importFresh(path) {
  let v = stamp.get(path);
  if (v === undefined) {
    v = '';
    try {
      const r = await fetch(path, { method: 'HEAD', cache: 'no-store' });
      if (r.ok) v = r.headers.get('last-modified') || r.headers.get('etag') || '';
    } catch { /* 拿不到就当没有 */ }
    stamp.set(path, v);
  }
  return v ? import(`${path}?v=${encodeURIComponent(v)}`) : import(path);
}
