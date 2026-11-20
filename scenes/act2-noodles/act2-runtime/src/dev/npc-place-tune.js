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
  npc_boss: '搅锅老板',
  npc_noodle_cook: '煮面阿姨',
  npc_winter_jacket: '厚袄小伙',
  npc_yellow_jacket: '黄袄姑娘',
  npc_walk_01: '走路的女孩',
  npc_phone_01: '玩手机的客人',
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

export function makeNpcPlaceSchema(idsFn, motion = null) {
  // 面板「当前在调谁」摆第一行：换人整块重建，所以这段文字永远和下面的旋钮同源。
  const sel = (CONFIG.npcPlace && CONFIG.npcPlace.sel) || null;
  const mo = (motion && motion.name) || '（无动作）';
  return {
    groups: [
      {
        name: '选中 NPC',
        items: [
          { type: 'note',
            text: `当前：${npcLabel(sel)}（${sel || '—'}）　动作 ${mo}\n` +
                  `下面所有旋钮都只作用在这具 NPC 上 · schema ${SCHEMA_REV}` },
          { type: 'select', path: 'npcPlace.sel', label: 'NPC',
            options: () => idsFn().map((id) => ({ value: id, label: npcLabel(id) })),
            hint: '换一个：u/v 归零、朝向取它当前的角度（不拖就不动），' +
                  '动作那一组整套换成这个人自己的旋钮。' },
        ],
      },
      {
        name: '位置（沿场景两条轴，米）',
        items: [
          { type: 'note',
            text: 'u = 沿店面前排方向，v = 往柜台/远离玩家的方向（正 = 更远）。\n' +
                  '滑条是「相对基准」的增量：换人归零、不会把上一个人的位移带过来。' },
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
      // 段名跟着动作变（阿姨 wipe/idle/look、卫衣 pocket/phone、坐着的 idle/phone/gaze）：
      // 同一个变体名在不同动作里意思不同，所以把动作名一起传进去查它自己的标签表。
      lines.push(`正在演 <b>${segLabel(d.variant, i && i.motion)}</b>　${d.segT.toFixed(1)} / ${d.segDur} s`);
      // 坐姿那位额外报「看镜头」的角度与权重 —— 这是唯一"算出来"的量，最需要眼见为实
      if (typeof d.lookW === 'number' && d.aim) {
        lines.push(`看你 ${(d.lookW * 100).toFixed(0)}%　转头 ${d.aim.yaw}° / 抬 ${d.aim.pitch}°`);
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
    }
    return lines.join('\n');
  };
}
