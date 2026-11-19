// 演出层 · 字幕薄封装（src/ui/subtitles.js）纯 node 单测 —— **不开浏览器**
//
// 浏览器里的真实发射行为（DOM 行/逐帧曲线/明度自适应/层序）由外壳门禁
// `shell/tools/verify-subtitles.mjs` 与 `.tmp/actors-harness` 截图覆盖；本文件守：
//   · 薄封装不变量：根节点 id=act-subs、z=3、行类名/曲线/无描边全部来自 shared STYLES；
//   · 遮罩 + 正片叠底 CSS 片段存在（用户 A41：multiply 有、mask 补齐）；
//   · window.__ACTORS.subtitles 兼容面；
//   · 世界锚点 → 屏幕投影纯函数（与 shared projectWorld 同源、逐值一致）；
//   · 不自行发明曲线/数值（wrapper 里不出现 STYLES 之外的字幕参数）。
//
//   node test/unit/actors-subtitles.mjs
import { test, check, eq, near, ok, report } from './_lib.mjs';
import { readFileSync } from 'node:fs';
import {
  Subtitles, Z_INDEX, ROOT_ID, ACT1_STYLE_ID, projectAnchor,
  STYLES, SubtitleLayer, projectWorld, sampleKeys, CORE_VERSION,
} from '../../src/ui/subtitles.js';
import * as CORE from '../../../../../shared/subtitle-core.js';

const SRC = readFileSync(new URL('../../src/ui/subtitles.js', import.meta.url), 'utf8');
// 去掉注释再做"纪律"扫描（注释里允许解释性提到 opacity/__ACTORS 等词）
const CODE = SRC.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

// 合成透视相机（视线 -Z；1280×720；FOV 60°）
function makeCam() {
  const f = 1 / Math.tan((60 * Math.PI) / 360);
  const aspect = 1280 / 720;
  const nearZ = 0.1, farZ = 100;
  const proj = new Float32Array(16);
  proj[0] = f / aspect; proj[5] = f;
  proj[10] = (farZ + nearZ) / (nearZ - farZ); proj[11] = -1;
  proj[14] = (2 * farZ * nearZ) / (nearZ - farZ);
  const view = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  return { matrixWorldInverse: { elements: view }, projectionMatrix: { elements: proj } };
}

test('薄封装：re-export 与 shared/subtitle-core.js 是同一份（不复制曲线）', () => {
  eq(STYLES, CORE.STYLES, 'STYLES 同一对象');
  eq(SubtitleLayer, CORE.SubtitleLayer, 'SubtitleLayer 同一类');
  eq(projectWorld, CORE.projectWorld, 'projectWorld 同一函数');
  eq(sampleKeys, CORE.sampleKeys, 'sampleKeys 同一函数');
  eq(CORE_VERSION, CORE.CORE_VERSION, 'CORE_VERSION 一致');
  ok(Subtitles.prototype instanceof SubtitleLayer, 'Subtitles 继承 core 层');
  eq(ROOT_ID, 'act-subs', '根节点 id 必须是 act-subs（外壳 verify-subtitles 直接 query）');
  eq(Z_INDEX, 3, 'z-index 必须 3（#view < 3 < #phone 5）');
  ok(Z_INDEX > 0 && Z_INDEX < 5, '层序：字幕在手机之下');
});

test('风格数据：hei 大字/无描边/multiply/life 1.8s（曲线来自 STYLES）', () => {
  const hei = STYLES.hei;
  eq(hei.render, 'multiply', 'hei = 正片叠底');
  near(hei.life, 1.8, 1e-9, 'hei life 1.8s');
  ok(!('stroke' in hei) && !('textShadow' in hei), '没有描边/阴影字段');
  ok(hei.size >= 72, `放大黑体 ${hei.size}px@720p`);
  ok(/SimHei|YaHei|Han Sans/.test(hei.fontFamily), '黑体字体栈');
  eq(hei.popChar, 0); eq(hei.charRise, 0);
  ok(hei.scale.every((p) => p[1] === 1) && hei.rot.every((p) => p[1] === 0), '不缩放/不旋转');
  ok(hei.blur[hei.blur.length - 1][1] > 1, '模糊淡出（曲线末端 blur 最大）');
  ok(hei.fallbackInkBelow > 0.2 && hei.fallbackInkBelow < 0.5, '暗背景回退 alpha 阈值');
});

test('CSS：遮罩 + 正片叠底（A41）且无描边（A40）', () => {
  ok(SRC.includes(ACT1_STYLE_ID), '样式注入 id 存在');
  ok(/#act-subs/.test(SRC), '样式锚定 #act-subs');
  ok(/\.act-sub-hei\[data-render="multiply"\]/.test(SRC), '只在 multiply 模式启用遮罩（暗背景回退时关掉）');
  ok(/-webkit-mask-image/.test(SRC) && /mask-image/.test(SRC), 'mask-image 补齐（webkit + 标准）');
  ok(/mask-composite/.test(SRC), '双遮罩合成（文字做遮罩）');
  ok(!/text-shadow/.test(SRC), '不写阴影');
  ok(!/text-stroke/.test(SRC), '不写描边');
  ok(/z-index:\s*(\$\{Z_INDEX\}|3)/.test(CODE), '样式里 z-index=3 兜底');
});

test('兼容面：window.__ACTORS 暴露 subtitles，且不覆盖旧字段', () => {
  ok(/window\.__ACTORS/.test(CODE), '写 window.__ACTORS');
  ok(/\.subtitles\s*=\s*this/.test(CODE), '挂到 __ACTORS.subtitles');
  // 静态检查：赋值方式是"取已有对象再挂属性"，不会把 __ACTORS 整体替换掉（旧 __ACTORS.trip 兼容）
  ok(!/window\.__ACTORS\s*=\s*\{\s*[^}\s]/.test(CODE), '不整体替换 __ACTORS（保留旧接线字段）');
  // 复用 page.html 静态 #act-subs 的逻辑存在（避免 duplicate id）
  ok(/getElementById\(ROOT_ID\)/.test(SRC), '构造时检查已有 #act-subs 并复用/摘除');
  ok(/rootId:\s*ROOT_ID/.test(SRC), 'core 层 rootId 钉死');
});

test('投影：projectAnchor 与 shared projectWorld 逐值一致', () => {
  const cam = makeCam();
  for (const a of [{ x: 0, y: 1.6, z: -5 }, { x: 1.3, y: 0.4, z: -2 }, { x: -2, y: 2, z: -9 }]) {
    const s1 = projectAnchor(cam, a);
    const s2 = projectWorld(cam, a.x, a.y, a.z);
    near(s1.x, s2.x, 1e-9, `x 一致 ${a.x}`);
    near(s1.y, s2.y, 1e-9, `y 一致 ${a.y}`);
    eq(s1.visible, s2.visible);
  }
  // 人影头部锚点（feetY + h*0.92）就在眼前 5m 时的屏幕位置
  const s = projectAnchor(cam, { x: 0, y: 1.564, z: -5 });
  ok(s && s.visible, '头部锚点可见');
  ok(s.x > 500 && s.x < 780, `水平居中区（x=${s.x.toFixed(1)}）`);
  ok(s.y > 100 && s.y < 360, `屏幕上半部（y=${s.y.toFixed(1)}）`);
  eq(projectAnchor(cam, null), null);
  eq(projectAnchor(cam, { x: 0, y: NaN, z: 1 }), null);
  eq(projectAnchor(cam, { x: 0, y: 1 }), null);
  // 无相机 → 中心兜底且 visible=false（与 core 一致）
  const s3 = projectAnchor(null, { x: 0, y: 1.6, z: -5 });
  ok(s3 && !s3.visible && near(s3.x, 640, 1e-9) && near(s3.y, 360, 1e-9), '无相机退中心');
});

test('luma 接线：attachLuma 存在且失败静默（5Hz 采样器不阻断字幕）', () => {
  ok(typeof Subtitles.prototype.attachLuma === 'function', 'Subtitles.attachLuma 存在');
  ok(/createLumaSampler/.test(CODE), '复用 src/actors/luma.js（不重复造采样器）');
  // node 里没有 renderer/post → 必须返回 false 而不是抛（App 分阶段装配的安全网）
  const fake = Object.create(Subtitles.prototype);
  let r = null;
  let threw = null;
  try { r = Subtitles.prototype.attachLuma.call(fake, { renderer: null, post: null }); } catch (e) { threw = e; }
  eq(threw, null, '无 renderer/post 不抛');
  eq(r, false, '返回 false（字幕退化成常量明度）');
});

test('薄封装纪律：wrapper 里不出现字幕曲线/时长常量（全部来自 STYLES）', () => {
  // 只允许 Z_INDEX / ROOT_ID / 样式 id；不允许 life/size/blur/opacity 等数值
  ok(!/life:\s*\d/.test(CODE), 'wrapper 不写 life');
  ok(!/fontSize\s*:/.test(CODE), 'wrapper 不写字号');
  ok(!/screenSize|font-size\s*:\s*\d/.test(CODE), 'wrapper 不写字号 px');
  ok(!/opacity\s*:/.test(CODE), 'wrapper 不写透明度曲线');
  ok(!/blur:\s*\[/.test(CODE), 'wrapper 不写模糊曲线');
  ok(!/fontFamily/.test(CODE), 'wrapper 不写字体栈');
});

report();
