"""Requested modelling revision only; acceptance is owned by the user."""
import bpy,sys,json,shutil
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
import build_food as f
R=f.ROOT
DROP=[0,.003,.006,.002]
entry=R/'00_最新预览_食物随汤面下降';entry.mkdir(exist_ok=True)
def shift(o,d):
    # Store applied offset so rerunning this revision cannot accumulate sinking.
    previous=o.get('food_lowering_m',0.0)
    for v in o.data.vertices:v.co.z-=d-previous
    o['food_lowering_m']=d;o.data.update()
def save(name,alias):
    path=R/'blend'/f'{alias}.blend'
    bpy.ops.wm.save_as_mainfile(filepath=str(path))
    shutil.copy2(path,R/'blend'/f'{name}.blend')
    return path
for si in range(4):
    name=f'F01_State_S{si}';bpy.ops.wm.open_mainfile(filepath=str(R/'blend'/f'{name}.blend'));sc=bpy.context.scene
    for o in list(sc.objects):
        if o.type=='MESH' and o.name.startswith((f'F01_Noodles_S{si}',f'F01_Garnish_S{si}')):
            shift(o,DROP[si]);f.export_static(o,o.name.split('.')[0])
    assets=[o for o in sc.objects if o.type=='MESH' and o.name.startswith(('B01_','F01_'))]
    f.select(assets);bpy.ops.export_scene.gltf(filepath=str(R/'glb'/f'{name}.glb'),use_selection=True,use_active_scene=True,export_yup=False,export_animations=False)
    path=save(name,f'FoodLowering_S{si}');shutil.copy2(path,entry/f'0{si+1}_S{si}_食物下沉.blend')
    # Render only a review image for the user; no automatic acceptance or inspection.
    sc.render.filepath=str(entry/f'S{si}_供你验收.png');bpy.ops.render.render(write_still=True)

spec=json.loads((R/'spec.json').read_text(encoding='utf-8'))
def fade(t):return max(0,min(1,(1.6-t)/.5))
for name in spec['A_F02_Lift']['variants']:
    si=1 if '_S1' in name else 2 if '_S2' in name else 0
    if si==0:continue
    bpy.ops.wm.open_mainfile(filepath=str(R/'blend'/f'{name}.blend'));sc=bpy.context.scene
    for o in list(sc.objects):
        if o.type!='MESH':continue
        if o.name.startswith(('F01_Noodles_','F01_Garnish_')):
            shift(o,DROP[si])
            if '_Lifting' in o.name:f.export_static(o,f'F01_Noodles_S{si}_Lifting')
        elif o.name.startswith('F02_LiftedNoodles'):
            diff=DROP[si]-o.get('food_lowering_m',0)
            for key in o.data.shape_keys.key_blocks:
                t=float(key.name[5:-1]) if key.name.startswith('Pose_') else 0
                for v in key.data:v.co.z-=diff*fade(t)
            o['food_lowering_m']=DROP[si]
        elif o.name.startswith('F02_Chopstick'):
            diff=DROP[si]-o.get('food_lowering_m',0)
            a=o.animation_data.action
            for layer in a.layers:
                for strip in layer.strips:
                    for bag in strip.channelbags:
                        for curve in bag.fcurves:
                            if curve.data_path=='location' and curve.array_index==2:
                                for k in curve.keyframe_points:
                                    delta=diff*fade(k.co.x/24);k.co.y-=delta;k.handle_left.y-=delta;k.handle_right.y-=delta
            o['food_lowering_m']=DROP[si]
    sc.frame_set(0)
    moving=[o for o in sc.objects if o.type=='MESH' and o.name.startswith('F02_')]
    f.select(moving);bpy.ops.export_scene.gltf(filepath=str(R/'glb'/f'{name}.glb'),use_selection=True,use_active_scene=True,export_yup=False,export_animations=True,export_force_sampling=False,export_frame_range=False,export_animation_mode='ACTIVE_ACTIONS',export_nla_strips_merged_animation_name=name,export_morph=True)
    sc.frame_set(26,subframe=.4);path=save(name,'FoodLowering_'+name)
    shutil.copy2(path,entry/f'{name}_起始位置已同步.blend')
spec['F01']['food_lowering_m']=DROP
spec['F01']['food_lowering_note']='User requested noodles and toppings to sink slightly with soup. Offsets relative to round 3, S0 unchanged. User owns acceptance.'
(R/'spec.json').write_text(json.dumps(spec,ensure_ascii=False,indent=2),encoding='utf-8')
states=json.loads((R/'states.json').read_text())
for i,s in enumerate(states['states']):s['foodLowering']=DROP[i]
(R/'states.json').write_text(json.dumps(states,ensure_ascii=False,indent=2),encoding='utf-8')
(entry/'先看这个.txt').write_text('本轮待你验收：面条与配菜随汤面轻微下降。\nS0 不动，S1 下移 3 mm，S2 下移 6 mm，S3 残面及葱花下移 2 mm。\n挑面动作的起始面束与筷子同步，1.6 秒以后沿用原动作。\n汤、碗、桌子、水瓶不变。OBJ 在 ../obj，GLB 在 ../glb。\n本次没有运行验收脚本，也没有作出验收通过的结论。旧 report 文件仅代表历史版本。\n',encoding='utf-8-sig')
print('FOOD_LOWERING_SAVED_FOR_USER_REVIEW',flush=True)
