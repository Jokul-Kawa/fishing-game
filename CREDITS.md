# Credits & Licenses / 素材与开源许可说明

本项目「静水垂钓」使用的第三方代码库、3D 模型、贴图及鱼类照片素材及其许可如下。若未来对外公开发布，请保留此文件并遵守各 CC BY / CC BY-SA 署名与相同方式共享条款。

## 1. 开源库

| 组件 | 用途 | 许可 |
| --- | --- | --- |
| [Three.js](https://threejs.org/) (r170) | 3D WebGL 渲染引擎（本地打包于 `js/vendor/three.bundle.js`） | MIT License |
| [meshoptimizer](https://github.com/zeux/meshoptimizer) | GLB 网格压缩 / 解码器（`EXT_meshopt_compression`） | MIT License |

## 2. 3D 模型与 PBR 贴图（CC0 公共领域）

以下场景素材均来自 [Poly Haven](https://polyhaven.com/) 与 [Blender Studio](https://www.blender.org/download/demo-files/)，以 **CC0 1.0 Universal** 协议发布：

- **栈桥**：Poly Haven `wooden_pier` (`assets/pier.js`) — CC0
- **近景植被与石头**：Poly Haven `boulder_01`、`shrub_02`、`shrub_04`、`fern_02`、`grass_medium_02`、`grass_bermuda_01` — CC0
- **树木（离线烘焙冒名顶替贴图集）**：Poly Haven `island_tree_01`、`island_tree_02`、`tree_small_02`、`jacaranda_tree`、`fir_tree_01` — CC0
- **地形贴图**：Poly Haven `sparse_grass`、`forrest_ground_01`、`brown_mud_leaves_01`、`rocky_terrain_02`、`aerial_grass_rock`、`withered_grass` — CC0
- **第一人称手部基础网格**：Blender Studio Human Base Meshes (`assets/hand.js`，本项目通过 `tools/blender/rig_hand.py` 重建骨架蒙皮) — CC0

## 3. 鱼类写真素材（`assets/fishphoto.js`）

### 公共领域（Public Domain）
- **鲤鱼 (`carp`)**：`Common carp (white background).jpg` — U.S. Fish and Wildlife Service (USFWS), Public Domain, Wikimedia Commons
- **草鱼 (`grass`)**：`Ctenopharyngodon idella (FDA 291).jpg` — U.S. Food and Drug Administration (FDA), Public Domain, Wikimedia Commons
- **白条 (`bleak`)**：`Grass-Carp1web.jpg` (juvenile, silver) — U.S. Fish and Wildlife Service (USFWS), Public Domain, Wikimedia Commons
- **加州鲈 (`bass`)**：`Largemouth bass - DPLA - (white background).jpg` — U.S. Fish and Wildlife Service (USFWS), Public Domain
- **虹鳟 (`trout`)**：`Rainbow trout white background.jpg` — USFWS Mountain-Prairie, Public Domain
- **鲶鱼 (`catfish`)**：`Channel Catfish (Ictalurus punctatus) white background.jpg` — USFWS Mountain-Prairie, Public Domain
- **狗鱼 (`pike`)**：`Northern Pike (Esox lucius) (52880431867).jpg` — U.S. Fish and Wildlife Service (USFWS), Public Domain, Wikimedia Commons
- **青鱼 (`blackcarp`)**：`Juvenile black carp.jpg` — U.S. Geological Survey (USGS), Public Domain, Wikimedia Commons
- **鲢鱼 (`silver`)**：`Silver Carp Adult (Hypophthalmichthys molitrix).jpg` — U.S. Fish and Wildlife Service (USFWS), Public Domain, Wikimedia Commons
- **鳙鱼 (`bighead`)**：`Hypophthalmichthys nobilis (FDA 292).jpg` — U.S. Food and Drug Administration (FDA), Public Domain, Wikimedia Commons

### 知识共享署名 / 相同方式共享（CC BY / CC BY-SA）
以下 5 种鱼类素材经裁剪、抠图与轮廓提取后嵌入 `assets/fishphoto.js`（由 `tools/fish_photo.py` 生成）：

- **鲫鱼 (`crucian`)**：`Carassius gibelio 2008 G1.jpg` — Author: **Karelj**, License: **CC BY-SA 3.0**, Wikimedia Commons
- **鳜鱼 (`mandarin`)**：`Siniperca chuatsi` — Wikimedia Commons, License: **CC BY-SA 3.0** *(公开发布前请核对 Wikimedia Commons 原页补充作者署名与源链接)*
- **黑鱼 (`snakehead`)**：`Channa argus illustration.jpg` — Wikimedia Commons, License: **CC BY-SA 4.0** *(公开发布前请核对 Wikimedia Commons 原页补充作者署名与源链接)*
- **翘嘴 (`culter`)**：`Chanodichthys erythropterus by OpenCage (cropped) 1.png` — Author: **OpenCage**, License: **CC BY-SA 2.5**, Wikimedia Commons
- **金鲤 (`koi`)**：`Cyprinus rubrofuscus Bleeker.jpg` — Pieter Bleeker (*Atlas Ichthyologique*), Wikimedia Commons, License: **CC BY 3.0**

## 4. 音频

游戏内所有环境声、天气声与交互音效均由 `js/audio.js` 通过 Web Audio API 实时程序化合成，无外部音频素材。
