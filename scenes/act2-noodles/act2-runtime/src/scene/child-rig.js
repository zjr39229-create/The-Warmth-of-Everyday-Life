// 幼童 NPC（child_01）的实时覆盖：朝向 / 坐高 / 手 / 光值 / 影子倍率。
//
// 为什么单独一个文件：这具 NPC 是唯一"坐矮凳、脚悬空、体型只有成人一半"的角色，
// 朝向、坐高、以及"他在这个暗位置够不够亮"三件事都只能靠眼睛定，数值推不出来 ——
// 所以它有一整套**可实时改写**的覆盖参数（CONFIG.child）和一个配套调参台（?tune=child）。
// 这套东西和剧情、状态机没有关系，之前塞在 main.js 里占 195 行，改一次光照就要在两千行里找。
//
// 依赖注入：layout（找记录）、stoolPos()（凳子在哪，来自 scene/placement.js）、
// getLook()（对准镜头；必须是 getter —— look 是 const 且初始化得比这里晚）。
//
// ★ 两条不显然但必须守住的约定（下面各函数里也各写了一遍）：
//   1) 锚点是**屁股**不是脚：骨架里骨盆在模型空间 (0, hipBack, seatH)、模型原点在脚底，
//      所以"改朝向"如果只动 uBasis，转的是脚那个点、屁股会绕圈跑。这里的做法是反过来的：
//      先把骨盆钉在座面正上方，再由它反推模型原点写回 at/origin。
//   2) 写受光 uniform 是**一次生效**的：NPC 的 shadowReceive=false，stage 每帧不会覆盖
//      这几个值；静物那条路是每帧按 litProp 覆盖的，两者互不影响。
import * as THREE from 'three';
import { CONFIG, UP, postureEye } from '../core/config.js';
import { basisFromYaw } from './layout.js';

/**
 * @param {object} deps
 * @param {object} deps.layout   Layout 实例（getRec）
 * @param {(out?: THREE.Vector3) => THREE.Vector3} deps.stoolPos  凳子当前的世界位置（地面点）
 * @param {() => object} deps.getLook  取 LookController —— getter，避免 TDZ
 */
export function makeChildRig({ layout, stoolPos, getLook }) {
  let _rec = null;          // 记录缓存：物体第一次被找到后就不再查 layout
  let _seatTopH = null;     // 座面高度缓存（几何重烘才会变，运行期不用每帧扫点云）

  /** 这孩子那条 layout 记录（找不到返回 null —— 调参台据此显示"没选中"） */
  function rec() {
    if (_rec) return _rec;
    const r = layout.getRec ? layout.getRec(CONFIG.child.id) : null;
    _rec = (r && r.isRig) ? r : null;
    return _rec;
  }

  /** 凳子的座面高度 —— 直接从凳子自己的几何量（模型空间 z 的最大值），不手填。
   *  换一张凳子、或者凳子被重新烘过，"屁股坐多高"都会自动跟上。 */
  function seatTop() {
    if (_seatTopH != null) return _seatTopH;
    const r = layout.getRec ? layout.getRec(CONFIG.stool.id) : null;
    if (!r || !r.pts) return (_seatTopH = 0.30);
    const pos = r.pts.geometry.getAttribute('position');
    let m = 0;
    for (let i = 0; i < pos.count; i++) m = Math.max(m, pos.getZ(i));
    return (_seatTopH = m);
  }

  /** 当前朝向下的水平前向：模型 −y 是正面 → 世界 +f */
  function facing(out = new THREE.Vector3()) {
    const a = CONFIG.child.yaw * Math.PI / 180;
    out.set(Math.sin(a), 0, Math.cos(a));
    return out.addScaledVector(UP, -out.dot(UP)).normalize();
  }

  /** 屁股（骨盆关节）的世界坐标 —— 面板靠它判断"到底有没有坐在凳子上" */
  function pelvis(out = new THREE.Vector3()) {
    const r = rec();
    if (!r) return out.set(0, 0, 0);
    return r.rig.pos(r.rig.bone('Hips'), out);
  }

  /** 把 CONFIG.child 写进场景。
   *
   *  ★ 锚点是**屁股**，不是脚。骨架里骨盆在模型空间 (0, hipBack, seatH)，而模型原点在脚底 ——
   *    所以"改朝向 / 改脚的位置"如果只动 uBasis，转的就是**脚**那个点，屁股会绕圈跑。
   *    这里的做法反过来：先把骨盆钉在座面正上方，再由它反推模型原点（脚底）写回 at/origin。
   *    ⇒ 转朝向 = 绕屁股转；改脚 = 脚动、屁股不动。
   *
   *  幂等：每次都从凳心和座面重算，不会累积。 */
  function apply() {
    const r = rec();
    if (!r) return null;
    const c = CONFIG.child;
    const u = r.mat.uniforms;

    const top = seatTop();
    const seatH = top + c.hipOffset;            // 骨盆离地高度 = 座面 + 屁股那层厚度
    const f = facing();
    const stool = stoolPos();                   // S02_D 的原点（地面点）
    // 骨盆坐点：座面正上方。**式子里没有 f** —— 所以转朝向时屁股原地不动。
    const pelvisWorld = stool.clone().addScaledVector(UP, seatH);
    // 反推模型原点：world_pelvis = at − f·hipBack + UP·seatH
    const at = pelvisWorld.clone().addScaledVector(f, c.hipBack).addScaledVector(UP, -seatH);
    // 化简后 at = 凳心 + f·hipBack，是一个地面点；脚就落在它附近（高度由 ankleZ 定）

    const inst = r.instance;
    if (inst) { inst.baseOrigin.copy(at); inst.origin.copy(at); }
    if (r.pr) r.pr.at = at.toArray();

    // 朝向：uBasis 三列 = (r, −f, UP)，中列取负的原因见 layout.basisFromYaw
    const { r: rr } = basisFromYaw(c.yaw, UP);
    u.uBasis.value.set(rr.x, -f.x, UP.x,
                       rr.y, -f.y, UP.y,
                       rr.z, -f.z, UP.z);

    // 坐姿：只喂"骨盆高度 + 脚在哪"，脚怎么弯由 IK 解 —— 这两项都不会挪屁股
    const m = inst && inst.motion;
    if (m && m.p) {
      m.p.seatH = seatH;
      m.p.hipBack = c.hipBack;
      m.p.ankleZ = c.ankleZ;
      // 手"没事干"时放哪（发呆 / 张望 / 另一只手在吃手）。同样只喂参数，位置由 IK 解。
      m.p.restThigh = c.restThigh;
      m.p.restThighUp = c.restThighUp;
      m.p.restThighFwd = c.restThighFwd;
      m.p.restThighSide = c.restThighSide;
      m.p.elbowBend = c.elbowBend;   // 大臂↔小臂的夹角：IK 之后再折多少度
    }

    // 受光：NPC 的 shadowReceive=false，所以 stage 每帧**不会**覆盖这几个 uniform，
    // 写一次就一直有效（静物那条路是每帧按 litProp 覆盖的，两者互不影响）。
    u.uLitGain.value = c.litGain;
    u.uLDir.value = c.dirK;
    u.uLEnv.value.set(c.envAdd, c.envAdd, c.envAdd);
    if (u.uLSheen) u.uLSheen.value = c.sheen;
    // 影子：proxy-shadow 优先读 pr.shadowScale
    if (r.pr) r.pr.shadowScale = c.shadowScale;
    return r;
  }

  /** 屁股 ↔ 凳心的读数：水平距离应该**恒等于 0**（= 真的坐在上面），
   *  高度应该 = 座面 + 厚度。转朝向时这两个数都不该变。
   *  ⚠ 骨架 `rig.pos()` 给的是**模型空间**，必须过一遍 uBasis+uOrigin 才是世界坐标
   *    （直接拿模型坐标去减凳心会得到 5 m 这种离谱值）。 */
  function seatCheck() {
    const r = rec();
    if (!r) return null;
    const u = r.mat.uniforms;
    const world = pelvis().applyMatrix3(u.uBasis.value).add(u.uOrigin.value);
    const d = world.clone().sub(stoolPos());
    const up = d.dot(UP);
    return {
      horiz: +d.clone().addScaledVector(UP, -up).length().toFixed(4),
      height: +up.toFixed(4),
      seatTop: +seatTop().toFixed(3),
      pelvis: world.toArray().map((v) => +v.toFixed(3)),
    };
  }

  /** 肘角读数（度）：肩→肘 与 肘→腕 两根骨之间的夹角。180° = 完全伸直。
   *  为什么要读它：两骨 IK 的肘角**只能**由"肩到手的距离"决定，手放腿上时那个距离
   *  正好卡在臂展边缘，于是手臂被解成一条直线 —— 光看手臂粗细看不出"是不是伸直了"，
   *  有个数就能把 elbowBend 调到想要的角度。 */
  const _elA = new THREE.Vector3();
  const _elB = new THREE.Vector3();
  const _elC = new THREE.Vector3();
  const _elD = new THREE.Vector3();
  const _elE = new THREE.Vector3();
  function elbow() {
    const r = rec();
    if (!r) return null;
    const sk = r.rig;
    const out = {};
    for (const side of ['L', 'R']) {
      const ua = sk.bone(`UpperArm.${side}`), la = sk.bone(`LowerArm.${side}`), hd = sk.bone(`Hand.${side}`);
      if (ua < 0 || la < 0 || hd < 0) { out[side] = null; continue; }
      sk.pos(ua, _elA); sk.pos(la, _elB); sk.pos(hd, _elC);
      const a = _elD.copy(_elA).sub(_elB).normalize();   // 肘 → 肩
      const b = _elE.copy(_elC).sub(_elB).normalize();   // 肘 → 腕
      out[side] = +(Math.acos(Math.max(-1, Math.min(1, a.dot(b)))) * 180 / Math.PI).toFixed(1);
    }
    return out;
  }

  /** 光影读数：用材质里**当前**那组 uniform 手算三个朝向的亮度，给出明暗比。
   *  这不是从屏幕取色（点云没有 readback），而是同一个 litShade 公式在 CPU 上的复算。
   *  为什么不只看"总亮度"：他面朝镜头、光从头顶来，正面几乎吃不到方向光 ——
   *  只看平均亮度会以为"还行"，实际是「顶亮脸黑」的剪影。 */
  const _cpA = new THREE.Vector3();
  const _cpB = new THREE.Vector3();
  const _cpN = new THREE.Vector3();
  const _cpD = new THREE.Vector3();   // ⚠ 必须和 _cpN 分开：lum() 里要 copy 光方向，
                                      //   共用会把传进来的法线覆盖掉（顶面读数曾因此翻倍）。
  function shadeProbe() {
    const r = rec();
    if (!r) return null;
    const u = r.mat.uniforms;
    const amb = u.uLAmb.value, keyC = u.uLKeyC.value, keyD = u.uLKeyD.value;
    const sgnC = u.uLSgnC.value, sgnD = u.uLSgnD.value, env = u.uLEnv.value;
    const keyI = u.uLKeyI.value, sgnI = u.uLSgnI.value, dirK = u.uLDir.value, gain = u.uLitGain.value;
    const yaw = CONFIG.child.yaw * Math.PI / 180;
    _cpA.set(Math.sin(yaw), 0, Math.cos(yaw)).addScaledVector(UP, -_cpA.dot(UP)).normalize();  // 正面
    _cpB.crossVectors(UP, _cpA).normalize();                                                   // 侧面
    const lum = (n) => {
      const lam = Math.max(0, n.dot(_cpD.copy(keyD).negate()));
      const top = Math.max(0, n.dot(_cpD.copy(sgnD).negate()));
      const R = env.x + dirK * (amb.x + keyC.x * lam * keyI + sgnC.x * top * sgnI);
      const G = env.y + dirK * (amb.y + keyC.y * lam * keyI + sgnC.y * top * sgnI);
      const B = env.z + dirK * (amb.z + keyC.z * lam * keyI + sgnC.z * top * sgnI);
      return (0.2126 * R + 0.7152 * G + 0.0722 * B) * gain;
    };
    const front = lum(_cpA);
    const top = lum(_cpN.copy(UP));
    const side = (lum(_cpB) + lum(_cpB.negate())) * 0.5;
    return {
      front: +front.toFixed(3), top: +top.toFixed(3), side: +side.toFixed(3),
      // 脸 vs 侧：判断"脸是不是在阴影里"最直接的一对数（两者都是竖直面）
      faceSide: +(front / Math.max(side, 1e-4)).toFixed(2),
      // 脸 vs 顶：判断"是不是只剩剪影"
      faceTop: +(front / Math.max(top, 1e-4)).toFixed(2),
    };
  }

  /** 把镜头对准孩子（瞄准胸口，不是脚底） */
  function aim() {
    const r = rec();
    const look = getLook && getLook();
    if (!r || !look || !look.set) return;
    const c = r.instance.origin.clone().addScaledVector(UP, 0.55);
    const e = postureEye({ fwd: 0, drop: 0 });
    const d = c.sub(e);
    const len = Math.max(1e-6, d.length());
    // 俯仰按世界 up 投影算，别直接用 d.y（世界 Y 向下、UP ≠ −Y，见 scene/placement.js 同一处注释）
    const up = d.dot(UP);
    look.set(Math.atan2(d.x - UP.x * up, d.z - UP.z * up),
             Math.asin(Math.max(-1, Math.min(1, up / len))));
  }

  return { rec, seatTop, facing, pelvis, apply, seatCheck, elbow, shadeProbe, aim };
}
