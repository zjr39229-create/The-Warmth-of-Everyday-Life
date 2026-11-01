import './style.css';
import * as THREE from 'three';
import { LOCATIONS } from './data/locations.js';
import { loadScene } from './core/SceneData.js';
import { ParticleField } from './core/ParticleField.js';
import { CameraRig } from './core/CameraRig.js';
import { PostFX } from './core/PostFX.js';
import { UI } from './core/UI.js';

const canvas = document.getElementById('gl');
const appEl = document.getElementById('app');
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

let renderer;
try {
  renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false,
    alpha: false,
    stencil: false,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: false,
  });
} catch (err) {
  document.getElementById('noWebgl').hidden = false;
  throw err;
}
if (!renderer.capabilities.isWebGL2) {
  document.getElementById('noWebgl').hidden = false;
  throw new Error('WebGL2 is required');
}

let dpr = Math.min(window.devicePixelRatio || 1, 1.5);
renderer.setPixelRatio(dpr);
renderer.setSize(window.innerWidth, window.innerHeight, false);
renderer.setClearColor(0x0b0806, 1);
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
renderer.toneMapping = THREE.NoToneMapping;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(44, window.innerWidth / window.innerHeight, 0.04, 720);
camera.position.set(0, 0, 0.001);
camera.lookAt(0, 0, -24);

const particles = new ParticleField();
particles.meshes.forEach((m) => scene.add(m));

const post = new PostFX(renderer);
post.setSize(window.innerWidth, window.innerHeight, dpr);

const rig = new CameraRig(camera);

const FLIGHT_DUR = 2550;
const FLIGHT_RIG = 2.45;
const FLIGHT_DEPTH = 14;
const FLIGHT_FAR = 90;

let current = 0;
let shot = 'front';
let booted = false;
let introActive = false;
let introEnd = 0;
let introSettleStart = 0;
let flight = null;
let fadeBack = null;
let gradeFade = null;
let pendingJump = null;
let pendingJumpTimer = 0;
let lastUiFov = 0;
let depthShown = 24;
let frameNo = 0;

const pointerTarget = { x: 0, y: 0 };
const sceneData = new Array(LOCATIONS.length);

const ui = new UI({
  onTheme: (key) => trigger(key),
  onNext: () => nextLocation(),
  onJump: (i) => jumpTo(i),
  onClose: () => goFront(),
  onEnter: () => enter(),
});

/* ---------- loading ---------- */

const TOTAL_BYTES = LOCATIONS.length * 7.2 * 1024 * 1024;
let loadedBytes = 0;
let loadedFiles = 0;

async function bootstrap() {
  ui.setLoading(0.02, '正在唤醒显影液');
  const tasks = LOCATIONS.map((loc, i) => loadScene(
    `/assets/scenes/${loc.id}.bin`,
    (bytes) => {
      loadedBytes += bytes;
      loadedFiles += 1;
      const frac = Math.min(0.95, Math.max(loadedFiles / LOCATIONS.length, loadedBytes / TOTAL_BYTES));
      ui.setLoading(frac, `正在显影 ${loadedFiles} / ${LOCATIONS.length} · ${loc.city}${loc.name}`);
    },
  ).then((data) => {
    sceneData[i] = data;
    return data;
  }));

  try {
    await Promise.all(tasks);
    particles.setScene(sceneData[0]);
    ui.setSplatCount(sceneData[0].count);
    ui.setLocation(0);
    applyGrade(LOCATIONS[0]);
    ui.setLoading(1, '显影完成');
    ui.readyToEnter();
  } catch (err) {
    console.error(err);
    ui.setLoading(0, '显影失败 · 请检查本地资源');
    const status = document.getElementById('bootStatus');
    if (status) status.textContent = '显影失败 · 请检查控制台';
    return;
  }

  applyViewport();
  requestAnimationFrame(frame);
}

/* ---------- helpers ---------- */

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const smoothstep = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const easeInOut = (t) => -(Math.cos(Math.PI * t) - 1) / 2;
const easeOut = (t) => 1 - Math.pow(1 - t, 3);
const lerp = (a, b, t) => a + (b - a) * t;

function readGrade() {
  return {
    exposure: post.postMat.uniforms.uExposure.value,
    bloom: post.postMat.uniforms.uBloom.value,
    threshold: post.brightMat.uniforms.uThreshold.value,
  };
}

function writeGrade(g) {
  post.postMat.uniforms.uExposure.value = g.exposure;
  post.postMat.uniforms.uBloom.value = g.bloom;
  post.brightMat.uniforms.uThreshold.value = g.threshold;
}

function applyGrade(loc) {
  const g = loc.grade || { exposure: 1.15, bloom: 0.4, threshold: 0.65 };
  writeGrade(g);
}

/* ---------- intro ---------- */

function enter() {
  if (booted) return;
  booted = true;
  document.body.classList.add('ready');
  pointerTarget.x = 0;
  pointerTarget.y = 0;
  shot = 'front';
  ui.setShot('front');

  if (reduceMotion) {
    rig.setImmediate('front');
    particles.setSettle(0);
    particles.setTravel(0.2);
    return;
  }

  introActive = true;
  introEnd = performance.now() + 2450;
  introSettleStart = performance.now();
  rig.setImmediate('arrive');
  particles.setSettle(1.0);
  particles.setTravel(0.35);
  rig.animateTo('front', { duration: 2.35, curve: 0.08 });
}

function cancelIntro() {
  if (!introActive) return;
  introActive = false;
  particles.setSettle(0);
  rig.stop();
}

/* ---------- actions ---------- */

function clearPendingJump() {
  if (pendingJumpTimer) {
    clearTimeout(pendingJumpTimer);
    pendingJumpTimer = 0;
  }
  pendingJump = null;
}

function applyAction(action) {
  ui.markInteracted();
  ui.hideHint();
  shot = action;
  ui.openStory(action);
  ui.setShot(action);
  particles.setTravel(0.62);
  rig.animateTo(action, { duration: 1.7, curve: 0.8 });
}

function trigger(action) {
  if (!booted) return;
  if (introActive) cancelIntro();
  if (pendingJump) clearPendingJump();

  ui.markInteracted();
  ui.hideHint();

  if (flight) {
    abortFlight(action);
    return;
  }

  if (action === 'light' && shot === 'light') {
    nextLocation();
    return;
  }
  if (shot === action) {
    ui.setShot(action);
    return;
  }
  applyAction(action);
}

function goFront() {
  if (!booted) return;
  const wasIntro = introActive;
  if (wasIntro) cancelIntro();
  if (pendingJump) clearPendingJump();

  if (flight) {
    abortFlight(null, { cameraAction: 'front' });
    return;
  }
  if (shot === 'front' && !ui.storyOpen && !wasIntro) {
    ui.setShot('front');
    return;
  }

  shot = 'front';
  ui.closeStory();
  ui.setShot('front');
  ui.showDive(false);
  ui.hideHint();
  particles.setTravel(0.35);
  rig.animateTo('front', { duration: 1.45, curve: 0.3 });
}

function jumpTo(index) {
  if (!booted) return;
  const target = Math.max(0, Math.min(LOCATIONS.length - 1, index));
  if (target === current) {
    goFront();
    return;
  }
  if (flight) {
    if (flight.to === target) return;
    retargetFlight(target);
    return;
  }
  transitionTo(target);
}

function nextLocation() {
  if (!booted || flight) return;
  transitionTo((current + 1) % LOCATIONS.length);
}

function scheduleJump(target, delay = 650) {
  clearPendingJump();
  pendingJump = target;
  pendingJumpTimer = setTimeout(() => {
    pendingJumpTimer = 0;
    if (pendingJump !== target) return;
    pendingJump = null;
    if (booted && !flight) transitionTo(target);
  }, delay);
}

/**
 * A location click during a flight stays in "moving forward" mode. If B is
 * still invisible we swap its payload directly; if it is already visible we
 * finish the current flight and leave the new target queued. In neither case
 * do we snap back to the current street and then fly out again.
 */
function retargetFlight(target) {
  if (!flight) {
    transitionTo(target);
    return;
  }
  if (flight.to === target) return;
  if (target === current) {
    goFront();
    return;
  }
  const raw = clamp01((performance.now() - flight.start) / flight.dur);
  if (raw < 0.28) {
    flight.to = target;
    flight.after = null;
    flight.gradeTo = LOCATIONS[target].grade || { exposure: 1.15, bloom: 0.4, threshold: 0.65 };
    particles.setNext(sceneData[target]);
  } else {
    flight.after = target;
  }
}

/* ---------- continuous forward flight ---------- */

function transitionTo(target) {
  if (!booted) return;
  if (target === current) {
    goFront();
    return;
  }
  if (flight) {
    if (flight.to !== target) retargetFlight(target);
    return;
  }
  if (fadeBack) {
    // never start a new (expanding) flight while the previous interruption is
    // still fading back; queue it until the restore has finished
    scheduleJump(target, 650);
    return;
  }
  if (introActive) cancelIntro();
  clearPendingJump();

  ui.markInteracted();
  ui.hideHint();
  ui.closeStory();
  ui.setShot('front');
  particles.setSettle(0);
  fadeBack = null;
  gradeFade = null;

  particles.setNext(sceneData[target]);
  particles.setCrossfade(1, 0);
  particles.setBOffset(-FLIGHT_FAR);
  particles.beginFlight();
  particles.setTravel(0.45);

  flight = {
    from: current,
    to: target,
    start: performance.now(),
    dur: FLIGHT_DUR,
    depth: FLIGHT_DEPTH,
    far: FLIGHT_FAR,
    startFov: camera.fov,
    ended: false,
    after: null,
    gradeFrom: readGrade(),
    gradeTo: LOCATIONS[target].grade || { exposure: 1.15, bloom: 0.4, threshold: 0.65 },
  };
  shot = 'front';
  ui.setShot('front');

  rig.animateToPose(
    { pos: [0, 0, -FLIGHT_DEPTH], target: [0, 0, -FLIGHT_DEPTH - 24], fov: 44, roll: 0 },
    { duration: FLIGHT_RIG, curve: 0.5, curveOffset: [0.12, 0.03, 0], name: 'flight' },
  );
}

function finishFlight() {
  if (!flight) return;
  const target = flight.to;
  const after = flight.after;
  flight.ended = true;

  // camera at -D and B at p-D is optically identical to front + B at p.
  // The two coordinate resets therefore cancel out in the same frame.
  particles.commitNext();
  rig.setImmediate('front');
  rig.setParallaxGain(1);
  particles.setCrossfade(1, 0);
  particles.setTravel(0.35);

  current = target;
  shot = 'front';
  ui.setLocation(target, { animate: true });
  ui.setSplatCount(sceneData[target].count);
  ui.setShot('front');
  applyGrade(LOCATIONS[target]);
  ui.markInteracted();

  flight = null;
  fadeBack = null;
  gradeFade = null;

  if (after != null && after !== current) scheduleJump(after, 420);
}

function abortFlight(action = null, { drag = false, cameraAction = 'action' } = {}) {
  if (!flight) return false;
  flight = null;
  rig.setParallaxGain(1);

  fadeBack = {
    start: performance.now(),
    dur: 460,
    a0: particles.crossA,
    b0: particles.crossB,
  };
  gradeFade = {
    start: performance.now(),
    dur: 460,
    from: readGrade(),
    to: LOCATIONS[current].grade || { exposure: 1.15, bloom: 0.4, threshold: 0.65 },
  };
  particles.setTravel(0.3);

  if (drag) {
    rig.stop();
    return true;
  }
  if (action) {
    applyAction(action);
    return true;
  }
  if (cameraAction === 'front') {
    shot = 'front';
    ui.closeStory();
    ui.setShot('front');
    rig.animateTo('front', { duration: 1.5, curve: 0.32 });
  } else {
    // stay where we are; the queued jump will start from this camera position
    rig.freeze();
    shot = 'front';
    ui.setShot('front');
  }
  return true;
}

/* ---------- pointer / keyboard (one shared action set) ---------- */

let drag = null;
let wheelLock = 0;

function ignoreTarget(el) {
  return el && el.closest && el.closest('button, a, .story, .loc-nav, .story-tabs, .story-thumbs, .boot');
}

function pickAction(dx, dy) {
  if (Math.abs(dx) > Math.abs(dy) * 1.12) return dx < 0 ? 'flavor' : 'sound';
  return dy < 0 ? 'light' : 'lane';
}

window.addEventListener('pointermove', (e) => {
  if (!reduceMotion && e.pointerType === 'mouse' && !(drag && drag.active)) {
    pointerTarget.x = (e.clientX / window.innerWidth - 0.5) * 2;
    pointerTarget.y = (e.clientY / window.innerHeight - 0.5) * 2;
  }
  if (!drag || !drag.active) return;

  const dx = e.clientX - drag.x;
  const dy = e.clientY - drag.y;
  const dist = Math.hypot(dx, dy);

  if (!drag.moving && dist > 6) {
    drag.moving = true;
    if (introActive) cancelIntro();
    if (flight) abortFlight(null, { drag: true });
    if (pendingJump) clearPendingJump();
    rig.beginDrag();
  }
  if (!drag.moving) return;

  rig.dragTo(dx, dy);
  ui.showDrag(dx, dy, drag.startX, drag.startY, e.clientX, e.clientY, pickAction(dx, dy));
  particles.setTravel(0.18 + Math.min(dist / 480, 1) * 0.45);
}, { passive: true });

window.addEventListener('pointerdown', (e) => {
  if (!booted || e.button !== 0) return;
  if (ignoreTarget(e.target)) return;
  drag = { x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY, moving: false, active: true };
  canvas.setPointerCapture?.(e.pointerId);
}, { passive: true });

window.addEventListener('pointerup', (e) => {
  if (!drag || !drag.active) return;
  const dx = e.clientX - drag.x;
  const dy = e.clientY - drag.y;
  const dist = Math.hypot(dx, dy);
  const moved = drag.moving;
  drag.active = false;
  drag = null;
  ui.hideDrag();
  if (!reduceMotion && e.pointerType === 'mouse') {
    pointerTarget.x = (e.clientX / window.innerWidth - 0.5) * 2;
    pointerTarget.y = (e.clientY / window.innerHeight - 0.5) * 2;
  }

  if (moved) {
    rig.endDrag();
    if (dist < 28) {
      rig.animateTo(shot, { duration: 0.95, curve: 0.18 });
      return;
    }
    trigger(pickAction(dx, dy));
  } else if (ui.storyOpen) {
    goFront();
  }
}, { passive: true });

window.addEventListener('pointercancel', () => {
  if (drag && drag.moving) rig.endDrag();
  drag = null;
  ui.hideDrag();
}, { passive: true });

window.addEventListener('pointerleave', () => {
  pointerTarget.x = 0;
  pointerTarget.y = 0;
}, { passive: true });

window.addEventListener('wheel', (e) => {
  if (!booted) return;
  if (e.target.closest && e.target.closest('.story')) return;
  const now = performance.now();
  if (now - wheelLock < 850) return;
  if (Math.abs(e.deltaY) < 8) return;
  wheelLock = now;
  trigger(e.deltaY < 0 ? 'light' : 'lane');
}, { passive: true });

window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  const tag = (document.activeElement?.tagName || '').toLowerCase();
  if (tag === 'input' || tag === 'textarea') return;
  const k = e.code;
  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(k)) e.preventDefault();
  if (!booted) return;

  switch (k) {
    case 'KeyA':
    case 'ArrowLeft':
      trigger('flavor');
      break;
    case 'KeyD':
    case 'ArrowRight':
      trigger('sound');
      break;
    case 'KeyW':
    case 'ArrowUp':
      trigger('light');
      break;
    case 'KeyS':
    case 'ArrowDown':
      trigger('lane');
      break;
    case 'Digit0':
    case 'Home':
    case 'Escape':
      goFront();
      break;
    case 'Space':
    case 'Enter':
      if (flight) break;
      if (!ui.storyOpen || shot === 'light') nextLocation();
      else goFront();
      break;
    default:
      break;
  }
});

/* ---------- viewport / performance ---------- */

let renderScale = 1.0;
let quality = 1.0;

function applyViewport() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  rig.setMobile(w < 760);
  dpr = Math.min(window.devicePixelRatio || 1, 1.5);
  renderer.setPixelRatio(dpr);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  post.setSize(w, h, dpr);
  particles.setPixelRatio(dpr * renderScale, post.width, post.height);
}

function degrade() {
  if (quality <= 0.51) return;
  quality = quality > 0.8 ? 0.68 : 0.5;
  renderScale = quality > 0.6 ? 0.88 : 0.75;
  particles.setQuality(quality);
  applyViewport();
  console.info(`[市井烟火] 性能降级 → ${Math.round(quality * 100)}% 粒子 / ${Math.round(renderScale * 100)}% 分辨率`);
}

let perfFrames = 0;
let perfStart = 0;
let perfPass = 0;

function watchPerf(now) {
  if (!booted) return;
  if (!perfStart) perfStart = now;
  perfFrames += 1;
  const span = now - perfStart;
  if (span > 2200) {
    const fps = perfFrames / (span / 1000);
    perfFrames = 0;
    perfStart = now;
    perfPass += 1;
    if (fps < 39 && perfPass >= 2) degrade();
  }
}

window.addEventListener('resize', () => {
  clearTimeout(window.__sijingResize);
  window.__sijingResize = setTimeout(applyViewport, 120);
});

/* ---------- render loop ---------- */

let last = performance.now();
const forwardAxis = new THREE.Vector3(0, 0, -1);
const camForward = new THREE.Vector3();
const radialProbe = new THREE.Vector3(0, 0, -120);
const radialNdc = new THREE.Vector3();
const radialCenter = new THREE.Vector2(0.5, 0.5);

function frame(now) {
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  const time = now * 0.001;

  rig.setParallax(pointerTarget.x, pointerTarget.y);
  rig.setParallaxGain(flight ? 0.35 : 1);
  rig.update(dt, time);

  let flightRush = 0;

  if (introActive) {
    const p = clamp01((now - introSettleStart) / 1350);
    particles.setSettle(1 - p);
    if (now >= introEnd) {
      introActive = false;
      particles.setSettle(0);
    }
  }

  if (flight) {
    const raw = clamp01((now - flight.start) / flight.dur);
    const e = easeInOut(raw);
    flightRush = Math.sin(Math.PI * raw);

    camera.fov = lerp(flight.startFov, 44, e)
      + flightRush * 4.2 * (1 - smoothstep(0.84, 1.0, raw));
    camera.updateProjectionMatrix();

    // place B relative to the live camera so it approaches monotonically and
    // lands exactly on the front projection at the end of the flight
    const extra = flight.far * Math.pow(1 - e, 2.0);
    particles.setBOffset(camera.position.z - extra);
    particles.setDepthStretch(1 + 1.6 * Math.pow(1 - e, 1.2));
    const a = 1 - smoothstep(0.06, 0.95, raw);
    const b = smoothstep(0.28, 0.9, raw);
    particles.setCrossfade(a, b);
    particles.setTravel(0.14 + flightRush * 0.3);
    writeGrade({
      exposure: lerp(flight.gradeFrom.exposure, flight.gradeTo.exposure, e),
      bloom: lerp(flight.gradeFrom.bloom, flight.gradeTo.bloom, e),
      threshold: lerp(flight.gradeFrom.threshold, flight.gradeTo.threshold, e),
    });

    if (raw >= 1) finishFlight();
  }

  if (fadeBack) {
    const p = clamp01((now - fadeBack.start) / fadeBack.dur);
    const e = easeOut(p);
    particles.setCrossfade(lerp(fadeBack.a0, 1, e), lerp(fadeBack.b0, 0, e));
    if (p >= 1) {
      fadeBack = null;
      particles.setCrossfade(1, 0);
      particles.endFlight();
    }
  }

  if (gradeFade) {
    const p = clamp01((now - gradeFade.start) / gradeFade.dur);
    const e = easeOut(p);
    writeGrade({
      exposure: lerp(gradeFade.from.exposure, gradeFade.to.exposure, e),
      bloom: lerp(gradeFade.from.bloom, gradeFade.to.bloom, e),
      threshold: lerp(gradeFade.from.threshold, gradeFade.to.threshold, e),
    });
    if (p >= 1) gradeFade = null;
  }

  particles.update(dt, camera, time);

  const uiScale = flight ? 0.45 : 1;
  appEl.style.setProperty('--mx', (rig.parallax.x * uiScale).toFixed(4));
  appEl.style.setProperty('--my', (rig.parallax.y * uiScale).toFixed(4));

  particles.setPixelRatio(dpr * renderScale, post.width, post.height);
  camForward.copy(rig.getForward());
  const dot = Math.max(-1, Math.min(1, camForward.dot(forwardAxis)));
  const angle = Math.acos(dot);
  const angleNorm = Math.min(1, angle / (Math.PI / 6));
  particles.setAngle(angleNorm);

  camera.updateMatrixWorld();
  camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
  radialNdc.copy(radialProbe).project(camera);
  radialCenter.set(radialNdc.x * 0.5 + 0.5, radialNdc.y * 0.5 + 0.5);

  frameNo += 1;
  if (frameNo % 4 === 0) {
    if (Math.abs(camera.fov - lastUiFov) > 0.2) {
      ui.setFov(camera.fov);
      lastUiFov = camera.fov;
    }
    depthShown += (24 + Math.abs(camera.position.z) - depthShown) * 0.16;
    ui.setDepth(depthShown);
  }

  watchPerf(now);
  const radialAmt = angleNorm * 0.95 + flightRush * 0.18;
  post.render(scene, camera, time, angleNorm, radialAmt, radialCenter);
  requestAnimationFrame(frame);
}

/* ---------- public debug hook (useful for automated self-checks) ---------- */

window.__SHIJING__ = {
  trigger,
  goFront,
  nextLocation,
  jumpTo,
  state: () => ({
    current,
    shot,
    transitioning: !!flight,
    flightTo: flight ? flight.to : null,
    introActive,
    pendingJump,
    storyOpen: ui.storyOpen,
    fov: camera.fov,
    quality,
    renderScale,
    points: particles.count,
    raf: frameNo,
    crossA: particles.crossA,
    crossB: particles.crossB,
    anim: rig.anim ? { elapsed: rig.anim.elapsed, duration: rig.anim.duration } : null,
    parallax: { x: rig.parallax.x, y: rig.parallax.y },
    camera: {
      x: camera.position.x, y: camera.position.y, z: camera.position.z,
      q: camera.quaternion.toArray(),
      forward: rig.getForward().toArray(),
    },
    radial: post.postMat.uniforms.uRadial.value,
  }),
  setPose: (name) => {
    cancelIntro();
    if (flight) abortFlight(null, { cameraAction: 'stay' });
    shot = name === 'arrive' || name === 'dive' ? shot : name;
    rig.setImmediate(name);
    if (LOCATIONS[current].themes[name]) {
      ui.openStory(name);
      ui.setShot(name);
    }
  },
  sequences: { LOCATIONS: LOCATIONS.map((l) => l.id) },
  _post: post,
  _particles: particles,
  _rig: rig,
  _ui: ui,
  _renderer: renderer,
  _camera: camera,
};

bootstrap();
