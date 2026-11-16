// 场景标题「市井烟火」：DOM + CSS 过渡（宋体字体栈，见 styles.css）。
import { emit, AUDIO } from '../core/bus.js';

export class Title {
  constructor(el) {
    this.el = el;
  }
  show() {
    if (this.el.classList.contains('show')) return;
    this.el.classList.add('show');
    emit(AUDIO.TITLE, {});
  }
  hide() {
    this.el.classList.remove('show');
  }
}
