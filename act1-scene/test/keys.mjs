// 键盘解禁时机：点"进入"并且入场动画结束后才响应 WASD / Q / E
import { chromium } from 'playwright-core';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const browser = await chromium.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-sandbox', '--allow-file-access-from-files'],
});
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto('file:///' + path.join(ROOT, 'index.html').replace(/\\/g, '/') + '?dpr=1', { waitUntil: 'load', timeout: 60000 });
await page.waitForFunction(() => !!window.__TEST?.phone?.ready, { timeout: 30000 });

const posOf = () => page.evaluate(() => ({ x: window.__TEST.player.pos.x, z: window.__TEST.player.pos.z }));
const dist = (a, b) => +Math.hypot(b.x - a.x, b.z - a.z).toFixed(2);

// ---- 点开始之前 ----
const k0 = await page.evaluate(() => window.__TEST.input.keysEnabled);
const a = await posOf();
await page.keyboard.down('KeyW');
await page.evaluate(() => window.__TEST.waitFrames(20));
await page.keyboard.up('KeyW');
const b = await posOf();
await page.keyboard.press('KeyQ');
await page.evaluate(() => window.__TEST.waitFrames(2));
const raiseBefore = await page.evaluate(() => window.__TEST.phone.raiseTarget);

console.log('点开始前 keysEnabled:', k0, k0 === false ? 'PASS' : 'FAIL');
console.log('点开始前按 W 位移:', dist(a, b), 'm', dist(a, b) < 0.02 ? 'PASS 不动' : 'FAIL 动了');
console.log('点开始前按 Q, raiseTarget:', raiseBefore, raiseBefore === 0 ? 'PASS 不响应' : 'FAIL 响应了');

// ---- 点开始之后 ----
await page.click('#enterBtn');
await page.waitForFunction(() => window.__TEST.input.keysEnabled, { timeout: 60000 });
const c = await posOf();
await page.keyboard.down('KeyW');
await page.evaluate(() => window.__TEST.waitFrames(20));
await page.keyboard.up('KeyW');
const d = await posOf();
await page.keyboard.press('KeyQ');
await page.evaluate(() => window.__TEST.waitFrames(2));
const raiseAfter = await page.evaluate(() => window.__TEST.phone.raiseTarget);

console.log('入场结束后按 W 位移:', dist(c, d), 'm', dist(c, d) > 0.05 ? 'PASS 能走' : 'FAIL');
console.log('入场结束后按 Q, raiseTarget:', raiseAfter, raiseAfter === 0 ? 'PASS 能收起' : 'FAIL');

await browser.close();
