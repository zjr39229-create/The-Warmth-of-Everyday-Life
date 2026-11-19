"""make_props_c.py —— C 回合的两个占位道具（本地坐标，供 props.json space=local）

1) 充电宝：直接解析式生成点云（圆角方块 + USB-A/USB-C 口 + LED），尺寸 140×68×16 mm；
2) 手机：解析 k100.glb（只读 act1），按面积采样三角面 → 点云，缩放到 152 mm 长。

输出与既有道具相同的 16 B 格式：xyz f32×3 + rgb u8×3 + size u8。
本地坐标约定（与 Layout 的 uBasis 一致）：x = 宽度/桌面右向，y = 进深，z = 桌面法向（上）。
原点 = 底面中心（z=0 落在桌面上）。

用法（act2-runtime/ 下）：
    python tools/make_props_c.py \
        --phone-glb ../act1-phone/act1-scene/assets/k100.glb \
        --out-powerbank data/C_powerbank.bin \
        --out-phone data/C_k100_phone.bin \
        --report data/C_props.json
"""
import argparse, json, os, struct, sys
import numpy as np

try:
    sys.stdout.reconfigure(encoding="utf-8")
except Exception:
    pass
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bake_props_lit as bp   # 复用：光照常量 / sRGB / write_bin

UP = bp.UP
KEY_D, KEY_C, KEY_I = bp.KEY_D, bp.KEY_C, bp.KEY_I
SGN_D, SGN_C, SGN_I = bp.SGN_D, bp.SGN_C, bp.SGN_I
AMB = bp.AMB
EYE = bp.EYE_BAKE


def shade(P, N, C, gain=1.0, ambient_boost=0.0, spec=0.0):
    """解析光照（与烘焙道具同一套主光/招牌光常量），C 为线性反照率。"""
    N = N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)
    lam = np.clip(-(N @ KEY_D), 0, 1)[:, None]
    top = np.clip(-(N @ SGN_D), 0, 1)[:, None]
    base = (AMB[None, :] * (1.0 + ambient_boost) + KEY_C[None, :] * lam * KEY_I
            + SGN_C[None, :] * top * SGN_I) * gain
    out = C * base
    if spec > 0:
        view = EYE[None, :] - P
        view /= np.maximum(np.linalg.norm(view, axis=1, keepdims=True), 1e-9)
        ndv = np.clip((N * view).sum(1), 0, 1)[:, None]
        out = out + spec * (0.04 + 0.96 * np.power(1 - ndv, 5)) * np.array([[0.85, 0.92, 1.0]])
    return np.clip(out, 0, 1)


def voxel_dedupe(P, N, C, spacing, extra=None):
    """按 spacing 网格去重（每格留一个点），返回 P,N,C[,extra]。"""
    q = np.floor(P / spacing).astype(np.int64)
    key = q[:, 0] * 73856093 ^ q[:, 1] * 19349663 ^ q[:, 2] * 83492791
    _, idx = np.unique(key, return_index=True)
    out = [P[idx], N[idx], C[idx]]
    if extra is not None:
        out.append(extra[idx])
    return out


def local_frame(yaw_deg):
    a = np.radians(yaw_deg)
    f = np.array([np.sin(a), 0.0, np.cos(a)])
    f -= UP * (f @ UP); f /= np.linalg.norm(f)
    r = np.cross(UP, f); r /= np.linalg.norm(r)
    return np.stack([r, -f, UP], axis=1)   # 列 = 本地 x/y/z 在世界里的方向


def shade_world(P, N, C, origin, yaw_deg=44.5, **kw):
    """（旧）解析光照，保留作为 env 烘焙不可用时的兜底。"""
    M = local_frame(yaw_deg)
    Pw = np.asarray(origin)[None, :] + P @ M.T
    Nw = N @ M.T
    out = shade(Pw, Nw, C, **kw)
    return bp.linear_to_srgb(np.clip(out, 0.0, 1.0))


_ENV_CACHE = {}


def env_bake(P, N, C_srgb, origin, yaw_deg=44.5, tone=1.0, base_gain=0.58, top_gain=0.18, sil_bright=0.10):
    """和桌面完全同一套烘焙光照：env SH 漫反射 + 环境反射 + 上/下 AO。

    Lead 的诊断：桌面是烘焙光照（暖环境光+AO+反射），道具如果走实时解析光照，
    同样的 albedo 会出不了同样的暖白色。这里直接复用 bake_props_lit 的 env 链路。
    C_srgb 传 sRGB 反照率（0..1，与 bake 的 OBJ 颜色口径一致）。
    """
    from types import SimpleNamespace
    M = local_frame(yaw_deg)
    Pw = np.asarray(origin)[None, :] + P @ M.T
    Nw = N @ M.T
    key = tuple(np.round(np.asarray(origin, float), 4))
    if key not in _ENV_CACHE:
        paths = [p for p in ('data/scene.bin', 'data/T01_table_lit_white.bin') if os.path.exists(p)]
        env, env_spec, frame = bp.build_env(paths, np.asarray(origin, float))
        e1, e2, nx, ny = frame
        L = bp.env_sh(env, e1, e2, nx, ny)
        _ENV_CACHE[key] = (env_spec, frame, L)
    env_spec, frame, L = _ENV_CACHE[key]
    args = SimpleNamespace(
        base_scale=0.84, _L=L, env_diffuse=0.72, _env_spec=env_spec, _env_frame=frame,
        env_spec=0.55, refl_gain=1.5, spec_gain=0.8, top_h=None,
        _origin=np.asarray(origin, float), _local=None, bump=0.0, texture_strength=0.0,
    )
    out = bp.shade(Pw, Nw, None, C_srgb, args, np.asarray(bp.EYE_BAKE))
    # env 反射里混了冷色招牌光：轻微暖化，让白物在暖桌面上是暖白而不是冷灰（Lead 建议的近似）
    out = out * np.array([1.01, 1.04, 1.02])[None, :]
    # 点云清晰度：法线兰伯特增强（顶面/侧面/正面分开），否则烘死 albedo 会"平"成一坨
    lam = np.maximum(-(Nw @ bp.KEY_D), 0.0)[:, None]
    top = np.maximum(-(Nw @ bp.SGN_D), 0.0)[:, None]
    out = out * (base_gain + 0.50 * lam + top_gain * top)
    # 轮廓权重：法线越接近与视线垂直，越靠近剪影（用来加大边缘点径/略提亮）
    v = np.asarray(bp.EYE_BAKE, float)[None, :] - Pw
    v /= np.maximum(np.linalg.norm(v, axis=1, keepdims=True), 1e-9)
    ndv = np.abs((Nw * v).sum(1))[:, None]
    sil = np.power(np.clip(1.0 - ndv, 0.0, 1.0), 2.2)[:, 0]
    out = out * (1.0 + sil_bright * sil[:, None])
    return np.clip(out * tone, 0.0, 1.0), sil


# ---------------------------------------------------------------- 充电宝
def gen_powerbank(spacing=0.0012, origin=(3.24, 0.7452, -0.47), yaw=44.5):
    W, D, H, R = 0.140, 0.068, 0.016, 0.006
    rng = np.random.default_rng(11)
    # 圆角矩形 SDF（xz 平面里用 x/y）
    def rounded_mask(x, y, shrink=0.0):
        r = max(R - shrink, 0.0)
        qx = np.abs(x) - (W / 2 - R)
        qy = np.abs(y) - (D / 2 - R)
        return (np.maximum(qx, 0) ** 2 + np.maximum(qy, 0) ** 2) <= r * r
    def body_col():
        return np.array([0.085, 0.087, 0.092])   # 中灰塑料（线性）：读得出是充电宝，不是黑块
    def top_col():
        return np.array([0.110, 0.112, 0.118])   # 顶面略亮一层

    # 顶/底平面
    gx = np.arange(-W / 2, W / 2 + spacing, spacing)
    gy = np.arange(-D / 2, D / 2 + spacing, spacing)
    X, Y = np.meshgrid(gx, gy)
    X, Y = X.ravel(), Y.ravel()
    m = rounded_mask(X, Y)
    X, Y = X[m], Y[m]
    parts = []
    for z, col in [(H, top_col()), (0.0, body_col())]:
        P = np.c_[X, Y, np.full_like(X, z)]
        N = np.tile([0, 0, 1 if z > 0 else -1], (len(P), 1))
        P, N, C = voxel_dedupe(P, N, np.tile(col, (len(P), 1)), spacing)
        parts.append((P, N, C))
    # 侧壁：圆角矩形周长采样
    per = []
    for x in np.arange(-W / 2 + R, W / 2 - R + spacing, spacing):
        per += [(x, -D / 2), (x, D / 2)]
    for y in np.arange(-D / 2 + R, D / 2 - R + spacing, spacing):
        per += [(-W / 2, y), (W / 2, y)]
    th = np.linspace(0, np.pi / 2, max(2, int(R / spacing) + 2))
    for sx, sy in [(-1, -1), (1, -1), (1, 1), (-1, 1)]:
        cx = sx * (W / 2 - R); cy = sy * (D / 2 - R)
        for t in th:
            per.append((cx + sx * R * np.cos(t), cy + sy * R * np.sin(t)))
    per = np.array(per)
    zs = np.arange(0, H + spacing, spacing)
    P = np.array([[x, y, z] for (x, y) in per for z in zs])
    N = np.tile([0, 0, 1.0], (len(P), 1))
    # 侧壁法线朝外（用圆角矩形梯度近似）
    dx = np.clip((np.abs(P[:, 0]) - (W / 2 - R)), 0, None) * np.sign(P[:, 0])
    dy = np.clip((np.abs(P[:, 1]) - (D / 2 - R)), 0, None) * np.sign(P[:, 1])
    N = np.c_[dx, dy, np.zeros(len(P))]
    ln = np.linalg.norm(N, axis=1); n0 = ln > 1e-9
    N[n0] /= ln[n0, None]
    N[~n0] = np.array([0, 0, 1.0])
    P, N, C = voxel_dedupe(P, N, np.tile(body_col(), (len(P), 1)), spacing)
    parts.append((P, N, C))

    P = np.concatenate([p[0] for p in parts]); N = np.concatenate([p[1] for p in parts]); C = np.concatenate([p[2] for p in parts])

    # 短边（+y 面）上的 USB-A / USB-C 口：面片贴花（略突出 0.2 mm）
    def add_patch(cx, cz, w, h, col, n=0.0002, gold=False):
        nonlocal P, N, C
        xs = np.arange(cx - w / 2, cx + w / 2 + spacing, spacing)
        zz = np.arange(cz - h / 2, cz + h / 2 + spacing, spacing)
        X2, Z2 = np.meshgrid(xs, zz); X2, Z2 = X2.ravel(), Z2.ravel()
        keep = np.ones_like(X2, bool)
        if gold:
            keep = (np.abs(Z2 - cz) < h / 4)  # 两条金手指
        P2 = np.c_[X2[keep], np.full(keep.sum(), D / 2 + n), Z2[keep]]
        N2 = np.tile([0, 1.0, 0], (len(P2), 1))
        C2 = np.tile(col, (len(P2), 1))
        P = np.concatenate([P, P2]); N = np.concatenate([N, N2]); C = np.concatenate([C, C2])

    add_patch(-0.022, H / 2, 0.0114, 0.0040, np.array([0.014, 0.014, 0.016]))   # USB-A 暗槽
    add_patch(-0.022, H / 2, 0.009, 0.0016, np.array([0.42, 0.31, 0.10]), gold=True)
    add_patch(0.028, H / 2, 0.0084, 0.0023, np.array([0.014, 0.014, 0.016]))    # USB-C 暗槽

    def add_frame(cx, cz, w, h, col, thick=0.0007, n=0.00045):
        """口子外面的银色金属框（4 条细边），让"接口"在点云里读得出来。"""
        add_patch(cx, cz + h / 2 - thick / 2, w, thick, col, n=n)
        add_patch(cx, cz - h / 2 + thick / 2, w, thick, col, n=n)
        add_patch(cx - w / 2 + thick / 2, cz, thick, h - 2 * thick, col, n=n)
        add_patch(cx + w / 2 - thick / 2, cz, thick, h - 2 * thick, col, n=n)

    silver = np.array([0.42, 0.43, 0.45])
    add_frame(-0.022, H / 2, 0.0128, 0.0050, silver)                            # USB-A 银框
    add_frame(0.028, H / 2, 0.0098, 0.0032, silver)                             # USB-C 银框
    # 顶面 LED / 电源键
    def add_dot(cx, cy, r, col, z=H + 0.0002, emissive=0.0):
        nonlocal P, N, C
        g = np.arange(-r, r + spacing / 2, spacing)
        X2, Y2 = np.meshgrid(g, g); X2, Y2 = X2.ravel(), Y2.ravel()
        m2 = X2 * X2 + Y2 * Y2 <= r * r
        P2 = np.c_[cx + X2[m2], cy + Y2[m2], np.full(m2.sum(), z)]
        N2 = np.tile([0, 0, 1.0], (len(P2), 1))
        C2 = np.tile(np.array(col, float), (len(P2), 1)) + emissive * 0.7
        P = np.concatenate([P, P2]); N = np.concatenate([N, N2]); C = np.concatenate([C, C2])
    add_dot(-0.056, 0, 0.0018, np.array([0.10, 0.75, 0.20]), emissive=2.2)      # 绿色充电灯

    # 顶面 LED 电量窗（深色圆角小面板 + 4 格灯）：从桌前俯视也能一眼认出是充电宝
    def add_round_plate(cx, cy, w, h, r, col, n=0.00025):
        nonlocal P, N, C
        xs = np.arange(-w / 2, w / 2 + spacing, spacing)
        ys = np.arange(-h / 2, h / 2 + spacing, spacing)
        X2, Y2 = np.meshgrid(xs, ys); X2, Y2 = X2.ravel(), Y2.ravel()
        qx = np.abs(X2) - (w / 2 - r); qy = np.abs(Y2) - (h / 2 - r)
        m2 = (np.maximum(qx, 0) ** 2 + np.maximum(qy, 0) ** 2) <= r * r
        P2 = np.c_[cx + X2[m2], cy + Y2[m2], np.full(m2.sum(), H + n)]
        N2 = np.tile([0, 0, 1.0], (len(P2), 1))
        C2 = np.tile(np.array(col, float), (len(P2), 1))
        P = np.concatenate([P, P2]); N = np.concatenate([N, N2]); C = np.concatenate([C, C2])
    add_round_plate(-0.036, -0.014, 0.030, 0.011, 0.0025, np.array([0.018, 0.018, 0.021]))
    for i, bx in enumerate((-0.044, -0.036, -0.028, -0.020)):
        add_dot(bx, -0.014, 0.0016, np.array([0.85, 0.95, 0.80]), z=H + 0.0006, emissive=2.0)
    for i, bx in enumerate((0.030, 0.041, 0.052, 0.063)):
        add_dot(bx, -0.020, 0.0013, np.array([0.80, 0.82, 0.84]), emissive=1.8)  # 4 格电量灯
    add_dot(0.0, 0.012, 0.0030, np.array([0.075, 0.076, 0.080]))                 # 电源键

    out, sil = env_bake(P, N, bp.linear_to_srgb(np.clip(C, 0, 1)), origin, yaw, tone=0.78, base_gain=0.50, top_gain=0.06, sil_bright=0.0)
    return P, out, spacing, sil


# ---------------------------------------------------------------- GLB 解析
def read_glb(path):
    data = open(path, "rb").read()
    magic, ver, total = struct.unpack("<III", data[:12])
    assert magic == 0x46546C67, "不是 GLB"
    off, js, binb = 12, None, None
    while off < len(data):
        clen, ctype = struct.unpack("<II", data[off:off + 8]); off += 8
        chunk = data[off:off + clen]; off += clen
        if ctype == 0x4E4F534A:
            js = json.loads(chunk.decode("utf-8"))
        elif ctype == 0x004E4942:
            binb = chunk
    return js, binb


COMP = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NCOMP = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}


def read_accessor(js, binb, idx):
    acc = js["accessors"][idx]
    bv = js["bufferViews"][acc["bufferView"]]
    dt = np.dtype(COMP[acc["componentType"]])
    nc = NCOMP[acc["type"]]
    stride = bv.get("byteStride") or (dt.itemsize * nc)
    base = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
    n = acc["count"]
    raw = np.frombuffer(binb, dtype=np.uint8, count=n * stride, offset=base)
    stride_ok = stride == dt.itemsize * nc
    if stride_ok:
        arr = raw.view(dt).reshape(n, nc)
    else:
        arr = np.array([raw[i * stride:i * stride + dt.itemsize * nc].view(dt) for i in range(n)])
    return arr.astype(np.float64) if dt == np.float32 else arr


def trs_matrix(node):
    if "matrix" in node:
        return np.array(node["matrix"], float).reshape(4, 4).T
    m = np.eye(4)
    if "scale" in node:
        m[:3, :3] = np.diag(node["scale"])
    if "rotation" in node:
        x, y, z, w = node["rotation"]
        R = np.array([
            [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
            [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
            [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
        ])
        m[:3, :3] = R @ m[:3, :3]
    if "translation" in node:
        m[:3, 3] = node["translation"]
    return m


def srgb_hex(h):
    v = np.array([int(h[i:i + 2], 16) / 255.0 for i in (1, 3, 5)])
    return np.where(v <= 0.04045, v / 12.92, ((v + 0.055) / 1.055) ** 2.4)


# 与第一幕 src/phone/PhoneLayer.js 的 TUNE_WHITE 对齐（2026-11 用户拍板：白机身）。
# 只映射"绿→白"的那 6 个材质；黑玻璃/镜头/接口保留 glTF 原色。
WHITE_ALBEDO = {
    "MAT-Green satin back": "#e6e4de",          # 暖纸白背板
    "MAT-Green anodized frame": "#c8c6c1",      # 磨砂铝中框
    "MAT-Polished green rim": "#e2e0db",        # 抛光银倒角
    "MAT-Camera green": "#e0ddd7",              # 相机平台
    "MAT-Printed silver": "#8e8c88",
    "MAT-Antenna dark green polymer": "#2c2b29",
}


def collect_phone_geometry(js, binb, face_down=False):
    """返回 (P 顶点, T 三角索引, C 三角颜色, name 每三角的名字)，已经乘上节点世界矩阵。"""
    nodes = js.get("nodes", [])
    parent = {}
    for i, n in enumerate(nodes):
        for c in n.get("children", []):
            parent[c] = i
    world = {}
    def wm(i):
        if i in world:
            return world[i]
        m = trs_matrix(nodes[i])
        if i in parent:
            m = wm(parent[i]) @ m
        world[i] = m
        return m
    Vs, Ts, Cs, Ns = [], [], [], []
    voff = 0
    mats = js.get("materials", [])
    for i, n in enumerate(nodes):
        if "mesh" not in n:
            continue
        m = wm(i)
        m3 = m[:3, :3]
        nm = np.linalg.inv(m3).T
        mesh = js["meshes"][n["mesh"]]
        for pr in mesh["primitives"]:
            if pr.get("mode", 4) != 4:
                continue
            pos = read_accessor(js, binb, pr["attributes"]["POSITION"]) @ m3.T + m[None, :3, 3]
            idx = read_accessor(js, binb, pr["indices"]).astype(np.int64).ravel()
            mi = pr.get("material")
            col = np.array([0.35, 0.36, 0.37])
            mat_name = mats[mi].get("name", "") if mi is not None and mi < len(mats) else ""
            if face_down:
                # 扣在桌上：只留白机身家族（背板/中框/倒角/相机平台）；内部黑零件一律用背板白，
                # 否则背板上会出现天线/密封条的黑色麻点。
                col = srgb_hex({
                    "MAT-Green anodized frame": "#c8c6c1",
                    "MAT-Polished green rim": "#e2e0db",
                    "MAT-Camera green": "#e0ddd7",
                }.get(mat_name, "#e6e4de"))
            elif mat_name in WHITE_ALBEDO:
                col = srgb_hex(WHITE_ALBEDO[mat_name])       # 按第一幕 TUNE_WHITE 映射，不吃 glTF 绿
            elif mi is not None and mi < len(mats):
                f = mats[mi].get("pbrMetallicRoughness", {}).get("baseColorFactor")
                if f:
                    col = np.array(f[:3], float)
            name = mesh.get("name", "") + "/" + mat_name
            Vs.append(pos)
            Ts.append(idx.reshape(-1, 3) + voff)
            Cs.append(np.tile(col, (len(idx) // 3, 1)))
            Ns.append(name)
            voff += len(pos)
    P = np.concatenate(Vs); T = np.concatenate(Ts); C = np.concatenate(Cs); names = np.concatenate([np.array([n] * (len(t))) for n, t in zip(Ns, Ts)])
    # 法线
    n_ = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]])
    n_ /= np.maximum(np.linalg.norm(n_, axis=1, keepdims=True), 1e-12)
    return P, T, C, n_, names


def sample_triangles(P, T, C, Nf, spacing, seed=5, oversample=2.0):
    rng = np.random.default_rng(seed)
    a = np.linalg.norm(np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]), axis=1) * 0.5
    total = a.sum()
    n = int(total / (spacing * spacing) * oversample)
    n = max(2000, min(n, 400000))
    ti = rng.choice(len(T), size=n, p=a / total)
    r1 = np.sqrt(rng.random(n)); r2 = rng.random(n)
    b0 = 1 - r1; b1 = r1 * (1 - r2); b2 = r1 * r2
    Pv = P[T[ti]]
    Q = Pv[:, 0] * b0[:, None] + Pv[:, 1] * b1[:, None] + Pv[:, 2] * b2[:, None]
    Qn = Nf[ti]
    Qc = C[ti]
    Q, Qn, Qc = voxel_dedupe(Q, Qn, Qc, spacing)
    return Q, Qn, Qc


def gen_phone(glb, spacing=0.0009, length=0.16291, origin=(3.2401, 0.7293, -0.472), yaw=44.5, face_down=True):
    # 长度按第一幕 K100 GLB 的 162.91 mm（1:1），不再缩到 152 mm
    js, binb = read_glb(glb)
    P, T, C, Nf, names = collect_phone_geometry(js, binb, face_down)
    lo, hi = P.min(0), P.max(0)
    dims = hi - lo
    print("phone raw bbox", np.round(lo, 4), np.round(hi, 4), "dims", np.round(dims, 4))
    # 轴映射：最长 → 本地 y（长度），中间 → x（宽），最短 → z（厚度/屏幕朝向）
    order = np.argsort(dims)[::-1]
    e_len, e_wid, e_thk = np.eye(3)[order[0]], np.eye(3)[order[1]], np.eye(3)[order[2]]
    # 屏幕朝向：glass_front / screen 的均值在厚度轴上的符号 → 作为 +z
    is_front = np.array([("glass_front" in s or "screen" in s.lower() or "GEO-screen" in s) for s in names])
    if is_front.sum() > 10:
        mfront = (P[T[is_front][:, 0]].mean(0) - P.mean(0)) @ e_thk
        if mfront < 0:
            e_thk = -e_thk
    # C 回合：手机扣在充电宝上（屏幕朝下）→ 从桌前看到的是白色背板，
    # 和第一幕的白色机身一致；第三批"拿起来"时再翻转露出屏幕/相机页。
    if face_down:
        e_thk = -e_thk
    # 保证右手系
    e_wid = np.cross(e_len, e_thk); e_wid /= np.linalg.norm(e_wid)
    e_len = np.cross(e_thk, e_wid); e_len /= np.linalg.norm(e_len)
    center = (lo + hi) / 2
    Q = P - center
    L = Q @ e_wid, Q @ e_len, Q @ e_thk
    local = np.c_[L[0] * (length / dims[order[0]]), L[1] * (length / dims[order[0]]), L[2] * (length / dims[order[0]])]
    # 重新算法线（映射后）
    Qn = np.c_[Nf @ e_wid, Nf @ e_len, Nf @ e_thk]
    local[:, 2] -= local[:, 2].min()          # 底面 z=0
    local[:, 0] -= (local[:, 0].min() + local[:, 0].max()) / 2
    local[:, 1] -= (local[:, 1].min() + local[:, 1].max()) / 2
    Ps, Ns, Cs = sample_triangles(local, T, C, Qn, spacing)
    # 屏幕朝上时才把屏幕区压成黑玻璃；face_down 时顶面是白色背板，保留白色。
    if not face_down:
        top = Ps[:, 2] > 0.004
        scr = top & (np.abs(Ps[:, 0]) < 0.0364) & (np.abs(Ps[:, 1]) < 0.0787)
        Cs[scr] = np.array([0.005, 0.006, 0.010])
        Ns[scr] = np.array([0.0, 0.0, 1.0])   # 屏幕法线压平：均匀黑玻璃，不随内部零件起伏
    # 与桌面同一套烘焙光照（env SH + 环境反射 + AO）；Cs 先转 sRGB 口径再喂进去
    Cs_srgb = bp.linear_to_srgb(np.clip(Cs, 0, 1))
    if not face_down:
        Cs_srgb = np.clip(Cs, 0, 1)
    else:
        # 背板朝上：把摄像头岛/镜头（深色 albedo）保留成深灰，否则整块白板读不出结构
        top = Ps[:, 2] > 0.0095
        lum = Cs_srgb.mean(1)
        dark = top & (lum < 0.32)
        Cs_srgb[dark] = np.array([0.12, 0.12, 0.13])
        # 侧键：左右两侧边缘、中段一小截，压成中灰，远看能读出"侧键"
        side = top & (np.abs(np.abs(Ps[:, 0]) - 0.0392) < 0.005) & (np.abs(Ps[:, 1]) < 0.030)
        Cs_srgb[side] = np.array([0.50, 0.50, 0.51])
    col, sil = env_bake(Ps, Ns, Cs_srgb, origin, yaw, tone=0.70, sil_bright=0.0)
    col = np.clip(col, 0, 1)
    print("phone points", len(Ps), "bbox", np.round(Ps.min(0), 4), np.round(Ps.max(0), 4))
    # 额外把**反照率**和**法线**也带出去：运行时受光版（--phone-lit）要的是这两样，
    # 而不是上面那份已经烘进光照的 col。col 仍然返回，保持旧路径逐字节不变。
    return Ps, col, spacing, sil, Cs_srgb, Ns


def write_bin_lit(path, P, C_albedo, size, N):
    """20 字节/点的运行时受光 bin：xyz + 反照率 + size + 八面体法线 + (rough/metal 哨兵)。

    编码与 tools/bake_local_lit.py 的 --lit 分支**逐字节同构**：
    法线走同一个 oct 映射（着色器里 octDecode 解回来），pad 两字节写 1
    （= "没设"的哨兵，运行时退回材质默认值），这样 bake_ao.py 才能按同一套约定覆盖它。
    """
    n = N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-12)
    p = n / np.maximum(np.abs(n).sum(1, keepdims=True), 1e-9)
    neg = p[:, 2] < 0
    ox = (1.0 - np.abs(p[:, 1])) * np.where(p[:, 0] >= 0, 1.0, -1.0)
    oy = (1.0 - np.abs(p[:, 0])) * np.where(p[:, 1] >= 0, 1.0, -1.0)
    ex = np.where(neg, ox, p[:, 0])
    ey = np.where(neg, oy, p[:, 1])
    enc = np.clip(np.rint((np.stack([ex, ey], 1) * 0.5 + 0.5) * 255.0), 0, 255).astype(np.uint8)
    t = (np.log(size) - bp.LN_LO) / (bp.LN_HI - bp.LN_LO)
    rec = np.empty(len(P), dtype=np.dtype([
        ("xyz", "<f4", 3), ("rgb", "u1", 3), ("s", "u1"), ("nrm", "u1", 2), ("pad", "u1", 2)]))
    rec["xyz"] = P.astype(np.float32)
    rec["rgb"] = np.clip(np.rint(np.clip(C_albedo, 0, 1) * 255.0), 0, 255).astype(np.uint8)
    rec["s"] = np.clip(np.rint(t * 254) + 1, 1, 255).astype(np.uint8)
    rec["nrm"] = enc
    rec["pad"] = 1
    open(path, "wb").write(rec.tobytes())
    print("wrote", path, len(P), f"({rec.dtype.itemsize} B/pt)")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--phone-glb", default="../act1-phone/act1-scene/assets/k100.glb")
    ap.add_argument("--out-powerbank", default="data/C_powerbank.bin")
    ap.add_argument("--out-phone", default="data/C_k100_phone.bin")
    ap.add_argument("--out-phone-lit", default=None,
                    help="运行时受光版（20 B/点：反照率 + 八面体法线）。给了才生成，旧路径不受影响")
    ap.add_argument("--phone-lit-albedo-mul", type=float, default=0.62,
                    help="受光版反照率倍率。白色机身物理反照率 ~0.89，夜市灯光下会过曝成一块白砖；"
                         "0.62 与充电宝一致（实测 p50 0.89 → 0.55）")
    ap.add_argument("--report", default="data/C_props.json")
    ap.add_argument("--pb-spacing", type=float, default=0.0012)
    ap.add_argument("--phone-spacing", type=float, default=0.0008)
    a = ap.parse_args()

    rep = {}
    P, C, s, sil = gen_powerbank(a.pb_spacing)
    bp.write_bin(a.out_powerbank, P, C, s * (1.0 + 0.45 * sil))
    rep["powerbank"] = {"points": int(len(P)), "spacing_m": s, "bbox": np.round(P.min(0), 4).tolist() + np.round(P.max(0), 4).tolist()}
    print("wrote", a.out_powerbank, len(P))

    P, C, s, sil = gen_phone(a.phone_glb, a.phone_spacing)[:4]
    bp.write_bin(a.out_phone, P, C, s * (1.0 + 0.45 * sil))
    rep["phone"] = {"points": int(len(P)), "spacing_m": s, "bbox": np.round(P.min(0), 4).tolist() + np.round(P.max(0), 4).tolist()}
    print("wrote", a.out_phone, len(P))

    # ---- 运行时受光版（桌面静物走 lit 轨）：反照率 + 八面体法线，20 B/点
    if a.out_phone_lit:
        Pl, Cl, sl, sill, A, N = gen_phone(a.phone_glb, a.phone_spacing)
        A = np.clip(A * a.phone_lit_albedo_mul, 0, 1)
        write_bin_lit(a.out_phone_lit, Pl, A, sl * (1.0 + 0.45 * sill), N)
        rep["phone_lit"] = {"points": int(len(Pl)), "spacing_m": sl,
                            "albedo_p50": float(np.median(A.mean(1)))}
        print("phone lit: 反照率 p50 =", round(float(np.median(A.mean(1))), 3))
    json.dump(rep, open(a.report, "w", encoding="utf-8"), ensure_ascii=False, indent=2)
    print("→", a.report)


if __name__ == "__main__":
    main()
