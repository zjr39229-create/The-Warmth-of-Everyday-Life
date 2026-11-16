// A3 / 反射连续性 / 层序修复验收。
// 1) 默认强度下灰尘是否"轻"
// 2) 转向时视差是否连续、是否露边（在 4°/8°/12° 各拍一张）
// 3) 横幅是否被玻璃层压住（.so-ui 必须是独立堆叠上下文 z-index:1）
import { chromium } from 'playwright-core';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const URL_BASE = 'file:///' + path.join(ROOT, 'index.html').replace(/\\/g, '/') + '?dpr=1';

const browser = await chromium.launch({
  executablePath: CHROME,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-sandbox', '--allow-file-access-from-files'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const logs = [];
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
await page.goto(URL_BASE, { waitUntil: 'load', timeout: 120000 });
await page.waitForFunction(() => !!window.__TEST?.phone?.ready, { timeout: 120000 });

const base = await page.evaluate(async () => {
  const T = window.__TEST;
  T.hideUI();
  T.skipFade();
  T.phone.setRaise(1);
  T.phone.raise = 1;
  T.player.setPose(T.player.pos.x, T.player.feet, T.player.pos.z, 1.5708, -0.62);
  await T.waitFrames(3);
  T.phone.toggleUse();
  await T.waitFrames(20);
  return {
    yaw: T.player.yaw,
    stacking: {
      ui: getComputedStyle(document.querySelector('.so-ui')).zIndex,
      glass: getComputedStyle(document.querySelector('.so-glass')).zIndex,
      dust: getComputedStyle(document.querySelector('.so-dust')).zIndex,
    },
    glass: window.__GLASS.stats,
    dustOpacity: document.querySelector('.so-dust').style.opacity,
  };
});
console.log('base', JSON.stringify(base));

async function shotAt(name) {
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(ROOT, 'screenshots', name) });
  const s = await page.evaluate(() => ({
    glass: window.__GLASS.stats,
    transform: document.querySelector('.so-glass').style.transform,
    dust: document.querySelector('.so-dust').style.opacity,
  }));
  console.log(name, JSON.stringify(s));
}

await shotAt('shot-fix-base.png');

// 小幅转向（不触发重烘）：检查视差连续 + 不露边
// 注意：USE 模式有 lookOverride 锁视角，setPose 的 yaw 会被拉回去，
// 所以测试里直接改 lookOverride 的目标。
for (const [deg, name] of [[4, 'shot-fix-rot4.png'], [7.5, 'shot-fix-rot75.png']]) {
  await page.evaluate(async (rad) => {
    const T = window.__TEST;
    T.player.lookOverride = { yaw: 1.5708 + rad, pitch: -0.62, rate: 12 };
    await T.waitFrames(10);
  }, (deg * Math.PI) / 180);
  await shotAt(name);
}

// 超过 8° 触发重烘，看是否还在正确位置
await page.evaluate(async () => {
  const T = window.__TEST;
  T.player.lookOverride = { yaw: 1.5708 + 0.22, pitch: -0.62, rate: 12 };
  await T.waitFrames(14);
});
await shotAt('shot-fix-rot12.png');

// 横幅：应该在玻璃/灰尘之下（被压住）
// 注意 banner 7 秒自动消失，而软渲染一帧 2 秒，所以只能等 1~2 帧就拍
await page.evaluate(async () => {
  window.__QQ.push('g1', { from: '辅导员', kind: 'task', text: '这是一条用来测试横幅层序的消息，横幅必须被玻璃和灰尘压住。' });
  await window.__TEST.waitFrames(1);
});
const bannerInfo = await page.evaluate(() => {
  const b = document.querySelector('.qq-banner');
  if (!b) return null;
  let el = b, chain = [];
  while (el && el !== document.body) {
    const z = getComputedStyle(el).zIndex;
    const pos = getComputedStyle(el).position;
    chain.push(`${el.className || el.id}:z=${z},pos=${pos}`);
    el = el.parentElement;
  }
  return { exists: true, chain };
});
console.log('banner chain', JSON.stringify(bannerInfo));
await page.waitForTimeout(200);
await page.screenshot({ path: path.join(ROOT, 'screenshots', 'shot-fix-banner.png') });

if (logs.length) console.log('errors:', logs.slice(0, 5).join(' | '));
await browser.close();
console.log('done');
