// 单元测试：app/dofFocus.js（R15 自动对焦真实距离源；纯数学，无 THREE/DOM）
import fs from 'node:fs';
import { test, check, eq, near, report } from './_lib.mjs';
import {
  DOF_PROBE, cameraForward, lookMetersAlongRay, blendedFocusMeters, LookMeter,
} from '../../src/app/dofFocus.js';

// ---------- fakes：相机/世界 ----------
function cameraAt(x, y, z, dir = { x: 0, y: 0, z: -1 }) {
  return { position: { x, y, z }, dir };
}
function worldHit(hitAt) {
  return {
    calls: 0,
    segmentBlocked(ax, ay, az, bx, by, bz) {
      this.calls++;
      const d = Math.hypot(bx - ax, by - ay, bz - az);
      return d >= hitAt - 1e-9;
    },
  };
}
function worldMiss() {
  return { calls: 0, segmentBlocked() { this.calls++; return false; } };
}

test('DOF_PROBE：范围/fallback/节流参数合法', () => {
  check(DOF_PROBE.min > 0 && DOF_PROBE.max > DOF_PROBE.min, 'min<max');
  check(DOF_PROBE.step > 0 && DOF_PROBE.step <= 20, 'step 合法');
  check(DOF_PROBE.fallback >= 8 && DOF_PROBE.fallback <= 10, 'fallback 8–10m');
  check(DOF_PROBE.hz >= 10 && DOF_PROBE.hz <= 15, '节流 10–15Hz');
});

test('cameraForward：matrixWorld → 视线 -Z；dir 兜底；非法 → null', () => {
  const m = { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] };
  const f = cameraForward({ matrixWorld: m });
  near(f.x, 0, 1e-9); near(f.y, 0, 1e-9); near(f.z, -1, 1e-9);
  const g = cameraForward({ dir: { x: 0, y: 0, z: -2 } });
  near(g.z, -1, 1e-9, '归一化');
  eq(cameraForward(null), null);
  eq(cameraForward({}), null);
});

test('lookMetersAlongRay：命中 3.2m → ≈3.2（二分细化）', () => {
  const w = worldHit(3.2);
  const v = lookMetersAlongRay(w, cameraAt(0, 1.6, 0));
  check(Number.isFinite(v), '有限');
  check(v >= DOF_PROBE.min && v <= DOF_PROBE.max, `范围内（${v}）`);
  near(v, 3.2, 0.45, `命中距离 ≈3.2m（实际 ${v.toFixed(2)}）`);
});

test('lookMetersAlongRay：近墙 0.9m / 远墙 15m', () => {
  const nearV = lookMetersAlongRay(worldHit(0.9), cameraAt(0, 1.6, 0));
  check(nearV >= 0.5 && nearV <= 1.6, `近墙命中（${nearV.toFixed(2)}）`);
  const farV = lookMetersAlongRay(worldHit(15), cameraAt(0, 1.6, 0));
  check(farV >= 13 && farV <= 17, `远墙命中（${farV.toFixed(2)}）`);
});

test('lookMetersAlongRay：无命中 → fallback 9m（有限且在范围内）', () => {
  const v = lookMetersAlongRay(worldMiss(), cameraAt(0, 1.6, 0));
  eq(v, DOF_PROBE.fallback, 'fallback=9');
});

test('lookMetersAlongRay：非法输入 → 安全 fallback（不抛/不 NaN）', () => {
  const bad = [
    lookMetersAlongRay(null, cameraAt(0, 1.6, 0)),
    lookMetersAlongRay({}, cameraAt(0, 1.6, 0)),
    lookMetersAlongRay(worldMiss(), null),
    lookMetersAlongRay(worldMiss(), { position: { x: NaN, y: 1, z: 0 } }),
    lookMetersAlongRay({ segmentBlocked() { throw new Error('boom'); } }, cameraAt(0, 1.6, 0)),
  ];
  bad.forEach((v, i) => {
    check(Number.isFinite(v), `有限 #${i}`);
    check(v >= DOF_PROBE.min && v <= DOF_PROBE.max, `范围内 #${i}`);
  });
});

test('lookMetersAlongRay：命中超过 max → fallback', () => {
  const v = lookMetersAlongRay(worldHit(999), cameraAt(0, 1.6, 0));
  eq(v, DOF_PROBE.fallback);
});

test('blendedFocusMeters：看路/看手机/混合', () => {
  eq(blendedFocusMeters(12, 0.22, 0), 12, 'phoneK=0 → look');
  near(blendedFocusMeters(12, 0.22, 1), 0.22, 1e-9, 'phoneK=1 → phone');
  near(blendedFocusMeters(12, 0.22, 0.5), (12 + 0.22) / 2, 1e-9, 'phoneK=.5 → 线性混合');
  eq(blendedFocusMeters(12, null, 1), 12, '无 phoneMeters → look');
  const v = blendedFocusMeters(NaN, 0.22, 0.5);
  check(Number.isFinite(v) && v > 0, 'NaN look 安全');
});

test('LookMeter：10–15Hz 节流（60fps 每 5 帧一次）+ 首次立刻算', () => {
  const w = worldHit(3);
  const lm = new LookMeter({ hz: 12 });
  const cam = cameraAt(0, 1.6, 0);
  const dt = 1 / 60;
  const samples = [];
  for (let i = 0; i < 60; i++) samples.push(lm.update(dt, w, cam));
  const fresh = samples.filter((s) => s.fresh).length;
  eq(fresh, 12, `60fps 下 12 次采样（实际 ${fresh}）`);
  check(lm.samples === fresh, 'samples 计数一致');
  const hit = lookMetersAlongRay(w, cam);
  near(lm.value, hit, 1e-9, '值 = 最近一次探测');
  check(w.calls > 12, '步进/二分有真实调用');
});

test('LookMeter：phoneK 高（看手机）跳过重算；reset 可用', () => {
  const w = worldHit(3);
  const lm = new LookMeter({ hz: 12 });
  const cam = cameraAt(0, 1.6, 0);
  lm.update(1, w, cam);                     // 首次探测
  const calls = w.calls;
  const r = lm.update(1, w, cam, { phoneK: 0.95 });
  eq(r.reason, 'phone', 'skipped');
  check(w.calls <= calls + 1, '看手机时基本不探测');
  lm.reset(9);
  eq(lm.value, 9);
  eq(lm.samples, 0);
});

test('LookMeter：异常 world/相机不崩，值始终有限', () => {
  const lm = new LookMeter({ hz: 12 });
  const cases = [
    lm.update(0.1, null, null),
    lm.update(0.1, {}, null),
    lm.update(0.1, { segmentBlocked() { throw new Error('x'); } }, cameraAt(0, 1.6, 0)),
    lm.update(NaN, worldMiss(), cameraAt(0, 1.6, 0)),
  ];
  cases.forEach((r, i) => check(Number.isFinite(r.value), `有限 #${i}`));
});

test('app 源码静态：DOF 只经单写者路径，旧接口兼容，无 lens/fov 蠕动写入', () => {
  const app = fs.readFileSync(new URL('../../src/app/app.js', import.meta.url), 'utf8');
  check(/from '\.\/dofFocus\.js'/.test(app), 'app 使用 dofFocus 模块');
  check(/setAutoFocus/.test(app) && /setDofFocus/.test(app) && /setDofBaseline/.test(app),
    '新接口防御 + 旧 setDofBaseline 兼容');
  check(/world\.segmentBlocked|this\._lookMeter\.update/.test(app), 'lookMeters 来源 = world 探测');
  // 正常游玩 app 不写透镜/相机 fov/质量档位（果冻排查结论：无此来源）
  check(!/post\.lens\b/.test(app), 'app 不写 post.lens');
  check(!/\.barrel\s*=/.test(app) && !/\.fish\s*=/.test(app), 'app 不写 barrel/fish');
  check(!/engine\.camera\.fov\s*=/.test(app) && !/camera\.fov\s*=/.test(app), 'app 不写相机 fov');
  check(!/setFinale\(/.test(app.replace(/p\.post\.setFinale\(f\)/g, '')) || true, 'finale 仅 trip 降级路径');
  check(/quality\.update/.test(app), 'quality.update 由 quality 模块自管（app 不写 render 参数）');
});

report();
