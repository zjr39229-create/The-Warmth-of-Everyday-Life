// 可读性判据：不再依赖「实心白像素」。
//
// 旧实现要求 r,g,b>244 的实心白来取样，字一旦半透明 + 模糊就没有样本了。
// 现在字形本身是半透明模糊的，可读性由「白字 vs 它自己的玻璃衬底」承担，
// 所以判据改成三层同帧 + 纯色掩膜（详见 test/title-glass.mjs）：
//   composite（玻璃+白字） / substrate（只藏白字） / street（关玻璃 + 藏题签）
// 返回结构保持兼容：{all:{pixels,median,weakPct}, glyphs:[...]}，
// median 现在是字形像素上 composite/substrate 的亮度对比比（≥1 越大越可读）。
import { measureTitleGlass } from './title-glass.mjs';

export async function measureInk(page) {
  const m = await measureTitleGlass(page);
  return {
    all: m.all,
    glyphs: m.glyphs,
    overStreet: m.overStreet,
    substrateVsStreet: m.substrateVsStreet,
    glassRegion: m.glassRegion,
  };
}
