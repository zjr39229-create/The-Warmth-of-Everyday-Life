# -*- coding: utf-8 -*-
"""shadow_audit.py —— P2 地面接触阴影验收

对比 shadow-on / shadow-off 同机位截图：
  ① 影子最大压暗 ≥12%（在影子区域内 |Δ|）
  ② 影子边缘梯度连续（无硬边）：沿"暗→亮"过渡带取一阶差分，报告最大跳变与分位
  ③ 影子面积占比、平均压暗（给 lead 看量级）
  ④ 读 shadow-ab.json 报告加载耗时 + 稳态 fps
输出 shots/light/shadow-audit.json + 差异热图
"""
import json
import os
from pathlib import Path

import numpy as np
from PIL import Image

HERE = Path(__file__).resolve().parent
D = str(HERE.parent / "shots" / "light")
LUM = np.array([0.2126, 0.7152, 0.0722])


def load(p):
    return np.asarray(Image.open(os.path.join(D, p)).convert("RGB")).astype(np.float64) / 255.0


def audit(name):
    on = load(f"shadow-on-{name}.png")
    off = load(f"shadow-off-{name}.png")
    Lo, Lf = on @ LUM, off @ LUM
    d = Lo - Lf                       # 负 = 变暗
    dark = np.clip(-d, 0, 1)
    m = dark > 0.02                   # 被认为是影子的像素
    out = {
        "view": name,
        "shadow_frac": round(float(m.mean()), 4),
        "max_darken": round(float(dark.max()), 4),
        "mean_darken_in_shadow": round(float(dark[m].mean()) if m.any() else 0.0, 4),
        "p95_darken": round(float(np.percentile(dark[m], 95)) if m.any() else 0.0, 4),
    }
    # 边缘梯度：在影子 mask 内，沿 x/y 的亮度一阶差分；与"非影子区"的天然纹理梯度对比
    gy, gx = np.gradient(Lo)
    g = np.hypot(gx, gy)
    edge_band = m & ~_erode(m)        # 影子外缘一带
    inner = _erode(m)
    out["grad_edge_p99"] = round(float(np.percentile(g[edge_band], 99)) if edge_band.any() else 0.0, 4)
    out["grad_inner_p99"] = round(float(np.percentile(g[inner], 99)) if inner.any() else 0.0, 4)
    out["grad_bg_p99"] = round(float(np.percentile(g[~m], 99)), 4)
    out["hard_edge"] = bool(out["grad_edge_p99"] > max(3.0 * out["grad_bg_p99"], 0.12))
    return out, dark


def _erode(m, k=2):
    """二值腐蚀（用 numpy 移位实现，避免依赖 scipy）"""
    out = m.copy()
    for _ in range(k):
        e = out.copy()
        e[1:, :] &= out[:-1, :]
        e[:-1, :] &= out[1:, :]
        e[:, 1:] &= out[:, :-1]
        e[:, :-1] &= out[:, 1:]
        out = e
    return out


res = []
for name in ("npc", "street", "hero"):
    if not (os.path.exists(os.path.join(D, f"shadow-on-{name}.png"))
            and os.path.exists(os.path.join(D, f"shadow-off-{name}.png"))):
        print("skip (missing)", name)
        continue
    r, dark = audit(name)
    res.append(r)
    print(json.dumps(r, ensure_ascii=False))
    hm = np.zeros((*dark.shape, 3))
    hm[..., 0] = np.clip(dark * 6, 0, 1)
    hm[..., 1] = np.clip(dark * 2, 0, 1)
    Image.fromarray((hm * 255).astype(np.uint8)).save(os.path.join(D, f"shadow-heat-{name}.png"))

report = {"per_view": res}
p = os.path.join(D, "shadow-ab.json")
if os.path.exists(p):
    ab = json.load(open(p, encoding="utf-8"))
    report["timing"] = {
        k: {"fps": v.get("fps"), "loadMs": v.get("loadMs"), "gs": v.get("gs")}
        for k, v in ab.get("views", {}).items()}
json.dump(report, open(os.path.join(D, "shadow-audit.json"), "w", encoding="utf-8"),
          ensure_ascii=False, indent=2)
print("wrote shadow-audit.json")
