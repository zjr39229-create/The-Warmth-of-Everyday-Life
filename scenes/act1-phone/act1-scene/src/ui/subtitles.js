// 第一幕 · 字幕适配层（**薄封装**，不重写任何曲线）
//
// 真正的发射器是跨幕共享的 **shared/subtitle-core.js**（缝合契约 §2/§3/§4）：
//   · 第一幕：场景内 `#act-subs`，z-index=3（#view 0 < 字幕 3 < #phone 5），黑体 hei；
//   · 外壳（二/三幕）：`#subtitle`，iframe 之上、#wash 之下；
//   两边共用**同一份** STYLES 纯数据表与同一套逐帧驱动（transform/opacity/filter）。
//
// 本文件只做四件事（全部是"第一幕特有"的接线，不含任何字幕曲线/数值）：
//   1. 根节点 id 钉死 `act-subs`、z-index 钉死 3（外壳 verify-subtitles 直接 query）；
//   2. 复用 page.html 里可能已存在的静态 `#act-subs`（phone-visual 的写域）——
//      先摘掉旧节点再由 core 建唯一节点，避免重复 id；
//   3. 注入第一幕特有的 **遮罩 + 正片叠底** CSS（用户 A40/A41：不要描边、文字做遮罩 + 正片叠底）；
//      multiply 由 core 按背景明度切换（亮→multiply 墨层、暗→alpha 浅色回退）；
//   4. `window.__ACTORS = { subtitles }`（外壳 verify-subtitles 依赖）。
//
// 接口
//   new Subtitles({ camera, host?, zIndex?, max? })
//   subtitles.emit({ text, anchor:{x,y,z} })   世界锚点 → 屏幕投影（人影头部 feetY+height*0.92）
//   subtitles.update(dt) / clear() / setLumaSampler(fn) / count / project(x,y,z)
//   projectAnchor(camera, anchor) → {x, y, visible}（纯函数导出，node 可测）
export {
  STYLES,
  SubtitleLayer,
  projectWorld,
  sampleKeys,
  CORE_VERSION,
} from '../../../../../shared/subtitle-core.js';

import { SubtitleLayer as _CoreLayer, projectWorld } from '../../../../../shared/subtitle-core.js';
import { createLumaSampler } from '../actors/luma.js';

/** 第一幕字幕层契约（外壳 verify-subtitles / 层序门禁直接读这两个值） */
export const Z_INDEX = 3;
export const ROOT_ID = 'act-subs';
export const ACT1_STYLE_ID = 'act1-subtitles-style';

// 第一幕特有样式：只补 core 没有的两项 —— 层序兜底 / 遮罩。
// "文字做遮罩"：文字作为墨层被一组柔边遮罩裁切，边缘像"墨压进画面"而不是浮层；
// 只在 multiply 模式启用（data-render 由 core 按背景明度写）；暗背景回退 alpha 时关掉，保住可读性。
const ACT1_CSS = `
  #act-subs {
    z-index: ${Z_INDEX};
    overflow: hidden;
    pointer-events: none;
  }
  #act-subs .act-sub-hei[data-render="multiply"] {
    -webkit-mask-image:
      linear-gradient(180deg, rgba(0,0,0,0) 0%, #000 9%, #000 88%, rgba(0,0,0,0) 100%),
      linear-gradient(90deg, rgba(0,0,0,0) 0%, #000 6%, #000 94%, rgba(0,0,0,0) 100%);
    mask-image:
      linear-gradient(180deg, rgba(0,0,0,0) 0%, #000 9%, #000 88%, rgba(0,0,0,0) 100%),
      linear-gradient(90deg, rgba(0,0,0,0) 0%, #000 6%, #000 94%, rgba(0,0,0,0) 100%);
    -webkit-mask-size: 100% 100%;
    mask-size: 100% 100%;
    -webkit-mask-repeat: no-repeat;
    mask-repeat: no-repeat;
    -webkit-mask-composite: source-in;
    mask-composite: intersect;
  }
`;

/** 世界锚点 → 屏幕 CSS 像素（纯函数，node 可测；缺 camera 时回中心） */
export function projectAnchor(camera, anchor) {
  if (!anchor || !Number.isFinite(anchor.x) || !Number.isFinite(anchor.y) || !Number.isFinite(anchor.z)) return null;
  return projectWorld(camera, anchor.x, anchor.y, anchor.z);
}

function injectAct1Style() {
  if (typeof document === 'undefined') return false;
  if (document.getElementById(ACT1_STYLE_ID)) return true;
  const st = document.createElement('style');
  st.id = ACT1_STYLE_ID;
  st.textContent = ACT1_CSS;
  (document.head || document.documentElement).appendChild(st);
  return true;
}

export class Subtitles extends _CoreLayer {
  /**
   * @param {object} opts
   *  camera  three 相机（世界锚点投影用；App 每帧在 subtitles.update 前已更新相机矩阵）
   *  host    容器（默认 document.body；page.html 静态层会被复用）
   *  zIndex  固定 3（契约；传别的值也只接受数字，默认 3）
   *  max     同屏上限（默认 3）
   */
  constructor({ camera = null, host = null, zIndex = Z_INDEX, max = 3 } = {}) {
    // phone-visual 可能在 page.html 里放一个静态 #act-subs（带层序 CSS）：
    // 先摘掉它（记录附加 class），再由 core 建唯一根节点，避免 duplicate id。
    let priorClasses = null;
    if (typeof document !== 'undefined') {
      const prior = document.getElementById(ROOT_ID);
      if (prior) {
        priorClasses = Array.from(prior.classList);
        if (prior.parentNode) prior.parentNode.removeChild(prior);
      }
    }

    super({
      host,
      zIndex: Number.isFinite(zIndex) ? zIndex : Z_INDEX,
      camera,
      max,
      rootId: ROOT_ID,
    });

    // 继承 page.html 静态容器上的附加 class（core 的 .subtitle-core-root 必须保留）
    if (priorClasses) {
      for (const c of priorClasses) {
        if (c && c !== 'subtitle-core-root') this.root.classList.add(c);
      }
    }
    injectAct1Style();

    // 外壳 verify-subtitles 读 window.__ACTORS.subtitles；旧 main 的 __ACTORS（trip 等）保留
    if (typeof window !== 'undefined') {
      const bag = (window.__ACTORS && typeof window.__ACTORS === 'object') ? window.__ACTORS : (window.__ACTORS = {});
      bag.subtitles = this;
    }
  }

  /** 发射一条"从头顶来"的字幕：anchor 传人影头部世界坐标即可 */
  emitHead({ text, anchor = null, style = 'hei', life = 0 } = {}) {
    return this.emit({ text, anchor, style, life });
  }

  /**
   * 装上背景明度采样器（luma.js，5Hz + 延迟 1 帧）：字幕按背后成片亮度选深/浅字，
   * 并决定 multiply 是否可用（暗背景自动退 alpha 浅色）。由 App 在 post 就绪后调用一次。
   *
   * ★ 第一幕排版适配：core 是按**世界锚点**位置采明度的，而 hei 的文字画在锚点**上方**
   *   （rise 曲线，字形中心≈锚点上 50px@720）。若按锚点采样，亮墙/亮窗上方的字会被判成
   *   "暗背景"→ 退 alpha 浅色字 → 在亮底上发虚（2026-11-17 canonical 实测：字幕区域
   *   luma 0.29–0.36，采样点 0.30 < core 的 fallbackInkBelow 0.34）。这里把采样点上移到
   *   字形中心附近、取两点较亮值，**不改 shared 的曲线/阈值**，只修正"采哪里"。
   *
   * @param {{renderer:object, post:object}} deps
   * @returns {boolean} 是否装上（post 未就绪/失败 → false，字幕退化成常量 0.5，不崩）
   */
  attachLuma({ renderer = null, post = null } = {}) {
    try {
      const sampler = createLumaSampler({ renderer, post });
      if (!sampler) return false;
      const viewH = () => {
        const h = (typeof window !== 'undefined' && window.innerHeight) || 720;
        return h > 0 ? h : 720;
      };
      // 字形中心 ≈ 锚点上 7% 视口高（hei 96px@720 半行高）；再往上一档取较亮值
      const centered = (x, y) => {
        const up = viewH() * 0.070;
        const a = sampler(x, y - up);
        const b = sampler(x, y - up * 0.55);
        return Number.isFinite(a) && Number.isFinite(b) ? (a > b ? a : b) : 0.5;
      };
      centered.snapshot = () => sampler.snapshot();
      centered.dispose = () => sampler.dispose();
      centered.raw = sampler;                      // 调试：原始锚点采样
      this.setLumaSampler(centered);
      this._lumaSampler = centered;
      return true;
    } catch (e) {
      return false;
    }
  }

  /** 本层是否"活着"（调试/门禁用） */
  get mounted() {
    return !!(this.root && this.root.parentNode);
  }
}
