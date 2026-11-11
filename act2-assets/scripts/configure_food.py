import json
from pathlib import Path
root=Path(__file__).resolve().parents[1]
p=root/'spec.json'
s=json.loads(p.read_text(encoding='utf-8'))
s['version']='2.4-matte-bowl'
s['F01']={
 'coordinate_contract':'B01 bowl-local coordinates, shared origin at bowl bottom; elevated components retain their Z offsets',
 'bowl_asset':'B01_NoodleBowl','seed':39229,'initial_broth_z':0.065,
 'gap_side':'-Y / camera-facing side','gap_threshold_y':[-0.075,-0.035,-0.008,0.012],
 'noodle_radius':0.00115,'radial_segments':6,'length_segments':48,
 'states':[
  {'name':'S0','noodle_count':30,'noodle_ids':list(range(30)),'broth_drop':0.0,'beef':7,'meatballs':3,'eggs':2,'leaves':3},
  {'name':'S1','noodle_count':22,'noodle_ids':list(range(8,30)),'broth_drop':0.004,'beef':5,'meatballs':2,'eggs':1,'leaves':2},
  {'name':'S2','noodle_count':14,'noodle_ids':list(range(16,30)),'broth_drop':0.012,'beef':2,'meatballs':1,'eggs':0,'leaves':1},
  {'name':'S3','noodle_count':5,'noodle_ids':list(range(25,30)),'broth_drop':0.030,'beef':0,'meatballs':0,'eggs':0,'leaves':0}],
 'noodles_colour':[0.83,0.67,0.39],'noodles_roughness':0.25,
 'broth_colour':[0.35,0.21,0.065],'broth_ior':1.333,'broth_roughness':0.15,
 'broth_transmission':[0.72,0.70,0.66,0.90],
 'state_method':'Delete strand IDs, redraw individual remaining paths, widen same-side gap, lower liquid and redistribute/remove garnish; no object scale changes',
 'submerged_target_fraction':0.30,
 'source_script':'../../noodle_build.py; procedural interwoven curves and garnish concept adapted to existing 200 mm B01 bowl'
}
s['F02']={'name':'F02_LiftedNoodles','strand_count':5,'source_ids':[0,1,2,3,4],
 'radius':0.00115,'length_segments':48,'lengths':[0.185,0.193,0.201,0.209,0.217],
 'chopsticks_length':0.235,'chopsticks_tip_radius':0.0014,'chopsticks_tail_radius':0.003,
 'note':'Chopsticks included only as the minimum action driver; no hand or arm model.'}
s['A_F02_Lift']={'duration_seconds':3.6,'fps':24,'frame_start':0,'exact_end_frame':86.4,
 'events':{'enter':0.4,'touch_broth':0.9,'pinch':1.1,'noodles_out_of_frame':2.2,'retreat_complete':2.9,'end':3.6},
 'key_times':[0,0.4,0.65,0.9,1.1,1.35,1.6,1.9,2.2,2.55,2.9,3.6],
 'export':'glTF 2.0 morph weights + object translation/quaternion; exact fractional keyframes; no Python handlers',
 'camera':{'position':[0,-0.42,0.59],'target':[0,0,0.065],'vertical_fov_degrees':35,'aspect':1.7777777778},
 'coordinate_note':'Add table-top Z=0.46 to the entire bowl-local group to obtain eye height 1.05 m.',
 'variants':['A_F02_Lift','A_F02_Lift_Left','A_F02_Lift_S1','A_F02_Lift_S1_Left','A_F02_Lift_S2','A_F02_Lift_S2_Left'],
 'lifting_remainders':{'S0':25,'S1':17,'S2':9},
 'lifting_source_ids':{'S0':[0,1,2,3,4],'S1':[8,9,10,11,12],'S2':[16,17,18,19,20]},
 'component_scale':[1,1,1],
 'state_transition':'Play once, clamp at 3.6 s. Swap S0->S1->S2->S3 after 2.9 s while lift mesh is outside frame. Never loop visibly. Each animation GLB contains only the five lifted strands and two sticks.'}
p.write_text(json.dumps(s,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
