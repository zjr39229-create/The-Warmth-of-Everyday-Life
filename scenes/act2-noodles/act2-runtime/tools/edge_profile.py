# -*- coding: utf-8 -*-
"""edge_profile.py —— 直接量"过曝灯箱"边缘的过渡宽度（10%→90%）

自动定位：在整幅图里找"亮度>0.7 的大块"，取其左边界；对边界附近多行取中位剖面。
用法：python tools/edge_profile.py a.png b.png [--json out.json]
"""
import json
import sys

import numpy as np
from PIL import Image

LUM = np.array([0.2126, 0.7152, 0.0722])


def load(p):
    return np.asarray(Image.open(p).convert("RGB")).astype(np.float64) / 255.0


def panel_box(L, thr=0.7, min_area=4000):
    m = L > thr
    ys, xs = np.where(m)
    if len(xs) < min_area:
        m = L > np.percentile(L, 99.0)
        ys, xs = np.where(m)
    x0, x1 = np.percentile(xs, [1, 99]).astype(int)
    y0, y1 = np.percentile(ys, [1, 99]).astype(int)
    return int(x0), int(y0), int(x1), int(y1)


def width10_90(profile):
    lo, hi = float(np.min(profile)), float(np.max(profile))
    if hi - lo < 0.08:
        return None, lo, hi
    t10, t90 = lo + 0.1 * (hi - lo), lo + 0.9 * (hi - lo)
    i10 = int(np.argmax(profile >= t10))
    i90 = int(np.argmax(profile >= t90))
    return abs(i90 - i10), lo, hi


def measure(path):
    rgb = load(path)
    L = rgb @ LUM
    x0, y0, x1, y1 = panel_box(L)
    # 左边界：对 y 在 [y0+8, y1-8] 的每一行，取 x0-14 .. x0+14 的剖面
    widths, profs = [], []
    for y in range(y0 + 8, y1 - 8, max(1, (y1 - y0) // 40)):
        seg = L[y, max(0, x0 - 14):x0 + 15]
        w, lo, hi = width10_90(seg)
        if w is not None:
            widths.append(w)
            profs.append(seg)
    # 上边界（水平方向过渡）
    widths_t = []
    for x in range(x0 + 8, x1 - 8, max(1, (x1 - x0) // 40)):
        seg = L[max(0, y0 - 14):y0 + 15, x]
        w, lo, hi = width10_90(seg)
        if w is not None:
            widths_t.append(w)
    reg = rgb[y0:y1, x0:x1].mean(axis=(0,1))
    return {
        "file": path.split("\\")[-1].split("/")[-1],
        "box": [x0, y0, x1, y1],
        "edge_left_med_px": float(np.median(widths)) if widths else None,
        "edge_left_p25_p75": [float(np.percentile(widths, 25)), float(np.percentile(widths, 75))] if widths else None,
        "edge_left_n": len(widths),
        "edge_top_med_px": float(np.median(widths_t)) if widths_t else None,
        "edge_top_n": len(widths_t),
        "panel_mean_rgb": np.round(reg, 3).tolist(),
        "panel_R_over_B": round(float(reg[0] / max(float(reg[2]), 1e-6)), 3),
    }


res = []
for p in sys.argv[1:]:
    if p.startswith("--"):
        break
    r = measure(p)
    res.append(r)
    print(json.dumps(r, ensure_ascii=False))
if "--json" in sys.argv:
    json.dump(res, open(sys.argv[sys.argv.index("--json") + 1], "w", encoding="utf-8"),
              ensure_ascii=False, indent=2)
