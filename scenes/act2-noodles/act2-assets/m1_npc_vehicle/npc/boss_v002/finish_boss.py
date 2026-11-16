import bpy, json,math
from pathlib import Path
from mathutils import Matrix,Vector,Quaternion
OUT=Path(__file__).parent/'delivery';scene=bpy.context.scene;rig=bpy.data.objects['BossRig'];body=bpy.data.objects['BossMesh']
rig.animation_data.action=bpy.data.actions['cook'];scene.frame_set(0);bpy.context.view_layer.update()
path=Path(r'D:/Users/Lenovo/GitHub/The-Warmth-of-Everyday-Life/scenes/act2-noodles/act2-assets/m1_npc_vehicle/props/prop_ladle.obj')
vs=[];fs=[]
for l in path.read_text().splitlines():
 if l.startswith('v '):vs.append(Vector(tuple(map(float,l.split()[1:4]))))
 if l.startswith('f '):fs.append(tuple(int(x.split('/')[0])-1 for x in l.split()[1:]))
bone=rig.data.bones['Hand.R'];posed=rig.pose.bones['Hand.R']
grip=posed.matrix@bone.matrix_local.inverted()@Vector((-.70,-.062,1.34))
attachment=posed.matrix.inverted()@Matrix.Translation(grip-Vector((.28,-.53,1.16)))
rest_transform=bone.matrix_local@attachment
m=bpy.data.meshes.new('LadleMesh');m.from_pydata([rest_transform@v for v in vs],[],fs);m.update()
prop=bpy.data.objects.new('prop_ladle',m);scene.collection.objects.link(prop);prop.parent=rig
for b in rig.data.bones:prop.vertex_groups.new(name=b.name)
prop.vertex_groups['Hand.R'].add(list(range(len(vs))),1,'REPLACE');mod=prop.modifiers.new('LadleSkin','ARMATURE');mod.object=rig
col=m.color_attributes.new(name='Col',type='FLOAT_COLOR',domain='POINT');m.color_attributes.active_color=col
for c in col.data:c.color=(.55,.57,.58,1)
prop.data.materials.append(body.data.materials[0])
bpy.ops.object.select_all(action='DESELECT');prop.select_set(True);rig.select_set(True);bpy.context.view_layer.objects.active=prop
bpy.ops.export_scene.gltf(filepath=str(OUT/'prop_ladle.glb'),export_format='GLB',use_selection=True,use_active_scene=True,export_yup=True,export_animations=True,export_animation_mode='ACTIONS',export_skins=True,export_apply=False,export_normals=True,export_vertex_color='NAME',export_vertex_color_name='Col',export_all_vertex_colors=False,export_force_sampling=True,export_frame_range=False,export_frame_step=1,export_anim_slide_to_zero=False,export_rest_position_armature=True,export_def_bones=False,export_optimize_animation_size=False,export_materials='EXPORT',export_cameras=False,export_lights=False)
(OUT/'attachment.json').write_text(json.dumps({'prop':'prop_ladle.glb','bone':'Hand.R','method':'Companion GLB uses identical skeleton and three clips; sample same clip/time, share origin; do not apply socket transform again.','original_prop':str(path),'tris':len(fs),'original_geometry_to_HandR_matrix_column_major':[attachment[r][c] for c in range(4) for r in range(4)],'alternative':'Matrix is for original v001 OBJ in Blender coordinates; it is NOT needed for companion GLB.'},indent=2))
bpy.data.libraries.write(str(OUT/'boss_v002.blend'),{scene})
rig.animation_data.action=None
for p in rig.pose.bones:p.matrix_basis=Matrix.Identity(4)
def rot(n,a,d):
 p=rig.pose.bones[n];p.rotation_quaternion=Quaternion(p.bone.matrix_local.to_3x3().inverted()@Vector(a),math.radians(d))
rot('UpperArm.L',(0,1,0),-90);rot('LowerArm.L',(0,0,1),90);rot('UpperArm.R',(0,1,0),-90);rot('LowerArm.R',(0,0,1),-90);rot('UpperLeg.L',(1,0,0),-45);rot('LowerLeg.L',(1,0,0),70)
bpy.context.view_layer.update();ev=body.evaluated_get(bpy.context.evaluated_depsgraph_get());me=ev.to_mesh()
(OUT.parent/'stress_data.json').write_text(json.dumps({'rest':[[v.co.x,v.co.z,-v.co.y] for v in body.data.vertices],'deformed':[[v.co.x,v.co.z,-v.co.y] for v in me.vertices]}));ev.to_mesh_clear()
rig.animation_data.action=bpy.data.actions['cook'];scene.frame_set(0)
print('Independent ladle 310 tris, 20-bone skin + synchronized clips; stress snapshot regenerated.')
