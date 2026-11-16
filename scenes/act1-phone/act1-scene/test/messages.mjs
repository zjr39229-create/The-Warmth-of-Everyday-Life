// 消息系统：调度频率、未读 debuff、确认扣电、噪音扣电
import { chromium } from 'playwright-core';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const browser = await chromium.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-sandbox', '--allow-file-access-from-files'],
});
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto('file:///' + path.join(ROOT, 'index.html').replace(/\\/g, '/') + '?dpr=1', { waitUntil: 'load', timeout: 60000 });
await page.waitForFunction(() => !!window.__TEST?.messages, { timeout: 30000 });

// 1) 调度频率：模拟 200 秒
const sched = await page.evaluate(() => {
  const M = window.__TEST.messages;
  const marks = [];
  const base = M.unread;
  for (let i = 0; i < 200; i++) {
    const before = M.unread;
    M.update(1, {});
    if (M.unread > before) marks.push(i);
  }
  return { base, marks, unread: M.unread, interval30: M.intervalAt(10), interval200: M.intervalAt(200) };
});
console.log('调度:', JSON.stringify(sched));
console.log('  前期间隔 22s / 后期 8s?', sched.interval30 === 22 && sched.interval200 === 8 ? 'PASS' : 'FAIL');
console.log('  推送了多条?', sched.marks.length >= 8 ? 'PASS' : 'FAIL');

// 2) 未读 debuff
const debuff = await page.evaluate(() => {
  const T = window.__TEST;
  T.story.setUnread(0);
  const a = { v: T.story.visionRadius, s: T.story.speedScale };
  T.story.setUnread(10);
  const b = { v: T.story.visionRadius, s: T.story.speedScale };
  T.story.setUnread(40);
  const c = { v: T.story.visionRadius, s: T.story.speedScale };
  return { a, b, c };
});
console.log('debuff: 0条', JSON.stringify(debuff.a), '/ 10条', JSON.stringify(debuff.b), '/ 40条', JSON.stringify(debuff.c));
console.log('  视野下限 0.55?', debuff.c.v === 0.55 ? 'PASS' : 'FAIL');
console.log('  速度不受影响?', debuff.c.s === 1 && debuff.b.s === 1 ? 'PASS' : 'FAIL');

// 3) 确认扣电 0.8%
const ack = await page.evaluate(() => {
  const T = window.__TEST;
  const M = T.messages;
  const task = M.listOf('g1').find((m) => m.kind === 'task' && !m.acked);
  const before = T.story.battery;
  T.story.setUnread(M.unread);
  window.__QQ.ack ? window.__QQ.ack(task.id) : null;
  return { before, after: T.story.battery, id: task.id, unread: M.unread };
});
console.log('确认一条:', JSON.stringify(ack));

// 4) 噪音消息扣 0.2%
const noise = await page.evaluate(() => {
  const T = window.__TEST;
  const before = T.story.battery;
  const n = T.messages.openNoise('g3');
  if (n > 0) T.story.spendMessage('noise');
  return { before, after: T.story.battery, n };
});
console.log('浏览噪音:', JSON.stringify(noise), Math.abs(noise.before - noise.after - 0.2) < 0.05 ? 'PASS 扣 0.2%' : 'FAIL');

// 5) post.focus 跟随（现在是平滑过渡，要等它收敛）
const focus = await page.evaluate(async () => {
  const T = window.__TEST;
  T.story.setUnread(6);
  await T.waitFrames(40);
  return { focus: T.post.focus, vision: T.story.visionRadius };
});
console.log('视野:', JSON.stringify(focus), Math.abs(focus.focus - focus.vision) < 0.06 ? 'PASS 已收敛' : 'FAIL');

await browser.close();
