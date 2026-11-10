// 拍一张入夜后、走廊灯亮着时的光点 + 灯光引导
import { chromium } from 'playwright-core';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const browser = await chromium.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-sandbox', '--allow-file-access-from-files'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto('file:///' + path.join(ROOT, 'index.html').replace(/\\/g, '/') + '?dpr=1&sun=manual', { waitUntil: 'load', timeout: 60000 });
await page.waitForFunction(() => !!window.__TEST?.phone?.ready, { timeout: 30000 });
await page.click('#enterBtn');
await page.waitForFunction(() => window.__TEST.input.keysEnabled, { timeout: 90000 });

await page.evaluate(async () => {
  const T = window.__TEST;
  // 入夜
  T.env.setT(0.17);
  // 手动摆一个目标：三楼走廊尽头方向
  T.narrative.started = true;
  T.narrative.state = 0;
  T.narrative.beat = 0;
  T.beacon.show(98, 12.6 + 1.6, 12, 1.2);
  // 收起手机，站到三楼走廊（x=50 属于 cx=2 的普通教室区块，不是楼梯间）
  T.phone._using = false;
  T.phone._use = 0;
  T.phone.raiseTarget = 0;
  T.phone.raise = 0;
  T.player.setPose(50, 12.6, 12, -Math.PI / 2, 0.02);
  await T.waitFrames(60);
});
await page.screenshot({ path: path.join(ROOT, 'screenshots', 'shot-beacon.png') });
const info = await page.evaluate(() => ({
  raise: +window.__TEST.phone.raise.toFixed(2),
  fade: +window.__TEST.beacon.fade.toFixed(2),
  lampSample: [...window.__TEST.narrative ? [] : []],
}));
console.log(JSON.stringify(info));
await browser.close();
