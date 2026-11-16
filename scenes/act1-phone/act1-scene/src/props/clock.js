// 红色点阵 LED 挂钟（第一幕的"全场唯一饱和色"视觉锚点）。
//
// 用户要求（原话）：
//   · 一个红色荧光的数码管钟；
//   · 点阵数字必须是**真实的发光点几何体，不是贴图**；
//   · 它是全场唯一的饱和色，别的彩色元素不要加，红色要跳出来。
//
// 造型依据：`assets_src/blender/led_clock.blend` + `docs/previews/ref_clock_digits.png`
//   外壳：0.50 × 0.155 × 0.062 m，倒角盒子，正面黑玻璃面板 + 一圈细金属亮边
//   数字：7 段式点阵。参考照片里的字形是：0 = 竖长椭圆环；1 = 左上斜旗 + 竖笔 + 底横脚
//   上方：壁挂音箱 0.155 × 0.075 × 0.115（白色，灰色圆孔）
//
// 实现：全部程序化（不引入 GLB、不需要改 build.mjs）
//   · 外壳 = 圆角矩形 ExtrudeGeometry（倒角）
//   · 黑玻璃 = PlaneGeometry + MeshPhysicalMaterial（clearcoat）
//   · 数字点 = **一个 InstancedMesh 的小球**，按字形折线等距采样
//   · 红色荧光 = HDR 颜色的 MeshBasicMaterial（sceneRT 是半浮点，>2.55 会被 bloom 抓到）
//     + 一个很弱的红色 PointLight 做墙面 spill
//
// 时间来源：story.clock（18:30 → 20:30 跟着电量走），所以它同时是叙事时钟。
import * as THREE from 'three';
import { CFG } from '../config.js';

// ---- 几何常量（米） ----
const W = 0.50;
const H = 0.155;
const D = 0.062;
const FACE_INSET = 0.010; // 黑玻璃相对外壳边缘内缩
const DOT_R = 0.00235; // 单颗 LED 半径（参考照片约 4mm 直径）
const DOT_STEP = 0.0086; // 点间距（中心距）
const DIGIT_H = 0.116;
const DIGIT_W = 0.073;
const SLOT_X = [-0.160, -0.074, 0, 0.074, 0.160]; // 时十/时个/冒号/分十/分个
const COLON_X = 0;
const MAX_DOT_PER_DIGIT = 84;
const MAX_DOTS = MAX_DOT_PER_DIGIT * 4 + 6;

// ---- 7 段字形（归一化 0..1 空间，y 向上）----
const SEG = {
  A: [[0.22, 0.965], [0.78, 0.965]],
  B: [[0.82, 0.92], [0.82, 0.545]],
  C: [[0.82, 0.455], [0.82, 0.08]],
  D: [[0.78, 0.035], [0.22, 0.035]],
  E: [[0.18, 0.08], [0.18, 0.455]],
  F: [[0.18, 0.545], [0.18, 0.92]],
  G: [[0.22, 0.50], [0.78, 0.50]],
};
const GLYPH = {
  0: 'ellipse',
  1: [[[0.27, 0.79], [0.50, 0.955]], [[0.50, 0.955], [0.50, 0.06]], [[0.20, 0.06], [0.84, 0.06]]],
  2: ['A', 'B', 'G', 'E', 'D'],
  3: ['A', 'B', 'G', 'C', 'D'],
  4: ['F', 'G', 'B', 'C'],
  5: ['A', 'F', 'G', 'C', 'D'],
  6: ['A', 'F', 'G', 'E', 'D', 'C'],
  7: ['A', 'B', 'C'],
  8: ['A', 'B', 'C', 'D', 'E', 'F', 'G'],
  9: ['A', 'B', 'C', 'D', 'F', 'G'],
  ':': 'colon',
};

/** 把归一化折线转成米制点列（以数字中心为原点） */
function toMeters(points) {
  return points.map(([u, v]) => [(u - 0.5) * DIGIT_W, (v - 0.5) * DIGIT_H]);
}

/** 沿折线按固定间距采样（米制） */
function samplePolyline(points, step) {
  const out = [];
  for (let i = 0; i < points.length - 1; i++) {
    const [x0, y0] = points[i];
    const [x1, y1] = points[i + 1];
    const len = Math.hypot(x1 - x0, y1 - y0);
    const n = Math.max(1, Math.round(len / step));
    for (let k = 0; k < n; k++) {
      const t = k / n;
      out.push([x0 + (x1 - x0) * t, y0 + (y1 - y0) * t]);
    }
  }
  out.push(points[points.length - 1]);
  return out;
}

/** 椭圆环采样（0 的字形，参考照片是竖长椭圆） */
function sampleEllipse(rx, ry, step) {
  const out = [];
  let a = 0;
  const TAU = Math.PI * 2;
  while (a < TAU) {
    out.push([Math.cos(a) * rx, Math.sin(a) * ry]);
    // 用近似弧长决定步进，保证点间距均匀
    const ds = step / Math.max(0.001, Math.hypot(rx * Math.sin(a), ry * Math.cos(a)));
    a += Math.min(0.4, ds);
  }
  return out;
}

/** 去掉过近的重复点（多段折线在关节处会重叠） */
function dedupe(points, minDist) {
  const out = [];
  const m2 = minDist * minDist;
  for (const p of points) {
    let ok = true;
    for (const q of out) {
      const dx = p[0] - q[0];
      const dy = p[1] - q[1];
      if (dx * dx + dy * dy < m2) { ok = false; break; }
    }
    if (ok) out.push(p);
  }
  return out;
}

/** 生成某个字符的点（米制，相对槽位中心） */
function glyphDots(ch) {
  if (ch === ':') {
    // 两个 2×2 小簇（参考照片里的冒号是方块状）
    const d = 0.0042;
    const out = [];
    for (const cy of [0.030, -0.030]) {
      for (const ox of [-d / 2 + 0.0011, d / 2 - 0.0011]) {
        for (const oy of [-d / 2 + 0.0011, d / 2 - 0.0011]) out.push([ox, cy + oy]);
      }
    }
    return out;
  }
  const g = GLYPH[ch];
  if (!g) return [];
  if (g === 'ellipse') {
    return dedupe(sampleEllipse(DIGIT_W * 0.34, DIGIT_H * 0.47, DOT_STEP), DOT_STEP * 0.62);
  }
  // 字形条目有两种写法：7 段的名字（'A'..'G'），或直接给折线（'1' 这种非标准字形）
  const pieces = g.map((seg) => samplePolyline(toMeters(typeof seg === 'string' ? SEG[seg] : seg), DOT_STEP));
  return dedupe(pieces.flat(), DOT_STEP * 0.62);
}

/** 外壳：圆角矩形挤出，正面 +Z */
function buildShell() {
  const r = 0.008; // 圆角
  const hw = W / 2 - 0.0001;
  const hh = H / 2 - 0.0001;
  const shape = new THREE.Shape();
  shape.moveTo(-hw + r, -hh);
  shape.lineTo(hw - r, -hh);
  shape.quadraticCurveTo(hw, -hh, hw, -hh + r);
  shape.lineTo(hw, hh - r);
  shape.quadraticCurveTo(hw, hh, hw - r, hh);
  shape.lineTo(-hw + r, hh);
  shape.quadraticCurveTo(-hw, hh, -hw, hh - r);
  shape.lineTo(-hw, -hh + r);
  shape.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: D - 0.006,
    bevelEnabled: true,
    bevelThickness: 0.003,
    bevelSize: 0.0025,
    bevelSegments: 2,
    curveSegments: 6,
  });
  geo.translate(0, 0, -D / 2 + 0.003); // 背面对齐到 z=-D/2
  const mat = new THREE.MeshStandardMaterial({
    color: 0xe9e5dc,
    roughness: 0.62,
    metalness: 0.0,
    envMapIntensity: 0.8,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  return mesh;
}

/** 正面那圈细金属亮边（参考图里顶部有一条高光边） */
function buildTrim() {
  const t = 0.0012;
  const hw = W / 2 - 0.0045;
  const hh = H / 2 - 0.0045;
  const mat = new THREE.MeshStandardMaterial({
    // 亮边降一档：0xd9dde2 在亮场景里会变成一条刺眼白线，看起来像把数字切了。
    color: 0xb9bdc2,
    roughness: 0.32,
    metalness: 0.8,
    envMapIntensity: 1.1,
  });
  const g = new THREE.Group();
  const z = D / 2 - 0.0004;
  const mk = (w, h, x, y) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.001), mat);
    m.position.set(x, y, z);
    g.add(m);
  };
  mk(hw * 2, t, 0, hh);
  mk(hw * 2, t, 0, -hh);
  mk(t, hh * 2, -hw, 0);
  mk(t, hh * 2, hw, 0);
  return g;
}

/** 黑玻璃面板 */
function buildGlass() {
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0x07080a,
    roughness: 0.06,
    metalness: 0.0,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    ior: 1.5,
    envMapIntensity: 1.0,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(W - FACE_INSET * 2, H - FACE_INSET * 2), mat);
  mesh.position.z = D / 2 + 0.0006;
  return mesh;
}

/** 壁挂音箱（参考图：白色盒子 + 灰色圆孔） */
function buildSpeaker() {
  const g = new THREE.Group();
  // 壳色比白墙压一档（0xeeeae2 → 0xd9d4cb）：白墙 + 强光 + 无投影时，
  // 纯白音箱会完全消失（"造型少了一个元素"）。只改明度差，不改"白色音箱"的观感。
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(0.155, 0.075, 0.115),
    new THREE.MeshStandardMaterial({ color: 0xd9d4cb, roughness: 0.62, metalness: 0 })
  );
  body.position.z = 0; // 音箱体以自身原点为中心，组整体再贴到墙面上
  g.add(body);
  const ring = new THREE.Mesh(
    new THREE.CylinderGeometry(0.030, 0.030, 0.004, 24),
    new THREE.MeshStandardMaterial({ color: 0xb9b7b3, roughness: 0.5, metalness: 0.1 })
  );
  ring.rotation.x = Math.PI / 2;
  ring.position.set(0, 0, 0.0575 + 0.0008);
  g.add(ring);
  const hole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.026, 0.026, 0.002, 24),
    new THREE.MeshStandardMaterial({ color: 0x55524e, roughness: 0.8, metalness: 0.0 })
  );
  hole.rotation.x = Math.PI / 2;
  hole.position.set(0, 0, 0.0575 + 0.0016);
  g.add(hole);
  return g;
}

/**
 * 纯几何构建（不含时间逻辑，方便测试/复用）
 * 返回的 group 以"外壳中心"为原点，正面朝 +Z。
 * group.userData.setTime(str) 可以更新显示。
 */
export function createLedClock({ time = '11:00', withSpeaker = true } = {}) {
  const group = new THREE.Group();
  group.name = 'led-clock';

  group.add(buildShell());
  group.add(buildGlass());
  group.add(buildTrim());

  // ---- 点阵数字：核心 + 加法光晕（两层 InstancedMesh，共用同一批矩阵）----
  // 注意 bloom：bloom 的 bright-pass 用的是**亮度**，阈值 2.55。
  // 纯红色的亮度只有 R*0.2126，要做到 >2.55 需要 R≈12 → ACES 之后必然发白。
  // 所以不靠 bloom 出光晕，而是**用加法混合的大一圈小球做几何光晕**（同样满足"真实发光点几何体"）。
  const dotGeo = new THREE.SphereGeometry(1, 6, 4);
  const dotMat = new THREE.MeshBasicMaterial({
    // 核心：高亮度但保住红色相（ACES 会把过亮红推向白，这样刚好有"灯芯发白"的观感）
    color: new THREE.Color(2.9, 0.16, 0.09),
    toneMapped: true,
  });
  const dots = new THREE.InstancedMesh(dotGeo, dotMat, MAX_DOTS);
  dots.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  dots.frustumCulled = false;
  dots.position.z = D / 2 + 0.0022;
  dots.name = 'led-dots';
  group.add(dots);

  const haloMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.62, 0.045, 0.028),
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: true,
  });
  const halo = new THREE.InstancedMesh(dotGeo, haloMat, MAX_DOTS);
  halo.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  halo.frustumCulled = false;
  halo.position.copy(dots.position);
  halo.name = 'led-halo';
  halo.renderOrder = 2;
  dots.renderOrder = 3;
  group.add(halo);

  // 每个槽位的点缓存（按字符）
  const cache = new Map();
  const getDots = (ch) => {
    if (!cache.has(ch)) cache.set(ch, glyphDots(ch));
    return cache.get(ch);
  };

  const dummy = new THREE.Object3D();
  const setTime = (str) => {
    const s = String(str || '11:00').padStart(5, '0');
    const chars = [s[0], s[1], ':', s[3], s[4]];
    let n = 0;
    for (let i = 0; i < chars.length; i++) {
      const ch = chars[i];
      const pts = getDots(ch);
      const cx = ch === ':' ? COLON_X : SLOT_X[i];
      for (const [x, y] of pts) {
        if (n >= MAX_DOTS) break;
        // 核心
        dummy.position.set(cx + x, y, 0);
        dummy.scale.setScalar(DOT_R);
        dummy.updateMatrix();
        dots.setMatrixAt(n, dummy.matrix);
        // 光晕（同位置、放大 3.4 倍）
        dummy.scale.setScalar(DOT_R * 3.4);
        dummy.updateMatrix();
        halo.setMatrixAt(n, dummy.matrix);
        n++;
      }
    }
    dots.count = n;
    halo.count = n;
    dots.instanceMatrix.needsUpdate = true;
    halo.instanceMatrix.needsUpdate = true;
    group.userData.time = s;
  };
  setTime(time);
  group.userData.setTime = setTime;
  group.userData.dots = dots;
  group.userData.halo = halo;

  // ---- 很弱的红色 spill：只让钟周围的墙微微发红，不参与主体照明 ----
  const spill = new THREE.PointLight(0xff2a16, 0.55, 1.25, 2.0);
  spill.position.set(0, 0, D / 2 + 0.12);
  spill.name = 'led-spill';
  group.add(spill);

  // ---- 壁挂音箱（参考图在钟的正上方）----
  if (withSpeaker) {
    const sp = buildSpeaker();
    // 定位基准 = "背面与墙面/钟背面齐平"，不是体心：
    //   钟壳背面在 z = -D/2；音箱体厚 0.115，体心放在 z = D/2 - 0.004 时背面 ≈ -D/2。
    sp.position.set(0, H / 2 + 0.083, D / 2 - 0.004);
    sp.name = 'led-speaker';
    group.add(sp);
  }

  return group;
}

// ---------------------------------------------------------------------------
// 装配层：把钟放到墙上，并让时间跟着 story.clock 走
// ---------------------------------------------------------------------------

// 出生教室（cx=0, cz=0, f=4）的讲台墙坐标，公式抄自 rooms.js，改 world 时这里要同步：
//   ox=(cx+0.5)*CHUNK=12, oz=(cz+0.5)*CHUNK=12
//   X0 = ox - ROOM_X = 0.28（室内墙面 x），ZM = oz + 6.72 = 18.72（房间中线 z）
//   讲台墙正面朝 +X，所以 rotY = +π/2
const SPAWN_ROOM = {
  x: 0.28 + D / 2 + 0.002,
  y: 4 * CFG.floorH + 2.76,
  z: 12 + 6.72 + 2.12, // 挪到投影幕（ZM±1.6）右侧的空白墙，避开幕布机壳；模拟时钟在 ZM+2.95
  rotY: Math.PI / 2,
};

export class ClockLayer {
  constructor({ scene, story = null, mount = null, enabled = true }) {
    const q = new URLSearchParams(location.search);
    this.enabled = enabled && q.get('clock') !== '0';
    this.story = story;
    this.group = createLedClock({ time: story ? story.clock : '11:00' });
    const m = mount || SPAWN_ROOM;
    this.group.position.set(m.x, m.y, m.z);
    this.group.rotation.y = m.rotY ?? 0;
    this.group.visible = this.enabled;
    scene.add(this.group);
    this._lastClock = story ? story.clock : null;
    this._acc = 0;
    console.log('[clock] mounted at', m.x.toFixed(2), m.y.toFixed(2), m.z.toFixed(2), 'time', this._lastClock);
  }

  setTime(str) {
    this.group.userData.setTime(str);
  }

  update(dt) {
    if (!this.story) return;
    // 手机时钟是 18:30→20:30，1 分钟粒度；每 0.25s 查一次就够
    this._acc += dt;
    if (this._acc < 0.25) return;
    this._acc = 0;
    const now = this.story.clock;
    if (now !== this._lastClock) {
      this._lastClock = now;
      this.group.userData.setTime(now);
    }
  }
}
