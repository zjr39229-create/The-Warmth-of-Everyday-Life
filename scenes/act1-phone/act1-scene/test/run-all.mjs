#!/usr/bin/env node
// test/run-all.mjs —— 第一幕统一门禁 runner（qa-perf 维护）
//
// 做什么：
//   1) 先跑纯 node 组（单元测试 + 结构门禁 + 既有可信纯 node 门禁），通常 <15s
//   2) 再串行跑浏览器组（test/e2e/*.mjs；**整组必须在 run-browser-test.ps1 里跑**，
//      一次拿锁，组内子进程串行，避免多个 chrome 并发把计时搞脏）
//   3) 汇出 results.json（每条：name/kind/pass/ms/numbers/evidence/U-ID 映射）+ RESULTS.md
//      落 _work/act1-rework/verify/runs/<stamp>-<label>/，并更新 verify/ 下最新副本
//
// 用法：
//   node test/run-all.mjs --only=node                 # 纯 node（可直跑，不需要锁）
//   node test/run-all.mjs --only=unit                 # 只跑 test/unit/**
//   pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name qa-runall -MaxWaitSec 1500 `
//     -Command "node E:\Integration\scenes\act1-phone\act1-scene\test\run-all.mjs --only=browser --label=baseline"
//   node test/run-all.mjs --list                      # 列出所有门禁与 U-ID
//   node test/run-all.mjs --grep=trip                 # 按名字过滤（node/browser 都支持）
//
// Round4（5W 电池模式）：用户明确不验收、不跑长等待、性能无意义 → 浏览器 e2e 组与 perf 默认 RETIRED（不再执行，output 记 retired），
//   交付前唯一门禁是 node test/run-all.mjs --only=node。确需短冒烟时设环境变量 ACT1_R4_BROWSER=1 再显式跑（最多 1-2 次 <15s）。
//
// 结果状态：pass / fail / pending（契约要求但新实现未落地）/ error（超时/崩溃/无结果行）/ retired（Round4 不再维护的浏览器组）
// 退出码：0 = 全部 pass；1 = 有 fail/error；2 = browser 组因未拿锁被跳过 / 参数错误
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCENE = path.resolve(HERE, '..');
const REPO = path.resolve(SCENE, '..', '..', '..');
const CANONICAL = path.join(SCENE, 'index.html');

// ---------------------------------------------------------------- 参数
const argv = process.argv.slice(2);
const args = { _: [] };
for (const a of argv) {
  const m = /^--([^=]+)(?:=(.*))?$/.exec(a);
  if (!m) { args._.push(a); continue; }
  args[m[1]] = m[2] === undefined ? true : m[2];
}
const only = String(args.only || 'all');
if (!['all', 'node', 'browser', 'unit', 'perf'].includes(only)) {
  console.error(`--only 只能是 all|node|browser|unit|perf（收到 ${only}）`);
  process.exit(2);
}
const grep = args.grep ? new RegExp(String(args.grep), 'i') : null;
const label = String(args.label || 'run');
const withPerf = only === 'perf';
// Round4 5W：浏览器 e2e/perf 不维护、不运行；ACT1_R4_BROWSER=1 时才允许显式短冒烟
const R4_BROWSER_RETIRED = process.env.ACT1_R4_BROWSER !== '1';
const R4_RETIRED_REASON = 'Round4 5W 电池模式：交互/演出大改且用户不验收浏览器矩阵，e2e/perf 不维护不运行（用户自行进 index 验收）；确需短冒烟设 ACT1_R4_BROWSER=1';

// ---------------------------------------------------------------- 构建指纹 / 环境
function buildInfo() {
  try {
    const st = fs.statSync(CANONICAL);
    return {
      file: 'scenes/act1-phone/act1-scene/index.html',
      size: st.size,
      mtime: st.mtime.toISOString(),
      mtimeMs: st.mtimeMs,
      md5: crypto.createHash('md5').update(fs.readFileSync(CANONICAL)).digest('hex').toUpperCase(),
    };
  } catch (e) { return { error: String(e) }; }
}
function srcFingerprint() {
  const src = path.join(SCENE, 'src');
  let newest = null; let count = 0;
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const f = path.join(dir, e.name);
      if (e.isDirectory()) walk(f);
      else if (/\.(js|mjs|html|css|json)$/.test(e.name)) {
        count++;
        const m = fs.statSync(f).mtimeMs;
        if (!newest || m > newest.mtimeMs) newest = { file: path.relative(REPO, f).replace(/\\/g, '/'), mtimeMs: m };
      }
    }
  };
  try { walk(src); } catch (e) { return { error: String(e) }; }
  return { files: count, newest: newest ? newest.file : null, newestMtime: newest ? new Date(newest.mtimeMs).toISOString() : null };
}

const chromeBaselineRaw = process.env.DSH_CHROME_COUNT;
const chromeBaseline = chromeBaselineRaw == null || chromeBaselineRaw === '' ? -1 : Number(chromeBaselineRaw);
const contended = chromeBaseline > 4;

function stamp() {
  const d = new Date(); const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}
const ROUND_ID = `${stamp()}-${label}`;
const VERIFY = path.join(REPO, '_work', 'act1-rework', 'verify');
const ROUND_DIR = path.join(VERIFY, 'runs', ROUND_ID);
const TESTS_DIR = path.join(ROUND_DIR, 'tests');
const LOGS_DIR = path.join(ROUND_DIR, 'logs');
fs.mkdirSync(TESTS_DIR, { recursive: true });
fs.mkdirSync(LOGS_DIR, { recursive: true });

// ---------------------------------------------------------------- U-ID 映射（recon 01 需求 ID + DESIGN-v2 §11 验收 ID）
const MAP = {
  // test/unit
  'test/unit/clock.mjs': { uids: ['A1', 'CO-05', 'CO-08'], acceptance: '时间曲线 21→1 / sunT / 时钟' },
  'test/unit/math-rng.mjs': { uids: ['§0-1'], acceptance: 'core 数学/RNG 纯函数' },
  'test/unit/show-director.mjs': { uids: ['A2', 'ED-04'], acceptance: 'director 时间轴/过场' },
  // 结构门禁（新增）
  'test/e2e/gates/single-decision.mjs': { uids: ['U39', 'PH-06'], acceptance: '单一裁决点：keysEnabled=false 时平滑量仍推进' },
  'test/e2e/gates/unique-writer.mjs': { uids: ['OR-01', 'PH-07'], acceptance: '唯一写者：beacon.pos / raiseTarget' },
  'test/e2e/gates/build-fingerprint.mjs': { uids: ['XC-07', 'PF-08'], acceptance: '构建指纹：md5/size/mtime 晚于 src' },
  // e2e
  // ---- 第二轮（用户 5 必修 + 4 优化）----
  'test/e2e/round2-realclick.mjs': { uids: ['R2-MUST1', 'IX-04', 'UI-05'], acceptance: 'pointer lock 下真实鼠标点击 QQ item 必须产生 UI DOM click（旧版红）' },
  'test/e2e/round2-operate-safe.mjs': { uids: ['R2-MUST2', 'PH-07', 'IX-05'], acceptance: '看手机安全带 pitch=-20° 时手机仍抬起且顶半屏可点（旧版红）' },
  'test/e2e/round2-msg-raise.mjs': { uids: ['R2-MUST4', 'PH-07', 'UI-03'], acceptance: '消息到达 1s 内 phoneIn≥0.85（平地+楼梯）' },
  'test/e2e/round2-orb-occlusion.mjs': { uids: ['R2-MUST5', 'OR-05', 'OR-01'], acceptance: '相机-墙-光球：墙后投影无亮斑（像素判据，旧版红）' },
  'test/e2e/round2-stairs-phone-orient.mjs': { uids: ['R2-MUST3', 'PH-06', 'PH-08'], acceptance: '楼梯深低头看手机：屏幕顶边朝视口中心倾斜（旧版红）' },
  'test/e2e/round2-trip-finale.mjs': { uids: ['R2-OPT8', 'ED-07', 'SH-06'], acceptance: '终局 3.2–4.0s + 硬切帧全黑 + 手机硬切隐形不淡出 + payload 1800/1200/act2' },
  'test/e2e/round2-bump-feedback.mjs': { uids: ['R2-OPT9', 'IX-05', 'PD-02'], acceptance: '撞墙短促相机冲击 + 持续贴墙 contact rumble（旧版红）' },
  // ---- 第三轮（用户反馈：重量感抖动/手机稳定性 + 体积云世界固定/浓淡分层）----
  'test/e2e/round3-phone-stability.mjs': { uids: ['R3-STAB'], acceptance: 'rigLag≤8°/抬起≤2°、面积单帧跳变≤15%/maxAreaOverMedian≤1.15、raise/lower 1.5s 到端点、pivot 包络、真实点击回归、相机 bob/dip/roll、ctxloss=0（旧版红）' },
  'test/e2e/round3-clouds-world.mjs': { uids: ['R3-CLOUDS'], acceptance: '同一 region 内 0/5/10m 云世界坐标逐帧不变、跨 chunk 才更新、dense 不在引导锥/楼梯口、light≥dense 且低密度（旧版红）' },  'test/e2e/boot.mjs': { uids: ['SH-05', 'SH-02', 'PF-11', 'XC-07'], acceptance: '点击进入→rAF 推进→电量下降' },
  'test/e2e/watchdog.mjs': { uids: ['PF-11'], acceptance: 'rAF 看门狗（3 次采样停涨 FAIL）' },
  'test/e2e/seek.mjs': { uids: ['A2', 'A11', 'CO-07'], acceptance: 'seek(t) 确定性重建 + 120s 冻结' },
  'test/e2e/cutscenes.mjs': { uids: ['A2', 'UI-03'], acceptance: '三段过场 10/45/85s' },
  'test/e2e/phone.mjs': { uids: ['A5', 'PH-07', 'PH-08', 'IX-03', 'IX-04'], acceptance: '手机交互/无 E-Q/光标/camShare' },
  'test/e2e/pointerlock.mjs': { uids: ['IX-04', 'IX-06'], acceptance: '真实指针锁 + 丢锁自愈' },
  'test/e2e/trip.mjs': { uids: ['A7', 'A8', 'ED-04', 'ED-06'], acceptance: '1%+楼梯→trip 1.5–1.9s→transition 1800/1200/act2' },
  'test/e2e/stability.mjs': { uids: ['A11', 'PF-10'], acceptance: '300s 随机输入/传送无冻结无 pageerror' },
  'test/e2e/fullflow.mjs': { uids: ['SH-01', 'SH-06', 'XC-07', 'A12'], acceptance: '全片 E2E 35/35' },
  // perf
  'test/perf/act1-perf.mjs': { uids: ['A10', 'PF-01', 'PF-09'], acceptance: '1280×720 p50≥58/p95≥50/mean≥55' },
  // 新架构单元测试（M2 起各 WS 落地）
  'test/unit/actors-pedestrians.mjs': { uids: ['PD-01', 'PD-04', 'PD-05'], acceptance: '灰影行人/绕行/楼梯段不撞' },
  'test/unit/actors-impact.mjs': { uids: ['PD-02', 'PD-06'], acceptance: '撞人镜头包络/字幕编排' },
  'test/unit/actors-subtitles.mjs': { uids: ['SB-01', 'SB-03', 'SB-05'], acceptance: '字幕发射/样式/无过冲' },
  'test/unit/app-input.mjs': { uids: ['IX-04', 'IX-06'], acceptance: '输入/指针锁/丢锁自愈' },
  'test/unit/app-isolation.mjs': { uids: ['§2'], acceptance: '模块异常隔离/待落地清单' },
  'test/unit/app-lifecycle.mjs': { uids: ['SH-02', 'SH-03'], acceptance: '生命周期 preload/activate/pause' },
  'test/unit/app-msg.mjs': { uids: ['SH-02', 'SH-03'], acceptance: '外壳消息协议' },
  'test/unit/app-player.mjs': { uids: ['SP-09', 'IX-05'], acceptance: '玩家物理/视角曲线' },
  'test/unit/app-testapi.mjs': { uids: ['§10'], acceptance: '__TEST 兼容面' },
  'test/unit/audio-cues.mjs': { uids: ['AU-01', 'AU-06'], acceptance: '音频 cue 表' },
  'test/unit/camera-fx.mjs': { uids: ['PD-02', 'ED-08'], acceptance: '撞人镜头包络' },
  'test/unit/messages.mjs': { uids: ['UI-03', 'UI-05'], acceptance: '消息队列/滑删/ack' },
  'test/unit/orb-path.mjs': { uids: ['OR-02', 'OR-03', 'OR-04', 'OR-05'], acceptance: '光球程序化路径/等待/不穿墙' },
  'test/unit/phone-control.mjs': { uids: ['A5', 'U36', 'U37', 'U39'], acceptance: '手机交互唯一模型' },
  'test/unit/render-curves.mjs': { uids: ['CO-01', 'CO-03', 'CO-04'], acceptance: '色彩曲线/量化/焦点' },
  'test/unit/trip-timeline.mjs': { uids: ['A8', 'ED-07'], acceptance: 'trip 时间轴' },
  'test/unit/world-guidance.mjs': { uids: ['GD-01', 'GD-05'], acceptance: '路线灯/空气墙' },
  'test/unit/world-lamp-rig.mjs': { uids: ['GD-01', 'GD-02'], acceptance: '灯 rig 逐灯接力' },
  'test/unit/world-stair-traverse.mjs': { uids: ['SP-04', 'ED-05'], acceptance: '楼梯穿越/任意楼梯' },
  'test/unit/world-fall-stair.mjs': { uids: ['U8.5'], acceptance: '电量清零必生成可下楼梯 + 落点井道预加载（ensureFallStair/preloadShaft/shaftReady/fallInfo）' },
  // 既有可信纯 node 门禁（recon 02 §6.4 保留清单）
  'test/a1-coplanar-audit.mjs': { uids: ['SP-03', 'SP-05'], acceptance: '共面/几何审计' },
  'test/a3-colliders.mjs': { uids: ['SP-04', 'SP-05'], acceptance: '碰撞体清单' },
  'test/a3-walkline-audit.mjs': { uids: ['SP-03'], acceptance: '走廊走线审计' },
  'test/door-pass.mjs': { uids: ['SP-01'], acceptance: '门可通行' },
  'test/guide-path.mjs': { uids: ['GD-03', 'GD-04'], acceptance: '引导寻路/雾封' },
  'test/infinite-down.mjs': { uids: ['SP-02'], acceptance: '理论无限向下' },
  'test/lamp-logic.mjs': { uids: ['GD-01', 'GD-02'], acceptance: '路线灯逻辑' },
  'test/stair-junction.mjs': { uids: ['SP-05'], acceptance: '楼梯口 junction collider' },
  'test/stair-walk.mjs': { uids: ['SP-04'], acceptance: '楼梯行走' },
  'test/topo-coverage.mjs': { uids: ['SP-01', 'SP-07'], acceptance: '拓扑覆盖' },
  'test/topo-geometry-consistency.mjs': { uids: ['SP-01'], acceptance: '拓扑几何一致' },
  'test/topo-walk.mjs': { uids: ['SP-01'], acceptance: '拓扑走通' },
  'test/walk-band.mjs': { uids: ['SP-03'], acceptance: '走带宽度' },
  'test/walkpath-chord.mjs': { uids: ['SP-03'], acceptance: '走线弦长' },
  'test/world-query.mjs': { uids: ['SP-04', 'ED-05'], acceptance: 'isOnStairs / 世界查询' },
  'test/actors-logic.mjs': { uids: ['PD-02', 'PD-06', 'ED-08'], acceptance: '撞击包络/字幕/trip 预设' },
  'test/outro-postmessage.mjs': { uids: ['SH-01', 'SH-06'], acceptance: 'transition postMessage 契约' },
};

// 退役门禁（保留记录，不执行；reason 必须写清替代者与裁决人）
const RETIRED = [
  {
    name: 'actors-logic',
    file: 'test/actors-logic.mjs',
    reason: '旧口径（旧 trip 预设 TRIP_PRESETS/权重 45-35-20/fadeLock/hold 时序）随 trip 重构失效，断言与现行实现语义相反',
    replacement: ['test/unit/trip-timeline.mjs', 'test/unit/actors-pedestrians.mjs', 'test/e2e/trip.mjs'],
    retiredBy: 'lead+qa-perf',
    at: '2026-11-17',
  },
  {
    name: 'verify-camera-curves',
    file: 'test/verify-camera-curves.mjs',
    reason: '浏览器脚本（非 node 门禁）：R2/R3 相机曲线断言已被 R4 物理口径替代；core-integration 已更新文件但 5W 不跑浏览器；保留作将来人工短跑参考，不参与交付判据',
    replacement: ['test/unit/app-player.mjs', 'test/unit/camera-fx.mjs', '用户自行 index 验收'],
    retiredBy: 'lead+qa-perf',
    at: '2026-11-18',
  },
];
const LEGACY_NODE = [
  'test/a1-coplanar-audit.mjs', 'test/a3-colliders.mjs', 'test/a3-walkline-audit.mjs', 'test/door-pass.mjs',
  'test/guide-path.mjs', 'test/infinite-down.mjs', 'test/lamp-logic.mjs', 'test/stair-junction.mjs',
  'test/stair-walk.mjs', 'test/topo-coverage.mjs', 'test/topo-geometry-consistency.mjs', 'test/topo-walk.mjs',
  'test/walk-band.mjs', 'test/walkpath-chord.mjs', 'test/world-query.mjs',
  'test/outro-postmessage.mjs',
];

// ---------------------------------------------------------------- 门禁清单
function listFiles(dir, filter) {
  try { return fs.readdirSync(dir).filter((f) => filter(f)).map((f) => path.join(dir, f)); } catch (e) { return []; }
}

function discover() {
  const groups = { unit: [], struct: [], legacy: [], browser: [], perf: [] };
  for (const f of listFiles(path.join(SCENE, 'test', 'unit'), (f) => f.endsWith('.mjs') && !f.startsWith('_'))) groups.unit.push(path.relative(SCENE, f).replace(/\\/g, '/'));
  for (const f of listFiles(path.join(SCENE, 'test', 'e2e', 'gates'), (f) => f.endsWith('.mjs'))) groups.struct.push(path.relative(SCENE, f).replace(/\\/g, '/'));
  groups.legacy = LEGACY_NODE.slice();
  for (const f of listFiles(path.join(SCENE, 'test', 'e2e'), (f) => f.endsWith('.mjs') && !f.startsWith('_'))) groups.browser.push(path.relative(SCENE, f).replace(/\\/g, '/'));
  groups.perf = ['test/perf/act1-perf.mjs'];
  for (const g of Object.keys(groups)) groups[g].sort();
  return groups;
}

function nameOf(relFile) {
  const base = path.basename(relFile, '.mjs');
  return base;
}

function entriesFor(sel) {
  const groups = discover();
  const want = (g) => sel.includes(g);
  const out = [];
  const add = (g, relFile) => {
    const name = nameOf(relFile);
    if (grep && !grep.test(name) && !grep.test(relFile)) return;
    const meta = MAP[relFile] || { uids: [], acceptance: '' };
    const entry = { group: g, name, file: relFile, kind: g === 'browser' ? 'e2e' : g === 'perf' ? 'perf' : 'node', uids: meta.uids, acceptance: meta.acceptance };
    // Round4 5W：浏览器 e2e / perf 默认退役（不执行、不占锁）；显式 ACT1_R4_BROWSER=1 才可短冒烟
    if (R4_BROWSER_RETIRED && (g === 'browser' || g === 'perf')) {
      entry.retired = true;
      entry.retireReason = R4_RETIRED_REASON;
    }
    out.push(entry);
  };
  if (want('unit')) for (const f of groups.unit) add('unit', f);
  if (want('struct')) for (const f of groups.struct) add('struct', f);
  if (want('legacy')) for (const f of groups.legacy) add('legacy', f);
  if (want('browser')) for (const f of groups.browser) add('browser', f);
  if (want('perf')) for (const f of groups.perf) add('perf', f);
  return out;
}

function targeted(code) { return code.split(',').map((s) => s.trim()).filter(Boolean); }

let targets;
if (only === 'node') targets = entriesFor(['unit', 'struct', 'legacy']);
else if (only === 'browser') targets = entriesFor(['browser']);
else if (only === 'unit') targets = entriesFor(['unit']);
else if (only === 'perf') targets = entriesFor(['perf']);
else targets = entriesFor(['unit', 'struct', 'legacy', 'browser']);

if (args.list) {
  console.log(`共 ${targets.length} 条门禁：`);
  for (const t of targets) console.log(`  [${t.group.padEnd(7)}] ${t.file.padEnd(46)} ${t.kind.padEnd(4)} U-ID: ${t.uids.join(',') || '—'}  ${t.acceptance}${t.retired ? '  ⏭ RETIRED(Round4 5W)' : ''}`);
  process.exit(0);
}

// ---------------------------------------------------------------- 执行
const activeTargets = targets.filter((t) => !t.retired);
const needsBrowser = activeTargets.some((t) => t.group === 'browser' || t.kind === 'perf');
const browserLocked = chromeBaseline >= 0;
let browserSkipReason = null;
if (needsBrowser && !browserLocked) {
  browserSkipReason = '浏览器组必须在 run-browser-test.ps1 里跑（全局串行锁）：pwsh -File E:\\Integration\\_work\\tools\\run-browser-test.ps1 -Name qa-runall -MaxWaitSec 1500 -Command "node <abs>/test/run-all.mjs --only=browser"';
}

const build = buildInfo();
const src = srcFingerprint();
const envInfo = {
  node: process.version, platform: process.platform, startedAt: new Date().toISOString(),
  sceneDir: SCENE, roundId: ROUND_ID, label, only, grep: args.grep || null,
  build, src, chromeBaseline, contended,
  timingReliable: !contended && chromeBaseline >= 0,
  evidenceDir: path.relative(REPO, ROUND_DIR).replace(/\\/g, '/'),
};

function timeoutFor(t) {
  if (t.name.includes('fullflow')) return 480000;
  if (t.name.includes('stability')) return (Number(args.seconds || process.env.STABILITY_SEC || 300) + 180) * 1000;
  if (t.group === 'browser' || t.kind === 'perf') return 300000;
  return 120000;
}

function childArgsFor(t) {
  const a = [];
  if (t.name === 'stability' && args.seconds) a.push('--seconds=' + args.seconds);
  if (args.url) a.push('--url=' + args.url);
  if (args.preview) a.push('--preview');
  if (t.kind === 'perf') { a.push('--warmup=' + (args.warmup || 10)); a.push('--sample=' + (args.sample || 20)); if (args.out) a.push('--out=' + args.out); }
  return a;
}

function parseResultFromOutput(stdout, exitCode) {
  const m = [...stdout.matchAll(/^##RESULT##(\{.*\})$/gm)].pop();
  if (m) {
    try { return JSON.parse(m[1]); } catch (e) { /* fallthrough */ }
  }
  // 既有纯 node 门禁没有 ##RESULT##：用退出码 + 末行判定
  const lastLines = stdout.trim().split('\n').filter(Boolean).slice(-3).join(' | ');
  const unitM = /\[unit\][^:]*:\s*(PASS|FAIL)\s+(\d+)\/(\d+)/.exec(stdout);
  const numbers = {};
  if (unitM) { numbers.assertions = Number(unitM[3]); numbers.assertionsPassed = Number(unitM[2]); }
  return {
    name: null, kind: 'node', pass: exitCode === 0, status: exitCode === 0 ? 'pass' : 'fail',
    checks: [], numbers, evidence: [], notes: lastLines ? [lastLines.slice(0, 300)] : [], error: exitCode === 0 ? null : `exit=${exitCode}`,
    legacyRunner: true,
  };
}

function runOne(t) {
  return new Promise((resolve) => {
    const abs = path.join(SCENE, t.file);
    const logFile = path.join(LOGS_DIR, t.name + '.log');
    const out = fs.createWriteStream(logFile, { flags: 'w' });
    const env = { ...process.env, ACT1_EVIDENCE_DIR: path.join(TESTS_DIR, t.name) };
    fs.mkdirSync(env.ACT1_EVIDENCE_DIR, { recursive: true });
    const t0 = Date.now();
    let finished = false;
    let stdout = '';
    let child = null;
    const done = (result) => {
      if (finished) return;
      finished = true;
      clearTimeout(killer);
      resolve({ ...result, ms: Date.now() - t0, log: path.relative(REPO, logFile).replace(/\\/g, '/') });
    };
    if (!fs.existsSync(abs)) {
      out.write(`[run-all] 文件不存在: ${t.file}\n`); out.end();
      return done({ name: t.name, pass: false, status: 'pending', checks: [], numbers: {}, evidence: [], notes: [`文件不存在：${t.file}（可能已随重写移动/废弃）`], error: null, legacyRunner: true });
    }
    child = spawn(process.execPath, [abs, ...childArgsFor(t)], { cwd: SCENE, env, windowsHide: true });
    child.stdout.on('data', (d) => { stdout += d; out.write(d); });
    child.stderr.on('data', (d) => { stdout += d; out.write(d); });
    const killer = setTimeout(() => {
      // 超时必须连子进程树一起杀（node → playwright → chrome），否则 chrome 残留 / 锁不释放
      // （2026-11-17 事故：内层脚本挂死 → wrapper 未 kill 子进程树 → 浏览器锁残留 12 分钟，全队阻塞）
      try {
        spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, timeout: 20000 });
      } catch (_) { /* 忽略 */ }
      try { child.kill('SIGKILL'); } catch (_) {}
      out.write(`\n[run-all] TIMEOUT ${timeoutFor(t)}ms -> taskkill tree pid=${child.pid}\n`);
      done({ name: t.name, pass: false, status: 'error', checks: [], numbers: {}, evidence: [], notes: [`超时 ${Math.round(timeoutFor(t) / 1000)}s（已 taskkill 进程树）`], error: 'timeout' });
    }, timeoutFor(t));
    child.on('close', (code) => {
      out.end();
      const parsed = parseResultFromOutput(stdout, code);
      const r = {
        name: t.name,
        kind: t.kind,
        pass: !!parsed.pass,
        status: parsed.status || (parsed.pass ? 'pass' : 'fail'),
        checks: parsed.checks || [],
        failed: parsed.failed || [],
        numbers: parsed.numbers || {},
        evidence: parsed.evidence || [],
        notes: parsed.notes || [],
        error: parsed.error || null,
        exitCode: code,
        legacyRunner: !!parsed.legacyRunner,
      };
      done(r);
    });
    child.on('error', (e) => {
      out.end();
      done({ name: t.name, pass: false, status: 'error', checks: [], numbers: {}, evidence: [], notes: [String(e)], error: String(e) });
    });
  });
}

function icon(status) { return status === 'pass' ? '✅' : status === 'pending' ? '🟡' : status === 'error' ? '💥' : status === 'retired' ? '⏭' : '❌'; }

async function main() {
  console.log(`\n==== act1 run-all · ${ROUND_ID} ====`);
  console.log(`only=${only} grep=${args.grep || '-'} node=${envInfo.node} chromeBaseline=${chromeBaseline} contended=${contended}`);
  console.log(`canonical: ${build.md5 || build.error} size=${build.size || '-'} mtime=${build.mtime || '-'}`);
  console.log(`newest src: ${src.newest || '-'} (${src.files || 0} files)`);
  console.log(`round dir: ${envInfo.evidenceDir}\n`);

  const retiredResults = targets.filter((t) => t.retired).map((t) => ({
    ...t, pass: true, status: 'retired', ms: 0, checks: [], numbers: {}, evidence: [], notes: [t.retireReason], error: null, log: null,
  }));
  if (retiredResults.length) console.log(`  ⏭  RETIRED ${retiredResults.length} 条浏览器 e2e/perf（Round4 5W 不维护；设 ACT1_R4_BROWSER=1 可显式短冒烟）\n`);
  const results = [...retiredResults];
  for (const t of activeTargets) {
    if (browserSkipReason && (t.group === 'browser' || t.kind === 'perf')) {
      results.push({ ...t, pass: false, status: 'skipped', ms: 0, checks: [], numbers: {}, evidence: [], notes: [browserSkipReason], error: 'not-locked', log: null });
      console.log(`  ⏭  [${t.group}] ${t.name} — SKIPPED（未拿浏览器锁）`);
      continue;
    }
    process.stdout.write(`  ▶ [${t.group}] ${t.name} ... `);
    const r = await runOne(t);
    results.push({ ...t, ...r });
    const extra = r.numbers && typeof r.numbers === 'object'
      ? Object.entries(r.numbers).filter(([k, v]) => ['bootMs', 'p50', 'p95', 'mean', 'tripDurationMs', 'durationSec', 'frames', 'sampleWallSec'].includes(k)).map(([k, v]) => `${k}=${typeof v === 'object' ? JSON.stringify(v).slice(0, 40) : v}`).join(' ')
      : '';
    console.log(`${icon(r.status)} ${r.status.toUpperCase()} ${r.ms}ms ${extra}`);
    if (r.status === 'pending' || r.status === 'fail' || r.status === 'error') {
      const why = r.notes && r.notes.length ? r.notes[0] : (r.error || '');
      if (why) console.log(`       → ${String(why).slice(0, 220)}`);
    }
  }

  const summary = { total: results.length, pass: 0, fail: 0, pending: 0, error: 0, skipped: 0, retired: RETIRED.length + retiredResults.length, byGroup: {} };
  for (const r of results) {
    if (r.status === 'retired') {
      summary.byGroup[r.group] = summary.byGroup[r.group] || { total: 0, pass: 0, retired: 0 };
      summary.byGroup[r.group].retired = (summary.byGroup[r.group].retired || 0) + 1;
      continue;
    }
    summary[r.status === 'pass' ? 'pass' : r.status === 'pending' ? 'pending' : r.status === 'error' ? 'error' : r.status === 'skipped' ? 'skipped' : 'fail']++;
    summary.byGroup[r.group] = summary.byGroup[r.group] || { total: 0, pass: 0 };
    summary.byGroup[r.group].total++;
    if (r.status === 'pass') summary.byGroup[r.group].pass++;
  }
  summary.durationMs = Date.now() - Date.parse(envInfo.startedAt);

  const payload = { kind: 'act1-gate-run', ...envInfo, finishedAt: new Date().toISOString(), summary, results, retired: [...RETIRED, ...retiredResults.map((r) => ({ name: r.name, file: r.file, reason: r.retireReason, retiredBy: 'qa-perf', at: '2026-11-18', replacement: ['node test/run-all.mjs --only=node', '用户自行 index 验收'] }))] };
  fs.writeFileSync(path.join(ROUND_DIR, 'results.json'), JSON.stringify(payload, null, 2));
  // 最新副本
  fs.mkdirSync(VERIFY, { recursive: true });
  fs.writeFileSync(path.join(VERIFY, 'results.json'), JSON.stringify(payload, null, 2));

  // RESULTS.md
  const md = [];
  md.push(`# act1 门禁结果 · ${ROUND_ID}`);
  md.push('');
  md.push(`- only=\`${only}\` grep=\`${args.grep || '-'}\``);
  md.push(`- canonical md5=\`${build.md5 || build.error}\` size=${build.size || '-'} mtime=${build.mtime || '-'}`);
  md.push(`- 最新 src：${src.newest || '-'}（${src.files || 0} 文件）`);
  md.push(`- chromeBaseline=${chromeBaseline} / contended=${contended} / timingReliable=${envInfo.timingReliable}`);
  md.push(`- 汇总：PASS ${summary.pass} / FAIL ${summary.fail} / PENDING ${summary.pending} / ERROR ${summary.error} / SKIPPED ${summary.skipped} / RETIRED ${summary.retired}（${(summary.durationMs / 1000).toFixed(1)}s）`);
  md.push('');
  md.push('| # | 状态 | 组 | 门禁 | U-ID | 验收 | ms | 关键数字 |');
  md.push('|---|---|---|---|---|---|---|---|');
  results.forEach((r, i) => {
    const keyNums = r.numbers && typeof r.numbers === 'object'
      ? Object.entries(r.numbers).filter(([k, v]) => typeof v !== 'object' && v != null && ['bootMs', 'tripDurationMs', 'durationSec', 'sizeMB', 'lagSec', 'p50Ms', 'frames', 'sampleWallSec'].includes(k))
        .map(([k, v]) => `${k}=${v}`).join(' ') : '';
    md.push(`| ${i + 1} | ${icon(r.status)} ${r.status} | ${r.group} | \`${r.file}\` | ${(r.uids || []).join(',') || '—'} | ${r.acceptance || ''} | ${r.ms} | ${keyNums} |`);
  });
  md.push('');
  md.push('## 失败/待实现明细');
  md.push('');
  const bad = results.filter((r) => r.status !== 'pass' && r.status !== 'retired');
  if (!bad.length) md.push('_无_');
  for (const r of bad) {
    md.push(`### ${icon(r.status)} ${r.name}（${r.status}）`);
    md.push(`- 文件：\`${r.file}\``);
    if (r.notes && r.notes.length) for (const n of r.notes.slice(0, 6)) md.push(`- 说明：${n}`);
    if (r.failed && r.failed.length) for (const f of r.failed.slice(0, 10)) md.push(`- 失败项：${f}`);
    if (r.error) md.push(`- error：${String(r.error).slice(0, 400)}`);
    if (r.log) md.push(`- 日志：\`${r.log}\``);
    md.push(`- 复现：\`node ${r.file}\`（浏览器组必须经 run-browser-test.ps1）`);
    md.push('');
  }
  md.push('## 复现命令');
  md.push('');
  md.push('```pwsh');
  md.push('# 纯 node 组（可直跑）');
  md.push(`node scenes/act1-phone/act1-scene/test/run-all.mjs --only=node --label=${label}`);
  md.push('# 浏览器组（唯一正确跑法：全局串行锁）');
  md.push(`pwsh -File E:\\Integration\\_work\\tools\\run-browser-test.ps1 -Name qa-runall -MaxWaitSec 1500 -Command "node E:\\Integration\\scenes\\act1-phone\\act1-scene\\test\\run-all.mjs --only=browser --label=${label}"`);
  md.push('```');
  const mdPath = path.join(ROUND_DIR, 'RESULTS.md');
  fs.writeFileSync(mdPath, md.join('\n'));
  fs.writeFileSync(path.join(VERIFY, 'RESULTS.md'), md.join('\n'));

  console.log(`\n==== 汇总 ====`);
  console.log(`PASS ${summary.pass} / FAIL ${summary.fail} / PENDING ${summary.pending} / ERROR ${summary.error} / SKIPPED ${summary.skipped} / RETIRED ${summary.retired}  (${(summary.durationMs / 1000).toFixed(1)}s)`);
  for (const [g, s] of Object.entries(summary.byGroup)) console.log(`  ${g}: ${s.pass}/${s.total}${s.retired ? '（retired ' + s.retired + '）' : ''}`);
  console.log(`results -> ${path.relative(REPO, path.join(ROUND_DIR, 'results.json'))}`);
  console.log(`report  -> ${path.relative(REPO, mdPath)}`);
  if (browserSkipReason) {
    console.log(`\n⚠ 浏览器组被跳过：${browserSkipReason}`);
    process.exit(2);
  }
  const ok = summary.fail === 0 && summary.error === 0 && summary.pending === 0;
  process.exit(ok ? 0 : 1);
}

main().catch((e) => { console.error('FATAL', e); process.exit(1); });