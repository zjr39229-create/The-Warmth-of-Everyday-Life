// 单元测试：render/post.js 剧情曲线 + render/quality.js 画质裁决（纯 node，无 WebGL）
//
// 覆盖（契约 §7 / §15.5）：
//   · applyStory 端点 / 单调 / 冻结 / NaN / unread 上限（≤20% 叠加）
//   · 4 档量化的时间区间（0.524 / 0.905 观感）
//   · Post.applyStory 冻结幂等 / 解冻 / 旧入口 setStoryTime 兼容 / setQualityTier 执行端
//   · Quality 滞回不振荡（模拟帧时间序列）、强制档位、NaN 帧时间、快照字段
//
// 运行：node test/unit/render-curves.mjs
import {
  Post, storyCurves, BINARY_RANGE,
} from '../../src/render/post.js';
import { Quality } from '../../src/render/quality.js';
import { test, check, eq, near, between, ok, report } from './_lib.mjs';

const SAMPLES = (() => {
  const a = [];
  for (let i = 0; i <= 100; i++) a.push(i / 100);
  return a;
})();

// ---------------------------------------------------------------------------
// 1. 纯曲线：端点 / 单调 / 冻结 / NaN / unread
// ---------------------------------------------------------------------------

test('storyCurves 起点：暖白（饱和、无量化、全视野）', () => {
  const c = storyCurves(0, 0, false);
  near(c.sat, 1.0, 1e-6, 'p=0 饱和 = 1');
  near(c.binary, 0, 1e-9, 'p=0 无量化');
  near(c.focus, 1.0, 1e-6, 'p=0 视野全开');
  near(c.exposure, 1.0, 1e-6, 'p=0 曝光不抬');
  check(c.cool < 0.25, '起点冷暗部 grade 弱（避免青蓝）');
  check(c.warm >= 0.3, '起点暖高光 grade 保留（暖白）');
  check(c.tintB <= 0.99, '起点 tint 偏暖（不加蓝）');
});

test('storyCurves 终点：黑白（uSat ≤ 0.08）+ 4 档量化 + 暗角/颗粒/色散增强', () => {
  const end = storyCurves(1, 0, false);
  check(end.sat <= 0.08, `末段 sat=${end.sat.toFixed(3)} ≤ 0.08`);
  near(end.binary, 1, 1e-6, '末段量化满档');
  check(end.focus <= 0.72 && end.focus >= 0.55, `末段视野椭圆收窄（focus=${end.focus.toFixed(3)}）`);
  const start = storyCurves(0, 0, false);
  check(end.vignette > start.vignette, '暗角随进度增强');
  check(end.grain > start.grain, '颗粒随进度增强');
  check(end.ca > start.ca, '色散随进度增强');
  near(end.tintR, 1, 1e-9);
});

test('storyCurves 单调：sat↓ / binary↑ / focus↓ / vignette↑ / grain↑ / ca↑', () => {
  let prev = storyCurves(0, 0, false);
  let bad = null;
  for (const p of SAMPLES) {
    const c = storyCurves(p, 0, false);
    if (c.sat > prev.sat + 1e-9) bad = `sat 非单调 @${p}`;
    if (c.binary < prev.binary - 1e-9) bad = `binary 非单调 @${p}`;
    if (c.focus > prev.focus + 1e-9) bad = `focus 非单调 @${p}`;
    if (c.vignette < prev.vignette - 1e-9) bad = `vignette 非单调 @${p}`;
    if (c.grain < prev.grain - 1e-9) bad = `grain 非单调 @${p}`;
    if (c.ca < prev.ca - 1e-9) bad = `ca 非单调 @${p}`;
    for (const k of ['sat', 'binary', 'focus', 'vignette', 'grain', 'ca', 'cool', 'warm', 'exposure']) {
      if (!Number.isFinite(c[k])) bad = `${k} 非有限 @${p}`;
    }
    if (bad) break;
    prev = c;
  }
  ok(!bad, bad || '全部曲线单调且有限');
});

test('binary 区间沿用旧观感（t≈63s 起 / t≈109s 满档）', () => {
  near(BINARY_RANGE.p0, 1 - 10 / 21, 1e-9);
  near(BINARY_RANGE.p1, 1 - 2 / 21, 1e-9);
  near(storyCurves(BINARY_RANGE.p0, 0, false).binary, 0, 1e-9, 'p0 前为 0');
  near(storyCurves(BINARY_RANGE.p1, 0, false).binary, 1, 1e-9, 'p1 满档');
  const at66 = storyCurves(66 / 120, 0, false).binary;
  between(at66, 0.0, 0.5, 't=66s（电量<10%）刚开始量化');
  const at120 = storyCurves(1, 0, false).binary;
  near(at120, 1, 1e-9);
});

test('unread 对视野的叠加 ≤ 时间收窄的 20%（且 ≤0.06）', () => {
  let worst = 0;
  let bad = null;
  for (const p of SAMPLES) {
    const base = storyCurves(p, 0, false).focus;
    const withU = storyCurves(p, 5, false).focus;
    if (withU > base + 1e-9) bad = `unread 反而放宽视野 @${p}`;
    const add = base - withU;
    const cap = Math.min(0.06, (1 - base) * 0.2) + 1e-9;
    if (add > cap) bad = `unread 叠加 ${add.toFixed(4)} > cap ${cap.toFixed(4)} @${p}`;
    worst = Math.max(worst, add);
  }
  ok(!bad, bad || `unread 叠加上限通过（最大 ${worst.toFixed(4)}）`);
  // 未读在多与少之间也要单调（越多越窄）
  for (const p of [0.3, 0.6, 0.9]) {
    const a = storyCurves(p, 1, false).focus;
    const b = storyCurves(p, 4, false).focus;
    check(b <= a + 1e-9, `unread 4 比 1 更窄 @p=${p}`);
  }
});

test('drained 冻结：恒等于 p=1、unread=0 的端点，与入参无关', () => {
  const end = storyCurves(1, 0, true);
  for (const p of [0, 0.3, 0.7, 1, 1.7]) {
    for (const u of [0, 1, 5, 20]) {
      const c = storyCurves(p, u, true);
      for (const k of ['sat', 'binary', 'focus', 'vignette', 'grain', 'ca', 'cool', 'warm', 'exposure', 'bloom']) {
        if (Math.abs(c[k] - end[k]) > 1e-9) {
          check(false, `drained 冻结失败 ${k}: p=${p} u=${u} got ${c[k]} want ${end[k]}`);
        }
      }
    }
  }
  ok(true, 'drained 端点恒定');
  // 非 drained 的 p=1 与 drained 的 p=1 相同（冻结=末帧；unread 的 ≤20% 叠加在冻结时清零）
  const a = storyCurves(1, 0, false);
  const b = storyCurves(1, 0, true);
  near(a.sat, b.sat, 1e-9, '冻结点 sat 与末帧一致');
  near(a.focus, b.focus, 1e-9, '冻结点 focus 与末帧一致');
  const withUnread = storyCurves(1, 3, false);
  check(withUnread.focus < a.focus, '冻结前 unread 仍可轻微收窄（≤20%）');
  near(storyCurves(1, 3, true).focus, b.focus, 1e-9, '冻结后 unread 不再影响');
});

test('NaN / Infinity / 负数 / 越界 progress 全部安全收敛', () => {
  for (const [p, u, label] of [
    [NaN, NaN, 'NaN'], [Infinity, Infinity, 'Inf'], [-Infinity, -3, '-Inf'],
    [-5, 0, '负 progress'], [7, 1e9, 'progress 越界 + unread 巨大'],
    [undefined, undefined, 'undefined'], ['abc', 'xyz', '字符串'],
  ]) {
    const c = storyCurves(p, u, false);
    let bad = null;
    for (const k of ['sat', 'binary', 'focus', 'vignette', 'grain', 'ca', 'cool', 'warm', 'exposure', 'bloom', 'tintG', 'tintB']) {
      if (!Number.isFinite(c[k])) bad = `${k}=${c[k]}`;
    }
    ok(!bad, `${label}: ${bad || '全部有限'}`);
    const expectedP = Number.isFinite(p) ? Math.min(1, Math.max(0, p)) : 0;
    near(c.progress, expectedP, 1e-9, `${label}: progress 夹紧`);
  }
  const zero = storyCurves(0, 0, false);
  const nan = storyCurves(NaN, NaN, false);
  near(nan.sat, zero.sat, 1e-12, 'NaN progress 等价于 p=0');
  near(nan.focus, zero.focus, 1e-12);
});

test('storyCurves 复用 out 对象（热路径零分配）', () => {
  const out = {};
  const a = storyCurves(0.5, 2, false, out);
  const b = storyCurves(0.9, 0, false, out);
  ok(a === b && a === out, 'out 对象被复用');
  near(out.progress, 0.9, 1e-12);
});

// ---------------------------------------------------------------------------
// 2. Post.applyStory 状态机（不触网 GPU，只构造材质/RT 描述）
// ---------------------------------------------------------------------------

function makeLitePost() {
  // 无 GL 上下文的最小 renderer 桩：Post 构造只做 three 对象创建，不发 GL 调用
  return new Post({ getContext: () => null });
}

test('Post.applyStory：进入剧情模式 + 曲线写入；旧 setStoryTime 变 no-op', () => {
  const post = makeLitePost();
  check(post.storyMode === false, '初始非剧情模式');
  const c = post.applyStory(0.5, 2, false);
  ok(post.storyMode === true && post._storyActive === true, 'applyStory 后由曲线接管');
  near(c.sat, storyCurves(0.5, 2, false).sat, 1e-12, '返回本帧曲线');
  // 旧入口不再覆盖 binary
  post.binary = 0.123;
  post.setStoryTime(0.95);
  near(post.binary, 0.123, 1e-12, '剧情模式 setStoryTime 不写 binary');
});

test('Post.applyStory：drained 冻结幂等，解冻可恢复，NaN 安全', () => {
  const post = makeLitePost();
  post.applyStory(1, 4, true);
  check(post.frozen === true, 'drained → frozen');
  const snap = { sat: post._curves.sat, focus: post._curves.focus, binary: post._curves.binary };
  post.time = 12.5;
  const returned = post.applyStory(1, 999, true);
  ok(returned === post._curves, '冻结后复用同一曲线对象');
  near(post._curves.sat, snap.sat, 1e-12, '冻结后 sat 不变');
  // 模拟渲染：冻结时 time/frame 不推进
  near(post.time, 12.5, 1e-12, '冻结后 post.time 不变（render 才推进 time）');
  // 解冻
  post.applyStory(0.25, 1, false);
  check(post.frozen === false, 'drained=false 可解冻');
  check(post._curves.progress < 0.3, '解冻后回到 0.25 进度');
  // NaN 入参不会污染状态
  const c = post.applyStory(NaN, NaN, false);
  ok(Number.isFinite(c.sat) && Number.isFinite(c.focus) && Number.isFinite(c.binary), 'NaN 入参曲线仍有限');
});

test('Post.setStoryTime 旧构建兼容：0.524/0.905 映射', () => {
  const post = makeLitePost();
  post.setStoryTime(0.5);
  near(post.binary, 0, 1e-9, 'storyTime 0.5（t≈60s）尚未量化');
  post.setStoryTime(0.6);
  const b = post.binary;
  between(b, 0.0, 0.4, 'storyTime 0.6 开始量化');
  post.setStoryTime(1);
  near(post.binary, 1, 1e-9, 'storyTime 1 满档');
  post.setStoryTime(NaN);
  eq(post.storyTime, 0, 'NaN 归零');
});

test('Post.setQualityTier：tier2/1/0 执行端参数与内部分辨率', () => {
  const post = makeLitePost();
  const w2 = post.width;
  post.setQualityTier(2);
  check('tier2 全开', post.giEnabled && post.dofEnabled && post.fogEnabled);
  near(post.resScale, 1.0, 1e-9);
  eq(post.fog.steps, 104);
  eq(post.gi.samples, 16);
  eq(post.dof && post.dof.sampleCount, 18, 'tier2 DOF 18 taps');
  post.setQualityTier(1);
  near(post.resScale, 0.86, 1e-9);
  check('tier1 GI/DOF 仍开', post.giEnabled && post.dofEnabled);
  eq(post.fog.steps, 80);
  eq(post.gi.samples, 10);
  eq(post.dof && post.dof.sampleCount, 14, 'tier1 DOF 14 taps');
  eq(post.width, Math.max(2, Math.round(post.baseWidth * 0.86)), 'tier1 内部分辨率降为 86%');
  post.setQualityTier(0);
  // R5-5：DOF **不得因 tier0 关闭**（用户设备长期 tier0，看手机必须仍有景深；只降 taps）
  check('tier0 保留几何追踪 GI', post.giEnabled);
  eq(post.gi.samples, 5);
  check('tier0 DOF 保留（R5 修复：不能因低档位关掉景深）', post.dofEnabled);
  eq(post.dof && post.dof.sampleCount, 10, 'tier0 DOF 10 taps');
  near(post.resScale, 0.72, 1e-9);
  eq(post.fog.steps, 56);
  check('tier0 内部分辨率最低', post.width <= w2);
  // 回到 tier2 恢复
  post.setQualityTier(2);
  eq(post.width, w2, 'tier2 恢复原内部分辨率');
  eq(post.fog.steps, 104);
  // 非法档位夹紧
  post.setQualityTier(99);
  eq(post.qualityTier, 2, '非法档位夹紧到 2');
  post.setQualityTier(-5);
  eq(post.qualityTier, 0, '负档位夹紧到 0');
});

test('R5 Post.phoneGrade：剧情曲线推导手机独立 grade（近黑融入环境）', () => {
  const post = makeLitePost();
  // 正常白天：不压黑、不降饱和
  post.applyStory(0, 0, false);
  const g0 = post.phoneGrade();
  ['exposureMul', 'satMul', 'darkK', 'nearBlack', 'sceneExposure'].forEach((k) => ok(Number.isFinite(g0[k]), `p=0 phoneGrade.${k} 有限`));
  near(g0.satMul, 1, 1e-6, 'p=0 satMul=1');
  near(g0.darkK, 1, 1e-6, 'p=0 darkK=1（正常）');
  check('p=0 非近黑', g0.nearBlack === 0 && g0.drained === false);
  // 近黑/电量耗尽：手机融入黑场（darkK→0）、饱和度压低、亮度乘子有限
  post.applyStory(1, 0, true);
  const g1 = post.phoneGrade();
  ok(g1.drained === true, 'p=1 drained=true');
  near(g1.nearBlack, 1, 1e-6, 'p=1 nearBlack=1');
  near(g1.darkK, 0, 1e-6, 'p=1 darkK=0（完全融入黑场）');
  near(g1.satMul, 0, 1e-9, 'p=1 手机与场景一起进入黑白');
  check('p=1 exposureMul 有限且 >0', Number.isFinite(g1.exposureMul) && g1.exposureMul > 0);
  // NaN 防御：曲线输入 NaN 时 grade 仍有限
  post.applyStory(NaN, NaN, false);
  const gn = post.phoneGrade();
  ['exposureMul', 'satMul', 'darkK'].forEach((k) => ok(Number.isFinite(gn[k]), `NaN 输入 phoneGrade.${k} 有限`));
});

test('Post.resize 在尺寸未变时不重建（RT 复用）', () => {
  const post = makeLitePost();
  const rt = post.sceneRT;
  post.resize(post.baseWidth, post.baseHeight);
  ok(post.sceneRT === rt, '同尺寸 resize 不重建 sceneRT');
  post.resize(960, 540);
  ok(post.sceneRT !== rt, '换尺寸重建 sceneRT');
  eq(post.baseWidth, 960);
});

// ---------------------------------------------------------------------------
// 3. Quality：滚动窗口 + 滞回 + dwell（模拟帧时间序列）
// ---------------------------------------------------------------------------

function feed(q, frames, frameMs, dt = 1 / 60) {
  for (let i = 0; i < frames; i++) q.update(dt, { frameMs });
}

test('Quality：?quality=N 强制档位且不随帧时间变化', () => {
  const q = new Quality({ params: new URLSearchParams('quality=1') });
  eq(q.tier, 1, '强制 tier=1');
  eq(q.auto, false, '强制时 auto=false');
  feed(q, 600, 40);          // 持续 40ms 卡顿
  eq(q.tier, 1, '强制档位不降档');
  const snap = q.snapshot();
  eq(snap.tier, 1);
  eq(snap.forced, true);
  ok(Number.isFinite(snap.avgMs) && snap.avgMs > 0, 'avgMs 有值');
  ok(snap.p95Ms >= snap.avgMs - 1e-6, 'p95 ≥ avg');
  ok(Number.isFinite(snap.fps), 'fps 有值');
  for (const k of ['calls', 'drawCalls', 'tris', 'triangles', 'gpuMs']) {
    ok(k in snap && typeof snap[k] === 'number', `snapshot.${k} 存在`);
  }
});

test('Quality：默认 auto、初始 tier=2', () => {
  const q = new Quality({});
  eq(q.tier, 2, '默认高档');
  eq(q.auto, true, '默认自适应');
  eq(q.forced, false);
});

test('Quality：持续卡顿 → 1.2s 后降档（带 dwell，不会一帧就跳）', () => {
  const q = new Quality({});
  // 前 30 帧是加载尖峰：不应触发任何换档
  feed(q, 30, 40);
  eq(q.tier, 2, 'warmup 内不降档');
  // 持续 40ms（>17.5ms）：降档条件 1.2s + dwell 1.5s
  feed(q, 60, 40);              // +1s
  eq(q.tier, 2, 'hold 未满足（1.0s < 1.2s）不降档');
  feed(q, 60, 40);              // 再 +1s
  eq(q.tier, 1, '持续卡顿 2s 后降一档');
  const changesAfterDown = q.changes;
  // 继续卡顿：tier1 仍超阈值 → 1.5s dwell 后降到 0
  feed(q, 200, 40);
  eq(q.tier, 0, '继续卡顿降到最低档');
  check(q.changes === changesAfterDown + 1, 'dwell 生效：每次只降一档');
});

test('Quality：恢复流畅 → 3s 升档；来回不振荡', () => {
  const q = new Quality({});
  feed(q, 400, 40);                          // 压到 tier 0
  eq(q.tier, 0);
  feed(q, 120, 10);                          // 2s 流畅（窗口仍混有旧帧）
  eq(q.tier, 0, '升档需要 3s 持续 + 3s dwell，2s 内不升');
  feed(q, 200, 10);                          // +3.3s
  check(q.tier >= 1, '流畅 5s 后开始升档');
  feed(q, 300, 10);
  eq(q.tier, 2, '最终回到高档');
  // 稳定流畅不应再产生换档
  const c = q.changes;
  feed(q, 600, 10);
  eq(q.changes, c, '稳定后不再换档');
});

test('Quality：阈值滞区（13–17.5ms）不振动', () => {
  const q = new Quality({});
  feed(q, 120, 16);       // 平均值在滞区内：既不满足降也不满足升
  const c0 = q.changes;
  feed(q, 1200, 16);      // 20s
  eq(q.changes, c0, '滞区内 20s 零换档');
  eq(q.tier, 2, '档位保持');
  ok(q.avgMs >= 13 && q.avgMs <= 17.5, `avgMs=${q.avgMs.toFixed(2)} 在滞区`);
});

test('Quality：偶发单帧尖峰不降档（p95 保护，不是瞬时触发）', () => {
  const q = new Quality({});
  for (let i = 0; i < 300; i++) q.update(1 / 60, { frameMs: i % 20 === 0 ? 60 : 8 });
  // 平均 ≈ 2.6ms*... 实际 (15*60+5*8)/20 ≈ 47？重新算：每 20 帧 1 帧 60ms，19 帧 8ms → avg=(60+152)/20=10.6ms
  const c = q.changes;
  check(q.tier === 2 || c <= 1, `偶发尖峰最多降一档（tier=${q.tier}, changes=${c}）`);
  ok(Number.isFinite(q.p95Ms), 'p95 有限');
});

test('Quality：NaN / Infinity / 0 帧时间被忽略', () => {
  const q = new Quality({});
  q.reset();
  const before = q._frames;
  for (let i = 0; i < 100; i++) q.update(1 / 60, { frameMs: i % 3 === 0 ? NaN : i % 3 === 1 ? Infinity : -5 });
  eq(q._frames, before, '坏帧时间不计入窗口');
  eq(q.tier, 2, '坏数据不改变档位');
  eq(q.changes, 0);
});

test('Quality：dt=0（暂停/冻结）不累计 dwell、不换档', () => {
  const q = new Quality({});
  feed(q, 200, 40);       // 先制造卡顿窗口
  const tier = q.tier;
  const t0 = q._clock;
  for (let i = 0; i < 300; i++) q.update(0, { frameMs: 60 });
  eq(q._clock, t0, 'dt=0 不推进模拟时钟');
  eq(q.tier, tier, '暂停期间不换档');
});

test('Quality.setQuality / setAuto / reset 状态迁移', () => {
  const q = new Quality({});
  eq(q.setQuality(0), 0);
  eq(q.tier, 0);
  eq(q.auto, false);
  feed(q, 300, 10);
  eq(q.tier, 0, '强制 0 不自动升档');
  eq(q.setQuality('auto'), 0, "setQuality('auto') 返回当前档位");
  eq(q.auto, true, "setQuality('auto') 恢复自适应");
  ok(!q.forced, 'auto 不再 forced');
  q.reset();
  eq(q._frames, 0, 'reset 清窗口');
  eq(q.tier, 0, 'reset 保留档位');
});

test('Quality.snapshot 可序列化且字段齐全', () => {
  const q = new Quality({});
  feed(q, 90, 16);
  const s = q.snapshot();
  ok(JSON.stringify(s).length > 0, 'JSON 可序列化');
  for (const k of ['tier', 'auto', 'avgMs', 'p95Ms', 'fps', 'calls', 'drawCalls', 'tris', 'triangles', 'gpuMs', 'resScale', 'samples']) {
    ok(k in s, `snapshot 含 ${k}`);
  }
  ok(s.avgMs > 0 && s.p95Ms > 0 && s.fps > 0, '统计值有效');
});

report();
