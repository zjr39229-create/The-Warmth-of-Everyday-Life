# 外壳字幕层接入 patch（shared/subtitle-core.js）

> 归属：act1-actors 出的跨幕共享字幕核心；外壳侧由 shell-orchestrator 应用。
> 契约依据：缝合契约 v0.1 §2（覆盖层层序）、§3（两套字幕共用发射器）、§4（`subtitle` 消息）。
> **不需要改 `shell/index.html`**：`shell.js` 已经是 `<script type="module">`，直接 ESM import 即可，
> 不要额外加 `<script>` 行（core 是 ESM 文件，当 classic script 加载会语法报错）。

---

## 0. 现状（2026-11-12 用户美术指令之后）

| 项 | 值 |
| --- | --- |
| 核心文件 | `shared/subtitle-core.js`（零依赖、不 import three） |
| `CORE_VERSION` | `1.1.0` |
| 导出 | `STYLES`（纯数据：`hei` / `song`）、`SubtitleLayer`、`projectWorld`、`sampleKeys`、`clamp`、`clamp01` |
| 渲染方式 | **逐帧驱动**：宿主每帧调 `subs.update(dt)`；不用 CSS transition（做不出"快、模糊淡出"曲线） |
| 美术规范 | **没有描边 / 阴影 / 发光**；**没有缩放/回弹/旋转**，只有位移 + 透明度 |
| 可读性 | 明度自适应：宿主注入 `setLumaSampler((x,y)=>0..1)`；没有采样器时用 `tone` 参数 |
| `life` 单位 | **秒**（外壳消息里是毫秒，adapter 换算；不传则用风格默认 hei 1.8s / song 3.6s） |
| 坐标 | `screen:{x,y}` = CSS px，左上原点；也支持 `anchor:{x,y,z}`（需 `camera` 或 `setProject(fn)`） |
| 层序 | `#subtitle`（z=20）在 **iframe 之上、`#wash`（z=30）之下**，转场纯色会吞字幕（契约 §2）；第一幕内部另用场景内 `#act-subs`（z=3，低于手机 5），两套互不影响 |

### 外壳**不能**用 multiply（重要）

`hei` 的默认渲染是 `render:'multiply'`（遮罩 + 正片叠底，字作为墨层压进画面）。
**这只能在"字幕和画面在同一个 document"时生效**（第一幕：DOM 字幕层叠在 `#view` canvas 上）。
外壳的字幕层在 iframe **之上**，iframe 内容不参与父文档的 CSS 混合 → multiply 会变成"直接显示墨色字"，
所以在**外壳里必须把 hei 覆盖成 alpha**（见 §3 adapter 里的 `overrides:{render:'alpha'}`）。
第二/三幕本来用 `song`（对白/交互提示）与第三幕气泡，不受影响。

## 1. 需要在 `shell/index.html` 改什么

**什么都不用改。** 现有 `<script type="module" src="./shell.js"></script>` 保持不动。
（`#subtitle` 容器、`.sub-line` 旧 CSS 可以留着不用；core 会自己注入 `<style id="subtitle-core-style">`。）

## 2. `shell.js`：顶部加一行 import

在现有 import 组（`import { Wash } from './wash.js';` 附近）加：

```js
import { SubtitleLayer } from '../shared/subtitle-core.js';
```

> 服务根目录是仓库根（`serve.ps1` 用 `python -m http.server` 起服务），所以 `../shared/...` 在
> `http://127.0.0.1:8134/shell/index.html` 下解析为 `/shared/subtitle-core.js`。

## 3. `shell.js`：整段替换 `subtitle()`（当前约 L925–L952）

### 替换前（现状：CSS transition 版，删掉整段）

```js
// 字幕（契约 §2/§4；两套风格由场景通过消息指定，v1 仅屏幕坐标）
// ---------------------------------------------------------------------------
function subtitle({ style = 'hei', text = '', life = 2200, screenPos = null } = {}) {
  if (!text) return;
  const line = document.createElement('div');
  line.className = `sub-line ${style === 'song' ? 'song' : 'hei'}`;
  line.textContent = text;
  if (screenPos && Number.isFinite(screenPos.x) && Number.isFinite(screenPos.y)) {
    line.style.left = `${screenPos.x}px`;
    line.style.top = `${screenPos.y}px`;
  } else {
    line.style.left = '50%';
    line.style.top = '58%';
  }
  subtitleLayer.appendChild(line);
  requestAnimationFrame(() => line.classList.add('in'));
  setTimeout(() => {
    line.classList.remove('in');
    line.classList.add('out');
    setTimeout(() => line.remove(), 1000);
  }, Math.max(400, life));
}
```

### 替换后（共享核心）

```js
// 字幕（契约 §2/§4；两套风格由场景通过消息指定）
// 实现在 shared/subtitle-core.js —— 与第一幕同一份 STYLES、同一套逐帧曲线。
// 层序：#subtitle 在 iframe 之上、#wash 之下；动画由 tick 里的 subs.update(dt) 驱动。
// ★ 外壳不能做正片叠底（iframe 内容不参与父文档混合）：hei 一律覆盖成 alpha。
// ---------------------------------------------------------------------------
const subs = new SubtitleLayer({
  host: subtitleLayer,      // #subtitle（position:fixed; inset:0; z-index:20）
  zIndex: 'auto',           // 层序交给 #subtitle 自己，不要再叠 z-index
  rootId: 'shell-subs',
  max: 4,
});
// 二/三幕整体偏暗：默认给一个"暗背景"的明度常量；场景可通过 payload.tone 覆盖
subs.setLumaSampler(() => 0.18);

/**
 * @param {object} o
 *  style     'hei' | 'song'
 *  text      文案
 *  life      毫秒（契约 §4 payload 语义）；不传/0 → 用 STYLES 默认（hei 1800 / song 3600）
 *  screenPos {x,y} CSS px（优先）；worldPos:[x,y,z] 需外壳先 setProject
 *  id        可选，同 id 重发会替换旧行（交互提示刷新）
 *  tone      'light' | 'dark' | 'auto'；外壳默认暗背景 → light
 */
function subtitle({ style = 'hei', text = '', life = 0, screenPos = null, worldPos = null, id = null, tone = 'light' } = {}) {
  if (!text) return null;
  const isSong = style === 'song';
  const common = {
    text,
    style: isSong ? 'song' : 'hei',
    life: life > 0 ? life / 1000 : 0,
    id: id == null ? null : String(id),
    tone: tone || 'light',
    // 外壳强制 alpha：multiply 在 iframe 之上无法正确混合
    overrides: isSong ? null : { render: 'alpha' },
  };
  if (screenPos && Number.isFinite(screenPos.x) && Number.isFinite(screenPos.y)) {
    return subs.emit({ ...common, screen: { x: screenPos.x, y: screenPos.y } });
  }
  if (Array.isArray(worldPos) && worldPos.length === 3) {
    return subs.emit({ ...common, anchor: { x: worldPos[0], y: worldPos[1], z: worldPos[2] } });
  }
  return subs.emit({ ...common, screen: { x: window.innerWidth / 2, y: window.innerHeight * 0.58 } });
}

/** 切幕/结束时清空（可选；wash 纯色期间本来也会盖住字幕） */
function clearSubtitles() { subs.clear(); }
```

> 两处调用点**不用改**：消息协议 `case 'subtitle': subtitle(p);`（约 L1072）与 dev 控制台
> `case 'subtitle': subtitle({...})`（约 L1193）都走同一个函数签名。
> `subtitle()` 现在返回字幕行对象（旧版返回 `undefined`）；外壳没有依赖返回值，安全。

## 4. `shell.js`：tick 里插入 `subs.update(dt)`

当前 tick 开头（约 L1317）：

```js
function tick(now) {
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
  last = now;

  wash.update(now);
  orb.update(dt);
  orb.render();
  cursor.tick();
```

改成：

```js
function tick(now) {
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
  last = now;

  wash.update(now);
  orb.update(dt);
  orb.render();
  subs.update(dt);        // ← 字幕逐帧驱动；放在 wash.update 之后即可（字幕在 wash 之下）
  cursor.tick();
```

## 5. 第二幕交互提示（`act2-focus`）写法示例

```js
// 进入可交互物：同 id 重发 = 替换旧提示，不会叠行
function showFocus({ id, label, screenPos }) {
  subs.emit({
    text: label,                       // 例如 'E　　吃 面'（全角空格没问题，逐字渲染会转 nbsp）
    screen: screenPos || { x: window.innerWidth / 2, y: window.innerHeight * 0.62 },
    style: 'song',
    id: 'act2-focus-' + id,
    tone: 'light',                     // 夜市暗底 → 浅色字
    overrides: {
      rise: [[0, 0], [1, -10]],        // 提示比对白更稳：只上浮 10px
      life: 3.6,                       // 或由外部参数控制
    },
  });
}

// 离开/切换目标：只移除对应 id（不要 clear 全部）
function hideFocus(id) {
  subs.remove('act2-focus-' + id);
}
```

- `id` 是新增能力：同一 id 再 `emit` 会先删旧行（提示每帧刷新的场景用）。
- 消息协议若走 `subtitle` 类型：`{style:'song', text:label, screenPos, id:'act2-focus-'+id, tone:'light'}`。
- 将来三幕统一给相机矩阵后：`subs.setProject((x,y,z) => {...})` 注入一次投影函数，
  `emit({anchor:{x,y,z}})` 自动走它；现在外壳继续用 `screenPos`。

## 6. STYLES 字段速查（纯数据，不要改数值）

```js
STYLES.hei = {
  id, label,
  render: 'multiply', ink: 'rgb(24,26,30)', fallbackInkBelow: 0.34,  // 撞人文字：遮罩+正片叠底；背景过暗自动退 alpha
  toneLight, toneDark,
  fontFamily, fontWeight, size, letterSpacing,
  life: 1.8,                                  // 秒（已按用户要求加长；无描边/阴影）
  scale: [[0,1],[1,1]], rot: [[0,0],[1,0]], drift: 0,   // 不缩放/不旋转/不漂移
  rise: [[0,0],[.28,-16],[1,-64]],            // 慢速上浮
  opacity: [[0,0],[.28,1],[.70,.96],[1,0]],   // 慢淡入淡出
  blur: [[0,.6],[.55,.3],[1,2.6]],            // 极淡柔边（不是发光）
  track, stagger: 0, popChar: 0, charRise: 0, edgeAlpha,
};
STYLES.song = {
  render: 'alpha', tone: 'auto',              // 对白：明度自适应
  size: 48, life: 3.6, rise: [[0,0],[.30,-6],[1,-24]], blur: [[0,3],[.22,.3],[.75,1],[1,4]],
  scale/rot 恒 1/0, drift 0, stagger: 60,      // 逐字只错开透明度
  /* 其余：toneLight/toneDark/fontFamily/fontWeight/letterSpacing/track/edgeAlpha */
};
```

- 参数只认 `STYLES` 与 `overrides`；**外壳侧不要另写近似实现**。
- 无明度采样器时：外壳默认 `tone:'light'`（暗底浅字）；若某处是亮底，调用时传 `tone:'dark'`。

## 7. 验收（外壳侧）

1. `?dev=1` → dev 控制台「字幕样例」：黑体文字**无描边/无阴影**、纯上浮 + 慢淡出（不是缩放弹跳）。
2. 连点两次样例：不叠行、旧行被挤掉（max=4）。
3. 黑场/白场转场：字幕被 `#wash` 吞掉（层序正确）。
4. 宋体示例：`subtitle({style:'song', text:'晚上来吃夜宵？', life:3600, screenPos:{x:innerWidth/2,y:innerHeight*0.6}})`
   —— 逐字错开淡入、慢、柔化淡出，字色随 `tone`。
5. 回归：`verify-story` / `verify-devconsole` 全过（字幕调用点签名未变）。
