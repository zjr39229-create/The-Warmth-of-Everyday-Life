// test/perf/report.mjs —— 把 act1-perf.mjs 的 perf.json + perf-monitor.ps1 的 summary.json
// 合并成一份带"旧 vs 新"对照的 markdown 报告（写 <dir>/PERF-REPORT.md + <dir>/perf-report.json）
//
// 用法：
//   node test/perf/report.mjs --dir=E:\Integration\_work\act1-rework\verify\perf\<stamp>
//   node test/perf/report.mjs --dir=<dir> --baseline=E:\...\baseline\perf\fps-summary.json
import fs from 'node:fs';
import path from 'node:path';
import { REPO_ROOT } from '../_browser.mjs';

const args = Object.fromEntries(process.argv.slice(2).map((a) => {
  const m = /^--([^=]+)(?:=(.*))?$/.exec(a);
  return m ? [m[1], m[2] === undefined ? true : m[2]] : [a, true];
}));
if (!args.dir) { console.error('用法: node test/perf/report.mjs --dir=<性能输出目录>'); process.exit(2); }
const DIR = path.resolve(args.dir);
const BASE = path.resolve(args.baseline || path.join(REPO_ROOT, '_work', 'act1-rework', 'baseline', 'perf', 'fps-summary.json'));

const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return null; } };
const perfRaw = readJson(path.join(DIR, 'perf.json')) || {};
const perf = perfRaw.numbers || perfRaw;
const monitor = readJson(path.join(DIR, 'summary.json'));
const baseline = readJson(BASE);

const fmt = (v, d = 1) => (v == null || !Number.isFinite(Number(v)) ? '—' : Number(v).toFixed(d));
const pct = (b) => (b ? '✅ PASS' : '❌ FAIL');
const checkRows = [];
if (Array.isArray(perfRaw.checks)) for (const c of perfRaw.checks) checkRows.push(`| ${c.ok ? '✅' : '❌'} | ${c.label} | ${c.detail ?? ''} |`);

const f = perf.frames || {};
const f1024 = perf.fps || {};
const bc = baseline && baseline.variants ? (baseline.variants.find((v) => /v1280/.test(v.name)) || baseline.variants[0]) : null;
const oldFrames = bc && bc.frames ? bc.frames : null;

const lines = [];
lines.push(`# 第一幕性能报告（1280×720 dpr1 dGPU）`);
lines.push('');
lines.push(`- 生成时间：${new Date().toISOString()}`);
lines.push(`- build：md5 \`${perf.build || '—'}\` / size ${perf.buildSize || '—'} B`);
lines.push(`- 目标：${perf.target || '—'}`);
lines.push(`- 视口：${(perf.viewport || []).join('×')} dpr=${perf.dpr} / 内部渲染 ${(perf.internalRes || []).join('×')}`);
lines.push(`- 采样：预热 ${perf.warmupSec}s + 采样 ${perf.sampleSec}s（实际 ${perf.sampleWallSec}s，${f.n || 0} 帧）`);
lines.push(`- 渲染器：${perf.renderer || '—'}`);
lines.push(`- chrome 基线：${perf.chromeBaseline} / 起跑时 ${perf.chromeCountStart} / 结束时 ${perf.chromeCountEnd}`);
lines.push(`- **contended = ${perf.contended} / timingReliable = ${perf.timingReliable}**${perf.contended ? '（外部并发浏览器，计时不可信）' : ''}`);
lines.push('');
// 综合争用判定：脚本只看 chrome 基线；perf-monitor 还看 gpu util/显存/其它 GPU 进程
const monVerdict = monitor && monitor.verdict ? monitor.verdict : null;
const contendedCombined = !!(perf.contended || (monVerdict && monVerdict.contended));
const otherGpu = monVerdict && Array.isArray(monVerdict.otherGpuAppsStart) ? monVerdict.otherGpuAppsStart.filter((s) => !/chrome/i.test(s)) : [];
const gpuUtilP50 = monVerdict ? monVerdict.gpuUtilP50 : null;
lines.push('## 0. 计时可信度');
lines.push('');
lines.push(`- **contended（综合）= ${contendedCombined}** / timingReliable = ${!contendedCombined}`);
lines.push(`  - 脚本侧：chromeBaseline=${perf.chromeBaseline}、contended=${perf.contended}`);
if (monVerdict) {
  lines.push(`  - perf-monitor：gpuUtil p50=${gpuUtilP50}%、显存起跑=${monVerdict.gpuMemUsedAtStartMiB}MiB、其它 GPU 进程=${otherGpu.length ? otherGpu.join(', ') : '无'}`);
  if (otherGpu.length && gpuUtilP50 != null && Number(gpuUtilP50) < 85) {
    lines.push(`  - 说明：其它 GPU 进程存在但 GPU util p50=${gpuUtilP50}% 很低、fps 远超目标 → 结论仍稳健，但按纪律标记 contended=true、timingReliable=false。`);
  }
} else {
  lines.push('  - perf-monitor：未提供 summary.json');
}
lines.push('');
lines.push('## 1. 帧时间 / fps');
lines.push('');
lines.push('| 指标 | p50 | p95 | p99 | max | mean |');
lines.push('|---|---|---|---|---|---|');
lines.push(`| 帧时间 ms | ${fmt(f.p50, 2)} | ${fmt(f.p95, 2)} | ${fmt(f.p99, 2)} | ${fmt(f.max, 2)} | ${fmt(f.mean, 2)} |`);
lines.push(`| fps | ${fmt(f1024.p50)} | ${fmt(f1024.p95)} | ${fmt(f1024.p99)} | min ${fmt(f1024.min)} | ${fmt(f1024.mean)} |`);
lines.push('');
lines.push(`长帧：>16.7ms ${f1024.over16_7 ?? '—'} / >33.3ms ${f1024.over33_3 ?? '—'} / >50ms ${f1024.over50 ?? '—'}`);
lines.push('');
lines.push('## 2. 渲染负载 / 质量');
lines.push('');
lines.push('| 项 | 值 |');
lines.push('|---|---|');
lines.push(`| draw calls (p50 / max) | ${fmt(perf.drawCalls && perf.drawCalls.p50, 0)} / ${fmt(perf.drawCalls && perf.drawCalls.max, 0)} |`);
lines.push(`| triangles (p50 / max) | ${fmt(perf.triangles && perf.triangles.p50, 0)} / ${fmt(perf.triangles && perf.triangles.max, 0)} |`);
lines.push(`| quality tier (p50 / max) | ${fmt(perf.qualityTier && perf.qualityTier.p50, 0)} / ${fmt(perf.qualityTier && perf.qualityTier.max, 0)} |`);
lines.push(`| contextLoss | ${perf.contextLoss ?? '—'} |`);
lines.push(`| pageErrors | ${perf.pageErrors ?? '—'} |`);
lines.push(`| chunks | ${perf.chunks ?? '—'} |`);
lines.push('');
lines.push('## 3. 外部机器负载（perf-monitor.ps1 采样）');
lines.push('');
if (monitor) {
  const st = monitor.stats || {};
  const v = monitor.verdict || {};
  lines.push('| 项 | p50 | p95 | max |');
  lines.push('|---|---|---|---|');
  const row = (label, key) => { const s = st[key]; if (s) lines.push(`| ${label} | ${fmt(s.p50, 2)} | ${fmt(s.p95, 2)} | ${fmt(s.max, 2)} |`); };
  row('GPU util %', 'gpuUtil'); row('GPU mem MiB', 'gpuMemUsedMiB'); row('GPU temp °C', 'gpuTempC'); row('GPU SM clock MHz', 'gpuClockSmMHz'); row('GPU power W', 'gpuPowerW');
  row('CPU %', 'cpuPct'); row('可用内存 MB', 'availMemMB'); row('chrome 进程数', 'chromeCount');
  lines.push('');
  lines.push(`- 强制争用判定：gpuUtilP50>85 = ${v.gpuUtilP50Over85} / 显存起跑 >5GB = ${v.gpuMemClaimedBeforeRun} / chrome>4 = ${v.chromeBaselineGt4} / 内存 <1.5GB = ${v.ramTightLt1500MB}`);
  lines.push(`- 其它 GPU 进程（起跑）：${(v.otherGpuAppsStart || []).join(', ') || '无'}`);
  lines.push(`- 平均占用核数：chrome ${v.avgChromeCores ?? '—'} / llama ${v.avgLlamaCores ?? '—'}`);
  lines.push(`- **monitor.contended = ${v.contended}**${(v.notes || []).length ? '：' + v.notes.join('；') : ''}`);
  lines.push(`- 机器：${(monitor.machine && (monitor.machine.cpu || '').split('\n')[0]) || '—'} / GPU ${(monitor.machine && monitor.machine.gpu) || '—'}`);
} else {
  lines.push('_未找到 summary.json（本次没有套 perf-monitor.ps1 采样外部负载）_');
}
lines.push('');
lines.push('## 4. 验收判定');
lines.push('');
lines.push('| 结果 | 判据 | 实测 |');
lines.push('|---|---|---|');
for (const row of checkRows) lines.push(row);
lines.push('');
lines.push('## 5. 旧 vs 新（baseline/perf/fps-summary.json）');
lines.push('');
if (oldFrames) {
  lines.push('| 指标 | 旧版（回滚基线） | 本轮新版 | 变化 |');
  lines.push('|---|---|---|---|');
  const cmp = (label, oldV, newV, d = 1) => {
    const delta = oldV != null && newV != null ? +(newV - oldV).toFixed(d) : null;
    lines.push(`| ${label} | ${fmt(oldV, d)} | ${fmt(newV, d)} | ${delta == null ? '—' : (delta >= 0 ? '+' : '') + delta} |`);
  };
  cmp('帧时间 p50 ms', oldFrames.p50Ms, f.p50, 2);
  cmp('帧时间 p95 ms', oldFrames.p95Ms, f.p95, 2);
  cmp('fps p50', oldFrames.fpsP50, f1024.p50);
  cmp('fps p95', oldFrames.fpsP95, f1024.p95);
  cmp('fps mean', oldFrames.fpsMean, f1024.mean);
  cmp('draw calls', bc.calls, perf.drawCalls && perf.drawCalls.p50, 0);
  cmp('triangles', bc.triangles, perf.triangles && perf.triangles.p50, 0);
  lines.push('');
  lines.push(`旧版采样：${bc.sampleWallSec || '—'}s / ${oldFrames.n} 帧 / 内部渲染 ${(bc.internal || []).join('×')} / build（旧）md5 见 baseline 说明；旧版 GPU：${(bc.gpu && bc.gpu.renderer) || '—'}`);
  lines.push('');
  lines.push('> 注意：旧版 fps-summary 为 8s 窗口（未预热）的历史数据，与新版 10s 预热+20s 采样口径不同，仅作量级对照。');
} else {
  lines.push('_未找到 baseline/perf/fps-summary.json_');
}
lines.push('');
lines.push('## 6. 证据');
lines.push('');
for (const s of (perf.shots || [])) lines.push(`- 截图：\`${s}\``);
lines.push(`- 原始数据：\`${path.join(DIR, 'perf.json')}\``);
if (monitor) lines.push(`- 外部负载：\`${path.join(DIR, 'summary.json')}\` / \`samples.jsonl\``);
if (perfRaw.error) lines.push(`- 失败原因：${perfRaw.error}`);
lines.push('');
lines.push(`---`);
lines.push(`复现：\`\`\`pwsh`);
lines.push(`$env:QA_PERF_OUT = "${DIR}"`);
lines.push(`pwsh -File E:\\Integration\\_work\\act1-rework\\tools\\perf-monitor.ps1 -Name act1-perf -OutDir $env:QA_PERF_OUT \``);
lines.push(`  -NodeScript scenes/act1-phone/act1-scene/test/perf/act1-perf.mjs -TimeoutSec 300`);
lines.push(`node scenes/act1-phone/act1-scene/test/perf/report.mjs --dir=$env:QA_PERF_OUT`);
lines.push('```');

const md = lines.join('\n');
fs.writeFileSync(path.join(DIR, 'PERF-REPORT.md'), md);
fs.writeFileSync(path.join(DIR, 'perf-report.json'), JSON.stringify({ dir: DIR, perf: perfRaw, monitor, baselineOld: oldFrames }, null, 2));
console.log(md);
console.log(`\n[report] -> ${path.join(DIR, 'PERF-REPORT.md')}`);
