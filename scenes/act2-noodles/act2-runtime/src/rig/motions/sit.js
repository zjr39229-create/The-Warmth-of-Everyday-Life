// 坐姿：凳子上一坐，腿踩地、上身微动，右手可以看手机 / 吃面。
//
// 几何约定（模型空间，x=右 y=后 z=上）：
//   props 的 at 放在「凳心 + 前方 0.28 m」处，也就是模型原点 = 脚底；
//   所以骨盆要退到 y=+hipBack（凳心），再降到 seatH（凳面 0.30 + 髋关节偏移）。
//   两条腿用 IK 钉在脚底，脚掌压平 —— 坐下之后脚仍然在原点，不会离地也不会穿过凳子。
//
// 手臂用 IK 而不是拍角度：目标写成"相对胸腔的前/侧/上偏移"，
// 这样骨盆高度、躯干前倾怎么改，手都会跟着走，不用重新调一圈角度。
import * as THREE from 'three';
import { solveLeg, solveArm } from '../ik.js';

export const SIT_DEFAULTS = {
  // ── 坐姿几何（按旧烘焙姿势实测反解：骨盆 y≈+0.35、z≈0.37，
  //     膝盖落在 (y≈-0.03, z≈0.48)，脚踝在原点附近 —— 与旧 sit 帧的侧视剖面一致）
  seatH: 0.37,        // 骨盆高度（米，凳面 0.30 + 髋关节 0.07）
  hipBack: 0.35,      // 骨盆后退量（凳心在 y=+0.28，臀面再往后一点）
  footY: 0.01,        // 踝在模型空间的前后（0 = 脚底就是模型原点）
  footOut: 0.02,      // 两脚额外外张（米）
  ankleZ: 0.10,       // 踝离地高（= 烘焙绑定值）
  reach: 0.985,
  // ── 上身
  lean: 7,            // 前倾（度）
  twist: 0,           // 躯干扭转（度，正 = 朝右转）
  breath: 1.1,        // 呼吸起伏（度）
  breathHz: 0.22,
  sway: 1.2,          // 重心缓慢左右晃（度）
  swayHz: 0.07,
  headDown: 14,       // 低头（度）
  headTurn: 0,        // 转头（度）
  // ── 右手（IK）：目标 = 胸腔 + 前/侧/上
  handFwd: 0.22,      // 前伸（米，正 = 远离胸口）
  handSide: 0.05,     // 朝身体右侧偏
  handUp: 0.10,       // 抬高
  handBend: 0.0,      // 额外肘部弯（透传给 solveArm 的 bend，暂未用）
  armReach: 0.985,
  // ── 左手：搭在腿上（IK 目标 = 膝盖上方）
  leftOnKnee: 1,      // 1 = 手搭在自己左膝上；0 = 自然下垂
  leftFwd: 0.10,
  leftUp: 0.06,
  // ── 吃面节奏（variant='eat' 时生效）
  eatPeriod: 3.6,     // 一个循环多少秒（挑面 → 送到嘴边 → 嚼）
  eatLift: 0.26,      // 手从碗抬到嘴边的高度差
  eatGulp: 6,         // 送到嘴边时低头补偿（度）
  bowlFwd: 0.20,      // 左手端的碗：在胸前多远
  bowlSide: -0.04,    // 碗偏向身体左侧
  bowlUp: 0.02,       // 碗的高度（相对胸腔）
  // ── 看手机节奏（variant='phone' 时生效）
  phoneBobHz: 0.17,   // 手机微动（像在滑动屏幕）
  phoneBob: 1.4,      // 微动幅度（度）
};

const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (u) => u * u * (3 - 2 * u);

export class SitMotion {
  constructor(params = {}) {
    this.p = { ...SIT_DEFAULTS, ...params };
    this.name = 'sit';
    this.variant = this.p.variant || 'idle';
    this._tl = new THREE.Vector3();
    this._tr = new THREE.Vector3();
    this._tgt = new THREE.Vector3();
    this._footX = null;
  }

  enter(sk, inst) {
    inst.phase = 0;
    inst.travel = 0;
    inst.laps = 0;
    const l = sk.bone('Foot.L'), r = sk.bone('Foot.R');
    this._footX = {
      L: l >= 0 ? sk.restP[l].x : 0.105,
      R: r >= 0 ? sk.restP[r].x : -0.105,
    };
    // 腿长 / 各骨静态高度的基准
    sk.update();
    const hi = sk.bone('UpperLeg.L'), ki = sk.bone('LowerLeg.L'), fi = sk.bone('Foot.L');
    this._legLen = (hi >= 0 && ki >= 0 && fi >= 0)
      ? (sk.pos(hi, new THREE.Vector3()).distanceTo(sk.pos(ki, new THREE.Vector3())) +
         sk.pos(ki, new THREE.Vector3()).distanceTo(sk.pos(fi, new THREE.Vector3())))
      : 0.78;
  }

  apply(sk, inst, dt) {
    const p = this.p;
    // `inst.time` 由 RigInstance.update 统一累加（每个实例一份时钟）。
    // 这里**只读**：2026-11-17 这里曾经自己再 += dt 一次，和 instance 的累加叠成 2 倍速，
    // 吃面周期 3.6 s 实际只跑 1.8 s、呼吸/晃动频率也翻倍。
    const t = inst.time;
    const ph = (t * p.swayHz) % 1;
    const br = (t * p.breathHz) % 1;

    // ① 骨盆：退到凳心 + 降到凳面
    const hips = sk.bone('Hips');
    if (hips >= 0) {
      sk.p[hips].set(0.004 * Math.sin(2 * Math.PI * ph), p.hipBack, p.seatH);
    }
    // 骨盆极轻的左右晃（坐久了会换重心）
    sk.rotateWorld('Hips', Y, p.sway * Math.sin(2 * Math.PI * ph));
    sk.update();

    // ② 躯干 / 头
    const breathe = p.breath * Math.sin(2 * Math.PI * br);
    sk.rotateWorld('Spine', X, p.lean);
    sk.rotateWorld('Spine', Z, p.twist * 0.4);
    sk.rotateWorld('Chest', X, p.lean * 0.35 + breathe);
    sk.rotateWorld('Chest', Z, p.twist * 0.6);
    sk.rotateWorld('Neck', X, p.headDown * 0.45 - p.lean * 0.5);
    sk.rotateWorld('Neck', Z, p.headTurn * 0.45);
    sk.rotateWorld('Head', X, p.headDown * 0.55);
    sk.rotateWorld('Head', Z, p.headTurn * 0.55);
    sk.update();

    // ③ 腿：IK 钉在脚底（脚掌压平，pitch=0）
    let over = 0;
    for (const side of ['L', 'R']) {
      const tt = side === 'L' ? this._tl : this._tr;
      const o = side === 'L' ? p.footOut : -p.footOut;
      tt.set(this._footX[side] + o, p.footY, p.ankleZ);
      over = Math.max(over, solveLeg(sk, side, tt, 0, p.reach));
    }

    // ④ 手臂（IK）
    let armOver = 0;
    const chest = sk.pos(sk.bone('Chest'), new THREE.Vector3());
    const head = sk.pos(sk.bone('Head'), new THREE.Vector3());

    // 右手目标：从"碗"到"嘴"的弧线（吃面），或举在胸前（看手机）
    const tgt = this._tgt.copy(chest);
    if (this.variant === 'eat') {
      const ep = (t % p.eatPeriod) / p.eatPeriod;      // 0..1
      // 0~0.35 挑面（手在碗里）→ 0.35~0.6 抬到嘴边 → 0.6~0.75 停一下 → 其余放下
      const up = ep < 0.35 ? 0
        : ep < 0.62 ? smooth((ep - 0.35) / 0.27)
        : ep < 0.78 ? 1
        : 1 - smooth((ep - 0.78) / 0.22);
      tgt.addScaledVector(new THREE.Vector3(0, -1, 0), p.handFwd * (1 - 0.35 * up));
      tgt.addScaledVector(new THREE.Vector3(1, 0, 0), p.handSide);
      tgt.addScaledVector(new THREE.Vector3(0, 0, 1), p.handUp + p.eatLift * up);
      // 送到嘴边时低头
      sk.rotateWorld('Neck', X, p.eatGulp * up);
      sk.rotateWorld('Head', X, p.eatGulp * up * 0.8);
      sk.update();
    } else if (this.variant === 'phone') {
      const bob = p.phoneBob * Math.sin(2 * Math.PI * t * p.phoneBobHz);
      tgt.addScaledVector(new THREE.Vector3(0, -1, 0), p.handFwd);
      tgt.addScaledVector(new THREE.Vector3(1, 0, 0), p.handSide);
      tgt.addScaledVector(new THREE.Vector3(0, 0, 1), p.handUp + 0.008 * bob);
    } else {
      tgt.addScaledVector(new THREE.Vector3(0, -1, 0), p.handFwd * 0.5);
      tgt.addScaledVector(new THREE.Vector3(1, 0, 0), p.handSide);
      tgt.addScaledVector(new THREE.Vector3(0, 0, 1), p.handUp);
    }
    armOver = solveArm(sk, 'R', tgt, p.handBend);

    // 左手：
    //   eat   → 端碗（胸口偏下），右手从碗里挑面送到嘴 —— 两手都有事干，才像在吃
    //   其它  → 搭在左膝上
    const kneeL = sk.pos(sk.bone('LowerLeg.L'), new THREE.Vector3());
    const lt = new THREE.Vector3();
    if (this.variant === 'eat') {
      lt.copy(chest)
        .addScaledVector(new THREE.Vector3(0, -1, 0), p.bowlFwd)
        .addScaledVector(new THREE.Vector3(1, 0, 0), p.bowlSide)
        .addScaledVector(new THREE.Vector3(0, 0, 1), p.bowlUp);
    } else if (p.leftOnKnee > 0.5) {
      lt.copy(kneeL)
        .addScaledVector(new THREE.Vector3(0, -1, 0), p.leftFwd)
        .addScaledVector(new THREE.Vector3(0, 0, 1), p.leftUp);
    } else {
      const sh = sk.pos(sk.bone('UpperArm.L'), new THREE.Vector3());
      lt.copy(sh).addScaledVector(new THREE.Vector3(0, 0, -1), 0.55);
    }
    armOver = Math.max(armOver, solveArm(sk, 'L', lt, 0));

    inst.reachOver = Math.max(over, armOver);
    inst.hipZ = p.seatH;
  }
}
