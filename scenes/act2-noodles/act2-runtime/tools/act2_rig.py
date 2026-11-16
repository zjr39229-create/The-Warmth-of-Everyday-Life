# -*- coding: utf-8 -*-
"""act2_rig.py —— 第二幕唯一光照基准的 Python 入口。

所有烘焙/检查工具都从这里取 rig；不要在别的脚本里再写一份
`KEY_D = [-0.546, ...]` 或 `SGN_D = ...`。

数据源：`../light_rig_v2.json`
- key   = 实测掠射主光（−forward 方向），负责脸/竖直面/长影
- sign  = 近垂直 LED 顶光，负责桌面/碗/头顶
- practical = 灶台暖光补光（M0 新增），只补脸和桌沿，不能压平场景

坐标约定：Z/UP 向上（本场景 UP≈−Y），世界坐标单位为米。
颜色约定：display-referred sRGB 0..1；本模块不做 linear↔sRGB 转换，
因为场景点云本身就是 display-referred，转换会造成二次 gamma。
"""
from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
RUNTIME = HERE.parent
RIG_PATH = RUNTIME / "light_rig_v2.json"


def load_rig(path=None):
    p = Path(path) if path else RIG_PATH
    with open(p, "r", encoding="utf-8") as f:
        return json.load(f)


RIG = load_rig()
RIG_VERSION = RIG.get("version", "unknown")
RIG_HASH = hashlib.sha256(RIG_PATH.read_bytes()).hexdigest()

UP = np.array(RIG["up"], dtype=float)
UP /= np.linalg.norm(UP)
EYE0 = np.array(RIG["seat_eye"], dtype=float)
F0 = np.array(RIG["forward"], dtype=float)
F0 /= np.linalg.norm(F0)
RIGHT = np.array(RIG["right"], dtype=float)

AMB = np.array(RIG["ambient"]["colour"], dtype=float)
KEY_C = np.array(RIG["key"]["colour"], dtype=float)
KEY_D = np.array(RIG["key"]["direction"], dtype=float)
KEY_D /= np.linalg.norm(KEY_D)
KEY_I = float(RIG["key"]["intensity"])
SGN_C = np.array(RIG["sign"]["colour"], dtype=float)
SGN_D = np.array(RIG["sign"]["direction"], dtype=float)
SGN_D /= np.linalg.norm(SGN_D)
SGN_I = float(RIG["sign"]["intensity"])

_PRACTICAL = RIG.get("practical", {})
PRACTICAL_C = np.array(_PRACTICAL.get("colour", [1.0, 0.72, 0.45]), dtype=float)
PRACTICAL_POS = np.array(_PRACTICAL.get("position", [6.081, -0.157, 2.505]), dtype=float)
PRACTICAL_I = float(_PRACTICAL.get("intensity", 0.25))
PRACTICAL_FALLOFF = float(_PRACTICAL.get("falloff_m", 4.0))

GROUND = RIG["ground"]
GROUND_H = float(GROUND["d"])

TONE = RIG.get("tone", {})
WETNESS = RIG.get("wetness", {"dry": 0.55, "wet": 0.85})
REFS = RIG.get("refs", {})

# 烘焙视角：吃面 P3 与常态 P2 的中点（与旧 bake_props_lit 保持一致）
EYE_BAKE = EYE0 + F0 * 0.11 - UP * 0.21


def practical_term(P, N):
    """灶台暖光对点 P、法线 N 的贡献，返回 (n,3) display-referred 颜色。

    点光 + 平方衰减；只做漫反射，不做高光（高光仍由 env/spec 通道负责）。
    强度故意压得很低：它的目标是让 NPC 和桌沿“接上”场景，而不是当第二主光。
    """
    P = np.atleast_2d(np.asarray(P, dtype=float))
    N = np.atleast_2d(np.asarray(N, dtype=float))
    if len(P) != len(N):
        raise ValueError(f"practical_term: P/N length mismatch {len(P)} vs {len(N)}")
    lv = PRACTICAL_POS[None, :] - P
    dist = np.linalg.norm(lv, axis=1)
    dist = np.maximum(dist, 1e-6)
    ldir = lv / dist[:, None]
    lam = np.maximum((N * ldir).sum(axis=1), 0.0)[:, None]
    atten = 1.0 / (1.0 + (dist / max(PRACTICAL_FALLOFF, 1e-6)) ** 2)
    return PRACTICAL_C[None, :] * PRACTICAL_I * lam * atten[:, None]


def practical_payload():
    """供 rig_diff / 报告序列化。"""
    return {
        "colour": PRACTICAL_C.tolist(),
        "position": PRACTICAL_POS.tolist(),
        "intensity": PRACTICAL_I,
        "falloff_m": PRACTICAL_FALLOFF,
    }


def basis_from_yaw(yaw_deg):
    """本地坐标 (x 右, y 后, z 上) → 世界，与 props.json 的 yaw 约定一致。"""
    a = np.radians(float(yaw_deg))
    f = np.array([np.sin(a), 0.0, np.cos(a)], dtype=float)
    f = f - UP * (f @ UP)
    f /= np.linalg.norm(f)
    r = np.cross(UP, f)
    r /= np.linalg.norm(r)
    return r, f


def to_world(P, at, yaw):
    """本地点云 → 世界坐标（与 bake_local_lit / layout.js 同一套基）。"""
    P = np.atleast_2d(np.asarray(P, dtype=float))
    r, f = basis_from_yaw(yaw)
    return np.asarray(at, dtype=float)[None, :] + P[:, :1] * r + P[:, 1:2] * (-f) + P[:, 2:3] * UP


def to_local(W, at, yaw):
    W = np.atleast_2d(np.asarray(W, dtype=float))
    r, f = basis_from_yaw(yaw)
    d = W - np.asarray(at, dtype=float)[None, :]
    return np.stack([d @ r, d @ (-f), d @ UP], axis=1)


def summary():
    return {
        "version": RIG_VERSION,
        "hash": RIG_HASH,
        "path": str(RIG_PATH),
        "up": UP.tolist(),
        "ambient": {"colour": AMB.tolist(), "intensity": float(RIG["ambient"].get("intensity", 1.0))},
        "key": {"colour": KEY_C.tolist(), "direction": KEY_D.tolist(), "intensity": KEY_I},
        "sign": {"colour": SGN_C.tolist(), "direction": SGN_D.tolist(), "intensity": SGN_I},
        "practical": practical_payload(),
        "ground": {"n": GROUND["n"], "d": GROUND["d"]},
        "tone": TONE,
        "wetness": WETNESS,
    }


if __name__ == "__main__":
    print(json.dumps(summary(), ensure_ascii=False, indent=2))
