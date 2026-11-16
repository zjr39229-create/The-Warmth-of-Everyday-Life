"""给候选拼图加 ASCII 标签（默认字体不支持中文，标签用英文/编号）。"""
import os

from PIL import Image, ImageDraw

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                   "_work", "notes", "looks")
rows = [
    ("C1  A cam  fov45  pale-warm   (recommended)", [f"combo_0_norays.png", f"combo_0_rays.png"]),
    ("C2  A cam  fov36.9  dusk amber", [f"combo_1_norays.png", f"combo_1_rays.png"]),
    ("C3  B cam  fov45  sunny day", [f"combo_2_norays.png", f"combo_2_rays.png"]),
]
tiles = []
for label, files in rows:
    for f in files:
        p = os.path.join(OUT, f)
        im = Image.open(p).convert("RGB")
        d = ImageDraw.Draw(im)
        tag = label + ("  | rays ON" if "rays.png" in f else "  | rays OFF")
        d.rectangle([0, 0, 640, 26], fill=(0, 0, 0))
        d.text((8, 8), tag, fill=(255, 240, 200))
        tiles.append(im)

W, H = tiles[0].size
sheet = Image.new("RGB", (W * 2 + 8, H * 3 + 16), (8, 8, 10))
for i, im in enumerate(tiles):
    sheet.paste(im, ((i % 2) * (W + 8), (i // 2) * (H + 8)))
p = os.path.join(OUT, "candidates_labeled.png")
sheet.save(p)
print("->", p)
