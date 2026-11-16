# -*- coding: utf-8 -*-
"""measure_look.py —— 第二幕 M0 色卡/参考 patch（无浏览器）

从 scene.bin 与现有资产取 6 个参考区域，记录 p16/p50/p84、RGB、R/B、clip%，
并画一张 `reports/lookdev-chart.png`。以后新资产都拿这张图和
`data/look_targets.json` 对齐，不再“各调各的”。

用法（在 act2-runtime/ 下）：
    python tools/measure_look.py
    python tools/measure_look.py --json data/look_targets.json --png reports/lookdev-chart.png
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
RT = HERE.parent
sys.path.insert(0, str(HERE))
import act2_rig  # noqa: E402

REC = np.dtype([("xyz", "<f4", 3), ("rgb", "u1", 3), ("s", "u1")])
LUM = np.array([0.2126, 0.7152, 0.0722])
UP = act2_rig.UP
GROUND_H = act2_rig.GROUND_H


def load_bin(path):
    return np.fromfile(path, dtype=REC)


def stats(C):
    l = C @ LUM
    return {
        "n": int(len(C)),
        "p16": round(float(np.percentile(l, 16)), 4),
        "p50": round(float(np.percentile(l, 50)), 4),
        "p84": round(float(np.percentile(l, 84)), 4),
        "rgb": [round(float(x), 4) for x in C.mean(axis=0)],
        "rb": round(float(np.median(C[:, 0]) / max(np.median(C[:, 2]), 1e-6)), 4),
        "clip95": round(float((l > 0.95).mean()), 5),
    }


def center_of(P):
    return [round(float(x), 4) for x in P.mean(axis=0)]


def scene_regions(scene):
    S = scene["xyz"].astype(np.float64)
    C = scene["rgb"].astype(np.float64) / 255.0
    h = S @ UP
    eye = act2_rig.EYE0
    fwd = act2_rig.F0
    d = np.linalg.norm(S - eye, axis=1)
    front = (S - eye) @ fwd
    ground = np.abs(h - GROUND_H) < 0.06

    def ground_patch(lo, hi, label):
        m = ground & (d > lo) & (d < hi) & (front > 0)
        P, CC = S[m], C[m]
        return {
            "id": label, "label": label, "kind": "scene",
            "center": center_of(P), "radius_m": round((hi - lo) / 2, 3),
            **stats(CC),
        }

    regions = [
        ground_patch(0.8, 1.5, "ground_near"),
        ground_patch(1.5, 2.5, "ground_mid"),
    ]

    # 暖灯：灶口 2.5 m 内、亮度 >0.5、R/B>1.05 的点
    steam = np.array(act2_rig.REFS.get("steam", [6.081, -0.157, 2.505]), float)
    ds = np.linalg.norm(S - steam, axis=1)
    l = C @ LUM
    rb = C[:, 0] / np.maximum(C[:, 2], 1e-6)
    m = (ds < 2.5) & (l > 0.50) & (rb > 1.05)
    if m.sum() > 100:
        regions.append({
            "id": "warm_lamp", "label": "warm_lamp", "kind": "scene",
            "center": center_of(S[m]), "radius_m": 2.5,
            **stats(C[m]),
        })

    # 暗部墙/街侧：2–5 m、地面以上、排除发光体，取低亮度 20%
    m = ((d > 2.0) & (d < 5.0) & (h > GROUND_H + 0.30) & (h < GROUND_H + 2.2) & (l < 0.85))
    if m.sum() > 100:
        q = np.percentile(l[m], 20)
        m2 = m & (l <= q)
        regions.append({
            "id": "dark_wall", "label": "dark_wall", "kind": "scene",
            "center": center_of(S[m2]), "radius_m": 1.5,
            **stats(C[m2]),
        })
    return regions


def asset_patch(path, label, top_frac=0.25, at=None, yaw=0.0, space="world"):
    a = load_bin(path)
    P = a["xyz"].astype(np.float64)
    C = a["rgb"].astype(np.float64) / 255.0
    # 局部坐标资产在 JSON 里也应给世界中心，别把 local bbox 当世界坐标。
    W = act2_rig.to_world(P, at, yaw) if space == "local" else P
    h = W @ UP
    q = np.percentile(h, 100 * (1 - top_frac))
    m = h >= q
    return {
        "id": label, "label": label, "kind": "asset",
        "center": center_of(W[m]), "radius_m": None,
        "space": space, "at": at, "yaw": yaw,
        **stats(C[m]),
    }


def make_chart(regions, out_png):
    w, h = 240, 150
    cols = 3
    rows = (len(regions) + cols - 1) // cols
    img = Image.new("RGB", (cols * w, rows * h), (12, 12, 14))
    d = ImageDraw.Draw(img)

    def font(sz):
        for p in ("C:/Windows/Fonts/msyh.ttc", "C:/Windows/Fonts/simhei.ttf"):
            try:
                return ImageFont.truetype(p, sz)
            except Exception:
                pass
        return ImageFont.load_default()

    f = font(14)
    fs = font(11)
    for i, r in enumerate(regions):
        x = (i % cols) * w
        y = (i // cols) * h
        rgb = tuple(int(round(max(0, min(1, c)) * 255)) for c in r["rgb"])
        d.rectangle([x + 8, y + 8, x + w - 8, y + 92], fill=rgb, outline=(60, 60, 64))
        d.text((x + 10, y + 98), f"{r['id']}", fill=(235, 235, 235), font=f)
        d.text((x + 10, y + 116),
               f"p50 {r['p50']:.3f}  R/B {r['rb']:.2f}  clip {r['clip95']*100:.1f}%",
               fill=(180, 180, 185), font=fs)
        d.text((x + 10, y + 132), f"n {r['n']:,}", fill=(120, 120, 125), font=fs)
    out_png.parent.mkdir(parents=True, exist_ok=True)
    img.save(out_png)
    return out_png


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--json", default="data/look_targets.json")
    ap.add_argument("--png", default="reports/lookdev-chart.png")
    a = ap.parse_args()

    scene = load_bin(RT / "data" / "scene.bin")
    regions = scene_regions(scene)
    # 只把“当前可接受”的资产放进色卡；B01 现在 p50≈0.057，
    # 是 baseline FAIL（见 reports/lint-B01.json），修好后再加回来。
    regions += [
        asset_patch(RT / "data" / "T01_table_lit_white.bin", "table_top", 0.20),
        asset_patch(RT / "data" / "NPC_sit.bin", "npc_torso", 0.60,
                    at=[3.712, 0.858, 2.326], yaw=150.0, space="local"),
    ]

    out = {
        "kind": "act2-look-targets",
        "rig": {"version": act2_rig.RIG_VERSION, "hash": act2_rig.RIG_HASH},
        "space": "display-referred-sRGB",
        "regions": regions,
        "notes": [
            "scene regions are the reference; asset regions are calibration probes.",
            "do not hard-code these values in shaders; use them in asset_lint/lookdev.",
        ],
    }
    jp = RT / a.json
    jp.parent.mkdir(parents=True, exist_ok=True)
    jp.write_text(json.dumps(out, ensure_ascii=False, indent=2), encoding="utf-8")
    png = make_chart(regions, RT / a.png)
    print(f"wrote {jp}")
    print(f"wrote {png}")
    for r in regions:
        print(f"  {r['id']:12s} n={r['n']:>8,}  p50={r['p50']:.3f}  "
              f"R/B={r['rb']:.2f}  clip95={r['clip95']*100:.2f}%  center={r['center']}")


if __name__ == "__main__":
    main()
