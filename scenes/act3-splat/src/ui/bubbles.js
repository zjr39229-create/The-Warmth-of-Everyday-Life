// 朋友 / 我方消息气泡：世界坐标锚点 → 每帧投影到屏幕，始终面向相机（billboard）。
// 文字是 DOM（永远清晰），气泡本体有弹簧弹出 / 漂移 / 退场。
export class Bubbles {
  constructor(root, camera) {
    this.root = root;
    this.camera = camera;
    this.items = [];
  }

  /**
   * @param {object} opts { text, world:[x,y,z], mine?:boolean, kind?:'text'|'typing', bob?:number }
   */
  add(opts) {
    const wrap = document.createElement('div');
    wrap.className = 'bwrap' + (opts.mine ? ' mine' : '') + (opts.kind === 'typing' ? ' typing' : '');
    const b = document.createElement('div');
    b.className = 'bubble';
    if (opts.kind === 'typing') {
      b.innerHTML = '<span class="dots"><i></i><i></i><i></i></span>';
    } else {
      b.textContent = opts.text || '';
    }
    wrap.appendChild(b);
    this.root.appendChild(wrap);
    const item = {
      wrap, bubble: b,
      world: opts.world.slice(),
      base: opts.world.slice(),
      bob: opts.bob ?? 1,
      phase: Math.random() * Math.PI * 2,
      shown: false,
      out: false,
      visible: false,
      kind: opts.kind || 'text',
    };
    this.items.push(item);
    return item;
  }

  show(item) {
    if (!item || item.shown) return;
    item.shown = true;
    item.wrap.classList.add('on');
  }

  hide(item) {
    if (!item) return;
    item.out = true;
    item.wrap.classList.add('out');
    setTimeout(() => { item.wrap.style.display = 'none'; }, 900);
  }

  hideAll() {
    for (const it of this.items) this.hide(it);
  }

  setText(item, text) {
    if (!item) return;
    if (item.kind === 'typing') {
      item.kind = 'text';
      item.wrap.classList.remove('typing');
    }
    item.bubble.textContent = text;
  }

  setWorld(item, world) {
    item.base = world.slice();
  }

  /** 每帧：投影 + 缩放（以 720p / 0.32m 为基准的角尺寸恒定） */
  update(W, H, time, globalOpacity = 1) {
    for (const it of this.items) {
      if (it.out) continue;
      const bobY = Math.sin(time * 0.9 + it.phase) * 0.0045 * it.bob;
      const bobX = Math.cos(time * 0.7 + it.phase * 1.3) * 0.0030 * it.bob;
      const p = [it.base[0] + bobX, it.base[1] + bobY, it.base[2]];
      const pr = this.camera.project(p, W, H);
      if (pr.behind || globalOpacity <= 0.01) {
        it.wrap.style.display = 'none';
        it.visible = false;
        continue;
      }
      it.wrap.style.display = '';
      const s = (H / 720) * (0.32 / Math.max(0.12, pr.z));
      it.wrap.style.left = pr.x.toFixed(1) + 'px';
      it.wrap.style.top = pr.y.toFixed(1) + 'px';
      it.wrap.style.transform = `translate(-50%, -50%) scale(${s.toFixed(4)})`;
      it.bubble.style.opacity = it.shown ? '' : '0';
      it.wrap.style.opacity = String(globalOpacity);
      it.visible = true;
    }
  }
}
