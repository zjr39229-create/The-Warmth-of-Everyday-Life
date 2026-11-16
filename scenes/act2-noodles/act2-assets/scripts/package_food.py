from pathlib import Path
from PIL import Image,ImageDraw,ImageFont
import json,zipfile,hashlib
ROOT=Path(__file__).resolve().parents[1];P=ROOT/'preview'
font=ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',22)
small=ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',17)
sheet=Image.new('RGB',(1600,405),'#182126');d=ImageDraw.Draw(sheet)
for i,(count,drop) in enumerate(zip([30,22,14,5],[0,4,12,30])):
    im=Image.open(P/f'F01_State_S{i}_pov.png').convert('RGB').crop((300,120,660,440)).resize((400,355))
    sheet.paste(im,(400*i,50));d.text((400*i+15,10),f'S{i} · {count} 根 · 汤面下降 {drop} mm',font=font,fill='white')
sheet.save(P/'food_states_contact.png')
times=[0,.4,.65,.9,1.1,1.35,1.6,1.9,2.2,2.9,3.6]
sheet=Image.new('RGB',(1440,906),'#182126');d=ImageDraw.Draw(sheet)
for i,t in enumerate(times):
    im=Image.open(P/f'A_F02_Lift_{round(t*100):03}.png').convert('RGB').resize((480,270))
    x=i%3*480;y=i//3*302
    # Four rows are allocated below by expanding the sheet when needed.
    if y+302>sheet.height:
        bigger=Image.new('RGB',(1440,y+302),'#182126');bigger.paste(sheet,(0,0));sheet=bigger;d=ImageDraw.Draw(sheet)
    sheet.paste(im,(x,y+32));d.text((x+12,y+4),f'{t:.2f} s',font=small,fill='white')
sheet.save(P/'lift_contact.png')
files=sorted((P/'lift_frames').glob('*.png'));assert len(files)==87,len(files)
frames=[Image.open(p).convert('RGB') for p in files]
duration=[round(min((i+1)/24,3.6)*100)*10-round((i/24)*100)*10 for i in range(87)]
assert sum(duration)==3600
frames[0].save(P/'A_F02_Lift_preview.gif',save_all=True,append_images=frames[1:],duration=duration,loop=0,optimize=True)
audit=json.loads((ROOT/'report/food_export_audit.json').read_text());roundtrip=json.loads((ROOT/'report/food_roundtrip.json').read_text());assert audit['PASS'] and all(x['PASS'] for x in roundtrip.values())
chosen=[ROOT/'spec.json',ROOT/'DELIVERY_food.md',ROOT/'check_asset.py']
for folder in ['obj','glb','blend','preview']:
    for p in (ROOT/folder).iterdir():
        if p.is_file() and p.suffix not in ['.blend1'] and (p.name.startswith(('F01_','F02_','A_F02_','B01_NoodleBowl','ROUNDTRIP_')) or p.name in ['food_states_contact.png','lift_contact.png']):
            if 'Static' not in p.name:chosen.append(p)
for name in ['configure_food.py','build_food.py','audit_food.py','audit_bowl_material.py','verify_food_roundtrip.py','package_food.py','open_food_review.py','common.py']:
    chosen.append(ROOT/'scripts'/name)
for name in ['food_build.json','food_export_audit.json','food_roundtrip.json','bowl_material_audit.json']:chosen.append(ROOT/'report'/name)
manifest={str(p.relative_to(ROOT)).replace('\\','/'):{'bytes':p.stat().st_size,'sha256':hashlib.sha256(p.read_bytes()).hexdigest()} for p in chosen}
mf=ROOT/'report'/'food_manifest.json';mf.write_text(json.dumps(manifest,ensure_ascii=False,indent=2),encoding='utf-8');chosen.append(mf)
dest=ROOT/'Act2_F01_F02_delivery.zip'
with zipfile.ZipFile(dest,'w',zipfile.ZIP_DEFLATED) as z:
    for p in chosen:z.write(p,p.relative_to(ROOT))
print(f'PACKAGED {len(chosen)} files, {dest.stat().st_size/1024/1024:.1f} MB: {dest}')
