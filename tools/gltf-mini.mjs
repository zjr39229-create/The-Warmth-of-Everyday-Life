// gltf-mini.mjs — 最小 glTF 2.0 / GLB 解析器（零依赖，Node 24）
// 只实现资产管线真正需要的子集：
//   - GLB 容器（JSON chunk + BIN chunk）
//   - accessor / bufferView（含 byteStride、normalized、非 sparse）
//   - node 层级 → 局部 TRS / 世界矩阵
//   - skin（joints / inverseBindMatrices）
//   - mesh primitive（POSITION / NORMAL / COLOR_0 / JOINTS_0 / WEIGHTS_0 / indices）
//   - animation（name / duration / 采样率 / channel 数量）
// 明确不做：外部 .bin、Draco / meshopt 压缩、sparse accessor、morph target、EXT_*。
// 遇到不支持的东西会抛错，不静默出错。

import { readFileSync } from 'node:fs';

export const COMPONENT = {
  5120: { name: 'BYTE', size: 1, get: 'getInt8', norm: 127, arr: Int8Array },
  5121: { name: 'UNSIGNED_BYTE', size: 1, get: 'getUint8', norm: 255, arr: Uint8Array },
  5122: { name: 'SHORT', size: 2, get: 'getInt16', norm: 32767, arr: Int16Array },
  5123: { name: 'UNSIGNED_SHORT', size: 2, get: 'getUint16', norm: 65535, arr: Uint16Array },
  5125: { name: 'UNSIGNED_INT', size: 4, get: 'getUint32', norm: 1, arr: Uint32Array },
  5126: { name: 'FLOAT', size: 4, get: 'getFloat32', norm: 1, arr: Float32Array },
};

const TYPE_COUNT = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };

/* ------------------------------------------------------------------ */
/* 容器                                                                */
/* ------------------------------------------------------------------ */

export function parseGLB(buf) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const magic = dv.getUint32(0, true);
  if (magic !== 0x46546c67) throw new Error(`not a GLB (magic=${magic.toString(16)})`);
  const version = dv.getUint32(4, true);
  const total = dv.getUint32(8, true);
  if (total > buf.byteLength) throw new Error(`GLB truncated: header ${total} > file ${buf.byteLength}`);
  let off = 12;
  let json = null;
  let bin = null;
  while (off < total) {
    const len = dv.getUint32(off, true);
    const type = dv.getUint32(off + 4, true);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(data).replace(/\0+$/, ''));
    else if (type === 0x004e4942) bin = data;
    off += 8 + len + ((4 - (len % 4)) % 4) * 0; // chunks 已 4 字节对齐
    off = off + (0);
  }
  if (!json) throw new Error('GLB has no JSON chunk');
  return { json, bin, version, byteLength: total };
}

/* ------------------------------------------------------------------ */
/* 数学（列主序 mat4，与 glTF 规范一致）                                */
/* ------------------------------------------------------------------ */

export const M4 = {
  identity: () => Float64Array.from([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]),
  mul(a, b) {
    const o = new Float64Array(16);
    for (let c = 0; c < 4; c++) {
      for (let r = 0; r < 4; r++) {
        let s = 0;
        for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
        o[c * 4 + r] = s;
      }
    }
    return o;
  },
  fromTRS(t, q, s) {
    const [x, y, z, w] = q;
    const x2 = x + x, y2 = y + y, z2 = z + z;
    const xx = x * x2, xy = x * y2, xz = x * z2;
    const yy = y * y2, yz = y * z2, zz = z * z2;
    const wx = w * x2, wy = w * y2, wz = w * z2;
    const [sx, sy, sz] = s;
    return Float64Array.from([
      (1 - (yy + zz)) * sx, (xy + wz) * sx, (xz - wy) * sx, 0,
      (xy - wz) * sy, (1 - (xx + zz)) * sy, (yz + wx) * sy, 0,
      (xz + wy) * sz, (yz - wx) * sz, (1 - (xx + yy)) * sz, 0,
      t[0], t[1], t[2], 1,
    ]);
  },
  fromArray(a) {
    if (a.length === 16) return Float64Array.from(a);
    throw new Error('matrix must be 16 elements');
  },
  /** 是否仿射（最后一行为 0,0,0,1） */
  isAffine(m) {
    return Math.abs(m[3]) < 1e-12 && Math.abs(m[7]) < 1e-12 && Math.abs(m[11]) < 1e-12 && Math.abs(m[15] - 1) < 1e-12;
  },
  invert(m) {
    // 通用 4x4 求逆（列主序）
    const a = m;
    const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3];
    const a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
    const a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11];
    const a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];
    const b00 = a00 * a11 - a01 * a10, b01 = a00 * a12 - a02 * a10;
    const b02 = a00 * a13 - a03 * a10, b03 = a01 * a12 - a02 * a11;
    const b04 = a01 * a13 - a03 * a11, b05 = a02 * a13 - a03 * a12;
    const b06 = a20 * a31 - a21 * a30, b07 = a20 * a32 - a22 * a30;
    const b08 = a20 * a33 - a23 * a30, b09 = a21 * a32 - a22 * a31;
    const b10 = a21 * a33 - a23 * a31, b11 = a22 * a33 - a23 * a32;
    let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
    if (!det) return null;
    det = 1.0 / det;
    const o = new Float64Array(16);
    o[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det;
    o[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
    o[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det;
    o[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
    o[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det;
    o[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
    o[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det;
    o[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
    o[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det;
    o[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
    o[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det;
    o[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
    o[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det;
    o[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
    o[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det;
    o[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
    return o;
  },
  transformPoint(m, p) {
    const x = p[0], y = p[1], z = p[2];
    return [
      m[0] * x + m[4] * y + m[8] * z + m[12],
      m[1] * x + m[5] * y + m[9] * z + m[13],
      m[2] * x + m[6] * y + m[10] * z + m[14],
    ];
  },
  transformDir(m, v) {
    const x = v[0], y = v[1], z = v[2];
    return [
      m[0] * x + m[4] * y + m[8] * z,
      m[1] * x + m[5] * y + m[9] * z,
      m[2] * x + m[6] * y + m[10] * z,
    ];
  },
  /** 分解为 {t, q, s}，假设列主序、仿射、仅有旋转+均匀/非均匀缩放（无剪切） */
  decompose(m) {
    const t = [m[12], m[13], m[14]];
    let sx = Math.hypot(m[0], m[1], m[2]);
    let sy = Math.hypot(m[4], m[5], m[6]);
    let sz = Math.hypot(m[8], m[9], m[10]);
    if (m[0] * (m[5] * m[10] - m[6] * m[9]) - m[1] * (m[4] * m[10] - m[6] * m[8]) + m[2] * (m[4] * m[9] - m[5] * m[8]) < 0) {
      sx = -sx; sy = -sy; sz = -sz; // 负行列式：镜像，此处不支持真镜像，取绝对值
    }
    const is = 1 / (sx || 1), js = 1 / (sy || 1), ks = 1 / (sz || 1);
    const r00 = m[0] * is, r01 = m[4] * js, r02 = m[8] * ks;
    const r10 = m[1] * is, r11 = m[5] * js, r12 = m[9] * ks;
    const r20 = m[2] * is, r21 = m[6] * js, r22 = m[10] * ks;
    const tr = r00 + r11 + r22;
    let q;
    if (tr > 0) {
      const s = Math.sqrt(tr + 1) * 2;
      q = [(r21 - r12) / s, (r02 - r20) / s, (r10 - r01) / s, 0.25 * s];
    } else if (r00 > r11 && r00 > r22) {
      const s = Math.sqrt(1 + r00 - r11 - r22) * 2;
      q = [0.25 * s, (r01 + r10) / s, (r02 + r20) / s, (r21 - r12) / s];
    } else if (r11 > r22) {
      const s = Math.sqrt(1 + r11 - r00 - r22) * 2;
      q = [(r01 + r10) / s, 0.25 * s, (r12 + r21) / s, (r02 - r20) / s];
    } else {
      const s = Math.sqrt(1 + r22 - r00 - r11) * 2;
      q = [(r02 + r20) / s, (r12 + r21) / s, 0.25 * s, (r10 - r01) / s];
    }
    const l = Math.hypot(q[0], q[1], q[2], q[3]);
    q = [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
    if (q[3] < 0) q = q.map((v) => -v); // 统一半球，避免同一骨骼正负号跳动
    return { t, q, s: [sx, sy, sz] };
  },
};

export const Q4 = {
  identity: () => [0, 0, 0, 1],
  mul(a, b) {
    const [ax, ay, az, aw] = a; const [bx, by, bz, bw] = b;
    return [
      aw * bx + ax * bw + ay * bz - az * by,
      aw * by - ax * bz + ay * bw + az * bx,
      aw * bz + ax * by - ay * bx + az * bw,
      aw * bw - ax * bx - ay * by - az * bz,
    ];
  },
  conj: (a) => [-a[0], -a[1], -a[2], a[3]],
  rotateVec(q, v) {
    const [qx, qy, qz, qw] = q;
    const [vx, vy, vz] = v;
    const tx = 2 * (qy * vz - qz * vy);
    const ty = 2 * (qz * vx - qx * vz);
    const tz = 2 * (qx * vy - qy * vx);
    return [
      vx + qw * tx + (qy * tz - qz * ty),
      vy + qw * ty + (qz * tx - qx * tz),
      vz + qw * tz + (qx * ty - qy * tx),
    ];
  },
  norm(a) {
    const l = Math.hypot(a[0], a[1], a[2], a[3]) || 1;
    return [a[0] / l, a[1] / l, a[2] / l, a[3] / l];
  },
  fromMat4(m) { return M4.decompose(m).q; },
};

/** 由 p/q 重建 4x4（无缩放） */
export function trs(p, q) {
  return M4.fromTRS(p, q, [1, 1, 1]);
}


export const V3 = {
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  scale: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: (a) => Math.hypot(a[0], a[1], a[2]),
  norm(a) {
    const l = Math.hypot(a[0], a[1], a[2]);
    return l > 0 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 0];
  },
};

/* ------------------------------------------------------------------ */
/* Accessor                                                            */
/* ------------------------------------------------------------------ */

export class Gltf {
  constructor(buf) {
    const { json, bin, version, byteLength } = parseGLB(buf);
    this.json = json;
    this.bin = bin;
    this.version = version;
    this.byteLength = byteLength;
    const gl = this.json;
    if (!gl.asset) throw new Error('glTF missing asset');
    if (!String(gl.asset.version).startsWith('2.')) throw new Error(`unsupported glTF version ${gl.asset.version}`);
    for (const ext of gl.extensionsRequired || []) {
      throw new Error(`required extension not supported: ${ext}`);
    }
    this._nodeWorld = null;
  }

  static fromFile(path) {
    return new Gltf(readFileSync(path));
  }

  accessorInfo(i) {
    const a = this.json.accessors[i];
    if (!a) throw new Error(`accessor ${i} missing`);
    if (a.sparse) throw new Error(`accessor ${i}: sparse not supported`);
    const c = COMPONENT[a.componentType];
    if (!c) throw new Error(`accessor ${i}: bad componentType ${a.componentType}`);
    const nc = TYPE_COUNT[a.type];
    if (!nc) throw new Error(`accessor ${i}: bad type ${a.type}`);
    return { acc: a, comp: c, numComponents: nc };
  }

  /** 读 accessor，返回 { data: 类型化数组, numComponents, count, normalized } */
  readAccessorRaw(i) {
    const { acc, comp, numComponents } = this.accessorInfo(i);
    const count = acc.count;
    const out = new comp.arr(count * numComponents);
    if (acc.bufferView === undefined) {
      // 规范允许无 bufferView → 全零（少见，但合法）
      return { data: out, numComponents, count, normalized: !!acc.normalized, acc };
    }
    const bv = this.json.bufferViews[acc.bufferView];
    if (!bv) throw new Error(`accessor ${i}: bufferView ${acc.bufferView} missing`);
    const buf = bv.buffer === undefined ? this.bin : this._buffer(bv.buffer);
    if (!buf) throw new Error(`accessor ${i}: no binary buffer (external .bin unsupported)`);
    const stride = bv.byteStride || comp.size * numComponents;
    const base = (bv.byteOffset || 0) + (acc.byteOffset || 0);
    const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    if (base + stride * (count - 1) + comp.size * numComponents > buf.byteLength) {
      throw new Error(`accessor ${i}: out of bounds (need ${base + stride * (count - 1) + comp.size * numComponents}, have ${buf.byteLength})`);
    }
    if (stride === comp.size * numComponents) {
      // 紧密排列：直接顺序读，最快
      for (let k = 0; k < count * numComponents; k++) out[k] = dv[comp.get](base + k * comp.size, true);
    } else {
      for (let e = 0; e < count; e++) {
        const o = base + e * stride;
        for (let k = 0; k < numComponents; k++) out[e * numComponents + k] = dv[comp.get](o + k * comp.size, true);
      }
    }
    return { data: out, numComponents, count, normalized: !!acc.normalized, acc };
  }

  /** 读 accessor 为 Float64Array（normalized 会归一化） */
  readAccessorF64(i) {
    const r = this.readAccessorRaw(i);
    const { acc, comp } = this.accessorInfo(i);
    let out = new Float64Array(r.data.length);
    if (r.normalized && comp.norm !== 1) {
      const d = comp.norm === 65535 ? 65535 : comp.norm; // 规范：无符号 normalized 1 → 最大值
      for (let k = 0; k < r.data.length; k++) out[k] = Math.max(r.data[k] / d, -1);
    } else {
      for (let k = 0; k < r.data.length; k++) out[k] = r.data[k];
    }
    return { data: out, numComponents: r.numComponents, count: r.count };
  }

  _buffer(idx) {
    const b = this.json.buffers?.[idx];
    if (!b) throw new Error(`buffer ${idx} missing`);
    if (b.uri) throw new Error(`external buffer "${b.uri}" not supported (GLB only)`);
    // buffer 0 无 uri → GLB BIN chunk
    return idx === 0 ? this.bin : null;
  }

  /* ---------------- node / 层级 ---------------- */

  nodeLocal(i) {
    const n = this.json.nodes[i];
    if (!n) throw new Error(`node ${i} missing`);
    if (n.matrix) return { m: M4.fromArray(n.matrix), t: null, q: null, s: null, hasMatrix: true };
    const t = n.translation || [0, 0, 0];
    const q = n.rotation || [0, 0, 0, 1];
    const s = n.scale || [1, 1, 1];
    return { m: M4.fromTRS(t, q, s), t, q, s, hasMatrix: false };
  }

  /** 每 node 的世界矩阵（列主序 Float64Array）。缓存。 */
  nodeWorldMatrices() {
    if (this._nodeWorld) return this._nodeWorld;
    const nodes = this.json.nodes || [];
    const world = new Array(nodes.length);
    const parentOf = new Int32Array(nodes.length).fill(-1);
    nodes.forEach((n, i) => (n.children || []).forEach((c) => (parentOf[c] = i)));
    const visit = (i) => {
      if (world[i]) return world[i];
      const local = this.nodeLocal(i).m;
      const p = parentOf[i];
      world[i] = p >= 0 ? M4.mul(visit(p), local) : local;
      return world[i];
    };
    for (let i = 0; i < nodes.length; i++) visit(i);
    this._nodeWorld = { world, parentOf };
    return this._nodeWorld;
  }

  /* ---------------- skin / mesh ---------------- */

  /** 返回 { joints:[nodeIdx], jointNames:[], inverseBind: Float64Array(16*n), skeleton } */
  skin(i) {
    const s = this.json.skins?.[i];
    if (!s) throw new Error(`skin ${i} missing`);
    const joints = s.joints.slice();
    const jointNames = joints.map((j) => this.json.nodes[j].name || `node_${j}`);
    let inverseBind = null;
    if (s.inverseBindMatrices !== undefined) {
      const r = this.readAccessorF64(s.inverseBindMatrices);
      if (r.numComponents !== 16 || r.count !== joints.length) {
        throw new Error(`skin ${i}: inverseBindMatrices count/type mismatch`);
      }
      inverseBind = r.data;
    }
    return { joints, jointNames, inverseBind, skeleton: s.skeleton, index: i, raw: s };
  }

  /** 解一个 mesh primitive，返回扁平属性 object；indices 统一成 Uint32Array（非索引则生成） */
  primitive(meshIdx, primIdx = 0) {
    const mesh = this.json.meshes?.[meshIdx];
    if (!mesh) throw new Error(`mesh ${meshIdx} missing`);
    const p = mesh.primitives[primIdx];
    if (!p) throw new Error(`mesh ${meshIdx} primitive ${primIdx} missing`);
    const mode = p.mode === undefined ? 4 : p.mode;
    if (mode !== 4) throw new Error(`mesh ${meshIdx}: primitive mode ${mode} (only TRIANGLES=4)`);
    const pos = this.readAccessorF64(p.attributes.POSITION);
    if (pos.numComponents !== 3) throw new Error('POSITION must be VEC3');
    const n = pos.count;
    const out = {
      mode,
      position: pos.data,
      normal: p.attributes.NORMAL !== undefined ? this.readAccessorF64(p.attributes.NORMAL).data : null,
      color: p.attributes.COLOR_0 !== undefined ? this.readAccessorF64(p.attributes.COLOR_0) : null,
      joints: null,
      weights: null,
      indices: null,
      count: n,
      material: p.material,
    };
    if (p.attributes.JOINTS_0 !== undefined) {
      const jr = this.readAccessorRaw(p.attributes.JOINTS_0);
      if (jr.numComponents !== 4) throw new Error('JOINTS_0 must be VEC4');
      if (jr.count !== n) throw new Error('JOINTS_0 count != POSITION count');
      out.joints = jr.data; // 整数类型化数组
      out.jointsComponentType = this.json.accessors[p.attributes.JOINTS_0].componentType;
    }
    if (p.attributes.WEIGHTS_0 !== undefined) {
      const wr = this.readAccessorF64(p.attributes.WEIGHTS_0);
      if (wr.numComponents !== 4) throw new Error('WEIGHTS_0 must be VEC4');
      if (wr.count !== n) throw new Error('WEIGHTS_0 count != POSITION count');
      out.weights = wr.data;
    }
    if (p.indices !== undefined) {
      const ir = this.readAccessorRaw(p.indices);
      if (ir.numComponents !== 1) throw new Error('indices must be SCALAR');
      out.indices = Uint32Array.from(ir.data);
      if (out.indices.length % 3 !== 0) throw new Error('index count not multiple of 3');
    } else {
      const idx = new Uint32Array(n);
      for (let k = 0; k < n; k++) idx[k] = k;
      out.indices = idx;
    }
    return out;
  }

  /* ---------------- 动画 ---------------- */

  animations() {
    return (this.json.animations || []).map((anim, ai) => {
      let duration = 0;
      let sampleCount = 0;
      const channels = anim.channels || [];
      for (const ch of channels) {
        const sampler = anim.samplers?.[ch.sampler];
        if (!sampler) continue;
        const t = this.readAccessorF64(sampler.input);
        if (t.count > 0) duration = Math.max(duration, t.data[t.count - 1]);
        sampleCount = Math.max(sampleCount, t.count);
      }
      const paths = [...new Set(channels.map((c) => c.target.path))];
      return {
        index: ai,
        name: anim.name !== undefined && anim.name !== '' ? anim.name : `animation_${ai}`,
        duration,
        sampleCount,
        fps: duration > 0 ? (sampleCount - 1) / duration : 0,
        channelCount: channels.length,
        paths,
        raw: anim,
      };
    });
  }

  /** 采样某动画某 node 的局部 TRS（用于可取任意帧的调试；烘焙不用） */
  sampleTRS(animIndex, nodeIndex, time) {
    const anim = this.json.animations[animIndex];
    const res = { t: [0, 0, 0], q: [0, 0, 0, 1], s: [1, 1, 1] };
    for (const ch of anim.channels) {
      if (ch.target.node !== nodeIndex) continue;
      const sampler = anim.samplers[ch.sampler];
      const t = this.readAccessorF64(sampler.input);
      const v = this.readAccessorF64(sampler.output);
      const times = t.data;
      const n = t.count;
      let k = 0;
      while (k < n - 1 && times[k + 1] <= time) k++;
      const stride = v.numComponents;
      if (ch.target.path === 'rotation') {
        const qa = [v.data[k * stride], v.data[k * stride + 1], v.data[k * stride + 2], v.data[k * stride + 3]];
        const qb = k + 1 < n ? [v.data[(k + 1) * stride], v.data[(k + 1) * stride + 1], v.data[(k + 1) * stride + 2], v.data[(k + 1) * stride + 3]] : qa;
        const t0 = times[k], t1 = k + 1 < n ? times[k + 1] : t0;
        const f = t1 > t0 ? (time - t0) / (t1 - t0) : 0;
        res.q = slerp(qa, qb, f);
      } else {
        const cur = Array.from(v.data.slice(k * stride, k * stride + stride));
        if (k + 1 < n && times[k + 1] > times[k]) {
          const nx = Array.from(v.data.slice((k + 1) * stride, (k + 1) * stride + stride));
          const f = (time - times[k]) / (times[k + 1] - times[k]);
          for (let c = 0; c < stride; c++) cur[c] = cur[c] * (1 - f) + nx[c] * f;
        }
        res[ch.target.path] = cur;
      }
    }
    return res;
  }
}

export function slerp(a, b, f) {
  let [ax, ay, az, aw] = a;
  let [bx, by, bz, bw] = b;
  let cos = ax * bx + ay * by + az * bz + aw * bw;
  if (cos < 0) {
    bx = -bx; by = -by; bz = -bz; bw = -bw; cos = -cos;
  }
  if (cos > 0.9995) {
    const x = ax + (bx - ax) * f, y = ay + (by - ay) * f, z = az + (bz - az) * f, w = aw + (bw - aw) * f;
    const l = Math.hypot(x, y, z, w);
    return [x / l, y / l, z / l, w / l];
  }
  const th = Math.acos(Math.min(1, cos));
  const s = Math.sin(th);
  const sa = Math.sin((1 - f) * th) / s;
  const sb = Math.sin(f * th) / s;
  return [ax * sa + bx * sb, ay * sa + by * sb, az * sa + bz * sb, aw * sa + bw * sb];
}

/** 便捷：读一个 glb 文件并打印摘要（node tools/gltf-mini.mjs <file.glb>） */
export function summarize(g) {
  const out = {
    file: null,
    version: g.json.asset?.version,
    generator: g.json.asset?.generator,
    nodes: g.json.nodes?.length || 0,
    meshes: (g.json.meshes || []).map((m, i) => ({
      index: i,
      name: m.name || '',
      primitives: m.primitives.map((p, pi) => {
        const pos = g.accessorInfo(p.attributes.POSITION);
        return {
          idx: pi,
          verts: pos.acc.count,
          indexed: p.indices !== undefined,
          tris: p.indices !== undefined ? g.accessorInfo(p.indices).acc.count / 3 : pos.acc.count / 3,
          hasJOINTS: p.attributes.JOINTS_0 !== undefined,
          hasWEIGHTS: p.attributes.WEIGHTS_0 !== undefined,
          hasNORMAL: p.attributes.NORMAL !== undefined,
          hasCOLOR: p.attributes.COLOR_0 !== undefined,
          material: p.material,
        };
      }),
    })),
    materials: (g.json.materials || []).map((m) => m.name || ''),
    skins: (g.json.skins || []).map((s, i) => ({ index: i, name: s.name || '', joints: s.joints.length, hasIBM: s.inverseBindMatrices !== undefined })),
    animations: g.animations().map((a) => ({
      name: a.name,
      duration: +a.duration.toFixed(4),
      sampleCount: a.sampleCount,
      fps: +a.fps.toFixed(2),
      channels: a.channelCount,
      paths: a.paths,
    })),
  };
  return out;
}

/* CLI: node tools/gltf-mini.mjs file.glb [--json] */
if (process.argv[1] && /gltf-mini\.mjs$/.test(process.argv[1])) {
  const file = process.argv[2];
  if (!file) {
    console.error('usage: node tools/gltf-mini.mjs <file.glb>');
    process.exit(2);
  }
  const g = Gltf.fromFile(file);
  const s = summarize(g);
  s.file = file;
  console.log(JSON.stringify(s, null, 2));
}
