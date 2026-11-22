import * as THREE from 'three';
import { env } from '../env.js';
import { FogPass } from './fog.js';
import { GIPass } from './postfx/gi.js';
import { BloomPass } from './postfx/bloom.js';
import { AutoExposure } from './postfx/exposure.js';
import { BokehPass } from './pipeline/bokeh.js';
import { GPUProfiler } from './profiler.js';
import {
  FullscreenQuad, TargetSlot, OverrideRegistry, makeHDRTarget, internalSize,
} from './pipeline/graph.js';
import { createCompositeMaterial } from './pipeline/composite.js';
import { createFinalMaterial } from './pipeline/final.js';
import { OpticalStage } from './pipeline/optical.js';
import { installDomLens, lensMapUV as lensMapUVImpl, lensInverseUV as lensInverseUVImpl, domLensSnapshot } from './lensDom.js';

/**
 * 后期管线（v2 重写）—— 单源 HDR 链 + 显式分辨率策略 + 权威调试开关。
 *
 * 帧图（每帧固定顺序，没有隐式缓冲、没有双源混合）
 *   scene(HDR+MSAA+Depth)
 *     → GI(½)   ─┐
 *     → fog(½)  ─┤→ composite(满分辨率 HDR，夹逼上采样 + 消毒)
 *                ┘
 *     → optical: AA → DOF/bokeh → **一张** 满分辨率 HDR（rgb + coverage.alpha）
 *     → bloom（从 AA 后的清晰图取高光，链式降采样）
 *     → autoExposure（从 AA 后的清晰图测光，冻结时 dt=0）
 *     → final（桶形/色差/泛光/ACES/S 曲线/grade/量化/暗角/颗粒/扫描线/终局/sRGB）
 *
 * 与 v1 的结构性差别（详见 docs/渲染管线-v2.md）
 *   1) **单源取样**：final 只从 optical 的输出取色。v1 同时采样「锐利层 composite」与
 *      「模糊层 dof」再按 coverage 混；色差/畸变把同一像素的 R/G/B 分到三个 UV 上，
 *      混层的插值差就在明暗交界处放大成彩色串珠。
 *   2) **夹逼上采样**：GI 的加性贡献被夹到「本地直接光照上限」以内（composite.js）。
 *      ½ 分辨率缓冲里的一个亮纹素不会再把相邻暗像素顶成孤立亮点。
 *   3) **无隐式 mip**：所有模糊走显式降采样 pass（pipeline/pyramid.js + bokeh.js）。
 *      v1 依赖 RT 的 `generateMipmaps + textureLod`，多数机型上取回的仍是 level0。
 *   4) **调试开关权威**：`post.dofEnabled = false` 之类的赋值会登记为 override，
 *      之后 `setQualityTier()` 换档**不会**把它重新打开（v1 每次换档都重开，
 *      用户手写的开关几秒后就被吞掉，看起来「开关没用」）。
 *   5) **HDR 消毒**：写任何 HDR 目标前 clamp 到 [0, 65504]，NaN/Inf→0。
 *
 * 公开面（与 v1 逐项兼容，勿删）
 *   new Post(renderer); post.resize(w,h); post.render(scene, camera, dt, engine);
 *   post.fade / fadeLock / focus / binary / satScale / grain / vignette / exposureScale
 *   post.giEnabled / fogEnabled / dofEnabled / bloomEnabled / aaEnabled / exposureEnabled
 *   post.setQualityTier(t) / setResolutionScale(s) / qualityTier / resScale
 *   post.applyStory(p, unread, drained) / setStoryTime(t) / storyMode / frozen
 *   post.setDofBaseline(meters, strength01, phoneMeters?) / dofBaseline / phoneGrade()
 *   R15-B：post.setAutoFocus({lookMeters, phoneMeters, strength, phoneK?}) / clearAutoFocus() / autoFocusSnapshot()
 *           （真实距离自动对焦：看路=lookMeters、看手机=phoneMeters，phoneK 平滑混合；legacy setDofBaseline 仍兼容）
 *   post.setOrbOverlay(o) / orbOverlayCtx() / finalMat / compMat / aaMat
 *   post.setFinale({p, black}) / resetFinale() / finaleSnapshot()
 *   R14-V：post.setMessagePulse({id?,kind?,groupId?,at?,since|age?,center?,strength?}) / pulseSnapshot()
 *           post.setBatteryHud({level, pct, blackT, visible}) / batteryHudSnapshot()
 *           （final pass：轻微鱼眼 + bodycam 黑边/圆角 + 边缘色散 + 电池 HUD；
 *            锚点见 docs/ACT1-BATTERY-ANCHOR.md）
 *   post.prewarmScene(scene, camera) / dispose() / stats / profiler
 *   post.clearOverrides() / post.clearOverride(name) / post.overrideSnapshot()
 */

// ---------------------------------------------------------------------------
// 剧情色彩曲线（纯函数，单一真相源，node 可单测 —— 见 test/unit/render-curves.mjs）
// ---------------------------------------------------------------------------

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smoothStepJs = (a, b, x) => {
  const t = clamp01((x - a) / Math.max(1e-6, b - a));
  return t * t * (3 - 2 * t);
};
const finiteOr = (v, d) => (Number.isFinite(v) ? v : d);

/**
 * 单调关键帧插值（smoothstep 段间缓动）。
 * keys: 升序 [[p, value], ...]；p 越界取端点。热路径无分配（常量表）。
 */
function keyedAt(p, keys) {
  if (p <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    const b = keys[i];
    if (p <= b[0]) {
      const a = keys[i - 1];
      const span = b[0] - a[0];
      const t = span > 1e-9 ? (p - a[0]) / span : 1;
      const s = t * t * (3 - 2 * t);
      return a[1] + (b[1] - a[1]) * s;
    }
  }
  return keys[keys.length - 1][1];
}

const SAT_KEYS = [[0, 1.0], [0.3, 0.96], [0.5, 0.82], [0.66, 0.56], [0.82, 0.24], [0.94, 0.07], [1, 0]];
const FOCUS_KEYS = [[0, 1.0], [0.35, 0.95], [0.6, 0.86], [0.8, 0.76], [1, 0.68]];
const VIGNETTE_KEYS = [[0, 0.36], [0.5, 0.42], [1, 0.56]];
const GRAIN_KEYS = [[0, 0.012], [0.5, 0.017], [1, 0.023]];
const CA_KEYS = [[0, 0.65], [0.5, 0.85], [1, 1.35]];
const COOL_KEYS = [[0, 0.2], [0.5, 0.34], [1, 0.44]];
const WARM_KEYS = [[0, 0.34], [0.5, 0.26], [1, 0.14]];
const SCURVE_KEYS = [[0, 0.58], [0.6, 0.62], [1, 0.68]];
// 夜间轻微抬曝光：让"公众展示尺度"下楼梯/踏面前缘仍可读（配合 focus/暗角不压下部）
const EXPOSURE_KEYS = [[0, 1.0], [0.45, 1.0], [0.7, 1.035], [1, 1.08]];
const BLOOM_KEYS = [[0, 1.0], [0.5, 0.96], [0.8, 0.9], [1, 0.86]];

/** 4 档量化的时间映射：沿用旧观感（等价 battery<10% 起，t≈63s → t≈109s 满档） */
export const BINARY_RANGE = Object.freeze({ p0: 1 - 10 / 21, p1: 1 - 2 / 21 });

/**
 * 剧情曲线纯函数。所有输出有限；drained=true 恒等于 p=1、unread=0 的冻结端点。
 * @param {number} progress 0..1（t/120）
 * @param {number} unread 未确认消息数（0..；对 focus 的叠加 ≤ 20%）
 * @param {boolean} drained t>=120
 * @param {object} [out] 复用输出对象（避免热路径分配）
 */
export function storyCurves(progress, unread, drained, out) {
  const o = out || {};
  const isDrained = !!drained;
  let p = finiteOr(progress, 0);
  p = clamp01(p);
  if (isDrained) p = 1;
  let u = finiteOr(unread, 0);
  u = u < 0 ? 0 : u > 40 ? 40 : u;
  if (isDrained) u = 0; // 冻结：未读不再影响任何像素

  // 4 档量化（旧 0.524/0.905 观感）
  const bp = clamp01((p - BINARY_RANGE.p0) / (BINARY_RANGE.p1 - BINARY_RANGE.p0));
  const binary = bp * bp * (3 - 2 * bp);

  const focusTime = keyedAt(p, FOCUS_KEYS);
  // 未读叠加：最多再收窄"时间收窄量"的 20%（且 ≤0.06），时间始终是主因
  const timeNarrow = 1 - focusTime;
  const focusUnread = Math.min(0.06, u * 0.012, timeNarrow * 0.2);
  const focus = Math.max(0.55, focusTime - focusUnread);

  o.progress = p;
  o.unread = u;
  o.drained = isDrained;
  o.sat = keyedAt(p, SAT_KEYS);
  o.binary = binary;
  o.focus = focus;
  o.vignette = keyedAt(p, VIGNETTE_KEYS);
  o.grain = keyedAt(p, GRAIN_KEYS);
  o.ca = keyedAt(p, CA_KEYS);
  o.cool = keyedAt(p, COOL_KEYS);
  o.warm = keyedAt(p, WARM_KEYS);
  o.sCurve = keyedAt(p, SCURVE_KEYS);
  o.exposure = keyedAt(p, EXPOSURE_KEYS);
  o.bloom = keyedAt(p, BLOOM_KEYS);
  // 暖白起点 → 中性夜（tint 只做极轻的整体偏移，不做青蓝染色）
  o.tintR = 1.0;
  o.tintG = 1.0;
  o.tintB = 0.988 + 0.012 * p;
  return o;
}

// ---------------------------------------------------------------------------

/** 效果开关的名字（也是 override 的 key）。 */
const FLAGS = ['gi', 'fog', 'dof', 'bloom', 'aa', 'exposure'];
/** flag -> 对外属性名（v1 兼容） */
const FLAG_PROP = {
  gi: 'giEnabled', fog: 'fogEnabled', dof: 'dofEnabled',
  bloom: 'bloomEnabled', aa: 'aaEnabled', exposure: 'exposureEnabled',
};

export class Post {
  constructor(renderer, { profile = false } = {}) {
    this.renderer = renderer;
    this.width = 1280;
    this.height = 720;
    this.baseWidth = 1280;
    this.baseHeight = 720;
    this.resScale = 1.0;
    this.qualityTier = 2;
    this._qualityApplied = false;

    // ---- 图形设施 ----
    this.quad = new FullscreenQuad();
    // v1 兼容：外部（orb/dust/材质）可能直接拿 post.quadScene/quadCamera 画东西
    this.quadScene = this.quad.scene;
    this.quadCamera = this.quad.camera;
    this.quadMesh = this.quad.mesh;

    // ---- 效果开关：档位默认值 + 权威 override ----
    this._tierFlags = { gi: true, fog: true, dof: true, bloom: true, aa: true, exposure: true };
    this.overrides = new OverrideRegistry();
    for (const key of FLAGS) {
      const prop = FLAG_PROP[key];
      Object.defineProperty(this, prop, {
        get: () => this.overrides.resolve(key, this._tierFlags[key]),
        set: (v) => { this.overrides.set(key, !!v); },
        enumerable: true,
        configurable: true,
      });
    }

    // ---- 各 pass ----
    this.fog = new FogPass(renderer);
    this.gi = new GIPass(renderer);
    this.gi.intensity = 1.35;
    this.gi.radius = 4.5;
    this.gi.aoStrength = 0.55;
    this.bloom = new BloomPass(renderer);
    this.bloom.setThreshold(2.55);
    this.exposure = new AutoExposure(renderer);
    this.exposure.minExposure = 0.75;
    this.exposure.maxExposure = 1.1;
    this.dof = new BokehPass(renderer, { quad: this.quad });
    this.dof.focusDistance = 5.0;
    this.dof.strength = 0.006;
    this.dof.maxCoc = 0.010;
    this.dof.motionBlurMax = 0.95;
    this.dof.motionRefSpeed = 2.0;
    this.dof.setBaseline(5.0, 0.006);
    this.dofBaseline = { focus: 5.0, strength: 0.006, phoneK: 0, at: -1 };

    this.optical = new OpticalStage(THREE, {
      quad: this.quad,
      makeTarget: (w, h) => makeHDRTarget(w, h),
      dof: this.dof,
    }).bind(renderer);

    this.compMat = createCompositeMaterial(THREE);
    this.finalMat = createFinalMaterial(THREE);
    /** v1 兼容：aaMat 现在归 optical stage 所有 */
    this.aaMat = this.optical.aaMat;

    this.frameIdx = 0;
    // R4-6：独立动画时钟（剧情冻结时仍推进；fadeLock/trip 硬黑段冻结）→ grain/dither 不静止
    this.animTime = 0;
    this._animFrozenFrames = 0;
    this.profiler = new GPUProfiler(renderer, profile);
    this.sceneRT = null;
    this.compositeRT = null;
    this._sceneSlot = new TargetSlot('scene', (w, h) => {
      const depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
      depthTexture.minFilter = THREE.NearestFilter;
      depthTexture.magFilter = THREE.NearestFilter;
      // 硬件 MSAA：没有它，浅色墙面上的每一条白缝（门框/墙裙/格栅/道具轮廓）
      // 都只有 1 个硬采样宽；上采样后读起来就是一串亮点。FXAA 在同一低分辨率上
      // 跑，补不回亚像素覆盖，所以必须在场景 pass 就多重采样。
      return new THREE.WebGLRenderTarget(w, h, {
        type: THREE.HalfFloatType,
        format: THREE.RGBAFormat,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        depthBuffer: true,
        depthTexture,
        samples: this.msaaSamples ?? 4,
      });
    });
    this._compositeSlot = new TargetSlot('composite', (w, h) => makeHDRTarget(w, h));
    this.stats = { calls: 0, triangles: 0, geometries: 0, textures: 0 };

    // ---- orb 后置绘制（optical 之后、final 之前；接口由 orb 侧提供） ----
    this.orbOverlay = null;
    this.overlayEnabled = true;

    // ---- 剧情曲线状态（applyStory 是唯一写入口） ----
    this._curves = storyCurves(0, 0, false, {});
    this._storyActive = false;
    this._storyFrozen = false;
    this._freezeTime = 0;
    this._focusSmooth = 1.0;
    this.ditherOverride = null;
    this.storyMode = false;
    this.frozen = false;

    this.fade = 0;
    // fadeLock = true 时，fade 由外部驱动（第一幕结束的黑场转场），render 不再自增。
    this.fadeLock = false;
    this.focus = 1.0;
    this.binary = 0.0;
    this.storyTime = 0.0;
    this.time = 0;
    this.giAmount = 1.05;
    this.aoAmount = 1.0;
    this.exposureScale = 0.365;
    this.bloomStrength = 0.55;
    this.satScale = 1.02;
    this.grain = 0.022;
    this.vignette = 0.38;

    // ---- 终局后期层（trip 驱动；setFinale 是唯一写入口）----
    this.finaleP = 0;
    this.finaleBlack = 0;
    this.finaleActive = false;
    this._fovRef = 0;
    this._finaleWarned = false;
    // ---- R14-V：消息到达径向扭曲 + 电池 HUD（app 每帧防御调用；final pass 绘制）----
    this._pulseSince = -1;                       // <0 = 无脉动（animTime 秒）
    this._pulseCenter = new THREE.Vector2(0.5, 0.60); // 屏幕 UV（y 向上；app 传 CSS 坐标会在 setter 里翻转）
    this._pulseStrength = 1;
    this._pulseId = -1;                          // R14：事件 id 去重（同一事件每帧调用只触发一次）
    this._pulseKind = null;
    this._pulseGroup = null;
    this._pulseAt = null;
    this._battery = { level: 1, alpha: 0, blackT: 0, visible: false };
    // bodycam 镜头（R16：全局 DOM lens pass 优先；本地 final 模式为回退）
    // 映射恒定：宽高比校正径向畸变 k1/k2 + overscan scale；不随时间/fP/fovK 波动。
    this.lens = { k1: 0.115, k2: 0.018, scale: 1.0, global: false };
    this._domLens = null;
    // R15-B：自动距离对焦（core 每帧写真实 lookMeters/phoneMeters；legacy setDofBaseline 仍兼容）
    this.autoFocus = { active: false, lookMeters: 5.0, phoneMeters: 0.2, strength: 0.006, phoneK: 0 };

    // 场景 pass 的硬件多重采样数（0 = 关；WebGL2 有效）
    this.msaaSamples = 4;

    this._makeTargets(1280, 720);

    // R16-V：浏览器环境自动安装全局 DOM lens pass（#lens-stage + SVG displacement）。
    // 无 DOM（node 单测）/ 安装失败时保持本地 final warp 回退，不影响功能。
    if (typeof window !== 'undefined' && typeof document !== 'undefined') {
      const self = this;
      const boot = () => {
        if (self._domLens) return;
        try { installDomLens({ post: self }); } catch (e) { console.warn('[post] 全局 lens pass 安装失败，回退本地 final warp:', e && e.message); }
      };
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
      else window.requestAnimationFrame(boot);
    }
  }

  // ------------------------------------------------------------------ 调试开关

  /** 交还某个开关给画质档位（撤销 override）。 */
  clearOverride(name) { return this.overrides.clear(name) && this; }
  /** 交还所有开关。 */
  clearOverrides() { return this.overrides.clear() && this; }
  /** 当前被 override 的开关快照（可序列化，测试断言用）。 */
  overrideSnapshot() { return this.overrides.snapshot(); }

  // ------------------------------------------------------------------ 画质档

  /**
   * 画质档执行端（裁决在 render/quality.js）。三个档位使用同一套 GI、雾和景深，
   * 只改采样预算与内部分辨率倍率。
   *
   * 注意（v2 修复）：这里**只改档位默认值**，不再直接写 `xxxEnabled`。
   * 于是外部（用户控制台 / __TEST / QA 脚本）设过的开关不会被换档吞掉。
   */
  setQualityTier(tier) {
    const t = tier >= 2 ? 2 : tier <= 0 ? 0 : 1;
    if (this._qualityApplied && this.qualityTier === t) return this;
    this.qualityTier = t;
    this._qualityApplied = true;
    this.resScale = t === 2 ? 1.0 : t === 1 ? 0.86 : 0.72;
    // R5-5：DOF **不得因 tier0 关闭**（用户设备长期 tier0，看手机必须仍有景深）；只降采样数
    this._tierFlags = { gi: true, fog: true, dof: true, bloom: true, aa: true, exposure: true };
    if (this.dof) this.dof.sampleCount = t >= 2 ? 24 : t >= 1 ? 18 : 12;
    this.gi.samples = t >= 2 ? 8 : t >= 1 ? 6 : 4;
    this.gi.intensity = t >= 2 ? 1.35 : 1.15;
    this.fog.steps = t >= 2 ? 104 : t >= 1 ? 80 : 56;
    this.bloomStrength = t === 2 ? 0.55 : t === 1 ? 0.48 : 0.42;
    this._rebuild();
    return this;
  }

  /** 直接改内部分辨率倍率（调试/测试；画质裁决仍归 quality.js）。 */
  setResolutionScale(s) {
    const v = Number.isFinite(s) ? Math.max(0.4, Math.min(1.0, s)) : 1.0;
    if (Math.abs(v - this.resScale) < 1e-4) return this;
    this.resScale = v;
    this._rebuild();
    return this;
  }

  _rebuild() {
    const [w, h] = internalSize(this.baseWidth, this.baseHeight, this.resScale);
    if (w === this.width && h === this.height && this.sceneRT) return;
    this._makeTargets(w, h);
  }

  _makeTargets(w, h) {
    const W = Math.max(2, Math.round(w));
    const H = Math.max(2, Math.round(h));
    if (this.sceneRT && this.width === W && this.height === H) {
      this.finalMat.uniforms.uResolution.value.set(this.baseWidth, this.baseHeight);
      return;
    }
    this.sceneRT = this._sceneSlot.ensure(W, H);
    this.compositeRT = this._compositeSlot.ensure(W, H);
    this.width = W;
    this.height = H;
    this.compMat.uniforms.uSceneTexel.value.set(1 / W, 1 / H);
    this.optical.resize(W, H);
    this.fog.resize(W, H);
    this.gi.resize(W, H);
    this.bloom.resize(W, H);
    this.exposure.resize(W, H);
    this.dof.resize(W, H);
    this.finalMat.uniforms.uResolution.value.set(this.baseWidth, this.baseHeight);
  }

  resize(w, h) {
    this.baseWidth = Math.max(2, Math.round(Number(w) || 1280));
    this.baseHeight = Math.max(2, Math.round(Number(h) || 720));
    this.width = 0; // 强制重建（内部尺寸随 base 变化）
    this._rebuild();
    this.finalMat.uniforms.uResolution.value.set(this.baseWidth, this.baseHeight);
    if (this._qualityApplied) {
      const t = this.qualityTier;
      this.qualityTier = -1;
      this.setQualityTier(t);
    }
  }

  // ------------------------------------------------------------------ 剧情曲线

  /**
   * 剧情色彩曲线唯一入口（由 director 每帧调用；也可 seek 后一次性调用再冻结）。
   * @param {number} progress 0..1
   * @param {number} unread 未确认消息数
   * @param {boolean} drained t>=120（冻结）
   * @returns {object} 复用曲线对象
   */
  applyStory(progress, unread, drained) {
    const wasActive = this._storyActive;
    this._storyActive = true;
    this.storyMode = true;
    const isDrained = !!drained;
    if (isDrained) {
      if (this._storyFrozen) return this._curves; // 冻结后完全幂等：零写入、零像素变化
      this._storyFrozen = true;
      this.frozen = true;
      this._freezeTime = this.time;
      storyCurves(progress, unread, true, this._curves);
      this._focusSmooth = this._curves.focus;
      return this._curves;
    }
    if (this._storyFrozen) {
      this._storyFrozen = false;
      this.frozen = false;
    }
    if (!wasActive) this._focusSmooth = Math.min(this._focusSmooth, 1);
    return storyCurves(progress, unread, false, this._curves);
  }

  /**
   * 旧入口（兼容旧构建/旧测试）：只驱动 binary；applyStory 生效后变 no-op。
   */
  setStoryTime(t) {
    const tt = Math.min(1, Math.max(0, finiteOr(Number(t), 0)));
    this.storyTime = tt;
    if (this._storyActive) return this;
    const t0 = 1 - 10 / 21;
    const t1 = 1 - 2 / 21;
    this.binary = tt <= t0 ? 0 : Math.min(1, (tt - t0) / (t1 - t0));
    return this;
  }

  // ------------------------------------------------------------------ DOF 对焦基线

  // ------------------------------------------------------------------ R16-V 全局 lens 接口

  /** 镜头参数（冻结；phone-visual / QA 用） */
  lensParams() {
    const W = this.baseWidth || 1280, H = this.baseHeight || 720;
    return {
      k1: this.lens.k1, k2: this.lens.k2, scale: this.lens.scale,
      centerX: 0.5, centerY: 0.5, width: W, height: H, aspect: W / Math.max(1, H),
      global: !!(this._domLens && this._domLens.enabled),
    };
  }
  /**
   * 视觉/屏幕归一坐标（y 向下）→ 采样源归一坐标（= final duv）。
   * 方向：[视觉/截图] → [DOM 逻辑/源]。截图取样换算用 lensMapPoint/lensMapUV。
   */
  lensMapUV(u, v) { return lensMapUVImpl(this, u, v); }
  /**
   * DOM 逻辑/源归一坐标 → 视觉/屏幕归一坐标（y 向下）。
   * 方向：[DOM 逻辑] → [视觉/截图/屏幕]。求"逻辑点在屏幕上位置"用 lensInversePoint/lensInverseUV。
   */
  lensInverseUV(u, v) { return lensInverseUVImpl(this, u, v); }
  /** 视觉/截图像素 → DOM 逻辑像素（方向：截图 → 逻辑） */
  lensMapPoint(x, y) {
    const W = this.baseWidth || 1280, H = this.baseHeight || 720;
    const p = this.lensMapUV(x / W, y / H);
    return { x: p.x * W, y: p.y * H };
  }
  /** DOM 逻辑像素 → 视觉/屏幕像素（方向：逻辑 → 截图） */
  lensInversePoint(x, y) {
    const W = this.baseWidth || 1280, H = this.baseHeight || 720;
    const p = this.lensInverseUV(x / W, y / H);
    return { x: p.x * W, y: p.y * H };
  }
  lensDomSnapshot() { return domLensSnapshot(this); }
  /** 调试：切换全局 DOM lens / 本地 final warp（回退对比用） */
  setGlobalLens(on) {
    const want = !!on;
    if (this._domLens && this._domLens.setEnabled) { this._domLens.setEnabled(want); return want; }
    this.lens.global = want;
    return want;
  }

  /**
   * R4-5（legacy）：app 每帧在 control.postUpdate 之后调用，把手机/看路的对焦基线写进渲染层。
   * @param {number|null} focusMeters control pose.dofFocus（米制；null=按手机平面 0.20m）
   * @param {number} strength01     control pose.dofStrength（0.005 看路 .. 0.021 看手机）
   * @param {number} [phoneMeters] 可选：相机到手机屏幕的真实距离（R15-B；给定时覆盖 0.20 fallback）
   */
  setDofBaseline(focusMeters, strength01, phoneMeters) {
    if (!this.dof) return null;
    const r = this.dof.setBaseline(focusMeters, strength01, phoneMeters);
    this.dofBaseline = {
      focus: r.focus, strength: r.strength, maxCoc: r.maxCoc, phoneK: r.phoneK,
      lookMeters: this.dof.lookMeters ?? null, phoneMeters: this.dof.phoneFocusMeters ?? null,
      auto: false, at: this.time,
    };
    return this.dofBaseline;
  }

  /**
   * R15-B：自动距离对焦（推荐 core 每帧调用；与 task-59 对齐）。
   * 看路时用真实 `lookMeters`（相机到前方场景表面），看手机时用 `phoneMeters`（相机到手机屏），
   * 焦平面按 phoneK（0..1）在屈光度空间平滑混合；平滑与死区避免呼吸/pumping。
   * @param {{lookMeters?:number, phoneMeters?:number, strength?:number, phoneK?:number}} o
   *   strength：control.pose.dofStrength（默认沿用上次）；phoneK：可选显式看手机程度（0..1）。
   * @returns {{lookMeters:number, phoneMeters:number, strength:number, phoneK:number, focus:number}}
   */
  setAutoFocus(o) {
    if (!this.dof) return null;
    const src = o || {};
    const r = this.dof.setAutoFocus(src);
    this.autoFocus = { active: true, ...r };
    this.dofBaseline = {
      focus: r.focus, strength: r.strength, maxCoc: this.dof.targetMaxCoc,
      phoneK: r.phoneK, lookMeters: r.lookMeters, phoneMeters: r.phoneMeters, auto: true, at: this.time,
    };
    return this.autoFocus;
  }

  /** 关掉自动对焦，回到 legacy setDofBaseline 语义（trip/cameraFX 直写覆盖不受影响）。 */
  clearAutoFocus() {
    this.autoFocus = { active: false, lookMeters: 5.0, phoneMeters: 0.2, strength: 0.006, phoneK: 0 };
    this.dof?.clearAutoFocus?.();
    return this.autoFocus;
  }

  autoFocusSnapshot() {
    return { ...this.autoFocus, dof: this.dof ? { focus: this.dof.focusDistance, strength: this.dof.strength, maxCoc: this.dof.maxCoc, phoneK: this.dof.baselinePhone } : null };
  }

  /**
   * 兼容 core 的 `setDofFocus(meters)` 调用：autoFocus 生效时为 no-op（真实距离以 setAutoFocus 为准）；
   * 否则等价于 legacy `setDofBaseline(meters, 当前 strength)`。
   */
  setDofFocus(meters) {
    if (!Number.isFinite(meters) || meters <= 0) return this;
    this._dofFocusOverride = meters;
    if (this.dof && !(this.autoFocus && this.autoFocus.active)) {
      const s = this.dofBaseline && Number.isFinite(this.dofBaseline.strength) ? this.dofBaseline.strength : 0.006;
      this.setDofBaseline(meters, s);
    }
    return this;
  }

  /**
   * R5-8：手机独立渲染 grade（供 phone-visual 消费，接口已冻结）。
   */
  phoneGrade() {
    const c = this._curves;
    const active = this._storyActive;
    const prog = active ? c.progress : 0;
    const sceneExposure = (env.state ? env.state.exposure : 1) * this.exposureScale *
      (active ? c.exposure : 1);
    const dark = clamp01(1 - sceneExposure / 0.42);
    const nearBlack = active ? smoothStepJs(0.90, 1.0, prog) : 0;
    const drained = !!(active && c.drained);
    const exposureMul = (1 + 0.85 * dark) * (1 + 0.20 * (drained ? 1 : 0)) * (1 - 0.40 * nearBlack);
    const satMul = active ? clamp01(c.sat) : 1;
    const darkK = clamp01(1 - 0.90 * nearBlack - 0.30 * (drained ? smoothStepJs(0.80, 1.0, prog) : 0));
    return {
      exposureMul: +exposureMul.toFixed(4),
      satMul: +satMul.toFixed(4),
      darkK: +darkK.toFixed(4),
      nearBlack: +nearBlack.toFixed(4),
      drained,
      progress: +prog.toFixed(4),
      sceneExposure: +sceneExposure.toFixed(4),
    };
  }

  // ------------------------------------------------------------------ orb overlay

  /** orb 后置绘制钩子（optical 之后、final 之前）。传 null 关闭。 */
  setOrbOverlay(overlay) {
    this.orbOverlay = overlay || null;
    return this;
  }

  /** 调试：当前 overlay 上下文（无 overlay 时返回 null）。 */
  orbOverlayCtx() {
    const orb = this.orbOverlay;
    if (!orb) return null;
    return {
      renderer: this.renderer,
      targetRT: this.compositeRT,
      targetTexture: this.compositeRT ? this.compositeRT.texture : null,
      colorTexture: this.compositeRT ? this.compositeRT.texture : null,
      depthTexture: this.sceneRT ? this.sceneRT.depthTexture : null,
      camera: this._lastCamera || null,
      scene: this._lastScene || null,
      width: this.width,
      height: this.height,
      dt: this._lastDt || 0,
      frame: this.frameIdx,
      post: this,
    };
  }

  _applyOrbLens(camera) {
    const u = this.finalMat.uniforms, orb = this.orbOverlay;
    u.uOrbGain.value = 0;
    u.tOpticalDepth.value = this.sceneRT.depthTexture;
    if (!orb?.enabled || !this.overlayEnabled || !orb.visible || orb.intensity < 0.025) return;
    if (orb.occluded) orb.stats.occludedFrames++;
    const projection = orb.project(camera);
    if (projection.dist <= camera.near || projection.ndcZ > 1
      || Math.abs(projection.ndcX) > 1.18 || Math.abs(projection.ndcY) > 1.18) {
      orb.stats.skipped++;
      return;
    }
    const sourceX = 0.5 * projection.ndcX, sourceY = 0.5 * projection.ndcY;
    // R16：场景内容在 composite 坐标 s → 屏上位置 = f⁻¹(s)（局部 final 与全局 DOM lens 同式）
    const sp = this.lensInverseUV(0.5 + sourceX, 0.5 + sourceY);
    u.uOrbLens.value.set(sp.x, sp.y);
    u.uOrbProjection.value.set(sp.x, sp.y,
      camera.projectionMatrix.elements[0] * orb.coreWorld / (2 * projection.dist), projection.dist);
    u.uOrbTint.value.copy(orb.coreColor);
    u.uOrbEye.value.set(camera.near, camera.far);
    u.uOrbRadius.value = orb.coreWorld;
    u.uOrbGain.value = orb.intensity;
    orb.stats.draws++;
  }

  // ------------------------------------------------------------------ 终局层

  /**
   * 终局"黑幕冲击相机 + 空间拉长"后期层（trip 每帧驱动；唯一写入口）。
   */
  setFinale(o) {
    const src = o || {};
    const p = Number.isFinite(src.p) ? src.p : 0;
    // black 兼容布尔（trip/app 转发 {black:true|false}）与 0..1 数值；
    // 硬切帧 black=true 必须映射到 1（像素级全黑），这是 QA 的采样判据。
    const rawBlack = src.black;
    const black = rawBlack === true ? 1 : rawBlack === false ? 0 : (Number.isFinite(rawBlack) ? rawBlack : 0);
    this.finaleP = p < 0 ? 0 : p > 1 ? 1 : p;
    this.finaleBlack = black < 0 ? 0 : black > 1 ? 1 : black;
    this.finaleActive = this.finaleP > 0.001 || this.finaleBlack > 0.001;
    return this;
  }

  /** 清除终局层（无残留：p/black 归零，下一帧 final 与原画面逐像素一致）。 */
  resetFinale() {
    this.finaleP = 0;
    this.finaleBlack = 0;
    this.finaleActive = false;
    return this;
  }

  finaleSnapshot() {
    return {
      active: this.finaleActive,
      p: Math.round(this.finaleP * 1000) / 1000,
      black: Math.round(this.finaleBlack * 1000) / 1000,
      fovK: this._fovK != null ? Math.round(this._fovK * 1000) / 1000 : 1,
      fovRef: this._fovRef || null,
    };
  }

  // ------------------------------------------------------------------ R14-V HUD

  /**
   * R14-V：消息到达径向像素扭曲（一次从外向内收缩；纯 UV 位移，不绘制新像素/颜色）。
   * 推荐由 app 每帧把 `phoneControl.lastMessagePulse` 原样传入（id 去重 → 同一事件只触发一次）。
   * @param {{id?:number, kind?:string, groupId?:number, at?:number,
   *          since?:number, age?:number, center?:{x:number,y:number}, strength?:number}|null} o
   *   id：事件 id（同一 id 重复调用被忽略；无 id 时按"每次调用都重启"旧行为）；
   *   age/since：秒（与 post.animTime 同钟）；都不给 → 以当前时刻为 0 开始（一次性调用即可）；
   *   at：control.time（仅记录/快照，不参与计时，避免时钟域混用）；
   *   center：屏幕比例 0..1（CSS 原点左上），内部转 GL UV（y 向上），缺省 (0.5,0.60)；
   *   strength：0..2（task=1、noise/story≈0.55），视觉幅度 ≤5px、1.3s 内收一次。
   * o=null 清除。
   */
  setMessagePulse(o) {
    if (!o) { this._pulseSince = -1; this._pulseId = -1; return this; }
    const id = Number.isFinite(o.id) ? o.id : null;
    if (id != null) {
      if (id === this._pulseId) return this;   // 同一事件重复调用（每帧传入）：不重启动
      this._pulseId = id;
    }
    const age = Number.isFinite(o.age) ? Math.max(0, Math.min(1.5, o.age))
      : (Number.isFinite(o.since) ? Math.max(0, Math.min(1.5, this.animTime - o.since)) : 0);
    this._pulseSince = this.animTime - age;
    const strength = Number.isFinite(o.strength) ? Math.max(0, Math.min(2, o.strength)) : 1;
    this._pulseStrength = strength;
    this._pulseKind = typeof o.kind === 'string' ? o.kind : null;
    this._pulseGroup = (typeof o.groupId === 'string' && o.groupId) ? o.groupId
      : (Number.isFinite(o.groupId) ? o.groupId : null);   // 支持 store 的字符串 groupId（'g3'）
    this._pulseAt = Number.isFinite(o.at) ? o.at : null;
    if (o.center && Number.isFinite(o.center.x) && Number.isFinite(o.center.y)) {
      this._pulseCenter.set(clamp01(o.center.x), clamp01(1 - o.center.y)); // CSS y 向下 → GL UV y 向上
    }
    return this;
  }

  pulseSnapshot() {
    const t = this._pulseSince >= 0 ? this.animTime - this._pulseSince : -1;
    return {
      active: this._pulseSince >= 0 && t >= 0 && t <= 1.5,
      t: +t.toFixed(3),
      center: { x: +this._pulseCenter.x.toFixed(4), y: +this._pulseCenter.y.toFixed(4) },
      strength: this._pulseStrength,
      id: this._pulseId,
      kind: this._pulseKind,
      groupId: this._pulseGroup,
      at: this._pulseAt,
    };
  }

  /**
   * R14-V：右上角电池 HUD（与手机电量同步；final pass 鱼眼空间绘制）。
   * blackT = finale 全黑开始后的秒数：0→2s 固定显示，2→5s 线性渐隐，>5s 消失（转场由 core 延迟）。
   * @param {{level?:number, pct?:number, blackT?:number, visible?:boolean}} o
   */
  setBatteryHud(o) {
    const src = o || {};
    if (src.visible === false) { this._battery.alpha = 0; this._battery.visible = false; this._battery.blackT = 0; return this; }
    const level = clamp01(Number.isFinite(src.level) ? src.level : 1);
    const pct = Number.isFinite(src.pct) ? src.pct : level * 100;
    const blackT = Math.max(0, Number.isFinite(src.blackT) ? src.blackT : 0);
    const alpha = blackT <= 2 ? 1 : (1 - smoothStepJs(2.0, 5.0, blackT));
    this._battery = { level, pct, blackT, alpha: clamp01(alpha), visible: true };
    return this;
  }

  batteryHudSnapshot() {
    return { ...this._battery, level: +this._battery.level.toFixed(3), alpha: +this._battery.alpha.toFixed(4) };
  }

  /** 每帧把 R14-V 的 pulse/battery uniforms 写进 final pass（零分配）。 */
  _applyHud() {
    const u = this.finalMat.uniforms;
    let pulseT = -1;
    if (this._pulseSince >= 0) {
      const t = this.animTime - this._pulseSince;
      if (t >= 0 && t <= 1.5) pulseT = t;
      else this._pulseSince = -1;
    }
    u.uPulseT.value = pulseT;
    u.uPulseCenter.value.copy(this._pulseCenter);
    u.uPulseStrength.value = this._pulseStrength;
    u.uBatteryLevel.value = this._battery.level;
    u.uBatteryAlpha.value = this._battery.visible ? this._battery.alpha : 0;
    // R16：镜头 uniform（全局 DOM lens 模式时 final 不 warp；锚点按镜头映射反算，保证 HUD 屏上位置一致）
    u.uLensK1.value = this.lens.k1;
    u.uLensK2.value = this.lens.k2;
    u.uLensScale.value = this.lens.scale;
    u.uLensGlobal.value = (this._domLens && this._domLens.enabled) ? 1 : 0;
    const hudSrc = this.lensMapUV(0.93, 0.07);          // 目标屏幕位置（y 向下）→ 源 UV（[视觉]→[源]）
    u.uBatteryAnchor.value.set(hudSrc.x, 1 - hudSrc.y); // shader UV y 向上
  }

  /**
   * 每帧把终局 uniform 写进 final pass（幂等、零分配）。
   * fovK = tan(refFov/2)/tan(curFov/2)：trip dolly zoom 时镜头真实 fov 变化，
   * 用同一投影基准缩放径向拉丝/畸变，避免"变焦时特效强度跳变/穿帮"。
   */
  _applyFinale(camera) {
    const u = this.finalMat.uniforms;
    if (!(this._fovRef > 0) && camera && Number.isFinite(camera.fov) && camera.fov > 1) {
      this._fovRef = camera.fov;
    }
    const ref = this._fovRef > 0 ? this._fovRef : 58;
    const cur = camera && Number.isFinite(camera.fov) && camera.fov > 1 ? camera.fov : ref;
    const half = Math.PI / 360;
    let fovK = Math.tan(ref * half) / Math.tan(cur * half);
    if (!Number.isFinite(fovK) || fovK <= 0) fovK = 1;
    fovK = Math.max(0.5, Math.min(2.2, fovK));
    this._fovK = fovK;
    u.uFinaleP.value = this.finaleP;
    u.uFinaleBlack.value = this.finaleBlack;
    u.uFinaleFovK.value = fovK;
    return fovK;
  }

  // ------------------------------------------------------------------ 渲染

  prewarmScene(scene, camera) {
    const renderer = this.renderer;
    if (!this.sceneRT || !renderer.compileAsync) return null;
    const target = renderer.getRenderTarget();
    renderer.setRenderTarget(this.sceneRT);
    try {
      return renderer.compileAsync(scene, camera);
    } finally {
      renderer.setRenderTarget(target);
    }
  }

  render(scene, camera, dt, engine) {
    const frozen = this._storyFrozen;
    if (!frozen) {
      this.time += dt;
      this.frameIdx++;
    }
    // R4-6：grain/dither 用独立动画时钟——剧情冻结（drained 4 档量化段）时仍持续推进，
    // 只有 fadeLock（outro 黑幕）或 trip 硬黑段（finaleBlack>=1）才冻结。
    const animBlack = !!this.fadeLock || (Number.isFinite(this.finaleBlack) && this.finaleBlack >= 1);
    if (!animBlack) this.animTime += dt;
    else this._animFrozenFrames++;
    if (!this.fadeLock && !frozen) this.fade = Math.min(1, this.fade + dt * 0.45);
    const r = this.renderer;
    r.info.autoReset = false;
    r.info.reset();
    const hudOnBlack = this._battery.visible && this._battery.alpha > 0.001;
    if (this.finaleBlack >= 1 && !hudOnBlack) {
      this._applyFinale(camera);
      const saved = this._clearColor || (this._clearColor = new THREE.Color());
      r.getClearColor(saved);
      const alpha = r.getClearAlpha();
      r.setRenderTarget(null);
      r.setClearColor(0x000000, 1);
      r.clear();
      r.setClearColor(saved, alpha);
      this.profiler.poll();
      this.stats.calls = this.stats.triangles = 0;
      return this.fade;
    }
    this._lastScene = scene;
    this._lastCamera = camera;
    this._lastDt = dt;

    // ---- 1. 场景 pass（HDR + MSAA + DepthTexture）----
    this.profiler.begin('scene');
    r.setRenderTarget(this.sceneRT);
    r.clear();
    r.render(scene, camera);
    this.profiler.end('scene');
    const st = this.stats;
    st.calls = r.info.render.calls;
    st.triangles = r.info.render.triangles;
    st.geometries = r.info.memory.geometries;
    st.textures = r.info.memory.textures;

    // ---- 2. GI（½ 分辨率）与雾（½ 分辨率）----
    this.profiler.begin('gi');
    if (this.giEnabled) this.gi.render(this.sceneRT, camera, env.state, this.fog.orbLight);
    this.profiler.end('gi');

    this.profiler.begin('fog');
    if (this.fogEnabled) this.fog.render(this.sceneRT, camera, engine || this._engine || null, env.state, dt);
    this.profiler.end('fog');

    // ---- 3. composite：满分辨率 HDR（夹逼上采样 + 消毒）----
    const cu = this.compMat.uniforms;
    cu.tScene.value = this.sceneRT.texture;
    cu.tFog.value = this.fog.texture;
    cu.tGI.value = this.gi.texture;
    cu.uFogEnabled.value = this.fogEnabled ? 1 : 0;
    cu.uGIAmount.value = this.giEnabled ? this.giAmount : 0;
    cu.uAOAmount.value = this.giEnabled ? this.aoAmount : 0;
    cu.uAmbientCeiling.value = Math.max(.026, (engine?.hemi?.intensity ?? .35) * .42);
    this.profiler.begin('comp');
    this.quad.render(r, this.compMat, this.compositeRT);
    const airborne = this.airborneScene;
    if (airborne?.children.some((mesh) => mesh.visible)) {
      for (const mesh of airborne.children) {
        const uniforms = mesh.material.uniforms;
        uniforms.tSceneDepth.value = this.sceneRT.depthTexture;
        if (this.fogEnabled) uniforms.uMedium.value.copy(this.fog.material.uniforms.uMedium.value);
        else uniforms.uMedium.value.set(0, 0, 0);
      }
      const clear = r.autoClear;
      r.autoClear = false;
      r.setRenderTarget(this.compositeRT);
      try { r.render(airborne, camera); } finally { r.autoClear = clear; }
    }
    this.profiler.end('comp');

    // ---- 4. optical：AA → DOF/bokeh → 一张满分辨率 HDR（rgb + coverage.a）----
    this.profiler.begin('optical');
    const optical = this.optical.render({
      colorTex: this.compositeRT.texture,
      depthTex: this.sceneRT.depthTexture,
      camera,
      dt,
      finaleP: this.finaleP,
      dofEnabled: this.dofEnabled,
    });
    this.profiler.end('optical');
    // 测光与泛光都取「清晰层」（DOF 之前），保持 v1 的测光语义
    const sharpTex = optical.sharpTexture;

    // ---- 5. auto exposure（冻结时 dt=0：曝光不再自动漂移）----
    const publicShade = (this._storyFrozen && this.fadeLock) ? 1 : 0;
    const exposureGuard = publicShade ? 0.5 : 1;
    // R5-3：低电/夜间段非窗户区域略微提亮（建筑轮廓可辨），但不回到白天
    const progNow = this._storyActive ? this._curves.progress : 0;
    const lowPowerK = this._storyActive ? smoothStepJs(0.70, 0.92, progNow) : 0;
    const drainedK = this._storyActive && this._curves.drained ? 1 : 0;
    const envLiftK = Math.min(1, Math.max(0, 0.55 * lowPowerK + 0.45 * drainedK));
    this._envLiftK = envLiftK;
    const paletteExposure = (env.state ? env.state.exposure : 1) * this.exposureScale *
      (this._storyActive ? this._curves.exposure : 1) * exposureGuard * (1 + 0.16 * envLiftK);
    let exposureTex = null;
    this.profiler.begin('expo');
    if (this.exposureEnabled) {
      this.exposure.render(sharpTex, frozen ? 0 : dt);
      exposureTex = this.exposure.texture;
    }
    this.profiler.end('expo');

    // ---- 6. bloom（从清晰层取高光）----
    this.profiler.begin('bloom');
    if (this.bloomEnabled) {
      const bloomScale = (this._storyActive ? this._curves.bloom : 1) * (env.state ? env.state.bloom : 1);
      const phoneK = this.dof ? this.dof.baselinePhone : 0;
      this.bloom.setStrength(this.bloomStrength * bloomScale * (1 - 0.30 * phoneK));
      this.bloom.render(sharpTex, paletteExposure + 1e-4);
    }
    this.profiler.end('bloom');

    // ---- 7. final：单源取样 + 调色 ----
    r.setRenderTarget(null);
    const u = this.finalMat.uniforms;
    u.tColor.value = optical.texture;
    u.uUseDof.value = optical.hasCoverage;
    u.uHasCoverage.value = optical.hasCoverage ? 1 : 0;
    u.tBloom.value = this.bloomEnabled ? this.bloom.texture : null;
    u.tScene.value = this.sceneRT.texture;
    u.tFog.value = this.fog.texture;
    u.tExposure.value = exposureTex;
    u.uDither.value = this.ditherOverride != null ? this.ditherOverride : (this._storyActive ? 1 : 0);
    u.uPublicShade.value = publicShade;
    if (this._storyActive) {
      const c = this._curves;
      if (!frozen) {
        // 旧 main 的 2.2/s 指数平滑（焦点椭圆不瞬跳）
        this._focusSmooth += (c.focus - this._focusSmooth) * (1 - Math.exp(-2.2 * dt));
      } else {
        this._focusSmooth = c.focus;
      }
      u.uTime.value = this.animTime;
      u.uSat.value = c.sat;
      u.uGrain.value = c.grain;
      u.uVignette.value = c.vignette;
      u.uFocus.value = this._focusSmooth;
      u.uBinary.value = c.binary;
      u.uCoolAmt.value = c.cool;
      u.uWarmAmt.value = c.warm;
      u.uCA.value = c.ca;
      u.uSCurve.value = c.sCurve;
      u.uTint.value.setRGB(c.tintR, c.tintG, c.tintB);
      const greyLift = 0.006 - 0.002 * c.progress + 0.015 * (this._envLiftK || 0);
      u.uLift.value.set(greyLift, greyLift, greyLift);
    } else {
      u.uTime.value = this.animTime;
      u.uSat.value = this.satScale ?? 1.02;
      u.uGrain.value = this.grain ?? 0.022;
      u.uVignette.value = this.vignette ?? 0.38;
      u.uFocus.value = this.focus ?? 1.0;
      u.uBinary.value = this.binary ?? 0.0;
      u.uCoolAmt.value = 0.42;
      u.uWarmAmt.value = 0.34;
      u.uCA.value = 1.0;
      u.uSCurve.value = 0.58;
      u.uTint.value.setRGB(1, 1, 0.988);
      u.uLift.value.set(0.006, 0.005, 0.008);
    }
    u.uExposure.value = paletteExposure;
    u.uFade.value = this.fade * this.fade * (3 - 2 * this.fade);
    this._applyFinale(camera);
    this._applyOrbLens(camera);
    this._applyHud();
    this.profiler.begin('final');
    this.quad.render(r, this.finalMat, null);
    this.profiler.end('final');
    this.profiler.poll();
    return this.fade;
  }

  dispose() {
    this._sceneSlot?.dispose();
    this._compositeSlot?.dispose();
    this.optical?.dispose?.();
    this.compMat?.dispose?.();
    this.finalMat?.dispose?.();
    this.fog?.dispose?.();
    this.gi?.dispose?.();
    this.bloom?.dispose?.();
    this.exposure?.dispose?.();
    this.dof?.dispose?.();
    this.profiler?.dispose?.();
    this.quad?.dispose?.();
  }
}
