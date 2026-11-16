// 绊倒 → 楼梯间直坠 → 快切黑 验证（与 narrative.triggerTrip 对接）
//
// 断言：
//   1) narrative.triggerTrip() 被 act1-actors 接管（state=TRIP、trip.active、mode=stair）
//   2) 键鼠被封、narrative 自己的占位版不再跑（player.fallOffset 保持 0）
//   3) 相机竖直落差 >6m、终点 pitch 朝地面、roll 大角度（坠落翻滚）
//   4) cut 时 outro 以 fast 启动、post.fadeLock 生效、post.fade 在 ~0.1s 内切到 0
//   5) 切黑后相机冻结不动（等第二幕接管）
//   6) v2 预设可通过 ?trip=v2 切换（cut 时刻 ≈2.0s）
//
//   pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name act1-actors -Command "node test/actors-trip.mjs"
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
const fileUrl = 'file:///' + path.join(ROOT, 'index.html').replace(/\\/g, '/');

// 跑到 trip 结束，返回逐帧相机轨迹
// inStair=true：模拟"玩家已经走进楼梯间、正踩在第二跑梯段上"时被触发（任意时刻接管）
async function driveTrip(preset, inStair = false) {
  await page.goto(fileUrl + `?dpr=1&phone=0&screen=0&sun=manual&trip=${preset}`, { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction(() => !!window.__TEST && !!window.__ACTORS, { timeout: 30000 });

  // 站到楼梯平台（stair 列：cx%6∈{1,4} 且不是 atrium 列；cx=7 是 stair）
  const setup = await page.evaluate(async (inBay) => {
    const T = window.__TEST;
    T.hideUI(); T.skipFade();
    const cx = 7, f = 2;
    const x = (cx + 0.5) * 24, z = 14.68, y = f * 4.2;
    if (inBay) T.setPose(x + 1.18, y + 1.55, 16.8, Math.PI, -0.35);   // 正踩在梯段中段
    else T.setPose(x, y, z, Math.PI, -0.20);                          // 站在楼梯口
    await T.waitChunks(30);
    await T.waitFrames(8);
    const info = T.chunkInfo(cx, 0, f);
    return { info, x, y, z, f };
  }, inStair);
  const lampOk = setup.info && setup.info.type === 'stair';
  await page.evaluate(({ x, z, f }) => {
    const T = window.__TEST;
    T.narrative.stairInfo = { ok: true, forced: false, column: 7, targets: [{ x, z, f, kind: 'stair' }] };
  }, { x: setup.x, z: setup.z, f: setup.f });

  // 触发绊倒，逐帧记录
  await page.evaluate(() => window.__TEST.narrative.triggerTrip('test'));
  // 帧数按"预设总时长"换算（真 GPU 帧率很高，固定 260 帧可能覆盖不到 2.4s 的 v2）
  const total = await page.evaluate(() => window.__ACTORS.trip.preset.total);
  const capFrames = Math.ceil((total + 1.5) * 240);
  const trace = [];
  let held = false;
  for (let i = 0; i < capFrames && !held; i++) {
    await wait(1);
    const s = await page.evaluate(() => {
      const A = window.__ACTORS;
      const cam = window.__TEST.engine.camera;
      const st = A.trip.getStats();
      return {
        t: st.t, state: st.state, mode: st.mode, preset: st.preset,
        y: cam.position.y, pitch: cam.rotation.x, roll: cam.rotation.z,
        fade: window.__TEST.post.fade, fadeLock: window.__TEST.post.fadeLock,
        outroStarted: st.outroStarted, cutT: st.cutT,
        fallOffset: window.__TEST.player.fallOffset,
        keys: window.__TEST.input.keysEnabled,
        narrativeState: window.__TEST.narrative.state,
        subs: A.subtitles.count,
      };
    });
    trace.push(s);
    held = s.state === 'hold';
  }
  // hold 后采样：相机冻结 + fade 收黑
  const postCut = [];
  const frozenSamples = [];
  for (let i = 0; i < 24; i++) {
    await wait(1);
    const s = await page.evaluate(() => {
      const c = window.__TEST.engine.camera;
      const st = window.__ACTORS.trip.getStats();
      return { t: st.t, fade: window.__TEST.post.fade, x: c.position.x, y: c.position.y, z: c.position.z, r: c.rotation.z };
    });
    postCut.push(s);
    if (i >= 20) frozenSamples.push(s);
  }
  // outro fast 用真实时间跑 0.9s：等它真正交接完（帧率越高 waitFrames 越"快"，不能按帧数猜）
  await page.waitForFunction(
    () => !!(window.__ACTORS.trip.outro && window.__ACTORS.trip.outro.done),
    { timeout: 10000 }
  ).catch(() => { });
  await wait(4);
  const endState = await page.evaluate(() => ({
    fade: window.__TEST.post.fade,
    ended: document.body.classList.contains('act1-ended'),
    trip: window.__ACTORS.trip.getStats(),
    outroDone: !!window.__ACTORS.trip.outro && !!window.__ACTORS.trip.outro.done,
  }));
  return { setup, lampOk, trace, postCut, frozenSamples, endState };
}

try {
  // ---------------- v1（默认）
  const r1 = await driveTrip('v1');
  ok('楼梯区块已加载（供坠落路径）', r1.lampOk, JSON.stringify(r1.setup.info));
  const first = r1.trace[0];
  ok('v1：triggerTrip 被接管', first.narrativeState === 3 && first.preset === 'v1', `state=${first.narrativeState} preset=${first.preset}`);
  ok('v1：识别为楼梯模式', first.mode === 'stair', first.mode);
  ok('v1：键鼠被封', first.keys === false);
  ok('v1：narrative 占位版不再跑（fallOffset=0）', r1.trace.every((s) => (s.fallOffset || 0) === 0));
  ok('v1：绊倒期间不出字幕', r1.trace.every((s) => s.subs === 0));

  const cutIdx = r1.trace.findIndex((s) => s.state === 'hold');
  ok('v1：切黑进入 hold', cutIdx > 0, `cutIdx=${cutIdx}`);
  const cut = r1.trace[cutIdx];
  const y0 = r1.trace[0].y;
  ok('v1：相机坠落 >6m', y0 - cut.y > 6, `${y0.toFixed(2)} → ${cut.y.toFixed(2)}（${(y0 - cut.y).toFixed(2)}m）`);
  ok('v1：终点 pitch 朝地面（<-1.2rad）', cut.pitch < -1.2, `${cut.pitch.toFixed(2)}`);
  ok('v1：终点 roll 大角度（>1.2rad）', Math.abs(cut.roll) > 1.2, `${cut.roll.toFixed(2)}`);
  ok('v1：cut 时刻 ≈1.68s（含 0.38s 摇晃前置）', Math.abs(cut.t - 1.68) < 0.18, `${cut.t}s`);
  // U16 前置：踏空前要有摇晃（roll 非零 + 眼高下沉），再进坠落
  {
    const pre = r1.trace.filter((s) => s.t < 0.38);
    const preRoll = Math.max(...pre.map((s) => Math.abs(s.roll)), 0);
    const preDrop = r1.trace[0].y - Math.min(...pre.map((s) => s.y), r1.trace[0].y);
    ok('v1：踏空前 0.38s 有摇晃/失衡（roll>1.5°、眼高下沉>2cm）',
      preRoll > 0.026 && preDrop > 0.02, `roll=${(preRoll * 180 / Math.PI).toFixed(1)}° drop=${(preDrop * 100).toFixed(1)}cm`);
    ok('v1：前置之后才开始坠落（前 0.38s 位移 <1m）',
      r1.trace.filter((s) => s.t < 0.38).every((s) => r1.trace[0].y - s.y < 1.0));
  }
  ok('v1：outro 以 fast 启动', cut.outroStarted === true);
  ok('v1：fadeLock 生效', cut.fadeLock === true);

  const afterCut = r1.postCut;
  const fadeMin = Math.min(...afterCut.map((s) => s.fade));
  ok('v1：cut 后 fade 在 ~0.1s 内到 0', fadeMin < 0.001, `min=${fadeMin.toFixed(3)}`);
  const allBlack = afterCut.findIndex((s) => s.fade < 0.001);
  ok('v1：切黑速度（0.1s 量级）', allBlack >= 0 && afterCut[allBlack].t - cut.t < 0.2,
    `${allBlack >= 0 ? (afterCut[allBlack].t - cut.t).toFixed(2) : '—'}s 内全黑`);

  const fs = r1.frozenSamples;
  const frozen = fs.every((s) => Math.abs(s.y - fs[0].y) < 1e-6 && Math.abs(s.r - fs[0].r) < 1e-6 && Math.abs(s.x - fs[0].x) < 1e-6);
  ok('v1：切黑后相机冻结（等第二幕接管）', frozen, `y=${fs[0].y.toFixed(3)}`);
  ok('v1：最后 post.fade=0', r1.endState.fade === 0, `fade=${r1.endState.fade}`);
  ok('v1：outro 交接（act1-ended 或跳转）', r1.endState.ended === true || r1.endState.trip.end === true);

  // ---------------- v2（参数切换）
  const r2 = await driveTrip('v2');
  const cut2 = r2.trace.find((s) => s.state === 'hold');
  ok('v2：预设名生效', r2.trace[0].preset === 'v2', r2.trace[0].preset);
  ok('v2：cut 时刻 ≈2.42s（含 0.42s 摇晃前置，比 v1 晚）', !!cut2 && Math.abs(cut2.t - 2.42) < 0.18, cut2 ? `${cut2.t}s` : 'no cut');
  ok('v2：roll 更大（>2.0rad）', !!cut2 && Math.abs(cut2.roll) > 2.0, cut2 ? `${cut2.roll.toFixed(2)}` : '-');

  // ---------------- 任意时刻调用：玩家已在楼梯间内（act1-world 在楼梯口触发时的新路径）
  const r3 = await driveTrip('v1', true);
  ok('梯段内触发：识别为 shaft 模式', r3.trace[0].mode === 'shaft', r3.trace[0].mode);
  const cut3 = r3.trace.find((s) => s.state === 'hold');
  ok('梯段内触发：仍然坠落 >6m + 切黑', !!cut3 && r3.trace[0].y - cut3.y > 6 && cut3.fadeLock === true,
    cut3 ? `drop=${(r3.trace[0].y - cut3.y).toFixed(2)}m cut=${cut3.t}s` : 'no cut');
  ok('梯段内触发：outro fast 启动', !!cut3 && cut3.outroStarted === true);
} catch (e) {
  console.log('ERROR', e && e.message ? e.message : e);
  fail++;
} finally {
  if (errors.length) console.log('page errors:', errors.slice(0, 6).join(' | '));
  await browser.close();
  console.log(`\n${pass} pass / ${fail} fail`);
  process.exit(fail ? 1 : 0);
}
