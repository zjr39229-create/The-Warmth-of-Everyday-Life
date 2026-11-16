// 手机系统外壳：状态栏 + 通知横幅 + 当前应用。
// 电量与时间来自 story.js；消息来自 messages.js。

import { useCallback, useEffect, useRef, useState } from 'react';
import { QQ_CONTENT as C } from './content.js';
import { QQApp } from './QQApp.jsx';
import { story } from '../story.js';
import { messages } from '../messages.js';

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

export function PhoneOS() {
  const [view, setView] = useState('home');
  const [groupId, setGroupId] = useState(C.notification.groupId);
  const [banner, setBanner] = useState(null);
  const [live, setLive] = useState(() => story.snapshot);
  const [, forceUpdate] = useState(0);
  const bannerTimer = useRef(null);
  const revealTimer = useRef(null);
  const [reveal, setReveal] = useState(null);

  // 订阅故事时钟（电量 / 手机上的时间）
  useEffect(() => story.subscribe(setLive), []);

  // 订阅消息：刷新界面 + 同步未确认数给 debuff + 新任务弹横幅
  useEffect(() => {
    let lastUnread = messages.unread;
    const unsub = messages.subscribe(() => {
      story.setUnread(messages.unread);
      if (messages.unread > lastUnread && messages.lastPush) {
        const g = C.groups.find((x) => x.id === messages.lastPush.groupId);
        setBanner({
          title: g ? g.name : 'QQ',
          body: messages.lastPush.text,
          groupId: messages.lastPush.groupId,
          at: Date.now(),
        });
        if (bannerTimer.current) clearTimeout(bannerTimer.current);
        bannerTimer.current = setTimeout(() => setBanner(null), 7000);
      }
      lastUnread = messages.unread;
      forceUpdate((n) => n + 1);
    });
    story.setUnread(messages.unread);
    return unsub;
  }, []);

  // 低电量提醒 + 关机
  useEffect(() => {
    story.onLowBattery = (pct) => {
      setBanner({ title: '电量不足', body: `剩余 ${pct}%，建议尽快充电。`, sys: true });
    };
    story.onDead = () => document.body.classList.add('phone-dead');
    return () => {
      story.onLowBattery = null;
      story.onDead = null;
    };
  }, []);

  // revealFrom = null 正常打开；传数字则从该条数开始逐条揭示（过场用）
  const openGroup = useCallback((id, revealFrom = null) => {
    setGroupId(id);
    setView('chat');
    setBanner(null);

    // 点进含未浏览噪音消息的会话 → 扣 0.2% 一次
    const fresh = messages.openNoise(id);
    if (fresh > 0) story.spendMessage('noise');

    if (revealTimer.current) {
      clearInterval(revealTimer.current);
      revealTimer.current = null;
    }
    if (revealFrom == null) {
      setReveal(null);
      return;
    }
    const total = messages.listOf(id).length;
    let n = revealFrom;
    setReveal(n);
    revealTimer.current = setInterval(() => {
      n++;
      setReveal(n);
      if (n >= total) {
        clearInterval(revealTimer.current);
        revealTimer.current = null;
        setReveal(null);
      }
    }, 800);
  }, []);

  const back = useCallback(() => setView('home'), []);

  const ack = useCallback((msgId) => {
    if (messages.ack(msgId)) story.spendMessage('task');
  }, []);

  // C：删除 = 先确认（清未读/扣电语义不变）再移除这条消息
  const del = useCallback((msgId) => {
    if (messages.ack(msgId)) story.spendMessage('task');
    messages.remove(msgId);
  }, []);

  // 给外部（剧本 / 调试）用的入口
  useEffect(() => {
    window.__QQ = {
      messages,
      push: (groupId, msg) => messages.push(groupId, msg),
      ack: (id) => ack(id),
      del: (id) => del(id),
      open: (id, revealFrom) => openGroup(id || C.notification.groupId, revealFrom ?? null),
      close: () => {
        setView('home');
        setBanner(null);
      },
    };
    return () => {
      if (bannerTimer.current) clearTimeout(bannerTimer.current);
      if (revealTimer.current) clearInterval(revealTimer.current);
    };
  }, [openGroup, ack, del]);

  const dim = live.battery <= 10 && !live.dead;
  const dead = live.dead;

  return (
    <div className={`qq-screen${dim ? ' qq-dim' : ''}${dead ? ' qq-dead' : ''}`}>
      <StatusBar time={live.clock} battery={live.battery} />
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
          导致玩家点返回却点到了横幅（"手机点不动"的另一个来源）。
          进聊天时 openGroup 已经 setBanner(null)，这里再按 view 兜一层。 */}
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
