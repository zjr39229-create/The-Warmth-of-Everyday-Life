"""朝向裁决：同一参考机位，用「参考给定基」与「镜像基」各渲一张，和视频原帧对左右。

参考实现的 START（来自 homography 分解，README 明确写「right/up/fwd 直接给出，不做交叉推导」）：
    pos=[-0.49,0.7,11.05]  right=[0.973,0.003,-0.233]  up=[0.002,1,0.022]
    fwd=[-0.233,0.022,-0.972]  fov_v=36.9

镜像 = right 取反、up 重算（up = fwd × right），也就是当前 viewer 的
`right=cross(UP,fwd); up=cross(fwd,right)` 所生成的画面。

判据（视频 E:\\scene2\\VID_20261109_093645.mp4 第 0 帧）：
  画面里近处大梧桐树干在右侧、远处绿色操场在左侧、路在中间偏左。
  哪一张与之同侧，哪一张就是正确朝向。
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
size_code = (packed & 127).astype(np.float64)
scale = np.exp(np.log(0.0004) + size_code / 126.0 * np.log(0.12 / 0.0004))


def render(eye, right, up, fwd, fov_deg, W=1280, H=720, ss=2):
    W2, H2 = W * ss, H * ss
    focal = (H2 * 0.5) / np.tan(np.radians(fov_deg) / 2)
    q = pos - np.asarray(eye, dtype=np.float64)
    z = q @ fwd
    ok = z > 0.05
    q, z, cc = q[ok], z[ok], rgb[ok]
    sx = focal * (q @ right) / z
    sy = focal * (q @ up) / z
    px = np.floor(sx + W2 * 0.5).astype(np.int64)
    py = np.floor(H2 * 0.5 - sy).astype(np.int64)
    ok2 = (px >= 0) & (px < W2) & (py >= 0) & (py < H2)
    px, py, zz, c2 = px[ok2], py[ok2], z[ok2], cc[ok2]
    idx = py * W2 + px
    order = np.argsort(zz, kind="stable")
    idx_s, cc_s = idx[order], c2[order]
    first = np.ones(idx_s.shape[0], dtype=bool)
    first[1:] = idx_s[1:] != idx_s[:-1]
    buf = np.zeros((H2 * W2, 3), dtype=np.float32)
    buf[idx_s[first]] = cc_s[first]
    img = buf.reshape(H2, W2, 3)
    cov = (np.abs(buf).sum(axis=1) > 0).reshape(H2, W2).mean()
    img = img.reshape(H, 2, W, 2, 3).mean(axis=(1, 3))
    img = np.clip(img ** (1 / 2.2), 0, 1)
    return Image.fromarray((img * 255).astype(np.uint8)), cov


UP = np.array([0.0, 1.0, 0.0])
REF_R = np.array([0.973, 0.003, -0.233]); REF_R /= np.linalg.norm(REF_R)
REF_U = np.array([0.002, 1.0, 0.022]); REF_U /= np.linalg.norm(REF_U)
REF_F = np.array([-0.233, 0.022, -0.972]); REF_F /= np.linalg.norm(REF_F)
REF_P = np.array([-0.49, 0.7, 11.05])

MIR_R = -REF_R
MIR_U = np.cross(REF_F, MIR_R); MIR_U /= np.linalg.norm(MIR_U)   # = +Y
MIR_F = REF_F

imgs = {}
for name, (r, u, f) in {
    "ref": (REF_R, REF_U, REF_F),
    "mirror": (MIR_R, MIR_U, MIR_F),
}.items():
    for fov in (36.9, 50.0):
        im, cov = render(REF_P, r, u, f, fov)
        p = os.path.join(OUT, f"act3-flip-{name}-fov{int(fov)}.png")
        im.save(p)
        imgs[f"{name}-fov{int(fov)}"] = im
        print(f"{name} fov {fov}: cov {cov*100:.1f}% -> {p}")

# 2x2 对照表
W, H = imgs["ref-fov36"].size
sheet = Image.new("RGB", (W * 2 + 8, H * 2 + 8), (8, 8, 10))
for i, key in enumerate(["ref-fov36", "mirror-fov36", "ref-fov50", "mirror-fov50"]):
    sheet.paste(imgs[key], ((i % 2) * (W + 8), (i // 2) * (H + 8)))
sheet.save(os.path.join(OUT, "act3-flip-sheet.png"))
print("sheet ->", os.path.join(OUT, "act3-flip-sheet.png"))

# 数值判据：用视频第 0 帧做左右特征对比（绿色操场在画面哪一侧）
# 视频帧是竖屏 2160x3840；点云渲染是横屏。这里只做"绿场位置"的定性统计：
vid = Image.open(os.path.join(BASE, "_work", "video", "frame000.jpg")).convert("RGB")
va = np.asarray(vid.resize((320, 569)), dtype=np.float32) / 255.0
g = va[:, :, 1] - 0.5 * (va[:, :, 0] + va[:, :, 2])
left_green = (g[:, :90] > 0.05).mean()
right_green = (g[:, -90:] > 0.05).mean()
print(f"视频帧：左侧偏绿像素 {left_green*100:.1f}%  右侧 {right_green*100:.1f}%")
for key in ("ref-fov36", "mirror-fov36", "ref-fov50", "mirror-fov50"):
    im = np.asarray(imgs[key].resize((320, 180)), dtype=np.float32) / 255.0
    gg = im[:, :, 1] - 0.5 * (im[:, :, 0] + im[:, :, 2])
    print(f"{key}: 左侧偏绿 {((gg[:, :90] > 0.02).mean())*100:.1f}%  右侧 {((gg[:, -90:] > 0.02).mean())*100:.1f}%")
