// 引导系统的共享**只读**状态：guidance.js 写，fog.js / stream.js / 旧门禁读。
//
// 单一真相源：
//   · 方向/路线 = guidance 的 orbDir/path/route（orb 拥有 pos/path，guidance 只做派生）
//   · 空气墙 = guidance 预分配对象（已带 solid:true/walk:false，stream.collidersNear 直接引用，
//     不每帧 {...w} 复制新对象）
//   · 体积云 = guidance 预分配对象（fog.js 每帧读，按 kind 分桶做体积步进）
//
// seals 契约（R3 与 render-visual 冻结，2026-11-17；统一单列表 + kind）：
//   预分配数组，合计 ≤ 12（**dense 在前 4、light 在后 8**），元素 {x,y,z,r,density,kind}：
//     · kind='dense'（≤4）：r 5–7，density 0.75–1.0；**世界固定 chunk 量化锚点**
//       x=(cx+0.5)*24 / z=12（侧开口 z=7）/ y=f*4.2+1.7；只在非引导方向（身后列/侧开口/硬空气墙同列），
//       与 orb 前进方向夹角 ≥35°、不压楼梯列/landing；同一 region（玩家 chunk 列+楼层+光球方向 30° 扇区）
//       内坐标逐帧不变，跨 chunk（进新 chunk ≥4m 滞回）/换层/扇区变化才重排。
//     · kind='light'（≤8）：r 9–14，density 0.15–0.30；坐标由 (cx,f,salt) 哈希确定性生成 → 世界固定、
//       走回来一致；可分布在走廊/上方/引导方向（低密度不遮挡）。
//   缺失 kind → fog 按 'dense' 兼容；density≤0 的条目跳过；多于容量忽略。
//   pause/trip/无路线/玩家在楼梯井 → length=0（数组不换引用）；guideState.active=false 时 fog 不渲染任何云。
//
// 纪律：除 guidance.js 外任何模块都**不得写**这里（读可以）。
export const guideState = {
  active: false,
  path: [],        // [{cx,f}] 路线节点（紧凑）
  route: new Set(),// Set<'cx,f'>（快照/门禁用）
  goal: null,
  playerNode: null,
  // ---- 7-a 光球方向（fallback 路线模式下 orbMode=false） ----
  orbMode: false,
  orbDirOk: false,
  orbDirX: 0,
  orbDirZ: 0,
  // ---- R3 体积云（dense/light 统一列表）----
  airWalls: [],        // 世界坐标 AABB（已带 solid/walk），由 world.collidersNear 直接引用
  seals: [],           // [{x,y,z,r,density,kind:'dense'|'light'}]（≤12，guidance 独占写）
  sealCountDense: 0,   // 当前 dense 数量（调试/QA 只读）
  sealCountLight: 0,   // 当前 light 数量
  // R3 云 region（只读/QA）：dense 世界锚点 = 12m 网格量化锚点 ± 固定偏移；同 region 内坐标逐帧不变。
  cloudRegionX: null,  // 量化锚点 ax（世界 x，12m 网格；null=当前无云）
  cloudRegionF: null,  // 楼层
  cloudRegionDir: 0,   // 身后方向符号（±1）
  cloudFadePhase: 'steady', // 'steady' | 'out' | 'in'（重锚 0.2s 淡出+0.2s 淡入）
  cloudReanchors: 0,   // 累计重锚次数（QA 断言"跨 region 才重锚"用）
  stairTarget: null,
  urgency: 0,
  updatedAt: 0,
};

/** 兼容旧接口：彻底清空（旧代码路径用；guidance 内部走 length=0 的零分配清理）。 */
export function clearGuideState() {
  guideState.active = false;
  guideState.path = [];
  guideState.route = new Set();
  guideState.goal = null;
  guideState.playerNode = null;
  guideState.orbMode = false;
  guideState.orbDirOk = false;
  guideState.orbDirX = 0;
  guideState.orbDirZ = 0;
  guideState.airWalls = [];
  guideState.seals = [];
  guideState.sealCountDense = 0;
  guideState.sealCountLight = 0;
  guideState.cloudRegionX = null;
  guideState.cloudRegionF = null;
  guideState.cloudRegionDir = 0;
  guideState.cloudFadePhase = 'steady';
  guideState.cloudReanchors = 0;
  guideState.stairTarget = null;
}
