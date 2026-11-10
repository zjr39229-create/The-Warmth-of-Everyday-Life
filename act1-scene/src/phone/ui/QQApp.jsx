// QQ 界面：会话列表 / 聊天 / 收到确认。
// 数据来自 messages.js（动态），文案来自 content.js。

import { useEffect, useRef } from 'react';
import { QQ_CONTENT as C } from './content.js';

function Avatar({ color, glyph, size = 50 }) {
  return (
    <div className="qq-avatar" style={{ background: color, width: size, height: size, borderRadius: size * 0.3 }}>
      {glyph}
    </div>
  );
}

function Home({ onOpen, messages }) {
  return (
    <div className="qq-home">
      <div className="qq-nav">
        <div className="qq-title">{C.labels.appTitle}</div>
      </div>
      <div className="qq-search">{C.labels.searchHint}</div>
      <div className="qq-list">
        {C.groups.map((g) => {
          const unread = messages.unreadOf(g.id);
          return (
            <button className="qq-item" key={g.id} onClick={() => onOpen(g.id)}>
              <Avatar color={g.color} glyph={g.glyph} />
              <div className="qq-item-main">
                <div className="qq-item-name">
                  {g.name}
                  {g.members ? <span className="qq-item-count">（{g.members}）</span> : null}
                </div>
                <div className="qq-item-sub">{messages.lastOf(g.id)}</div>
              </div>
              <div className="qq-item-right">
                <div className="qq-item-time">{messages.lastTime(g.id)}</div>
                {unread > 0 && <div className="qq-badge">{unread}</div>}
              </div>
            </button>
          );
        })}
      </div>
      <div className="qq-tabbar">
        <div className="qq-tab on">{C.labels.tabChats}</div>
        <div className="qq-tab">{C.labels.tabContacts}</div>
        <div className="qq-tab">{C.labels.tabMe}</div>
      </div>
    </div>
  );
}

function Chat({ groupId, onBack, onAck, messages, reveal }) {
  const group = C.groups.find((g) => g.id === groupId);
  const all = messages.listOf(groupId);
  const msgs = reveal == null ? all : all.slice(0, reveal);
  const scroller = useRef(null);

  useEffect(() => {
    if (scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight;
  }, [groupId, msgs.length]);

  if (!group) return null;
  return (
    <div className="qq-chat">
      <div className="qq-chat-head">
        <button className="qq-back" onClick={onBack}>
          ‹ {C.labels.back}
        </button>
        <div className="qq-chat-title">{group.name}</div>
        <div className="qq-chat-count">{group.members || ''}</div>
      </div>

      <div className="qq-msgs" ref={scroller}>
        {msgs.map((m) => (
          <div className={`qq-msg${m.me ? ' me' : ''}`} key={m.id}>
            {!m.me && (
              <Avatar color={m.kind === 'task' ? group.color : '#4b5563'} glyph={(m.from || '?').slice(0, 1)} size={36} />
            )}
            <div className="qq-msg-body">
              <div className="qq-msg-meta">
                <span className="qq-msg-from">{m.me ? C.me.name : m.from}</span>
              </div>
              <div className={`qq-bubble${m.kind === 'task' ? ' task' : ''}`}>{m.text}</div>
              {m.kind === 'task' && (
                <button className={`qq-ack${m.acked ? ' done' : ''}`} disabled={m.acked} onClick={() => onAck(m.id)}>
                  {m.acked ? C.labels.acked : C.labels.ack}
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function QQApp({ view, groupId, messages, onOpen, onBack, onAck, reveal }) {
  return view === 'chat' ? (
    <Chat groupId={groupId} onBack={onBack} onAck={onAck} messages={messages} reveal={reveal} />
  ) : (
    <Home onOpen={onOpen} messages={messages} />
  );
}
