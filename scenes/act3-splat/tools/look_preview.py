"""调色/光柱方向预览（离线 mock，仅用于让用户挑方向）。

不参与运行时；真正的 GL 实现会按被选中的方案重写。
输出到 _work/notes/looks/：
  comp_<cam>_<fov>.png      三机位 × 两 fov 的构图对照（统一用 G1 分级）
  look_<grade>_rays<0|1>.png 同一机位下调色/光柱的 3 种方向（G1 淡梦幻 / G2 黄昏暖 / G3 晴日）
  *_sheet.png               拼图

分级方向（lead 第 3 条）：
  G1 pale  更淡更梦幻：低对比、提亮暗部、低饱和、轻微空气感
  G2 dusk  黄昏暖：暖高光 + 深冷暗部（用户已确认的黄昏方向，但收敛曝光）
  G3 day   晴日对照：中性偏暖、保留原扫描色
大气散射：远处点 → 变淡/变亮/偏冷（点色按深度混雾色），所有方案都开（?fog=0/1 可关）
丁达尔光柱：世界空间里与阳光方向一致的带状 billboard，落地接已有光斑（?rays=0/1 可关）
"""
import json
import os

import numpy as np
from PIL import Image, ImageFilter

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(BASE, "_work", "notes", "looks")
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
fwd_h = np.array([np.sin(np.radians(sc["yaw"])), 0.0, np.cos(np.radians(sc["yaw"]))])
fwd_h /= np.linalg.norm(fwd_h)
BASE_EYE = np.array(sc["pos"], dtype=np.float64)


def basis(yaw_deg, pitch_deg):
    yaw, pitch = np.radians(yaw_deg), np.radians(pitch_deg)
    fwd = np.array([np.sin(yaw) * np.cos(pitch), np.sin(pitch), np.cos(yaw) * np.cos(pitch)])
    fwd /= np.linalg.norm(fwd)
    right = np.cross(fwd, UP); right /= np.linalg.norm(right)
    up = np.cross(right, fwd)
    return right, up, fwd


def render(eye, yaw_deg, pitch_deg, fov_deg, W=1280, H=720, ss=2):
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
    rad = np.maximum(1.0, np.clip(focal * sc_ * 2.6 / z, 1.0, 8.0) * 0.30)
    order = np.argsort(z, kind="stable")
    px, py, zz, c2, rr, dd = px[order], py[order], z[order], cc[order], rad[order], z[order]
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
    img = buf.reshape(H2, W2, 3)
    depth = dep.reshape(H2, W2)
    # 光线方向（每像素，超采样分辨率）
    yy, xx = np.mgrid[0:H2, 0:W2]
    ndx = (xx + 0.5 - W2 * 0.5) / focal
    ndy = -(yy + 0.5 - H2 * 0.5) / focal
    dirs = right[None, None, :] * ndx[..., None] + up[None, None, :] * ndy[..., None] + fwd[None, None, :]
    dirs /= np.linalg.norm(dirs, axis=2, keepdims=True)
    # 2x 降采样
    img = img.reshape(H, 2, W, 2, 3).mean(axis=(1, 3))
    depth = depth.reshape(H, 2, W, 2).min(axis=(1, 3))
    dirs = dirs.reshape(H, 2, W, 2, 3).mean(axis=(1, 3))
    dirs /= np.linalg.norm(dirs, axis=2, keepdims=True) + 1e-9
    return img, depth, dirs


SKIES = {
    "pale":  dict(hor=(0.96, 0.93, 0.88), zen=(0.80, 0.84, 0.90), sun_col=(1.00, 0.96, 0.88), sun=0),
    "paledusk": dict(hor=(0.97, 0.85, 0.72), zen=(0.62, 0.66, 0.78), sun_col=(1.00, 0.88, 0.68), sun=1),
    "dusk":  dict(hor=(0.95, 0.62, 0.36), zen=(0.20, 0.25, 0.42), sun_col=(1.00, 0.72, 0.40), sun=1),
    "day":   dict(hor=(0.74, 0.80, 0.86), zen=(0.34, 0.52, 0.78), sun_col=(1.00, 0.97, 0.90), sun=1),
}
SUN_DIR = np.array([-0.62, 0.35, -0.70]); SUN_DIR /= np.linalg.norm(SUN_DIR)


def sky(dirs, key):
    p = SKIES[key]
    hor = np.array(p["hor"]); zen = np.array(p["zen"])
    el = np.clip(dirs[..., 1], -1, 1)
    t = np.clip(el, 0, 1) ** 0.55
    c = hor * (1 - t[..., None]) + zen * t[..., None]
    below = np.clip(-el / 0.25, 0, 1)
    c = c * (1 - below[..., None] * 0.45)
    if p["sun"]:
        sd = np.clip(dirs @ SUN_DIR, 0, 1)
        c = c + np.array(p["sun_col"]) * (sd[..., None] ** 42) * 0.20
        c = c + np.array(p["sun_col"]) * (sd[..., None] ** 900) * 3.0
    return np.clip(c, 0, 1)


def aerial(color, depth, key):
    """大气散射：远处点变淡、变亮、偏冷（?fog 开关对应实现里的 uFog）。"""
    p = SKIES[key]
    haze = np.array(p["hor"]) * 1.02 + np.array([0.00, 0.01, 0.03])   # 偏冷一点
    d = np.where(np.isfinite(depth), depth, 120.0)
    f = 1.0 - np.exp(-np.clip(d, 0, 200) / 26.0)
    f = f[..., None] * 0.88
    out = color * (1 - f) + haze * f
    return np.clip(out, 0, 1)


def grade(c, key):
    if key == "pale":
        # 更淡更梦幻：低对比、略提亮暗部、低饱和、暖白高光
        lift = 0.07
        c = c * (1 - lift) + lift * np.array([0.95, 0.93, 0.90])
        c = (c - 0.5) * 0.80 + 0.5
        lum = (c * [0.2126, 0.7152, 0.0722]).sum(axis=2, keepdims=True)
        c = lum + (c - lum) * 0.78
        c = c + np.array([0.040, 0.018, -0.012])
    elif key == "paledusk":
        # 淡暖暮色：低对比、提亮暗部、暖而不重
        lift = 0.045
        c = c * (1 - lift) + lift * np.array([0.94, 0.90, 0.86])
        lum = (c * [0.2126, 0.7152, 0.0722]).sum(axis=2, keepdims=True)
        c = lum * np.array([1.07, 0.99, 0.90]) + (c - lum) * 0.78
        c = (c - 0.5) * 0.84 + 0.5
        c = c + np.array([0.030, 0.010, -0.008])
    elif key == "dusk":
        lum = (c * [0.2126, 0.7152, 0.0722]).sum(axis=2, keepdims=True)
        c = lum * np.array([1.10, 0.95, 0.80]) + (c - lum) * 0.70
        c = (c - 0.5) * 0.88 + 0.5
        c = c * 1.02
    else:  # day
        lum = (c * [0.2126, 0.7152, 0.0722]).sum(axis=2, keepdims=True)
        c = lum * np.array([1.06, 1.0, 0.9]) + (c - lum) * 0.9
        c = (c - 0.5) * 0.95 + 0.5
    return np.clip(c, 0, 1)


def rays(img, W, H, amount=1.0, seed=0):
    """丁达尔光柱（mock）：从左上方向的几束柔光，落在点/地面上时衰减。"""
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    ang = np.radians(64)  # 光柱相对 x 轴
    dirv = np.array([np.cos(ang), np.sin(ang)], dtype=np.float32)
    perp = np.array([-dirv[1], dirv[0]], dtype=np.float32)
    lum = img @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
    acc = np.zeros((H, W), dtype=np.float32)
    # (起点 x 比例, 半宽 px, 强度)
    beams = [(0.03, 16, 0.85), (0.12, 9, 0.60), (0.22, 26, 0.55),
             (0.34, 7, 0.45), (0.43, 18, 0.36), (0.55, 11, 0.28)]
    for t0, wpx, amp in beams:
        ox, oy = W * t0, -0.25 * H
        dx = xx - ox
        dy = yy - oy
        along = dx * dirv[0] + dy * dirv[1]
        perp_d = np.abs(dx * perp[0] + dy * perp[1])
        band = np.exp(-(perp_d / wpx) ** 2) * np.exp(-np.maximum(along, 0) / (H * 0.75))
        band *= (along > 0)
        acc += band.astype(np.float32) * amp
    # 空气里亮、点云亮处少加一点（避免糊掉叶隙）
    atten = (1.0 - np.clip(lum * 1.15, 0, 0.85))
    acc = acc * atten * amount
    warm = np.array([1.0, 0.94, 0.80], dtype=np.float32)
    return np.clip(img + acc[..., None] * warm * 0.13, 0, 1)


def bloom(img, amount=0.30, thresh=0.80):
    lum = img @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
    w = np.clip((lum - thresh) / (1 - thresh), 0, 1)[..., None]
    bright = img * w
    im = Image.fromarray((np.clip(bright, 0, 1) * 255).astype(np.uint8))
    b = im.filter(ImageFilter.GaussianBlur(9))
    b2 = im.filter(ImageFilter.GaussianBlur(26))
    g = np.asarray(b, dtype=np.float32) / 255.0 * 0.7 + np.asarray(b2, dtype=np.float32) / 255.0 * 0.3
    return np.clip(img + g * amount, 0, 1)


def finish(img, seed=0):
    H, W = img.shape[:2]
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    r = np.sqrt(((xx - W / 2) / (W / 2)) ** 2 + ((yy - H / 2) / (H / 2)) ** 2)
    vig = 1.0 - 0.30 * np.clip((r - 0.55) / 0.75, 0, 1) ** 1.6
    rng = np.random.default_rng(seed)
    grain = (rng.random((H, W, 1)).astype(np.float32) - 0.5) * 0.018
    out = np.clip(img * vig[..., None] + grain, 0, 1)
    return out


CAMS = [
    # name, forward N, yaw offset, pitch
    ("A", 2.0, +4, 0.9),
    ("B", 3.0, +8, 4.0),
    ("C", 4.0, +4, 4.0),
]
FOVS = [45.0, 36.9]

cache = {}
for name, N, dyaw, pitch in CAMS:
    eye = BASE_EYE + fwd_h * N
    for fov in FOVS:
        img, depth, dirs = render(eye, sc["yaw"] + dyaw, pitch, fov)
        cache[(name, fov)] = (img, depth, dirs)
        print("rendered", name, fov, "hit", float(np.isfinite(depth).mean()) * 100)

# 构图对照（G1 pale + fog + rays + bloom + finish）
tiles = []
for name, N, dyaw, pitch in CAMS:
    for fov in FOVS:
        img, depth, dirs = cache[(name, fov)]
        key = "pale"
        c = np.where(np.isfinite(depth)[..., None], aerial(img, depth, key), sky(dirs, key))
        c = rays(c, img.shape[1], img.shape[0], amount=0.8)
        c = bloom(c, amount=0.22)
        c = grade(c, key)
        c = finish(c)
        im = Image.fromarray((np.clip(c, 0, 1) * 255).astype(np.uint8))
        p = os.path.join(OUT, f"comp_{name}_fov{int(fov)}.png")
        im.save(p)
        tiles.append((f"{name}_fov{int(fov)}", im))
        print("comp", p)

# 3×2 拼图
W, H = tiles[0][1].size
sheet = Image.new("RGB", (W * 2 + 8, H * 3 + 16), (8, 8, 10))
for i, (label, im) in enumerate(tiles):
    sheet.paste(im, ((i % 2) * (W + 8), (i // 2) * (H + 8)))
sheet.save(os.path.join(OUT, "comp_sheet.png"))
print("sheet ->", os.path.join(OUT, "comp_sheet.png"))

# 调色方向对照：用 A 机位 fov45，三档 grade × rays on/off
name, fov = "A", 45.0
img, depth, dirs = cache[(name, fov)]
looks = []
for key in ("pale", "dusk", "day"):
    for rays_on in (0, 1):
        c = np.where(np.isfinite(depth)[..., None], aerial(img, depth, key), sky(dirs, key))
        if rays_on:
            c = rays(c, img.shape[1], img.shape[0], amount=1.0)
        c = bloom(c, amount=0.24 if key != "pale" else 0.20)
        c = grade(c, key)
        c = finish(c)
        im = Image.fromarray((np.clip(c, 0, 1) * 255).astype(np.uint8))
        p = os.path.join(OUT, f"look_{key}_rays{rays_on}.png")
        im.save(p)
        looks.append((f"{key}_rays{rays_on}", im))
        print("look", p)

W, H = looks[0][1].size
sheet = Image.new("RGB", (W * 2 + 8, H * 3 + 16), (8, 8, 10))
for i, (label, im) in enumerate(looks):
    sheet.paste(im, ((i % 2) * (W + 8), (i // 2) * (H + 8)))
sheet.save(os.path.join(OUT, "look_sheet.png"))
print("sheet ->", os.path.join(OUT, "look_sheet.png"))


# ---- 三组候选（机位 × fov × 调色），rays on/off 各一列 ----
COMBOS = [
    ("C1 A45 paledusk", "A", 45.0, "paledusk"),
    ("C2 A37 dusk", "A", 36.9, "dusk"),
    ("C3 B45 day", "B", 45.0, "day"),
]
tiles = []
for label, cam, fov, key in COMBOS:
    img, depth, dirs = cache[(cam, fov)]
    for rays_on in (0, 1):
        c = np.where(np.isfinite(depth)[..., None], aerial(img, depth, key), sky(dirs, key))
        if rays_on:
            c = rays(c, img.shape[1], img.shape[0], amount=1.0)
        c = bloom(c, amount=0.22)
        c = grade(c, key)
        c = finish(c)
        im = Image.fromarray((np.clip(c, 0, 1) * 255).astype(np.uint8))
        im.save(os.path.join(OUT, f"combo_{len(tiles)//2}_{'rays' if rays_on else 'norays'}.png"))
        tiles.append((label, rays_on, im))
        print("combo", label, "rays", rays_on)

W, H = tiles[0][2].size
sheet = Image.new("RGB", (W * 2 + 8, H * 3 + 16), (8, 8, 10))
for i, (label, rays_on, im) in enumerate(tiles):
    sheet.paste(im, ((i % 2) * (W + 8), (i // 2) * (H + 8)))
sheet.save(os.path.join(OUT, "candidates_sheet.png"))
print("sheet ->", os.path.join(OUT, "candidates_sheet.png"))

# 视频参考帧（竖屏整幅，缩到同高）
vid = Image.open(os.path.join(BASE, "_work", "video", "frame065.jpg")).convert("RGB")
vh = H
vw = int(vid.size[0] * vh / vid.size[1])
vid_r = vid.resize((vw, vh))
c1 = tiles[2][2]  # C1 rays
cmp_im = Image.new("RGB", (W + 8 + vw, H), (8, 8, 10))
cmp_im.paste(c1, (0, 0))
cmp_im.paste(vid_r, (W + 8, 0))
cmp_im.save(os.path.join(OUT, "compare_video.png"))
print("compare ->", os.path.join(OUT, "compare_video.png"))
