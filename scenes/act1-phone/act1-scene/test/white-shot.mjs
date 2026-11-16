// A1 验收：白色机身 vs 旧荧光绿（白墙教室背景），USE + HOLD 两姿态。
// 用法：node test/white-shot.mjs
// 输出：screenshots/shot-white-use.png / shot-white-use-zoom.png / shot-white-hold.png
//       screenshots/shot-green-use.png（对照，?phone=green）
import { chromium } from 'playwright-core';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = 'file:///' + path.join(ROOT, 'index.html').replace(/\\/g, '/') + '?dpr=1';

const browser = await chromium.launch({
  executablePath: CHROME,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-sandbox', '--allow-file-access-from-files'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const logs = [];
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') logs.push(`[error] ${m.text()}`); });

async function setup(url) {
  await page.goto(url, { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => !!window.__TEST?.phone?.ready, { timeout: 60000 });
  await page.evaluate(async () => {
    const T = window.__TEST;
    T.hideUI();
    T.skipFade();
    T.phone.setRaise(1);
    T.phone.raise = 1; // 跳过弹出动画，直接到位
    await T.waitFrames(2);
  });
}

async function pose(pitch, use) {
  await page.evaluate(async ({ pitch, use }) => {
    const T = window.__TEST;
    T.player.setPose(T.player.pos.x, T.player.feet, T.player.pos.z, T.player.yaw, pitch);
    await T.waitFrames(3);
    if (use && !T.phone._using) T.phone.toggleUse();
    if (!use && T.phone._using) T.phone.toggleUse();
    await T.waitFrames(14);
  }, { pitch, use });
}

/** 屏幕在页面里的包围盒（含 28px 留边），用于 zoom 截图 */
async function screenBox() {
  return page.evaluate(() => {
    const el = document.querySelector('.screen-overlay');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const pad = 46;
    return {
      x: Math.max(0, r.x - pad), y: Math.max(0, r.y - pad),
      width: Math.min(window.innerWidth, r.width + pad * 2),
      height: Math.min(window.innerHeight, r.height + pad * 2),
    };
  });
}

async function shot(name, zoom = false) {
  await page.waitForTimeout(300); // 让 CSS/贴图稳定（软渲染下一帧就够）
  if (zoom) {
    const b = await screenBox();
    if (b) await page.screenshot({ path: path.join(ROOT, 'screenshots', name), clip: b });
    else await page.screenshot({ path: path.join(ROOT, 'screenshots', name) });
  } else {
    await page.screenshot({ path: path.join(ROOT, 'screenshots', name) });
  }
  console.log('saved', name);
}

// ---------- 白色 ----------
await setup(BASE + '&phone=white');
await pose(-0.62, true);
await shot('shot-white-use.png');
await shot('shot-white-use-zoom.png', true);

await pose(0.02, false);
await shot('shot-white-hold.png');

// ---------- 绿色对照 ----------
await setup(BASE + '&phone=green');
await pose(-0.62, true);
await shot('shot-green-use.png');

// 关键状态
const info = await page.evaluate(() => {
  const T = window.__TEST;
  return {
    white: T.phone._white,
    coverage: +(T.phone.screenCoverage() * 100).toFixed(0),
    exposure: T.phone.renderer.toneMappingExposure,
    envIntensity: +T.phone.scene.environmentIntensity.toFixed(2),
  };
});
console.log(JSON.stringify(info));
if (logs.length) { console.log('--- errors ---'); logs.slice(0, 8).forEach((l) => console.log(l)); }
await browser.close();
