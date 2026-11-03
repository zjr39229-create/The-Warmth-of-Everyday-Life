# 开发交接

## 启动

Node 22.18 或更新版本，pnpm 11。进入 site 后执行 pnpm install、pnpm dev。
pnpm typecheck 检查严格类型，pnpm lint 当前执行同一类型检查。pnpm format 与 format:check 统一格式。pnpm test 检查剧情与输入边界。pnpm build 构建，pnpm preview 检查产物。

## 四个工作区域

| 负责人       | 文件与职责                         | 交付要求                               |
| ------------ | ---------------------------------- | -------------------------------------- |
| A 流程与界面 | src/app、src/scenes、src/style.css | 四幕切换、手机交互、结尾输入           |
| B 渲染       | src/render                         | 粒子加载、相机、观察效果、GPU 资源释放 |
| C 素材       | public/assets、src/config.ts       | 图片、模型、数据元信息、资源来源       |
| D 声音       | src/audio、config 中的字幕         | 以 FocusState 驱动音轨，提供静音与暂停 |

配置和依赖修改由 A 集成，其他人先沟通。每项功能独立分支，通过小 PR 集成。

## 核心约定

Stage 表示四幕和完成页。nextStage 只前进一步，流程控制由应用管理。
FocusState 是观察模块向渲染和声音传递的唯一关注状态，id 为 stall、street 或 null，strength 范围 0 到 1。
World 接收状态并渲染，内部负责 Three.js 资源。应用拥有唯一 requestAnimationFrame。声音按状态设置目标增益，避免每帧创建音源。
当前主循环暂停于后台，返回时重置时间。重播复用已载入资源。新增全局监听应和应用生命周期一起释放。

## 添加素材

修改 config 中的资源地址与观察区域。二进制布局为每点 24 字节，小端：位置 float32×3、颜色 uint8×3、对数尺度 uint8×3、旋转 int8×4、不透明度 uint8、随机种子 uint8。当前适配器上限 300000 点，尺度范围为 -8 到 0.6。改变格式或尺度时同步修改渲染适配器。
正式素材接入先检查镜头朝向、视角边界和固定焦段。动态视频与模型可以作为同一 Three.js 场景的对象接入，新增对象应提供清理方法。

## 首版边界

当前声音是合成测试音，便于验证音量渐变，正式环境声由 D 替换。当前凝视降低视线附近粒子扰动；正式人物的细节清晰度与区域参数需 B 配合素材继续打磨。白模和蒸汽为程序占位素材。
当前视角两侧是配置化演示区域，正式场景需按人物实际位置校准。
Chrome 129 为目标环境，移动端重点验证拖动、软键盘和布局。浏览器不支持 WebGL 时显示图片，资源加载超时可重试或切换图片。

## 素材与依赖来源

长沙场景及 ParticleField 来自队内 feature/reference 提交 e494a35。该分支记录图片由 Qwen-Image 2.1 生成，经过 SHARP 处理。当前粒子表现沿用该分支的自定义风格化渲染。
Three.js 用于三维渲染，Vite 用于开发与构建，TypeScript 用于接口校验，Prettier 用于格式统一。

## 目录与协作流程

main.ts 仅启动应用；app/Application.ts 管理状态、资源准备和唯一动画循环；app/LookInput.ts 统一鼠标、触屏和方向键；scenes/StoryView.ts 管理各幕 DOM；render/World.ts 是三维适配边界；audio/Soundscape.ts 是声音适配边界。界面通过 StoryActions 请求推进剧情，不直接操作 Three.js。

当前使用 TypeScript 严格检查业务代码；沿用的 ParticleField.js 与 SceneData.js 暂保留 JavaScript，重写渲染时逐步迁移即可。没有账户、数据库与在线生成需求，首版不增加后端；AI 生成与素材转换在离线完成后交付静态资源。

组长检查框架后将 feat/project-foundation 推到 GitHub，通过 PR 合入 main。队友再从更新后的 main 创建 feat/story-ui、feat/market-render、feat/scene-assets、feat/soundscape 等分支。不要把所有人代码堆到同一分支；提交前执行类型检查、测试、格式检查、构建。node_modules 和 dist 已被忽略，提交 package.json 时同时提交 pnpm-lock.yaml。

pnpm-workspace.yaml 只允许 esbuild 安装脚本。统一使用 pnpm，勿同时维护 npm/yarn 锁文件。运行命令均在 site 目录。

## 人工验收清单

从开始页划掉/点击三条消息 → 黑屏 → 街道；左右观察并停留，看字幕、局部粒子与声音响应；返回走廊，用中文输入法回复并发送；重播两次。另测关闭声音、标签页切后台、窄屏、资源断网重试、图片模式和系统减少动态效果设置。

本次已进行类型、构建与单元验证；内置浏览器导航发生工具连接错误，视觉和真实设备交互验收仍需在本地预览完成。正式素材、人物动画、环境录音以及最终视觉调色属于后续制作。
