"""embed_model_v2.py —— 把 OBJ 网格采样成与场景同格式的 16 字节点云

相对 v1（embed_model.py）修了四件事：

1. **光照基准修正**：v1 读 `tools/light_rig.json`（路径不存在），而且那份 JSON 的
   `key.direction` 是近水平向量（等于 −forward），照它打光阴影会投到空气里。
   这里直接用 `index.html` 里的网页 RIG（主光下倾 50°）。
2. **多材质**：读 MTL 的 Kd，按 usemtl 逐三角上色；v1 是整件一个反照率。
3. **按距离分级**：`--spacing` 由调用方按"最近观看距离"给（s ≤ 0.0078·z）。
4. **背面剔除**：固定机位，永远看不到的面不采（一张桌子省 35–45%）。

采样用"过采样 + 体素抽稀"，比纯随机少很多空洞（纯随机在 1× 覆盖率下会露针孔）。

用法
----
    # 只采样（局部坐标，不做背面剔除）
    python embed_model_v2.py chair.obj --spacing 0.005 --out chair.bin

    # 直接烘进世界坐标并剔除背面（第二幕主角桌）
    python embed_model_v2.py table.obj --spacing 0.003 --out table.bin \
        --place 3.162,1.176,-0.223,0 --cull

输出：xyz f32×3 | rgb u8×3 | size u8，与 assets/points.bin 完全同格式。
"""
import argparse, json, math, os, sys
import numpy as np

try:
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
except Exception:
    pass

# ---------- 网页 RIG（来自 index.html，不是 light_rig.json）----------
AMB = np.array([0.098, 0.076, 0.064])
KEY_C = np.array([0.665, 0.570, 0.546]); KEY_D = np.array([-0.546, 0.761, -0.349]); KEY_I = 1.55
SGN_C = np.array([0.92, 0.96, 1.00]);    SGN_D = np.array([-0.351, 0.921, -0.170]); SGN_I = 1.40
UP = np.array([0.006258409919355812, -0.9921369857137043, -0.12500013553675077])
EYE = np.array([2.7435119061990223, 0.17552295376117266, -0.7005540315927244])
SZ_LO, SZ_HI = 0.0004, 0.12


def linear_to_srgb(x):
    x = np.clip(x, 0.0, 1.0)
    return np.where(x <= 0.0031308, x * 12.92, 1.055 * np.power(x, 1 / 2.4) - 0.055)


def load_obj(path, mtl_linear=True):
    """返回 V(n,3), F(m,3), 每面材质名, 材质色字典, 每顶点颜色(可选)

    Blender 导出的 MTL，`Kd` 是**线性色**；直接当 sRGB 用会把整件资产渲成一团黑
    （实测 T01 绿面 Kd=0.023 → 直接输出 rgb 只有 12/255）。默认转成 sRGB。
    """
    V, F, mats, vcol, cur = [], [], [], [], None
    mtllib = None
    with open(path, "r", errors="ignore") as f:
        for line in f:
            if line.startswith("v "):
                p = line.split()
                V.append([float(p[1]), float(p[2]), float(p[3])])
                vcol.append([float(p[4]), float(p[5]), float(p[6])] if len(p) >= 7 else None)
            elif line.startswith("f "):
                idx = []
                for tok in line.split()[1:]:
                    idx.append(int(tok.split("/")[0]) - 1)
                for k in range(1, len(idx) - 1):
                    F.append([idx[0], idx[k], idx[k + 1]]); mats.append(cur)
            elif line.startswith("usemtl"):
                cur = line.split(None, 1)[1].strip()
            elif line.startswith("mtllib"):
                mtllib = line.split(None, 1)[1].strip()
    cols = {}
    if mtllib:
        mp = os.path.join(os.path.dirname(os.path.abspath(path)), mtllib)
        if os.path.exists(mp):
            name = None
            for line in open(mp, errors="ignore"):
                if line.startswith("newmtl"):
                    name = line.split(None, 1)[1].strip()
                elif line.startswith("Kd") and name:
                    c = np.array([float(x) for x in line.split()[1:4]])
                    cols[name] = linear_to_srgb(c) if mtl_linear else c
    vc = None
    if vcol and all(c is not None for c in vcol):
        vc = np.array(vcol)
    return np.array(V), np.array(F), mats, cols, vc


def sample_surface(V, F, mats, cols, vc, spacing, oversample, rng):
    A, B, C = V[F[:, 0]], V[F[:, 1]], V[F[:, 2]]
    cr = np.cross(B - A, C - A)
    area = 0.5 * np.linalg.norm(cr, axis=1)
    nrm = cr / np.maximum(np.linalg.norm(cr, axis=1, keepdims=True), 1e-12)
    keep = area > 1e-12
    A, B, C, area, nrm = A[keep], B[keep], C[keep], area[keep], nrm[keep]
    mats = [m for m, k in zip(mats, keep) if k]
    total = area.sum()
    n_target = max(1, int(total / (spacing ** 2) * oversample))
    pick = rng.choice(len(area), size=n_target, p=area / total)
    r1 = np.sqrt(rng.random(n_target)); r2 = rng.random(n_target)
    P = (1 - r1)[:, None] * A[pick] + (r1 * (1 - r2))[:, None] * B[pick] + (r1 * r2)[:, None] * C[pick]
    N = nrm[pick]
    if vc is not None:
        Pv = vc[F[keep][pick].ravel()].reshape(len(pick), 3, 3)
        Col = (1 - r1)[:, None] * Pv[:, 0] + (r1 * (1 - r2))[:, None] * Pv[:, 1] + (r1 * r2)[:, None] * Pv[:, 2]
    else:
        fallback = np.array([0.72, 0.72, 0.72])
        Col = np.array([cols.get(m, fallback) for m in [mats[i] for i in pick]])
    return P, N, Col, total, oversample


def voxel_thin(P, N, C, spacing):
    """每个 spacing 体素只留一个点 —— 把随机的聚堆摊平，接近抖动网格"""
    q = np.floor((P - P.min(0)) / spacing).astype(np.int64)
    key = (q[:, 0] * 73856093) ^ (q[:, 1] * 19349663) ^ (q[:, 2] * 83492791)
    _, first = np.unique(key, return_index=True)
    return P[first], N[first], C[first]


def shade(P, N, C, eye, exposure, spec=0.0, spec_pow=40.0, spec_tint=None):
    """烘光。view 相关项（rim / spec）按固定机位烘死——
    相机就在桌前不动，所以高光位置是对的；一旦玩家大幅移动就会露馅，
    真反射要等 24B 带法线的格式，见 PLAN §4.6。
    """
    view = eye[None, :] - P
    view /= np.maximum(np.linalg.norm(view, axis=1, keepdims=True), 1e-9)
    lam = np.maximum(-(N @ KEY_D), 0)[:, None]
    top = np.maximum(-(N @ SGN_D), 0)[:, None]
    rim = np.power(1.0 - np.maximum((N * view).sum(1), 0.0), 3.0)[:, None] * 0.35
    lit = AMB[None, :] + KEY_C[None, :] * lam * KEY_I + SGN_C[None, :] * top * SGN_I + SGN_C[None, :] * rim
    out = C * lit * exposure
    if spec > 0:
        h = (-KEY_D)[None, :] + view
        h /= np.maximum(np.linalg.norm(h, axis=1, keepdims=True), 1e-9)
        s = np.power(np.maximum((N * h).sum(1), 0.0), spec_pow)[:, None]
        tint = np.array(spec_tint) if spec_tint is not None else KEY_C * 1.15 + 0.25
        out = out + tint[None, :] * s * spec
    return np.clip(out, 0.0, 1.0)


def write_bin(path, P, C, size):
    t = (math.log(size) - math.log(SZ_LO)) / (math.log(SZ_HI) - math.log(SZ_LO))
    sb = np.clip(np.rint(t * 254) + 1, 1, 255).astype(np.uint8)
    rec = np.empty(len(P), dtype=np.dtype([("xyz", "<f4", 3), ("rgb", "u1", 3), ("s", "u1")]))
    rec["xyz"] = P.astype(np.float32)
    rec["rgb"] = (np.clip(C, 0, 1) * 255).astype(np.uint8)
    rec["s"] = sb
    open(path, "wb").write(rec.tobytes())


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("model")
    ap.add_argument("--out", required=True)
    ap.add_argument("--spacing", type=float, default=0.005, help="采样间距（米）。按最近观看距离给：s ≤ 0.0078·z")
    ap.add_argument("--size", type=float, default=None, help="粒子世界尺寸，默认 = spacing")
    ap.add_argument("--place", default=None, help="x,y,z,yaw_deg —— 给了就烘进世界坐标")
    ap.add_argument("--cull", action="store_true", help="剔除背面（需要 --place）")
    ap.add_argument("--eye", default=None, help="x,y,z 相机位置，默认场景座椅眼位")
    ap.add_argument("--albedo-mul", type=float, default=1.0)
    ap.add_argument("--exposure", type=float, default=1.0)
    ap.add_argument("--oversample", type=float, default=2.5)
    ap.add_argument("--no-shade", action="store_true", help="不烘光，只输出反照率")
    ap.add_argument("--spec", type=float, default=0.0, help="高光强度（湿面条 0.5–1.2，瓷碗 1.0）")
    ap.add_argument("--spec-pow", type=float, default=40.0, help="高光锐度，越大越集中")
    ap.add_argument("--up-only", type=float, default=None,
                    help="只保留朝上的面（资产 Z 轴向上的分量 > 阈值）。"
                         "液体体积网格用这个，只留液面，否则会挡住面条")
    ap.add_argument("--seed", type=int, default=39229)
    ap.add_argument("--no-mtl-srgb", action="store_true",
                    help="MTL 的 Kd 不转线性→sRGB（默认转；Blender 导出的 Kd 是线性色）")
    ap.add_argument("--report", default=None)
    a = ap.parse_args()

    rng = np.random.default_rng(a.seed)
    V, F, mats, cols, vc = load_obj(a.model, mtl_linear=not a.no_mtl_srgb)
    lo, hi = V.min(0), V.max(0)
    size = V.max(0) - V.min(0)
    if max(size) > 50 or max(size) < 0.005:
        print(f"WARN 包围盒 {np.round(size,3)} 看起来不像米制，请确认模型单位", file=sys.stderr)

    P, N, C, area, os_ = sample_surface(V, F, mats, cols, vc, a.spacing, a.oversample, rng)
    n0 = len(P)
    if a.up_only is not None:
        keep = N[:, 2] > a.up_only
        P, N, C = P[keep], N[keep], C[keep]
        print(f"  只留朝上的面: {n0:,} → {len(P):,}")
    P, N, C = voxel_thin(P, N, C, a.spacing)

    eye = np.array([float(x) for x in a.eye.split(",")]) if a.eye else EYE
    if a.place:
        px, py, pz, yaw = [float(x) for x in a.place.split(",")]
        ya = math.radians(yaw)
        f = np.array([math.sin(ya), 0.0, math.cos(ya)])
        f = f - UP * (f @ UP); f /= np.linalg.norm(f)
        r = np.cross(UP, f); r /= np.linalg.norm(r)
        P = np.array([px, py, pz]) + P[:, :1] * r + P[:, 1:2] * (-f) + P[:, 2:3] * UP
        N = N[:, :1] * r + N[:, 1:2] * (-f) + N[:, 2:3] * UP
        N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)
        if a.cull:
            facing = (N * (eye[None, :] - P)).sum(1)
            m = facing > 0.0
            P, N, C = P[m], N[m], C[m]
    elif a.cull:
        print("⚠️  没给 --place，跳过背面剔除（局部坐标下不知道相机在哪）", file=sys.stderr)

    C = C * a.albedo_mul
    if not a.no_shade:
        C = shade(P, N, C, eye, a.exposure, spec=a.spec, spec_pow=a.spec_pow)

    write_bin(a.out, P, C, a.size or a.spacing)
    mb = os.path.getsize(a.out) / 1e6
    print(f"wrote {a.out}: {len(P):,} pts ({n0:,} → 抽稀 {len(P)/max(n0,1)*100:.0f}%), {mb:.2f} MB")
    print(f"  面积 {area:.3f} m2  间距 {a.spacing*1000:.1f} mm  尺寸 {mb*1e6/len(P):.0f} B/点")
    if a.report:
        json.dump({
            "model": a.model, "points": int(len(P)), "raw_samples": int(n0),
            "area_m2": float(area), "spacing_m": a.spacing, "size_m": a.size or a.spacing,
            "culled": bool(a.cull), "placed": bool(a.place),
            "bbox_local": [lo.tolist(), hi.tolist()],
            "mean_rgb": (C.mean(0) * 255).round(0).tolist(),
        }, open(a.report, "w", encoding="utf-8"), ensure_ascii=False, indent=2)
        print("  report →", a.report)


if __name__ == "__main__":
    main()
