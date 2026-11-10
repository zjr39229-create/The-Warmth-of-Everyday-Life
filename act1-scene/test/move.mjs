// 出生点能不能走动。按帧数推进，不受无头环境低帧率影响。
// 分别测「前进 W」和「左移 A」：这条过道沿 Z 延伸，横向应该是通的。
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
await page.goto('file:///' + path.join(ROOT, 'index.html').replace(/\\/g, '/') + '?phone=0&screen=0', {
  waitUntil: 'load',
  timeout: 60000,
});
await page.waitForFunction(() => !!window.__TEST, { timeout: 30000 });
await page.click('#enterBtn');
// 键盘要等入场动画结束才解禁
await page.waitForFunction(() => window.__TEST.input.keysEnabled, { timeout: 60000 });
await page.evaluate(() => window.__TEST.waitFrames(4));

const pos = () => page.evaluate(() => ({ x: window.__TEST.player.pos.x, z: window.__TEST.player.pos.z }));

async function walk(key, frames = 30) {
  const a = await pos();
  await page.keyboard.down(key);
  await page.evaluate((n) => window.__TEST.waitFrames(n), frames);
  await page.keyboard.up(key);
  const b = await pos();
  return +Math.hypot(b.x - a.x, b.z - a.z).toFixed(2);
}

const p0 = await pos();
console.log('spawn:', JSON.stringify({ x: +p0.x.toFixed(2), z: +p0.z.toFixed(2) }));
const w = await walk('KeyW');
console.log('W 前进 30 帧:', w, 'm');
await page.evaluate(() => window.__TEST.player.setPose(12.92, 16.8, 20.8, Math.PI / 2, -0.3));
await page.evaluate(() => window.__TEST.waitFrames(3));
const a = await walk('KeyA');
console.log('A 左移 30 帧:', a, 'm');
console.log(a > 1.0 ? 'PASS 过道可以横着走' : 'FAIL 还是被挡住');
await browser.close();
