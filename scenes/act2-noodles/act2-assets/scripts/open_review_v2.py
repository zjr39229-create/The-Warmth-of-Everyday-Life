"""Run in live Blender to append a new review scene; preserve all existing scenes."""
import bpy
from pathlib import Path
from mathutils import Vector
ROOT=Path(__file__).resolve().parents[1]
scene=bpy.data.scenes.new('Act2_FurnitureReview_v003')
scene.unit_settings.system='METRIC';scene.unit_settings.scale_length=1
for name,pos in [('T01_FoldingTable',(0,0,0)),('S02_BeigeStool',(-.9,-.15,0)),('S02_BeigeStool_Stack3',(.95,.1,0)),('B01_NoodleBowl',(.2,-.08,.46))]:
    with bpy.data.libraries.load(str(ROOT/'blend'/f'{name}.blend'),link=False) as (src,dst):dst.objects=[name]
    ob=dst.objects[0];scene.collection.objects.link(ob);ob.location=pos
scene['note']='Review layout only; per-asset deliveries have identity transforms. T01 height .460; S02 .300; stack .520.'
for win in bpy.context.window_manager.windows:
    win.scene=scene
    for area in win.screen.areas:
        if area.type=='VIEW_3D':
            sp=area.spaces.active;sp.shading.type='MATERIAL';sp.overlay.show_overlays=False
            sp.region_3d.view_rotation=Vector((1,-2,1.2)).to_track_quat('Z','Y')
            region=next(r for r in area.regions if r.type=='WINDOW')
            with bpy.context.temp_override(window=win,area=area,region=region):
                bpy.ops.object.select_all(action='SELECT');bpy.ops.view3d.view_selected(use_all_regions=False)
            area.tag_redraw()
bpy.data.libraries.write(str(ROOT/'blend'/'Act2_FurnitureReview_v003.blend'),{scene},fake_user=True)
print(scene.name,[(ob.name,list(ob.dimensions)) for ob in scene.objects])
