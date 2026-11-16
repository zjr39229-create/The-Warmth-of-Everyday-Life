// test/_playwright.mjs —— 可移植的 playwright-core 解析器
//
// 旧测试脚本写死了 `createRequire('E:/Integration/scenes/.../package.json')`，
// 换一台机器就找不到 playwright-core。这里改成按顺序找：
//   1) 环境变量 PLAYWRIGHT_CORE（目录或 index.js）
//   2) %TEMP%/shell-verify/node_modules/playwright-core
//   3) 仓库根 node_modules/playwright-core
//   4) 常规 require('playwright-core')
//
// 安装（仓库外）：
//   $d = "$env:TEMP\shell-verify"; mkdir $d; cd $d; npm init -y; npm i playwright-core
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../../../..');

function candidates() {
  const list = [];
  if (process.env.PLAYWRIGHT_CORE) list.push(process.env.PLAYWRIGHT_CORE);
  const temp = process.env.TEMP || process.env.TMP;
  if (temp) list.push(path.join(temp, 'shell-verify', 'node_modules', 'playwright-core'));
  list.push(path.join(repoRoot, 'node_modules', 'playwright-core'));
  list.push('playwright-core');
  return list;
}

let mod = null;
const tried = [];
for (const c of candidates()) {
  try {
    let target = c;
    if (fs.existsSync(c) && fs.statSync(c).isDirectory()) target = path.join(c, 'index.js');
    mod = require(target);
    break;
  } catch (e) {
    tried.push(c);
  }
}
if (!mod) {
  throw new Error(
    '找不到 playwright-core。请先装到仓库外：\n' +
      '  $d = "$env:TEMP\\shell-verify"; mkdir $d; cd $d; npm init -y; npm i playwright-core\n' +
      '或设置 PLAYWRIGHT_CORE 指向 playwright-core 目录/index.js。\n' +
      '已尝试：' + tried.join(' | ')
  );
}

export const { chromium, firefox, webkit } = mod;
export default mod;
