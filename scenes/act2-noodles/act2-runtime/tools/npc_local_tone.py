# -*- coding: utf-8 -*-
"""npc_local_tone.py —— NPC 与周围场景的亮度分布对比（判断“贴上去”的量化依据）

bin 里都是 display-referred 的 0–255 色，可直接比。
周围场景：scene.bin 里距 NPC 世界位置 0.6–2.0 m、地面以上的点。

用法（在 act2-runtime/ 下）：
    python tools/npc_local_tone.py
    python tools/npc_local_tone.py --id npc_sit_01 --old .tmp/m0/NPC_sit_old.bin
"""
import argparse
import json
import os
import sys
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
RT = HERE.parent
sys.path.insert(0, str(HERE))
import act2_rig  # noqa: E402

REC = np.dtype([("xyz", "<f4", 3), ("rgb", "u1", 3), ("s", "u1")])
LUM = np.array([0.2126, 0.7152, 0.0722])
UP = act2_rig.UP


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--id", default="npc_sit_01")
    ap.add_argument("--old", default=None, help="可选：旧版 bin，用于 A/B")
    ap.add_argument("--r-in", type=float, default=0.6)
    ap.add_argument("--r-out", type=float, default=2.0)
    a = ap.parse_args()

    props = json.load(open(RT / "props.json", encoding="utf-8"))
    npc = next(p for p in props["props"] if p["id"] == a.id)
    at = np.array(npc["at"], float)

    S = np.fromfile(RT / "data" / "scene.bin", dtype=REC)
    SP = S["xyz"].astype(np.float64)
    SC = S["rgb"].astype(np.float64) / 255.0
    h = SP @ UP
    above = h > act2_rig.GROUND_H + 0.06
    d = np.linalg.norm(SP - at, axis=1)
    near = (d > a.r_in) & (d < a.r_out) & above
    sl = SC[near] @ LUM
    print(f"周围场景点 n={int(near.sum())}（{a.r_in}–{a.r_out} m，地面以上）")
    print("周围场景亮度分位 p16/p50/p84:",
          np.round(np.percentile(sl, [16.7, 50, 83.3]), 3))

    items = [("new(act2-look-v2)", Path(RT) / "data" / (npc["bin"].split("/")[-1]))]
    if a.old:
        items.insert(0, ("old", Path(a.old) if os.path.isabs(a.old) else RT / a.old))

    for tag, path in items:
        if not path.exists():
            print(f"{tag:16s} SKIP (missing {path})")
            continue
        arr = np.fromfile(path, dtype=REC)
        C = arr["rgb"].astype(np.float64) / 255.0
        l = C @ LUM
        print(f"{tag:16s} NPC 亮度分位 p16/p50/p84: "
              f"{np.round(np.percentile(l, [16.7, 50, 83.3]), 3)}  mean {l.mean():.3f}")
        z = arr["xyz"][:, 2]
        m = (z > 0.5) & (z < 1.3)
        if m.any():
            print(f"{'':16s} 躯干 p16/p50/p84: "
                  f"{np.round(np.percentile(l[m], [16.7, 50, 83.3]), 3)}")


if __name__ == "__main__":
    main()
