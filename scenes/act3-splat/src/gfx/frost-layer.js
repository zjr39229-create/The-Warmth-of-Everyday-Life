// 可复用毛玻璃层：DOM 侧只提供“屏幕空间的形状遮罩”，模糊与合成都在 WebGL 后处理里做。
// 形状画在 mask atlas（1024²）里，遮罩坐标就是屏幕 CSS px → 合成时按每个元素的屏幕矩形取 alpha，
// 因此不存在 CSS mask/clipPath/backdrop-filter 的偏移与静默降级问题。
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
   *   rect: {x,y,w,h} 屏幕 CSS px（左上角原点）
   *   draw(ctx, rect): 在 ctx 里以“屏幕 CSS px”坐标绘制形状（内部已 translate 到元素左上角）
   *   opacity / milk / blur: 合成参数
   */
  set(id, spec) {
    let item = this.items.find(i => i.id === id);
    if (!item) {
      item = { id, slot: null, dirty: true, lastRect: null, lastAt: -1 };
      this.items.push(item);
    }
    item.spec = spec;
    if (spec.rebuild) item.dirty = true;
    const r = spec.rect;
    const last = item.lastRect;
    if (!last || Math.abs(last.x - r.x) > 1.5 || Math.abs(last.y - r.y) > 1.5
      || Math.abs(last.w - r.w) > 2 || Math.abs(last.h - r.h) > 2) {
      item.dirty = true;
    }
    item.rect = r;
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

  /** 每帧调用：需要的遮罩重建（屏幕矩形变化 / dirty）→ 上传 atlas */
  prepare(time) {
    const gl = this.gl;
    let uploadAll = false;
    for (const item of this.items) {
      const r = item.rect;
      if (!r || !item.spec || !item.spec.draw) continue;
      if (!item.slot || item.slot.w < r.w + 2 || item.slot.h < r.h + 2) {
        item.slot = this._alloc(r.w, r.h);
        item.dirty = true;
        uploadAll = true; // 新槽位：整张 atlas 重新上传最稳
      }
      if (!item.dirty) continue;
      const s = item.slot;
      const ctx = this.ctx;
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(s.x, s.y, s.w, s.h);
      ctx.beginPath(); ctx.rect(s.x, s.y, s.w, s.h); ctx.clip();
      ctx.translate(s.x - r.x + 1, s.y - r.y + 1);
      item.spec.draw(ctx, r);
      ctx.restore();
      item.dirty = false;
      uploadAll = true;
    }
    if (uploadAll) {
      gl.bindTexture(gl.TEXTURE_2D, this.tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.canvas);
    }
    return this.items;
  }
}
