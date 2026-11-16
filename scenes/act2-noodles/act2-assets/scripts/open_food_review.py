"""Add two review scenes to live Blender without clearing the user's scene."""
import bpy,math
from pathlib import Path
from mathutils import Vector
ROOT=Path(__file__).resolve().parents[1]
sc=bpy.data.scenes.new('Act2_Food_FourStates_Review');bpy.context.window.scene=sc
sc.unit_settings.system='METRIC'
for i in range(4):
    before=set(sc.objects)
    bpy.ops.import_scene.gltf(filepath=str(ROOT/'glb'/f'F01_State_S{i}.glb'))
    objs=set(sc.objects)-before
    parent=bpy.data.objects.new(f'S{i}_BowlOrigin',None);sc.collection.objects.link(parent)
    parent.rotation_euler.x=-math.pi/2;parent.location.x=(i-1.5)*.25
    for o in objs:
        if o.parent is None:o.parent=parent
    d=bpy.data.curves.new(f'S{i}_Label','FONT');d.body=f'S{i} / {[30,22,14,5][i]}';d.size=.025;d.align_x='CENTER'
    label=bpy.data.objects.new(f'S{i}_Label',d);sc.collection.objects.link(label);label.location=((i-1.5)*.25,-.16,.002)
cd=bpy.data.cameras.new('FourStates_Camera');cam=bpy.data.objects.new('FourStates_Camera',cd);sc.collection.objects.link(cam);sc.camera=cam
cam.location=(0,-1,1.4);cam.rotation_euler=(Vector((0,0,.025))-cam.location).to_track_quat('-Z','Y').to_euler();cd.type='ORTHO';cd.ortho_scale=1.1
sc.render.resolution_x=1600;sc.render.resolution_y=700
with bpy.data.libraries.load(str(ROOT/'blend'/'A_F02_Lift.blend'),link=False) as (src,dst):dst.scenes=[n for n in src.scenes if n=='A_F02_Lift']
if dst.scenes:
    motion=dst.scenes[0];motion.name='Act2_Food_Lift_Review';motion.frame_set(38,subframe=.4)
bpy.context.view_layer.update()
for screen in bpy.data.screens:
    for area in screen.areas:
        if area.type=='VIEW_3D':
            area.spaces.active.shading.type='MATERIAL';area.spaces.active.region_3d.view_perspective='CAMERA'
print('Added Act2_Food_FourStates_Review and Act2_Food_Lift_Review; existing scenes preserved.')
