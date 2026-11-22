// 音频入口：挑后端 → 建引擎 → 把**事件契约**和引擎接起来。
// 业务代码只跟这个模块打交道，不直接碰 WebAudio。
//
// 接线规则只有一条：core/bus.js 的 EVENT_CONTRACT 里写了 `cue` 的事件，就自动播那个音效。
// 于是"加一条交互音"= 契约里写一行 cue + audio.json 里加一条（文件没到就标 pending）。
// 这里不用改代码 —— 下面这 5 行是唯一的接线逻辑。
import { AudioEngine } from './engine.js';
import { WebAudioBackend, NullBackend } from './web-audio.js';
import { on, cueTable } from '../core/bus.js';

/** 事件 → 一次性音效名（来自契约表；顺序无所谓） */
export function cueMap() { return cueTable(); }

export function createAudio({ disabled = false, fx = true, xfade = true, mix = null } = {}) {
  const backend = (!disabled && (window.AudioContext || window.webkitAudioContext))
    ? new WebAudioBackend() : new NullBackend();
  const engine = new AudioEngine(backend, { fx, xfade, mix });

  // 契约 → 引擎。没订阅的事件不会凭空播放，误播也不可能。
  const subs = [];
  const map = cueMap();
  for (const { event, cue } of map) {
    subs.push(on(event, () => engine.play(cue)));
  }
  engine.cueMap = map;
  /** 摘掉全部事件订阅（切幕/热重载时调用；不调也只是泄漏几个空 handler） */
  engine.detachEvents = () => { for (const un of subs.splice(0)) un(); };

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
