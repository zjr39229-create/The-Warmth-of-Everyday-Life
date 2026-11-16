# -*- coding: utf-8 -*-
"""light_fit2.py —— 给每个发光体量"光晕色"（灯色）与"地面光池"（定标强度）

灯中心像素在采样里是 255,255,255（过曝），所以灯色要从**周围光晕**取：
取灯心 0.5–1.8 m 球壳、亮度 0.30–0.92 的点，按距离加权求平均色 → 该灯的光色。
地面光池：取灯正下方 1.2 m 内、h≈地面 的点，求平均亮度 → 该灯对地面的照度估计。
"""
import json
import os
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
RT = HERE.parent
D = str(RT / "data")
FIT = RT / "reports" / "light-fit.json"
OUT = RT / "reports" / "light-fit2.json"
REC = np.dtype([("xyz", "<f4", 3), ("rgb", "u1", 3), ("s", "u1")])
a = np.fromfile(os.path.join(D, "scene.bin"), dtype=REC)
P = a["xyz"].astype(np.float64)
C = a["rgb"].astype(np.float64) / 255.0
UP = np.array([0.006258409919355812, -0.9921369857137043, -0.12500013553675077])
UP /= np.linalg.norm(UP)
lum = C @ np.array([0.2126, 0.7152, 0.0722])
H = P @ UP

fit = json.load(open(FIT, encoding="utf-8"))
out = []
for i, lamp in enumerate(fit["lamps"][:8]):
    p = np.array(lamp["pos"])
    d = np.linalg.norm(P - p, axis=1)
    halo = (d > 0.5) & (d < 1.8) & (lum > 0.30) & (lum < 0.92)
    pool = (np.abs(P[:, 0] - p[0]) < 1.2) & (np.abs(P[:, 2] - p[2]) < 1.2) & \
           (np.abs(H - (-1.12)) < 0.06)
    hc = C[halo].mean(0) if halo.sum() > 30 else np.array([np.nan] * 3)
    hl = float(lum[halo].mean()) if halo.sum() > 30 else float("nan")
    pl = float(lum[pool].mean()) if pool.sum() > 30 else float("nan")
    pc = C[pool].mean(0) if pool.sum() > 30 else np.array([np.nan] * 3)
    rec = {
        "idx": i, "pos": lamp["pos"], "h": lamp["height_along_up"],
        "halo_rgb": [round(float(v), 3) for v in hc],
        "halo_lum": round(hl, 3),
        "halo_r_over_b": round(float(hc[0] / max(hc[2], 1e-3)), 3),
        "pool_lum": round(pl, 3),
        "pool_rgb": [round(float(v), 3) for v in pc],
        "halo_n": int(halo.sum()), "pool_n": int(pool.sum()),
    }
    out.append(rec)
    print(f"L{i}: pos={lamp['pos']} h={lamp['height_along_up']:+.2f} "
          f"halo={np.round(hc,2)} R/B={rec['halo_r_over_b']:.2f} lum={hl:.2f} "
          f"| pool lum={pl:.2f} rgb={np.round(pc,2)} (n={rec['halo_n']}/{rec['pool_n']})")

json.dump(out, open(OUT, "w", encoding="utf-8"), ensure_ascii=False, indent=2)
print("wrote", OUT)
