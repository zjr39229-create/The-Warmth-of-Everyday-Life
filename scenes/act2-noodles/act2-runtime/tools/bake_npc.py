# -*- coding: utf-8 -*-
"""bake_npc.py —— 按「每个 NPC 实例自己的位置」烘光，让 NPC 融进局部环境

为什么单独一个工具：
    npc 的旧做法是 bake_npc_lit.py 在**本地坐标**里烘 —— 光照跟它站哪无关，
    所以站在灯箱旁和站在暗马路上是同一个亮度，看上去就是"贴进去"的。
    bake_local_lit.py 已经会按世界位置从 scene.bin 投 equirect 环境图（SH 漫反射），
    这个工具只是把「实例 → 位置 → 烘焙」这条链串起来，并把参数放进数据文件。

单一事实来源（重要，避免写死）：
    * at / yaw **一律从 props.json 读**，不在配置里重复写 —— 摆了位置就自动跟上；
    * 源文件、采样间距、烘焙参数放 data/npc_bake.json，改数据不改代码。

用法（在 act2-runtime/ 下）：
    python tools/bake_npc.py --list                 # 看配置和将要用到的位置
    python tools/bake_npc.py --only npc_sit_01      # 只烘一个
    python tools/bake_npc.py --apply                # 全部烘完并写入 data/npc/
    python tools/bake_npc.py --apply --force        # lint 不过也写（不推荐）

产物：
    data/npc/<id>.bin            —— 单帧实例
    data/npc/<id>_f00.bin …      —— 多帧实例（配合 props.json 的 bins/frameSec）

兼容：
    不动 props.json。要启用某个实例的新 bin，把该条目的 bin/bins 指过去即可。
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
RT = HERE.parent
sys.path.insert(0, str(HERE))

DEFAULT_CFG = RT / "data" / "npc_bake.json"

# 与 bake_asset.py 的 npc PRESET 不同：这里默认走 local 环境（物理正确），
# 只用 highlight-knee 收高光。bake_asset 的 sum 模式是"对齐旧观感"的妥协值。
DEFAULTS = {
    "ambientMode": "sum",
    "envDiffuse": 0.85,
    "baseScale": 1.0,
    "reflGain": 0.15,
    "envSpec": 0.15,
    "occlusion": 0.0,
    "highlightKnee": 0.0,
    "shoulder": 1.2,
    "spacing": 0.018,
    "frames": None,
}


def run(cmd):
    p = subprocess.run([str(c) for c in cmd])
    return p.returncode


LUM = (0.2126, 0.7152, 0.0722)


def peak_lum(bin_path):
    """读 bin 的亮度 p99.5 —— 判断“会不会被后处理烧成白块”。

    只看 p50 会漏：p50 相同的两版，高光尾一厚，tone curve 就会把 >0.95 的
    那一片压成死白（实测：摊主胸前一整块）。所以按峰值判断。
    """
    import numpy as np
    a = np.fromfile(bin_path, dtype=np.uint8)
    a = a[:len(a) // 16 * 16].reshape(-1, 16)
    rgb = a[:, 12:15].astype(np.float32) / 255.0
    lum = rgb @ np.array(LUM, dtype=np.float32)
    return float(np.percentile(lum, 99.5)) if len(lum) else 0.0


def soft_shoulder(bin_path, k):
    """统一的软肩（filmic）曲线：v' = 1 - exp(-k·v)。

    为什么不是"调暗"：实测这些资产的漫反射峰值到 ~2.0，烘焙时被硬裁到 1.0，
    被裁的那一片在 tone curve 下就是一块死白（摊主胸口）。
    软肩保低端（0.3→0.30）、压高端（2.0→0.91），所以不会把整体压黑。
    """
    import numpy as np
    a = np.fromfile(bin_path, dtype=np.uint8)
    n = len(a) // 16 * 16
    a = a[:n].reshape(-1, 16)
    rgb = a[:, 12:15].astype(np.float32) / 255.0
    out = 1.0 - np.exp(-k * rgb)
    a[:, 12:15] = np.clip(np.rint(out * 255.0), 0, 255).astype(np.uint8)
    bin_path.write_bytes(a.tobytes())


def load_props():
    props = json.load(open(RT / "props.json", encoding="utf-8-sig"))
    out = {}
    for it in props.get("props", []):
        if str(it.get("id", "")).startswith("npc_"):
            out[it["id"]] = it
    return out


def resolve(src):
    p = Path(src)
    return p if p.is_absolute() else (RT / p)


def merge_obj(paths, out):
    """把多份 OBJ 拼成一份：顶点 / 顶点色直接串接，面索引整体偏移。

    用于「老板 + 长勺」这类同伴资产：两者共用同一骨架、同一 clip、同一原点，
    各自蒙皮后拼起来就等于一个整体 —— 运行时不需要 socket、不需要第二份变换。
    只保留 v / f：bake_props_lit.load_obj 只吃这两样（顶点色写在 v 行后面）。
    """
    voff = 0
    body = []
    for p in paths:
        n = 0
        with open(p, "r", errors="ignore") as f:
            for line in f:
                if line.startswith("v "):
                    body.append(line.rstrip("\n")); n += 1
                elif line.startswith("f "):
                    toks = line.split()
                    new = []
                    for t in toks[1:]:
                        parts = t.split("/")
                        parts[0] = str(int(parts[0]) + voff)
                        new.append("/".join(parts))
                    body.append("f " + " ".join(new))
        voff += n
    with open(out, "w", encoding="utf-8") as f:
        f.write("\n".join(body) + "\n")
    return voff


def scale_obj(src, out, k):
    """绕原点（脚底）整体缩放，顶点色不变。"""
    with open(src, "r", errors="ignore") as f, open(out, "w", encoding="utf-8") as g:
        for line in f:
            if line.startswith("v "):
                t = line.rstrip("\n").split()
                t[1] = "%.6f" % (float(t[1]) * k)
                t[2] = "%.6f" % (float(t[2]) * k)
                t[3] = "%.6f" % (float(t[3]) * k)
                g.write(" ".join(t) + "\n")
            elif line.startswith("f "):
                g.write(line)
    return out


def resolve_role(entry, prop, cut):
    """lint 的 role 优先级：entry.role > props.lintRole > props.role > 自动推断。

    单一真相：摆位表 props.json 里写 lintRole 或 role，这里不再按 id 猜。
    被 cutBelow 切过、却仍标成 npc 的，自动退成 npc_upper
    —— 身高和"脚接地"两条对截断后的资产不成立。
    """
    role = entry.get("role") or (prop or {}).get("lintRole") or (prop or {}).get("role") or "npc"
    if cut > 0 and role == "npc":
        role = "npc_upper"
    return role


def bake_one(iid, entry, prop, cfg, tmp_dir, apply, force, prefix=""):
    at = ",".join(str(x) for x in prop["at"])
    yaw = float(prop.get("yaw", 0.0))
    spacing = float(entry["spacing"])
    frames = entry.get("frames") or [None]

    results = []
    for fi, t in enumerate(frames):
        if entry.get("glb"):
            glb = resolve(entry["glb"])
            pose = tmp_dir / f"{iid}_t{t if t is not None else 0:.3f}.obj"
            cmd = [sys.executable, str(HERE / "glb_pose.py"), str(glb),
                   "--time", f"{float(t or 0.0):.6f}", "--out", str(pose)]
            if entry.get("clip"):
                cmd += ["--clip", entry["clip"]]
            if run(cmd) != 0:
                raise SystemExit(f"glb_pose failed: {iid}")
            obj = pose
            # 同伴资产（长勺）：同一 clip、同一时间各自蒙皮，然后拼成一个 OBJ
            parts = [pose]
            for k, att in enumerate(entry.get("attach") or []):
                aglb = resolve(att["glb"] if isinstance(att, dict) else att)
                aobj = tmp_dir / f"{iid}_t{t if t is not None else 0:.3f}_att{k}.obj"
                cmd = [sys.executable, str(HERE / "glb_pose.py"), str(aglb),
                       "--time", f"{float(t or 0.0):.6f}", "--out", str(aobj)]
                if entry.get("clip"):
                    cmd += ["--clip", entry["clip"]]
                if run(cmd) != 0:
                    raise SystemExit(f"glb_pose (attach) failed: {aglb.name}")
                parts.append(aobj)
            if len(parts) > 1:
                merged = tmp_dir / f"{iid}_t{t if t is not None else 0:.3f}_merged.obj"
                nv = merge_obj(parts, merged)
                obj = merged
                print(f"    merge {len(parts)} obj -> {nv} verts")
            # 整体缩放：脚底在 OBJ 原点（z=0），绕原点缩放不会离地
            k = float(entry.get("scale") or 1.0)
            if abs(k - 1.0) > 1e-6:
                scaled = tmp_dir / f"{iid}_t{t if t is not None else 0:.3f}_s{k:.3f}.obj"
                scale_obj(obj, scaled, k)
                obj = scaled
                print(f"    scale x{k:.3f} -> 身高 {1.673 * k:.2f} m")
        else:
            obj = resolve(entry["obj"])

        name = iid if len(frames) == 1 else f"{iid}_{prefix}f{fi:02d}"
        bin_path = tmp_dir / f"{name}.bin"
        cmd = [sys.executable, str(HERE / "bake_local_lit.py"),
               "--obj", str(obj), "--at", at, "--yaw", str(yaw),
               "--spacing", str(spacing), "--out", str(bin_path),
               "--ambient-mode", entry["ambientMode"],
               "--env-diffuse", str(entry["envDiffuse"]),
               "--base-scale", str(entry["baseScale"]),
               "--refl-gain", str(entry["reflGain"]),
               "--env-spec", str(entry["envSpec"]),
               "--occlusion", str(entry["occlusion"]),
               "--highlight-knee", str(entry["highlightKnee"]),
               "--shoulder", str(entry.get("shoulder") or 0.0),
               "--report", str(bin_path.with_suffix(".bake.json"))]
        if run(cmd) != 0:
            raise SystemExit(f"bake_local_lit failed: {name}")

        # 在柜台后站着的 NPC：直接把柜台线以下切掉。
        # 理由：柜台那层扫描点是稀疏的，靠它去挡腿会漏成马赛克；与其赌遮挡，
        # 不如让下半身根本不存在 —— 玩家视角里它永远在柜台后面。
        cut = float(entry.get("cutBelow") or 0.0)
        if cut > 0:
            import numpy as np
            a = np.fromfile(bin_path, dtype=np.uint8)
            a = a[:len(a) // 16 * 16].reshape(-1, 16)
            z = np.frombuffer(np.ascontiguousarray(a[:, 0:12]).tobytes(),
                              dtype='<f4').reshape(-1, 3)[:, 2]
            keep = a[z >= cut]
            keep.tofile(bin_path)
            print(f"    cutBelow {cut:.2f} m -> {len(keep)} pts（原 {len(a)}）")

        lint = tmp_dir / f"{name}.lint.json"
        role = resolve_role(entry, prop, float(entry.get("cutBelow") or 0.0))
        rc = run([sys.executable, str(HERE / "asset_lint.py"),
                  "--bin", str(bin_path), "--role", role,
                  "--at", at, "--yaw", str(yaw), "--spacing", str(spacing),
                  "--json", str(lint)])
        ok = rc == 0
        results.append({"name": name, "bin": bin_path, "ok": ok, "lint": lint})

        if apply and (ok or force):
            (RT / "data" / "npc").mkdir(parents=True, exist_ok=True)
            dst = RT / "data" / "npc" / f"{name}.bin"
            dst.write_bytes(bin_path.read_bytes())

    return results


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--config", default=str(DEFAULT_CFG))
    ap.add_argument("--only", default=None, help="只烘一个实例 id")
    ap.add_argument("--list", action="store_true")
    ap.add_argument("--apply", action="store_true", help="通过的 bin 写入 data/npc/")
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--clip", default=None, help="覆盖 entry.clip（烘同一资产的另一条动画）")
    ap.add_argument("--frames", default=None, help="逗号分隔的采样时间，覆盖 entry.frames")
    ap.add_argument("--prefix", default="", help="多帧输出名前缀：--prefix lu -> npc_boss_lu00.bin")
    a = ap.parse_args()

    cfg_path = Path(a.config)
    if not cfg_path.exists():
        raise SystemExit(f"缺少配置：{cfg_path}")
    cfg = json.load(open(cfg_path, encoding="utf-8-sig"))
    defaults = {**DEFAULTS, **cfg.get("defaults", {})}
    instances = cfg.get("instances", {})
    props = load_props()

    rows = []
    for iid, raw in instances.items():
        if a.only and iid != a.only:
            continue
        if iid not in props:
            print(f"  SKIP {iid}: props.json 里没有这个实例")
            continue
        # 2026-11-17：这 5 个 NPC 已经换成「程序化角色」——props 里用的是 rig + motion，
        # 帧烘（bake_npc）对它们只会产出没人引用的垃圾 bin。要重出资产请用 bake_rig.py。
        if props[iid].get("rig"):
            print(f"  SKIP {iid}: props 用 rig（程序化动作），帧烘不再适用 → tools/bake_rig.py")
            continue
        entry = {**defaults, **raw}
        if a.clip:
            entry["clip"] = a.clip
        if a.frames:
            entry["frames"] = [float(x) for x in a.frames.split(",") if x.strip() != ""]
        rows.append((iid, entry, props[iid]))

    if a.list:
        print(f"{'id':16} {'at':26} {'yaw':>5} {'spacing':>8} {'frames':>7}  source")
        for iid, e, p in rows:
            src = e.get("glb") or e.get("obj")
            print(f"{iid:16} {str(p['at']):26} {p.get('yaw', 0):5.0f} "
                  f"{e['spacing']*1000:7.0f}mm {len(e.get('frames') or [None]):7d}  {Path(src).name}")
        return 0

    tmp_dir = RT / ".tmp" / "npc"
    tmp_dir.mkdir(parents=True, exist_ok=True)

    bad = []
    for iid, e, p in rows:
        res = bake_one(iid, e, p, cfg, tmp_dir, a.apply, a.force, a.prefix)
        for r in res:
            if not r["ok"]:
                bad.append(r["name"])

    print("\n=== 结果 ===")
    for r in sorted(tmp_dir.glob("*.lint.json")):
        row = json.loads(r.read_text(encoding="utf-8"))
        m = row.get("metrics", {})
        print(f"{r.stem.replace('.lint',''):22} n={m.get('points',0):7,} "
              f"p50={m.get('p50',0):.3f} ratio={m.get('ratio',0):.3f} "
              f"clip95={m.get('clip95',0)*100:5.1f}%  {row.get('verdict','?')}")
    if bad:
        print(f"\n{len(bad)} 个未通过：{', '.join(bad)}")
        return 1
    print("\n全部 PASS")
    if a.apply:
        print("已写入 data/npc/（props.json 未改，切换 bin 由你决定）")
    return 0


if __name__ == "__main__":
    sys.exit(main())
