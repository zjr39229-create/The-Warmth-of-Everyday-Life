// 地面湿反射（运行时 envmap 查表）—— 取代 P3 的"加载时烘进点色"版本。
//
// 为什么改运行时：
//   * P3 把反射烘进了 `aPacked.rgb`，于是它**不吃 exposure / mood 的提亮**。
//     第二幕整段是"吃面 → 提亮变暖"，烘死的反射在那里相对占比一路掉到看不见 ——
//     而那一刻恰恰最需要它（湿地面映着招牌的暖光）。
//   * 改成顶点里实时查表之后，反射和曝光/暖度走同一条 uniform 通道，
//     顺带能挂调参台（`?tune=refl`）。
//
// 为什么不需要法线 / SSR：
//   场景 bin 只有位置 + 颜色，没有 G-buffer。但"湿地"只发生在地面上，而地面的
//   法线就是世界 up（常量）—— 反射方向可以解析算。这条路绕开了"点云没有法线"这个根本限制。
//
// 数据：assets/env_ground.png（256×128 equirect，tools/make_env_ground.py 在玩家眼位投的）。
// ⚠ 这张图的 v 轴是 **row 0 = 地平线、row 64 = 天顶**（`v = 0.5 − θ/π`），
//   row > 64 是空的（烘焙时只取了原点以上的点）。所以着色器里把 v 钳在 [0, 0.49]，
//   不然竖直拉伸的正向 tap 会采到黑行，反射会莫名变弱 —— P3 就被这一点吃掉了一半强度。
import * as THREE from 'three';
import { CONFIG } from '../core/config.js';
import { REFL_U } from './materials.js';
import { RIG } from './lightrig.js';

const QS = typeof location !== 'undefined' ? new URLSearchParams(location.search) : null;
const ENV_URL = './assets/env_ground.png';

// equirect 基：与 tools/bake_props_lit.env_frame() / make_env_ground.py 完全一致。
// 差一个符号，反射就会左右镜像 —— 但因为是模糊的湿地，肉眼很难发现，所以这里钉死。
const _up = new THREE.Vector3().fromArray(RIG.up || [0, -1, 0]).normalize();
const _e1 = new THREE.Vector3(1, 0, 0);
_e1.addScaledVector(_up, -_e1.dot(_up)).normalize();
const _e2 = new THREE.Vector3().crossVectors(_up, _e1).normalize();

export class GroundReflection {
  constructor(cfg = CONFIG.refl) {
    this.cfg = cfg || {};
    this.enabled = this.cfg.enabled !== false && !(QS && QS.get('refl') === '0');
    this.stats = { enabled: this.enabled, ready: false, stage: this.enabled ? 'loading' : 'disabled', url: ENV_URL };
    this.apply();
    if (this.enabled) this._load();
  }

  /** 把 cfg 刷进共享 uniform（改完参数 / 调参台调用一次即可） */
  apply() {
    const c = this.cfg;
    REFL_U.uReflGain.value = this.enabled ? (c.gain ?? 3.0) : 0;
    REFL_U.uReflMaxI.value = c.maxI ?? 0.22;
    REFL_U.uReflBand.value = c.band ?? 0.06;
    REFL_U.uReflFall.value = c.falloff ?? 8.0;
    REFL_U.uReflWetBase.value = c.wetBase ?? 0.55;
    REFL_U.uReflE1.value.copy(_e1);
    REFL_U.uReflE2.value.copy(_e2);
    this.stats.enabled = this.enabled;
    this.stats.gain = REFL_U.uReflGain.value;
  }

  setEnabled(on) { this.enabled = !!on; this.apply(); }

  /** ?refl=2 诊断视图：把反射的贡献画成品红（不影响其它任何东西） */
  setDebug(on) { REFL_U.uReflDebug.value = on ? 1 : 0; this.stats.debug = !!on; }

  get ready() { return !!this.stats.ready; }

  _load() {
    const tex = new THREE.TextureLoader().load(
      ENV_URL,
      (t) => {
        this.stats.ready = true;
        this.stats.stage = 'loaded';
        this.stats.size = [t.image.width, t.image.height];
        console.log('[refl] env', this.stats.size.join('×'), 'ready');
      },
      undefined,
      (e) => {
        this.stats.stage = 'env-fail';
        this.stats.error = String((e && e.message) || e);
        console.warn('[refl] envmap 读取失败，反射保持关闭', this.stats.error);
        this.enabled = false;
        this.apply();
      },
    );
    tex.colorSpace = THREE.NoColorSpace;   // 与烘焙脚本同口径：PNG 字节直接当线性值用
    tex.flipY = false;                     // v=0 → 第 0 行（地平线），与 dirToUV 一致
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    REFL_U.uReflTex.value = tex;
    this.stats.stage = 'texture-set';
  }
}
