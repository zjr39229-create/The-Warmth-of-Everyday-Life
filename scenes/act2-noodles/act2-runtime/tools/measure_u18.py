"""U18 量化测量 v2：处理本地/世界两种 bin；含面条 4 部件；点径一致性 + 密度均匀性。"""
import json
import math
import os
import numpy as np

EYE = np.array([2.7435, 0.1755, -0.7006])
UP = np.array([0.006258, -0.992137, -0.125]); UP /= np.linalg.norm(UP)
FWD = np.array([math.sin(math.radians(50.6)) * math.cos(math.radians(-48)),
                -math.sin(math.radians(-48)),
                math.cos(math.radians(50.6)) * math.cos(math.radians(-48))])
FWD /= np.linalg.norm(FWD)
FOCAL = 772.0


def load_bin(path):
    d = open(path, 'rb').read()
    n = len(d) // 16
    a = np.frombuffer(d, dtype=np.uint8).reshape(n, 16)
    P = a[:, :12].view('<f4').reshape(n, 3).astype(float)
    spacing = np.exp(-7.824046 + (a[:, 15].astype(float) / 255.0) * 5.703782)
    return P, spacing


def local_to_world(P, at, yaw):
    a = math.radians(yaw)
    f = np.array([math.sin(a), 0.0, math.cos(a)])
    f -= UP * f.dot(UP); f /= np.linalg.norm(f)
    r = np.cross(UP, f); r /= np.linalg.norm(r)
    return np.array(at) + P[:, 0:1] * r + P[:, 1:2] * (-f) + P[:, 2:3] * UP


def measure(label, path, at, yaw, dot_ratio, dot_px, world=False):
    P, spacing = load_bin(path)
    if not world and np.linalg.norm(P.mean(0)) > 1.5:
        world = True
    Pw = P if world else local_to_world(P, at, yaw)
    s_med = float(np.median(spacing))
    z = float(np.median((Pw - EYE) @ FWD))
    sPx = FOCAL * s_med / max(z, 0.1)
    if dot_ratio:
        cap = dot_ratio * sPx
    else:
        cap = dot_px if dot_px else 9.0
    ps = min(max(FOCAL * s_med * 3.0 / max(z, 0.1), sPx * 1.1), cap)
    vox = np.floor(P / (4 * s_med)).astype(int)
    uniq, cnt = np.unique(vox, axis=0, return_counts=True)
    cv = float(cnt.std() / max(cnt.mean(), 1e-9)) if len(cnt) > 3 else 0.0
    return dict(prop=label, spacing_mm=round(s_med * 1000, 2), sPx=round(sPx, 2),
                ps=round(ps, 2), cv=round(cv, 3), z=round(z, 2), n=int(len(P)))


def main():
    props = {p['id']: p for p in json.load(open('props.json', encoding='utf-8'))['props']}
    rows = []
    # 面条（本地，yaw=180，围绕碗位置）
    noodles = json.load(open('noodles.json', encoding='utf-8'))
    bowl_at = [3.064, 0.73, -0.362]
    st = noodles['states'][0]['parts']
    for part, path in [('noodles_S0_Noodles', st['Noodles']), ('noodles_S0_Broth', st['Broth'])]:
        rows.append(measure(part, path.replace('./', ''), bowl_at, 180.0, 1.3, noodles.get('dotPx', 5)))
    rows.append(measure('tissue', props['TISSUE']['bin'].replace('./', ''), props['TISSUE']['at'], props['TISSUE'].get('yaw', 18), props['TISSUE'].get('dotRatio'), 9))
    rows.append(measure('powerbank', props['PWR']['bin'].replace('./', ''), props['PWR']['at'], props['PWR'].get('yaw', 44.5), props['PWR'].get('dotRatio'), 7))
    rows.append(measure('phone', props['PHN']['bin'].replace('./', ''), props['PHN']['at'], props['PHN'].get('yaw', 44.5), props['PHN'].get('dotRatio'), 9))
    rows.append(measure('bowl', props['B01']['bin'].replace('./', ''), props['B01'].get('at', [0, 0, 0]), 44.5, props['B01'].get('dotRatio', 1.3), 9))
    med = float(np.median([r['ps'] for r in rows]))
    for r in rows:
        r['ratio'] = round(r['ps'] / med, 2)
    print(f"{'prop':22s} {'spacing':>8s} {'sPx':>6s} {'ps':>6s} {'ps/med':>7s} {'CV':>6s} {'z':>5s}")
    for r in rows:
        print(f"{r['prop']:22s} {r['spacing_mm']:8.2f} {r['sPx']:6.2f} {r['ps']:6.2f} {r['ratio']:7.2f} {r['cv']:6.2f} {r['z']:5.2f}")
    print('max ratio spread:', round(max(r['ratio'] for r in rows) / min(r['ratio'] for r in rows), 2), 'x')
    os.makedirs('shots/u18', exist_ok=True)
    json.dump(rows, open('shots/u18/measure.json', 'w'), ensure_ascii=False, indent=1)


if __name__ == '__main__':
    main()
