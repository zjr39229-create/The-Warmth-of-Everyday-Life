// PBR 默认启用最终验证：默认图 / pbrOff 空位置 / bbox(Box3) / 拿起3帧 / fps
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
const require = createRequire('E:/Integration/scenes/act1-phone/act1-scene/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.env.ACT2_URL || 'http://127.0.0.1:8124/scenes/act2-noodles/act2-runtime/';
const OUT = path.join(ROOT, 'shots', 'u1phone');
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: CHROME, args: ['--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox'] });
const fps = async (page, ms = 2000) => page.evaluate((t) => new Promise((res) => {
  let n = 0; const t0 = performance.now();
  const f = () => { n++; if (performance.now() - t0 >= t) res(n / ((performance.now() - t0) / 1000)); else requestAnimationFrame(f); };
  requestAnimationFrame(f);
}), ms);
const bboxOf = (page, kind) => page.evaluate(async (k) => {
  const v = window.__act2.view; const { fwd, right, up } = v.basis();
  const focal = (innerHeight / 2) / Math.tan(v.fov * Math.PI / 360);
  const proj = (x, y, z) => {
    const dx = x - v.eye.x, dy = y - v.eye.y, dz = z - v.eye.z;
    const qx = dx * right.x + dy * right.y + dz * right.z, qy = dx * up.x + dy * up.y + dz * up.z, qz = dx * fwd.x + dy * fwd.y + dz * fwd.z;
    return qz > 0.05 ? [innerWidth / 2 + focal * qx / qz, innerHeight / 2 - focal * qy / qz] : null;
  };
  let pts = [];
  if (k === 'pbr') {
    const THREE = await import('/scenes/act2-noodles/act2-runtime/vendor/three/three.module.js');
    const box = new THREE.Box3().setFromObject(window.__pbrPhone);
    for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
      const q = proj(x, y, z); if (q) pts.push(q);
    }
  } else {
    const phn = window.__phnRec;
    const m3 = phn.mat.uniforms.uBasis.value; const o = phn.mat.uniforms.uOrigin.value;
    for (const sx of [-0.039, 0.039]) for (const sy of [-0.0815, 0.0815]) for (const sz of [0, 0.011]) {
      const q = proj(o.x + m3.elements[0]*sx + m3.elements[3]*sy + m3.elements[6]*sz,
                    o.y + m3.elements[1]*sx + m3.elements[4]*sy + m3.elements[7]*sz,
                    o.z + m3.elements[2]*sx + m3.elements[5]*sy + m3.elements[8]*sz);
      if (q) pts.push(q);
    }
  }
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  return { cx: (Math.min(...xs)+Math.max(...xs))/2, cy: (Math.min(...ys)+Math.max(...ys))/2, w: Math.max(...xs)-Math.min(...xs), h: Math.max(...ys)-Math.min(...ys) };
}, kind);
try {
  // A) 默认机位（PBR 默认开启）
  {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await page.goto(BASE + '?noIntro=1&hud=0&pitch=-45&yaw=49', { waitUntil: 'load', timeout: 240000 });
    await page.waitForFunction(() => !!window.__pbrPhone, { timeout: 40000 });
    await page.waitForTimeout(400);
    const bb = await bboxOf(page, 'pbr');
    const f = await fps(page);
    console.log('DEFAULT pbr bbox=', JSON.stringify(bb), 'fps=', f.toFixed(1));
    await page.screenshot({ path: path.join(OUT, 'final-default-pbr.png') });
    const bbPts = await bboxOf(page, 'points');
    console.log('points bbox=', JSON.stringify(bbPts));
    fs.writeFileSync(path.join(OUT, 'final-bbox.json'), JSON.stringify({ pbr: bb, points: bbPts, fps: f }));
    await page.close();
  }
  // B) pbrOff：手机位置应为空
  {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await page.goto(BASE + '?pbrOff=1&noIntro=1&hud=0&pitch=-45&yaw=49', { waitUntil: 'load', timeout: 240000 });
    await page.waitForFunction(() => !!window.__stats, { timeout: 240000 });
    await page.waitForTimeout(800);
    const st = await page.evaluate(() => ({ pbr: !!window.__pbrPhone, points: !!window.__phnRec?.pts?.visible }));
    const f = await fps(page);
    console.log('pbrOff state=', JSON.stringify(st), 'fps=', f.toFixed(1));
    await page.screenshot({ path: path.join(OUT, 'final-pbrOff-empty.png') });
    await page.close();
  }
  // C) 拿起/翻转 3 帧 + 相机页
  {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await page.goto(BASE + '?camera=1&noIntro=1&hud=0', { waitUntil: 'load', timeout: 240000 });
    await page.waitForFunction(() => !!window.__pbrPhone && window.__act2?.camera?.active, { timeout: 40000 });
    let prev = 0;
    for (const [i, at] of [[1, 250], [2, 1000], [3, 1800]]) {
      await page.waitForTimeout(at - prev); prev = at;
      const st = await page.evaluate(() => ({ state: window.__act2.camera.state, pos: window.__pbrPhone?.position?.toArray?.() }));
      console.log('pickup frame', i, 't=', at, JSON.stringify(st));
      await page.screenshot({ path: path.join(OUT, `pickup-${i}.png`) });
    }
    await page.close();
  }
} finally { await browser.close(); }
