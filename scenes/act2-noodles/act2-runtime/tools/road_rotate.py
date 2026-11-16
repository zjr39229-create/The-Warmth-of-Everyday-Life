"""旋转栅格搜索：找斜向的空闲走廊（车道候选）。θ = 0..90°，统计最长连续空闲带。"""
import numpy as np

UP = np.array([0.006258, -0.992137, -0.125]); UP /= np.linalg.norm(UP)
d = open('data/scene.bin', 'rb').read(); n = len(d) // 16
a = np.frombuffer(d, dtype=np.uint8).reshape(n, 16)
P = a[:, :12].view('<f4').reshape(n, 3).astype(float)
h = P @ UP
tall = h > -1.12 + 0.30

X0, X1, Z0, Z1, CELL = -3.0, 13.0, -3.0, 11.0, 0.25
cx, cz = (X0 + X1) / 2, (Z0 + Z1) / 2
best = []
for deg in range(0, 91, 5):
    th = np.radians(deg)
    co, si = np.cos(th), np.sin(th)
    u = (P[:, 0] - cx) * co + (P[:, 2] - cz) * si
    v = -(P[:, 0] - cx) * si + (P[:, 2] - cz) * co
    m = tall & (u > -8) & (u < 8) & (v > -8) & (v < 8)
    # 地面覆盖：只有确实有地面点的格子才算“可走”（场景外没有点的区域不能当空地）
    gmask = (h > -1.35) & (h < -0.95) & (u > -8) & (u < 8) & (v > -8) & (v < 8)
    nu = int(16 / CELL); nv = int(16 / CELL)
    iu = ((u[m] + 8) / CELL).astype(int).clip(0, nu - 1)
    iv = ((v[m] + 8) / CELL).astype(int).clip(0, nv - 1)
    grid = np.zeros((nv, nu), int)
    np.add.at(grid, (iv, iu), 1)
    giu = ((u[gmask] + 8) / CELL).astype(int).clip(0, nu - 1)
    giv = ((v[gmask] + 8) / CELL).astype(int).clip(0, nv - 1)
    ggrid = np.zeros((nv, nu), int)
    np.add.at(ggrid, (giv, giu), 1)
    # 每格：有地面点(<5 视为场景外/不可走) 且 tall 点 >30 视为障碍
    block = (grid > 30) | (ggrid < 5)
    # 每行最长连续空闲段（单位：格）
    rows = []
    for j in range(nv):
        run = bestrun = 0
        for i in range(nu):
            if block[j, i]:
                run = 0
            else:
                run += 1; bestrun = max(bestrun, run)
        rows.append(bestrun)
    # 找连续 v 行（宽度）且每行最长空闲 >= 8m
    min_len_cells = int(8.0 / CELL)
    bw = 0; bws = (-1, -1); blen = 0
    cur = 0
    for j in range(nv):
        if rows[j] >= min_len_cells:
            cur += 1
            if cur > bw:
                bw = cur; bws = (j - cur + 1, j)
                blen = min(rows[bws[0]:bws[1] + 1])
        else:
            cur = 0
    best.append((deg, bw * CELL, blen * CELL, bws, rows))
# 按宽度排序
best.sort(key=lambda t: (-t[1], -t[2]))
print(f"{'θ':>4s} {'走廊宽(m)':>9s} {'可用长(m)':>9s}  v-range(格)")
for deg, w, l, rng, rows in best[:8]:
    print(f"{deg:4d} {w:9.2f} {l:9.2f}  {rng}  (该θ最大可通行宽度)")
deg, w, l, rng, rows = best[0]
print('\n最佳:', deg, 'deg  width', round(w, 2), 'length', round(l, 2), 'vrange', rng)
print('该 θ 各行最长空闲段(m):', [round(r * CELL, 1) for r in rows[rng[0]:rng[1] + 1]])
# 该 θ 下的中心线
th = np.radians(deg)
u0 = -8.0 + (rng[0] * CELL + w / 2)
# 报告：走廊中心线在世界坐标里沿 u 方向
print('世界方向 (dx,dz) = (%.3f, %.3f)' % (np.cos(th), np.sin(th)))
print('中心线 v=', round(-8.0 + (rng[0] * CELL + w / 2), 2))
