// PBR 校准（bbox 对比 + 屏幕朝向）+ fps 三数字 + C 回合回归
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
try {
  // 1) pbr-off：点云手机 bbox 投影 + fps
  {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await page.goto(BASE + '?noIntro=1&hud=0&pitch=-45&yaw=49', { waitUntil: 'load', timeout: 240000 });
    await page.waitForFunction(() => !!window.__stats, { timeout: 240000 });
    await page.waitForTimeout(600);
    const off = await page.evaluate(() => {
      const v = window.__act2.view; const { fwd, right, up } = v.basis();
      const focal = (innerHeight / 2) / Math.tan(v.fov * Math.PI / 360);
      const proj = (p) => {
        const dx = p.x - v.eye.x, dy = p.y - v.eye.y, dz = p.z - v.eye.z;
        const qx = dx * right.x + dy * right.y + dz * right.z, qy = dx * up.x + dy * up.y + dz * up.z, qz = dx * fwd.x + dy * fwd.y + dz * fwd.z;
        return qz > 0.05 ? [innerWidth / 2 + focal * qx / qz, innerHeight / 2 - focal * qy / qz] : null;
      };
      const phn = window.__phnRec || null;
      const m3 = phn?.mat?.uniforms?.uBasis?.value; const o = phn?.mat?.uniforms?.uOrigin?.value;
      const pts = [];
      for (const sx of [-0.039, 0.039]) for (const sy of [-0.0815, 0.0815]) for (const sz of [0, 0.011]) {
        const p = { x: o.x + m3.elements[0]*sx + m3.elements[3]*sy + m3.elements[6]*sz,
                    y: o.y + m3.elements[1]*sx + m3.elements[4]*sy + m3.elements[7]*sz,
                    z: o.z + m3.elements[2]*sx + m3.elements[5]*sy + m3.elements[8]*sz };
        const q = proj(p); if (q) pts.push(q);
      }
      const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
      return { cx: (Math.min(...xs)+Math.max(...xs))/2, cy: (Math.min(...ys)+Math.max(...ys))/2, w: Math.max(...xs)-Math.min(...xs), h: Math.max(...ys)-Math.min(...ys) };
    });
    const f = await fps(page);
    console.log('pbr-off bbox=', JSON.stringify(off), 'fps=', f.toFixed(1));
    fs.writeFileSync(path.join(OUT, 'calib-off.json'), JSON.stringify({ bbox: off, fps: f }));
    await page.screenshot({ path: path.join(OUT, 'calib-off.png') });
    await page.close();
  }
  // 2) pbr-on：mesh bbox + fps + 相机页回归
  {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await page.goto(BASE + '?pbrPhone=1&noIntro=1&hud=0&pitch=-45&yaw=49', { waitUntil: 'load', timeout: 240000 });
    await page.waitForFunction(() => !!window.__pbrPhone, { timeout: 240000 });
    await page.waitForTimeout(400);
    const on = await page.evaluate(() => {
      const v = window.__act2.view; const { fwd, right, up } = v.basis();
      const focal = (innerHeight / 2) / Math.tan(v.fov * Math.PI / 360);
      const proj = (p) => {
        const dx = p.x - v.eye.x, dy = p.y - v.eye.y, dz = p.z - v.eye.z;
        const qx = dx * right.x + dy * right.y + dz * right.z, qy = dx * up.x + dy * up.y + dz * up.z, qz = dx * fwd.x + dy * fwd.y + dz * fwd.z;
        return qz > 0.05 ? [innerWidth / 2 + focal * qx / qz, innerHeight / 2 - focal * qy / qz] : null;
      };
      window.__pbrPhone.updateWorldMatrix(true, true);
      // 用场景自身 THREE：从任意 Points 的构造函数拿不到，改用 geometry 递归包围盒
      const bb = { min: [1e9,1e9,1e9], max: [-1e9,-1e9,-1e9] };
      window.__pbrPhone.traverse((o) => { if (o.isMesh && o.geometry) { o.geometry.computeBoundingBox(); const b = o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld);
        bb.min = [Math.min(bb.min[0], b.min.x), Math.min(bb.min[1], b.min.y), Math.min(bb.min[2], b.min.z)];
        bb.max = [Math.max(bb.max[0], b.max.x), Math.max(bb.max[1], b.max.y), Math.max(bb.max[2], b.max.z)]; } });
      const pts = [];
      for (const x of [bb.min[0], bb.max[0]]) for (const y of [bb.min[1], bb.max[1]]) for (const z of [bb.min[2], bb.max[2]]) {
        const q = proj({ x, y, z }); if (q) pts.push(q);
      }
      const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
      return { cx: (Math.min(...xs)+Math.max(...xs))/2, cy: (Math.min(...ys)+Math.max(...ys))/2, w: Math.max(...xs)-Math.min(...xs), h: Math.max(...ys)-Math.min(...ys) };
    });
    const f = await fps(page);
    console.log('pbr-on bbox=', JSON.stringify(on), 'fps=', f.toFixed(1));
    fs.writeFileSync(path.join(OUT, 'calib-on.json'), JSON.stringify({ bbox: on, fps: f }));
    await page.screenshot({ path: path.join(OUT, 'calib-on.png') });
    await page.close();
  }
  // 3) C 回合回归（pbr-on）
  {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await page.goto(BASE + '?pbrPhone=1&camera=1&cameraShot=1&noIntro=1&hud=0', { waitUntil: 'load', timeout: 240000 });
    await page.waitForFunction(() => ['shutter','frozen','birds','dark','whiteout','exit'].includes(window.__act2?.camera?.state), { timeout: 30000 });
    const st = await page.evaluate(() => ({ state: window.__act2.camera.state, photo: !!window.__act2.camera.photo, rt: [window.__act2.camera.rt?.width, window.__act2.camera.rt?.height] }));
    console.log('camera regression:', JSON.stringify(st));
    await page.screenshot({ path: path.join(OUT, 'camera-regression.png') });
    await page.close();
  }
} finally { await browser.close(); }
