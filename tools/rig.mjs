// rig.mjs — 从 glTF 里抽出"模型空间（Y-up、米、单位缩放）"的绑定姿势骨架 + 蒙皮信息
//
// 空间约定（与 three.js r170 GLTFLoader 实测一致，见 docs/41-资产管线.md §4）：
//   * glTF 里骨骼节点常带一个 0.01 的父级缩放（Mixamo / Blender 导出），
//     所以节点世界矩阵带 scale=0.01；这里把 scale 剥掉，只保留 (位置=米, 旋转=单位四元数)。
//   * 点的"绑定姿势位置" = meshWorld · Σ w_j (B_j · IBM_j) · p_raw，
//     其中 B_j 是关节节点世界矩阵（含 0.01 缩放）、IBM 是 glTF inverseBindMatrices。
//     这个值正好等于 three.js 在绑定姿势下渲染出的世界坐标（已用 GLTFLoader 实测对齐）。
//   * restPose 给的是同一空间下的**局部** TRS：R_j = R_parent_j · L_j，根骨 L = R。
//     运行时蒙皮：p' = Σ w_j (W_j · R_j⁻¹) p，W_j 为动画帧上的骨世界矩阵（同空间）。

import { M4, Q4, V3, trs } from './gltf-mini.mjs';

/** 建立 rig。返回 bones 顺序 = 所有 skin 关节的并集（保持首个 skin 顺序）。 */
export function buildRig(g) {
  const { world } = g.nodeWorldMatrices();
  // 所有 skin 的关节并集（Soldier 的 visor 有独立 skin，两关节不在 skin0 里）
  const jointSet = [];
  const seen = new Set();
  for (const s of g.json.skins || []) {
    for (const j of s.joints) {
      if (!seen.has(j)) { seen.add(j); jointSet.push(j); }
    }
  }
  if (!jointSet.length) throw new Error('no skins / joints found');

  // 单位缩放的骨世界矩阵 R_j
  const restWorld = jointSet.map((nodeIdx) => {
    const d = M4.decompose(world[nodeIdx]);
    return { nodeIdx, p: d.t, q: d.q, m: trs(d.t, d.q), nodeM: world[nodeIdx] };
  });
  const boneNodeToIndex = new Map(jointSet.map((n, i) => [n, i]));
  const parentOf = g.nodeWorldMatrices().parentOf;

  // 局部 TRS：父节点也是骨 → R_parent⁻¹R；否则（父是 Armature 之类）→ R 本身
  const restLocal = restWorld.map((rw, i) => {
    const p = parentOf[rw.nodeIdx];
    const pi = boneNodeToIndex.get(p);
    if (pi === undefined) return { p: rw.p.slice(), q: rw.q.slice(), attachedTo: g.json.nodes[p]?.name ?? null };
    const rel = M4.mul(M4.invert(restWorld[pi].m), rw.m);
    const d = M4.decompose(rel);
    return { p: d.t, q: d.q, attachedTo: g.json.nodes[p]?.name ?? null };
  });

  // 每个 skin 的关节 → rig 索引映射
  const skinMaps = (g.json.skins || []).map((s) => s.joints.map((j) => boneNodeToIndex.get(j)));

  // 网格条目
  const meshes = [];
  g.json.nodes.forEach((n, nodeIdx) => {
    if (n.mesh === undefined) return;
    const mesh = g.json.meshes[n.mesh];
    mesh.primitives.forEach((pr, primIdx) => {
      const prim = g.primitive(n.mesh, primIdx);
      const skinIdx = n.skin ?? 0;
      const skin = g.skin(skinIdx);
      const jointMap = skinMaps[skinIdx];
      meshes.push({
        nodeIdx,
        meshIdx: n.mesh,
        primIdx,
        meshWorld: world[nodeIdx],
        skinIdx,
        skin,
        jointMap,
        prim,
      });
    });
  });

  const bones = jointSet.map((ni, i) => ({
    name: g.json.nodes[ni].name || `node_${ni}`,
    nodeIdx: ni,
    restWorld: restWorld[i],
    restLocal: restLocal[i],
    parent: (() => {
      const p = parentOf[restWorld[i].nodeIdx];
      const pi = boneNodeToIndex.get(p);
      return pi === undefined ? -1 : pi;
    })(),
  }));

  return { bones, boneNames: bones.map((b) => b.name), meshes, world, parentOf };
}

/** 绑定姿势下把一个网格顶点变到模型空间（含 4 权重蒙皮并） */
export function bindVertexPoint(rig, m, pRaw) {
  const { prim } = m;
  return null;
}

/** 绑定姿势蒙皮（输入 raw 位置 + 4 组 joints/weights）
 *  p_model = Σ w (关节世界矩阵 · IBM) · p_raw   （glTF 规范：蒙皮网格节点的自身变换被忽略）
 *  实测：绑定姿势下所有关节的 (关节世界矩阵 · IBM) 是同一个常数矩阵 P（Xbot=I，Soldier=0.01·RotX(-90°)），
 *  所以这个式子等价于把 raw 坐标一次性变到"模型空间（Y-up、米）"，与 three.js / Blender 的绑定姿势一致。 */
export function skinPoint(rig, meshWorld, skin, jointMap, pRaw, joints, weights) {
  let x = 0, y = 0, z = 0;
  for (let c = 0; c < 4; c++) {
    const w = weights[c];
    if (!w) continue;
    const gj = joints[c];                 // glTF skin 内索引
    const j = jointMap[gj];               // rig 索引
    const rb = rig.bones[j];
    const mat = M4.mul(rb.restWorld.nodeM, skin.inverseBind.subarray(gj * 16, gj * 16 + 16));
    const q = M4.transformPoint(mat, pRaw);
    x += w * q[0]; y += w * q[1]; z += w * q[2];
  }
  return [x, y, z];
}

/** 同上，但只变方向（法线） */
export function skinDir(rig, meshWorld, skin, jointMap, nRaw, joints, weights) {
  let x = 0, y = 0, z = 0;
  for (let c = 0; c < 4; c++) {
    const w = weights[c];
    if (!w) continue;
    const gj = joints[c];
    const j = jointMap[gj];
    const rb = rig.bones[j];
    const mat = M4.mul(rb.restWorld.nodeM, skin.inverseBind.subarray(gj * 16, gj * 16 + 16));
    const q = M4.transformDir(mat, nRaw);
    x += w * q[0]; y += w * q[1]; z += w * q[2];
  }
  return V3.norm([x, y, z]);
}

/** 绑定姿势下全部顶点的模型空间包围盒（Y-up 米） */
export function bindBBox(rig) {
  const mn = [Infinity, Infinity, Infinity];
  const mx = [-Infinity, -Infinity, -Infinity];
  for (const m of rig.meshes) {
    const p = m.prim;
    for (let i = 0; i < p.count; i++) {
      const q = skinPoint(
        rig, m.meshWorld, m.skin, m.jointMap,
        [p.position[i * 3], p.position[i * 3 + 1], p.position[i * 3 + 2]],
        [p.joints[i * 4], p.joints[i * 4 + 1], p.joints[i * 4 + 2], p.joints[i * 4 + 3]],
        [p.weights[i * 4], p.weights[i * 4 + 1], p.weights[i * 4 + 2], p.weights[i * 4 + 3]],
      );
      for (let c = 0; c < 3; c++) { if (q[c] < mn[c]) mn[c] = q[c]; if (q[c] > mx[c]) mx[c] = q[c]; }
    }
  }
  return { min: mn, max: mx, size: [mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]] };
}

/** 脚趾 → 脚掌的水平方向，用来判定角色朝向（Mixamo 脚趾在脚掌前方） */
export function forwardHint(rig) {
  const find = (re) => rig.bones.find((b) => re.test(b.name));
  const pairs = [
    [/LeftToe_End|LeftToeBase/, /LeftFoot/],
    [/RightToe_End|RightToeBase/, /RightFoot/],
  ];
  let acc = [0, 0, 0];
  for (const [a, b] of pairs) {
    const A = find(a), B = find(b);
    if (!A || !B) continue;
    const d = V3.sub(A.restWorld.p, B.restWorld.p);
    d[1] = 0;
    const l = V3.len(d);
    if (l > 1e-6) acc = V3.add(acc, V3.scale(d, 1 / l));
  }
  return V3.norm(acc);
}

/** 骨骼局部 TRS 表 → MANIFEST.restPose 形状 */
export function restPoseObject(rig) {
  const out = {};
  for (const b of rig.bones) {
    out[b.name] = {
      p: round(b.restLocal.p, 6),
      q: round(b.restLocal.q, 7),
    };
  }
  return out;
}

export function round(arr, digits) {
  const f = 10 ** digits;
  return arr.map((v) => Math.round(v * f) / f);
}

/** 绑定姿势常数矩阵 P = 关节世界矩阵 · IBM（实测所有关节一致）。返回 {matrix, maxDeviation} */
export function bindTransform(rig) {
  const mats = [];
  for (const m of rig.meshes) {
    for (let j = 0; j < m.jointMap.length; j++) {
      const gj = j;
      const rb = rig.bones[m.jointMap[gj]];
      mats.push(M4.mul(rb.restWorld.nodeM, m.skin.inverseBind.subarray(gj * 16, gj * 16 + 16)));
    }
  }
  if (!mats.length) return { matrix: M4.identity(), maxDeviation: 0 };
  const ref = mats[0];
  let maxDev = 0;
  for (const m of mats) for (let k = 0; k < 16; k++) maxDev = Math.max(maxDev, Math.abs(m[k] - ref[k]));
  return { matrix: ref, maxDeviation: maxDev };
}

/** 用 restPose（局部 TRS）做 FK，与绑定时解出的骨世界矩阵比较；同时校验父骨链。 */
export function verifyRestPoseFK(rig) {
  const order = [];
  const vis = new Set();
  const add = (i) => {
    if (vis.has(i)) return;
    const p = rig.bones[i].parent;
    if (p >= 0) add(p);
    vis.add(i); order.push(i);
  };
  rig.bones.forEach((_, i) => add(i));
  const world = new Array(rig.bones.length);
  let maxErr = 0;
  for (const i of order) {
    const b = rig.bones[i];
    const local = trs(b.restLocal.p, b.restLocal.q);
    const m = b.parent >= 0 ? M4.mul(world[b.parent], local) : local;
    world[i] = m;
    for (let k = 0; k < 16; k++) maxErr = Math.max(maxErr, Math.abs(m[k] - b.restWorld.m[k]));
  }
  return { world, maxErr };
}
