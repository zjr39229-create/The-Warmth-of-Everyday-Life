// C（引导系统）浏览器验收：真寻路 → 路径灯亮 → 雾封/空气墙生效 → 无硬跳。
// 用 240fps 虚拟时钟 + 关部分后期，读数都在 CPU 侧（材质颜色/路径/雾 uniforms）。
// 用法：node test/guide.mjs [html]   （GPU：GUIDE_GPU=1 或默认直接用 D3D11）
import { chromium } from 'playwright-core';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const HTML = process.argv[2] ? path.resolve(process.argv[2]) : path.join(ROOT, 'index.html');
// 灯模式：默认 fixture（逐灯接力）；`node test/guide.mjs [html] block` 可测回退模式
const LAMP_MODE = process.argv[3] === 'block' ? 'block' : 'fixture';
const OUT = path.join(ROOT, '.tmp', 'guide-out');
fs.mkdirSync(OUT, { recursive: true });
if (/index\.html$/.test(HTML)) {
  console.log('CANONICAL md5 =', crypto.createHash('md5').update(fs.readFileSync(HTML)).digest('hex').toUpperCase());
}
const browser = await chromium.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-gpu-sandbox', '--allow-file-access-from-files'],
});
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
page.setDefaultTimeout(180000);
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
await page.addInitScript(() => {
  const realNow = performance.now.bind(performance);
  let vt = realNow();
  const step = 1000 / 240;
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) => raf(() => { vt += step; cb(vt); });
  try { Object.defineProperty(performance, 'now', { value: () => vt, configurable: true }); } catch (e) {}
});
await page.goto('file:///' + HTML.replace(/\\/g, '/') + '?dpr=1&sun=manual&phone=0&screen=0&lampMode=' + LAMP_MODE, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => !!window.__TEST && !!window.__GUIDE, null, { timeout: 120000 });
await page.waitForFunction(() => window.__TEST.world.pending() === 0, null, { timeout: 120000 });
const fails = [];
const lines = [];
const check = (name, ok, detail = '') => { lines.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`); if (!ok) fails.push(name); };

await page.evaluate(async () => {
  const T = window.__TEST;
  T.hideUI(); T.skipFade(); T.setSun(0.30);
  T.post.dofEnabled = false;
  T.freezeHandheld(true);
  // 玩家在 f2 走廊；目标在 f0 远处（必须经过楼梯换层）
  T.narrative.started = true;
  T.narrative.state = 0;
  T.setPose(12.0, 8.4, 12.0, -Math.PI / 2, 0.02);
  T.narrative.beat = 2;                    // BEATS[2]: floor 0, cx 5
  T.narrative.state = 0;
  T.beacon.show((5 + 0.5) * 24, 0 * 4.2 + 1.6, 12 + 6.7, 1.2);
  await T.waitFrames(90);
});
// 等流式稳定
await page.evaluate(async () => {
  const T = window.__TEST;
  let last = -1, stable = 0;
  for (let i = 0; i < 500 && stable < 20; i++) {
    await new Promise((r) => requestAnimationFrame(r));
    const n = T.world.numChunks();
    if (n === last) stable++; else { stable = 0; last = n; }
  }
  await T.waitFrames(30);
});
const r1 = await page.evaluate(() => {
  const T = window.__TEST;
  const G = window.__GUIDE, S = window.__GUIDE_STATE;
  const lampMax = (rec) => {
    // fixture 模式：亮度写在 lamp batch 顶点色里；block 模式：写在 per-chunk 材质色里
    if (window.__GUIDE.lampMode === 'fixture' && rec.lampColorAttr) {
      const a = rec.lampColorAttr.array;
      let m = 0;
      for (let i = 0; i < a.length; i++) if (a[i] > m) m = a[i];
      return m;
    }
    const c = rec.lampMaterial.color; return Math.max(c.r, c.g, c.b);
  };
  const fixtureMode = window.__GUIDE.lampMode === 'fixture';
  const lampColorMax = Math.max(T.env.state.lampColor.r, T.env.state.lampColor.g, T.env.state.lampColor.b);
  const route = S.route;
  let onRouteN = 0, onRouteBright = 0, offRouteN = 0, offRouteDark = 0;
  for (const [k, rec] of T.world.chunks) {
    if (!rec.lampMaterial) continue;
    const on = route && route.has(rec.cx + ',' + rec.f);
    const isCurrent = S.playerNode && rec.cx === S.playerNode.cx && rec.f === S.playerNode.f;
    const v = lampMax(rec);
    if (on && !isCurrent) {
      onRouteN++;
      if (fixtureMode ? v > 0.75 : v > lampColorMax * 1.25) onRouteBright++;
    } else if (!on) {
      offRouteN++;
      if (fixtureMode ? v < 0.4 : v < lampColorMax * 0.3) offRouteDark++;
    }
  }
  return {
    active: G.active, pathLen: G.path.length, goal: G.goal,
    dirs: G.directions, stairTarget: !!G.stairTarget,
    airWalls: S.airWalls.length, seals: S.seals.length,
    sealUniform: T.post.fog ? T.post.fog.material.uniforms.uSealCount.value : -1,
    onRouteN, onRouteBright, offRouteN, offRouteDark,
    playerNode: S.playerNode,
    chunks: T.world.numChunks(),
  };
});
console.log('R1', JSON.stringify(r1));
check('① 真寻路生成跨层路径（含楼梯）', r1.active && r1.pathLen >= 4 && r1.dirs.some((d) => d.kind === 'stair'), `len=${r1.pathLen} dirs=${JSON.stringify(r1.dirs)}`);
check(LAMP_MODE === 'fixture' ? '② 路径上的区块灯亮（顶点色 >0.75，逐灯接力）' : '② 路径上的区块灯亮（>1.25× 灯色）',
  r1.onRouteN > 0 && r1.onRouteBright === r1.onRouteN, `mode=${LAMP_MODE} bright=${r1.onRouteBright}/${r1.onRouteN}`);
check(LAMP_MODE === 'fixture' ? '③ 路线外区块灯熄灭（顶点色 <0.4）' : '③ 路线外区块灯熄灭（<0.3× 灯色）',
  r1.offRouteN === 0 || r1.offRouteDark / r1.offRouteN > 0.85, `mode=${LAMP_MODE} dark=${r1.offRouteDark}/${r1.offRouteN}`);
check('④ 雾封/空气墙生成并下发到 fog', r1.airWalls >= 2 && r1.seals >= 1 && r1.sealUniform === Math.min(3, r1.seals), `walls=${r1.airWalls} seals=${r1.seals} uniform=${r1.sealUniform}`);

// ---- 灯色无硬跳（沿路径走 90 帧）----
const r2 = await page.evaluate(async () => {
  const T = window.__TEST;
  const G = window.__GUIDE;
  const fixture = G.lampMode === 'fixture';
  const valOf = (rec) => {
    if (fixture && rec.lampColorAttr) {
      const a = rec.lampColorAttr.array;
      let m = 0;
      for (let i = 0; i < a.length; i++) if (a[i] > m) m = a[i];
      return m;
    }
    const c = rec.lampMaterial.color; return Math.max(c.r, c.g, c.b);
  };
  const prev = new Map();
  let maxD = 0, at = null;
  T.input.keysEnabled = true;
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' }));
  for (let i = 0; i < 90; i++) {
    await new Promise((r) => requestAnimationFrame(r));
    for (const [k, rec] of T.world.chunks) {
      if (!rec.lampMaterial) continue;
      const v = valOf(rec);
      const p = prev.get(k);
      if (p !== undefined) {
        const d = Math.abs(v - p);
        if (d > maxD) { maxD = d; at = { k, i, dt: 1 / 240 }; }
      }
      prev.set(k, v);
    }
  }
  window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW' }));
  return { mode: G.lampMode, maxD, at, playerX: +T.player.pos.x.toFixed(2) };
});
console.log('R2', JSON.stringify(r2));
check('⑤ 走 90 帧灯亮度无硬跳（<=40*dt+0.02）', r2.maxD <= 40 / 240 + 0.02, `mode=${r2.mode} maxD=${r2.maxD.toFixed(3)}`);

// ---- 空气墙真的挡人：走向"锚定的身后墙"（墙只随前进向后跳，不随后退移动）----
const r3 = await page.evaluate(async () => {
  const T = window.__TEST;
  const S = window.__GUIDE_STATE;
  const walls = S.airWalls.filter((w) => Math.abs((w.minZ + w.maxZ) / 2 - 12) < 0.6);
  const playerX = T.player.pos.x;
  // 选玩家左侧（身后）最近的走廊挡墙
  const behind = walls
    .map((w) => (w.minX + w.maxX) / 2)
    .filter((x) => x < playerX - 10)
    .sort((a, b) => b - a)[0];
  if (behind === undefined) return { skipped: true, walls };
  const oy = T.player.feet;
  T.input.keysEnabled = true;
  T.freezeHandheld(false);
  T.setPose(behind + 3, oy, 12, Math.PI / 2, 0); // 面朝 -X，朝墙走
  await T.waitFrames(4);
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' }));
  await T.waitFrames(400);
  window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW' }));
  return {
    wallX: +behind.toFixed(1), endX: +T.player.pos.x.toFixed(2),
    blocked: T.player.pos.x > behind - 0.1 && T.player.pos.x < behind + 2.0,
    passedThrough: T.player.pos.x < behind - 0.4,
  };
});
console.log('R3', JSON.stringify(r3));
check('⑥ 空气墙挡住"非路线方向"（走不过去）', r3.skipped || (r3.blocked && !r3.passedThrough), JSON.stringify(r3));

// ---- 关闭引导（过场）→ 墙/雾清空 ----
const r4 = await page.evaluate(async () => {
  const T = window.__TEST;
  T.narrative.state = 1;
  await T.waitFrames(10);
  const S = window.__GUIDE_STATE;
  return { active: S.active, walls: S.airWalls.length, seals: S.seals.length, sealU: T.post.fog.material.uniforms.uSealCount.value };
});
console.log('R4', JSON.stringify(r4));
check('⑦ 过场时清空空气墙/雾封', r4.walls === 0 && r4.seals === 0 && r4.active === false, JSON.stringify(r4));

await browser.close();
console.log('\n===== guide (browser) =====');
for (const l of lines) console.log(l);
if (errs.length) console.log('[pageerror]', errs.slice(0, 3).join(' | '));
if (fails.length) { console.log(`\nRESULT: FAIL (${fails.length})`); process.exit(1); }
console.log('\nRESULT: PASS');
