import json,struct
from pathlib import Path
root=Path(__file__).resolve().parents[1]
report={'reference':'User states actual bowl is rough, matte, nonmetallic; photo highlights are phone flash. Exact material unknown.','files':{}}
for name in ['B01_NoodleBowl']+[f'F01_State_S{i}' for i in range(4)]:
    b=(root/'glb'/f'{name}.glb').read_bytes()
    j=json.loads(b[20:20+struct.unpack_from('<I',b,12)[0]])
    mats=[m for m in j['materials'] if m.get('name','').startswith('M_BowlMatteBlack')]
    assert len(mats)==1
    m=mats[0];p=m['pbrMetallicRoughness'];e=m.get('extensions',{})
    assert abs(p.get('roughnessFactor',1.0)-1.0)<1e-6 and p['metallicFactor']==0
    assert e.get('KHR_materials_clearcoat',{}).get('clearcoatFactor',0)==0
    report['files'][name]={'roughness':p.get('roughnessFactor',1.0),'metallic':p['metallicFactor'],'coat':0,'extensions':e,'PASS':True}
report['PASS']=True
(root/'report'/'bowl_material_audit.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
print('MATTE_BOWL_PASS')
