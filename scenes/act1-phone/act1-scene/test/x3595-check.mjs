// X3595 / shader 编译警告四变体快检（只查 shader，不做行为断言）
// 运行：pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name act1-phone `
//        -Command "node test/x3595-check.mjs"
import { launchTestBrowser } from './_browser.mjs';

const ROOT = 'E:/Integration/scenes/act1-phone/act1-scene';
const ENTRY = process.env.ACT1_ENTRY || 'index.html';
const SHADER_RE = /X3595|THREE\.WebGLProgram|shader|program|compile|VALIDATE_STATUS/i;

const INIT = `
  window.__PROG_LOGS = window.__PROG_LOGS || [];
  (function () {
    const wrap = (proto) => {
      if (!proto) return;
      const orig = proto.getProgramInfoLog;
      if (!orig || orig.__wrapped) return;
      const w = function (program) {
        const log = orig.call(this, program);
        if (log && log.trim()) {
          try {
            const shaders = this.getAttachedShaders(program) || [];
            const src = shaders.map((s) => this.getShaderSource(s)).join('\\n');
            const defs = src.match(/#define\\s+\\w+/g) || [];
            window.__PROG_LOGS.push({ log: String(log).slice(0, 300), frag: src.length, defs: defs.slice(0, 12) });
          } catch (e) { window.__PROG_LOGS.push({ log: String(log).slice(0, 300), err: String(e) }); }
        }
        return log;
      };
      w.__wrapped = true;
      proto.getProgramInfoLog = w;
    };
    wrap(window.WebGLRenderingContext && WebGLRenderingContext.prototype);
    wrap(window.WebGL2RenderingContext && WebGL2RenderingContext.prototype);
  })();
`;

const browser = await launchTestBrowser();
const variants = [
  ['A_default', ''],
  ['B_glass0', '&glass=0'],
  ['C_green', '&phone=green'],
  ['D_glass0_green', '&glass=0&phone=green'],
];
const out = {};
for (const [label, query] of variants) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.type() + ': ' + m.text().slice(0, 300)); });
  await page.addInitScript(INIT);
  await page.goto('file:///' + ROOT + '/' + ENTRY + '?dpr=1' + query, { waitUntil: 'load', timeout: 180000 });
  await page.waitForFunction(() => !!window.__TEST?.phone?.ready, { timeout: 180000 });
  await page.waitForFunction(() => (window.__TEST?.frames || 0) > 30, { timeout: 180000 });
  // 进 USE：让手机壳 + 玻璃反射（独立 RT + 自己那份 StandardMaterial）全部编译
  await page.evaluate(async () => {
    const T = window.__TEST;
    T.hideUI(); T.skipFade();
    T.phone.raiseTarget = 1; T.phone.raise = 1;
    T.player.setPose(T.player.pos.x, T.player.feet, T.player.pos.z, T.player.yaw, -0.62);
    await T.waitFrames(4);
    T.phone.toggleUse();
    await T.waitFrames(20);
  }).catch((e) => errs.push('fatal: ' + e.message));
  const gpu = await page.evaluate(() => {
    const gl = document.querySelector('#view').getContext('webgl2');
    const ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
    return ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : 'n/a';
  }).catch(() => 'n/a');
  const progLogs = await page.evaluate(() => window.__PROG_LOGS || []).catch(() => []);
  const shaderErrs = errs.filter((e) => SHADER_RE.test(e));
  out[label] = { gpu, shaderErrs: shaderErrs.length, totalErrs: errs.length, progLogs: progLogs.length,
    sample: shaderErrs.slice(0, 2) };
  console.log('[x3595]', label, JSON.stringify({ shaderErrs: shaderErrs.length, progLogs: progLogs.length, totalErrs: errs.length }));
  shaderErrs.slice(0, 2).forEach((e) => console.log('   ', e.slice(0, 500)));
  await page.close();
}
const total = Object.values(out).reduce((n, v) => n + v.shaderErrs + v.progLogs, 0);
console.log(JSON.stringify({ total, out }, null, 1));
console.log(total === 0 ? 'PASS x3595' : 'FAIL x3595');
await browser.close();
process.exit(total === 0 ? 0 : 1);
