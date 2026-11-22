// 摆位系统：props.json → 场景对象。
// 加一件东西 = 加一条 json + 一个 .bin，不改代码。
//
// schemaVersion 2（2026-11-16）：一条 props 可以声明多段动画 clip。
//   "clips": { "cook": { "bins": [...], "frameSec": 0.25, "loop": true },
//              "look_up": { "bins": [...], "frameSec": 0.125, "loop": false } }
// 旧写法（顶层 bin / bins + frameSec）自动等价于 clips.default，不写也能跑。
import * as THREE from 'three';
import { CONFIG } from '../core/config.js';
import { makePointMaterial, makeSkinnedPointMaterial, makeFillMaterial, makeLitPointMaterial, makeLitSkinnedPointMaterial } from '../gfx/materials.js';
import { Skeleton } from '../rig/skeleton.js';
import { RigInstance } from '../rig/instance.js';
import { GhostTrail } from '../rig/ghost.js';
import { makeHandProp } from './handprop.js';
import { createMotion } from '../rig/motions/index.js';
import {
  loadBin, fetchJSON, makePool, flushCache, setAssetVersion, formatCacheLine, loadAssetSizes,
} from '../core/assetcache.js';

export const SCHEMA_VERSION = 2;
/** 深层补点最多建几层（CONFIG.npc.fill.layers ≤ 它）；多建只是多几个 draw，不占内存 */
const MAX_FILL = 8;

/** bin → BufferGeometry。
 *  三种记录长度：
 *    16 字节  xyz f32×3 | rgb u8×3 + size u8                 ← 烘焙色资产
 *    20 字节  上面 16 字节 + nrm u8×2（八面体）+ rough u8 + metal u8   ← lit:'runtime'
 *    20 字节（AO 版）  同上，但 offset 18（第 19 个字节）是 rough6|metal2、offset 19（第 20 个字节）是 ao u8
 *                        —— 不涨字节，靠 props.json 的 "ao": 1 区分
 *  第 17/18 字节是八面体压缩的法线；着色器里展开成单位向量。8 bit 的八面体精度约 0.5°，
 *  对漫反射足够，换来的是比 float×3 省 10 字节/点。
 *  **三种长度可以共存**：同一场景里既有烘焙道具、也有实时光物件，各走各的材质。
 *
 *  记录内 offset 19（第 20 个字节）是 AO，由 tools/bake_ao.py 离线烘：受光轨的 bin 存的是反照率，
 *  AO 不能烘进反照率（会被所有光再乘一遍），只能单独一个通道、在着色器里只乘到环境项。 */
export function geometryFromBin(buf, opts = {}) {
  const lit = !!opts.lit;
  const ao = lit && !!opts.ao;
  // 两种 20 B 布局，靠 props.json 的 "ao": 1 区分：
  //   普通 20 B：… nrm u8×2 | rough u8 | metal u8
  //   AO   20 B：… nrm u8×2 | rough6<<2|metal2 | ao u8      ← tools/bake_ao.py
  // 字节数一样，所以 stride 只由 lit 决定，老 bin 一个字节都不用改。
  const stride = lit ? 20 : 16;
  const n = Math.floor(buf.byteLength / stride);
  // 抽稀（2026-11-22）：静物点云过细 → 按比例丢点，配合更大点径得到"更大更稀疏"的统一画风。
  // 确定性哈希选点（可复现），不用等距 stride（会出规则纹）。
  const keep = Math.max(0, Math.min(1, opts.keep === undefined ? 1 : +opts.keep));
  let idx = null, m = n;
  if (keep < 0.999 && n > 0) {
    idx = new Int32Array(n); m = 0;
    for (let i = 0; i < n; i++) {
      const h = ((i * 2654435761) >>> 0) % 1000;
      if (h < keep * 1000) idx[m++] = i;
    }
    idx = idx.subarray(0, m);
  }
  const cleanChroma = !!opts.cleanChroma;
  const cleanK = opts.cleanK === undefined ? 0.6 : +opts.cleanK;
  const dv = new DataView(buf), u8 = new Uint8Array(buf);
  const pos = new Float32Array(m * 3);
  const pack = new Uint8Array(m * 4);
  const nrm = lit ? new Uint8Array(m * 2) : null;
  // 两个 pad 字节不是废料：x = roughness, y = metalness（0 = 未设置）。
  // 老 bin 是 0，着色器见到 0 就走原来的常量路径，所以历史资产不受影响。
  const rm = lit ? new Uint8Array(m * 2) : null;
  const aoBuf = ao ? new Uint8Array(m) : null;
  for (let i = 0; i < m; i++) {
    const o = (idx ? idx[i] : i) * stride;
    pos[i*3  ] = dv.getFloat32(o, true);
    pos[i*3+1] = dv.getFloat32(o+4, true);
    pos[i*3+2] = dv.getFloat32(o+8, true);
    pack[i*4  ] = u8[o+12]; pack[i*4+1] = u8[o+13];
    pack[i*4+2] = u8[o+14]; pack[i*4+3] = u8[o+15];
    if (lit) {
      nrm[i*2] = u8[o+16]; nrm[i*2+1] = u8[o+17];
      if (ao) {
        // 20 B 的 AO 布局：offset 18（第 19 个字节）= rough6|metal2，offset 19（第 20 个字节）= AO。
        // 这里就地把它们展开成 aRM 的两个归一化分量，着色器那边完全不用改。
        const packed = u8[o+18];
        rm[i*2] = ((packed >> 2) / 63) * 255;
        rm[i*2+1] = ((packed & 3) / 3) * 255;
        aoBuf[i] = u8[o+19];
      } else {
        rm[i*2] = u8[o+18]; rm[i*2+1] = u8[o+19];
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aPacked', new THREE.BufferAttribute(pack, 4, true));
  if (lit) {
    g.setAttribute('aNrm', new THREE.BufferAttribute(nrm, 2, true));
    g.setAttribute('aRM', new THREE.BufferAttribute(rm, 2, true));
    if (ao) g.setAttribute('aAO', new THREE.BufferAttribute(aoBuf, 1, true));
  }
  // 高亮降色度：烘焙/扫描色的色度在亮边缘常有绿-品红伪影（压缩色度上采样），
  // 只对"亮到一定程度"的点把颜色往自身亮度拉，压掉彩边、不破坏整体色相。
  if (cleanChroma) {
    for (let i = 0; i < m; i++) {
      const o = i * 4;
      const r = pack[o], g2 = pack[o+1], b = pack[o+2];
      const lum = 0.2126*r + 0.7152*g2 + 0.0722*b;
      if (lum < 140) continue;
      const t = Math.min(1, (lum - 140) / 100) * cleanK;
      pack[o]   = Math.round(r + (lum - r) * t);
      pack[o+1] = Math.round(g2 + (lum - g2) * t);
      pack[o+2] = Math.round(b + (lum - b) * t);
    }
  }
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

/** 把一条 props 归一化成 clip 规格数组。
 *  新写法：clips: { name: { bins, frameSec, loop, onEnd, fadeSec } }
 *  旧写法：bin / bins + frameSec  →  clips.default（loop=true）
 *  fadeSec 目前保留字段（硬切实现），>0 时只打印一次警告，不改变行为。
 */
export function clipSpecs(pr) {
  const out = [];
  // 运行时构造的点云（没有 bin 路径）：走和资产完全相同的建对象流程，
  // 只是数据来自内存。lit 探针、以后程序化生成的小物件都走这里。
  if (pr.buffer) {
    return [{ name: 'default', bins: ['@buffer'], frameSec: 0.5, loop: true, onEnd: null, fadeSec: 0 }];
  }
  if (pr.clips && typeof pr.clips === 'object') {
    for (const [name, c] of Object.entries(pr.clips)) {
      const bins = c.bins || (c.bin ? [c.bin] : []);
      if (!bins.length) continue;
      out.push({
        name,
        bins,
        frameSec: c.frameSec ?? pr.frameSec ?? 0.5,
        loop: c.loop !== false,
        onEnd: c.onEnd ?? null,
        fadeSec: c.fadeSec ?? 0,
      });
    }
    if (out.length) return out;
  }
  const bins = pr.bins && pr.bins.length ? pr.bins : (pr.bin ? [pr.bin] : []);
  if (!bins.length) return out;
  out.push({ name: 'default', bins, frameSec: pr.frameSec ?? 0.5, loop: true, onEnd: null, fadeSec: 0 });
  return out;
}

export class Layout {
  /** @param {(name:string, payload?:any)=>void} [emit] 事件出口（clip:end 等）；不传则静默 */
  constructor(stage, up, emit) {
    this.stage = stage; this.up = up; this.items = []; this.data = null;
    this.failed = [];          // 载入失败的物件 [{ id, error }]（不渲染，但保留占位记录）
    this.emit = typeof emit === 'function' ? emit : () => {};
    this.schemaVersion = 1;
    this.clarity = 1;
    // 切 clip 时的交叉时长（秒）。0 = 硬切。只影响 clip 之间，不影响帧间。
    this.transitionSec = 0.12;
    // ?hide= 的名单。必须集中记在这里：applyClarity() 会按剧情通道重算每个
    // 物件的 visible，更新帧也会按帧号重算，任何"直接改 pts.visible"的隐藏
    // 都会被它们覆盖掉（2026-11-16 调试时踩过：hide 掉的物件又亮了）。
    this.hidden = new Set();
  }

  /** 加载整个场景。
   *  opts.concurrency：同时在飞的请求数（默认 6）。
   *  建几何仍严格按 props.json 的顺序，只是把"等字节"那段互相重叠掉。
   */
  async load(url, opts = {}) {
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    const { data, hash } = await fetchJSON(url);
    this.data = data;
    this.schemaVersion = Number(this.data.schemaVersion) || 1;
    if (this.schemaVersion > SCHEMA_VERSION) {
      console.warn(`[layout] props.schemaVersion=${this.schemaVersion} 高于运行时支持的 ${SCHEMA_VERSION}；未知字段会被忽略，请先升级加载器`);
    }
    // 缓存版本 = props.json 的内容哈希 + 手写 assetVersion。
    //   加物件 / 改 bin 路径 → 哈希变 → 自动换版本，旧条目由 main 的 pruneCache 清掉；
    //   只重烘同名 bin（内容变了、路径没变）→ 必须手动改 props.assetVersion。
    setAssetVersion(`${hash}-${this.data.assetVersion || 'v1'}`);
    // 尺寸台账必须在**第一个 loadBin 之前**就位（下面 ② 才开始取字节）。
    // 缺失是软失败：没有 assets.json 就退化成"只靠版本号"，与改前行为一致。
    // 见 core/assetcache.js 顶部关于"同名文件重烘"的说明。
    if (!opts.skipAssetSizes) await loadAssetSizes();
    this.concurrency = Math.max(1, opts.concurrency ?? 6);
    const pool = makePool(this.concurrency);

    // ① 排队：按 props.json 的顺序把所有 bin 挂上去。同一路径只下一份
    //    （S02.bin 被三张凳子共用，改前会串行请求 3 次）
    const all = [];
    if (this.data.scene) all.push({ id: 'scene', bin: this.data.scene, kind: 'scene', dotPx: 9, _scene: true });
    for (const pr of this.data.props || []) all.push(pr);
    this._bufs = new Map();
    for (const pr of all) {
      // 蒙皮 NPC 只取「点云 + 权重」两份；老的帧动画取 bins
      const urls = pr.rig ? [pr.bin, pr.skin]
        : clipSpecs(pr).flatMap((s) => s.bins);
      for (const u of urls) {
        if (!u || this._bufs.has(u)) continue;
        const p = pool(() => loadBin(u));
        p.catch(() => {});          // 失败的请求可能比它的 await 先到：先吞掉，等 add() 里再抛
        this._bufs.set(u, p);
      }
    }

    // ② 建：仍按原顺序 await —— 请求已经在飞，这里是"边到边建"，
    //    内存里最多压着 concurrency 份字节，不会把 46 MB 全收完才开始解析。
    //
    //    ⚠ 单件失败**不再炸掉整场**（2026-11-20）：一个蒙皮 NPC 的 bin 没烘出来、
    //    或者正好在烘（线上复现过：data/rig/npc_blackblue_01.bin 404，整页黑屏 +
    //    "载入失败"），不该让第二幕直接打不开。这里给它留一个占位记录
    //    （pts=null，和 props.pending 完全一样：不渲染、但 getRec() 仍查得到），
    //    然后继续建下一件。缺哪个文件照样喊到控制台，藏不住。
    //    唯一的例外是 scene（房间本身）—— 没有它就没有场景可言，仍然致命。
    const retry = [];
    for (const pr of all) {
      if (pr._scene) {
        const rec = await this.add(pr, this._bufs);
        rec.pts.geometry = sceneFx(rec.pts.geometry, this.data, this.up);
        this.scenePoints = rec.pts.geometry.getAttribute('position').count;
        continue;
      }
      try {
        await this.add(pr, this._bufs);
      } catch (e) {
        const msg = String((e && e.message) || e);
        this.failed.push({ id: pr.id, error: msg });
        this.items.push({ pr, pts: null, failed: true });
        console.warn(`[layout] 物件「${pr.id}」没到（先占位，等会儿重试一次）：${msg}`);
        retry.push(pr);
      }
    }
    // ②b 失败的重试一次（2026-11-21）：
    //    "一次网络抖动"和"这个 bin 真的没烘"在当场是分不清的，但它们**后果差得远** ——
    //    单件失败不只是少画一个人：挂在他身上的交互（比如孩子那条【聆 听】）也一起没了，
    //    而且没有任何补救路径（交互项只在开机登记一次）。所以这里再取一遍字节：
    //    成功就把占位换成真物件，仍然失败才真的放弃（那时才打 error）。
    if (retry.length) await this._retryFailed(retry);
    if (this.failed.length) {
      console.warn(`[layout] 共 ${this.failed.length} 件物件载入失败（已重试）：`
        + this.failed.map((f) => f.id).join('、')
        + '　—— 蒙皮 NPC 缺 bin/rig/skin 时跑 tools/bake_rig.py 重烘一次即可');
    }
    for (const pr of this.data.pending || []) this.items.push({ pr, pts: null });  // 占位，不渲染
    this.resolvePathEvents();

    // ③ 等写缓存落盘再返回：否则"立刻再进一次"可能刚好缺最后几个文件
    await flushCache();
    const ms = t0 ? Math.round(performance.now() - t0) : 0;
    console.log(`[load] ${url} ${ms} ms · 并发 ${this.concurrency} · ${this._bufs.size} 个 bin · ${formatCacheLine()}`);
    return this;
  }

  /** 单件失败后的重试：重新取字节 → 重建 → 把占位记录**原地**换掉。
   *
   *  为什么值得重试一次：单件失败通常只是**一次网络抖动**（或者有人正好在重烘那个 bin），
   *  但后果不成比例 —— 那一具不只是少画：挂在他身上的交互也没了。
   *  典型事故（2026-11-21）：child_01 的 bin 一次 404 → 小孩**和**他的【聆 听】一起消失，
   *  而且交互项只在开机登记一次，之后再没有补救路径，界面也不提示。
   *
   *  ⚠ 记录要**原地**换回占位那条的位置：`items` 的顺序是场景的一部分
   *  （groundshadow 的遍历、帧动画的帧序都对它敏感），把人挪到队尾会让顺序悄悄变。
   *  @param {Array} list 失败的 props（按 props.json 顺序）
   *  @returns {Promise<{ok:string[], bad:string[]}>} */
  async _retryFailed(list) {
    const ok = [], bad = [];
    for (const pr of list) {
      const at = this.items.findIndex((r) => r.pr === pr && r.pts == null);
      const before = this.items.length;
      try {
        // 重新取一次字节：缓存层会按尺寸台账判毒，坏的条目它自己会丢掉重下
        const urls = pr.rig ? [pr.bin, pr.skin] : clipSpecs(pr).flatMap((s) => s.bins);
        const bufs = new Map();
        await Promise.all(urls.filter(Boolean).map(async (u) => { bufs.set(u, await loadBin(u)); }));
        await this.add(pr, bufs);
        const added = this.items.splice(before);        // 这一次新建出来的记录
        if (at >= 0) this.items.splice(at, 1, ...added); // 占位那条原地换掉
        else this.items.push(...added);
        this.failed = this.failed.filter((f) => f.id !== pr.id);
        ok.push(pr.id);
        console.log(`[layout] 物件「${pr.id}」重试成功（第一次是偶发失败）`);
      } catch (e) {
        const msg = String((e && e.message) || e);
        this.items.splice(before);                     // 丢掉半成品，占位保留
        this.failed = this.failed.filter((f) => f.id !== pr.id);   // 别让同一件在列表里出现两次
        this.failed.push({ id: pr.id, error: msg, attempts: 2 });
        console.error(`[layout] 物件「${pr.id}」重试仍然失败，放弃（试了 2 次）：${msg}`);
        bad.push(pr.id);
      }
    }
    return { ok, bad };
  }

  /** 把"路过某具 NPC 时停一下"（`motion.pause.near`）解析成**沿路距离**。
   *
   *  为什么要单独一趟：走路 NPC 建出来的时候，被路过的那具（灰衣小哥）可能还没建
   *  （props 的顺序就是建人的顺序）。所以全部建完之后再统一算一遍。
   *  算出来的 `pause.at`（米）会写回**内存里的 pr**，不落盘 —— 想改停点就改 near 或直接写 at。
   *  投影用这具自己的 `instance.fwd`（世界前向，已投到 ⊥UP 平面），和走路的位移方向同一个源。 */
  resolvePathEvents() {
    const up = this.up;
    for (const r of this.items) {
      const pc = r && r.pr && r.pr.motion && r.pr.motion.pause;
      if (!pc || !r.instance) continue;
      if (!(pc.at > 0) && pc.near) {
        const t = this.items.find((x) => x && x.pr && x.pr.id === pc.near);
        const at = t && t.pr && t.pr.at;
        if (!Array.isArray(at)) {
          console.warn(`[layout] ${r.pr.id} 的 pause.near="${pc.near}" 找不到那一具，路过停顿失效`);
          continue;
        }
        const d = new THREE.Vector3().fromArray(at).sub(r.instance.baseOrigin);
        const along = d.dot(r.instance.fwd);
        const perp = d.clone().addScaledVector(r.instance.fwd, -along);
        perp.addScaledVector(up, -perp.dot(up));
        // offset：停在目标**之前**多少米（默认 0 = 正好停在它旁边）
        pc.at = +(along - (Number(pc.offset) || 0)).toFixed(3);
        pc.lateral = +perp.length().toFixed(3);
        console.log(`[layout] ${r.pr.id} 路过停顿点 ${pc.at} m（距 ${pc.near} 侧向 ${pc.lateral} m）`);
      }
    }
    return this;
  }

  /** 加一件东西。
   *  bufs：可选，load() 预先排好的 Map<url, Promise<ArrayBuffer>>。
   *  传了就从里面取（已经在下），不传就现场取（单件补加，如 ?tableBin=）。 */
  /** 底色微调：压暗（NPC 退进环境）+ 暖化（烘出来是冷白）。
   *  两条都只改 aPacked 的 rgb，不动点位置，所以对蒙皮没有影响。 */
  _tintPacked(g, pr) {
    const pk = g.getAttribute('aPacked');
    const a = pk.array;
    const d = pr.darken, w = Array.isArray(pr.warmTint) && pr.warmTint.length === 3 ? pr.warmTint : null;
    if (!d && !w) return;
    const [wr, wg, wb] = w || [1, 1, 1];
    for (let i = 0; i < a.length; i += 4) {
      a[i] = Math.min(255, Math.round(a[i] * (d || 1) * wr));
      a[i + 1] = Math.min(255, Math.round(a[i + 1] * (d || 1) * wg));
      a[i + 2] = Math.min(255, Math.round(a[i + 2] * (d || 1) * wb));
    }
    pk.needsUpdate = true;
  }

  /** 逐点漂浮的默认开关：props.json 的 "drift" 优先，否则按 role 取 CONFIG.drift.byRole。
   *  scene = 1（颗粒在漂的主体，参考实现的 uIdle 就是全体粒子都有），prop / npc = 0
   *  （碗筷、人影不自己抖；个别想要漂浮的物件在 props.json 里单独写 "drift": 1）。 */
  _driftFor(pr) {
    if (pr.drift !== undefined && pr.drift !== null) return pr.drift;
    // 注意：NPC 的 props 里没有 kind 字段（只有 role: 'npc' / 'npc_street'），
    // 认人一律看 pr.rig —— 用 kind 判断会把 NPC 当成 prop，漂浮直接被关掉（踩过一次）。
    const role = pr.rig ? 'npc' : (pr.kind || 'prop');
    const base = ((CONFIG.drift && CONFIG.drift.byRole) || {})[role] ?? 0;
    // NPC 的漂移按"场景幅度的比例"给（CONFIG.npc.drift）：人的表面微动要比环境小一个量级，
    // 否则整张脸会像隔着一层水在看。byRole.npc 只是"允许漂"的开关，强度在 npc.drift。
    return role === 'npc' ? base * ((CONFIG.npc && CONFIG.npc.drift) ?? 1) : base;
  }

  /** 蒙皮 NPC：一份点云 + 一份权重 + 一份骨架，取代原来的 N 帧 bin。
   *  props 里写： "rig": "./data/rig/x.rig.json", "bin": "...x.bin", "skin": "...x.skin.bin"
   *  其余（at / yaw / dotPx / drift / role）与普通道具完全一样。 */
  /**
   * 「坐在某件静物上」的 NPC：把 at 从**那件静物**推出来，椅子一动人就跟着动。
   *
   * props 里写 `"seat": { "id": "S02_E", "back": 0.28, "side": 0 }`：
   *   back = 凳心 → 模型原点（脚底）**沿他自己的朝前方向**多远（米；调大 = 往桌前挪、屁股坐前沿）
   *   side = 再沿他自己的 +x（模型右手边）偏多少（米，可省，默认 0）
   *   两条轴都由 basisFromYaw 给出，本来就投在 ⊥ UP 的平面上 —— 所以无论怎么偏，
   *   f·UP ≡ 0、r·UP ≡ 0，凳子 h=0 人就还在 h=0，不用解"贴地"。
   *
   * 为什么要有这两个数而不是直接写 at：凳子和人是**一对**，谁被拖动都该带着另一个走；
   * 写死 at 就只能靠人记得两边各改一次（已经错过一次）。
   *
   * 找不到那件静物 / 没给 id → 什么都不做，退回 props 里写的 at（改错 id 不会把人扔到原点）。
   * 为什么放在 addRig 里而不是 boot：props 是按顺序建的，凳子在 NPC 前面，这里一定能查到。
   */
  _applySeatRef(pr) {
    const s = pr.seat;
    if (!s || !s.id) return pr;
    const c = this.getRec(s.id);
    const cat = c && c.pr && c.pr.at;
    if (!Array.isArray(cat)) {
      console.warn(`[layout] ${pr.id} 的 seat.id=${s.id} 找不到（或它还没被建出来），沿用 props 里的 at`);
      return pr;
    }
    const back = Number.isFinite(s.back) ? s.back : 0.28;
    const side = Number.isFinite(s.side) ? s.side : 0;
    const { r, f } = basisFromYaw(pr.yaw || 0, this.up);
    pr.at = [cat[0] + f.x * back + r.x * side,
             cat[1] + f.y * back + r.y * side,
             cat[2] + f.z * back + r.z * side];
    pr.seatAt = cat.slice();        // 记下是哪把椅子推出来的，调参台/排查时能对账
    return pr;
  }

  async addRig(pr, bufs) {
    this._applySeatRef(pr);           // 「坐在某把椅子上」的先由椅子定 at（见这个方法的注释）
    const get = (u) => (bufs && bufs.has(u) ? bufs.get(u) : loadBin(u));
    const [buf, skinBuf, rigRes] = await Promise.all([get(pr.bin), get(pr.skin), fetchJSON(pr.rig)]);
    const rigJson = rigRes.data;

    const lit = pr.lit === 'runtime';
    const g = geometryFromBin(buf, { lit, ao: pr.ao });
    const n = g.getAttribute('position').count;
    const src = new Uint8Array(skinBuf);
    const joints = new Uint8Array(n * 4);
    const weights = new Uint8Array(n * 4);
    const m = Math.min(n, src.length >> 3);
    for (let i = 0; i < m; i++) {
      const o = i << 3, q = i << 2;
      joints[q] = src[o]; joints[q + 1] = src[o + 1];
      joints[q + 2] = src[o + 2]; joints[q + 3] = src[o + 3];
      weights[q] = src[o + 4]; weights[q + 1] = src[o + 5];
      weights[q + 2] = src[o + 6]; weights[q + 3] = src[o + 7];
    }
    g.setAttribute('aJoints', new THREE.BufferAttribute(joints, 4, false));
    g.setAttribute('aWeights', new THREE.BufferAttribute(weights, 4, true));
    if (!lit) this._tintPacked(g, pr);      // 受光物件的 rgb 是反照率，不能压暗

    const skel = new Skeleton(rigJson);
    const mat = lit
      ? makeLitSkinnedPointMaterial(skel.tex, { drift: CONFIG.drift, gain: pr.litGain, envAmb: pr.litAmb, dirGain: pr.litDir, sheen: pr.litSheen, ao: !!pr.ao })
      : makeSkinnedPointMaterial(skel.tex, { drift: CONFIG.drift });
    if (pr.dotRatio) mat.uniforms.uDotRatio.value = pr.dotRatio;
    // 柜台遮挡：模型空间低于 cutBelowModel 的点不画（老板的长勺下半截要"伸到柜台后面"）
    if (pr.cutBelowModel) mat.uniforms.uCutBelow.value = pr.cutBelowModel;
    const { r, f } = basisFromYaw(pr.yaw || 0, this.up);
    mat.uniforms.uBasis.value.set(r.x, -f.x, this.up.x,
                                  r.y, -f.y, this.up.y,
                                  r.z, -f.z, this.up.z);
    mat.uniforms.uOrigin.value.set(pr.at[0], pr.at[1], pr.at[2]);

    const pts = new THREE.Points(g, mat);
    pts.visible = false;                 // 显隐统一交给 applyClarity
    pts.userData = {
      id: pr.id,
      dotPx: pr.dotPx ?? 9,
      dotRatio: pr.dotRatio ?? 0,
      drift: this._driftFor(pr),
      fade: 1,
      // 只有蒙皮 NPC 吃 CONFIG.npc 那组"颗粒质感"参数（点径 / 颗粒噪声 / 运动散射）；
      // 静态道具的刚硬是对的美学，不能跟着变软。
      isNpc: true,
      // 暗面提亮的**逐件覆盖**（props.json 里那条写 "ambLift": {...}）。
      // 不写 = undefined = 用 CONFIG.npc.ambLift 的全局默认（见 stage.applyUniforms）。
      ambLift: pr.ambLift,
      scatter: 0,
      role: pr.role || 'npc',
      shadowReceive: false,          // NPC 不吃投影（自阴影是另一件事，先不做）
      // ---- 位置驱动的实时环境光（2026-11-21，见 gfx/litfield.js）----
      // litCfg：参数对象。props 写 true = 直接引用 CONFIG.litLive（**同一个对象**，
      //         所以调参台拖默认值这一具立刻跟着变）；写对象 = 用 Object.create 挂在它上面，
      //         逐件覆盖的键是 own property，没写的键仍然读得到全局默认（也是实时）。
      //         不写 = null = 完全不开，材质保持建好时那份静态 uLEnv（老 NPC 零变化）。
      // litAnchor：**同一个 Vector3**（= inst.origin）。instance 每帧更新它，stage 直接读，
      //         不用回调、不用拷贝 —— 位置和光照永远同一帧。
      // litEnv0：建材质时的静态值，litCfg.on=false 时回退用（A/B 对照）。
      litCfg: (!pr.litLive) ? null
        : (pr.litLive === true) ? CONFIG.litLive
          : Object.assign(Object.create(CONFIG.litLive), pr.litLive),
      litAnchor: null,               // 建出 instance 之后填成 inst.origin（见下面）
      litEnv0: (pr.litLive && lit) ? mat.uniforms.uLEnv.value.clone() : null,
    };
    this.stage.add(pts, pts.userData.role);

    // 深层补点：同一份几何再画几层，每层横向抖一点 + 沿视线推进一点（见 CONFIG.npc.fill）。
    // 用户反馈"NPC 是空心的，点径一调小就漏"——壳只有一层，洞后面什么都没有；
    // 这几层就是"洞后面"的东西。颜色和本体一致（同一个 bin），只是按深度压暗一点。
    // 固定建 MAX_FILL 层、按 CONFIG.npc.fill.layers 决定显示几层：
    // 这样调参台拖滑条能立刻看到差别，不用重建对象。
    const fills = [];
    for (let li = 0; li < MAX_FILL; li++) {
      const fPts = new THREE.Points(g, makeFillMaterial(mat, 0.01, 0, li * 1.7 + 0.31));
      fPts.visible = false;
      fPts.userData = { ...pts.userData, id: `${pr.id}:fill${li}`, isFill: true };
      this.stage.add(fPts, fPts.userData.role);
      fills.push(fPts);
    }

    const inst = new RigInstance(skel, pr, f);   // f = 世界前向（basisFromYaw，已投到 UP 平面）
    // 位置驱动环境光的锚点：**同一个 Vector3**，instance 每帧改它，stage 直接读。
    // 补点层是上面那份 userData 的浅拷贝，所以这几层要单独补一次（引用同一个 origin）。
    if (pts.userData.litCfg) {
      pts.userData.litAnchor = inst.origin;
      for (const fp of fills) fp.userData.litAnchor = inst.origin;
    }
    if (pr.motion) inst.setMotion(createMotion(pr.motion.name, pr.motion.params || {}));
    // 残影：环形缓冲里存的是"这个人过去某几帧的骨骼矩阵 + 原点"。
    // 静止的人速度是 0，残影会自动不显示（见 ghost.js 的 update）。
    // 受光版也能拖影：TRAIL_VERT 与本体共用 litShade()，光照用的是**出生那一格**的姿势与法线，
    // 所以空中的残影停在被点亮的那一刻，不会跟着本体继续变亮变暗。
    const trail = new GhostTrail({ geometry: g, skel, inst, id: pr.id, up: this.up, liveMat: mat });
    this.stage.add(trail.object, 'npc');
    const rec = { pr, pts, mat, rig: skel, instance: inst, isRig: true, trail, fills };
    // 手里的小挂件（手机等）：props.json 的 "handProp" 一开就建一个独立 Points，
    // 每帧跟着指定的那根骨走（见 scene/handprop.js 的头注释）。
    if (pr.handProp) {
      rec.handProp = makeHandProp({ ...pr.handProp, id: pr.id });
      this.stage.add(rec.handProp.points, 'prop');
    }
    this.items.push(rec);
    return rec;
  }

  async add(pr, bufs) {
    if (pr.rig) return this.addRig(pr, bufs);
    const specs = clipSpecs(pr);
    if (!specs.length) return null;

    let owner = null;
    for (const spec of specs) {
      if (spec.fadeSec > 0) {
        console.warn(`[layout] ${pr.id}/${spec.name}: fadeSec=${spec.fadeSec} 尚未实现，按硬切处理`);
      }
      const frames = [];
      for (let fi = 0; fi < spec.bins.length; fi++) {
        const url = spec.bins[fi];
        const buf = pr.buffer
          || (bufs && bufs.has(url) ? await bufs.get(url) : await loadBin(url));
        const lit = pr.lit === 'runtime';
        // 静物（非 scene、非 NPC）：按 propKeep 抽稀；scene/NPC 保持原密度
        const propKeep = (!pr.rig && pr.kind !== 'scene' && CONFIG.particles)
          ? (CONFIG.particles.propKeep ?? 1) : 1;
        const cleanChroma = pr.kind !== 'scene';
        const g = geometryFromBin(buf, { lit, ao: pr.ao, keep: propKeep, cleanChroma, cleanK: (CONFIG.particles && CONFIG.particles.chromaClean) ?? 0.6 });
        if (!lit) this._tintPacked(g, pr);        // 反照率不许被 darken/warmTint 改
        const m = lit
          ? makeLitPointMaterial({ drift: CONFIG.drift, gain: pr.litGain, envAmb: pr.litAmb, dirGain: pr.litDir, sheen: pr.litSheen, ao: !!pr.ao })
          : makePointMaterial({ drift: CONFIG.drift });
        if (pr.kind === 'scene') m.userData.isScene = true;   // L2：只有场景接受地面光池
        if (pr.dotRatio) m.uniforms.uDotRatio.value = pr.dotRatio;
        if (pr.space === 'local') {
          const { r, f } = basisFromYaw(pr.yaw || 0, this.up);
          m.uniforms.uBasis.value.set(r.x, -f.x, this.up.x,
                                      r.y, -f.y, this.up.y,
                                      r.z, -f.z, this.up.z);
          m.uniforms.uOrigin.value.set(pr.at[0], pr.at[1], pr.at[2]);
        }
        const pts = new THREE.Points(g, m);
        pts.visible = false;          // 显隐统一交给 updateFrames / applyClarity
        pts.userData = {
          id: pr.id,
          dotPx: pr.dotPx ?? 9,
          dotRatio: pr.dotRatio ?? 0,
          drift: this._driftFor(pr),   // 默认按 role（scene=1 / prop=0），props.json 可逐件覆盖
          fade: 1,
          role: pr.kind || 'prop',
          shadowReceive: true,     // 场景/道具接代理阴影（NPC 自己不吃，见 addRig）
        };
        // 静物受光的底数：全局倍率（CONFIG.litProp / ?tune=lit）每帧在它上面再乘一层。
        if (lit) {
          pts.userData.litGain0 = m.uniforms.uLitGain.value;
          pts.userData.litDir0 = m.uniforms.uLDir.value;
          pts.userData.litSheen0 = m.uniforms.uLSheen ? m.uniforms.uLSheen.value : 0;
          pts.userData.litEnv0 = m.uniforms.uLEnv.value.clone();
        }
        this.stage.add(pts, pts.userData.role);
        const rec = { pr, pts, mat: m, frameIndex: fi, clip: spec.name, frameCount: spec.bins.length };
        this.items.push(rec);
        frames.push(rec);
      }
      const clip = {
        name: spec.name, frameSec: spec.frameSec, loop: spec.loop,
        onEnd: spec.onEnd, frames, idx: 0, acc: 0, last: undefined, done: false,
      };
      if (!owner) {
        owner = frames[0];
        owner.clips = {};
        owner.clipNames = [];
      }
      owner.clips[spec.name] = clip;
      owner.clipNames.push(spec.name);
    }
    owner.activeClip = specs[0].name;
    return owner;
  }

  /** 逐帧推进所有多帧物件；同时负责它们的可见性（applyClarity 不再碰它们）。
   *  loop=false 的 clip 播到末帧停住，emit('clip:end')；若 clip.onEnd 给了 clip 名，
   *  下一帧自动切回去（单次动作 → 回循环）。
   *  切 clip 时做一次短交叉：旧帧逐点淡出、新帧逐点淡入（复用 uFade 的逐点丢弃，
   *  不引入半透明混合，所以不会破坏"不透明点云 + 写深度"的渲染约定）。
   *  时间用 wall clock（nowMs）而不是 dt 累加，所以切 clip / 挂起后不会漂。
   */
  updateFrames(nowMs, frozen = false) {
    const now = nowMs / 1000;
    const advance = nowMs > 0;                       // nowMs=0 只做可见性（boot 初始化）
    for (const it of this.items) {
      if (it.isRig) {                                // 蒙皮 NPC：姿势由 motion 决定
        // ★ 2026-11-21：**一具 NPC 的 motion 抛异常，不许把整个主循环带走**。
        //   起因：改 gait.js 的采样结构时漏了一个局部变量（`i0 is not defined`），
        //   每帧从 updateFrames 抛出去 → 整个画面停在那，别人的探针读数全部作废。
        //   motion 是"每个人一份"的，写错一个不该停掉整幕。这里兜住：
        //   打一次完整报错、之后闭嘴，连续 3 次失败就把这具停用（场景其余照常）。
        if (it._rigBroken) continue;
        try {
        it.instance.update(nowMs, frozen);
        it.mat.uniforms.uOrigin.value.copy(it.instance.origin);
        // ★ 2026-11-21：**朝向每帧刷**。以前 uBasis 只在建材质时写一次，等于"运行时不能转身"；
        //   奶奶走完要转过来面向小孩拍背（不转身左手够不到），所以这一行是那次改动的前提。
        //   fwd 没变时算出来的矩阵与建材质时逐字节相同，对别的 NPC 零影响。
        {
          const f = it.instance.fwd, u = this.up;
          const rx = u.y * f.z - u.z * f.y;
          const ry = u.z * f.x - u.x * f.z;
          const rz = u.x * f.y - u.y * f.x;
          const rl = Math.hypot(rx, ry, rz) || 1;
          // 和建材质时那句 .set(r.x, −f.x, up.x, r.y, …) 完全同构（Matrix3.set 按行给参数）
          it.mat.uniforms.uBasis.value.set(
            rx / rl, -f.x, u.x,
            ry / rl, -f.y, u.y,
            rz / rl, -f.z, u.z);
        }
        it.pts.userData.fade = it.instance.fade;
        // ★ 2026-11-21：蒙皮 NPC 的 uFade 必须在这里**直接写**。
        //   stage.frame() 只刷它自己台账里的 Points，rig 的点云不在那份台账里 →
        //   uFade 永远是 1，于是"淡出"只改了逻辑值、人还直挺挺站在出生点（用户报的"罚站"）。
        //   写一次就够：补点层与描边 mask 都是**共享同一个 uniforms 对象**（见 makeFillMaterial /
        //   OutlinePass 的注释），所以这几层一起淡，不用逐个遍历。
        if (it.mat.uniforms.uFade) it.mat.uniforms.uFade.value = it.instance.fade;
        // ★★ 2026-11-21 第二层保险：fade=0 的 NPC **从绘制列表里拿掉**。
        //   着色器里那条逐点丢弃已经改成 `>=`（uFade=0 一个点都不留），但"没上场"是
        //   二值状态、不是过渡 —— 没必要为了"看不见"每帧提交 8 层 × 1.5 万点。
        //   这一条同时保证：将来谁再动 fade 的数学，也不可能在出生点漏下几颗点。
        // ⚠ 这里必须同时看 **pr.visible**：`applyClarity` 对 `visible: false` 的物件是
        //   `continue`（显隐交给剧情状态机），所以它的 `wantVisible` 一直是 undefined；
        //   只看 wantVisible 的话，被停用的旧 boss 会被这道门**重新点亮**（用户 2026-11-21
        //   报的"又看见老版煮面 boss 的重影"就是它）。每帧读 pr.visible 也顺带让运行时
        //   改 pr.visible 的代码（charge.js 那类）立刻生效。
        const visRig = it.instance.fade > 0.002
          && it.pr.visible !== false
          && it.pts.userData.wantVisible !== false;
        it.pts.visible = visRig;

        // 手里的小挂件：位置/朝向直接从"这一帧的手骨"取，权重由 motion 给
        // （loiter 掏手机时 phoneW 从 0 淡到 1；别的 motion 没有这个字段，就恒为 1）。
        if (it.handProp) {
          const mo = it.instance.motion;
          const w = mo && typeof mo.phoneW === 'number' ? mo.phoneW : 1;
          it.handProp.update(it.rig, it.mat.uniforms.uBasis.value,
                             it.mat.uniforms.uOrigin.value, w * (it.instance.fade ?? 1));
        }

        // 运动散射 + 残影：都由"这个人走得多快"驱动。
        // 速度来自 motion（走路 1.2 m/s，坐/搅锅是 0），再乘本体淡入淡出：
        // 路径循环里淡出的人不该还在身后拖一串光。
        const N = CONFIG.npc;
        const sp = it.instance.speed ?? 0;
        const kSpeed = Math.min(1, Math.max(0, (sp - N.speedMin) / Math.max(1e-3, N.speedFull - N.speedMin)));
        // 本体不可见（?hide / 剧情关掉 / 淡出）时，它身后也不该拖着一串光
        const shown = it.pts.visible !== false && it.instance.fade > 0.001;
        const strength = shown ? kSpeed * it.instance.fade : 0;
        it.pts.userData.scatter = strength * N.scatter;
        // 补层跟着本体走：同样的淡入淡出、同样的散射、同样的显隐（?hide 时一起消失）。
        // 层数/深度/抖动每帧从 CONFIG.npc.fill 读，所以调参台拖滑条立刻见效。
        const fc = N.fill || {};
        // 补点层对受光版同样适用：makeFillMaterial 会照抄 defines（含 LIT）和 uniform 引用，
        // 所以补出来的点也是"同一套光照"，只是沿视线推深一点。不需要特判。
        const nLayer = Math.min(MAX_FILL, Math.max(0, Math.round(fc.layers ?? 0)));
        for (let li = 0; li < it.fills.length; li++) {
          const f = it.fills[li];
          const on = li < nLayer && it.pts.visible !== false;
          f.visible = on;
          // ★ 2026-11-21：userData.fade 必须**每一层都写**，包括这一帧不显示的那些。
          //   补点层的 material.uniforms 和本体是**共享同一个对象**（makeFillMaterial 浅拷贝），
          //   所以 stage.applyUniforms 遍历到任何一层都会把 uFade 覆写一次；被 `continue` 跳过的
          //   那几层 userData.fade 停在旧值 1，最后一个写的人赢 —— 于是"淡出"失效、人站原地罚站。
          f.userData.fade = it.instance.fade;
          f.userData.scatter = it.pts.userData.scatter;
          if (!on) continue;
          f.material.uniforms.uViewPush.value = (fc.dist ?? 0.05) * (li + 1) / Math.max(1, nLayer);
          f.material.uniforms.uFillJitter.value = (fc.jitter ?? 0.012) * (li % 2 ? -1 : 1);
        }
        if (it.trail) {
          const t = nowMs / 1000;
          if (!frozen) it.trail.capture(t);     // 记下"此刻站在哪"，粒子出生后就不再跟随
          it.trail.update(t, frozen ? 0 : strength);
        }
        } catch (e) {
          // 见上面那段：声音只出一次，连挂 3 帧才停用
          it._rigErr = (it._rigErr || 0) + 1;
          if (it._rigErr === 1) {
            console.error(`[layout] ${it.pr && it.pr.id} 的 motion 更新失败（场景其余照常跑）：`, e);
          } else if (it._rigErr === 3) {
            it._rigBroken = true;
            console.error(`[layout] ${it.pr && it.pr.id} 连续 3 帧更新失败，已停用这一具（不影响其它 NPC）`);
          }
          continue;
        }
        it._rigErr = 0;
        continue;
      }
      if (!it.clips) continue;                       // 只有 owner 带 clips

      // onEnd：上一帧播完的单次 clip，在这里切回去（延后一帧，避免同一迭代里改 activeClip）
      if (it._pendingEnd) {
        const next = it._pendingEnd;
        it._pendingEnd = null;
        this.playClip(it.pr.id, next, { restart: true });
      }

      // clip 切换检测 → 启动一次短交叉
      if (it._lastClip !== it.activeClip) {
        const prev = it._lastClip ? it.clips[it._lastClip] : null;
        it.transition = (prev && this.transitionSec > 0)
          ? { from: prev, fromIdx: prev.idx, t0: now, dur: this.transitionSec }
          : null;
        it._lastClip = it.activeClip;
      }

      const clip = it.clips[it.activeClip];
      if (!clip || !clip.frames.length) continue;
      const n = clip.frames.length;

      if (clip.last === undefined || !advance) clip.last = now;
      const dt = advance ? Math.max(0, now - clip.last) : 0;
      clip.last = now;

      if (advance && n > 1 && clip.frameSec > 0) {
        clip.acc += dt;
        if (clip.acc >= clip.frameSec) {
          const steps = Math.floor(clip.acc / clip.frameSec);
          clip.acc -= steps * clip.frameSec;
          if (clip.loop) {
            clip.idx = (clip.idx + steps) % n;
          } else {
            const next = Math.min(n - 1, clip.idx + steps);
            if (next !== clip.idx) clip.idx = next;
            if (clip.idx === n - 1 && !clip.done) {
              clip.done = true;
              this.emit('clip:end', { id: it.pr.id, clip: clip.name });
              if (clip.onEnd) it._pendingEnd = clip.onEnd;
            }
          }
        }
      }

      const th = it.pr.visibleFromClarity ?? 0;
      const ownerVisible =
        it.pr.visible !== false &&
        !this.hidden.has(it.pr.id) &&
        this.clarity + 1e-6 >= th;

      // 当前 clip 只点亮当前帧
      for (let i = 0; i < n; i++) clip.frames[i].pts.visible = ownerVisible && (i === clip.idx);
      // 其它 clip 全关（过渡中的旧 clip 除外）
      for (const [name, c] of Object.entries(it.clips)) {
        if (name === it.activeClip) continue;
        if (it.transition && it.transition.from.name === name) continue;
        for (const f of c.frames) f.pts.visible = false;
      }

      // 过渡：旧帧 fade 1→0、新帧 0→1
      if (it.transition) {
        const k = it.transition.dur > 0 ? Math.min(1, (now - it.transition.t0) / it.transition.dur) : 1;
        const oldFrame = it.transition.from.frames[it.transition.fromIdx];
        const newFrame = clip.frames[clip.idx];
        if (oldFrame && oldFrame !== newFrame) {
          oldFrame.pts.visible = ownerVisible;
          oldFrame.pts.userData.fade = 1 - k;
        }
        newFrame.pts.userData.fade = k;
        if (k >= 1) {
          if (oldFrame) { oldFrame.pts.visible = false; oldFrame.pts.userData.fade = 1; }
          newFrame.pts.userData.fade = 1;
          it.transition = null;
        }
      } else {
        clip.frames[clip.idx].pts.userData.fade = 1;
      }
    }
  }

  /** 切 clip。restart=true 时从头播（即使已经是当前 clip）。 */
  playClip(id, name, opts = {}) {
    const it = this.getRec(id);
    if (!it || !it.clips || !it.clips[name]) {
      console.warn(`[layout] playClip: ${id} 没有 clip "${name}"`);
      return false;
    }
    if (it.activeClip === name && !opts.restart) return true;
    const clip = it.clips[name];
    clip.idx = 0; clip.acc = 0; clip.last = undefined; clip.done = false;
    it.activeClip = name;
    return true;
  }

  /** 查询 clip 是否已播完（单次 clip 用）。 */
  clipDone(id, name) {
    const it = this.getRec(id);
    const clip = it && it.clips && it.clips[name || it.activeClip];
    return !!(clip && clip.done);
  }

  get(id) { const it = this.items.find(x => x.pr.id === id); return it && it.pts; }
  getRec(id) { return this.items.find(x => x.pr.id === id) || null; }

  /** 调试用永久隐藏（?hide=A,B）。记在 hidden 里，后续 applyClarity/updateFrames 都不会再点亮。 */
  hide(ids) {
    const want = ids instanceof Set ? ids : new Set(ids);
    for (const id of want) this.hidden.add(id);
    for (const it of this.items) {
      if (!it.pts) continue;
      if (want.has(it.pr && it.pr.id)) { it.pts.visible = false; it.pts.userData.wantVisible = false; }
    }
    return [...this.hidden];
  }

  // 世界打开：按 visibleFromClarity 出现/消失。以后加新通道就在这里加。
  // 多帧物件（带 clips 的 owner 及其帧）交给 updateFrames，这里跳过。
  applyClarity(c) {
    this.clarity = c;
    for (const it of this.items) {
      if (!it.pts) continue;
      if (it.clips) {
        // owner：立即按 clarity 决定显隐（不等下一帧 updateFrames），帧号仍由它推进
        const vis = it.pr.visible !== false
          && !this.hidden.has(it.pr.id)
          && c + 1e-6 >= (it.pr.visibleFromClarity ?? 0);
        for (const cl of Object.values(it.clips)) for (const f of cl.frames) f.pts.visible = false;
        const clip = it.clips[it.activeClip];
        if (clip && clip.frames[clip.idx]) clip.frames[clip.idx].pts.visible = vis;
        continue;
      }
      if (it.pr.visible === false) continue;      // 显隐交给剧情状态机（C 的手机）
      if (this.hidden.has(it.pr && it.pr.id)) { it.pts.visible = false; it.pts.userData.wantVisible = false; continue; }  // ?hide 优先
      const th = it.pr.visibleFromClarity ?? 0;
      // wantVisible = "这一层**该不该**由可见性系统点亮"；真正画不画还要 AND 上 fade
      // （蒙皮 NPC 没上场时 fade=0，见 updateFrames 里那道门）。分开存的原因：
      // 世界清晰度一变这里就会重写 visible，如果它同时管 fade，两边会互相打架。
      it.pts.userData.wantVisible = c + 1e-6 >= th;
      it.pts.visible = it.pts.userData.wantVisible;
    }
  }
}
