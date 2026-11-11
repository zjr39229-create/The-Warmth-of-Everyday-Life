// Director 的纯逻辑测试（不依赖浏览器/three）。
// 跑法：node test/director.test.mjs
import { Director, installDefaultSteps } from '../src/play/director.js';

let fails = 0;
const ok = (cond, msg) => {
  if (!cond) { fails++; console.log('  ✗', msg); } else console.log('  ✓', msg);
};

// --- 1. 顺序 + 时长 ---
{
  const d = new Director({});
  const log = [];
  d.register('mark', (p, ctx, st) => { if (p === 1) log.push(st.name); });
  d.play([{ type: 'mark', name: 'a', dur: 0.5 },
          { type: 'mark', name: 'b', dur: 0.5 },
          { type: 'mark', name: 'c', dur: 0 }], () => log.push('done'));
  for (let i = 0; i < 200; i++) d.update(0.05);
  ok(JSON.stringify(log) === JSON.stringify(['a', 'b', 'c', 'done']), '顺序执行 + 回调: ' + log.join(','));
}

// --- 2. 零时长步骤能在同一帧连跑 ---
{
  const d = new Director({});
  const log = [];
  d.register('mark', (p, ctx, st) => { if (p === 1) log.push(st.name); });
  d.play([{ type: 'mark', name: '1', dur: 0 },
          { type: 'mark', name: '2', dur: 0 },
          { type: 'mark', name: '3', dur: 0.1 }]);
  d.update(0.05);
  ok(log.length === 2, '零时长步骤同帧连跑: ' + log.join(','));
}

// --- 3. parallel 并行 ---
{
  const d = new Director({});
  const vals = { x: 0, y: 0 };
  d.register('set', (p, ctx, st) => { vals[st.k] = st.to * p; });
  d.play([{ type: 'parallel', dur: 1.0, steps: [
    { type: 'set', k: 'x', to: 10, dur: 1.0 },
    { type: 'set', k: 'y', to: 20, dur: 1.0 },
  ] }]);
  d.update(0.5);
  ok(Math.abs(vals.x - 5) < 1e-6 && Math.abs(vals.y - 10) < 1e-6,
     `并行两路 t=0.5 时 x=${vals.x} y=${vals.y}`);
  for (let i = 0; i < 20; i++) d.update(0.05);
  ok(Math.abs(vals.x - 10) < 1e-6 && Math.abs(vals.y - 20) < 1e-6, '并行两路到终点');
}

// --- 4. ramp 用 ctx.channels 的当前值做起点 ---
{
  const d = new Director({ channels: { s: 0 } });
  installDefaultSteps(d);
  d.play([{ type: 'ramp', channel: 's', to: 1, dur: 1.0 }]);
  d.update(0.5);
  const mid = d.ctx.channels.s;
  for (let i = 0; i < 20; i++) d.update(0.05);
  ok(Math.abs(mid - 0.5) < 1e-6 && Math.abs(d.ctx.channels.s - 1) < 1e-6,
     `ramp 中点=${mid.toFixed(2)} 终点=${d.ctx.channels.s.toFixed(2)}`);
}

// --- 5. aim 用最短弧，且 k=1 时精确到位 ---
{
  const cam = {
    yaw: 3.0, pitch: 0,
    bearingTo: () => ({ yaw: -3.0, pitch: 0.2 }),
    easeTo(yaw, pitch, k) {
      let dy = yaw - this.yaw;
      while (dy > Math.PI) dy -= 2 * Math.PI;
      while (dy < -Math.PI) dy += 2 * Math.PI;
      this.yaw += dy * k; this.pitch += (pitch - this.pitch) * k;
    },
  };
  const d = new Director({ camera: cam, refs: { p: {} } });
  installDefaultSteps(d);
  d.play([{ type: 'aim', at: 'p', dur: 0.5 }]);
  for (let i = 0; i < 20; i++) d.update(0.05);
  const norm = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
  ok(Math.abs(norm(cam.yaw - (-3.0))) < 1e-6,
     'aim 走最短弧到位（yaw=' + cam.yaw.toFixed(3) + ' ≡ ' + norm(cam.yaw).toFixed(3) + '）');
}

// --- 6. 未知 type 不崩 ---
{
  const d = new Director({});
  d.play([{ type: 'nope', dur: 0.1 }], () => {});
  d.update(0.2);
  ok(true, '未知步骤类型不抛异常');
}

console.log(fails === 0 ? '\n全部通过' : `\n${fails} 项失败`);
process.exit(fails === 0 ? 0 : 1);
