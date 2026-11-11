"""Deterministic food meshes and portable morph animation, isolated Blender process."""
import bpy,bmesh,sys,math,json,random,hashlib
from pathlib import Path
from mathutils import Vector
from bpy_extras.object_utils import world_to_camera_view
sys.path.insert(0,str(Path(__file__).resolve().parent))
from common import ROOT,SPEC,material,mesh,lathe,box
F=SPEC['F01']; A=SPEC['A_F02_Lift']; TAU=math.tau
REPORT={'spec_sha256':hashlib.sha256((ROOT/'spec.json').read_bytes()).hexdigest(),'states':{},'animation':{}}

def scene_new(name):
    sc=bpy.data.scenes.new(name);bpy.context.window.scene=sc
    sc.unit_settings.system='METRIC';sc.unit_settings.scale_length=1
    sc.render.fps=24;sc.render.fps_base=1;sc.frame_start=0;sc.frame_end=87
    return sc

def append_bowl():
    with bpy.data.libraries.load(str(ROOT/'blend/B01_NoodleBowl.blend'),link=False) as (src,dst):
        dst.objects=[n for n in src.objects if n=='B01_NoodleBowl']
    o=dst.objects[0];bpy.context.scene.collection.objects.link(o);o.name='B01_NoodleBowl';return o

def surface_radius(z):
    # Exact inner wall profile from the delivered B01, ordered bottom to lip.
    pts=[(.012,.031),(.01505,.041),(.01955,.053),(.034,.068),(.0527,.081),(.0782,.093),(.084,.096)]
    for (a,r),(b,s) in zip(pts,pts[1:]):
        if a<=z<=b:return r+(s-r)*(z-a)/(b-a)
    return .031 if z<.012 else .096

def tube_data(paths,r=.00115,n=12):
    vv=[];ff=[]
    for pts in paths:
        start=len(vv)
        for j,p in enumerate(pts):
            tangent=(Vector(pts[min(j+1,len(pts)-1)])-Vector(pts[max(0,j-1)])).normalized()
            axis=Vector((0,0,1)) if abs(tangent.z)<.92 else Vector((0,1,0))
            u=tangent.cross(axis).normalized();v=tangent.cross(u).normalized()
            for k in range(n):vv.append(Vector(p)+r*(u*math.cos(k*TAU/n)+v*math.sin(k*TAU/n)))
        for j in range(len(pts)-1):
            for k in range(n):
                a=start+j*n+k;b=start+j*n+(k+1)%n;ff.append((a,b,b+n,a+n))
        ff.append(tuple(start+k for k in reversed(range(n))))
        ff.append(tuple(start+(len(pts)-1)*n+k for k in range(n)))
    triangles=[]
    for face in ff:
        for k in range(1,len(face)-1):triangles.append((face[0],face[k],face[k+1]))
    return vv,triangles

def tube(name,paths,mat,r=.00115,n=12):
    vv,ff=tube_data(paths,r,n);o=mesh(name,vv,ff,mat)
    for p in o.data.polygons:p.use_smooth=True
    return o

def paths_state(si):
    st=F['states'][si];z0=F['initial_broth_z']-st['broth_drop'];result=[]
    for ident in st['noodle_ids']:
        rng=random.Random(F['seed']+ident*149)
        # Rebuild individual strands; preserve seeds and IDs across meals.
        cx=rng.uniform(-.038,.038);cy=rng.uniform(-.035,.038)+si*.005
        rx=rng.uniform(.018,.031);ry=rng.uniform(.015,.028);phase=rng.random()*TAU
        span=[TAU*1.25,TAU*1.12,TAU*.92,TAU*.35][si]
        pts=[]
        for j in range(49):
            u=j/48;ang=phase+span*u
            x=cx+rx*math.cos(ang)+.004*math.sin(ang*3+ident)
            y=cy+ry*math.sin(ang)+.003*math.cos(ang*4)
            floor=F['gap_threshold_y'][si]
            if y<floor:y=floor+.26*(floor-y)
            # Woven surface repeatedly crosses liquid; at least 30% submerged.
            z=z0+.0045*math.sin(u*TAU*2.2+ident)-.0015
            if si==3:z=.021+.005*math.sin(u*math.pi)+ident*.00013
            radius=surface_radius(z)-.0035;d=math.hypot(x,y)
            if d>radius:x*=radius/d;y*=radius/d
            pts.append((x,y,z))
        result.append(pts)
    return result

def select(objects):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objects:o.select_set(True)
    bpy.context.view_layer.objects.active=objects[0]

def export_static(o,filename=None):
    bm=bmesh.new();bm.from_mesh(o.data);bmesh.ops.triangulate(bm,faces=list(bm.faces));bm.to_mesh(o.data);bm.free()
    select([o]);name=filename or o.name
    bpy.ops.wm.obj_export(filepath=str(ROOT/'obj'/f'{name}.obj'),export_selected_objects=True,forward_axis='NEGATIVE_Y',up_axis='Z',export_triangulated_mesh=True)
    bpy.ops.export_scene.gltf(filepath=str(ROOT/'glb'/f'{name}.glb'),use_selection=True,use_active_scene=True,export_yup=False,export_animations=False)
    asset_scene=bpy.data.scenes.new(name+'_Asset');asset_scene.collection.objects.link(o)
    asset_scene.unit_settings.system='METRIC'
    bpy.data.libraries.write(str(ROOT/'blend'/f'{name}.blend'),{asset_scene},fake_user=True)
    bpy.data.scenes.remove(asset_scene)

def bounds(o):
    pts=[o.matrix_world@v.co for v in o.data.vertices]
    lo=[min(p[i] for p in pts) for i in range(3)];hi=[max(p[i] for p in pts) for i in range(3)]
    o.data.calc_loop_triangles()
    return {'min':lo,'max':hi,'size':[b-a for a,b in zip(lo,hi)],'triangles':len(o.data.loop_triangles),'scale':list(o.scale),'materials':len(o.data.materials)}

def ellipsoid(name,pos,size,mat,rng):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=12,ring_count=8,location=pos);o=bpy.context.object;o.name=name
    for v in o.data.vertices:
        f=rng.uniform(.88,1.09)
        v.co.x*=size[0]*f;v.co.y*=size[1]*f;v.co.z*=size[2]*f
    o.data.materials.append(mat)
    for p in o.data.polygons:p.use_smooth=True
    return o

def join_parts(parts,name):
    select(parts);bpy.ops.object.join();o=parts[0];o.name=name
    bpy.ops.object.transform_apply(location=True,rotation=True,scale=True)
    return o

def make_garnish(si,z):
    st=F['states'][si];rng=random.Random(13);parts=[]
    meat=material('M_BraisedBeef',[.29,.13,.055],.33)
    egg=material('M_BraisedEgg',[.70,.43,.17],.3)
    green=material('M_Lettuce',[.20,.37,.05],.37)
    locations=[(-.026,.029),(.008,.038),(.034,.015),(-.014,.006),(.022,.005),(-.041,.009),(.024,.049)]
    for k in range(st['beef']):
        x,y=locations[k];parts.append(ellipsoid('beef',(x,y+si*.003,z+.007),(.014,.010,.0055),meat,rng))
    for k in range(st['meatballs']):
        parts.append(ellipsoid('meatball',(-.048+k*.014,.042-k*.002,z+.009),(.011,.011,.010),meat,rng))
    for k in range(st['eggs']):parts.append(ellipsoid('egg',(-.039+k*.05,-.028+si*.045,z+.008),(.010,.013,.012),egg,rng))
    for k in range(st['leaves']):
        vv=[];ff=[];cx=.046-k*.013;cy=-.020+k*.026+si*.005
        for j in range(13):
            u=j/12
            for h in range(7):
                v=h/6*2-1
                vv.append((cx+v*.012*math.sin(math.pi*u),cy+(u-.5)*.044,z+.004+.004*math.sin(u*math.pi)+.002*math.sin(v*9+u*18)))
        for j in range(12):
            for h in range(6):a=j*7+h;ff.append((a,a+1,a+8,a+7))
        o=mesh('lettuce',vv,ff,green);parts.append(o)
        for p in o.data.polygons:p.use_smooth=True
    # Scallion fragments persist even when all main toppings have been eaten.
    for k in range([16,13,9,7][si]):
        ang=rng.uniform(.05,math.pi-.05);r=rng.uniform(.027,.054)
        x=math.cos(ang)*r;y=math.sin(ang)*r
        parts.append(ellipsoid('scallion',(x,y,z+.0005),(.0018,.0008,.00045),green,rng))
    return join_parts(parts,f'F01_Garnish_S{si}')

def make_broth(si,z):
    m=material('M_Broth',F['broth_colour'],F['broth_roughness'])
    p=m.node_tree.nodes.get('Principled BSDF');p.inputs['IOR'].default_value=F['broth_ior'];p.inputs['Transmission Weight'].default_value=F['broth_transmission'][si]
    # A real liquid volume with level top and sides staying within the bowl.
    profile=[(0,.013),(.030,.013)]
    for zz in [.016,.020,.034,.0527,z]:
        if .013<zz<z:profile.append((surface_radius(zz)-.0005,zz))
    profile.extend([(surface_radius(z)-.0005,z),(0,z)])
    return lathe(f'F01_Broth_S{si}',profile,96,m)

def make_residue(si,z):
    m=material('M_OilResidue',[.25,.15,.055],.22);paths=[]
    rng=random.Random(731+si)
    for k in range(8+si*5):
        zz=rng.uniform(z+.001,.074);ang=rng.uniform(-math.pi,math.pi);span=rng.uniform(.04,.16)
        paths.append([( (surface_radius(zz)-.0003)*math.cos(ang+u*span), (surface_radius(zz)-.0003)*math.sin(ang+u*span), zz+.0002*math.sin(u*6)) for u in [j/8 for j in range(9)]])
    return tube(f'F01_Residue_S{si}',paths,m,.00025,4)

def stage(sc):
    # Preview-only table, cameras and lights are excluded from all component exports.
    table=box('PREVIEW_Table',(0,0,-.015),(1.2,.6,.03),material('PREVIEW_Green',SPEC['T01']['colour'],.72))
    w=bpy.data.worlds.new('QA_World');w.use_nodes=True;w.node_tree.nodes['Background'].inputs[0].default_value=(.22,.25,.30,1);w.node_tree.nodes['Background'].inputs[1].default_value=.35;sc.world=w
    for name,pos,power,size,col in [('Key',(-.35,-.30,.65),18,.45,(1,.86,.68)),('Fill',(.4,-.1,.4),8,.35,(.78,.87,1)),('Rim',(0,.4,.5),22,.35,(1,.94,.83))]:
        d=bpy.data.lights.new(name,'AREA');d.energy=power;d.shape='DISK';d.size=size;d.color=col
        o=bpy.data.objects.new('QA_'+name,d);sc.collection.objects.link(o);o.location=pos;o.rotation_euler=(Vector((0,0,.05))-o.location).to_track_quat('-Z','Y').to_euler()
    d=bpy.data.cameras.new('QA_Camera');cam=bpy.data.objects.new('QA_Camera',d);sc.collection.objects.link(cam);sc.camera=cam
    cam.location=A['camera']['position'];cam.rotation_euler=(Vector(A['camera']['target'])-cam.location).to_track_quat('-Z','Y').to_euler();d.sensor_fit='VERTICAL';d.sensor_height=24;d.lens=12/math.tan(math.radians(35/2))
    sc.render.engine='CYCLES';sc.cycles.samples=32;sc.cycles.use_denoising=True;sc.cycles.max_bounces=8;sc.cycles.transmission_bounces=6
    sc.render.resolution_x=960;sc.render.resolution_y=540;sc.render.resolution_percentage=100;sc.render.image_settings.file_format='PNG';sc.view_settings.view_transform='AgX'
    return cam

def render(sc,name):
    sc.render.filepath=str(ROOT/'preview'/f'{name}.png');bpy.ops.render.render(write_still=True)

def build_states():
    for si in range(4):
        sc=scene_new(f'F01_State_S{si}');bowl=append_bowl();paths=paths_state(si);z=F['initial_broth_z']-F['states'][si]['broth_drop']
        noodle=tube(f'F01_Noodles_S{si}',paths,material('M_WetNoodles',F['noodles_colour'],F['noodles_roughness']))
        for k,ident in enumerate(F['states'][si]['noodle_ids']):
            vg=noodle.vertex_groups.new(name=f'Strand_{ident:02}');vg.add(list(range(k*49*12,(k+1)*49*12)),1,'REPLACE')
        broth=make_broth(si,z);gar=make_garnish(si,z);res=make_residue(si,z);objects=[noodle,broth,gar,res]
        for o in objects:o['coordinate_contract']=F['coordinate_contract'];export_static(o)
        submerged=sum(p[2]<z for pts in paths for p in pts)/sum(len(p) for p in paths)
        rep={'noodle_count':len(paths),'strand_ids':F['states'][si]['noodle_ids'],'broth_surface_z':max(v.co.z for v in broth.data.vertices),'broth_drop':.065-z,'submerged_centerline_fraction':submerged,
             'objects':{o.name:bounds(o) for o in objects},'bowl':bounds(bowl),'gap_side':'-Y','min_noodle_centerline_y':min(p[1] for pts in paths for p in pts)}
        checks={'count':len(paths)==F['states'][si]['noodle_count'],'broth_level':abs(rep['broth_surface_z']-z)<1e-7,'no_scaling':all(list(o.scale)==[1,1,1] for o in objects),'submerged':submerged>=.30,'bowl_height':abs(bowl.dimensions.z-.085)<1e-7}
        rep['checks']=checks;rep['PASS']=all(checks.values());assert rep['PASS'],rep
        REPORT['states'][f'S{si}']=rep
        # Full state GLB shares B01 geometry contract; component GLBs omit bowl.
        select([bowl]+objects);bpy.ops.export_scene.gltf(filepath=str(ROOT/'glb'/f'F01_State_S{si}.glb'),use_selection=True,use_active_scene=True,export_yup=False,export_animations=False)
        stage(sc);render(sc,f'F01_State_S{si}_pov')
        cam=sc.camera;original=cam.matrix_world.copy();cam.data.type='ORTHO';cam.data.ortho_scale=.25
        sc.render.resolution_x=sc.render.resolution_y=640
        for label,loc in [('front',(0,-.4,.0425)),('side',(.4,0,.0425)),('45',(.29,-.29,.0425)),('top',(0,0,.5))]:
            cam.location=loc;cam.rotation_euler=(Vector((0,0,.0425))-cam.location).to_track_quat('-Z','Y').to_euler();render(sc,f'F01_State_S{si}_{label}')
        cam.matrix_world=original;cam.data.type='PERSP';sc.render.resolution_x=960;sc.render.resolution_y=540
        bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/'blend'/f'F01_State_S{si}.blend'))
        (ROOT/'report'/'food_build.json').write_text(json.dumps(REPORT,indent=2),encoding='utf-8')

def action_linear(idblock):
    a=idblock.animation_data.action
    for layer in a.layers:
        for strip in layer.strips:
            for bag in strip.channelbags:
                for fc in bag.fcurves:
                    for k in fc.keyframe_points:k.interpolation='LINEAR'

def tip_at(t,mirror):
    keys=[(0,(.40,-.10,.18)),(.4,(.285,-.10,.18)),(.65,(.12,-.05,.13)),(.9,(.015,-.025,.066)),(1.1,(.015,-.025,.069)),(1.35,(.010,-.045,.15)),(1.6,(.0,-.08,.29)),(1.9,(-.012,-.13,.48)),(2.2,(-.02,-.18,.70)),(2.55,(.06,-.30,.76)),(2.9,(.38,-.42,.82)),(3.6,(.38,-.42,.82))]
    for (ta,pa),(tb,pb) in zip(keys,keys[1:]):
        if ta<=t<=tb:
            q=(t-ta)/(tb-ta);p=Vector(pa).lerp(Vector(pb),q);p.x*=mirror;return p
    raise ValueError(t)

def lift_paths(t,mirror):
    si=globals().get('LIFT_STATE',0);base=paths_state(si)[:5];level=F['initial_broth_z']-F['states'][si]['broth_drop']
    if t<=.9:return base
    tip=tip_at(t,mirror);tip.z-=F['states'][si]['broth_drop']*max(0,1-(t-1.1)/.5);blend=min(1,(t-.9)/.2);result=[]
    for k,src in enumerate(base):
        length=SPEC['F02']['lengths'][k];pts=[]
        for j,origin in enumerate(src):
            u=j/48
            x=tip.x+.0023*math.cos(k*TAU/5)+.005*math.sin(u*8+k+t*3)*u
            y=tip.y+.0023*math.sin(k*TAU/5)+.009*math.sin(u*3.5+k*.7)*u+.018*u*u
            z=tip.z-length*u
            if z<level-.001:
                extra=level-.001-z;x+=.018*math.sin(extra*65+k)*min(1,extra/.025);y+=.018*math.cos(extra*60+k)*min(1,extra/.025);z=level-.001+.001*math.sin(u*15+k)
            pts.append(Vector(origin).lerp(Vector((x,y,z)),blend))
        result.append(pts)
    return result

def build_lift(mirror=1,si=0):
    global LIFT_STATE
    LIFT_STATE=si
    name='A_F02_Lift'+(f'_S{si}' if si else '')+('_Left' if mirror==-1 else '');sc=scene_new(name);append_bowl()
    # Retain 25 static strands plus the 5 animated strands: total exactly 30 at t=0.
    retained=tube(f'F01_Noodles_S{si}_Lifting',paths_state(si)[5:],material('M_NoodlesBase',F['noodles_colour'],.25))
    if mirror==1:export_static(retained)
    level=.065-F['states'][si]['broth_drop'];make_broth(si,level);make_garnish(si,level)
    n=tube('F02_LiftedNoodles',lift_paths(0,mirror),material('M_LiftNoodles',F['noodles_colour'],.25))
    n.shape_key_add(name='Basis');times=A['key_times'];keys=[]
    for i,t in enumerate(times):
        key=n.shape_key_add(name=f'Pose_{t:.2f}s');vv,_=tube_data(lift_paths(t,mirror))
        for v,co in zip(key.data,vv):v.co=co
        keys.append(key)
    for i,t in enumerate(times):
        for j,key in enumerate(keys):key.value=1.0 if i==j else 0.0;key.keyframe_insert('value',frame=t*24)
    action_linear(n.data.shape_keys);n.data.shape_keys.animation_data.action.name=name+'_Noodles'
    sticks=[];wood=material('M_ChopstickWood',[.39,.22,.09],.38)
    for side in [-1,1]:
        o=lathe('F02_Chopstick_'+('L' if side<0 else 'R'),[(0,0),(.0014,0),(.003,.235),(0,.235)],12,wood)
        bm=bmesh.new();bm.from_mesh(o.data);bmesh.ops.triangulate(bm,faces=list(bm.faces));bm.to_mesh(o.data);bm.free()
        o.rotation_mode='QUATERNION';sticks.append(o)
        for t in times:
            tip=tip_at(t,mirror);tip.z-=F['states'][si]['broth_drop']*max(0,min(1,1-(t-1.1)/.5));gap=.018 if t<=.9 else .0095
            o.location=tip+Vector((0,side*gap/2,0))
            direction=Vector((mirror*.91,-.15+side*.07,.39));o.rotation_quaternion=direction.to_track_quat('Z','Y')
            o.keyframe_insert('location',frame=t*24);o.keyframe_insert('rotation_quaternion',frame=t*24)
        action_linear(o);o.animation_data.action.name=name+'_Stick'+str(side)
    cam=stage(sc);sc.frame_set(0);select([n]+sticks)
    bpy.ops.export_scene.gltf(filepath=str(ROOT/'glb'/f'{name}.glb'),use_selection=True,use_active_scene=True,export_yup=False,export_animations=True,export_force_sampling=False,export_frame_range=False,export_animation_mode='ACTIVE_ACTIONS',export_nla_strips_merged_animation_name=name,export_morph=True)
    # Static F02 is the picked-up pose; it is supplemental, not an animation substitute.
    sc.frame_set(38,subframe=.4)
    if mirror==1 and si==0:
        deps=bpy.context.evaluated_depsgraph_get();me=bpy.data.meshes.new_from_object(n.evaluated_get(deps));o=bpy.data.objects.new('F02_LiftedNoodles_Static',me);sc.collection.objects.link(o);export_static(o,'F02_LiftedNoodles');bpy.data.objects.remove(o,do_unlink=True)
    qa=[]
    for t in [0,.4,.65,.9,1.1,1.35,1.6,1.9,2.2,2.9,3.6]:
        frame=t*24;sc.frame_set(int(frame),subframe=frame-int(frame));deps=bpy.context.evaluated_depsgraph_get()
        projected=[]
        for ob in [n]+sticks:
            evaluated=ob.evaluated_get(deps);me=evaluated.to_mesh()
            ps=[world_to_camera_view(sc,cam,evaluated.matrix_world@v.co) for v in me.vertices]
            projected.append({'object':ob.name,'visible_vertices':sum(p.z>0 and 0<=p.x<=1 and 0<=p.y<=1 for p in ps),'min_v':min(p.y for p in ps),'max_v':max(p.y for p in ps)})
            evaluated.to_mesh_clear()
        qa.append({'seconds':t,'projected':projected})
        if si==0 or t in [0,1.35,1.6,2.2]:render(sc,f'{name}_{round(t*100):03}')
    REPORT['animation'][name]={'duration':3.6,'fps':24,'starting_state':si,'source_strand_ids':F['states'][si]['noodle_ids'][:5],'static_strands':len(paths_state(si))-5,'strand_count':5,'shape_targets':len(keys),'framing':qa,'out_at_2_2':all(p['visible_vertices']==0 for q in qa if q['seconds']==2.2 for p in q['projected']),'out_at_2_9':all(p['visible_vertices']==0 for q in qa if q['seconds']==2.9 for p in q['projected'])}
    assert REPORT['animation'][name]['out_at_2_2'];assert REPORT['animation'][name]['out_at_2_9']
    sc.frame_set(38,subframe=.4);bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/'blend'/f'{name}.blend'))
    (ROOT/'report'/'food_build.json').write_text(json.dumps(REPORT,indent=2),encoding='utf-8')

if __name__=='__main__':
    assert bpy.app.background,'Use a separate background Blender process.'
    if '--extra-bites' in sys.argv:
        REPORT=json.loads((ROOT/'report'/'food_build.json').read_text())
        for si in [1,2]:
            for mirror in [1,-1]:build_lift(mirror,si)
    else:
        if '--only-animation' in sys.argv:REPORT=json.loads((ROOT/'report'/'food_build.json').read_text())
        else:build_states()
        for si in range(3):
            for mirror in [1,-1]:build_lift(mirror,si)
    print('FOOD_BUILD_COMPLETE',flush=True)
