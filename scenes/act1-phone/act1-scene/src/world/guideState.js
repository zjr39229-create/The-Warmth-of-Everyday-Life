// 引导系统的共享状态：guide.js 写，fog.js / stream.js 读。
// （main.js 的接线只允许 3 行，所以用模块级单例传"雾封 / 空气墙"，避免再动装配。）
export const guideState = {
  active: false,
  path: [],        // [{cx,f}]
  route: null,     // Set<'cx,f'>
  goal: null,
  playerNode: null,
  airWalls: [],    // 世界坐标 AABB，由 world.collidersNear 合并
  seals: [],       // {x,y,z,r} 体积雾封
  stairTarget: null,
  urgency: 0,
  updatedAt: 0,
};

export function clearGuideState() {
  guideState.active = false;
  guideState.path = [];
  guideState.route = null;
  guideState.goal = null;
  guideState.playerNode = null;
  guideState.airWalls = [];
  guideState.seals = [];
  guideState.stairTarget = null;
}
