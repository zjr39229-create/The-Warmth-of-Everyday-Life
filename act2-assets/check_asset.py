"""Run inside Blender; reports measured structural checks, not artistic approval."""
import bpy, bmesh, json, hashlib
from mathutils import Vector
from mathutils.kdtree import KDTree

def check_asset(obj, spec, output):
    me=obj.data; bm=bmesh.new(); bm.from_mesh(me)
    bounds=[Vector(v) for v in obj.bound_box]
    lo=Vector(tuple(min(v[i] for v in bounds) for i in range(3)))
    hi=Vector(tuple(max(v[i] for v in bounds) for i in range(3)))
    kd=KDTree(len(me.vertices))
    for v in me.vertices: kd.insert(v.co,v.index)
    kd.balance()
    duplicate=sum(len(kd.find_range(v.co,1e-7))-1 for v in me.vertices)//2
    expected=[spec.get('width',spec.get('diameter')),spec.get('depth',spec.get('diameter')),spec['height']]
    # Stool feet can project beyond the seat. Seat diameter checked separately by its top vertices.
    measured=list(hi-lo)
    if 'hole_diameter' in spec:
        top=[v.co for v in me.vertices if v.co.z>spec['height']-.005]
        measured[:2]=[max(v[i] for v in top)-min(v[i] for v in top) for i in range(2)]
    tests={
      '01_metric':bpy.context.scene.unit_settings.system=='METRIC' and bpy.context.scene.unit_settings.scale_length==1,
      '02_identity_transform':obj.location.length<1e-7 and Vector(obj.rotation_euler).length<1e-7 and (obj.scale-Vector((1,1,1))).length<1e-7,
      '03_ground':abs(lo.z)<=.002,
      '04_origin':abs((lo.x+hi.x)/2)<1e-5 and abs((lo.y+hi.y)/2)<1e-5,
      '05_front_contract':obj.get('front')=='-Y',
      '06_triangles_budget':all(len(p.vertices)==3 for p in me.polygons) and len(me.polygons)<=spec['budget'],
      '07_oriented_closed_surface':bm.calc_volume(signed=True)>0 and all(e.is_manifold and e.is_contiguous for e in bm.edges),
      '08_no_loose_duplicates_modifiers':duplicate==0 and all(v.link_faces for v in bm.verts) and len(obj.modifiers)==0,
      '09_materials':0<len(me.materials)<=3 and all(m.use_nodes and any(n.type=='BSDF_PRINCIPLED' for n in m.node_tree.nodes) and not any(n.type=='TEX_IMAGE' for n in m.node_tree.nodes) for m in me.materials),
      '10_dimensions':all(abs(a-b)/b<.02 for a,b in zip(measured,expected)),
      '11_single_mesh_no_parent':obj.parent is None and len([o for o in bpy.context.scene.objects if o.type=='MESH'])==1,
      '12_nonzero_faces':all(f.calc_area()>1e-12 for f in bm.faces),
      '13_no_component_above_height':hi.z<=spec['height']+1e-7,
      '14_exact_height':abs(hi.z-spec['height'])<1e-6
    }
    report={'asset':obj.name,'checks':tests,'triangles':len(me.polygons),'bounds_min':list(lo),'bounds_max':list(hi),'measured_dimensions':measured,'expected_dimensions':expected,'signed_volume':bm.calc_volume(signed=True),'duplicate_vertices':duplicate,'notes':['Front is a declared convention for symmetric props; inspect front preview.','Closed manifold and normal consistency do not alone prove absence of arbitrary self intersections. Structural unions remove intersecting internal surfaces.','Art direction and real-scene particle acceptance remain separate gates.']}
    report['checked_asset_spec']=spec
    report['asset_spec_sha256']=hashlib.sha256(json.dumps(spec,sort_keys=True).encode()).hexdigest()
    bm.free()
    output.with_suffix('.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
    output.write_text('\n'.join(f'{"PASS" if ok else "FAIL"} {key}' for key,ok in tests.items())+'\n'+json.dumps(report,indent=2),encoding='utf-8')
    if not all(tests.values()): raise RuntimeError('Asset check failed: '+str(tests))
    return report
