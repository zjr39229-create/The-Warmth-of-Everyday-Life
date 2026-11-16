// 字幕新规范（2026-11-12 用户美术指令）验收
//
//   · 没有任何描边/阴影/发光
//   · 撞人文字（hei）= 遮罩 + 正片叠底（mix-blend-mode: multiply），背景过暗自动退 alpha 浅色
//   · 明度自适应：alpha 模式按背景亮度选深/浅色
//   · 无缩放/旋转/回弹，只有位移 + 透明度；life 已加长
//
//   pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name act1-actors -Command "node test/actors-subtitle-spec.mjs"
import { chromium } from 'playwright-core';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const MOCK = path.join(ROOT, '.tmp', 'actors-mock');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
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
const wait = (n) => page.evaluate((k) => window.__TEST.waitFrames(k), n);
// 按字幕自身 age 推进（GPU 下帧率很高，按"等 N 帧"等不到指定动画进度）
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
  await page.waitForFunction(() => !!window.__ACTORS && !!window.__TEST, { timeout: 30000 });
  await page.evaluate(async () => {
    const T = window.__TEST;
    T.hideUI(); T.skipFade();
    T.teleport(5, 0, 2, -Math.PI / 2, -0.04);
    await T.waitChunks(30);
    await T.waitFrames(4);
    window.__ACTORS.shadows.autoSpawn = false;
    window.__ACTORS.shadows.peds.forEach((p) => { p.active = false; p.alpha = 0; });
  });

  // 纯数据规范
  const styles = await page.evaluate(() => {
    const S = window.SubtitleCore.STYLES;
    return Object.fromEntries(Object.entries(S).map(([k, v]) => [k, {
      life: v.life, render: v.render, tone: v.tone || null, drift: v.drift,
      scale: v.scale, rot: v.rot, pop: v.popChar || 0, charRise: v.charRise || 0,
      hasStroke: 'stroke' in v || 'textShadow' in v,
    }]));
  });
  ok('两套风格都没有描边/阴影字段', Object.values(styles).every((s) => s.hasStroke === false));
  ok('hei = multiply（遮罩+正片叠底）', styles.hei.render === 'multiply');
  ok('song = alpha + 明度自适应', styles.song.render === 'alpha' && styles.song.tone === 'auto');
  ok('scale 恒 1 / rot 恒 0 / drift 0', Object.values(styles).every((s) =>
    s.scale.every((p) => p[1] === 1) && s.rot.every((p) => p[1] === 0) && s.drift === 0));
  ok('不做逐字弹出（pop=0 / charRise=0）', Object.values(styles).every((s) => s.pop === 0 && s.charRise === 0));
  ok('life 加长（hei 1.8 / song 3.6）', Math.abs(styles.hei.life - 1.8) < 0.01 && Math.abs(styles.song.life - 3.6) < 0.01,
    `${styles.hei.life} / ${styles.song.life}`);

  // 亮背景 → 正片叠底（深墨压进画面）
  const bright = await page.evaluate(async () => {
    const S = window.__ACTORS.subtitles;
    S.setLumaSampler(() => 0.95);
    S.clear();
    S.emit({ text: '小心点', screen: { x: 640, y: 360 }, style: 'hei' });
    await window.__TEST.waitFrames(2);
    const el = document.querySelector('#act-subs .act-sub-line');
    const cs = getComputedStyle(el);
    return {
      blend: cs.mixBlendMode, color: cs.color,
      shadow: cs.textShadow, strokeW: cs.webkitTextStrokeWidth || '0px',
      transform: el.style.transform, life: S.lines[0].life,
      stats: S.getStats()[0],
    };
  });
  ok('hei 在亮背景走正片叠底', bright.blend === 'multiply', `blend=${bright.blend}`);
  ok('hei 墨色为深色（rgb(24,26,30)）', /rgb\(24,\s*26,\s*30\)/.test(bright.color), bright.color);
  ok('无描边（text-shadow none / stroke 0）', bright.shadow === 'none' && (bright.strokeW === '0px' || bright.strokeW === '0px 0px 0px 0px'),
    `shadow=${bright.shadow} stroke=${bright.strokeW}`);
  ok('hei life=1.8s', Math.abs(bright.life - 1.8) < 0.01, `${bright.life}`);
  ok('transform 只有位移（无 scale/rotate）', /^translate3d\(/.test(bright.transform) &&
    !/scale\(/.test(bright.transform) && !/rotate\(/.test(bright.transform), bright.transform);

  // 暗背景 → 自动退 alpha 浅色（否则正片叠底看不见）
  const dark = await page.evaluate(async () => {
    const S = window.__ACTORS.subtitles;
    S.setLumaSampler(() => 0.08);
    S.clear();
    S.emit({ text: '小心点', screen: { x: 640, y: 360 }, style: 'hei', delay: -0.3, life: 8 });
    await window.__TEST.waitFrames(2);
    const el = document.querySelector('#act-subs .act-sub-line');
    const cs = getComputedStyle(el);
    return { blend: cs.mixBlendMode, color: cs.color, shadow: cs.textShadow, stats: S.getStats()[0] };
  });
  ok('hei 暗背景自动退 alpha 浅色', dark.blend === 'normal' && /rgba?\(250/.test(dark.color),
    `blend=${dark.blend} color=${dark.color}`);
  ok('回退模式仍无描边/阴影', dark.shadow === 'none');

  // song：明度自适应（亮→深、暗→浅）
  const song = await page.evaluate(async () => {
    const S = window.__ACTORS.subtitles;
    const out = {};
    for (const [tag, luma] of [['bright', 0.9], ['dark', 0.1]]) {
      S.setLumaSampler(() => luma);
      S.clear();
      // 不传 life → 用 STYLES 默认 3.6s；负 delay 从中段开始
      S.emit({ text: '晚上吃夜宵来不来？', screen: { x: 640, y: 520 }, style: 'song', delay: -1.0, life: 0 });
      await window.__TEST.waitFrames(2);
      const el = document.querySelector('#act-subs .act-sub-line');
      const cs = getComputedStyle(el);
      out[tag] = {
        color: cs.color, shadow: cs.textShadow, blend: cs.mixBlendMode,
        chars: el.querySelectorAll('.act-sub-ch').length,
        firstCharOpacity: el.querySelector('.act-sub-ch').style.opacity,
        font: cs.fontFamily, size: parseFloat(cs.fontSize), life: S.lines[0].life,
      };
    }
    return out;
  });
  ok('song 亮背景 → 深色字', /rgba?\(18,\s*20,\s*24/.test(song.bright.color), song.bright.color);
  ok('song 暗背景 → 浅色字', /rgba?\(253,\s*248,\s*238/.test(song.dark.color), song.dark.color);
  ok('song 无描边无阴影', song.bright.shadow === 'none' && song.dark.shadow === 'none');
  ok('song 用宋体栈 / 48px / 3.6s', /STSong|SimSun|Songti/.test(song.dark.font) &&
    Math.abs(song.dark.size - 48) < 2 && Math.abs(song.dark.life - 3.6) < 0.01);
  ok('song 长句逐字拆开', song.dark.chars === 9, `chars=${song.dark.chars}`);

  // 动效：位移 + 透明度，无缩放；淡出慢（按 age 采样，不按帧数）
  const sampleLine = () => page.evaluate(() => {
    const el = document.querySelector('#act-subs .act-sub-line');
    if (!el) return null;
    return { tf: el.style.transform, op: parseFloat(el.style.opacity), filter: el.style.filter };
  });
  await page.evaluate(() => {
    const S = window.__ACTORS.subtitles;
    S.setLumaSampler(() => 0.05);
    S.clear();
    S.emit({ text: '小心点', screen: { x: 640, y: 360 }, style: 'hei' });   // 默认 life 1.8s
  });
  const motion = [];
  for (const age of [0.2, 0.7, 1.55]) {
    await stepToAge(age);
    const s = await sampleLine();
    if (s) motion.push(s);
  }
  const scales = motion.map((m) => /scale\(/.test(m.tf));
  const rots = motion.map((m) => /rotate\(/.test(m.tf));
  ok('全程无缩放/旋转', motion.length >= 2 && scales.every((v) => !v) && rots.every((v) => !v),
    `samples=${motion.length}`);
  ok('位移在推进（transform 帧间变化）', motion.length >= 2 && motion[0].tf !== motion[motion.length - 1].tf);
  ok('透明度先高后降（慢淡出）', motion.length >= 3 && motion[1].op > 0.5 && motion[2].op < motion[1].op,
    motion.map((m) => m.op).join(' → '));

  // 截图记录：亮背景正片叠底 / 暗背景回退（负 delay 定在完全不透明段）
  await page.evaluate(async () => {
    const S = window.__ACTORS.subtitles;
    S.setLumaSampler(() => 0.9);
    S.clear();
    S.emit({ text: '小心点', screen: { x: 640, y: 300 }, style: 'hei', delay: -0.75, life: 1.8 });
    S.emit({ text: '晚上吃夜宵来不来？', screen: { x: 640, y: 520 }, style: 'song', delay: -2.2, life: 3.6 });
    await window.__TEST.waitFrames(3);
  });
  await page.screenshot({ path: path.join(MOCK, 'subtitle-ink.png') });
  ok('正片叠底/明度自适应截图已出', fs.existsSync(path.join(MOCK, 'subtitle-ink.png')));
} catch (e) {
  console.log('ERROR', e && e.message ? e.message : e);
  fail++;
} finally {
  if (errors.length) console.log('page errors:', errors.slice(0, 6).join(' | '));
  await browser.close();
  console.log(`\n${pass} pass / ${fail} fail`);
  process.exit(fail ? 1 : 0);
}
