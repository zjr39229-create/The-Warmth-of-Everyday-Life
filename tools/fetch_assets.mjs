// fetch_assets.mjs — 下载 + 校验所有原始资产（幂等，可反复跑）
//
// 产物（都在 assets/raw/，.gitignore 已忽略；assets/dist/ 由 build_manifest / bake_points 生成）：
//   assets/raw/characters/Xbot.glb      three.js r170 示例模型（Mixamo 系骨架）
//   assets/raw/characters/Soldier.glb   three.js r170 示例模型
//   assets/raw/mocap/02_01.bvh          CMU subject 02 trial 01 (walk)
//   assets/raw/mocap/02_02.bvh          CMU subject 02 trial 02 (walk)
//   assets/raw/mocap/02_03.bvh          CMU subject 02 trial 03 (run/jog)
//   assets/raw/mocap/02_01.amc          CMU 官方原始 AMC（只用于核对 BVH 时基：343 帧 @120Hz）
//
// 幂等策略：目标文件已存在且 md5 与内置常量一致 → 跳过（不联网）。
// 下载前先 HEAD 验状态码与 content-length；失败换备用源（每个资源可给多个 url）。
// HTTP 走 curl（本机 https 经企业代理，node fetch 会证书校验失败），无 curl 时退回 fetch。
//
// 用法：
//   node tools/fetch_assets.mjs            # 缺什么下什么
//   node tools/fetch_assets.mjs --check    # 只校验，不下载（CI/验收用）
//   node tools/fetch_assets.mjs --force    # 强制重下

import { readFileSync, writeFileSync, existsSync, mkdirSync, statSync, renameSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname } from 'node:path';
import { httpRequest, HttpRangeFile, readCentralDirectory, extractEntry, curlBinary } from './zip-range.mjs';

const ROOT = process.cwd();
const RAW = join(ROOT, 'assets', 'raw');

export const SOURCES = {
  characters: [
    {
      id: 'xbot',
      file: 'Xbot.glb',
      bytes: 2930032,
      md5: '0fe16ad39ef83bd4d47abc3bb2e0af1d',
      urls: [
        'https://cdn.jsdelivr.net/gh/mrdoob/three.js@r170/examples/models/gltf/Xbot.glb',
        'https://cdn.statically.io/gh/mrdoob/three.js/r170/examples/models/gltf/Xbot.glb',
      ],
      license: 'three.js example asset (MIT-ish, 见 three.js LICENSE); Mixamo 角色，three.js 仓库内自由分发',
    },
    {
      id: 'soldier',
      file: 'Soldier.glb',
      bytes: 2160468,
      md5: '0998e2b4baf1dfd2e0877805fe1f5f5b',
      urls: [
        'https://cdn.jsdelivr.net/gh/mrdoob/three.js@r170/examples/models/gltf/Soldier.glb',
        'https://cdn.statically.io/gh/mrdoob/three.js/r170/examples/models/gltf/Soldier.glb',
      ],
      license: 'three.js example asset; Mixamo "Vanguard" 角色',
    },
  ],
  mocap: {
    // 1.1 GB 的整包；我们只用 HTTP Range 抽 3 个 bvh（~1.2 MB），从不整包下载
    zip: [
      'https://huggingface.co/datasets/AmmarkoV/MocapNET-CMUBVH-Dataset/resolve/main/MocapNET-CMUBVH-Dataset.zip',
    ],
    zipBytes: 1100193498,
    entries: [
      { name: 'MotionCapture/02/02_01.bvh', file: '02_01.bvh', bytes: 523875, md5: 'bca51576c13498441e38c9bd5e3ed3be', desc: 'walk' },
      { name: 'MotionCapture/02/02_02.bvh', file: '02_02.bvh', bytes: 460802, md5: '7b954263c3ce20081c5ceeca3d65c0d6', desc: 'walk (brisk)' },
      { name: 'MotionCapture/02/02_03.bvh', file: '02_03.bvh', bytes: 283630, md5: '955d4eb6ed92448506b1b7e8c7d6e4f4', desc: 'run/jog' },
    ],
    license: 'CMU mocap：允许使用/再分发，需注明 mocap.cs.cmu.edu（NSF EIA-0196217）；'
      + 'BVH 转换版 Bruce Hahne / cgspeed，README 声明同许可',
  },
  // 只用于核对时基（CMU 官方原始 AMC 是 120 Hz；BVH 头写的 0.04 s 是错的）
  timebase: {
    file: '02_01.amc',
    bytes: 273444,
    md5: 'c3ab845bccdeea131c3cd53516a84bf3',
    urls: ['http://mocap.cs.cmu.edu/subjects/02/02_01.amc'],
    license: 'CMU mocap（同 mocap 许可）',
  },
};

const args = process.argv.slice(2);
const CHECK_ONLY = args.includes('--check');
const FORCE = args.includes('--force');

const md5 = (buf) => createHash('md5').update(buf).digest('hex');

function human(n) {
  if (n >= 1 << 20) return `${(n / (1 << 20)).toFixed(2)} MB`;
  if (n >= 1 << 10) return `${(n / (1 << 10)).toFixed(1)} KB`;
  return `${n} B`;
}

const results = [];
let failures = 0;

function record(item, status, detail) {
  results.push({ item, status, detail });
  if (status === 'FAIL') failures++;
  const tag = status === 'SKIP' ? 'skip' : status === 'OK' ? 'ok  ' : status === 'GET' ? 'get ' : 'FAIL';
  console.log(`[${tag}] ${item.padEnd(34)} ${detail}`);
}

async function headVerify(url, expectBytes) {
  const r = await httpRequest(url, { method: 'HEAD', maxTime: 60 });
  let size = null;
  const cr = r.headers['content-range'];
  if (cr) size = parseInt(cr.split('/').pop(), 10);
  if (!size && r.headers['content-length']) size = parseInt(r.headers['content-length'], 10);
  // 有的 CDN 不返回 HEAD 的长度，用 Range 0-0 探
  if (!size) {
    const r2 = await httpRequest(url, { headers: { Range: 'bytes=0-0' }, range: [0, 0], maxTime: 60 });
    const cr2 = r2.headers['content-range'];
    if (cr2) size = parseInt(cr2.split('/').pop(), 10);
  }
  const okStatus = r.status >= 200 && r.status < 400;
  const okSize = !expectBytes || !size || size === expectBytes;
  return { ok: okStatus && okSize, status: r.status, size };
}

async function fetchTo(urls, dest, expectBytes, expectMd5, label) {
  mkdirSync(dirname(dest), { recursive: true });
  if (existsSync(dest) && !FORCE) {
    const cur = readFileSync(dest);
    const h = md5(cur);
    if (h === expectMd5) {
      record(label, 'SKIP', `${human(cur.length)} md5=${h} (已存在且一致)`);
      return true;
    }
    record(label, 'GET', `已存在但 md5 不符(${h})，重下`);
  }
  let lastErr = null;
  for (const url of urls) {
    try {
      const hd = await headVerify(url, expectBytes);
      if (!hd.ok) {
        lastErr = new Error(`HEAD ${url} -> HTTP ${hd.status} size=${hd.size}`);
        console.log(`[warn] ${label}: ${lastErr.message}（换下一个源）`);
        continue;
      }
      const r = await httpRequest(url, { maxTime: 300 });
      if (r.status < 200 || r.status >= 300) throw new Error(`GET ${url} -> HTTP ${r.status}`);
      if (expectBytes && r.body.length !== expectBytes) {
        throw new Error(`GET ${url} 大小 ${r.body.length} != 期望 ${expectBytes}`);
      }
      const h = md5(r.body);
      if (h !== expectMd5) throw new Error(`GET ${url} md5 ${h} != 期望 ${expectMd5}`);
      const tmp = dest + '.part';
      writeFileSync(tmp, r.body);
      renameSync(tmp, dest);
      record(label, 'OK', `${human(r.body.length)} md5=${h}  (${url.replace(/^https?:\/\//, '').slice(0, 60)}…)`);
      return true;
    } catch (e) {
      lastErr = e;
      console.log(`[warn] ${label}: ${e.message}（换下一个源）`);
    }
  }
  record(label, 'FAIL', lastErr ? lastErr.message : 'all sources failed');
  return false;
}

async function fetchMocapEntries() {
  const destDir = join(RAW, 'mocap');
  mkdirSync(destDir, { recursive: true });
  const todo = SOURCES.mocap.entries.filter((e) => {
    const dest = join(destDir, e.file);
    return FORCE || !(existsSync(dest) && md5(readFileSync(dest)) === e.md5);
  });
  if (!todo.length) {
    for (const e of SOURCES.mocap.entries) record(e.name, 'SKIP', `${human(statSync(join(destDir, e.file)).size)} md5=${e.md5} (已存在且一致)`);
    return true;
  }
  let lastErr = null;
  for (const url of SOURCES.mocap.zip) {
    try {
      const zf = new HttpRangeFile(url);
      const size = await zf.open();
      if (SOURCES.mocap.zipBytes && size !== SOURCES.mocap.zipBytes) {
        console.log(`[warn] zip 大小 ${size} != 记录 ${SOURCES.mocap.zipBytes}（继续，按 entry md5 校验）`);
      }
      const { entries, zip64 } = await readCentralDirectory(zf);
      console.log(`[info] 远端 zip ${human(size)}（zip64=${zip64}），central directory ${entries.length} entries，按 Range 只抽需要的 ${todo.length} 个`);
      for (const e of todo) {
        const found = entries.find((x) => x.name === e.name);
        if (!found) throw new Error(`zip 里找不到 ${e.name}`);
        const data = await extractEntry(zf, found);
        const h = md5(data);
        if (h !== e.md5) throw new Error(`${e.name} md5 ${h} != 期望 ${e.md5}`);
        if (data.length !== e.bytes) throw new Error(`${e.name} 大小 ${data.length} != 期望 ${e.bytes}`);
        writeFileSync(join(destDir, e.file), data);
        record(e.name, 'OK', `${human(data.length)} md5=${h}  [${e.desc}] 只花了 Range 读到的字节`);
      }
      return true;
    } catch (err) {
      lastErr = err;
      console.log(`[warn] zip ${url}: ${err.message}`);
    }
  }
  record('mocap/02_0x.bvh', 'FAIL', lastErr ? lastErr.message : 'all zip mirrors failed');
  return false;
}

async function main() {
  console.log(`[fetch] node ${process.version}; HTTP backend: ${curlBinary() ? 'curl' : 'fetch'}`);
  if (CHECK_ONLY) console.log('[fetch] --check：只校验，不下载');

  for (const c of SOURCES.characters) {
    const dest = join(RAW, 'characters', c.file);
    if (CHECK_ONLY) {
      if (!existsSync(dest)) { record(c.file, 'FAIL', '缺失'); continue; }
      const h = md5(readFileSync(dest));
      record(c.file, h === c.md5 ? 'SKIP' : 'FAIL', `${human(statSync(dest).size)} md5=${h}${h === c.md5 ? '' : ' != ' + c.md5}`);
    } else {
      await fetchTo(c.urls, dest, c.bytes, c.md5, `characters/${c.file}`);
    }
  }

  // BVH：Range 抽取
  const destDir = join(RAW, 'mocap');
  mkdirSync(destDir, { recursive: true });
  if (CHECK_ONLY) {
    for (const e of SOURCES.mocap.entries) {
      const dest = join(destDir, e.file);
      if (!existsSync(dest)) { record(e.name, 'FAIL', '缺失'); continue; }
      const h = md5(readFileSync(dest));
      record(e.name, h === e.md5 ? 'SKIP' : 'FAIL', `${human(statSync(dest).size)} md5=${h}${h === e.md5 ? '' : ' != ' + e.md5}`);
    }
  } else {
    await fetchMocapEntries();
  }

  // 时基证据：CMU 官方 AMC（失败不致命，只警告）
  const amcDest = join(destDir, SOURCES.timebase.file);
  if (!CHECK_ONLY) {
    try {
      await fetchTo(SOURCES.timebase.urls, amcDest, SOURCES.timebase.bytes, SOURCES.timebase.md5, `mocap/${SOURCES.timebase.file}`);
    } catch (e) {
      record(`mocap/${SOURCES.timebase.file}`, 'FAIL', e.message);
    }
  } else if (existsSync(amcDest)) {
    record(`mocap/${SOURCES.timebase.file}`, 'SKIP', `${human(statSync(amcDest).size)} md5=${md5(readFileSync(amcDest))}`);
  }

  const ok = failures === 0;
  console.log('');
  console.log(`[fetch] ${ok ? 'ALL GREEN' : 'FAILURES: ' + failures}  (${results.length} items, ` +
    `${results.filter((r) => r.status === 'SKIP').length} skipped, ` +
    `${results.filter((r) => r.status === 'OK').length} downloaded)`);
  return ok ? 0 : 1;
}

if (process.argv[1] && /fetch_assets\.mjs$/.test(process.argv[1])) {
  main().then((code) => process.exit(code)).catch((e) => {
    console.error('[fetch] FATAL', e);
    process.exit(1);
  });
}
