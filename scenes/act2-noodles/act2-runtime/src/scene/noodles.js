// 面条四态。
// 接口约定（Astra 的 S0–S3 到位后换实现，不改调用方）：
//   new XxxNoodles(stage, bowlPos)
//   .setState(i)     0..3，带交叉过渡
//   .update(dt)
//   .state
import * as THREE from 'three';
import { makePointMaterial } from '../gfx/materials.js';
import { geometryFromBin, basisFromYaw } from './layout.js';
import { loadBin, makePool, flushCache, assetVersion } from '../core/assetcache.js';

const LNLO = Math.log(0.0004), LNSC = Math.log(0.12 / 0.0004);

function encodeSize(m) {
  const t = (Math.log(m) - LNLO) / LNSC;
  return Math.max(1, Math.min(255, Math.round(t * 254) + 1));
}

function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

export class ProceduralNoodles {
  constructor(stage, bowlPos, up, fwd, cfg = {}) {
    this.stage = stage;
    this.bowl = bowlPos.clone();
    this.up = up.clone().normalize();
    this.fwd = fwd.clone();
    this.right = new THREE.Vector3().crossVectors(this.up, this.fwd).normalize();
    this.strands = cfg.strands || [30, 22, 14, 5];
    this.drop = cfg.drop || [0, 0.004, 0.012, 0.030];
    this.state = 0;
    this.fade = [1, 0, 0, 0];
    this.objs = [];
    for (let i = 0; i < 4; i++) {
      const m = makePointMaterial();
      m.uniforms.uFade.value = i === 0 ? 1 : 0;
      const pts = new THREE.Points(this._build(i), m);
      pts.userData = { id: 'noodles' + i, dotPx: 6, dotRatio: 1.3, drift: 0, fade: i === 0 ? 1 : 0, role: 'noodle' };
      stage.add(pts, 'noodle');
      this.objs.push(pts);
    }
  }

  _local(r, ang, h) {
    return this.bowl.clone().addScaledVector(this.up, h)
      .addScaledVector(this.right, Math.cos(ang) * r)
      .addScaledVector(this.fwd, Math.sin(ang) * r);
  }

  _build(state) {
    const rng = mulberry32(1000 + state);
    const n = this.strands[state], drop = this.drop[state];
    const maxR = Math.max(0.022, 0.086 - drop);
    const hSurf = 0.060 - drop;
    const pos = [], col = [];
    const noodleC = [0.86, 0.80, 0.60], brothC = [0.52, 0.16, 0.03];
    for (let s = 0; s < n; s++) {
      let a = rng() * Math.PI * 2, r = 0.01 + rng() * maxR * 0.8;
      const curl = 0.6 + rng() * 0.8, dir = rng() < 0.5 ? 1 : -1;
      for (let i = 0; i < 46; i++) {
        a += dir * (0.16 + rng() * 0.1);
        r = Math.min(maxR, Math.max(0.004, r + (rng() - 0.5) * 0.006));
        const p = this._local(r, a, hSurf + Math.sin(i * 0.5 * curl + s) * 0.004 + rng() * 0.001);
        pos.push(p.x, p.y, p.z);
        const k = 0.55 + rng() * 0.25;
        col.push(noodleC[0]*k*255|0, noodleC[1]*k*255|0, noodleC[2]*k*255|0);
      }
    }
    const brothN = state === 3 ? 500 : 1600;
    for (let i = 0; i < brothN; i++) {
      const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * maxR * 0.97;
      const p = this._local(r, a, hSurf - 0.004);
      pos.push(p.x, p.y, p.z);
      col.push(brothC[0]*255|0, brothC[1]*255|0, brothC[2]*255|0);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
    const nPts = pos.length / 3;
    const pack = new Uint8Array(nPts * 4);
    const sb = encodeSize(0.003);
    for (let i = 0; i < nPts; i++) {
      pack[i*4] = col[i*3]; pack[i*4+1] = col[i*3+1]; pack[i*4+2] = col[i*3+2];
      pack[i*4+3] = sb;
    }
    g.setAttribute('aPacked', new THREE.BufferAttribute(pack, 4, true));
    g.boundingSphere = new THREE.Sphere(this.bowl.clone(), 1);
    return g;
  }

  setState(i) { this.state = Math.max(0, Math.min(3, i)); }

  update(dt) {
    for (let i = 0; i < 4; i++) {
      const target = i === this.state ? 1 : 0;
      this.fade[i] += (target - this.fade[i]) * Math.min(1, dt * 4);
      this.objs[i].userData.fade = Math.max(0, this.fade[i]);
    }
  }
}

// ---------------------------------------------------------------- 真资产版
// 与 ProceduralNoodles 同接口：setState(i) / update(dt) / state
// 数据来自 embed_model_v2 采样的 16 个 .bin（4 态 × 面/汤/配料/残渣），
// 坐标系是碗局部（原点=碗底中心，Z 向上），摆放时按碗的 basis 变换。
export class BinNoodles {
  constructor(stage, bowlPos, up, cfg) {
    this.stage = stage;
    this.bowl = bowlPos.clone();
    this.up = up.clone().normalize();
    this.cfg = cfg;               // { dir, states:[{id, parts:{...}}], yaw }
    this.state = 0;
    this.fade = [1, 0, 0, 0];
    this.groups = [];             // [state] -> { pts:[], fade }
  }

  /** 16 个 bin 并发取，再按状态顺序建。
   *  opts.version：缓存版本（默认沿用 layout 的；noodles.json 变了要传一个带它哈希的）。
   *  groups[s] 的次序就是 setState(i) 的语义，所以"建"这一步必须按原顺序。 */
  async load(opts = {}) {
    const { r, f } = basisFromYaw(this.cfg.yaw ?? 0, this.up);
    const pool = makePool(opts.concurrency ?? 6);
    const ver = opts.version || assetVersion();

    // ① 先挂上（顺序 = states × parts 的书写顺序）
    const jobs = [];
    for (const st of this.cfg.states) {
      for (const url of Object.values(st.parts)) {
        jobs.push(pool(() => loadBin(url, ver).catch(() => null)));
      }
    }

    // ② 再按顺序建
    let k = 0;
    for (let s = 0; s < this.cfg.states.length; s++) {
      const st = this.cfg.states[s];
      const pts = [];
      for (const [part, url] of Object.entries(st.parts)) {
        const buf = await jobs[k++];
        if (!buf) { console.warn('[noodles] 缺失', url); continue; }
        const g = geometryFromBin(buf);
        // 局部 Z 方向微调（例如汤面偏高时把汤压下去，露出面条）
        const dz = (this.cfg.partOffset || {})[part] || 0;
        if (dz) {
          const pa = g.getAttribute('position');
          for (let i = 0; i < pa.count; i++) pa.setZ(i, pa.getZ(i) + dz);
          pa.needsUpdate = true;
        }
        const m = makePointMaterial();
        m.uniforms.uBasis.value.set(r.x, -f.x, this.up.x,
                                    r.y, -f.y, this.up.y,
                                    r.z, -f.z, this.up.z);
        m.uniforms.uOrigin.value.copy(this.bowl);
        const p = new THREE.Points(g, m);
        p.userData = {
          id: `${st.id}_${part}`, dotPx: this.cfg.dotPx ?? 6, dotRatio: this.cfg.dotRatio ?? 1.3, drift: 0,
          fade: s === 0 ? 1 : 0, role: 'noodle',
        };
        this.stage.add(p, 'noodle');
        pts.push(p);
      }
      this.groups.push({ pts, fade: s === 0 ? 1 : 0 });
    }
    this._apply();
    await flushCache();
    return this;
  }

  setState(i) { this.state = Math.max(0, Math.min(this.groups.length - 1, i)); }

  /** 整体平移：碗位变了，面/汤/料的原点全部跟着走。
   *  uOrigin 只在创建时写过一次（第 158 行），所以"只改 this.bowl"是无效的 ——
   *  桌上一组东西整体平移时必须走这里（2026-11-18 踩过：碗走了、面留在原地）。 */
  setBowl(p) {
    this.bowl.copy(p);
    for (const g of this.groups || []) {
      for (const pp of g.pts) {
        const u = pp.material && pp.material.uniforms;
        if (u && u.uOrigin) u.uOrigin.value.copy(this.bowl);
      }
    }
  }

  update(dt) {
    let changed = false;
    for (let i = 0; i < this.groups.length; i++) {
      const target = i === this.state ? 1 : 0;
      const g = this.groups[i];
      const next = g.fade + (target - g.fade) * Math.min(1, dt * 4);
      if (Math.abs(next - g.fade) > 1e-4) { g.fade = next; changed = true; }
      else g.fade = target;
    }
    if (changed || this._dirty !== this.state) { this._dirty = this.state; this._apply(); }
  }

  _apply() {
    for (const g of this.groups) for (const p of g.pts) p.userData.fade = g.fade;
  }
}
