# -*- coding: utf-8 -*-
"""bake_local_lit.py —— 按道具**自身位置**取局部环境再烘（P1b）

为什么：`light_rig_v2.json` 的 ambient 是"远离店面的暗部地面"的**全局**拟合值；
NPC/道具分布在灯箱旁、摊前、街上，局部光环境差很多。用全局值 → 物体比邻居暗/亮 3–4×
→ "贴上去"。本工具对每件道具：在它自己的世界位置从 scene.bin 投 equirect 环境图 →
SH 漫反射 + 环境镜面，再叠加 rig 的主光/补光（与 bake_props_lit 对桌面同一套）。

局部环境取不到时（点太少）自动回退到全局 rig（--fallback global）。

用法（在 act2-runtime/ 下）：
    python tools/bake_local_lit.py --obj ../act2-assets/npc/obj/npc_sit.obj \
        --bin data/NPC_sit.bin --at 3.712,0.858,2.326 --yaw 150 --spacing 0.008 \
        --out .tmp/light/NPC_sit_local.bin
"""
import argparse
import json
import os
import sys
from types import SimpleNamespace

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
RT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
import bake_props_lit as bp   # noqa: E402  复用环境图/SH/着色

REC = np.dtype([("xyz", "<f4", 3), ("rgb", "u1", 3), ("s", "u1")])
# 运行时受光版（--lit）：20 字节/点。
#   rgb 存**反照率**而不是烘焙色；第 17/18 字节是八面体压缩的模型空间法线（u8×2），
#   19/20 字节补齐。着色器里 decode 成单位向量，跟着蒙皮矩阵旋转，再做 N·L。
# 为什么是 20 而不是 16+2=18：4 字节对齐，属性指针步长好写（stride=20）。
REC_LIT = np.dtype([("xyz", "<f4", 3), ("rgb", "u1", 3), ("s", "u1"),
                    ("nrm", "u1", 2), ("pad", "u1", 2)])
LUM = np.array([0.2126, 0.7152, 0.0722])
UP = bp.UP

# —— 唯一光照基准：runtime/light_rig_v2.json（经 tools/act2_rig.py）
sys.path.insert(0, HERE)
import act2_rig  # noqa: E402

AMB = act2_rig.AMB
KEY_C = act2_rig.KEY_C
KEY_D = act2_rig.KEY_D
KEY_I = act2_rig.KEY_I
SGN_C = act2_rig.SGN_C
SGN_D = act2_rig.SGN_D
SGN_I = act2_rig.SGN_I


def basis_from_yaw(yaw_deg):
    a = np.radians(yaw_deg)
    f = np.array([np.sin(a), 0.0, np.cos(a)])
    f = f - UP * (f @ UP)
    f /= np.linalg.norm(f)
    r = np.cross(UP, f)
    r /= np.linalg.norm(r)
    return r, f


def to_world(P, at, yaw):
    r, f = basis_from_yaw(yaw)
    return np.asarray(at, float)[None, :] + P[:, :1] * r + P[:, 1:2] * (-f) + P[:, 2:3] * UP


def to_local(W, at, yaw):
    r, f = basis_from_yaw(yaw)
    d = W - np.asarray(at, float)[None, :]
    return np.stack([d @ r, d @ (-f), d @ UP], axis=1)


def occluded_mask(W, N, scene_paths, r0=0.9, r1=1.6, emissive=0.85):
    """粗遮挡：沿法线方向 r0..r1 内是否有场景点 → 这些方向被挡（用于压暗凹陷区）

    旧实现直接把 (4000, 1.35M, 3) 的差值一次性展开，会申请 121 GiB 内存。
    这里改用体素哈希 + 27 邻域查找：场景只建一次网格，查询逐点扫邻域。
    """
    S = None
    for p in scene_paths:
        if not os.path.exists(p):
            continue
        a = np.fromfile(p, dtype=REC)
        Sp = a["xyz"].astype(np.float64)
        S = Sp if S is None else np.vstack([S, Sp])
    if S is None:
        return np.zeros(len(W))

    cell = max(float(r1), 0.5)
    keys = np.floor(S / cell).astype(np.int64)
    lo = keys.min(axis=0)
    dims = keys.max(axis=0) - lo + 1
    key = ((keys[:, 0] - lo[0]) * dims[1] + (keys[:, 1] - lo[1])) * dims[2] + (keys[:, 2] - lo[2])
    order = np.argsort(key, kind="mergesort")
    S = S[order]
    key = key[order]
    uniq, start = np.unique(key, return_index=True)
    end = np.r_[start[1:], len(key)]

    q = W + N * r0
    qk = np.floor(q / cell).astype(np.int64) - lo
    thr2 = (float(r1) - float(r0)) ** 2
    occ = np.zeros(len(W), dtype=float)
    for i in range(len(q)):
        x, y, z = int(qk[i, 0]), int(qk[i, 1]), int(qk[i, 2])
        hit = False
        for dx in (-1, 0, 1):
            xx = x + dx
            if xx < 0 or xx >= dims[0]:
                continue
            for dy in (-1, 0, 1):
                yy = y + dy
                if yy < 0 or yy >= dims[1]:
                    continue
                for dz in (-1, 0, 1):
                    zz = z + dz
                    if zz < 0 or zz >= dims[2]:
                        continue
                    k = (xx * dims[1] + yy) * dims[2] + zz
                    pos = int(np.searchsorted(uniq, k))
                    if pos >= len(uniq) or uniq[pos] != k:
                        continue
                    seg = S[start[pos]:end[pos]]
                    if len(seg) and np.min(np.sum((seg - q[i]) ** 2, axis=1)) < thr2:
                        hit = True
                        break
                if hit:
                    break
            if hit:
                break
        occ[i] = 1.0 if hit else 0.0
    return occ


def shade_local(Pw, Nw, C, L, env_spec, frame, base_scale=1.0, env_diffuse=1.0,
                refl_gain=0.15, env_spec_gain=0.3, ambient_mode="local",
                highlight_knee=0.0):
    """道具着色：全局 rig 的方向光 + rig 的 ambient + **局部环境 SH 漫反射** + 弱环境镜面。

    与 bake_props_lit.shade 的差别（桌面专用项不适用于人/小道具）：
      * 没有 under-AO（桌面背面 0.45 压暗），没有桌面纹理/法线扰动、没有边缘压暗；
      * refl_gain / env_spec 默认很低（布料/塑料都不是镜子），避免过曝灯箱在道具上烧出白斑。
    """
    eye = np.asarray(bp.EYE_BAKE)
    view = eye[None, :] - Pw
    view /= np.maximum(np.linalg.norm(view, axis=1, keepdims=True), 1e-9)
    lam = np.maximum(-(Nw @ KEY_D), 0)[:, None]
    top = np.maximum(-(Nw @ SGN_D), 0)[:, None]
    rim = np.power(1.0 - np.maximum((Nw * view).sum(1), 0.0), 3.0)[:, None] * 0.35
    E = bp.irradiance_from_sh(L, Nw) * env_diffuse
    if ambient_mode == "local":      # 用局部环境**替代**全局 ambient（物理正确）
        amb = E
    elif ambient_mode == "sum":      # 全局 + 局部（双计，bake_props_lit 对桌面的做法）
        amb = AMB[None, :] + E
    else:                            # global：不用局部环境（旧行为）
        amb = AMB[None, :]
    base = (amb + KEY_C[None, :] * lam * KEY_I
            + SGN_C[None, :] * top * SGN_I + SGN_C[None, :] * rim
            + act2_rig.practical_term(Pw, Nw)) * base_scale
    R = view - 2.0 * (view * Nw).sum(1)[:, None] * Nw
    R /= np.maximum(np.linalg.norm(R, axis=1, keepdims=True), 1e-9)
    refl = bp.sample_env(env_spec, R, *frame) * env_spec_gain
    ndv = np.clip((Nw * view).sum(1), 0, 1)[:, None]
    sheen = refl * refl_gain * (0.55 + 0.45 * np.power(1.0 - ndv, 3))
    out = C * base + sheen
    if highlight_knee > 0.0:         # 高光软肩：压掉点云过曝白斑（不改变暗部）
        k = highlight_knee
        over = np.maximum(out - k, 0.0) / max(1.0 - k, 1e-6)
        out = np.where(out > k, k + (1.0 - k) * (1.0 - np.exp(-over)), out)
    return np.clip(out, 0.0, 1.0)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--obj", required=True)
    ap.add_argument("--bin", default=None, help="原 bin（只用于命名/对比，不参与计算）")
    ap.add_argument("--at", required=True, help="世界坐标 x,y,z（props.json 的 at）")
    ap.add_argument("--yaw", type=float, default=0.0)
    ap.add_argument("--spacing", type=float, default=0.008)
    ap.add_argument("--size", type=float, default=None)
    ap.add_argument("--env-diffuse", type=float, default=0.85)
    ap.add_argument("--base-scale", type=float, default=0.92)
    ap.add_argument("--refl-gain", type=float, default=1.2)
    ap.add_argument("--env-spec", type=float, default=0.6)
    ap.add_argument("--occlusion", type=float, default=0.0,
                    help="凹陷压暗强度（0=关；NPC 建议 0.10–0.20）")
    ap.add_argument("--ambient-mode", default="local", choices=["local", "sum", "global"])
    ap.add_argument("--highlight-knee", type=float, default=0.0,
                    help="高光软肩膝点（0=关；0.85–0.9 可压掉过曝白斑）")
    ap.add_argument("--shoulder", type=float, default=0.0,
                    help="统一软肩 v'=1-exp(-k·v)，建议 1.2，0=关。"
                         "用于消除烘焙硬裁（clip 到 1.0）产生的死白块")
    ap.add_argument("--space", default="local", choices=["local", "world"],
                    help="local=输入是局部坐标（按 at/yaw 变换）；"
                         "world=输入已是世界坐标（重烘 B01 这类世界烘死的资产）")
    # 反照率染色：只对 --lit 生效。用途：同一份 OBJ 要出不同配色的孪生资产时
    # （比如绿桌/白桌），不必回头改 OBJ 的顶点色 —— 乘一组通道系数就行。
    ap.add_argument("--albedo-mul", default="1,1,1",
                    help="反照率通道系数 r,g,b（默认 1,1,1）")
    # 逐点 rough/metal：写进 20 B 记录里那两个 pad 字节，渲染时按它调制"环境镜面"强弱。
    # 不给就写 0（= 未设置），老资产渲染逐字节不变。
    ap.add_argument("--rough", type=float, default=None,
                    help="逐点 roughness（0..1）：0.78 = 喷塑哑光，0.34 = 铬/金属感")
    ap.add_argument("--metal", type=float, default=None,
                    help="逐点 metalness（0..1）：0 = 塑料/漆面，1 = 金属")
    ap.add_argument("--fallback", default="global", choices=["global"])
    ap.add_argument("--out", required=True)
    ap.add_argument("--lit", action="store_true",
                    help="输出 20 字节/点：反照率 + 八面体法线（运行时受光用）。"
                         "不带这个参数就是原来的 16 字节烘焙色。")
    ap.add_argument("--report", default=None)
    ap.add_argument("--weights", default=None,
                    help="每顶点骨骼权重 .npy（顶点数×骨骼数，行和=1）。给了就额外产出蒙皮权重 sidecar")
    ap.add_argument("--skin-out", default=None, help="蒙皮权重输出路径（每点 8 B）")
    ap.add_argument("--scene", default=os.path.join(RT, "data", "scene.bin"))
    a = ap.parse_args()

    at = np.array([float(x) for x in a.at.split(",")])
    V, F, fmats, cols, vc = bp.load_obj(a.obj)
    # 颜色可能只在 UV 图集里（AI 生成/扫描模型，Kd 是空的）—— 有 vt+map_Kd 就走贴图采样
    vt, ft, texmap = bp.load_uv(a.obj)
    texs = bp.load_textures(texmap, os.path.dirname(os.path.abspath(a.obj))) if texmap else {}
    uv_kw = dict(vt=vt, ft=ft, texs=texs) if texs else {}
    if uv_kw:
        print(f"  UV 贴图色：{len(texs)} 张  vt={len(vt)}  face={len(ft)}")
    rng = np.random.default_rng(39229)
    if a.weights:
        vw = np.load(a.weights).astype(np.float64)
        if vw.shape[0] != len(V):
            raise SystemExit(f"weights 顶点数 {vw.shape[0]} != obj 顶点数 {len(V)}")
        P, N, C, M, W8 = bp.sample_surface(V, F, fmats, cols, vc, a.spacing, 2.5, rng, vw=vw, **uv_kw)
        P, N, C, M, W8 = bp.voxel_thin(P, N, C, M, a.spacing, W=W8)
    else:
        P, N, C, M = bp.sample_surface(V, F, fmats, cols, vc, a.spacing, 2.5, rng, **uv_kw)
        P, N, C, M = bp.voxel_thin(P, N, C, M, a.spacing)
    print(f"  {os.path.basename(a.obj)}: {len(P):,} pts @ {a.spacing*1000:.1f} mm")
    Pw = P if a.space == "world" else to_world(P, at, a.yaw)
    if a.space == "world":
        Nw = N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)
    else:
        Nw = np.stack([N @ np.array(basis_from_yaw(a.yaw)[0]),
                       N @ np.array(-basis_from_yaw(a.yaw)[1]),
                       N @ UP], axis=1)
        Nw /= np.maximum(np.linalg.norm(Nw, axis=1, keepdims=True), 1e-9)

    # 局部环境：在道具中心（离地 60% 高度）投 equirect
    top = float((Pw @ UP).max())
    ctr = Pw.mean(0)
    env, env_spec, frame = bp.build_env([a.scene], ctr)
    L = bp.env_sh(env, *frame)
    E = bp.irradiance_from_sh(L, Nw)
    print(f"  局部环境 L00={np.round(L[:, 0], 3).tolist()}  "
          f"irradiance mean={np.round(E.mean(0), 3).tolist()}")

    out = shade_local(Pw, Nw, C, L, env_spec, frame,
                      base_scale=a.base_scale, env_diffuse=a.env_diffuse,
                      refl_gain=a.refl_gain, env_spec_gain=a.env_spec,
                      ambient_mode=a.ambient_mode, highlight_knee=a.highlight_knee)
    if a.occlusion > 0:
        occ = occluded_mask(Pw, Nw, [a.scene])
        out = out * (1.0 - a.occlusion * occ)[:, None]
        print(f"  occlusion: {occ.mean()*100:.1f}% 点被判为凹陷")
    out = np.clip(out, 0, 1)
    # 统一软肩：把烘焙硬裁出来的死白压成渐变。低端几乎不变，高端封顶。
    if a.shoulder > 0:
        raw_peak = float(np.percentile(out @ LUM, 99.5))
        out = 1.0 - np.exp(-a.shoulder * out)
        print(f"  软肩 k={a.shoulder}: p99.5 {raw_peak:.3f} -> "
              f"{float(np.percentile(out @ LUM, 99.5)):.3f}")

    # 回本地坐标写 bin（world 模式原样输出）
    Pl = Pw if a.space == "world" else to_local(Pw, at, a.yaw)
    size = a.size or a.spacing
    t = (np.log(size) - np.log(0.0004)) / (np.log(0.12) - np.log(0.0004))
    sb = np.clip(np.rint(t * 254) + 1, 1, 255).astype(np.uint8)
    rec = np.empty(len(Pl), dtype=REC)
    if a.lit:
        # 反照率 + 八面体法线（模型空间；运行时会跟着蒙皮矩阵旋转）
        n = N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)
        p = n / np.maximum(np.abs(n).sum(1, keepdims=True), 1e-9)
        neg = p[:, 2] < 0
        ox = (1.0 - np.abs(p[:, 1])) * np.where(p[:, 0] >= 0, 1.0, -1.0)
        oy = (1.0 - np.abs(p[:, 0])) * np.where(p[:, 1] >= 0, 1.0, -1.0)
        ex = np.where(neg, ox, p[:, 0])
        ey = np.where(neg, oy, p[:, 1])
        enc = np.clip(np.rint((np.stack([ex, ey], 1) * 0.5 + 0.5) * 255.0), 0, 255).astype(np.uint8)
        rl = np.empty(len(Pl), dtype=REC_LIT)
        rl["xyz"] = Pl.astype(np.float32)
        rl["rgb"] = np.clip(np.rint(C * np.array([float(x) for x in a.albedo_mul.split(",")], float) * 255.0), 0, 255).astype(np.uint8)
        rl["s"] = sb
        rl["nrm"] = enc
        # pad 两字节 = roughness / metalness（渲染里用来调"环境镜面"的强弱）。
        #   **写 1 而不是 0**：着色器约定 0 = 未设置 → 退回素材质原来的常量，
        #   所以老 bin（全 0）渲染逐字节不变，只有显式给了 --rough / --metal 的新资产才走新通道。
        #   编码与 tools/bake_props_lit.py 的 --rough-metal 完全一致：pad = 1 + round(v*254)。
        if a.rough is None and a.metal is None:
            rl["pad"] = 0
        else:
            rg = 0.0 if a.rough is None else float(a.rough)
            mt = 0.0 if a.metal is None else float(a.metal)
            rl["pad"][:, 0] = np.clip(np.rint(np.clip(rg, 0, 1) * 254) + 1, 1, 255).astype(np.uint8)
            rl["pad"][:, 1] = np.clip(np.rint(np.clip(mt, 0, 1) * 254) + 1, 1, 255).astype(np.uint8)
            print(f"  rough/metal 写入 pad：rough={rg:.2f} metal={mt:.2f}"
                  f"（byte {int(rl['pad'][0][0])}/{int(rl['pad'][0][1])}）")
        open(a.out, "wb").write(rl.tobytes())
        print(f"  wrote {a.out}: {len(rl):,} pts  (lit: albedo + oct-normal, 20 B/pt)")
    else:
        rec["xyz"] = Pl.astype(np.float32)
        rec["rgb"] = (out * 255).astype(np.uint8)
        rec["s"] = sb
        open(a.out, "wb").write(rec.tobytes())
    if a.weights and a.skin_out:
        j = np.clip(np.rint(W8[:, 0:4]), 0, 255).astype(np.int64)
        w = np.rint(W8[:, 4:8] * 255.0).astype(np.int64)
        # 量化后把误差补到最大的一根骨上，保证每点权重和正好 255
        w[np.arange(len(w)), np.argmax(w, axis=1)] += 255 - w.sum(1)
        sk = np.empty(len(Pl), dtype=np.dtype([("j", np.uint8, 4), ("w", np.uint8, 4)]))
        sk["j"] = j.astype(np.uint8); sk["w"] = w.astype(np.uint8)
        open(a.skin_out, "wb").write(sk.tobytes())
        nz = (w > 0).sum(1)
        print(f"  wrote {a.skin_out}: {len(sk):,} pts  影响骨数 mean {nz.mean():.2f}  "
              f"max {nz.max()}  joints<{len(W8) and 20} {(j < 20).mean()*100:.1f}%")
    lum = out @ LUM
    print(f"  wrote {a.out}: {len(Pl):,} pts  mean rgb {np.round(out.mean(0)*255,0).astype(int).tolist()}"
          f"  p50 {np.percentile(lum,50):.3f} p90 {np.percentile(lum,90):.3f}"
          f"  clip>0.95 {float((lum>0.95).mean())*100:.1f}%")
    if a.report:
        json.dump({"obj": a.obj, "at": at.tolist(), "yaw": a.yaw,
                   "rig": {"version": act2_rig.RIG_VERSION, "hash": act2_rig.RIG_HASH},
                   "points": int(len(Pl)), "spacing": a.spacing,
                   "env_L0": L[:, 0].tolist(), "irradiance_mean": E.mean(0).tolist(),
                   "prop_p50": float(np.percentile(lum, 50)),
                   "prop_p90": float(np.percentile(lum, 90)),
                   "clip956": float((lum > 0.95).mean()),
                   "env_diffuse": a.env_diffuse, "base_scale": a.base_scale,
                   "ambient_mode": a.ambient_mode, "highlight_knee": a.highlight_knee},
                  open(a.report, "w", encoding="utf-8"), ensure_ascii=False, indent=2)
        print("  report →", a.report)


if __name__ == "__main__":
    main()
