import re
p = 'src/scene/vehicle.js'
s = open(p, encoding='utf-8').read()

# 1) kick 时带上初始 pan
s = s.replace("payload: { bus: 'street', id: 'car_pass', action, gain: 0.5 } }",
              "payload: { bus: 'street', id: 'car_pass', action, gain: 0.5, pan: this._pan ?? -0.8 } }")

# 2) 每帧按车 x 发 pan（12 → −2 对应 −0.8 → +0.8）
s = s.replace("""    this.shadow.material.uniforms.uOrigin.value.copy(u);
    this.reflection.material.uniforms.uOrigin.value.copy(u);""",
"""    this.shadow.material.uniforms.uOrigin.value.copy(u);
    this.reflection.material.uniforms.uOrigin.value.copy(u);
    // 声像平移：车 x 12 → −2 映射 pan −0.8 → +0.8（右侧为正）
    const nx = Math.min(1, Math.max(0, (12.0 - u.x) / 14.0));
    this._pan = -0.8 + 1.6 * nx;
    window.__carPan = this._pan;   // 调试/采样
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({ v: 1, type: 'audio', act: 'act2', payload: { action: 'pan', id: 'car_pass', pan: this._pan, fade: 60 } }, '*');
      }
    } catch (e) { /* 静音降级 */ }""")
open(p, 'w', encoding='utf-8').write(s)
print('pan wired')
