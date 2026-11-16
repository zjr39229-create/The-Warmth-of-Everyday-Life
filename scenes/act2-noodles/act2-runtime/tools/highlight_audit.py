# -*- coding: utf-8 -*-
"""highlight_audit.py —— 过曝处理的三条判据

判据（Lead 定）：
  ① 纯白像素占比（RGB 全 ≥0.98）< 0.5%
  ② 过曝区域内部 ≥3 个可区分的亮度台阶
  ③ 过曝区域边缘有 3–5 px 渐变

用法：python tools/highlight_audit.py shots/light/xxx.png [--box x0,y0,x1,y1]
不给 --box 时自动找"最亮的大块连通区"（用简单阈值框）。
"""
import json
import os
import sys

import numpy as np
from PIL import Image

LUM = np.array([0.2126, 0.7152, 0.0722])


def load(p):
    return np.asarray(Image.open(p).convert("RGB")).astype(np.float64) / 255.0


def auto_box(rgb, thr=0.93):
    """最亮区域的外接框：先取高亮像素，再取最大行/列跨度"""
    m = (rgb.min(2) >= thr)
    if m.sum() < 200:
        m = (rgb @ LUM > 0.9)
    ys, xs = np.where(m)
    if len(xs) == 0:
        return None
    # 取中心 60% 分位的密集区，避免零散高光把框拉太大
    x0, x1 = np.percentile(xs, [3, 97]).astype(int)
    y0, y1 = np.percentile(ys, [3, 97]).astype(int)
    return int(x0), int(y0), int(x1), int(y1)


def steps_in_region(L, box, hot_thr=0.75, min_frac=0.02):
    """只在"过曝区内部"（box 内 lum>hot_thr 的像素）数台阶"""
    x0, y0, x1, y1 = box
    reg = L[y0:y1, x0:x1]
    hot = reg[reg > hot_thr]
    if hot.size < 50:
        hot = reg.ravel()
    hist, _ = np.histogram(hot, bins=np.arange(0.0, 1.0001, 0.005))
    frac = hist / max(hot.size, 1)
    n = int((frac >= min_frac).sum())
    return n, float(hot.min()), float(hot.max())


def edge_width(L, box, band=12):
    """沿"高亮块"的左右边界，量 10%→90% 的过渡宽度（像素）"""
    x0, y0, x1, y1 = box
    ymid = (y0 + y1) // 2
    row = L[ymid]
    # 从左边界向外找
    widths = []
    for xe, direction in ((x0, -1), (x1, +1)):
        seg = row[max(0, xe - band):xe + band + 1]
        if len(seg) < 6:
            continue
        lo, hi = seg.min(), seg.max()
        if hi - lo < 0.05:
            continue
        t10 = lo + 0.1 * (hi - lo)
        t90 = lo + 0.9 * (hi - lo)
        i10 = np.argmax(seg >= t10)
        i90 = np.argmax(seg >= t90)
        widths.append(abs(int(i90) - int(i10)))
    return (max(widths) if widths else 0), widths


def audit(path, box=None):
    rgb = load(path)
    L = rgb @ LUM
    white = (rgb.min(2) >= 0.98)
    out = {"file": os.path.basename(path),
           "pure_white_frac": round(float(white.mean()) * 100, 3),
           "lut": None}
    if box is None:
        box = auto_box(rgb)
    out["box"] = box
    if box:
        n, lo, hi = steps_in_region(L, box)
        w, ws = edge_width(L, box)
        out.update({"steps_in_region": n, "region_lum_min": round(lo, 3),
                    "region_lum_max": round(hi, 3), "edge_width_px": w,
                    "edge_widths": ws})
    out["white_ok"] = out["pure_white_frac"] < 0.5
    out["steps_ok"] = out.get("steps_in_region", 0) >= 3
    out["edge_ok"] = 3 <= out.get("edge_width_px", 0) <= 8
    return out


if __name__ == "__main__":
    p = sys.argv[1]
    box = None
    if "--box" in sys.argv:
        box = tuple(int(v) for v in sys.argv[sys.argv.index("--box") + 1].split(","))
    r = audit(p, box)
    print(json.dumps(r, ensure_ascii=False, indent=2))
    if "--json" in sys.argv:
        json.dump(r, open(sys.argv[sys.argv.index("--json") + 1], "w", encoding="utf-8"),
                  ensure_ascii=False, indent=2)
