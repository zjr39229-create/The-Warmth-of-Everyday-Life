import * as THREE from 'three';
import { CFG } from './config.js';

const _v = new THREE.Vector3();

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
      // 抬头超过舒适区后，继续往上推的灵敏度大幅下降（阻力），往回压不受影响。
      // 低头永远 1.0，完全自由。
      let gain = 1;
      const pl = this.pitchLimit;
      if (pl && Number.isFinite(pl.max) && this.targetPitch > pl.max && mouse.y < 0) gain = 0.28;
      this.targetPitch -= mouse.y * this.sens * gain;
      this.targetPitch = THREE.MathUtils.clamp(this.targetPitch, -1.47, 1.47);
    }

    // movement input
    let fwd = 0, side = 0;
    if (input.down('KeyW') || input.down('ArrowUp')) fwd += 1;
    if (input.down('KeyS') || input.down('ArrowDown')) fwd -= 1;
    if (input.down('KeyA') || input.down('ArrowLeft')) side -= 1;
    if (input.down('KeyD') || input.down('ArrowRight')) side += 1;
    const run = input.down('ShiftLeft') || input.down('ShiftRight');
    // 低头看手机时 speedScale < 1，走路会自然放慢
    const speed = (run ? 4.35 : 2.55) * (this.speedScale ?? 1);
    const len = Math.hypot(fwd, side);
    if (len > 0) { fwd /= len; side /= len; }
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    // forward is -Z at yaw 0
    const wx = (-sy * fwd + cy * side) * speed;
    const wz = (-cy * fwd - sy * side) * speed;
    const accel = len > 0 ? 9.0 : 7.0;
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

    const rotLerp = 1 - Math.exp(-14 * dt);
    this.yaw += (this.targetYaw - this.yaw) * rotLerp;
    this.pitch += (this.targetPitch - this.pitch) * rotLerp;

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
    this.walkAmount += (Math.min(1, speed2 / 2.4) - this.walkAmount) * Math.min(1, dt * 5);
    const w = this.walkAmount;
    this.bobPhase += dt * (5.4 + speed2 * 0.8) * (w > 0.02 ? 1 : 0.0);
    this.breathePhase += dt * 0.55;

    // footstep impulse detector: two impacts per bob cycle
    const s = Math.sin(this.bobPhase);
    if (Math.sign(s) !== this.lastStepSign && w > 0.08) {
      this.stepImpulseVel -= 0.055 * w;
    }
    this.lastStepSign = Math.sign(s);
    const k = 46, c = 9.5;
    this.stepImpulseVel += (-this.stepImpulse * k - this.stepImpulseVel * c) * dt;
    this.stepImpulse += this.stepImpulseVel * dt;

    const bobY = Math.sin(this.bobPhase * 2) * 0.021 * w;
    const bobX = Math.cos(this.bobPhase) * 0.016 * w;
    const bobRoll = Math.sin(this.bobPhase) * 0.006 * w;
    const breatheY = Math.sin(this.breathePhase) * 0.006;
    const breatheX = Math.sin(this.breathePhase * 0.63 + 1.1) * 0.004;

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

    const eye = this.eyeHeight + bobY + breatheY + this.stepImpulse + nY;
    const camX = this.pos.x + bobX + breatheX + nX;
    this.camera.position.set(camX, this.viewFeet + eye, this.pos.z);
    this.camera.rotation.set(this.pitch + nPitch, this.yaw + nYaw, this.roll + nRoll);
  }
}
