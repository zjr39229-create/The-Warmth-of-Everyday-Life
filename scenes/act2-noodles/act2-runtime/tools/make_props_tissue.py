"""抽纸盒：程序化点云（中号纸巾盒 + 抽出来的一角纸），16B bin。
坐标与 C_powerbank.bin 同约定：本地 Z 上、原点在底面中心。
"""
import argparse, os
import numpy as np

import bake_props_lit as bp

UP = np.array([0.0, 0.0, 1.0])


def srgb(hexs):
    h = hexs.lstrip('#')
    return np.array([int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)])


def box_surface(W, D, H, spacing, rng):
    """在盒子的 5 个外表面（顶+4侧）均匀采样，返回 P,N。"""
    Ps, Ns = [], []
    # 顶面
    n = max(2, int(round(W * D / spacing ** 2)))
    xs = rng.uniform(-W / 2, W / 2, n); ys = rng.uniform(-D / 2, D / 2, n)
    Ps.append(np.c_[xs, ys, np.full(n, H)]); Ns.append(np.tile([0, 0, 1.0], (n, 1)))
    # 4 侧
    for (ax, sgn, span0, span1, norm) in [
        (1, 1, W, H, [0, 1.0, 0]), (1, -1, W, H, [0, -1.0, 0]),
        (0, 1, D, H, [1.0, 0, 0]), (0, -1, D, H, [-1.0, 0, 0]),
    ]:
        n = max(2, int(round(span0 * span1 / spacing ** 2)))
        a = rng.uniform(-span0 / 2, span0 / 2, n); z = rng.uniform(0, span1, n)
        if ax == 1:
            P = np.c_[np.full(n, sgn * W / 2), a, z]
        else:
            P = np.c_[a, np.full(n, sgn * D / 2), z]
        Ps.append(P); Ns.append(np.tile(norm, (n, 1)))
    return np.vstack(Ps), np.vstack(Ns)


def paper_sheet(W, D, H, spacing, rng):
    """从顶部槽口抽出来的一角纸：微弯的小片。"""
    n = max(50, int(round(0.10 * 0.06 / spacing ** 2)))
    u = rng.uniform(-0.5, 0.5, n); v = rng.uniform(0, 1.0, n)
    x = u * 0.05
    y = v * 0.055 - 0.012 + 0.004 * np.sin(u * 6.0)
    z = H + 0.010 + v * 0.028 + 0.004 * np.cos(u * 5.0)
    P = np.c_[x, y, z]
    # 法线朝上偏前
    N = np.tile([0.0, -0.25, 1.0], (n, 1)); N /= np.linalg.norm(N, axis=1, keepdims=True)
    return P, N


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--spacing', type=float, default=0.0012)
    ap.add_argument('--out', default='data/prop_tissue.bin')
    a = ap.parse_args()
    rng = np.random.default_rng(2027)
    W, D, H = 0.13, 0.085, 0.045
    P, N = box_surface(W, D, H, a.spacing, rng)
    P2, N2 = paper_sheet(W, D, H, a.spacing * 1.1, rng)
    P = np.vstack([P, P2]); N = np.vstack([N, N2])
    # 深色牛皮纸盒身 + 亮白纸角（和桌面拉开明度差，靠明暗结构读形状）
    alb = np.tile(srgb('#3f3a33'), (len(P), 1))
    top = N[:, 2] > 0.5
    alb[top] = srgb('#4c463d')
    alb[len(P) - len(P2):] = srgb('#f7f4ea')
    # 槽口：顶面中心一条窄带压暗
    slot = top & (np.abs(P[:, 0]) < 0.05) & (np.abs(P[:, 1]) < 0.008) & (P[:, 2] > H - 1e-6)
    alb[slot] = srgb('#141210')
    # 顶面/侧面交界压暗一档，形成棱线
    edge = (np.abs(np.abs(P[:, 0]) - W / 2) < 0.004) | (np.abs(np.abs(P[:, 1]) - D / 2) < 0.004)
    alb[edge] *= 0.55
    lam = np.maximum(-(N @ bp.KEY_D), 0.0)[:, None]
    topw = np.maximum(-(N @ bp.SGN_D), 0.0)[:, None]
    # v2 环境光照（局部环境 SH + 软肩），与 bake_local_lit 同一条路径
    from v2_shade import relight
    C = relight(P, N, alb, "TISSUE", base_scale=0.6)
    bp.write_bin(a.out, P, C, np.full(len(P), a.spacing))
    print('wrote', a.out, len(P), 'bbox', np.round(P.min(0), 4), np.round(P.max(0), 4))


if __name__ == '__main__':
    main()
