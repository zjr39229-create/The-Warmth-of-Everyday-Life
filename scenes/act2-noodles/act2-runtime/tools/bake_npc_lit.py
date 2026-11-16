# -*- coding: utf-8 -*-
"""bake_npc_lit.py —— 用实测光照基准（light_rig_v2.json）把 OBJ 采成 16 B 点云 bin

与 act2-scene/tools/embed_model_v2.py 的区别（只改着色，采样/抽稀/格式/seed 完全一致）：
  * 光照参数**从 light_rig_v2.json 读**（运行时的唯一数据源），不再头上硬编码一份；
  * `--rig measured`（默认）= 实测 key 方向（−forward，掠射）/ 强度 1.6；
    `--rig old` = 旧烘焙用的近似（key 下倾 50°、1.55），只用于 A/B；
  * 输出前打印 tone_curve 百分位校验（道具亮度 7 分位 vs 场景目标）。

用法（在 act2-runtime/ 下）：
    python tools/bake_npc_lit.py ../act2-assets/npc/obj/npc_sit.obj \
        --out data/NPC_sit.bin --spacing 0.008 --rig measured
"""
import argparse
import json
import math
import os
import sys

import numpy as np

try:
    sys.stdout.reconfigure(encoding="utf-8")
except Exception:
    pass

HERE = os.path.dirname(os.path.abspath(__file__))
RUNTIME = os.path.dirname(HERE)
RIG_PATH = os.path.join(RUNTIME, "light_rig_v2.json")

LNLO, LNSC = math.log(0.0004), math.log(0.12 / 0.0004)


def load_rig(mode, path=RIG_PATH):
    rig = json.load(open(path, encoding="utf-8"))
    amb = np.array(rig["ambient"]["colour"], float)
    kc = np.array(rig["key"]["colour"], float)
    kd = np.array(rig["key"]["direction"], float)
    ki = float(rig["key"]["intensity"])
    sc = np.array(rig["sign"]["colour"], float)
    sd = np.array(rig["sign"]["direction"], float)
    si = float(rig["sign"]["intensity"])
    up = np.array(rig["up"], float)
    # M0：移除旧 key 分支。需要 A/B 时用 lightrig.js 的 ?rig=old，
    # 烘焙侧不再保留第二套方向。
    if mode == "old":
        raise SystemExit("bake_npc_lit: --rig old 已停用；M0 只允许 act2-look-v2")
    eye = np.array(rig["seat_eye"], float)
    tone = rig["tone_curve"]["luminance_percentiles"]
    prac = rig.get("practical", {})
    pc = np.array(prac.get("colour", [1.0, 0.72, 0.45]), float)
    pp = np.array(prac.get("position", [6.081, -0.157, 2.505]), float)
    pi = float(prac.get("intensity", 0.25))
    pf = float(prac.get("falloff_m", 4.0))
    return dict(amb=amb, kc=kc, kd=kd, ki=ki, sc=sc, sd=sd, si=si, up=up,
                eye=eye, tone=tone, mode=mode, ground=rig["ground"], raw=rig,
                pc=pc, pp=pp, pi=pi, pf=pf)


def linear_to_srgb(x):
    x = np.clip(x, 0.0, 1.0)
    return np.where(x <= 0.0031308, x * 12.92, 1.055 * np.power(x, 1 / 2.4) - 0.055)


def load_obj(path, mtl_linear=True):
    V, F, mats, vcol, cur = [], [], [], [], None
    mtllib = None
    with open(path, "r", errors="ignore") as f:
        for line in f:
            if line.startswith("v "):
                p = line.split()
                V.append([float(p[1]), float(p[2]), float(p[3])])
                vcol.append([float(p[4]), float(p[5]), float(p[6])] if len(p) >= 7 else None)
            elif line.startswith("f "):
                idx = [int(tok.split("/")[0]) - 1 for tok in line.split()[1:]]
                for k in range(1, len(idx) - 1):
                    F.append([idx[0], idx[k], idx[k + 1]])
                    mats.append(cur)
            elif line.startswith("usemtl"):
                cur = line.split(None, 1)[1].strip()
            elif line.startswith("mtllib"):
                mtllib = line.split(None, 1)[1].strip()
    cols = {}
    if mtllib:
        mp = os.path.join(os.path.dirname(os.path.abspath(path)), mtllib)
        if os.path.exists(mp):
            name = None
            for line in open(mp, errors="ignore"):
                if line.startswith("newmtl"):
                    name = line.split(None, 1)[1].strip()
                elif line.startswith("Kd") and name:
                    c = np.array([float(x) for x in line.split()[1:4]])
                    cols[name] = linear_to_srgb(c) if mtl_linear else c
    vc = None
    if vcol and all(c is not None for c in vcol):
        vc = np.array(vcol)
    return np.array(V), np.array(F), mats, cols, vc


def normals_from_faces(V, F):
    A, B, C = V[F[:, 0]], V[F[:, 1]], V[F[:, 2]]
    n = np.cross(B - A, C - A)
    ln = np.linalg.norm(n, axis=1, keepdims=True)
    return n / np.maximum(ln, 1e-12)


def sample_surface(V, F, mats, cols, vc, spacing, oversample, rng):
    A, B, C = V[F[:, 0]], V[F[:, 1]], V[F[:, 2]]
    cr = np.cross(B - A, C - A)
    area = 0.5 * np.linalg.norm(cr, axis=1)
    nrm = cr / np.maximum(np.linalg.norm(cr, axis=1, keepdims=True), 1e-12)
    keep = area > 1e-12
    A, B, C, area, nrm = A[keep], B[keep], C[keep], area[keep], nrm[keep]
    mats = [m for m, k in zip(mats, keep) if k]
    total = area.sum()
    n_target = max(1, int(total / (spacing ** 2) * oversample))
    pick = rng.choice(len(area), size=n_target, p=area / total)
    r1 = np.sqrt(rng.random(n_target))
    r2 = rng.random(n_target)
    P = ((1 - r1)[:, None] * A[pick] + (r1 * (1 - r2))[:, None] * B[pick]
         + (r1 * r2)[:, None] * C[pick])
    N = nrm[pick]
    if vc is not None:
        Pv = vc[F[keep][pick].ravel()].reshape(len(pick), 3, 3)
        Col = ((1 - r1)[:, None] * Pv[:, 0] + (r1 * (1 - r2))[:, None] * Pv[:, 1]
               + (r1 * r2)[:, None] * Pv[:, 2])
    else:
        fallback = np.array([0.72, 0.72, 0.72])
        Col = np.array([cols.get(m, fallback) for m in [mats[i] for i in pick]])
    return P, N, Col, total


def voxel_thin(P, N, C, spacing):
    q = np.floor((P - P.min(0)) / spacing).astype(np.int64)
    key = (q[:, 0] * 73856093) ^ (q[:, 1] * 19349663) ^ (q[:, 2] * 83492791)
    _, first = np.unique(key, return_index=True)
    return P[first], N[first], C[first]


def shade(P, N, C, rig, spec=0.0, spec_pow=40.0):
    """METHOD §3.1 的着色 + 可选 Blinn 高光（默认关，保持与参考一致）"""
    eye = rig["eye"]
    view = eye[None, :] - P
    view /= np.maximum(np.linalg.norm(view, axis=1, keepdims=True), 1e-9)
    lam = np.maximum(-(N @ rig["kd"]), 0)[:, None]
    top = np.maximum(-(N @ rig["sd"]), 0)[:, None]
    rim = np.power(1.0 - np.maximum((N * view).sum(1), 0.0), 3.0)[:, None] * 0.35
    # 灶台 practical：点光 + 平方衰减，只补脸/桌沿，不压平场景
    lv = rig["pp"][None, :] - P
    pdist = np.maximum(np.linalg.norm(lv, axis=1), 1e-6)
    pdir = lv / pdist[:, None]
    plam = np.maximum((N * pdir).sum(1), 0.0)[:, None]
    patten = 1.0 / (1.0 + (pdist / max(rig["pf"], 1e-6)) ** 2)
    practical = rig["pc"][None, :] * rig["pi"] * plam * patten[:, None]
    lit = (rig["amb"][None, :]
           + rig["kc"][None, :] * lam * rig["ki"]
           + rig["sc"][None, :] * top * rig["si"]
           + rig["sc"][None, :] * rim
           + practical)
    out = C * lit
    if spec > 0:
        h = (-rig["kd"])[None, :] + view
        h /= np.maximum(np.linalg.norm(h, axis=1, keepdims=True), 1e-9)
        s = np.power(np.maximum((N * h).sum(1), 0.0), spec_pow)[:, None]
        out = out + (rig["kc"] * 1.15 + 0.25)[None, :] * s * spec
    return np.clip(out, 0.0, 1.0)


def write_bin(path, P, C, size):
    t = (math.log(size) - math.log(0.0004)) / (math.log(0.12) - math.log(0.0004))
    sb = np.clip(np.rint(t * 254) + 1, 1, 255).astype(np.uint8)
    rec = np.empty(len(P), dtype=np.dtype([("xyz", "<f4", 3), ("rgb", "u1", 3), ("s", "u1")]))
    rec["xyz"] = P.astype(np.float32)
    rec["rgb"] = (np.clip(C, 0, 1) * 255).astype(np.uint8)
    rec["s"] = sb
    open(path, "wb").write(rec.tobytes())


def tone_check(C, targets, label=""):
    """最终亮度分布 vs 场景 tone_curve 目标（7 百分位）"""
    lum = C @ np.array([0.2126, 0.7152, 0.0722])
    ps = np.percentile(lum, [100 / 7 * (i + 1) for i in range(6)] + [99.8])
    print(f"  tone[{label}] 7 分位 = {np.round(ps, 3).tolist()}")
    print(f"  tone 目标       = {[round(float(v), 3) for v in targets]}")
    rel = np.array(ps) / np.maximum(np.array(targets, dtype=float), 1e-4)
    print(f"  比值            = {np.round(rel, 2).tolist()}")
    bad = np.abs(rel - 1) > 0.15
    if bad.any():
        print(f"  ⚠️ 有 {int(bad.sum())} 档偏差 >15%（>15% 才考虑插 LUT）")
    return ps


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("model")
    ap.add_argument("--out", required=True)
    ap.add_argument("--spacing", type=float, default=0.008)
    ap.add_argument("--size", type=float, default=None)
    ap.add_argument("--rig", default="measured", choices=["measured", "old"])
    ap.add_argument("--rig-file", default=RIG_PATH)
    ap.add_argument("--no-shade", action="store_true")
    ap.add_argument("--spec", type=float, default=0.0)
    ap.add_argument("--oversample", type=float, default=2.5)
    ap.add_argument("--seed", type=int, default=39229)
    ap.add_argument("--report", default=None)
    a = ap.parse_args()

    rig = load_rig(a.rig, a.rig_file)
    print(f"RIG {rig['mode']}: keyDir={np.round(rig['kd'], 4).tolist()} keyI={rig['ki']} "
          f"| dot(key,up)={float(rig['kd'] @ rig['up']):+.6f}")
    rng = np.random.default_rng(a.seed)
    V, F, mats, cols, vc = load_obj(a.model)
    P, N, C, area = sample_surface(V, F, mats, cols, vc, a.spacing, a.oversample, rng)
    n0 = len(P)
    P, N, C = voxel_thin(P, N, C, a.spacing)
    print(f"  {a.model}: {len(P):,} pts (raw {n0:,})  面积 {area:.3f} m2  间距 {a.spacing*1000:.1f} mm")
    if not a.no_shade:
        C = shade(P, N, C, rig, spec=a.spec)
    ps = tone_check(C, rig["tone"], a.rig)
    write_bin(a.out, P, C, a.size or a.spacing)
    mb = os.path.getsize(a.out) / 1e6
    print(f"  wrote {a.out}: {len(P):,} pts, {mb:.2f} MB, mean rgb "
          f"{np.round(C.mean(0) * 255, 0).astype(int).tolist()}")
    if a.report:
        json.dump({"model": a.model, "rig": rig["mode"], "points": int(len(P)),
                   "spacing": a.spacing, "key_dir": rig["kd"].tolist(),
                   "key_intensity": rig["ki"], "tone_percentiles": ps.tolist(),
                   "tone_targets": rig["tone"],
                   "mean_rgb": (C.mean(0) * 255).round(1).tolist()},
                  open(a.report, "w", encoding="utf-8"), ensure_ascii=False, indent=2)
        print("  report →", a.report)


if __name__ == "__main__":
    main()
