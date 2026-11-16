// 诊断：底层走廊里，玩家前后两侧的灯到底有没有被拉开
import { chromium } from 'playwright-core';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const browser = await chromium.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-sandbox', '--allow-file-access-from-files'],
});
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto('file:///' + path.join(ROOT, 'index.html').replace(/\\/g, '/') + '?dpr=1&sun=manual', { waitUntil: 'load', timeout: 60000 });
await page.waitForFunction(() => !!window.__TEST?.messages, { timeout: 30000 });
await page.click('#enterBtn');
await page.waitForFunction(() => window.__TEST.input.keysEnabled, { timeout: 90000 });

const r = await page.evaluate(async () => {
  const T = window.__TEST;
  T.env.setT(0.17); // 入夜
  // 直接进入最终阶段：beat 2（一楼），state 2
  T.narrative.beat = 2;
  T.narrative.state = 2;
  T.narrative._finStarted = true;
  T.beacon.show(200, 18.4, 12, 1.2);   // 光点摆在玩家前方
  T.player.setPose(100, 0, 12, -Math.PI / 2, 0.02);
  await T.waitFrames(60);

  const rows = [];
  for (const rec of T.world.chunks.values()) {
    if (!rec.lampMaterial) continue;
    const cx = (rec.cx + 0.5) * 24;
    rows.push({
      cx: +cx.toFixed(0),
      rel: +(cx - 100).toFixed(0),
      r: +rec.lampMaterial.color.r.toFixed(3),
      sensor: +(rec.sensor ?? 0).toFixed(2),
      guide: rec.guide === undefined ? null : +rec.guide.toFixed(2),
    });
  }
  rows.sort((a, b) => a.cx - b.cx);
  return {
    state: T.narrative.state,
    beat: T.narrative.beat,
    beaconX: +T.beacon.pos.x.toFixed(0),
    playerX: +T.player.pos.x.toFixed(0),
    floor: Math.round(T.player.pos.y / 4.2),
    rows: rows.filter((x) => Math.abs(x.rel) <= 120),
  };
});
console.log('state', r.state, 'beat', r.beat, 'floor', r.floor, 'player', r.playerX, 'beacon', r.beaconX);
for (const x of r.rows) console.log(`cx=${String(x.cx).padStart(4)} rel=${String(x.rel).padStart(4)} r=${x.r} sensor=${x.sensor} guide=${x.guide}`);
await page.screenshot({ path: path.join(ROOT, 'screenshots', 'shot-lampguide.png') });
await browser.close();
