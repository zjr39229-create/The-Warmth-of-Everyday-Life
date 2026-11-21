// 声音锁（ducking）与"exempt 主线"的自检 —— 用假后端跑，node 直接跑：
//   node test/duck.test.mjs
//
// 为什么值得单测：这条链路全是"听感"，代码错了不会报错，只会**听起来没变化**：
//   · duck 压到了 bed 的算式上而不是总线上 → 压两次（环境几乎没了）或压不到（等于没做）；
//   · 聆听对白忘了 exempt → 把主角音自己也压了（人声变小，最典型的翻车）；
//   · 镜头拉回后忘了放回 → 整幕后面一直是闷的。
import { AudioEngine } from '../src/audio/engine.js';
import { STORY } from '../src/core/story-data.js';

let fails = 0;
const ok = (cond, msg, extra) => {
  if (!cond) { fails++; console.log('  ✗', msg, extra ?? ''); } else console.log('  ✓', msg);
};
const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;

// ---- 假后端：只记账，不出声 ----
function makeBackend() {
  const calls = { duck: [], windows: [], loads: [] };
  return {
    calls,
    available: true,
    async unlock() {},
    async loadBuffer(src) { calls.loads.push(src); return { duration: 7, fake: true }; },
    playLoop() { return {}; },
    playOnce() {},
    playWindow(buf, opts) { calls.windows.push({ buf, ...opts }); return { g: { gain: { value: 1 } } }; },
    setGain() {},
    setDuck(v, sec) { calls.duck.push([v, sec]); },
    getDuck() { return 1; },
    setMaster() {},
    dispose() {},
  };
}

console.log('\n[1] duck()：目标值 / 时长 / 夹逼');
{
  const be = makeBackend();
  const e = new AudioEngine(be, { log: () => {} });
  ok(e.duckNow === 1, '出厂是 1（不压）');
  e.duck(0.3, 0.25);
  ok(near(e.duckNow, 0.3), 'duckNow 跟着变（0.3）');
  ok(be.calls.duck.length === 1 && near(be.calls.duck[0][0], 0.3) && near(be.calls.duck[0][1], 0.25),
    '压到 0.3、用 0.25 s 渐变', JSON.stringify(be.calls.duck));
  e.duck(1, 0.6);
  ok(near(e.duckNow, 1), '能放回 1');
  e.duck(2, 0.3);   ok(near(e.duckNow, 1), '超过 1 被夹到 1');
  e.duck(-5, 0.3);  ok(near(e.duckNow, 0), '负数被夹到 0');
  e.duck('x', 0.3); ok(near(e.duckNow, 1), '非数字回落到 1（不 NaN）');
}

console.log('\n[2] playWindow：exempt 必须原样传到后端');
{
  const be = makeBackend();
  const e = new AudioEngine(be, { log: () => {} });
  await e.playWindow({ src: 'listen.wav', from: 1, dur: 10, exempt: true, fadeOut: 0.04 });
  ok(be.calls.windows.length === 1, '播了一次');
  ok(be.calls.windows[0].exempt === true, '聆听对白 exempt=true（不被声音锁压）');
  ok(be.calls.windows[0].from === 1 && be.calls.windows[0].dur === 10, '窗口参数原样传下去');
  await e.playWindow({ src: 'bus.wav', from: 1, dur: 6, fadeIn: 0.45, fadeOut: 0.9 });
  ok(be.calls.windows[1].exempt === false, '环境音默认 exempt=false（受声音锁控制）');
  ok(near(be.calls.windows[1].fadeIn, 0.45) && near(be.calls.windows[1].fadeOut, 0.9), '淡入淡出参数传下去');
}

console.log('\n[3] 解码缓存：同一段只下载/解码一次');
{
  const be = makeBackend();
  const e = new AudioEngine(be, { log: () => {} });
  await e.playWindow({ src: 'a.wav', dur: 6 });
  await e.playWindow({ src: 'a.wav', dur: 6 });
  ok(be.calls.loads.length === 1, `loadBuffer 只调了一次（${be.calls.loads.length}）`);
  ok(be.calls.windows.length === 2, '但播了两次');
}

console.log('\n[4] 数据表里的参数是合理的');
{
  const A = STORY.listen.audio;
  ok(!!A, 'STORY.listen.audio 存在');
  ok(A.duckTo > 0 && A.duckTo < 1, `压到 ${A.duckTo}（在 0..1 之间）`);
  ok(A.duckTo <= 0.5, '压得够狠（<= 0.5，否则听不出"让位"）');
  ok(A.duckInSec > 0 && A.duckInSec <= 1, `进 ${A.duckInSec}s（不太突兀也不拖沓）`);
  ok(A.duckOutSec > 0 && A.duckOutSec <= 2, `出 ${A.duckOutSec}s`);
  ok(A.duckOutSec >= A.duckInSec, '出比进慢（放回来更缓）');
  ok(A.shell && A.shell.ambient > 0 && A.shell.ambient < 1, `请外壳压 ambient 到 ${A.shell.ambient}`);
  ok(A.shell && A.shell.bgm > 0 && A.shell.bgm < 1, `bgm 压到 ${A.shell.bgm}`);
  ok(A.shell.bgm > A.shell.ambient, '收音机（bgm）比环境压得轻（它是氛围的一部分）');
}

console.log(fails ? `\n✗  ${fails} 项没过\n` : '\n✓ 全部通过\n');
process.exit(fails ? 1 : 0);
