// topo 覆盖率门禁（Lead 2026-11-13，阶段 2）：
// 每个 chunk 的 rec.topo 必须覆盖该 chunk 的出入口：
//   所有 chunk：2 个走廊端口（cx±1 walk links）+ 1 个走廊节点
//   stair chunk：+1 个楼梯下行入口（down link），且必须有 landing/flight/mid/lowerLanding 节点
//   room chunk（window/classroom）：+2 个门（DC 门、走廊侧 z=12），且必须有房间过道节点
// 目的：以后加房间/新 chunk 类型时忘了补拓扑 → 直接 FAIL。
//
// 用法：node test/topo-coverage.mjs
import { buildChunk } from '../src/world/generator.js';

const fails = [];
let chunks = 0;
for (let f = 0; f <= 4; f++) {
  for (let cx = -8; cx <= 8; cx++) {
    const rec = buildChunk(cx, 0, f);
    const topo = rec.topo;
    chunks++;
    if (!topo) { fails.push({ cx, f, why: '无 rec.topo' }); continue; }
    const nodes = topo.nodes || [], links = topo.links || [];
    const corridor = nodes.filter((n) => n.kind === 'corridor');
    const ports = links.filter((L) => L.kind === 'walk' && /^C:/.test(L.to || '') && L.to.includes(','));
    // 端口：到 (cx+1)/(cx-1) 的 walk link（id 形如 C:cx:f）
    const neighLinks = links.filter((L) => {
      if (L.kind !== 'walk' || !L.to || !L.to.startsWith('C:')) return false;
      const [, ncx] = L.to.split(':');
      return Number(ncx) === cx + 1 || Number(ncx) === cx - 1;
    });
    let entrances = 2;
    const isStair = rec.type === 'stair';
    const isRoom = rec.type === 'window' || rec.type === 'classroom';
    if (isStair) entrances += 1;
    if (isRoom) entrances += 2;
    const okPorts = neighLinks.length >= 2;
    const okCorridor = corridor.length >= 1;
    const doors = nodes.filter((n) => n.kind === 'door' && Math.abs(n.z - 12) < 0.15);
    const stairNodes = nodes.filter((n) => ['landing', 'flight', 'mid', 'lowerLanding'].includes(n.kind));
    const downLinks = links.filter((L) => L.kind === 'down');
    // 普通/特殊 chunk 只需要走廊节点；stair / room 需要额外结构节点
    const needNodes = 1 + (isStair ? 6 : 0) + (isRoom ? 6 : 0);
    const ok = okPorts && okCorridor && nodes.length >= needNodes &&
      (!isStair || (stairNodes.length >= 6 && downLinks.length >= 3)) &&
      (!isRoom || (doors.length >= 2 && nodes.filter((n) => n.kind === 'door' || n.kind === 'lane').length >= 8));
    if (!ok) {
      fails.push({
        cx, f, type: rec.type, entrances, nodes: nodes.length,
        ports: neighLinks.length, corridor: corridor.length, doors: doors.length,
        stairNodes: stairNodes.length, downLinks: downLinks.length,
        why: !okPorts ? '缺走廊端口' : !okCorridor ? '缺走廊节点'
          : nodes.length < needNodes ? `节点数<${needNodes}`
          : isStair && stairNodes.length < 6 ? '楼梯节点不全（缺 mid/landing？）'
          : isStair && downLinks.length < 3 ? '缺 down links'
          : isRoom && doors.length < 2 ? '房间缺门节点'
          : '房间过道节点不足',
      });
    }
  }
}
if (!fails.length) {
  console.log(`PASS  topo 覆盖率：${chunks} 个 chunk 的节点/连接 ≥ 出入口数（走廊端口、楼梯 down、房间门+过道）`);
  console.log('RESULT: PASS');
  process.exit(0);
}
console.log(`FAIL  ${fails.length}/${chunks} 个 chunk topo 不完整:`);
for (const r of fails.slice(0, 25)) console.log('  ', JSON.stringify(r));
console.log('RESULT: FAIL (' + fails.length + ')');
process.exit(1);
