// 相机模型 + 渲染舞台。
// View 只负责"眼睛在哪、看哪、多大视角"，与 three 的相机无关（投影是我们自己算的）。
import * as THREE from 'three';
import { PostFX } from './post.js';
import { OutlinePass } from './outline.js';
import { sampleLitField } from './litfield.js';
import { viewBasis, bearingFrom, angleBetweenDeg } from './view-math.js';
import { CONFIG } from '../core/config.js';

// 位置驱动的环境光每帧复用这一个数组（每帧、每具 NPC 各算一次，别在帧循环里分配）
const _litEnv = [0, 0, 0];
// View.bearingTo / angleTo 的临时方向向量（每帧每件交互物都要算，别分配）
const _tmpDir = new THREE.Vector3();

/** 三通道统一解析：调试接管（*Override，非 null）优先，否则用时间轴给的值。
 *  为什么单开一层而不是"接管时直接写 channels"：时间轴每帧都在写这三个通道，
 *  直接写会被覆盖，而且会把 ramp 的起点污染成调试值（关掉接管后画面回不去）。
 *  统一在读取端 resolve，时间轴和调试面板互不干扰。 */
export function resolveMood(channels) {
  return {
    bright: channels.brightOverride ?? channels.bright ?? 1,
    warmth: channels.warmthOverride ?? channels.warmth ?? 0,
    lift: channels.liftOverride ?? channels.lift ?? 0,
  };
}

export class View {
  constructor(up, eye0, yaw0) {
    this.up = up.clone().normalize();
    this.eyeBase = eye0.clone();
    this.yaw = yaw0;
    this.pitch = 0;
    this.fov = 50;
    this.eye = eye0.clone();
  }

  setPose(eye, yaw, pitch, fov) {
    this.eye.copy(eye); this.yaw = yaw; this.pitch = pitch;
    if (fov !== undefined) this.fov = fov;
  }

  /** 三根轴。**数学都在 gfx/view-math.js**（node 里也能跑，无头剧情台共用同一份公式）。 */
  basis() {
    const b = viewBasis(this.yaw, this.pitch, this.up);
    return {
      fwd: new THREE.Vector3(b.fwd.x, b.fwd.y, b.fwd.z),
      right: new THREE.Vector3(b.right.x, b.right.y, b.right.z),
      up: new THREE.Vector3(b.up.x, b.up.y, b.up.z),
    };
  }

  /** 世界点 → (yaw, pitch)：basis() 的严格逆运算。
   *  ⚠ 旧版用 `d·UP` 量仰角，和 basis()（绕世界 Y）差着 7.19° 的参考系，见 view-math.js 文件头。 */
  bearingTo(p) {
    return bearingFrom(_tmpDir.copy(p).sub(this.eye), this.yaw, this.pitch);
  }

  // 供 director 的 aim 用：k=0 不动，k=1 到位
  easeTo(yaw, pitch, k) {
    let dy = yaw - this.yaw;
    while (dy > Math.PI) dy -= 2 * Math.PI;
    while (dy < -Math.PI) dy += 2 * Math.PI;
    this.yaw += dy * k;
    this.pitch += (pitch - this.pitch) * k;
  }

  /** 视线方向与"眼→p"的夹角（度）。准心判定 / 调试都读这一个数。 */
  angleTo(p) {
    const { fwd } = this.basis();
    return angleBetweenDeg(fwd, _tmpDir.copy(p).sub(this.eye));
  }
}

export class Stage {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({
      canvas, antialias: false, alpha: false, depth: true,
      powerPreference: 'high-performance', preserveDrawingBuffer: false,
    });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    this.renderer.setClearColor(0x050505, 1);
    // 顶点 uniform 预算体检：代理阴影是定长数组（70 胶囊 + 24 OBB ≈ 320 组 vec4），
    // 着色器编译期超了只会"整个材质编不过、画面里那批点直接消失"，很难看出来。
    // WebGL2 规范下限是 256，桌面实测 4095；这里只做一次体检，低于 512 就喊一声。
    {
      const gl = this.renderer.getContext();
      const vu = gl.getParameter(gl.MAX_VERTEX_UNIFORM_VECTORS);
      if (vu && vu < 512) {
        console.warn(`[stage] MAX_VERTEX_UNIFORM_VECTORS = ${vu}：影子/静物 OBB 那组定长 uniform 可能编不过，`
          + '需要调小 src/gfx/materials.js 的 MAX_SH_* 宏（见 README「影子预算」）');
      }
    }
    this.scene = new THREE.Scene();
    // 蒸汽单独一个 scene：它要采样场景深度做软粒子，所以不能和点云一起画
    this.steamScene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);  // 只为了让 three 能渲染
    this.points = [];    // 需要每帧刷 uniform 的点云
    this.post = new PostFX(this.renderer);   // 后期：离屏 + bloom（可 ?post=0 关闭）
    // B：可交互物白 outline（main 每帧把 interact.outlineItems() 塞进来）
    this.outline = new OutlinePass(this.renderer);
    this.outlineItems = [];
    this.outlineEnabled = true;      // B 出 A/B 时用 ?outline=0 关掉
    this.cameraMode = null;          // 第三批：相机页转场（main 里建）
    // 景深焦点锁定的淡入淡出权重（0 = 没锁，1 = 完全锁定），对话时会爬到 1
    this._lockW = 0;
    this._lockT = 0;
    // L2 地面光池：只有场景点云吃这个光（资产已按 rig 烘过 practical）。
    // pos 由 main.js 用 CONFIG.refs.steam 填；gain 0 = 关。
    this.pool = {
      pos: [0, 0, 0],
      colour: [1.0, 0.66, 0.36],
      r: 6.0,
      c: 1.1194034432406412,
      gain: 0,
    };
    // 桌面反弹光（真光源）：位置 = 桌面中心（main.js 按 T01 的世界包围盒填）。
    // 它照亮的是物件的**底面与内侧**（点从桌面往上看），少了这一项，
    // 摆在亮桌上的东西底部一律死平，看起来像"贴"上去的。强度每帧 × mood.bright。
    this.bounce = null;
    // 点溅射阴影图（P3）：由 main.js 创建并挂上来；每帧在 applyUniforms 之前渲一次
    this.shadowMap = null;
  }

  add(pts, role = 'prop') {
    pts.frustumCulled = false;
    if (!pts.userData.role) pts.userData.role = role;
    if (role === 'steam') this.steamScene.add(pts);
    else this.scene.add(pts);
    this.points.push(pts);
    return pts;
  }

  resize(renderScale = 1) {
    const w = innerWidth, h = innerHeight;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5) * renderScale);
    this.renderer.setSize(w, h, false);
    this.canvas.style.width = w + 'px';
    this.canvas.style.height = h + 'px';
    this.post.setSize(this.canvas.width, this.canvas.height);
    this.outline.setSize(this.canvas.width, this.canvas.height);
  }

  // 每帧调用：把 view + 通道值写进所有材质
  /** 把 view + 通道值写进所有点云材质（主渲染与手机取景渲染共用） */
  /**
   * 把 view + 通道值写进所有点云材质（主渲染与手机取景渲染共用）。
   * vp 可以是另一个视口（手机取景 RT）：投影的 focal 必须用该视口自己的高度，
   * W/H 也必须是该视口的尺寸——否则取景画面会被拉伸（第二次渲染必须用它的投影参数）。
   */
  applyUniforms(view, channels, time, vp = null) {
    const w = vp ? vp.w : this.canvas.width;
    const h = vp ? vp.h : this.canvas.height;
    const dpr = vp && vp.dpr !== undefined ? vp.dpr : this.renderer.getPixelRatio();
    const focal = h * 0.5 / Math.tan(view.fov * Math.PI / 360);
    const { fwd, right, up } = view.basis();
    const mood = resolveMood(channels);
    for (const pts of this.points) {
      const u = pts.material.uniforms;
      if (!u || !u.uEye) continue;
      // 粒子统一尺度（LOOK.particles）：按角色给点径/漂移倍率，全部可 URL/面板覆盖
      const PT = CONFIG.particles || null;
      const isSceneMat = !!(pts.material.userData && pts.material.userData.isScene);
      const isNpcMat = !!pts.userData.isNpc;
      if (PT) {
        const sizeMul = isSceneMat ? (PT.sceneSizeMul ?? 1) : (isNpcMat ? (PT.npcSizeMul ?? 1) : (PT.propSizeMul ?? 1));
        if (u.uSizeMul) u.uSizeMul.value = (PT.baseSizeMul ?? 1.1) * sizeMul;
      }
      u.uEye.value.copy(view.eye);
      u.uRight.value.copy(right); u.uUp.value.copy(up); u.uFwd.value.copy(fwd);
      u.uFocal.value = focal; u.uW.value = w; u.uH.value = h; u.uDpr.value = dpr;
      // 不是每个点材质都有全局 uTime：加料/抽纸这类"特效材质"故意不用它（会撞名），
      // 这里必须挡一下，否则每帧都会抛 "Cannot set properties of undefined"
      if (u.uTime) u.uTime.value = time;
      if (u.uFog) {
        u.uFog.value = channels.fog;
        u.uExposure.value = channels.exposure * mood.bright;
        u.uFar.value = channels.far;
        u.uDotPx.value = pts.userData.dotPx ?? 9;
        // NPC 点阵质感：点径 / 颗粒噪声 / 运动散射。
        // 静态道具保持原样 —— 墙、桌、碗"刚"是对的；只有 kind==='npc' 的点云吃这组参数。
        // 参数对象就是 CONFIG.npc 本身（channels.npc 是引用），调参台改一下立刻生效。
        const npc = channels.npc;
        if (npc && pts.userData.isNpc) {
          u.uDotPx.value = npc.dotPx;
          if (u.uGrain) u.uGrain.value = npc.grain;
          if (u.uScatter) u.uScatter.value = pts.userData.scatter ?? 0;
          if (u.uRound) u.uRound.value = npc.round ? 1 : 0;
          // 暗面提亮：全局默认在 CONFIG.npc.ambLift，逐件可用 props.json 的 "ambLift" 覆盖
          // （layout 会把它放进 userData；不写就是全局默认）。0 = 完全关。
          if (u.uNpcLift) {
            const A = pts.userData.ambLift || npc.ambLift || null;
            u.uNpcLift.value = A ? (A.lift ?? 0) : 0;
            u.uNpcLiftLo.value = A ? (A.lo ?? 0.03) : 0.03;
            u.uNpcLiftHi.value = A ? (A.hi ?? 0.22) : 0.22;
            u.uNpcLiftCurve.value = A ? (A.curve ?? 2) : 2;
          }
        }
        if (PT) {
          const dotMul = isSceneMat ? (PT.sceneDotMul ?? 1) : (isNpcMat ? (PT.npcDotMul ?? 1) : (PT.propDotMul ?? 1));
          if (dotMul !== 1) u.uDotPx.value *= dotMul;
        }
        if (u.uDotRatio) u.uDotRatio.value = pts.userData.dotRatio ?? 0;
        // 逐点漂浮：uDrift 是"这件东西的开关"（0 完全静止），uDriftAmp 是全局幅度（米）。
        // 两层乘起来，props.json 的 "drift" 逐件覆盖，channels.driftScale 给 ?drift= 调试用。
        const roleDrift = isSceneMat ? (PT && PT.sceneDrift) ?? 1
          : isNpcMat ? 1
          : (PT && PT.propDrift) ?? 1;
        u.uDrift.value = (channels.drift ?? 1) * (channels.driftScale ?? 1) * (pts.userData.drift ?? 1) * roleDrift;
        if (u.uDriftAmp && channels.driftAmp !== undefined) u.uDriftAmp.value = channels.driftAmp;
        if (u.uFade) u.uFade.value = pts.userData.fade ?? 1;
        // 代理阴影：只有"接收"的物体开（场景/道具），NPC 与补点层不吃
        if (u.uShOn) u.uShOn.value = pts.userData.shadowReceive ? 1 : 0;
      }
      // 静物受光的全局倍率：只作用于"受光 + 接收阴影"的物件（NPC 不接收阴影，天然排除）。
      // 底数存在 pts.userData 里（每件物件自己的 litAmb/litDir/litGain），这里只乘全局层。
      // ⚠ 桌子的 3 张克隆表是 material.clone()，各自持有一份 uniform —— 所以倍率必须每帧刷，
      //   不能只在创建时算一次。
      if (u.uLEnv && pts.userData.shadowReceive && channels.litProp) {
        const LP = channels.litProp;
        u.uLitGain.value = (pts.userData.litGain0 ?? 1) * (LP.gain ?? 1);
        u.uLDir.value = (pts.userData.litDir0 ?? 1) * (LP.dir ?? 1);
        if (u.uLSheen) u.uLSheen.value = (pts.userData.litSheen0 ?? 0) * (LP.sheen ?? 1);
        if (pts.userData.litEnv0) u.uLEnv.value.copy(pts.userData.litEnv0).multiplyScalar(LP.env ?? 1);
        // 半球环境（2026-11-19）：把"一整块常量环境光"拆成"朝上/朝下两种环境色"。
        // 上下两个颜色 = 这件物件自己的 uLEnv × 全局倍率，所以每件的底色不被抹平。
        if (u.uLHem) {
          const H = LP.hemi || {};
          const env = u.uLEnv.value;
          const up = H.up ?? 1.15, dn = H.down ?? 0.55;
          u.uLEnvUp.value.copy(env).multiplyScalar(up);
          u.uLEnvDown.value.copy(env).multiplyScalar(dn);
          u.uLHem.value = H.on === false ? 0 : (H.mix ?? 1);
        }
        if (u.uLAO) u.uLAO.value = LP.ao ?? 1;
        if (u.uLEnvAzK) u.uLEnvAzK.value = (LP.hemi && LP.hemi.azK) ?? 0;
        if (u.uLitDbg) u.uLitDbg.value = LP.dbg || 0;   // 分解视图（0 = 正常）
        if (u.uLWrap) u.uLWrap.value = LP.wrap ?? 0;
        if (u.uLSpecK) { u.uLSpecK.value = LP.specK ?? 0; u.uLSpecP.value = LP.specP ?? 28; }
        if (u.uRimK) u.uRimK.value = LP.rim ?? 0.10;
        if (u.uSheenK) u.uSheenK.value = LP.sheenK ?? 0.60;
        // 桌面反弹光：位置/颜色/强度全在外面算好，这里只搬 uniform。
        // 强度里已经含 mood 亮度，所以吃面提亮时反弹也跟着变强 —— 是真的光源，不是常数。
        if (u.uLBncI && this.bounce) {
          const B = this.bounce;
          u.uLBncP.value.set(B.pos[0], B.pos[1], B.pos[2]);
          u.uLBncC.value.set(B.colour[0], B.colour[1], B.colour[2]);
          u.uLBncI.value = (B.gain || 0) * mood.bright;
          u.uLBncF.value = B.falloff || 1.5;
        }
      }
      // ---- 会走的蒙皮 NPC：环境项按**这一帧的位置**实时算（props 写 litLive 才开）----
      // 和上面那块的分工：上面是"静物按全局倍率刷自己烘死的底数"，这块是"人走到哪、亮到哪"。
      // 参数对象在 layout 建实例时准备好（逐件覆盖用 Object.create 挂在 CONFIG.litLive 上，
      // 所以调参台拖全局默认值时，这一具也会立刻跟着变 —— 不用重建、不用重启）。
      // 注意这里**不碰** shadowReceive 的物件：静物已经有烘焙 AO 和 litProp 那套倍率，
      // 两套同时写 uLEnv 会互相打架（谁后写谁赢，表现为"调什么都没反应"）。
      if (u.uLEnv && pts.userData.litCfg && pts.userData.litAnchor && !pts.userData.shadowReceive) {
        const C = pts.userData.litCfg;
        if (C.on === false) {
          // 关掉 = 退回静态 uLEnv（A/B 用）。⚠ 半球三项必须一起回退：
          //   着色器里 uLHem=1 时读的是 up/down 那两个混合色，**根本不读 uLEnv** ——
          //   只把 uLEnv 清零、留着上一帧的 up/down，画面会"看起来没关掉"（实测踩过）。
          const e0 = pts.userData.litEnv0;
          if (e0) {
            u.uLEnv.value.copy(e0);
            if (u.uLEnvUp) {
              u.uLEnvUp.value.copy(e0).multiplyScalar(1.15);
              u.uLEnvDown.value.copy(e0).multiplyScalar(0.55);
              u.uLHem.value = 0;
            }
          }
          if (u.uLGndK) u.uLGndK.value = 1;
          if (u.uLSpecK) { u.uLSpecK.value = 0; }
          if (u.uLDir) u.uLDir.value = 1;
          if (u.uLitGain) u.uLitGain.value = 1;
          if (u.uLWrap) u.uLWrap.value = 0;
        } else {
          sampleLitField(pts.userData.litAnchor, C, _litEnv);
          u.uLEnv.value.set(_litEnv[0], _litEnv[1], _litEnv[2]);
          if (u.uLEnvUp) {
            const upK = C.up ?? 1.2, dnK = C.down ?? 0.45;
            u.uLEnvUp.value.copy(u.uLEnv.value).multiplyScalar(upK);
            u.uLEnvDown.value.copy(u.uLEnv.value).multiplyScalar(dnK);
            u.uLHem.value = C.hemi ?? 1;
          }
          if (u.uLEnvAzK) u.uLEnvAzK.value = C.azK ?? 0;
          // 接触暗部（逐点在着色器里按离地高度算，这里只给强度和高度）
          if (u.uLGndK) { u.uLGndK.value = C.gndK ?? 1; u.uLGndR.value = C.gndR ?? 0.6; }
          if (u.uLWrap) u.uLWrap.value = C.wrap ?? 0;
          if (u.uLDir) u.uLDir.value = C.dir ?? 1;
          if (u.uLitGain) u.uLitGain.value = C.gain ?? 1;
          if (u.uLSheen) u.uLSheen.value = C.sheen ?? 0;
          if (u.uLSpecK) { u.uLSpecK.value = C.specK ?? 0; u.uLSpecP.value = C.specP ?? 28; }
          // 分解视图跟着 ?tune=lit / ?litdbg=N 走：1 环境 2 直射 3 AO…（调这台时看分量）
          if (u.uLitDbg) u.uLitDbg.value = channels.litProp ? (channels.litProp.dbg || 0) : 0;
        }
      }
      // 地面湿反射：只有 scene 接（贴地判定在着色器里，按离地高度）
      if (u.uReflOn) u.uReflOn.value = (pts.material.userData && pts.material.userData.isScene) ? 1 : 0;      // L2 地面光池：只有 scene 材质（layout 里打了 isScene 标记）刷新
      if (u.uPoolPos && this.pool && pts.material.userData && pts.material.userData.isScene) {
        const pool = this.pool;
        u.uPoolPos.value.set(pool.pos[0], pool.pos[1], pool.pos[2]);
        u.uPoolColour.value.set(pool.colour[0], pool.colour[1], pool.colour[2]);
        u.uPoolR.value = pool.r;
        u.uPoolC.value = pool.c;
        // 光池跟着暖度一起变强：越暖，灶台的光铺得越开
        u.uPoolGain.value = pool.gain * (0.55 + 0.9 * mood.warmth);
      }
      // 资产暖化：非 scene 的材质（NPC / 桌 / 凳 / 道具）跟着暖度推暖
      if (u.uAssetWarm && !(pts.material.userData && pts.material.userData.isScene)) {
        u.uAssetWarm.value = 0.5 * mood.warmth;
      }
      if (u.uSteam) {
        u.uSteam.value = channels.steam ?? 0;
        if (u.uFar) u.uFar.value = channels.far;
      }
    }
  }

  frame(view, channels, time) {
    const cameraMode = this.cameraMode?.active ? this.cameraMode : null;
    const cameraNow = cameraMode ? performance.now() : 0;
    cameraMode?.update(cameraNow, view);
    // 点溅射阴影图必须先渲：它写的是"本帧的"光空间深度，applyUniforms 之后才用得上。
    if (this.shadowMap) this.shadowMap.update();
    this.applyUniforms(view, channels, time);
    // L1 暖光通道（整体暖光 / 吃面渐变 / 结尾推镜）
    if (this.post && this.post.setWarmth) {
      const m = resolveMood(channels);
      this.post.setWarmth(m.warmth, m.lift);
    }
    // 景深（P1–P2）：焦点距离。四种来源，优先级从高到低：
    //   lock  —— NPC 对话 / 特写：焦点死跟一个世界点，虚化再放大（CONFIG.dof.lock）
    //   bowl  —— 死锁到 channels.dofTarget（碗），结尾凝视时会被换成灶口；
    //   fixed —— 写死米数，出图最稳；
    //   auto  —— 跟俯仰走（默认）：低头看碗对到碗（~0.6 m），抬头看街对到街上（farDist）。
    // 注意 auto **不是**自动对焦：它不读深度、不找"最近的东西"，只是把俯仰角映射成距离。
    // 为什么必须有 auto：锁死碗的实距时，一抬头整条街全糊 —— 那是"眼睛坏了"，不是景深。
    if (this.post && this.post.setDofFocus) {
      this.post.setDepthRange(0.1, channels.far);
      const D = channels.dof;
      if (D) {
        const e = view.eye;
        const t = channels.dofTarget;
        const dTarget = t ? Math.hypot(t[0] - e.x, t[1] - e.y, t[2] - e.z) : D.dist;

        // ① 锁定优先：盖掉下面三种模式
        const L = channels.dofLock;
        const locked = !!(L && L.at);
        let fd = D.dist;
        if (locked) {
          fd = Math.hypot(L.at[0] - e.x, L.at[1] - e.y, L.at[2] - e.z);
        } else if (D.mode === 'bowl') {
          fd = dTarget;
        } else if (!D.mode || D.mode === 'auto') {
          // 低头为正（pitch = -25° 就是低头 25°）；两档之间用对数插值，和人眼的感知一致
          const down = -view.pitch * 180 / Math.PI;
          const a = D.pitchNear ?? 7, b = D.pitchFar ?? 40;
          const k = Math.min(1, Math.max(0, (down - a) / Math.max(1e-3, b - a)));
          const s = k * k * (3 - 2 * k);
          // nearDist > 0 = 直接用这个米数；0/没写 = 跟着"眼→碗"的实时距离走
          const near = Math.max(0.2, (D.nearDist > 0 ? D.nearDist : dTarget) || 0.6);
          const far = Math.max(near, D.farDist ?? 10);
          fd = Math.exp(Math.log(near) * s + Math.log(far) * (1 - s));
        }
        // ③ 显式"钉死"权重（2026-11-22）：pin 0 → 完全用上面算出来的距离；
        //    pin 1 → 完全钉在 pinDist。中间在对数空间插值 —— 两条都是**合法的焦点距离**，
        //    所以不会像以前 nearDist=farDist 的暗号那样，松开时穿过 0.2 m 的夹子再硬跳。
        //    （第 2 口实测：旧写法 0.20 → 0.43，+112% 一帧跳变；新写法全程单调）
        const pin = Math.min(1, Math.max(0, D.pin ?? 0));
        if (pin > 0) {
          const pinD = Math.max(0.2, D.pinDist ?? 1.15);
          fd = Math.exp(Math.log(fd) * (1 - pin) + Math.log(pinD) * pin);
        }
        this.post.setDofFocus(fd);

        // ② 锁定权重 0..1：焦点"啪"地切过去很假，虚化放大也要一起渐变。
        //    用独立时钟（performance.now）而不是剧情时间 —— 对话中途暂停时不该卡在半路。
        const now = performance.now();
        const dt = this._lockT ? Math.min(0.1, (now - this._lockT) / 1000) : 1 / 60;
        this._lockT = now;
        const want = locked ? 1 : 0;
        const lk = D.lock || {};
        const tau = Math.max(0.02, want > this._lockW ? (lk.inTime ?? 0.35) : (lk.outTime ?? 0.6));
        this._lockW += (want - this._lockW) * Math.min(1, 1 - Math.exp(-3 * dt / tau));
        if (!want && this._lockW < 1e-3) this._lockW = 0;
        const gain = (locked && L.gain) || lk.gain || 1.6;
        if (this.post.setDofRadScale) this.post.setDofRadScale(1 + (gain - 1) * this._lockW);

        // 相机页取景走另一条渲染（phoneRT，不经 PostFX）—— 世界景深这时必须让位，
        // 否则会和合成里那个屏幕矩形外的均匀模糊叠成"糊两次"。
        this.post.setDofEnabled(D.enabled !== false && !cameraMode);
      }
    }
    // 取景和转场时钟也服务于直出模式。
    if (cameraMode) {
      cameraMode.renderViewfinder(this.renderer, this.scene, this.points,
        (v, vp) => this.applyUniforms(v, channels, time, vp), view);
      cameraMode.updatePost(cameraNow, view);
    }
    // 出图：默认走后期（离屏 + bloom）；?post=0 时严格直出，供 A/B 对比
    const hasSteam = !!(this.steamScene.children.length && (channels.steam ?? 0) > 0.001);
    if (this.post && this.post.enabled) {
      // B：先把可交互物画进 mask，再交给合成 pass 做 1px 白 outline
      let outline = null;
      if (this.outlineItems.length && this.outlineEnabled) {
        this.outline.render(this.outlineItems);
        outline = { texture: this.outline.texture, texelX: this.outline.texelX, texelY: this.outline.texelY };
      }
      this.post.setFlash(cameraMode?.flash ?? 0);
      const cameraFx = cameraMode ? {
        dof: cameraMode.dof, phoneRect: cameraMode.phoneRectUV(view),
        dark: cameraMode.dark, bloomMul: cameraMode.bloomMul,
      } : null;
      this.post.render(this.scene, this.camera, hasSteam ? this.steamScene : null, { outline, time, cameraFx });
      cameraMode?.renderBirdsOverlay(this.renderer);
    } else {
      this.renderer.setRenderTarget(null);
      this.renderer.render(this.scene, this.camera);
      // 直出时蒸汽走真深度测试（有遮挡；没有软边，仅作 A/B 兜底）
      if (hasSteam) {
        for (const o of this.steamScene.children) {
          const u = o.material && o.material.uniforms;
          if (u && u.uUseDepth) u.uUseDepth.value = 0;   // 直出：不做深度采样
        }
        this.renderer.render(this.steamScene, this.camera);
      }
    }
  }
}
