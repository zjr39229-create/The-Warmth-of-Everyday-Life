// 走廊灯引导（C 阶段）：真寻路 + 路径整段点亮 + 体积雾封 + 空气墙。
//
// 与主线约定（Lead 已接线）：
//   const guide = createGuide({ world, player, env });
//   guide.update(dt, { state, beat, targetPos, fastWalk });
//   guide.setUrgency(story.storyTime);   // 0 满电 → 1 没电
//
// 设计（说明书 §4.4）：想让你去哪，路径上的灯就全亮；全程走廊，只有左右之分；
// 兜底 = 体积雾封烟 + 空气墙。灯色仍然是"唯一写入口"（A2 修的），颜色按真实 dt 平滑，
// 不会出现硬跳。
//
// 灯是 per-chunk 材质（24m 一块，见 kit.js lamp perChunk）。C 阶段先把"整条路线
// 的区块点亮"（路径可跨层、经楼梯），玩家所在区块保持正常亮度，其余熄灭。
// 逐灯的更细粒度留给后续（需要给 lamp batch 记录每盏灯顶点区间）。

import { CFG } from '../config.js';
import { sensorBrightness, smoothTo, guideIsActive } from './lampLogic.js';
import {
  planPath, nodeOfPlayer, goalNodeOf, routeSet, nodeKey,
  computeGuards, routeLampTarget, directions,
} from './guidePath.js';
import { guideState, clearGuideState } from './guideState.js';

const CHUNK = CFG.chunk;
const FLOOR_H = CFG.floorH;
const COLOR_RATE = 3.5;      // 灯色逼近目标速度（1/s），A2 的无硬跳上限
const GUIDE_RATE = 6.0;      // 区块引导值逼近速度
const REPLAN_INTERVAL = 0.4; // 寻路重算间隔（秒）
const ROUTE_GAIN = 2.2;      // 路径上的区块亮度倍率

export function createGuide(deps = {}) {
  const g = new Guide(deps);
  // 测试/调试出口：浏览器验收脚本读路径、雾封、空气墙与灯色
  if (typeof window !== 'undefined') {
    window.__GUIDE = g;
    window.__GUIDE_STATE = guideState;
  }
  return g;
}

class Guide {
  constructor({ world, player, env } = {}) {
    this.world = world;
    this.player = player;
    this.env = env;
    this.urgency = 0;
    this.fastWalk = false;
    this.active = false;
    this.path = [];
    this.route = null;
    this.directions = [];
    this.goal = null;
    this.stairTarget = null;
    this._clock = 0;
    this._replanClock = 0;
    this._planKey = '';
    this._goalSig = null;
    this._backChunk = null;   // 身后空气墙锚定列（只前进不后退）
    this._capDir = 0;
    this._dirSign = 1;        // 玩家所在楼层段的路线方向（逐灯接力用）
    // C look-dev 开关：?lampMode=fixture 走逐灯顶点色（默认 block = 整块材质）
    const qs = typeof location !== 'undefined' ? new URLSearchParams(location.search) : null;
    this.lampMode = qs && qs.get('lampMode') === 'block' ? 'block' : 'fixture';
    // 默认 fixture（逐灯接力，2026-11-12 由 look-dev 数据决定）；?lampMode=block 可回退对比
  }

  setUrgency(v) {
    this.urgency = Math.min(1, Math.max(0, Number(v) || 0));
    guideState.urgency = this.urgency;
  }

  _targetFloor(beat, targetPos) {
    if (beat && beat.floor !== undefined && beat.floor !== null) return beat.floor;
    return Math.floor((targetPos.y - 1.6) / FLOOR_H);
  }

  /** 计算目标节点：FINAL 快走时优先"最近可下楼梯" */
  _goalOf(ctx, p, pf) {
    const { targetPos, fastWalk, beat } = ctx;
    if (fastWalk && this.world && typeof this.world.ensureStairAhead === 'function') {
      const dirX = Math.sign(targetPos.x - p.pos.x) || 1;
      const res = this.world.ensureStairAhead({
        x: p.pos.x, z: p.pos.z, feet: p.feet, dirX, dirZ: 0, maxCols: 2,
      });
      if (res && res.ok && res.targets && res.targets.length) {
        const same = res.targets.find((t) => t.f === pf) || res.targets[0];
        this.stairTarget = same;
        return { cx: Math.floor(same.x / CHUNK), f: same.f };
      }
    }
    this.stairTarget = null;
    return goalNodeOf(targetPos, this._targetFloor(beat, targetPos));
  }

  update(dt, ctx = {}) {
    const p = this.player;
    const e = this.env;
    const world = this.world;
    if (!p || !e || !world) return;
    const now = performance.now();
    const dtc = Math.min(0.1, Math.max(0.0005, (now - (this._clock || now)) / 1000));
    this._clock = now;
    const step = Math.min(dt ?? dtc, 0.1);
    const { state = -1, beat = null, targetPos = null, fastWalk = false } = ctx || {};
    this.fastWalk = !!fastWalk;
    const lampColor = e.state ? e.state.lampColor : null;
    if (!lampColor) return;

    const playerNode = nodeOfPlayer(p.pos);
    const active = !!targetPos && guideIsActive(state, beat ? beat.floor : null, playerNode.f);
    this.active = active;

    // ---- 寻路（节流重算）----
    let route = null;
    if (active) {
      const goal = this._goalOf(ctx, p, playerNode.f);
      this.goal = goal;
      const goalSig = `${goal.cx},${goal.f}`;
      if (this._goalSig !== goalSig) {
        this._goalSig = goalSig;
        // SEARCH 换目标时重置"身后墙"锚点；FINAL 的光球一直在前进，不重置
        if (state !== 2) this._backChunk = null;
      }
      const planKey = `${playerNode.cx},${playerNode.f}->${goal.cx},${goal.f}|${this.stairTarget ? 'S' : 'G'}`;
      if (now - (this._replanClock || 0) > REPLAN_INTERVAL * 1000 || planKey !== this._planKey) {
        this._replanClock = now;
        this._planKey = planKey;
        const res = planPath(playerNode, goal);
        this.path = res.path;
        this.route = routeSet(res.path);
        this.directions = directions(res.path);
        // 身后墙锚点：只随玩家"朝目标方向前进"往后跳，绝不随着玩家后退而移动
        let dirGuided = 0;
        for (let i = 1; i < res.path.length; i++) {
          if (res.path[i].cx !== res.path[i - 1].cx) { dirGuided = Math.sign(res.path[i].cx - res.path[i - 1].cx); break; }
        }
        const goalDir = Math.sign(goal.cx - playerNode.cx) || dirGuided || 1;
        if (this._backChunk === null || this._capDir !== goalDir) {
          this._backChunk = playerNode.cx - goalDir * 2;
          this._capDir = goalDir;
        } else if ((playerNode.cx - this._backChunk) * goalDir > 4) {
          this._backChunk = playerNode.cx - goalDir * 2;
        }
        // 安全钳：墙绝不能和玩家同块/贴身（传送、后退、跨层重算都可能让锚点落到脚下；
        // 落到脚下就是"无征兆被空气墙卡住"）。太近就推到身后 2 列。
        if (Math.abs(this._backChunk - playerNode.cx) < 2) this._backChunk = playerNode.cx - goalDir * 2;
        let aheadChunk = goal.cx + goalDir * 2;
        if (Math.abs(aheadChunk - playerNode.cx) < 2) aheadChunk = playerNode.cx + goalDir * 2;
        this._dirSign = dirGuided || goalDir;
        const guards = computeGuards({
          player: p, path: res.path, goal,
          backCx: this._backChunk, aheadCx: aheadChunk,
        });
        guideState.airWalls = guards.airWalls || [];
        guideState.seals = guards.seals || [];
        guideState.dirX = guards.dirX || 1;
      }
      route = this.route;
      guideState.active = true;
      guideState.path = this.path;
      guideState.route = route;
      guideState.goal = this.goal;
      guideState.playerNode = playerNode;
      guideState.stairTarget = this.stairTarget;
      guideState.updatedAt = now;
    } else if (guideState.active || guideState.airWalls.length || guideState.seals.length) {
      clearGuideState();
      this.path = [];
      this.route = null;
      this.directions = [];
      this.goal = null;
      this._planKey = '';
      this._goalSig = null;
      this._backChunk = null;
      this._capDir = 0;
    }
    this.active = active;

    // ---- 点灯：整条路线亮，玩家块正常，其余熄灭 ----
    if (this.lampMode === 'fixture') {
      this._updateFixtureLamps({ active, route, playerNode, p, lampColor, step });
      return;
    }
    for (const rec of world.chunks.values()) {
      if (!rec.lampMaterial) continue;
      let k;
      if (active) {
        const onRoute = !!(route && route.has(nodeKey(rec.cx, rec.f)));
        const isCurrent = rec.cx === playerNode.cx && rec.f === playerNode.f;
        k = routeLampTarget({
          onRoute, isCurrent, sensor: rec.sensor || 0, active: true,
          base: 0.06, routeGain: ROUTE_GAIN,
        });
        if (rec.guide === undefined || Math.abs(rec.guide - k) > 1.2) rec.guide = k;
        rec.guide = smoothTo(rec.guide, k, GUIDE_RATE, step);
        k = rec.guide;
      } else {
        rec.guide = undefined;
        k = sensorBrightness(rec.sensor);
      }
      if (rec.lampGlow === undefined) rec.lampGlow = k;
      rec.lampGlow = smoothTo(rec.lampGlow, k, COLOR_RATE, step);
      if (Math.abs(rec.lampGlow - k) < 0.0015) rec.lampGlow = k;
      rec.lampMaterial.color.copy(lampColor).multiplyScalar(rec.lampGlow);
    }
  }

  /**
   * 逐灯模式（?lampMode=fixture）：把亮度写进 lamp batch 的顶点色。
   * 玩家所在楼层：沿路线方向的灯按距离接力（脚下正常、前方渐亮到 2.2、再远转暗），
   * 楼梯/下层路线上的灯固定 1.7；路线外灯熄灭；非 fixture 的装饰发光点固定 0.35。
   * 单帧仍按 GUIDE_RATE 平滑，不会硬跳。
   */
  _updateFixtureLamps({ active, route, playerNode, p, lampColor, step }) {
    for (const rec of this.world.chunks.values()) {
      if (!rec.lampMaterial || !rec.lampColorAttr || !rec.lampColorBase) continue;
      const attr = rec.lampColorAttr;
      const base = rec.lampColorBase;
      const nV = rec.lampVertexCount || attr.count;
      // 装饰性发光（不属于任何 fixture）保留一点余晖
      const decor = active ? 0.35 : sensorBrightness(rec.sensor);
      const arr = attr.array;
      for (let i = 0; i < nV; i++) {
        arr[i * 3] = base[i * 3] * decor;
        arr[i * 3 + 1] = base[i * 3 + 1] * decor;
        arr[i * 3 + 2] = base[i * 3 + 2] * decor;
      }
      const fixtures = rec.fixtures || [];
      if (!rec.fixtureGlow) rec.fixtureGlow = fixtures.map(() => decor);
      const onRoute = !!(active && route && route.has(nodeKey(rec.cx, rec.f)));
      for (let i = 0; i < fixtures.length; i++) {
        const fx = fixtures[i];
        let target;
        if (!active) target = sensorBrightness(rec.sensor);
        else if (!onRoute) target = 0.06;
        else if (rec.f !== playerNode.f) target = 1.7;      // 楼梯/上下层路线
        else {
          const d = (fx.x - p.pos.x) * this._dirSign;       // 沿路线方向的距离
          if (d < -1) target = 0.06;                        // 身后熄灭
          else if (d < 8) target = 1.0;                     // 脚下正常
          else if (d < 34) target = 2.2;                    // 前方接力亮
          else if (d < 60) target = 1.1;
          else target = 0.18;
        }
        rec.fixtureGlow[i] = smoothTo(rec.fixtureGlow[i], target, GUIDE_RATE, step);
        const g = rec.fixtureGlow[i];
        const v0 = Math.max(0, fx.vStart | 0);
        const v1 = Math.min(nV, (fx.vEnd === undefined ? v0 : fx.vEnd) | 0);
        for (let v = v0; v < v1; v++) {
          arr[v * 3] = base[v * 3] * g;
          arr[v * 3 + 1] = base[v * 3 + 1] * g;
          arr[v * 3 + 2] = base[v * 3 + 2] * g;
        }
      }
      attr.needsUpdate = true;
      rec.lampMaterial.color.copy(lampColor);
    }
  }
}
