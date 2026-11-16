# -*- coding: utf-8 -*-
"""canopy_densify.py —— 树冠补点（程序化重采样，颜色继承真实点）

输入 points.bin；输出 canopy_extra.bin（16B 同格式，仅新增点）
判据：树冠区域点密度 ≥ 场景平均 60%；颜色分布与真实树冠点一致（p50 亮度差 ≤10%）
"""
import json
import os

import numpy as np

RT = r"E:\Integration\scenes\act3-splat"
REC = np.dtype([("xyz", "<f4", 3), ("rgb", "u1", 3), ("s", "u1")])
LUM = np.array([0.2126, 0.7152, 0.0722])
GROUND_Y = -0.25


def main():
    a = np.fromfile(os.path.join(RT, "points.bin"), dtype=REC)
    P = a["xyz"].astype(np.float64)
    C = a["rgb"].astype(np.float64) / 255.0
    h = P[:, 1] - GROUND_Y
    # 树冠候选：离地 > 2.2 m 且 颜色不偏蓝/不偏品红（宽松：G 不低于 R 的 80%）
    leaf = (h > 2.2) & (C[:, 1] > 0.80 * C[:, 0]) & (C[:, 1] > 0.80 * C[:, 2])
    n0 = int(leaf.sum())
    Pl, Cl = P[leaf], C[leaf]
    print(f"leaf candidate pts: {n0:,}")
    if n0 < 50:
        raise SystemExit("leaf points too few")
    lum0 = Cl @ LUM
    # 目标：树冠体积 × 场景平均密度；封顶 40k
    bb = Pl.max(0) - Pl.min(0)
    bb_all = P.max(0) - P.min(0)
    dens_all = len(P) / float(np.prod(bb_all))
    vol_c = float(np.prod(np.maximum(bb, 0.5)))
    target = int(min(40000, max(3500, dens_all * 1.0 * vol_c)))
    target = max(target, 3500)
    print(f"canopy bbox {np.round(bb,2).tolist()} vol {vol_c:.0f} m3  scene dens {dens_all:.1f} pts/m3 "
          f"→ target {target:,} (have {n0:,})")
    # 重采样：对每个真实叶子点，按其到最近邻的尺度做各向异性抖动（切向厚、法向薄）
    # 用简单近似：抖动半径 = 0.35 m 水平 / 0.15 m 垂直（树冠是松散的叶团）
    need = target - n0
    rng = np.random.default_rng(7)
    idx = rng.integers(0, n0, need)
    base = Pl[idx]
    jit = np.stack([rng.normal(0, 0.35, need), rng.normal(0, 0.15, need), rng.normal(0, 0.35, need)], 1)
    newP = base + jit
    # 颜色继承 + 微小抖动（不新增颜色：只在真实点颜色附近 ±3/255）
    col = Cl[idx] * 255.0
    col = np.clip(col + rng.normal(0, 3.0, col.shape), 0, 255).astype(np.uint8)
    # 尺寸：与真实叶子点同量级（取真实点 size 的中位数）
    size_ref = int(np.median(a["s"][leaf]))
    rec = np.empty(need, dtype=REC)
    rec["xyz"] = newP.astype(np.float32)
    rec["rgb"] = col
    rec["s"] = np.full(need, size_ref, dtype=np.uint8)
    out = os.path.join(RT, "points-canopy-extra.bin")
    open(out, "wb").write(rec.tobytes())
    print(f"wrote {out}: {need:,} pts, {os.path.getsize(out)/1e6:.2f} MB")
    # 判据：颜色分布一致性（新增点 vs 真实叶子点）
    lum_new = (col.astype(np.float64) / 255.0) @ LUM
    for q in (50, 84):
        print(f"  p{q}: real {np.percentile(lum0,q):.3f}  new {np.percentile(lum_new,q):.3f}  "
              f"diff {abs(np.percentile(lum0,q)-np.percentile(lum_new,q))/max(np.percentile(lum0,q),1e-3)*100:.1f}%")
    # 密度比
    dens_c = (n0 + need) / vol_c
    print(f"canopy density {dens_c:.1f} pts/m3 = {dens_c/dens_all*100:.1f}% of scene avg (target ≥60%)")
    json.dump({"leaf0": n0, "added": int(need), "canopy_bbox": bb.round(2).tolist(), "vol_m3": round(vol_c),
               "scene_dens": round(float(dens_all), 1), "canopy_dens": round(float(dens_c), 1),
               "dens_ratio": round(float(dens_c / dens_all), 3)},
              open(os.path.join(RT, "tools", "canopy-densify.json"), "w"), indent=2)


if __name__ == "__main__":
    main()
