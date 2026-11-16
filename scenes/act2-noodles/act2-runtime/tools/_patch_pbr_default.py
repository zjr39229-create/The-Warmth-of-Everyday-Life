import re
p = 'src/main.js'
s = open(p, encoding='utf-8').read()

# 1) 让 PBR 手机默认启用（?pbrOff=1 仅用于 fps A/B 对照）
s = s.replace("  if (QS.has('pbrPhone')) {\n    try {\n      const { GLTFLoader }", "  if (!QS.has('pbrOff')) {\n    try {\n      const { GLTFLoader }")
s = s.replace("      stage.scene.add(root);\n      if (phn) phn.pts.visible = false;",
              "      root.userData.phoneRoot = true;\n      stage.scene.add(root);\n      if (phn) {\n        phn.pts.visible = false;          // 默认启用 PBR 后删掉点云手机\n        window.__phnRec = phn;\n      }")
# 2) 每帧同步网格位姿到点云动画的 uOrigin/uBasis（拿起/翻转/相机页由原逻辑驱动）
s = s.replace("  if (vehicle) vehicle.update(performance.now());",
"""  if (vehicle) vehicle.update(performance.now());
  // PBR 手机：位姿跟随点云手机动画（拿起/翻转/相机页仍走原 CameraMode）
  if (window.__pbrPhone && window.__phnRec) {
    const u = window.__phnRec.mat.uniforms;
    const m3 = u.uBasis.value;
    const e = m3.elements;
    const m4 = new THREE.Matrix4().set(
      e[0], e[3], e[6], u.uOrigin.value.x,
      e[1], e[4], e[7], u.uOrigin.value.y,
      e[2], e[5], e[8], u.uOrigin.value.z,
      0, 0, 0, 1);
    window.__pbrPhone.position.copy(u.uOrigin.value);
    window.__pbrPhone.quaternion.setFromRotationMatrix(m4);
    window.__pbrPhone.visible = window.__phnRec.pts.material.uniforms.uFade.value > 0.01 || true;
  }""")
open(p, 'w', encoding='utf-8').write(s)
print('pbr phone default + pose sync')
