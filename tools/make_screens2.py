from PIL import Image
import os
src = r"C:\DSH\design\build\shots"
dst = r"C:\DSH\design\site\docs\screens"
jobs = [
    ("s-front.png", "01-front-chongqing.jpg", 1440),
    ("s-flavor.png", "02-flavor-chongqing.jpg", 1440),
    ("s-light.png", "03-light-chongqing.jpg", 1440),
    ("s-changsha.png", "04-front-changsha.jpg", 1440),
    ("s-flight.png", "07-transition-dive.jpg", 1440),
    ("s-drag.png", "10-drag.jpg", 1440),
    ("s-interrupt.png", "11-interrupt.jpg", 1440),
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
