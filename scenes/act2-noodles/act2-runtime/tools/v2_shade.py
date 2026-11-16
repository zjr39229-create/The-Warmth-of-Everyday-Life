# -*- coding: utf-8 -*-
"""v2_shade.py —— 让程序化点云生成器也能用 v2 环境光照.

make_props_*.py 这些工具是"直接造点云 + 自己写一行打光公式"，和
bake_local_lit 那套（v2 rig + 局部环境 SH + 软肩）不一致。这个模块把
生成器的 (P, N, albedo) 送进**完全相同**的着色路径，只差几何来源。

用法（生成器里）：
    from v2_shade import relight
    C = relight(P, N, alb, "SAUCER")
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
RT = HERE.parent
sys.path.insert(0, str(HERE))

import bake_props_lit as bp        # noqa: E402
import bake_local_lit as bl        # noqa: E402


def _prop(asset_id):
    props = json.load(open(RT / "props.json", encoding="utf-8-sig"))
    rec = next((p for p in props["props"] if p["id"] == asset_id), None)
    if rec is None:
        raise SystemExit(f"props.json 里没有 id={asset_id}")
    return rec


def relight(P, N, alb, asset_id, ambient_mode="sum", env_diffuse=0.85,
            base_scale=1.0, refl_gain=0.15, env_spec_gain=0.15,
            shoulder=1.2, scene=None):
    """用 v2 光照给局部坐标的点云着色，返回 0-1 的 RGB。

    at / yaw 从 props.json 读，所以生成器不用自己记摆位 —— 挪位置后重跑即可。
    """
    rec = _prop(asset_id)
    at = np.array([float(x) for x in rec.get("at", [0, 0, 0])], float)
    yaw = float(rec.get("yaw", 0.0))

    Pw = bl.to_world(P, at, yaw)
    r, f = bl.basis_from_yaw(yaw)
    Nw = np.stack([N @ r, N @ (-f), N @ bl.UP], axis=1)
    Nw /= np.maximum(np.linalg.norm(Nw, axis=1, keepdims=True), 1e-9)

    sc = scene or str(RT / "data" / "scene.bin")
    env, env_spec, frame = bp.build_env([sc], Pw.mean(0))
    L = bp.env_sh(env, *frame)

    C = bl.shade_local(Pw, Nw, alb, L, env_spec, frame,
                       base_scale=base_scale, env_diffuse=env_diffuse,
                       refl_gain=refl_gain, env_spec_gain=env_spec_gain,
                       ambient_mode=ambient_mode, highlight_knee=0.0)
    C = np.clip(C, 0.0, 1.0)
    if shoulder > 0:
        C = 1.0 - np.exp(-shoulder * C)
    return C
