import struct, numpy as np, sys, os, glob
from PIL import Image, ImageDraw
sys.stdout.reconfigure(encoding="utf-8")

def load_ply(path):
    with open(path, "rb") as f:
        header = b""
        while True:
            line = f.readline()
            header += line
            if line.strip() == b"end_header":
                break
        htxt = header.decode("ascii")
        elems = []
        cur = None
        for line in htxt.splitlines():
            parts = line.split()
            if not parts:
                continue
            if parts[0] == "element":
                cur = {"name": parts[1], "count": int(parts[2]), "props": []}
                elems.append(cur)
            elif parts[0] == "property" and cur is not None:
                cur["props"].append((parts[1], parts[2]))
        tmap = {"float": "f4", "uint": "u4", "int": "i4", "uchar": "u1", "double": "f8", "short": "i2", "ushort": "u2"}
        out = {}
        for e in elems:
            dtype = np.dtype([(name, tmap[t]) for t, name in e["props"]])
            data = np.frombuffer(f.read(dtype.itemsize * e["count"]), dtype=dtype)
            out[e["name"]] = data
    return out

path = sys.argv[1]
outpath = sys.argv[2]
d = load_ply(path)
v = d["vertex"]
xyz = np.stack([v["x"], v["y"], v["z"]], 1).astype(np.float64)
fdc = np.stack([v["f_dc_0"], v["f_dc_1"], v["f_dc_2"]], 1).astype(np.float64)
rgb = np.clip(0.5 + 0.28209479177387814 * fdc, 0, 1)
op = 1 / (1 + np.exp(-v["opacity"].astype(np.float64)))
C0 = 0.28209479177387814
intr = d["intrinsic"].astype(np.float64).reshape(3, 3)
fx, fy, cx, cy = intr[0, 0], intr[1, 1], intr[0, 2], intr[1, 2]
w, h = d["image_size"].astype(int).reshape(2)
print("intr", fx, fy, cx, cy, "size", w, h, "op>0.5", (op > 0.5).mean())
print("rgb mean", rgb.mean(0), "z percentiles", np.percentile(xyz[:, 2], [1, 5, 50, 95, 99]))
z = xyz[:, 2]
mask = (z > 0.05) & (op > 0.35)
p = xyz[mask]
c = rgb[mask]
o = op[mask]
px = fx * p[:, 0] / p[:, 2] + cx
py = fy * p[:, 1] / p[:, 2] + cy
m2 = (px >= 0) & (px < w) & (py >= 0) & (py < h)
px, py, c, pz = px[m2], py[m2], c[m2], p[:, 2][m2]
print("points in frame", len(px))
order = np.argsort(-pz)  # far first
img = Image.new("RGB", (w, h), (8, 8, 10))
dr = ImageDraw.Draw(img)
step = max(1, len(px) // 700000)
for i in order[::step]:
    x, y = px[i], py[i]
    r = 1
    dr.rectangle([x-r, y-r, x+r, y+r], fill=tuple((c[i]*255).astype(int)))
img.save(outpath)
print("saved", outpath)
