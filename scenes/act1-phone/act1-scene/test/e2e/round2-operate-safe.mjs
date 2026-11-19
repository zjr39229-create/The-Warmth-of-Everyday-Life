// e2e-round2-operate-safe：必修 2 —— 看手机"抬头安全区"内，手机顶半屏元素仍可点
//
// 用户问题：看手机时抬头（pitch 变大）手机就放下，顶半屏按钮点不到；需要不对称曲线：
//   低头灵敏起、完全抬起后保持到更高 pitch（操作安全区），再平滑放下。
// 判据（flat 楼梯外，安全带 ≈ pitch=-20°）：
//   1) 先把手机举到 phoneIn≥0.95（pitch=-60°）；
//   2) 抬到安全带 pitch=-20°，等待 0.8s：phoneIn 必须仍 ≥0.8（旧版对称曲线≈0.31 → 红）；
//   3) 该状态下点击手机顶半屏元素（QQ item）必须产生 UI DOM click（依赖必修1的 bridge）。
//
// 旧版（BB157F34）预期红：-20° phoneIn≈0.31、.so-ui pointer-events none → 点不到。
import {
  withRound2, bootStandalone, lockPointer, installClickSpy, clearClicks, readClicks, readPhone,
  setPitch, moveCursorTo, sleep, ensureQQHome, findClickableItems, findClickPoints, cursorHit,
} from './_round2.mjs';

await withRound2('e2e-round2-operate-safe', async (ctx) => {
  const { check, numbers, notes } = ctx;
  const { page } = await ctx.newPage();
  await bootStandalone(page);
  await sleep(600);

  const locked = await lockPointer(page);
  check(locked, '真实点击后 pointer lock 生效');

  // 1) 举满手机
  await setPitch(page, -1.05) /* pitch=-60.2° */;
  await sleep(900);
  const raised = await readPhone(page);
  numbers.raised = { phoneIn: raised.phoneIn, cursorMode: raised.cursorMode, bodyClass: raised.bodyClass };
  check(raised.phoneIn != null && raised.phoneIn >= 0.95, '先举满手机（phoneIn≥0.95 @ -60°）', String(raised.phoneIn));

  // 2) 抬到安全带 -20°（旧版早已放下；新不对称模型应保持抬起）
  await setPitch(page, -0.349); // -20°
  await sleep(850);
  const safe = await readPhone(page);
  numbers.safe = { phoneIn: safe.phoneIn, cursorMode: safe.cursorMode, cursorAlpha: safe.cursorAlpha, bodyClass: safe.bodyClass };
  check(safe.phoneIn != null && safe.phoneIn >= 0.8, '安全带 pitch=-20° 时手机仍保持抬起（phoneIn≥0.8）', `phoneIn=${safe.phoneIn}`);

  // 3) 顶半屏元素可点（先确保 QQ 列表首页：spawn -30° 姿态下真实点击可能已进会话）
  await installClickSpy(page);
  const home = await ensureQQHome(page);
  numbers.qqHome = home;
  // 取"手机屏幕顶半屏"、且真实可点击的 QQ item：
  //   - 手机举到安全带时屏幕四边形只占视口中部，视口最上面的 item 可能根本不在屏幕上（不可点）
  //   - 用 device.screenQuad() 的 corners 求屏幕 bbox，只在 bbox 内选 item（顶半屏 = 屏幕上沿附近）
  const quadForPick = await page.evaluate(() => {
    try {
      const T = window.__TEST || {};
      const d = T.phone && T.phone.device;
      if (d && typeof d.screenQuad === 'function') { const q = d.screenQuad(); return q && q.corners ? q : null; }
    } catch (e) { /* ignore */ }
    return null;
  });
  const allItems = await findClickableItems(page, '.qq-item');
  let bbox = null;
  let inScreen = allItems;
  if (quadForPick) {
    const xs = quadForPick.corners.map((p) => p.x), ys = quadForPick.corners.map((p) => p.y);
    bbox = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
    inScreen = allItems.filter((i) => i.cx >= bbox.x0 + 3 && i.cx <= bbox.x1 - 3 && i.cy >= bbox.y0 + 3 && i.cy <= bbox.y1 - 3);
  }
  const pool = inScreen.length ? inScreen : allItems;
  const poolClickable = pool.filter((i) => i.clickable);
  const topItem = (poolClickable.length ? poolClickable : pool).sort((a, b) => a.cy - b.cy)[0] || null;
  numbers.itemPick = { total: allItems.length, clickable: allItems.filter((i) => i.clickable).length, inScreen: inScreen.length, bbox, sample: allItems.slice(0, 4) };
  check(!!topItem && (!bbox || inScreen.length > 0), '手机屏幕内存在可点 item（视口顶部 item 可能不在屏幕内）', JSON.stringify({ inScreen: inScreen.length, bbox }));
  numbers.topItem = topItem;
  check(!!topItem, '找到手机顶半屏 QQ item', topItem ? `cy=${Math.round(topItem.cy)}` : 'missing');
  if (topItem) {
    const pts = await findClickPoints(page, topItem);
    numbers.clickPoints = pts;
    let move = null; let hitInfo = null; let usedPoint = null;
    for (const p of (pts.length ? pts : [{ x: topItem.cx, y: topItem.cy }]).slice(0, 6)) {
      move = await moveCursorTo(page, p.x, p.y);
      if (!move.ok) move = await moveCursorTo(page, p.x, p.y);
      await sleep(160);
      hitInfo = await cursorHit(page);
      numbers.cursorHit = hitInfo;
      if (move.ok && hitInfo && hitInfo.inItem && !hitInfo.inPad) { usedPoint = p; break; }
    }
    numbers.cursorMove = { ok: move && move.ok, cursor: move && move.cursor, iterations: move && move.iterations, usedPoint };
    check(move && move.ok, '虚拟光标可移动到顶半屏 item', JSON.stringify(move && move.cursor || {}));
    check(!!usedPoint, '光标落点命中顶半屏 QQ item（未被 pad/banner 拦截）', JSON.stringify(hitInfo));
    await clearClicks(page);
    await page.mouse.click(640, 360);
    await sleep(450);
    let clicks = await readClicks(page);
    if (!clicks.some((c) => c.inUi)) {
      await page.mouse.down(); await sleep(60); await page.mouse.up();
      await sleep(450);
      clicks = await readClicks(page);
    }
    const ui = clicks.filter((c) => c.inUi);
    const qq = clicks.filter((c) => c.qq);
    numbers.clicks = { total: clicks.length, ui: ui.length, qq: qq.length, sample: clicks.slice(0, 10) };
    check(ui.length > 0, '安全带状态下顶半屏元素可点（UI DOM click）', JSON.stringify(clicks.slice(0, 4)));
    check(qq.length > 0, '点击命中顶半屏 QQ item', JSON.stringify(qq.slice(0, 4)));
  }

  // 4) 抬过安全带（phone-control 口径：flat closeEnd=0°，即从 -20° 再抬 +20°）→ 应平滑放下、不拖沓
  await setPitch(page, 0.0);
  await sleep(420);
  const down = await readPhone(page);
  numbers.aboveSafe = { phoneIn: down.phoneIn, pitch: down.pitch };
  check(down.phoneIn != null && down.phoneIn < 0.1, '抬过安全带（pitch=0，closeEnd 之上）后手机放下（phoneIn<0.1）', String(down.phoneIn));

  await ctx.shot('round2-operate-safe');
  if (!(safe.phoneIn >= 0.8)) notes.push('旧版预期红：对称曲线在 -20° 已降到 ~0.3，顶半屏点不到');
});
