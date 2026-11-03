import { config } from "../config";
import { canSend, type Stage } from "../app/story";

export interface StoryActions {
  start(): void;
  dismiss(): void;
  advance(): void;
  retry(): void;
  fallback(): void;
  restart(): void;
}

/** Scene-owned DOM is replaced on exit; no global listeners or animation loops. */
export function mountStoryView(
  overlay: HTMLElement,
  app: HTMLElement,
  stage: Stage,
  started: boolean,
  remaining: number,
  reduced: boolean,
  actions: StoryActions,
): void {
  if (!started) {
    overlay.innerHTML =
      '<section class="intro"><p class="eyebrow">一次短暂的停留</p><h1>生活，<br>还在屏幕之外。</h1><p>晚课结束。今晚的事，好像才刚开始。</p><button id="start">走出教室 ↗</button><p class="note">声音可随时开启 · 支持触屏与方向键</p></section>';
    overlay.querySelector("#start")!.addEventListener("click", () => {
      actions.start();
    });
    return;
  }
  if (stage === "corridor") {
    overlay.innerHTML = `<section class="phone"><div class="phone-top">21:08 <span>${remaining * 3}%</span></div><p class="eyebrow">今晚，还没结束</p><h2>待处理</h2><div id="messages"></div><p class="note">左右划走消息，或点击“已读”</p></section>`;
    const messages = overlay.querySelector("#messages")!;
    config.messages
      .slice(config.messages.length - remaining)
      .forEach((message, index) => {
        const card = document.createElement("article");
        card.className = "message";
        const text = document.createElement("p");
        text.textContent = message;
        if (index === 1) text.classList.add("blurred");
        const button = document.createElement("button");
        button.textContent = "已读";
        let dismissed = false;
        const dismiss = () => {
          if (dismissed || stage !== "corridor") return;
          dismissed = true;
          actions.dismiss();
          card.remove();
          app.animate(
            [{ filter: "contrast(1.15)" }, { filter: "contrast(1)" }],
            reduced ? 0 : 160,
          );
        };
        button.addEventListener("click", dismiss);
        let startX = 0;
        card.addEventListener("pointerdown", (event) => {
          if ((event.target as HTMLElement).closest("button")) return;
          startX = event.clientX;
          card.setPointerCapture(event.pointerId);
        });
        card.addEventListener("pointerup", (event) => {
          if (
            card.hasPointerCapture(event.pointerId) &&
            Math.abs(event.clientX - startX) > 55
          )
            dismiss();
        });
        card.append(text, button);
        messages.append(card);
      });
  } else if (stage === "blackout") {
    overlay.innerHTML =
      '<section class="loading"><p>屏幕暗下来了。</p><p id="load-status" class="note"></p><button id="retry">重新加载</button><button id="fallback">以图片继续</button></section>';
    overlay.querySelector("#retry")!.addEventListener("click", () => {
      actions.retry();
    });
    overlay.querySelector("#fallback")!.addEventListener("click", () => {
      actions.fallback();
    });
  } else if (stage === "market") {
    overlay.innerHTML =
      '<section class="market-controls"><p>在这里，坐一会儿。</p><p class="note">向两侧移动目光，停留片刻。触屏拖动，键盘使用方向键。</p><button id="return">回到此刻 ↗</button></section>';
    overlay
      .querySelector("#return")!
      .addEventListener("click", actions.advance);
  } else if (stage === "ending") {
    overlay.innerHTML =
      '<form class="phone"><div class="phone-top">21:12 <span>⚡ 正在充电</span></div><p class="note">接上充电宝，回到教学楼的走廊。</p><h2>朋友</h2><article class="message">出来吃宵夜吗？</article><label for="reply">你的回复</label><input id="reply" maxlength="120" placeholder="好，走吧" autocomplete="off"><button type="submit">发送 ↗</button></form>';
    const input = overlay.querySelector<HTMLInputElement>("input")!;
    let composing = false;
    input.addEventListener("compositionstart", () => {
      composing = true;
    });
    input.addEventListener("compositionend", () => {
      composing = false;
    });
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && (event.isComposing || composing))
        event.preventDefault();
    });
    overlay.querySelector("form")!.addEventListener("submit", (event) => {
      event.preventDefault();
      if (canSend(input.value, composing)) actions.advance();
      else input.focus();
    });
  } else {
    overlay.innerHTML =
      '<section class="outro"><p class="eyebrow">市井烟火 · 百味人间</p><h1>此刻，<br>人间还亮着灯。</h1><p>走出去，赴一个普通的约。</p><button id="restart">再看一次 ↗</button></section>';
    overlay.querySelector("#restart")!.addEventListener("click", () => {
      actions.restart();
    });
  }
}
