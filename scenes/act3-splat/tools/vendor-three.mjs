// 把 three 的**运行时**依赖 vendor 进第三幕：scenes/act3-splat/vendor/three/。
//
// 为什么不再跨目录 import act1 的 node_modules：
//   第三幕可以被"仓库根"或"act3-splat 根"两种静态服务器根打开。旧写法
//   `../../../act1-phone/act1-scene/node_modules/three/...` 只有在仓库根作根时才解析得到；
//   server 根是 act3-splat 时请求 /act1-phone/... → 404 → phone3d.js 动态 import 失败 →
//   整页 fail-loud。vendor 之后两条路都只请求本目录内的文件。
//
// 布局与**第二幕已有的 vendor 完全一致**（scenes/act2-noodles/act2-runtime/vendor/three）：
// 保留上游 `loaders/`、`utils/` 目录，只把裸说明符改成相对路径。
//   vendor/three/three.module.js          ← node_modules/three/build/three.module.js
//   vendor/three/three.core.js            ← node_modules/three/build/three.core.js（three.module.js 的 import 目标）
//   vendor/three/loaders/GLTFLoader.js    ← examples/jsm/loaders/GLTFLoader.js
//   vendor/three/utils/BufferGeometryUtils.js ← examples/jsm/utils/BufferGeometryUtils.js（GLTFLoader 依赖）
//   vendor/three/utils/SkeletonUtils.js   ← examples/jsm/utils/SkeletonUtils.js（GLTFLoader 依赖）
//
// 改写规则（只动 import 说明符，不动任何逻辑）：
//   from 'three' → from '../three.module.js'  （loaders/ 与 utils/ 都在 vendor/three 下一层）
//   addons 之间原本就是 '../utils/X.js' 的相对写法，随目录结构一起保留，不用改。
//
// 与第二幕唯一的差别：第二幕靠 html 里的 importmap 解析裸 'three'，第三幕**不用 importmap**
// （相对路径 → 仓库根 / act3-splat 根两种静态服务器根都能解析，esbuild 也直接吃）。

// 用法：node tools/vendor-three.mjs [--check]
//   --check 只校验 vendor 内的文件与改写结果，不写盘（CI/门禁用）。
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('../', import.meta.url));
const destDir = path.join(here, 'vendor/three');
const act1Pkg = path.join(here, '../act1-phone/act1-scene/package.json');
const srcDir = path.join(path.dirname(act1Pkg), 'node_modules/three');

const FILES = [
  ['build/three.module.js', 'three.module.js', false],
  ['build/three.core.js', 'three.core.js', false],
  ['examples/jsm/loaders/GLTFLoader.js', 'loaders/GLTFLoader.js', true],
  ['examples/jsm/utils/BufferGeometryUtils.js', 'utils/BufferGeometryUtils.js', true],
  ['examples/jsm/utils/SkeletonUtils.js', 'utils/SkeletonUtils.js', true],
];

const REWRITE = [
  [/from 'three'/g, "from '../three.module.js'"],
  [/from "three"/g, 'from "../three.module.js"'],
];

const check = process.argv.includes('--check');
if (!fs.existsSync(srcDir)) {
  console.error(`[vendor-three] 找不到源 three：${srcDir}`);
  process.exit(1);
}
const version = JSON.parse(fs.readFileSync(path.join(srcDir, 'package.json'), 'utf8')).version;
fs.mkdirSync(destDir, { recursive: true });

let failed = false;
for (const [from, to, rewrite] of FILES) {
  const src = path.join(srcDir, from);
  let text = fs.readFileSync(src, 'utf8');
  if (rewrite) for (const [re, rep] of REWRITE) text = text.replace(re, rep);
  // vendor 目录里不允许再有裸说明符：只看**真正的 import/export 语句行**（JSDoc 里的
  // `@three_import … from 'three/addons/…'` 只是文档示例，不算依赖）。
  const bare = text
    .split(/\r?\n/)
    .filter((line) => /^\s*(?:import|export|\})\s.*\bfrom\s+['"]/.test(line))
    .map((line) => /from\s+['"]([^'"]+)['"]/.exec(line)?.[1])
    .filter((s) => s && !s.startsWith('.') && !s.startsWith('/'));
  if (bare.length) {
    console.error(`[vendor-three] ${to} 仍有裸说明符：${[...new Set(bare)].join(', ')}`);
    failed = true;
    continue;
  }
  const out = path.join(destDir, to);
  if (check) {
    const same = fs.existsSync(out) && fs.readFileSync(out, 'utf8') === text;
    console.log(`[vendor-three] ${same ? 'ok  ' : 'DIFF'} ${to}`);
    if (!same) failed = true;
  } else {
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, text);
    console.log(`[vendor-three] wrote ${to} (${(text.length / 1024).toFixed(0)}KB)`);
  }
}
// LICENSE 一起带上（MIT，分发要求保留版权声明）
const license = fs.readFileSync(path.join(srcDir, 'LICENSE'), 'utf8');
if (check) {
  if (!fs.existsSync(path.join(destDir, 'LICENSE'))) { console.error('[vendor-three] LICENSE 缺失'); failed = true; }
} else {
  fs.writeFileSync(path.join(destDir, 'LICENSE'), license);
}
if (!check) {
  fs.writeFileSync(path.join(destDir, 'VENDOR.md'), [
    '# three（vendored）',
    '',
    `来源：\`scenes/act1-phone/act1-scene/node_modules/three@${version}\`（MIT）。`,
    '',
    '本目录是**运行时**依赖的副本（目录结构与第二幕的 `act2-runtime/vendor/three` 一致），',
    `只改了 import 说明符（\`three\` → \`../three.module.js\`），没有任何逻辑改动。第二幕靠 html 的`,
    'importmap 解析裸 `three`；第三幕不用 importmap —— 相对路径在两种静态服务器根下都成立。',
    '',
    '| 文件 | 上游 |',
    '| --- | --- |',
    ...FILES.map(([from, to]) => `| \`${to}\` | \`${from}\` |`),
    '',
    '刷新：`node tools/vendor-three.mjs`；校验：`node tools/vendor-three.mjs --check`。',
    '',
    '为什么 vendor：第三幕要用两种静态服务器根打开（仓库根 / `scenes/act3-splat` 根）。',
    '跨目录引 act1 的 `node_modules` 在前者能解析、在后者是 404 → phone3d 动态 import 失败。',
    'vendored 之后 esbuild 与 http 两条路都只依赖本目录，`viewer.html` 也不再需要 importmap。',
    '',
  ].join('\n'));
  console.log(`[vendor-three] three@${version} → ${path.relative(here, destDir)}`);
}
if (failed) process.exit(1);
