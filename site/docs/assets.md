# 资源清单与生成来源

所有图片均为**本地生成**，没有从网络抓取第三方摄影作品；参考图仅用于研究高斯泼溅的视觉特征，不进入网站。所有尺寸、体积由实际文件读取。

## 1. 主视觉照片（5 张）

| 地点 | 文件 | 尺寸 | 体积 | Qwen-Image seed | 构图要点 |
| --- | --- | ---: | ---: | ---: | --- |
| 重庆 · 山城巷 | `public/assets/images/chongqing_shancheng.jpg` | 1280×864 | 283 KB | `20261020` | 石阶巷正对镜头、蓝调、暖灯、江景远景 |
| 成都 · 玉林西路 | `public/assets/images/chengdu_yulin.jpg` | 1280×864 | 389 KB | `810234` | 梧桐隧道、道路居中、午后金光 |
| 长沙 · 太平老街 | `public/assets/images/changsha_taiping.jpg` | 1280×864 | 256 KB | `520131` | 红灯笼、雨夜、麻石路透视 |
| 西安 · 回民街 | `public/assets/images/xian_huimin.jpg` | 1280×864 | 244 KB | `194910` | 牌楼收束、蓝调暮色、炉火 |
| 广州 · 恩宁路 | `public/assets/images/guangzhou_enning.jpg` | 1280×864 | 301 KB | `720618` | 骑楼长廊、晨雾、道路居中 |

完整提示词（英文、含镜头与“无文字/无 watermark”约束）见 `pipeline/generate_main.py` 的 `PROMPTS` 字典；每个地点另有 `-blur.jpg` 480×324 的 UI 氛围底图。

这五张同时是 SHARP 的输入。实际 SHARP 推理使用无损 PNG（工作区 `build/raw/<id>.png`），网页使用压缩 JPG；两者画面一致。

## 2. 其他角度 / 细节图（15 张）

每地 3 张，1024×1024，26 steps，seed = `100000 + i×7717`。完整提示词见 `pipeline/generate_gallery.py` 的 `ITEMS`。

| 地点 | 食味 | 人物 | 场景 |
| --- | --- | --- | --- |
| 重庆 | `chongqing_shancheng-food.jpg` 豆花饭 | `-people.jpg` 守摊的老夫妇 | `-place.jpg` 石阶、黄葛树与灯火 |
| 成都 | `chengdu_yulin-food.jpg` 担担面 | `-people.jpg` 长嘴铜壶茶馆老板 | `-place.jpg` 梧桐下的竹椅 |
| 长沙 | `changsha_taiping-food.jpg` 现炸臭豆腐 | `-people.jpg` 雨夜糖油粑粑摊 | `-place.jpg` 湿石板上红灯笼 |
| 西安 | `xian_huimin-food.jpg` 炭火羊肉串 | `-people.jpg` 递肉夹馍的手 | `-place.jpg` 暮色牌楼 |
| 广州 | `guangzhou_enning-food.jpg` 一笼虾饺 | `-people.jpg` 骑楼读报的茶客 | `-place.jpg` 骑楼柱与树根 |

这些图在故事面板里以大图 + 三张缩略图出现，点击缩略图切换；对应 `${id}-{kind}.jpg`。

## 3. 粒子场景（5 个）

| 文件 | 点数 | 字节 | 来源 PLY |
| --- | ---: | ---: | --- |
| `public/assets/scenes/chongqing_shancheng.bin` | 300,000 | 7,200,000 | `build/sharp/chongqing_shancheng/chongqing_shancheng.ply` |
| `public/assets/scenes/chengdu_yulin.bin` | 300,000 | 7,200,000 | `build/sharp/chengdu_yulin/chengdu_yulin.ply` |
| `public/assets/scenes/changsha_taiping.bin` | 300,000 | 7,200,000 | `build/sharp/changsha_taiping/changsha_taiping.ply` |
| `public/assets/scenes/xian_huimin.bin` | 300,000 | 7,200,000 | `build/sharp/xian_huimin/xian_huimin.ply` |
| `public/assets/scenes/guangzhou_enning.bin` | 300,000 | 7,200,000 | `build/sharp/guangzhou_enning/guangzhou_enning.ply` |

二进制格式与生成方法见 `docs/pipeline.md` 第 5 节。

## 4. 文字与数据

- 地点、主题、图注、票根信息：`src/data/locations.js`，为本项目原创中文文案；地点名称与大致方位为真实信息，具体店铺/人物为文学化描述。
- 竞品手册转换文本：`docs/handbook.txt`；整理后的约束：`docs/handbook.md`。
- 手册原文件：`docs/source/handbook.docx`。
- SHARP 使用说明原文件：`docs/source/How-to-use-SHARP.txt`。

## 5. 参考图（仅研究，不进入页面）

| 文件 | 内容 | 用途 |
| --- | --- | --- |
| `docs/reference/sharp-front-02.png` | SHARP 正视：街道 2D 原图状态 | 校准正视机位与 2D 呈现 |
| `docs/reference/sharp-angle-01.png` | 大角度：白色/蓝色放射性拉伸 | 校准偏轴拉伸与方向 |
| `docs/reference/sharp-angle-03.png` | 侧视：建筑与街道的放射失真 | 校准“带原图色彩的放射状失真” |

这三张由工作区提供，保留原始文件名在 `docs/reference/`，未做内容修改。

## 6. 字体与 UI 资产

- 字体：系统 `Noto Serif SC`（中文标题/正文）、`Georgia`（拉丁衬线）、`Cascadia Mono`（坐标、技术标签）；不打包、不分发字体文件。
- 纸张噪点：内联 SVG `feTurbulence` 生成的 CSS 背景，无外部图片。
- 印章、票根、取景框、十字准星、字体排版：全部手写 CSS/SVG。
- 红色印章内容由地点名前 2–3 字动态生成（`src/core/UI.js` 的 `stStamp`）。

## 7. AI 生成声明

主图与 15 张细节图均由本地 Qwen-Image 2.1 生成，属于**示意性视觉资产**：它们呈现这些地点常见的气质、材质与空间类型，但不是纪实摄影，也不代表任何具体店招、人物或事件。若用于正式出版/商业用途，应替换为获得授权的实景摄影并重新执行 SHARP。

## 8. 无外部 CDN

页面不请求任何外部字体、图片、脚本或分析服务；所有资源从 `public/assets` 与打包后的 JS/CSS 加载。首次加载体积约 38 MB（粒子 36 MB + 图片/代码），适合局域网/本地演示。
