"""通用点云道具自查 · 出图 + 判据（配合 probe.mjs 使用）。

判据（所有点云道具通用，2026-11-13 lead 定）：
  1) 轮廓外（整体 bbox 外扩 4px 之外）组件数 == 0
  2) 连通域数量 <= 点数的 1%（不碎成一片散点）
  3) 点径/点距：全部一致，(max-min)/p50 <= 5%
可选：stats.pointsOutside1mm == 0（程序侧无轮廓外点）

用法：
  python tools/pointcloud-selftest/report.py --dir _work/shots/selftest-act3-phone
  python tools/pointcloud-selftest/report.py --dir ... --count 4973 --name "act3 手机"
  python tools/pointcloud-selftest/report.py --dir ... --mode diff   # 无隔离渲染时
"""
import argparse
import json
import os
from collections import deque

import numpy as np
from PIL import Image, ImageDraw


def load(p):
    return np.asarray(Image.open(p).convert("RGB"), dtype=np.float32) / 255.0


def components(mask):
    H, W = mask.shape
    lab = np.zeros((H, W), dtype=np.int32)
    comps = []
    for y in range(H):
        row = mask[y]
        for x in range(W):
            if not row[x] or lab[y, x]:
                continue
            q = deque([(y, x)])
            lab[y, x] = len(comps) + 1
            n = 0
            ys = xs = 0
            while q:
                cy, cx = q.popleft()
                n += 1
                ys += cy
                xs += cx
                for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    ny, nx = cy + dy, cx + dx
                    if 0 <= ny < H and 0 <= nx < W and mask[ny, nx] and not lab[ny, nx]:
                        lab[ny, nx] = len(comps) + 1
                        q.append((ny, nx))
            comps.append({"n": n, "cy": ys / n, "cx": xs / n})
    comps.sort(key=lambda c: c["n"], reverse=True)
    return comps


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dir", required=True)
    ap.add_argument("--name", default=None)
    ap.add_argument("--mode", default="auto", choices=["auto", "isolate", "diff"])
    ap.add_argument("--lum", type=float, default=0.012, help="黑底模式的亮度阈值")
    ap.add_argument("--diff", type=float, default=0.035, help="差分模式的通道差阈值")
    ap.add_argument("--count", type=int, default=0, help="点数（缺省读 probe.json stats.count）")
    ap.add_argument("--max-outside", type=int, default=0)
    ap.add_argument("--max-component-ratio", type=float, default=0.01)
    ap.add_argument("--max-size-var", type=float, default=0.05)
    args = ap.parse_args()
    d = os.path.abspath(args.dir)
    name = args.name or os.path.basename(d)

    probe = {}
    pj = os.path.join(d, "probe.json")
    if os.path.exists(pj):
        probe = json.load(open(pj, encoding="utf-8"))
    stats = probe.get("stats") or {}
    count = args.count or int(stats.get("count") or 0)

    iso = os.path.join(d, "isolated.png")
    base = os.path.join(d, "without.png")
    if not os.path.exists(iso):
        raise SystemExit("missing isolated.png in " + d)
    img = load(iso)
    H, W = img.shape[:2]

    mode = args.mode
    if mode == "auto":
        lum = img @ np.array([0.2126, 0.7152, 0.0722])
        magenta = ((img[..., 0] > 0.8) & (img[..., 1] < 0.18) & (img[..., 2] > 0.8)).mean()
        mode = "isolate"
        if magenta > 0.3:
            mode = "magenta"
        elif float(np.median(lum)) > 0.35 and os.path.exists(base):
            mode = "diff"
    if mode == "diff":
        if not os.path.exists(base):
            raise SystemExit("diff mode needs without.png")
        diff = np.abs(img - load(base)).max(axis=2)
        mask = diff > args.diff
    elif mode == "magenta":
        mask = ~((img[..., 0] > 0.8) & (img[..., 1] < 0.18) & (img[..., 2] > 0.8))
    else:
        lum = img @ np.array([0.2126, 0.7152, 0.0722])
        mask = lum > args.lum

    comps = components(mask)
    ys, xs = np.where(mask)
    total = int(mask.sum())
    if len(xs):
        bbox = (int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max()))
    else:
        bbox = (0, 0, 0, 0)
    bb = (bbox[0] - 4, bbox[1] - 4, bbox[2] + 4, bbox[3] + 4)
    outside = [c for c in comps[1:] if not (bb[0] <= c["cx"] <= bb[2] and bb[1] <= c["cy"] <= bb[3])]

    # 点径一致性
    ss = stats.get("sizeOverSpacing") or stats.get("sizeRatio") or None
    size_var = None
    if ss and ss.get("p50"):
        size_var = (float(ss["max"]) - float(ss["min"])) / float(ss["p50"])
    max_comps = max(1, int(np.ceil(count * args.max_component_ratio))) if count else None

    checks = []
    checks.append(("轮廓外组件=0", len(outside), args.max_outside, len(outside) <= args.max_outside))
    if max_comps:
        checks.append((f"连通域≤点数1%（{max_comps}）", len(comps), max_comps, len(comps) <= max_comps))
    else:
        checks.append(("连通域≤点数1%", len(comps), "N/A（无点数）", None))
    if size_var is not None:
        checks.append((f"点径/点距波动≤{int(args.max_size_var*100)}%", f"{size_var*100:.2f}%", f"{int(args.max_size_var*100)}%", size_var <= args.max_size_var))
    else:
        checks.append(("点径/点距波动≤5%", "N/A", "5%", None))
    if "pointsOutside1mm" in stats:
        checks.append(("程序侧轮廓外点=0", stats["pointsOutside1mm"], 0, stats["pointsOutside1mm"] == 0))

    all_ok = all(c[3] is not False for c in checks)

    # 出图：抠出来的道具 + 棋盘底 + bbox/越界组件标注
    checker = np.zeros((H, W, 3), np.float32)
    s = 24
    yy, xx = np.mgrid[0:H, 0:W]
    checker[...] = np.where((((yy // s) + (xx // s)) % 2)[..., None] == 0, 0.62, 0.70)
    vis = np.where(mask[..., None], img, checker)
    out = Image.fromarray((np.clip(vis, 0, 1) * 255).astype(np.uint8))
    dr = ImageDraw.Draw(out)
    dr.rectangle([bbox[0] - 6, bbox[1] - 6, bbox[2] + 6, bbox[3] + 6], outline=(255, 220, 120), width=2)
    for c in outside:
        dr.ellipse([c["cx"] - 6, c["cy"] - 6, c["cx"] + 6, c["cy"] + 6], outline=(255, 60, 60), width=2)
    dr.text((14, 12), f"{name}: bbox {bbox[2]-bbox[0]}x{bbox[3]-bbox[1]} px  components {len(comps)}  outside {len(outside)}", fill=(20, 20, 20))
    dr.text((14, 32), f"points {count or '-'}  mask px {total}  size/spacing {ss or 'N/A'}", fill=(20, 20, 20))
    annotated = os.path.join(d, "report_annotated.png")
    out.save(annotated)

    rep = {
        "name": name,
        "dir": d,
        "mode": mode,
        "bbox": bbox,
        "components": len(comps),
        "largest_component_px": comps[0]["n"] if comps else 0,
        "mask_px": total,
        "outside_components": len(outside),
        "count": count,
        "size_over_spacing": ss,
        "size_spread": size_var,
        "stats": stats,
        "checks": [{"name": c[0], "value": c[1], "limit": c[2], "pass": c[3]} for c in checks],
        "pass": bool(all_ok),
    }
    json.dump(rep, open(os.path.join(d, "report.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)

    lines = [f"# 点云道具自查：{name}", "", f"- 目录：`{d}`", f"- 模式：{mode}", "",
             "| 判据 | 实测 | 阈值 | 结果 |", "|---|---|---|---|"]
    for n, v, lim, ok in checks:
        lines.append(f"| {n} | {v} | {lim} | {'PASS' if ok else ('FAIL' if ok is False else 'N/A')} |")
    lines += ["", f"- bbox：{bbox[2]-bbox[0]}×{bbox[3]-bbox[1]} px，连通域 {len(comps)}（最大 {rep['largest_component_px']} px）",
              f"- 点数：{count or '未知'}，覆盖像素 {total}", f"- 出图：`{annotated}`", "",
              f"**结论：{'PASS' if all_ok else 'FAIL'}**"]
    open(os.path.join(d, "report.md"), "w", encoding="utf-8").write("\n".join(lines) + "\n")
    print("\n".join(lines))
    raise SystemExit(0 if all_ok else 1)


if __name__ == "__main__":
    main()
