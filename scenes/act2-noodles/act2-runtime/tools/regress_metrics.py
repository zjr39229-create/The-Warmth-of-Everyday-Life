"""regress_metrics.py —— 第二幕回归门禁数字（A3 蒸汽 / A1 桌面）

从 GPU 截图算，不启动浏览器。用法（act2-runtime/ 下）：

    python tools/regress_metrics.py \
        --a3-dir shots/a3 \
        --old shots/21-steam-final.png \
        --out shots/a3/regress.json

A3 门禁（Lead 定）：
  1) 招牌能从汽后透出来：招牌区高频边缘能量 on/off 比 > 0.60；
  2) 能看清单粒子边缘：蒸汽区边缘密度（|∇luma|>0.02 的像素占比）显著高于旧版
     （旧版是一坨白，边缘密度低）；这里给绝对值 + 与旧版的比值；
  3) 大块 >0.98 纯白：旧版 2.5%，新版目标 <0.3%——按「汽新增的纯白像素」计
     （on>=0.98 且 off<0.98 的画面占比），避免把场景里本来就白的灯箱算进去；
  4) 与 bloom 叠加不过曝：bloom-on 相对 bloom-off 的 >=0.98 增量。
"""
import argparse, json, os, sys
import numpy as np
from PIL import Image

try:
    sys.stdout.reconfigure(encoding="utf-8")
except Exception:
    pass


def load(path):
    return np.asarray(Image.open(path).convert("RGB")).astype(np.float64) / 255.0


def luma(a):
    return a @ np.array([0.2126, 0.7152, 0.0722])


def grad_mag(l):
    gx = np.zeros_like(l); gy = np.zeros_like(l)
    gx[:, 1:-1] = l[:, 2:] - l[:, :-2]
    gy[1:-1, :] = l[2:, :] - l[:-2, :]
    return np.sqrt(gx * gx + gy * gy)


def mask_top(a, ymax=340, thresh=0.6):
    l = luma(a)
    m = np.zeros(l.shape, bool)
    m[:ymax, :] = l[:ymax, :] > thresh
    return m


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--a3-dir", default="shots/a3")
    ap.add_argument("--b-dir", default="shots/b")
    ap.add_argument("--old", default="shots/21-steam-final.png")
    ap.add_argument("--out", default=None)
    a = ap.parse_args()

    def p(n):
        return os.path.join(a.a3_dir, n + ".png")

    res = {}
    off = load(p("a3-steam-off"))
    on = load(p("a3-steam-on"))
    gaze = load(p("a3-gaze-end"))
    gaze0 = load(p("a3-gaze-end-no-steam"))
    bloom_off = load(p("a3-steam-bloom-off"))

    # ---- 蒸汽遮罩：与关汽图的差异；>2% 才算，避免把 bloom 的轻微变化算进去
    d = np.abs(luma(on) - luma(off))
    steam = d > 0.02
    grow = 5
    steam_d = np.zeros_like(steam)
    for dy in range(-grow, grow + 1):
        for dx in range(-grow, grow + 1):
            if dx * dx + dy * dy <= grow * grow:
                steam_d |= np.roll(np.roll(steam, dy, 0), dx, 1)
    steam_d &= ~steam

    g_on, g_off = grad_mag(luma(on)), grad_mag(luma(off))
    # 1) 招牌透出：招牌区（关汽图里亮的区域）边缘能量比
    sign = mask_top(off, 340, 0.6)
    e_on = g_on[sign].mean() if sign.sum() else 0
    e_off = g_off[sign].mean() if sign.sum() else 0
    res["sign_region_px"] = int(sign.sum())
    res["sign_edge_energy_on_off"] = float(e_on / max(e_off, 1e-9))

    # 2) 粒子边缘：
    #    a) 蒸汽层自身的结构（on-off 的梯度）——这才是"单粒子边缘"的度量；
    #    b) 画面梯度在蒸汽区的占比（会混进背景透出的边缘，作为参考）。
    delta = luma(on) - luma(off)
    g_delta = grad_mag(delta)
    if steam.sum() > 100:
        self_edge = float((g_delta[steam] > 0.004).mean())
        edge_frac_new = float((g_on[steam] > 0.02).mean())
        edge_mean_new = float(g_on[steam].mean())
    else:
        self_edge = edge_frac_new = edge_mean_new = 0.0
    res["steam_px"] = int(steam.sum())
    res["steam_self_edge_frac"] = self_edge
    res["steam_edge_frac"] = edge_frac_new
    res["steam_edge_mean"] = edge_mean_new
    res["steam_dilate_px"] = int(steam_d.sum())

    old_edge = old_blob = None
    if os.path.exists(a.old):
        old = load(a.old)
        old_l = luma(old)
        # 旧版：白色团块（>=0.9）在画面上半部；作为"一坨白"的对照
        blob = np.zeros_like(old_l, bool)
        blob[: old_l.shape[0] // 2, :] = old_l[: old_l.shape[0] // 2, :] >= 0.9
        if blob.sum() > 100:
            g_old = grad_mag(old_l)
            old_edge = float((g_old[blob] > 0.02).mean())
            old_blob = float((old_l >= 0.98).mean())
        res["old_blob_px"] = int(blob.sum())
        res["old_blob_edge_frac"] = old_edge
        res["old_white_frac_frame"] = old_blob
        res["edge_frac_ratio_new_old"] = float(edge_frac_new / max(old_edge, 1e-9)) if old_edge else None

    # 3) 纯白：汽新增的 >0.98 像素（不算场景本来就白的灯箱）
    lon, loff, lg, lg0 = luma(on), luma(off), luma(gaze), luma(gaze0)
    res["steam_on_white_frac_frame"] = float((lon >= 0.98).mean())
    res["steam_off_white_frac_frame"] = float((loff >= 0.98).mean())
    res["steam_added_white_frac_frame"] = float(((lon >= 0.98) & (loff < 0.98)).mean())
    if steam.sum() > 100:
        res["steam_white_frac_in_steam"] = float((lon[steam] >= 0.98).mean())
    res["gaze_white_frac_frame"] = float((lg >= 0.98).mean())
    res["gaze_no_steam_white_frac_frame"] = float((lg0 >= 0.98).mean())
    res["gaze_added_white_frac_frame"] = float(((lg >= 0.98) & (lg0 < 0.98)).mean())

    # 4) bloom 叠加后是否过曝
    lbo = luma(bloom_off)
    res["bloom_added_white_frac_frame"] = float(((lon >= 0.98) & (lbo < 0.98)).mean())
    res["bloom_on_minus_off_white_frac"] = res["steam_on_white_frac_frame"] - float((lbo >= 0.98).mean())

    # ---------------- B：白 outline / 蒸汽浓度滑块 ----------------
    bdir = a.b_dir

    def bp(n):
        return os.path.join(bdir, n + ".png")

    if os.path.exists(bp("b-outline-focus")) and os.path.exists(bp("b-outline-off-samecam")):
        onb = load(bp("b-outline-focus"))
        offb = load(bp("b-outline-off-samecam"))
        db = np.abs(luma(onb) - luma(offb))
        m = db > 0.15
        ys, xs = np.where(m)
        res["outline_px"] = int(m.sum())
        if len(xs):
            res["outline_bbox"] = [int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max())]
            runs = []
            for y in range(int(ys.min()), int(ys.max()) + 1):
                idx = np.where(m[y, int(xs.min()):int(xs.max()) + 1])[0]
                if len(idx) == 0:
                    continue
                for s in np.split(idx, np.where(np.diff(idx) > 1)[0] + 1):
                    runs.append(len(s))
            res["outline_thickness_median_px"] = float(np.median(runs)) if runs else 0.0
            res["outline_thickness_mean_px"] = float(np.mean(runs)) if runs else 0.0
    if os.path.exists(bp("b-steam-1.0")) and os.path.exists(bp("b-steam-1.4")):
        s10 = load(bp("b-steam-1.0"))
        s14 = load(bp("b-steam-1.4"))
        dl = np.abs(luma(s14) - luma(s10))
        mm = dl > 0.02
        res["steam_intensity_delta_px_frac"] = float(mm.mean())
        res["steam_intensity_delta_luma"] = float((luma(s14) - luma(s10))[mm].mean()) if mm.sum() else 0.0

    # ---------------- C：充电宝/手机（亮度恒定 + 白色粒子高光） ----------------
    cdir = os.path.join(os.path.dirname(a.b_dir), "c")

    def cp(n):
        return os.path.join(cdir, n + ".png")

    if os.path.exists(cp("c-idle")) and os.path.exists(cp("c-ready")) and os.path.exists(cp("c-charging")):
        idle = load(cp("c-idle"))
        ready = load(cp("c-ready"))
        charging = load(cp("c-charging"))
        box = (780, 80, 1100, 360)          # 充电宝/手机在画面右上
        li = luma(idle)[box[1]:box[3], box[0]:box[2]]
        lr = luma(ready)[box[1]:box[3], box[0]:box[2]]
        lc = luma(charging)[box[1]:box[3], box[0]:box[2]]
        # 白色高光：和"已接上但还没到点"的 charging 比，排除白机身本身的高亮
        res["c_sparkle_bright_px_idle"] = int((li >= 0.95).sum())
        res["c_sparkle_bright_px_charging"] = int((lc >= 0.95).sum())
        res["c_sparkle_bright_px_ready"] = int((lr >= 0.95).sum())
        # 亮度恒定：charging vs ready（同一机位、同一堆道具，只多高光/outline）
        res["c_frame_median_luma_idle"] = float(np.median(luma(idle)))
        res["c_frame_median_luma_charging"] = float(np.median(luma(charging)))
        res["c_frame_median_luma_ready"] = float(np.median(luma(ready)))
        res["c_frame_median_luma_delta"] = abs(res["c_frame_median_luma_charging"] - res["c_frame_median_luma_ready"])

    res["gates"] = {
        "sign_visible_ratio>0.60": res["sign_edge_energy_on_off"] > 0.60,
        "steam_added_white<0.003": res["steam_added_white_frac_frame"] < 0.003,
        "gaze_added_white<0.003": res["gaze_added_white_frac_frame"] < 0.003,
        "steam_edge_frac>0.10": res["steam_edge_frac"] > 0.10,
        "steam_self_edge_frac>0.20": res["steam_self_edge_frac"] > 0.20,
        # bloom 本身会故意把招牌加亮（A2 已批准），所以不把 bloom 的加白当失败；
        # 只要求「蒸汽/凝视在 bloom 开启时新增的纯白 < 0.3%」（上面两项已覆盖）。
        "bloom_on_sign_over99_infomational": res["bloom_on_minus_off_white_frac"],
    }
    if "outline_px" in res:
        res["gates"]["outline_px>500"] = res["outline_px"] > 500
        res["gates"]["outline_thickness<=1.5px"] = res.get("outline_thickness_median_px", 0) <= 1.5
    if "steam_intensity_delta_luma" in res:
        res["gates"]["steam_intensity_slider_works"] = abs(res["steam_intensity_delta_luma"]) > 0.01
    if "c_sparkle_bright_px_ready" in res:
        res["gates"]["c_sparkle_visible>50"] = (res["c_sparkle_bright_px_ready"] - res["c_sparkle_bright_px_charging"]) > 50
        res["gates"]["c_luma_constant<0.01"] = res["c_frame_median_luma_delta"] < 0.01

    for k, v in res.items():
        print(f"{k}: {v}")
    if a.out:
        json.dump(res, open(a.out, "w", encoding="utf-8"), ensure_ascii=False, indent=2)
        print("→", a.out)


if __name__ == "__main__":
    main()
