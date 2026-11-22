// 外部动作库（CMU/100STYLE 重定向产物）的加载器。
//
// 格式 v1（二进制 + 索引，避免几 MB 的 JSON）：
//   <base>/index.json
//   { "format":"walklab-clips/1", "targetCharacter":"xbot", "fps":30,
//     "boneNames":["mixamorig:Hips", ...],          // 序列 = 每帧 q 的分组顺序
//     "clips":[ { "name":"cmu_walk_2_01", "source":"CMU 2_01 (walk)",
//                 "speed":1.20, "loop":true, "nFrames":64,
//                 "q":"cmu_walk_2_01.q.f32", "hips":"cmu_walk_2_01.hips.f32" } ] }
//   <clip>.q.f32      : nFrames × nBones × 4 个 float32（局部四元数 x,y,z,w）
//   <clip>.hips.f32   : nFrames × 3 个 float32（根骨局部平移，米）
//
// 约定：**必须和目标角色同一套局部取向**（即和 glTF clip 同源），这样脚锁/IK/指标不用改。
import * as THREE from 'three';
import { Pose, fk } from './mathpose.js';

export async function loadClipPack(base, info, char, opts = {}) {
  // R9 内嵌资产：base 可以是 { index, files }（files: 文件名 → base64 字符串）
  let idx, getBuf;
  if (base && typeof base === 'object' && base.index) {
    idx = base.index;
    const files = base.files || {};
    getBuf = async (name) => {
      const str = files[name];
      if (!str) throw new Error('missing embedded clip file ' + name);
      const bin = atob(str);
      const u8 = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      return u8.buffer;
    };
  } else {
    idx = await (await fetch(`${base}/index.json`, { cache: 'no-store' })).json();
    getBuf = (name) => fetch(`${base}/${name}`, { cache: 'no-store' }).then((r) => r.arrayBuffer());
  }
  if (idx.format && idx.format !== 'walklab-clips/1') console.warn('未知 clip 包格式', idx.format);
  const names = idx.boneNames || [];
  // 骨名 → 目标骨架索引（允许包里有目标没有的骨，跳过即可）
  const map = names.map((n) => info.index[String(n).toLowerCase().replace(/^mixamorig[:_]?/, '').replace(/[:_\s]/g, '')] ?? -1);
  const hit = map.filter((i) => i >= 0).length;
  if (hit < names.length * 0.6) throw new Error(`clip 包骨架不匹配：${hit}/${names.length} 命中`);
  const fps = idx.fps || 30;
  const out = {};
  for (const c of idx.clips || []) {
    const [qb, hb] = await Promise.all([getBuf(c.q), getBuf(c.hips)]);
    const q = new Float32Array(qb);
    const h = new Float32Array(hb);
    const nF = c.nFrames || Math.floor(h.length / 3);
    const frames = [];
    const world = { pos: null, quat: null, mat: null };
    for (let f = 0; f < nF; f++) {
      const pose = new Pose(info);
      // 先全部回 rest，再覆盖包里有的骨
      for (let i = 0; i < names.length; i++) {
        const ti = map[i];
        if (ti < 0) continue;
        const o = (f * names.length + i) * 4;
        pose.q[ti * 4] = q[o]; pose.q[ti * 4 + 1] = q[o + 1];
        pose.q[ti * 4 + 2] = q[o + 2]; pose.q[ti * 4 + 3] = q[o + 3];
      }
      const hp = pose.hipsIndex;
      pose.hipsPos.set(h[f * 3] + info.restPos[hp].x * 0, h[f * 3 + 1], h[f * 3 + 2]);
      frames.push(pose);
      fk(info, pose, world);
      pose.worldPos = world.pos.map((v) => v.clone());
      pose.worldQuat = world.quat.map((qq) => qq.clone());
    }
    out[c.name] = {
      name: c.name, fps, duration: Math.max(1 / fps, (nF - 1) / fps),
      frames, source: c.source || '', speedHint: c.speed ?? null,
      loop: c.loop !== false, fromPack: base,
    };
    if (opts.onProgress) opts.onProgress(c.name, frames.length);
  }
  return out;
}

/** 把当前 char.db 里的 clip 导出成同样的二进制格式（自检用：导出→重新载入→比对） */
export function exportClipPack(char, info) {
  const bones = info.bones.map((b) => b.name);
  const clips = [];
  const files = {};
  for (const name of char.db.order) {
    const c = char.db.clips[name];
    const nF = c.frames.length;
    const q = new Float32Array(nF * info.n * 4);
    const h = new Float32Array(nF * 3);
    for (let f = 0; f < nF; f++) {
      const p = c.frames[f];
      q.set(p.q.subarray(0, info.n * 4), f * info.n * 4);
      h[f * 3] = p.hipsPos.x; h[f * 3 + 1] = p.hipsPos.y; h[f * 3 + 2] = p.hipsPos.z;
    }
    clips.push({ name, source: 'glTF', speed: c.naturalSpeed ?? null, loop: true, nFrames: nF, q: `${name}.q.f32`, hips: `${name}.hips.f32` });
    files[`${name}.q.f32`] = q;
    files[`${name}.hips.f32`] = h;
  }
  return { index: { format: 'walklab-clips/1', targetCharacter: char.entry.id, fps: 30, boneNames: bones, clips }, files };
}
