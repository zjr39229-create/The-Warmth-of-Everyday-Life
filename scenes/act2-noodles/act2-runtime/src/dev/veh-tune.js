// 校车起点调参台的 schema —— 纯数据，面板本体是 dev/tuner.js。
//
// 只有**起点**可调：终点 B(5,-7) 焊死，速度固定 —— 起点往后拉多少，路径就长多少，
// 时长按 speed 自动算，所以"拉远"只改可见时长，不改观感速度。
//
// 两条偏移都沿**路径自己的方向**：
//   startBack 沿路径向后退（越大越早出现、出现得越远）
//   startLat  沿路径右手边平移（这条斜带和世界轴差着角度，别用世界 X/Z 去想）
import { CONFIG } from '../core/config.js';

export const VEH_SCHEMA = {
  groups: [
    {
      name: '起点（终点固定）',
      items: [
        { type: 'note',
          text: '终点 B(5,-7) 不动。起点往后拉 = 路径变长 = 车更早出现、在画面里待更久；\n速度固定，所以观感车速不变。' },
        { path: 'vehicle.startBack', label: '起点后延', min: 0, max: 24, step: 0.25, fmt: 2, unit: 'm',
          hint: '沿路径方向往后退；0 = 原来的 A(-2,-4)。拉到 10 m 大约相当于"从街那头开过来"' },
        { path: 'vehicle.startLat', label: '起点横移', min: -4, max: 4, step: 0.1, fmt: 2, unit: 'm',
          hint: '沿路径右手边平移。车偏到路肩/墙面上了就动这个' },
      ],
    },
    {
      name: '速度',
      items: [
        { path: 'vehicle.speed', label: '车速', min: 0.8, max: 8, step: 0.05, fmt: 2, unit: 'm/s',
          hint: '默认 2.935 m/s = 原 7.63 m / 2.6 s。用户要求保持，改它只是备着' },
      ],
    },
  ],
};

/** 每帧状态：把算出来的起点世界坐标 / 路径长 / 时长直接报出来，
 *  免得"滑了半天，车其实跑到墙里去了"。 */
export function makeVehStatus(getPath) {
  return () => {
    const p = getPath();
    const c = CONFIG.vehicle || {};
    const f = (v) => (v >= 0 ? ' ' : '') + v.toFixed(2);
    return [
      `起点 (${f(p.from.x)}, ${f(p.from.y)}, ${f(p.from.z)})`,
      `终点 (5.00, 2.04, -7.00)　路径 <b>${p.len.toFixed(2)}</b> m`,
      `时长 <b>${p.dur.toFixed(2)}</b> s　车速 ${p.speed.toFixed(2)} m/s`,
      `后延 ${(c.startBack || 0).toFixed(2)} m　横移 ${(c.startLat || 0).toFixed(2)} m`,
    ].join('\n');
  };
}
