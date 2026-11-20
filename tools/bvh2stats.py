#!/usr/bin/env python3
# bvh2stats.py — BVH → 真人步态参考统计（assets/dist/ref/gait_ref.json）
#
# 只做统计，不做重定向。数据：CMU Graphics Lab Motion Capture Database，subject 02。
# BVH 由 tools/fetch_assets.mjs 从 HF 上的 cgspeed 转换版按 HTTP Range 抽取（见 docs/41-资产管线.md）。
#
# 用法：
#   python tools/bvh2stats.py
#   python tools/bvh2stats.py --walk 02_01 --walk-extra 02_02 --run 02_03 --out assets/dist/ref/gait_ref.json
#
# ── 两个必须知道的坑（都已在本脚本处理，读数见 docs/41）──────────────────────────
# 1) **时基**：cgspeed/HF 版 BVH 头写 `Frame Time: 0.04`（25 fps），但原始 CMU 数据是 120 Hz：
#    同 trial 的 02_01.amc 有 343 帧、BVH 有 344 帧（1:1），而 25 fps 会得到 0.24 m/s 的荒谬步行速度。
#    按 120 fps 解算，髋部水平速度中位数 1.12 m/s、步频 ~110 步/分、步幅/身高 ~0.75 —— 全在人区间。
#    所以本脚本**默认强制 120 fps**（`--fps`），并在输出里记录 header 声明的值以留证。
# 2) **触地判定**：这套骨架没有脚跟/脚掌标记点，脚趾关节常驻离地 3–5 cm（重定向后腿略弯曲、根高度未补偿），
#    用"高度阈值"判触地会完全失效（实测 0 次触地）。改用**髋相对速度判据**：
#    支撑期脚在世界上几乎不动、相对髋以 ≈ -rootSpeed 向后滑；摆动期相对髋向前。
#    平滑后的相对速度 < -0.15·rootSpeed 即判支撑。再用该脚支撑期 5 分位高度当"接触面"。
#
# 关节角是几何角（世界位置矢量夹角），不依赖 BVH 通道欧拉约定：
#   膝 0°=伸直；髋报告 180°-躯干/大腿夹角（0°=直立）；踝报告 小腿/足 夹角（站立约 90°）。

import argparse
import hashlib
import json
import math
import os
import sys
from datetime import datetime, timezone

import numpy as np

DEFAULT_FPS = 120.0


# ═══════════════════════════════════════════════════════════ BVH 解析

class Joint:
    __slots__ = ('name', 'parent', 'offset', 'channels', 'children', 'index', 'ch_offset')

    def __init__(self, name, parent):
        self.name = name
        self.parent = parent
        self.offset = np.zeros(3)
        self.channels = []
        self.children = []
        self.index = -1
        self.ch_offset = -1


def parse_bvh(path):
    with open(path, 'r', errors='replace') as f:
        lines = f.read().splitlines()

    joints, stack = [], []
    i, n = 0, len(lines)
    end_sites = 0
    while i < n:
        line = lines[i].strip()
        if not line:
            i += 1
            continue
        if line == 'MOTION':
            break
        tok = line.split()
        if tok[0] in ('ROOT', 'JOINT'):
            j = Joint(tok[1], stack[-1] if stack else None)
            if stack:
                stack[-1].children.append(j)
            joints.append(j)
            stack.append(j)
            i += 1
            continue
        if tok[0] == 'End':
            j = Joint((stack[-1].name + '_end') if stack else 'end', stack[-1] if stack else None)
            end_sites += 1
            if stack:
                stack[-1].children.append(j)
            joints.append(j)
            stack.append(j)
            i += 1
            while i < n and lines[i].strip() != '{':
                i += 1
            i += 1
            while i < n and lines[i].strip() != '}':
                tt = lines[i].strip().split()
                if tt and tt[0] == 'OFFSET':
                    j.offset = np.array([float(tt[1]), float(tt[2]), float(tt[3])])
                i += 1
            i += 1
            stack.pop()
            continue
        if line == '{':
            i += 1
            continue
        if line == '}':
            if stack:
                stack.pop()
            i += 1
            continue
        if tok[0] == 'OFFSET':
            if stack:
                stack[-1].offset = np.array([float(tok[1]), float(tok[2]), float(tok[3])])
            i += 1
            continue
        if tok[0] == 'CHANNELS':
            if stack:
                cnt = int(tok[1])
                stack[-1].channels = tok[2:2 + cnt]
            i += 1
            continue
        i += 1

    while i < n and not lines[i].strip().startswith('Frames:'):
        i += 1
    if i >= n:
        raise ValueError(f'{path}: no Frames: line')
    n_frames = int(lines[i].strip().split(':')[1])
    i += 1
    while i < n and not lines[i].strip().startswith('Frame Time:'):
        i += 1
    if i >= n:
        raise ValueError(f'{path}: no Frame Time: line')
    frame_time_header = float(lines[i].strip().split(':')[1])
    i += 1
    rows = []
    while i < n and len(rows) < n_frames:
        s = lines[i].strip()
        i += 1
        if s:
            rows.append([float(x) for x in s.split()])
    motion = np.array(rows, dtype=np.float64)
    if motion.shape[0] != n_frames:
        raise ValueError(f'{path}: expected {n_frames} frames, got {motion.shape[0]}')

    col = 0
    for pos, j in enumerate(joints):
        j.index = pos
        j.ch_offset = col
        col += len(j.channels)
    if col != motion.shape[1]:
        raise ValueError(f'{path}: channel count mismatch {col} vs {motion.shape[1]}')

    return joints, motion, frame_time_header, end_sites


def rot_matrix(axis, deg):
    a = math.radians(deg)
    c, s = math.cos(a), math.sin(a)
    if axis == 'X':
        return np.array([[1, 0, 0], [0, c, -s], [0, s, c]])
    if axis == 'Y':
        return np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])
    return np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])


def fk(joints, motion, frame_time):
    """世界矩阵 (n_frames, n_joints, 4, 4)。通道按出现顺序右乘（BVH 通用约定）。"""
    n_frames = motion.shape[0]
    n_j = len(joints)
    world = np.zeros((n_frames, n_j, 4, 4))
    world[:, :, :, :] = np.eye(4)
    for j in joints:
        local = np.zeros((n_frames, 4, 4))
        local[:, :, :] = np.eye(4)
        local[:, 0, 3] = j.offset[0]
        local[:, 1, 3] = j.offset[1]
        local[:, 2, 3] = j.offset[2]
        R = np.zeros((n_frames, 3, 3))
        R[:, :, :] = np.eye(3)
        for k, ch in enumerate(j.channels):
            v = motion[:, j.ch_offset + k]
            axis = ch[0].upper()
            if ch.endswith('position'):
                if axis in 'XYZ':
                    local[:, {'X': 0, 'Y': 1, 'Z': 2}[axis], 3] = v
                continue
            if axis not in ('X', 'Y', 'Z'):
                continue
            for f in range(n_frames):
                R[f] = R[f] @ rot_matrix(axis, v[f])
        local[:, :3, :3] = R
        if j.parent is None:
            world[:, j.index] = local
        else:
            world[:, j.index] = np.einsum('fij,fjk->fik', world[:, j.parent.index], local)
    return world, np.arange(n_frames) * frame_time


# ═══════════════════════════════════════════════════════════ 关节名解析

CANDIDATES = {
    'hip': ['hip', 'Hips', 'root', 'Root'],
    'abdomen': ['abdomen', 'Spine', 'spine'],
    'chest': ['chest', 'Spine1', 'spine1'],
    'neck': ['neck', 'Neck'],
    'head': ['head', 'Head'],
    'lhip': ['lhip', 'LeftUpLeg'],
    'lknee': ['lknee', 'LeftLeg'],
    'lfoot': ['lfoot', 'LeftFoot'],
    'rhip': ['rhip', 'RightUpLeg'],
    'rknee': ['rknee', 'RightLeg'],
    'rfoot': ['rfoot', 'RightFoot'],
    'ltoe': ['toe2-2.l', 'LeftToeBase', 'toe1-1.l'],
    'rtoe': ['toe2-2.r', 'RightToeBase', 'toe1-1.r'],
    'lshoulder': ['lshoulder', 'LeftArm'],
    'rshoulder': ['rshoulder', 'RightArm'],
    'lelbow': ['lelbow', 'LeftForeArm'],
    'relbow': ['relbow', 'RightForeArm'],
    'lhand': ['lhand', 'LeftHand'],
    'rhand': ['rhand', 'RightHand'],
}
FOOT_GROUP = {'l': ('lfoot', ('.l',)), 'r': ('rfoot', ('.r',))}


def resolve(joints):
    by_name = {j.name: j.index for j in joints}
    idx = {}
    for key, names in CANDIDATES.items():
        for nm in names:
            if nm in by_name:
                idx[key] = by_name[nm]
                break
    return idx


# ═══════════════════════════════════════════════════════════ 工具

def smooth(x, w=9):
    if w <= 1:
        return x
    return np.convolve(np.pad(x, (w // 2, w // 2), mode='edge'), np.ones(w) / w, mode='valid')


def angle_deg(v1, v2):
    n1 = np.linalg.norm(v1, axis=-1)
    n2 = np.linalg.norm(v2, axis=-1)
    ok = (n1 > 1e-9) & (n2 > 1e-9)
    cos = np.zeros(v1.shape[:-1])
    cos[ok] = np.einsum('ij,ij->i', v1[ok], v2[ok]) / (n1[ok] * n2[ok])
    out = np.degrees(np.arccos(np.clip(cos, -1.0, 1.0)))
    out[~ok] = np.nan
    return out


def ptp(a):
    a = a[np.isfinite(a)]
    return float(a.max() - a.min()) if a.size else float('nan')


def md5file(path):
    h = hashlib.md5()
    with open(path, 'rb') as f:
        for chunk in iter(lambda: f.read(1 << 20), b''):
            h.update(chunk)
    return h.hexdigest()


def runs(mask):
    """连续 True 段 → (onsets, offsets) 帧索引列表"""
    on, off = [], []
    for i in range(1, len(mask)):
        if mask[i] and not mask[i - 1]:
            on.append(i)
        if not mask[i] and mask[i - 1]:
            off.append(i)
    return on, off


# ═══════════════════════════════════════════════════════════ 单 trial

def trial_stats(path, fps, trim=0.30):
    joints, motion, ft_header, end_sites = parse_bvh(path)
    world, t = fk(joints, motion, 1.0 / fps)
    idx = resolve(joints)
    need = ('hip', 'lhip', 'lknee', 'lfoot', 'rhip', 'rknee', 'rfoot', 'ltoe', 'rtoe', 'head')
    missing = [k for k in need if k not in idx]
    if missing:
        raise ValueError(f'{path}: missing joints {missing}')

    P = {k: world[:, i, :3, 3].copy() for k, i in idx.items()}
    # 单位：髋高 > 10 视为 cm
    unit_scale = 0.01 if float(np.median(P['hip'][:, 1])) > 10 else 1.0
    for k in P:
        P[k] *= unit_scale

    names = [j.name for j in joints]
    # 每只脚的"最低点代理"：该脚全部趾关节 + 踝关节的 y 最小值
    sole = {}
    for side, (ankle, sufs) in FOOT_GROUP.items():
        ns = [n for n in names if (n.startswith('toe') and any(n.endswith(s) for s in sufs)) or n == ankle]
        ii = [next(j.index for j in joints if j.name == n) for n in ns]
        sole[side] = world[:, ii, 1, 3].min(axis=1) * unit_scale
        if len(ns) < 4:
            raise ValueError(f'{path}: foot group {side} only {len(ns)} joints')

    # 前进方向（髋部水平位移主方向）与根速度
    d = np.diff(P['hip'][:, [0, 2]], axis=0)
    fwd = np.array([d[:, 0].sum(), d[:, 1].sum()])
    fwd /= max(np.linalg.norm(fwd), 1e-9)
    v_root_xy = np.gradient(P['hip'][:, [0, 2]], axis=0) * fps
    root_speed = float(np.median(np.linalg.norm(v_root_xy[8:], axis=1)))

    # 触地：髋相对速度（支撑期脚相对髋向后滑）
    stance, rel = {}, {}
    for side in ('l', 'r'):
        vf = np.gradient(P[side + 'foot'][:, [0, 2]], axis=0) * fps
        rel[side] = smooth((vf - v_root_xy) @ fwd, 9)
        stance[side] = rel[side] < -0.15 * root_speed
    on = {s: runs(stance[s])[0] for s in ('l', 'r')}
    off = {s: runs(stance[s])[1] for s in ('l', 'r')}

    onsets = sorted(on['l'] + on['r'])
    onsets = [i for i in onsets if t[i] >= trim]
    if len(onsets) < 3:
        raise ValueError(f'{path}: only {len(onsets)} contacts after trim {trim}s (too few gait cycles)')
    w0, w1 = onsets[0], onsets[-1]
    win = np.zeros(len(t), bool)
    win[w0:w1 + 1] = True
    dur = float(t[w1] - t[w0])

    # 逐完整周期（同侧相邻触地）
    cycles = []
    for side in ('l', 'r'):
        other = 'r' if side == 'l' else 'l'
        oo = [i for i in on[side] if win[i]]
        for a, b in zip(oo[:-1], oo[1:]):
            if b - a < 5:
                continue
            cycles.append({
                'side': side,
                'cycle': (b - a) / fps,
                'stance': float(stance[side][a:b].mean()),
                'double': float((stance[side] & stance[other])[a:b].mean()),
                'swing': float((~stance[side])[a:b].mean()),
                'bob': float(P['hip'][a:b, 1].max() - P['hip'][a:b, 1].min()),
                'sway': float(P['hip'][a:b, 0].max() - P['hip'][a:b, 0].min()),
                'stride': float(np.linalg.norm(P['hip'][b, [0, 2]] - P['hip'][a, [0, 2]])),
            })
    if not cycles:
        raise ValueError(f'{path}: no complete gait cycles')

    def mean_of(key):
        return float(np.mean([c[key] for c in cycles]))

    cadence = (len(onsets) - 1) / dur * 60.0
    stride_len = mean_of('stride')
    stance_ratio = mean_of('stance')
    double_support = mean_of('double')
    flight_ratio = max(0.0, min(1.0, 1.0 - stance_ratio - double_support))

    # 身高估计：统计窗内头顶最高处 + 12 cm（腿伸展的瞬间最接近站立身高）；同一受试者各 trial 一致
    stature = float(np.max(P['head'][win, 1])) + 0.12
    hip_height = float(np.median(P['hip'][win, 1]))

    # 摆动期最小离地：每段摆动 = (上一个离地时刻 → 本次触地)，取中段 25%–75%，
    # 相对该脚支撑期 5 分位接触面
    clearance = {}
    for side in ('l', 'r'):
        contact_level = float(np.percentile(sole[side][stance[side] & win], 5))
        toe_level = float(np.percentile(P[side + 'toe'][win, 1], 5))
        vals_sole, vals_toe = [], []
        oo = [i for i in on[side] if win[i]]
        oo_off = [i for i in off[side] if win[i]]
        for o2 in oo:
            prev = [o1 for o1 in oo_off if o1 < o2]
            if not prev:
                continue
            o1 = prev[-1]
            if o2 - o1 < 5:
                continue
            nn = o2 - o1
            mid = slice(o1 + int(nn * 0.25), o1 + max(int(nn * 0.75), int(nn * 0.25) + 2))
            vals_sole.append(float(np.min(sole[side][mid])) - contact_level)
            vals_toe.append(float(np.min(P[side + 'toe'][mid, 1])) - toe_level)
        if not vals_sole:
            # 短 trial（跑步只有 1 个完整周期）退路：用窗内所有非支撑帧的最低点
            sw = win & ~stance[side]
            if sw.sum() >= 3:
                vals_sole.append(float(np.min(sole[side][sw])) - contact_level)
                vals_toe.append(float(np.min(P[side + 'toe'][sw, 1])) - toe_level)
        clearance[side] = {
            'contactLevel': contact_level, 'toeLevel': toe_level,
            'soleMin': float(np.min(vals_sole)) if vals_sole else float('nan'),
            'soleMedian': float(np.median(vals_sole)) if vals_sole else float('nan'),
            'toeMin': float(np.min(vals_toe)) if vals_toe else float('nan'),
            'toeMedian': float(np.median(vals_toe)) if vals_toe else float('nan'),
        }
    clr_sole = [clearance[s]['soleMin'] for s in ('l', 'r')]
    clr_toe = [clearance[s]['toeMin'] for s in ('l', 'r')]

    # 关节角
    def hip_flex(side):
        return 180.0 - angle_deg(P['abdomen'] - P[side + 'hip'], P[side + 'knee'] - P[side + 'hip'])

    def knee_flex(side):
        return angle_deg(P[side + 'hip'] - P[side + 'knee'], P[side + 'foot'] - P[side + 'knee'])

    def ankle_ang(side):
        return angle_deg(P[side + 'knee'] - P[side + 'foot'], P[side + 'toe'] - P[side + 'foot'])

    ang = {}
    for side in ('l', 'r'):
        ang[f'{side}hip'] = ptp(hip_flex(side)[win])
        ang[f'{side}knee'] = ptp(knee_flex(side)[win])
        ang[f'{side}ankle'] = ptp(ankle_ang(side)[win])

    # 髋-肩反向扭转（水平面）
    hip_axis = P['lhip'] - P['rhip']
    sh_axis = P['lshoulder'] - P['rshoulder']
    hip_yaw = np.arctan2(hip_axis[:, 0], hip_axis[:, 2])
    sh_yaw = np.arctan2(sh_axis[:, 0], sh_axis[:, 2])
    dyaw = np.degrees(np.arctan2(np.sin(hip_yaw - sh_yaw), np.cos(hip_yaw - sh_yaw)))
    hip_shoulder_yaw = ptp(dyaw[win])
    if 'lelbow' in idx:
        arm_swing = ptp(angle_deg(P['abdomen'] - P['hip'], P['lelbow'] - P['lshoulder'])[win])
    else:
        arm_swing = float('nan')

    return {
        'file': os.path.basename(path),
        'trial': os.path.splitext(os.path.basename(path))[0],
        'frames': int(len(t)),
        'fps_used': fps,
        'frame_time_header': ft_header,
        'fps_header': round(1.0 / ft_header, 4) if ft_header else None,
        'duration': round(float(t[-1] + 1.0 / fps), 4),
        'analysisWindow': [round(float(t[w0]), 3), round(float(t[w1]), 3)],
        'cycles': len(cycles),
        'contacts': len(onsets),
        'unitsDetected': 'cm' if unit_scale != 1.0 else 'm',
        'rootSpeed': round(root_speed, 4),
        'forwardAxis': [round(float(fwd[0]), 4), round(float(fwd[1]), 4)],
        'statureEstimate': round(stature, 4),
        'hipHeight': round(hip_height, 4),
        'endSites': end_sites,
        'metrics': {
            'cadence': cadence,
            'stanceRatio': stance_ratio,
            'doubleSupport': double_support,
            'flightRatio': flight_ratio,
            'strideLen': stride_len,
            'stepLen': stride_len / 2.0,
            'strideOverHeight': stride_len / stature,
            'stepTime': dur / (len(onsets) - 1) * 2.0 if len(onsets) > 1 else float('nan'),
            'toeClearanceMin': float(np.min(clr_toe)) if clr_toe else float('nan'),
            'toeClearanceMedian': float(np.median(clr_toe)) if clr_toe else float('nan'),
            'soleClearanceMin': float(np.min(clr_sole)) if clr_sole else float('nan'),
            'soleClearanceMedian': float(np.median(clr_sole)) if clr_sole else float('nan'),
            'pelvisBob': mean_of('bob'),
            'pelvisSway': mean_of('sway'),
            'hipFlexRange': 0.5 * (ang['lhip'] + ang['rhip']),
            'kneeFlexRange': 0.5 * (ang['lknee'] + ang['rknee']),
            'ankleRange': 0.5 * (ang['lankle'] + ang['rankle']),
            'lHipFlexRange': ang['lhip'], 'rHipFlexRange': ang['rhip'],
            'lKneeFlexRange': ang['lknee'], 'rKneeFlexRange': ang['rknee'],
            'lAnkleRange': ang['lankle'], 'rAnkleRange': ang['rankle'],
            'hipShoulderYaw': hip_shoulder_yaw,
            'armSwingRange': arm_swing,
            'pelvisBobWholeSegment': ptp(P['hip'][win, 1]),
            'cycleDuration': mean_of('cycle'),
        },
        'perFoot': {s: {k: (round(v, 6) if isinstance(v, float) else v) for k, v in clearance[s].items()} for s in ('l', 'r')},
        'md5': md5file(path),
    }


# ═══════════════════════════════════════════════════════════ 组装

UNITS = {
    'cadence': 'steps/min', 'stanceRatio': 'ratio', 'doubleSupport': 'ratio', 'flightRatio': 'ratio',
    'strideLen': 'm', 'stepLen': 'm', 'strideOverHeight': 'ratio', 'stepTime': 's',
    'toeClearanceMin': 'm', 'toeClearanceMedian': 'm', 'soleClearanceMin': 'm', 'soleClearanceMedian': 'm',
    'pelvisBob': 'm', 'pelvisSway': 'm',
    'hipFlexRange': 'deg', 'kneeFlexRange': 'deg', 'ankleRange': 'deg',
    'lHipFlexRange': 'deg', 'rHipFlexRange': 'deg', 'lKneeFlexRange': 'deg', 'rKneeFlexRange': 'deg',
    'lAnkleRange': 'deg', 'rAnkleRange': 'deg', 'hipShoulderYaw': 'deg', 'armSwingRange': 'deg',
    'pelvisBobWholeSegment': 'm', 'cycleDuration': 's',
}
METHOD = {
    'cadence': '步/分=(触地事件数-1)/分析窗时长×60；触地=髋相对速度<-0.15×根速度',
    'stanceRatio': '逐完整步态周期（同侧相邻触地）平均的支撑帧占比',
    'doubleSupport': '逐周期平均：双足同时支撑帧占比',
    'flightRatio': '1-stanceRatio-doubleSupport（跑步才有腾空）',
    'strideLen': '同侧相邻触地之间髋部水平位移（一个完整步态周期）',
    'stepLen': 'strideLen/2',
    'strideOverHeight': 'strideLen/身高估计',
    'stepTime': '单步时间',
    'toeClearanceMin': '摆动中段(25%-75%)趾关节最低点-该脚支撑期趾关节5分位；两脚取小',
    'toeClearanceMedian': '同上，两脚取中位',
    'soleClearanceMin': '摆动中段脚最低点(踝+所有趾关节y最小)-该脚支撑期5分位；两脚取小',
    'soleClearanceMedian': '同上，两脚取中位',
    'pelvisBob': '逐周期髋关节y峰峰值平均',
    'pelvisSway': '逐周期髋关节x峰峰值平均',
    'hipFlexRange': '180°-(躯干,大腿)夹角峰峰值，左右平均；0°=直立',
    'kneeFlexRange': '(大腿,小腿)夹角峰峰值，左右平均；0°=伸直',
    'ankleRange': '(小腿,足趾)夹角峰峰值，左右平均；站立≈90°',
    'lHipFlexRange': '左髋：180°-(躯干,左大腿)夹角峰峰值；0°=直立',
    'rHipFlexRange': '右髋：180°-(躯干,右大腿)夹角峰峰值；0°=直立',
    'lKneeFlexRange': '左膝：(左大腿,左小腿)夹角峰峰值；0°=伸直',
    'rKneeFlexRange': '右膝：(右大腿,右小腿)夹角峰峰值；0°=伸直',
    'lAnkleRange': '左踝：(左小腿,左足趾)夹角峰峰值；站立≈90°',
    'rAnkleRange': '右踝：(右小腿,右足趾)夹角峰峰值；站立≈90°',
    'pelvisBobWholeSegment': '整个统计窗内髋关节 y 峰峰值（不按周期平均）',
    'hipShoulderYaw': '髋轴与肩轴水平面夹角峰峰值',
    'armSwingRange': '躯干轴与上臂(肩→肘)夹角峰峰值（左臂）',
    'cycleDuration': '完整步态周期时长平均',
}

LITERATURE = {
    'note': 'lab 文档（docs/00-RECON、lab/CONTRACT.md §3）引用的人体步态常识区间，用于交叉检查，不是本数据集实测值。',
    'walk': {
        'cadence': [100, 120, 'steps/min'],
        'stanceRatio': [0.55, 0.70, 'ratio'],
        'doubleSupport': [0.15, 0.30, 'ratio'],
        'strideOverHeight': [0.60, 0.85, 'ratio'],
        'toeClearanceMin': [0.01, 0.04, 'm'],
        'pelvisBob': [0.04, 0.06, 'm'],
        'pelvisSway': [0.02, 0.04, 'm'],
        'hipShoulderYaw': [6, 12, 'deg'],
        'armSwingRange': [25, 40, 'deg'],
        'maxKneeFlexSwing': [55, 70, 'deg'],
    },
}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--dir', default='assets/raw/mocap')
    ap.add_argument('--walk', default='02_01')
    ap.add_argument('--walk-extra', default='02_02')
    ap.add_argument('--run', default='02_03')
    ap.add_argument('--out', default='assets/dist/ref/gait_ref.json')
    ap.add_argument('--fps', type=float, default=DEFAULT_FPS,
                    help='强制帧率（默认 120：CMU 原始 120Hz；BVH 头写的 0.04 是错的）')
    ap.add_argument('--trim', type=float, default=0.30, help='跳过开头瞬态秒数（短 trial 自动按 10%% 时长缩小）')
    args = ap.parse_args()

    files = {}
    for name in (args.walk, args.walk_extra, args.run):
        p = os.path.join(args.dir, f'{name}.bvh')
        if os.path.exists(p):
            files[name] = p
        else:
            print(f'[bvh2stats] warning: {p} missing', file=sys.stderr)
    if args.walk not in files or args.run not in files:
        print('[bvh2stats] FATAL: walk/run BVH missing; 先跑 node tools/fetch_assets.mjs', file=sys.stderr)
        return 2

    src = ('CMU Graphics Lab Motion Capture Database (http://mocap.cs.cmu.edu/), subject 02; '
           'BVH by Bruce Hahne / cgspeed (MotionBuilder-friendly release), '
           'extracted via HTTP Range from HF dataset AmmarkoV/MocapNET-CMUBVH-Dataset')

    stats = {}
    for name, p in files.items():
        print(f'[bvh2stats] {p} ...')
        # 短 trial（<2 s）按 10% 时长缩 trim，避免把整段步态切光
        dur_guess = 0.0
        with open(p, 'r', errors='replace') as fh:
            for ln in fh:
                if ln.startswith('Frames:'):
                    dur_guess = int(ln.split(':')[1]) / args.fps
                    break
        trim = min(args.trim, max(0.05, 0.10 * dur_guess))
        stats[name] = trial_stats(p, fps=args.fps, trim=trim)
        m = stats[name]['metrics']
        print(f'  {name}: fps={args.fps:.0f}(header {stats[name]["fps_header"]}) frames={stats[name]["frames"]} '
              f'cycles={stats[name]["cycles"]} cadence={m["cadence"]:.1f} stance={m["stanceRatio"]:.3f} '
              f'double={m["doubleSupport"]:.3f} stride={m["strideLen"]:.3f}m stride/H={m["strideOverHeight"]:.3f} '
              f'bob={m["pelvisBob"]:.4f}m toeClr={m["toeClearanceMin"]:.4f}m')

    def block(name, clip):
        s = stats[name]
        metrics = {}
        for k, v in s['metrics'].items():
            vv = None if isinstance(v, float) and not math.isfinite(v) else v
            metrics[k] = {
                'value': round(vv, 6) if isinstance(vv, float) else vv,
                'unit': UNITS.get(k, '-'),
                'trial': s['trial'],
                'source': src,
                'method': METHOD.get(k, ''),
            }
        return {
            'trial': s['trial'],
            'clip': clip,
            'source': src,
            'info': {k: v for k, v in s.items() if k not in ('metrics', 'perFoot')},
            'perFoot': s['perFoot'],
            'metrics': metrics,
        }

    out = {
        'version': 1,
        'generated': datetime.now(timezone.utc).isoformat(),
        'generator': 'tools/bvh2stats.py',
        'dataset': {
            'name': 'CMU Graphics Lab Motion Capture Database — subject 02',
            'url': 'http://mocap.cs.cmu.edu/',
            'license': 'CMU mocap 数据可自由用于研究并允许再分发，要求注明来源 mocap.cs.cmu.edu（NSF EIA-0196217 资助）；'
                       'BVH 转换版由 Bruce Hahne (cgspeed) 免费发布，README 声明同许可。',
            'citation': 'The data used in this project was obtained from mocap.cs.cmu.edu. '
                        'The database was created with funding from NSF EIA-0196217.',
            'format': 'BVH（cgspeed MotionBuilder-friendly 转换版，帧与 CMU 原始 120 Hz 数据 1:1）',
            'files': {k: {'trial': stats[k]['trial'], 'frames': stats[k]['frames'], 'md5': stats[k]['md5'],
                          'frameTimeHeader': stats[k]['frame_time_header'], 'fpsUsed': stats[k]['fps_used'],
                          'analysisWindow': stats[k]['analysisWindow']} for k in stats},
        },
        'method': {
            'fps': '强制 120 Hz：CMU 原始 120 Hz（02_01.amc 343 帧 vs BVH 344 帧，1:1）；'
                   'BVH 头写的 0.04 s(25 Hz) 会让步行速度变成 0.24 m/s 的荒谬值。按 120 Hz 解算速度/步频/步幅全部落人区间。',
            'units': 'BVH 原始单位 cm，内部换算米',
            'contact': '髋部相对水平速度（沿前进方向）<-0.15×根速度 判支撑；支撑期脚相对髋向后滑、摆动期向前',
            'ground': '这套骨架无脚跟/脚掌标记点、脚趾关节离地 3-5 cm（重定向腿略弯+根高度未补偿），'
                      '故离地高度改为"相对该脚支撑期 5 分位接触面"的增量',
            'angles': '几何角（世界位置矢量夹角），不依赖 BVH 通道欧拉约定',
            'window': f'跳过开头 {args.trim}s 瞬态；统计窗=首个触地→末个触地（完整步态周期）',
            'stature': '站立帧 head 关节高度+12 cm（颅底中点到头顶）；同一受试者各 trial 一致',
        },
        'walk': block(args.walk, 'walk'),
        'run': block(args.run, 'run/jog'),
        'crosscheck_literature': LITERATURE,
    }
    if args.walk_extra in stats:
        out['walk_alt'] = block(args.walk_extra, 'walk (brisk)')

    os.makedirs(os.path.dirname(args.out), exist_ok=True)
    with open(args.out, 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, indent=2)
        f.write('\n')
    print(f'[bvh2stats] wrote {args.out}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
