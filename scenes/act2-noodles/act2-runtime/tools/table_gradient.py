"""table_gradient.py —— A1 验收：桌面「光照梯度」图（改前 / 绿桌新烘 / 白桌新烘）

不是渲染截图，而是把桌面顶面的**烘焙颜色**投到 2D 网格上，再做一次低通（去掉
顶点色补丁的逐点噪声），剩下的就是「光在桌面上的分布」。改前：整个顶面是恒定
色块；改后：靠招牌一侧亮、背光侧暗 + 边缘 AO，能看出梯度。

用法（act2-runtime/ 下）：
    python tools/table_gradient.py \
        --place 3.162,1.176,-0.223,44.5 \
        --before data/T01_table.bin \
        --after data/T01_table_lit.bin \
        --after-white data/T01_table_lit_white.bin \
        --out shots/a1-top-gradient.png
"""
import argparse, json, sys
import numpy as np

UP = np.array([0.006258409919355812, -0.9921369857137043, -0.12500013553675077]); UP /= np.linalg.norm(UP)


def load(path):
    rec = np.frombuffer(open(path, "rb").read(), dtype=np.dtype([("xyz", "<f4", 3), ("rgb", "u1", 3), ("s", "u1")]))
    return rec["xyz"].astype(np.float64), rec["rgb"].astype(np.float64) / 255.0


def place_frame(place):
    px, py, pz, yaw = [float(x) for x in place.split(",")]
    ya = np.radians(yaw)
    f = np.array([np.sin(ya), 0.0, np.cos(ya)])
    f = f - UP * (f @ UP); f /= np.linalg.norm(f)
    r = np.cross(UP, f); r /= np.linalg.norm(r)
    return np.array([px, py, pz]), r, f


def top_grid(path, origin, r, f, nx=220, ny=120, half=(0.53, 0.25)):
    P, C = load(path)
    lx = (P - origin) @ r
    ly = (P - origin) @ (-f)
    h = (P - origin) @ UP
    top_h = np.percentile(h, 99.0)
    m = (h > top_h - 0.02) & (np.abs(lx) < half[0]) & (np.abs(ly) < half[1])
    lx, ly, c = lx[m], ly[m], C[m]
    img = np.zeros((ny, nx, 3)); cnt = np.zeros((ny, nx))
    ix = np.clip(((lx + half[0]) / (2 * half[0]) * (nx - 1)).astype(int), 0, nx - 1)
    iy = np.clip(((ly + half[1]) / (2 * half[1]) * (ny - 1)).astype(int), 0, ny - 1)
    np.add.at(img, (iy, ix), c); np.add.at(cnt, (iy, ix), 1)
    img[cnt > 0] /= cnt[cnt > 0][..., None]
    # 补洞 + 低通（去掉顶点色补丁的逐点纹理，只剩光照低频）
    filled = fill_holes(img, cnt > 0)
    low = box_blur(filled, r=4, iters=2)
    return filled, low, float(m.sum())


def fill_holes(img, mask, iters=20):
    out, m = img.copy(), mask.copy()
    for _ in range(iters):
        if m.all():
            break
        acc = np.zeros_like(out); cnt = np.zeros(m.shape)
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                if dx == 0 and dy == 0:
                    continue
                sm = np.roll(np.roll(m, dy, 0), dx, 1)
                si = np.roll(np.roll(out, dy, 0), dx, 1)
                acc += si * sm[..., None]; cnt += sm
        add = (~m) & (cnt > 0)
        out[add] = acc[add] / cnt[add][..., None]
        m = m | add
    return out


def box_blur(img, r=2, iters=1):
    out = img.copy()
    for _ in range(iters):
        acc = np.zeros_like(out); w = 0
        for dx in range(-r, r + 1):
            for dy in range(-r, r + 1):
                if dx * dx + dy * dy > r * r + 1:
                    continue
                acc += np.roll(np.roll(out, dy, 0), dx, 1); w += 1
        out = acc / w
    return out


def lum(a):
    return a @ np.array([0.2126, 0.7152, 0.0722])


def stats(name, low):
    l = lum(low)
    # 边缘留 6 格，避开桌面边框
    l = l[6:-6, 6:-6]
    print(f"{name}: low-freq luma  mean {l.mean():.4f}  std {l.std():.4f}  range {l.max()-l.min():.4f}  "
          f"p05 {np.percentile(l,5):.4f} p95 {np.percentile(l,95):.4f}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--place", required=True)
    ap.add_argument("--before", required=True)
    ap.add_argument("--after", required=True)
    ap.add_argument("--after-white", default=None)
    ap.add_argument("--out", required=True)
    ap.add_argument("--amplify", type=float, default=4.0, help="偏差图的放大倍数")
    a = ap.parse_args()

    origin, r, f = place_frame(a.place)
    items = [("BEFORE (4mm, flat)", a.before), ("AFTER green (env+AO)", a.after)]
    if a.after_white:
        items.append(("AFTER white", a.after_white))
    panels = []
    for name, path in items:
        filled, low, n = top_grid(path, origin, r, f)
        stats(name, low)
        panels.append((name, filled, low))

    from PIL import Image, ImageDraw
    nx, ny = panels[0][1].shape[1], panels[0][1].shape[0]
    gap, pad, cap = 10, 8, 18
    W = nx * len(panels) + gap * (len(panels) - 1) + pad * 2
    H = ny * 2 + gap + cap * 2 + pad * 2
    canvas = np.zeros((H, W, 3))
    canvas[:] = 0.06
    im = Image.fromarray((np.clip(canvas, 0, 1) * 255).astype(np.uint8))
    dr = ImageDraw.Draw(im)
    for i, (name, filled, low) in enumerate(panels):
        x0 = pad + i * (nx + gap)
        im.paste(Image.fromarray((np.clip(filled, 0, 1) * 255).astype(np.uint8)), (x0, pad + cap))
        lum_low = lum(low)
        l = lum_low[6:-6, 6:-6]
        ref = l.mean()
        # 每块面板用自己的均值做中心：蓝=暗、红=亮；放大倍数固定，便于横向对比
        dev = np.clip(0.5 + (lum_low - ref) * a.amplify, 0.0, 1.0)
        devimg = np.zeros((ny, nx, 3))
        devimg[..., 0] = np.clip(0.5 + (dev - 0.5) * 2, 0, 1)
        devimg[..., 2] = np.clip(0.5 - (dev - 0.5) * 2, 0, 1)
        im.paste(Image.fromarray((np.clip(devimg, 0, 1) * 255).astype(np.uint8)), (x0, pad + cap + ny + gap))
        dr.text((x0 + 2, pad + 2), name, fill=(235, 235, 235))
        dr.text((x0 + 2, pad + cap + ny + gap - cap + 2),
                f"low-freq luma x{a.amplify:g}   std {l.std():.4f}  range {l.max()-l.min():.3f}",
                fill=(200, 200, 200))
    im = im.resize((W * 3, H * 3), Image.NEAREST)
    im.save(a.out)
    print("→", a.out)


if __name__ == "__main__":
    main()
