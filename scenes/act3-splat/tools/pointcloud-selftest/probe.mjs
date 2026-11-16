// 通用点云道具自查 · 探针（任何一幕都能用）
//
// 作用：把"被检道具"单独渲染出来（黑底/洋红底 + 关后期），再渲染一张"没有它"的对照，
//       截图 + 采集页面里的点云统计（可选），交给 report.py 量 bbox / 连通域 / 点径一致性。
//
// 用法（示例：第三幕手机）：
//   node tools/pointcloud-selftest/probe.mjs \
//     --url http://127.0.0.1:8123/scenes/act3-splat/viewer.html \
//     --query "scene=0&hud=0&dprMax=1" \
//     --shot enter \
//     --isolate "flatbg=1&post=0&rays=0&dof=0&bloom=0&screen=0" \
//     --hide "phone=0" \
//     --stats "window.__act3.phoneStats()" \
//     --out _work/shots/selftest-act3-phone
//
// 若产品没有"隔离渲染"开关（flatbg / solo 之类），用 --hide 的差分模式也能算
// （report.py --mode diff），但要求道具与背景颜色差异足够大，否则会出现"同色假洞"。
//
// --stats 约定：页面里可求值的表达式，返回对象，最好包含：
//   { count, sizeOverSpacing:{min,p50,max}, maxOutsideBody_mm?, pointsOutside1mm? }
// 没有这个 hook 也能出 bbox/连通域/outside 三项，点径一致性会标 N/A。
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire('E:/Integration/scenes/act1-phone/act1-scene/package.json');
const { chromium } = require('playwright-core');

const argv = process.argv.slice(2);
const arg = (name, def = null) => {
  const i = argv.indexOf('--' + name);
  return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : def;
};
const flag = (name) => argv.includes('--' + name);

const URL = arg('url') || process.env.ACT3_URL || 'http://127.0.0.1:8123/scenes/act3-splat/viewer.html';
const BASE_QUERY = arg('query', '');
const SHOT = arg('shot', '');
const ISOLATE = arg('isolate', '');
const HIDE = arg('hide', '');
const STATS = arg('stats', '');
const OUT = arg('out', '_work/shots/selftest');
const SELECT = arg('select', '#c');
const VIEWPORT = arg('viewport', '1280x720');
const DPR_MAX = arg('dprmax', '1');
const READY = arg('ready', "(()=>{const p=document.getElementById('pick');return !!p && getComputedStyle(p).display==='none';})()");
const CHROME = process.env.ACT3_CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const WAIT = Number(arg('wait', '400'));
const OFFLINE = flag('offline') || !!process.env.ACT3_OFFLINE;

const [vw, vh] = VIEWPORT.split('x').map(Number);
const dir = path.resolve(OUT);
fs.mkdirSync(dir, { recursive: true });

const qs = (...parts) => parts.filter(Boolean).join('&');
const pageUrl = (extra) => `${URL}?${qs(BASE_QUERY, SHOT ? 'shot=' + SHOT : '', `dprMax=${DPR_MAX}`, extra)}`;

const browser = await chromium.launch({
  executablePath: CHROME,
  args: ['--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox'],
});
const result = { config: { URL, BASE_QUERY, SHOT, ISOLATE, HIDE, STATS, VIEWPORT, mode: ISOLATE ? 'isolate' : 'diff' }, stats: null, errors: [] };
try {
  const page = await browser.newPage({ viewport: { width: vw, height: vh } });
  page.on('pageerror', (e) => result.errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') result.errors.push('console: ' + m.text()); });

  const load = async (extra, name, { full = true, element = false } = {}) => {
    await page.goto(pageUrl(extra), { waitUntil: 'load', timeout: 180000 });
    if (READY) {
      try { await page.waitForFunction(READY, null, { timeout: 180000 }); } catch (e) { result.errors.push('ready timeout: ' + name); }
    }
    await page.waitForTimeout(WAIT);
    if (element) {
      const el = await page.$(SELECT);
      if (el) await el.screenshot({ path: path.join(dir, name) });
    } else if (full) {
      await page.screenshot({ path: path.join(dir, name) });
    }
    if (STATS && !OFFLINE) {
      try { return await page.evaluate(STATS); } catch (e) { result.errors.push('stats: ' + e.message); return null; }
    }
    return null;
  };

  // 1) 隔离渲染（黑/洋红底、无后期）：只留道具
  result.stats = await load(ISOLATE, 'isolated.png', { element: true });
  // 2) 无道具对照（差分模式用）
  if (HIDE) await load(HIDE, 'without.png');
  fs.writeFileSync(path.join(dir, 'probe.json'), JSON.stringify(result, null, 1));
  console.log('PROBE ' + JSON.stringify({ out: dir, stats: result.stats ? 'ok' : 'none', errors: result.errors }));
} finally {
  await browser.close();
}
if (result.errors.length) process.exitCode = 1;
