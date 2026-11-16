# -*- coding: utf-8 -*-
"""compare_ab.py —— A/B 同机位比对：NPC 区域亮度/色温、逐像素差、放大并排图"""
import json
import os
from pathlib import Path

import numpy as np
from PIL import Image

HERE = Path(__file__).resolve().parent
D = str(HERE.parent / "shots" / "light")
R = lambda n: np.asarray(Image.open(os.path.join(D, n)).convert("RGB")).astype(np.float64) / 255.0
LUM = np.array([0.2126, 0.7152, 0.0722])


def stats(rgb, rect=None):
    if rect:
        x0, y0, x1, y1 = rect
        rgb = rgb[y0:y1, x0:x1]
    L = rgb @ LUM
    R_ = rgb[..., 0] / np.maximum(rgb[..., 2], 1e-3)
    m = L > 0.02
    return dict(lum=float(L.mean()), rb=float(R_[m].mean()), lum_p90=float(np.percentile(L, 90)))


a = R("before-npc.png")
b = R("after-npc.png")
# npc_sit_01 在画面里的包围盒（目测，用于区域统计）
NPC = (596, 55, 806, 452)
BG = (300, 470, 560, 660)     # 参考背景（地面，不该变）
out = {}
for name, rect in (("npc", NPC), ("bg", BG)):
    sa, sb = stats(a, rect), stats(b, rect)
    out[name] = {"before": sa, "after": sb}
    print(f"{name:4s} before lum {sa['lum']:.4f} R/B {sa['rb']:.3f} p90 {sa['lum_p90']:.3f}")
    print(f"{name:4s} after  lum {sb['lum']:.4f} R/B {sb['rb']:.3f} p90 {sb['lum_p90']:.3f}"
          f"   Δlum {(sb['lum']/sa['lum']-1)*100:+.1f}%  ΔR/B {(sb['rb']/sa['rb']-1)*100:+.1f}%")

d = np.abs(b - a)
print(f"整图逐像素 |Δ|：mean {d.mean()*255:.2f}/255  p99 {np.percentile(d,99)*255:.1f}  "
      f"变化>8/255 的像素 {float((d.max(2) > 8/255).mean())*100:.1f}%")
print(f"NPC 区域 |Δ|：mean {d[NPC[1]:NPC[3],NPC[0]:NPC[2]].mean()*255:.2f}/255  "
      f"max {d[NPC[1]:NPC[3],NPC[0]:NPC[2]].max()*255:.0f}")

# 放大并排（NPC 区域 2×）+ 差异热图
def crop(img, rect, scale=2):
    x0, y0, x1, y1 = rect
    im = Image.fromarray((np.clip(img[y0:y1, x0:x1], 0, 1) * 255).astype(np.uint8))
    return im.resize((im.width * scale, im.height * scale), Image.NEAREST)


ca, cb = crop(a, NPC), crop(b, NPC)
w, h = ca.size
sheet = Image.new("RGB", (w * 3 + 24, h), (10, 10, 12))
sheet.paste(ca, (0, 0))
sheet.paste(cb, (w + 12, 0))
# 差异热图（×6 放大对比度）
dd = np.clip(d[NPC[1]:NPC[3], NPC[0]:NPC[2]] * 6, 0, 1)
hot = np.zeros_like(dd)
hot[..., 0] = dd.max(2)
hot[..., 1] = np.clip(dd.mean(2) * 2, 0, 1) * 0.6
sheet.paste(Image.fromarray((hot * 255).astype(np.uint8)).resize((w, h), Image.NEAREST),
            (w * 2 + 24, 0))
p = os.path.join(D, "ab-npc-zoom.png")
sheet.save(p)
print("wrote", p)

# 亮度/RB 热图（after）
rgb = R("after-street.png")
L = rgb @ LUM
R_ = rgb[..., 0] / np.maximum(rgb[..., 2], 1e-3)
hm = np.zeros((L.shape[0], L.shape[1], 3))
hm[..., 0] = np.clip(L * 3.0, 0, 1)
hm[..., 1] = np.clip((R_ - 0.9) * 2.0, 0, 1)
hm[..., 2] = np.clip((1.15 - R_) * 2.0, 0, 1)
Image.fromarray((hm * 255).astype(np.uint8)).save(os.path.join(D, "after-heat.png"))
json.dump(out, open(os.path.join(D, "ab-metrics.json"), "w", encoding="utf-8"),
          ensure_ascii=False, indent=2)
print("wrote after-heat.png / ab-metrics.json")
