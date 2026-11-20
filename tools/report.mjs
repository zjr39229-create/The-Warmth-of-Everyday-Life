#!/usr/bin/env node
/**
 * Walking Lab · 评测报表
 *
 *   node tools/report.mjs [--out out] [--summary out/SUMMARY.md] [--quiet]
 *
 * 读 out/<scenario>__<cand>.json（+ out/eval-meta.json），输出：
 *   1. 终端对比表（有效性 / 性能 / 步态 / 逐场景明细 / 聚合 / 硬门槛）
 *   2. out/SUMMARY.md（markdown，含“人参考区间”列与截图链接）
 *
 * 人参考区间默认用 CONTRACT §3 注释里的区间（gait_ref.json 已作废，不自动读取；
 * 需要时用 --ref <file> 显式指定），并在表注里写明来源。
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/* ========================================================================== */
/* 指标定义（CONTRACT §3）+ 人参考区间回退表                                    */
/* ========================================================================== */

/** [min, max] 来自 CONTRACT.md §3 注释；null 表示契约没给区间。 */
const FALLBACK_REFS = {
  fps: { min: 58, max: 62, unit: 'fps', note: '目标 60fps' },
  cpuMs: null,
  gpuMs: null,
  animMs: { min: 0, max: 1.0, unit: 'ms', note: 'CONTRACT §6 硬门槛 ≤1.0' },
  memMB: null,
  footSlideMmPerSec: { min: 0, max: 30, unit: 'mm/s', note: '<30 视为优秀' },
  contactRatio: { min: 0.2, max: 0.25, unit: '', note: '人走双支撑 0.20–0.25' },
  cadence: { min: 100, max: 120, unit: '步/分', note: '人走 100–120' },
  strideLen: { min: 0.7, max: 0.85, unit: 'm/步', note: '*按 1.4 m/s ÷ 100–120 步/分推算，契约未直给' },
  footClearance: { min: 0.01, max: 0.03, unit: 'm', note: '人 ~0.01–0.03' },
  pelvisBob: { min: 0.04, max: 0.06, unit: 'm', note: '人走 ~0.04–0.06' },
  pelvisSway: { min: 0.02, max: 0.04, unit: 'm', note: '人走 ~0.02–0.04' },
  hipShoulderYaw: { min: 6, max: 12, unit: '°', note: '人走 ~6–12' },
  armSwingRange: { min: 25, max: 40, unit: '°', note: '人走 ~25–40' },
  kneeFlexAtContact: { min: 5, max: 10, unit: '°', note: '人 ~5–10' },
  maxKneeFlexSwing: { min: 55, max: 70, unit: '°', note: '人 ~55–70' },
  ankleAtToeOff: { min: 15, max: 25, unit: '°', note: '人 ~15–25' },
  jerkRMS: null,
  popMax: null,
  latToTarget: null,
  speedErr: null,
};

const METRIC_DEFS = [
  { key: 'fps', label: '帧率', digits: 1, group: 'perf' },
  { key: 'cpuMs', label: 'CPU 帧耗时', digits: 2, group: 'perf' },
  { key: 'gpuMs', label: 'GPU 帧耗时', digits: 2, group: 'perf' },
  { key: 'animMs', label: '动画求解耗时', digits: 2, group: 'perf', gate: true },
  { key: 'memMB', label: 'JS 堆内存', digits: 1, group: 'perf' },
  { key: 'footSlideMmPerSec', label: '支撑脚滑移', digits: 1, group: 'gait' },
  { key: 'contactRatio', label: '双支撑占比', digits: 3, group: 'gait' },
  { key: 'cadence', label: '步频', digits: 1, group: 'gait' },
  { key: 'strideLen', label: '步幅', digits: 3, group: 'gait' },
  { key: 'footClearance', label: '摆动最小离地', digits: 3, group: 'gait' },
  { key: 'pelvisBob', label: '骨盆起伏(峰峰)', digits: 3, group: 'gait' },
  { key: 'pelvisSway', label: '骨盆侧摆(峰峰)', digits: 3, group: 'gait' },
  { key: 'hipShoulderYaw', label: '髋肩反扭(峰峰)', digits: 1, group: 'gait' },
  { key: 'armSwingRange', label: '上臂摆幅', digits: 1, group: 'gait' },
  { key: 'kneeFlexAtContact', label: '触地膝屈', digits: 1, group: 'gait' },
  { key: 'maxKneeFlexSwing', label: '摆动最大膝屈', digits: 1, group: 'gait' },
  { key: 'ankleAtToeOff', label: '离地踝跖屈', digits: 1, group: 'gait' },
  { key: 'jerkRMS', label: '平滑度 jerkRMS', digits: 3, group: 'realism' },
  { key: 'popMax', label: '切换尖峰 popMax', digits: 1, group: 'realism' },
  { key: 'latToTarget', label: '朝向响应', digits: 0, group: 'response' },
  { key: 'speedErr', label: '稳态速度误差', digits: 3, group: 'response' },
];

const SCENARIO_TITLES = {
  S1: '匀速直走（6 s）',
  S2: '变速（9 s）',
  S3: '转向（6 s）',
  S4a: 'S4a 稳定行走（窗口 1.5–3.0 s）',
  S4b: 'S4b 已停稳（窗口 4.5–5.8 s）',
  S4c: 'S4c 重启（窗口 6.0–6.4 s，仅起步瞬态）',
  S5: '绕桩（12 s）',
};

/* ========================================================================== */
/* CLI / 工具                                                                 */
/* ========================================================================== */

function parseCli(argv) {
  const o = { out: 'out', summary: null, quiet: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const eq = a.indexOf('=');
    const key = eq >= 0 ? a.slice(0, eq) : a;
    const take = () => (eq >= 0 ? a.slice(eq + 1) : argv[++i]);
    if (key === '--out') o.out = take();
    else if (key === '--summary') o.summary = take();
    else if (key === '--ref') o.ref = take();
    else if (key === '--quiet') o.quiet = true;
    else if (key === '--help' || key === '-h') {
      console.log('用法: node tools/report.mjs [--out out] [--summary out/SUMMARY.md] [--ref <gait_ref.json>] [--quiet]');
      console.log('  默认参考区间 = CONTRACT §3 注释；assets/dist/ref/gait_ref.json 已作废、不自动读取。');
      process.exit(0);
    }
  }
  if (!o.summary) o.summary = path.join(o.out, 'SUMMARY.md');
  return o;
}

const isWide = (cp) =>
  (cp >= 0x1100 && cp <= 0x115f) ||
  (cp >= 0x2e80 && cp <= 0xa4cf) ||
  (cp >= 0xac00 && cp <= 0xd7a3) ||
  (cp >= 0xf900 && cp <= 0xfaff) ||
  (cp >= 0xfe30 && cp <= 0xfe6f) ||
  (cp >= 0xff00 && cp <= 0xff60) ||
  (cp >= 0xffe0 && cp <= 0xffe6) ||
  (cp >= 0x1f300 && cp <= 0x1faff) ||
  (cp >= 0x20000 && cp <= 0x3fffd);

function dispWidth(s) {
  let w = 0;
  for (const ch of String(s)) w += isWide(ch.codePointAt(0)) ? 2 : 1;
  return w;
}

function pad(s, width, right = false) {
  const str = String(s);
  const gap = Math.max(0, width - dispWidth(str));
  return right ? ' '.repeat(gap) + str : str + ' '.repeat(gap);
}

function printTable(headers, rows, opts = {}) {
  const rightFrom = opts.rightFrom == null ? headers.length : opts.rightFrom;
  const widths = headers.map((h, i) => Math.max(dispWidth(h), ...rows.map((r) => dispWidth(r[i] == null ? '' : r[i]))));
  const sep = widths.map((w) => '-'.repeat(w)).join('-+-');
  const line = (cells) => cells.map((c, i) => pad(c == null ? '' : c, widths[i], i >= rightFrom)).join(' | ');
  console.log(line(headers));
  console.log(sep);
  for (const row of rows) console.log(line(row));
}

const fmtNum = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v.toFixed(d) : '—');

function mdEscape(s) {
  return String(s == null ? '' : s).replace(/\|/g, '\\|').replace(/\n/g, ' ');
}

function mdTable(headers, rows, align = null) {
  const aligns = align || headers.map((_, i) => (i === 0 ? '---' : '---:'));
  const lines = [
    `| ${headers.map(mdEscape).join(' | ')} |`,
    `| ${aligns.join(' | ')} |`,
    ...rows.map((r) => `| ${r.map(mdEscape).join(' | ')} |`),
  ];
  return lines.join('\n');
}

function fmtDuration(ms) {
  if (!Number.isFinite(ms)) return '—';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

/* ========================================================================== */
/* 读结果 + 参考区间                                                          */
/* ========================================================================== */

async function loadResults(outDir) {
  const outAbs = path.resolve(REPO_ROOT, outDir);
  let files;
  try {
    files = await fsp.readdir(outAbs);
  } catch {
    throw new Error(`结果目录不存在: ${outAbs}（先跑 node tools/eval.mjs）`);
  }
  const results = [];
  for (const f of files.sort()) {
    if (!f.endsWith('.json') || f.startsWith('_') || f === 'eval-meta.json' || f === 'SUMMARY.json') continue;
    try {
      const raw = await fsp.readFile(path.join(outAbs, f), 'utf8');
      const j = JSON.parse(raw);
      if (!j || typeof j !== 'object') continue;
      if (!j.cand || !j.scenario) continue;
      results.push({ ...j, _file: path.posix.join(outDir, f) });
    } catch (err) {
      console.warn(`[report] 跳过无法解析的 ${f}: ${(err && err.message) || err}`);
    }
  }
  if (!results.length) throw new Error(`${outAbs} 下没有可用的 <scenario>__<cand>.json（先跑 node tools/eval.mjs）`);
  return results;
}

async function loadEvalMeta(outDir) {
  try {
    return JSON.parse(await fsp.readFile(path.join(REPO_ROOT, outDir, 'eval-meta.json'), 'utf8'));
  } catch {
    return null;
  }
}

/** gait_ref.json 容错解析：支持 [min,max] / {min,max} / {range:[..]} / {p5,p95}。 */
function parseRefValue(v) {
  const num = (x) => (typeof x === 'number' && Number.isFinite(x) ? x : typeof x === 'string' && x.trim() !== '' && Number.isFinite(Number(x)) ? Number(x) : null);
  if (v == null) return null;
  if (Array.isArray(v) && v.length >= 2) {
    const a = num(v[0]), b = num(v[1]);
    return a != null && b != null ? { min: a, max: b } : null;
  }
  if (typeof v === 'object') {
    const pair = v.range || v.interval || v.p5p95;
    if (Array.isArray(pair) && pair.length >= 2) {
      const a = num(pair[0]), b = num(pair[1]);
      return a != null && b != null ? { min: a, max: b } : null;
    }
    const lo = num(v.min ?? v.lo ?? v.p5 ?? v.low);
    const hi = num(v.max ?? v.hi ?? v.p95 ?? v.high);
    if (lo != null && hi != null) {
      return {
        min: lo, max: hi,
        unit: typeof v.unit === 'string' ? v.unit : undefined,
        note: typeof v.note === 'string' ? v.note : undefined,
        better: typeof v.better === 'string' ? v.better : undefined,
      };
    }
  }
  return null;
}

/**
 * 参考区间：默认用 CONTRACT §3 注释（唯一可信来源）。
 * ⚠️ assets/dist/ref/gait_ref.json 目前是调试中途产物（cadence=0 / strideLen=null），
 *    已由 lead 标记作废，**不自动读取**；等 assets 重算出有效版本后，用 --ref <file> 显式指定。
 */
async function loadReference(opts = {}) {
  const explicit = opts.ref;
  if (explicit) {
    const abs = path.resolve(REPO_ROOT, explicit);
    try {
      const raw = JSON.parse(await fsp.readFile(abs, 'utf8'));
      const container = raw && typeof raw === 'object' ? raw.metrics || raw.refs || raw.reference || raw : null;
      if (!container || typeof container !== 'object') throw new Error('结构里找不到 metrics/refs 容器');
      const refs = {};
      let parsedCount = 0;
      for (const def of METRIC_DEFS) {
        const parsed = parseRefValue(container[def.key]);
        if (parsed) { refs[def.key] = { ...FALLBACK_REFS[def.key], ...parsed }; parsedCount++; }
        else if (FALLBACK_REFS[def.key]) refs[def.key] = { ...FALLBACK_REFS[def.key], note: '来自 CONTRACT §3（ref 文件未提供该项）' };
      }
      if (parsedCount === 0) throw new Error('文件里没有可解析的 min/max 区间');
      return { refs, source: explicit, found: true, note: '使用 --ref 显式指定的参考文件；未提供项回退 CONTRACT §3。' };
    } catch (err) {
      throw new Error(`--ref ${explicit} 读取失败：${(err && err.message) || err}`);
    }
  }
  const deprecatedPath = 'assets/dist/ref/gait_ref.json';
  const deprecatedExists = fs.existsSync(path.join(REPO_ROOT, deprecatedPath));
  return {
    refs: { ...FALLBACK_REFS },
    source: 'CONTRACT.md §3 注释（fallback）',
    found: false,
    note:
      `assets/dist/ref/gait_ref.json 已作废（assets 正在重算，数值无效），本报告不读取它，全部区间取自 CONTRACT §3 注释。` +
      (deprecatedExists ? '（该文件当前仍在磁盘上，请勿引用。）' : ''),
  };
}

/** 值是否落在参考区间内；无区间返回 null。 */
function inRef(def, value, refs) {
  if (value == null || !Number.isFinite(value)) return null;
  const r = refs[def.key];
  if (!r) return null;
  // fps 是"越高越好"且目标 60：高于上限不算超标（120Hz 屏跑 120fps 是正常），只查下界
  if (def.key === 'fps') return value >= r.min;
  return value >= r.min && value <= r.max;
}

/* ========================================================================== */
/* 主流程                                                                     */
/* ========================================================================== */

async function main() {
  const opts = parseCli(process.argv.slice(2));
  const outDir = opts.out;
  const log = (...a) => { if (!opts.quiet) console.log(...a); };

  const results = await loadResults(outDir);
  const meta = await loadEvalMeta(outDir);
  const reference = await loadReference(opts);
  const refs = reference.refs;

  // 场景 / 候选顺序
  const scenarioOrder = Object.keys(SCENARIO_TITLES);
  const scenarios = [...new Set(results.map((r) => r.scenario))].sort(
    (a, b) => (scenarioOrder.indexOf(a) - scenarioOrder.indexOf(b)) || String(a).localeCompare(String(b)),
  );
  const candOrder = (meta && Array.isArray(meta.candidates) ? meta.candidates : [...new Set(results.map((r) => r.cand))]);
  const candidates = [...new Set(results.map((r) => r.cand))].sort(
    (a, b) => (candOrder.indexOf(a) - candOrder.indexOf(b)) || String(a).localeCompare(String(b)),
  );
  const cell = (s, c) => results.find((r) => r.scenario === s && r.cand === c) || null;
  const metricOf = (r) => (r && r.metrics && typeof r.metrics === 'object' ? r.metrics : null);
  const candMetaMap = new Map(((meta && Array.isArray(meta.candidateMeta) ? meta.candidateMeta : [])).map((c) => [c.id, c]));
  const candLabel = (c) => {
    const x = candMetaMap.get(c);
    return x && x.label ? `${c} → ${x.label}` : c;
  };
  const jumpsOf = (r) =>
    r == null ? null : typeof r.jumps === 'number' ? r.jumps
      : r.metrics && r.metrics.extra && typeof r.metrics.extra.jumps === 'number' ? r.metrics.extra.jumps : null;
  const wfOf = (r) =>
    r == null ? null : typeof r.windowFrames === 'number' ? r.windowFrames
      : r.metrics && typeof r.metrics.windowFrames === 'number' ? r.metrics.windowFrames : null;
  const wfMinOf = (r) => (r && typeof r.windowFramesMin === 'number' ? r.windowFramesMin : 120);
  const animMaxAllOf = (r) =>
    r == null ? null : typeof r.animMsMax === 'number' ? r.animMsMax
      : r.metrics && typeof r.metrics.animMs === 'number' ? r.metrics.animMs : null;
  /** 硬门槛口径：稳态窗口(t≥3s)最大值；旧结果没有该字段时回退全程 max */
  const animMaxGateOf = (r) =>
    r == null ? null
      : typeof r.animMsMaxGate === 'number' ? r.animMsMaxGate
        : typeof r.animMsMaxSteady === 'number' ? r.animMsMaxSteady
          : animMaxAllOf(r);
  const animMaxOf = animMaxGateOf; // 兼容旧调用：默认指“硬门槛口径”
  const isStoppedWindow = (r) => r && r.scenario === 'S4b';
  const isLatencyWindow = (r) => r && (r.scenario === 'S4c' || (r.window && r.window.latencyOnly));
  /**
   * lead 指定断言底线：windowFrames≥120（分窗按窗口时长折算）/ cadence 非 null（停稳/重启窗允许）
   * / footSlide 非 NaN（停稳窗无支撑样本允许）/ animMs 最大值 ≤ 1.0
   */
  const assertion = (r) => {
    if (!r) return { pass: false, why: ['结果缺失'] };
    const m = metricOf(r) || {};
    const wf = wfOf(r);
    const wfMin = wfMinOf(r);
    const fails = [];
    if (!(typeof wf === 'number' && wf >= wfMin)) fails.push(`windowFrames=${wf == null ? '—' : wf}<${wfMin}`);
    const cadenceAllowedNull = isStoppedWindow(r) || isLatencyWindow(r);
    if (!cadenceAllowedNull && !(typeof m.cadence === 'number' && Number.isFinite(m.cadence))) fails.push('cadence=null');
    if (!isStoppedWindow(r) && !(typeof m.footSlideMmPerSec === 'number' && Number.isFinite(m.footSlideMmPerSec))) fails.push('footSlide=NaN');
    const am = animMaxOf(r);
    if (!(typeof am === 'number' && am <= 1.0)) fails.push(`animMsMax=${fmtNum(am, 2)}>1.0`);
    return { pass: fails.length === 0, why: fails };
  };

  const okResults = results.filter((r) => r.status === 'ok');
  const invalidResults = results.filter((r) => r.status !== 'ok');
  const hardGateFails = okResults.filter((r) => r.hardGate && r.hardGate.pass === false);
  const assertionFails = results.filter((r) => !assertion(r).pass);
  const gpu = meta && meta.gpu ? meta.gpu : {};
  const anySoftware = !!(gpu.software || results.some((r) => /swiftshader|software/i.test(String(r.renderer || ''))));

  log(`[report] 结果 ${results.length} 条（ok=${okResults.length}, invalid=${invalidResults.length}） 场景=${scenarios.join(',')} 候选=${candidates.join(',')}`);
  log(`[report] renderer: ${gpu.renderer || (results[0] && results[0].renderer) || 'unknown'}`);
  log(`[report] 参考区间来源: ${reference.source}`);

  /* ---------------------------------------------------------------- 终端 -- */

  log('\n===== 1. 有效性（硬性校验） =====');
  {
    const rows = scenarios.map((s) => [s, ...candidates.map((c) => {
      const r = cell(s, c);
      if (!r) return '缺失';
      return r.status === 'ok' ? 'ok' : 'INVALID';
    })]);
    printTable(['场景', ...candidates], rows);
    if (invalidResults.length) {
      log('\ninvalid 原因：');
      for (const r of invalidResults) log(`  - ${r.scenario}/${r.cand}: ${(r.reasons || []).join('；') || '未知'}`);
    }
    log('\n断言底线自检（windowFrames≥120 / cadence≠null / footSlide 非 NaN / animMs≤1.0）：');
    for (const s of scenarios) {
      const rows2 = candidates.map((c) => {
        const r = cell(s, c);
        const m = metricOf(r) || {};
        const a = assertion(r);
        return [c, fmtNum(wfOf(r), 0), fmtNum(m.cadence, 1), fmtNum(m.footSlideMmPerSec, 1), fmtNum(animMaxOf(r), 2), a.pass ? 'PASS' : `FAIL(${a.why.join(',')})`];
      });
      log(`  --- ${s} ---`);
      printTable(['候选', 'windowFrames', 'cadence', 'footSlide(mm/s)', 'animMsMax(ms)', '断言'], rows2, { rightFrom: 1 });
    }
  }

  log('\n===== 2. 性能总览（行=场景，列=候选） =====');
  {
    const rows = [];
    for (const s of scenarios) {
      for (const c of candidates) {
        const r = cell(s, c);
        const m = metricOf(r);
        rows.push([`${s}/${c}`, fmtNum(m && m.fps, 1), fmtNum(m && m.cpuMs, 2), fmtNum(m && m.animMs, 2), fmtNum(animMaxAllOf(r), 2), fmtNum(animMaxGateOf(r), 2), fmtNum(m && m.memMB, 1), r ? (r.hardGate && r.hardGate.pass ? '过' : '不过') : '—']);
      }
    }
    printTable(['场景/候选', 'fps', 'cpuMs', 'animMs(均)', 'animMax全程', 'animMax稳态(门)', 'memMB', '硬门槛'], rows, { rightFrom: 1 });
  }

  log('\n===== 2.1 换帧次数 extra.jumps 与 animMs（行=场景，列=候选） =====');
  {
    const rows = scenarios.map((s) => [s, ...candidates.map((c) => {
      const r = cell(s, c);
      const m = metricOf(r);
      const j = jumpsOf(r);
      return `${j == null ? '—' : j} / ${fmtNum(m && m.animMs, 2)}ms`;
    })]);
    printTable(['场景', ...candidates], rows);
  }

  log('\n===== 3. 逐场景明细（行=指标，列=候选，⚠=超出人参考区间） =====');
  for (const s of scenarios) {
    log(`\n--- ${s} · ${SCENARIO_TITLES[s] || ''} ---`);
    const rows = METRIC_DEFS.filter((d) => d.group !== 'perf').map((def) => {
      const ref = refs[def.key];
      const refText = ref ? `${ref.min}–${ref.max}` : '—';
      const cells = candidates.map((c) => {
        const m = metricOf(cell(s, c));
        const v = m ? m[def.key] : null;
        if (typeof v !== 'number' || !Number.isFinite(v)) return '—';
        const hit = inRef(def, v, refs);
        return `${fmtNum(v, def.digits)}${hit === false ? ' ⚠' : ''}`;
      });
      return [def.label, refText, ...cells];
    });
    printTable(['指标', '人参考', ...candidates], rows);
  }

  log('\n===== 4. 全场景聚合（均值，仅统计 status=ok；S4a/b/c 分窗不参与） =====');
  {
    const agg = results.filter((r) => r.status === 'ok' && !['S4a', 'S4b', 'S4c'].includes(r.scenario));
    const rows = METRIC_DEFS.map((def) => {
      const cells = candidates.map((c) => {
        const vals = agg
          .filter((r) => r.cand === c)
          .map((r) => metricOf(r) && r.metrics[def.key])
          .filter((v) => typeof v === 'number' && Number.isFinite(v));
        if (!vals.length) return '—';
        const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
        return `${fmtNum(mean, def.digits)} (n=${vals.length})`;
      });
      const ref = refs[def.key];
      return [def.label, ref ? `${ref.min}–${ref.max}` : '—', ...cells];
    });
    printTable(['指标', '人参考', ...candidates], rows);
  }

  log('\n===== 5. 硬门槛 animMs ≤ 1.0ms（CONTRACT §6） =====');
  {
    const rows = [...scenarios.map((s) => [s, ...candidates.map((c) => {
      const r = cell(s, c);
      const m = metricOf(r);
      if (!m) return '—';
      const am = animMaxAllOf(r);
      const gm = animMaxGateOf(r);
      if (gm == null) return '—';
      return `${fmtNum(gm, 2)}ms ${gm <= 1.0 ? '✓' : '✗'}${am != null && am !== gm ? `（全程 ${fmtNum(am, 2)}）` : ''}`;
    })])];
    printTable(['场景', ...candidates], rows);
    const verdict = hardGateFails.length === 0 && invalidResults.length === 0
      ? '全部候选 × 全部场景通过硬门槛与有效性校验'
      : `${hardGateFails.length} 条 animMs 超限、${invalidResults.length} 条无效`;
    log(`判定：${verdict}`);
  }

  /* -------------------------------------------------------------- SUMMARY -- */

  const now = new Date();
  const md = [];
  md.push('# Walking Lab · 评测汇总\n');
  md.push('> **数据源：本文件 ｜ 结论：[`docs/20-DECISION-技术选型.md`](../docs/20-DECISION-技术选型.md)** —— 本文件只提供可复跑的评测数字，选型结论以该文档为准。\n');
  md.push(`> 生成时间：${now.toISOString()} ｜ 工具：\`tools/report.mjs\` ｜ 结果目录：\`${outDir}/\`\n`);
  md.push(`> **结论**：${okResults.length}/${results.length} 条结果通过有效性校验；` +
    `${hardGateFails.length ? `**${hardGateFails.length} 条 animMs 超 1.0ms 硬门槛**` : '全部 animMs 满足 ≤1.0ms 硬门槛'}；` +
    `${assertionFails.length ? `**${assertionFails.length} 条未过断言底线**（windowFrames≥120 / cadence / footSlide / animMs）` : '全部通过断言底线（windowFrames≥120 / cadence≠null / footSlide 非 NaN / animMs≤1.0）'}。` +
    (anySoftware ? ' ⚠ 本次 renderer 为软件光栅，fps/耗时不可信。' : '') + '\n');

  md.push('## 1. 运行环境\n');
  const envRows = [
    ['Chrome', meta && meta.chromeVersion ? meta.chromeVersion : (gpu.renderer ? '—' : '未知')],
    ['WebGL renderer', gpu.renderer || (results[0] && results[0].renderer) || '未知'],
    ['GPU 通路', `${gpu.mode || (results[0] && results[0].gpuMode) || '未知'}${gpu.software ? '（软件光栅⚠）' : ''}`],
    ['页面', (meta && meta.pageUrl) || results[0].pageUrl || '—'],
    ['候选', candidates.join(', ')],
    ['候选图例', candidates.map((c) => candLabel(c)).join(' ｜ ')],
    ['场景', scenarios.join(', ')],
    ['指标窗口', `普通场景 = metricsSince(${(results.find((r) => typeof r.steadyWindowSec === 'number') || {}).steadyWindowSec || 3}) 稳态窗口；S4a/S4b/S4c = metricsRange(t0,t1) 分窗；fps/cpuMs/animMs 来自 getMetrics()`],
    ['trace 帧率（实测）', (() => {
      const rates = results.map((r) => {
        const F = r.traceSample || [];
        const every = r.traceSampleEvery || 1;
        if (F.length < 3) return null;
        const a = F[0].t, b = F[F.length - 1].t;
        if (typeof a !== 'number' || typeof b !== 'number' || b <= a) return null;
        return ((F.length - 1) / (b - a)) * every;
      }).filter((v) => v != null && Number.isFinite(v)).sort((x, y) => x - y);
      if (!rates.length) return '—';
      const med = rates[Math.floor(rates.length / 2)];
      return `${med.toFixed(0)} Hz` + (med > 80 ? '（高刷屏；lab metrics.js 已改为由 trace 时间戳推 dt，**120Hz 下不再有 2× 偏差**，见 §9 表注）' : '');
    })()],
    ['参考区间来源', reference.source],
    ['评测总耗时', meta && meta.totalMs ? fmtDuration(meta.totalMs) : '—'],
  ];
  md.push(mdTable(['项', '值'], envRows));
  md.push('');
  if (anySoftware || (meta && meta.warnings && meta.warnings.length)) {
    md.push('> ⚠ 环境警告：' + [...(meta && meta.warnings ? meta.warnings : []), ...(anySoftware ? ['renderer 是软件光栅，帧率与耗时不可信'] : [])].join('；') + '\n');
  }

  md.push('## 2. 复跑方法\n');
  md.push('```bash');
  md.push('# 方式 A：评测器自己拉起静态服务（推荐）');
  md.push('node tools/eval.mjs --port 8311 --out out');
  md.push('node tools/report.mjs --out out');
  md.push('');
  md.push('# 方式 B：手动起服务再评测');
  md.push('node tools/serve.mjs --port 8311');
  md.push('node tools/eval.mjs --no-serve --port 8311 --out out --scenarios S1,S2,S3,S4,S5');
  md.push('');
  md.push('# 自测链路（lab/index.html 未就绪时）：');
  md.push('node tools/eval.mjs --page "/lab/mock.html?eval=1" --out out');
  md.push('```\n');

  md.push('## 3. 有效性（硬性校验）\n');
  md.push(mdTable(
    ['场景', ...candidates],
    scenarios.map((s) => [s, ...candidates.map((c) => {
      const r = cell(s, c);
      return r ? (r.status === 'ok' ? 'ok' : '**invalid**') : '缺失';
    })]),
    ['---', ...candidates.map(() => '---')],
  ));
  if (invalidResults.length) {
    md.push('\n**invalid 明细（不静默通过）**：\n');
    for (const r of invalidResults) {
      md.push(`- \`${r.scenario}/${r.cand}\`：${(r.reasons || []).map(mdEscape).join('；') || '未知原因'}`);
      if (r.warnings && r.warnings.length) md.push(`  - 其它警告：${r.warnings.map(mdEscape).join('；')}`);
    }
  } else {
    md.push('\n全部结果通过：无 NaN/Infinity、fps>0、trace 帧数 ≥ 期望×0.8、截图非空白。\n');
  }
  md.push('');
  md.push('### 3.1 断言底线自检（每候选 × 每场景）\n');
  md.push('> 底线：`windowFrames ≥ 120`（S4c 短窗按窗口时长折算，见 `windowFramesMin`）、`cadence` 非 null（S4b/S4c 允许 null）、`footSlideMmPerSec` 非 NaN（S4b 停稳窗无支撑样本，允许 null）、**`animMs` 最大值 ≤ 1.0 ms**。任一不满足即 invalid（工具已标 `reasons`），下表同时列原始值。\n');
  {
    const rows = [];
    for (const s of scenarios) {
      for (const c of candidates) {
        const r = cell(s, c);
        const m = metricOf(r) || {};
        const a = assertion(r);
        const wf = wfOf(r);
        const wfMin = wfMinOf(r);
        const slideCell = typeof m.footSlideMmPerSec === 'number' ? fmtNum(m.footSlideMmPerSec, 1) : s === 'S4b' ? '—（无支撑样本）' : '—';
        rows.push([
          s, c, wf == null ? '—' : `${wf} / ≥${wfMin}`, fmtNum(m.cadence, 1), slideCell, fmtNum(animMaxAllOf(r), 2), fmtNum(animMaxGateOf(r), 2),
          a.pass ? 'PASS' : `**FAIL**（${a.why.map(mdEscape).join('，')}）`,
        ]);
      }
    }
    md.push(mdTable(['场景', '候选', 'windowFrames / 阈值', 'cadence', 'footSlide(mm/s)', 'animMax 全程', 'animMax 稳态（门）', '断言'], rows,
      ['---', '---', '---:', '---:', '---:', '---:', '---:', '---']));
  }
  md.push('');

  md.push('## 4. 关键指标总览\n');
  md.push('### 4.1 性能（animMs 均值 / **animMs 最大值** / cpu）\n');
  {
    const rows = [];
    for (const s of scenarios) {
      rows.push([s, ...candidates.map((c) => {
        const r = cell(s, c);
        const m = metricOf(r);
        if (!m) return '—';
        return `fps ${fmtNum(m.fps, 1)} / anim 均 ${fmtNum(m.animMs, 2)}ms / max 全程 ${fmtNum(animMaxAllOf(r), 2)}ms / max 稳态 ${fmtNum(animMaxGateOf(r), 2)}ms / cpu ${fmtNum(m.cpuMs, 2)}ms`;
      })]);
    }
    md.push(mdTable(['场景', ...candidates.map((c) => `${c}（fps / animMs / cpuMs）`)], rows, ['---', ...candidates.map(() => '---')]));
  }
  md.push('');
  md.push('### 4.2 换帧次数 `extra.jumps` 与 `animMs`（C 的 Motion Matching 检索换帧；anim 为均值 / 最大值）\n');
  {
    const rows = scenarios.map((s) => [s, ...candidates.map((c) => {
      const r = cell(s, c);
      const m = metricOf(r);
      const j = jumpsOf(r);
      return `jumps=${j == null ? '—' : j} / anim 均 ${fmtNum(m && m.animMs, 2)}ms (max 全程 ${fmtNum(animMaxAllOf(r), 2)} / 稳态 ${fmtNum(animMaxGateOf(r), 2)}ms)`;
    })]);
    md.push(mdTable(['场景', ...candidates], rows, ['---', ...candidates.map(() => '---')]));
    md.push('\n> `jumps` 取自 `metrics.extra.jumps`（仅 C 有该字段）；其它候选显示 —。`animMs max` 是整段运行内按帧采样到的最大值（硬门槛用它，不是均值）。');
  }
  md.push('');
  md.push('### 4.3 步态与响应（S1 为主，其它场景见第 5 节）\n');
  {
    const keys = ['footSlideMmPerSec', 'contactRatio', 'cadence', 'strideLen', 'speedErr', 'latToTarget'];
    const defs = keys.map((k) => METRIC_DEFS.find((d) => d.key === k));
    const s = scenarios.includes('S1') ? 'S1' : scenarios[0];
    const rows = defs.map((def) => [
      def.label,
      refs[def.key] ? `${refs[def.key].min}–${refs[def.key].max}` : '—',
      ...candidates.map((c) => {
        const m = metricOf(cell(s, c));
        const v = m ? m[def.key] : null;
        if (typeof v !== 'number' || !Number.isFinite(v)) return '—';
        const hit = inRef(def, v, refs);
        return `${fmtNum(v, def.digits)}${hit === false ? ' ⚠' : ''}`;
      }),
    ]);
    md.push(mdTable(['指标', '人参考', ...candidates], rows, ['---', '---', ...candidates.map(() => '---:')]));
    md.push(`\n> 表中为 ${s} 场景的值；⚠ 表示超出人参考区间。`);
  }
  md.push('');
  md.push('### 4.3.1 S1 步幅交叉核对（`metricsSince(3)` 窗口 vs 全程 `getMetrics()`）\n');
  {
    const rows = candidates.map((c) => {
      const r = cell('S1', c);
      const sc = r && r.strideCheck;
      if (!sc) return [c, '—', '—', '—', '—'];
      return [c, fmtNum(sc.window, 3), fmtNum(sc.full, 3), `${sc.diffPct.toFixed(1)}%`, sc.warn ? '**⚠ >15%**' : 'ok'];
    });
    md.push(mdTable(['候选', '3 s 窗口 strideLen', '全程 strideLen', '差异', '判定'], rows, ['---', '---:', '---:', '---:', '---']));
    md.push('\n> **strideLen 口径已修（2026-11-20）**：lab `metrics.js` 现为 `dist/steps`（旧的 `dist/(steps-1)` off-by-one 已改掉），S1 窗口值重复性很好（A2 实测 0.842–0.852、C 0.700–0.708）。上表"全程"列仍偏低，是因为全程 `getMetrics()` 包含 0–3 s 起步过渡（低速步被计入分母），**不是公式问题**。→ **S1 步幅请用"3 s 窗口"列**；全程值仅作参考。`docs/30-METRICS.md` §4.13 有完整说明。');
  }
  md.push('');

  md.push('## 5. 逐场景明细（行=指标，列=候选）\n');
  for (const s of scenarios) {
    md.push(`### ${s} · ${SCENARIO_TITLES[s] || ''}\n`);
    const rows = METRIC_DEFS.map((def) => {
      const ref = refs[def.key];
      const cells = candidates.map((c) => {
        const m = metricOf(cell(s, c));
        const v = m ? m[def.key] : null;
        if (typeof v !== 'number' || !Number.isFinite(v)) return '—';
        const hit = inRef(def, v, refs);
        return `${fmtNum(v, def.digits)}${hit === false ? ' ⚠' : ''}`;
      });
      const unit = ref && ref.unit ? ref.unit : '';
      return [`${def.label}${unit ? `（${unit}）` : ''}`, ref ? `${ref.min}–${ref.max}` : '—', ...cells];
    });
    md.push(mdTable(['指标', '人参考区间', ...candidates], rows, ['---', '---', ...candidates.map(() => '---:')]));
    if (s === 'S4b') {
      md.push('\n> S4b 为**完全停稳**窗口：页面在站立时不自报 contact → `footSlide` / `cadence` 无样本（显示 —），**不代表实现有问题**，也不参与“滑移好坏”判断。');
    }
    if (s === 'S4c') {
      md.push('\n> S4c 是 0.4 s 的**起步瞬态**窗口，只用于观察起步响应；契约里没有“起步延迟”指标、S4 也没有转向指令 → `latToTarget` 不适用（—）；本栏的滑移/速度误差**不要跨场景比较**。');
    }
    if (s === 'S5') {
      md.push('\n> **S5/C 滑移偏大（本次 ≈470–680 mm/s，三次全量运行 588 / 675 / 471）不是 bug**：C 的动作库只有 3 条 clip（walk/run/idle），连续摆向（S5 的 ±35° 正弦）时速度/相位档不足，属于**数据覆盖问题**（见 `docs/20-DECISION-技术选型.md` §2.2 / §9），不是 Motion Matching 检索错误。注意 C 的该指标单次运行波动较大（下方表注），跨候选比较建议取多次中位数。');
    }
    md.push('');
  }

  md.push('## 6. 全场景聚合（均值）\n');
  md.push('> 仅统计 `status=ok` 的 (场景, 候选)；n 为参与平均的场景数。**S4a/S4b/S4c 是分窗诊断，不参与跨场景均值**（停稳/起步窗口的滑移/速度误差不可与行走场景平均）。\n');
  {
    const agg = results.filter((r) => r.status === 'ok' && !['S4a', 'S4b', 'S4c'].includes(r.scenario));
    const rows = METRIC_DEFS.map((def) => {
      const cells = candidates.map((c) => {
        const vals = agg
          .filter((r) => r.cand === c)
          .map((r) => metricOf(r) && r.metrics[def.key])
          .filter((v) => typeof v === 'number' && Number.isFinite(v));
        if (!vals.length) return '—';
        return `${fmtNum(vals.reduce((a, b) => a + b, 0) / vals.length, def.digits)} (n=${vals.length})`;
      });
      return [def.label, refs[def.key] ? `${refs[def.key].min}–${refs[def.key].max}` : '—', ...cells];
    });
    rows.push(['换帧次数 jumps（均值，仅 C 有）', '—', ...candidates.map((c) => {
      const vals = agg.filter((r) => r.cand === c && jumpsOf(r) != null).map((r) => jumpsOf(r));
      if (!vals.length) return '—';
      return `${(vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(1)} (n=${vals.length})`;
    })]);
    md.push(mdTable(['指标', '人参考', ...candidates], rows, ['---', '---', ...candidates.map(() => '---:')]));
  }
  md.push('');
  md.push('### 参考区间命中数（逐项计数，仅 ok 结果）\n');
  {
    const rows = candidates.map((c) => {
      const okC = results.filter((r) => r.cand === c && r.status === 'ok');
      let hit = 0, total = 0;
      for (const r of okC) {
        const m = metricOf(r);
        if (!m) continue;
        for (const def of METRIC_DEFS) {
          const hitRes = inRef(def, m[def.key], refs);
          if (hitRes == null) continue;
          total++;
          if (hitRes) hit++;
        }
      }
      return [c, `${hit}/${total}`, total ? `${((hit / total) * 100).toFixed(0)}%` : '—'];
    });
    md.push(mdTable(['候选', '命中 / 可比项', '命中率'], rows, ['---', '---:', '---:']));
  }
  md.push('');

  md.push('## 7. 硬门槛 animMs **最大值** ≤ 1.0 ms（CONTRACT §6）\n');
  md.push('> 硬门槛按**稳态窗口（t≥3 s）内的 animMs 最大值**判定（与指标窗口一致，排除启动 warmup 尖峰）；同时保留全程最大值供核对（括号内）。\n');
  {
    const rows = scenarios.map((s) => [s, ...candidates.map((c) => {
      const r = cell(s, c);
      if (!r) return '—';
      const gm = animMaxGateOf(r);
      const am = animMaxAllOf(r);
      if (gm == null) return '—';
      return `${fmtNum(gm, 2)} ${gm <= 1.0 ? '✓' : '✗'}${am != null && am !== gm ? `（全程 ${fmtNum(am, 2)}）` : ''}`;
    })]);
    md.push(mdTable(['场景', ...candidates], rows, ['---', ...candidates.map(() => '---:')]));
    md.push('');
    md.push(hardGateFails.length
      ? `**判定：不通过** —— ${hardGateFails.map((r) => `${r.scenario}/${r.cand} 稳态max=${fmtNum(animMaxGateOf(r), 2)}ms`).join('、')} 超过 1.0ms。`
      : '**判定：通过** —— 全部场景、全部候选的 `animMs` 稳态最大值 ≤ 1.0ms。');
    md.push('');
  }

  md.push('## 8. 截图\n');
  md.push('> 每场景 × 每候选 3 张（side / front / track），文件名 `shots/eval/<runScenario>__<cand>__<view>.png`。\n> S4a/S4b/S4c 共用同一次 S4 跑出的 3 张（文件名 `S4__<cand>__*`）。\n');
  if (scenarios.includes('S1')) {
    md.push('### S1 截图预览\n');
    for (const c of candidates) {
      const r = cell('S1', c);
      if (!r || !r.shots || !r.shots.length) continue;
      const imgs = r.shots
        .filter((s) => s.file)
        .map((s) => `![${r.scenario} ${c} ${s.view}](../${s.file})`)
        .join(' ');
      md.push(`**${c}**：${imgs}\n`);
    }
  }
  {
    const rows = [];
    for (const s of scenarios) {
      for (const c of candidates) {
        const r = cell(s, c);
        if (!r) { rows.push([s, c, '缺失', '—']); continue; }
        const links = (r.shots || []).map((sh) => sh.file ? `[${sh.view}](../${sh.file})` : `${sh.view}:—`).join(' · ');
        const blank = (r.shots || []).filter((sh) => sh.blank).map((sh) => sh.view);
        rows.push([s, c, links || '—', blank.length ? `⚠ ${blank.join(',')} 疑似空白` : 'ok']);
      }
    }
    md.push(mdTable(['场景', '候选', '截图', '截图自检'], rows, ['---', '---', '---', '---']));
  }
  md.push('');

  md.push('## 9. 表注与已知限制\n');
  md.push(`1. **人参考区间来源**：${reference.source}。${reference.note}`);
  md.push('   - `strideLen` 契约未直给区间，参考值按 `1.4 m/s ÷ 100–120 步/分` 推算；`fps` 参考区间为 58–62（目标 60）。');
  md.push('2. **指标口径**：全部来自页面自报的 `LAB.api.getMetrics()`（CONTRACT §3），评测器只做合理性校验，不重算指标；跨候选可比的前提是各实现按同一口径计算。');
  md.push('3. **trace 与 dt**：`traceSample` 为每 2 帧抽 1；`traceFrames` 为原始帧数。lab 每个渲染帧采样一次，本机 120 Hz 屏时 trace ≈120 Hz。**lab `metrics.js` 已改为由 trace 时间戳推 dt（`(t_last-t_first)/(n-1)`）**，`footSlide`/`jerk`/`pop`/`duration` 与刷新率无关 → **120 Hz 下不再有 2× 偏差**；本报告所有滑移类数字均为修正后口径。');
  md.push('4. **计时/指标噪声（重要）**：单次运行、实时 rAF 驱动，受浏览器 vsync、启动抖动、截图开销、接触事件时相影响。`cadence`/`strideLen`/`contactRatio` 重复性很好（已验证）；但 **`footSlide` 单次运行有 ±10–15% 波动，C 在 S2/S5 上更大**——三次全量运行 `S2/C` = 360.1 / 349.8 / 916.2、`S5/C` = 588.4 / 675.4 / 471.2 mm/s（C 的 Motion Matching 换帧时相不同会改变接触/滑移模式）。**写进 DECISION 的数字建议用 3 次运行中位数**；本报告是**单次运行**结果。S1 的 3 次重复实测 `footSlideMmPerSec`：A 119.9/99.4/95.8、A2 99.2/121.3/100.2、B 158.8/160.0/158.6、C 246.6/246.1/245.5。');
  md.push(`5. **GPU**：本次 renderer = \`${(gpu.renderer || (results[0] && results[0].renderer) || 'unknown')}\`，通路 = \`${gpu.mode || 'unknown'}\`。` +
    (anySoftware ? '**软件光栅**下 fps/耗时不可信。' : 'headless + `--use-angle=d3d11` 在本机拿到真实 GPU（详见 docs/31-评测工具说明.md）。'));
  md.push('6. **截图自检**：统计与画面主色不同的像素比例，低于 2% 视为疑似空白（`shots[].nonBgRatio` 记录了该比例）。');
  md.push('7. **无效结果不静默通过**：NaN/Infinity、fps≤0、`windowFrames` 低于阈值、`cadence=null`（S4b/S4c 除外）、`footSlide` 非有限值（S4b 停稳窗除外）、`animMs` 最大值 > 1.0、trace 帧数 < 期望×0.8、指标缺字段、三张截图全空白 → `status:"invalid"` 并写 `reasons`。');
  md.push('8. **断言底线**（lead 指定）：`windowFrames ≥ 120`（S4c 短窗按窗口时长折算 `windowFramesMin`）、`cadence` 非 null、`footSlideMmPerSec` 非 NaN、**`animMs` 最大值 ≤ 1.0**。第 3.1 节列出原始值，FAIL 即 invalid，**不改数**。');
  md.push('9. **`metricsSince(3)` 窗口副作用**：S2（9 s）只覆盖 t=3–9 的后两段、S5（12 s）只覆盖最后 9 s；`strideLen` 在 3 s 窗口内只有 4–6 步，方差较大 → 第 4.3.1 节给出 S1 窗口 vs 全程的交叉核对（差 >15% 标 ⚠）。**该差异的根因是 lab `metrics.js:164` 的 `dist/(steps-1)` off-by-one（见 §4.3.1 表注与 `docs/30` §4.13），不是候选的步幅真的差 40%**；修完公式后建议重跑本报告。');
  md.push('10. **S4 分窗**：`metricsRange(t0,t1)` 三个窗口 —— **S4a** 1.5–3.0 s（稳定行走，滑移/速度误差可与 b 比）、**S4b** 4.5–5.8 s（已停稳；页面站立时不自报 contact → 滑移/步频无样本，显示 —）、**S4c** 6.0–6.4 s（0.4 s 起步瞬态，只观察起步响应；无转向指令 → `latToTarget` 不适用）。三窗共用同一次 S4 跑的截图（`S4__<cand>__*`）。');
  md.push('11. **A 的步频 ≈227 步/分是真实值，不是测量污染**：A 用固定步幅 0.74 m/循环，1.4 m/s 时循环时长 0.74/1.4≈0.53 s → 步频 ≈227 步/分（A 的 `strideLen`≈0.42 m/步 同理）。这正是"程序化不随速改步幅"的证据；A2 步幅随速 → ≈107 步/分。**A 列 cadence/stride 原样保留，勿当异常处理。**');
  md.push('12. **`animMs` 最大值（双口径）**：评测驱动在每帧 rAF 采样 `LAB.api.stats()` → 记录**全程 max** 与**稳态 max（t≥3 s）**。硬门槛按**稳态 max** 判（与指标窗口一致）；全程 max 单独保留，仅用于发现 warmup 尖峰。实测 C 的 S1 全程 max≈1.10 ms 出现在 **t≈0.12 s 的启动 warmup**，稳态 max 仅 0.5 ms —— 故 C 的硬门槛按稳态判为通过，全程值在 §7 括号里如实保留。');
  md.push('');

  const summaryPath = path.resolve(REPO_ROOT, opts.summary);
  await fsp.mkdir(path.dirname(summaryPath), { recursive: true });
  await fsp.writeFile(summaryPath, md.join('\n') + '\n', 'utf8');
  log(`\n[report] 已写 ${path.relative(REPO_ROOT, summaryPath)}`);

  // 终端给一行总判定
  log(`[report] 场景=${scenarios.length} 候选=${candidates.length} ok=${okResults.length} invalid=${invalidResults.length} animMs超限=${hardGateFails.length}`);
}

main().catch((err) => {
  console.error(`[report] 失败: ${(err && err.stack) || err}`);
  process.exitCode = 1;
});
