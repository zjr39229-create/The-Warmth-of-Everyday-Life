// 结构门禁 ③：构建指纹（纯 node，无浏览器）
//
// 契约（ACT1-REWRITE-CONTRACTS §12-③ / recon 05 §6.1）：
//   · canonical scenes/act1-phone/act1-scene/index.html 是唯一交付产物（Lead 原地构建，路径/文件名不变）
//   · 报告必须带 md5/size/mtime；且 **mtime 必须晚于所有 src 源文件**（否则 canonical 是旧构建，
//     只读门禁/fullflow 测的就不是当前源码）
//
// 判据：
//   ① canonical 存在、符合当前页面模板、包含可解析的经典内联脚本
//   ② md5 是 32 位大写十六进制
//   ③ canonical.mtime >= max(src/** mtime)，且 >= build.mjs mtime
//   ④ 记录与回滚基线 md5 的差异（changedSinceBaseline），供"旧 vs 新"报告引用
//
// 输出：##RESULT##{name,kind,pass,status,checks,numbers,notes}
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Script } from 'node:vm';
import { resultFromChecks, emitResult, writeJson, rel, REPO_ROOT, SCENE_ROOT } from '../../_browser.mjs';

const NAME = 'struct-build-fingerprint';
const CANONICAL = path.join(SCENE_ROOT, 'index.html');
const BUILD_SCRIPT = path.join(SCENE_ROOT, 'build.mjs');
const TEMPLATE = path.join(SCENE_ROOT, 'src', 'page.html');
const BASELINE_MD5 = '348104F4A01235989AC4BD5B62A147DB';

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const f = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === 'node_modules' || e.name === '.tmp') continue;
      walk(f, out);
    } else if (e.isFile()) out.push(f);
  }
  return out;
}

const checks = [];
const check = (ok, label, detail = '') => { checks.push({ ok: !!ok, label, detail }); console.log(`  ${ok ? '✓' : '✗'} ${label}${detail ? '  (' + detail + ')' : ''}`); };
const numbers = {};
const notes = [];
let pending = null;

if (!fs.existsSync(CANONICAL)) {
  pending = 'canonical index.html 不存在（Lead 尚未构建）';
  check(false, 'canonical 存在', CANONICAL);
} else {
  const st = fs.statSync(CANONICAL);
  const bytes = fs.readFileSync(CANONICAL);
  const md5 = crypto.createHash('md5').update(bytes).digest('hex').toUpperCase();
  numbers.file = 'scenes/act1-phone/act1-scene/index.html';
  numbers.size = st.size;
  numbers.sizeMB = +(st.size / 1024 / 1024).toFixed(2);
  numbers.mtime = st.mtime.toISOString();
  numbers.mtimeMs = st.mtimeMs;
  numbers.md5 = md5;
  numbers.baselineMd5 = BASELINE_MD5;
  numbers.changedSinceBaseline = md5 !== BASELINE_MD5;

  const html = bytes.toString('utf8').replace(/\r\n/g, '\n');
  const [head, tail] = fs.readFileSync(TEMPLATE, 'utf8').replace(/\r\n/g, '\n').split('<!--__BUNDLE__-->');
  const prefix = `${head}<script>\n`;
  const suffix = `\n</script>${tail}`;
  const matches = tail !== undefined && html.startsWith(prefix) && html.endsWith(suffix);
  check(matches, 'canonical 与模板一致且脚本内联', `${numbers.sizeMB} MiB`);
  if (matches) {
    const script = html.slice(prefix.length, -suffix.length).trim();
    try {
      new Script(script, { filename: CANONICAL });
      check(script.length > 0, '经典内联脚本非空且可解析');
    } catch (error) {
      check(false, '经典内联脚本非空且可解析', error.message);
    }
  }
  check(/^[A-F0-9]{32}$/.test(md5), 'md5 格式（32 位大写）', md5.slice(0, 8) + '…');

  // 源码时间戳：src/**（含 page.html）+ build.mjs
  const srcFiles = walk(path.join(SCENE_ROOT, 'src'));
  let newest = null;
  for (const f of srcFiles) {
    const m = fs.statSync(f).mtimeMs;
    if (!newest || m > newest.mtimeMs) newest = { file: rel(f), mtimeMs: m };
  }
  if (fs.existsSync(BUILD_SCRIPT)) {
    const m = fs.statSync(BUILD_SCRIPT).mtimeMs;
    if (!newest || m > newest.mtimeMs) newest = { file: rel(BUILD_SCRIPT), mtimeMs: m };
  }
  numbers.srcFiles = srcFiles.length;
  numbers.newestSrc = newest ? newest.file : null;
  numbers.newestSrcMtime = newest ? new Date(newest.mtimeMs).toISOString() : null;
  numbers.lagSec = newest ? +((st.mtimeMs - newest.mtimeMs) / 1000).toFixed(1) : null;

  if (newest) {
    const fresh = st.mtimeMs >= newest.mtimeMs;
    // 同一秒内构建也算通过（文件系统时间分辨率）
    check(fresh, 'canonical mtime 晚于所有 src（构建是最新的）',
      `lag=${numbers.lagSec >= 0 ? '+' : ''}${numbers.lagSec}s / 最新源=${newest.file}`);
    if (!fresh) {
      const stale = srcFiles.filter((f) => fs.statSync(f).mtimeMs > st.mtimeMs)
        .map((f) => rel(f)).slice(0, 8);
      numbers.staleSrcCount = srcFiles.filter((f) => fs.statSync(f).mtimeMs > st.mtimeMs).length;
      numbers.staleSrcSample = stale;
      notes.push(`canonical 落后 ${numbers.staleSrcCount} 个源文件（例：${stale.join(', ')}）——需要 Lead 用 node build.mjs 原地重建后再跑只读门禁`);
    }
  } else {
    check(false, '找到 src 源文件（mtime 对比基准）');
  }
  notes.push(numbers.changedSinceBaseline
    ? `canonical 已偏离回滚基线 md5（新=${md5}，旧=${BASELINE_MD5}）`
    : 'canonical 仍是回滚基线构建（旧实现）');
}

const result = resultFromChecks({ name: NAME, kind: 'node', checks, numbers, evidence: [], notes, pending });
try { writeJson(path.join(process.env.ACT1_EVIDENCE_DIR || path.join(REPO_ROOT, '_work/act1-rework/verify/tmp'), NAME + '.json'), result); } catch (_) {}
emitResult(result);
process.exit(result.pass ? 0 : 1);
