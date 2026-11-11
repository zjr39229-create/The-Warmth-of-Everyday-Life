import bpy,sys,json
from pathlib import Path
root=Path(__file__).resolve().parents[1];sys.path.insert(0,str(root))
from check_asset import check_asset
bpy.ops.wm.open_mainfile(filepath=str(root/'blend/T01_FoldingTable_Col.blend'))
s=json.loads((root/'spec.json').read_text(encoding='utf-8'))
o=next(o for o in bpy.context.scene.objects if o.name=='T01_FoldingTable')
check_asset(o,s['T01'],root/'report/T01_FoldingTable.txt')
assert o.data.color_attributes.get('Col') is not None
print('TABLE_COL_PASS')
