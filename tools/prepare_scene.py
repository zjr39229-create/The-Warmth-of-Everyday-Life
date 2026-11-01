"""Convert SHARP PLY outputs into compact web point-cloud binaries.

Usage:
  python prepare_scene.py <id> <ply> <image> <out_dir>
Writes <id>.bin + <id>.json and a preview PNG in build/previews.
Binary layout (little endian, per point, 24 bytes):
  pos    f32 x3   (world space: x, -y, -z)
  color  u8  x3   (sRGB)
  scale  u8  x3   (normalized log-scale, decoded exp(-8..0.6))
  rot    i8  x4   (w,x,y,z -> -1..1)
  opacity u8
  seed    u8
Header (JSON metadata) is written separately.
"""
import json
import os
import struct
import sys

import numpy as np
from PIL import Image

POINTS = 300000
LOG_MIN, LOG_MAX = -8.0, 0.6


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
        tmap = {"float": "f4", "uint": "u4", "int": "i4", "uchar": "u1",
                "double": "f8", "short": "i2", "ushort": "u2"}
        out = {}
        for e in elems:
            dtype = np.dtype([(name, tmap[t]) for t, name in e["props"]])
            data = np.frombuffer(f.read(dtype.itemsize * e["count"]), dtype)
            out[e["name"]] = data
    return out


def main():
    scene_id, ply_path, image_path, out_dir = sys.argv[1:5]
    os.makedirs(out_dir, exist_ok=True)
    os.makedirs(r"C:\DSH\design\build\previews", exist_ok=True)
    d = load_ply(ply_path)
    v = d["vertex"]
    xyz = np.stack([v["x"], v["y"], v["z"]], 1).astype(np.float64)
    fdc = np.stack([v["f_dc_0"], v["f_dc_1"], v["f_dc_2"]], 1).astype(np.float64)
    rgb = np.clip(0.5 + 0.28209479177387814 * fdc, 0, 1)
    opacity = 1.0 / (1.0 + np.exp(-v["opacity"].astype(np.float64)))
    logscale = np.stack([v["scale_0"], v["scale_1"], v["scale_2"]], 1).astype(np.float64)
    rot = np.stack([v["rot_0"], v["rot_1"], v["rot_2"], v["rot_3"]], 1).astype(np.float64)
    intr = d["intrinsic"].astype(np.float64).reshape(3, 3)
    fx, fy, cx, cy = intr[0, 0], intr[1, 1], intr[0, 2], intr[1, 2]
    w, h = d["image_size"].astype(int).reshape(2)
    print(f"[{scene_id}] {len(xyz)} gaussians, intr fx={fx:.1f} fy={fy:.1f} c=({cx},{cy}) size={w}x{h}")

    z = xyz[:, 2]
    valid = (z > 0.2) & (opacity > 0.30)
    px = np.rint(fx * xyz[:, 0] / np.maximum(z, 1e-6) + cx).astype(np.int64)
    py = np.rint(fy * xyz[:, 1] / np.maximum(z, 1e-6) + cy).astype(np.int64)
    valid &= (px >= 0) & (px < w) & (py >= 0) & (py < h)
    idx = np.nonzero(valid)[0]
    px, py = px[idx], py[idx]
    cell = py * w + px
    # keep the most opaque gaussian per pixel cell, so the 2D state reads cleanly
    order = np.lexsort((-opacity[idx], cell))
    cell_sorted = cell[order]
    first = np.ones(len(cell_sorted), dtype=bool)
    first[1:] = cell_sorted[1:] != cell_sorted[:-1]
    uniq = order[first]
    cells = cell[uniq]
    print(f"  unique covered pixels: {len(uniq)}")

    rng = np.random.default_rng(20261020 + sum(ord(c) for c in scene_id))
    if len(uniq) > POINTS:
        pick = rng.choice(len(uniq), POINTS, replace=False)
        uniq = uniq[pick]
    sel = idx[uniq]
    # painter's order: far gaussians first, so the nearest ink grain lands on top
    sel = sel[np.argsort(-xyz[sel, 2])]
    n = len(sel)
    print(f"  selected {n} points")

    p = xyz[sel].copy()
    pos = np.stack([p[:, 0], -p[:, 1], -p[:, 2]], 1).astype(np.float32)
    col = np.rint(rgb[sel] * 255).clip(0, 255).astype(np.uint8)
    ls = np.clip((logscale[sel] - LOG_MIN) / (LOG_MAX - LOG_MIN), 0, 1)
    sc = np.rint(ls * 255).clip(0, 255).astype(np.uint8)
    r = rot[sel] / np.maximum(np.linalg.norm(rot[sel], axis=1, keepdims=True), 1e-6)
    # camera-space -> world (x, -y, -z): conjugate by a 180deg rotation about X
    r = np.stack([r[:, 0], r[:, 1], -r[:, 2], -r[:, 3]], 1)
    rr = np.rint(np.clip(r, -1, 1) * 127).clip(-127, 127).astype(np.int8)
    op = np.rint(opacity[sel] * 255).clip(0, 255).astype(np.uint8)
    seed = rng.integers(0, 255, n, dtype=np.uint8)

    out = np.zeros(n, dtype=np.dtype([
        ("px", "<f4"), ("py", "<f4"), ("pz", "<f4"),
        ("r", "u1"), ("g", "u1"), ("b", "u1"),
        ("s0", "u1"), ("s1", "u1"), ("s2", "u1"),
        ("q0", "i1"), ("q1", "i1"), ("q2", "i1"), ("q3", "i1"),
        ("op", "u1"), ("seed", "u1"),
    ]))
    out["px"], out["py"], out["pz"] = pos[:, 0], pos[:, 1], pos[:, 2]
    out["r"], out["g"], out["b"] = col[:, 0], col[:, 1], col[:, 2]
    out["s0"], out["s1"], out["s2"] = sc[:, 0], sc[:, 1], sc[:, 2]
    out["q0"], out["q1"], out["q2"], out["q3"] = rr[:, 0], rr[:, 1], rr[:, 2], rr[:, 3]
    out["op"], out["seed"] = op, seed

    bin_path = os.path.join(out_dir, scene_id + ".bin")
    out.tofile(bin_path)

    meta = {
        "id": scene_id,
        "count": int(n),
        "intrinsics": {"fx": float(fx), "fy": float(fy), "cx": float(cx), "cy": float(cy)},
        "imageSize": [int(w), int(h)],
        "fovY": float(2 * np.degrees(np.arctan(h / (2 * fy)))),
        "fovX": float(2 * np.degrees(np.arctan(w / (2 * fx)))),
        "bounds": {
            "min": [float(pos[:, 0].min()), float(pos[:, 1].min()), float(pos[:, 2].min())],
            "max": [float(pos[:, 0].max()), float(pos[:, 1].max()), float(pos[:, 2].max())],
        },
        "logScaleRange": [LOG_MIN, LOG_MAX],
        "source": os.path.basename(ply_path),
        "image": os.path.basename(image_path),
    }
    with open(os.path.join(out_dir, scene_id + ".json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False, indent=2)

    # preview: project the chosen points and splat as 2px squares
    img = Image.new("RGB", (w, h), (10, 9, 8))
    pix = img.load()
    pv = np.stack([
        fx * (out["px"] / -out["pz"]) + cx,
        fy * (-out["py"] / -out["pz"]) + cy,
    ], 1)
    for (xx, yy), (r0, g0, b0) in zip(pv, out[["r", "g", "b"]]):
        xi, yi = int(xx), int(yy)
        if 0 <= xi < w and 0 <= yi < h:
            pix[xi, yi] = (int(r0), int(g0), int(b0))
            if xi + 1 < w:
                pix[xi + 1, yi] = (int(r0), int(g0), int(b0))
            if yi + 1 < h:
                pix[xi, yi + 1] = (int(r0), int(g0), int(b0))
    img.save(rf"C:\DSH\design\build\previews\{scene_id}.png")
    print(f"  wrote {bin_path} ({os.path.getsize(bin_path)/1e6:.2f} MB)")


if __name__ == "__main__":
    main()
