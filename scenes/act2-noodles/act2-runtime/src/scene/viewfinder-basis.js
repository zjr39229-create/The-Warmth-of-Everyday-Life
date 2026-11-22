// 相机页取景基：把「手机的局部位姿」翻译成「取景相机的右手系」
//
// 为什么单独一个模块：这两个符号很容易在别处被"顺手改回去"，而改错的后果不是报错，
// 是**画面看着对、照片是反的**（或者反过来）—— 只有把人眼看到的和存下来的图都盯一遍才发现。
// 所以判据写成纯函数：node 测试直接算，浏览器里也用同一份（`__act2.camera` 走的就是它）。
//
// 三条铁律（2026-11-22 导演发现"拿起手机后世界左右颠倒"之后定的，别再改回去）：
//
//   ① 取景相机的 right 必须是 `fwd × up`（右手系），和主视角 `View.basis()` 同一套约定。
//      ⚠ 手机 uBasis 的第 0 列是**手机自身的局部 +x**：屏幕朝向观众时它指向观众的**左侧**，
//        直接拿来当 uRight 会让取景 RT 变成一张左右镜像的"照片"（点云投影 x = dot(q,right)/z）。
//        这一条错了 ⇒ 屏幕上是镜像，快门存下来的 JPEG 也是镜像（第三幕会拿到反图）。
//
//   ② 屏幕 quad 的 uv 要不要左右翻，只看「手机局部 +x 落在观众的哪一侧」：
//        PlaneGeometry 的 uv.x 随局部 +x 增大，而局部 +x 在屏幕朝向观众时指向观众左侧，
//        所以必须翻（flip = 1）；反过来（看到屏幕背面）就不翻。
//      写成 dot(phoneLocalX, viewRight) < 0 ⇒ 1，而不是写死常量 —— 手机姿态以后再变也不会错。
//
//   ③ ①+② 必须**同时**成立。只修 ① 而把 flip 写死成 0，屏幕就又镜像回去了；
//      只改 flip 而留着左手系，屏幕看着对、照片还是反的。
//
// 数学（1D 就够）：设 k = dot(phoneLocalX, viewRight)，局部坐标 lx 的点在观众右侧的相对位移
// s ∝ lx·k；取景 RT 的 x_rt ∝ s。要让"采样到的 u"随 s 单调增：k<0 时 u = 1 - uv.x，k>0 时 u = uv.x。

const norm = (v) => {
  const L = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / L, v[1] / L, v[2] / L];
};
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

/**
 * 取景相机基（右手系）。入参是手机材质的 uBasis（three.Matrix3 的 column-major elements）。
 * @param {ArrayLike<number>} e 9 个数：列 0/1/2 = 局部 +x / +y / +z（世界坐标）
 * @returns {{right:number[], up:number[], fwd:number[]}}
 */
export function cameraBasis(e) {
  const up = norm([e[3], e[4], e[5]]);
  const fwd = norm([e[6], e[7], e[8]]);
  const right = norm(cross(fwd, up));      // 铁律 ①
  return { right, up, fwd };
}

/** 手机局部 +x（世界坐标，左手侧） */
export function phoneLocalX(e) {
  return norm([e[0], e[1], e[2]]);
}

/**
 * 屏幕 quad 要不要左右翻 uv.x（1 = 翻）。
 * @param {number[]} phoneX  手机局部 +x 的单位向量
 * @param {number[]} viewRight 观众/主视角的 right 单位向量
 */
export function quadFlipX(phoneX, viewRight) {
  return dot(phoneX, viewRight) < 0 ? 1 : 0;   // 铁律 ②
}

/** 诊断用：+1 / -1 —— 手机局部 +x 在观众右侧还是左侧 */
export function mirrorSign(phoneX, viewRight) {
  return dot(phoneX, viewRight) < 0 ? -1 : 1;
}

/**
 * 诊断用：这组基的手性。+1 = 右手系（right = fwd × up，照片正常）；-1 = 左手系（照片左右镜像）。
 * 三条轴不必正交到机器精度，只要方向对。
 */
export function handedness(right, up, fwd) {
  return Math.sign(dot(cross(fwd, up), right));
}
