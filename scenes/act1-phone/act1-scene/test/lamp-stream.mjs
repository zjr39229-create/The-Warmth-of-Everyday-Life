// A2 灯光流式回归测试：走廊灯"随移动闪烁"的三个可复现断言。
//
// 断言的物理含义（用 240fps 虚拟时钟跑，和用户实机 240fps 对齐；软件渲染只负责出帧）：
//   1. 可见灯位不瞬移：PointLight 槽位单帧位移 > 1m 时，该灯必须处于熄灭过渡里（强度 < 0.5），
//      否则墙面光斑会"跳"。
//   2. 材质颜色无硬跳：每个 chunk 的 lampMaterial 颜色单帧变化 <= 40*实测dt（40 units/s 的
//      平滑上限）。旧实现里 state 切换会把 2.5 倍亮度一帧打回 1 倍。
//   3. 新 stream-in 的 chunk 首帧不白闪：新 chunk 的 lampMaterial 初始色必须是 0.06 * 环境灯色，
//      而不是 kit.js 新建材质的默认白色 (1,1,1)。
// 测试期间关掉 fog/GI/bloom/DOF/曝光（只测灯光逻辑，软件渲染下快 5~10 倍）。
//
// ★ 共享构建纪律：index.html 只由集成方构建；本脚本默认读现有产物，不要自己 build。
//
// ★★ "流式采样假值"坑（A1 踩过，所有基于亮度的判据都适用）：
//   传送/换 chunk 后，新楼层 chunk 可能还在流式加载（66 chunk 要 20+ 帧），
//   此时采样到的阴影/灯池/GI 状态是"加载中途"的，亮度会虚高（实测 118 vs 稳定后 47.9）。
//   凡是看图读数/算亮度比值的验证，采样前必须同时满足：
//     ① world.pending() === 0
//     ② 连续 20 帧 world.numChunks() 不变
//     ③ freezeHandheld(true) 冻结视角噪声
//     ④ 同一状态连拍 3 张，区域均值差 ≤ 0.1 才算采样稳定
//   否则结论作废（A1 第一轮的 118/97 就是这样作废的）。
//
// 用法：node test/lamp-stream.mjs [index.html 路径]
//   默认 act1-scene/index.html；开发期可用 `.tmp/index-test.html` 避免覆盖共享构建产物。
// 退出码 0 = 全 PASS；1 = 有 FAIL。
import { chromium } from 'playwright-core';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const HTML = process.argv[2] ? path.resolve(process.argv[2]) : path.join(ROOT, 'index.html');
const MAX_COLOR_SLEW = 40;      // units / s
const COLOR_EPS = 0.02;
const POS_JUMP = 1.0;           // m
const DIM = 0.5;                // 低于此强度视为"看不见"

// 默认 SwiftShader（任何机器都能跑）；LAMP_GPU=1 时走真 GPU D3D11（快，CPU 占用低，
// 集成窗口里优先用这个跑）。
const USE_GPU = process.env.LAMP_GPU === '1';
const browser = await chromium.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  args: USE_GPU
    ? ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-gpu-sandbox', '--allow-file-access-from-files']
    : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-sandbox', '--allow-file-access-from-files'],
});
const page = await browser.newPage({ viewport: { width: 480, height: 270 } });
page.setDefaultTimeout(240000);
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));
// 虚拟 240fps 时钟：rAF 每回调一次推进 1/240s。测试关注的是"单帧不连续"，
// 软件渲染的真实帧率(1~10fps)会让所有平滑量看起来都是大跳，必须锁虚拟 dt。
await page.addInitScript(() => {
  const realNow = performance.now.bind(performance);
  let vt = realNow();
  const step = 1000 / 240;
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) => raf(() => { vt += step; cb(vt); });
  window.__vtGet = () => vt;
  try { Object.defineProperty(performance, 'now', { value: () => vt, configurable: true }); } catch (e) { window.__CLOCK_FAIL = String(e); }
});
const url = 'file:///' + HTML.replace(/\\/g, '/') + '?dpr=1&sun=manual&phone=0&screen=0&debug=1';
await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => !!window.__TEST, null, { timeout: 240000 });
await page.waitForFunction(() => window.__TEST.world.pending() === 0, null, { timeout: 240000 });
await page.evaluate(() => {
  const T = window.__TEST;
  T.hideUI(); T.skipFade();
  T.setSun(0.18);            // 入夜：走廊灯亮，是用户报"闪"的场景
  T.narrative.started = true; // 别让电量报警在测试中触发过场
  T.input.keysEnabled = true;
  // 只测灯光逻辑：关掉昂贵后期（软件渲染下快 5~10 倍）；A2 与后期无关
  T.setFogEnabled(false);
  T.setLook({ gi: 0, bloom: 0 });
  T.post.dofEnabled = false;
  T.post.aaEnabled = false;
  T.post.exposureEnabled = false;
});
const settle = (n = 8) => page.evaluate(async (n) => { await window.__TEST.waitFrames(n); }, n);

const failures = [];
const info = [];
function check(name, ok, detail) {
  info.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`);
  if (!ok) failures.push(name);
}

// 逐帧采样：灯池 + 每 chunk 灯材质颜色
async function sample(frames, setup) {
  await page.evaluate(setup);
  await settle(10);
  return page.evaluate(async (frames) => {
    const T = window.__TEST;
    T.input.keysEnabled = true;
    const world = T.world;
    const prevColor = new Map();
    const prevLamp = [];
    let prevChunks = new Set(world.chunks.keys());
    const out = [];
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' }));
    for (let i = 0; i < frames; i++) {
      await new Promise((r) => requestAnimationFrame(r));
      const lamps = [];
      const fresh = [];
      for (const [k, rec] of world.chunks) {
        if (!rec.lampMaterial) continue;
        const c = rec.lampMaterial.color;
        const wasFresh = !prevChunks.has(k);
        const p = prevColor.get(k);
        const d = p ? Math.max(Math.abs(c.r - p[0]), Math.abs(c.g - p[1]), Math.abs(c.b - p[2])) : 0;
        prevColor.set(k, [c.r, c.g, c.b]);
        lamps.push({ k, f: rec.f, r: c.r, g: c.g, b: c.b, d });
        if (wasFresh) fresh.push({ k, f: rec.f, r: c.r, g: c.g, b: c.b });
      }
      const L = [];
      for (let j = 0; j < T.engine.lampLights.length; j++) {
        const l = T.engine.lampLights[j];
        const p = prevLamp[j];
        L.push({
          i: l.intensity,
          di: p ? l.intensity - p.i : 0,
          dp: p ? Math.hypot(l.position.x - p.x, l.position.y - p.y, l.position.z - p.z) : 0,
          pi: p ? p.i : 0,
        });
        prevLamp[j] = { i: l.intensity, x: l.position.x, y: l.position.y, z: l.position.z };
      }
      out.push({ px: T.player.pos.x, py: T.player.pos.y, pz: T.player.pos.z, chunks: world.chunks.size, vt: window.__vtGet ? window.__vtGet() : 0, lamps, fresh, L });
      prevChunks = new Set(world.chunks.keys());
    }
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW' }));
    return out;
  }, frames);
}

function checkVisibleJumps(data) {
  let worst = 0, worstAt = null;
  for (let i = 0; i < data.length; i++) {
    for (const l of data[i].L) {
      if (l.dp > POS_JUMP && Math.max(l.pi, l.i) >= DIM) {
        if (l.dp > worst) { worst = l.dp; worstAt = { frame: i, ...l }; }
      }
    }
  }
  check('灯位不瞬移（可见位移 > 1m 仅允许发生在强度<0.5 时）', worst <= POS_JUMP,
    worstAt ? `worst visible jump ${worst.toFixed(2)}m @frame ${worstAt.frame} intensity ${Math.max(worstAt.pi, worstAt.i).toFixed(2)}` : 'none');
  return { worst, worstAt };
}

function checkColorSlew(data, name) {
  // 用实测帧间隔算允许值：虚拟时钟下 rAF 回调数/帧不恒定，游戏 dt 也会随之变化
  let worst = 0, at = null, allowed = 0;
  for (let i = 5; i < data.length; i++) {
    const dt = Math.min(0.05, Math.max(0.0005, ((data[i].vt || 0) - (data[i - 1].vt || 0)) / 1000));
    allowed = Math.max(allowed, MAX_COLOR_SLEW * dt + COLOR_EPS);
    for (const l of data[i].lamps) {
      if (l.d > worst) { worst = l.d; at = { frame: i, dt, ...l }; }
    }
  }
  check(`${name}：灯材质颜色单帧变化 <= 40*dt+0.02（最大允许 ${allowed.toFixed(3)}）`, worst <= allowed,
    at ? `worst ${worst.toFixed(3)} @frame ${at.frame} dt=${at.dt.toFixed(4)} chunk ${at.k} f=${at.f}` : 'none');
  return { worst, at };
}

function checkFresh(data, name) {
  const seen = [];
  let worst = 0, at = null;
  for (let i = 0; i < data.length; i++) {
    for (const f of data[i].fresh) {
      seen.push({ frame: i, ...f });
      const m = Math.max(f.r, f.g, f.b);
      if (m > worst) { worst = m; at = { frame: i, ...f }; }
    }
  }
  check(`${name}：新 chunk 首帧灯色不是白闪（max(rgb) < 0.6）`, worst < 0.6,
    at ? `worst ${worst.toFixed(3)} @frame ${at.frame} chunk ${at.k} rgb=(${at.r.toFixed(2)},${at.g.toFixed(2)},${at.b.toFixed(2)}) 新块数=${seen.length}` : `新块数=${seen.length}`);
}

// ---- 场景 1：只有传感器（无引导）向前走 ----
const walk1 = await sample(120, () => {
  const T = window.__TEST;
  T.narrative.beat = -1; T.narrative.state = 0;
  T.setPose(12.0, 8.4, 12.0, -Math.PI / 2, 0.02);
});
checkVisibleJumps(walk1);
checkColorSlew(walk1, '传感器模式');

// ---- 场景 2：引导开关切换（旧实现会在这里一帧从 2.5x 打回 1x）----
const walk2 = await page.evaluate(async () => {
  const T = window.__TEST;
  T.narrative.beat = 0; T.narrative.state = 0;
  T.setPose(12.0, 12.6, 12.0, -Math.PI / 2, 0.02);
  T.beacon.show((2 + 0.5) * 24, 3 * 4.2 + 1.6, 12 + 6.7, 1.2);
  await T.waitFrames(10);
  const world = T.world;
  const prevColor = new Map();
  const out = [];
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' }));
  for (let i = 0; i < 120; i++) {
    await new Promise((r) => requestAnimationFrame(r));
    if (i === 30) T.narrative.state = 1;   // 过场：引导关闭
    if (i === 40) T.narrative.state = 0;   // 恢复
    if (i === 70) T.narrative.state = 2;   // FINAL
    if (i === 100) T.narrative.state = 0;
    const lamps = [];
    for (const [k, rec] of world.chunks) {
      if (!rec.lampMaterial) continue;
      const c = rec.lampMaterial.color;
      const p = prevColor.get(k);
      const d = p ? Math.max(Math.abs(c.r - p[0]), Math.abs(c.g - p[1]), Math.abs(c.b - p[2])) : 0;
      prevColor.set(k, [c.r, c.g, c.b]);
      lamps.push({ k, f: rec.f, r: c.r, g: c.g, b: c.b, d });
    }
    out.push({ vt: window.__vtGet ? window.__vtGet() : 0, lamps, L: [] });
  }
  window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW' }));
  return out;
});
checkColorSlew(walk2, '引导/过场状态切换');

// ---- 场景 3：传送触发 stream-in，检查新块首帧 ----
const walk3 = await page.evaluate(async () => {
  const T = window.__TEST;
  T.narrative.beat = -1; T.narrative.state = 0;
  T.setPose(12.0, 8.4, 12.0, -Math.PI / 2, 0.02);
  await T.waitFrames(10);
  const before = new Set(T.world.chunks.keys());
  T.setPose(60.0, 8.4, 12.0, -Math.PI / 2, 0.02); // 前进 48m = 2 个 chunk
  const out = [];
  let prev = new Set(before);
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => requestAnimationFrame(r));
    const fresh = [];
    for (const [k, rec] of T.world.chunks) {
      if (prev.has(k) || !rec.lampMaterial) continue;
      const c = rec.lampMaterial.color;
      fresh.push({ k, f: rec.f, r: c.r, g: c.g, b: c.b });
    }
    out.push({ fresh });
    prev = new Set(T.world.chunks.keys());
  }
  return out;
});
checkFresh(walk3, '流式加载');

await browser.close();

console.log('\n===== lamp-stream A2 =====');
for (const line of info) console.log(line);
if (pageErrors.length) console.log('[pageerror]', pageErrors.slice(0, 3).join(' | '));
if (failures.length) {
  console.log(`\nRESULT: FAIL (${failures.length})`);
  process.exit(1);
}
console.log('\nRESULT: PASS');
