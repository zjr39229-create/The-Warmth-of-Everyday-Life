// 相机页取景「左右镜像」回归测试（纯数学，不开浏览器）
//
// 起因：2026-11-22 导演拿起手机后报"相机呈现出来的世界左右颠倒了"。
// 根因不是 quad 的 uFlipX，而是取景相机拿的是手机局部的 +x（屏幕朝观众时指向观众**左侧**），
// 于是渲进 phoneRT 的那张"照片"本身就是镜像的。
//
// 这里守两条：
//   ① 取景基右手系（right = fwd × up）⇒ 照片是正常照片，不是镜像；
//   ② 屏幕 quad 的 uv 方向 ⇒ 照片的右边落到观众的右边。
// 跑法：node test/viewfinder-basis.test.mjs
import { cameraBasis, phoneLocalX, quadFlipX, mirrorSign, handedness } from '../src/scene/viewfinder-basis.js';

let fails = 0;
const ok = (cond, msg, detail = '') => {
  if (!cond) fails++;
  console.log(`  ${cond ? '✔' : '✗'} ${msg}${cond || !detail ? '' : '　' + detail}`);
};
const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const fmt = (v) => `[${v.map((x) => x.toFixed(3)).join(', ')}]`;

// ---- 一个"观众站着、手机举在眼前"的合成位姿（世界右手系：+x 右、+y 上、+z 朝观众）----
// 主视角：eye=原点、fwd=(0,0,-1)、up=(0,1,0) ⇒ right=(1,0,0)
const viewRight = [1, 0, 0];
const viewUp = [0, 1, 0];
const viewFwd = [0, 0, -1];
// 手机屏幕朝向观众 ⇒ 局部 +x 指向观众左侧、+z 与观众 fwd 同向
const phoneBasisFaceViewer = [
  -1, 0, 0,   // 局部 +x
  0, 1, 0,    // 局部 +y
  0, 0, -1,   // 局部 +z（远离眼睛）
];
// 反过来把手机转 180°（屏幕背对观众）
const phoneBasisFaceAway = [
  1, 0, 0,
  0, 1, 0,
  0, 0, 1,
];

const SCREEN_W = 0.07273;
const SCREEN_H = 0.15749;
const RT_H = 1039;
const FOV_DEG = 88;
const focal = (RT_H / 2) / Math.tan((FOV_DEG * Math.PI / 180) / 2);

// ---------------------------------------------------------------- 1. 取景基
console.log('\n1. 取景基（scene/viewfinder-basis.js · 铁律 ①）');
{
  const B = cameraBasis(phoneBasisFaceViewer);
  ok(near(dot(B.right, B.right), 1) && near(dot(B.up, B.up), 1) && near(dot(B.fwd, B.fwd), 1),
    '三个轴都是单位向量', `${fmt(B.right)} ${fmt(B.up)} ${fmt(B.fwd)}`);
  ok(near(dot(B.right, B.up), 0) && near(dot(B.right, B.fwd), 0), '三轴正交');
  // 右手系：right = fwd × up
  ok(near(dot(cross(B.fwd, B.up), B.right), 1, 1e-9),
    '右手系：right = fwd × up（点积 = +1）', `实际 ${dot(cross(B.fwd, B.up), B.right).toFixed(6)}`);
  ok(handedness(B.right, B.up, B.fwd) === 1, 'handedness() 判为右手系');
  // 反例：手机局部位姿的水准就是"左手系"（这正是拿第 0 列当 uRight 的后果）
  const X = phoneLocalX(phoneBasisFaceViewer);
  ok(handedness(X, B.up, B.fwd) === -1, '反例：拿手机局部 +x 当 right ⇒ handedness = -1（画面镜像）');
  ok(near(B.right[0], viewRight[0]) && near(B.right[2], viewRight[2]),
    '取景 right 就是观众的 right', fmt(B.right));
  ok(near(B.fwd[2], viewFwd[2]), '取景 fwd 保持"远离眼睛"', fmt(B.fwd));
  // 手机局部 +x 是观众的左侧 —— 这正是"拿第 0 列当 uRight 会镜像"的原因
  ok(mirrorSign(phoneLocalX(phoneBasisFaceViewer), viewRight) === -1,
    '屏幕朝观众时，手机局部 +x 落在观众左侧（拿它当 uRight 必镜像）');
}

// ---------------------------------------------------------------- 2. 照片方向
console.log('\n2. 照片方向（同一套投影公式：x_rt = focal·dot(q,right)/dot(q,fwd)）');
{
  const B = cameraBasis(phoneBasisFaceViewer);
  // 观众右侧的世界方向（从取景眼位看出去）
  const dir = [0.5, 0, -1];
  const xRt = focal * dot(dir, B.right) / dot(dir, B.fwd);
  ok(xRt > 0, `观众右侧的内容落在照片右半边（x_rt=${xRt.toFixed(1)} > 0）`);

  // 反例：如果照旧拿手机局部 +x 当 uRight，同一方向会落到照片左半边（= 镜像）
  const X = phoneLocalX(phoneBasisFaceViewer);
  const xBad = focal * dot(dir, X) / dot(dir, B.fwd);
  ok(xBad < 0, `反例：拿手机局部 +x 当 uRight 就会落在左半边（x_rt=${xBad.toFixed(1)} < 0）`);
}

// ---------------------------------------------------------------- 3. 屏幕 quad 的方向
console.log('\n3. 屏幕 quad 的方向（铁律 ②）');
{
  // PlaneGeometry：uv.x = 0.5 + lx/SCREEN_W，lx 沿手机局部 +x
  const planeU = (lx) => 0.5 + lx / SCREEN_W;
  const sample = (lx, flip) => (flip ? 1 - planeU(lx) : planeU(lx));

  const flipFaceViewer = quadFlipX(phoneLocalX(phoneBasisFaceViewer), viewRight);
  ok(flipFaceViewer === 1, '屏幕朝观众 ⇒ 要翻 uv.x（flip=1）');

  // 屏幕的「观众右侧」边 = 局部 -x 那一边（因为局部 +x 指左）
  const lxViewerRight = -SCREEN_W / 2;
  const lxViewerLeft = +SCREEN_W / 2;
  ok(near(sample(lxViewerRight, flipFaceViewer), 1), '屏幕右边缘取到照片的右边（u=1）',
    `实际 u=${sample(lxViewerRight, flipFaceViewer).toFixed(3)}`);
  ok(near(sample(lxViewerLeft, flipFaceViewer), 0), '屏幕左边缘取到照片的左边（u=0）',
    `实际 u=${sample(lxViewerLeft, flipFaceViewer).toFixed(3)}`);

  // 不翻会怎样：照片左右贴反（这就是导演看到的镜像）
  ok(near(sample(lxViewerRight, 0), 0) && near(sample(lxViewerLeft, 0), 1),
    '反例：flip=0 时左右贴反');

  // 手机翻到背面 ⇒ 不改 uv
  ok(quadFlipX(phoneLocalX(phoneBasisFaceAway), viewRight) === 0, '屏幕背对观众 ⇒ 不翻（flip=0）');
}

// ---------------------------------------------------------------- 4. 端到端：两条一起
console.log('\n4. 端到端（① + ② 同时成立，画面才不镜像）');
{
  const B = cameraBasis(phoneBasisFaceViewer);
  const flip = quadFlipX(phoneLocalX(phoneBasisFaceViewer), viewRight);
  const tanHalf = Math.tan((FOV_DEG * Math.PI / 180) / 2);
  const aspect = SCREEN_W / SCREEN_H;
  // 观众右侧的一个世界方向 → 它在照片里的 u（NDC 的 x 归一到 0..1）
  const dir = [0.42, -0.1, -1];
  const xNdc = (dot(dir, B.right) / dot(dir, B.fwd)) / tanHalf / aspect;
  const uRt = 0.5 + 0.5 * xNdc;
  ok(uRt > 0.5, `观众右侧的内容在照片右半边（u=${uRt.toFixed(3)}）`);
  // 屏幕右边缘（局部 -x）贴的必须是照片右边
  const lxViewerRight = -SCREEN_W / 2;
  const uAtScreenRight = flip ? 1 - (0.5 + lxViewerRight / SCREEN_W) : (0.5 + lxViewerRight / SCREEN_W);
  ok(near(uAtScreenRight, 1), `屏幕右边缘取照片右边（u=${uAtScreenRight.toFixed(3)}）`);
  ok(uRt > 0.5 && uAtScreenRight > 0.5,
    '于是观众右侧的内容显示在观众的右侧 —— 两条一起错才会镜像，只错一条则屏幕对/照片反');
}

console.log(fails ? `\n✗ ${fails} 项没过` : '\n✔ 全部通过');
process.exit(fails ? 1 : 0);
