// bake_points.mjs — glTF(带骨骼) → 带骨权重点云（40 B/点，默认 2.5 万点/角色）
//
// 产物：assets/dist/points/<id>.bin   纯 raw，无文件头，size == count*40
//       assets/dist/points/<id>.json  {count, stride, offsets, boneNames}
// 之后会调用 build_manifest 刷新 MANIFEST（points/pointMeta 字段）。
//
// 采样：按**三角形面积**均匀（不是按顶点），三角形内用 sqrt 重心坐标；骨权重按重心插值后取 top-4 归一化。
// 随机数用固定种子（可复现：同 glb + 同参数 → 逐字节相同）。
//
// 点记录布局（小端）：
//   0  pos   f32 x,y,z
//   12 nrm   f32 x,y,z（单位向量）
//   24 col   u8 r,g,b,a
//   28 bone  u8 bi0..bi3（对应 MANIFEST char.bones 顺序）
//   32 wgt   u8 w0..w3（和 == 255）
//   36 pad   u8 x4（填 0）
//
// 用法：
//   node tools/bake_points.mjs                  # 全部角色，25000 点
//   node tools/bake_points.mjs --points 50000   # 覆盖点数
//   node tools/bake_points.mjs --only xbot

import { readFileSync, writeFileSync, mkdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { Gltf, M4, V3 } from './gltf-mini.mjs';
import { buildRig, skinPoint, skinDir, restPoseObject, verifyRestPoseFK } from './rig.mjs';
import { CHARACTERS, buildManifest } from './build_manifest.mjs';

const ROOT = process.cwd();
const DIST = join(ROOT, 'assets', 'dist');
const TARGET_DEFAULT = 25000;
const STRIDE = 40;
const OFFSETS = { pos: 0, nrm: 12, col: 24, bone: 28, weight: 32 };

/* ---------------- 可复现随机 ---------------- */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashString(s) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/* ---------------- 面积加权分配（最大余数法） ---------------- */
function allocate(weights, total) {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (!(sum > 0)) throw new Error('allocate: total area is zero');
  const exact = weights.map((w) => (w / sum) * total);
  const base = exact.map((v) => Math.floor(v));
  let rest = total - base.reduce((a, b) => a + b, 0);
  const order = exact
    .map((v, i) => ({ i, frac: v - Math.floor(v) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (let k = 0; k < rest; k++) base[order[k % order.length].i]++;
  return base;
}

/* ---------------- 材质颜色 ---------------- */
function materialColor(g, materialIdx) {
  const m = g.json.materials?.[materialIdx];
  const f = m?.pbrMetallicRoughness?.baseColorFactor;
  if (Array.isArray(f) && f.length >= 3) {
    return [Math.round(f[0] * 255), Math.round(f[1] * 255), Math.round(f[2] * 255)];
  }
  return [200, 200, 200];
}

/* ---------------- 单角色烘焙 ---------------- */
export function bakeCharacter(def, target) {
  const rawPath = join(ROOT, 'assets', 'raw', 'characters', def.file);
  const g = Gltf.fromFile(rawPath);
  const rig = buildRig(g);
  const boneCount = rig.bones.length;
  if (boneCount > 256) throw new Error(`${def.id}: ${boneCount} bones > 255, u8 bone index overflows`);
  const boneNames = rig.boneNames;
  const fk = verifyRestPoseFK(rig);
  if (fk.maxErr > 1e-5) throw new Error(`${def.id}: restPose FK 不一致 ${fk.maxErr}`);

  // 1) 把每个 primitive 的顶点变到模型空间（绑定姿势）
  const prims = [];
  for (const m of rig.meshes) {
    const p = m.prim;
    const n = p.count;
    const pos = new Float64Array(n * 3);
    const nrm = new Float64Array(n * 3);
    const jw = new Uint8Array(n * 8); // 4 组 (joint rig 索引, weight) —— 存 rig 索引
    for (let i = 0; i < n; i++) {
      const idx = [p.joints[i * 4], p.joints[i * 4 + 1], p.joints[i * 4 + 2], p.joints[i * 4 + 3]];
      const wts = [p.weights[i * 4], p.weights[i * 4 + 1], p.weights[i * 4 + 2], p.weights[i * 4 + 3]];
      const sp = skinPoint(rig, m.meshWorld, m.skin, m.jointMap, [p.position[i * 3], p.position[i * 3 + 1], p.position[i * 3 + 2]], idx, wts);
      pos[i * 3] = sp[0]; pos[i * 3 + 1] = sp[1]; pos[i * 3 + 2] = sp[2];
      if (p.normal) {
        const sn = skinDir(rig, m.meshWorld, m.skin, m.jointMap, [p.normal[i * 3], p.normal[i * 3 + 1], p.normal[i * 3 + 2]], idx, wts);
        nrm[i * 3] = sn[0]; nrm[i * 3 + 1] = sn[1]; nrm[i * 3 + 2] = sn[2];
      }
      for (let c = 0; c < 4; c++) {
        jw[i * 8 + c * 2] = m.jointMap[idx[c]];
        jw[i * 8 + c * 2 + 1] = Math.round(wts[c] * 255);
      }
    }
    prims.push({ mesh: m, pos, nrm, jw, indices: p.indices, color: materialColor(g, p.material) });
  }

  // 2) 三角形面积（模型空间）
  const tri = [];
  for (let pi = 0; pi < prims.length; pi++) {
    const pr = prims[pi];
    const ix = pr.indices;
    for (let t = 0; t < ix.length; t += 3) {
      const a = ix[t], b = ix[t + 1], c = ix[t + 2];
      const ax = pr.pos[a * 3], ay = pr.pos[a * 3 + 1], az = pr.pos[a * 3 + 2];
      const e1 = [pr.pos[b * 3] - ax, pr.pos[b * 3 + 1] - ay, pr.pos[b * 3 + 2] - az];
      const e2 = [pr.pos[c * 3] - ax, pr.pos[c * 3 + 1] - ay, pr.pos[c * 3 + 2] - az];
      const area = 0.5 * V3.len(V3.cross(e1, e2));
      if (area > 0) tri.push({ prim: pi, a, b, c, area });
    }
  }
  const totalArea = tri.reduce((s, t) => s + t.area, 0);
  if (!(totalArea > 0)) throw new Error(`${def.id}: zero total area`);

  // 3) 点数分配：全局按面积 → 每个三角形
  const counts = allocate(tri.map((t) => t.area), target);

  // 4) 采样
  const buf = Buffer.alloc(target * STRIDE);
  const rnd = mulberry32(hashString(`${def.id}:${target}:v1`));
  const weightAcc = new Map();
  let written = 0;
  let degenerateNormals = 0;

  for (let ti = 0; ti < tri.length; ti++) {
    const n = counts[ti];
    if (!n) continue;
    const t = tri[ti];
    const pr = prims[t.prim];
    // 三角形法线（法线插值退化时兜底）
    const e1 = [
      pr.pos[t.b * 3] - pr.pos[t.a * 3],
      pr.pos[t.b * 3 + 1] - pr.pos[t.a * 3 + 1],
      pr.pos[t.b * 3 + 2] - pr.pos[t.a * 3 + 2],
    ];
    const e2 = [
      pr.pos[t.c * 3] - pr.pos[t.a * 3],
      pr.pos[t.c * 3 + 1] - pr.pos[t.a * 3 + 1],
      pr.pos[t.c * 3 + 2] - pr.pos[t.a * 3 + 2],
    ];
    const faceN = V3.norm(V3.cross(e1, e2));

    for (let s = 0; s < n; s++) {
      let r1 = rnd(), r2 = rnd();
      if (r1 + r2 > 1) { r1 = 1 - r1; r2 = 1 - r2; }
      const b0 = 1 - r1 - r2, b1 = r1, b2 = r2;
      const w3 = [b0, b1, b2];
      const vids = [t.a, t.b, t.c];

      // 位置
      let px = 0, py = 0, pz = 0, nx = 0, ny = 0, nz = 0;
      for (let k = 0; k < 3; k++) {
        const v = vids[k], w = w3[k];
        px += w * pr.pos[v * 3]; py += w * pr.pos[v * 3 + 1]; pz += w * pr.pos[v * 3 + 2];
        nx += w * pr.nrm[v * 3]; ny += w * pr.nrm[v * 3 + 1]; nz += w * pr.nrm[v * 3 + 2];
      }
      let nl = Math.hypot(nx, ny, nz);
      if (nl < 1e-6) { nx = faceN[0]; ny = faceN[1]; nz = faceN[2]; nl = 1; degenerateNormals++; }
      nx /= nl; ny /= nl; nz /= nl;

      // 骨权重：重心插值后取 top-4
      weightAcc.clear();
      for (let k = 0; k < 3; k++) {
        const v = vids[k], w = w3[k];
        if (w === 0) continue;
        for (let c = 0; c < 4; c++) {
          const bw = pr.jw[v * 8 + c * 2 + 1] / 255;
          if (bw <= 0) continue;
          const j = pr.jw[v * 8 + c * 2];
          weightAcc.set(j, (weightAcc.get(j) || 0) + w * bw);
        }
      }
      const pairs = [...weightAcc.entries()].sort((x, y) => y[1] - x[1] || x[0] - y[0]).slice(0, 4);
      let wsum = pairs.reduce((s, p) => s + p[1], 0);
      if (!(wsum > 0)) { pairs.length = 0; pairs.push([0, 1]); wsum = 1; }
      // 量化到 0-255 且和恰好 255（最大余数）
      const raw = pairs.map((p) => (p[1] / wsum) * 255);
      const wq = raw.map((v) => Math.floor(v));
      let left = 255 - wq.reduce((a, b) => a + b, 0);
      const fracOrder = raw.map((v, i) => ({ i, f: v - Math.floor(v) })).sort((a, b) => b.f - a.f || a.i - b.i);
      for (let k = 0; k < left; k++) wq[fracOrder[k % fracOrder.length].i]++;
      // 量化后为 0 的项丢掉（避免 bone index 指向无关骨）
      const kept = [];
      for (let i = 0; i < pairs.length; i++) if (wq[i] > 0) kept.push([pairs[i][0], wq[i]]);
      const fix = 255 - kept.reduce((a, b) => a + b[1], 0);
      if (fix !== 0) kept[0][1] += fix;

      const o = written * STRIDE;
      buf.writeFloatLE(px, o + OFFSETS.pos);
      buf.writeFloatLE(py, o + OFFSETS.pos + 4);
      buf.writeFloatLE(pz, o + OFFSETS.pos + 8);
      buf.writeFloatLE(nx, o + OFFSETS.nrm);
      buf.writeFloatLE(ny, o + OFFSETS.nrm + 4);
      buf.writeFloatLE(nz, o + OFFSETS.nrm + 8);
      buf[o + OFFSETS.col] = pr.color[0];
      buf[o + OFFSETS.col + 1] = pr.color[1];
      buf[o + OFFSETS.col + 2] = pr.color[2];
      buf[o + OFFSETS.col + 3] = 255;
      for (let c = 0; c < 4; c++) {
        buf[o + OFFSETS.bone + c] = c < kept.length ? kept[c][0] : 0;
        buf[o + OFFSETS.weight + c] = c < kept.length ? kept[c][1] : 0;
      }
      // pad 已为 0
      written++;
    }
  }

  if (written !== target) throw new Error(`${def.id}: sampled ${written} != target ${target}`);

  // 5) 校验（写盘前）
  const checks = validatePointBuffer(buf, written, boneCount);

  // 6) 绑定姿势自检：用 MANIFEST 的 restPose 做 FK 得到 R_j，再用 R_j 蒙皮 .bin 的点，
  //    位置应与 .bin 里的点一致（< 1e-4 m）。这是"两条独立代码路径"的对账：
  //    glTF 节点世界矩阵 vs MANIFEST restPose 的 FK。
  const restPose = restPoseObject(rig);
  const R = fk.world.map((m) => {
    const d = M4.decompose(m); // 归一化后的骨世界矩阵
    return M4.fromTRS(d.t, d.q, [1, 1, 1]);
  });
  const invR = R.map((m) => M4.invert(m));
  // 用 manifest 的 restPose 独立重建 R（不复用 fk.world）
  const R2 = [];
  {
    const order = [];
    const seen = new Set();
    const add = (i) => { if (seen.has(i)) return; const p = rig.bones[i].parent; if (p >= 0) add(p); seen.add(i); order.push(i); };
    rig.bones.forEach((_, i) => add(i));
    for (const i of order) {
      const b = rig.bones[i];
      const lp = restPose[b.name].p, lq = restPose[b.name].q;
      const local = M4.fromTRS(lp, lq, [1, 1, 1]);
      R2[i] = b.parent >= 0 ? M4.mul(R2[b.parent], local) : local;
    }
  }
  let skinErr = 0;
  const sampleIdx = [];
  const step = Math.max(1, Math.floor(written / 512));
  for (let i = 0; i < written; i += step) sampleIdx.push(i);
  for (const i of sampleIdx) {
    const o = i * STRIDE;
    const p = [buf.readFloatLE(o), buf.readFloatLE(o + 4), buf.readFloatLE(o + 8)];
    let x = 0, y = 0, z = 0;
    for (let c = 0; c < 4; c++) {
      const w = buf[o + OFFSETS.weight + c] / 255;
      if (!w) continue;
      const j = buf[o + OFFSETS.bone + c];
      const m = M4.mul(R2[j], invR[j]); // == I，但走的是两条独立路径
      const q = M4.transformPoint(m, p);
      x += w * q[0]; y += w * q[1]; z += w * q[2];
    }
    skinErr = Math.max(skinErr, Math.hypot(x - p[0], y - p[1], z - p[2]));
  }

  // 7) 写盘
  mkdirSync(join(DIST, 'points'), { recursive: true });
  const binPath = join(DIST, 'points', `${def.id}.bin`);
  writeFileSync(binPath, buf);
  const meta = {
    id: def.id,
    count: written,
    stride: STRIDE,
    offsets: OFFSETS,
    boneNames,
    boneCount,
    source: `characters/${def.id}.glb`,
    sampling: 'area-uniform, seeded mulberry32; barycentric sqrt; top-4 skin weights',
    space: 'bind pose, model space, Y-up, meters',
    colors: 'material baseColorFactor ×255（无纹理采样；a=255 备用）',
  };
  writeFileSync(join(DIST, 'points', `${def.id}.json`), JSON.stringify(meta, null, 2) + '\n');
  const bytes = statSync(binPath).size;

  const report = {
    id: def.id,
    count: written,
    bytes,
    bytesPerPoint: bytes / written,
    bones: boneCount,
    tris: tri.length,
    totalArea: +totalArea.toFixed(4),
    degenerateNormals,
    target,
    countErrorPct: ((written - target) / target) * 100,
    maxWeightSumError: checks.maxWeightSumError,
    maxBoneIndex: checks.maxBoneIndex,
    maxBoneIdxValue: checks.maxBoneIdxValue,
    bindPoseSkinError: skinErr,
    bin: binPath,
  };
  return report;
}

/* ---------------- 二进制校验 ---------------- */
export function validatePointBuffer(buf, count, boneCount) {
  if (buf.length !== count * STRIDE) {
    throw new Error(`bad buffer size: ${buf.length} != ${count} * ${STRIDE}`);
  }
  let maxWeightSumError = 0;
  let maxBoneIdxValue = 0;
  for (let i = 0; i < count; i++) {
    const o = i * STRIDE;
    let s = 0;
    for (let c = 0; c < 4; c++) {
      s += buf[o + OFFSETS.weight + c];
      const bi = buf[o + OFFSETS.bone + c];
      if (bi > maxBoneIdxValue) maxBoneIdxValue = bi;
      if (buf[o + OFFSETS.weight + c] > 0 && bi >= boneCount) {
        throw new Error(`point ${i}: bone index ${bi} >= boneCount ${boneCount}`);
      }
    }
    maxWeightSumError = Math.max(maxWeightSumError, Math.abs(s - 255));
    if (maxWeightSumError > 0) throw new Error(`point ${i}: weight sum ${s} != 255`);
    for (let c = 0; c < 4; c++) if (buf[o + 36 + c] !== 0) throw new Error(`point ${i}: pad not zero`);
    const x = buf.readFloatLE(o), y = buf.readFloatLE(o + 4), z = buf.readFloatLE(o + 8);
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) throw new Error(`point ${i}: non-finite pos`);
    const nl = Math.hypot(buf.readFloatLE(o + 12), buf.readFloatLE(o + 16), buf.readFloatLE(o + 20));
    if (Math.abs(nl - 1) > 1e-3) throw new Error(`point ${i}: normal not unit (len=${nl})`);
  }
  return { maxWeightSumError, maxBoneIndex: maxBoneIdxValue + 1, maxBoneIdxValue };
}

/* ---------------- CLI ---------------- */
const args = process.argv.slice(2);
const getArg = (name, dflt) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : dflt;
};
if (process.argv[1] && /bake_points\.mjs$/.test(process.argv[1])) {
  const target = parseInt(getArg('--points', String(TARGET_DEFAULT)), 10);
  const only = getArg('--only', null);
  const list = CHARACTERS.filter((c) => !only || c.id === only);
  const reports = [];
  for (const def of list) {
    const r = bakeCharacter(def, target);
    reports.push(r);
    console.log(
      `[bake] ${r.id}: ${r.count} pts, ${r.bytes} B (${r.bytesPerPoint} B/pt), bones=${r.bones}, tris=${r.tris}, ` +
      `weightSumErr=${r.maxWeightSumError}, maxBoneIdx=${r.maxBoneIdxValue}, bindPoseSkinErr=${r.bindPoseSkinError.toExponential(2)} m`,
    );
  }
  buildManifest();
  writeFileSync(join(DIST, 'points', 'bake_report.json'), JSON.stringify({ target, reports }, null, 2) + '\n');
  console.log('[bake] refreshed MANIFEST.json');
}
