"""Render an equirectangular environment panorama from the demo cube's position.
   Convention (must match the shader):
     u = 0.5 + atan2(d·ew, d·eu) / (2π)
     v = 0.5 - asin(d·up) / π        (v=0 top)
   Output: PNG + base64 text for embedding.
"""
import sys, os, math, base64, zlib, struct
import numpy as np
sys.stdout.reconfigure(encoding="utf-8")
z = np.load(r"E:\scene2\work\preview\v11c_boxes.npz")
X = z["X"].astype(np.float64); C = z["C"].astype(np.float32)
pl = np.load(r"E:\scene2\work\ground_plane.npy"); n, d = pl[:3], pl[3]
UP = n / np.linalg.norm(n)
eu = np.array([1.0, 0, 0]); eu = eu - UP * (eu @ UP); eu /= np.linalg.norm(eu)
ew = np.cross(UP, eu)
fw0 = np.array([0.7730, -0.0746, 0.6300]); fw0 /= np.linalg.norm(fw0)
HOME = np.array([2.7435, 0.1755, -0.7006])
# 与 JS 的 cubeCentre 一致：高度 0.32 m
C0 = HOME + UP * (0.32 - 1.05) + fw0 * 2.2
hNow = C0 @ UP + d
CUBE = C0 + UP * (0.32 - hNow)
print("cube centre", np.round(CUBE, 3), " height", round(float(CUBE @ UP + d), 3))

W, H = 1024, 512
rad = X - CUBE
r = np.linalg.norm(rad, axis=1)
m = r > 0.35
rad = rad[m] / r[m][:, None]
col = C[m]
r = r[m]
dd = rad @ eu
de = rad @ ew
du = rad @ UP
u = 0.5 + np.arctan2(de, dd) / (2 * math.pi)
v = np.clip(0.5 - np.arcsin(np.clip(du, -1, 1)) / math.pi, 0, 1)
ui = np.clip((u * W).astype(int), 0, W - 1)
vi = np.clip((v * H).astype(int), 0, H - 1)
print("projected", len(ui))

buf = np.zeros((H * W, 3), np.float32)
cnt = np.zeros(H * W, np.float32)
np.add.at(buf, vi * W + ui, col)
np.add.at(cnt, vi * W + ui, 1.0)
hit = cnt > 0
buf[hit] /= cnt[hit][:, None]
img = buf.reshape(H, W, 3)

# 补洞：3 次膨胀
for _ in range(6):
    hole = cnt.reshape(H, W) == 0
    if not hole.any(): break
    acc = np.zeros_like(img); cc = np.zeros((H, W), np.float32)
    for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        sh = np.roll(np.roll(img, dy, 0), dx, 1)
        shc = np.roll(np.roll(~hole, dy, 0), dx, 1)
        acc += np.where(shc[..., None], sh, 0); cc += shc
    f = hole & (cc > 0)
    if not f.any(): break
    img[f] = acc[f] / cc[f][:, None]
    cnt.reshape(H, W)[f] = 1

img = np.clip(img * 1.0, 0, 1)
rgb = (img * 255).astype(np.uint8)
rb = b"".join(b"\x00" + rgb[y].tobytes() for y in range(H))
def ck(t_, dd_): return struct.pack(">I", len(dd_)) + t_ + dd_ + struct.pack(">I", zlib.crc32(t_ + dd_) & 0xffffffff)
png = (b"\x89PNG\r\n\x1a\n" + ck(b"IHDR", struct.pack(">IIBBBBB", W, H, 8, 2, 0, 0, 0))
       + ck(b"IDAT", zlib.compress(rb, 9)) + ck(b"IEND", b""))
p = r"E:\scene2\deliver\method\envmap.png"
open(p, "wb").write(png)
print("envmap.png", round(len(png) / 1024, 1), "KB")
print("coverage", round(float((cnt > 0).mean()) * 100, 1), "%")
b64 = base64.b64encode(png).decode("ascii")
open(r"E:\scene2\deliver\method\envmap.b64.txt", "w").write(b64)
print("base64 len", len(b64))
