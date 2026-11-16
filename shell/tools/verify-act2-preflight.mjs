// act2 预检（10s）：在 fullflow 之前确认 act2 当前可用，避免队友边改边存时白等 50s。
// 判据：pageerror=0 且稳定钩子 window.__act2.interact 存在；失败直接报“act2 当前不可用（可能正在改）”。
// 用法：pwsh -File _work/tools/run-browser-test.ps1 -Name shell -TimeoutSec 120 -Command "node E:\Integration\shell\tools\verify-act2-preflight.mjs"
import { chromium } from './_playwright.mjs';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(here, '..', '..');
const ACT2 = path.join(REPO, 'scenes', 'act2-noodles', 'act2-runtime');
const md5 = (p) => { try { return crypto.createHash('md5').update(fs.readFileSync(p)).digest('hex').toUpperCase(); } catch (e) { return null; } };
const ACT1 = path.join(REPO, 'scenes', 'act1-phone', 'act1-scene', 'index.html');
const build = {
  act1: { file: 'scenes/act1-phone/act1-scene/index.html', md5: md5(ACT1), mtime: (() => { try { return fs.statSync(ACT1).mtime.toISOString(); } catch (e) { return null; } })() },
  act2Index: { file: 'scenes/act2-noodles/act2-runtime/index.html', md5: md5(path.join(ACT2, 'index.html')), mtime: (() => { try { return fs.statSync(path.join(ACT2, 'index.html')).mtime.toISOString(); } catch (e) { return null; } })() },
  act2Main: { file: 'scenes/act2-noodles/act2-runtime/src/main.js', md5: md5(path.join(ACT2, 'src', 'main.js')), mtime: (() => { try { return fs.statSync(path.join(ACT2, 'src', 'main.js')).mtime.toISOString(); } catch (e) { return null; } })() },
};
const report = { kind: 'act2-preflight', at: new Date().toISOString(), build, chromeBaseline: Number(process.env.DSH_CHROME_COUNT || 0), errors: [], pass: false };
report.contended = report.chromeBaseline > 4;

const browser = await chromium.launch({
  executablePath: process.env.CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: true,
  args: ['--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox', '--no-sandbox', '--autoplay-policy=no-user-gesture-required'],
});
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
page.on('pageerror', (e) => report.errors.push({ type: 'pageerror', msg: String(e), stack: String((e && e.stack) || '').slice(0, 1200) }));
page.on('console', (m) => { if (m.type() === 'error') report.errors.push({ type: 'console', msg: m.text().slice(0, 300) }); });

let hook = null;
try {
  await page.goto(`http://127.0.0.1:8134/scenes/act2-noodles/act2-runtime/?glass=0&hud=0&preload=1&r=${Date.now()}`, { waitUntil: 'domcontentloaded', timeout: 10000 });
  await page.waitForFunction(() => !!(window.__act2 && window.__act2.interact && window.__act2.stage), null, { timeout: 10000, polling: 100 });
  hook = await page.evaluate(() => ({
    hasAct2: !!window.__act2,
    hasInteract: !!(window.__act2 && window.__act2.interact),
    hasStage: !!(window.__act2 && window.__act2.stage),
    timingsReady: !!(window.__timings && window.__timings.ready),
    readyState: document.readyState,
    prompt: (document.querySelector('#prompt') && document.querySelector('#prompt').textContent || '').trim(),
  }));
  report.hook = hook;
  report.pass = report.errors.filter((e) => e.type === 'pageerror').length === 0 && hook.hasAct2 && hook.hasInteract && hook.hasStage;
} catch (e) {
  report.error = String(e).slice(0, 500);
  report.pass = false;
} finally {
  await page.screenshot({ path: path.join(REPO, 'shell', 'screenshots', 'act2-preflight.png') }).catch(() => {});
  await browser.close();
}
report.failed = !report.pass;
fs.writeFileSync(path.join(REPO, 'shell', 'verify-act2-preflight.json'), JSON.stringify(report, null, 2));
if (report.pass) {
  console.log('[act2-preflight] PASS', JSON.stringify({ build: build.act2Main.md5, hook: report.hook }));
} else {
  console.log('[act2-preflight] FAIL：act2 当前不可用（可能是队友正在改）');
  console.log(JSON.stringify({ error: report.error, errors: report.errors.slice(0, 5), hook: report.hook }, null, 1));
}
process.exit(report.pass ? 0 : 1);
