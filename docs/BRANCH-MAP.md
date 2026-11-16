# 远程分支地图（2026-11-11 22:00 拉取）

仓库：`https://github.com/zjr39229-create/The-Warmth-of-Everyday-Life`（Private）
默认分支 `main`，共 8 个 ref / 7 个不同 commit。

| 分支 | SHA | 提交日期 | 作者 | 内容量 | 判断 |
| --- | --- | --- | --- | --- | --- |
| `main` | `426b01d` | 10-31 | zjr39229-create | 2 文件 / 0 MB | **空壳**（只有 .gitignore + README）。用户以为"main 是空的"——确实几乎是空的 |
| `feature/scenepro` | `426b01d` | 10-31 | 同上 | 同上 | 与 main 同一个 commit，无人使用 |
| `feature/reference` | `e494a35` | 11-01 | Hahn123offline | 3355 文件 / 311 MB | **素材源**：长沙/成都/西安/重庆/广州 5 座城的街景点云 bin（各 7 MB）、`ParticleField.js` 原始版、`deliverables/*.zip`、以及误提交的 `node_modules` 与 `dist`。是站点粒子渲染风格的出处 |
| `feat/project-foundation` | `4d134da` | 11-03 | zjr39229-create | 24 文件 / 7.2 MB | **站点骨架**（Vite+TS，5 Stage 流程、World/ParticleField/Soundscape、长沙点云占位）。已导入 `site/` |
| `feature/act1-scene` | `370952d` | 11-09 | zi han zhou | 39 文件 / 13.3 MB | **第一幕白模参考场景**：无限教学楼 + 10-pass 后期，独立单页。已导入 `scenes/act1-ref-school/` |
| `feature/act2-scene` | `4e82b6c` | 11-09 | zjr39229-create | 3367 文件 / 334 MB | 基于 `feature/reference` 的分支，只改了 1 个文件（街景 LOD 抽稀）+ 新增 `act2-scene/assets/points.bin`（21 MB）。**内容已被 `feature/scene2-noodles` 覆盖，不再单独使用** |
| `feature/scene1-phone` | `e4c17d6` | 11-10 16:35 | zjr39229-create | 72 文件 / 38 MB | **第一幕正式实现**：手持 K100 + QQ 界面 + 电量驱动三段追逐；`act1-scene/index.html` 是 7.17 MB 的单文件打包产物。已导入 `scenes/act1-phone/` |
| `feature/scene2-noodles` | `7d7d337` | 11-11 12:48 | zjr39229-create | 165 文件 / 76.7 MB | **第二幕正式交付**（最新）：`act2-runtime/` 运行时 + `act2-assets/` 模型 + `act2-scene/` 重建工程。已导入 `scenes/act2-noodles/` |

## 取舍结论

- **保留并集成**：`feat/project-foundation`（外壳）、`feature/scene1-phone`（第一幕）、`feature/scene2-noodles`（第二幕）、`feature/act1-scene`（白模参考 / 可回退方案）。
- **只取素材**：`feature/reference` 的 5 城街景点云与 `ParticleField.js`（站点已内置一份，原始分支保留在远程，不重复入仓）。
- **归档不用**：`feature/scenepro`（空）、`feature/act2-scene`（被 noodles 分支覆盖）。
- **main 目前不能直接推送替换**：远程 main 与 scenepro 同 commit，属于"初始 commit"；集成完成后我们把干净的历史推到 main。

## 分支间的关系（据内容推断）

```
main = feature/scenepro            (仅 README/.gitignore)
  └── feature/reference            (素材 + ParticleField 原型)
        ├── feat/project-foundation  (站点外壳，取 reference 的长沙点云)
        │     ├── feature/act1-scene     (白模走廊参考)
        │     └── feature/scene1-phone   (第一幕 = act1-scene + 手机层)
        └── feature/act2-scene       (街景 + LOD 试改)
              └── feature/scene2-noodles (第二幕正式交付)
```

（各分支均未做 merge，无人 rebase，因此不能直接 `git merge` 拼主线——按目录导入更安全。）

## 拉取方式备注

- 直连 GitHub 实测 7–70 KB/s 且频繁 502；用 `git credential fill` 拿到的 token 走 `codeload` tarball 比 `git fetch` 稳。
- 原始 tarball 留在 `_work/download/`（未入 git），可用 `git archive` 方式核对内容一致。
