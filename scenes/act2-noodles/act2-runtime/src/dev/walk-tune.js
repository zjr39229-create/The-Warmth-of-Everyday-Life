// 「街上的走路 NPC」步态调参台的 schema —— 纯数据，面板本体是 dev/tuner.js。
// 加一个可调项 = 加一行；导出走 tuner 的 [复制 JSON]，贴回 props.json 那条 motion 即可。
//
// 根对象是 **props.json 里的 motion 块本身**（{ params, path }），所以导出的 JSON 与
// 落盘结构逐字对应，不需要手工搬字段。实时生效靠 applyWalk()：把值写回正在跑的那个
// WalkMotion 实例（它的 p 是构造函数里拷出来的一份，所以要显式同步）。

import { WALK_DEFAULTS } from '../rig/motions/walk.js';

/** 面板专用的运行时状态（**不写回 props.json** —— tuner 的 collect()/snapshot() 会跳过
 *  带 root 的条目，所以这里的值永远只活在这次会话里）。 */
export const WALK_RT = {
  paused: false,
};

/** 面板打开前把 params 补齐到默认值。
 *  props.json 里没写的项（例如事后新加的 hipDip）如果留 undefined，
 *  滑条会从 0 起跳 —— 看上去像"这项已经被关掉了"，实际代码用的是默认值，很误导。 */
export function prepareWalk(rec) {
  const m = rec && rec.pr && rec.pr.motion;
  if (!m || !m.params) return;
  for (const k of Object.keys(WALK_DEFAULTS)) {
    if (m.params[k] === undefined) m.params[k] = WALK_DEFAULTS[k];
  }
  // 面板勾选框的初始状态跟着实例走（比如上一轮已经按过暂停）
  WALK_RT.paused = !!(rec.instance && rec.instance.paused);
}

export const WALK_SCHEMA = {
  groups: [
    {
      name: '视图 / 调试',
      items: [
        { type: 'note',
          text: '暂停 = 冻结走位、相位、转头，但**姿势每帧照常重摆**（instance.update 里 apply(dt=0)），\n'
              + '所以暂停之后拖任何滑条都能在同一帧立刻看到变化 —— 调步态最快的用法。\n'
              + '步进按钮（面板底部）每次挪 1/64 个周期，可以一格一格看完整个步态循环。' },
        { type: 'check', root: WALK_RT, path: 'paused', label: '暂停 NPC（P 键）' },
      ],
    },
    {
      name: '步幅 / 步频',
      items: [
        { type: 'note',
          text: '相位是按**位移**推的（phase += 速度·dt / 步幅），所以改变速度只改步频、不会滑脚。' },
        { path: 'params.stride', label: '步幅（两步）', min: 0.5, max: 1.6, step: 0.01, fmt: 2, unit: 'm',
          hint: '一个完整循环走多远。步幅越大腿越斜，接触帧的髋高越低' },
        { path: 'params.speed', label: '速度', min: 0.3, max: 1.8, step: 0.01, fmt: 2, unit: 'm/s',
          hint: '真人闲逛 0.9–1.2。步频 = 速度 / 步幅' },
        { path: 'params.duty', label: '支撑期占比', min: 0.5, max: 0.75, step: 0.01, fmt: 2,
          hint: '0.5 = 没有双脚支撑（竞走/跑），0.62 是最像普通人走路的' },
      ],
    },
    {
      name: '脚掌滚动',
      items: [
        { type: 'note',
          text: '三段：绕脚跟 → 全掌走直线 → 绕前掌。每段的支点都钉在地上，\n所以支撑期接触点的世界速度是 0（不滑）。' },
        { path: 'params.heelStrike', label: '脚跟着地角', min: -30, max: 0, step: 0.5, fmt: 1, unit: '°',
          hint: '负 = 脚尖上翘。0 = 平脚落地（会显得生硬）' },
        { path: 'params.toeOff', label: '前掌蹬地角', min: 0, max: 40, step: 0.5, fmt: 1, unit: '°' },
        { path: 'params.heelBack', label: '脚跟支点后移', min: 0.02, max: 0.12, step: 0.005, fmt: 3, unit: 'm',
          hint: '从踝往后的距离。按鞋长量：脚长约 0.30 m 时约 0.07' },
        { path: 'params.ballFwd', label: '前掌支点前移', min: 0.06, max: 0.22, step: 0.005, fmt: 3, unit: 'm' },
        { path: 'params.flatIn', label: '落到全掌', min: 0.05, max: 0.45, step: 0.01, fmt: 2,
          hint: '支撑期内走到这个进度就全掌着地（0..1）' },
        { path: 'params.flatOut', label: '开始抬跟', min: 0.4, max: 0.95, step: 0.01, fmt: 2 },
        { path: 'params.ankleZ', label: '踝高', min: 0.06, max: 0.16, step: 0.001, fmt: 3, unit: 'm',
          hint: '必须等于烘焙时的绑定值（rig.json 的 ankleZ）。改这个会重算腿长' },
        { path: 'params.reach', label: '腿长使用比例', min: 0.95, max: 1.0, step: 0.001, fmt: 3,
          hint: '1.0 = 直腿走到极限；0.98 以下会全程屈膝。默认 0.995' },
      ],
    },
    {
      name: '落地 / 离地（"跺脚"就在这两项）',
      items: [
        { type: 'note',
          text: '摆动脚的竖直轨迹原本是 sin(πu)：触地那一刻还有 0.47 m/s 的向下速度，\n'
              + '下一帧变 0 —— 那不是落地，是砸地。1.0 = sin²，两端速度都是 0（"放下脚"）。' },
        { path: 'params.landSoft', label: '落地软化', min: 0, max: 1, step: 0.05, fmt: 2,
          hint: '1 = 触地竖直速度 ≈ 0；0 = 旧版（会砸）。0.7~0.9 保留一点"踩下去"的重量感' },
        { path: 'params.toeTrail', label: '离地/触地拖尾', min: 0, max: 1.5, step: 0.05, fmt: 2,
          hint: '1 = 脚在离地和触地那一刻相对地面速度为 0（不"滑进去再粘住"）。0 = 旧版会滑一下' },
        { path: 'params.swingDorsi', label: '摆动期脚尖上抬', min: 0, max: 25, step: 0.5, fmt: 1, unit: '°',
          hint: '净空 + 落地前的"预备"。太大会变成踮脚走' },
        { path: 'params.stepH', label: '抬脚高度', min: 0.01, max: 0.12, step: 0.005, fmt: 3, unit: 'm' },
        { path: 'params.hipBlend', label: '骨盆平滑刚度', min: 80, max: 1200, step: 10, fmt: 0,
          hint: '越大越贴合"腿够得着的上限"（谷底越尖）；小了会提前下沉。默认 350' },
        { path: 'params.hipSmooth', label: '骨盆曲线低通', min: 0, max: 8, step: 0.25, fmt: 2,
          hint: '整圈曲线被平滑的宽度（1/64 圈一个单位）。越大越丝滑，但触地那一段会沉得更深' },
        { type: 'note',
          text: '「腿够得着」的上限在双支撑处是一个**尖**（两条腿的可达距离在下包络上相交），\n'
              + '贴着它走 ⇒ 骨盆谷底必然是 V 形，每秒被砸两下。\n'
              + '下压 = 用一段弧形把尖角换掉 —— 真人就是靠屈膝把这段吃掉的（weight acceptance）。' },
        { path: 'params.hipDip', label: '骨盆下压宽度', min: 0, max: 14, step: 0.5, fmt: 1,
          hint: '0 = 旧算法（峰加速度 36.6 m/s²）。6 ≈ 6.4 m/s²（接近真人的 4），bob 与膝角几乎不变' },
        { path: 'params.hipClear', label: '骨盆留白', min: 0, max: 0.012, step: 0.001, fmt: 3, unit: 'm',
          hint: '保证曲线处处落在"腿够得着"之下，让 apply 里的保底钳制永不触发。2 mm 够' },
        { path: 'params.settle', label: '落地缓冲深度', min: 0, max: 0.02, step: 0.001, fmt: 3, unit: 'm',
          hint: '真人触地**之后**才沉到最低（动画的 down 姿态）。靠近伸直时 5mm ≈ 膝弯 9°，别给大' },
        { path: 'params.settleLag', label: '缓冲延迟', min: 0, max: 0.3, step: 0.01, fmt: 2,
          hint: '峰值相对触地的相位延迟，真人 0.08~0.15' },
      ],
    },
    {
      name: '上半身',
      items: [
        { path: 'params.pelvisSway', label: '骨盆左右摆', min: 0, max: 0.04, step: 0.002, fmt: 3, unit: 'm' },
        { path: 'params.pelvisYaw', label: '骨盆扭转', min: 0, max: 8, step: 0.25, fmt: 2, unit: '°',
          hint: '真人约 4°（每侧）。能顺带加一点步幅' },
        { path: 'params.pelvisRoll', label: '骨盆侧倾', min: 0, max: 6, step: 0.25, fmt: 2, unit: '°' },
        { path: 'params.pelvisTilt', label: '骨盆静态倾斜（补腿长差）', min: -4, max: 6, step: 0.25, fmt: 2, unit: '°',
          hint: '正 = 抬高左髋。这副骨架左腿比右腿长 6.5 mm，骨盆上限取短的那条 ⇒ 左膝常年多弯 15°。'
              + ' 2° ≈ atan(6.5 mm / 190 mm)，实测左右膝 23.2/17.4 → 20.6/20.7' },
        { path: 'params.bodyLag', label: '上半身延迟', min: 0, max: 0.12, step: 0.005, fmt: 3,
          hint: '骨盆先动、胸腔→颈→头依次慢半拍（按 0.35 / 0.65 / 1.0 分配）。'
              + ' 腿不吃这个延迟，触地精度不受影响。0 = 上身一体同步（会显得僵）' },
        { path: 'params.shoulderCounter', label: '肩髋反向', min: 0, max: 1, step: 0.05, fmt: 2 },
        { path: 'params.lean', label: '躯干前倾', min: -4, max: 12, step: 0.25, fmt: 2, unit: '°' },
        { path: 'params.headStab', label: '头部稳定', min: 0, max: 1, step: 0.05, fmt: 2,
          hint: '1 = 头完全不动、0 = 跟着肩膀晃' },
        { path: 'params.chestBob', label: '胸腔起伏', min: 0, max: 3, step: 0.05, fmt: 2, unit: '°',
          hint: '随步频（一圈 2 次）的胸腔俯仰。上半身"活着"的一半来自这里' },
        { path: 'params.headBob', label: '头部反向起伏', min: 0, max: 3, step: 0.05, fmt: 2, unit: '°',
          hint: '头相对胸腔反向补一点 —— 真人走路时会稳定视线，头比胸口稳' },
      ],
    },
    {
      name: '手臂 / 伞',
      items: [
        { type: 'note',
          text: '左手插兜（pocket），那只手臂完全不摆；右手撑伞，摆幅要小，\n手腕再用 steadyK 反向补一点，伞面才不会被甩得乱晃。' },
        { path: 'params.armSwing', label: '摆臂幅度', min: 0, max: 20, step: 0.5, fmt: 1, unit: '°',
          hint: '真人闲逛 12–18°。太小会显得"端着"，就是旧版那个僵硬感' },
        { path: 'params.elbowSwing', label: '自由手·肘随摆', min: 0, max: 30, step: 0.5, fmt: 1, unit: '°',
          hint: '前摆时肘弯得多一点（真人的肘不是一根棍）。持物手不吃这个' },
        { path: 'params.steadySwing', label: '持物手·摆幅系数', min: 0, max: 1, step: 0.05, fmt: 2,
          hint: '撑伞那只手的摆幅 = 摆臂幅度 × 这个值。0.3 = 只轻轻跟着晃' },
        { path: 'params.armOut', label: '手臂外张', min: 0, max: 8, step: 0.25, fmt: 2, unit: '°' },
        { path: 'params.elbow', label: '肘部常弯', min: 0, max: 25, step: 0.5, fmt: 1, unit: '°' },
        { path: 'params.steadyK', label: '持物手补偿', min: 0, max: 1, step: 0.05, fmt: 2,
          hint: '0 = 不补（伞跟着手臂甩），1 = 完全抵消' },
        { path: 'params.pocketIn', label: '插兜·内收', min: 0, max: 40, step: 0.5, fmt: 1, unit: '°' },
        { path: 'params.pocketBack', label: '插兜·后摆', min: -10, max: 40, step: 0.5, fmt: 1, unit: '°' },
        { path: 'params.pocketElbow', label: '插兜·前臂折', min: -90, max: 0, step: 1, fmt: 0, unit: '°' },
      ],
    },
    {
      name: '路径循环',
      items: [
        { path: 'path.length', label: '路径长度', min: 2, max: 20, step: 0.1, fmt: 1, unit: 'm' },
        { path: 'path.fadeIn', label: '淡入', min: 0.05, max: 3, step: 0.05, fmt: 2, unit: 's' },
        { path: 'path.fadeOut', label: '淡出', min: 0.05, max: 3, step: 0.05, fmt: 2, unit: 's' },
        { path: 'path.pause', label: '隐身等待', min: 0, max: 20, step: 0.5, fmt: 1, unit: 's',
          hint: '这段时间人是**不可见**的（淡出结束后才传送回起点）' },
      ],
    },
  ],
};

/** 暂停 / 继续。两处入口（面板勾选框、P 键）都走这里，保证只有一份真相。
 *  暂停的含义见 instance.update：dt 归零 ⇒ 相位、走位、转头全停，
 *  但 motion.apply(dt=0) 仍然每帧跑 ⇒ 改参数立刻反映在同一帧的姿势上。 */
export function setWalkPaused(rec, on) {
  const inst = rec && rec.instance;
  if (!inst) return;
  inst.paused = !!on;
  WALK_RT.paused = !!on;
}

/** 单帧步进：暂停状态下把相位挪 1/64 圈（一格），用来一格一格看完整个步态。
 *  travel 保持不变（同步反推 laps）⇒ 人是**原地**在换姿势，像跑步机，
 *  这样同一帧的姿势可以反复对比，不会越走越远。 */
export function stepWalkPhase(rec, dir) {
  const inst = rec && rec.instance;
  if (!inst || !inst.motion) return;
  setWalkPaused(rec, true);
  const stride = inst.motion.p.stride || 1;
  const travel = (inst.laps + inst.phase) * stride;
  let ph = inst.phase + dir / 64;
  ph -= Math.floor(ph);
  inst.phase = ph;
  inst.laps = travel / stride - ph;
}

/** 任何一条改动后调用：把值写回正在跑的实例。
 *  · params 与 motion.p 是同一个对象引用 → 直接生效；
 *  · path 被 RigInstance 缓存在 this.path → 需要同步；
 *  · reach / ankleZ 改了要重算腿长（enter 会重置相位，可以接受）。 */
export function applyWalk(rec, changedPath) {
  if (!rec || !rec.instance) return;
  const inst = rec.instance;
  // 暂停开关不写回 props.json（它挂在 WALK_RT 上），走到这里只是把状态同步给实例
  if (changedPath === 'paused') { inst.paused = !!WALK_RT.paused; return; }
  const m = inst.motion;
  if (!m) return;
  const before = { reach: m.p.reach, ankleZ: m.p.ankleZ };
  Object.assign(m.p, rec.pr.motion.params);
  inst.path = rec.pr.motion.path;
  // 只有"腿长/踝高"改了才需要重算绑定量 —— 重算会重置相位（人会跳回起点），
  // 所以拖步幅、摆幅这些滑条时**不要**每帧重来。
  if (m.p.reach !== before.reach || m.p.ankleZ !== before.ankleZ) m.enter(inst.sk, inst);
}

/** 每帧状态：把"这一刻她到底在做什么"报出来，免得调半天没看出是哪一项在起作用 */
export function makeWalkStatus(rec) {
  if (!rec || !rec.instance) return '（没找到 npc_walk_01）';
  return () => {
    const inst = rec.instance;
    const m = inst.motion;
    const p = m ? m.p : {};
    const len = (inst.path && inst.path.length) || 0;
    const lip = m && Number.isFinite(m._hipZ) ? m._hipZ.toFixed(3) : '—';
    const st = inst.hipStat || (m && m._hipStat);
    const curve = st
      ? `骨盆曲线 bob ${(st.bob * 1000).toFixed(1)} mm　峰速 ${st.vmax.toFixed(2)} m/s　<b>峰加速度 ${st.amax.toFixed(1)} m/s²</b>（真人≈4）`
      : '';
    return [
      `状态 <b>${inst.paused ? '⏸ 暂停' : inst.state}</b>　走位 ${inst.travel.toFixed(2)} / ${len} m　相位 ${inst.phase.toFixed(2)}`,
      `速度 ${(inst.speed || 0).toFixed(2)} × ${(inst.speedScale ?? 1).toFixed(2)} m/s　淡出/等待中 fade=${inst.fade.toFixed(2)}`,
      `髋高 ${lip}　够不着 ${((inst.reachOver || 0) * 1000).toFixed(1)} mm`,
      curve,
      `步幅 ${p.stride} m　步频 ${(p.speed && p.stride ? (p.speed / p.stride * 2).toFixed(2) : '—')} 步/秒`,
    ].join('\n');
  };
}
