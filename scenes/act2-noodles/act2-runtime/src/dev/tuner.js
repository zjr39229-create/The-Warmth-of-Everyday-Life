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
  cursor:pointer;color:#dfe;letter-spacing:.06em;margin-bottom:2px}
#tuner .head small{color:#7f8c8a;font-size:10px;letter-spacing:0}
#tuner h4{margin:9px 0 3px;font-size:11px;color:#7f8c8a;letter-spacing:.08em;font-weight:400;
  border-top:1px solid #232a30;padding-top:7px}
#tuner h4:first-of-type{border-top:none;padding-top:2px}
#tuner .row{display:flex;align-items:center;gap:6px;margin:2px 0}
#tuner .row label{flex:0 0 104px;color:#9aa8a5;font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#tuner .row input[type=range]{flex:1;height:14px;min-width:60px}
#tuner .row input[type=checkbox]{flex:0 0 auto;margin:0}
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
    opts.onChange && opts.onChange(it.path);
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
      const r = resolve(rootOf(it), it.path);
      const row = document.createElement('div');
      row.className = 'row';
      const lab = document.createElement('label');
      lab.textContent = it.label || it.path;
      lab.title = it.path + (it.hint ? '\n' + it.hint : '');
      row.appendChild(lab);

      const out = document.createElement('span');
      out.className = 'v';
      if (it.type === 'check') {
        const inp = document.createElement('input');
        inp.type = 'checkbox';
        inp.checked = !!(r && r.obj[r.key]);
        out.textContent = inp.checked ? '开' : '关';
        inp.addEventListener('change', () => {
          if (r) r.obj[r.key] = inp.checked;
          out.textContent = inp.checked ? '开' : '关';
          opts.onChange && opts.onChange(it.path);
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
      if (it.type === 'check') {
        inp.checked = !!r.obj[r.key];
        out.textContent = inp.checked ? '开' : '关';
      } else {
        const v = it.scale ? r.obj[r.key] / it.scale : r.obj[r.key];
        inp.value = v;
        out.textContent = fmt(+inp.value, it);
      }
    }
  };
  const btn = (label, fn) => {
    const b = document.createElement('button');
    b.textContent = label; b.onclick = () => { fn(); sync(); }; body.appendChild(b); return b;
  };
  btn('复制 JSON', () => {
    const txt = exportText();
    console.log('[tune] 当前参数：\n' + txt);
    if (ta) ta.value = txt;
    const done = () => { stat.dataset.msg = '参数已复制到剪贴板（也打印在控制台）'; };
    if (navigator.clipboard) navigator.clipboard.writeText(txt).then(done).catch(() => {
      if (ta) { ta.focus(); ta.select(); }
      stat.dataset.msg = '剪贴板不可用：已打印到控制台，也可以直接从下面文本框复制';
    }); else { if (ta) { ta.focus(); ta.select(); } stat.dataset.msg = '剪贴板不可用：请从下面文本框复制'; }
  });
  btn('重置默认', () => {
    for (const [obj, key, val] of baseSnap) obj[key] = val;
    opts.onChange && opts.onChange('*');
  });
  // 调用方自定义按钮（例如"预览某个关键帧"）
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
  let lastT = performance.now(), acc = 0, n = 0;
  function tick() {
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

  return { el, exportText, sync, destroy: () => el.remove() };
}
