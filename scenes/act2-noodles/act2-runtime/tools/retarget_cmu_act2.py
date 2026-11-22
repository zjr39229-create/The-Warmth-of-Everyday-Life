"""CMU(xbot 67 骨) → act2 22 骨：**模型空间旋转增量** 重定向。

为什么不是"直接抄局部四元数"（2026-11-21，见 README §步态）：
  每个角色的 rig.json 里 rest.q（roll）都不一样，而且 act2 里 20 骨（npc_walk_01）和
  22 骨（leqian / blackblue，多 Toe.L/R）两套骨数并存。局部四元数只能服务同一具骨架。
  所以我们存的是 **相对各自 rest 的世界旋转增量** d = w_clip · w_rest⁻¹：
     运行时 w_target = d · w_rest_target，再按父子链反解成局部 —— 一套数据服务所有骨架。

坐标：
  xbot 模型空间 = Y-up、forward +Z、左手边 +X（Mixamo 惯例）。
  act2 模型空间 = Z-up、forward −Y、左手边 +X（rig.json 的 forward [0,-1,0]）。
  两套"左"同号，所以只需要绕 X 轴 +90° 的一次**纯旋转**（det=+1）：
      (x, y, z)_src → (x, -z, y)_act2
  四元数按 q' = M·q·M⁻¹ 共轭过去。

输出（可被 src/rig/gaitdb.js 直接读）：
  data/clips/index.json   { format, fps, boneNames[22], clips:[{name, nFrames, q, hips,
                            loop, naturalSpeed, cadence, phase[], contactL[], contactR[], src} ] }
  data/clips/<name>.q.f32     nFrames × 22 × 4  float32（增量四元数 x,y,z,w）
  data/clips/<name>.hips.f32  nFrames × 3 float32（髋位移，**按腿长归一化**，单位=腿长）

用法：python tools/retarget_cmu_act2.py [--src <zzh-lab 路径>] [--out data/clips] [--only slowwalk]
"""
import argparse
import json
import os
import sys

import numpy as np

# ---- act2 的 22 骨（顺序即输出顺序）与它对应的 xbot 骨名 --------------------
# Chest ← Spine2：act2 没有 Spine1，直接丢（Spine1 的旋转量在走路里很小）
MAP = [
    ('Root',       None),
    ('Hips',       'mixamorig:Hips'),
    ('Spine',      'mixamorig:Spine'),
    ('Chest',      'mixamorig:Spine2'),
    ('Neck',       'mixamorig:Neck'),
    ('Head',       'mixamorig:Head'),
    ('Shoulder.L', 'mixamorig:LeftShoulder'),
    ('UpperArm.L', 'mixamorig:LeftArm'),
    ('LowerArm.L', 'mixamorig:LeftForeArm'),
    ('Hand.L',     'mixamorig:LeftHand'),
    ('Shoulder.R', 'mixamorig:RightShoulder'),
    ('UpperArm.R', 'mixamorig:RightArm'),
    ('LowerArm.R', 'mixamorig:RightForeArm'),
    ('Hand.R',     'mixamorig:RightHand'),
    ('UpperLeg.L', 'mixamorig:LeftUpLeg'),
    ('LowerLeg.L', 'mixamorig:LeftLeg'),
    ('Foot.L',     'mixamorig:LeftFoot'),
    ('Toe.L',      'mixamorig:LeftToeBase'),
    ('UpperLeg.R', 'mixamorig:RightUpLeg'),
    ('LowerLeg.R', 'mixamorig:RightLeg'),
    ('Foot.R',     'mixamorig:RightFoot'),
    ('Toe.R',      'mixamorig:RightToeBase'),
]

# xbot 骨名 → 父骨名。只列重定向要用到的那一串祖先（其余骨（手指/眼睛）不参与）。
PARENT = {
    'mixamorig:Hips': None,
    'mixamorig:Spine': 'mixamorig:Hips',
    'mixamorig:Spine1': 'mixamorig:Spine',
    'mixamorig:Spine2': 'mixamorig:Spine1',
    'mixamorig:Neck': 'mixamorig:Spine2',
    'mixamorig:Head': 'mixamorig:Neck',
    'mixamorig:LeftShoulder': 'mixamorig:Spine2',
    'mixamorig:LeftArm': 'mixamorig:LeftShoulder',
    'mixamorig:LeftForeArm': 'mixamorig:LeftArm',
    'mixamorig:LeftHand': 'mixamorig:LeftForeArm',
    'mixamorig:RightShoulder': 'mixamorig:Spine2',
    'mixamorig:RightArm': 'mixamorig:RightShoulder',
    'mixamorig:RightForeArm': 'mixamorig:RightArm',
    'mixamorig:RightHand': 'mixamorig:RightForeArm',
    'mixamorig:LeftUpLeg': 'mixamorig:Hips',
    'mixamorig:LeftLeg': 'mixamorig:LeftUpLeg',
    'mixamorig:LeftFoot': 'mixamorig:LeftLeg',
    'mixamorig:LeftToeBase': 'mixamorig:LeftFoot',
    'mixamorig:RightUpLeg': 'mixamorig:Hips',
    'mixamorig:RightLeg': 'mixamorig:RightUpLeg',
    'mixamorig:RightFoot': 'mixamorig:RightLeg',
    'mixamorig:RightToeBase': 'mixamorig:RightFoot',
}

# 源空间 → act2 空间的共轭四元数：绕 X 轴 +90°
M = np.array([np.sqrt(0.5), 0.0, 0.0, np.sqrt(0.5)], dtype=np.float64)
M_INV = np.array([-M[0], 0.0, 0.0, M[3]], dtype=np.float64)


def qmul(a, b):
    """四元数乘 (x,y,z,w)；a、b 可为 (4,) 或 (N,4)。"""
    ax, ay, az, aw = a[..., 0], a[..., 1], a[..., 2], a[..., 3]
    bx, by, bz, bw = b[..., 0], b[..., 1], b[..., 2], b[..., 3]
    return np.stack([
        aw * bx + ax * bw + ay * bz - az * by,
        aw * by - ax * bz + ay * bw + az * bx,
        aw * bz + ax * by - ay * bx + az * bw,
        aw * bw - ax * bx - ay * by - az * bz,
    ], axis=-1)


def qconj(q):
    return np.stack([-q[..., 0], -q[..., 1], -q[..., 2], q[..., 3]], axis=-1)


def qrot(q, v):
    """用四元数旋转向量（v: (3,) 或 (N,3)）。"""
    qv = q[..., :3]
    qw = q[..., 3:4]
    t = 2.0 * np.cross(qv, v)
    return v + qw * t + np.cross(qv, t)


def qangle(q):
    """四元数夹角（度）。"""
    w = np.clip(np.abs(q[..., 3]), -1.0, 1.0)
    return 2.0 * np.degrees(np.arccos(w))


def yaw_z(q):
    """四元数绕 **act2 的 +z（世界上方向）** 的扭转角（弧度）。

    swing-twist 分解：把 q 拆成"绕 z 的扭转"×"剩下的 swing"。扭转那一段就是
    归一化后的 (0, 0, qz, qw)，角度 = 2·atan2(z, w)。
    为什么不用"骨骼 x 轴的方位角"：x 轴带着 roll/pitch，投到水平面会被别轴污染 ——
    实测同一个姿势能差 6°（见 README §脚锁与指标探针里那段口径说明）。
    """
    z = q[..., 2]
    w = q[..., 3]
    n = np.maximum(np.hypot(z, w), 1e-9)
    ang = 2.0 * np.arctan2(z / n, w / n)
    return np.where(ang > np.pi, ang - 2.0 * np.pi, ang)


def rot_z(ang):
    """绕 act2 +z 的四元数（ang 弧度，可为数组）。"""
    h = 0.5 * ang
    z = np.zeros(ang.shape) if isinstance(ang, np.ndarray) else 0.0
    return np.stack([z, z, np.sin(h), np.cos(h)], axis=-1)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--src', default=r'D:\Users\Lenovo\GitHub\zzh-lab')
    ap.add_argument('--out', default=os.path.join(os.path.dirname(__file__), '..', 'data', 'clips'))
    ap.add_argument('--band', type=float, default=0.035, help='触地判定带（米）')
    ap.add_argument('--only', default='')
    # ---- 髋 yaw 分配（2026-11-21，为了让"横向滑步 / 像赶路"一起下去）----
    # 运行时的语义：每根骨的**世界朝向**是独立给定的（w_target = d · w_rest），
    # 所以改一根骨的 d 只影响它自己的世界朝向 + 它子孙的**位置**（位置来自父链 FK）。
    #   · 压 Hips 的 yaw → 髋关节不再被骨盆甩来甩去 → 支撑脚的横向滑移变小；
    #   · 把去掉的那一份加到 Spine 上（预乘同角度的逆） → 肩线/胸廓位置原地不动，
    #     也就是"支点从胯上移到腰"，上半身的观感不变；
    #   · chestYaw 是第二道：直接把胸廓的 yaw 也按比例收一点，用来把"髋肩扭转"压进人区间。
    ap.add_argument('--hip-yaw', type=float, default=0.5, help='Hips 的 yaw 保留比例（1 = 原样）')
    ap.add_argument('--spine-keep', type=float, default=1.0, help='去掉的髋 yaw 有多少补到 Spine（1 = 上半身不动）')
    ap.add_argument('--chest-yaw', type=float, default=1.0, help='Chest 的 yaw 保留比例')
    args = ap.parse_args()

    man = json.load(open(os.path.join(args.src, 'assets', 'dist', 'MANIFEST.json'), encoding='utf-8'))
    xbot = next(c for c in man['characters'] if c['id'] == 'xbot')
    rest = xbot['restPose']
    idx = json.load(open(os.path.join(args.src, 'assets', 'dist2', 'clips-cmu', 'index.json'), encoding='utf-8'))
    names = idx['boneNames']
    fps = idx.get('fps', 30)
    cdir = os.path.join(args.src, 'assets', 'dist2', 'clips-cmu')

    # ---- 源 rest 的世界朝向 / 位置（只算用得到的骨，按父链顺序）----
    need = set()
    for _, s in MAP:
        while s and s not in need:
            need.add(s)
            s = PARENT[s]
    order, seen = [], set()

    def walk(n):
        if n is None or n in seen:
            return
        walk(PARENT[n])
        seen.add(n)
        order.append(n)

    for n in need:
        walk(n)

    rp = {n: np.array(rest[n]['p'], dtype=np.float64) for n in order}
    rq = {n: np.array(rest[n]['q'], dtype=np.float64) for n in order}
    wq0, wp0 = {}, {}
    for n in order:
        p = PARENT[n]
        if p is None:
            wq0[n], wp0[n] = rq[n], rp[n]
        else:
            wq0[n] = qmul(wq0[p], rq[n])
            wp0[n] = wp0[p] + qrot(wq0[p], rp[n])

    hips_z = wp0['mixamorig:Hips'][1]
    ankle_z = min(wp0['mixamorig:LeftFoot'][1], wp0['mixamorig:LeftToeBase'][1])
    leg_len = hips_z - ankle_z
    print('xbot  rest: hips_z=%.4f  ankle/toe_z=%.4f  leg=%.4f m' % (hips_z, ankle_z, leg_len))
    print('left-up-leg world x = %+.4f  (>0 = 左手边在 +X，和 act2 一致)' % wp0['mixamorig:LeftUpLeg'][0])

    os.makedirs(args.out, exist_ok=True)
    out_clips = []
    for c in idx['clips']:
        nm = c['name']
        if args.only and args.only not in nm:
            continue
        q = np.fromfile(os.path.join(cdir, c['q']), dtype='<f4').reshape(-1, len(names), 4).astype(np.float64)
        h = np.fromfile(os.path.join(cdir, c['hips']), dtype='<f4').reshape(-1, 3).astype(np.float64)
        nF = min(q.shape[0], h.shape[0])

        # 每帧：源世界朝向 + 世界位置（位置只用来判触地/量速度）
        wq = np.zeros((nF, len(order), 4))
        wp = np.zeros((nF, len(order), 3))
        name_i = {n: i for i, n in enumerate(order)}
        src_i = {n: i for i, n in enumerate(names)}
        for f in range(nF):
            for n in order:
                p = PARENT[n]
                if p is None:
                    # Hips 的局部平移用 clip 里的 hips.f32（xbot 的 Hips 是根骨）
                    lp = h[f].copy()
                    wq[f, name_i[n]], wp[f, name_i[n]] = q[f, src_i[n]], lp
                else:
                    li = src_i[n]
                    lq = q[f, li]
                    pi = name_i[p]
                    wq[f, name_i[n]] = qmul(wq[f, pi], lq)
                    wp[f, name_i[n]] = wp[f, pi] + qrot(wq[f, pi], rp[n])

        # 增量 → act2 空间
        deltas = {}
        for k, (dst, src) in enumerate(MAP):
            if src is None:
                deltas[dst] = np.tile(np.array([0, 0, 0, 1.0]), (nF, 1))
                continue
            i = name_i[src]
            d = qmul(wq[:, i], qconj(np.tile(wq0[src], (nF, 1))))
            deltas[dst] = qmul(qmul(np.tile(M, (nF, 1)), d), np.tile(M_INV, (nF, 1)))

        qout = np.zeros((nF, len(MAP), 4), dtype=np.float32)
        for k, (dst, _) in enumerate(MAP):
            qout[:, k] = deltas[dst]

        # ---- 髋 yaw 重分配（见 --hip-yaw 的注释）----
        # 顺序很关键：先看原样 d_hips 的 yaw，再决定要拿掉多少；拿掉的量按比例补到 Spine。
        # 全部是**世界系预乘**（Rz · d），所以和现有 swing（俯仰/侧倾）互不干扰。
        kH = [d for d, _ in MAP].index('Hips')
        kS = [d for d, _ in MAP].index('Spine')
        kC = [d for d, _ in MAP].index('Chest')
        dH = qout[:, kH].astype(np.float64)
        yawH = yaw_z(dH)
        cut = (1.0 - args.hip_yaw) * yawH                 # 拿掉的 yaw（弧度）
        qout[:, kH] = (qmul(rot_z(-cut), dH)).astype(np.float32)
        if args.spine_keep:
            dS = qout[:, kS].astype(np.float64)
            qout[:, kS] = (qmul(rot_z(cut * args.spine_keep), dS)).astype(np.float32)
        if args.chest_yaw != 1.0:
            dC = qout[:, kC].astype(np.float64)
            yawC = yaw_z(dC)
            qout[:, kC] = (qmul(rot_z((args.chest_yaw - 1.0) * yawC), dC)).astype(np.float32)

        # 手臂用**方向**而不是四元数增量：xbot 的绑定姿势是 T-pose（上臂水平），
        # 我们各具 rig 的 rest 是低 A-pose（上臂离竖直只差 14°）。实测 delta 中位 80.5°，
        # 直接套到 A-pose 上会把手臂转过 90°+，看着像"抱着胳膊走路"（2026-11-21 首测）。
        # 方向和 rest 无关，所以手臂这一段改用最短弧把"片段里的上臂方向"搬到目标骨上。
        ARMS = [('mixamorig:LeftArm', 'mixamorig:LeftForeArm'),
                ('mixamorig:LeftForeArm', 'mixamorig:LeftHand'),
                ('mixamorig:RightArm', 'mixamorig:RightForeArm'),
                ('mixamorig:RightForeArm', 'mixamorig:RightHand')]
        dout = np.zeros((nF, len(ARMS), 3), dtype=np.float32)
        for k, (a, b) in enumerate(ARMS):
            v = wp[:nF, name_i[b]] - wp[:nF, name_i[a]]
            v /= np.maximum(1e-6, np.linalg.norm(v, axis=1, keepdims=True))
            dout[:, k, 0], dout[:, k, 1], dout[:, k, 2] = v[:, 0], -v[:, 2], v[:, 1]

        # 髋位移：转到 act2 轴 → 减 rest → 按腿长归一化
        hips_act = np.stack([h[:nF, 0], -h[:nF, 2], h[:nF, 1]], axis=-1)
        rest_act = np.array([wp0['mixamorig:Hips'][0], -wp0['mixamorig:Hips'][2], wp0['mixamorig:Hips'][1]])
        hips_d = (hips_act - rest_act) / leg_len

        # ---- 触地 / 自然速度 / 步频（用源空间，Y-up）----
        zL = np.minimum(wp[:nF, name_i['mixamorig:LeftFoot'], 1], wp[:nF, name_i['mixamorig:LeftToeBase'], 1])
        zR = np.minimum(wp[:nF, name_i['mixamorig:RightFoot'], 1], wp[:nF, name_i['mixamorig:RightToeBase'], 1])
        cL = (zL - zL.min()) < args.band
        cR = (zR - zR.min()) < args.band

        def clean(a):
            a = a.copy()
            i = 0
            while i < len(a):                      # 删 <3 帧的孤立岛
                if not a[i]:
                    i += 1
                    continue
                j = i
                while j < len(a) and a[j]:
                    j += 1
                if j - i < 3:
                    a[i:j] = False
                i = j
            for i in range(1, len(a) - 1):          # 补 1–2 帧的缝
                if not a[i] and a[i - 1] and a[i + 1]:
                    a[i] = True
            return a

        cL, cR = clean(cL), clean(cR)
        dur = max(1.0 / fps, (nF - 1) / fps)
        relL = (wp[:nF, name_i['mixamorig:LeftFoot'], 2] - wp[:nF, name_i['mixamorig:Hips'], 2])
        relR = (wp[:nF, name_i['mixamorig:RightFoot'], 2] - wp[:nF, name_i['mixamorig:Hips'], 2])
        travel = 0.0
        for i in range(1, nF):
            if cL[i] and cL[i - 1]:
                travel += max(0.0, relL[i - 1] - relL[i])
            if cR[i] and cR[i - 1]:
                travel += max(0.0, relR[i - 1] - relR[i])
        steps = 0
        nb = nF - 1
        for i in range(nb):
            pv = (i - 1 + nb) % nb
            if cL[i] and not cL[pv]:
                steps += 1
            if cR[i] and not cR[pv]:
                steps += 1
        nat = travel / dur
        cad = steps / dur * 60.0

        # 相位（0 = 左脚触地；0–0.6 支撑，0.6–1 摆动），只在 clip 内标一次
        phase = np.zeros(nF)
        on = [i for i in range(nb) if cL[i] and not cL[(i - 1 + nb) % nb]]
        if len(on) >= 1:
            start = on[0]
            period = (on[1] - start) % nb if len(on) >= 2 else nb
            period = max(4, period)
            dutyF = max(1, int(round(period * 0.6)))
            for k in range(nb):
                i = (start + k) % nb
                phase[i] = (k / dutyF) * 0.6 if k < dutyF else 0.6 + ((k - dutyF) / max(1, period - dutyF)) * 0.4
            phase[-1] = phase[0]

        # 循环缝：首末帧在主要骨上的角度差（>20° 说明这条片段不是干净的一周期）
        major = ['UpperArm.L', 'UpperArm.R', 'UpperLeg.L', 'UpperLeg.R', 'Spine']
        seam = max(float(qangle(qmul(qconj(deltas[b][-1]), deltas[b][0]))) for b in major)
        qout.astype('<f4').tofile(os.path.join(args.out, nm + '.q.f32'))
        hips_d.astype('<f4').tofile(os.path.join(args.out, nm + '.hips.f32'))
        dout.astype('<f4').tofile(os.path.join(args.out, nm + '.dir.f32'))
        out_clips.append(dict(
            name=nm, src=c.get('source', ''), nFrames=int(nF), fps=fps, loop=bool(c.get('loop', True)),
            q=nm + '.q.f32', hips=nm + '.hips.f32', dir=nm + '.dir.f32',
            dirBones=['UpperArm.L', 'LowerArm.L', 'UpperArm.R', 'LowerArm.R'],
            naturalSpeed=round(nat, 3), cadence=round(cad, 1), seamDeg=round(seam, 1),
            phase=[round(float(v), 3) for v in phase],
            contactL=[int(v) for v in cL], contactR=[int(v) for v in cR],
        ))
        print('%-22s nF=%3d  nat=%.2f m/s  cad=%5.1f  缝=%5.1f°  触地 L%.0f%%/R%.0f%%'
              % (nm, nF, nat, cad, seam, 100 * cL.mean(), 100 * cR.mean()))

    out = dict(format='act2-clips/1', fps=fps, boneNames=[d for d, _ in MAP],
               legLenSrc=round(leg_len, 4), clips=out_clips)
    with open(os.path.join(args.out, 'index.json'), 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    print('\n写出 %d 条 → %s' % (len(out_clips), os.path.abspath(args.out)))


if __name__ == '__main__':
    sys.exit(main())
