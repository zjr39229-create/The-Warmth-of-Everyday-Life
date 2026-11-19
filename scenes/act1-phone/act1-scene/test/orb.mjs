// 光球"被看见"判据单元门禁（纯 node，不碰浏览器）。
//
// 旧版 orb.mjs 验证的是已死的 orbLogic.orbStep（finish/sink 状态机，recon 03 §7.2 T-08），
// 现改为验证新 `seenInfo()` 的几何判据（契约 §6：视锥内 && 屏幕内(留 10%) && 视线夹角<25°）。
//
// 用法：node test/orb.mjs
import { seenInfo, makeCamState, ORB_TUNE } from '../src/world/orbLogic.js';
import { test, check, near, report } from './unit/_lib.mjs';

const DEG = Math.PI / 180;
const out = { seen: false, onScreen: false, angle: 0, ndcX: 0, ndcY: 0, dist: 0 };

function cam(over = {}) {
  const c = makeCamState();
  Object.assign(c, over);
  return c;
}

test('正前方同高 → 看见', () => {
  const c = cam({ x: 0, y: 1.62, z: 0, yaw: 0, pitch: 0, fovDeg: 58, aspect: 16 / 9 });
  seenInfo(out, c, { x: 0, y: 1.62, z: -8 });
  check('seen', out.seen, JSON.stringify(out));
  check('屏幕内', out.onScreen, `ndc=${out.ndcX.toFixed(2)},${out.ndcY.toFixed(2)}`);
  near(out.angle, 0, 1e-6);
});

test('正后方 → 不看见', () => {
  const c = cam({ x: 0, y: 1.62, z: 0, yaw: 0, pitch: 0 });
  seenInfo(out, c, { x: 0, y: 1.62, z: 8 });
  check('seen=false', !out.seen, JSON.stringify(out));
});

test('视线夹角 26° → 不看见（<25° 门限）', () => {
  const c = cam({ x: 0, y: 1.62, z: 0, yaw: 0, pitch: 0 });
  const d = 8;
  const a = 26 * DEG;
  seenInfo(out, c, { x: Math.sin(a) * d, y: 1.62, z: -Math.cos(a) * d });
  check('angle>25° 不看见', !out.seen && out.angle > ORB_TUNE.viewAngleDeg * DEG, `angle=${(out.angle / DEG).toFixed(1)}°`);
});

test('视线夹角 20° → 看见', () => {
  const c = cam({ x: 0, y: 1.62, z: 0, yaw: 0, pitch: 0 });
  const d = 8;
  const a = 20 * DEG;
  seenInfo(out, c, { x: Math.sin(a) * d, y: 1.62, z: -Math.cos(a) * d });
  check('angle<25° 看见', out.seen, `angle=${(out.angle / DEG).toFixed(1)}°`);
});

test('屏幕边缘（NDC>0.9）→ 不看见（留 10% 边）', () => {
  const c = cam({ x: 0, y: 1.62, z: 0, yaw: 0, pitch: 0, fovDeg: 58, aspect: 16 / 9 });
  seenInfo(out, c, { x: 0.95 * 8, y: 1.62, z: -8 });
  check('ndcX 越界不看见', !out.seen && !out.onScreen && Math.abs(out.ndcX) > 0.9,
    `ndcX=${out.ndcX.toFixed(2)}`);
});

test('转头 90° 后看到（视锥跟随 yaw）', () => {
  const c = cam({ x: 0, y: 1.62, z: 0, yaw: -Math.PI / 2, pitch: 0 });
  seenInfo(out, c, { x: 8, y: 1.62, z: 0 });
  check('yaw 转向后看见', out.seen, JSON.stringify({ seen: out.seen, angle: out.angle }));
});

test('NaN / 退化输入不崩、不误判', () => {
  const c = cam({ x: 0, y: 1.62, z: 0, yaw: 0, pitch: 0 });
  seenInfo(out, c, { x: NaN, y: 1.62, z: -8 });
  check('NaN 坐标 → 不看见', !out.seen);
  seenInfo(out, c, { x: 0, y: 1.62, z: 0 });
  check('与相机重合 → 不看见', !out.seen);
});

report();
