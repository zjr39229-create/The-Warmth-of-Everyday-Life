// 路线 A 的验收探针：**同一个盒子，两份数据，并排放在桌上**。
//
//   左：16 字节/点，颜色在 CPU 上按 rig 烘死   → 走现有烘焙材质（保底那条轨）
//   右：20 字节/点，颜色是反照率 + 法线       → 走运行时受光材质（新轨）
//
// 两者用的是同一个公式（lightrig.js ⇄ tools/act2_rig.py），所以画面上应当**看不出差别**。
// 这就是"双轨制"的验收标准：新轨的观感和旧轨一致，但颜色可以随位置/姿势/灯光变化。
//
// 数据直接按世界坐标生成（不经过 uBasis），这样烘焙那一份不需要知道模型的局部坐标系，
// A/B 也就没有任何帧变换上的差异可以"藏"。
//
// 这个文件只服务于验证，不参与正式资产；正式资产走 layout.add({ lit: 'runtime', bin })。
import { RIG } from '../gfx/lightrig.js';

const LNLO = -7.824046, LNSC = 5.703782;   // 与 materials.js 的 size 编码一致

/** 世界尺寸 → size 字节（和 bin 里的 aPacked.a 同一个编码） */
function encSize(s) {
  const t = (Math.log(s) - LNLO) / LNSC;
  return Math.max(1, Math.min(255, Math.round(1 + t * 254)));
}

/** 单位向量 → 八面体 u8×2（着色器里 decode 回来） */
function octEncode(n) {
  const l1 = Math.abs(n[0]) + Math.abs(n[1]) + Math.abs(n[2]) || 1;
  let x = n[0] / l1, y = n[1] / l1;
  if (n[2] < 0) {
    const ox = (1 - Math.abs(y)) * (x >= 0 ? 1 : -1);
    const oy = (1 - Math.abs(x)) * (y >= 0 ? 1 : -1);
    x = ox; y = oy;
  }
  return [
    Math.max(0, Math.min(255, Math.round((x * 0.5 + 0.5) * 255))),
    Math.max(0, Math.min(255, Math.round((y * 0.5 + 0.5) * 255))),
  ];
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** 与 tools/act2_rig.py 的 shade() 逐项对应（去掉烘焙期才有的 env/SH 那几项） */
function shadeCPU(p, n, albedo, eye) {
  const amb = RIG.ambient.colour;
  const lam = Math.max(0, -dot(n, RIG.key.direction));
  const top = Math.max(0, -dot(n, RIG.sign.direction));
  const view = norm(sub(eye, p));
  const rim = Math.pow(1 - Math.max(0, dot(n, view)), 3) * 0.35;
  const out = [0, 1, 2].map((i) => amb[i]
    + RIG.key.colour[i] * lam * RIG.key.intensity
    + RIG.sign.colour[i] * top * RIG.sign.intensity
    + RIG.sign.colour[i] * rim);
  // practical：点光 + 平方衰减
  const lv = sub(RIG.practical.position, p);
  const d = Math.max(Math.hypot(lv[0], lv[1], lv[2]), 1e-6);
  const ldir = [lv[0] / d, lv[1] / d, lv[2] / d];
  const pl = Math.max(0, dot(n, ldir));
  const atten = 1 / (1 + (d / Math.max(RIG.practical.falloffM, 1e-6)) ** 2);
  for (let i = 0; i < 3; i++) out[i] += RIG.practical.colour[i] * RIG.practical.intensity * pl * atten;
  return [0, 1, 2].map((i) => Math.max(0, Math.min(1, albedo[i] * out[i])));
}

/**
 * @param {object} o
 * @param {number[]} o.center  物体中心（世界坐标，米）
 * @param {'sphere'|'box'} [o.shape] 形状（球体最适合验收：能看到光照方向与明暗过渡）
 * @param {number} [o.half]    半径/半边长（米）
 * @param {number} [o.perFace] 盒子每面点数（球体按总量算）
 * @param {number[]} [o.albedo] 反照率 0..1
 * @param {number[]} [o.eye]   烘焙 rim 用的视点（等于出图机位时两条轨才严格可比）
 */
export function makeLitProbe(o) {
  const center = o.center;
  const shape = o.shape || 'sphere';
  const half = o.half ?? 0.07;
  const perFace = o.perFace ?? 900;
  const total = shape === 'sphere' ? (o.count ?? 6000) : 6 * perFace;
  const albedo = o.albedo ?? [0.42, 0.40, 0.38];
  const eye = o.eye ?? RIG.seatEye;
  const sizeByte = encSize(o.size ?? 0.014);

  // 场景的自然坐标架：右 / 前 / 上（UP 指向"下"，所以 +UP 是往下）
  const ax = [norm(RIG.right), norm(RIG.forward), norm(RIG.up)];
  const samples = [];            // [{p, n}]
  if (shape === 'sphere') {
    // Fibonacci 球：点数均匀、没有极点堆积
    const ga = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < total; i++) {
      const y = 1 - (i / Math.max(total - 1, 1)) * 2;
      const r = Math.sqrt(Math.max(0, 1 - y * y));
      const th = ga * i;
      const d = [Math.cos(th) * r, y, Math.sin(th) * r];
      samples.push({
        p: [center[0] + d[0] * half, center[1] + d[1] * half, center[2] + d[2] * half],
        n: d,
      });
    }
  } else {
    for (let fa = 0; fa < 3; fa++) {
      for (const sgn of [1, -1]) {
        const t1 = (fa + 1) % 3, t2 = (fa + 2) % 3;
        const n = [ax[fa][0] * sgn, ax[fa][1] * sgn, ax[fa][2] * sgn];
        for (let k = 0; k < perFace; k++) {
          const a = (Math.random() * 2 - 1) * half;
          const b = (Math.random() * 2 - 1) * half;
          samples.push({
            p: [
              center[0] + n[0] * half + ax[t1][0] * a + ax[t2][0] * b,
              center[1] + n[1] * half + ax[t1][1] * a + ax[t2][1] * b,
              center[2] + n[2] * half + ax[t1][2] * a + ax[t2][2] * b,
            ],
            n,
          });
        }
      }
    }
  }

  const count = samples.length;
  const baked = new ArrayBuffer(count * 16);
  const runtime = new ArrayBuffer(count * 20);
  const dvA = new DataView(baked), u8A = new Uint8Array(baked);
  const dvB = new DataView(runtime), u8B = new Uint8Array(runtime);

  for (let i = 0; i < count; i++) {
    const { p, n } = samples[i];
    const [nx, ny] = octEncode(n);
    const c = shadeCPU(p, n, albedo, eye).map((v) => Math.round(v * 255));
    const oA = i * 16, oB = i * 20;
    for (const [dv, off] of [[dvA, oA], [dvB, oB]]) {
      dv.setFloat32(off, p[0], true);
      dv.setFloat32(off + 4, p[1], true);
      dv.setFloat32(off + 8, p[2], true);
    }
    u8A[oA + 12] = c[0]; u8A[oA + 13] = c[1]; u8A[oA + 14] = c[2]; u8A[oA + 15] = sizeByte;
    u8B[oB + 12] = Math.round(albedo[0] * 255);
    u8B[oB + 13] = Math.round(albedo[1] * 255);
    u8B[oB + 14] = Math.round(albedo[2] * 255);
    u8B[oB + 15] = sizeByte;
    u8B[oB + 16] = nx; u8B[oB + 17] = ny;   // 18/19 是补齐字节
  }
  return { baked, runtime, count };
}
