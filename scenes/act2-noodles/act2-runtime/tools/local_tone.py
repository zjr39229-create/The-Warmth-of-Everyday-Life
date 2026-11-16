# -*- coding: utf-8 -*-
"""local_tone.py —— 道具 vs 它"周围场景"的亮度对比（Lead 定的通用判据）

判据：道具区域 p50 / 周围场景 p50 ∈ [0.75, 1.35]，即亮度差 ≤ ±25%。
注意：周围场景必须**排除发光体**（过曝灯箱/招牌本身不是"邻居的表面亮度"），
否则目标不可达（实测会把 p50 拉到 0.95）。

用法：
    python tools/local_tone.py --id npc_sit_01
    python tools/local_tone.py --bin data/NPC_sit.bin --at 3.712,0.858,2.326 --yaw 150
"""
import argparse
import json
import os

import numpy as np

RT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
REC = np.dtype([("xyz", "<f4", 3), ("rgb", "u1", 3), ("s", "u1")])
LUM = np.array([0.2126, 0.7152, 0.0722])
UP = np.array([0.006258409919355812, -0.9921369857137043, -0.12500013553675077])
UP /= np.linalg.norm(UP)
GROUND_H = -1.1194


def basis_from_yaw(yaw_deg):
    a = np.radians(yaw_deg)
    f = np.array([np.sin(a), 0.0, np.cos(a)])
    f = f - UP * (f @ UP)
    f /= np.linalg.norm(f)
    r = np.cross(UP, f)
    r /= np.linalg.norm(r)
    return r, f


def load_prop(path, at, yaw):
    a = np.fromfile(path, dtype=REC)
    P = a["xyz"].astype(np.float64)
    C = a["rgb"].astype(np.float64) / 255.0
    r, f = basis_from_yaw(yaw)
    W = np.asarray(at, float)[None, :] + P[:, :1] * r + P[:, 1:2] * (-f) + P[:, 2:3] * UP
    return W, C, P


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--id", default=None)
    ap.add_argument("--bin", default=None)
    ap.add_argument("--at", default=None)
    ap.add_argument("--yaw", type=float, default=0.0)
    ap.add_argument("--r-in", type=float, default=1.0)
    ap.add_argument("--r-out", type=float, default=2.5)
    ap.add_argument("--emissive", type=float, default=0.85, help="周围场景里排除 > 此亮度的发光体")
    ap.add_argument("--json", default=None)
    a = ap.parse_args()

    world_baked = False
    if a.id:
        props = json.load(open(os.path.join(RT, "props.json"), encoding="utf-8"))
        rec = next(p for p in props["props"] if p["id"] == a.id)
        binp = os.path.join(RT, rec["bin"].replace("./", ""))
        at = rec["at"]
        yaw = rec.get("yaw", 0.0)
        pid = a.id
        world_baked = rec.get("space") != "local"   # 世界坐标烘死的（T01/B01）：直接当世界点
    else:
        binp, at, yaw = os.path.join(RT, a.bin.replace("./", "")), [float(x) for x in a.at.split(",")], a.yaw
        pid = os.path.basename(binp)

    if world_baked:
        a_ = np.fromfile(binp, dtype=REC)
        W = a_["xyz"].astype(np.float64)
        C = a_["rgb"].astype(np.float64) / 255.0
    else:
        W, C, L = load_prop(binp, at, yaw)
    lp = C @ LUM
    # 道具本体：只取离地 0.15 m 以上（排除贴地的接触/阴影带）
    hgt = W @ UP - GROUND_H
    m_prop = hgt > 0.15
    # 场景邻居
    S = np.fromfile(os.path.join(RT, "data", "scene.bin"), dtype=REC)
    SP = S["xyz"].astype(np.float64)
    SC = S["rgb"].astype(np.float64) / 255.0
    sl = SC @ LUM
    sh = SP @ UP - GROUND_H
    c = W[m_prop].mean(0)
    d = np.linalg.norm(SP - c, axis=1)
    near = (d > a.r_in) & (d < a.r_out) & (sh > 0.3) & (sh < 2.2)
    emissive = sl > a.emissive
    near_solid = near & (~emissive)
    p50_p = float(np.percentile(lp[m_prop], 50)) if m_prop.any() else float("nan")
    p90_p = float(np.percentile(lp[m_prop], 90))
    p50_all = float(np.percentile(sl[near], 50)) if near.any() else float("nan")
    p50_nb = float(np.percentile(sl[near_solid], 50)) if near_solid.any() else float("nan")
    clip_p = float((lp[m_prop] > 0.95).mean())
    clip_nb = float((sl[near_solid] > 0.95).mean()) if near_solid.any() else 0.0
    ratio = p50_p / p50_nb if p50_nb > 0 else float("nan")
    out = {
        "id": pid, "bin": os.path.relpath(binp, RT), "at": at, "yaw": yaw,
        "prop_p50": round(p50_p, 4), "prop_p90": round(p90_p, 4),
        "prop_clip956": round(clip_p, 4),
        "neighbors_n": int(near_solid.sum()),
        "neighbors_p50_solid": round(p50_nb, 4),
        "neighbors_p50_withEmissive": round(p50_all, 4),
        "neighbors_clip956": round(clip_nb, 4),
        "ratio_p50": round(ratio, 3),
        "verdict": "PASS" if 0.75 <= ratio <= 1.35 else "FAIL",
        "hint": "ratio<0.75 → 道具太暗（贴上去的暗剪纸）；>1.35 → 太亮发白",
    }
    print(json.dumps(out, ensure_ascii=False, indent=2))
    if a.json:
        json.dump(out, open(a.json, "w", encoding="utf-8"), ensure_ascii=False, indent=2)
        print("→", a.json)


if __name__ == "__main__":
    main()
