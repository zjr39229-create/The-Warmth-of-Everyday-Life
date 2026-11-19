// 聊天页滑动手势（C）：左滑逐条消息「已读/删除」+ 右滑返回。
//
// 语义：滑动完成 = 该条任务消息「已确认」（等价于点「收到」），走同一条 ack 链
// （messages.ack），所以未读 debuff / 电量预算的行为完全不变。
//
// 为什么手势用"原生 addEventListener"而不是 React 的 onPointerDown props：
//   实测在 640×360 真 GPU 下，React props + setPointerCapture 的实现里右滑到一半 pointerup
//   会丢（.qq-chat 的 transform 卡在 35px 不返回列表）。改成 root 上 pointerdown +
//   window 上 pointermove/up/cancel 后，即使 capture 丢了、指针移出元素，松手也一定收到。
//
// 为什么用一个状态机而不是给每条消息绑一套：
//   同一个指针要先判断意图（纵向滚动 / 行左滑 / 页面右滑返回），三者互斥，
//   必须在一次 pointerdown 里锁轴：位移 > 8px 且 |dx| > |dy|*1.15 才判横向，
//   纵向直接放行给原生滚动（touch-action: pan-y）。
//
// 2026-11-17 修复（recon 03 §3.9 / §3.12 同类问题）：
//   ① 确认动画的两个 setTimeout（430/470ms）没有清理 → 组件卸载/连滑时泄漏并操作已卸载 DOM。
//      现在统一进 timers Set，卸载/新 commit 时 clearTimeout；
//   ② 吸附回弹的 cubic-bezier 有 y>1（.22,1.15 / .22,1.05 = 过冲）→ 违反"无回弹"纪律，
//      统一改成 ease-out（.16,.84,.32,1）；
//   ③ pointerCapture 仍然只在锁轴判定为横向拖动之后才调（纯点击永不 capture，
//      否则会吞掉按钮 click —— "手机点不动"第一根因）；release 只对已 captured 的指针做。
import { useEffect, useRef } from 'react';

const AXIS_PX = 8; // 锁轴阈值（逻辑 px）
const REVEAL_W = 144; // 露出动作按钮的位移
const COMMIT_PX = 172; // 一次滑到底 = 直接确认
const FLING_V = 0.55; // px/ms，快速甩
const BACK_PX = 90; // 右滑返回距离
const RUBBER = 0.3;
// 统一的 ease-out（无回弹、无过冲；与 page.html 的动效纪律一致）
const EASE = 'cubic-bezier(.16,.84,.32,1)';
const eventX = (event) => event.phoneX ?? event.clientX;
const eventY = (event) => event.phoneY ?? event.clientY;
export const isAckable = (message) => message?.ackable ?? message?.kind === 'task';

export function useChatSwipe({ rootRef, onBack, onAck, onDelete, enabled = true }) {
  const drag = useRef(null); // 当前手势
  const openEl = useRef(null); // 当前滑开着的那条消息内容层
  const timers = useRef(new Set()); // 待触发的确认动画定时器（卸载必须清）

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return undefined;

    const later = (fn, ms) => {
      const id = setTimeout(() => { timers.current.delete(id); fn(); }, ms);
      timers.current.add(id);
      return id;
    };
    const clearTimers = () => {
      for (const id of timers.current) clearTimeout(id);
      timers.current.clear();
    };

    const rowOf = (target) => (target && target.closest ? target.closest('.qq-msg-wrap') : null);

    const setX = (el, x, dur) => {
      if (!el) return;
      el.style.transition = dur ? `transform ${dur}ms ${EASE}` : 'none';
      el.style.transform = `translate3d(${x}px,0,0)`;
    };

    const closeOpen = () => {
      if (openEl.current) {
        openEl.current.closest('.qq-msg-wrap')?.classList.remove('open');
        setX(openEl.current, 0, 190);
      }
      openEl.current = null;
    };

    const onDown = (e) => {
      if (!enabled) return;
      if (e.target.closest && e.target.closest('.qq-swipe-act')) return; // 点按钮走 click
      if (e.button !== undefined && e.button !== 0) return;
      const wrap = rowOf(e.target);
      if (openEl.current && (!wrap || wrap.querySelector('.qq-swipe-content') !== openEl.current)) closeOpen();
      drag.current = {
        startX: eventX(e),
        startY: eventY(e),
        mode: 'pending',
        wrap: (wrap && wrap.dataset.task === '1' && wrap.dataset.acked !== '1') ? wrap : null,
        pointerId: e.pointerId,
        lastX: eventX(e),
        lastT: performance.now(),
        vx: 0,
        captured: false,
      };
      if (drag.current.wrap) {
        drag.current.content = wrap.querySelector('.qq-swipe-content');
      }
      // ★ 这里**不能** setPointerCapture：
      //   capture 会把后续 pointerup/click 的目标重定向到 root，
      //   于是聊天页里任何普通按钮（返回、收到、列表项……）的 click 都到不了按钮上
      //   —— 这就是用户报的"手机点不动"。
      //   只在真正判定为横向拖动（onMove 锁轴后）才捕获；纯点击永不捕获。
    };

    const onMove = (e) => {
      const d = drag.current;
      if (!d || d.pointerId !== e.pointerId) return;
      const dx = eventX(e) - d.startX;
      const dy = eventY(e) - d.startY;
      const now = performance.now();

      if (d.mode === 'pending') {
        if (Math.abs(dx) < AXIS_PX && Math.abs(dy) < AXIS_PX) return;
        if (Math.abs(dy) > Math.abs(dx) * 1.15) { d.mode = 'vertical'; return; } // 放行原生滚动
        if (dx < 0 && d.content) d.mode = 'row';
        else if (dx > 0) d.mode = 'back';
        else d.mode = 'none';
        // 判定为横向拖动之后才捕获指针：拖动此时已经明确要由我们接管，
        // 而纯点击（mode 一直 pending）不捕获 → 按钮的 click 保持原目标。
        if (e.isTrusted && (d.mode === 'row' || d.mode === 'back') && !d.captured) {
          try { root.setPointerCapture(e.pointerId); d.captured = true; } catch (_) { /* 忽略 */ }
        }
        // round4：动作层默认 visibility:hidden，只有本行真正在拖/打开/确认动画期间才可见
        if (d.mode === 'row' && d.wrap) d.wrap.classList.add('dragging');
      }

      if (d.mode === 'row') {
        const x = dx > -REVEAL_W ? dx : -REVEAL_W + (dx + REVEAL_W) * RUBBER;
        setX(d.content, Math.max(x, -REVEAL_W - 90), 0);
        if (e.cancelable) e.preventDefault();
      } else if (d.mode === 'back') {
        const x = dx < 60 ? dx : 60 + (dx - 60) * RUBBER;
        root.style.transition = 'none';
        root.style.transform = `translate3d(${x}px,0,0)`;
        root.style.opacity = String(Math.max(0.6, 1 - Math.abs(x) / 600));
        if (e.cancelable) e.preventDefault();
      }

      // 速度用 16ms 下限做除数：真实指针事件间隔约 16ms，合成事件里间隔可能 ~0ms，
      // 不设下限会把"慢拖"算成"高速甩"，导致阈值误判。
      d.vx = (eventX(e) - d.lastX) / Math.max(16, now - d.lastT);
      d.lastX = eventX(e);
      d.lastT = now;
    };

    const onUp = (e) => {
      const d = drag.current;
      drag.current = null;
      if (!d || d.pointerId !== e.pointerId) return;
      if (d.wrap) d.wrap.classList.remove('dragging');
      const dx = eventX(e) - d.startX;
      const vx = d.vx || 0;

      if (d.mode === 'row') {
        const slide = Math.min(0, dx);
        // 阈值"距离优先"：确认要求 slide ≤ -COMMIT_PX；甩速只在已经滑到
        // 0.9×露出宽度之后才算数（否则合成事件的极短间隔会把 -90px 误判成确认）。
        const commit = slide <= -COMMIT_PX || (slide <= -REVEAL_W * 0.9 && vx <= -FLING_V);
        if (commit) {
          const content = d.content;
          d.wrap.classList.add('committing');
          setX(content, -240, 180);
          const id = d.wrap.dataset.msgid;
          // 定时器进 Set：组件卸载/再次 commit 时统一清理，避免操作已卸载 DOM
          later(() => { if (typeof onAck === 'function') onAck(id); }, 430);
          later(() => { d.wrap.classList.add('acked'); }, 470);
        } else if (slide <= -REVEAL_W * 0.55) {
          d.wrap.classList.add('open');
          openEl.current = d.content;
          setX(d.content, -REVEAL_W, 190);
        } else {
          d.wrap.classList.remove('open');
          if (openEl.current === d.content) openEl.current = null;
          setX(d.content, 0, 190);
        }
      } else if (d.mode === 'back') {
        const go = dx > BACK_PX || vx > 0.5;
        root.style.transition = `transform ${go ? 200 : 220}ms ${EASE}, opacity ${go ? 200 : 220}ms ease`;
        if (go) {
          root.style.transform = 'translate3d(412px,0,0)';
          root.style.opacity = '0.4';
          later(() => { if (typeof onBack === 'function') onBack(); }, 190);
        } else {
          root.style.transform = 'translate3d(0,0,0)';
          root.style.opacity = '1';
        }
      }
      try { if (d.captured) root.releasePointerCapture(e.pointerId); } catch (_) { /* 忽略 */ }
    };

    const onCancel = (e) => {
      const d = drag.current;
      drag.current = null;
      if (!d) return;
      if (d.wrap) d.wrap.classList.remove('dragging');
      try { if (d.captured) root.releasePointerCapture(e.pointerId); } catch (_) { /* 忽略 */ }
      if (d.content) setX(d.content, 0, 190);
      if (d.mode === 'back') {
        root.style.transition = `transform 200ms ${EASE}, opacity 200ms ease`;
        root.style.transform = 'translate3d(0,0,0)';
        root.style.opacity = '1';
      }
    };

    root.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    return () => {
      root.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      clearTimers();
      drag.current = null;
      openEl.current = null;
    };
  }, [enabled, onAck, onBack, rootRef]);

  return {
    handlers: {}, // 手势走原生监听，不再需要 React props
    rowAttrs: (m) => ({
      'data-msgid': m.id,
      'data-task': isAckable(m) ? '1' : '0',
      'data-acked': isAckable(m) && m.acked ? '1' : '0',
    }),
  };
}
