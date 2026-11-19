// test/e2e/_round2.mjs —— 第二轮（用户 5 必修 + 4 优化）QA 公共测量库
//
// 提供：
//   withRound2(name, fn)            统一浏览器生命周期/证据/结果上报（finish → ##RESULT##）
//   analyzeScreenshot(page, buf, spec)  在页面内解码 PNG 并做亮度/像素统计（避免 node 侧依赖 sharp）
//   shotAnalyze(page, name, spec)   截图 + 分析 + 证据路径（1280×720 原图）
//   readPhone(page) / readTrip(page) / readCamera(page)
//   installClickSpy(page) / readClicks(page) / clearClicks(page)   真实点击 → DOM click 侦测
//   lockPointer(page)               真实点击 canvas 拿 pointer lock
//   moveCursorTo(page, x, y)        指针锁下把虚拟光标迭代移动到目标屏幕坐标
//   elementRect(page, selector)     DOM 元素 rect（即使 pointer-events:none 也可量）
//   projectWorld(page, p)           世界点 → 屏幕坐标（用 camera + orb.pos.clone() 得到 Vector3 类）
//   overlayMatrix(page)             .screen-overlay 的 matrix3d → 屏幕四角/中心/法线（楼梯手机朝向判据）
//   holdKey / pressKey              真实键盘（用于撞墙/行走）
//
// 纪律：所有脚本必须经 run-browser-test.ps1 跑；本库不含启动代码。
import {
  launchTestBrowser, newPage, chromeBaseline, sleep, rel,
} from '../_browser.mjs';
import {
  guardWrapper, makeChecks, saveShot, finish, targetBuildInfo, openHarness, evidenceDir,
} from './_e2e.mjs';

export { sleep, rel, evidenceDir, targetBuildInfo };

const VIEW = { width: 1280, height: 720 };

/**
 * 统一包裹一个 round2 用例：
 *   withRound2('e2e-round2-realclick', async (ctx) => { ... ctx.check/ctx.numbers/ctx.shot ... })
 * ctx: { browser, numbers, evidence, notes, check, newPage(), openHarness(), shot(page?, name), page(), errors }
 */
export async function withRound2(name, fn) {
  const cb = guardWrapper(name);
  const build = targetBuildInfo();
  const { checks, check } = makeChecks();
  const numbers = {
    build: build.md5, buildFile: build.file, isCanonical: build.isCanonical, isDevBuild: build.isDevBuild,
    buildSize: build.size, chromeBaseline: cb.chromeBaseline, contended: cb.contended,
  };
  const evidence = [];
  const notes = [];
  let browser = null;
  let page = null;
  let errors = null;
  try {
    browser = await launchTestBrowser();
    numbers.renderer = browser.__rendererInfo && browser.__rendererInfo.renderer ? browser.__rendererInfo.renderer : null;
    const ctx = {
      browser, numbers, evidence, notes, check,
      newPage: async (opts = {}) => {
        const np = await newPage(browser, { ...VIEW, label: name, ...opts });
        page = np.page;
        errors = np.errors;
        return np;
      },
      openHarness: async (opts = {}) => {
        const h = await openHarness(browser, { ...VIEW, ...opts });
        page = h.page;
        errors = h.errors;
        return h;
      },
      page: () => page,
      errors: () => errors,
      shot: async (n, p) => {
        const r = await saveShot(p || page, n);
        evidence.push(r);
        return r;
      },
    };
    await fn(ctx);
  } catch (e) {
    console.error('FATAL:', String((e && e.stack) || e).slice(0, 2000));
    checks.push({ ok: false, label: '用例流程未抛异常', detail: String(e).slice(0, 400) });
    numbers.fatal = String((e && e.stack) || e).slice(0, 2000);
  } finally {
    if (browser) await Promise.race([browser.close().catch(() => {}), sleep(15000)]);
  }
  await finish({ name, kind: 'e2e', checks, numbers, evidence, notes, errors });
}

// ---------------------------------------------------------------- 截图 / 像素分析
/** spec: {points:[{x,y,radius?}], rects:[{x,y,w,h}], full?:bool} → {regions:[{max,mean,p95,maxRGB,...}], size} */
export async function analyzeScreenshot(page, buf, spec = {}) {
  const b64 = Buffer.isBuffer(buf) ? buf.toString('base64') : String(buf);
  return page.evaluate(async ({ dataUrl, spec }) => {
    const img = new Image();
    img.src = dataUrl;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const ctx2d = c.getContext('2d', { willReadFrequently: true });
    ctx2d.drawImage(img, 0, 0);
    const lum = (r, g, b) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    const regionStats = (x0, y0, w, h) => {
      const x = Math.max(0, Math.floor(x0)), y = Math.max(0, Math.floor(y0));
      const ww = Math.max(1, Math.min(img.width - x, Math.floor(w)));
      const hh = Math.max(1, Math.min(img.height - y, Math.floor(h)));
      const d = ctx2d.getImageData(x, y, ww, hh).data;
      const vals = []; let max = -1, maxRGB = null;
      for (let i = 0; i < d.length; i += 4) {
        const l = lum(d[i], d[i + 1], d[i + 2]);
        vals.push(l);
        if (l > max) { max = l; maxRGB = [d[i], d[i + 1], d[i + 2]]; }
      }
      vals.sort((a, b) => a - b);
      const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
      const p95 = vals[Math.min(vals.length - 1, Math.floor(0.95 * vals.length))];
      const hist = new Array(32).fill(0);
      for (const v of vals) hist[Math.min(31, Math.max(0, Math.floor(v * 32)))]++;
      return { x, y, w: ww, h: hh, n: vals.length, max: +max.toFixed(4), p95: +p95.toFixed(4), mean: +mean.toFixed(4), maxRGB, hist };
    };
    const out = { size: [img.width, img.height], regions: [] };
    if (spec.full) out.regions.push({ kind: 'full', ...regionStats(0, 0, img.width, img.height) });
    for (const r of spec.rects || []) out.regions.push({ kind: 'rect', ...regionStats(r.x, r.y, r.w, r.h) });
    for (const p of spec.points || []) {
      const rad = p.radius || 24;
      out.regions.push({ kind: 'point', x: p.x, y: p.y, r: rad, ...regionStats(p.x - rad, p.y - rad, rad * 2, rad * 2) });
    }
    return out;
  }, { dataUrl: 'data:image/png;base64,' + b64, spec });
}

/** 截图 + 像素分析 + 证据（返回 {file, analysis}） */
export async function shotAnalyze(page, name, spec = {}, shotName = null) {
  const file = await saveShot(page, shotName || name);
  const buf = await page.screenshot({ timeout: 60000 });
  const analysis = await analyzeScreenshot(page, buf, spec);
  return { file, analysis };
}

// ---------------------------------------------------------------- 页面状态读取
/** 手机交互快照（新 control.snapshot；兼容旧 __PHONE_IX.debug） */
export async function readPhone(page) {
  return page.evaluate(() => {
    const T = window.__TEST || {};
    const p = T.player || {};
    let snap = null; let source = 'none';
    try {
      const ctl = T.phoneControl;
      if (ctl && typeof ctl.snapshot === 'function') { snap = ctl.snapshot(); source = 'phoneControl.snapshot'; }
    } catch (e) { snap = null; }
    if (!snap && window.__PHONE_IX && typeof window.__PHONE_IX.debug === 'function') {
      const d = window.__PHONE_IX.debug();
      snap = { phoneIn: d.phoneIn, camShareX: d.camShareX, camShareY: d.camShareY, cursorMode: d.cursorMode, stairsMix: d.stairsMix, cursor: d.cursor, cursorAlpha: d.cursorAlpha, phoneOpacity: d.phoneOpacity };
      source = 'PHONE_IX.debug';
    }
    const dev = T.phone && T.phone.device ? T.phone.device : null;
    let devSnap = null;
    try { if (dev && typeof dev.snapshot === 'function') devSnap = dev.snapshot(); } catch (e) { devSnap = null; }
    return {
      source,
      phoneIn: snap ? Number(snap.phoneIn) : null,
      camShareX: snap && Number.isFinite(snap.camShareX) ? snap.camShareX : null,
      camShareY: snap && Number.isFinite(snap.camShareY) ? snap.camShareY : null,
      cursorMode: snap ? snap.cursorMode : null,
      cursorAlpha: snap && Number.isFinite(snap.cursorAlpha) ? snap.cursorAlpha : null,
      stairsMix: snap && Number.isFinite(snap.stairsMix) ? snap.stairsMix : null,
      cursor: snap && snap.cursor && Number.isFinite(snap.cursor.x) ? { x: snap.cursor.x, y: snap.cursor.y } : null,
      phoneOpacity: snap && Number.isFinite(snap.phoneOpacity) ? snap.phoneOpacity : null,
      pitch: Number.isFinite(p.pitch) ? p.pitch : null,
      targetPitch: Number.isFinite(p.targetPitch) ? p.targetPitch : null,
      locked: !!(document.pointerLockElement || (T.input && T.input.locked)),
      pointerLockEl: !!document.pointerLockElement,
      bodyClass: document.body.className || '',
      hasDevice: !!(T.phone && (T.phone.device || T.phone.screen)),
      devSnap,
      ring: !!document.getElementById('act1-ring'),
    };
  });
}

/** trip / 终局状态（新旧字段都尽量采集） */
export async function readTrip(page) {
  return page.evaluate(() => {
    const T = window.__TEST || {};
    let snap = null;
    try { snap = T.trip && typeof T.trip.snapshot === 'function' ? T.trip.snapshot() : null; } catch (e) { snap = null; }
    const nar = T.narrative || {};
    const post = T.post || {};
    let dev = null; let screen = null;
    try { dev = T.phone && T.phone.device ? T.phone.device : null; } catch (e) { dev = null; }
    try { screen = T.phone && T.phone.screen ? T.phone.screen : null; } catch (e) { screen = null; }
    const devSnap = (() => { try { return dev && typeof dev.snapshot === 'function' ? dev.snapshot() : null; } catch (e) { return null; } })();
    return {
      trip: snap,
      narrativeState: Number.isFinite(nar.state) ? nar.state : null,
      phase: T.director ? T.director.phase : null,
      postFade: Number.isFinite(post.fade) ? post.fade : null,
      postFinale: T.post && typeof T.post.snapshot === 'function' ? T.post.snapshot() : (post.finale || null),
      deviceSnapshot: devSnap,
      deviceApi: {
        setHardHidden: !!(dev && typeof dev.setHardHidden === 'function'),
        hidden: dev && ('hidden' in dev) ? !!dev.hidden : null,
      },
      bodyClass: document.body.className || '',
      hasPhone: !!(T.phone && (T.phone.device || T.phone.screen)),
    };
  });
}

/** 相机（engine.camera）位置/旋转 + player 状态 */
export async function readCamera(page) {
  return page.evaluate(() => {
    const T = window.__TEST || {};
    const eng = T.engine || {};
    const cam = eng.camera || null;
    const p = T.player || {};
    return {
      cam: cam ? {
        x: +cam.position.x.toFixed(4), y: +cam.position.y.toFixed(4), z: +cam.position.z.toFixed(4),
        rx: +cam.rotation.x.toFixed(5), ry: +cam.rotation.y.toFixed(5), rz: +cam.rotation.z.toFixed(5),
        fov: cam.fov,
      } : null,
      player: { x: p.pos ? +p.pos.x.toFixed(3) : null, y: p.feet != null ? +p.feet.toFixed(3) : null, z: p.pos ? +p.pos.z.toFixed(3) : null, yaw: p.yaw, pitch: p.pitch },
      frames: T.frames || 0,
    };
  });
}

export async function waitFrames(page, n = 3, timeout = 30000) {
  const start = await page.evaluate(() => (window.__TEST && window.__TEST.frames) || 0).catch(() => 0);
  await page.waitForFunction(({ start, n }) => ((window.__TEST && window.__TEST.frames) || 0) >= start + n, { start, n }, { timeout, polling: 40 }).catch(() => {});
}

export async function seek(page, t) {
  await page.evaluate((tt) => { const T = window.__TEST; if (T && typeof T.seek === 'function') T.seek(tt); }, t);
}

export async function setPose(page, x, y, z, yaw, pitch) {
  await page.evaluate(({ x, y, z, yaw, pitch }) => {
    const T = window.__TEST;
    if (T && typeof T.setPose === 'function') T.setPose(x, y, z, yaw, pitch);
  }, { x, y, z, yaw, pitch });
}

export async function setPitch(page, rad) {
  await page.evaluate((r) => {
    const T = window.__TEST, p = T.player;
    T.setPose(p.pos.x, p.feet, p.pos.z, p.yaw, r);
    // 关键：写 targetPitch，否则 player 视角缓动会把 pitch 拉回旧值（phoneIn 基线/安全带判据会被污染）
    if ('targetPitch' in p) p.targetPitch = r;
    if ('pitch' in p) p.pitch = r;
  }, rad);
  await page.waitForTimeout(30);
}

// ---------------------------------------------------------------- 真实点击侦测
/** 安装 click 侦测：document capture 记录所有 pointerdown/click 的目标（桥合成事件会冒泡到这里） */
export async function installClickSpy(page) {
  await page.evaluate(() => {
    window.__QA_CLICKS = [];
    if (window.__QA_CLICK_SPY) return;
    window.__QA_CLICK_SPY = true;
    const rec = (e) => {
      try {
        const t = e.target;
        window.__QA_CLICKS.push({
          type: e.type,
          tag: t && t.tagName ? t.tagName : null,
          cls: t && t.className && typeof t.className === 'string' ? t.className.slice(0, 120) : null,
          inUi: !!(t && t.closest && t.closest('.screen-overlay')),
          qq: !!(t && t.closest && t.closest('.qq-item, .qq-item-main, [class*="qq-item"]')),
          x: e.clientX, y: e.clientY,
          at: performance.now(),
        });
        if (window.__QA_CLICKS.length > 200) window.__QA_CLICKS.shift();
      } catch (err) { /* ignore */ }
    };
    for (const type of ['pointerdown', 'pointerup', 'click']) document.addEventListener(type, rec, true);
  });
}

export async function clearClicks(page) {
  await page.evaluate(() => { window.__QA_CLICKS = []; });
}

export async function readClicks(page) {
  return page.evaluate(() => window.__QA_CLICKS || []);
}

/** 真实点击 canvas 拿 pointer lock（必需用户手势；点 2 次兜底） */
export async function lockPointer(page) {
  for (let i = 0; i < 3; i++) {
    const box = await page.evaluate(() => { const c = document.querySelector('#view, canvas'); if (!c) return null; const r = c.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
    await page.mouse.click(box ? box.x : 640, box ? box.y : 360);
    await page.waitForTimeout(500);
    const st = await page.evaluate(() => ({ locked: !!document.pointerLockElement || !!(window.__TEST && window.__TEST.input && window.__TEST.input.locked) }));
    if (st.locked) return true;
  }
  return false;
}

/** DOM 元素 rect（不受 pointer-events 影响） */
export async function elementRect(page, selector, index = 0) {
  return page.evaluate(({ selector, index }) => {
    const els = [...document.querySelectorAll(selector)];
    const el = els[index];
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height, cx: r.x + r.width / 2, cy: r.y + r.height / 2, count: els.length, visible: r.width > 1 && r.height > 1 };
  }, { selector, index });
}

/**
 * 指针锁下把虚拟光标（control.snapshot().cursor）迭代移动到屏幕坐标 (tx,ty)。
 * 原理：pointer lock 下 page.mouse.move 产生 movementX/Y → control 按 camShare 分给光标。
 */
export async function moveCursorTo(page, tx, ty, opts = {}) {
  // 指针锁下光标 = 逐帧累积 mouse delta（player/control 内有 share 与 clamp），不是绝对坐标。
  // 做法：从小步长持续同向推，鼠标绝对坐标固定在可视区一侧以留足行程；用反馈闭环收敛。
  const { maxIter = 220, tol = 8, step = 12, settleMs = 24 } = opts;
  const st0 = await readPhone(page);
  if (!st0.cursor) return { ok: false, reason: 'no-cursor', trail: [] };
  const dirX = tx >= st0.cursor.x ? 1 : -1;
  const dirY = ty >= st0.cursor.y ? 1 : -1;
  let absX = dirX > 0 ? 60 : 1220;   // 从反方向一侧起步，留出行程
  let absY = dirY > 0 ? 60 : 660;
  await page.mouse.move(absX, absY);
  await page.waitForTimeout(settleMs);
  let cur = (await readPhone(page)).cursor || st0.cursor;
  const trail = [];
  for (let i = 0; i < maxIter; i++) {
    const dx = tx - cur.x; const dy = ty - cur.y;
    if (Math.abs(dx) <= tol && Math.abs(dy) <= tol) return { ok: true, cursor: cur, iterations: i, trail };
    const sx = Math.sign(dx) * Math.min(step, Math.abs(dx));
    const sy = Math.sign(dy) * Math.min(step, Math.abs(dy));
    absX = Math.min(1240, Math.max(40, absX + sx));
    absY = Math.min(680, Math.max(40, absY + sy));
    await page.mouse.move(absX, absY);
    await page.waitForTimeout(settleMs);
    cur = (await readPhone(page)).cursor || cur;
    trail.push({ i, cursor: { x: +cur.x.toFixed(1), y: +cur.y.toFixed(1) }, dx: +(tx - cur.x).toFixed(1), dy: +(ty - cur.y).toFixed(1) });
    if (trail.length > 12) trail.shift();
  }
  const end = await readPhone(page);
  return { ok: false, reason: 'not-converged', cursor: end.cursor, trail };
}

/** 世界点 → 屏幕像素（用 camera 投影；不依赖 THREE 导入：借 camera.position.clone() 得到 Vector3 类） */
export async function projectWorld(page, pt) {
  return page.evaluate(({ x, y, z }) => {
    const T = window.__TEST || {};
    const eng = T.engine || {};
    const cam = eng.camera;
    if (!cam) return null;
    const v = cam.position.clone().set(x, y, z);
    const dist = cam.position.distanceTo(v);
    v.project(cam);
    const W = window.innerWidth, H = window.innerHeight;
    return {
      ndc: { x: +v.x.toFixed(4), y: +v.y.toFixed(4), z: +v.z.toFixed(4) },
      screen: { x: (v.x * 0.5 + 0.5) * W, y: (-v.y * 0.5 + 0.5) * H },
      inFront: v.z < 1,
      inView: Math.abs(v.x) <= 1 && Math.abs(v.y) <= 1 && v.z < 1,
      dist: +dist.toFixed(3),
      viewport: [W, H],
    };
  }, pt);
}

/** .screen-overlay matrix3d → 屏幕四角/中心/顶边中点/3D 基向量（楼梯手机朝向判据） */
export async function overlayMatrix(page) {
  // 1) 优先 owner 冻结接口 device.screenQuad()（精确、比例无关）
  const quad = await page.evaluate(() => {
    try {
      const T = window.__TEST || {};
      const dev = T.phone && T.phone.device ? T.phone.device : null;
      if (dev && typeof dev.screenQuad === 'function') {
        const q = dev.screenQuad();
        return q && q.center ? { source: 'device.screenQuad', ...q, viewport: [window.innerWidth, window.innerHeight] } : null;
      }
      return null;
    } catch (e) { return null; }
  }).catch(() => null);
  if (quad) return { found: true, ...quad };
  return page.evaluate(() => {
    // 2) DOM 兜底：在 overlay 子树里找第一个带 matrix3d 的元素
    const root = document.querySelector('.screen-overlay');
    let el = null;
    if (root) {
      const cands = [root, ...root.querySelectorAll('*')];
      for (const c of cands) {
        const tr = getComputedStyle(c).transform;
        if (tr && tr.startsWith('matrix3d')) { el = c; break; }
      }
      if (!el) el = document.querySelector('.screen-overlay .so-ui') || root;
    }
    if (!el) return { found: false };
    const cs = getComputedStyle(el);
    const tr = cs.transform;
    const w = el.offsetWidth || parseFloat(cs.width) || 412;
    const h = el.offsetHeight || parseFloat(cs.height) || 892;
    const out = { found: true, transform: tr, width: w, height: h, opacity: cs.opacity, pointerEvents: cs.pointerEvents };
    const toPx = (a, b, c) => ({ x: a + b * 0 + c * 0, y: 0 });
    if (tr && tr !== 'none' && tr.startsWith('matrix3d')) {
      const m = tr.slice(9, -1).split(',').map(Number);
      const apply = (lx, ly) => {
        const x = m[0] * lx + m[4] * ly + m[12];
        const y = m[1] * lx + m[5] * ly + m[13];
        const z = m[2] * lx + m[6] * ly + m[14];
        const ww = m[3] * lx + m[7] * ly + m[15] || 1;
        return { x: x / ww, y: y / ww, z: z / ww };
      };
      out.corners = { tl: apply(0, 0), tr: apply(w, 0), bl: apply(0, h), br: apply(w, h) };
      out.center = apply(w / 2, h / 2);
      out.topMid = apply(w / 2, 0);
      out.basisX = { x: m[0], y: m[1], z: m[2], w: m[3] };
      out.basisY = { x: m[4], y: m[5], z: m[6], w: m[7] };
      out.translation = { x: m[12], y: m[13], z: m[14] };
      out.viewport = [window.innerWidth, window.innerHeight];
      const vx = out.corners.tr.x - out.corners.tl.x, vy = out.corners.tr.y - out.corners.tl.y;
      const ux = out.corners.bl.x - out.corners.tl.x, uy = out.corners.bl.y - out.corners.tl.y;
      out.edgeRight = { x: +vx.toFixed(2), y: +vy.toFixed(2) };
      out.edgeDown = { x: +ux.toFixed(2), y: +uy.toFixed(2) };
      // 屏幕法线（CSS 3D 右手系：basisX × basisY），归一化后取 xy 方向作为"朝向"
      const bx = out.basisX, by = out.basisY;
      const nx = by.y * bx.z - by.z * bx.y;
      const ny = by.z * bx.x - by.x * bx.z;
      const nz = bx.x * by.y - bx.y * by.x;
      const len = Math.hypot(nx, ny, nz) || 1;
      out.normal = { x: +(nx / len).toFixed(4), y: +(ny / len).toFixed(4), z: +(nz / len).toFixed(4) };
    } else {
      const r = el.getBoundingClientRect();
      out.corners = { tl: { x: r.left, y: r.top }, tr: { x: r.right, y: r.top }, bl: { x: r.left, y: r.bottom }, br: { x: r.right, y: r.bottom } };
      out.center = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      out.viewport = [window.innerWidth, window.innerHeight];
    }
    return out;
  });
}

/** 按键（可按住 ms） */
export async function holdKey(page, code, ms = 600) {
  await page.keyboard.down(code).catch(() => {});
  await page.waitForTimeout(ms);
  await page.keyboard.up(code).catch(() => {});
}

export async function pressKey(page, code) {
  await page.keyboard.press(code).catch(() => {});
}

/** 通过 harness 打开（embedded 语义），并等待 __TEST */
export async function bootHarness(ctx) {
  const h = await ctx.openHarness();
  const { frame } = h;
  await frame.waitForFunction(() => {
    const s = document.getElementById('start');
    return !!(s && s.classList.contains('show'));
  }, null, { timeout: 120000, polling: 120 }).catch(() => {});
  const box = await frame.evaluate(() => {
    const b = document.getElementById('enterBtn');
    const s = document.getElementById('start');
    const r = (b || s).getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  await ctx.page().mouse.click(box.x, box.y);
  await ctx.page().waitForTimeout(1000);
  await frame.evaluate(() => { try { window.__TEST.hideUI(); } catch (e) {} });
  return h;
}

/** standalone 打开（file:// 直开），点击进入并隐藏 UI */
export async function bootStandalone(page, { extra = '', settleMs = 900 } = {}) {
  const { fileUrl } = await import('./_e2e.mjs');
  const url = fileUrl('?dpr=1' + extra + '&r=' + Date.now());
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await page.waitForFunction(() => {
    const s = document.getElementById('start');
    return !!(s && s.classList.contains('show')) && !!(window.__TEST && (window.__TEST.ready || window.__READY));
  }, null, { timeout: 180000, polling: 120 });
  await page.click('#enterBtn', { force: true }).catch(() => {});
  await page.waitForTimeout(settleMs);
  await page.evaluate(() => { try { window.__TEST.hideUI(); } catch (e) {} });
  return url;
}

export const LAPTOP_VIEW = VIEW;

// ---------------------------------------------------------------- 第二轮新增可观测面（owner 冻结接口）
/** 手机视觉层快照：device.snapshot()/screen.snapshot() + DOM 兜底（hardHidden 等） */
export async function readDevice(page) {
  return page.evaluate(() => {
    const T = window.__TEST || {};
    const dev = T.phone && T.phone.device ? T.phone.device : null;
    const screen = T.phone && T.phone.screen ? T.phone.screen : null;
    const snap = (o) => { try { return o && typeof o.snapshot === 'function' ? o.snapshot() : null; } catch (e) { return null; } };
    const overlay = document.querySelector('.screen-overlay');
    const phoneEl = document.getElementById('phone');
    const ring = document.getElementById('act1-ring');
    const devSnap = snap(dev);
    return {
      hasDevice: !!dev,
      device: devSnap,
      screen: snap(screen),
      api: {
        setHardHidden: !!(dev && typeof dev.setHardHidden === 'function'),
        screenQuad: !!(dev && typeof dev.screenQuad === 'function'),
        shake: !!(dev && typeof dev.shake === 'function'),
        impulse: !!(dev && typeof dev.impulse === 'function'),
      },
      dom: {
        overlayDisplay: overlay ? getComputedStyle(overlay).display : null,
        overlayVisibility: overlay ? getComputedStyle(overlay).visibility : null,
        overlayOpacity: overlay ? parseFloat(getComputedStyle(overlay).opacity) : null,
        phoneVisibility: phoneEl ? phoneEl.style.visibility : null,
        ringOn: !!(ring && ring.classList.contains('on')),
      },
      hardHidden: !!(dev && (dev.hidden === true || (devSnap && devSnap.hardHidden === true))) || !!document.body.classList.contains('phone-hard-hidden'),
    };
  }).catch(() => null);
}

/** bump 调试面：bumpLog / camera.snapshot() / forceBump 可用性 */
export async function readBump(page) {
  return page.evaluate(() => {
    const T = window.__TEST || {};
    const cam = T.camera;
    const out = { api: { forceBump: typeof T.forceBump === 'function', bumpLog: Array.isArray(T.bumpLog), cameraSnapshot: !!(cam && typeof cam.snapshot === 'function') } };
    try { out.camera = cam && typeof cam.snapshot === 'function' ? cam.snapshot() : null; } catch (e) { out.camera = null; }
    try { out.bumpLog = Array.isArray(T.bumpLog) ? T.bumpLog.slice(-20) : null; } catch (e) { out.bumpLog = null; }
    try { out.camfx = T.cameraFX && typeof T.cameraFX.snapshot === 'function' ? T.cameraFX.snapshot() : null; } catch (e) { out.camfx = null; }
    return out;
  }).catch(() => null);
}

/** 直接触发一次 bump（新实现提供；用于确定性包络断言） */
export async function forceBump(page, kind = 'wall', intensity = 1, nx = 0, nz = -1) {
  return page.evaluate(({ kind, intensity, nx, nz }) => {
    const T = window.__TEST || {};
    if (typeof T.forceBump === 'function') { try { return !!T.forceBump(kind, intensity, nx, nz); } catch (e) { return false; } }
    const cam = T.camera;
    if (cam && typeof cam.bump === 'function') { try { return !!cam.bump({ kind, intensity, normal: { x: nx, z: nz } }); } catch (e) { return false; } }
    return false;
  }, { kind, intensity, nx, nz }).catch(() => false);
}

export async function freezeHandheld(page, freeze = true) {
  return page.evaluate((f) => {
    const T = window.__TEST || {};
    try {
      if (typeof T.freezeHandheld === 'function') { T.freezeHandheld(!!f); return true; }
      if (T.player && typeof T.player.freezeHandheld === 'function') { T.player.freezeHandheld(!!f); return true; }
      if (T.player && 'frozenHandheld' in T.player) { T.player.frozenHandheld = !!f; return true; }
    } catch (e) { /* ignore */ }
    return false;
  }, freeze).catch(() => false);
}

/** 单帧采样：trip + finale + phone + camera fov（round2 trip-finale 用） */
export async function sampleFinale(page) {
  return page.evaluate(() => {
    const T = window.__TEST || {};
    let tr = null;
    try { tr = T.trip && typeof T.trip.snapshot === 'function' ? T.trip.snapshot() : null; } catch (e) { tr = null; }
    const post = T.post || {};
    const eng = T.engine || {};
    const cam = eng.camera || null;
    let devSnap = null;
    try { const d = T.phone && T.phone.device; if (d && typeof d.snapshot === 'function') devSnap = d.snapshot(); } catch (e) { devSnap = null; }
    let finaleSnap = null;
    try { finaleSnap = post && typeof post.finaleSnapshot === 'function' ? post.finaleSnapshot() : (post.finaleState || null); } catch (e) { finaleSnap = null; }
    return {
      tr,
      finaleSnap,
      fov: cam ? cam.fov : null,
      fade: Number.isFinite(post.fade) ? post.fade : null,
      devHardHidden: devSnap ? !!devSnap.hardHidden : null,
      now: performance.now(),
    };
  }).catch(() => null);
}

/** 两张截图的差分（页面内解码）：整帧 mean|Δluma| + 指定点半径内的 max|Δluma| */
export async function diffScreenshots(page, bufA, bufB, spec = {}) {
  const a = Buffer.isBuffer(bufA) ? bufA.toString('base64') : String(bufA);
  const b = Buffer.isBuffer(bufB) ? bufB.toString('base64') : String(bufB);
  return page.evaluate(async ({ a, b, spec }) => {
    const load = async (dataUrl) => {
      const img = new Image(); img.src = dataUrl; await img.decode();
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
      const cx = c.getContext('2d', { willReadFrequently: true }); cx.drawImage(img, 0, 0);
      return { w: img.width, h: img.height, d: cx.getImageData(0, 0, img.width, img.height).data };
    };
    const A = await load('data:image/png;base64,' + a);
    const B = await load('data:image/png;base64,' + b);
    const lum = (r, g, bl) => (0.2126 * r + 0.7152 * g + 0.0722 * bl) / 255;
    const n = Math.min(A.d.length, B.d.length);
    let sum = 0, cnt = 0, maxAll = 0;
    for (let i = 0; i < n; i += 4) {
      const la = lum(A.d[i], A.d[i + 1], A.d[i + 2]);
      const lb = lum(B.d[i], B.d[i + 1], B.d[i + 2]);
      const dd = Math.abs(la - lb);
      sum += dd; cnt++;
      if (dd > maxAll) maxAll = dd;
    }
    const meanAbs = sum / Math.max(1, cnt);
    const pointDiffs = [];
    for (const p of spec.points || []) {
      const rad = p.radius || 26;
      let m = 0;
      for (let y = Math.max(0, p.y - rad); y < Math.min(A.h, p.y + rad); y++) {
        for (let x = Math.max(0, p.x - rad); x < Math.min(A.w, p.x + rad); x++) {
          const i = (y * A.w + x) * 4;
          const la = lum(A.d[i], A.d[i + 1], A.d[i + 2]);
          const lb = lum(B.d[i], B.d[i + 1], B.d[i + 2]);
          const dd = Math.abs(la - lb);
          if (dd > m) m = dd;
        }
      }
      pointDiffs.push({ x: p.x, y: p.y, r: rad, maxDiff: +m.toFixed(4) });
    }
    return { size: [A.w, A.h], meanAbs: +meanAbs.toFixed(5), maxAbs: +maxAll.toFixed(4), pointDiffs };
  }, { a, b, spec });
}

/** 从 analyzeScreenshot 的 32-bin hist 取"亮于阈值"的像素占比 */
export function histFrac(region, threshold) {
  if (!region || !Array.isArray(region.hist)) return null;
  const bin = Math.max(0, Math.min(31, Math.floor(threshold * 32)));
  let n = 0;
  for (let i = bin; i < 32; i++) n += region.hist[i];
  return +(n / Math.max(1, region.n)).toFixed(4);
}

/** 确保 QQ 处于"会话列表"首页（新/旧实现都有 __QQ.close 或 .qq-back；找不到 home 时返回 false） */
export async function ensureQQHome(page) {
  const tryClose = async (fn) => { try { return await page.evaluate(fn); } catch (e) { return false; } };
  await tryClose(() => { const Q = window.__QQ; if (Q && typeof Q.close === 'function') { Q.close(); return true; } return false; });
  await sleep(250);
  let has = await page.evaluate(() => !!document.querySelector('.qq-item'));
  if (has) return true;
  // 兜底：点聊天页返回键（JS click 不依赖 pointer lock）
  await tryClose(() => { const b = document.querySelector('.qq-back'); if (b) { b.click(); return true; } return false; });
  await sleep(350);
  has = await page.evaluate(() => !!document.querySelector('.qq-item'));
  if (has) return true;
  // 再兜底：等 UI 重挂
  for (let i = 0; i < 10; i++) {
    await sleep(150);
    has = await page.evaluate(() => !!document.querySelector('.qq-item'));
    if (has) return true;
  }
  return false;
}

/** 暂停 director 时间轴（第二轮脚本基线用；避免 t=3s 自动消息的拉力污染基线） */
export async function pauseDirector(page, paused = true) {
  return page.evaluate((p) => {
    const T = window.__TEST || {};
    try {
      if (T.director && typeof T.director.setPaused === 'function') { T.director.setPaused(!!p); return true; }
      if (T.clock && typeof T.clock.pause === 'function' && p) { T.clock.pause(); return true; }
    } catch (e) { /* ignore */ }
    return false;
  }, paused).catch(() => false);
}

/** 等 control 的视线拉力结束（pullActive=false 或 phoneIn 稳定到低值） */
export async function waitGazeIdle(page, timeoutMs = 2500) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const st = await readPhone(page);
    const snapPull = await page.evaluate(() => {
      try {
        const T = window.__TEST || {};
        const c = T.phoneControl;
        const s = c && typeof c.snapshot === 'function' ? c.snapshot() : null;
        return s && 'pullActive' in s ? !!s.pullActive : null;
      } catch (e) { return null; }
    }).catch(() => null);
    if (snapPull === false) return true;
    if (snapPull === null && st.phoneIn != null && st.phoneIn < 0.3) return true;
    await sleep(150);
  }
  return false;
}

/** 找到真实可点击的 QQ item（elementFromPoint 命中自己/后代，排除被 banner 等遮住的项） */
export async function findClickableItems(page, selector = '.qq-item') {
  return page.evaluate((sel) => {
    const items = [...document.querySelectorAll(sel)];
    const out = [];
    for (const el of items) {
      const r = el.getBoundingClientRect();
      if (!(r.width > 4 && r.height > 4)) continue;
      const cx = r.x + r.width / 2, cy = r.y + r.height / 2;
      let hit = null;
      try { hit = document.elementFromPoint(cx, cy); } catch (e) { hit = null; }
      const clickable = !!(hit && (hit === el || el.contains(hit)));
      out.push({
        x: r.x, y: r.y, w: r.width, h: r.height, cx, cy,
        clickable,
        hitTag: hit ? hit.tagName : null,
        hitClass: hit && typeof hit.className === 'string' ? hit.className.slice(0, 80) : null,
        text: (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 50),
      });
    }
    return out;
  }, selector);
}

/** 取一个可点击 item：优先 clickable；都不可点则返回首个（带 covered 标记） */
export async function pickClickableItem(page, selector = '.qq-item') {
  const items = await findClickableItems(page, selector);
  const ok = items.find((i) => i.clickable);
  return { item: ok || items[0] || null, clickableCount: items.filter((i) => i.clickable).length, total: items.length, coveredSample: items.filter((i) => !i.clickable).slice(0, 3) };
}

/** 在 item 矩形内找"未被 pad/banner 遮挡"的可点击点（elementFromPoint 命中 item 且不在 .qq-pad 内） */
export async function findClickPoints(page, item, selector = '.qq-item') {
  return page.evaluate(({ item, sel }) => {
    const els = [...document.querySelectorAll(sel)];
    const tol = 4;
    const el = els.find((e) => { const r = e.getBoundingClientRect(); return Math.abs(r.x - item.x) <= tol && Math.abs(r.y - item.y) <= tol; });
    if (!el) return [];
    const r = el.getBoundingClientRect();
    const pts = [];
    for (const fy of [0.5, 0.32, 0.68, 0.22, 0.78]) {
      for (const fx of [0.5, 0.3, 0.7]) {
        const p = { x: r.x + r.width * fx, y: r.y + r.height * fy };
        let hit = null;
        try { hit = document.elementFromPoint(p.x, p.y); } catch (e) { hit = null; }
        const inItem = !!(hit && el.contains(hit));
        const inPad = !!(hit && hit.closest && hit.closest('.qq-pad'));
        const inBanner = !!(hit && hit.closest && hit.closest('[class*="banner"]'));
        if (inItem && !inPad && !inBanner) {
          pts.push({ x: +p.x.toFixed(1), y: +p.y.toFixed(1), hitTag: hit.tagName, hitClass: String(hit.className || '').slice(0, 60) });
        }
      }
    }
    return pts;
  }, { item, sel: selector });
}

/** 读虚拟光标当前落点 elementFromPoint（诊断 pad/banner 是否拦截） */
export async function cursorHit(page) {
  return page.evaluate(() => {
    const T = window.__TEST || {};
    const s = T.phoneControl && typeof T.phoneControl.snapshot === 'function' ? T.phoneControl.snapshot() : null;
    const c = s && s.cursor ? s.cursor : null;
    if (!c) return null;
    let hit = null;
    try { hit = document.elementFromPoint(c.x, c.y); } catch (e) { hit = null; }
    return {
      cursor: { x: +c.x.toFixed(1), y: +c.y.toFixed(1) },
      tag: hit ? hit.tagName : null,
      cls: hit && typeof hit.className === 'string' ? hit.className.slice(0, 80) : null,
      inItem: !!(hit && hit.closest && hit.closest('.qq-item')),
      inPad: !!(hit && hit.closest && hit.closest('.qq-pad')),
      inBanner: !!(hit && hit.closest && hit.closest('[class*="banner"]')),
    };
  }).catch(() => null);
}
