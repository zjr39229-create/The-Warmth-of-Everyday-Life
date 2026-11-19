// 第一幕 · 组合根元数据（纯数据/纯函数）
//
// 从 assemble.js 拆出来的唯一原因：app.js 需要在**纯 node** 单测里被 import
// （不能把 THREE/WebGL/GLB 的模块图拖进来）。本文件只放不依赖任何渲染模块的：
//   · 出生点常量 / 姿态复位（SPAWN / spawnPose / resetPlayerPose）；
//   · 模块落地清单（PENDING_MODULES / assemblyStatus）。
// 真值只有一份：assemble.js 与本文件共用这里的常量。

import { CFG } from '../config.js';

export const SPAWN = Object.freeze({
  cx: 0, cz: 0, f: 4, xOff: 4.30, zOff: 5.30,
  yaw: 0.055,
  pitch: -0.11,
});

/** 世界坐标出生点（player.setPose 用） */
export function spawnPose() {
  return {
    x: (SPAWN.cx + 0.5) * CFG.chunk + SPAWN.xOff,
    y: SPAWN.f * CFG.floorH,
    z: (SPAWN.cz + 0.5) * CFG.chunk + SPAWN.zOff,
    yaw: SPAWN.yaw,
    pitch: SPAWN.pitch,
  };
}

/** 把玩家放回出生点（preload / reset 用；唯一写入口） */
export function resetPlayerPose(player) {
  if (!player || typeof player.setPose !== 'function') return false;
  const p = spawnPose();
  player.setPose(p.x, p.y, p.z, p.yaw, p.pitch);
  return true;
}

/** 仍未落地的模块清单（M1 起为空：全部模块已落地；保留字段供诊断/报告） */
export const PENDING_MODULES = Object.freeze([]);

/** 模块是否齐全（App/测试用于判断能否端到端演出） */
export function assemblyStatus(parts) {
  return {
    missing: (parts && parts.missing ? parts.missing.map((m) => m.label) : []),
    pending: PENDING_MODULES.map((m) => m.module),
    complete: !!(parts && parts.missing && parts.missing.length === 0),
  };
}
