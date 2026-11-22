// 背街车辆（A 方案）：沿背街车道行驶 + 接触暗部 + 车流声起止
import * as THREE from 'three';
import { RIG } from '../gfx/lightrig.js';
import { CONFIG } from '../core/config.js';
import { clipStartSec, gainForPass } from './vehicle-audio.js';

// 世界上方（Y 向下，所以 UP 是"上"）。朝向计算要用**世界 up**，
// 不能用相机的 up —— 相机一低头，"水平"就歪了（代理阴影那会儿踩过同一个坑）。
const UP = new THREE.Vector3().fromArray(RIG.up || [0, -1, 0]).normalize();

export class Vehicle {
  constructor(rec, { from, to, dur = 6.0, forceNow = false, audio = null, audioCfg = null, getEye = null, getForward = null }) {
    this.rec = rec;
    this.pts = rec.pts;
    // 车声（2026-11-21）：走 act2 自己的音频引擎（和聆听同一个 playWindow），
    // **不走外壳**——那条 postMessage 用的 bus 'street' 在 shell 的总线表里不存在，一直被丢。
    this.audio = audio;
    this.audioCfg = audioCfg;
    this.getEye = getEye;          // () => view.eye（吃面时眼位会动，不能用构造时的快照）
    this.getForward = getForward;  // () => 正面（世界向量）
    this.passIndex = 0;            // 第几趟经过（音量循环用）
    this._audioAt = null;          // 这一趟车声该在什么时刻响（performance.now 基准）
    this._audioGain = 1;
    this._audioFired = false;
    this._audioHandle = null;
    // 车身平面尺寸从点云 bbox 自适应：换车（大运 → 校车）不用改这里。
    // 局部 +X = 车长、+Y = 车宽、Z 向上（与 props.json 的 space:local 约定一致）。
    {
      const pos = rec.pts.geometry.getAttribute('position');
      let hx = 0.1, hy = 0.1;
      for (let i = 0; i < pos.count; i++) {
        const ax = Math.abs(pos.getX(i)), ay = Math.abs(pos.getY(i));
        if (ax > hx) hx = ax;
        if (ay > hy) hy = ay;
      }
      this.halfL = hx;      // 半车长
      this.halfW = hy;      // 半车宽
    }
    // 路径坐标只由 main 定义（绝对世界坐标），不叠加 props.at
    this.from = from.clone();
    this.to = to.clone();
    this.dur = dur;
    this.next = forceNow ? 0 : performance.now() + 4000 + Math.random() * 6000;
    this.t0 = null;
    this.fade = 0;
    // 淡入淡出占全程的比例：进场 12%、退场从 86% 起。
    // 目的不是好看，是**遮住"凭空出现/消失"**——尤其校车有 4.9 m 长，
    // 在 7.6 m 的路径上，车头进画和车尾出画差不了几帧。
    this.fadeInK = 0.12;
    this.fadeOutK = 0.86;
    this.pts.visible = false;
    this._rnd = () => 15000 + Math.random() * 10000;
    const SR = this.halfL * 1.19;   // 影子椭圆半长（比车身略大一圈）
    const SW = this.halfW * 1.19;   // 影子椭圆半宽
    const LAMP = this.halfL * 0.95; // 车灯在本地 ±X 的位置

    // 接触暗部（车底影）：暗色椭圆点云，跟随车身
    const N = 220;
    const pos = new Float32Array(N * 3);
    const pack = new Uint8Array(N * 4);
    const sb = 237;   // spacing≈0.08m
    let s = 1234567;
    const rnd = () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    for (let i = 0; i < N; i++) {
      const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd());
      pos[i * 3] = r * SR * Math.cos(a);
      pos[i * 3 + 1] = r * SW * Math.sin(a);
      pos[i * 3 + 2] = 0;
      pack[i * 4] = 6; pack[i * 4 + 1] = 6; pack[i * 4 + 2] = 7; pack[i * 4 + 3] = sb;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aPacked', new THREE.BufferAttribute(pack, 4, true));
    const mat = rec.pts.material.clone();
    mat.uniforms.uDrift.value = 0;
    mat.uniforms.uOrigin.value.copy(from);
    this.shadow = new THREE.Points(g, mat);
    this.shadow.frustumCulled = false;
    this.shadow.visible = false;

    // 车灯地面倒影：沿行驶方向拉长的竖向光带（前灯暖白 + 尾灯弱红）
    const RN = 160;
    const rp = new Float32Array(RN * 3);
    const rpack = new Uint8Array(RN * 4);
    let r2 = 987654321;
    const rnd2 = () => (r2 = (r2 * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    for (let i = 0; i < RN; i++) {
      const front = i < RN * 0.72;
      const t = rnd2();
      const x0 = front ? LAMP : -LAMP;
      const dir = front ? 1 : -1;            // 本地 +x 是车头，世界 -x = 行驶方向
      const len = front ? (1.2 + t * 0.8) : (0.8 + t * 0.6);   // 前灯 1.2–2.0m，尾灯 0.8–1.4m
      rp[i * 3] = x0 + dir * len;
      // 离车灯越远越宽（透视扩散）
      rp[i * 3 + 1] = (rnd2() - 0.5) * (0.18 + 0.55 * t);
      rp[i * 3 + 2] = 0;
      const fade = 1.0 - 0.72 * t;            // 远端更暗
      if (front) {
        rpack[i * 4] = Math.min(255, Math.round(230 * fade));
        rpack[i * 4 + 1] = Math.min(255, Math.round(190 * fade));
        rpack[i * 4 + 2] = Math.min(255, Math.round(135 * fade));
      } else {
        rpack[i * 4] = Math.min(255, Math.round(130 * fade));
        rpack[i * 4 + 1] = Math.min(255, Math.round(16 * fade));
        rpack[i * 4 + 2] = Math.min(255, Math.round(12 * fade));
      }
      rpack[i * 4 + 3] = 200;                // size ≈0.02m 点
    }
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.BufferAttribute(rp, 3));
    rg.setAttribute('aPacked', new THREE.BufferAttribute(rpack, 4, true));
    const rmat = rec.pts.material.clone();
    rmat.uniforms.uDrift.value = 0;
    rmat.uniforms.uOrigin.value.copy(from);
    rmat.uniforms.uDotRatio.value = 1.0;
    rmat.transparent = true;
    rmat.depthWrite = false;
    rmat.depthTest = false;
    rmat.renderOrder = 5;
    rmat.blending = THREE.AdditiveBlending;
    this.reflection = new THREE.Points(rg, rmat);
    this.reflection.frustumCulled = false;
    this.reflection.visible = false;
    // 朝向最后统一算：起点一横移，路径方向就变了，车头必须跟着变
    this._aim();
  }

  /** 车头朝向 = from→to 这条向量。
   *  ★ 模型长轴在局部 +X；layout 的 uBasis 三列 = (r, −f, up)，
   *    所以直接把 r 设成行进方向、f = r×UP 就完事 —— 不需要反算 yaw，
   *    起点怎么挪（后延/横移）朝向都自动跟得上。
   *  ★ shadow / reflection 是 clone 出来的材质，各有各的 uBasis，三件都要写。 */
  _aim() {
    const dir = new THREE.Vector3().subVectors(this.to, this.from);
    dir.addScaledVector(UP, -dir.dot(UP));          // 投到地面
    if (dir.lengthSq() < 1e-8) return;
    dir.normalize();
    const r = dir;
    const f = new THREE.Vector3().crossVectors(r, UP).normalize();
    for (const p of [this.pts, this.shadow, this.reflection]) {
      const u = p && p.material && p.material.uniforms && p.material.uniforms.uBasis;
      if (!u) continue;
      u.value.set(r.x, -f.x, UP.x,
                  r.y, -f.y, UP.y,
                  r.z, -f.z, UP.z);
    }
  }

  _audio(action) {
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({ v: 1, type: 'audio', act: 'act2', payload: { bus: 'street', id: 'car_pass', action, gain: 0.5, pan: this._pan ?? -0.8 } }, '*');
      }
    } catch (e) { /* 静音降级 */ }
  }

  /**
   * 排这一趟的车声：算出"该在第几秒响"，并按 3 趟循环取这一趟的音量。
   *
   * 对齐口径（导演 2026-11-21）：音频**最响的那一刻** = 车**正好在用户正后方**那一刻。
   * 所以起点 = t(正后方) − (音频最响处相对窗口起点的偏移)，全部按当前几何现算
   * （路径被 `?tune=veh` 改过、吃面时眼位动过都算得对）。
   */
  _scheduleAudio(t) {
    this._audioFired = false;
    this._audioAt = null;
    const cfg = this.audioCfg;
    const on = !!(cfg && cfg.enabled !== false && this.audio && cfg.src);
    if (!on) return;
    // 音量循环：每 3 趟一个周期（20% / 95% / 60%），见 config.js 的 vehicleAudio.gains
    this._audioGain = gainForPass(this.passIndex, cfg.gains) * (cfg.gain ?? 1);
    this.passIndex++;
    const eye = this.getEye ? this.getEye() : null;
    if (!eye) return;
    const fwd = this.getForward ? this.getForward() : RIG.forward;
    const al = clipStartSec({
      from: [this.from.x, this.from.y, this.from.z],
      to: [this.to.x, this.to.y, this.to.z],
      dur: this.dur,
      eye,
      forward: fwd,
      peakSec: cfg.peakSec ?? 0,
      windowFrom: cfg.from ?? 0,
    });
    if (!al) return;
    this._audioAt = t + al.startSec * 1000;
    this._behindSec = al.behindSec;
    this._gapDeg = al.gapDeg;
    // 调试读数：?vehicleNow=1 时在控制台看 __vehicleAudio
    window.__vehicleAudio = {
      pass: this.passIndex, gain: +this._audioGain.toFixed(2),
      startSec: +al.startSec.toFixed(2), behindSec: +al.behindSec.toFixed(2),
      gapDeg: +al.gapDeg.toFixed(2), distAtBehind: +al.distAtBehind.toFixed(2),
    };
  }

  /** 到点就响一次（每趟只响一次；decode 是异步的，首趟可能晚 100 ms 左右，之后走缓存） */
  _tickAudio(now) {
    if (this._audioFired || this._audioAt == null) return;
    if (now < this._audioAt) return;
    // 页面被切走/卡顿导致错过整趟：别再补一声
    if (this.t0 != null && now > this.t0 + this.dur * 1000 + 2000) { this._audioFired = true; return; }
    // 音频上下文还没跑起来（单幕打开、玩家还没点过任何东西）：这一趟干脆不响。
    // 否则会在解锁的那一刻把排队的几趟一起放出来（听起来像"炸一下"）。
    const ctx = this.audio && this.audio.backend && this.audio.backend.ctx;
    if (ctx && ctx.state !== 'running') { this._audioFired = true; return; }
    this._audioFired = true;
    const cfg = this.audioCfg;
    const fadeK = Math.max(0.05, Number.isFinite(+CONFIG.mix?.fade) ? +CONFIG.mix.fade : 1);
    try {
      const p = this.audio.playWindow({
        src: cfg.src, from: cfg.from ?? 0, dur: cfg.dur ?? null,
        gain: this._audioGain,
        // 起音不是零 → 不给斜坡会"咔"；尾巴也不完全归零 → 同理。
        // 另外乘总控的 CONFIG.mix.fade（MIX 台最上面那条"总淡化"）。
        fadeIn: (cfg.fadeIn ?? 0) * fadeK,
        fadeOut: (cfg.fadeOut ?? 0) * fadeK,
      });
      if (p && p.then) p.then((h) => { if (h) this._audioHandle = h; }).catch(() => {});
    } catch (e) { /* 静音降级：没引擎/没文件都不影响车跑 */ }
  }

  /** 换路径（调参台实时改起点用）。跑着改也安全：下一帧按新的 from/to/dur 重新插值。 */
  setPath({ from, to, dur }) {
    if (from) this.from.copy(from);
    if (to) this.to.copy(to);
    if (dur) this.dur = Math.max(0.3, dur);
    this._aim();                    // 方向变了，车头跟着变
    if (this.t0 === null) return;
    this.pts.material.uniforms.uOrigin.value.copy(this.from);
    this.shadow.material.uniforms.uOrigin.value.copy(this.from);
    this.reflection.material.uniforms.uOrigin.value.copy(this.from);
  }

  /** 把淡入淡出同时写到本体 / 车底影 / 地面光带，并统一决定显隐。
   *  ⚠ 三件是**各自独立的材质**（shadow/reflection 是 clone 出来的），
   *  只改本体的话，车身淡出了影子还留在原地 —— 必须一起写。
   *  ⚠ 显隐也要每帧写：layout.updateFrames 会按 props.json 的 visible:false
   *  把这一件强制关掉，只有车辆自己知道"这一趟正在跑"。 */
  _applyFade(f) {
    this.fade = f;
    this.pts.userData.fade = f;
    this.shadow.userData.fade = f;
    this.reflection.userData.fade = f;
    const on = f > 0.001;
    this.pts.visible = on;
    this.shadow.visible = on;
    this.reflection.visible = on;
  }

  _kick(t) {
    this.t0 = t;
    this.pts.material.uniforms.uOrigin.value.copy(this.from);
    this.shadow.material.uniforms.uOrigin.value.copy(this.from);
    this.reflection.material.uniforms.uOrigin.value.copy(this.from);
    this._applyFade(0);            // 从全透明开始，靠后面的淡入补上
    this._audio('play');
    this._scheduleAudio(t);        // 车声：排到"正好在用户正后方"那一刻
  }

  update(now) {
    if (this.t0 === null) {
      if (now >= this.next) this._kick(now);
      return;
    }
    this._tickAudio(now);
    const k = Math.min(Math.max((now - this.t0) / 1000 / this.dur, 0), 1);
    // 淡入 / 淡出：两端各留一段，盖住"凭空出现 / 凭空消失"。
    // 用 uFade 的逐点溶解（NPC 换装同一套），点径不变，所以过程中不会漏孔。
    const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    const fade = ss(0, this.fadeInK, k) * (1 - ss(this.fadeOutK, 1, k));
    this._applyFade(fade);
    const e = Math.pow(k, 1.8);
    const u = this.pts.material.uniforms.uOrigin.value;
    u.copy(this.from).lerp(this.to, e);
    u.y += Math.sin(Math.PI * e) * 0.01;
    this.shadow.material.uniforms.uOrigin.value.copy(u);
    this.reflection.material.uniforms.uOrigin.value.copy(u);
    // 声像平移：把当前车心投影到路径 from→to，t∈[0,1] 映射 pan −0.8 → +0.8（右为正）。
    // 不要写死 12/14：路径由 main.js 给，这里只做投影，换路线不用改这行。
    const dx = this.to.x - this.from.x, dz = this.to.z - this.from.z;
    const l2 = dx * dx + dz * dz || 1;
    const nx = Math.min(1, Math.max(0, ((u.x - this.from.x) * dx + (u.z - this.from.z) * dz) / l2));
    this._pan = -0.8 + 1.6 * nx;
    window.__carPan = this._pan;   // 调试/采样
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({ v: 1, type: 'audio', act: 'act2', payload: { action: 'pan', id: 'car_pass', pan: this._pan, fade: 60 } }, '*');
      }
    } catch (e) { /* 静音降级 */ }
    if (k >= 1) {
      this._applyFade(0);
      this.t0 = null;
      this.next = now + this._rnd();
      this._audio('stop');
    }
  }
}
