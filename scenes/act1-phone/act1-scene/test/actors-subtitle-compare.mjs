// 两套字幕同框对比（hei 第一幕 / song 第二幕）—— 验证"同一台发射器、两套风格参数"
//
//   pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name act1-actors -Command "node test/actors-subtitle-compare.mjs"
//   产出：.tmp/actors-mock/subtitle-styles-compare.png（1280×720）
import { chromium } from 'playwright-core';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const MOCK = path.join(ROOT, '.tmp', 'actors-mock');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
fs.mkdirSync(MOCK, { recursive: true });
const browser = await chromium.launch({
  executablePath: CHROME,
  args: ['--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox', '--allow-file-access-from-files'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
let fail = 0;
try {
  await page.goto('file:///' + path.join(ROOT, 'index.html').replace(/\\/g, '/') +
    '?dpr=1&phone=0&screen=0&sun=manual', { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction(() => !!window.__ACTORS && !!window.__TEST, { timeout: 30000 });
  const info = await page.evaluate(async () => {
    const T = window.__TEST;
    T.hideUI(); T.skipFade();
    T.teleport(5, 0, 2, -Math.PI / 2, -0.04);
    await T.waitChunks(40);
    T.freezeHandheld(true);
    await T.waitFrames(8);
    const S = window.__ACTORS.subtitles;
    S.clear();
    // 同一台发射器：hei 大字（第一幕）+ song 长句（第二幕），都用负 delay 定格在清晰段
    S.emit({ text: '小心点', screen: { x: 640, y: 300 }, style: 'hei', delay: -0.45, life: 8, overrides: { drift: 0 } });
    S.emit({ text: '晚上吃夜宵来不来？', screen: { x: 640, y: 520 }, style: 'song', delay: -1.05, life: 8, overrides: { drift: 0 } });
    // 再来一条撞人灰影做背景参照（head 锚点）
    const A = window.__ACTORS;
    A.shadows.autoSpawn = false;
    A.shadows.peds.forEach((p) => { p.active = false; p.alpha = 0; });
    A.shadows.forceSpawn({ dx: 4.6, lane: -0.5, dir: -1, speed: 0.8 });
    await T.waitFrames(4);
    return {
      styles: window.SubtitleCore ? Object.keys(window.SubtitleCore.STYLES) : [],
      stats: S.getStats(),
    };
  });
  await page.screenshot({ path: path.join(MOCK, 'subtitle-styles-compare.png') });
  const exists = fs.existsSync(path.join(MOCK, 'subtitle-styles-compare.png'));
  console.log((exists && info.stats.length === 2 ? 'PASS' : 'FAIL') +
    '  两套字幕同框对比图  — ' + JSON.stringify(info.stats));
  if (!exists || info.stats.length !== 2) fail++;
} catch (e) {
  console.log('ERROR', e && e.message ? e.message : e);
  fail++;
} finally {
  if (errors.length) console.log('page errors:', errors.slice(0, 6).join(' | '));
  await browser.close();
  console.log(fail ? 'FAIL' : 'OK');
  process.exit(fail ? 1 : 0);
}
