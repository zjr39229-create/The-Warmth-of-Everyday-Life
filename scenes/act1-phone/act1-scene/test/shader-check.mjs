// D3D11/ANGLE 下的 shader 链接错误复现 + 隔离：
//   变体 A 默认（白机身 + 玻璃反射）
//   变体 B ?glass=0        （去掉玻璃反射层）
//   变体 C ?phone=green    （去掉白色材质改回旧绿）
//   变体 D ?glass=0&phone=green
// 对比四者有没有 "Shader Error ... VALIDATE_STATUS"，定位是哪套 program。
// 用法：pwsh -File _work\tools\run-browser-test.ps1 -Name act1-phone -Command "node test/shader-check.mjs"
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchTestBrowser } from './_browser.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const BASE = 'file:///' + path.join(ROOT, 'index.html').replace(/\\/g, '/') + '?dpr=1';

const browser = await launchTestBrowser();
const results = [];

async function run(label, query) {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') errors.push(`[${m.type()}] ${m.text()}`);
  });
  await page.goto(BASE + query, { waitUntil: 'load', timeout: 180000 });
  await page.waitForFunction(() => !!window.__TEST?.phone?.ready, { timeout: 180000 });
  // 进 USE：让手机层 + 玻璃反射都真正渲染一次
  await page.evaluate(async () => {
    const T = window.__TEST;
    T.hideUI();
    T.skipFade();
    T.phone.setRaise(1);
    T.phone.raise = 1;
    T.player.setPose(T.player.pos.x, T.player.feet, T.player.pos.z, T.player.yaw, -0.62);
    await T.waitFrames(2);
    T.phone.toggleUse();
    await T.waitFrames(8);
  });
  const gpu = await page.evaluate(() => {
    const c = document.querySelector('#view');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    const ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
    return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'n/a';
  });
  const shaderErrs = errors.filter((e) => /Shader Error|WebGLProgram|VALIDATE_STATUS|GL_INVALID/i.test(e));
  const allErrs = errors.filter((e) => e.startsWith('[error]'));
  results.push({ label, gpu, shaderErrs: shaderErrs.length, allErrs: allErrs.length, sample: shaderErrs.slice(0, 3) });
  console.log(`\n=== ${label} ===`);
  console.log('  gpu:', gpu);
  console.log('  shader errors:', shaderErrs.length, ' other errors:', allErrs.length);
  if (shaderErrs.length) shaderErrs.slice(0, 3).forEach((e) => console.log('   ', e.slice(0, 700)));
  if (allErrs.length) allErrs.slice(0, 4).forEach((e) => console.log('   [err]', e.slice(0, 300)));
  await page.close();
}

await run('A 默认(白+玻璃)', '');
await run('B glass=0', '&glass=0');
await run('C phone=green', '&phone=green');
await run('D glass=0+green', '&glass=0&phone=green');

console.log('\n=== 汇总 ===');
for (const r of results) console.log(`${r.label}: shaderErrs=${r.shaderErrs} allErrs=${r.allErrs} gpu=${r.gpu}`);
await browser.close();
