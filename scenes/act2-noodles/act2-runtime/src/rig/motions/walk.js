// 走路：程序化步态 + 两骨 IK 锁脚 + **脚掌滚动**。
//
// 为什么脚一定不会滑：
//   相位不是按时间推的，是按**位移**推的（phase += 速度·dt / 步幅）。
//   支撑期的接触点在模型空间里以恒定速度从"前"走到"后"，而身体以同样的速度往前走，
//   两者相消 ⇒ 接触点在世界里是钉住的。不需要接触检测、不需要惯性化、不需要脚锁状态机。
//
// ★ 2026-11-19 重写（换精细化建模时）：以前钉的是**踝**，而脚掌还绕着踝转 ——
//   脚跟落地→前掌蹬地这一段里踝走直线、脚在转，接触点其实一直在滑。
//   现在改成三段式滚动，每一段的**支点**钉死在地上，踝的位置由支点反解：
//
//       θ < 0（脚尖上翘，跟着地）：ankle = heel  − R(θ)·(0, +heelBack, −ankleZ)
//       θ = 0（全掌）：            ankle 沿直线从"前"走到"后"
//       θ > 0（脚尖下压，前掌蹬地）：ankle = ball  − R(θ)·(0, −ballFwd,  −ankleZ)
//
//   两端 θ 恰好都是 0，所以滚动段和直线段**严丝合缝**（不是近似拼的）。
//
// 坐标系（模型空间）：x=右, y=后, z=上。前进 = −y。
import * as THREE from 'three';
import { solveLeg } from '../ik.js';

export const WALK_DEFAULTS = {
  stride: 1.05,        // 一个循环（两步）走多远，米
  speed: 1.05,         // 米/秒（默认 = stride / 1.0 s）
  duty: 0.62,          // 支撑期占比（0.5~0.7 之间最像人走）
  stepH: 0.05,         // 摆动期抬脚高度
  ankleZ: 0.1074,      // 踝关节离地高度（= 烘焙时的绑定值）
  heelStrike: -12,     // 脚跟着地时的脚掌角（度，负 = 脚尖上翘）
  toeOff: 18,          // 脚尖蹬地时的脚掌角（度，正 = 脚尖下压）
  heelBack: 0.07,      // 脚跟支点在踝后方多远（米）
  ballFwd: 0.13,       // 前掌支点在踝前方多远（米）
  flatIn: 0.18,        // 支撑期内"落到全掌"的进度（0..1）
  flatOut: 0.62,       // 支撑期内"开始抬跟"的进度（0..1）
  pelvisBob: 0.018,    // 骨盆上下起伏幅度
  pelvisSway: 0.012,   // 骨盆左右摆
  pelvisYaw: 3.5,      // 骨盆扭转（度）
  pelvisRoll: 1.5,     // 骨盆侧倾（度）
  shoulderCounter: 0.55, // 脊柱反向扭转系数（肩与髋反向）
  armSwing: 3,         // 手臂前后摆幅（度，绕模型 X 轴 = 真正的"前后"）
  armOut: 0,           // 手臂自然外张（度）
  elbow: 0,            // 肘部常弯（度）
  lean: 3.0,           // 躯干前倾（度）
  chestBob: 1.2,       // 胸腔随步频的小起伏（度）
  headBob: 1.0,        // 头部反向小起伏（度）
  headStab: 0.6,       // 头部稳定系数（0=跟着躯干晃，1=完全稳定）
  reach: 0.995,        // 腿长使用比例（0.995 = 几乎伸直，只留 0.5% 防 IK 锁死）
  // 插兜：'L' / 'R' / null。插兜的那只手臂不参与摆动
  pocket: null,
  pocketIn: 14,        // 上臂内收（度，绕 Y 轴）
  pocketBack: 8,       // 上臂后摆（度，绕 Y 轴）
  pocketElbow: -62,    // 前臂内折（度）
  // 持物手（例如撑伞的右手）：摆臂时用手腕反向补回来，让手里的东西别跟着甩
  steadyHand: null,    // 'L' / 'R' / null
  steadyK: 0.65,       // 补偿比例（0 = 不补，1 = 完全抵消）
};

const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (u) => u * u * (3 - 2 * u);
const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);
const _hipP = new THREE.Vector3();
const RAD = Math.PI / 180;

export class WalkMotion {
  constructor(params = {}) {
    this.p = { ...WALK_DEFAULTS, ...params };
    this.name = 'walk';
    this._tl = new THREE.Vector3();
    this._tr = new THREE.Vector3();
    this._hipZ = 0;
    this._footX = null;
  }

  enter(sk, inst) {
    inst.phase = 0;
    inst.laps = 0;
    inst.travel = 0;
    // 回绑定姿势再取脚位：直接从**当前姿势**读，从坐姿切走路的角色会拿到坐姿的踝位
    if (sk.reset) sk.reset();
    sk.update();
    // 左右脚的固有横向位置（模型空间的踝位，不是相对小腿的局部偏移 ——
    // 后者在新模型上恒等于 0，会让双脚挤到中线上）
    const l = sk.bone('Foot.L'), r = sk.bone('Foot.R');
    this._footX = {
      L: l >= 0 ? sk.pos(l).x : 0.105,
      R: r >= 0 ? sk.pos(r).x : -0.105,
    };
    sk.update();
    // 两条腿的长度取**短的**那条：左右腿不等长时（AI 模型常见），
    // 用长的那条反解会让另一条永远差一点点够不着。
    let legLen = Infinity;
    for (const side of ['L', 'R']) {
      const hb = sk.bone(`UpperLeg.${side}`), kb = sk.bone(`LowerLeg.${side}`), fb = sk.bone(`Foot.${side}`);
      if (hb < 0 || kb < 0 || fb < 0) continue;
      const L1 = sk.pos(hb, new THREE.Vector3()).distanceTo(sk.pos(kb, new THREE.Vector3()));
      const L2 = sk.pos(kb, new THREE.Vector3()).distanceTo(sk.pos(fb, new THREE.Vector3()));
      legLen = Math.min(legLen, (L1 + L2) * this.p.reach);
    }
    this._legLen = Number.isFinite(legLen) ? legLen : 0.77;
    this._hipRest = sk.bone('Hips') >= 0 ? sk.restP[sk.bone('Hips')].z : 0.88;
    this._hipZ = NaN;                     // 第一帧直接落到几何允许的高度，别从站立高度慢慢沉下去
  }

  /** 支撑期第 u 段（0..1）：返回踝目标 y/z 与脚掌角（度）。
   *  三段：脚跟滚动 / 全掌直线 / 前掌滚动，支点钉在地面上。 */
  _stance(u, out) {
    const p = this.p;
    const A = p.stride * p.duty * 0.5;              // 支撑期踝在模型空间走过的半幅
    const yLine = -A + 2 * A * u;
    const az = p.ankleZ, hb = p.heelBack, bf = p.ballFwd;
    if (u < p.flatIn) {
      // 绕脚跟：θ 从 heelStrike（负）回到 0。
      // 支点必须跟着身体往后走（模型空间里 u 每增加 1 就退 2A），这样它在**世界里**才是钉住的；
      // 写成常数的话支点会钉在模型空间，脚跟照样滑。
      const th = p.heelStrike * (1 - smooth(u / Math.max(p.flatIn, 1e-4))) * RAD;
      const c = Math.cos(th), s = Math.sin(th);
      const heelY = yLine + hb;
      const vy = hb, vz = -az;                      // 踝 → 脚跟（模型空间）
      out.y = heelY - (vy * c - vz * s);
      out.z = -(vy * s + vz * c);
      out.pitch = th / RAD;
      out.contact = heelY;
      return out;
    }
    if (u > p.flatOut) {
      const th = p.toeOff * smooth((u - p.flatOut) / Math.max(1 - p.flatOut, 1e-4)) * RAD;
      const c = Math.cos(th), s = Math.sin(th);
      const ballY = yLine - bf;
      const vy = -bf, vz = -az;
      out.y = ballY - (vy * c - vz * s);
      out.z = -(vy * s + vz * c);
      out.pitch = th / RAD;
      out.contact = ballY;
      return out;
    }
    out.y = yLine; out.z = az; out.pitch = 0; out.contact = yLine - bf;
    return out;
  }

  apply(sk, inst, dt) {
    const p = this.p;
    // 速度可以被外层缩放（例如"看摊位时减速"）；相位按位移推，所以变速不会滑脚
    const sp = Math.max(1e-4, p.speed * (inst.speedScale ?? 1));
    const cycleT = p.stride / sp;

    // ① 相位按位移推进
    let ph = inst.phase + (dt > 0 ? dt / cycleT : 0);
    if (ph >= 1) { ph -= Math.floor(ph); inst.laps += 1; }
    inst.phase = ph;
    inst.speed = sp;
    inst.travel = (inst.laps + ph) * p.stride;

    // ② 两条腿的踝目标先都算出来（支撑期用滚动，摆动期用抬起弧线）——
    //    骨盆高度要同时保证**两条腿**都够得着，不只是支撑腿。
    const aim = { L: {}, R: {} };
    for (const side of ['L', 'R']) {
      const lp = this._legPhase(ph, side);
      const a = this._stance(0, {});
      const b = this._stance(1, {});
      const t = aim[side];
      if (lp < p.duty) {
        const s = this._stance(lp / p.duty, {});
        t.y = s.y; t.z = s.z; t.pitch = s.pitch;
      } else {
        // 摆动期：从"蹬地末端的踝"收到"落地前伸的踝"，中间抬脚
        const u = (lp - p.duty) / (1 - p.duty);
        t.y = lerp(b.y, a.y, smooth(u));
        t.z = lerp(b.z, a.z, u) + p.stepH * Math.sin(Math.PI * u);
        t.pitch = lerp(p.toeOff, p.heelStrike, smooth(u));
      }
    }

    // ③ 骨盆高度：先把骨盆按"站立高度"摆好、量出**真实的髋关节位置**（含骨盆摆/扭），
    //    再反解"够得着"的上限。这样不需要任何安全余量 ——
    //    留余量会把膝盖一直压弯，走路就变成半蹲（第一版就是这么废掉的）。
    //
    //    走路循环的三帧（contact / down / passing，见 README 引的参考）：
    //      passing 时脚在身体正下方 ⇒ 髋回到站立高度、支撑腿**伸直**；
    //      contact / down 时腿是斜的 ⇒ 髋自然降低几厘米。
    //    高度不是拍脑袋的正弦，而是"腿够得着"的几何结果。
    const hips = sk.bone('Hips');
    if (hips >= 0) sk.p[hips].set(p.pelvisSway * Math.sin(2 * Math.PI * ph), 0, this._hipRest);
    const w = 2 * Math.PI * ph;
    sk.rotateWorld('Hips', Z, p.pelvisYaw * Math.sin(w));
    sk.rotateWorld('Hips', Y, p.pelvisRoll * Math.cos(w));
    sk.update();

    let hzGeo = this._hipRest;
    for (const side of ['L', 'R']) {
      const t = aim[side];
      const hb = sk.bone(`UpperLeg.${side}`);
      const hp = hb >= 0 ? sk.pos(hb, _hipP) : _hipP.set(this._footX[side], 0, this._hipRest);
      const dy = t.y - hp.y, dx = this._footX[side] - hp.x;
      const reach = Math.sqrt(Math.max(0.01, this._legLen * this._legLen - dy * dy - dx * dx));
      hzGeo = Math.min(hzGeo, t.z + reach);
    }
    if (!Number.isFinite(this._hipZ)) this._hipZ = hzGeo;            // 第一帧直接就位
    else if (dt > 0) this._hipZ += (hzGeo - this._hipZ) * Math.min(1, dt * 30);
    if (this._hipZ > hzGeo) this._hipZ = hzGeo;
    if (hips >= 0) { sk.p[hips].z = this._hipZ; sk.update(); }       // 只改高度，x/y 不动
    //     脊柱反向、脖子再抵消一部分 —— 全部用模型空间轴
    sk.rotateWorld('Spine', Z, -p.pelvisYaw * p.shoulderCounter * Math.sin(w));
    sk.rotateWorld('Spine', X, p.lean);
    sk.rotateWorld('Chest', X, p.lean * 0.4 + p.chestBob * Math.cos(2 * w));
    sk.rotateWorld('Neck', Z, -p.pelvisYaw * p.shoulderCounter * p.headStab * Math.sin(w));
    sk.rotateWorld('Neck', X, -p.lean * 0.6 - p.chestBob * 0.5 * Math.cos(2 * w));
    sk.rotateWorld('Head', X, -p.headBob * Math.cos(2 * w));

    // ③ 手臂：前后摆（绕模型空间 X 轴），不是左右甩
    for (const side of ['L', 'R']) {
      const lp = this._legPhase(ph, side);
      const swing = Math.cos(2 * Math.PI * lp);
      if (p.pocket === side) {
        // 插兜：上臂内收 + 略后摆，前臂前折，手落在髋前；插兜的那只不摆
        sk.rotateWorld(`UpperArm.${side}`, Y, (side === 'L' ? 1 : -1) * p.pocketIn);
        sk.rotateWorld(`UpperArm.${side}`, X, p.pocketBack);
        sk.rotateWorld(`LowerArm.${side}`, X, p.pocketElbow);
        sk.rotateWorld(`Hand.${side}`, X, -8);
        continue;
      }
      sk.rotateWorld(`UpperArm.${side}`, X, p.armSwing * swing);
      sk.rotateWorld(`UpperArm.${side}`, Z, (side === 'L' ? 1 : -1) * p.armOut);
      sk.rotateWorld(`LowerArm.${side}`, X, -p.elbow - Math.max(0, swing) * p.elbow * 0.5);
      sk.rotateWorld(`Shoulder.${side}`, X, p.armSwing * swing * 0.12);
      // 持物手：手腕反向补一点，伞/手机别跟着摆臂甩
      if (p.steadyHand === side && p.steadyK > 0) {
        sk.rotateWorld(`Hand.${side}`, X, -p.steadyK * p.armSwing * swing * 1.12);
      }
    }
    sk.update();

    // ⑤ 腿：三段式脚掌滚动 + IK 钉踝（目标在 ② 里已经算好）
    let over = 0;
    for (const side of ['L', 'R']) {
      const t = side === 'L' ? this._tl : this._tr;
      const g = aim[side];
      t.set(this._footX[side], g.y, g.z);
      over = Math.max(over, solveLeg(sk, side, t, g.pitch, p.reach));
    }
    inst.reachOver = over;
    inst.hipZ = this._hipZ;
  }

  _legPhase(ph, side) {
    let lp = ph + (side === 'R' ? 0.5 : 0);
    lp -= Math.floor(lp);
    return lp;
  }
}
