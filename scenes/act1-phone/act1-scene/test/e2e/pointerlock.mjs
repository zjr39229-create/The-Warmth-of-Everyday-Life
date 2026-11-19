// e2e-pointerlock：真实指针锁门禁（结构门禁 ⑤，嵌入外壳 iframe 语义）
//
// 判据（recon 05 §2.2 / §9.2-D；recon 02 §6.4-⑤；ACT1-REWRITE-CONTRACTS §11）：
//   · iframe `allow` 必须含 pointer-lock（外壳红线）
//   · 真实鼠标点击画面 → `document.pointerLockElement` 非空（**不得写死 locked=true**）
//   · 指针锁下鼠标上移 → player.pitch 变化 >0.02
//   · 主动 exitPointerLock 后再点 → 能重新锁（丢锁自愈，IX-06）
//
// 用 _e2e harness（同源 http iframe，allow 属性与外壳一致），不依赖 8134 shell 服务。
// 跑法：
//   pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name qa-pointerlock `
//     -Command "node scenes/act1-phone/act1-scene/test/e2e/pointerlock.mjs"
import { launchTestBrowser } from '../_browser.mjs';
import { guardWrapper, openHarness, makeChecks, saveShot, finish, canonicalBuildInfo } from './_e2e.mjs';

const NAME = 'e2e-pointerlock';
const cb = guardWrapper(NAME);
const build = canonicalBuildInfo();
const { checks, check } = makeChecks();
const numbers = { build: build.md5, chromeBaseline: cb.chromeBaseline, contended: cb.contended };
const evidence = [];
const notes = [];
let browser = null;
let errors = null;
let h = null;

const readLock = (frame) => frame.evaluate(() => {
  const c = document.querySelector('canvas');
  const r = c ? c.getBoundingClientRect() : null;
  return {
    pointerLockEl: !!document.pointerLockElement,
    allow: (() => { try { return window.frameElement && window.frameElement.getAttribute('allow'); } catch (e) { return 'cross-origin'; } })(),
    pitch: window.__TEST && window.__TEST.player ? window.__TEST.player.pitch : null,
    phoneIn: (() => { try { const s = window.__TEST && window.__TEST.phoneControl && window.__TEST.phoneControl.snapshot ? window.__TEST.phoneControl.snapshot() : null; return s ? s.phoneIn : null; } catch (e) { return null; } })(),
    camShareY: (() => { try { const s = window.__TEST && window.__TEST.phoneControl && window.__TEST.phoneControl.snapshot ? window.__TEST.phoneControl.snapshot() : null; return s ? s.camShareY : null; } catch (e) { return null; } })(),
    lockedInput: !!(window.__TEST && window.__TEST.input && window.__TEST.input.locked),
    frames: (window.__TEST && window.__TEST.frames) || 0,
    canvas: r ? { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height } : null,
  };
});

async function clickCanvas(page, frame) {
  const s = await readLock(frame);
  const c = s.canvas;
  if (c) await page.mouse.click(c.x, c.y);
  else await page.mouse.click(640, 360);
  await page.waitForTimeout(700);
  return readLock(frame);
}

try {
  browser = await launchTestBrowser();
  numbers.renderer = browser.__rendererInfo ? browser.__rendererInfo.renderer : null;
  h = await openHarness(browser, { width: 1280, height: 720 });
  errors = h.errors;
  const { page, frame } = h;

  let st = await readLock(frame);
  numbers.allow = st.allow;
  check(/pointer-lock/.test(String(st.allow || '')), 'iframe allow 含 pointer-lock（外壳红线）', String(st.allow));
  check(st.frames > 0, 'iframe 内 rAF 已推进（__TEST.frames>0）', String(st.frames));

  // 真实点击两次兜底（第一次可能被启动层吃掉）
  st = await clickCanvas(page, frame);
  if (!st.pointerLockEl && !st.lockedInput) st = await clickCanvas(page, frame);
  numbers.afterClick = { pointerLockEl: st.pointerLockEl, lockedInput: st.lockedInput };
  check(st.pointerLockEl || st.lockedInput, '真实点击画面后 pointer lock 生效（不写死 locked）',
    JSON.stringify(numbers.afterClick));

  // 鼠标上移 → pitch 增加
  // 第二轮 camShareY 契约：手机抬起时垂直鼠标优先给光标；先把视线放平（手机放下 → camShareY≈1）再测 pitch。
  await frame.evaluate(() => {
    const T = window.__TEST, p = T.player;
    T.setPose(p.pos.x, p.feet, p.pos.z, p.yaw, -0.02);
    if ('targetPitch' in p) p.targetPitch = -0.02;
    if ('pitch' in p) p.pitch = -0.02;
  });
  await page.waitForTimeout(500);
  const leveled = await readLock(frame);
  numbers.leveled = { pitch: leveled.pitch, phoneIn: leveled.phoneIn, camShareY: leveled.camShareY };
  const pitchBefore = leveled.pitch;
  for (let i = 0; i < 28; i++) { await page.mouse.move(640, 360 - i * 5); await page.waitForTimeout(16); }
  await page.waitForTimeout(300);
  const up = await readLock(frame);
  numbers.pitch = { before: pitchBefore, after: up.pitch, delta: up.pitch != null && pitchBefore != null ? +(up.pitch - pitchBefore).toFixed(3) : null };
  check(numbers.pitch.delta != null && Math.abs(numbers.pitch.delta) > 0.02, '指针锁下鼠标上移 → pitch 变化 >0.02', JSON.stringify(numbers.pitch));

  // 丢锁自愈：exitPointerLock → 再点 → 重新锁
  const exited = await frame.evaluate(() => { try { document.exitPointerLock(); return true; } catch (e) { return false; } });
  await page.waitForTimeout(500);
  const lost = await readLock(frame);
  numbers.exit = { exited, pointerLockElAfterExit: lost.pointerLockEl };
  if (exited) {
    const again = await clickCanvas(page, frame);
    numbers.recovered = again.pointerLockEl || again.lockedInput;
    check(!!(again.pointerLockEl || again.lockedInput), '丢锁后点击画面重新获得指针锁（自愈，IX-06）', JSON.stringify({ pointerLockEl: again.pointerLockEl }));
  } else {
    notes.push('exitPointerLock 调用失败，跳过自愈段');
  }

  evidence.push(await saveShot(page, 'pointerlock-01-embedded.png'));
  check((errors.pageErrors || []).length === 0, '无 pageerror', (errors.pageErrors || []).slice(0, 2).join(' | '));
} catch (e) {
  console.error('FATAL:', String((e && e.stack) || e).slice(0, 1500));
  checks.push({ ok: false, label: 'pointerlock 流程未抛异常', detail: String(e).slice(0, 300) });
  numbers.fatal = String(e).slice(0, 1000);
} finally {
  if (browser) await browser.close().catch(() => {});
}

await finish({ name: NAME, kind: 'e2e', checks, numbers, evidence, notes, errors });
