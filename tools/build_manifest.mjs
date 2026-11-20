// build_manifest.mjs — 生成 assets/dist/MANIFEST.json（lab 运行时的唯一入口）
//
// 输入：assets/raw/characters/<File>.glb（fetch_assets.mjs 下载）
//       assets/dist/points/<id>.json（bake_points.mjs 产物，可缺失 → points 字段先不写）
// 输出：assets/dist/MANIFEST.json + assets/dist/characters/<id>.glb（从 raw 复制，保证 dist 自包含）
//
// 用法：node tools/build_manifest.mjs [--check]

import { readFileSync, existsSync, mkdirSync, copyFileSync, writeFileSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { Gltf } from './gltf-mini.mjs';
import { buildRig, bindBBox, forwardHint, restPoseObject, verifyRestPoseFK, bindTransform } from './rig.mjs';

const ROOT = process.cwd();
const DIST = join(ROOT, 'assets', 'dist');
const RAW = join(ROOT, 'assets', 'raw', 'characters');

// id 稳定、顺序稳定（MANIFEST 可 diff）
export const CHARACTERS = [
  {
    id: 'xbot',
    file: 'Xbot.glb',
    label: 'Xbot (Mixamo 机器人，67 骨，全手指)',
    source: 'https://cdn.jsdelivr.net/gh/mrdoob/three.js@r170/examples/models/gltf/Xbot.glb',
  },
  {
    id: 'soldier',
    file: 'Soldier.glb',
    label: 'Soldier / Vanguard (Mixamo 装甲士兵，49 骨)',
    source: 'https://cdn.jsdelivr.net/gh/mrdoob/three.js@r170/examples/models/gltf/Soldier.glb',
  },
];

// 只有 idle/walk/run 是循环动作；agree、headShake 是一次性手势，sad_pose、sneak_pose 是 2 帧静态姿势
const LOOP_CLIP = /^(idle|walk|run)$/i;
const DROP_CLIP = /^(tpose|t_pose|bindpose)$/i;

const r6 = (v) => Math.round(v * 1e6) / 1e6;

function md5(buf) {
  return createHash('md5').update(buf).digest('hex');
}

function forwardAxis(hint) {
  // 脚趾相对脚掌的水平方向 ≈ 角色朝向；取主轴符号
  const ax = [Math.abs(hint[0]), Math.abs(hint[1]), Math.abs(hint[2])];
  const i = ax[0] >= ax[2] ? 0 : 2;
  if (ax[i] < 0.3) return { axis: i === 0 ? 'X' : 'Z', value: 0 };
  return { axis: i === 0 ? 'X' : 'Z', value: hint[i] > 0 ? 1 : -1 };
}

export function collectCharacter(def) {
  const rawPath = join(RAW, def.file);
  if (!existsSync(rawPath)) throw new Error(`missing ${rawPath} — run tools/fetch_assets.mjs`);
  const buf = readFileSync(rawPath);
  const g = Gltf.fromFile(rawPath);
  const rig = buildRig(g);
  const bbox = bindBBox(rig);
  const hint = forwardHint(rig);
  const fa = forwardAxis(hint);
  const fk = verifyRestPoseFK(rig);
  if (fk.maxErr > 1e-5) throw new Error(`${def.id}: restPose FK 与绑定世界矩阵不一致 err=${fk.maxErr}`);
  const P = bindTransform(rig);
  if (P.maxDeviation > 1e-4) throw new Error(`${def.id}: 绑定姿势常数矩阵不唯一 dev=${P.maxDeviation}`);

  const clips = g
    .animations()
    .filter((a) => !DROP_CLIP.test(a.name.trim()))
    .map((a) => ({
      name: a.name,
      duration: r6(a.duration),
      fps: Math.round(a.fps * 100) / 100,
      loop: LOOP_CLIP.test(a.name.trim()),
      samples: a.sampleCount,
      channels: a.channelCount,
    }));

  const pointMetaPath = join(DIST, 'points', `${def.id}.json`);
  const pointBinPath = join(DIST, 'points', `${def.id}.bin`);
  const hasPoints = existsSync(pointMetaPath) && existsSync(pointBinPath);

  const entry = {
    id: def.id,
    glb: `characters/${def.id}.glb`,
    height: r6(bbox.size[1]),
    up: 'Y',
    forward: fa.value === 0 ? '+Z' : `${fa.value > 0 ? '+' : '-'}${fa.axis}`,
    bones: rig.boneNames,
    restPose: restPoseObject(rig),
    clips,
  };
  if (hasPoints) {
    entry.points = `points/${def.id}.bin`;
    entry.pointMeta = `points/${def.id}.json`;
  }
  return {
    entry,
    rawPath,
    info: {
      id: def.id,
      label: def.label,
      source: def.source,
      md5: md5(buf),
      bytes: buf.length,
      bones: rig.bones.length,
      verts: rig.meshes.reduce((n, m) => n + m.prim.count, 0),
      tris: rig.meshes.reduce((n, m) => n + m.prim.indices.length / 3, 0),
      meshes: rig.meshes.length,
      height: bbox.size[1],
      bbox: { min: bbox.min.map(r6), max: bbox.max.map(r6) },
      bindTransform: Array.from(P.matrix).map((v) => Math.round(v * 1e6) / 1e6),
      bindTransformDeviation: P.maxDeviation,
      forwardHint: hint.map(r6),
      clips,
    },
  };
}

export function buildManifest({ quiet = false } = {}) {
  mkdirSync(join(DIST, 'characters'), { recursive: true });
  mkdirSync(join(DIST, 'points'), { recursive: true });
  const characters = [];
  const infos = [];
  for (const def of CHARACTERS) {
    const { entry, rawPath, info } = collectCharacter(def);
    copyFileSync(rawPath, join(DIST, 'characters', `${def.id}.glb`));
    characters.push(entry);
    infos.push(info);
    if (!quiet) {
      console.log(`[manifest] ${def.id}: bones=${info.bones} H=${info.height.toFixed(3)} verts=${info.verts} clips=${entry.clips.map((c) => c.name).join('/')} points=${entry.points ? 'yes' : 'no'}`);
    }
  }
  const manifest = {
    version: 1,
    generated: new Date().toISOString(),
    generator: 'tools/build_manifest.mjs',
    meta: {
      space: 'model-space, Y-up, meters, unit scale (skeleton normalized; see docs/41-资产管线.md §4)',
      restPoseConvention: 'local TRS; R_j = R_parent · L_j; root bone L = R (world)',
      pointsConvention: 'bind pose positions in model space; 40 bytes/point; see pointMeta.offsets',
      skinMath: "p' = Σ w_j (W_j · R_j⁻¹) p, W_j = animated bone world matrix (same space)",
      characters: infos,
    },
    characters,
  };
  writeFileSync(join(DIST, 'MANIFEST.json'), JSON.stringify(manifest, null, 2) + '\n');
  if (!quiet) console.log(`[manifest] wrote ${join(DIST, 'MANIFEST.json')}`);
  return manifest;
}

if (process.argv[1] && /build_manifest\.mjs$/.test(process.argv[1])) {
  buildManifest();
}
