// CMU 片段包加载器（tools/retarget_cmu_act2.py 的产物）。
//
// 格式（act2-clips/1）：
//   data/clips/index.json   { format, fps, boneNames[22], legLenSrc, clips:[...] }
//   <name>.q.f32     nFrames × 22 × 4  float32：**相对各自 rest 的模型空间旋转增量**
//   <name>.hips.f32  nFrames × 3 float32：髋位移，**按腿长归一化**（1.0 = 一条腿长）
//
// 为什么存"增量"而不是局部四元数：act2 里 20 骨（npc_walk_01 那类）和 22 骨（多 Toe.L/R）
// 两套骨架并存，而且每具 rig.json 的 rest roll 都不同。存增量的话
//     运行时 w_target = Δ · w_rest_target  →  再按父链反解局部
// 一套数据就能服务所有骨架（见 rig/motions/gait.js）。
//
// 加载时机：main.js 的 boot 里 `await loadGaitPack()`，早于 layout 建人。
// 没加载到也不算错 —— gait.js 会退回 rest 姿势（不动），不会把整幕搞崩。

const state = { pack: null, promise: null, error: null };

/** 只读的包对象；没加载好时返回 null（调用方必须判空）。 */
export function gaitPack() { return state.pack; }
export function gaitError() { return state.error; }

export async function loadGaitPack(url = './data/clips/index.json') {
  if (state.pack) return state.pack;
  if (state.promise) return state.promise;
  const dir = url.replace(/[^/]*$/, '');
  state.promise = (async () => {
    const idx = await (await fetch(url, { cache: 'no-cache' })).json();
    const clipList = idx.clips || [];
    const clips = {};
    await Promise.all(clipList.map(async (c) => {
      const [qb, hb, db] = await Promise.all([
        fetch(dir + c.q, { cache: 'no-cache' }).then((r) => r.arrayBuffer()),
        fetch(dir + c.hips, { cache: 'no-cache' }).then((r) => r.arrayBuffer()),
        c.dir ? fetch(dir + c.dir, { cache: 'no-cache' }).then((r) => r.arrayBuffer()).catch(() => null) : null,
      ]);
      clips[c.name] = { ...c, q: new Float32Array(qb), hips: new Float32Array(hb), dir: db ? new Float32Array(db) : null };
    }));
    state.pack = { ...idx, clips };
    if (typeof window !== 'undefined') window.__gaitPack = state.pack;   // 调参台/探针用
    const bad = clipList.filter((c) => !clips[c.name]).length;
    if (bad) console.warn(`[gait] ${bad} 条片段没读进来`);
    console.log(`[gait] 片段库 ${Object.keys(clips).length} 条 / ${idx.boneNames.length} 骨 / ${idx.fps} fps`);
    return state.pack;
  })().catch((e) => {
    state.error = e;
    console.warn('[gait] 片段库加载失败，走路 NPC 会停在 rest 姿势：', e);
    state.promise = null;
    return null;
  });
  return state.promise;
}

/** 按名字挑片段；名字不认识就退回"自然速度最接近 speed 的那条走类片段"。 */
export function pickClip(pack, name, speed = 0.74) {
  if (!pack) return null;
  if (name && pack.clips[name]) return pack.clips[name];
  const all = Object.values(pack.clips).filter((c) => /walk/.test(c.name));
  if (!all.length) return Object.values(pack.clips)[0] || null;
  let best = all[0], bd = Infinity;
  for (const c of all) {
    const d = Math.abs((c.naturalSpeed || 0) - speed);
    if (d < bd) { bd = d; best = c; }
  }
  return best;
}
