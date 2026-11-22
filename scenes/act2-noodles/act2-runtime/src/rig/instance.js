// 一个「会动的人」：骨架 + 行为（motion） + 走路位移。
//
// 职责边界：
//   Skeleton  只管 FK / 蒙皮矩阵
//   motion    （walk.js / idle.js …）只管摆姿势
//   RigInstance 管时间、位移、可见性这些"这个人的状态"
import * as THREE from 'three';
import { RIG } from '../gfx/lightrig.js';
import { lookTarget } from './eye.js';

const _v = new THREE.Vector3();
// 世界 up（Y 向下，所以 UP 是"上"）。和 proxy-shadow / groundshadow 用的是同一个。
const UP = new THREE.Vector3().fromArray(RIG.up || [0, -1, 0]).normalize();
const Z_AXIS = new THREE.Vector3(0, 0, 1);   // 模型空间：z 向上
const X_AXIS = new THREE.Vector3(1, 0, 0);   // 模型空间：x 向右（俯仰轴）
const _g = new THREE.Vector3();
const _gr = new THREE.Vector3();
const _hv = new THREE.Vector3();      // 站姿叠加层：目标点（世界→她自己）
const _hm = new THREE.Vector3();      // 站姿叠加层：目标点（模型空间）
const RAD2DEG = 180 / Math.PI;
const lerpN = (a, b, t) => a + (b - a) * t;
const sstep = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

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

    // ★ 2026-11-21 晚：**事件驱动的窗口**（橙袄姑娘）。
    //   以前的窗口只认 path.cycle / path.win（按时间排点，到点自己上场）；她这一场由
    //   **玩家干了什么**决定，所以时间不再写在 path 里，而是写成一串"等谁"：
    //     出现：听完了阿姨第 1 段 +1 s     → walk-in.js 写 walkInAt
    //     站窗：走到柜台，站住，一直站到第 2 段放完 → pause.hold.untilListen
    //     抬头：第 2 段一开始                → pause.lookAt（看阿姨的头，偏移 0）
    //     收尾：放完 + releaseAfter 继续走，走完淡出，不回来 → path.once
    //   这一层只放**数据**和**运行期开关**；谁来按开关是 rig/walk-in.js（listen 事件层）的事。
    this.cueCfg = (pr.motion && pr.motion.cue) || null;                            // { when, onListen, after }
    this.holdCfg = (pr.motion && pr.motion.pause && pr.motion.pause.hold) || null; // { untilListen, releaseAfter }
    this.lookAtCfg = (pr.motion && pr.motion.pause && pr.motion.pause.lookAt) || null;
    this.standCfg = (pr.motion && pr.motion.stand) || null;                        // 站姿：呼吸 / 扭头张望
    this.walkInAt = null;        // 出现时刻（inst.time 口径）；由 walk-in.js 写
    this.holdT = 0;              // 站窗已经站了多久（秒）——站姿动作的相位
    this.holdDone = false;       // 站窗结束（放行第二段）
    this.holdReleaseAt = null;   // 事件层给的放行时刻（inst.time）
    this.standing = false;       // 这一帧在站窗里（站姿叠加层用）
    this.headLookWant = 0;       // 1 = 抬头看 lookAt.npc（事件层写）
    this._headW = 0;             // 抬头权重（平滑后）
    this._standW = 0;            // 站姿叠加层权重（平滑后）
    this.gone = false;           // 演完而且"不再出现"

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
    if (this.path && (this.path.cycle > 0 || this.cueCfg)) this.initWindow();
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
    // 有 cue 的（事件驱动）：**不由时间窗决定**，先藏着，等着被叫。
    if (this.cueCfg) {
      this.fade = 0;
      this.state = 'wait';
      this.pauseArmed = undefined;
      this.pauseDone = false;
      this.pauseT = 0;
      return this;
    }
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

  /** 路过停顿的三段时长（秒）。decel 写 0 = 用停步片段自己的长度（那一段就是"走两步站定"）。
   *  ★ 有 `hold`（站窗）时，中间那段"驻足"不是常数，而是**一直站到事件来**：
   *     还没放行 → 拿 1e3 s 当上界（pauseT 永远够不着 → gait 一直停在驻足段、spScale = 0）；
   *     放行之后 → 换成"已经站了多久"，于是 t 正好落在 D+W 的边界上，立刻进"再起步"。 */
  pauseTiming() {
    const pc = this.pauseCfg;
    if (!pc) return null;
    const clipDur = this.motion && this.motion.stopDuration ? this.motion.stopDuration(this.speed || 1) : 1.7;
    const decel = pc.decel > 0 ? pc.decel : clipDur;
    const accel = Math.max(0.05, pc.accel ?? 0.7);
    const hold = !!pc.hold;
    const dwell = hold
      ? (this.holdDone ? Math.max(0, this.holdT) : Math.max(0, this.holdT) + 1e3)
      : Math.max(0, pc.dwell ?? 1.0);
    return { decel, dwell, accel, total: decel + dwell + accel, clipDur, hold };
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
          this.holdT = 0;                    // 站窗的相位从"站定那一刻"重新起算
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
        this._holdTick(dt, T);                 // ★ 站窗：可能把"驻足"拉成"一直站到事件来"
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
          this.standing = false;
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
      if (this.timer >= fo) {
        this.fade = 0;
        // 一次性的人（path.once）：淡完就**永远不再出现**，连 resetPath 都不做 ——
        // 位置停在淡出的地方（画面上已经一个点都没有，但读数里还查得到她走完了）。
        if (P.once) { this.state = 'gone'; this.gone = true; this.timer = 0; }
        else { this.state = 'wait'; this.timer = 0; this.resetPath(); }
      }
    } else if (this.state === 'wait') {
      this.fade = 0;
      this.timer += dt;
      // 有 cue 的（事件驱动）：只等 walkInAt（出现时刻，由 walk-in.js 按聆听事件写）。
      // 有 cycle 的：本轮还没起过步才放行（否则一趟走完会在同一个窗口里再走一趟）。
      const ready = this.cueCfg
        ? (this.walkInAt != null && this.time >= this.walkInAt - 1e-6)
        : (cyc ? (win && this._startedWin !== wid) : (this.timer >= pa));
      if (ready) {
        this.state = 'in'; this.timer = 0; this._startedWin = wid;
        this.pauseArmed = undefined;              // 这一趟重新掷骰（惰性，在 _pathStep 里）
        this.gazeStartAt = null;
        this.pauseDone = false; this.pauseT = 0; this._snapPhase = false;
        this.holdDone = false; this.holdT = 0; this.holdReleaseAt = null;
      }
    } else if (this.state === 'in') {
      this.timer += dt;
      const k = Math.min(1, this.timer / fi);
      this.fade = k * k * (3 - 2 * k);          // 缓入：同样 smoothstep
      if (this.timer >= fi) { this.state = 'walk'; this.fade = 1; }
    } else if (this.state === 'gone') {
      this.fade = 0;                            // 演完了：不再出现，等量也保持 0
    }
  }

  /** 站窗（pause.hold）：走到柜台之后**一直站着**，等一个事件来放行（看 rig/walk-in.js）。
   *  减速段还没走完就先不站（姿势正在往停步片段混，站姿叠加层要等站定了再上）；
   *  放行之后马上交回"再起步"那一段（T.dwell 变成"已经站了多久"）。
   *  `standing` 给 instance 的站姿叠加层（呼吸 / 扭头张望 / 抬头看人）用。 */
  _holdTick(dt, T) {
    const H = this.holdCfg;
    if (!H || this.holdDone) { this.standing = false; return; }
    if (this.pauseT < T.decel) { this.standing = false; return; }   // 还在减速
    this.standing = true;
    this.holdT += Math.max(0, dt);
    // 放行：事件层写了 holdReleaseAt（= 那一刻 + releaseAfter），到点就交给"再起步"。
    if (this.holdReleaseAt != null && this.time >= this.holdReleaseAt - 1e-6) {
      this.holdDone = true;
      this.standing = false;
      this._accelAsked = false;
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

  // ---------------------------------------------------------------- 站窗叠加层
  //
  // 站着的那一段，姿势由 gait 的停步片段（末帧）给定 —— 那是一张**静止的照片**，没有呼吸。
  // 用户要的两件事都不能塞回 gait（它管走路，停步时 spScale = 0 什么都不推进），所以放在这里，
  // 和 _gaze 同一层：motion 摆完、FK 之前，往上加 Chest / Neck / Head 的旋转。
  //
  //   ① 呼吸：Spine + Chest 各一点点 X（±0.9°），相位是"站了多久"（holdT）。
  //   ② 发呆 / 向右扭头张望：一个循环 —— 发呆 dazeSec → 转向 lookRight（lookRightIn）
  //       → 停 lookRightSec → 转回（lookRightOut）。角度包络是 smoothstep，天然连续。
  //   ③ 抬头看人：事件层把 headLookWant 置 1，权重按 lookAt.in 秒线性涨到 1、按 lookAt.out 秒落回 0；
  //      角度**每帧现算**（抄 motions/seat.js 的 lookNpc：取那个人的头骨位置，偏移 lookAt.up 米）。
  //
  // 三个权重（_standW / _headW / 包络）都平滑，所以"开始走"那一下头不会啪一下回正。
  _standHead(dt) {
    const S = this.standCfg;
    const L = this.lookAtCfg;
    if (!S && !L) return;
    const sk = this.sk;
    const hi = sk.bone('Head');

    // 站姿层权重：站定才上，起步时 0.35 s 退掉
    const wantStand = (this.standing && hi >= 0) ? 1 : 0;
    const standRate = wantStand ? 1 / Math.max(0.05, S && S.in ? S.in : 0.5)
      : 1 / Math.max(0.05, S && S.out ? S.out : 0.35);
    this._standW = Math.max(0, Math.min(1, this._standW + (wantStand ? 1 : -1) * standRate * dt));

    // 抬头权重：按 lookAt.in / out 秒线性走
    const wantLook = this.headLookWant ? 1 : 0;
    // ⚠ `L && L.in ?? 0.5` 是**语法错误**（?? 不能和 && 直接混写，必须自己加括号）——
    //   2026-11-21 这一行让整个页面起不来（V8: Unexpected token '??'，所有 import 它的模块一起挂），
    //   浏览器里表现成"黑屏 / 什么都没加载"，很容易被当成"缓存"或"服务器"问题。
    const lookRate = 1 / Math.max(0.05, wantLook ? (L?.in ?? 0.5) : (L?.out ?? 0.9));
    this._headW = Math.max(0, Math.min(1, this._headW + (wantLook ? 1 : -1) * lookRate * dt));

    const sw = this._standW;
    const wl = this._headW;
    if (sw < 1e-3 && wl < 1e-3) return;
    if (hi < 0) return;

    // ① 发呆 / 扭头张望（站窗里自己循环；权重 sw）
    let turnR = 0, pitchD = 0;
    if (sw > 1e-3 && S) {
      const env = this._strayEnv(this.holdT || 0, S);
      turnR = (S.lookRight ?? 42) * env * sw;
      pitchD = lerpN(S.headDown ?? 2, S.lookRightPitch ?? -3, env) * sw;
      // 呼吸：Spine 带 60%、Chest 带 40%（只转上半身，脚不受影响）
      const br = (S.breath ?? 0.9) * Math.sin(2 * Math.PI * (S.breathHz ?? 0.22) * (this.holdT || 0)) * sw;
      if (Math.abs(br) > 1e-4) {
        sk.rotateWorld('Spine', X_AXIS, br * 0.6);
        sk.rotateWorld('Chest', X_AXIS, br * 0.4);
      }
      const sway = (S.sway ?? 0.7) * Math.sin(2 * Math.PI * (S.swayHz ?? 0.06) * (this.holdT || 0)) * sw;
      if (Math.abs(sway) > 1e-4) sk.rotateWorld('Chest', Z_AXIS, sway);
    }

    // ② 抬头看人（权重 wl）：把 ① 的角度朝"头 → 那个人的头"收过去
    //    ⚠ 乘 standW：她**不在站着**的时候不许抬头看（否则事件来早了她会边走边歪头）
    if (wl > 1e-3 && sw > 1e-3 && L && L.npc) {
      const aim = this._aimAtNpc(sk, hi, L);
      if (aim) {
        turnR = lerpN(turnR, aim.turnR, wl);
        pitchD = lerpN(pitchD, aim.pitchD, wl);
      }
    }

    // ③ 分层施加（真人不只拧脖子）：Chest 18% / Neck 42% / Head 40%
    if (Math.abs(turnR) > 1e-3) {
      sk.rotateWorld('Chest', Z_AXIS, -turnR * 0.18);
      sk.rotateWorld('Neck', Z_AXIS, -turnR * 0.42);
      sk.rotateWorld('Head', Z_AXIS, -turnR * 0.40);
    }
    if (Math.abs(pitchD) > 1e-3) {
      sk.rotateWorld('Neck', X_AXIS, pitchD * 0.42);
      sk.rotateWorld('Head', X_AXIS, pitchD * 0.58);
    }
    this.headDbg = { turn: +turnR.toFixed(1), pitch: +pitchD.toFixed(1), wl: +wl.toFixed(2), sw: +sw.toFixed(2) };
  }

  /** 扭头张望的包络 0..1：发呆 dazeSec → 转过去 in → 停 hold → 转回 out → 循环。 */
  _strayEnv(t, S) {
    const daze = Math.max(0, S.dazeSec ?? 6);
    const tin = Math.max(0.05, S.lookRightIn ?? 0.9);
    const thold = Math.max(0, S.lookRightSec ?? 2.0);
    const tout = Math.max(0.05, S.lookRightOut ?? 1.0);
    const cyc = daze + tin + thold + tout;
    if (!(cyc > 1e-3)) return 0;
    let x = ((t % cyc) + cyc) % cyc;
    if (x < daze) return 0;
    x -= daze;
    if (x < tin) return sstep(x / tin);
    x -= tin;
    if (x < thold) return 1;
    x -= thold;
    return 1 - sstep(Math.min(1, x / tout));
  }

  /** "她的头 → 那个人的头"的转角（度）。抄 motions/seat.js 的 _solveAim：
   *  · 正 = 向右转（和 stand.js 同一个口径：模型空间 +Z 正转是往**左**，所以这里存"向右"）
   *  · 俯仰正 = 低头（模型空间 +X 正转是低头，和 gait 的 headDown 同号）
   *  偏移 lookAt.up 是沿世界 UP 再往上多少米（0 = 正好是他的头骨根部）。 */
  _aimAtNpc(sk, headIdx, L) {
    const t = lookTarget(L.npc);
    if (!t) return null;
    const up = Number(L.up) || 0;
    const d = _hv.set(t.x + UP.x * up, t.y + UP.y * up, t.z + UP.z * up).sub(this.origin);
    // 世界 → 模型：x = (UP × f)（她的左手边，见 main.js 的 setLookTargetSource 同一个基），
    //                  y = −f（模型 +y 是"后"），z = UP
    _gr.crossVectors(UP, this.fwd).normalize();
    const dmx = d.dot(_gr), dmy = -d.dot(this.fwd), dmz = d.dot(UP);
    const hp = sk.pos(headIdx, _hm);
    const vx = dmx - hp.x, vy = dmy - hp.y, vz = dmz - hp.z;
    const yawLeft = Math.atan2(vx, -vy) * RAD2DEG;                          // 正 = 目标在她左手边
    const pitchUp = Math.atan2(vz, Math.max(1e-4, Math.hypot(vx, vy))) * RAD2DEG;
    const yawMax = Math.max(0, L.yawMax ?? 80);
    const pitchMax = Math.max(0, L.pitchMax ?? 30);
    return {
      turnR: Math.max(-yawMax, Math.min(yawMax, -yawLeft)),
      pitchD: Math.max(-pitchMax, Math.min(pitchMax, -pitchUp)),
    };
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
    // 隐身等待 / 已经演完（gone）期间不要推进相位，否则淡入时人已经走到半路了。
    // `path.fadeStand`：淡入的那 1~2 s 也**站着不动**（事件驱动的那具要"从原地淡入"，
    // 不能一边显形一边往前迈；设了它就在原地化出来，淡入完再走第一步）。
    const freezeIn = this.state === 'in' && !!(this.path && this.path.fadeStand);
    if (this.motion) {
      this.motion.apply(this.sk, this,
        (hold || this.state === 'wait' || this.state === 'gone' || freezeIn) ? 0 : dt);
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
    // 站窗叠加层（呼吸 / 扭头张望 / 抬头看人）：要读 _pathStep 刚定的 standing，
    // 所以放在它之后、FK 之前。
    if (!hold) this._standHead(dt);
    this.sk.update();          // FK + 蒙皮矩阵（必须每帧一次，否则摆的姿势不出画面）
    return this;
  }
}
