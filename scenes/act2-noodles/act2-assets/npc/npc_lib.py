# -*- coding: utf-8 -*-
"""npc_lib.py —— 第二幕夜市 NPC 占位人形的参数化低模生成库

设计约束（来自任务书）
--------------------
* 单位 **米**；Z 向上；人物面朝 **-Y**；原点在两踝中点正下方的地面（z=0）。
* 每人一个 mesh 物体，5 个材质槽（skin / hair / shirt / pants / shoes），
  无骨骼、无动画、无贴图、无 UV。
* 低模、剪影可读：放样体拼成，圆头、略宽松的衣着轮廓，
  不做五官，只留鼻/耳这类能撑侧影的小体块。
* 三角形数目标 2k–8k/人。

**同一套身体比例**：所有姿势共用 DEFAULT_CFG 与同一套骨架尺寸，
最终由 build_npc.py 用**同一个 body_scale**（由 npc_stand 高 1.70 m 标定）
统一缩放，所以五个人身高/体量一致，差别只在姿势角度。

整体结构
--------
`Mesh` 累积顶点与面（面记录材质下标）。
`tube()` 沿折线放样；`head_loft()` 造带下颌的头；`hair_shell()` 造头发；
姿势生成器 `build_stand/sit/phone/walk` 直接给出世界坐标。
"""
import math

from mathutils import Matrix, Vector

TAU = math.tau

# 材质槽顺序（= mesh.materials 的下标）
MATS = ("skin", "hair", "shirt", "pants", "shoes")
MI = {name: i for i, name in enumerate(MATS)}


# ---------------------------------------------------------------- 基础工具
def srgb_to_linear(c):
    """sRGB 0–1 → 线性 0–1（Blender 的 Base Color 与 MTL 的 Kd 都是线性值）。"""
    out = []
    for x in c:
        x = min(1.0, max(0.0, x))
        out.append(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4)
    return tuple(out)


def rot_z_to(d):
    """把一个 +Z 朝向旋到 d 的旋转矩阵（3×3）。"""
    d = Vector(d).normalized()
    z = Vector((0.0, 0.0, 1.0))
    if (d - z).length < 1e-9:
        return Matrix.Identity(3)
    if (d + z).length < 1e-9:
        return Matrix.Rotation(math.pi, 3, "X")
    return z.rotation_difference(d).to_matrix()


def _lerp(a, b, t):
    return a + (b - a) * t


def _lerp2(a, b, t):
    return (_lerp(a[0], b[0], t), _lerp(a[1], b[1], t))


def _profile_at(profile, f):
    """profile: [(frac, a, b, c), ...] 升序；返回插值后的 (a, b, c)。"""
    if f <= profile[0][0]:
        return profile[0][1:]
    if f >= profile[-1][0]:
        return profile[-1][1:]
    for i in range(len(profile) - 1):
        f0 = profile[i][0]
        f1 = profile[i + 1][0]
        if f0 <= f <= f1:
            t = (f - f0) / max(f1 - f0, 1e-9)
            return tuple(_lerp(profile[i][k], profile[i + 1][k], t) for k in (1, 2, 3))
    return profile[-1][1:]


class Mesh:
    """极简顶点/面累积器；每个面记录材质下标。"""

    def __init__(self):
        self.v = []
        self.f = []  # [(tuple(indices), mat_index), ...]

    def vert(self, p):
        self.v.append(Vector(p))
        return len(self.v) - 1

    def face(self, idx, mat):
        self.f.append((tuple(idx), mat))

    def ring(self, center, u, v, ru, rv, segs, exp=2.0):
        ids = []
        for k in range(segs):
            t = TAU * k / segs
            c, s = math.cos(t), math.sin(t)
            if abs(exp - 2.0) < 1e-9:
                x, y = c, s
            else:
                x = math.copysign(abs(c) ** (2.0 / exp), c) if abs(c) > 1e-12 else 0.0
                y = math.copysign(abs(s) ** (2.0 / exp), s) if abs(s) > 1e-12 else 0.0
            ids.append(self.vert(center + u * (x * ru) + v * (y * rv)))
        return ids

    def bridge(self, r0, r1, mat):
        n = len(r0)
        for i in range(n):
            j = (i + 1) % n
            self.face((r0[i], r0[j], r1[j], r1[i]), mat)

    def cap(self, ring_ids, center, mat, flip=False):
        c = self.vert(center)
        n = len(ring_ids)
        for i in range(n):
            j = (i + 1) % n
            f = (ring_ids[j], ring_ids[i], c) if flip else (ring_ids[i], ring_ids[j], c)
            self.face(f, mat)

    def stats(self):
        return len(self.v), len(self.f), sum(len(i) - 2 for i, _ in self.f)


# ---------------------------------------------------------------- 放样
def _frames(points, ref):
    """沿折线求每点的 (tangent, u, v)；u×v = tangent。"""
    n = len(points)
    out = []
    for i in range(n):
        if i == 0:
            t = points[1] - points[0]
        elif i == n - 1:
            t = points[-1] - points[-2]
        else:
            t = points[i + 1] - points[i - 1]
        t = t.normalized()
        r = Vector(ref)
        v = r - t * r.dot(t)
        if v.length < 1e-6:
            r = Vector((0.0, 0.0, 1.0))
            v = r - t * r.dot(t)
            if v.length < 1e-6:
                r = Vector((1.0, 0.0, 0.0))
                v = r - t * r.dot(t)
        v = v.normalized()
        u = v.cross(t).normalized()               # u × v = t
        out.append((t, u, v))
    return out


def tube(m, points, radii, mat, segs=14, exp=2.0, ref=(0.0, -1.0, 0.0),
         cap_start=True, cap_end=True):
    """沿折线放样一根管子。radii: [(ru, rv), ...] 与 points 等长。"""
    frames = _frames(points, ref)
    rings = []
    for p, (ru, rv), (_, u, v) in zip(points, radii, frames):
        rings.append(m.ring(p, u, v, ru, rv, segs, exp))
    for i in range(len(rings) - 1):
        m.bridge(rings[i], rings[i + 1], mat)
    if cap_start:
        m.cap(rings[0], points[0], mat, flip=True)
    if cap_end:
        m.cap(rings[-1], points[-1], mat, flip=False)
    return rings


def limb(m, joints, radii, mat, segs=14, subdiv=4, exp=2.0, ref=(0.0, -1.0, 0.0)):
    """把关节折线加密后**一根连续管子**放样（不做分段拼接，避免"塑料关节"）。"""
    pts, rs = [], []
    for i in range(len(joints) - 1):
        for k in range(subdiv):
            t = k / subdiv
            pts.append(Vector(joints[i]).lerp(Vector(joints[i + 1]), t))
            rs.append(_lerp2(radii[i], radii[i + 1], t))
    pts.append(Vector(joints[-1]))
    rs.append(radii[-1])
    return tube(m, pts, rs, mat, segs=segs, exp=exp, ref=ref)


def ellipsoid(m, center, radii, mat, segs=16, rings=10, rot=None):
    """UV 球（外法线）。radii=(rx, ry, rz)；rot: 3×3，局部坐标 → 世界。"""
    R = rot if rot is not None else Matrix.Identity(3)
    c = Vector(center)
    rx, ry, rz = radii

    def at(theta, phi):
        loc = Vector((math.sin(theta) * math.cos(phi),
                      math.sin(theta) * math.sin(phi),
                      math.cos(theta)))
        return c + R @ Vector((loc.x * rx, loc.y * ry, loc.z * rz))

    top = m.vert(at(0.0, 0.0))
    rows = []
    for i in range(1, rings):
        theta = math.pi * i / rings
        rows.append([m.vert(at(theta, TAU * j / segs)) for j in range(segs)])
    bottom = m.vert(at(math.pi, 0.0))
    for j in range(segs):
        k = (j + 1) % segs
        m.face((top, rows[0][j], rows[0][k]), mat)
        m.face((bottom, rows[-1][k], rows[-1][j]), mat)
    for i in range(len(rows) - 1):
        a, b = rows[i], rows[i + 1]
        for j in range(segs):
            k = (j + 1) % segs
            m.face((a[j], b[j], b[k], a[k]), mat)
    return rows


# ---------------------------------------------------------------- 头 / 头发
# (归一化 z, 半宽系数, 半深系数, y 偏移系数) —— 由下颌过渡到颅顶
HEAD_PROFILE = [
    (-1.00, 0.30, 0.34, -0.14),   # 下巴底
    (-0.93, 0.44, 0.52, -0.12),
    (-0.82, 0.56, 0.66, -0.09),
    (-0.66, 0.66, 0.78, -0.06),
    (-0.46, 0.78, 0.88, -0.03),
    (-0.24, 0.90, 0.95, -0.01),
    (0.00, 0.97, 1.00, 0.00),
    (0.22, 0.99, 1.00, 0.01),
    (0.45, 0.97, 0.98, 0.02),
    (0.66, 0.90, 0.91, 0.03),
    (0.84, 0.75, 0.76, 0.03),
    (0.95, 0.48, 0.49, 0.03),
]


def head_loft(m, center, dir_up, cfg):
    """头：12 层椭圆环放样，带下颌/下巴，顶部封口。"""
    C = Vector(center)
    R = rot_z_to(dir_up)
    rx, ry, rz = cfg["head_r"]
    segs = 18
    rings = []
    for z_n, fx, fy, fyoff in HEAD_PROFILE:
        u = Vector((1.0, 0.0, 0.0))
        v = Vector((0.0, 1.0, 0.0))
        cen = C + R @ Vector((0.0, fyoff * ry, z_n * rz))
        rings.append(m.ring(cen, R @ u, R @ v, fx * rx, fy * ry, segs, 2.05))
    for i in range(len(rings) - 1):
        m.bridge(rings[i], rings[i + 1], MI["skin"])
    top_c = C + R @ Vector((0.0, 0.03 * ry, 1.02 * rz))
    bot_c = C + R @ Vector((0.0, -0.16 * ry, -1.01 * rz))
    m.cap(rings[-1], top_c, MI["skin"], flip=False)
    m.cap(rings[0], bot_c, MI["skin"], flip=True)
    return C, R


def hair_shell(m, center, radii, mat, segs=28, rings=18, rot=None):
    """头发：略大于头的椭球壳，发际线以下塌进头里（闭合体积，外面看就是发际线）。

    发际线（归一化局部坐标）：前额高（z_n≈0.30）、两侧与后脑低（z_n≈-0.14）。
    rot 必须和头一致，否则低头时头发会歪（竖直椭球套在倾斜的头上）。
    """
    R = rot if rot is not None else Matrix.Identity(3)
    c = Vector(center)
    rx, ry, rz = radii
    inner = 0.72

    def at(theta, phi):
        loc = Vector((math.sin(theta) * math.cos(phi),
                      math.sin(theta) * math.sin(phi),
                      math.cos(theta)))
        z_n, y_n = loc.z, loc.y
        u = min(1.0, max(0.0, (-y_n - 0.10) / 0.75))
        thresh = -0.14 + 0.42 * (u * u * (3.0 - 2.0 * u))   # 前额高、两侧后脑低
        t = z_n - thresh
        w = 0.20                      # 发际线过渡带宽（归一化）
        if t >= w:
            f = 1.0
        elif t <= -0.10:
            f = inner
        else:
            v = (t + 0.10) / (w + 0.10)
            v = v * v * (3.0 - 2.0 * v)
            f = inner + (1.0 - inner) * v
        return c + R @ Vector((loc.x * rx * f, loc.y * ry * f, loc.z * rz * f))

    top = m.vert(at(0.0, 0.0))
    rows = []
    for i in range(1, rings):
        theta = math.pi * i / rings
        rows.append([m.vert(at(theta, TAU * j / segs)) for j in range(segs)])
    bottom = m.vert(at(math.pi, 0.0))
    for j in range(segs):
        k = (j + 1) % segs
        m.face((top, rows[0][j], rows[0][k]), mat)
        m.face((bottom, rows[-1][k], rows[-1][j]), mat)
    for i in range(len(rows) - 1):
        a, b = rows[i], rows[i + 1]
        for j in range(segs):
            k = (j + 1) % segs
            m.face((a[j], b[j], b[k], a[k]), mat)


def head(m, center, dir_up, cfg):
    """头 + 头发 + 耳 + 鼻。dir_up 为头部 +Z 朝向（低头时前倾）。"""
    C, R = head_loft(m, center, dir_up, cfg)
    rx, ry, rz = cfg["head_r"]
    hc = C + R @ Vector((0.0, 0.010, 0.014))
    hair_shell(m, hc, (rx * 1.10, ry * 1.075, rz * 1.06), MI["hair"],
               segs=28, rings=18, rot=R)
    # 耳
    for s in (-1.0, 1.0):
        ec = C + R @ Vector((s * rx * 0.96, 0.008, -0.020))
        ellipsoid(m, ec, (0.009, 0.019, 0.028), MI["skin"], segs=10, rings=6, rot=R)
    # 鼻：三角锥，基座埋进脸里
    bc = C + R @ Vector((0.0, -ry * 0.900, -0.245 * rz))
    tip = C + R @ Vector((0.0, -ry * 1.065, -0.275 * rz))
    ring = []
    for k in range(6):
        t = TAU * k / 6
        ring.append(m.vert(bc + R @ Vector((0.021 * math.cos(t), 0.0,
                                            0.030 * math.sin(t)))))
    tv = m.vert(tip)
    bvv = m.vert(bc)
    for k in range(6):
        j = (k + 1) % 6
        m.face((ring[k], ring[j], tv), MI["skin"])
        m.face((ring[j], ring[k], bvv), MI["skin"])


# ---------------------------------------------------------------- 躯干
# (沿髋→颈根弧长比例, 半宽, 半厚, 超椭圆指数)
TORSO_PROFILE = [
    (0.000, 0.170, 0.113, 2.30),   # 下摆
    (0.045, 0.177, 0.117, 2.30),   # 下摆外扩（略宽松）
    (0.130, 0.169, 0.111, 2.25),
    (0.210, 0.158, 0.103, 2.20),   # 腰
    (0.290, 0.152, 0.100, 2.20),
    (0.400, 0.157, 0.104, 2.20),
    (0.520, 0.168, 0.111, 2.30),
    (0.640, 0.180, 0.117, 2.40),   # 胸
    (0.760, 0.190, 0.120, 2.50),
    (0.850, 0.189, 0.116, 2.60),   # 肩线
    (0.910, 0.147, 0.100, 2.40),   # 斜方肌
    (0.960, 0.094, 0.078, 2.10),
    (1.000, 0.059, 0.056, 2.00),   # 颈根
]

SHOULDER_Y = 0.850   # 肩线在躯干弧长上的位置
SHOULDER_X = 0.172


def trunk_chain(hip, angles_deg, seg_lens):
    """从髋中心向上做正向运动学。angles_deg 长度 = len(seg_lens)+1。"""
    pts = [Vector(hip)]
    dirs = []
    for a in angles_deg:
        r = math.radians(a)
        dirs.append(Vector((0.0, -math.sin(r), math.cos(r))))
    for i, ln in enumerate(seg_lens):
        pts.append(pts[-1] + dirs[i] * ln)
    return pts, dirs


def chain_at(pts, dirs, seg_lens, f):
    """按弧长比例 f∈[0,1]（只走前 len(seg_lens) 段）取位置与切向。"""
    total = sum(seg_lens)
    target = max(0.0, min(1.0, f)) * total
    acc = 0.0
    for i, ln in enumerate(seg_lens):
        if target <= acc + ln or i == len(seg_lens) - 1:
            t = (target - acc) / max(ln, 1e-9)
            return pts[i].lerp(pts[i + 1], min(1.0, max(0.0, t))), dirs[i]
        acc += ln
    return pts[-1], dirs[-1]


def torso(m, pts, dirs, seg_lens, mat, segs=18):
    rings = []
    n_ring = 14
    for i in range(n_ring):
        f = i / (n_ring - 1)
        p, t = chain_at(pts, dirs, seg_lens, f)
        ru, rv, exp = _profile_at(TORSO_PROFILE, f)
        v = Vector((0.0, -1.0, 0.0))
        v = v - t * v.dot(t)
        if v.length < 1e-6:
            v = Vector((1.0, 0.0, 0.0)) - t * t.x
        v.normalize()
        u = v.cross(t).normalized()
        rings.append(m.ring(p, u, v, ru, rv, segs, exp))
    for i in range(len(rings) - 1):
        m.bridge(rings[i], rings[i + 1], mat)
    m.cap(rings[0], chain_at(pts, dirs, seg_lens, 0.0)[0] - dirs[0] * 0.02, mat, flip=True)
    m.cap(rings[-1], chain_at(pts, dirs, seg_lens, 1.0)[0], mat, flip=False)
    return rings


def shoulder_joint(pts, dirs, seg_lens, side):
    p, _ = chain_at(pts, dirs, seg_lens, SHOULDER_Y)
    return p + Vector((side * SHOULDER_X, 0.004, -0.028))


def ik2(S, W, L1, L2, pole):
    """两骨 IK：已知肩 S、腕 W、骨长 L1/L2、极向量 pole，返回肘 E。"""
    S, W = Vector(S), Vector(W)
    d = W - S
    dist = min(max(d.length, 1e-4), (L1 + L2) * 0.9995)
    dhat = d.normalized()
    a = (L1 * L1 - L2 * L2 + dist * dist) / (2.0 * dist)
    h = math.sqrt(max(L1 * L1 - a * a, 0.0))
    p = Vector(pole)
    p = p - dhat * p.dot(dhat)
    if p.length < 1e-6:
        p = Vector((0.0, -1.0, 0.0)) - dhat * dhat.y
    p.normalize()
    return S + dhat * a + p * h


# ---------------------------------------------------------------- 四肢
def arm(m, side, shoulder, wrist, hand_dir, palm_normal, cfg):
    """一条手臂：连续皮肤管（肩→肘→腕）+ 短袖 + 手 + 拇指。"""
    S = Vector(shoulder)
    W = Vector(wrist)
    L1, L2 = cfg["arm_l1"], cfg["arm_l2"]
    E = ik2(S, W, L1, L2, cfg["arm_pole"])

    limb(m, [S, E, W],
         [(0.051, 0.053), (0.045, 0.047), (0.032, 0.035)],
         MI["skin"], segs=12, subdiv=5)
    # 短袖：肩部自己收成圆头（伸进躯干里收口），到上臂 62% 收口
    ad = (E - S).normalized()
    sleeve = [S - ad * 0.034 + Vector((-side * 0.016, 0.0, 0.0)),
              S - ad * 0.012 + Vector((-side * 0.005, 0.0, 0.0)),
              S + ad * 0.012,
              S.lerp(E, 0.30),
              S.lerp(E, 0.50),
              S.lerp(E, cfg["sleeve_t"])]
    limb(m, sleeve,
         [(0.013, 0.013), (0.040, 0.042), (0.054, 0.056),
          (0.057, 0.060), (0.057, 0.060), (0.047, 0.049)],
         MI["shirt"], segs=14, subdiv=3)
    # 手
    hd = Vector(hand_dir).normalized()
    pn = Vector(palm_normal).normalized()
    pn = (pn - hd * pn.dot(hd)).normalized()
    u = pn.cross(hd).normalized()
    hand_len = cfg["hand_len"]
    secs = [(0.00, 0.028, 0.019), (0.20, 0.035, 0.020), (0.50, 0.034, 0.018),
            (0.78, 0.030, 0.015), (0.93, 0.024, 0.012), (1.00, 0.014, 0.008)]
    pts = [W + hd * (hand_len * s) for s, _, _ in secs]
    radii = [(ru, rv) for _, ru, rv in secs]
    tube(m, pts, radii, MI["skin"], segs=10, exp=2.4, ref=pn,
         cap_start=True, cap_end=True)
    # 拇指
    root = W + hd * (hand_len * 0.22) + u * 0.026
    tip = root + hd * (hand_len * 0.36) + u * 0.022
    limb(m, [root, tip], [(0.014, 0.014), (0.009, 0.009)], MI["skin"],
         segs=8, subdiv=2)
    return E


def leg(m, side, hip, knee, ankle):
    """一条腿：一根连续宽松裤管（髋→膝→踝），无拼接关节。"""
    limb(m, [hip, knee, ankle],
         [(0.100, 0.107), (0.085, 0.090), (0.060, 0.064)],
         MI["pants"], segs=14, subdiv=6)


def shoe(m, ankle, yaw_deg=0.0, pitch_deg=0.0):
    """鞋：沿 −Y 方向放样；脚踝处接裤脚，鞋底 ≈ z 0。pitch>0 = 脚尖抬起。"""
    A = Vector(ankle)
    secs = [
        (0.072, 0.042, 0.033, 0.039),
        (0.032, 0.050, 0.042, 0.048),
        (-0.020, 0.048, 0.048, 0.045),
        (-0.090, 0.038, 0.050, 0.035),
        (-0.152, 0.028, 0.044, 0.025),
        (-0.188, 0.021, 0.030, 0.018),
    ]
    rot = (Matrix.Rotation(math.radians(yaw_deg), 3, "Z")
           @ Matrix.Rotation(math.radians(pitch_deg), 3, "X"))
    pts, radii = [], []
    for dy, cz, ru, rv in secs:
        pts.append(A + rot @ Vector((0.0, dy, cz - A.z)))
        radii.append((ru, rv))
    tube(m, pts, radii, MI["shoes"], segs=12, exp=2.6, ref=(0.0, 0.0, 1.0),
         cap_start=True, cap_end=True)


def neck(m, base, top):
    b, t = Vector(base), Vector(top)
    limb(m, [b, t], [(0.048, 0.050), (0.043, 0.045)],
         MI["skin"], segs=12, subdiv=2)
    # 圆领口：一小段比脖子粗的衣领
    d = (t - b).normalized()
    limb(m, [b - d * 0.012, b + d * 0.018],
         [(0.058, 0.060), (0.052, 0.054)], MI["shirt"], segs=14, subdiv=2)


def phone_prop(m, center, rot, mat=None):
    """手机：一片薄椭球（点云里读得出"手里有块屏"）。"""
    ellipsoid(m, center, (0.036, 0.074, 0.005), MI["hair"] if mat is None else mat,
              segs=12, rings=6, rot=rot)


# ---------------------------------------------------------------- 姿势
def build_stand(pal, cfg):
    """站立，双手自然下垂，重心略偏一侧。"""
    m = Mesh()
    hip = Vector((0.006, 0.0, 0.895))
    angles = (1.0, 0.5, -0.5, 0.0, 1.0, 2.0)
    seg = [0.115, 0.160, 0.195, 0.045, 0.065]

    pts, dirs = trunk_chain(hip, angles, seg)
    torso(m, pts, dirs, seg[:4], MI["shirt"], segs=18)
    ellipsoid(m, Vector((0.004, 0.002, 0.892)), (0.158, 0.108, 0.112),
              MI["pants"], segs=14, rings=7)
    neck(m, pts[4], pts[5])
    head(m, pts[5] + dirs[5] * 0.100, dirs[5], cfg)

    for side in (1.0, -1.0):
        sh = shoulder_joint(pts, dirs, seg[:4], side)
        wrist = Vector((side * 0.205, 0.032, 0.858))
        hand_dir = Vector((side * 0.02, -0.13, -1.0)).normalized()
        palm = Vector((-side, 0.18, 0.0))
        pole = Vector((side * 0.42, 0.88, 0.06))
        arm(m, side, sh, wrist, hand_dir, palm, dict(cfg, arm_pole=pole))

        hj = Vector((side * 0.092, 0.004, 0.884))
        ankle = Vector((side * 0.100, 0.012, 0.086))
        knee = ik2(hj, ankle, cfg["leg_l1"], cfg["leg_l2"],
                   Vector((side * 0.16, -1.0, 0.0)))
        leg(m, side, hj, knee, ankle)
        shoe(m, ankle, yaw_deg=side * 6.0)
    return m, {"pose": "stand"}


def build_sit(pal, cfg):
    """坐在 45 cm 凳上吃面：上身前倾、低头，双手搁在 0.73–0.75 m 桌面上方。"""
    m = Mesh()
    hip = Vector((0.0, 0.026, 0.548))
    angles = (18.0, 24.0, 30.0, 34.0, 38.0, 42.0)
    seg = [0.115, 0.160, 0.195, 0.045, 0.065]

    pts, dirs = trunk_chain(hip, angles, seg)
    torso(m, pts, dirs, seg[:4], MI["shirt"], segs=18)
    ellipsoid(m, Vector((0.0, 0.030, 0.532)), (0.164, 0.112, 0.080),
              MI["pants"], segs=14, rings=7)
    neck(m, pts[4], pts[5])
    head(m, pts[5] + dirs[5] * 0.100, dirs[5], cfg)

    for side in (1.0, -1.0):
        sh = shoulder_joint(pts, dirs, seg[:4], side)
        # 手落在实测桌面上：地面 h=-1.12、桌面 h=-0.66 → 桌面高 0.46 m，
        # 腕关节比桌面高 ~3 cm（手掌下缘 ~0.472 → 离桌面 1.2 cm，略微悬空）
        wrist = Vector((side * 0.190, -0.400, 0.560))
        hand_dir = Vector((side * 0.02, -1.0, -0.10)).normalized()
        palm = Vector((0.0, 0.05, -1.0))
        pole = Vector((side * 0.32, 0.28, -1.0))
        arm(m, side, sh, wrist, hand_dir, palm, dict(cfg, arm_pole=pole))

        hj = Vector((side * 0.090, 0.030, 0.515))
        ankle = Vector((side * 0.108, -0.396, 0.086))
        knee = ik2(hj, ankle, cfg["leg_l1"], cfg["leg_l2"],
                   Vector((side * 0.20, -1.0, 0.0)))
        leg(m, side, hj, knee, ankle)
        shoe(m, ankle, yaw_deg=side * 3.0)
    return m, {"pose": "sit"}


def build_phone(pal, cfg):
    """坐在 45 cm 凳上低头看手机：背更直、头低约 30°，双手在胸前捧屏。"""
    m = Mesh()
    hip = Vector((0.0, 0.020, 0.548))
    angles = (10.0, 14.0, 18.0, 22.0, 24.0, 30.0)
    seg = [0.115, 0.160, 0.195, 0.045, 0.065]

    pts, dirs = trunk_chain(hip, angles, seg)
    torso(m, pts, dirs, seg[:4], MI["shirt"], segs=18)
    ellipsoid(m, Vector((0.0, 0.030, 0.532)), (0.164, 0.112, 0.080),
              MI["pants"], segs=14, rings=7)
    neck(m, pts[4], pts[5])
    head(m, pts[5] + dirs[5] * 0.100, dirs[5], cfg)

    # 手机（在两只手中间，屏幕朝脸）
    ph_rot = Matrix.Rotation(math.radians(-52.0), 3, "X")
    phone_prop(m, Vector((0.0, -0.375, 0.905)), ph_rot)

    for side in (1.0, -1.0):
        sh = shoulder_joint(pts, dirs, seg[:4], side)
        wrist = Vector((side * 0.080, -0.330, 0.912))
        hand_dir = Vector((-side * 0.62, -0.72, 0.30)).normalized()
        palm = Vector((-side * 0.55, -0.15, 0.82))
        pole = Vector((side * 0.85, 0.35, -0.40))
        arm(m, side, sh, wrist, hand_dir, palm, dict(cfg, arm_pole=pole))

        hj = Vector((side * 0.090, 0.030, 0.515))
        ankle = Vector((side * 0.108, -0.396, 0.086))
        knee = ik2(hj, ankle, cfg["leg_l1"], cfg["leg_l2"],
                   Vector((side * 0.20, -1.0, 0.0)))
        leg(m, side, hj, knee, ankle)
        shoe(m, ankle, yaw_deg=side * 3.0)
    return m, {"pose": "phone"}


def _walk(pal, cfg, phase):
    """走路一帧。phase=+1：+X 侧（人物左手边）腿在前；-1 相反。

    两帧共用同一髋高/躯干/头，只有四肢角度不同 —— 交替播放时身高不变。
    """
    m = Mesh()
    hip = Vector((0.0, 0.0, 0.895))
    angles = (4.0, 3.5, 3.0, 2.0, 2.0, 3.0)
    seg = [0.115, 0.160, 0.195, 0.045, 0.065]

    pts, dirs = trunk_chain(hip, angles, seg)
    torso(m, pts, dirs, seg[:4], MI["shirt"], segs=18)
    ellipsoid(m, Vector((0.0, 0.002, 0.892)), (0.158, 0.108, 0.112),
              MI["pants"], segs=14, rings=7)
    neck(m, pts[4], pts[5])
    head(m, pts[5] + dirs[5] * 0.100, dirs[5], cfg)

    for side in (1.0, -1.0):
        front = (side == phase)
        sh = shoulder_joint(pts, dirs, seg[:4], side)
        # 手臂与同侧腿反相：腿在前 → 同侧手在后
        wrist_y = 0.150 if front else -0.225
        wrist_z = 0.845 if front else 0.905
        wrist = Vector((side * 0.205, wrist_y, wrist_z))
        hand_dir = Vector((side * 0.03, -0.12, -1.0)).normalized()
        palm = Vector((-side, 0.18, 0.0))
        pole = Vector((side * 0.45, 0.80, 0.10))
        arm(m, side, sh, wrist, hand_dir, palm, dict(cfg, arm_pole=pole))

        hj = Vector((side * 0.092, 0.004, 0.884))
        ankle_y = -0.180 if front else 0.160
        ankle = Vector((side * 0.100, ankle_y, 0.086))
        knee = ik2(hj, ankle, cfg["leg_l1"], cfg["leg_l2"],
                   Vector((side * 0.16, -1.0, 0.0)))
        leg(m, side, hj, knee, ankle)
        shoe(m, ankle, yaw_deg=side * 6.0)
    return m, {"pose": "walkA" if phase > 0 else "walkB",
               "phase": "left-fwd" if phase > 0 else "right-fwd"}


def build_walk_a(pal, cfg):
    return _walk(pal, cfg, +1.0)


def build_walk_b(pal, cfg):
    return _walk(pal, cfg, -1.0)


DEFAULT_CFG = {
    "arm_l1": 0.290,
    "arm_l2": 0.245,
    "leg_l1": 0.415,
    "leg_l2": 0.405,
    "sleeve_t": 0.62,
    "hand_len": 0.170,
    "head_r": (0.081, 0.093, 0.116),
    "arm_pole": (0.4, 0.85, 0.05),
}

POSES = {
    "npc_stand": build_stand,
    "npc_sit": build_sit,
    "npc_phone": build_phone,
    "npc_walkA": build_walk_a,
    "npc_walkB": build_walk_b,
}

# 人物配色（sRGB）：皮 / 发 / 衣 / 裤 / 鞋
# walkA/walkB 是同一个人交替两帧 → 配色必须完全一致
PALETTES = {
    "npc_stand": {
        "skin": (0.760, 0.580, 0.455),
        "hair": (0.085, 0.075, 0.070),
        "shirt": (0.815, 0.820, 0.795),
        "pants": (0.225, 0.245, 0.285),
        "shoes": (0.300, 0.280, 0.260),
    },
    "npc_sit": {
        "skin": (0.720, 0.545, 0.425),
        "hair": (0.110, 0.085, 0.065),
        "shirt": (0.595, 0.655, 0.735),
        "pants": (0.195, 0.205, 0.225),
        "shoes": (0.760, 0.750, 0.715),
    },
    "npc_phone": {
        "skin": (0.700, 0.535, 0.420),
        "hair": (0.070, 0.065, 0.062),
        "shirt": (0.430, 0.470, 0.440),
        "pants": (0.170, 0.165, 0.160),
        "shoes": (0.520, 0.500, 0.465),
    },
    "npc_walkA": {
        "skin": (0.745, 0.560, 0.430),
        "hair": (0.095, 0.080, 0.070),
        "shirt": (0.360, 0.415, 0.545),
        "pants": (0.160, 0.170, 0.190),
        "shoes": (0.620, 0.600, 0.560),
    },
}
PALETTES["npc_walkB"] = PALETTES["npc_walkA"]


CLOTH_AMP = {"shirt": 0.0024, "pants": 0.0022, "hair": 0.0012,
             "skin": 0.0006, "shoes": 0.0009}


def cloth_noise(m, scale=13.0):
    """按材质给顶点加低频位移：衣服褶皱感，避免"塑料小人"式完美曲面。"""
    from mathutils import noise as mnoise
    amp = [0.0] * len(m.v)
    for idx, mat in m.f:
        a = CLOTH_AMP[MATS[mat]]
        for i in idx:
            if a > amp[i]:
                amp[i] = a
    for i, p in enumerate(m.v):
        if amp[i] <= 0.0:
            continue
        d = mnoise.noise_vector(p * scale)
        m.v[i] = p + d * amp[i]


def build(pose_name, cfg=None):
    """返回 (Mesh, meta)，含布料噪声。归一化在 build_npc.py 里做。"""
    cfg = dict(DEFAULT_CFG if cfg is None else cfg)
    pal = PALETTES[pose_name]
    m, meta = POSES[pose_name](pal, cfg)
    cloth_noise(m)
    meta["palette"] = pal
    meta["cfg"] = cfg
    return m, meta
