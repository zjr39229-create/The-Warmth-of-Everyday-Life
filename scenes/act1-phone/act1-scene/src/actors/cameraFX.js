// 撞击镜头语言（撞人 / 绊倒第一段共用）
//
// 【2026-11-12 用户美术指令后】从"弹性回摆"改成**短促的沉**：
//   · 所有通道都是「快速起 + 单向衰减」，没有正弦回弹、没有 overshoot（去游戏感）
//   · 幅度收敛（roll ≈3°、眼高下沉 ≈4cm），时长缩短到 ~0.9s
//   · 手机晃动同样只做单次推挤后衰减，不来回摆
//   ① 相机：侧倾 roll + 低头 pitch + 眼高短促下沉
//   ② 手机：pivot 的视空间位移 + 侧倾（相机转它不跟着转，必须单独作用在 pivot 上）
//   ③ 后期景深：焦点从手机拉到走廊（"重新明显对焦"），再缓慢收回
//   ④ 运动模糊 / maxCoc 的瞬时抬升
//
// trip 复用：TripDirector 直接采样 impactSample(t, 1.7) 叠加进坠落路径（强度更大）。
import { clamp01, sampleKeys } from './util.js';

/** 撞击包络：t 秒后的各通道偏移量（与帧率无关的纯函数，便于测试与复用） */
export function impactSample(t, I = 1) {
  // 起振（快）+ 单向衰减（无相位、无回弹）
  const rise = 1 - Math.exp(-t / 0.05);
  const decay = Math.exp(-t / 0.42);
  const env = rise * decay;
  const roll = -0.085 * I * env;
  const pitch = -0.055 * I * env;
  const yaw = -0.018 * I * env;
  const eyeDrop = -0.042 * I * (1 - Math.exp(-t / 0.07)) * Math.exp(-t / 0.55);
  const sideX = 0.016 * I * env;
  // 手机：单次推挤后衰减（不再是正弦晃动）
  const pd = 1 - Math.exp(-t / 0.045);
  const pdecay = Math.exp(-t / 0.38);
  const phoneDx = 0.022 * I * pd * pdecay;
  const phoneDy = -0.016 * I * pd * Math.exp(-t / 0.42);
  const phoneDz = 0.008 * I * pd * pdecay;
  const phoneRotZ = -0.035 * I * pd * pdecay;
  const phoneRotX = -0.020 * I * pd * Math.exp(-t / 0.40);
  // 景深：快速拉焦 + 缓慢收回
  const focusPull = (1 - Math.exp(-t / 0.05)) * Math.exp(-t / 0.5);
  const strengthMul = 1 + 0.7 * I * Math.exp(-t / 0.30);
  const cocMul = 1 + 0.9 * I * Math.exp(-t / 0.22);
  const motionAdd = 0.35 * I * Math.exp(-t / 0.15);
  return {
    roll, pitch, yaw, eyeDrop, sideX,
    phone: { dx: phoneDx, dy: phoneDy, dz: phoneDz, rotZ: phoneRotZ, rotX: phoneRotX },
    focusPull: clamp01(focusPull),
    strengthMul, cocMul, motionAdd,
  };
}

/** 撞击时的拉焦目标（米）。手机 0.22m → 3.0m，走廊/灰影瞬间变清晰 */
export const FOCUS_PULL_TARGET = 3.0;

export class CameraFX {
  constructor() {
    this.I = 0;
    this.t = -1;
    this.dur = 0;
    this.last = null;
    this.onDone = null;
  }

  get active() {
    return this.t >= 0;
  }

  /** 绊倒运镜接管时清掉残留的撞击偏移，避免和坠落路径叠加 */
  reset() {
    this.t = -1;
    this.I = 0;
    this.last = null;
  }

  /** 触发一次撞击。intensity：1=撞人，1.7=绊倒第一段 */
  impact({ intensity = 1, duration = 0 } = {}) {
    this.I = intensity;
    this.t = 0;
    // 短促：撞人 ~0.9s，绊倒第一段 ~1.0s（原来是 1.1/1.24s）
    this.dur = duration > 0 ? duration : 0.75 + 0.15 * intensity;
    this.last = null;
    return this;
  }

  /**
   * 应用偏移。必须在 main tick 的 DOF 赋值之后、post.render 之前调用。
   * @param {{camera:object, phone?:object, post?:object}} deps
   */
  update(dt, { camera, phone, post } = {}) {
    if (this.t < 0) return null;
    this.t += Math.min(dt, 0.1);
    const t = this.t;
    const s = impactSample(t, this.I);
    // 末段收窗：包络归零后相机不会在 fx 停用时"啪"地弹回原位（>1° 的残差会看得见）
    const tail = 1 - clamp01((t - this.dur * 0.72) / (this.dur * 0.28));
    const win = tail * tail * (3 - 2 * tail);
    s.roll *= win; s.pitch *= win; s.yaw *= win; s.eyeDrop *= win; s.sideX *= win;
    s.phone.dx *= win; s.phone.dy *= win; s.phone.dz *= win;
    s.phone.rotZ *= win; s.phone.rotX *= win;
    s.focusPull *= win;
    this.last = s;

    // ① 相机（player.update 每帧会重写 camera，所以这里只管叠加，不会漂移）
    if (camera) {
      camera.position.y += s.eyeDrop;
      camera.position.x += s.sideX;
      camera.rotation.z += s.roll;
      camera.rotation.x += s.pitch;
      camera.rotation.y += s.yaw;
    }

    // ② 手机：pivot 是视空间里的真实节点，screenUI 每帧会跟着它算单应矩阵
    if (phone && phone.pivot) {
      phone.pivot.position.x += s.phone.dx;
      phone.pivot.position.y += s.phone.dy;
      phone.pivot.position.z += s.phone.dz;
      phone.pivot.rotation.z += s.phone.rotZ;
      phone.pivot.rotation.x += s.phone.rotX;
    }

    // ③ 后期景深：焦点拉走再回摆（main 已经写好基础值，这里在其上做偏移）
    if (post && post.dof) {
      const dof = post.dof;
      const base = dof.focusDistance;
      dof.focusDistance = base + (FOCUS_PULL_TARGET - base) * s.focusPull;
      dof.strength *= s.strengthMul;
      dof.maxCoc *= s.cocMul;
      dof.motionBlur = Math.min(1, (dof.motionBlur || 0) + s.motionAdd);
    }

    if (t >= this.dur) {
      this.t = -1;
      if (this.onDone) this.onDone();
    }
    return s;
  }

  get progress() {
    return this.t < 0 ? 1 : clamp01(this.t / (this.dur || 1));
  }
}

export { sampleKeys };
