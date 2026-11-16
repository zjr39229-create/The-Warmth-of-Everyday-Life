// 摆位系统：props.json → 场景对象。
// 加一件东西 = 加一条 json + 一个 .bin，不改代码。
import * as THREE from 'three';
import { makePointMaterial } from '../gfx/materials.js';

export function geometryFromBin(buf) {
  const n = Math.floor(buf.byteLength / 16);
  const dv = new DataView(buf), u8 = new Uint8Array(buf);
  const pos = new Float32Array(n * 3);
  const pack = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const o = i * 16;
    pos[i*3  ] = dv.getFloat32(o, true);
    pos[i*3+1] = dv.getFloat32(o+4, true);
    pos[i*3+2] = dv.getFloat32(o+8, true);
    pack[i*4  ] = u8[o+12]; pack[i*4+1] = u8[o+13];
    pack[i*4+2] = u8[o+14]; pack[i*4+3] = u8[o+15];
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aPacked', new THREE.BufferAttribute(pack, 4, true));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 60);
  return g;
}

export function basisFromYaw(yawDeg, UP) {
  const a = yawDeg * Math.PI / 180;
  const f = new THREE.Vector3(Math.sin(a), 0, Math.cos(a));
  f.addScaledVector(UP, -f.dot(UP)).normalize();
  const r = new THREE.Vector3().crossVectors(UP, f).normalize();
  return { r, f };
}

export class Layout {
  constructor(stage, up) { this.stage = stage; this.up = up; this.items = []; this.data = null; }

  async load(url) {
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) throw new Error(`${url} ${res.status}`);
    this.data = await res.json();
    // 街景点云（135 万点）—— props.json 里的 "scene" 字段。
    // 之前重构时漏了这一段，导致面条像浮在虚空里。
    if (this.data.scene) {
      const rec = await this.add({ id: 'scene', bin: this.data.scene, kind: 'scene', dotPx: 9 });
      this.scenePoints = rec.pts.geometry.getAttribute('position').count;
    }
    for (const pr of this.data.props || []) await this.add(pr);
    for (const pr of this.data.pending || []) this.items.push({ pr, pts: null });  // 占位，不渲染
    return this;
  }

  async add(pr) {
    // 走路 NPC：bins 数组 + frameSec，逐帧只显示一帧（同一 at/yaw/原点，不会跳位置）
    const bins = pr.bins && pr.bins.length ? pr.bins : [pr.bin];
    const recs = [];
    let rec0 = null;
    for (let fi = 0; fi < bins.length; fi++) {
      const res = await fetch(bins[fi], { cache: 'no-store' });
      if (!res.ok) throw new Error(`${bins[fi]} ${res.status}`);
      const g = geometryFromBin(await res.arrayBuffer());
      // 点云整体压暗（NPC 退进环境；不依赖场景调色）
      if (pr.darken) {
        const pk = g.getAttribute('aPacked');
        const a = pk.array;
        for (let i = 0; i < a.length; i += 4) {
          a[i] = Math.round(a[i] * pr.darken);
          a[i + 1] = Math.round(a[i + 1] * pr.darken);
          a[i + 2] = Math.round(a[i + 2] * pr.darken);
        }
        pk.needsUpdate = true;
      }
      const m = makePointMaterial();
      if (pr.dotRatio) m.uniforms.uDotRatio.value = pr.dotRatio;
      if (pr.space === 'local') {
        const { r, f } = basisFromYaw(pr.yaw || 0, this.up);
        m.uniforms.uBasis.value.set(r.x, -f.x, this.up.x,
                                    r.y, -f.y, this.up.y,
                                    r.z, -f.z, this.up.z);
        m.uniforms.uOrigin.value.set(pr.at[0], pr.at[1], pr.at[2]);
      }
      const pts = new THREE.Points(g, m);
      pts.visible = fi === 0 && pr.visible !== false;
      pts.userData = {
        id: pr.id,
        dotPx: pr.dotPx ?? 9,
        dotRatio: pr.dotRatio ?? 0,
        drift: pr.drift ?? 0,   // 道具默认不漂移（场景呼吸由 channels.drift 控制）
        fade: 1,
        role: pr.kind || 'prop',
      };
      this.stage.add(pts, pts.userData.role);
      const rec = { pr, pts, mat: m, frameIndex: fi };
      this.items.push(rec);
      recs.push(rec);
      if (fi === 0) rec0 = rec;
    }
    rec0.frames = recs;
    rec0.frameSec = pr.frameSec ?? 0.5;
    rec0._lastSwitch = 0;
    rec0._frameIdx = 0;
    return rec0;
  }

  /** 走路 NPC 的 A/B 帧切换（每 frameSec 只留一帧可见） */
  updateFrames(nowMs) {
    const now = nowMs / 1000;
    for (const it of this.items) {
      if (!it.frames || it.frames.length < 2) continue;
      const idx = Math.floor(now / it.frameSec) % it.frames.length;
      if (idx !== it._frameIdx) {
        it._frameIdx = idx;
        for (let i = 0; i < it.frames.length; i++) it.frames[i].pts.visible = (i === idx);
      }
    }
  }

  get(id) { const it = this.items.find(x => x.pr.id === id); return it && it.pts; }
  getRec(id) { return this.items.find(x => x.pr.id === id) || null; }

  // 世界打开：按 visibleFromClarity 出现/消失。以后加新通道就在这里加。
  applyClarity(c) {
    for (const it of this.items) {
      if (!it.pts) continue;
      if (it.pr.visible === false) continue;      // 显隐交给剧情状态机（C 的手机）
      const th = it.pr.visibleFromClarity ?? 0;
      it.pts.visible = c + 1e-6 >= th;
    }
  }
}
