// R9：lab 完整参考系统运行时（vendored lab 源码 + 内嵌完整资产）
//   GLTFLoader(embed base64) → lab buildRigInfo/buildClipDB → loadClipPack 全部 25 clips →
//   候选 D LayeredCandidate（blendspace + 惯性 + 遮罩 + IK 脚锁）→ lab skeleton 骨矩阵。
// 旧精简实现（mocap/labRig.js、lab-xbot.js）不再使用。
import * as THREE from 'three';
import {
  loadCharacterEmbedded, loadPointCloudEmbedded, cloneCharacter,
} from './lab/rig.js';
import { Pose } from './lab/mathpose.js';
import { enrichClip } from './lab/anim.js';
import { loadClipPack } from './lab/clipjson.js';
import { restWorldQuats } from './lab/ik.js';
import { LayeredCandidate } from './lab/layered.js';
import {
  LAB_GLB, LAB_MANIFEST_ENTRY, LAB_PC_META, LAB_POINTS, LAB_CLIP_INDEX, LAB_CLIP_FILES,
  b64ArrayBuffer, b64U8, b64F32,
} from './lab/data/lab-soldier.js';

let _boot = null;

/** 外部 clip 归类（与 lab main.js 相同，不靠文件名约定）。 */
function classifyClip(name, clip) {
  const n = String(name).toLowerCase();
  const sp = clip.naturalSpeed || 0;
  if (/stop|halt|brake/.test(n)) return 'stop';
  if (/turn|veer|pivot|circle/.test(n)) return 'turn';
  if (/idle|stand|breath/.test(n)) return 'idle';
  if (/run|jog|sprint/.test(n) || sp >= 1.9) return 'run';
  if (/slow/.test(n)) return 'walk';
  if (sp > 0.2) return 'walk';
  return 'idle';
}

function pickClips(db) {
  const byName = {};
  for (const k of db.order) byName[k.toLowerCase()] = db.clips[k];
  const find = (re) => db.order.map((n) => db.clips[n]).find((c) => re.test(c.name));
  const idle = byName.idle || find(/idle|stand|breath/i);
  const walk = byName.walk || find(/walk/i);
  const run = byName.run || byName.jog || find(/run|jog|sprint/i);
  const fallback = db.order.map((n) => db.clips[n]).sort((a, b) => (a.naturalSpeed || 0) - (b.naturalSpeed || 0));
  return {
    idle: idle || fallback[0],
    walk: walk || fallback[Math.min(1, fallback.length - 1)],
    run: run || fallback[fallback.length - 1],
  };
}

/** 内嵌点云（pos/nrm/bi/bw 分开存）→ 40B stride 的等价对象（复用 lab 点云几何/权重约定）。 */
function decodePoints() {
  const count = LAB_PC_META.count;
  const pos = b64F32(LAB_POINTS.pos), nrm = b64F32(LAB_POINTS.nrm);
  const bi = b64U8(LAB_POINTS.bi), bw = b64U8(LAB_POINTS.bw);
  if (pos.length !== count * 3 || nrm.length !== count * 3) throw new Error('lab points 尺寸不一致');
  return { count, pos, nrm, bi, bw };
}

/** 启动完整 lab 运行时（幂等；首次解析 GLB/25 clips）。 */
export function initLabFull() {
  if (!_boot) {
    _boot = (async () => {
      // 1) 完整 xbot.glb → lab buildRigInfo（真实 rest/bind，不自己重算）
      const glbBuffer = b64ArrayBuffer(LAB_GLB);
      const char = await loadCharacterEmbedded(glbBuffer, LAB_MANIFEST_ENTRY);
      for (const name of char.db.order) enrichClip(char.info, char.db.clips[name]);
      const clips = pickClips(char.db);
      const base = new Pose(char.info);
      base.copyFrom(clips.idle ? clips.idle.frames[0] : char.restPose);
      const restWorldQ = restWorldQuats(char.info, base);
      const fwd = String(LAB_MANIFEST_ENTRY.forward || '+Z').trim().toUpperCase();
      const modelFlip = fwd.startsWith('+') ? Math.PI : 0;
      const fwdSign = fwd.includes('-') ? -1 : 1;      // R12：soldier forward -Z（xbot +Z）

      // 2) 完整 clips-cmu（25 条）→ loadClipPack（lab 原逻辑，内嵌文件）
      const rt = {
        info: char.info, char, clips, restPose: char.restPose, restWorldQ, base,
        height: LAB_MANIFEST_ENTRY.height || 1.809, modelFlip, fwdSign,
        preheatActions: false,          // act1 只走路：跳过上层动作预热（代码保留）
      };
      rt.library = [
        { clip: clips.idle, kind: 'idle' },
        { clip: clips.walk, kind: 'walk' },
        { clip: clips.run, kind: 'run' },
      ].filter((x) => x.clip);
      let pack = {};
      try {
        pack = await loadClipPack({ index: LAB_CLIP_INDEX, files: LAB_CLIP_FILES }, char.info, char);
      } catch (e) {
        console.warn('[lab] clips-cmu 加载失败（仅用 glb 内置 clip）', e && e.message);
      }
      let extra = 0;
      // R12：soldier 的 rest/bind 与 xbot 不同，CMU clip 是 xbot 重定向结果；
      // 按其骨名套到 soldier 上会让姿势躺倒（同一 mixamorig 名但 rest quat 不同）。
      // 加载入库用于完整性/测试，但 blendspace 只用 soldier 原生 Idle/Walk/Run。
      const extraInLibrary = !/soldier/i.test(String(LAB_MANIFEST_ENTRY.id || ''));
      for (const name of Object.keys(pack)) {
        if (char.db.clips[name]) continue;
        const c = pack[name];
        enrichClip(char.info, c);
        char.db.clips[name] = c;
        char.db.order.push(name);
        if (extraInLibrary) rt.library.push({ clip: c, kind: classifyClip(name, c) });
        extra++;
      }
      rt.extraClips = extra;
      rt.extraInLibrary = extraInLibrary;

      // 3) 完整 25k 点云（带法线/4 骨权重）
      const points = decodePoints();

      return { rt, char, points, clipCount: Object.keys(char.db.clips).length, extraClips: extra };
    })().catch((e) => { _boot = null; throw e; });
  }
  return _boot;
}

/**
 * 每个 NPC 的 lab 动画实例：候选 D LayeredCandidate + 克隆骨架（真实 bind/IK）。
 * act1 不使用 lab 的 rootPos/rootYaw 驱动世界坐标（位置/朝向由 NPC 行为层给）：
 * 模型空间姿势由 shader 里的 dir 旋转映射到世界，和之前渲染约定一致。
 */
export function createNPCAnimator(lab, seed = 0.5) {
  const { rt, char } = lab;
  const cand = new LayeredCandidate(rt);
  const clone = cloneCharacter(char);
  const skeleton = clone.skeleton;
  const bones = skeleton.bones;
  const n = rt.info.n;
  return {
    cand, clone, skeleton, bones, n,
    cmd: { speed: 1.1, heading: 90, turnRate: 360, gaze: null, ground: { slopeDeg: 0 } },
    skin: skeleton.boneMatrices,      // lab 蒙皮矩阵（W·inverseBind，模型空间·米）
    seed: seed % 1,
    time: 0,
    ready: false,
  };
}

/** 每帧推进一个 NPC（lab Layered.update → 写入骨架 → skeleton.boneMatrices）。 */
export function stepNPCAnimator(anim, dt, speed, dir, seedPhase = 0) {
  const rt = _boot ? null : null;
  anim.time += dt;
  anim.cmd.speed = Math.max(0, speed);
  // lab 里 heading=+90° 面向 +X（xbot forward +Z + modelFlip），与 act1 的 dir 映射一致
  anim.cmd.heading = dir > 0 ? 90 : -90;
  anim.cmd.turnRate = 360;
  const res = anim.cand.update(dt, anim.cmd);
  const pose = res.pose;
  const info = anim.cand.info;
  const bones = anim.bones;
  for (let b = 0; b < anim.n; b++) bones[b].quaternion.fromArray(pose.q, b * 4);
  const hi = pose.hipsIndex;
  bones[hi].position.copy(pose.hipsPos).divideScalar(info.scale || 1);
  anim.clone.scene.updateMatrixWorld(true);
  anim.skeleton.update();
  anim.skin = anim.skeleton.boneMatrices;
  return res;
}
