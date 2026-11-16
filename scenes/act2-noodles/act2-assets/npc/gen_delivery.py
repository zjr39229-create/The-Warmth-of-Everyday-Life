# -*- coding: utf-8 -*-
"""gen_delivery.py —— 汇总交付：
1) 读 5 个 bin，算本地 bbox / 点数，写进 npc_manifest.json
2) 用场景点云反解每个候选摆位的地面高度，写 docs/npc-placements.json
"""
import json
import os
from pathlib import Path

import numpy as np

# 仓库根：scenes/act2-noodles/act2-assets/npc → 上四级
ROOT = Path(__file__).resolve().parents[4]
DATA = os.path.join(ROOT, "scenes", "act2-noodles", "act2-runtime", "data")
NPC = os.path.join(ROOT, "scenes", "act2-noodles", "act2-assets", "npc")
DOCS = os.path.join(ROOT, "docs")

REC = np.dtype([("xyz", "<f4", 3), ("rgb", "u1", 3), ("s", "u1")])
UP = np.array([0.006258409919355812, -0.9921369857137043, -0.12500013553675077])
UP /= np.linalg.norm(UP)

# ---------------------------------------------------------------- 1) bin 信息
BINS = {
    "npc_stand": "NPC_stand.bin",
    "npc_sit": "NPC_sit.bin",
    "npc_phone": "NPC_phone.bin",
    "npc_walkA": "NPC_walkA.bin",
    "npc_walkB": "NPC_walkB.bin",
}
SPACING = {"npc_stand": 0.012, "npc_sit": 0.008, "npc_phone": 0.008,
           "npc_walkA": 0.010, "npc_walkB": 0.010}

bin_info = {}
for pose, fn in BINS.items():
    p = os.path.join(DATA, fn)
    a = np.fromfile(p, dtype=REC)
    P = a["xyz"]
    mn, mx = P.min(0), P.max(0)
    bin_info[pose] = {
        "bin": f"data/{fn}",
        "points": int(len(P)),
        "bytes": os.path.getsize(p),
        "spacing_m": SPACING[pose],
        "space": "local",
        "bbox_local": {"min": [round(float(v), 4) for v in mn],
                       "max": [round(float(v), 4) for v in mx]},
        "size": [round(float(mx[i] - mn[i]), 4) for i in range(3)],
        "axes": "原点=两踝中点正下方地面；X 右 / Y 后（面朝 −Y）/ Z 上",
    }
    print(f"{pose:11s} {len(P):>7,} pts {os.path.getsize(p)/1e6:5.2f} MB  "
          f"bbox {np.round(mn,3)} .. {np.round(mx,3)}")

mf = os.path.join(NPC, "npc_manifest.json")
man = json.load(open(mf, encoding="utf-8"))
for pose, info in bin_info.items():
    man["assets"].setdefault(pose, {})["bin"] = info
man["bin_note"] = ("bin 为本地坐标（与 C_powerbank.bin 同约定）：原点在脚底中心、"
                   "Z 向上、面朝 −Y；摆位时用 props.json 的 space:\"local\" + at/yaw。")
with open(mf, "w", encoding="utf-8") as f:
    json.dump(man, f, ensure_ascii=False, indent=2)
print("manifest updated:", mf)

# ---------------------------------------------------------------- 2) 地面高度
S = np.fromfile(os.path.join(DATA, "scene.bin"), dtype=REC)["xyz"]


def ground_y(x, z):
    """由 h = P·UP ≈ -1.12 解出地面 y，再就近用真实点云校正。"""
    y0 = (1.12 + UP[0] * x + UP[2] * z) / (-UP[1])
    m = ((np.abs(S[:, 0] - x) < 0.4) & (np.abs(S[:, 2] - z) < 0.4)
         & (np.abs(S[:, 1] - y0) < 0.15))
    if m.sum() < 20:
        return round(float(y0), 3), 0
    return round(float(np.median(S[m, 1])), 3), int(m.sum())


# (id, pose, placement, x, z, yaw, note)
PLAN = [
    ("npc_sit_01", "npc_sit", "table", 2.60, 1.10, 55.0,
     "邻桌①，与 sit_02 对坐；桌 0.46 + 凳 0.45"),
    ("npc_sit_02", "npc_sit", "table", 3.30, 1.40, 235.0,
     "邻桌①对坐"),
    ("npc_phone_01", "npc_phone", "table", 3.60, 0.40, 300.0,
     "坐凳玩手机，无桌（朝背街一侧）"),
    ("npc_sit_03", "npc_sit", "table", 2.20, 1.90, 120.0,
     "邻桌②，两人桌的另一侧"),
    ("npc_phone_02", "npc_phone", "table", 3.30, 2.30, 20.0,
     "坐凳玩手机，朝摊位方向背对玩家"),
    ("npc_stand_01", "npc_stand", "stall", 6.20, 1.40, 190.0,
     "小笼包柜台前（bao 在 6.257,-0.015,1.791）"),
    ("npc_stand_02", "npc_stand", "stall", 5.90, 3.00, 215.0,
     "摊前等餐，需和摊位实体核一下别站进柜台"),
    ("npc_stand_03", "npc_stand", "street", 1.20, 3.20, 45.0,
     "街边站着看手机/等人"),
    ("npc_walk_01", "npc_walkA", "street", 2.20, 3.20, 0.0,
     "街上走（A/B 两帧交替 0.4–0.6 s），朝 +Z 远离"),
    ("npc_walk_02", "npc_walkA", "street", 2.60, 4.80, 175.0,
     "街上走，朝 −Z 迎面"),
]
placements = []
for pid, pose, kind, x, z, yaw, note in PLAN:
    gy, n = ground_y(x, z)
    entry = {"id": pid, "pose": pose, "placement": kind,
             "at": [round(x, 3), gy, round(z, 3)], "yaw": yaw,
             "note": note}
    if pose.startswith("npc_walk"):
        entry["frames"] = ["npc_walkA", "npc_walkB"]
        entry["frame_hz"] = "0.4–0.6 s 交替"
        entry["bins"] = ["data/NPC_walkA.bin", "data/NPC_walkB.bin"]
    else:
        entry["bin"] = bin_info[pose]["bin"]
    placements.append(entry)
    print(f"{pid:13s} pose={pose:10s} at=({x:.2f},{gy:.3f},{z:.2f}) yaw={yaw:5.1f} "
          f"ground_pts={n}")

out = {
    "_comment": "第二幕夜市 NPC 摆位草案（npc-assets 出，act2-visual 复核后生效）。"
                "世界坐标：第二幕场景坐标，UP≈(0.006,-0.992,-0.125)（≈ −Y 向上，不是 Y-up！）。"
                "at = NPC 本地原点（两踝中点正下方地面）的世界坐标；yaw = 绕 UP 的朝向角（度），"
                "0 = 朝 +Z，90 = 朝 +X。bin 是本地坐标（space:\"local\"）。",
    "coordinate_note": {
        "up": UP.round(6).tolist(),
        "table_T01": {"at": [3.162, 1.176, -0.223], "yaw": 44.5, "height_m": 0.46},
        "bowl": {"at": [3.064, 0.730, -0.362]},
        "player_eye": {"at": [2.7435, 0.1755, -0.7006]},
        "ground_h_along_up": -1.12,
        "note": "地面到眼位 ≈1.05 m、地面到桌面 ≈0.46 m（与 SCENE_FACTS 一致）。"
                "不要把世界 y=0.745（桌面 y 坐标）当成桌面高度。",
    },
    "placements": placements,
}
os.makedirs(DOCS, exist_ok=True)
pp = os.path.join(DOCS, "npc-placements.json")
with open(pp, "w", encoding="utf-8") as f:
    json.dump(out, f, ensure_ascii=False, indent=2)
print("placements:", pp)
