"""B2b：地面距离场找车道路径（净空 ≥0.9m 的连续中心线）+ 俯视图 + 可见性。"""
import json
import numpy as np
from PIL import Image, ImageDraw

UP = np.array([0.006258, -0.992137, -0.125]); UP /= np.linalg.norm(UP)
d = open('data/scene.bin', 'rb').read(); n = len(d) // 16
a = np.frombuffer(d, dtype=np.uint8).reshape(n, 16)
P = a[:, :12].view('<f4').reshape(n, 3).astype(float)
h = P @ UP

X0, X1, Z0, Z1, CELL = -4.0, 14.0, -4.0, 12.0, 0.25
nx = int((X1 - X0) / CELL); nz = int((Z1 - Z0) / CELL)
GX = X0 + (np.arange(nx) + .5) * CELL
GZ = Z0 + (np.arange(nz) + .5) * CELL

tall = h > -1.12 + 0.30
ix = ((P[tall, 0] - X0) / CELL).astype(int); iz = ((P[tall, 2] - Z0) / CELL).astype(int)
ok = (ix >= 0) & (ix < nx) & (iz >= 0) & (iz < nz)
obs = np.zeros((nz, nx), bool)
np.add.at(obs, (iz[ok], ix[ok]), True)
# 障碍膨胀 1 格（点云稀疏，防止从缝隙钻过）
obs_d = obs.copy()
for dz2 in (-1, 0, 1):
    for dx2 in (-1, 0, 1):
        obs_d |= np.roll(np.roll(obs, dz2, 0), dx2, 1)

INF = 1e6
dist = np.where(obs_d, 0.0, INF)
# 两遍 chamfer 距离变换
w1, w2 = 1.0, 1.41421356
for _ in range(2):
    for z in range(nz):
        for x in range(nx):
            if dist[z, x] == 0: continue
            m = dist[z, x]
            for dz2, dx2, w in [(-1, 0, w1), (0, -1, w1), (-1, -1, w2), (-1, 1, w2)]:
                z2, x2 = z + dz2, x + dx2
                if 0 <= z2 < nz and 0 <= x2 < nx:
                    m = min(m, dist[z2, x2] + w)
            dist[z, x] = m
for z in range(nz - 1, -1, -1):
    for x in range(nx - 1, -1, -1):
        if dist[z, x] == 0: continue
        m = dist[z, x]
        for dz2, dx2, w in [(1, 0, w1), (0, 1, w1), (1, 1, w2), (1, -1, w2)]:
            z2, x2 = z + dz2, x + dx2
            if 0 <= z2 < nz and 0 <= x2 < nx:
                m = min(m, dist[z2, x2] + w)
        dist[z, x] = m
clear = dist * CELL

# 净空 >=0.9m 的可行驶格
drv = clear >= 0.9
# 最大连通域（4 邻域）
lab = np.zeros((nz, nx), int); cur = 0; best = (0, None)
from collections import deque
for z in range(nz):
    for x in range(nx):
        if drv[z, x] and lab[z, x] == 0:
            cur += 1; q = deque([(z, x)]); lab[z, x] = cur; cnt = 0; cells = []
            while q:
                zc, xc = q.popleft(); cnt += 1; cells.append((zc, xc))
                for dz2, dx2 in ((1,0),(-1,0),(0,1),(0,-1)):
                    z2, x2 = zc+dz2, xc+dx2
                    if 0 <= z2 < nz and 0 <= x2 < nx and drv[z2, x2] and lab[z2, x2] == 0:
                        lab[z2, x2] = cur; q.append((z2, x2))
            if cnt > best[0]: best = (cnt, cells)
print('drivable cells:', int(drv.sum()), 'largest component cells:', best[0])
cells = best[1]
zs = np.array([c[0] for c in cells]); xs = np.array([c[1] for c in cells])
print('component bbox x[%.1f,%.1f] z[%.1f,%.1f]' % (GX[xs.min()], GX[xs.max()], GZ[zs.min()], GZ[zs.max()]))

# 用 BFS 在连通域里找从 x 最小到 x 最大的最短路（走格子中心）
start = cells[int(np.argmin(xs))]; goal = cells[int(np.argmax(xs))]
prev = {}; q = deque([start]); seen = {start}
while q:
    curc = q.popleft()
    if curc == goal: break
    zc, xc = curc
    for dz2, dx2 in ((1,0),(-1,0),(0,1),(0,-1)):
        nb = (zc+dz2, xc+dx2)
        if nb in seen: continue
        if 0 <= nb[0] < nz and 0 <= nb[1] < nx and drv[nb[0], nb[1]] and lab[nb] == lab[start]:
            seen.add(nb); prev[nb] = curc; q.append(nb)
path = []
if goal in seen:
    c2 = goal
    while c2 != start:
        path.append(c2); c2 = prev[c2]
    path.append(start); path.reverse()
print('path cells:', len(path))
pts = np.array([[GX[x], GZ[z]] for z, x in path])
# 平滑
if len(pts) > 5:
    k = 5
    sm = pts.copy()
    for i in range(len(pts)):
        a0 = max(0, i - k // 2); a1 = min(len(pts), i + k // 2 + 1)
        sm[i] = pts[a0:a1].mean(0)
    pts = sm
clr = [clear[z, x] for z, x in path]
print('path length %.1fm  min clearance %.2fm  mean %.2fm' % (
    float(np.sum(np.linalg.norm(np.diff(pts, axis=0), axis=1))), min(clr), float(np.mean(clr))))
print('start', pts[0].round(2), 'end', pts[-1].round(2))
# 记录几个采样点供运行时使用
idx = np.linspace(0, len(pts) - 1, 9).astype(int)
print('path samples:', [[round(float(a2), 2), round(float(b2), 2)] for a2, b2 in pts[idx]])

# 俯视图：净空热图 + 路径
SC = 28
img = Image.new('RGB', (nx * SC, nz * SC), (30, 30, 32)); dr = ImageDraw.Draw(img)
for z in range(nz):
    for x in range(nx):
        cval = min(clear[z, x], 2.0) / 2.0
        col = (int(20 + 100 * cval), int(30 + 150 * cval), int(30 + 110 * cval))
        dr.rectangle([x*SC, (nz-1-z)*SC, (x+1)*SC, (nz-z)*SC], fill=col)
pp = [((x - X0)/CELL*SC, (nz - (z - Z0)/CELL)*SC) for x, z in pts]
if len(pp) > 1: dr.line(pp, fill=(255, 210, 60), width=4)
for wx, wz, col, lab in [(2.7435, -0.7006, (255, 80, 80), 'player'), (3.06, -0.36, (80, 255, 120), 'table'), (6.2, 1.4, (255, 160, 40), 'stall')]:
    px = (wx - X0)/CELL*SC; py = (nz - (wz - Z0)/CELL)*SC
    dr.ellipse([px-7, py-7, px+7, py+7], outline=col, width=2); dr.text((px+9, py-5), lab, fill=col)
dr.text((8, 8), 'clearance heatmap + vehicle centerline (yellow)', fill=(230,230,230))
img.save('shots/u17/lane-distancefield.png')
json.dump({'path': pts.tolist(), 'min_clearance': float(min(clr)), 'length': float(np.sum(np.linalg.norm(np.diff(pts, axis=0), axis=1)))},
          open('shots/u17/lane-path.json', 'w'), ensure_ascii=False, indent=1)
print('saved shots/u17/lane-distancefield.png')
