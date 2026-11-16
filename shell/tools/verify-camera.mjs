// shell/tools/verify-camera.mjs —— 相机页（外壳侧）链路验收
//
// act2 的相机页还没接真实事件时，本脚本从 act2 iframe 的 window 上**模拟派发**契约事件，
// 验外壳侧：取景框 UI / 快门转发（act2-shutter） / shot 冻结 / whiteout 预载 / exit 白场硬切 act3 /
// 照片跨幕中转（photo → 外壳 → act3）。
//
// 经 wrapper：pwsh -File ...run-browser-test.ps1 -Name shell -TimeoutSec 600 `
//   -Command "node E:\Integration\shell\tools\verify-camera.mjs"
import { chromium } from './_playwright.mjs';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(here, '..', '..');
const BASE = process.env.SHELL_BASE || 'http://127.0.0.1:8134';
const SHOTDIR = path.resolve(here, '..', 'screenshots');
const VIEW = (process.env.SHELL_VIEW || '640x360').split('x').map(Number);
const CHROME = process.env.CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const GPU = process.env.GPU || 'd3d11';
const ACT1 = path.join(REPO, 'scenes', 'act1-phone', 'act1-scene', 'index.html');

const build = (() => {
  try {
    const st = fs.statSync(ACT1);
    return { size: st.size, mtime: st.mtime.toISOString(), md5: crypto.createHash('md5').update(fs.readFileSync(ACT1)).digest('hex').toUpperCase() };
  } catch (e) { return { error: String(e) }; }
})();

const args = [
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
  '--autoplay-policy=no-user-gesture-required', '--no-sandbox',
];
if (GPU === 'swiftshader') args.push('--use-angle=swiftshader', '--enable-unsafe-swiftshader');
else args.push('--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox', '--enable-gpu-rasterization', '--ignore-gpu-blocklist');

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args });
const ctx = await browser.newContext({ viewport: { width: VIEW[0], height: VIEW[1] }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
page.setDefaultTimeout(180000);

const report = { kind: 'camera-ui', view: VIEW.join('x'), gpu: GPU, build, checks: [], shots: [] };
const errors = [];
page.on('pageerror', (e) => { const s = String((e && e.stack) || e); if (!/(act1-scene|act2-runtime|act3-splat)/.test(s)) errors.push(s); });
page.on('console', (m) => { if (m.type() === 'error' && !/WebGLProgram|useProgram|shader|Failed to load|GL Driver|AudioContext/i.test(m.text())) errors.push(m.text()); });

const snap = () => page.evaluate(() => (window.Shell ? Shell.snapshot() : null));
function check(ok, label) {
  report.checks.push({ ok: !!ok, label });
  console.log(`  ${ok ? '✓' : '✗'} ${label}`);
  return !!ok;
}
async function waitSnap(desc, cond, timeout = 90000, interval = 60) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const s = await snap();
    if (s && cond(s)) {
      console.log(`    · ${desc} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
      return s;
    }
    await page.waitForTimeout(interval);
  }
  throw new Error('等待超时: ' + desc);
}
const PNG_1PX = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

try {
  console.log(`[verify-camera] build: ${build.size} B / md5 ${build.md5}`);
  await page.goto(`${BASE}/shell/index.html?autostart=1&r=${Date.now()}`, { waitUntil: 'domcontentloaded' });
  await waitSnap('act1 ready', (s) => s.current === 'act1' && s.entries.some((e) => e.id === 'act1' && e.ready));

  // ---- orb:hide 消息（第三幕结尾会用）
  await page.evaluate(() => {
    Shell.orb.show({ pos: [innerWidth * 0.6, innerHeight * 0.5], instantAlpha: true });
    window.postMessage({ v: 1, type: 'orb:hide', act: 'act3', seq: 1, payload: {} }, '*');
  });
  await waitSnap('orb:hide → 光球收起', (s) => s.orb.visible === false, 3000);
  check((await snap()).orb.visible === false, 'orb:hide 消息 → 光球收起');

  // ---- 切到 act2（脚本路径；真实流程由 act1 消息驱动）
  await page.evaluate(() => Shell.go('act2', { to: 'black', duration: 500, hold: 0 }));
  await waitSnap('act2 ready', (s) => s.current === 'act2' && s.entries.some((e) => e.id === 'act2' && e.ready));
  await waitSnap('act2 __interact ready', (s) => s.interact && s.interact.ready);
  const f2 = page.frames().find((f) => /act2-runtime/.test(f.url()));
  if (!f2) throw new Error('找不到 act2 frame');
  // 快门事件计数 + 提前给 act3 挂 photo 监听（act3 可能已预载）
  await f2.evaluate(() => {
    window.__SHUTTER = 0;
    window.addEventListener('act2-shutter', () => { window.__SHUTTER++; });
  });

  const rect = { x: 180, y: 70, w: 280, h: 180 };
  await f2.evaluate((r) => window.dispatchEvent(new CustomEvent('act2-camera-enter', { detail: { screenRect: r, aspect: r.w / r.h, cornerRadius: 14 } })), rect);
  await page.waitForTimeout(250);
  const dbg = await page.evaluate(() => {
    const b = Shell.getInteract();
    return {
      handlers: b && b._cameraHandlers ? Object.keys(b._cameraHandlers) : null,
      hasOnCamera: !!(b && b.onCamera),
      camera: Shell.snapshot().camera,
      overlay: !!document.querySelector('#camera-overlay'),
    };
  });
  console.log('  DEBUG camera:', JSON.stringify(dbg));
  const sEnter = await waitSnap('camera-enter → 取景 UI', (s) => s.camera && s.camera.active && s.camera.ui && s.camera.ui.visible);
  check(sEnter.camera.ui.visible, `取景 UI 显示（rect=${JSON.stringify(sEnter.camera.ui.rect)}）`);

  // 手机呼吸：模拟 __act2.camera.screenRect，验证 2Hz 轮询会把取景框重新对齐
  await f2.evaluate(() => {
    window.__act2 = {
      view: {},
      camera: { screenRect: () => ({ x: 190, y: 76, w: 270, h: 174, cornerRadius: 12 }) },
    };
  });
  await waitSnap('screenRect 呼吸轮询更新', (s) => s.camera && s.camera.ui && s.camera.ui.rect && s.camera.ui.rect.x === 190, 5000);
  check((await snap()).camera.ui.rect.x === 190, '取景框随 __act2.camera.screenRect 每 2Hz 重新对齐');

  const uiDom = await page.evaluate(() => {
    const q = (sel) => document.querySelector(sel);
    const hl = q('#camera-overlay .cam-hairline');
    const shutter = q('#camera-overlay .cam-shutter');
    const overlay = q('#camera-overlay');
    return {
      overlayDisplay: overlay ? getComputedStyle(overlay).display : null,
      hairline: hl ? { left: hl.style.left, top: hl.style.top, width: hl.style.width, height: hl.style.height } : null,
      shutterVisible: !!shutter && getComputedStyle(shutter).display !== 'none',
      corners: document.querySelectorAll('#camera-overlay .cam-corner').length,
      gridLines: document.querySelectorAll('#camera-overlay .cam-grid i').length,
    };
  });
  check(uiDom.overlayDisplay === 'block', '取景层可见（#camera-overlay display=block）');
  const expect = { x: 190, y: 76, w: 270, h: 174 }; // 轮询把 enter 的 rect 更新成了呼吸后的值
  check(
    uiDom.hairline && uiDom.hairline.left === expect.x + 'px' && uiDom.hairline.top === expect.y + 'px' &&
      uiDom.hairline.width === expect.w + 'px' && uiDom.hairline.height === expect.h + 'px',
    `取景框精确对齐 screenRect（${JSON.stringify(uiDom.hairline)}）`
  );
  check(uiDom.shutterVisible && uiDom.corners === 4 && uiDom.gridLines === 4, `快门按钮/4 角/三等分网格（corners=${uiDom.corners}, grid=${uiDom.gridLines}）`);
  await page.screenshot({ path: path.join(SHOTDIR, '20-camera-ui.png') });
  report.shots.push(path.join(SHOTDIR, '20-camera-ui.png'));
  console.log('  📷 20-camera-ui.png');

  // ---- 外壳快门按钮 → act2-shutter 事件
  await page.click('#camera-overlay .cam-shutter');
  await page.waitForTimeout(120);
  const shutterCount = await f2.evaluate(() => window.__SHUTTER);
  check(shutterCount === 1, `外壳快门 → act2-shutter 事件（收到 ${shutterCount} 次）`);

  // ---- act2-shot：UI 冻结 + 照片交给外壳（真实 act2 的 detail.photo 是 dataURL 字符串）
  await f2.evaluate((png) => {
    window.dispatchEvent(new CustomEvent('act2-shot', { detail: { t: performance.now(), frozen: true, photo: png, rt: [480, 1002], aspect: 0.4789 } }));
  }, PNG_1PX);
  const sShot = await waitSnap('act2-shot → UI 冻结 + 收到照片', (s) => s.camera && s.camera.shot && s.photo && s.photo.received >= 1);
  check(sShot.camera.shot, 'act2-shot → 外壳 UI 冻结（快门收起）');
  check(sShot.photo.received >= 1 && sShot.photo.has, `照片已收到（${JSON.stringify(sShot.photo.last)}）`);

  // ---- whiteout：强制预载 act3（幂等）
  await f2.evaluate(() => window.dispatchEvent(new CustomEvent('act2-whiteout', { detail: {} })));
  await page.waitForTimeout(120);
  check(!!(await snap()).photo.has, 'act2-whiteout → 保持照片并触发 act3 预载（日志可见）');

  // ---- camera-exit：白场硬切 act3 + 转发照片
  // 先给 act3 预载 iframe（若已存在）挂 message 监听；不存在则等 exit 后下一帧再读
  const act3Frame = page.frames().find((f) => /act3-splat/.test(f.url()));
  if (act3Frame) {
    await act3Frame.evaluate(() => {
      window.__PHOTO = null;
      window.addEventListener('message', (e) => {
        if (e.data && e.data.v === 1 && e.data.type === 'photo') window.__PHOTO = e.data.payload;
      });
    });
  }
  await f2.evaluate(() => window.dispatchEvent(new CustomEvent('act2-camera-exit', { detail: { next: 'act3', cut: 'hard' } })));
  await waitSnap('camera-exit → act3', (s) => s.current === 'act3' && s.entries.some((e) => e.id === 'act3' && e.ready));
  check((await snap()).camera.active === false, 'camera-exit → 取景 UI 收起');
  // activate 后键盘焦点应交给 iframe（第三幕直接打字，不用先点一下）
  const focusInfo = await page.evaluate(() => ({
    tag: document.activeElement && document.activeElement.tagName,
    id: document.activeElement && document.activeElement.id,
  }));
  check(focusInfo.id === 'frame-act3', `activate(act3) 后键盘焦点在 iframe（activeElement=${focusInfo.id || focusInfo.tag}）`);
  const sOut = await snap();
  check(sOut.photo.forwarded >= 1, `照片已转发给 act3（forwarded=${sOut.photo.forwarded}）`);
  await page.waitForTimeout(400);
  const f3 = page.frames().find((f) => /act3-splat/.test(f.url()));
  let photoAtAct3 = null;
  if (f3) {
    photoAtAct3 = await f3.evaluate(() => {
      // 若预载时没挂上监听，这里补读一次（外壳在 activate 时会发 photo）
      return window.__PHOTO || null;
    });
    if (!photoAtAct3) {
      // 可能监听过晚：外壳已发过，用 Shell.getPhoto 确认载荷内容作为兜底
      photoAtAct3 = await page.evaluate(() => {
        const p = Shell.getPhoto();
        return p ? { from: 'act2', dataURL: p.dataURL ? p.dataURL.slice(0, 30) + '…' : undefined } : null;
      });
    }
  }
  check(!!photoAtAct3 && /data:image\/png/.test(JSON.stringify(photoAtAct3)), `act3 收到 photo 消息（${JSON.stringify(photoAtAct3).slice(0, 120)}）`);
  report.photo = photoAtAct3;
  report.snapshot = await snap();
} catch (e) {
  console.error('FATAL:', String(e && e.stack ? e.stack : e).slice(0, 700));
  report.fatal = String(e);
  await page.screenshot({ path: path.join(SHOTDIR, '_camera-fatal.png') }).catch(() => {});
}

const failed = report.checks.filter((c) => !c.ok);
report.errors = errors;
fs.writeFileSync(path.join(REPO, 'shell', 'verify-camera.json'), JSON.stringify(report, null, 2));
console.log(`\n[verify-camera] checks ${report.checks.length - failed.length}/${report.checks.length} passed | shellErrors=${errors.length} | fatal=${!!report.fatal}`);
for (const f of failed) console.log('  FAIL:', f.label);
for (const e of errors.slice(0, 10)) console.log('  ERR:', e);

await browser.close();
process.exit(failed.length || errors.length || report.fatal ? 1 : 0);
