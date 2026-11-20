#!/usr/bin/env node
// probe_scout.mjs — 调研用「下载源可达性/体积」实测器
// 用法: node --use-system-ca tools/probe_scout.mjs [--md out/probe-scout.md] [--json out/probe-scout.json]
// 注意: 本机对 huggingface.co 的证书链在 undici 默认校验下会报 UNABLE_TO_VERIFY_LEAF_SIGNATURE（缺中间证书），
//       加 --use-system-ca 即恢复；PowerShell / 浏览器不受影响。不是"被墙"。
// 只发 HEAD（个别站点不支持 HEAD 时退回 GET Range: bytes=0-0），不下载正文。
// 目的：让 docs/42-数据源与许可.md 里的每个数字都可以被复跑验证。

import fs from 'node:fs';
import path from 'node:path';

const TIMEOUT_MS = Number(process.env.PROBE_TIMEOUT_MS || 25000);

/** 每行: [族, 名称, url, 备注] —— 族用于分组，备注写"要它什么" */
const TARGETS = [
  // ---------- I. 动作数据 ----------
  ['I', 'CMU — ASF 骨架 (subj 91)', 'http://mocap.cs.cmu.edu/subjects/91/91.asf', 'CMU 官方原始格式：骨架定义'],
  ['I', 'CMU — AMC 动作 (subj 91, walk straight)', 'http://mocap.cs.cmu.edu/subjects/91/91_02.amc', 'CMU 官方原始格式：逐帧欧拉角'],
  ['I', 'CMU — C3D 光学标记 (subj 91)', 'http://mocap.cs.cmu.edu/subjects/91/91_02.c3d', '原始 c3d，可自行重解'],
  ['I', 'CMU — 数据库首页', 'http://mocap.cs.cmu.edu/', '许可条款与检索入口'],
  ['I', '100STYLE — Zenodo 原始 BVH 包', 'https://zenodo.org/records/8127870/files/100STYLE.zip?download=1', '原始 100STYLE，CC BY 4.0'],
  ['I', '100STYLE — 重定向到 Geno 骨架 BVH (orangeduck)', 'https://theorangeduck.com/media/uploads/Geno/100style-retarget/bvh.zip', '统一骨架，省一次重定向；CC BY 4.0'],
  ['I', 'LAFAN1 — 重定向 Geno BVH (orangeduck)', 'https://theorangeduck.com/media/uploads/Geno/lafan1-resolved/bvh.zip', '质量最好但有 NC 限制'],
  ['I', 'LAFAN1 — Ubisoft 官方 zip (Git LFS)', 'https://cdn.jsdelivr.net/gh/ubisoft/ubisoft-laforge-animation-dataset@master/lafan1/lafan1.zip', '预期的坑：jsdelivr 只给 LFS 指针'],
  ['I', 'LAFAN1 — HF 镜像 单个 BVH', 'https://huggingface.co/datasets/johnny095212/lafan1/resolve/main/walk1_subject1.bvh', '绕开 LFS 的可用通道'],
  ['I', 'CMU — HF 镜像 (glTF/parquet)', 'https://huggingface.co/datasets/codepawl/cmu-mocap-glb/resolve/main/README.md', 'CMU 的 glTF 转档'],
  ['I', 'Motorica Dance 重定向 BVH', 'https://theorangeduck.com/media/uploads/Geno/motorica-retarget/bvh.zip', 'NC，仅作对照'],
  ['I', 'ZeroEGGS 重定向 BVH', 'https://theorangeduck.com/media/uploads/Geno/zeroeggs-retarget/bvh.zip', 'NC，仅作对照'],
  ['I', 'Cranberry 数据集 (AI4AnimationPy)', 'https://starke-consult.de/AI4Animation/SIGGRAPH_2024/Cranberry_Dataset.zip', 'SIGGRAPH24 配套角色+动作'],

  // ---------- 代码 / 论文实现（GitHub 被墙，走 jsdelivr 代理） ----------
  ['C', 'ai4anim-webgpu README', 'https://cdn.jsdelivr.net/gh/sweriko/ai4anim-webgpu@main/README.md', '浏览器内神经运动匹配（F 族唯一实现）'],
  ['C', 'ai4anim-webgpu 模型 biped.bin', 'https://cdn.jsdelivr.net/gh/sweriko/ai4anim-webgpu@main/public/biped.bin', '实测模型体积（决定 iGPU 可行性）'],
  ['F', 'onnxruntime-web (npm)', 'https://registry.npmjs.org/onnxruntime-web', '浏览器推理兜底方案'],
  ['F', '@pixiv/three-vrm (npm)', 'https://registry.npmjs.org/@pixiv/three-vrm', 'VRM 角色/骨骼'],
  ['C', 'AI4AnimationPy README (CC BY-NC)', 'https://cdn.jsdelivr.net/gh/facebookresearch/ai4animationpy@main/README.md', '数据集索引 + 许可'],
  ['H', 'GVHMR README', 'https://cdn.jsdelivr.net/gh/zju3dv/GVHMR@main/README.md', '单目动捕重建，造数据'],
  ['H', 'GVHMR INSTALL (CUDA 依赖)', 'https://cdn.jsdelivr.net/gh/zju3dv/GVHMR@main/docs/INSTALL.md', '看它对 GPU/权重的要求'],
  ['H', 'WHAM README', 'https://cdn.jsdelivr.net/gh/yohanshin/WHAM@main/README.md', '同上，含 Colab demo'],
  ['H', 'GVHMR HF Space', 'https://huggingface.co/spaces/LittleFrog/GVHMR', '无本地 GPU 时的云端推理通道'],
  ['E', 'MoMask (CVPR24) README', 'https://cdn.jsdelivr.net/gh/EricGuo5513/momask-codes@main/README.md', 'text-to-motion 速度与许可'],
  ['E', 'MDM README', 'https://cdn.jsdelivr.net/gh/GuyTevet/motion-diffusion-model@main/README.md', 'diffusion 系代表'],
  ['G', 'PHC README', 'https://cdn.jsdelivr.net/gh/ZhengyiLuo/PHC@master/README.md', '物理 RL 可交付性'],
  ['G', 'DeepMimic README', 'https://cdn.jsdelivr.net/gh/xbpeng/DeepMimic@master/README.md', '物理 RL 开山作'],
  ['I', 'Quaternius CC0 角色包', 'https://quaternius.com/packs/ultimatemodularcharacters.html', 'CC0 低模角色'],
  ['I', 'VRoid Hub (VRM)', 'https://hub.vroid.com/', 'VRM 角色库，注意 UA 403'],
  ['I', 'SMPL 官网（注册墙）', 'https://smpl.is.tue.mpg.de/', 'SMPL 模型许可（非商用）'],
  ['I', 'AMASS 官网（注册墙）', 'https://amass.is.tue.mpg.de/', 'SMPL 系动作库'],
  ['I', 'Google Drive（权重分发）', 'https://drive.google.com/', 'GVHMR/WHAM 权重实际所在地'],
  ['J', 'ActorCore (Reallusion)', 'https://actorcore.reallusion.com/', '商用动画库/SDK 路线'],
  ['J', 'Cascadeur', 'https://www.cascadeur.com/', '物理辅助关键帧'],
  ['J', 'Plask（浏览器单目动捕）', 'https://plask.ai/', '造数据的 SaaS 路线'],
  ['J', 'Move.ai', 'https://www.move.ai/', '多机位无标记动捕'],
  ['J', 'DeepMotion', 'https://www.deepmotion.com/', 'SaaS 动捕'],
  ['J', 'Mixamo', 'https://www.mixamo.com/', '大陆账号不可用（页面 200 不代表能用）'],
  ['-', 'github.com（对照）', 'https://github.com/', '已知被墙，502'],
  ['-', 'raw.githubusercontent.com（对照）', 'https://raw.githubusercontent.com/mrdoob/three.js/dev/README.md', '已知被墙'],
  ['-', 'gitee.com（对照）', 'https://gitee.com/', '国内 GitHub 镜像候选'],
];

const fmtBytes = (n) => {
  if (n == null) return '?';
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
};

async function probe(url) {
  const t0 = Date.now();
  const mk = (extra) => ({ url, ms: Date.now() - t0, ...extra });
  // HEAD 先行
  for (const method of ['HEAD', 'GET']) {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(url, {
        method,
        redirect: 'follow',
        signal: ac.signal,
        headers: method === 'GET'
          ? { Range: 'bytes=0-0', 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }
          : { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
      });
      const lenHdr = res.headers.get('content-length');
      const cr = res.headers.get('content-range');
      let bytes = lenHdr ? Number(lenHdr) : null;
      if (cr) { const m = /\/(\d+)$/.exec(cr); if (m) bytes = Number(m[1]); }
      // 关掉 body，避免真下文件
      try { await res.body?.cancel(); } catch {}
      clearTimeout(timer);
      return mk({ status: res.status, bytes, method, note: res.headers.get('content-type') || '' });
    } catch (e) {
      clearTimeout(timer);
      if (method === 'GET') return mk({ status: 'ERR', bytes: null, method, note: String(e.message || e).slice(0, 80) });
    }
  }
  return mk({ status: 'ERR', bytes: null, method: '-', note: 'unreachable' });
}

const args = process.argv.slice(2);
const argOf = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };

const results = [];
for (const [family, name, url, why] of TARGETS) {
  const r = await probe(url);
  const v = r.status === 200 ? '✅' : r.status === 'ERR' ? '❌' : `⚠️ ${r.status}`;
  const line = `${family}\t${name}\t${r.status}\t${fmtBytes(r.bytes)}\t${r.ms}ms\t${why}`;
  console.log(`${v.padEnd(6)} ${String(r.status).padEnd(5)} ${fmtBytes(r.bytes).padEnd(10)} ${name}  <- ${url}`);
  results.push({ family, name, url, why, ...r, sizeHuman: fmtBytes(r.bytes) });
}

// 落 markdown
const md = [
  '# 下载源实测结果（probe_scout.mjs 自动生成）',
  '',
  `> 运行：\`node tools/probe_scout.mjs\`；时间：${new Date().toISOString()}；方法：HEAD（不支持则 GET + Range 0-0）`,
  '> 只测「能不能拿到」与「多大」，**没有下载正文**。',
  '',
  '| 族 | 源 | HTTP | 体积 | 耗时 | 用途 | URL |',
  '|---|---|---|---|---|---|---|',
  ...results.map((r) => `| ${r.family} | ${r.name} | ${r.status} | ${r.sizeHuman} | ${r.ms}ms | ${r.why} | ${r.url} |`),
  '',
  '## 统计',
  '',
  `- 成功（200）：${results.filter((r) => r.status === 200).length} / ${results.length}`,
  `- 明确失败：${results.filter((r) => r.status !== 200).map((r) => r.name).join('、') || '无'}`,
  '',
].join('\n');

const mdOut = argOf('--md');
if (mdOut) { fs.mkdirSync(path.dirname(mdOut), { recursive: true }); fs.writeFileSync(mdOut, md); console.log(`\n[md] ${mdOut}`); }
const jsonOut = argOf('--json');
if (jsonOut) { fs.mkdirSync(path.dirname(jsonOut), { recursive: true }); fs.writeFileSync(jsonOut, JSON.stringify(results, null, 2)); }
