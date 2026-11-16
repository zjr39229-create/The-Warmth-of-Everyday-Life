// 诊断：抓出 D3D11 下产生 "Program Info Log: warning X3595 ..." 的到底是哪个 program。
// 做法：在页面初始化前包一层 gl.getProgramInfoLog —— three 每次拿到非空日志都会 console.warn，
// 我们在这里把「attached shaders 的源码特征」一起打出来（不用起 devtools）。
// 用法：pwsh -File _work\tools\run-browser-test.ps1 -Name act1-phone -Command "node scenes/act1-phone/act1-scene/test/diag-shader.mjs"
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchTestBrowser } from './_browser.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const BASE = 'file:///' + path.join(ROOT, 'index.html').replace(/\\/g, '/') + '?dpr=1';

const browser = await launchTestBrowser();
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });

await page.addInitScript(() => {
  window.__PROG_LOGS = [];
  const wrapCtx = (Ctx) => {
    if (!Ctx) return;
    const orig = Ctx.prototype.getProgramInfoLog;
    if (!orig) return;
    Ctx.prototype.getProgramInfoLog = function (prog) {
      const log = orig.call(this, prog);
      if (log && log.trim() && window.__PROG_LOGS.length < 12) {
        let shaders = [];
        try {
          const sh = this.getAttachedShaders ? this.getAttachedShaders(prog) : [];
          shaders = (sh || []).map((s) => {
            const src = this.getShaderSource(s) || '';
            const defs = (src.match(/#define [A-Z0-9_]+/g) || []).join(' ');
            return {
              type: this.getShaderParameter(s, this.SHADER_TYPE),
              len: src.length,
              defs: defs.slice(0, 700),
              head: src.split('\n').filter((l) => l.trim() && !l.trim().startsWith('//')).slice(0, 6).join(' | ').slice(0, 500),
              hasCubeUV: /textureCubeUV|CUBE_UV/.test(src),
              hasClearcoat: /CLEARCOAT/.test(src),
              hasLoop: /for\s*\(\s*(int|float)\s+/.test(src),
            };
          });
        } catch (e) { shaders = ['<err ' + e.message + '>']; }
        window.__PROG_LOGS.push({ log: log.slice(0, 400), shaders });
      }
      return log;
    };
  };
  wrapCtx(window.WebGLRenderingContext);
  wrapCtx(window.WebGL2RenderingContext);
});

await page.goto(BASE, { waitUntil: 'load', timeout: 180000 });
await page.waitForFunction(() => !!window.__TEST?.phone?.ready, { timeout: 180000 });
await page.evaluate(async () => {
  const T = window.__TEST;
  T.hideUI(); T.skipFade();
  T.phone.setRaise(1); T.phone.raise = 1;
  T.player.setPose(T.player.pos.x, T.player.feet, T.player.pos.z, T.player.yaw, -0.62);
  await T.waitFrames(4);
  T.phone.toggleUse();
  await T.waitFrames(12);
});
const dumps = await page.evaluate(() => window.__PROG_LOGS);
console.log('captured program logs:', dumps.length);
for (const d of dumps) {
  console.log('\n--- log:', d.log.replace(/\n/g, ' | ').slice(0, 220));
  for (const s of d.shaders) {
    if (typeof s === 'string') { console.log('  ', s); continue; }
    console.log(`  shader type=${s.type} len=${s.len} cubeUV=${s.hasCubeUV} clearcoat=${s.hasClearcoat} loop=${s.hasLoop}`);
    console.log('   defs:', s.defs.slice(0, 500));
    console.log('   head:', s.head);
  }
}
await browser.close();
