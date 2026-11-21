// 可复用毛玻璃层：形状遮罩在“元素自己的平面坐标”里光栅（不经过屏幕投影），
// 合成时把 quad（四角屏幕坐标）→ 平面坐标的单应矩阵交给 shader 做逐像素反投影。
// 这样 3D 透视贴面（matrix3d）上的毛玻璃与 DOM 的字形/平面完全同一套投影，不会歪。
export class FrostLayer {
  constructor(gl) {
    this.gl = gl;
    this.atlasSize = 1024;
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.atlasSize;
    this.canvas.height = this.atlasSize;
    this.ctx = this.canvas.getContext('2d');
    this.tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, this.atlasSize, this.atlasSize, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.items = [];
    this._slotX = 0; this._slotY = 0; this._slotRowH = 0;
  }

  /**
   * @param {string} id
   * @param {object} spec
   *   size: [w,h]         元素平面尺寸（遮罩按这个尺寸光栅）
   *   draw(ctx,w,h)       在平面坐标 (0..w,0..h) 画形状
   *   quad: [4][x,y]      平面四角 → 屏幕 CSS px（顺序 TL,TR,BR,BL）
   *   opacity, milk
   */
  set(id, spec) {
    let item = this.items.find(i => i.id === id);
    if (!item) {
      item = { id, slot: null, dirty: true, lastQuad: null };
      this.items.push(item);
    }
    item.spec = spec;
    if (spec.rebuild) item.dirty = true;
    const q = spec.quad, last = item.lastQuad;
    if (!last) item.dirty = true;
    else {
      let moved = 0;
      for (let i = 0; i < 4; i++) moved = Math.max(moved, Math.hypot(q[i][0] - last[i][0], q[i][1] - last[i][1]));
      if (moved > 1.5) item.dirty = true;
    }
    item.quad = q;
    item.size = spec.size;
  }

  remove(id) {
    const i = this.items.findIndex(x => x.id === id);
    if (i >= 0) this.items.splice(i, 1);
  }

  clear() { this.items.length = 0; }

  _alloc(w, h) {
    w = Math.min(this.atlasSize, Math.ceil(w) + 2);
    h = Math.min(this.atlasSize, Math.ceil(h) + 2);
    if (this._slotX + w > this.atlasSize) { this._slotX = 0; this._slotY += this._slotRowH + 2; this._slotRowH = 0; }
    if (this._slotY + h > this.atlasSize) { this._slotX = 0; this._slotY = 0; this._slotRowH = 0; }
    const slot = { x: this._slotX, y: this._slotY, w, h };
    this._slotX += w + 2;
    this._slotRowH = Math.max(this._slotRowH, h);
    return slot;
  }

  prepare() {
    const gl = this.gl;
    let upload = false;
    for (const item of this.items) {
      if (!item.spec || !item.spec.draw || !item.size) continue;
      // scale：遮罩光栅分辨率相对平面尺寸的倍率。1:1 光栅在 4× 放大的贴面上
      // 会把字形边缘糊成 ~4px，抬到 2× 后边缘 ≈2px，且阈值比对不再有系统性偏移。
      const sc = item.spec.scale || 1;
      const w = Math.round(item.size[0] * sc), h = Math.round(item.size[1] * sc);
      if (!item.slot || item.slot.w < w + 2 || item.slot.h < h + 2) {
        item.slot = this._alloc(w, h);
        item.dirty = true;
      }
      if (!item.dirty) continue;
      const s = item.slot;
      const ctx = this.ctx;
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(s.x, s.y, s.w, s.h);
      ctx.translate(s.x + 1, s.y + 1);
      item.spec.draw(ctx, w, h, sc);
      ctx.restore();
      item.dirty = false;
      item.lastQuad = item.quad;
      upload = true;
    }
    if (upload) {
      gl.bindTexture(gl.TEXTURE_2D, this.tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.canvas);
    }
    return this.items;
  }
}
