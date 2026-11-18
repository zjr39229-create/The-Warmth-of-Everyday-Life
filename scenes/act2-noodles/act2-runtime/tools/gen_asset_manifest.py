#!/usr/bin/env python
"""生成 assets.json：每个 bin 的**字节数台账**，给运行时的缓存层做自愈校验。

为什么需要（2026-11-18，同一类"数据明明改了、页面还是老的"第五遍）：
  缓存键 = props.json 内容哈希 + 手写 assetVersion。只重烘同名 bin（内容变了、路径没变）
  时它不变，于是旧字节一直命中。以前的对策是"记得改 assetVersion"——靠人记，就会忘；
  更糟的是换版本那一下 Cache API miss，请求被浏览器 HTTP 缓存满足，旧字节被写进**新**
  版本键里，之后怎么刷都刷不掉（pruneCache 只清别的版本，清不到它）。

  core/assetcache.js 现在会拿这里的数字做两道校验：
    · 缓存命中但尺寸不符 → 判旧字节、删条目、重下（自愈，不需要改版本号）；
    · 下载回来尺寸不符 → 台账过期，警告并且拒绝写入缓存（防止把毒存住）。

用法：
  python tools/gen_asset_manifest.py              # 写 assets.json
  python tools/gen_asset_manifest.py --check       # 只比对（CI / 提交前用），不一致退 1
  python tools/gen_asset_manifest.py --dry-run     # 打印统计，不写

约定：
  * 键 = 相对 **act2-runtime 目录** 的 posix 路径（如 data/scene.bin）。
    运行时的 relPath() 会把 props.json 里的 './data/x.bin' 归一成同一形式；
  * 只收 .bin（loadBin 只吃 bin；json 走 fetchJSON，不经过缓存层）；
  * 目录级跳过 .tmp / shots / node_modules / .git（临时截图与中间产物不算资产）。
"""
import argparse
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
RT = os.path.dirname(HERE)

SKIP_DIRS = {".tmp", "shots", "node_modules", ".git", "__pycache__"}
COMMENT = "由 tools/gen_asset_manifest.py 生成；改完任何 bin 都要重跑。运行时用它自愈缓存。"


def scan(root):
    sizes = {}
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = sorted(d for d in dirnames if d not in SKIP_DIRS)
        for fn in sorted(filenames):
            if not fn.lower().endswith(".bin"):
                continue
            p = os.path.join(dirpath, fn)
            rel = os.path.relpath(p, root).replace(os.sep, "/")
            sizes[rel] = os.path.getsize(p)
    return dict(sorted(sizes.items()))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--root", default=RT, help="act2-runtime 目录（默认本工具上一级）")
    ap.add_argument("--out", default=None, help="输出路径（默认 <root>/assets.json）")
    ap.add_argument("--check", action="store_true", help="只比对，不一致退 1")
    ap.add_argument("--dry-run", action="store_true", help="不写文件")
    a = ap.parse_args()

    root = os.path.abspath(a.root)
    out = os.path.abspath(a.out or os.path.join(root, "assets.json"))
    sizes = scan(root)
    total = sum(sizes.values())
    print(f"{len(sizes)} 个 bin，共 {total/1e6:.1f} MB  （root = {root}）")
    for k in list(sizes)[:6]:
        print(f"  {k:44s} {sizes[k]:>10,d}")
    if len(sizes) > 6:
        print(f"  … 其余 {len(sizes)-6} 条")

    payload = {"schemaVersion": 1, "_comment": COMMENT, "sizes": sizes}
    text = json.dumps(payload, ensure_ascii=False, indent=1) + "\n"

    old = None
    if os.path.exists(out):
        with open(out, "r", encoding="utf-8") as f:
            old = json.load(f).get("sizes")
    if old == sizes:
        print(f"[=] {out} 已是最新，无需改动")
        return 0
    if old is not None:
        added = sorted(set(sizes) - set(old))
        gone = sorted(set(old) - set(sizes))
        changed = sorted(k for k in sizes if k in old and sizes[k] != old[k])
        for k in changed:
            print(f"[~] {k}: {old[k]:,} → {sizes[k]:,} B  ({sizes[k]-old[k]:+,} B)")
        for k in added:
            print(f"[+] {k}: {sizes[k]:,} B")
        for k in gone:
            print(f"[-] {k}: {old[k]:,} B（文件已不在）")
        if not (added or gone or changed):
            print("[=] 内容相同")
    if a.check:
        print("[!] --check：台账与磁盘不一致")
        return 1
    if a.dry_run:
        print("--dry-run：不写文件")
        return 0
    tmp = out + ".tmp"
    with open(tmp, "w", encoding="utf-8", newline="\n") as f:
        f.write(text)
    os.replace(tmp, out)
    print(f"wrote {out}  {os.path.getsize(out)/1e3:.1f} KB")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
