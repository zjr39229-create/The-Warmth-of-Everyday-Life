// spawn check: position + intro camera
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
await page.waitForFunction(() => !!window.__TEST?.phone?.ready, { timeout: 30000 });

const before = await page.evaluate(() => {
  const p = window.__TEST.player;
  return { x: +p.pos.x.toFixed(2), y: +p.pos.y.toFixed(1), z: +p.pos.z.toFixed(2), pitch: +p.pitch.toFixed(2) };
});
console.log('spawn:', JSON.stringify(before));
console.log('  floor 4 ?', before.y === 16.8 ? 'PASS' : 'FAIL');
console.log('  in room ?', before.z > 18 && before.z < 23 ? 'PASS' : 'FAIL');
console.log('  window side ?', before.z > 20 ? 'PASS' : 'FAIL');

await page.click('#enterBtn');
await page.waitForTimeout(1200);
// 抬头动画进行中：手机应该还是收起的
const mid = await page.evaluate(() => ({
  raise: +window.__TEST.phone.raise.toFixed(2),
  pitch: +window.__TEST.player.pitch.toFixed(2),
}));
await page.screenshot({ path: path.join(ROOT, 'screenshots', 'shot-intro-raising.png') });
await page.waitForTimeout(5000);

const after = await page.evaluate(() => ({
  pitch: +window.__TEST.player.pitch.toFixed(2),
  raise: +window.__TEST.phone.raise.toFixed(2),
  override: !!window.__TEST.player.lookOverride,
  canUse: !!window.__TEST.phone._canUse,
}));
console.log('intro mid :', JSON.stringify(mid), mid.raise < 0.1 ? 'PASS 手机收起' : 'FAIL');
console.log('after intro:', JSON.stringify(after));
console.log('  phone popped up ?', after.raise > 0.9 ? 'PASS' : 'FAIL');
console.log('  mouse returned ?', !after.override ? 'PASS' : 'FAIL');
console.log('  pitch ~ -0.30 ?', Math.abs(after.pitch + 0.3) < 0.09 ? 'PASS' : 'FAIL');
console.log('  E available ?', after.canUse ? 'PASS' : 'FAIL');

await page.evaluate(async () => {
  window.__TEST.hideUI();
  await window.__TEST.waitFrames(15);
});
await page.screenshot({ path: path.join(ROOT, 'screenshots', 'shot-spawn.png') });
await browser.close();
console.log('saved shot-spawn.png');
