import bpy, bmesh, math, json, sys
from pathlib import Path
from mathutils import Vector,Matrix,Quaternion
BASE=Path(r'D:/Users/Lenovo/GitHub/The-Warmth-of-Everyday-Life/scenes/act2-noodles/act2-assets/m1_npc_vehicle/npc/capsule_rig_v001')
OUT=Path(__file__).parent/'delivery';OUT.mkdir(parents=True,exist_ok=True)
scene=bpy.data.scenes.new('Boss_v002');bpy.context.window.scene=scene
scene.unit_settings.system='METRIC';scene.unit_settings.scale_length=1;scene.render.fps=24;scene.frame_start=0;scene.frame_end=72
with bpy.data.libraries.load(str(BASE/'capsule_rig_v001.blend'),link=False) as (src,dst):dst.objects=['CapsuleMesh','CapsuleRig']
for o in dst.objects:scene.collection.objects.link(o)
rig=next(o for o in dst.objects if o.type=='ARMATURE');body=next(o for o in dst.objects if o.type=='MESH')
old=rig.animation_data.action;rig.animation_data_clear()
if old:bpy.data.actions.remove(old)
rig.name='BossRig';body.name='BossBody';arm=rig.data
for p in rig.pose.bones:p.matrix_basis=Matrix.Identity(4)
original_bones=json.loads((BASE/'bones.json').read_text())
assert len(arm.bones)==20
for d in original_bones['bones']:
 b=arm.bones[d['name']];assert (b.parent.name if b.parent else None)==d['parent'];assert (b.head_local-Vector(d['head_world_m'])).length<1e-6
(OUT/'bones.json').write_bytes((BASE/'bones.json').read_bytes())
def activate(o):
 bpy.ops.object.select_all(action='DESELECT');o.select_set(True);bpy.context.view_layer.objects.active=o
def smooth(a,b,x):
 t=max(0,min(1,(x-a)/(b-a)));return t*t*(3-2*t)
# Body edits preserve the accepted skeleton and heat weights.
for v in body.data.vertices:
 x,y,z=v.co
 if .86<z<1.43 and abs(x)<.24:
  taper=math.sin(math.pi*(z-.86)/.57)**.5
  v.co.x*=1+.17*taper;v.co.y*=1+.42*taper
  v.co.y-=.045*math.exp(-((z-1.04)/.14)**2)
 if .18<z<.9:
  mid=.105 if x>0 else -.105;v.co.x=mid+(x-mid)*1.10;v.co.y*=1.07
 if z>1.47:
  v.co.x*=1.055;v.co.y*=1.05
  if z<1.55:v.co.x*=1+.20*math.sin(math.pi*(z-1.47)/.08)
palette={'skin':(.78,.60,.48),'shirt':(.66,.68,.65),'apron':(.54,.37,.22),'sleeve':(.57,.61,.57),'pants':(.30,.31,.34),'shoes':(.22,.235,.25),'hair':(.23,.215,.20)}
parts=[body];regions=[]
col=body.data.color_attributes['Col']
for v in body.data.vertices:
 x,y,z=v.co
 key='skin' if z>1.43 or (abs(x)>.37 and z>1.20) else ('shoes' if z<.12 else ('pants' if z<.94 else 'shirt'))
 col.data[v.index].color=(*palette[key],1)
regions.append({'object':'body','palette':'skin/shirt/pants/shoes'})
base_points=[v.co.copy() for v in body.data.vertices]
from mathutils.kdtree import KDTree
kd=KDTree(len(base_points))
for i,v in enumerate(base_points):kd.insert(v,i)
kd.balance()
def mesh(name,vs,fs,color,weight=None):
 m=bpy.data.meshes.new(name);m.from_pydata(vs,[],fs);m.update();o=bpy.data.objects.new(name,m);scene.collection.objects.link(o)
 for b in arm.bones:o.vertex_groups.new(name=b.name)
 for v in m.vertices:
  if weight:ws=weight(v.co)
  else:
   _,idx,_=kd.find(v.co);ws={body.vertex_groups[g.group].name:g.weight for g in body.data.vertices[idx].groups}
  total=sum(ws.values())
  for n,w in ws.items():
   if w>1e-7:o.vertex_groups[n].add([v.index],w/total,'REPLACE')
 c=m.color_attributes.new(name='Col',type='FLOAT_COLOR',domain='POINT');m.color_attributes.active_color=c
 for d in c.data:d.color=(*palette[color],1)
 parts.append(o);regions.append({'object':name,'palette':color});return o
def thicken(o,amount=.009):
 activate(o);m=o.modifiers.new('fabric_thickness','SOLIDIFY');m.thickness=amount;m.offset=0;bpy.ops.object.modifier_apply(modifier=m.name)
def torso_weight(p):
 z=p.z
 if z<1.04:return {'Hips':1}
 if z<1.20:
  t=smooth(1.04,1.20,z);return {'Hips':1-t,'Chest':t}
 return {'Chest':1}
# Wrap apron: narrow bib opens into curved hip panels, scalloped heavy hem.
vs=[];fs=[];N=24
rows=[(1.365,.126,.187,.70),(1.25,.168,.19,.95),(1.13,.215,.208,1.25),(1.0,.232,.225,1.65),(.88,.234,.214,1.70),(.74,.237,.205,1.64),(.59,.24,.195,1.58)]
for j,(z,rx,ry,limit) in enumerate(rows):
 for i in range(N+1):
  t=-limit+2*limit*i/N
  fold=(.008*math.cos(t*9)+.004*math.cos(t*17))*max(0,(1.13-z)/.54)
  vs.append((rx*math.sin(t),-.018-(ry+fold)*math.cos(t),z-(.018*math.cos(t)**2 if j==len(rows)-1 else 0)))
for j in range(len(rows)-1):
 for i in range(N):a=j*(N+1)+i;fs.append((a,a+1,a+N+2,a+N+1))
def apron_weight(p):
 if p.z>=.94:return torso_weight(p)
 t=1-smooth(.64,.94,p.z);left=smooth(-.075,.075,p.x)
 return {'Hips':1-t,'UpperLeg.L':t*left,'UpperLeg.R':t*(1-left)}
apron=mesh('WrapApron',vs,fs,'apron',apron_weight);thicken(apron,.012)
def ribbon(name,path,width,color):
 vs=[];fs=[]
 for p in path:vs.extend([(p[0]-width/2,p[1],p[2]),(p[0]+width/2,p[1],p[2])])
 for i in range(len(path)-1):fs.append((2*i,2*i+1,2*i+3,2*i+2))
 o=mesh(name,vs,fs,color,torso_weight);thicken(o,.012)
for s in (-1,1):
 path=[(s*.105,-.165,1.35),(s*.115,-.11,1.375),(s*.12,-.03,1.395),(s*.12,.06,1.375),(s*.10,.135,1.35)]
 for i in range(1,9):
  t=i/8;path.append((s*(.10-.28*t),.15+ .012*math.sin(t*math.pi)+(0.014 if s==1 else 0),1.35-.33*t))
 ribbon('CrossStrap',path,.043,'apron')
# Waist tie encircles the hips, thick enough to survive point sampling.
vs=[];fs=[]
for i in range(41):
 t=math.pi*2*i/40
 for z in (.99,1.025):vs.append((.239*math.sin(t),-.016-.235*math.cos(t),z))
for i in range(40):fs.append((i*2,i*2+1,i*2+3,i*2+2))
o=mesh('WaistTie',vs,fs,'apron',lambda p:{'Hips':1});thicken(o)
for s in (-1,1):
 ribbon('TieTail',[(s*.07,.234,1.0),(s*.09,.239,.94),(s*.115,.245,.87)],.035,'apron')
def tube(name,s,xs,radii,color):
 vs=[];fs=[];N=16
 for x,r in zip(xs,radii):
  for i in range(N):
   t=2*math.pi*i/N;vs.append((s*x,r*math.cos(t),1.34+r*math.sin(t)))
 for j in range(len(xs)-1):
  for i in range(N):a=j*N+i;b=j*N+(i+1)%N;fs.append((a,b,b+N,a+N))
 o=mesh(name,vs,fs,color);thicken(o,.009)
for s in (-1,1):
 tube('ShortSleeve',s,[.22,.26,.34,.365],[.087,.088,.083,.080],'shirt')
 tube('Oversleeve',s,[.475,.49,.54,.60,.63],[.059,.075,.079,.073,.055],'sleeve')
 tube('SleeveCuff',s,[.475,.493],[.065,.065],'apron')
 tube('WristCuff',s,[.613,.633],[.061,.061],'apron')
 # Thumb wraps around the mitten, leaving an open grip ahead of the palm.
 vs=[];fs=[];A=16;B=8
 for i in range(A):
  t=2*math.pi*i/A
  for j in range(B):
   q=2*math.pi*j/B;r=.038+.017*math.cos(q)
   vs.append((s*(.70+.017*math.sin(q)),-.062+r*math.cos(t),1.34+r*math.sin(t)))
 for i in range(A):
  for j in range(B):fs.append((i*B+j,i*B+(j+1)%B,((i+1)%A)*B+(j+1)%B,((i+1)%A)*B+j))
 mesh('GripThumb',vs,fs,'skin',lambda p,s=s:{'Hand.'+('L' if s>0 else 'R'):1})
# Broad nose and ears only: no eyes, teeth, wrinkles or fine facial texture.
def head_form(name,center,radii):
 vs=[];fs=[];N=12;M=6
 for j in range(M+1):
  phi=.08+(math.pi-.16)*j/M
  for i in range(N):
   t=2*math.pi*i/N;vs.append((center[0]+radii[0]*math.sin(phi)*math.cos(t),center[1]+radii[1]*math.sin(phi)*math.sin(t),center[2]+radii[2]*math.cos(phi)))
 for j in range(M):
  for i in range(N):a=j*N+i;b=j*N+(i+1)%N;fs.append((a,b,b+N,a+N))
 fs.extend([tuple(reversed(range(N))),tuple(range(M*N,(M+1)*N))]);mesh(name,vs,fs,'skin',lambda p:{'Head':1})
head_form('NosePlane',(0,-.105,1.565),(.026,.028,.036))
for s in (-1,1):head_form('Ear',(s*.112,0,1.568),(.022,.026,.038))
# Solid close-cropped hair cap; no alpha cards or facial microdetails.
vs=[];fs=[];N=20
for j in range(6):
 phi=.08+(1.35-.08)*j/5
 for i in range(N):
  t=2*math.pi*i/N;vs.append((.114*math.sin(phi)*math.cos(t),.112*math.sin(phi)*math.sin(t),1.58+.120*math.cos(phi)))
for j in range(5):
 for i in range(N):a=j*N+i;b=j*N+(i+1)%N;fs.append((a,b,b+N,a+N))
fs.append(tuple(reversed(range(N))))
o=mesh('HairCap',vs,fs,'hair',lambda p:{'Head':1});thicken(o,.003)
# Join into one skinned mesh and one albedo material; preserve all vertex groups.
bpy.ops.object.select_all(action='DESELECT')
for o in parts:o.select_set(True)
bpy.context.view_layer.objects.active=body;bpy.ops.object.join();body.name='BossMesh'
bm=bmesh.new();bm.from_mesh(body.data);bmesh.ops.triangulate(bm,faces=list(bm.faces));bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces));bm.to_mesh(body.data);bm.free()
for v in body.data.vertices:v.co.z=min(1.70,max(0,v.co.z))
for p in body.data.polygons:p.use_smooth=True
col=body.data.color_attributes['Col'];body.data.color_attributes.active_color=col
Y=lambda c:.2126*c[0]+.7152*c[1]+.0722*c[2]
mean=sum(Y(c.color) for c in col.data)/len(col.data);gain=.50/mean
for c in col.data:c.color=(*(min(.98,x*gain) for x in c.color[:3]),1)
body.data.materials.clear();mat=bpy.data.materials.new('BossAlbedo');mat.use_nodes=True
bs=next(n for n in mat.node_tree.nodes if n.type=='BSDF_PRINCIPLED');vc=mat.node_tree.nodes.new('ShaderNodeVertexColor');vc.layer_name='Col';mat.node_tree.links.new(vc.outputs['Color'],bs.inputs['Base Color']);bs.inputs['Roughness'].default_value=.9;body.data.materials.append(mat)
def rot(n,axis,deg):
 p=rig.pose.bones[n];p.rotation_quaternion=p.rotation_quaternion @ Quaternion(p.bone.matrix_local.to_3x3().inverted()@Vector(axis),math.radians(deg))
def segment(n,h,t):
 p=rig.pose.bones[n];q=(p.bone.tail_local-p.bone.head_local).rotation_difference(Vector(t)-Vector(h));p.matrix=Matrix.Translation(Vector(h))@q.to_matrix().to_4x4()@p.bone.matrix_local.to_3x3().to_4x4();bpy.context.view_layer.update()
def legs(sway):
 for side,s in [('L',1),('R',-1)]:
  hip=Vector((s*.105+sway,0,.874));ank=Vector((s*.105,0,.10));d=ank-hip;dist=d.length;a=(.4**2-.38**2+dist**2)/(2*dist);k=hip+d.normalized()*a+Vector((0,-math.sqrt(max(0,.4**2-a*a)),0))
  segment('UpperLeg.'+side,hip,k);segment('LowerLeg.'+side,k,ank);segment('Foot.'+side,ank,(s*.105,-.145,.055))
def arm_to(side,elbow,hand):
 p=rig.pose.bones['UpperArm.'+side];h=p.head.copy();segment('UpperArm.'+side,h,elbow);segment('LowerArm.'+side,elbow,hand)
def pose(kind,f):
 phase=2*math.pi*(f%72)/72;b=(1-math.cos(phase))/2
 for p in rig.pose.bones:p.rotation_mode='QUATERNION';p.matrix_basis=Matrix.Identity(4)
 sway=.02*math.cos(phase) if kind=='idle' else .008*math.cos(phase)
 rig.pose.bones['Hips'].location=(sway,-.006,0)
 if kind=='idle':
  rig.pose.bones['Chest'].scale=(1+.024*b,1+.012*b,1+.064*b);rot('Spine',(0,1,0),1.1*math.sin(phase));rot('Chest',(1,0,0),math.sin(phase));rot('Neck',(0,1,0),.8*math.cos(phase));rot('Head',(0,0,1),4*math.cos(phase))
  for side,s in [('L',1),('R',-1)]:rot('Shoulder.'+side,(0,1,0),s*15);rot('UpperArm.'+side,(0,1,0),s*(57+.6*math.sin(phase)));rot('LowerArm.'+side,(0,0,1),s*-7)
 else:
  t=smooth(0,36,f) if kind=='look_up' else 0
  rot('Spine',(1,0,0),9*(1-t));rot('Chest',(1,0,0),5*(1-t));rot('Head',(1,0,0),10*(1-t)-(2*b if kind=='cook' else 0));rot('Head',(0,0,1),30*t if kind=='look_up' else 4*math.sin(phase))
  bpy.context.view_layer.update()
  # Desired wrist arc; two-bone analytic IK preserves limb lengths.
  for side,s in [('L',1),('R',-1)]:
   sh=rig.pose.bones['UpperArm.'+side].head.copy()
   target=Vector((s*(.25+.075*math.cos(phase) if side=='R' and kind=='cook' else .29),-.34-(.07*math.sin(phase) if side=='R' and kind=='cook' else 0),1.12+(.025*b if side=='R' and kind=='cook' else 0)))
   d=target-sh;dist=min(d.length,.455);direction=d.normalized();target=sh+direction*dist;a=(.24**2-.22**2+dist**2)/(2*dist);bend=math.sqrt(max(0,.24**2-a*a));pole=Vector((s,0,-.5));pole=(pole-direction*pole.dot(direction)).normalized();el=sh+direction*a+pole*bend
   arm_to(side,el,target)
 bpy.context.view_layer.update();legs(sway)
actions={}
for name,end in [('idle',72),('cook',72),('look_up',36)]:
 rig.animation_data_clear()
 for f in range(0,end+1,3):
  pose(name,f)
  for p in rig.pose.bones:
   for prop in ('location','rotation_quaternion','scale'):p.keyframe_insert(prop,frame=f,group=p.name)
 a=rig.animation_data.action;a.name=name;a.use_fake_user=True;a.use_frame_range=True;a.frame_start=0;a.frame_end=end;actions[name]=a
 for layer in a.layers:
  for strip in layer.strips:
   for bag in strip.channelbags:
    for fc in bag.fcurves:
     for k in fc.keyframe_points:k.interpolation='BEZIER';k.handle_left_type='AUTO_CLAMPED';k.handle_right_type='AUTO_CLAMPED'
     if name!='look_up':fc.modifiers.new('CYCLES')
rig.animation_data.action=actions['cook'];scene.frame_set(0)
activate(body);rig.select_set(True)
bpy.ops.export_scene.gltf(filepath=str(OUT/'boss_v002.glb'),export_format='GLB',use_selection=True,use_active_scene=True,export_yup=True,export_animations=True,export_animation_mode='ACTIONS',export_skins=True,export_apply=False,export_normals=True,export_vertex_color='NAME',export_vertex_color_name='Col',export_all_vertex_colors=False,export_force_sampling=True,export_frame_range=False,export_frame_step=1,export_anim_slide_to_zero=False,export_rest_position_armature=True,export_def_bones=False,export_optimize_animation_size=False,export_materials='EXPORT',export_cameras=False,export_lights=False)
bpy.data.libraries.write(str(OUT/'boss_v002.blend'),{scene})
source={'id':'boss_v002','derived_from':'../capsule_rig_v001/capsule_rig_v001.blend','external_assets':[],'license':'Original project geometry; no third-party model assets','generation':'Copied accepted skeleton and body weights; reshaped body; hand-built wrapped apron, cross straps, waist ties, sleeve shells, grip thumbs, short solid hair. Albedo only.',
 'triangles':len(body.data.polygons),'vertices':len(body.data.vertices),'palette_input_linear':palette,'palette_gain':gain,'palette_actual_linear':{k:[x*gain for x in v] for k,v in palette.items()},'Col_mean_luminance':sum(Y(c.color) for c in col.data)/len(col.data),'Col_space':'Actual raw linear values written to COLOR_0; no sRGB-to-linear conversion applied to requested values.','regions':regions,
 'clips':{'idle':3,'cook':3,'look_up':1.5},'ladle':'Independent previously delivered 310-triangle prop; attach to Hand.R; not merged into NPC body.',
 'scope':'Asset checks only; no point-cloud, lighting bake, runtime or vehicle edits.'}
(OUT/'source.json').write_text(json.dumps(source,indent=2),encoding='utf-8');print('BOSS_BUILT',source['triangles'],source['vertices'],source['Col_mean_luminance'])
