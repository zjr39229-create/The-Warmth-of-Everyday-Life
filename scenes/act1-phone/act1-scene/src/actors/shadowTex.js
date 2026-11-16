// 灰影的程序化贴图：一张 4 帧步态剪影 sprite-sheet，运行时用 canvas 画出来，
// 不走任何美术资源（无版权、无下载、单文件构建友好）。
//
// 约定：白色 RGB（颜色由 shader 的 uColor 决定）+ alpha 通道 = 人形遮罩。
// 每帧 192×384，4 帧并排 = 768×384。帧内坐标按"身高归一化"画：
//   0.00 头顶 / 0.10 头心 / 0.19 肩 / 0.58 胯 / 1.00 脚底
// 腿和手臂按 4 个相位错开，形成最简行走循环（比静态剪影活很多，成本=0 draw call）。
import * as THREE from 'three';

const FRAME_W = 192;
const FRAME_H = 384;
const FRAMES = 4;

function drawFigure(g, fw, fh, phase, tint) {
  const H = fh;
  const W = fw;
  const cx = W * 0.5;
  // 步态相位：0..1
  const stride = Math.sin(phase * Math.PI * 2);       // 腿前后
  const stride2 = Math.sin(phase * Math.PI * 2 + Math.PI);
  const bob = Math.abs(Math.cos(phase * Math.PI * 2)) * 0.008 * H;
  const lean = Math.sin(phase * Math.PI * 2) * 0.012 * H;

  // 统一用"竖直胶囊 + 梯形"拼，避免任何小细节被模糊吃掉
  const cap = (x0, y0, x1, y1, r, col) => {
    g.strokeStyle = col;
    g.lineWidth = r * 2;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(x0, y0);
    g.lineTo(x1, y1);
    g.stroke();
  };
  const poly = (pts, col) => {
    g.fillStyle = col;
    g.beginPath();
    g.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
    g.closePath();
    g.fill();
  };

  // 身体略微前倾 + 上下浮动
  const oy = -bob;
  const ox = lean;

  // ---- 腿（先画，后面身体压住胯部接缝）----
  const hipY = H * 0.57 + oy;
  const hipL = cx - H * 0.052;
  const hipR = cx + H * 0.052;
  const footY = H * 0.985 + oy;
  const step = stride * H * 0.085;
  const step2 = stride2 * H * 0.085;
  // 每条腿用两段（大腿 + 小腿）模拟膝盖
  for (const [hipX, sw, alpha] of [[hipL, step, 1], [hipR, step2, 1]]) {
    const col = `rgba(255,255,255,${alpha})`;
    const kneeX = hipX + sw * 0.45 + ox;
    const kneeY = H * 0.78 + oy;
    const footX = hipX + sw + ox;
    cap(hipX, hipY, kneeX, kneeY, H * 0.038, col);
    cap(kneeX, kneeY, footX, footY, H * 0.031, col);
    // 脚
    g.fillStyle = col;
    g.beginPath();
    g.ellipse(footX + H * 0.012, footY, H * 0.05, H * 0.016, 0, 0, Math.PI * 2);
    g.fill();
  }

  // ---- 躯干（肩宽 → 腰窄的梯形，下缘盖住胯）----
  poly([
    [cx - H * 0.105 + ox, H * 0.205 + oy],
    [cx + H * 0.105 + ox, H * 0.205 + oy],
    [cx + H * 0.082 + ox, H * 0.38 + oy],
    [cx + H * 0.072 + ox, H * 0.60 + oy],
    [cx - H * 0.072 + ox, H * 0.60 + oy],
    [cx - H * 0.082 + ox, H * 0.38 + oy],
  ], tint);

  // ---- 手臂（与腿反相摆动）----
  for (const [sx, sw] of [[-1, -stride2], [1, -stride]]) {
    const shoulderX = cx + sx * H * 0.10 + ox;
    const shoulderY = H * 0.225 + oy;
    const elbowX = shoulderX + sw * H * 0.045 + sx * H * 0.012;
    const elbowY = H * 0.40 + oy;
    const handX = shoulderX + sw * H * 0.075 + sx * H * 0.02;
    const handY = H * 0.55 + oy;
    cap(shoulderX, shoulderY, elbowX, elbowY, H * 0.024, tint);
    cap(elbowX, elbowY, handX, handY, H * 0.021, tint);
  }

  // ---- 脖子 + 头 ----
  g.fillStyle = tint;
  g.fillRect(cx - H * 0.028 + ox, H * 0.155 + oy, H * 0.056, H * 0.07);
  const headR = H * 0.058;
  g.beginPath();
  g.ellipse(cx + ox, H * 0.105 + oy, headR * 0.92, headR, 0, 0, Math.PI * 2);
  g.fill();
  // 肩膀圆角，避免"方块人"
  g.beginPath();
  g.ellipse(cx - H * 0.098 + ox, H * 0.235 + oy, H * 0.038, H * 0.042, 0, 0, Math.PI * 2);
  g.fill();
  g.beginPath();
  g.ellipse(cx + H * 0.098 + ox, H * 0.235 + oy, H * 0.038, H * 0.042, 0, 0, Math.PI * 2);
  g.fill();
}

export function makeShadowSheet() {
  const c = document.createElement('canvas');
  c.width = FRAME_W * FRAMES;
  c.height = FRAME_H;
  const g = c.getContext('2d');
  g.clearRect(0, 0, c.width, c.height);

  for (let f = 0; f < FRAMES; f++) {
    g.save();
    g.translate(f * FRAME_W, 0);
    // 先画一层柔边底色，再叠硬一点的芯：模糊交给 shader，贴图本身要可读
    g.globalAlpha = 1;
    drawFigure(g, FRAME_W, FRAME_H, f / FRAMES, 'rgba(255,255,255,1)');
    g.restore();
  }

  // 脚踝以下渐隐：避免剪影在亮地板上像被"切断"
  g.globalCompositeOperation = 'destination-out';
  const grad = g.createLinearGradient(0, FRAME_H * 0.9, 0, FRAME_H);
  grad.addColorStop(0, 'rgba(0,0,0,0)');
  grad.addColorStop(1, 'rgba(0,0,0,0.55)');
  g.fillStyle = grad;
  g.fillRect(0, FRAME_H * 0.9, c.width, FRAME_H * 0.1);
  g.globalCompositeOperation = 'source-over';

  const tex = new THREE.CanvasTexture(c);
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  tex.userData = { frames: FRAMES, frameW: FRAME_W, frameH: FRAME_H };
  return tex;
}
