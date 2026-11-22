// 所有 QQ 相关的文案都集中在这里。
// 改文字只改这个文件，组件里不允许出现中文字面量。

export const QQ_CONTENT = {
  me: { name: '我' },

  // B1：按真机 QQ 深色模式截图（docs/refs/qq-list.jpg / qq-chat.jpg）还原的头部文案。
  // 尺寸按 412 逻辑宽等比换算（原图 1200×2670 = 2.91×）。
  header: {
    nick: 'Hahn123',
    offline: '（离线版）',
    online: '在线 - 4G',
    onlineCount: '1人在线',
    add: '＋',
  },
  padLogin: '已登录 Pad',

  notification: {
    groupId: 'g1',
    title: 'whucs本科通知群',
    body: '辅导员：20届全国大学生软件创新大赛已正式开赛',
  },

  // 会话列表。task: true 的会话里的消息需要点「收到」
  groups: [
    { id: 'g1', name: 'whucs本科通知群', members: 386, color: '#3b82f6', glyph: '本', task: true },
    { id: 'f1', name: '林小雨', color: '#a855f7', glyph: '林', private: true },
    { id: 'g2', name: 'whucs0班通知群', members: 42, color: '#22c55e', glyph: '班', task: true },
    { id: 'g3', name: '26-计组', members: 128, color: '#f97316', glyph: '计', task: true },
    { id: 'g4', name: '26-离散', members: 96, color: '#06b6d4', glyph: '离', task: true },
    { id: 'g5', name: '26-大物', members: 112, color: '#eab308', glyph: '物', task: true },
    { id: 'g6', name: '26-毛概', members: 120, color: '#ef4444', glyph: '毛', task: true },
    { id: 'g7', name: '贰杯大赛', members: 7, color: '#8b5cf6', glyph: '贰', task: true },
    { id: 'g8', name: '26-面向对象', members: 88, color: '#14b8a6', glyph: '面', task: true },
  ],

  chats: {
    g1: [],
    f1: [],
    g3: [
      // R14【5】：这条助教 seed 消息必须能像任务消息一样左滑「已读/收到」完成 ack。
      // 数据面直接声明 ackable=true（kind 仍 noise：不计 unread、不触发剧情/未读 debuff）；
      // messages store 对 ackable seed 落实 ack/删除语义，UI 一律只看 msg.ackable（无特殊 case）。
      { from: '助教', kind: 'noise', ackable: true, text: '课件已经传到群里了，自己下载。' },
    ],
    g7: [
      { from: '谭小心', kind: 'noise', text: '有人还没交呢，我看到了啊。' },
    ],
  },

  // 会陆续推给玩家的任务消息（循环取用，maxTasks 封顶）
  taskPool: [
    { group: 'g1', from: '辅导员', text: '20届全国大学生软件创新大赛已正式开赛，该项赛事系我校的国家级竞赛项目（保研赛事的B类赛事），请辅导员转发消息给学生@全体成员' },
    { group: 'g1', from: '辅导员', text: '武汉大学计算机学院2025-2026学年本科生专项奖学金评选通知' },
    { group: 'g1', from: '辅导员', text: '请告知学生全国大学生数学竞赛的准考证打印通道已开启。学生可登录赛氪网打印。@全体成员' },
    { group: 'g2', from: '班长-靳小轩', text: '明天的选举十分重要，请大家务必参加' },
    { group: 'g2', from: '文体-赵小泽', text: '请以上同学今晚之前写一下加油稿，辛苦大家' },
    { group: 'g3', from: '助教', text: '第四章作业已经发布，请及时提交作业' },
    { group: 'g3', from: '张老师', text: '下周四进行期中考试，时长90min@全体成员' },
    { group: 'g4', from: '王老师', text: '下周四两点进行期中考试，考到函数@全体成员' },
    { group: 'g5', from: '赵老师', text: '明天上午的课程继续上到12点' },
    { group: 'g5', from: '赵老师', text: '下周日下午进行期中考试，期中考试会计入期末成绩' },
    { group: 'g6', from: '李老师', text: '第8、9周进行随堂展示，请各小组尽快准备好内容' },
    { group: 'g7', from: '谭小心', text: '注意明晚10点就截止提交了，还没有交的组抓紧时间了' },
    { group: 'g8', from: '周老师', text: '本周作业已经布置，请于下次上课前提交，邮件不符合格式将影响平时成绩' },
  ],

  // 通知频率：前期稀疏，后期密集
  scheduler: {
    maxTasks: 13,
    phases: [
      { until: 30, every: 22 },
      { until: 90, every: 16 },
      { until: 150, every: 11 },
      { until: 9999, every: 8 },
    ],
  },

  labels: {
    appTitle: '消息',
    searchHint: '搜索',
    back: '返回',
    ack: '收到',
    acked: '已读',
    ackedNote: '你已确认该通知',
    emptyChat: '暂无消息',
    // C：滑动确认（替换掉原来的「收到」按钮）
    read: '已读',
    del: '删除',
    swipeHint: '左滑消息可标记已读　·　右滑返回',
    // B1：底部 4 tab（真机 QQ：消息 / 频道 / 联系人 / 动态）
    tabChats: '消息',
    tabChannels: '频道',
    tabContacts: '联系人',
    tabMe: '动态',
    // 聊天页底部输入栏（禁用态，第三幕才真的打字）
    inputPlaceholder: '发送消息',
    send: '发送',
    chatHelp: '?',
    chatMenu: '☰',
    mute: '消息免打扰',
  },
};
