#!/usr/bin/env node
/**
 * Walking Lab · 静态服务
 *
 *   node tools/serve.mjs [--port 8311] [--root <dir>] [--host 127.0.0.1]
 *
 * 设计要点（评测要可复跑）：
 *   - 所有响应强制 `Cache-Control: no-store`（本机 Chrome 的启发式缓存会把
 *     刚改的 index.html / .js 静默吃掉，必须关掉）；
 *   - 不发送 Last-Modified / ETag（有它们浏览器仍可能发条件请求，且 304 会绕过 no-store 的直觉）；
 *   - 默认 root = 仓库根目录，因此 `/lab/index.html`、`/node_modules/three/...` 都可直接访问；
 *   - `/__ping` 返回 JSON 供 eval.mjs 判断“服务是否已在跑、是不是我们自己的 serve”；
 *   - `/` 给一个极简目录索引，方便人工点开。
 *
 * 也作为模块被 eval.mjs 直接 import（startServer），避免子进程泄漏。
 */
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TOOLS_DIR = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(TOOLS_DIR, '..');
export const DEFAULT_PORT = 8311;
export const SERVER_KIND = 'walking-lab-serve/1';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.cjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.log': 'text/plain; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.bin': 'application/octet-stream',
  '.hdr': 'application/octet-stream',
  '.exr': 'application/octet-stream',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
};

/** 所有响应统一带这些头；no-store 是评测正确性的前提，不要动。 */
const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
  Pragma: 'no-cache',
  Expires: '0',
  'X-Content-Type-Options': 'nosniff',
  'Access-Control-Allow-Origin': '*',
};

function contentType(file) {
  return MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
}

/** 把 URL path 安全地映射到 root 下的绝对路径；越界返回 null。 */
function resolveTarget(root, urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath.split('?')[0].split('#')[0]);
  } catch {
    return null;
  }
  if (decoded.includes('\0')) return null;
  const slash = decoded.replace(/\\/g, '/');
  const wantsDir = slash.endsWith('/');
  const rel = path.posix.normalize('/' + slash.replace(/^\/+/, '')).replace(/^\/+/, '');
  if (rel.startsWith('..')) return null;
  const abs = path.resolve(root, rel);
  if (abs !== root && !abs.startsWith(root + path.sep)) return null;
  return { abs, rel, wantsDir };
}

async function statFile(p) {
  try {
    return await fsp.stat(p);
  } catch {
    return null;
  }
}

function htmlIndex(root, rel) {
  const dir = path.resolve(root, rel || '.');
  const rows = [];
  const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => {
    if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
  for (const e of entries) {
    if (e.name.startsWith('.')) continue;
    const name = e.name + (e.isDirectory() ? '/' : '');
    const href = path.posix.join('/', rel || '', name);
    rows.push(`<li><a href="${href}">${name}</a></li>`);
  }
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<title>Walking Lab · ${rel || '/'}</title>
<style>body{font:14px/1.6 ui-monospace,Consolas,monospace;background:#0b0e14;color:#cdd6f4;padding:24px}
a{color:#89b4fa}li{margin:2px 0}code{color:#a6e3a1}</style>
<h2>Walking Lab · 静态服务</h2>
<p><code>no-store</code> · root=<code>${root}</code> · path=<code>/${rel || ''}</code></p>
<ul>${rows.join('')}</ul>
<p><a href="/lab/index.html">lab/index.html</a> · <a href="/lab/mock.html">lab/mock.html</a> · <a href="/__ping">/__ping</a></p>
</html>`;
}

/**
 * 启动服务。
 * @param {{port?:number, root?:string, host?:string, quiet?:boolean}} [opts]
 * @returns {Promise<{server:http.Server, port:number, host:string, root:string,
 *                    origin:string, url:string, close:()=>Promise<void>}>}
 */
export function startServer(opts = {}) {
  const root = path.resolve(opts.root || REPO_ROOT);
  const host = opts.host || '127.0.0.1';
  const port = Number.isInteger(opts.port) ? opts.port : DEFAULT_PORT;
  const quiet = !!opts.quiet;

  const server = http.createServer(async (req, res) => {
    const t0 = performance.now();
    const urlPath = (req.url || '/').split('?')[0];
    const send = (status, headers, body) => {
      res.writeHead(status, { ...NO_STORE_HEADERS, ...headers });
      if (req.method === 'HEAD') return res.end();
      return res.end(body);
    };

    try {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        return send(405, { 'Content-Type': 'text/plain; charset=utf-8', Allow: 'GET, HEAD' }, 'method not allowed\n');
      }

      // 健康检查：eval.mjs 用它判断端口上跑的是不是本工具
      if (urlPath === '/__ping') {
        const body = JSON.stringify({
          ok: true,
          kind: SERVER_KIND,
          root,
          port,
          pid: process.pid,
          now: new Date().toISOString(),
        });
        return send(200, { 'Content-Type': 'application/json; charset=utf-8' }, body);
      }

      if (urlPath === '/favicon.ico') {
        return send(204, {});
      }

      const target = resolveTarget(root, urlPath);
      if (!target) {
        return send(400, { 'Content-Type': 'text/plain; charset=utf-8' }, 'bad path\n');
      }

      let file = target.abs;
      let st = await statFile(file);
      if (st && st.isDirectory()) {
        const idx = path.join(file, 'index.html');
        const idxSt = await statFile(idx);
        if (idxSt && idxSt.isFile()) {
          file = idx;
          st = idxSt;
        } else {
          const body = htmlIndex(root, target.rel);
          return send(200, { 'Content-Type': 'text/html; charset=utf-8', 'X-Root-Index': '1' }, body);
        }
      }
      if (!st || !st.isFile()) {
        if (!quiet) console.log(`[serve] 404 ${req.method} ${urlPath}`);
        return send(404, { 'Content-Type': 'text/plain; charset=utf-8' }, `not found: ${urlPath}\n`);
      }

      const headers = {
        'Content-Type': contentType(file),
        'Content-Length': String(st.size),
        // 明确禁止启发式缓存：不要让浏览器自己猜
        'X-Served-By': SERVER_KIND,
      };
      res.writeHead(200, { ...NO_STORE_HEADERS, ...headers });
      if (req.method === 'HEAD') return res.end();
      const stream = fs.createReadStream(file);
      stream.on('error', (err) => {
        if (!quiet) console.warn(`[serve] stream error ${file}: ${err.message}`);
        res.destroy();
      });
      stream.pipe(res);
      if (!quiet) {
        res.on('finish', () => {
          const ms = (performance.now() - t0).toFixed(1);
          console.log(`[serve] 200 ${req.method} ${urlPath} ${st.size}B ${ms}ms`);
        });
      }
    } catch (err) {
      if (!quiet) console.warn(`[serve] error ${req.method} ${urlPath}: ${err && err.stack}`);
      if (!res.headersSent) {
        send(500, { 'Content-Type': 'text/plain; charset=utf-8' }, 'internal error\n');
      } else {
        res.destroy();
      }
    }
  });

  const close = () =>
    new Promise((resolve) => {
      server.close(() => resolve());
      // 长连接（keep-alive）会拖住 close，直接断开
      if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
    });

  return new Promise((resolve, reject) => {
    const onError = (err) => {
      server.removeListener('listening', onListening);
      if (err && err.code === 'EADDRINUSE') {
        reject(
          new Error(
            `端口 ${port} 已被占用（EADDRINUSE）。换一个端口：node tools/serve.mjs --port 8312；` +
              `或先结束占用进程：Get-NetTCPConnection -LocalPort ${port}`,
          ),
        );
      } else {
        reject(err);
      }
    };
    const onListening = () => {
      server.removeListener('error', onError);
      const addr = server.address();
      const actualPort = typeof addr === 'object' && addr ? addr.port : port;
      const origin = `http://${host}:${actualPort}`;
      if (!quiet) {
        console.log(`[serve] ${SERVER_KIND} ${origin}  root=${root}  root-index=${origin}/lab/mock.html`);
        console.log('[serve] no-store: on（改文件后刷新即生效）');
      }
      resolve({ server, port: actualPort, host, root, origin, url: origin, close });
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, host);
  });
}

function parseCli(argv) {
  const out = { port: DEFAULT_PORT, root: REPO_ROOT, host: '127.0.0.1', quiet: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i];
    if (a === '--port') out.port = Number(next());
    else if (a.startsWith('--port=')) out.port = Number(a.slice(7));
    else if (a === '--root') out.root = path.resolve(next());
    else if (a.startsWith('--root=')) out.root = path.resolve(a.slice(7));
    else if (a === '--host') out.host = next();
    else if (a.startsWith('--host=')) out.host = a.slice(7);
    else if (a === '--quiet') out.quiet = true;
    else if (a === '--help' || a === '-h') {
      console.log(`用法: node tools/serve.mjs [--port 8311] [--root <dir>] [--host 127.0.0.1] [--quiet]`);
      process.exit(0);
    } else {
      console.warn(`[serve] 忽略未知参数: ${a}`);
    }
  }
  return out;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const cli = parseCli(process.argv.slice(2));
  startServer(cli).then((srv) => {
    console.log(`[serve] 就绪 → ${srv.origin}/lab/index.html  (Ctrl+C 退出)`);
    const shutdown = async () => {
      console.log('\n[serve] 关闭…');
      await srv.close();
      process.exit(0);
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
  }).catch((err) => {
    console.error(`[serve] 启动失败: ${err && err.message}`);
    process.exit(1);
  });
}
