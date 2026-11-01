import { chromium } from 'playwright-core';
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const browser = await chromium.launch({ executablePath: EDGE, headless: false, args: ['--disable-gpu-sandbox', '--no-first-run', '--no-default-browser-check', '--disable-features=CalculateNativeWinOcclusion'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
await page.goto('http://127.0.0.1:5173/', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !document.getElementById('bootEnter').disabled, { timeout: 60000 });
await page.click('#bootEnter');
await page.waitForTimeout(3300);
await page.evaluate(() => window.__SHIJING__.trigger('flavor'));
await page.waitForTimeout(1600);
await page.mouse.move(1000, 600);
await page.mouse.down();
for (let i = 1; i <= 10; i++) await page.mouse.move(1000 - i * 40, 600 - i * 20);
await page.waitForTimeout(200);
console.log(await page.evaluate(() => {
  const p = document.getElementById('dragPath');
  const path = document.getElementById('dragCurve');
  const chip = document.getElementById('dragChip');
  const cs = getComputedStyle(p);
  const ps = getComputedStyle(path);
  return {
    rect: p.getBoundingClientRect().toJSON(),
    opacity: cs.opacity,
    display: cs.display,
    z: cs.zIndex,
    d: path.getAttribute('d'),
    pathStroke: ps.stroke,
    pathOpacity: ps.opacity,
    chip: { rect: chip.getBoundingClientRect().toJSON(), opacity: getComputedStyle(chip).opacity, text: chip.textContent },
    html: p.outerHTML.slice(0, 300),
  };
}));
await page.screenshot({ path: 'C:\\DSH\\design\\build\\shots\\drag-debug.png' });
await browser.close();
