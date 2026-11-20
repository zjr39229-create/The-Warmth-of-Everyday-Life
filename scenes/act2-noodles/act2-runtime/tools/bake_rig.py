#!/usr/bin/env python
"""GLB（网格 + 骨架 + 蒙皮权重）→ 运行时蒙皮资产三件套。

产物：
  <out>.bin        中立姿势点云，16 B/点（xyz f32 + rgb u8 + size u8），格式与现有 bin 完全一致
  <out>.skin.bin   每点 8 B：4 个骨骼索引(u8) + 4 个权重(u8, 和=255)
  <out>.rig.json   20 骨层级 + 中立姿势局部 TRS + inverseBind（行主序 16 浮点）

坐标约定（与 bake_local_lit 的 OBJ 坐标一致）：
  x = 右, y = 后（面朝 −y）, z = 上；脚底 z = 0，踝 z ≈ 0.10，髋 z ≈ 0.88

绑定姿势 = neutral.json 描述的中立 A-pose（不是 GLB 的 T-pose）。
inverseBind = inverse(中立姿势下的世界矩阵) ⇒ 运行时摆回中立姿势，点云原样不动。

用法：
  python tools/bake_rig.py --id npc_stand_01 \
      --glb ..\\act2-assets\\m1_npc_vehicle\\npc\\human_tee_v001\\human_tee_v001.glb \
      --out data/rig/npc_stand_01.bin --skin-out data/rig/npc_stand_01.skin.bin \
      --rig-out data/rig/npc_stand_01.rig.json
  （--at / --yaw / --spacing 默认从 props.json、npc_bake.json 取，保证光照和摆位与现在一致）
"""
import argparse
import json
import os
import subprocess
import sys
import tempfile

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
RT = os.path.dirname(HERE)
sys.path.insert(0, HERE)

import glb_pose as gp                     # noqa: E402

# glTF(Y 上) → OBJ(Z 上，面朝 −Y)
T4 = np.array([[1, 0, 0, 0], [0, 0, -1, 0], [0, 1, 0, 0], [0, 0, 0, 1]], float)
T4i = np.linalg.inv(T4)


def rot_axis(axis, deg):
    """模型空间单轴旋转（x/y/z，度）。"""
    ax = {"x": 0, "y": 1, "z": 2}[axis.lower()]
    th = np.radians(deg)
    c, s = np.cos(th), np.sin(th)
    R = np.eye(3)
    i, j = (ax + 1) % 3, (ax + 2) % 3
    R[i, i] = c; R[i, j] = -s
    R[j, i] = s; R[j, j] = c
    return R


def chain_rot(steps):
    """[["y",74],["x",-5]] → 按顺序叠加的旋转矩阵（先 y 后 x，即 R = Rx·Ry）。"""
    D = np.eye(3)
    for axis, deg in steps:
        D = rot_axis(axis, deg) @ D
    return D


def rot_about_pivot(D, p):
    M = np.eye(4)
    M[:3, :3] = D
    M[:3, 3] = p - D @ p
    return M


def quat_from_mat(R):
    tr = R[0, 0] + R[1, 1] + R[2, 2]
    if tr > 0:
        s = np.sqrt(tr + 1.0) * 2
        q = [(R[2, 1] - R[1, 2]) / s, (R[0, 2] - R[2, 0]) / s, (R[1, 0] - R[0, 1]) / s, 0.25 * s]
    elif R[0, 0] > R[1, 1] and R[0, 0] > R[2, 2]:
        s = np.sqrt(1.0 + R[0, 0] - R[1, 1] - R[2, 2]) * 2
        q = [0.25 * s, (R[0, 1] + R[1, 0]) / s, (R[0, 2] + R[2, 0]) / s, (R[2, 1] - R[1, 2]) / s]
    elif R[1, 1] > R[2, 2]:
        s = np.sqrt(1.0 + R[1, 1] - R[0, 0] - R[2, 2]) * 2
        q = [(R[0, 1] + R[1, 0]) / s, 0.25 * s, (R[1, 2] + R[2, 1]) / s, (R[0, 2] - R[2, 0]) / s]
    else:
        s = np.sqrt(1.0 + R[2, 2] - R[0, 0] - R[1, 1]) * 2
        q = [(R[0, 2] + R[2, 0]) / s, (R[1, 2] + R[2, 1]) / s, 0.25 * s, (R[1, 0] - R[0, 1]) / s]
    q = np.array(q, float)
    return q / np.linalg.norm(q)


def write_obj(path, V, F, C):
    lines = []
    if C is None:
        for v in V:
            lines.append("v %.6f %.6f %.6f" % (v[0], v[1], v[2]))
    else:
        for v, c in zip(V, C):
            lines.append("v %.6f %.6f %.6f %.4f %.4f %.4f" % (v[0], v[1], v[2], c[0], c[1], c[2]))
    for k in range(0, len(F), 3):
        lines.append("f %d %d %d" % (F[k] + 1, F[k + 1] + 1, F[k + 2] + 1))
    open(path, "w", encoding="utf-8").write("\n".join(lines) + "\n")


def dense_skin(glb, Mn, jidx, nB):
    """把一个（与主骨架同名、同 T-pose 的）GLB 蒙到中立姿势。

    返回 (V, F, C, vw)：
      V   中立姿势下的顶点（OBJ 空间，z 上、面朝 −y）
      F   (m,3) 面索引
      C   逐顶点颜色（可能 None）
      vw  (n,nB) 稠密权重，行和 = 1，列号 = 主骨架的骨索引

    为什么按**名字**对齐骨：挂件（手机 / 长勺）是独立 GLB，骨骼节点顺序可能不同，
    只有名字是可靠的。它的权重 100% 落在 Hand.R 上，所以蒙完之后手机就在手里。
    """
    s = gp.Skinned(glb)
    if not s.skin or s.joints is None or s.weights is None:
        raise SystemExit(f"{os.path.basename(str(getattr(glb, 'path', '')))} 没有蒙皮，不能当挂件")
    names = [n.get("name") for n in s.nodes]
    jn_ = [names[j] for j in s.joint_nodes]
    Mb = [T4 @ s.globals_at(None, 0)[nid] @ T4i for nid in s.joint_nodes]
    P0 = T4 @ np.concatenate([s.pos.astype(np.float64), np.ones((len(s.pos), 1))], 1).T
    P0 = P0[:3].T
    W = s.weights.astype(np.float64)
    W = W / np.maximum(W.sum(1, keepdims=True), 1e-9)
    J = s.joints.astype(np.int64)

    V = np.zeros_like(P0)
    vw = np.zeros((len(P0), nB), np.float64)
    for k in range(4):
        jj, ww = J[:, k], W[:, k]
        for bi in np.unique(jj):
            nm = jn_[bi]
            if nm not in jidx:
                continue
            tgt = jidx[nm]
            sel = (jj == bi) & (ww > 1e-6)
            if not sel.any():
                continue
            M = Mn[tgt] @ np.linalg.inv(Mb[bi])
            p4 = np.concatenate([P0[sel], np.ones((int(sel.sum()), 1))], 1) @ M.T
            V[sel] += ww[sel][:, None] * p4[:, :3]
            vw[sel, tgt] += ww[sel]
    F = s.idx.reshape(-1, 3) if s.idx is not None else None
    return V, F, s.colour, vw


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--id", required=True, help="props.json 里的 id（取 at/yaw）")
    ap.add_argument("--glb", required=True)
    ap.add_argument("--neutral", default=os.path.join(RT, "data", "rig", "neutral.json"))
    ap.add_argument("--spacing", type=float, default=None)
    ap.add_argument("--at", default=None, help="覆盖 props.json 的 at（x,y,z）")
    ap.add_argument("--yaw", type=float, default=None)
    ap.add_argument("--cut-below", type=float, default=None, help="切掉模型空间该高度以下的点（默认从 npc_bake.json 取）")
    ap.add_argument("--scale", type=float, default=None, help="整体缩放（默认从 npc_bake.json 取）")
    ap.add_argument("--height", type=float, default=None,
                    help="按**最终身高（米）**定尺寸；给了它就忽略 --scale。"
                         "缩放是均匀的，所以它不改变比例 —— 比例问题是 --leg-stretch 的事")
    ap.add_argument("--leg-stretch", type=float, default=None,
                    help="腿长系数（1 = 原样）。只沿 z 拉：脚底不动、躯干整体上移、"
                         "过渡带藏在衣摆下；骨头的 z 跟着同一映射走，中立姿势仍逐点不变")
    ap.add_argument("--stretch-band", default=None,
                    help="拉伸过渡带，占身高的比例 z0,z1（默认 0.37,0.51）")
    ap.add_argument("--attach", action="append", default=None,
                    help="挂件 GLB（手机 / 长勺）：同骨架、按 Hand.R 权重一起蒙；可重复")
    ap.add_argument("--out", required=True)
    ap.add_argument("--lit", action="store_true",
                    help="route A：输出 20 字节/点（反照率 + 八面体法线），运行时受光。"
                         "不带就是原来的 16 字节烘焙色。")
    ap.add_argument("--skin-out", default=None)
    ap.add_argument("--rig-out", default=None)
    ap.add_argument("--env-diffuse", type=float, default=None)
    ap.add_argument("--base-scale", type=float, default=None)
    ap.add_argument("--refl-gain", type=float, default=None)
    ap.add_argument("--env-spec", type=float, default=None)
    ap.add_argument("--occlusion", type=float, default=None)
    ap.add_argument("--ambient-mode", default="sum")
    ap.add_argument("--shoulder", type=float, default=1.2)
    ap.add_argument("--keep-obj", action="store_true")
    a = ap.parse_args()

    props = json.load(open(os.path.join(RT, "props.json"), encoding="utf-8"))
    prop = next((p for p in props.get("props", []) if p.get("id") == a.id), None)
    if prop is None:
        raise SystemExit(f"props.json 里没有 {a.id}")
    bake_cfg = json.load(open(os.path.join(RT, "data", "npc_bake.json"), encoding="utf-8"))
    entry = (bake_cfg.get("instances") or {}).get(a.id, {})
    defaults = bake_cfg.get("defaults") or {}

    at = [float(x) for x in (a.at.split(",") if a.at else prop["at"])]
    yaw = float(a.yaw if a.yaw is not None else prop.get("yaw", 0.0))
    spacing = float(a.spacing or entry.get("spacing") or defaults.get("spacing", 0.018))

    def resolve(p):
        """npc_bake.json 里的相对路径 → 绝对路径（相对 data/ 或 runtime 根）。"""
        if not p or os.path.isabs(p):
            return p
        for base in (os.path.join(RT, "data"), RT):
            q = os.path.normpath(os.path.join(base, p))
            if os.path.exists(q):
                return q
        return os.path.normpath(os.path.join(RT, "data", p))

    # 光照 / 缩放 / 切高 / 挂件：命令行优先，否则从 npc_bake.json 的实例条目取
    # （这样「重烘一个人」只要记住 --id 和 --glb，其余参数不会跟旧版跑偏）
    for key, arg, dv in (("envDiffuse", "env_diffuse", 0.85),
                         ("baseScale", "base_scale", 1.0),
                         ("reflGain", "refl_gain", 0.15),
                         ("envSpec", "env_spec", 0.15),
                         ("occlusion", "occlusion", 0.0)):
        if getattr(a, arg) is None:
            v = entry.get(key)
            if v is None:
                v = defaults.get(key, dv)
            setattr(a, arg, float(v))
    if a.scale is None:
        a.scale = float(entry.get("scale") or 1.0)
    # 定高：比 --scale 好记的方向 —— 写"这个人多高"就行，工具自己算缩放
    if a.height is None and entry.get("height") is not None:
        a.height = float(entry["height"])
    if a.height is not None and abs(a.scale - 1.0) > 1e-6:
        print(f"  给了 --height {a.height}，忽略 --scale {a.scale}")
        a.scale = 1.0
    # 身材微调：腿长系数（1 = 原样）。写 { "legStretch": { "k": 1.12, "band": [0.37, 0.51] } }
    if a.leg_stretch is None:
        ls = entry.get("legStretch")
        if isinstance(ls, dict):
            a.leg_stretch = float(ls.get("k") or 1.0)
            if a.stretch_band is None and ls.get("band"):
                a.stretch_band = ",".join(str(x) for x in ls["band"])
        else:
            a.leg_stretch = float(ls or 1.0)
    if a.stretch_band is None:
        a.stretch_band = "0.37,0.51"
    a.stretch_band = [float(x) for x in str(a.stretch_band).split(",")]
    if len(a.stretch_band) != 2:
        raise SystemExit("--stretch-band 要写成 z0,z1（占身高的比例），例如 0.37,0.51")
    if a.cut_below is None:
        a.cut_below = float(entry.get("cutBelow") or 0.0)
    if not a.attach:
        a.attach = [resolve(att["glb"] if isinstance(att, dict) else att)
                    for att in (entry.get("attach") or [])]
    else:
        a.attach = [resolve(p) for p in a.attach]
    neutral = json.load(open(a.neutral, encoding="utf-8"))
    deltas = {k: v for k, v in neutral.items() if not k.startswith("_")}

    glb = gp.Glb(a.glb)
    sk = gp.Skinned(glb)
    if not sk.skin:
        raise SystemExit("这个 GLB 没有 skin，不能做蒙皮")
    names = [n.get("name") for n in sk.nodes]
    joint_nodes = sk.joint_nodes
    jname = [names[j] for j in joint_nodes]
    nJ = len(joint_nodes)

    idx_of = {nid: i for i, nid in enumerate(joint_nodes)}
    parent_joint = []
    for nid in joint_nodes:
        p = sk.parent.get(nid)
        while p is not None and p not in idx_of:
            p = sk.parent.get(p)
        parent_joint.append(idx_of[p] if p is not None else -1)

    # ---- 绑定姿势（T-pose）世界矩阵，转换到 OBJ 空间
    Mbind = [T4 @ sk.globals_at(None, 0)[nid] @ T4i for nid in joint_nodes]
    Lbind = []
    for i in range(nJ):
        pj = parent_joint[i]
        Lbind.append(Mbind[i] if pj < 0 else np.linalg.inv(Mbind[pj]) @ Mbind[i])

    # ---- 父先子后的拓扑序
    order, seen = [], [False] * nJ
    def visit(i):
        if seen[i]:
            return
        if parent_joint[i] >= 0:
            visit(parent_joint[i])
        seen[i] = True
        order.append(i)
    for i in range(nJ):
        visit(i)

    # ---- 中立姿势
    Mn = [None] * nJ
    for i in order:
        pj = parent_joint[i]
        M = Lbind[i] if pj < 0 else Mn[pj] @ Lbind[i]
        if jname[i] in deltas:
            M = rot_about_pivot(chain_rot(deltas[jname[i]]), M[:3, 3]) @ M
        Mn[i] = M

    Ln = []
    for i in range(nJ):
        pj = parent_joint[i]
        Ln.append(Mn[i] if pj < 0 else np.linalg.inv(Mn[pj]) @ Mn[i])

    # ---- 整体缩放
    #      骨架没有 scale 通道，所以不能"把世界矩阵乘个 S"了事 —— 局部 TRS 会把
    #      均匀缩放抵消掉（inv(S·Wp)·(S·Wc) = inv(Wp)·Wc），结果 rig.json 里
    #      还是原来的骨长，而 ibm 已经是缩放后的，静止姿势就对不上。
    #      正确做法：把所有**局部平移**按 k 缩放（旋转不变），于是世界矩阵 =
    #      原世界矩阵、平移乘 k。脚底在原点，绕原点缩不会离地。
    if abs(a.scale - 1.0) > 1e-6:
        k = float(a.scale)
        for L in Ln:
            L[:3, 3] *= k
        for M in Mn:
            M[:3, 3] *= k
        print(f"  scale x{k:.3f}")

    # ---- 把网格蒙到中立姿势（用 T-pose 的 IBM）
    jidx = {n: i for i, n in enumerate(jname)}
    Vn, F, C, vw = dense_skin(glb, Mn, jidx, nJ)

    def reparent():
        """Mn 动过之后把局部 TRS 重算一遍（父先子后，顺序已排好）。"""
        for i in range(nJ):
            pj = parent_joint[i]
            Ln[i] = Mn[i] if pj < 0 else np.linalg.inv(Mn[pj]) @ Mn[i]

    # ---- 身材微调（可选）：沿 z 把腿拔长一点
    #      为什么不能靠 --scale：均匀缩放不改变比例，比例问题只能靠**局部**拉伸。
    #      这里只动"腿"那一段：
    #        z < z0 → 按 k 拉长（脚 / 小腿 / 大腿）
    #        z0..z1 → smoothstep 平滑收回 1（过渡带按身高比例给，默认 37%..51%，藏在衣摆下）
    #        z > z1 → 整体上移（躯干的形状一点不变）
    #      骨头走同一个映射，ibm 由 Mn 反算 ⇒ 中立姿势仍然逐点不变（不会被预变形）。
    #      侧效应：鞋/脚踝那一小段也会按 k 变高一点点（12% × 6 cm ≈ 7 mm），可接受。
    if abs(float(a.leg_stretch) - 1.0) > 1e-6:
        k = float(a.leg_stretch)
        zlo = float(Vn[:, 2].min())
        H0 = float(Vn[:, 2].max() - zlo)
        z0, z1 = zlo + a.stretch_band[0] * H0, zlo + a.stretch_band[1] * H0
        zz = np.linspace(zlo, zlo + H0 * 1.6, 8192)
        s = np.clip((zz - z0) / max(z1 - z0, 1e-6), 0.0, 1.0)
        w = 1.0 - s * s * (3.0 - 2.0 * s)              # 1 → 0，C1 连续
        fz = np.concatenate([[0.0], np.cumsum((1.0 + (k - 1.0) * w)[:-1] * np.diff(zz))]) + zlo

        def mapz(z):
            return np.interp(np.asarray(z, float), zz, fz)

        Vn[:, 2] = mapz(Vn[:, 2])
        for M in Mn:
            M[2, 3] = float(mapz(M[2, 3]))
        reparent()
        print(f"  legStretch x{k:.3f}（带 {a.stretch_band[0]:.0%}..{a.stretch_band[1]:.0%} 身高）"
              f"→ 身高 {H0:.4f} → {float(Vn[:, 2].max() - Vn[:, 2].min()):.4f}，"
              f"踝 z {float(Mn[jname.index('Foot.L')][2, 3]):.4f}")

    # ---- 定高（可选）：放在拉伸之后，量完再缩，"写多少就是多少"
    if a.height is not None:
        h1 = float(Vn[:, 2].max() - Vn[:, 2].min())
        s = float(a.height) / max(h1, 1e-6)
        Vn *= s
        for M in Mn:
            M[:3, 3] *= s
        reparent()
        print(f"  height {h1:.4f} → {a.height:.3f} m（×{s:.4f}）")

    # ---- 切高：只切**身体**。挂件（长勺 / 手机）不能被切掉 ——
    #      老板的勺尖在 z≈0.86，比柜台线 1.12 低，早先那一版把整只勺都切没了，
    #      所以画面上老板一直在空手划圈。现在先切身体，再把挂件整只加回来。
    if a.cut_below > 0:
        keep = Vn[:, 2] >= a.cut_below
        print(f"  cutBelow {a.cut_below:.2f} → 身体保留 {keep.mean()*100:.1f}% 顶点")
        remap = -np.ones(len(Vn), np.int64)
        remap[keep] = np.arange(int(keep.sum()))
        Vn = Vn[keep]
        vw = vw[keep]
        if C is not None:
            C = C[keep]
        if F is not None:
            F = remap[F[keep[F].all(1)]]

    # ---- 挂件（手机 / 长勺）：同骨架、100% 绑 Hand.R，跟自己那套权重一起蒙
    for att in (a.attach or []):
        ag = gp.Glb(att)
        V2, F2, C2, vw2 = dense_skin(ag, Mn, jidx, nJ)
        off = len(Vn)
        Vn = np.vstack([Vn, V2])
        vw = np.vstack([vw, vw2])
        if C is not None and C2 is not None:
            C = np.vstack([C, C2])
        else:
            C = None
        if F is not None and F2 is not None:
            F = np.vstack([F, F2 + off])
        print(f"  attach {os.path.basename(att)}: +{len(V2)} 顶点（不参与切高，z=%.2f..%.2f）"
              % (V2[:, 2].min(), V2[:, 2].max()))


    # ---- 采样器要的是行和 = 1 的稠密权重
    s = vw.sum(1)
    vw = vw / np.maximum(s, 1e-9)[:, None]

    tmp = tempfile.mkdtemp(prefix="rig_")
    obj = os.path.join(tmp, "pose.obj")
    npy = os.path.join(tmp, "weights.npy")
    write_obj(obj, Vn, (F.ravel() if F is not None else np.zeros(0, int)), C)
    np.save(npy, vw.astype(np.float32))

    # ---- 光照烘焙复用现成工具
    cmd = [sys.executable, os.path.join(HERE, "bake_local_lit.py"),
           "--obj", obj, "--at", ",".join(str(x) for x in at), "--yaw", str(yaw),
           "--spacing", str(spacing), "--out", a.out,
           "--weights", npy, "--skin-out", a.skin_out or (os.path.splitext(a.out)[0] + ".skin.bin"),
           "--ambient-mode", a.ambient_mode, "--env-diffuse", str(a.env_diffuse),
           "--base-scale", str(a.base_scale), "--refl-gain", str(a.refl_gain),
           "--env-spec", str(a.env_spec), "--occlusion", str(a.occlusion),
           "--shoulder", str(a.shoulder)]
    if getattr(a, "lit", False):
        cmd.append("--lit")
    print("  →", os.path.basename(cmd[1]), " ".join(cmd[2:]))
    if subprocess.call(cmd) != 0:
        raise SystemExit("bake_local_lit 失败")

    # ---- rig.json
    if a.rig_out:
        bones = []
        for i in range(nJ):
            L = Ln[i]
            p = L[:3, 3]
            q = quat_from_mat(L[:3, :3])
            bones.append({
                "name": jname[i],
                "parent": int(parent_joint[i]),
                "rest": {"p": [round(float(x), 6) for x in p],
                         "q": [round(float(x), 6) for x in q]},
                "ibm": [round(float(x), 6) for x in np.linalg.inv(Mn[i]).reshape(-1)],
            })
        rig = {
            "_comment": "由 tools/bake_rig.py 生成。模型空间 x=右 y=后 z=上；"
                        "ibm 行主序 16 浮点；rest 是中立 A-pose 的局部 TRS。",
            "id": a.id, "glb": os.path.basename(a.glb), "spacing": spacing,
            "joints": jname, "bones": bones,
            "forward": [0, -1, 0], "up": [0, 0, 1],
            "footSoleZ": 0.0, "ankleZ": round(float(Mn[jname.index("Foot.L")][2, 3]), 4)
                if "Foot.L" in jname else None,
        }
        json.dump(rig, open(a.rig_out, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
        print(f"  wrote {a.rig_out}: {nJ} 骨")

    if not a.keep_obj:
        try:
            os.remove(obj); os.remove(npy); os.rmdir(tmp)
        except OSError:
            pass
    return 0


if __name__ == "__main__":
    sys.exit(main())
