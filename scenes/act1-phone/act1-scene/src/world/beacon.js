// 目标光点：世界空间里的一个发光标记，穿墙可见（MC 光灵箭的观感）。
//
// 关键点：
//   · depthTest = false → 被墙挡住也看得见
//   · 尺寸随距离走（真正的近大远小），但设一个最小角尺寸，
//     否则几百米外会缩成不到一个像素
//   · 加法混合 + 呼吸脉动

import * as THREE from 'three';

function glowTexture() {
  const s = 128;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  // 贴图做成纯白，颜色交给 material.color 实时调：
  // 亮场景用冷白（压过暖黄的墙），暗场景用金色（暗部里金色最跳）。
  grd.addColorStop(0.0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.1, 'rgba(255,255,255,0.98)');
  grd.addColorStop(0.3, 'rgba(255,255,255,0.5)');
  grd.addColorStop(0.62, 'rgba(255,255,255,0.16)');
  grd.addColorStop(1.0, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, s, s);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function darkTexture() {
  const s = 128;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  // 中心稍暗、外圈更暗、边缘消失：给金色核心垫一圈"阴影"，白墙上才有对比
  grd.addColorStop(0.0, 'rgba(0,0,0,0.22)');
  grd.addColorStop(0.28, 'rgba(0,0,0,0.46)');
  grd.addColorStop(0.55, 'rgba(0,0,0,0.30)');
  grd.addColorStop(0.8, 'rgba(0,0,0,0.10)');
  grd.addColorStop(1.0, 'rgba(0,0,0,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, s, s);
  return new THREE.CanvasTexture(c);
}

export class Beacon {
  constructor(scene) {
    // 1) 垫底的暗色轮廓（普通混合，先画）
    this.darkMat = new THREE.SpriteMaterial({
      map: darkTexture(),
      depthTest: false,
      depthWrite: false,
      transparent: true,
      opacity: 0,
    });
    this.dark = new THREE.Sprite(this.darkMat);
    this.dark.renderOrder = 998;
    this.dark.visible = false;
    scene.add(this.dark);

    // 2) 金色核心（加法混合，后画）
    this.mat = new THREE.SpriteMaterial({
      map: glowTexture(),
      blending: THREE.AdditiveBlending,
      depthTest: false,
      depthWrite: false,
      transparent: true,
      opacity: 0,
    });
    this.sprite = new THREE.Sprite(this.mat);
    this.sprite.renderOrder = 999;
    this.sprite.visible = false;
    scene.add(this.sprite);

    this.pos = new THREE.Vector3();
    this.worldSize = 1.1;
    this.fade = 0;
    this.target = 0;
    this.t = 0;
  }

  show(x, y, z, worldSize = 1.1) {
    this.pos.set(x, y, z);
    this.worldSize = worldSize;
    this.target = 1;
    this.sprite.visible = true;
  }

  hide() {
    this.target = 0;
  }

  get visible() {
    return this.fade > 0.02;
  }

  /**
   * @param {number} brightness 0 = 很暗，1 = 很亮（用于自动换色）
   */
  update(dt, camera, brightness = 0.5) {
    this.t += dt;
    this.fade += (this.target - this.fade) * (1 - Math.exp(-5 * dt));
    if (this.fade < 0.01 && this.target === 0) {
      this.sprite.visible = false;
      this.dark.visible = false;
      return;
    }
    this.sprite.visible = true;
    this.dark.visible = true;
    this.sprite.position.copy(this.pos);
    this.dark.position.copy(this.pos);

    const d = camera.position.distanceTo(this.pos);
    // 近大远小，但保证屏幕上至少约 24px：
    // 屏幕高度 720px、俯仰 58° 时，24px ≈ 0.037 弧度
    const pulse = 1 + 0.12 * Math.sin(this.t * 2.2);
    const s = Math.max(this.worldSize, d * 0.037) * pulse;
    this.sprite.scale.set(s, s, 1);
    this.dark.scale.set(s * 1.45, s * 1.45, 1);

    // 自动换色：亮场景（黄昏、白墙、暖光）用冷白压住暖黄；暗场景用金色
    const k = Math.min(1, Math.max(0, brightness));
    this.mat.color.setRGB(
      0.72 + 0.28 * (1 - k), // 亮：R 低一点（偏冷）；暗：R 满
      0.92 - 0.22 * (1 - k),
      1.0 - 0.72 * (1 - k)
    );
    this.mat.opacity = this.fade;
    // 亮场景把暗色轮廓加重，暗场景减轻（暗背景里它没意义）
    this.darkMat.opacity = this.fade * (0.55 + 0.45 * k);
  }
}
