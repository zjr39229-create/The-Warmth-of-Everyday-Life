// 摆位工具：把「凳子在哪儿 / 任意静物摆哪儿 / 准星打到了什么」这三件事从 main.js 里拆出来。
//
// 为什么单独一个文件：这三件事共用同一套数学（沿着**场景自己的两条轴**平移、改 uOrigin 同时
// 同步 pr.at、以及"拾取 = 把包围盒中心投到屏幕取最近"），却又和剧情、状态机毫无关系。
// 之前它们散在 main.js 里占 340 行，改一次影子/资产就要在 2200 行里找。
//
// 依赖是**注入**的（见 makePlacementTools 的参数），所以这个文件不 import main、也不知道
// 剧情存在。将来要挪到别的幕里用，把 layout/view/canvas/look 换个实现就行。
//
// ★ 全仓库只有一套"桌面轴"定义：两条轴由 main.js 的 applyShift 那段算出来（桌宽/桌深，
//   贴着场景 44.5° 的朝向），通过 `axes()` 注进来。**别在别处再定义一份** —— 世界 X/Z
//   投到地面那条轴和桌宽差 45°，拖"左右"会斜着走（2026-11-18 用户抓到过）。
import * as THREE from 'three';
import { CONFIG, RIG, UP, postureEye } from '../core/config.js';
import { basisFromYaw } from './layout.js';

/**
 * @param {object} deps
 * @param {object} deps.layout  Layout 实例（用 getRec / items）
 * @param {object} deps.view    相机 View（拾取要投影）
 * @param {HTMLCanvasElement} deps.canvas  主画布（取 W/H）
 * @param {() => object} deps.getLook      取 LookController —— **必须是 getter**：
 *                                         它是 const 且在 main.js 更靠后的行才初始化，
 *                                         模块求值时直接取值会踩 TDZ。
 * @param {() => {u: THREE.Vector3, v: THREE.Vector3}} deps.axes
 *        桌面两条轴（世界方向，单位向量）。boot 里算完之后才有值，所以也是 getter。
 */
export function makePlacementTools({ layout, view, canvas, getLook, axes }) {
  // ---------------------------------------------------------------- 单个物件的摆位
  // 为什么不并进 applyShift：凳子不属于"桌面一组"，它要能被自由摆到空地上任何地方。
  // 但走的是同一套"改 uOrigin + 同步 pr.at"，所以静物的 OBB 影子会自动跟着走
  // （proxy-shadow 每帧用当前 uOrigin 变换缓存的本地 bbox）。
  function makePlacement(key) {
    const base = new THREE.Vector3();
    const U = new THREE.Vector3();       // 桌宽方向（场景轴，不是世界 X）
    const V = new THREE.Vector3();       // 桌深方向
    let rec = null;
    const cfg = () => CONFIG[key] || (CONFIG[key] = {});

    /** 两条"桌面轴"。取自注入的 axes()，取不到才自己按桌子的朝向兜底重建。 */
    function readAxes() {
      const a = axes && axes();
      if (a && a.u && a.u.lengthSq() > 0.5) {
        U.copy(a.u).normalize();
        V.copy(a.v).normalize();
      } else {
        // 兜底：万一 applyShift 那段没跑（启动顺序变了），自己按 yaw 44.5° 重建一次
        const Y = 44.5 * Math.PI / 180;
        U.set(Math.sin(Y), 0, Math.cos(Y)).addScaledVector(UP, -U.dot(UP)).normalize().negate();
        V.crossVectors(UP, U).negate().normalize();
      }
    }

    /** 当前世界位置（面板读数 / 导出 / 座位锚点都用它） */
    function pos(out = new THREE.Vector3()) {
      const s = cfg();
      return out.copy(base)
        .addScaledVector(U, s.u || 0)
        .addScaledVector(V, s.v || 0)
        // z = **竖直方向**（世界 UP）。不能加世界 y：场景地面本身有 7° 倾角，
        // 加 y 会斜着漂走，而且离地高度的读数会跟着变，看不出自己到底抬没抬。
        .addScaledVector(UP, s.z || 0);
    }

    /** 换一件物件当目标：基准 = 它**当前**的 uOrigin。
     *  不能拿 pr.at 当基准 —— 世界坐标烘死的物件（桌、路）at 是 [0,0,0]，
     *  而它的几何本身就在世界坐标里，只有 uOrigin 才是"这件东西现在在哪"。 */
    function retarget(r) {
      if (!r || !r.mat || !r.mat.uniforms || !r.mat.uniforms.uOrigin) { rec = null; return false; }
      rec = r;
      readAxes();
      base.copy(r.mat.uniforms.uOrigin.value);
      return true;
    }

    function apply() {
      const r = rec;
      if (!r) return null;
      const s = cfg();
      const p = pos();
      r.mat.uniforms.uOrigin.value.copy(p);
      if (Array.isArray(r.pr.at)) { r.pr.at[0] = p.x; r.pr.at[1] = p.y; r.pr.at[2] = p.z; }
      // 圆凳转不转看不出来，但将来换方凳/高凳就要用；顺手也把 uBasis 刷成同一套约定
      const { r: rr, f } = basisFromYaw(s.yaw || 0, UP);
      r.mat.uniforms.uBasis.value.set(rr.x, -f.x, UP.x,
                                      rr.y, -f.y, UP.y,
                                      rr.z, -f.z, UP.z);
      // 显隐（只有写了 on 的物件才管）：收起时 OBB 影子跟着消失，因为 proxy-shadow 也看 pts.visible。
      // 注意 pr.visible=false 会让 layout.applyClarity() 跳过它（不再重算 visible），
      // 所以重新打开时必须自己把 pts.visible 点回来 —— 下面这一行就是干这个的。
      if (s.on !== undefined) {
        const on = s.on !== false;
        r.pr.visible = on;
        r.pts.visible = on;
      }
      return p;
    }

    /** 认位 + 把 CONFIG[key] 的偏移应用上去（boot 里调一次；之后面板改值走 apply()） */
    function init() {
      const s = cfg();
      const r0 = layout.getRec ? layout.getRec(s.id) : null;
      if (!retarget(r0)) return null;
      return apply();
    }

    /** 面板读数：位置 / 沿桌宽·桌深的偏移 / 离地高度 / 到眼睛的距离 */
    function info() {
      const s = cfg();
      const p = pos();
      const eye = postureEye({ fwd: 0, drop: 0 });
      return {
        ok: !!rec,
        id: s.id,
        at: p.toArray(),
        u: s.u || 0, v: s.v || 0, z: s.z || 0,   // 相对基准的偏移（就是滑条上的值）
        h: p.dot(UP) - (RIG.ground ? RIG.ground.d : -1.1194034432406412),
        dist: p.distanceTo(eye),
        on: s.on !== false,
      };
    }

    return { pos, apply, init, info, retarget, axes: readAxes, get rec() { return rec; } };
  }

  // ---------------------------------------------------------------- 任意静物的摆位编辑
  /**
   * 比 makePlacement 多两件事 ——
   *   ① **能换目标**：CONFIG.<key>.sel 一变，就重新认基准（位置 / 朝向都以那件物件"现在"为准）；
   *   ② **能列清单**：面板的下拉框从这里拿"场景里所有可摆的静物"。
   *
   * 为什么不做射线拾取：我们的点云没有面、也没有物体 id，pickScene 只能打到 scene 点云上。
   * 所以"拾取"= 把每件物件的**包围盒中心**投到屏幕，取离准星最近的那个。
   * 对这件工具够用，而且不用在渲染管线里加一层 id buffer。
   */
  function makeEditor(key) {
    const inner = makePlacement(key);
    let sel = null;
    const cfg = () => CONFIG[key] || (CONFIG[key] = {});

    /** 场景里"可摆"的物件：非蒙皮、不是 scene、不是多帧 clip 的从属帧、不是每帧被剧情驱动的（车）。
     *
     *  ⚠ 两个坑：
     *   ① layout 里**每一件**道具都带 `clips`（单帧的也有一个 default clip），
     *      只有多帧物件的"从属帧"才没有 —— 所以要留的是**有** clips 的那条记录。
     *   ② 车（role=vehicle）的 uOrigin 每帧由 scene/vehicle.js 重写，在这里拖了也会被盖回去。 */
    function list() {
      const out = [];
      for (const r of layout.items || []) {
        if (!r || r.isRig || !r.pts || !r.mat || !r.mat.uniforms || !r.mat.uniforms.uOrigin) continue;
        if (!r.pr || !r.pr.id || r.pr.id === 'scene') continue;
        if (!r.clips) continue;                      // 从属帧：和它的大哥共用几何，别单独挪
        if (r.pr.role === 'vehicle') continue;       // 每帧被 vehicle.js 驱动，拖不动
        // 换桌之后 T01 本体是**藏起来的老桌备份**（默认走 T01_alt 的扫描桌）。
        // 它的 pr.visible=false，挪了也一动不动 —— 留在清单里只会让人以为工具坏了。
        // 注意别改成"按 pr.visible 过滤"：面板自己的"显示"开关也写这个字段，
        // 真按它过滤，用户一收起某件物件，那件就再也选不回来了。
        if (r.pr.id === 'T01' && layout.getRec('T01_alt')) continue;
        out.push(r.pr.id);
      }
      return out;
    }

    /** 认一个物件当目标：基准 = 它**当前**的 uOrigin，滑条归零，朝向取它当前的绝对 yaw */
    function select(id, keepOn = false) {
      const r = layout.getRec ? layout.getRec(id) : null;
      const ok = !!inner.retarget(r);
      sel = ok ? id : null;
      const s = cfg();
      s.sel = sel;
      s.u = 0; s.v = 0; s.z = 0;
      s.yaw = (ok && r.pr && Number.isFinite(r.pr.yaw)) ? r.pr.yaw : 0;
      if (!keepOn) s.on = true;                      // 换目标时别把它藏起来（boot 时不覆盖 CONFIG）
      return ok;
    }

    /** 准星拾取：选"包围盒中心在屏幕上离准星最近"的那件 */
    function pick() {
      const W = canvas.width, H = canvas.height;
      const focal = (H * 0.5) / Math.tan(view.fov * Math.PI / 360);
      const { fwd, right, up } = view.basis();
      const c = new THREE.Vector3();
      let best = null, bestD = Infinity;
      for (const id of list()) {
        if (!propCenter(layout.getRec(id), c)) continue;
        const q = c.clone().sub(view.eye);
        const z = q.dot(fwd);
        if (z <= 0.05) continue;
        const sx = W * 0.5 + focal * q.dot(right) / z;
        const sy = H * 0.5 - focal * q.dot(up) / z;
        const d = Math.hypot(sx - W * 0.5, sy - H * 0.5);
        if (d < bestD) { bestD = d; best = id; }
      }
      if (best && bestD < Math.min(W, H) * 0.45) { select(best); return best; }
      return null;
    }

    function apply() {
      const s = cfg();
      if (s.sel && s.sel !== sel) select(s.sel);
      return inner.apply();
    }

    function init() {
      const s = cfg();
      if (!select(s.sel || s.id, true)) return null;   // keepOn：别把 CONFIG 里的 on=false 覆盖掉
      return apply();
    }

    function info() {
      const s = cfg();
      const i = inner.info();
      const r = inner.rec;
      const lt = !!(r && r.mat && r.mat.defines && 'LIT' in r.mat.defines);
      return {
        ...i,
        sel: sel || s.sel,
        id: sel || s.id,
        on: s.on !== false,
        yaw: s.yaw || 0,
        lit: lt,
        shadow: !!(r && r.pts && r.pts.userData && r.pts.userData.shadowReceive),
        count: list().length,
      };
    }

    return {
      list, select, pick, apply, init, info,
      pos: (out) => inner.pos(out),
      get rec() { return inner.rec; },
    };
  }

  /** 物件本地包围盒中心 → 世界坐标（每件只算一次）。给"准星拾取"和"对准选中"用。 */
  const _bbCache = new WeakMap();
  function propCenter(rec, out) {
    if (!rec || !rec.pts) return null;
    const g = rec.pts.geometry;
    let bb = _bbCache.get(g);
    if (!bb) {
      const posA = g.getAttribute('position');
      if (!posA || !posA.count) return null;
      const a = posA.array;
      let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
      for (let i = 0; i < posA.count; i++) {
        const x = a[i * 3], y = a[i * 3 + 1], z = a[i * 3 + 2];
        if (x < x0) x0 = x; if (x > x1) x1 = x;
        if (y < y0) y0 = y; if (y > y1) y1 = y;
        if (z < z0) z0 = z; if (z > z1) z1 = z;
      }
      bb = { x: (x0 + x1) * 0.5, y: (y0 + y1) * 0.5, z: (z0 + z1) * 0.5 };
      _bbCache.set(g, bb);
    }
    const u = rec.mat.uniforms;
    out.set(bb.x, bb.y, bb.z).applyMatrix3(u.uBasis.value).add(u.uOrigin.value);
    return out;
  }

  /** 把镜头对准某件物件（瞄"面"的高度，不是地面）。
   *  boot 时调一次只是为了给个起点；真正好用的是面板上的 [对准…] 按钮 ——
   *  启动阶段入场/姿态还会覆盖一次 yaw/pitch，点按钮时那些已经结算完了，才真的钉得住。 */
  function aimAtPoint(p) {
    const look = getLook && getLook();
    if (!look || !look.set) return;
    const e = postureEye({ fwd: 0, drop: 0 });
    const d = p.clone().sub(e);
    const len = Math.max(1e-6, d.length());
    // ⚠ 俯仰必须按**世界 up** 投影算，不能直接用 d.y：世界是 Y 向下、而且 UP ≠ −Y（z 还有 −0.125），
    //   用原始 y 分量会把高差算大一圈（实测 -43°，正确的是 -26°，凳子直接顶到画面边上去）。
    const up = d.dot(UP);
    look.set(Math.atan2(d.x - UP.x * up, d.z - UP.z * up),
             Math.asin(Math.max(-1, Math.min(1, up / len))));
  }

  // ---------------------------------------------------------------- 准星拾取（?pick=1 / ?tune=seat 下按 P）
  // 为什么需要它：scene.bin 是人眼重建的，同一块"黑粒子"没法靠"把凳子拖过去重叠"来定位 ——
  // 屏幕重叠只说明遮挡关系，定不了深度。这里直接做**反投影**：把准星对准那块、按 P，
  // 就把屏幕上那一点对应的场景点找出来，再把它周围一圈离地的点聚成盒子打出去。
  // 拿到盒子就能用 tools/squash_region.py 压平。
  let _pick = null;                 // 最近一次拾取的结果（面板会读它）

  /** 屏幕中心（或给定像素）拾取：找投影落在这个像素附近、且离眼睛最近的场景点。 */
  function pickScene(cx, cy, tolPx = 10) {
    const rec = layout.getRec ? layout.getRec('scene') : null;
    if (!rec || !rec.pts) return null;
    const g = rec.pts.geometry;
    const pos = g.getAttribute('position');
    const n = pos.count;
    const W = canvas.width, H = canvas.height;
    const focal = (H * 0.5) / Math.tan(view.fov * Math.PI / 360);
    const { fwd, right, up } = view.basis();
    const ex = view.eye.x, ey = view.eye.y, ez = view.eye.z;
    let best = -1, bestZ = Infinity, bx = 0, by = 0, bz = 0;
    const arr = pos.array;
    for (let i = 0; i < n; i++) {
      const qx = arr[i * 3] - ex, qy = arr[i * 3 + 1] - ey, qz = arr[i * 3 + 2] - ez;
      const z = qx * fwd.x + qy * fwd.y + qz * fwd.z;
      if (z <= 0.05) continue;
      const sx = W * 0.5 + focal * (qx * right.x + qy * right.y + qz * right.z) / z;
      const sy = H * 0.5 - focal * (qx * up.x + qy * up.y + qz * up.z) / z;
      if (Math.abs(sx - cx) > tolPx || Math.abs(sy - cy) > tolPx) continue;
      if (z < bestZ) { bestZ = z; best = i; bx = arr[i * 3]; by = arr[i * 3 + 1]; bz = arr[i * 3 + 2]; }
    }
    if (best < 0) return null;
    // 以命中点为中心，把 1.0 m 内、离地 >0.04 m 的点收成一个盒子
    const gc = RIG.ground ? -RIG.ground.d : 1.1194034432406412;
    const hh = (x, y, z) => x * UP.x + y * UP.y + z * UP.z + gc;
    const eu = new THREE.Vector3(1, 0, 0).addScaledVector(UP, -UP.x).normalize();   // 仅用于比较（非场景轴）
    const ev = new THREE.Vector3().crossVectors(UP, eu).normalize();
    const bu = bx * eu.x + by * eu.y + bz * eu.z;
    const bv = bx * ev.x + by * ev.y + bz * ev.z;
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity, h0 = Infinity, h1 = -Infinity, cnt = 0;
    for (let i = 0; i < n; i++) {
      const x = arr[i * 3], y = arr[i * 3 + 1], z = arr[i * 3 + 2];
      const pu = x * eu.x + y * eu.y + z * eu.z, pv = x * ev.x + y * ev.y + z * ev.z;
      if ((pu - bu) * (pu - bu) + (pv - bv) * (pv - bv) > 1.0) continue;
      const ph = hh(x, y, z);
      if (ph < 0.04) continue;
      cnt++;
      if (pu < u0) u0 = pu; if (pu > u1) u1 = pu;
      if (pv < v0) v0 = pv; if (pv > v1) v1 = pv;
      if (ph < h0) h0 = ph; if (ph > h1) h1 = ph;
    }
    return {
      hit: [+bx.toFixed(3), +by.toFixed(3), +bz.toFixed(3)],
      hitH: +hh(bx, by, bz).toFixed(3),
      dist: +bestZ.toFixed(2),
      pts: cnt,
      box: cnt ? [+u0.toFixed(2), +u1.toFixed(2), +v0.toFixed(2), +v1.toFixed(2), +h0.toFixed(2), +h1.toFixed(2)] : null,
    };
  }

  function doPick() {
    _pick = pickScene(canvas.width * 0.5, canvas.height * 0.5);
    window.__lastPick = _pick;
    if (_pick) {
      console.log('[pick] 命中', _pick.hit, 'h=' + _pick.hitH, '距离', _pick.dist, 'm');
      console.log('[pick] 周围 1 m 内离地点', _pick.pts, '盒子 u0,u1,v0,v1,h0,h1 =',
                  _pick.box && _pick.box.join(','));
    } else {
      console.log('[pick] 准星没打到任何场景点');
    }
    return _pick;
  }

  // ---------------------------------------------------------------- 出口
  // 两个实例在构造时就建好（boot 之前不调用任何方法，所以 layout 里的物件还没加载也没关系）。
  const seat = makePlacement('stool');     // 孩子那张米色凳子（?tune=seat）
  const edit = makeEditor('pink');         // 任意物件的摆位编辑（?tune=pink）—— 同一套数学

  const stoolPos = (out) => seat.pos(out);
  const applyStool = () => seat.apply();
  const initStool = () => seat.init();
  const stoolInfo = () => seat.info();
  const pinkPos = (out) => edit.pos(out);
  const applyPink = () => edit.apply();
  const initPink = () => edit.init();
  const pinkInfo = () => edit.info();

  /** 对准凳子（凳面高度） */
  const aimAtStool = () => aimAtPoint(stoolPos().addScaledVector(UP, 0.30));
  /** 对准"当前选中的那件物件"（瞄它的包围盒中心，不是地面点） */
  const aimAtPink = () => {
    const c = new THREE.Vector3();
    if (!propCenter(edit.rec, c)) { aimAtPoint(pinkPos()); return; }
    aimAtPoint(c);
  };

  return {
    seat, edit,
    stoolPos, applyStool, initStool, stoolInfo,
    pinkPos, applyPink, initPink, pinkInfo,
    aimAtStool, aimAtPink,
    propCenter, pickScene, doPick,
    /** 最近一次准星拾取（main 的 __act2.lastPick 与面板 decorate 都读它） */
    get lastPick() { return _pick; },
  };
}
