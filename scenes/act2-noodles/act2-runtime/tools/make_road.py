"""背街车道（A 方案）：深色路面带 + 路缘，本地坐标（x 沿车道、y 横向、z 上，原点车道中心）。"""
import numpy as np
import bake_props_lit as bp

rng = np.random.default_rng(7)
L, W, SP = 16.0, 3.4, 0.055
P, C = [], []
# 路面
n = int(L * W / SP ** 2)
x = rng.uniform(-L / 2, L / 2, n); y = rng.uniform(-W / 2, W / 2, n)
col = np.tile(np.array([0.045, 0.047, 0.050]), (n, 1))
# 轻微脏污/反光颗粒
col += rng.normal(0, 0.012, (n, 3))
P.append(np.c_[x, y, np.zeros(n)]); C.append(np.clip(col, 0, 1))
# 路缘（两侧各 0.12m 亮一档）
for sy in (-W / 2 - 0.06, W / 2 + 0.06):
    n2 = int(L * 0.12 / SP ** 2)
    x2 = rng.uniform(-L / 2, L / 2, n2); y2 = sy + rng.uniform(-0.06, 0.06, n2)
    P.append(np.c_[x2, y2, np.zeros(n2)])
    C.append(np.tile(np.array([0.30, 0.29, 0.27]), (n2, 1)))
P = np.vstack(P); C = np.vstack(C)
bp.write_bin('data/prop_road.bin', P, C, np.full(len(P), SP))
print('wrote data/prop_road.bin', len(P))
