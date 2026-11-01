from PIL import Image, ImageFilter
import os
root = r"C:\DSH\design"
pairs = {
    "chongqing_shancheng": "chongqing_shancheng.png",
    "chengdu_yulin": "chengdu_yulin.png",
    "changsha_taiping": "changsha_taiping.png",
    "xian_huimin": "xian_huimin.png",
    "guangzhou_enning": "guangzhou_enning.png",
}
out = os.path.join(root, "site", "public", "assets", "images")
os.makedirs(out, exist_ok=True)
for sid, fn in pairs.items():
    im = Image.open(os.path.join(root, "build", "raw", fn)).convert("RGB")
    im.save(os.path.join(out, sid + ".jpg"), quality=88, optimize=True)
    # small blurred atmosphere strip for UI backdrops
    blur = im.resize((480, 324), Image.LANCZOS).filter(ImageFilter.GaussianBlur(6))
    blur.save(os.path.join(out, sid + "-blur.jpg"), quality=70, optimize=True)
    print(sid, im.size)
