// 统一的浏览器启动器（2026-11-12 起：独显恢复，走 D3D11/ANGLE 真 GPU）
//
// 规则（Lead 定）：
//   · 浏览器验证必须走 _work/tools/run-browser-test.ps1（串行锁 + chrome 钉 6 核）
//   · 迭代用 640×360，1280×720 只出终版图
//   · 测完必须 browser.close()
//   · 启动后自检：UNMASKED_RENDERER_WEBGL 里没有 NVIDIA → 警告并回退 SwiftShader
//
// 用法：
//   import { launchTestBrowser } from './_browser.mjs';
//   const browser = await launchTestBrowser();
import { chromium } from 'playwright-core';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

// 注意：不要再手动加 --headless=new —— Playwright 自己会传 headless 参数，
// 重复/冲突会导致 renderer 进程直接崩（表现为 "Target page has been closed"）。
const GPU_ARGS = [
  '--use-angle=d3d11',
  '--enable-gpu',
  '--disable-gpu-sandbox',
  '--no-sandbox',
  '--allow-file-access-from-files',
  '--disable-dev-shm-usage',
];
const SW_ARGS = [
  '--use-angle=swiftshader',
  '--enable-unsafe-swiftshader',
  '--disable-gpu-sandbox',
  '--allow-file-access-from-files',
];

async function probeGpu(browser) {
  const page = await browser.newPage();
  try {
    const info = await page.evaluate(() => {
      const c = document.createElement('canvas');
      const gl = c.getContext('webgl2') || c.getContext('webgl');
      if (!gl) return null;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      return {
        renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
        vendor: ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR),
      };
    });
    return info;
  } finally {
    await page.close();
  }
}

export async function launchTestBrowser() {
  let browser = await chromium.launch({ executablePath: CHROME, args: GPU_ARGS });
  let info = await probeGpu(browser);
  const gpuOk = info && /NVIDIA/i.test(String(info.renderer));
  if (!gpuOk) {
    console.warn('[browser] ⚠ 没拿到 NVIDIA 渲染器（可能是集显/软件渲染），回退 SwiftShader：', JSON.stringify(info));
    await browser.close();
    browser = await chromium.launch({ executablePath: CHROME, args: SW_ARGS });
    info = await probeGpu(browser);
  } else {
    console.log('[browser] GPU:', info.renderer);
  }
  browser.__rendererInfo = info;
  return browser;
}

export const CHROME_PATH = CHROME;
