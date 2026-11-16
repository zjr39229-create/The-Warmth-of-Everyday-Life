# -*- coding: utf-8 -*-
"""npc_local_tone.py —— NPC 与它"周围场景"的亮度分布对比（判断"贴上去"的量化依据）

bin 里都是 display-referred 的 0–255 色，可直接比。
周围场景：scene.bin 里距 NPC 世界位置 0.6–2.0 m 的点（排除地面以下）。
"""
import json
import os

import numpy as np

RT = r"E:\Integration\scenes\act2-noodles\act2-runtime"
REC = np.dtype([("xyz", "<f4", 3), ("rgb", "u1", 3), ("s", "u1")])
LUM = np.array([0.2126, 0.7152, 0.0722])
UP = np.array([0.006258409919355812, -0.9921369857137043, -0.12500013553675077])
UP /= np.linalg.norm(UP)

props = json.load(open(os.path.join(RT, "props.json"), encoding="utf-8"))
npc = next(p for p in props["props"] if p["id"] == "npc_sit_01")
at = np.array(npc["at"], float)
yaw = np.radians(npc["yaw"])

S = np.fromfile(os.path.join(RT, "data", "scene.bin"), dtype=REC)
SP = S["xyz"].astype(np.float64)
SC = S["rgb"].astype(np.float64) / 255.0
h = SP @ UP
above = h > -1.06                       # 地面以上（排除地面点）
d = np.linalg.norm(SP - at, axis=1)
near = (d > 0.6) & (d < 2.0) & above
print(f"周围场景点 n={int(near.sum())}（0.6–2.0 m，地面以上）")
sl = SC[near] @ LUM
print("周围场景亮度分位 p16/p50/p84:", np.round(np.percentile(sl, [16.7, 50, 83.3]), 3))

for tag, path in (("old(烘焙旧方向)", r"E:\Integration\.tmp\light\NPC_sit_committed.bin"),
                  ("new(实测 rig)", os.path.join(RT, "data", "NPC_sit.bin"))):
    a = np.fromfile(path, dtype=REC)
    C = a["rgb"].astype(np.float64) / 255.0
    l = C @ LUM
    print(f"{tag:16s} NPC 亮度分位 p16/p50/p84: "
          f"{np.round(np.percentile(l, [16.7, 50, 83.3]), 3)}  mean {l.mean():.3f}")
    # 只取躯干高度（离地 0.5–1.3 m）避免鞋底/头发干扰
    z = a["xyz"][:, 2]
    m = (z > 0.5) & (z < 1.3)
    print(f"{'':16s} 躯干 p16/p50/p84: {np.round(np.percentile(l[m], [16.7, 50, 83.3]), 3)}")
