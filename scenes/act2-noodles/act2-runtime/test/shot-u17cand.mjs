// U17 候选路径投影验证：端点/中点、车投影宽度、遮挡重叠率
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';

const require = createRequire('E:/Integration/scenes/act1-phone/act1-scene/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.env.ACT2_URL || 'http://127.0.0.1:8124/scenes/act2-noodles/act2-runtime/';
const OUT = path.join(ROOT, 'shots', 'u17');
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({
  executablePath: CHROME,
  args: ['--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox'],
});
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto(BASE + '?noIntro=1&hud=0&pitch=-8&yaw=20', { waitUntil: 'load', timeout: 180000 });
  await page.waitForFunction(() => !!window.__stats, { timeout: 180000 });
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(OUT, 'cand-street-view.png') });
  const data = await page.evaluate(() => {
    const v = window.__act2.view;
    const { fwd, right, up } = v.basis();
    const focal = (innerHeight / 2) / Math.tan(v.fov * Math.PI / 360);
    const proj = (x, y, z) => {
      const dx = x - v.eye.x, dy = y - v.eye.y, dz = z - v.eye.z;
      const qx = dx * right.x + dy * right.y + dz * right.z;
      const qy = dx * up.x + dy * up.y + dz * up.z;
      const qz = dx * fwd.x + dy * fwd.y + dz * fwd.z;
      if (qz <= 0.05) return null;
      return [innerWidth / 2 + focal * qx / qz, innerHeight / 2 - focal * qy / qz];
    };
    const groundY = (x, z) => 1.129 + 0.006 * x - 0.126 * z;
    const cands = {
      A: { p0: [1.0, 3.0], p1: [8.0, 3.0] },
      B: { p0: [0.0, 4.0], p1: [9.0, 4.0] },
      C: { p0: [3.0, 2.2], p1: [3.0, 8.0] },
    };
    const occl = [
      ['stall', 6.2, 0.99, 1.4, 2.6, 2.2],
      ['table1', 3.16, 0.74, -0.22, 1.2, 1.2],
      ['table2', 2.73, 0.74, 0.2, 1.2, 1.2],
      ['table3', 0.8, 0.74, 2.6, 1.2, 1.2],
      ['npc_sit', 3.71, 0.86, 2.33, 0.9, 1.6],
      ['npc_walk', 2.2, 0.75, 3.2, 0.8, 1.7],
    ];
    const rects = [];
    for (const [name, ox, oy, oz, w, h] of occl) {
      const pts = [];
      for (const dx of [-w / 2, w / 2]) for (const dz of [-h / 2, h / 2]) {
        const p = proj(ox + dx, oy, oz + dz); if (p) pts.push(p);
        const p2 = proj(ox + dx, oy + 1.7, oz + dz); if (p2) pts.push(p2);
      }
      if (pts.length) {
        const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
        rects.push([name, Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]);
      }
    }
    const out = {};
    for (const [k, c] of Object.entries(cands)) {
      const n = 21; const sp = [];
      for (let i = 0; i < n; i++) {
        const t = i / (n - 1);
        const x = c.p0[0] + (c.p1[0] - c.p0[0]) * t;
        const z = c.p0[1] + (c.p1[1] - c.p0[1]) * t;
        const y = groundY(x, z);
        const s = proj(x, y, z);
        if (s) sp.push(s);
      }
      const end0 = proj(c.p0[0], groundY(c.p0[0], c.p0[1]), c.p0[1]);
      const end1 = proj(c.p1[0], groundY(c.p1[0], c.p1[1]), c.p1[1]);
      const mid = (() => {
        const x = (c.p0[0] + c.p1[0]) / 2, z = (c.p0[1] + c.p1[1]) / 2;
        return proj(x, groundY(x, z), z);
      })();
      const inFrame = sp.filter((p) => p[0] >= 128 && p[0] <= 1152 && p[1] >= 72 && p[1] <= 648).length;
      const upper = sp.filter((p) => p[1] >= 72 && p[1] <= 396).length;
      // 车宽：沿路径取中点前后 1.8m 的两点投影距离
      let widthPx = 0;
      if (sp.length > 4) {
        const len = Math.hypot(c.p1[0] - c.p0[0], c.p1[1] - c.p0[1]);
        const ux = (c.p1[0] - c.p0[0]) / len, uz = (c.p1[1] - c.p0[1]) / len;
        const mx = (c.p0[0] + c.p1[0]) / 2, mz = (c.p0[1] + c.p1[1]) / 2;
        const q0 = proj(mx - ux * 2.1, groundY(mx - ux * 2.1, mz - uz * 2.1), mz - uz * 2.1);
        const q1 = proj(mx + ux * 2.1, groundY(mx + ux * 2.1, mz + uz * 2.1), mz + uz * 2.1);
        if (q0 && q1) widthPx = Math.hypot(q1[0] - q0[0], q1[1] - q0[1]);
      }
      // 遮挡重叠：路径采样点落入任一 occluder 屏幕 AABB
      let hit = 0;
      for (const p of sp) {
        if (rects.some((r) => p[0] >= r[1] && p[0] <= r[3] && p[1] >= r[2] && p[1] <= r[4])) hit++;
      }
      out[k] = { end0, mid, end1, samples: sp.length, inFrame, upper55: upper, widthPx: Math.round(widthPx), hitRatio: +(hit / sp.length).toFixed(2), rects };
    }
    return out;
  });
  fs.writeFileSync(path.join(OUT, 'cand.json'), JSON.stringify(data, null, 1));
  for (const k of ['A', 'B', 'C']) {
    const c = data[k];
    const f = (p) => (p ? `(${Math.round(p[0])},${Math.round(p[1])})` : 'null');
    console.log(k, 'end0', f(c.end0), 'mid', f(c.mid), 'end1', f(c.end1), '| inFrame', c.inFrame + '/' + c.samples, 'upper55', c.upper55 + '/' + c.samples, 'width', c.widthPx + 'px', 'hit', c.hitRatio);
  }
  await page.close();
} finally {
  await browser.close();
}
