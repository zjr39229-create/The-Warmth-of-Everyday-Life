"""机位扫描：以 meta.start_cam 为基准沿 fwd 前移，评估"四周是否有点云覆盖/是否贴脸"。

判据（lead 第 2 条）：
  · 画面四周（尤其左右上角）没有大片空白/天空盒边缘；
  · 相机附近不要出现"稀疏到能看穿"的粒子空隙（但也不能贴脸）。
指标：
  · cov        全画面命中率（按 viewer 点径公式画方块）；
  · TL/TR      左右上角 25%×30% 区域命中率；
  · L/R        左右竖边带（x<8% / x>92%，y 20%..85%）命中率；
  · eyeLvl     水平中线附近命中率；
  · near       相机前方 0.35 m 内、视锥内的点数（"贴脸"）；
  · nearest    最近点距离。
输出：
  _work/notes/camscan.csv + 每个候选 640×360 预览 + 1280×720 候选大图（fov 45 / 36.9）。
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


def basis(eye, yaw_deg, pitch_deg):
    yaw, pitch = np.radians(yaw_deg), np.radians(pitch_deg)
    fwd = np.array([np.sin(yaw) * np.cos(pitch), np.sin(pitch), np.cos(yaw) * np.cos(pitch)])
    fwd /= np.linalg.norm(fwd)
    right = np.cross(fwd, UP); right /= np.linalg.norm(right)
    up = np.cross(right, fwd)
    return right, up, fwd


def render(eye, yaw_deg, pitch_deg, fov_deg, W=640, H=360, ss=2):
    right, up, fwd = basis(eye, yaw_deg, pitch_deg)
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
    img = np.clip(img ** (1 / 2.2), 0, 1)      # 近似 sRGB
    return img, hit_s, (q, z, fwd)


def metrics(img, hit, W=640, H=360):
    cov = float(hit.mean())
    def zone(x0, x1, y0, y1):
        return float(hit[int(y0 * H):int(y1 * H), int(x0 * W):int(x1 * W)].mean())
    tl = zone(0.0, 0.30, 0.0, 0.32)
    tr = zone(0.70, 1.0, 0.0, 0.32)
    lb = zone(0.0, 0.09, 0.15, 0.85)
    rb = zone(0.91, 1.0, 0.15, 0.85)
    eye = zone(0.0, 1.0, 0.45, 0.62)
    # 亮度均值（调色前，粗看天/点占比）
    lum = float((img @ np.array([0.2126, 0.7152, 0.0722])).mean())
    return dict(cov=cov, TL=tl, TR=tr, L=lb, R=rb, eyeLvl=eye, lum=lum)


fwd_h = np.array([np.sin(np.radians(sc["yaw"])), 0.0, np.cos(np.radians(sc["yaw"]))])
fwd_h /= np.linalg.norm(fwd_h)
base = np.array(sc["pos"], dtype=np.float64)

rows = []
cands = []
for N in [0.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0]:
    eye = base + fwd_h * N
    # 地面高度（相机下方 2.5m 半径内、y 低于眼睛 8cm 以上的点，取 15% 分位附近）
    d2 = (P[:, 0] - eye[0]) ** 2 + (P[:, 2] - eye[2]) ** 2
    below = P[(d2 < 6.25) & (P[:, 1] < eye[1] - 0.05)]
    ground = float(np.percentile(below[:, 1], 10)) if len(below) else float("nan")
    # 前向 0.35m 内、视锥内点数
    q = P - eye
    r_b, u_b, f_b = basis(eye, sc["yaw"], sc["pitch"])
    zf = q @ f_b
    infront = (zf > 0.02) & (zf < 0.35)
    near = int(infront.sum())
    nearest = float(np.linalg.norm(q, axis=1).min())
    # 主体覆盖（fov 45）
    img, hit, _ = render(eye, sc["yaw"], sc["pitch"], 45.0)
    m = metrics(img, hit)
    row = dict(N=N, eye=[round(v, 2) for v in eye], ground=round(ground, 3) if ground == ground else None,
               near=near, nearest=round(nearest, 2), **{k: round(v * 100, 1) for k, v in m.items()})
    rows.append(row)
    print(row)
    cands.append((N, eye, img))

# csv
with open(os.path.join(OUT, "camscan.csv"), "w", encoding="utf-8") as f:
    keys = list(rows[0].keys())
    f.write(",".join(keys) + "\n")
    for r in rows:
        f.write(",".join(str(r[k]) for k in keys) + "\n")

# 预览图（fov 45 / 36.9，960×540 超采样 2x → 观感接近 viewer）
for N, eye, _ in cands:
    if N not in (2.0, 3.0, 4.0, 5.0, 6.0):
        continue
    for fov in (45.0, 36.9):
        img, hit, _ = render(eye, sc["yaw"], sc["pitch"], fov, W=960, H=540, ss=2)
        im = Image.fromarray((img * 255).astype(np.uint8))
        p = os.path.join(OUT, f"n{int(N)}_fov{int(fov)}.png")
        im.save(p)
        print("shot", p, "cov", round(float(hit.mean()) * 100, 1))
