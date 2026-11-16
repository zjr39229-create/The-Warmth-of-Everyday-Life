// World.isOnStairs 纯 node 门禁：即时判断"脚下是不是楼梯段"（act1-phone 楼梯段交互用）。
// 用法：node test/world-query.mjs
import * as THREE from 'three';
import { World } from '../src/world/stream.js';
import { chunkType } from '../src/world/layout.js';
import { CFG } from '../src/config.js';

const fails = [];
const lines = [];
const check = (n, ok, d = '') => { lines.push(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  ' + d : ''}`); if (!ok) fails.push(n); };
const CH = CFG.chunk, FH = CFG.floorH;
const world = new World(new THREE.Scene());
const cxOf = (x) => Math.floor(x / CH);

// ① 已加载 chunk：type 是判据（走廊/landing 同属 stair chunk）
{
  const cx = (() => { for (let i = -40; i <= 40; i++) if (chunkType(i, 0, 3) === 'stair') return i; })();
  const f = 3, feet = f * FH, ox = (cx + 0.5) * CH;
  world.chunks.set(world.key(cx, 0, f), { type: 'stair', cx, f });
  const inCorridor = world.isOnStairs(ox, 12, feet);
  const inLanding = world.isOnStairs(ox, 12 + 2.4, feet);
  const otherFloor = world.isOnStairs(ox, 12, feet + FH);   // 上一层（未加载则按 layout 兜底）
  check('① 已加载 stair chunk：走廊/landing 都判定在楼梯段', inCorridor && inLanding,
    `corridor=${inCorridor} landing=${inLanding} 上層=${otherFloor}(${chunkType(cx, 0, f + 1)})`);
}

// ② 非楼梯 chunk 必须 false
{
  const cx = (() => { for (let i = -40; i <= 40; i++) if (chunkType(i, 0, 3) === 'window') return i; })();
  const f = 3, feet = f * FH, ox = (cx + 0.5) * CH;
  world.chunks.set(world.key(cx, 0, f), { type: 'window', cx, f });
  check('② window chunk 判定 false', world.isOnStairs(ox, 12, feet) === false);
}

// ③ 未加载：与 layout.chunkType 完全一致（含负楼层），且即时、无历史状态
{
  let mismatch = 0;
  for (let cx = -8; cx <= 8; cx++) {
    for (const f of [-5, -3, -1, 0, 2, 3, 5]) {
      const feet = f * FH;
      const expect = chunkType(cx, 0, f) === 'stair';
      const got = world.isOnStairs((cx + 0.5) * CH, 12 + 2.5, feet);
      if (got !== expect) mismatch++;
      world.chunks.delete(world.key(cx, 0, f)); // 保证走"未加载 → layout 兜底"分支
    }
  }
  check('③ 未加载时与 chunkType 一致（cx -8..8 × f -5..5，含负楼层）', mismatch === 0, `mismatch=${mismatch}`);
  // 连续交替查询：不能依赖"上一次查询/floor 变化"的状态
  const cxStair = (() => { for (let i = -40; i <= 40; i++) if (chunkType(i, 0, 3) === 'stair') return i; })();
  const cxWin = (() => { for (let i = -40; i <= 40; i++) if (chunkType(i, 0, 3) === 'window') return i; })();
  let stable = true;
  for (let k = 0; k < 50; k++) {
    if (!world.isOnStairs((cxStair + 0.5) * CH, 14, 3 * FH)) stable = false;
    if (world.isOnStairs((cxWin + 0.5) * CH, 14, 3 * FH)) stable = false;
  }
  check('③ 交替查询 50 次结果稳定（无历史依赖）', stable);
}

// ④ 边界：chunk 边界两侧归属由 floor() 决定（x 落在哪块就是哪块）
{
  const cx = (() => { for (let i = -40; i <= 40; i++) if (chunkType(i, 0, 3) === 'stair') return i; })();
  const boundaryX = cx * CH;        // 本 chunk 西边界
  const feet = 3 * FH;
  const west = world.isOnStairs(boundaryX - 0.01, 12, feet);
  const east = world.isOnStairs(boundaryX + 0.01, 12, feet);
  const ok = west === (chunkType(cx - 1, 0, 3) === 'stair') && east === true;
  check('④ chunk 边界两侧归属正确', ok, `west=${west} east=${east}`);
}

console.log('\n===== world-query (pure node) =====');
for (const l of lines) console.log(l);
if (fails.length) { console.log(`\nRESULT: FAIL (${fails.length})`); process.exit(1); }
console.log('\nRESULT: PASS');
