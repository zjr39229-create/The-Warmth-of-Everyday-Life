// e2e-cutscenes：三段过场（6 / 28 / 53s，75s 总时长）
//
// 判据（ACT1-DESIGN-v2 §11 A2；ACT1-REWRITE-CONTRACTS §4 scenario/director）：
//   · seek 到过场时刻后 director.beatIndex 前进（-1/0/1/2），消息队列增加（不新增设定、走普通队列）
//   · 过场不锁输入（keysEnabled 保持 true）
//   · t≥75 后不再触发第 4 段（beatIndex 钉在 2、消息数不再增长）
//
// 旧实现没有 __TEST.seek/director → PENDING（不是 PASS）。
// 跑法：
//   pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name qa-cutscenes `
//     -Command "node scenes/act1-phone/act1-scene/test/e2e/cutscenes.mjs"
import { launchTestBrowser } from '../_browser.mjs';
import { guardWrapper, bootStandalone, makeChecks, saveShot, finish, canonicalBuildInfo, fileUrl, newPage, waitFrames } from './_e2e.mjs';

const NAME = 'e2e-cutscenes';
const cb = guardWrapper(NAME);
const build = canonicalBuildInfo();
const { checks, check } = makeChecks();
const numbers = { build: build.md5, chromeBaseline: cb.chromeBaseline, contended: cb.contended };
const evidence = [];
const notes = [];
let browser = null;
let errors = null;

async function state(page) {
  return page.evaluate(() => {
    const T = window.__TEST || {};
    const dir = T.director || {};
    const nar = T.narrative || {};
    const msgs = T.messages || {};
    const all = msgs.all || [];
    const kinds = {};
    for (const m of all) { const k = (m && (m.kind || m.type)) || '?'; kinds[k] = (kinds[k] || 0) + 1; }
    return {
      beatIndex: Number.isFinite(dir.beatIndex) ? dir.beatIndex : null,
      phase: dir.phase ?? null,
      narrativeBeat: Number.isFinite(nar.beat) ? nar.beat : null,
      narrativeState: Number.isFinite(nar.state) ? nar.state : null,
      msgCount: Array.isArray(all) ? all.length : null,
      unread: Number.isFinite(msgs.unread) ? msgs.unread : null,
      kinds,
      keysEnabled: T.input ? !!T.input.keysEnabled : null,
      t: Number.isFinite(dir.t) ? dir.t : (Number.isFinite((T.clock || {}).t) ? T.clock.t : null),
    };
  });
}

async function seekState(page, t) {
  // seek 后 pause 再读快照：防止断言前时钟继续走（测试自身推进问题）
  await page.evaluate((tt) => {
    window.__TEST.seek(tt);
    try { if (window.__TEST.clock && window.__TEST.clock.pause) window.__TEST.clock.pause(); } catch (e) {}
  }, t);
  await waitFrames(page, 3);
  const s = await state(page);
  await page.evaluate(() => { try { if (window.__TEST.clock && window.__TEST.clock.resume) window.__TEST.clock.resume(); } catch (e) {} });
  return s;
}

try {
  browser = await launchTestBrowser();
  numbers.renderer = browser.__rendererInfo ? browser.__rendererInfo.renderer : null;
  const { page, errors: errs } = await newPage(browser, { width: 1280, height: 720, label: NAME });
  errors = errs;

  const boot = await bootStandalone(page, { url: fileUrl('?dpr=1&r=' + Date.now()), settleMs: 600 });
  check(boot.started.started, 'boot 后时间轴已开始');

  const api = await page.evaluate(() => ({
    seek: typeof (window.__TEST && window.__TEST.seek) === 'function',
    director: !!(window.__TEST && window.__TEST.director),
  }));
  numbers.api = api;
  check(api.seek && api.director, '__TEST.seek + __TEST.director 存在（契约 §10）');

  if (api.seek && api.director) {
    const at5 = await seekState(page, 5);
    check((at5.beatIndex ?? at5.narrativeBeat) === -1, 't=5 未触发过场（beatIndex=-1）', JSON.stringify(at5));
    numbers.at5 = at5;

    const marks = [6.5, 28.5, 53.5];
    const expectIdx = [0, 1, 2];
    let prevCount = at5.msgCount ?? 0;
    const rows = [];
    for (let i = 0; i < marks.length; i++) {
      const s = await seekState(page, marks[i]);
      const beat = s.beatIndex ?? s.narrativeBeat;
      const count = s.msgCount ?? 0;
      const delta = count - prevCount;
      const story = (s.kinds && s.kinds.story) || 0;
      rows.push({ t: marks[i], beat, count, delta, story, unread: s.unread, phase: s.phase });
      check(beat === expectIdx[i], `${marks[i]}s 过场触发（beatIndex=${expectIdx[i]}）`, `beat=${beat} phase=${s.phase}`);
      check(delta >= 1, `${marks[i]}s 过场推送剧情消息（≥1 条）`, `msgCount ${prevCount} → ${count}`);
      check(s.keysEnabled === true, `${marks[i]}s 过场不锁输入（keysEnabled=true）`, String(s.keysEnabled));
      prevCount = count;
      evidence.push(await saveShot(page, `cutscene-t${String(marks[i]).replace('.', '_')}.png`));
    }
    numbers.cutscenes = rows;

    // 85s 之前不能提前触发第 3 段：回 seek(50) 检查 beatIndex 仍为 1
    const at50 = await seekState(page, 50);
    check((at50.beatIndex ?? at50.narrativeBeat) === 1, 't=50 只到第 2 段（beatIndex=1），无提前触发', String(at50.beatIndex ?? at50.narrativeBeat));

    // t≥75 不再触发第 4 段。注意：messagePlan 里 75s 内的任务消息会在 seek(200) 时补入（合法），
    // 判据 = story 消息数不再增长 + beatIndex 钉住 + 静置后总数不变（core-integration 探针同口径）。
    const at200 = await seekState(page, 200);
    const beat200 = at200.beatIndex ?? at200.narrativeBeat;
    const story200 = (at200.kinds && at200.kinds.story) || 0;
    // 期望 story 总数 = scenario 三段台词总和（53s 段有 3 条，其中 53.7s 那条在 seek(53.5) 时还没到，seek(200) 才补入）
    const expectedStory = await page.evaluate(() => {
      try {
        const sc = window.__TEST.director && window.__TEST.director.scenario;
        return (sc && sc.cutscenes ? sc.cutscenes : []).reduce((a, c) => a + (c.lines ? c.lines.length : 0), 0);
      } catch (e) { return null; }
    }).catch(() => null);
    check(beat200 === 2, 't=200 beatIndex 钉在 2（无第 4 段）', String(beat200));
    await page.waitForTimeout(700);
    const settled = await state(page);
    check(expectedStory != null && story200 === expectedStory,
      't=200 story 消息数 = 三段台词总和（无第 4 段台词）', `expected=${expectedStory} got=${story200}`);
    check((settled.msgCount ?? 0) === (at200.msgCount ?? 0), 't=200 静置后消息总数稳定（任务消息补入已结束）', `${at200.msgCount} → ${settled.msgCount}`);
    numbers.at200 = { ...at200, story200, settledCount: settled.msgCount };
    evidence.push(await saveShot(page, 'cutscene-t200.png'));
  } else {
    notes.push('旧 canonical 没有 seek/director：本门禁在新 director 接线（M1/M2）后自动变绿');
  }

  check((errs.pageErrors || []).length === 0, '无 pageerror', (errs.pageErrors || []).slice(0, 2).join(' | '));
} catch (e) {
  console.error('FATAL:', String((e && e.stack) || e).slice(0, 1500));
  checks.push({ ok: false, label: 'cutscenes 流程未抛异常', detail: String(e).slice(0, 300) });
  numbers.fatal = String(e).slice(0, 1000);
} finally {
  if (browser) await browser.close().catch(() => {});
}

const pending = !(numbers.api?.seek && numbers.api?.director) ? '__TEST.seek/director 未实现（新 director 未接线）' : null;
await finish({ name: NAME, kind: 'e2e', checks, numbers, evidence, notes, errors, pending });
