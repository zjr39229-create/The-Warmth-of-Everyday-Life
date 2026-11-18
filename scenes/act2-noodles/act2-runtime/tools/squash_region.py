#!/usr/bin/env python
"""把一个盒子里的场景几何**压平**：只改高度，不动水平位置和颜色。

用途（2026-11-18 用户）：拍照重建时把街上一件立着的杂物也建进了 scene.bin，
玩家座位背后那块 0.8 m 高的暗色方块看着像"错位的粒子"。压平之后它变成地面上一层
深色污渍，不再挡影子、也不再"浮着"。

为什么是离线而不是着色器：
  * scene.bin 是烘死的世界坐标点云，运行时没有任何"按区域改几何"的机制；
  * 加一个顶点分支要 135 万点每个多一次盒判，还会动到"保底"的那条烘焙轨；
  * 这件事只做一次，做成资产操作最省、也最可回退（git 里就有原件）。

区域用**地面坐标** (u, v, h) 给，不是世界 xyz —— 和 props.json 里 carve/thin/dense 的
h 是同一个含义：h = p·UP + 1.1194034，h=0 就是地面。

压平只对 h > --min-h 的点生效（默认 0.05），**地板本身不会被碰**。
压完默认再按 --thin 在水平面上做一次网格去重：一件 0.8 m 高的东西塌下来，
局部密度会变成地面的好几倍，会读成一坨实心黑斑而不是颗粒。

用法：
  python tools/squash_region.py --scene data/scene.bin --out data/scene.bin --in-place \
      --box 3.50,5.35,-2.05,-0.80,0.05,0.90 --to 0.003 --thin 0.016
  （先加 --dry-run 看数字，不写文件）
"""
import argparse
import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
RT = os.path.dirname(HERE)

REC = np.dtype([("xyz", "<f4", 3), ("rgb", "u1", 3), ("s", "u1")])
UP = np.array([0.006258409919355812, -0.9921369857137043, -0.12500013553675077])
GC = 1.1194034432406412
E1 = np.array([1.0, 0.0, 0.0]); E1 = E1 - UP * (E1 @ UP); E1 /= np.linalg.norm(E1)
E2 = np.cross(UP, E1); E2 /= np.linalg.norm(E2)


def ground_frame(P):
    return P @ E1, P @ E2, P @ UP + GC


def to_world(u, v, h):
    P = np.outer(u, E1) + np.outer(v, E2) + np.outer(h - GC, UP)
    return P


def grid_thin(u, v, spacing, rng_seed=7):
    """在水平面上按 spacing 做网格去重，返回保留的布尔掩码（每格留一个）。"""
    if spacing <= 0:
        return np.ones(len(u), bool)
    key = (np.floor((u - u.min()) / spacing).astype(np.int64) * 1_000_003
           + np.floor((v - v.min()) / spacing).astype(np.int64))
    _, first = np.unique(key, return_index=True)
    keep = np.zeros(len(u), bool)
    keep[first] = True
    return keep


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--scene", default=os.path.join(RT, "data", "scene.bin"))
    ap.add_argument("--out", default=None)
    ap.add_argument("--in-place", action="store_true")
    ap.add_argument("--box", required=True,
                    help="u0,u1,v0,v1,h0,h1（地面坐标，米）")
    ap.add_argument("--to", type=float, default=0.003, help="压到多高（米，离地）")
    ap.add_argument("--min-h", type=float, default=0.05,
                    help="只压高于这个高度的点（保护地板）")
    ap.add_argument("--thin", type=float, default=0.016,
                    help="压平后按这个水平间距去重（米）；0 = 不去重")
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args()

    out = a.out or a.scene
    if os.path.abspath(out) == os.path.abspath(a.scene) and not a.in_place and not a.dry_run:
        raise SystemExit("覆盖原文件要显式加 --in-place")

    box = [float(x) for x in a.box.split(",")]
    if len(box) != 6:
        raise SystemExit("--box 要 6 个数：u0,u1,v0,v1,h0,h1")
    u0, u1, v0, v1, h0, h1 = box

    raw = open(a.scene, "rb").read()
    assert len(raw) % 16 == 0, "scene.bin 不是 16 字节/点"
    rec = np.frombuffer(raw, dtype=REC).copy()
    P = rec["xyz"].astype(np.float64)
    u, v, h = ground_frame(P)
    print(f"读入 {len(P):,} 点  {a.scene}")

    inb = (u >= u0) & (u <= u1) & (v >= v0) & (v <= v1) & (h >= h0) & (h <= h1)
    tall = inb & (h > a.min_h)
    n_tall = int(tall.sum())
    print(f"盒子里 {int(inb.sum()):,} 点，其中离地 >{a.min_h:.2f} m 的 {n_tall:,} 点会被压平")
    if n_tall == 0:
        print("没有可压的点，退出"); return
    # 地板密度参考（盒子里 h<min_h 的点）
    fl = inb & (h < a.min_h)
    area = (u1 - u0) * (v1 - v0)
    floor_density = int(fl.sum()) / area if area > 0 else 0
    print(f"  盒子内地板层 {int(fl.sum()):,} 点 / {area:.2f} m² ≈ {floor_density:.0f} 点/m²")

    # 压平：只改 h
    keep = np.ones(len(P), bool)
    idx = np.where(tall)[0]
    if a.thin > 0:
        k = grid_thin(u[idx], v[idx], a.thin)
        keep[idx[~k]] = False
        print(f"  压平后按 {a.thin*1000:.0f} mm 去重：保留 {int(k.sum()):,} / {n_tall:,}")
    kept = idx[keep[idx]]
    new_h = np.full(len(P), a.to)
    h2 = h.copy(); h2[kept] = a.to
    P2 = to_world(u, v, h2)

    rec2 = rec[keep].copy()
    rec2["xyz"] = P2[keep].astype(np.float32)
    print(f"写 {int(keep.sum()):,} 点（删掉 {int((~keep).sum()):,}）")
    if a.dry_run:
        print("--dry-run：不写文件"); return
    tmp = out + ".tmp"
    open(tmp, "wb").write(rec2.tobytes())
    os.replace(tmp, out)
    print(f"wrote {out}  {os.path.getsize(out)/1e6:.1f} MB")


if __name__ == "__main__":
    main()
