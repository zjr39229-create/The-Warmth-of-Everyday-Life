// 角色装载 + 动作库采样 + 点云蒙皮渲染。
//
// 一条硬约束：lab 的所有候选必须吃同一份"动作库"（从 glTF 采样成 30 Hz 的 Pose 帧），
// 这样 B（状态机）和 C（Motion Matching）的差别只来自**运行时检索/混合策略**，
// 而不是数据来源不同。
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { buildRigInfo, Pose, fk } from './mathpose.js';

export const CLIP_FPS = 30;

/** 骨架节点上的统一缩放（Mixamo: 0.01），用来把骨长折成米。 */
export function detectSkeletonScale(skeleton) {
  const hips = skeleton.bones[0];
  if (!hips) return 1;
  const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  hips.matrixWorld.decompose(p, q, s);
  const sc = (s.x + s.y + s.z) / 3;
  if (!Number.isFinite(sc) || sc <= 0) return 1;
  // 一些导出是 100 或 1，只要"量级对"就取；>2 或 <0.2 时按最近的整十次幂归一
  return sc;
}

export async function loadManifest(base = '/assets/dist') {
  const r = await fetch(`${base}/MANIFEST.json`, { cache: 'no-store' });
  if (!r.ok) throw new Error(`MANIFEST.json ${r.status} — 先跑 tools/fetch_assets.mjs`);
  return r.json();
}

/** 读一个角色：gltf + rigInfo + 动作库（每 clip 采样成 Pose 帧）。 */
export async function loadCharacter(entry, base = '/assets/dist') {
  const loader = new GLTFLoader();
  const gltf = await loader.loadAsync(`${base}/${entry.glb}`);
  let skinned = null;
  gltf.scene.traverse((o) => { if (o.isSkinnedMesh && !skinned) skinned = o; });
  if (!skinned) throw new Error(`${entry.glb}: 没有 SkinnedMesh`);
  const skeleton = skinned.skeleton;
  // 关键：Mixamo 导出的 glTF 骨架局部平移是厘米（Hips 103.99），armature 节点上挂 0.01 缩放。
  // 我们的 FK 不经过节点缩放，所以要把骨长统一折成米，否则所有指标都会差 100 倍。
  gltf.scene.updateMatrixWorld(true);
  const scale = detectSkeletonScale(skeleton);
  const info = buildRigInfo(skeleton, scale);

  // 模型自带朝向（+Z / -Z）→ 模型空间里"前方"的 z 符号。
  // 所有**合成量**（IK 极向量、步幅前后、MM 的期望轨迹）都要乘它，
  // 否则会出现"人往前走、腿在倒蹬"的 moonwalk（2026-11-20 踩过）。
  info.fwdZ = String(entry.forward || '-Z').trim().toUpperCase().startsWith('+') ? 1 : -1;

  // 绑定姿势（rest = bind pose 的骨骼局部变换）
  const restPose = new Pose(info);
  for (let i = 0; i < info.n; i++) restPose.setQ(i, info.restQuat[i]);
  restPose.hipsPos.copy(info.restPos[info.sem.hips >= 0 ? info.sem.hips : 0]);

  const db = buildClipDB(gltf, info, restPose);
  return { entry, gltf, skinned, skeleton, info, restPose, db };
}

/** R12：GLB 内嵌贴图在 node/无 ImageBitmap 环境会失败，且 silhouette 只用几何+骨骼；
 *  这里在 parse 前剥掉 textures/images/samplers 与材质贴图引用（几何/骨骼/动画原样）。 */
export function stripGlbTextures(glbBuffer) {
  try {
    const dv = new DataView(glbBuffer);
    if (dv.getUint32(0, true) !== 0x46546C67) return glbBuffer;
    const total = dv.getUint32(8, true);
    let off = 12, json = null, bin = null;
    while (off < total) {
      const len = dv.getUint32(off, true), type = dv.getUint32(off + 4, true);
      const data = glbBuffer.slice(off + 8, off + 8 + len);
      if (type === 0x4E4F534A) json = JSON.parse(new TextDecoder().decode(data));
      else if (type === 0x004E4942) bin = data;
      off += 8 + len;
    }
    if (!json || (!json.textures && !json.images)) return glbBuffer;
    delete json.textures; delete json.images; delete json.samplers;
    const strip = (o) => {
      if (!o || typeof o !== 'object') return;
      for (const k of Object.keys(o)) {
        if (/Texture$/.test(k)) delete o[k];
        else strip(o[k]);
      }
    };
    for (const m of (json.materials || [])) strip(m);
    const enc = new TextEncoder();
    const jb = enc.encode(JSON.stringify(json));
    const pad = (n) => (4 - (n % 4)) % 4;
    const jlen = jb.length + pad(jb.length);
    const blen = bin ? bin.byteLength + pad(bin.byteLength) : 0;
    const out = new ArrayBuffer(12 + 8 + jlen + (bin ? 8 + blen : 0));
    const odv = new DataView(out);
    odv.setUint32(0, 0x46546C67, true); odv.setUint32(4, 2, true); odv.setUint32(8, out.byteLength, true);
    let o = 12;
    odv.setUint32(o, jlen, true); odv.setUint32(o + 4, 0x4E4F534A, true); o += 8;
    new Uint8Array(out, o, jb.length).set(jb);
    for (let i = 0; i < jlen - jb.length; i++) new Uint8Array(out, o + jb.length + i, 1)[0] = 0x20;
    o += jlen;
    if (bin) {
      odv.setUint32(o, blen, true); odv.setUint32(o + 4, 0x004E4942, true); o += 8;
      new Uint8Array(out, o, bin.byteLength).set(new Uint8Array(bin));
    }
    return out;
  } catch (e) { return glbBuffer; }
}

/** R9：从内嵌 GLB ArrayBuffer 构建角色（逻辑与 loadCharacter 相同，不 fetch）。 */
export async function loadCharacterEmbedded(glbBuffer, entry) {
  const loader = new GLTFLoader();
  const gltf = await new Promise((res, rej) => loader.parse(stripGlbTextures(glbBuffer), '', res, rej));
  let skinned = null;
  gltf.scene.traverse((o) => { if (o.isSkinnedMesh && !skinned) skinned = o; });
  if (!skinned) throw new Error((entry && entry.glb) + ': 没有 SkinnedMesh');
  const skeleton = skinned.skeleton;
  gltf.scene.updateMatrixWorld(true);
  const scale = detectSkeletonScale(skeleton);
  const info = buildRigInfo(skeleton, scale);
  info.fwdZ = String((entry && entry.forward) || '-Z').trim().toUpperCase().startsWith('+') ? 1 : -1;
  const restPose = new Pose(info);
  for (let i = 0; i < info.n; i++) restPose.setQ(i, info.restQuat[i]);
  restPose.hipsPos.copy(info.restPos[info.sem.hips >= 0 ? info.sem.hips : 0]);
  const db = buildClipDB(gltf, info, restPose);
  return { entry, gltf, skinned, skeleton, info, restPose, db };
}

/** R9：从内嵌点云 buffer 构建（逻辑与 loadPointCloud 相同，不 fetch）。 */
export function loadPointCloudEmbedded(meta, buf) {
  const stride = meta.stride;
  const count = meta.count;
  const dv = new DataView(buf);
  const pos = new Float32Array(count * 3);
  const nrm = new Float32Array(count * 3);
  const col = new Uint8Array(count * 3);
  const bi = new Uint8Array(count * 4);
  const bw = new Uint8Array(count * 4);
  for (let i = 0; i < count; i++) {
    const o = i * stride;
    pos[i * 3] = dv.getFloat32(o, true); pos[i * 3 + 1] = dv.getFloat32(o + 4, true); pos[i * 3 + 2] = dv.getFloat32(o + 8, true);
    nrm[i * 3] = dv.getFloat32(o + 12, true); nrm[i * 3 + 1] = dv.getFloat32(o + 16, true); nrm[i * 3 + 2] = dv.getFloat32(o + 20, true);
    col[i * 3] = dv.getUint8(o + 24); col[i * 3 + 1] = dv.getUint8(o + 25); col[i * 3 + 2] = dv.getUint8(o + 26);
    bi[i * 4] = dv.getUint8(o + 28); bi[i * 4 + 1] = dv.getUint8(o + 29); bi[i * 4 + 2] = dv.getUint8(o + 30); bi[i * 4 + 3] = dv.getUint8(o + 31);
    bw[i * 4] = dv.getUint8(o + 32); bw[i * 4 + 1] = dv.getUint8(o + 33); bw[i * 4 + 2] = dv.getUint8(o + 34); bw[i * 4 + 3] = dv.getUint8(o + 35);
  }
  return { pos, nrm, col, bi, bw, count, meta };
}

/** 把 glTF 的 AnimationClip 采样成 Pose 帧 + 每帧 FK（供特征/接触/测量用）。 */
export function buildClipDB(gltf, info, restPose) {
  const mixer = new THREE.AnimationMixer(gltf.scene);
  const clips = {};
  const order = [];
  const hipsIdx = restPose.hipsIndex;

  for (const clip of gltf.animations) {
    const nFrames = Math.max(2, Math.round(clip.duration * CLIP_FPS) + 1);
    const action = mixer.clipAction(clip);
    action.reset().play();
    const frames = [];
    const world = { pos: null, quat: null, mat: null };
    let prevHips = null;
    const travels = [];
    for (let f = 0; f < nFrames; f++) {
      const t = Math.min(clip.duration, f / CLIP_FPS);
      mixer.setTime(t);
      gltf.scene.updateMatrixWorld(true);
      const pose = new Pose(info);
      for (let i = 0; i < info.n; i++) {
        pose.setQ(i, info.bones[i].quaternion);
      }
      pose.hipsPos.copy(info.bones[hipsIdx].position).multiplyScalar(info.scale || 1);
      // 去掉根节点在 clip 里的水平位移（Mixamo 多为原地），单独记成 rootDelta
      const hipsW = new THREE.Vector3().copy(pose.hipsPos);
      if (prevHips) travels.push(Math.hypot(hipsW.x - prevHips.x, hipsW.z - prevHips.z));
      prevHips = hipsW;
      frames.push(pose);
      // 预计算 FK（特征、脚接触、指标都要）
      fk(info, pose, world);
      pose.worldPos = world.pos.map((v) => v.clone());
      pose.worldQuat = world.quat.map((q) => q.clone());
    }
    action.stop();
    const totalTravel = travels.reduce((a, b) => a + b, 0);
    const duration = Math.max(1e-3, clip.duration);
    const speed = totalTravel / duration;
    clips[clip.name] = {
      name: clip.name, fps: CLIP_FPS, duration, frames,
      hasRootMotion: speed > 0.08,
      rootSpeed: speed,               // m/s（原地 clip ≈ 0）
      speed: speed,
    };
    order.push(clip.name);
  }
  mixer.stopAllAction();
  return { clips, order };
}

/** 复制一份可独立摆姿势的角色（SkeletonUtils.clone 的等价物）。
 *  注意：一个 glTF 里可能有多个 SkinnedMesh 共用一套 skin（Xbot 就有 Beta_Joints +
 *  Beta_Surface），**每一个都必须重绑**，否则没重绑的那个会停在绑定姿势。 */
export function cloneCharacter(char) {
  const scene = char.gltf.scene.clone(true);
  const boneMap = new Map();
  scene.traverse((o) => { if (o.isBone) boneMap.set(o.name, o); });
  const srcBones = char.skeleton.bones;
  const mapped = srcBones.map((b) => {
    const nb = boneMap.get(b.name);
    if (!nb) console.warn('缺骨', b.name);
    return nb || b;
  });
  const newSkeleton = new THREE.Skeleton(mapped, char.skeleton.boneInverses.map((m) => m.clone()));
  const skinnedList = [];
  scene.traverse((o) => {
    if (o.isSkinnedMesh) {
      const bm = o.bindMatrix ? o.bindMatrix.clone() : new THREE.Matrix4();
      o.bind(newSkeleton, bm);
      skinnedList.push(o);
    }
  });
  return { scene, skinned: skinnedList[0] || null, skinnedList, skeleton: newSkeleton };
}

/** 点云（带骨权重）→ three Points，GPU 蒙皮（数据纹理 4×N）。 */
export async function loadPointCloud(entry, base = '/assets/dist') {
  const meta = await (await fetch(`${base}/${entry.pointMeta}`, { cache: 'no-store' })).json();
  const buf = await (await fetch(`${base}/${entry.points}`, { cache: 'no-store' })).arrayBuffer();
  const stride = meta.stride;
  const count = meta.count;
  const dv = new DataView(buf);
  const pos = new Float32Array(count * 3);
  const nrm = new Float32Array(count * 3);
  const col = new Uint8Array(count * 3);
  const bi = new Uint8Array(count * 4);
  const bw = new Uint8Array(count * 4);
  for (let i = 0; i < count; i++) {
    const o = i * stride;
    pos[i * 3] = dv.getFloat32(o, true); pos[i * 3 + 1] = dv.getFloat32(o + 4, true); pos[i * 3 + 2] = dv.getFloat32(o + 8, true);
    nrm[i * 3] = dv.getFloat32(o + 12, true); nrm[i * 3 + 1] = dv.getFloat32(o + 16, true); nrm[i * 3 + 2] = dv.getFloat32(o + 20, true);
    col[i * 3] = dv.getUint8(o + 24); col[i * 3 + 1] = dv.getUint8(o + 25); col[i * 3 + 2] = dv.getUint8(o + 26);
    bi[i * 4] = dv.getUint8(o + 28); bi[i * 4 + 1] = dv.getUint8(o + 29); bi[i * 4 + 2] = dv.getUint8(o + 30); bi[i * 4 + 3] = dv.getUint8(o + 31);
    bw[i * 4] = dv.getUint8(o + 32); bw[i * 4 + 1] = dv.getUint8(o + 33); bw[i * 4 + 2] = dv.getUint8(o + 34); bw[i * 4 + 3] = dv.getUint8(o + 35);
  }
  return { pos, nrm, col, bi, bw, count, meta };
}

const POINTS_VS = `precision highp float;
precision highp int;
// RawShaderMaterial：内置 uniform / attribute 都要自己声明（ShaderMaterial 会自动注入，重复声明会编译失败）
uniform mat4 modelViewMatrix;
uniform mat4 projectionMatrix;
attribute vec3 position;
attribute vec3 normal;
attribute vec3 color;
attribute vec4 skinIndex;
attribute vec4 skinWeight;
uniform sampler2D uBoneTex;
uniform int uBoneCount;
uniform float uSize;
uniform float uMaxPx;
uniform vec3 uTint;
uniform bool uUseNormalShade;
varying vec3 vColor;
varying vec3 vNormal;
mat4 boneMat(int i) {
  int col = 0;
  float fi = float(i);
  vec4 a = texture2D(uBoneTex, vec2((0.0 + 0.5) / 4.0, (fi + 0.5) / float(uBoneCount)));
  vec4 b = texture2D(uBoneTex, vec2((1.0 + 0.5) / 4.0, (fi + 0.5) / float(uBoneCount)));
  vec4 c = texture2D(uBoneTex, vec2((2.0 + 0.5) / 4.0, (fi + 0.5) / float(uBoneCount)));
  vec4 d = texture2D(uBoneTex, vec2((3.0 + 0.5) / 4.0, (fi + 0.5) / float(uBoneCount)));
  return mat4(a, b, c, d);
}
void main() {
  mat4 m0 = boneMat(int(skinIndex.x));
  mat4 m1 = boneMat(int(skinIndex.y));
  mat4 m2 = boneMat(int(skinIndex.z));
  mat4 m3 = boneMat(int(skinIndex.w));
  mat4 sk = m0 * skinWeight.x + m1 * skinWeight.y + m2 * skinWeight.z + m3 * skinWeight.w;
  vec4 p = sk * vec4(position, 1.0);
  vec3 n = normalize((sk * vec4(normal, 0.0)).xyz);
  vec4 mv = modelViewMatrix * vec4(p.xyz, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(uSize / max(0.05, -mv.z), 1.0, uMaxPx);
  float lam = uUseNormalShade ? (0.45 + 0.55 * max(0.0, dot(n, normalize(vec3(0.4, 0.8, 0.45))))) : 1.0;
  vColor = color * uTint * lam;
  vNormal = n;
}`;

const POINTS_FS = `
precision highp float;
varying vec3 vColor;
void main() {
  vec2 d = gl_PointCoord - vec2(0.5);
  if (dot(d, d) > 0.25) discard;
  gl_FragColor = vec4(vColor, 1.0);
}`;

export function makePointCloudMaterial(boneCount, size = 0.02, maxPx = 9) {
  const tex = new THREE.DataTexture(new Float32Array(4 * Math.max(1, boneCount) * 4), 4, Math.max(1, boneCount), THREE.RGBAFormat, THREE.FloatType);
  tex.minFilter = THREE.NearestFilter; tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false; tex.needsUpdate = true;
  const mat = new THREE.RawShaderMaterial({
    uniforms: {
      uBoneTex: { value: tex }, uBoneCount: { value: boneCount },
      uSize: { value: size }, uMaxPx: { value: maxPx },
      uTint: { value: new THREE.Vector3(1, 1, 1) }, uUseNormalShade: { value: true },
    },
    vertexShader: POINTS_VS, fragmentShader: POINTS_FS, depthWrite: true,
  });
  mat.userData.boneTex = tex;
  return mat;
}

export function makePointsGeometry(pc) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pc.pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(pc.nrm, 3));
  g.setAttribute('color', new THREE.BufferAttribute(pc.col, 3, true));
  g.setAttribute('skinIndex', new THREE.BufferAttribute(pc.bi, 4, false));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(pc.bw, 4, true));
  return g;
}

/** 把 skeleton 的骨矩阵写进 4×N 数据纹理（与 act2 同一手法）。 */
export function uploadBoneMatrices(skeleton, mat, boneCount) {
  const arr = mat.userData.boneTex.image.data;
  const src = skeleton.boneMatrices;
  const n = Math.min(boneCount, skeleton.bones.length);
  for (let i = 0; i < n; i++) {
    const o = i * 16;
    // 列主序 → 4 个 vec4 列；纹理行 = 骨
    const t = i * 16;
    arr[t + 0] = src[o + 0]; arr[t + 1] = src[o + 1]; arr[t + 2] = src[o + 2]; arr[t + 3] = src[o + 3];
    arr[t + 4] = src[o + 4]; arr[t + 5] = src[o + 5]; arr[t + 6] = src[o + 6]; arr[t + 7] = src[o + 7];
    arr[t + 8] = src[o + 8]; arr[t + 9] = src[o + 9]; arr[t + 10] = src[o + 10]; arr[t + 11] = src[o + 11];
    arr[t + 12] = src[o + 12]; arr[t + 13] = src[o + 13]; arr[t + 14] = src[o + 14]; arr[t + 15] = src[o + 15];
  }
  mat.userData.boneTex.needsUpdate = true;
}



