"""料碟：小瓷碟（浅碟）+ 辣椒红/葱花绿的颗粒堆，16B bin（本地 Z 上、原点在碟底中心）。"""
import argparse
import numpy as np

import bake_props_lit as bp

UP = np.array([0.0, 0.0, 1.0])


def srgb(hexs):
    h = hexs.lstrip('#')
    return np.array([int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--spacing', type=float, default=0.0011)
    ap.add_argument('--out', default='data/prop_saucer.bin')
    a = ap.parse_args()
    rng = np.random.default_rng(77)
    R, H = 0.0525, 0.016

    def dish_surface(n):
        # 浅碟：内凹面 z = H - (H*0.55) * (r/R)^2，碟沿一圈翻边
        r = np.sqrt(rng.uniform(0, 1, n)) * R
        th = rng.uniform(0, 2 * np.pi, n)
        x, y = r * np.cos(th), r * np.sin(th)
        z = H - (H * 0.55) * (r / R) ** 2
        dzdr = -2 * H * 0.55 * r / R ** 2
        nx = dzdr * np.cos(th); ny = dzdr * np.sin(th)
        N = np.c_[nx, ny, np.ones(n)]
        N /= np.linalg.norm(N, axis=1, keepdims=True)
        rim = r > R * 0.93
        z[rim] = H + 0.004 * (r[rim] - R * 0.93) / (R * 0.07)
        return np.c_[x, y, z], N

    def rim_surface(n):
        th = rng.uniform(0, 2 * np.pi, n)
        rr = R * (1.0 + rng.uniform(0, 0.06, n))
        z = H + rng.uniform(0, 0.005, n)
        x, y = rr * np.cos(th), rr * np.sin(th)
        N = np.c_[np.cos(th), np.sin(th), np.zeros(n)]
        return np.c_[x, y, z], N

    n1 = int(0.0042 / a.spacing ** 2)
    P1, N1 = dish_surface(n1)
    n2 = int(0.0020 / a.spacing ** 2)
    P2, N2 = rim_surface(n2)
    P = np.vstack([P1, P2]); N = np.vstack([N1, N2])
    alb = np.tile(srgb('#1a1918'), (len(P), 1))
    alb[len(P1):] = srgb('#141312')

    # 料堆：辣椒红 / 葱花绿小颗粒，堆在碟中央
    m = int(0.0016 / a.spacing ** 2)
    r = np.sqrt(rng.uniform(0, 1, m)) * R * 0.62
    th = rng.uniform(0, 2 * np.pi, m)
    x, y = r * np.cos(th), r * np.sin(th)
    z = H - (H * 0.55) * (r / R) ** 2 + 0.0012 + rng.uniform(0, 0.002, m)
    Pc = np.c_[x, y, z]
    Nc = np.tile([0, 0, 1.0], (m, 1))
    spicy = rng.uniform(0, 1, m) < 0.62
    Cc = np.tile(srgb('#7a1c12'), (m, 1))
    Cc[spicy] = srgb('#e04a22')
    Cc[~spicy] = srgb('#5fae3a')
    P = np.vstack([P, Pc]); N = np.vstack([N, Nc]); alb = np.vstack([alb, Cc])
    P[:, 2] -= P[:, 2].min()

    lam = np.maximum(-(N @ bp.KEY_D), 0.0)[:, None]
    topw = np.maximum(-(N @ bp.SGN_D), 0.0)[:, None]
    # v2 环境光照（局部环境 SH + 软肩），与 bake_local_lit 同一条路径
    from v2_shade import relight
    C = relight(P, N, alb, "SAUCER", base_scale=0.5)
    bp.write_bin(a.out, P, C, np.full(len(P), a.spacing))
    print('wrote', a.out, len(P))


if __name__ == '__main__':
    main()
