// 第一幕 · 音频 cue / 双后端单元测试（纯 node，FakeAudioContext）
//
// 覆盖（对应 ACT1-REWRITE-CONTRACTS §9 与验收 AU-01/06/15）：
//   1. cue 映射齐全 + 未知 cue 只记录不抛；
//   2. embedded：0 个 AudioContext（连读都不读）、只发 v/act/seq 消息、只用 3 个已交付素材、
//      不覆盖 act1_tension、window.__act1AudioMessages 可断言、静音只拦消息；
//   3. standalone：unlock 前 0 ctx（?preload 安全）、unlock 后恰好 1 个 ctx、总线/压缩/限幅齐、
//      主增益 ≤ -3dBFS 预算、节点创建、cue 全覆盖、灯管随 progress 变低、脚步自动计步、NaN 容错；
//   4. snapshot 字段完整、可序列化。
//
// 跑法：node test/unit/audio-cues.mjs

import { test, check, eq, near, ok, report } from './_lib.mjs';
import { AudioEngine } from '../../src/audio/engine.js';
import { inShell } from '../../src/audio/engine.js';
import {
  AUDIO_CUES,
  REQUIRED_CUES,
  EMBED_ASSETS,
  EMBED_PROCEDURAL_IDS,
  resolveCue,
  isKnownCue,
  embedSpecFor,
} from '../../src/audio/cues.js';

// ---------------------------------------------------------------------------
// Fake WebAudio（只实现本模块用到的方法；所有参数记录 value 供断言）
// ---------------------------------------------------------------------------
class FakeParam {
  constructor(v) {
    this.value = v;
    this.calls = 0;
  }
  setValueAtTime(v) { this.value = v; this.calls++; return this; }
  linearRampToValueAtTime(v) { this.value = v; this.calls++; return this; }
  exponentialRampToValueAtTime(v) { if (!(v > 0)) throw new Error('expRamp target must be > 0'); this.value = v; this.calls++; return this; }
  setTargetAtTime(v) { this.value = v; this.calls++; return this; }
  cancelScheduledValues() { return this; }
  setValueCurveAtTime(curve) { this.value = curve && curve.length ? curve[curve.length - 1] : this.value; return this; }
}

class FakeNode {
  constructor(ctx, kind) {
    this.ctx = ctx;
    this.kind = kind;
    this.type = '';
    this._outs = [];
    this._ins = [];
    ctx.nodes.push(this);
    ctx.counts[kind] = (ctx.counts[kind] || 0) + 1;
  }
  connect(dest) {
    this._outs.push(dest);
    if (dest && dest._ins) dest._ins.push(this);
    return dest;
  }
  disconnect() {
    for (const out of this._outs) {
      const arr = out && out._ins;
      if (arr) {
        const i = arr.indexOf(this);
        if (i >= 0) arr.splice(i, 1);
      }
    }
    this._outs.length = 0;
  }
  start(t) { this._started = t; }
  stop(t) { this._stopped = t; }
}

class FakeAudioContext {
  constructor() {
    this.currentTime = 0;
    this.sampleRate = 48000;
    this.state = 'suspended';
    this.nodes = [];
    this.counts = Object.create(null);
    this.gains = [];
    this.destination = new FakeNode(this, 'destination');
    FakeAudioContext.instances.push(this);
  }
  createGain() {
    const n = new FakeNode(this, 'gain');
    n.gain = new FakeParam(1);
    this.gains.push(n);
    return n;
  }
  createOscillator() {
    const n = new FakeNode(this, 'oscillator');
    n.frequency = new FakeParam(440);
    n.detune = new FakeParam(0);
    n.type = 'sine';
    return n;
  }
  createBiquadFilter() {
    const n = new FakeNode(this, 'biquad');
    n.frequency = new FakeParam(350);
    n.Q = new FakeParam(1);
    n.gain = new FakeParam(0);
    n.detune = new FakeParam(0);
    n.type = 'lowpass';
    return n;
  }
  createBufferSource() {
    const n = new FakeNode(this, 'buffersource');
    n.buffer = null;
    n.loop = false;
    n.playbackRate = new FakeParam(1);
    return n;
  }
  createDynamicsCompressor() {
    const n = new FakeNode(this, 'compressor');
    n.threshold = new FakeParam(-24);
    n.knee = new FakeParam(30);
    n.ratio = new FakeParam(12);
    n.attack = new FakeParam(0.003);
    n.release = new FakeParam(0.25);
    n.reduction = 0;
    return n;
  }
  createConvolver() {
    const n = new FakeNode(this, 'convolver');
    n.buffer = null;
    n.normalize = true;
    return n;
  }
  createStereoPanner() {
    const n = new FakeNode(this, 'panner');
    n.pan = new FakeParam(0);
    return n;
  }
  createBuffer(channels, length, sampleRate) {
    const data = [];
    for (let c = 0; c < channels; c++) data.push(new Float32Array(length));
    return {
      numberOfChannels: channels,
      length,
      sampleRate,
      duration: length / sampleRate,
      getChannelData: (c) => data[c],
    };
  }
  resume() { this.state = 'running'; return Promise.resolve(); }
  suspend() { this.state = 'suspended'; return Promise.resolve(); }
  close() { this.state = 'closed'; return Promise.resolve(); }
}
FakeAudioContext.instances = [];

const resetInstances = () => {
  FakeAudioContext.instances.length = 0;
};

// ---------------------------------------------------------------------------
// 假 window：embedded 用（parent !== window；AudioContext 访问即抛）
// ---------------------------------------------------------------------------
function makeShellWindow() {
  const posted = [];
  const win = {
    posted,
    parent: {
      postMessage(msg, target) {
        posted.push({ msg, target });
      },
    },
  };
  win.document = { hidden: false, visibilityState: 'visible', addEventListener() {}, removeEventListener() {} };
  Object.defineProperty(win, 'AudioContext', {
    configurable: true,
    get() {
      throw new Error('embedded 后端访问了 AudioContext！');
    },
  });
  return win;
}

function makeEngineStandalone(extra = {}) {
  resetInstances();
  return new AudioEngine({
    embedded: false,
    window: makePlainWindow(),
    createAudioContext: () => new FakeAudioContext(),
    listenVisibility: false,
    ...extra,
  });
}

function makePlainWindow() {
  return {
    document: {
      hidden: false,
      visibilityState: 'visible',
      addEventListener() {},
      removeEventListener() {},
    },
  };
}

// ===========================================================================
// 1. 契约与映射表
// ===========================================================================
test('inShell: node 无 window → false', () => {
  eq(inShell(null), false, 'inShell(null)');
  check('inShell(undefined-ish)', inShell({ parent: null }) === false);
});

test('inShell: window.parent !== window 为唯一判据', () => {
  const self = {};
  self.parent = self;
  eq(inShell(self), false, 'self parent → standalone');
  const iframeWin = { parent: { postMessage() {} } };
  eq(inShell(iframeWin), true, 'parent !== self → shell');
});

test('cue 表：必需 cue 齐全且有 standalone 实现', () => {
  for (const name of REQUIRED_CUES) {
    const r = resolveCue(name);
    check(`required ${name}`, !!r);
    if (r) check(`${name} standalone`, typeof r.spec.standalone === 'string' && r.spec.standalone.length > 0);
  }
  // 低电量四档必须是独立 key
  for (const n of ['lowbatt-20', 'lowbatt-10', 'lowbatt-5', 'lowbatt-1']) check(`lowbatt key ${n}`, !!AUDIO_CUES[n]);
  eq(isKnownCue('trip'), true, 'isKnownCue(trip)');
  eq(isKnownCue('definitely-not-a-cue'), false, 'isKnownCue(unknown)');
});

test('cue 表：embedded 只映射到已交付素材或外壳 procedural 兜底，且绝不覆盖 act1_tension', () => {
  for (const name of Object.keys(AUDIO_CUES)) {
    const spec = AUDIO_CUES[name].embed;
    if (!spec) continue;
    const legal = EMBED_ASSETS.includes(spec.id) || EMBED_PROCEDURAL_IDS.includes(spec.id);
    check(`embed asset ${name}`, legal, spec.id);
    check(`embed gain ${name}`, spec.gain > 0 && spec.gain <= 1, String(spec.gain));
    check(`embed fade ${name}`, spec.fade >= 0 && spec.fade <= 5000, String(spec.fade));
    check(`embed no tension ${name}`, spec.id !== 'act1_tension');
    if (spec.bus) check(`embed bus ${name}`, ['bgm', 'ambient', 'ui', 'sfx'].includes(spec.bus), spec.bus);
  }
  eq(embedSpecFor('trip').id, 'act1_trip', 'trip 走 procedural 兜底');
  eq(embedSpecFor('notify').id, 'act1_msg_in', 'notify 走 procedural 兜底');
  eq(embedSpecFor('notify').bus, 'ui', 'notify 走 ui 总线');
  eq(embedSpecFor('tension-peak'), null, 'tension-peak 仍静默（外壳自管张力床）');
  eq(embedSpecFor('impact').id, 'act1_bump', 'impact → act1_bump');
  eq(embedSpecFor('footstep').id, 'act1_footsteps', 'footstep → act1_footsteps');
  eq(embedSpecFor('unlock').id, 'act1_phone_unlock', 'unlock → act1_phone_unlock');
});

// ===========================================================================
// 2. embedded 后端
// ===========================================================================
test('embedded：构造/unlock/发消息全程不碰 AudioContext', () => {
  const win = makeShellWindow();
  const audio = new AudioEngine({ embedded: true, window: win });
  eq(audio.kind, 'embedded', 'kind');
  eq(audio.unlock(), true, 'unlock no-op 成功');
  const snap = audio.snapshot();
  eq(snap.audioContextCount, 0, 'audioContextCount=0');
  eq(snap.unlocked, true, 'snapshot.unlocked=true（外壳负责真实 unlock）');
  eq(snap.backend, 'embedded', 'snapshot.backend');
  eq(Array.isArray(win.__act1AudioMessages), true, 'window.__act1AudioMessages 已建立');
});

test('embedded：消息信封 v/act/seq + payload 规范', () => {
  const win = makeShellWindow();
  const audio = new AudioEngine({ embedded: true, window: win });
  eq(audio.cue('impact', { intensity: 1 }), true, 'impact 有素材');
  eq(audio.cue('footstep', { material: 'stairs' }), true, 'footstep 有素材');
  eq(audio.cue('unlock'), true, 'unlock 有素材');
  const msgs = win.__act1AudioMessages;
  eq(msgs.length, 3, '3 条消息');
  eq(win.posted.length, 3, 'postMessage 3 次');
  for (let i = 0; i < msgs.length; i++) {
    const m = msgs[i];
    eq(m.v, 1, `msg${i}.v`);
    eq(m.type, 'audio', `msg${i}.type`);
    eq(m.act, 'act1', `msg${i}.act`);
    eq(m.seq, i + 1, `msg${i}.seq 单调`);
    OkMsg(m);
  }
  eq(msgs[0].payload.id, 'act1_bump', 'impact id');
  eq(msgs[0].payload.bus, 'sfx', 'impact bus');
  eq(msgs[0].payload.action, 'play', 'impact action');
  eq(msgs[1].payload.id, 'act1_footsteps', 'footstep id');
  eq(msgs[2].payload.id, 'act1_phone_unlock', 'unlock id');
  eq(audio.snapshot().messageCount, 3, 'messageCount');
  eq(audio.snapshot().messageSeq, 3, 'messageSeq');
});

function OkMsg(m) {
  check('payload 存在', !!m.payload && typeof m.payload === 'object');
  check('gain ∈ (0,1]', m.payload.gain > 0 && m.payload.gain <= 1, String(m.payload.gain));
  check('fade 有限', Number.isFinite(m.payload.fade) && m.payload.fade >= 0, String(m.payload.fade));
  check('bus 合法', ['bgm', 'ambient', 'ui', 'sfx'].includes(m.payload.bus));
}

test('embedded：无 embed 映射的 cue 静默；有 procedural 映射的 cue 会发消息', () => {
  const win = makeShellWindow();
  const audio = new AudioEngine({ embedded: true, window: win });
  const before = win.__act1AudioMessages.length;
  eq(audio.cue('tension-peak'), false, 'tension-peak 静默（外壳自管）');
  eq(win.__act1AudioMessages.length, before, '静默 cue 不发消息');
  const snap0 = audio.snapshot();
  eq(snap0.errors, 0, '无错误');
  eq(snap0.skipped['tension-peak']['no-asset'], 1, 'tension-peak 记为 no-asset');
  eq(snap0.triggered['tension-peak'], 1, 'triggered 仍计数');
  // notify/trip/lowbatt 现在走外壳 procedural 兜底 → 必须发消息
  eq(audio.cue('notify'), true, 'notify 可发声（procedural）');
  eq(audio.cue('trip'), true, 'trip 可发声（procedural）');
  eq(audio.cue('lowbatt-1'), true, 'lowbatt 可发声（procedural）');
  const msgs = win.__act1AudioMessages;
  eq(msgs.length, before + 3, '3 条消息');
  eq(msgs[msgs.length - 3].payload.id, 'act1_msg_in', 'notify id');
  eq(msgs[msgs.length - 3].payload.bus, 'ui', 'notify bus');
  eq(msgs[msgs.length - 2].payload.id, 'act1_trip', 'trip id');
  eq(msgs[msgs.length - 2].payload.bus, 'sfx', 'trip bus');
  eq(msgs[msgs.length - 1].payload.id, 'act1_lowbatt', 'lowbatt id');
});

test('embedded：禁止覆盖 act1_tension 增益', () => {
  const win = makeShellWindow();
  const audio = new AudioEngine({ embedded: true, window: win });
  const before = win.__act1AudioMessages.length;
  eq(audio.send({ bus: 'ambient', id: 'act1_tension', action: 'gain', gain: 0.3 }), false, 'gain 被拒绝');
  eq(win.__act1AudioMessages.length, before, '没有发出');
  eq(audio.snapshot().errors, 1, '拒绝记一笔错误（可观测）');
});

test('embedded：未知 cue 只记录不抛', () => {
  const win = makeShellWindow();
  const audio = new AudioEngine({ embedded: true, window: win });
  let threw = false;
  try {
    audio.cue('nope-cue');
    audio.cue('');
    audio.cue(null);
    audio.cue(42);
    audio.cue({ bad: true });
  } catch (e) {
    threw = true;
  }
  eq(threw, false, '不抛');
  const snap = audio.snapshot();
  check('unknown 记录了 nope-cue', snap.unknown.includes('nope-cue'));
  check('unknown 记录空串以外的坏值', snap.unknown.length >= 2);
});

test('embedded：setMuted 只拦消息，不碰外壳总线', () => {
  const win = makeShellWindow();
  const audio = new AudioEngine({ embedded: true, window: win });
  audio.setMuted(true);
  const before = win.__act1AudioMessages.length;
  eq(audio.cue('impact'), false, '静音时 cue 返回 false');
  eq(win.__act1AudioMessages.length, before, '没有发消息');
  eq(audio.snapshot().skipped.impact.muted, 1, 'skipped.muted 记录');
  audio.setMuted(false);
  eq(audio.cue('impact'), true, '取消静音后恢复');
});

// ===========================================================================
// 3. standalone 后端
// ===========================================================================
test('standalone：unlock 前 0 个 AudioContext（?preload 安全）', () => {
  const audio = makeEngineStandalone();
  const snap = audio.snapshot();
  eq(snap.backend, 'standalone', 'backend');
  eq(snap.audioContextCount, 0, '未 unlock 不建 ctx');
  eq(FakeAudioContext.instances.length, 0, '工厂没被调用');
  eq(snap.ctxState, 'none', 'ctxState=none');
  eq(snap.masterGain, 0, 'masterGain=0');
});

test('standalone：unlock 恰好 1 个 ctx，总线/压缩/限幅齐，主增益 ≤ -3dBFS', () => {
  const audio = makeEngineStandalone();
  const okUnlock = audio.unlock();
  const snap = audio.snapshot();
  eq(okUnlock, true, 'unlock 成功');
  eq(snap.unlocked, true, 'snapshot.unlocked=true');
  eq(FakeAudioContext.instances.length, 1, '恰好 1 个 AudioContext');
  eq(snap.audioContextCount, 1, 'snapshot.audioContextCount=1');
  eq(snap.ctxState, 'running', 'ctx running');
  check('masterGain>0', snap.masterGain > 0, String(snap.masterGain));
  check('masterGain ≤ 0.708 (-3dB)', snap.masterGain <= 0.7081, String(snap.masterGain));
  near(snap.masterGainDB, -3, 0.05, 'masterGainDB');
  eq(snap.compressor, true, 'compressor');
  eq(snap.limiter, true, 'limiter');
  eq(snap.reverb, true, 'reverb');
  for (const b of ['bgm', 'ambient', 'ui', 'sfx']) check(`bus ${b}`, snap.busGains[b] > 0 && snap.busGains[b] <= 1, String(snap.busGains[b]));
  // 幂等
  audio.unlock();
  eq(FakeAudioContext.instances.length, 1, '重复 unlock 不建第二个 ctx');
  eq(audio.snapshot().audioContextCount, 1, 'count 仍为 1');
});

test('standalone：所有 GainNode 初值/终值都在 [0,1]（含 NaN 防护）', () => {
  const audio = makeEngineStandalone();
  audio.unlock();
  for (const cue of ['notify', 'impact', 'trip', 'lowbatt-1', 'tension-peak', 'orb-ping', 'door', 'unlock', 'ui', 'touch', 'swipe', 'stinger']) {
    audio.cue(cue, { level: 1, intensity: 1.2 });
  }
  const ctx = FakeAudioContext.instances[0];
  let bad = 0;
  let badVal = null;
  for (const g of ctx.gains) {
    const v = g.gain.value;
    if (!Number.isFinite(v) || v < 0 || v > 1) {
      bad++;
      badVal = v;
    }
  }
  eq(bad, 0, `非法增益数（例 ${badVal}）`);
  check('创建了大量节点', ctx.gains.length > 20, String(ctx.gains.length));
  eq(audio.snapshot().errors, 0, 'cue 全链路无错误');
});

test('standalone：cue 全覆盖（含 standalone 静默映射）', () => {
  const audio = makeEngineStandalone();
  audio.unlock();
  let err0 = audio.snapshot().errors;
  for (const name of REQUIRED_CUES) {
    const okCue = audio.cue(name);
    check(`standalone cue ${name}`, okCue === true, String(okCue));
  }
  // 额外 cue
  for (const name of ['stinger', 'ui', 'touch', 'swipe']) check(`extra cue ${name}`, audio.cue(name) === true);
  const snap = audio.snapshot();
  eq(snap.errors, err0, '无新增错误');
  for (const name of REQUIRED_CUES) eq(snap.triggered[name], 1, `triggered ${name}`);
});

test('standalone：灯管嗡鸣随 progress 变低变暗', () => {
  const audio = makeEngineStandalone();
  audio.unlock();
  const lamp = audio.backend._nodes.lamp;
  const f0 = lamp.osc1.frequency.value;
  const cut0 = lamp.filter.frequency.value;
  for (let i = 0; i < 80; i++) audio.update(0.25, { clock: { t: 120, progress: 1, battery: 1 } });
  const f1 = lamp.osc1.frequency.value;
  const cut1 = lamp.filter.frequency.value;
  check('基频下降', f1 < f0 - 10, `${f0} → ${f1}`);
  check('低通截止下降', cut1 < cut0 - 100, `${cut0} → ${cut1}`);
  check('目标区间', f1 >= 70 && f1 <= 76, String(f1));
});

test('standalone：自动脚步按位移计步，材质来自 world.isOnStairs', () => {
  const audio = makeEngineStandalone();
  audio.unlock();
  const clock = { t: 0, progress: 0, battery: 21 };
  const world = { isOnStairs: (x, z) => x > 0.5, isInRoom: () => false };
  // 第 1 帧只记录起点
  audio.update(0.25, { clock, player: { pos: { x: 0, z: 0 }, feet: 0 }, world });
  eq(audio.snapshot().footstepCount, 0, '起始帧不计步');
  // 走 1.0m → 超过一步 stride
  clock.t = 0.25;
  audio.update(0.25, { clock, player: { pos: { x: 1.0, z: 0 }, feet: 0 }, world });
  const snap = audio.snapshot();
  eq(snap.footstepCount, 1, '计 1 步');
  eq(snap.footstepMaterials.stairs, 1, '楼梯材质');
  check('速度平滑 > 1', snap.speed > 1, String(snap.speed));
  // 传送大跳不补脚步
  clock.t = 0.5;
  audio.update(0.25, { clock, player: { pos: { x: 40, z: 0 }, feet: 0 }, world });
  eq(audio.snapshot().footstepCount, 1, '传送不补脚步');
});

test('standalone：notify 高频连发自动降增益（不刺耳）', () => {
  const audio = makeEngineStandalone();
  audio.unlock();
  for (let i = 0; i < 8; i++) audio.cue('notify');
  check('notifyThrottled ≥ 3', audio.snapshot().notifyThrottled >= 3, String(audio.snapshot().notifyThrottled));
  eq(audio.snapshot().errors, 0, '无错误');
});

test('standalone：setMuted 走主增益，cue 不再发声', () => {
  const audio = makeEngineStandalone();
  audio.unlock();
  audio.setMuted(true);
  near(audio.snapshot().masterGain, 0.0001, 1e-9, '静音主增益');
  eq(audio.cue('impact'), false, '静音时 cue 返回 false');
  audio.setMuted(false);
  near(audio.snapshot().masterGain, 0.7079, 1e-3, '恢复主增益');
  eq(audio.cue('impact'), true, '恢复后发声');
});

test('standalone：NaN/缺参不抛、状态仍有限', () => {
  const audio = makeEngineStandalone();
  audio.unlock();
  let threw = false;
  try {
    audio.update(NaN, null);
    audio.update(Infinity, { clock: { t: NaN, progress: NaN, battery: NaN }, player: { pos: { x: NaN, z: 0 } } });
    audio.update(-5, { clock: null, player: { pos: null } });
    audio.cue('impact', { intensity: NaN, pan: NaN });
    audio.cue('footstep', { speed: NaN, material: 42 });
  } catch (e) {
    threw = true;
  }
  eq(threw, false, '不抛');
  const snap = audio.snapshot();
  check('t 有限', Number.isFinite(snap.t));
  check('progress 有限', Number.isFinite(snap.progress));
  check('battery 有限', Number.isFinite(snap.battery));
  check('speed 有限', Number.isFinite(snap.speed));
});

test('standalone：页面隐藏 suspend / 回到前台 resume', () => {
  resetInstances();
  const listeners = [];
  const doc = {
    hidden: false,
    visibilityState: 'visible',
    addEventListener(type, fn) { if (type === 'visibilitychange') listeners.push(fn); },
    removeEventListener() {},
  };
  const audio = new AudioEngine({ embedded: false, window: { document: doc }, createAudioContext: () => new FakeAudioContext() });
  audio.unlock();
  const ctx = FakeAudioContext.instances[0];
  eq(ctx.state, 'running', 'unlock 后 running');
  doc.hidden = true;
  doc.visibilityState = 'hidden';
  listeners.forEach((fn) => fn());
  eq(ctx.state, 'suspended', '隐藏后 suspend');
  doc.hidden = false;
  doc.visibilityState = 'visible';
  listeners.forEach((fn) => fn());
  eq(ctx.state, 'running', '回到前台 resume');
});

test('standalone：snapshot 可 JSON 序列化且字段完整', () => {
  const audio = makeEngineStandalone();
  audio.unlock();
  audio.cue('notify');
  audio.update(0.016, { clock: { t: 12, progress: 0.1, battery: 19 }, player: { pos: { x: 0, z: 0 } } });
  const snap = audio.snapshot();
  const json = JSON.stringify(snap);
  check('JSON 可序列化', typeof json === 'string' && json.length > 50);
  for (const k of ['backend', 'embedded', 'muted', 'audioContextCount', 'messageCount', 'cueCount', 'triggered', 'unknown', 'skipped', 't', 'progress', 'battery', 'peakCeilingDBFS', 'errors']) {
    check(`snapshot.${k} 存在`, k in snap);
  }
  eq(snap.peakCeilingDBFS, -3, '峰值预算 -3dBFS');
  eq(snap.backend, 'standalone', 'backend');
});

test('AudioEngine：embedded 默认值来自 inShell(win)', () => {
  const win = makeShellWindow();
  const a = new AudioEngine({ window: win });
  eq(a.embedded, true, '默认判定为 shell');
  const b = new AudioEngine({ window: makePlainWindow() });
  eq(b.embedded, false, '普通页面默认 standalone');
});

report();
