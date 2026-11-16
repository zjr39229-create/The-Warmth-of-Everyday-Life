"""离线白底侧视/前视预览：确认车剪影（前低后高 / 侧窗带 / 轮拱 / 车顶收窄）。"""
import numpy as np
from PIL import Image, ImageDraw

d = open('data/prop_vehicle.bin', 'rb').read()
n = len(d) // 16
a = np.frombuffer(d, dtype=np.uint8).reshape(n, 16)
P = a[:, :12].view('<f4').reshape(n, 3).astype(float)
C = a[:, 12:15].astype(float) / 255.0

W, H = 1100, 520
img = Image.new('RGB', (W, H), (250, 250, 250))
dr = ImageDraw.Draw(img)

def render(axis_u, axis_v, label, ox=0):
    u = P[:, axis_u]; v = P[:, axis_v]
    u0, u1 = u.min(), u.max(); v0, v1 = v.min(), v.max()
    s = min((W * 0.42) / (u1 - u0), (H * 0.7) / (v1 - v0))
    px = ox + 120 + (u - u0) * s
    py = H - 80 - (v - v0) * s
    for i in range(n):
        c = (int(np.clip(C[i, 0] * 255, 0, 255)), int(np.clip(C[i, 1] * 255, 0, 255)), int(np.clip(C[i, 2] * 255, 0, 255)))
        dr.ellipse([px[i] - 2.2, py[i] - 2.2, px[i] + 2.2, py[i] + 2.2], fill=c)
    dr.text((ox + 30, 20), label, fill=(20, 20, 20))

render(0, 2, 'SIDE (x-z): front-low / rear-high, window band, arches', 0)
render(1, 2, 'FRONT (y-z)', W // 2)
img.save('shots/u17/van-preview.png')
print('ok', 'bbox', P.min(0), P.max(0))
