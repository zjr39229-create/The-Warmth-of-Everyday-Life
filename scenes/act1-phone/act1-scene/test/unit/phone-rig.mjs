// 单元测试：round5 手机 rig 刚性跟随+高频防抖 / FLAT 下滑姿态 / 整屏 dim / phoneGrade CSS
//
// device.js 依赖 GLB（esbuild loader 打包成 node ESM），screen.js 单独打一个入口取纯函数。
// 跑法：node test/unit/phone-rig.mjs
import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as THREE from 'three';
import { PhoneGrip } from '../../src/phone/grip.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCENE = path.resolve(HERE, '..', '..');
const TMP = path.join(SCENE, '.tmp', 'unit');
fs.mkdirSync(TMP, { recursive: true });
const DEV_BUNDLE = path.join(TMP, 'phone-device.unit.mjs');
const SCR_BUNDLE = path.join(TMP, 'phone-screen.unit.mjs');

const common = {
  bundle: true, format: 'esm', platform: 'node', target: 'node20',
  loader: { '.glb': 'base64' }, logLevel: 'warning', absWorkingDir: SCENE,
};
await esbuild.build({ ...common, entryPoints: [path.join(SCENE, 'src', 'phone', 'device.js')], outfile: DEV_BUNDLE });
await esbuild.build({ ...common, entryPoints: [path.join(SCENE, 'src', 'phone', 'screen.js')], outfile: SCR_BUNDLE });

const mod = await import(pathToFileURL(DEV_BUNDLE).href + '?t=' + Date.now());
const scr = await import(pathToFileURL(SCR_BUNDLE).href + '?t=' + Date.now());
const {
  hpLowPassAlpha, suppressCameraHighFreq, phoneGradeCss, PHONE_POSES, RIG_LIMITS,
} = mod;
const { screenBrightnessAt, DIM_FILTER_SCOPE } = scr;

let n = 0;
let fails = 0;
const ok = (cond, label, detail) => {
  n++;
  if (!cond) {
    fails++;
    console.error('FAIL ' + label + (detail !== undefined ? '  ' + JSON.stringify(detail) : ''));
  } else {
    console.log('PASS ' + label + (detail !== undefined ? '  ' + JSON.stringify(detail) : ''));
  }
};
const near = (a, b, eps, label) => ok(Math.abs(a - b) <= eps, label, { got: a, want: b, eps });
const q = (x, y, z) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'YXZ'));

// The release is an absolute world-space motion, independent of subsequent camera
// motion and of the number of frames rendered between time samples.
for (const pose of Object.values(PHONE_POSES)) {
  const device = Object.assign(Object.create(mod.PhoneDevice.prototype), {
    ready:true, camera:new THREE.PerspectiveCamera(), rig:new THREE.Group(), pivot:new THREE.Group(),
  });
  device.rig.add(device.pivot);
  device.rig.position.set(14,18,12);
  device.rig.quaternion.copy(q(.33,-1.4,.08));
  device.pivot.position.set(pose.x,pose.y,pose.z);
  device.pivot.rotation.set(pose.rx,pose.ry,pose.rz,'YXZ');
  const start = device.pivot.getWorldPosition(new THREE.Vector3());
  const rotation = device.pivot.getWorldQuaternion(new THREE.Quaternion());
  device.setTripHold(true);
  device._syncRig();
  near(device.pivot.getWorldPosition(new THREE.Vector3()).distanceTo(start),0,1e-8,'脱手首帧位置连续');
  near(device.pivot.getWorldQuaternion(new THREE.Quaternion()).angleTo(rotation),0,1e-6,'脱手首帧旋转连续');
  device.camera.position.set(-3,-62,11);
  device.camera.rotation.set(-1.4,2.3,-1.5);
  for (const t of [.007,.05,.173,.51]) {
    device.setReleaseTime(t);
    device._syncRig();
    const expected = start.clone().addScaledVector(device._release.velocity,t);
    expected.y -= 4.905*t*t;
    near(device.pivot.getWorldPosition(new THREE.Vector3()).distanceTo(expected),0,1e-8,'自由落体与镜头无关');
    near(device.pivot.getWorldQuaternion(new THREE.Quaternion()).angleTo(rotation),3.6*t,1e-5,'转动连续');
  }
  device.setTripHold(false);
  ok(!device._release && device.rig.visible,'重播恢复握持');
}

// ---------------------------------------------------------------- rig 语义：刚性 + 仅高频防抖
{
  const device = Object.assign(Object.create(mod.PhoneDevice.prototype), {
    ready:true, camera:new THREE.PerspectiveCamera(), rig:new THREE.Group(), pivot:new THREE.Group(),
    _fallAim:new THREE.Quaternion(), _fallEuler:new THREE.Euler(0,0,0,'YXZ'), _fallOffset:new THREE.Vector3(),
  });
  device.camera.rotation.set(-0.8,0.2,0.3,'YXZ');
  device.camera.position.set(0,18,12);
  device.rig.add(device.pivot);
  device.rig.position.copy(device.camera.position);
  device.pivot.position.set(0.03,-0.02,-0.24).applyQuaternion(device.camera.quaternion);
  const initial = device.pivot.getWorldPosition(new THREE.Vector3());
  device.setTripHold(true,0.76);
  device._syncRig();
  near(device.rig.position.distanceTo(initial),0,1e-8,'落井演出从当前握姿无跳变脱手');
  near(device._release.velocity.length(),0,1e-9,'静止松手没有抛掷速度');
  const drops = [];
  for (const elapsed of [0.80,1.65,3.5]) {
    device.camera.position.y = 18 - (elapsed - 0.76) ** 2 * 8;
    device.setReleaseTime(elapsed);
    device._syncRig();
    drops.push(device.camera.position.y - device.rig.position.y);
  }
  ok(drops[2] > drops[1] && drops[1] > drops[0] && drops[2] < 1.35,
    '手机跟随主坠落位移，并以较小相对速度渐远', drops);
}

ok(RIG_LIMITS.RIGID === true, '① rig 刚性跟随（RIGID=true）', RIG_LIMITS.RIGID);
ok(RIG_LIMITS.POS_RATE === undefined && RIG_LIMITS.ROT_RATE === undefined,
  '① 已删除速度/角度限幅参数（无 POS_RATE/ROT_RATE/ROT_MAX_DEG）',
  { pos: RIG_LIMITS.POS_RATE, rot: RIG_LIMITS.ROT_RATE, rotMax: RIG_LIMITS.ROT_MAX_DEG });
ok(RIG_LIMITS.HP_SUPPRESS >= 0.8 && RIG_LIMITS.HP_TAU > 0, '① 高频抑制参数（≥80%，tau>0）',
  { suppress: RIG_LIMITS.HP_SUPPRESS, tau: RIG_LIMITS.HP_TAU });

{
  near(hpLowPassAlpha(0), 0, 1e-12, '② 低通 alpha(0)=0');
  const a = hpLowPassAlpha(1 / 120, RIG_LIMITS.HP_TAU);
  ok(a > 0.13 && a < 0.18, '② 低通 alpha(1/120s, 50ms)≈0.154', +a.toFixed(3));
  ok(hpLowPassAlpha(10) > 0.999, '② 长 dt alpha→1');
}

// 低频/中频运动：必须完全同步（无滞后）——"手里的一件重物"
{
  const rigPos = new THREE.Vector3();
  const rigQuat = new THREE.Quaternion();
  const lp1Pos = new THREE.Vector3();
  const lp1Quat = new THREE.Quaternion();
  const lp2Pos = new THREE.Vector3();
  const lp2Quat = new THREE.Quaternion();
  const camPos = new THREE.Vector3();
  const camQuat = new THREE.Quaternion();
  rigPos.set(0, 0, -0.42); lp1Pos.copy(rigPos); lp2Pos.copy(rigPos);
  rigQuat.identity(); lp1Quat.identity(); lp2Quat.identity();
  const dt = 1 / 120;
  let t = 0;
  let sumPos = 0;
  let maxDeg = 0;
  let cnt = 0;
  for (let i = 0; i < 300; i++) {
    t += dt;
    // 低频：走路 1.2Hz 位移 + 转身 0.3Hz 旋转（都在低/中频段）
    camPos.set(0.06 * Math.sin(2 * Math.PI * 1.2 * t), -0.0038, -0.42 + 0.02 * Math.sin(2 * Math.PI * 0.8 * t));
    camQuat.copy(q(0.25 * Math.sin(2 * Math.PI * 0.3 * t), 0.5 * Math.sin(2 * Math.PI * 0.2 * t), 0.05 * Math.sin(2 * Math.PI * 0.4 * t)));
    suppressCameraHighFreq(rigPos, rigQuat, camPos, camQuat, lp1Pos, lp1Quat, lp2Pos, lp2Quat, dt, {});
    if (t > 1) { // 跳过起始瞬态
      sumPos += rigPos.distanceTo(camPos);
      const dAng = 2 * Math.acos(Math.min(1, Math.abs(rigQuat.dot(camQuat)))) * 180 / Math.PI;
      maxDeg = Math.max(maxDeg, dAng);
      cnt++;
    }
  }
  ok(sumPos / cnt < 0.015, '③ 低频运动：rig 残余 <15mm（1.2Hz 振幅跟随 ≈93%，无速度限幅）',
    +(sumPos / cnt * 1000).toFixed(3) + 'mm');
  ok(maxDeg < 3, '③ 低频运动：rig 最大角度残余 <3°（相位滞后小，不做速度限幅）', +maxDeg.toFixed(3));
}

// 高频颤抖：压掉 ≥75%（防抖，但低频不拖慢）
{
  const rigPos = new THREE.Vector3();
  const rigQuat = new THREE.Quaternion();
  const lp1Pos = new THREE.Vector3();
  const lp1Quat = new THREE.Quaternion();
  const lp2Pos = new THREE.Vector3();
  const lp2Quat = new THREE.Quaternion();
  const camPos = new THREE.Vector3();
  const camQuat = new THREE.Quaternion();
  rigPos.set(0, 0, -0.42); lp1Pos.copy(rigPos); lp2Pos.copy(rigPos);
  rigQuat.identity(); lp1Quat.identity(); lp2Quat.identity();
  const dt = 1 / 120;
  const JITTER = 0.005; // 5mm 20Hz 颤抖
  const JITTER_DEG = 3;
  let t = 0;
  let rigMin = Infinity; let rigMax = -Infinity; let camMin = Infinity; let camMax = -Infinity;
  for (let i = 0; i < 240; i++) {
    t += dt;
    const j = JITTER * Math.sin(2 * Math.PI * 20 * t);
    camPos.set(j, -0.0038, -0.42);
    camQuat.copy(q((JITTER_DEG * Math.PI / 180) * Math.sin(2 * Math.PI * 20 * t), 0, 0));
    suppressCameraHighFreq(rigPos, rigQuat, camPos, camQuat, lp1Pos, lp1Quat, lp2Pos, lp2Quat, dt, {});
    if (t > 1) {
      rigMin = Math.min(rigMin, rigPos.x); rigMax = Math.max(rigMax, rigPos.x);
      camMin = Math.min(camMin, camPos.x); camMax = Math.max(camMax, camPos.x);
    }
  }
  const rigAmp = rigMax - rigMin;
  const camAmp = camMax - camMin;
  ok(rigAmp <= camAmp * 0.30, '④ 高频 20Hz 颤抖被压到 ≤30%（防抖生效）',
    { rigAmpMm: +(rigAmp * 1000).toFixed(2), camAmpMm: +(camAmp * 1000).toFixed(2), ratio: +(rigAmp / camAmp).toFixed(2) });
}

// ---------------------------------------------------------------- FLAT 新姿态（下滑常显）
{
  const F = PHONE_POSES.FLAT;
  const U = PHONE_POSES.USE;
  ok(F.y <= -0.20 && F.y >= -0.24, '⑤ FLAT 下移（y≈-0.22，向下滑）', F.y);
  ok(F.z <= -0.40 && F.z >= -0.44, '⑤ FLAT 距离（z≈-0.42，不贴脸）', F.z);
  ok(F.rx <= -0.65 && F.rx >= -0.75, '⑤ FLAT 更"立"（rot.x≈-0.70，屏幕可读）', F.rx);
  ok(U.x === -0.0012 && U.y === -0.0038 && U.z === -0.17 && U.rx === -0.04, '⑤ USE 姿态未改', U);
  // 投影：屏幕顶落在画面下半、底边滑出下边缘（上半可见）
  const cam = new THREE.PerspectiveCamera(58, 1280 / 720, 0.07, 320);
  cam.updateProjectionMatrix();
  const hw = 0.036365; const hh = 0.078745;
  const e = new THREE.Euler(F.rx, F.ry, F.rz, 'YXZ');
  const v = new THREE.Vector3();
  const ys = [];
  for (const [x, y] of [[-hw, hh], [hw, hh], [hw, -hh], [-hw, -hh]]) {
    v.set(x, y, 0).applyEuler(e).add(new THREE.Vector3(F.x, F.y, F.z));
    v.applyMatrix4(cam.projectionMatrix);
    ys.push((-v.y * 0.5 + 0.5) * 720);
  }
  const top = Math.min(...ys); const bottom = Math.max(...ys);
  ok(top > 450 && top < 650, '⑤ FLAT 投影：屏幕顶在画面下半（通知/顶部群聊可见）', +top.toFixed(0));
  ok(bottom > 720, '⑤ FLAT 投影：底边滑出屏幕下边缘（只露上半）', +bottom.toFixed(0));
  ok((720 - top) / (bottom - top) >= 0.45, '⑤ FLAT 可见高度 ≥45%（可读）',
    +(((720 - top) / (bottom - top)) * 100).toFixed(0) + '%');
}

// ---------------------------------------------------------------- 整屏 dim（含状态栏/横幅）+ 下限
{
  ok(DIM_FILTER_SCOPE === 'ui', '⑥ 低电 dim 作用域=整个 .so-ui（含状态栏/横幅）', DIM_FILTER_SCOPE);
  near(screenBrightnessAt(1, 1), 0.35, 1e-9, '⑥ b=1% 稳定亮度 0.35');
  const flash = Math.min(screenBrightnessAt(1, 0), screenBrightnessAt(1, 7.3), screenBrightnessAt(1, 0.03));
  ok(flash >= 0.30 - 1e-9, '⑥ 低电闪烁不低于硬下限 0.30（不闪黑）', +flash.toFixed(3));
  near(screenBrightnessAt(10, 0), 1, 1e-9, '⑥ b≥10% 亮度 1.0');
  const mono = [1, 2, 5, 8, 10].map((b) => screenBrightnessAt(b, 1));
  ok(mono.every((v, i) => i === 0 || v >= mono[i - 1] - 1e-9), '⑥ 亮度随电量单调', mono.map((v) => +v.toFixed(2)));
}

// ---------------------------------------------------------------- phoneGrade CSS（与主画面一致）
{
  ok(phoneGradeCss({ exposureMul: 1, satMul: 1, darkK: 1 }) === 'brightness(1.000) saturate(1.000)',
    '⑦ 无 grade 时 CSS 中性', phoneGradeCss({ exposureMul: 1, satMul: 1, darkK: 1 }));
  // render-visual 冻结接口实测：near-black/drained = {exposureMul:0.72, satMul:0.18, darkK:0}
  const dark = phoneGradeCss({ exposureMul: 0.72, satMul: 0.18, darkK: 0 });
  ok(dark === 'brightness(0.000) saturate(0.180)', '⑦ near-black：darkK=0 → 机身完全融入黑场（无亮边）', dark);
  ok(phoneGradeCss({ exposureMul: 0.5, satMul: 1, darkK: 1 }) === 'brightness(0.500) saturate(1.000)',
    '⑦ 曝光曲线生效（屏幕 DOM 不在 filter 内 → 仍可读）');
  ok(phoneGradeCss({ exposureMul: 1.1, satMul: 0.9, darkK: 1 }) === 'brightness(1.100) saturate(0.900)',
    '⑦ 看手机段（exposureMul≈1.1）亮度不降，屏可读');
}

{
  const grip = new PhoneGrip();
  const body = { origin: new THREE.Vector3(6, 18, 12), eyeShift: new THREE.Vector3(), wristSway: new THREE.Vector3(),
    torsoYaw: 0, headYaw: 0, headPitch: 0, revision: 0, roll: 0 };
  const impulse = { x: 0, y: 0, roll: 0 };
  grip.update(body, 0, 0, 1 / 120, impulse);
  const rest = grip.position.clone();
  body.headYaw = 0.42;
  body.headPitch = -0.17;
  grip.update(body, 0, 0, 1 / 120, impulse);
  near(grip.position.distanceTo(rest), 0, 1e-9, '放下时只转头不会牵动握持位置');
  const shoulder = new THREE.Vector3(0.17, -0.205, 0.045);
  for (const amount of [0, 0.34, 0.7, 1]) {
    grip.update(body, amount, 1, 1 / 120, impulse);
    near(grip.elbow.distanceTo(shoulder), 0.285, 1e-9, '抬放保持上臂长度');
    near(grip.elbow.distanceTo(grip.wrist), 0.245, 1e-9, '抬放保持前臂长度');
  }
  const sight = new THREE.Vector3(0, 0, -1).applyQuaternion(q(body.headPitch, body.headYaw, 0));
  ok(grip.position.clone().normalize().dot(sight) > 0.96, '读屏位置进入视线前方');
  const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(grip.rotation);
  ok(normal.dot(grip.position.clone().normalize().negate()) > 0.93, '屏幕朝向眼位');
  body.origin.x += 40;
  body.revision++;
  grip.update(body, 1, 0, 1 / 120, impulse);
  near(grip.velocity.length(), 0, 1e-9, '重置机位不会留下脱手冲量');
}

console.log(`\n${n} assertions ${fails ? 'FAILED(' + fails + ')' : 'PASS'}`);
if (fails) process.exit(1);
