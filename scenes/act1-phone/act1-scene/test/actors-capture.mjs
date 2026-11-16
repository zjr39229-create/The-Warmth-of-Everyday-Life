// A/B 阶段视觉关键帧（不跑 GIF；按 Lead 2026-11-12 18:0x 的要求出静态帧）
//
// ⚠ 只在 canonical index.html 上跑，由 Lead 构建；本脚本**不构建**。
//   pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name act1-actors -Command "node test/actors-capture.mjs"
//
// 产出（.tmp/actors-mock/，全部 1280×720）：
//   concept-shadows.png       灰影当前暗度（无手机、四距离同机位）
//   concept-shadows-lite.png  灰影压淡 20%（同机位，给用户二选一）
//   impact-frame.png          撞人完整帧：灰影 + 黑体大字 + 字被手机边缘裁掉
import { chromium } from 'playwright-core';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const MOCK = path.join(ROOT, '.tmp', 'actors-mock');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const fileUrl = 'file:///' + path.join(ROOT, 'index.html').replace(/\\/g, '/');
fs.mkdirSync(MOCK, { recursive: true });

const browser = await chromium.launch({
  executablePath: CHROME,
  args: ['--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox', '--allow-file-access-from-files'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => { if (cond) pass++; else fail++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };

try {
  // ---------------- 1) 灰影两档暗度（无手机）
  await page.goto(fileUrl + '?dpr=1&phone=0&screen=0&sun=manual', { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction(() => !!window.__ACTORS && !!window.__TEST, { timeout: 30000 });
  const concept = await page.evaluate(async () => {
    const T = window.__TEST;
    T.hideUI(); T.skipFade();
    T.teleport(5, 0, 2, -Math.PI / 2, -0.06);
    await T.waitChunks(40);
    await T.waitFrames(6);
    const A = window.__ACTORS;
    A.shadows.autoSpawn = false;
    A.shadows.peds.forEach((p) => { p.active = false; p.alpha = 0; p.fading = false; });
    A.shadows.forceSpawn({ dx: 4.6, lane: -0.55, dir: -1, speed: 0.9, height: 1.70 });
    A.shadows.forceSpawn({ dx: 8.0, lane: 0.50, dir: -1, speed: 1.0, height: 1.66 });
    A.shadows.forceSpawn({ dx: 12.0, lane: -0.15, dir: 1, speed: 1.0, height: 1.72 });
    A.shadows.forceSpawn({ dx: 18.0, lane: 0.35, dir: -1, speed: 1.1, height: 1.68 });
    // A/B 两档必须同机位同姿态：站定 + 冻结手持噪声
    A.shadows.peds.forEach((p) => { if (p.active) p.speed = 0; });
    T.freezeHandheld(true);
    await T.waitFrames(4);
    return A.shadows.getStats().count;
  });
  await page.screenshot({ path: path.join(MOCK, 'concept-shadows.png') });
  ok('灰影概念图（当前暗度）已出', fs.existsSync(path.join(MOCK, 'concept-shadows.png')), `peds=${concept}`);

  // 压淡 20%：把三层 alpha 同时 ×0.8（颜色不变），构图/机位完全一致
  const lite = await page.evaluate(async () => {
    const A = window.__ACTORS;
    A.shadows.mat.uniforms.uOpacity.value = 0.8;
    await window.__TEST.waitFrames(2);
    return A.shadows.mat.uniforms.uOpacity.value;
  });
  await page.screenshot({ path: path.join(MOCK, 'concept-shadows-lite.png') });
  await page.evaluate(async () => {
    window.__ACTORS.shadows.mat.uniforms.uOpacity.value = 1;
    window.__TEST.freezeHandheld(false);
    await window.__TEST.waitFrames(2);
  });
  ok('灰影概念图（压淡 20%）已出', fs.existsSync(path.join(MOCK, 'concept-shadows-lite.png')), `opacity=${lite}`);

  // ---------------- 2) 撞人完整帧（带手机 + 层序裁切）
  await page.goto(fileUrl + '?dpr=1&screen=0&sun=manual', { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction(() => !!window.__ACTORS && !!window.__TEST, { timeout: 30000 });
  const impact = await page.evaluate(async () => {
    const T = window.__TEST;
    T.hideUI(); T.skipFade();
    T.teleport(5, 0, 2, -Math.PI / 2, -0.10);
    await T.waitChunks(40);
    await T.waitFrames(10);
    T.phone.raise = 1; T.phone.raiseTarget = 1;
    const A = window.__ACTORS;
    A.shadows.autoSpawn = false;
    A.shadows.peds.forEach((p) => { p.active = false; p.alpha = 0; p.fading = false; });
    // 灰影在正前方偏左；字幕锚点放低+偏右 → 大字的下半截横跨手机屏幕左上角，右半被手机裁掉
    const ped = A.shadows.forceSpawn({ dx: 3.4, lane: -0.45, dir: -1, speed: 0.9, height: 1.70 });
    const P = T.player;
    const anchor = { x: P.pos.x + 3.0, y: P.feet + 0.95, z: P.pos.z + 0.55 };
    await T.waitFrames(2);
    // 1) 撞击镜头（DOF 拉焦 + 相机侧倾），让整帧有"被绊"的动感
    A.fx.impact({ intensity: 1 });
    // 2) 负 delay 把字幕调到"已弹出、完全不透明"的中段（截图往返期间不会淡完）
    A.subtitles.emit({ text: '小心点', anchor, style: 'hei', delay: -3.0, life: 6 });
    // 3) 层序证据：同一套黑体再发一条，锚点特意压在手机屏幕上缘 → 右半被手机裁掉
    A.subtitles.emit({ text: '烦死了', screen: { x: 830, y: 585 }, style: 'hei', delay: -2.9, life: 6 });
    await T.waitFrames(2);
    const el = document.querySelector('#act-subs .act-sub-line');
    const r = el ? el.getBoundingClientRect() : null;
    return {
      rect: r ? { x: +r.x.toFixed(0), y: +r.y.toFixed(0), w: +r.width.toFixed(0), h: +r.height.toFixed(0) } : null,
      z: A.subtitles.root.style.zIndex,
      phoneZ: getComputedStyle(document.getElementById('phone')).zIndex,
      ped: ped ? { x: +ped.x.toFixed(2), z: +ped.z.toFixed(2) } : null,
    };
  });
  await page.screenshot({ path: path.join(MOCK, 'impact-frame.png') });
  // 字幕右缘应越过手机左边缘（手机大致占屏右侧中央）→ 这就是"被手机裁掉"的层序证据
  const clipped = impact.rect && impact.rect.x + impact.rect.w > 700;
  ok('撞人完整帧已出（灰影+黑体大字+手机）', fs.existsSync(path.join(MOCK, 'impact-frame.png')));
  ok('字幕横跨手机左缘（会被裁切）', !!clipped && impact.z === '3' && impact.phoneZ === '5',
    `rect=${JSON.stringify(impact.rect)} z=${impact.z}/${impact.phoneZ}`);
} catch (e) {
  console.log('ERROR', e && e.message ? e.message : e);
  fail++;
} finally {
  if (errors.length) console.log('page errors:', errors.slice(0, 6).join(' | '));
  await browser.close();
  console.log(`\n${pass} pass / ${fail} fail`);
  process.exit(fail ? 1 : 0);
}
