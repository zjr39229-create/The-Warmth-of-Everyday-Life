// URL 参数与调色/渲染参数表。
// 所有可调项集中在这里，改观感不用翻代码；URL 覆盖优先级最高。
const QS = new URLSearchParams(location.search);

export const qs = (k, d = null) => (QS.has(k) ? QS.get(k) : d);
export const qf = (k, d) => {
  const v = QS.get(k);
  return v === null || v === '' || Number.isNaN(+v) ? d : +v;
};
// 布尔参数：唯一真假解释器。"关"的语义覆盖 0/false/off/no（大小写不敏感）。
// 教训：旧实现只认 '0'/'false'，导致 ?wb=off、?shadow=off 等被解析成 true，A/B 全部失效。
const FALSY = new Set(['0', 'false', 'off', 'no']);
export const qb = (k, d) => (QS.has(k) ? !FALSY.has(String(QS.get(k)).toLowerCase()) : d);

// 机位基准：meta.start_cam（见 tools/probe_scene.py 的边界扫描）
export const META = {
  pos: [-0.612, -0.026, 2.793],
  yaw: 176.9,
  pitch: 0.9,
};

export const CAM = {
  // A 机位：沿 fwd 前移 2.0 m，yaw +4°（见 PLAN §2.2 / §8）
  forward: qf('cam', qf('forward', 2.0)),
  sidewalk: qf('sidewalk', 0.32),
  eyeH: qf('eyeh', 0),
  yawOffset: qf('dyaw', 14.0),
  pitch: qf('pitch', 0.9),
  entryPitch: qf('entryPitch', -15.0),
  fov: qf('fov', 37.0),
  parallaxYaw: qf('parYaw', 1.4),
  parallaxPitch: qf('parPitch', 1.0),
};

// 手机在手里的姿态（屏占比/俯角可 URL 调，方便 A/B）
export const PHONE = {
  dist: qf('phoneDist', 0.30),
  low: qf('phoneLow', -0.020), // 相对视线向下偏移（m）
  tilt: qf('phoneTilt', 0.14), // 屏幕法线朝上的倾斜量（越大手机越躺）
  style: qs('phoneStyle', 'shaded'), // shaded（v3 法线着色）| structured | noise（对照）
  dim: qf('phoneDim', 1.0), // 机身整体明度（1 = 审计后白机观感）
  density: qf('phoneDensity', 1.0),
  // U18：剪影点尺寸倍数。1.45 会在轮廓外形成"毛边"（尺寸大 → 方块探出形状边界），默认降到 1.15，
  // 轮廓感改由亮度强调承担；?rimSize=1.45 可回 A/B。
  rimSize: qf('rimSize', 1.0),   // U18：剪影只提亮不改尺寸，保证点径/点距比值统一
  rimGain: qf('rimGain', 1.0),
};

// 手机屏照片的"相机成像"处理（对比度/暗角/颗粒/高光晕）；?photoGrade=0 出对比
export const PHOTO = {
  grade: qb('photoGrade', true),
};

// 分级（lead 拍板 C1：淡暖梦幻 + 近景对比回收 10–15% + 天顶轻冷色）
export const LOOK = {
  grade: qs('grade', 'pale'), // pale | paledusk | dusk | day（对照）
  exposure: qf('exposure', 1.045),
  lift: qf('lift', 0.009),
  warmWhite: [0.950, 0.925, 0.900],
  contrast: qf('contrast', 0.965),
  wb: qb('wb', true),
  green: qb('green', false),
  wbGain: [1.02, 1.0, 0.97],
  shoulder: qf('shoulder', 0.815), // 高光 shoulder 膝点（>0 才启用）
  saturation: qf('sat', 0.92),
  warmTint: [0.022, 0.008, -0.006],
  curve: qf('curve', 0.195),
  grain: qf('grain', 0.020),
  vignette: qf('vig', 0.28),
  // 点云近景对比回收：雾权重越低（越近）对比越高
  nearContrast: qf('nearContrast', 0.135),
  nearSat: qf('nearSat', 0.10),
  // 大气散射：远 → 变淡/变亮/偏冷（别把树洗掉，特征距离放远）
  fogOn: qb('fog', true),
  fogDist: qf('fogDist', 32.0),
  fogMax: qf('fogMax', 0.38),
  fogColor: [0.68, 0.635, 0.558],
  // 丁达尔光柱
  raysOn: qb('rays', true),
  rayAmount: qf('rayAmt', 0.87),
};

// 渲染
export const GFX = {
  scale: qf('scale', 1.0), // 渲染倍率（%），调试用
  dprMax: Math.min(window.devicePixelRatio || 1, qf('dprMax', 1.5)),
  dofOn: qb('dof', true),
  dofStrength: qf('dofStrength', 0.020), // 入场：只把背景拉虚，手机本体保持对焦（否则机身点被 DOF 糊成灰团）
  dofMaxCoc: qf('dofMaxCoc', 0.029),
  postOn: qb('post', true),
  sceneOn: qb('scene', true), // ?scene=0 只画手机（调机身边框用）
  phoneOn: qb('phone', true), // ?phone=0 不画手机（抠图/轮廓检查用）
  screenOn: qb('screen', true), // ?screen=0 不画 DOM 屏幕（只留机身粒子，抠图检查用）
  bloomOn: qb('bloom', true),
  bloomStrength: qf('bloomStrength', 0.24),
  bloomThreshold: qf('bloomThr', 0.84),
  // 标题后的晶体层（与雾层分离的第二张半分辨率场）：A/B 与调参开关
  crystalOn: qb('crystal', true),
  refrPx: qf('refr', 10.0), // 逐切面折射位移（px @1440×810 基准，2–10 推荐）
  // 景深对焦距离（m）：入场对手机，抬头对街景
  focusEntry: qf('focusEntry', PHONE.dist),
  focusStreet: qf('focusStreet', 8.5),
};

// 时间轴（秒），全部可在 URL 里加减；数字以 play/act3.js 为准
export const TIME = {
  enter: qf('timeEnter', 0.9), // 入场落定 → 第一条气泡
  msg2: qf('timeMsg2', 2.4), // 第二条气泡
  input: qf('timeInput', 3.0), // 输入条出现（可打字）
  replyDelay: qf('timeReplyDelay', 1.45), // 发送 → 朋友回复
  tapDelay: qf('timeTapDelay', 1.75), // 发送 → 「点击放下手机」
  raiseDur: qf('timeRaise', 2.0), // 抬头时长
  orbDelay: qf('timeOrb', 1.5), // 点击 → 光球出现
  orbDur: qf('timeOrbDur', 2.6), // 光球飞行时长
  titleDelay: qf('timeTitle', 2.0), // 点击 → 标题开始
  orbHideAt: qf('timeOrbHide', 0.40), // 标题进度到多少时隐藏光球
  endDelay: qf('timeEnd', 9.0), // 点击 → end
  freeze: qb('freeze', false),
  speed: qf('speed', 1.0),
};

export const DEBUG = {
  hud: qb('hud', false),
  autoplay: qb('autoplay', false) || qb('shot', false),
  shot: qs('shot', null),
  flatBg: qb('flatbg', false), // ?flatbg=1 天空换成洋红（抠图检查轮廓用）
  t: qf('t', NaN),
  bench: qb('bench', false),
  preloadParam: qb('preload', false),
  shellPortrait: null,
};

export const EASE = {
  linear: (t) => t,
  outCubic: (t) => 1 - Math.pow(1 - t, 3),
  inCubic: (t) => t * t * t,
  inOutCubic: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  outQuart: (t) => 1 - Math.pow(1 - t, 4),
  outExpo: (t) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t)),
  inOutSine: (t) => -(Math.cos(Math.PI * t) - 1) / 2,
  smooth: (t) => t * t * (3 - 2 * t),
  outBack: (t) => 1 + 2.2 * Math.pow(t - 1, 3) + 1.2 * Math.pow(t - 1, 2),
};



















