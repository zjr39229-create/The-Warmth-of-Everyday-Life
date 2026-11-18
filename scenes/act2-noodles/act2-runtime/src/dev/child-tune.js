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
      name: '动作（只读）',
      items: [
        { type: 'note',
          text: '孩子头顶的浮动标识 = 他**现在在演什么**：大字是状态（发呆 / 吃手指 / 四处张望），\n' +
                '下面是这一段走了多久、手挪了多少（模型 cm / **屏幕 px**）、头转了多少度。\n' +
                '· 状态在变、驱动 lift 在 0↔1 走 ⇒ 这一段确实在演；\n' +
                '· 此时「手」只有 1~2 cm、屏幕上几个像素 ⇒ **幅度太小看不见**，不是没做；\n' +
                '· 状态一直停在「发呆」⇒ 才是真没排到。\n' +
                '底部按钮可强制停在某一种直接对比（[恢复轮播] 退出）；?mhud=child = 只看标识不带面板。' },
      ],
    },
    {
      name: '朝向',
      items: [
        { path: 'child.yaw', label: '正面朝向', min: -180, max: 180, step: 0.5, fmt: 1, unit: '°',
          hint: '绝对值：0 = 面向世界 +Z，−90 = 面向 −X。当前 27° = 侧身朝桌外（观众看到的是斜后方）。\n' +
                '⚠ 这个数只定"他朝哪"，不代表"观众能看到多少" —— 判断后者要看他与"孩子→眼位"方向的夹角，\n' +
                '夹角 0° 才正对镜头。拖过头会背对镜头，那就看不到脸了。' },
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
          hint: '脚踝**离地高度**（米）。凳面 0.30、腿长 0.367 ⇒ 脚本来够不到地。\n' +
                '0.19 = 脚悬空 19 cm、膝盖弯得最松；0.115 = 定稿值，腿更伸展一点；\n' +
                '调到 0.08 以下腿会绷直，看着像"站在凳子上"。' },
      ],
    },
    {
      name: '坐姿（手放在哪）',
      items: [
        { type: 'note',
          text: '他发呆 / 张望时两只手都放腿上，吃手时是**左手**抬到嘴边、右手留在腿上。\n' +
                '这四条只改"静置的手在哪"，由手臂 IK 解算 —— 手跟着大腿走，改凳子高度也不用重调。\n' +
                '★ 左右对称自动成立：同一个目标点按两侧镜像，不用分开调。' },
        { path: 'child.restThigh', label: '放大腿上', min: 0, max: 1, step: 0.05, fmt: 2,
          hint: '0 = 悬在胸前（旧姿势，看着像"在捧一个看不见的东西"）；1 = 放在大腿上' },
        { path: 'child.restThighUp', label: '　└ 抬高', min: -0.02, max: 0.16, step: 0.005, fmt: 3, unit: 'm',
          hint: '手腕比大腿中轴高多少。太小手会插进腿里、太大手悬空；0.065 是"掌根刚好压在腿上"' },
        { path: 'child.restThighFwd', label: '　└ 前后', min: -0.08, max: 0.10, step: 0.005, fmt: 3, unit: 'm',
          hint: '正 = 朝膝盖（往前）；负 = 朝屁股。0 = 大腿中点' },
        { path: 'child.restThighSide', label: '　└ 外扩', min: -0.03, max: 0.12, step: 0.005, fmt: 3, unit: 'm',
          hint: '朝自己那一侧外扩，0 时两只手会挤在大腿中间' },
        { path: 'child.elbowBend', label: '肘部再折', min: -30, max: 60, step: 1, fmt: 0, unit: '°',
          hint: '大臂与小臂之间的夹角**再折多少**（正 = 更弯）。\n' +
                '为什么不能直接"设角度"：两骨 IK 的肘角只由「肩→手的距离」决定（余弦定理），\n' +
                '手放大腿时那个距离正好卡在臂展边缘 ⇒ 手臂被解成一条直线（上表读数 180°）。\n' +
                '所以这个旋钮是在 IK 之后再绕「肩-肘-手」平面的法线折一下，手沿圆弧跟着走。\n' +
                '吃手抬手时它自动淡出，不会把指尖从嘴上拽走。' },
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

/** 每帧读数：朝向 / 距离 / 三个面的亮度 / 两个比 / 当前在演哪一段。
 *  为什么给两个比：这个位置的光几乎全从头顶来，所以「顶亮」是必然的，
 *  真正要看的是**脸相对侧面**暗到什么程度 —— 那才决定观众能不能看清他的表情。
 *  @param {() => object} probe   litShade 的 CPU 复算
 *  @param {() => object} extra   距离 / 落座检查
 *  @param {() => object} [motion] 动作 HUD 的快照（dev/motion-hud.js）；给了就多打一行"现在在演什么" */
export function makeChildStatus(probe, extra, motion) {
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
    const m = motion && motion();
    // 动作那一行：驱动值 + 实测位移。两列并排看才知道是"没演"还是"演了太小"。
    // 角度都过一遍 sgn()：(-0.1).toFixed(0) 是 "-0"，看着像坏了。
    const sgn = (v, d) => {
      const x = Math.abs(v) < 0.5 * Math.pow(10, -d) ? 0 : v;
      return (x > 0 ? '+' : '') + x.toFixed(d);
    };
    const actLine = m && m.ok
      ? `动作 <b>${m.label}</b>${m.seqOn ? ` 段 ${m.segIndex + 1}/${m.segCount}` : '（单变体）'}`
        + `　手 ${m.handCm.toFixed(1)} cm / ${m.handPx.toFixed(0)} px`
        + `　头 ${sgn(m.headNow, 0)}°`
      : '';
    const elbowLine = e && e.elbow
      ? `肘角 左 <b>${e.elbow.L != null ? e.elbow.L.toFixed(0) : '—'}°</b>`
        + `　右 ${e.elbow.R != null ? e.elbow.R.toFixed(0) : '—'}°　<small>180° = 完全伸直</small>`
      : '';
    return [
      `朝向 <b>${CONFIG.child.yaw.toFixed(1)}°</b>` + (e ? `　距眼 ${e.dist.toFixed(2)} m` : ''),
      seatLine,
      elbowLine,
      `亮度 正 ${s.front}　顶 ${s.top}　侧 ${s.side}`,
      // 这两个比是拿**面朝法线**算的，不是镜头看到的那一面 —— 转得越背对镜头，脸/侧越好看。
      // 所以它们只说明"光落在脸上多少"，不能当成"观众看得见多少"。
      `脸/侧 <b>${s.faceSide.toFixed(2)}</b>（${face}·按面朝法线算）　脸/顶 ${s.faceTop.toFixed(2)}`,
      actLine,
    ].filter(Boolean).join('\n');
  };
}
