# -*- coding: utf-8 -*-
"""render_previews.py —— NPC 自检图渲染（Cycles，无头可跑）

产出：
    docs/previews/npc-lineup.png   五人并排（正交、无俯仰 → 高度可直接对比，带 1.70/1.25 参考线）
    docs/previews/npc-scale.png    与桌椅同尺度的对比图（0.745 m 桌面方块 + 0.46 m 旧值 + 标尺）

用法：
    blender -b -P render_previews.py -- [--outdir docs/previews] [--check]
        --check  额外输出 .tmp/npc/check-<pose>-{front,side,34,head}.png 供造型自检
"""
import argparse
import math
import os
import sys

import bpy
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", "..", "..", ".."))
BLEND = os.path.join(ROOT, "assets_src", "blender", "npc")
FONT_CANDIDATES = ["C:/Windows/Fonts/msyh.ttc", "C:/Windows/Fonts/msyhbd.ttc",
                   "C:/Windows/Fonts/simhei.ttf"]

# 站位方案：走 A / 走 B / 站 / 坐吃 / 坐看手机
LINEUP = [
    ("npc_walkA", -1.80, 0.0),
    ("npc_walkB", -0.90, 0.0),
    ("npc_stand", 0.00, 0.0),
    ("npc_sit", 0.92, 0.0),
    ("npc_phone", 1.84, 0.0),
]
LABELS = {
    "npc_stand": "站立 1.70 m",
    "npc_sit": "坐·吃 1.25 m",
    "npc_phone": "坐·手机 1.31 m",
    "npc_walkA": "走 A 1.70 m",
    "npc_walkB": "走 B 1.70 m",
}
SCALE_LAYOUT = [("npc_sit", -0.95), ("npc_stand", 0.10)]


def parse():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("--outdir", default=os.path.join(ROOT, "docs", "previews"))
    ap.add_argument("--checkdir", default=os.path.join(ROOT, ".tmp", "npc"))
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--only", default="")
    ap.add_argument("--samples", type=int, default=64)
    return ap.parse_args(argv)


# ---------------------------------------------------------------- 场景
def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.unit_settings.system = "METRIC"
    sc.render.engine = "CYCLES"
    sc.cycles.samples = 64
    sc.cycles.use_denoising = True
    sc.cycles.device = "GPU"
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
        for dt in ("OPTIX", "CUDA", "HIP", "METAL", "ONEAPI"):
            try:
                prefs.compute_device_type = dt
                prefs.get_devices()
                if any(d.type != "CPU" for d in prefs.devices):
                    break
            except Exception:
                continue
    except Exception:
        pass
    sc.render.film_transparent = False
    sc.view_settings.view_transform = "Standard"
    sc.view_settings.look = "None"
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_mode = "RGB"
    return sc


def world_bg(rgb):
    w = bpy.data.worlds.new("W")
    bpy.context.scene.world = w
    w.use_nodes = True
    bg = w.node_tree.nodes["Background"]
    bg.inputs[0].default_value = (*rgb, 1.0)
    bg.inputs[1].default_value = 1.0


def area_light(name, loc, target, energy, size, color=(1.0, 0.97, 0.93)):
    ld = bpy.data.lights.new(name, "AREA")
    ld.energy = energy
    ld.size = size
    ld.color = color
    ob = bpy.data.objects.new(name, ld)
    bpy.context.collection.objects.link(ob)
    ob.location = loc
    d = Vector(target) - Vector(loc)
    ob.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    return ob


def sun(name, rot_deg, energy, angle_deg=12.0, color=(1.0, 0.97, 0.92)):
    ld = bpy.data.lights.new(name, "SUN")
    ld.energy = energy
    ld.angle = math.radians(angle_deg)
    ld.color = color
    ob = bpy.data.objects.new(name, ld)
    bpy.context.collection.objects.link(ob)
    ob.rotation_euler = tuple(math.radians(a) for a in rot_deg)
    return ob


def floor(z=0.0, size=24.0, color=(0.72, 0.72, 0.72)):
    me = bpy.data.meshes.new("floor")
    s = size / 2
    me.from_pydata([(-s, -s, z), (s, -s, z), (s, s, z), (-s, s, z)], [], [(0, 1, 2, 3)])
    me.update()
    ob = bpy.data.objects.new("Floor", me)
    bpy.context.collection.objects.link(ob)
    ob.data.materials.append(simple_mat("M_Floor", color, rough=1.0))
    return ob


def simple_mat(name, srgb, rough=0.8):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    b = mat.node_tree.nodes.get("Principled BSDF")
    b.inputs["Base Color"].default_value = (*[c ** 2.2 for c in srgb], 1.0)
    b.inputs["Roughness"].default_value = rough
    return mat


def append_pose(pose):
    """从 assets_src 的 .blend 里取出（真正交付的）物体。"""
    path = os.path.join(BLEND, pose + ".blend")
    with bpy.data.libraries.load(path, link=False) as (src, dst):
        dst.objects = list(src.objects)
    objs = []
    for o in dst.objects:
        if o is None:
            continue
        bpy.context.collection.objects.link(o)
        objs.append(o)
    return objs


def place(objs, x, y=0.0, z=0.0, rz=0.0):
    for o in objs:
        o.location.x += x
        o.location.y += y
        o.location.z += z
        o.rotation_euler.z += math.radians(rz)


def stool(x, y=0.02, h=0.45, r=0.155):
    """圆塑料凳占位（只是预览参照物，不进资产）。"""
    me = bpy.data.meshes.new("stool")
    import bmesh
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=16,
                          radius1=r * 0.92, radius2=r, depth=h)
    bm.to_mesh(me)
    bm.free()
    me.update()
    ob = bpy.data.objects.new("StoolProxy", me)
    bpy.context.collection.objects.link(ob)
    ob.location = (x, y, h / 2)
    ob.data.materials.append(simple_mat("M_StoolProxy", (0.70, 0.63, 0.56), 0.6))
    return ob


def box(name, x, w, d, h, color, y=0.0):
    me = bpy.data.meshes.new(name)
    hw, hd = w / 2, d / 2
    vs = [(-hw, -hd, 0), (hw, -hd, 0), (hw, hd, 0), (-hw, hd, 0),
          (-hw, -hd, h), (hw, -hd, h), (hw, hd, h), (-hw, hd, h)]
    fs = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5),
          (2, 3, 7, 6), (3, 0, 4, 7)]
    me.from_pydata(vs, [], fs)
    me.update()
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    ob.location = (x, y, 0.0)
    ob.data.materials.append(simple_mat("M_" + name, color, 0.85))
    return ob


def hline(name, z, x0, x1, y, thick=0.008, color=(0.42, 0.42, 0.44)):
    """水平参考线（正交 + 相机无俯仰时，同一 z 在图上就是同一水平高度）。"""
    ob = box(name, (x0 + x1) / 2, x1 - x0, 0.01, thick, color, y=y)
    ob.location.z = z - thick / 2
    return ob


def text(body, x, z, size=0.075, color=(0.06, 0.06, 0.06), y=-0.75, align="CENTER"):
    cu = bpy.data.curves.new("t_" + body, "FONT")
    cu.body = body
    cu.size = size
    cu.align_x = align
    cu.align_y = "CENTER"
    for fp in FONT_CANDIDATES:
        if os.path.exists(fp):
            try:
                cu.font = bpy.data.fonts.load(fp)
                break
            except Exception:
                pass
    ob = bpy.data.objects.new("T_" + body, cu)
    bpy.context.collection.objects.link(ob)
    ob.location = (x, y, z)
    ob.rotation_euler = (math.radians(90), 0, 0)
    m = bpy.data.materials.new("M_text_" + body)
    m.use_nodes = True
    b = m.node_tree.nodes.get("Principled BSDF")
    b.inputs["Base Color"].default_value = (*[c ** 2.2 for c in color], 1.0)
    b.inputs["Roughness"].default_value = 1.0
    ob.data.materials.append(m)
    return ob


def camera(loc, target, lens=None, ortho_scale=None, res=(1920, 1080)):
    cd = bpy.data.cameras.new("Cam")
    if lens:
        cd.lens = lens
    if ortho_scale:
        cd.type = "ORTHO"
        cd.ortho_scale = ortho_scale
    ob = bpy.data.objects.new("Cam", cd)
    bpy.context.collection.objects.link(ob)
    ob.location = loc
    d = Vector(target) - Vector(loc)
    ob.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.camera = ob
    sc = bpy.context.scene
    sc.render.resolution_x, sc.render.resolution_y = res
    sc.render.resolution_percentage = 100
    return ob


def render(path, samples=None):
    sc = bpy.context.scene
    if samples:
        sc.cycles.samples = samples
    os.makedirs(os.path.dirname(path), exist_ok=True)
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    print("RENDERED", path)


# ---------------------------------------------------------------- 三张图
def do_lineup(outdir, samples):
    """五人并排。正交 + 相机水平（无俯仰）→ 屏上高度 = 世界高度，可量。"""
    reset()
    world_bg((0.87, 0.87, 0.885))
    floor(0.0, 30.0, (0.72, 0.72, 0.73))
    sun("sun", (58, 8, 24), 1.5, 18.0)
    area_light("fill", (3.0, -4.2, 2.4), (0, 0, 1.0), 180, 3.4, (0.92, 0.95, 1.0))
    area_light("rim", (-2.0, 3.6, 2.8), (0, 0, 1.2), 150, 3.0)

    for pose, x, rz in LINEUP:
        objs = append_pose(pose)
        place(objs, x, 0.0, 0.0, rz)
        if pose in ("npc_sit", "npc_phone"):
            stool(x)
        tz = {"npc_sit": 1.40, "npc_phone": 1.46}.get(pose, 1.83)
        text(LABELS.get(pose, pose), x, tz, 0.062, (0.09, 0.09, 0.10), y=-0.30)

    # 参考线：1.70（站立/走路头顶）与 1.25（坐·吃头顶）
    for z, lab in ((1.70, "1.70 m"), (1.25, "1.25 m")):
        hline("ref%d" % int(z * 100), z, -2.60, 2.52, 0.62)
        text(lab, 2.04, z + 0.045, 0.048, (0.33, 0.33, 0.35), y=-0.10, align="LEFT")

    # 正交、相机与目标同高（无俯仰），yaw 20°
    cx, cz, d, yaw = -0.05, 0.96, 9.0, 32.0
    ya = math.radians(yaw)
    camera((cx - d * math.sin(ya), -d * math.cos(ya), cz), (cx, 0.0, cz),
           ortho_scale=5.45, res=(2400, 1000))
    render(os.path.join(outdir, "npc-lineup.png"), samples)


def do_scale(outdir, samples):
    """与现场桌椅同尺度：0.46 m 桌面（实测）+ 0.45 凳面 + 1.70/1.25 身高 + 标尺。"""
    reset()
    world_bg((0.90, 0.90, 0.91))
    floor(0.0, 24.0, (0.74, 0.74, 0.75))
    sun("sun", (66, 4, 12), 1.4, 10.0)
    area_light("fill", (1.8, -4.2, 1.8), (0, 0, 0.9), 170, 3.2, (0.95, 0.96, 1.0))

    for pose, x in SCALE_LAYOUT:
        objs = append_pose(pose)
        place(objs, x, 0.0, 0.0, 0.0)
        if pose == "npc_sit":
            stool(x)

    # 桌面方块：0.46 m（T01 折叠桌，沿 UP 实测）—— 坐姿的手刚好落在它上面
    box("Table46", -1.62, 0.50, 0.40, 0.43, (0.44, 0.47, 0.43))
    box("TableTop46", -1.62, 0.56, 0.46, 0.03, (0.36, 0.40, 0.36)).location.z = 0.43
    hline("tableline", 0.460, -2.10, -1.30, 0.62, 0.006, (0.55, 0.32, 0.30))

    # 标尺：0–2.0 m，每 10 cm 一格
    ruler_x = 1.62
    me = bpy.data.meshes.new("ruler")
    me.from_pydata([(ruler_x - 0.010, 0.0, 0.0), (ruler_x + 0.010, 0.0, 0.0),
                    (ruler_x + 0.010, 0.0, 2.0), (ruler_x - 0.010, 0.0, 2.0)],
                   [], [(0, 1, 2, 3)])
    me.update()
    rob = bpy.data.objects.new("Ruler", me)
    bpy.context.collection.objects.link(rob)
    rob.data.materials.append(simple_mat("M_ruler", (0.30, 0.30, 0.31), 0.9))
    rob.location.y = -0.02
    for i in range(1, 21):
        ln = 0.045 if i % 5 else 0.085
        b = box(f"tick{i}", ruler_x - ln / 2 - 0.010, ln, 0.010, 0.005,
                (0.22, 0.22, 0.23), y=-0.045)
        b.location.z = i * 0.10

    text("站立 1.70 m", 0.15, 1.84, 0.066)
    text("坐姿头顶 1.25 m", -0.95, 1.40, 0.066)
    text("桌面 0.46 m（T01 实测）", -1.62, 0.60, 0.050)
    text("凳面 0.45 m", -1.05, 0.02, 0.046)
    for z, lab in ((0.46, "0.46 桌面"), (0.56, "0.56 手"),
                   (1.25, "1.25 坐头顶"), (1.70, "1.70 站立")):
        text(lab, ruler_x + 0.045, z, 0.044, (0.15, 0.15, 0.16),
             y=-0.06, align="LEFT")

    camera((0.02, -9.0, 1.16), (0.02, 0.0, 1.16), ortho_scale=4.05, res=(2000, 1200))
    render(os.path.join(outdir, "npc-scale.png"), samples)


def do_check(checkdir, samples):
    for pose in ["npc_stand", "npc_sit", "npc_phone", "npc_walkA", "npc_walkB"]:
        reset()
        world_bg((0.82, 0.82, 0.83))
        floor(0.0, 12.0, (0.74, 0.74, 0.75))
        sun("sun", (55, 0, 25), 1.7, 15.0)
        area_light("fill", (2.0, -3.0, 2.0), (0, 0, 1.0), 160, 3.0)
        objs = append_pose(pose)
        if pose in ("npc_sit", "npc_phone"):
            stool(0.0)
        cam = camera((0, -3.8, 0.95), (0, 0, 0.95), lens=55, res=(720, 900))
        shots = [("front", (0, -3.8, 0.95), (0, 0, 0.95)),
                 ("side", (3.8, 0.0, 0.95), (0, 0, 0.95)),
                 ("34", (-2.7, -2.7, 1.85), (0, 0, 0.92))]
        hz = 1.585 if pose in ("npc_stand", "npc_walkA", "npc_walkB") else 1.15
        hy = -0.02 if pose in ("npc_stand", "npc_walkA", "npc_walkB") else -0.26
        shots += [("head", (hy - 0.75, -1.55, hz + 0.10), (0, hy, hz)),
                  ("head34", (-0.95, -1.25, hz + 0.22), (0, hy, hz))]
        for tag, loc, tgt in shots:
            cam.location = loc
            d = Vector(tgt) - Vector(loc)
            cam.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
            render(os.path.join(checkdir, f"check-{pose}-{tag}.png"), 40)


def main():
    a = parse()
    os.makedirs(a.outdir, exist_ok=True)
    if a.check:
        do_check(a.checkdir, a.samples)
    if a.only in ("", "lineup"):
        do_lineup(a.outdir, a.samples)
    if a.only in ("", "scale"):
        do_scale(a.outdir, a.samples)


if __name__ == "__main__":
    main()
