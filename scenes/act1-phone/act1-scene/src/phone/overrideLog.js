// 只用于定位 lookOverride 泄漏：所有 set/clear 都留 tag + 位置 + pitch。
// 正式逻辑仍然直接写 player.lookOverride，这个函数只是包了一层日志（不改行为）。
export function setLookOverride(player, tag, value) {
  if (!player) return;
  if (typeof window !== 'undefined') {
    const arr = window.__OVR = window.__OVR || [];
    arr.push({
      t: Math.round(performance.now()),
      tag,
      set: value !== null && value !== undefined,
      pitchDeg: +(player.pitch * 180 / Math.PI).toFixed(1),
      x: +player.pos.x.toFixed(2),
      z: +player.pos.z.toFixed(2),
      feet: +player.feet.toFixed(2),
    });
    if (arr.length > 400) arr.shift();
  }
  player.lookOverride = value;
}
