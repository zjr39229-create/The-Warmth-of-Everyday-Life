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

/** 场景点云的加载期整形：挖洞 / 抽稀 / 加密，全部由 props.json 的盒子驱动。
 *
 *  为什么要在加载期做、而不是改 scene.bin：
 *    * 21 MB 的资产动一次就说不清"这版是什么"，改法也没法留痕；
 *    * 这些调整只服务于「老板站在柜台后」这一个构图，参数还要反复调。
 *
 *  三类操作（顺序固定：先挖、再抽、最后加密）：
 *    carve  圆柱 {at:[x,z], r, h0, h1}  —— 挖掉（人站在扫描内部时，避免和他互相穿插）
 *    thin   盒子 {x0,x1,z0,z1,h0,h1,keep} —— 按比例抽稀（店内那堆比柜台密一倍，会把他打洞）
 *    dense  盒子 {x0,x1,z0,z1,h0,h1,mult,jitter} —— 复制加点（柜台正面要挡得住人）
 *
 *  随机数是按顶点索引做哈希的，不是 Math.random()：每次加载结果一致，
 *  否则点会在帧与帧之间闪。
 */
function hash01(i) {
  let x = (i * 2654435761) % 4294967296;
  x ^= x >>> 13;
  x = (x * 1274126177) % 4294967296;
  return (x >>> 8) / 16777216;
}

function inBox(x, z, h, b) {
  return x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1 && h > b.h0 && h < b.h1;
}

function sceneFx(geo, data, up) {
  const carve = data.carve || [];
  const thin = data.thin || [];
  const dense = data.dense || [];
  if (!carve.length && !thin.length && !dense.length) return geo;

  const pos = geo.getAttribute('position').array;
  const pack = geo.getAttribute('aPacked').array;
  const n = pos.length / 3;
  const c = 1.1194034432406412;          // 世界高度 h = p·up + c
  const v = new THREE.Vector3();

  // 1) 标记保留
  const keep = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    v.set(x, y, z);
    const h = v.dot(up) + c;
    let ok = 1;
    for (const cv of carve) {
      const dx = x - cv.at[0], dz = z - cv.at[1];
      if (dx * dx + dz * dz < cv.r * cv.r && h > (cv.h0 ?? -1) && h < (cv.h1 ?? 3)) { ok = 0; break; }
    }
    if (ok) {
      for (const th of thin) {
        if (inBox(x, z, h, th) && hash01(i) > (th.keep ?? 0.5)) { ok = 0; break; }
      }
    }
    keep[i] = ok;
  }

  // 2) 统计保留数 + 加密产生的额外点数
  let kept = 0, extra = 0;
  for (let i = 0; i < n; i++) {
    if (!keep[i]) continue;
    kept++;
    if (dense.length) {
      const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
      v.set(x, y, z);
      const h = v.dot(up) + c;
      for (const dn of dense) {
        if (inBox(x, z, h, dn)) { extra += Math.max(0, (dn.mult ?? 2) - 1); break; }
      }
    }
  }
  const m = kept + extra;

  // 3) 写缓冲
  const p2 = new Float32Array(m * 3);
  const k2 = new Uint8Array(m * 4);
  let j = 0;
  const put = (i, dx, dy, dz) => {
    p2[j * 3] = pos[i * 3] + dx;
    p2[j * 3 + 1] = pos[i * 3 + 1] + dy;
    p2[j * 3 + 2] = pos[i * 3 + 2] + dz;
    k2[j * 4] = pack[i * 4]; k2[j * 4 + 1] = pack[i * 4 + 1];
    k2[j * 4 + 2] = pack[i * 4 + 2]; k2[j * 4 + 3] = pack[i * 4 + 3];
    j++;
  };
  for (let i = 0; i < n; i++) {
    if (!keep[i]) continue;
    put(i, 0, 0, 0);
    if (!dense.length) continue;
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    v.set(x, y, z);
    const h = v.dot(up) + c;
    for (const dn of dense) {
      if (!inBox(x, z, h, dn)) continue;
      const jt = dn.jitter ?? 0.004;
      for (let k = 1; k < (dn.mult ?? 2); k++) {
        put(i,
          (hash01(i * 7 + k * 131) - 0.5) * 2 * jt,
          (hash01(i * 13 + k * 271) - 0.5) * 2 * jt,
          (hash01(i * 29 + k * 397) - 0.5) * 2 * jt);
      }
      break;
    }
  }

  const g2 = new THREE.BufferGeometry();
  g2.setAttribute('position', new THREE.BufferAttribute(p2, 3));
  g2.setAttribute('aPacked', new THREE.BufferAttribute(k2, 4, true));
  g2.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 60);
  console.log(`[sceneFx] ${n} → ${m} 点（保留 ${kept}，加密 +${extra}）`);
  return g2;
}

export function basisFromYaw(yawDeg, UP) {
  const a = yawDeg * Math.PI / 180;
  const f = new THREE.Vector3(Math.sin(a), 0, Math.cos(a));
  f.addScaledVector(UP, -f.dot(UP)).normalize();
  const r = new THREE.Vector3().crossVectors(UP, f).normalize();
  return { r, f };
}

export class Layout {
  constructor(stage, up) {
    this.stage = stage; this.up = up; this.items = []; this.data = null;
    // ?hide= 的名单。必须集中记在这里：applyClarity() 会按剧情通道重算每个
    // 物件的 visible，更新帧也会按帧号重算，任何"直接改 pts.visible"的隐藏
    // 都会被它们覆盖掉（2026-11-16 调试时踩过：hide 掉的物件又亮了）。
    this.hidden = new Set();
  }

  async load(url) {
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) throw new Error(`${url} ${res.status}`);
    this.data = await res.json();
    // 街景点云（135 万点）—— props.json 里的 "scene" 字段。
    // 之前重构时漏了这一段，导致面条像浮在虚空里。
    if (this.data.scene) {
      const rec = await this.add({ id: 'scene', bin: this.data.scene, kind: 'scene', dotPx: 9 });
      rec.pts.geometry = sceneFx(rec.pts.geometry, this.data, this.up);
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
      if (it.pr.visible === false) continue;              // 剧情/配置关掉的，别按帧点亮
      if (this.hidden.has(it.pr && it.pr.id)) continue;   // 调试隐藏优先，别再点亮
      const idx = Math.floor(now / it.frameSec) % it.frames.length;
      if (idx !== it._frameIdx) {
        it._frameIdx = idx;
        for (let i = 0; i < it.frames.length; i++) it.frames[i].pts.visible = (i === idx);
      }
    }
  }

  get(id) { const it = this.items.find(x => x.pr.id === id); return it && it.pts; }
  getRec(id) { return this.items.find(x => x.pr.id === id) || null; }

  /** 调试用永久隐藏（?hide=A,B）。记在 hidden 里，后续 applyClarity/updateFrames 都不会再点亮。 */
  hide(ids) {
    const want = ids instanceof Set ? ids : new Set(ids);
    for (const id of want) this.hidden.add(id);
    for (const it of this.items) {
      if (!it.pts) continue;
      if (want.has(it.pr && it.pr.id)) it.pts.visible = false;
    }
    return [...this.hidden];
  }

  // 世界打开：按 visibleFromClarity 出现/消失。以后加新通道就在这里加。
  applyClarity(c) {
    for (const it of this.items) {
      if (!it.pts) continue;
      if (it.pr.visible === false) continue;      // 显隐交给剧情状态机（C 的手机）
      if (this.hidden.has(it.pr && it.pr.id)) { it.pts.visible = false; continue; }  // ?hide 优先
      const th = it.pr.visibleFromClarity ?? 0;
      it.pts.visible = c + 1e-6 >= th;
    }
  }
}
