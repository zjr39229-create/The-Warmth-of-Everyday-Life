# -*- coding: utf-8 -*-
"""rig_diff.py —— 第二幕光照基准一致性门禁（M0）

检查四件事，任何一项失败都会返回非零退出码：

1. `light_rig_v2.json` 与 `tools/act2_rig.py` 的导出值一致；
2. `src/gfx/lightrig.js` 的运行时 RIG 与 JSON 一致（用 node 直接 import，不靠正则）；
3. 代码里没有旧 key `[-0.546, 0.761, -0.349]` 的残留；
4. 代码/工具里没有 `E:\\Integration`、`_work/` 这类队友机器的硬编码路径。

输出：`reports/rig-diff.json`
用法：在 `act2-runtime/` 下 `python tools/rig_diff.py`
"""
from __future__ import annotations

import json
import math
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
RT = HERE.parent
REPO = RT.parents[2]
REPORTS = RT / "reports"
REPORTS.mkdir(parents=True, exist_ok=True)

sys.path.insert(0, str(HERE))
import act2_rig  # noqa: E402

RIG = act2_rig.RIG
CHECKS = []


def check(name, ok, detail, value=None, expected=None):
    CHECKS.append({
        "name": name,
        "ok": bool(ok),
        "detail": detail,
        "value": value,
        "expected": expected,
    })
    print(("PASS  " if ok else "FAIL  ") + name + "  " + detail)


def close(a, b, tol=1e-6):
    if isinstance(a, (list, tuple)) and isinstance(b, (list, tuple)):
        return len(a) == len(b) and all(close(x, y, tol) for x, y in zip(a, b))
    if isinstance(a, (int, float)) and isinstance(b, (int, float)):
        return abs(float(a) - float(b)) <= tol
    return a == b


def node_rig():
    node = shutil.which("node")
    if not node:
        return None, "node not found"
    js = RT / "src" / "gfx" / "lightrig.js"
    code = (
        "import('file:///" + js.as_posix() + "').then(m => "
        "console.log(JSON.stringify({RIG:m.RIG, RIG_VERSION:m.RIG_VERSION || null}))"
        ").catch(e => { console.error(String(e)); process.exit(2); })"
    )
    p = subprocess.run([node, "--input-type=module", "-e", code],
                       capture_output=True, text=True, encoding="utf-8")
    if p.returncode != 0:
        return None, (p.stderr or p.stdout or "node import failed").strip()
    try:
        return json.loads(p.stdout.strip().splitlines()[-1]), None
    except Exception as e:
        return None, f"cannot parse node output: {e}: {p.stdout[:300]}"


def scan_sources():
    """扫描运行时源码/工具，找旧 key 与硬编码路径。"""
    roots = [RT / "src", RT / "tools", RT / "test", RT / "data", RT / "index.html", RT / "props.json"]
    files = []
    for r in roots:
        if r.is_file():
            files.append(r)
        elif r.is_dir():
            for p in r.rglob("*"):
                if p.is_file() and p.suffix.lower() in {".js", ".mjs", ".json", ".html", ".py"}:
                    if "vendor" in p.parts or "node_modules" in p.parts:
                        continue
                    files.append(p)
    bad_paths = re.compile(r"E:[\\/]Integration|_work[\\/]", re.I)
    old_key = re.compile(r"-\s*0\.546\s*,\s*0\.761\s*,\s*-\s*0\.349")
    path_hits, key_hits = [], []
    # rig_diff 自己/act2_rig 的注释里会提到旧 key，不能算残留；
    # lightrig.js 的 RIG_OLD 是明确的 ?rig=old A/B 分支，由 node json-js 检查
    # measured RIG 是否等于 v2，不在文本扫描里误伤。
    key_skip = {"rig_diff.py", "act2_rig.py", "lightrig.js"}
    path_skip = {"rig_diff.py"}
    for p in files:
        try:
            text = p.read_text(encoding="utf-8", errors="ignore")
        except Exception:
            continue
        for i, line in enumerate(text.splitlines(), 1):
            # 注释里提到旧路径/旧 key 不算运行时代码；但不要放过字符串里的真实路径。
            code = line
            if p.suffix.lower() in {".js", ".mjs", ".html"}:
                code = code.split("//", 1)[0]
            elif p.suffix.lower() == ".py":
                code = code.split("#", 1)[0]
            if p.name not in path_skip and bad_paths.search(code):
                path_hits.append(f"{p.relative_to(RT)}:{i}: {line.strip()[:160]}")
            if p.name not in key_skip and old_key.search(code):
                key_hits.append(f"{p.relative_to(RT)}:{i}: {line.strip()[:160]}")
    return path_hits, key_hits


def main():
    print(f"rig: {act2_rig.RIG_VERSION}  {act2_rig.RIG_HASH[:16]}…")
    print(f"repo: {REPO}")

    # 1) JSON ↔ Python
    py = act2_rig.summary()
    for key, path in [
        ("up", ["up"]),
        ("ambient", ["ambient", "colour"]),
        ("key.colour", ["key", "colour"]),
        ("key.direction", ["key", "direction"]),
        ("key.intensity", ["key", "intensity"]),
        ("sign.colour", ["sign", "colour"]),
        ("sign.direction", ["sign", "direction"]),
        ("sign.intensity", ["sign", "intensity"]),
        ("practical.colour", ["practical", "colour"]),
        ("practical.position", ["practical", "position"]),
        ("practical.intensity", ["practical", "intensity"]),
        ("ground", ["ground"]),
    ]:
        j = RIG
        for k in path:
            j = j[k]
        v = py
        for k in path:
            v = v[k]
        check(f"json-python:{key}", close(j, v, 1e-6), f"{j} vs {v}", j, v)

    # 2) JSON ↔ JS
    js, err = node_rig()
    if js is None:
        check("js-import", False, f"cannot import src/gfx/lightrig.js: {err}")
    else:
        check("js-import", True, "src/gfx/lightrig.js imported by node")
        jr = js.get("RIG") or {}
        js_version = js.get("RIG_VERSION")
        check("js-version", js_version == act2_rig.RIG_VERSION,
              f"{js_version} vs {act2_rig.RIG_VERSION}",
              js_version, act2_rig.RIG_VERSION)
        pairs = [
            ("up", ["up"]),
            ("ambient", ["ambient", "colour"]),
            ("key.colour", ["key", "colour"]),
            ("key.direction", ["key", "direction"]),
            ("key.intensity", ["key", "intensity"]),
            ("sign.colour", ["sign", "colour"]),
            ("sign.direction", ["sign", "direction"]),
            ("sign.intensity", ["sign", "intensity"]),
            ("practical.colour", ["practical", "colour"]),
            ("practical.position", ["practical", "position"]),
            ("practical.intensity", ["practical", "intensity"]),
            ("ground", ["ground"]),
        ]
        for label, path in pairs:
            a = RIG
            for k in path:
                a = a[k]
            b = jr
            for k in path:
                b = b.get(k) if isinstance(b, dict) else None
            check(f"json-js:{label}", close(a, b, 1e-5), f"{a} vs {b}", a, b)

    # 3/4) 源码扫描
    path_hits, key_hits = scan_sources()
    check("no-hardcoded-paths", not path_hits,
          f"{len(path_hits)} hit(s)" + ("" if not path_hits else " | " + " || ".join(path_hits[:6])),
          path_hits)
    check("no-legacy-key", not key_hits,
          f"{len(key_hits)} hit(s)" + ("" if not key_hits else " | " + " || ".join(key_hits[:6])),
          key_hits)

    ok = all(c["ok"] for c in CHECKS)
    out = {
        "kind": "act2-rig-diff",
        "version": act2_rig.RIG_VERSION,
        "rigHash": act2_rig.RIG_HASH,
        "rigPath": str(act2_rig.RIG_PATH),
        "repo": str(REPO),
        "checks": CHECKS,
        "verdict": "PASS" if ok else "FAIL",
    }
    out_path = REPORTS / "rig-diff.json"
    out_path.write_text(json.dumps(out, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"\n{out['verdict']}  wrote {out_path}")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
