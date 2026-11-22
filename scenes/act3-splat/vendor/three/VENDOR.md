# three（vendored）

来源：`scenes/act1-phone/act1-scene/node_modules/three@0.187.0`（MIT）。

本目录是**运行时**依赖的副本（目录结构与第二幕的 `act2-runtime/vendor/three` 一致），
只改了 import 说明符（`three` → `../three.module.js`），没有任何逻辑改动。第二幕靠 html 的
importmap 解析裸 `three`；第三幕不用 importmap —— 相对路径在两种静态服务器根下都成立。

| 文件 | 上游 |
| --- | --- |
| `three.module.js` | `build/three.module.js` |
| `three.core.js` | `build/three.core.js` |
| `loaders/GLTFLoader.js` | `examples/jsm/loaders/GLTFLoader.js` |
| `utils/BufferGeometryUtils.js` | `examples/jsm/utils/BufferGeometryUtils.js` |
| `utils/SkeletonUtils.js` | `examples/jsm/utils/SkeletonUtils.js` |

刷新：`node tools/vendor-three.mjs`；校验：`node tools/vendor-three.mjs --check`。

为什么 vendor：第三幕要用两种静态服务器根打开（仓库根 / `scenes/act3-splat` 根）。
跨目录引 act1 的 `node_modules` 在前者能解析、在后者是 404 → phone3d 动态 import 失败。
vendored 之后 esbuild 与 http 两条路都只依赖本目录，`viewer.html` 也不再需要 importmap。
