import { qf } from '../core/params.js';

// 装饰线的“呼吸/流动”参数。全部可 URL 调：?flow=0 关闭；flowGain 粗细反差；
// flowSway 横向摇摆幅度；flowBlob 光斑亮度；flowDougong 移动斗拱数量。
export const FLOW = {
  on: qf('flow', 1) !== 0,
  gain: qf('flowGain', 1),
  sway: qf('flowSway', 1),
  blob: qf('flowBlob', 1),
  speed: qf('flowSpeed', 1),
  dougong: Math.max(0, Math.round(qf('flowDougong', 4))),
};

const hash = i => {
  const x = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

// 每条线自己的相位/周期/光斑速度：只看 index，重排也不会同步跳动。
export function seed(i) {
  return {
    phase: hash(i) * Math.PI * 2,
    phase2: hash(i + 7) * Math.PI * 2,
    period: 9.5 + hash(i + 3) * 11.5,
    swing: 0.55 + hash(i + 5) * 0.9,
    blobSpeed: 0.045 + hash(i + 11) * 0.055,
    blobPhase: hash(i + 13),
    blobSigma: 0.075 + hash(i + 17) * 0.075,
  };
}

// 0..1 的“存在感”：慢周期里大约一半时间被压到接近 0（线变细到消失）。
export function linePresence(t, s, gain = 1) {
  const w = 0.5 + 0.5 * Math.sin(t * (2 * Math.PI) / s.period + s.phase);
  const raw = Math.max(0, Math.min(1, (w - 0.30) / 0.58));
  const p = raw * raw * (3 - 2 * raw);
  const g = Math.max(0, Math.min(1.6, gain));
  return Math.pow(p, 0.55 + 0.75 * g);
}

// 沿线的慢行波（世界单位），乘 mobility 后用于横向摇摆。
export function lineWave(t, s, along, amount = 1) {
  const k = 5.2 + s.swing * 2.4;
  return amount * (0.0042 * Math.sin(along * k - t * (0.55 + s.swing * 0.35) + s.phase)
    + 0.0018 * Math.sin(along * k * 2.7 + t * (0.31 + s.phase2 * 0.04) + s.phase2));
}

// 线上的光斑位置（沿长度的比例 0..1），1~2 个，速度很慢。
export function blobAt(t, s) {
  const u = ((t * s.blobSpeed + s.blobPhase) % 1 + 1) % 1;
  return [{ u, sigma: s.blobSigma }];
}

// 屏幕空间矩形：中心 (cx,cy)，轴向单位 (tx,ty)，半长 l，半厚 h。
function bar(cx, cy, tx, ty, l, h) {
  const nx = -ty, ny = tx;
  const ax = cx + tx * l, ay = cy + ty * l;
  const bx = cx - tx * l, by = cy - ty * l;
  return [
    [ax + nx * h, ay + ny * h], [ax - nx * h, ay - ny * h],
    [bx - nx * h, by - ny * h], [bx + nx * h, by + ny * h],
  ];
}

const quad = pts => 'M' + pts.map(p => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('L') + 'Z';

// 沿曲线流动的小光斑：屏幕空间里一段带厚度的短条
export function streakD(px, py, tx, ty, len, thick) {
  const l = Math.hypot(tx, ty) || 1;
  return quad(bar(px, py, tx / l, ty / l, len, thick));
}

// 斗拱剪影：三层横枋 + 两斜臂，全部用屏幕空间四边形拼（透视由调用方按 1/z 缩放）。
export function dougongD(px, py, tx, ty, s, phase = 0) {
  const len = Math.hypot(tx, ty) || 1;
  const ux = tx / len, uy = ty / len;
  const nx = -uy, ny = ux;
  const at = (o, along) => [px + nx * o + ux * along, py + ny * o + uy * along];
  let d = '';
  const bars = [
    { o: -1.65 * s, len: 1.35 * s, th: 0.20 * s, along: 0.34 * s },
    { o: -0.62 * s, len: 1.85 * s, th: 0.22 * s, along: 0.08 * s },
    { o: 0.30 * s, len: 1.55 * s, th: 0.20 * s, along: -0.10 * s },
    { o: 1.22 * s, len: 1.25 * s, th: 0.16 * s, along: 0.16 * s },
  ];
  for (const b of bars) {
    const [cx, cy] = at(b.o, b.along);
    d += quad(bar(cx, cy, ux, uy, b.len, b.th));
  }
  // 两斜臂（每层斗拱挑出的昂），带一点相位摆动
  for (const sign of [-1, 1]) {
    const ang = sign * (0.55 + 0.10 * Math.sin(phase + sign * 1.3));
    const dx = ux * Math.cos(ang) - nx * Math.sin(ang);
    const dy = uy * Math.cos(ang) - ny * Math.sin(ang);
    const [cx, cy] = at(sign * 0.55 * s, 0);
    d += quad(bar(cx, cy, dx, dy, 1.05 * s, 0.20 * s));
  }
  return d;
}
