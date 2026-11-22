// 第二幕「观感参数」集中层 (look-tuning)
// ---------------------------------------------------------------
// 目的：把"要反复和导演对齐的观感量"集中到一处，全部可被 URL 覆盖，
//       后续再接 ?tune=look 调参台（面板按本文件的 LOOK 结构自动生成）。
//
// 使用：main.js 里 `applyLookTuning(CONFIG, QS)` 在 CONFIG 建好、QS 解析后调用一次。
//       之后各子系统照常读 CONFIG（dof / particles / post 三组），不需要知道 URL。
//
// URL 覆盖（正式演出用不带参数的默认值；调试时可现场改）：
//   DOF：   ?fstop=1.4  ?focal=50  ?sensorH=24  ?dofMax=26  ?dofNearK=.5 ?dofFarK=1.8 ?dofBase=.04 ?dofRad=1.2 ?bokeh=0
//   粒子：  ?sizeScene=1 ?sizeProp=1.4 ?sizeNpc=1 ?dotScene=1 ?dotProp=1.15 ?dotNpc=1 ?propDrift=.55 ?driftAmp=.012 ?driftNear=.18
//   后期：  ?grain=.03 ?ca=.18 ?grade=.35 ?contrast=1.06 ?sat=1.05 ?temp=.02 ?bloomStrength=.3
//
// 设计约定：
//   · 默认值 = 我们自己先定的一版"能看"的效果，导演看过再一起调；
//   · 物理光圈是"真算 CoC 上限"，再被 maxCoc（艺术上限）夹住：既物理又有安全阀；
//   · bokeh 形状（16 tap 圆盘）给开关，?bokeh=0 退回 4 邻域软模糊（用户对 bokeh 观感持保留意见）。

export const LOOK = {
  // ---------------- 景深：物理光圈 + 艺术上限 ----------------
  dof: {
    physical: true,     // true = 用薄透镜算 CoC 上限；false = 旧的手调 maxCoc
    focalMm: 42,        // 等效焦距（mm）
    fNumber: 1.8,       // 光圈值（越小越虚）
    sensorHeightMm: 24, // 全画幅传感器高（mm）→ 把 mm 换算成屏幕像素
    maxCoc: 26,         // 艺术上限（900p 归一化像素）：物理算出来更大时被这里夹住
    nearK: 0.55,        // 近侧曲线倍率（焦点以近）——旧 0.2 太保守，近处几乎不虚
    farK: 1.8,          // 远侧曲线倍率（焦点以后）
    base: 0.04,         // 对焦点上的残留虚化（0..1），"眼睛蒙了一层"的底噪
    rad: 1.0,           // 半径总倍率（?dof=2 时由 main 覆盖成 1.8）
    bokeh: true,        // true = 16 tap 黄金角圆盘（有 bokeh 形状）；false = 4 邻域软模糊
    // 物理模式下绕过情节层段表的三个量（段表会每帧写 maxCoc/nearK/farK）
    physMaxCoc: 30,     // 物理模糊的像素上限（900p 归一化）——安全夹子，防糊成泥
    physNearK: 0.55,    // 物理模式近侧曲线倍率
    physFarK: 1.8,      // 物理模式远侧曲线倍率
  },

  // ---------------- 粒子：统一尺度 / 统一运动 ----------------
  particles: {
    baseSizeMul: 1.1,   // 点径全局倍率（原 uSizeMul 默认值）
    sceneSizeMul: 1.0,  // 场景点径倍率（背景不动它）
    propSizeMul: 1.65,  // 静物点径倍率："更大"（配合 propKeep 抽稀成"更稀疏"）
    propKeep: 0.80,     // 静物点云保留比例（0.8 = 丢 20% 点，更稀疏；?propKeep= 可调）
    chromaClean: 0.60,  // 非场景点云高亮降色度（0 = 关；治亮边缘绿/品红边）
    npcSizeMul: 1.0,    // NPC 点径倍率（CONFIG.npc.dotPx 仍是上限）
    sceneDotMul: 1.0,   // 逐件 dotPx 上限再乘一个角色倍率
    propDotMul: 1.00,
    npcDotMul: 1.0,
    sceneDrift: 1.0,    // 场景漂移强度（相对 CONFIG.drift.amp）
    propDrift: 0.55,    // 静物漂移强度：按导演"所有东西都参与粒子流动"给一个可调比例
    npcDrift: 0.22,     // NPC 漂移（人比环境小一个量级）
    amp: 0.012,         // 基础幅度（米）
    breathAmp: 0.006,   // 慢呼吸附加幅度（米）
    breathHz: 0.064,    // 呼吸频率
    nearKeep: 0.18,     // 近景保留比例（0 = 近处完全不漂）
    nearRange: [1.3, 5.3], // 近景 → 全幅 的过渡距离（米）
  },

  // ---------------- 后处理：完整栈的默认参数 ----------------
  // 现有：DOF / bloom / shoulder / S 曲线 / dither / vignette / warmth 都在跑。
  // 这里补的是"更完整的一层"：颗粒、色散、色彩分级（对比/饱和/色温）。
  post: {
    grain: 0.020,      // 胶片颗粒（0 = 关；0.02 很轻）
    ca: 0.08,          // 径向色散（0 = 关；只作用在画面边缘；入场眩晕阶段自动关）
    grade: 0.35,       // 色彩分级总强度（0 = 退回原观感）
    contrast: 1.06,    // 对比度（1 = 不动）
    saturation: 1.05,  // 饱和度（1 = 不动）
    temperature: 0.02, // 色温（正 = 偏暖）
    bloom: 0.30,       // 泛光总强度（保留现有泛光，只是集中到这里）
  },
};

// 读 URL 数字（没有就返回 fallback；空串/NaN 也 fallback）
function num(QS, key, fallback) {
  if (!QS.has(key)) return fallback;
  const v = +QS.get(key);
  return Number.isFinite(v) ? v : fallback;
}
function bool(QS, key, fallback) {
  if (!QS.has(key)) return fallback;
  const v = String(QS.get(key)).toLowerCase();
  return !(v === '0' || v === 'false' || v === 'off' || v === 'no');
}

/**
 * 把 LOOK 默认值 + URL 覆盖灌进 CONFIG（原地修改，返回值就是 LOOK 便于 main 取用）。
 * 必须在 QS 解析之后、子系统构造之前调用一次。
 */
export function applyLookTuning(CONFIG, QS) {
  // ---- DOF ----
  const D = LOOK.dof;
  D.physical = bool(QS, 'physical', D.physical);
  D.focalMm = num(QS, 'focal', D.focalMm);
  D.fNumber = num(QS, 'fstop', D.fNumber);
  D.sensorHeightMm = num(QS, 'sensorH', D.sensorHeightMm);
  D.maxCoc = num(QS, 'dofMax', D.maxCoc);
  D.nearK = num(QS, 'dofNearK', D.nearK);
  D.farK = num(QS, 'dofFarK', D.farK);
  D.base = num(QS, 'dofBase', D.base);
  D.rad = num(QS, 'dofRad', D.rad);
  D.bokeh = bool(QS, 'bokeh', D.bokeh);
  D.physMaxCoc = num(QS, 'dofPhysMax', D.physMaxCoc);
  D.physNearK = num(QS, 'dofPhysNear', D.physNearK);
  D.physFarK = num(QS, 'dofPhysFar', D.physFarK);

  if (CONFIG.dof) {
    Object.assign(CONFIG.dof, {
      physical: D.physical, focalMm: D.focalMm, fNumber: D.fNumber,
      sensorHeightMm: D.sensorHeightMm, maxCoc: D.maxCoc,
      nearK: D.nearK, farK: D.farK, base: D.base, bokeh: D.bokeh,
      physMaxCoc: D.physMaxCoc, physNearK: D.physNearK, physFarK: D.physFarK,
    });
  }

  // ---- 粒子 ----
  const P = LOOK.particles;
  P.baseSizeMul = num(QS, 'sizeBase', P.baseSizeMul);
  P.sceneSizeMul = num(QS, 'sizeScene', P.sceneSizeMul);
  P.propSizeMul = num(QS, 'sizeProp', P.propSizeMul);
  P.npcSizeMul = num(QS, 'sizeNpc', P.npcSizeMul);
  P.sceneDotMul = num(QS, 'dotScene', P.sceneDotMul);
  P.propDotMul = num(QS, 'dotProp', P.propDotMul);
  P.npcDotMul = num(QS, 'dotNpc', P.npcDotMul);
  P.propKeep = Math.max(0.05, Math.min(1, num(QS, 'propKeep', P.propKeep)));
  P.chromaClean = Math.max(0, Math.min(1, num(QS, 'chromaClean', P.chromaClean)));
  P.sceneDrift = num(QS, 'sceneDrift', P.sceneDrift);
  P.propDrift = num(QS, 'propDrift', P.propDrift);
  P.npcDrift = num(QS, 'npcDrift', P.npcDrift);
  P.amp = num(QS, 'driftAmp', P.amp);
  P.breathAmp = num(QS, 'driftBreath', P.breathAmp);
  P.nearKeep = num(QS, 'driftNear', P.nearKeep);
  CONFIG.particles = P;

  // 旧 CONFIG.drift / CONFIG.npc 保持兼容：让"按角色默认值"和"全局幅度"都从 LOOK 来。
  if (CONFIG.drift) {
    CONFIG.drift.byRole = { scene: 1, prop: 1, npc: 1 }; // 导演口径：所有东西都参与粒子流动
    CONFIG.drift.amp = P.amp;
    CONFIG.drift.breathAmp = P.breathAmp;
    CONFIG.drift.nearKeep = P.nearKeep;
    CONFIG.drift.nearRange = P.nearRange;
  }
  if (CONFIG.npc) CONFIG.npc.drift = P.npcDrift;

  // ---- 后处理 ----
  const Q = LOOK.post;
  Q.grain = num(QS, 'grain', Q.grain);
  Q.ca = num(QS, 'ca', Q.ca);
  Q.grade = num(QS, 'grade', Q.grade);
  Q.contrast = num(QS, 'contrast', Q.contrast);
  Q.saturation = num(QS, 'sat', Q.saturation);
  Q.temperature = num(QS, 'temp', Q.temperature);
  Q.bloom = num(QS, 'bloomStrength', Q.bloom);
  CONFIG.post = Q;

  return LOOK;
}
