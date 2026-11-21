// 所有 `?tune=* / ?mhud=* / ?mood=*` 调参台的**挂载点**。
//
// 为什么单独一个文件：这些面板本身是数据驱动的（schema 在 dev/*-tune.js、面板本体在 dev/tuner.js），
// 但「哪个参数挂哪块面板、面板上的按钮回调到哪个函数」这段接线以前全塞在 main.js 的 boot() 里，
// 一天就长到 200 多行、和启动流程搅在一起。搬出来以后：
//   * main.js 只留一句 `await mountTuners({...})`；
//   * 加一块新面板 = 在这个文件里加一段 + 在 dev/ 里加一个 schema，不碰启动流程；
//   * 依赖全部**显式注入**（ctx），想知道一块面板用了什么，看这一个参数表就够。
//
// 兼容性约定：所有回调都直接读写 CONFIG 的同一个对象（没有任何副本、没有序列化），
// 所以"面板改一下 → 渲染下一帧就变"这条老行为逐字保留；URL 参数名、面板标题、
// `window.__*Tuner` 这些调试句柄也全部沿用，出图脚本和验收脚本不用改。

/**
 * @param {object} ctx  启动上下文（见 main.js 里调用处的注释；全部是**现有对象/闭包的引用**）
 */
import { importFresh } from './fresh-import.js';
import { RIG, UP } from '../core/config.js';

export async function mountTuners(ctx) {
  const {
    CONFIG, QS, layout, look, view, canvas, channels, stage,
    proxyShadow, reflection, vehicle, audio,
    pushDof, pushVig, dofFocusOn, dofFocusOff, postureEye,
    applyShift, stoolPos, stoolInfo, applyStool, aimAtStool, doPick, getPick,
    pinkPos, pinkInfo, applyPink, aimAtPink, editList, editPick,
    refreshAnchors,
    childRec, childSeatCheck, childElbow, childShadeProbe, applyChild, aimAtChild,
    vehPathFromConfig,
    npcPlace,
    setSwayOn,
  } = ctx;

  // 观察用镜头（W/A/S/D 平移 · Q/E 升降 · Shift 加速 · R 归零）：只挂在两块**摆位**调参台上
  // （?tune=place / ?tune=npcplace），细节见 dev/view-dolly.js 头注释。
  // 挂在这里而不是各块里面：两块共用同一份偏移 —— 换选中项会整块重建面板，
  // 要是偏移跟着面板走，每换一次人就"跳回原机位"，调十个位置得重新挪十次。
  // ★ 它不写 CONFIG、也不在任何 schema 路径上，所以 [复制 JSON] 里没有它（用户要的正是这个）。
  let viewDolly = null;
  const TUNE0 = QS.get('tune');
  const DOLLY_TUNES = ['place', 'pink', 'npcplace', 'auntie', 'cook'];
  if (DOLLY_TUNES.includes(TUNE0)) {
    const D = await importFresh('./view-dolly.js');
    // 把 view 传进去：W 的方向每帧要读 view.yaw（"视角中央"，由 look.update() 写）
    viewDolly = D.mountViewDolly({ view });
    window.__viewDolly = viewDolly;      // 控制台直调：__viewDolly.reset() / .offset.toArray()
  }
  /** 面板最底下那颗"镜头归零"；没挂 dolly 时是空数组（.concat 上去什么都不加） */
  const dollyFooter = () => (viewDolly ? [{ label: '镜头归零 R', fn: () => viewDolly.reset() }] : []);
  /** 把说明那条 note 塞进 schema 尾巴；note 没有 path，collect() 不会把它当参数导出 */
  const withDollyNote = (schema) => {
    if (viewDolly && schema && schema.groups) schema.groups.push(viewDolly.group());
    return schema;
  };
  const dollyStatus = () => (viewDolly ? viewDolly.statusLine() : '');

  // ?tune=npc：NPC 点阵质感调参台（点径 / 颗粒噪声 / 漂浮 / 运动散射 / 残影）。
  // schema 在 dev/npc-tune.js，面板本体仍是 dev/tuner.js —— 加一条就是加一行数据。
  if (QS.get('tune') === 'npc') {
    const [{ openTuner }, N] = await Promise.all([
      importFresh('./tuner.js'), importFresh('./npc-tune.js'),
    ]);
    window.__npcTuner = openTuner(CONFIG, N.NPC_SCHEMA, {
      title: 'NPC 点阵 / 残影',
      status: N.makeNpcStatus(layout),
    });
  }
  // ?tune=shift：桌上一组东西 + 眼位的整体平移（滑条实时生效）。
  if (QS.get('tune') === 'shift') {
    const [{ openTuner }, S] = await Promise.all([
      importFresh('./tuner.js'), importFresh('./shift-tune.js'),
    ]);
    window.__shiftTuner = openTuner(CONFIG, S.SHIFT_SCHEMA, {
      title: 'SHIFT 桌子这一组',
      onChange: (path) => {
        // 三组滑条各自只动自己那一半：拖"视角"不会带着碗跑，反之亦然。
        if (!path || path === '*' || path.startsWith('eyeShift')) {
          applyShift(CONFIG.eyeShift.along || 0, CONFIG.eyeShift.across || 0, 'view',
                     CONFIG.eyeShift.up || 0);
        }
        // itemShift 也走 'props' 这一路：它是在"整组到位"之后叠加的，必须让整组先写一遍。
        if (!path || path === '*' || path.startsWith('propShift') || path.startsWith('itemShift')) {
          applyShift(CONFIG.propShift.along || 0, CONFIG.propShift.across || 0, 'props');
        }
      },
    });
  }
  // ?tune=seat：孩子那张米色凳子的**摆位调参台**（平面位置 + 朝向）。
  // schema 在 dev/seat-tune.js；改完 [复制 JSON]，里面的 stool.at 抄回 props.json 的 S02_D。
  if (QS.get('tune') === 'seat') {
    // 开台时把镜头对准凳子 —— 默认机位是低头看碗的，凳子正好在画外，
    // 不给一个"起点"的话用户第一眼找不到可以拖的东西。
    if (!QS.has('yaw') && !QS.has('pitch') && look && look.set) aimAtStool();
    const [{ openTuner }, S] = await Promise.all([
      importFresh('./tuner.js'), importFresh('./seat-tune.js'),
    ]);
    window.__seatTuner = openTuner(CONFIG, S.SEAT_SCHEMA, {
      title: 'SEAT 孩子凳子',
      status: S.makeSeatStatus(stoolInfo),
      onChange: () => { applyStool(); },
      // 导出时把"算出来的世界坐标"一起带上 —— 复制出去就能直接贴进 props.json
      decorate: (out) => {
        if (out.stool) out.stool.at = stoolPos().toArray().map((v) => +v.toFixed(4));
        const p = getPick();
        if (p) out.pick = p;          // 最近一次准星拾取（给"压平这块"用）
      },
      footerButtons: [
        { label: '对准凳子', fn: () => aimAtStool() },
        { label: '拾取准星 P', fn: () => doPick() },
        { label: '回到拼桌原位', fn: () => { CONFIG.stool.u = 0; CONFIG.stool.v = 0; applyStool(); } },
      ],
    });
    window.addEventListener('keydown', (e) => { if (e.key === 'p' || e.key === 'P') doPick(); });
  }
  // ?tune=pink / ?tune=place：**任意静物**的摆位调参台（选中哪件 → 位置 u/v 沿桌面两轴 / 绝对朝向）。
  // 名字保留 pink 是因为它最早是给粉色凳子做的；现在它是"场景里所有静物的位置工具"。
  // schema 在 dev/place-tune.js；改完 [复制 JSON]，把 pink.at 抄回 props.json 里那条的 at。
  //
  // ★ 2026-11-20：下拉框第一项是「用户（镜头）」—— 选中时整块面板换成眼睛的三个滑条
  //   （前后 / 左右 / 上下），写 CONFIG.eyeShift 并由 applyShift 落到 view.eye。
  //   因为 schema 是"按模式渲染"的，换模式要整块重建（和 ?tune=npcplace 换人同一套办法）。
  if (QS.get('tune') === 'pink' || QS.get('tune') === 'place') {
    if (!QS.has('yaw') && !QS.has('pitch') && look && look.set) aimAtPink();
    const [{ openTuner }, P] = await Promise.all([
      importFresh('./tuner.js'), importFresh('./place-tune.js'),
    ]);
    const isUser = () => CONFIG.pink && CONFIG.pink.sel === P.USER_ID;
    // 眼位三条轴 → applyShift（只动 view，不动桌上那组）
    const applyUser = () => applyShift(
      CONFIG.eyeShift.along || 0, CONFIG.eyeShift.across || 0, 'view',
      CONFIG.eyeShift.up || 0);
    /** 状态行要的眼睛读数：眼位本身 + 三条偏移 + 离地高度 */
    const userInfo = () => {
      const e = view && view.eye;
      if (!e) return null;
      const h = e.dot(UP) + (RIG.ground ? -RIG.ground.d : 1.1194034432406412);
      return {
        eye: [e.x, e.y, e.z], h,
        along: CONFIG.eyeShift.along || 0,
        across: CONFIG.eyeShift.across || 0,
        up: CONFIG.eyeShift.up || 0,
      };
    };

    let tuner = null;
    let gen = 0;
    const build = () => {
      const myGen = ++gen;
      const user = isUser();
      if (tuner) tuner.destroy();
      const statusOf = P.makePlaceStatus(pinkInfo, userInfo);
      tuner = openTuner(CONFIG, withDollyNote(P.makePlaceSchema(editList, { user })), {
        title: user ? 'PLACE 用户（镜头）' : 'PLACE 物件摆位',
        status: () => statusOf() + dollyStatus(),
        onChange: (path) => {
          const p = String(path || '');
          // 换选中项：模式可能在"物件 ↔ 用户"之间翻转 → 整块重建
          if (p.endsWith('pink.sel')) {
            const modeNow = isUser();
            if (modeNow !== user) {
              build();
              // 从"用户"切回物件：编辑器内部还停在 null，先让它认一次目标
              if (!modeNow) { applyPink(); if (refreshAnchors) refreshAnchors(); }
              return;
            }
          }
          if (isUser()) { applyUser(); return; }
          applyPink();
          // 锚点是 register 时 clone 的一份，拖滑条不会自己跟 —— 不刷这一下，
          // 料碟/纸巾/手机的 prompt 会停在老位置（看着像"交互按键丢了"）。
          if (refreshAnchors) refreshAnchors();
        },
        // 导出时把"算出来的世界坐标"一起带上 —— 复制出去就能直接贴进 props.json
        decorate: (out) => {
          if (isUser() || !out.pink) return;
          out.pink.at = pinkPos().toArray().map((v) => +v.toFixed(4));
        },
        footerButtons: (user
          ? [
              { label: '归零（回到默认眼位）', fn: () => {
                  CONFIG.eyeShift.along = 0; CONFIG.eyeShift.across = 0; CONFIG.eyeShift.up = 0;
                  applyUser();
                } },
            ]
          : [
              { label: '对准选中', fn: () => aimAtPink() },
              { label: '拾取准星 P', fn: () => { if (editPick()) { applyPink(); if (refreshAnchors) refreshAnchors(); } } },
              { label: '归零 u/v/z', fn: () => { CONFIG.pink.u = 0; CONFIG.pink.v = 0; CONFIG.pink.z = 0; applyPink(); if (refreshAnchors) refreshAnchors(); } },
            ]).concat(dollyFooter()),
      });
      window.__pinkTuner = tuner;
    };
    build();
    window.addEventListener('keydown', (e) => {
      if (e.key === 'p' || e.key === 'P') {
        if (isUser()) return;                       // 用户模式没有"拾取"，P 键不抢
        if (editPick()) { applyPink(); if (refreshAnchors) refreshAnchors(); }
      }
    });
  }
  // ?tune=npcplace（别名 ?tune=auntie / ?tune=cook）：**蒙皮 NPC 的摆位台** + 这个 NPC 的动作参数。
  // schema 在 dev/npc-place-tune.js；写入路径在 scene/npc-place.js（和静物摆位不是同一条，见那里注释）。
  // 动作那一组**按选中那具正在跑的动作渲染**（注册表在 dev/motion-tune.js）：
  // 换人时整块面板重建 —— 这是"面板永远只显示真实存在的旋钮"最省事的实现。
  //
  // ★「打开永远是阿姨那套」的老毛病（用户 2026-11-20 报第二次）：
  //   默认选中以前**写死** npc_auntie，所以每次进 ?tune=npcplace 看到的都是阿姨的旋钮；
  //   加上 `?tune=auntie` 这个旧书签，看上去就像"换成卫衣小伙没生效"。
  //   现在选谁有三级兜底：?npc=<id>（URL） > 上次选的那位（localStorage） > 阿姨 > 第一个。
  //   面板顶端还会把「当前：卫衣小伙 · 动作 loiter · schema 11-20 00:31」印出来，谁也别猜。
  //   `?tune=cook` 是给煮面阿姨的直达书签：它**强制**选中 npc_noodle_cook（不看 localStorage），
  //   因为"打开面板调煮面"这件事本身就该落到她身上。
  const TUNE_NAME = QS.get('tune');
  if (TUNE_NAME === 'npcplace' || TUNE_NAME === 'auntie' || TUNE_NAME === 'cook') {
    const [{ openTuner }, N, M] = await Promise.all([
      importFresh('./tuner.js'), importFresh('./npc-place-tune.js'), importFresh('./motion-tune.js'),
    ]);
    const SEL_KEY = 'act2.npcPlace.sel';
    const ids = npcPlace.list();
    // 下拉框里除了所有蒙皮 NPC，还有一项「用户（镜头）」= 调玩家自己的眼位（u/v/z 同轴）。
    // 它没有 rig、没有动作，所以下面每个"按 id 找实例"的地方都要先把它挡掉。
    const isUserSel = () => CONFIG.npcPlace.sel === N.USER_ID;
    const remembered = () => { try { return localStorage.getItem(SEL_KEY); } catch { return null; } };
    const forced = TUNE_NAME === 'cook' ? 'npc_noodle_cook' : null;
    const want = forced || QS.get('npc') || QS.get('npcsel') || remembered();
    CONFIG.npcPlace.sel = (want && (ids.includes(want) || want === N.USER_ID))
      ? want
      : (ids.includes('npc_auntie') ? 'npc_auntie' : (ids[0] || null));
    const remember = () => {
      try { localStorage.setItem(SEL_KEY, String(CONFIG.npcPlace.sel || '')); } catch { /* 无痕模式 */ }
    };
    /** 眼睛偏移 → 真正挪眼位（main.js 的 applyShift 会带上 view 和派生状态） */
    const applyUser = () => {
      const s = CONFIG.eyeShift || {};
      applyShift(s.along || 0, s.across || 0, 'view', s.up || 0);
    };
    if (!isUserSel()) npcPlace.select(CONFIG.npcPlace.sel);
    const cur = () => (isUserSel() ? null : npcPlace.byId(CONFIG.npcPlace.sel));
    const motionOf = () => {
      const r = cur();
      return (r && r.instance && r.instance.motion) || null;
    };
    /** 换人：朝向滑条跟着这个 NPC 现在的角度走（不拖就不动） */
    const grabYaw = () => {
      const r = cur();
      if (!r) return;                 // 「用户（镜头）」没有朝向
      CONFIG.npcPlace.yaw = Number(r.pr.yaw) || 0;
    };
    const applyPlace = () => {
      if (isUserSel()) { applyUser(); return; }
      npcPlace.apply({
        id: CONFIG.npcPlace.sel,
        u: CONFIG.npcPlace.u || 0,
        v: CONFIG.npcPlace.v || 0,
        z: CONFIG.npcPlace.z || 0,
        yaw: CONFIG.npcPlace.yaw,
      });
    };
    grabYaw();
    applyPlace();
    // 开台就把镜头对准它：默认机位是低头看碗的，NPC 往往正好在画外，
    // 不给一个起点的话第一眼就是"面板有、人找不到"。
    if (!isUserSel() && !QS.has('yaw') && !QS.has('pitch')) npcPlace.aim(CONFIG.npcPlace.sel);

    let npcTuner = null;
    let gen = 0;                  // 第几代面板：只有最新那一代的 status 才有资格触发重建
    const build = () => {
      const myGen = ++gen;
      const mo = motionOf();      // 这份面板是为哪个 motion 对象渲染的
      const user = isUserSel();
      if (npcTuner) npcTuner.destroy();
      const statusOf = N.makeNpcPlaceStatus(npcPlace, () => {
          // 自检：选中的那具换了、面板却没重建 → 立刻重建一次。
          // 正常路径是 onChange('npcPlace.sel')，这里只是兜底：任何一条漏掉的换人路径
          //（脚本改 CONFIG.npcPlace.sel、别人调 npcPlace.select…）都不会留下
          // "面板上是上一个人的旋钮、看起来完全正常"这种状态。gen 挡住旧面板的重复触发。
          if (gen === myGen && !isUserSel() && motionOf() !== mo) build();
          const m = motionOf();
          return m && m.debugState ? m.debugState() : null;
        }, () => [view.eye.x, view.eye.y, view.eye.z]);
      npcTuner = openTuner(CONFIG, withDollyNote(N.makeNpcPlaceSchema(() => npcPlace.list(), mo, { isUser: user })), {
        title: user
          ? `NPC 摆位 / 动作 · ${N.USER_LABEL}`
          : `NPC 摆位 / 动作 · ${N.npcLabel(CONFIG.npcPlace.sel)}`,
        status: () => statusOf() + dollyStatus(),
        // 动作参数直接写进 motion.p（item.root 指过去），只有"轮播时长"那一组走 setSequence，
        // 由 motion-tune.js 里的适配器自己完成 —— 所以这里不需要再推一次。
        onChange: (path) => {
          const p = String(path || '');
          if (p.endsWith('npcPlace.sel')) {
            if (!isUserSel()) npcPlace.select(CONFIG.npcPlace.sel);
            remember();
            grabYaw();
            build();                       // 动作组整套换掉（用户模式没有动作组）
            return;
          }
          if (p.startsWith('eyeShift') || p === '*') { if (isUserSel()) applyUser(); }
          if (isUserSel()) return;
          if (!p || p === '*' || p.startsWith('npcPlace')) applyPlace();
        },
        // 导出时把当前动作的参数一起带上：{ npcPlace:{...}, motion:{ name, ...旋钮 } }
        decorate: (out) => {
          if (isUserSel()) return;         // 用户模式只导出 eyeShift
          const snap = M.motionSnapshot(motionOf());
          if (snap) out.motion = snap;
        },
        footerButtons: (user
          ? [
              { label: '归零（回默认眼位）', fn: () => {
                  CONFIG.eyeShift.along = 0; CONFIG.eyeShift.across = 0; CONFIG.eyeShift.up = 0;
                  applyUser();
                } },
            ]
          : [
              { label: '对准它', fn: () => npcPlace.aim(CONFIG.npcPlace.sel) },
              { label: '归零 u/v', fn: () => { CONFIG.npcPlace.u = 0; CONFIG.npcPlace.v = 0; applyPlace(); } },
            ]).concat(dollyFooter()),
      });
      window.__npcPlaceTuner = npcTuner;
    };
    build();
    window.__npcPlace = npcPlace;      // 控制台直调：__npcPlace.apply({id,u,v,yaw}) / aim(id)
  }
  // ?mhud=child：只挂「他现在到底在演什么」的实时标识，不带动参数的面板。
  // ?tune=child 会自动带上它 —— 调朝向 / 光的时候本来就得同时看见动作状态。
  // 为什么不复用 ?hud=：`?hud=0` 已经用来隐藏画面上那层信息 HUD 了，同名两个含义会打架。
  let childHud = null;
  if (QS.get('mhud') === 'child' || QS.get('tune') === 'child') {
    if (!QS.has('yaw') && !QS.has('pitch') && look && look.set) aimAtChild();
    const M = await importFresh('./motion-hud.js');
    childHud = M.openMotionHud({
      rec: childRec,
      view,
      // 变体中文名由坐姿 motion 定，HUD 不猜；这里只覆盖孩子身上真会演到的那三种
      labels: { idle: '发呆', finger: '吃手指', gaze: '四处张望' },
      avoidRight: QS.get('tune') === 'child' ? 330 : 0,
    });
    window.__childHud = childHud;
  }
  // ?tune=child：幼童 NPC 的调参台（朝向 / 坐姿 / 光影对比 / 影子倍率）。
  // schema 在 dev/child-tune.js；改完 [复制 JSON]，把 yawAbs 与光值抄回 props.json 的 child_01。
  if (QS.get('tune') === 'child') {
    const [{ openTuner }, C] = await Promise.all([
      importFresh('./tuner.js'), importFresh('./child-tune.js'),
    ]);
    window.__childTuner = openTuner(CONFIG, C.CHILD_SCHEMA, {
      title: 'CHILD 幼童',
      status: C.makeChildStatus(childShadeProbe, () => {
        const r = childRec();
        if (!r) return null;
        const e = postureEye({ fwd: 0, drop: 0 });
        return { dist: r.instance.origin.distanceTo(e), seat: childSeatCheck(), elbow: childElbow() };
      }, childHud ? () => childHud.state : null),
      onChange: () => { applyChild(); },
      decorate: (out) => {
        if (out.child) out.child.yawAbs = +CONFIG.child.yaw.toFixed(1);
      },
      footerButtons: [
        { label: '对准孩子', fn: () => aimAtChild() },
        { label: '动作标识 开/关', fn: () => { if (childHud) childHud.toggle(); } },
        { label: 'A/B 关影子', fn: () => { if (proxyShadow) proxyShadow.setEnabled(!proxyShadow.enabled); } },
      ],
    });
    aimAtChild();
  }
  // ?tune=lit：静物受光调参台（整体亮度 / 环境光 / 方向项，全局倍率，实时生效）。
  // schema 在 dev/lit-tune.js；调完 [复制 JSON] 贴回 config.js 的 litProp 段。
  if (QS.get('tune') === 'lit') {
    const [{ openTuner }, LT] = await Promise.all([
      importFresh('./tuner.js'), importFresh('./lit-tune.js'),
    ]);
    window.__litTuner = openTuner(CONFIG, LT.LIT_SCHEMA, {
      title: 'LIT 静物受光',
      status: LT.makeLitStatus(layout),
    });
  }
  // ?tune=refl：地面湿反射调参台（增益 / 上限 / 贴地高度 / 距离 / 湿度）。
  // schema 在 dev/refl-tune.js；改完 [复制 JSON] 贴回 config.js 的 refl 段。
  if (QS.get('tune') === 'refl') {
    const [{ openTuner }, R] = await Promise.all([
      importFresh('./tuner.js'), importFresh('./refl-tune.js'),
    ]);
    window.__reflTuner = openTuner(CONFIG, R.REFL_SCHEMA, {
      title: 'REFL 地面湿反射',
      status: R.makeReflStatus(reflection),
      onChange: () => { if (reflection) reflection.apply(); },
      footerButtons: [
        { label: 'A/B 关掉反射', fn: () => { if (reflection) reflection.setEnabled(!reflection.enabled); } },
      ],
    });
  }
  // ?tune=shadow：代理阴影调参台（强度 / 最小亮度差 / 贴地暗区 / 软边 / 静物体积投影）。
  // schema 在 dev/shadow-tune.js；改完 [复制 JSON] 贴回 config.js 的 shadow 段。
  // 面板上还有两个"看"的按钮：诊断视图（遮挡率画成品红）、A/B 关掉阴影。
  if (QS.get('tune') === 'shadow') {
    const [{ openTuner }, S] = await Promise.all([
      importFresh('./tuner.js'), importFresh('./shadow-tune.js'),
    ]);
    window.__shadowTuner = openTuner(CONFIG, S.SHADOW_SCHEMA, {
      title: 'SHADOW 代理阴影',
      status: S.makeShadowStatus(proxyShadow),
      onChange: () => { if (proxyShadow) proxyShadow.apply(); },
      footerButtons: [
        { label: '诊断视图 开/关', fn: () => { if (proxyShadow) proxyShadow.setDebug(!proxyShadow.cfg.debug); } },
        { label: 'A/B 关掉阴影', fn: () => { if (proxyShadow) proxyShadow.setEnabled(!proxyShadow.enabled); } },
      ],
    });
  }
  // ?tune=veh：校车起点调参台（起点后延 / 横移 / 车速）。
  // 终点 B(5,-7) 焊死，速度默认不变 —— 起点往后拉只会让路径变长、车更早出现。
  // 滑条改的是 CONFIG.vehicle，onChange 里立刻重算路径并喂给车辆（跑着的这一趟也生效）。
  if (QS.get('tune') === 'veh') {
    const [{ openTuner }, V] = await Promise.all([
      importFresh('./tuner.js'), importFresh('./veh-tune.js'),
    ]);
    window.__vehTuner = openTuner(CONFIG, V.VEH_SCHEMA, {
      title: 'VEH 校车起点',
      status: V.makeVehStatus(vehPathFromConfig),
      onChange: () => { if (vehicle) vehicle.setPath(vehPathFromConfig()); },
      footerButtons: [
        { label: '立刻重开一趟', fn: () => { if (vehicle) { vehicle.t0 = null; vehicle.next = 0; } } },
      ],
    });
  }
  // ?tune=dof：景深调参台（焦点策略 / 虚化强度 / bloom）。
  // schema 在 dev/dof-tune.js；改完 [复制 JSON] 贴回 config.js 的 dof 段。
  if (QS.get('tune') === 'dof') {
    const [{ openTuner }, S] = await Promise.all([
      importFresh('./tuner.js'), importFresh('./dof-tune.js'),
    ]);
    window.__dofTuner = openTuner(CONFIG, S.DOF_SCHEMA, {
      title: 'DOF 景深',
      status: S.makeDofStatus(stage.post),
      onChange: () => pushDof(),
      footerButtons: [
        { label: 'A/B 关/开景深', fn: () => { CONFIG.dof.enabled = !CONFIG.dof.enabled; pushDof(); } },
        { label: '切焦点模式', fn: () => {
          const order = ['auto', 'bowl', 'fixed'];
          CONFIG.dof.mode = order[(order.indexOf(CONFIG.dof.mode) + 1) % order.length];
          pushDof();
        } },
        // 锁定效果的现场演示：锁到灶口（6 m 外），桌上一片立刻就虚了
        { label: '试锁灶口', fn: () => { dofFocusOn('demo', CONFIG.refs.steam); } },
        { label: '解除锁定', fn: () => { dofFocusOff(); } },
      ],
    });
  }
  // ?tune=vig：暗角调参台（半径 / 强度 / 中心 / 暖黑）。
  // schema 在 dev/vig-tune.js；改完 [复制 JSON] 贴回 config.js 的 vig 段。
  if (QS.get('tune') === 'vig') {
    const [{ openTuner }, S] = await Promise.all([
      importFresh('./tuner.js'), importFresh('./vig-tune.js'),
    ]);
    window.__vigTuner = openTuner(CONFIG, S.VIG_SCHEMA, {
      title: 'VIG 暗角',
      status: S.makeVigStatus(),
      onChange: () => pushVig(),
      footerButtons: [
        { label: 'A/B 关/开暗角', fn: () => { CONFIG.vig.on = !CONFIG.vig.on; pushVig(); } },
        { label: '回正中', fn: () => { CONFIG.vig.centerX = 0.5; CONFIG.vig.centerY = 0.5; pushVig(); } },
        // 把"压掉多少"本身画出来：白 = 压满，黑 = 不动 —— 一眼看出椭圆贴没贴边
        { label: '形状可视化', fn: () => {
          const on = !stage.post.matComposite.uniforms.uVigDbg.value;
          stage.post.setVigDebug(!!on);
        } },
      ],
    });
  }
  // ?tune=bed：背景音（bed）的质感调参台 —— 闷 / 噪点 / 晃动 + 每条 bed 的音量。
  // schema 在 dev/bed-tune.js；改完 [复制 JSON] 贴回 audio.json 的 quality 段。
  // 会**等一下 audio.ready**：清单（4 条 bed 的解码）没到位时面板没有对象可写，
  // 与其挂一屏红色的 ⚠，不如晚几秒出现。素材还缺时 load() 很快返回，不会卡。
  if (QS.get('tune') === 'bed') {
    try {
      if (audio && audio.ready) await audio.ready;
      const S = await importFresh('./bed-tune.js');
      window.__bedTuner = S.mountBedTune(audio);
    } catch (e) {
      console.error('[tune=bed] 面板挂载失败（场景照常运行）：', e);
    }
  }
  // ?gait=check：步态指标探针（见 dev/gait-check.js）。和 ?gait=old 不冲突
  // （后者只认字面量 'old'），可以叠：?gait=check 单开，或者 ?tune=walk&gait=check 一起。
  if (QS.get('gait') === 'check') {
    try {
      const GC = await importFresh('./gait-check.js');
      const gaitCheck = GC.mountGaitCheck({ layout, QS });
      window.__gaitCheck = gaitCheck;
    } catch (e) {
      console.error('[gait=check] 指标探针挂载失败（场景照常运行）：', e);
    }
  }
  // ?gait=legs：腿部探针（见 dev/leg-probe.js）—— 量"鞋底到底有没有踩在地上"。
  // 和 ?gait=check 的区别写在那个文件头：check 量的是横向蹭/身体窜，这个量的是**离地高度**。
  if (QS.get('gait') === 'legs') {
    try {
      const LP = await importFresh('./leg-probe.js');
      window.__legProbe = LP.mountLegProbe({ layout, QS });
    } catch (e) {
      console.error('[gait=legs] 腿部探针挂载失败（场景照常运行）：', e);
    }
  }
  // ?tune=walk[&npc=<props id>]：街上走路 NPC 的调参台（2026-11-21 重写，见 dev/walk-tune.js）。
  //
  // 面板是**自给自足**的一整块：选人 / 时间周期 / 起终点 / 步态 / 导出，全在 walk-tune.js 里，
  // 这里只负责把依赖递进去。所以它不再走 dev/tuner.js 的 schema 那套 —— 旧的 schema 是按
  // 正弦步态 walk.js 的参数表长出来的，换成 gait 之后那些字段一个都不存在了。
  //
  // ★ 观察镜头（W/A/S/D + Q/E + Shift + R）由**面板自己**挂（walk-tune.js 末尾），
  //   所以 DOLLY_TUNES 里把 'walk' 去掉了 —— 两边各挂一个会同时改同一个偏移量（两倍速）。
  if (QS.get('tune') === 'walk') {
    // 面板挂了也不能把整幕带下去：它只是调试工具，boot 后半段还有正经工作（__act2 等）。
    try {
      const W = await importFresh('./walk-tune.js');
      const walkTuner = W.mountWalkTune({ layout, look, view, npcPlace, proxyShadow, qs: QS });
      window.__walkTuner = walkTuner;
      window.__walk = walkTuner;
    } catch (e) {
      console.error('[tune=walk] 面板挂载失败（场景照常运行）：', e);
    }
  }
  // ?tune=stage：**分阶段视角调参台**（S0 / S1 / S2S3 三选一 + 全套平滑/边界/阻尼滑条）。
  // 和 ?tune=1 的区别：那台改的是全局 CONFIG.look；这台改的是
  // CONFIG.story.data.states[i].look —— 情节层每帧把它写进 CONFIG.look，所以拖一下立刻生效。
  // 注意 tune=stage 会**自动启用情节层**（见 main.js 的 STORY_MODE），否则改了没有生效的地方。
  if (QS.get('tune') === 'stage') {
    const [{ openTuner }, S] = await Promise.all([
      importFresh('./tuner.js'), importFresh('./story-look-tune.js'),
    ]);
    const states = (CONFIG.story && CONFIG.story.data && CONFIG.story.data.states) || [];
    if (states.length) {
      // 面板的"根对象"：sel 是可写字段，look 是**动态**取当前阶段的 look，
      // global 直接引用 CONFIG.look（那几项不随阶段变，情节层也不覆盖）。
      const root = {
        // 跟 ?storyState= 同步：出图/对参数时面板显示的段 = 画面上真正在跑的那一段
        sel: (QS.has('storyState') ? (['s0', 's1', 's2'][Math.min(2, Math.max(0, +QS.get('storyState') || 0))]) : 's0'),
        get look() { return states[S.stageIndex(root.sel, states.length)].look; },
        get dof() { return states[S.stageIndex(root.sel, states.length)].dof; },
        get vig() { return states[S.stageIndex(root.sel, states.length)].vig; },
        // 脉冲配方是**全局一份**（景深 + 暗角共用），所以不挂在某一段下面
        pulse: (CONFIG.story && CONFIG.story.data && CONFIG.story.data.pulse) || {},
        // 吃面明暗包络也是**全局一份**（在 battery 下面，不随段）
        bite: (CONFIG.story && CONFIG.story.data && CONFIG.story.data.battery
          && CONFIG.story.data.battery.biteLight) || {},
        global: CONFIG.look,
      };
      window.__stageTuner = openTuner(root, S.STAGE_LOOK_SCHEMA, {
        title: '视角限制 · 分阶段',
        // 每帧读数：圆心/半径/越界深度/此刻那股力，以及"往各方向推会停在哪"。
        status: S.makeStageStatus(
          look,
          () => (states[S.stageIndex(root.sel, states.length)] || {}).id || '?',
          () => {
            const ref = (states[S.stageIndex(root.sel, states.length)] || {}).look?.centerRef;
            return ref === 'charge' ? '充电宝' : ref === 'noodles' ? '面碗' : '自定义';
          },
          // 景深/脉冲读数：读情节层自己的 info()，不在面板里重算
          () => (window.__act2 && window.__act2.story ? window.__act2.story.info() : null),
        ),
        // 调参时必须能"立刻用手感验证"，但剧情还在 s0。这两个按钮只切**表现层**用哪一段，
        // 不动 bitesDone / 闸门 / 电量（见 StoryLayer.previewIndex）。
        buttons: [
          { label: '预览这一段', fn: () => {
            const st = window.__act2 && window.__act2.story;
            if (st) st.previewIndex = S.stageIndex(root.sel, states.length);
          } },
          { label: '回到实际进度', fn: () => {
            const st = window.__act2 && window.__act2.story;
            if (st) st.previewIndex = null;
          } },
        ],
        footerButtons: [
          // 圆心默认跟着"场景里的某件东西"走；想围着别处转就点这个，它会切成自定义并写死角度。
          { label: '圆心 = 当前朝向', fn: () => {
            S.grabCenter(root.sel, states, look && look.view);
            window.__stageTuner?.sync?.();
          } },
        ],
        onChange: () => {
          // 拖 S2 时同步到 S3（两段共用一套参数）；别的阶段什么也不做。
          S.syncStage(root.sel, states);
        },
      });
    }
  }
  // ?tune=charge：充电动画编排台（2026-11-21）。
  // schema 在 dev/charge-tune.js；配方写的是 CONFIG.chargeChoreo —— ChargeChoreo 每帧按签名
  // 重建，所以拖滑条**下一帧就变**，不用重播。时间轴滑块是独立 root + export:false，
  // 拖它 = 定格（state 不推进），点 [播放一遍] 解除定格。
  // ⚠ 没加 ?charge=1 时这里会提示"时间线没建起来" —— 面板自己不会替你改开关。
  if (QS.get('tune') === 'charge') {
    const [{ openTuner }, S] = await Promise.all([
      importFresh('./tuner.js'), importFresh('./charge-tune.js'),
    ]);
    const getCharge = () => (window.__act2 && window.__act2.charge) || null;
    // 开台先把镜头对准充电宝（默认机位是低头看碗，充电宝在画框下沿）
    if (!QS.has('yaw') && !QS.has('pitch')) {
      const c = getCharge();
      if (c) {
        try {
          const b = view.bearingTo(c.centers().power);
          look.set(b.yaw, b.pitch - 0.06);
        } catch (e) { /* 机位算不出来就保持原样 */ }
      }
    }
    window.__chargeTuner = openTuner(CONFIG, S.CHARGE_SCHEMA, {
      title: 'CHARGE 充电编排',
      status: S.makeChargeStatus(getCharge),
      onChange: (path) => {
        const c = getCharge();
        if (!c) return;
        if (path === 'scrubT' || path === '*') {
          // 拖时间轴 → 定格；拖配方 → 只让画面重算（scoped 为空 = 不动定格）
          if (path === 'scrubT') c.scrubSec = S.CHARGE_SCRUB.scrubT;
        }
      },
      decorate: (out) => S.decorateChargeInfo(out, getCharge),
      footerButtons: [
        { label: '播放一遍', fn: () => {
          const c = getCharge();
          if (c) { c.scrubSec = null; c.restart(performance.now()); }
          window.__chargeTuner?.sync?.();
        } },
        { label: '定格 0 s', fn: () => {
          const c = getCharge();
          if (c) { S.CHARGE_SCRUB.scrubT = 0; c.scrubSec = 0; window.__chargeTuner?.sync?.(); }
        } },
        { label: '复位配方', fn: () => {
          if (CONFIG.chargeChoreo && window.__chargeDefaults) {
            S.resetChargeChoreo(window.__chargeDefaults);
            window.__chargeTuner?.sync?.();
          }
        } },
        { label: '对准充电宝', fn: () => {
          const c = getCharge();
          if (!c) return;
          try {
            const b = view.bearingTo(c.centers().power);
            look.set(b.yaw, b.pitch - 0.06);
          } catch (e) { /* ignore */ }
        } },
      ],
    });
  }
  // ?tune=1：镜头调参台（平滑 / 俯仰极限 / 静止晃动全部可调，改完 [复制 JSON] 贴回来即可落盘）。
  // schema 在 dev/look-tune.js，面板本体在 dev/tuner.js —— 两者都是数据驱动，
  // 以后要给别的子系统做调参台，复用 openTuner 即可，不用改这里。
  const TUNE_NAMED = ['npc', 'shadow', 'refl', 'lit', 'shift', 'seat', 'pink', 'place', 'child', 'dof', 'vig', 'veh', 'walk',
    'npcplace', 'auntie', 'cook', 'charge', 'bed',
    // 下面三个不是"调参台"意义上的 tune，是**情节层开关**（见 main.js 的 STORY_MODE）：
    //   interaction    = 强制开（历史写法；现在不写也是开的）
    //   stage          = 开 + 挂分阶段视角台
    //   nointeraction  = 关 = 旧版第二幕。摆位 / 出图要"没有闸门"的干净场景时用这个（或任一 ?tune=<子系统>）
    'interaction', 'stage', 'nointeraction'];
  if (QS.has('tune') && !TUNE_NAMED.includes(QS.get('tune'))) {
    const [{ openTuner }, { LOOK_SCHEMA, makeLookStatus }] = await Promise.all([
      importFresh('./tuner.js'), importFresh('./look-tune.js'),
    ]);
    window.__tuner = openTuner(CONFIG, LOOK_SCHEMA, {
      title: 'LOOK 镜头',
      status: makeLookStatus(look, view, canvas),
      onChange: (path) => {
        // 调参台改的就是 CONFIG，这里只需要把派生状态同步过来
        if (path === '*' || path === 'look.sway.enabled') setSwayOn(CONFIG.look.sway.enabled !== false);
      },
    });
  }
  // ?mood=1：亮度 / 温暖程度调参台。
  // 关键帧在 CONFIG.mood.keys（第一口前中后 / 第二口 / 第三口 / 蒸汽转场起终），
  // 过渡仍然是 director 的 smoothstep，面板只改锚点。
  if (QS.has('mood')) {
    const [{ openTuner }, M] = await Promise.all([
      importFresh('./tuner.js'), importFresh('./mood-tune.js'),
    ]);
    const live = M.makeLiveState(channels);
    const ref = { current: null };
    window.__moodLive = live;
    ref.current = openTuner(CONFIG, M.makeMoodSchema(live), {
      title: 'MOOD 亮度 / 温暖',
      status: M.makeMoodStatus(channels, live),
      onChange: () => M.applyLive(channels, live),
      footerButtons: M.makePreviewButtons(channels, live, ref),   // 11 个关键帧预览，挂在面板最底部
    });
    window.__moodTuner = ref.current;
    M.applyLive(channels, live);
  }
  return { childHud };
}
