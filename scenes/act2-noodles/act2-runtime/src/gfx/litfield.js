// 蒙皮 NPC 的「位置驱动环境光」—— 把一个烘死在一块地方的环境项，换成随**实时位置**算的值。
//
// 为什么需要这个文件（2026-11-21，奶奶走后发现）：
//   受光轨（lit: 'runtime'）里，环境项 uLEnv 是**建材质时写一次**的常量，来源是 props.json 的
//   litAmb；而 11 具蒙皮 NPC 一条 litAmb 都没写 → uLEnv 恒等于 0，也就是"周围一片的反弹光"
//   这一项对 NPC 完全不存在。站着不动的 NPC 看不出来（他们正好都在灶台亮区里，key/sign 够用），
//   但一个**要走 5 米、从暗巷走进灶台暖光**的人就藏不住了：她在暗处和灯下一样亮，等于贴上去的。
//
// 为什么不是"烘一次 lightAt"：她的位置是剧情驱动的（从街口走到孩子旁边再坐下），
//   任何一个固定位置的 SH 都只对那一刻成立；而且这条轨本来就是**实时**的（法线跟着骨骼转），
//   没有理由把环境项又退回烘焙。所以这里按位置实时算：
//
//   env = 灶台暖弹 × 1/(1+(d/R)²)  +  招牌天光 × 1/(1+(d/Rs)²)
//
//   · 距离用世界距离，衰减形状和着色器里 uLPracF 同一族（1/(1+x²)），所以"她走到哪儿亮多少"
//     和场景里点云的明暗分布同源，不是另造一套曲线；
//   · 颜色全部取自 lightrig.js 的实测 rig（灶台暖光色 / 灯箱冷白），不在这里手填 RGB ——
//     换 rig（?rig=old）时这里自动跟着换；
//   · 纯函数、不 import three、不碰 DOM：能离线单测，也能被别处（小件、道具、以后的宠物）复用。
//
// 用法：
//   1) 物件上打开 —— props.json 那一条写 "litLive": true（吃全局 CONFIG.litLive）
//      或 "litLive": { "lamp": 0.7, "gndK": 0.5 }（逐件覆盖，缺的键从全局补）；
//   2) 每帧由 stage.applyUniforms 用它刷新 uLEnv / 半球 / 接触暗部（见 gfx/stage.js）。
//
// ★ 参数口径：
//   lamp / lampRange  灶台暖弹的强度与半径。**半径给大一点**（默认 5 m）：这是"漫射反弹"，
//                     比直射（uLPracF = 4 m）铺得开，否则人一出灯圈就断崖式变暗。
//   sign / signRange  招牌天光。近场给一点冷白，让人在灯箱下不至于被暖弹染成橘色；
//                     远场它会自己衰减，所以暗巷里的人不会被它提亮。
//   up / down / hemi  半球分配（只改 env 在"朝天/朝下"面上的分配，不改总量）。
//   gndK / gndR       接触暗部：离地 gndR 米内把**环境项**压到 gndK 倍（着色器里按逐点高度算）。
//                     这是"站/坐在什么东西上"的关键线索 —— 不压的话脚和屁股下面永远是亮的。
import { RIG } from './lightrig.js';

export const LITFIELD_DEFAULTS = {
  on: true,           // false = 完全不接管（回落成静态 uLEnv，用于 A/B）
  gain: 1.0,          // 总倍率
  lamp: 0.55,         // 灶台暖弹强度（× RIG.practical.intensity）
  lampRange: 5.0,     // 暖弹衰减半径（米）
  sign: 0.22,         // 招牌天光强度（× RIG.sign.colour）
  signRange: 9.0,     // 天光衰减半径（米）
  hemi: 1.0,          // 0 = 常量 env（旧行为），1 = 纯半球
  up: 1.20,           // 朝天面倍率
  down: 0.45,         // 朝下面倍率（地面反弹少，暗面靠它压深）
  azK: 0.35,          // 水平方向性：朝店面那侧比朝暗街那侧亮
  gndK: 0.62,         // 贴地那一段的环境光倍率（1 = 关）
  gndR: 0.60,         // 接触暗部的高度（米）
};

const PRAC = RIG.practical;
const SGN = RIG.sign.colour;

/** 世界点 p → 局部环境辐照度（写进 out[0..2]）。
 *  @param {{x:number,y:number,z:number}|number[]} p 世界坐标（Vector3 / 数组都吃）
 *  @param {object} [cfg]  LITFIELD_DEFAULTS 的覆盖项
 *  @param {number[]} [out] 复用数组，省掉每帧一次分配
 *  @returns {number[]} [r, g, b]（**未乘反照率**，和 uLEnv 同一个量纲） */
export function sampleLitField(p, cfg = null, out = [0, 0, 0]) {
  const c = cfg || LITFIELD_DEFAULTS;
  const px = p.x ?? p[0], py = p.y ?? p[1], pz = p.z ?? p[2];
  const dx = px - PRAC.position[0];
  const dy = py - PRAC.position[1];
  const dz = pz - PRAC.position[2];
  const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
  // 1/(1+(d/R)²)：d=0 → 1，d=R → 0.5，d=2R → 0.2。和着色器的 uLPracF 同族，观感连得上。
  const rl = Math.max(0.2, c.lampRange ?? LITFIELD_DEFAULTS.lampRange);
  const rs = Math.max(0.5, c.signRange ?? LITFIELD_DEFAULTS.signRange);
  const lampK = 1 / (1 + (d / rl) * (d / rl));
  const signK = 1 / (1 + (d / rs) * (d / rs));
  const lampG = (c.lamp ?? LITFIELD_DEFAULTS.lamp) * PRAC.intensity;
  const signG = (c.sign ?? LITFIELD_DEFAULTS.sign);
  const g = c.gain ?? 1;
  out[0] = (PRAC.colour[0] * lampG * lampK + SGN[0] * signG * signK) * g;
  out[1] = (PRAC.colour[1] * lampG * lampK + SGN[1] * signG * signK) * g;
  out[2] = (PRAC.colour[2] * lampG * lampK + SGN[2] * signG * signK) * g;
  return out;
}

/** 调试读数：一个位置此刻会拿到多少环境光（调参台/探针用，不参与渲染） */
export function litFieldInfo(p, cfg = null) {
  const e = sampleLitField(p, cfg);
  const lum = 0.2126 * e[0] + 0.7152 * e[1] + 0.0722 * e[2];
  return {
    env: e.map((v) => +v.toFixed(4)),
    lum: +lum.toFixed(4),
  };
}
