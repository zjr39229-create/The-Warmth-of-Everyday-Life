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
//
// ★ 2026-11-20 修：上一版这里是 `fetch('./npc-place-tune.js')` —— **错在相对谁**。
//   fetch() 的相对路径是按**页面**（index.html 所在目录）解析的，不是按本模块。
//   于是路径变成 /scenes/act2-noodles/act2-runtime/npc-place-tune.js → 404 →
//   r.ok === false → 悄悄退回普通 import，"强制取新"**一次都没生效过**。
//   症状就是用户 11-20 报的第二次「还是原样」：普通刷新拿到的仍是 HTTP 缓存里那份旧 schema
//   （python -m http.server 不发 Cache-Control，Chrome 会按启发式新鲜度直接用缓存，不回头问服务器）。
//   现在一律先拼成**绝对 URL** 再 import / fetch —— 和 import 的解析规则一致。
//
// 路径怎么写（两种都行）：
//   * 相对本文件所在目录：`'./tuner.js'`（dev/ 内部互相引用的常用写法）；
//   * 绝对 URL：`new URL('./dev/mount-tuners.js', import.meta.url).href`
//     —— 从 dev/ 外面（比如 src/main.js）调用时用这种，别去数 `../`。
const stamp = new Map();
/** 本模块所在目录：相对路径以它为基准（和 import 的语义对齐） */
const HERE = new URL('./', import.meta.url);

export async function importFresh(path) {
  // 已经是绝对地址（http(s):、file:）或站点绝对路径（/…）就原样用
  const abs = /^[a-z][a-z0-9+.-]*:/i.test(path) || path.startsWith('/')
    ? path
    : new URL(path, HERE).href;
  let v = stamp.get(abs);
  if (v === undefined) {
    v = '';
    try {
      const r = await fetch(abs, { method: 'HEAD', cache: 'no-store' });
      if (r.ok) v = r.headers.get('last-modified') || r.headers.get('etag') || '';
    } catch { /* 拿不到就当没有 */ }
    stamp.set(abs, v);
  }
  // 拿不到版本号（file:// 之类）就退回普通 import，行为与以前一致
  if (!v) return import(abs);
  const url = new URL(abs);
  url.searchParams.set('v', v);
  return import(url.href);
}
