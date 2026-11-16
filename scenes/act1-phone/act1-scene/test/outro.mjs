// S7：黑场转场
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
await page.goto('file:///' + path.join(ROOT, 'index.html').replace(/\\/g, '/') + '?dpr=1', { waitUntil: 'load', timeout: 60000 });
await page.waitForFunction(() => !!window.__TEST?.story, { timeout: 30000 });

// 摆到玩手机姿态并充好电，然后让电量掉到 0
await page.evaluate(async () => {
  const T = window.__TEST;
  T.hideUI(); T.skipFade();
  T.player.setPose(T.player.pos.x, T.player.feet, T.player.pos.z, 0.9, -0.4);
  await T.waitFrames(6);
  if (!T.phone._using) T.phone.toggleUse();
  await T.waitFrames(30);
  T.story.battery = 0.02;
});

const samples = [];
for (let i = 0; i < 26; i++) {
  await page.waitForTimeout(450);
  const s = await page.evaluate(() => {
    const T = window.__TEST;
    const el = document.querySelector('.screen-overlay');
    return {
      fade: +T.post.fade.toFixed(2),
      exp: +T.post.exposureScale.toFixed(3),
      screenOpacity: el ? +(+getComputedStyle(el).opacity).toFixed(2) : null,
      phoneExp: +T.phone.renderer.toneMappingExposure.toFixed(2),
      ended: document.body.classList.contains('act1-ended'),
    };
  });
  samples.push(s);
  if (i === 5) await page.screenshot({ path: path.join(ROOT, 'screenshots', 'shot-outro-1.png') });
  if (i === 11) await page.screenshot({ path: path.join(ROOT, 'screenshots', 'shot-outro-2.png') });
  if (s.ended) break;
}
console.log('tick  fade  exposure  screenOpacity  phoneExp  ended');
samples.forEach((s, i) =>
  console.log(String(i).padEnd(4), String(s.fade).padEnd(5), String(s.exp).padEnd(9), String(s.screenOpacity).padEnd(14), String(s.phoneExp).padEnd(9), s.ended)
);
const fades = samples.map((s) => s.fade);
const mono = fades.every((v, i) => i === 0 || v <= fades[i - 1] + 0.01);
console.log('fade 单调递减?', mono ? 'PASS' : 'FAIL');
console.log('最终全黑?', samples.at(-1).fade === 0 ? 'PASS' : 'FAIL');
await page.screenshot({ path: path.join(ROOT, 'screenshots', 'shot-outro-3.png') });
await browser.close();
console.log('saved shot-outro-1/2/3');
