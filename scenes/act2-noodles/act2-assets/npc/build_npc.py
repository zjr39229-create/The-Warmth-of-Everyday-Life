# -*- coding: utf-8 -*-
"""build_npc.py —— 生成第二幕夜市 NPC 占位人形，导出 GLB / OBJ / .blend

用法（任意 Blender 5.x，可无头）：
    blender -b -P build_npc.py -- --outdir <glb目录> --blenddir <blend目录> \
        --poses npc_stand,npc_sit,npc_phone,npc_walkA,npc_walkB

**统一身体比例**：先用 npc_stand 的原始高度标定 body_scale（使其总高 = 1.70 m），
所有姿势都用这同一个 body_scale 缩放。所以五个人的体量一致，
坐姿/走路的身高差异只来自姿势本身。

产物：
    <outdir>/<pose>.glb           Y-up、米制、自包含
    <outdir>/obj/<pose>.obj+.mtl  （给 act2 的点云采样器 embed_model_v2 / bake_props_lit 用）
    <blenddir>/<pose>.blend       Blender 源文件
    <outdir>/npc_manifest.json    尺寸/三角数清单
"""
import argparse
import json
import os
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import npc_lib  # noqa: E402

ALL_POSES = ["npc_stand", "npc_sit", "npc_phone", "npc_walkA", "npc_walkB"]
STAND_H = 1.70

MAT_ROUGH = {"skin": 0.62, "hair": 0.55, "shirt": 0.85, "pants": 0.87, "shoes": 0.55}


def arg_parser():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("--outdir", default=os.path.dirname(os.path.abspath(__file__)))
    ap.add_argument("--blenddir", default="")
    ap.add_argument("--poses", default=",".join(ALL_POSES))
    ap.add_argument("--body-scale", type=float, default=None,
                    help="覆盖自动标定的 body_scale（一般不用）")
    a = ap.parse_args(argv)
    a.poses = [p.strip() for p in a.poses.split(",") if p.strip()]
    return a


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.unit_settings.system = "METRIC"
    sc.unit_settings.scale_length = 1.0
    sc.unit_settings.length_unit = "METERS"


def make_materials(pal):
    mats = {}
    for name in npc_lib.MATS:
        mat = bpy.data.materials.new(f"M_{name.title()}")
        mat.use_nodes = True
        nt = mat.node_tree
        bsdf = nt.nodes.get("Principled BSDF")
        if bsdf is None:
            bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
        lin = npc_lib.srgb_to_linear(pal[name])
        bsdf.inputs["Base Color"].default_value = (*lin, 1.0)
        bsdf.inputs["Roughness"].default_value = MAT_ROUGH[name]
        bsdf.inputs["Metallic"].default_value = 0.0
        for key in ("Specular IOR Level", "Specular"):
            if key in bsdf.inputs:
                bsdf.inputs[key].default_value = 0.25
                break
        mat.diffuse_color = (*lin, 1.0)
        mats[name] = mat
    return mats


def raw_height(m):
    zs = [v.z for v in m.v]
    return max(zs) - min(zs)


def normalize(mesh_data, scale):
    """z 底 → 0；x 居中；整体乘统一 body_scale。返回 (bbox_min, bbox_max)。"""
    vs = mesh_data.v
    minz = min(v.z for v in vs)
    for v in vs:
        v.z -= minz
        v *= scale
    cx = (min(v.x for v in vs) + max(v.x for v in vs)) / 2.0
    for v in vs:
        v.x -= cx
    mn = (min(v.x for v in vs), min(v.y for v in vs), min(v.z for v in vs))
    mx = (max(v.x for v in vs), max(v.y for v in vs), max(v.z for v in vs))
    return mn, mx


def make_object(pose, m, mn, mx, scale):
    me = bpy.data.meshes.new(pose)
    me.from_pydata([tuple(v) for v in m.v], [], [f for f, _ in m.f])
    me.update()
    obj = bpy.data.objects.new(pose, me)
    bpy.context.collection.objects.link(obj)
    mats = make_materials(npc_lib.PALETTES[pose])
    for name in npc_lib.MATS:
        me.materials.append(mats[name])
    for poly, (_, mi) in zip(me.polygons, m.f):
        poly.material_index = mi
        poly.use_smooth = True
    me.validate(verbose=False)
    me.update()
    nv, nf, _ = m.stats()
    return obj, {
        "pose": pose,
        "verts": nv,
        "faces": nf,
        "tris": sum(len(p.vertices) - 2 for p in me.polygons),
        "height_m": round(mx[2] - mn[2], 4),
        "bbox_min": [round(x, 4) for x in mn],
        "bbox_max": [round(x, 4) for x in mx],
        "width_m": round(mx[0] - mn[0], 4),
        "depth_m": round(mx[1] - mn[1], 4),
        "body_scale": round(scale, 6),
        "palette_srgb": npc_lib.PALETTES[pose],
        "cfg": npc_lib.DEFAULT_CFG,
    }


def op_filtered(op, **kwargs):
    """只传当前 Blender 版本认识的参数（跨版本安全）。"""
    props = set(op.get_rna_type().properties.keys())
    return op(**{k: v for k, v in kwargs.items() if k in props})


def export_all(obj, pose, outdir, blenddir):
    objdir = os.path.join(outdir, "obj")
    os.makedirs(objdir, exist_ok=True)
    for o in bpy.context.selected_objects:
        o.select_set(False)
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj

    glb = os.path.join(outdir, f"{pose}.glb")
    op_filtered(bpy.ops.export_scene.gltf,
                filepath=glb, export_format="GLB", use_selection=True,
                export_apply=True, export_yup=True, export_materials="EXPORT",
                export_texcoords=False, export_normals=True,
                export_cameras=False, export_lights=False,
                export_extras=False, export_animations=False)
    ob = os.path.join(objdir, f"{pose}.obj")
    op_filtered(bpy.ops.wm.obj_export,
                filepath=ob, export_selected_objects=True,
                apply_modifiers=True, export_materials=True,
                export_triangulated_mesh=True, export_normals=True,
                export_uv=False, export_colors=False,
                forward_axis="Y", up_axis="Z")
    out = {"glb": glb, "obj": ob, "mtl": os.path.join(objdir, f"{pose}.mtl")}

    if blenddir:
        os.makedirs(blenddir, exist_ok=True)
        bp = os.path.join(blenddir, f"{pose}.blend")
        for o in bpy.data.objects:
            o.select_set(o is obj)
        bpy.context.view_layer.objects.active = obj
        bpy.ops.wm.save_as_mainfile(filepath=bp, check_existing=False)
        out["blend"] = bp
    return out


def main():
    a = arg_parser()
    os.makedirs(a.outdir, exist_ok=True)

    # 1) 全部 mesh 先建好（同一进程，保证参数一致）
    meshes = {}
    for pose in ALL_POSES:
        if pose in a.poses:
            meshes[pose] = npc_lib.build(pose)
    if "npc_stand" not in meshes:
        meshes["npc_stand"] = npc_lib.build("npc_stand")

    # 2) 用站姿标定统一 body_scale（站姿总高 = 1.70 m）
    body_scale = a.body_scale or (STAND_H / raw_height(meshes["npc_stand"][0]))
    print(f"BODY_SCALE {body_scale:.6f}  (npc_stand raw "
          f"{raw_height(meshes['npc_stand'][0]):.4f} m -> {STAND_H:.2f} m)")

    manifest = {"generator": "build_npc.py", "unit": "meter",
                "axes": {"glb": "Y-up (glTF 标准)",
                         "obj": "Z-up (Blender 原生)，面朝 -Y",
                         "origin": "两踝中点正下方地面 z=0"},
                "body_scale": round(body_scale, 6),
                "assets": {}}

    # 3) 按统一 body_scale 缩放、导出
    for pose in a.poses:
        reset_scene()
        m, meta = meshes[pose]
        mn, mx = normalize(m, body_scale)
        obj, info = make_object(pose, m, mn, mx, body_scale)
        files = export_all(obj, pose, a.outdir, a.blenddir)
        for k, v in files.items():
            info[k] = v.replace("\\", "/")
        manifest["assets"][pose] = info
        print(json.dumps({k: info[k] for k in
                          ("pose", "height_m", "tris", "bbox_min", "bbox_max")},
                         ensure_ascii=False))

    mf = os.path.join(a.outdir, "npc_manifest.json")
    if os.path.exists(mf):
        old = json.load(open(mf, encoding="utf-8"))
        old.setdefault("assets", {}).update(manifest["assets"])
        old["body_scale"] = manifest["body_scale"]
        old["axes"] = manifest["axes"]
        manifest = old
    with open(mf, "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)
    print("MANIFEST", mf)


if __name__ == "__main__":
    main()
