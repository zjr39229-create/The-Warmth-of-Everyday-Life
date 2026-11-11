from pathlib import Path
import json,struct,math
R=Path(__file__).resolve().parents[1]
def obj(name):
    vv=[];ff=[];cols=[]
    for l in (R/'obj'/f'{name}.obj').read_text().splitlines():
        if l.startswith('v '):
            v=list(map(float,l.split()[1:]));vv.append(v[:3]);cols.append(v[3:])
        elif l.startswith('f '):ff.append([int(s.split('/')[0])-1 for s in l.split()[1:]])
    parent=list(range(len(vv)))
    def find(a):
        while parent[a]!=a:parent[a]=parent[parent[a]];a=parent[a]
        return a
    for face in ff:
        for i in face[1:]:parent[find(i)]=find(face[0])
    components=len({find(i) for i in range(len(vv))})
    area=0
    for face in ff:
        a,b,c=[vv[i] for i in face];area+=max(0,((b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]))/2)
    return vv,ff,cols,components,area
def glb(name):
    b=(R/'glb'/f'{name}.glb').read_bytes();return json.loads(b[20:20+struct.unpack_from('<I',b,12)[0]])
states=json.loads((R/'states.json').read_text());report={'states':{},'animations':{}}
for i,s in enumerate(states['states']):
    v,faces,_,parts,_=obj(f'F01_Noodles_S{i}')
    assert parts==s['strands'] and len(v)==s['strands']*49*12
    b,_,_,pools,area=obj(f'F01_Broth_S{i}')
    height=max(p[2] for p in b);rad=max(math.hypot(p[0],p[1]) for p in b);coverage=area/(math.pi*.084**2)*100
    assert abs(height-s['brothHeight'])<1e-6 and abs(rad-s['brothRadius'])<1e-6
    assert abs(coverage-s['coverage'])<.001 and pools==(4 if i==3 else 1)
    if i==3:assert coverage<=45 and min(math.hypot(p[0],p[1]) for p in b)>.01
    report['states'][s['id']]={'height':height,'radius':rad,'coverage_percent':coverage,'pools':pools,'strands':parts,'radial_segments':12,'PASS':True}
for name in json.loads((R/'spec.json').read_text(encoding='utf-8'))['A_F02_Lift']['variants']:
    j=glb(name);a=j['animations'][0];times=[j['accessors'][s['input']]['max'][0] for s in a['samplers']]
    assert abs(max(times)-3.6)<1e-5
    assert any('weights'==c['target']['path'] for c in a['channels'])
    report['animations'][name]={'duration':max(times),'PASS':True}
v,_,colors,_,_=obj('T01_FoldingTable')
corner=[c for p,c in zip(v,colors) if abs(p[0])>.56 and abs(p[1])>.26 and p[2]>.429]
assert corner and all(max(c)<.3 for c in corner)
assert abs(max(p[2] for p in v)-.46)<1e-6
report['table']={'corner_vertices':len(corner),'max_corner_rgb':max(max(c) for c in corner),'height':max(p[2] for p in v),'PASS':True}
v,_,colors,_,_=obj('P03_WaterBottle')
def luma(c):return sum(w*x for w,x in zip([.2126,.7152,.0722],c))
body=[luma(c) for p,c in zip(v,colors) if .025<p[2]<.055]
label=[luma(c) for p,c in zip(v,colors) if .080<p[2]<.115]
# Existing mesh has only label boundary rings: use all label-coloured vertices.
if not label:label=[luma(c) for p,c in zip(v,colors) if c[2]>c[0]+.1]
delta=sum(body)/len(body)-sum(label)/len(label)
assert delta>=.15
report['bottle']={'exported_luminance_delta':delta,'PASS':True}
report['PASS']=True
(R/'report/round3_export_audit.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
print(json.dumps(report,indent=2))
