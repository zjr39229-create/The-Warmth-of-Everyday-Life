#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""给"运行时受光"的 bin 烘一层**逐点 AO**（环境光遮蔽）。

为什么需要它
------------
受光轨的 bin 存的是**反照率**，AO 不能烘进反照率（会被所有光再乘一遍）。
但着色器里的环境项是一整块常量（`uLEnv`），于是"缝隙/桶底/凳腿内侧"和"朝天面"
一样亮 —— 暗面没有深浅。这个工具把 AO 单独烘成**记录内 offset 19（第 20 个字节）**，
着色器里只乘到环境项上。

做法
----
点云本身就是遮挡体：建一层体素占据栅格，每点朝法线半球打 N 条**余弦加权**射线，
按固定步长走到半径 R，命中占据体素就算被挡。AO = 1 − 命中数/N。
每条射线的方位角按点索引哈希旋转一点，避免所有点用同一套方向产生条纹。

格式
----
输入  20 B：xyz f32×3 | rgb u8×3 | size u8 | nrm u8×2 | rough u8 | metal u8
输出  20 B（**不涨字节**，REC_OUT = 20）：offset 18 = rough6<<2|metal2、offset 19 = ao u8
      （255 = 完全开阔）。换算成"第几个字节"：offset 19 = 第 20 个字节。

用法
----
  python tools/bake_ao.py --in data/S02_lit.bin --out data/S02_lit_ao.bin
  python tools/bake_ao.py --in data/T01_table_rt.bin --out data/T01_table_ao.bin --radius 0.12

验收
----
  * 朝天/开阔面 AO 应接近 1.0（> 0.95）；
  * 凹槽、内侧、贴地面应明显 < 0.7；
  * 均值通常在 0.75–0.9 之间（太低整件会发灰）。
"""
import argparse
import struct
import sys

import numpy as np

REC_IN = 20
REC_OUT = 20   # 不涨字节：rough/metal 挤进 1 字节，另一字节给 AO


def oct_decode(e):
    """u8×2 → 单位法线（与着色器 octDecode 同一套）"""
    x = e[:, 0].astype(np.float32) / 255.0 * 2.0 - 1.0
    y = e[:, 1].astype(np.float32) / 255.0 * 2.0 - 1.0
    z = 1.0 - np.abs(x) - np.abs(y)
    n = np.stack([x, y, z], axis=1)
    neg = n[:, 2] < 0
    if neg.any():
        n[neg, 0] = (1.0 - np.abs(n[neg, 1])) * np.sign(n[neg, 0])
        n[neg, 1] = (1.0 - np.abs(n[neg, 0])) * np.sign(n[neg, 1])
    ln = np.linalg.norm(n, axis=1, keepdims=True) + 1e-8
    return n / ln


def load(path):
    buf = open(path, 'rb').read()
    if len(buf) % REC_IN:
        sys.exit(f'输入不是 {REC_IN} B/点：{path} = {len(buf)} B')
    n = len(buf) // REC_IN
    u8 = np.frombuffer(buf, dtype=np.uint8).reshape(n, REC_IN)
    # 20 B = 5 个 float，前 3 个是 xyz（跨步读取，不能直接当连续数组）
    f32 = np.frombuffer(buf, dtype=np.float32).reshape(n, REC_IN // 4)
    pos = f32[:, :3].copy()
    nrm = oct_decode(u8[:, 16:18])
    return buf, u8, pos, nrm


def cosine_hemisphere(k, rng):
    """余弦加权半球方向（局部 z = 法线）"""
    u1 = (np.arange(k) + rng.random(k)) / k
    u2 = (np.arange(k) * 0.6180339887498949 + rng.random()) % 1.0
    r = np.sqrt(u1)
    phi = 2.0 * np.pi * u2
    return np.stack([r * np.cos(phi), r * np.sin(phi), np.sqrt(np.maximum(0.0, 1.0 - u1))], axis=1)


def frames(nrm):
    """每点一组切向基。法线接近 ±Z 时换一个参考轴，避免叉积退化。"""
    up = np.tile(np.array([[0.0, 0.0, 1.0]], dtype=np.float32), (len(nrm), 1))
    flat = np.abs(nrm[:, 2:3]) > 0.9
    up[flat[:, 0]] = np.array([1.0, 0.0, 0.0], dtype=np.float32)
    t = np.cross(up, nrm)
    t /= np.linalg.norm(t, axis=1, keepdims=True) + 1e-8
    b = np.cross(nrm, t)
    return t, b


def build_grid(pos, cell, pad=2):
    lo = pos.min(axis=0) - cell * pad
    hi = pos.max(axis=0) + cell * pad
    dim = np.maximum(1, np.ceil((hi - lo) / cell).astype(np.int64))
    idx = np.floor((pos - lo) / cell).astype(np.int64)
    idx = np.clip(idx, 0, dim - 1)
    lin = (idx[:, 0] * dim[1] + idx[:, 1]) * dim[2] + idx[:, 2]
    occ = np.zeros(int(dim.prod()), dtype=np.uint8)
    occ[lin] = 1
    return lo, dim, occ


def sample(lo, dim, occ, p):
    idx = np.floor((p - lo) / CELL).astype(np.int64)
    inside = np.all((idx >= 0) & (idx < dim), axis=1)
    idx = np.clip(idx, 0, dim - 1)
    lin = (idx[:, 0] * dim[1] + idx[:, 1]) * dim[2] + idx[:, 2]
    return inside & (occ[lin] == 1)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--in', dest='src', required=True)
    ap.add_argument('--out', dest='dst', required=True)
    ap.add_argument('--radius', type=float, default=0.20, help='AO 半径（米）')
    ap.add_argument('--rays', type=int, default=48, help='半球射线数')
    ap.add_argument('--cell', type=float, default=0.015, help='体素边长（米）；≈ 采样间距的 1.5–2 倍')
    ap.add_argument('--strength', type=float, default=1.0, help='AO 强度（0 = 全白，1 = 原始）')
    ap.add_argument('--floor', type=float, default=0.45,
                    help='AO 下限（0 = 允许全黑）。凹槽/碗底的解析 AO 会低到 0.2 以下，'
                         '直接乘上去整件发黑；抬一个下限只损失一点接触感，保住体积。')
    ap.add_argument('--seed', type=int, default=1)
    a = ap.parse_args()

    global CELL
    CELL = a.cell

    buf, u8, pos, nrm = load(a.src)
    n = len(pos)
    lo, dim, occ = build_grid(pos, CELL)
    print(f'[ao] {a.src}: {n} 点  体素 {tuple(int(x) for x in dim)}  cell={CELL}  R={a.radius}  rays={a.rays}')

    t, b = frames(nrm)
    dirs = cosine_hemisphere(a.rays, np.random.default_rng(a.seed))   # (K,3) 局部
    rot = (np.arange(n) * 0.6180339887498949) % 1.0                    # 每点一个方位相位
    step = CELL * 0.9
    steps = max(1, int(np.ceil(a.radius / step)))
    # ★ 射线起点沿法线抬起 1.5 个体素：点云是"薄壳"，不是实心体。
    #   不抬的话，掠射方向的射线头几步还留在自己这一层体素里，会被自己这条表面的
    #   相邻点判成遮挡 —— 实测一个纯平面会算出 AO≈0.66（应为 1.0）。
    eps = CELL * 1.5

    hits = np.zeros(n, dtype=np.int32)
    for k in range(a.rays):
        d = dirs[k]
        # 绕法线旋转 rot，让每个点用不同的方位角
        ca, sa = np.cos(rot * 2 * np.pi), np.sin(rot * 2 * np.pi)
        ct = (d[0] * ca - d[1] * sa)[:, None]
        st = (d[0] * sa + d[1] * ca)[:, None]
        w = nrm * d[2] + t * ct + b * st
        w /= np.linalg.norm(w, axis=1, keepdims=True) + 1e-8
        o = pos + nrm * eps
        hit = np.zeros(n, dtype=bool)
        for s in range(steps):
            p = o + w * (s * step)
            hit |= sample(lo, dim, occ, p)
            if hit.all():
                break
        hits += hit.astype(np.int32)

    ao = 1.0 - (hits.astype(np.float32) / a.rays) * a.strength
    ao = np.clip(ao, 0.0, 1.0)
    if a.floor > 0:
        lo_f = min(a.floor, 0.95)
        ao = lo_f + (1.0 - lo_f) * ao          # 保留下限：凹槽不死黑，体积还在
    q = np.percentile(ao, [1, 5, 25, 50, 75, 95, 99])
    print(f'[ao] mean {ao.mean():.3f}  p1 {q[0]:.3f}  p5 {q[1]:.3f}  p25 {q[2]:.3f}  '
          f'p50 {q[3]:.3f}  p75 {q[4]:.3f}  p95 {q[5]:.3f}  p99 {q[6]:.3f}')

    # 输出仍然是 20 B/点 —— 不涨字节。做法是把原来那 2 个字节（rough, metal）
    # 挤进 1 个：高 6 位 rough、低 2 位 metal，腾出来的那 1 个给 AO。
    #   byte18 = (rough6 << 2) | metal2      byte19 = ao
    # 6 位粗糙度 = 64 级，够用（渲染里只是调制镜面强度）；2 位金属度 = 4 级，
    # 我们的静物全是非金属，实际只用到 0 和 1。
    # 读的时候靠 props.json 的 "ao": 1 区分这两种 20 B 布局 —— 老 bin 没有这个字段，
    # 仍然按 (rough, metal) 原样解释，逐字节不变。
    rough = u8[:, 18].astype(np.uint16)
    metal = u8[:, 19].astype(np.uint16)
    packed = ((np.round(rough / 255.0 * 63.0)).astype(np.uint16) << 2) | \
             np.round(metal / 255.0 * 3.0).astype(np.uint16)
    out = np.empty((n, REC_OUT), dtype=np.uint8)
    out[:, :18] = u8[:, :18]
    out[:, 18] = packed.astype(np.uint8)
    out[:, 19] = np.round(ao * 255.0).astype(np.uint8)
    out.tofile(a.dst)
    print(f'[ao] -> {a.dst}  {n * REC_OUT} B  ({REC_OUT} B/点，rough6+metal2 / ao)')


if __name__ == '__main__':
    main()
