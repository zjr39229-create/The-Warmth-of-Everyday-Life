# -*- coding: utf-8 -*-
"""surface_quality.py —— 量一个点云道具的「表面质感」到底有多少是真信息。

背景：点云看起来"糊"，很少是点不够，而是**源**里没东西可采。T01 折叠桌有 18 万点，
但源 OBJ 只有 2,334 个顶点、颜色走顶点色插值 → 有效色彩分辨率约 2.5 cm，
任何尺度上的结构标准差都只有 0.009。换 2048² 贴图（0.9 mm/texel）后同一个点距
能到 0.06 —— 差 7 倍。这个工具就是把这件事量出来，用于验收，也用于换任何 hero 道具。

核心指标（在朝上的 hero 面上、按 cell 大小分箱）：
  structure  相邻 cell **均值**之间的标准差
             = 空间连贯的变化（污渍 / 磨损 / 接缝）→ 眼睛读成"质感"
  speckle    cell **内部**的标准差
             = 子 cell 尺度的高频抖动 → 眼睛读成"噪点 / 麻点"
  ratio      speckle / structure
             ≤ 1 才安全；> 1 说明贴图没预过滤，噪点盖住了质感

用法：
    python tools/surface_quality.py --bin data/T01_green_rt.bin
    python tools/surface_quality.py --bin data/T01_table_rt.bin --label 旧桌
"""
import argparse, json, math, sys
import numpy as np

try:
    sys.stdout.reconfigure(encoding="utf-8")
except Exception:
    pass

UP = np.array([0.006258409919355812, -0.9921369857137043, -0.12500013553675077])
UP /= np.linalg.norm(UP)
GND = 1.1194034432406412


def load_bin(path, stride=20):
    raw = np.fromfile(path, dtype=np.uint8)
    if len(raw) % stride:
        raise SystemExit(f"{path}: 大小 {len(raw)} 不是 {stride} 的整数倍")
    rec = raw.reshape(-1, stride)
    xyz = rec[:, 0:12].copy().view(np.float32).reshape(-1, 3).astype(np.float64)
    alb = rec[:, 12:15].astype(np.float64) / 255.0
    return xyz, alb, rec


def plane_basis(P):
    """水平面内的主轴（去掉 UP 分量后做 2D PCA）。"""
    h = P @ UP
    H = P - np.outer(h, UP)
    H = H - H.mean(0)
    w, v = np.linalg.eigh(H.T @ H)
    e1 = v[:, 2] - UP * (v[:, 2] @ UP)
    e1 /= np.linalg.norm(e1)
    e2 = np.cross(UP, e1); e2 /= np.linalg.norm(e2)
    return e1, e2


def structure_speckle(u, v, lum, sizes_mm):
    rows = []
    for s_mm in sizes_mm:
        s = s_mm / 1000.0
        kx = np.floor((u - u.min()) / s).astype(np.int64)
        ky = np.floor((v - v.min()) / s).astype(np.int64)
        key = kx * (ky.max() + 2) + ky
        _, inv, cnt = np.unique(key, return_inverse=True, return_counts=True)
        mean = np.bincount(inv, weights=lum) / cnt
        sq = np.bincount(inv, weights=lum * lum) / cnt
        within = np.sqrt(np.maximum(sq - mean * mean, 0.0))
        multi = cnt >= 3
        rows.append({
            "cell_mm": s_mm,
            "cells": int(len(cnt)),
            "structure": float(mean.std()),
            "speckle": float(within[multi].mean()) if multi.any() else 0.0,
            "ratio": float((within[multi].mean() if multi.any() else 0.0) / max(mean.std(), 1e-9)),
        })
    return rows


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--bin", required=True)
    ap.add_argument("--stride", type=int, default=20, help="20 = 受光版(albedo+法线)，16 = 烘焙色")
    ap.add_argument("--label", default="")
    ap.add_argument("--sizes", default="1.5,2.0,2.5,3.0,4.0,6.0")
    ap.add_argument("--json", default=None)
    a = ap.parse_args()

    P, alb, _ = load_bin(a.bin, a.stride)
    h = P @ UP + GND
    lum = alb @ np.array([0.2126, 0.7152, 0.0722])
    e1, e2 = plane_basis(P)
    u = P @ e1; v = P @ e2

    top_h = float(np.percentile(h, 99.5))
    top = h > top_h - 0.0015                     # 只取桌面那一层，避开桌沿圆角
    p1, p99 = np.percentile(lum[top], [1, 99])
    keep = (lum >= p1) & (lum <= p99) & top       # 去掉 outlier 再算结构

    print(f"=== {a.label or a.bin} ===")
    print(f"points           {len(P):,}")
    print(f"height           {h.min():.4f} .. {h.max():.4f} m")
    print(f"top plane h      {top_h:.4f} m   ({int(top.sum()):,} pts)")
    print(f"footprint u      {u.max()-u.min():.4f} m")
    print(f"footprint v      {v.max()-v.min():.4f} m")
    print(f"albedo luma      p5 {np.percentile(lum[top],5):.4f}  "
          f"p50 {np.percentile(lum[top],50):.4f}  p95 {np.percentile(lum[top],95):.4f}")
    print(f"albedo std       {lum[top].std():.4f}  (p1-p99 clipped: {lum[keep].std():.4f})")
    print()
    sizes = [float(x) for x in a.sizes.split(",") if x.strip()]
    rows = structure_speckle(u[keep], v[keep], lum[keep], sizes)
    print(f"{'cell_mm':>8}{'cells':>9}{'structure':>12}{'speckle':>10}{'ratio':>8}")
    for r in rows:
        print(f"{r['cell_mm']:8.1f}{r['cells']:9d}{r['structure']:12.4f}{r['speckle']:10.4f}{r['ratio']:8.2f}")

    out = {
        "bin": a.bin, "label": a.label, "points": int(len(P)),
        "top_h": top_h,
        "footprint": [float(u.max() - u.min()), float(v.max() - v.min())],
        "lum_p05_p50_p95": [float(x) for x in np.percentile(lum[top], [5, 50, 95])],
        "rows": rows,
    }
    if a.json:
        json.dump(out, open(a.json, "w", encoding="utf-8"), ensure_ascii=False, indent=2)
        print("json →", a.json)


if __name__ == "__main__":
    main()
