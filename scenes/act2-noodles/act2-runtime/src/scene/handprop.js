// 手里的小挂件（目前的用途：NPC 掏手机）。
//
// 为什么不做成"蒙皮的一部分"：
//   npc_phone_01 那种手机是**烘在 GLB 里**的（100% 权重绑在 Hand.R 上，跟着手一起蒙皮）。
//   那要求建模方交付一份带挂件的 GLB。卫衣小伙这份没有挂件，再让对方回炉不值当 ——
//   而且他"掏出手机 / 收回兜里"这件事需要手机**能消失**，蒙在网格里反而做不到。
//
// 做法：一个独立的 Points，几何是**手骨空间里**的一块板；每帧把 Hand.L 的世界矩阵
//   乘上 NPC 自己的 uBasis / uOrigin，喂给这个 Points 的 uBasis / uOrigin。
//   于是它天然跟着手走（含手指动作），而位置/朝向/尺寸都能在 props.json 里调。
//
// 显隐：由 motion 给的权重（loiter.phoneW）驱动 uFade —— 复用"逐点丢弃"那套淡入淡出，
// 不引入半透明混合，和"不透明点云 + 写深度"的渲染约定一致。
import * as THREE from 'three';
import { makePointMaterial } from '../gfx/materials.js';
import { CONFIG } from '../core/config.js';

// 一块直板手机的默认尺寸（米）：7.2 × 15.0 × 0.8 cm，采样间距 12 mm。
const SIZE = { w: 0.072, h: 0.150, d: 0.008, step: 0.012 };
// 屏幕 / 机身的反照率。屏幕给得很亮：夜景里它要能读成"一块发光的板"。
const SCREEN = [0.86, 0.90, 0.97];
const BODY = [0.10, 0.10, 0.12];

const LNLO = -7.824046, LNSC = 5.703782;
/** 世界尺寸（米）→ aPacked.a 的 t 字节（和点云 bin 用的是同一套对数刻度） */
function sizeByte(m) {
  const t = (Math.log(m) - LNLO) / LNSC;
  return Math.max(0, Math.min(255, Math.round(t * 255)));
}

/** 在"手机自己的空间"里铺点：x 宽 / y 长 / z 厚（屏幕朝 +z）。 */
function buildPhoneGeometry(opt = {}) {
  const w = opt.w ?? SIZE.w, h = opt.h ?? SIZE.h, d = opt.d ?? SIZE.d, step = opt.step ?? SIZE.step;
  const pos = [], col = [];
  const push = (x, y, z, c) => { pos.push(x, y, z); col.push(c[0], c[1], c[2]); };
  const nx = Math.max(2, Math.round(w / step));
  const ny = Math.max(2, Math.round(h / step));
  for (let i = 0; i <= nx; i++) {
    for (let j = 0; j <= ny; j++) {
      const x = -w / 2 + (w * i) / nx;
      const y = -h / 2 + (h * j) / ny;
      push(x, y, d / 2, SCREEN);      // 正面 = 屏幕
      push(x, y, -d / 2, BODY);       // 背面
    }
  }
  // 四条侧边：补一圈，斜着看不会读成一张纸
  const nz = Math.max(1, Math.round(d / step));
  for (let k = 0; k <= nz; k++) {
    const z = -d / 2 + (d * k) / nz;
    push(-w / 2, -h / 2, z, BODY); push(w / 2, -h / 2, z, BODY);
    push(-w / 2, h / 2, z, BODY); push(w / 2, h / 2, z, BODY);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  const packed = new Uint8Array((pos.length / 3) * 4);
  const t = sizeByte(step);
  for (let i = 0; i < pos.length / 3; i++) {
    packed[i * 4 + 0] = Math.round(col[i * 3 + 0] * 255);
    packed[i * 4 + 1] = Math.round(col[i * 3 + 1] * 255);
    packed[i * 4 + 2] = Math.round(col[i * 3 + 2] * 255);
    packed[i * 4 + 3] = t;
  }
  g.setAttribute('aPacked', new THREE.BufferAttribute(packed, 4, true));
  return g;
}

const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scl = new THREE.Vector3();
const _off = new THREE.Vector3();
const _eul = new THREE.Euler();
const _rot = new THREE.Matrix4();

/**
 * @param {object} cfg props.json 里的 `handProp`
 *   { attach: 'Hand.L', offset: [x,y,z]（手骨空间，米）, euler: [rx,ry,rz]（度）, dotPx }
 */
export function makeHandProp(cfg = {}) {
  const geo = buildPhoneGeometry(cfg.size || {});
  const mat = makePointMaterial({ drift: CONFIG.drift });
  mat.uniforms.uDotPx.value = cfg.dotPx ?? 5;
  mat.uniforms.uDotRatio.value = 0;
  const pts = new THREE.Points(geo, mat);
  pts.visible = false;                 // 由 weight 决定，第一帧先不画
  pts.userData = {
    id: `${cfg.id || 'hand'}:prop`,
    dotPx: cfg.dotPx ?? 5,
    dotRatio: 0,
    drift: 0,                          // 手上的东西不飘
    fade: 1,
    role: 'prop',
    shadowReceive: false,
  };
  const attach = cfg.attach || 'Hand.L';
  // space='hand'（默认）朝向跟着手骨走；space='model' 朝向锁定在**模型空间**。
  // 手机用 'model'：屏幕该朝哪儿是"举在胸口看"这件事决定的，和手腕的 roll 无关 ——
  // 跟着手骨走的话，换一套骨架（roll 不同）同一块板会翻到侧面去。
  const modelSpace = cfg.space === 'model';
  const off = new THREE.Vector3().fromArray(cfg.offset || [0, 0.07, 0]);
  const eul = new THREE.Euler(
    ((cfg.euler || [0, 0, 0])[0] * Math.PI) / 180,
    ((cfg.euler || [0, 0, 0])[1] * Math.PI) / 180,
    ((cfg.euler || [0, 0, 0])[2] * Math.PI) / 180,
  );
  const basis3 = new THREE.Matrix3();
  const m4 = new THREE.Matrix4();

  return {
    points: pts,
    /** 实时改挂件的位姿（控制台/调参台用）：offset 米、euler 度，都是**手骨空间**。 */
    set(next = {}) {
      if (next.offset) off.fromArray(next.offset);
      if (next.euler) {
        const e = next.euler;
        eul.set((e[0] * Math.PI) / 180, (e[1] * Math.PI) / 180, (e[2] * Math.PI) / 180);
      }
      return this;
    },
    /** @param sk Skeleton @param uBasis NPC 的 mat3 @param uOrigin NPC 的世界原点 @param weight 0..1 */
    update(sk, uBasis, uOrigin, weight) {
      const i = sk.bone(attach);
      const on = weight > 0.01 && i >= 0;
      pts.visible = on;
      if (!on) return;
      sk.world[i].decompose(_pos, _quat, _scl);
      _rot.makeRotationFromEuler(_eul);
      if (modelSpace) {
        // 朝向只由 euler 决定（模型空间），位置仍然贴着手
        m4.copy(_rot);
        _pos.add(off);
      } else {
        _off.copy(off).applyQuaternion(_quat);              // 手骨空间 → 模型空间
        m4.makeRotationFromQuaternion(_quat).multiply(_rot);
        _pos.add(_off);
      }
      basis3.setFromMatrix4(m4).premultiply(uBasis);        // 模型空间 → 世界
      mat.uniforms.uBasis.value.copy(basis3);
      _pos.applyMatrix3(uBasis).add(uOrigin);
      mat.uniforms.uOrigin.value.copy(_pos);
      pts.userData.fade = Math.min(1, weight);
    },
  };
}
