// 第一幕单元测试 · 极简断言库（纯 node，无依赖）
//
// 用法：
//   import { test, check, eq, near, report } from './_lib.mjs';
//   test('clock.battery', () => { eq(batteryAt(0), 21); near(batteryAt(60), 11, 1e-9); });
//   report();   // 任一失败 → process.exit(1)
//
// 约定：每个测试文件独立可跑（node test/unit/xxx.mjs），不依赖浏览器、不写文件。

const fails = [];
const passes = [];
let current = '';

export function test(name, fn) {
  current = name;
  try {
    const r = fn();
    if (r && typeof r.then === 'function') {
      throw new Error('test() 不支持 async；请用 testAsync()');
    }
  } catch (e) {
    fails.push({ name, error: e });
    console.error(`FAIL  ${name}\n      ${e && e.stack ? e.stack.split('\n').slice(0, 3).join('\n      ') : e}`);
  }
}

const asyncPromises = [];
export function testAsync(name, fn) {
  current = name;
  const p = (async () => {
    try {
      await fn();
    } catch (e) {
      fails.push({ name, error: e });
      console.error(`FAIL  ${name}\n      ${e && e.stack ? e.stack.split('\n').slice(0, 3).join('\n      ') : e}`);
    }
  })();
  asyncPromises.push(p);
  return p;
}

/** 先等所有 testAsync 完成再出报告（推荐 async 测试文件用）。 */
export async function reportAsync() {
  await Promise.allSettled(asyncPromises);
  report();
}

export function check(name, ok, detail = '') {
  // 兼容两种调用序（历史遗留）：check('label', cond) 正确序；check(cond, 'label') 旧序。
  // 旧序此前会把 'label'(truthy) 当 ok → 断言恒真（假绿）；R5 起统一识别，避免门禁失真。
  let label = name;
  let condition = ok;
  if (typeof name === 'boolean') {
    label = typeof ok === 'string' ? ok : (detail || 'check');
    condition = name;
    if (typeof ok === 'string') detail = '';
    else detail = detail || '';
  }
  if (condition) {
    passes.push(label);
    return true;
  }
  fails.push({ name: label, error: new Error(`check failed ${detail}`) });
  console.error(`FAIL  ${label}${detail ? '  (' + detail + ')' : ''}`);
  return false;
}

export function eq(actual, expected, label = '') {
  const ok = Object.is(actual, expected) || actual === expected;
  return check(label || `eq(${fmt(actual)}, ${fmt(expected)})`, ok, ok ? '' : `got ${fmt(actual)} want ${fmt(expected)}`);
}

export function neq(actual, unexpected, label = '') {
  const ok = actual !== unexpected;
  return check(label || `neq ${fmt(unexpected)}`, ok, ok ? '' : `got ${fmt(actual)}`);
}

export function near(actual, expected, eps = 1e-6, label = '') {
  const ok = typeof actual === 'number' && Number.isFinite(actual) && Math.abs(actual - expected) <= eps;
  return check(label || `near(${fmt(actual)}, ${fmt(expected)}, ${eps})`, ok, ok ? '' : `diff ${Math.abs(actual - expected)}`);
}

export function ok(cond, label = '') {
  return check(label || 'ok', !!cond);
}

export function between(actual, lo, hi, label = '') {
  const good = typeof actual === 'number' && actual >= lo && actual <= hi;
  return check(label || `between(${fmt(actual)}, ${lo}, ${hi})`, good, good ? '' : 'out of range');
}

export function throws(fn, label = '') {
  try { fn(); return check(label || 'throws', false, 'did not throw'); }
  catch (e) { return check(label || 'throws', true); }
}

export function noThrow(fn, label = '') {
  try { fn(); return check(label || 'noThrow', true); }
  catch (e) { return check(label || 'noThrow', false, String(e)); }
}

export function report() {
  const total = passes.length + fails.length;
  const name = process.argv[1] ? process.argv[1].split(/[\\/]/).pop() : 'tests';
  if (fails.length === 0) {
    console.log(`[unit] ${name}: PASS ${total}/${total}`);
    process.exit(0);
  } else {
    console.log(`[unit] ${name}: FAIL ${fails.length}/${total}`);
    for (const f of fails) console.log(`  - ${f.name}`);
    process.exit(1);
  }
}

function fmt(v) {
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : v.toFixed(6);
  return String(v);
}

export const failsList = () => fails.slice();
