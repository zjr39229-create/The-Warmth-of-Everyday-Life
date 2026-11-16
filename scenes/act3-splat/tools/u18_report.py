"""U18 自查出图：① 轮廓外散点（抠图 + 连通域统计）② 点径一致性（rim A/B）。

输入（test/u18-probe.mjs 产出）：
  _work/shots/u18_phone_with.png     手机 + 天空（scene=0）
  _work/shots/u18_phone_without.png  同机位、只有天空（?phone=0）
  _work/shots/u18_phone_rim145.png   旧参数 rimSize=1.45（对照"毛边"）
  _work/shots/u18-probe.json         点云统计
输出：
  _work/shots/u18_silhouette_isolated.png  抠出来的手机（棋盘底）+ 统计标注
  _work/shots/u18_rim_ab.png               rim 1.0 vs 1.45 局部对照
"""
import json
import os
from collections import deque

import numpy as np
from PIL import Image, ImageDraw

SHOTS = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "_work", "shots")


def load(name):
    return np.asarray(Image.open(os.path.join(SHOTS, name)).convert("RGB"), dtype=np.float32) / 255.0


withp = load("u18_phone_with.png")
flat = load("u18_phone_flat.png")  # 黑底（不画天空）：按亮度精确抠点
rim145 = load("u18_phone_rim145.png")
H, W = withp.shape[:2]

# 1) 抠手机点云：黑底上任何非黑像素都是粒子（避免颜色相近造成的假洞）
lum = flat @ np.array([0.2126, 0.7152, 0.0722])
mask = lum > 0.012

# 2) 连通域（4 邻接），统计孤立小组件
lab = np.zeros((H, W), dtype=np.int32)
comps = []
for y in range(H):
    for x in range(W):
        if not mask[y, x] or lab[y, x]:
            continue
        q = deque([(y, x)])
        lab[y, x] = len(comps) + 1
        n = 0
        ys = xs = 0
        while q:
            cy, cx = q.popleft()
            n += 1
            ys += cy
            xs += cx
            for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                ny, nx = cy + dy, cx + dx
                if 0 <= ny < H and 0 <= nx < W and mask[ny, nx] and not lab[ny, nx]:
                    lab[ny, nx] = len(comps) + 1
                    q.append((ny, nx))
        comps.append({"n": n, "cy": ys / n, "cx": xs / n})
comps.sort(key=lambda c: c["n"], reverse=True)
main = comps[0] if comps else {"n": 0, "cy": 0, "cx": 0}
isolated = [c for c in comps[1:] if c["n"] <= 25]
far = [c for c in comps[1:] if ((c["cy"] - main["cy"]) ** 2 + (c["cx"] - main["cx"]) ** 2) ** 0.5 > 320]
# 轮廓外孤立点：组件中心落在整体 bbox（外扩 4px）之外
ys0, xs0 = np.where(mask)
bb = (int(xs0.min()) - 4, int(ys0.min()) - 4, int(xs0.max()) + 4, int(ys0.max()) + 4) if mask.any() else (0, 0, 0, 0)
outside = [c for c in comps[1:] if not (bb[0] <= c["cx"] <= bb[2] and bb[1] <= c["cy"] <= bb[3])]

# 3) 抠图合成到棋盘
checker = np.zeros((H, W, 3), dtype=np.float32)
s = 24
yy, xx = np.mgrid[0:H, 0:W]
checker[...] = np.where((((yy // s) + (xx // s)) % 2)[..., None] == 0, 0.62, 0.70).astype(np.float32)
iso = np.where(mask[..., None], flat, checker)
isolated_img = Image.fromarray((np.clip(iso, 0, 1) * 255).astype(np.uint8))
d = ImageDraw.Draw(isolated_img)
ys, xs = np.where(mask)
bbox = (int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max())) if mask.any() else (0, 0, 0, 0)
d.rectangle([bbox[0] - 6, bbox[1] - 6, bbox[2] + 6, bbox[3] + 6], outline=(255, 220, 120), width=2)
d.text((14, 12), "ISOLATED PHONE (diff vs ?phone=0, over checker)", fill=(20, 20, 20))
d.text((14, 30), f"bbox {bbox[2]-bbox[0]}x{bbox[3]-bbox[1]} px   components {len(comps)}", fill=(20, 20, 20))
d.text((14, 48), f"largest {main['n']} px   small<=25px: {len(isolated)}   outside bbox: {len(outside)}", fill=(20, 20, 20))
texts = [f"#{i+1} {c['n']}px @({c['cx']:.0f},{c['cy']:.0f})" for i, c in enumerate(comps[1:6])]
for i, t in enumerate(texts):
    d.text((14, 66 + i * 16), t, fill=(120, 20, 20))
isolated_img.save(os.path.join(SHOTS, "u18_silhouette_isolated.png"))

# 4) rim A/B：左边缘局部（放大 4×，看剪影点是否探出形状）
crop = (474, 250, 598, 498)
a = Image.open(os.path.join(SHOTS, "u18_phone_with.png")).convert("RGB").crop(crop).resize((496, 992), Image.NEAREST)
b = Image.fromarray((np.clip(rim145, 0, 1) * 255).astype(np.uint8)).crop(crop).resize((496, 992), Image.NEAREST)
sheet = Image.new("RGB", (496 * 2 + 10, 992 + 40), (10, 10, 12))
sheet.paste(a, (0, 40))
sheet.paste(b, (506, 40))
dd = ImageDraw.Draw(sheet)
dd.text((10, 10), "rim SIZE 1.00  (uniform point size; silhouette brightened only)", fill=(255, 230, 200))
dd.text((516, 10), "rim SIZE 1.45  (OLD: silhouette squares bigger -> stray edge)", fill=(255, 230, 200))
sheet.save(os.path.join(SHOTS, "u18_rim_ab.png"))

stats = json.load(open(os.path.join(SHOTS, "u18-probe.json"), encoding="utf-8"))["stats"]
print(json.dumps({
    "bbox": bbox,
    "components": len(comps),
    "largest_px": main["n"],
    "small_components_le25px": len(isolated),
    "outside_bbox": len(outside),
    "pointsOutside1mm": stats["default"]["pointsOutside1mm"],
    "maxOutsideBody_mm": stats["default"]["maxOutsideBody_mm"],
    "sizeOverSpacing": stats["default"]["sizeOverSpacing"],
    "pointSizePx": stats["default"]["pointSizePx"],
    "rim145_sizeOverSpacing": stats["rim145"]["sizeOverSpacing"],
    "rim145_pointSizePx": stats["rim145"]["pointSizePx"],
}, ensure_ascii=False, indent=1))



