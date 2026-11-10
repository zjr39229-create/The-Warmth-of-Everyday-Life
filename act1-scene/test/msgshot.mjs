// 消息 UI 截图：私聊（剧情）与任务消息
import { chromium } from 'playwright-core';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const browser = await chromium.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-sandbox', '--allow-file-access-from-files'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto('file:///' + path.join(ROOT, 'index.html').replace(/\\/g, '/') + '?dpr=1', { waitUntil: 'load', timeout: 60000 });
await page.waitForFunction(() => !!window.__TEST?.messages, { timeout: 30000 });
await page.click('#enterBtn');
await page.waitForFunction(() => window.__TEST.input.keysEnabled, { timeout: 90000 });

await page.evaluate(async () => {
  const T = window.__TEST;
  T.phone.setRaise(1);
  T.phone.raiseTarget = 1;
  await T.waitFrames(30);
  window.__QQ.open('f1');
  await T.waitFrames(10);
});
await page.screenshot({ path: path.join(ROOT, 'screenshots', 'shot-qq-private.png') });

await page.evaluate(async () => {
  const T = window.__TEST;
  // 塞两条任务，看角标和「收到」按钮
  window.__QQ.push('g1', { from: '辅导员', kind: 'task', text: '明早帮我带个充电宝？我忘带了。收到说一声。' });
  window.__QQ.push('g1', { from: '辅导员', kind: 'task', text: '明晚班级会议，全体参加，不许请假。收到请回复。' });
  window.__QQ.open('g1');
  await T.waitFrames(10);
});
await page.screenshot({ path: path.join(ROOT, 'screenshots', 'shot-qq-task.png') });

const info = await page.evaluate(() => ({
  unread: window.__TEST.messages.unread,
  focus: window.__TEST.post.focus,
  vision: window.__TEST.story.visionRadius,
}));
console.log(JSON.stringify(info));
await browser.close();
