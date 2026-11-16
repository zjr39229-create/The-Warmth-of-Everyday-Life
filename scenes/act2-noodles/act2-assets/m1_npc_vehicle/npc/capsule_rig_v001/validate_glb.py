"""Standalone GLB JSON/accessor/skin/animation checks and preview images.
Requires numpy (bundled with Blender Python); no bpy, renderer, network or textures.
Run: blender-python validate_glb.py path/to/capsule_rig_v001.glb
"""
import json, struct, sys, zlib, math
from pathlib import Path
import numpy as np
path=Path(sys.argv[1]); OUT=path.parent; raw=path.read_bytes()
assert raw[:4]==b'glTF' and struct.unpack_from('<I',raw,4)[0]==2
pos=12; doc=None; data=None
while pos<len(raw):
 length,kind=struct.unpack_from('<II',raw,pos); chunk=raw[pos+8:pos+8+length]; pos+=8+length
 if kind==0x4e4f534a:doc=json.loads(chunk)
 if kind==0x004e4942:data=chunk
def acc(i):
 a=doc['accessors'][i]; bv=doc['bufferViews'][a['bufferView']]
 dt={5120:'i1',5121:'u1',5122:'<i2',5123:'<u2',5125:'<u4',5126:'<f4'}[a['componentType']]
 n={'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4,'MAT4':16}[a['type']]; item=np.dtype(dt).itemsize
 arr=np.ndarray((a['count'],n),dtype=dt,buffer=data,offset=bv.get('byteOffset',0)+a.get('byteOffset',0),strides=(bv.get('byteStride',n*item),item)).copy()
 if a.get('normalized'):
  arr=arr.astype(float)/(255 if a['componentType']==5121 else 65535)
 return arr
def quat(q):
 x,y,z,w=q/np.linalg.norm(q)
 return np.array([[1-2*y*y-2*z*z,2*x*y-2*z*w,2*x*z+2*y*w],[2*x*y+2*z*w,1-2*x*x-2*z*z,2*y*z-2*x*w],[2*x*z-2*y*w,2*y*z+2*x*w,1-2*x*x-2*y*y]])
def trs(t,q,s):
 m=np.eye(4);m[:3,:3]=quat(np.array(q))*np.array(s)[None,:];m[:3,3]=t;return m
anim=doc['animations'][0]; nodes=doc['nodes']; parents={c:i for i,n in enumerate(nodes) for c in n.get('children',[])}
skin=doc['skins'][0]; joints=skin['joints']; inv=acc(skin['inverseBindMatrices']).reshape(-1,4,4).transpose(0,2,1)
prim=doc['meshes'][0]['primitives'][0]; attrs=prim['attributes']
verts=acc(attrs['POSITION']); colors=acc(attrs['COLOR_0'])[:,:3]; ji=acc(attrs['JOINTS_0']).astype(int); weights=acc(attrs['WEIGHTS_0'])
faces=acc(prim['indices']).ravel().reshape(-1,3)
def state(time=None):
 values=[{'translation':n.get('translation',[0,0,0]),'rotation':n.get('rotation',[0,0,0,1]),'scale':n.get('scale',[1,1,1])} for n in nodes]
 if time is not None:
  for c in anim['channels']:
   sam=anim['samplers'][c['sampler']]; ts=acc(sam['input']).ravel(); vs=acc(sam['output']); k=int(np.searchsorted(ts,time,side='right')-1); k=max(0,min(k,len(ts)-1)); j=min(k+1,len(ts)-1)
   f=0 if ts[j]==ts[k] else (time-ts[k])/(ts[j]-ts[k]); a,b=vs[k],vs[j]
   if c['target']['path']=='rotation' and np.dot(a,b)<0:b=-b
   values[c['target']['node']][c['target']['path']]=(1-f)*a+f*b
 local=[np.array(n['matrix']).reshape(4,4).T if 'matrix'in n else trs(v['translation'],v['rotation'],v['scale']) for n,v in zip(nodes,values)]
 world={}
 def get(i):
  if i not in world:world[i]=(get(parents[i]) if i in parents else np.eye(4))@local[i]
  return world[i]
 mats=np.array([get(j) for j in joints])@inv
 v4=np.column_stack([verts,np.ones(len(verts))]); result=np.zeros_like(v4)
 for c in range(4):result+=np.einsum('nij,nj->ni',mats[ji[:,c]],v4)*weights[:,c,None]
 return result[:,:3]

expected=json.loads((OUT/'bones.json').read_text())['bones']; lookup={n['name']:i for i,n in enumerate(nodes)}
rest=state(); start=state(0); end=state(3); touched={nodes[c['target']['node']]['name'] for c in anim['channels']}
loop_tracks=[]; moving=set()
for c in anim['channels']:
 s=anim['samplers'][c['sampler']]; vs=acc(s['output']); err=np.max(np.abs(vs[0]-vs[-1]));loop_tracks.append(float(err))
 if np.max(np.abs(vs-vs[0]))>1e-7:moving.add(nodes[c['target']['node']]['name'])
checks={
 'attributes':set(['POSITION','JOINTS_0','WEIGHTS_0','COLOR_0']).issubset(attrs),
 'one_mesh_one_material':len(doc['meshes'])==1 and len(doc['meshes'][0]['primitives'])==1 and len(doc.get('materials',[]))==1,
 'exact_20_joints':len(joints)==20,
 'exact_joint_names':{nodes[j]['name'] for j in joints}=={b['name'] for b in expected},
 'parent_hierarchy':all(b['parent'] is None or nodes[parents[lookup[b['name']]]]['name']==b['parent'] for b in expected),
 'one_idle_clip':len(doc['animations'])==1 and anim['name']=='idle',
 'at_least_5_animated_bones':len(moving & {b['name'] for b in expected})>=5,
 'duration_3_seconds':all(abs(float(acc(s['input'])[-1,0])-3)<1e-6 and abs(float(acc(s['input'])[0,0]))<1e-6 for s in anim['samplers']),
 'loop_track_endpoints':max(loop_tracks)<1e-6,
 'loop_deformed_mesh':float(np.max(np.abs(start-end)))<1e-6,
 'triangles_at_most_6000':len(faces)<=6000,
 'max_4_influences':weights.shape[1]==4 and 'JOINTS_1' not in attrs,
 'no_zero_weights':bool(np.all(weights.sum(axis=1)>.999)),
 'normalized_weights':float(np.max(np.abs(weights.sum(axis=1)-1)))<1e-5,
 'valid_joints':bool(ji.min()>=0 and ji.max()<20),
 'rest_height_1_70':abs(float(np.ptp(rest[:,1]))-1.7)<1e-5,
 'rest_feet_ground':abs(float(rest[:,1].min()))<1e-5,
 'color_finite':bool(np.isfinite(colors).all() and colors.min()>=0 and colors.max()<=1),
 'no_textures_cameras_lights':not doc.get('textures') and not doc.get('cameras') and 'KHR_lights_punctual' not in doc.get('extensions',{})
}
report={'checks':checks,'pass':all(checks.values()),'triangles':len(faces),'glb_vertices':len(verts),'joint_count':len(joints),'animated_bones':sorted(touched),
 'actually_moving_bones':sorted(moving),'loop_max_track_error':max(loop_tracks),'loop_max_vertex_error_m':float(np.max(np.abs(start-end))),
 'rest_bbox_gltf_y_up':{'min':rest.min(axis=0).tolist(),'max':rest.max(axis=0).tolist()},
 'sample_motion_m':float(np.max(np.linalg.norm(state(1.5)-start,axis=1))),
 'feet_min_y_m':{str(f):float(state(f/24)[:,1].min()) for f in (0,18,36,54,71,72)},
 'preview_source':'Independently decoded GLB linear-blend skinning, no bpy dependency; fixed view and scale.'}
(OUT/'glb_check.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
print(json.dumps(report,indent=2))
assert all(checks.values()),'GLB validation failed'

def png(file,img):
 img=np.asarray(np.clip(img,0,1)*255,dtype=np.uint8);h,w=img.shape[:2]
 def chunk(tag,b):return struct.pack('>I',len(b))+tag+b+struct.pack('>I',zlib.crc32(tag+b)&0xffffffff)
 raw=b''.join(b'\0'+img[y].tobytes() for y in range(h))
 Path(file).write_bytes(b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',w,h,8,2,0,0,0))+chunk(b'IDAT',zlib.compress(raw))+chunk(b'IEND',b''))
def render(vertices,side=False):
 # Convert glTF +Y-up back to Blender Z-up for a stable front three-quarter view.
 vs=vertices[:,[0,2,1]].copy();vs[:,1]*=-1
 eye=np.array([3,-6,1.6] if not side else [1,-.35,.15]);eye/=np.linalg.norm(eye)
 right=np.cross([0,0,1],eye);right/=np.linalg.norm(right);up=np.cross(eye,right)
 W,H=720,760; xy=vs@np.array([right,up]).T; xy=(xy-np.array([0,.83])@np.array([[1,0],[0,1]]))*365
 # Center against fixed world target, not the moving mesh bounds.
 target=np.array([0,0,.85]); xy=(vs-target)@np.array([right,up]).T*365;xy[:,0]+=W/2;xy[:,1]+=H/2
 dep=vs@eye; img=np.empty((H,W,3),float);img[:]=[.105,.125,.155];zb=np.full((H,W),-np.inf)
 # Simple viewport-like lighting, not baked into exported colors.
 n=np.cross(vs[faces[:,1]]-vs[faces[:,0]],vs[faces[:,2]]-vs[faces[:,0]]);n/=np.maximum(np.linalg.norm(n,axis=1)[:,None],1e-12)
 light=np.array([-.4,-.6,.85]);light/=np.linalg.norm(light);lum=.68+.32*np.maximum(0,n@light)
 srgb=np.where(colors<=.0031308,colors*12.92,1.055*np.maximum(colors,0)**(1/2.4)-.055)
 for i,ids in enumerate(faces):
  p=xy[ids]; a,b,c=p; den=(b[1]-c[1])*(a[0]-c[0])+(c[0]-b[0])*(a[1]-c[1])
  if abs(den)<1e-8:continue
  x0=max(0,int(p[:,0].min()));x1=min(W-1,int(np.ceil(p[:,0].max())));y0=max(0,int(p[:,1].min()));y1=min(H-1,int(np.ceil(p[:,1].max())))
  if x1<x0 or y1<y0:continue
  xx,yy=np.meshgrid(np.arange(x0,x1+1)+.5,np.arange(y0,y1+1)+.5)
  u=((b[1]-c[1])*(xx-c[0])+(c[0]-b[0])*(yy-c[1]))/den;v=((c[1]-a[1])*(xx-c[0])+(a[0]-c[0])*(yy-c[1]))/den;w=1-u-v
  zz=u*dep[ids[0]]+v*dep[ids[1]]+w*dep[ids[2]];dst=zb[y0:y1+1,x0:x1+1];mask=(u>=0)&(v>=0)&(w>=0)&(zz>dst)
  color=(u[:,:,None]*srgb[ids[0]]+v[:,:,None]*srgb[ids[1]]+w[:,:,None]*srgb[ids[2]])*lum[i]
  dst[mask]=zz[mask];img[y0:y1+1,x0:x1+1][mask]=color[mask]
 return img[::-1]
png(OUT/'preview_rest.png',render(rest))
images=[]
for i,f in enumerate((0,36,71)):
 im=render(state(f/24));png(OUT/('preview_idle_%d.png'%i),im);images.append(im)
png(OUT/'preview_idle_contact.png',np.concatenate(images,axis=1))
print('Required previews rendered from exported GLB.')
