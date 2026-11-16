import io
p = 'src/scene/charge.js'
s = open(p, encoding='utf-8').read()
s = s.replace("if (this.phone) this.phone.pts.visible = true;",
              "if (this.phone && !window.__pbrPhone) this.phone.pts.visible = true;   // PBR 手机启用时不再显示点云")
open(p, 'w', encoding='utf-8').write(s)

p = 'src/scene/camera.js'
s = open(p, encoding='utf-8').read()
s = s.replace("    this.phone.pts.visible = true;",
              "    this.phone.pts.visible = !window.__pbrPhone;   // PBR 手机由 mesh 负责显示")
open(p, 'w', encoding='utf-8').write(s)
print('gated point-cloud phone in charge/camera')
