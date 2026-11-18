// 幼童 NPC 的调参台 schema（?tune=child）—— 纯数据，面板本体是 dev/tuner.js。
//
// 为什么这具要单独一个台子：
//   * 他是唯一"坐矮凳 + 脚悬空 + 身高只有成人一半"的角色，坐姿三个米数只能靠眼睛定；
//   * 他坐的位置在灶台 practical 的 4 m 衰减之外，比旁边吃面的大人暗一档 ——
//     "够不够亮、明暗对比够不够"没有客观阈值，只能看；
//   * 朝向决定观众看到的是正面还是侧脸，也决定 sign 灯在他脸上落在哪半边。
//
// 定稿流程：面板 [复制 JSON] → 把 yawAbs / 坐姿 / 光值抄回 props.json 的 child_01，
// 再把 src/core/config.js 的 CONFIG.child 改成同一组数（两边必须一致，否则下次加载会打架）。
import { CONFIG } from '../core/config.js';

export const CHILD_SCHEMA = {
  groups: [
    {
      name: '朝向',
      items: [
        { path: 'child.yaw', label: '正面朝向', min: -180, max: 180, step: 0.5, fmt: 1, unit: '°',
          hint: '绝对值：0 = 面向世界 +Z，−90 = 面向 −X。现在约 −65° = 面向玩家（凳心→眼位）。\n' +
                '拖过头会背对镜头 —— 那就看不到脸了。' },
      ],
    },
    {
      name: '坐姿（脚的位置，不动屁股）',
      items: [
        { type: 'note',
          text: '**骨盆（屁股）是锚点**：它永远钉在座面正上方，转朝向也是绕它转。\n' +
                '这里两个滑条只改"脚在哪"：往前伸多少、垂多低。屁股不会动。\n' +
                '凳子 0.30 m、幼童腿全长 0.367 m ⇒ 脚本来就够不到地，是悬空的。' },
        { path: 'child.hipBack', label: '脚往前伸', min: 0.05, max: 0.35, step: 0.005, fmt: 3, unit: 'm',
          hint: '脚相对骨盆往前伸多少。调大 = 腿伸直、脚更远；屁股不动' },
        { path: 'child.ankleZ', label: '脚垂多低', min: 0.08, max: 0.30, step: 0.005, fmt: 3, unit: 'm',
          hint: '脚踝离地高度。0.19 ≈ 离地 12 cm 自然垂着；调到 0.10 以下腿会伸直（看起来像站着）' },
      ],
    },
    {
      name: '光影对比',
      items: [
        { type: 'note',
          text: '面板顶上那三个数是**同一套 litShade 公式在 CPU 上复算**的正面/顶面/侧面亮度。\n' +
                '他头顶那盏 sign 灯几乎垂直，所以「顶面最亮」是必然的 ——\n' +
                '真正要看的是**脸/侧**：<0.25 脸在阴影里（只剩轮廓）、0.25~0.55 正常、>0.55 脸被照亮。\n' +
                '两个手段：① 转「正面朝向」让他接住那盏掠射的 key 光；② 补环境光垫底。' },
        { path: 'child.litGain', label: '总亮度', min: 0.4, max: 2.6, step: 0.02, fmt: 2, unit: '×',
          hint: '整体提亮/压暗。他比旁边大人暗一档是因为离灶台 4.2 m（practical 衰减 4 m）' },
        { path: 'child.envAdd', label: '补环境光', min: 0, max: 0.20, step: 0.002, fmt: 3,
          hint: '给暗处垫一层底光。加太多会把对比压平（看对比比掉到 1.x 就过了）' },
        { path: 'child.dirK', label: '方向项倍率', min: 0, max: 2.6, step: 0.02, fmt: 2, unit: '×',
          hint: 'key + sign + rim 的倍率。调大 = 明暗对比更强、更像「站在灯下」；调小 = 更平' },
        { path: 'child.sheen', label: '环境镜面', min: 0, max: 0.6, step: 0.01, fmt: 2,
          hint: '额头/衣料上的一层环境高光。大了会变油' },
      ],
    },
    {
      name: '影子',
      items: [
        { path: 'child.shadowScale', label: '胶囊半径倍率', min: 0.2, max: 1.2, step: 0.01, fmt: 2, unit: '×',
          hint: '0.55 = 按身高自动算出来的值（0.979/1.76）。调到 1 就是成人粗细' },
      ],
    },
  ],
};

/** 每帧读数：朝向 / 距离 / 三个面的亮度 / 两个比。
 *  为什么给两个比：这个位置的光几乎全从头顶来，所以「顶亮」是必然的，
 *  真正要看的是**脸相对侧面**暗到什么程度 —— 那才决定观众能不能看清他的表情。 */
export function makeChildStatus(probe, extra) {
  return () => {
    const s = probe();
    if (!s) return '⚠ 场景里找不到 child_01（props.json 里没有，或还没加载完）';
    const e = extra && extra();
    const face = s.faceSide < 0.25 ? '脸在阴影里'
      : s.faceSide < 0.55 ? '脸有明暗（正常）' : '脸被照亮';
    // 屁股是不是还坐在凳子上：水平距离 ~0、高度 = 座面 + 0.06
    const seat = e && e.seat;
    const seatLine = seat
      ? `屁股↔凳心 ${seat.horiz.toFixed(3)} m　高 ${seat.height.toFixed(3)}（座面 ${seat.seatTop}）`
      : '';
    return [
      `朝向 <b>${CONFIG.child.yaw.toFixed(1)}°</b>` + (e ? `　距眼 ${e.dist.toFixed(2)} m` : ''),
      seatLine,
      `亮度 正 ${s.front}　顶 ${s.top}　侧 ${s.side}`,
      `脸/侧 <b>${s.faceSide.toFixed(2)}</b>（${face}）　脸/顶 ${s.faceTop.toFixed(2)}`,
    ].filter(Boolean).join('\n');
  };
}
