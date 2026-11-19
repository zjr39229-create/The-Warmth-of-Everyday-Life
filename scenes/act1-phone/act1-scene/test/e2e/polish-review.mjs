import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { launchTestBrowser, newPage, SCENE_ROOT } from '../_browser.mjs';
import { openHarness, startStaticServer } from './_e2e.mjs';

const file = path.resolve(process.argv[2] || path.join(SCENE_ROOT, 'index.html'));
const out = path.resolve(process.argv[3] || path.join(SCENE_ROOT, '.tmp', 'polish-review'));
const quality = process.argv[4] || '0';
const width = Number(process.argv[5]) || 640;
const height = Math.round(width * 9 / 16);
const url = pathToFileURL(file);
url.search = `?dpr=1&quality=${quality}`;
await mkdir(out, { recursive: true });
const browser = await launchTestBrowser();
try {
  const { page, errors } = await newPage(browser, { width, height, label: 'polish' });
  const report = { quality, renderer: browser.__rendererInfo, shots: {}, errors };
  const waitFrames = (count = 6) => page.evaluate((n) => window.__TEST.waitFrames(n), count);
  const sample = async (name) => {
    await page.screenshot({ path: path.join(out, `${name}.png`), timeout: 30000 });
    report.shots[name] = await page.evaluate(() => {
      const test = window.__TEST;
      return {
        frames: test.frames, perf: test.getPerf(), battery: test.clock.battery,
        phoneIn: test.control.phoneIn, locked: test.input.locked,
        time: test.clock.t, trip: test.trip.snapshot().state,
        frameDrop: test.trip.snapshot().dropAtCut, errors: window.__APP.snapshot().errors,
        player: test.player.pos.toArray(), appErrors: test.pageErrors,
      };
    });
    console.log(name, JSON.stringify(report.shots[name]));
  };
  await page.goto(url.href, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__TEST?.ready && document.querySelector('#start.show'), null, { timeout: 90000 });
  await page.waitForFunction(() => Number(getComputedStyle(document.querySelector('#start')).opacity) > 0.99);
  await sample('01-entry');
  const entry = await page.locator('#enterBtn').boundingBox();
  let mouseX = entry.x + entry.width / 2;
  let mouseY = entry.y + entry.height / 2;
  await page.mouse.click(mouseX, mouseY);
  await page.waitForFunction(() => window.__TEST.input.locked, null, { timeout: 15000 });
  await page.evaluate(() => window.__TEST.skipFade());
  await page.waitForTimeout(480);
  await sample('02-arrival');
  await page.mouse.wheel(0, -500);
  await page.waitForFunction(() => window.__TEST.control.phoneIn > 0.9, null, { timeout: 15000 });
  await sample('03-phone');
  const moveCursor = async (targetX, targetY) => {
    for (let step = 0; step < 12; step++) {
      const { x, y } = await page.evaluate(() => window.__TEST.control.cursor);
      const dx = targetX - x;
      const dy = targetY - y;
      if (Math.hypot(dx, dy) < 3) return;
      mouseX += Math.round(dx);
      mouseY += Math.round(dy);
      await page.mouse.move(mouseX, mouseY);
      await waitFrames(3);
    }
    assert.fail('pointer-locked cursor did not reach its target');
  };
  const list = await page.locator('.qq-list').boundingBox();
  const listX = list.x + list.width * 0.55;
  await moveCursor(listX, list.y + list.height * 0.70);
  await page.mouse.down();
  await moveCursor(listX, list.y + list.height * 0.41);
  await page.mouse.up();
  await waitFrames();
  const scrolled = await page.locator('.qq-list').evaluate((el) => el.scrollTop);
  assert.ok(scrolled > 12, `projected list must scroll, scrollTop=${scrolled}`);
  assert.equal(await page.locator('.qq-chat').count(), 0, 'drag must not open a conversation');
  await page.mouse.down();
  await page.mouse.up();
  await page.locator('.qq-chat').waitFor({ state: 'visible', timeout: 5000 });
  await sample('03b-chat');
  const chat = await page.locator('.qq-chat').boundingBox();
  const chatY = chat.y + chat.height * 0.43;
  await moveCursor(chat.x + chat.width * 0.32, chatY);
  await page.mouse.down();
  await moveCursor(chat.x + chat.width * 0.70, chatY);
  await page.mouse.up();
  await page.locator('.qq-list').waitFor({ state: 'visible', timeout: 5000 });
  await page.mouse.wheel(0, 500);
  await page.waitForFunction(() => window.__TEST.control.phoneIn < 0.12, null, { timeout: 15000 });
  await page.keyboard.down('w');
  try {
    await page.waitForFunction(() => window.__TEST.player.pos.z < 13.3, null, { timeout: 8000 });
  } finally { await page.keyboard.up('w'); }
  await page.evaluate(() => {
    const test = window.__TEST;
    const { x, y, z } = test.player.pos;
    test.setPose(x, y, z, -Math.PI / 2, -0.065);
    test.seek(26);
    test.resetPerf();
  });
  await page.waitForTimeout(2500);
  await sample('04-dusk');
  if (process.argv.includes('--visual')) {
    const hud = await page.evaluate(() => {
      const test = window.__TEST;
      const { x, y, z } = test.player.pos;
      test.setPose(x, y, 12.8, -.52, -.16);
      test.pedestrians.autoSpawn = false;
      test.pedestrians.clear();
      test.pedestrians.forceSpawn({ dx: 1.75, lane: -.91, dir: -1, speed: 1.12 });
      return { x, y, z };
    });
    await page.waitForTimeout(670);
    assert.equal(await page.evaluate(() => window.__TEST.pedestrians.snapshot().count), 1);
    await sample('04a-ink');
    await page.evaluate(({ x, y }) => {
      const test = window.__TEST;
      test.setPose(x, y, 12.2, -Math.PI/2, -.065);

    }, hud);
    await page.waitForTimeout(550);
    const actor = await page.evaluate(() => window.__TEST.pedestrians.snapshot());
    assert.equal(actor.render.mode, 'gpu-skeletal-ink');
    await sample('04b-cloud');
    const cloud = await page.evaluate(() => window.__TEST.post.fog.snapshot());
    assert.equal(cloud.distribution,'corridor');
    assert.equal(cloud.enabled,true);
    const pitchBefore = await page.evaluate(() => {
      const test = window.__TEST;
      test.messages.push('g1', { from: 'QA', text: 'look up', kind: 'task' });
      return test.player.targetPitch;
    });
    await page.waitForTimeout(250);
    mouseY -= 16;
    await page.mouse.move(mouseX, mouseY);
    await waitFrames(10);
    const raised = await page.evaluate(() => ({
      pitch: window.__TEST.player.targetPitch, active: window.__TEST.control.snapshot().attention.active,
    }));
    assert.ok(raised.pitch > pitchBefore + .012 && !raised.active, 'phone down: subtle vertical look cancels notification bias');
    mouseY += 27;
    await page.mouse.move(mouseX, mouseY);
    await waitFrames(10);
    assert.ok(await page.evaluate(() => window.__TEST.player.targetPitch) < raised.pitch - .025, 'phone down: can look down again');
  }
  await page.mouse.wheel(0, -500);
  await page.waitForFunction(() => window.__TEST.control.phoneIn > 0.95, null, { timeout: 15000 });
  await page.evaluate(() => window.__QQ.open('f1'));
  const ordinaryMessage = page.locator('.qq-msg-wrap[data-task="0"]').first();
  await ordinaryMessage.waitFor({ state: 'visible', timeout: 5000 });
  assert.equal(await ordinaryMessage.getAttribute('data-acked'), '0', 'story line must not be folded as an acknowledged task');
  assert.ok((await ordinaryMessage.boundingBox()).height > 8, 'story line remains visually readable');
  assert.equal(await ordinaryMessage.locator('.qq-swipe-actions').count(), 0, 'story line remains non-actionable');
  await sample('04b-story');
  await page.evaluate(() => window.__QQ.close());
  await page.evaluate(() => { window.__TEST.seek(120); window.__TEST.resetPerf(); });
  await page.waitForTimeout(2200);
  await sample('05-low-battery');
  await page.mouse.wheel(0, -500);
  await page.waitForFunction(() => window.__TEST.control.phoneIn > 0.9 && window.__TEST.post.dof.focusDistance < 1, null, { timeout: 15000 });
  await sample('06-low-battery-phone');
  await page.evaluate(() => {
    const test = window.__TEST;
    test.setPose(37.13, 16.8, 14.2, Math.PI, -0.22);
    test.seek(120);
  });
  await waitFrames(45);
  const beforeTrip = await page.evaluate(() => {
    const test = window.__TEST;
    const { x, y, z } = test.player.pos;
    return { onStairs: test.world.isOnStairs(x, z, y), tripped: test.trip.active };
  });
  assert.deepEqual(beforeTrip, { onStairs: true, tripped: false }, '1% landing is not a descent');
  await sample('07-stair');
  await page.keyboard.down('w');
  try {
    await page.waitForFunction(() => window.__TEST.trip.active, null, { timeout: 8000 });
  } finally { await page.keyboard.up('w'); }
  await page.waitForFunction(() => window.__TEST.trip.snapshot().t >= 1.45, null, { timeout: 8000 });
  await sample('08-fall');
  await page.waitForFunction(() => window.__TEST.trip.snapshot().phoneCut && window.__TEST.post.finaleBlack === 1, null, { timeout: 8000 });
  await sample('09-black');
  assert.equal(await page.evaluate(() => window.__TEST.trip.snapshot().emergency), null, 'end without watchdog fallback');
  assert.equal(report.shots['09-black'].frameDrop, 96, 'full shaft, not the fallback drop');
  assert.ok(report.shots['06-low-battery-phone'].frames > report.shots['02-arrival'].frames + 10, 'scene must keep rendering');
  for (const shot of Object.values(report.shots)) assert.deepEqual(shot.errors, {});
  assert.deepEqual(errors, { pageErrors: [], consoleErrors: [] });
  await page.context().close();

  if (process.argv.includes('--handoff')) {
    const server = await startStaticServer({ target: file });
    try {
      const host = await openHarness(browser, { server, width: 640, height: 360 });
      await host.frame.waitForFunction(() => !!document.querySelector('#start.show'));
      await host.page.evaluate(() => {
        const frame = document.querySelector('#f').contentWindow;
        for (const type of ['preload', 'activate']) frame.postMessage({ v: 1, act: 'act1', type }, location.origin);
      });
      await host.frame.waitForFunction(() => window.__TEST.clock.t > 0.15);
      await host.frame.evaluate(() => {
        const test = window.__TEST;
        test.setPose(37.13, 16.8, 14.2, Math.PI, -0.22);
        test.seek(120);
      });
      await host.frame.waitForFunction(() => window.__TEST.world.fallInfo().done, null, { timeout: 10000 });
      await host.frame.evaluate(() => dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' })));
      await host.frame.waitForFunction(() => window.__TEST.trip.active, null, { timeout: 8000 });
      await host.frame.evaluate(() => dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW' })));
      await host.page.waitForFunction(() => window.__QA.messages.some(({ data }) => data?.type === 'transition'), null, { timeout: 10000 });
      await host.page.waitForTimeout(350);
      const handoffs = await host.page.evaluate(() => window.__QA.messages.map(({ data }) => data).filter((data) => data?.type === 'transition'));
      assert.equal(handoffs.length, 1);
      assert.equal(handoffs[0].v, 1);
      assert.equal(handoffs[0].act, 'act1');
      assert.deepEqual(handoffs[0].payload, { to: 'black', duration: 1.8, hold: 1200, next: 'act2' });
      assert.deepEqual(host.errors.pageErrors, []);
      report.handoff = handoffs[0];
      console.log('handoff', JSON.stringify(report.handoff));
      await host.close();
    } finally {
      await server.close();
    }
  }
  await writeFile(path.join(out, 'review.json'), JSON.stringify(report, null, 2));
} finally {
  await browser.close();
}
