import bpy,sys,json,shutil
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
from common import ROOT,srgb,previews
S=json.loads((ROOT/'spec.json').read_text(encoding='utf-8'))
bpy.ops.wm.open_mainfile(filepath=str(ROOT/'blend/Round3_Bottle.blend'))
o=bpy.data.objects['P03_WaterBottle'];col=o.data.color_attributes['Col']
for loop in o.data.loops:
    z=o.data.vertices[loop.vertex_index].co.z
    c=S['P03']['label_colour'] if .070-1e-6<=z<=.119+1e-6 else S['P03']['body_colour'] if z<.174 else [.92,.94,.94]
    col.data[loop.index].color=tuple(srgb(x) for x in c)+(1,)
bpy.ops.object.select_all(action='DESELECT');o.select_set(True);bpy.context.view_layer.objects.active=o
bpy.ops.wm.obj_export(filepath=str(ROOT/'obj/P03_WaterBottle.obj'),export_selected_objects=True,forward_axis='NEGATIVE_Y',up_axis='Z',export_triangulated_mesh=True,export_colors=True)
bpy.ops.export_scene.gltf(filepath=str(ROOT/'glb/P03_WaterBottle.glb'),use_selection=True,use_active_scene=True,export_yup=False,export_animations=False)
# Reuse existing preview rig so lighting is unchanged.
sc=bpy.context.scene;cam=sc.camera;from mathutils import Vector
target=Vector((0,0,.095))
for label,d in [('front',(0,-3,0)),('side',(3,0,0)),('45',(2,-2,0)),('detail',(2,-2,1.8))]:
    cam.location=target+Vector(d)*.19;cam.rotation_euler=(target-cam.location).to_track_quat('-Z','Y').to_euler();sc.render.filepath=str(ROOT/'preview'/f'P03_WaterBottle_{label}.png');bpy.ops.render.render(write_still=True)
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/'blend/Round3_Bottle.blend'));shutil.copy2(ROOT/'blend/Round3_Bottle.blend',ROOT/'blend/P03_WaterBottle.blend')
