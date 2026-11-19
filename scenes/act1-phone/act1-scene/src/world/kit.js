import * as THREE from 'three';
import { CFG } from '../config.js';
import { leafBlade, turned, placeProfile } from './profiles.js';

// ===========================================================================
//  White-model material library. No color textures, no normal maps.
//  All "color" comes from lighting; emissive surfaces are the only bright ones.
// ===========================================================================
const std = (color, roughness, metalness = 0, extra = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });

export const MAT = {
  wall: std(0xfafafa, .93),
  wall2: std(0xf5f5f5, .96),
  floor: std(0xf7f7f7, .54),
  floor2: std(0xf3f3f3, .64),
  ceiling: std(0xfcfcfc, .94),
  wood: std(0xf8f8f8, .8),
  metal: std(0xf5f5f5, .38, .09),
  paint: std(0xfbfbfb, .83),
  dark: std(0xf0f0f0, .76),
  dark2: std(0xeaeaea, .83),
  plant: std(0xf5f5f5, .86),
  water: new THREE.MeshStandardMaterial({
    color: 0xf9fbfb,
    roughness: 0.07,
    metalness: 0.0,
    transparent: true,
    opacity: 0.82,
    depthWrite: false,
  }),
};

// Emissive window panes: one shared HDR material, per-pane brightness via
// vertex colors (values may exceed 1.0 for bloom).
const emissiveBase = () =>
  new THREE.MeshBasicMaterial({
    color: 0xffffff,
    vertexColors: true,
    toneMapped: false,
    fog: false,
  });
export const MAT_WINDOW = emissiveBase();
export const MAT_WINDOW_SOFT = emissiveBase(); // used for skylights / floating panes

export const MAT_GLASS = new THREE.MeshStandardMaterial({
  color: 0xfafafa,
  roughness: 0.12,
  metalness: 0.0,
  transparent: true,
  opacity: 0.16,
  depthWrite: false,
});

// material key -> render attributes
export const MATERIAL_DEFS = {
  wall: { mat: MAT.wall, cast: true, receive: true },
  wall2: { mat: MAT.wall2, cast: true, receive: true },
  floor: { mat: MAT.floor, cast: true, receive: true },
  floor2: { mat: MAT.floor2, cast: true, receive: true },
  ceiling: { mat: MAT.ceiling, cast: true, receive: true },
  wood: { mat: MAT.wood, cast: true, receive: true },
  metal: { mat: MAT.metal, cast: true, receive: true },
  paint: { mat: MAT.paint, cast: true, receive: true },
  dark: { mat: MAT.dark, cast: true, receive: true },
  dark2: { mat: MAT.dark2, cast: true, receive: true },
  plant: { mat: MAT.plant, cast: true, receive: true },
  window: { mat: MAT_WINDOW, cast: false, receive: false },
  windowSoft: { mat: MAT_WINDOW_SOFT, cast: false, receive: false },
  glass: { mat: MAT_GLASS, cast: false, receive: false, order: 10 },
  water: { mat: MAT.water, cast: false, receive: false, order: 9 },
  lamp: { perChunk: true, cast: false, receive: false }, // MeshBasicMaterial w/ vertex colors
};

// ---------------------------------------------------------------------------
// Draw-call consolidation: many white-ish materials are merged into a few
// batches; the per-key albedo difference is baked into vertex colours instead.
// ---------------------------------------------------------------------------
export const MERGE = {
  ...Object.fromEntries(['wall','wall2','ceiling','wood','paint','dark','dark2','plant']
    .map(key => [key, ['matte', MAT[key].color.r]])),
  floor: ['floor', MAT.floor.color.r],
  floor2: ['floor', MAT.floor2.color.r],
  metal: ['metal', MAT.metal.color.r],
  window: ['window', null],
  windowSoft: ['windowSoft', null],
  glass: ['glass', null],
  water: ['water', null],
  lamp: ['lamp', null],
};

export const MAT_MERGED = {
  matte: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0.0, vertexColors: true }),
  floor: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .54, metalness: 0, vertexColors: true }),
  metal: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .38, metalness: .09, vertexColors: true }),
};

function surfaceDetail(material, family) {
  material.customProgramCacheKey = () => `school-pbr-${family}`;
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = 'varying vec3 vSchoolPosition;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\nvSchoolPosition = (modelMatrix * vec4(position,1.0)).xyz;',
    );
    shader.fragmentShader = `
      #define SCHOOL_FAMILY ${family}
      varying vec3 vSchoolPosition;
      float schoolHash(vec3 cell) {
        cell = fract(cell * .1031);
        cell += dot(cell, cell.zyx + 31.32);
        return fract((cell.x + cell.y) * cell.z);
      }
      float schoolGrain(vec3 point) {
        vec3 cell=floor(point), frac=fract(point);
        frac=frac*frac*(3.-2.*frac);
        float low=mix(mix(schoolHash(cell),schoolHash(cell+vec3(1,0,0)),frac.x),
          mix(schoolHash(cell+vec3(0,0,1)),schoolHash(cell+vec3(1,0,1)),frac.x),frac.z);
        float high=mix(mix(schoolHash(cell+vec3(0,1,0)),schoolHash(cell+vec3(1,1,0)),frac.x),
          mix(schoolHash(cell+vec3(0,1,1)),schoolHash(cell+vec3(1,1,1)),frac.x),frac.z);
        return mix(low,high,frac.y);
      }
    ` + shader.fragmentShader.replace('#include <color_fragment>', `
      #include <color_fragment>
      vec3 point = vSchoolPosition;
      float worldPixel = max(length(dFdx(point)), length(dFdy(point)));
      float detail = 1.0 - smoothstep(.015,.075,worldPixel);
      float low = schoolGrain(point * 2.4) - .5;
      float grain = (schoolGrain(point * vec3(31.,35.,29.)) - .5) * detail;
      float grout = 0.;
      #if SCHOOL_FAMILY == 1
        vec2 tile = abs(fract(point.xz / 1.20 + .5) - .5) * 1.20;
        float gap = min(tile.x,tile.y);
        float pixel = max(.002, fwidth(gap));
        grout = (1.0-smoothstep(.008-pixel*.5,.008+pixel*.5,gap)) * (1.-smoothstep(.012,.065,pixel));
      #elif SCHOOL_FAMILY == 2
        grain = (schoolGrain(point * vec3(64.,8.,64.)) - .5) * detail;
      #endif
      diffuseColor.rgb *= 1. + .019*low + .018*grain - .042*grout;
    `).replace('#include <roughnessmap_fragment>', `
      #include <roughnessmap_fragment>
      roughnessFactor = clamp(roughnessFactor + .15*low + .18*grain + .24*grout,.19,.98);
    `).replace('#include <normal_fragment_maps>', `
      #include <normal_fragment_maps>
      vec3 vx=dFdx(-vViewPosition), vy=dFdy(-vViewPosition);
      vec3 rx=cross(vy,normal), ry=cross(normal,vx);
      float det=dot(vx,rx);
      float height = grain*.00045 + low*.0008 - grout*.00055;
      if (abs(det)>1e-10) normal=normalize(abs(det)*normal-sign(det)*(dFdx(height)*rx+dFdy(height)*ry));
    `);
  };
}

surfaceDetail(MAT_MERGED.matte, 0);
surfaceDetail(MAT_MERGED.floor, 1);
surfaceDetail(MAT_MERGED.metal, 2);
// Pigmented enamel keeps a broad dielectric highlight on the metalwork.
for (const material of Object.values(MAT_MERGED)) material.shadowSide = THREE.FrontSide;

MATERIAL_DEFS.matte = { mat: MAT_MERGED.matte, cast: true, receive: true };
MATERIAL_DEFS.floor = { mat: MAT_MERGED.floor, cast: true, receive: true };
MATERIAL_DEFS.metal = { mat: MAT_MERGED.metal, cast: true, receive: true };

// ---------------------------------------------------------------------------
// cached unit geometries
// ---------------------------------------------------------------------------
// Keep the shadow's contact edge on fine profiles. Caster slope bias scales
// with the projected texel at grazing angles (rails and broad roof decks).
const schoolDepth = new THREE.MeshDepthMaterial({ depthPacking:THREE.RGBADepthPacking,
  polygonOffset:true, polygonOffsetFactor:1.65, polygonOffsetUnits:1 });
const unitBox = new THREE.BoxGeometry(1, 1, 1);
const cylCache = new Map();
function unitCyl(seg) {
  if (!cylCache.has(seg)) cylCache.set(seg, new THREE.CylinderGeometry(1, 1, 1, seg, 1, false));
  return cylCache.get(seg);
}
const sphereCache = new Map();
function unitSphere(seg) {
  if (!sphereCache.has(seg)) sphereCache.set(seg, new THREE.SphereGeometry(1, seg, Math.max(4, seg >> 1)));
  return sphereCache.get(seg);
}

const _m4 = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _v3 = new THREE.Vector3();
const _sc = new THREE.Vector3();
const _n3 = new THREE.Matrix3();
const _up = new THREE.Vector3(0, 1, 0);

// ---------------------------------------------------------------------------
// Chunk builder: accumulates transformed geometry per material, colliders,
// light fixtures and window metadata. All coordinates are world space.
// ---------------------------------------------------------------------------
export class ChunkBuilder {
  constructor(key, cx, cz, f) {
    this.key = key;
    this.cx = cx;
    this.cz = cz;
    this.f = f;
    this.ox = (cx + 0.5) * CFG.chunk;
    this.oz = (cz + 0.5) * CFG.chunk;
    this.oy = f * CFG.floorH;
    this.batches = new Map();
    this.colliders = [];
    this.lightGeometry = [];
    this.fixtures = [];
    this.windows = [];
    this.lampMaterial = null;
  }

  batch(key) {
    const merge = MERGE[key];
    const bkey = merge ? merge[0] : key;
    let b = this.batches.get(bkey);
    if (!b) {
      b = { parts: [], n: 0, indexCount: 0 };
      this.batches.set(bkey, b);
    }
    return b;
  }

  _tint(mat, color) {
    if (color) return color;
    const merge = MERGE[mat];
    if (!merge || merge[1] === null) return null;
    const v = merge[1];
    return [v, v, v];
  }

  _append(b, geo, matrix, color) {
    const count = geo.attributes.position.count;
    b.parts.push({ geo, matrix: matrix.clone(), color: color ? [...color] : null });
    b.n += count;
    b.indexCount += geo.index?.count ?? count;
  }

  // Allocate each attribute once at its final size. In particular, crossing a floor
  // during the fall no longer grows five large temporary JS arrays per material.
  _buildGeometry(batch) {
    const position = new Float32Array(batch.n*3);
    const normal = new Float32Array(position.length);
    const color = new Float32Array(position.length);
    const uv = new Float32Array(batch.n*2);
    const indices = batch.n > 65535 ? new Uint32Array(batch.indexCount) : new Uint16Array(batch.indexCount);
    let vertex = 0, index = 0;
    for (const part of batch.parts) {
      const attributes = part.geo.attributes;
      const count = attributes.position.count;
      const tint = part.color;
      _n3.getNormalMatrix(part.matrix);
      for (let i=0; i<count; i++) {
        const offset = (vertex+i)*3;
        _v3.fromArray(attributes.position.array,i*3).applyMatrix4(part.matrix).toArray(position,offset);
        _v3.fromArray(attributes.normal.array,i*3).applyMatrix3(_n3).normalize().toArray(normal,offset);
        color[offset] = tint?.[0] ?? 1;
        color[offset+1] = tint?.[1] ?? 1;
        color[offset+2] = tint?.[2] ?? 1;
      }
      if (attributes.uv) uv.set(attributes.uv.array,vertex*2);
      const source = part.geo.index;
      const length = source?.count ?? count;
      for (let i=0; i<length; i++) indices[index++] = vertex + (source ? source.array[i] : i);
      vertex += count;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position',new THREE.BufferAttribute(position,3));
    geometry.setAttribute('normal',new THREE.BufferAttribute(normal,3));
    geometry.setAttribute('uv',new THREE.BufferAttribute(uv,2));
    geometry.setAttribute('color',new THREE.BufferAttribute(color,3));
    geometry.setIndex(new THREE.BufferAttribute(indices,1));
    geometry.computeBoundingSphere();
    return geometry;
  }

  _matrix(x, y, z, sx, sy, sz, yaw = 0) {
    _q.setFromAxisAngle(_up, yaw);
    _sc.set(sx, sy, sz);
    return _m4.compose(_v3.set(x, y, z), _q, _sc);
  }

  /** Box (world coords). opts: {yaw, color, solid, walk, cast} */
  bx(mat, w, h, d, x, y, z, o = {}) {
    if (w <= 0 || h <= 0 || d <= 0) return this;
    const b = this.batch(mat);
    const m = this._matrix(x, y, z, w, h, d, o.yaw || 0);
    this._append(b, unitBox, m, this._tint(mat, o.color));
    if (mat !== 'glass' && mat !== 'water') {
      const emission = mat === 'lamp' ? 1 : mat === 'window' || mat === 'windowSoft' ? 2 : 0;
      this.lightGeometry.push([x, y, z, w / 2, h / 2, d / 2, o.yaw || 0, emission]);
    }
    if (o.solid) this.collider(x, y, z, w, h, d, o.yaw || 0, true, false);
    if (o.walk) this.collider(x, y, z, w, h, d, o.yaw || 0, false, true);
    return this;
  }

  /** Box positioned by bottom-center rather than center */
  bxBottom(mat, w, h, d, x, yBottom, z, o = {}) {
    return this.bx(mat, w, h, d, x, yBottom + h / 2, z, o);
  }

  cyl(mat, r, h, x, y, z, o = {}) {
    if (r <= 0 || h <= 0) return this;
    const seg = o.seg || 8;
    const geo = unitCyl(seg);
    let m;
    if (o.axis === 'x') {
      _q.setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2);
      _sc.set(r, h, r);
      m = _m4.compose(_v3.set(x, y, z), _q, _sc);
    } else if (o.axis === 'z') {
      _q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);
      _sc.set(r, h, r);
      m = _m4.compose(_v3.set(x, y, z), _q, _sc);
    } else {
      m = this._matrix(x, y, z, r, h, r, o.yaw || 0);
    }
    const b = this.batch(mat);
    this._append(b, geo, m, this._tint(mat, o.color));
    if (o.solid) this.collider(x, y, z, r * 2, h, r * 2, 0, true, false);
    return this;
  }

  cylBetween(mat, r, p0, p1, o = {}) {
    const a = new THREE.Vector3().fromArray(p0);
    const bnp = new THREE.Vector3().fromArray(p1);
    const len = a.distanceTo(bnp);
    if (len < 1e-4) return this;
    const mid = a.clone().add(bnp).multiplyScalar(0.5);
    const dir = bnp.clone().sub(a).normalize();
    _q.setFromUnitVectors(_up, dir);
    _sc.set(r, len, r);
    const m = _m4.compose(mid, _q, _sc);
    const bb = this.batch(mat);
    this._append(bb, unitCyl(o.seg || 8), m, this._tint(mat, o.color));
    return this;
  }

  sphere(mat, r, x, y, z, o = {}) {
    const geo = unitSphere(o.seg || 10);
    const m = this._matrix(x, y, z, r, r, r, 0);
    this._append(this.batch(mat), geo, m, this._tint(mat, o.color));
    return this;
  }

  /** Append an arbitrary THREE.BufferGeometry with a Matrix4 */
  geo(mat, geometry, matrix, color) {
    this._append(this.batch(mat), geometry, matrix, this._tint(mat, color));
    return this;
  }

  collider(x, y, z, w, h, d, yaw = 0, solid = true, walk = false) {
    // yaw only supports 0/90 for collider simplicity, otherwise use enlarged AABB
    let hw = w / 2, hd = d / 2;
    if (Math.abs(Math.sin(yaw)) > 0.5) { const t = hw; hw = hd; hd = t; }
    const c = {
      minX: x - hw, maxX: x + hw,
      minY: y - h / 2, maxY: y + h / 2,
      minZ: z - hd, maxZ: z + hd,
      solid, walk,
    };
    this.colliders.push(c);
    return c;
  }

  /** A ceiling/wall light fixture. Geometry is added by caller via lamp material.
   *
   * 顶点归属不再用"游标区间"（游标会被两次 fixture 之间新增的装饰发光污染，
   * 历史 bug：楼梯/中庭的灯条亮度被算到别的 fixture 头上）。这里只记录"是否真有
   * 发光几何"（metadata-only 的灯池 fixture 仍然要参与 PointLight 池），真正的
   * 顶点归属在 finalize() 里按**空间最近 fixture**算成 rec.lampVertexOwner。 */
  fixture(f) {
    f.chunk = this.key;
    const count = this.lampVertexCount();
    // 自上次注册 fixture 以来没有新增发光几何 → 纯 metadata（灯池用，不占顶点）
    f.ghost = count <= (this._lampMark || 0);
    f.hasGeometry = !f.ghost;
    this._lampMark = count;
    this.fixtures.push(f);
    return f;
  }

  /** 当前 lamp batch 已有顶点数（fixture helper 加几何前取游标 / 判断 ghost 用） */
  lampVertexCount() {
    const merge = MERGE.lamp;
    const b = this.batches.get(merge ? merge[0] : 'lamp');
    return b ? b.n : 0;
  }

  /**
   * 顶点归属（空间最近 fixture）：每个 lamp 顶点找最近的、真有几何的 fixture；
   * 距离超过 `len/2 + 1.2` 就判为"装饰发光"（owner = -1，只听 chunk 级装饰亮度）。
   * 这样灯管/面板/吊灯的顶点永远跟自己的灯走，不会因为注册顺序被邻居"偷走"。
   */
  _lampOwners(positions) {
    const nV = positions.length / 3;
    const owner = new Int16Array(nV).fill(-1);
    const cand = [];
    for (let i = 0; i < this.fixtures.length; i++) {
      const fx = this.fixtures[i];
      if (!fx.hasGeometry) continue;
      const len = Number.isFinite(fx.len) && fx.len > 0 ? fx.len : 1;
      const r = len / 2 + 1.2;
      cand.push({ i, x: fx.x, y: fx.y, z: fx.z, r2: r * r });
    }
    if (!cand.length) return owner;
    for (let v = 0; v < nV; v++) {
      const x = positions[v * 3], y = positions[v * 3 + 1], z = positions[v * 3 + 2];
      let best = -1, bestD = Infinity;
      for (let c = 0; c < cand.length; c++) {
        const cc = cand[c];
        const dx = x - cc.x, dy = y - cc.y, dz = z - cc.z;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < bestD && d2 <= cc.r2) { bestD = d2; best = cc.i; }
      }
      owner[v] = best;
    }
    return owner;
  }

  window(w) {
    w.chunk = this.key;
    this.windows.push(w);
    return w;
  }

  finalize() {
    const group = new THREE.Group();
    group.name = 'chunk_' + this.key;
    const meshes = [];
    let hasLamp = false;
    for (const [key, b] of this.batches) {
      if (b.n === 0) continue;
      const geo = this._buildGeometry(b);
      const def = MATERIAL_DEFS[key];
      let material = def.mat;
      if (def.perChunk) {
        material = this.lampMaterial = new THREE.MeshBasicMaterial({
          color: 0xffffff,
          vertexColors: true,
          toneMapped: false,
          fog: false,
        });
        hasLamp = true;
      }
      const mesh = new THREE.Mesh(geo, material);
      mesh.castShadow = !!def.cast;
      if (mesh.castShadow) mesh.customDepthMaterial = schoolDepth;
      mesh.receiveShadow = !!def.receive;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      if (def.order) mesh.renderOrder = def.order;
      mesh.userData.matKey = key;
      if (def.perChunk) {
        // 逐灯模式：保留顶点色基准，lampRig 每帧写 color = base × glow。
        // 归属用空间最近 fixture（见 _lampOwners），lampRig 只认这个映射。
        this.lampColorAttr = geo.getAttribute('color');
        this.lampColorBase = new Float32Array(this.lampColorAttr.array);
        this.lampVertexCountN = this.lampColorAttr.count;
        this.lampVertexOwner = this._lampOwners(geo.attributes.position.array);
        this.lampDecorCount = 0;
        for (let i = 0; i < this.lampVertexOwner.length; i++) if (this.lampVertexOwner[i] < 0) this.lampDecorCount++;
        // 每盏 fixture 实际拥有的顶点数（调试/门禁用；ghost fixture = 0）
        for (const fx of this.fixtures) fx.ownedVerts = 0;
        for (let i = 0; i < this.lampVertexOwner.length; i++) {
          const o = this.lampVertexOwner[i];
          if (o >= 0) this.fixtures[o].ownedVerts++;
        }
      }
      group.add(mesh);
      meshes.push(mesh);
    }
    group.updateMatrixWorld(true);
    return {
      group, meshes, colliders: this.colliders, lightGeometry: this.lightGeometry, fixtures: this.fixtures, windows: this.windows,
      hasLamp, lampMaterial: this.lampMaterial,
      lampColorAttr: this.lampColorAttr || null,
      lampColorBase: this.lampColorBase || null,
      lampVertexCount: this.lampVertexCountN || 0,
      lampVertexOwner: this.lampVertexOwner || null,
      lampDecorCount: this.lampDecorCount || 0,
    };
  }
}

// ===========================================================================
//  Building helpers (all in world space)
// ===========================================================================

/**
 * 墙体的垂直搭接量（米）。>0 时 wallRun 生成的墙条上下各多伸 overlap 米，
 * 让墙顶/墙底埋进楼板，消除"墙底=地板顶 / 墙顶=楼板底"的共面 z-fighting。
 * 默认 0 = 旧行为；A1 复测时用 __TEST.world.setCoplanarFix(true) 现场切换。
 */
let WALL_OVERLAP = 0;
export function setWallOverlap(v) { WALL_OVERLAP = Math.max(0, Number(v) || 0); }
export function getWallOverlap() { return WALL_OVERLAP; }

/**
 * A wall run with rectangular openings cut out (doors / windows / portals).
 * axis 'x': wall plane at z = fixed, spans x from..to.
 * axis 'z': wall plane at x = fixed, spans z from..to.
 * openings: [{from,to, bottom, top}] in run coordinates (absolute).
 * Keeps everything sealed: fills the strips around openings.
 *
 * 洞口按 **并集** 处理（A3）：旧实现假设 openings 互不相交，遇到"窗带 + 门洞"
 * 重叠时（如 avenue 的北立面）会把窗台板横在门洞两翼，形成穿模/挡路。现在把
 * 洞口 x 区间切成基本段，每段按覆盖它的洞口 y 并集取补集填墙，任意重叠都正确。
 */
export function wallRun(ctx, o) {
  const { axis, fixed, from, to, y0, y1, thickness = CFG.wall, mat = 'wall' } = o;
  const u0 = Math.min(from, to), u1 = Math.max(from, to);
  const zPlane = fixed;
  const place = (a, b0, bb, tt) => {
    // 搭接：墙底往下、墙顶往上各埋 WALL_OVERLAP，避免与地板/楼板共面
    const b = bb - WALL_OVERLAP, t = tt + WALL_OVERLAP;
    const uc = (a + b0) / 2, len = b0 - a, h = t - b;
    if (len <= 0.001 || h <= 0.001) return;
    if (axis === 'x') ctx.bx(mat, len, h, thickness, uc, (b + t) / 2, zPlane, { solid: true });
    else ctx.bx(mat, thickness, h, len, zPlane, (b + t) / 2, uc, { solid: true });
  };
  // 规范化洞口（裁剪到墙范围、过滤空集）
  const rects = [];
  for (const op of (o.openings || [])) {
    const a = Math.max(u0, Math.min(op.from, op.to));
    const b = Math.min(u1, Math.max(op.from, op.to));
    const ob = Math.max(y0, op.bottom ?? y0);
    const ot = Math.min(y1, op.top ?? y1);
    if (b - a > 0.001 && ot - ob > 0.001) rects.push({ a, b, ob, ot });
  }
  if (!rects.length) { place(u0, u1, y0, y1); return ctx; }
  // x 方向切成基本段
  const xs = [u0, u1];
  for (const r of rects) { xs.push(r.a, r.b); }
  xs.sort((p, q) => p - q);
  const uniq = [];
  for (const x of xs) if (!uniq.length || Math.abs(x - uniq[uniq.length - 1]) > 1e-4) uniq.push(x);
  for (let i = 0; i < uniq.length - 1; i++) {
    const xa = uniq[i], xb = uniq[i + 1];
    if (xb - xa <= 0.001) continue;
    const mid = (xa + xb) / 2;
    // 覆盖本段的洞口 y 区间取并集
    const iv = [];
    for (const r of rects) if (r.a < mid && r.b > mid) iv.push([r.ob, r.ot]);
    iv.sort((p, q) => p[0] - q[0]);
    const merged = [];
    for (const [s, e] of iv) {
      if (!merged.length || s > merged[merged.length - 1][1] + 1e-4) merged.push([s, e]);
      else merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], e);
    }
    // 填洞口并集的补集
    let cursor = y0;
    for (const [s, e] of merged) {
      if (s - cursor > 0.001) place(xa, xb, cursor, s);
      cursor = Math.max(cursor, e);
    }
    if (y1 - cursor > 0.001) place(xa, xb, cursor, y1);
  }
  return ctx;
}

/**
 * Window band on a wall opening (already built hole via wallRun).
 * Orientation: axis 'x' means the band runs along X, normal points along +/-Z.
 */
export function windowBank(ctx, o) {
  const {
    axis, fixed, from, to, bottom, top,
    normal = 1, cols = 0, rows = 2,
    frameMat = 'metal', bright = 1.0, tint = 1.0,
    depth = 0.22, sill = true, blind = 0, glass = true,
    frameW = 0.09,
  } = o;
  const runLen = Math.abs(to - from);
  const c0 = Math.min(from, to);
  const H = top - bottom;
  const n = cols || Math.max(1, Math.round(runLen / 1.45));
  const gapW = runLen / n;
  const pt = (u, v, w) => (axis === 'x'
    ? [u, v, fixed + w * normal]
    : [fixed + w * normal, v, u]);
  const bxr = (mat, su, sv, sw, u, v, w) => {
    const p = pt(u, v, w);
    if (axis === 'x') ctx.bx(mat, su, sv, sw, p[0], p[1], p[2], { solid: false });
    else ctx.bx(mat, sw, sv, su, p[0], p[1], p[2], { solid: false });
  };
  // outer frame
  const fd = depth;
  bxr(frameMat, runLen, frameW, fd, c0 + runLen / 2, bottom + frameW / 2, 0);
  bxr(frameMat, runLen, frameW, fd, c0 + runLen / 2, top - frameW / 2, 0);
  bxr(frameMat, frameW, H, fd, c0 + frameW / 2, bottom + H / 2, 0);
  bxr(frameMat, frameW, H, fd, c0 + runLen - frameW / 2, bottom + H / 2, 0);
  // vertical mullions
  for (let i = 1; i < n; i++) {
    bxr(frameMat, 0.07, H - frameW * 2, fd, c0 + gapW * i, bottom + H / 2, 0);
  }
  // horizontal mullions
  for (let r = 1; r < rows; r++) {
    bxr(frameMat, runLen - frameW * 2, 0.06, fd, c0 + runLen / 2, bottom + (H / rows) * r, 0);
  }
  // One thumb catch per operable bank; leave the other panes quiet.
  if (n > 1 && H > 1.1) {
    const u = c0 + gapW, y = bottom + H*.40;
    bxr('paint', .044,.104,.026, u,y,fd*.5+.012);
    bxr('metal', .115,.024,.033, u+.044,y+.023,fd*.5+.039);
  }
  if (sill) {
    const p = pt(c0 + runLen / 2, bottom - 0.045, 0.16);
    if (axis === 'x') ctx.bx('paint', runLen, 0.09, 0.2, p[0], p[1], p[2], { solid: false });
    else ctx.bx('paint', 0.2, 0.09, runLen, p[0], p[1], p[2], { solid: false });
  }
  // glowing panes per cell, each with its own brightness (vertex color)
  const paneW = gapW - frameW * 1.2;
  const paneH = H / rows - frameW * 1.2;
  for (let i = 0; i < n; i++) {
    for (let r = 0; r < rows; r++) {
      const u = c0 + gapW * (i + 0.5);
      const v = bottom + (H / rows) * (r + 0.5);
      const flick = 0.86 + 0.28 * fract(Math.sin(i * 12.9898 + r * 78.233 + ctx.cx * 3.1 + ctx.cz * 5.7) * 43758.5453);
      const b = bright * (1 + (flick - 1) * .52) * tint;
      const p = pt(u, v, -depth * .18);
      if (axis === 'x') {
        ctx.bx('window', paneW, paneH, 0.012, p[0], p[1], p[2], { color: [b, b, b] });
      } else {
        ctx.bx('window', 0.012, paneH, paneW, p[0], p[1], p[2], { color: [b, b, b] });
      }
      if (glass) {
        // very subtle interior reflection sheen
        if (blind <= 0) {
          // nothing: glowing pane replaces exterior
        }
      }
      // blinds partially covering
      if (blind > 0) {
        const cover = Math.min(1, blind);
        const bh = paneH * cover;
        // Blades sit room-side of the luminous pane on either facade.
        const slats = Math.max(2, Math.round(bh / 0.14));
        for (let s = 0; s < slats; s++) {
          const sy = v + paneH / 2 - bh + (s + 0.5) * (bh / slats);
          const pp = pt(u, sy, depth * .12);
          if (axis === 'x') ctx.bx('paint', paneW, bh / slats * 0.78, 0.03, pp[0], pp[1], pp[2]);
          else ctx.bx('paint', 0.03, bh / slats * 0.78, paneW, pp[0], pp[1], pp[2]);
        }
      }
    }
  }
  // make the window band solid so the player cannot walk through it
  if (axis === 'x') ctx.collider(c0 + runLen / 2, (bottom + top) / 2, fixed, runLen, H, 0.16, 0, true, false);
  else ctx.collider(fixed, (bottom + top) / 2, c0 + runLen / 2, 0.16, H, runLen, 0, true, false);
  ctx.window({
    axis,
    pos: new THREE.Vector3(...pt(c0 + runLen / 2, (bottom + top) / 2, 0.3)),
    normal: axis === 'x' ? new THREE.Vector3(0, 0, normal) : new THREE.Vector3(normal, 0, 0),
    width: runLen,
    height: H,
    brightness: bright,
  });
  return ctx;
}

/** white modeled wood-slat ceiling (ref: corridor) + dark backing */
export function slatCeiling(ctx, o) {
  const { x0, x1, z0, z1, y, along = 'x', pitch = 0.3, slatW = 0.11, slatD = 0.16, mat = 'wood', gapMat = 'dark2' } = o;
  const w = x1 - x0, d = z1 - z0;
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  // thin dark backing just above the slats so the gaps read as shadow
  ctx.bx(gapMat, w, 0.02, d, cx, y + 0.015, cz, { solid: false });
  if (along === 'x') {
    const n = Math.floor(d / pitch);
    for (let i = 0; i < n; i++) {
      const z = z0 + (i + 0.5) * (d / n);
      ctx.bx(mat, w, 0.13, slatD, cx, y - 0.055, z, { solid: false });
    }
  } else {
    const n = Math.floor(w / pitch);
    for (let i = 0; i < n; i++) {
      const x = x0 + (i + 0.5) * (w / n);
      ctx.bx(mat, slatW + 0.05, 0.13, d, x, y - 0.055, cz, { solid: false });
    }
  }
  return ctx;
}

/** fluorescent tube fixture recessed in ceiling (or w/ drop stems) */
export function tubeLight(ctx, o) {
  const { x, y, z, yaw = 0, len = 1.25, drop = 0, cool = 1 } = o;
  const cy = y - 0.02 - drop;
  // housing
  ctx.bx('metal', len + 0.14, 0.075, 0.2, x, cy - 0.02, z, { yaw, solid: false });
  // Opal tube with close-fitting ceramic sockets.
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const tubeY = cy - .069;
  const end = t => [x + t*c, tubeY, z - t*s];
  ctx.cylBetween('lamp', .031, end(-len/2), end(len/2), { seg:12, color:[cool,cool,cool] });
  // Preserve the linear emitter in the box-based bounce representation.
  ctx.lightGeometry?.push([x,tubeY,z,len/2,.031,.031,yaw,1]);
  for (const t of [-1,1]) {
    ctx.cylBetween('paint', .039, end(t*(len/2-.008)), end(t*(len/2+.045)), { seg:12 });
  }
  if (drop > 0) {
    for (const t of [-1, 1]) {
      const hx = x + c * (len * 0.32) * t;
      const hz = z - s * (len * 0.32) * t;
      ctx.cyl('metal', 0.014, drop, hx, y - drop / 2, hz, { seg: 6 });
    }
  }
  ctx.fixture({ x, y: cy - 0.1, z, len, kind: 'tube', yaw });
  return ctx;
}

/** recessed flat LED panel */
export function ledPanel(ctx, o) {
  const { x, y, z, w = 1.15, d = 0.6, yaw = 0, b = 1.0 } = o;
  ctx.bx('metal', w + 0.08, 0.055, d + 0.08, x, y - 0.03, z, { yaw, solid: false });
  ctx.bx('lamp', w, 0.03, d, x, y - 0.062, z, { yaw, color: [b, b, b] });
  ctx.fixture({ x, y: y - 0.12, z, len: w, kind: 'panel', yaw });
  return ctx;
}

/** doorway (frame + optional door leaf). axis like wallRun. */
export function doorFrame(ctx, o) {
  const { axis, fixed, u, width = CFG.doorW, height = CFG.doorH, y0, thickness = CFG.wall, open = 0, leaf = true } = o;
  const c = Math.cos(Math.PI / 2), s = Math.sin(Math.PI / 2);
  const bxr = (mat, su, sv, sw, uu, vv, ww, opts = {}) => {
    if (axis === 'x') ctx.bx(mat, su, sv, sw, uu, vv, fixed + ww, opts);
    else ctx.bx(mat, sw, sv, su, fixed + ww, vv, uu, opts);
  };
  bxr('metal', 0.07, height, thickness + 0.03, u - width / 2, y0 + height / 2, 0);
  bxr('metal', 0.07, height, thickness + 0.03, u + width / 2, y0 + height / 2, 0);
  bxr('metal', width, 0.07, thickness + 0.03, u, y0 + height - 0.035, 0);
  if (leaf) {
    // door leaf, rotated open by `open` radians around hinge
    const hinge = u - width / 2;
    const leafW = width - 0.06;
    const ang = open * Math.PI / 2;
    const dirU = Math.cos(ang), dirW = Math.sin(ang);
    const cxU = hinge + (dirU * leafW) / 2;
    const cw = (dirW * leafW) / 2;
    const lum = u + (leafW / 2) * (open > 0 ? 1 : 0); // for collider approximation
    const px = axis === 'x' ? cxU : fixed + cw;
    const pz = axis === 'x' ? fixed + cw : cxU;
    const sw = axis === 'x' ? leafW : 0.055;
    const sd = axis === 'x' ? 0.055 : leafW;
    ctx.bx('paint', sw, height - 0.1, sd, px, y0 + (height - 0.1) / 2, pz, {
      solid: open < 0.15,
      yaw: 0,
    });
    // brass-ish (white) handle
    const hx = axis === 'x' ? cxU + (open > 0.1 ? 0 : width * 0.3) : fixed + cw + 0.06;
    const hz = axis === 'x' ? fixed + cw + 0.06 : cxU + (open > 0.1 ? 0 : width * 0.3);
    ctx.cyl('metal', 0.022, 0.14, hx, y0 + 1.02, hz, { axis: axis === 'x' ? 'x' : 'z', seg: 6 });
    // small vision panel
    if (open < 0.5) {
      const gy = y0 + height * 0.62;
      const gW = width * 0.34;
      const gH = height * 0.3;
      const p = axis === 'x' ? [cxU, gy, fixed + cw] : [fixed + cw, gy, cxU];
      ctx.bx('glass', axis === 'x' ? gW : 0.012, gH, axis === 'x' ? 0.012 : gW, p[0], p[1], p[2]);
      const f = 0.05;
      const pm = axis === 'x'
        ? [cxU, gy, fixed + cw]
        : [fixed + cw, gy, cxU];
      ctx.bx('metal', axis === 'x' ? gW + 0.06 : 0.02, 0.03, axis === 'x' ? 0.02 : gW + 0.06, pm[0], pm[1] + gH / 2, pm[2]);
      ctx.bx('metal', axis === 'x' ? gW + 0.06 : 0.02, 0.03, axis === 'x' ? 0.02 : gW + 0.06, pm[0], pm[1] - gH / 2, pm[2]);
    }
  } else {
    // open portal: no collider needed, wallRun already has hole
  }
  return ctx;
}

/** simple metal railing along a straight run */
export function railing(ctx, o) {
  const { x0, z0, x1, z1, y, h = 1.06, mat = 'metal', solid = true } = o;
  const len = Math.hypot(x1 - x0, z1 - z0);
  if (len < 0.2) return ctx;
  const n = Math.max(1, Math.round(len / 1.4));
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    ctx.cyl(mat, 0.025, h, THREE.MathUtils.lerp(x0, x1, t), y + h / 2, THREE.MathUtils.lerp(z0, z1, t), { seg: 6 });
  }
  ctx.cylBetween(mat, 0.03, [x0, y + h, z0], [x1, y + h, z1], { seg: 6 });
  ctx.cylBetween(mat, 0.018, [x0, y + h * 0.55, z0], [x1, y + h * 0.55, z1], { seg: 5 });
  if (solid) {
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    const alongX = Math.abs(x1 - x0) > Math.abs(z1 - z0);
    ctx.collider(cx, y + h / 2, cz, alongX ? len : 0.12, h, alongX ? 0.12 : len, 0, true, false);
  }
  return ctx;
}

/** straight stair flight. Runs up along +X or -X (dir=1/-1) or Z via axis. */
export function stairFlight(ctx, o) {
  const { x0, z0, y0, rise, run, steps, width, dir = 1, axis = 'x', mat = 'floor2', riserMat = 'wall', railMat = 'metal', rails = true, railSide = 1 } = o;
  for (let i = 0; i < steps; i++) {
    const top = y0 + (i + 1) * rise;
    const cx = dir > 0 ? x0 + (i + 0.5) * run : x0 - (i + 0.5) * run;
    const cz = axis === 'x' ? z0 : z0 + dir * (i + 0.5) * run;
    const sx = axis === 'x' ? run : width;
    const sz = axis === 'x' ? width : run;
    const px = axis === 'x' ? cx : x0;
    const pz = axis === 'x' ? z0 : cz;
    // tread + riser
    ctx.bx(mat, sx, 0.07, sz, px, top - 0.035, pz, { walk: true });
    ctx.bx(riserMat, axis === 'x' ? 0.05 : width, rise, axis === 'x' ? width : 0.05,
      axis === 'x' ? x0 + dir * i * run : x0, y0 + i * rise + rise / 2, axis === 'x' ? z0 : z0 + dir * i * run);
  }
  // railing along one side, sloped
  if (rails) {
    const y1 = y0 + steps * rise;
    const sideOff = (width / 2 - 0.07) * railSide;
    if (axis === 'x') {
      const xa = x0, xb = x0 + dir * steps * run;
      const za = z0 + sideOff;
      const n = Math.max(2, Math.round(steps * run / 1.6));
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        const px = THREE.MathUtils.lerp(xa, xb, t);
        const py = THREE.MathUtils.lerp(y0, y1, t);
        ctx.cyl(railMat, 0.022, 1.02, px, py + 0.51, za, { seg: 6 });
      }
      ctx.cylBetween(railMat, 0.028, [xa, y0 + 1.0, za], [xb, y1 + 1.0, za], { seg: 6 });
      ctx.cylBetween(railMat, 0.018, [xa, y0 + 0.55, za], [xb, y1 + 0.55, za], { seg: 5 });
    } else {
      const za = z0, zb = z0 + dir * steps * run;
      const xa = x0 + sideOff;
      const n = Math.max(2, Math.round(steps * run / 1.6));
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        const pz = THREE.MathUtils.lerp(za, zb, t);
        const py = THREE.MathUtils.lerp(y0, y1, t);
        ctx.cyl(railMat, 0.022, 1.02, xa, py + 0.51, pz, { seg: 6 });
      }
      ctx.cylBetween(railMat, 0.028, [xa, y0 + 1.0, za], [xa, y1 + 1.0, zb], { seg: 6 });
      ctx.cylBetween(railMat, 0.018, [xa, y0 + 0.55, za], [xa, y1 + 0.55, zb], { seg: 5 });
    }
    // solid collider along the open side so the player cannot fall off the flight
    const cy = (y0 + y1) / 2 + 0.5;
    if (axis === 'x') ctx.collider((x0 + x0 + dir * steps * run) / 2, cy, z0 + sideOff, steps * run * Math.SQRT2, steps * rise + 1.2, 0.1, 0, true, false);
    else ctx.collider(x0 + sideOff, cy, (z0 + z0 + dir * steps * run) / 2, 0.1, steps * rise + 1.2, steps * run * Math.SQRT2, 0, true, false);
  }
  return ctx;
}

/** skylight: emissive ceiling panel with heavy frame */
export function skylight(ctx, o) {
  const { x, y, z, w = 3, d = 1.6, yaw = 0, b = 1.35, cols = 3 } = o;
  ctx.bx('metal', w + 0.12, 0.1, d + 0.12, x, y - 0.04, z, { yaw });
  for (let i = 1; i < cols; i++) {
    const t = i / cols - 0.5;
    const c = Math.cos(yaw), s = Math.sin(yaw);
    ctx.bx('metal', 0.07, 0.08, d, x + c * w * t, y - 0.08, z - s * w * t, { yaw });
  }
  ctx.bx('windowSoft', w, 0.03, d, x, y - 0.1, z, { yaw, color: [b, b, b] });
  return ctx;
}

// ---------------------------------------------------------------------------
// misc helpers
// ---------------------------------------------------------------------------
export function fract(x) { return x - Math.floor(x); }

export function hash2(x, y) {
  let h = (x | 0) * 374761393 + (y | 0) * 668265263;
  h = (h ^ (h >>> 13)) * 1274126177;
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967296;
}

export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function rngFor(cx, cz, f, salt = 0) {
  return mulberry32((cx * 73856093) ^ (cz * 19349663) ^ (f * 83492791) ^ (salt * 2654435761));
}

/** simple blank wall plaque / picture frame (no text) */
export function plaque(ctx, o) {
  const { x, y, z, w = 0.9, h = 0.6, depth = 0.045, axis = 'x', mat = 'paint' } = o;
  const su = axis === 'x' ? w : depth;
  const sw = axis === 'x' ? depth : w;
  ctx.bx(mat, su, h, sw, x, y, z);
  // inner panel slightly recessed
  ctx.bx('wall2', axis === 'x' ? w * 0.82 : 0.01, h * 0.8, axis === 'x' ? 0.01 : w * 0.82,
    axis === 'x' ? x : x + 0.02, y, axis === 'x' ? z + 0.02 : z);
  return ctx;
}

/** Analog dial with a spun bezel and hands mounted on one spindle. */
const bezel = turned([[.90,-.09],[1,-.08],[1.025,-.042],[1.025,.065],[1.006,.09],[.949,.09],[.935,.052]],40);
export function clock(ctx, o) {
  const { x,y,z,r=.32,axis='x',normal=1 } = o;
  const alongX = axis === 'x';
  const point = (u,v,d) => alongX ? [x+normal*u,y+v,z+normal*d] : [x+normal*d,y+v,z-normal*u];
  const yaw = alongX ? (normal>0 ? 0 : Math.PI) : normal*Math.PI/2;
  placeProfile(ctx,'metal',bezel,x,y,z,{yaw,pitch:Math.PI/2,sx:r,sy:r,sz:r});
  const bar = (u,v,d,angle,length,width,mat) => {
    const p = point(u,v,d);
    placeProfile(ctx,mat,unitBox,...p,{yaw,roll:-angle,sx:width,sy:length,sz:.006});
  };
  const depth = r*.052;
  ctx.cyl('paint',r*.95,.012,...point(0,0,depth-.006),{axis:alongX?'z':'x',seg:40});
  for (let i = 0; i < 12; i++) {
    const a = i * Math.PI / 6;
    const major = i % 3 === 0;
    bar(Math.sin(a)*r*.81, Math.cos(a)*r*.81, depth+.004, a, r*(major ? .13 : .071), major ? .012 : .007, 'dark2');
  }
  for (const [a,len,d] of [[-.92,.43,.011],[1.18,.67,.02]]) {
    bar(Math.sin(a)*r*len/2,Math.cos(a)*r*len/2,depth+d,a,r*len,.014,'metal');
  }
  ctx.cyl('metal',.017,.013,...point(0,0,depth+.026),{axis:alongX?'z':'x',seg:14});
  return ctx;
}

/** dome security camera on ceiling/wall */
export function domeCamera(ctx, o) {
  const { x, y, z, yaw = 0 } = o;
  ctx.cyl('paint', 0.09, 0.06, x, y - 0.02, z, { seg: 12 });
  ctx.sphere('dark', 0.075, x, y - 0.07, z, { seg: 12 });
  ctx.bx('paint', 0.2, 0.06, 0.2, x, y + 0.02, z, { yaw });
  return ctx;
}

/** wall mounted speaker */
export function speaker(ctx, o) {
  const { x, y, z, axis = 'x', normal = 1 } = o;
  if (axis === 'x') {
    ctx.bx('paint', 0.42, 0.3, 0.24, x, y, z + normal * 0.14);
    ctx.bx('dark', 0.3, 0.2, 0.02, x, y, z + normal * 0.27);
  } else {
    ctx.bx('paint', 0.24, 0.3, 0.42, x + normal * 0.14, y, z);
    ctx.bx('dark', 0.02, 0.2, 0.3, x + normal * 0.27, y, z);
  }
  return ctx;
}

const extinguisher = turned([[0,0],[.064,0],[.077,.021],[.077,.273],
  [.071,.301],[.041,.322],[.02,.328],[.02,.351],[0,.351]],20);

export function fireCabinet(ctx, o) {
  const { x,y,z,axis='x',normal=1 } = o;
  const acrossX = axis === 'x';
  const point = (u,v,d) => acrossX ? [x+normal*u,y+v,z+normal*d] : [x+normal*d,y+v,z-normal*u];
  const box = (mat,w,h,d,u,v,off) => ctx.bx(mat,acrossX?w:d,h,acrossX?d:w,...point(u,v,off));
  box('wall2',.34,.62,.018,0,0,.012);
  for (const s of [-1,1]) {
    box('paint',.023,.62,.15,s*.159,0,.088);
    box('paint',.294,.024,.15,0,s*.298,.088);
  }
  placeProfile(ctx,'paint',extinguisher,...point(-.026,-.251,.078));
  box('metal',.086,.018,.023,-.004,.109,.078);
  box('glass',.294,.568,.007,0,0,.152);
  box('metal',.018,.075,.023,.127,-.043,.162);
  return ctx;
}

const binShell = turned([[0,0],[.80,0],[.86,.027],[.97,.90],
  [1,.92],[1,.96],[.97,.976],[.90,.976],[.87,.94],[.77,.095],[0,.095]],24);

export function bin(ctx, o) {
  const { x,y,z,r=.19,h=.55,mat='paint' } = o;
  placeProfile(ctx,mat,binShell,x,y,z,{sx:r,sy:h,sz:r});
  return ctx;
}

/** ceiling axial vent */
export function vent(ctx, o) {
  const { x, y, z, w = 0.6, d = 0.6 } = o;
  ctx.bx('metal',w,.035,d,x,y-.018,z);
  // Three concentric diffuser vanes step down toward the centre.
  for (const size of [.83,.59,.35]) {
    const dy = y-.035-(1-size)*.043;
    const lip = Math.min(w,d)*.068;
    for (const sign of [-1,1]) {
      ctx.bx('paint', w*size,.022,lip,x,dy,z+sign*(d*size-lip)/2);
      ctx.bx('paint', lip,.022,d*size-2*lip,x+sign*(w*size-lip)/2,dy,z);
    }
  }
  return ctx;
}

/** exposed pipe run along a straight line */
export function pipeRun(ctx, o) {
  const { from, to, r = 0.06, mat = 'metal', seg = 8, flangeEvery = 3 } = o;
  const a = new THREE.Vector3().fromArray(from);
  const b = new THREE.Vector3().fromArray(to);
  ctx.cylBetween(mat, r, from, to, { seg });
  const len = a.distanceTo(b);
  const n = Math.max(1, Math.floor(len / flangeEvery));
  for (let i = 1; i <= n; i++) {
    const p = a.clone().lerp(b, i / (n + 1));
    ctx.sphere(mat, r * 1.35, p.x, p.y, p.z, { seg: seg });
  }
  return ctx;
}

/** hanging cable (catenary approximated by 2 straight segments) */
export function cable(ctx, o) {
  const { from, to, sag = 0.3, r = 0.012 } = o;
  const a = new THREE.Vector3().fromArray(from);
  const b = new THREE.Vector3().fromArray(to);
  const mid = a.clone().add(b).multiplyScalar(0.5);
  mid.y -= sag;
  ctx.cylBetween('dark2', r, from, [mid.x, mid.y, mid.z], { seg: 5 });
  ctx.cylBetween('dark2', r, [mid.x, mid.y, mid.z], to, { seg: 5 });
  return ctx;
}

const potProfile = turned([[0,.02],[.165,.02],[.182,.042],[.23,.354],
  [.247,.364],[.248,.397],[.241,.411],[.219,.411],[.217,.385],[.212,.347]], 24);

export function foliage(ctx, x, y, z, scale, phase) {
  const n = 7;
  for (let i = 0; i < n; i++) {
    const yaw = phase*6.28 + i*2.4;
    const h = scale*(.53+.41*((i*.37+phase)%1));
    placeProfile(ctx,'plant',leafBlade,x+.03*scale*Math.sin(yaw),y,z+.03*scale*Math.cos(yaw),
      { yaw, sx:scale*.83, sy:h, sz:h, pitch:i%2 ? .16 : -.07 });
  }
}

export function plant(ctx, o) {
  const { x, y, z, scale = 1, rng } = o;
  const phase = rng ? rng() : hash2(x,z);
  placeProfile(ctx,'paint',potProfile,x,y,z,{ sx:scale,sy:scale,sz:scale });
  ctx.cyl('wall2',.213*scale,.02*scale,x,y+.359*scale,z,{ seg:20 });
  foliage(ctx,x,y+.362*scale,z,scale,phase);
  ctx.collider(x,y+.5*scale,z,.56*scale,scale,.56*scale,0,true,false);
  return ctx;
}

export function randomPick(rng, arr) { return arr[Math.floor(rng() * arr.length) % arr.length]; }

export function chance(rng, p) { return rng() < p; }

export function range(rng, a, b) { return a + (b - a) * rng(); }
