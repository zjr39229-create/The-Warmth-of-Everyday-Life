// 探针：外壳 iframe 内 pointer lock 是否可用 → 第一幕能否转头/抬头
// 用法：pwsh -File _work/tools/run-browser-test.ps1 -Name lead-lock -Command "node _work/tools/probe-pointerlock.mjs"
import { launchTestBrowser } from '../../scenes/act1-phone/act1-scene/test/_browser.mjs';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(here, '..', '..');
const ACT1 = path.join(REPO, 'scenes', 'act1-phone', 'act1-scene', 'index.html');
const build = (() => {
  try {
    const st = fs.statSync(ACT1);
    return { file: 'scenes/act1-phone/act1-scene/index.html', size: st.size, mtime: st.mtime.toISOString(), md5: crypto.createHash('md5').update(fs.readFileSync(ACT1)).digest('hex').toUpperCase() };
  } catch (e) { return { error: String(e) }; }
})();
const URL = process.env.PROBE_URL || 'http://127.0.0.1:8134/shell/index.html';
const out = { kind: 'pointerlock', at: new Date().toISOString(), url: URL, build, chromeBaseline: Number(process.env.DSH_CHROME_COUNT || 0), steps: [] };
out.contended = out.chromeBaseline > 4;
const browser = await launchTestBrowser();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 160)); });

const log = (k, v) => { out.steps.push({ k, v }); console.log('[lock]', k, JSON.stringify(v)); };

await page.goto(URL, { waitUntil: 'load', timeout: 120000 });
await page.waitForTimeout(1500);

// 1) 点启动页（用真实鼠标事件，保证 requestPointerLock 有用户手势）
const enter = await page.locator('#enterBtn, #startcard button, #start button, .enter-btn').first();
const enterCount = await enter.count().catch(() => 0);
log('enterButtons', enterCount);
if (enterCount) { await enter.click({ force: true }).catch(() => {}); }
else { await page.mouse.click(640, 400); }
await page.waitForTimeout(4000);

// 2) 等 act1 iframe 出现
let frame = null;
for (let i = 0; i < 40; i++) {
  const f = page.frames().find((fr) => /act1-scene\/index\.html/.test(fr.url()));
  if (f) { frame = f; break; }
  await page.waitForTimeout(500);
}
log('act1Frame', frame ? frame.url().slice(0, 80) : null);
if (!frame) { console.log('[probe] NO ACT1 FRAME'); await browser.close(); process.exit(1); }

await frame.waitForFunction(() => !!(window.__TEST && window.__TEST.player), { timeout: 120000 }).catch(() => {});
await frame.waitForFunction(() => (window.__TEST?.frames || 0) > 30, { timeout: 120000 }).catch(() => {});

const st0 = await frame.evaluate(() => ({
  locked: !!document.pointerLockElement,
  inputLocked: !!(window.__TEST?.input?.locked),
  keysEnabled: !!(window.__TEST?.input?.keysEnabled),
  pitch: window.__TEST?.player?.pitch,
  ix: window.__PHONE_IX?.debug ? window.__PHONE_IX.debug() : null,
  allow: (() => { try { return window.frameElement?.getAttribute('allow'); } catch (e) { return 'cross-origin'; } })(),
}));
log('state0', st0);

// 3) 尝试在 iframe canvas 上真实点击 → 请求 pointer lock
await page.mouse.click(640, 360);
await page.waitForTimeout(800);
const canvasBox = await frame.evaluate(() => {
  const c = document.querySelector('canvas');
  if (!c) return null;
  const r = c.getBoundingClientRect();
  return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height };
});
log('canvasBox', canvasBox);
if (canvasBox) { await page.mouse.click(canvasBox.x, canvasBox.y); await page.waitForTimeout(800); }

const st1 = await frame.evaluate(() => ({
  locked: !!document.pointerLockElement,
  inputLocked: !!(window.__TEST?.input?.locked),
  pitch: window.__TEST?.player?.pitch,
}));
log('afterCanvasClick', st1);

// 4) 鼠标上移 → pitch 应上升
const pitchBefore = st1.pitch;
for (let i = 0; i < 25; i++) { await page.mouse.move(640, 360 - i * 6); await page.waitForTimeout(16); }
await page.waitForTimeout(300);
const st2 = await frame.evaluate(() => ({
  locked: !!document.pointerLockElement,
  inputLocked: !!(window.__TEST?.input?.locked),
  pitch: window.__TEST?.player?.pitch,
  targetPitch: window.__TEST?.player?.targetPitch,
  lookOverride: !!window.__TEST?.player?.lookOverride,
  ix: window.__PHONE_IX?.debug ? window.__PHONE_IX.debug() : null,
}));
log('afterMouseUp', { ...st2, pitchBefore, deltaPitch: st2.pitch - pitchBefore });

await page.screenshot({ path: '_work/tools/out-probe-lock.png' }).catch(() => {});
out.errs = errs;
const pass = (st2.locked || st2.inputLocked) && Math.abs(st2.pitch - pitchBefore) > 0.02;
out.result = { locked: st2.locked || st2.inputLocked, pitchBefore, pitchAfter: st2.pitch, deltaPitch: +(st2.pitch - pitchBefore).toFixed(3), pass };
out.pass = pass;
console.log('[lock] RESULT ' + JSON.stringify(out.result));
fs.writeFileSync(path.join(REPO, 'shell', 'verify-pointerlock.json'), JSON.stringify(out, null, 2));
await browser.close();
process.exit(pass ? 0 : 1);

