// 离线包构建：把 src/main.js（含 three / GLB 加载器）打成 viewer-local.js（IIFE，双击 viewer.html 用）。
//
// 关键一步：**把 assets/k100.glb 内联成 data: URL** 写进包首。
// 为什么必须内联：file:// 页面 fetch 任何本地文件都会被 CORS 拦掉（"Cross origin requests are
// only supported for protocol schemes: http…"），旧版因此静默回退到点云机身 —— 用户看到的就是
// "手机模型后面还留着一层粒子"。内联后离线入口拿到的是同一份 GLB，真模型路径必然生效。
// 代价：viewer-local.js 从 ~0.8MB 涨到 ~4.9MB（本地文件，无网络开销）。
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';

const requireBuild = createRequire(new URL('../../act1-phone/act1-scene/package.json', import.meta.url));
const { build } = requireBuild('esbuild');
const here = fileURLToPath(new URL('../', import.meta.url));

await build({
  absWorkingDir: here, entryPoints: ['src/main.js'],
  outfile: 'viewer-local.js', bundle: true, minify: true, format: 'iife', target: 'es2020',
});

const glbPath = here + 'assets/k100.glb';
const glb = fs.readFileSync(glbPath);
const dataUrl = 'data:model/gltf-binary;base64,' + glb.toString('base64');
const outFile = here + 'viewer-local.js';
const src = fs.readFileSync(outFile, 'utf8');
fs.writeFileSync(outFile, 'window.__ACT3_GLB_DATAURL__=' + JSON.stringify(dataUrl) + ';\n' + src);
console.log(`[build-local] viewer-local.js ${(fs.statSync(outFile).size / 1048576).toFixed(2)}MB（内联 GLB ${(glb.length / 1048576).toFixed(2)}MB → base64 ${(dataUrl.length / 1048576).toFixed(2)}MB）`);
