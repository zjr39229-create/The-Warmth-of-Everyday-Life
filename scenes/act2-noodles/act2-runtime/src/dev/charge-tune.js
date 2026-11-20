// 充电动画调参台（?tune=charge）—— 纯数据 schema，面板本体是 dev/tuner.js。
//
// 面板分两半：
//   上半 = **配方**（CONFIG.chargeChoreo，拖了下一帧就变，因为 ChargeChoreo 每帧按签名重建）；
//   下半 = **时间轴**（只给这块面板用，`root` 是独立对象 + export:false，不会混进 [复制 JSON]）。
//
// 注意：本面板里的数字**不是**独立可调的"观感旋钮"，它们之间有几何约束，代码会兜底：
//   · 倾斜角要更高 → 升起必须更高，超预算（maxRiseH）就自动把角度收小（状态栏会红字告诉你）；
//   · 最后一拍默认 'auto'（解到远端正好落地），关掉 tipAuto 才用 tipDeg 那个数；
//   · 手机与充电宝**恒共面 / 长边恒平行**，这不是参数，是参数化保证的 —— 想在画面里看到
//     "贴不齐"，只能改 align / gap / along。
import { CONFIG } from '../core/config.js';

/** 时间轴滑块的宿主（export:false，不进导出的 JSON） */
export const CHARGE_SCRUB = { scrubT: 0 };

export const CHARGE_SCHEMA = {
  groups: [
    {
      name: '对齐 / 间距',
      items: [
        { type: 'note',
          text: '手机先飞到"与充电宝上表面共面、边界线平行"的位置（这一段是刚性参数化的，\n'
              + '所以全程共面、边界线恒平行 —— 画面里贴不齐只能靠下面三个数）。\n'
              + '★ 贴哪条边 = "上部/下部"在哪：导演口径是**短边（宽）贴短边**，两件接龙、\n'
              + '  顺着**长轴**倒下去，只倒 8°（"轻微"）。第一版做成长边贴长边（倒 19°）是错的。' },
        { path: 'chargeChoreo.align', label: '贴哪条边', type: 'select',
          options: [{ value: 'width', label: '短边贴短边（接龙，默认）' },
                    { value: 'length', label: '长边贴长边（并排，旧版）' },
                    { value: 'cross', label: '长边贴短边（互相垂直）' }],
          hint: 'width：手机短边（宽）贴充电宝短边，长轴共线、倒下去的是长。'
              + 'length：长边贴长边，并排躺着、倒下去的是宽（第一版）。' },
        { path: 'chargeChoreo.gap', label: '边到边间隙', min: 0, max: 0.02, step: 0.001, fmt: 3, scale: 1,
          hint: '米。0 会让两片点云在接缝处深度打架，留 1~3 mm。' },
        { path: 'chargeChoreo.along', label: '沿边错位', min: -0.05, max: 0.05, step: 0.002, fmt: 3,
          hint: '米。0 = 两件的东西中线对齐；正值往共享边的 + 方向挪。' },
        { path: 'chargeChoreo.hover', label: '悬空高度', min: 0, max: 0.004, step: 0.0002, fmt: 4,
          hint: '米。手机底面离充电宝上表面多少（躲共面 z-fighting，1 mm 以内看不见）。' },
      ],
    },
    {
      name: '升起（两件同步）',
      items: [
        { type: 'note',
          text: '导演要"升起较小的高度"。但倾斜时充电宝的远侧下角会往桌面里扎，\n'
              + '所以升起有个下限（状态栏里的"需要"）；预算 maxRiseH 一卡住，倾斜角自动让路。' },
        { path: 'chargeChoreo.riseH', label: '升起', min: 0, max: 0.06, step: 0.001, fmt: 3,
          hint: '米。太小会被自动顶到"够用 + 余量"。' },
        { path: 'chargeChoreo.maxRiseH', label: '升起预算', min: 0.005, max: 0.08, step: 0.001, fmt: 3,
          hint: '米。倾斜角再大也不超过这个高度 —— 超了就自动收小角度。' },
        { path: 'chargeChoreo.clearMargin', label: '离桌余量', min: 0, max: 0.02, step: 0.001, fmt: 3,
          hint: '米。最低角离桌面至少留这么多。' },
        { path: 'chargeChoreo.flyArc', label: '飞行抛物弧', min: 0, max: 0.06, step: 0.002, fmt: 3,
          hint: '米。手机飞过去时额外抬起的弧顶；穿不穿充电宝另有几何兜底，不用靠这个。' },
      ],
    },
    {
      name: '起势 · 倾斜与就位重叠（导演 2026-11-21）',
      items: [
        { type: 'note',
          text: '上升之后：**整对绕共享边旋转**（倾斜）和**手机下移去接触**（就位）这两件事\n'
              + '"起始时间错开、动作时间重叠" —— 手机在整对还在转的时候就开始往下挪。\n'
              + '两段时长都比顺序版长一点（同时在跑）。状态栏会报起始/重叠窗口与"此刻几段在动"。' },
        { path: 'chargeChoreo.tiltDeg', label: '倾斜角', min: 0, max: 45, step: 0.5, fmt: 1,
          hint: '度。正 = 抬手机那一侧（充电宝远侧往桌面上压）。' },
        { path: 'chargeChoreo.tiltSec', label: '倾斜时长', min: 0.2, max: 4, step: 0.05, fmt: 2 },
        { path: 'chargeChoreo.seatIn', label: '往里挪', min: 0, max: 0.03, step: 0.001, fmt: 3,
          hint: '米。沿（已倾斜的）平面往充电宝里挪这么多 = "手机下部与充电宝上部接触"。"' },
        { path: 'chargeChoreo.seatSec', label: '就位时长', min: 0.2, max: 4, step: 0.05, fmt: 2 },
        { path: 'chargeChoreo.seatLag', label: '就位 · 晚多少起跑', min: -0.5, max: 1.5, step: 0.05, fmt: 2,
          hint: '秒。0 = 和倾斜同时起跑；出厂 0.35（倾斜已经转起来约三分之一时，手机开始往下挪）' },
        { path: 'chargeChoreo.untiltSec', label: '转回时长', min: 0.2, max: 4, step: 0.05, fmt: 2 },
      ],
    },
    {
      name: '尾段 · 三段重叠（导演 2026-11-21）',
      items: [
        { type: 'note',
          text: '手机下移接触之后：**整体转回 + 整体落下 + 手机相对整体下倒** 三段**同时**进行，\n'
              + '只把起始时间错开一点点（lag）。所以要"动作时间有重合" —— 一接一个会显得僵。\n'
              + '时长给得比顺序版长，因为它们同时在跑。状态栏会报重叠窗口与"此刻几段在动"。' },
        { path: 'chargeChoreo.untiltSec', label: '转回时长', min: 0.2, max: 4, step: 0.05, fmt: 2 },
        { path: 'chargeChoreo.landSec', label: '落下时长', min: 0.2, max: 4, step: 0.05, fmt: 2 },
        { path: 'chargeChoreo.landLag', label: '落下 · 晚多少起跑', min: -0.5, max: 1.5, step: 0.05, fmt: 2,
          hint: '秒。0 = 和"转回"同时起跑；负值 = 更早（给得太晚就跟顺序版一样僵）' },
        { path: 'chargeChoreo.tipSec', label: '下倒时长', min: 0.2, max: 4, step: 0.05, fmt: 2 },
        { path: 'chargeChoreo.tipLag', label: '下倒 · 晚多少起跑', min: -0.5, max: 1.5, step: 0.05, fmt: 2,
          hint: '秒。出厂 0.45：等它开始倒的时候，整对已经转回一半、快落定了' },
      ],
    },
    {
      name: '落桌 / 最后下倒 · 角度',
      items: [
        { path: 'chargeChoreo.tipAuto', label: '角度自动', type: 'check',
          hint: '开 = 解到"手机上部正好落在桌面上"（推荐）。关掉才用下面的手给角度。' },
        { path: 'chargeChoreo.tipDeg', label: '下倒角', min: 0, max: 45, step: 0.5, fmt: 1,
          hint: '度。只有"角度自动"关掉时才生效。' },
      ],
    },
    {
      name: '节拍 / 缓动',
      items: [
        { path: 'chargeChoreo.riseSec', label: '升起用时', min: 0.2, max: 3, step: 0.05, fmt: 2,
          hint: '手机飞行与升起同长（这一段是"同时"发生的）。' },
        { path: 'chargeChoreo.ease', label: '缓动', type: 'select',
          options: [{ value: 'smooth', label: 'smooth（默认）' }, { value: 'in', label: 'in' },
                    { value: 'out', label: 'out' }, { value: 'linear', label: 'linear' }] },
      ],
    },
    {
      name: '时间轴（只看，不导出）',
      items: [
        { type: 'note',
          text: '拖这个滑块 = 定格在第 N 秒（状态机不动：不推进充电、不触发充满）。\n'
              + '点 [播放一遍] 解除定格，从头跑一次真实动画。' },
        { path: 'scrubT', root: CHARGE_SCRUB, export: false,
          label: '定格到', min: 0, max: 8, step: 0.02, fmt: 2,
          hint: '秒。总时长 = 六拍之和（状态栏有）。' },
      ],
    },
  ],
};

/** 每帧状态栏：把"这一帧到底在干什么"和几何体检摊开，红字 = 需要动手了 */
export function makeChargeStatus(getCharge) {
  return () => {
    const C = getCharge && getCharge();
    if (!C || !C.choreo) {
      return '<span class="warn">充电时间线没建起来</span>：\n'
        + '· CONFIG.charge.enabled 是 false 且没加 ?charge=1；或\n'
        + '· PWR / PHN 不是 local-space 物件（缺 uBasis/uOrigin）。';
    }
    const m = C.choreo.metrics();
    const p = C.pose;
    const mm = (v) => (v * 1000).toFixed(1);
    const ov = C.choreo.overlap;
    const lines = [];
    lines.push(`状态 <b>${C.state}</b>　节拍 <b>${p ? p.phase : '—'}</b>`
      + (p && p.active && p.active.length > 1
        ? `　<span class="warn">同时在动：${p.active.join(' + ')}</span>` : '')
      + `　已播 <b>${C.playT.toFixed(2)}</b> / ${C.choreo.totalSec.toFixed(2)} s`
      + (C.scrubSec !== null ? '　<span class="warn">定格中</span>' : ''));
    // 时间线一行：六拍的起点（重叠处一眼就能看出来）
    lines.push('排期 ' + C.choreo.phases
      .map((q) => `${q.id} ${q.t0.toFixed(2)}→${(q.t0 + q.dur).toFixed(2)}`).join('　'));
    lines.push(`此刻 θ <b>${p ? (p.theta * 180 / Math.PI).toFixed(1) : '—'}°</b>`
      + `（相对桌面）　下倒 φ <b>${p ? (p.tip * 180 / Math.PI).toFixed(1) : '—'}°</b>`
      + `（相对整对，目标 ${m.tipDeg}°）　离地 ${p ? mm(p.lift || 0) : '—'} mm`);
    if (ov) {
      lines.push(`重叠：起势 <b>${ov.front.from.toFixed(2)} → ${ov.front.to.toFixed(2)} s</b>`
        + `（倾斜 + 就位，${(ov.front.to - ov.front.from).toFixed(2)} s）　`
        + `尾段 <b>${ov.tail.from.toFixed(2)} → ${ov.tail.to.toFixed(2)} s</b>`
        + `（转回 + 落下 + 下倒，${(ov.tail.to - ov.tail.from).toFixed(2)} s）`);
    }
    lines.push(`升起 <b>${mm(m.riseH)} mm</b> = max(配方 ${mm(C.cfg.riseH)}，需要 ${mm(m.riseNeed)} + 余量)`
      + `　预算 ${mm(m.riseBudget)} mm`);
    lines.push(`倾斜 <b>${m.tiltDeg}°</b>（想要 ${m.tiltDegWant}°）`
      + `　手机行程 <b>${mm(m.phoneTravel)} mm</b>`
      + `　贴边 ${m.align}（手机${m.phoneEdge === 'short' ? '短' : '长'}边 / 充电宝${m.powerEdge === 'short' ? '短' : '长'}边${m.endToEnd > 0.9 ? '，接龙' : '，并排'}）`);
    lines.push(`最终：远端离桌 <b>${mm(m.farEdgeH)} mm</b>`
      + `　近端 <b>${mm(m.nearEdgeH)} mm</b>`
      + `　（充电宝厚 ${mm(m.topH)} mm，所以近端就该停在这附近）`);
    if (m.tiltCapped) {
      lines.push(`<span class="warn">倾斜角被升起预算收小了</span>：想要 ${m.tiltDegWant}° → 实际 ${m.tiltDeg}°。`
        + '想更斜就把 maxRiseH 调大（升得更高），或者接受现在这个角度。');
    }
    if (Math.abs(m.farEdgeH) > 0.0015) {
      lines.push(`<span class="warn">远端没落在桌面上</span>（差 ${mm(m.farEdgeH)} mm）：`
        + '要么把"角度自动"打开，要么把下倒角调到' + `${m.tipDeg}°` + '附近。');
    }
    if (m.nearEdgeH <= 0.001) {
      lines.push('<span class="warn">近端贴到桌面了</span>：手机等于整片掉下来 —— 把"往里挪"调小一点。');
    }
    if (C.cfg.hover <= 0) lines.push('<span class="warn">悬空高度是 0</span>：两片共面会在接缝处打架（深度闪烁）。');
    return lines.join('\n');
  };
}

/** 时间轴的宿主对象（mount-tuners 里把这个递给 openTuner 的 root 之外的地方用） */
export function chargeScrubRoot() { return CHARGE_SCRUB; }

/** [复制 JSON] 里额外带一份"算出来的体检"，方便对账（不是配置，别贴回 config） */
export function decorateChargeInfo(out, getCharge) {
  const C = getCharge && getCharge();
  if (!C || !C.choreo) return out;
  const m = C.choreo.metrics();
  out._computed = {
    总时长秒: m.totalSec,
    实际倾斜角: m.tiltDeg,
    升起米: m.riseH,
    最后下倒角: m.tipDeg,
    最终远端离桌米: m.farEdgeH,
    最终近端离桌米: m.nearEdgeH,
  };
  return out;
}

/** 复位配方到出厂值（面板按钮用） */
export function resetChargeChoreo(defaults) {
  for (const k of Object.keys(defaults)) CONFIG.chargeChoreo[k] = defaults[k];
  return CONFIG.chargeChoreo;
}
