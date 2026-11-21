// 通用实时调参面板（?tune=1 时加载）。
//
// 设计原则（和 dev/panel.js 一致，但更"通用"一层）：
//   * schema 是纯数据 —— 加一个可调参数只是加一行 { path, label, min, max, step }，
//     面板本身不认识任何业务字段，所以以后要调别的（亮度、点径…）也能直接复用；
//   * path 就是宿主对象上的真实路径（'look.sway.breathAmp'），读写就是读写那个字段，
//     改完立刻生效、不需要重启，也不存在"面板一套名字、JSON 另一套名字"；
//   * 角度类参数在 config 里存的是弧度，UI 上是度：靠 item.scale 换算，导出时按 scale 还原，
//     避免"我调了 15° 你写进去 0.26 rad"这种来回错。
//   * [复制 JSON] 输出与 CONFIG 同形的片段，粘回 config.js 就是落盘结果。
//
// 不负责：任何业务逻辑。面板只做「读值 / 写值 / 打印」。

const CSS = `
#tuner{position:fixed;right:10px;top:10px;width:306px;max-height:calc(100vh - 20px);
  overflow-y:auto;z-index:60;background:rgba(10,12,14,.94);color:#cfd6d3;
  border:1px solid #2a3138;border-radius:4px;padding:8px 10px 10px;
  font:12px/1.45 Consolas,"Microsoft YaHei",monospace;user-select:none}
#tuner.collapsed{max-height:none;overflow:visible}
#tuner.collapsed .body{display:none}
#tuner .head{display:flex;justify-content:space-between;align-items:center;
  cursor:pointer;color:#dfe;letter-spacing:.06em;margin-bottom:2px;
  position:sticky;top:-8px;z-index:2;background:rgba(10,12,14,.96);padding:2px 0}
#tuner .head small{color:#7f8c8a;font-size:10px;letter-spacing:0}
#tuner h4{margin:9px 0 3px;font-size:11px;color:#7f8c8a;letter-spacing:.08em;font-weight:400;
  border-top:1px solid #232a30;padding-top:7px}
#tuner h4:first-of-type{border-top:none;padding-top:2px}
#tuner .row{display:flex;align-items:center;gap:6px;margin:2px 0}
#tuner .row label{flex:0 0 104px;color:#9aa8a5;font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#tuner .row label.miss{color:#e07070}
#tuner .row input[type=range]:disabled{opacity:.35}
#tuner .row input[type=range]{flex:1;height:14px;min-width:60px}
#tuner .row input[type=checkbox]{flex:0 0 auto;margin:0}
#tuner .row select.sel{flex:1;min-width:0;height:18px;background:#0d1114;color:#e8f0ec;
  border:1px solid #2a3138;border-radius:3px;font:11px Consolas,"Microsoft YaHei",monospace;padding:0 3px}
#tuner .row select{flex:1;min-width:60px;background:#0d1114;color:#cfe;border:1px solid #2a3138;
  border-radius:3px;font:11px Consolas,monospace;padding:1px 2px}
#tuner .row .v{flex:0 0 58px;text-align:right;color:#e8f0ec;font-size:11px}
#tuner .note{color:#8f9a97;font-size:10px;line-height:1.5;margin:4px 0 2px;white-space:pre-line}
#tuner .warn{color:#e8b96a}
#tuner .stat{color:#9fb;font-size:11px;white-space:pre-line;margin:7px 0 0;
  border-top:1px solid #232a30;padding-top:6px}
#tuner .stat b{color:#fff;font-weight:400}
#tuner button{background:#1b2228;color:#cfe;border:1px solid #303a42;border-radius:3px;
  padding:3px 8px;margin:6px 6px 0 0;font:11px Consolas,monospace;cursor:pointer}
#tuner button:hover{background:#243039}
#tuner button.on{background:#243039;border-color:#4a5a66}
#tuner .foot{display:flex;flex-wrap:wrap;gap:4px;margin-top:8px;
  border-top:1px solid #232a30;padding-top:2px}
#tuner .foot button{margin:0;flex:0 0 auto}
#tuner textarea{width:100%;height:70px;margin-top:6px;background:#0d1114;color:#bcd;
  border:1px solid #2a3138;border-radius:3px;font:10px/1.4 Consolas,monospace;
  resize:vertical;box-sizing:border-box}
`;

/** 路径 → { obj, key }，path 形如 'look.sway.breathAmp' */
function resolve(root, path) {  const keys = path.split('.');
  const key = keys.pop();
  let obj = root;
  for (const k of keys) {
    if (!obj || typeof obj !== 'object') return null;
    obj = obj[k];
  }
  return obj && typeof obj === 'object' ? { obj, key } : null;
}

/** 把 schema 里出现过的路径拼回嵌套对象（导出的 JSON 与 CONFIG 同形）。
 *  路径里出现数字段（driftHz.0 / driftAmp.1）时自动建数组，导出才是 `[0.06, 0.13]`
 *  而不是 `{"0":0.06,"1":0.13}`。 */
function collect(root, schema) {
  const out = {};
  for (const g of schema.groups) {
    for (const it of g.items) {
      if (!it.path || it.root || it.export === false) continue;
      const r = resolve(root, it.path);
      if (!r) continue;
      const keys = it.path.split('.');
      const key = keys.pop();
      let dst = out;
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        const nextKey = i + 1 < keys.length ? keys[i + 1] : key;
        if (dst[k] === undefined) dst[k] = /^\d+$/.test(nextKey) ? [] : {};
        dst = dst[k];
      }
      const raw = r.obj[r.key];
      // 数值统一截到 6 位小数：够精确，又不会把浮点尾巴带进 config
      dst[key] = typeof raw === 'number' ? +raw.toFixed(6) : raw;
    }
  }
  return out;
}

/** 按 schema 上一份"默认值"快照，供 [重置] 用 */
function snapshot(root, schema) {
  const snap = [];
  for (const g of schema.groups) for (const it of g.items) {
    if (!it.path || it.root) continue;
    const r = resolve(root, it.path);
    if (r) snap.push([r.obj, r.key, r.obj[r.key]]);
  }
  return snap;
}

/**
 * @param {object} root   宿主对象（通常是 CONFIG）
 * @param {{groups:Array}} schema
 * @param {object} [opts]
 * @param {string} [opts.title]
 * @param {() => string} [opts.status]  每帧返回一行 HTML 状态
 * @param {() => void} [opts.onChange]  任何一条改动后回调（同步副作用用）
 */
export function openTuner(root, schema, opts = {}) {
  if (typeof document === 'undefined') return null;
  const el = document.createElement('div');
  el.id = 'tuner';
  el.innerHTML = `<div class="head"><span>${opts.title || 'TUNE'}</span>
    <small id="tn-fps">–</small></div><div class="body"></div>`;
  document.head.insertAdjacentHTML('beforeend', `<style>${CSS}</style>`);
  document.body.appendChild(el);

  const body = el.querySelector('.body');
  const head = el.querySelector('.head');
  head.addEventListener('click', () => el.classList.toggle('collapsed'));

  const stat = document.createElement('div');
  stat.className = 'stat';
  // 状态放最上面：调 sway 时要一边拖一边看"现在挪了几个像素"，
  // 放底部会被 20 多条滑块挤到折叠线以下。
  body.appendChild(stat);

  /** 统一出口：调用方的 onChange。
   *  为什么要包 try：以前这里是一个裸调用 —— 回调一抛异常，事件处理就那么断了，
   *  面板停在"改了一半"的样子、控制台只在角落留一行（页面右下角 #err），
   *  看起来就像"面板根本没更新"。现在异常会变成状态行上的红字，藏不住。 */
  const fire = (path) => {
    if (!opts.onChange) return;
    try { opts.onChange(path); } catch (e) {
      console.error('[tune] onChange(' + path + ') 出错：', e);
      stat.dataset.msg = '调参回调出错：' + ((e && e.message) || e) + '　（明细看控制台）';
    }
  };

  /** 格式化显示值 */
  const fmt = (v, it) => {
    const d = it.fmt ?? 2;
    const n = Number(v);
    if (!Number.isFinite(n)) return String(v);
    return n.toFixed(d) + (it.unit ? ' ' + it.unit : '');
  };

  /** 每条 item 可以自带 root（用于"只给面板用、不写回 config"的实时接管滑块），
   *  没写就落在主 root 上。 */
  const rootOf = (it) => it.root || root;

  const applyUI = (it, inp, out) => {
    const r = resolve(rootOf(it), it.path);
    if (!r) return;
    const ui = +inp.value;
    const v = it.scale ? ui * it.scale : ui;
    r.obj[r.key] = v;
    out.textContent = fmt(ui, it);
    fire(it.path);
  };

  const controls = [];        // [{ it, inp, out }]，sync() 用：外部改了值以后把滑块刷回去
  for (const g of schema.groups) {
    const h = document.createElement('h4');
    h.textContent = g.name;
    body.appendChild(h);
    for (const it of g.items) {
      if (it.type === 'note') {
        const p = document.createElement('div');
        p.className = 'note' + (it.warn ? ' warn' : '');
        p.textContent = it.text;
        body.appendChild(p);
        continue;
      }
      // 按钮：只跑一个回调，不绑任何值（"演一遍这段动作"/"清一下计数"这类）。
      // 为什么要有：动作的参数能拖，但"触发一次"没有值的形状 —— 以前只能去控制台敲。
      if (it.type === 'button') {
        const row = document.createElement('div');
        row.className = 'row';
        const btn = document.createElement('button');
        btn.className = 'btn';
        btn.textContent = it.label || '执行';
        if (it.hint) btn.title = it.hint;
        btn.addEventListener('click', () => {
          try { if (typeof it.onClick === 'function') it.onClick(); } catch (e) { console.warn('[tuner] button', e); }
          fire(it.path || `btn:${it.label || ''}`);
        });
        row.appendChild(btn);
        body.appendChild(row);
        if (it.hint) {
          const p = document.createElement('div');
          p.className = 'note';
          p.textContent = it.hint;
          body.appendChild(p);
        }
        continue;
      }
      const r = resolve(rootOf(it), it.path);
      const row = document.createElement('div');
      row.className = 'row';
      const lab = document.createElement('label');
      lab.textContent = it.label || it.path;
      lab.title = it.path + (it.hint ? '\n' + it.hint : '');
      // ★ 路径解析不到 = 面板 schema 和当前代码对不上（典型是浏览器还拿着旧模块）：
      //   以前这里会静默地读成 0，于是"每个滑条都停在最小值"，看起来像参数被清空了。
      //   现在标红+禁用，一眼就能看出是**版本问题**而不是数值问题。
      if (!r) {
        lab.classList.add('miss');
        lab.textContent = (it.label || it.path) + ' ⚠';
        lab.title = `${it.path}\n⚠ 这个参数在当前代码里不存在 —— 多半是页面还跑着旧模块，硬刷新（Ctrl+Shift+R）一次`;
      }
      row.appendChild(lab);

      const out = document.createElement('span');
      out.className = 'v';
      if (it.type === 'select') {
        // 下拉框：options 可以是数组，也可以是函数（返回值在面板打开时取一次）。
        // 用它是为了"从一长串物件里选一个"——滑条和复选框都表达不了这件事。
        const inp = document.createElement('select');
        inp.className = 'sel';
        // ⚠ 局部变量别叫 opts —— 外面那个 opts 是面板参数，叫重了 onChange 就永远调不到
        const optList = (typeof it.options === 'function' ? it.options() : it.options) || [];
        for (const o of optList) {
          const op = document.createElement('option');
          op.value = typeof o === 'string' ? o : o.value;
          op.textContent = typeof o === 'string' ? o : (o.label || o.value);
          inp.appendChild(op);
        }
        if (r) inp.value = r.obj[r.key];
        out.textContent = '';
        inp.addEventListener('change', () => {
          if (r) r.obj[r.key] = inp.value;
          fire(it.path);
          // 换了目标之后 u/v/yaw 会被重写成那件物件的现状 —— 把滑条刷回来
          sync();
        });
        row.append(inp);
        controls.push({ it, inp, out });
        body.appendChild(row);
        if (it.hint) {
          const p = document.createElement('div');
          p.className = 'note';
          p.textContent = it.hint;
          body.appendChild(p);
        }
        continue;
      }
      if (it.type === 'check') {
        const inp = document.createElement('input');
        inp.type = 'checkbox';
        inp.checked = !!(r && r.obj[r.key]);
        out.textContent = inp.checked ? '开' : '关';
        inp.addEventListener('change', () => {
          if (r) r.obj[r.key] = inp.checked;
          out.textContent = inp.checked ? '开' : '关';
          fire(it.path);
        });
        row.append(inp, out);
        controls.push({ it, inp, out });
      } else if (it.type === 'select') {
        // 枚举参数（比如景深的焦点模式）：值可以是字符串，也可以 numeric:true 存成数字。
        // 导出走 collect()，字符串原样带出去 —— 所以 config 里能直接写 mode: 'auto'。
        const inp = document.createElement('select');
        for (const o of it.options || []) {
          const op = document.createElement('option');
          op.value = String(o.value !== undefined ? o.value : o);
          op.textContent = o.label !== undefined ? o.label : op.value;
          inp.appendChild(op);
        }
        if (r) inp.value = String(r.obj[r.key]);
        inp.addEventListener('change', () => {
          if (r) r.obj[r.key] = it.numeric ? +inp.value : inp.value;
          fire(it.path);
        });
        row.append(inp, out);
        controls.push({ it, inp, out });
      } else {
        const inp = document.createElement('input');
        inp.type = 'range';
        inp.min = it.min; inp.max = it.max; inp.step = it.step ?? 0.01;
        const cur = r ? r.obj[r.key] : 0;
        inp.value = it.scale ? cur / it.scale : cur;
        out.textContent = fmt(+inp.value, it);
        inp.addEventListener('input', () => applyUI(it, inp, out));
        row.append(inp, out);
        controls.push({ it, inp, out });
      }
      body.appendChild(row);
      if (it.hint) {
        const p = document.createElement('div');
        p.className = 'note';
        p.textContent = it.hint;
        body.appendChild(p);
      }
    }
  }

  // ---- 导出
  const baseSnap = snapshot(root, schema);
  let ta = null;
  const exportText = () => {
    const out = collect(root, schema);
    if (opts.decorate) opts.decorate(out);
    return JSON.stringify(out, null, 2);
  };
  /** 把控件刷成 root 里的真实值（重置、预设按钮、外部改值后用） */
  const sync = () => {
    for (const { it, inp, out } of controls) {
      const r = resolve(rootOf(it), it.path);
      if (!r) continue;
      if (it.type === 'select') {
        inp.value = r.obj[r.key];
      } else if (it.type === 'check') {
        inp.checked = !!r.obj[r.key];
        out.textContent = inp.checked ? '开' : '关';
      } else if (it.type === 'select') {
        inp.value = String(r.obj[r.key]);
      } else {
        const v = it.scale ? r.obj[r.key] / it.scale : r.obj[r.key];
        inp.value = v;
        out.textContent = fmt(+inp.value, it);
      }
    }
  };

  // ---- 快照（"暂时保存"）
  // 用户的原话：「免得我每次想重置的时候都会把之前调好的参数也重置了」。
  // 两个槽：
  //   saved  显式存的一版，写进 localStorage —— 重置、刷新页面都还在；
  //   undo   按"重置默认"那一刻的值，只在内存里，供 [撤销重置] 用。
  // 存的是**值的数组**（按 controls 的顺序），不是导出的嵌套对象：
  // 面板不需要认识任何业务字段，导出结构怎么变都不会失配。
  const storeKey = 'act2.tune.' + (opts.key || opts.title || 'default');
  const values = () => controls.map(({ it }) => {
    const r = resolve(rootOf(it), it.path);
    return r ? r.obj[r.key] : undefined;
  });
  const applyValues = (vals) => {
    controls.forEach(({ it }, i) => {
      if (i >= vals.length || vals[i] === undefined) return;
      const r = resolve(rootOf(it), it.path);
      if (r) r.obj[r.key] = vals[i];
    });
    sync();
    fire('*');
  };
  const readStore = () => {
    try {
      const raw = localStorage.getItem(storeKey);
      const o = raw ? JSON.parse(raw) : null;
      return o && Array.isArray(o.v) ? o : null;
    } catch { return null; }
  };
  const fmtTime = (t) => {
    const d = new Date(t);
    const p = (n) => String(n).padStart(2, '0');
    return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  };

  const copyJson = () => {
    const txt = exportText();
    console.log('[tune] 当前参数：\n' + txt);
    if (ta) ta.value = txt;
    const done = () => { stat.dataset.msg = '参数已复制到剪贴板（也打印在控制台）'; };
    if (navigator.clipboard) navigator.clipboard.writeText(txt).then(done).catch(() => {
      if (ta) { ta.focus(); ta.select(); }
      stat.dataset.msg = '剪贴板不可用：已打印到控制台，也可以直接从下面文本框复制';
    }); else { if (ta) { ta.focus(); ta.select(); } stat.dataset.msg = '剪贴板不可用：请从下面文本框复制'; }
  };

  // ---- 按钮栏：复制 / 存快照 / 恢复快照 / 重置默认（+ 需要时出现的 撤销重置）
  const bar = document.createElement('div');
  bar.className = 'foot';
  bar.style.marginTop = '0';
  body.appendChild(bar);
  const barBtn = (label, fn) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.onclick = fn;
    bar.appendChild(b);
    return b;
  };

  let undoVals = null;                       // 重置前的一份（内存）
  const undoBtn = barBtn('撤销重置', () => {
    if (!undoVals) return;
    const v = undoVals; undoVals = null;
    applyValues(v);
    undoBtn.style.display = 'none';
    stat.dataset.msg = '已撤销上一次重置';
  });
  undoBtn.style.display = 'none';

  barBtn('复制 JSON', copyJson);
  barBtn('存快照', () => {
    try {
      localStorage.setItem(storeKey, JSON.stringify({ t: Date.now(), v: values() }));
      refreshSaved();
      stat.dataset.msg = '已存快照（重置和刷新页面都不会丢，点 [恢复快照] 取回）';
    } catch {
      stat.dataset.msg = '浏览器不让写 localStorage：先用 [复制 JSON] 保底';
    }
  });
  const restoreBtn = barBtn('恢复快照', () => {
    const o = readStore();
    if (!o) { stat.dataset.msg = '还没有存过快照'; return; }
    applyValues(o.v);
    stat.dataset.msg = '已恢复 ' + fmtTime(o.t) + ' 存的快照';
  });
  barBtn('重置默认', () => {
    undoVals = values();                      // ★ 先留一份，重置才可撤销
    for (const [obj, key, val] of baseSnap) obj[key] = val;
    sync();
    fire('*');
    undoBtn.style.display = '';
    stat.dataset.msg = '已重置到面板打开时的值（要还原就点 [撤销重置]，存过快照也可以 [恢复快照]）';
  });

  const refreshSaved = () => {
    const o = readStore();
    if (o) {
      restoreBtn.textContent = '恢复快照 ' + fmtTime(o.t);
      restoreBtn.classList.add('on');
      restoreBtn.title = '取回 ' + fmtTime(o.t) + ' 存下的那一版参数';
    } else {
      restoreBtn.textContent = '恢复快照';
      restoreBtn.classList.remove('on');
      restoreBtn.title = '还没有存过快照';
    }
  };
  refreshSaved();

  // 调用方自定义按钮（例如"预览某个关键帧"）
  const btn = (label, fn) => {
    const b = document.createElement('button');
    b.textContent = label; b.onclick = () => { fn(); sync(); }; body.appendChild(b); return b;
  };
  for (const b of opts.buttons || []) btn(b.label, b.fn);
  ta = document.createElement('textarea');
  ta.spellcheck = false;
  ta.placeholder = '复制 JSON 之后，内容也会落到这里';
  ta.addEventListener('focus', () => { stat.dataset.msg = ''; });
  body.appendChild(ta);

  // 底部专用按钮（例如"预览某个关键帧"）：放在整块面板的最后，方便一路滑到底就点。
  if (opts.footerButtons && opts.footerButtons.length) {
    const foot = document.createElement('div');
    foot.className = 'foot';
    for (const b of opts.footerButtons) {
      const el = document.createElement('button');
      el.textContent = b.label;
      el.onclick = () => { b.fn(); sync(); };
      foot.appendChild(el);
    }
    body.appendChild(foot);
  }

  // ---- 每帧状态（调 sway 时最有用：直接告诉你"现在相机挪了几个像素"）
  // alive：destroy 之后必须让这个 rAF 循环停下来。以前只 remove() 了元素，
  // 循环还在跑 —— 于是每重建一次面板（换 NPC 就重建一次）就多一条永远不死的 rAF，
  // 而且它还在调 status()，status 里若做了自检就会把已经废弃的面板反复提醒。
  let alive = true;
  let lastT = performance.now(), acc = 0, n = 0;
  function tick() {
    if (!alive) return;
    const now = performance.now();
    acc += now - lastT; lastT = now; n++;
    if (n >= 10) {
      el.querySelector('#tn-fps').textContent = (1000 / (acc / n)).toFixed(0) + ' fps';
      acc = 0; n = 0;
    }
    if (opts.status) {
      const msg = stat.dataset.msg ? `<span class="warn">${stat.dataset.msg}</span>\n` : '';
      stat.innerHTML = msg + opts.status();
    }
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);

  return { el, exportText, sync, destroy: () => { alive = false; el.remove(); } };
}
