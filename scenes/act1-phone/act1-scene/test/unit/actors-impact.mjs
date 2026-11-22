// 演出层 · 撞人编排（impact.js）纯 node 单测 —— **不开浏览器**
//
// 覆盖：
//   · 四件套编排（镜头 impact / 手机 shake / 字幕 emit / 音频 cue）顺序与参数；
//   · 冷却：同一行人 2s、全局 0.3s（时间源可注入，测试用假时钟）；
//   · 电量 <10% → 只出「……」；无锚点 → 屏幕中心兜底；
//   · 依赖缺失静默降级（不崩）；reset 清冷却；
//   · U16 静态不变量：撞人绝不触发 trip。
//
//   node test/unit/actors-impact.mjs
import { test, check, eq, near, ok, report } from './_lib.mjs';
import { readFileSync } from 'node:fs';
import { Impact, IMPACT } from '../../src/actors/impact.js';
import { IMPACT_LINES, pickImpactLine, SILENT_LINE } from '../../src/actors/lines.js';

function clock(t) { let now = t; return { get: () => now, add: (d) => { now += d; } }; }

function fakeStage() {
  const calls = [];
  return {
    calls,
    camera: { impact(o) { calls.push(['camera', o]); return true; } },
    phone: { device: { shake(i, d) { calls.push(['shake', i, d]); } } },
    subtitles: { emit(o) { calls.push(['emit', o]); return {}; } },
    audio: { cue(name, o) { calls.push(['audio', name, o]); } },
  };
}

test('编排：一次撞击 → 镜头 + 手机 + 字幕 + 音频（顺序固定）', () => {
  const c = clock(10);
  const st = fakeStage();
  const impact = new Impact({ ...st, battery: 21, now: c.get });
  const anchor = { x: 1, y: 1.7, z: 12 };
  eq(impact.trigger({ anchor, intensity: 1.2, pedId: 2 }), true, '触发成功');
  const kinds = st.calls.map((x) => x[0]);
  eq(JSON.stringify(kinds), JSON.stringify(['camera', 'shake', 'emit', 'audio']), '顺序：镜头→手机→字幕→音频');
  const cam = st.calls[0][1];
  near(cam.intensity, 1.2, 1e-9, '镜头强度透传');
  eq(JSON.stringify(cam.anchor), JSON.stringify(anchor), '镜头拿到的锚点');
  const shake = st.calls[1];
  ok(shake[1] > 0 && shake[2] > 0, `手机晃动 intensity=${shake[1]} dur=${shake[2]}`);
  const emit = st.calls[2][1];
  ok(IMPACT_LINES.some((l) => l.text === emit.text), `字幕文案来自文案池（${emit.text}）`);
  eq(JSON.stringify(emit.anchor), JSON.stringify(anchor), '字幕从人影头部发射（anchor 透传）');
  eq(emit.style, 'hei', 'hei 黑体');
  eq(st.calls[3][1], 'impact', "audio.cue('impact')");
  eq(impact.snapshot().impacts, 1);
  ok(impact.lastEvent && impact.lastEvent.camera && impact.lastEvent.phone && impact.lastEvent.audio, 'lastEvent 记录四件套');
});

test('冷却：同一行人 2s 内拒绝、2s 后可再撞；全局 0.3s 拒绝连发', () => {
  const c = clock(0);
  const st = fakeStage();
  const impact = new Impact({ ...st, now: c.get, battery: 21 });
  const anchor = { x: 0, y: 1.6, z: 12 };
  eq(impact.trigger({ anchor, pedId: 0 }), true, '第 1 次');
  c.add(IMPACT.GLOBAL_CD + 0.01);
  eq(impact.trigger({ anchor, pedId: 0 }), false, '同一行人 0.31s 后仍拒绝（2s 冷却）');
  eq(impact.trigger({ anchor, pedId: 1 }), true, '不同行人过了全局冷却 → 可以');
  c.add(IMPACT.GLOBAL_CD - 0.05);
  eq(impact.trigger({ anchor, pedId: 2 }), false, '全局 0.3s 内拒绝（哪怕不同行人）');
  c.add(1.5);
  eq(impact.trigger({ anchor, pedId: 0 }), true, '2s 后同一行人可再撞');
  ok(impact.snapshot().rejected >= 2, `拒绝计数 ${impact.snapshot().rejected}`);
  // reset 清冷却
  impact.reset();
  eq(impact.trigger({ anchor, pedId: 0 }), true, 'reset 后立刻可触发');
});

test('电量 <10% → 只出「……」；正常电量文案在池内', () => {
  const mkImpact = (battery) => {
    const st = fakeStage();
    const imp = new Impact({ ...st, battery, now: () => 100 });
    imp.trigger({ anchor: { x: 0, y: 1.6, z: 12 }, pedId: 0 });
    return st.calls.find((x) => x[0] === 'emit')[1].text;
  };
  eq(mkImpact(9), SILENT_LINE.text, '电量 9% → 省略号');
  eq(mkImpact(3.5), '……', '电量 3.5% → 省略号');
  for (const b of [21, 11, 21]) {
    const t = mkImpact(b);                       // 只取一次样本（不要放进 some 的谓词里逐次抽样）
    ok(IMPACT_LINES.some((l) => l.text === t), `电量 ${b}% → 池内文案（${t}）`);
  }
  // battery 也可传函数 / clock
  const st = fakeStage();
  const impFn = new Impact({ ...st, getBattery: () => 5, now: () => 0 });
  impFn.trigger({ pedId: 0 });
  eq(st.calls.find((x) => x[0] === 'emit')[1].text, '……', 'getBattery() 生效');
  const st2 = fakeStage();
  const impClock = new Impact({ ...st2, clock: { battery: 4 }, now: () => 0 });
  impClock.trigger({ pedId: 0 });
  eq(st2.calls.find((x) => x[0] === 'emit')[1].text, '……', 'clock.battery 生效');
});

test('无锚点（强制撞人调试）→ 字幕退屏幕中心，不崩', () => {
  const st = fakeStage();
  const impact = new Impact({ ...st, now: () => 0 });
  eq(impact.trigger({ pedId: 3 }), true);
  const emit = st.calls.find((x) => x[0] === 'emit')[1];
  ok(emit.screen && Number.isFinite(emit.screen.x) && Number.isFinite(emit.screen.y), '退化为 screen 锚点');
  eq(emit.anchor, null, '没有世界锚点');
});

test('依赖缺失静默降级：空 stage 也能触发（不抛异常，计数正确）', () => {
  const imp = new Impact({ now: () => 0 });
  let threw = null;
  let r = false;
  try { r = imp.trigger({ anchor: { x: 0, y: 1.6, z: 12 }, pedId: 0 }); } catch (e) { threw = e; }
  eq(threw, null, '不抛异常');
  eq(r, true, '仍然算一次撞人（演出层全缺也不崩）');
  eq(imp.lastEvent.camera, false); eq(imp.lastEvent.phone, false); eq(imp.lastEvent.audio, false);
  // 坏依赖（方法抛错）也不崩
  const bad = new Impact({
    camera: { impact() { throw new Error('cam'); } },
    phone: { device: { shake() { throw new Error('shake'); } } },
    subtitles: { emit() { throw new Error('emit'); } },
    audio: { cue() { throw new Error('cue'); } },
    now: () => 0,
  });
  let threw2 = null;
  try { bad.trigger({ anchor: { x: 0, y: 1, z: 0 }, pedId: 0 }); } catch (e) { threw2 = e; }
  eq(threw2, null, '依赖内部抛错被隔离');
  eq(bad.snapshot().impacts, 1, '仍计一次');
});

test('phone 兼容 {device} 与 device 本体；intensity 钳到 [0.25,2]', () => {
  const calls = [];
  const dev = { shake(i, d) { calls.push([i, d]); } };
  const imp1 = new Impact({ phone: dev, now: () => 0 });
  imp1.trigger({ pedId: 0, intensity: 99 });
  ok(calls.length === 1 && calls[0][1] <= 2 + 1e-9, `强度被钳制（${calls[0] && calls[0][1]}）`);
  calls.length = 0;
  const imp2 = new Impact({ phone: { device: dev }, now: () => 0 });
  imp2.trigger({ pedId: 0, intensity: -5 });
  ok(calls.length === 1 && calls[0][1] >= 0.25 - 1e-9, 'device 本体形状也生效 + 下限钳制');
});

test('文案池：3 条、权重 45/35/20、确定性', () => {
  eq(IMPACT_LINES.length, 3);
  eq(IMPACT_LINES.reduce((s, l) => s + l.weight, 0), 100);
  // 固定 rng 序列 → 同一串文案（可复现）
  let i = 0;
  const seq = () => { i = (i * 16807 + 7) % 2147483647; return i / 2147483647; };
  const a = []; for (let k = 0; k < 50; k++) a.push(pickImpactLine(21, seq).text);
  i = 0;
  const b = []; for (let k = 0; k < 50; k++) b.push(pickImpactLine(21, seq).text);
  eq(JSON.stringify(a), JSON.stringify(b), '同 rng 序列同文案');
  // 权重分布大致正确（大样本 ±12pp）
  let seed = 12345;
  const rng = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const count = {};
  for (let k = 0; k < 4000; k++) { const t = pickImpactLine(21, rng).text; count[t] = (count[t] || 0) + 1; }
  const pct = (t) => (count[t] || 0) / 40;
  for (const line of IMPACT_LINES) ok(Math.abs(pct(line.text) - line.weight) < 12, `${line.text} 占比 ${pct(line.text).toFixed(0)}%`);
  // 坏 rng → 不崩，仍出池内文案
  ok(IMPACT_LINES.some((l) => l.text === pickImpactLine(21, () => NaN).text), '坏 rng 退化仍出池内文案');
});

test('pedId 容错：null/对象/越界 → 只走全局冷却（App 可能传 ev.ped 对象）', () => {
  const c = clock(0);
  const st = fakeStage();
  const impact = new Impact({ ...st, now: c.get });
  eq(impact.trigger({ pedId: null }), true, 'pedId=null 可触发');
  c.add(0.5);
  eq(impact.trigger({ pedId: { x: 1 } }), true, 'pedId=对象 可触发（不写坏 typed array）');
  c.add(0.1);
  eq(impact.trigger({ pedId: 0 }), false, '全局冷却内仍拒绝');
  eq(impact.trigger({ pedId: 999 }), false, '全局冷却内仍拒绝（越界 id 不崩）');
});

test('静态：撞人绝不触发 trip / 剧情（U16）', () => {
  const src = readFileSync(new URL('../../src/actors/impact.js', import.meta.url), 'utf8');
  ok(!/\btriggerTrip\b/.test(src), '无 triggerTrip');
  ok(!/\btrip\s*\.\s*begin\b/.test(src) && !/\bbeginTrip\b/.test(src), '无 trip.begin/beginTrip');
  ok(!/from\s+['"][^'"]*(trip|director|narrative)/.test(src), '不 import trip/director/narrative');
  ok(/不惩罚/.test(src) && /不扣电|不减速|不摔倒/.test(src), '模块头写清"不惩罚"不变量');
});

test('R6：注入 text3d → 优先 3D 世界空间发射、不重复出 DOM 字幕；失败/异常回退字幕', () => {
  // 成功：spawn 拿到 phrase/anchor/intensity；subtitles.emit 不调用
  const st = fakeStage();
  const spawns = [];
  const text3d = { spawn(o) { spawns.push(o); return true; } };
  const imp = new Impact({ ...st, text3d, now: () => 0, rng: () => 0.5 });
  eq(imp.trigger({ anchor: { x: 1, y: 1.7, z: 12 }, intensity: 1.4, pedId: 5 }), true, '触发成功');
  eq(spawns.length, 1, 'text3d.spawn 调用一次');
  eq(spawns[0].anchor.x, 1, 'anchor 透传给 3D');
  eq(spawns[0].intensity, 1.4, 'intensity 透传给 3D');
  ok(typeof spawns[0].phrase === 'string' && spawns[0].phrase.length > 0, `phrase 来自文案池（${spawns[0].phrase}）`);
  eq(st.calls.some((c) => c[0] === 'emit'), false, '3D 成功时不重复出 DOM 字幕');
  eq(imp.lastEvent.text3d, true, 'lastEvent.text3d=true');
  // 仍保留镜头/手机/音频四件套
  const kinds = st.calls.map((c) => c[0]);
  ok(kinds.includes('camera') && kinds.includes('shake') && kinds.includes('audio'), '镜头/手机/音频不受影响');

  // 返回 false → 回退字幕
  const st2 = fakeStage();
  const imp2 = new Impact({ ...st2, text3d: { spawn() { return false; } }, now: () => 0 });
  imp2.trigger({ anchor: { x: 0, y: 1.6, z: 12 }, pedId: 0 });
  eq(st2.calls.filter((c) => c[0] === 'emit').length, 1, 'spawn=false → 回退 DOM 字幕');
  eq(imp2.lastEvent.text3d, false, 'lastEvent.text3d=false');

  // 抛异常 → 回退字幕且不崩
  const st3 = fakeStage();
  const imp3 = new Impact({ ...st3, text3d: { spawn() { throw new Error('3d boom'); } }, now: () => 0 });
  let threw = null;
  try { imp3.trigger({ anchor: { x: 0, y: 1.6, z: 12 }, pedId: 0 }); } catch (e) { threw = e; }
  eq(threw, null, '3D 异常被隔离');
  eq(st3.calls.filter((c) => c[0] === 'emit').length, 1, '异常后回退字幕');
  eq(imp3.snapshot().impacts, 1, '仍计一次撞人');
});

report();
