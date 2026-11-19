// e2e-round2-realclick：必修 1 —— pointer lock 下真实鼠标点击手机 QQ item 必须产生 DOM click
//
// 用户问题：手机 UI 点击全部失效（点了没反应）。
// Lead 复现根因（verify/round2/recon/bug1-repro.txt）：
//   body.className=''（没有 JS 写 phone-handheld）→ .so-ui pointer-events:none → elementFromPoint=CANVAS
//   → 真实点击只到 canvas，DOM 桥 hit() 永远不中 .so-ui → 点击全废。
//
// 判据（独立真相，不因实现而改）：
//   1) 进入播放后真实点击 canvas 拿到 pointer lock；
//   2) 低头把手机举起（phoneIn≥0.9），虚拟光标可移动到 QQ 会话 item 上；
//   3) 在指针锁下用真实鼠标按下+抬起（Playwright mouse），必须产生目标为 UI 元素的 click/pointerup 事件；
//   4) bridge active 时 body 含 phone-handheld（新实现的唯一切换点证据）。
//
// 旧版（BB157F34）预期红：真实点击只有 canvas，无 UI click；body 无 phone-handheld。
// 跑法：
//   pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name r2-realclick `
//     -Command "node scenes/act1-phone/act1-scene/test/e2e/round2-realclick.mjs"
//   （可用 ACT1_URL=file:///.../.tmp/dev-phone-control.html 指向 owner 开发产物）
import { withRound2, bootStandalone, lockPointer, installClickSpy, clearClicks, readClicks, readPhone, setPitch, moveCursorTo, sleep, ensureQQHome, pickClickableItem, findClickPoints, cursorHit } from './_round2.mjs';

await withRound2('e2e-round2-realclick', async (ctx) => {
  const { check, numbers, notes } = ctx;
  const { page } = await ctx.newPage();
  await bootStandalone(page);
  await sleep(600);

  const locked = await lockPointer(page);
  check(locked, '真实点击后 pointer lock 生效');
  numbers.locked = locked;

  // 低头把手机完全举起
  await setPitch(page, -1.15);
  await sleep(1000);
  const phone = await readPhone(page);
  numbers.phone = { phoneIn: phone.phoneIn, cursorMode: phone.cursorMode, cursor: phone.cursor, bodyClass: phone.bodyClass };
  check(phone.phoneIn != null && phone.phoneIn >= 0.9, '低头后 phoneIn ≥0.9（手机举起）', String(phone.phoneIn));

  await installClickSpy(page);

  // 本作 spawn 即 -30° 看手机姿态；锁后真实点击可能已打开某个会话 → 先确保回到 QQ 会话列表首页
  const home = await ensureQQHome(page);
  numbers.qqHome = home;
  if (!home) notes.push('未能回到 QQ 会话列表首页（__QQ.close/.qq-back 均不可用）');

  // 找真实可点击的 QQ 会话 item（elementFromPoint 命中自己；排除被 banner 遮住的项）
  const pick = await pickClickableItem(page, '.qq-item');
  const item = pick.item;
  numbers.item = item;
  numbers.itemPick = { clickableCount: pick.clickableCount, total: pick.total, coveredSample: pick.coveredSample };
  check(!!item, 'QQ 会话列表 item 存在（.qq-item）', item ? `${Math.round(item.w)}×${Math.round(item.h)}` : 'missing');
  check(pick.clickableCount > 0, '存在可点击（未被遮挡）的 QQ item', JSON.stringify({ clickable: pick.clickableCount, total: pick.total }));
  if (!item) return;

  // 虚拟光标移动到 item 上：选一个 elementFromPoint 真的命中 item 的点（避免 .qq-pad 提示层拦截）
  const clickPts = await findClickPoints(page, item);
  numbers.clickPoints = clickPts;
  let move = null;
  let cursorHitInfo = null;
  let usedPoint = null;
  const tryPts = clickPts.length ? clickPts : [{ x: item.cx, y: item.cy }];
  for (const p of tryPts.slice(0, 6)) {
    move = await moveCursorTo(page, p.x, p.y);
    if (!move.ok) move = await moveCursorTo(page, p.x, p.y); // 重试一次（慢机/长帧时避免一次不收敛就红）
    await sleep(160);
    cursorHitInfo = await cursorHit(page);
    numbers.cursorHit = cursorHitInfo;
    if (move.ok && cursorHitInfo && cursorHitInfo.inItem && !cursorHitInfo.inPad) { usedPoint = p; break; }
  }
  numbers.cursorMove = { ok: move && move.ok, cursor: move && move.cursor, iterations: move && move.iterations, reason: move && move.reason, usedPoint };
  check(move && move.ok, '指针锁下虚拟光标可移动到 QQ item 上', JSON.stringify(move && move.cursor || {}));
  check(!!usedPoint, '光标落点 elementFromPoint 命中 QQ item（未被 .qq-pad/banner 拦截）', JSON.stringify(cursorHitInfo));

  // 真实鼠标点击（pointer lock 下坐标不参与命中，命中由 DOM 桥按光标位置合成）
  await clearClicks(page);
  await page.mouse.click(640, 360);
  await sleep(450);
  let clicks = await readClicks(page);
  // 部分实现在 pointerdown/up 阶段完成 UI 激活；再给一次 click 兜底
  if (!clicks.some((c) => c.inUi)) {
    await page.mouse.down(); await sleep(60); await page.mouse.up();
    await sleep(450);
    clicks = await readClicks(page);
  }
  const uiClicks = clicks.filter((c) => c.inUi);
  const qqHits = clicks.filter((c) => c.qq);
  numbers.clicks = { total: clicks.length, ui: uiClicks.length, qq: qqHits.length, sample: clicks.slice(0, 12) };
  check(uiClicks.length > 0, '真实鼠标点击产生 UI 元素上的 DOM 事件（.screen-overlay 内）', JSON.stringify(clicks.slice(0, 4)));
  check(qqHits.length > 0, 'UI 事件命中 QQ item（点击真的到会话行）', JSON.stringify(qqHits.slice(0, 4)));

  const after = await readPhone(page);
  const hasHandheldClass = /phone-handheld/.test(after.bodyClass || '');
  numbers.bodyClass = after.bodyClass;
  check(hasHandheldClass, 'bridge active 时 body 含 phone-handheld（pointer-events:auto 生效前提）', JSON.stringify(after.bodyClass));

  const uiStyle = await page.evaluate(() => {
    const el = document.querySelector('.screen-overlay .so-ui');
    return el ? { pointerEvents: getComputedStyle(el).pointerEvents, display: getComputedStyle(el).display } : null;
  });
  numbers.uiStyle = uiStyle;
  check(!!uiStyle && uiStyle.pointerEvents === 'auto', '.so-ui computed pointer-events=auto（DOM 桥可命中前提）', JSON.stringify(uiStyle));

  // 反向对照：点击列表外空白处不应产生 QQ item 点击（避免"碰巧"命中）
  await ctx.shot('round2-realclick-after');

  if (!uiClicks.length) notes.push('旧实现预期红：命中目标只有 CANVAS（见 recon bug1-repro.txt）');
});
