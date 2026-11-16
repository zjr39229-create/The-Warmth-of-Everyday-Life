// 第一幕·行人系统（灰影）
//
// 设计依据：剧本说明书 §4.5 / §4.7
//   · 迎面走来的是"模糊的灰色影子"，不是完整人物模型 → 3 层错位剪影 billboard（方案乙）
//   · 玩家静止 → 灰影从旁边绕过去；玩家在移动 → 会撞上（撞人不惩罚，只走镜头语言）
//   · 电量 <10%（narrative.fastWalk）停止生成；trip 期间全部淡出
//
// 实现要点：
//   · 6 个行人 × 3 层 = 18 个 quad，**合并进一个 BufferGeometry → 1 个 draw call**，
//     顶点每帧在 CPU 上重写（72 个顶点，成本可忽略）。
//   · 圆柱 billboard（只绕 Y 轴朝相机），所以灰影永远"站"在地面上，不会跟着俯仰翻倒。
//   · 贴图是 4 帧步态 sprite-sheet（shadowTex.js 程序化生成），换帧只改 UV。
//   · transparent + depthWrite:false + depthTest:true：墙能挡住它，它不挡别人；
//     场景的雾/GI/DOF/颗粒/暗角全部自动作用于它 —— 这是"融进画面"的关键。
import * as THREE from 'three';
import { clamp, clamp01, damp, mulberry32 } from './util.js';
import { makeShadowSheet } from './shadowTex.js';
import {
  CORRIDOR_Z, CORRIDOR_SAFE,
  floorYOf, playerOnCorridorGround, playerInStairZone, pedOnCorridorGround, canImpact,
} from './corridorGate.js';

const MAX_PEDS = 6;
const LAYERS = 3;
const QUADS = MAX_PEDS * LAYERS;
const VERTS = QUADS * 4;

const CORRIDOR_HALF = 0.95;   // 灰影横向车道（走廊净宽 ±1.55，两侧留 0.6m 给墙/门；绝不进楼梯间）
const PED_RADIUS = 0.22;      // 与玩家碰撞半径 0.33 相加 ≈ 0.55
const PLAYER_R = 0.33;
const WALK_SPEED = [1.0, 1.35];
const SPAWN_MIN = 16;
const SPAWN_MAX = 30;
const DESPAWN = 44;

// 三层参数：后层更宽更虚、中层实、前层薄且反向错位 → "行走余像"
// alpha 叠加后总覆盖 ≈0.85；颜色用深灰（#3d4149，sRGB），在暖白墙前读作"影子"而不是"白雾"
const LAYERS_CFG = [
  { w: 1.16, h: 1.030, off: 0.045, yOff: 0.012, alpha: 0.55, blur: 0.85, shade: 0.92 },
  { w: 1.00, h: 1.000, off: 0.000, yOff: 0.000, alpha: 0.88, blur: 0.30, shade: 1.00 },
  { w: 0.94, h: 0.990, off: -0.040, yOff: -0.010, alpha: 0.25, blur: 0.60, shade: 1.06 },
];

const VERT = /* glsl */`
  attribute float aAlpha;
  attribute vec2 aBlur;
  varying vec2 vUv;
  varying float vAlpha;
  varying vec2 vBlur;
  void main() {
    vUv = uv;
    vAlpha = aAlpha;
    vBlur = aBlur;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const FRAG = /* glsl */`
  precision highp float;
  uniform sampler2D uMap;
  uniform vec3 uColor;
  uniform float uOpacity;
  varying vec2 vUv;
  varying float vAlpha;
  varying vec2 vBlur;
  void main() {
    vec2 d = vBlur;
    float a = texture2D(uMap, vUv).a * 0.20;
    a += texture2D(uMap, vUv + vec2( d.x, 0.0)).a * 0.10;
    a += texture2D(uMap, vUv + vec2(-d.x, 0.0)).a * 0.10;
    a += texture2D(uMap, vUv + vec2(0.0,  d.y)).a * 0.10;
    a += texture2D(uMap, vUv + vec2(0.0, -d.y)).a * 0.10;
    a += texture2D(uMap, vUv + vec2( d.x,  d.y) * 0.78).a * 0.10;
    a += texture2D(uMap, vUv + vec2(-d.x,  d.y) * 0.78).a * 0.10;
    a += texture2D(uMap, vUv + vec2( d.x, -d.y) * 0.78).a * 0.10;
    a += texture2D(uMap, vUv + vec2(-d.x, -d.y) * 0.78).a * 0.10;
    a *= vAlpha * uOpacity;
    if (a < 0.02) discard;   // 写深度的材质：几乎透明的边缘不写深度，避免在雾里凿洞
    gl_FragColor = vec4(uColor, a);
  }
`;

function mkPed() {
  return {
    active: false, x: 0, z: 0, feetY: 0, floor: 0, dir: 1,
    speed: 1.1, lane: 0, baseLane: 0, laneTarget: 0,
    age: 0, alpha: 0, fadeFrom: 0, fading: false,
    stride: 0, frame: -1, height: 1.7, seed: 0,
    blockedT: 0, turnCd: 0,
  };
}

export class Shadows {
  /**
   * @param {object} deps
   *  scene/camera/world/player  必需
   *  narrative  可选（读 fastWalk / state 停止生成）
   *  onImpact   可选 ({ anchor, ped, dir }) => void  撞人事件（字幕 + 镜头由上层接）
   */
  constructor({ scene, camera, world, player, narrative = null, onImpact = null } = {}) {
    this.scene = scene;
    this.camera = camera;
    this.world = world;
    this.player = player;
    this.narrative = narrative;
    this.onImpact = onImpact;

    this.enabled = new URLSearchParams(location.search).get('actors') !== '0';
    this.autoSpawn = true;
    this.peds = Array.from({ length: MAX_PEDS }, mkPed);
    this._rng = mulberry32(0x51a7);
    this._spawnT = 1.2;
    this._impactCd = 0;
    this._rngSeed = 1;
    this._camPos = new THREE.Vector3();
    this._right = new THREE.Vector3();
    this._tmp = new THREE.Vector3();
    // U12：用"实际位移速度"而不是按键意图 —— 顶着墙原地用力也不能算玩家在撞人
    this._actualSpeed = 0;
    this._prevPX = null;
    this._prevPZ = null;
    this.stats = { spawns: 0, impacts: 0, peds: 0 };
    this.lastImpact = null;
    this.lastImpactBlocked = null;

    this._buildMesh();
  }

  // ---------------------------------------------------------------- geometry
  _buildMesh() {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(VERTS * 3);
    const uv = new Float32Array(VERTS * 2);
    const alpha = new Float32Array(VERTS);
    const blur = new Float32Array(VERTS * 2);
    const idx = [];
    for (let q = 0; q < QUADS; q++) {
      const v = q * 4;
      // 每 quad 的 uv 在 update 里按帧写；先占位
      uv.set([0, 0, 1 / 4, 0, 1 / 4, 1, 0, 1], v * 2);
      idx.push(v, v + 1, v + 2, v, v + 2, v + 3);
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aBlur', new THREE.BufferAttribute(blur, 2).setUsage(THREE.DynamicDrawUsage));
    geo.setIndex(idx);

    this.map = makeShadowSheet();
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        uMap: { value: this.map },
        uColor: { value: new THREE.Color('#262a31') },
        uOpacity: { value: 1 },
      },
      transparent: true,
      // ★ 必须写深度：否则雾/景深拿到的是"背后的墙"的深度，
      //   4.6m 处的灰影会被按 40m 外的墙体做体积雾 → 整块被雾洗成白色（这就是第一版"白雾"的根因）
      depthWrite: true,
      depthTest: true,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.frustumCulled = false;   // 顶点在 CPU 写世界坐标
    this.mesh.renderOrder = 2;
    this.scene.add(this.mesh);
  }

  // ---------------------------------------------------------------- helpers
  _floorY() {
    return Math.round(this.player.pos.y / 4.2) * 4.2;
  }

  _floorIdx() {
    return Math.round(this.player.pos.y / 4.2);
  }

  _inCorridor() {
    return Math.abs(this.player.pos.z - CORRIDOR_Z) < 2.05;
  }

  _blockedAhead(x, z, feet, dir) {
    const near = this.world.collidersNear(x + dir * 0.95, feet + 1.0, z);
    for (const c of near) {
      if (!c.solid) continue;
      if (c.maxY < feet + 0.45) continue;
      if (c.minY > feet + 1.85) continue;
      if (c.maxZ < z - 0.35 || c.minZ > z + 0.35) continue;
      return true;
    }
    // 脚下没地板（中庭缺口 / 断桥）→ 掉头
    const under = this.world.collidersNear(x + dir * 1.2, feet + 0.2, z);
    let hasFloor = false;
    for (const c of under) {
      if (!c.walk) continue;
      if (Math.abs(c.maxY - feet) < 0.25) { hasFloor = true; break; }
    }
    return !hasFloor;
  }

  /** 走廊里 x 处是否有可站立的地板（只允许在走廊 chunk 生成） */
  _corridorWalkableAt(x, feet) {
    if (!this.world || !this.world.collidersNear) return true;
    const near = this.world.collidersNear(x, feet + 0.3, CORRIDOR_Z);
    return near.some((c) => c.walk && Math.abs(c.maxY - feet) < 0.25);
  }

  /** 玩家↔灰影之间是否有 solid collider 阻挡（"没看见人影也被撞"的视线门禁） */
  _losBlocked(p, ped) {
    const w = this.world;
    if (!w || typeof w.segmentBlocked !== 'function') return false;
    // 眼高 → 胸口，任何一个 solid 墙/门/柱子挡住都算看不见
    return !!w.segmentBlocked(
      p.pos.x, p.feet + 1.15, p.pos.z,
      ped.x, ped.feetY + 1.05, ped.z
    );
  }

  _spawnOne() {
    if (!this.enabled) return false;
    const p = this.player;
    const feet = this._floorY();
    const floor = this._floorIdx();
    if (floor < 0 || floor > 4) return false;
    const ped = this.peds.find((q) => !q.active);
    if (!ped) return false;

    const playerX = p.pos.x;
    const side = this._rng() < 0.5 ? -1 : 1;
    const dist = SPAWN_MIN + this._rng() * (SPAWN_MAX - SPAWN_MIN);
    const x = playerX + side * dist;
    const lane = (this._rng() * 2 - 1) * CORRIDOR_SAFE;
    const z = CORRIDOR_Z + lane;
    const facingPlayer = this._rng() < 0.7;
    const dir = facingPlayer ? -side : side;    // 朝玩家走 = 往玩家方向
    if (this._blockedAhead(x, z, feet, dir)) return false;
    if (!this._corridorWalkableAt(x, feet)) return false;   // 只在走廊 chunk 生成
    // U7：世界侧即时判据——这一列/这一层是楼梯 chunk 就不生成（平台/梯段/井道都算）
    if (this.world && typeof this.world.isOnStairs === 'function') {
      try {
        if (this.world.isOnStairs(x, z, feet)) return false;
      } catch (e) { /* 世界接口异常不影响生成 */ }
    }

    ped.active = true;
    ped.x = x; ped.z = z; ped.feetY = feet; ped.floor = floor;
    ped.dir = dir;
    ped.baseLane = lane;
    ped.lane = lane; ped.laneTarget = lane;
    ped.speed = WALK_SPEED[0] + this._rng() * (WALK_SPEED[1] - WALK_SPEED[0]);
    ped.height = 1.66 + this._rng() * 0.10;
    ped.stride = this._rng();
    ped.age = 0; ped.alpha = 0; ped.fading = false; ped.fadeFrom = 0;
    ped.turnCd = 0;
    ped.seed = (this._rngSeed = (this._rngSeed * 16807) % 2147483647) / 2147483647;
    this.stats.spawns++;
    return true;
  }

  /** 测试用：在玩家附近确定位置放一个灰影（lane 强制夹在走廊车道内） */
  forceSpawn({ dx = 4, lane = 0, dir = -1, speed = 1.2, height = 1.7 } = {}) {
    const ped = this.peds.find((q) => !q.active);
    if (!ped) return null;
    const feet = this._floorY();
    const laneC = clamp(lane, -CORRIDOR_SAFE, CORRIDOR_SAFE);
    ped.active = true;
    ped.x = this.player.pos.x + dx;
    ped.z = CORRIDOR_Z + laneC;
    ped.feetY = feet;
    ped.floor = this._floorIdx();
    ped.dir = dir;
    ped.baseLane = laneC; ped.lane = laneC; ped.laneTarget = laneC;
    ped.speed = speed;
    ped.height = height;
    ped.stride = 0.25;
    ped.age = 0; ped.alpha = 1; ped.fading = false; ped.fadeFrom = 1;
    ped.turnCd = 0;
    ped.seed = 0.5;
    this.stats.spawns++;
    return ped;
  }

  fadeAll(dur = 0.25) {
    for (const ped of this.peds) {
      if (!ped.active || ped.fading) continue;
      ped.fading = true;
      ped.fadeFrom = ped.alpha;
      ped.age = Math.max(0, ped.age);
      ped.fadeDur = dur;
      ped.fadeT = 0;
    }
  }

  setEnabled(v) {
    this.enabled = !!v;
    if (!v) {
      this.autoSpawn = false;
      this.fadeAll(0.25);
    }
  }

  // ---------------------------------------------------------------- update
  update(dt) {
    if (!this.enabled && this.peds.every((p) => !p.active)) return;
    dt = Math.min(dt, 0.1);
    const p = this.player;
    const pSpeed = Math.hypot(p.vel.x, p.vel.z);
    // U12：实际位移速度（低通），静止/顶墙时 ≈0；真正走动时 ≈2.5
    if (this._prevPX == null || dt <= 0) {
      this._prevPX = p.pos.x;
      this._prevPZ = p.pos.z;
      this._actualSpeed = 0;
    } else {
      const inst = Math.hypot(p.pos.x - this._prevPX, p.pos.z - this._prevPZ) / dt;
      this._actualSpeed = damp(this._actualSpeed, inst, 8, dt);
      this._prevPX = p.pos.x;
      this._prevPZ = p.pos.z;
    }
    const feet = this._floorY();
    const floor = this._floorIdx();

    // 绊倒运镜期间：玩家位置会被脚本带着下坠，行人只做淡出，不再走位/生成
    const tripping = !!(this.narrative && this.narrative.state === 3);
    if (tripping) {
      this._fadeOnly(dt);
      this._writeGeometry();
      return;
    }

    // 生成条件：**玩家必须站在走廊地面上**（楼梯间/平台/梯段/楼梯口都不生成）+ 不在过场/快走/绊倒
    // U7：玩家一进楼梯间（含走廊口附近），灰影就整体淡出并停止生成。
    const nar = this.narrative;
    const suppress = !this.enabled ||
      (nar && (nar.fastWalk || nar.state === 1 || nar.state === 3)) ||
      playerInStairZone(p) || p.pos.z > CORRIDOR_Z + 0.9;
    this._spawnT -= dt;
    if (this.autoSpawn && !suppress && this._spawnT <= 0 &&
        playerOnCorridorGround(p) && !playerInStairZone(p) &&
        floor >= 0 && floor <= 4 &&
        this.peds.filter((q) => q.active).length < MAX_PEDS) {
      if (this._spawnOne()) this._spawnT = 1.5 + this._rng() * 2.0;
      else this._spawnT = 0.5;
    } else if (this._spawnT < -2) {
      this._spawnT = 0;
    }
    if (suppress) this.fadeAll(0.8);

    this._impactCd = Math.max(0, this._impactCd - dt);
    this.camera.getWorldPosition(this._camPos);

    let activeCount = 0;
    for (let i = 0; i < MAX_PEDS; i++) {
      const ped = this.peds[i];
      if (!ped.active) continue;
      activeCount++;

      // ---- 淡入 / 淡出
      if (ped.fading) {
        ped.fadeT = (ped.fadeT || 0) + dt;
        ped.alpha = ped.fadeFrom * (1 - clamp01(ped.fadeT / (ped.fadeDur || 0.25)));
        if (ped.alpha <= 0.002) {
          ped.active = false; ped.alpha = 0; ped.fading = false;
          continue;
        }
      } else {
        ped.alpha = damp(ped.alpha, 1, 2.2, dt);
      }

      // ---- 走位
      ped.age += dt;
      ped.stride = (ped.stride + dt * ped.speed * 0.62) % 1;
      ped.x += ped.dir * ped.speed * dt;

      const pdx = p.pos.x - ped.x;
      const pdz = p.pos.z - ped.z;
      const pDist = Math.hypot(pdx, pdz);
      const playerIdle = pSpeed < 0.35;

      // 绕行：只在玩家站着不动时让路（说明书 §4.5）；车道强制夹在走廊内，绝不进楼梯间
      let wantLane = ped.baseLane;
      if (playerIdle && Math.abs(pdx) < 5.5 && Math.abs(pdz) < 1.9) {
        const away = ped.z >= p.pos.z ? 1 : -1;
        wantLane = clamp(p.pos.z + away * 0.78 - CORRIDOR_Z, -CORRIDOR_SAFE, CORRIDOR_SAFE);
      }
      ped.laneTarget = clamp(wantLane, -CORRIDOR_SAFE, CORRIDOR_SAFE);
      ped.lane = damp(ped.lane, ped.laneTarget, 2.2, dt);
      ped.z = CORRIDOR_Z + clamp(ped.lane, -CORRIDOR_SAFE, CORRIDOR_SAFE);

      // ---- 撞人判定（走廊门禁：双方都在走廊地面 + 同层 + 有视线 + **玩家主动** + 相对速度够大）
      if (this._impactCd <= 0 && pDist < PLAYER_R + PED_RADIUS + 0.06) {
        // U12：相对接近速度 = (灰影速度 - 玩家速度) 在"灰影→玩家"方向上的投影
        const ux = pDist > 1e-4 ? pdx / pDist : 1, uz = pDist > 1e-4 ? pdz / pDist : 0;
        const pedVx = ped.dir * ped.speed;
        const closing = pedVx * ux - (p.vel.x * ux + p.vel.z * uz);
        const gateArgs = {
          player: p, ped, dist: pDist, playerSpeed: pSpeed,
          playerActualSpeed: this._actualSpeed, closingSpeed: closing,
        };
        // 视线门禁：中间有任何 solid 墙/门/柱子都不算撞（"没看见人影也被撞"的修复）
        const blocked = this._losBlocked(p, ped);
        const gate2 = canImpact({ ...gateArgs, blocked });
        if (gate2.ok) {
          this._impactCd = 2.5;
          this.stats.impacts++;
          const anchor = { x: ped.x, y: ped.feetY + ped.height * 0.92, z: ped.z };
          this.lastImpact = { at: performance.now(), ped: i, anchor };
          if (this.onImpact) this.onImpact({ anchor, ped, index: i });
        } else {
          this.lastImpactBlocked = { reason: gate2.reason, at: performance.now() };
        }
      }

      // ---- 撞身后的"穿身而过"：不再和玩家做任何碰撞（不惩罚）

      // ---- 掉头：墙 / 断桥
      ped.turnCd = Math.max(0, ped.turnCd - dt);
      if (ped.turnCd <= 0 && this._blockedAhead(ped.x, ped.z, ped.feetY, ped.dir)) {
        ped.dir *= -1;
        ped.turnCd = 0.6;
      }
      // ---- 换层 / 走远 → 淡出
      if (Math.abs(ped.x - p.pos.x) > DESPAWN || Math.abs(ped.feetY - feet) > 1.0 ||
          Math.abs(ped.z - p.z) > 12) {
        ped.fading = true;
        ped.fadeFrom = ped.alpha;
        ped.fadeT = 0;
        ped.fadeDur = 0.6;
      }
    }
    this.stats.peds = activeCount;
    this._writeGeometry();
  }

  /** 只推进淡出（绊倒期间用） */
  _fadeOnly(dt) {
    for (const ped of this.peds) {
      if (!ped.active) continue;
      if (!ped.fading) {
        ped.fading = true;
        ped.fadeFrom = ped.alpha;
        ped.fadeT = 0;
        ped.fadeDur = 0.25;
      }
      ped.fadeT = (ped.fadeT || 0) + dt;
      ped.alpha = ped.fadeFrom * (1 - clamp01(ped.fadeT / (ped.fadeDur || 0.25)));
      if (ped.alpha <= 0.002) { ped.active = false; ped.alpha = 0; ped.fading = false; }
    }
  }

  _writeGeometry() {
    const cam = this._camPos;
    const pos = this.mesh.geometry.attributes.position;
    const uvA = this.mesh.geometry.attributes.uv;
    const alphaA = this.mesh.geometry.attributes.aAlpha;
    const blurA = this.mesh.geometry.attributes.aBlur;
    const P = pos.array, U = uvA.array, A = alphaA.array, B = blurA.array;
    const frames = this.map.userData.frames || 4;

    for (let i = 0; i < MAX_PEDS; i++) {
      const ped = this.peds[i];
      for (let l = 0; l < LAYERS; l++) {
        const q = i * LAYERS + l;
        const v = q * 4;
        const cfg = LAYERS_CFG[l];
        if (!ped.active) {
          for (let k = 0; k < 4; k++) { A[v + k] = 0; B[(v + k) * 2] = 0; B[(v + k) * 2 + 1] = 0; }
          // 退化顶点塞到远处，避免包围盒/剔除出问题
          for (let k = 0; k < 4; k++) { P[(v + k) * 3] = 0; P[(v + k) * 3 + 1] = -999; P[(v + k) * 3 + 2] = 0; }
          continue;
        }
        const h = ped.height * cfg.h;
        const w = h * 0.62 * (cfg.w / 1.0);
        let bx = ped.x + ped.dir * cfg.off * w;
        const by = ped.feetY + cfg.yOff;
        let bz = ped.z;

        // 圆柱 billboard：水平朝向相机的 right 向量
        let tx = cam.x - bx, tz = cam.z - bz;
        const tl = Math.hypot(tx, tz) || 1;
        tx /= tl; tz /= tl;
        // 三层沿视线方向错开几毫米：depthWrite 打开后后层远、前层近，叠合顺序仍然正确
        const dOff = (l - 1) * 0.006;
        bx += tx * dOff; bz += tz * dOff;
        const rx = tz, rz = -tx;              // cross(up, toCam) 归一化后
        const hw = w * 0.5;

        // 顶点：底左/底右/顶右/顶左
        P[(v + 0) * 3] = bx - rx * hw; P[(v + 0) * 3 + 1] = by; P[(v + 0) * 3 + 2] = bz - rz * hw;
        P[(v + 1) * 3] = bx + rx * hw; P[(v + 1) * 3 + 1] = by; P[(v + 1) * 3 + 2] = bz + rz * hw;
        P[(v + 2) * 3] = bx + rx * hw; P[(v + 2) * 3 + 1] = by + h; P[(v + 2) * 3 + 2] = bz + rz * hw;
        P[(v + 3) * 3] = bx - rx * hw; P[(v + 3) * 3 + 1] = by + h; P[(v + 3) * 3 + 2] = bz - rz * hw;

        // 步态帧（只在该 quad 的帧变化时改写 UV）
        const frame = Math.floor(((ped.stride + l * 0.17) % 1) * frames) % frames;
        const u0 = frame / frames, u1 = (frame + 1) / frames;
        U[(v + 0) * 2] = u0; U[(v + 0) * 2 + 1] = 0;
        U[(v + 1) * 2] = u1; U[(v + 1) * 2 + 1] = 0;
        U[(v + 2) * 2] = u1; U[(v + 2) * 2 + 1] = 1;
        U[(v + 3) * 2] = u0; U[(v + 3) * 2 + 1] = 1;

        // 透明度：距离越远越淡（雾的观感），层权重 × 行人淡入淡出
        const dist = Math.hypot(cam.x - ped.x, cam.z - ped.z);
        const fogK = clamp01(1.12 - dist / 52);
        const a = ped.alpha * cfg.alpha * fogK;
        for (let k = 0; k < 4; k++) A[v + k] = a;

        // 模糊量：随距离增大；uv 空间里横向要除以 4 帧的总宽
        const blurM = (0.004 + 0.0009 * dist) * cfg.blur;
        const bu = Math.min(0.05, blurM / (w * frames));
        const bv = Math.min(0.08, blurM / h);
        for (let k = 0; k < 4; k++) { B[(v + k) * 2] = bu; B[(v + k) * 2 + 1] = bv; }
      }
    }
    pos.needsUpdate = true;
    uvA.needsUpdate = true;
    alphaA.needsUpdate = true;
    blurA.needsUpdate = true;
  }

  getStats() {
    return {
      count: this.stats.peds,
      spawns: this.stats.spawns,
      impacts: this.stats.impacts,
      impactCd: +this._impactCd.toFixed(2),
      peds: this.peds.filter((p) => p.active).map((p) => ({
        x: +p.x.toFixed(2), z: +p.z.toFixed(2), lane: +p.lane.toFixed(2),
        dir: p.dir, alpha: +p.alpha.toFixed(2), speed: +p.speed.toFixed(2),
        stride: +p.stride.toFixed(2), fading: !!p.fading,
      })),
    };
  }

  dispose() {
    this.scene.remove(this.mesh);
    this.mesh.geometry.dispose();
    this.mat.dispose();
    this.map.dispose();
  }
}
