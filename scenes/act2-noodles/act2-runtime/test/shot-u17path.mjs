// U17 车辆路径诊断：俯视图 + 把路径线/关键物件位置投影到截图上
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
  await page.goto(BASE + '?noIntro=1&hud=0&pitch=-80&yaw=0', { waitUntil: 'load', timeout: 180000 });
  await page.waitForFunction(() => !!window.__stats, { timeout: 180000 });
  await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(OUT, 'path-top.png') });
  const data = await page.evaluate(() => {
    const v = window.__act2.view;
    const { fwd, right, up } = v.basis();
    const focal = (innerHeight / 2) / Math.tan(v.fov * Math.PI / 360);
    const proj = (p) => {
      const dx = p[0] - v.eye.x, dy = p[1] - v.eye.y, dz = p[2] - v.eye.z;
      const qx = dx * right.x + dy * right.y + dz * right.z;
      const qy = dx * up.x + dy * up.y + dz * up.z;
      const qz = dx * fwd.x + dy * fwd.y + dz * fwd.z;
      if (qz <= 0.05) return null;
      return [innerWidth / 2 + focal * qx / qz, innerHeight / 2 - focal * qy / qz];
    };
    const line = [];
    for (let i = 0; i <= 40; i++) {
      const t = i / 40, z = 1.0 + t * 9.0;
      line.push(proj([2.0, 1.141 - 0.126 * z, z]));
    }
    const marks = {
      bowl: proj([3.064, 0.73, -0.362]),
      stall: proj([6.2, 0.99, 1.4]),
      table1: proj([3.16, 0.73, -0.22]),
      table2: proj([2.73, 0.73, 0.2]),
      npc_sit: proj([3.712, 0.86, 2.326]),
      npc_walk: proj([2.2, 0.75, 3.2]),
    };
    return { line, marks };
  });
  fs.writeFileSync(path.join(OUT, 'path-proj.json'), JSON.stringify(data));
  console.log('projected path + marks saved');
  await page.close();
} finally {
  await browser.close();
}
