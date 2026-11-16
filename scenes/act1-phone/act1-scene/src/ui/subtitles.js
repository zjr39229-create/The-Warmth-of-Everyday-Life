// 第一幕字幕适配层（薄封装）
//
// 真正的发射器是跨幕共享的 **shared/subtitle-core.js**（缝合契约 §2/§3/§4）：
// 第一幕（场景内 `#act-subs`，z=3，低于手机 5）与外壳（`#subtitle`，iframe 之上、
// #wash 之下）用的是**同一份** STYLES 纯数据表与同一套逐帧曲线。
//
// 这里只做两件事：
//   1. re-export STYLES / SubtitleLayer，保持第一幕原有 import 路径与类名不变；
//   2. 继承一层 `Subtitles`，让 main.js 的 `new Subtitles({ zIndex: 3, camera })` 不用改。
//
// 注意：本文件不再包含任何曲线/数值；改字幕手感一律改 shared/subtitle-core.js 的 STYLES。
export { STYLES, SubtitleLayer, projectWorld, sampleKeys } from '../../../../../shared/subtitle-core.js';

import { SubtitleLayer as _CoreLayer } from '../../../../../shared/subtitle-core.js';

/** 第一幕用：默认挂在 body 上、z-index=3（#view 1 < 字幕 3 < 手机 5） */
export class Subtitles extends _CoreLayer {}
