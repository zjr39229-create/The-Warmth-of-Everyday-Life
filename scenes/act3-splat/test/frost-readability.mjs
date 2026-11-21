// 可读性判据：不再依赖「实心白像素」。
//
// 旧实现要求 r,g,b>244 的实心白来取样。本轮白字恢复成满不透明的干净白（硬边），
// 但为了不依赖「实心白像素」这一实现细节，判据仍然用三层同帧 + 纯色掩膜定位字形
// （详见 test/title-glass.mjs）：
//   composite（玻璃 + 白字） / substrate（只藏白字，只留玻璃） / street（关玻璃 + 藏题签）
// 返回值保持旧结构 {all:{pixels,median,weakPct}, glyphs:[...]}，其中
//   median = 字形像素上 **白字 vs 裸街景** 的亮度比（旧判据同义：ink vs backdrop，
//   只是现在 backdrop 不再有雾层/暗背板，所以这个数就是白字自身的分离度）。
// 另外附上本轮新增的玻璃亮度与硬边数据，供调用方断言「玻璃不比街景暗」。
import { measureTitleGlass } from './title-glass.mjs';

export async function measureInk(page) {
  const m = await measureTitleGlass(page);
  const conv = s => ({ pixels: s.n, median: s.median, p10: s.p10, mean: s.mean, weakPct: s.weakPct });
  return {
    all: conv(m.inkOverStreet),
    glyphs: m.glyphs.map(g => ({ pixels: g.pixels, median: g.inkOverStreet.median, mean: g.inkOverStreet.mean })),
    // 新判据（本轮）：白字 vs 玻璃衬底、玻璃 vs 裸街景、硬边宽度、干净白
    inkOverGlass: m.inkOverGlass,
    glassVsStreet: m.glass.vsStreet,
    detailRatio: m.glass.detailRatio,
    edge: m.edge,
    core: m.glyphs.map(g => g.core),
  };
}
