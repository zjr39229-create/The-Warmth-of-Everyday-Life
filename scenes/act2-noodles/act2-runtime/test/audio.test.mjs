// 音频逻辑测试（不依赖浏览器）：node test/audio.test.mjs
import { normalizeManifest, bedTargetGain, approach } from '../src/audio/logic.js';
import { AudioEngine } from '../src/audio/engine.js';
import { normalizeListenAudio, resolveListenDuck } from '../src/core/story.js';

let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.log('  ✗', m); } else console.log('  ✓', m); };

// --- 1. manifest 规范化 ---
{
  const m = normalizeManifest({
    master: 0.5,
    beds: [{ id: 'b', src: 'x.ogg', from: 0.5 }],
    cues: { bite: { src: 'b.ogg' } },          // 单个对象也应被接受
  });
  ok(m.master === 0.5, 'master 透传');
  ok(m.beds[0].gain === 0.6 && m.beds[0].loop === true, 'bed 默认值补齐');
  ok(Array.isArray(m.cues.bite) && m.cues.bite.length === 1, '单个 cue 自动包成数组');
}

// --- 2. 阈值 ---
{
  const bed = { from: 0.5, gain: 0.4 };
  ok(bedTargetGain(bed, 0.49) === 0, 'clarity < from → 0');
  ok(bedTargetGain(bed, 0.5) === 0.4, 'clarity == from → gain');
  ok(bedTargetGain({ gain: 0.7 }, 0) === 0.7, '没有 from 视为 0');
}

// --- 3. 平滑 ---
{
  let g = 0;
  for (let i = 0; i < 120; i++) g = approach(g, 1, 1 / 60, 1.2);
  ok(g > 0.9 && g <= 1, `1.2s 后逼近目标（g=${g.toFixed(3)}）`);
  ok(approach(0, 1, 0.016, 0) === 1, 'fade=0 → 立即到位');
}

// --- 4. 引擎：假后端 + 假 fetch ---
class FakeBackend {
  constructor() { this.loops = new Map(); this.once = 0; this.master = 1; this.n = 0; this.loaded = []; }
  async unlock() {}
  async loadBuffer(src) {
    this.loaded.push(src);
    if (src.includes('missing')) throw new Error('404');
    return { src };
  }
  playLoop(buf, gain, opts) { const h = { id: ++this.n, gain, opts, q: null }; this.loops.set(h.id, h); return h; }
  setLoopQuality(h, q) { h.q = q; }
  tickLoop() {}
  setGain(h, v) { h.gain = v; }
  stop(h) { this.loops.delete(h.id); }
  playOnce() { this.once++; }
  setMaster(v) { this.master = v; }
}

{
  globalThis.fetch = async (url) => ({ ok: true, json: async () => ({
    master: 0.8,
    beds: [
      { id: 'street', src: 'a.ogg', from: 0,    gain: 0.5, fade: 0.1 },
      { id: 'kitchen', src: 'b.ogg', from: 0.5, gain: 0.4, fade: 0.1 },
      { id: 'broken', src: 'missing.ogg', from: 0 },
    ],
    cues: { bite: [{ src: 'bite.ogg', gain: 0.9 }] },
  }) });

  const be = new FakeBackend();
  const eng = new AudioEngine(be, { log: () => {} });
  await eng.load('./audio.json');

  ok(eng.beds.size === 3, '3 条 bed 已登记');
  ok(eng.missing.length === 1, '缺失文件被记录而不抛错');

  await eng.unlock();
  eng.setClarity(0);
  for (let i = 0; i < 30; i++) eng.tick(0.05);
  ok(eng.beds.get('street').gain > 0.4, 'clarity=0：street 起来了');
  ok(eng.beds.get('kitchen').gain < 0.05, 'clarity=0：kitchen 未起');

  eng.setClarity(1);
  for (let i = 0; i < 40; i++) eng.tick(0.05);
  ok(eng.beds.get('kitchen').gain > 0.35, 'clarity=1：kitchen 起来了');

  const played = eng.play('bite');
  ok(played && be.once === 1, 'cue 能被触发');
  ok(eng.play('nope') === false, '未知 cue 安全返回 false');
}

// --- 5. pending 曲目（文件还没到）：不请求、不报 404、播了也没事 ---
// 这是"以后再把音频塞进来"那条缝：audio.json 先写路径 + pending:true，
// 引擎跳过下载（控制台不多一条 404），文件到位把 pending 删掉就通。
{
  globalThis.fetch = async () => ({ ok: true, json: async () => ({
    beds: [{ id: 'street', src: 'street.ogg', from: 0 }],
    cues: {
      ready: [{ src: 'ready.ogg' }],
      later: [{ src: 'later.ogg', pending: true }],
    },
  }) });

  const be = new FakeBackend();
  const eng = new AudioEngine(be, { log: () => {} });
  await eng.load('./audio.json');
  await eng.unlock();       // 没解锁之前 play() 一律返回 false（和浏览器里一样）

  ok(eng.pending.length === 1 && eng.pending[0].cue === 'later', 'pending 曲目被单独记下来');
  ok(!be.loaded.includes('later.ogg'), 'pending 曲目根本没去下载（不会有 404）');
  ok(be.loaded.includes('ready.ogg'), '没标 pending 的照常下载');
  ok(eng.play('later') === false, 'pending 曲目"播"了也安全返回 false');
  ok(eng.play('ready') === true, '已就绪的曲目正常播');
  ok(eng.missing.length === 0, 'pending 不算"缺失文件"（日志不会吓人）');
}

// --- 6. 背景音的质感链（2026-11-21）：参数随 clarity 到后端，换档要推、A/B 能关 ---
// 这一节守的是"闷/噪点"到底有没有真的走到播放节点上：算得再对，没传给后端也听不见。
{
  const mkFetch = () => async () => ({ ok: true, json: async () => ({
    quality: {
      fade: 0.8,
      lowpass: { freq: [900, 18000], q: 0.8 },
      crush: { bits: [8, 16], mix: [0.45, 0] },
      flutter: { rate: 0.19, depth: [0.12, 0] },
    },
    beds: [
      { id: 'street', src: 'a.ogg', from: 0, gain: 0.5, fade: 0.1, loopXfade: 1.5, offset: 2.0, dur: 60 },
      { id: 'music', src: 'b.ogg', from: 1, gain: 0.3, fade: 0.1, loopXfade: 3,
        quality: { lowpass: { freq: [2000, 18000] } } },   // 单条覆盖
    ],
  }) });

  globalThis.fetch = mkFetch();
  const be = new FakeBackend();
  const eng = new AudioEngine(be, { log: () => {} });
  await eng.load('./audio.json');
  await eng.unlock();

  const st = eng.beds.get('street');
  ok(!!st.handle, 'clarity=0：street 起播');
  ok(st.handle.opts.xfade === 1.5, '循环接缝的交叉淡化 1.5 s 传到了后端');
  ok(st.handle.opts.offset === 2.0 && st.handle.opts.dur === 60,
    '循环窗口（offset 2 s / dur 60 s）传到了后端 —— 素材尾巴有残留时靠它避开');
  ok(st.handle.opts.quality && Math.round(st.handle.opts.quality.lowpass.freq) === 900,
    `起播时就是 S0 的闷（低通 ${Math.round(st.handle.opts.quality?.lowpass.freq)} Hz）`);
  ok(st.handle.opts.quality.crush.mix === 0.45 && st.handle.opts.quality.crush.bits === 8,
    '起播时带着 S0 的量化噪点');

  eng.setClarity(1);
  for (let i = 0; i < 5; i++) eng.tick(0.05);
  ok(st.handle.q && Math.round(st.handle.q.lowpass.freq) === 18000, '换到 S3：截止频率被推到 18 kHz');
  ok(st.handle.q.crush.mix === 0, '换到 S3：干湿归零（完全干净）');
  ok(st.handle.q.fade === 0.8, '爬坡时长来自 manifest 的 quality.fade');

  const mus = eng.beds.get('music');
  ok(!!mus.handle, 'clarity=1：music 起来了');
  ok(Math.round(mus.handle.opts.quality.lowpass.freq) === 18000,
    'music 的单条覆盖在 clarity=1 时同样到 18 kHz');
  eng.setClarity(0);
  ok(Math.round(mus.handle.q?.lowpass.freq ?? 0) === 0 || Math.round(eng.beds.get('street').handle.q.lowpass.freq) === 900,
    '回到 S0：street 的截止频率回到 900 Hz');
  ok(Math.round(eng.beds.get('street').handle.q.lowpass.freq) === 900, 'street 确实回到 900 Hz');

  const info = eng.bedInfo();
  ok(info.length === 2 && info[0].id === 'street' && typeof info[0].lowpass === 'number',
    'bedInfo() 给出可读的运行状态（调参台状态行用）');
}

// --- 7. 两个 A/B 开关：?bedFx=0 旁路整条链、?bedXfade=0 退回硬循环 ---
{
  globalThis.fetch = async () => ({ ok: true, json: async () => ({
    quality: { lowpass: { freq: [900, 18000] } },
    beds: [{ id: 'street', src: 'a.ogg', from: 0, loopXfade: 2 }],
  }) });
  const be = new FakeBackend();
  const eng = new AudioEngine(be, { log: () => {}, fx: false, xfade: false });
  await eng.load('./audio.json');
  await eng.unlock();
  ok(eng.beds.get('street').handle.opts.quality === null, '?bedFx=0：后端拿到 null（节点根本不建）');
  ok(eng.beds.get('street').handle.opts.xfade === 0, '?bedXfade=0：退回整段硬循环');
  eng.setClarity(1);
  ok(eng.beds.get('street').handle.q === null, '旁路时换档也不会去写质感参数');
}

// --- 8. 聆听的播放侧高通（2026-11-22 修 pair-1/auntie-2 的"嗡嗡"）---
// 这条最容易"写了没接上"：数据里有 filter、normalizeListenAudio 不搬、_startListen 不传，
// 三处任一漏掉都不会报错，只是"听着还是嗡嗡"。这里把第一段钉住。
{
  const w = normalizeListenAudio({
    src: 'x.wav', from: 0, dur: 7, gain: 1.4, fadeIn: 0.2, fadeOut: 0.35,
    filter: { type: 'highpass', freq: 60, q: 0.7 },
  }, 3);
  ok(w.filter && w.filter.type === 'highpass' && w.filter.freq === 60 && w.filter.q === 0.7,
    'filter 原样穿过 normalizeListenAudio（highpass 60 Hz / Q 0.7）');
  ok(w.gain === 1.4 && w.fadeIn === 0.2, '同一份 window 的 gain / fadeIn 没被 filter 带歪');

  const nof = normalizeListenAudio({ src: 'x.wav', gain: 1 }, 3);
  ok(nof.filter === null, '没写 filter 的槽 → filter = null（不加料）');
  const bad = normalizeListenAudio({ src: 'x.wav', filter: { freq: 60 } }, 3);
  ok(bad.filter === null, 'filter 没有 type → 当作没写（不会建一个默认 highshelf）');
}

// --- 9. 槽级压低（pair-1 空档多，单独压得更狠）---
// 和 filter 一样是"三处接力"：数据 → normalizeListenAudio → resolveListenDuck → _duckSync。
// 漏一环就等于没压，而且不会报错。
{
  const w = normalizeListenAudio({ src: 'x.wav', duckTo: 0.18, shell: { ambient: 0.16, bgm: 0.28 } }, 3);
  ok(w.duckTo === 0.18, '槽级 duckTo 原样穿过（0.18）');
  ok(w.shell && w.shell.ambient === 0.16 && w.shell.bgm === 0.28, '槽级 shell 也穿过（ambient 0.16 / bgm 0.28）');

  const d = normalizeListenAudio({ src: 'x.wav' }, 3);
  ok(d.duckTo === null && d.shell === null, '没写的槽 → duckTo / shell 都是 null（沿用全局）');

  const clamp = normalizeListenAudio({ src: 'x.wav', duckTo: -3 }, 3);
  ok(clamp.duckTo === 0, 'duckTo 超范围夹住（-3 → 0）');
  const junk = normalizeListenAudio({ src: 'x.wav', duckTo: 'x' }, 3);
  ok(junk.duckTo === null, 'duckTo 不是数字 → 当作没写');

  // 合成的 profile：槽级盖全局；没写槽的就用全局（这里最容易踩 +null===0 的坑）
  const G = { duckTo: 0.3, duckInSec: 0.25, duckOutSec: 0.6, shell: { ambient: 0.3, bgm: 0.45 }, shellFadeSec: 250 };
  const p1 = resolveListenDuck(G, normalizeListenAudio({ duckTo: 0.18, shell: { ambient: 0.16, bgm: 0.28 } }, 3));
  ok(p1.to === 0.18 && p1.shell.ambient === 0.16 && p1.shell.bgm === 0.28, '槽级 duckTo / shell 盖掉全局');
  ok(p1.inSec === 0.25 && p1.outSec === 0.6 && p1.shellFadeSec === 250, '没覆盖的字段（压入/放开/外壳淡化）沿用全局');
  const p2 = resolveListenDuck(G, normalizeListenAudio({ src: 'x.wav' }, 3));
  ok(p2.to === 0.3 && p2.shell.ambient === 0.3, '没写槽级压低 → 用全局 0.30（不是 0）');
}

console.log(fails === 0 ? '\n全部通过' : `\n${fails} 项失败`);
process.exit(fails ? 1 : 0);
