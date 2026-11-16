import * as THREE from 'three';
import { CFG } from './config.js';

const _v = new THREE.Vector3();
// U13（用户 2026-11-13）：删除"抬头不能超过 ~-3°/90°"的软锁，clamp 放宽到 ±89°。
const PITCH_LIMIT = 1.5533;
// G1 转头速率（rad/s 指数趋近）：小幅度 11/s（到位 120–180ms），大幅度到 20/s（无过冲）
const ROT_RATE_SLOW = 13.5;
const ROT_RATE_FAST = 21;

function smoothNoise(t, seed = 0) {
  return (
    Math.sin(t * 0.73 + seed) * 0.5 +
    Math.sin(t * 1.31 + seed * 2.1 + 1.7) * 0.3 +
    Math.sin(t * 2.07 + seed * 0.7 + 4.2) * 0.14 +
    Math.sin(t * 4.31 + seed * 1.3 + 0.6) * 0.06
  );
}

/**
 * Heavy handheld camera walking sim rig.
 * The camera never snaps: mouse look is critically damped, and the whole rig
 * has walking bob, foot impact, breathing and drifting micro motion.
 */
export class Player {
  constructor(camera, world) {
    this.camera = camera;
    this.world = world;
    const s = CFG.spawn;
    this.pos = new THREE.Vector3(
      (s.cx + 0.5) * CFG.chunk,
      s.f * CFG.floorH,
      (s.cz + 0.5) * CFG.chunk
    );
    this.feet = this.pos.y;
    this.vel = new THREE.Vector3();
    this.vy = 0;
    this.yaw = s.yaw;
    this.pitch = s.pitch;
    this.targetYaw = s.yaw;
    this.targetPitch = s.pitch;
    this.roll = 0;
    this.bobPhase = 0;
    this.breathePhase = Math.random() * 10;
    this.stepImpulse = 0;
    this.stepImpulseVel = 0;
    this.lastStepSign = 0;
    this.walkAmount = 0;
    this.time = 0;
    this.viewFeet = this.feet;
    this.viewFeetVel = 0;
    this.frozenHandheld = false;
    this._colliders = [];
    this._colliderTick = 0;
    this.eyeHeight = CFG.eyeHeight;
    this.sens = 0.0021;
    this.dead = false;
    // ↓ 两处纯新增（默认值 = 原行为完全不变）：
    //   walkSpeedMul：narrative 的"低电量快走"乘子（×1.55），只乘在按键移动速度上，
    //                 不会让玩家松手自己走 —— "快走时被迫停下精确点手机"这件事必须还在。
    //   fallOffset  ：绊倒/直坠时让相机下沉（eye 的偏移），0 时与原来完全一致。
    this.walkSpeedMul = 1;
    this.fallOffset = 0;
    // D 抬头力反馈：gazeImpulse（rad/s 冲量，由 PhoneLayer 写）/ gazeVel（内部积分）
    this.gazeImpulse = 0;
    this.gazeVel = 0;
    // G1（用户 2026-11-14）：第一人称"演出式"运镜曲线；?camcurves=0 可回退旧手感做 A/B。
    this.camCurves = (typeof location === 'undefined') ? true
      : new URLSearchParams(location.search).get('camcurves') !== '0';
    this.phoneIn = 0;          // 0=看路, 1=看手机（呼吸变浅变慢用）
    this._debugBob = { x: 0, y: 0, roll: 0, breatheY: 0, breatheX: 0, step: 0, walk: 0 };
  }

  setPose(x, y, z, yaw, pitch) {
    this.pos.set(x, y, z);
    this.feet = y;
    this.viewFeet = y;
    this.viewFeetVel = 0;
    this.yaw = this.targetYaw = yaw;
    this.pitch = this.targetPitch = pitch;
    this.vel.set(0, 0, 0);
    this.vy = 0;
  }

  update(dt, input) {
    const dtRaw = dt; // 脚本镜头用真实时间，不受物理步长 clamp 影响
    dt = Math.min(dt, 0.05);
    this.time += dt;
    const mouse = input.consumeMouse();
    if (this.lookOverride) {
      // 台词/交互接管视角：按固定速率缓慢过渡到目标，期间完全忽略鼠标。
      // 进入和退出玩手机模式都用它，避免瞬间跳变。
      // 注意用 dtRaw：低帧率下如果用 clamp 过的 dt，镜头会慢好几倍。
      const o = this.lookOverride;
      const k = 1 - Math.exp(-(o.rate ?? 3) * Math.min(dtRaw, 0.12));
      this.yaw += (o.yaw - this.yaw) * k;
      this.pitch += (o.pitch - this.pitch) * k;
      // 目标同步到当前值：接管结束、鼠标重新接管时不会甩一下
      this.targetYaw = this.yaw;
      this.targetPitch = this.pitch;
    } else if (input.locked) {
      this.targetYaw -= mouse.x * this.sens;
      // U13（用户 2026-11-13）：删除抬头软锁/阻力，抬头低头完全自由；clamp 放宽到 ±89°。
      this.targetPitch -= mouse.y * this.sens;
      this.targetPitch = THREE.MathUtils.clamp(this.targetPitch, -PITCH_LIMIT, PITCH_LIMIT);
    }

    // 新消息的"抬头力反馈"（D）：给视线一个朝向手机的角速度冲量，
    // 之后指数衰减 —— 玩家仍然可以用鼠标抵抗/覆盖它。
    // gazeImpulse 由 PhoneLayer 在收到新任务消息时写入；默认 0 时行为与原来完全一致。
    if (!this.lookOverride) {
      if (this.gazeImpulse) {
        this.gazeVel = (this.gazeVel || 0) + this.gazeImpulse;
        this.gazeImpulse = 0;
      }
      if (this.gazeVel) {
        this.targetPitch += this.gazeVel * dt;
        this.gazeVel *= Math.exp(-6 * dt);
        if (Math.abs(this.gazeVel) < 0.02) this.gazeVel = 0;
        this.targetPitch = THREE.MathUtils.clamp(this.targetPitch, -PITCH_LIMIT, PITCH_LIMIT);
      }
    }

    // movement input
    let fwd = 0, side = 0;
    if (input.down('KeyW') || input.down('ArrowUp')) fwd += 1;
    if (input.down('KeyS') || input.down('ArrowDown')) fwd -= 1;
    if (input.down('KeyA') || input.down('ArrowLeft')) side -= 1;
    if (input.down('KeyD') || input.down('ArrowRight')) side += 1;
    const run = input.down('ShiftLeft') || input.down('ShiftRight');
    // 低头看手机时 speedScale < 1，走路会自然放慢；低电量快走用 walkSpeedMul 乘上去
    const speed = (run ? 4.35 : 2.55) * (this.speedScale ?? 1) * (this.walkSpeedMul ?? 1);
    const len = Math.hypot(fwd, side);
    if (len > 0) { fwd /= len; side /= len; }
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    // forward is -Z at yaw 0
    const wx = (-sy * fwd + cy * side) * speed;
    const wz = (-cy * fwd - sy * side) * speed;
    const accel = len > 0 ? 9.0 : 9.0;
    this.vel.x += (wx - this.vel.x) * Math.min(1, accel * dt);
    this.vel.z += (wz - this.vel.z) * Math.min(1, accel * dt);
    if (Math.abs(this.vel.x) < 0.002) this.vel.x = 0;
    if (Math.abs(this.vel.z) < 0.002) this.vel.z = 0;

    // yaw/pitch damping (handheld weight)
    // 抬头超界后缓慢回漂：松手 1~2 秒会自己滑回舒适区（"不鼓励抬头"）
    // 视角被脚本接管时不参与，否则会和过渡动画打架
    const plim = this.pitchLimit;
    if (!this.lookOverride && plim && Number.isFinite(plim.max) && this.targetPitch > plim.max) {
      this.targetPitch -= (this.targetPitch - plim.max) * Math.min(1, 1.4 * dt);
      this.targetPitch = Math.min(this.targetPitch, plim.max + 0.85);
    }

    if (this.camCurves) {
      // 演出式转头：小幅度慢一拍（到位 120–180ms），大幅度自适应提速（甩 60° ≤220ms、无过冲）
      const dYaw = this.targetYaw - this.yaw;
      const dPitch = this.targetPitch - this.pitch;
      const rateY = ROT_RATE_SLOW + (ROT_RATE_FAST - ROT_RATE_SLOW) * Math.min(1, Math.abs(dYaw) / 0.25);
      const rateP = ROT_RATE_SLOW + (ROT_RATE_FAST - ROT_RATE_SLOW) * Math.min(1, Math.abs(dPitch) / 0.25);
      this.yaw += dYaw * (1 - Math.exp(-rateY * dt));
      this.pitch += dPitch * (1 - Math.exp(-rateP * dt));
    } else {
      const rotLerp = 1 - Math.exp(-14 * dt);
      this.yaw += (this.targetYaw - this.yaw) * rotLerp;
      this.pitch += (this.targetPitch - this.pitch) * rotLerp;
    }

    this.moveWithCollision(dt);

    // ground / gravity
    const floorY = this.findFloor();
    if (floorY !== null) {
      if (this.feet < floorY - 0.01 && floorY - this.feet < 0.62) {
        // stepped up
        this.feet = floorY;
        this.vy = 0;
      } else if (this.feet <= floorY + 0.02) {
        this.feet = floorY;
        this.vy = 0;
      }
    }
    this.vy -= 9.8 * dt;
    this.feet += this.vy * dt;
    if (floorY !== null && this.feet < floorY) {
      this.feet = floorY;
      this.vy = 0;
    }
    this.pos.y = this.feet;

    // Stair smoothing: physics snaps to each 17.5 cm tread; the eye follows on a
    // critically damped spring so staircases feel like gliding instead of juddering.
    const diff = this.feet - this.viewFeet;
    if (Math.abs(diff) > 0.7) {
      // teleport / floor change — no catch-up animation
      this.viewFeet = this.feet;
      this.viewFeetVel = 0;
    } else {
      this.viewFeetVel += (diff * 140 - this.viewFeetVel * 23.8) * dt;
      this.viewFeet += this.viewFeetVel * dt;
    }

    this.updateCamera(dt);
  }

  moveWithCollision(dt) {
    const r = 0.33;
    if ((this._colliderTick++ & 1) === 0) {
      this._colliders = this.world.collidersNear(this.pos.x, this.feet + 1.0, this.pos.z);
    }
    const solids = this._colliders;
    const yLow = this.feet + 0.30, yHigh = this.feet + 1.55;

    const testX = (x, z, feet) => {
      for (let i = 0; i < solids.length; i++) {
        const c = solids[i];
        if (!c.solid) continue;
        if (c.maxY < feet + (c.maxY - c.minY < 0.35 ? 0.02 : 0.3) ) continue;
        if (c.minY > yHigh) continue;
        // skip low obstacles that can be stepped over
        const topAbove = c.maxY - feet;
        if (topAbove <= 0.36 && c.maxY - c.minY < 0.8) continue;
        if (x + r <= c.minX || x - r >= c.maxX) continue;
        if (z + r <= c.minZ || z - r >= c.maxZ) continue;
        return true;
      }
      return false;
    };

    let nx = this.pos.x + this.vel.x * dt;
    if (testX(nx, this.pos.z, this.feet)) {
      // try smaller step
      nx = this.pos.x;
      this.vel.x = 0;
    }
    let nz = this.pos.z + this.vel.z * dt;
    if (testX(nx, nz, this.feet)) {
      nz = this.pos.z;
      this.vel.z = 0;
    }
    // also prevent moving into a floor that is too tall to step onto
    const aheadFloor = this.findFloorAt(nx, nz, this.feet + 0.4);
    if (aheadFloor !== null && aheadFloor > this.feet + 0.52) {
      // blocked by a high floor edge (stair riser too tall / ledge)
      nx = this.pos.x; nz = this.pos.z;
      this.vel.x = 0; this.vel.z = 0;
    }
    this.pos.x = nx;
    this.pos.z = nz;
  }

  findFloorAt(x, z, fromY) {
    const r = 0.24;
    let best = null;
    for (let i = 0; i < this._colliders.length; i++) {
      const c = this._colliders[i];
      if (!c.walk) continue;
      if (c.maxX < x - r || c.minX > x + r) continue;
      if (c.maxZ < z - r || c.minZ > z + r) continue;
      const top = c.maxY;
      if (top > fromY + 0.61) continue;
      if (top < fromY - 3.2) continue;
      if (best === null || top > best) best = top;
    }
    return best;
  }

  findFloor() {
    return this.findFloorAt(this.pos.x, this.pos.z, this.feet + 0.05);
  }

  updateCamera(dt) {
    const speed2 = Math.hypot(this.vel.x, this.vel.z);
    // 起步/停止的振幅缓入缓出：slow-in（0.3s 到 80%）/ fast-out（0.4s 归零）。
    // 低速死区让"停下"时 bob 不拖尾巴。
    const wantWalk = this.camCurves
      ? Math.max(0, Math.min(1, (speed2 - 0.70) / 1.4))
      : Math.min(1, speed2 / 2.4);
    const kRamp = wantWalk > this.walkAmount ? 9.0 : 20.0;
    this.walkAmount += (wantWalk - this.walkAmount) * Math.min(1, dt * kRamp);
    this.walkAmount = Math.max(0, Math.min(1, this.walkAmount));
    const w = this.walkAmount;

    let bobY, bobX, bobRoll;
    if (this.camCurves) {
      // 8 字形步态：上下 1.9Hz、左右 0.95Hz（半频、相位错开 90°）、roll 0.95Hz
      const run = speed2 > 3.2 ? 1.35 : 1.0;
      const stepHz = 1.9 * Math.max(0.6, Math.min(1.5, speed2 / 2.55)) * run;
      this.bobPhase += dt * Math.PI * 2 * stepHz * (w > 0.015 ? 1 : 0);
      const amp = (run > 1 ? 1.4 : 1.0) * w;
      bobY = Math.sin(this.bobPhase) * 0.012 * amp;          // 上下 1.2cm
      bobX = Math.cos(this.bobPhase * 0.5) * 0.006 * amp;    // 左右 0.6cm @ 半频
      bobRoll = Math.sin(this.bobPhase * 0.5) * 0.0052 * amp; // roll ≈0.3°
    } else {
      this.bobPhase += dt * (5.4 + speed2 * 0.8) * (w > 0.02 ? 1 : 0.0);
      bobY = Math.sin(this.bobPhase * 2) * 0.021 * w;
      bobX = Math.cos(this.bobPhase) * 0.016 * w;
      bobRoll = Math.sin(this.bobPhase) * 0.006 * w;
    }

    // 呼吸：吸气略快、呼气略慢（不对称），看手机时变浅变慢（振幅 ≤ 平时 50%）
    const phoneIn = Math.max(0, Math.min(1, this.phoneIn || 0));
    let breatheY, breatheX;
    if (this.camCurves) {
      const baseW = 2 * Math.PI / 5.5;              // 5.5s 一个呼吸
      const inhaling = Math.sin(this.breathePhase) > 0; // 上升段 = 吸气，走得更快
      this.breathePhase += dt * baseW * (inhaling ? 1.35 : 0.85) * (1 - 0.25 * phoneIn);
      const ampB = 0.006 * (1 - 0.55 * phoneIn);    // 看手机时 45%
      breatheY = (0.5 - 0.5 * Math.cos(this.breathePhase)) * ampB;
      breatheX = Math.sin(this.breathePhase * 0.63 + 1.1) * 0.004 * (1 - 0.45 * phoneIn);
    } else {
      this.breathePhase += dt * 0.55;
      breatheY = Math.sin(this.breathePhase) * 0.006;
      breatheX = Math.sin(this.breathePhase * 0.63 + 1.1) * 0.004;
    }

    let nYaw = 0, nPitch = 0, nRoll = 0, nX = 0, nY = 0;
    if (!this.frozenHandheld) {
      const t = this.time;
      const amp = 1 + w * 0.6;
      nYaw = (smoothNoise(t * 0.31, 1.7) * 0.0021 + smoothNoise(t * 1.7, 4.2) * 0.0006) * amp;
      nPitch = (smoothNoise(t * 0.27, 3.1) * 0.0018 + smoothNoise(t * 1.9, 2.2) * 0.0005) * amp;
      nRoll = (smoothNoise(t * 0.21, 5.3) * 0.0025 + Math.sin(this.breathePhase * 0.8) * 0.0012) * amp;
      nX = smoothNoise(t * 0.37, 7.1) * 0.006 * amp;
      nY = smoothNoise(t * 0.29, 8.3) * 0.005 * amp;
    }

    const lean = THREE.MathUtils.clamp(-(this.vel.x * Math.cos(this.yaw) - this.vel.z * Math.sin(this.yaw)) * 0.006, -0.02, 0.02);
    this.roll += (bobRoll + lean - this.roll) * Math.min(1, dt * 8);

    this._debugBob = { x: bobX, y: bobY, roll: bobRoll, breatheY, breatheX, step: this.stepImpulse, walk: w };
    const eye = this.eyeHeight + bobY + breatheY + this.stepImpulse + nY + (this.fallOffset || 0);
    const camX = this.pos.x + bobX + breatheX + nX;
    this.camera.position.set(camX, this.viewFeet + eye, this.pos.z);
    this.camera.rotation.set(this.pitch + nPitch, this.yaw + nYaw, this.roll + nRoll);
  }
}
