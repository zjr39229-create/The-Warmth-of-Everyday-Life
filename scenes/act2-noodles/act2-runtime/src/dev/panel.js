// 调参台（只在 ?rig=debug 时加载）。
//
// 原则：
//   * 每条滑动条的 id 就是 motion 参数里的键名 —— 面板里叫什么、JSON 里就叫什么，不会有第二套名字；
//   * 所有改动立刻生效，不需要重启；
//   * 面板顶部实时显示"客观指标"（支撑期脚的世界漂移 mm/帧、够不够得着、相位），
//     因为调参时人眼会被远处的透视骗，指标不会；
//   * [复制 JSON] 把当前参数打成 props.json 能直接用的片段，粘回去就落盘。
import * as THREE from 'three';
const GROUPS = [
  { name: '步幅 / 节奏', keys: [
    ['stride', '步幅 m/循环', 0.30, 1.20, 0.01],
    ['speed', '速度 m/s', 0.20, 1.60, 0.01],
    ['duty', '支撑比', 0.40, 0.80, 0.01],
  ] },
  { name: '脚', keys: [
    ['stepH', '抬脚高度 m', 0.01, 0.14, 0.005],
    ['heelStrike', '脚跟着地角 °', -35, 0, 1],
    ['toeOff', '脚尖蹬地角 °', 0, 45, 1],
  ] },
  { name: '骨盆 / 躯干', keys: [
    ['pelvisBob', '骨盆起伏 m', 0, 0.06, 0.002],
    ['pelvisSway', '骨盆左右摆 m', 0, 0.04, 0.002],
    ['pelvisYaw', '骨盆扭转 °', 0, 10, 0.5],
    ['shoulderCounter', '肩反向系数', 0, 1, 0.05],
    ['lean', '躯干前倾 °', -4, 12, 0.5],
    ['headStab', '头部稳定', 0, 1, 0.05],
  ] },
  { name: '手臂', keys: [
    ['armSwing', '前后摆幅 °', 0, 40, 1],
    ['armOut', '自然外张 °', 0, 12, 0.5],
    ['elbow', '肘部常弯 °', 0, 40, 1],
    ['pocketIn', '插兜·内收 °', 0, 30, 1],
    ['pocketBack', '插兜·后摆 °', -10, 30, 1],
    ['pocketElbow', '插兜·折肘 °', -110, -20, 1],
  ] },
];

const CSS = `
#rigpanel{position:fixed;right:10px;top:10px;width:308px;max-height:calc(100vh - 20px);
  overflow-y:auto;z-index:40;background:rgba(10,12,14,.92);color:#cfd6d3;
  border:1px solid #2a3138;border-radius:4px;padding:10px 12px;
  font:12px/1.5 Consolas,"Microsoft YaHei",monospace;user-select:none}
#rigpanel h4{margin:10px 0 4px;font-size:11px;color:#7f8c8a;letter-spacing:.08em;font-weight:400}
#rigpanel .row{display:flex;align-items:center;gap:6px;margin:2px 0}
#rigpanel .row label{flex:0 0 86px;color:#9aa8a5;font-size:11px}
#rigpanel .row input[type=range]{flex:1;height:14px}
#rigpanel .row .v{flex:0 0 46px;text-align:right;color:#e8f0ec;font-size:11px}
#rigpanel .stat{color:#9fb;font-size:11px;white-space:pre-line;margin:6px 0;
  border-top:1px solid #232a30;padding-top:6px}
#rigpanel .stat b{color:#fff;font-weight:400}
#rigpanel .bad{color:#f88}
#rigpanel button{background:#1b2228;color:#cfe;border:1px solid #303a42;border-radius:3px;
  padding:3px 8px;margin:6px 6px 0 0;font:11px Consolas,monospace;cursor:pointer}
#rigpanel button:hover{background:#243039}
#rigpanel .head{display:flex;justify-content:space-between;align-items:center;color:#dfe}
`;

export function openRigPanel(layout, view) {
  const rec = (layout.items || []).find((x) => x.isRig);
  if (!rec) { console.warn('[rig] 没有蒙皮 NPC'); return; }
  const inst = rec.instance;
  const p = inst.motion ? inst.motion.p : {};

  const el = document.createElement('div');
  el.id = 'rigpanel';
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);
  document.body.appendChild(el);

  const head = document.createElement('div');
  head.className = 'head';
  head.innerHTML = `<span>RIG · ${rec.pr.id}</span><span id="rp-fps" style="color:#7f8c8a">–</span>`;
  el.appendChild(head);

  const stat = document.createElement('div');
  stat.className = 'stat';
  el.appendChild(stat);

  const slider = (key, label, min, max, step) => {
    const row = document.createElement('div');
    row.className = 'row';
    const l = document.createElement('label'); l.textContent = label;
    const inp = document.createElement('input');
    inp.type = 'range'; inp.min = min; inp.max = max; inp.step = step;
    inp.value = p[key] ?? min;
    const v = document.createElement('span'); v.className = 'v';
    v.textContent = (+inp.value).toFixed(step < 0.01 ? 3 : 2);
    inp.addEventListener('input', () => {
      p[key] = +inp.value;
      v.textContent = (+inp.value).toFixed(step < 0.01 ? 3 : 2);
    });
    row.append(l, inp, v);
    return row;
  };

  for (const g of GROUPS) {
    const h = document.createElement('h4'); h.textContent = g.name; el.appendChild(h);
    for (const k of g.keys) el.appendChild(slider(...k));
  }

  // 相位拖动（暂停时用：一帧一帧看落脚）
  const h = document.createElement('h4'); h.textContent = '相位（暂停后可拖）'; el.appendChild(h);
  const prow = document.createElement('div'); prow.className = 'row';
  const pl = document.createElement('label'); pl.textContent = 'phase';
  const pin = document.createElement('input');
  pin.type = 'range'; pin.min = 0; pin.max = 0.999; pin.step = 0.005; pin.value = 0;
  pin.addEventListener('input', () => {
    inst.phase = +pin.value; inst.laps = 0; inst.travel = (+pin.value) * (p.stride || 0.6);
  });
  const pv = document.createElement('span'); pv.className = 'v'; pv.textContent = '0.00';
  prow.append(pl, pin, pv); el.appendChild(prow);

  let paused = false;
  const btn = (label, fn) => { const b = document.createElement('button'); b.textContent = label; b.onclick = fn; el.appendChild(b); return b; };
  const bPause = btn('暂停', () => {
    paused = !paused;
    inst.motion._savedSpeed = inst.motion._savedSpeed ?? p.speed;
    p.speed = paused ? 1e-9 : inst.motion._savedSpeed;
    bPause.textContent = paused ? '继续' : '暂停';
  });
  btn('复制 JSON', () => {
    const out = {};
    for (const g of GROUPS) for (const k of g.keys) out[k[0]] = +(+p[k[0]]).toFixed(4);
    const txt = JSON.stringify({ motion: { name: (rec.pr.motion && rec.pr.motion.name) || 'walk', params: out } }, null, 2);
    console.log('[rig] 当前参数：\n' + txt);
    if (navigator.clipboard) navigator.clipboard.writeText(txt).catch(() => {});
    stat.innerHTML = '<b>参数已复制到剪贴板（也打印在控制台）</b>\n' + stat.dataset.base;
  });
  btn('重置', () => location.reload());

  // ---- 放置：点画面上的一点 = 把 NPC 挪到那个地面点（比来回猜坐标快得多）
  const UPV = new THREE.Vector3(0.006258409919355812, -0.9921369857137043, -0.12500013553675077).normalize();
  const GC = 1.1194034432406412;          // 地面平面： p·UP + GC = 0
  let placing = false;
  const bPlace = btn('放置 NPC（点地面）', () => {
    placing = !placing;
    bPlace.textContent = placing ? '点地面一下…（再点此取消）' : '放置 NPC（点地面）';
    bPlace.style.background = placing ? '#3a2a10' : '';
  });
  const canvas = document.getElementById('c');
  canvas.addEventListener('click', (e) => {
    if (!placing || document.pointerLockElement) return;
    const r = canvas.getBoundingClientRect();
    const ndcX = ((e.clientX - r.left) / r.width) * 2 - 1;
    const ndcY = 1 - ((e.clientY - r.top) / r.height) * 2;
    const b = view.basis();
    const focal = (canvas.height / 2) / Math.tan(view.fov * Math.PI / 360);
    const dir = b.fwd.clone().multiplyScalar(focal)
      .addScaledVector(b.right, ndcX * canvas.width / 2)
      .addScaledVector(b.up, ndcY * canvas.height / 2).normalize();
    const den = dir.dot(UPV);
    if (Math.abs(den) < 1e-4) return;
    const t = -(view.eye.dot(UPV) + GC) / den;
    if (t <= 0.2) return;
    const P = view.eye.clone().addScaledVector(dir, t);
    inst.baseOrigin.copy(P);
    inst.resetPath();
    inst.origin.copy(P);
    rec.pr.at = [+P.x.toFixed(4), +P.y.toFixed(4), +P.z.toFixed(4)];
    const txt = JSON.stringify({ at: rec.pr.at });
    console.log('[rig] 放置 →', txt, ' 距离', t.toFixed(2), 'm');
    if (navigator.clipboard) navigator.clipboard.writeText(txt).catch(() => {});
    stat.innerHTML = `<b>已放到 (${P.x.toFixed(2)}, ${P.z.toFixed(2)})，距离 ${t.toFixed(2)} m</b>\n` +
      'at 已复制到剪贴板（方向改 yaw）';
  });

  // 实时指标：支撑期脚在世界里的漂移
  // 世界坐标沿"前进方向 f"的分量 = travel − local.y（basis 把局部 +y 映射到 −f），
  // 所以不需要三角函数，直接拿这两个数相减就是世界位置，任意 yaw 都成立。
  let lastT = performance.now(), fpsAcc = 0, fpsN = 0;
  let prev = null, driftMax = 0;
  function tick() {
    const now = performance.now();
    fpsAcc += now - lastT; lastT = now; fpsN++;
    const sk = rec.rig;
    const fi = sk.bone('Foot.L');
    const l = sk.pos(fi, new THREE.Vector3());
    const wf = inst.travel - l.y;          // 世界"前进方向"上的坐标
    const wl = l.x;                        // 横向（世界 right 分量）
    const stance = inst.phase < (p.duty || 0.62);
    if (prev && stance && prev.stance) {
      const d = Math.hypot(wf - prev.wf, wl - prev.wl) * 1000;
      driftMax = Math.max(driftMax * 0.997, d);
    }
    prev = { wf, wl, stance };
    if (!stance) prev = null;

    if (fpsN >= 10) {
      document.getElementById('rp-fps').textContent = (1000 / (fpsAcc / fpsN)).toFixed(0) + ' fps';
      fpsAcc = 0; fpsN = 0;
    }
    pv.textContent = (+inst.phase).toFixed(2);
    const over = inst.reachOver || 0;
    stat.innerHTML =
      `相位 <b>${inst.phase.toFixed(2)}</b>  已走 <b>${inst.travel.toFixed(2)}</b> m\n` +
      `世界 <b>${inst.origin.x.toFixed(2)}, ${inst.origin.z.toFixed(2)}</b>  (${inst.state})\n` +
      `脚滑（支撑期）<b>${driftMax.toFixed(2)}</b> mm/帧 ` +
      `<span class="${driftMax > 3 ? 'bad' : ''}">${driftMax > 3 ? '× 超标' : '✓'}</span>\n` +
      `骨盆高 <b>${(inst.hipZ || 0).toFixed(3)}</b> m\n` +
      (over > 0.001 ? `<span class="bad">腿够不着 ${(over * 1000).toFixed(0)} mm</span>` : '腿够得着 ✓');
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
}
