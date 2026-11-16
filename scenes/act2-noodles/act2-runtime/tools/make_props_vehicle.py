"""后街面包车 v3：3.2m 长、前低后高剪影 + 侧窗深带 + 轮拱暗部 + 两点车灯。
本地：长轴 X、宽 Y、Z 上、原点车底中心；z 最低点=0。
"""
import argparse
import numpy as np
import bake_props_lit as bp


def srgb(hexs):
    h = hexs.lstrip('#')
    return np.array([int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--spacing', type=float, default=0.04)
    ap.add_argument('--out', default='data/prop_vehicle.bin')
    a = ap.parse_args()
    rng = np.random.default_rng(515)
    L, W, H = 3.2, 1.60, 1.55
    sp = a.spacing
    P, N, C = [], [], []
    body = srgb('#5a6068'); body_lo = srgb('#3a3e45'); glass = srgb('#10161c')
    arch = srgb('#202326'); roof_c = srgb('#565c65')

    def zmax(x):
        t = (x + L / 2) / L               # 0=车尾 1=车头
        return H * (0.98 - 0.24 * t)      # 前低后高

    def add(pts, nrm, col):
        P.append(pts); N.append(np.tile(nrm, (len(pts), 1))); C.append(np.tile(col, (len(pts), 1)))

    for sy in (-W / 2, W / 2):
        n = max(10, int(L * (H - 0.42) / sp ** 2))
        xs = rng.uniform(-L / 2, L / 2, n)
        # 车身下缘离地 0.42m：留出轮子与地面的空隙（否则侧面读成一堵墙）
        zs = 0.42 + rng.uniform(0, 1, n) * (np.array([zmax(x) for x in xs]) - 0.42)
        for x, z in zip(xs, zs):
            col = body
            # 轮拱：前后轮中心为圆心的半圆暗区（侧视最容易读出"这是车"）
            for wx in (-L / 2 + 0.62, L / 2 - 0.62):
                if z < 0.88 and (x - wx) ** 2 + (z - 0.42) ** 2 < 0.60 ** 2:
                    col = arch
            win = -1.05 < x < L / 2 - 0.52
            if win and 0.92 < z < 1.42:
                col = glass
            # 侧窗上下各一条细亮边（夜里"框亮、玻璃黑"，这是读成窗的关键）
            if win and (abs(z - 0.92) < 0.03 or abs(z - 1.42) < 0.03):
                col = srgb('#adb2b8')
            add(np.array([[x, sy, z]]), [0, 1.0 if sy > 0 else -1.0, 0], col)
    Wt = W * 0.86
    n = max(10, int(L * Wt / sp ** 2))
    xs = rng.uniform(-L / 2, L / 2, n); ys = rng.uniform(-Wt / 2, Wt / 2, n)
    for x, y in zip(xs, ys):
        add(np.array([[x, y, zmax(x)]]), [0, 0, 1.0], roof_c)
    for sx in (-L / 2, L / 2):
        n = max(8, int(W * H / sp ** 2))
        ys = rng.uniform(-W / 2, W / 2, n); zs = rng.uniform(0, zmax(sx), n)
        pts = np.c_[np.full(n, sx), ys, zs]
        P.append(pts); N.append(np.tile([1.0 if sx > 0 else -1.0, 0, 0], (n, 1)))
        C.append(np.tile(body_lo, (n, 1)))
    for wx in (-L / 2 + 0.62, L / 2 - 0.62):
        for wy in (-W / 2 - 0.015, W / 2 + 0.015):
            n = 70
            ang = rng.uniform(0, 2 * np.pi, n); r = np.sqrt(rng.uniform(0, 1, n)) * 0.30
            pts = np.c_[np.full(n, wx) + r * np.cos(ang), np.full(n, wy), 0.33 + r * np.sin(ang)]
            P.append(pts); N.append(np.tile([0, 1.0 if wy > 0 else -1.0, 0], (n, 1)))
            C.append(np.tile(srgb('#191b1e'), (n, 1)))
    for wy in (-0.62, 0.62):
        n = 10
        P.append(np.c_[np.full(n, L / 2 + 0.006), np.full(n, wy), np.full(n, 0.62)])
        N.append(np.tile([1.0, 0, 0], (n, 1))); C.append(np.tile(np.array([1.0, 0.95, 0.8]), (n, 1)))
        n = 8
        P.append(np.c_[np.full(n, -L / 2 - 0.006), np.full(n, wy), np.full(n, 0.66)])
        N.append(np.tile([-1.0, 0, 0], (n, 1))); C.append(np.tile(np.array([0.9, 0.12, 0.08]), (n, 1)))

    P = np.vstack(P); N = np.vstack(N); C = np.vstack(C)
    P[:, 2] -= P[:, 2].min()
    lam = np.maximum(-(N @ bp.KEY_D), 0.0)[:, None]
    top = np.maximum(-(N @ bp.SGN_D), 0.0)[:, None]
    # 侧面暖光：从摊位方向（+x 一侧）来的一盏侧向光，让车身侧面有明暗结构
    SIDE = np.array([0.78, 0.10, -0.62]); SIDE /= np.linalg.norm(SIDE)
    side_lam = np.maximum(-(N @ SIDE), 0.0)[:, None]
    C = C * (0.60 + 0.52 * lam + 0.12 * top) * (0.78 + 0.42 * side_lam)
    C = C * (1.0 + 0.10 * side_lam * np.array([1.0, 0.94, 0.82])[None, :])
    C = np.clip(C, 0, 1)
    bp.write_bin(a.out, P, C, np.full(len(P), sp))
    print('wrote', a.out, len(P), 'bbox', np.round(P.min(0), 2), np.round(P.max(0), 2))


if __name__ == '__main__':
    main()
