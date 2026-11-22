// 第三幕演出的内容数据：文案 / 世界锚点 / 光球轨迹。改节奏只改这里和 params.TIME。
import { horizontalFwd } from '../core/camera.js';

export const TEXT = {
  friend1: '晚上吃夜宵来不来？',
  friend2: '怎么那么久没反应？',
  friend3: '行，老地方等你',
  replyPlaceholder: '直接打字回复…',
  hint: '回车发送',
  tap: '点击放下手机',
  // 手机**屏外**提示胶囊的文案（屏内输入框用它自己的 placeholder，两者互不替换）
  capsuleHint: '点这里回她一句',
};

const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];

/** 气泡 / 输入条的世界锚点：相对手机中心（手机坐标轴 x=右, y=上, n=朝脸） */
export function makeAnchors(phone) {
  const c = phone.center();
  const { x, y, n } = phone.axes();
  return {
    bubble1: add(add(add(c, x, 0.070), y, 0.108), n, 0.03),
    bubble2: add(add(add(c, x, 0.086), y, 0.042), n, 0.065),
    bubble3: add(add(add(c, x, 0.078), y, -0.024), n, 0.035),
    mine: add(add(add(c, x, -0.066), y, -0.026), n, 0.045),
    reply: add(add(add(c, x, 0.108), y, -0.038), n, 0.03),
    // 光球轨迹（点击时以世界坐标定下来）：从画面右下穿到左上
    orbFrom: [c[0]-1.6, c[1]+0.15, c[2]+0.9],
    orbCtrl: [c[0]-1.2, c[1]+1.15, c[2]-5.8],
    orbTo: [c[0]+7.5, c[1]+0.66, c[2]-6.5],
  };
}

/** 二次贝塞尔（world） */
export function bezier(p0, p1, p2, u) {
  const v = 1 - u;
  return [
    v * v * p0[0] + 2 * v * u * p1[0] + u * u * p2[0],
    v * v * p0[1] + 2 * v * u * p1[1] + u * u * p2[1],
    v * v * p0[2] + 2 * v * u * p1[2] + u * u * p2[2],
  ];
}

export { horizontalFwd };

