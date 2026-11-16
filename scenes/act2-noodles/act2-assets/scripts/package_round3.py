from pathlib import Path
from PIL import Image,ImageDraw,ImageFont
import json,shutil,zipfile
R=Path(__file__).resolve().parents[1];P=R/'preview'
audit=json.loads((R/'report/round3_export_audit.json').read_text());assert audit['PASS']
entry=R/'00_第三轮预览';entry.mkdir(exist_ok=True)
font=ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',20)
sheet=Image.new('RGB',(1600,405),'#182126');draw=ImageDraw.Draw(sheet)
states=json.loads((R/'states.json').read_text())['states']
for i,s in enumerate(states):
    im=Image.open(P/f'F01_State_S{i}_pov.png').convert('RGB').crop((300,120,660,440)).resize((400,355));sheet.paste(im,(400*i,50))
    draw.text((400*i+10,10),f"S{i} | {s['strands']} 根 | 汤覆盖 {s['coverage']:.1f}%",font=font,fill='white')
sheet.save(P/'food_states_contact.png');sheet.save(entry/'01_四态汤面变化.png')
for i in range(4):shutil.copy2(R/'blend'/f'F01_State_S{i}.blend',entry/f'0{i+2}_S{i}_12段面条与新汤面.blend')
for src,dst in [('A_F02_Lift','06_挑面动画_12段截面'),('T01_FoldingTable','07_桌角颜色修正'),('P03_WaterBottle','08_水瓶高对比标签')]:shutil.copy2(R/'blend'/f'{src}.blend',entry/f'{dst}.blend')
times=[0,.4,.65,.9,1.1,1.35,1.6,1.9,2.2,2.9,3.6]
sheet=Image.new('RGB',(1440,1208),'#182126');draw=ImageDraw.Draw(sheet)
for i,t in enumerate(times):
    im=Image.open(P/f'A_F02_Lift_{round(t*100):03}.png').convert('RGB').resize((480,270));x=i%3*480;y=i//3*302
    sheet.paste(im,(x,y+32));draw.text((x+12,y+4),f'{t:.2f} s',font=font,fill='white')
sheet.save(P/'lift_contact.png');sheet.save(entry/'09_挑面关键帧.png')
frames=[Image.open(P/f'A_F02_Lift_{round(t*100):03}.png').convert('RGB').resize((640,360)) for t in times[:-1]]
frames[0].save(P/'A_F02_Lift_preview.gif',save_all=True,append_images=frames[1:],duration=[round((b-a)*1000) for a,b in zip(times,times[1:])],loop=0)
shutil.copy2(P/'P03_WaterBottle_detail.png',entry/'10_水瓶标签预览.png')
(entry/'先看这个.txt').write_text('本目录是第三轮最新预览。四态汤面已更新；面条是12段截面，半径与路径不变。\nOBJ 在 ../obj，GLB 在 ../glb，数据在 ../states.json。\n动画保持3.6秒；GIF为稀疏关键帧示意，完整连续播放请用 BLEND/GLB。\n接入细节见 ../DELIVERY_round3.md。\n',encoding='utf-8-sig')
# Refresh existing convenient entry copies; these are previews, not independent sources.
old=R/'00_从这里预览_最新哑光碗'
if old.exists():
    for i in range(4):
        for dest in old.glob(f'0{i+1}_*.blend'):shutil.copy2(R/'blend'/f'F01_State_S{i}.blend',dest)
    for dest in old.glob('05_*.blend'):shutil.copy2(R/'blend/A_F02_Lift.blend',dest)
    shutil.copy2(P/'food_states_contact.png',old/'四态效果图.png');shutil.copy2(P/'A_F02_Lift_preview.gif',old/'挑面动画预览.gif')
    with (old/'先看这个.txt').open('a',encoding='utf-8') as out:out.write('\n已同步第三轮汤面与12段面条。GIF是关键帧示意；最新总入口为 ../00_第三轮预览。\n')
old=R/'00_新增预览_水瓶与脏污桌面'
if old.exists():
    for dest in old.glob('01_*.blend'):shutil.copy2(R/'blend/P03_WaterBottle.blend',dest)
    for dest in old.glob('02_*.blend'):shutil.copy2(R/'blend/T01_FoldingTable.blend',dest)
    shutil.copy2(P/'P03_WaterBottle_detail.png',old/'水瓶预览.png')
files=[R/'spec.json',R/'states.json',R/'DELIVERY_round3.md']+list(entry.iterdir())
for folder in ['blend','obj','glb']:
    files.extend(p for p in (R/folder).iterdir() if p.suffix in ['.blend','.obj','.mtl','.glb'] and p.name.startswith(('F01_','F02_LiftedNoodles.','A_F02_','B01_NoodleBowl.','P03_WaterBottle.','T01_FoldingTable.')))
files.extend(R/'scripts'/n for n in ['build_round3.py','build_food.py','common.py','audit_round3.py','package_round3.py'])
files.extend([R/'check_asset.py',R/'report/round3.json',R/'report/round3_export_audit.json'])
dest=R/'01_交付压缩包'/'Act2_Round3_delivery.zip'
with zipfile.ZipFile(dest,'w',zipfile.ZIP_DEFLATED) as z:
    for p in files:z.write(p,p.relative_to(R))
print('PACKAGED',len(files),dest)
