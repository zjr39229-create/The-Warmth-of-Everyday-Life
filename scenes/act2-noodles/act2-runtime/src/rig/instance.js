// 一个「会动的人」：骨架 + 行为（motion） + 走路位移。
//
// 职责边界：
//   Skeleton  只管 FK / 蒙皮矩阵
//   motion    （walk.js / idle.js …）只管摆姿势
//   RigInstance 管时间、位移、可见性这些"这个人的状态"
import * as THREE from 'three';
import { RIG } from '../gfx/lightrig.js';

const _v = new THREE.Vector3();
// 世界 up（Y 向下，所以 UP 是"上"）。和 proxy-shadow / groundshadow 用的是同一个。
const UP = new THREE.Vector3().fromArray(RIG.up || [0, -1, 0]).normalize();
const Z_AXIS = new THREE.Vector3(0, 0, 1);   // 模型空间：z 向上
const X_AXIS = new THREE.Vector3(1, 0, 0);   // 模型空间：x 向右（俯仰轴）
const _g = new THREE.Vector3();
const _gr = new THREE.Vector3();

export class RigInstance {
  /** @param {Skeleton} skel @param {object} pr props.json 里那一条
   *  @param {THREE.Vector3} fwd 这个 NPC 的**世界**前进方向（由 layout 用 basisFromYaw 算好传进来）。
   *         必须是世界空间的单位向量：沿它走能保持 h 不变（basisFromYaw 已经把它投到 UP 平面上了）。 */
  constructor(skel, pr, fwd) {
    this.sk = skel;
    this.pr = pr;
    this.motion = null;
    this.last = undefined;
    this.time = 0;
    this.fwd = fwd ? fwd.clone() : new THREE.Vector3(0, 0, 1);

    // 走路位移（米，沿模型空间 -y 即"前方"）
    this.travel = 0;
    this.laps = 0;
    this.baseOrigin = new THREE.Vector3().fromArray(pr.at || [0, 0, 0]);
    this.origin = this.baseOrigin.clone();
    this._f = new THREE.Vector3();

    // 相位（walk 用；外部可读，debug 面板要显示）
    this.phase = 0;
    this.speed = 0;

    // 路径循环：走完 → 淡出 → 等一会 → 回起点淡入（用户选的行为）
    this.path = (pr.motion && pr.motion.path) || null;
    this.state = this.path ? 'walk' : 'idle';   // 没有路径的（坐着 / 站着）不该显示成 walk
    this.fade = 1;
    this.timer = 0;
    this.didStop = false;       // 这一轮有没有经过停步（淡出期间要维持站定姿势）
    this.stopT = 0;             // 停步阶段已用时（秒）
    this.stopP = 0;             // 停步进度 0..1（motion 用它取停步片段）
    // 路过停顿（motion.pause）：见 _pauseStep。at 由 layout.resolvePathEvents() 解析成沿路距离。
    this.pauseCfg = (pr.motion && pr.motion.pause) || null;
    this._glance = null;        // 再起步之后的"再看几眼"窗口（pause.glance）
    this._glanceT = 0;
    this.gazeStartAt = null;    // 这一次注视线开始的时刻（路过停顿的触发基准）
    this.pauseDone = false;     // 这一趟已经停过了（一趟只停一次）
    this.pauseT = 0;
    this.pauseP = 0;
    this.pauseRoll = 1;         // 这一趟掷出来的骰子（< chance 才停）
    // 本轮（cycle 的第几个窗口）有没有起过步。**没起过 = undefined**，所以窗口一开就会走；
    // 走过一趟之后置成 wid，本轮剩下的时间不再起第二步（见 _pathStep 的 ready）。
    this._startedWin = undefined;

    // 视野（props.gaze）：目标点 + 阈值，**全部运行时按她自己的朝向算**，不写死"走了几米"。
    // 换路径、挪摊位、加第二具 NPC 都不用改代码。
    this.gaze = pr.gaze && Array.isArray(pr.gaze.target) ? { ...pr.gaze } : null;
    this.gazeOn = false;        // 迟滞状态：现在算不算"正在看"
    this.gazeW = 0;             // 权重 0..1（缓动后的实际强度）
    this.gazeAngle = 0;         // 目标相对她正前方的夹角（度，正 = 在她右手边）
    this.gazeDist = 0;
    this.speedScale = 1;        // 走的 motion 会乘这个（看摊位时减速）
    this.paused = false;        // 调参台按的"暂停"：姿势/走位/转头全停，随时能按回来
    // 玩家镜头的位置（世界坐标）。每帧由 layout.updateFrames 塞进来，供"以镜头为中心的
    // 环视"用（cook.js）。**可能一直是 null**（离线烘焙、探针脚本走 updateFrames(0) 时），
    // 所以每个用到它的 motion 都必须有"没有镜头"的退路，不能拿它当必须项。
    this.eye = null;

    // ★ 2026-11-21：开机状态由**时间窗**决定，不能一律 'walk'。
    //   以前这里恒为 'walk' + fade=1，于是窗口在 [11,22) 的那具一加载就以**全亮**状态
    //   站在出生点，站 1.2 s 才淡掉 —— 用户看到的就是"NPC 原地待命 / 粒子没消干净"。
    //   窗口里 = 从 fade=0 淡入开始走（是"出现"，不是"罚站"）；窗口外 = 直接隐身等。
    if (this.path && this.path.cycle > 0) this.initWindow();
  }

  /** 当前时间落在本轮（cycle）的哪个窗口里。t = 本轮内的时间（秒），wid = 第几轮。 */
  winInfo(time = this.time) {
    const P = this.path;
    const cyc = P && P.cycle > 0 ? P.cycle : 0;
    if (!cyc) return { cyc: 0, t: 0, wid: 0, win: true };
    const t = ((time % cyc) + cyc) % cyc;
    const a = Array.isArray(P.win) ? P.win[0] : 0;
    const b = Array.isArray(P.win) ? P.win[1] : cyc * 0.5;
    return { cyc, t, wid: Math.floor(time / cyc), win: t >= a && t < b, a, b };
  }

  /** 开机对齐到时间窗（见构造函数末尾）。只在 time=0 时有意义。 */
  initWindow() {
    const w = this.winInfo(0);
    this.fade = 0;
    if (w.win) {
      this.state = 'in';               // 窗口里：淡入 → 走
      this._startedWin = w.wid;        // 记成"这一轮已经在走了"，走完不会在同一窗口再走一趟
    } else {
      this.state = 'wait';             // 窗口外：完全不出现（fade=0 + 不提交绘制）
    }
    this.pauseArmed = undefined;   // 惰性：等 layout 解析出 pause.at 之后再掷（见 _pathStep）
    this.pauseDone = false;
    this.pauseT = 0;
    return this;
  }

  /** 路过停顿的三段时长（秒）。decel 写 0 = 用停步片段自己的长度（那一段就是"走两步站定"）。 */
  pauseTiming() {
    const pc = this.pauseCfg;
    if (!pc) return null;
    const clipDur = this.motion && this.motion.stopDuration ? this.motion.stopDuration(this.speed || 1) : 1.7;
    const decel = pc.decel > 0 ? pc.decel : clipDur;
    const dwell = Math.max(0, pc.dwell ?? 1.0);
    const accel = Math.max(0.05, pc.accel ?? 0.7);
    return { decel, dwell, accel, total: decel + dwell + accel, clipDur };
  }

  /** 这一趟要不要停：**每趟真随机**（用户选的口径："自然，但每次播都不一样"）。
   *  要可复现就用覆盖：调参台的「触发 = 必停 / 不停」，或 `?pause=always|never|<0..1>`
   *  —— 那两个不改数据、只改运行期，出图时钉死用。 */
  _rollPause(wid) {
    const pc = this.pauseCfg;
    if (!pc || !(pc.at > 0)) return false;
    const ov = this.pauseOverride;
    if (ov === 'always') { this.pauseRoll = 0; return true; }
    if (ov === 'never') { this.pauseRoll = 1; return false; }
    const chance = Number.isFinite(+ov) ? +ov : (pc.chance ?? 0.3);
    if (chance >= 1) { this.pauseRoll = 0; return true; }
    if (chance <= 0) { this.pauseRoll = 1; return false; }
    this.pauseRoll = Math.random();
    return this.pauseRoll < chance;
  }

  setMotion(m, opts = {}) {
    if (this.motion && this.motion.exit) this.motion.exit(this.sk, this);
    this.motion = m;
    if (m && m.enter) m.enter(this.sk, this, opts);
    return this;
  }

  /** 路径状态机：walk → out（淡出）→ wait（隐身等待）→ in（淡入）→ walk。
   *  淡出用现有的 uFade 通道（逐点丢弃），不引入半透明混合，不破坏"不透明点云"的渲染约定。
   *
   *  ★ 2026-11-21 加了**时间窗**（path.cycle / path.win）：
   *  街上那条走廊只有 0.6 m 宽，两具相向的人横向让不开，所以改成"同一时刻只有一具在线"：
   *      path.cycle = 22        一轮总长（秒）
   *      path.win   = [11, 22]  本轮里这具**该出现**的时间窗（剩下的时间隐身）
   *  窗内只走**一趟**（不是无限循环），走完就淡出等到下一轮；窗外淡出并站在原地。
   *  不写 cycle 的老 NPC 行为一个字都没变（还是 fadeOut → pause → fadeIn 无限循环）。 */
  _pathStep(dt) {
    const P = this.path;
    if (!P) return;
    const fo = P.fadeOut ?? 0.4, pa = P.pause ?? 3.0, fi = P.fadeIn ?? 0.5;
    const w = this.winInfo();
    const cyc = w.cyc, win = w.win, wid = w.wid;
    if (this.state === 'walk') {
      this.fade = 1;
      // 路过停顿优先判：走到"停点 − 减速距离"就进 pause（减速走过的距离是 v·decel/2）。
      const PT = this.pauseTiming();
      if (this.pauseArmed === undefined) this.pauseArmed = this._rollPause(w.wid);   // 每趟只掷一次
      if (this.pauseArmed && !this.pauseDone && PT && this.pauseCfg.at > 0) {
        // 触发口径：有 afterGaze 就是"注视线开始之后 afterGaze 秒"（用户要的"提前两步停"），
        // 否则回退到"走到 at − v·decel/2 开始减速"。前者天然更靠前 —— 注视线在 2.7 m 外就开了。
        const ag = this.pauseCfg.afterGaze;
        const byGaze = Number.isFinite(ag) && this.gazeStartAt != null;
        const byDist = this.travel >= this.pauseCfg.at - (this.speed || 1) * PT.decel * 0.5;
        if (byGaze ? (this.time - this.gazeStartAt >= ag) : byDist) {
          this.state = 'pause'; this.pauseT = 0; this.pauseP = 0; this._accelAsked = false;
          this.fade = 1;
          return;
        }
      }
      // 到终点之前留出一段**停步**距离：smoothstep 减速走过的距离是 v·T/2，
      // 这样他正好停在 path.length 上（而不是"走到一半原地溶解"）。
      // 时长默认取停步片段自己的长度（2.2 s 左右），props 的 path.stop 可以覆盖或关掉（0）。
      const len = P.length ?? 4;
      const stopDur = P.stop ?? (this.motion && this.motion.stopDuration ? this.motion.stopDuration(this.speed) : 1.0);
      if (stopDur > 0.01 && this.travel >= len - (this.speed || 1) * stopDur * 0.5) {
        this.state = 'stop'; this.stopT = 0; this.stopP = 0; this.didStop = true;
      } else if (this.travel >= len || (cyc && !win)) {
        // 窗一关就走"淡出"，哪怕还没走到终点（保证不拖进别人的窗口；
        // 这种情况**不做停步**——他该消失，不该在别人窗口里慢慢站定）
        this.state = 'out'; this.timer = 0;
      }
    } else if (this.state === 'stop') {
      // 停步：姿态交给 motion 的停步片段，这里只负责计时；走完淡出。
      const dur = Math.max(0.05, P.stop ?? (this.motion && this.motion.stopDuration ? this.motion.stopDuration(this.speed) : 1.0));
      this.stopT = (this.stopT || 0) + dt;
      this.stopP = Math.min(1, this.stopT / dur);
      this.fade = 1;
      if (this.stopT >= dur) { this.state = 'out'; this.timer = 0; }
    } else if (this.state === 'pause') {
      // 路过停顿：减速 → 驻足 → 再起步（见 gait.js 里三段的映射）。走完回 walk 接着走。
      const T = this.pauseTiming();
      if (!T) { this.state = 'walk'; }
      else {
        this.pauseT = (this.pauseT || 0) + dt;
        this.pauseP = Math.min(1, this.pauseT / T.total);
        this.fade = 1;
        // 进入"再起步"那一帧：请求 motion 把步态相位对齐到最近的触地方 —— 那时姿态权重还是
        // 站定姿势（看不见），对齐了第一脚才不会飘。
        if (!this._accelAsked && this.pauseT >= T.decel + T.dwell) {
          this._accelAsked = true;
          this._snapPhase = true;
        }
        if (this.pauseT >= T.total) {
          this.state = 'walk';
          this.pauseDone = true;
          this._accelAsked = false;
          // 再起步之后"再瞟几眼"（props: pause.glance = [[t0,t1], …]，单位秒，相对起步）
          const gl = this.pauseCfg && this.pauseCfg.glance;
          if (Array.isArray(gl) && gl.length) { this._glance = gl; this._glanceT = 0; }
        }
      }
    } else if (this.state === 'out') {
      this.timer += dt;
      // 缓出：smoothstep（两端导数为 0）比线性舒服得多；配合着色器里的**逐点丢弃**
      // （uFade 和每点哈希比大小），看起来就是"粒子一颗颗散掉"，而不是整块变透明。
      const k = Math.min(1, this.timer / fo);
      this.fade = 1 - k * k * (3 - 2 * k);
      if (this.timer >= fo) { this.state = 'wait'; this.fade = 0; this.timer = 0; this.resetPath(); }
    } else if (this.state === 'wait') {
      this.fade = 0;
      this.timer += dt;
      // 有 cycle：本轮还没起过步才放行（否则一趟走完会在同一个窗口里再走一趟）
      const ready = cyc ? (win && this._startedWin !== wid) : (this.timer >= pa);
      if (ready) {
        this.state = 'in'; this.timer = 0; this._startedWin = wid;
        this.pauseArmed = undefined;              // 这一趟重新掷骰（惰性，在 _pathStep 里）
        this.gazeStartAt = null;
        this.pauseDone = false; this.pauseT = 0; this._snapPhase = false;
      }
    } else if (this.state === 'in') {
      this.timer += dt;
      const k = Math.min(1, this.timer / fi);
      this.fade = k * k * (3 - 2 * k);          // 缓入：同样 smoothstep
      if (this.timer >= fi) { this.state = 'walk'; this.fade = 1; }
    }
  }

  /** 回到路径起点（重走）。 */
  resetPath() {
    this._justReset = true;      // gait.js 看到它就重新开始一次"从 rest 混入"
    this.laps = 0;
    this.phase = 0;
    this.travel = 0;
    this.stopT = 0;
    this.stopP = 0;
    this.didStop = false;
    this.pauseT = 0;
    this.pauseP = 0;
    this.pauseArmed = undefined;
    this.gazeStartAt = null;
    this._glance = null;
    this._snapPhase = false;
    this._accelAsked = false;
    this.last = undefined;
    this.origin.copy(this.baseOrigin);
  }

  /** 视野：她**自己**看到的东西。每帧用当前朝向算夹角，不是按"走了几米"判断。
   *  · 夹角 < enterDeg 且在近距内 → 开始看；夹角 > exitDeg 或走远了 → 松开（带迟滞）
   *  · 转头按 Chest 15% / Neck 35% / Head 50% 分层 —— 真人不是只拧脖子
   *  · 同时给出 speedScale（默认 1.05 → 0.86），走路的 motion 自己会乘上去 */
  _gaze(dt) {
    const g = this.gaze;
    const tgt = _v.set(g.target[0], g.target[1], g.target[2]).sub(this.origin);
    const up = tgt.dot(UP);                             // 目标比她高多少
    tgt.addScaledVector(UP, -up);                       // 只留水平分量
    const dist = tgt.length();
    this.gazeDist = dist;
    if (dist > 1e-3) {
      _gr.crossVectors(UP, this.fwd).normalize();       // 她的右手方向（与 layout 的 basis 一致）
      const cf = tgt.dot(this.fwd) / dist;
      const cr = tgt.dot(_gr) / dist;
      this.gazeAngle = Math.atan2(cr, cf) * 180 / Math.PI;
    } else {
      this.gazeAngle = 0;
    }
    const a = Math.abs(this.gazeAngle);
    const enter = g.enterDeg ?? 60, exit = g.exitDeg ?? 110;
    const nearM = g.nearM ?? 3.0, farM = g.farM ?? 3.8;
    // 两路都带迟滞：角度放松到 exit、距离放松到 farM 才松开，避免在阈值上抖
    let on = (this.gazeOn ? a < exit : a < enter) && (this.gazeOn ? dist < farM : dist < nearM);

    // "再起步之后再看几眼"：`pause.glance = [[t0,t1], …]`（相对起步的秒数），
    // 在这些窗口里**强制**看，窗口之间强制不看 —— 于是自然形成"瞟一眼 / 移开 / 又瞟一眼"。
    // 复用下面那套分层转头，不另写一套角度（免得两套叠在一起把脖子拧断）。
    if (this._glance) {
      const t = (this._glanceT += dt);
      const wins = this._glance;
      on = wins.some(([t0, t1]) => t >= t0 && t < t1);
      if (t > wins[wins.length - 1][1] + 0.4) this._glance = null;   // 之后交还给正常迟滞
    }
    // 注视线**这一次**从"没在看"变成"在看"的时刻：路过停顿用它当触发基准（+afterGaze 秒）
    if (on && !this.gazeOn && this.gazeStartAt == null) this.gazeStartAt = this.time;
    this.gazeOn = on;

    const ease = Math.max(0.15, g.ease ?? 1.2);
    const w = dt > 0 ? Math.min(1, dt * 2 / ease) : 0;
    this.gazeW += ((this.gazeOn ? 1 : 0) - this.gazeW) * w;
    if (this.gazeW < 1e-3) this.gazeW = 0;

    this.speedScale = 1 - (1 - (g.speedScale ?? 0.82)) * this.gazeW;

    if (this.gazeW <= 1e-3) return;
    const yawMax = g.yawMax ?? 50;
    const yaw = Math.max(-yawMax, Math.min(yawMax, this.gazeAngle)) * this.gazeW;
    // 目标在她眼睛上方时 up>0 → 抬头。模型空间 +X 旋转是"低头"，所以取负。
    const pitchMax = g.pitchMax ?? 10;
    const pit = Math.max(-pitchMax, Math.min(pitchMax, Math.atan2(up, Math.max(dist, 0.2)) * 180 / Math.PI)) * this.gazeW;
    this.sk.rotateWorld('Chest', Z_AXIS, yaw * 0.15);
    this.sk.rotateWorld('Neck', Z_AXIS, yaw * 0.35);
    this.sk.rotateWorld('Head', Z_AXIS, yaw * 0.50);
    this.sk.rotateWorld('Neck', X_AXIS, -pit * 0.4);
    this.sk.rotateWorld('Head', X_AXIS, -pit * 0.6);
  }

  /** 每帧；nowMs 用与 layout.updateFrames 同一个时钟（wall clock，暂停/切后台都不会漂）。
   *  frozen=true（?freeze=1）时不推进时间、不推进路径状态机，姿势停在上一帧 ——
   *  否则出 A/B 对比图时 NPC 还在走/搅锅，"逐像素可比"就不成立。 */
  update(nowMs, frozen = false) {
    const t = nowMs / 1000;
    // paused：调参台按的"暂停"（?tune=walk 的按钮）。姿势、走位、转头全部停住，
    // 但和 frozen 的区别是它随时能按回来 —— 而且**时间戳照常推进**（this.last 每帧都写），
    // 否则解除暂停的那一帧会一次性吃掉整段暂停时长，人直接瞬移。
    const hold = frozen || this.paused;
    const dt = (hold || this.last === undefined) ? 0 : Math.min(0.05, Math.max(0, t - this.last));
    this.last = t;
    if (!hold) this.time += dt;

    this.sk.reset();
    // 隐身等待期间不要推进相位，否则淡入时人已经走到半路了
    if (this.motion) {
      this.motion.apply(this.sk, this, (hold || this.state === 'wait') ? 0 : dt);
    }
    // 位移 → 世界：沿这个人的"前方向"推 uOrigin。
    // 注意用的是 layout 给的**世界**前向（已投影到 UP 平面），不是 rig.json 里的模型空间 up
    // ——2026-11-17 踩过：拿模型空间的 (0,0,1) 去投影世界方向，直接把方向投成零向量，
    // 结果 travel 一直在涨、人却纹丝不动。
    // 放在 _gaze 之前：视野读的是"这一帧她在哪"，晚一帧会让减速和转头对不上位置。
    this.origin.copy(this.baseOrigin).addScaledVector(this.fwd, this.travel);
    // 起点/终点高度不同时（path.dh ≠ 0）沿路径线性升降。
    // 为什么不是"直接给两根端点"：fwd 已经投到 ⊥UP 的平面上了，所以**水平方向**天然贴着
    // 地面走（地面本身就是 ⊥UP 的平面，见 gfx/lightrig 的 ground.n）；只有起点和终点
    // 人为差一个高度时才需要这一段。dh 正 = 终点比起点高。
    const P0 = this.path;
    if (P0 && P0.dh) {
      const L0 = Math.max(0.01, P0.length || 0.01);
      this.origin.addScaledVector(UP, P0.dh * Math.min(1, Math.max(0, this.travel / L0)));
    }

    // 视野：在 motion 摆完姿势之后、最终 FK 之前叠加转头 + 减速。
    if (this.gaze && !hold) this._gaze(dt);
    this._pathStep(hold ? 0 : dt);
    this.sk.update();          // FK + 蒙皮矩阵（必须每帧一次，否则摆的姿势不出画面）
    return this;
  }
}
