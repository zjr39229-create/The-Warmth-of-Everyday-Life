// 提示框贴物件 · 纯逻辑测试（不开浏览器）
//
// 锁的是 2026-11-22 定的那条约定：交互提示框跟在**物件的屏幕外接框下方** 14 px，
// 而不是屏幕底部某个固定位置、也不是外加框上沿（导演第二版：统一放物件下方）。
// 外接框来自 Interactables.screenBounds()：
// 点云 bbox 的 8 个角 → 世界（uBasis/uOrigin）→ 屏幕，取上下左右沿。
//
// 跑法： node test/prompt-anchor.test.mjs
import { Interactables } from '../src/scene/interact.js';
import { View, Vec3 } from './_story-harness.mjs';

let pass = 0, fail = 0;
const ok = (cond, msg) => {
  if (cond) { pass++; return; }
  fail++;
  console.error('  ✗ ' + msg);
};
const near = (a, b, eps) => Math.abs(a - b) <= eps;
const UP = new Vec3(0.0063, -0.9921, -0.1250).normalize();
const W = 1280, H = 720;
const VP = { w: W, h: H };

/** 造一个"点云物件"替身：只需要 geometry.attributes.position + material.uniforms。
 *  `boxScale` 故意给一个**比点云大一圈**的 boundingBox —— 用来证明 screenBounds 不再看它
 *  （2026-11-22 的 bug：投包围盒的 8 个角，扁的物件会把空气算进去，提示框掉到空桌上）。 */
function fakePoints({ min, max, basis = null, origin = null, boxScale = 1 } = {}) {
  const uniforms = { uBasis: { value: { elements: basis || [1, 0, 0, 0, 1, 0, 0, 0, 1] } } };
  if (origin) uniforms.uOrigin = { value: { x: origin[0], y: origin[1], z: origin[2] } };
  const pts = [];
  for (let i = 0; i < 8; i++) {
    pts.push(i & 1 ? max[0] : min[0], i & 2 ? max[1] : min[1], i & 4 ? max[2] : min[2]);
  }
  const cx = (min[0] + max[0]) / 2, cy = (min[1] + max[1]) / 2, cz = (min[2] + max[2]) / 2;
  const hx = (max[0] - min[0]) / 2 * boxScale, hy = (max[1] - min[1]) / 2 * boxScale, hz = (max[2] - min[2]) / 2 * boxScale;
  return {
    isPoints: true,
    geometry: {
      userData: {},
      attributes: {
        position: {
          count: 8,
          getX: (i) => pts[i * 3],
          getY: (i) => pts[i * 3 + 1],
          getZ: (i) => pts[i * 3 + 2],
        },
      },
      // 陷阱：这个盒子和点云对不上。screenBounds 要是还在用它，下面的断言就会红。
      boundingBox: {
        min: { x: cx - hx, y: cy - hy, z: cz - hz },
        max: { x: cx + hx, y: cy + hy, z: cz + hz },
      },
    },
    material: { uniforms },
  };
}

// 眼在原点、朝 +z 看（basis: fwd = (sin y·cos p, −sin p, cos y·cos p)，yaw=pitch=0 → +z）
const view = new View(UP, new Vec3(0, 0, 0));
const I = new Interactables();

console.log('\n[1] 拿不到几何就返回 null（调方自己兜底）');
{
  ok(I.screenBounds({ points: [] }, view, VP) === null, '蒸汽那种只有特效、没有点云 → null');
  ok(I.screenBounds({ points: [{ geometry: {} }] }, view, VP) === null, '有 Points 但没有 position 属性 → null');
  ok(I.screenBounds({ points: [] }, null, VP) === null, '没有 view → null');
}

console.log('\n[2] 正前方的盒子：外接框以锚点为中心，上下左右对称');
{
  const pts = fakePoints({ min: [-0.1, -0.1, 0.9], max: [0.1, 0.1, 1.1], boxScale: 3 });
  const it = I.register({ id: 'box', points: pts, anchor: new Vec3(0, 0, 1), angle: 8, label: '测' });
  const b = I.screenBounds(it, view, VP);
  ok(!!b && b.visible, '看得见');
  ok(near((b.x0 + b.x1) / 2, W / 2, 6), `横向居中（${((b.x0 + b.x1) / 2).toFixed(1)} vs ${W / 2}）`);
  ok(near((b.y0 + b.y1) / 2, H / 2, 6), `竖向居中（${((b.y0 + b.y1) / 2).toFixed(1)} vs ${H / 2}）`);
  // 半径 = focal·(0.1/1)；focal = 360/tan(25°) ≈ 772 → 约 77 px
  const halfHpx = (b.y1 - b.y0) / 2;
  ok(near(halfHpx, 772 * 0.1, 12), `竖向半高 ≈ focal·0.1 = ${(772 * 0.1).toFixed(0)} px（实测 ${halfHpx.toFixed(1)}）`);
  // 关键回归：boundingBox 故意放大 3 倍。若还在投包围盒，这里会是 ~230 px 而不是 ~77。
  ok(halfHpx < 772 * 0.1 * 2, `没有把 boundingBox 的大盒子算进来（否则半高会是 ${(772 * 0.3).toFixed(0)} px）`);
  ok(b.y0 < b.y1 && b.x0 < b.x1, '上下左右顺序对（y 向下）');
}

console.log('\n[3] 物件越大 / 越近，外接框越大（提示框会自动躲得更高）');
{
  const small = I.register({ id: 's', points: fakePoints({ min: [-0.02, -0.02, 0.9], max: [0.02, 0.02, 1.1] }), anchor: new Vec3(0, 0, 1) });
  const big = I.register({ id: 'b', points: fakePoints({ min: [-0.2, -0.2, 0.9], max: [0.2, 0.2, 1.1] }), anchor: new Vec3(0, 0, 1) });
  const far = I.register({ id: 'f', points: fakePoints({ min: [-0.1, -0.1, 1.9], max: [0.1, 0.1, 2.1] }), anchor: new Vec3(0, 0, 2) });
  const bs = I.screenBounds(small, view, VP), bb = I.screenBounds(big, view, VP), bf = I.screenBounds(far, view, VP);
  ok((bb.y1 - bb.y0) > (bs.y1 - bs.y0) * 3, '大盒子比小盒子高得多');
  ok((bf.y1 - bf.y0) < (bb.y1 - bb.y0), '同尺寸放远一点就小一些');
}

console.log('\n[4] local-space 道具：uBasis / uOrigin 必须真的被用上');
{
  // 同一个盒子：原点在 z=1 → 看得见；原点在 z=-2 → 在身后（uOrigin 生效）
  const front = I.register({ id: 'front', points: fakePoints({ min: [-0.1, -0.1, -0.1], max: [0.1, 0.1, 0.1], origin: [0, 0, 1] }), anchor: new Vec3(0, 0, 1) });
  const back = I.register({ id: 'back', points: fakePoints({ min: [-0.1, -0.1, -0.1], max: [0.1, 0.1, 0.1], origin: [0, 0, -2] }), anchor: new Vec3(0, 0, -2) });
  ok(I.screenBounds(front, view, VP).visible, 'uOrigin 把盒子放到眼前 → 可见');
  ok(I.screenBounds(back, view, VP).visible === false, 'uOrigin 把它放到身后 → visible:false');
  // uBasis = 绕 x 转 180°：(y,z) → (−y,−z)，盒子从眼前翻到身后
  const rot = I.register({
    id: 'rot',
    points: fakePoints({ min: [-0.1, -0.1, 0.9], max: [0.1, 0.1, 1.1], basis: [1, 0, 0, 0, -1, 0, 0, 0, -1], origin: [0, 0, 0] }),
    anchor: new Vec3(0, 0, 1),
  });
  ok(I.screenBounds(rot, view, VP).visible === false, 'uBasis 绕 x 转 180° → 盒子到身后，visible:false');
}

console.log('\n[5] anchors() 把外接框一起带出去（外壳/光球要贴着物件画）');
{
  const list = I.anchors(view, VP);
  const box = list.find((a) => a.id === 'box');
  ok(!!box, '列表里有 box');
  ok(!!box.screenBox && box.screenBox.visible, 'anchor 条目带 screenBox');
  ok(box.screenBox.y0 < box.screenPos.y, '外接框上沿在锚点之上');
  ok(box.screenBox.y1 > box.screenPos.y, '外接框下沿在锚点之下（提示框就放在那儿）');
}

console.log('\n[6] 提示框该放哪：外接框下沿之下 14 px（和 main.placePrompt 同一套口径）');
{
  const GAP = 14, EDGE = 10, BOTTOM_SAFE = 64, BOX_H = 55;   // BOX_H ≈ 实测的提示框高度
  for (const id of ['box', 'b', 's']) {
    const it = I.get(id);
    const b = I.screenBounds(it, view, VP);
    const top = Math.min(b.y1 + GAP, H - BOX_H - BOTTOM_SAFE);
    ok(top >= b.y1, `${id}：框在物件下方（框顶 ${top.toFixed(0)} ≥ 物件下沿 ${b.y1.toFixed(0)}）`);
    ok(top <= H - BOX_H - EDGE, `${id}：框不会掉出屏幕（框底 ${(top + BOX_H).toFixed(0)} ≤ ${H - EDGE}）`);
    ok(top - b.y1 <= 800, `${id}：离物件不远（${(top - b.y1).toFixed(0)} px）`);
  }
  // 物件贴到画面下沿时往上顶，但仍在物件下方（顶到 BOTTOM_SAFE 那条线）
  const low = I.register({ id: 'low', points: fakePoints({ min: [-0.35, -0.35, 0.55], max: [0.35, 0.35, 0.65] }), anchor: new Vec3(0, 0, 0.6) });
  const lb = I.screenBounds(low, view, VP);
  const lowTop = Math.min(lb.y1 + GAP, H - BOX_H - BOTTOM_SAFE);
  ok(lb.y1 > H - BOX_H - BOTTOM_SAFE, `这个物件下沿贴到画面底部（${lb.y1.toFixed(0)} px）`);
  ok(lowTop === H - BOX_H - BOTTOM_SAFE, `于是框被顶到底部安全线（${lowTop} = ${H} − ${BOX_H} − ${BOTTOM_SAFE}）`);
  ok(lowTop + BOX_H < H - 18, '框底仍在"点击画面锁定视角"那行之上（那行 bottom:18px）');
}

console.log(`\n${fail === 0 ? '✅' : '❌'} prompt-anchor：${pass} 通过 / ${fail} 失败`);
process.exit(fail === 0 ? 0 : 1);
