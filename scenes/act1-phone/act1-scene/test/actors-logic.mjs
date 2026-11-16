// 演出层纯逻辑单测（**不开浏览器**）
//
// 覆盖：撞击包络曲线 / 字幕风格表（纯数据）/ 撞人文案池 / 绊倒三套预设的时间轴与相机路径。
// 用途：改参数、改时间轴时先跑这个（毫秒级），不再每次烧 GPU/CPU 跑 Playwright。
//
//   node test/actors-logic.mjs
globalThis.location = { search: '' };
globalThis.window = globalThis.window || {};

const { impactSample, FOCUS_PULL_TARGET } = await import('../src/actors/cameraFX.js');
const { sampleKeys, clamp01 } = await import('../src/actors/util.js');
const { STYLES } = await import('../src/ui/subtitles.js');
const { IMPACT_LINES, pickImpactLine } = await import('../src/actors/lines.js');
const { TripDirector, TRIP_PRESETS } = await import('../src/actors/trip.js');
const CG = await import('../src/actors/corridorGate.js');

let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`PASS  ${name}${detail ? '  — ' + detail : ''}`); }
  else { fail++; console.log(`FAIL  ${name}${detail ? '  — ' + detail : ''}`); }
};
const near = (a, b, eps) => Math.abs(a - b) <= eps;

// ---------------------------------------------------------------- 撞击包络
{
  const s0 = impactSample(0, 1);
  ok('撞击 t=0 无偏移', near(s0.roll, 0, 1e-9) && near(s0.pitch, 0, 1e-9) && near(s0.focusPull, 0, 1e-6),
    `roll=${s0.roll.toFixed(4)} pitch=${s0.pitch.toFixed(4)}`);

  let peakRoll = 0, tPeak = 0, peakPhone = 0, peakFocus = 0, tFocus = 0, peakDrop = 0;
  let overshoot = 0, signFlips = 0, prevSign = 0, prevMag = Infinity;
  for (let t = 0; t < 1.3; t += 0.002) {
    const s = impactSample(t, 1);
    if (Math.abs(s.roll) > Math.abs(peakRoll)) { peakRoll = s.roll; tPeak = t; }
    peakPhone = Math.max(peakPhone, Math.abs(s.phone.dx));
    peakDrop = Math.max(peakDrop, Math.abs(s.eyeDrop));
    if (s.focusPull > peakFocus) { peakFocus = s.focusPull; tFocus = t; }
    // 去游戏感：允许起振，但不允许回弹/过冲（峰值后幅度单调下降、不换向）
    if (t > 0.3) {
      const mag = Math.abs(s.roll);
      if (mag > prevMag + 1e-5) overshoot++;
      if (prevSign !== 0 && Math.sign(s.roll) !== prevSign) signFlips++;
      prevMag = mag;
    }
    if (Math.abs(s.roll) > 1e-4) prevSign = Math.sign(s.roll);
  }
  ok('镜头 roll 峰值 ≈ 3°±1°（收敛，不再是 6.5°）', Math.abs(peakRoll) > 0.035 && Math.abs(peakRoll) < 0.065,
    `${(peakRoll * 180 / Math.PI).toFixed(1)}° @${tPeak.toFixed(2)}s`);
  ok('撞击不回弹（峰值后幅度单调下降、不换向）', overshoot === 0 && signFlips === 0,
    `overshoot=${overshoot} signFlips=${signFlips}`);
  ok('眼高短促下沉 ≈ 3cm±1.5', peakDrop > 0.015 && peakDrop < 0.045, `${(peakDrop * 100).toFixed(1)}cm`);
  ok('手机 pivot 位移峰值 ≈ 1.5cm', near(peakPhone, 0.015, 0.005), `${(peakPhone * 100).toFixed(2)}cm`);
  ok('DOF 拉焦在 0.1s 内到达 0.6 以上', peakFocus > 0.6 && tFocus < 0.15,
    `pull=${peakFocus.toFixed(2)} @${tFocus.toFixed(3)}s`);
  ok('撞人镜头时长 ≈0.9s（短促）', near(new (await import('../src/actors/cameraFX.js')).CameraFX().impact({ intensity: 1 }).dur, 0.9, 0.02));

  const late = impactSample(1.05, 1);
  ok('撞击包络末段基本归零（原始曲线）', Math.abs(late.roll) < 0.01 && Math.abs(late.eyeDrop) < 0.01,
    `roll=${late.roll.toFixed(4)} drop=${late.eyeDrop.toFixed(4)}`);
  // 应用层收窗：fx 跑完后相机偏移必须回归 0（否则停用瞬间会弹一下）
  {
    const { CameraFX } = await import('../src/actors/cameraFX.js');
    const fx = new CameraFX();
    const cam = { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 } };
    fx.impact({ intensity: 1 });
    let lastOffset = null;
    for (let i = 0; i < 240 && fx.active; i++) {
      cam.position.x = 0; cam.position.y = 0; cam.position.z = 0;
      cam.rotation.x = 0; cam.rotation.y = 0; cam.rotation.z = 0;
      fx.update(1 / 60, { camera: cam, phone: null, post: null });
      lastOffset = { roll: cam.rotation.z, eye: cam.position.y, pitch: cam.rotation.x };
    }
    ok('CameraFX 收窗后相机偏移归零', lastOffset &&
      Math.abs(lastOffset.roll) < 0.0025 && Math.abs(lastOffset.eye) < 0.0025 && Math.abs(lastOffset.pitch) < 0.0025,
      lastOffset ? `roll=${lastOffset.roll.toFixed(4)} eye=${lastOffset.eye.toFixed(4)}` : 'never ran');
  }
  ok('拉焦目标是走廊 3.0m', FOCUS_PULL_TARGET === 3.0);
  const s17 = impactSample(0.12, 1.7);
  ok('绊倒强度 1.7 × 撞击（roll 更大）', Math.abs(s17.roll) > Math.abs(impactSample(0.12, 1).roll) * 1.5,
    `${(s17.roll * 180 / Math.PI).toFixed(1)}°`);
}

// ---------------------------------------------------------------- 字幕风格表（纯数据）
{
  for (const [id, st] of Object.entries(STYLES)) {
    ok(`STYLES.${id} 是纯数据（无函数）`, typeof st === 'object' && Object.values(st).every((v) => typeof v !== 'function'));
    ok(`STYLES.${id}.life > 0`, st.life > 0, `${st.life}s`);
    for (const key of ['scale', 'opacity', 'blur', 'rise', 'rot']) {
      const kf = st[key];
      const sorted = kf.every((p, i) => i === 0 || p[0] >= kf[i - 1][0]);
      const inRange = kf[0][0] >= 0 && kf[kf.length - 1][0] <= 1;
      ok(`STYLES.${id}.${key} 关键帧合法`, Array.isArray(kf) && kf.length >= 2 && sorted && inRange,
        `${kf.length} 帧 [${kf[0][0]}..${kf[kf.length - 1][0]}]`);
    }
    const op = st.opacity;
    ok(`STYLES.${id} 透明曲线首尾为 0`, op[0][1] === 0 && op[op.length - 1][1] === 0, `${op[0][1]}→${op[op.length - 1][1]}`);
    const bl = st.blur;
    ok(`STYLES.${id} 模糊曲线末端最大`, bl[bl.length - 1][1] >= Math.max(...bl.map((p) => p[1])) - 1e-9);
  }
  ok('hei 比 song 快（life 更短）', STYLES.hei.life < STYLES.song.life,
    `${STYLES.hei.life}s < ${STYLES.song.life}s`);
  ok('hei 字号比 song 大', STYLES.hei.size > STYLES.song.size, `${STYLES.hei.size} > ${STYLES.song.size}`);
  // ---- 2026-11-12 用户美术指令 ----
  ok('两套风格都没有描边/阴影字段', ['hei', 'song'].every((k) => !('stroke' in STYLES[k]) && !('textShadow' in STYLES[k])));
  ok('scale 恒为 1（不缩放）', Object.values(STYLES).every((st) => st.scale.every((p) => p[1] === 1)));
  ok('rot 恒为 0（不旋转）', Object.values(STYLES).every((st) => st.rot.every((p) => p[1] === 0)));
  ok('drift 为 0（不横向漂移）', Object.values(STYLES).every((st) => (st.drift || 0) === 0));
  ok('hei = 遮罩+正片叠底（render=multiply, ink 深色）', STYLES.hei.render === 'multiply' && /rgb\(24,\s*26,\s*30\)/.test(STYLES.hei.ink));
  ok('hei 背景过暗时回退 alpha（fallbackInkBelow 在 0.2–0.5）', STYLES.hei.fallbackInkBelow >= 0.2 && STYLES.hei.fallbackInkBelow <= 0.5);
  ok('song = alpha + 明度自适应', STYLES.song.render === 'alpha' && STYLES.song.tone === 'auto');
  ok('life 已加长（hei 1.8s / song 3.6s）', near(STYLES.hei.life, 1.8, 0.01) && near(STYLES.song.life, 3.6, 0.01),
    `${STYLES.hei.life} / ${STYLES.song.life}`);
  ok('不做逐字弹出（popChar / charRise = 0）', Object.values(STYLES).every((st) => (st.popChar || 0) === 0 && (st.charRise || 0) === 0));
  ok('scale/rot 采样恒定', near(sampleKeys(STYLES.hei.scale, 0.5, true), 1, 1e-9) && near(sampleKeys(STYLES.hei.rot, 0.5, true), 0, 1e-9));
}

// ---------------------------------------------------------------- 撞人文案池
{
  ok('文案池 3 条、权重合计 100', IMPACT_LINES.length === 3 &&
    IMPACT_LINES.reduce((s, l) => s + l.weight, 0) === 100);
  ok('电量 <10% 只发「……」', pickImpactLine(9).text === '……' && pickImpactLine(3.5).text === '……');
  const counts = {};
  for (let i = 0; i < 3000; i++) {
    const t = pickImpactLine(21, () => (i * 0.6180339887) % 1).text;
    counts[t] = (counts[t] || 0) + 1;
  }
  const total = 3000;
  const pct = (s) => (counts[s] || 0) / total * 100;
  ok('三条文案都会出现', Object.keys(counts).length === 3, JSON.stringify(counts));
  ok('权重比例大致 45/35/20（±12pp）',
    Math.abs(pct('小心点') - 45) < 12 && Math.abs(pct('烦死了') - 35) < 12 && Math.abs(pct('……') - 20) < 12,
    `${pct('小心点').toFixed(0)}/${pct('烦死了').toFixed(0)}/${pct('……').toFixed(0)}%`);
}

// ---------------------------------------------------------------- 绊倒三套预设
{
  ok('三套绊倒预设都齐全', ['v1', 'v2', 'v3'].every((k) => !!TRIP_PRESETS[k]));
  for (const [k, P] of Object.entries(TRIP_PRESETS)) {
    ok(`TRIP_PRESETS.${k} 时间轴合法`, P.stumble > 0 && P.stumble < P.cut && P.cut < P.total,
      `stumble=${P.stumble} cut=${P.cut} total=${P.total}`);
    ok(`TRIP_PRESETS.${k} 落差/旋转合理`, P.dropAtCut >= 6 && P.dropAtCut <= 12 && P.rollMax > 0.5,
      `drop=${P.dropAtCut}m roll=${(P.rollMax * 180 / Math.PI).toFixed(0)}°`);
  }
  ok('v2 比 v1 更晕（roll 更大、cut 更晚）', TRIP_PRESETS.v2.rollMax > TRIP_PRESETS.v1.rollMax &&
    TRIP_PRESETS.v2.cut > TRIP_PRESETS.v1.cut);
  ok('v3 最快（cut 最早）', TRIP_PRESETS.v3.cut < TRIP_PRESETS.v1.cut);
}

// ---------------------------------------------------------------- 绊倒相机路径（假依赖，模拟 60fps）
function fakeDeps(stairInfo) {
  const camera = {
    position: {
      x: 24 * 1.5, y: 2 * 4.2 + 1.62, z: 14.2,
      set(x, y, z) { this.x = x; this.y = y; this.z = z; },
    },
    rotation: { x: -0.2, y: -Math.PI / 2, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } },
  };
  const player = {
    pos: { x: 24 * 1.5, y: 2 * 4.2, z: 14.2 },
    feet: 2 * 4.2, viewFeet: 2 * 4.2, vy: 0, yaw: -Math.PI / 2, pitch: -0.2,
    targetYaw: -Math.PI / 2, targetPitch: -0.2, lookOverride: null, walkSpeedMul: 1,
    vel: { set() {} },
  };
  const post = {
    dof: { focusDistance: 0.22, strength: 0.008, maxCoc: 0.007, motionBlur: 0.12 },
    fadeLock: false, fade: 1, exposureScale: 0.365, satScale: 1.02,
  };
  const outro = { started: false, done: false, start(url, opts) { this.started = true; this.opts = opts; } };
  const world = { chunks: new Map() };
  const shadows = { faded: 0, fadeAll() { this.faded++; } };
  const narrative = { stairInfo, state: 3 };
  return { camera, player, post, outro, world, shadows, narrative };
}

function runTrip(presetName, stairInfo, dist = 0, pose = null) {
  const deps = fakeDeps(stairInfo);
  const dir = new TripDirector({ ...deps, phone: null, env: null });
  dir.presetName = presetName;
  dir.preset = TRIP_PRESETS[presetName];
  if (dist) {
    // 把玩家挪远，验证 flat 退化
    deps.camera.position.x += dist;
    deps.player.pos.x += dist;
  }
  if (pose) {
    // 任意时刻调用：直接把相机/玩家摆到指定位置（例如已经走进楼梯间、正踩在梯段上）
    Object.assign(deps.camera.position, pose.cam || {});
    Object.assign(deps.player.pos, pose.player || {});
    if (pose.cam && pose.cam.y !== undefined) deps.player.feet = pose.cam.y - 1.62;
    if (pose.player && pose.player.y !== undefined) deps.player.feet = pose.player.y;
    if (pose.yaw !== undefined) { deps.player.yaw = pose.yaw; deps.camera.rotation.y = pose.yaw; }
    if (pose.pitch !== undefined) { deps.player.pitch = pose.pitch; deps.camera.rotation.x = pose.pitch; }
  }
  dir.begin(deps.narrative);
  const frames = [];
  const dt = 1 / 60;
  for (let i = 0; i < Math.ceil((TRIP_PRESETS[presetName].total + 0.6) / dt); i++) {
    dir.update(dt);
    frames.push({
      t: +dir.t.toFixed(3),
      y: deps.camera.position.y,
      roll: deps.camera.rotation.z,
      pitch: deps.camera.rotation.x,
      fade: deps.post.fade,
      state: dir.state,
    });
    if (dir.state === 'hold' && dir.t > dir.cutT + 0.5) break;
  }
  return { dir, deps, frames };
}

{
  const stair = { targets: [{ x: 36, z: 14.68, f: 2 }] };
  const { dir, deps, frames } = runTrip('v1', stair);
  const P = TRIP_PRESETS.v1;
  ok('绊倒 v1：识别为楼梯模式', dir.mode === 'stair', dir.mode);
  ok('绊倒 v1：outro 以 fast 启动', deps.outro.started && deps.outro.opts && deps.outro.opts.fast === true);
  ok('绊倒 v1：切黑时 fadeLock 生效', deps.post.fadeLock === true);
  const cutIdx = frames.findIndex((f) => f.state === 'hold');
  ok('绊倒 v1：在 cut 时刻进入 hold', cutIdx > 0 && near(frames[cutIdx].t, P.cut, 0.05),
    `t=${frames[cutIdx] && frames[cutIdx].t}`);

  // ---- U16 前置：踏空前 0.32~0.42s 的摇晃/失衡（要有 dip + 回正，不能直接开坠）
  {
    const pre = P.pre;
    const fPre = frames.filter((f) => f.t <= pre + 1e-9);
    const mid = frames.filter((f) => f.t >= pre * 0.4 && f.t <= pre * 0.62);
    const late = frames.filter((f) => f.t >= pre - 0.02 && f.t <= pre + 1e-9);
    const maxRoll = Math.max(...fPre.map((f) => Math.abs(f.roll)));
    const midDip = Math.min(...mid.map((f) => f.y)) < (fPre[0] ? fPre[0].y - 0.03 : Infinity);
    const lateRoll = late.length ? Math.max(...late.map((f) => Math.abs(f.roll))) : 0;
    ok('U16：踏空前有摇晃前置（roll 峰值 >1.5°）', maxRoll > 0.026, `${(maxRoll * 180 / Math.PI).toFixed(1)}°`);
    ok('U16：前置有眼高下沉（>3cm）', midDip, '');
    ok('U16：进坠落前已回正（末段 roll <1°）', lateRoll < 0.0175, `${(lateRoll * 180 / Math.PI).toFixed(1)}°`);
    ok('U16：前置时长 0.3–0.5s', pre >= 0.3 && pre <= 0.5, `${pre}s`);
  }

  const fallStartT = P.pre + P.stumble;
  const fallFrames = frames.filter((f) => f.t >= fallStartT && f.state !== 'hold');
  let mono = true;
  for (let i = 1; i < fallFrames.length; i++) {
    if (fallFrames[i].y > fallFrames[i - 1].y + 0.02) mono = false;
  }
  ok('绊倒 v1：坠落期间相机 y 单调下降', mono && fallFrames.length > 3,
    `y ${fallFrames[0] && fallFrames[0].y.toFixed(2)} → ${fallFrames[fallFrames.length - 1].y.toFixed(2)}`);
  const drop = fallFrames.length ? fallFrames[0].y - fallFrames[fallFrames.length - 1].y : 0;
  ok('绊倒 v1：竖直落差 ≈ dropAtCut ±1.5m', Math.abs(drop - P.dropAtCut) < 1.5, `${drop.toFixed(2)}m`);
  ok('绊倒 v1：终点 pitch 朝地面', near(frames[cutIdx].pitch, P.pitchEnd, 0.06),
    `${frames[cutIdx].pitch.toFixed(3)} rad`);
  ok('绊倒 v1：终点 roll 接近 rollMax', near(frames[cutIdx].roll, P.rollMax, 0.25),
    `${frames[cutIdx].roll.toFixed(2)} rad`);
  const after = frames.slice(cutIdx);
  const frozen = after.every((f) => near(f.y, after[0].y, 1e-9) && near(f.roll, after[0].roll, 1e-9));
  ok('绊倒 v1：切黑后相机冻结不动', frozen);
  ok('绊倒 v1：切黑在 fadeDur 内变全黑', after[after.length - 1].fade < 1e-6 && after.length > 2,
    `fade=${after[after.length - 1].fade}`);

  // v2 / v3 同路径合法性
  for (const name of ['v2', 'v3']) {
    const r = runTrip(name, stair);
    const f = r.frames;
    const ci = f.findIndex((x) => x.state === 'hold');
    ok(`绊倒 ${name}：进入 hold 且落差合理`, ci > 0 && Math.abs((f[0].y - f[ci].y) - TRIP_PRESETS[name].dropAtCut) < 1.6,
      `drop=${(f[0].y - f[ci].y).toFixed(2)}m`);
  }

  // 离楼梯太远 → flat 退化
  const far = runTrip('v1', stair, 40);
  ok('绊倒：离楼梯 >9.5m 退化为 flat 模式', far.dir.mode === 'flat', far.dir.mode);
  const flatCut = far.frames.findIndex((x) => x.state === 'hold');
  ok('绊倒 flat：仍然下坠 + 切黑', flatCut > 0 && far.frames[0].y - far.frames[flatCut].y > 6);

  // 任意时刻调用：玩家已经在楼梯间里（正踩在第二跑梯段上）→ shaft 模式，不瞬移不穿模
  const inStair = runTrip('v1', stair, 0, {
    cam: { x: 36 + 1.18, y: 8.4 + 1.55, z: 16.8 },
    player: { x: 36 + 1.18, y: 8.4 + 1.55 - 1.62, z: 16.8 },
    yaw: Math.PI, pitch: -0.4,
  });
  ok('绊倒：已在楼梯间内 → shaft 模式（任意时刻可接管）', inStair.dir.mode === 'shaft', inStair.dir.mode);
  const shaftCut = inStair.frames.findIndex((x) => x.state === 'hold');
  ok('绊倒 shaft：仍然下坠 >6m + 切黑', shaftCut > 0 &&
    inStair.frames[0].y - inStair.frames[shaftCut].y > 6 && inStair.deps.outro.started,
    `drop=${(inStair.frames[0].y - inStair.frames[shaftCut].y).toFixed(2)}m`);
  const shaftFallT = (TRIP_PRESETS.v1.pre || 0) + TRIP_PRESETS.v1.stumble;
  const shaftFall = inStair.frames.filter((f) => f.t >= shaftFallT && f.state !== 'hold');
  const shaftMono = shaftFall.length > 2 && shaftFall.every((f, i, a) => i === 0 || f.y <= a[i - 1].y + 0.02);
  ok('绊倒 shaft：坠落相机 y 单调下降', shaftMono, `${shaftFall.length} 帧`);
}

// ---------------------------------------------------------------- 走廊门禁（纯逻辑，用户 bug 2026-11-13）
{
  const player = (x, z, feet, y = feet) => ({ pos: { x, y, z }, feet });
  const ped = (x, z, feetY) => ({ x, z, feetY });
  const gate = (o) => CG.canImpact({ playerSpeed: 2, ...o });
  const reason = (o) => gate(o).reason;

  ok('门禁：走廊内同层贴脸 → 允许撞', gate({ player: player(0, 12, 8.4), ped: ped(0.3, 12, 8.4), dist: 0.3 }).ok,
    reason({ player: player(0, 12, 8.4), ped: ped(0.3, 12, 8.4), dist: 0.3 }));
  ok('门禁：玩家站在楼梯间平台（z=14.68）→ 禁止',
    reason({ player: player(0, 14.68, 8.4), ped: ped(0.2, 12, 8.4), dist: 0.5 }) === 'player-in-stair',
    reason({ player: player(0, 14.68, 8.4), ped: ped(0.2, 12, 8.4), dist: 0.5 }));
  ok('门禁：玩家踩在梯段上（feet 高于本层地面）→ 禁止',
    reason({ player: player(0, 12, 9.9, 9.9), ped: ped(0.2, 12, 8.4), dist: 0.5 }) === 'player-in-stair',
    reason({ player: player(0, 12, 9.9, 9.9), ped: ped(0.2, 12, 8.4), dist: 0.5 }));
  ok('门禁：玩家在走廊门洞（z=13.45）→ 视为楼梯间',
    reason({ player: player(0, 13.45, 8.4), ped: ped(0.2, 12, 8.4), dist: 0.5 }) === 'player-in-stair');
  ok('门禁：灰影在车道外（z=14）→ 禁止',
    reason({ player: player(0, 12, 8.4), ped: ped(0.2, 14, 8.4), dist: 0.5 }) === 'ped-not-corridor');
  ok('门禁：玩家与灰影不同层（feet 差 0.8）→ 禁止',
    reason({ player: player(0, 12, 8.4), ped: ped(0.2, 12, 9.2), dist: 0.5 }) === 'different-floor');
  ok('门禁：中间有 collider 阻挡（视线）→ 禁止',
    reason({ player: player(0, 12, 8.4), ped: ped(0.2, 12, 8.4), dist: 0.3, blocked: true }) === 'line-of-sight-blocked');
  ok('门禁：玩家静止 → 禁止',
    reason({ player: player(0, 12, 8.4), ped: ped(0.2, 12, 8.4), dist: 0.3, playerSpeed: 0 }) === 'player-idle');
  ok('门禁：水平距离 0.9m → 禁止',
    reason({ player: player(0, 12, 8.4), ped: ped(0.9, 12, 8.4), dist: 0.9 }) === 'too-far');
  ok('门禁：车道常量在走廊净宽内', CG.CORRIDOR_SAFE < CG.CORRIDOR_HALF && CG.STAIR_Z_MIN > CG.CORRIDOR_Z,
    `safe=${CG.CORRIDOR_SAFE} half=${CG.CORRIDOR_HALF} stairZ=${CG.STAIR_Z_MIN}`);
  ok('门禁：floorYOf 对齐楼层', CG.floorYOf(10.02) === 8.4 && Math.abs(CG.floorYOf(12.6) - 12.6) < 1e-9);

  // ---- U7 残留：走廊口喉道（z 13.0~13.4）
  {
    let throatOk = 0;
    const reasons = new Set();
    for (let i = 0; i < 50; i++) {
      const z = 13.0 + (i / 49) * 0.4;                    // 13.0 → 13.4 扫一遍
      const g = CG.canImpact({
        player: player(0, z, 8.4), ped: ped(0.2, 12.95, 8.4), dist: 0.2, playerSpeed: 0,
      });
      if (g.ok) throatOk++;
      reasons.add(g.reason);
    }
    ok('U7：走廊口喉道静止 5 秒（50 次采样）零 impact', throatOk === 0, JSON.stringify([...reasons]));
    const movingThroat = CG.canImpact({
      player: player(0, 13.2, 8.4), ped: ped(0.2, 13.0, 8.4), dist: 0.2, playerSpeed: 2,
    });
    ok('U7：喉道里移动也不撞', !movingThroat.ok && /stair/.test(movingThroat.reason), movingThroat.reason);
    const southMouth = CG.canImpact({
      player: player(0, 10.8, 8.4), ped: ped(0.2, 10.8, 8.4), dist: 0.2, playerSpeed: 2,
    });
    ok('U7：明显偏离走廊中线 → player-at-stair-mouth', southMouth.reason === 'player-at-stair-mouth', southMouth.reason);
    ok('U7：STAIR_Z_MIN 已下调到 13.1', CG.STAIR_Z_MIN === 13.1, `${CG.STAIR_Z_MIN}`);
  }

  // ---- U12：撞人必须由"玩家主动移动"产生（灰影自己走过来只算擦肩）
  {
    const base = { player: player(0, 12, 8.4), ped: ped(0.2, 12, 8.4), dist: 0.2 };
    ok('U12：玩家静止（速度残值 0.5）→ player-not-moving',
      reason({ ...base, playerSpeed: 0.5, playerActualSpeed: 0.05 }) === 'player-not-moving');
    ok('U12：顶着墙用力（意图 2.5 / 实际位移 0.1）→ player-not-moving',
      reason({ ...base, playerSpeed: 2.5, playerActualSpeed: 0.1 }) === 'player-not-moving');
    ok('U12：灰影自己走过来（接近速度 1.2）→ closing-too-slow',
      reason({ ...base, playerSpeed: 2, playerActualSpeed: 2, closingSpeed: 1.2 }) === 'closing-too-slow');
    ok('U12：玩家主动走 + 相对接近速度 3.5 → 允许撞',
      gate({ ...base, playerSpeed: 2.5, playerActualSpeed: 2.5, closingSpeed: 3.5 }).ok);
    ok('U12：阈值常量合理（玩家 >0.8、接近 >1.5）',
      CG.PLAYER_MIN_ACTUAL_SPEED === 0.8 && CG.MIN_CLOSING_SPEED === 1.5);
  }
}

console.log(`\n${pass} pass / ${fail} fail`);
process.exitCode = fail ? 1 : 0;
