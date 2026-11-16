# 第一幕场景参考 · Act I Scene Reference

前端创意演出项目（Web 端实时 3D 演出，共 **三幕**）的 **第一幕场景建模与渲染参考资源**。

本分支只包含第一幕发生的场景——**无限白模教学楼 / liminal school** 的可漫游参考实现，
**不是第一幕的完整版本**：剧情编排、镜头演出、交互事件、音效与界面流程会由主项目
（`site/` 四幕交互叙事框架）后续集成，不在本分支范围内。

## 快速查看

- 直接双击 `index.html`（自包含单文件，无需服务器、无需联网）。
- 或在本目录执行 `npx serve .` 后打开页面。
- 操作：点击进入 → **WASD / 方向键** 移动、**Shift** 快走、**鼠标** 视角、**ESC** 呼出太阳滑杆（点击画面继续）。

## 场景内容

- 纯白 PBR 白模：**无外部模型、无贴图、无字体、无场景文字**，颜色全部来自光照。
- 无限流式教学楼板：13 类空间（走廊 / 教室 / 储藏 / 楼梯间 / 中庭光井 / 巨构大厅 / 池核泳池 / 故障空间 / 过街天桥 / 屋顶 / 天台…）。
- 可走通的竖向交通：双跑楼梯贯通 5 层 + 屋顶露台，中庭以走廊桥横跨光井。
- 真实太阳与月光（平行光 + 阴影）、窗面自发光与面阵光、感应吸顶灯、SSGI 屏幕空间全局光照 + AO、
  体积雾与真实阴影光柱、泛光、自动曝光、景深 + 相机运动模糊、FXAA、胶片调色与低分辨率模拟质感。
- 唯一 UI：太阳角度滑杆（驱动时间、色温、天空、雾、窗光与月光）。

## 目录

```
act1-scene/
  index.html              # 构建产物：自包含单文件演示（双击即开）
  src/                    # 源码（render / world / player / input / ui ...）
  build.mjs               # esbuild 打包脚本（把 three 与全部代码内联进 index.html）
  package.json
  docs/WORLD_SPEC.md      # 世界与区块设计
  docs/POST_SPEC.md       # 后处理与光照管线
  screenshots/            # 4 张场景预览
```

## 构建

```bash
npm install
node build.mjs            # 重新生成 index.html
node build.mjs --minify   # 压缩版（当前提交即压缩版）
```

## 集成建议

- **轻量接入**：把 `index.html` 放到主项目的静态目录（例如 `site/public/reference/act1-scene.html`），
  以 iframe 或新页面打开；单文件、无依赖、无需改主应用。
- **深度接入**：把 `src/render/*`、`src/world/*` 的 Three.js 场景模块移植到 `site/src/render`，
  由主应用保留唯一的 `requestAnimationFrame` 与生命周期管理；`src/main.js` 中的 `window.__TEST`
  仅为本地自动化验收提供，接入时可删除。
- 场景完全程序化生成，无第三方贴图/模型授权问题；开发期使用的参考照片（本地 `ref/`）未随仓库分发。

## 版权

项目组内部参考资源。
