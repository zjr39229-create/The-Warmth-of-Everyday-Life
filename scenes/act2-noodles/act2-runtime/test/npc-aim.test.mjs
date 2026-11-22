// NPC 瞄准高度 · 纯逻辑测试（不开浏览器、不需要 three）
//
// 锁的是 2026-11-22 修掉的那件事：交互锚点的高度必须**按人算**，
// 不能是一个常数 —— 这一场里的人高矮差太多：
//     煮面阿姨（站着）头骨 1.47 m　蓝袄/黄袄（坐桌边）1.00 / 0.97 m　孩子（坐矮凳）0.71 m
// 常数 1.15 落在孩子头顶上方 0.44 m，而 12° 判定圈在他身上半径只有 0.41 m ——
// 于是"盯着他的脸"点不亮、"盯着他头顶的天"才亮。
//
// 跑法： node test/npc-aim.test.mjs
import {
  npcHeadHeight, npcAimDy,
  NPC_FALLBACK_DY, NPC_AIM_ABOVE_HEAD, NPC_LABEL_ABOVE_HEAD,
} from '../src/core/npc-aim.js';

let pass = 0, fail = 0;
const ok = (cond, msg) => {
  if (cond) { pass++; return; }
  fail++;
  console.error('  ✗ ' + msg);
};
const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;

/** 造一具"只有骨架"的假 rig。headZ = 头骨在模型空间 z（= 沿 UP 的高度） */
function fakeRig(headZ, { hasBone = true } = {}) {
  return {
    pr: { id: 'npc_x', at: [0, 0, 0] },
    instance: {
      origin: { x: 0, y: 0, z: 0 },
      sk: {
        bone: (n) => (hasBone && n === 'Head' ? 7 : -1),
        // 只有 elements[12..14] 会被读（平移分量，列主序）
        world: Array.from({ length: 8 }, (_, i) => (i === 7
          ? { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, headZ, 1] }
          : { elements: new Array(16).fill(0) })),
      },
    },
  };
}

console.log('\n[1] 头骨高度：读骨架，不猜');
{
  const rec = fakeRig(1.0034);
  ok(near(npcHeadHeight(rec), 1.0034), '读 elements[14] 当高度（蓝袄小伙 1.00 m）');
  ok(npcHeadHeight(fakeRig(0.7083)) < 0.72, '孩子的头骨 0.71 m（同一个函数，没有特例）');
}

console.log('\n[2] 没有骨架 → 退回常数（不许把锚点搬到地上）');
{
  ok(npcHeadHeight(null) === null, 'rec = null');
  ok(npcHeadHeight({}) === null, '空对象');
  ok(npcHeadHeight({ instance: {} }) === null, '实例还没有骨架');
  ok(npcHeadHeight(fakeRig(1.0, { hasBone: false })) === null, '骨架里没有 Head 骨（bone() = −1）');
  ok(near(npcAimDy({}, 1.25, NPC_AIM_ABOVE_HEAD), 1.25), '没骨架：原样用 anchorDy（旧行为）');
  ok(near(npcAimDy({}, 1.15, NPC_LABEL_ABOVE_HEAD), 1.15), '没骨架：台词也原样（旧行为）');
}

console.log('\n[3] 姿势还没算出来（首帧单位矩阵 / 离谱值）→ 也退回常数');
{
  ok(npcHeadHeight(fakeRig(0)) === null, 'z = 0（首帧还没摆姿势）');
  ok(npcHeadHeight(fakeRig(3.5)) === null, 'z = 3.5 m（单位不对）');
  ok(npcHeadHeight(fakeRig(-0.2)) === null, 'z 为负');
  ok(near(npcAimDy(fakeRig(0), 1.25, NPC_AIM_ABOVE_HEAD), 1.25), '于是锚点落在兜底高度，不会掉到脚底');
}

console.log('\n[4] 有骨架 → 头骨 + 偏移（这就是"按人算"）');
{
  const auntie = fakeRig(1.4719);
  const blue = fakeRig(1.0034);
  const child = fakeRig(0.7083);
  ok(near(npcAimDy(auntie, 1.15, NPC_AIM_ABOVE_HEAD), 1.4719 + 0.07), '阿姨：1.47 + 0.07 = 脸');
  ok(near(npcAimDy(blue, 1.15, NPC_AIM_ABOVE_HEAD), 1.0034 + 0.07), '蓝袄：1.00 + 0.07');
  ok(near(npcAimDy(child, 1.15, NPC_AIM_ABOVE_HEAD), 0.7083 + 0.07), '孩子：0.71 + 0.07（旧的 1.15 比他头顶还高 0.44 m）');
  ok(near(npcAimDy(child, 1.15, NPC_LABEL_ABOVE_HEAD), 0.7083 + 0.15), '台词比瞄准点再高 8 cm（头顶上方）');
  ok(NPC_LABEL_ABOVE_HEAD > NPC_AIM_ABOVE_HEAD, '台词偏移 > 瞄准偏移（台词在头顶，不挡脸）');
  ok(NPC_FALLBACK_DY > 0.5 && NPC_FALLBACK_DY < 2, `兜底 1.15 m 仍是一个合理的成年人身高（${NPC_FALLBACK_DY}）`);
}

console.log('\n[5] 与判定圈的关系：孩子那一例，旧锚点"看脸根本不亮"');
{
  // 孩子：眼距 1.9 m、12° 判定圈 ⇒ 世界半径 1.9·tan12° ≈ 0.40 m
  const dist = 1.9, ang = 12;
  const radius = dist * Math.tan(ang * Math.PI / 180);
  const dyOld = 1.15, dyNew = npcAimDy(fakeRig(0.7083), 1.15, NPC_AIM_ABOVE_HEAD);
  const head = 0.7083;
  // 圆心在头顶上方 0.44 m：盯着脸看，眼→头 和 眼→圆心 的夹角已经超过 12° ⇒ 判定不通过
  const angOld = Math.atan((dyOld - head) / dist) * 180 / Math.PI;
  const angNew = Math.atan(Math.abs(head - dyNew) / dist) * 180 / Math.PI;
  ok(dyOld - head > radius,
    `旧圆心高出头顶 ${(dyOld - head).toFixed(2)} m > 判定圈半径 ${radius.toFixed(2)} m`);
  ok(angOld > ang, `于是盯着他的脸看，夹角 ${angOld.toFixed(1)}° > 12° ⇒ **不亮**（必须看着头顶的天才亮）`);
  ok(angNew < 3, `新圆心就在脸上：盯着脸看夹角 ${angNew.toFixed(1)}° ⇒ 一直亮`);
}

console.log(`\n${fail === 0 ? '✅' : '❌'} npc-aim：${pass} 通过 / ${fail} 失败`);
process.exit(fail === 0 ? 0 : 1);
