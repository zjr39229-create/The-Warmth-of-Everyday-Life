"""Render the EXPORTED GLB and test its mesh against the camera frustum."""
import bpy,sys,math,json
from pathlib import Path
from mathutils import Vector
sys.path.insert(0,str(Path(__file__).resolve().parent))
from build_food import ROOT,SPEC,scene_new,append_bowl,stage,render

def append_component(name):
    with bpy.data.libraries.load(str(ROOT/'blend'/f'{name}.blend'),link=False) as (src,dst):dst.objects=src.objects
    for o in dst.objects:
        if o:bpy.context.scene.collection.objects.link(o)

def clipped_triangle(points,planes):
    poly=list(points)
    for plane in planes:
        out=[]
        for a,b in zip(poly,poly[1:]+poly[:1]):
            da=plane(a);db=plane(b)
            if da>=0:out.append(a)
            if (da>=0)!=(db>=0):out.append(a.lerp(b,da/(da-db)))
        poly=out
        if not poly:return False
    return True

reports={}
for name in SPEC['A_F02_Lift']['variants']:
    sc=scene_new('ROUNDTRIP_'+name)
    bpy.ops.import_scene.gltf(filepath=str(ROOT/'glb'/f'{name}.glb'))
    moving=[o for o in sc.objects if o.type=='MESH'];assert len(moving)==3
    # Project contract intentionally stores Z-up in GLB. Cancel Blender importer's
    # automatic +90-degree Y-up conversion, once, at a parent node.
    root=bpy.data.objects.new('IMPORT_ZUP_CONTRACT',None);sc.collection.objects.link(root);root.rotation_euler.x=-math.pi/2
    for ob in moving:ob.parent=root
    cam=stage(sc);inverse=cam.matrix_world.inverted();bpy.context.view_layer.update();inverse=cam.matrix_world.inverted()
    v=math.tan(math.radians(35/2));h=v*960/540
    planes=[lambda p:p.x-p.z*h,lambda p:-p.x-p.z*h,lambda p:p.y-p.z*v,lambda p:-p.y-p.z*v,lambda p:-p.z-.001,lambda p:100+p.z]
    checks=[]
    times=[.35,.4,1.6]+[2.2+i*(1.4/34) for i in range(35)]
    for t in times:
        f=t*24;sc.frame_set(int(f),subframe=f-int(f));dg=bpy.context.evaluated_depsgraph_get();counts=[]
        for ob in moving:
            ev=ob.evaluated_get(dg);me=ev.to_mesh();me.calc_loop_triangles();transform=inverse@ev.matrix_world;pts=[transform@v.co for v in me.vertices]
            cnt=sum(clipped_triangle([pts[i] for i in tri.vertices],planes) for tri in me.loop_triangles)
            counts.append({'object':ob.name,'visible_triangles':cnt});ev.to_mesh_clear()
        checks.append({'seconds':t,'objects':counts})
    passed=all(sum(o['visible_triangles'] for o in c['objects'])==0 for c in checks if c['seconds']>=2.2)
    assert passed,(name,checks)
    # Actual exported GLB must put the sticks in frame at the requested entry time.
    at_entry=next(c for c in checks if c['seconds']==.4)
    entry=any('Chopstick' in o['object'] and o['visible_triangles']>0 for o in at_entry['objects'])
    assert entry,name
    reports[name]={'PASS':passed and entry,'frustum_triangle_clipping':checks}
    si=1 if '_S1' in name else 2 if '_S2' in name else 0
    append_bowl()
    for part in [f'F01_Noodles_S{si}_Lifting',f'F01_Broth_S{si}',f'F01_Garnish_S{si}']:append_component(part)
    for t in [1.6,2.2]:
        sc.frame_set(0);bpy.context.view_layer.update()
        sc.frame_set(int(t*24),subframe=t*24-int(t*24));bpy.context.view_layer.update();render(sc,'ROUNDTRIP_'+name+f'_{int(t*100)}')
    if name=='A_F02_Lift' and '--no-sequence' not in sys.argv:
        frames=ROOT/'preview'/'lift_frames';frames.mkdir(exist_ok=True)
        sc.render.resolution_x=640;sc.render.resolution_y=360;sc.cycles.samples=16
        for frame in range(87):
            sc.frame_set(frame);sc.render.filepath=str(frames/f'{frame:03}.png');bpy.ops.render.render(write_still=True)
(ROOT/'report'/'food_roundtrip.json').write_text(json.dumps(reports,indent=2),encoding='utf-8')
print('ROUNDTRIP_PASS',flush=True)
