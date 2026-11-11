from pathlib import Path
import shutil,json
root=Path(__file__).resolve().parents[1]
entry=root/'00_从这里预览_最新哑光碗'
entry.mkdir(exist_ok=True)
mapping={
 '01_满碗S0_最新哑光材质.blend':'blend/F01_State_S0.blend',
 '02_吃一口S1_最新哑光材质.blend':'blend/F01_State_S1.blend',
 '03_半碗S2_最新哑光材质.blend':'blend/F01_State_S2.blend',
 '04_残面S3_最新哑光材质.blend':'blend/F01_State_S3.blend',
 '05_挑面动画_最新哑光材质.blend':'blend/A_F02_Lift.blend',
 '06_单独黑碗_最新哑光材质.blend':'blend/B01_NoodleBowl.blend',
 '四态效果图.png':'preview/food_states_contact.png',
 '挑面动画预览.gif':'preview/A_F02_Lift_preview.gif',
}
for dest,src in mapping.items():shutil.copy2(root/src,entry/dest)
(entry/'先看这个.txt').write_text('最新哑光碗预览入口\n\n优先打开：01_满碗S0_最新哑光材质.blend\n01–04：带食物、灯光和相机的四种状态。\n05：挑面动画。06：单独黑碗。\n\nBlender 中按小键盘 0 看相机，按 Z 后选“渲染”查看材质；F12 输出灯光下的渲染效果。实体模式不显示真实材质。\n\n粗糙度 1.0，镜面强度 0.08，金属度 0，清漆层 0。\n这些是本轮交付的预览副本，源文件仍在 ../blend；以后重新构建后运行 scripts/organize_delivery.py 更新此入口。\n',encoding='utf-8-sig')
archive=root/'archive'/'整理归档_2026-11-11';archive.mkdir(parents=True,exist_ok=True)
moves=[]
def move(p,sub):
    p=p.resolve();target=(archive/sub/p.name).resolve()
    assert p.is_relative_to(root.resolve()) and target.is_relative_to(root.resolve())
    target.parent.mkdir(parents=True,exist_ok=True)
    if target.exists():return
    shutil.move(str(p),str(target));moves.append({'from':str(p.relative_to(root)),'to':str(target.relative_to(root))})
for p in (root/'blend').glob('*.blend1'):move(p,'Blender自动备份')
for name in ['Act2_T01_S02_v2_delivery.zip','REVIEW-v1.md','_test_preview.png']:
    p=root/name
    if p.exists():move(p,'旧版文件')
for name in ['Act2_FurnitureReview_v002.blend','Act2_SampleReview_v001.blend','F02_LiftedNoodles_Static.blend']:
    p=root/'blend'/name
    if p.exists():move(p,'旧版预览')
packages=root/'01_交付压缩包';packages.mkdir(exist_ok=True)
for name in ['Act2_F01_F02_delivery.zip','Act2_T01_S02_v3_delivery.zip']:
    p=root/name
    if p.exists():
        dest=packages/name
        shutil.move(str(p),str(dest));moves.append({'from':name,'to':str(dest.relative_to(root))})
(archive/'移动记录.json').write_text(json.dumps(moves,ensure_ascii=False,indent=2),encoding='utf-8')
(root/'00_目录导航.md').write_text('''# 从这里开始

**查看最新哑光碗：打开 `00_从这里预览_最新哑光碗/01_满碗S0_最新哑光材质.blend`。**

| 目录 | 用途 |
|---|---|
| 00_从这里预览_最新哑光碗 | 中文文件名的完整四态、动画、单独碗和效果图；优先看这里 |
| 01_交付压缩包 | 最新食物交付包与家具 v3 交付包 |
| blend | 原始 Blender 文件；包含分组件文件，通常无需逐个打开 |
| preview | 渲染图片、接触表和动画预览 |
| glb / obj | 接入、采样用的模型文件 |
| scripts / spec.json | 可复现生成脚本及参数 |
| report | 检查报告与日志 |
| samples | 点云采样产物 |
| archive | 旧版、自动备份及本次整理的移动记录 |

`DELIVERY_food.md` 是食物接入说明，`DELIVERY_v2.md` 是家具说明。预览入口是本次最新源文件的副本；重新构建后运行 `python scripts/organize_delivery.py` 刷新。
''',encoding='utf-8')
print('Preview copies:',len(mapping),'Archived/moved:',len(moves))
