// 第三幕专项探针：手机近景（接缝/边框）+ 真照片替换（成像感）
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
const require = createRequire('E:/Integration/scenes/act1-phone/act1-scene/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.dirname(path.dirname(path.dirname(fileURLToPath(import.meta.url))));
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.env.ACT3_URL || 'http://127.0.0.1:8124/scenes/act3-splat/viewer.html';
const OUT = path.join(ROOT, '_work', 'shots', 'verify');
const browser = await chromium.launch({ executablePath: CHROME, args: ['--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox'] });
try {
  // 手机近景
  {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await page.goto(BASE + '?shot=enter&hud=0&dprMax=1&phoneDist=0.16', { waitUntil: 'load', timeout: 240000 });
    await page.waitForFunction(() => !!window.__act3, { timeout: 240000 });
    await page.waitForTimeout(700);
    await page.screenshot({ path: path.join(OUT, 'phone-closeup.png') });
    console.log('phone closeup ok');
    await page.close();
  }
  // 真照片（用 act2 相机页截图当"第二幕照片"）替换 placeholder
  {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await page.goto(BASE + '?shot=typing&hud=0&dprMax=1', { waitUntil: 'load', timeout: 240000 });
    await page.waitForFunction(() => !!window.__act3, { timeout: 240000 });
    await page.waitForTimeout(500);
    const url = 'http://127.0.0.1:8124/scenes/act2-noodles/act2-runtime/shots/u1phone/final-default-pbr.png';
    await page.evaluate((u) => window.__act3.setPhoto(u), url);
    await page.waitForTimeout(1200);
    const st = await page.evaluate(() => ({ hasPhoto: !!document.querySelector('#screen img'), src: document.querySelector('#screen img')?.src?.slice(0, 60), cls: document.getElementById('screen')?.className }));
    console.log('photo state', JSON.stringify(st));
    await page.screenshot({ path: path.join(OUT, 'photo-real.png') });
    await page.close();
  }
} finally { await browser.close(); }
