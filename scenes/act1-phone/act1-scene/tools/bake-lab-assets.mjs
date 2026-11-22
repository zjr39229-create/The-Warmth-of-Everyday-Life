// 离线烘焙：lab 快照 → act1 内嵌数据（xbot 骨架/25k 点云/CMU walk clip 子集）
// 复现：
//   node scenes/act1-phone/act1-scene/tools/bake-lab-assets.mjs
// 输入（远程 lab 快照）：
//   <assets>/dist/characters/xbot.glb（67 骨 skin、armature 0.01）
//   <assets>/dist/points/xbot.bin + xbot.json（25k 点×40B，含 4 骨权重）
//   <assets>/dist2/clips-cmu/index.json + *.q.f32 + *.hips.f32（1.76MB）
// 输出：
//   src/actors/mocap/data/lab-xbot.js —— base64 字符串 + 元数据（运行时 decode，node 可只 import 元数据）
//
// 数据约定：
//   rig：joints=skin.joints 顺序（67），parent/order；restPos=模型空间（Y-up、米、绑定姿势）
//   clip：q=Int16(frames×67×4)，缩放 1/32767；hips=Int16(frames×3)，缩放 1/10000（米）
//   points：pos=Float32×3、bi=Uint8×4、bw=Uint8×4（权重 /255）
import fs from 'node:fs';
import path from 'node:path';

const HERE = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const ROOT = path.resolve(HERE, '..');
const ASSETS = process.env.LAB_ASSETS || 'E:\\Integration\\_work\\ref-lab-full\\zjr39229-create-The-Warmth-of-Everyday-Life-24ad16414a5f4336f0a99f53ac26079eb107356a';
const OUT = path.join(ROOT, 'src/actors/mocap/data/lab-xbot.js');
const Q_SCALE = 32767;
const H_SCALE = 10000;

function b64(buf) { return Buffer.from(buf).toString('base64'); }

// ---------------------------------------------------------------- GLB
function readGlb(file) {
  const buf = fs.readFileSync(file);
  if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error('not glb');
  let off = 12, json = null, bin = null;
  while (off < buf.length) {
    const len = buf.readUInt32LE(off), type = buf.readUInt32LE(off + 4);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 0x4e4f534a) json = JSON.parse(data.toString('utf8'));
    else if (type === 0x004e4942) bin = data;
    off += 8 + len;
  }
  return { json, bin };
}

const { json } = readGlb(path.join(ASSETS, 'assets/dist/characters/xbot.glb'));
const nodes = json.nodes;
const parentOfNode = new Int32Array(nodes.length).fill(-1);
nodes.forEach((n, i) => (n.children || []).forEach((c) => { parentOfNode[c] = i; }));
const skin = json.skins[0];
const joints = skin.joints.slice();                 // node indices
const nJoint = joints.length;
const nodeToJoint = new Map(joints.map((ni, i) => [ni, i]));

// 模型空间 rest 世界位置（armature 有 0.01 缩放；骨骼 rest rotation 全单位）
const restWorld = new Float32Array(nJoint * 3);
const parent = new Int16Array(nJoint).fill(-1);
const order = [];
{
  const seen = new Uint8Array(nJoint);
  const visit = (i) => {
    if (seen[i]) return;
    let p = parentOfNode[joints[i]];
    while (p >= 0 && !nodeToJoint.has(p)) p = parentOfNode[p];
    const pi = p >= 0 ? nodeToJoint.get(p) : -1;
    parent[i] = pi;
    if (pi >= 0) visit(pi);
    seen[i] = 1;
    order.push(i);
  };
  for (let i = 0; i < nJoint; i++) visit(i);
  // 世界位置 = 父世界 + T(父世界旋转=单位) 的 localT；rest rotation 都是单位
  for (const i of order) {
    const n = nodes[joints[i]];
    const t = n.translation || [0, 0, 0];
    const lx = t[0] * 0.01, ly = t[1] * 0.01, lz = t[2] * 0.01;
    const pi = parent[i];
    if (pi < 0) { restWorld[i * 3] = lx; restWorld[i * 3 + 1] = ly; restWorld[i * 3 + 2] = lz; }
    else {
      restWorld[i * 3] = restWorld[pi * 3] + lx;
      restWorld[i * 3 + 1] = restWorld[pi * 3 + 1] + ly;
      restWorld[i * 3 + 2] = restWorld[pi * 3 + 2] + lz;
    }
  }
}
const jointNames = joints.map((ni) => nodes[ni].name);

// ---------------------------------------------------------------- 点云
const pcJson = JSON.parse(fs.readFileSync(path.join(ASSETS, 'assets/dist/points/xbot.json'), 'utf8'));
const pcBuf = fs.readFileSync(path.join(ASSETS, 'assets/dist/points/xbot.bin'));
const count = pcJson.count, stride = pcJson.stride;
const dv = new DataView(pcBuf.buffer, pcBuf.byteOffset, pcBuf.byteLength);
const pos = new Float32Array(count * 3);
const nrm = new Float32Array(count * 3);
const bi = new Uint8Array(count * 4);
const bw = new Uint8Array(count * 4);
for (let i = 0; i < count; i++) {
  const o = i * stride;
  pos[i * 3] = dv.getFloat32(o, true);
  pos[i * 3 + 1] = dv.getFloat32(o + 4, true);
  pos[i * 3 + 2] = dv.getFloat32(o + 8, true);
  nrm[i * 3] = dv.getFloat32(o + 12, true);
  nrm[i * 3 + 1] = dv.getFloat32(o + 16, true);
  nrm[i * 3 + 2] = dv.getFloat32(o + 20, true);
  bi[i * 4] = dv.getUint8(o + 28); bi[i * 4 + 1] = dv.getUint8(o + 29);
  bi[i * 4 + 2] = dv.getUint8(o + 30); bi[i * 4 + 3] = dv.getUint8(o + 31);
  bw[i * 4] = dv.getUint8(o + 32); bw[i * 4 + 1] = dv.getUint8(o + 33);
  bw[i * 4 + 2] = dv.getUint8(o + 34); bw[i * 4 + 3] = dv.getUint8(o + 35);
}
// 骨骼顺序与点云 boneNames 一致？
const pcBones = pcJson.boneNames;
let boneMap = 0;
for (let i = 0; i < Math.min(nJoint, pcBones.length); i++) if (pcBones[i] === jointNames[i]) boneMap++;
if (boneMap !== nJoint) throw new Error(`bone order mismatch ${boneMap}/${nJoint}`);

// ---------------------------------------------------------------- clip 子集
const idxJson = JSON.parse(fs.readFileSync(path.join(ASSETS, 'assets/dist2/clips-cmu/index.json'), 'utf8'));
const boneNamesClip = idxJson.boneNames;
if (boneNamesClip.length !== nJoint) throw new Error('clip bone count mismatch');
let clipBoneMap = 0;
for (let i = 0; i < nJoint; i++) if (boneNamesClip[i] === jointNames[i]) clipBoneMap++;
if (clipBoneMap !== nJoint) throw new Error('clip bone order mismatch');
// 覆盖 NPC 速度（0.55–2.2）：选 walk/veer/slowwalk 的 loop clip，按速度均匀取 12 条
const candidates = idxJson.clips.filter((c) => c.loop && c.speed >= 0.7 && c.speed <= 2.15).sort((a, b) => a.speed - b.speed);
const pick = [];
const N = 12;
for (let k = 0; k < N; k++) {
  const t = N === 1 ? 0 : k / (N - 1);
  const idx = Math.round(t * (candidates.length - 1));
  const c = candidates[idx];
  if (!pick.some((x) => x.name === c.name)) pick.push(c);
}
if (pick.length < 8) throw new Error('too few walk clips: ' + pick.length);

const clips = [];
for (const meta of pick) {
  const qb = fs.readFileSync(path.join(ASSETS, 'assets/dist2/clips-cmu', meta.q));
  const hb = fs.readFileSync(path.join(ASSETS, 'assets/dist2/clips-cmu', meta.hips));
  const qf = new Float32Array(qb.buffer, qb.byteOffset, qb.length / 4);
  const hf = new Float32Array(hb.buffer, hb.byteOffset, hb.length / 4);
  const nF = meta.nFrames || Math.floor(hf.length / 3);
  if (qf.length < nF * nJoint * 4) throw new Error('q short ' + meta.name);
  const qi = new Int16Array(nF * nJoint * 4);
  for (let i = 0; i < qi.length; i++) qi[i] = Math.max(-32767, Math.min(32767, Math.round(qf[i] * Q_SCALE)));
  const hi = new Int16Array(nF * 3);
  for (let i = 0; i < hi.length; i++) hi[i] = Math.max(-32767, Math.min(32767, Math.round(hf[i] * H_SCALE)));
  clips.push({
    name: meta.name, speed: +meta.speed, frames: nF, loop: meta.loop !== false,
    duration: +((nF - 1) / 30).toFixed(4),
    q: b64(qi.buffer), hips: b64(hi.buffer),
  });
}

// ---------------------------------------------------------------- 输出
// 注意：LAB_RIG 等常量用 base64To*() 初始化，所以 helper 必须定义在这些常量之前
//（ESM 的 const 有 TDZ，之前放后面会在 import 时 ReferenceError）。
const HELPERS = `// ---------------- 轻量 base64 → typed array（模块加载只声明，不解码；decode 在浏览器/测试中显式调用）
const _B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const _LUT = new Int16Array(128).fill(-1);
for (let i = 0; i < 64; i++) _LUT[_B64.charCodeAt(i)] = i;
function b64bytes(s) {
  let len = s.length;
  while (len > 0 && s.charCodeAt(len - 1) === 61) len--;
  const out = new Uint8Array((len * 3) >> 2);
  let b = 0, acc = 0, bits = 0;
  for (let i = 0; i < len; i++) {
    const v = _LUT[s.charCodeAt(i)];
    if (v < 0) continue;
    acc = (acc << 6) | v; bits += 6;
    if (bits >= 8) { bits -= 8; out[b++] = (acc >> bits) & 0xff; }
  }
  return out.subarray(0, b);
}
export function base64ToInt16(s) { const b = b64bytes(s); return new Int16Array(b.buffer, b.byteOffset, b.length >> 1); }
export function base64ToUint8(s) { return b64bytes(s); }
export function base64ToFloat32(s) { const b = b64bytes(s); return new Float32Array(b.buffer, b.byteOffset, b.length >> 2); }
`;

const src = `// AUTO-GENERATED by tools/bake-lab-assets.mjs — 不要手改。
// 源：lab/motion-fusion 快照（xbot.glb 67 骨 + xbot.bin 25k 点 + clips-cmu walk 子集）
// 运行时用 decodeLabData() 解码；node 单测可只 import 元数据（不触发二进制解码）。

${HELPERS}
export const LAB_META = Object.freeze({
  format: 'walklab-act1/1',
  source: 'lab/motion-fusion snapshot (xbot + clips-cmu)',
  jointCount: ${nJoint},
  pointCount: ${count},
  clipCount: ${clips.length},
  height: 1.809,
});
export const LAB_RIG = Object.freeze({
  jointNames: ${JSON.stringify(jointNames)},
  parent: base64ToInt16('${b64(new Int16Array(parent).buffer)}'),
  order: base64ToUint8('${b64(new Uint8Array(order).buffer)}'),
  restPos: base64ToFloat32('${b64(restWorld.buffer)}'),
});
export const LAB_POINTS = Object.freeze({
  pos: '${b64(pos.buffer)}',      // Float32 25k×3
  nrm: '${b64(nrm.buffer)}',      // Float32 25k×3（法线；环境光照着色）
  bi: '${b64(bi.buffer)}',         // Uint8 25k×4
  bw: '${b64(bw.buffer)}',         // Uint8 25k×4
});
export const LAB_CLIPS = Object.freeze([
${clips.map((c) => `  Object.freeze({ name: ${JSON.stringify(c.name)}, speed: ${c.speed}, frames: ${c.frames}, duration: ${c.duration}, loop: ${c.loop}, q: '${c.q}', hips: '${c.hips}' })`).join(',\n')}
]);

export function decodeLabData() {
  const rig = {
    jointCount: LAB_RIG.jointNames.length,
    jointNames: LAB_RIG.jointNames,
    parent: LAB_RIG.parent,
    order: LAB_RIG.order,
    restPos: LAB_RIG.restPos,
  };
  const clips = LAB_CLIPS.map((c) => ({
    name: c.name, speed: c.speed, frames: c.frames, duration: c.duration, loop: c.loop,
    q: base64ToInt16(c.q), hips: base64ToInt16(c.hips),
  }));
  const points = { count: ${count}, pos: base64ToFloat32(LAB_POINTS.pos), nrm: base64ToFloat32(LAB_POINTS.nrm), bi: base64ToUint8(LAB_POINTS.bi), bw: base64ToUint8(LAB_POINTS.bw) };
  return { rig, clips, points, meta: LAB_META };
}
export const Q_SCALE = ${Q_SCALE};
export const H_SCALE = ${H_SCALE};
`;
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, src);
console.log(JSON.stringify({
  out: path.relative(ROOT, OUT),
  moduleBytes: fs.statSync(OUT).size,
  joints: nJoint,
  points: count,
  clips: clips.map((c) => `${c.name}@${c.speed}`),
  clipFrames: clips.reduce((a, c) => a + c.frames, 0),
}, null, 2));
