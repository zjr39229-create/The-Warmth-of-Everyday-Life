// dev/motion-tune.js 的旋钮表自检（纯数据模块，node 直接跑：node test/motion-tune.test.mjs）
//
// 为什么值得单测：这张表**只描述"面板上有什么旋钮、范围多大"**，写错了不会报错，
// 只会表现成"这个参数调不动"，而排查的人往往先去怀疑动作代码。真实踩过的两次：
//   ① 动作类漏了 this.name → 整组旋钮都找不到（面板印「动作（未知）」）；
//   ② 「大臂水平摆角」只给 0…130 → 用户要往身前甩（负角）时滑条到底了（2026-11-21 当场提的）。
// 所以这里把"范围必须覆盖负值"这类要求钉死。
import { MOTION_TUNE, makeMotionGroups, motionSnapshot } from '../src/dev/motion-tune.js';

let fails = 0;
const ok = (cond, msg, extra) => {
  if (!cond) fails++;
  console.log(`  ${cond ? '✓' : '✗'} ${msg}` + (extra !== undefined ? `  ${JSON.stringify(extra)}` : ''));
};
const spec = MOTION_TUNE.grandma;
const item = (path) => (spec.items || []).find((it) => it.path === path);

console.log('[1] 注册表存在且是"旋钮表"');
ok(!!spec, 'grandma 已登记');
ok(Array.isArray(spec.items) && spec.items.length > 30, 'items 是一张足够长的表', spec.items.length);

console.log('[2] 「大臂水平摆角」必须能取负值（用户 2026-11-21：「参数不够，需要允许负数」）');
for (const path of ['armWrap', 'strokeArmWrap']) {
  const it = item(path);
  ok(!!it, `${path} 存在`);
  ok(it && it.min <= -100, `${path} 负方向至少能转到 −100°`, it && it.min);
  ok(it && it.max >= 100, `${path} 正方向至少能转到 +100°`, it && it.max);
  ok(it && it.step > 0, `${path} step > 0`, it && it.step);
}

console.log('[3] 两组"肘"旋钮都在、且高度能给到 ±15 cm');
for (const path of ['elbowDrop', 'strokeElbowDrop']) {
  const it = item(path);
  ok(!!it, `${path} 存在`);
  ok(it && it.min <= -0.15 && it.max >= 0.15, `${path} 覆盖 ±0.15 m`, it && [it.min, it.max]);
  ok(it && it.step <= 0.01, `${path} step ≤ 1 cm`, it && it.step);
}

console.log('[4] 抚摸的两个"位置"旋钮能正负都给（压进 / 悬空、往左 / 往右）');
for (const path of ['strokeIn', 'strokeSide']) {
  const it = item(path);
  ok(!!it, `${path} 存在`);
  ok(it && it.min <= -0.15 && it.max >= 0.15, `${path} 双向 ≥15 cm`, it && [it.min, it.max]);
}

console.log('[4b] 两个"关节角"旋钮（大臂↔胸腔 / 大臂↔小臂）能正负双向调');
for (const path of ['patShoulder', 'patElbow']) {
  const it = item(path);
  ok(!!it, `${path} 存在`);
  ok(it && it.min <= -60 && it.max >= 60, `${path} 双向 ≥60°`, it && [it.min, it.max]);
}

console.log('[5] 每根滑条的范围自洽（min < max），path 不重复');
const sliders = (spec.items || []).filter((it) => it.path && !it.type);
ok(sliders.length > 28, '滑条数量', sliders.length);
ok(sliders.every((it) => it.min < it.max), '所有滑条 min < max',
  sliders.filter((it) => !(it.min < it.max)).map((it) => it.path));
const paths = sliders.map((it) => it.path);
ok(new Set(paths).size === paths.length, 'path 不重复',
  paths.filter((p, i) => paths.indexOf(p) !== i));

console.log('[6] 按钮 / 暂停勾 都在，且暂停【不进导出】');
ok((spec.items || []).some((it) => it.type === 'button'), '有「演一遍抚摸」按钮条目');
const pauseItem = (spec.items || []).find((it) => it.path === 'paused');
ok(!!pauseItem, '有 paused 勾');
ok(pauseItem && pauseItem.type === 'check', 'paused 是 check 类型');
ok(pauseItem && pauseItem.noExport === true, 'paused 带 noExport（否则导出贴回 props 会僵住）');

console.log('[7] makeMotionGroups：滑条指到 motion.p，按钮不绑值');
const p = {};
for (const it of sliders) p[it.path] = 1;
const motion = { name: 'grandma', p };
const groups = makeMotionGroups(motion);
ok(groups.length >= 1, '至少一组', groups.length);
const rows = groups[0].items;
ok(rows.filter((it) => it.path).every((it) => it.root === motion.p), '滑条的 root 是 motion.p');
const btn = rows.find((it) => it.type === 'button');
ok(btn && btn.root === null && typeof btn.onClick === 'function', '按钮有 onClick、不绑值');
ok(!!rows.find((it) => it.path === 'paused' && it.type === 'check'), '暂停勾渲染进组里');

console.log('[8] motionSnapshot：paused / 非数值 不进导出');
motion.p.paused = true;
motion.p.lean = 12;
motion.p.seqSec0 = 3;
const snap = motionSnapshot(motion);
ok(!('paused' in snap), '暂停不进导出');
ok(snap.lean === 12, '数值旋钮照常导出');
ok(!('seqSec0' in snap), '轮播时长那几根（不是注册表里的字段）不混进旋钮');

console.log(fails ? `\n✗ ${fails} 项没过\n` : '\n✓ 全部通过\n');
process.exit(fails ? 1 : 0);
