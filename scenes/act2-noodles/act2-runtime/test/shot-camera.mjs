// 相机页转场（主链路）出图：取景 RT + 手机屏幕 quad + 拿起/翻转 + 快门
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
const OUT = path.join(ROOT, 'shots', 'camera');
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({
  executablePath: CHROME,
  args: ['--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox'],
});

async function open(q) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.addInitScript(() => {
    window.__camEvents = [];
    window.addEventListener('act2-camera-enter', (e) => window.__camEvents.push(['enter', e.detail]));
    window.addEventListener('act2-shot', (e) => window.__camEvents.push(['shot', { rt: e.detail.rt, aspect: e.detail.aspect, photoLen: e.detail.photo ? e.detail.photo.length : 0 }]));
    window.addEventListener('act2-whiteout', () => window.__camEvents.push(['whiteout', {}]));
    window.addEventListener('act2-camera-exit', (e) => window.__camEvents.push(['exit', e.detail]));
  });
  await page.goto(BASE + '?' + q, { waitUntil: 'load', timeout: 180000 });
  await page.waitForFunction(
    () => !!window.__stats && document.getElementById('load')?.style.display === 'none',
    { timeout: 180000 }
  );
  return { page, errs };
}

async function waitRaf(page, n = 6) {
  await page.evaluate((k) => new Promise((res) => {
    let i = 0;
    const f = () => { if (++i >= k) res(); else requestAnimationFrame(f); };
    requestAnimationFrame(f);
  }), n);
}

try {
  // 1) 取景页（拿起 + 翻转后停在 camera 状态）
  {
    const { page, errs } = await open('pitch=-48&yaw=50.6&hud=0&camera=1');
    await page.waitForFunction(() => window.__act2?.camera?.state === 'camera', { timeout: 20000 });
    await waitRaf(page, 8);
    const api = await page.evaluate(() => ({
      state: window.__act2.camera.state,
      rect: window.__act2.camera.screenRect(window.__act2.view),
      rt: [480, Math.round(480 * 0.142 / 0.068)],
      events: window.__camEvents,
    }));
    console.log('cam-camera state=', api.state, 'rect=', JSON.stringify(api.rect), 'events=', JSON.stringify(api.events));
    await page.screenshot({ path: path.join(OUT, 'cam-camera.png') });
    if (errs.length) console.log('  errors:', errs.join(' | '));
    await page.close();
  }

  // 2) 快门（cameraShot 自动；截在 shutter/闪白之后）
  {
    const { page, errs } = await open('pitch=-48&yaw=50.6&hud=0&camera=1&cameraShot=1');
    await page.waitForFunction(() => window.__camEvents.some((e) => e[0] === 'shot'), { timeout: 20000 });
    // 快门后 t=0.4s / t=0.8s 两帧鸟群扩散图
    // 鸟群进入压黑时（快门后 0.35s 冻结 + 0.6s 鸟群 + 0.18s 压黑爬升）
    await page.waitForTimeout(950);
    await waitRaf(page, 3);
    await page.screenshot({ path: path.join(OUT, 'birds-060.png') });
    await waitRaf(page, 4);
    const api = await page.evaluate(() => ({
      state: window.__act2.camera.state,
      photoLen: window.__act2.camera.photo ? window.__act2.camera.photo.length : 0,
      events: window.__camEvents,
    }));
    console.log('cam-shot state=', api.state, 'photoLen=', api.photoLen, 'events=', JSON.stringify(api.events));
    await page.screenshot({ path: path.join(OUT, 'cam-shot.png') });
    if (errs.length) console.log('  errors:', errs.join(' | '));
    // 等待整段结束：鸟群→压黑→泛白→exit，核对事件链
    await page.waitForFunction(() => window.__act2?.camera?.state === 'exit', { timeout: 15000 });
    const end = await page.evaluate(() => ({ state: window.__act2.camera.state, events: window.__camEvents }));
    console.log('cam-end state=', end.state, 'events=', JSON.stringify(end.events));
    await page.close();
  }

  // 3) 手机特写（跨幕一致性审计用）：?phoneClose=1 长焦对准手机
  {
    const { page, errs } = await open('phoneClose=1&freeze=1&hud=0');
    await waitRaf(page, 8);
    const api = await page.evaluate(() => ({ fov: window.__act2.view.fov }));
    console.log('cam-phoneclose fov=', api.fov);
    await page.screenshot({ path: path.join(OUT, 'phone-close.png') });
    if (errs.length) console.log('  errors:', errs.join(' | '));
    await page.close();
  }

  // 4) 真实流程相机页：C 充好电 → activate phone → 拿起 → 相机（不是 ?camera=1）
  for (const vp of [{ w: 1280, h: 720, name: 'cam-realflow.png' }, { w: 640, h: 360, name: 'cam-realflow-640.png' }]) {
    const page = await browser.newPage({ viewport: { width: vp.w, height: vp.h } });
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
    await page.addInitScript(() => {
      window.__camEvents = [];
      window.addEventListener('act2-camera-enter', (e) => window.__camEvents.push(['enter', e.detail]));
      window.addEventListener('act2-shot', (e) => window.__camEvents.push(['shot', { rt: e.detail.rt, photoLen: e.detail.photo ? e.detail.photo.length : 0 }]));
    });
    await page.goto(BASE + '?pitch=-48&yaw=50.6&hud=0&chargeAuto=1&chargeSec=0', { waitUntil: 'load', timeout: 180000 });
    await page.waitForFunction(() => window.__act2?.charge?.state === 'ready', { timeout: 30000 });
    await page.waitForFunction(() => !!window.__interact?.get('phone')?.enabled, { timeout: 10000 });
    // 走真实交互入口（等价玩家按 E）
    await page.evaluate(() => { window.__interact.get('phone').onActivate(); });
    await page.waitForFunction(() => window.__act2?.camera?.state === 'camera', { timeout: 20000 });
    await waitRaf(page, 6);
    const api = await page.evaluate(() => ({
      state: window.__act2.camera.state,
      rect: window.__act2.camera.screenRect(window.__act2.view),
      events: window.__camEvents,
      phoneVisible: window.__act2.camera.phone.pts.visible,
    }));
    console.log(vp.name, 'state=', api.state, 'phoneVisible=', api.phoneVisible, 'rect=', JSON.stringify(api.rect));
    await page.screenshot({ path: path.join(OUT, vp.name) });
    if (errs.length) console.log('  errors:', errs.slice(0, 3).join(' | '));
    await page.close();
  }
} finally {
  await browser.close();
}
