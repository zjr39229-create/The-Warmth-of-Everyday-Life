// C 验收：充电宝（占位）+ 手机（k100 采样）时间线
//  - idle：桌上有充电宝 + 提示
//  - charging：点击后手机接上、两者右移（?chargeAuto=1）
//  - ready：2 分钟到点后白色粒子高光 + 手机上 outline
//  - 计时精度：?chargeSec=2 实测 ready 时间（用 performance.now() 的真实时钟）
//
// 必须通过 _work/tools/run-browser-test.ps1 运行；需要 8124 静态服务。
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';

const require = createRequire('E:/Integration/scenes/act1-phone/act1-scene/package.json');
const { chromium } = require('playwright-core');

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.env.ACT2_URL || 'http://127.0.0.1:8124/scenes/act2-noodles/act2-runtime/';
const OUT = path.join(ROOT, 'shots', 'c');
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({
  executablePath: CHROME,
  args: ['--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox'],
});

async function open(q) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(BASE + '?' + q, { waitUntil: 'load', timeout: 180000 });
  await page.waitForFunction(
    () => !!window.__stats && document.getElementById('load')?.style.display === 'none',
    { timeout: 180000 }
  );
  const gpu = await page.evaluate(() => {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    const ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
    return ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : 'NO_WEBGL';
  });
  if (!/NVIDIA|RTX|GeForce/i.test(gpu)) throw new Error('不是 NVIDIA GPU：' + gpu);
  return { page, errs };
}

async function waitRaf(page, n = 8) {
  await page.evaluate((k) => new Promise((res) => {
    let i = 0;
    const f = () => { if (++i >= k) res(); else requestAnimationFrame(f); };
    requestAnimationFrame(f);
  }), n);
}

try {
  // 1) idle（freeze 定帧；只拍静态桌面）
  {
    const { page, errs } = await open('pitch=-48&yaw=50.6&freeze=1&hud=0');
    const api = await page.evaluate(() => ({
      anchors: window.__interact?.anchors()?.map((a) => [a.id, Math.round(a.screenPos.x), Math.round(a.screenPos.y), a.enabled]),
      state: window.__act2?.charge?.state,
    }));
    console.log('c-idle anchors', JSON.stringify(api.anchors), 'charge=', api.state);
    await waitRaf(page, 8);
    await page.screenshot({ path: path.join(OUT, 'c-idle.png') });
    if (errs.length) console.log('  errors:', errs.join(' | '));
    await page.close();
  }

  // 2) charging（chargeAuto：点击→接上→右移；等进入 charging 再截）
  {
    const { page, errs } = await open('pitch=-48&yaw=50.6&hud=0&chargeAuto=1&chargeSec=120');
    await page.waitForFunction(() => window.__act2?.charge?.state === 'charging', { timeout: 30000 });
    await waitRaf(page, 6);
    const api = await page.evaluate(() => ({
      state: window.__act2.charge.state,
      anchors: window.__interact.anchors().map((a) => [a.id, Math.round(a.screenPos.x), Math.round(a.screenPos.y)]),
    }));
    console.log('c-charging state=', api.state, 'anchors', JSON.stringify(api.anchors));
    await page.screenshot({ path: path.join(OUT, 'c-charging.png') });
    if (errs.length) console.log('  errors:', errs.join(' | '));
    await page.close();
  }

  // 3) ready（chargeSec=0 → 接上/右移后立即到点；拍白色粒子高光 + 手机 outline）
  {
    const { page, errs } = await open('pitch=-48&yaw=50.6&hud=0&chargeAuto=1&chargeSec=0&highlight=phone');
    await page.waitForFunction(() => window.__act2?.charge?.state === 'ready', { timeout: 30000 });
    await waitRaf(page, 6);
    const api = await page.evaluate(() => ({
      state: window.__act2.charge.state,
      anchors: window.__interact.anchors().map((a) => [a.id, Math.round(a.screenPos.x), Math.round(a.screenPos.y)]),
      highlighted: [...window.__interact.highlights],
    }));
    console.log('c-ready state=', api.state, 'anchors', JSON.stringify(api.anchors), 'highlight', JSON.stringify(api.highlighted));
    await page.screenshot({ path: path.join(OUT, 'c-ready.png') });
    if (errs.length) console.log('  errors:', errs.join(' | '));
    await page.close();
  }

  // 4) 计时精度：chargeSec=2 → 记录 boot 后到 ready 的墙钟时间
  {
    const { page } = await open('pitch=-48&yaw=50.6&hud=0&chargeAuto=1&chargeSec=2');
    const t0 = Date.now();
    await page.waitForFunction(() => window.__act2?.charge?.state === 'ready', { timeout: 30000 });
    const elapsed = Date.now() - t0;
    const st = await page.evaluate(() => ({ now: performance.now(), charge: window.__act2.charge.state }));
    console.log('c-timing ready after', elapsed, 'ms (expected ≈300+550+1300+2000=4150ms), state=', st.charge);
    await page.close();
  }
} finally {
  await browser.close();
}

