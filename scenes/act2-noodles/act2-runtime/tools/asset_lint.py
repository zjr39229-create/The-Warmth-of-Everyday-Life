# -*- coding: utf-8 -*-
"""asset_lint.py —— 第二幕资产准入闸门（M0）

检查一个 16B 点云 bin（可选带 OBJ）的几何、采样覆盖、亮度、色偏，
以及与邻居场景点的匹配度 —— 也就是“它是不是像贴上去的”。
不 PASS 的资产不要进 props.json。

用法（在 act2-runtime/ 下）：
    python tools/asset_lint.py --id npc_sit_01
    python tools/asset_lint.py --bin .tmp/m0/NPC_boss_v2.bin --role npc \\
        --at 6.0,1.0,1.5 --yaw 180 --spacing 0.006
    python tools/asset_lint.py --bin data/prop_vehicle.bin --id VEH --role vehicle --obj ../act2-assets/obj/van.obj

输出：reports/lint-<id>.json；--strict 时 FAIL 返回 1。
"""
from __future__ import annotations

import argparse
import json
import math
import os
import sys
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
RT = HERE.parent
sys.path.insert(0, str(HERE))
import act2_rig  # noqa: E402

REC = np.dtype([("xyz", "<f4", 3), ("rgb", "u1", 3), ("s", "u1")])
# 20 B/点：受光轨（rgb = 反照率，后接八面体法线 u8x2 + 对齐）。lint 只取前 16 字节。
REC_LIT = np.dtype([("xyz", "<f4", 3), ("rgb", "u1", 3), ("s", "u1"),
                    ("nrm", "u1", 2), ("pad", "u1", 2)])
LUM = np.array([0.2126, 0.7152, 0.0722], dtype=float)
SZ_LO, SZ_HI = 0.0004, 0.12
GROUND_H = act2_rig.GROUND_H
UP = act2_rig.UP

ROLE = {
    "npc": {
        # 0.02：烘焙必须走 --shoulder 1.2（软肩）。硬裁出来的死白块在实机里
        # 是一整块平白（摊主胸口），p50 看不出来，只有 clip95 能抓住。
        # ratio 下限 0.55：站在灯箱正下方的人，本来就比周边柜台暗。
        "height": (0.90, 1.95), "foot": 0.035, "ratio": (0.55, 1.45),
        "clip": 0.02, "p50": (0.10, 0.78), "label": "NPC",
    },
    "npc_upper": {
        # 柜台后只露上半身的 NPC（bake_npc 的 cutBelow）：
        # 下半身是在烘焙时按柜台线切掉的，所以「身高」「脚接地」两条不再适用，
        # 剩下的（p50 / clip95 / 局部比值 / 覆盖率）照旧按 npc 的标准卡。
        "height": (0.25, 1.95), "foot": None, "ratio": (0.55, 1.45),
        "clip": 0.02, "p50": (0.10, 0.78), "label": "柜台后 NPC(截断)",
    },
    "npc_street": {
        # 街上的人：站在暗马路上，比路面亮 2–3 倍是物理正确的
        # （参考照片里行人也是“比地面亮的剪影”），所以 ratio 单独放宽。
        # 2026-11-16：上限 3.0 → 3.6。写实底模（human_tee_v001）的 COLOR_0 均值 0.455，
        # 比旧胶囊高，在 dark_wall/暗马路邻域里 ratio 落在 3.3–3.5；这是"亮剪影"的合理范围，
        # 旧上限 3.0 是按旧胶囊定的，不放宽会把写实资产误判成 FAIL。
        "height": (0.90, 1.95), "foot": 0.035, "ratio": (0.50, 3.60),
        "clip": 0.02, "p50": (0.10, 0.60), "label": "街上 NPC",
    },
    "vehicle": {
        "height": (0.80, 2.25), "foot": 0.06, "ratio": (0.70, 1.40),
        "clip": 0.02, "p50": (0.05, 0.50), "label": "车辆",
    },
    "table": {
        # 主桌有两种合法反照率：白桌（p50 0.36–0.62）与绿桌（M_TableGreen，p50 0.13–0.20）。
        # 下限 0.10 防的是"整桌没烘上光/掉成黑块"，不是颜色深浅；上限 0.78 防过曝。
        "height": (0.25, 0.95), "foot": None, "ratio": (0.45, 4.50),
        "clip": 0.05, "p50": (0.10, 0.78), "label": "主桌",
    },
    "stool": {
        # 地面上的矮凳（S02 米凳 0.30 m）：邻域是大片暗地面，米色亮面比地面亮
        # 1.4–1.5 倍是物理正确的（与 npc_street 同理）。用独立 role，
        # 不去放宽 prop 的 1.40，免得碗/纸巾/料碟的判据一起松动。
        "height": (0.02, 0.65), "foot": None, "ratio": (0.50, 1.60),
        "clip": 0.02, "p50": (0.05, 0.60), "label": "矮凳",
    },
    "bowl": {
        "height": (0.04, 0.30), "foot": None, "ratio": (0.25, 1.20),
        "clip": 0.02, "p50": (0.15, 0.65), "label": "面碗",
    },
    "prop": {
        "height": (0.02, 2.20), "foot": None, "ratio": (0.70, 1.40),
        "clip": 0.02, "p50": (0.03, 0.85), "label": "道具",
    },
    "flat": {
        # 扁平小件（充电宝 16 mm、手机 9 mm）：高度下限不能用 prop 的 20 mm。
        "height": (0.002, 0.12), "foot": None, "ratio": (0.45, 1.60),
        "clip": 0.02, "p50": (0.04, 0.70), "label": "扁平件",
    },
    "road": {
        # 路面：扁、暗、大面积，本来就没有“比邻居亮”的概念。
        "height": (0.0, 0.08), "foot": None, "ratio": (0.05, 0.60),
        "clip": 0.02, "p50": (0.01, 0.20), "label": "路面",
    },
    "emissive": {
        "height": (0.001, 2.50), "foot": None, "ratio": None,
        "clip": 0.98, "p50": (0.05, 1.0), "label": "发光体",
    },
}


def resolve(p):
    p = Path(p)
    if p.is_absolute() and p.exists():
        return p
    for base in (RT, Path.cwd()):
        q = base / p
        if q.exists():
            return q
    return p


def load_bin(path, force_lit=False):
    """读点云。**两种步长都要认**：

    * 16 B/点 = 烘焙色（rgb 已经是受光后的颜色）；
    * 20 B/点 = 路线 A 的受光资产（rgb 是**反照率**，后面还有八面体法线 + 2 字节对齐）。

    lint 只用到 xyz / rgb / s 三样，所以 20 B 那条也按 "前 16 字节 + 跳过 4" 读，
    这样高度、贴地、亮度这些度量在两条轨上走同一套代码。
    判步长不靠调用方记得传参：先看字节数能不能整除，再用"沿 UP 的高度是否合理"当仲裁
    （读错步长会得到垃圾坐标，高度会离谱）。
    """
    n = os.path.getsize(path)
    cands = []
    if force_lit and n % 20 == 0:
        cands.append((REC_LIT, True))
    for rec, lit in ((REC, False), (REC_LIT, True)):
        if n % rec.itemsize == 0:
            cands.append((rec, lit))
    best = None
    for rec, lit in cands:
        a = np.fromfile(path, dtype=rec)
        if len(a) == 0:
            continue
        h = a["xyz"].astype(np.float64) @ UP
        H = float(h.max() - h.min())
        if 0.01 < H < 4.0:          # 合理的"物件高度"，读错步长不会有这种结果
            best = (a, lit)
            break
        if best is None:
            best = (a, lit)
    if best is None:
        raise SystemExit(f"empty bin: {path}")
    return best


def decode_size(s):
    t = (s.astype(np.float64) - 1.0) / 254.0
    return np.exp(math.log(SZ_LO) + t * (math.log(SZ_HI) - math.log(SZ_LO)))


def world_positions(P, space, at, yaw):
    if space == "local":
        return act2_rig.to_world(P, at, yaw)
    return np.asarray(P, dtype=float)


def load_scene(path):
    if not path.exists():
        return None
    return load_bin(path)[0]


def neighbor_stats(scene, W, c, r_in=0.6, r_out=2.5):
    if scene is None:
        return {"n": 0, "p50": None, "reason": "scene.bin missing"}
    SP = scene["xyz"].astype(np.float64)
    SC = scene["rgb"].astype(np.float64) / 255.0
    h = SP @ UP
    d = np.linalg.norm(SP - c, axis=1)
    near = (d > r_in) & (d < r_out) & (h > GROUND_H + 0.30) & (h < GROUND_H + 2.20)
    sl = SC @ LUM
    solid = near & (sl < 0.85)
    if solid.sum() < 200:
        return {"n": int(solid.sum()), "p50": None, "reason": "too few solid neighbors"}
    return {
        "n": int(solid.sum()),
        "p50": float(np.percentile(sl[solid], 50)),
        "p16": float(np.percentile(sl[solid], 16)),
        "p84": float(np.percentile(sl[solid], 84)),
        "emissive_frac": float((near & (sl >= 0.85)).mean()) if near.any() else 0.0,
    }


def obj_stats(path):
    tris = 0
    mats = set()
    verts = 0
    mn = np.array([1e9, 1e9, 1e9], dtype=float)
    mx = -mn.copy()
    with open(path, "r", errors="ignore") as f:
        for line in f:
            if line.startswith("v "):
                verts += 1
                p = [float(x) for x in line.split()[1:4]]
                mn = np.minimum(mn, p)
                mx = np.maximum(mx, p)
            elif line.startswith("f "):
                n = len(line.split()) - 1
                if n >= 3:
                    tris += n - 2
            elif line.startswith("usemtl"):
                mats.add(line.split(None, 1)[1].strip())
    return {
        "verts": verts, "tris": tris, "materials": len(mats),
        "bbox": [mn.tolist(), mx.tolist()],
        "height": float(mx[2] - mn[2]) if verts else None,
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--bin", default=None, help="点云 bin；给了 --id 可省略")
    ap.add_argument("--id", default=None, help="props.json 里的 id")
    ap.add_argument("--role", default=None, choices=sorted(ROLE),
                    help="不传则用 props.json 里该条目的 role，最后兜底 prop")
    ap.add_argument("--at", default=None, help="x,y,z；默认读 props")
    ap.add_argument("--yaw", type=float, default=None)
    ap.add_argument("--space", default=None, choices=["local", "world"])
    ap.add_argument("--spacing", type=float, default=None,
                    help="采样间距（米）；不给则用 bin 的中位点尺寸")
    ap.add_argument("--obj", default=None, help="可选：检查 OBJ 三角数/材质")
    ap.add_argument("--scene", default=str(RT / "data" / "scene.bin"))
    ap.add_argument("--json", default=None)
    ap.add_argument("--strict", action="store_true")
    ap.add_argument("--lit", action="store_true",
                    help="强制按 20 B/点（受光轨：反照率 + 法线）读；不给也会按字节数自动判")
    ap.add_argument("--clip", default=None, help="多 clip 物件指定 clip 名；默认第一个")
    ap.add_argument("--frame", type=int, default=None, help="多帧 clip 指定帧号；默认 0")
    a = ap.parse_args()

    props = json.load(open(RT / "props.json", encoding="utf-8-sig"))
    rec = None
    if a.id:
        rec = next((p for p in props["props"] if p["id"] == a.id), None)
        if rec is None:
            raise SystemExit(f"props.json 里没有 id={a.id}")
        if rec.get("clips"):
            names = list(rec["clips"].keys())
            cname = a.clip or names[0]
            if cname not in rec["clips"]:
                raise SystemExit(f"{a.id} 没有 clip={cname}（可选：{names}）")
            bins = rec["clips"][cname].get("bins") or ([] if not rec["clips"][cname].get("bin") else [rec["clips"][cname]["bin"]])
            fi = a.frame if a.frame is not None else 0
            if not bins or fi >= len(bins):
                raise SystemExit(f"{a.id}/{cname} 没有第 {fi} 帧（共 {len(bins)} 帧）")
            bin_path = resolve(bins[fi].lstrip("./"))
        else:
            bin_path = resolve(rec["bin"].lstrip("./"))
        space = a.space or ("local" if rec.get("space") == "local" else "world")
        at = [float(x) for x in a.at.split(",")] if a.at else rec.get("at", [0, 0, 0])
        yaw = a.yaw if a.yaw is not None else float(rec.get("yaw", 0.0))
        role = a.role or rec.get("lintRole") or rec.get("role") or "prop"
    else:
        if not a.bin:
            raise SystemExit("需要 --bin 或 --id")
        bin_path = resolve(a.bin)
        space = a.space or ("local" if a.at else "world")
        at = [float(x) for x in a.at.split(",")] if a.at else [0, 0, 0]
        yaw = a.yaw if a.yaw is not None else 0.0
        role = a.role or "prop"

    if not bin_path.exists():
        raise SystemExit(f"bin not found: {bin_path}")
    arr, is_lit = load_bin(bin_path, force_lit=a.lit)
    P = arr["xyz"].astype(np.float64)
    C = arr["rgb"].astype(np.float64) / 255.0
    sizes = decode_size(arr["s"])
    W = world_positions(P, space, at, yaw)

    h = W @ UP
    hmin, hmax = float(h.min()), float(h.max())
    height = hmax - hmin
    foot = hmin - GROUND_H
    c = W.mean(axis=0)
    lum = C @ LUM
    p16, p50, p84, p90 = np.percentile(lum, [16, 50, 84, 90]).tolist()
    clip95 = float((lum > 0.95).mean())
    clip99 = float((lum > 0.99).mean())
    rb = float(np.median(C[:, 0]) / max(np.median(C[:, 2]), 1e-6))

    scene = load_scene(resolve(a.scene))
    nb = neighbor_stats(scene, W, c)
    ratio = (p50 / nb["p50"]) if nb.get("p50") else None

    thr = ROLE[role]
    checks = []

    def chk(name, ok, value, expected, note="", required=True):
        checks.append({
            "name": name, "ok": bool(ok), "value": value,
            "expected": expected, "note": note, "required": required,
        })

    chk("points", len(P) >= 100, len(P), ">=100", "点数太少，可能采样失败")
    chk("height", thr["height"][0] <= height <= thr["height"][1],
        round(height, 4), list(thr["height"]),
        f"{thr['label']} 沿 UP 向高度")
    if thr["foot"] is not None:
        chk("foot-contact", abs(foot) <= thr["foot"], round(foot, 4),
            f"|foot| <= {thr['foot']}", "最低点应贴地（脚底/轮底）")
    chk("p50", thr["p50"][0] <= p50 <= thr["p50"][1], round(p50, 4),
        list(thr["p50"]), "资产中位亮度",
        # 受光轨存的是**反照率**，天生比"受光后的场景"亮；p50 / ratio 这两条是给
        # 烘焙色轨道标定的，套到反照率上必然报假阳性 —— 降级为参考值，不参与 PASS/FAIL。
        required=not is_lit)
    chk("clip95", clip95 <= thr["clip"], round(clip95, 4),
        f"<= {thr['clip']}", "过曝像素占比")
    if thr["ratio"] is not None and ratio is not None:
        chk("local-ratio", thr["ratio"][0] <= ratio <= thr["ratio"][1],
            round(ratio, 3), list(thr["ratio"]),
            f"资产 p50 / 邻居 p50；邻居 n={nb['n']}" +
            ("（受光轨：反照率 vs 受光色，不可比，仅参考）" if is_lit else ""),
            required=not is_lit)
    elif thr["ratio"] is not None:
        chk("local-ratio", False, None, list(thr["ratio"]),
            nb.get("reason", "no neighbors"), required=False)
    chk("color-cast", 0.70 <= rb <= 1.90, round(rb, 3), [0.70, 1.90],
        "R/B 中位比；夜市暖色允许 0.7-1.9", required=False)

    if a.spacing:
        cov = (float(np.median(sizes)) / a.spacing) ** 2
        chk("coverage", cov >= 0.85, round(cov, 3), ">=0.85",
            "中位点尺寸 / 采样间距 的平方；<0.85 近看会漏孔")
    else:
        cov = None

    obj = None
    if a.obj:
        op = resolve(a.obj)
        if op.exists():
            obj = obj_stats(op)
            chk("obj-tris", obj["tris"] < 20000, obj["tris"], "<20000", "OBJ 三角面过多")
            chk("obj-materials", obj["materials"] <= 5, obj["materials"], "<=5", "材质槽过多")
            if obj["height"] is not None:
                chk("obj-height", thr["height"][0] <= obj["height"] <= thr["height"][1],
                    round(obj["height"], 4), list(thr["height"]), "OBJ 沿 Z 的高度")
        else:
            chk("obj-exists", False, str(op), "file exists", "OBJ 文件不存在")

    required = [c for c in checks if c["required"]]
    verdict = "PASS" if all(c["ok"] for c in required) else "FAIL"
    warnings = [c for c in checks if not c["required"] and not c["ok"]]

    out = {
        "kind": "act2-asset-lint",
        "asset": a.id or bin_path.stem,
        "bin": str(bin_path),
        "role": role,
        "space": space,
        "at": at, "yaw": yaw,
        "rig": {"version": act2_rig.RIG_VERSION, "hash": act2_rig.RIG_HASH},
        "metrics": {
            "points": int(len(P)),
            "height": round(height, 4), "foot": round(foot, 4),
            "p16": round(p16, 4), "p50": round(p50, 4),
            "p84": round(p84, 4), "p90": round(p90, 4),
            "clip95": round(clip95, 5), "clip99": round(clip99, 5),
            "rb": round(rb, 4),
            "median_size_m": round(float(np.median(sizes)), 5),
            "coverage": round(cov, 3) if cov is not None else None,
            "neighbors": nb,
            "ratio": round(ratio, 3) if ratio is not None else None,
        },
        "obj": obj,
        "checks": checks,
        "warnings": warnings,
        "verdict": verdict,
    }

    out_path = Path(a.json) if a.json else (RT / "reports" / f"lint-{out['asset']}.json")
    if not out_path.is_absolute():
        out_path = RT / out_path
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(out, ensure_ascii=False, indent=2), encoding="utf-8")

    print(f"{verdict}  {out['asset']}  role={role}  n={len(P):,}  "
          f"h={height:.3f}  p50={p50:.3f}  ratio={ratio if ratio is None else round(ratio,3)}  "
          f"clip95={clip95*100:.2f}%")
    for c in checks:
        mark = "OK " if c["ok"] else ("WARN" if not c["required"] else "FAIL")
        print(f"  {mark:4s} {c['name']:14s} {c['value']}  expected {c['expected']}"
              + (f"  # {c['note']}" if c["note"] else ""))
    print(f"  -> {out_path}")
    return 0 if verdict == "PASS" or not a.strict else 1


if __name__ == "__main__":
    sys.exit(main())
