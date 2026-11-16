# -*- coding: utf-8 -*-
"""make_env_ground.py —— 从 scene.bin 在**玩家眼位**投 equirect 环境图（地面反射用）

与 bake_props_lit.build_env 同一套投影，但：
  * 原点 = light_rig.seat_eye（玩家固定眼位）；
  * 只保留地平线以上的点（地面本身不参与"被反射的环境"）；
  * 输出 256×128 PNG（display-referred，与点云同口径）。

用法：python tools/make_env_ground.py
"""
import json
import os
import sys

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
RT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
import bake_props_lit as bp   # noqa: E402


def main():
    rig = json.load(open(os.path.join(RT, "light_rig.json"), encoding="utf-8"))
    eye = np.array(rig["seat_eye"], float)
    up = np.array(rig["up"], float)
    global UP
    bp.UP = up / np.linalg.norm(up)          # 让 build_env 用同一套 UP
    nx, ny = 256, 128
    e1, e2 = bp.env_frame()
    path = os.path.join(RT, "data", "scene.bin")
    P, C = bp.load_points(path)
    d = P - eye
    r = np.linalg.norm(d, axis=1)
    ok = r > 1e-3
    d = d[ok] / r[ok, None]
    h = (P[ok] - eye) @ bp.UP
    above = h > 0.02                          # 只取眼位以上（被反射的是摊位/灯箱/夜空白）
    d = d[above]; C = C[above]
    ui, vi = bp.dir_to_uv(d, e1, e2, nx, ny)
    sumc = np.zeros((ny, nx, 3)); cnt = np.zeros((ny, nx))
    np.add.at(sumc, (vi, ui), C)
    np.add.at(cnt, (vi, ui), 1)
    mask = cnt > 0
    env = np.zeros_like(sumc)
    env[mask] = sumc[mask] / cnt[mask][..., None]
    env = bp.fill_holes(env, mask, iters=14)
    env = bp.box_blur(env, r=1, iters=2)
    print(f"env: {int(above.sum()):,} pts → {int(mask.sum())}/{nx*ny} bins filled, "
          f"mean {np.round(env.mean(axis=(0,1)), 3).tolist()}, "
          f"max {float(env.max()):.3f}")
    out_dir = os.path.join(RT, "assets")
    os.makedirs(out_dir, exist_ok=True)
    out = os.path.join(out_dir, "env_ground.png")
    Image.fromarray((np.clip(env, 0, 1) * 255).astype(np.uint8)).save(out)
    print("wrote", out)
    # 同时存一份浮点（便于复算/对比）
    np.save(os.path.join(out_dir, "env_ground.npy"), env.astype(np.float32))


if __name__ == "__main__":
    main()
