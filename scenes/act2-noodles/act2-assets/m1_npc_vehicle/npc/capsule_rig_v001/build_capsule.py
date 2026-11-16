"""Original procedural capsule rig. Blender 5.x. No third-party model assets.
blender --background --python build_capsule.py -- --outdir /absolute/output
Creates an isolated scene; does not clear or overwrite the user's scene.
"""
import bpy, bmesh, math, json, sys, argparse
from pathlib import Path
from mathutils import Vector, Matrix, Quaternion
ap=argparse.ArgumentParser(); ap.add_argument('--outdir',default=str(Path(__file__).parent/'delivery'))
args=ap.parse_args(sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else [])
OUT=Path(args.outdir); OUT.mkdir(parents=True,exist_ok=True)
scene=bpy.data.scenes.new('Capsule_Rig_M1_v001'); bpy.context.window.scene=scene
scene.unit_settings.system='METRIC'; scene.unit_settings.scale_length=1
scene.render.fps=24; scene.frame_start=0; scene.frame_end=72

def activate(o):
 bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active=o
def apply(o,m):
 activate(o); bpy.ops.object.modifier_apply(modifier=m.name)
parts=[]
def ell(name,p,r):
 bpy.ops.mesh.primitive_uv_sphere_add(segments=16,ring_count=12,location=p)
 o=bpy.context.object; o.name=name; o.scale=r
 bpy.ops.object.transform_apply(location=True,rotation=True,scale=True); parts.append(o)
def capsule(name,a,b,r):
 a,b=Vector(a),Vector(b); d=b-a
 bpy.ops.mesh.primitive_cylinder_add(vertices=16,radius=r,depth=d.length,location=(a+b)/2)
 o=bpy.context.object; o.name=name; o.rotation_mode='QUATERNION'; o.rotation_quaternion=d.to_track_quat('Z','Y')
 bpy.ops.object.transform_apply(location=True,rotation=True,scale=True); parts.append(o)
 ell(name+'_a',a,(r,r,r)); ell(name+'_b',b,(r,r,r))
ell('head',(0,0,1.58),(.108,.105,.12))
capsule('neck',(0,0,1.37),(0,0,1.48),.054)
ell('chest',(0,0,1.185),(.205,.118,.245))
ell('pelvis',(0,0,.895),(.16,.115,.185))
ell('waist',(0,0,1.04),(.155,.108,.16))
for side in (-1,1):
 capsule('upperarm',(side*.17,0,1.34),(side*.43,0,1.34),.066)
 capsule('forearm',(side*.43,0,1.34),(side*.65,0,1.34),.052)
 ell('mitten',(side*.70,0,1.34),(.075,.044,.046))
 capsule('thigh',(side*.105,0,.87),(side*.105,0,.48),.078)
 capsule('shin',(side*.105,0,.48),(side*.105,0,.115),.058)
 ell('foot',(side*.105,-.048,.055),(.067,.132,.055))
bpy.ops.object.select_all(action='DESELECT')
for o in parts:o.select_set(True)
bpy.context.view_layer.objects.active=parts[0]; bpy.ops.object.join(); obj=parts[0]; obj.name='CapsuleMesh'
m=obj.modifiers.new('union_capsules','REMESH'); m.mode='VOXEL'; m.voxel_size=.015; apply(obj,m)
m=obj.modifiers.new('soft_junctions','SMOOTH'); m.factor=1.25; m.iterations=5; apply(obj,m)
obj.data.calc_loop_triangles(); m=obj.modifiers.new('triangle_budget','DECIMATE'); m.ratio=min(1,5200/len(obj.data.loop_triangles)); apply(obj,m)
bm=bmesh.new(); bm.from_mesh(obj.data); bmesh.ops.triangulate(bm,faces=list(bm.faces)); bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces)); bm.to_mesh(obj.data); bm.free()
# exact rest grounding and height, preserving bilateral symmetry after voxelization
lo=min(v.co.z for v in obj.data.vertices); hi=max(v.co.z for v in obj.data.vertices)
for v in obj.data.vertices:v.co.z=(v.co.z-lo)*1.7/(hi-lo)
scene.cursor.location=(0,0,0); activate(obj); bpy.ops.object.origin_set(type='ORIGIN_CURSOR')
for p in obj.data.polygons:p.use_smooth=True

spec=[]
def bone(n,p,h,t):spec.append((n,p,h,t))
bone('Root',None,(0,0,0),(0,0,.15)); bone('Hips','Root',(0,0,.88),(0,0,1.0))
bone('Spine','Hips',(0,0,1.0),(0,0,1.16)); bone('Chest','Spine',(0,0,1.16),(0,0,1.36))
bone('Neck','Chest',(0,0,1.36),(0,0,1.47)); bone('Head','Neck',(0,0,1.47),(0,0,1.69))
for side,s in [('L',1),('R',-1)]:
 bone('Shoulder.'+side,'Chest',(s*.035,0,1.34),(s*.19,0,1.34))
 bone('UpperArm.'+side,'Shoulder.'+side,(s*.19,0,1.34),(s*.43,0,1.34))
 bone('LowerArm.'+side,'UpperArm.'+side,(s*.43,0,1.34),(s*.65,0,1.34))
 bone('Hand.'+side,'LowerArm.'+side,(s*.65,0,1.34),(s*.755,0,1.34))
 bone('UpperLeg.'+side,'Hips',(s*.105,0,.88),(s*.105,0,.48))
 bone('LowerLeg.'+side,'UpperLeg.'+side,(s*.105,0,.48),(s*.105,0,.10))
 bone('Foot.'+side,'LowerLeg.'+side,(s*.105,0,.10),(s*.105,-.145,.055))
arm=bpy.data.armatures.new('CapsuleSkeleton'); rig=bpy.data.objects.new('CapsuleRig',arm); scene.collection.objects.link(rig)
activate(rig); bpy.ops.object.mode_set(mode='EDIT')
for n,p,h,t in spec:
 b=arm.edit_bones.new(n); b.head=h; b.tail=t
 if p:b.parent=arm.edit_bones[p]
bpy.ops.object.mode_set(mode='OBJECT'); rig.show_in_front=True
# Keep Root in the exported 20-joint skin even though it has no direct vertices.
for b in arm.bones:b.use_deform=True
for n,p,h,t in spec:obj.vertex_groups.new(name=n)
def smooth(t):
 t=max(0,min(1,t)); return t*t*(3-2*t)
def blend(a,b,t):
 t=smooth(t); return {a:1-t,b:t}
def axial(x,anchors):
 if x<=anchors[0][0]:return {anchors[0][1]:1}
 for (v,a),(w,b) in zip(anchors,anchors[1:]):
  if x<=w:return blend(a,b,(x-v)/(w-v))
 return {anchors[-1][1]:1}
def torso(z):return axial(z,[(.94,'Hips'),(1.07,'Spine'),(1.24,'Chest'),(1.40,'Neck'),(1.49,'Head')])
for v in obj.data.vertices:
 x,y,z=v.co; ax=abs(x); side='L' if x>=0 else 'R'
 if z<.91:
  weights=axial(z,[(.115,'Foot.'+side),(.20,'LowerLeg.'+side),(.415,'LowerLeg.'+side),(.55,'UpperLeg.'+side),(.77,'UpperLeg.'+side),(.90,'Hips')])
 elif z>1.22 and ax>.145:
  aw=axial(ax,[(.145,'Chest'),(.20,'Shoulder.'+side),(.265,'UpperArm.'+side),(.375,'UpperArm.'+side),(.48,'LowerArm.'+side),(.61,'LowerArm.'+side),(.69,'Hand.'+side)])
  t=smooth((ax-.145)/.065); weights={k:w*(1-t) for k,w in torso(z).items()}
  for k,w in aw.items():weights[k]=weights.get(k,0)+w*t
 else:weights=torso(z)
 weights=dict(sorted(((k,w) for k,w in weights.items() if w>1e-7),key=lambda p:-p[1])[:4]); total=sum(weights.values())
 for k,w in weights.items():obj.vertex_groups[k].add([v.index],w/total,'REPLACE')
mod=obj.modifiers.new('Skin','ARMATURE'); mod.object=rig; mod.use_deform_preserve_volume=False
obj.parent=rig
# Bone-heat binding across the fused surface avoids shoulder/crotch discontinuities.
# The analytic groups above are replaced, not mixed with the heat solution.
obj.vertex_groups.clear(); obj.modifiers.remove(mod)
rig.data.bones['Root'].use_deform=False
activate(rig); obj.select_set(True); bpy.ops.object.parent_set(type='ARMATURE_AUTO')
rig.data.bones['Root'].use_deform=True
activate(obj); bpy.ops.object.vertex_group_limit_total(limit=4); bpy.ops.object.vertex_group_normalize_all(lock_active=False)
for v in obj.data.vertices:
 if v.co.z<.105:
  for g in obj.vertex_groups:g.remove([v.index])
  obj.vertex_groups['Foot.'+('L' if v.co.x>=0 else 'R')].add([v.index],1,'REPLACE')
def srgb(c):return c/12.92 if c<=.04045 else ((c+.055)/1.055)**2.4
palette={'skin':'cfa987','upper':'619c9a','pants':'3d5069'}
cols={k:tuple(srgb(int(h[i:i+2],16)/255) for i in (0,2,4))+(1,) for k,h in palette.items()}
col=obj.data.color_attributes.new(name='Col',type='FLOAT_COLOR',domain='POINT')
obj.data.color_attributes.active_color=col
for v in obj.data.vertices:
 x,y,z=v.co; region='skin' if z>1.43 or (abs(x)>.66 and z>1.2) else ('pants' if z<.94 else 'upper')
 col.data[v.index].color=cols[region]
mat=bpy.data.materials.new('CapsuleVertexColor'); mat.use_nodes=True
bs=next(n for n in mat.node_tree.nodes if n.type=='BSDF_PRINCIPLED'); vc=mat.node_tree.nodes.new('ShaderNodeVertexColor'); vc.layer_name='Col'
mat.node_tree.links.new(vc.outputs['Color'],bs.inputs['Base Color']); bs.inputs['Roughness'].default_value=.85; obj.data.materials.append(mat)

def rotation_world(name,axis,angle):
 p=rig.pose.bones[name]; localaxis=p.bone.matrix_local.to_3x3().inverted()@Vector(axis)
 p.rotation_quaternion=Quaternion(localaxis,angle)
def set_segment(name,head,tail):
 p=rig.pose.bones[name]; rest=p.bone.matrix_local
 q=(Vector(p.bone.tail_local)-Vector(p.bone.head_local)).rotation_difference(Vector(tail)-Vector(head))
 p.matrix=Matrix.Translation(Vector(head))@q.to_matrix().to_4x4()@rest.to_3x3().to_4x4()
 bpy.context.view_layer.update()
def pose(frame):
 # exact endpoint copy: do not rely on sin(2*pi) rounding
 phase=2*math.pi*(frame%72)/72; breath=(1-math.cos(phase))/2; sway=.01*math.cos(phase)
 for p in rig.pose.bones:p.rotation_mode='QUATERNION'; p.matrix_basis=Matrix.Identity(4)
 rig.pose.bones['Hips'].location=(sway,-.006,0) # local +Y is world +Z
 rotation_world('Spine',(0,1,0),math.radians(.55)*math.sin(phase))
 rig.pose.bones['Chest'].scale=(1+.012*breath,1+.006*breath,1+.032*breath)
 rotation_world('Chest',(1,0,0),math.radians(.5)*math.sin(phase))
 rotation_world('Neck',(0,1,0),math.radians(.4)*math.cos(phase))
 rotation_world('Head',(0,0,1),math.radians(2)*math.cos(phase))
 for side,s in [('L',1),('R',-1)]:
  rotation_world('Shoulder.'+side,(0,1,0),s*math.radians(15))
  rotation_world('UpperArm.'+side,(0,1,0),s*math.radians(57+.3*math.sin(phase)))
  rotation_world('LowerArm.'+side,(0,0,1),s*math.radians(-7))
 bpy.context.view_layer.update()
 for side,s in [('L',1),('R',-1)]:
  hip=Vector((s*.105+sway,0,.874)); ankle=Vector((s*.105,0,.10)); d=ankle-hip; dist=d.length; direction=d.normalized()
  l1,l2=.40,.38; along=(l1*l1-l2*l2+dist*dist)/(2*dist); bend=math.sqrt(max(0,l1*l1-along*along))
  knee=hip+direction*along+Vector((0,-bend,0))
  set_segment('UpperLeg.'+side,hip,knee); set_segment('LowerLeg.'+side,knee,ankle)
  set_segment('Foot.'+side,ankle,(s*.105,-.145,.055))

for frame in range(0,73,6):
 pose(frame)
 for p in rig.pose.bones:
  for path in ('location','rotation_quaternion','scale'):p.keyframe_insert(path,frame=frame,group=p.name)
action=rig.animation_data.action; action.name='idle'; action.use_fake_user=True
action.use_frame_range=True; action.frame_start=0; action.frame_end=72
fcurves=[]
for layer in action.layers:
 for strip in layer.strips:
  for bag in strip.channelbags:fcurves.extend(bag.fcurves)
for fc in fcurves:
 for k in fc.keyframe_points:k.interpolation='BEZIER'; k.handle_left_type='AUTO_CLAMPED'; k.handle_right_type='AUTO_CLAMPED'
 # Cyclic handle calculation makes seam velocity continuous.
 fc.modifiers.new('CYCLES')
scene.frame_set(0)
bone_info=[{'name':n,'parent':p,'world_position_m':list(h),'head_world_m':list(h),'tail_world_m':list(t)} for n,p,h,t in spec]
(OUT/'bones.json').write_text(json.dumps({'coordinates':'Blender rest pose; metres; Z-up; forward -Y; L=+X','bones':bone_info},indent=2),encoding='utf-8')
activate(obj); rig.select_set(True)
props=bpy.ops.export_scene.gltf.get_rna_type().properties
print('COLOR_ENUM',[v.identifier for v in props['export_vertex_color'].enum_items])
bpy.ops.export_scene.gltf(filepath=str(OUT/'capsule_rig_v001.glb'),export_format='GLB',use_selection=True,use_active_scene=True,
 export_yup=True,export_animations=True,export_animation_mode='ACTIONS',export_skins=True,export_apply=False,
 export_normals=True,export_vertex_color='NAME',export_vertex_color_name='Col',export_all_vertex_colors=False,
 export_force_sampling=True,export_frame_range=False,export_frame_step=1,export_anim_slide_to_zero=False,
 export_rest_position_armature=True,export_def_bones=False,export_optimize_animation_size=False,
 export_materials='EXPORT',export_cameras=False,export_lights=False)
bpy.data.libraries.write(str(OUT/'capsule_rig_v001.blend'),{scene})
weights=[[(obj.vertex_groups[g.group].name,g.weight) for g in v.groups if g.weight>1e-7] for v in obj.data.vertices]
source={'id':'capsule_rig_v001','license':'Original procedural asset; no third-party model assets','author':'Project procedural bpy build','derived_from':[],
 'generation':'Joined capsule primitives, voxel union, smoothing, decimation, hand-built 20-bone skeleton, bone-heat weights limited to 4 and normalized, rigid soles, FK animation with analytically solved planted legs.',
 'triangles':len(obj.data.polygons),'vertices':len(obj.data.vertices),'bbox_rest_m':{'min':[min(v.co[i] for v in obj.data.vertices) for i in range(3)],'max':[max(v.co[i] for v in obj.data.vertices) for i in range(3)]},
 'vertex_colors':{'attribute':'Col','export':'COLOR_0','domain':'POINT','srgb_palette':palette,'regions':'head/neck and hands = skin; torso/arms = upper; hips/legs/feet = pants; flat colors only'},
 'animation':{'clip':'idle','fps':24,'start_frame':0,'end_frame':72,'duration_seconds':3,'intervals':72,'endpoint_samples':73,'hip_sway_total_m':.02,'head_yaw_degrees':2,'notes':'T-pose is rest pose. Idle has lowered arms. Frame 72 duplicates 0; playback may use 0..71 to avoid double endpoint.'},
 'weights':{'max_influences':max(map(len,weights)),'zero_weight_vertices':sum(not w for w in weights),'max_sum_error':max(abs(sum(w for _,w in ws)-1) for ws in weights)},
 'scope':'Only milestone 1 capsule rig; no vehicles, clothing, faces, fingers, point-cloud baking or frame OBJ sequences.'}
(OUT/'source.json').write_text(json.dumps(source,indent=2),encoding='utf-8')
print('BUILT',source['triangles'],source['vertices'],source['weights'])
