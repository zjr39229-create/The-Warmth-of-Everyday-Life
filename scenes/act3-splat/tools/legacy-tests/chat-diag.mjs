// 诊断：聊天层与照片层的 computed style
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire('E:/Integration/scenes/act1-phone/act1-scene/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.dirname(path.dirname(path.dirname(fileURLToPath(import.meta.url))));
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.env.ACT3_URL || 'http://127.0.0.1:8124/scenes/act3-splat/viewer.html';
const browser = await chromium.launch({ executablePath: CHROME, args: ['--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox'] });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const css = await page.request.get(BASE.replace('viewer.html', 'styles.css'));
  const text = await css.text();
  console.log('css has chat interface:', text.includes('手机聊天界面'), 'len', text.length);
  await page.goto(BASE + '?shot=typing&hud=0&dprMax=1', { waitUntil: 'load', timeout: 240000 });
  await page.waitForFunction(() => !!window.__act3, { timeout: 240000 });
  await page.waitForTimeout(800);
  const st = await page.evaluate(() => {
    const g = (sel) => { const el = document.querySelector(sel); if (!el) return null; const cs = getComputedStyle(el); const r = el.getBoundingClientRect(); return { display: cs.display, opacity: cs.opacity, z: cs.zIndex, rect: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)] }; };
    return {
      screen: g('#screen'), photo: g('#screenPhoto'), glow: g('#screenPhotoGlow'),
      chat: g('#screenChat'), head: g('#screenHead'),
      bubble: g('#screenChat .chat-bubble'), bubbleOn: document.querySelector('#screenChat .chat-bubble')?.className,
      bg: getComputedStyle(document.getElementById('screen')).backgroundColor,
    };
  });
  console.log(JSON.stringify(st, null, 1));
  await page.screenshot({ path: path.join(ROOT, '_work', 'shots', 'verify', 'chat-diag.png') });
  await page.close();
} finally { await browser.close(); }
