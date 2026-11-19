// 蒙皮 NPC 的**摆位台** schema（`?tune=npcplace`，别名 `?tune=auntie` 直接选中阿姨）。
//
// 为什么单独开一块，而不是并进 ?tune=place：
//   静物摆位只改两个 uniform 就够；蒙皮 NPC 的位姿每帧被 RigInstance 覆盖（见 scene/npc-place.js
//   的头注释），所以它必须走另一条写回路径。两块面板的"选中 → u/v → 朝向"交互一模一样，
//   但底下的写入对象不同，混在一起只会让改的人两边都看不懂。
//
// u / v 是**场景自己的两条轴**（不是世界 x/z，场景和世界差约 45°），和 ?tune=place 同源。
import { CONFIG } from '../core/config.js';
import { makeMotionGroups, segLabel } from './motion-tune.js';

export function makeNpcPlaceSchema(idsFn, motion = null) {
  return {
    groups: [
      {
        name: '选中 NPC',
        items: [
          { type: 'note',
            text: '下拉框里是场景中所有**蒙皮 NPC**（有骨架、有点云）。\n' +
                  '换一个之后 u/v 归零、朝向自动取它**当前**的角度 —— 不拖就不动。' },
          { type: 'select', path: 'npcPlace.sel', label: 'NPC', options: () => idsFn() },
          { type: 'note',
            text: '⚠ 这里调完要把导出的 at / yaw 抄回 props.json 里那一具，重启才是这个位置。' },
        ],
      },
      {
        name: '位置（沿场景两条轴，米）',
        items: [
          { type: 'note',
            text: 'u = 沿店面前排方向，v = 往柜台/远离玩家的方向（正 = 更远）。\n' +
                  '滑条是**相对基准**的增量：换人归零、不会把上一个人的位移带过来。' },
          { path: 'npcPlace.u', label: '沿店 u', min: -6, max: 6, step: 0.005, fmt: 3, unit: 'm' },
          { path: 'npcPlace.v', label: '进深 v', min: -6, max: 6, step: 0.005, fmt: 3, unit: 'm' },
          { path: 'npcPlace.z', label: '高度 Z', min: -0.6, max: 0.6, step: 0.005, fmt: 3, unit: 'm',
            hint: '沿**世界上方向**抬/降（正 = 抬高）。状态行里的「脚底离地」要调到 0 附近才是站在地上' },
        ],
      },
      {
        name: '朝向',
        items: [
          { path: 'npcPlace.yaw', label: '绝对朝向', min: 0, max: 360, step: 0.5, fmt: 1, unit: '°',
            hint: '0° = 模型空间的"正面"对上世界 +Z 方向；转身时影子和接触暗斑会一起转' },
        ],
      },
      // 动作那一组**由选中 NPC 正在跑的动作决定**（见 dev/motion-tune.js 的注册表）。
      // 换人时面板会整块重建，所以这里永远只显示当前这具真正有的旋钮。
      ...makeMotionGroups(motion),
    ],
  };
}

/** 每帧状态：位置读数 + 当前在演哪一段（"没演"和"演了太小"要能分开） */
export function makeNpcPlaceStatus(placement, probe) {
  return () => {
    const id = CONFIG.npcPlace && CONFIG.npcPlace.sel;
    const i = placement && id ? placement.info(id) : null;
    const d = probe ? probe(id) : null;
    const lines = [];
    if (i) {
      lines.push(`<b>${i.id}</b>　at (${i.at.join(', ')})　yaw ${i.yaw}°`);
      lines.push(`脚底离地 <b>${i.h}</b> m　动作 ${i.motion}（${i.h >= -0.01 && i.h <= 0.01 ? '贴地' : '⚠ 不在地面'}）`);
    } else {
      lines.push('（没有选中 NPC）');
    }
    if (d) {
      // 段名跟着动作变（阿姨 wipe/idle/look、卫衣 pocket/phone），不再写死一张表
      lines.push(`正在演 <b>${segLabel(d.variant)}</b>　${d.segT.toFixed(1)} / ${d.segDur} s`);
    }
    return lines.join('\n');
  };
}
