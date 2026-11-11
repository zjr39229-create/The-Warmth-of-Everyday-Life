// 音频入口：挑后端 → 建引擎 → 把总线和引擎接起来。
// 业务代码只跟这个模块打交道，不直接碰 WebAudio。
import { AudioEngine } from './engine.js';
import { WebAudioBackend, NullBackend } from './web-audio.js';
import { on, emit, EVENTS } from '../core/bus.js';

// 事件 → 一次性音效名（manifest 里 cues 的 key）
// 想加一条新的交互音，只要在这里加一行 + manifest 里加一条。
const CUE_MAP = [
  [EVENTS.FOCUS_ENTER, 'focus:enter'],
  [EVENTS.FOCUS_EXIT, 'focus:exit'],
  [EVENTS.BITE, 'bite'],
  [EVENTS.CLARITY, 'clarity'],
  [EVENTS.ENDING_BEGIN, 'ending:begin'],
  [EVENTS.ENDING_DONE, 'ending:done'],
];

export function createAudio({ disabled = false } = {}) {
  const backend = (!disabled && (window.AudioContext || window.webkitAudioContext))
    ? new WebAudioBackend() : new NullBackend();
  const engine = new AudioEngine(backend);

  for (const [evt, cue] of CUE_MAP) {
    on(evt, () => engine.play(cue));
  }

  // 首次手势解锁（浏览器要求）
  const unlock = () => {
    engine.unlock();
    removeEventListener('pointerdown', unlock);
    removeEventListener('keydown', unlock);
  };
  addEventListener('pointerdown', unlock);
  addEventListener('keydown', unlock);

  return engine;
}
