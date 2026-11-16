"""M1 batch 1, geometry-only review. Blender 5.x, no external dependencies.
Run: blender -b --python build_blockout.py -- --outdir PATH
Or exec(compile(open(script, encoding='utf-8').read(), script, 'exec')) in Blender.
Creates new scenes, never clears the user's scene. No cameras or lights created.
"""
import bpy, bmesh, math, json, sys, argparse
from pathlib import Path
from mathutils import Vector

argv = sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else []
ap = argparse.ArgumentParser()
ap.add_argument('--outdir', default=str(Path(__file__).parent / 'delivery'))
args = ap.parse_args(argv)
OUT = Path(args.outdir)
for folder in ('npc', 'vehicle', 'props', 'previews'):
    (OUT/folder).mkdir(parents=True, exist_ok=True)

def scene(name):
    s = bpy.data.scenes.new(name)
    bpy.context.window.scene = s
    s.unit_settings.system = 'METRIC'
    s.unit_settings.scale_length = 1
    return s

def active(obj):
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj

def mesh(name, verts, faces):
    m = bpy.data.meshes.new(name)
    m.from_pydata(verts, [], faces)
    m.update()
    o = bpy.data.objects.new('GEO-'+name, m)
    bpy.context.scene.collection.objects.link(o)
    return o

def apply(o, mod):
    active(o)
    bpy.ops.object.modifier_apply(modifier=mod.name)

def box(name, pos, dims, bevel=0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=pos)
    o=bpy.context.object; o.name='GEO-'+name; o.dimensions=dims
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    if bevel:
        m=o.modifiers.new('shape_chamfer','BEVEL'); m.width=bevel; m.segments=1
        apply(o,m)
    return o

def loft(name, rings, n=12):
    # z, center y, x radius, y radius
    vs=[(rx*math.cos(2*math.pi*i/n), cy+ry*math.sin(2*math.pi*i/n),z)
        for z,cy,rx,ry in rings for i in range(n)]
    fs=[tuple(reversed(range(n)))]
    for j in range(len(rings)-1):
        for i in range(n):
            k=j*n+i; q=j*n+(i+1)%n
            fs.append((k,q,q+n,k+n))
    fs.append(tuple(range((len(rings)-1)*n,len(rings)*n)))
    return mesh(name,vs,fs)

def limb(name,a,b,r1,r2,n=10):
    a,b=Vector(a),Vector(b); d=b-a
    bpy.ops.mesh.primitive_cone_add(vertices=n, radius1=r1, radius2=r2, depth=d.length, location=(a+b)/2)
    o=bpy.context.object; o.name='GEO-'+name
    o.rotation_mode='QUATERNION'; o.rotation_quaternion=d.to_track_quat('Z','Y')
    bpy.ops.object.transform_apply(location=True,rotation=True,scale=True)
    return o

def ellipsoid(name,pos,dims):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, location=pos)
    o=bpy.context.object; o.name='GEO-'+name; o.dimensions=dims
    bpy.ops.object.transform_apply(location=True,rotation=True,scale=True)
    return o

def join(parts,name):
    bpy.ops.object.select_all(action='DESELECT')
    for o in parts:o.select_set(True)
    bpy.context.view_layer.objects.active=parts[0]
    bpy.ops.object.join()
    o=parts[0]; o.name='GEO-'+name
    bpy.context.scene.cursor.location=(0,0,0)
    bpy.ops.object.origin_set(type='ORIGIN_CURSOR')
    return o

def finish(o):
    active(o)
    bpy.ops.object.transform_apply(location=True,rotation=True,scale=True)
    bm=bmesh.new(); bm.from_mesh(o.data)
    bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces))
    bmesh.ops.triangulate(bm,faces=list(bm.faces))
    bm.to_mesh(o.data); bm.free(); o.data.update()

def export(o,folder,stem,pose,origin,notes):
    finish(o); active(o)
    path=OUT/folder/stem
    # OBJ deliberately preserves Blender xyz, Z-up / forward -Y.
    with path.with_suffix('.obj').open('w',encoding='ascii') as f:
        f.write('# M1 BLOCKOUT: metres, Z-up, forward -Y, no materials\n')
        f.write('o '+stem+'\n')
        for v in o.data.vertices:f.write('v %.7f %.7f %.7f\n'%tuple(v.co))
        for p in o.data.polygons:f.write('f '+' '.join(str(i+1) for i in p.vertices)+'\n')
    bpy.ops.export_scene.gltf(filepath=str(path.with_suffix('.glb')),use_selection=True,use_active_scene=True,
        export_format='GLB',export_yup=True,export_animations=False,export_materials='NONE')
    coords=[v.co for v in o.data.vertices]
    lo=[min(v[i] for v in coords) for i in range(3)]
    hi=[max(v[i] for v in coords) for i in range(3)]
    return dict(id=stem,pose=pose,height_m=round(hi[2]-lo[2],5),
        bbox_m=dict(min=lo,max=hi,size=[hi[i]-lo[i] for i in range(3)],axis_order='XYZ'),
        origin=origin,forward='-Y',tris=len(o.data.polygons),materials=[],
        files=[folder+'/'+stem+'.obj',folder+'/'+stem+'.glb'],notes=notes)

def svg_preview(objects,filename):
    # Orthographic drawings only: no Blender Camera/Light objects.
    polys=[]
    for o in objects:
        o.data.calc_loop_triangles()
        for p in o.data.loop_triangles:
            polys.append([Vector(o.data.vertices[i].co) for i in p.vertices])
    views=[('FRONT / -Y',Vector((0,-1,0))),('SIDE / +X',Vector((1,0,0))),('THREE QUARTER',Vector((3,-5,2.6)).normalized())]
    ss=['<svg xmlns="http://www.w3.org/2000/svg" width="1500" height="650" viewBox="0 0 1500 650"><rect width="1500" height="650" fill="#202630"/>']
    for j,(label,eye) in enumerate(views):
        right=Vector((0,0,1)).cross(eye).normalized(); up=eye.cross(right)
        pts=[(v.dot(right),v.dot(up)) for p in polys for v in p]
        mn=[min(p[i] for p in pts) for i in (0,1)]; mx=[max(p[i] for p in pts) for i in (0,1)]
        scale=min(420/(mx[0]-mn[0]),490/(mx[1]-mn[1]))
        cx=(mn[0]+mx[0])/2; cy=(mn[1]+mx[1])/2
        for p in sorted(polys,key=lambda p:sum(v.dot(eye) for v in p)):
            n=(p[1]-p[0]).cross(p[2]-p[0]).normalized()
            val=int(125+80*max(0,n.dot(Vector((-0.4,-0.6,0.8)).normalized())))
            xy=' '.join('%.1f,%.1f'%(j*500+250+(v.dot(right)-cx)*scale,345-(v.dot(up)-cy)*scale) for v in p)
            ss.append('<polygon points="%s" fill="rgb(%d,%d,%d)"/>'%(xy,val,val,val))
        ss.append('<text x="%d" y="45" fill="#e8e2d8" font-family="sans-serif" font-size="18">%s</text>'%(j*500+40,label))
    ss.append('<text x="40" y="625" fill="#e8e2d8" font-family="sans-serif" font-size="18">M1 / BLOCKOUT v001 / geometry review / no production materials</text></svg>')
    (OUT/'previews'/filename).write_text('\n'.join(ss),encoding='utf-8')

boss_scene=scene('M1_Boss_Blockout_v001')
parts=[]
for side in (-1,1):
    x=side*.115
    parts.append(box('work_shoe',(x,-.035,.055),(.14,.28,.11),.025))
    parts.append(limb('trouser_lower',(x,.025,.085),(x,.045,.48),.066,.078))
    parts.append(limb('trouser_upper',(x,.045,.45),(side*.10,.055,.91),.078,.092))
parts.append(loft('hips',[(.81,.05,.17,.105),(.94,.04,.175,.13),(1.02,.025,.16,.125)]))
parts.append(loft('work_shirt',[(.91,.025,.17,.13),(1.08,.005,.188,.146),(1.28,-.025,.21,.13),(1.39,-.025,.205,.10),(1.43,-.025,.14,.08)]))
parts.append(limb('neck',(0,-.025,1.39),(0,-.045,1.50),.055,.051))
parts.append(loft('head',[(1.465,-.075,.052,.058),(1.50,-.075,.078,.083),(1.60,-.055,.09,.09),(1.67,-.04,.082,.079),(1.70,-.033,.055,.055)]))
parts.append(ellipsoid('nose_plane',(0,-.143,1.557),(.047,.045,.055)))
# asymmetric bent arms, thick oversleeves and mitten hands
for label,sh,el,wr in [('R',(.19,-.02,1.355),(.32,-.19,1.17),(.28,-.53,1.16)),('L',(-.19,-.02,1.355),(-.33,-.12,1.12),(-.25,-.40,1.13))]:
    parts.append(limb(label+'_sleeve',sh,el,.085,.073))
    parts.append(ellipsoid(label+'_elbow',el,(.144,.144,.144)))
    parts.append(limb(label+'_oversleeve',el,wr,.076,.053))
    parts.append(ellipsoid(label+'_mitten',(wr[0],wr[1]-.035,wr[2]),(.083,.115,.078)))
# Thick apron volume is fused into torso; broad hem remains legible in silhouette.
parts.append(mesh('apron', [(-.12,-.16,1.35),(.12,-.16,1.35),(.19,-.18,.67),(-.19,-.18,.67),(-.12,-.11,1.35),(.12,-.11,1.35),(.19,-.12,.67),(-.19,-.12,.67)],[(0,3,2,1),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)]))
boss=join(parts,'boss_cook_blockout')
rem=boss.modifiers.new('fused_clay','REMESH'); rem.mode='VOXEL'; rem.voxel_size=.009; rem.use_smooth_shade=False
apply(boss,rem)
dec=boss.modifiers.new('blockout_facets','DECIMATE'); dec.ratio=.17; apply(boss,dec)
# normalize top and soles once; later poses must reuse this exact base proportion.
zmin=min(v.co.z for v in boss.data.vertices); zmax=max(v.co.z for v in boss.data.vertices)
for v in boss.data.vertices:v.co.z=(v.co.z-zmin)*1.70/(zmax-zmin)
boss_entry=export(boss,'npc','boss_cook_blockout','cook','feet_ground_center','Batch 1 grey blockout; apron and oversleeves fused; no final material slots. Approval pending.')
shaft=limb('ladle_handle',(.28,-.48,1.19),(.17,-.98,.91),.018,.018,10)
# Solid thick bowl shell via lathe profile, no transparency or perforation details.
profile=[(0,.855),(.055,.855),(.095,.88),(.11,.915),(.11,.94),(.084,.928),(.066,.904),(0,.895)]
verts=[]; faces=[]; N=16
for r,z in profile:
    for i in range(N):verts.append((.17+r*math.cos(i*2*math.pi/N),-1.02+r*math.sin(i*2*math.pi/N),z))
for j in range(len(profile)-1):
    for i in range(N):faces.append((j*N+i,j*N+(i+1)%N,(j+1)*N+(i+1)%N,(j+1)*N+i))
bowl=mesh('ladle_cup',verts,faces)
# merge coincident pole vertices before boolean union
bm=bmesh.new(); bm.from_mesh(bowl.data); bmesh.ops.remove_doubles(bm,verts=list(bm.verts),dist=.00001); bm.to_mesh(bowl.data); bm.free()
finish(bowl); finish(shaft)
mod=bowl.modifiers.new('handle_union','BOOLEAN'); mod.operation='UNION'; mod.object=shaft; apply(bowl,mod); bpy.data.objects.remove(shaft,do_unlink=True)
ladle=join([bowl],'prop_ladle')
prop_entry=export(ladle,'props','prop_ladle','cook_attachment','feet_ground_center','Coordinates share boss ground origin; import at identity to align with hand. Prop itself is intentionally above ground.')
svg_preview([boss,ladle],'boss_cook_blockout.svg')
bpy.data.libraries.write(str(OUT/'npc'/'boss_cook_blockout_v001.blend'),{boss_scene})

van_scene=scene('M1_Van_Blockout_v001')
body=loft('van_shell',[(.34,0,.75,1.53),(.80,0,.75,1.53),(1.04,.025,.745,1.49),(1.46,.10,.70,1.37),(1.55,.10,.67,1.34)],4)
# rectangular cross-section instead of elliptical diamond
for v in body.data.vertices:
    j=v.index//4; i=v.index%4
    z,cy,rx,ry=[(.34,0,.75,1.53),(.80,0,.75,1.53),(1.04,.025,.745,1.49),(1.46,.10,.70,1.37),(1.55,.10,.67,1.34)][j]
    v.co=(rx*(1 if i in (0,1) else -1),cy+ry*(-1 if i in (0,3) else 1),z)
finish(body)
cut=box('open_underbody_cutter',(0,0,.60),(1.28,2.50,1.64))
m=body.modifiers.new('hollow_open_bottom','BOOLEAN'); m.operation='DIFFERENCE'; m.object=cut; apply(body,m); bpy.data.objects.remove(cut,do_unlink=True)
for y in (-1.01,1.01):
    cut=limb('arch_cut',(-1,y,.28),(1,y,.28),.335,.335,20)
    m=body.modifiers.new('wheel_arch','BOOLEAN'); m.operation='DIFFERENCE'; m.object=cut; apply(body,m); bpy.data.objects.remove(cut,do_unlink=True)
parts=[body]
for x in (-.70,.70):
    for y in (-1.01,1.01):
        parts.append(limb('tire',(x-.095,y,.28),(x+.095,y,.28),.28,.28,20))
        # hub inset into wheel silhouette; union in next stage if material topology changes
        outer=x+(.095 if x>0 else -.095)
        parts.append(limb('hub',(outer,y,.28),(outer+(.006 if x>0 else -.006),y,.28),.145,.145,12))
for y in (-1.565,1.565):parts.append(box('bumper',(0,y,.39),(1.52,.07,.14),.025))
# Thin broad separated plaques indicate glazing zones in clay, without baked color.
for x in (-.754,.754):
    for y,length in [(-.89,.67),(-.04,.80),(.89,.85)]:
        parts.append(box('side_window',(x,y,1.13),(.018,length,.36),.015))
for x in (-.55,.55):
    parts.append(box('front_lamp',(x,-1.535,.70),(.28,.035,.16),.02))
    parts.append(box('tail_lamp',(x,1.535,.68),(.16,.035,.27),.02))
for x in (-.78,.78):parts.append(box('mirror',(x,-1.18,1.09),(.04,.18,.13),.012))
van=join(parts,'van_blockout')
van_entry=export(van,'vehicle','van_blockout','static','wheels_ground_center','Grey blockout: 3.2 m long, 1.6 m wide including mirrors, 1.55 m high. Hollow underside, real wheel-arch cuts. Glazing plaques provisional, final surface integration pending approval.')
svg_preview([van],'van_blockout.svg')
bpy.data.libraries.write(str(OUT/'vehicle'/'van_blockout_v001.blend'),{van_scene})
(OUT/'manifest.json').write_text(json.dumps(dict(stage='blockout_v001_pending_user_review',units='metres',obj_axes='Z-up, forward -Y',glb_axes='Blender automatic Y-up conversion',validation='Export metadata only. No asset_lint, point-cloud sampling or complete acceptance checks performed.',assets=[boss_entry,van_entry,prop_entry]),ensure_ascii=False,indent=2),encoding='utf-8')
print('M1_BLOCKOUT_DONE',json.dumps([(e['id'],e['tris'],e['bbox_m']['size']) for e in (boss_entry,van_entry,prop_entry)]))
