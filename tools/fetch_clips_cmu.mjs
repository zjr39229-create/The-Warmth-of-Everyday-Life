// fetch_clips_cmu.mjs — 从 HF 的 CMU BVH 数据集里用 HTTP Range 抽取指定 trial（幂等）
//
// 源：https://huggingface.co/datasets/AmmarkoV/MocapNET-CMUBVH-Dataset（1.05 GB zip，cgspeed BVH 转换版）
// 只读 zip 尾部的 central directory + 目标条目的 Range，不整包下载。
//
// 输出：assets/raw2/cmu/<subject>_<trial>.bvh
//       assets/raw2/cmu/bvh_manifest.json（记录每条 md5/大小，用于幂等校验，由本脚本自生成）
//
// 用法：
//   node tools/fetch_clips_cmu.mjs            # 缺什么下什么
//   node tools/fetch_clips_cmu.mjs --check    # 只校验
//   node tools/fetch_clips_cmu.mjs --force    # 强制重下

import { readFileSync, writeFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { HttpRangeFile, readCentralDirectory, extractEntry } from './zip-range.mjs';

const ROOT = process.cwd();
const RAW = join(ROOT, 'assets', 'raw2', 'cmu');
const MANIFEST_PATH = join(RAW, 'bvh_manifest.json');

const ZIP_URLS = [
  'https://huggingface.co/datasets/AmmarkoV/MocapNET-CMUBVH-Dataset/resolve/main/MocapNET-CMUBVH-Dataset.zip',
];

// 按 lead 给的清单：慢走 5 / 常速走 8 / 跑 4 / veering 4 / 90° 转向 2 / 停步 2
export const TRIALS = [
  { id: '7_04', subject: 7, trial: 4, group: 'slow', desc: 'slow walk' },
  { id: '7_05', subject: 7, trial: 5, group: 'slow', desc: 'slow walk' },
  { id: '8_04', subject: 8, trial: 4, group: 'slow', desc: 'slow walk' },
  { id: '16_33', subject: 16, trial: 33, group: 'slow', desc: 'slow walk, stop' },
  { id: '37_01', subject: 37, trial: 1, group: 'slow', desc: 'slow walk' },

  { id: '2_01', subject: 2, trial: 1, group: 'walk', desc: 'walk' },
  { id: '2_02', subject: 2, trial: 2, group: 'walk', desc: 'walk' },
  { id: '5_01', subject: 5, trial: 1, group: 'walk', desc: 'walk' },
  { id: '6_01', subject: 6, trial: 1, group: 'walk', desc: 'walk' },
  { id: '7_01', subject: 7, trial: 1, group: 'walk', desc: 'walk' },
  { id: '7_02', subject: 7, trial: 2, group: 'walk', desc: 'walk' },
  { id: '7_03', subject: 7, trial: 3, group: 'walk', desc: 'walk' },
  { id: '8_05', subject: 8, trial: 5, group: 'walk', desc: 'walk/stride' },

  { id: '2_03', subject: 2, trial: 3, group: 'run', desc: 'run/jog' },
  { id: '9_01', subject: 9, trial: 1, group: 'run', desc: 'run' },
  { id: '16_35', subject: 16, trial: 35, group: 'run', desc: 'run/jog' },
  { id: '35_17', subject: 35, trial: 17, group: 'run', desc: 'run/jog' },

  { id: '16_11', subject: 16, trial: 11, group: 'veer', desc: 'walk, veer left' },
  { id: '16_12', subject: 16, trial: 12, group: 'veer', desc: 'walk, veer left' },
  { id: '16_13', subject: 16, trial: 13, group: 'veer', desc: 'walk, veer right' },
  { id: '16_14', subject: 16, trial: 14, group: 'veer', desc: 'walk, veer right' },

  { id: '16_17', subject: 16, trial: 17, group: 'turn90', desc: 'walk, 90-degree left turn' },
  { id: '16_18', subject: 16, trial: 18, group: 'turn90', desc: 'walk, 90-degree left turn' },

  { id: '16_34', subject: 16, trial: 34, group: 'stop', desc: 'slow walk, stop' },
  { id: '16_08', subject: 16, trial: 8, group: 'stop', desc: 'walk, stop (16_57 在该数据集缺失，用 16_08 替代)' },
];

export function entryName(t) {
  return `MotionCapture/${String(t.subject).padStart(2, '0')}/${String(t.subject).padStart(2, '0')}_${String(t.trial).padStart(2, '0')}.bvh`;
}

export function fileName(t) {
  return `${String(t.subject).padStart(2, '0')}_${String(t.trial).padStart(2, '0')}.bvh`;
}

const md5 = (buf) => createHash('md5').update(buf).digest('hex');
const human = (n) => (n >= 1 << 20 ? `${(n / (1 << 20)).toFixed(2)} MB` : n >= 1 << 10 ? `${(n / (1 << 10)).toFixed(1)} KB` : `${n} B`);

function loadManifest() {
  if (!existsSync(MANIFEST_PATH)) return { files: {} };
  try {
    return JSON.parse(readFileSync(MANIFEST_PATH, 'utf8'));
  } catch {
    return { files: {} };
  }
}

async function main() {
  const argv = process.argv.slice(2);
  const checkOnly = argv.includes('--check');
  const force = argv.includes('--force');
  mkdirSync(RAW, { recursive: true });
  const manifest = loadManifest();
  manifest.zip = ZIP_URLS[0];
  manifest.files = manifest.files || {};

  const todo = TRIALS.filter((t) => {
    const p = join(RAW, fileName(t));
    if (force || !existsSync(p)) return true;
    const rec = manifest.files[fileName(t)];
    const h = md5(readFileSync(p));
    return rec ? rec.md5 !== h : false; // 没有记录文件就视为缺记录，补一次校验记录
  });

  const needZip = todo.some((t) => !existsSync(join(RAW, fileName(t))) || force);
  if (checkOnly) {
    let bad = 0;
    for (const t of TRIALS) {
      const p = join(RAW, fileName(t));
      if (!existsSync(p)) { console.log(`[MISS] ${fileName(t)}`); bad++; continue; }
      const rec = manifest.files[fileName(t)];
      const h = md5(readFileSync(p));
      const ok = rec ? rec.md5 === h : true;
      console.log(`[${ok ? 'ok  ' : 'FAIL'}] ${fileName(t).padEnd(14)} ${human(statSync(p).size).padStart(8)} md5=${h}${ok ? '' : ' != ' + rec.md5}`);
      if (!ok) bad++;
    }
    console.log(`\n[fetch-cmu] ${bad === 0 ? 'ALL GREEN' : 'FAILURES: ' + bad} (${TRIALS.length} trials)`);
    return bad === 0 ? 0 : 1;
  }

  if (!todo.length) {
    console.log(`[fetch-cmu] 全部 ${TRIALS.length} 条已存在且 md5 一致，跳过（不联网）`);
    console.log(`[fetch-cmu] 总计 ${human(TRIALS.reduce((s, t) => s + (existsSync(join(RAW, fileName(t))) ? statSync(join(RAW, fileName(t))).size : 0), 0))}`);
    return 0;
  }

  // 打开 zip（只在真的需要时）
  let zf = null;
  let entries = null;
  for (const url of ZIP_URLS) {
    try {
      console.log(`[fetch-cmu] 打开远端 zip（HEAD + 尾部 central directory）: ${url.replace(/^https?:\/\//, '').slice(0, 70)}…`);
      const z = new HttpRangeFile(url);
      const size = await z.open();
      const cd = await readCentralDirectory(z);
      zf = z;
      entries = cd.entries;
      console.log(`[fetch-cmu] zip ${human(size)}，${entries.length} 个条目（zip64=${cd.zip64}）`);
      break;
    } catch (e) {
      console.log(`[fetch-cmu] zip 源失败：${e.message}，换下一个`);
    }
  }
  if (!zf) {
    console.error('[fetch-cmu] FATAL: 所有 zip 源都打不开');
    return 1;
  }

  let got = 0;
  let bytes = 0;
  for (const t of todo) {
    const want = entryName(t);
    const dest = join(RAW, fileName(t));
    const e = entries.find((x) => x.name === want);
    if (!e) {
      console.log(`[FAIL] ${fileName(t)}  ← zip 里没有 ${want}`);
      continue;
    }
    if (existsSync(dest) && !force) {
      manifest.files[fileName(t)] = { md5: md5(readFileSync(dest)), bytes: statSync(dest).size, entry: want, group: t.group, desc: t.desc };
      continue;
    }
    const buf = await extractEntry(zf, e);
    writeFileSync(dest, buf);
    const h = md5(buf);
    manifest.files[fileName(t)] = { md5: h, bytes: buf.length, entry: want, group: t.group, desc: t.desc };
    got++;
    bytes += buf.length;
    console.log(`[get ] ${fileName(t).padEnd(14)} ${human(buf.length).padStart(8)} md5=${h}  [${t.group}] ${t.desc}`);
  }
  manifest.generated = new Date().toISOString();
  manifest.count = Object.keys(manifest.files).length;
  writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2) + '\n');

  const total = TRIALS.reduce((s, t) => s + (existsSync(join(RAW, fileName(t))) ? statSync(join(RAW, fileName(t))).size : 0), 0);
  console.log(`\n[fetch-cmu] 下载 ${got} 条 / ${human(bytes)}；本地 ${TRIALS.length} 条共 ${human(total)}；manifest=${MANIFEST_PATH}`);
  return 0;
}

if (process.argv[1] && /fetch_clips_cmu\.mjs$/.test(process.argv[1])) {
  main().then((c) => process.exit(c)).catch((e) => { console.error('[fetch-cmu] FATAL', e); process.exit(1); });
}
