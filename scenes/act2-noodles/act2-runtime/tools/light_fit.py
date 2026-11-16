# -*- coding: utf-8 -*-
"""light_fit.py —— 从 scene.bin 里把"光"找出来（发光体聚类 + 半球环境统计）

输出 docs/light-fit.json：
  * lamps: 发光体簇（世界坐标 / 颜色 / 亮度 / 尺寸），用于 3–6 盏手动拟合光源
  * ambient: 半球环境光统计（上/水平/下 三带 + SH9），用于半球环境光
  * ground: 地面亮度采样（用于定标"地面反照率 × 光"）
"""
import json
import os
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
RT = HERE.parent
D = str(RT / "data")
OUT = str(RT / "reports" / "light-fit.json")
(RT / "reports").mkdir(parents=True, exist_ok=True)
REC = np.dtype([("xyz", "<f4", 3), ("rgb", "u1", 3), ("s", "u1")])

a = np.fromfile(os.path.join(D, "scene.bin"), dtype=REC)
P = a["xyz"].astype(np.float64)
C = a["rgb"].astype(np.float64) / 255.0
UP = np.array([0.006258409919355812, -0.9921369857137043, -0.12500013553675077])
UP /= np.linalg.norm(UP)
print("points", len(P))

lum = C @ np.array([0.2126, 0.7152, 0.0722])
# ---------------------------------------------------------------- 1) 发光体聚类
bright_thr = np.percentile(lum, 99.3)
mask = lum > bright_thr
print(f"bright points: {mask.sum()}  (thr={bright_thr:.3f})")
Pb, Cb, Lb = P[mask], C[mask], lum[mask]

# 0.5 m 体素聚类（贪心：按亮度降序，簇半径 0.6 m）
order = np.argsort(-Lb)
centers = []      # (pos, color_sum, weight, n)
for idx in order:
    p = Pb[idx]
    placed = False
    for c in centers:
        if np.linalg.norm(p - c["pos"]) < 0.75:
            w = Lb[idx]
            c["pos"] = (c["pos"] * c["w"] + p * w) / (c["w"] + w)
            c["col"] = (c["col"] * c["w"] + Cb[idx] * w) / (c["w"] + w)
            c["w"] += w
            c["n"] += 1
            placed = True
            break
    if not placed:
        centers.append({"pos": p.copy(), "col": Cb[idx].copy(), "w": Lb[idx], "n": 1})

centers.sort(key=lambda c: -c["w"])
print(f"clusters: {len(centers)}")
lamps = []
for c in centers[:14]:
    pos = c["pos"]
    h = float(pos @ UP)
    rgb = c["col"]
    rb = float(rgb[0] / max(rgb[2], 1e-3))
    # 色温粗估：R/B 比 → K（Tanner Helland 近似只在 R>B 时可靠，这里只给区间）
    lamps.append({
        "pos": [round(float(v), 3) for v in pos],
        "height_along_up": round(h, 3),
        "rgb": [round(float(v), 3) for v in rgb],
        "lum": round(float(rgb @ np.array([0.2126, 0.7152, 0.0722])), 3),
        "r_over_b": round(rb, 3),
        "weight": round(float(c["w"]), 1),
        "points": int(c["n"]),
    })
    print(f"  lamp h={h:+.2f} rgb={np.round(rgb,2)} R/B={rb:.2f} w={c['w']:8.1f} n={c['n']:5d} pos={np.round(pos,2)}")

# ---------------------------------------------------------------- 2) 半球环境
EYE = np.array([2.7435119061990223, 0.17552295376117266, -0.7005540315927244])
q = P - EYE
dist = np.linalg.norm(q, axis=1)
m = (dist > 0.8) & (dist < 12.0)          # 只取玩家周围 12 m 的环境
qq = q[m] / dist[m][:, None]
cc = C[m]
elev = qq @ UP                             # +1 = 正上方
bands = {"up(>0.45)": elev > 0.45, "horizon(-0.2..0.45)": (elev > -0.2) & (elev <= 0.45),
         "down(<-0.2)": elev <= -0.2}
amb = {}
for k, b in bands.items():
    amb[k] = {"mean_rgb": [round(float(v), 4) for v in cc[b].mean(0)],
              "lum": round(float((cc[b] @ np.array([0.2126, 0.7152, 0.0722])).mean()), 4),
              "n": int(b.sum())}
    print(f"  ambient {k:22s} rgb={np.round(cc[b].mean(0),3)} lum={amb[k]['lum']:.3f} n={b.sum()}")

# SH9 (L2) 拟合：颜色 = Σ c_i * Y_i(方向)
SH = {}
dirs = qq
Y = np.stack([
    np.ones(len(dirs)) * 0.282095,
    0.488603 * dirs[:, 0], 0.488603 * dirs[:, 1], 0.488603 * dirs[:, 2],
    1.092548 * dirs[:, 0] * dirs[:, 1], 1.092548 * dirs[:, 1] * dirs[:, 2],
    0.315392 * (3 * dirs[:, 2] ** 2 - 1), 1.092548 * dirs[:, 0] * dirs[:, 2],
    0.546274 * (dirs[:, 0] ** 2 - dirs[:, 1] ** 2),
], axis=1)
for ch, name in enumerate("rgb"):
    coef, *_ = np.linalg.lstsq(Y, cc[:, ch], rcond=None)
    SH[name] = [round(float(v), 4) for v in coef]

# ---------------------------------------------------------------- 3) 地面亮度
hg = P @ UP
S = np.fromfile(os.path.join(D, "scene.bin"), dtype=REC)
ground_mask = np.abs(hg - (-1.12)) < 0.06
print(f"ground points near h=-1.12: {ground_mask.sum()}")
amb["ground"] = {"mean_rgb": [round(float(v), 4) for v in C[ground_mask].mean(0)],
                 "lum": round(float(lum[ground_mask].mean()), 4),
                 "n": int(ground_mask.sum())}
print("  ground rgb", np.round(C[ground_mask].mean(0), 3), "lum", round(float(lum[ground_mask].mean()), 3))

# 地面沿 x/z 的亮度梯度（是否存在光池/倒影）
gp = P[ground_mask]; gl = lum[ground_mask]
bins = np.histogram2d(gp[:, 0], gp[:, 2], bins=[20, 20], range=[[0, 9], [-3, 6]],
                      weights=gl)[0]
cnt = np.histogram2d(gp[:, 0], gp[:, 2], bins=[20, 20], range=[[0, 9], [-3, 6]])[0]
mean = np.where(cnt > 20, bins / np.maximum(cnt, 1), np.nan)
print("地面亮度网格（x 0..9, z -3..6, 行=x, 列=z）:")
for i in range(mean.shape[0]):
    print("  " + " ".join(f"{v:4.2f}" if np.isfinite(v) else " .  " for v in mean[i]))

out = {"lamps": lamps, "ambient": amb, "sh9": SH,
       "ground_lum_grid": {"x_range": [0, 9], "z_range": [-3, 6],
                           "grid": [[round(float(v), 3) if np.isfinite(v) else None
                                     for v in row] for row in mean]},
       "eye": EYE.tolist(), "up": UP.tolist(),
       "bright_thr": round(float(bright_thr), 4)}
json.dump(out, open(OUT, "w", encoding="utf-8"), ensure_ascii=False, indent=2)
print("wrote", OUT)
