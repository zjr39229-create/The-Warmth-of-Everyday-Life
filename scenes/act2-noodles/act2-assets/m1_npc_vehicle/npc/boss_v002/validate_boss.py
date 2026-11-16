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

propns=None
if (OUT/'prop_ladle.glb').exists():
 savedargs=sys.argv[:];sys.argv=[sys.argv[0],str(OUT/'prop_ladle.glb')]
 propns={};prefix=Path(__file__).read_text(encoding='utf-8-sig').split('def png(')[0];exec(prefix,propns);sys.argv=savedargs
def render_scene(v,name,time):
 global faces,colors
 if propns is None:return render(v)
 propns['anim']=next(a for a in propns['doc']['animations'] if a['name']==name);p=propns['state'](time)
 original_faces,original_colors=faces,colors
 faces=np.concatenate([faces,propns['faces']+len(v)]);colors=np.concatenate([colors,propns['colors']])
 try:return render(np.concatenate([v,p]))
 finally:faces,colors=original_faces,original_colors
expected=json.loads((OUT/'bones.json').read_text())['bones'];lookup={n['name']:i for i,n in enumerate(nodes)}
rest=state(); luminance=colors@np.array([.2126,.7152,.0722]); report={}
checks={'attributes':{'POSITION','NORMAL','JOINTS_0','WEIGHTS_0','COLOR_0'}.issubset(attrs),'joint_count_20':len(joints)==20,'bone_names':{nodes[j]['name'] for j in joints}=={b['name'] for b in expected},'parents':all(b['parent'] is None or nodes[parents[lookup[b['name']]]]['name']==b['parent'] for b in expected),'budget':len(faces)<=15000,'height':abs(np.ptp(rest[:,1])-1.7)<1e-5,'ground':abs(rest[:,1].min())<1e-5,'weights':bool(np.max(abs(weights.sum(axis=1)-1))<1e-5 and np.all(weights.sum(axis=1)>.99) and weights.shape[1]<=4),'Col_mean':.45<=luminance.mean()<=.55,'clips':{a['name'] for a in doc['animations']}=={'idle','cook','look_up'},'no_textures':not doc.get('textures')}
positions={};clipreports={}
for a in doc['animations']:
 anim=a;name=a['name'];duration=1.5 if name=='look_up' else 3
 durations=[float(acc(s['input'])[-1,0]) for s in a['samplers']]
 first=state(0);last=state(duration);err=float(np.max(abs(first-last)));move=float(np.max(np.linalg.norm(state(duration/2)-first,axis=1)))
 checks[name+'_duration']=all(abs(t-duration)<1e-6 for t in durations)
 if name!='look_up':checks[name+'_loop']=err<1e-6
 clipreports[name]={'duration_seconds':max(durations),'endpoint_vertex_error_m':err,'max_vertex_motion_midpoint_m':move,'loop':name!='look_up'}
 frames=[36] if name=='look_up' else [0,36,71]
 ims=[]
 for i,f in enumerate(frames):
  v=state(f/24);im=render_scene(v,name,f/24);ims.append(im)
  png(OUT/('preview_lookup.png' if name=='look_up' else 'preview_%s_%d.png'%(name,i)),im)
 if len(ims)>1:png(OUT/('preview_%s_contact.png'%name),np.concatenate(ims,axis=1))
 positions[name]=[state(f/24).tolist() for f in (0,36,71) if f<=duration*24]
# Area-weighted value is also reported so dense garment rings cannot hide darkness.
area=np.linalg.norm(np.cross(rest[faces[:,1]]-rest[faces[:,0]],rest[faces[:,2]]-rest[faces[:,0]]),axis=1)/2
report={'pass':all(checks.values()),'checks':{k:bool(v) for k,v in checks.items()},'triangles':len(faces),'vertices':len(verts),'Col_mean':float(luminance.mean()),'Col_area_weighted_mean':float(np.sum(area*luminance[faces].mean(axis=1))/area.sum()),'Col_max':float(luminance.max()),'clips':clipreports,'rest_bbox_y_up':{'min':rest.min(axis=0).tolist(),'max':rest.max(axis=0).tolist()},'scope':'Asset-only GLB contract check; no point-cloud or runtime pipeline rerun.'}
(OUT/'asset_check.json').write_text(json.dumps(report,indent=2),encoding='utf-8');print(json.dumps(report,indent=2));assert report['pass']
png(OUT/'preview_rest.png',render(rest))
stressfile=OUT.parent/'stress_data.json'
if stressfile.exists():
 stress=json.loads(stressfile.read_text());r=np.array(stress['rest']);p=np.array(stress['deformed']);mapping=[]
 for start in range(0,len(rest),256):mapping.extend(np.argmin(np.sum((rest[start:start+256,None,:]-r[None,:,:])**2,axis=2),axis=1))
 mapping=np.array(mapping);assert np.max(np.linalg.norm(rest-r[mapping],axis=1))<1e-5
 png(OUT/'preview_stress.png',np.concatenate([render(p[mapping]),render(p[mapping],True)],axis=1))
