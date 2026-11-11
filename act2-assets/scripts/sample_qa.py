"""Blender -b --factory-startup -P sample_qa.py. Local-space samples, not scene-baked BIN."""
import bpy, numpy as np, json
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
spec=json.loads((ROOT/'spec.json').read_text(encoding='utf-8'))
(ROOT/'samples').mkdir(exist_ok=True)
summary=[]
for key in ['S01','T01','B01']:
    s=spec[key];name=s['name'];bpy.ops.wm.open_mainfile(filepath=str(ROOT/'blend'/f'{name}.blend'))
    ob=bpy.context.scene.objects[name];me=ob.data
    v=np.array([list(v.co) for v in me.vertices]);idx=np.array([list(p.vertices) for p in me.polygons]);tri=v[idx]
    cross=np.cross(tri[:,1]-tri[:,0],tri[:,2]-tri[:,0]);area=np.linalg.norm(cross,axis=1)*.5
    spacing=spec['sampling'][{'B01':'bowl_spacing','T01':'hero_table_spacing','S01':'near_stool_spacing'}[key]]
    rng=np.random.default_rng(spec['sampling']['seed']);count=int(np.ceil(area.sum()/spacing**2))
    pick=rng.choice(len(tri),count,p=area/area.sum());r=np.sqrt(rng.random(count));q=rng.random(count)
    weights=np.stack([1-r,r*(1-q),r*q],axis=1);pos=(tri[pick]*weights[:,:,None]).sum(axis=1)
    normals=cross[pick]/np.linalg.norm(cross[pick],axis=1)[:,None]
    colours=np.array([list(me.materials[p.material_index]['base_color_srgb']) for p in me.polygons])[pick]
    data=np.concatenate([pos,normals,np.round(colours*255)],axis=1)
    header='ply\nformat ascii 1.0\ncomment local Z-up; sRGB albedo; NOT scene-baked\nelement vertex '+str(count)+'\n'+''.join('property float '+s+'\n' for s in ['x','y','z','nx','ny','nz'])+''.join('property uchar '+s+'\n' for s in ['red','green','blue'])+'end_header\n'
    with (ROOT/'samples'/f'{name}.ply').open('w',encoding='ascii') as f:
        f.write(header);np.savetxt(f,data,fmt='%.7f %.7f %.7f %.7f %.7f %.7f %d %d %d')
    summary.append({'asset':name,'spacing_m':spacing,'density_per_m2':1/spacing**2,'surface_area_m2':float(area.sum()),'points':count,'seed':spec['sampling']['seed'],'note':'Area-weighted random samples: spacing is nominal density, not guaranteed Poisson-disc distance.'})
(ROOT/'report'/'sampling.json').write_text(json.dumps(summary,indent=2),encoding='utf-8')
