// 摔倒前置段取证：触发 trip 后按 trip.t 采 3 帧（静止 → 倒 60% 停住 → 回正）
//
//   node test/actors-trip-pre-capture.mjs
// 出图：.tmp/actors-mock/pre-0/1/2.png（后续可用 python 拼成一张对照图）
import { chromium } from 'playwright-core';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const MOCK = path.join(ROOT, '.tmp', 'actors-mock');
fs.mkdirSync(MOCK, { recursive: true });
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const browser = await chromium.launch({
  executablePath: CHROME,
  args: ['--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox', '--allow-file-access-from-files'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const wait = (n) => page.evaluate((k) => window.__TEST.waitFrames(k), n);

try {
  await page.goto('file:///' + path.join(ROOT, 'index.html').replace(/\\/g, '/') +
    '?trip=v1&dpr=1&phone=0&screen=0&sun=manual', { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction(() => !!window.__TEST && !!window.__ACTORS, { timeout: 30000 });
  await page.evaluate(async () => {
    const T = window.__TEST;
    T.hideUI(); T.skipFade();
    const cx = 7, f = 2;
    T.setPose((cx + 0.5) * 24, f * 4.2, 14.68, Math.PI, -0.20);
    await T.waitChunks(30);
    await T.waitFrames(8);
    T.narrative.stairInfo = {
      ok: true, forced: false, column: 7,
      targets: [{ x: (cx + 0.5) * 24, z: 14.68, f, kind: 'stair' }],
    };
    // 让黑体字幕/UI 都不出现，只留画面（前置段取证）
    T.narrative.triggerTrip('capture-pre');
  });
  // 前置段三个关键姿势：静止 / 倒下去停住（那一"顿"）/ 回一点
  const targets = [0.04, 0.22, 0.34];
  const names = ['pre-0-still', 'pre-1-dip', 'pre-2-recover'];
  for (let i = 0; i < targets.length; i++) {
    // 逐帧推进到目标 t（trip.t 是模拟时间，不依赖真实帧率）
    for (let k = 0; k < 600; k++) {
      const t = await page.evaluate(() => window.__ACTORS.trip.t);
      if (t >= targets[i]) break;
      await wait(1);
    }
    // 截图本身要 200~400ms 真实时间：先把 trip 的时间流速降到 2%，
    // 让相机姿态在截图期间基本停住（否则会冲过前置段）
    await page.evaluate(() => {
      const A = window.__ACTORS;
      window.__origTripUpdate = A.trip.update;
      const orig = A.trip.update.bind(A.trip);
      A.trip.update = (dt) => orig(dt * 0.02);
    });
    await wait(2);
    const info = await page.evaluate(() => ({
      t: +window.__ACTORS.trip.t.toFixed(3),
      y: +window.__TEST.engine.camera.position.y.toFixed(3),
      roll: +window.__TEST.engine.camera.rotation.z.toFixed(4),
      pitch: +window.__TEST.engine.camera.rotation.x.toFixed(4),
    }));
    await page.screenshot({ path: path.join(MOCK, `${names[i]}.png`) });
    await page.evaluate(() => { window.__ACTORS.trip.update = window.__origTripUpdate; });
    console.log(`shot ${names[i]}`, JSON.stringify(info));
  }
  console.log('PRE-FRAMES OK');
} catch (e) {
  console.log('ERROR', e && e.message ? e.message : e);
  process.exitCode = 1;
} finally {
  if (errors.length) console.log('page errors:', errors.slice(0, 4).join(' | '));
  await browser.close();
  process.exit(process.exitCode || 0);
}
