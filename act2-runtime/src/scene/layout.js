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
    const res = await fetch(pr.bin, { cache: 'no-store' });
    if (!res.ok) throw new Error(`${pr.bin} ${res.status}`);
    const g = geometryFromBin(await res.arrayBuffer());
    const m = makePointMaterial();
    if (pr.space === 'local') {
      const { r, f } = basisFromYaw(pr.yaw || 0, this.up);
      m.uniforms.uBasis.value.set(r.x, -f.x, this.up.x,
                                  r.y, -f.y, this.up.y,
                                  r.z, -f.z, this.up.z);
      m.uniforms.uOrigin.value.set(pr.at[0], pr.at[1], pr.at[2]);
    }
    const pts = new THREE.Points(g, m);
    pts.userData = {
      id: pr.id,
      dotPx: pr.dotPx ?? 9,
      drift: pr.drift ?? 1,
      fade: 1,
      role: pr.kind || 'prop',
    };
    this.stage.add(pts, pts.userData.role);
    const rec = { pr, pts, mat: m };
    this.items.push(rec);
    return rec;
  }

  get(id) { const it = this.items.find(x => x.pr.id === id); return it && it.pts; }

  // 世界打开：按 visibleFromClarity 出现/消失。以后加新通道就在这里加。
  applyClarity(c) {
    for (const it of this.items) {
      if (!it.pts) continue;
      const th = it.pr.visibleFromClarity ?? 0;
      it.pts.visible = c + 1e-6 >= th;
    }
  }
}
