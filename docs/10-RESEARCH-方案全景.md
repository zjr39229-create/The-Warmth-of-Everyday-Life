# 10 · 方案全景与选型矩阵（行走真实感）

> 调研时间 2026-11-20。约束来自 [00-RECON](00-RECON-原项目现状.md)（点云渲染 / 核显 / 4 NPC / Mixamo 大陆不可用）
> 与 [lab/CONTRACT](../lab/CONTRACT.md)（同一场景同一角色、`animMs ≤ 1.0 ms` 硬门槛、S1–S5 场景）。
> 数据源的可达性与许可实测见 [42-数据源与许可](42-数据源与许可.md)。
> 标注约定：**【论文】**= 同行评议/论文正文数字；**【厂商】**= 官方博客/文档/产品页；**【估算】**= 本文按公式推的量级，
> **lab 哪一步会实测**会写在后面。本机 = Ryzen AI 9 HX 370 + Radeon 890M + 30 GB，无 NVIDIA。

---

## 0. 一页结论

**进 lab 实测的 3 条（按优先级）**

| # | 路线 | 一句话理由 | lab 里怎么验 |
|---|---|---|---|
| **L1** | **Motion Matching（C）**——100STYLE(CC BY 4.0) BVH 建特征库 + 20 骨 + PCA/Kd-tree + 惯性化 + 脚锁 | 唯一能同时满足"真人步态 + 可转向变速 + CPU 亚毫秒"的成熟工程；数据许可干净 | `animMs`、S3 转向 `popMax`、S2 变速 `speedErr` |
| **L2** | **状态机 + 2D blendspace + 脚锁（B）**——作为基线与兜底 | 4–7 人日就能从"两帧乒乓"跳到"能看"，也是 L1 失败时的退路 | 同 S1–S5，重点 `footSlideMmPerSec` |
| **L3** | **浏览器内神经运动匹配（F）**——`sweriko/ai4anim-webgpu` 的上限探针 | 理论上真实感最高、CPU 最省（推理在 GPU）；但**许可 NC + iGPU 可行性未知**，必须先证伪 | 890M 上 60 fps 可行性、`gpuMs`、许可边界 |

**直接否掉的 5 条**

| 族 | 一句话理由 |
|---|---|
| **A** 程序化正弦 + 两骨 IK（现状） | 正弦不是步态：缺跟-趾滚动、支撑期踝速曲线、骨盆-躯干耦合，上限锁死（§2 给生物力学依据） |
| **D** Learned Motion Matching | 它解决的问题是**内存**（590 MB→17 MB），而我们只有 4 NPC、MM 库约 6 MB，投 15–25 人日换不到可见收益 |
| **E** 神经生成式（MDM/MoMask/MotionGPT） | 秒级~分钟级出片，无法逐帧受控；且训练数据派生自 SMPL/AMASS（非商用） |
| **G** 物理 / RL（DeepMimic/AMP/PHC） | 接触最真但要 NVIDIA GPU 训练天级、推理要跑 PD 仿真；本作品不需要物理互动 |
| **J** 商用 SDK / 中间件 | web 运行时**没有**可买的 motion matching/混合中间件；SaaS（Plask/Move.ai）只能"造数据"，归到 H 支线 |

**两条"不是运行时但要并行"的支线**

- **H（AI 单目动捕）**：不是运行时，是**造数据**。本机无 NV GPU → 走 HF Space 云端（实测可达）。只在 L1 的库覆盖不足（例如"夜市摊位前转身驻留"）时启用。
- **I（资产/数据集）**：100STYLE / CMU 已经把"真人行走"这件事解决了，**先别自造数据**。

---

## 1. 判定口径：先把"真实"拆成可测的数

`lab/CONTRACT.md` §3 已经把人参考区间写死了，本调研所有方案都按同一把尺子打分：

| 指标 | 人参考区间 | 正弦程序化 | 两帧乒乓 | MM | 说明 |
|---|---|---|---|---|---|
| `footSlideMmPerSec` | <30 优秀 | 0（按位移推相位，见 RECON §2） | 0 | 常 40–120，需脚锁压到 <40 | 滑步是 MM 最大的落地坑 |
| `contactRatio`（双支撑） | 0.20–0.25 | 可调 | 无意义 | 由数据决定 | 数据里没有就永远没有 |
| `cadence` | 100–120 步/分 | 可调 | 无意义 | 由数据 + 播放率 | 变速靠播放率会变步频，人也这样 |
| `pelvisBob` 峰峰 | 0.04–0.06 m | 0.022（RECON 现值） | — | 自动 | 现状只有一半 |
| `hipShoulderYaw` | 6–12° | 正弦近似 | — | 自动 | 反向扭转是"重量感"来源 |
| `maxKneeFlexSwing` | 55–70° | 由 IK 决定 | — | 自动 | |
| `popMax`（切换角加速度） | 越小越好 | 低（连续） | 极高 | 中（需惯性化） | 状态机/MM 的主要穿帮点 |

**这解释了为什么"换素材"没救、换"运动模型"才有救**：正弦能凑上 cadence/bob 的量级，但凑不上**同一时刻**的耦合关系（见 §2）。

---

## 2. 为什么程序化 + IK 的上限低（生物力学依据，A 族）

不是"调参不够"，是自由度与约束的数量级不匹配。

1. **支撑期不是一个刚体在平移**。人走一个周期里，脚在地面上经历三个"滚轴"（Perry 的 rockers 理论，**【论文】** Perry & Burnfield, *Gait Analysis: Normal and Pathological Function*）：
   - **heel rocker**（跟着地→足放平）：踝背屈 + 小腿前倾，踝相对地面的水平速度 ≈ 0；
   - **ankle rocker**（足放平→小腿越过足）：踝**向前滚动**，这是支撑中期唯一"身体越过脚"的机制；
   - **forefoot rocker**（跟离地→趾离地）：绕跖趾关节转动，踝**抬升并前移**。
   现状把支撑期踝当"传送带上匀速后移的直线"（RECON §2 已指出），等于把三个滚轴压成一根匀速直线——**脚不会"滚"，只会"滑"**。
2. **摆动期是双摆 + 膝屈峰值 60° 的协调**。大腿前摆、膝在摆动中段屈到 55–70° 以获得 toe clearance（1–3 cm），落地前几乎伸直（膝屈 5–10°）。这是**为了避障的主动控制**，正弦幅值调不出来。
3. **骨盆有 3 个方向且相位不同**：垂直 bob 4–6 cm（**2×步频**）、左右 sway 2–4 cm（1×步频）、骨盆绕垂直轴旋转 4–6°，肩带反向 6–12°。三者的**相位差**固定，这才是"走路有质量"的观感来源。现状 `pelvisBob 0.022 / pelvisSway 0.012 / armSwing 20°` 是三个独立常数。
4. **速度不是线性缩放**：步速↑ 先增步长（到 ~0.75 m）再增步频，同时双支撑时间缩短。任何"speed → 相位速率"的映射都要重写三条曲线，而这三条曲线的正确形状**只在真人数据里**。
5. **能量/最小 jerk 范式**：真人步态近似最小能耗 + 最小 jerk 解。程序化的"每帧解 IK"逐帧最优 ≠ 全程最优，会产生 `jerkRMS` 偏大（CONTRACT 里正是这么量的）。

> 结论：A 族在 lab 里保留，**不是候选，是对照组**（它的 `footSlide=0` 是"作弊换来的"，正好用来校准指标的判别力）。

---

## 3. 选型矩阵（数字口径见 §4 每族的推导）

| 族 | 真实感上限 | 可控/适应 | CPU ms/帧·角色 | 内存 | 显存 | 落地人日 | 许可 | 判定 |
|---|---|---|---|---|---|---|---|---|
| **A** 程序化+IK（现状） | ★2/10 | ★10/10 | 0.05–0.15 **【估算】** | <1 MB | 0 | 0（已有） | 自研 | 对照组 |
| **B** 状态机+blendspace+脚锁 | ★5–6/10 | ★7/10 | 0.10–0.30 **【估算】** | 5–20 MB | 0 | **4–7** | 随素材 | ✅ 进 lab（基线） |
| **C** Motion Matching | ★8–9/10 | ★9/10 | 0.05–0.15（PCA-KDTree）／1.5–3（暴力）**【估算】** | 4–8 MB | 0 | **5–8** | 随素材（CC BY 4.0 可） | ✅ 进 lab（主推） |
| **D** Learned MM | ★8–9/10 | ★9/10 | 0.10–0.30（3×MLP）**【估算】** | 8.5–17 MB | 0 | 15–25 | 代码 CC BY-NC | ❌ 否 |
| **E** 神经生成（MDM/MoMask） | ★7–8（片级） | ★2（不可逐帧） | 不可实时（秒级/条）**【论文+厂商】** | — | 需 GPU | 5–10（造数据） | 混合/SMPL 非商用 | ❌ 否（运行时） |
| **F** 浏览器神经运动匹配 | ★9/10 | ★8/10 | **需实测**（估 0.3–2） | 权重 16.1 MB **【实测】** | 估 50–150 | 3–5 | **CC BY-NC 4.0** | ⚠️ 进 lab（探针） |
| **G** 物理/RL | ★9–10（接触） | ★5/10 | 0.5–2 + 仿真 **【估算】** | — | 训练需 NV | 30+ | 代码 MIT，Isaac Gym 需 NV | ❌ 否 |
| **H** AI 单目动捕 | ★6–8（数据质量） | N/A（离线） | 本地 CPU 估 1–5 s/帧 **【估算】** | — | 云端 GPU | 5–8/批 | SMPL 非商用 | ⚠️ 支线（造数据） |
| **I** 资产/数据集 | — | — | — | — | — | 1–3（含转换） | 见 §42 | ✅ 必做 |
| **J** 商用 SDK | ★7–8 | ★7/10 | 无 web 运行时／或 3–10 | — | — | 3–10 | 订阅 | ❌ 否 |

**读法**：矩阵里没有"全绿"的行。C 是唯一"真实感 8+ / 成本可控 / 无许可毒"的交点；F 是唯一真实感 9 但**许可有毒且未知能否在 iGPU 上跑**；B 是唯一 4 人日就能交付的。

---

## 4. 逐族展开

### A · 程序化 + 两骨 IK（现状基线）

- **原理**：相位按位移推进 → 正弦驱动髋/膝角 → 两骨 IK 钉踝 → 骨盆加减。
- **成本**：30 骨 × 常数三角运算，**【估算】** 0.05–0.15 ms/角色，内存可忽略。**唯一优势是"永不滑步"**（代价是踝轨迹假，见 §2）。
- **真实感上限低的三个硬点**：无 heel/forefoot rocker、无摆动期 toe clearance 的主动膝屈、无骨盆-肩相位耦合。
- **在 lab 里的价值**：对照组 + 兜底（万一 MM 在 890M 上超预算，A 至少能跑满 60 fps）。
- **人日**：0（已存在，`src/rig/`）。

### B · 素材库状态机 / 交叉淡入 + 脚锁（"最常见的第一反应"）

- **做法**：walk/run/idle 各一段循环 + 1D/2D blendspace（speed × turnRate）+ crossfade 0.15–0.25 s + 事件式 foot lock（支撑脚按世界位置反解踝）。
- **为什么常在转向/变速穿帮**（这是要写进 lab 的检查项）：
  1. **素材是直线的**。免费库里"原地转身 / 弧线走 / 侧移"素材稀缺（100STYLE 是直线走 + 风格，LAFAN1 有 obstacles 但也以直线为主）。缺 turn 素材时，转向只能靠 root 旋转 + 上半身扭转 → **脚在地上画圈**（`footSlideMmPerSec` 爆表）。
  2. **变速靠播放率**。speed 1.4→1.8 用 1.29× 播放率，步频跟着涨但步长不变；真人这时候是**步长先涨**。观感是"快进"，不是"加速走"。
  3. **crossfade 会把两个不同相位的步叠在一起**，出现"空中多一条腿"的 0.2 s；要解决必须 phase-matched blend（即"对齐相位再混"），这一步就逼近 MM 的一半工作量了。
  4. **foot lock 与 root motion 打架**：锁脚就必须放弃 root motion，于是要么滑步要么 pop。
- **成本**：【估算】0.10–0.30 ms/帧（混 2–4 个姿态 × 30 骨 + 一次 2 骨 IK）。素材库 5–20 MB（30 fps × 10 min 的 20 骨旋转 = 30×4×2B×18000 ≈ 4.3 MB，加根位移与多段）。
- **人日 4–7**（含重定向、blendspace 调参、foot lock、S4 启停打磨）。
- **结论**：**作为基线必做**——它把"渲染通路 + 重定向 + 脚锁"这三件脏活先趟平，L1 直接用。

### C · Motion Matching（主推）

- **出处**：Simon Clavet, *Motion Matching and The Road to Next-Gen Animation*, GDC 2018（**【厂商/演讲】** [GDC Vault](https://www.gdcvault.com/play/1023280/Motion-Matching-and-The-Road)）。
- **生产用法**：UE5 `Pose Search` 插件；Epic 的 Game Animation Sample（GASP）就是它的完整示范（**【厂商】** [UE 文档](https://dev.epicgames.com/documentation/en-us/unreal-engine/motion-matching-in-unreal-engine)，离线镜像见 §引用）。
- **机制（要实现的就这些）**：
  1. **特征向量**：把每一帧压成一个小向量——轨迹（未来 0.2/0.4/0.6 s 的位移 + 朝向，约 18–24 维）+ 姿态（双脚位置/速度、髋速度，约 9–12 维），合计 **D ≈ 30–40 维**。Ubisoft 博客给了同一套特征的自然语言版（**【厂商】** [Introducing Learned Motion Matching](https://www.ubisoft.com/en-us/studio/laforge/news/6xXL85Q3bF2vEj76xmnmIu/introducing-learned-motion-matching)）。
  2. **每 N 帧（3–5 帧）查一次**：把"当前姿态 + 期望轨迹"组成 query，在特征库里找最近邻；命中则跳到该帧并惯性化过渡。
  3. **加速**：UE5 提供 `Brute Force / PCAKDTree / VPTree` 三种模式（**【厂商】** 同上文档）。我们复刻 **PCA(降到 8–12 维) + Kd-tree + KNN 精算** 即可。
  4. **后处理三件套**：短 crossfade（0.1–0.2 s）→ inertialization 消残余跳变 → **foot lock/IK** 消滑步。
- **成本推导（**【估算】**，lab S1 实测）**：
  - 库规模 N = 60 fps × 240 s ≈ 14 400 帧。
  - 暴力：N×D ≈ 5.2×10⁵ 次乘加 → JS 标量约 **1.5–3 ms**/查询 → **超预算**（4 NPC 更不可能）。
  - PCA(12)+Kd-tree：约 150–300 个候选 × 12 维 ≈ 4×10³ 次 → **0.03–0.08 ms**；按每 3 帧查一次摊薄到 **0.01–0.03 ms/帧**。
  - 混合 + 惯性化 + 脚锁：30 骨 × 数个姿态 ≈ 0.05–0.1 ms。
  - **合计 0.05–0.15 ms/帧·角色** → 4 NPC ≈ 0.2–0.6 ms，**仍在 `animMs ≤ 1.0 ms` 硬门槛内**（相对 16.7 ms 帧预算余量 ~25×）。
- **内存推导**：特征 14 400×36×4 B ≈ 2.1 MB（fp16 减半）；姿态 30 骨 × (quat 4×int16=8 B) + 根位移 12 B ≈ 252 B/帧 ≈ 3.6 MB；索引 ~0.2 MB → **合计 4–8 MB**。
- **可控性**：转向/变速天然支持（轨迹特征直接吃 `cmd.heading/speed`）；这是它比 B 强的地方，也是本作品"要能转向变速"的唯一非神经答案。
- **风险（按严重度）**：
  1. **数据覆盖不足**：库里没有"急转/侧移/启停"，MM 也变不出来。→ 用 100STYLE（多速度/风格）+ CMU（转身/不平地面）补极值动作，可达源见 [§42](42-数据源与许可.md)。
  2. **滑步**：MM 命中帧的脚位置与当前世界脚位置不一致 → 必须脚锁，否则 `footSlide` 40–120 mm/s。
  3. **调参**：特征权重（轨迹 vs 姿态）、搜索间隔、blend 时间，约需 2–3 天手感。
  4. **在点云上的接口**：MM 只输出"帧号 + 过渡权重"，最终仍是 30 个骨矩阵 → 与 GPU 蒙皮天然兼容（见 §6）。
- **人日 5–8**：重定向 1.5 + 特征库烘焙 1 + 检索器（Kd-tree）1.5 + 混合/脚锁 2 + 调参 1.5。

### D · Learned Motion Matching（否）

- **出处**：Holden, Kanoun, Perepichka, Popa, *Learned Motion Matching*, SIGGRAPH 2020（Ubisoft La Forge）（**【论文】** [PDF](https://static-wordpress.ubisoft.com/montreal.ubisoft.com/wp-content/uploads/2020/07/09154101/Learned_Motion_Matching.pdf)）。
- **它做的事**：三个小网络替代"特征库 + 姿态库 + 检索"——`Stepper`（推进特征）、`Decompressor`（特征→全身姿态）、`Projector`（query→特征，替代检索）。
- **关键数字（**【厂商】Ubisoft 官方博客，与论文一致）**：常规 MM 控制器 590 MB → **LMM 权重 17 MB（10×）** → int16 量化后 **8.5 MB（70×）**；质量"几乎不可分辨"。
- **为什么否**：
  - 我们只有 4 个 NPC、库 4–8 MB，**内存根本不是瓶颈**（§C 推导）。用 10× 压缩换 15–25 人日训练管线，收益 = 0。
  - 训练需要 PyTorch + GPU 数据流水线（本机只有 CPU；MLP 虽小，但三网络联合训练 + 超参搜索在 CPU 上是"能跑但折磨"）。
  - 额外风险：LMM 的"检索是学出来的"，**可控性调试比 MM 难**（没法看 Kd-tree 命中了哪一帧）。
- **什么时候它才对**：NPC 数 ≥ 50，或要 30+ 种风格共用一个库时。本作品不是。

### E · 神经生成式动作（text-to-motion / video-to-motion）

- **代表**：MDM（**【论文】** [arXiv 2209.14916](https://arxiv.org/abs/2209.14916)，代码 MIT）、MoMask（**【论文】** CVPR 2024，[arXiv 2312.00063](https://arxiv.org/abs/2312.00063)，代码 MIT）、MotionGPT 系。
- **速度事实**：扩散系（MDM）单条 4 s 动作在 A100 上是"秒级到十几秒"（取决于采样步数，**【论文+社区基准】**，非官方承诺）；
  MoMask 用 masked token 把迭代降到 10 步；MoMask 官方 README 明说 **WebUI 在 CPU 上也能跑**（**【厂商】**）。
- **为什么不能当运行时**：
  1. 生成是**离线批处理**，输出 20 fps、22 关节、长度固定；没有"下一秒不断生成且和上一秒连得上"的实时闭环（那是另一条研究线：online motion generation）。
  2. 输出是 SMPL/HumanML3D 空间，要重定向 + 再修脚滑。
  3. 训练数据（HumanML3D ← AMASS ← SMPL）**非商用**。
- **它能干什么**：给"夜市摊主递东西 / 靠墙刷手机"这类**没有现成素材**的 2–3 秒片段造初稿，再手修。**人日 5–10，且不在关键路径上**。

### F · 浏览器内神经运动匹配（上限探针）

- **唯一找到的开源实现**：`sweriko/ai4anim-webgpu`（three.js WebGPU 移植 `facebookresearch/ai4animationpy` 的双足/四足 NMM demo，**【厂商/仓库】** [GitHub](https://github.com/sweriko/ai4anim-webgpu)，[live demo](https://motionsynth.sweriko.com)）。
- **实测（本机可达性 + 体积，见 §42）**：`biped.bin` 权重 **16.1 MB**（jsdelivr 200，实测）；仓库自述"每 tick 一次 dispatch、fp16 权重 + fp32 累加、所有 agent 共用一个 instanced SkinnedMesh"（**【厂商】**）。
- **为什么值得进 lab**：它的**成本结构与 C 相反**——检索/查表被网络替掉，CPU 几乎为 0，算力吃在 GPU 上；而我们的 GPU 是**核显且已经在跑 135 万点点云**，所以真正的未知是"890M 还有没有余量"。
- **三个必须先证伪的点**：
  1. **WebGPU 在 890M 上是否稳定 60 fps**（Chrome/Edge；`gpuMs` 实测）。
  2. **许可**：仓库 **CC BY-NC 4.0**（README 明写，源自 AI4AnimationPy 的 NC）→ **商用作品不可直接用**。可考虑的绕法只有"只学架构、用自己数据重训权重"，那成本回到 D 族。
  3. **点云接口**：它输出的是共享 `SkinnedMesh` 的骨骼姿态；要接到 `gl.POINTS` 必须取骨矩阵改走 `DataTexture` → 技术可行（我们已有这条路），但等于重写渲染层。
- **人日 3–5（探针级）**，结论大概率是"性能可以、许可不行"。

### G · 物理 / RL（DeepMimic、AMP、PHC）

- **出处**：DeepMimic（**【论文】** [arXiv 1804.02717](https://arxiv.org/abs/1804.02717)，代码 MIT）、AMP（[arXiv 2104.02180](https://arxiv.org/abs/2104.02180)）、PHC（[arXiv 2305.06456](https://arxiv.org/abs/2305.06456)，Isaac Gym 系）。
- **为什么真实感最高**：接触/摩擦/动量由仿真给，不存在"脚滑"这个 bug，只有"控制不住"。
- **为什么不可交付**：
  1. **训练**：DeepMimic 单动作数小时到数天（GPU）；PHC 全技能集是"GPU·天"级。本机无 NVIDIA，PHC 依赖 Isaac Gym → **直接出局**。
  2. **推理**：每帧要跑策略网络 + PD 控制 + 刚体仿真步进，**【估算】** CPU 0.5–2 ms/角色（还要物理引擎），且状态机式的确定性差。
  3. **可控性**：转向/变速要重训或改 reward；对"艺术指导要它慢半拍回头"这种需求不友好。
- **结论**：**否**。若哪天要做"NPC 被撞/绊倒"，再回来看 AMP（它比 DeepMimic 更适合"风格 + 参考动作"）。

### H · AI 单目动捕重建（造数据，不是运行时）

- **代表与精度**：GVHMR（SIGGRAPH Asia 2024，[arXiv 2409.06662](https://arxiv.org/abs/2409.06662)）、WHAM（CVPR 2024，[arXiv 2312.07531](https://arxiv.org/abs/2312.07531)）、TRAM。世界坐标系下的行走（world-grounded）正是它们的强项，输出 **SMPL(-X) 参数序列**。
- **本机可行性（关键）**：
  - 代码依赖 CUDA 生态（GVHMR 的 DPVO 分支要 `torch-scatter cu121`，**【厂商】** INSTALL.md）；**无 NVIDIA → 本地 CPU 推理**：ViTPose + HMR2 + 后处理，**【估算】** 1–5 s/帧 → 一段 10 s@30fps 的片子要 **5–25 分钟**（能忍，但要跑一晚上才能出 10 条）。
  - 权重在 **Google Drive**（GVHMR INSTALL.md 明写）→ 大陆通常需代理；**HF Space 是替代通道**（`huggingface.co/spaces/LittleFrog/GVHMR` 实测 200）。
  - 还要过 **SMPL / SMPL-X 注册墙**（账号 + 非商用许可）。
- **精度够不够**：脚部抖动是这类方法的通病（WHAM 的解决方案是 `--run_smplify` 后处理）；对"再手修 + 当 MM 库的一条素材"够用，对"直接当主角动画"不够。
- **许可**：SMPL 系**仅限非商用科研**（Meshcapade 才可商用授权）；产出的动作参数在商用时会连带受限。**这是 H 最硬的墙**，不是技术。
- **结论**：**支线**。只在"L1 的库缺某类动作且实在找不到素材"时用，且要接受许可风险。

### I · 资产 / 数据集

详见 [42-数据源与许可](42-数据源与许可.md)，这里只给选型结论：

| 用途 | 选它 | 因为 |
|---|---|---|
| **行走/变速/风格主库** | **100STYLE**（CC BY 4.0，Zenodo 1.37 GB；或重定向到 Geno 骨架的 4.35 GB BVH 包） | 唯一"许可宽松 + 有大量行走变体 + 有统一骨架"的组合 |
| **转身/急停/不平地面** | **CMU mocap**（"free for all uses"，可商用，不可转售数据） | 许可最干净；2605 条 trial、23 个子类（walking/running/uneven terrain…），转身片段散落在 loco trial 里 |
| **更高质量但只做研究** | LAFAN1（CC BY-NC-ND） | 质量最好，但 **ND** 让"重定向/剪辑"本身就有争议 |
| **角色** | Quaternius（CC0）、VRM/VRoid | 只当点云源，不追求写实 |
| **不要用** | Motorica / ZeroEGGS / AMASS(HumanML3D) / Mixamo | 依次：NC、NC、SMPL 派生非商用、大陆不可用 |

### J · 商用 SDK / 中间件

- **web 运行时**：没有。UE5 的 Pose Search 是引擎内（不能搬到浏览器）；Unity 的 Animancer/Rukhanka 是 Unity 限定；three.js 生态里**没有**开箱的 motion matching 库（检索器要自己写 ≈400 行）。
- **可买的"造数据"服务**：Plask / Move.ai / DeepMotion（实测首页均 200）、Rokoko；都是 SaaS + 订阅，产出 FBX/BVH —— 与 H 同定位，但**没有许可毒**，代价是钱与"素材进不了版本库"。
- **Cascadeur**：物理辅助关键帧工具（首页 200），适合"手修 MM 里那几条别扭的片段"，不是运行时方案。
- **结论**：J 不能替代 C，只能加速"H/I 造数据"这一段。

---

## 5. 三条路进 lab 的实测计划（对应 lab 里程碑）

| 步骤 | 做什么 | 产出 | 判据 |
|---|---|---|---|
| **M0** | 点云 + GPU 蒙皮通路（20 骨 → `DataTexture` → `gl.POINTS` 顶点着色器 4 权重） | `lab/` 里 4 个 NPC，各 25 k 点 | 890M 60 fps，`gpuMs` < 8 |
| **M1** | 重定向：100STYLE/CMU BVH → 20 骨 → 烘焙每点权重 | `assets/motions/*.bin` | S1 匀速直走 `footSlide` < 60 |
| **M2** | **L2（B 族）**：blendspace + crossfade + foot lock | `lab` 候选 `b1` | S1–S5 全过，记录 `popMax` |
| **M3** | **L1（C 族）**：特征烘焙 + Kd-tree + 惯性化 + 脚锁 | 候选 `c1` | `animMs ≤ 1.0`，S3 `popMax` < L2 |
| **M4** | **L3（F 族）探针**：ai4anim-webgpu 缩到单帧管线，量 890M 推理耗时与许可 | 报告 + 候选 `f1`（若许可允许） | 60 fps 且 `gpuMs` 不爆；否则否 |
| **M5** | 横向裁决（同一场景、同一相机、S1–S5 + 侧视/正视截图） | `docs/30-METRICS` 评分表 | 选 1 条进第二幕 |

**如果只能做一条**：做 M3（C 族）。**如果 M3 超预算**：M2 是唯一保底；此时把预算花在"多买 2 条 turn 素材 + 手修"上，而不是换技术路线。

---

## 6. 与点云渲染的接口（所有路线的共同地基）

- 每帧要传给 GPU 的只有 **30 个 mat4 = 1.9 KB**（`DataTexture`，4×30 RGBA float，RECON §2 已证实这条路在原项目里跑通过）。
- 每个点需要：位置 12 B + 权重/索引 8 B（4×u8 索引 + 4×u8 权重）= **20 B**；25 k 点 = 500 KB/NPC；4 NPC = 2 MB。
- 顶点着色器每点 4 次矩阵乘 → 25 k×4 = 10 万顶点，**【估算】** 核显 <1 ms。
- **结论**：**动画方案的竞争完全发生在 CPU 侧与"数据是否有真人耦合"上**，渲染不是瓶颈。这也是为什么 B/C/F 三条都能进 lab：它们都能输出骨矩阵。

### 6.1 已有的实测锚点（lab 已跑通，写这份文档时同步）

| 事实 | 出处 | 对本调研的意义 |
|---|---|---|
| 890M 在 `headless:true + --use-angle=d3d11` 下拿到 **真 GPU**（ANGLE / D3D11，非 SwiftShader），fps ≈ 60 | [`out/SUMMARY.md`](../out/SUMMARY.md) §1、§4.1；`out/PROGRESS.log` | "核显 60 fps" 这条底线**已成立**，M0 剩下的只是把方块人换成点云 |
| mock 候选 `animMs 0.31 ms / cpuMs 0.43 ms`（20 骨、3 候选） | 同上 §4.1 | 指标通路与 `animMs` 口径可用；真实候选要在此量级上与 §3 的估算对账 |
| 评测器已能出 `footSlide / cadence / popMax / jerkRMS` 与三视角截图 | 同上 §5、§8 | 本文所有"需实测"的项**都已经有采集管道**，只等真实候选接上 |

> 注意：mock 是方块人 + 简化骨架，**不代表**点云 + GPU 蒙皮的 `gpuMs`；点云侧的 1.35 M 点（全幕）/ 25 k 点（单 NPC）仍要在 M0 实测。

---

## 7. 否掉清单（一句话版）

1. **A**：正弦不是步态——缺三个 rocker、摆动期主动膝屈、骨盆-肩相位耦合。
2. **用"更多帧的乒乓"替代动画**：那是把 2 帧变 30 帧，仍是"播片"，转向/变速时脚会画圈。
3. **D（Learned MM）**：解决的是内存，我们没有内存问题。
4. **E（生成式）**：不可逐帧可控 + 数据许可非商用。
5. **G（RL/物理）**：训练天级、推理要仿真、本机无 NVIDIA。
6. **J（商用 SDK）**：web 端没有可买的运行时中间件。
7. **Mixamo 系一切**：大陆账号不可用（原项目已记录）。
8. **LAFAN1 当主库**：CC BY-**ND**，重定向/剪辑的合法性存疑，只可做研究对照。
9. **AMASS/SMPL 系当主库**：许可非商用 + 需注册。

---

## 8. 引用与性质标注

**论文 / 同行评议**
- Clavet, *Motion Matching and The Road to Next-Gen Animation*, GDC 2018 — [GDC Vault](https://www.gdcvault.com/play/1023280/Motion-Matching-and-The-Road)（演讲，非论文）
- Holden et al., *Learned Motion Matching*, SIGGRAPH 2020 — [PDF](https://static-wordpress.ubisoft.com/montreal.ubisoft.com/wp-content/uploads/2020/07/09154101/Learned_Motion_Matching.pdf)
- Harvey et al., *Robust Motion In-betweening*, SIGGRAPH 2020（LAFAN1 出处）— [Ubisoft La Forge](https://montreal.ubisoft.com/en/automatic-in-betweening-for-faster-animation-authoring/)
- Mason, Starke, Komura, *Real-Time Style Modelling of Human Locomotion…*（100STYLE 出处）— [Zenodo](https://zenodo.org/records/8127870)
- Peng et al., *DeepMimic* — [arXiv 1804.02717](https://arxiv.org/abs/1804.02717)
- Peng et al., *AMP* — [arXiv 2104.02180](https://arxiv.org/abs/2104.02180)
- Luo et al., *PHC* — [arXiv 2305.06456](https://arxiv.org/abs/2305.06456)
- Tevet et al., *MDM* — [arXiv 2209.14916](https://arxiv.org/abs/2209.14916)；Guo et al., *MoMask* — [arXiv 2312.00063](https://arxiv.org/abs/2312.00063)
- Shen et al., *GVHMR* — [arXiv 2409.06662](https://arxiv.org/abs/2409.06662)；Shin et al., *WHAM* — [arXiv 2312.07531](https://arxiv.org/abs/2312.07531)
- Perry & Burnfield, *Gait Analysis: Normal and Pathological Function*（rocker 理论）；Winter, *Biomechanics and Motor Control of Human Movement*（步态动力学）

**厂商 / 文档（当作"工程事实"，不当"性能证明"）**
- Epic, [Motion Matching in Unreal Engine](https://dev.epicgames.com/documentation/en-us/unreal-engine/motion-matching-in-unreal-engine)（Pose Search / PCAKDTree / VPTree）
- Ubisoft La Forge, [Introducing Learned Motion Matching](https://www.ubisoft.com/en-us/studio/laforge/news/6xXL85Q3bF2vEj76xmnmIu/introducing-learned-motion-matching)（590 MB→17 MB→8.5 MB）
- `sweriko/ai4anim-webgpu` [GitHub](https://github.com/sweriko/ai4anim-webgpu) / [demo](https://motionsynth.sweriko.com)（CC BY-NC 4.0）
- `facebookresearch/ai4animationpy` [GitHub](https://github.com/facebookresearch/ai4animationpy)（CC BY-NC 4.0；数据集索引）
- MoMask [README](https://github.com/EricGuo5513/momask-codes)（CPU WebUI 可用）

**本文标注为【估算】的数字，lab 里在哪一步实测**：CPU ms → M2/M3 的 `getMetrics().animMs`；内存 → `performance.memory` + 手工核算库体积；显存 → M4 `gpuMs` + WebGPU 计时器；人日 → M0–M5 的实际耗时回填本表。
