// 第一幕 · 唯一入口（M1 组合根切换）
//
// 历史：旧实现（装配 + 主循环 + __TEST 全在一个文件里）已备份到
//   `_work/act1-rework/legacy-main.js.txt`（Lead 指定位置，2026-11-17 M1 切换时留档）。
//
// 现在这里只有一件事：启动 App。
//   · 装配            → src/app/assemble.js（唯一接线表，含全部模块的真实构造签名）
//   · 生命周期/帧序/隔离 → src/app/app.js（唯一组合根 + 唯一 rAF + §2 tick 顺序）
//   · 消息/协议        → src/app/msg.js（preload/activate/pause，契约 §11）
//   · __TEST 兼容面    → src/app/testapi.js（契约 §10 + recon 05 附录 C2 别名）
//
// boot() 内部懒加载接线表（esbuild 打包时会静态内联成同一个 IIFE，运行时无额外请求）；
// 返回 App 或 Promise<App>。这里把 App 挂到 window.__APP —— 只作调试/测试便利，
// 契约面仍是 window.__TEST / window.__READY。
import { boot } from './app/app.js';

const started = boot();

Promise.resolve(started)
  .then((app) => {
    if (typeof window !== 'undefined') window.__APP = app;
  })
  .catch((e) => {
    // 组合根启动失败不静默：console.error 会被 pageerror/console 门禁记录
    console.error('[act1] boot failed', e);
  });

export default started;
