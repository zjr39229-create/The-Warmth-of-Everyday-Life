"""机位精扫：在前移 N 米后，扫 yaw/pitch，找"四周有点云、构图接近视频"的机位。

复用 cam_search.py 的渲染器（复制关键函数，避免 import 时执行）。
"""
import json
import os

import numpy as np
from PIL import Image

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(BASE, "_work", "notes", "camscan")
os.makedirs(OUT, exist_ok=True)

raw = np.fromfile(os.path.join(BASE, "points.bin"), dtype=np.uint8)
n = raw.size // 16
a = raw.reshape(n, 16)
P = a[:, 0:12].copy().view(np.float32).reshape(n, 3).astype(np.float64)
C = a[:, 12:15].astype(np.float64) / 255.0
packed = a[:, 15]
S = np.exp(np.log(0.0004) + (packed & 127) / 126.0 * np.log(0.12 / 0.0004))
UP = np.array([0.0, 1.0, 0.0])
meta = json.load(open(os.path.join(BASE, "meta.json"), encoding="utf-8"))
sc = meta["start_cam"]


def basis(yaw_deg, pitch_deg):
    yaw, pitch = np.radians(yaw_deg), np.radians(pitch_deg)
    fwd = np.array([np.sin(yaw) * np.cos(pitch), np.sin(pitch), np.cos(yaw) * np.cos(pitch)])
    fwd /= np.linalg.norm(fwd)
    right = np.cross(fwd, UP); right /= np.linalg.norm(right)
    up = np.cross(right, fwd)
    return right, up, fwd


def render(eye, yaw_deg, pitch_deg, fov_deg, W=640, H=360, ss=2):
    right, up, fwd = basis(yaw_deg, pitch_deg)
    W2, H2 = W * ss, H * ss
    focal = (H2 * 0.5) / np.tan(np.radians(fov_deg) / 2)
    q = P - np.asarray(eye, dtype=np.float64)
    z = q @ fwd
    ok = z > 0.05
    q, z, cc, sc_ = q[ok], z[ok], C[ok], S[ok]
    sx = focal * (q @ right) / z
    sy = focal * (q @ up) / z
    px = np.floor(sx + W2 * 0.5).astype(np.int64)
    py = np.floor(H2 * 0.5 - sy).astype(np.int64)
    rad = np.maximum(1.0, np.clip(focal * sc_ * 2.6 / z, 1.0, 8.0) * 0.55)
    order = np.argsort(z, kind="stable")
    px, py, zz, c2, rr = px[order], py[order], z[order], cc[order], rad[order]
    buf = np.zeros((H2 * W2, 3), dtype=np.float32)
    dep = np.full((H2 * W2,), np.inf, dtype=np.float32)
    for lo, hi in ((0.5, 1.5), (1.5, 2.5), (2.5, 4.0), (4.0, 8.0)):
        m = (rr >= lo) & (rr < hi)
        if not m.any():
            continue
        rmax = int(np.ceil(hi - 1))
        for dy in range(-rmax, rmax + 1):
            for dx in range(-rmax, rmax + 1):
                if dx * dx + dy * dy > (hi - 0.5) ** 2:
                    continue
                xx = px[m] + dx
                yy = py[m] + dy
                ok2 = (xx >= 0) & (xx < W2) & (yy >= 0) & (yy < H2)
                idx = yy[ok2] * W2 + xx[ok2]
                zs = zz[m][ok2]
                closer = zs < dep[idx]
                idx = idx[closer]
                buf[idx] = c2[m][ok2][closer]
                dep[idx] = zs[closer]
    hit = np.isfinite(dep).reshape(H2, W2)
    if ss == 2:
        img = buf.reshape(H2, W2, 3).reshape(H, 2, W, 2, 3).mean(axis=(1, 3))
        hit_s = hit.reshape(H, 2, W, 2).mean(axis=(1, 3))
    else:
        img = buf.reshape(H, W, 3)
        hit_s = hit
    img = np.clip(img ** (1 / 2.2), 0, 1)
    return img, hit_s, (q, z)


def metrics(hit, W=640, H=360):
    def zone(x0, x1, y0, y1):
        return float(hit[int(y0 * H):int(y1 * H), int(x0 * W):int(x1 * W)].mean()) * 100
    return dict(cov=hit.mean() * 100, TL=zone(0, .3, 0, .32), TR=zone(.7, 1, 0, .32),
                L=zone(0, .09, .15, .85), R=zone(.91, 1, .15, .85),
                top=zone(0, 1, 0, .2), bot=zone(0, 1, .8, 1))


fwd_h = np.array([np.sin(np.radians(sc["yaw"])), 0.0, np.cos(np.radians(sc["yaw"]))])
fwd_h /= np.linalg.norm(fwd_h)
base = np.array(sc["pos"], dtype=np.float64)

rows = []
for N in (2.0, 3.0, 4.0):
    eye = base + fwd_h * N
    for dyaw in (-12, -8, -4, 0, 4, 8):
        yaw = sc["yaw"] + dyaw
        for pitch in (0.9, 4.0):
            img, hit, _ = render(eye, yaw, pitch, 45.0, W=640, H=360, ss=2)
            m = metrics(hit)
            rows.append((N, dyaw, pitch, m))
            print(f"N={N} dyaw={dyaw:+d} pitch={pitch:4.1f}  cov={m['cov']:5.1f} "
                  f"TL={m['TL']:5.1f} TR={m['TR']:5.1f} L={m['L']:5.1f} R={m['R']:5.1f} "
                  f"top={m['top']:5.1f} bot={m['bot']:5.1f}")

# 粗筛：四角 + 边带都要够，且全画面不太空 → 打分
def score(m):
    return (min(m["TL"], m["TR"]) * 1.2 + min(m["L"], m["R"]) * 1.0
            + m["cov"] * 0.3 + m["top"] * 0.2)

best = sorted(rows, key=lambda r: score(r[3]), reverse=True)[:6]
print("\n== 候选（按四周覆盖打分）==")
for N, dyaw, pitch, m in best:
    print(f"N={N} dyaw={dyaw:+d} pitch={pitch:4.1f}  " + " ".join(f"{k}={v:5.1f}" for k, v in m.items()))

# 给前 6 个候选出 960×540 预览（fov 45 与 36.9）
for i, (N, dyaw, pitch, m) in enumerate(best):
    eye = base + fwd_h * N
    for fov in (45.0, 36.9):
        img, hit, _ = render(eye, sc["yaw"] + dyaw, pitch, fov, W=960, H=540, ss=2)
        Image.fromarray((img * 255).astype(np.uint8)).save(
            os.path.join(OUT, f"cand{i}_N{int(N)}_y{dyaw:+d}_p{int(pitch)}_f{int(fov)}.png"))
print("预览已写入", OUT)
