// e2e-fullflow：全片 E2E（调 shell/tools/verify-fullflow.mjs 这个权威脚本，不在本文件重写）
//
// 判据（recon 05 §6.2 / §9.1-10）：35/35 PASS、contextLoss.total=0、shellErrors=0、
//   act1→act2 由 act1 自己 postMessage transition（duration=1800/hold=1200/next=act2）、
//   iframe 不泄漏、结束可重开（脚本内断言）。
//
// 本文件只做三件事：
//   1) 起仓库静态服务（随机端口，SHELL_BASE 注入）——避免 8134 被别人占/残留
//   2) 子进程跑 `node shell/tools/verify-fullflow.mjs`（640×360，官方默认视口）
//   3) 解析 shell 脚本产出的 report JSON → 汇成一条结果 + 证据副本
//
// 跑法（必须经 wrapper）：
//   pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name qa-fullflow -TimeoutSec 600 -MaxWaitSec 1500 `
//     -Command "node scenes/act1-phone/act1-scene/test/e2e/fullflow.mjs"
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { launchTestBrowser } from '../_browser.mjs';
import {
  guardWrapper, makeChecks, finish, canonicalBuildInfo, startStaticServer, evidenceDir, REPO_ROOT, rel,
} from './_e2e.mjs';

const NAME = 'e2e-fullflow';
const cb = guardWrapper(NAME);
const build = canonicalBuildInfo();
const { checks, check } = makeChecks();
const numbers = { build: build.md5, chromeBaseline: cb.chromeBaseline, contended: cb.contended };
const evidence = [];
const notes = [];
let server = null;

const SCRIPT = path.join(REPO_ROOT, 'shell', 'tools', 'verify-fullflow.mjs');
const evDir = evidenceDir();
const shotsDir = path.join(evDir, 'fullflow-shots');
const reportPath = path.join(evDir, 'verify-fullflow.json');
const logPath = path.join(evDir, 'fullflow.log');
fs.mkdirSync(shotsDir, { recursive: true });

function runFullflow(env) {
  return new Promise((resolve) => {
    const out = fs.createWriteStream(logPath, { flags: 'w' });
    const child = spawn(process.execPath, [SCRIPT], {
      cwd: REPO_ROOT,
      env: { ...process.env, ...env },
      windowsHide: true,
    });
    let stdout = '';
    child.stdout.on('data', (d) => { stdout += d; out.write(d); process.stdout.write(d); });
    child.stderr.on('data', (d) => { stdout += d; out.write(d); process.stderr.write(d); });
    const killer = setTimeout(() => { try { child.kill('SIGKILL'); } catch (_) {} }, 420000);
    child.on('close', (code) => {
      clearTimeout(killer);
      out.end();
      resolve({ code, stdout });
    });
  });
}

try {
  if (!fs.existsSync(SCRIPT)) throw new Error('找不到 shell/tools/verify-fullflow.mjs');
  server = await startStaticServer({ port: 0 });
  numbers.server = server.origin;
  console.log(`[${NAME}] 静态服务 ${server.origin}，子进程跑 verify-fullflow.mjs ...`);
  const t0 = Date.now();
  const run = await runFullflow({
    SHELL_BASE: server.origin,
    SHELL_SHOTS: shotsDir,
    SHELL_REPORT: reportPath,
    SHELL_VIEW: process.env.SHELL_VIEW || '640x360',
  });
  numbers.childExit = run.code;
  numbers.childMs = Date.now() - t0;

  let report = null;
  try { report = JSON.parse(fs.readFileSync(reportPath, 'utf8')); } catch (e) { notes.push('读取 fullflow report 失败: ' + String(e).slice(0, 120)); }
  if (report) {
    const checksArr = report.checks || [];
    const failed = checksArr.filter((c) => !c.ok);
    numbers.checks = { total: checksArr.length, passed: checksArr.length - failed.length, failed: failed.map((f) => f.label).slice(0, 8) };
    numbers.fullflow = {
      result: report.result,
      resultLabel: report.resultLabel,
      view: report.view,
      gpu: report.gpu,
      timingTotalMs: report.timing && report.timing.totalMs,
      readyMs: report.readyMs,
      contextLoss: report.contextLoss,
      shellErrors: (report.shellErrors || []).length,
      sceneErrors: (report.sceneErrors || []).length,
      preload: report.preload,
      transitions: report.transitions,
      iframeCounts: report.iframeCounts,
      build: report.build,
    };
    numbers.build = report.build ? report.build.md5 : numbers.build;
    check(run.code === 0, 'verify-fullflow.mjs 退出码 0', `exit=${run.code}`);
    check(checksArr.length >= 30 && failed.length === 0, `全片 E2E 检查全绿（${checksArr.length - failed.length}/${checksArr.length}）`, failed.slice(0, 4).map((f) => f.label).join(' | '));
    check(!!report.contextLoss && report.contextLoss.total === 0, 'contextLoss.total=0（三幕全程）', JSON.stringify(report.contextLoss && report.contextLoss.byAct));
    check((report.shellErrors || []).length === 0, 'shellErrors=0', (report.shellErrors || []).slice(0, 2).join(' | '));
    const tr = (report.transitions || []).map((t) => t.lastTransition).filter(Boolean);
    const t12 = tr[0] || {};
    numbers.act1Transition = t12;
    check(t12.next === 'act2', 'act1→act2 转场由场景 postMessage 触发', JSON.stringify(t12));
    if (Array.isArray(report.shots)) numbers.shellShots = report.shots.length;
    evidence.push(rel(reportPath));
    if (Array.isArray(report.shots)) evidence.push(...report.shots.slice(0, 4));
  } else {
    check(false, '产出 verify-fullflow.json 报告');
  }
} catch (e) {
  console.error('FATAL:', String((e && e.stack) || e).slice(0, 1500));
  checks.push({ ok: false, label: 'fullflow 流程未抛异常', detail: String(e).slice(0, 300) });
  numbers.fatal = String(e).slice(0, 1000);
} finally {
  if (server) await server.close().catch(() => {});
}

await finish({ name: NAME, kind: 'e2e', checks, numbers, evidence, notes });
