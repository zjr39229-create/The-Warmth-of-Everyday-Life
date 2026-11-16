# -*- coding: utf-8 -*-
"""rig_diff.py —— 逐项核对：实测 rig vs 现在运行时/烘焙用的参数

输出偏差表（角度/点积/桌面光照预测），写 shots/light/rig-diff.json
"""
import json
import os

import numpy as np

REF = r"E:\Integration\_work\ref-act2-scene\act2-scene\assets\light_rig.json"
OUT = r"E:\Integration\scenes\act2-noodles\act2-runtime\shots\light\rig-diff.json"
rig = json.load(open(REF))
UP = np.array(rig["up"], float)
AMB = np.array(rig["ambient"]["colour"], float)
KEY_C = np.array(rig["key"]["colour"], float)
KEY_D = np.array(rig["key"]["direction"], float)
KEY_I = float(rig["key"]["intensity"])
SGN_C = np.array(rig["sign"]["colour"], float)
SGN_D = np.array(rig["sign"]["direction"], float)
SGN_I = float(rig["sign"]["intensity"])
GN = np.array(rig["ground"]["n"], float)
GD = float(rig["ground"]["d"])

# 现在烘焙/运行时实际用的（embed_model_v2.py / bake_props_lit.py / config.js）
CUR = {
    "AMB": np.array([0.098, 0.076, 0.064]),
    "KEY_C": np.array([0.665, 0.570, 0.546]),
    "KEY_D": np.array([-0.546, 0.761, -0.349]),
    "KEY_I": 1.55,
    "SGN_C": np.array([0.92, 0.96, 1.00]),
    "SGN_D": np.array([-0.351, 0.921, -0.170]),
    "SGN_I": 1.40,
}
# config.js 的 RIG.light（另一处副本）
CFG_LIGHT = {"dir": np.array([-0.546, 0.761, -0.349]), "intensity": 1.55}


def ang(a, b):
    a = a / np.linalg.norm(a)
    b = b / np.linalg.norm(b)
    return float(np.degrees(np.arccos(np.clip(a @ b, -1, 1))))


def lit(n, amb=AMB, kc=KEY_C, kd=KEY_D, ki=KEY_I, sc=SGN_C, sd=SGN_D, si=SGN_I):
    lam = max(0.0, -(n @ kd))
    sgn = max(0.0, -(n @ sd))
    return amb + kc * lam * ki + sc * sgn * si


n_up = UP                      # 桌面/地面法线 = up
n_front = np.array([0.0, 0.0, 1.0])   # 朝 +Z 的竖面（粗略代表 NPC 正面朝向）

rows = []
rows.append(("ambient", np.round(AMB, 4).tolist(), np.round(CUR["AMB"], 4).tolist(),
             "一致" if np.allclose(AMB, CUR["AMB"], atol=1e-3) else "不同"))
rows.append(("key.colour", np.round(KEY_C, 4).tolist(), np.round(CUR["KEY_C"], 4).tolist(),
             "一致" if np.allclose(KEY_C, CUR["KEY_C"], atol=1e-3) else "不同"))
rows.append(("key.intensity", KEY_I, CUR["KEY_I"], "一致" if abs(KEY_I - CUR["KEY_I"]) < 0.1 else "不同"))
rows.append(("key.direction", np.round(KEY_D, 4).tolist(), np.round(CUR["KEY_D"], 4).tolist(),
             f"相差 {ang(KEY_D, CUR['KEY_D']):.1f}°"))
rows.append(("sign.colour", np.round(SGN_C, 4).tolist(), np.round(CUR["SGN_C"], 4).tolist(), "一致"))
rows.append(("sign.direction", np.round(SGN_D, 4).tolist(), np.round(CUR["SGN_D"], 4).tolist(),
             f"相差 {ang(SGN_D, CUR['SGN_D']):.2f}°"))
rows.append(("sign.intensity", SGN_I, CUR["SGN_I"], "一致"))

# 关键点积
d_key_up = float(KEY_D @ UP)
d_key_bake_up = float(CUR["KEY_D"] @ UP)
d_sign_up = float(SGN_D @ UP)
print(f"dot(key_rig , up) = {d_key_up:+.6f}   ← ≈0 表示主光与地面平行（掠射）")
print(f"dot(key_bake, up) = {d_key_bake_up:+.6f}")
print(f"dot(sign    , up) = {d_sign_up:+.6f}   ← ≈-0.9 表示补光近垂直向下")
print(f"key 两版夹角 {ang(KEY_D, CUR['KEY_D']):.1f}°")

# 水平面（桌面/地面）与竖直面（NPC 正面）的照明预测
for name, n in (("水平面 n=up", n_up), ("竖直面 n=+Z", n_front)):
    rig_lit = lit(n)
    cur_lit = lit(n, amb=CUR["AMB"], kc=CUR["KEY_C"], kd=CUR["KEY_D"], ki=CUR["KEY_I"],
                  sc=CUR["SGN_C"], sd=CUR["SGN_D"], si=CUR["SGN_I"])
    print(f"\n{name}:")
    print(f"  rig  光照 {np.round(rig_lit, 3)}  lum={rig_lit @ np.array([0.2126,0.7152,0.0722]):.3f} "
          f"R/B={rig_lit[0]/rig_lit[2]:.2f}")
    print(f"  现在 光照 {np.round(cur_lit, 3)}  lum={cur_lit @ np.array([0.2126,0.7152,0.0722]):.3f} "
          f"R/B={cur_lit[0]/cur_lit[2]:.2f}")
    print(f"  比例 {np.round(cur_lit / np.maximum(rig_lit, 1e-6), 3)}（现在/rig）")

# 阴影光的方向可行性（METHOD §3.2 需要 dot(lightdir, up) != 0）
for nm, d in (("key", KEY_D), ("sign", SGN_D)):
    den = float(d @ UP)
    print(f"\n阴影投影分母 dot({nm}, up) = {den:+.4f}" +
          ("  ← 除零/无穷 → 不能用" if abs(den) < 1e-3 else "  ← 可用"))

# tone curve 目标
print("\ntone_curve 目标亮度百分位:",
      [round(v, 4) for v in rig["tone_curve"]["luminance_percentiles"]],
      "gamma", rig["tone_curve"]["gamma"])
print("ground plane: n", np.round(GN, 5).tolist(), "d", GD,
      " | 地面沿 UP 高度 =", round(float(-GD), 4))

out = {
    "rig": {"ambient": AMB.tolist(), "key": {"colour": KEY_C.tolist(), "direction": KEY_D.tolist(),
                                             "intensity": KEY_I},
            "sign": {"colour": SGN_C.tolist(), "direction": SGN_D.tolist(), "intensity": SGN_I},
            "up": UP.tolist(), "ground": {"n": GN.tolist(), "d": GD},
            "tone_curve": rig["tone_curve"]},
    "current": {k: (v.tolist() if isinstance(v, np.ndarray) else v) for k, v in CUR.items()},
    "diffs": [{"item": r[0], "rig": r[1], "current": r[2], "verdict": r[3]} for r in rows],
    "dot_key_up": d_key_up, "dot_sign_up": d_sign_up,
    "key_angle_deg": ang(KEY_D, CUR["KEY_D"]),
    "illum_horizontal": {"rig": lit(n_up).tolist(),
                         "current": lit(n_up, amb=CUR["AMB"], kc=CUR["KEY_C"], kd=CUR["KEY_D"],
                                        ki=CUR["KEY_I"], sc=CUR["SGN_C"], sd=CUR["SGN_D"],
                                        si=CUR["SGN_I"]).tolist()},
    "illum_vertical_z": {"rig": lit(n_front).tolist(),
                         "current": lit(n_front, amb=CUR["AMB"], kc=CUR["KEY_C"], kd=CUR["KEY_D"],
                                        ki=CUR["KEY_I"], sc=CUR["SGN_C"], sd=CUR["SGN_D"],
                                        si=CUR["SGN_I"]).tolist()},
}
json.dump(out, open(OUT, "w", encoding="utf-8"), ensure_ascii=False, indent=2)
print("\nwrote", OUT)
