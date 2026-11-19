// 每帧动作的**可调参数表**（`?tune=npcplace` 的"动作"那一组）。
//
// 为什么做成注册表而不是像以前那样把阿姨那七个参数写死在面板里：
//   以前面板直接读写 `CONFIG.stand`，再由 mount-tuners 推给 StandMotion —— 只服务一个人。
//   现在场上有 7 具 NPC、5 种动作（sit / walk / stir / stand / loiter），
//   再按"某人专属"来做，加到第三个人就没人看得懂了。
//   这里每个动作自己声明"我有哪些旋钮"，面板按**选中那具正在跑的动作**来渲染，
//   加新动作只要在下面加一段，面板和导出都不用改。
//
// 约定：
//   * item.path 是**相对 motion.p** 的字段名（不是 CONFIG 路径）—— 面板直接写正在跑的那个对象，
//     没有镜像、没有"改完还要推一次"的中间层；
//   * item.root 由下面的 mkGroup() 统一填成 motion.p；
//   * 序列时长用 `sequence` 声明，面板会渲染成"N 段时长"并把它们拼回 setSequence()。

/** 每个动作的旋钮表。没有登记的动作 = 面板上只显示"这个动作没有开放参数"。 */
export const MOTION_TUNE = {
  // 阿姨：擦柜台 / 发呆 / 转头看客人
  stand: {
    title: '动作：擦柜台 / 发呆 / 看客人',
    note: '擦柜台 → 站着发呆 → 转头看客人，循环。三行时长是每段秒数（0 = 跳过该段）。\n' +
          '转头方向固定朝**她的右手边**（客人那一侧），这里是角度大小。',
    sequence: ['wipe', 'idle', 'look'],
    items: [
      { path: 'lookTurn', label: '转头角度', min: 0, max: 85, step: 1, fmt: 0, unit: '°',
        hint: '太大脖子会扭断，40–55 最自然' },
      { path: 'wipeZ', label: '抹布高度', min: 0.7, max: 1.3, step: 0.005, fmt: 3, unit: 'm',
        hint: '手**离地**多高（不是相对胸口）。对齐柜台面小臂才是平的' },
      { path: 'wipeHalf', label: '抹布行程', min: 0, max: 0.35, step: 0.005, fmt: 3, unit: 'm' },
      { path: 'wipeHz', label: '抹动速度', min: 0.05, max: 0.6, step: 0.01, fmt: 2, unit: 'Hz' },
      { path: 'idleOnCounter', label: '发呆时手搭柜台', type: 'check',
        hint: '关掉 = 两只手垂在身侧；抹布会吊在膝盖高度，容易读成"凭空一撮点"' },
      { path: 'lean', label: '上身前倾', min: -5, max: 20, step: 0.5, fmt: 1, unit: '°' },
    ],
  },
  // 卫衣小伙：双手插兜 / 左手掏手机低头
  loiter: {
    title: '动作：插兜 / 掏手机',
    note: '目标点都是**相对胸腔**的偏移：前 / 下 / 外侧。\n' +
          '手"看不见"通常是：前得不够（还在衣服里面）、或者下得太低（埋进胯部）。\n' +
          '两个状态分开调 —— 右手可能得留在兜里，左手要举到胸前。',
    sequence: ['pocket', 'phone'],
    items: [
      { path: 'pocketFwd', label: '插兜·往前', min: 0, max: 0.40, step: 0.005, fmt: 3, unit: 'm',
        hint: '手离开身体多远的"前方"。卫衣袋鼠兜的前表面在 y≈−0.20 m，手腕落在 −0.16 附近最像' },
      { path: 'pocketUp', label: '插兜·往下', min: -0.60, max: 0.05, step: 0.005, fmt: 3, unit: 'm',
        hint: '相对胸腔的高度（负 = 往下）。兜口大约在 −0.28 ~ −0.31' },
      { path: 'pocketSide', label: '插兜·左右', min: -0.10, max: 0.25, step: 0.005, fmt: 3, unit: 'm',
        hint: '两只手各自离中线的距离。袋鼠兜是**一个**连通的大兜，两只手会靠得比较近' },
      { path: 'phoneFwd', label: '手机·往前', min: 0, max: 0.45, step: 0.005, fmt: 3, unit: 'm' },
      { path: 'phoneUp', label: '手机·上下', min: -0.40, max: 0.20, step: 0.005, fmt: 3, unit: 'm' },
      { path: 'phoneSide', label: '手机·左右', min: -0.10, max: 0.25, step: 0.005, fmt: 3, unit: 'm' },
      { path: 'headDown', label: '发呆·低头', min: -10, max: 30, step: 0.5, fmt: 1, unit: '°' },
      { path: 'phoneDown', label: '看手机·低头', min: 0, max: 60, step: 0.5, fmt: 1, unit: '°',
        hint: '要能看见屏幕：手机在胸口高度时 28–35° 差不多' },
      { path: 'phoneTurn', label: '看手机·偏头', min: -25, max: 25, step: 0.5, fmt: 1, unit: '°' },
      { path: 'lean', label: '上身前倾', min: -5, max: 20, step: 0.5, fmt: 1, unit: '°' },
    ],
  },
};

/** 包里给 · 只要给出这三个就够（其余字段沿用动作自己的默认值） */
export function hasMotionTune(name) {
  return !!(MOTION_TUNE[name] && MOTION_TUNE[name].items);
}

/** 把注册表里的一段拼成 tuner 的 groups（root 指向 motion.p，改动立即生效）。
 *  返回**数组**：动作参数一组，轮播时长一组；没有登记的动作返回一个说明用的 note 组。 */
export function makeMotionGroups(motion) {
  if (!motion || !motion.p) return [];
  const spec = MOTION_TUNE[motion.name];
  if (!spec) {
    return [{
      name: `动作（${motion.name || '未知'}）`,
      items: [{ type: 'note', text: `这个动作（${motion.name}）没有开放调参项。\n` +
        '要加就在 dev/motion-tune.js 的 MOTION_TUNE 里登记一段。' }],
    }];
  }
  const groups = [{
    name: spec.title,
    items: [
      ...(spec.note ? [{ type: 'note', text: spec.note }] : []),
      ...spec.items.map((it) => ({ ...it, root: motion.p })),
    ],
  }];
  // 序列时长：动作自己声明有哪几段，这里按 'seqSec0..N' 渲染，再由 applyMotionSequence() 拼回去。
  if (spec.sequence && spec.sequence.length) {
    const items = spec.sequence.map((seg, i) => ({
      path: `seqSec${i}`,
      label: `${SEG_LABEL[seg] || seg} 时长`,
      min: 0, max: 40, step: 0.5, fmt: 1, unit: 's',
      root: seqProxy(motion, spec.sequence),
    }));
    groups.push({ name: '轮播节奏', items: [
      { type: 'note', text: '每段几秒（0 = 跳过该段）。改完立刻重建轮播表，不用重启。' },
      ...items,
    ] });
  }
  return groups;
}

const SEG_LABEL = {
  wipe: '擦柜台', idle: '发呆', look: '看客人',
  pocket: '双手插兜', phone: '掏手机',
};

/** 一个只活在面板里的"序列适配器"：读/写当前 motion 的 sequence 时长。
 *  动作本身不认 seqSecN 这种字段 —— 它只认 setSequence([[name, 秒], ...])。 */
function seqProxy(motion, names) {
  if (motion.__seqProxy && motion.__seqProxy.__names === names.join(',')) return motion.__seqProxy;
  const cur = () => {
    const list = (motion.p && motion.p.sequence) || [];
    return names.map((n) => {
      const hit = list.find((s) => Array.isArray(s) && s[0] === n);
      return hit ? +hit[1] : 0;
    });
  };
  const proxy = {};
  names.forEach((n, i) => {
    Object.defineProperty(proxy, `seqSec${i}`, {
      get: () => cur()[i],
      set: (v) => {
        const arr = cur();
        arr[i] = Math.max(0, +v || 0);
        const seq = names.map((nm, j) => [nm, arr[j]]).filter(([, s]) => s > 0);
        motion.p.sequence = seq;
        if (motion.setSequence) motion.setSequence(seq);
      },
      enumerable: true,
    });
  });
  Object.defineProperty(proxy, '__names', { value: names.join(','), enumerable: false });
  motion.__seqProxy = proxy;
  return proxy;
}

/** 导出用：把当前动作名 + 它的可调参数打成一个对象（挂到导出的 JSON 上）。 */
export function motionSnapshot(motion) {
  if (!motion || !motion.p) return null;
  const spec = MOTION_TUNE[motion.name];
  const out = { name: motion.name };
  if (!spec) return out;
  for (const it of spec.items) {
    if (it.root || !it.path) continue;
    const v = motion.p[it.path];
    if (typeof v === 'number') out[it.path] = +v.toFixed(4);
    else if (typeof v === 'boolean') out[it.path] = v;
  }
  if (spec.sequence) {
    const list = motion.p.sequence || [];
    out.sequence = spec.sequence.map((n) => {
      const hit = list.find((s) => Array.isArray(s) && s[0] === n);
      return [n, hit ? +hit[1] : 0];
    });
  }
  return out;
}

/** 状态行用：把 variant 翻成中文（没有登记的就原样显示）。 */
export function segLabel(variant) {
  return SEG_LABEL[variant] || variant;
}
