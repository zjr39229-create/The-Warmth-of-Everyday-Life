// 蒙皮 NPC 的**摆位台** schema（`?tune=npcplace`，别名 `?tune=auntie`）。
//
// 为什么单独开一块，而不是并进 ?tune=place：
//   静物摆位只改两个 uniform 就够；蒙皮 NPC 的位姿每帧被 RigInstance 覆盖（见 scene/npc-place.js
//   的头注释），所以它必须走另一条写回路径。两块面板的"选中 → u/v → 朝向"交互一模一样，
//   但底下的写入对象不同，混在一起只会让改的人两边都看不懂。
//
// u / v 是**场景自己的两条轴**（不是世界 x/z，场景和世界差约 45°），和 ?tune=place 同源。
import { CONFIG } from '../core/config.js';
import { makeMotionGroups, segLabel } from './motion-tune.js';

/**
 * id → 面板上的中文名。
 * 为什么要有这张表：面板顶上的下拉框以前只显示 `npc_hoodie` 这种内部 id，
 * "我现在调的到底是谁"全靠记 —— 于是出现「明明在调卫衣小伙，面板里还是阿姨那套」的误判。
 * 没登记的新人退回显示 id，不会因为漏加一行就报错。
 */
export const NPC_LABEL = {
  npc_auntie: '包子阿姨',
  npc_hoodie: '卫衣小伙',
  npc_orange_coat: '橙袄姑娘',
  npc_zhou: '灰外套小伙',
  npc_boss: '搅锅老板',
  npc_noodle_cook: '煮面阿姨',
  npc_winter_jacket: '厚袄小伙',
  npc_yellow_jacket: '黄袄姑娘',
  npc_blue_hoodie: '蓝袄小伙',
  npc_leqian_01: '乐谦',
  npc_blackblue_01: '黑蓝外套',
  npc_grandma: '奶奶',
  npc_walk_01: '走路的女孩',
  npc_sit_01: '坐着的客人',
  child_01: '孩子',
};
export const npcLabel = (id) => NPC_LABEL[id] || id || '(none)';

/**
 * 这一份 schema 的"版本"，直接从 importFresh() 拼在 URL 上的 Last-Modified 取。
 * 面板上把它打出来：一眼就能回答"浏览器跑的是不是盘上这一份"。
 * 显示「无版本」= 这个模块是走普通 import 进来的（缓存里那份），不是 importFresh 抓的新文件。
 */
export const SCHEMA_REV = (() => {
  try {
    const v = new URL(import.meta.url).searchParams.get('v');
    if (!v) return '无版本';
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) return '无版本';
    const p = (n) => String(n).padStart(2, '0');
    return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  } catch { return '无版本'; }
})();

/** 下拉框里代表"玩家自己"的那一项。和 ?tune=place 用同一个 id，不会和 props 里的物件撞。 */
export const USER_ID = '@user';
export const USER_LABEL = '用户（镜头）';

/**
 * @param {() => string[]} idsFn 场景里所有蒙皮 NPC 的 id
 * @param {object|null} motion  选中那具正在跑的动作（决定"动作"那一组）
 * @param {{isUser?: boolean}} [opts] isUser=true → 渲染"眼睛"那一套滑条（选中 USER_ID 时）
 */
export function makeNpcPlaceSchema(idsFn, motion = null, opts = {}) {
  // 面板「当前在调谁」摆第一行：换人整块重建，所以这段文字永远和下面的旋钮同源。
  const sel = (CONFIG.npcPlace && CONFIG.npcPlace.sel) || null;
  const mo = (motion && motion.name) || '（无动作）';
  const isUser = !!opts.isUser;
  const selGroup = {
    name: isUser ? '选中（用户 / NPC）' : '选中 NPC',
    items: [
      { type: 'note',
        text: isUser
          ? `当前：${USER_LABEL}　（不是 NPC —— 下面挪的是**你自己的眼睛**）\n` +
            `场景里 10 具 NPC 都还在这儿，选回任意一具就回到摆位/动作 · schema ${SCHEMA_REV}`
          : `当前：${npcLabel(sel)}（${sel || '—'}）　动作 ${mo}\n` +
            `下面所有旋钮都只作用在这具 NPC 上 · schema ${SCHEMA_REV}` },
      { type: 'select', path: 'npcPlace.sel', label: '对象',
        options: () => [USER_ID, ...idsFn()].map((id) => ({
          value: id, label: id === USER_ID ? USER_LABEL : npcLabel(id),
        })),
        hint: '换一个：u/v 归零、朝向取它当前的角度（不拖就不动），' +
              '动作那一组整套换成这个人自己的旋钮。选「用户（镜头）」= 调你自己的眼位。' },
    ],
  };

  // 选中"用户"：位置三滑条改写成 eyeShift（沿场景同样的两条轴 + 世界 UP），没有动作组
  if (isUser) {
    return {
      groups: [
        selGroup,
        {
          name: '用户（镜头）· 眼睛挪到哪',
          items: [
            { type: 'note',
              text: 'u / v / z 和 NPC 那三个滑条**同轴**：u = 沿店面前排、v = 进深、z = 沿世界 UP。\n' +
                    '挪的是眼睛的位置（不是转头）：视线方向不变，相当于人自己移动了半步。\n' +
                    '这份偏移落在 CONFIG.eyeShift 里，[复制 JSON] 会带出 eyeShift 段。' },
            { path: 'eyeShift.along', label: '沿店 u', min: -4, max: 4, step: 0.005, fmt: 3, unit: 'm',
              hint: '正 = 往原来拼桌那一侧横着挪' },
            { path: 'eyeShift.across', label: '进深 v', min: -4, max: 4, step: 0.005, fmt: 3, unit: 'm',
              hint: '正 = 往柜台 / 远离碗；负 = 往自己怀里收' },
            { path: 'eyeShift.up', label: '高度 Z', min: -2, max: 2, step: 0.005, fmt: 3, unit: 'm',
              hint: '沿**世界 UP** 抬/降（不是世界 y —— 地面有 7° 倾角）' },
          ],
        },
      ],
    };
  }

  return {
    groups: [
      selGroup,
      {
        name: '位置（沿场景两条轴，米）',
        items: [
          { type: 'note',
            text: 'u = 沿店面前排方向，v = 往柜台/远离玩家的方向（正 = 更远）。\n' +
                  '滑条是「相对基准」的增量：换人归零、不会把上一个人的位移带过来。\n' +
                  '⚠ 这里的两条轴是**桌子**的轴（桌面 yaw 44.5°）：站着的 NPC 摆位够用，' +
                  '但**走路的那几具请用 ?tune=walk** —— 它的 u/v 是走廊自己的轴（138.5°），' +
                  '两者差 86°，在这台里拖 u 等于把人往墙上推。' },
          { path: 'npcPlace.u', label: '沿店 u', min: -6, max: 6, step: 0.005, fmt: 3, unit: 'm' },
          { path: 'npcPlace.v', label: '进深 v', min: -6, max: 6, step: 0.005, fmt: 3, unit: 'm' },
          { path: 'npcPlace.z', label: '高度 Z', min: -0.6, max: 0.6, step: 0.005, fmt: 3, unit: 'm',
            hint: '沿「世界上方向」抬/降（正 = 抬高）。状态行里的「脚底离地」要调到 0 附近才是站在地上' },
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
export function makeNpcPlaceStatus(placement, probe, eyeInfo) {
  return () => {
    const id = CONFIG.npcPlace && CONFIG.npcPlace.sel;
    // 选中"用户"：报眼睛现在在哪 + 三个偏移，别让人以为自己挪了某个 NPC
    if (id === USER_ID) {
      const e = eyeInfo ? eyeInfo() : null;
      const s = CONFIG.eyeShift || {};
      const lines = [`<b>${USER_LABEL}</b>　本轮不调 NPC`];
      if (e) lines.push(`眼睛 at (${e[0].toFixed(3)}, ${e[1].toFixed(3)}, ${e[2].toFixed(3)})`);
      lines.push(`偏移 u <b>${(s.along || 0).toFixed(3)}</b> / v <b>${(s.across || 0).toFixed(3)}</b>` +
                 ` / Z <b>${(s.up || 0).toFixed(3)}</b> m`);
      lines.push('这份在 CONFIG.eyeShift（[复制 JSON] 会带出来），不写 props.json');
      return lines.join('\n');
    }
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
      // 段名跟着动作变（阿姨 wipe/idle/look、卫衣 pocket/phone、坐着的 idle/phone/gaze）：
      // 同一个变体名在不同动作里意思不同，所以把动作名一起传进去查它自己的标签表。
      lines.push(`正在演 <b>${segLabel(d.variant, i && i.motion, d.talk, d.segLabels)}</b>　${d.segT.toFixed(1)} / ${d.segDur} s`
        + (d.paused ? '　<b>⏸ 已暂停</b>（时间不动，姿势照常重算）' : ''));
      // 张望/交谈那一段的瞄准读数（这一段才是"看向谁"）
      // ⚠ 文案要分模式：talkMode=1 时她**不是**看你，是朝旁边那个人说话 ——
      //   以前这里写死"看你"，黄袄姑娘明明在跟左边的客人说话，面板却报"看你 100%"（用户 2026-11-20 问到）。
      if (typeof d.lookW === 'number' && d.aim && d.lookW > 0.01) {
        const who = d.talk ? '朝她左边说话' : '看你';
        lines.push(`${who} ${(d.lookW * 100).toFixed(0)}%　转头 ${d.aim.yaw}° / 抬 ${d.aim.pitch}°` +
          (d.talk ? '（talkMode=1：固定角，不看镜头）' : ''));
      }
      // 发呆时"望着某个人"：角度每帧算，所以把它的实时读数也摆出来（挪了那个人立刻变）。
      // 只在 idle 段显示 —— phone 段她低头看手机，这段角度虽然还在算，但和画面对不上。
      if (d.lookNpc && d.aimNpc && d.variant === 'idle') {
        lines.push(`望着 ${d.lookNpc}　转头 <b>${d.aimNpc.yaw}</b>° / 抬 <b>${d.aimNpc.pitch}</b>°`);
      }
      // 煮面阿姨（cook）才有：手落到台面之下了没有 / 胳膊够不够得着 / 镜头在她哪一侧
      if (typeof d.handZ === 'number') {
        const ok = d.handZ >= 1.18;
        lines.push(`右手离地 <b>${d.handZ.toFixed(3)}</b> m（台面 1.18）` +
          (ok ? '' : '　⚠ 低于台面，会被柜台吃掉'));
        if (d.reachOver > 0.005) lines.push(`⚠ 胳膊够不着，还差 ${d.reachOver.toFixed(2)} m（手被 IK 夹住）`);
      }
      if (typeof d.camYaw === 'number' && d.camYaw !== null) {
        lines.push(`镜头在她 <b>${d.camYaw.toFixed(0)}°</b>（正 = 右）　环视 ${d.lookYaw.toFixed(0)}°`);
      }
      // 坐着伸手的动作（奶奶）：肩到手的距离 vs 臂长 —— "够不够得着"只看这两个数。
      // 这几个字段是**通用**的（哪个 motion 报了就给哪个显示），所以不必在这里判断是谁。
      if (typeof d.armMax === 'number' && d.armMax > 0 && d.armDist > 0) {
        lines.push(`肩→手 <b>${d.armDist.toFixed(3)}</b> m / 臂长 ${d.armMax.toFixed(3)} m` +
          (d.overshoot > 0.002 ? `　⚠ 还差 ${(d.overshoot * 100).toFixed(0)} cm` : '　够得着'));
      }
      // 抚摸时的"旋钮的实测值"（大臂环绕角 / 肘相对高度）—— 调 armWrap / elbowDrop
      // 或 strokeArmWrap / strokeElbowDrop 都看这里（路上用前者、贴上背用后者）。
      if (typeof d.wrapDeg === 'number' && d.patW > 0.001) {
        lines.push(`大臂环绕 <b>${d.wrapDeg.toFixed(0)}</b>°（正 = 往身后）　`
          + `肘相对 <b>${(d.elbowDrop * 100).toFixed(0)}</b> cm（负 = 压低）`);
      }
      // 抚摸那一段的**绝对位置**：手/肘离地多高 —— 「手贴在他背上哪个高度」只看这两个数
      if (typeof d.wristUp === 'number' && d.patW > 0.001) {
        lines.push(`抚摸时手腕离地 <b>${d.wristUp.toFixed(3)}</b> m　`
          + `肘离地 <b>${d.elbowUp.toFixed(3)}</b> m（他坐着：头顶 ≈0.71 / 胸口 ≈0.51）`);
      }
      // 肘圆半径：**两根"大臂水平摆角 / 肘相对高度"旋钮的可调行程全靠它**。
      // 手臂接近伸直时这个圆缩成一个点 → 拖旋钮几乎没反应，很容易被当成"旋钮坏了/参数不够"。
      if (typeof d.elbowR === 'number' && d.patW > 0.001) {
        const r = d.elbowR;
        lines.push(`肘圆半径 <b>${(r * 100).toFixed(1)}</b> cm`
          + (r < 0.06
            ? `　⚠ 太小了：手臂基本伸直，**大臂水平摆角 / 肘相对高度 几乎没行程**`
              + `（要让它们有感觉：前倾更多、或把目标往她那边拉近，让肩→手 ≲ 0.42 m）`
            : '　（越大两根肘旋钮越好使）'));
      }
      // 两个**水平面**关节角的实测值（拖 patShoulder / patElbow 时看这两个数对目标角度）
      if (typeof d.shoulderYaw === 'number' && d.patW > 0.001) {
        lines.push(`大臂水平 <b>${d.shoulderYaw.toFixed(0)}</b>°（0 = 正前方 / + = 往她左手边）　`
          + `小臂相对大臂 <b>${d.elbowYaw.toFixed(0)}</b>°（水平面内）`
          + (d.wristGap > 0.01 ? `　⚠ 手腕离目标 ${(d.wristGap * 100).toFixed(0)} cm（关节角拧过头了）` : ''));
      }
      if (typeof d.gaze === 'number') lines.push(`环顾转头 <b>${d.gaze.toFixed(0)}</b>°（正 = 她的左手边）`);
      if (typeof d.lean === 'number' && d.variant && String(d.variant).startsWith('pat')) {
        lines.push(`前倾 <b>${d.lean.toFixed(0)}</b>°　扭头 <b>${d.head.toFixed(0)}</b>°`);
      }
    }
    return lines.join('\n');
  };
}
