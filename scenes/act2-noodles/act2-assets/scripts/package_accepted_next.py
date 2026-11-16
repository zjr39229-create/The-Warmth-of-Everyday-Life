from pathlib import Path
import json,struct,shutil,zipfile
R=Path(__file__).resolve().parents[1]
report={}
for name in ['P03_WaterBottle','T01_FoldingTable']:
    b=(R/'glb'/f'{name}.glb').read_bytes();n=struct.unpack_from('<I',b,12)[0];j=json.loads(b[20:20+n])
    primitives=[p for m in j['meshes'] for p in m['primitives']]
    assert any('COLOR_0' in p['attributes'] for p in primitives)
    rows=[l.split()[1:] for l in (R/'obj'/f'{name}.obj').read_text().splitlines() if l.startswith('v ')]
    assert all(len(v)==6 for v in rows)
    assert len({tuple(v[3:]) for v in rows})>1
    report[name]={'GLB_COLOR_0':True,'OBJ_vertex_RGB':True,'unique_colours':len({tuple(v[3:]) for v in rows}),'PASS':True}
table=json.loads((R/'report/T01_FoldingTable.json').read_text());assert all(table['checks'].values())
states=json.loads((R/'states.json').read_text())['states']
for st in states:
    pts=[list(map(float,l.split()[1:4])) for l in (R/'obj'/f"F01_Broth_{st['id']}.obj").read_text().splitlines() if l.startswith('v ')]
    assert abs(max(p[2] for p in pts)-(.065-st['brothDrop']))<1e-6
report['states_match_exported_broth']=True
(R/'report/accepted_next_export.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
entry=R/'00_新增预览_水瓶与脏污桌面';entry.mkdir(exist_ok=True)
for src,dst in {'blend/P03_WaterBottle.blend':'01_水瓶_55x190毫米.blend','blend/T01_FoldingTable_Col.blend':'02_绿桌_Col脏污顶点色.blend','preview/P03_WaterBottle_detail.png':'水瓶预览.png','preview/T01_Col_top.png':'桌面斑块预览.png'}.items():shutil.copy2(R/src,entry/dst)
(entry/'先看这个.txt').write_text('01 是水瓶，02 是 460 mm 绿桌的 Col 顶点色版。F12 查看渲染。\nOBJ 在 ../obj，GLB 在 ../glb；状态参数在 ../states.json。\n接入说明：../DELIVERY_water_table.md\n',encoding='utf-8-sig')
for p in R.glob('00_*/先看这个.txt'):
    s=p.read_text(encoding='utf-8-sig')
    if 'OBJ 在 ../obj' not in s:p.write_text(s+'\nOBJ 在 ../obj，GLB 在 ../glb。\n',encoding='utf-8-sig')
files=[R/'spec.json',R/'states.json',R/'DELIVERY_water_table.md',R/'check_asset.py']
for folder in ['blend','obj','glb','preview','report']:
    files.extend(p for p in (R/folder).iterdir() if p.is_file() and p.suffix not in ['.blend1','.log'] and p.name.startswith(('P03_WaterBottle','T01_FoldingTable','T01_Col','accepted_next_export')))
files.extend(R/'scripts'/n for n in ['build_accepted_next.py','check_table_col.py','package_accepted_next.py','common.py'])
files.extend(entry.iterdir())
zpath=R/'01_交付压缩包'/'Act2_Water_TableCol_states.zip'
with zipfile.ZipFile(zpath,'w',zipfile.ZIP_DEFLATED) as z:
    for p in files:z.write(p,p.relative_to(R))
print('PASS; package:',zpath,'files:',len(files))
