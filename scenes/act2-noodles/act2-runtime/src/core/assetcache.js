// 资源加载层：并发限流 + 本地缓存（Cache API）。
//
// 背景（2026-11-17 性能分析，docs/PERF-LOAD.md）：
//   第二幕首屏要 46 MB / 183 个请求，其中 40.6 MB 是点云 bin。原来的写法是
//   `for (…) await fetch(url, {cache:'no-store'})` —— 串行 + 主动禁缓存。
//   实测限速 20 Mbps 下首帧 27.4 s，而且第二次进入**一个字节都不复用**。
//
// 这里只解决两件事，不碰渲染、不碰剧情：
//   1) 并发：所有 bin 先排队，最多 N 个同时在飞；建几何仍按 props.json 的原顺序
//      （items 的顺序、groundshadow 的遍历顺序、14 段 NPC 帧的帧序都不能变）。
//   2) 缓存：键 = __act2cache/<版本>/<url>，版本 = props.json 内容哈希 + assetVersion。
//      为什么不用 HTTP 缓存就够了：仓库是零构建的静态站点，文件名没有内容哈希，
//      而静态服务器（包括我们的 serve_mt.py）一律发 Cache-Control: no-store。
//      改服务器只解决自己这台，换个托管就复发。Cache API 在 HTTP 缓存之上，
//      服务器给不给缓存头都不影响；不支持的环境（比如 http 局域网 IP，非安全上下文）
//      自动退回普通 fetch，行为与改前完全一致。
//
// 调试开关：
//   ?nocache=1  彻底关掉本地缓存（改 bin 后不想手动清缓存时用）
//   ?par=N      覆盖并发数（默认 CONFIG.net.concurrency = 6）

const CACHE_NAME = 'act2-assets';
const PREFIX = '__act2cache';

export const cacheStats = {
  calls: 0,    // loadBin 被调用的总次数（= 命中 + 下载 + 降级）
  hit: 0,      // 命中本地缓存的文件数
  miss: 0,     // 真正走了网络的文件数
  bytes: 0,    // 实际下载的字节数（不含命中）
  put: 0,      // 写进缓存的文件数
  errors: 0,
  stale: 0,    // 缓存里的字节和尺寸台账不符 → 判定为旧版本，已丢弃重下
  mismatch: 0, // 下载回来的字节和台账不符 → 台账过期或被中间层缓存，拒绝写进缓存
};

let BASE_VERSION = 'v1';
let DISABLED = false;
let _cache = null, _opening = null, _broken = false;
const _writes = [];

/** 关掉缓存 / 设定初始状态。必须早于任何 loadBin 调用。 */
export function initCache({ disabled = false } = {}) {
  DISABLED = !!disabled;
}

/** 缓存版本号。改动 props.json（加物件、改 bin 路径、改 assetVersion）会自动换版本。 */
export function setAssetVersion(v) {
  BASE_VERSION = String(v || 'v1');
}

export function assetVersion() { return BASE_VERSION; }

// ---------------------------------------------------------------- 尺寸台账（缓存自愈）
// 为什么需要它（2026-11-18，同一类坑第四遍）：
//   缓存键 = props.json 内容哈希 + assetVersion。这两个东西只要不变，"内容变了、路径没变"
//   的重烘 bin 就会一直读到旧字节。以前的对策是"每次改 bin 记得手改 assetVersion" ——
//   靠人记。2026-11-18 那次就是这么中的：scene.bin 压平了、assetVersion 也改了，但换版本
//   那一下 Cache API miss，落到 fetch('default') 被浏览器 HTTP 缓存直接满足，旧字节被写进
//   *新版本*的键里。之后无论刷新几次都是旧的，而且 pruneCache 只清别的版本，清不到它。
//
// 现在改成"按尺寸自证"：离线跑 tools/gen_asset_manifest.py 生成本文件旁边的 assets.json，
// 记下每个 bin 的字节数；loadBin 拿到字节后先对尺寸 ——
//   · 缓存命中但尺寸不符 → 判毒，删条目、重新下载（不靠人改版本号也能自愈）；
//   · 下载回来尺寸不符 → 台账过期（改完 bin 忘了重生成），警告并且**不写缓存**，
//     免得把错的字节再存一遍（这次中毒就是这么来的）。
// 为什么不存哈希：21 MB 的文件每次进页面算一遍 sha 太重；字节数已经足够区分
//   "同一路径被重烘"（尺寸几乎必变），而且离线生成零成本。真要更强的校验，
//   把 assets.json 的数值换成 {bytes, hash} 即可，这里留了扩展位。
let _sizes = null;          // Map<相对路径, 字节数>
let _sizesStatus = 'off';   // off（没调用）| ok | missing（没有 assets.json）

/** 把 URL 归一成"相对页面目录"的路径，台账用它当键。
 *  props.json 里可能写 `./data/x.bin`，也可能写 `data/x.bin`；页面可能挂在
 *  /act2-runtime/ 也可能挂在根目录 —— 统一成 posix 相对路径才对得上。 */
function relPath(url) {
  try {
    const abs = new URL(url, document.baseURI);
    const base = new URL('./', document.baseURI).pathname;
    return abs.pathname.startsWith(base) ? abs.pathname.slice(base.length) : abs.pathname.replace(/^\/+/, '');
  } catch (e) {
    return null;
  }
}

/** 台账里这个 URL 应该有多少字节；没有台账 / 查不到 → 0（= 不校验，行为与改前一致）。 */
function wantBytes(url) {
  if (!_sizes) return 0;
  const k = relPath(url);
  return (k && _sizes.get(k)) || 0;
}

/** 读 assets.json（走 netFetch，同样 no-cache）。缺失 / 404 一律软失败。 */
export async function loadAssetSizes(url = './assets.json') {
  try {
    const { data } = await fetchJSON(url);
    const src = (data && data.sizes) || {};
    const m = new Map();
    for (const k of Object.keys(src)) {
      const n = +src[k];
      if (n > 0) m.set(String(k).replace(/^\.?\//, ''), n);
    }
    _sizes = m; _sizesStatus = m.size ? 'ok' : 'missing';
    if (m.size) console.log(`[cache] 尺寸台账 ${m.size} 条（${url}）`);
    else console.warn('[cache] assets.json 里没有 sizes，跳过尺寸校验');
  } catch (e) {
    _sizes = null; _sizesStatus = 'missing';
    console.log('[cache] 没有 assets.json，跳过尺寸校验（tools/gen_asset_manifest.py 可生成）');
  }
  return _sizesStatus;
}

export function sizesStatus() { return _sizesStatus; }

/** FNV-1a 32 位：只用来做缓存键，不承担密码学职责。 */
export function hash32(u8) {
  let h = 0x811c9dc5;
  for (let i = 0; i < u8.length; i++) {
    h ^= u8[i];
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

function cacheKey(url, ver) {
  // 合成 URL：同源、唯一，永远不会被真的请求（只用来在 Cache 里当键）
  return new URL(`${PREFIX}/${encodeURIComponent(ver)}/${encodeURIComponent(url)}`,
    new URL('./', location.href)).href;
}

async function openCache() {
  if (_broken || typeof caches === 'undefined') return null;
  if (_cache) return _cache;
  // 记住的是 Promise 而不是结果：并发发起的头 6 个请求会同时进这里，
  // 如果只存结果，后来者会在 open 还没完成时拿到 null 而绕过缓存
  // （2026-11-17 实测：113 个 bin 里有 9 个因此从来没被写进缓存）。
  if (!_opening) {
    _opening = caches.open(CACHE_NAME).then((c) => { _cache = c; return c; }).catch((e) => {
      // 隐私模式 / 配额为 0 / 非安全上下文：静默降级，不影响启动
      _broken = true;
      console.warn('[cache] 不可用，退回普通 fetch：', e && e.message);
      return null;
    });
  }
  return _opening;
}

async function netFetch(url) {
  // ⚠ 真正走网络时**必须 no-cache（强制重验证）**，不能用 'default'。
  //   2026-11-18 踩过：Cache API 换版本 → 这里是 miss → fetch(..., 'default')
  //   被浏览器的 **HTTP 缓存**直接满足，于是把旧 scene.bin 的字节写进了新版本的键里，
  //   之后无论怎么刷新都是旧数据（HUD 场景点数一直停在改之前的数字）。
  //   我们的静态服务器（python http.server）不发 Cache-Control / ETag，只发 Last-Modified，
  //   浏览器完全可能用启发式新鲜度直接命中 —— 对"内容变了但路径没变"的 bin 是致命的。
  //   no-cache 对 miss 不增加成本（本来就要下），对命中路径（Cache API）不经过这里。
  const res = await fetch(url, DISABLED ? { cache: 'no-store' } : { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${url} ${res.status}`);
  return res;
}

/** 取一个 bin 的原始字节。命中缓存时 0 字节网络。 */
export async function loadBin(url, ver = BASE_VERSION) {
  cacheStats.calls++;
  if (DISABLED) {
    cacheStats.miss++;
    const res = await netFetch(url);
    const buf = await res.arrayBuffer();
    cacheStats.bytes += buf.byteLength;
    return buf;
  }
  const c = await openCache();
  if (!c) {
    // 缓存不可用：照常下载，但计数照样要准（否则日志会骗人）
    cacheStats.miss++;
    const res = await netFetch(url);
    const buf = await res.arrayBuffer();
    cacheStats.bytes += buf.byteLength;
    return buf;
  }
  const key = cacheKey(url, ver);
  const want = wantBytes(url);
  try {
    const hit = await c.match(key);
    if (hit) {
      const buf = await hit.arrayBuffer();
      if (!want || buf.byteLength === want) {
        cacheStats.hit++;
        return buf;
      }
      // 键对得上、字节对不上：这就是"同名文件被重烘 + 键没换"留下的毒。
      // 不靠人改 assetVersion，直接丢条目重下（这就是自愈）。
      cacheStats.stale++;
      console.warn(`[cache] ${url}：缓存 ${buf.byteLength} B ≠ 台账 ${want} B，判为旧字节，丢弃重下`);
      try { await c.delete(key); } catch (e) {}
    }
  } catch (e) {
    cacheStats.errors++;
  }
  cacheStats.miss++;
  const res = await netFetch(url);
  const buf = await res.arrayBuffer();
  if (want && buf.byteLength !== want) {
    // 两种可能：① 改完 bin 忘了跑 tools/gen_asset_manifest.py（台账过期）；
    //           ② 中间还有一层缓存给了旧字节。
    // 两种都不该写进 Cache API，否则就是把毒存住 —— 这次就是这么中的。
    cacheStats.mismatch++;
    console.warn(`[cache] ${url}：下载 ${buf.byteLength} B ≠ 台账 ${want} B；本次不写缓存`
      + `（若是刚重烘过，跑 tools/gen_asset_manifest.py 更新台账）`);
    return buf;
  }
  cacheStats.bytes += buf.byteLength;
  // 写缓存不阻塞当前这帧的解析；load() 末尾会 flushCache() 等它落盘，
  // 否则"下一次进入"可能刚好撞上还没写完的那几个文件。
  // 注意：直接包 buf 而不是 buf.slice(0) —— 后者会把 21 MB 的场景再拷一份。
  // geometryFromBin 只读这块内存，不写，所以共享是安全的。
  _writes.push(
    c.put(key, new Response(buf))
      .then(() => { cacheStats.put++; })
      .catch((e) => { cacheStats.errors++; console.warn('[cache] put 失败', url, e && e.message); })
  );
  return buf;
}

/** 等所有写缓存落地（boot 末尾 await 一次即可）。 */
export async function flushCache() {
  if (!_writes.length) return;
  const all = _writes.splice(0, _writes.length);
  await Promise.all(all);
}

/** 取 JSON 并返回内容哈希（用来决定缓存版本）。
 *  一律 no-cache 重验证：manifest 才 15 KB，但它决定缓存版本，
 *  万一被 HTTP 缓存住了旧版本，新烘的 bin 就会一直读不到。 */
export async function fetchJSON(url) {
  const res = await netFetch(url);
  const buf = await res.arrayBuffer();
  const u8 = new Uint8Array(buf);
  const data = JSON.parse(new TextDecoder().decode(u8));
  return { data, hash: hash32(u8) };
}

/** 清掉别的版本留下的条目（换版本后不删会一直占配额）。 */
export async function pruneCache() {
  const c = await openCache();
  if (!c) return 0;
  try {
    const keys = await c.keys();
    let n = 0;
    for (const k of keys) {
      if (!k.url.includes(`/${PREFIX}/`)) continue;
      if (k.url.includes(`/${PREFIX}/${encodeURIComponent(BASE_VERSION)}`)) continue;
      await c.delete(k);
      n++;
    }
    if (n) console.log(`[cache] 清掉 ${n} 个旧版本条目`);
    return n;
  } catch (e) {
    return 0;
  }
}

/** 手动清空（调试用：__act2Cache.clear()）。 */
export async function clearCache() {
  try { await caches.delete(CACHE_NAME); } catch (e) {}
}

/** 并发闸：同时最多 n 个任务在飞，先来先跑（保证请求顺序 ≈ props.json 顺序）。 */
export function makePool(n = 6) {
  const limit = Math.max(1, n | 0);
  let active = 0;
  const q = [];
  const pump = () => {
    while (active < limit && q.length) {
      const job = q.shift();
      active++;
      Promise.resolve()
        .then(job.fn)
        .then(job.res, job.rej)
        .finally(() => { active--; pump(); });
    }
  };
  return (fn) => new Promise((res, rej) => { q.push({ fn, res, rej }); pump(); });
}

/** 一行汇总，boot 完打一次。 */
export function formatCacheLine() {
  const s = cacheStats;
  const mb = (s.bytes / 1048576).toFixed(1);
  return `调用 ${s.calls} · 命中 ${s.hit} / 下载 ${s.miss}（${mb} MB）/ 写入 ${s.put}`
    + (s.stale ? ` / 旧字节 ${s.stale}` : '')
    + (s.mismatch ? ` / 尺寸不符 ${s.mismatch}` : '')
    + (s.errors ? ` / 写失败 ${s.errors}` : '');
}
