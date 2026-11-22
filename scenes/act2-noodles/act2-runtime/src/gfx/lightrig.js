// 光照基准（唯一数据源）—— 来自实测反解：light_rig.json
//
// 数值**不要改**，除非 light_rig.json 也一起改（tools/check_rig_sync.py 会核对）。
// 参考实现：origin/feature/act2-scene 的 demo_fused（点云 + 外部模型 + 地面投影）。
//
// 关键事实（照抄会踩的坑，见 LIGHTING-PLAN-2.md）：
//   1) key.direction = −forward，而 forward ⊥ up → dot(key, up) = 0：主光是**掠射**的，
//      对水平面（桌面/地面）贡献≈0；水平面几乎全靠 sign（近垂直的灯箱补光）。
//   2) 因此 METHOD §3.2 的"中心投影"阴影会除零，阴影必须用 **ray-OBB + sign 方向**。
//   3) ambient 是**暖**的（R/B≈1.53）：暗部本来就是暖的，不要为了"冷阴影"去改它。
//
// 用法：`?rig=old` 回退到旧版（烘焙/运行时曾用的 key 方向），只用于 A/B 对照。

const QS = typeof location !== 'undefined' ? new URLSearchParams(location.search) : null;
export const RIG_VERSION = 'act2-look-v2';
export const RIG_MODE = QS && QS.get('rig') === 'old' ? 'old' : 'measured';

// 实测（light_rig.json 原样）
export const RIG_MEASURED = {
  up: [0.006258409919355812, -0.9921369857137043, -0.12500013553675077],
  seatEye: [2.7435119061990223, 0.17552295376117266, -0.7005540315927244],
  forward: [0.7727184402528133, -0.07454480279988113, 0.6303564741230049],
  right: [-0.6347180826150625, -0.10053493897372992, 0.7661760121845423],
  ambient: { colour: [0.09797726571559906, 0.07582315057516098, 0.0643845945596695], intensity: 1.0 },
  key: {
    colour: [0.6654689908027649, 0.5702621936798096, 0.5462942123413086],
    direction: [-0.7727184402528133, 0.07454480279988113, -0.6303564741230049],
    intensity: 1.45,
  },
  sign: {
    colour: [0.92, 0.96, 1.0],
    direction: [-0.3511678839788755, 0.9207317465050024, -0.17010046513648047],
    intensity: 1.15,
  },
  // M0 新增：灶台暖光。当前只作为烘焙/报告基准，
  // 点云场景本身不吃实时 practical（场景颜色是扫描烘死的）。
  practical: {
    colour: [1.0, 0.72, 0.45],
    position: [6.081, -0.157, 2.505],
    intensity: 0.25,
    falloffM: 4.0,
  },
  toneCurve: {
    luminancePercentiles: [
      0.016645157486200334, 0.02865483593195677, 0.07343984395265579,
      0.1619485467672348, 0.3674056679010391, 0.7284387946128847,
      0.9984945440292359,
    ],
    gamma: 1.0,
  },
  ground: { n: [-0.006258409919355812, 0.9921369857137043, 0.12500013553675077], d: -1.1194034432406412 },
};

// 旧版（烘焙脚本原来硬编码的近似：key 下倾 50°、强度 1.55）—— 只给 A/B
export const RIG_OLD = {
  ...RIG_MEASURED,
  key: {
    colour: [0.665, 0.570, 0.546],
    direction: [-0.546, 0.761, -0.349],
    intensity: 1.55,
  },
};

export const RIG = RIG_MODE === 'old' ? RIG_OLD : RIG_MEASURED;

/** 场景点/道具的标准着色（与 METHOD §3.1 + demo 实现一致；rim 取 METHOD 版） */
export function shade(albedo, normal, viewDir) {
  const n = normal, vd = viewDir;
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const lam = Math.max(0, -dot(n, RIG.key.direction));
  const top = Math.max(0, -dot(n, RIG.sign.direction));
  const rim = Math.pow(1 - Math.max(0, -dot(n, vd)), 3) * 0.35;
  return [0, 1, 2].map((i) => albedo[i] * (
    RIG.ambient.colour[i]
    + RIG.key.colour[i] * lam * RIG.key.intensity
    + RIG.sign.colour[i] * top * RIG.sign.intensity
    + RIG.sign.colour[i] * rim
  ));
}

/** 沿某盏灯把世界点投到地面（ray-plane），返回地面交点；掠射时返回 null */
export function projectToGround(p, lightDir) {
  const d = lightDir[0] * RIG.ground.n[0] + lightDir[1] * RIG.ground.n[1]
    + lightDir[2] * RIG.ground.n[2];
  if (Math.abs(d) < 1e-4) return null;                 // 平行地面 → 无投影
  const t = -(RIG.ground.n[0] * p[0] + RIG.ground.n[1] * p[1]
    + RIG.ground.n[2] * p[2] + RIG.ground.d) / d;
  if (t < 0) return null;
  return [p[0] + lightDir[0] * t, p[1] + lightDir[1] * t, p[2] + lightDir[2] * t];
}
