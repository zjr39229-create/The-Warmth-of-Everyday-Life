// 交互注册表 + NPC 台词：把「哪些东西能点、点了发生什么、NPC 说什么」从 main.js 里拆出来。
//
// 为什么单独一个文件：这套东西是**数据 + 回调**，和剧情推进、渲染管线都没有耦合；
// 之前它散在 boot() 里的三处（桌面物件 / NPC 台词 / 充电与手机），中间还夹着车辆和相机，
// 读一遍要在 900 行里跳三次。拆出来以后 main.js 只剩三句调用。
//
// ★ 分工（很重要，别在这里长业务逻辑）：
//   ・这个文件只管"注册"和"锚点跟着谁走"，**不碰状态机** —— 能不能吃、能不能凝视、
//     什么时候算触发，全部由调用方传进来的回调决定（startEat / startGaze / …）。
//   ・台词数据有两个入口，都是数据驱动，加 NPC 不用改代码：
//       ① data/npc_dialogue.json —— 按 id 集中写（旧：字符串；新：{lines,gapMs,angle,anchorDy,once}）
//       ② props.json 里那一具的 `"dialogue": {…}` —— 和资产一起走，复制一份 props 就带走台词
//     优先级 ① > ②；两边都没有 = 这具 NPC 只是**不说话**，但仍然可以在场景里被点亮。
//   ・注册条件是 **蒙皮 NPC（rec.isRig）**，不要求 id 以 npc_ 开头 ——
//     child_01 / npc_auntie 这种命名不一致的也能接上（以前按前缀判断，孩子就一直注册不上）。
import * as THREE from 'three';
import { CONFIG, UP, V3 } from '../core/config.js';
import { PaperBurst } from './tissue.js';
import { SaucerFx } from './dish.js';
import { DialogueLabel } from './dialogue.js';

// ---------------------------------------------------------------- 桌面上的四件
/**
 * 碗 / 蒸汽 / 纸巾盒 / 料碟。
 * 只登记「能聚焦、能触发」的东西；动作通过 onActivate 回调，注册表本身不碰状态机。
 * 光球/外壳用 window.__interact.anchors() 取落点、highlight(id,on) 点亮。
 *
 * @returns {{paperBurst: ?PaperBurst, saucerFx: ?SaucerFx}} 两个特效对象（loop 每帧要驱动）
 */
export function registerTableInteractions({
  interact, layout, stage, state, startEat, startGaze, BOWL_POS, STEAM_POS,
}) {
  interact.register({
    id: 'bowl',
    points: layout.get('B01'),                                  // 碗点云 → 画白 outline
    anchor: BOWL_POS.clone().addScaledVector(UP, 0.09),         // 碗沿中心
    angle: CONFIG.eat.promptAngle,
    label: '吃 面',
    onActivate: () => { if (state.bites < CONFIG.eat.bites && !state.busy) startEat(); },
  });
  interact.register({
    id: 'steam',
    points: [],                                                 // 蒸汽是特效，不进 outline
    anchor: STEAM_POS.clone().addScaledVector(UP, 0.55),        // 灶口蒸汽柱中部
    angle: CONFIG.gaze.steamAngle,
    label: '凝 视',
    enabled: false,
    onActivate: () => { if (state.phase === 'steam' && !state.ending) startGaze(); },
  });

  // D：抽纸盒（点一下抽一张；次数上限在数据表 STORY.battery.gains.tissue.maxUses，2026-11-22 = 5）
  // 纸屑上抛 + 白 outline + 宋体提示。抽纸**加电量**（每张 +0.2%，见 story-data），
  // 所以这里必须把"用了几次"报给情节层：window.__tissueUses 就是那条线。
  let paperBurst = null;
  const tisRec = layout.getRec('TISSUE');
  if (tisRec) {
    paperBurst = new PaperBurst();
    stage.add(paperBurst.pts, 'prop');
    const TISSUE_MAX = CONFIG.story?.data?.battery?.gains?.tissue?.maxUses ?? 5;
    let pulls = 0;
    window.__tissuePulls = 0;
    window.__tissueUses = 0;
    interact.register({
      id: 'tissue',
      points: tisRec.pts,
      anchor: V3(tisRec.pr.at).addScaledVector(UP, 0.07),
      angle: 8,
      label: '抽 纸',
      onActivate: () => {
        if (pulls >= TISSUE_MAX) return;
        pulls++;
        window.__tissuePulls = pulls;
        window.__tissueUses = pulls;                 // ← 情节层读这个算电量
        paperBurst.pull(performance.now(), V3(tisRec.pr.at).addScaledVector(UP, 0.055));
        if (pulls >= TISSUE_MAX) interact.exhaust('tissue');   // 用完就彻底灭（闸门每帧重算也不会再点亮）
      },
    });
  }

  // E：料碟（点一下，辣椒/葱花粒子飞进碗里，碗内料永久增加）
  let saucerFx = null;
  const sauRec = layout.getRec('SAUCER');
  if (sauRec) {
    saucerFx = new SaucerFx();
    // 料碟是 local-space 道具（位置/朝向在材质 uniform 里），要把 rec 交给特效去做"抬碟/倾斜"
    saucerFx.bindSaucer(sauRec, UP);
    // 光照：从场景里找**一份 lit 材质**当光源参考（表/静物都行），粒子每帧抄它的光照 uniform
    const litRef = (layout.items.find((r) => r && r.mat && r.mat.uniforms && r.mat.uniforms.uLAmb) || {}).mat;
    if (!saucerFx.bindLight(litRef)) {
      console.warn('[fx] 找不到受光材质，加料粒子退回 lightrig 默认光照');
    }
    stage.add(saucerFx.fly, 'prop');
    stage.add(saucerFx.persist, 'prop');
    window.__saucerUses = 0;
    // 次数上限在数据表（STORY.battery.gains.saucer.maxUses，2026-11-22 = 2）
    const SAUCER_MAX = CONFIG.story?.data?.battery?.gains?.saucer?.maxUses ?? 2;
    let uses = 0;
    interact.register({
      id: 'saucer',
      points: sauRec.pts,
      anchor: V3(sauRec.pr.at).addScaledVector(UP, 0.03),
      angle: 8,
      label: '加 料',
      onActivate: () => {
        if (uses >= SAUCER_MAX) return;
        // sprinkle 返回 false = 上一次还没演完（正在抬碟/撒/放下），这次点击直接忽略
        const ok = saucerFx.sprinkle(performance.now(),
          V3(sauRec.pr.at).addScaledVector(UP, 0.020),
          BOWL_POS.clone().addScaledVector(UP, 0.055));
        if (!ok) return;
        uses++;
        window.__saucerUses = uses;
        if (uses >= SAUCER_MAX) interact.exhaust('saucer');
      },
    });
  }

  return { paperBurst, saucerFx };
}

// ---------------------------------------------------------------- NPC 台词
/** NPC 台词归一：string / string[] / {lines, gapMs, angle, anchorDy, once} 三种写法都认。
 *  返回 null 表示"这个 NPC 不说话"（不进 interact 注册表）。 */
export function normalizeNpcLine(v) {
  if (!v) return null;
  const D = { angle: 12, anchorDy: 1.25, gapMs: 0, once: false };
  if (typeof v === 'string') return v ? { ...D, lines: [v] } : null;
  if (Array.isArray(v)) {
    const lines = v.filter((x) => typeof x === 'string' && x);
    return lines.length ? { ...D, lines } : null;
  }
  if (typeof v === 'object') {
    const lines = Array.isArray(v.lines) ? v.lines.filter((x) => typeof x === 'string' && x)
      : (typeof v.line === 'string' && v.line ? [v.line] : []);
    if (!lines.length) return null;
    return {
      lines,
      angle: v.angle ?? D.angle,
      anchorDy: v.anchorDy ?? D.anchorDy,
      gapMs: v.gapMs ?? D.gapMs,
      once: v.once ?? D.once,
    };
  }
  return null;
}

/** NPC 交互锚点：会走的 NPC 用 rig 实例的**当前**原点，否则退回 props 里的 at。
 *  dy 是沿 UP 抬多高（1.25 ≈ 头部）。写进 out 以免每帧 new。
 *
 *  ★ 不能用 `V3(rec.pr.at)` 当"这个 NPC 在哪"：走路 NPC 的原点每帧都在动，
 *    出生点会留在原地 —— 表现是"看着空地也亮白框、看着人反而不亮"。 */
export function npcAnchor(rec, dy, out = new THREE.Vector3()) {
  const o = (rec.instance && rec.instance.origin) || V3(rec.pr.at);
  return out.copy(o).addScaledVector(UP, dy);
}

/**
 * NPC 台词 + 锚点跟随（一个实例管全场）。
 *
 * 用法（顺序不能反）：
 *   const talk = makeNpcTalk({ interact, layout });
 *   await talk.load();        // 读 data/npc_dialogue.json（失败只 warn，不影响启动）
 *   talk.registerAll();       // 给"有台词的蒙皮 NPC"逐个注册交互 + 记进 followers
 *   // 每帧：
 *   talk.updateAnchors();     // 让锚点跟着人走（必须在 interact.update 之前）
 *   talk.update(now, view);   // 台词气泡的淡入/上飘/淡出
 */
export function makeNpcTalk({ interact, layout }) {
  const label = new DialogueLabel();
  const followers = [];          // [{ rec, item, dy }]：每帧把 item.anchor 拉到人身上
  const tmp = new THREE.Vector3();
  let lines = {};
  let registered = false;

  async function load(url = './data/npc_dialogue.json') {
    try {
      lines = await (await fetch(url)).json();
    } catch (e) {
      console.warn('[npc] dialogue load failed', e);
      lines = {};
    }
    return lines;
  }

  /** 给所有"有台词的蒙皮 NPC"注册交互。同一具只注册一次（items 里可能有多条记录）。 */
  function registerAll() {
    if (registered) return followers.length;
    registered = true;
    const done = new Set();
    for (const rec of layout.items) {
      const id = rec.pr && rec.pr.id;
      if (!id || !rec.isRig || done.has(id) || !rec.pts) continue;
      done.add(id);
      const spec = normalizeNpcLine(lines[id] || (rec.pr && rec.pr.dialogue));
      if (!spec) continue;
      let spent = false;
      // 锚点给一份初值就行，之后每帧由 updateAnchors() 重算
      const anchorBase = npcAnchor(rec, spec.anchorDy);
      const it = interact.register({
        id,
        points: rec.pts,
        anchor: anchorBase,
        angle: spec.angle,
        label: '',     // U23：NPC 不要可交互提示大字（用户明确说多余）
        silent: true,  // 不发 act2-focus，避免外壳把 id 当调试标签画出来（npc_walk_01）
        onActivate: () => {
          if (spec.once && spent) return;
          spent = true;
          // 锚点在触发这一刻才算：台词要跟着人，不能飘在出生点
          const sayAt = npcAnchor(rec, spec.anchorDy - 0.10);
          label.say(spec.lines, sayAt, performance.now(), spec.gapMs);
        },
      });
      followers.push({ rec, item: it, dy: spec.anchorDy });
    }
    return followers.length;
  }

  /** 每帧：让锚点跟着人走（必须在 interact.update 之前调用） */
  function updateAnchors() {
    for (const nf of followers) nf.item.anchor.copy(npcAnchor(nf.rec, nf.dy, tmp));
  }

  /** 每帧：台词气泡自己的淡入 / 上飘 / 淡出 */
  function update(now, view) { label.update(now, view); }

  return {
    label, followers, load, registerAll, updateAnchors, update,
    /** 当前台词表（调试面板/控制台读） */
    get lines() { return lines; },
  };
}

// ---------------------------------------------------------------- 充电宝 / 手机
/**
 * 这两个交互属于 C 的时间线，但**注册**放在这里，好让"哪些东西能点"只有一个出处。
 * ⚠ 现在默认是停用的（CONFIG.charge.enabled=false / pickup=false）：手机和充电宝
 *   只是桌面上两件普通静物。要恢复就把那两个开关打开，下面的注册原样还在。
 *
 * @param {() => (?object)} getCamera 相机页转场（可能在充电块之后才创建 → 用 getter）
 */
export function registerChargeInteractions({
  interact, charge, getCamera, QS, pwrRec, phnRec, chargeOn,
}) {
  // 充电宝 → 开始充电
  if (pwrRec && phnRec && chargeOn && charge) {
    interact.register({
      id: 'powerbank',
      points: pwrRec.pts,
      anchor: charge.centers().power,
      angle: 10,
      label: '充 电',
      onActivate: () => {
        if (charge.start(performance.now())) interact.setEnabled('powerbank', false);
      },
    });
  }
  // 手机 → 拿起 → 相机页（和充电是两件事，各自独立开关）
  if (phnRec && CONFIG.charge && CONFIG.charge.pickup) {
    interact.register({
      id: 'phone',
      points: phnRec.pts,
      anchor: charge ? charge.centers().phone : V3(phnRec.pr.at).addScaledVector(UP, 0.012),
      angle: 10,
      label: '拿 起 手 机',
      enabled: !chargeOn,
      onActivate: () => {
        window.dispatchEvent(new CustomEvent('act2-phone-pickup', { detail: { id: 'phone' } }));
        const cam = getCamera && getCamera();
        if (cam) cam.enter(performance.now());
      },
    });
  }
}

/** `?dlgTest=<id>`：给该 NPC 播三条示例台词（验证多行机制）。
 *  只往 DOM 里塞 .dlgline，不读不改 npc_dialogue.json，所以不会污染内容。 */
export function runDialogueTest({ talk, layout, QS, delayMs = 800 }) {
  const cid = QS.get('dlgTest') || 'npc_stand_01';
  const rec = layout.getRec(cid);
  if (!rec) return false;
  setTimeout(() => {
    talk.label.say(['测试台词一', '测试台词二', '测试台词三'],
      V3(rec.pr.at).addScaledVector(UP, 1.15), performance.now(), 0);
    console.log('[dlgTest] said 3 lines for', cid);
  }, delayMs);
  return true;
}
