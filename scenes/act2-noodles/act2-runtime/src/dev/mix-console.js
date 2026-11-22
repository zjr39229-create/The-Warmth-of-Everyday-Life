// 音量调参台（默认界面就挂，不是 ?tune=* 后面的那种）
//
// 为什么放默认界面：串联三幕时外壳只启动**默认前端**（不带参数），这一轮要按"接进外壳以后
// 到底多响"来调 —— 所以面板必须默认在。`?mix=0`（或 `?hud=0`）可以关掉，出图用。
//
// 层级（和调音台一样，**先总后分**）：
//   总控（最上面，直接作用于第二幕全部声音）
//     · 总音量  → CONFIG.mix.master × 引擎 master（audio.json 的 0.8）
//     · 总压低  → 乘在每一次声音锁的"压低量"上（聆听 + 吃面都走这一条）
//     · 总淡化  → 乘在所有淡入淡出时长上（bed 的斜坡 / 声音锁进出 / 吃面·聆听的切口 / 公交进出场）
//   分段
//     ① 背景音  → audio.json 的 beds.street.* + quality.*
//     ② 吃面    → 每一口各自的 gain / fadeIn / fadeOut + 环境压低
//     ③ 聆听    → 五段各自的 gain + **低切（频率 / Q）** + 切口软硬 + 压低/压入/放开
//     ④ 公交    → 总音量 + 三趟各自 + 进场/出场
//
// **立刻播放**：每组都有 ▶，不用等剧情（不用真吃、不用走到 NPC 跟前、不用等车）。
//   聆听 / 吃面 的 ▶ 还会**照着正片一起做声音锁**（压 → 播 → 放），所以"环境压低 / 压入 / 放开"
//   这几条也能直接用耳朵对。背景音是 ▶ S0 / ▶ S3（切 clarity 听"闷"和"开"两头）。
//
// 每个滑条下面那行小字是"配得不好 / 配得好"：小：… ｜ 大：…
//
// 改完的值**自动存 localStorage**（刷新/重开不丢）；[复制 JSON] 给出按**文件**分组的参数块，
// 交给 DSH 直接落盘；[重置] 回到面板打开时的值。

const CSS = `
#mixc{position:fixed;left:10px;bottom:10px;width:330px;max-height:78vh;overflow-y:auto;z-index:55;
  background:rgba(9,11,13,.93);color:#cfd6d3;border:1px solid #2a3138;border-radius:5px;
  padding:8px 10px 10px;font:12px/1.45 Consolas,"Microsoft YaHei",monospace;user-select:none}
#mixc .hd{display:flex;justify-content:space-between;align-items:center;color:#dfe;letter-spacing:.06em;
  cursor:pointer;position:sticky;top:-8px;background:rgba(9,11,13,.97);padding:2px 0 4px;z-index:3}
#mixc .hd small{color:#7f8c8a;font-size:10px;letter-spacing:0;font-weight:400}
#mixc .live{color:#9fb;font-size:10px;margin:2px 0 6px;white-space:pre-line;border-bottom:1px solid #232a30;padding-bottom:5px}
#mixc .master{border:1px solid #2c3a35;border-radius:4px;background:rgba(20,30,27,.5);padding:4px 7px 6px;margin-bottom:4px}
#mixc .master .cap{color:#9ecfbc;font-size:10px;letter-spacing:.08em;margin:2px 0 0}
#mixc details{margin:5px 0 0;border-top:1px solid #232a30;padding-top:5px}
#mixc summary{cursor:pointer;color:#cfe;font-size:11px;letter-spacing:.05em;outline:none;list-style:none}
#mixc summary::-webkit-details-marker{display:none}
#mixc summary:before{content:"▸ ";color:#6f7f7b}
#mixc details[open] summary:before{content:"▾ "}
#mixc .row{display:flex;align-items:center;gap:5px;margin:5px 0 0}
#mixc .row label{flex:0 0 96px;color:#9aa8a5;font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#mixc .row input[type=range]{flex:1;min-width:50px;height:14px}
#mixc .row .v{flex:0 0 50px;text-align:right;color:#e8f0ec;font-size:11px}
#mixc .hint{color:#77837f;font-size:9.5px;line-height:1.3;margin:1px 0 0 2px}
#mixc .sub{color:#8ea09a;font-size:10px;letter-spacing:.06em;margin:7px 0 0}
#mixc .pv{display:flex;flex-wrap:wrap;gap:4px;margin:5px 0 0 0}
#mixc .pv button{margin:0;padding:2px 7px;font-size:10px;background:#16202a;border-color:#2d3b46;color:#bfe}
#mixc button{background:#1b2228;color:#cfe;border:1px solid #303a42;border-radius:3px;
  padding:3px 8px;margin:8px 6px 0 0;font:11px Consolas,monospace;cursor:pointer}
#mixc button:hover{background:#243039}
#mixc .play{flex:0 0 20px;padding:0 0 1px;margin:0;height:17px;line-height:15px;text-align:center;
  font-size:10px;background:#16202a;border-color:#2d3b46;color:#bfe}
#mixc .play:hover{background:#22303a}
#mixc textarea{width:100%;height:56px;margin-top:6px;background:#0d1114;color:#bcd;border:1px solid #2a3138;
  border-radius:3px;font:10px/1.4 Consolas,monospace;resize:vertical;box-sizing:border-box}
`;

const num = (v, d) => (Number.isFinite(+v) ? +v : d);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const storeKey = 'act2.mix.v1';

export function mountMixConsole({ CONFIG, audio, QS }) {
  if (typeof document === 'undefined') return null;
  const S = CONFIG.story && CONFIG.story.data;
  const EAT = CONFIG.eat;
  const VA = CONFIG.vehicleAudio;
  const MIX = CONFIG.mix || (CONFIG.mix = { master: 1, duck: 1, fade: 1 });
  const Q = () => (audio.manifest && audio.manifest.quality) || {};
  const BEDS = () => (audio.manifest && audio.manifest.beds) || [];
  const BED = (id = 'street') => BEDS().find((b) => b.id === id) || {};
  const fadeK = () => Math.max(0.05, num(MIX.fade, 1));
  const push = () => { if (audio.applyQuality) audio.applyQuality(); };

  // ---------------------------------------------------------------- 立刻播放
  let preview = null;
  let previewDucked = false;
  const release = (sec) => {
    if (!previewDucked) return;
    previewDucked = false;
    audio.duck(1, sec);
  };
  const stopPreview = () => {
    if (!preview) return;
    try { audio.stopWindow(preview); } catch (e) { /* ignore */ }
    preview = null;
    release(0.4);
  };
  const playNow = async (opts, tag, { duckTo = null, duckIn = 0.25, duckOut = 0.6 } = {}) => {
    stopPreview();
    try { await audio.backend.unlock?.(); } catch (e) { /* ignore */ }
    // 只在这条通道没被正片压着的时候才自己压（别把正在进行的聆听踩乱）
    if (duckTo != null && audio.duckNow > 0.99) {
      audio.duck(duckTo, duckIn);          // 引擎自己会乘总控的 fade
      previewDucked = true;
    }
    console.log('[mix] ▶', tag, opts);
    try {
      const h = await audio.playWindow({
        ...opts,
        onEnded: () => { release(duckOut); },
      });
      preview = h || null;
    } catch (e) { console.warn('[mix] 试听失败', e); }
  };

  const SLOT_NAME = {
    'auntie-1': '阿姨 1（第一次）', 'auntie-2': '阿姨 2（第二次）',
    'pair-1': '黄袄+蓝袄 1', 'pair-2': '黄袄+蓝袄 2', 'child-1': '小孩',
  };
  const SLOT_HINT = {
    'auntie-1': '小：第一次听就糊 ｜ 大：比阿姨 2 还响（导演要它更小）',
    'auntie-2': '小：第二次听没劲 ｜ 大：压过第一次',
    'pair-1': '小：两个人像在嘀咕 ｜ 大：盖过阿姨',
    'pair-2': '小：20 s 长段太轻 ｜ 大：比 pair-1 响太多',
    'child-1': '小：小孩喊不出来 ｜ 大：原文件就最响，再推会扎',
  };
  const slots = (S.listen && S.listen.slots) || [];
  const takes = (EAT.audio && EAT.audio.takes) || [];

  // ---------------------------------------------------------------- 参数表
  const items = [];
  const add = (g, it) => { items.push({ group: g, ...it }); return it; };

  // 0) 总控
  add('master', {
    key: 'mix.master', label: '总音量', min: 0, max: 1.5, step: 0.01, fmt: 2,
    get: () => num(MIX.master, 1),
    set: (v) => { MIX.master = v; if (audio.applyMix) audio.applyMix(); },
    hint: '小：整幕偏轻，得把系统音量推满 ｜ 大：糊成一团，还容易削',
    exp: (o, v) => setPath(o['config.js'], 'mix.master', v),
  });
  add('master', {
    key: 'mix.duck', label: '总压低', min: 0, max: 1.6, step: 0.01, fmt: 2,
    get: () => num(MIX.duck, 1),
    set: (v) => { MIX.duck = v; },
    hint: '小：台词浮不出来（环境压不狠）｜ 大：一说话世界就没了',
    exp: (o, v) => setPath(o['config.js'], 'mix.duck', v),
  });
  add('master', {
    key: 'mix.fade', label: '总淡化', min: 0.25, max: 4, step: 0.05, fmt: 2,
    get: () => num(MIX.fade, 1),
    set: (v) => { MIX.fade = v; },
    hint: '小：什么都硬切，咔咔的 ｜ 大：全都糊在一起，没咬合',
    exp: (o, v) => setPath(o['config.js'], 'mix.fade', v),
  });

  // ① 背景音
  add('bed', {
    key: 'bed.gain', label: '音量', min: 0, max: 5, step: 0.05, fmt: 2,
    get: () => num(BED().gain, 2), set: (v) => { BED().gain = v; },
    hint: '小：S0 空得慌，像没开声 ｜ 大：台词一出来就被盖住',
    exp: (o, v) => setPath(o['audio.json'], 'beds.street.gain', v),
  });
  add('bed', {
    key: 'bed.fade', label: '淡入淡出', min: 0, max: 5, step: 0.1, fmt: 1, unit: 's',
    get: () => num(BED().fade, 1.2), set: (v) => { BED().fade = v; },
    hint: '短：换档时"啪"地冒出来 ｜ 长：吃完半口了还没起来',
    exp: (o, v) => setPath(o['audio.json'], 'beds.street.fade', v),
  });
  add('bed', {
    key: 'bed.lp', label: '闷（S0 低通）', min: 200, max: 4000, step: 25, fmt: 0, unit: 'Hz',
    get: () => num(((Q().lowpass || {}).freq || [])[0], 800),
    set: (v) => { const q = Q(); if (q.lowpass && q.lowpass.freq) { q.lowpass.freq[0] = v; push(); } },
    hint: '高：不够懵，像正常逛街 ｜ 低：只剩轰隆，听不出是街',
    exp: (o, v) => { const f = ((Q().lowpass || {}).freq) || []; setPath(o['audio.json'], 'quality.lowpass.freq', [v, num(f[1], 18000)]); },
  });
  add('bed', {
    key: 'bed.crush', label: '噪点（干湿）', min: 0, max: 1, step: 0.01, fmt: 2,
    get: () => num(((Q().crush || {}).mix || [])[0], 0.45),
    set: (v) => { const q = Q(); if (q.crush && q.crush.mix) { q.crush.mix[0] = v; push(); } },
    hint: '小：太干净，不像摔过 ｜ 大：像坏收音机，脏得抢戏',
    exp: (o, v) => { const m = ((Q().crush || {}).mix) || []; setPath(o['audio.json'], 'quality.crush.mix', [v, num(m[1], 0)]); },
  });
  add('bed', {
    key: 'bed.flutter', label: '晃（眩晕）', min: 0, max: 0.4, step: 0.01, fmt: 2,
    get: () => num(((Q().flutter || {}).depth || [])[0], 0.12),
    set: (v) => { const q = Q(); if (q.flutter && q.flutter.depth) { q.flutter.depth[0] = v; push(); } },
    hint: '小：太清醒 ｜ 大：像晕船，画面还没转人先晕',
    exp: (o, v) => { const d = ((Q().flutter || {}).depth) || []; setPath(o['audio.json'], 'quality.flutter.depth', [v, num(d[1], 0)]); },
  });

  // ② 吃面：三口全部拆开（音量 / 淡入 / 淡出）+ 环境压低
  takes.forEach((t, i) => {
    const sub = i === 0 ? '第 1 口（最密，压低过）' : (i === 1 ? '第 2 口' : '第 3 口（"舒服的基准"）');
    if (i === 0) add('eat', { sub });
    add('eat', {
      key: `eat.gain.${i}`, label: `${i + 1} 音量`, min: 0, max: 1, step: 0.01, fmt: 2, play: i,
      get: () => num(t.gain, 0.3), set: (v) => { t.gain = v; },
      hint: i === 0 ? '小：第一口没咬上 ｜ 大：比后面几口还响（现在故意压过）'
        : (i === 1 ? '小：第二口断层 ｜ 大：盖过第三口' : '小：最后一口没劲 ｜ 大：扎；它是基准，动它要三思'),
      exp: (o, v) => setPath(o['eat-config.js'], `audio.takes.${i}.gain`, v),
    });
    add('eat', {
      key: `eat.fadeIn.${i}`, label: `${i + 1} 淡入`, min: 0, max: 3, step: 0.05, fmt: 2, unit: 's',
      get: () => num(t.fadeIn, 0), set: (v) => { t.fadeIn = v; },
      hint: '短：起音"啪"一下 ｜ 长：咬下去半天才出声',
      exp: (o, v) => setPath(o['eat-config.js'], `audio.takes.${i}.fadeIn`, v),
    });
    add('eat', {
      key: `eat.fadeOut.${i}`, label: `${i + 1} 淡出`, min: 0, max: 3, step: 0.05, fmt: 2, unit: 's',
      get: () => num(t.fadeOut, 0), set: (v) => { t.fadeOut = v; },
      hint: '短：尾巴"咔"一下 ｜ 长：像被吸走，没咬感',
      exp: (o, v) => setPath(o['eat-config.js'], `audio.takes.${i}.fadeOut`, v),
    });
  });
  add('eat', {
    key: 'eat.duckTo', label: '环境压低', min: 0, max: 1, step: 0.01, fmt: 2,
    get: () => num(EAT.audio.duckTo, 0.45), set: (v) => { EAT.audio.duckTo = v; },
    hint: '大：嗦面被环境盖住 ｜ 小：一吃面世界突然空了',
    exp: (o, v) => setPath(o['eat-config.js'], 'audio.duckTo', v),
  });

  // ③ 聆听：五段各自 + 切口 + 压低/压入/放开
  //
  // 每段多一条"低切"：播放侧**一级高通**（`filter: { type:'highpass', freq, q }`），
  // 只改播放参数，音频文件一个字节不动（和嗦面那套 high-shelf 同一条规矩）。
  // 为什么要它：pair-1 / auntie-2 的原文件 70% 能量在 50 Hz 以下、峰在 11 Hz（空调/远处的
  // 低频嗡嗡），gain 一推，台词还没出来低频先顶上来了。0 Hz = 这一槽不开滤波。
  const hpf = (sl) => {
    const f = sl && sl.audio && sl.audio.filter;
    return f && f.type === 'highpass' && num(f.freq, 0) > 0 ? f : null;
  };
  const qMemo = new Map();   // 关着的时候先记着 Q，别让"拖 Q"把滤波顺手打开
  const setHpf = (sl, freq, q) => {
    if (!sl.audio) return;
    const hz = Math.round(num(freq, 0));
    if (!(hz > 0)) { delete sl.audio.filter; return; }
    sl.audio.filter = { type: 'highpass', freq: hz, q: Math.round(clamp(num(q, 0.7), 0.3, 6) * 100) / 100 };
  };
  slots.forEach((sl, i) => {
    add('listen', { sub: SLOT_NAME[sl.id] || sl.id });
    add('listen', {
      key: `listen.gain.${i}`, label: '音量', min: 0, max: 2.5, step: 0.01, fmt: 2, play: i,
      get: () => num(sl.audio && sl.audio.gain, 1),
      set: (v) => { if (sl.audio) sl.audio.gain = v; },
      hint: SLOT_HINT[sl.id] || '小：听不清 ｜ 大：比别的段响',
      exp: (o, v) => setPath(o['story-data.js'], `listen.slots.${i}.audio.gain`, v),
    });
    add('listen', {
      key: `listen.hpf.${i}`, label: '低切', min: 0, max: 200, step: 1, fmt: 0, unit: 'Hz', play: i,
      get: () => { const f = hpf(sl); return f ? num(f.freq, 0) : 0; },
      set: (v) => { const f = hpf(sl); setHpf(sl, v, f ? f.q : (qMemo.get(i) ?? 0.7)); },
      hint: '0 = 关 ｜ 小：嗡嗡还在（切不够）｜ 大：人声发薄，像隔着一层门',
      exp: (o) => setPath(o['story-data.js'], `listen.slots.${i}.audio.filter`, hpf(sl) || undefined),
    });
    add('listen', {
      key: `listen.hpq.${i}`, label: '低切 Q', min: 0.3, max: 4, step: 0.05, fmt: 2,
      get: () => { const f = hpf(sl); return f ? num(f.q, 0.7) : (qMemo.get(i) ?? 0.7); },
      set: (v) => {
        qMemo.set(i, v);
        const f = hpf(sl);
        if (f) setHpf(sl, f.freq, v);
      },
      hint: '小：过渡宽，切得软、听不出边 ｜ 大：截止点鼓个包，反而更"嗡"',
      exp: (o) => setPath(o['story-data.js'], `listen.slots.${i}.audio.filter`, hpf(sl) || undefined),
    });
  });
  add('listen', {
    key: 'listen.fadeMul', label: '切口软硬', min: 0.3, max: 3, step: 0.05, fmt: 2,
    get: () => num(S.listen.audio.fadeMul, 1), set: (v) => { S.listen.audio.fadeMul = v; },
    hint: '小：话头"啪"地切进来 ｜ 大：前半句被吃掉',
    exp: (o, v) => setPath(o['story-data.js'], 'listen.audio.fadeMul', v),
  });
  add('listen', {
    key: 'listen.duckTo', label: '环境压低', min: 0, max: 1, step: 0.01, fmt: 2,
    get: () => num(S.listen.audio.duckTo, 0.3), set: (v) => { S.listen.audio.duckTo = v; },
    hint: '大：台词浮不出来 ｜ 小：听的时候世界没了（pair-1 那段单独压到 0.18，不听这一行）',
    exp: (o, v) => setPath(o['story-data.js'], 'listen.audio.duckTo', v),
  });
  add('listen', {
    key: 'listen.duckInSec', label: '压入', min: 0, max: 2, step: 0.05, fmt: 2, unit: 's',
    get: () => num(S.listen.audio.duckInSec, 0.25), set: (v) => { S.listen.audio.duckInSec = v; },
    hint: '短：突然安静一下 ｜ 长：头几个字被盖住',
    exp: (o, v) => setPath(o['story-data.js'], 'listen.audio.duckInSec', v),
  });
  add('listen', {
    key: 'listen.duckOutSec', label: '放开', min: 0, max: 3, step: 0.05, fmt: 2, unit: 's',
    get: () => num(S.listen.audio.duckOutSec, 0.6), set: (v) => { S.listen.audio.duckOutSec = v; },
    hint: '短：话一停世界就弹回来 ｜ 长：拖泥带水',
    exp: (o, v) => setPath(o['story-data.js'], 'listen.audio.duckOutSec', v),
  });

  // ④ 公交
  add('bus', {
    key: 'bus.gain', label: '总音量', min: 0, max: 2, step: 0.05, fmt: 2,
    get: () => num(VA.gain, 1), set: (v) => { VA.gain = v; },
    hint: '小：车过去了没感觉 ｜ 大：盖住吃面',
    exp: (o, v) => setPath(o['config.js'], 'vehicleAudio.gain', v),
  });
  [0, 1, 2].forEach((i) => add('bus', {
    key: `bus.gains.${i}`, label: `第 ${i + 1} 趟`, min: 0, max: 1, step: 0.01, fmt: 2,
    get: () => num((VA.gains || [])[i], [0.2, 0.95, 0.6][i]), set: (v) => { if (VA.gains) VA.gains[i] = v; },
    hint: i === 0 ? '第 1 趟要"不注意就过去了"（三趟一个循环）'
      : (i === 1 ? '第 2 趟是主力，可以最响' : '第 3 趟收一半，别抢戏'),
    exp: (o, v) => setPath(o['config.js'], `vehicleAudio.gains.${i}`, v),
  }));
  add('bus', {
    key: 'bus.fadeIn', label: '进场', min: 0, max: 2, step: 0.05, fmt: 2, unit: 's',
    get: () => num(VA.fadeIn, 0.45), set: (v) => { VA.fadeIn = v; },
    hint: '短：硬切"噗"一下 ｜ 长：车还没到声先起',
    exp: (o, v) => setPath(o['config.js'], 'vehicleAudio.fadeIn', v),
  });
  add('bus', {
    key: 'bus.fadeOut', label: '出场', min: 0, max: 3, step: 0.05, fmt: 2, unit: 's',
    get: () => num(VA.fadeOut, 0.9), set: (v) => { VA.fadeOut = v; },
    hint: '短：尾巴"咔"一下 ｜ 长：车没走远声先没了',
    exp: (o, v) => setPath(o['config.js'], 'vehicleAudio.fadeOut', v),
  });

  // ---------------------------------------------------------------- 试听实现
  const previewEat = (i) => {
    const t = takes[i];
    if (!t) return;
    const f = fadeK();
    playNow({
      src: t.src, from: t.from, dur: t.dur, gain: num(t.gain, 0.3),
      fadeIn: num(t.fadeIn, 0) * f, fadeOut: num(t.fadeOut, 0) * f,
      fadeShape: t.fadeShape || 'linear',
      tame: QS.get('eatFx') !== '0' ? (t.tame || null) : null,
      filter: QS.get('eatFx') !== '0' ? (t.filter || null) : null,
      exempt: true,
    }, `吃面 · 第 ${i + 1} 口`, {
      duckTo: num(EAT.audio.duckTo, 0.45),
      duckIn: num(EAT.audio.duckInSec, 0.25),
      duckOut: num(EAT.audio.duckOutSec, 0.6),
    });
  };

  const previewListen = (i) => {
    const a = slots[i] && slots[i].audio;
    if (!a || !a.src) return;
    const f = num(S.listen.audio.fadeMul, 1) * fadeK();
    playNow({
      src: a.src, from: a.from || 0, dur: a.dur ?? null,
      gain: num(a.gain, 1),
      fadeIn: (a.fadeIn || 0) * f, fadeOut: (a.fadeOut ?? 0.04) * f,
      filter: a.filter || undefined,        // 有的槽要切掉低频轰鸣（和正片同一条链路）
      exempt: true,
    }, `聆听 · ${SLOT_NAME[slots[i].id] || slots[i].id}`, {
      // 槽自己带了 duckTo 就用它的（pair-1 压得更狠），否则用全局的
      duckTo: a.duckTo != null ? num(a.duckTo, 0.3) : num(S.listen.audio.duckTo, 0.3),
      duckIn: num(S.listen.audio.duckInSec, 0.25),
      duckOut: num(S.listen.audio.duckOutSec, 0.6),
    });
  };

  const previewBus = (i) => {
    const g = VA.gains || [];
    const lv = (g.length ? num(g[i % g.length], 1) : 1) * num(VA.gain, 1);
    playNow({
      src: VA.src, from: VA.from ?? 0, dur: VA.dur ?? null, gain: lv,
      fadeIn: num(VA.fadeIn, 0) * fadeK(), fadeOut: num(VA.fadeOut, 0) * fadeK(),
    }, `公交 · 第 ${i + 1} 趟`);
  };

  // 背景音：不另放一条（会绕开质感链），直接把引擎切到 S0 / S3 两头听
  const previewBed = (clarity) => {
    stopPreview();
    audio.duck(1, 0.2);
    audio.setClarity(clarity);
    console.log('[mix] ▶ 背景音 clarity =', clarity);
  };

  // ---------------------------------------------------------------- 渲染
  const el = document.createElement('div');
  el.id = 'mixc';
  document.head.insertAdjacentHTML('beforeend', `<style>${CSS}</style>`);
  document.body.appendChild(el);

  const groups = [
    { id: 'bed', title: '背景音（环境床）', open: true },
    { id: 'eat', title: '吃面（嗦面，三口拆开）', open: false },
    { id: 'listen', title: '聆听（NPC 台词，五段拆开）', open: false },
    { id: 'bus', title: '公交（校车经过）', open: false },
  ];

  el.innerHTML = `<div class="hd"><span>音量 MIX · 第二幕</span><small id="mixc-fold">收起</small></div>
    <div class="live" id="mixc-live">–</div>
    <div class="master" id="mixc-master"></div>`;
  const body = document.createElement('div');
  el.appendChild(body);

  const rows = [];
  const fmtOf = (it) => (x) => x.toFixed(it.fmt) + (it.unit ? ' ' + it.unit : '');

  // 一行滑条（总控和分段共用）
  const makeRow = (it) => {
    const row = document.createElement('div'); row.className = 'row';
    const lab = document.createElement('label'); lab.textContent = it.label; lab.title = it.key;
    const inp = document.createElement('input');
    inp.type = 'range'; inp.min = it.min; inp.max = it.max; inp.step = it.step;
    inp.value = clamp(it.get(), it.min, it.max);
    const v = document.createElement('span'); v.className = 'v';
    const fmt = fmtOf(it);
    v.textContent = fmt(+inp.value);
    inp.addEventListener('input', () => {
      it.set(+inp.value);
      v.textContent = fmt(+inp.value);
      save();
    });
    row.append(lab, inp, v);
    return { row, v, inp, fmt };
  };

  // 总控：固定在最上面，不折叠
  const masterBox = el.querySelector('#mixc-master');
  masterBox.innerHTML = '<div class="cap">总控 · 直接作用于第二幕全部声音</div>';
  for (const it of items.filter((x) => x.group === 'master')) {
    const { row, v, inp, fmt } = makeRow(it);
    masterBox.appendChild(row);
    if (it.hint) {
      const h = document.createElement('div'); h.className = 'hint'; h.textContent = it.hint;
      masterBox.appendChild(h);
    }
    rows.push({ it, inp, v, fmt });
  }

  const pvRow = (d, list) => {
    const w = document.createElement('div');
    w.className = 'pv';
    for (const b of list) {
      const btn = document.createElement('button');
      btn.textContent = b.label; btn.title = b.tip || '';
      btn.onclick = (e) => { e.preventDefault(); b.fn(); };
      w.appendChild(btn);
    }
    d.appendChild(w);
  };

  for (const g of groups) {
    const d = document.createElement('details');
    if (g.open) d.open = true;
    const s = document.createElement('summary');
    s.textContent = g.title;
    d.appendChild(s);

    if (g.id === 'bed') {
      pvRow(d, [
        { label: '▶ S0（闷）', fn: () => previewBed(0.05), tip: '把世界切到 S0：低通 935×2 + 噪点全开' },
        { label: '▶ S3（开）', fn: () => previewBed(1), tip: '把世界切到 S3：全开、干湿 0' },
      ]);
    }
    // 吃面 / 聆听的 ▶ 挂在**每一口 / 每一段**的行尾（见下面 makeRow 后面），这里不重复放一排。
    if (g.id === 'bus') {
      pvRow(d, [0, 1, 2].map((i) => ({ label: `▶ 第 ${i + 1} 趟`, fn: () => previewBus(i) })));
    }

    for (const it of items.filter((x) => x.group === g.id)) {
      if (it.sub) {
        const cap = document.createElement('div'); cap.className = 'sub'; cap.textContent = it.sub;
        d.appendChild(cap);
        continue;
      }
      const { row, v, inp, fmt } = makeRow(it);
      if (it.play != null) {
        const idx = it.play;
        const btn = document.createElement('button');
        btn.className = 'play'; btn.textContent = '▶'; btn.title = '立刻播放（带声音锁）';
        btn.onclick = (e) => { e.preventDefault(); (g.id === 'eat' ? previewEat : previewListen)(idx); };
        row.appendChild(btn);
      }
      d.appendChild(row);
      if (it.hint) {
        const h = document.createElement('div'); h.className = 'hint'; h.textContent = it.hint;
        d.appendChild(h);
      }
      rows.push({ it, inp, v, fmt });
    }
    body.appendChild(d);
  }

  // ---------------------------------------------------------------- 存档 / 重置 / 导出
  const defaults = {};
  for (const it of items) if (it.get) defaults[it.key] = it.get();

  const save = () => {
    try {
      const o = {};
      for (const it of items) if (it.get) o[it.key] = it.get();
      localStorage.setItem(storeKey, JSON.stringify(o));
    } catch (e) { /* 隐私模式：存不了就算了 */ }
  };

  const sync = () => {
    for (const { it, inp, v, fmt } of rows) {
      const x = clamp(it.get(), it.min, it.max);
      inp.value = x; v.textContent = fmt(x);
    }
  };

  try {
    const raw = localStorage.getItem(storeKey);
    const o = raw ? JSON.parse(raw) : null;
    if (o) for (const it of items) if (it.set && Number.isFinite(+o[it.key])) it.set(+o[it.key]);
  } catch (e) { /* ignore */ }
  sync();
  if (audio.applyMix) audio.applyMix();

  const bar = document.createElement('div');
  bar.style.marginTop = '8px';
  el.appendChild(bar);
  const btn = (label, fn, tip) => {
    const b = document.createElement('button');
    b.textContent = label; b.onclick = fn; if (tip) b.title = tip;
    bar.appendChild(b); return b;
  };

  const exportText = () => {
    const out = { 'audio.json': {}, 'eat-config.js': {}, 'story-data.js': {}, 'config.js': {} };
    for (const it of items) if (it.exp) it.exp(out, +(+it.get()).toFixed(4));
    return JSON.stringify(out, null, 2);
  };

  btn('复制 JSON', () => {
    const txt = exportText();
    console.log('[mix] 当前参数：\n' + txt);
    if (navigator.clipboard) navigator.clipboard.writeText(txt).catch(() => {});
    const ta = el.querySelector('textarea');
    if (ta) ta.value = txt;
  }, '按文件分组，交给 DSH 直接落盘');

  btn('重置', () => {
    for (const it of items) if (it.set) it.set(defaults[it.key]);
    if (audio.applyMix) audio.applyMix();
    try { localStorage.removeItem(storeKey); } catch (e) { /* ignore */ }
    sync();
  }, '回到面板打开时的值（存档也清掉）');

  btn('全收起', () => { for (const d of body.querySelectorAll('details')) d.open = false; });

  const ta = document.createElement('textarea');
  ta.spellcheck = false;
  ta.placeholder = '[复制 JSON] 的内容也会落到这里';
  el.appendChild(ta);

  // 顶部实时读数
  const live = el.querySelector('#mixc-live');
  const tick = () => {
    const info = audio.bedInfo ? audio.bedInfo() : [];
    const on = info.filter((r) => r.playing);
    const st = on.find((r) => r.id === 'street');
    live.textContent = (audio.unlocked ? '' : '（还没解锁音频：点一下画面）')
      + `在播 ${on.length}`
      + (st ? ` · 床 ${st.gain}` : '')
      + ` · 锁 ${(+audio.duckNow).toFixed(2)}`
      + ` · clarity ${(+audio.clarity).toFixed(2)}`
      + ` · 主 ${(+audio.master).toFixed(2)}`;
    setTimeout(tick, 700);
  };
  setTimeout(tick, 300);

  let folded = false;
  el.querySelector('.hd').addEventListener('click', () => {
    folded = !folded;
    for (const c of [masterBox, ...body.children, bar, ta]) c.style.display = folded ? 'none' : '';
    el.querySelector('#mixc-fold').textContent = folded ? '展开' : '收起';
  });

  return { el, exportText, sync, destroy: () => { stopPreview(); el.remove(); } };
}

// 'a.b.0.c' 形式写进导出对象；数字段自动建数组（和 audio.json / story-data 的结构对齐）
function setPath(root, path, value) {
  const keys = String(path).split('.');
  let o = root;
  for (let i = 0; i < keys.length - 1; i++) {
    const k = keys[i];
    const nextNumeric = /^\d+$/.test(keys[i + 1]);
    if (o[k] === undefined) o[k] = nextNumeric ? [] : {};
    o = o[k];
  }
  o[keys[keys.length - 1]] = value;
  return root;
}
