import { Euler, Quaternion, Vector3 } from 'three';
import { clamp, lerp, smoothstep } from '../core/math.js';

const UP = new Vector3(0, 1, 0);
const SCREEN_NORMAL = new Vector3(0, 0, 1);
const SHOULDER = new Vector3(0.17, -0.205, 0.045);
const ELBOW_POLE = new Vector3(0.83, -0.52, 0.20);
const GRIP_TO_WRIST = new Vector3(0.009, -0.057, -0.020);
const UPPER_ARM = 0.285;
const FOREARM = 0.245;
const REACH_MIN = UPPER_ARM - FOREARM + 0.02;
const REACH_MAX = UPPER_ARM + FOREARM - 0.012;
const REACH_BLEND = 0.025;
const REST_ROTATION = new Quaternion().setFromEuler(new Euler(-0.67, -0.13, 0.048, 'YXZ'));

export class PhoneGrip {
  constructor() {
    this.position = new Vector3();
    this.rotation = new Quaternion();
    this.bodyRotation = new Quaternion();
    this.wrist = new Vector3();
    this.elbow = new Vector3();
    this.velocity = new Vector3();
    this._rest = new Vector3();
    this._reading = new Vector3();
    this._direction = new Vector3();
    this._pole = new Vector3();
    this._forearm = new Vector3();
    this._sway = new Vector3();
    this._lastWorld = new Vector3();
    this._world = new Vector3();
    this._aim = new Quaternion();
    this._readRotation = new Quaternion();
    this._readTilt = new Quaternion();
    this._arc = new Quaternion();
    this._partial = new Quaternion();
    this._twist = new Quaternion();
    this._euler = new Euler(0, 0, 0, 'YXZ');
    this.revision = -1;
  }

  update(body, amount, stairs, dt, shake) {
    const read = smoothstep(0.50, 0.94, amount);
    const aimYaw = body.headYaw - body.torsoYaw;
    const headYaw = Math.atan2(Math.sin(aimYaw), Math.cos(aimYaw));
    this.bodyRotation.setFromAxisAngle(UP, body.torsoYaw);
    this._aim.setFromEuler(this._euler.set(body.headPitch, headYaw, 0));
    this._readTilt.setFromEuler(this._euler.set(-0.095, -0.045 - 0.13 * stairs, 0.028 - 0.04 * stairs));
    this._readRotation.multiplyQuaternions(this._aim, this._readTilt);

    this._rest.copy(GRIP_TO_WRIST).applyQuaternion(REST_ROTATION)
      .add(this._direction.set(0.058 + 0.012 * stairs, -0.269, -0.415)).sub(SHOULDER);
    this._reading.copy(GRIP_TO_WRIST).applyQuaternion(this._readTilt)
      .add(this._direction.set(0.012 + 0.012 * stairs, -0.013, -0.181)).applyQuaternion(this._aim);
    this._twist.copy(this.bodyRotation).invert();
    this._reading.add(this._direction.copy(body.eyeShift).applyQuaternion(this._twist)).sub(SHOULDER);
    const reach = lerp(this._rest.length(), this._reading.length(), amount);
    this._rest.normalize();
    this._reading.normalize();
    this._arc.setFromUnitVectors(this._rest, this._reading);
    this._partial.identity().slerp(this._arc, amount);
    this.wrist.copy(this._rest).applyQuaternion(this._partial).multiplyScalar(reach).add(SHOULDER);

    this._sway.copy(body.wristSway).applyQuaternion(this._twist);
    this.wrist.addScaledVector(this._sway, lerp(0.70, 0.15, read));
    this.wrist.x += shake.x;
    this.wrist.y += shake.y;
    this._solveElbow();

    this.rotation.copy(REST_ROTATION).slerp(this._readRotation, read);
    const forearmRoll = clamp(this._forearm.x * 0.22 + body.roll * 0.90, -0.20, 0.20);
    this.rotation.multiply(this._twist.setFromAxisAngle(SCREEN_NORMAL,
      lerp(forearmRoll, forearmRoll * 0.10, read) + shake.roll));
    this.position.copy(GRIP_TO_WRIST).applyQuaternion(this.rotation).negate().add(this.wrist);

    this._world.copy(this.position).applyQuaternion(this.bodyRotation).add(body.origin);
    if (body.revision !== this.revision) this.velocity.set(0, 0, 0);
    else if (dt > 0) this.velocity.lerp(this._sway.copy(this._world).sub(this._lastWorld).multiplyScalar(1 / dt),
      -Math.expm1(-22 * dt));
    this.revision = body.revision;
    this._lastWorld.copy(this._world);
    return this;
  }

  _solveElbow() {
    this._direction.copy(this.wrist).sub(SHOULDER);
    const requested = this._direction.length();
    let distance = requested;
    if (requested > REACH_MAX - REACH_BLEND) {
      distance = REACH_MAX - REACH_BLEND * Math.exp((REACH_MAX - REACH_BLEND - requested) / REACH_BLEND);
    } else if (requested < REACH_MIN + REACH_BLEND) {
      distance = REACH_MIN + REACH_BLEND * Math.exp((requested - REACH_MIN - REACH_BLEND) / REACH_BLEND);
    }
    if (requested > 1e-8) this._direction.divideScalar(requested);
    else this._direction.set(0, -1, 0);
    this.wrist.copy(SHOULDER).addScaledVector(this._direction, distance);
    const along = (UPPER_ARM ** 2 - FOREARM ** 2 + distance ** 2) / (2 * distance);
    const altitude = Math.sqrt(Math.max(0, UPPER_ARM ** 2 - along ** 2));
    this._pole.copy(ELBOW_POLE).addScaledVector(this._direction, -ELBOW_POLE.dot(this._direction));
    if (this._pole.lengthSq() < 1e-6) this._pole.crossVectors(this._direction, UP);
    this.elbow.copy(SHOULDER).addScaledVector(this._direction, along).addScaledVector(this._pole.normalize(), altitude);
    this._forearm.copy(this.wrist).sub(this.elbow).normalize();
  }
}
