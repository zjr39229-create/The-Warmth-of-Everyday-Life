import bpy, bmesh, math, json, sys, os
from pathlib import Path
from mathutils import Vector
ROOT=Path(__file__).resolve().parents[1]
SPEC=json.loads((ROOT/'spec.json').read_text(encoding='utf-8'))
sys.path.insert(0,str(ROOT))
from check_asset import check_asset

def srgb(x): return x/12.92 if x<=.04045 else ((x+.055)/1.055)**2.4
def material(name,colour,roughness,metal=0,coat=0):
    m=bpy.data.materials.new(name); m.use_nodes=True
    p=next(n for n in m.node_tree.nodes if n.type=='BSDF_PRINCIPLED')
    c=tuple(srgb(x) for x in colour)+(1,)
    p.inputs['Base Color'].default_value=c; m.diffuse_color=c
    p.inputs['Roughness'].default_value=roughness; p.inputs['Metallic'].default_value=metal
    p.inputs['Coat Weight'].default_value=coat
    m['base_color_srgb']=colour
    return m

def mesh(name,verts,faces,mat):
    me=bpy.data.meshes.new(name);me.from_pydata(verts,[],faces);me.update()
    bm=bmesh.new();bm.from_mesh(me);bmesh.ops.remove_doubles(bm,verts=list(bm.verts),dist=1e-8)
    bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces));bm.to_mesh(me);bm.free()
    o=bpy.data.objects.new(name,me);bpy.context.scene.collection.objects.link(o);me.materials.append(mat)
    return o

def lathe(name,profile,n,mat,closed=False):
    v=[(r*math.cos(i*math.tau/n),r*math.sin(i*math.tau/n),z) for r,z in profile for i in range(n)]
    f=[]
    for j in range(len(profile) if closed else len(profile)-1):
        k=(j+1)%len(profile)
        for i in range(n): f.append((j*n+i,j*n+(i+1)%n,k*n+(i+1)%n,k*n+i))
    o=mesh(name,v,f,mat)
    bm=bmesh.new();bm.from_mesh(o.data);bmesh.ops.dissolve_degenerate(bm,dist=1e-8,edges=list(bm.edges));bm.to_mesh(o.data);bm.free()
    for p in o.data.polygons:p.use_smooth=True
    return o

def box(name,center,dims,mat,bevel=0):
    bpy.ops.mesh.primitive_cube_add(size=1,location=center);o=bpy.context.object;o.name=name;o.dimensions=dims
    bpy.ops.object.transform_apply(location=True,rotation=True,scale=True);o.data.materials.append(mat)
    if bevel:
        m=o.modifiers.new('single-segment bevel','BEVEL');m.width=bevel;m.segments=1
        bpy.ops.object.modifier_apply(modifier=m.name)
    return o

def bar(name,a,b,width,mat):
    a,b=Vector(a),Vector(b);d=b-a
    bpy.ops.mesh.primitive_cube_add(size=1,location=(a+b)/2);o=bpy.context.object;o.name=name
    o.dimensions=(width,width,d.length);o.rotation_euler=d.to_track_quat('Z','Y').to_euler()
    bpy.ops.object.transform_apply(location=True,rotation=True,scale=True);o.data.materials.append(mat)
    return o

def union(base,part):
    # Exact boolean is used only for structural joins, never micro-detail cuts.
    for mat in part.data.materials:
        if mat.name not in base.data.materials: base.data.materials.append(mat)
    bpy.context.view_layer.objects.active=base
    m=base.modifiers.new('structural_union','BOOLEAN');m.operation='UNION';m.solver='EXACT';m.object=part
    bpy.ops.object.modifier_apply(modifier=m.name);bpy.data.objects.remove(part,do_unlink=True)
    return base

def stool(s):
    m=material('M_PlasticPink',s['colour'],s['roughness'])
    r=s['diameter']/2;h=s['height'];t=s['shell'];hole=s['hole_diameter']/2;sk=s['skirt_depth']
    p=[(hole,h-.002),(r-.008,h-.001),(r-.002,h),(r,h-.003),(r,h-sk),(r-t,h-sk),(r-t,h-.005),(hole+t,h-.005),(hole+t,h-s['seat_thickness']),(hole,h-s['seat_thickness'])]
    o=lathe('S01_PlasticStool_Seat',p,s['segments'],m,True)
    # Four radial U-section shell legs, open inward, with horizontal grounded soles.
    top_r=r-.009; dz=h-.006;bottom_r=top_r+math.tan(math.radians(s['splay_degrees']))*dz
    for k in range(4):
        ang=math.pi/4+k*math.pi/2;co=math.cos(ang);si=math.sin(ang)
        w=s['leg_width'];d=s['leg_depth']
        poly=[(-w/2,d/2),(w/2,d/2),(w/2,-d/2),(w/2-t,-d/2),(w/2-t,d/2-t),(-w/2+t,d/2-t),(-w/2+t,-d/2),(-w/2,-d/2)]
        v=[]
        for z,rad,wide in [(0,bottom_r,1),(h-sk-.018,top_r+.007,1),(dz,top_r,1.75)]:
            for x,y in poly:
                x*=wide;v.append((co*(rad+y)-si*x,si*(rad+y)+co*x,z))
        n=len(poly);f=[tuple(reversed(range(n))),tuple(range(2*n,3*n))]
        for j in range(2):
            for i in range(n):f.append((j*n+i,j*n+(i+1)%n,(j+1)*n+(i+1)%n,(j+1)*n+i))
        union(o,mesh('S01_PlasticStool_Leg'+str(k+1),v,f,m))
    for face in o.data.polygons:
        if abs(face.normal.z)>.95:face.use_smooth=False
    return o

def rounded_panel(name,cx,w,d,z0,z1,r,mat):
    ring=[]
    for x,y,a in [(w/2-r,d/2-r,0),(-w/2+r,d/2-r,90),(-w/2+r,-d/2+r,180),(w/2-r,-d/2+r,270)]:
        for j in range(5):
            q=math.radians(a+j*22.5);ring.append((cx+x+r*math.cos(q),y+r*math.sin(q)))
    n=len(ring);v=[(x,y,z) for z in [z0,z1] for x,y in ring]
    f=[tuple(reversed(range(n))),tuple(range(n,2*n))]+[(i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n)]
    return mesh(name,v,f,mat)

def table(s):
    green=material('M_TableGreen',s['colour'],s['roughness']);steel=material('M_SteelChrome',s['steel_colour'],s['steel_roughness'],1)
    h=s['height'];w=s['width'];d=s['depth'];th=s['top_thickness'];seam=s['seam'];rim=s['rim']
    parts=[]
    for sign in [-1,1]:
        pw=(w-seam)/2;cx=sign*(w+seam)/4
        p=rounded_panel('T01_FoldingTable_Edge',cx,pw,d,h-th,h-rim,s['corner_radius'],steel)
        # Insert extends into metal frame; union removes the hidden internal layer.
        top=rounded_panel('T01_FoldingTable_Top',cx,pw-2*rim,d-2*rim,h-2*rim,h,s['corner_radius']-rim,green)
        union(p,top);parts.append(p)
    base=parts[0]
    # Tie both leaves together below the seam; short-side frames match the visible photo.
    t=s['tube'];tx=s['leg_top_x'];ty=s['leg_top_y'];bx=s['leg_bottom_x'];by=s['leg_bottom_y']
    rh=s['frame_reference_height'];rt=s['frame_reference_top_thickness'];factor=h/rh
    frame_bounds=[]
    def add_frame(part):
        # Scale EVERY frame vertex's Z, including bar section endpoints, in reference space.
        # The tabletop is generated separately at its unchanged 30 mm thickness.
        for v in part.data.vertices:v.co.z*=factor
        part.data.update()
        frame_bounds.append({'part':part.name,'min_z':min(v.co.z for v in part.data.vertices),'max_z':max(v.co.z for v in part.data.vertices)})
        return union(base,part)
    for y in [-ty,ty]: add_frame(bar('T01_FoldingTable_Rail',(-tx-.02,y,rh-rt+s['rail_embed']),(tx+.02,y,rh-rt+s['rail_embed']),t,steel))
    union(base,parts[1])
    for sx in [-1,1]:
        for sy in [-1,1]:
            # Skewed prism with flat top and bottom avoids below-ground rotated cube corners.
            v=[(sx*x+dx,sy*y+dy,z) for x,y,z in [(bx,by,0),(tx,ty,rh-rt+s['leg_embed'])] for dx,dy in [(-t/2,-t/2),(t/2,-t/2),(t/2,t/2),(-t/2,t/2)]]
            add_frame(mesh('T01_FoldingTable_Leg',v,[(0,3,2,1),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)],steel))
        for new_z in s['brace_heights']:
            z=new_z/factor;f=z/(rh-rt);x=bx+(tx-bx)*f;y=by+(ty-by)*f
            add_frame(bar('T01_FoldingTable_Crossbar',(sx*x,-y,z),(sx*x,y,z),t,steel))
        # Visible folding diagonal, a simplified load-bearing brace.
        dz=s['diagonal_start_height']/factor
        add_frame(bar('T01_FoldingTable_Diagonal',(sx*(bx+(tx-bx)*dz/(rh-rt)),-(by+(ty-by)*dz/(rh-rt)),dz),(sx*tx,ty,rh-rt+s['rail_embed']),t*.65,steel))
    evidence={'source_height':rh,'target_height':h,'z_factor':factor,'top_min_z':h-th,'top_max_z':h,'top_thickness':th,'brace_heights':s['brace_heights'],'diagonal_start_height':s['diagonal_start_height'],'frame_components':frame_bounds,'all_components_below_target':all(p['max_z']<=h+1e-7 for p in frame_bounds)}
    assert evidence['all_components_below_target']
    (ROOT/'report'/'T01_height_scaling.json').write_text(json.dumps(evidence,indent=2),encoding='utf-8')
    return base

def beige_profile(s):
    h=s['height'];r=s['diameter']/2;b=s['base_diameter']/2;t=s['shell'];hole=s['hole_diameter']/2
    e=s['edge_round']
    # One continuous outer frustum: no rib, step, waist, or overhanging seat cap.
    # Return around the open bottom and underside, then through the central hole collar.
    return [(hole,h-.003),(hole+.005,h),(r-e,h),(r,h-e),
            (b,e),(b,0),(b-t,0),(b-t,e),(r-t,h-e-t),
            (hole+t,h-t),(hole+t,h-s['hole_collar_depth']),(hole,h-s['hole_collar_depth'])]

def beige_stool(s):
    m=material('M_PlasticBeige',s['colour'],s['roughness'],metal=0,coat=s['coat'])
    p=next(n for n in m.node_tree.nodes if n.type=='BSDF_PRINCIPLED')
    p.inputs['IOR'].default_value=s['ior'];p.inputs['Coat Roughness'].default_value=s['coat_roughness']
    return lathe(s['name'],beige_profile(s),s['segments'],m,True)

def beige_stack(s):
    source=SPEC[s['source_asset']];parts=[]
    for i in range(s['count']):
        ob=beige_stool(source)
        for v in ob.data.vertices:v.co.z+=i*source['stack_step']
        group=ob.vertex_groups.new(name=f'Stool_{i+1}')
        group.add(list(range(len(ob.data.vertices))),1,'REPLACE');parts.append(ob)
    bpy.ops.object.select_all(action='DESELECT')
    for ob in parts:ob.select_set(True)
    bpy.context.view_layer.objects.active=parts[0];bpy.ops.object.join()
    # Unify identical material instances without changing physically separate nested shells.
    ob=parts[0];m=ob.data.materials[0];ob.data.materials.clear();ob.data.materials.append(m)
    for p in ob.data.polygons:p.material_index=0
    return ob

def bowl(s):
    m=material('M_BowlMatteBlack',s['colour'],s['roughness'],coat=s['coat'])
    p=m.node_tree.nodes.get('Principled BSDF')
    p.inputs['IOR'].default_value=s.get('ior',1.45)
    p.inputs['Specular IOR Level'].default_value=s.get('specular_ior_level',.08)
    r=s['diameter']/2;h=s['height'];foot=s['foot_diameter']/2;fh=s['foot_height'];t=s['wall'];fl=s['lip_flare']
    profile=[(0,fh),(foot-t,fh),(foot-t,0),(foot,0),(foot,fh),(r*.45,h*.13),(r*.57,h*.23),(r*.72,h*.40),(r*.85,h*.62),(r-fl,h*.92),(r,h-.002),(r-.001,h),(r-t,h-.001),(r-t-fl,h*.92),(r*.85-t,h*.62),(r*.72-t,h*.40),(r*.57-t,h*.23),(r*.45-t,h*.13+t),(foot-t,fh+t),(0,fh+t)]
    return lathe('B01_NoodleBowl',profile,s['segments'],m)

def finish(o,s):
    bpy.ops.object.select_all(action='DESELECT');o.select_set(True);bpy.context.view_layer.objects.active=o
    o.name=s['name'];o.data.name=o.name;o['front']='-Y';o['source_spec']='spec.json'
    # Remove duplicate material slots after unions.
    mats=list(o.data.materials);unique=[];indices=[]
    for m in mats:
        if m not in unique: unique.append(m)
        indices.append(unique.index(m))
    face_m=[indices[p.material_index] for p in o.data.polygons]
    o.data.materials.clear()
    for m in unique:o.data.materials.append(m)
    for p,i in zip(o.data.polygons,face_m):p.material_index=i
    bm=bmesh.new();bm.from_mesh(o.data);bmesh.ops.remove_doubles(bm,verts=list(bm.verts),dist=1e-7)
    bmesh.ops.dissolve_degenerate(bm,edges=list(bm.edges),dist=1e-8)
    bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces));bmesh.ops.triangulate(bm,faces=list(bm.faces));bm.to_mesh(o.data);bm.free();o.data.update()
    check_asset(o,s,ROOT/'report'/f'{o.name}.txt')
    return o

def export(o):
    name=o.name
    bpy.ops.wm.obj_export(filepath=str(ROOT/'obj'/f'{name}.obj'),export_selected_objects=True,forward_axis='NEGATIVE_Y',up_axis='Z',export_materials=True,export_triangulated_mesh=True)
    bpy.ops.export_scene.gltf(filepath=str(ROOT/'glb'/f'{name}.glb'),export_format='GLB',use_selection=True,use_active_scene=True,export_yup=False,export_animations=False)
    bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/'blend'/f'{name}.blend'))

def previews(o,s):
    scene=bpy.context.scene;size=max(o.dimensions);target=Vector((0,0,s['height']/2))
    world=bpy.data.worlds.new('PreviewWorld');world.use_nodes=True;scene.world=world
    bg=next(n for n in world.node_tree.nodes if n.type=='BACKGROUND');bg.inputs['Color'].default_value=(.16,.16,.16,1);bg.inputs['Strength'].default_value=.6
    for name,pos,power,col in [('Key',(-2,-3,4),350,(1,.87,.73)),('Fill',(3,-1,2),220,(.80,.88,1)),('Rim',(0,3,3),400,(1,1,1))]:
        data=bpy.data.lights.new('LGT-'+name,'AREA');data.energy=power*size**2;data.shape='DISK';data.size=size*2;data.color=col
        ob=bpy.data.objects.new('LGT-'+name,data);scene.collection.objects.link(ob);ob.location=target+Vector(pos)*size;ob.rotation_euler=(target-ob.location).to_track_quat('-Z','Y').to_euler()
    cd=bpy.data.cameras.new('CAM-QA');cam=bpy.data.objects.new('CAM-QA',cd);scene.collection.objects.link(cam);scene.camera=cam;cd.type='ORTHO';cd.ortho_scale=size*1.5
    scene.render.engine='CYCLES';scene.cycles.samples=SPEC['preview']['samples'];scene.cycles.use_denoising=True
    scene.render.resolution_x=scene.render.resolution_y=SPEC['preview']['resolution'];scene.render.resolution_percentage=100
    scene.render.image_settings.file_format='PNG';scene.view_settings.view_transform='AgX'
    for label,direction in [('front',(0,-3,0)),('side',(3,0,0)),('45',(2,-2,0)),('detail',(2,-2,1.8))]:
        cam.location=target+Vector(direction)*size;cam.rotation_euler=(target-cam.location).to_track_quat('-Z','Y').to_euler()
        scene.render.filepath=str(ROOT/'preview'/f'{o.name}_{label}.png');bpy.ops.render.render(write_still=True)

def build(key):
    if not bpy.app.background:raise RuntimeError('Use an isolated Blender background process, not the live user scene.')
    for folder in ['blend','obj','glb','preview','report']: (ROOT/folder).mkdir(exist_ok=True)
    scene=bpy.data.scenes.new('Act2_'+key);bpy.context.window.scene=scene
    # This process is explicitly --factory-startup; discard its untouched startup scene.
    for old in list(bpy.data.scenes):
        if old!=scene:bpy.data.scenes.remove(old)
    bpy.data.orphans_purge(do_recursive=True)
    scene.unit_settings.system='METRIC';scene.unit_settings.scale_length=1
    s=SPEC[key];o=finish({'S01':stool,'T01':table,'B01':bowl,'S02':beige_stool,'S02_STACK3':beige_stack}[key](s),s)
    export(o)
    if '--no-render' not in sys.argv:previews(o,s)
    print('ACT2_COMPLETE',key,flush=True)
