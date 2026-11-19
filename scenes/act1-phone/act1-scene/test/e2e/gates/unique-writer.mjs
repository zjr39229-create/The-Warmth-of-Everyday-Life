// 结构门禁 ②：唯一写者（纯 node grep 级断言，无浏览器）
//
// 契约（ACT1-REWRITE-CONTRACTS §0-2 / recon 02 §6.4-③ / recon 02 §7-4；M2 语义更新 2026-11-17）：
//   · **只扫描真正被打进 bundle 的活跃模块**（`.tmp/bundle-inputs.json` 的 live 列表；
//     dead/遗留文件已删除，不再参与唯一写者判定）。
//   · 光球位置只有 orb（src/world/orb.js）一个写者；compat 别名 beacon.pos 只读转发。
//   · 手机姿态唯一写入口 = PhoneControl（src/phone/control.js）→ device.setControlPose；
//     trip 只能走 device.setTripHold 显式接口，不得直接写 raiseTarget/_useTarget（旧降级分支=双实现）。
//
// 判据：每条规则
//   · owner 文件里有合法写点；其他活跃模块出现 violationPatterns → FAIL 列出 file:line
//   · owner 还没有实现 → PENDING（不伪造 PASS）
//   · live 列表不可得 → 回退扫描 src/**（并记录 note）
//
// 输出：##RESULT##{name,kind,pass,status,checks,numbers,notes}
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { resultFromChecks, emitResult, rel, SCENE_ROOT } from '../../_browser.mjs';

const NAME = 'struct-unique-writer';
const SRC = path.join(SCENE_ROOT, 'src');
const BUNDLE_INPUTS = path.join(SCENE_ROOT, '.tmp', 'bundle-inputs.json');
const BUNDLE_GEN = path.join(SCENE_ROOT, '.tmp', 'lead-bundle-inputs.mjs');

// 目标架构白名单（改白名单 = 改契约，必须 Lead 在 ACT1-REWRITE-CONTRACTS.md 记录）
const RULES = [
  {
    id: 'orb.pos',
    desc: '光球位置唯一写者 = src/world/orb.js（beacon.pos 只读转发）',
    allow: ['src/world/orb.js'],
    violationPatterns: [
      /\b(?:orb|beacon)\.pos\s*=(?!=)/g,
      /\b(?:orb|beacon)\.pos\s*\.(?:set|copy|add|sub|lerp|setX|setY|setZ|addScaledVector)\s*\(/g,
      /\b(?:orb|beacon)\.pos\.[xyz]\s*=(?!=)/g,
    ],
    ownerPatterns: [
      /\bthis\.pos\s*=(?!=)/g,
      /\bthis\.pos\s*\.(?:set|copy|add|sub|lerp|setX|setY|setZ|addScaledVector)\s*\(/g,
    ],
  },
  {
    id: 'phone.pose',
    desc: '手机姿态唯一写入口 = PhoneControl → device.setControlPose（trip 只能 device.setTripHold）',
    allow: ['src/phone/control.js'],
    violationPatterns: [
      /\b(?:[A-Za-z_$][\w$]*\.)*(?:raiseTarget|_useTarget)\s*=(?!=)/g,
    ],
    ownerPatterns: [
      /\bthis\.(?:raiseTarget|_useTarget)\s*=(?!=)/g,
      /\.setControlPose\s*\(/g,
      /\bapplySnapshot\s*\(/g,
    ],
  },
  {
    // R5【6】：滚轮抬起叠加低头增量 —— 运行时唯一写者 = PhoneControl（每帧 _updateHeadPitch，
    // 以及 seek/dispose 各写 0 收尾）；player.js 只允许构造器/reset 初始化 this.extraPitch。
    // 外部模块只读叠加（player.updateCamera 合成时只读），不得写 player.extraPitch。
    id: 'player.extraPitch',
    desc: 'extraPitch（滚轮→低头增量）运行时唯一写者 = PhoneControl；player.js 仅初始化/重置',
    allow: ['src/phone/control.js'],
    violationPatterns: [
      /\b(?:[A-Za-z_$][\w$]*\.)*player\.extraPitch\s*=(?!=)/g,
    ],
    ownerPatterns: [
      /\bextraPitch\s*=(?!=)/g,
    ],
  },
];

/** 活跃模块列表：优先用 Lead 的 esbuild metafile 工具重新生成（保证反映当前 src）；失败回退 src/** */
function liveModules() {
  const notes = [];
  try {
    if (fs.existsSync(BUNDLE_GEN)) {
      const r = spawnSync(process.execPath, [BUNDLE_GEN], { cwd: SCENE_ROOT, encoding: 'utf8', timeout: 120000 });
      if (r.status === 0 && fs.existsSync(BUNDLE_INPUTS)) {
        const data = JSON.parse(fs.readFileSync(BUNDLE_INPUTS, 'utf8'));
        if (Array.isArray(data.live) && data.live.length) {
          notes.push(`live 模块=${data.live.length} / dead=${(data.dead || []).length}（来自 esbuild metafile）`);
          return { files: data.live.map((f) => path.join(SCENE_ROOT, f)), dead: data.dead || [], notes };
        }
      } else {
        notes.push(`lead-bundle-inputs.mjs 生成失败（status=${r.status}）：${String(r.stderr || '').slice(0, 160)}`);
      }
    }
  } catch (e) {
    notes.push('读取 bundle-inputs 失败: ' + String(e).slice(0, 160));
  }
  // 回退：扫 src/**（排除 node_modules/legacy）
  const out = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const f = path.join(dir, e.name);
      if (e.isDirectory()) { if (e.name !== 'node_modules' && e.name !== 'legacy') walk(f); }
      else if (/\.(js|jsx|mjs)$/.test(e.name)) out.push(f);
    }
  };
  if (fs.existsSync(SRC)) walk(SRC);
  notes.push('回退为扫描 src/**（bundle inputs 不可用）');
  return { files: out, dead: [], notes };
}

function scan(file, patterns) {
  const text = fs.readFileSync(file, 'utf8');
  const lines = text.split('\n');
  const out = [];
  for (const re of patterns) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(text))) {
      const line = text.slice(0, m.index).split('\n').length;
      out.push({ file, line, col: m.index, code: (lines[line - 1] || '').trim().slice(0, 110) });
      if (re.lastIndex === m.index) re.lastIndex++;
    }
  }
  const seen = new Set();
  return out.filter((h) => {
    const k = `${h.file}:${h.line}:${h.col}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

const live = liveModules();
const checks = [];
const check = (ok, label, detail = '') => { checks.push({ ok: !!ok, label, detail }); console.log(`  ${ok ? '✓' : '✗'} ${label}${detail ? '  (' + detail + ')' : ''}`); };
const numbers = { liveModules: live.files.length, deadModules: live.dead.length, rules: {} };
const notes = live.notes.slice();
let pending = null;

const relOf = (abs) => rel(abs).replace(/^scenes\/act1-phone\/act1-scene\//, '');

for (const rule of RULES) {
  const violations = [];
  let ownerWrites = 0;
  for (const file of live.files) {
    const relFile = relOf(file);
    if (rule.allow.includes(relFile)) {
      ownerWrites += scan(file, rule.ownerPatterns).length;
    } else {
      for (const h of scan(file, rule.violationPatterns)) violations.push({ ...h, relFile });
    }
  }
  numbers.rules[rule.id] = {
    desc: rule.desc,
    allow: rule.allow,
    ownerWrites,
    violations: violations.length,
    hits: violations.map((v) => `${v.relFile}:${v.line} ${v.code}`).slice(0, 30),
  };
  if (violations.length) {
    check(false, `${rule.id} 唯一写者（活跃模块）`,
      `${violations.length} 处越权写：` + violations.slice(0, 6).map((v) => `${v.relFile}:${v.line}`).join(', ') + (violations.length > 6 ? ' …' : ''));
    for (const v of violations.slice(0, 10)) console.log(`      ✗ ${v.relFile}:${v.line}  ${v.code}`);
  } else if (ownerWrites === 0) {
    check(false, `${rule.id} 唯一写者（owner 实现尚未落地）`, `owner ${rule.allow.join(',')} 0 处写点`);
    notes.push(`${rule.id}: owner 文件 ${rule.allow.join(',')} 还没有写点（新实现未落地 → PENDING）`);
    pending = pending || `${rule.id} 待实现`;
  } else {
    check(true, `${rule.id} 唯一写者（活跃模块）`, `owner ${ownerWrites} 处写点、越权 0 处`);
  }
}

const result = resultFromChecks({ name: NAME, kind: 'node', checks, numbers, evidence: [], notes, pending });
emitResult(result);
process.exit(result.pass ? 0 : 1);
