# -*- coding: utf-8 -*-
"""compare_bins.py —— 两份同采样的 bin 并排画点云 + 统计（P1b A/B 用，不走浏览器）

用法：python tools/compare_bins.py --a data/NPC_sit.bin --b E:/.../NPC_sit_localB.bin --out shots/light/ab-bin.png
"""
import argparse
import os

import numpy as np
from PIL import Image, ImageDraw

REC = np.dtype([("xyz", "<f4", 3), ("rgb", "u1", 3), ("s", "u1")])
LUM = np.array([0.2126, 0.7152, 0.0722])


def load(p):
    a = np.fromfile(p, dtype=REC)
    return a["xyz"].astype(np.float64), a["rgb"].astype(np.float64) / 255.0


def project(P, mode):
    if mode == "front":
        return P[:, 0], P[:, 2]
    a = np.radians(-34)
    return P[:, 0] * np.cos(a) - P[:, 1] * np.sin(a), P[:, 2]


def draw(img, dr, P, C, x0, y0, scale, mode, w):
    u, v = project(P, mode)
    u = u - u.mean()
    px = (x0 + w / 2 + u * scale).astype(np.int32)
    py = (y0 - v * scale).astype(np.int32)
    for k in np.argsort(-v):
        r, g, b = (C[k] * 255).astype(int)
        dr.rectangle([px[k] - 1, py[k], px[k], py[k] + 1], fill=(r, g, b))


def stats(C, tag):
    l = C @ LUM
    p = {
        "mean_rgb": (C.mean(0) * 255).round(1).tolist(),
        "p50": round(float(np.percentile(l, 50)), 3),
        "p90": round(float(np.percentile(l, 90)), 3),
        "clip956": round(float((l > 0.95).mean()), 4),
    }
    print(f"{tag:10s} mean {np.round(C.mean(0)*255,0).astype(int).tolist()}  "
          f"p50 {p['p50']}  p90 {p['p90']}  clip>0.95 {p['clip956']*100:.1f}%")
    return p


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--a", required=True)
    ap.add_argument("--b", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--label-a", default="A")
    ap.add_argument("--label-b", default="B")
    a_ = ap.parse_args()
    Pa, Ca = load(a_.a)
    Pb, Cb = load(a_.b)
    sa = stats(Ca, a_.label_a)
    sb = stats(Cb, a_.label_b)
    W, H = 1240, 560
    img = Image.new("RGB", (W, H), (14, 14, 16))
    dr = ImageDraw.Draw(img)
    scale = 330.0 / 1.45
    for i, (P, C, lab) in enumerate(((Pa, Ca, a_.label_a), (Pb, Cb, a_.label_b))):
        x0 = 40 + i * 600
        draw(img, dr, P, C, x0, 520, scale, "front", 240)
        draw(img, dr, P, C, x0 + 260, 520, scale, "34", 240)
        dr.text((x0 + 4, 532), f"{lab}  standard-front / 3-4", fill=(200, 200, 200))
    os.makedirs(os.path.dirname(a_.out), exist_ok=True)
    img.save(a_.out)
    print("wrote", a_.out)


if __name__ == "__main__":
    main()
