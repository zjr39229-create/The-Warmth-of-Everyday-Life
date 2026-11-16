// 字幕发射器行为验证（容器/投影/发射/life/上限/逐字），按 2026-11-12 新美术指令更新
//
//   pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name act1-actors -Command "node test/actors-subtitles.mjs"
import { chromium } from 'playwright-core';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const browser = await chromium.launch({
  executablePath: CHROME,
  args: ['--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox', '--allow-file-access-from-files'],
});
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => { if (cond) pass++; else fail++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const wait = (n) => page.evaluate((k) => window.__TEST.waitFrames(k), n);
// 按字幕自身 age 推进（GPU 下帧率很高，按"等 N 帧"会等不到指定的动画进度）
const ageOf = () => page.evaluate(() => {
  const L = window.__ACTORS.subtitles.lines[0];
  return L ? L.age : -1;
});
async function stepToAge(target, maxLoops = 300) {
  for (let i = 0; i < maxLoops; i++) {
    const a = await ageOf();
    if (a < 0 || a >= target) return a;
    await wait(2);
  }
  return ageOf();
}

try {
  await page.goto('file:///' + path.join(ROOT, 'index.html').replace(/\\/g, '/') +
    '?dpr=1&phone=0&screen=0&sun=manual', { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction(() => !!window.__TEST && !!window.__ACTORS && !!window.__ACTORS.subtitles, { timeout: 30000 });

  const root = await page.evaluate(() => {
    const el = document.getElementById('act-subs');
    const cs = getComputedStyle(el);
    return { z: cs.zIndex, pe: cs.pointerEvents, pos: cs.position };
  });
  ok('字幕容器 z-index=3（低于手机 5）', root.z === '3', `z=${root.z}`);
  ok('字幕容器不吃鼠标事件', root.pe === 'none' && root.pos === 'fixed', `${root.pos} ${root.pe}`);

  await page.evaluate(async () => {
    const T = window.__TEST;
    T.hideUI(); T.skipFade();
    T.teleport(5, 0, 2, -Math.PI / 2, 0);
    await T.waitChunks(30);
    T.freezeHandheld(true);
    const P = T.player;
    P.setPose(P.pos.x, P.feet, P.pos.z, -Math.PI / 2, 0);
    window.__ACTORS.subtitles.setLumaSampler(() => 0.8);   // 固定明度，测试不依赖场景亮度
    await T.waitFrames(4);
  });
  const proj = await page.evaluate(() => {
    const P = window.__TEST.player;
    const s = window.__ACTORS.subtitles.project(P.pos.x + 5, P.feet + P.eyeHeight, P.pos.z);
    return { x: s.x, y: s.y, w: window.innerWidth, h: window.innerHeight };
  });
  ok('正前方 5m 锚点投影到屏幕中心（±8px）',
    Math.abs(proj.x - proj.w / 2) < 8 && Math.abs(proj.y - proj.h / 2) < 8,
    `(${proj.x.toFixed(1)}, ${proj.y.toFixed(1)})`);

  // hei：发射 + 参数 + 无描边/阴影 + 无缩放 + 正片叠底
  await page.evaluate(() => {
    const S = window.__ACTORS.subtitles;
    const P = window.__TEST.player;
    S.clear();
    S.emit({ text: '小心点', anchor: { x: P.pos.x + 5, y: P.feet + P.eyeHeight, z: P.pos.z }, style: 'hei' });
  });
  await wait(2);
  const hei = await page.evaluate(() => {
    const S = window.__ACTORS.subtitles;
    const el = document.querySelector('#act-subs .act-sub-line');
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return {
      count: S.count, chars: el.querySelectorAll('.act-sub-ch').length,
      size: parseFloat(cs.fontSize), font: cs.fontFamily, weight: cs.fontWeight,
      shadow: cs.textShadow, strokeW: cs.webkitTextStrokeWidth || '0px',
      blend: cs.mixBlendMode, transform: el.style.transform,
      rect: { x: r.x, y: r.y, w: r.width, h: r.height }, vw: window.innerWidth, vh: window.innerHeight,
      life: S.lines[0].life,
    };
  });
  ok('hei 一条 3 字', hei.count === 1 && hei.chars === 3);
  ok('hei 字号按视口缩放（48px @360）', Math.abs(hei.size - 48) < 6, `${hei.size}px`);
  ok('hei 黑体栈 / 900', /YaHei|Han Sans|SimHei/.test(hei.font) && hei.weight === '900');
  ok('hei 无描边无阴影', hei.shadow === 'none' && (hei.strokeW === '0px' || hei.strokeW === '0px 0px 0px 0px'),
    `shadow=${hei.shadow} stroke=${hei.strokeW}`);
  ok('hei 亮背景走正片叠底', hei.blend === 'multiply', hei.blend);
  ok('hei 只位移不缩放不旋转', /^translate3d\(/.test(hei.transform) &&
    !/scale\(/.test(hei.transform) && !/rotate\(/.test(hei.transform), hei.transform);
  ok('hei life=1.8s', Math.abs(hei.life - 1.8) < 0.01, `${hei.life}`);
  ok('字幕出现在锚点上方（水平居中）',
    Math.abs((hei.rect.x + hei.rect.w / 2) - hei.vw / 2) < 30 &&
    Math.abs(hei.rect.y + hei.rect.h - hei.vh / 2) < 40,
    `centerX=${(hei.rect.x + hei.rect.w / 2).toFixed(0)}`);

  await stepToAge(0.15);
  const early = await page.evaluate(() => {
    const el = document.querySelector('#act-subs .act-sub-line');
    return { op: parseFloat(el.style.opacity), tf: el.style.transform };
  });
  await stepToAge(0.55);
  const mid = await page.evaluate(() => {
    const el = document.querySelector('#act-subs .act-sub-line');
    return { op: parseFloat(el.style.opacity), tf: el.style.transform };
  });
  await stepToAge(1.55);
  const late = await page.evaluate(() => {
    const el = document.querySelector('#act-subs .act-sub-line');
    if (!el) return null;
    return { op: parseFloat(el.style.opacity), blur: el.style.filter, tf: el.style.transform };
  });
  ok('位移在推进（transform 帧间变化）', early.tf !== mid.tf);
  ok('透明度先高后降（慢淡出）', !!late && mid.op > 0.5 && late.op < mid.op,
    `early=${early.op} mid=${mid.op} late=${late ? late.op.toFixed(2) : 'gone'}`);
  ok('末段出现模糊（模糊淡出）', !!late && /blur\(/.test(late.blur), late ? late.blur : 'gone');

  await stepToAge(2.02);
  const gone = await page.evaluate(() => ({
    count: window.__ACTORS.subtitles.count,
    dom: document.querySelectorAll('#act-subs .act-sub-line').length,
  }));
  ok('hei life 到点后自动移除', gone.count === 0 && gone.dom === 0, `count=${gone.count}`);

  const song = await page.evaluate(() => {
    const S = window.__ACTORS.subtitles;
    S.setLumaSampler(() => 0.1);
    S.clear();
    // 不传 life → 用 STYLES 默认 3.6s；负 delay 让它从中段开始
    S.emit({ text: '晚上吃夜宵来不来？', screen: { x: 320, y: 300 }, style: 'song', delay: -0.6, life: 0 });
    const el = document.querySelector('#act-subs .act-sub-line');
    const cs = getComputedStyle(el);
    return {
      font: cs.fontFamily, size: parseFloat(cs.fontSize), color: cs.color,
      chars: el.querySelectorAll('.act-sub-ch').length,
      life: S.lines[0].life, blend: cs.mixBlendMode,
    };
  });
  ok('song 宋体栈 / 24px', /STSong|SimSun|Songti/.test(song.font) && Math.abs(song.size - 24) < 4);
  ok('song 暗背景浅色字 / alpha', /rgba?\(253/.test(song.color) && song.blend === 'normal', song.color);
  ok('song life=3.6s', Math.abs(song.life - 3.6) < 0.01, `${song.life}`);
  ok('song 长句逐字拆开', song.chars === 9, `chars=${song.chars}`);

  const cap = await page.evaluate(() => {
    const S = window.__ACTORS.subtitles;
    S.clear();
    for (let i = 0; i < 5; i++) S.emit({ text: '第' + i, screen: { x: 100 + i * 80, y: 200 }, style: 'hei' });
    return { count: S.count, dom: document.querySelectorAll('#act-subs .act-sub-line').length };
  });
  ok('同屏上限 3 条', cap.count === 3 && cap.dom === 3, `count=${cap.count}`);
  const idrep = await page.evaluate(() => {
    const S = window.__ACTORS.subtitles;
    S.clear();
    S.emit({ text: 'A', screen: { x: 300, y: 300 }, id: 'hint' });
    S.emit({ text: 'B', screen: { x: 300, y: 300 }, id: 'hint' });
    return { count: S.count, text: S.getStats()[0] && S.getStats()[0].text };
  });
  ok('同 id 替换旧行', idrep.count === 1 && idrep.text === 'B', JSON.stringify(idrep));
  const burst = await page.evaluate(() => {
    const S = window.__ACTORS.subtitles;
    S.clear();
    S.emitBurst({ screen: { x: 320, y: 200 }, lines: ['一', '二', '三'], gap: 0.12 });
    return S.getStats().map((s) => s.age);
  });
  ok('emitBurst 逐级延迟', burst.length === 3 && burst[0] > burst[1] && burst[1] > burst[2], JSON.stringify(burst));
} catch (e) {
  console.log('ERROR', e && e.message ? e.message : e);
  fail++;
} finally {
  if (errors.length) console.log('page errors:', errors.slice(0, 6).join(' | '));
  await browser.close();
  console.log(`\n${pass} pass / ${fail} fail`);
  process.exit(fail ? 1 : 0);
}
