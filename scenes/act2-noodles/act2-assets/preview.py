"""preview.py —— 离线点云预览器（不打开浏览器就能看"点云化之后长什么样"）

用法
----
    python preview.py --layout layout.json --out shot.png
    python preview.py --layout layout.json --pitch -51 --caps 9 16 --out compare.png

它按 index.html 的真实公式渲染：
  点径  = clamp(focal * worldSize * 3 / z, 1, dotcap) * sizeMul * dpr
  深度  = 视深线性映射，z-buffer，不透明方块，无混合
  投影  = 屏幕空间自算（focal = H/2 / tan(fov/2)），不用投影矩阵
  光照  = 与网页同一套 RIG（ambient / key / sign），再做 col/(col+0.55) 压缩

依赖：numpy + Pillow。

输入
----
layout.json：
{
  "scene": "D:/.../act2-scene/assets/points.bin",   // 可选，.bin 16B/点
  "maxdist": 9.0,                                    // 场景点裁剪半径
  "eye":  [2.7435, 0.1755, -0.7006],                 // 可选，默认取 light_rig.seat_eye
  "yaw":  50.6,
  "fov":  50.0,
  "props": [
    {"mesh": "obj/T01_FoldingTable.obj", "at": [3.165,1.176,-0.223], "yaw": 0,
     "spacing": 0.003, "shade": true, "albedo_mul": 0.55},
    {"ply":  "samples/B01_NoodleBowl.ply", "at": [3.065,1.176,-0.370], "yaw": 0, "spec": 1.0}
  ]
}

  at      = 资产局部原点（底面中心）在世界里的位置
  spacing = 从 OBJ 采样时的间距（米）；给 PLY 则忽略
  shade   = 是否用 RIG 打光（OBJ 需要；PLY 若不 shade 则用自带颜色）
  spec    = 假高光强度（Blinn-Phong，0 = 关）
  albedo_mul = 反照率整体缩放（压暗用）
"""
import json, math, os, sys, time, argparse
import numpy as np
from PIL import Image, ImageDraw, ImageFont

# ---------- 场景光照（与 index.html 的 RIG 一致）----------
AMB = np.array([0.098, 0.076, 0.064])
KEYC = np.array([0.665, 0.570, 0.546]); KEYD = np.array([-0.546, 0.761, -0.349]); KEYI = 1.55
SGNC = np.array([0.92, 0.96, 1.00]);    SGND = np.array([-0.351, 0.921, -0.170]); SGNI = 1.40
G_D = 1.1194034432406412
UP_DEFAULT = np.array([0.006258409919355812, -0.9921369857137043, -0.12500013553675077])
EYE_DEFAULT = np.array([2.7435119061990223, 0.17552295376117266, -0.7005540315927244])
YAW_DEFAULT = 50.6
SZ_LO, SZ_HI = 0.0004, 0.12


def load_obj(path):
    """返回 (顶点, 三角形索引, 每三角的材质名列表, 材质色字典)"""
    V, F, mats, cur = [], [], [], None
    mtllib = None
    with open(path, "r", errors="ignore") as f:
        for line in f:
            if line.startswith("v "):
                V.append([float(x) for x in line.split()[1:4]])
            elif line.startswith("f "):
                idx = [int(t.split("/")[0]) - 1 for t in line.split()[1:]]
                for k in range(1, len(idx) - 1):
                    F.append([idx[0], idx[k], idx[k + 1]]); mats.append(cur)
            elif line.startswith("usemtl"):
                cur = line.split(None, 1)[1].strip()
            elif line.startswith("mtllib"):
                mtllib = line.split(None, 1)[1].strip()
    cols = {}
    if mtllib:
        mp = os.path.join(os.path.dirname(path), mtllib)
        if os.path.exists(mp):
            name = None
            for line in open(mp, errors="ignore"):
                if line.startswith("newmtl"):
                    name = line.split(None, 1)[1].strip()
                elif line.startswith("Kd") and name:
                    cols[name] = np.array([float(x) for x in line.split()[1:4]])
    return np.array(V), np.array(F), mats, cols


def load_ply(path):
    with open(path, "rb") as f:
        hdr = b""
        while b"end_header" not in hdr:
            hdr += f.readline()
        n = int([l for l in hdr.decode().splitlines() if l.startswith("element vertex")][0].split()[-1])
        body = f.read().decode().split("\n")
    V, N, C = [], [], []
    for line in body[:n]:
        a = line.split()
        if len(a) < 9:
            continue
        V.append([float(a[0]), float(a[1]), float(a[2])])
        N.append([float(a[3]), float(a[4]), float(a[5])])
        C.append([float(a[6]) / 255, float(a[7]) / 255, float(a[8]) / 255])
    return np.array(V), np.array(N), np.array(C)


def sample_mesh(V, F, mats, cols, spacing, rng):
    """面积加权随机采样：每个三角按面积分配点数，返回 (点, 法线, 颜色)"""
    A, B, C = V[F[:, 0]], V[F[:, 1]], V[F[:, 2]]
    n = np.cross(B - A, C - A)
    area = 0.5 * np.linalg.norm(n, axis=1)
    nrm = n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
    total = area.sum()
    cnt = max(1, int(total / (spacing ** 2)))
    pick = rng.choice(len(F), size=cnt, p=area / total)
    r1 = np.sqrt(rng.random(cnt)); r2 = rng.random(cnt)
    P = (1 - r1)[:, None] * A[pick] + (r1 * (1 - r2))[:, None] * B[pick] + (r1 * r2)[:, None] * C[pick]
    Nn = nrm[pick]
    col = np.array([cols.get(mats[i], np.array([0.7, 0.7, 0.7])) for i in pick])
    return P, Nn, col


def basis(yaw_deg, UP):
    f = np.array([math.sin(math.radians(yaw_deg)), 0.0, math.cos(math.radians(yaw_deg))])
    f = f - UP * (f @ UP); f /= np.linalg.norm(f)
    r = np.cross(UP, f); r /= np.linalg.norm(r)
    return r, f


def place(local, origin, r, f, yaw_obj, UP):
    a = math.radians(yaw_obj)
    ca, sa = math.cos(a), math.sin(a)
    x, y, z = local[:, 0], local[:, 1], local[:, 2]
    xr = x * ca - y * sa
    yr = x * sa + y * ca
    return origin + xr[:, None] * r + yr[:, None] * (-f) + z[:, None] * UP


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--layout", required=True)
    ap.add_argument("--out", default="preview.png")
    ap.add_argument("--pitch", type=float, default=None, help="默认取 layout 里的 pitch")
    ap.add_argument("--caps", type=float, nargs="+", default=None, help="点径上限，多值则纵向拼接对比")
    ap.add_argument("--x", type=int, default=1600)
    ap.add_argument("--y", type=int, default=900)
    ap.add_argument("--maxdist", type=float, default=None)
    ap.add_argument("--disp", type=float, default=0.0, help="屏幕边缘散射幅度（网页默认 0.16，测观感时建议 0）")
    ap.add_argument("--fov", type=float, default=None, help="垂直 FOV，覆盖 layout")
    args = ap.parse_args()

    L = json.load(open(args.layout, encoding="utf-8-sig"))
    UP = np.array(L.get("up", UP_DEFAULT), float); UP /= np.linalg.norm(UP)
    eye = np.array(L.get("eye", EYE_DEFAULT), float)
    yaw = L.get("yaw", YAW_DEFAULT)
    fov = args.fov if args.fov is not None else L.get("fov", 50.0)
    pitch = args.pitch if args.pitch is not None else L.get("pitch", -51.0)
    caps = args.caps if args.caps else [L.get("dotcap", 16.0)]
    maxdist = args.maxdist if args.maxdist is not None else L.get("maxdist", 9.0)

    W, H = args.x, args.y
    FOCAL = H * 0.5 / math.tan(math.radians(fov / 2))
    rng = np.random.default_rng(20261111)

    allP, allC, allS, allN, is_prop, is_spec = [], [], [], [], [], []
    stats = []

    sc = L.get("scene")
    if sc:
        dt = np.dtype([("xyz", "<f4", 3), ("rgb", "u1", 3), ("s", "u1")])
        raw = np.fromfile(sc, dtype=dt)
        P = raw["xyz"].astype(np.float64)
        S = raw["s"].astype(np.float64)
        wsz = np.exp(math.log(SZ_LO) + (S - 1) / 254.0 * math.log(SZ_HI / SZ_LO))
        m = np.linalg.norm(P - eye, axis=1) < maxdist
        allP.append(P[m]); allS.append(wsz[m]); allC.append(raw["rgb"][m].astype(np.float64) / 255)
        allN.append(np.zeros((m.sum(), 3)))
        is_prop.append(np.zeros(m.sum(), bool)); is_spec.append(np.zeros(m.sum()))
        stats.append(f"scene {m.sum():,}")

    for pr in L.get("props", []):
        origin = np.array(pr.get("at", [0, 0, 0]), float)
        r, f = basis(yaw, UP)
        sc = np.array(pr.get("scale", [1.0, 1.0, 1.0]), float)
        if "bin" in pr:
            # 已经采样好的世界坐标 .bin（embed_model_v2 输出）：无变换、无法线、颜色已烘
            dt2 = np.dtype([("xyz", "<f4", 3), ("rgb", "u1", 3), ("s", "u1")])
            raw2 = np.fromfile(pr["bin"], dtype=dt2)
            V = raw2["xyz"].astype(np.float64)
            S2 = raw2["s"].astype(np.float64)
            wsz2 = np.exp(math.log(SZ_LO) + (S2 - 1) / 254.0 * math.log(SZ_HI / SZ_LO))
            allP.append(V); allC.append(raw2["rgb"].astype(np.float64) / 255)
            allS.append(wsz2); allN.append(np.zeros((len(V), 3)))
            is_prop.append(np.ones(len(V), bool))
            is_spec.append(np.full(len(V), pr.get("spec", 0.0)))
            stats.append(f"{os.path.basename(pr['bin'])} {len(V):,}")
            continue
        if "ply" in pr:
            V, N, C = load_ply(pr["ply"])
            sp = np.full(len(V), pr.get("spacing", 0.0035))
        else:
            V, F, mats, cols = load_obj(pr["mesh"])
            V, N, C = sample_mesh(V, F, mats, cols, pr.get("spacing", 0.004), rng)
            sp = np.full(len(V), pr.get("spacing", 0.004))
        Pw = place(V * sc, origin, r, f, pr.get("yaw", 0.0), UP)
        Nw = place(N / np.maximum(sc, 1e-9), np.zeros(3), r, f, pr.get("yaw", 0.0), UP)
        Nw /= np.maximum(np.linalg.norm(Nw, axis=1, keepdims=True), 1e-9)
        col = C * pr.get("albedo_mul", 1.0)
        if pr.get("shade", True):
            lam = np.maximum(-(Nw @ KEYD), 0)[:, None]
            top = np.maximum(-(Nw @ SGND), 0)[:, None]
            lit = AMB[None, :] + KEYC[None, :] * lam * KEYI + SGNC[None, :] * top * SGNI
            col = np.clip(col * lit, 0, 1)
            col = col / (col + 0.55)
        allP.append(Pw); allC.append(col); allS.append(sp); allN.append(Nw)
        is_prop.append(np.ones(len(Pw), bool)); is_spec.append(np.full(len(Pw), pr.get("spec", 0.0)))
        stats.append(f"{os.path.basename(pr.get('ply') or pr['mesh'])} {len(Pw):,}")

    P = np.vstack(allP); C = np.vstack(allC); S = np.concatenate(allS); N = np.vstack(allN)
    spec_amt = np.concatenate(is_spec)
    # 假高光（只对 spec>0 的点）
    if (spec_amt > 0).any():
        Vv = eye[None, :] - P
        Vv /= np.maximum(np.linalg.norm(Vv, axis=1, keepdims=True), 1e-9)
        Hh = (-KEYD)[None, :] + Vv
        Hh /= np.maximum(np.linalg.norm(Hh, axis=1, keepdims=True), 1e-9)
        sp = (np.power(np.maximum((N * Hh).sum(1), 0), 48) * spec_amt)[:, None]
        C = np.clip(C + sp, 0, 1)

    pitchr = math.radians(pitch)
    cy, sy = math.cos(math.radians(yaw)), math.sin(math.radians(yaw))
    fwd = np.array([sy * math.cos(pitchr), -math.sin(pitchr), cy * math.cos(pitchr)]); fwd /= np.linalg.norm(fwd)
    rt = np.cross(fwd, UP); rt /= np.linalg.norm(rt)
    up = np.cross(rt, fwd)

    q = P - eye
    z = q @ fwd
    ok = z > 0.05
    nx = FOCAL * (q @ rt) / np.where(ok, z, 1)
    ny = FOCAL * (q @ up) / np.where(ok, z, 1)
    rr = np.hypot(nx / (W * 0.5), ny / (H * 0.5)) + 1e-6
    if args.disp > 0:                       # 与 shader 一致：normalize(nd) * disp*300*rr^3
        ndx, ndy = nx / (W * 0.5), ny / (H * 0.5)
        k = args.disp * 300.0 * np.clip(rr, 0, 1.4) ** 3
        nx = nx + ndx / rr * k
        ny = ny + ndy / rr * k
    px = (W / 2 + nx).astype(np.int32)
    py = (H / 2 - ny).astype(np.int32)
    ok &= (px >= 0) & (px < W) & (py >= 0) & (py < H)

    def render(cap):
        size = np.clip(FOCAL * S * 3.0 / np.where(ok, z, 1), 1.0, cap)
        PPX, PPY, PZ, PS, PC = px[ok], py[ok], z[ok], size[ok], C[ok]
        zbuf = np.full(W * H, np.inf, np.float32)
        col = np.zeros((W * H, 3), np.float32)
        si = np.clip(np.rint(PS).astype(np.int32), 1, int(round(cap)))
        for s in range(1, int(round(cap)) + 1):
            sel = si == s
            if not sel.any():
                continue
            xs, ys, zs = PPX[sel], PPY[sel], PZ[sel].astype(np.float32)
            h = s // 2
            for dy in range(-h, h + 1):
                yy = ys + dy; g1 = (yy >= 0) & (yy < H)
                for dx in range(-h, h + 1):
                    xx = xs + dx; g2 = g1 & (xx >= 0) & (xx < W)
                    np.minimum.at(zbuf, yy[g2] * W + xx[g2], zs[g2])
        for s in range(1, int(round(cap)) + 1):
            sel = si == s
            if not sel.any():
                continue
            xs, ys, zs = PPX[sel], PPY[sel], PZ[sel].astype(np.float32)
            cols = PC[sel]; h = s // 2
            for dy in range(-h, h + 1):
                yy = ys + dy; g1 = (yy >= 0) & (yy < H)
                for dx in range(-h, h + 1):
                    xx = xs + dx; g2 = g1 & (xx >= 0) & (xx < W)
                    idx = yy[g2] * W + xx[g2]
                    m2 = zbuf[idx] == zs[g2]
                    if m2.any():
                        col[idx[m2]] = cols[g2][m2]
        return Image.fromarray((np.clip(col.reshape(H, W, 3), 0, 1) * 255).astype(np.uint8))

    t0 = time.time()
    tiles = []
    for cap in caps:
        im = render(cap)
        try:
            fnt = ImageFont.truetype(r"C:\Windows\Fonts\msyh.ttc", 20)
        except Exception:
            fnt = ImageFont.load_default()
        ImageDraw.Draw(im).text((12, 10), f"pitch {pitch:+.0f}°  dotcap {cap:g}px  fov {fov:g}°  "
                                          f"pts {int(ok.sum()):,}", fill=(255, 235, 120), font=fnt)
        tiles.append(im)
    out = Image.new("RGB", (W, H * len(tiles)))
    for i, im in enumerate(tiles):
        out.paste(im, (0, i * H))
    out.save(args.out)
    print("saved", args.out)
    print("  " + " | ".join(stats))
    print(f"  in-frustum {int(ok.sum()):,} / {len(P):,}   {time.time()-t0:.1f}s")


if __name__ == "__main__":
    main()
