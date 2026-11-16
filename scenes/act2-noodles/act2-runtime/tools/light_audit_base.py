# -*- coding: utf-8 -*-
"""light_audit_base.py —— 对基线截图量"现状"（方案里的差距表要靠这些数）

输出：各项指标 + 一张分区/热力图（shots/light/before-audit.png）
判据来源：Lead 的 6 条可量化验收。
"""
import json
import os
from pathlib import Path

import numpy as np
from PIL import Image

HERE = Path(__file__).resolve().parent
RT = HERE.parent
SHOT = str(RT / "shots" / "light")
(RT / "shots" / "light").mkdir(parents=True, exist_ok=True)
OUT = os.path.join(SHOT, "before-audit.json")


def load(name):
    im = Image.open(os.path.join(SHOT, name)).convert("RGB")
    return np.asarray(im).astype(np.float64) / 255.0


def lum(rgb):
    return rgb @ np.array([0.2126, 0.7152, 0.0722])


def rb(rgb):
    return rgb[..., 0] / np.maximum(rgb[..., 2], 1e-3)


def stats(name):
    rgb = load(name)
    L = lum(rgb)
    R = rb(rgb)
    # 亮区（摊位/招牌）：亮度前 8%，排除完全过曝（灯箱）
    hi = np.percentile(L, 92)
    bright = (L > hi) & (L < 0.985)
    # 暗区（街道/阴影）：亮度后 25%
    lo = np.percentile(L, 25)
    dark = (L < lo) & (L > 0.01)
    # 暖区：像素色温偏暖且不太暗
    warm = (R > 1.12) & (L > 0.12)
    cool = (R < 0.95) & (L > 0.02)
    d = {
        "file": name,
        "bright_frac": float(bright.mean()),
        "bright_lum": float(L[bright].mean()) if bright.any() else 0.0,
        "dark_frac": float(dark.mean()),
        "dark_lum": float(L[dark].mean()) if dark.any() else 0.0,
        "bright_vs_dark_ratio": float(L[bright].mean() / max(L[dark].mean(), 1e-4))
        if bright.any() and dark.any() else 0.0,
        "warm_frac": float(warm.mean()),
        "warm_rb": float(R[warm].mean()) if warm.any() else 0.0,
        "cool_frac": float(cool.mean()),
        "cool_rb": float(R[cool].mean()) if cool.any() else 0.0,
        "global_lum": float(L.mean()),
        "global_rb": float(R[L > 0.03].mean()),
    }
    print(f"[{name}] bright {d['bright_lum']:.3f} vs dark {d['dark_lum']:.3f} "
          f"= {d['bright_vs_dark_ratio']:.2f}x | warm R/B {d['warm_rb']:.2f} ({d['warm_frac']*100:.0f}%) "
          f"| cool R/B {d['cool_rb']:.2f} ({d['cool_frac']*100:.1f}%) | global {d['global_lum']:.3f}")
    return d, L, R


def contact_shadow(name, cx, cy, r_in, r_out):
    """碗/桌下方接触阴影：以 (cx,cy) 为心，环内比环外暗多少（屏幕像素坐标）"""
    rgb = load(name)
    L = lum(rgb)
    h, w = L.shape
    yy, xx = np.mgrid[0:h, 0:w]
    d = np.hypot(xx - cx, yy - cy)
    inner = (d > r_in * 0.35) & (d < r_in)          # 物体正下方
    outer = (d > r_out) & (d < r_out * 1.8)         # 周围
    a = L[inner].mean() if inner.any() else 0
    b = L[outer].mean() if outer.any() else 0
    print(f"[{name}] contact: inner {a:.3f} outer {b:.3f} → dark {(1 - a / max(b, 1e-4)) * 100:.1f}%")
    return float(1 - a / max(b, 1e-4))


def vertical_streak(name, x0, x1, y0, y1):
    """地面反射：一块地面区域内，竖直方向的亮度二阶矩 / 水平方向（越大越"竖着拉长"）"""
    rgb = load(name)
    L = lum(rgb)
    patch = L[y0:y1, x0:x1]
    if patch.size == 0:
        return 0.0
    gy, gx = np.gradient(patch)
    vy = float(np.mean(np.abs(gy)))
    vx = float(np.mean(np.abs(gx)))
    print(f"[{name}] streak patch ({x0},{y0})-({x1},{y1}): |dy| {vy:.4f} |dx| {vx:.4f} "
          f"ratio {vy / max(vx, 1e-6):.2f}")
    return vy / max(vx, 1e-6)


res = {}
d1, L1, R1 = stats("before-street.png")
d2, L2, R2 = stats("before-hero.png")
res["street"] = d1
res["hero"] = d2
res["contact_hero"] = contact_shadow("before-hero.png", 570, 300, 190, 330)
res["streak_street"] = vertical_streak("before-street.png", 620, 900, 380, 620)
res["streak_pool"] = vertical_streak("before-street.png", 780, 1000, 200, 340)

# 热力图：亮度 + R/B
hm = np.zeros((720, 1280, 3))
hm[..., 0] = np.clip(L1 * 3, 0, 1)
hm[..., 1] = np.clip((R1 - 0.9) * 2.0, 0, 1)
hm[..., 2] = np.clip((1.15 - R1) * 2.0, 0, 1)
Image.fromarray((hm * 255).astype(np.uint8)).save(os.path.join(SHOT, "before-heat.png"))
json.dump(res, open(OUT, "w", encoding="utf-8"), ensure_ascii=False, indent=2)
print("wrote", OUT)
