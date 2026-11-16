// outro._finish() 的纯 Node 单测（不需要浏览器）：
//   1) 嵌在 iframe 里（window.parent !== window）→ 发 postMessage、不跳 URL
//   2) 独立运行（window.parent === window）→ 走 location.href 兜底
//   3) 独立运行 + 没有 nextUrl → 加 act1-ended
// 用法：node test/outro-postmessage.mjs
const calls = [];
const classList = [];
const hrefs = [];

const fakeLo = {
  exposureScale: 1, satScale: 1.02, fade: 0, fadeLock: false,
};
const mkPost = () => ({ ...fakeLo });

// --- 场景 1：嵌入 iframe ---
globalThis.document = { body: { classList: { add: (c) => classList.push(c) } } };
globalThis.location = { get href() { return 'file:///standalone'; }, set href(v) { hrefs.push(v); } };
globalThis.window = {
  parent: { postMessage: (msg, origin) => calls.push({ msg, origin }) },
  dispatchEvent: () => {},
};

const { Outro } = await import('../src/phone/outro.js');

const a = new Outro({ phone: null, post: mkPost(), screenUI: null });
a.start('http://example/act2.html', { fast: true });
a._startAt = performance.now() - 5000; // 直接推到时间轴末尾
a.update(0);
const embedded = {
  calls: JSON.parse(JSON.stringify(calls)),
  hrefs: hrefs.slice(),
  classList: classList.slice(),
};

// --- 场景 2：独立运行（parent === window），有 URL ---
calls.length = 0; hrefs.length = 0; classList.length = 0;
globalThis.window = { parent: globalThis.window ?? null, dispatchEvent: () => {} };
globalThis.window.parent = globalThis.window; // 模拟顶层窗口
const b = new Outro({ phone: null, post: mkPost(), screenUI: null });
b.start('http://example/act2.html', { fast: true });
b._startAt = performance.now() - 5000;
b.update(0);
const standalone = { calls: calls.slice(), hrefs: hrefs.slice(), classList: classList.slice() };

// --- 场景 3：独立运行，无 URL ---
calls.length = 0; hrefs.length = 0; classList.length = 0;
const c = new Outro({ phone: null, post: mkPost(), screenUI: null });
c.start(null, { fast: true });
c._startAt = performance.now() - 5000;
c.update(0);
const noUrl = { calls: calls.slice(), hrefs: hrefs.slice(), classList: classList.slice() };

const pass =
  embedded.calls.length === 1 &&
  embedded.calls[0].msg.type === 'transition' &&
  embedded.calls[0].msg.act === 'act1' &&
  embedded.calls[0].msg.payload.to === 'black' &&
  embedded.calls[0].msg.payload.hold === 1200 &&
  embedded.calls[0].msg.payload.next === 'act2' &&
  embedded.hrefs.length === 0 &&
  standalone.hrefs.length === 1 &&
  standalone.calls.length === 0 &&
  noUrl.classList.includes('act1-ended') &&
  noUrl.hrefs.length === 0;

console.log('embedded  :', JSON.stringify(embedded));
console.log('standalone:', JSON.stringify(standalone));
console.log('noUrl     :', JSON.stringify(noUrl));
console.log(pass ? 'PASS outro postMessage' : 'FAIL outro postMessage');
process.exitCode = pass ? 0 : 1;
