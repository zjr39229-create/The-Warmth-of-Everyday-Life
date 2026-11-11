// 贯通脚本：不按键，自动走完"看碗 → 吃三口 → 结尾"。
// 只做调度，不碰渲染；所有阶段都通过事件与 director 表达，方便以后插新步骤。
import { CONFIG } from '../core/config.js';
import { on, emit, EVENTS } from '../core/bus.js';

const wait = (ms) => new Promise(r => setTimeout(r, ms));
const raf = () => new Promise(r => requestAnimationFrame(r));

async function until(cond, timeoutMs = 30000) {
  const t0 = performance.now();
  while (!cond()) {
    if (performance.now() - t0 > timeoutMs) throw new Error('demo timeout');
    await raf();
  }
}

export async function runDemo({ startEat, startGaze, state, log, eatTime = 900 }) {
  const t0 = performance.now();
  const mark = (name, extra = '') => {
    const s = ((performance.now() - t0) / 1000).toFixed(2).padStart(5);
    const line = `[demo ${s}s] ${name}${extra ? ' — ' + extra : ''}`;
    console.log(line);
    log && log(line);
  };

  mark('开始', `共 ${CONFIG.eat.bites} 口`);

  for (let i = 1; i <= CONFIG.eat.bites; i++) {
    // 先把视线放到碗上（真实流程里玩家自己转过去；这里直接对准）
    await until(() => state.focus || true);
    await wait(400);
    mark(`第 ${i} 口 · 按下`);
    startEat();
    await until(() => !state.busy, 15000);
    mark(`第 ${i} 口 · 完成`, `开阔度 ${(state.clarity * 100).toFixed(0)}%`);
    await wait(eatTime * 0.4);
  }

  // 吃完最后一口不再自动开演：停在蒸汽常驻阶段，等玩家凝视灶口。
  // demo 里直接把视线交给 startGaze（真实玩家要自己抬头对准）。
  mark('三口吃完，等蒸汽阶段');
  await until(() => state.phase === 'steam', 20000);
  mark('蒸汽已常驻', 'demo 直接触发凝视');
  startGaze();
  await until(() => document.title === 'END', 40000);
  mark('结尾结束', '停在白屏');
}
