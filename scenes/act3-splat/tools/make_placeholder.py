"""生成第三幕手机屏幕的占位照片（第二幕夜市面碗的"拍立得"风格）。
真正的照片后续由第二幕相机页面提供；这里只保证屏上有可读的构图。
输出：scenes/act3-splat/media/photo-placeholder.jpg（620×1330，9:19.5）
"""
import math
import os
import random

from PIL import Image, ImageDraw, ImageFilter, ImageEnhance

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(BASE, "media")
os.makedirs(OUT, exist_ok=True)
W, H = 620, 1330
random.seed(20261112)

img = Image.new("RGB", (W, H), (18, 12, 10))
px = img.load()
# 背景：上暖橙（摊位灯串）→ 下暗棕（桌面）
for y in range(H):
    t = y / H
    if t < 0.55:
        k = t / 0.55
        r = int(96 - 40 * k); g = int(52 - 26 * k); b = int(34 - 16 * k)
    else:
        k = (t - 0.55) / 0.45
        r = int(56 - 26 * k); g = int(26 - 12 * k); b = int(16 - 8 * k)
    for x in range(W):
        px[x, y] = (r, g, b)

# 背景散景（灯串光斑）
bokeh = Image.new("RGB", (W, H), (0, 0, 0))
bd = ImageDraw.Draw(bokeh)
for _ in range(46):
    x = random.uniform(-40, W + 40)
    y = random.uniform(-20, H * 0.62)
    r = random.uniform(10, 42)
    warm = random.choice([(255, 196, 120), (255, 158, 80), (255, 226, 168), (190, 210, 255)])
    a = random.uniform(0.05, 0.16)
    for k in range(6):
        rr = r * (1 - k / 8)
        c = tuple(int(v * a * (k + 1) / 6) for v in warm)
        bd.ellipse([x - rr, y - rr * 0.9, x + rr, y + rr * 0.9], fill=c)
bokeh = bokeh.filter(ImageFilter.GaussianBlur(9))
img = Image.blend(img, Image.new("RGB", (W, H), (0, 0, 0)), 0.0)
img = Image.composite(img, Image.new("RGB", (W, H), (0, 0, 0)), Image.new("L", (W, H), 255))
px_b = bokeh.load()
img_a = img.load()
for y in range(H):
    for x in range(W):
        r, g, b = img_a[x, y]
        br, bg, bb = px_b[x, y]
        img_a[x, y] = (min(255, r + br), min(255, g + bg), min(255, b + bb))

d = ImageDraw.Draw(img)
# 桌面反光
d.ellipse([-160, H * 0.55, W + 160, H * 1.10], fill=(70, 38, 24))
# 碗（白瓷，略带暖反光）
cx, cy = W * 0.5, H * 0.52
bw, bh = W * 0.86, H * 0.315
d.ellipse([cx - bw / 2, cy - bh / 2, cx + bw / 2, cy + bh / 2], fill=(226, 214, 196))
d.ellipse([cx - bw / 2, cy - bh / 2, cx + bw / 2, cy + bh / 2 - 16], fill=(244, 236, 222))
# 汤
sw, sh = bw * 0.82, bh * 0.70
d.ellipse([cx - sw / 2, cy - sh / 2, cx + sw / 2, cy + sh / 2], fill=(126, 58, 30))
d.ellipse([cx - sw / 2 + 6, cy - sh / 2 + 4, cx + sw / 2 - 6, cy + sh / 2 - 10], fill=(150, 74, 38))
# 面条（几段弧线）
for i in range(26):
    x0 = cx + random.uniform(-sw * 0.45, sw * 0.45)
    y0 = cy + random.uniform(-sh * 0.38, sh * 0.38)
    ln = random.uniform(18, 54)
    ang = random.uniform(-math.pi, math.pi)
    col = random.choice([(236, 196, 118), (224, 180, 96), (245, 210, 140), (208, 160, 84)])
    d.arc([x0 - ln, y0 - ln * 0.6, x0 + ln, y0 + ln * 0.6],
          math.degrees(ang), math.degrees(ang) + random.uniform(70, 160), fill=col, width=random.randint(4, 7))
# 配料：葱花/肉片/辣油
for _ in range(160):
    a = random.uniform(0, math.tau)
    rr = random.uniform(0, 1)
    x = cx + math.cos(a) * rr * sw * 0.42
    y = cy + math.sin(a) * rr * sh * 0.40
    c = random.choice([(62, 120, 48), (86, 150, 62), (196, 108, 52), (232, 130, 60), (250, 240, 220)])
    s = random.uniform(2.2, 5.0)
    d.ellipse([x - s, y - s, x + s, y + s], fill=c)
# 高光
d.ellipse([cx - sw * 0.34, cy - sh * 0.34, cx - sw * 0.02, cy - sh * 0.05], fill=(196, 120, 62))
d.ellipse([cx - sw * 0.28, cy - sh * 0.30, cx - sw * 0.10, cy - sh * 0.12], fill=(232, 170, 100))
# 蒸汽
steam = Image.new("RGBA", (W, H), (0, 0, 0, 0))
sd = ImageDraw.Draw(steam)
for i in range(5):
    x = cx + random.uniform(-W * 0.16, W * 0.16)
    y0 = cy - bh * 0.55
    for k in range(26):
        yy = y0 - k * random.uniform(7, 12)
        xx = x + math.sin(k * 0.5 + i) * 10
        rr = random.uniform(10, 26)
        sd.ellipse([xx - rr, yy - rr, xx + rr, yy + rr], fill=(255, 250, 240, 5))
steam = steam.filter(ImageFilter.GaussianBlur(12))
img = Image.alpha_composite(img.convert("RGBA"), steam).convert("RGB")
# 整体轻微柔焦 + 暖色 + 暗角
img = img.filter(ImageFilter.GaussianBlur(2.2))
img = ImageEnhance.Color(img).enhance(1.08)
img = ImageEnhance.Contrast(img).enhance(1.04)
img = ImageEnhance.Brightness(img).enhance(1.13)
vig = Image.new("L", (W, H), 0)
vd = ImageDraw.Draw(vig)
vd.ellipse([-W * 0.25, -H * 0.18, W * 1.25, H * 1.18], fill=255)
vig = vig.filter(ImageFilter.GaussianBlur(120))
black = Image.new("RGB", (W, H), (8, 5, 4))
img = Image.composite(img, black, vig)
img.save(os.path.join(OUT, "photo-placeholder.jpg"), quality=88)
print("->", os.path.join(OUT, "photo-placeholder.jpg"), img.size)


