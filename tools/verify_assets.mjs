// verify_assets.mjs — 交付物全绿自检（lab 运行时读 MANIFEST 之前的最后一道门）
//
// 检查项：
//   A. MANIFEST.json 存在且可 JSON.parse；字段名与格式符合约定
//   B. 角色：glb 存在 + md5 与 MANIFEST.meta 一致；height/up/forward 合法；
//      bones 数与 glTF skin 关节并集一致；每个 bone 有 restPose{p,q}；clips 非空、时长>0、fps>0
//   C. 点云：bin 大小 == count*40；json 的 stride/offsets/count 自洽；逐点权重点和==255、
//      骨索引 < boneCount、法线单位长度、pad 全 0；点数与目标差 <1%；
//      用 MANIFEST.restPose 做 FK 蒙皮回放，与 glTF 节点世界矩阵对账（<1e-4 m）
//   D. 步态参考：walk 五项关键读数落在人区间；每条 metric 有 {value,unit,trial,source,method}
//   E. 体积报告：dist 总计 < 60 MB；单角色点云 < 1.5 MB
//
// 用法：node tools/verify_assets.mjs
// 退出码：0 = 全绿；1 = 有 FAIL。

import { readFileSync, existsSync, statSync, readdirSync, statSync as _st } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, relative } from 'node:path';
import { Gltf, M4 } from './gltf-mini.mjs';
import { buildRig, verifyRestPoseFK } from './rig.mjs';

const ROOT = process.cwd();
const DIST = join(ROOT, 'assets', 'dist');
const MANIFEST = join(DIST, 'MANIFEST.json');
const TARGET_POINTS = 25000;

const problems = [];
const rows = [];
const ok = (label, detail) => rows.push({ ok: true, label, detail });
const bad = (label, detail) => { rows.push({ ok: false, label, detail }); problems.push(`${label}: ${detail}`); };
const check = (cond, label, detail) => (cond ? ok(label, detail) : bad(label, detail));

const md5 = (buf) => createHash('md5').update(buf).digest('hex');
const human = (n) => (n >= 1 << 20 ? `${(n / (1 << 20)).toFixed(2)} MB` : n >= 1 << 10 ? `${(n / (1 << 10)).toFixed(1)} KB` : `${n} B`);
const r = (v, d = 6) => (typeof v === 'number' ? Number(v.toFixed(d)) : v);

function walkFiles(dir) {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...walkFiles(p));
    else out.push(p);
  }
  return out;
}

// ───────────────────────────────────────────── A. MANIFEST
if (!existsSync(MANIFEST)) {
  console.error('FATAL: assets/dist/MANIFEST.json missing — 先跑 node tools/build_manifest.mjs');
  process.exit(1);
}
let manifest;
try {
  manifest = JSON.parse(readFileSync(MANIFEST, 'utf8'));
  ok('MANIFEST.json 可解析', `${human(statSync(MANIFEST).size)}`);
} catch (e) {
  console.error('FATAL: MANIFEST.json 不是合法 JSON:', e.message);
  process.exit(1);
}
check(Array.isArray(manifest.characters) && manifest.characters.length >= 1, 'MANIFEST.characters[]', `${manifest.characters?.length ?? 0} 个角色`);

// ───────────────────────────────────────────── B/C. 角色 + 点云
for (const ch of manifest.characters) {
  const id = ch.id;
  const glbPath = join(DIST, ch.glb);
  if (!existsSync(glbPath)) { bad(`${id}.glb`, `缺失 ${ch.glb}`); continue; }
  const glbBuf = readFileSync(glbPath);
  const meta = manifest.meta?.characters?.find((c) => c.id === id);
  if (meta) check(md5(glbBuf) === meta.md5, `${id}.glb md5`, md5(glbBuf) === meta.md5 ? `= ${meta.md5}` : `${md5(glbBuf)} != ${meta.md5}`);

  // 字段
  for (const k of ['id', 'glb', 'height', 'up', 'forward', 'bones', 'restPose', 'clips']) {
    if (ch[k] === undefined) bad(`${id} 字段`, `缺 ${k}`);
  }
  check(ch.up === 'Y', `${id}.up`, ch.up);
  check(/^[+-][XZY]$/.test(ch.forward || ''), `${id}.forward`, ch.forward);
  check(typeof ch.height === 'number' && ch.height > 0.5 && ch.height < 2.6, `${id}.height`, `${ch.height} m`);

  // glTF 对账
  const g = Gltf.fromFile(glbPath);
  const rig = buildRig(g);
  check(ch.bones.length === rig.boneNames.length, `${id}.bones 数`, `${ch.bones.length} vs glTF skin 关节并集 ${rig.boneNames.length}`);
  let boneMismatch = 0;
  for (const nm of rig.boneNames) if (!ch.bones.includes(nm)) boneMismatch++;
  check(boneMismatch === 0, `${id}.bones 名字`, boneMismatch === 0 ? '与 glTF 完全一致' : `${boneMismatch} 个名字对不上`);
  let rpMissing = 0;
  for (const nm of ch.bones) {
    const rp = ch.restPose?.[nm];
    if (!rp || !Array.isArray(rp.p) || !Array.isArray(rp.q) || rp.p.length !== 3 || rp.q.length !== 4) rpMissing++;
  }
  check(rpMissing === 0, `${id}.restPose 完整`, rpMissing === 0 ? `${ch.bones.length} 骨都有 p/q` : `${rpMissing} 缺失`);
  const fk = verifyRestPoseFK(rig);
  check(fk.maxErr < 1e-5, `${id}.restPose 与 glTF 绑定姿势一致`, `maxErr=${fk.maxErr.toExponential(2)}`);

  // clips
  const clipNames = (ch.clips || []).map((c) => c.name);
  check(ch.clips?.length >= 3, `${id}.clips 数量`, `${ch.clips?.length ?? 0} 条`);
  const lower = clipNames.map((n) => n.toLowerCase());
  const has = (re) => lower.some((n) => re.test(n));
  check(has(/idle/) && has(/walk/) && has(/run/), `${id} 含 idle/walk/run`, clipNames.join(', '));
  let badClip = 0;
  for (const c of ch.clips || []) {
    if (!(c.duration > 0) || !(c.fps > 0) || typeof c.loop !== 'boolean') badClip++;
  }
  check(badClip === 0, `${id}.clips 字段`, badClip === 0 ? `dur/fps/loop 齐全（${clipNames.map((n, i) => n + ':' + ch.clips[i].duration.toFixed(3) + 's').join(' ')}）` : `${badClip} 条不合法`);

  // 点云
  if (!ch.points) { bad(`${id}.points`, 'MANIFEST 没写 points 字段'); continue; }
  const binPath = join(DIST, ch.points);
  const metaPath = join(DIST, ch.pointMeta || '');
  if (!existsSync(binPath) || !existsSync(metaPath)) { bad(`${id} 点云文件`, `缺 ${ch.points} 或 ${ch.pointMeta}`); continue; }
  const pm = JSON.parse(readFileSync(metaPath, 'utf8'));
  const buf = readFileSync(binPath);
  const N = pm.count;
  check(pm.stride === 40, `${id}.pointMeta.stride`, String(pm.stride));
  check(JSON.stringify(pm.offsets) === JSON.stringify({ pos: 0, nrm: 12, col: 24, bone: 28, weight: 32 }), `${id}.pointMeta.offsets`, JSON.stringify(pm.offsets));
  check(buf.length === N * 40, `${id}.bin 大小`, `${buf.length} = ${N}×40 ${buf.length === N * 40 ? '✓' : '✗'}`);
  check(Math.abs(N - TARGET_POINTS) / TARGET_POINTS < 0.01, `${id} 点数`, `${N}（目标 ${TARGET_POINTS}，偏差 ${(Math.abs(N - TARGET_POINTS) / TARGET_POINTS * 100).toFixed(3)}%）`);
  const boneCount = ch.bones.length;
  check(pm.boneNames?.length === boneCount, `${id}.pointMeta.boneNames`, `${pm.boneNames?.length ?? 0} vs ${boneCount}`);

  // 逐点校验
  let wErr = 0, maxBone = -1, badNorm = 0, badPad = 0, nonFinite = 0;
  const boneUse = new Array(boneCount).fill(0);
  for (let i = 0; i < N; i++) {
    const o = i * 40;
    let s = 0;
    for (let c = 0; c < 4; c++) {
      s += buf[o + 32 + c];
      const bi = buf[o + 28 + c];
      if (buf[o + 32 + c] > 0) {
        if (bi >= boneCount) maxBone = Math.max(maxBone, bi + 1);
        else boneUse[bi]++;
      }
    }
    const d = Math.abs(s - 255);
    if (d > wErr) wErr = d;
    const nl = Math.hypot(buf.readFloatLE(o + 12), buf.readFloatLE(o + 16), buf.readFloatLE(o + 20));
    if (Math.abs(nl - 1) > 1e-3) badNorm++;
    for (let c = 0; c < 4; c++) if (buf[o + 36 + c] !== 0) badPad++;
    for (let c = 0; c < 3; c++) if (!Number.isFinite(buf.readFloatLE(o + c * 4))) nonFinite++;
  }
  check(wErr === 0, `${id} 权重和误差`, `max|Σw-255| = ${wErr}`);
  check(maxBone < 0, `${id} 骨索引越界`, maxBone < 0 ? '全部 < boneCount' : `发现索引 ${maxBone}`);
  check(badNorm === 0, `${id} 法线单位化`, badNorm === 0 ? '全部 |n|-1 < 1e-3' : `${badNorm} 个不合格`);
  check(badPad === 0, `${id} pad 填充`, badPad === 0 ? '全 0' : `${badPad} 字节非 0`);
  check(nonFinite === 0, `${id} 坐标有限值`, nonFinite === 0 ? '无 NaN/Inf' : `${nonFinite} 个`);

  // 绑定姿势自检（两条独立路径）：MANIFEST.restPose FK 出的 R_j 与 glTF 节点世界矩阵对账
  // 采样一批点，用 restPose 骨矩阵相对绑定姿势做一次蒙皮，位置应保持不变（<1e-4 m）
  const R = [];
  {
    const order = [];
    const seen = new Set();
    const add = (i) => { if (seen.has(i)) return; const p = rig.bones[i].parent; if (p >= 0) add(p); seen.add(i); order.push(i); };
    rig.bones.forEach((_, i) => add(i));
    for (const i of order) {
      const b = rig.bones[i];
      const lp = ch.restPose[b.name].p, lq = ch.restPose[b.name].q;
      const local = M4.fromTRS(lp, lq, [1, 1, 1]);
      R[i] = b.parent >= 0 ? M4.mul(R[b.parent], local) : local;
    }
  }
  const invR = R.map((m) => M4.invert(m));
  // 另一条路径：直接用 glTF 节点世界矩阵（归一化 scale）当绑定骨矩阵
  const Rnode = rig.bones.map((b) => {
    const d = M4.decompose(b.restWorld.nodeM);
    return M4.fromTRS(d.t, d.q, [1, 1, 1]);
  });
  let skinErr = 0;
  const step = Math.max(1, Math.floor(N / 512));
  for (let i = 0; i < N; i += step) {
    const o = i * 40;
    const p = [buf.readFloatLE(o), buf.readFloatLE(o + 4), buf.readFloatLE(o + 8)];
    let x = 0, y = 0, z = 0;
    for (let c = 0; c < 4; c++) {
      const w = buf[o + 32 + c] / 255;
      if (!w) continue;
      const j = buf[o + 28 + c];
      const q = M4.transformPoint(M4.mul(Rnode[j], invR[j]), p);
      x += w * q[0]; y += w * q[1]; z += w * q[2];
    }
    skinErr = Math.max(skinErr, Math.hypot(x - p[0], y - p[1], z - p[2]));
  }
  check(skinErr < 1e-4, `${id} 绑定姿势蒙皮自检`, `maxErr=${skinErr.toExponential(2)} m (< 1e-4)`);

  // 体积
  const bytes = statSync(binPath).size;
  check(bytes < 1.5 * 1024 * 1024, `${id} 点云大小`, `${human(bytes)} (< 1.5 MB)`);
  ok(`${id} 概览`, `${boneCount} 骨 / H=${r(ch.height, 3)}m / ${ch.clips.length} clips / ${N} 点 / ${human(bytes)} / 骨使用 ${boneUse.filter((x) => x > 0).length}/${boneCount}`);
}

// ───────────────────────────────────────────── D. gait_ref
const gaitPath = join(DIST, 'ref', 'gait_ref.json');
if (!existsSync(gaitPath)) {
  bad('gait_ref.json', '缺失');
} else {
  const gait = JSON.parse(readFileSync(gaitPath, 'utf8'));
  ok('gait_ref.json 可解析', human(statSync(gaitPath).size));
  const RANGES = {
    cadence: [100, 125],
    stanceRatio: [0.55, 0.70],
    doubleSupport: [0.15, 0.30],
    strideOverHeight: [0.60, 0.85],
    toeClearanceMin: [0.01, 0.04],
  };
  const walk = gait.walk?.metrics;
  if (!walk) bad('gait_ref.walk', '缺 walk 块');
  else {
    for (const [k, [lo, hi]] of Object.entries(RANGES)) {
      const m = walk[k];
      const v = m?.value;
      const good = typeof v === 'number' && v >= lo && v <= hi;
      check(good, `walk.${k}`, `${r(v)} ${m?.unit || ''} ∈ [${lo}, ${hi}] ${good ? '✓' : '✗'}`);
    }
    // 来源四件套
    let missing = 0;
    for (const [k, m] of Object.entries(walk)) {
      if (!('value' in m) || !m.unit || !m.trial || !m.source || !m.method) missing++;
    }
    check(missing === 0, 'gait_ref metric 四件套', missing === 0 ? `${Object.keys(walk).length} 条都有 value/unit/trial/source/method` : `${missing} 条缺字段`);
    ok('gait_ref trials', `walk=${gait.walk?.trial} run=${gait.run?.trial}${gait.walk_alt ? ' walk_alt=' + gait.walk_alt.trial : ''}`);
    if (gait.run?.metrics) {
      const rm = gait.run.metrics;
      ok('run 读数', `cadence=${r(rm.cadence?.value, 1)} stance=${r(rm.stanceRatio?.value, 3)} flight=${r(rm.flightRatio?.value, 3)} stride=${r(rm.strideLen?.value, 3)}m`);
    }
  }
}

// ───────────────────────────────────────────── E. 体积
const files = walkFiles(DIST);
const total = files.reduce((s, f) => s + statSync(f).size, 0);
check(total < 60 * 1024 * 1024, 'dist 总体积', `${human(total)} (< 60 MB)`);
ok('dist 文件清单', files.map((f) => `${relative(DIST, f).replace(/\\/g, '/')} ${human(statSync(f).size)}`).join(' | '));

// ───────────────────────────────────────────── 输出
console.log('');
console.log('══ 资产自检 ════════════════════════════════════════════════════════════');
for (const row of rows) {
  console.log(`${row.ok ? '  ✓' : '  ✗'} ${row.label.padEnd(34)} ${row.detail}`);
}
console.log('════════════════════════════════════════════════════════════════════════');
const pass = rows.filter((x) => x.ok).length;
if (problems.length) {
  console.log(`✗ ${problems.length} 项不合格（${pass}/${rows.length} 通过）`);
  for (const p of problems) console.log('   - ' + p);
  process.exit(1);
}
console.log(`✓ ALL GREEN — ${pass}/${rows.length} 项通过，dist 总计 ${human(total)}`);
process.exit(0);
