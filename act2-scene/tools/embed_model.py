"""把任意网格模型转换为"与场景光照一致"的粒子点云。

用法:
    python embed_model.py model.obj --albedo 0.62,0.60,0.58 --density 1200 \
        --translate 0,0.55,2.2 --scale 1.0 --out model_particles.bin

输出: 16 字节/点 (xyz f32x3 | rgb u8x3 | size u8)，与场景点云格式一致，
      可直接叠加进 points.bin 或用 demo_fused.html 的方式单独绘制。
"""
import sys, os, math, json, argparse
import numpy as np

# ---------- 光照基准 ----------
DEFAULT_RIG = os.path.join(os.path.dirname(os.path.abspath(__file__)), "light_rig.json")
RIG = json.load(open(DEFAULT_RIG))
AMB = np.array(RIG["ambient"]["colour"])
KEY_C = np.array(RIG["key"]["colour"]); KEY_D = np.array(RIG["key"]["direction"]); KEY_I = RIG["key"]["intensity"]
SGN_C = np.array(RIG["sign"]["colour"]); SGN_D = np.array(RIG["sign"]["direction"]); SGN_I = RIG["sign"]["intensity"]
UP = np.array(RIG["up"])
LO, HI = 0.0004, 0.12


def load_obj(path):
    V, N, F = [], [], []
    with open(path, "r", errors="ignore") as f:
        for line in f:
            p = line.split()
            if not p: continue
            if p[0] == "v": V.append([float(x) for x in p[1:4]])
            elif p[0] == "vn": N.append([float(x) for x in p[1:4]])
            elif p[0] == "f":
                idx = []
                for tok in p[1:]:
                    a = tok.split("/")
                    vi = int(a[0]) - 1
                    ni = int(a[2]) - 1 if len(a) > 2 and a[2] else -1
                    idx.append((vi, ni))
                for k in range(1, len(idx) - 1):
                    F.append([idx[0], idx[k], idx[k + 1]])
    return np.array(V, np.float64), (np.array(N, np.float64) if N else None), F


def load_ply(path):
    with open(path, "rb") as f:
        hb = b""
        while True:
            ln = f.readline(); hb += ln
            if ln.strip() == b"end_header": break
        names, types, cnt = [], [], 0
        for ln in hb.decode("ascii", "ignore").splitlines():
            p = ln.split()
            if not p: continue
            if p[0] == "element": cnt = int(p[2])
            elif p[0] == "property": types.append(p[1]); names.append(p[2])
        fm = {"float": "<f4", "double": "<f8", "uchar": "u1", "int": "<i4"}
        if not names:
            raise SystemExit("PLY 头部解析失败")
        dt = np.dtype([(n, fm[t]) for t, n in zip(types, names)])
        raw = np.frombuffer(f.read(dt.itemsize * cnt), dtype=dt)
        V = np.stack([raw["x"], raw["y"], raw["z"]], 1).astype(np.float64)
        F = []
        if "vertex_indices" in dt.names or "vertex_index" in dt.names:
            key = "vertex_indices" if "vertex_indices" in dt.names else "vertex_index"
            for fi in raw[key]:
                arr = np.asarray(fi).ravel().tolist()
                for k in range(1, len(arr) - 1):
                    F.append([(arr[0], -1), (arr[k], -1), (arr[k + 1], -1)])
        return V, None, F


def sample_surface(V, Nv, F, density):
    Vf = V
    tris = np.array(F, np.int64) if len(F) else None
    if tris is None or len(tris) == 0:
        raise SystemExit("模型没有面，无法表面采样（点云请直接使用）")
    vi = np.array([[t[0][0], t[1][0], t[2][0]] for t in F], np.int64)
    ni = np.array([[t[0][1], t[1][1], t[2][1]] for t in F], np.int64)
    A = Vf[vi[:, 0]]; B = Vf[vi[:, 1]]; C = Vf[vi[:, 2]]
    area = 0.5 * np.linalg.norm(np.cross(B - A, C - A), axis=1)
    total = area.sum()
    n = max(1000, int(total * density))
    print(f"surface area {total:.3f} m2 -> {n} particles")
    # area-weighted triangle choice
    p = area / total
    pick = np.random.default_rng(3).choice(len(area), size=n, p=p)
    r1 = np.sqrt(np.random.default_rng(4).random(n))
    r2 = np.random.default_rng(5).random(n)
    pts = (1 - r1)[:, None] * A[pick] + (r1 * (1 - r2))[:, None] * B[pick] + (r1 * r2)[:, None] * C[pick]
    # normals: averaged vertex normals or geometric
    if Nv is not None and len(Nv) == len(Vf) and ni.min() >= 0:
        nrm = (1 - r1)[:, None] * Nv[ni[pick, 0]] + (r1 * (1 - r2))[:, None] * Nv[ni[pick, 1]] + (r1 * r2)[:, None] * Nv[ni[pick, 2]]
        ln = np.linalg.norm(nrm, axis=1, keepdims=True); nrm = nrm / np.maximum(ln, 1e-9)
    else:
        gn = np.cross(B[pick] - A[pick], C[pick] - A[pick])
        nrm = gn / np.maximum(np.linalg.norm(gn, axis=1, keepdims=True), 1e-9)
    return pts, nrm


def shade(pts, nrm, albedo, view_dir):
    key = np.maximum(-(nrm @ KEY_D), 0.0)[:, None]
    sgn = np.maximum(-(nrm @ SGN_D), 0.0)[:, None]
    rim = np.power(1.0 - np.maximum(-(nrm @ view_dir), 0.0), 3.0)[:, None] * 0.35
    lit = AMB[None, :] + KEY_C[None, :] * key * KEY_I + SGN_C[None, :] * sgn * SGN_I + SGN_C[None, :] * rim
    return np.clip(albedo[None, :] * lit, 0, 1)


def write_bin(path, pts, cols, sizes):
    t = (np.log(np.clip(sizes, LO, HI)) - math.log(LO)) / (math.log(HI) - math.log(LO))
    sb = np.clip(np.rint(t * 254) + 1, 1, 255).astype(np.uint8)
    rec = np.empty(len(pts), dtype=np.dtype([("xyz", "<f4", 3), ("rgb", "u1", 3), ("s", "u1")]))
    rec["xyz"] = pts.astype(np.float32)
    rec["rgb"] = (np.clip(cols, 0, 1) * 255).astype(np.uint8)
    rec["s"] = sb
    open(path, "wb").write(rec.tobytes())
    print(f"wrote {path}: {len(pts)} particles, {os.path.getsize(path)/1e6:.2f} MB")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("model")
    ap.add_argument("--albedo", default="0.62,0.60,0.58")
    ap.add_argument("--density", type=float, default=1200, help="particles per m²")
    ap.add_argument("--translate", default="0,0,0")
    ap.add_argument("--scale", type=float, default=1.0)
    ap.add_argument("--size", type=float, default=0.035, help="particle world size (m)")
    ap.add_argument("--view", default="0,0,1", help="view direction used for the rim term")
    ap.add_argument("--out", default="model_particles.bin")
    a = ap.parse_args()

    ext = os.path.splitext(a.model)[1].lower()
    V, Nv, F = load_obj(a.model) if ext == ".obj" else load_ply(a.model)
    V = V * a.scale + np.array([float(x) for x in a.translate.split(",")])
    pts, nrm = sample_surface(V, Nv, F, a.density)
    albedo = np.array([float(x) for x in a.albedo.split(",")])
    vd = np.array([float(x) for x in a.view.split(",")]); vd /= np.linalg.norm(vd)
    cols = shade(pts, nrm, albedo, vd)
    write_bin(a.out, pts, cols, np.full(len(pts), a.size))
    print(f"mean colour {np.round(cols.mean(0)*255,0)}  (ambient-only floor is ~{np.round(AMB*255,0)})")


if __name__ == "__main__":
    main()
