"""Read actual OBJ/GLB vertex payloads and compare with current per-asset spec hashes."""
import json,struct,hashlib
from pathlib import Path
from PIL import Image,ImageDraw
ROOT=Path(__file__).resolve().parents[1]
spec=json.loads((ROOT/'spec.json').read_text(encoding='utf-8'));keys=['T01','S02','S02_STACK3'];reports=[]
def positions(g,binary,idx):
    a=g['accessors'][idx];v=g['bufferViews'][a['bufferView']]
    assert a['componentType']==5126 and a['type']=='VEC3'
    offset=v.get('byteOffset',0)+a.get('byteOffset',0);stride=v.get('byteStride',12)
    return [struct.unpack_from('<3f',binary,offset+i*stride) for i in range(a['count'])]
def bounds(v):return [[min(p[i] for p in v) for i in range(3)],[max(p[i] for p in v) for i in range(3)]]
def srgb(x):return x/12.92 if x<=.04045 else ((x+.055)/1.055)**2.4
for key in keys:
    s=spec[key];name=s['name'];report=json.loads((ROOT/'report'/f'{name}.json').read_text())
    assert all(report['checks'].values())
    assert report['asset_spec_sha256']==hashlib.sha256(json.dumps(s,sort_keys=True).encode()).hexdigest()
    raw=(ROOT/'glb'/f'{name}.glb').read_bytes();magic,ver,length=struct.unpack_from('<4sII',raw)
    assert magic==b'glTF' and ver==2 and length==len(raw)
    ln,typ=struct.unpack_from('<II',raw,12);assert typ==0x4e4f534a
    g=json.loads(raw[20:20+ln]);bln,btyp=struct.unpack_from('<II',raw,20+ln);assert btyp==0x004e4942
    binary=raw[28+ln:28+ln+bln]
    assert len(g['meshes'])==len(g['scenes'])==len(g['nodes'])==1 and not g.get('images')
    node=g['nodes'][0]
    assert 'children' not in node and node.get('translation',[0,0,0])==[0,0,0] and node.get('scale',[1,1,1])==[1,1,1] and node.get('rotation',[0,0,0,1])==[0,0,0,1]
    prim=g['meshes'][0]['primitives'];tris=sum(g['accessors'][p['indices']]['count']//3 for p in prim)
    assert tris==report['triangles']
    gv=[v for p in prim for v in positions(g,binary,p['attributes']['POSITION'])]
    ov=[list(map(float,l.split()[1:4])) for l in (ROOT/'obj'/f'{name}.obj').read_text().splitlines() if l.startswith('v ')]
    gb,ob=bounds(gv),bounds(ov)
    for bb in [gb,ob]:
        assert abs(bb[0][2])<1e-7 and abs(bb[1][2]-s['height'])<1e-7
        assert all(abs(bb[j][i]-report['bounds_min' if j==0 else 'bounds_max'][i])<1e-6 for j in range(2) for i in range(3))
    if key=='T01':
        mat=next(m for m in g['materials'] if m['name']=='M_TableGreen')
        assert all(abs(a-srgb(b))<1e-6 for a,b in zip(mat['pbrMetallicRoughness']['baseColorFactor'][:3],s['colour']))
        assert any(abs(v[2]-(s['height']-s['top_thickness']))<1e-7 for v in gv)
    else:
        source=spec['S02'];mat=g['materials'][0];pbr=mat['pbrMetallicRoughness']
        assert abs(pbr.get('metallicFactor',1))<1e-7
        assert abs(pbr.get('roughnessFactor',1)-source['roughness'])<1e-6
        assert all(abs(a-srgb(b))<1e-6 for a,b in zip(pbr['baseColorFactor'][:3],source['colour']))
        coat=mat.get('extensions',{}).get('KHR_materials_clearcoat',{})
        assert abs(coat.get('clearcoatFactor',0)-source['coat'])<1e-6
    for folder,ext in [('obj','obj'),('obj','mtl'),('glb','glb'),('blend','blend')]:assert (ROOT/folder/f'{name}.{ext}').stat().st_size>0
    for view in ['front','side','45','detail']:
        im=Image.open(ROOT/'preview'/f'{name}_{view}.png');im.verify()
    reports.append({'asset':name,'status':'PASS','height_target_m':s['height'],'OBJ_bounds':ob,'GLB_bounds':gb,'triangles':tris,'materials':len(g['materials']),'spec_hash_matches':True})
sheet=Image.new('RGB',(1280,960),(45,45,45));d=ImageDraw.Draw(sheet)
for i,key in enumerate(keys):
    for j,view in enumerate(['front','side','45','detail']):
        sheet.paste(Image.open(ROOT/'preview'/f'{spec[key]["name"]}_{view}.png').convert('RGB').resize((320,320)),(j*320,i*320))
        d.text((j*320+8,i*320+8),f'{key} / {spec[key]["height"]*1000:g} mm / {view}',fill='white')
sheet.save(ROOT/'preview'/'v2_furniture_review.png')
(ROOT/'report'/'export_audit.json').write_text(json.dumps(reports,indent=2),encoding='utf-8')
print(json.dumps(reports,indent=2))
