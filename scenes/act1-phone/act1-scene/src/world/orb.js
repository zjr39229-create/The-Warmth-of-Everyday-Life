// 光球（引路者）—— 场景里唯一能做实时投影的光源。
//
// 用户 2026-11-13 定稿：**程序化持续生成路径**，时间是唯一控制器。
//   · 每帧目标 = 玩家在当前路线上"前方 8m"的点（不是固定 waypoint）；
//   · 路线由程序化滚动窗口实时给出（当前列 → 前方楼梯列 → 下一层 → 下层继续，无限向下）；
//   · 到楼梯列时目标自动落在梯段中心线上，光球跟着一路下楼；
//   · **永不结束、永不 sink、没有 FINAL/指定楼梯口**；
//   · 玩家落后 >12m → 停在原地等，玩家跟上 → 继续；
//   · 摔倒由 act1-phone 侧 `battery<=1% && isOnStairs` 判定，与光球无关。
//
// 兼容 main.js：保留旧 Beacon API（构造(scene)、show/hide、pos、visible、
// update(dt,camera,bright)），main 只需 bind({player,guide,world,narrative})。

import * as THREE from 'three';
import { buildRoute, pointAt, projectArc, polylineLen, distToPolyline } from './orbRoute.js';
import { proceduralNodes } from './orbGuide.js';
import { walkNodes, nearestNode, nextNode, corridorNode } from './topo.js';

const CHUNK = 24;
const FLOOR_H = 4.2;
const HOVER_AHEAD = 8;     // 目标 = 路线弧长 + 8m
const HOVER_HEIGHT = 1.4;  // 地面以上 1.4m
const MAX_SPEED = 3.4;     // 光球追赶速度上限（略快于玩家 2.55，能追上但不会瞬移）
const FOLLOW_HOLD_DIST = 12.0; // 玩家落后超过这个距离 → 停在原地等

function glowTexture() {
  const s = 128;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  grd.addColorStop(0.0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.12, 'rgba(255,252,240,0.95)');
  grd.addColorStop(0.32, 'rgba(255,240,210,0.42)');
  grd.addColorStop(0.66, 'rgba(255,230,190,0.14)');
  grd.addColorStop(1.0, 'rgba(255,220,180,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, s, s);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Orb {
  constructor(scene) {
    this.scene = scene;
    this.bound = null;
    this.onStairEnter = null;   // 兼容旧接线（现在 trip 由 act1-phone 判定，这里不再调用）
    this.forceHide = false;
    this.brightness = 0.5;
    this.lightScale = 1;        // 验收用：0 = 关掉实时光照（球体仍在）
    this._dir = 0;
    this._dirC = 0;
    this._procRoute = null;
    this._procSig = '';
    this._route = null;         // 稳定只读入口：滚动窗口路线（points/waypoints/length）
    this._initPos = false;
    this._st = { fade: 0, state: 'follow' };
    this.st = this._st;         // 兼容旧验收脚本：beacon.st.state / beacon.st.tripFired

    this.group = new THREE.Group();
    this.group.name = 'guideOrb';
    scene.add(this.group);

    // 核心（实体小球）；HDR 颜色让 bloom 把光团烤出来
    this.coreMat = new THREE.MeshBasicMaterial({ color: 0xfff2d8, toneMapped: false });
    this.coreMat.color.setRGB(2.4, 2.2, 1.95);
    this.core = new THREE.Mesh(new THREE.SphereGeometry(0.12, 18, 14), this.coreMat);
    this.group.add(this.core);

    // 柔光（加法 sprite，不做脉动）
    this.glowMat = new THREE.SpriteMaterial({
      map: glowTexture(), blending: THREE.AdditiveBlending, depthWrite: false,
      transparent: true, opacity: 0.9, toneMapped: false,
    });
    this.glowMat.color.setRGB(1.8, 1.65, 1.45);
    this.glow = new THREE.Sprite(this.glowMat);
    this.glow.scale.set(1.15, 1.15, 1);
    this.group.add(this.glow);

    // 真实光照：聚光灯向下打、带实时阴影 —— 全场唯一能实时投影的移动光源
    this.light = new THREE.SpotLight(0xffefd0, 5.5, 14, 0.72, 0.55, 1.35);
    this.light.castShadow = true;
    this.light.shadow.mapSize.set(512, 512);
    this.light.shadow.camera.near = 0.25;
    this.light.shadow.camera.far = 15;
    this.light.shadow.bias = -0.0008;
    this.light.shadow.normalBias = 0.02;
    this.light.position.set(0, -0.12, 0);
    this.lightTarget = new THREE.Object3D();
    this.lightTarget.position.set(0, -1.6, 0);
    this.group.add(this.light);
    this.group.add(this.lightTarget);
    this.light.target = this.lightTarget;

    this.pos = new THREE.Vector3(0, HOVER_HEIGHT, 0);
    this.group.position.copy(this.pos);
    this.group.visible = false;
  }

  /** main.js 一行：orb.bind({ player, guide, world, narrative }) */
  bind(deps = {}) { this.bound = deps; }

  /** 兼容旧 API：剧情提示（现在不依赖，保留空实现避免旧调用报错） */
  show(x, y, z) {
    this.forceHide = false;
    if (!this._initPos && Number.isFinite(x)) {
      this.pos.set(x, y, z);
      this._initPos = true;
    }
  }

  hide() { this.forceHide = true; }

  /** 用世界 walk collider 求该 (x,z) 的**不高于 upTo+0.35** 的最高可站立面（脚下这一层）。
   *  不能"取最近的 walk 面"：楼梯上下层在 (x,z) 重叠，会把上一层平台/楼板当成脚下支撑。 */
  _supportBelow(x, z, upTo) {
    const w = this.bound && this.bound.world;
    if (!w || typeof w.collidersNear !== 'function') return null;
    const cache = this._suppCache;
    const key = x.toFixed(1) + ',' + z.toFixed(1) + ',' + (upTo - 1.4).toFixed(1);
    if (cache && cache.has(key)) return cache.get(key);
    let best = null;
    try {
      for (const c of w.collidersNear(x, upTo, z)) {
        if (!c.walk) continue;
        if (x < c.minX - 1e-6 || x > c.maxX + 1e-6 || z < c.minZ - 1e-6 || z > c.maxZ + 1e-6) continue;
        if (c.maxY > upTo + 0.35) continue;
        if (best === null || c.maxY > best) best = c.maxY;
      }
    } catch (e) { return null; }
    if (cache) cache.set(key, best);
    return best;
  }

  /** 光球运动用的稳定导航折线：walkPath 每帧从玩家重建（起点移动），直接积分会世界跳变；
   *  这里保留一条 nav，只有"玩家快走到 nav 末端"或"新路径在光球处世界坐标接近"时才切换。 */
  _ensureOrbNav(player, wp) {
    if (!wp || wp.length < 2) return null;
    if (!this._orbNav) { this._orbNav = wp; return wp; }
    const nav = this._orbNav;
    const navLen = polylineLen(nav);
    const pArc = projectArc(nav, { x: player.pos.x, y: player.feet + HOVER_HEIGHT, z: player.pos.z });
    const nearEnd = !Number.isFinite(pArc) || pArc > navLen - 20;
    if (nearEnd) {
      const arcNew = projectArc(wp, { x: this.pos.x, y: this.pos.y, z: this.pos.z });
      if (Number.isFinite(arcNew)) {
        const pt = pointAt(wp, Math.max(0, Math.min(wp.length > 1 ? polylineLen(wp) - 0.01 : 0, arcNew)));
        const d = Math.hypot(pt.x - this.pos.x, pt.y - this.pos.y, pt.z - this.pos.z);
        if (d < 0.8) { this._orbNav = wp; return wp; }
      }
    }
    return nav;
  }

  /** 稳定只读公开接口（shell WALK bot / room-exit / 门禁都读它）：
   *  从**光球游标**向前投影出"玩家将要走的路"，与光球运动同源（不再依赖 _route/几何反推）。
   *  房间内会先拼"房间→门→走廊"的轴对齐段（教室出生必需）。
   *
   *  ⚠ 契约：**相邻采样点间距必须 ≤1.2m**。消费方（bot/玩家引导）用 4m 前视；
   *  采样稀疏时前视会跳过"门口/拐角"点、直接瞄远处节点，导致斜切撞墙
   *  （2026-11-14 实测：去掉 ≤1.2m 加密后 room-exit 5/5 全红）。
   *  改这个 getter 时必须保留末尾的 dense-resample，或在消费方同步修改前视策略。 */
  get walkPath() {
    const p = this.bound && this.bound.player;
    if (!p) return [];
    const eyeY = p.feet + HOVER_HEIGHT;
    const out = [{ x: p.pos.x, y: eyeY, z: p.pos.z }];
    let roomDoorX = null;
    const world = this.bound.world;
    const onStairsNow = !!(world && typeof world.isOnStairs === 'function'
      && world.isOnStairs(p.pos.x, p.pos.z, p.feet));
    // 房间 → 门 → 走廊（轴对齐，避免斜切课桌/墙）
    if (!onStairsNow && (p.pos.z > 13.55 || p.pos.z < 10.45)) {
      const oz = (Math.floor(p.pos.z / CHUNK) + 0.5) * CHUNK;
      const ox = (Math.floor(p.pos.x / CHUNK) + 0.5) * CHUNK;
      const south = p.pos.z > 13.55;
      let doorXs = [ox - 4, ox + 4];
      try {
        const key = Math.floor(p.pos.x / CHUNK) + ',0,' + Math.round(p.feet / FLOOR_H);
        const rec = world && world.chunks && world.chunks.get(key);
        if (rec && rec.topo) {
          const xs = rec.topo.nodes.filter((n) => n.kind === 'door' && Math.abs(n.z - 12) < 0.15).map((n) => n.x);
          if (xs.length >= 2) doorXs = xs;
        }
      } catch (e) { /* 回退设计值 */ }
      let doorX = doorXs[0];
      for (const cand of doorXs) if (Math.abs(p.pos.x - cand) < Math.abs(p.pos.x - doorX)) doorX = cand;
      const zDoor = south ? 13.0 : 11.0;
      if (south) {
        const zAisle = oz + 6.5;
        const nearDoor = Math.abs(p.pos.x - doorX) < 2.0 && p.pos.z <= zAisle + 0.5;
        if (!nearDoor) {
          const X0 = ox - 12;
          const clearX = p.pos.x < X0 + 2.4 ? X0 + 1.9 : (p.pos.x > X0 + 19.0 ? X0 + 21.0 : p.pos.x);
          if (Math.abs(clearX - p.pos.x) > 0.05) out.push({ x: clearX, y: eyeY, z: p.pos.z });
          out.push({ x: clearX, y: eyeY, z: zAisle });
          out.push({ x: doorX, y: eyeY, z: zAisle });
        } else if (Math.abs(p.pos.x - doorX) > 0.05) {
          out.push({ x: doorX, y: eyeY, z: p.pos.z });
        }
      }
      out.push({ x: doorX, y: eyeY, z: zDoor });
      out.push({ x: doorX, y: eyeY, z: 12 });
      roomDoorX = doorX;
    }
    // 从游标向前投影（与光球实际运动同源）
    const c = this._cursor;
    if (c && c.node) {
      const lerp = (a, b, t) => ({
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t + HOVER_HEIGHT,
        z: a.z + (b.z - a.z) * t,
      });
      // 房间出门后：丢掉"游标还在门后/走廊另一侧"的点，避免 bot 先往反方向撞墙。
      let doorAligned = roomDoorX === null;
      const dir = this._dir >= 0 ? 1 : -1;
      const pastDoor = (q) => doorAligned || (dir > 0 ? q.x >= roomDoorX - 0.5 : q.x <= roomDoorX + 0.5);
      const pushPt = (q) => {
        if (!doorAligned) { if (!pastDoor(q)) return; doorAligned = true; }
        out.push(q);
      };
      const startLen = out.length;
      pushPt(lerp(c.node, c.next || c.node, Math.max(0, Math.min(1, c.t))));
      let n = c.node;
      let nx = c.next;
      if (!nx) { const r = nextNode(n, dir, c.skip || false); nx = r.node; }
      for (let i = 0; i < 60 && nx; i++) {
        pushPt({ x: nx.x, y: nx.y + HOVER_HEIGHT, z: nx.z });
        n = nx;
        const r = nextNode(n, dir, false);
        nx = r.node;
      }
      // 兜底：过滤后没有任何点（例如游标在楼梯井里）→ 用未过滤的点
      if (out.length === startLen && roomDoorX !== null) {
        doorAligned = true;
        pushPt(lerp(c.node, c.next || c.node, Math.max(0, Math.min(1, c.t))));
        n = c.node; nx = c.next;
        if (!nx) { const r = nextNode(n, dir, c.skip || false); nx = r.node; }
        for (let i = 0; i < 60 && nx; i++) {
          pushPt({ x: nx.x, y: nx.y + HOVER_HEIGHT, z: nx.z });
          n = nx;
          const r = nextNode(n, dir, false);
          nx = r.node;
        }
      }
      // 向后裁到 ~45m
      const trimmed = [out[0]];
      let L = 0;
      for (let i = 1; i < out.length; i++) {
        const d = Math.hypot(out[i].x - out[i - 1].x, out[i].y - out[i - 1].y, out[i].z - out[i - 1].z);
        if (L + d > 45 && trimmed.length >= 2) break;
        L += d; trimmed.push(out[i]);
      }
      // 加密到 ≤1.2m：bot 的 4m 前视不会跳过"门口→远处走廊"的大段，避免朝错误方向斜切撞墙。
      const dense = [trimmed[0]];
      for (let i = 1; i < trimmed.length; i++) {
        const a = trimmed[i - 1], b = trimmed[i];
        const seg = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
        const n = Math.max(1, Math.ceil(seg / 1.2));
        for (let k = 1; k <= n; k++) {
          const u = k / n;
          dense.push({
            x: a.x + (b.x - a.x) * u,
            y: a.y + (b.y - a.y) * u,
            z: a.z + (b.z - a.z) * u,
          });
        }
      }
      return dense;
    }
    return out;
  }

  get visible() { return this.group.visible && this._st.fade > 0.02; }
  get tripped() { return false; }
  set tripped(v) { /* 兼容旧字段 */ }

  /**
   * 程序化滚动窗口（无限向下）：不依赖剧情点/远程寻路。
   * 方向取玩家最近的水平移动方向（迟滞：楼梯折返不反复掉头）；窗口 = 当前列 →
   * 前方最近楼梯列 → 下一层 → 下层继续同方向若干列。玩家换列/换层后自动滚动。
   */
  _ensureProceduralRoute(player, fwd) {
    const onStairs = !!(this.bound && this.bound.world && typeof this.bound.world.isOnStairs === 'function'
      && this.bound.world.isOnStairs(player.pos.x, player.pos.z, player.feet));
    // 方向"同向锁"：一旦选定方向，只有玩家从锚点反向走 >2m 才允许翻转（防每帧重判 → 354m 绕路）。
    // 在楼梯段里锁死方向：折返跑会让 vx 变号，绝不能因此掉头（U10 楼梯口打转）。
    if (!this._dir) {
      // 初始方向：朝"最近的楼梯列"（不依赖相机/瞬时速度，避免正反馈翻转）
      const cx0 = Math.floor(player.pos.x / CHUNK);
      const isStair = (c) => ((c % 6) + 6) % 6 === 1;
      let up = 99, down = 99;
      for (let k = 1; k <= 12; k++) { if (isStair(cx0 + k)) { up = k; break; } }
      for (let k = 1; k <= 12; k++) { if (isStair(cx0 - k)) { down = k; break; } }
      this._dir = up <= down ? 1 : -1;
      this._dirAnchor = player.pos.x;
      this._dirLockUntil = (this._t || 0) + 3;      // 方向锁定 3s（防同层来回翻转 → 跑偏再回来）
      this._flipTimes = [];
    } else if (!onStairs && (this._t || 0) > (this._dirLockUntil || 0)
      && this._dir > 0 && player.pos.x < this._dirAnchor - 2.0) {
      this._dir = -1; this._dirAnchor = player.pos.x;
      this._dirLockUntil = (this._t || 0) + 3;
      this._flipTimes.push(this._t || 0);
    } else if (!onStairs && (this._t || 0) > (this._dirLockUntil || 0)
      && this._dir < 0 && player.pos.x > this._dirAnchor + 2.0) {
      this._dir = 1; this._dirAnchor = player.pos.x;
      this._dirLockUntil = (this._t || 0) + 3;
      this._flipTimes.push(this._t || 0);
    }
    const node = {
      cx: Math.floor(player.pos.x / CHUNK),
      f: Math.floor((player.feet + 0.4) / FLOOR_H),
    };
    const nodes = proceduralNodes(node, this._dir);
    const sig = this._dir + '|' + nodes.map((n) => n.cx + ',' + n.f).join('|');
    if (sig === this._procSig && this._procRoute) return this._procRoute;
    this._procSig = sig;
    // 复用 orbRoute.buildRoute（动态 import 避免循环依赖问题：静态 import 更直接）
    this._procRoute = this._buildRoute(nodes);
    this._walkCache = null;
    this._suppCache = new Map();
    return this._procRoute;
  }

  _buildRoute(nodes) { return buildRoute(nodes); }

  /** 把游标安放到玩家附近（正规传送入口：setPose/剧情传送调用）。
   *  房间内会锚定到"离玩家最近的门"的走廊侧，保证 walkPath 从门口正向出发。 */
  reseatTo(player) {
    this._cursor = null;
    this._initPos = false;
    this._orbNav = null;
    this._lastP = null;
    this._vel = 0;
    this._presence = null;      // 重新安放后从 IDLE_WAIT 重新开始
    this._cursorSerial = 0;
    void player;
  }

  /** 把一个游标状态沿拓扑前进 dist 米（返回新对象，不修改入参） */
  _advanceCursorState(cursor, dir, dist) {
    const c = { node: cursor.node, next: cursor.next, skip: cursor.skip, t: cursor.t };
    let remain = dist, guard = 0;
    while (remain > 1e-6 && guard++ < 40) {
      if (!c.next) {
        const r = nextNode(c.node, dir, c.skip);
        if (!r.node) break;
        c.next = r.node; c.skip = r.skipDown;
      }
      const edge = Math.hypot(c.next.x - c.node.x, c.next.y - c.node.y, c.next.z - c.node.z);
      if (edge < 1e-4) { c.node = c.next; c.next = null; c.t = 0; c.skip = nextNode(c.node, dir, c.skip).skipDown; continue; }
      const rem = (1 - c.t) * edge;
      if (remain < rem) { c.t += remain / edge; remain = 0; }
      else {
        remain -= rem;
        c.node = c.next; c.next = null; c.t = 0;
        c.skip = nextNode(c.node, dir, c.skip).skipDown;
      }
    }
    return c;
  }

  /** 初始化游标：房间内锚定门；否则取最近拓扑节点 */
  _initCursor(player, dir) {
    const wref = this.bound && this.bound.world;
    const onSt = wref && typeof wref.isOnStairs === 'function'
      ? wref.isOnStairs(player.pos.x, player.pos.z, player.feet) : false;
    const inRoom = !onSt && (player.pos.z > 13.55 || player.pos.z < 10.45);
    if (inRoom && wref) {
      const cx = Math.floor(player.pos.x / CHUNK);
      const f = Math.max(0, Math.floor((player.feet + 0.4) / FLOOR_H));
      const ox = (cx + 0.5) * CHUNK;
      let doorXs = [ox - 4, ox + 4];
      try {
        const key = cx + ',0,' + f;
        const rec = wref.chunks && wref.chunks.get(key);
        if (rec && rec.topo) {
          const xs = rec.topo.nodes.filter((n) => n.kind === 'door' && Math.abs(n.z - 12) < 0.15).map((n) => n.x);
          if (xs.length >= 2) doorXs = xs;
        }
      } catch (e) { /* 回退设计值 */ }
      let doorX = doorXs[0];
      for (const cand of doorXs) if (Math.abs(cand - player.pos.x) < Math.abs(doorX - player.pos.x)) doorX = cand;
      const node = corridorNode(cx, f);
      const next = corridorNode(cx + dir, f);
      const denom = next.x - node.x;
      const t = Math.abs(denom) > 1 ? Math.max(0.05, Math.min(0.95, (doorX - node.x) / denom)) : 0;
      return { node, next, skip: false, t };
    }
    const n0 = nearestNode({ x: player.pos.x, z: player.pos.z, feet: player.feet });
    const r0 = nextNode(n0, dir, false);
    // 放在玩家前方 ~4.5m（否则光球和玩家重合，玩家永远"看不到"它 → 状态机停在 IDLE_WAIT）
    return this._advanceCursorState({ node: n0, next: r0.node, skip: r0.skipDown, t: 0 }, dir, 4.5);
  }

  /** 拓扑游标当前位置（相邻节点之间线性插值；+1.4m 悬浮高度） */
  _cursorPoint() {
    const c = this._cursor;
    if (!c || !c.node) return { x: this.pos.x, y: this.pos.y, z: this.pos.z };
    const a = c.node, b = c.next;
    if (!b) return { x: a.x, y: a.y + HOVER_HEIGHT, z: a.z };
    const t = Math.max(0, Math.min(1, c.t));
    return {
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t + HOVER_HEIGHT,
      z: a.z + (b.z - a.z) * t,
    };
  }

  /** 从游标向前看 dist 米的点（只读；用于 _dbg.target / 下一步视觉预测） */
  _cursorAheadPoint(dist) {    const c = this._cursor;
    if (!c || !c.node) return { x: this.pos.x, y: this.pos.y, z: this.pos.z };
    let n = c.node, nx = c.next, t = Math.max(0, Math.min(1, c.t));
    let remain = dist, guard = 0;
    while (nx && remain > 0 && guard++ < 40) {
      const edge = Math.hypot(nx.x - n.x, nx.y - n.y, nx.z - n.z);
      if (edge < 1e-4) { n = nx; const r = nextNode(n, this._dir || 1, false); nx = r.node; continue; }
      const rem = (1 - t) * edge;
      if (remain <= rem) { t += remain / edge; remain = 0; break; }
      remain -= rem;
      n = nx;
      const r = nextNode(n, this._dir || 1, false);
      nx = r.node; t = 0;
    }
    if (!nx) return { x: n.x, y: n.y + HOVER_HEIGHT, z: n.z };
    return {
      x: n.x + (nx.x - n.x) * t,
      y: n.y + (nx.y - n.y) * t + HOVER_HEIGHT,
      z: n.z + (nx.z - n.z) * t,
    };
  }

  update(dt, camera, brightness = 0.5) {
    this.brightness = brightness;
    const deps = this.bound || {};
    const player = deps.player || null;
    const narrative = deps.narrative || null;
    const world = deps.world || null;

    const fwd = new THREE.Vector3();
    if (camera) camera.getWorldDirection(fwd); else fwd.set(0, 0, -1);
    fwd.y = 0;
    if (fwd.lengthSq() < 1e-6) fwd.set(0, 0, -1);
    fwd.normalize();

    const sceneState = narrative ? narrative.state : 0;
    const cutscene = sceneState === 1 || sceneState === 3;
    const st = this._st;

    // ---- 位置引导（没有玩家时只做视觉）----
    // 用户 2026-11-13 定稿：光球 = 拓扑图上的"游标"（nodeId → toNodeId, t∈[0,1]）。
    // 位置永远在相邻拓扑节点的边上，逐帧只累加 t；没有"外部路径"、没有直线 lerp、没有路径切换。
    if (player) {
      // 只用于方向锁 + walkPath 诊断（运动不用 walkPath）
      this._ensureProceduralRoute(player, fwd);
      // 玩家瞬移（测试 setPose / 剧情传送）→ 正规入口 reseatTo，游标安放到玩家附近
      const pNow = { x: player.pos.x, y: player.feet + HOVER_HEIGHT, z: player.pos.z };
      if (this._lastP) {
        const jump = Math.hypot(pNow.x - this._lastP.x, pNow.y - this._lastP.y, pNow.z - this._lastP.z);
        if (jump > 6) this.reseatTo(player);
      }
      this._lastP = pNow;
      // 楼梯间照明：光球在楼梯里更强/更广/更低，照亮脚下台阶（不是手电筒，只是可读）
      this._inStairs = !!(world && typeof world.isOnStairs === 'function' && world.isOnStairs(player.pos.x, player.pos.z, player.feet));
      const dir = this._dir || 1;
      // 1) 游标初始化（房间内锚定门；否则最近拓扑节点 + 下一个 down/walk 节点）
      if (!this._cursor) {
        this._cursor = this._initCursor(player, dir);
        this._vel = 0;
        const p0 = this._cursorPoint();
        this.pos.set(p0.x, p0.y, p0.z);
        this._initPos = true;
      }
      const curPos = this._cursorPoint();
      const dPlayer = Math.hypot(curPos.x - player.pos.x, curPos.z - player.pos.z);
      const dPlayer3 = Math.hypot(curPos.x - player.pos.x, curPos.y - (player.feet + HOVER_HEIGHT), curPos.z - player.pos.z);
      // ---- 有意识状态机（用户 2026-11-14：一段一段、会等人、回头看你）----
      const pres = this._presence || (this._presence = {
        state: 'IDLE_WAIT', stateTime: 0, seenTime: 0, towardTime: 0, unnoticed: 0,
        flyDist: 10, flyTraveled: 0, flyTime: 0, flyIndex: 0, waitTime: 0,
        segments: [], lookBackT: 0,
      });
      const sdt = Math.min(0.025, Math.max(0.001, dt));
      this._t = (this._t || 0) + dt;
      // "被看到"：视锥夹角 <25° + 屏幕内(10% 边距) + 光球朝向相机
      // "被看到"：玩家朝向（=相机朝向，第一人称）与"玩家→光球"夹角 <25° 且距离 <12m。
      // 用玩家 yaw 而不是 camera.getWorldDirection：两者在正常游玩一致，但测试/首帧相机矩阵可能未同步。
      let seen = false;
      {
        const yaw = player.yaw || 0;
        const fwdP = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
        const flatOrb = new THREE.Vector3(curPos.x - player.pos.x, 0, curPos.z - player.pos.z);
        const flatLen = flatOrb.length();
        const playerDot = flatLen > 0.5 ? fwdP.dot(flatOrb.multiplyScalar(1 / flatLen)) : -1;
        seen = playerDot > Math.cos(25 * Math.PI / 180) && dPlayer3 < 12;
      }
      // "朝我来"：玩家速度方向与"玩家→光球"夹角 <45°（dot>0.7）且速度>0.8
      let toward = false;
      const pv = player.vel || { x: 0, z: 0 };
      const psp = Math.hypot(pv.x, pv.z);
      if (psp > 0.8) {
        const ax = curPos.x - player.pos.x, az = curPos.z - player.pos.z;
        const al = Math.hypot(ax, az) || 1;
        toward = (pv.x / psp) * (ax / al) + (pv.z / psp) * (az / al) > 0.7;
      }
      // 贴脸兜底（用户 2026-11-14 ①）：距离近时方向向量不稳定，"朝我来"可能永远不满足。
      const closeMoving = dPlayer3 < 4 && psp > 0.3;
      if (closeMoving) toward = true;
      pres.closeWait = (pres.state !== 'FLY' && dPlayer3 < 4 && psp > 0.3) ? (pres.closeWait || 0) + dt : 0;
      pres.maxCloseWait = Math.max(pres.maxCloseWait || 0, pres.closeWait);
      pres.seenTime = seen ? pres.seenTime + dt : 0;
      pres.towardTime = toward ? pres.towardTime + dt : 0;
      pres.unnoticed = (seen || toward) ? 0 : pres.unnoticed + dt;
      pres.stateTime += dt;
      const startFly = (reason) => {
        const segs = [10, 9, 11, 8, 12];
        pres.flyDist = segs[pres.flyIndex % segs.length];
        pres.flyIndex++;
        pres.flyTraveled = 0;
        pres.flyTime = 0;
        pres.segments.push({ dist: pres.flyDist });
        pres.state = 'FLY';
        pres.stateTime = 0;
        pres.reason = reason || 'seen';
        (pres.log || (pres.log = [])).push({ t: +(this._t || 0).toFixed(2), s: 'FLY', r: pres.reason, dist: +dPlayer3.toFixed(2) });
        if (pres.log.length > 120) pres.log.shift();
        // 贴脸起飞给初速度，避免玩家在加速阶段"穿过去"
        this._vel = reason === 'close' ? Math.max(1.5, psp || 0) : 0;
        pres.closeWait = 0;
      };
      if (pres.state === 'FLY') {
        pres.flyTime += dt;
      } else {
        pres.waitTime += dt;
        const canSee = seen && dPlayer3 < 12;
        if (pres.unnoticed > 8) { pres.state = 'PATIENT'; pres.reason = 'timeout'; }
        else if (pres.unnoticed > 3 && pres.state !== 'PATIENT') { pres.state = 'LOOK_BACK'; pres.reason = 'timeout'; }
        const readyBoth = pres.seenTime >= 0.4 && pres.towardTime >= 0.5 && canSee;
        // 软兜底（Lead 2026-11-14）：玩家站在 3m 内、不动超过 6s → 主动走开（"可能没理解，我带你走"）
        pres.idleClose = (dPlayer3 < 3 && psp < 0.2) ? (pres.idleClose || 0) + dt : 0;
        if (dPlayer3 < 2.5) startFly('close');              // 你都已经走到我面前了
        else if (pres.idleClose > 6) startFly('idle-close');
        else if (pres.state === 'IDLE_WAIT' && pres.seenTime >= 0.4 && canSee) startFly('seen');
        else if ((pres.state === 'WAIT_SEEN' || pres.state === 'LOOK_BACK' || pres.state === 'PATIENT') && readyBoth) startFly(closeMoving ? 'close' : 'toward');
        else if ((pres.state === 'LOOK_BACK' || pres.state === 'PATIENT') && (seen || toward)) {
          pres.state = 'WAIT_SEEN';
          pres.stateTime = 0;
          pres.reason = 'seen';
        }
      }
      // 只有 FLY 前进；等待时游标完全不动（不催、不追、不倒退）
      let targetV = 0;
      if (pres.state === 'FLY') targetV = Math.min(MAX_SPEED, Math.max(1.8, pres.flyDist / 3.0));
      const dv = targetV - this._vel;
      const maxDv = (dPlayer3 < 4 ? 8 : 4) * sdt;   // 贴脸时加速更快，避免重叠
      this._vel += Math.max(-maxDv, Math.min(maxDv, dv));
      let dArc = pres.state === 'FLY' ? Math.max(0, Math.min(0.25, this._vel * Math.min(0.05, dt))) : 0;
      if (pres.state === 'FLY') dArc = Math.min(dArc, Math.max(0, pres.flyDist - pres.flyTraveled));
      const stepUsed = dArc;
      let guard = 0;
      while (dArc > 1e-6 && guard++ < 30) {
        const c = this._cursor;
        if (!c.next) {
          const r = nextNode(c.node, dir, c.skip);
          if (!r.node) { dArc = 0; break; }
          // 代价检查：玩家 12m 内时，不选"比当前节点离玩家远 >6m"的走廊 link（防跑偏再回来）
          const dCur = Math.hypot(c.node.x - player.pos.x, c.node.z - player.pos.z);
          const dCand = Math.hypot(r.node.x - player.pos.x, r.node.z - player.pos.z);
          if (dPlayer3 >= 4 && dPlayer3 < 12 && c.node.kind === 'corridor' && r.node.kind === 'corridor' && dCand > dCur + 6) {
            pres.blocked = (pres.blocked || 0) + 1;
            dArc = 0;
            break;
          }
          c.next = r.node; c.skip = r.skipDown;
        }
        const edgeLen = Math.hypot(c.next.x - c.node.x, c.next.y - c.node.y, c.next.z - c.node.z);
        if (edgeLen < 1e-4) {
          c.node = c.next; c.next = null; c.t = 0; c.skip = nextNode(c.node, dir, c.skip).skipDown;
          continue;
        }
        const rem = (1 - c.t) * edgeLen;
        if (dArc < rem) { c.t += dArc / edgeLen; dArc = 0; }
        else {
          dArc -= rem;
          c.node = c.next;
          c.next = null;
          c.t = 0;
          c.skip = nextNode(c.node, dir, c.skip).skipDown;
          this._cursorSerial = (this._cursorSerial || 0) + 1;
        }
      }
      if (pres.state === 'FLY') {
        pres.flyTraveled += stepUsed;
        if (pres.flyTraveled >= pres.flyDist - 1e-3) {
          pres.state = 'WAIT_SEEN';
          pres.stateTime = 0;
          pres.seenTime = 0;
          pres.towardTime = 0;
          pres.unnoticed = 0;
          pres.reason = 'arrive';
          (pres.log || (pres.log = [])).push({ t: +(this._t || 0).toFixed(2), s: 'WAIT_SEEN', r: 'arrive', dist: +dPlayer3.toFixed(2) });
          if (pres.log.length > 120) pres.log.shift();
          this._vel = 0;
        }
      }
      // 4) 跨层/瞬移纠偏：只在"玩家明显瞬移/离轨"(>30m) 时重新安放；
      // 正常下楼时游标自己会沿拓扑下降 —— 不能因为楼层差就 reseat（实测会造成 7.7m/帧可见瞬移）。
      if (dPlayer3 > 30) {
        const n0 = nearestNode({ x: player.pos.x, z: player.pos.z, feet: player.feet });
        const r0 = nextNode(n0, dir, false);
        this._cursor = { node: n0, next: r0.node, skip: r0.skipDown, t: 0.15 };
        this._vel = 0;
        this._reseated = (this._reseated || 0) + 1;
      }
      const p = this._cursorPoint();
      this.pos.set(p.x, p.y, p.z);
      this._initPos = true;
      // 5) 断言：位置必须在 walkPath 折线附近（结构性穿墙检测）
      const offPath = distToPolyline(this.pos, this.walkPath || []);
      if (offPath > 0.02 && !this._offWarn) {
        this._offWarn = true;
        if (typeof console !== 'undefined') console.warn('[ORB-WARN] off-path d=' + offPath.toFixed(3) + 'm node=' + this._cursor.node.id);
        setTimeout(() => { this._offWarn = false; }, 2000);
      }
      this._dbg = {
        nodeId: this._cursor.node.id,
        nextId: this._cursor.next ? this._cursor.next.id : null,
        t: +this._cursor.t.toFixed(3),
        vel: +this._vel.toFixed(2),
        dPlayer: +dPlayer.toFixed(2), dPlayer3: +dPlayer3.toFixed(2),
        offPath: +offPath.toFixed(3), reseated: this._reseated || 0, dt: +(dt || 0).toFixed(4),
        dir,
        target: (() => { const q = this._cursorAheadPoint(HOVER_AHEAD); return { x: +q.x.toFixed(2), y: +q.y.toFixed(2), z: +q.z.toFixed(2) }; })(),
        orb: { x: +this.pos.x.toFixed(2), y: +this.pos.y.toFixed(2), z: +this.pos.z.toFixed(2) },
        presence: {
          state: pres.state, stateTime: +pres.stateTime.toFixed(2),
          seen: +pres.seenTime.toFixed(2), toward: +pres.towardTime.toFixed(2),
          unnoticed: +pres.unnoticed.toFixed(2), flyDist: pres.flyDist,
          flyTraveled: +pres.flyTraveled.toFixed(2),
          segments: pres.segments.length, serial: this._cursorSerial || 0,
          waitTime: +pres.waitTime.toFixed(1),
          reason: pres.reason || '', closeWait: +(pres.closeWait || 0).toFixed(2),
          maxCloseWait: +(pres.maxCloseWait || 0).toFixed(2), blocked: pres.blocked || 0, idleClose: +(pres.idleClose || 0).toFixed(2),
          reversals: (this._flipTimes || []).filter((q) => (this._t || 0) - q <= 3).length,
          log: (pres.log || []).slice(-8),
        },
      };
    }

    this.group.position.copy(this.pos);
    const presV = this._presence;
    if (presV) {
      let vy = 0, lx = 0, lz = 0, dim = 1;
      const pl = this.bound && this.bound.player;
      if (presV.state === 'IDLE_WAIT') vy = Math.sin(this._t * Math.PI * 2 * 0.6) * 0.03;
      else if (presV.state === 'WAIT_SEEN') vy = Math.sin(this._t * Math.PI * 2 * 0.45) * 0.015;
      else if (presV.state === 'LOOK_BACK') {
        presV.lookBackT = Math.min(1, (presV.lookBackT || 0) + dt / 0.8);
        if (pl) {
          const dx = pl.pos.x - this.pos.x, dz = pl.pos.z - this.pos.z;
          const dl = Math.hypot(dx, dz) || 1;
          lx = dx / dl * 0.22 * presV.lookBackT;
          lz = dz / dl * 0.22 * presV.lookBackT;
        }
      } else if (presV.state === 'PATIENT') {
        vy = 0.15 * Math.min(1, presV.stateTime / 1.5);
        dim = 0.75;
        if (pl) {
          const dx = pl.pos.x - this.pos.x, dz = pl.pos.z - this.pos.z;
          const dl = Math.hypot(dx, dz) || 1;
          lx = dx / dl * 0.1;
          lz = dz / dl * 0.1;
        }
      }
      if (presV.state !== 'LOOK_BACK') presV.lookBackT = 0;
      this.group.position.x += lx;
      this.group.position.y += vy;
      this.group.position.z += lz;
      this._presenceDim = dim;
    }
    const pdim = this._presenceDim || 1;
    const alive = !cutscene && !this.forceHide;
    st.fade = st.fade + ((alive ? 1 : 0) - st.fade) * (1 - Math.exp(-6 * dt));
    this.group.visible = st.fade > 0.02;
    this.glowMat.opacity = 0.85 * st.fade * pdim;
    this.coreMat.transparent = st.fade < 0.999;
    this.coreMat.opacity = st.fade;
    const k = Math.min(1, Math.max(0, brightness));
    const HDR = 2.4;
    this.coreMat.color.setRGB(
      HDR * (0.85 + 0.15 * (1 - k)) * pdim,
      HDR * (0.92 - 0.06 * (1 - k)) * pdim,
      HDR * (1.0 - 0.55 * (1 - k)) * pdim,
    );
    this.glowMat.color.setRGB(1.8 * (0.9 + 0.1 * (1 - k)) * pdim, 1.65 * pdim, 1.45 * (0.7 + 0.3 * k) * pdim);
    const camPos = camera ? camera.position : null;
    const dd = camPos ? camPos.distanceTo(this.pos) : 8;
    const gs = Math.min(2.6, Math.max(1.05, dd * 0.055));
    this.glow.scale.set(gs, gs, 1);
    const stairBoost = this._inStairs ? 2.4 : 1;
    this.light.angle = this._inStairs ? 0.95 : 0.72;
    this.light.distance = this._inStairs ? 20 : 14;
    this.light.penumbra = this._inStairs ? 0.42 : 0.55;
    this.lightTarget.position.set(0, this._inStairs ? -2.8 : -1.6, 0);
    this.light.intensity = 5.5 * st.fade * pdim * stairBoost * (this.lightScale ?? 1);
    this.light.castShadow = st.fade > 0.35;
  }
}

