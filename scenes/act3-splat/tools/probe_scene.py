"""第三幕点云探针：为分镜/机位/边界做数据依据（离线，不参与运行时）。

输出：
  1) y（高度）分布 → 地面高度、眼睛高度关系；
  2) 起始机位附近的前景内容（低头看手机会看到什么）；
  3) yaw × pitch 网格的屏幕覆盖率（判断"能转多少度"、抬头看什么）；
  4) 起始机位每个 yaw 的左右边界像素（黑边在哪一列）。

相机模型与 viewer.html / render_act3_preview.py 一致：
  pos/yaw/pitch 来自 meta.json，yaw 是度；fwd=(sin yaw cos pitch, sin pitch, cos yaw cos pitch)。
"""
import json
import os
import sys

import numpy as np

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
meta = json.load(open(os.path.join(BASE, "meta.json"), encoding="utf-8"))
raw = np.fromfile(os.path.join(BASE, "points.bin"), dtype=np.uint8)
n = raw.size // 16
a = raw.reshape(n, 16)
pos = a[:, 0:12].copy().view(np.float32).reshape(n, 3).astype(np.float64)
rgb = a[:, 12:15].astype(np.float64) / 255.0
packed = a[:, 15]
foliage = (packed & 128) != 0

sc = meta["start_cam"]
eye = np.asarray(sc["pos"], dtype=np.float64)
UP = np.array([0.0, 1.0, 0.0])


def basis(yaw_deg, pitch_deg):
    yaw, pitch = np.radians(yaw_deg), np.radians(pitch_deg)
    fwd = np.array([np.sin(yaw) * np.cos(pitch), np.sin(pitch), np.cos(yaw) * np.cos(pitch)])
    fwd /= np.linalg.norm(fwd)
    right = np.cross(fwd, UP)
    right /= np.linalg.norm(right)
    up = np.cross(right, fwd)
    return fwd, right, up


def coverage(eye, yaw_deg, pitch_deg, fov_deg=45.0, W=160, H=90):
    """返回：命中像素比例、左右/上下内容边界的归一化位置（0..1，-1 = 没内容）。"""
    fwd, right, up = basis(yaw_deg, pitch_deg)
    focal = (H * 0.5) / np.tan(np.radians(fov_deg) / 2)
    q = pos - eye
    z = q @ fwd
    ok = z > 0.05
    q, z = q[ok], z[ok]
    sx = focal * (q @ right) / z
    sy = focal * (q @ up) / z
    px = np.floor(sx + W * 0.5).astype(np.int64)
    py = np.floor(H * 0.5 - sy).astype(np.int64)
    ok2 = (px >= 0) & (px < W) & (py >= 0) & (py < H)
    if ok2.sum() == 0:
        return 0.0, -1, -1, -1, -1
    px, py = px[ok2], py[ok2]
    grid = np.zeros((H, W), dtype=bool)
    grid[py, px] = True
    col = grid.any(axis=0)
    row = grid.any(axis=1)
    return (
        grid.mean(),
        np.argmax(col) / (W - 1),
        np.argmax(col[::-1]) / (W - 1),
        np.argmax(row) / (H - 1),
        np.argmax(row[::-1]) / (H - 1),
    )  # 下→上


print("== 1) 高度分布 ==")
for q in [0.1, 1, 5, 50, 95, 99, 99.9]:
    print(f"  y p{q:<5} = {np.percentile(pos[:,1], q):+.3f} m")
print(f"  点数 {n:,}   树叶位 {int(foliage.sum()):,}")
print("  相机 eye y =", eye[1])
# 眼睛附近 0.5 m 内的点
d = np.linalg.norm(pos - eye, axis=1)
near = d < 0.5
print(f"  相机 0.5 m 内点数 {int(near.sum()):,}；最近点 {d.min():.3f} m")
if near.sum():
    print("  近点 y 范围", pos[near, 1].min().round(3), "→", pos[near, 1].max().round(3))
# 相机正下方 2m 内
below = (np.abs(pos[:, 0] - eye[0]) < 1.0) & (np.abs(pos[:, 2] - eye[2]) < 1.0) & (pos[:, 1] < eye[1] + 0.3)
print(f"  脚下 2×2 m 柱内点数 {int(below.sum()):,}；最低 y {pos[below,1].min() if below.sum() else float('nan'):.3f}")

print("\n== 2) 低头机位（pitch 网格）覆盖 ==")
for pitch in [-45, -35, -25, -15, -5, 5, 15, 25, 40]:
    cov, l, r, b, t = coverage(eye, sc["yaw"], pitch)
    print(f"  pitch {pitch:+4d}°  cov {cov*100:5.1f}%  x[{l:.2f},{1-r:.2f}]  y[{b:.2f},{1-t:.2f}]")

print("\n== 3) yaw × pitch 覆盖网格（起始机位，fov 45，单位 %）==")
yaws = list(range(-60, 61, 10))
pitches = [-30, -15, 0, 15, 30]
print("      " + "".join(f"{y:+5d}" for y in yaws))
for pitch in pitches:
    row = []
    for y in yaws:
        cov, *_ = coverage(eye, sc["yaw"] + y, pitch)
        row.append(f"{cov*100:5.0f}")
    print(f"{pitch:+4d}  " + "".join(row))

print("\n== 4) 起始机位（pitch=meta 0.9°）左右边界 ==")
for dy in [0, 10, 20, 30, 40, 50]:
    for sign in (-1, +1):
        cov, l, r, b, t = coverage(eye, sc["yaw"] + sign * dy, sc["pitch"])
        print(f"  yaw {sign*dy:+3d}°  cov {cov*100:5.1f}%  内容 x 从 {l*100:4.0f}% 到 {(1-r)*100:4.0f}%")
