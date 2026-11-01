import * as THREE from 'three';

const UP = new THREE.Vector3(0, 1, 0);

// Fixed, hand-authored camera stations. Every move is a restrained curved dolly
// between these compositions; the curve values are deliberately small so arrow
// keys feel like a steady crane move rather than a whip pan.
const POSES = {
  front:  { pos: [0.0, 0.0, 0.001],  target: [0.0, 0.0, -24.0],  fov: 44.0, roll: 0.0 },
  flavor: { pos: [-2.0, 1.05, 3.4], target: [-6.2, -0.5, -26.0], fov: 46.0, roll: -1.7 },
  sound:  { pos: [2.0, 1.0, 3.4],  target: [6.2, -0.4, -26.0],  fov: 45.0, roll: 1.7 },
  light:  { pos: [0.5, 0.7, -4.0], target: [-0.3, 1.6, -30.0], fov: 56.0, roll: 0.9 },
  lane:   { pos: [0.9, 1.5, 9.0],  target: [-1.5, -0.7, -26.0], fov: 38.0, roll: -0.8 },
  dive:   { pos: [0.2, 0.75, -19.0], target: [0.0, 1.2, -46.0], fov: 76.0, roll: 0.0 },
  arrive: { pos: [0.0, 0.35, 2.8],   target: [0.0, 0.1, -24.0],  fov: 73.0, roll: 0.0 },
};

const POSES_MOBILE = {
  front:  { pos: [0.0, 0.0, 0.001], target: [0.0, 0.0, -24.0], fov: 58.0, roll: 0.0 },
  flavor: { pos: [0.0, 1.4, 7.4],  target: [-1.2, -4.2, -26.0], fov: 54.0, roll: -0.8 },
  sound:  { pos: [0.0, 1.4, 7.4],  target: [1.2, -4.2, -26.0],  fov: 54.0, roll: 0.8 },
  light:  { pos: [0.0, 0.55, -3.0], target: [0.0, 1.0, -30.0],  fov: 66.0, roll: 0.0 },
  lane:   { pos: [0.0, 1.3, 10.5],  target: [0.0, -0.4, -26.0],  fov: 46.0, roll: 0.0 },
  dive:   { pos: [0.0, 0.7, -16.0], target: [0.0, 1.2, -44.0],  fov: 72.0, roll: 0.0 },
  arrive: { pos: [0.0, 0.3, 3.2],   target: [0.0, 0.1, -24.0],  fov: 72.0, roll: 0.0 },
};

const CURVE = {
  front:  [0.05, -0.1, 0.0],
  flavor: [-0.55, 0.38, 0.24],
  sound:  [0.55, 0.34, 0.24],
  light:  [0.5, 0.18, -0.32],
  lane:   [-0.38, 0.18, 0.42],
  dive:   [0.25, 0.08, -0.3],
  arrive: [0.0, 0.0, 0.0],
};

const easeInOut = (t) => -(Math.cos(Math.PI * t) - 1) / 2;
const easeOut = (t) => 1 - Math.pow(1 - t, 3);

function vec(p) { return new THREE.Vector3(p[0], p[1], p[2]); }

function poseQuat(pose) {
  const m = new THREE.Matrix4().lookAt(vec(pose.pos), vec(pose.target), UP);
  const q = new THREE.Quaternion().setFromRotationMatrix(m);
  if (pose.roll) {
    q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), THREE.MathUtils.degToRad(pose.roll)));
  }
  return q;
}

export class CameraRig {
  constructor(camera) {
    this.camera = camera;
    this.time = 0;
    this.poseName = 'front';
    this.anim = null;
    this.fov = camera.fov;
    this.restPos = new THREE.Vector3();
    this.restLook = new THREE.Vector3();
    this.restRoll = 0;
    this.currentRoll = 0;
    this.idle = false;
    this.tmpLook = new THREE.Vector3();
    this.mobile = window.innerWidth < 760;
    this.dragging = false;
    this.dragBasePos = new THREE.Vector3();
    this.dragBaseQuat = new THREE.Quaternion();
    this.dragBaseFov = 44;
    this.parallax = new THREE.Vector2();
    this.parallaxTarget = new THREE.Vector2();
    this.parallaxGain = 1;
    this.setImmediate('front');
  }

  setMobile(v) {
    this.mobile = !!v;
  }

  _pose(name) {
    if (this.mobile && POSES_MOBILE[name]) return POSES_MOBILE[name];
    return POSES[name] || POSES.front;
  }

  _applyPose(pose, name = '') {
    this.poseName = name;
    this.camera.position.copy(vec(pose.pos));
    this.camera.lookAt(vec(pose.target));
    if (pose.roll) this.camera.rotateZ(THREE.MathUtils.degToRad(pose.roll));
    this.camera.fov = pose.fov;
    this.camera.updateProjectionMatrix();
    this.restPos.copy(this.camera.position);
    this.restLook.copy(vec(pose.target));
    this.restRoll = THREE.MathUtils.degToRad(pose.roll);
    this.currentRoll = this.restRoll;
    this.fov = pose.fov;
    this.idle = !!name && name !== 'front' && name !== 'flight';
    this.dragging = false;
  }

  setImmediate(name) {
    this.anim = null;
    this._applyPose(this._pose(name), name);
  }

  animateTo(name, opts = {}) {
    return this.animateToPose(this._pose(name), { ...opts, name });
  }

  animateToPose(pose, {
    duration = 1.7,
    curve = 1.0,
    easing = easeInOut,
    name = 'flight',
    curveOffset = null,
  } = {}) {
    const startPos = this.camera.position.clone();
    this.camera.getWorldDirection(this.tmpLook);
    const startLook = startPos.clone().addScaledVector(this.tmpLook, 24);
    const dir = vec(pose.pos).sub(startPos);
    const c = curveOffset || CURVE[name] || [0, 0, 0];
    const bend = Math.min(Math.max(dir.length(), 0.4), 5.2) * 0.34 * curve;
    const p1 = startPos.clone().addScaledVector(dir, 0.28)
      .add(new THREE.Vector3(c[0] * bend, c[1] * bend, c[2] * bend));
    const p2 = startPos.clone().addScaledVector(dir, 0.74)
      .add(new THREE.Vector3(c[0] * bend * 0.5, c[1] * bend * 0.55, c[2] * bend * 0.5));

    this.anim = {
      elapsed: 0,
      duration,
      easing,
      p0: startPos,
      p1,
      p2,
      p3: vec(pose.pos),
      look0: startLook,
      look1: vec(pose.target),
      f0: this.camera.fov,
      f1: pose.fov,
      roll0: this.currentRoll,
      roll1: THREE.MathUtils.degToRad(pose.roll),
      pose,
      name,
      resolve: null,
    };
    this.poseName = name;
    this.idle = false;
    this.dragging = false;
    return new Promise((resolve) => { this.anim.resolve = resolve; });
  }

  stop() {
    if (this.anim) {
      const resolve = this.anim.resolve;
      this.anim = null;
      if (resolve) resolve();
    }
    this.idle = false;
  }

  freeze() {
    this.stop();
    this.restPos.copy(this.camera.position);
    this.camera.getWorldDirection(this.tmpLook);
    this.restLook.copy(this.camera.position).addScaledVector(this.tmpLook, 24);
    this.restRoll = 0;
    this.fov = this.camera.fov;
  }

  beginDrag() {
    this.stop();
    this.dragging = true;
    this.dragBasePos.copy(this.camera.position);
    this.dragBaseQuat.copy(this.camera.quaternion);
    this.dragBaseFov = this.camera.fov;
  }

  dragTo(dx, dy) {
    if (!this.dragging) return;
    const nx = THREE.MathUtils.clamp(dx / 640, -1, 1);
    const ny = THREE.MathUtils.clamp(dy / 520, -1, 1);
    const yaw = -nx * 0.105;
    const pitch = -ny * 0.072;
    const roll = -nx * 0.018;

    this.camera.position.copy(this.dragBasePos);
    this.camera.position.x += nx * 0.3;
    this.camera.position.y -= ny * 0.2;
    const q = this.dragBaseQuat.clone();
    q.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, roll, 'YXZ')));
    this.camera.quaternion.copy(q);
    this.currentRoll = roll;
    this.camera.fov = this.dragBaseFov + Math.min(1.6, Math.abs(nx) * 1.4);
    this.camera.updateProjectionMatrix();
    this.fov = this.camera.fov;
    this.idle = false;
  }

  endDrag() {
    this.dragging = false;
  }

  setParallax(x, y) {
    if (this.dragging) {
      this.parallaxTarget.set(0, 0);
      return;
    }
    this.parallaxTarget.set(
      THREE.MathUtils.clamp(x, -1, 1),
      THREE.MathUtils.clamp(y, -1, 1),
    );
  }

  setParallaxGain(v) {
    this.parallaxGain = v;
  }

  cubic(t) {
    const u = 1 - t;
    return new THREE.Vector3()
      .addScaledVector(this.anim.p0, u * u * u)
      .addScaledVector(this.anim.p1, 3 * u * u * t)
      .addScaledVector(this.anim.p2, 3 * u * t * t)
      .addScaledVector(this.anim.p3, t * t * t);
  }

  update(dt, time) {
    this.time = time;
    const cam = this.camera;
    const smooth = 1 - Math.exp(-dt * 5.5);
    this.parallax.lerp(this.parallaxTarget, smooth);

    if (this.anim) {
      const a = this.anim;
      a.elapsed += dt;
      const raw = Math.min(a.elapsed / a.duration, 1);
      const e = a.easing(raw);
      cam.position.copy(this.cubic(e));

      const wobble = Math.sin(Math.PI * e) * 0.016;
      cam.position.x += wobble * Math.sin(this.time * 1.1);
      cam.position.y += wobble * 0.55 * Math.cos(this.time * 0.9);

      this.tmpLook.lerpVectors(a.look0, a.look1, easeOut(raw));
      cam.lookAt(this.tmpLook);
      const roll = THREE.MathUtils.lerp(a.roll0, a.roll1, e) + Math.sin(Math.PI * e) * 0.005;
      cam.rotateZ(roll);
      this.currentRoll = roll;

      cam.fov = THREE.MathUtils.lerp(a.f0, a.f1, e) + Math.sin(Math.PI * e) * 0.9;
      cam.updateProjectionMatrix();
      this.fov = cam.fov;

      if (raw >= 1) {
        const resolve = a.resolve;
        const pose = a.pose;
        const name = a.name;
        this.anim = null;
        this._applyPose(pose, name);
        if (resolve) resolve();
      }
    } else if (this.idle && !this.dragging) {
      const t = this.time;
      cam.position.copy(this.restPos);
      cam.position.x += Math.sin(t * 0.17) * 0.022;
      cam.position.y += Math.cos(t * 0.13) * 0.016;
      cam.lookAt(this.tmpLook.copy(this.restLook).add(new THREE.Vector3(
        Math.sin(t * 0.11) * 0.045,
        Math.sin(t * 0.09) * 0.028,
        0,
      )));
      const roll = this.restRoll + Math.sin(t * 0.07) * 0.002;
      cam.rotateZ(roll);
      this.currentRoll = roll;
      cam.fov = this.fov + Math.sin(t * 0.21) * 0.07;
      cam.updateProjectionMatrix();
    } else if (!this.dragging) {
      // reset to the fixed station every frame before parallax is applied;
      // otherwise a pointer offset would accumulate frame after frame
      cam.position.copy(this.restPos);
      cam.lookAt(this.restLook);
      if (this.restRoll) cam.rotateZ(this.restRoll);
      this.currentRoll = this.restRoll;
      cam.fov = this.fov;
      cam.updateProjectionMatrix();
    }

    // pointer parallax: a few centimetres of camera translation and a fraction
    // of a degree of rotation — enough to feel the window as a glass lens
    if (!this.dragging && this.parallaxGain > 0.001) {
      const px = this.parallax.x * this.parallaxGain;
      const py = this.parallax.y * this.parallaxGain;
      cam.position.x += px * 0.115;
      cam.position.y -= py * 0.075;
      cam.rotateY(px * 0.0075);
      cam.rotateX(-py * 0.0045);
    }
  }

  getForward() {
    return this.camera.getWorldDirection(new THREE.Vector3());
  }
}
