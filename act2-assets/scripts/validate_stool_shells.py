import bpy,json,sys
from pathlib import Path
from mathutils import Vector
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'scripts'))
from common import SPEC,beige_profile
s=SPEC['S02'];profile=beige_profile(s)
def intervals(z):
    xs=[]
    for (r1,z1),(r2,z2) in zip(profile,profile[1:]+profile[:1]):
        if min(z1,z2)<=z<max(z1,z2):xs.append(r1+(r2-r1)*(z-z1)/(z2-z1))
    xs.sort();return list(zip(xs[::2],xs[1::2]))
overlaps=[];gaps=[];offsets=[i*s['stack_step'] for i in range(3)]
levels=sorted(set(z+offset for _,z in profile for offset in offsets))
# Linear polygon sections: check both ends and midpoint of each distinct height interval.
for lo,hi in zip(levels,levels[1:]):
    if hi-lo<1e-8:continue
    for z in [lo+(hi-lo)*1e-5,(lo+hi)/2,hi-(hi-lo)*1e-5]:
        for i in range(3):
            for j in range(i+1,3):
                for a,b in intervals(z-offsets[i]):
                    for c,d in intervals(z-offsets[j]):
                        penetration=min(b,d)-max(a,c)
                        if penetration>1e-7:overlaps.append([i,j,z,penetration])
                        else:gaps.append(max(a,c)-min(b,d))
assert not overlaps,overlaps[:5]
evidence={'stack_offsets_m':offsets,'stack_height_m':s['height']+2*s['stack_step'],'profile_shell_intersections':overlaps,'min_radial_clearance_m':min(gaps),'note':'Geometry overlap check only; not structural load/stack stability certification.'}
for key in ['S02','S02_STACK3']:
    name=SPEC[key]['name'];bpy.ops.wm.open_mainfile(filepath=str(ROOT/'blend'/f'{name}.blend'));ob=bpy.context.scene.objects[name]
    hit,*_=ob.ray_cast(Vector((0,0,-.01)),Vector((0,0,1)))
    assert not hit,'Centre hole is blocked'
    hit,point,normal,face=ob.ray_cast(Vector((.06,0,-.01)),Vector((0,0,1)))
    assert hit and point.z>s['height']-.02,('Bottom opening obstructed',point)
    adjacency={v.index:[] for v in ob.data.vertices}
    for edge in ob.data.edges:
        a,b=edge.vertices;adjacency[a].append(b);adjacency[b].append(a)
    remaining=set(adjacency);components=[]
    while remaining:
        seed=remaining.pop();queue=[seed];indices=[seed]
        while queue:
            for n in adjacency[queue.pop()]:
                if n in remaining:remaining.remove(n);queue.append(n);indices.append(n)
        zs=[ob.data.vertices[i].co.z for i in indices];components.append([min(zs),max(zs)])
    assert len(components)==(1 if key=='S02' else 3)
    evidence[key]={'centre_hole_clear':True,'bottom_open':True,'first_surface_from_bottom_at_r60mm':point.z,'components_z_bounds':sorted(components)}
(ROOT/'report'/'S02_shell_and_stack.json').write_text(json.dumps(evidence,indent=2),encoding='utf-8')
print(json.dumps(evidence,indent=2))
