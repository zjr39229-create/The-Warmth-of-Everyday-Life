from PIL import Image
import os
src = r"C:\DSH\design\build\shots"
dst = r"C:\DSH\design\site\docs\screens"
os.makedirs(dst, exist_ok=True)
jobs = [
    ("10-front.png", "01-front-chongqing.jpg", 1440),
    ("11-flavor.png", "02-flavor-chongqing.jpg", 1440),
    ("13-light.png", "03-light-chongqing.jpg", 1440),
    ("26-changsha-front.png", "04-front-changsha.jpg", 1440),
    ("30-xian-front.png", "05-front-xian.jpg", 1440),
    ("30-guangzhou-front.png", "06-front-guangzhou.jpg", 1440),
    ("20-transition-280.png", "07-transition-dive.jpg", 1440),
    ("41-1280-flavor.png", "08-1280-flavor.jpg", 1280),
    ("50-mobile-front.png", "09-mobile-front.jpg", 390),
]
for name, out, width in jobs:
    p = os.path.join(src, name)
    if not os.path.exists(p):
        print("missing", p)
        continue
    im = Image.open(p).convert("RGB")
    if width and im.width != width:
        h = round(im.height * width / im.width)
        im = im.resize((width, h), Image.LANCZOS)
    im.save(os.path.join(dst, out), quality=84, optimize=True)
    print(out, im.size, os.path.getsize(os.path.join(dst, out)))
