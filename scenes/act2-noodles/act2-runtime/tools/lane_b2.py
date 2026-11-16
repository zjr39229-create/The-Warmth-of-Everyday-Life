"""B2：找摊排走向(PCA) + 其后方车道带 + 可见空隙；输出车道参数。"""
import numpy as np

UP = np.array([0.006258, -0.992137, -0.125]); UP /= np.linalg.norm(UP)
d = open('data/scene.bin', 'rb').read(); n = len(d) // 16
a = np.frombuffer(d, dtype=np.uint8).reshape(n, 16)
P = a[:, :12].view('<f4').reshape(n, 3).astype(float)
h = P @ UP
tall = h > -1.12 + 0.30
# 摊排/建筑区（玩家前方，z 2..9，x -2..12）
m = tall & (P[:, 0] > -2) & (P[:, 0] < 12) & (P[:, 2] > 2.0) & (P[:, 2] < 9.0)
Q = P[m][:, [0, 2]]
print('building points:', len(Q))
c = Q.mean(0)
u, s, vt = np.linalg.svd(Q - c, full_matrices=False)
axis = vt[0] / np.linalg.norm(vt[0])
normal = np.array([-axis[1], axis[0]])
# 法线指向远离玩家（玩家 z 小）的方向：让 normal·(building - player) > 0
player = np.array([2.7435, -0.7006])
if np.dot(normal, c - player) < 0:
    normal = -normal
proj_n = (Q - c) @ normal
print('axis', axis.round(3), 'normal', normal.round(3), 'centroid', c.round(2))
print('outermost building along normal:', round(proj_n.max(), 2))
lane_off = proj_n.max() + 1.5 + 1.7   # +1.5m 间隙 + 半宽 1.7
print('lane center offset', round(lane_off, 2), '=> lane center =', (c + normal * lane_off).round(2))
# 车道带（宽 3.4）内的 tall 点
band = tall & (np.abs((P[:, [0, 2]] - c) @ normal - lane_off) < 1.7) & (P[:, 0] > -4) & (P[:, 0] < 14) & (P[:, 2] > 0) & (P[:, 2] < 12)
print('tall points inside lane band:', int(band.sum()))
# 沿 axis 采样：每 0.5m 看车道带前后 1.5m 内有没有 tall 点（会挡车）
ss = np.arange(-6, 8, 0.5)
occ = []
for sv in ss:
    center = c + normal * lane_off + axis * sv
    d2 = np.linalg.norm(P[tall][:, [0, 2]] - center, axis=1)
    occ.append(int((d2 < 1.9).sum()))
print('沿轴的遮挡计数（每 0.5m）:')
for sv, o in zip(ss, occ):
    print(f'{sv:5.1f} {o:4d} {"#"*min(40,o//20)}')
# 找最长连续低遮挡段（<30 点）
runs = []; run = 0
for i, o in enumerate(occ):
    if o < 30:
        run += 1
    else:
        if run: runs.append((ss[i-run], ss[i-1], run*0.5)); run=0
if run: runs.append((ss[len(ss)-run], ss[-1], run*0.5))
runs.sort(key=lambda r: -r[2])
print('最长低遮挡段:', [(round(a1,1), round(b1,1), round(l,1)) for a1,b1,l in runs[:3]])
