// 灰影（行人系统）行为验证（**不产素材**，跑得快；视觉素材走 test/actors-capture.mjs）
//
// ⚠ 机器纪律：只能通过 wrapper 跑（浏览器锁 + chrome 钉 6 核）：
//   pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name act1-actors -Command "node test/actors-shadows.mjs"
//
// 断言：
//   1) 走廊里能生成灰影；只在玩家同层走廊带
//   2) 玩家静止 → 灰影绕行（横向 lane 偏移 >0.25m）
//   3) 玩家移动 → 撞上（impact + 撞击镜头 + DOF 拉焦 + 黑体字幕）
//   4) 撞后 2.5s 冷却内不重复
//   5) 电量 <10% → fastWalk，不再生成
//   6) 字幕层 z-index=3 < 手机 5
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
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => { if (cond) pass++; else fail++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const wait = (n) => page.evaluate((k) => window.__TEST.waitFrames(k), n);
// 按"模拟时间"推进：真 GPU 下帧率很高（>150fps），按固定帧数等会等不够动画/位移所需的 sim 时间
const simTime = () => page.evaluate(() => window.__TEST.player.time || 0);
async function advanceSim(sec, cap = 500) {
  const t0 = await simTime();
  for (let i = 0; i < cap; i++) {
    if ((await simTime()) - t0 >= sec) break;
    await wait(2);
  }
  return (await simTime()) - t0;
}

try {
  await page.goto('file:///' + path.join(ROOT, 'index.html').replace(/\\/g, '/') +
    '?dpr=1&phone=0&screen=0&sun=manual', { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction(() => !!window.__TEST && !!window.__ACTORS, { timeout: 30000 });
  const gpu = await page.evaluate(() => {
    const c = document.getElementById('view');
    const gl = c && (c.getContext('webgl2') || c.getContext('webgl'));
    if (!gl) return null;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  });
  ok('渲染器是 NVIDIA（防回退 SwiftShader）', !!gpu && /NVIDIA|RTX|GeForce/i.test(gpu), gpu || 'no gl');

  await page.evaluate(async () => {
    const T = window.__TEST;
    T.hideUI(); T.skipFade();
    T.teleport(5, 0, 2, -Math.PI / 2, -0.10);
    await T.waitChunks(40);
    await T.waitFrames(4);
    window.__ACTORS.shadows.autoSpawn = false;
    window.__ACTORS.shadows.stats.spawns = 0;
    window.__ACTORS.shadows.stats.impacts = 0;
  });
  const p0 = await page.evaluate(() => ({
    z: window.__TEST.player.pos.z,
    subsZ: getComputedStyle(document.getElementById('act-subs')).zIndex,
    phoneZ: getComputedStyle(document.getElementById('phone')).zIndex,
  }));
  ok('玩家在走廊带内', Math.abs(p0.z - 12) < 2, `z=${p0.z.toFixed(2)}`);
  ok('字幕层在手机之下', p0.subsZ === '3' && p0.phoneZ === '5', `subs=${p0.subsZ} phone=${p0.phoneZ}`);

  // --- 1) 玩家静止：灰影绕行
  await page.evaluate(() => {
    const A = window.__ACTORS;
    A.shadows.peds.forEach((p) => { p.active = false; p.alpha = 0; });
    A.shadows.forceSpawn({ dx: 4.2, lane: 0, dir: -1, speed: 1.2 });
  });
  const laneStart = await page.evaluate(() => window.__ACTORS.shadows.peds.find((p) => p.active)?.lane ?? 0);
  let maxLaneDev = 0;
  for (let i = 0; i < 12; i++) {
    await wait(2);
    maxLaneDev = Math.max(maxLaneDev, await page.evaluate((base) => {
      const p = window.__ACTORS.shadows.peds.find((q) => q.active);
      return p ? Math.abs(p.lane - base) : 0;
    }, laneStart));
  }
  ok('灰影绕行（横向 lane 偏移 >0.25m）', maxLaneDev > 0.25, `maxΔ=${maxLaneDev.toFixed(2)}m`);

  // --- 2) 玩家移动 → 撞人
  await page.evaluate(() => {
    const A = window.__ACTORS;
    A.shadows.peds.forEach((p) => { p.active = false; p.alpha = 0; });
    A.shadows.stats.impacts = 0;
    A.shadows._impactCd = 0;
    const P = window.__TEST.player;
    P.setPose(P.pos.x, P.feet, P.pos.z, -Math.PI / 2, -0.05);
    window.__TEST.input.keysEnabled = true;
    A.shadows.forceSpawn({ dx: 1.8, lane: 0, dir: -1, speed: 1.0, height: 1.7 });
  });
  await page.keyboard.down('KeyW');
  let hit = false;
  for (let i = 0; i < 30 && !hit; i++) {
    await advanceSim(0.12);
    hit = await page.evaluate(() => window.__ACTORS.stats.impacts >= 1);
  }
  await page.keyboard.up('KeyW');
  const after = await page.evaluate(() => {
    const A = window.__ACTORS;
    return {
      impacts: A.stats.impacts,
      fx: A.fx.active ? { t: +A.fx.t.toFixed(2), I: A.fx.I } : null,
      focus: window.__TEST.post.dof.focusDistance,
      roll: window.__TEST.engine.camera.rotation.z,
      subs: A.subtitles.count,
      text: A.lastImpact ? A.lastImpact.text : null,
      cd: +A.shadows._impactCd.toFixed(2),
    };
  });
  ok('玩家移动时撞上灰影', after.impacts >= 1, `impacts=${after.impacts}`);
  ok('撞击镜头生效（roll 非零 / fx 激活）', !!after.fx || Math.abs(after.roll) > 0.002,
    `fx=${JSON.stringify(after.fx)} roll=${after.roll.toFixed(4)}`);
  ok('DOF 焦点被拉走（>1.5m）', after.focus > 1.5, `focus=${after.focus.toFixed(2)}m`);
  ok('撞人字幕已发射', after.subs >= 1 && !!after.text, `text=${after.text}`);
  ok('撞击冷却已上锁', after.cd > 0, `cd=${after.cd}s`);

  // --- 3) 冷却内不重复
  const before = await page.evaluate(() => window.__ACTORS.stats.impacts);
  await page.evaluate(() => {
    window.__ACTORS.shadows._impactCd = 2.5;
    window.__ACTORS.shadows.forceSpawn({ dx: 1.0, lane: 0, dir: -1, speed: 1.0 });
  });
  await wait(3);
  ok('2.5s 冷却内不重复触发', (await page.evaluate(() => window.__ACTORS.stats.impacts)) === before);

  // --- 3b) 用户 bug：站在楼梯间/梯段上也绝不产生 impact；且不生成灰影
  await page.evaluate(async () => {
    const T = window.__TEST;
    const A = window.__ACTORS;
    const cx = 7, f = 2;
    T.setPose((cx + 0.5) * 24, f * 4.2, 14.68, Math.PI, -0.2);   // 楼梯平台
    await T.waitChunks(20);
    await T.waitFrames(8);
    A.shadows.autoSpawn = true;
    A.shadows._spawnT = 0;
    A.shadows._impactCd = 0;
    A.shadows.stats.impacts = 0;
    A.stats.impacts = 0;                 // 注意：Actors 级计数器才是测试读的那个
    A.shadows.stats.spawns = 0;
    A.shadows.peds.forEach((p) => { p.active = false; p.alpha = 0; });
    window.__TEST.input.keysEnabled = true;
  });
  // 人为放一个"贴脸"灰影（模拟最坏情况：就站在玩家身上）
  await page.evaluate(() => {
    const A = window.__ACTORS;
    const T = window.__TEST;
    const ped = A.shadows.forceSpawn({ dx: 0, lane: 0, dir: -1, speed: 1 });
    if (ped) { ped.x = T.player.pos.x; ped.z = T.player.pos.z; ped.feetY = T.player.feet; }
    window.__spawnsAfterForce = A.shadows.stats.spawns;   // forceSpawn 也 +1，后面只算"自动生成"增量
  });
  // 不按 W 走（act1-world 现在"走进楼梯间"会触发 trip，会把后续状态搅乱）；
  // 直接注入一帧水平速度，等价于"玩家在楼梯间里也在移动"的最坏情况。
  await page.evaluate(() => {
    const T = window.__TEST;
    T.player.vel.set(2.0, 0, 0);
  });
  await advanceSim(0.8);
  await page.evaluate(() => { window.__TEST.player.vel.set(0, 0, 0); });
  const stairCase = await page.evaluate(() => ({
    impacts: window.__ACTORS.stats.impacts,
    autoSpawns: window.__ACTORS.shadows.stats.spawns - window.__spawnsAfterForce,
    reason: window.__ACTORS.shadows.lastImpactBlocked ? window.__ACTORS.shadows.lastImpactBlocked.reason : null,
    trip: window.__ACTORS.trip.active,
    feet: +window.__TEST.player.feet.toFixed(2),
    z: +window.__TEST.player.pos.z.toFixed(2),
  }));
  ok('楼梯间内被贴脸也不产生 impact（纯逻辑门禁）', stairCase.impacts === 0, JSON.stringify(stairCase));
  ok('楼梯间内不生成灰影', stairCase.autoSpawns === 0, `autoSpawns=${stairCase.autoSpawns}`);

  // --- 3b2) U7 残留：走廊口喉道（z 13.0~13.4）静止 5 秒，不允许任何 impact；也不生成灰影
  await page.evaluate(async () => {
    const T = window.__TEST;
    const A = window.__ACTORS;
    const cx = 5;
    T.setPose((cx + 0.5) * 24, 2 * 4.2, 13.2, -Math.PI / 2, 0);   // 走廊口喉道
    await T.waitChunks(20);
    await T.waitFrames(8);
    A.shadows.autoSpawn = true;
    A.shadows._spawnT = 0;
    A.shadows._impactCd = 0;
    A.shadows.stats.impacts = 0;
    A.stats.impacts = 0;
    A.shadows.stats.spawns = 0;
    A.shadows.peds.forEach((p) => { p.active = false; p.alpha = 0; });
    // 灰影放在喉道最北车道，贴着玩家（最坏情况）
    const ped = A.shadows.forceSpawn({ dx: 0.15, lane: 0.95, dir: -1, speed: 1 });
    if (ped) { ped.x = T.player.pos.x + 0.15; ped.z = T.player.pos.z + 0.1; ped.feetY = T.player.feet; }
    window.__spawnsAfterForce = A.shadows.stats.spawns;
    T.player.vel.set(0, 0, 0);
  });
  await advanceSim(5.0);
  const throat = await page.evaluate(() => ({
    impacts: window.__ACTORS.stats.impacts,
    autoSpawns: window.__ACTORS.shadows.stats.spawns - window.__spawnsAfterForce,
    trip: window.__ACTORS.trip.active,
    z: +window.__TEST.player.pos.z.toFixed(2),
    reason: window.__ACTORS.shadows.lastImpactBlocked ? window.__ACTORS.shadows.lastImpactBlocked.reason : null,
  }));
  ok('U7：走廊口喉道静止 5 秒零 impact', throat.impacts === 0 && !throat.trip, JSON.stringify(throat));
  ok('U7：走廊口喉道内不生成灰影', throat.autoSpawns === 0, `autoSpawns=${throat.autoSpawns}`);

  // --- 3c) 视线门禁：墙后不撞（"没看见人影也被撞"的修复）
  await page.evaluate(async () => {
    const T = window.__TEST;
    const A = window.__ACTORS;
    T.teleport(5, 0, 2, -Math.PI / 2, -0.08);    // 回走廊
    await T.waitChunks(20);
    await T.waitFrames(8);
    A.shadows.peds.forEach((p) => { p.active = false; p.alpha = 0; });
    A.shadows._impactCd = 0;
    A.shadows.stats.impacts = 0;
    A.stats.impacts = 0;
    A.shadows.autoSpawn = false;
    window.__origSegmentBlocked = T.world.segmentBlocked;
    T.world.segmentBlocked = () => true;         // 假装中间有墙
    A.shadows.forceSpawn({ dx: 1.6, lane: 0, dir: -1, speed: 1.0 });
    window.__TEST.input.keysEnabled = true;
  });
  await page.keyboard.down('KeyW');
  await advanceSim(1.6);
  await page.keyboard.up('KeyW');
  const blockedCase = await page.evaluate(() => ({
    impacts: window.__ACTORS.stats.impacts,
    reason: window.__ACTORS.shadows.lastImpactBlocked ? window.__ACTORS.shadows.lastImpactBlocked.reason : null,
  }));
  ok('中间有墙阻挡时不撞（视线门禁）', blockedCase.impacts === 0 && blockedCase.reason === 'line-of-sight-blocked',
    JSON.stringify(blockedCase));
  await page.evaluate(() => {
    const T = window.__TEST;
    const A = window.__ACTORS;
    T.world.segmentBlocked = window.__origSegmentBlocked;
    A.shadows._impactCd = 0;
    A.shadows.stats.impacts = 0;
    A.stats.impacts = 0;
    A.shadows.peds.forEach((p) => { p.active = false; p.alpha = 0; });
    T.teleport(5, 0, 2, -Math.PI / 2, -0.08);
    A.shadows.forceSpawn({ dx: 1.6, lane: 0, dir: -1, speed: 1.0 });
  });
  await page.keyboard.down('KeyW');
  await advanceSim(2.0);
  await page.keyboard.up('KeyW');
  ok('视线通畅时仍会撞', (await page.evaluate(() => window.__ACTORS.stats.impacts)) >= 1);

  // --- 4a) U12：原地静止 60 秒（模拟时间）零 impact，且灰影照常生成/走动
  await page.evaluate(async () => {
    const T = window.__TEST;
    const A = window.__ACTORS;
    T.teleport(5, 0, 2, -Math.PI / 2, -0.05);
    await T.waitChunks(30);
    await T.waitFrames(8);
    T.story.battery = 80;               // 避免电量曲线把剧情推进到过场
    T.narrative.started = true;         // 跳过电量报警过场
    A.stats.impacts = 0;
    A.shadows.stats.impacts = 0;
    A.shadows.stats.spawns = 0;
    A.shadows._impactCd = 0;
    A.shadows.autoSpawn = true;
    A.shadows._spawnT = 0;
    A.shadows.peds.forEach((p) => { p.active = false; p.alpha = 0; });
    window.__TEST.input.keysEnabled = true;
  });
  // 额外最坏情况：把一只灰影放到玩家身上、朝玩家走（灰影自己撞上来）
  await page.evaluate(() => {
    const T = window.__TEST;
    const A = window.__ACTORS;
    const ped = A.shadows.forceSpawn({ dx: -0.8, lane: 0, dir: 1, speed: 1.2 });
    if (ped) { ped.x = T.player.pos.x - 0.8; ped.z = T.player.pos.z; ped.feetY = T.player.feet; }
  });
  await advanceSim(60.0);              // 60 秒模拟时间
  const idle = await page.evaluate(() => ({
    impacts: window.__ACTORS.stats.impacts,
    autoSpawns: window.__ACTORS.shadows.stats.spawns,
    trip: window.__ACTORS.trip.active,
    narrativeState: window.__TEST.narrative.state,
    playerSpeed: +Math.hypot(window.__TEST.player.vel.x, window.__TEST.player.vel.z).toFixed(2),
  }));
  ok('U12：原地静止 60 秒零 impact', idle.impacts === 0, JSON.stringify(idle));
  ok('U12：静止期间灰影照常生成（不是没人可撞）', idle.autoSpawns >= 2, `autoSpawns=${idle.autoSpawns}`);
  ok('U12：静止期间不触发 trip', idle.trip === false && idle.narrativeState !== 3);

  // --- 4b) U16：连续被撞 5 次，绝不进 TRIP / 不接管相机
  const tripFree = await page.evaluate(async () => {
    const T = window.__TEST;
    const A = window.__ACTORS;
    T.teleport(5, 0, 2, -Math.PI / 2, -0.05);
    await T.waitChunks(20);
    await T.waitFrames(6);
    T.story.battery = 80;
    T.narrative.started = true;
    A.stats.impacts = 0;
    A.shadows.peds.forEach((p) => { p.active = false; p.alpha = 0; });
    for (let i = 0; i < 5; i++) {
      A.forceImpact({ x: T.player.pos.x + 1.0, y: T.player.feet + 1.6, z: T.player.pos.z });
      await T.waitFrames(2);
    }
    await T.waitFrames(8);
    return {
      impacts: A.stats.impacts,
      tripActive: A.trip.active,
      tripState: A.trip.state,
      narrativeState: T.narrative.state,
      camRoll: T.engine.camera.rotation.z,
    };
  });
  ok('U16：连续撞人 5 次不触发 trip', tripFree.impacts >= 5 && tripFree.tripActive === false &&
    tripFree.tripState === 'idle' && tripFree.narrativeState !== 3,
    JSON.stringify(tripFree));

  // --- 4) narrative.fastWalk=true → 停止生成（演出层的契约）
  // 注：2026-11-12 用户指令后 narrative 固定 fastWalk=false（取消电量驱动的快走/自动摔倒），
  //     所以直接覆盖 getter 模拟 fastWalk=true，验证"演出层是否正确响应"这一条契约。
  await page.evaluate(() => {
    const T = window.__TEST;
    const A = window.__ACTORS;
    T.teleport(5, 0, 2, -Math.PI / 2, -0.08);
    A.shadows.autoSpawn = true;
    A.shadows.peds.forEach((p) => { p.active = false; p.alpha = 0; });
    A.shadows.stats.spawns = 0;
    A.shadows._spawnT = 0;
    Object.defineProperty(T.narrative, 'fastWalk', { value: true, configurable: true });
  });
  await advanceSim(1.2);
  const fast = await page.evaluate(() => ({
    fastWalk: window.__TEST.narrative.fastWalk,
    spawns: window.__ACTORS.shadows.stats.spawns,
  }));
  ok('narrative.fastWalk → 不再生成行人', fast.fastWalk === true && fast.spawns === 0,
    `fastWalk=${fast.fastWalk} spawns=${fast.spawns}`);

  // --- 5) 恢复后自动生成（确认不是永久关闭）
  await page.evaluate(() => {
    const T = window.__TEST;
    delete T.narrative.fastWalk;      // 回落到原 getter（false）
    const A = window.__ACTORS;
    A.shadows.autoSpawn = true;
    A.shadows._spawnT = 0;
    A.shadows.peds.forEach((p) => { p.active = false; p.alpha = 0; });
    T.teleport(5, 0, 2, -Math.PI / 2, -0.08);   // 确保回到走廊地面
  });
  await advanceSim(3.0);
  ok('恢复后自动生成', (await page.evaluate(() => window.__ACTORS.shadows.getStats().count)) >= 1,
    `count=${await page.evaluate(() => window.__ACTORS.shadows.getStats().count)}`);
} catch (e) {
  console.log('ERROR', e && e.message ? e.message : e);
  fail++;
} finally {
  if (errors.length) console.log('page errors:', errors.slice(0, 6).join(' | '));
  await browser.close();
  console.log(`\n${pass} pass / ${fail} fail`);
  process.exit(fail ? 1 : 0);
}
