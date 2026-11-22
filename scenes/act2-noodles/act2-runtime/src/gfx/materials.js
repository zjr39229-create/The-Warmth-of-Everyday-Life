import * as THREE from 'three';

// ---------------------------------------------------------------- 点云
// 点径三级策略：下界守"不漏孔"，上界给每件东西自己的粗细。
//   下界 lo = sPx = focal·scale/z  —— 屏幕上相邻两点的间距（scale 是烘死的采样间距）
//   上界 hi = uDotPx               —— props.json / noodles.json 里每件一个
//   自然值 = 3·sPx                 —— 1×1 过绘，留一点余量
// 于是"近处细、远处粗"是自动的：z 变大 → sPx 变大 → 点跟着变大。
// 把 uDotPx 调得比 sPx 还小也不会碎：引擎会把点径抬回间距，只是"没变细"。
// 蒙皮（骨骼变形）只在 NPC 用：靠 SKIN 宏开关，不蒙皮的材质连这段代码都不会编进去。
// 骨矩阵走 DataTexture（4 列 × N 行 RGBA32F），比 uniform mat4[] 稳（不吃顶点 uniform 预算）。
const SKIN_GLSL = /* glsl */`
#ifdef SKIN
in vec4 aJoints;      // 骨骼索引（u8，未归一化，值域 0..19）
in vec4 aWeights;     // 骨骼权重（u8，归一化到 0..1）
uniform sampler2D uBoneTex;
mat4 boneMat(int i){
  return mat4(texelFetch(uBoneTex, ivec2(0, i), 0),
              texelFetch(uBoneTex, ivec2(1, i), 0),
              texelFetch(uBoneTex, ivec2(2, i), 0),
              texelFetch(uBoneTex, ivec2(3, i), 0));
}
#endif
`;

// 运行时受光的公共着色段（POINT_VERT 与 TRAIL_VERT 共用）。
// 两个 shader 必须用**同一段代码**：残影的颜色是被冻住的姿势算出来的，
// 一旦和本体用两套公式，本体一转身、拖尾的明暗就对不上，看起来像"另一个人的影子"。
//
// 公式与 tools/act2_rig.py 的 shade() 同构（ambient + key·N·L + sign·N·L + rim + practical），
// 数值由 lightrig.js 经 uniform 注入。
const LIT_GLSL = /* glsl */`
#ifdef LIT
in vec2 aNrm;                 // 八面体压缩的法线（u8×2，归一化到 0..1）
in vec2 aRM;                  // 逐点 roughness / metalness（u8×2）。0 = 未设置
#ifdef LIT_AO
in float aAO;                 // 逐点环境光遮蔽（u8，255 = 完全开阔）。tools/bake_ao.py 烘的
#endif
uniform vec3 uLAmb, uLKeyC, uLKeyD, uLSgnC, uLSgnD;
uniform float uLKeyI, uLSgnI;
uniform vec3 uLPracP, uLPracC;
uniform float uLPracI, uLPracF;
uniform float uLitGain;
// 静物专用两项（NPC 用默认值，行为完全不变）：
//   uLEnv  局部环境辐照度（烘焙时用 SH 算出来的"周围一片的反弹光"）。
//          静物贴地、旁边就是亮着的店面，只靠 rig 的 ambient 会暗掉 3~4 倍；
//   uLDir  方向项的整体缩放。点云没有背面剔除，圆柱的前后两层点会叠在同一像素上 ——
//          方向项太强，亮暗两层就变成"椒盐噪点"。静物调到 0.3~0.4 正好：
//          留得住顶部亮/侧面暗，又不至于前后打架。
uniform vec3 uLEnv;
uniform float uLDir;
uniform float uLSheen;
// 白描边/白斑修复（2026-11-22）：rim 从硬编码 0.35 改为可调；sheen 掠射项加总倍率
uniform float uRimK;
uniform float uSheenK;
// ---- 环境：从"一整块常量"升级成"上下半球 + AO"（2026-11-19）----
// 常量环境光的毛病：暗面 = 常数，朝天的面和朝下的面一样亮，所以"暗面没有深浅变化"。
// 这里按法线与世界 up 的夹角在 uLEnvDown / uLEnvUp 之间插值，再用逐点 AO 压凹陷。
// uLHem = 0 时完全等价于旧的 uLEnv（逐像素可回退，便于 A/B）。
uniform vec3 uLEnvUp, uLEnvDown;
uniform float uLHem, uLAO;
// 环境的**水平方向性**（SH 的 L1 项）：真实环境不是各向同性的 —— 物件朝店面那侧
// 吃到的反弹光比朝暗街那侧多。只做上下半球的话，竖直面（圆柱侧面、盒子侧面）
// 的 N·up 全是 0，于是**整个暗面一个亮度**，看着像刷了层漆（用户 2026-11-19 的原话）。
// uLEnvAzK = 0 时完全关掉（回到旧行为）。
uniform vec3 uLEnvAz;
uniform float uLEnvAzK;
uniform vec3 uLUp;            // 世界 up（不能用顶点里的 uUp：那是相机 up，会跟着俯仰歪）
// ---- 接触暗部（2026-11-21，随"位置驱动环境光"一起来）----
// 地面平面 = dot(p, uLGndN) + uLGndD（= 0 在地面上，>0 在地面之上），由 stage 从 rig 写进来
// （lightrig 的 ground.n / ground.d）。离地 uLGndR 米之内把**环境项**压到 uLGndK 倍：
//   · 只压环境（和 AO 同一条路），不动 key/sign 直射 —— 否则脚下会变成一块死黑；
//   · 为什么必须逐点算而不是按物件算：人站在地上时"脚是 0.1 m、头是 1.6 m"，
//     整体乘一个系数等于把整个人一起压暗，看着像曝光变了；
//   · uLGndK = 1 时完全关（默认），所以静物/老资产一个像素都不变。
uniform vec3 uLGndN;
uniform float uLGndD, uLGndK, uLGndR;
// ---- 桌面反弹：真的当点光源算，每一帧由 stage 按桌面亮度和 mood 写进来 ----
// 桌面是场景里最亮的一块平面，物件坐在上面、底面吃到的是桌面打回来的光。
// 少了这一项，物件底部一律死平，看上去像"贴"在桌上而不是"放"在桌上。
uniform vec3 uLBncP, uLBncC;
uniform float uLBncI, uLBncF;
// 分解视图（P0 诊断台）：把光照拆开单独看，不然四个分量糊在画面里只能靠猜。
//   0 = 正常  1 = 环境  2 = 直射  3 = AO  4 = 阴影可见度  5 = 半球因子  6 = 桌面反弹
uniform float uLitDbg;
// 软化 Lambert（wrap）：明暗交界不再是一条硬边。
//   lam = max((N·L + wrap) / (1 + wrap), 0)
// 点云本身就是硬方块，交界再硬切就是"剪纸"。wrap 0.15–0.3 是自然区间，0 = 旧行为。
uniform float uLWrap;
// 高光：归一化 Blinn-Phong。比 GGX 稳（点云法线有噪声，GGX 的窄瓣会闪成噪点），
// 代价也小。uLSpecK = 0 时整段跳过（NPC 用 0，观感不变）。
uniform float uLSpecK, uLSpecP;
vec3 octDecode(vec2 e) {
  vec3 n = vec3(e, 1.0 - abs(e.x) - abs(e.y));
  if (n.z < 0.0) n.xy = (1.0 - abs(n.yx)) * sign(n.xy);
  return normalize(n);
}
/** 世界位置 p、世界法线 nW、反照率 alb、逐点 AO（0..1）→ 受光后的颜色（未乘 exposure/fog） */
vec3 litShade(vec3 p, vec3 nW, vec3 alb, float ao, float shOcc) {
  float lam = max((dot(nW, -uLKeyD) + uLWrap) / (1.0 + uLWrap), 0.0);
  float top = max(dot(nW, -uLSgnD), 0.0);
  vec3 vw = normalize(uEye - p);
  float rim = pow(1.0 - max(dot(nW, vw), 0.0), 3.0) * uRimK;
  // 半球环境：hemi = 0 朝下、1 朝天
  float hemi = clamp(0.5 + 0.5 * dot(nW, uLUp), 0.0, 1.0);
  // 接触暗部：贴地那一段把环境压掉（uLGndK = 1 → 恒等于 1，完全关）
  float hgt = dot(p, uLGndN) + uLGndD;                       // 离地高度（米）
  float gndAO = mix(uLGndK, 1.0, smoothstep(0.0, max(uLGndR, 1e-3), hgt));
  float aoK = mix(1.0, ao, uLAO) * gndAO;
  vec3 envC = mix(uLEnv, mix(uLEnvDown, uLEnvUp, hemi), uLHem) * aoK;
  // 水平方向性：朝"环境亮侧"的面更亮、背过去的更暗 —— 竖直面的暗部靠这一项才有深浅
  envC *= 1.0 + uLEnvAzK * clamp(dot(nW, uLEnvAz), -1.0, 1.0);
  // AO 只乘"环境"，不乘直射光（否则受光面也会被压暗，等于把灯关小）
  // 阴影只衰减**直射光**，环境项不动：这样物件被自己挡住的地方变成"暗"而不是"死黑一片"。
  // 留 15% 的直射残余，是为了让影子里的形体仍然读得出来（纯 0 会变成剪影）。
  float shVis = mix(0.15, 1.0, 1.0 - clamp(shOcc, 0.0, 1.0));
  // 亮反照率粒子：高光/边缘光/环境镜面在白色物体上只会产生彩色闪点（envmap 的绿/粉），压掉
  float albLum = dot(alb, vec3(0.2126, 0.7152, 0.0722));
  float matteK = mix(0.22, 1.0, 1.0 - smoothstep(0.55, 0.90, albLum));
  rim *= matteK;
  vec3 dirC = uLDir * (uLAmb * aoK + (uLKeyC * (lam * uLKeyI) + uLSgnC * (top * uLSgnI + rim)) * shVis);
  vec3 lv = uLPracP - p;
  float pd = max(length(lv), 1e-6);
  float att = 1.0 / (1.0 + (pd / max(uLPracF, 1e-6)) * (pd / max(uLPracF, 1e-6)));
  dirC += uLDir * uLPracC * (uLPracI * max(dot(nW, lv / pd), 0.0) * att) * shVis;
  // 高光（归一化 Blinn-Phong）：形体是"读"出来的 —— 圆柱/圆角靠一条沿曲率走的高光。
  // 粗糙度来自 bin 的两字节（aRM.x），没设置的（0）退回 uLSpecP。
  if (uLSpecK > 0.001) {
    float aa = clamp(aRM.x, 0.0, 1.0);
    float pw = aa > 0.001 ? mix(uLSpecP, 6.0, aa) : uLSpecP;
    vec3 Hk = normalize(-uLKeyD + vw);
    float nh = max(dot(nW, Hk), 0.0);
    dirC += uLKeyC * (uLSpecK * max(uLDir, 0.0) * pow(nh, pw) * lam * shVis);
  }
  // 桌面反弹（uLBncI = 0 时整段跳过，不影响任何老资产）
  vec3 bncC = vec3(0.0);
  if (uLBncI > 0.0005) {
    vec3 bl = uLBncP - p;
    float bd = max(length(bl), 1e-4);
    float batt = (uLBncF * uLBncF) / (uLBncF * uLBncF + bd * bd);
    bncC = uLBncC * (uLBncI * batt * max(dot(nW, bl / bd), 0.0));
  }
  // ---- 诊断：只输出被选中的那一项（外面的 POINT_VERT 会 clamp + 转 sRGB）----
  if (uLitDbg > 0.5) {
    if (uLitDbg < 1.5) return alb * envC * uLitGain;                 // 环境
    if (uLitDbg < 2.5) return alb * dirC * uLitGain;                 // 直射
    if (uLitDbg < 3.5) return vec3(aoK);                             // AO
    if (uLitDbg < 4.5) return vec3(shVis);                           // 阴影（1 = 全亮）
    if (uLitDbg < 5.5) return vec3(hemi);                            // 半球因子
    return alb * bncC * uLitGain;                                    // 桌面反弹
  }
  return alb * (envC + dirC + bncC) * uLitGain;
}
#endif
`;

// ---------------------------------------------------------------- 代理阴影
// 场景点被"骨头胶囊"挡住 sign 光时压暗。胶囊由 scene/proxy-shadow.js 每帧按骨骼位置算好，
// 所有材质**共享同一组 uniform 对象**（改一次全网生效，不用逐材质抄）。
//
// 为什么不用阴影贴图：点云没有面，但也不需要有 —— 胶囊求交是解析的，
// 而且它天然跟着骨骼走（人走路/抬手/坐下，影子自动变），不需要每帧重烘。
//
// 布局：胶囊在 uniform 数组里**按 NPC 分段**，每具固定 SHADOW_STRIDE 个槽。
// 这样着色器可以先拿这具自己的包围球做早退（`continue`），只对真正靠近的点进内层循环 ——
// 于是"每个 NPC 都给影子"不需要付出"每点测 40 个胶囊"的代价。
export const MAX_SH_NPC = 12;                     // 同时投影的 NPC 上限（安全阀，不是挑选）
export const MAX_SHADOW = 144;                    // 胶囊总数上限（= MAX_SH_NPC × SHADOW_STRIDE）
// 每具 12 个槽：10 根骨头 + 1 个"手里那件东西"的代理（撑伞的伞面）+ 1 个余量。
// 撑伞那具的伞面是一个绑在 Hand.R 上的圆盘（球），见 props.shadowDisc。
export const SHADOW_STRIDE = MAX_SHADOW / MAX_SH_NPC;   // 每具占几个槽（=12）
// 接触暗斑的投射物上限（人 + 所有落地/桌面物件）。一个物件 = 一条池记录（中心+半径+落脚平面），
// 所以这个数可以给得比胶囊那边宽裕：新加一件静物只占 1 条，不用改代码。
export const MAX_SH_POOL = 24;
// 静物的投射体：一个物件 = 一个 OBB（本地包围盒 + 它自己的坐标架）。
// 影子的形状因此是"盒子的体积沿光线投到承接面上"，不是一圈圆。
// 2026-11-19 实测 15/16 已贴顶（粉凳×4 + 米色凳×4 + 桌 + 饺子 + 垃圾桶…），抬到 24。
export const MAX_SH_OBB = 24;

// ---------------------------------------------------------------- 点溅射阴影图（P3）
// 光源空间的一张深度图：所有投射静物的点沿光线方向正交投影、按世界尺寸溅射，
// 深度测试留下的就是"最近表面"，承接面再投影进去比深度 —— 影子就是物件自己的剪影。
// 这组 uniform 同样是**模块级共享**（所有点云材质读同一份）。
// 初始纹理是 1×1 的白（= 远平面）；没开图时 uShMapOn = 0，采样根本进不去。
const EMPTY_DEPTH_TEX = (() => {
  const d = new Uint8Array([255, 255, 255, 255]);
  const t = new THREE.DataTexture(d, 1, 1, THREE.RGBAFormat);
  t.needsUpdate = true;
  return t;
})();
export const SHADOW_MAP_U = {
  uShMap: { value: EMPTY_DEPTH_TEX },
  uShMapOn: { value: 0 },
  uShVP: { value: new THREE.Matrix4() },
  uShMapTexel: { value: 1 / 1024 },
  uShMapBias: { value: 0.0018 },
  uShMapSoft: { value: 1.0 },
  // PCSS：半影宽度由「承接面到遮挡体的距离」推出来（近硬远软）
  uShMapPenK: { value: 300 },
  uShMapPenMin: { value: 0.6 },
  uShMapPenMax: { value: 6.0 },
};

export const SHADOW_U = {
  uShN: { value: 0 },                                            // 有效胶囊数（总数）
  uShA: { value: new Float32Array(MAX_SHADOW * 4) },             // xyz = A 端, w = 半径
  uShB: { value: new Float32Array(MAX_SHADOW * 4) },             // xyz = B 端
  // 每具一个自己的包围球（早退用）：xyz = 球心, w = 半径
  uShNpcC: { value: new Float32Array(MAX_SH_NPC * 4) },
  uShNpcK: { value: new Float32Array(MAX_SH_NPC) },              // 这具实际有几个胶囊
  uShNpcN: { value: 0 },                                         // 有效 NPC 数
  // 接触暗斑：xyz = 落脚点（水平中心）, w = 半径；B = 这个物件自己的落脚平面高度
  uShPoolC: { value: new Float32Array(MAX_SH_POOL * 4) },
  uShPoolB: { value: new Float32Array(MAX_SH_POOL) },
  uShPoolN: { value: 0 },
  uShObbOn: { value: 1 },                                      // 0 = 关掉盒子投影（换了点溅射阴影图时）
  // 静物投射体（OBB）：xyz = 世界中心, w = 早退半径；H = 本地半尺寸；X/Y/Z = 本地三轴（世界方向）
  uShObbN: { value: 0 },
  uShObbC: { value: new Float32Array(MAX_SH_OBB * 4) },
  uShObbH: { value: new Float32Array(MAX_SH_OBB * 4) },
  uShObbX: { value: new Float32Array(MAX_SH_OBB * 3) },
  uShObbY: { value: new Float32Array(MAX_SH_OBB * 3) },
  uShObbZ: { value: new Float32Array(MAX_SH_OBB * 3) },
  uShObbSoft: { value: 0.14 },      // 影子边缘的渐变宽度（米）：从物件边往外越来越浅
  uShDir: { value: new THREE.Vector3(0.351, -0.921, 0.170) },    // 指向光源（= −sign.dir）
  // ⚠ 世界 up，**不是**相机 up。顶点里的 uUp 会跟着俯仰一起歪，
  //   用它算"水平距离"会在抬头/低头时把早退球压扁（低头的吃面视角正好中招）。
  uShUp: { value: new THREE.Vector3().fromArray(RIG.up || [0, -1, 0]) },
  uShGroundC: { value: RIG.ground ? -RIG.ground.d : 1.1194034432406412 },  // h(p) = p·up + 这个值 = 离地高度
  uShSoft: { value: 0.11 },
  uShRayLen: { value: 2.0 },
  uShStrength: { value: 0.75 },                                   // 相对压暗上限（亮处按比例）
  uShMinDelta: { value: 0.04 },                                  // 绝对最小亮度差（暗处补到这儿）
  uShPoolOn: { value: 1 },                                       // 接触暗斑开关（整组）
  uShPoolR: { value: 0.16 },                                     // NPC 的暗斑半径（米，水平）
  uShPoolH: { value: 0.19 },                                     // 落脚平面之上多高还算"贴着它"（米）
  uShDebug: { value: 0 },                                        // 1 = 把遮挡率画成品红
};

// ---------------------------------------------------------------- 地面湿反射（运行时 envmap）
// P3 那版是"加载时把反射烘进点的颜色"，结构上有个死穴：烘死之后不吃 exposure / mood 的提亮，
// 于是整段吃面变亮、反射的绝对量却不动，相对占比一路掉到看不见。
// 这里把它改成**顶点里实时查表**：反射方向解析算（地面法线就是世界 up），
// 每点 6 次 equirect 采样，没有新 pass、不占 RT、帧率不变。
//
// 为什么不需要法线/SSR：场景 bin 只有位置 + 颜色，但"湿地"只发生在地面上，
// 而地面的法线是已知常量。所以这条路绕开了"点云没有 G-buffer"这个根本限制。
export const REFL_U = {
  uReflTex: { value: null },                                       // equirect（256×128），加载后替换
  uReflGain: { value: 3.0 },                                       // env 是夜景（均值 ~0.07），×3 才可见
  uReflMaxI: { value: 0.22 },                                      // 强度上限（P3 的 Lead 指标）
  uReflBand: { value: 0.06 },                                      // 只碰离地这么近的点（米）
  uReflFall: { value: 8.0 },                                       // 距离衰减到零的距离（米）
  uReflWetBase: { value: 0.55 },                                   // 湿度底噪（湿的地方反射强）
  uReflE1: { value: new THREE.Vector3(1, 0, 0) },                  // equirect 基（与 tools/make_env_ground.py 一致）
  uReflE2: { value: new THREE.Vector3(0, 0, -1) },
  uReflDebug: { value: 0 },                                        // 1 = 反射贡献画成品红
};

export const POINT_VERT = /* glsl */`
precision highp float;
in vec3 position;
in vec4 aPacked;
${SKIN_GLSL}
uniform vec3 uEye, uRight, uUp, uFwd;
uniform mat3 uBasis;
uniform vec3 uOrigin;
uniform float uFocal, uW, uH, uSizeMul, uDpr, uDotPx, uDotRatio;
uniform float uTime, uDrift, uFog, uExposure, uFade, uFar;
// 逐点漂浮（移植自参考实现 ParticleField 的 uIdle，见 CONFIG.drift）：
//   uDriftAmp 是"当前帧的基础幅度（米）"，CPU 把慢呼吸算进去；
//   uDriftHz / uDriftSpatial 是静态参数，创建材质时由 CONFIG.drift 写入。
uniform float uDriftAmp;
uniform vec3 uDriftHz;
uniform vec3 uDriftSpatial;
uniform vec3 uDriftNear;      // x = 近景保留比例, y = 过渡起点(米), z = 过渡终点(米)
// 颗粒质感（只有 NPC 打开，其余材质保持 0 —— 静态道具就该是"刚"的）：
//   uGrain   每个像素的亮度抖动（0 = 关，1 = ±5%），让颗粒之间"松"开
//   uScatter 运动散射：按概率逐像素丢弃，人走起来像墨点被风带散
uniform float uGrain, uScatter;
// 深层补点：沿视线方向推进几厘米，把"空心"补上（见 makeFillMaterial）。
// 每层用自己的 uViewPush；几何与其它 uniform 与本体共享。
// ⚠ 只往视线方向推是补不了洞的：同一像素上的点推深了还是同一像素、同样大小。
//   必须再横向抖一下（uFillJitter），让副本落到点与点之间的缝里。
uniform float uViewPush;
uniform float uFillJitter;
uniform float uFillSeed;
// L2 地面光池：把灶台 practical 的暖光补到场景点云上（只有 scene 打开，见 layout.js）
uniform vec3 uPoolPos;
uniform vec3 uPoolColour;
uniform float uPoolR, uPoolGain, uPoolC;
// 资产暖化：sign 是冷白，按 rig 烘出来的 NPC 肩/头偏灰蓝；运行时补一点暖，
// 否则"冷灰的人"站在暖地面里会像贴上去的。scene 不吃这个（后处理已经暖过它）。
uniform float uAssetWarm;
// 模型空间的高度裁剪（只在蒙皮物件上用）：低于这个高度的点直接丢弃。
// 用途：老板的长勺要"伸到柜台后面去"——蒙皮的挂件没法在烘焙时切（它在绑定姿势里
// 挂在腰间，切了就整只没了），只能在摆完姿势之后按高度切。柜台沿 ≈ 1.12 m。
uniform float uCutBelow;
// ---- 运行时受光（路线 A 的另一条轨，只对 pr.lit === 'runtime' 的物件开启）----
// 声明的 uniform 与 litShade() 都在下面的 LIT_GLSL 里，本体和残影共用同一段。
// 之所以用 #ifdef：非受光物件（现有 40 个道具 + 场景）的程序必须**逐字节不变**，
// 否则"保底"的那条烘焙路线会被一起改到。
${LIT_GLSL}
// 代理阴影：uShOn 只有"接收阴影"的材质（场景/道具）打开；NPC 自己不吃（自阴影是另一件事）。
#define MAX_SH ${MAX_SHADOW}
#define MAX_SH_N ${MAX_SH_NPC}
#define MAX_POOL ${MAX_SH_POOL}
#define MAX_OBB ${MAX_SH_OBB}
#define SH_STRIDE ${SHADOW_STRIDE}
uniform int uShN, uShNpcN, uShPoolN;
uniform vec4 uShA[MAX_SH];
uniform vec4 uShB[MAX_SH];
uniform vec4 uShNpcC[MAX_SH_N];      // xyz = 这具的包围球心, w = 半径
uniform float uShNpcK[MAX_SH_N];     // 这具实际有几个胶囊
uniform vec4 uShPoolC[MAX_POOL];     // xyz = 落脚点（水平中心）, w = 半径
uniform float uShPoolB[MAX_POOL];    // 这个物件自己的落脚平面高度（沿 UP）
// 静物投射体：一个物件 = 一个 OBB。影子 = 盒子的体积沿光线投到承接面上（形状跟着物件走）。
uniform int uShObbN;
uniform vec4 uShObbC[MAX_OBB];       // xyz = 世界中心, w = 早退半径
uniform vec4 uShObbH[MAX_OBB];       // xyz = 本地半尺寸（已含软边）
uniform vec3 uShObbX[MAX_OBB], uShObbY[MAX_OBB], uShObbZ[MAX_OBB];   // 本地三轴（世界方向）
uniform float uShObbSoft;            // 边缘渐变宽度（米）
uniform vec3 uShDir, uShUp;
uniform float uShSoft, uShRayLen, uShStrength, uShOn;
uniform float uShGroundC, uShMinDelta, uShPoolOn, uShPoolR, uShPoolH, uShDebug;
uniform float uShObbOn;
// 点溅射阴影图（P3）：uShMap = 光源空间最近表面深度，uShVP = 世界 → 光空间
uniform sampler2D uShMap;
uniform mat4 uShVP;
uniform float uShMapOn, uShMapTexel, uShMapBias, uShMapSoft;
uniform float uShMapPenK, uShMapPenMin, uShMapPenMax;
// 地面湿反射（运行时 envmap）：同样只有 scene 打开 uReflOn。
uniform sampler2D uReflTex;
uniform vec3 uReflE1, uReflE2;
uniform float uReflOn, uReflGain, uReflMaxI, uReflBand, uReflFall, uReflWetBase, uReflDebug;
// 竖直拉伸的倾斜阶梯：对反射方向的仰角（= env 查表的 v）做偏移。
// 6 个 tap、中心权重最大 —— 这就是"湿地面把灯拉成竖条"的来源（数值沿用 P3，别乱改）。
const float RE_DV[6] = float[6](0.090, 0.055, 0.025, 0.0, -0.025, -0.055);
const float RE_DW[6] = float[6](0.10, 0.16, 0.22, 0.28, 0.16, 0.08);
float reflHash(vec2 q) {
  return fract(sin(q.x * 127.1 + q.y * 311.7) * 43758.5453);
}
out vec4 vCol;
out float vSeed;          // 每个点的随机种子 [0,1)：片元里做 grain / 散射 dither
const float LNLO = -7.824046, LNSC = 5.703782;
void main(){
  vec3 localP = position;
#ifdef LIT
  // 法线先解码在**模型空间**。蒙皮物件要跟着骨骼转，否则人一换姿势，
  // 高光和明暗还停在绑定姿势上（比位置不同步更刺眼）。
  vec3 nModel = octDecode(aNrm * 2.0 - 1.0);
#ifdef LIT_AO
  float aoV = aAO;                 // 逐点 AO（1 = 开阔）
#else
  float aoV = 1.0;
#endif
#endif
#ifdef SKIN
  {
    mat4 S = mat4(0.0);
    S += aWeights.x * boneMat(int(aJoints.x + 0.5));
    S += aWeights.y * boneMat(int(aJoints.y + 0.5));
    S += aWeights.z * boneMat(int(aJoints.z + 0.5));
    S += aWeights.w * boneMat(int(aJoints.w + 0.5));
    localP = (S * vec4(position, 1.0)).xyz;
#ifdef LIT
    // 骨矩阵是刚体变换，3×3 部分直接当旋转用（无需逆转置）
    nModel = mat3(S) * nModel;
#endif
  }
#endif
  // 柜台遮挡：丢弃柜台沿以下的点。放在蒙皮之后，所以它跟着姿势走，
  // 永远和"柜台沿"对齐，不会因为手抬高就把勺子切短。
  if (uCutBelow > -100.0 && localP.z < uCutBelow) {
    gl_Position = vec4(2.0); gl_PointSize = 0.0; vCol = vec4(0.0); return;
  }
  vec3 p = uBasis * localP + uOrigin;
  float t = aPacked.a;
  float scale = exp(LNLO + t * LNSC);          // 这个点负责的世界尺寸（= 采样间距）
  float ph = fract(sin(dot(position, vec3(12.9898,78.233,37.719))) * 43758.5453) * 6.2831;
  // ph/2π ∈ [0,1)：既当"每个点的种子"（片元 grain/dither），也当参考实现的 aSeedA。
  float seed = ph * 0.15915494;
  vSeed = seed;

  // 状态交叉过渡：按确定性哈希逐点丢弃，不缩小点。
  // 缩点会让点小于采样间距，过渡的 0.25 s 里整碗面会变成雪花。
  // ★ 2026-11-21：比较从 ">" 改成 ">="。fade=0 时本该一个点都不画，但 ph*0.159155
  //   是 float32 的 fract，**真的会取到 0**（sin×43758 落到整数上，概率约千分之一）。
  //   于是"没上场的人"身上总剩十几颗点飘在出生点，用户报的「粒子没有消除干净 /
  //   原地待命」就是这十几颗。">=" 让 uFade=0 时全部丢弃；中间值（0<uFade<1）
  //   的分布不变，逐点溶解的观感一个字都不用改。
  //   ⚠ 这段在 GLSL 模板字符串里，注释里不能出现反引号（会截断字符串）。
  if (uFade < 0.999 && ph * 0.159155 >= uFade) {
    gl_Position = vec4(2.0); gl_PointSize = 0.0; vCol = vec4(0.0); return;
  }

  // 逐点漂浮：幅度按视深给（近景保留 uDriftNear.x，过渡到全幅）。
  // 相位 = seed*31 + t*hz + pos.<轴>*spatial —— 空间项让相邻点同相，
  // 读起来是"整片轻轻流动"；只留哈希项（无空间项）会变成每点各走各的"沸腾"。
  vec3 q0 = p - uEye; float z0 = dot(q0, uFwd);
  float nearK = clamp((z0 - uDriftNear.y) / max(uDriftNear.z - uDriftNear.y, 1e-3), 0.0, 1.0);
  float driftAmp = uDriftAmp * mix(uDriftNear.x, 1.0, nearK);
  if (uDrift * driftAmp > 1e-6) {
    vec3 dr = vec3(
      sin(seed * 31.0 + uTime * uDriftHz.x + position.y * uDriftSpatial.x),
      cos(seed * 23.0 + uTime * uDriftHz.y + position.x * uDriftSpatial.y),
      sin(seed * 17.0 + uTime * uDriftHz.z + position.x * uDriftSpatial.z));
    p += (uDrift * driftAmp) * dr;
  }

  // 深层补点：横向抖一点 + 沿视线推进几厘米。
  //   · 横抖是为了让副本落进点与点之间的缝（只推深是同一像素，补不了洞）；
  //   · 每层用 uFillSeed 错开，三层不会叠成一模一样的图案；
  //   · 深度也随点变化（0.55–1.45×），层与层之间不出摩尔纹。
  if (uViewPush > 1e-4 || uFillJitter > 1e-5) {
    float a1 = fract(sin((seed + uFillSeed) * 91.7) * 43758.5453) - 0.5;
    float a2 = fract(sin((seed + uFillSeed) * 47.3) * 24634.6345) - 0.5;
    p += (uRight * a1 + uUp * a2) * uFillJitter;
    if (uViewPush > 1e-4) p += uFwd * (uViewPush * (0.55 + 0.9 * seed));
  }
  vec3 q = p - uEye;
  float z = dot(q, uFwd);
  if (z <= 0.05) { gl_Position = vec4(2.0); gl_PointSize = 0.0; vCol = vec4(0.0); return; }
  vec2 scr = vec2(uFocal * dot(q,uRight) / z, uFocal * dot(q,uUp) / z);
  gl_Position = vec4(scr.x/(uW*0.5), scr.y/(uH*0.5),
                     clamp((z-0.1)/(uFar-0.1)*2.0-1.0, -1.0, 1.0), 1.0);

  float sPx = uFocal * scale / z;              // 屏幕上相邻两点的间距（物理 px）
  // 上限：uDotRatio>0 时按「点径≈间距的倍数」给（道具清晰度），否则用 uDotPx
  float cap = (uDotRatio > 0.0) ? sPx * uDotRatio * uDpr : uDotPx * uDpr;
  float lo  = sPx * 1.1;                       // 下界：略大于间距，保证不透黑
  float ps  = clamp(uFocal * scale * 3.0 / z, lo, max(cap, lo)) * uSizeMul;
  gl_PointSize = ps;

  // 代理阴影：所有遮挡叠成一个 shOcc（0..1）。
  //   ① 接触暗斑（uShPool*）：**每个投射物一条记录** —— 中心、半径、以及它自己的落脚平面。
  //      近垂直的灯照出来，影子本来就缩在物件底下，平视时整块躲在物件后面等于没有；
  //      这一层不看光线方向，只回答"谁和谁接触了"，所以人站街上、碗放桌上都是同一段代码。
  //   ② 胶囊投影（uShNpc*）：NPC 的骨头串沿光线方向投的影（跟着姿势走）。
  //   ③ 自适应对比度：见下面的注释（放在所有加法项之后）。
  //
  // 遍历顺序"先物件再骨头"：每条记录先用半径做早退，不靠近的点连内层循环都不进。
  float shOcc = 0.0;
  if (uShOn > 0.5) {
    float gH = dot(p, uShUp) + uShGroundC;     // 离地高度（米）
    // 接触暗斑只落在"朝上的承接面"上。
    // 否则一个物件会被自己的暗斑吃掉：凳子 0.30 m 高，暗斑的作用高度 0.19 m，
    // 侧壁整片都在范围内 → 整个凳子直接黑掉（2026-11-18 踩过）。
    // 承接面（地面/桌面）都是朝上的，所以这个判据是物理上站得住的；
    // 场景点没有法线，直接给 1（它们本来就是地面/墙，不做区分反而安全）。
#ifdef LIT
    float upFace = clamp(dot(normalize(uBasis * nModel), uShUp), 0.0, 1.0);
#else
    float upFace = 1.0;
#endif
    // ① 接触暗斑：**相对各自的落脚平面**，不是相对地面。
    //    这一条让"桌面上的碗"自动成立：它的平面在 0.75 m，桌面上 h−0.75≈0 的点就吃它。
    if (uShPoolOn > 0.5 && uShPoolN > 0) {
      for (int k = 0; k < MAX_POOL; k++) {
        if (k >= uShPoolN) break;
        float rel = gH - uShPoolB[k];                 // 离这个物件落脚平面多高
        // 允许负一点点：物件和承接面常常互相咬进去几毫米（碗陷进桌面、桌腿插进地），
        // 卡死在 0 会让承接面整片掉出去，暗斑直接消失。
        if (rel < -0.03 || rel >= uShPoolH) continue;
        float relc = max(rel, 0.0);
        vec4 pc = uShPoolC[k];
        vec3 dh = p - pc.xyz;
        dh -= uShUp * dot(dh, uShUp);                  // 只留水平分量
        float d2h = dot(dh, dh);
        if (d2h >= pc.w * pc.w) continue;
        float gate = 1.0 - smoothstep(uShPoolH * 0.55, uShPoolH, relc);
        shOcc = max(shOcc, upFace * gate * (1.0 - smoothstep(pc.w * 0.35, pc.w, sqrt(d2h))));
      }
    }
    // ② 静物投射体（OBB）：从点出发沿光方向走，看能不能穿过这个盒子 ——
    //    这就是"把物体的体积投到承接面上"，所以影子是物件自己的形状（外加高度带来的偏移），
    //    而不是围着它画的一个圆。纸巾盒和椅子自然就是两个不同大小的影子。
    if (uShObbOn > 0.5 && uShObbN > 0) {
      vec3 dl0 = uShDir;
      for (int k = 0; k < MAX_OBB; k++) {
        if (k >= uShObbN) break;
        vec4 oc = uShObbC[k];
        // 承接面门槛：只有"不高于物件底面"的点才吃它的影 —— 否则物件会把自己整块压黑
        // （点落在盒子上，沿光方向的射线当然会穿回盒子里）。
        if (gH > uShObbH[k].w + 0.03) continue;
        vec3 dc = p - oc.xyz;
        vec3 dch = dc - uShUp * dot(dc, uShUp);
        if (dot(dch, dch) >= oc.w * oc.w) continue;      // 早退
        vec3 ax = uShObbX[k], ay = uShObbY[k], az = uShObbZ[k];
        vec3 pl = vec3(dot(dc, ax), dot(dc, ay), dot(dc, az));    // 点（本地）
        vec3 dl = vec3(dot(dl0, ax), dot(dl0, ay), dot(dl0, az)); // 光方向（本地）
        vec3 inv = 1.0 / (dl + vec3(1e-6));
        vec3 tc0 = (-uShObbH[k].xyz - pl) * inv;
        vec3 tc1 = ( uShObbH[k].xyz - pl) * inv;
        vec3 tmn = min(tc0, tc1), tmx = max(tc0, tc1);
        float tn = max(max(tmn.x, tmn.y), tmn.z);
        float tf = min(min(tmx.x, tmx.y), tmx.z);
        if (tf >= max(tn, 0.0)) {
          // 边缘渐变：离物件脚印边界越远越浅（贴着物件最深），和人影的软边同一个观感。
          vec2 q = max(abs(pl.xy) - uShObbH[k].xy, vec2(0.0));
          float occo = 1.0 - smoothstep(0.0, max(uShObbSoft, 1e-3), length(q));
          shOcc = max(shOcc, occo);
        }
      }
    }
    // ③ 胶囊投影（只有 NPC）
    for (int k = 0; k < MAX_SH_N; k++) {
      if (k >= uShNpcN) break;
      vec4 circ = uShNpcC[k];
      vec3 dh = p - circ.xyz;
      dh -= uShUp * dot(dh, uShUp);          // 只留水平分量（世界 up —— 相机 up 会跟着俯仰歪）
      if (dot(dh, dh) >= circ.w * circ.w) continue;
      int cnt = int(uShNpcK[k] + 0.5);
      for (int j = 0; j < SH_STRIDE; j++) {
        if (j >= cnt) break;
        int i = k * SH_STRIDE + j;
        vec3 A = uShA[i].xyz;
        vec3 ab = uShB[i].xyz - A;
        float tt = clamp(dot(p - A, ab) / max(dot(ab, ab), 1e-6), 0.0, 1.0);
        vec3 w = p - (A + ab * tt);
        float t = dot(w, uShDir);
        if (t < 0.0 && t > -uShRayLen) {
          float dp = length(w - uShDir * t);
          shOcc = max(shOcc, 1.0 - smoothstep(uShA[i].w * 0.85, uShA[i].w + uShSoft, dp));
        }
      }
    }
    // ④ 点溅射阴影图（P3）：真剪影 —— 影子就是投射物件的点集沿光线投下来的形状。
    //   每点 4 个 tap（半纹素偏移的 2×2），只有落在图里的点才付这个代价。
    if (uShMapOn > 0.5) {
      vec3 sp = p;
#ifdef LIT
      // 法线偏移：点云是薄壳，不抬一点会自己投自己（自阴影痤疮）。
      // 4 mm 足够，比深度 bias（~13 mm）小一个量级，不会把影子推开。
      sp += normalize(uBasis * nModel) * 0.004;
#endif
      vec4 lc = uShVP * vec4(sp, 1.0);
      vec3 ndc = lc.xyz / max(abs(lc.w), 1e-6);
      vec2 uv = ndc.xy * 0.5 + 0.5;
      if (uv.x > 0.002 && uv.x < 0.998 && uv.y > 0.002 && uv.y < 0.998) {
        float dz = ndc.z * 0.5 + 0.5;          // 承接面自己的光空间深度
        // PCSS 的廉价版：先用 1 个 tap 拿到「这个方向上遮挡体离我多远」，再由它定半影宽度。
        // 贴着物件 → dz≈m → 半影≈0（硬边，接触感强）；离得远 → 半影变宽（虚）。
        // 教科书 PCSS 要先做 blocker 搜索（5×5 起步），顶点着色器里每点 25 次采样做不起；
        // 单 tap 版本在「一个物件投一个影子」的场面里够用，代价只多 1 次采样。
        float m0 = textureLod(uShMap, uv, 0.0).r;
        float pen = clamp((dz - m0) * uShMapPenK, uShMapPenMin, uShMapPenMax) * uShMapSoft;
        float occ = 0.0;
        for (int i = 0; i < 4; i++) {
          vec2 o = vec2((i == 0 || i == 3) ? 1.0 : -1.0, (i < 2) ? 1.0 : -1.0);
          float m = textureLod(uShMap, uv + o * uShMapTexel * pen, 0.0).r;
          // m < dz − bias → 这个方向上有人挡在更靠近光的地方
          occ += step(m + uShMapBias, dz);
        }
        shOcc = max(shOcc, 0.25 * occ);
      }
    }
    // ⚠ 这里**只算遮挡率，不改 c**。压暗必须放到所有"加法项"之后再做：
    //   下面的地面光池是 c += 暖光，如果先乘阴影再相加，影子会被那层暖光重新填满 ——
    //   地面上一条影子都看不见（2026-11-18 踩过，表现为"参数怎么加都看不出来"）。
  }

  // 颜色：两条轨走同一个出口。
  //   LIT（新）：反照率 × 实时算出来的光照 —— 物件可以动、可以换姿势而光照跟得上。
  //   默认（旧）：直接用烘焙进 bin 的最终色 —— 现有 40 个道具与场景全走这条，不许变。
  float fogK = exp(-uFog * max(0.0, z - 1.5));
#ifdef LIT
  vec3 lit0 = litShade(p, normalize(uBasis * nModel), aPacked.rgb, aoV, shOcc);
  // 分解视图：不要乘曝光/雾（否则看不出分量），clamp 后转 sRGB 才读得懂
  vec3 c = (uLitDbg > 0.5) ? pow(clamp(lit0, 0.0, 1.0), vec3(0.4545)) : (lit0 * uExposure * fogK);
#else
  vec3 c = aPacked.rgb * uExposure * fogK;
#endif
  // 补点埋在身体里，光照不进去，按推进深度压暗一点（颜色仍是外层衣服的颜色）
  if (uViewPush > 1e-4) c *= mix(1.0, 0.78, clamp(uViewPush / 0.05, 0.0, 1.0));

#ifdef LIT
  // 环境镜面（sheen）：桌面那层"靠招牌那侧亮、背光侧暗"就来自这里。
  // 旧版是烘死的常量；现在用同一张地面 envmap 采反射方向，所以它跟着场景一起变。
  // 只在 uLSheen > 0 的静物上生效（NPC 是 0，着色与以前完全一样）。
  if (uLSheen > 0.001) {
    vec3 nWs = normalize(uBasis * nModel);
    vec3 Vv = normalize(p - uEye);
    vec3 Rw = Vv - 2.0 * dot(Vv, nWs) * nWs;
    float thS = acos(clamp(dot(Rw, uShUp), -1.0, 1.0));
    float phS = atan(dot(Rw, uReflE2), dot(Rw, uReflE1));
    vec2 uvS = vec2(fract(0.5 + phS * 0.1591549431), 0.5 - thS * 0.3183098862);
    vec3 envS = textureLod(uReflTex, vec2(uvS.x, clamp(uvS.y, 0.0, 0.49)), 0.0).rgb;
    float ndvS = clamp(dot(nWs, -Vv), 0.0, 1.0);
    // 亮反照率抑制 sheen（与 litShade 内 matteK 同义；此处是另一函数作用域，必须本地重算）
    float albLumS = dot(aPacked.rgb, vec3(0.2126, 0.7152, 0.0722));
    float matteK = mix(0.22, 1.0, 1.0 - smoothstep(0.55, 0.90, albLumS));
    float shW = uLSheen * uSheenK * matteK * (0.55 + 0.30 * pow(1.0 - ndvS, 3.0));
    // 逐点材质（bin 的 pad 两字节）：x = roughness, y = metalness。
    // **0 表示"未设置"** —— 老 bin 全为 0，走上面这个沿用至今的风格化常量，
    // 所以已烘的 40 个道具渲染逐字节不变；只有新资产（烘焙时 --rough-metal）才进来。
    //   powder coat  rough≈0.78 → gloss≈0.10 → 0.66 倍反光（更哑，像喷塑）
    //   chrome       rough≈0.34 → gloss≈0.54 → 1.36 倍反光（金属感）
    // uLSheen 仍是每件的主开关（props.json 的 litSheen），这里只做相对调制。
    if (aRM.x > 0.0) {
      float gloss = pow(max(1.0 - aRM.x, 0.0), 1.5);
      shW *= mix(0.55 + 1.10 * gloss, 0.50 + 1.60 * gloss, aRM.y);
    }
    c += envS * shW;
  }
#endif

  // L2 地面光池：把灶台的暖光补到场景点云上（资产已经按 rig 烘过 practical，
  // 场景点云没有 → 所以"灶台的暖"到不了地面，这片暖光就是补这个缺口）。
  // 关键约束：只照低处（h < 0.45 m）。不限高度的话柜台/货架/墙也会被照亮，
  // 会出现"穿墙光"，空间感直接塌掉。
  if (uPoolGain > 0.001) {
    vec3 dp = p - uPoolPos;
    float d2 = dot(dp, dp);
    float w = (uPoolR * uPoolR) / (uPoolR * uPoolR + d2);
    float hgt = dot(p, uUp) + uPoolC;
    w *= 1.0 - smoothstep(0.12, 0.65, hgt);
    c += uPoolColour * w * uPoolGain * exp(-uFog * max(0.0, z - 1.5));
  }

  // 地面湿反射（运行时 envmap 查表）：只碰"贴地"的点。
  // 反射方向 V − 2(V·N)N，N = 世界 up（常量）→ 不需要法线通道，也不需要 SSR 的屏幕空间步进。
  if (uReflOn > 0.5) {
    float rh = dot(p, uShUp) + uShGroundC;                 // 离地高度（米）
    if (abs(rh) < uReflBand) {
      vec3 V = normalize(p - uEye);
      float vn = dot(V, uShUp);
      vec3 Rr = V - 2.0 * vn * uShUp;
      float theta = acos(clamp(dot(Rr, uShUp), -1.0, 1.0));
      float phi = atan(dot(Rr, uReflE2), dot(Rr, uReflE1));
      vec2 uv0 = vec2(fract(0.5 + phi * 0.1591549431), 0.5 - theta * 0.3183098862);
      vec3 e = vec3(0.0);
      for (int k = 0; k < 6; k++) {
        // v 钳在 [0, 0.49]：这张 env 只有 row 0..64（地平线→天顶）有数据，
        // 再往上采就是烘焙时没填的黑行，竖直拉伸的正向 tap 会白白吃掉一半强度。
        e += textureLod(uReflTex, vec2(uv0.x, clamp(uv0.y + RE_DV[k], 0.0, 0.49)), 0.0).rgb * RE_DW[k];
      }
      // Fresnel：0.08 + 0.92·(1−cosθ)^4（掠射才亮）
      float fres = 0.08 + 0.92 * pow(1.0 - abs(vn), 4.0);
      // 湿度：两档低频噪声（湿的地方反射强）
      float wet = uReflWetBase + (1.0 - uReflWetBase) * (
          0.6 * reflHash(floor(p.xz * 1.7)) + 0.4 * reflHash(floor(p.xz * 0.55)));
      float rdist = length(p - uEye);
      float fall = clamp(1.0 - rdist / max(uReflFall, 1e-3), 0.0, 1.0); fall *= fall;
      float inten = uReflMaxI * wet * (0.30 + 0.70 * fres) * fall * uReflGain;
      // 加法有上限：不允许把任何点推过 0.97（P3 的"不产生新的纯白像素"契约）
      vec3 reflAdd = e * inten;
      c += min(reflAdd, max(vec3(0.97) - c, vec3(0.0)));
      if (uReflDebug > 0.5) {
        // 诊断视图（?refl=2）：把反射的贡献叠成品红，底图压暗留一点上下文
        c = c * 0.30 + vec3(1.0, 0.05, 0.85) * clamp(length(reflAdd) * 6.0, 0.0, 1.0);
      }
    }
  }

  // 资产暖化（只有非 scene 的材质）：把冷灰往暖灰推，让 NPC 和暖地面接上
  if (uAssetWarm > 0.001) {
    c *= mix(vec3(1.0), vec3(1.06, 0.99, 0.90), uAssetWarm);
  }

  // 代理阴影·压暗（放在所有加法项之后，见上面的 ⚠）。
  // 自适应对比度：影子"看不看得出来"取决于它和周围的**绝对亮度差**，不是压暗比例。
  // 亮处（吃面时提亮变暖的场面）按 strength 压就够了，不再额外加黑；
  // 暗处（黑地面）按比例压完只剩几个色阶，就补到 uShMinDelta 为止。
  //   want = min( max(lum×strength, minDelta), lum )   // 但不能暗过全黑
#ifndef LIT
  // 场景点云（烘焙色）没有"直射 / 环境"之分，只能整体压暗 —— 保留原来的自适应对比度。
  // 受光物件走另一条：阴影在 litShade() 里**只衰减直射项**，否则会出现
  // "物件被自己的顶面挡住，下半截直接刷黑"（2026-11-19 实测米色凳就是这样）。
  if (shOcc > 0.001) {
    float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
    float want = min(max(lum * uShStrength, uShMinDelta), lum);
    c *= 1.0 - shOcc * want / max(lum, 1e-5);
  }
#endif

  // 诊断视图（?pshadow=2）：把遮挡率叠成品红，底图压暗留一点上下文 —— 用来确认
  // "影子到底落在哪、覆盖了多大一片"，不受曝光/暖度/前后帧差异干扰。
  if (uShDebug > 0.5) c = c * 0.30 + vec3(1.0, 0.05, 0.85) * shOcc;

  vCol = vec4(c, ps > 0.01 ? 1.0 : 0.0);
}`;

// ---------------------------------------------------------------- NPC 粒子拖尾
// 语义：粒子"缓慢出现 → 与本体失去关系 → 冻在出生的绝对坐标（含当时姿势）→ 小幅位移 → 缓慢消失"。
//
// 为什么必须连姿势一起冻：只冻结原点的话，躯干（只有平移）看起来是对的，
// 但手臂/腿这些**相对身体自己在动**的部位，粒子会继续跟着摆 —— 这就是"绑在身上"的观感来源。
//
// 做法：环形缓冲存 K 份**骨骼矩阵块** + 各自的**原点**（4×(N·K) 的一张纹理）。
//   每个粒子按哈希固定绑一格 → 它的出生姿势、出生位置都是定死的，之后只有 drift 的小位移。
//   一格被新采样覆盖时，这一格的粒子 age 归 0、alpha=sin(0)=0 → 看不见跳变。
//
// 颜色：与本体完全一致（同一个 bin、同一套 exposure/fog/暖化），**不提亮**。
export const TRAIL_VERT = /* glsl */`
precision highp float;
in vec3 position;
in vec4 aPacked;
in vec4 aJoints;
in vec4 aWeights;

uniform sampler2D uBoneRing;   // 4 × (N·K)：第 slot 段存"第 slot 次采样时"的姿势
uniform float uBoneN;          // 每段多少根骨
uniform float uTrailK;         // 用了几个格

uniform vec3 uTrailOrigin[8];  // 每一格记录的出生原点
uniform float uTrailAge[8];    // 每一格的年龄 0..1（0 = 刚写下，1 = 即将被覆盖）
uniform vec3 uTrailUp;         // 世界上方（Y 向下，所以是 -Y 方向）
uniform float uTrailDrift;     // 出生后的原地小幅位移（米）
uniform float uTrailRise;      // 其中向上的分量（米）
// 随机化：不加这些，同一格里的粒子会"整批一起出现、一起消失、大小完全一样"，看起来太规整
uniform float uTrailAgeVar;    // 出生/消失时刻错开（0 = 整批同步）
uniform float uTrailAlphaVar;  // 透明度抖动
uniform float uTrailSizeVar;   // 点径抖动
uniform float uTrailDriftVar;  // 漂移距离抖动
uniform float uTrailBirthJitter; // 出生位置抖动（米）：别让整批粒子完全贴合体表
uniform float uTrailSelect;    // 参与拖尾的点比例
uniform float uTrailSize;      // 点径倍率
uniform float uTrailStrength;  // 整体强度（速度 × 淡入淡出）
uniform float uTrailDebug;     // 1 = 纯品红定位图

uniform vec3 uEye, uRight, uUp, uFwd;
uniform mat3 uBasis;
// 受光残影：同一段 litShade（必须放在 uEye 声明之后）
${LIT_GLSL}
uniform float uFocal, uW, uH, uSizeMul, uDpr, uDotPx, uDotRatio, uFar, uExposure, uFog, uTime;
uniform float uAssetWarm;      // 与本体的暖化项一致（applyUniforms 每帧写）
out vec4 vCol;
out float vSeed;

const float LNLO = -7.824046, LNSC = 5.703782;

mat4 boneMat(int i, int slot){
  int r = slot * int(uBoneN + 0.5) + i;
  return mat4(texelFetch(uBoneRing, ivec2(0, r), 0),
              texelFetch(uBoneRing, ivec2(1, r), 0),
              texelFetch(uBoneRing, ivec2(2, r), 0),
              texelFetch(uBoneRing, ivec2(3, r), 0));
}

void main(){
  float ph0 = fract(sin(dot(position, vec3(12.9898,78.233,37.719))) * 43758.5453) * 6.2831;
  float seed = ph0 * 0.15915494;
  vSeed = seed;

  // 固定的参与子集
  float sel = fract(sin(seed * 127.1 + 3.7) * 43758.5453);
  int K = int(uTrailK + 0.5);
  if (sel > uTrailSelect || K <= 0) {
    gl_Position = vec4(2.0); gl_PointSize = 0.0; vCol = vec4(0.0); return;
  }

  // 固定绑一格（不随帧变化）：这一格就是它的"出生时刻"，姿势和位置都从这一格取
  int slot = int(min(float(K - 1), floor(sel / max(uTrailSelect, 1e-4) * float(K) + 1e-4)));

  // 每颗粒子自己的四个随机数：出现/消失时刻、亮度、大小、漂移量
  float r1 = fract(sin(seed * 11.3 + 1.7) * 43758.5453);
  float r2 = fract(sin(seed * 23.9 + 5.3) * 24634.6345);
  float r3 = fract(sin(seed * 47.1 + 9.1) * 38574.2911);
  float r4 = fract(sin(seed * 83.7 + 3.3) * 19341.2387);

  float ageRaw = uTrailAge[slot];       // 整格共享的年龄
  float age = clamp(ageRaw + (r1 - 0.5) * uTrailAgeVar, 0.0, 1.0);
  if (age >= 0.999) { gl_Position = vec4(2.0); gl_PointSize = 0.0; vCol = vec4(0.0); return; }

  // 缓慢出现 / 缓慢消失：sin 两端都是 0
  float alpha = pow(sin(age * 3.14159265), 1.1) * uTrailStrength
              * mix(1.0 - uTrailAlphaVar, 1.0, r2);
  if (alpha < 0.004) { gl_Position = vec4(2.0); gl_PointSize = 0.0; vCol = vec4(0.0); return; }

  // ★ 用出生那一格的骨骼，而不是当前帧的 —— 手臂/腿才不会继续跟着摆
  mat4 S = mat4(0.0);
  S += aWeights.x * boneMat(int(aJoints.x + 0.5), slot);
  S += aWeights.y * boneMat(int(aJoints.y + 0.5), slot);
  S += aWeights.z * boneMat(int(aJoints.z + 0.5), slot);
  S += aWeights.w * boneMat(int(aJoints.w + 0.5), slot);
  vec3 localP = (S * vec4(position, 1.0)).xyz;
#ifdef LIT
  // 用**同一格**的骨骼转法线：拖尾的光照必须停在出生那一刻，
  // 否则本体一抬手，已经在空中的残影会跟着"重新被照亮"。
  vec3 nModel = mat3(S) * octDecode(aNrm * 2.0 - 1.0);
#ifdef LIT_AO
  float aoV = aAO;
#else
  float aoV = 1.0;
#endif
#endif

  // 出生位置 = 出生姿势的点 + 那一格记录的出生原点 → 之后完全定死
  vec3 p = uBasis * localP + uTrailOrigin[slot];

  // 出生位置再抖一点：别让整批粒子完全贴着体表，看起来才不像"一层壳"
  float b1 = fract(sin(seed * 131.7 + 2.1) * 43758.5453) - 0.5;
  float b2 = fract(sin(seed * 157.3 + 6.5) * 24634.6345) - 0.5;
  p += (uBasis * vec3(b1, b2, 0.0)) * uTrailBirthJitter;

  // 出生后的原地小幅位移：一个固定的随机方向（大小也带抖动）+ 轻微上浮
  float d1 = fract(sin(seed *  53.1 + 7.7) * 43758.5453) - 0.5;
  float d2 = fract(sin(seed *  71.3 + 5.1) * 24634.6345) - 0.5;
  float driftDist = uTrailDrift * mix(1.0 - uTrailDriftVar, 1.0 + uTrailDriftVar, r4);
  p += (uBasis * vec3(d1, d2, 0.0)) * (driftDist * age);
  p += uTrailUp * (uTrailRise * age);

  vec3 q = p - uEye;
  float z = dot(q, uFwd);
  if (z <= 0.05) { gl_Position = vec4(2.0); gl_PointSize = 0.0; vCol = vec4(0.0); return; }
  vec2 scr = vec2(uFocal * dot(q, uRight) / z, uFocal * dot(q, uUp) / z);
  gl_Position = vec4(scr.x / (uW * 0.5), scr.y / (uH * 0.5),
                     clamp((z - 0.1) / (uFar - 0.1) * 2.0 - 1.0, -1.0, 1.0), 1.0);

  float t = aPacked.a;
  float scale = exp(LNLO + t * LNSC);
  float sPx = uFocal * scale / z;
  float cap = (uDotRatio > 0.0) ? sPx * uDotRatio * uDpr : uDotPx * uDpr;
  float lo = sPx * 1.1;
  float sizeMul = uTrailSize * mix(1.0 - uTrailSizeVar, 1.0 + uTrailSizeVar, r3)
                * (uTrailDebug > 0.5 ? 1.5 : 1.0);
  gl_PointSize = clamp(uFocal * scale * 3.0 / z, lo, max(cap, lo)) * uSizeMul * sizeMul;

  // 颜色 = 和本体完全一致（同一个 bin + 同一套 exposure/fog/暖化），不提亮。
  // 受光版：用出生那一格的姿势算光照，所以残影和本体在"那一刻"是同一个颜色。
#ifdef LIT
  vec3 c = litShade(p, normalize(uBasis * nModel), aPacked.rgb, aoV, 0.0) * uExposure * exp(-uFog * max(0.0, z - 1.5));
#else
  vec3 c = aPacked.rgb * uExposure * exp(-uFog * max(0.0, z - 1.5));
#endif
  if (uAssetWarm > 0.001) c *= mix(vec3(1.0), vec3(1.06, 0.99, 0.90), uAssetWarm);
  float a = alpha;
  if (uTrailDebug > 0.5) { c = vec3(1.0, 0.05, 0.75); a = 1.0; }
  vCol = vec4(c, a);
}`;

export const TRAIL_FRAG = /* glsl */`
precision highp float;
in vec4 vCol;
out vec4 o;
void main(){
  if (vCol.a < 0.004) discard;
  o = vec4(vCol.rgb, vCol.a);
}`;

export const POINT_FRAG = /* glsl */`precision highp float;
in vec4 vCol;
in float vSeed;
// 颗粒质感（NPC）：grain 亮度抖动 / scatter 运动散射；二者默认 0，静态道具完全不受影响。
uniform float uGrain, uScatter;
// 圆点：0 = 方块（现状），1 = 圆点。方块读起来"像素贴片"，圆点更像"颗粒"。
uniform float uRound;
// 残影层：整层的亮度倍率（1 = 原色）。加法混合靠它把淡影压暗，不引入半透明排序问题。
uniform float uGhost;
// 暗面提亮（只有 NPC 打开，见 CONFIG.npc.ambLift）：lift = 暗部最多乘多少，
// lo/hi = 亮度门控的两端，curve = 过渡曲率。四个默认值都是"关"，静态道具完全不受影响。
uniform float uNpcLift, uNpcLiftLo, uNpcLiftHi, uNpcLiftCurve;
out vec4 o;

float hash21(vec2 p){
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

void main(){
  if (vCol.a < 0.5) discard;

  // 圆点：把方块的四角切掉。注意点径下界是"间距 × 1.1"（按方块推导的），
  // 圆点会少吃 21% 覆盖 —— 所以圆点通常要和"更大的点径"一起用，否则会漏光。
  if (uRound > 0.5 && length(gl_PointCoord - 0.5) > 0.5) discard;

  // 运动散射：按概率逐像素丢弃（参考实现 ParticleField 的 dither），
  // 阈值乘 0.55 是为了"满强度也只有一半像素消失"——全丢会变成半透明，丢太少看不出来。
  float dither = uScatter * 0.55;
  if (dither > 0.001 && hash21(gl_FragCoord.xy * 0.7 + vSeed * 53.0) < dither) discard;

  // 颗粒亮度噪声：以 1.0 为中心抖动 ±5%（uGrain=0 时严格为 1，不影响静态道具）
  float g = hash21(gl_FragCoord.xy * 0.5 + vSeed * 91.0);
  vec3 c = vCol.rgb * (1.0 + (g - 0.5) * 0.10 * uGrain);

  // 暗面提亮：观众坐在**暗处**看人，而夜景里背光面只剩 rig 的环境光（约为正面的 1/8），
  // 烘进 bin 的颜色几乎是黑的 —— 隔着 6–8 m 读不出"她穿的是什么颜色的衣服"。
  // 这里在**最终线性色**上做一次只在暗部生效的乘法：
  //   · 乘法保色相（加一个暖灰会把不同颜色洗成同一个灰，色相全丢）；
  //   · 按亮度门控（亮面本来已经到位，再乘就过曝）；
  //   · 放在颗粒噪声之后、雾之前 —— 和 exposure 一样是纯标量乘，顺序不影响结果，
  //     但必须在后处理曲线之前，否则暗部的色阶已经被压死了，再乘也没有颜色可乘。
  if (uNpcLift > 0.0001) {
    float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
    float w = 1.0 - smoothstep(uNpcLiftLo, max(uNpcLiftHi, uNpcLiftLo + 1e-4), lum);
    w = pow(max(w, 0.0), max(uNpcLiftCurve, 0.001));
    c *= 1.0 + uNpcLift * w;
  }

  o = vec4(c * uGhost, 1.0);
}`;

/** 漂浮参数的兜底值：与 CONFIG.drift 默认一致。
 *  单独放在这里，是为了让 materials.js 不依赖 core/config.js（保持 gfx 层可独立测试）。
 *  layout.js 创建材质时会把 CONFIG.drift 整份传进来，改参数只改 config。 */
const DRIFT_DEFAULTS = {
  amp: 0.012, breathAmp: 0.006,
  hz: [0.9, 0.7, 0.55], spatial: [0.25, 0.22, 0.18],
  nearKeep: 0.18, nearRange: [1.3, 5.3],
};

export function makePointMaterial(opts = {}) {
  const d = { ...DRIFT_DEFAULTS, ...(opts.drift || {}) };
  return new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: POINT_VERT, fragmentShader: POINT_FRAG,
    uniforms: {
      uEye: { value: new THREE.Vector3() },
      uRight: { value: new THREE.Vector3(1,0,0) },
      uUp: { value: new THREE.Vector3(0,1,0) },
      uFwd: { value: new THREE.Vector3(0,0,1) },
      uBasis: { value: new THREE.Matrix3() },
      uOrigin: { value: new THREE.Vector3() },
      uFocal: { value: 1000 }, uW: { value: 1 }, uH: { value: 1 },
      uSizeMul: { value: 1.1 }, uDpr: { value: 1 }, uDotPx: { value: 9 }, uDotRatio: { value: 0 },
      uRimK: { value: 0.10 }, uSheenK: { value: 0.60 },
      uTime: { value: 0 }, uDrift: { value: 1 }, uFog: { value: 0.1 },
      // 漂浮：幅度/频率/空间相干/近景衰减（见 CONFIG.drift 的注释）
      uDriftAmp: { value: d.amp },
      uDriftHz: { value: new THREE.Vector3().fromArray(d.hz) },
      uDriftSpatial: { value: new THREE.Vector3().fromArray(d.spatial) },
      uDriftNear: { value: new THREE.Vector3(d.nearKeep, d.nearRange[0], d.nearRange[1]) },
      // 颗粒质感 / 残影：默认"关"，由 stage.applyUniforms 按物件角色写（见 CONFIG.npc）
      uGrain: { value: 0 }, uScatter: { value: 0 }, uGhost: { value: 1 }, uRound: { value: 0 },
      // 暗面提亮：默认全 0（= 完全关），由 stage.applyUniforms 只对 isNpc 的点云写入。
      // 放在这里而不是"只在 NPC 材质里加"，是因为补点层 / 克隆材质都靠浅拷贝共享同一组
      // uniform 对象 —— 声明在基座里，它们自动同步，不用逐层接线。
      uNpcLift: { value: 0 }, uNpcLiftLo: { value: 0.02 },
      uNpcLiftHi: { value: 0.2 }, uNpcLiftCurve: { value: 2 },
      uViewPush: { value: 0 }, uFillJitter: { value: 0 }, uFillSeed: { value: 0 },
      uExposure: { value: 1 }, uFade: { value: 1 }, uFar: { value: 60 },
      // 代理阴影：整组 uniform 对象在模块级共享（见 SHADOW_U），uShOn 是每材质自己的开关
      ...SHADOW_U,
      ...SHADOW_MAP_U,
      uShOn: { value: 0 },
      // 地面湿反射：同上，整组共享（见 REFL_U），uReflOn 是每材质自己的开关
      ...REFL_U,
      uReflOn: { value: 0 },
      uPoolPos: { value: new THREE.Vector3() },
      uPoolColour: { value: new THREE.Vector3(1.0, 0.72, 0.45) },
      uPoolR: { value: 2.8 }, uPoolGain: { value: 0 }, uPoolC: { value: 1.1194034432406412 },
      uAssetWarm: { value: 0 },
      uCutBelow: { value: -1000 },   // 默认不裁；老板那种"伸到柜台后面"的物件才打开
    },
    depthTest: true, depthWrite: true, blending: THREE.NoBlending, transparent: false,
  });
}

/** 粒子拖尾材质：从普通点材质派生（uniform 名字全部沿用，applyUniforms 不用改），
 *  只换顶点着色器 + 加一组拖尾专用 uniform。
 *  加法混合、不写深度：只加光，不会和雾/蒸汽/地面反射打架。 */
export function makeTrailMaterial(ringTex, bones, liveMat = null) {
  const m = makePointMaterial();
  const K = 8;
  m.vertexShader = TRAIL_VERT;
  m.fragmentShader = TRAIL_FRAG;
  m.defines = { TRAIL: '' };
  // 受光版 NPC 的残影也要受光，而且必须用**同一组 uniform 对象**（共享引用）：
  // 本体换了光照参数，空中的残影要立刻跟着换，否则会出现"本体暖、影子冷"。
  if (liveMat && liveMat.defines && 'LIT' in liveMat.defines) {
    m.defines.LIT = '';
    if ('LIT_AO' in liveMat.defines) m.defines.LIT_AO = '';
    for (const k of ['uLAmb', 'uLKeyC', 'uLKeyD', 'uLKeyI', 'uLSgnC', 'uLSgnD', 'uLSgnI',
                     'uLPracP', 'uLPracC', 'uLPracI', 'uLPracF', 'uLitGain', 'uLEnv', 'uLDir',
                     'uLEnvUp', 'uLEnvDown', 'uLHem', 'uLAO', 'uLUp', 'uLEnvAz', 'uLEnvAzK',
                     'uLGndN', 'uLGndD', 'uLGndK', 'uLGndR', 'uLWrap', 'uLSpecK', 'uLSpecP',
                     'uLBncP', 'uLBncC', 'uLBncI', 'uLBncF']) {
      if (liveMat.uniforms[k]) m.uniforms[k] = liveMat.uniforms[k];
    }
  }
  m.uniforms.uBoneRing = { value: ringTex };
  m.uniforms.uBoneN = { value: bones };
  m.uniforms.uTrailK = { value: K };
  m.uniforms.uTrailOrigin = { value: Array.from({ length: K }, () => new THREE.Vector3()) };
  m.uniforms.uTrailAge = { value: new Float32Array(K).fill(1) };
  m.uniforms.uTrailUp = { value: new THREE.Vector3(0, -1, 0) };
  m.uniforms.uTrailDrift = { value: 0.05 };
  m.uniforms.uTrailRise = { value: 0.03 };
  m.uniforms.uTrailAgeVar = { value: 0.30 };
  m.uniforms.uTrailAlphaVar = { value: 0.45 };
  m.uniforms.uTrailSizeVar = { value: 0.40 };
  m.uniforms.uTrailDriftVar = { value: 0.70 };
  m.uniforms.uTrailBirthJitter = { value: 0.02 };
  m.uniforms.uTrailSelect = { value: 0.35 };
  m.uniforms.uTrailSize = { value: 0.7 };
  m.uniforms.uTrailStrength = { value: 0 };
  m.uniforms.uTrailDebug = { value: 0 };
  m.transparent = true;
  m.depthWrite = false;
  // 深度测试开：拖尾是"从背后剥离"，应被身体正确遮挡
  m.depthTest = true;
  // 普通 alpha 混合：颜色就是本体原色（不提亮），不会叠加到发白
  m.blending = THREE.NormalBlending;
  m.needsUpdate = true;
  return m;
}

/** 运行时受光的点材质（路线 A 的新轨）。和 makePointMaterial 的区别只有两处：
 *  · defines 加 LIT → 顶点着色器走"反照率 × 实时光照"那条分支；
 *  · 多一组光照 uniform，数值直接取自 lightrig.js —— 与 tools/act2_rig.py 用的是同一份 rig，
 *    所以运行时着色和烘焙结果落在同一个色彩空间，不会一边偏暖一边偏冷。
 *  几何必须带 aNrm（八面体压缩的 u8×2 法线）。 */
export function makeLitPointMaterial(opts = {}) {
  const m = makePointMaterial(opts);
  m.defines = { ...(m.defines || {}), LIT: '' };
  m.uniforms.uLEnv = { value: new THREE.Vector3().fromArray(opts.envAmb || [0, 0, 0]) };
  m.uniforms.uLDir = { value: opts.dirGain ?? 1 };
  m.uniforms.uLSheen = { value: opts.sheen ?? 0 };
  m.uniforms.uLAmb = { value: new THREE.Vector3().fromArray(RIG.ambient.colour) };
  m.uniforms.uLKeyC = { value: new THREE.Vector3().fromArray(RIG.key.colour) };
  m.uniforms.uLKeyD = { value: new THREE.Vector3().fromArray(RIG.key.direction).normalize() };
  m.uniforms.uLKeyI = { value: RIG.key.intensity };
  m.uniforms.uLSgnC = { value: new THREE.Vector3().fromArray(RIG.sign.colour) };
  m.uniforms.uLSgnD = { value: new THREE.Vector3().fromArray(RIG.sign.direction).normalize() };
  m.uniforms.uLSgnI = { value: RIG.sign.intensity };
  m.uniforms.uLPracP = { value: new THREE.Vector3().fromArray(RIG.practical.position) };
  m.uniforms.uLPracC = { value: new THREE.Vector3().fromArray(RIG.practical.colour) };
  m.uniforms.uLPracI = { value: RIG.practical.intensity };
  m.uniforms.uLPracF = { value: RIG.practical.falloffM };
  m.uniforms.uLitGain = { value: opts.gain ?? 1 };
  m.uniforms.uLitDbg = { value: 0 };
  m.uniforms.uLWrap = { value: 0 };
  m.uniforms.uLSpecK = { value: 0 };
  m.uniforms.uLSpecP = { value: 28 };
  // 半球环境 + AO + 桌面反弹（2026-11-19）。默认 uLHem = 0、uLAO = 1、uLBncI = 0：
  //   · uLHem=0 → 环境项还是那一块常量 uLEnv，老资产的观感逐像素不变；
  //   · uLAO=1  → 有 aAO 的物件吃 AO，没有的（LIT_AO 未定义）恒等于 1，也不变；
  //   · uLBncI=0 → 反弹光整段跳过。
  // 三个开关都由 stage.applyUniforms 每帧从 CONFIG.litProp 写，调参台能实时拖。
  const env = m.uniforms.uLEnv.value;
  m.uniforms.uLEnvUp = { value: env.clone().multiplyScalar(1.15) };
  m.uniforms.uLEnvDown = { value: env.clone().multiplyScalar(0.55) };
  m.uniforms.uLHem = { value: 0 };
  // 环境亮侧 = 主光水平方向（店面那侧）；K 由 stage 每帧从 CONFIG 写
  const az = new THREE.Vector3().fromArray(RIG.key.direction).multiplyScalar(-1);
  az.y = 0; if (az.lengthSq() < 1e-6) az.set(0, 0, 1); az.normalize();
  m.uniforms.uLEnvAz = { value: az };
  m.uniforms.uLEnvAzK = { value: 0 };
  m.uniforms.uLAO = { value: 1 };
  m.uniforms.uLUp = { value: new THREE.Vector3().fromArray(RIG.up || [0, -1, 0]) };
  // 接触暗部（逐点、按离地高度）。默认 uLGndK = 1 = 完全关，静物与老资产逐像素不变；
  // 由 stage.applyUniforms 对"位置驱动环境光"的物件（props 写 litLive）逐帧打开。
  m.uniforms.uLGndN = {
    value: new THREE.Vector3().fromArray(RIG.ground ? RIG.ground.n : [0, 1, 0]),
  };
  m.uniforms.uLGndD = { value: RIG.ground ? RIG.ground.d : 0 };
  m.uniforms.uLGndK = { value: 1 };
  m.uniforms.uLGndR = { value: 0.6 };
  m.uniforms.uLBncP = { value: new THREE.Vector3() };
  m.uniforms.uLBncC = { value: new THREE.Vector3(1.0, 0.98, 0.92) };
  m.uniforms.uLBncI = { value: 0 };
  m.uniforms.uLBncF = { value: 1.5 };
  if (opts.ao) m.defines.LIT_AO = '';
  m.userData.isLit = true;
  return m;
}

/** 蒙皮 + 运行时受光（NPC 专用）：SKIN 与 LIT 两个宏同时成立。
 *  法线跟着骨骼转，所以摆姿势、走路、抬手时明暗都对。 */
export function makeLitSkinnedPointMaterial(boneTex = null, opts = {}) {
  const m = makeLitPointMaterial(opts);
  m.defines = { ...(m.defines || {}), SKIN: '' };
  m.uniforms.uBoneTex = { value: boneTex };
  return m;
}

/** 蒙皮版点材质：几何要带 aJoints / aWeights，uBoneTex 由 Skeleton 提供。
 *  除了多一段顶点蒙皮，其余 uniform 与 makePointMaterial 完全一致（同一套 applyUniforms）。 */
export function makeSkinnedPointMaterial(boneTex = null, opts = {}) {
  const m = makePointMaterial(opts);
  m.defines = { SKIN: '' };
  m.uniforms.uBoneTex = { value: boneTex };
  return m;
}

/** 深层补点材质：和本体**共享 uniform 对象**（浅拷贝），只多一个 uViewPush。
 *  共享意味着视图、漂浮、淡入淡出、骨骼纹理全部自动同步，layout 里不用逐帧抄。
 *  渲染时几何一样、位置沿视线推进 uViewPush 米：前面的壳已经写进深度，
 *  所以这一层只在"洞"里露出来 —— 点径压小也不会漏背景。
 *  多层叠加时各自的 uViewPush 不同，每点再带 ±45% 的深度抖动，避免层间摩尔纹。 */
export function makeFillMaterial(srcMat, push, jitter = 0, seed = 0) {  return new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: srcMat.vertexShader,
    fragmentShader: srcMat.fragmentShader,
    defines: { ...(srcMat.defines || {}) },
    uniforms: {
      ...srcMat.uniforms,
      uViewPush: { value: push },
      uFillJitter: { value: jitter },
      uFillSeed: { value: seed },
    },
    depthTest: true, depthWrite: true, blending: THREE.NoBlending, transparent: false,
  });
}

// ---------------------------------------------------------------- 蒸汽
// A3：从「一坨加法亮光」改成「半透明粒子 + 有遮挡 + 参与光照合成」。
//   - 粒子：约 1400 个，分两层（热核 small/fast + 冷雾 large/slow），顶点尺寸随 life 长；
//   - 遮挡：渲染在独立 steamRT，片元里采样 A2 场景的 depthTexture，按视深差做
//     软粒子淡出（有物体挡在前面就吃掉；贴近交界面柔和过渡）；
//   - 光照合成：片元采样场景色做 in-scatter（汽背后是亮的就偏亮），再混一个暖色 tint，
//     输出 pre-multiplied alpha；最后由 PostFX 合回场景并参与 bloom；
//   - ?post=0 直出时退回真深度测试（有遮挡但无软过渡）。
export const STEAM_VERT = /* glsl */`
precision highp float;
in vec3 position;          // x, y = 横向偏移, z = 基础尺寸
in float aLayer;           // 0 = 热核（小、快、亮）, 1 = 冷雾（大、慢、淡）
uniform vec3 uEye, uRight, uUp, uFwd, uPot;
uniform float uFocal, uW, uH, uDpr, uTime, uSteam, uFar, uIntensity;
out float vA;
out float vZ;
out float vLife;
out float vLayer;
out float vTint;
void main(){
  float phase = fract(sin(dot(position.xy, vec2(12.9898, 78.233))) * 43758.5453);
  float speed = mix(0.17, 0.075, aLayer);
  float life = fract(uTime * speed + phase + position.x * 0.7);
  float rise = mix(2.4, 1.6, aLayer);
  float grow = mix(0.35, 0.95, aLayer) + mix(0.80, 1.25, aLayer) * life;
  vec3 p = uPot + uUp * (life * rise)
         + uRight * (position.x * grow) + uFwd * (position.y * grow);
  vec3 q = p - uEye; float z = dot(q, uFwd);
  if (z <= 0.05) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0;
    vA = 0.0; vZ = 1e6; vLife = 0.0; vLayer = aLayer; vTint = 0.0; return;
  }
  vec2 scr = vec2(uFocal * dot(q, uRight) / z, uFocal * dot(q, uUp) / z);
  gl_Position = vec4(scr.x / (uW * 0.5), scr.y / (uH * 0.5),
                     clamp((z - 0.1) / (uFar - 0.1) * 2.0 - 1.0, -1.0, 1.0), 1.0);
  float size = position.z * (mix(0.5, 0.9, aLayer) + mix(2.2, 3.0, aLayer) * life);
  gl_PointSize = clamp(uFocal * size / z, 1.5, 140.0) * uDpr;
  vA = pow(sin(3.14159 * life), 1.2) * uSteam * uIntensity * mix(1.35, 0.70, aLayer);
  vZ = z;
  vLife = life;
  vLayer = aLayer;
  // 每个粒子自己的亮度/色温抖动，让单粒子边缘可读（不再是均匀一坨）
  vTint = fract(sin(dot(position.xy, vec2(41.3, 289.1)) + aLayer * 7.7) * 43758.5453);
}`;

export const STEAM_FRAG = /* glsl */`
precision highp float;
in float vA;
in float vZ;
in float vLife;
in float vLayer;
in float vTint;
uniform sampler2D uDepth;   // A2 场景深度（自定义线性映射：depth = (z-0.1)/(far-0.1)）
uniform sampler2D uScene;   // A2 场景颜色（in-scatter 用）
uniform float uW, uH, uSoft, uScatter, uFar, uUseDepth, uFlipDepth, uDebug;
uniform vec3 uWarm;
out vec4 o;
void main(){
  vec2 d = gl_PointCoord - 0.5;
  float a = smoothstep(0.5, 0.06, length(d)) * vA;
  if (a < 0.002) discard;

  vec2 uv = gl_FragCoord.xy / vec2(uW, uH);
  if (uFlipDepth > 0.5) uv.y = 1.0 - uv.y;
  float occ = 1.0;
  vec3 sceneC = vec3(0.0);
  if (uUseDepth > 0.5) {
    // 解出场景在该像素的视深（与点云着色器同一套线性映射）
    float sceneZ = texture(uDepth, uv).r * (uFar - 0.1) + 0.1;
    // 软粒子：汽在物体前面 → 正常；贴近交界面 → 淡出；被挡住 → 消失
    occ = smoothstep(0.0, uSoft, sceneZ - vZ);
    if (uDebug > 0.5) { o = vec4(vec3(occ), 1.0); return; }   // 诊断：输出遮挡率
    a *= occ;
    if (a < 0.002) discard;
    // 参与光照：背后场景的亮度/颜色进入汽的散射（in-scatter）
    sceneC = texture(uScene, uv).rgb;
  }
  vec3 scat = min(sceneC * 1.8, vec3(1.0));
  vec3 col = mix(uWarm, scat, uScatter * step(0.5, uUseDepth))
           * (0.85 + 0.50 * vLife) * mix(1.0, 0.90, vLayer)
           * (0.65 + 0.70 * vTint);

  o = vec4(col * a, a);   // pre-multiplied alpha
}`;

export function makeSteamMaterial(pot, opts = {}) {
  const m = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: STEAM_VERT, fragmentShader: STEAM_FRAG,
    uniforms: {
      uEye: { value: new THREE.Vector3() },
      uRight: { value: new THREE.Vector3() },
      uUp: { value: new THREE.Vector3() },
      uFwd: { value: new THREE.Vector3() },
      uPot: { value: pot.clone() },
      uFocal: { value: 1000 }, uW: { value: 1 }, uH: { value: 1 }, uDpr: { value: 1 },
      uTime: { value: 0 }, uSteam: { value: 0 }, uFar: { value: 60 },
      uIntensity: { value: opts.intensity ?? 1.0 },
      uDepth: { value: null }, uScene: { value: null },
      uSoft: { value: opts.soft ?? 0.22 },
      uScatter: { value: opts.scatter ?? 0.22 },
      uUseDepth: { value: 0 },
      uFlipDepth: { value: 0 },
      uDebug: { value: 0 },
      uWarm: { value: new THREE.Vector3(...(opts.warm || [1.0, 0.96, 0.90])) },
    },
    transparent: true, depthWrite: false,
    // 直出（?post=0）时用真深度测试兜底；走后处理时 steamRT 无深度，测试恒通过
    depthTest: true,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    blendEquationAlpha: THREE.AddEquation,
    blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
  });
  // PostFX 把场景深度/颜色接进来；直出时纹理为空，采样返回 0 → 场景深度 0.1，
  // 汽几乎总在它前面，occ≈1，不会误伤（仍有真深度测试兜底）。
  m.userData.isSteam = true;
  return m;
}

// ---------------------------------------------------------------- C：充电完成高光
// 白色粒子高光：加法混合的软圆点，跟随充电宝的 uBasis/uOrigin（直接复用同一组 uniform 对象），
// 每点一个随机相位做闪烁。只在"充好电"后 visible=true，不改变任何全局亮度/曝光。
export const SPARKLE_VERT = /* glsl */`
precision highp float;
in vec3 position;
in vec2 aSprite;          // x = 0..1 随机相位, y = 尺寸倍率
uniform vec3 uEye, uRight, uUp, uFwd;
uniform mat3 uBasis;
uniform vec3 uOrigin;
uniform float uFocal, uW, uH, uDpr, uTime;
out float vA;
void main(){
  vec3 p = uBasis * position + uOrigin;
  vec3 q = p - uEye; float z = dot(q, uFwd);
  if (z <= 0.05) { gl_Position = vec4(2.0,2.0,2.0,1.0); gl_PointSize = 0.0; vA = 0.0; return; }
  vec2 scr = vec2(uFocal * dot(q, uRight) / z, uFocal * dot(q, uUp) / z);
  gl_Position = vec4(scr.x / (uW * 0.5), scr.y / (uH * 0.5), 0.0, 1.0);
  gl_PointSize = clamp(3.8 * aSprite.y * uDpr, 1.6, 16.0);
  vA = 0.35 + 0.65 * abs(sin(uTime * 2.3 + aSprite.x * 6.2831));
}`;

export const SPARKLE_FRAG = /* glsl */`
precision highp float;
in float vA;
out vec4 o;
void main(){
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.05, d) * vA;
  o = vec4(vec3(1.0, 0.97, 0.90) * a, a);
}`;

export function makeSparkleMaterial(opts = {}) {
  return new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: SPARKLE_VERT,
    fragmentShader: SPARKLE_FRAG,
    uniforms: {
      uEye: { value: new THREE.Vector3() },
      uRight: { value: new THREE.Vector3() },
      uUp: { value: new THREE.Vector3() },
      uFwd: { value: new THREE.Vector3() },
      uBasis: { value: new THREE.Matrix3() },
      uOrigin: { value: new THREE.Vector3() },
      uFocal: { value: 1000 }, uW: { value: 1 }, uH: { value: 1 }, uDpr: { value: 1 },
      uTime: { value: 0 },
    },
    transparent: true, depthWrite: false, depthTest: false,   // 高光覆盖层：不让场景深度遮掉
    blending: THREE.AdditiveBlending,
  });
}


// ---------------------------------------------------------------- 光照基准接线
// 单点真相：src/gfx/lightrig.js（数据源自 runtime/light_rig_v2.json，实测 + M0 practical）。
// `?rig=old` 回退旧参数，只用于 A/B。这里只做暴露，不参与当前着色（P2/P3 才会用）。
import { RIG, RIG_MODE, RIG_MEASURED, RIG_OLD, RIG_VERSION, shade as rigShade, projectToGround } from './lightrig.js';
export { RIG, RIG_MODE, RIG_MEASURED, RIG_OLD, RIG_VERSION, rigShade, projectToGround };
if (typeof window !== 'undefined') {
  window.__lightrig = {
    version: RIG_VERSION, mode: RIG_MODE,
    key: RIG.key, sign: RIG.sign, ambient: RIG.ambient, practical: RIG.practical,
  };
}
