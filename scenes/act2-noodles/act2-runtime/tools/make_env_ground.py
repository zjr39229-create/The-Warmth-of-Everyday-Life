# -*- coding: utf-8 -*-
"""make_env_ground.py —— 从 scene.bin 在指定位置投 equirect 环境图

默认原点 = 玩家眼位（地面反射用）；也可以用 `--origin` 给 PBR 手机/道具生成
局部环境图。与 bake_props_lit.build_env 同一套投影：
  * 只保留原点以上的点（地面本身不参与"被反射的环境"）；
  * 输出 display-referred PNG，与点云同口径。

用法：
  python tools/make_env_ground.py
  python tools/make_env_ground.py --origin 3.2401,0.7293,-0.472 \
      --out assets/env_phone.png --nx 256 --ny 128
"""
import argparse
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
    ap = argparse.ArgumentParser()
    ap.add_argument("--origin", default=None, help="x,y,z；默认 light_rig.seat_eye")
    ap.add_argument("--out", default="assets/env_ground.png",
                    help="相对 act2-runtime/ 或绝对路径")
    ap.add_argument("--nx", type=int, default=256)
    ap.add_argument("--ny", type=int, default=128)
    ap.add_argument("--above", type=float, default=0.02,
                    help="只取原点以上多少米的点（默认 0.02）")
    ap.add_argument("--no-npy", action="store_true")
    a = ap.parse_args()

    rig = json.load(open(os.path.join(RT, "light_rig_v2.json"), encoding="utf-8"))
    eye = (np.array([float(x) for x in a.origin.split(",")], float)
           if a.origin else np.array(rig["seat_eye"], float))
    up = np.array(rig["up"], float)
    global UP
    bp.UP = up / np.linalg.norm(up)          # 让 build_env 用同一套 UP
    nx, ny = int(a.nx), int(a.ny)
    e1, e2 = bp.env_frame()
    path = os.path.join(RT, "data", "scene.bin")
    P, C = bp.load_points(path)
    d = P - eye
    r = np.linalg.norm(d, axis=1)
    ok = r > 1e-3
    d = d[ok] / r[ok, None]
    h = (P[ok] - eye) @ bp.UP
    above = h > float(a.above)                # 只取原点以上（被反射的是摊位/灯箱/夜空白）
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
    out = a.out if os.path.isabs(a.out) else os.path.join(RT, a.out)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    Image.fromarray((np.clip(env, 0, 1) * 255).astype(np.uint8)).save(out)
    print("wrote", out)
    if not a.no_npy:
        np.save(os.path.splitext(out)[0] + ".npy", env.astype(np.float32))


if __name__ == "__main__":
    main()
