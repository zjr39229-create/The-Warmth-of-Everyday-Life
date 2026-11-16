import bpy,bmesh,sys,json,math,random,hashlib
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
from common import ROOT,material,lathe,finish,export,previews,srgb
S=json.loads((ROOT/'spec.json').read_text(encoding='utf-8'))
S['P03']={'name':'P03_WaterBottle','diameter':.055,'height':.190,'budget':3000,'colour':[.78,.85,.90],'roughness':.65,'label_z':[.070,.119],'source':'平6.jpg','world_position_from_DSH':[3.182,.689,-.035],'world_placement_owner':'DSH; user confirmed; bottom-centre local origin'}
S['T01']['vertex_colour']={'layer':'Col','seed':39229,'patch_count':30,'patch_diameter_range':[.05,.15],'light_multiplier':1.10,'edge_multiplier':.95,'colour_space':'sRGB palette converted to linear for Col; GLB multiplies white base by Col','topology_note':'Coplanar tessellation only, no dirt geometry or displacement'}
(ROOT/'spec.json').write_text(json.dumps(S,ensure_ascii=False,indent=2),encoding='utf-8')
(ROOT/'states.json').write_text(json.dumps({'states':[{'id':x['name'],'strands':x['noodle_count'],'brothDrop':x['broth_drop']} for x in S['F01']['states']]},indent=2),encoding='utf-8')
def newscene(name):
    sc=bpy.data.scenes.new(name);bpy.context.window.scene=sc;sc.unit_settings.system='METRIC';return sc
def activate(o):
    bpy.ops.object.select_all(action='DESELECT');o.select_set(True);bpy.context.view_layer.objects.active=o
def save_export(o):
    activate(o)
    bpy.ops.wm.obj_export(filepath=str(ROOT/'obj'/f'{o.name}.obj'),export_selected_objects=True,forward_axis='NEGATIVE_Y',up_axis='Z',export_triangulated_mesh=True,export_colors=True)
    bpy.ops.export_scene.gltf(filepath=str(ROOT/'glb'/f'{o.name}.glb'),use_selection=True,use_active_scene=True,export_yup=False,export_animations=False)

sc=newscene('P03_WaterBottle_Review')
m=material('M_BottlePale',S['P03']['colour'],.65)
profile=[(0,0),(.022,0),(.0275,.006),(.0265,.017),(.0275,.025),(.0275,.052),(.0265,.055),(.0275,.060),(.0275,.070),(.0275,.119),(.027,.126),(.025,.136),(.021,.147),(.014,.155),(.012,.161),(.012,.173),(.014,.175),(.014,.188),(.012,.190),(0,.190)]
o=lathe('P03_WaterBottle',profile,48,m)
o=finish(o,S['P03'])
# One pale opaque material, with a subtle blue-white label expressed by Col.
attr=o.data.color_attributes.new(name='Col',type='FLOAT_COLOR',domain='CORNER')
for poly in o.data.polygons:
    z=poly.center.z
    col=[.78,.85,.90] if .070<=z<=.119 else [.87,.90,.91] if z<.174 else [.92,.94,.94]
    for li in poly.loop_indices:attr.data[li].color=tuple(srgb(c) for c in col)+(1,)
bs=m.node_tree.nodes.get('Principled BSDF');node=m.node_tree.nodes.new('ShaderNodeVertexColor');node.layer_name='Col';m.node_tree.links.new(node.outputs['Color'],bs.inputs['Base Color'])
bs.inputs['Base Color'].default_value=(1,1,1,1)
save_export(o);previews(o,S['P03']);bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/'blend'/'P03_WaterBottle.blend'))

sc=newscene('T01_Col_Review')
with bpy.data.libraries.load(str(ROOT/'blend'/'T01_FoldingTable.blend'),link=False) as (src,dst):dst.objects=[x for x in src.objects if x=='T01_FoldingTable']
o=dst.objects[0];sc.collection.objects.link(o)
bm=bmesh.new();bm.from_mesh(o.data)
original_bounds=[[min(v.co[k] for v in bm.verts),max(v.co[k] for v in bm.verts)] for k in range(3)]
for iteration in range(9):
    edges=[e for e in bm.edges if all(abs(v.co.z-.46)<1e-6 for v in e.verts) and e.calc_length()>.035]
    if not edges:break
    bmesh.ops.subdivide_edges(bm,edges=edges,cuts=1,use_grid_fill=True)
    bmesh.ops.triangulate(bm,faces=list(bm.faces))
bmesh.ops.triangulate(bm,faces=list(bm.faces));bm.to_mesh(o.data);bm.free();o.data.update()
rng=random.Random(39229)
patches=[{'x':rng.uniform(-.54,.54),'y':rng.uniform(-.24,.24),'diameter':rng.uniform(.05,.15),'aspect':rng.uniform(.65,1)} for _ in range(30)]
old=o.data.color_attributes.get('Col')
if old:o.data.color_attributes.remove(old)
attr=o.data.color_attributes.new(name='Col',type='FLOAT_COLOR',domain='CORNER');o.data.color_attributes.active_color=attr
top_values=[]
for poly in o.data.polygons:
    is_green='Green' in o.data.materials[poly.material_index].name
    for li in poly.loop_indices:
        p=o.data.vertices[o.data.loops[li].vertex_index].co
        if is_green:
            strength=0
            for spot in patches:
                r=spot['diameter']/2;d=math.hypot((p.x-spot['x'])/r,(p.y-spot['y'])/(r*spot['aspect']))
                strength=max(strength,max(0,1-d)**.65)
            edge=min(.6-abs(p.x),.3-abs(p.y));dark=.05*max(0,1-edge/.03)
            mul=(1+.10*strength)*(1-dark)
            col=tuple(srgb(c*mul) for c in S['T01']['colour'])+(1,)
            if abs(p.z-.46)<1e-6:top_values.append(mul)
        else:col=(1,1,1,1)
        attr.data[li].color=col
for m in o.data.materials:
    if 'Green' in m.name:
        bs=m.node_tree.nodes.get('Principled BSDF');node=m.node_tree.nodes.new('ShaderNodeVertexColor');node.layer_name='Col';m.node_tree.links.new(node.outputs['Color'],bs.inputs['Base Color']);bs.inputs['Base Color'].default_value=(1,1,1,1)
o.data.calc_loop_triangles();tri=len(o.data.loop_triangles)
assert tri<=S['T01']['budget'],tri
bounds=[[min(v.co[k] for v in o.data.vertices),max(v.co[k] for v in o.data.vertices)] for k in range(3)]
assert all(abs(a-b)<1e-7 for aa,bb in zip(bounds,original_bounds) for a,b in zip(aa,bb))
save_export(o);previews(o,S['T01'])
from mathutils import Vector
sc.camera.location=(0,0,2);sc.camera.rotation_euler=(Vector((0,0,.46))-sc.camera.location).to_track_quat('-Z','Y').to_euler();sc.camera.data.ortho_scale=1.3
sc.render.filepath=str(ROOT/'preview'/'T01_Col_top.png');bpy.ops.render.render(write_still=True)
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/'blend'/'T01_FoldingTable_Col.blend'))
import shutil
shutil.copy2(ROOT/'blend'/'T01_FoldingTable_Col.blend',ROOT/'blend'/'T01_FoldingTable.blend')
report={'triangles':tri,'bounds_before':original_bounds,'bounds_after':bounds,'max_z':bounds[2][1],'patches':patches,'Col_domain':attr.domain,'actual_multiplier_range':[min(top_values),max(top_values)],'geometry_shape_unchanged':True,'PASS':True}
(ROOT/'report'/'T01_Col.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
print('NEXT_TASKS_COMPLETE',flush=True)
