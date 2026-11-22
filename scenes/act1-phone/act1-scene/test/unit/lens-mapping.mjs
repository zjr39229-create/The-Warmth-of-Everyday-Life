// R16 全局 lens 映射纯数学单测（不开浏览器）
//
// 背景：全局鱼眼由 SVG feDisplacementMap 实现，位移贴图编码 s-u（s=lensMapUV(u)）。
//   因此「逻辑 DOM 坐标→截图像素」= lensInverseUV（反向），「截图像素→逻辑坐标」= lensMapUV。
//   QA 像素断言必须按此方向换算（test/e2e/_lens.mjs 封装；实测证据 round16/qa/lens-probe-*）。
//
// 覆盖：中心不动点 / 往返一致 / 方向性（外圈视觉内缩、源外置黑边）/ 纵横比 / scale / k1=0 恒等 / 确定性。
// 跑法：node test/unit/lens-mapping.mjs
import { test, eq, near, ok, report } from './_lib.mjs';
import { lensMapUV, lensInverseUV } from '../../src/render/lensDom.js';

const mkPost = (opts = {}) => ({
  lens: { k1: 0.115, k2: 0.018, scale: 1, ...opts },
  baseWidth: 1280,
  baseHeight: 720,
});

const err2d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

test('中心 (0.5,0.5) 是映射不动点', () => {
  const post = mkPost();
  const m = lensMapUV(post, 0.5, 0.5);
  const inv = lensInverseUV(post, 0.5, 0.5);
  near(m.x, 0.5, 1e-9, 'map 中心 x=0.5');
  near(m.y, 0.5, 1e-9, 'map 中心 y=0.5');
  near(inv.x, 0.5, 1e-9, 'inverse 中心 x=0.5');
  near(inv.y, 0.5, 1e-9, 'inverse 中心 y=0.5');
});

test('map/inverse 往返一致（网格点误差 <1e-3）', () => {
  const post = mkPost();
  let maxErr = 0; let worst = null;
  for (let u = 0.05; u <= 0.951; u += 0.05) {
    for (let v = 0.05; v <= 0.951; v += 0.05) {
      const inv = lensInverseUV(post, u, v);
      const back = lensMapUV(post, inv.x, inv.y);
      const e = err2d(back, { x: u, y: v });
      if (e > maxErr) { maxErr = e; worst = { u: +u.toFixed(2), v: +v.toFixed(2), e }; }
    }
  }
  ok(maxErr < 1e-3, `往返最大误差 ${maxErr.toExponential(2)} <1e-3（worst=${JSON.stringify(worst)}）`);
});

test('方向性：k1>0 时外圈 map 向外（s>u）、视觉位置 inverse 向内（<u）', () => {
  const post = mkPost();
  ok(lensMapUV(post, 0.9, 0.5).x > 0.9, 'map(0.9) 向右外扩（采样源在更外侧）');
  ok(lensInverseUV(post, 0.9, 0.5).x < 0.9, 'inverse(0.9) 视觉内缩（DOM → 截图像素）');
  ok(lensMapUV(post, 0.1, 0.5).x < 0.1, 'map(0.1) 向左外扩');
  ok(lensInverseUV(post, 0.1, 0.5).x > 0.1, 'inverse(0.1) 视觉内缩');
});

test('源外置黑边：角落 map 采样超出 [0,1]（最终画面四角为黑）', () => {
  const post = mkPost();
  for (const [u, v] of [[0.995, 0.005], [0.995, 0.995], [0.005, 0.005], [0.005, 0.995]]) {
    const s = lensMapUV(post, u, v);
    const outside = s.x < 0 || s.x > 1 || s.y < 0 || s.y > 1;
    ok(outside, `角 (${u},${v}) 采样源 (${s.x.toFixed(3)},${s.y.toFixed(3)}) 在画面外 → 黑边`);
  }
  // 中心附近不越界（否则游戏区被裁）
  const c = lensMapUV(post, 0.5, 0.5);
  ok(c.x >= 0 && c.x <= 1 && c.y >= 0 && c.y <= 1, '中心不越界');
});

test('k1=k2=0 / scale=1 → 恒等映射', () => {
  const post = mkPost({ k1: 0, k2: 0, scale: 1 });
  let maxErr = 0;
  for (let u = 0.1; u <= 0.91; u += 0.1) {
    for (let v = 0.1; v <= 0.91; v += 0.1) {
      maxErr = Math.max(maxErr, err2d(lensMapUV(post, u, v), { x: u, y: v }), err2d(lensInverseUV(post, u, v), { x: u, y: v }));
    }
  }
  ok(maxErr < 1e-12, `k=0 恒等（maxErr=${maxErr.toExponential(2)}）`);
});

test('纵横比：x 方向按 W/H 缩放（1280×720 与 720×1280 的映射不相等）', () => {
  const wide = mkPost();
  const tall = { ...mkPost(), baseWidth: 720, baseHeight: 1280 };
  const a = lensMapUV(wide, 0.9, 0.5);
  const b = lensMapUV(tall, 0.9, 0.5);
  ok(Math.abs(a.x - b.x) > 1e-3, `wide vs tall map.x 不同（${a.x.toFixed(4)} vs ${b.x.toFixed(4)}）`);
  ok(Math.abs(a.y - b.y) < 1e-12, 'y 只由 v 与 aspect 决定，中心行同值');
});

test('scale：>1 时同点采样更外 / inverse 更内；确定性可重放', () => {
  const base = mkPost();
  const zoom = mkPost({ scale: 1.05 });
  const p = { u: 0.85, v: 0.7 };
  const a = lensMapUV(base, p.u, p.v);
  const b = lensMapUV(zoom, p.u, p.v);
  ok(b.x > a.x && b.y > a.y, `scale 1.05 采样更外（${a.x.toFixed(4)},${a.y.toFixed(4)} → ${b.x.toFixed(4)},${b.y.toFixed(4)}）`);
  eq(JSON.stringify(lensMapUV(base, p.u, p.v)), JSON.stringify(a), '同输入同输出（无状态/确定性）');
});

test('R16 实测方向证据：phone-bottom 逻辑 (820,700) 的截图像素应≈inverse（非 map）', () => {
  const post = mkPost();
  const W = 1280, H = 720;
  const logical = { x: 820, y: 700 };
  const inv = lensInverseUV(post, logical.x / W, logical.y / H);
  const map = lensMapUV(post, logical.x / W, logical.y / H);
  const invPx = { x: inv.x * W, y: inv.y * H };
  const mapPx = { x: map.x * W, y: map.y * H };
  // 实测（round16 qa lens-probe，5 标记平均误差 0.68px）：截图中该标记中心 = (814.06, 689.10)
  const measured = { x: 814.06, y: 689.10 };
  ok(err2d(invPx, measured) < 1.0, `inverse 预测 (${invPx.x.toFixed(1)},${invPx.y.toFixed(1)}) 贴近实测 ${JSON.stringify(measured)}`);
  ok(err2d(mapPx, measured) > 10, `map 预测 (${mapPx.x.toFixed(1)},${mapPx.y.toFixed(1)}) 与实测相差 >10px（方向相反）`);
});

report();
