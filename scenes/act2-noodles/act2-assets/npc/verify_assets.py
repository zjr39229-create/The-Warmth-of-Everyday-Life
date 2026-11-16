# -*- coding: utf-8 -*-
"""verify_assets.py —— 交付自检：把 GLB / OBJ 重新读回 Blender，核对尺寸与三角数

用法： blender -b -P verify_assets.py -- --dir <npc资产目录>
输出：逐文件 bbox / 三角数 / 材质数，并写 verify_report.json
"""
import json
import os
import sys

import bpy

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
d = os.path.dirname(os.path.abspath(__file__))
if "--dir" in argv:
    d = argv[argv.index("--dir") + 1]

POSES = ["npc_stand", "npc_sit", "npc_phone", "npc_walkA", "npc_walkB"]
TARGET_H = {"npc_stand": 1.70, "npc_sit": 1.256, "npc_phone": 1.314,
            "npc_walkA": 1.699, "npc_walkB": 1.699}
out = {}


def stats(objs):
    mn = [1e9] * 3
    mx = [-1e9] * 3
    tris = 0
    mats = set()
    for o in objs:
        if o.type != "MESH":
            continue
        me = o.data
        me.calc_loop_triangles()
        tris += len(me.loop_triangles)
        for v in me.vertices:
            w = o.matrix_world @ v.co
            for i in range(3):
                mn[i] = min(mn[i], w[i])
                mx[i] = max(mx[i], w[i])
        for m in me.materials:
            if m:
                mats.add(m.name)
    return {"bbox_min": [round(x, 4) for x in mn],
            "bbox_max": [round(x, 4) for x in mx],
            "size": [round(mx[i] - mn[i], 4) for i in range(3)],
            "tris": tris, "materials": sorted(mats)}


def clear():
    bpy.ops.wm.read_factory_settings(use_empty=True)


ok_all = True
for pose in POSES:
    glb = os.path.join(d, pose + ".glb")
    obj = os.path.join(d, "obj", pose + ".obj")
    rec = {}
    if os.path.exists(glb):
        clear()
        bpy.ops.import_scene.gltf(filepath=glb)
        rec["glb"] = stats(list(bpy.context.scene.objects))
        rec["glb"]["height_m"] = rec["glb"]["size"][2]
        rec["glb"]["height_ok"] = abs(rec["glb"]["height_m"] - TARGET_H[pose]) < 0.01
    if os.path.exists(obj):
        clear()
        bpy.ops.wm.obj_import(filepath=obj, forward_axis="Y", up_axis="Z")
        rec["obj"] = stats(list(bpy.context.scene.objects))
        rec["obj"]["height_m"] = rec["obj"]["size"][2]
        rec["obj"]["height_ok"] = abs(rec["obj"]["height_m"] - TARGET_H[pose]) < 0.01
        rec["obj"]["z_up"] = rec["obj"]["bbox_min"][2] > -0.005
    out[pose] = rec
    g, o = rec.get("glb", {}), rec.get("obj", {})
    ok = (g.get("height_ok") and o.get("height_ok") and o.get("z_up"))
    ok_all = ok_all and bool(ok)
    print(f"{pose:10s} glb h={g.get('height_m')} tris={g.get('tris')} | "
          f"obj h={o.get('height_m')} z_up={o.get('z_up')} tris={o.get('tris')} "
          f"| {'PASS' if ok else 'FAIL'}")

out["_all_pass"] = ok_all
p = os.path.join(d, "verify_report.json")
json.dump(out, open(p, "w", encoding="utf-8"), ensure_ascii=False, indent=2)
print("REPORT", p, "ALL_PASS" if ok_all else "HAS_FAIL")
