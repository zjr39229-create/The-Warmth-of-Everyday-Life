// QQ 界面：会话列表 / 聊天 / 滑动确认。
// B1：按真机 QQ 深色模式截图（docs/refs/qq-list.jpg / qq-chat.jpg）排版，
//     逻辑画布 412×892，原图 1200×2670 = 2.91×。
// 数据来自 messages（ui/data.js 归一化面），文案来自 content.js。
//
// 2026-11-17 精修：
//   · 任务消息保留「收到」显式按钮（设计 §5.2：确认才算已读）+ 左滑「已读/删除」两条路
//     都走同一个 ack 链（messages.ack），语义单一；
//   · 只做位移/透明度动效（页面 CSS 已收口），组件内不写内联动画；
//   · 会话行/消息行的 key 稳定，不做逐帧重建。

import { useEffect, useRef } from 'react';
import { QQ_CONTENT as C } from './content.js';
import { isAckable, useChatSwipe } from './SwipeChat.jsx';

const STROKE = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.7,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
};

/** 线性图标（QQ 底栏/输入栏用的都是 1.5~1.8px 描边线性图标） */
function Icon({ name, size = 22 }) {
  const common = { width: size, height: size, viewBox: '0 0 24 24', ...STROKE };
  switch (name) {
    case 'chats':
      return (
        <svg {...common}>
          <path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v7A2.5 2.5 0 0 1 17.5 16H10l-4 3.2V16H6.5A2.5 2.5 0 0 1 4 13.5z" />
        </svg>
      );
    case 'channels':
      return (
        <svg {...common}>
          <path d="M9.5 4 7.8 20M16.2 4l-1.7 16M4.6 9h15M3.9 15h15" />
        </svg>
      );
    case 'contacts':
      return (
        <svg {...common}>
          <circle cx="12" cy="8" r="3.4" />
          <path d="M5.2 19.4c.7-3.3 3.4-5.2 6.8-5.2s6.1 1.9 6.8 5.2" />
        </svg>
      );
    case 'dynamic':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="8.4" />
          <path d="M14.9 9.1 12 12l-2.9 2.9M14.9 9.1l-1.6 6.5-1.3-3.6-3.6-1.3z" />
        </svg>
      );
    case 'search':
      return (
        <svg {...common}>
          <circle cx="10.6" cy="10.6" r="6.1" />
          <path d="m15.2 15.2 4.2 4.2" />
        </svg>
      );
    case 'plus':
      return (
        <svg {...common}>
          <path d="M12 4.6v14.8M4.6 12h14.8" />
        </svg>
      );
    case 'chevron':
      return (
        <svg {...common}>
          <path d="m9 5 7 7-7 7" />
        </svg>
      );
    case 'back':
      return (
        <svg {...common}>
          <path d="M14.8 5 7.6 12l7.2 7" />
        </svg>
      );
    case 'mute':
      return (
        <svg {...common} width={16} height={16} viewBox="0 0 24 24">
          <path d="M6 9.5a6 6 0 0 1 12 0v4.2l1.6 2.6H4.4L6 13.7z" />
          <path d="M4.2 4.2 19.8 19.8" />
        </svg>
      );
    case 'mic':
      return (
        <svg {...common}>
          <rect x="9.2" y="3.4" width="5.6" height="10.2" rx="2.8" />
          <path d="M6.4 11.4a5.6 5.6 0 0 0 11.2 0M12 17v3.4" />
        </svg>
      );
    case 'image':
      return (
        <svg {...common}>
          <rect x="3.6" y="5" width="16.8" height="14" rx="3" />
          <circle cx="8.6" cy="10" r="1.5" />
          <path d="m4.6 16.4 4.6-4.2 3.4 3.1 2.7-2.4 4.1 3.6" />
        </svg>
      );
    case 'camera':
      return (
        <svg {...common}>
          <path d="M4.2 8.4h3.1l1.3-2h6.8l1.3 2h3.1v9.4a1.8 1.8 0 0 1-1.8 1.8H6a1.8 1.8 0 0 1-1.8-1.8z" />
          <circle cx="12" cy="13" r="3.2" />
        </svg>
      );
    case 'wave':
      return (
        <svg {...common}>
          <path d="M4 12h1.6M7 8.6v6.8M10 5.8v12.4M13 8v8M16 9.6v4.8M19 11.2v1.6" />
        </svg>
      );
    case 'smile':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="8.4" />
          <path d="M8.9 14.2c.8 1.1 1.9 1.7 3.1 1.7s2.3-.6 3.1-1.7M9.4 9.6h.01M14.6 9.6h.01" />
        </svg>
      );
    default:
      return null;
  }
}

function Avatar({ color, glyph, size = 50 }) {
  return (
    <div
      className="qq-avatar"
      style={{ background: color, width: size, height: size, borderRadius: '50%', fontSize: size * 0.42 }}
    >
      {glyph}
    </div>
  );
}

function Home({ onOpen, messages }) {
  const unreadAll = messages.unread;
  return (
    <div className="qq-home">
      {/* 头部：头像 + 昵称（离线版）+ 在线胶囊 + 右侧大＋ */}
      <div className="qq-topbar">
        <div className="qq-me">
          <div className="qq-me-ava">
            <span>鱼</span>
            <i className="qq-online-dot" />
          </div>
          <div className="qq-me-info">
            <div className="qq-me-nick">
              {C.header.nick}
              <span className="qq-me-offline">{C.header.offline}</span>
            </div>
            <div className="qq-me-pills">
              <span className="qq-pill qq-pill-online">
                <i /> {C.header.online}
              </span>
              <span className="qq-pill">
                <i className="qq-pill-dot" /> {C.header.onlineCount}
              </span>
            </div>
          </div>
        </div>
        <button className="qq-add">{C.header.add}</button>
      </div>

      {/* 搜索：圆角胶囊，占位居中（真机 QQ 就是居中） */}
      <div className="qq-search">
        <Icon name="search" size={20} />
        <span>{C.labels.searchHint}</span>
      </div>

      {/* 已登录设备行 */}
      <div className="qq-pad">
        <span className="qq-pad-ico">
          <Icon name="chats" size={18} />
        </span>
        <span className="qq-pad-text">{C.padLogin}</span>
        <span className="qq-pad-chev">
          <Icon name="chevron" size={16} />
        </span>
      </div>

      <div className="qq-list">
        {C.groups.map((g) => {
          const unread = messages.unreadOf(g.id);
          return (
            <button className="qq-item" key={g.id} onClick={() => onOpen(g.id)}>
              <div className="qq-item-ava">
                <Avatar color={g.color} glyph={g.glyph} size={52} />
                {unread > 0 && <span className="qq-badge">{unread > 99 ? '99+' : unread}</span>}
              </div>
              <div className="qq-item-main">
                <div className="qq-item-name">
                  {g.name}
                  {g.members ? <span className="qq-item-count">({g.members})</span> : null}
                </div>
                <div className="qq-item-sub">{messages.lastOf(g.id)}</div>
              </div>
              <div className="qq-item-right">
                <div className="qq-item-time">{messages.lastTime(g.id)}</div>
                <span className="qq-item-mute">
                  <Icon name="mute" />
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {/* 底部 4 tab（真机 QQ：消息 / 频道 / 联系人 / 动态） */}
      <div className="qq-tabbar">
        <div className="qq-tab on">
          <span className="qq-tab-ico">
            <Icon name="chats" size={25} />
            {unreadAll > 0 && <span className="qq-tab-badge">{unreadAll > 99 ? '99+' : unreadAll}</span>}
          </span>
          <span className="qq-tab-label">{C.labels.tabChats}</span>
        </div>
        <div className="qq-tab">
          <span className="qq-tab-ico"><Icon name="channels" size={25} /></span>
          <span className="qq-tab-label">{C.labels.tabChannels}</span>
        </div>
        <div className="qq-tab">
          <span className="qq-tab-ico"><Icon name="contacts" size={25} /></span>
          <span className="qq-tab-label">{C.labels.tabContacts}</span>
        </div>
        <div className="qq-tab">
          <span className="qq-tab-ico"><Icon name="dynamic" size={25} /></span>
          <span className="qq-tab-label">{C.labels.tabMe}</span>
        </div>
      </div>
    </div>
  );
}

// 聊天页：任务消息「收到」按钮 + 左滑「已读/删除」（滑到底直接确认），右滑 = 返回。
// 手势全部在 useChatSwipe 里（锁轴/跟手/回弹/阈值），这里只负责结构和样式。
// round4：消息是否可「已阅/删除」只看数据面 ackable（phone-control 唯一真相源）；
// 老数据回退到 kind===task；noise/story 一律没有动作层，但聊天/列表/横幅照常展示。
function Chat({ groupId, onBack, onAck, onDelete, messages, reveal }) {
  const group = C.groups.find((g) => g.id === groupId);
  const all = messages.listOf(groupId);
  const msgs = reveal == null ? all : all.slice(0, reveal);
  const scroller = useRef(null);
  const rootRef = useRef(null);
  const swipe = useChatSwipe({ rootRef, onBack, onAck, onDelete, enabled: reveal == null });
  const hasUnacked = msgs.some((m) => isAckable(m) && !m.acked);
  const unread = messages.unreadOf(groupId);

  useEffect(() => {
    if (scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight;
  }, [groupId, msgs.length]);

  if (!group) return null;
  return (
    <div className="qq-chat" ref={rootRef}>
      <div className="qq-chat-head">
        <button className="qq-back" onClick={onBack}>
          <Icon name="back" size={24} />
        </button>
        {unread > 0 && <span className="qq-chat-unread">{unread}</span>}
        <div className="qq-chat-title">
          {group.name}
          {group.members ? <span className="qq-chat-members">({group.members})</span> : null}
        </div>
        <span className="qq-chat-ico">{C.labels.chatHelp}</span>
        <span className="qq-chat-ico qq-chat-menu">{C.labels.chatMenu}</span>
      </div>

      <div className="qq-msgs" ref={scroller}>
        {!msgs.length && <div className="qq-empty">{C.labels.emptyChat}</div>}
        {hasUnacked && <div className="qq-swipe-hint">{C.labels.swipeHint}</div>}
        {msgs.map((m) => (
          <div className="qq-msg-wrap" key={m.id} {...swipe.rowAttrs(m)}>
            {isAckable(m) && !m.acked && (
              <div className="qq-swipe-actions">
                <button className="qq-swipe-act read" onClick={() => onAck(m.id)}>
                  {C.labels.read}
                </button>
                <button className="qq-swipe-act del" onClick={() => onDelete(m.id)}>
                  {C.labels.del}
                </button>
              </div>
            )}
            <div className="qq-swipe-content">
              <div className={`qq-msg${m.me ? ' me' : ''}`}>
                {!m.me && (
                  <div className="qq-msg-ava">
                    <Avatar color={isAckable(m) ? group.color : '#4b5563'} glyph={(m.from || '?').slice(0, 1)} size={38} />
                  </div>
                )}
                <div className="qq-msg-body">
                  <div className="qq-msg-meta">
                    <span className="qq-msg-from">{m.me ? C.me.name : m.from}</span>
                    {m.time ? <span className="qq-msg-time">{m.time}</span> : null}
                  </div>
                  <div className={`qq-bubble${isAckable(m) ? ' task' : ''}`}>{m.text}</div>
                  {/* 设计 §5.2：任务消息带「收到」按钮，确认才算已读（与左滑走同一条 ack 链） */}
                  {isAckable(m) && !m.acked && (
                    <button className="qq-ack-btn" onClick={() => onAck(m.id)}>
                      {C.labels.ack}
                    </button>
                  )}
                  {isAckable(m) && m.acked && <span className="qq-acked">{C.labels.acked}</span>}
                </div>
              </div>
            </div>
            {isAckable(m) && !m.acked && <span className="qq-stamp">{C.labels.read}</span>}
          </div>
        ))}
      </div>

      {/* 底部输入栏：结构照 QQ，但整体禁用（第三幕才真的打字） */}
      <div className="qq-composer">
        <div className="qq-input-row">
          <div className="qq-input">{C.labels.inputPlaceholder}</div>
          <button className="qq-send" disabled>{C.labels.send}</button>
        </div>
        <div className="qq-icorow">
          <span className="qq-ico"><Icon name="mic" size={24} /></span>
          <span className="qq-ico"><Icon name="image" size={24} /></span>
          <span className="qq-ico"><Icon name="camera" size={24} /></span>
          <span className="qq-ico"><Icon name="wave" size={24} /></span>
          <span className="qq-ico"><Icon name="smile" size={24} /></span>
          <span className="qq-ico"><Icon name="plus" size={24} /></span>
        </div>
      </div>
    </div>
  );
}

export function QQApp({ view, groupId, messages, onOpen, onBack, onAck, onDelete, reveal }) {
  return view === 'chat' ? (
    <Chat groupId={groupId} onBack={onBack} onAck={onAck} onDelete={onDelete} messages={messages} reveal={reveal} />
  ) : (
    <Home onOpen={onOpen} messages={messages} />
  );
}
