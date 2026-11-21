// 车辆音效的对齐 / 音量循环自检 —— 纯函数 + 文件头，node 直接跑：
//   node test/bus-audio.test.mjs
//
// 为什么值得单测：这条链路的错法都很"安静"——
//   · 对齐写死成常数：`?tune=veh` 一改起点，声音就和车错开了，画面看不出来；
//   · 3 趟循环取模写错：第 4 趟开始音量就乱，也没人报错；
//   · 素材被换成别的长度：`from + dur` 越过文件末尾，最后一秒变静音。
// 导演口径（2026-11-21）：音频**最响那一刻** = 车**正好在用户正后方**那一刻；
// 音量每 3 趟一个循环（20% / 95% / 60%）。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { behindMoment, clipStartSec, gainForPass } from '../src/scene/vehicle-audio.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');

let fails = 0;
const ok = (cond, msg, extra) => {
  if (!cond) { fails++; console.log('  ✗', msg, extra ?? ''); } else console.log('  ✓', msg);
};
const near = (a, b, eps) => Math.abs(a - b) <= eps;

// ---- 和 main.js 的 vehPathFromConfig() 同一套常量（CONFIG.vehicle + A0/B + UP）----
const UP = [0.006258409919355812, -0.9921369857137043, -0.12500013553675077];
const A0 = [-2.0, 1.6196, -4.0];
const Bp = [5.0, 2.0417, -7.0];
const EYE = [2.7435119061990223, 0.17552295376117266, -0.7005540315927244];
const FWD = [0.7727184402528133, -0.07454480279988113, 0.6303564741230049];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const nrm = (a) => { const L = Math.hypot(...a); return [a[0] / L, a[1] / L, a[2] / L]; };
const ground = (p) => [p[0], (p[0] * UP[0] + p[2] * UP[2] + 1.1194034432406412) / (-UP[1]), p[2]];

function pathOf({ startBack = 9.5, startLat = 4.0, speed = 2.935 } = {}) {
  const f = nrm((() => { const d = sub(Bp, A0); const k = dot(d, UP); return [d[0] - UP[0] * k, d[1] - UP[1] * k, d[2] - UP[2] * k]; })());
  const r = nrm([UP[1] * f[2] - UP[2] * f[1], UP[2] * f[0] - UP[0] * f[2], UP[0] * f[1] - UP[1] * f[0]]);
  const A = ground([A0[0] - f[0] * startBack + r[0] * startLat,
                    A0[1] - f[1] * startBack + r[1] * startLat,
                    A0[2] - f[2] * startBack + r[2] * startLat]);
  const B = ground(Bp);
  const L = Math.hypot(...sub(B, A));
  return { from: A, to: B, dur: L / speed, len: L };
}

const V = pathOf();
// 素材：audio/bus_pass_a.wav = 3_247-254大运.wav 原样拷贝（7.00 s / 48k / 32f 立体声）
const WAV = path.join(ROOT, 'audio', 'bus_pass_a.wav');
const CFG = { from: 1.0, dur: 6.0, peakSec: 4.70, gains: [0.20, 0.95, 0.60] };

console.log('\n[1] 路径与素材时长自洽');
{
  ok(near(V.dur, 5.99, 0.05), `默认路径 ${V.len.toFixed(2)} m / 2.935 m/s = ${V.dur.toFixed(2)} s`);
  ok(fs.existsSync(WAV), '素材 audio/bus_pass_a.wav 在仓库里');
  const buf = fs.readFileSync(WAV);
  // RIFF 逐块走一遍（别假设 44 字节头：这个文件 data 在 58，前面还夹了别的块）
  let pos = 12, fmt = null, dataBytes = 0;
  while (pos + 8 <= buf.length) {
    const id = buf.toString('ascii', pos, pos + 4);
    const csz = buf.readUInt32LE(pos + 4);
    if (id === 'fmt ') {
      fmt = {
        tag: buf.readUInt16LE(pos + 8), ch: buf.readUInt16LE(pos + 10),
        rate: buf.readUInt32LE(pos + 12), bits: buf.readUInt16LE(pos + 22),
      };
    } else if (id === 'data') { dataBytes = csz; }
    pos += 8 + csz + (csz & 1);
  }
  ok(!!fmt && fmt.tag === 3 && fmt.ch === 2 && fmt.rate === 48000 && fmt.bits === 32,
    `WAV 头：float32 / 2ch / 48k（tag=${fmt && fmt.tag}, ${fmt && fmt.rate}Hz/${fmt && fmt.bits}bit）`);
  ok(buf.length === 2688058, `文件大小与源一致（${buf.length} B）`);
  const fileDur = dataBytes / (fmt.rate * fmt.ch * fmt.bits / 8);
  ok(near(fileDur, 7.0, 0.01), `文件时长 ${fileDur.toFixed(3)} s`);
  ok(near(CFG.from + CFG.dur, fileDur, 0.01),
    `窗口 ${CFG.from}+${CFG.dur}s 正好到文件末尾（${(CFG.from + CFG.dur).toFixed(2)} vs ${fileDur.toFixed(2)}）`);
}

console.log('\n[2] "正后方"那一刻：对齐的基准');
{
  const b = behindMoment({ ...V, eye: EYE, forward: FWD });
  ok(!!b, '算得出来');
  ok(near(b.tSec, 4.60, 0.08), `车在正后方 = 开动后 ${b.tSec.toFixed(2)} s（实测基准 4.60）`);
  ok(b.gapDeg < 1.0, `那一刻离正后方 ${b.gapDeg.toFixed(2)}°（< 1°）`);
  ok(near(b.dist, 4.05, 0.3), `那一刻车心离眼 ${b.dist.toFixed(2)} m`);
  // 最近点也在附近（4.83 s）—— 两个口径只差 0.2 s 左右，说明这条路径挑得对
  ok(Math.abs(b.tSec - 4.83) < 0.5, '与"最近点"(4.83 s)相差 < 0.5 s');
}

console.log('\n[3] 音频起点：最响那一刻压在正后方');
{
  const a = clipStartSec({ ...V, eye: EYE, forward: FWD, peakSec: CFG.peakSec, windowFrom: CFG.from });
  ok(!!a, '算得出来');
  ok(near(a.startSec, 0.90, 0.08), `窗口起点 = 开动后 ${a.startSec.toFixed(2)} s（基准 0.90）`);
  // 自洽：起点 + (peak − from) 必须等于"正后方"时刻
  ok(near(a.startSec + a.peakOffset, a.behindSec, 1e-9),
    `起点+峰值偏移 ${(a.startSec + a.peakOffset).toFixed(2)} = 正后方 ${a.behindSec.toFixed(2)} s`);
  ok(a.startSec >= 0, '起点不为负（窗口不能早于车开动）');
}

console.log('\n[4] 路径被改过也要跟着重算（不许写死）');
{
  const V0 = pathOf({ startBack: 0, startLat: 0 });
  const b0 = behindMoment({ ...V0, eye: EYE, forward: FWD });
  const a0 = clipStartSec({ ...V0, eye: EYE, forward: FWD, peakSec: CFG.peakSec, windowFrom: CFG.from });
  ok(!!b0 && Math.abs(b0.tSec - 4.60) > 0.2, `改起点后正后方时刻变了（${b0 && b0.tSec.toFixed(2)} s）`);
  // 不变式：起点 + 峰值偏移 = max(正后方时刻, 峰值偏移) —— 起点被夹到 0 时只能这样
  ok(!!a0 && near(a0.startSec + a0.peakOffset, Math.max(a0.behindSec, a0.peakOffset), 1e-9),
    '改起点后仍然自洽（起点会夹到 ≥0）');
  const far = behindMoment({ ...V, eye: [500, 0, 500], forward: FWD });
  ok(!!far && Number.isFinite(far.tSec), '眼睛离很远也返回有限值（不 NaN）');
}

console.log('\n[5] 音量：每 3 趟一个循环');
{
  const g = (i) => gainForPass(i, CFG.gains);
  ok(g(0) === 0.20 && g(1) === 0.95 && g(2) === 0.60, '第 1/2/3 趟 = 20% / 95% / 60%');
  ok(g(3) === 0.20 && g(4) === 0.95 && g(5) === 0.60, '第 4/5/6 趟回到 20% / 95% / 60%（循环）');
  ok(g(-1) === 0.60, '负数也能安全取模');
  ok(gainForPass(0, []) === 1, '没配 gains 时回落到 1');
  ok(gainForPass(0, null) === 1, 'gains 为 null 也不炸');
}

console.log(fails ? `\n✗ ${fails} 项没过\n` : '\n✓ 全部通过\n');
process.exit(fails ? 1 : 0);
