# -*- coding: utf-8 -*-
"""pointcloud_preview.py —— 把交付的 5 个 NPC bin 画成一张点云预览（自检/沟通用）

读 act2-runtime/data/NPC_*.bin（本地坐标：脚底原点、Z 上、朝 −Y），
正视图 + 3/4 视图各画一遍，证明点云形态下剪影可读、且五人身高关系正确。

用法：python pointcloud_preview.py
"""
import os

import numpy as np
from PIL import Image, ImageDraw

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)),
                                    "..", "..", "..", ".."))
DATA = os.path.join(ROOT, "scenes", "act2-noodles", "act2-runtime", "data")
OUT = os.path.join(ROOT, "docs", "previews", "npc-pointcloud.png")
REC = np.dtype([("xyz", "<f4", 3), ("rgb", "u1", 3), ("s", "u1")])

POSES = [("NPC_walkA.bin", "walk A"), ("NPC_walkB.bin", "walk B"),
         ("NPC_stand.bin", "stand"), ("NPC_sit.bin", "sit"), ("NPC_phone.bin", "phone")]


def project(P, mode):
    if mode == "front":
        return P[:, 0], P[:, 2]
    a = np.radians(-32)
    return P[:, 0] * np.cos(a) - P[:, 1] * np.sin(a), P[:, 2]


def main():
    W, H = 2180, 780
    img = Image.new("RGB", (W, H), (16, 16, 18))
    dr = ImageDraw.Draw(img)
    scale = 390.0 / 1.80           # 1.8 m → 390 px
    x0 = 40
    step = 215
    for i, (fn, lab) in enumerate(POSES):
        p = os.path.join(DATA, fn)
        if not os.path.exists(p):
            print("missing", p)
            continue
        a = np.fromfile(p, dtype=REC)
        P, C = a["xyz"], a["rgb"]
        for mode, dx in (("front", -55), ("34", 105)):
            u, v = project(P, mode)
            u = u - u.mean()
            px = (x0 + i * step + dx + u * scale).astype(np.int32)
            py = (715 - v * scale).astype(np.int32)
            order = np.argsort(-v)
            for k in order:
                r, g, b = C[k]
                dr.rectangle([px[k] - 1, py[k], px[k], py[k] + 1],
                             fill=(int(r), int(g), int(b)))
        dr.text((x0 + i * step + 25, 730), lab, fill=(200, 200, 200))
    # 参考线：1.70（站/走头顶）、1.25（坐吃头顶）
    for z, lab in ((1.70, "1.70"), (1.25, "1.25")):
        y = int(715 - z * scale)
        dr.line([(20, y), (W - 20, y)], fill=(90, 90, 96), width=1)
        dr.text((W - 70, y - 14), lab, fill=(150, 150, 155))
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    img.save(OUT)
    print("wrote", OUT)


if __name__ == "__main__":
    main()
