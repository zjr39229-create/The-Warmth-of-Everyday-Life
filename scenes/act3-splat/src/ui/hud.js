// 调试 HUD（默认隐藏；?hud=1 才显示。外壳也不认识这些 id，互不影响）
export class Hud {
  constructor(el) {
    this.el = el;
    this.lines = [];
  }
  set(lines) {
    this.lines = lines;
    this.el.textContent = lines.join('\n');
  }
}
