// NPC 的"瞄准高度"：按人算，不写死一个数。
//
// 为什么要单开这一层（2026-11-22）：
//   交互锚点原来是"脚底之上 1.15 / 1.25 米"这样的常数，可场上这几位高矮差得太远 ——
//   骨架里 Head 的实测高度（模型空间 z，= 沿 UP 的高度）：
//       煮面阿姨 1.47 m　蓝袄小伙 1.00 m　黄袄姑娘 0.97 m　坐着的孩子 0.71 m
//   常数 1.15 落在阿姨的胸口、落在孩子**头顶上方 0.44 m**。
//   而 12° 的判定圈在孩子身上半径只有 0.41 m（他离眼睛才 1.9 m），
//   于是"盯着孩子的脸"点不亮、"盯着他头顶的天空"反而亮 —— 这就是导演说的"准心偏高"。
//   一个常数不可能同时对，所以这里从骨架里读。
//
// 变换和 main.js 里 lookTarget / proxy-shadow / uBasis 完全一致：
//   world = origin + right·x − fwd·y + UP·z（模型空间 Z 就是竖直方向）
// 因为 right ⟂ UP、fwd ⟂ UP，所以"沿 UP 的高度"恰好就是模型空间的 z，
// 不需要真的算出世界坐标（也就不需要 three，node 里能直接测）。
//
// 兜底：没有骨架（普通点云道具）、骨架还没摆姿势（首帧是单位矩阵 → z = 0）时退回常数那一套。

/** 没有骨架时的高度（脚底之上，米）——旧口径，保持不变。 */
export const NPC_FALLBACK_DY = 1.15;

/** 瞄准点：头骨根部再往上一点（≈ 脸）。0 = 正好在头骨根部（脖子根）。 */
export const NPC_AIM_ABOVE_HEAD = 0.07;
/** 台词气泡：头顶上方（和瞄准点分开算 —— 旧代码是 anchor − 0.10，换个基准就浮到脸上了）。 */
export const NPC_LABEL_ABOVE_HEAD = 0.15;

/** 合理的人头高度区间（米）。超出就是"单位没就位 / 姿势还没算"，退回常数更安全。 */
const HEAD_MIN = 0.30;
const HEAD_MAX = 2.20;

/**
 * 这具 NPC 的头骨高度（脚底/原点之上多少米，沿 UP）。
 * @param {object} rec layout 的记录（需要 rec.instance.sk）
 * @returns {?number} 拿不到返回 null
 */
export function npcHeadHeight(rec) {
  const inst = rec && rec.instance;
  const sk = inst && inst.sk;
  if (!sk || !sk.world || typeof sk.bone !== 'function') return null;
  const i = sk.bone('Head');
  if (!(i >= 0)) return null;
  const m = sk.world[i];
  const z = m && m.elements ? m.elements[14] : NaN;   // 列主序：平移的 z 在 [14]
  if (!(z > HEAD_MIN && z < HEAD_MAX)) return null;
  return z;
}

/**
 * 锚点该抬多高（沿 UP，米）。
 * 有骨架 → 头骨 + above；没有 → 原样返回 fallback（保持旧行为，不会突然把锚点搬到地上）。
 *
 * @param {object} rec
 * @param {number} [fallback] 没有骨架时用的绝对高度
 * @param {number} [above]    有骨架时在头骨之上再抬多少
 */
export function npcAimDy(rec, fallback = NPC_FALLBACK_DY, above = 0) {
  const h = npcHeadHeight(rec);
  return h == null ? fallback : h + above;
}
