// 解析 glb 的 JSON chunk，列出 animations / skins / 骨骼名 / mesh 数，生成最小 MANIFEST。
//   node tools/glb_info.mjs <glb> [--manifest out.json] [--out assets/leadtest]
import fs from 'node:fs';
import path from 'node:path';

function readGlb(file) {
  const buf = fs.readFileSync(file);
  if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error('not glb');
  const len = buf.readUInt32LE(8);
  let off = 12, json = null, bin = null;
  while (off < len) {
    const clen = buf.readUInt32LE(off), ctype = buf.readUInt32LE(off + 4);
    const data = buf.subarray(off + 8, off + 8 + clen);
    if (ctype === 0x4e4f534a) json = JSON.parse(data.toString('utf8'));
    else if (ctype === 0x004e4942) bin = data;
    off += 8 + clen + ((4 - (clen % 4)) % 4);
  }
  return { json, bin, size: buf.length };
}

const file = process.argv[2];
const args = process.argv.slice(3);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const g = readGlb(file);
const j = g.json;
const out = {
  file: path.basename(file), sizeKB: Math.round(g.size / 1024),
  meshes: (j.meshes || []).length,
  nodes: (j.nodes || []).length,
  skins: (j.skins || []).map((s) => ({ joints: s.joints.length, skeleton: s.skeleton })),
  animations: (j.animations || []).map((a) => {
    // 时长：取 sampler input accessor 的 max
    let dur = 0;
    for (const s of a.samplers) {
      const acc = j.accessors[s.input];
      if (acc && acc.max && acc.max[0] > dur) dur = acc.max[0];
    }
    return { name: a.name, duration: +dur.toFixed(3), channels: a.channels.length };
  }),
};
// 骨骼名（skin[0].joints → nodes.name）
if (j.skins && j.skins[0]) {
  out.bones = j.skins[0].joints.map((i) => j.nodes[i].name);
}
// 顶点数
let verts = 0;
for (const m of j.meshes || []) for (const p of m.primitives || []) {
  const acc = j.accessors[p.attributes.POSITION]; if (acc) verts += acc.count;
}
out.vertices = verts;
// 近似身高：取第一个 mesh 的 POSITION accessor min/max 的 y 跨度（node 变换忽略，够用）
const posAccs = new Set();
for (const m of j.meshes || []) for (const p of m.primitives || []) posAccs.add(p.attributes.POSITION);
let ymin = Infinity, ymax = -Infinity;
for (const i of posAccs) {
  const a = j.accessors[i];
  if (a.min && a.max) { ymin = Math.min(ymin, a.min[1]); ymax = Math.max(ymax, a.max[1]); }
}
out.heightApprox = Number.isFinite(ymin) ? +(ymax - ymin).toFixed(2) : null;

console.log(JSON.stringify(out, null, 2));

const manOut = opt('manifest');
if (manOut) {
  const id = path.basename(file, '.glb').toLowerCase();
  const manifest = {
    characters: [{
      id, glb: `characters/${path.basename(file)}`, height: out.heightApprox || 1.8,
      up: 'Y', forward: '-Z',
      bones: out.bones || [],
      clips: out.animations.map((a) => ({ name: a.name, duration: a.duration, fps: 30, loop: true })),
      points: null, pointMeta: null,
    }],
  };
  fs.mkdirSync(path.dirname(manOut), { recursive: true });
  fs.writeFileSync(manOut, JSON.stringify(manifest, null, 2));
  console.log('written', manOut);
}
