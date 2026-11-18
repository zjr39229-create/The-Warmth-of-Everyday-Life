# -*- coding: utf-8 -*-
"""bake_asset.py —— 一条命令完成“OBJ / GLB → 16B 点云 → asset_lint”（M0）

它只做三件事：
1. 调 `bake_local_lit.py`：读 light_rig_v2.json、按物体位置取局部环境、烘 16B bin；
2. 调 `asset_lint.py`：几何/亮度/邻居匹配/PASS-FAIL；
3. 失败时不覆盖正式 `data/*.bin`，输出留在 `.tmp/m0/` 供排查。

用法（在 act2-runtime/ 下）：
    # 静态 OBJ
    python tools/bake_asset.py --role npc \
        --obj ../act2-assets/npc/obj/npc_boss.obj \
        --at 6.0,1.0,1.5 --yaw 180 --spacing 0.006 \
        --out .tmp/m0/NPC_boss.bin

    # 带骨骼的 GLB：先解出某一帧的姿态，再走同一条管线
    python tools/bake_asset.py --role npc \
        --glb ../act2-assets/m1_npc_vehicle/npc/capsule_rig_v001/capsule_rig_v001.glb \
        --time 1.5 --at 6.2,0.994,1.4 --yaw 190 --spacing 0.018 \
        --out .tmp/n1/NPC_boss.bin

GLB 的姿态展开由 `tools/glb_pose.py` 负责；本脚本只多一步“把 glb 变成临时 OBJ”。
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
RT = HERE.parent
sys.path.insert(0, str(HERE))
import act2_rig  # noqa: E402

PRESET = {
    # 所有角色统一：关掉 highlight-knee（它会把裁切处压成死白块），
    # 改用 --shoulder 1.2 的软肩曲线 —— 低端不变、高端封顶，全资产一致。
    "npc": {
        "--ambient-mode": "sum", "--env-diffuse": "0.85", "--base-scale": "1.0",
        "--refl-gain": "0.05", "--env-spec": "0.10", "--occlusion": "0",
        "--highlight-knee": "0", "--shoulder": "1.2",
    },
    "vehicle": {
        "--ambient-mode": "local", "--env-diffuse": "0.85", "--base-scale": "0.95",
        "--refl-gain": "0.35", "--env-spec": "0.40", "--highlight-knee": "0",
        "--shoulder": "1.2",
    },
    "prop": {
        "--ambient-mode": "local", "--env-diffuse": "0.85", "--base-scale": "0.94",
        "--refl-gain": "0.25", "--env-spec": "0.35", "--highlight-knee": "0",
        "--shoulder": "1.2",
    },
    "table": {
        "--ambient-mode": "sum", "--env-diffuse": "0.85", "--base-scale": "1.0",
        "--refl-gain": "1.2", "--env-spec": "0.6", "--highlight-knee": "0",
        "--shoulder": "1.2",
    },
    "bowl": {
        # 黑釉碗：Kd 极低（≈0.004），按物理烘出来 p50 只有 0.057，是一团黑。
        # 实拍里它在暖光下有可见的釉面反光，所以 base-scale 抬到 3.5 并把
        # 环境反射打开（0.8/0.8）——这是"让黑碗在夜景里读得出来"的校正值，
        # 已写进 PRESET，重烘可复现。
        "--ambient-mode": "local", "--env-diffuse": "0.85", "--base-scale": "3.2",
        "--refl-gain": "0.8", "--env-spec": "0.8", "--highlight-knee": "0",
        "--shoulder": "1.2",
    },
}


def run(cmd):
    print("\n$ " + " ".join(str(c) for c in cmd))
    p = subprocess.run([str(c) for c in cmd])
    return p.returncode


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--obj", default=None, help="静态网格（与 --glb 二选一）")
    ap.add_argument("--glb", default=None, help="带骨架的 glTF；会先解出某一帧的姿态")
    ap.add_argument("--time", type=float, default=None, help="glb 的时间（秒），默认 0")
    ap.add_argument("--frame", type=int, default=None, help="glb 的帧号，配合 --fps")
    ap.add_argument("--fps", type=float, default=24.0)
    ap.add_argument("--clip", default=None, help="glb 的 clip 名，默认第一个")
    ap.add_argument("--role", default="npc", choices=sorted(PRESET))
    ap.add_argument("--at", required=True, help="x,y,z")
    ap.add_argument("--yaw", type=float, default=0.0)
    ap.add_argument("--spacing", type=float, default=0.006)
    ap.add_argument("--space", default="local", choices=["local", "world"],
                    help="world=输入网格已是世界坐标（B01 这类世界烘死的资产重烘）")
    ap.add_argument("--out", default=None, help="默认 .tmp/m0/<obj stem>.bin")
    ap.add_argument("--report", default=None)
    ap.add_argument("--strict", action="store_true", default=True)
    ap.add_argument("--keep-temp", action="store_true")
    ap.add_argument("--base-scale", type=float, default=None,
                    help="覆盖 PRESET 的整体反照率增益（资产 Col 偏暗/偏亮时用，别改代码）")
    ap.add_argument("--env-diffuse", type=float, default=None,
                    help="覆盖 PRESET 的环境漫反射增益")
    ap.add_argument("--highlight-knee", type=float, default=None,
                    help="覆盖 PRESET 的高光拐点（越低越压高光）")
    a = ap.parse_args()

    if bool(a.obj) == bool(a.glb):
        raise SystemExit("--obj 和 --glb 必须且只能给一个")

    tmp_dir = RT / ".tmp" / "m0"
    tmp_dir.mkdir(parents=True, exist_ok=True)

    if a.glb:
        glb = Path(a.glb)
        if not glb.is_absolute():
            cand = (RT / glb)
            glb = cand if cand.exists() else glb
        if not glb.exists():
            raise SystemExit(f"GLB not found: {glb}")
        t = a.time if a.time is not None else (a.frame / max(a.fps, 1e-6) if a.frame is not None else 0.0)
        obj = tmp_dir / f"{glb.stem}_t{t:.3f}.obj"
        pose_cmd = [sys.executable, str(HERE / "glb_pose.py"), str(glb),
                    "--time", f"{t:.6f}", "--out", str(obj)]
        if a.clip:
            pose_cmd += ["--clip", a.clip]
        if run(pose_cmd) != 0:
            print("FAIL: glb_pose returned non-zero")
            return 1
        stem = f"{glb.stem}_t{t:.3f}"
    else:
        obj = Path(a.obj)
        if not obj.is_absolute():
            cand = (RT / obj)
            obj = cand if cand.exists() else obj
        if not obj.exists():
            raise SystemExit(f"OBJ not found: {obj}")
        stem = obj.stem

    out = Path(a.out) if a.out else (tmp_dir / f"{stem}_v2.bin")
    if not out.is_absolute():
        out = RT / out
    out.parent.mkdir(parents=True, exist_ok=True)
    report = Path(a.report) if a.report else out.with_suffix(".bake.json")
    if not report.is_absolute():
        report = RT / report

    bake_cmd = [
        sys.executable, str(HERE / "bake_local_lit.py"),
        # --at / --yaw 用 `=` 形式：负坐标（例 -2,1.6,-4）单独作为下一个参数时，
        # argparse 会把它当成选项而不是值，直接报 "--at: expected one argument"。
        "--obj", str(obj), f"--at={a.at}", f"--yaw={a.yaw}",
        f"--spacing={a.spacing}", "--out", str(out), "--report", str(report),
        "--space", a.space,
    ]
    params = dict(PRESET[a.role])
    for key, val in (("--base-scale", a.base_scale),
                     ("--env-diffuse", a.env_diffuse),
                     ("--highlight-knee", a.highlight_knee)):
        if val is not None:
            params[key] = str(val)
    for k, v in params.items():
        bake_cmd += [k, v]
    if run(bake_cmd) != 0:
        print("FAIL: bake_local_lit returned non-zero")
        return 1

    lint_json = out.with_suffix(".lint.json")
    lint_cmd = [
        sys.executable, str(HERE / "asset_lint.py"),
        "--bin", str(out), "--role", a.role,
        "--spacing", str(a.spacing), "--json", str(lint_json),
    ]
    if a.space == "world":
        # 世界坐标的 bin 不能再套 at/yaw，否则会被旋转到 UP 基（高度/邻居都会错）
        lint_cmd += ["--space", "world"]
    else:
        lint_cmd += [f"--at={a.at}", f"--yaw={a.yaw}"]
    if a.strict:
        lint_cmd.append("--strict")
    rc = run(lint_cmd)
    verdict = "PASS"
    if rc != 0:
        verdict = "FAIL"
    print(f"\n{verdict}: {out}")
    print(f"  bake: {report}")
    print(f"  lint: {lint_json}")
    if verdict == "FAIL":
        print("  资产未通过 lint；先修，不要覆盖正式 data/*.bin。")
        return 1
    print("  通过 lint；可把 bin 复制到 data/ 并更新 props.json。")
    return 0


if __name__ == "__main__":
    sys.exit(main())
