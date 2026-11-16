"""Audit delivered bytes, not the generator's requested dimensions."""
from pathlib import Path
import json,struct,math,hashlib
ROOT=Path(__file__).resolve().parents[1];spec=json.loads((ROOT/'spec.json').read_text(encoding='utf-8'))
def glb(path):
    b=path.read_bytes();assert b[:4]==b'glTF';n=struct.unpack_from('<I',b,12)[0]
    j=json.loads(b[20:20+n]);return j,b[28+n:]
def values(j,b,idx):
    a=j['accessors'][idx];v=j['bufferViews'][a['bufferView']];n={'SCALAR':1,'VEC3':3,'VEC4':4}[a['type']]
    fmt={5126:'f',5125:'I',5123:'H'}[a['componentType']];size=struct.calcsize(fmt)*n;stride=v.get('byteStride',size);start=v.get('byteOffset',0)+a.get('byteOffset',0)
    return [struct.unpack_from('<'+fmt*n,b,start+k*stride) for k in range(a['count'])]
def obj_stats(path):
    verts=[];faces=[]
    for l in path.read_text().splitlines():
        if l.startswith('v '):verts.append(list(map(float,l.split()[1:4])))
        elif l.startswith('f '):faces.append([int(x.split('/')[0])-1 for x in l.split()[1:]])
    parent=list(range(len(verts)))
    def find(x):
        while parent[x]!=x:parent[x]=parent[parent[x]];x=parent[x]
        return x
    for f in faces:
        for v in f[1:]:parent[find(v)]=find(f[0])
    return {'vertices':len(verts),'triangles':len(faces),'all_triangles':all(len(f)==3 for f in faces),'components':len({find(i) for i in range(len(verts))}),
            'min':[min(p[k] for p in verts) for k in range(3)],'max':[max(p[k] for p in verts) for k in range(3)]}
result={'spec_sha256':hashlib.sha256((ROOT/'spec.json').read_bytes()).hexdigest(),'states':{},'animations':{}}
for si,st in enumerate(spec['F01']['states']):
    n=obj_stats(ROOT/'obj'/f'F01_Noodles_S{si}.obj');b=obj_stats(ROOT/'obj'/f'F01_Broth_S{si}.obj');j,_=glb(ROOT/'glb'/f'F01_State_S{si}.glb')
    checks={'actual_connected_strands':n['components']==st['noodle_count'],'triangles':n['all_triangles'] and b['all_triangles'],'broth_z':abs(b['max'][2]-(.065-st['broth_drop']))<1e-6,'single_scene':len(j['scenes'])==1,'no_preview_nodes':not any('PREVIEW' in x.get('name','') or 'QA_' in x.get('name','') for x in j['nodes'])}
    assert all(checks.values()),checks
    result['states'][st['name']]={'noodles':n,'broth':b,'checks':checks,'PASS':True}
for name in spec['A_F02_Lift']['variants']:
    j,b=glb(ROOT/'glb'/f'{name}.glb');a=j['animations'][0];times=[x[0] for s in a['samplers'] for x in values(j,b,s['input'])]
    paths=[c['target']['path'] for c in a['channels']]
    checks={'one_scene':len(j['scenes'])==1,'three_objects':len(j['nodes'])==3,'one_animation':len(j['animations'])==1,'named_clip':a['name']==name,'duration_3_6':abs(max(times)-3.6)<1e-5,'morph_and_transforms':'weights' in paths and 'translation' in paths,'exact_events':all(any(abs(t-event)<1e-5 for t in times) for event in [.4,2.2,2.9,3.6]),'no_scale_animation':'scale' not in paths}
    assert all(checks.values()),(name,checks)
    result['animations'][name]={'duration_from_binary':max(times),'channels':paths,'checks':checks,'PASS':True}
for si,count in enumerate([25,17,9]):
    st=obj_stats(ROOT/'obj'/f'F01_Noodles_S{si}_Lifting.obj');assert st['components']==count;result['states'][f'S{si}']['lifting_remainder']=st
result['PASS']=True
(ROOT/'report'/'food_export_audit.json').write_text(json.dumps(result,indent=2),encoding='utf-8')
print(json.dumps({'PASS':True,'strand_counts':[x['noodles']['components'] for x in result['states'].values()],'broth_z':[x['broth']['max'][2] for x in result['states'].values()],'clip_count':len(result['animations'])}))
