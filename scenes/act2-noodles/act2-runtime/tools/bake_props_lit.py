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

# OBJ 资产在**局部**是 Z 朝上（Blender 约定）；UP 是世界坐标的"上"。
# 采样、抽稀、预过滤都发生在 --place 之前，那时光线还没转到世界，
# 所以"朝上"必须拿 LOCAL_UP 去点，不能拿 UP —— 这两个是不同的向量。
LOCAL_UP = np.array([0.0, 0.0, 1.0])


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


def sample_uv_color(vt, ft_pick, texs, mats_pick, r1, r2, cols, uv_out=None):
    """按重心权重插值 UV，再按材质查贴图。没有贴图的材质退回 Kd。

    uv_out：可选 list，给了就把插值出的 (n,2) UV 塞进去 —— 法线微扰
    （tex_bump_normals）要用同一份 UV，不能自己再插一遍（两次浮点插值不保证同值）。
    """
    uv3 = vt[ft_pick]                                    # (n, 3, 2)
    uv = ((1 - r1)[:, None] * uv3[:, 0]
          + (r1 * (1 - r2))[:, None] * uv3[:, 1]
          + (r1 * r2)[:, None] * uv3[:, 2])
    if uv_out is not None:
        uv_out.append(uv)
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


def corner_normals(V, F, angle_deg):
    """按角度阈值求每个面的三个角法线：同一平滑组内平均，硬边保持硬。

    为什么需要：烘焙工具原来是逐面法线。低模 CAD 件（T01，4,692 面但都是大平面）
    逐面法线正合适；Tripo 扫描件 8,621 面、平均边长 1.6 cm、全平滑着色，
    逐面法线会在桌腿和圆角上一圈圈显棱 —— 而桌子现在走**动态实时光照**，
    明暗完全由法线决定，棱面会被放大。
    """
    A, B, C = V[F[:, 0]], V[F[:, 1]], V[F[:, 2]]
    cr = np.cross(B - A, C - A)
    fn = cr / np.maximum(np.linalg.norm(cr, axis=1, keepdims=True), 1e-12)
    cos_t = math.cos(math.radians(angle_deg))
    nV = len(V)
    adj = [[] for _ in range(nV)]
    for fi in range(len(F)):
        for v in F[fi]:
            adj[int(v)].append(fi)
    out = np.empty((len(F), 3, 3), dtype=np.float64)
    for fi in range(len(F)):
        nf = fn[fi]
        for c, v in enumerate(F[fi]):
            acc = np.zeros(3)
            for g in adj[int(v)]:
                if float(fn[g] @ nf) >= cos_t:
                    acc += fn[g]
            L = float(np.linalg.norm(acc))
            out[fi, c] = acc / L if L > 1e-9 else nf
    return out


def _bilin(img, uvq):
    """单通道双线性采样（UV 的 v 轴朝上，图像行朝下，所以 y 翻一次）。"""
    Hh, Ww = img.shape
    x = np.clip(uvq[:, 0], 0.0, 0.999999) * (Ww - 1)
    y = np.clip(1.0 - uvq[:, 1], 0.0, 0.999999) * (Hh - 1)
    x0 = x.astype(np.int64); y0 = y.astype(np.int64)
    x1 = np.minimum(x0 + 1, Ww - 1); y1 = np.minimum(y0 + 1, Hh - 1)
    fx = (x - x0); fy = (y - y0)
    return (img[y0, x0] * (1 - fx) * (1 - fy) + img[y0, x1] * fx * (1 - fy)
            + img[y1, x0] * (1 - fx) * fy + img[y1, x1] * fx * fy)


def tex_bump_normals(N, aux, texs, V, F, VT, FT, mats, strength, eps_texel=1.5,
                     tilt_cap_deg=35.0):
    """从贴图亮度的**高频**推法线微扰，烘进八面体法线（不改几何、不加点）。

    为什么值得做：桌面点距 2 mm、贴图 0.9 mm/texel。--tex-mip 预过滤把 1 mm 级的
    喷塑颗粒平均掉了 —— 它在**颜色**上留不下来，但可以留给**法线**：明暗随光照变化，
    眼睛读成"表面有细颗粒"。这是点云里几乎唯一"免费"的高频细节。

    strength：每单位亮度差对应的世界位移（米）—— 本质是坡度，不是位移幅度。
      0.0003 很含蓄，0.001 看得出糙，0.003 以上就开始像搓衣板了。
    梯度用 ±1.5 texel 的中心差分算，天然把 1 texel 的噪点压掉一半（正是我们要的那一半），
    再按 tilt_cap_deg 钳制单点倾角，保证不会出现刺。
    """
    uv = aux.get('uv'); face = aux.get('face')
    if uv is None or face is None:
        print("  [warn] tex-bump：这条路径没有 UV，跳过")
        return N
    m = np.array(mats, dtype=object)
    Np = N.copy()
    cap = math.tan(math.radians(tilt_cap_deg))
    LUMA = np.array([0.2126, 0.7152, 0.0722])
    for name in set(m.tolist()):
        tex = texs.get(name)
        if tex is None:
            continue
        sel = np.where(m == name)[0]
        if not len(sel):
            continue
        H, W = tex.shape[:2]
        lum_tex = tex @ LUMA
        # --- 逐面 UV 雅可比（只算被抽中的面）---
        uf, inv = np.unique(face[sel], return_inverse=True)
        tri = V[F[uf]]; quv = VT[FT[uf]]
        e1 = tri[:, 1] - tri[:, 0]; e2 = tri[:, 2] - tri[:, 0]
        d1 = quv[:, 1] - quv[:, 0]; d2 = quv[:, 2] - quv[:, 0]
        den = d1[:, 0] * d2[:, 1] - d1[:, 1] * d2[:, 0]
        bad = np.abs(den) < 1e-12
        den = np.where(bad, 1.0, den)
        Tu = (e1 * d2[:, 1:2] - e2 * d1[:, 1:2]) / den[:, None]
        Tv = (-e1 * d2[:, 0:1] + e2 * d1[:, 0:1]) / den[:, None]
        Tu[bad] = 0.0; Tv[bad] = 0.0
        ltu = np.linalg.norm(Tu, axis=1); ltv = np.linalg.norm(Tv, axis=1)
        ok = (ltu > 1e-9) & (ltv > 1e-9)
        Tu_i, Tv_i = Tu[inv], Tv[inv]
        ltu_i, ltv_i = ltu[inv], ltv[inv]
        ok_i = ok[inv]
        t1 = Tu_i / np.maximum(ltu_i, 1e-12)[:, None]
        Tv_o = Tv_i - t1 * np.sum(t1 * Tv_i, axis=1)[:, None]
        t2 = Tv_o / np.maximum(np.linalg.norm(Tv_o, axis=1), 1e-12)[:, None]
        UV = uv[sel]
        duv = eps_texel / float(W)
        du = np.array([[duv, 0.0]]); dv = np.array([[0.0, duv]])
        Lpu = _bilin(lum_tex, UV + du); Lmu = _bilin(lum_tex, UV - du)
        Lpv = _bilin(lum_tex, UV + dv); Lmv = _bilin(lum_tex, UV - dv)
        # 世界步长 = duv * |Tu|（米）→ 每米亮度梯度
        gu = (Lpu - Lmu) / (2.0 * duv * np.maximum(ltu_i, 1e-9))
        gv = (Lpv - Lmv) / (2.0 * duv * np.maximum(ltv_i, 1e-9))
        grad = gu[:, None] * t1 + gv[:, None] * t2
        grad[~ok_i] = 0.0
        # 投到**法线的切平面**上：t1/t2 是逐面切向，而 N 是角平滑后的法线，
        # 两者在棱上不共面。不投影的话，梯度沿 N 的正向分量会把倾角顶到
        # atan 之上（实测出现过 41° 的刺，钳制形同虚设）。
        Nsel = Np[sel]
        grad -= Nsel * np.sum(Nsel * grad, axis=1)[:, None]
        # 钳制单点倾角，避免 UV 拉伸处出现刺
        gl = np.linalg.norm(grad, axis=1, keepdims=True)
        if strength > 0:
            np.minimum(1.0, (cap / strength) / np.maximum(gl, 1e-9), out=gl)
        grad *= gl
        n = Nsel - strength * grad
        Np[sel] = n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
        if np.any(sel):
            tilt = np.degrees(np.arccos(np.clip(np.sum(N[sel] * Np[sel], 1), -1, 1)))
            print(f"  tex-bump {name}: strength {strength:g} m  "
                  f"tilt mean {tilt.mean():.2f}°  p95 {np.percentile(tilt,95):.2f}°  "
                  f"max {tilt.max():.2f}°  (cap {tilt_cap_deg:g}°)")
    return Np


def sample_surface(V, F, fmats, cols, vc, spacing, oversample, rng, vw=None,
                   vt=None, ft=None, texs=None, spacing_up=None, up_cos=0.8,
                   corner=None, local_up=None, aux=None):
    """表面采样。

    vw：可选的"每顶点骨骼权重"，形状 (顶点数, 骨骼数)，行和为 1。
        给了就额外返回每个采样点的 (4 个骨骼索引 + 4 个权重) —— 形状 (n, 8)。
        重心插值出"20 根骨的完整权重向量"，再取最大的 4 根重新归一化。
        不做"索引插值"（索引是没有意义的整数），这是点云蒙皮的标准做法。
        不给 vw 时行为与以前完全一致（返回 4 元组）。

    spacing_up / up_cos：**分区点距**。法线与 UP 的夹角余弦 ≥ up_cos 的面
        （桌面、台面这类俯视可见的 hero 面）用 spacing_up，其余用 spacing。
        只改"每张面分到多少个采样点"的权重（area/spacing²），返回值和以前一样；
        抽稀时用同样的判据还原每个点自己的 spacing（见 voxel_thin_var）。
        不给 spacing_up 时逐面权重与以前逐位相同。

    local_up：判定"朝上"用的**局部**上方向（默认 +Z，即 Blender 导出的 OBJ 约定）。
        注意不是世界 UP —— 这一层还在 --place 之前的局部坐标里。

    corner：可选 (n_face, 3, 3) 的角法线（见 corner_normals）。给了就按重心
        插值出平滑法线；不给则用逐面法线（旧行为）。低模 CAD 件逐面法线就够，
        扫描件（全平滑、面边长 1.6 cm）走逐面会显棱。
    """
    A, B, C = V[F[:, 0]], V[F[:, 1]], V[F[:, 2]]
    cr = np.cross(B - A, C - A)
    if local_up is None:
        local_up = LOCAL_UP
    else:
        local_up = np.asarray(local_up, dtype=np.float64)
        local_up = local_up / max(float(np.linalg.norm(local_up)), 1e-12)
    area = 0.5 * np.linalg.norm(cr, axis=1)
    nrm = cr / np.maximum(np.linalg.norm(cr, axis=1, keepdims=True), 1e-12)
    keep = area > 1e-12
    A, B, C, area, nrm = A[keep], B[keep], C[keep], area[keep], nrm[keep]
    cn = corner[keep] if corner is not None else None
    fmats = [m for m, k in zip(fmats, keep) if k]
    # 逐面点距：朝上的 hero 面更密（局部空间 → 用 LOCAL_UP）
    if spacing_up is not None and spacing_up > 0:
        sp_face = np.where((nrm @ local_up) >= up_cos, spacing_up, spacing)
    else:
        sp_face = np.full(len(area), spacing, dtype=np.float64)
    w = area / (sp_face ** 2)                 # ∝ 每张面要多少个点
    total = w.sum()
    n_target = max(1, int(total * oversample))
    pick = rng.choice(len(area), size=n_target, p=w / total)
    r1 = np.sqrt(rng.random(n_target)); r2 = rng.random(n_target)
    P = (1 - r1)[:, None] * A[pick] + (r1 * (1 - r2))[:, None] * B[pick] + (r1 * r2)[:, None] * C[pick]
    if cn is not None:
        N = ((1 - r1)[:, None] * cn[pick, 0] + (r1 * (1 - r2))[:, None] * cn[pick, 1]
             + (r1 * r2)[:, None] * cn[pick, 2])
        N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)
    else:
        N = nrm[pick]
    if vc is not None:
        Pv = vc[F[keep][pick].ravel()].reshape(len(pick), 3, 3)
        Col = (1 - r1)[:, None] * Pv[:, 0] + (r1 * (1 - r2))[:, None] * Pv[:, 1] + (r1 * r2)[:, None] * Pv[:, 2]
    elif texs and ft is not None and vt is not None:
        # 贴图物件：颜色在 UV 图集里（AI/扫描模型都是这条路），按重心坐标插 UV 再双线性采样
        _uvcap = [] if aux is not None else None
        Col = sample_uv_color(vt, ft[keep][pick], texs, [fmats[i] for i in pick], r1, r2, cols,
                              uv_out=_uvcap)
        if aux is not None:
            # 每点对应的**原始 F 行号**（不是顶点三元组）：法线微扰要按面查 UV 雅可比
            aux['uv'] = _uvcap[0] if _uvcap else None
            aux['face'] = np.where(keep)[0][pick]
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


def voxel_thin_var(P, N, C, M, sp):
    """按**每个点自己的 spacing** 抽稀（分区点距用）。

    不能直接用 voxel_thin：那会把所有点塞进同一张格子，细点（2 mm）会被
    粗点（4 mm）的格子顺手吃掉，桌面白烘。这里给每个 spacing 段一个独立的
    bucket 位，等于"每段各抽各的"，两类点在接缝处各自保留。
    """
    s = np.asarray(sp, dtype=np.float64)
    r = np.round(np.log2(s / s.min()) * 4.0).astype(np.int64)     # spacing 分桶
    q = np.floor((P - P.min(0)) / s[:, None]).astype(np.int64)
    key = np.stack([r, q[:, 0], q[:, 1], q[:, 2]], 1)
    _, first = np.unique(key, axis=0, return_index=True)
    first = np.sort(first)                                        # 保持确定性顺序
    return P[first], N[first], C[first], [M[i] for i in first], s[first]


# ---------------------------------------------------------------- 贴图预过滤
# 为什么必须有：2048² 图集摊到 1 m 桌面是 0.9 mm/texel，而点在 2 mm 间距。
# 直接按点采样 = 每个点随机抓一个 texel，1 mm 的喷塑颗粒退化成**逐点随机抖动**
# （就是 2026-11-16 那次"满桌灰白麻点"）。先把贴图面积平均到点距，噪点消失、
# 污渍和接缝留下 —— 这一步不能省，也不能用最近邻顶替。
def uv_texel_density(V, F, vt, ft, mask=None):
    """(uv_area / area3d) 之比 → 拼上 W·H 就是 texels per metre。

    UV 图集是**非均匀**的：桌面占 0.21 UV 面积却对应 0.69 m²，而金属框的长条
    是拉伸的。所以密度要按"实际会被采样的那批面"算，不能拿整张图平均。
    """
    tri = V[F]
    a3 = 0.5 * np.linalg.norm(np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]), axis=1)
    uv = vt[ft]
    a = uv[:, 1] - uv[:, 0]; b = uv[:, 2] - uv[:, 0]
    auv = 0.5 * np.abs(a[:, 0] * b[:, 1] - a[:, 1] * b[:, 0])
    if mask is not None:
        a3, auv = a3[mask], auv[mask]
    tot3 = float(a3.sum())
    if tot3 <= 1e-12:
        return None
    return float(auv.sum()) / tot3          # uv 面积 / m²


def srgb_to_linear(x):
    x = np.clip(x, 0.0, 1.0)
    return np.where(x <= 0.04045, x / 12.92, np.power((x + 0.055) / 1.055, 2.4))


def box_downsample_srgb(tex, factor):
    """把 sRGB 贴图按 factor 做**面积平均**（在 linear 光里平均，再转回 sRGB）。

    直接在 sRGB 上平均会系统性偏暗（2× 时约 −7%）：gamma 曲线的凸性。
    """
    if factor is None or factor <= 1.001:
        return tex
    from PIL import Image
    H, W = tex.shape[:2]
    nw = max(1, int(round(W / factor))); nh = max(1, int(round(H / factor)))
    lin = srgb_to_linear(tex)
    chans = []
    for c in range(3):
        im = Image.fromarray(np.ascontiguousarray(lin[:, :, c].astype(np.float32)), mode="F")
        im = im.resize((nw, nh), Image.BOX)
        chans.append(np.asarray(im, dtype=np.float64))
    lin = np.stack(chans, -1)
    return linear_to_srgb(lin)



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


def write_bin_lit(path, P, albedo, N, size, rough=None, metal=None):
    t = (np.log(size) - LN_LO) / (LN_HI - LN_LO)
    sb = np.clip(np.rint(t * 254) + 1, 1, 255).astype(np.uint8)
    rec = np.empty(len(P), dtype=REC_LIT)
    rec["xyz"] = P.astype(np.float32)
    rec["rgb"] = (np.clip(albedo, 0, 1) * 255).astype(np.uint8)
    rec["s"] = sb
    rec["nrm"] = oct_encode(N)
    # pad 的两个字节：roughness / metalness。
    # **0 表示"未设置"** —— 老 bin 全是 0，着色器见到 0 就退回该材质原来的常量，
    # 于是已烘的 40 个道具渲染逐字节不变；新烘的资产才走这两个通道。
    if rough is None and metal is None:
        rec["pad"] = 0
    else:
        r = np.zeros(len(P)) if rough is None else np.asarray(rough, dtype=np.float64)
        m = np.zeros(len(P)) if metal is None else np.asarray(metal, dtype=np.float64)
        rec["pad"][:, 0] = np.clip(np.rint(np.clip(r, 0, 1) * 254) + 1, 1, 255).astype(np.uint8)
        rec["pad"][:, 1] = np.clip(np.rint(np.clip(m, 0, 1) * 254) + 1, 1, 255).astype(np.uint8)
    open(path, "wb").write(rec.tobytes())


def _smoothstep(e0, e1, x):
    """e0 < e1 时正常；e0 > e1 时反向（用来表达"低于阈值才是金属"）。"""
    t = (x - e0) / (e1 - e0) if abs(e1 - e0) > 1e-9 else (x - e0) * 1e9
    t = np.clip(t, 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def rough_metal_from_albedo(alb, a):
    """从反照率推 roughness / metalness（单材质扫描件的实用近似）。

    扫描件只有一张 albedo，没有 PBR 通道。但"喷塑面 vs 镀铬框"在这张图上分得
    很开：桌面是高饱和绿，金属框是低饱和灰，磨损露底的边缘是低饱和偏亮。
    于是用 **饱和度低 + 不太暗** 当金属掩码，喷塑面固定哑光。
    这不是物理正确，是为了让实时光 sheen 有地方落 —— 参数都可从命令行覆盖。
    """
    mx = alb.max(1); mn = alb.min(1)
    sat = np.where(mx > 1e-6, (mx - mn) / np.maximum(mx, 1e-6), 0.0)
    lum = alb @ np.array([0.2126, 0.7152, 0.0722])
    metal = (_smoothstep(a.metal_sat_hi, a.metal_sat_lo, sat)
             * _smoothstep(a.metal_lum_lo, a.metal_lum_hi, lum))
    metal = np.clip(metal * a.metal_gain, 0.0, 1.0)
    rough = a.paint_rough + (a.metal_rough - a.paint_rough) * metal
    return rough, metal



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
    ap.add_argument("--spacing-up", type=float, default=None,
                    help="朝上 hero 面（桌面）的点距，默认同 --spacing。"
                         "例：--spacing 0.004 --spacing-up 0.002 = 桌面 2mm、腿框 4mm")
    ap.add_argument("--up-cos", type=float, default=0.8, help="判定「朝上」的法线·UP 阈值")
    ap.add_argument("--tex-mip", action="store_true",
                    help="把 UV 贴图面积平均到点距再采样（linear 空间）。"
                         "不做这一步，高频颗粒会退化成逐点噪点（满桌麻点）")
    ap.add_argument("--tex-mip-mm", type=float, default=None,
                    help="预过滤目标尺寸（毫米），默认取 --spacing-up 或 --spacing")
    ap.add_argument("--tex-bump", type=float, default=0.0,
                    help="从贴图高频推法线微扰的强度（米/单位亮度）。"
                         "0 = 关。0.0003 含蓄 / 0.001 明显 / >0.003 过火。"
                         "不加点、不改几何，只把颗粒感从颜色搬到明暗上")
    ap.add_argument("--tex-bump-cap", type=float, default=35.0,
                    help="单点倾角上限（度），防 UV 拉伸处出刺")
    ap.add_argument("--normal-angle", type=float, default=0.0,
                    help="角法线平滑阈值（度）。0 = 逐面法线（旧行为）；"
                         "扫描件建议 40–50，低模 CAD 件保持 0")
    ap.add_argument("--rough-metal", action="store_true",
                    help="写 pad 两个字节：roughness / metalness（实时光 sheen 用）")
    ap.add_argument("--metal-sat-lo", type=float, default=0.10, help="饱和度低于它 → 判为金属")
    ap.add_argument("--metal-sat-hi", type=float, default=0.26, help="饱和度高于它 → 判为喷塑")
    ap.add_argument("--metal-lum-lo", type=float, default=0.14, help="亮度低于它 → 不算金属（暗处）")
    ap.add_argument("--metal-lum-hi", type=float, default=0.30, help="亮度高于它 → 可以算金属")
    ap.add_argument("--metal-gain", type=float, default=1.0)
    ap.add_argument("--paint-rough", type=float, default=0.78, help="喷塑面粗糙度")
    ap.add_argument("--metal-rough", type=float, default=0.34, help="金属面粗糙度")
    ap.add_argument("--place", default=None, help="x,y,z,yaw_deg")
    ap.add_argument("--cull", action="store_true")
    ap.add_argument("--cull-bias", type=float, default=0.0,
                    help="背面剔除的余弦阈值。0 = 老行为（只留正面）；"
                         "负值放宽（-0.2 连掠射面一起留，镜头微动不露洞）")
    ap.add_argument("--local-up", default="0,0,1",
                    help="OBJ 局部坐标里的上方向，默认 0,0,1（Blender Z-up）。"
                         "分区点距、贴图预过滤都按它判「朝上」")
    ap.add_argument("--eye", default=None, help="x,y,z；默认取 P2/P3 中点")
    ap.add_argument("--env-diffuse", type=float, default=0.85)
    ap.add_argument("--env-spec", type=float, default=1.0)
    ap.add_argument("--spec-gain", type=float, default=0.0, help="真实 Fresnel 高光（很弱，默认 0）")
    ap.add_argument("--refl-gain", type=float, default=1.0, help="环境反射（风格化塑料反光）强度")
    ap.add_argument("--base-scale", type=float, default=0.92, help="解析光（主光/招牌光）整体缩放")
    ap.add_argument("--albedo-mul", type=float, default=1.0)
    ap.add_argument("--albedo-contrast", type=float, default=1.0,
                    help="围绕中位数放大反照率反差，**不改平均亮度**。1 = 原样；"
                         "1.5~2 让污渍/磨损更明显，同时保持和烘焙地面同一档曝光。"
                         "贴图扫描件的反差常被环境光摊平，靠 albedo-mul 提亮会整体发白，"
                         "这个参数只拉开层次")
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
    _lu = np.array([float(x) for x in a.local_up.split(",")], dtype=np.float64)
    a._local_up = _lu / max(float(np.linalg.norm(_lu)), 1e-12)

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
    # ---- UV 贴图路径（AI/扫描件）：读 vt + map_Kd，按重心插值 UV 再采样 ----
    # 没有 vt / 没有 map_Kd 时静默退回顶点色 / Kd，老资产行为完全不变。
    VT, FT, texmap = load_uv(a.obj)
    texs = {}
    if VT is not None and texmap:
        if len(FT) != len(F):
            # load_uv 会跳过缺 UV 的面，导致 FT 与 F 错位 —— 宁可退回，也不出错色
            print(f"  [warn] UV 三角面数 {len(FT)} != 几何三角面数 {len(F)}，放弃贴图路径")
            VT = FT = None
        else:
            texs = load_textures(texmap, os.path.dirname(os.path.abspath(a.obj)))

    # ---- 贴图预过滤到点距（没有这一步，1 mm 颗粒会退化成逐点噪点）----
    cn = corner_normals(V, F, a.normal_angle) if a.normal_angle > 0 else None
    # 法线微扰要用**未预过滤**的原图：预过滤把高频抹平了，梯度就没了。
    texs_full = dict(texs) if a.tex_bump > 0 else None
    if texs and a.tex_mip:
        target = (a.tex_mip_mm / 1000.0) if a.tex_mip_mm else float(a.spacing_up or a.spacing)
        tri0 = V[F]
        fz = np.cross(tri0[:, 1] - tri0[:, 0], tri0[:, 2] - tri0[:, 0])
        fz /= np.maximum(np.linalg.norm(fz, axis=1, keepdims=True), 1e-12)
        up_mask = (fz @ a._local_up) >= a.up_cos
        fm_arr = np.array(fmats, dtype=object)
        for name in list(texs.keys()):
            tex = texs[name]
            Ht, Wt = tex.shape[:2]
            mm = (fm_arr == name)
            if not mm.any():
                continue
            sel = mm & up_mask if (mm & up_mask).sum() > 0 else mm
            frac = uv_texel_density(V, F, VT, FT, sel)
            if not frac:
                continue
            tpm = math.sqrt(frac * Wt * Ht)          # texels per metre
            factor = tpm * target
            print(f"  tex-mip {name}: {tpm:.0f} texel/m ({1000.0/tpm:.3f} mm/texel) "
                  f"target {target*1000:.2f} mm -> down {factor:.2f}x -> "
                  f"{max(1,int(round(Wt/factor)))}x{max(1,int(round(Ht/factor)))}")
            texs[name] = box_downsample_srgb(tex, factor)

    _aux = {} if (a.tex_bump > 0 and texs) else None
    P, N, C, M = sample_surface(V, F, fmats, cols, vc, a.spacing, a.oversample, rng,
                                vt=VT, ft=FT, texs=texs or None,
                                spacing_up=a.spacing_up, up_cos=a.up_cos, corner=cn,
                                local_up=a._local_up, aux=_aux)
    print(f"raw samples {len(P):,}")
    # 分区点距必须在**原始法线**上判：微扰后的法线会把桌沿的掠射面翻到另一档，
    # 结果同一张面一半 2 mm 一半 4 mm。
    if a.spacing_up:
        up_local = (N @ a._local_up) >= a.up_cos
        sp_pt = np.where(up_local, a.spacing_up, a.spacing).astype(np.float64)
    else:
        sp_pt = np.full(len(P), a.spacing, dtype=np.float64)
    if _aux is not None:
        N = tex_bump_normals(N, _aux, texs_full, V, F, VT, FT, M, a.tex_bump,
                             tilt_cap_deg=a.tex_bump_cap)
    if a.spacing_up:
        P, N, C, M, sp_pt = voxel_thin_var(P, N, C, M, sp_pt)
        print(f"after voxel thinning {len(P):,}  "
              f"(up {a.spacing_up*1000:.2f} mm / rest {a.spacing*1000:.2f} mm)"
              f"  up-facing {int(((N @ a._local_up) >= a.up_cos).sum()):,}")
    else:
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
            # 用**归一化余弦**判可见性：和原来的 facing>0 在 bias=0 时逐点等价，
            # 但允许用 --cull-bias 放宽（负值 = 掠射面也留着），
            # 这样镜头能动一点点而不露洞；闭合物件剔太狠会在边缘露出背面。
            v = eye[None, :] - P
            vn = np.linalg.norm(v, axis=1)
            facing = (N * v).sum(1) / np.maximum(vn, 1e-9)
            m = facing > a.cull_bias
            P, N, C, M, sp_pt = P[m], N[m], C[m], [M[i] for i in np.where(m)[0]], sp_pt[m]
            local = local[m]
            print(f"backface culled → {len(P):,} (bias {a.cull_bias:+.2f})")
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
        if a.albedo_contrast != 1.0:
            # 只改反差、不改亮度：围绕逐通道中位数拉伸。
            # 用中位数而不是均值 —— 桌面的污渍是长尾，均值会被金属框和暗部拖走。
            med = np.median(Ct, axis=0)
            Ct = med[None, :] + (Ct - med[None, :]) * a.albedo_contrast
        if a.lit:
            # 运行时受光版：只写反照率 + 法线（含纹理微扰），受光留给着色器。
            # 不乘 shadow / ao —— 那是阴影通道的活，烘进来会双重压暗。
            alb = np.clip(Ct, 0, 1)
            rgh = mtl = None
            if a.rough_metal:
                # 判材质要用**未调色**的采样色 Cin，不能用 Ct：
                # Ct 已经乘过 albedo-mul（0.4x）并拉过反差，亮度阈值会整体失准，
                # 金属会被判成 0（--metal-lum-lo/hi 的标定是按原图定的）。
                rgh, mtl = rough_metal_from_albedo(np.clip(Cin, 0, 1), a)
            # 尺寸字节写**每个点自己的点距**：着色器用它算 sPx（屏幕上的点间距），
            # 分区点距下写一个标量会让 2 mm 桌面被当成 4 mm，点径算大一倍。
            write_bin_lit(out_path, P, alb, shaded_normal(a, N), sp_pt, rgh, mtl)
            return alb
        if a.no_shade:
            out = np.clip(Ct, 0, 1)
        else:
            out = shade(P, N, M, Ct, a, eye)
        out = np.clip(out * shadow, 0, 1)      # 阴影压的是受光后的结果
        write_bin(out_path, P, out, sp_pt)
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
