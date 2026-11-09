import * as THREE from 'three';
import { CFG } from './config.js';
import { env } from './env.js';
import { Engine } from './render/engine.js';
import { Post } from './render/post.js';
import { Sky } from './render/sky.js';
import { Dust } from './render/particles.js';
import { World } from './world/stream.js';
import { Player } from './player.js';
import { Input } from './input.js';
import { UI } from './ui.js';

const params = new URLSearchParams(location.search);
const DEBUG = params.get('debug') === '1';

// ---------------------------------------------------------------------------
// boot
// ---------------------------------------------------------------------------
const canvas = document.getElementById('view');
const engine = new Engine(canvas);
const post = new Post(engine.renderer);
engine.post = post;
post.resize(engine.internalWidth, engine.internalHeight);

const sky = new Sky(engine.renderer);
sky.update(env.state, 0, true);
engine.scene.background = sky.rt.texture;
engine.scene.backgroundIntensity = 1;

const dust = new Dust(engine.renderer, engine.scene);
dust.setViewportHeight(engine.internalHeight);
window.addEventListener('resize', () => dust.setViewportHeight(engine.internalHeight));

const world = new World(engine.scene);
const player = new Player(engine.camera, world);
const input = new Input(canvas);

const ui = new UI({
  onSun: (t) => {
    env.setT(t);
    sky.update(env.state, performance.now() / 1000, true);
  },
});
ui.setSunT(env.sunT);

input.enabled = true;
input.onLockChange = (locked) => ui.setLocked(locked);
input.onFirstInteract = () => { };

document.getElementById('enterBtn').addEventListener('click', () => {
  ui.started = true;
  input.lock();
});
document.getElementById('start').addEventListener('click', () => {
  if (!ui.started) return;
  input.lock();
});
// after Esc (pointer unlocked) clicking the canvas resumes walking
canvas.addEventListener('click', () => {
  if (ui.started && !input.locked) input.lock();
});

// debug params
if (DEBUG) document.body.classList.add('debug');
const debugEl = document.getElementById('debug');

// ---------------------------------------------------------------------------
// main loop
// ---------------------------------------------------------------------------
let last = performance.now();
let time = 0;
let frames = 0;
let booted = false;
let startShown = false;
let bootStart = performance.now();
let lastChunkCount = -1;
const perf = { frames: [], fps: 0, avgMs: 0 };
const cpu = { world: 0, player: 0, lights: 0, post: 0, frame: 0 };
let lightTick = 0;

const _clock = null; // kept for reference; the loop uses performance.now()

function tick() {
  const now = performance.now();
  let dt = (now - last) / 1000;
  last = now;
  if (dt > 0.1) dt = 0.1;
  time += dt;

  // world streaming
  const tA = performance.now();
  world.update(player.pos.x, player.pos.y, player.pos.z);
  if (world.chunks.size !== lastChunkCount || world.stats.lastBuilt > 0) {
    engine.shadowDirty = true;
    lastChunkCount = world.chunks.size;
    world.stats.lastBuilt = 0;
  }
  const tB = performance.now();
  player.update(dt, input);
  const tC = performance.now();

  // environment / lights (light pools refresh a few times per second, not each frame)
  engine.syncEnvLighting(player.pos, env.state);
  if ((lightTick++ % 3) === 0) {
    engine.updateWindowLights(world, player.pos);
    engine.updateLampPool(world, player.pos);
  }
  engine.updateInteriorFill(engine.camera, player.pos, env.state);
  sky.update(env.state, time);
  dust.update(engine.camera, dt, env.state);
  if (engine.scene.background !== sky.rt.texture) engine.scene.background = sky.rt.texture;
  const tD = performance.now();

  // render
  post.render(engine.scene, engine.camera, dt, engine);
  const tE = performance.now();
  cpu.world += (tB - tA - cpu.world) * 0.05;
  cpu.player += (tC - tB - cpu.player) * 0.05;
  cpu.lights += (tD - tC - cpu.lights) * 0.05;
  cpu.post += (tE - tD - cpu.post) * 0.05;
  cpu.frame += (tE - tA - cpu.frame) * 0.05;
  frames++;

  // frame stats
  if (frames > 30) {
    perf.frames.push(dt * 1000);
    if (perf.frames.length > 120) perf.frames.shift();
    const avg = perf.frames.reduce((a, b) => a + b, 0) / perf.frames.length;
    perf.avgMs = avg;
    perf.fps = 1000 / avg;
  }

  // boot sequence
  if (!booted && frames > 2 && world.pending() < 90) {
    booted = true;
    ui.hideBoot();
    setTimeout(() => ui.showStartOverlay(), 250);
    startShown = true;
  }
  if (!booted && now - bootStart > 9000) {
    booted = true;
    ui.hideBoot();
    ui.showStartOverlay();
  }

  if (DEBUG && frames % 20 === 0) {
    const info = engine.renderer.info;
    debugEl.textContent =
      `fps ${perf.fps.toFixed(1)}  ms ${perf.avgMs.toFixed(2)}\n` +
      `res ${post.width}x${post.height}  css ${window.innerWidth}x${window.innerHeight}\n` +
      `calls ${info.render.calls}  tris ${(info.render.triangles / 1000).toFixed(0)}k\n` +
      `chunks ${world.numChunks()} pending ${world.pending()}\n` +
      `pos ${player.pos.x.toFixed(1)}, ${player.pos.y.toFixed(1)}, ${player.pos.z.toFixed(1)}  floor ${player.floor ?? '-'}\n` +
      `elev ${env.elevation.toFixed(1)}  lamp ${env.state.lampPower.toFixed(2)}`;
  }

  requestAnimationFrame(tick);
}

// ---------------------------------------------------------------------------
// test / capture API
// ---------------------------------------------------------------------------
window.__TEST = {
  get ready() { return true; },
  get frames() { return frames; },
  get booted() { return booted; },
  get world() { return world; },
  get player() { return player; },
  get post() { return post; },
  get engine() { return engine; },
  get env() { return env; },
  setSun(t) { ui.setSunT(t); env.setT(t); sky.update(env.state, time, true); },
  setPose(x, y, z, yaw, pitch) {
    player.setPose(x, y, z, yaw ?? player.yaw, pitch ?? player.pitch);
  },
  teleport(cx, cz, f, yaw = -Math.PI / 2, pitch = 0.01, dx = 0, dz = 0) {
    const x = (cx + 0.5) * CFG.chunk + dx;
    const z = (cz + 0.5) * CFG.chunk + dz;
    const y = f * CFG.floorH;
    player.setPose(x, y, z, yaw, pitch);
  },
  lookAt(x, y, z) {
    const dx = x - player.pos.x, dy = y - (player.feet + player.eyeHeight), dz = z - player.pos.z;
    const yaw = Math.atan2(-dx, -dz);
    const pitch = Math.atan2(dy, Math.hypot(dx, dz));
    player.setPose(player.pos.x, player.feet, player.pos.z, yaw, pitch);
  },
  /** teleport into the nearest loaded chunk of a given world type */
  gotoType(type, inset = 0.5) {
    let best = null;
    for (const rec of world.chunks.values()) {
      if (rec.type !== type) continue;
      const dx = rec.wx - player.pos.x, dz = rec.wz - player.pos.z;
      const d = dx * dx + dz * dz;
      if (!best || d < best.d) best = { rec, d };
    }
    if (!best) return null;
    const r = best.rec;
    player.setPose(r.wx + inset, r.f * CFG.floorH, r.wz, -Math.PI / 2, 0.01);
    return { cx: r.cx, cz: r.cz, f: r.f, type: r.type };
  },
  typesAround() {
    const m = {};
    for (const rec of world.chunks.values()) m[rec.type] = (m[rec.type] || 0) + 1;
    return m;
  },
  chunkInfo(cx, cz, f) {
    const rec = world.chunks.get(cx + ',' + cz + ',' + f);
    return rec ? { type: rec.type, cx, cz, f, genMs: rec.genMs, windows: rec.windows.length, fixtures: rec.fixtures.length } : null;
  },
  freezeHandheld(b) { player.frozenHandheld = b; },
  setViewMode(m) { post.finalMat.uniforms.uViewMode.value = m; },
  setFogEnabled(b) { post.fogEnabled = !!b; },
  // raycast into the merged world meshes (for debugging geometry, in page)
  pick(px, py) {
    const ndc = new THREE.Vector2((px / window.innerWidth) * 2 - 1, -(py / window.innerHeight) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, engine.camera);
    const meshes = [];
    for (const rec of world.chunks.values()) {
      if (rec.meshes) for (const m of rec.meshes) meshes.push(m);
    }
    const hits = ray.intersectObjects(meshes, false);
    if (!hits.length) return null;
    const h = hits[0];
    return {
      x: +h.point.x.toFixed(2), y: +h.point.y.toFixed(2), z: +h.point.z.toFixed(2),
      d: +h.distance.toFixed(2),
      mat: (h.object.material && h.object.material.name) || null,
      n: h.face ? [+h.face.normal.x.toFixed(2), +h.face.normal.y.toFixed(2), +h.face.normal.z.toFixed(2)] : null,
    };
  },
  setLook(o = {}) {
    if (o.exposure !== undefined) post.exposureScale = o.exposure;
    if (o.fogSigma !== undefined) post.fog.sigmaScale = o.fogSigma;
    if (o.fogSun !== undefined) post.fog.sunScale = o.fogSun;
    if (o.fogAmb !== undefined) post.fog.ambScale = o.fogAmb;
    if (o.lamp !== undefined) engine.lampScale = o.lamp;
    if (o.rect !== undefined) engine.rectScale = o.rect;
    if (o.gi !== undefined) post.giEnabled = !!o.gi;
    if (o.giAmount !== undefined) post.giAmount = o.giAmount;
    if (o.aoAmount !== undefined) post.aoAmount = o.aoAmount;
    if (o.grain !== undefined) post.grain = o.grain;
    if (o.vignette !== undefined) post.vignette = o.vignette;
    if (o.sat !== undefined) post.satScale = o.sat;
    if (o.hemi !== undefined) engine.hemiScale = o.hemi;
    if (o.bloom !== undefined) post.bloomEnabled = !!o.bloom;
    if (o.bloomStrength !== undefined) post.bloomStrength = o.bloomStrength;
    if (o.bloomThreshold !== undefined) post.bloom.setThreshold(o.bloomThreshold);
    if (o.auto !== undefined) post.finalMat.uniforms.uAutoStrength.value = o.auto;
    if (o.autoMin !== undefined) post.exposure.minExposure = o.autoMin;
    if (o.autoMax !== undefined) post.exposure.maxExposure = o.autoMax;
    if (o.sun !== undefined) engine.sunScale = o.sun;
  },
  hideUI() {
    for (const id of ['start', 'sun', 'boot']) {
      const el = document.getElementById(id);
      if (el) { el.style.display = 'none'; }
    }
  },
  showUI() {
    for (const id of ['start', 'sun', 'boot']) {
      const el = document.getElementById(id);
      if (el) { el.style.display = ''; }
    }
  },
  skipFade() { post.fade = 1; },
  resetPerf() { perf.frames.length = 0; },
  getPerf() {
    return {
      fps: perf.fps, avgMs: perf.avgMs,
      internal: [post.width, post.height], css: [window.innerWidth, window.innerHeight],
      calls: post.stats ? post.stats.calls : 0,
      triangles: post.stats ? post.stats.triangles : 0,
      chunks: world.numChunks(), pending: world.pending(),
      types: countTypes(world),
      player: { x: player.pos.x, y: player.feet, z: player.pos.z, yaw: player.yaw, pitch: player.pitch },
      elev: env.elevation,
      gpu: post.profiler ? post.profiler.stats : {},
      cpu: { world: +cpu.world.toFixed(2), player: +cpu.player.toFixed(2), lights: +cpu.lights.toFixed(2), post: +cpu.post.toFixed(2), frame: +cpu.frame.toFixed(2) },
    };
  },
  async waitFrames(n) {
    const start = frames;
    await new Promise((resolve) => {
      const check = () => (frames - start >= n ? resolve() : requestAnimationFrame(check));
      check();
    });
  },
  async waitChunks(maxFrames = 400) {
    let n = 0;
    while ((world.pending() > 0 || world.numChunks() < 100) && n < maxFrames) {
      await new Promise((r) => requestAnimationFrame(r));
      n++;
    }
    return { frames: n, chunks: world.numChunks(), pending: world.pending() };
  },
};

function countTypes(w) {
  const m = {};
  for (const rec of w.chunks.values()) m[rec.type] = (m[rec.type] || 0) + 1;
  return m;
}

// start!
ui.showStartOverlay();
requestAnimationFrame(tick);
window.__READY = true;
