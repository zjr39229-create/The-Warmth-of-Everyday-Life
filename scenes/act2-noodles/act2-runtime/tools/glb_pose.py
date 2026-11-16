# -*- coding: utf-8 -*-
"""glb_pose.py —— 把带骨架的 glTF (.glb) 解成「某一帧的姿态网格」，写成 OBJ

为什么需要它：
    bake_asset.py 吃 OBJ，但动画资产只能是 glTF —— 骨架/权重/动画都在 glb 里，
    OBJ 装不下。这个脚本负责把 glb 在时间 t 上的蒙皮结果展开成一个静态 OBJ，
    后面的光照烘焙 / 采样 / lint 全部复用现成管线，一行不改。

约定（与 act2-assets 一致）：
    * glTF 是 Y-up；输出 OBJ 是 Z-up、面朝 −Y —— 转换 (x, y, z)_gltf → (x, −z, y)
    * 顶点色如果存在（COLOR_0），写成 OBJ 的 `v x y z r g b`（0–1），
      这样 bake_npc_lit / bake_local_lit 会走 vcol 分支，不会退回 MTL 纯色。
    * 骨架不导出（OBJ 不装骨架）；这一帧就是一次静态姿态。

用法：
    python tools/glb_pose.py model.glb --time 1.5 --out .tmp/pose.obj
    python tools/glb_pose.py model.glb --frame 36 --fps 24 --out .tmp/pose.obj
    python tools/glb_pose.py model.glb --list        # 只打印 clips / 骨骼数
"""
from __future__ import annotations

import argparse
import json
import os
import struct
import sys

import numpy as np

try:
    sys.stdout.reconfigure(encoding="utf-8")
except Exception:
    pass

COMP = {5120: ("b", 1), 5121: ("B", 1), 5122: ("h", 2), 5123: ("H", 2), 5125: ("I", 4), 5126: ("f", 4)}
NC = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}
NORMALIZED = {5120, 5121, 5122, 5123}   # 整数型 COLOR_0 需要归一化


class Glb:
    def __init__(self, path):
        blob = open(path, "rb").read()
        magic, ver, _ = struct.unpack("<III", blob[:12])
        if magic != 0x46546C67:
            raise SystemExit(f"不是 glb: {path}")
        self.js, self.bin = None, None
        off = 12
        while off < len(blob):
            clen, ctype = struct.unpack("<II", blob[off:off + 8])
            chunk = blob[off + 8:off + 8 + clen]
            if ctype == 0x4E4F534A:
                self.js = json.loads(chunk.decode("utf-8"))
            elif ctype == 0x004E4942:
                self.bin = chunk
            off += 8 + clen
        if self.js is None:
            raise SystemExit(f"glb 没有 JSON chunk: {path}")

    def accessor(self, idx):
        a = self.js["accessors"][idx]
        bv = self.js["bufferViews"][a["bufferView"]]
        fmt, size = COMP[a["componentType"]]
        n = NC[a["type"]]
        start = bv.get("byteOffset", 0) + a.get("byteOffset", 0)
        stride = bv.get("byteStride", size * n)
        out = np.zeros((a["count"], n), dtype=np.float64)
        for k in range(a["count"]):
            out[k] = struct.unpack_from("<" + fmt * n, self.bin, start + k * stride)
        if a.get("normalized") and a["componentType"] in NORMALIZED:
            out /= float(np.iinfo(np.dtype(fmt)).max)
        return out


def quat_to_mat(q):
    q = np.asarray(q, dtype=np.float64)
    q = q / max(np.linalg.norm(q), 1e-12)
    x, y, z, w = q
    return np.array([
        [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
        [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
        [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
    ])


def local_matrix(node, T=None, R=None, S=None):
    t = np.asarray(T if T is not None else node.get("translation", [0, 0, 0]), float)
    q = np.asarray(R if R is not None else node.get("rotation", [0, 0, 0, 1]), float)
    s = np.asarray(S if S is not None else node.get("scale", [1, 1, 1]), float)
    m = np.eye(4)
    m[:3, :3] = quat_to_mat(q) @ np.diag(s)
    m[:3, 3] = t
    return m


def slerp(a, b, u):
    a = a / max(np.linalg.norm(a), 1e-12)
    b = b / max(np.linalg.norm(b), 1e-12)
    d = float(a @ b)
    if d < 0:
        b, d = -b, -d
    if d > 0.9995:
        out = a + u * (b - a)
        return out / np.linalg.norm(out)
    th = np.arccos(np.clip(d, -1, 1))
    return (np.sin((1 - u) * th) * a + np.sin(u * th) * b) / np.sin(th)


def sample_track(t, path, times, values):
    if t <= times[0]:
        return values[0]
    if t >= times[-1]:
        return values[-1]
    k = int(np.searchsorted(times, t) - 1)
    k = max(0, min(k, len(times) - 2))
    u = (t - times[k]) / max(times[k + 1] - times[k], 1e-12)
    if path == "rotation":
        return slerp(values[k], values[k + 1], u)
    return values[k] * (1 - u) + values[k + 1] * u


class Skinned:
    def __init__(self, glb):
        js = glb.js
        self.glb = glb
        self.nodes = js["nodes"]
        self.parent = {}
        for i, n in enumerate(self.nodes):
            for c in n.get("children", []):
                self.parent[c] = i
        prim = js["meshes"][0]["primitives"][0]
        at = prim["attributes"]
        self.pos = glb.accessor(at["POSITION"])[:, :3]
        self.joints = glb.accessor(at["JOINTS_0"]).astype(int) if "JOINTS_0" in at else None
        self.weights = glb.accessor(at["WEIGHTS_0"]) if "WEIGHTS_0" in at else None
        self.colour = glb.accessor(at["COLOR_0"])[:, :3] if "COLOR_0" in at else None
        self.idx = glb.accessor(prim["indices"]).astype(np.int64).ravel() if "indices" in prim else None
        self.skin = js["skins"][0] if js.get("skins") else None
        if self.skin:
            ibm = glb.accessor(self.skin["inverseBindMatrices"])
            self.ibm = ibm.reshape(-1, 4, 4).transpose(0, 2, 1)   # 列主序 → 行主序
            self.joint_nodes = self.skin["joints"]
        self.clips = []
        for anim in js.get("animations", []):
            tracks = {}
            for ch in anim["channels"]:
                s = anim["samplers"][ch["sampler"]]
                times = glb.accessor(s["input"]).ravel()
                values = glb.accessor(s["output"])
                tracks.setdefault(ch["target"]["node"], {})[ch["target"]["path"]] = (times, values)
            dur = max((float(v[0][-1]) for v in tracks.values() for v in v.values()), default=0.0)
            self.clips.append({"name": anim.get("name", ""), "tracks": tracks, "duration": dur})

    def clip_by_name(self, name):
        for c in self.clips:
            if c["name"] == name:
                return c
        return self.clips[0] if self.clips else None

    def globals_at(self, clip, t):
        mats = [local_matrix(n) for n in self.nodes]
        if clip is not None:
            for nid, paths in clip["tracks"].items():
                T = R = S = None
                if "translation" in paths:
                    T = sample_track(t, "translation", *paths["translation"])
                if "rotation" in paths:
                    R = sample_track(t, "rotation", *paths["rotation"])
                if "scale" in paths:
                    S = sample_track(t, "scale", *paths["scale"])
                mats[nid] = local_matrix(self.nodes[nid], T, R, S)
        out = [None] * len(self.nodes)

        def get(i):
            if out[i] is None:
                out[i] = (get(self.parent[i]) @ mats[i]) if i in self.parent else mats[i]
            return out[i]

        for i in range(len(self.nodes)):
            get(i)
        return out

    def deform(self, clip, t):
        if not self.skin:
            return self.pos.copy()
        G = self.globals_at(clip, t)
        jm = np.array([G[self.joint_nodes[k]] @ self.ibm[k] for k in range(len(self.joint_nodes))])
        out = np.zeros_like(self.pos)
        for vi in range(len(self.pos)):
            p = np.array([self.pos[vi, 0], self.pos[vi, 1], self.pos[vi, 2], 1.0])
            acc = np.zeros(3)
            for k in range(4):
                w = self.weights[vi, k]
                if w > 1e-8:
                    acc += w * (jm[int(self.joints[vi, k])] @ p)[:3]
            out[vi] = acc
        return out


def to_z_up(v):
    """glTF Y-up → Blender/act2 的 Z-up（面朝 −Y）"""
    return np.stack([v[:, 0], -v[:, 2], v[:, 1]], axis=1)


def write_obj(path, verts, faces, colours=None):
    parent = os.path.dirname(os.path.abspath(path))
    if parent:
        os.makedirs(parent, exist_ok=True)
    lines = []
    if colours is None:
        for v in verts:
            lines.append(f"v {v[0]:.6f} {v[1]:.6f} {v[2]:.6f}")
    else:
        for v, c in zip(verts, colours):
            lines.append(f"v {v[0]:.6f} {v[1]:.6f} {v[2]:.6f} {c[0]:.4f} {c[1]:.4f} {c[2]:.4f}")
    for k in range(0, len(faces), 3):
        lines.append(f"f {faces[k] + 1} {faces[k + 1] + 1} {faces[k + 2] + 1}")
    with open(path, "w", encoding="utf-8") as f:
        f.write("\n".join(lines))
        f.write("\n")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("glb")
    ap.add_argument("--out", default=None)
    ap.add_argument("--time", type=float, default=None, help="秒；默认取 clip 的 0")
    ap.add_argument("--frame", type=int, default=None, help="帧号，配合 --fps")
    ap.add_argument("--fps", type=float, default=24.0)
    ap.add_argument("--clip", default=None, help="clip 名；默认第一个")
    ap.add_argument("--list", action="store_true", help="只打印信息")
    ap.add_argument("--no-colour", action="store_true")
    a = ap.parse_args()

    glb = Glb(a.glb)
    sk = Skinned(glb)

    if a.list:
        print(f"{a.glb}")
        print(f"  顶点 {len(sk.pos):,}  三角 {len(sk.idx) // 3 if sk.idx is not None else 0:,}")
        print(f"  关节 {len(sk.joint_nodes) if sk.skin else 0}  动画 {len(sk.clips)}")
        for c in sk.clips:
            print(f"    clip '{c['name']}'  {c['duration']:.3f}s  {len(c['tracks'])} 节点")
        print(f"  COLOR_0: {'有' if sk.colour is not None else '无'}")
        return 0

    if a.out is None:
        raise SystemExit("--out 必填（或用 --list）")

    clip = sk.clip_by_name(a.clip) if a.clip else (sk.clips[0] if sk.clips else None)
    t = a.time
    if a.frame is not None:
        t = a.frame / max(a.fps, 1e-6)
    if t is None:
        t = 0.0

    verts = to_z_up(sk.deform(clip, t))
    colours = None if (a.no_colour or sk.colour is None) else sk.colour
    faces = sk.idx if sk.idx is not None else np.arange(len(verts))

    write_obj(a.out, verts, faces, colours)
    h = float(verts[:, 2].max() - verts[:, 2].min())
    print(f"  glb_pose: clip='{clip['name'] if clip else 'static'}' t={t:.3f}s "
          f"→ {len(verts):,} v / {len(faces) // 3:,} tri, 高 {h:.3f} m, "
          f"z[{verts[:, 2].min():.3f},{verts[:, 2].max():.3f}]")
    print(f"  wrote {a.out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
