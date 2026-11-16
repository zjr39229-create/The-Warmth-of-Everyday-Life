"""Import the delivered GLB, frame it, and play idle in Blender. No source blend needed."""
import bpy
from pathlib import Path
from mathutils import Vector
path=Path(__file__).with_name('capsule_rig_v001.glb')
scene=bpy.data.scenes.new('Capsule_GLB_Playback');bpy.context.window.scene=scene
scene.unit_settings.system='METRIC';scene.unit_settings.scale_length=1
bpy.ops.import_scene.gltf(filepath=str(path),disable_bone_shape=True)
scene.render.fps=24;scene.frame_start=0;scene.frame_end=71;scene.frame_set(0)
for obj in scene.objects:obj.select_set(False)
for area in bpy.context.screen.areas:
 if area.type=='VIEW_3D':
  space=area.spaces.active;space.shading.type='SOLID';space.shading.color_type='VERTEX'
  space.overlay.show_overlays=False
  space.region_3d.view_location=Vector((0,0,.85));space.region_3d.view_distance=3.0
  space.region_3d.view_rotation=Vector((3,-6,1.6)).to_track_quat('Z','Y')
  space.region_3d.view_perspective='ORTHO'
if not bpy.app.background and not bpy.context.screen.is_animation_playing:
 bpy.ops.screen.animation_play()
print('Playing delivered GLB: idle, 24 fps, frames 0..71. Frame 72 equals frame 0. Space pauses.')
