# -*- coding: utf-8 -*-
"""act3_light_probe.py —— 第三幕（白天梧桐道）光照现状实测

反解：整体亮度/色温、地面亮度与"长影"方向、树冠（绿）点数量与密度、天空半球近似。
输出 JSON + 一张地面亮度图（供人眼核对长影方向）。
用完即可删/留作交接工具。
"""
import json
import os

import numpy as np
from PIL import Image

RT = r"E:\Integration\scenes\act3-splat"
REC = np.dtype([("xyz", "<f4", 3), ("rgb", "u1", 3), ("s", "u1")])
LUM = np.array([0.2126, 0.7152, 0.0722])


def main():
    meta = json.load(open(os.path.join(RT, "meta.json"), encoding="utf-8"))
    a = np.fromfile(os.path.join(RT, "points.bin"), dtype=REC)
    P = a["xyz"].astype(np.float64)
    C = a["rgb"].astype(np.float64) / 255.0
    L = C @ LUM
    print(f"points {len(P):,}  bbox min {np.round(P.min(0),2)} max {np.round(P.max(0),2)}")

    out = {"count": int(len(P)), "bbox": [P.min(0).round(3).tolist(), P.max(0).round(3).tolist()]}

    # 1) 整体色调
    rb = C[:, 0] / np.maximum(C[:, 2], 1e-3)
    out["overall"] = {
        "lum_median": round(float(np.median(L)), 4),
        "lum_p10_p90": [round(float(np.percentile(L, 10)), 4), round(float(np.percentile(L, 90)), 4)],
        "mean_rgb": np.round(C.mean(0), 4).tolist(),
        "median_rb": round(float(np.median(rb)), 3),
        "warm_frac": round(float((rb > 1.05).mean()), 3),
        "cool_frac": round(float((rb < 0.95).mean()), 3),
    }
    print("overall", json.dumps(out["overall"], ensure_ascii=False))

    # 2) 地面：取 y 低分位的那层（Y-up，ground ≈ y_min）
    ymin = np.percentile(P[:, 1], 0.5)
    gy = ymin + 0.12
    ground = P[:, 1] < gy
    print(f"ground thr y<{gy:.3f}  n={int(ground.sum()):,}")
    Pg, Cg, Lg = P[ground], C[ground], L[ground]
    out["ground"] = {
        "y_thr": round(float(gy), 3), "n": int(ground.sum()),
        "lum_median": round(float(np.median(Lg)), 4),
        "lum_p05_p95": [round(float(np.percentile(Lg, 5)), 4), round(float(np.percentile(Lg, 95)), 4)],
        "rb_median": round(float(np.median(Cg[:, 0] / np.maximum(Cg[:, 2], 1e-3))), 3),
        "shadow_frac(lum<0.35)": round(float((Lg < 0.35).mean()), 3),
    }
    print("ground", json.dumps(out["ground"], ensure_ascii=False))

    # 3) 地面亮度图 + 梯度主方向（长影方向）
    cell = 0.25
    x0, x1 = Pg[:, 0].min(), Pg[:, 0].max()
    z0, z1 = Pg[:, 2].min(), Pg[:, 2].max()
    nx = max(1, int((x1 - x0) / cell) + 1)
    nz = max(1, int((z1 - z0) / cell) + 1)
    sumL = np.zeros((nz, nx)); cnt = np.zeros((nz, nx))
    ix = np.clip(((Pg[:, 0] - x0) / cell).astype(int), 0, nx - 1)
    iz = np.clip(((Pg[:, 2] - z0) / cell).astype(int), 0, nz - 1)
    np.add.at(sumL, (iz, ix), Lg); np.add.at(cnt, (iz, ix), 1)
    img = np.where(cnt > 0, sumL / np.maximum(cnt, 1), np.nan)
    # 梯度方向直方图（只取格点足够的区域）
    gy_, gx_ = np.gradient(np.nan_to_num(img, nan=np.nanmedian(img)))
    mag = np.hypot(gx_, gy_)
    ok = (cnt > 3) & (mag > np.percentile(mag, 70))
    ang = (np.degrees(np.arctan2(gy_, gx_)) + 360) % 180      # 0..180 无向角
    hist, edges = np.histogram(ang[ok], bins=18, range=(0, 180), weights=mag[ok])
    peak = int(np.argmax(hist))
    shadow_dir_deg = float((edges[peak] + edges[peak + 1]) / 2)
    out["ground_gradient"] = {
        "cells": int((cnt > 0).sum()), "cell_m": cell,
        "peak_gradient_angle_deg": round(shadow_dir_deg, 1),
        "sun_azimuth_est_deg": round((shadow_dir_deg + 90) % 360, 1),
        "hist": np.round(hist / max(hist.sum(), 1e-9), 3).tolist(),
    }
    print("gradient", json.dumps(out["ground_gradient"], ensure_ascii=False))
    if cnt.size:
        im = np.clip(np.nan_to_num(img, nan=0.0), 0, 1)
        Image.fromarray((im * 255).astype(np.uint8)).resize((min(900, nx * 4), min(900, nz * 4)),
                                                             Image.NEAREST).save(
            os.path.join(RT, "tools", "act3_ground_lum.png"))

    # 4) 树冠（绿点）：G 明显高于 R/B 且离地 > 1.5 m
    h = P[:, 1] - ymin
    green = (C[:, 1] > C[:, 0] * 1.02) & (C[:, 1] > C[:, 2] * 1.02) & (h > 1.5)
    print(f"canopy-ish green pts: {int(green.sum()):,} ({(green.sum()/len(P))*100:.2f}%)")
    Pc = P[green]
    if len(Pc) > 10:
        bb = Pc.max(0) - Pc.min(0)
        vol = float(bb.prod())
        dens_canopy = len(Pc) / max(vol, 1e-6)
    else:
        bb = np.zeros(3); dens_canopy = 0.0
    bb_all = P.max(0) - P.min(0)
    dens_all = len(P) / max(float(bb_all.prod()), 1e-6)
    out["canopy"] = {
        "green_points": int(green.sum()),
        "frac_of_all": round(float(green.sum() / len(P)), 4),
        "bbox": bb.round(2).tolist(),
        "density_pts_per_m3": round(float(dens_canopy), 1),
        "scene_avg_density_pts_per_m3": round(float(dens_all), 1),
        "ratio_vs_scene_avg": round(float(dens_canopy / max(dens_all, 1e-9)), 3),
    }
    print("canopy", json.dumps(out["canopy"], ensure_ascii=False))

    # 5) 半球带（相对场景中心、离地 1.6 m 的"眼位"）
    eye = np.array([meta["start_cam"]["pos"][0], ymin + 1.6, meta["start_cam"]["pos"][2]])
    d = P - eye
    r = np.linalg.norm(d, axis=1)
    ok2 = (r > 1.0) & (r < 12.0)
    up = d[ok2, 1] / r[ok2]
    bands = {"up(>0.45)": up > 0.45, "horizon(|.|<0.25)": np.abs(up) < 0.25, "down(<-0.45)": up < -0.45}
    out["bands"] = {}
    for k, m in bands.items():
        if m.sum() < 50:
            continue
        cc = C[ok2][m]
        out["bands"][k] = {"n": int(m.sum()), "rgb": np.round(cc.mean(0), 4).tolist(),
                           "lum": round(float((cc @ LUM).mean()), 4)}
    print("bands", json.dumps(out["bands"], ensure_ascii=False))

    json.dump(out, open(os.path.join(RT, "tools", "act3_light_probe.json"), "w", encoding="utf-8"),
              ensure_ascii=False, indent=2)
    print("wrote tools/act3_light_probe.json")


if __name__ == "__main__":
    main()
