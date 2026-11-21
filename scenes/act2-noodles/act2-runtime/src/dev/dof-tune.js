// 景深调参台（?tune=dof）—— 纯数据 schema，面板本体是 dev/tuner.js。
//
// 三组旋钮对应三层东西：
//   焦点   —— 对到哪里。auto 是"低头看碗、抬头看街"，这是唯一一个自由环视时不出戏的模式；
//             锁死一个距离的话，一抬头整条街全糊（那不是景深，是眼睛坏了）。
//   强度   —— 虚多少。maxCoc 是 900p 基准像素，换分辨率不用重调（和 bloom 的 k = h/900 同一套）。
//   调试   —— bloom 吃不吃虚化图、CoC 怎么看。
//
// 参数都写在 CONFIG.dof，面板改完 [复制 JSON] 贴回 config.js 即落盘。
// 实时生效的接线在 main.js 的 pushDof()：面板只改值，PostFX 的 uniform 由它推。
import { CONFIG } from '../core/config.js';

export const DOF_SCHEMA = {
  groups: [
    {
      name: '焦点：对到哪里',
      items: [
        { type: 'note',
          text: 'auto = 焦点跟着俯仰走：低头对到碗（~0.6 m），平视对到街上（farDist）。\n这是唯一一个"边吃边抬头看街"不出戏的模式。' },
        { path: 'dof.enabled', label: '景深开', type: 'check' },
        { path: 'dof.mode', label: '焦点模式', type: 'select', options: [
          { value: 'auto',  label: 'auto 跟俯仰' },
          { value: 'bowl',  label: 'bowl 锁目标' },
          { value: 'fixed', label: 'fixed 固定米数' },
        ] },
        { path: 'dof.dist', label: '焦点距离(fixed)', min: 0.15, max: 8, step: 0.01, fmt: 2, unit: 'm',
          hint: '只有 mode=fixed 用。auto/bowl 下这一条不起作用' },
        { path: 'dof.farDist', label: '平视对到多远', min: 0.5, max: 20, step: 0.1, fmt: 1, unit: 'm',
          hint: 'auto 模式下、抬头平视时的焦点。街上招牌/行人大概 4~6 m' },
        { path: 'dof.pitchNear', label: '低头→近·起点', min: -10, max: 50, step: 0.5, fmt: 1, unit: '°',
          hint: '低于这个俯角开始往"碗"那边拉焦点' },
        { path: 'dof.pitchFar', label: '低头→近·终点', min: 0, max: 80, step: 0.5, fmt: 1, unit: '°',
          hint: '超过这个俯角就完全对到碗。必须大于"起点"，否则映射是反的（状态栏会报警）' },
        { path: 'dof.pin', label: '钉死权重（仅调试）', min: 0, max: 1, step: 0.05, fmt: 2,
          hint: '0 = 跟俯仰走；1 = 完全钉在 pinDist。正片里由 STORY.states[].dof.pin 每帧写（S1 = 1），'
              + '这里拖一下能立刻看到"钉死/松开"的区别（下一帧会被情节层覆盖）' },
        { path: 'dof.pinDist', label: '钉死距离', min: 0.2, max: 3, step: 0.05, fmt: 2, unit: 'm',
          hint: '钉死时对到多远（S1 = 1.15 m ≈ 桌面远端）' },
      ],
    },
    {
      name: '虚化强度',
      items: [
        { path: 'dof.maxCoc', label: '最大虚化半径', min: 0, max: 16, step: 0.2, fmt: 1, unit: 'px',
          hint: '900p 基准像素。点云是硬方块，超过 9 就开始糊成泥' },
        { path: 'dof.nearK', label: '近侧倍率', min: 0, max: 2, step: 0.02, fmt: 2,
          hint: '比焦点更近的东西（手、桌沿、碗沿）虚多少。0 = 近处永不虚' },
        { path: 'dof.farK', label: '远侧倍率', min: 0, max: 2, step: 0.02, fmt: 2,
          hint: '比焦点更远的东西（街、人、招牌）虚多少' },
        { path: 'dof.smooth', label: '焦点平滑', min: 0, max: 1.5, step: 0.02, fmt: 2, unit: 's',
          hint: '0 = 硬切（出图最稳）；0.2 左右最像眼睛的适应' },
      ],
    },
    {
      name: '对话 / 锁定（NPC）',
      items: [
        { type: 'note',
          text: '对话或特写时把焦点死锁到目标点，虚化整体 ×gain。\n'
              + '用法：dofFocusOn(id, 点) / dofFocusOff(id)，或 emit(\'dof:focus\', {at})。\n'
              + '锁定时 auto/bowl/fixed 全部让位。面板底部 [试锁灶口] 可以直接看效果。' },
        { path: 'dof.lock.gain', label: '虚化放大', min: 1, max: 3, step: 0.05, fmt: 2,
          hint: '1 = 只换焦点、虚化不变；1.6 = 半径 ×1.6（锁定期间）' },
        { path: 'dof.lock.inTime', label: '锁上用时', min: 0.05, max: 2, step: 0.05, fmt: 2, unit: 's',
          hint: '焦点挪过去 + 虚化放大一起渐变，别硬切' },
        { path: 'dof.lock.outTime', label: '松开用时', min: 0.05, max: 3, step: 0.05, fmt: 2, unit: 's' },
      ],
    },
    {
      name: 'bloom / 调试',
      items: [
        { path: 'dof.bloom', label: 'bloom 吃虚化图', type: 'check',
          hint: '实测几乎没有区别：亮部阈值高于灯箱亮度，虚化改不动它。留着备用' },
        { type: 'note',
          text: '?dofDbg=1 直接看 CoC：红 = 近侧虚，蓝 = 远侧虚。\n?dof=0 整个关掉做 A/B；?dof=2 极限档（半径 ×1.8）用来确认深度通没通。' },
      ],
    },
  ],
};

/** 每帧状态：当前焦点落在几米、模式、实际最大虚化半径 */
export function makeDofStatus(post) {
  return () => {
    const s = (post && post.stats && post.stats()) || {};
    const d = s.dof || {};
    const D = CONFIG.dof || {};
    const modeName = { auto: '跟俯仰', bowl: '锁目标', fixed: '固定米数' }[D.mode] || D.mode;
    // 900p 归一化 → 当前分辨率下的真实像素
    const k = (post && post.dof && post.dof.h ? post.dof.h : 900) / 900;
    // 锁定态直接读"当前 rad 相对底数的倍数"——那正是 lock 权重作用在虚化上的结果
    const scale = (d.rad ?? 1) / Math.max(1e-3, (post && post.params && post.params.dofRad) || 1);
    const px = (D.maxCoc || 0) * k * scale;
    const lines = [
      `模式 <b>${modeName}</b>　焦点 <b>${(d.focus ?? 0).toFixed(2)} m</b>`
        + `　（目标 ${(d.target ?? 0).toFixed(2)} m）`,
      `最大虚化 <b>${px.toFixed(1)} px</b>　= ${(D.maxCoc || 0).toFixed(1)} @900p`
        + (scale > 1.01 ? ` ×${scale.toFixed(2)}` : ''),
    ];
    if (scale > 1.01) lines.push('<b>锁定中</b>：焦点死跟目标点，auto/bowl/fixed 全部让位');
    if (!D.enabled) lines.push('<span class="warn">已关：勾上"景深开"或去掉 URL 里的 ?dof=0</span>');
    if (D.mode === 'auto' && (D.pitchNear ?? 7) >= (D.pitchFar ?? 40)) {
      lines.push('<span class="warn">起点 ≥ 终点：auto 的映射是反的</span>');
    }
    if (D.mode === 'auto' && d.focus > 2) lines.push('（现在在"平视"档，焦点在街上）');
    return lines.join('\n');
  };
}
