#!/usr/bin/env python3
"""本地预览服务器：把整个仓库当静态站点发出去，并且**禁用 HTTP 缓存**。

为什么要自己写一个（2026-11-19，用户报"改了但打开还是旧的"）：
  标准库的 `python -m http.server` 只发 Last-Modified、不发 Cache-Control / ETag。
  浏览器对这种响应用**启发式新鲜度**（经验值 ≈ 文件年龄的 10%）：一个 1 小时前
  改过的 main.js，会被认为"还能再用 6 分钟"，这段时间里普通刷新（F5）连
  304 询问都不会发，直接吃磁盘缓存 —— 于是"改完代码、刷新、没变"，
  然后被误判成渲染 bug 或 CSS 问题，浪费半天。

  点云 bin 那一层还有 Cache API 兜着（src/core/assetcache.js：no-cache 取数据 +
  尺寸台账自证），所以 bin 一般不会中招；**中招的是 .html / .js / .json 这些
  入口文件本身**，它们恰好没有保护。

用法：
    python tools/dev_serve.py                 # 0.0.0.0:8000，根目录 = 仓库根
    python tools/dev_serve.py --port 8137 --bind 127.0.0.1
    python tools/dev_serve.py --root . --quiet
    python tools/dev_serve.py --clear-cache   # 见下方"清缓存"

说明：
  · 只发 `Cache-Control: no-store, must-revalidate` + `Pragma: no-cache`；
    不删 Last-Modified（无害，浏览器拿到 no-store 就不会拿它当新鲜度依据）。
  · 多线程：第二幕首屏是 183 个并发请求，单线程会把冷启动拖成串行，
    表现就是"main.js 载入失败：Failed to fetch dynamically imported module"。
  · 发一个 `X-Dev-Serve` 标记头：启动脚本靠它判断端口上是不是**这个**服务器，
    而不是"谁在这端口上答了个 200"——答 200 的也可能是别人起的旧服务器。
  · 只管开发预览，不要拿去当生产服务器（无 gzip、无 TLS、无鉴权）。

清缓存（--clear-cache）：
  服务器被中断 / 端口被别人抢走时，浏览器可能留下**半截的磁盘缓存**，
  之后每次加载都报 `net::ERR_CACHE_READ_FAILURE`，且 no-store 也救不回来
  （Chrome 先读旧条目，读失败就整条资源失败，根本不回头发请求）。
  `Clear-Site-Data: "cache"` 能清掉本源的 HTTP 缓存——但 Chrome 实现是
  "把整个磁盘缓存线性遍历一遍"，缓存大时会卡导航，所以**只对带 `?fresh=1`
  的 HTML 响应发**：首次打开（启动脚本会带）清一次，之后 F5 不再走这条路。
  注意只清 HTTP 缓存；Cache API（点云那 38 MB，assetcache.js）属于
  `"storage"` 指令，不受影响，不会被清掉。
"""

from __future__ import annotations

import argparse
import functools
import os
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

# Windows 注册表里的 MIME 不一定对，.js 有时被报成 text/plain（ES module 直接拒绝加载）。
# 这里显式兜一层：命中优先用我们的，未命中回落到标准库。
EXTRA_TYPES = {
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".bin": "application/octet-stream",
    ".glb": "model/gltf-binary",
    ".gltf": "model/gltf+json",
    ".wasm": "application/wasm",
    ".webp": "image/webp",
    # 中文字体：act2 的宋体字幕
    ".woff2": "font/woff2",
}


class NoStoreHandler(SimpleHTTPRequestHandler):
    """SimpleHTTPRequestHandler + 禁止缓存。"""

    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, **EXTRA_TYPES}

    # 由 main() 按 --clear-cache 覆盖（类属性，省得每个请求都从 server 上捞）
    clear_cache_on_html = False

    def end_headers(self) -> None:
        # 启动脚本用它认人：端口上答 200 的不一定是"我们的"服务器
        self.send_header("X-Dev-Serve", "act2/1")
        # 放在 end_headers 里而不是 send_head 里：404 / 目录列表 / 304 也一并带上，
        # 免得漏一个分支就又成"改了不生效"的现场。
        self.send_header("Cache-Control", "no-store, must-revalidate")
        self.send_header("Pragma", "no-cache")
        if self._should_clear_cache():
            # 值必须带引号，这是规范要求的语法
            self.send_header("Clear-Site-Data", '"cache"')
        super().end_headers()

    def _should_clear_cache(self) -> bool:
        """只在 `?fresh=1` 的 HTML 文档上清：每次清都要遍历整个磁盘缓存，很贵。"""
        if not type(self).clear_cache_on_html:
            return False
        if "fresh=1" not in self.path:
            return False
        ext = os.path.splitext(self.path.split("?", 1)[0])[1].lower()
        return ext in ("", ".html", ".htm")

    def log_message(self, fmt: str, *args) -> None:
        if not self.server.quiet:  # type: ignore[attr-defined]
            sys.stderr.write("%s - %s\n" % (self.address_string(), fmt % args))


def main() -> int:
    repo_root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    ap = argparse.ArgumentParser(description="静态预览服务器（禁用缓存）")
    ap.add_argument("--port", type=int, default=8000)
    ap.add_argument("--bind", default="0.0.0.0")
    ap.add_argument("--root", default=repo_root, help="站点根目录（默认 = 仓库根）")
    ap.add_argument("--quiet", action="store_true", help="不打印每个请求")
    ap.add_argument("--clear-cache", action="store_true",
                    help="带 ?fresh=1 的 HTML 响应加 Clear-Site-Data: \"cache\"（清本站 HTTP 缓存）")
    args = ap.parse_args()

    root = os.path.abspath(args.root)
    if not os.path.isdir(root):
        print(f"根目录不存在：{root}", file=sys.stderr)
        return 2

    NoStoreHandler.clear_cache_on_html = args.clear_cache

    handler = functools.partial(NoStoreHandler, directory=root)
    httpd = ThreadingHTTPServer((args.bind, args.port), handler)
    httpd.daemon_threads = True
    httpd.quiet = args.quiet  # type: ignore[attr-defined]

    shown = "127.0.0.1" if args.bind in ("0.0.0.0", "::") else args.bind
    print(f"serving {root}")
    print(f"  -> http://{shown}:{args.port}/  (Cache-Control: no-store)")
    if args.clear_cache:
        print('  -> Clear-Site-Data: "cache" on HTML requests carrying ?fresh=1')
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nbye")
    finally:
        httpd.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
