// 一口面的时间轴自检（纯函数 + 真素材表头）。node test/eat-timeline.test.mjs
//
// 为什么值得单测：三口的嗦面音效长度不同（3.000 / 8.272 / 4.981 s），
// 时间轴只要错一格，听感就是"还没低头就嗦上了"或"回正了还在嗦"——而且不会报错。
// 这里把**规则**钉死：
//   ① 音效起点 = 低头到位（CONFIG.eat.in）；
//   ② 粒子消失时长 = particleSec（三口统一 3 s），与音效长短无关；
//   ③ 回正不早于"咬完"也不早于嗦完；
//   ④ 声音锁压到 max(回正结束, 音效结束)；
//   ⑤ 每一口的窗口必须落在真文件里（读 wav 头，不靠注释）。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { eatSchedule, eatTakeFor } from '../src/play/eat-timeline.js';
import { EAT } from '../src/core/eat-config.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');

let fails = 0;
const ok = (cond, msg, extra) => {
  if (!cond) { fails++; console.log('  x', msg, extra ?? ''); } else console.log('  v', msg);
};
const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;

/** 读 wav 头拿时长（16-bit / float32 都支持；这里只关心 data 块字节数） */
function wavDur(file) {
  const raw = fs.readFileSync(file);
  let pos = 12, ch = 0, sr = 0, bits = 0, dataLen = 0;
  while (pos + 8 <= raw.length) {
    const id = raw.toString('latin1', pos, pos + 4);
    const size = raw.readUInt32LE(pos + 4);
    if (id === 'fmt ') {
      ch = raw.readUInt16LE(pos + 10);
      sr = raw.readUInt32LE(pos + 12);
      bits = raw.readUInt16LE(pos + 22);
    } else if (id === 'data') dataLen = size;
    pos += 8 + size + (size & 1);
  }
  return { dur: dataLen / (ch * (bits / 8) * sr), ch, sr, bits };
}

const E = EAT;
console.log('\n[1] 三口的音效表：窗口、增益、淡入淡出都在合理范围');
const takes = E.audio.takes;
ok(Array.isArray(takes) && takes.length === E.bites, `表里有 ${takes.length} 条（= bites ${E.bites}）`);
for (let i = 0; i < takes.length; i++) {
  const t = takes[i];
  const p = path.join(ROOT, t.src.replace(/^\.\//, ''));
  ok(fs.existsSync(p), `第 ${i + 1} 口的文件在（${t.src}）`);
  if (!fs.existsSync(p)) continue;
  const w = wavDur(p);
  ok(t.from >= 0 && t.from + t.dur <= w.dur + 1e-3,
    `第 ${i + 1} 口窗口 ${t.from}–${(t.from + t.dur).toFixed(3)} 落在文件 ${w.dur.toFixed(3)} s 内`);
  ok(t.gain > 0 && t.gain <= 1, `第 ${i + 1} 口 gain ${t.gain}（0..1）`);
  ok(t.fadeIn >= 0 && t.fadeIn < t.dur / 2 && t.fadeOut >= 0 && t.fadeOut < t.dur / 2,
    `第 ${i + 1} 口淡入 ${t.fadeIn} / 淡出 ${t.fadeOut} 都小于半段`);
  const sch = eatSchedule(E, t);
  console.log(`     -> 第 ${i + 1} 口：起声 ${sch.audio.start.toFixed(2)} s，声音结束 ${sch.audio.end.toFixed(2)} s，`
    + `回正 ${sch.outStart.toFixed(2)}–${sch.freeAt.toFixed(2)} s，压到 ${sch.duckUntil.toFixed(2)} s`);
}

console.log('\n[2] 规则：音效必须等低头到位才起（不是一点就响）');
for (let i = 0; i < takes.length; i++) {
  const sch = eatSchedule(E, takes[i]);
  ok(near(sch.audio.start, E.in), `第 ${i + 1} 口起声 = 低头到位（${E.in} s）`);
  ok(sch.arriveAt === E.in, `第 ${i + 1} 口 "到位" 时刻 = ${E.in} s`);
}

console.log('\n[3] 规则：粒子消失时长 = particleSec，与音效长短无关');
for (let i = 0; i < takes.length; i++) {
  const sch = eatSchedule(E, takes[i]);
  ok(near(sch.slurpSec, E.particleSec), `第 ${i + 1} 口粒子时长 ${sch.slurpSec} s(= particleSec)`);
}
const durs = takes.map((t) => t.dur);
ok(Math.max(...durs) / Math.min(...durs) > 2, `三口音效长短确实差很多（${durs.map((d) => d.toFixed(2)).join(' / ')}），但粒子统一`);

console.log('\n[4] 规则：回正不早于"咬完"也不早于嗦完；eat:free = 回正结束');
for (let i = 0; i < takes.length; i++) {
  const sch = eatSchedule(E, takes[i]);
  ok(sch.outStart >= sch.doneAt - 1e-9, `第 ${i + 1} 口回正不早于 eat:done（${sch.doneAt}）`);
  ok(sch.outStart >= sch.arriveAt + sch.slurpSec - 1e-9, `第 ${i + 1} 口回正不早于嗦完`);
  ok(near(sch.freeAt, sch.outStart + E.out), `第 ${i + 1} 口 eat:free = 回正结束（${sch.freeAt.toFixed(2)} s）`);
  ok(sch.arriveAt <= sch.swapAt && sch.swapAt <= sch.doneAt + 1e-9, `第 ${i + 1} 口节拍顺序对`);
}

console.log('\n[5] 规则：声音锁压到 max(回正结束, 音效结束)，再松 duckOutSec');
for (let i = 0; i < takes.length; i++) {
  const sch = eatSchedule(E, takes[i]);
  const want = Math.max(sch.freeAt, sch.audio.end);
  ok(near(sch.duckUntil, want), `第 ${i + 1} 口压到 ${sch.duckUntil.toFixed(2)} s（max 规则）`);
  ok(sch.duckUntil >= sch.freeAt, `第 ${i + 1} 口不会在回正之前就松`);
}
ok(E.audio.duckOutSec > 0 && E.audio.duckOutSec <= 1.5, `松开只用 ${E.audio.duckOutSec} s`);

console.log('\n[6] 数据表里的声音锁参数合理');
const A = E.audio;
ok(A.duckTo > 0.2 && A.duckTo < 1, `吃面压到 ${A.duckTo}（比聆听 0.30 轻，理由：身体在动不是听人说话）`);
ok(A.duckInSec > 0 && A.duckInSec <= 1, `进 ${A.duckInSec} s`);
ok(A.duckOutSec >= A.duckInSec, '出比进慢');
ok(A.shell && A.shell.ambient > 0 && A.shell.bgm > 0, `请外壳压 ambient ${A.shell.ambient} / bgm ${A.shell.bgm}`);

console.log('\n[7] eatTakeFor：第 n 口取第 n 条，越界夹到最后一条（绝不会没声）');
ok(eatTakeFor(takes, 1) === takes[0], '第 1 口 -> 第 1 条');
ok(eatTakeFor(takes, 3) === takes[2], '第 3 口 -> 第 3 条');
ok(eatTakeFor(takes, 9) === takes[takes.length - 1], '第 9 口 -> 夹到最后一条');
ok(eatTakeFor([], 1) === null, '空表 -> null（调用方自己兜底静音）');

console.log('\n[8] 退化输入不炸');
{
  const s = eatSchedule({}, null);
  ok(s.audio === null, '没有音效时 audio=null');
  ok(near(s.freeAt, 4.9), `兜底时间轴仍然自洽（eat:free ${s.freeAt} s）`);
  ok(s.duckUntil === s.freeAt, '没有音效时压到回正结束');
}

console.log(fails ? `\nFAIL ${fails} 项没过\n` : '\nPASS 全部通过\n');
process.exit(fails ? 1 : 0);
