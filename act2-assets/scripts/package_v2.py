"""Package the three current deliverables, excluding obsolete files and backups."""
from pathlib import Path
import zipfile,json,hashlib
ROOT=Path(__file__).resolve().parents[1]
names=['T01_FoldingTable','S02_BeigeStool','S02_BeigeStool_Stack3']
files=[ROOT/p for p in ['README.md','DELIVERY_v2.md','spec.json','check_asset.py','SCENE_FACTS.md','QUESTIONS.md']]
files+=list((ROOT/'scripts').glob('*.py'))
for name in names:
    files += [ROOT/folder/f'{name}.{ext}' for folder,ext in [('obj','obj'),('obj','mtl'),('glb','glb'),('blend','blend'),('report','json'),('report','txt')]]
    files += [ROOT/'preview'/f'{name}_{view}.png' for view in ['front','side','45','detail']]
files += [ROOT/p for p in ['report/export_audit.json','report/T01_height_scaling.json','report/S02_shell_and_stack.json','report/S02_shape_correction.md','preview/v2_furniture_review.png','blend/Act2_FurnitureReview_v003.blend']]
# The review layout uses the existing bowl; include its source for replaying that layout.
files += [ROOT/'blend'/'B01_NoodleBowl.blend']
manifest={str(p.relative_to(ROOT)).replace('\\','/'):{'bytes':p.stat().st_size,'sha256':hashlib.sha256(p.read_bytes()).hexdigest()} for p in files}
manifest_path=ROOT/'report'/'delivery_manifest.json';manifest_path.write_text(json.dumps(manifest,indent=2),encoding='utf-8')
out=ROOT/'Act2_T01_S02_v3_delivery.zip'
with zipfile.ZipFile(out,'w',zipfile.ZIP_DEFLATED) as z:
    for p in files+[manifest_path]:z.write(p,p.relative_to(ROOT))
with zipfile.ZipFile(out) as z:assert z.testzip() is None
print(str(out),out.stat().st_size,'bytes',len(files)+1,'files')
