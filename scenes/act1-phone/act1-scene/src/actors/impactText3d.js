// 第一幕 · 撞击文字「真 3D 世界空间字体」（Round7-B / task-44 重写）
//
// 用户 R7 修正：
//   ① **不要发射后往玩家脸上瞬移**（已删除救救援/瞬移逻辑）；
//   ② "总是有东西" = 一串字**发射一次**必然飞行到达玩家视野，并且**永远保持在视野内**（软约束，不瞬移）；
//   ③ 只面向玩家相机前方一定空间**发射一次**，随后自然漂浮 + 淡出；
//   ④ 风格：**白色字 + 毛玻璃模糊 + 整体模糊淡出**（不要暗芯亮边）。
//
// 实现
//   · spawn：从 NPC 头/嘴 anchor 发射，目标 = **当前相机前方 3–6m 的视野内点**
//     （NDC 在 |x|<0.6、|y|<0.5 内采样；用相机 fwd/up/right + tanHalfFov 精确映射）；
//     若 anchor 不合法/身后/太远 → 直接在该视野内点生成，并给一次"发射"初速（仍然只发射一次）。
//   · 飞行：初速朝目标 + 软吸引（APPROACH_K/C）→ 必然到达视野；之后自然上浮 + 正弦漂移 + 轻 roll。
//   · 视野软约束（每帧）：投影到 NDC；若 z 在相机后或 |x|>0.72 / |y|>0.62，用**平滑速度**把位置拉回
//     视野内的点（速度混合，绝不瞬移）；自然漂浮不被吃掉。
//   · 风格：Canvas 白色字（900 粗 + 柔光/柔边/轻微暗影保证亮背景可读），2–3 层近白半透明"毛玻璃"叠加；
//     **模糊淡出**：末段 0.5s alpha 线性降 + 预烘焙模糊纹理权重升高（整体越来越模糊）。
//   · 真 3D：纹理贴平面，scene 内渲染（参与 DOF/fog），depthTest=true / depthWrite=false / 高 renderOrder，
//     每帧 billboard 面向相机 + 轻微 roll/tilt。
//
// 不变量
//   · 不 import trip / director / 剧情状态；
//   · **不要静态 import 进 impact.js**（impact.js 保持 node 单测无 DOM/THREE 依赖；由 app/assemble 注入）。
//   · 纯几何/运动函数（pickSpawn/stepParticle/projectToNdc/applyViewConstraint/alphaAt/blurAt/...）不碰 DOM，node 可测。
import * as THREE from 'three';

export const IMPACT_TEXT3D = Object.freeze({
  MAX_ACTIVE: 8,
  // ---- 发射（只发一次）----
  SPAWN_DIST_MIN: 3.0,
  SPAWN_DIST_MAX: 4.2,
  SPAWN_NDC_X: 0.45,         // 目标点 NDC |x| 上限（采样范围；更靠中心）
  SPAWN_NDC_Y: 0.35,
  SPEED_MIN: 5.0,            // 初速（m/s）
  SPEED_MAX: 9.0,
  APPROACH_K: 5.5,           // 朝目标软吸引刚度（保证"发射必达视野"）
  APPROACH_C: 3.0,           // 软吸引阻尼
  HOVER_SPEED: 0.16,         // 到达后自然上浮（m/s）
  FLOAT_AMP: 0.012,          // 正弦漂浮幅度（m/s 量级）
  FLOAT_HZ: 0.7,
  ROLL_MAX: 0.10,            // 轻 roll（rad）
  TILT_MAX: 0.06,
  // ---- 视野软约束（不瞬移）----
  VIEW_NDC_X: 0.55,
  VIEW_NDC_Y: 0.45,
  VIEW_PULL_K: 10.0,         // 速度混合速率（1/s；快速镜头转动也拉得回来）
  VIEW_PULL_MAX_SPEED: 8.0,  // 拉回时的速度上限（m/s；仍是速度积分，不瞬移）
  // ---- 生命/淡出 ----
  LIFE_MIN: 1.4,
  LIFE_MAX: 1.8,
  FADE: 0.5,                 // 末段淡出（alpha 降 + 模糊增强）
  // ---- 风格（白色 + 毛玻璃 + 模糊）----
  STYLE: 'white-blur',
  TEXT_FILL: 'rgba(255,255,255,1)',      // 白色字基础色
  TEXT_GLOW: 'rgba(255,255,255,0.55)',      // 柔光
  TEXT_SHADOW: 'rgba(6,8,12,0.72)',        // 柔影（不是暗芯）
  // R8：磨砂做在**字形本身**（无矩形背景）：
  //   · FROST_FILL 半透明冷白磨砂字身；FROST_EDGE 沿字形轮廓的暗柔边（亮白走廊可读）；
  //   · FROST_NOISE 字形内部轻噪声/雾斑；FROST_LAYERS 同字形多层偏移模糊叠出玻璃厚度。
  FROST_FILL: 'rgba(244,249,255,0.92)',
  FROST_TINT: 'rgba(226,236,250,0.20)',
  FROST_EDGE: 'rgba(12,16,24,0.66)',
  FROST_EDGE_BLUR: 9,
  FROST_BODY_BLUR: 2.2,
  FROST_NOISE: 0.35,
  FROST_LAYERS: 3,
  GLASS_OPACITY: 0.22,       // 毛玻璃层
  GLASS_SCALE: 1.05,
  HALO_OPACITY: 0.14,
  BLUR_FADE: 0.5,            // 模糊淡出时长（与 FADE 同步）
  LAYER_Z: 0.025,
  // ---- 渲染基础 ----
  CANVAS_W: 1024,
  CANVAS_H: 256,
  PLANE_W: 1.32,
  FONT_SIZE: 190,
});

// ------------------------------------------------------------------ 纯工具
function fin(v, d = 0) { return Number.isFinite(v) ? v : d; }
function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }

function norm3(v, fallback) {
  const x = fin(v && v.x, fallback ? fallback.x : 0);
  const y = fin(v && v.y, fallback ? fallback.y : 0);
  const z = fin(v && v.z, fallback ? fallback.z : 0);
  const len = Math.hypot(x, y, z);
  if (!(len > 1e-6)) return { x: fallback ? fallback.x : 0, y: fallback ? fallback.y : 0, z: fallback ? fallback.z : -1 };
  return { x: x / len, y: y / len, z: z / len };
}

export function intensity01(intensity) {
  const I = Number.isFinite(intensity) ? intensity : 1;
  return clamp01((Math.max(0.15, Math.min(2, I)) - 0.25) / 1.75);
}

/** 相机前向（THREE camera 或纯对象；纯函数测试也可直接传向量） */
export function cameraForwardOf(camera, out = { x: 0, y: 0, z: -1 }) {
  if (!camera) return out;
  try {
    const v = camera.getWorldDirection && camera.getWorldDirection(new THREE.Vector3());
    if (v) return { x: v.x, y: v.y, z: v.z };
  } catch (e) { /* 纯对象 fallback */ }
  if (camera.quaternion) {
    try {
      const v = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
      return { x: v.x, y: v.y, z: v.z };
    } catch (e) { /* ignore */ }
  }
  if (camera.forward) return norm3(camera.forward, { x: 0, y: 0, z: -1 });
  return out;
}

/** 相机基向量（纯函数；正交化，非法输入退默认） */
export function cameraBasis(camForward = null, camUp = null, camRight = null) {
  const fwd = norm3(camForward, { x: 0, y: 0, z: -1 });
  let up = norm3(camUp, { x: 0, y: 1, z: 0 });
  let right = norm3(camRight, { x: 1, y: 0, z: 0 });
  const fu = fwd.x * up.x + fwd.y * up.y + fwd.z * up.z;
  up = norm3({ x: up.x - fwd.x * fu, y: up.y - fwd.y * fu, z: up.z - fwd.z * fu }, { x: 0, y: 1, z: 0 });
  const fr = fwd.x * right.x + fwd.y * right.y + fwd.z * right.z;
  right = norm3({ x: right.x - fwd.x * fr, y: right.y - fwd.y * fr, z: right.z - fwd.z * fr }, { x: 1, y: 0, z: 0 });
  return { fwd, up, right };
}

/** 相机 FOV 投影常数（纯函数；缺省 58° 16:9） */
export function fovParams(fovDeg = 58, aspect = 16 / 9) {
  const v = (Number.isFinite(fovDeg) ? fovDeg : 58) * Math.PI / 180;
  const a = Number.isFinite(aspect) && aspect > 0.1 ? aspect : 16 / 9;
  const tanHalfFovY = Math.tan(v / 2);
  return { tanHalfFovY, tanHalfFovX: tanHalfFovY * a };
}

/**
 * 相机前方**视野内**某点（纯函数）：用 NDC 坐标反算世界点。
 * @returns {{x,y,z}} 世界坐标；NDC 由传入的 ndcX/ndcY 保证在视野内。
 */
export function inViewPoint({
  camPos = null, camForward = null, camUp = null, camRight = null,
  dist = 4, ndcX = 0, ndcY = 0, tanHalfFovX = 0.985, tanHalfFovY = 0.554,
} = {}) {
  const basis = cameraBasis(camForward, camUp, camRight);
  const cp = { x: fin(camPos && camPos.x), y: fin(camPos && camPos.y), z: fin(camPos && camPos.z) };
  const d = Math.max(0.5, fin(dist, 4));
  const tx = Math.max(-0.95, Math.min(0.95, fin(ndcX, 0))) * Math.max(1e-3, tanHalfFovX) * d;
  const ty = Math.max(-0.95, Math.min(0.95, fin(ndcY, 0))) * Math.max(1e-3, tanHalfFovY) * d;
  return {
    x: cp.x + basis.fwd.x * d + basis.right.x * tx + basis.up.x * ty,
    y: cp.y + basis.fwd.y * d + basis.right.y * tx + basis.up.y * ty,
    z: cp.z + basis.fwd.z * d + basis.right.z * tx + basis.up.z * ty,
  };
}

/** 世界点 → NDC（纯函数；等价 THREE.Vector3.project） */
export function projectToNdc({ pos, camPos, camForward, camUp, camRight, tanHalfFovX = 0.985, tanHalfFovY = 0.554 } = {}) {
  const basis = cameraBasis(camForward, camUp, camRight);
  const rel = {
    x: fin(pos && pos.x) - fin(camPos && camPos.x),
    y: fin(pos && pos.y) - fin(camPos && camPos.y),
    z: fin(pos && pos.z) - fin(camPos && camPos.z),
  };
  const depth = rel.x * basis.fwd.x + rel.y * basis.fwd.y + rel.z * basis.fwd.z;
  if (!(depth > 1e-3)) return { x: 0, y: 0, z: 1, behind: true };
  const tx = rel.x * basis.right.x + rel.y * basis.right.y + rel.z * basis.right.z;
  const ty = rel.x * basis.up.x + rel.y * basis.up.y + rel.z * basis.up.z;
  return {
    x: tx / depth / Math.max(1e-3, tanHalfFovX),
    y: ty / depth / Math.max(1e-3, tanHalfFovY),
    z: 0, behind: false, depth,
  };
}

/**
 * 发射几何（纯函数）：
 *   目标点 = 相机前方 3–6m 的视野内点（NDC |x|<0.6、|y|<0.5 采样）；
 *   有效 anchor（NPC 头/嘴）→ 从 anchor 朝目标飞；否则直接在目标点附近生成 + 一次发射初速。
 */
export function pickSpawn({
  anchor = null, camPos = null, camForward = null, camUp = null, camRight = null,
  tanHalfFovX = 0.985, tanHalfFovY = 0.554, intensity = 1, rng = Math.random,
} = {}) {
  const C = IMPACT_TEXT3D;
  const R = typeof rng === 'function' ? rng : Math.random;
  const cp = { x: fin(camPos && camPos.x), y: fin(camPos && camPos.y), z: fin(camPos && camPos.z) };
  const basis = cameraBasis(camForward, camUp, camRight);
  const d = C.SPAWN_DIST_MIN + R() * (C.SPAWN_DIST_MAX - C.SPAWN_DIST_MIN);
  const ndcX = (R() * 2 - 1) * C.SPAWN_NDC_X;
  const ndcY = (R() * 2 - 1) * C.SPAWN_NDC_Y;
  const target = inViewPoint({ camPos: cp, camForward: basis.fwd, camUp: basis.up, camRight: basis.right, dist: d, ndcX, ndcY, tanHalfFovX, tanHalfFovY });
  const speed = C.SPEED_MIN + (C.SPEED_MAX - C.SPEED_MIN) * intensity01(intensity);

  // anchor 合法：有限、距相机 0.6–22m、在相机前方（dot≥0.2）
  let valid = false;
  let pos = null;
  if (anchor && Number.isFinite(anchor.x) && Number.isFinite(anchor.y) && Number.isFinite(anchor.z)) {
    pos = { x: anchor.x, y: anchor.y, z: anchor.z };
    const dx = pos.x - cp.x, dy = pos.y - cp.y, dz = pos.z - cp.z;
    const dist = Math.hypot(dx, dy, dz);
    const dot = dist > 1e-6 ? (dx * basis.fwd.x + dy * basis.fwd.y + dz * basis.fwd.z) / dist : -1;
    valid = dist >= 0.6 && dist <= 22 && dot >= 0.2;
  }
  if (valid) {
    const dir = norm3({ x: target.x - pos.x, y: target.y - pos.y, z: target.z - pos.z }, basis.fwd);
    return {
      pos, target, fallback: false, speed, ndc: { x: ndcX, y: ndcY }, dist: d,
      velocity: { x: dir.x * speed, y: dir.y * speed, z: dir.z * speed },
    };
  }
  // 后备：直接生成在目标点附近（保证发射后立刻在视野内），给一次"发射"初速（沿视线向前 + 轻微上抛）
  const back = 0.35;
  pos = {
    x: target.x - basis.fwd.x * back + basis.right.x * (R() * 2 - 1) * 0.10,
    y: target.y - basis.fwd.y * back + basis.up.y * (R() * 2 - 1) * 0.06 + 0.05,
    z: target.z - basis.fwd.z * back + basis.right.z * (R() * 2 - 1) * 0.10,
  };
  const launch = speed * 0.55;
  return {
    pos, target, fallback: true, speed, ndc: { x: ndcX, y: ndcY }, dist: d,
    velocity: {
      x: basis.fwd.x * launch + basis.up.x * 0.6,
      y: basis.fwd.y * launch + basis.up.y * 0.6,
      z: basis.fwd.z * launch + basis.up.z * 0.6,
    },
  };
}

export function makeLife(intensity = 1, rng = Math.random) {
  const C = IMPACT_TEXT3D;
  const R = typeof rng === 'function' ? rng : Math.random;
  const boost = (Math.max(0.25, Math.min(2, fin(intensity, 1))) - 1) * 0.10;
  return Math.max(C.LIFE_MIN, Math.min(C.LIFE_MAX, C.LIFE_MIN + R() * (C.LIFE_MAX - C.LIFE_MIN) + boost));
}

/** 透明度包络：0..life-fade 全亮，最后 FADE 秒线性淡出到 0（单调） */
export function alphaAt(age, life, fade = IMPACT_TEXT3D.FADE) {
  const A = fin(age, 0), L = Math.max(1e-3, fin(life, 1)), F = Math.max(0, fin(fade, 0.5));
  if (A <= 0) return 1;
  if (A >= L) return 0;
  const fadeStart = Math.max(0, L - F);
  if (A <= fadeStart) return 1;
  return clamp01((L - A) / Math.max(1e-3, F));
}

/** 模糊包络：末段 FADE 秒内 0→1（整体越来越模糊；单调） */
export function blurAt(age, life, fade = IMPACT_TEXT3D.BLUR_FADE) {
  const A = fin(age, 0), L = Math.max(1e-3, fin(life, 1)), F = Math.max(1e-3, fin(fade, 0.5));
  if (A <= L - F) return 0;
  if (A >= L) return 1;
  return clamp01((A - (L - F)) / F);
}

/**
 * 单颗粒积分（纯函数；mutate p）：朝 target 软吸引（发射必达视野）+ 自然漂浮 + 轻 roll。
 * age 超过 life 后 alive=false。视野软约束由 applyViewConstraint 单独处理（不在本函数）。
 */
export function stepParticle(p, dt, cfg = IMPACT_TEXT3D) {
  const d = Math.max(0, Math.min(0.1, fin(dt, 0)));
  if (!p || !p.alive) { if (p) p.alive = false; return p; }
  p.age = fin(p.age, 0) + d;
  if (p.age >= p.life) { p.alive = false; return p; }
  // 朝目标软吸引（目标是发射时选定的视野内点）
  p.vel.x += (p.target.x - p.pos.x) * cfg.APPROACH_K * d;
  p.vel.y += (p.target.y - p.pos.y) * cfg.APPROACH_K * d;
  p.vel.z += (p.target.z - p.pos.z) * cfg.APPROACH_K * d;
  const damp = Math.exp(-cfg.APPROACH_C * d);
  p.vel.x *= damp; p.vel.y *= damp; p.vel.z *= damp;
  p.pos.x += p.vel.x * d;
  p.pos.y += p.vel.y * d;
  p.pos.z += p.vel.z * d;
  // 自然漂浮：到达（速度小）后缓慢上浮 + 低频正弦漂移（不是颤抖）
  const speed = Math.hypot(p.vel.x, p.vel.y, p.vel.z);
  const hover = clamp01(1 - speed / 1.5);
  const seed = fin(p.seed, 0);
  p.pos.y += (cfg.HOVER_SPEED * hover + cfg.FLOAT_AMP * Math.sin(p.age * Math.PI * 2 * cfg.FLOAT_HZ + seed) * hover) * d;
  p.pos.x += cfg.FLOAT_AMP * 0.8 * Math.sin(p.age * Math.PI * 2 * cfg.FLOAT_HZ * 0.7 + seed * 1.3) * hover * d;
  p.roll = fin(p.roll, 0) + fin(p.rollSpeed, 0.25) * d;
  return p;
}

/**
 * 视野软约束（纯函数；**不瞬移**）：投影到 NDC；在身后或超出 VIEW_NDC → 用**速度混合**拉回
 * 当前相机前方的视野内点（速度上限 VIEW_PULL_MAX_SPEED；位置只经速度积分更新）。
 * @returns {{pulled:boolean, ndc:object}}
 */
export function applyViewConstraint(p, cam, dt, cfg = IMPACT_TEXT3D) {
  const d = Math.max(0, Math.min(0.1, fin(dt, 0)));
  if (!p || !p.alive || !cam) return { pulled: false, ndc: null };
  const basis = cameraBasis(cam.fwd, cam.up, cam.right);
  const ndc = projectToNdc({
    pos: p.pos, camPos: cam.pos, camForward: basis.fwd, camUp: basis.up, camRight: basis.right,
    tanHalfFovX: cam.tanHalfFovX, tanHalfFovY: cam.tanHalfFovY,
  });
  const out = ndc.behind || Math.abs(ndc.x) > cfg.VIEW_NDC_X || Math.abs(ndc.y) > cfg.VIEW_NDC_Y;
  if (!out) return { pulled: false, ndc };
  // 拉回目标：当前相机前方的视野内点（NDC clamp 到安全区），距离取当前深度（3–6m 内）
  const depth = Math.max(cfg.SPAWN_DIST_MIN, Math.min(cfg.SPAWN_DIST_MAX, ndc.behind ? cfg.SPAWN_DIST_MIN : fin(ndc.depth, 4)));
  const safeX = Math.max(-0.42, Math.min(0.42, ndc.behind ? 0 : fin(ndc.x, 0)));
  const safeY = Math.max(-0.32, Math.min(0.32, ndc.behind ? 0 : fin(ndc.y, 0)));
  const target = inViewPoint({
    camPos: cam.pos, camForward: basis.fwd, camUp: basis.up, camRight: basis.right,
    dist: depth, ndcX: safeX, ndcY: safeY,
    tanHalfFovX: cam.tanHalfFovX, tanHalfFovY: cam.tanHalfFovY,
  });
  // 平滑速度拉回：只改速度（速度混合），再由速度积分位置 → 永不瞬移
  const dx = target.x - p.pos.x, dy = target.y - p.pos.y, dz = target.z - p.pos.z;
  const dist = Math.hypot(dx, dy, dz);
  if (dist > 1e-5) {
    const wantSpeed = Math.min(cfg.VIEW_PULL_MAX_SPEED, dist * 3.5);
    const wx = dx / dist * wantSpeed, wy = dy / dist * wantSpeed, wz = dz / dist * wantSpeed;
    const k = Math.min(1, cfg.VIEW_PULL_K * d);
    p.vel.x += (wx - p.vel.x) * k;
    p.vel.y += (wy - p.vel.y) * k;
    p.vel.z += (wz - p.vel.z) * k;
    // 限速（防止软约束把速度拉爆）
    const sp = Math.hypot(p.vel.x, p.vel.y, p.vel.z);
    if (sp > cfg.VIEW_PULL_MAX_SPEED) {
      const s = cfg.VIEW_PULL_MAX_SPEED / sp;
      p.vel.x *= s; p.vel.y *= s; p.vel.z *= s;
    }
  }
  return { pulled: true, ndc };
}

/** 池槽选择（纯函数）：优先空闲；满了复用生命进度最大（最旧）的槽 */
export function pickSlot(parts, maxActive = IMPACT_TEXT3D.MAX_ACTIVE) {
  const n = Array.isArray(parts) ? parts.length : 0;
  for (let i = 0; i < n; i++) {
    if (!parts[i] || !parts[i].active) return { index: i, recycle: false };
  }
  let best = -1, bestProg = -1;
  for (let i = 0; i < n; i++) {
    const q = parts[i];
    if (!q || !q.active) continue;
    const prog = fin(q.age, 0) / Math.max(1e-3, fin(q.life, 1));
    if (prog > bestProg) { bestProg = prog; best = i; }
  }
  if (best >= 0) return { index: best, recycle: true };
  return { index: -1, recycle: false };
}

/** Canvas 白色字绘制（纯 Canvas2D；node 不调用）——白色基础色 + 柔光/柔边 + 轻微暗影，无暗芯亮边 */
function drawWhiteText(ctx, canvas, text, cfg) {
  const W = canvas.width, H = canvas.height;
  ctx.clearRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;
  let size = cfg.FONT_SIZE;
  const fontOf = (s2) => `900 ${s2}px "Microsoft YaHei","Noto Sans SC","PingFang SC","Heiti SC",sans-serif`;
  ctx.font = fontOf(size);
  const maxW = W * 0.86;
  let m = ctx.measureText(text);
  if (m.width > maxW) {
    size = Math.max(64, Math.floor(size * maxW / m.width));
    ctx.font = fontOf(size);
    m = ctx.measureText(text);
  }
  const x = W / 2, y = H / 2;
  const edgeW = Math.max(4, size * 0.11);
  // ① 沿字形轮廓的软影（大 blur、暗色、贴着笔画形状 → 亮白墙上有明暗对比，不是矩形）
  ctx.save();
  try { ctx.filter = 'blur(' + Math.max(10, cfg.FROST_EDGE_BLUR) + 'px)'; } catch (e) { /* ignore */ }
  ctx.fillStyle = 'rgba(8,10,14,0.52)';
  ctx.fillText(text, x + 1, y + 2);
  ctx.restore();
  // ② 字形轮廓清晰暗边（stroke 居中，白字身盖住内侧 → 只留贴合字形的深色边）
  ctx.save();
  try { ctx.filter = 'blur(1.0px)'; } catch (e) { /* ignore */ }
  ctx.lineWidth = edgeW;
  ctx.strokeStyle = cfg.FROST_EDGE;
  ctx.strokeText(text, x, y);
  ctx.restore();
  // ③ 白/冷白磨砂字身（实心填充，盖住轮廓内侧；可多遍轻微偏移叠出玻璃厚度）
  const layers = Math.max(1, Math.min(3, cfg.FROST_LAYERS));
  for (let i = layers - 1; i >= 0; i--) {
    ctx.save();
    try { ctx.filter = 'blur(' + (i === 0 ? 0.6 : 1.4 + i * 0.9) + 'px)'; } catch (e) { /* ignore */ }
    const off = i === 0 ? 0 : (i % 2 === 1 ? 1 : -1) * (0.8 + i * 0.7);
    ctx.fillStyle = i === 0 ? cfg.FROST_FILL : 'rgba(236,243,252,0.22)';
    ctx.fillText(text, x, y + off);
    ctx.restore();
  }
  // ④ 字形内部轻噪声/雾状斑驳（source-atop：只落在字形 alpha 内，不会形成矩形）
  ctx.save();
  try { ctx.globalCompositeOperation = 'source-atop'; } catch (e) { /* ignore */ }
  let seed = 1234567;
  for (let i = 0; i < text.length; i++) seed = (seed * 31 + text.charCodeAt(i) * 2654435761) >>> 0;
  const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const n = Math.round(160 * Math.max(0.2, Math.min(1, cfg.FROST_NOISE)));
  for (let k = 0; k < n; k++) {
    const px = x + (rand() * 2 - 1) * (m.width * 0.55 + size * 0.2);
    const py = y + (rand() * 2 - 1) * (size * 0.75);
    const rr2 = 1 + rand() * Math.max(1.5, size * 0.035);
    ctx.beginPath();
    ctx.ellipse(px, py, rr2, rr2 * (0.5 + rand() * 0.6), rand() * Math.PI, 0, Math.PI * 2);
    const a = 0.04 + rand() * 0.09;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,' + a.toFixed(3) + ')' : 'rgba(214,226,242,' + (a * 0.9).toFixed(3) + ')';
    ctx.fill();
  }
  ctx.restore();
  // ⑤ 字形内侧冷白高光细边（仍是字形形状）
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = Math.max(1, size * 0.012);
  ctx.strokeText(text, x, y);
  ctx.restore();
  return { width: Math.min(W * 0.9, m.width + size * 0.4) };
}



/** 预烘焙模糊纹理（毛玻璃/模糊淡出用；纯 Canvas2D） */
function drawBlurredTexture(ctx, canvas, text, cfg) {
  const W = canvas.width, H = canvas.height;
  ctx.clearRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  let size = cfg.FONT_SIZE;
  const fontOf = (s2) => `900 ${s2}px "Microsoft YaHei","Noto Sans SC","PingFang SC","Heiti SC",sans-serif`;
  ctx.font = fontOf(size);
  const maxW = W * 0.86;
  let m = ctx.measureText(text);
  if (m.width > maxW) {
    size = Math.max(64, Math.floor(size * maxW / m.width));
    ctx.font = fontOf(size);
    m = ctx.measureText(text);
  }
  // 模糊淡出纹理 = 更大模糊的字形磨砂（无矩形背景；淡出时字形整体糊掉）
  try { ctx.filter = 'blur(14px)'; } catch (e) { /* ignore */ }
  ctx.fillStyle = 'rgba(244,249,255,0.90)';
  ctx.fillText(text, W / 2, H / 2);
  try { ctx.filter = 'none'; } catch (e) { /* ignore */ }
}


export class ImpactText3D {
  constructor({ scene = null, camera = null, max = IMPACT_TEXT3D.MAX_ACTIVE, rng = Math.random, doc = null } = {}) {
    this.scene = scene;
    this.camera = camera;
    this.max = Math.max(1, Math.min(IMPACT_TEXT3D.MAX_ACTIVE, Math.floor(fin(max, IMPACT_TEXT3D.MAX_ACTIVE))));
    this._rng = typeof rng === 'function' ? rng : Math.random;
    this._doc = doc || (typeof document !== 'undefined' ? document : null);
    this.group = new THREE.Group();
    this.group.name = 'impact-text-3d';
    this.group.renderOrder = 40;
    if (scene && typeof scene.add === 'function') { try { scene.add(this.group); } catch (e) { /* 场景可选 */ } }
    this.pool = [];
    this.stats = { spawned: 0, recycled: 0, dropped: 0, active: 0 };
    this._tmpV = new THREE.Vector3();
    this._basis = {
      pos: { x: 0, y: 0, z: 0 }, fwd: { x: 0, y: 0, z: -1 },
      up: { x: 0, y: 1, z: 0 }, right: { x: 1, y: 0, z: 0 },
      tanHalfFovX: 0.985, tanHalfFovY: 0.554,
    };
  }

  get capacity() { return this.max; }

  /** 当前相机基向量/投影常数（每帧重算；billboard 与视野软约束共用） */
  _cameraBasis(cam) {
    const B = this._basis;
    try {
      const q = cam.quaternion;
      if (q) {
        const v = this._tmpV;
        v.set(0, 0, -1).applyQuaternion(q); B.fwd.x = v.x; B.fwd.y = v.y; B.fwd.z = v.z;
        v.set(0, 1, 0).applyQuaternion(q); B.up.x = v.x; B.up.y = v.y; B.up.z = v.z;
        v.set(1, 0, 0).applyQuaternion(q); B.right.x = v.x; B.right.y = v.y; B.right.z = v.z;
      } else {
        const f = cameraForwardOf(cam);
        B.fwd.x = f.x; B.fwd.y = f.y; B.fwd.z = f.z;
      }
    } catch (e) {
      B.fwd.x = 0; B.fwd.y = 0; B.fwd.z = -1;
    }
    B.pos.x = fin(cam.position && cam.position.x); B.pos.y = fin(cam.position && cam.position.y); B.pos.z = fin(cam.position && cam.position.z);
    const fp = fovParams(cam.fov, cam.aspect);
    B.tanHalfFovX = fp.tanHalfFovX; B.tanHalfFovY = fp.tanHalfFovY;
    return B;
  }

  _makeSlot() {
    const doc = this._doc;
    const C = IMPACT_TEXT3D;
    if (!doc || typeof doc.createElement !== 'function') return null;
    const mk = (w, h) => {
      const canvas = doc.createElement('canvas');
      canvas.width = w; canvas.height = h;
      const ctx = canvas.getContext('2d');
      return ctx ? { canvas, ctx } : null;
    };
    const sharpC = mk(C.CANVAS_W, C.CANVAS_H);
    const blurC = mk(C.CANVAS_W, C.CANVAS_H);
    if (!sharpC || !blurC) return null;
    const sharpTex = new THREE.CanvasTexture(sharpC.canvas);
    const blurTex = new THREE.CanvasTexture(blurC.canvas);
    for (const t of [sharpTex, blurTex]) { t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = false; }
    const aspect = C.CANVAS_H / C.CANVAS_W;
    const planeW = C.PLANE_W, planeH = C.PLANE_W * aspect;
    const geo = new THREE.PlaneGeometry(planeW, planeH);
    // fog:false：浓雾漂白（走廊实测）；depthTest:false：目标点可能落在门/墙/窗内部被遮挡
    // （用户要求"总有东西冲到玩家面前"，可见性优先；位置仍是世界空间，DOF 仍由后处理参与）。
    const mkMat = (map, opacity, blending, color) => new THREE.MeshBasicMaterial({
      map, transparent: true, opacity, depthTest: false, depthWrite: false,
      side: THREE.DoubleSide, blending, color, toneMapped: false, fog: false,
    });
    // 毛玻璃三层：后层柔光玻璃（放大半透明白）/ 核心白字 / 前层模糊光晕（Additive）
    const glass = new THREE.Mesh(geo, mkMat(sharpTex, C.GLASS_OPACITY, THREE.NormalBlending, 0xdfe8f5));
    const core = new THREE.Mesh(geo, mkMat(sharpTex, 0.97, THREE.NormalBlending, 0xffffff));
    const halo = new THREE.Mesh(geo, mkMat(blurTex, C.HALO_OPACITY, THREE.AdditiveBlending, 0xffffff));
    // post tonemap 会把普通白色压到 ~200 灰 → 白字用 HDR 白（>1）保证最终画面里是"真白"的磨砂字
    try { core.material.color.setRGB(2.1, 2.1, 2.1); } catch (e) { /* ignore */ }
    try { halo.material.color.setRGB(1.6, 1.6, 1.6); } catch (e) { /* ignore */ }
    glass.renderOrder = 40; core.renderOrder = 41; halo.renderOrder = 42;
    glass.position.z = -C.LAYER_Z; core.position.z = 0; halo.position.z = C.LAYER_Z;
    glass.scale.setScalar(C.GLASS_SCALE);
    halo.scale.setScalar(1.03);
    const g = new THREE.Group();
    g.add(glass); g.add(core); g.add(halo);
    g.visible = false;
    this.group.add(g);
    const slot = {
      group: g, glass, core, halo, sharpC, blurC, sharpTex, blurTex, geo,
      active: false, alive: false, text: '', age: 0, life: 1.6, seed: 0,
      pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 },
      target: { x: 0, y: 0, z: 0 },
      roll: 0, rollSpeed: 0, tilt: 0, ndc: null, fallback: false, pulled: 0,
    };
    this.pool.push(slot);
    return slot;
  }

  _draw(slot, text) {
    if (!slot || !slot.sharpC) return;
    drawWhiteText(slot.sharpC.ctx, slot.sharpC.canvas, text, IMPACT_TEXT3D);
    drawBlurredTexture(slot.blurC.ctx, slot.blurC.canvas, text, IMPACT_TEXT3D);
    slot.text = text;
    slot.sharpTex.needsUpdate = true;
    slot.blurTex.needsUpdate = true;
  }

  /**
   * 发射一颗 3D 白色毛玻璃文字（只发射一次；之后自然漂浮+淡出）。
   * @param {{anchor?:{x,y,z}|null, phrase?:string, intensity?:number, camera?:any}} o
   * @returns {boolean} true = 真的发射了
   */
  spawn({ anchor = null, phrase = '', intensity = 1, camera = null } = {}) {
    if (!this.scene || !this.group) return false;
    const cam = camera || this.camera;
    if (!cam) return false;
    const basis = this._cameraBasis(cam);
    const text = typeof phrase === 'string' && phrase.length ? phrase : '看路啊';
    let slot = null;
    const pick = pickSlot(this.pool, this.max);
    if (pick.index >= 0) {
      slot = this.pool[pick.index];
      if (pick.recycle) this.stats.recycled++;
    } else if (this.pool.length < this.max) {
      slot = this._makeSlot();
      if (!slot) { this.stats.dropped++; return false; }
    } else {
      this.stats.dropped++;
      return false;
    }
    const plan = pickSpawn({
      anchor, camPos: basis.pos, camForward: basis.fwd, camUp: basis.up, camRight: basis.right,
      tanHalfFovX: basis.tanHalfFovX, tanHalfFovY: basis.tanHalfFovY,
      intensity, rng: this._rng,
    });
    slot.active = true;
    slot.alive = true;
    slot.age = 0;
    slot.life = makeLife(intensity, this._rng);
    slot.seed = this._rng() * Math.PI * 2;
    slot.pos.x = plan.pos.x; slot.pos.y = plan.pos.y; slot.pos.z = plan.pos.z;
    slot.vel.x = plan.velocity.x; slot.vel.y = plan.velocity.y; slot.vel.z = plan.velocity.z;
    slot.target.x = plan.target.x; slot.target.y = plan.target.y; slot.target.z = plan.target.z;
    slot.fallback = !!plan.fallback;
    slot.pulled = 0;
    slot.roll = (this._rng() * 2 - 1) * IMPACT_TEXT3D.ROLL_MAX;
    slot.rollSpeed = (this._rng() * 2 - 1) * 0.18;
    slot.tilt = (this._rng() * 2 - 1) * IMPACT_TEXT3D.TILT_MAX;
    slot.ndc = {
      x: plan.target.x, y: plan.target.y, z: plan.target.z,   // 占位，update 首帧会换成 NDC
    };
    if (slot.text !== text) this._draw(slot, text);
    slot.group.position.set(slot.pos.x, slot.pos.y, slot.pos.z);
    slot.group.visible = true;
    this.stats.spawned++;
    return true;
  }

  /** 每帧：飞行/漂浮/视野软约束（不瞬移）/模糊淡出/billboard */
  update(dt, ctx = {}) {
    const cam = (ctx && ctx.camera) || this.camera;
    const d = Math.max(0, Math.min(0.1, fin(dt, 0)));
    const basis = cam ? this._cameraBasis(cam) : null;
    const camState = basis ? {
      pos: basis.pos, fwd: basis.fwd, up: basis.up, right: basis.right,
      tanHalfFovX: basis.tanHalfFovX, tanHalfFovY: basis.tanHalfFovY,
    } : null;
    let active = 0;
    for (let i = 0; i < this.pool.length; i++) {
      const s = this.pool[i];
      if (!s || !s.active) continue;
      stepParticle(s, d);
      if (camState) {
        const vc = applyViewConstraint(s, camState, d);
        s.ndc = vc.ndc;
        if (vc.pulled) s.pulled = (s.pulled || 0) + 1;
      }
      const alpha = s.alive ? alphaAt(s.age, s.life) : 0;
      if (!s.alive || alpha <= 0.001) {
        s.active = false;
        if (s.group) s.group.visible = false;
        continue;
      }
      active++;
      const blurK = blurAt(s.age, s.life);
      s.alpha = alpha;
      s.blur = blurK;
      const g = s.group;
      g.position.set(s.pos.x, s.pos.y, s.pos.z);
      if (cam && cam.quaternion) {
        g.quaternion.copy(cam.quaternion);
        g.rotateZ(s.roll);
        g.rotateX(s.tilt + Math.sin(s.age * 1.4 + s.seed) * 0.02);
      }
      // 白色字 + 毛玻璃；末段模糊淡出：核心 alpha 降、模糊层权重升
      s.core.material.opacity = 0.97 * alpha * (1 - 0.65 * blurK);
      s.glass.material.opacity = IMPACT_TEXT3D.GLASS_OPACITY * alpha * (1 - 0.35 * blurK);
      s.halo.material.opacity = IMPACT_TEXT3D.HALO_OPACITY * alpha * (0.8 + 1.2 * blurK);
    }
    this.stats.active = active;
    return active;
  }

  snapshot() {
    const items = [];
    for (let i = 0; i < this.pool.length && items.length < 8; i++) {
      const s = this.pool[i];
      if (!s || !s.active) continue;
      items.push({
        pos: { x: +s.pos.x.toFixed(3), y: +s.pos.y.toFixed(3), z: +s.pos.z.toFixed(3) },
        age: +fin(s.age, 0).toFixed(3),
        life: +fin(s.life, 1.6).toFixed(3),
        alpha: +fin(s.alpha, 1).toFixed(3),
        blur: +fin(s.blur, 0).toFixed(3),
        fallback: !!s.fallback,
        pulled: s.pulled || 0,
        ndc: s.ndc && Number.isFinite(s.ndc.x) ? { x: +s.ndc.x.toFixed(3), y: +s.ndc.y.toFixed(3), z: +fin(s.ndc.z, 0).toFixed(3), behind: !!s.ndc.behind } : null,
        text: s.text || '',
        style: IMPACT_TEXT3D.STYLE,
      });
    }
    return {
      active: this.stats.active,
      spawned: this.stats.spawned,
      recycled: this.stats.recycled,
      dropped: this.stats.dropped,
      capacity: this.max,
      maxActive: this.max,
      style: IMPACT_TEXT3D.STYLE,
      items,
    };
  }

  dispose() {
    try {
      for (let i = 0; i < this.pool.length; i++) {
        const s = this.pool[i];
        if (!s) continue;
        if (s.sharpTex && typeof s.sharpTex.dispose === 'function') s.sharpTex.dispose();
        if (s.blurTex && typeof s.blurTex.dispose === 'function') s.blurTex.dispose();
        if (s.geo && typeof s.geo.dispose === 'function') s.geo.dispose();
        for (const m of [s.glass, s.core, s.halo]) {
          if (m && m.material && typeof m.material.dispose === 'function') m.material.dispose();
        }
      }
      this.pool.length = 0;
      if (this.group && this.scene && typeof this.scene.remove === 'function') this.scene.remove(this.group);
      if (this.group) { while (this.group.children.length) this.group.remove(this.group.children[0]); }
    } catch (e) { /* dispose 永不抛 */ }
  }
}
