// 手机系统外壳：状态栏 + 通知横幅 + 当前应用（QQ）。
//
// 数据面走 ui/data.js 的归一化适配层（不直接耦合 messages.js 的实现形态）：
//   · messages：unread / unreadOf / listOf / lastOf / lastTime / push / ack / remove /
//               openNoise / subscribe / lastPush
//   · clock   ：snapshot {battery, clock, dead} / subscribe / onLowBattery / onDead / setUnread
// 可以在 mount 时注入（新 App 推荐），否则用适配层默认解析。
//
// 对外兼容面（只读门禁/旧测试依赖）：window.__QQ
//   { messages, push, ack, del, open, close, notify }   与旧行为一致（不确定的先保留）
//
// 动效纪律（用户 R20）：只做位移 + 透明度，无弹跳/缩放/过冲；横幅 0.6s ease-out。
// 低电量"屏幕变暗"不在这里做 —— 那是 screen.js 的 DOM filter 曲线（唯一写者）。

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { QQ_CONTENT as C } from './content.js';
import { QQApp } from './QQApp.jsx';
import { resolveMessages, resolveClock } from './data.js';

function StatusBar({ time, battery }) {
  const low = battery <= 10;
  return (
    <div className="qq-status">
      <div className="qq-status-time">{time}</div>
      <div className="qq-status-right">
        <span className="qq-signal">
          <i /><i /><i /><i />
        </span>
        <span className="qq-5g">5G</span>
        <span className={`qq-batt${low ? ' low' : ''}`}>
          <span className="qq-batt-fill" style={{ width: Math.max(2, battery) + '%' }} />
        </span>
        <span className={`qq-batt-num${low ? ' low' : ''}`}>{battery}</span>
      </div>
    </div>
  );
}

function Banner({ data, onClick, onClose }) {
  if (!data) return null;
  return (
    <button className="qq-banner" onClick={onClick}>
      <div className={`qq-banner-icon${data.sys ? ' sys' : ''}`}>{data.sys ? '!' : 'Q'}</div>
      <div className="qq-banner-main">
        <div className="qq-banner-head">
          <span>{data.sys ? '系统' : 'QQ'}</span>
          <span>现在</span>
        </div>
        <div className="qq-banner-title">{data.title}</div>
        <div className="qq-banner-body">{data.body}</div>
      </div>
      <span
        className="qq-banner-x"
        onClick={(e) => {
          e.stopPropagation();
          onClose();
        }}
      >
        ×
      </span>
    </button>
  );
}

export function PhoneOS({ messages: messagesProp = null, clock: clockProp = null }) {
  // ★ useMemo：适配层会包一层归一化对象，不缓存的话每次 render 都是新引用 →
  //   订阅 effect 会被反复 cleanup/重订阅（消息漏横幅、定时器抖动）。
  const messages = useMemo(() => resolveMessages(messagesProp), [messagesProp]);
  const clock = useMemo(() => resolveClock(clockProp), [clockProp]);

  const [view, setView] = useState('home');
  const [groupId, setGroupId] = useState(C.notification.groupId);
  const [banner, setBanner] = useState(null);
  const [live, setLive] = useState(() => (clock.snapshot ? clock.snapshot : { battery: 21, clock: '18:30', dead: false }));
  const [, forceUpdate] = useState(0);
  const bannerTimer = useRef(null);
  const revealTimer = useRef(null);
  const mounted = useRef(true);
  const [reveal, setReveal] = useState(null);

  const clearBannerTimer = useCallback(() => {
    if (bannerTimer.current) { clearTimeout(bannerTimer.current); bannerTimer.current = null; }
  }, []);
  const clearRevealTimer = useCallback(() => {
    if (revealTimer.current) { clearInterval(revealTimer.current); revealTimer.current = null; }
  }, []);

  // 订阅时钟（电量 / 手机上的时间）
  useEffect(() => {
    mounted.current = true;
    const unsub = typeof clock.subscribe === 'function' ? clock.subscribe((s) => setLive(s)) : () => {};
    return () => { mounted.current = false; if (typeof unsub === 'function') unsub(); };
  }, [clock]);

  // 订阅消息：刷新界面 + 新消息弹横幅（同一队列、同一时序，剧情消息不走特殊路径）。
  // ★ 不依赖 messages.lastPush（契约 §15.3 不保证它）：按"每个会话的消息条数增量"判定新消息，
  //   这样 phone-control 换成纯类实现后横幅也不会失效；noise 类不弹（避免干扰）。
  useEffect(() => {
    if (!messages || typeof messages.subscribe !== 'function') return undefined;
    const groupIds = C.groups.map((g) => g.id);
    const lengths = new Map();
    for (const id of groupIds) lengths.set(id, messages.listOf(id).length);
    const unsub = messages.subscribe(() => {
      if (!mounted.current) return;
      let hit = null;
      for (const id of groupIds) {
        const list = messages.listOf(id);
        const len = list.length;
        const prev = lengths.get(id) ?? 0;
        if (len > prev && list[len - 1]) hit = { groupId: id, msg: list[len - 1] };
        lengths.set(id, len);
      }
      // round4：所有消息（task / story / noise）统一走同一条横幅路径，不再对 noise/story 特殊过滤
      if (hit && hit.msg) {
        const g = C.groups.find((x) => x.id === hit.groupId);
        setBanner({
          title: g ? g.name : 'QQ',
          body: hit.msg.text,
          kind: hit.msg.kind,
          ackable: hit.msg.ackable,
          groupId: hit.groupId,
          at: Date.now(),
        });
        clearBannerTimer();
        bannerTimer.current = setTimeout(() => { if (mounted.current) setBanner(null); }, 7000);
      }
      if (typeof clock.setUnread === 'function') clock.setUnread(messages.unread);
      forceUpdate((n) => n + 1);
    });
    if (typeof clock.setUnread === 'function') clock.setUnread(messages.unread);
    return () => { if (typeof unsub === 'function') unsub(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages]);

  // 低电量提醒 + 关机
  useEffect(() => {
    const prevLow = clock.onLowBattery;
    clock.onLowBattery = (pct) => {
      if (!mounted.current) return;
      setBanner({ title: '电量不足', body: `剩余 ${Math.max(1, Math.round(pct))}%，建议尽快充电。`, sys: true });
      clearBannerTimer();
      bannerTimer.current = setTimeout(() => { if (mounted.current) setBanner(null); }, 6000);
    };
    const prevDead = clock.onDead;
    clock.onDead = () => {
      // round4：低电量/时间到 **不再把 UI 整层隐藏**（用户看到"直接全黑/聊天窗口没东西"）。
      // 低电量只由 screen.js 的亮度曲线变暗；真正的黑场只由 trip 的 finale.hardCut() 负责。
      try { document.body.classList.remove('phone-dead'); } catch (e) { /* 无 body */ }
    };
    return () => {
      clock.onLowBattery = prevLow || null;
      clock.onDead = prevDead || null;
    };
  }, [clock, clearBannerTimer]);

  // 卸载清理（SwipeChat 的 setTimeout 泄漏同源问题：所有定时器必须清）
  useEffect(() => () => { clearBannerTimer(); clearRevealTimer(); }, [clearBannerTimer, clearRevealTimer]);

  // revealFrom = null 正常打开；传数字则从该条数开始逐条揭示（过场用）
  const openGroup = useCallback((id, revealFrom = null) => {
    const gid = id || C.notification.groupId;
    setGroupId(gid);
    setView('chat');
    setBanner(null);
    clearBannerTimer();

    // 点进含未浏览噪音消息的会话 → 结算噪音（旧行为保留；电量语义已由时间曲线接管）
    const fresh = messages.openNoise(gid);
    if (fresh > 0 && typeof clock.spendMessage === 'function') clock.spendMessage('noise');

    clearRevealTimer();
    if (revealFrom == null) {
      setReveal(null);
      return;
    }
    const total = messages.listOf(gid).length;
    let n = Math.min(revealFrom, total);
    setReveal(n);
    revealTimer.current = setInterval(() => {
      if (!mounted.current) { clearRevealTimer(); return; }
      n++;
      setReveal(n);
      if (n >= total) { clearRevealTimer(); setReveal(null); }
    }, 800);
  }, [messages, clock, clearBannerTimer, clearRevealTimer]);

  const back = useCallback(() => setView('home'), []);

  const ack = useCallback((msgId) => {
    if (messages.ack(msgId) && typeof clock.spendMessage === 'function') clock.spendMessage('task');
  }, [messages, clock]);

  // C：删除 = 先确认（清未读语义不变）再移除这条消息
  const del = useCallback((msgId) => {
    if (messages.ack(msgId) && typeof clock.spendMessage === 'function') clock.spendMessage('task');
    messages.remove(msgId);
  }, [messages, clock]);

  // 给外部（剧本 / 调试 / 旧门禁）用的兼容入口；行为与旧 __QQ 一致
  useEffect(() => {
    window.__QQ = {
      messages: messages.raw || messages,
      push: (groupId, msg) => messages.push(groupId, msg),
      ack: (id) => ack(id),
      del: (id) => del(id),
      open: (id, revealFrom) => openGroup(id || C.notification.groupId, revealFrom == null ? null : revealFrom),
      close: () => {
        setView('home');
        setBanner(null);
        clearBannerTimer();
      },
      // 旧测试里 window.__QQ.notify() 期望"来一条通知/横幅"：等价于推一条系统通知消息
      notify: (title, body) => {
        const msg = messages.push(C.notification.groupId, {
          from: '辅导员',
          kind: 'task',
          text: body || (title ? `${title}：${C.notification.body}` : C.notification.body),
        });
        return msg;
      },
      isOpen: () => view === 'chat',
    };
    return () => { /* window.__QQ 留给页面生命周期，不主动删（旧门禁可能在卸载后读） */ };
  }, [messages, ack, del, openGroup, view, clearBannerTimer]);

  const dead = !!(live && live.dead);
  const battery = live && Number.isFinite(live.battery) ? live.battery : 21;
  const clockText = (live && live.clock) || '18:30';

  return (
    <div className={`qq-screen${dead ? ' qq-dead' : ''}`}>
      <StatusBar time={clockText} battery={battery} />
      <div className="qq-surface">
        <QQApp
          view={view}
          groupId={groupId}
          messages={messages}
          onOpen={openGroup}
          onBack={back}
          onAck={ack}
          onDelete={del}
          reveal={reveal}
        />
      </div>
      {/* 横幅只在列表页显示：聊天页的顶部有返回按钮，横幅（z=20）会压在它上面，
          导致玩家点返回却点到横幅（"手机点不动"的另一个来源）。 */}
      {view === 'home' && (
        <Banner
          data={banner}
          onClick={() => (banner && banner.sys ? setBanner(null) : openGroup(banner?.groupId || C.notification.groupId))}
          onClose={() => setBanner(null)}
        />
      )}
      <div className="qq-homebar" />
    </div>
  );
}
