// U29b 验证：鼠标桥 click 目标回退到 .so-ui 根节点 → 子元素（任务栏/搜索框）click 收不到
//   A: ?phoneClick=old  旧行为（回退 .so-ui）
//   B: 默认             新行为（点真实元素/最近可点击祖先）
// 判据：A 的 fired=false（复现 bug）；B 的 fired=true 且 elementFromPoint 命中 .qq-search。
//
// 运行：pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name act1-phone `
//        -Command "node test/verify-click-target.mjs"
import { launchTestBrowser } from './_browser.mjs';

const ROOT = 'E:/Integration/scenes/act1-phone/act1-scene';
const ENTRY = process.env.ACT1_ENTRY || 'index.html';
const browser = await launchTestBrowser();
const errs = [];
const report = {};

async function runClick(qs) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  await page.goto('file:///' + ROOT + '/' + ENTRY + '?dpr=1' + qs, { waitUntil: 'load', timeout: 180000 });
  await page.waitForFunction(() => !!window.__TEST?.phone?.ready, { timeout: 180000 });
  await page.waitForFunction(() => (window.__TEST?.frames || 0) > 20, { timeout: 180000, polling: 500 });
  const out = await page.evaluate(async () => {
    const T = window.__TEST, ix = window.__PHONE_IX;
    T.hideUI(); T.skipFade(); T.input.keysEnabled = true; T.input.locked = true;
    T.narrative.started = true; T.story.setTime(0);
    ix._pullCool = performance.now() + 1e12;
    T.player.setPose(T.player.pos.x, T.player.feet, T.player.pos.z, 0.2, -50 * Math.PI / 180);
    for (let k = 0; k < 80; k++) { await T.waitFrames(1); T.player.pitch = T.player.targetPitch = -50 * Math.PI / 180; }
    window.__QQ.close();
    await T.waitFrames(10);
    const el = document.querySelector('.qq-search') || document.querySelector('.qq-topbar');
    const r = el.getBoundingClientRect();
    ix._vc.x = r.x + r.width / 2;
    ix._vc.y = r.y + r.height / 2;
    ix._vcInit = true;
    await T.waitFrames(3);
    window.__clickFired = 0;
    window.__clickTarget = null;
    el.addEventListener('click', (e) => { window.__clickFired++; window.__clickTarget = (e.target.className || e.target.tagName); }, true);
    const hit = document.elementFromPoint(ix.cursor.x, ix.cursor.y);
    const send = (type) => window.dispatchEvent(new MouseEvent(type, {
      bubbles: true, cancelable: true, button: 0, buttons: type === 'mousedown' ? 1 : 0,
      clientX: ix.cursor.x, clientY: ix.cursor.y,
    }));
    send('mousedown');
    await T.waitFrames(2);
    send('mouseup');
    await T.waitFrames(6);
    return { legacy: !!ix._clickLegacy, fired: window.__clickFired, clickTarget: window.__clickTarget,
      hitClass: hit ? (hit.className || hit.tagName) : null, hitIsSearch: !!(hit && hit.closest && hit.closest('.qq-search')),
      downHit: ix._downHit ? (ix._downHit.className || ix._downHit.tagName) : null };
  });
  await page.close();
  return out;
}

report.old = await runClick('&phoneClick=old');
report.fixed = await runClick('');
report.errors = errs.slice(0, 6);
console.log(JSON.stringify(report, null, 1));

const pass = !report.errors.length
  && report.old.legacy === true && report.old.fired === 0
  && report.fixed.legacy === false && report.fixed.fired >= 1
  && report.fixed.hitIsSearch === true;
console.log(pass ? 'PASS click-target' : 'FAIL click-target');
await browser.close();
process.exit(pass ? 0 : 1);
