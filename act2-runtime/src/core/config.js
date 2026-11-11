// 全局参数：所有"魔法数字"集中在这里。
// 想改观感先改这里；URL 参数可覆盖（见 applyOverrides）。
import * as THREE from 'three';

export const RIG = {
  eye: [2.7435119061990223, 0.17552295376117266, -0.7005540315927244],
  up: [0.006258409919355812, -0.9921369857137043, -0.12500013553675077],
  forward: [0.7730, -0.0746, 0.6300],
  yaw: 50.6 * Math.PI / 180,
  // 网页 RIG 的主光（光线传播方向）；烘焙与阴影都读这一份
  light: { dir: [-0.546, 0.761, -0.349], intensity: 1.55 },
};

export const CONFIG = {
  fov: 50,
  startPitch: -48,          // 初始俯角（度）
  // 姿态：吃面时从 A 插值到 B（眼位 + FOV）。
  // 俯仰不在这里——俯仰归玩家（鼠标），否则"弯腰"会把视线从碗上拽走。
  posture: {
    A: { fwd: 0.08, drop: 0.15, fov: 50 },   // 常态前倾
    B: { fwd: 0.14, drop: 0.27, fov: 42 },   // 吃面弯腰
  },
  // 鼠标视角：指针锁定 + 准星在正中（标准 FPS），灵敏度按 FOV 缩放
  // 俯仰不设"正常"上限——玩家可以一直仰到天。
  // 只留 ±85° 的硬边界：fwd 一旦与 UP 平行，right = cross(fwd,UP) 会退化成零向量，
  // 整个投影变 NaN；85° 时半 FOV 25°，画面顶端已经翻过天顶，观感上就是"随便看"。
  look: {
    sens: 0.0022,           // 弧度/像素（基准 FOV = 50°）
    pitchMin: -85 * Math.PI / 180,
    pitchMax: 85 * Math.PI / 180,
  },
  eat: {
    in: 0.6,      // 前倾用时
    swap: 2.4,    // 面条状态切换
    end: 3.6,     // 咬完
    hold: 3.9,    // 开始回位
    out: 1.3,     // 回位用时
    bites: 3,
    promptAngle: 8,
  },
  // 吃完之后的"凝视"阶段
  gaze: {
    steamAngle: 7,        // 准星离灶口 7° 内出「E 凝视」（4.5 m 处约 55 cm）
    steamIdle: 0.55,      // 吃完后蒸汽的常驻强度（不是满的，满的留给结尾）
    idleLerp: 0.8,        // 常驻强度逼近速度（每秒）
    breathe: 0.08,        // 常驻时的呼吸幅度
    dolly: 5.5,           // 推镜时长（秒）
    dollyDist: 2.0,       // 终点距灶口（米）
    dollyDy: 0.03,        // 终点比灶口高（米）
  },
  // 世界打开：每加一个通道只要加一行，renderer 会自己应用
  clarity: {
    fog: { from: 0.10, to: 0.02 },
    exposure: { from: 0.85, to: 1.05 },
    far: { from: 6, to: 60 },
    vignette: { from: 0.62, to: 0.17, css: true },
  },
  refs: {
    // 灶口：门头「重」「庆」两字中间的正下方、柜台里面。
    // 做法：把招牌放大到 4 倍打刻度，量出「重」=px457–527、「庆」=562–627，
    // 中点 545；再从座位机位（眼位 P2 / yaw60.5 / FOV50 / 1600×900）反解，
    // 让柜台面（h=1.00 m）这一点正好投到 px=545。招牌面高 2.43 m。
    steam: [6.081, -0.157, 2.505],
    bowl: [3.064, 0.730, -0.362],    // 面碗底心
  },
  // 结尾转场的时间轴（可整段替换；以后加逻辑就往这里加 step）
  // 吃完最后一口不自动开演：停在"蒸汽常驻"，等玩家凝视灶口按 E。
  // 推镜与蒸汽升满同时进行，最后泛白并停住（不转黑）。
  ending: {
    steps: [
      { type: 'parallel', dur: 5.5, steps: [
        { type: 'dolly', at: 'steam', dur: 5.5, dist: 2.0, dy: 0.03 },
        { type: 'ramp', channel: 'steam', to: 1.0, dur: 5.5 },
      ] },
      { type: 'wash', color: '#fff', dur: 2.6 },
      { type: 'emit', name: 'ending:done' },
    ],
  },
};

export const V3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);
export const UP = V3(RIG.up).normalize();
export const EYE0 = V3(RIG.eye);
export const F0 = V3(RIG.forward).normalize();

// 姿态点：沿地面系抬升/前移，避免"Y 向下"的坑
export function postureEye(p) {
  return EYE0.clone().addScaledVector(F0, p.fwd).addScaledVector(UP, -p.drop);
}

// URL 覆盖：?fov=55 —— 只覆盖顶层简单值，够调试用
// 点径的调试开关在 main.js（?dot=N 要等物件加载完才能设）
export function applyOverrides(q = location.search) {
  const p = new URLSearchParams(q);
  if (p.has('fov')) CONFIG.fov = +p.get('fov');
}
