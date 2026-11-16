// shell/tools/_playwright.mjs —— playwright-core 的定位器（仓库外安装，不污染仓库）
//
// 解析顺序：
//   1) 环境变量 PLAYWRIGHT_CORE：目录或 index.js 路径
//   2) %TEMP%\shell-verify\node_modules\playwright-core（本机临时安装）
//   3) 常规 require('playwright-core')（NODE_PATH / 当前目录 node_modules）
//
// 安装（仓库外）：
//   $d = "$env:TEMP\shell-verify"; mkdir $d; cd $d; npm init -y; npm i playwright-core
//
// 本文件只做 require 转发，避免每个验证脚本重复写解析逻辑。
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';

const require = createRequire(import.meta.url);

function candidates() {
  const list = [];
  if (process.env.PLAYWRIGHT_CORE) list.push(process.env.PLAYWRIGHT_CORE);
  const temp = process.env.TEMP || process.env.TMP;
  if (temp) list.push(path.join(temp, 'shell-verify', 'node_modules', 'playwright-core'));
  list.push('playwright-core');
  return list;
}

let mod = null;
const tried = [];
for (const c of candidates()) {
  try {
    // 目录 → 解析到包入口；文件 → 直接 require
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
      '或设置环境变量 PLAYWRIGHT_CORE 指向 playwright-core 目录/index.js。\n' +
      '已尝试：' + tried.join(' | ')
  );
}

export const { chromium, firefox, webkit } = mod;
export default mod;
