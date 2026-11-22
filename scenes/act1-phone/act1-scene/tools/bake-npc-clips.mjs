// 离线烘焙：xbot.glb + clips-cmu (67 骨局部四元数 + hips 根位置) → 第一幕鬼影 16 语义关节 body-local 序列
//
// 复现：
//   node scenes/act1-phone/act1-scene/tools/bake-npc-clips.mjs \
//     --assets E:\Integration\_work\ref-lab-full\zjr39229-... --out src\actors\mocap\npc-walk-clips.js
//
// 输入（远程 lab 快照）：
//   <assets>/dist/characters/xbot.glb                     glTF（Armature 0.01 缩放，骨骼局部平移为厘米）
//   <assets>/dist2/clips-cmu/index.json + *.q.f32 + *.hips.f32   （q: frames×bones×4 局部四元数；hips: frames×3 米）
// 输出：
//   src/actors/mocap/npc-walk-clips.js  —— walklab-npc/1，16 关节 × int16 量化 × base64（<150KB）
//
// 空间约定（与 pedestrians.js 的 body local 对齐）：
//   body local：X=前进方向、Y=身高归一化 0..1、Z=侧向（左为正，与当前 _computeJoints 的 HIP_L z=+ 一致）
//   xbot 前方 +Z、Y 上、armature 0.01；世界位置 = 关节累积（米）。
//   每一步都去根位移（hips 水平为 0）并扣 clip 的最低踝高 → 脚底≈0；除以 1.809 做身高归一化。
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const arg = (name, def = null) => {
  const i = args.indexOf('--' + name);
  return i >= 0 && args[i + 1] ? args[i + 1] : def;
};
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const ASSETS = arg('assets', 'E:\\Integration\\_work\\ref-lab-full\\zjr39229-create-The-Warmth-of-Everyday-Life-24ad16414a5f4336f0a99f53ac26079eb107356a');
const OUT = arg('out', path.join(ROOT, 'src/actors/mocap/npc-walk-clips.js'));
const HEIGHT = 1.809;                 // 身高归一化（任务约定）
const FPS = 30;
const QUANT = 10000;                  // int16 = round(v*10000) → 1e-4 精度
// 4–6 条 walk，覆盖 NPC speed 1.0–1.35（选 index 里 loop=true 的 walk 类）
const WANT = [
  'cmu_slowwalk_37_01', 'cmu_slowwalk_07_04', 'cmu_walk_05_01',
  'cmu_walk_07_03', 'cmu_walk_06_01', 'cmu_walk_02_01',
];
// 语义关节 → mixamorig 骨名（顺序必须与 pedestrians.js 的 J 常量一致）
const JOINT_BONES = [
  'Hips', 'Spine2', 'Neck', 'Head',
  'LeftUpLeg', 'LeftLeg', 'LeftFoot',
  'RightUpLeg', 'RightLeg', 'RightFoot',
  'LeftArm', 'LeftForeArm', 'LeftHand',
  'RightArm', 'RightForeArm', 'RightHand',
];

// ---------------------------------------------------------------- glTF/GLB 最小解析
function readGlb(file) {
  const buf = fs.readFileSync(file);
  if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error('not glb');
  let off = 12;
  let json = null;
  let bin = null;
  while (off < buf.length) {
    const len = buf.readUInt32LE(off);
    const type = buf.readUInt32LE(off + 4);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 0x4e4f534a) json = JSON.parse(data.toString('utf8'));
    else if (type === 0x004e4942) bin = data;
    off += 8 + len;
  }
  if (!json) throw new Error('no json chunk');
  return { json, bin: bin || Buffer.alloc(0) };
}

// ---------------------------------------------------------------- 数据
const idxJson = JSON.parse(fs.readFileSync(path.join(ASSETS, 'assets/dist2/clips-cmu/index.json'), 'utf8'));
const glb = readGlb(path.join(ASSETS, 'assets/dist/characters/xbot.glb'));
const nodes = glb.json.nodes;
const nodeByName = new Map();
nodes.forEach((n, i) => { if (n.name) nodeByName.set(n.name, i); });
const parentOf = new Int32Array(nodes.length).fill(-1);
nodes.forEach((n, i) => (n.children || []).forEach((c) => { parentOf[c] = i; }));

const boneNames = idxJson.boneNames;                       // 67 骨（顺序 = q 数据分组顺序）
const boneNode = boneNames.map((n) => {
  const i = nodeByName.get(n);
  if (i == null) throw new Error('bone not in glb: ' + n);
  return i;
});
const boneIndexInSet = new Map(boneNode.map((ni, i) => [ni, i]));
const semIndex = JOINT_BONES.map((n) => {
  const full = 'mixamorig:' + n;
  const i = boneNames.indexOf(full);
  if (i < 0) throw new Error('semantic bone missing in clips: ' + full);
  return i;
});
const HIPS_BONE = boneNames.indexOf('mixamorig:Hips');
// 骨局部平移（厘米 → 米）：只保留父链在骨架内的树；父不在骨集合时视为根（Hips→Armature）
const localT = boneNode.map((ni, i) => {
  const n = nodes[ni];
  const t = n.translation || [0, 0, 0];
  const parentNi = parentOf[ni];
  const parentInSet = parentNi >= 0 && boneIndexInSet.has(parentNi);
  // 只对"父在骨架内"的骨应用静态平移；根骨（Hips）的平移用 hips.f32 覆盖
  if (i === HIPS_BONE || !parentInSet) return [0, 0, 0];
  return [t[0] * 0.01, t[1] * 0.01, t[2] * 0.01];
});
const parentBone = boneNode.map((ni) => {
  let p = parentOf[ni];
  while (p >= 0 && !boneIndexInSet.has(p)) p = parentOf[p];
  return p >= 0 ? boneIndexInSet.get(p) : -1;
});
// 拓扑序（父先于子）
const order = [];
{
  const seen = new Uint8Array(boneNames.length);
  const visit = (i) => {
    if (seen[i]) return;
    const p = parentBone[i];
    if (p >= 0) visit(p);
    seen[i] = 1;
    order.push(i);
  };
  for (let i = 0; i < boneNames.length; i++) visit(i);
}

// 四元数乘法/旋转（qx,qy,qz,qw）
function qMul(a, b) {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}
function qRot(q, v) {
  const x = q[0], y = q[1], z = q[2], w = q[3];
  const vx = v[0], vy = v[1], vz = v[2];
  const tx = 2 * (y * vz - z * vy);
  const ty = 2 * (z * vx - x * vz);
  const tz = 2 * (x * vy - y * vx);
  return [
    vx + w * tx + (y * tz - z * ty),
    vy + w * ty + (z * tx - x * tz),
    vz + w * tz + (x * ty - y * tx),
  ];
}

const report = [];
const clips = [];
for (const name of WANT) {
  const meta = (idxJson.clips || []).find((c) => c.name === name);
  if (!meta) throw new Error('clip missing: ' + name);
  const qBuf = fs.readFileSync(path.join(ASSETS, 'assets/dist2/clips-cmu', meta.q));
  const hBuf = fs.readFileSync(path.join(ASSETS, 'assets/dist2/clips-cmu', meta.hips));
  const qData = new Float32Array(qBuf.buffer, qBuf.byteOffset, qBuf.length / 4);
  const hData = new Float32Array(hBuf.buffer, hBuf.byteOffset, hBuf.length / 4);
  const nB = boneNames.length;
  const nF = meta.nFrames || Math.floor(hData.length / 3);
  if (qData.length < nF * nB * 4) throw new Error(`q short: ${name}`);
  // 逐帧 FK（米）
  const frames = [];      // 每帧：16 关节 world [x,y,z]
  let hipsX = 0, hipsZ = 0;
  let driftX = 0, driftZ = 0;
  let firstHips = null, lastHips = null;
  for (let f = 0; f < nF; f++) {
    const qBase = f * nB * 4;
    const worldPos = new Float32Array(nB * 3);
    const worldQ = new Float32Array(nB * 4);
    for (const i of order) {
      const qi = boneIndexInSet.has(boneNode[i]) ? i : i; // boneNames 顺序下标 == FK 下标
      const o = qBase + i * 4;
      const lq = [qData[o], qData[o + 1], qData[o + 2], qData[o + 3]];
      const p = parentBone[i];
      let t;
      if (i === HIPS_BONE) {
        t = [hData[f * 3], hData[f * 3 + 1], hData[f * 3 + 2]];   // 米
      } else t = localT[i];
      if (p < 0) {
        worldPos[i * 3] = t[0]; worldPos[i * 3 + 1] = t[1]; worldPos[i * 3 + 2] = t[2];
        worldQ[i * 4] = lq[0]; worldQ[i * 4 + 1] = lq[1]; worldQ[i * 4 + 2] = lq[2]; worldQ[i * 4 + 3] = lq[3];
      } else {
        const r = qRot([worldQ[p * 4], worldQ[p * 4 + 1], worldQ[p * 4 + 2], worldQ[p * 4 + 3]], t);
        worldPos[i * 3] = worldPos[p * 3] + r[0];
        worldPos[i * 3 + 1] = worldPos[p * 3 + 1] + r[1];
        worldPos[i * 3 + 2] = worldPos[p * 3 + 2] + r[2];
        const wq = qMul([worldQ[p * 4], worldQ[p * 4 + 1], worldQ[p * 4 + 2], worldQ[p * 4 + 3]], lq);
        worldQ[i * 4] = wq[0]; worldQ[i * 4 + 1] = wq[1]; worldQ[i * 4 + 2] = wq[2]; worldQ[i * 4 + 3] = wq[3];
      }
    }
    const hips = [worldPos[HIPS_BONE * 3], worldPos[HIPS_BONE * 3 + 1], worldPos[HIPS_BONE * 3 + 2]];
    if (!firstHips) firstHips = hips.slice();
    lastHips = hips.slice();
    const joints = new Float32Array(16 * 3);
    for (let j = 0; j < 16; j++) {
      const b = semIndex[j];
      joints[j * 3] = worldPos[b * 3];
      joints[j * 3 + 1] = worldPos[b * 3 + 1];
      joints[j * 3 + 2] = worldPos[b * 3 + 2];
    }
    frames.push({ joints, hips });
    if (f === 0) { hipsX = hips[0]; hipsZ = hips[2]; }
    driftX = hips[0] - hipsX; driftZ = hips[2] - hipsZ;
  }
  // 前进轴/符号：用 hips 水平位移判断（数据若带根位移）；否则默认 +Z
  const useZ = Math.abs(driftZ) >= Math.abs(driftX);
  const fwdSign = useZ ? Math.sign(driftZ || 1) : Math.sign(driftX || 1);
  // 最低踝 → 脚底≈0
  let minAnkle = Infinity;
  for (const fr of frames) {
    minAnkle = Math.min(minAnkle, fr.joints[6 * 3 + 1], fr.joints[9 * 3 + 1]);
  }
  // body local 转换
  const quant = new Int16Array(nF * 16 * 3);
  let leftHipZ = 0, rightHipZ = 0, headY = 0, hipY = 0, minY = Infinity, maxY = -Infinity;
  for (let f = 0; f < nF; f++) {
    const { joints } = frames[f];
    const hx = frames[f].hips[0], hz = frames[f].hips[2];
    for (let j = 0; j < 16; j++) {
      const wx = joints[j * 3] - hx;
      const wy = joints[j * 3 + 1] - minAnkle;
      const wz = joints[j * 3 + 2] - hz;
      // body X = 前进方向（+Z 或 +X，按 fwdSign）；body Z = 左（up×forward；实测 +Z 前方时 LeftUpLeg 在 +X）
      const bx = useZ ? wz * fwdSign : wx * fwdSign;
      const by = wy / HEIGHT;
      const bz = useZ ? wx * fwdSign : -wz * fwdSign;
      const o = (f * 16 + j) * 3;
      quant[o] = Math.max(-32767, Math.min(32767, Math.round(bx * QUANT)));
      quant[o + 1] = Math.max(-32767, Math.min(32767, Math.round(by * QUANT)));
      quant[o + 2] = Math.max(-32767, Math.min(32767, Math.round(bz * QUANT)));
      if (f === 10) {
        if (j === 4) leftHipZ = bz;          // HIP_L
        if (j === 7) rightHipZ = bz;         // HIP_R
        if (j === 3) headY = by;             // HEAD
        if (j === 0) hipY = by;              // HIP_C
      }
      minY = Math.min(minY, by); maxY = Math.max(maxY, by);
    }
  }
  // 循环裁剪：首尾过近则丢掉尾帧（避免 loop 停顿）
  let usedF = nF;
  {
    const a = frames[0].joints, b = frames[nF - 1].joints;
    let d = 0;
    for (let k = 0; k < 48; k++) d = Math.max(d, Math.abs(a[k] - b[k]));
    if (d < 0.03) usedF = nF - 1;
  }
  const out = quant.slice(0, usedF * 16 * 3);
  const b64 = Buffer.from(out.buffer, out.byteOffset, out.byteLength).toString('base64');
  clips.push({
    name, speed: +meta.speed, frames: usedF, duration: +(usedF / FPS).toFixed(4),
    footYBase: +((minAnkle / HEIGHT)).toFixed(4), loop: meta.loop !== false,
    forwardAxis: useZ ? (fwdSign > 0 ? '+Z' : '-Z') : (fwdSign > 0 ? '+X' : '-X'),
    q: b64,
  });
  report.push({
    name, speed: meta.speed, nFrames: nF, usedF, forwardAxis: clips[clips.length - 1].forwardAxis,
    minAnkle: +minAnkle.toFixed(3), hipsY: +(frames[0].hips[1]).toFixed(3),
    headY: +headY.toFixed(3), hipYBody: +hipY.toFixed(3),
    leftHipZ: +leftHipZ.toFixed(3), rightHipZ: +rightHipZ.toFixed(3),
    yRange: [+minY.toFixed(3), +maxY.toFixed(3)], loopDelta: +(usedF < nF ? 0 : 1),
    bytes: out.byteLength,
  });
}

const moduleSrc = `// AUTO-GENERATED by tools/bake-npc-clips.mjs — 不要手改。
// 来源：远程 lab/motion-fusion 快照（xbot.glb 骨架 + CMU 重定向 clips-cmu）
// 空间：第一幕鬼影 body local（X=前进、Y=身高归一化 0..1、Z=侧向/左正），16 语义关节
// 量化：int16 = round(coord * ${QUANT})，base64(LE)
export const NPC_MOCAP = Object.freeze({
  format: 'walklab-npc/1',
  source: 'xbot.glb + clips-cmu (CMU retarget)',
  fps: ${FPS},
  heightNorm: ${HEIGHT},
  quant: ${QUANT},
  jointCount: 16,
  jointNames: ${JSON.stringify(JOINT_BONES)},
  clips: Object.freeze([
${clips.map((c) => `    Object.freeze({ name: ${JSON.stringify(c.name)}, speed: ${c.speed}, frames: ${c.frames}, duration: ${c.duration}, footYBase: ${c.footYBase}, loop: ${c.loop}, forwardAxis: ${JSON.stringify(c.forwardAxis)}, q: ${JSON.stringify(c.q)} })`).join(',\n')}
  ]),
});
`;
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, moduleSrc);
const size = fs.statSync(OUT).size;
report.push({ module: path.relative(ROOT, OUT), moduleBytes: size });
console.log(JSON.stringify(report, null, 2));
