"""机位裁决：参考实现 START（显式基，来自 homography）vs meta.start_cam（yaw/pitch 推导）。

输出：
  act3-pose-ref.png        参考 START，正确基向量，fov_v 36.9°，1280×720
  act3-pose-meta.png       meta start_cam，正确基（right=cross(fwd,UP)），fov_v 45°
  act3-pose-ref-mirror.png 参考 START，镜像基（当前 viewer 的画面）
  act3-pose-sheet.png      三联 + 视频第 0 帧（缩到同高）
  act3-pose-meta-ref-sheet.png  两机位与视频帧的对照

判据：视频第 0 帧的显著特征
  · 近处大梧桐树干贴右边框；
  · 远处绿色操场在左侧；
  · 车行道在画面中间偏左，右侧是浅色方形地砖人行道；
  · 地面有黄色斑马线/黄色标线在近景。
"""
import json
import os

import numpy as np
from PIL import Image

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(BASE, "_work", "notes")
os.makedirs(OUT, exist_ok=True)

raw = np.fromfile(os.path.join(BASE, "points.bin"), dtype=np.uint8)
n = raw.size // 16
a = raw.reshape(n, 16)
pos = a[:, 0:12].copy().view(np.float32).reshape(n, 3).astype(np.float64)
rgb = a[:, 12:15].astype(np.float64) / 255.0
packed = a[:, 15]
scale = np.exp(np.log(0.0004) + (packed & 127) / 126.0 * np.log(0.12 / 0.0004))
UP = np.array([0.0, 1.0, 0.0])


def render(eye, right, up, fwd, fov_deg, W=1280, H=720, ss=2, near=0.05):
    W2, H2 = W * ss, H * ss
    focal = (H2 * 0.5) / np.tan(np.radians(fov_deg) / 2)
    q = pos - np.asarray(eye, dtype=np.float64)
    z = q @ fwd
    ok = z > near
    q, z, cc, sc = q[ok], z[ok], rgb[ok], scale[ok]
    sx = focal * (q @ right) / z
    sy = focal * (q @ up) / z
    px = np.floor(sx + W2 * 0.5).astype(np.int64)
    py = np.floor(H2 * 0.5 - sy).astype(np.int64)
    # 用 viewer 的点径公式把每个点画成方块：这里用"多次偏移写入"近似（半径按点径算）
    rad = np.clip(focal * sc * 2.6 / z, 1.0, 8.0) * 0.5 * 1.1
    rad = np.maximum(1.0, rad)
    buf = np.zeros((H2 * W2, 3), dtype=np.float32)
    dep = np.full((H2 * W2,), np.inf, dtype=np.float32)
    # 由近到远写入；近的覆盖远的（不做精确 z-test，因为偏移写入顺序按深度排）
    order = np.argsort(z, kind="stable")
    px, py, zz, c2, rr = px[order], py[order], z[order], cc[order], rad[order]
    # 把半径分为 1/2/3 档（够用），每档用固定偏移图案
    for rmax in (0.5, 1.5, 2.5, 4.0):
        m = (rr >= rmax) & (rr < rmax + 1.0)
        if not m.any():
            continue
        rr2 = int(np.ceil(rmax))
        for dy in range(-rr2, rr2 + 1):
            for dx in range(-rr2, rr2 + 1):
                if dx * dx + dy * dy > (rmax + 0.6) ** 2:
                    continue
                xx = px[m] + dx
                yy = py[m] + dy
                ok2 = (xx >= 0) & (xx < W2) & (yy >= 0) & (yy < H2)
                idx = yy[ok2] * W2 + xx[ok2]
                zs = zz[m][ok2]
                # 只写比已写入更近的
                closer = zs < dep[idx]
                idx = idx[closer]
                buf[idx] = c2[m][ok2][closer]
                dep[idx] = zs[closer]
    img = buf.reshape(H2, W2, 3)
    hit = np.isfinite(dep).reshape(H2, W2)
    hitd = hit.reshape(H, 2, W, 2).mean(axis=(1, 3))
    img = img.reshape(H, 2, W, 2, 3).mean(axis=(1, 3))
    img = np.clip(img ** (1 / 2.2), 0, 1)
    return Image.fromarray((img * 255).astype(np.uint8)), hitd


def basis_correct(eye, yaw_deg, pitch_deg):
    yaw, pitch = np.radians(yaw_deg), np.radians(pitch_deg)
    fwd = np.array([np.sin(yaw) * np.cos(pitch), np.sin(pitch), np.cos(yaw) * np.cos(pitch)])
    fwd /= np.linalg.norm(fwd)
    right = np.cross(fwd, UP); right /= np.linalg.norm(right)   # 正确手性
    up = np.cross(right, fwd)
    return right, up, fwd


REF_R = np.array([0.973, 0.003, -0.233]); REF_R /= np.linalg.norm(REF_R)
REF_U = np.array([0.002, 1.0, 0.022]); REF_U /= np.linalg.norm(REF_U)
REF_F = np.array([-0.233, 0.022, -0.972]); REF_F /= np.linalg.norm(REF_F)
REF_P = np.array([-0.49, 0.7, 11.05])

meta = json.load(open(os.path.join(BASE, "meta.json"), encoding="utf-8"))
sc = meta["start_cam"]
M_R, M_U, M_F = basis_correct(sc["pos"], sc["yaw"], sc["pitch"])

jobs = [
    ("ref", REF_P, REF_R, REF_U, REF_F, 36.9),
    ("ref-mirror", REF_P, -REF_R, np.cross(REF_F, -REF_R), REF_F, 36.9),
    ("meta", np.array(sc["pos"]), M_R, M_U, M_F, 45.0),
]
imgs = {}
for name, eye, r, u, f, fov in jobs:
    u = u / np.linalg.norm(u)
    im, hit = render(eye, r, u, f, fov)
    p = os.path.join(OUT, f"act3-pose-{name}.png")
    im.save(p)
    imgs[name] = im
    # 中心 60% 区域的命中率，粗看"有没有内容"
    h, w = hit.shape
    c = hit[int(h * 0.2):int(h * 0.8), int(w * 0.2):int(w * 0.8)]
    print(f"{name:12s} fov {fov:4.1f}  中心命中 {c.mean()*100:5.1f}%  -> {p}")

# 视频帧（竖屏）：裁掉上下，保留与横向渲染可比的中间带
vid = Image.open(os.path.join(BASE, "_work", "video", "frame000.jpg")).convert("RGB")
vw, vh = vid.size
vid_c = vid.crop((0, int(vh * 0.28), vw, int(vh * 0.72)))  # 横向条带
vid_c = vid_c.resize((1280, int(1280 * vid_c.size[1] / vid_c.size[0])))

W, H = imgs["ref"].size
sheet = Image.new("RGB", (W, H * 4 + 24), (8, 8, 10))
for i, key in enumerate(["ref", "ref-mirror", "meta"]):
    sheet.paste(imgs[key], (0, i * (H + 8)))
sheet.paste(vid_c.crop((0, 0, W, min(vid_c.size[1], H))), (0, 3 * (H + 8)))
sheet.save(os.path.join(OUT, "act3-pose-sheet.png"))
print("sheet ->", os.path.join(OUT, "act3-pose-sheet.png"))
