import bpy,sys,json,math,hashlib,shutil
from pathlib import Path
from mathutils import Vector
sys.path.insert(0,str(Path(__file__).resolve().parent))
import build_food as f
from common import material,mesh,srgb,previews
R=f.ROOT
S=json.loads((R/'spec.json').read_text(encoding='utf-8'))
S['version']='3.0-broth-patches-12-sides'
S['F01']['radial_segments']=12
S['F01']['broth_surface_z']=[.052,.045,.030,.0128]
S['F01']['broth_radius']=[.080,.075,.060,.030]
S['F01']['coverage_reference_radius']=.084
S['F01']['broth_geometry']='S0-S2 opaque disk surface; S3 four separate irregular shallow pools, clear centre'
S['F01']['path_contract']='Keep legacy initial_broth_z and broth_drop solely as frozen noodle/garnish layout anchors; actual soup uses broth_surface_z.'
S['F01']['broth_transmission']=[0,0,0,0]
S['F01']['broth_roughness']=.72
S['F01']['broth_specular_ior_level']=.05
S['F02']['radial_segments']=12
S['P03']['body_colour']=[.8,.8,.8];S['P03']['label_colour']=[.24,.48,.70]
(R/'spec.json').write_text(json.dumps(S,ensure_ascii=False,indent=2),encoding='utf-8')
f.F.update(S['F01'])
report={'states':{},'animation_paths':'unchanged; radial tessellation only','coverage_reference':'100 * projected upward soup area / (pi * 0.084^2)','radius':.00115}

def broth(si,unused_z):
    z=S['F01']['broth_surface_z'][si];radius=S['F01']['broth_radius'][si]
    mat=material('M_BrothOpaque',S['F01']['broth_colour'],.72)
    mat.node_tree.nodes.get('Principled BSDF').inputs['Specular IOR Level'].default_value=.05
    vv=[];ff=[]
    if si<3:
        vv=[(0,0,z)]+[(radius*math.cos(i*math.tau/96),radius*math.sin(i*math.tau/96),z) for i in range(96)]
        ff=[(0,i+1,(i+1)%96+1) for i in range(96)]
    else:
        # All pools lie on the actual inner bottom, whose flat radius is 31 mm.
        # Four disconnected islands around a dry 10 mm central region.
        for k in range(4):
            angle=k*math.tau/4+.25;cx=.021*math.cos(angle);cy=.021*math.sin(angle)
            start=len(vv);vv.append((cx,cy,z))
            for i in range(48):
                a=i*math.tau/48;irregular=1+.10*math.sin(3*a+k)+.07*math.cos(5*a-k)
                radial=.0065*math.cos(a)*irregular;tangent=.011*math.sin(a)*irregular
                vv.append((cx+radial*math.cos(angle)-tangent*math.sin(angle),cy+radial*math.sin(angle)+tangent*math.cos(angle),z))
            ff.extend((start,start+1+i,start+1+(i+1)%48) for i in range(48))
    ob=mesh(f'F01_Broth_S{si}',vv,ff,mat)
    for p in ob.data.polygons:p.use_smooth=False
    ob['surface_only']=True;ob['sampling']='upward triangles only; opaque geometry'
    return ob
f.make_broth=broth
original_stage=f.stage
def stage16(sc):
    cam=original_stage(sc);sc.cycles.samples=16;return cam
f.stage=stage16

def old_paths(si):
    path=R/'blend'/f'F01_Noodles_S{si}.blend'
    with bpy.data.libraries.load(str(path),link=False) as (a,b):b.objects=[n for n in a.objects if n.startswith(f'F01_Noodles_S{si}')]
    ob=b.objects[0];count=S['F01']['states'][si]['noodle_count'];sides=len(ob.data.vertices)//(count*49)
    pts=[sum((ob.data.vertices[j+s].co for s in range(sides)),Vector())/sides for j in range(0,len(ob.data.vertices),sides)]
    bpy.data.objects.remove(ob,do_unlink=True)
    return pts

states=[]
for si in range(4):
    previous=old_paths(si)
    sc=f.scene_new(f'Round3_S{si}');bowl=f.append_bowl();paths=f.paths_state(si)
    error=max((a-Vector(b)).length for a,b in zip(previous,[p for path in paths for p in path]));assert error<1e-7,error
    noodle=f.tube(f'F01_Noodles_S{si}',paths,material('M_WetNoodles',f.F['noodles_colour'],.25))
    for k,ident in enumerate(f.F['states'][si]['noodle_ids']):
        g=noodle.vertex_groups.new(name=f'Strand_{ident:02}');g.add(list(range(k*49*12,(k+1)*49*12)),1,'REPLACE')
    soup=broth(si,0);legacy_z=.065-f.F['states'][si]['broth_drop']
    gar=f.make_garnish(si,legacy_z);res=f.make_residue(si,legacy_z);obs=[noodle,soup,gar,res]
    for o in obs:f.export_static(o)
    area=sum(p.area*max(0,p.normal.z) for p in soup.data.polygons)
    coverage=100*area/(math.pi*.084**2)
    maxrad=max(math.hypot(v.co.x,v.co.y) for v in soup.data.vertices)
    if si==3:
        assert coverage<=45
        assert all(math.hypot(v.co.x,v.co.y)>.010 for v in soup.data.vertices)
        assert maxrad<.031
    st={'id':f'S{si}','strands':len(paths),'brothDrop':.052-S['F01']['broth_surface_z'][si],'brothHeight':S['F01']['broth_surface_z'][si],'brothRadius':maxrad,'coverage':round(coverage,4)};states.append(st)
    report['states'][f'S{si}']={**st,'path_max_error_m':error,'noodle_vertices':len(noodle.data.vertices),'radial_segments':12,'upward_area_m2':area,'pools':4 if si==3 else 1,'PASS':True}
    f.select([bowl]+obs);bpy.ops.export_scene.gltf(filepath=str(R/'glb'/f'F01_State_S{si}.glb'),use_selection=True,use_active_scene=True,export_yup=False,export_animations=False)
    cam=f.stage(sc);f.render(sc,f'F01_State_S{si}_pov');original=cam.matrix_world.copy();cam.data.type='ORTHO';cam.data.ortho_scale=.25;sc.render.resolution_x=sc.render.resolution_y=640
    for label,loc in [('front',(0,-.4,.0425)),('side',(.4,0,.0425)),('45',(.29,-.29,.0425)),('top',(0,0,.5))]:
        cam.location=loc;cam.rotation_euler=(Vector((0,0,.0425))-cam.location).to_track_quat('-Z','Y').to_euler();f.render(sc,f'F01_State_S{si}_{label}')
    cam.matrix_world=original;cam.data.type='PERSP';sc.render.resolution_x=960;sc.render.resolution_y=540
    bpy.ops.wm.save_as_mainfile(filepath=str(R/'blend'/f'Round3_State_S{si}.blend'));shutil.copy2(R/'blend'/f'Round3_State_S{si}.blend',R/'blend'/f'F01_State_S{si}.blend')
(R/'states.json').write_text(json.dumps({'coverageReferenceRadius':.084,'coverageUnit':'percent of XY projected upward soup area / reference opening area','brothDropReferenceZ':.052,'states':states},indent=2),encoding='utf-8')
for si in range(3):
    for mirror in [1,-1]:f.build_lift(mirror,si)

def load_asset(name):
    sc=f.scene_new('Round3_'+name)
    with bpy.data.libraries.load(str(R/'blend'/f'{name}.blend'),link=False) as (a,b):b.objects=[n for n in a.objects if n==name]
    o=b.objects[0];sc.collection.objects.link(o);return sc,o
def export_colour(o):
    f.select([o]);bpy.ops.wm.obj_export(filepath=str(R/'obj'/f'{o.name}.obj'),export_selected_objects=True,forward_axis='NEGATIVE_Y',up_axis='Z',export_triangulated_mesh=True,export_colors=True)
    bpy.ops.export_scene.gltf(filepath=str(R/'glb'/f'{o.name}.glb'),use_selection=True,use_active_scene=True,export_yup=False,export_animations=False)

sc,o=load_asset('T01_FoldingTable');col=o.data.color_attributes['Col'];green=[]
for face in o.data.polygons:
    if 'Green' in o.data.materials[face.material_index].name:
        for li in face.loop_indices:
            v=o.data.vertices[o.data.loops[li].vertex_index];green.append((v.co.copy(),tuple(col.data[li].color)))
changed=set()
for loop in o.data.loops:
    p=o.data.vertices[loop.vertex_index].co
    if abs(p.x)>.56 and abs(p.y)>.26 and p.z>.429:
        nearest=min(green,key=lambda q:(q[0]-p).length_squared)[1]
        if max(col.data[loop.index].color[:3])>.2:changed.add(loop.vertex_index);col.data[loop.index].color=nearest
report['table']={'changed_vertices':len(changed),'geometry_unchanged':True,'PASS':True}
export_colour(o);previews(o,S['T01']);bpy.ops.wm.save_as_mainfile(filepath=str(R/'blend'/'Round3_Table.blend'));shutil.copy2(R/'blend'/'Round3_Table.blend',R/'blend'/'T01_FoldingTable.blend');shutil.copy2(R/'blend'/'Round3_Table.blend',R/'blend'/'T01_FoldingTable_Col.blend')
sc,o=load_asset('P03_WaterBottle');col=o.data.color_attributes['Col']
for loop in o.data.loops:
    z=o.data.vertices[loop.vertex_index].co.z
    c=S['P03']['label_colour'] if .070-1e-6<=z<=.119+1e-6 else S['P03']['body_colour'] if z<.174 else [.92,.94,.94]
    col.data[loop.index].color=tuple(srgb(x) for x in c)+(1,)
weights=[.2126,.7152,.0722];delta=sum(w*(a-b) for w,a,b in zip(weights,S['P03']['body_colour'],S['P03']['label_colour']));assert delta>=.15
report['bottle']={'srgb_luminance_delta':delta,'body_colour':S['P03']['body_colour'],'label_colour':S['P03']['label_colour'],'geometry_unchanged':True,'PASS':True}
export_colour(o);previews(o,S['P03']);bpy.ops.wm.save_as_mainfile(filepath=str(R/'blend'/'Round3_Bottle.blend'));shutil.copy2(R/'blend'/'Round3_Bottle.blend',R/'blend'/'P03_WaterBottle.blend')
(R/'report'/'round3.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
print('ROUND3_COMPLETE',flush=True)
