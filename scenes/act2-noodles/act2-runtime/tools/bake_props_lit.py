"""bake_props_lit.py —— 把道具 OBJ 采样成「受环境光」的 16 字节点云（第二幕用）

和 act2-scene/tools/embed_model_v2.py 的区别（那个文件只读、不改它）：
  1. **环境光嵌入**：从 data/scene.bin（135 万点夜市）在该道具位置投一张
     equirect 环境图，再用 SH 求漫反射辐照度（随法线变）、用反射方向采镜面，
     所以平顶桌面上会出现「靠招牌那侧亮、背光侧暗」的梯度，而不是一整块恒定色。
  2. **AO（近似）**：桌面边缘、桌下/桌腿内侧压暗；桌面与碗的接触阴影仍由运行时
     bakeCylinderShadow 负责（保持原有管线）。
  3. **近景重采样**：主角桌 2.5 mm（原 4 mm），弯腰看桌面不再露黑孔。
  4. **同一份采样出绿桌 / 白桌两版**：只替换 M_TableGreen 的反照率，点位完全一致
     （同一 seed、同一 voxel 抽稀），A/B 只有颜色不同。

输出仍是老的 16 B 格式：xyz f32×3 + rgb u8×3 + size u8。

用法（在 act2-runtime/ 下）：
    python tools/bake_props_lit.py \
        --obj ../act2-assets/obj/T01_FoldingTable.obj \
        --scene data/scene.bin --extra data/B01_bowl.bin \
        --place 3.162,1.176,-0.223,44.5 --spacing 0.0025 --cull \
        --out data/T01_table_lit.bin \
        --out-white data/T01_table_lit_white.bin \
        --gradient-out shots/a1-top-gradient.png \
        --report data/T01_table_lit.json
"""
import argparse, colorsys, json, math, os, sys
import numpy as np

try:
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
except Exception:
    pass

# ---------------------------------------------------------------- 场景常量
# 唯一来源：runtime/light_rig_v2.json（经 tools/act2_rig.py 读取）。
# 不要再在本文件硬编码 KEY_D / SGN_D；rig_diff.py 会检查。
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import act2_rig as _rig  # noqa: E402

AMB = _rig.AMB
KEY_C = _rig.KEY_C
KEY_D = _rig.KEY_D
KEY_I = _rig.KEY_I
SGN_C = _rig.SGN_C
SGN_D = _rig.SGN_D
SGN_I = _rig.SGN_I
UP = _rig.UP
EYE0 = _rig.EYE0
F0 = _rig.F0
# 吃面姿态 P3（眼位更低更前）→ 烘焙视角取 P2/P3 中点，兼顾常态与弯腰
EYE_BAKE = _rig.EYE_BAKE
SZ_LO, SZ_HI = 0.0004, 0.12
LN_LO, LN_HI = math.log(SZ_LO), math.log(SZ_HI)


def linear_to_srgb(x):
    x = np.clip(x, 0.0, 1.0)
    return np.where(x <= 0.0031308, x * 12.92, 1.055 * np.power(x, 1 / 2.4) - 0.055)


# ---------------------------------------------------------------- OBJ 读取
def load_obj(path, mtl_linear=True):
    V, F, fmats, vcol, cur = [], [], [], [], None
    mtllib = None
    with open(path, "r", errors="ignore") as f:
        for line in f:
            if line.startswith("v "):
                p = line.split()
                V.append([float(p[1]), float(p[2]), float(p[3])])
                vcol.append([float(p[4]), float(p[5]), float(p[6])] if len(p) >= 7 else None)
            elif line.startswith("f "):
                idx = [int(tok.split("/")[0]) - 1 for tok in line.split()[1:]]
                for k in range(1, len(idx) - 1):
                    F.append([idx[0], idx[k], idx[k + 1]]); fmats.append(cur)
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
    return np.array(V), np.array(F), fmats, cols, vc


# ---------------------------------------------------------------- UV 贴图色
# 为什么要有这一段：颜色不一定在顶点色或 Kd 里。AI 生成 / 扫描来的模型（Tripo 等）
# 颜色全在 2048² 的 UV 图集里，Kd 是空的 —— 不读贴图的话，烘出来是一台灰白的车。
# 这里只补"读 vt + map_Kd 并按 UV 采样"这一条路，别的分支（顶点色 / Kd）完全不动。
def load_uv(path):
    """读 OBJ 的 vt 表、每个三角面的 UV 索引、以及 MTL 的 map_Kd。

    返回 (vt, ft, texmap)：
      vt     (n_vt, 2) 的 UV 坐标
      ft     (n_face, 3) 的 UV 索引（与 load_obj 里 F 的三角化顺序**逐个对应**）
      texmap {材质名: 贴图相对路径}
    没有 vt / 没有 map_Kd 时返回 (None, None, {})，调用方自动退回老路径。
    """
    VT, FT = [], []
    mtllib = None
    with open(path, "r", errors="ignore") as f:
        for line in f:
            if line.startswith("vt "):
                p = line.split()
                VT.append([float(p[1]), float(p[2])])
            elif line.startswith("f "):
                toks = line.split()[1:]
                uv = []
                ok = True
                for t in toks:
                    parts = t.split("/")
                    if len(parts) < 2 or not parts[1]:
                        ok = False
                        break
                    uv.append(int(parts[1]) - 1)
                if not ok:
                    continue
                # 与 load_obj 相同的扇形三角化：f 的顶点顺序必须一致，索引才对得上
                for k in range(1, len(uv) - 1):
                    FT.append([uv[0], uv[k], uv[k + 1]])
            elif line.startswith("mtllib"):
                mtllib = line.split(None, 1)[1].strip()
    texmap = {}
    if mtllib:
        mp = os.path.join(os.path.dirname(os.path.abspath(path)), mtllib)
        if os.path.exists(mp):
            name = None
            for line in open(mp, errors="ignore"):
                if line.startswith("newmtl"):
                    name = line.split(None, 1)[1].strip()
                elif line.startswith("map_Kd") and name:
                    texmap[name] = line.split(None, 1)[1].strip()
    if not VT or not FT:
        return None, None, texmap
    return np.array(VT, dtype=np.float64), np.array(FT, dtype=np.int64), texmap


def load_textures(texmap, base_dir):
    """按 MTL 的 map_Kd 载入贴图，返回 {材质名: (H,W,3) 的 sRGB 0..1 数组}。

    取 sRGB 而不是线性：bin 里的 rgb 本来就是 sRGB（Kd 那条路也是 linear_to_srgb 过的），
    两条路必须落在同一个色彩空间，否则同一批资产一半偏亮一半偏暗。
    """
    from PIL import Image
    out = {}
    for name, rel in (texmap or {}).items():
        p = rel if os.path.isabs(rel) else os.path.join(base_dir, rel.replace("\\", "/"))
        if not os.path.exists(p):
            print(f"  [warn] map_Kd 找不到: {p}")
            continue
        im = Image.open(p).convert("RGB")
        out[name] = np.asarray(im).astype(np.float64) / 255.0
        print(f"  tex {name}: {p} {im.size[0]}x{im.size[1]}")
    return out


def sample_tex(tex, uv):
    """双线性采样。OBJ 的 v 轴朝上、图像行朝下，所以 y 要翻转一次。"""
    H, W = tex.shape[:2]
    x = np.clip(uv[:, 0], 0.0, 0.999999) * (W - 1)
    y = np.clip(1.0 - uv[:, 1], 0.0, 0.999999) * (H - 1)
    x0 = x.astype(np.int64); y0 = y.astype(np.int64)
    x1 = np.minimum(x0 + 1, W - 1); y1 = np.minimum(y0 + 1, H - 1)
    fx = (x - x0)[:, None]; fy = (y - y0)[:, None]
    return (tex[y0, x0] * (1 - fx) * (1 - fy) + tex[y0, x1] * fx * (1 - fy)
            + tex[y1, x0] * (1 - fx) * fy + tex[y1, x1] * fx * fy)


def sample_uv_color(vt, ft_pick, texs, mats_pick, r1, r2, cols):
    """按重心权重插值 UV，再按材质查贴图。没有贴图的材质退回 Kd。"""
    uv3 = vt[ft_pick]                                    # (n, 3, 2)
    uv = ((1 - r1)[:, None] * uv3[:, 0]
          + (r1 * (1 - r2))[:, None] * uv3[:, 1]
          + (r1 * r2)[:, None] * uv3[:, 2])
    fallback = np.array([0.72, 0.72, 0.72])
    Col = np.empty((len(uv), 3), dtype=np.float64)
    mats = np.array(mats_pick, dtype=object)
    for name in set(mats.tolist()):
        m = (mats == name)
        tex = texs.get(name)
        if tex is None:
            Col[m] = cols.get(name, fallback)
        else:
            Col[m] = sample_tex(tex, uv[m])
    return Col


def sample_surface(V, F, fmats, cols, vc, spacing, oversample, rng, vw=None,
                   vt=None, ft=None, texs=None):
    """表面采样。

    vw：可选的"每顶点骨骼权重"，形状 (顶点数, 骨骼数)，行和为 1。
        给了就额外返回每个采样点的 (4 个骨骼索引 + 4 个权重) —— 形状 (n, 8)。
        重心插值出"20 根骨的完整权重向量"，再取最大的 4 根重新归一化。
        不做"索引插值"（索引是没有意义的整数），这是点云蒙皮的标准做法。
        不给 vw 时行为与以前完全一致（返回 4 元组）。
    """
    A, B, C = V[F[:, 0]], V[F[:, 1]], V[F[:, 2]]
    cr = np.cross(B - A, C - A)
    area = 0.5 * np.linalg.norm(cr, axis=1)
    nrm = cr / np.maximum(np.linalg.norm(cr, axis=1, keepdims=True), 1e-12)
    keep = area > 1e-12
    A, B, C, area, nrm = A[keep], B[keep], C[keep], area[keep], nrm[keep]
    fmats = [m for m, k in zip(fmats, keep) if k]
    total = area.sum()
    n_target = max(1, int(total / (spacing ** 2) * oversample))
    pick = rng.choice(len(area), size=n_target, p=area / total)
    r1 = np.sqrt(rng.random(n_target)); r2 = rng.random(n_target)
    P = (1 - r1)[:, None] * A[pick] + (r1 * (1 - r2))[:, None] * B[pick] + (r1 * r2)[:, None] * C[pick]
    N = nrm[pick]
    if vc is not None:
        Pv = vc[F[keep][pick].ravel()].reshape(len(pick), 3, 3)
        Col = (1 - r1)[:, None] * Pv[:, 0] + (r1 * (1 - r2))[:, None] * Pv[:, 1] + (r1 * r2)[:, None] * Pv[:, 2]
    elif texs and ft is not None and vt is not None:
        # 贴图物件：颜色在 UV 图集里（AI/扫描模型都是这条路），按重心坐标插 UV 再双线性采样
        Col = sample_uv_color(vt, ft[keep][pick], texs, [fmats[i] for i in pick], r1, r2, cols)
    else:
        fallback = np.array([0.72, 0.72, 0.72])
        Col = np.array([cols.get(fmats[i], fallback) for i in pick])
    M = np.array([fmats[i] for i in pick], dtype=object)
    if vw is None:
        return P, N, Col, M

    Vi = F[keep][pick]                                    # (n, 3) 原始顶点索引
    wa = (1 - r1)[:, None]; wb = (r1 * (1 - r2))[:, None]; wc = (r1 * r2)[:, None]
    Wacc = wa * vw[Vi[:, 0]] + wb * vw[Vi[:, 1]] + wc * vw[Vi[:, 2]]
    idx = np.argsort(-Wacc, axis=1)[:, :4]
    w4 = np.take_along_axis(Wacc, idx, 1)
    s = w4.sum(1, keepdims=True)
    s[s < 1e-9] = 1.0
    W8 = np.concatenate([idx.astype(np.float32), w4 / s], axis=1)   # (n, 8)
    return P, N, Col, M, W8


def voxel_thin(P, N, C, M, spacing, W=None):
    q = np.floor((P - P.min(0)) / spacing).astype(np.int64)
    key = (q[:, 0] * 73856093) ^ (q[:, 1] * 19349663) ^ (q[:, 2] * 83492791)
    _, first = np.unique(key, return_index=True)
    if W is None:
        return P[first], N[first], C[first], [M[i] for i in first]
    return P[first], N[first], C[first], [M[i] for i in first], W[first]


# ---------------------------------------------------------------- 环境图
def load_points(path):
    rec = np.frombuffer(open(path, "rb").read(), dtype=np.dtype([("xyz", "<f4", 3), ("rgb", "u1", 3), ("s", "u1")]))
    return rec["xyz"].astype(np.float64), rec["rgb"].astype(np.float64) / 255.0


def env_frame():
    e1 = np.array([1.0, 0.0, 0.0])
    e1 = e1 - UP * (e1 @ UP); e1 /= np.linalg.norm(e1)
    e2 = np.cross(UP, e1); e2 /= np.linalg.norm(e2)
    return e1, e2


def dir_to_uv(d, e1, e2, nx, ny):
    cos_t = np.clip(d @ UP, -1.0, 1.0)
    theta = np.arccos(cos_t)
    phi = np.arctan2(d @ e2, d @ e1)
    u = (0.5 + phi / (2 * np.pi)) % 1.0
    v = 0.5 - theta / np.pi
    return (u * (nx - 1)).astype(np.int64), (v * (ny - 1)).astype(np.int64)


def uv_to_dir(u, v, e1, e2, nx, ny):
    phi = (u / (nx - 1) - 0.5) * 2 * np.pi
    theta = (0.5 - v / (ny - 1)) * np.pi
    st = np.sin(theta)
    return (st * np.cos(phi))[..., None] * e1 + (st * np.sin(phi))[..., None] * e2 + (np.cos(theta))[..., None] * UP


def fill_holes(img, mask, iters=10):
    out = img.copy(); m = mask.copy()
    for _ in range(iters):
        if m.all():
            break
        acc = np.zeros_like(out); cnt = np.zeros(m.shape)
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                if dx == 0 and dy == 0:
                    continue
                sm = np.roll(np.roll(m, dy, 0), dx, 1)
                si = np.roll(np.roll(out, dy, 0), dx, 1)
                acc += si * sm[..., None]; cnt += sm
        add = (~m) & (cnt > 0)
        out[add] = acc[add] / cnt[add][..., None]
        m = m | add
    return out


def box_blur(img, r=1, iters=1):
    out = img.copy()
    for _ in range(iters):
        acc = np.zeros_like(out); w = 0
        for dx in range(-r, r + 1):
            for dy in range(-r, r + 1):
                if dx * dx + dy * dy > r * r + 1:
                    continue
                acc += np.roll(np.roll(out, dy, 0), dx, 1); w += 1
        out = acc / w
    return out


def build_env(scene_paths, origin, nx=256, ny=128):
    e1, e2 = env_frame()
    sumc = np.zeros((ny, nx, 3)); cnt = np.zeros((ny, nx))
    for path in scene_paths:
        if not os.path.exists(path):
            continue
        P, C = load_points(path)
        d = P - origin
        r = np.linalg.norm(d, axis=1)
        ok = r > 1e-3
        d = d[ok] / r[ok, None]
        # 只保留在道具上方/周围一定高度内的点（地面点会污染环境图）
        h = (P[ok] - origin) @ UP
        ok2 = h > -0.4
        d = d[ok2]; C = C[ok2]
        ui, vi = dir_to_uv(d, e1, e2, nx, ny)
        np.add.at(sumc, (vi, ui), C)
        np.add.at(cnt, (vi, ui), 1)
    mask = cnt > 0
    env = np.zeros_like(sumc)
    env[mask] = sumc[mask] / cnt[mask][..., None]
    env = fill_holes(env, mask, iters=12)
    env = box_blur(env, r=1, iters=2)
    # spec 环境：轻度模糊（保留招牌方向的反光差异）
    env_spec = box_blur(env, r=1, iters=1)
    return env, env_spec, (e1, e2, nx, ny)


def sh_basis(d):
    x = d[..., 0]; y = d[..., 1]; z = d[..., 2]
    return np.stack([
        0.282095 * np.ones_like(x),
        0.488603 * y, 0.488603 * z, 0.488603 * x,
        1.092548 * x * y, 1.092548 * y * z,
        0.315392 * (3 * z * z - 1),
        1.092548 * x * z, 0.546274 * (x * x - y * y),
    ], axis=-1)


def env_sh(env, e1, e2, nx, ny):
    # 每 bin 的立体角权重（equirect：dω = sinθ dθ dφ）
    ny_i, nx_i = env.shape[0], env.shape[1]
    theta = (np.arange(ny_i) + 0.5) / ny_i * np.pi
    domega = np.sin(theta)[:, None] * (np.pi / ny_i) * (2 * np.pi / nx_i)
    u = np.arange(nx_i)[None, :].repeat(ny_i, 0)
    v = np.arange(ny_i)[:, None].repeat(nx_i, 1)
    d = uv_to_dir(u, v, e1, e2, nx_i, ny_i)
    Y = sh_basis(d)                                   # (ny,nx,9)
    # 颜色通道与 SH 基的外积：L[c,l] = Σ env[c]·Y[l]·dω
    L = np.einsum("ijc,ijk,ij->ck", env, Y, domega)   # (3,9)
    return L


def sample_env(env, dirs, e1, e2, nx, ny):
    ui, vi = dir_to_uv(dirs, e1, e2, nx, ny)
    return env[vi, ui]


# ---------------------------------------------------------------- 烘焙
def irradiance_from_sh(L, N):
    A = np.array([np.pi, 2 * np.pi / 3, 2 * np.pi / 3, 2 * np.pi / 3,
                  np.pi / 4, np.pi / 4, np.pi / 4, np.pi / 4, np.pi / 4])
    Y = sh_basis(N)                         # (n,9)
    # E_c(n) = Σ_l L[c,l]·A_l·Y_l(n) / π   （常数环境 → 1.0）
    return np.einsum("nl,cl,l->nc", Y, L, A) / np.pi


def value_noise(x, y, freq, seed):
    """二维 value noise（grid hash + smoothstep 插值），输出 0..1。"""
    gx = x * freq; gy = y * freq
    ix = np.floor(gx).astype(np.int64); iy = np.floor(gy).astype(np.int64)
    fx = gx - ix; fy = gy - iy
    fx = fx * fx * (3.0 - 2.0 * fx); fy = fy * fy * (3.0 - 2.0 * fy)

    def h(a, b):
        n = (a * 374761393 + b * 668265263 + seed * 1442695040) & 0xffffffff
        n = ((n ^ (n >> 13)) * 1274126177) & 0xffffffff
        return ((n ^ (n >> 16)) & 0xffffffff).astype(np.float64) / 4294967295.0

    h00, h10 = h(ix, iy), h(ix + 1, iy)
    h01, h11 = h(ix, iy + 1), h(ix + 1, iy + 1)
    return (h00 * (1 - fx) + h10 * fx) * (1 - fy) + (h01 * (1 - fx) + h11 * fx) * fy


def make_table_texture(local, strength, seed=7):
    """桌面反照率噪声：低频污渍/磨损 + 中频斑块（点云风格，不做照片贴图）。

    刻意**不做逐点随机颗粒**：2.5 mm 采样 + 10 px 点径下，逐点随机会被放大成
    "满桌灰白麻点"（2026-11-16 实测：桌面 0.65% 的白点正是它 + 源顶点色白点叠加）。
    污渍只保留低频大块 + 中频斑块 + 边缘磨损，读起来是"旧"，不是"脏点"。
    """
    if local is None or strength <= 0:
        return np.ones((0, 1))
    x, y = local[:, 0], local[:, 1]
    n_xl = value_noise(x, y, 1.35, seed + 4)   # 波长 ~75 cm：整张桌子的大块脏/色差
    n_lo = value_noise(x, y, 2.4, seed)        # 波长 ~40 cm：大片磨损
    n_mid = value_noise(x, y, 7.5, seed + 1)   # 波长 ~13 cm：污渍斑
    n_fine = value_noise(x, y, 26.0, seed + 2)  # 波长 ~4 cm：塑料细纹
    low = 0.34 * n_xl + 0.40 * n_lo + 0.22 * n_mid + 0.02 * n_fine
    # 亮度倍率：低频 ±15%，中频 ±3.5%（肉眼能看出旧/脏，但不做成贴图）
    mult = 1.0 + strength * (
        (low - 0.5) * 0.30
        + (n_mid - 0.5) * 0.07
    )
    # 边缘/接缝附近更脏一点（磨损集中在边缘）：local x=±0.6 / y=±0.3
    edge = np.clip((np.abs(x) - 0.50) / 0.10, 0, 1) + np.clip((np.abs(y) - 0.22) / 0.08, 0, 1)
    mult -= strength * 0.10 * np.clip(edge, 0, 1) * value_noise(x, y, 12.0, seed + 3)
    return np.clip(mult, 0.74, 1.16)[:, None]


def shaded_normal(args, N):
    """把桌面噪声明暗 + 法线微扰烘进光照（廉价版"更大纹理"：不是几何起伏，是烘焙法线扰动）。

    `--bump` 与 `--texture-strength` 解耦：bump 只控制法线扰动幅度，
    texture 只控制反照率噪声。这样"要褶皱、不要油污"可以直接 `--texture-strength 0 --bump 0.02`。
    """
    if args._local is None or args.bump <= 0:
        return N
    lx, ly = args._local[:, 0], args._local[:, 1]
    d = 0.01
    def grad(freq, seed, amp):
        def v(x, y): return value_noise(x, y, freq, seed)
        gx = (v(lx + d, ly) - v(lx - d, ly)) / (2 * d)
        gy = (v(lx, ly + d) - v(lx, ly - d)) / (2 * d)
        return gx * amp, gy * amp
    gx, gy = grad(9.0, 21, 1.0)   # 只留低频大起伏（褶皱）；30 频率的细纹会读成"草皮纹"，去掉

    e1 = np.array([1.0, 0.0, 0.0]); e1 = e1 - UP * (e1 @ UP); e1 /= np.linalg.norm(e1)
    e2 = np.cross(UP, e1); e2 /= np.linalg.norm(e2)
    T1 = np.cross(UP, N)
    ln = np.linalg.norm(T1, axis=1)
    ok = ln > 1e-4
    T1[ok] = T1[ok] / ln[ok, None]
    T1[~ok] = e1
    T2 = np.cross(N, T1)
    amp = args.bump
    Np = N + amp * (gx[:, None] * T1 + gy[:, None] * T2)
    return Np / np.maximum(np.linalg.norm(Np, axis=1, keepdims=True), 1e-9)


def load_bowl_cylinder(bowl_path):
    """从碗点云本身量出接触阴影用的圆柱：底心 / 平面半径 / 高度。"""
    Pb, _ = load_points(bowl_path)
    h = (Pb - Pb.mean(0)) @ UP
    lo = np.percentile(h, 8)
    bottom = Pb[h <= lo]
    center = bottom.mean(0)
    d = Pb - center
    perp = d - np.outer(d @ UP, UP)
    radius = float(np.percentile(np.linalg.norm(perp, axis=1), 96))
    height = float(np.percentile(h, 99) - lo)
    return center, radius, height


def bowl_shadow_mult(P, bowl_path, args):
    """碗在桌面上的接触阴影 + AO 环，用碗点云的实际位置/尺寸算（不再手填圆柱）。

    阴影用「光线到圆柱轴的距离」做平滑衰减（比硬命中 + 半影圆柱柔和），
    再叠一个从碗底边缘向外指数淡出的接触 AO 环 → 碗与影子连续接上。
    """
    center, radius, height = load_bowl_cylinder(bowl_path)
    L = -KEY_D                               # 指向光源（KEY_D 是光线传播方向）
    Lp = L - UP * (L @ UP); lp2 = float(Lp @ Lp)
    q = P - center
    along = q @ UP
    perp = q - np.outer(along, UP)
    r_planar = np.linalg.norm(perp, axis=1)

    # 光线到圆柱轴最近点的距离（软阴影边界）
    t = -(perp @ Lp) / lp2
    a_star = along + t * float(L @ UP)
    perp_star = perp + np.outer(t, Lp)
    d_star = np.linalg.norm(perp_star, axis=1)
    sig = max(1e-4, args.shadow_soft_m)
    edge = 1.0 - np.clip((d_star - (radius - sig)) / (2.0 * sig), 0.0, 1.0)   # 1=影内
    in_h = np.clip((a_star + sig) / (2 * sig), 0, 1) * (1.0 - np.clip((a_star - (height - sig)) / (2 * sig), 0, 1))
    hard = edge * in_h

    # 接触 AO 环：从碗底边缘向外指数淡出（贴得越近越暗）
    contact = 1.0 - args.contact_strength * np.exp(
        -np.maximum(r_planar - radius * 0.92, 0.0) / (radius * 0.55))
    shadow = 1.0 - args.shadow_strength * hard
    mult = np.clip(contact * shadow, 0.20, 1.0)[:, None]
    print(f"  shadow: bowl base {center.round(3)} R={radius:.3f}m H={height:.3f}m  "
          f"shadowed {(hard > 0.5).mean()*100:.1f}%  mult mean {mult.mean():.3f} min {mult.min():.3f}")
    return mult


def shade(P, N, M, C, args, eye):
    Ns = shaded_normal(args, N)          # 桌面纹理的法线微扰（只影响光照，不改几何）
    view = eye[None, :] - P
    view /= np.maximum(np.linalg.norm(view, axis=1, keepdims=True), 1e-9)
    lam = np.maximum(-(Ns @ KEY_D), 0)[:, None]
    top = np.maximum(-(Ns @ SGN_D), 0)[:, None]
    rim = np.power(1.0 - np.maximum((Ns * view).sum(1), 0.0), 3.0)[:, None] * 0.35
    base = (AMB[None, :] + KEY_C[None, :] * lam * KEY_I
            + SGN_C[None, :] * top * SGN_I + SGN_C[None, :] * rim
            + _rig.practical_term(P, Ns)) * args.base_scale

    L = args._L
    E = irradiance_from_sh(L, Ns) * args.env_diffuse
    R = view - 2.0 * (view * Ns).sum(1)[:, None] * Ns
    R /= np.maximum(np.linalg.norm(R, axis=1, keepdims=True), 1e-9)
    refl = sample_env(args._env_spec, R, *args._env_frame) * args.env_spec
    ndv = np.clip((Ns * view).sum(1), 0, 1)[:, None]
    fres = 0.04 + 0.96 * np.power(1.0 - ndv, 5)
    # 塑料反光：真实 Fresnel 太弱（俯视桌面 F≈0.04，看不出梯度），这里做成
    # "环境反射可见"的风格化项：refl × gain × 轻微视角增强。这是桌面出现
    # "靠招牌那侧亮、背光侧暗"的空间梯度的主要来源。
    sheen = refl * args.refl_gain * (0.55 + 0.45 * np.power(1.0 - ndv, 3))

    ao = np.ones((len(P), 1))
    under = (N @ UP) < -0.15
    ao[under] = 0.45
    # 顶面靠边 1.5 cm 轻微压暗（与碗的接触阴影由运行时负责）
    if args.top_h is not None:
        near_top = np.abs(((P - args._origin) @ UP) - args.top_h) < 0.02
        if args._local is not None:
            lx = np.abs(args._local[:, 0]); ly = np.abs(args._local[:, 1])
            edge = near_top & ((lx > 0.585) | (ly > 0.285))
            ao[edge] *= 0.82

    out = C * (base * ao + E * ao) + (sheen + refl * fres * args.spec_gain) * ao
    if getattr(args, "debug", False):
        m = (N @ UP) > 0.8
        for name, v in [("base", base), ("E", E), ("refl", refl), ("sheen", sheen), ("ao", ao)]:
            print(f"  [dbg] top {name}: mean {v[m].mean(0).round(4)} std {v[m].std(0).round(4)}")
        print(f"  [dbg] sheen contribution: mean {np.abs(sheen[m]*ao[m]).mean():.4f} "
              f"max {np.abs(sheen[m]*ao[m]).max():.4f}")
    return np.clip(out, 0.0, 1.0)


def write_bin(path, P, C, size):
    t = (np.log(size) - LN_LO) / (LN_HI - LN_LO)
    sb = np.clip(np.rint(t * 254) + 1, 1, 255).astype(np.uint8)
    rec = np.empty(len(P), dtype=np.dtype([("xyz", "<f4", 3), ("rgb", "u1", 3), ("s", "u1")]))
    rec["xyz"] = P.astype(np.float32)
    rec["rgb"] = (np.clip(C, 0, 1) * 255).astype(np.uint8)
    rec["s"] = sb
    open(path, "wb").write(rec.tobytes())


# ---- 运行时受光版（--lit）：20 字节/点 = 反照率 + 八面体法线 ----
# 为什么在**这个**工具里加：绿桌的"绿"和桌面的污渍/褶皱都在这一条烘焙链上
# （顶点色 × albedo-mul × 桌面纹理 × despeckle）。换成 bake_local_lit 重烘，
# 反照率会走另一条口径，桌子会变颜色。所以 lit 版必须从同一个 Ct 出去。
#
# 和 16 字节版的区别：
#   * rgb 写的是**反照率**（Ct），不是受光后的颜色 —— 运行时会乘 litShade()；
#   * 多两个字节的八面体法线，用**和烘焙同一套** Ns（含桌面纹理的法线微扰），
#     所以明暗形状与旧版一致，只是从"烘死"变成了"每帧算"；
#   * 不乘碗的接触阴影 / under-AO：这两件现在由运行时阴影通道负责，烘进去会双重压暗。
REC_LIT = np.dtype([("xyz", "<f4", 3), ("rgb", "u1", 3), ("s", "u1"),
                    ("nrm", "u1", 2), ("pad", "u1", 2)])


def oct_encode(N):
    n = N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)
    p = n / np.maximum(np.abs(n).sum(1, keepdims=True), 1e-9)
    neg = p[:, 2] < 0
    ox = (1.0 - np.abs(p[:, 1])) * np.where(p[:, 0] >= 0, 1.0, -1.0)
    oy = (1.0 - np.abs(p[:, 0])) * np.where(p[:, 1] >= 0, 1.0, -1.0)
    ex = np.where(neg, ox, p[:, 0])
    ey = np.where(neg, oy, p[:, 1])
    return np.clip(np.rint((np.stack([ex, ey], 1) * 0.5 + 0.5) * 255.0), 0, 255).astype(np.uint8)


def write_bin_lit(path, P, albedo, N, size):
    t = (np.log(size) - LN_LO) / (LN_HI - LN_LO)
    sb = np.clip(np.rint(t * 254) + 1, 1, 255).astype(np.uint8)
    rec = np.empty(len(P), dtype=REC_LIT)
    rec["xyz"] = P.astype(np.float32)
    rec["rgb"] = (np.clip(albedo, 0, 1) * 255).astype(np.uint8)
    rec["s"] = sb
    rec["nrm"] = oct_encode(N)
    rec["pad"] = 0
    open(path, "wb").write(rec.tobytes())


def top_gradient_map(paths, out_png, nx=160, ny=90):
    """顶面颜色梯度图：两版（改前/改后）并排，颜色即烘焙后的桌面颜色。"""
    from PIL import Image, ImageDraw
    panels = []
    for path in paths:
        P, C = load_points(path)
        # 世界 → 桌面局部（只用到水平面内的两个轴；这里用世界 x/z 近似，桌子 yaw 44.5° 也仍是平面网格）
        up = UP
        e1, e2 = env_frame()
        x = P @ e1; y = P @ e2
        # 只取顶面：沿 UP 最高的那一层（按 UP 高度分位取上 60% 里最高 2 cm 带）
        h = P @ UP
        hi = np.percentile(h, 99.0)
        m = h > hi - 0.02
        if m.sum() < 100:
            m = h > np.percentile(h, 90)
        x, y, c = x[m], y[m], C[m]
        x0, x1 = np.percentile(x, [1, 99]); y0, y1 = np.percentile(y, [1, 99])
        img = np.zeros((ny, nx, 3)); cnt = np.zeros((ny, nx))
        ix = np.clip(((x - x0) / (x1 - x0) * (nx - 1)).astype(int), 0, nx - 1)
        iy = np.clip(((y - y0) / (y1 - y0) * (ny - 1)).astype(int), 0, ny - 1)
        np.add.at(img, (iy, ix), c); np.add.at(cnt, (iy, ix), 1)
        img[cnt > 0] /= cnt[cnt > 0][..., None]
        img = fill_holes(img, cnt > 0, iters=6)
        panels.append(img)
    gap = 10
    W = nx * 2 + gap; H = ny
    canvas = np.zeros((H, W, 3))
    canvas[:, :nx] = panels[0]; canvas[:, nx + gap:] = panels[1]
    im = Image.fromarray((np.clip(canvas, 0, 1) * 255).astype(np.uint8))
    im = im.resize((W * 4, H * 4), Image.NEAREST)
    im.save(out_png)
    return panels


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--obj", required=True)
    ap.add_argument("--scene", required=True)
    ap.add_argument("--extra", default=None, help="额外加入环境图的点云（逗号分隔，如碗）")
    ap.add_argument("--out", required=True)
    ap.add_argument("--out-white", default=None)
    ap.add_argument("--out-white-flat", default=None, help="白桌·无纹理版（A/B 的 before）")
    ap.add_argument("--bowl", default=None, help="碗点云（B01_bowl.bin）：用它实际位置/尺寸烘接触阴影")
    ap.add_argument("--shadow-strength", type=float, default=0.52)
    ap.add_argument("--shadow-soft", type=float, default=1.12, help="半影半径倍数（旧参数，保留）")
    ap.add_argument("--shadow-soft-m", type=float, default=0.032, help="软阴影边缘宽度（米）")
    ap.add_argument("--contact-strength", type=float, default=0.45, help="接触 AO 环强度")
    ap.add_argument("--texture-strength", type=float, default=1.0, help="桌面反照率噪声强度（0 = 平）")
    ap.add_argument("--bump", type=float, default=0.02, help="纹理的法线微扰强度（0 = 不扰）")
    ap.add_argument("--gradient-out", default=None, help="改前/改后顶面颜色梯度图 PNG")
    ap.add_argument("--gradient-before", default=None, help="改前的 bin（放进梯度图左栏）")
    ap.add_argument("--report", default=None)
    ap.add_argument("--spacing", type=float, default=0.0025)
    ap.add_argument("--place", default=None, help="x,y,z,yaw_deg")
    ap.add_argument("--cull", action="store_true")
    ap.add_argument("--eye", default=None, help="x,y,z；默认取 P2/P3 中点")
    ap.add_argument("--env-diffuse", type=float, default=0.85)
    ap.add_argument("--env-spec", type=float, default=1.0)
    ap.add_argument("--spec-gain", type=float, default=0.0, help="真实 Fresnel 高光（很弱，默认 0）")
    ap.add_argument("--refl-gain", type=float, default=1.0, help="环境反射（风格化塑料反光）强度")
    ap.add_argument("--base-scale", type=float, default=0.92, help="解析光（主光/招牌光）整体缩放")
    ap.add_argument("--albedo-mul", type=float, default=1.0)
    ap.add_argument("--white-base", default="0.80,0.78,0.72", help="白桌版 M_TableGreen 的反照率（sRGB）")
    ap.add_argument("--despeckle", action="store_true",
                    help="清洗指定材质顶点色里的白点（源资产在桌沿留了 20 个近白顶点，2.5mm 采样后会变成白斑）")
    ap.add_argument("--despeckle-mat", default="M_TableGreen")
    ap.add_argument("--despeckle-thr", type=float, default=0.40, help="亮度超过它就算白点")
    ap.add_argument("--seed", type=int, default=39229)
    ap.add_argument("--oversample", type=float, default=2.5)
    ap.add_argument("--no-shade", action="store_true")
    ap.add_argument("--lit", action="store_true",
                    help="输出 20 字节/点（反照率 + 八面体法线），给运行时受光用。"
                         "反照率与 16 字节版同一个 Ct（顶点色 × albedo-mul × 桌面纹理），"
                         "所以换过去颜色不会变；碗的接触阴影/under-AO 不再烘进来（归阴影通道）")
    ap.add_argument("--debug", action="store_true")
    a = ap.parse_args()

    rng = np.random.default_rng(a.seed)
    V, F, fmats, cols, vc = load_obj(a.obj)

    # 源资产白点清洗：M_TableGreen 的顶点色里混了 20 个近白顶点（桌沿一条白边），
    # 2.5 mm 采样 + 10 px 点径下会被放大成"桌面白斑"。用该材质中位色替换，保住绿色。
    if a.despeckle and vc is not None:
        ids = set()
        for f, m in zip(F, fmats):
            if m == a.despeckle_mat:
                ids.update(int(i) for i in f)
        ids = np.array(sorted(ids))
        if len(ids):
            vc = vc.copy()
            lum = vc[ids] @ np.array([0.2126, 0.7152, 0.0722])
            med = np.median(vc[ids], axis=0)
            bad = ids[lum > a.despeckle_thr]
            vc[bad] = med
            print(f"  despeckle {a.despeckle_mat}: {len(ids)} verts, replaced {len(bad)} (lum>{a.despeckle_thr}) -> {med.round(3)}")
    P, N, C, M = sample_surface(V, F, fmats, cols, vc, a.spacing, a.oversample, rng)
    print(f"raw samples {len(P):,}")
    P, N, C, M = voxel_thin(P, N, C, M, a.spacing)
    print(f"after voxel thinning {len(P):,}  (spacing {a.spacing*1000:.2f} mm)")

    # 局部坐标 → 世界坐标（与 embed_model_v2 的 --place 一致）
    local = P.copy()
    eye = np.array([float(x) for x in a.eye.split(",")]) if a.eye else EYE_BAKE
    if a.place:
        px, py, pz, yaw = [float(x) for x in a.place.split(",")]
        ya = math.radians(yaw)
        f = np.array([math.sin(ya), 0.0, math.cos(ya)])
        f = f - UP * (f @ UP); f /= np.linalg.norm(f)
        r = np.cross(UP, f); r /= np.linalg.norm(r)
        origin = np.array([px, py, pz])
        P = origin[None, :] + P[:, :1] * r + P[:, 1:2] * (-f) + P[:, 2:3] * UP
        N = N[:, :1] * r + N[:, 1:2] * (-f) + N[:, 2:3] * UP
        N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)
        if a.cull:
            facing = (N * (eye[None, :] - P)).sum(1)
            m = facing > 0.0
            P, N, C, M, local = P[m], N[m], C[m], [M[i] for i in range(len(M)) if m[i]], local[m]
            print(f"backface culled → {len(P):,}")
    else:
        origin = None

    # 桌面最高点高度（沿 UP）
    top_h = None
    if origin is not None:
        h = (P - origin) @ UP
        top_h = float(np.percentile(h, 99.0))
    a.top_h = top_h
    a._origin = origin if origin is not None else np.zeros(3)
    a._local = local if origin is not None else None

    # 环境图（从桌面略上方看出去）
    env_origin = (origin + UP * (top_h + 0.12)) if origin is not None else np.zeros(3)
    scene_paths = [a.scene] + ([x.strip() for x in a.extra.split(",") if x.strip()] if a.extra else [])
    env, env_spec, frame = build_env(scene_paths, env_origin)
    e1, e2, nx, ny = frame
    a._env_spec = env_spec
    a._env_frame = (e1, e2, nx, ny)
    L = env_sh(env, e1, e2, nx, ny)
    a._L = L
    print(f"env: {nx}x{ny}  SH L00={L[0].round(3)}")

    # 桌面反照率噪声（低频污渍/磨损 + 每点颗粒）与碗的接触阴影/AO（用碗点云实测尺寸）
    tex = make_table_texture(a._local, a.texture_strength)
    shadow = bowl_shadow_mult(P, a.bowl, a) if a.bowl else np.ones((len(P), 1))

    def bake(Cin, out_path, texture=True):
        Ct = Cin * (tex if (texture and len(tex)) else 1.0)
        if a.lit:
            # 运行时受光版：只写反照率 + 法线（含纹理微扰），受光留给着色器。
            # 不乘 shadow / ao —— 那是阴影通道的活，烘进来会双重压暗。
            write_bin_lit(out_path, P, np.clip(Ct, 0, 1), shaded_normal(a, N), a.spacing)
            return np.clip(Ct, 0, 1)
        if a.no_shade:
            out = np.clip(Ct, 0, 1)
        else:
            out = shade(P, N, M, Ct, a, eye)
        out = np.clip(out * shadow, 0, 1)      # 阴影压的是受光后的结果
        write_bin(out_path, P, out, a.spacing)
        return out

    C_green = np.clip(C * a.albedo_mul, 0, 1)
    out_green = bake(C_green, a.out)
    print(f"wrote {a.out}: {len(P):,} pts  mean rgb {out_green.mean(0).round(3)}")

    white = np.array([float(x) for x in a.white_base.split(",")])
    Cw = C.copy()
    m_table = np.array([m == "M_TableGreen" for m in M])
    Cw[m_table] = white
    Cw = np.clip(Cw * a.albedo_mul, 0, 1)

    # A/B 的 before：白桌、无纹理，但带同一份接触阴影 → 只差纹理
    out_white_flat = None
    if a.out_white_flat:
        out_white_flat = bake(Cw, a.out_white_flat, texture=False)
        print(f"wrote {a.out_white_flat}: mean rgb {out_white_flat.mean(0).round(3)}  (flat, no texture)")

    out_white = None
    if a.out_white:
        out_white = bake(Cw, a.out_white)
        print(f"wrote {a.out_white}: mean rgb {out_white.mean(0).round(3)}  (M_TableGreen 点 {m_table.sum():,})")

    # 顶面颜色统计：改前 bin（如果给了 gradient-out 的前身）会自动读
    if a.gradient_out:
        paths = ([a.gradient_before] if a.gradient_before else []) + [a.out]
        panels = top_gradient_map(paths, a.gradient_out)
        for i, pan in enumerate(panels):
            m = pan.reshape(-1, 3); m = m[m.sum(1) > 0]
            if len(m) > 10:
                print(f"  gradient panel {i}: mean {m.mean(0).round(3)} std {m.std(0).round(4)}")
        print("gradient map →", a.gradient_out)

    if a.report:
        rep = {
            "obj": a.obj, "points": int(len(P)), "spacing_m": a.spacing,
            "rig": {"version": _rig.RIG_VERSION, "hash": _rig.RIG_HASH},
            "place": a.place, "eye": eye.tolist(),
            "env_diffuse": a.env_diffuse, "env_spec": a.env_spec,
            "refl_gain": a.refl_gain, "base_scale": a.base_scale,
            "mean_rgb": out_green.mean(0).round(4).tolist(),
            "top": {},
        }
        m_top = (N @ UP) > 0.8
        if m_top.sum() > 10:
            rep["top"]["n"] = int(m_top.sum())
            rep["top"]["mean"] = out_green[m_top].mean(0).round(4).tolist()
            rep["top"]["std"] = out_green[m_top].std(0).round(4).tolist()
            lum = out_green[m_top] @ np.array([0.2126, 0.7152, 0.0722])
            rep["top"]["luma_p05_p95"] = np.percentile(lum, [5, 95]).round(4).tolist()
        json.dump(rep, open(a.report, "w", encoding="utf-8"), ensure_ascii=False, indent=2)
        print("report →", a.report)


if __name__ == "__main__":
    main()
