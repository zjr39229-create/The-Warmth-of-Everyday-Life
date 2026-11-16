// 光球逻辑（纯逻辑，不依赖 THREE / DOM，可纯 node 单测）。
//
// 用户验收后的规则（2026-11-12，Lead 转述，不得自由发挥）：
//   · 悬在玩家前方 6–8m、高度 1.4m，保持距离跟随；
//   · 玩家前进到距光球 ≈3–4m 时，它开始飞向路径下一个节点（不等玩家碰到）；
//   · 飞行 2.5–3.5s、ease-in-out，无回弹/冲刺；
//   · 落点 = 下一个路口/转角/楼梯口，落地等待玩家接近；
//   · 每个路口第一次进视野时应该能看到它"正在飞向目标方向"；
//   · 玩家走错方向时，它飞回正确路径方向；
//   · 最后一段：飞到楼梯间入口 → 下沉 + 淡出；玩家走进楼梯间 → 触发 trip
//     （全片唯一摔倒触发方式）。
//   · 不加脉动/缩放/回弹这类强调动画。
//
// 坐标系：世界坐标；y = 楼层地面 + 1.4（hover），飞行落点由调用方给（含 y）。

import { pointAt, polylineLen } from './orbRoute.js';

export const HOVER_DIST = 7.0;       // 前向悬停距离（6–8m 取中）
export const TRIGGER_DIST = 6.0;     // 玩家进入这个距离 → 起飞（新设计：光球要持续前进，不能停 >2s）
export const FLIGHT_MIN = 2.5;
export const FLIGHT_MAX = 3.5;
export const SINK_TIME = 1.2;        // 楼梯口下沉 + 淡出
export const SINK_DEPTH = 3.0;
export const HOVER_HEIGHT = 1.4;

export function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
export function dist2(a, b) { const dx = a.x - b.x, dz = a.z - b.z; return Math.sqrt(dx * dx + dz * dz); }
export function dist3(a, b) { const dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z; return Math.sqrt(dx * dx + dy * dy + dz * dz); }

/** 三次 ease-in-out：两端速度 0，中间快，无回弹 */
export function easeInOut(t) {
  const u = clamp(t, 0, 1);
  return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
}

/** 飞行时长：按距离给 2.5–3.5s（慢，不冲刺） */
export function flightDuration(from, to) {
  const d = dist3(from, to);
  return clamp(FLIGHT_MIN + d * 0.035, FLIGHT_MIN, FLIGHT_MAX);
}

/**
 * 玩家是否已在"光球沉下去的那个楼梯间"的**整段下楼路径**上（U3 卡关修复）：
 * landing（z≈13.9）→ 两段梯（z 15.5~18.6）→ 中间平台（z 18.6~19.9）→ 下层 landing；
 * 垂直范围覆盖本层到下一层的 feet 区间。纯函数，可单测。
 * finalStair: { x, f }（x = 楼梯列中心世界坐标）
 */
export function inStairRegion(finalStair, player) {
  if (!finalStair) return false;
  const colX = finalStair.x;
  const floorY = finalStair.f * 4.2;
  return Math.abs(player.pos.x - colX) < 2.2
    && player.pos.z > 12 + 1.55 && player.pos.z < 12 + 8.6
    && player.feet < floorY + 0.6 && player.feet > floorY - 4.4;
}

export function createOrbState(init = null) {
  return {
    pos: init ? { ...init } : { x: 0, y: HOVER_HEIGHT, z: 0 },
    state: 'idle',        // idle | follow | fly | wait | sink | sunk
    from: null,
    to: null,
    t: 0,
    dur: 0,
    sinkT: 0,
    fade: 0,              // 0..1 视觉透明度（由渲染层使用）
    wantFinal: false,
    tripFired: false,
    flightCount: 0,
    kind: null,           // 'waypoint' | 'return' | 'final'（测试按 kind 过滤）
    pathPts: null,        // 折线飞行路径（世界点序列；空 = 直线）
    pathLen: 0,
  };
}

/**
 * 推进一步。
 * @param {object} st  createOrbState() 的返回值
 * @param {number} dt
 * @param {object} inp
 *   player: {x,z,floorY}
 *   hoverPoint: {x,y,z} 期望悬停点（调用方按"玩家前向 7m / 地面+1.4"算）
 *   nextWaypoint: {x,y,z}|null  下一个路口/楼梯口
 *   finalStair: {x,y,z}|null    最后一段的楼梯间入口落点
 *   wantFinal: boolean
 *   playerInStairRegion: boolean 玩家是否已走进楼梯间区域
 *   canFly: boolean（例如过场/暂停时为 false，保持原地）
 * @returns {{flightStart?:boolean, flightLand?:boolean, sinkDone?:boolean, trip?:boolean}}
 */
export function orbStep(st, dt, inp) {
  const ev = {};
  const p = inp.player || { x: 0, z: 0, floorY: 0 };
  const hover = inp.hoverPoint || { x: p.x, y: p.floorY + HOVER_HEIGHT, z: p.z - HOVER_DIST };
  st.wantFinal = !!inp.wantFinal;
  const canFly = inp.canFly !== false;
  st.fade = Math.min(1, st.fade + (st.state === 'sunk' ? 0 : dt * 3)); // 出现时快速淡入（不是脉动）

  // U3 兜底（用户卡关）：玩家已经走进楼梯段/井道，只要「光球已沉下去」或「FINAL 超过 5 秒」，
  // 就必须触发 trip —— 宁可多触发也不能不触发，不能只依赖光球当前位置。
  const finalElapsed = Number(inp.finalElapsed) || 0;
  if (inp.playerInStairRegion && !st.tripFired
      && (inp.tripIfInStair || st.state === 'sunk' || finalElapsed > 5)) {
    st.tripFired = true;
    ev.trip = true;
  }

  const flyTo = (to, durOverride, kind = 'waypoint', pathPts = null) => {
    st.kind = kind;
    st.from = { ...st.pos };
    st.to = { ...to };
    st.t = 0;
    // 预设折线（用户反馈：不能直线飞、会穿墙）：有 pathPts 就沿折线走
    st.pathPts = (pathPts && pathPts.length > 1) ? pathPts : null;
    st.pathLen = st.pathPts ? polylineLen(st.pathPts) : 0;
    st.dur = durOverride || (st.pathPts
      ? clamp(FLIGHT_MIN + st.pathLen * 0.03, FLIGHT_MIN, FLIGHT_MAX)
      : flightDuration(st.from, to));
    st.state = 'fly';
    st.flightCount++;
    ev.flightStart = true;
  };

  switch (st.state) {
    case 'idle': {
      if (!canFly) break;
      st.state = 'follow';
      st.pos = { ...hover };
      ev.flightStart = false;
      break;
    }
    case 'follow': {
      if (!canFly) break;
      const d = dist2(p, st.pos);
      // 悬停：停在原地等玩家靠近；只有被甩开太远（走错/掉队）才回到玩家前向 7m
      if (d > 10) {
        const k = 1 - Math.exp(-2.6 * dt);
        st.pos.x += (hover.x - st.pos.x) * k;
        st.pos.y += (hover.y - st.pos.y) * k;
        st.pos.z += (hover.z - st.pos.z) * k;
      }
      // 最后一段：直接飞向楼梯口
      if (st.wantFinal && inp.finalStair && dist3(st.pos, inp.finalStair) > 0.8) {
        flyTo(inp.finalStair, null, 'final', inp.finalPath);
        break;
      }
      // 玩家接近到 3–4m：飞向下一个节点（此时玩家还没走到路口 → 抬头能看到它在飞）
      if (d < TRIGGER_DIST && inp.nextWaypoint && dist2(st.pos, inp.nextWaypoint) > 2.0
          && (inp.enforceFollowDistance === false || dist2(p, inp.nextWaypoint) <= 13)) {
        flyTo(inp.nextWaypoint, null, 'waypoint', inp.nextPath);
        break;
      }
      // 走错方向：光球被甩在后面太远 → 飞回"玩家前向 7m 的正确路径方向"
      if (inp.allowReturn && d > 13) flyTo(hover, 2.5, 'return');
      break;
    }
    case 'fly': {
      // 跟随距离上限（用户/Lead 2026-11-13）：waypoint 飞行时与玩家的距离不得超过 12m；
      // 玩家没跟上就原地停住等（不是继续飞到目标远处等）。final/return 豁免。
      const dPlayer = dist2(p, st.pos);
      const enforce = inp.enforceFollowDistance !== false && st.kind === 'waypoint';
      if (enforce && dPlayer > 12.2) {
        st.pauseT = (st.pauseT || 0) + dt;
        // 等太久仍在远处 → 放弃这一跳，停在当前点等玩家
        if (st.pauseT > 2.0) {
          st.state = 'wait';
          st.pauseT = 0;
          st.pathPts = null;
          ev.flightAborted = true;
        }
        break;
      }
      st.pauseT = 0;
      st.t += dt;
      const u = st.dur > 0 ? clamp(st.t / st.dur, 0, 1) : 1;
      const e = easeInOut(u);
      if (st.pathPts && st.pathPts.length > 1) {
        // 沿折线按弧长插值：转角处只是"折"，不会斜穿墙
        const pt = pointAt(st.pathPts, e * st.pathLen);
        st.pos.x = pt.x; st.pos.y = pt.y; st.pos.z = pt.z;
      } else {
        st.pos.x = st.from.x + (st.to.x - st.from.x) * e;
        st.pos.y = st.from.y + (st.to.y - st.from.y) * e;
        st.pos.z = st.from.z + (st.to.z - st.from.z) * e;
      }
      if (u >= 1) {
        st.pos = { ...st.to };
        st.pathPts = null;
        // 落地后停住等玩家接近；最后一段则开始下沉
        if (st.wantFinal && inp.finalStair && dist3(st.pos, inp.finalStair) < 0.6) {
          st.state = 'sink';
          st.sinkT = 0;
        } else {
          st.state = 'wait';
        }
        ev.flightLand = true;
      }
      break;
    }
    case 'wait': {
      if (!canFly) break;
      const d = dist2(p, st.pos);
      if (st.wantFinal && inp.finalStair && d < 6) {
        // 已经到楼梯口，等玩家更近再下沉（"落地后停下继续等玩家接近"）
        if (dist3(st.pos, inp.finalStair) > 0.8) { flyTo(inp.finalStair, 2.5, 'final', inp.finalPath); break; }
      }
      // 玩家又接近了 → 飞向下一个节点
      if (d < TRIGGER_DIST && inp.nextWaypoint && dist2(st.pos, inp.nextWaypoint) > 2.0
          && (inp.enforceFollowDistance === false || dist2(p, inp.nextWaypoint) <= 13)) {
        flyTo(inp.nextWaypoint, null, 'waypoint', inp.nextPath);
        break;
      }
      // 玩家走错/离开 → 回到玩家前方
      if (inp.allowReturn && d > 15) flyTo(hover, 2.5, 'return');
      break;
    }
    case 'sink': {
      st.sinkT += dt;
      const u = clamp(st.sinkT / SINK_TIME, 0, 1);
      st.pos.y = (st.to ? st.to.y : st.pos.y) - SINK_DEPTH * easeInOut(u);
      st.fade = 1 - u;
      if (u >= 1) {
        st.state = 'sunk';
        st.fade = 0;
        ev.sinkDone = true;
      }
      break;
    }
    case 'sunk': {
      st.fade = 0;
      // 玩家走进楼梯间区域 → 唯一的 trip 触发（只触发一次）
      if (inp.playerInStairRegion && !st.tripFired) {
        st.tripFired = true;
        ev.trip = true;
      }
      break;
    }
    default: break;
  }
  return ev;
}
