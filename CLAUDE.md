# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 项目概况

「静水垂钓」：第一人称 **纯 3D 宋风山水钓鱼游戏**（Three.js r170 本地离线包，已彻底移除旧 Canvas 2D 版本 `index_2d.html` 及 2D 专属脚本），支持桌面端与手机端（竖屏/横屏 + `manifest.json` PWA 独立全屏）、自由手划乌篷船与六大闭环湖域秘境、水乡渔市付费外观与精选鱼饵系统（`js/shop.js`），并配备 Leslie Lamport TLA+ 形式化状态机穷举验证套件（`tla/`）。没有构建步骤，界面文字和代码注释都是中文。

## 运行与调试

- 直接双击 `index.html` 就能运行。`file://` 下 ES module 和 fetch 都不能用，所以 three 打包成 IIFE（`js/vendor/three.bundle.js`，挂 `window.THREE`），模型/贴图打包成 base64 JS（`assets/*.js`，写进 `window.FGA[名字]`，由 `R3.script()` 按需插 `<script>` 加载）。也可以 `python -m http.server` 后访问。开局加载约 30 MB 素材，标题页的「开始」按钮等全部模块 `.ready` 后才可点（`window.FG_READY`）。
- 调试用 URL 参数（`js3d/main3.js` 解析）：`index.html?t=18.5&w=storm&day=3&auto=1`
  - `t` 游戏时刻（0–23.99），`w` 天气（`clear` / `cloudy` / `rain` / `storm` / `fog` / `snow`），`day` 天数（决定季节），`auto` 加载完直接开始（音频要等第一次点击画面才启动）。
  - `q=0.4–1` 画质（影响分辨率、倒影分辨率、草木数量）；`mobile=1/0`（或 `m=1/0`）强制开/关手机触控模式；`dbgcam=x,y,z,tx,ty,tz` 把相机固定到任意位置看场景（控制台 `FG_DBGCAM([...])` / `FG_DBGCAM(null)` 同效）；`fov=度数` 覆盖竖直视场。
  - 例：`?w=fog&auto=1` 测青鱼、`?t=1&w=clear&auto=1` 测夜景（翘嘴月夜出没）、`?mobile=1` 在桌面浏览器预览手机版。
- 主循环整帧包在 try/catch 里，**只在控制台打印第一个错误**，之后画面可能静默卡住——改完出问题先看浏览器控制台的第一条报错。
- 游戏内快捷键：`P` 渔市、`E` 划船/停桨、`F` 靠岸、`V` 航图、`B` 图鉴、`T` 时间加速 ×12、`N` 切换天气、`Q` 切换画质（高/中/低）、`M` 静音、`H` 帮助、`Esc` 关闭弹窗。
- **第二十六轮（纯 3D 化 + 手机旗舰版 + 水乡渔市付费系统 + TLA+ 形式化状态机验证）**：
  - **清理旧 2D 版本**：删除 `index_2d.html` 与 `js/{scenery,sky,water,shore,fx,hands3d,rod,main}.js`，全仓仅保留 3D 渲染管线。
  - **手机版旗舰 3D 与性能架构（`manifest.json` / `core3.js` / `css/style.css` / `ui.js` / `game.js`）**：新增 PWA 清单 `manifest.json`、`R3.MOBILE_PRESETS` 独立移动 GPU 性能档位（高 `1.25×/0.24refl/512 shadow`、中 `1.05×/0.18refl/无阴影`、低 `0.88×/0.14refl`）、零重叠竖屏/横屏 HUD、右上 `☰` 折叠快捷抽屉、左下快捷挂饵胶囊 `#bait-pill`、船钓 360° 快转按钮 `#mob-turn`、虚拟舵盘前推 >85% 金光加速环与移动端专属导航话术；实测竖屏/横屏划船与 13 次连续换装稳跑 **59.4–60.0 FPS**（`p95 = 16.8 ms`、`max = 16.9–33.6 ms`、0 尖峰、`107 → 107` 零着色器重编译）。
  - **水乡渔市、精选鱼饵与支付收银台（`js/shop.js` / `boat3.js` / `rig3.js` / `net3.js` / `fish.js` / `game.js`）**：接入 5 种真实加成鱼饵（红虫/甜玉米/田螺肉/鲜河虾/宋宫灵芝神饵，实时改变咬口速度、稀有度/鱼种权重、个体重量、杂物率及 3D 鱼钩挂饵外观）、4 套舟船/3 套钓竿/3 套夜光浮漂/3 套抄网 3D 零重编译 PBR 换装、玉璧充值档位（¥6/¥18/¥30/¥68）与 ¥18 尊享礼盒；`FG.pay` 实现 TLA+ 原子订单锁 + `orderId` 幂等账单，支持微信/支付宝/银行卡沙盒体验及 `FG.pay.configure({ mode: 'live', createOrderUrl, verifyOrderUrl })` 生产商户后端接入。
  - **TLA+ 形式化数学验证与全量修复（`tla/FishingGame.tla` / `tla/FishingGame.cfg` / `tla/verify_tla.mjs`）**：梳理全部 6 个隐式耦合状态机，建立 12 条安全不变式与 6 条活跃度属性；穷举检出并彻底修复 12 处真实漏洞（含 10 步触发的 `g.landDur = 999` 永久软锁、`landing` 异步撞穿弹窗、`dockAtPier` 搏鱼强切、`charging` 穿透弹窗抛竿、季节天气瞬态脱节等），最终穷举 **122,835 状态 / 1,037,888 迁移达到 0 违例、0 死锁、6/6 Liveness 全通过**（详细见 `docs/MOBILE_GAMEPLAY.md` 与 `docs/TLA_VERIFICATION_REPORT.md`）。
- **截图验证**：`node tools/shot.mjs plan.json`（无依赖，用本机 Chrome 无头模式 + CDP）。plan 格式见文件头注释：`{w,h,out,url,stepped,load,steps:[{eval},{step:帧数},{wait:毫秒},{shot:名字},{seq:{n,every,name,pre}}]}`；`stepped` 默认开，接管 requestAnimationFrame/performance.now 逐帧推进，结果可复现；测帧率时设 `stepped:false`。每次会清空 localStorage。脚本里用 `FG.game.press()/release()` 模拟按键，`FG.game.wait=0.01` 立刻咬钩。
- **跨端性能与零卡顿管线（`R3.QUAL_PRESETS` / `R3.setQuality` / `R3.mergeStatic` / `localStorage: fg_quality_v1`）**：支持 HUD 实时切换 `高 / 中 / 低`（含核显/移动终端自动选档）。第十六～十七轮深度优化后：`R3.mergeStatic` 静态合批木舟与六大地标；`flora3.js` 树林按 4 象限视锥分块；`veg3.js` 180 m 空间分块裁剪；`land3.js` 精简网格并在远距跳过近景细节纹理采样；`pier3.js` 离岸 >220 m 隐藏；**零周期性卡顿架构**：锁定全湖 `NUM_POINT_LIGHTS === 3` 恒定不变（`boat3.bowLight`、`pier3.light` 挂场景根部、`world3.sharedLamp` 场景级单灯跟随最近地标，永不切 `.visible`），`world3.ready` 等待岩石贴图就绪，加载屏同步预编译全部主通道 + 线性倒影 RT（`FG.water.rt`）共 98 个着色器变体，并预解双手握桨刚体贴合（3 mm 体素去重）；倒影与阴影图隔帧错峰刷新（偶帧倒影、奇帧阴影），PMREM 重建节流至 ≥45 s 且避开划船/抛竿/搏鱼期。实测 1280×720 高档全湖划船与赤壁大瀑布稳跑 **60.0 FPS**（`p50 = 16.7 ms`、`p95 = 17.4–17.9 ms`、`max = 18.7 ms`，全程 0 帧 >15 ms 尖峰）。帧率持续低于 36 持续 5 s 时 `main3.js` 的 `autoScale` 温和降一档分辨率（`12 s` 冷却防抖）。
- **宏大 360° 闭环山水大湖、纯水域 A* 巡航与 360° 船钓（`js3d/land3.js` + `js3d/boat3.js` + `js3d/world3.js` + `R3.origin / R3.heading`）**：
  - **纯水域 A* 寻路与硬围栏**：`land3.js` 拓宽老栈桥南湾口（`bayMouth`）彻底打通深水航道；`boat3.js` 内置缓存 `180×156` 八邻域纯水域 A* 网格（`lakeSd <= -5.2` + 禁止斜穿拐角 + 障碍柱避让）+ 2.4 m 步长水域拉直 + 样条二次校正 + 3 轮迭代水域硬围栏，全部 30 条跨钓点航线 0 穿陆地；手划与巡航改为悠然节奏（手划 ~3.2 m/s、加速 ~6.2 m/s，2.8 s 轻柔划水-滑行节拍；巡航 ~4.8 m/s、保留「立即抵达」）。
  - **360° 无限方向船上垂钓（`game.js` / `main3.js` / `rig3.js`）**：船上钓鱼时以 `cam.aimYaw` 支持 `A/D`、`←/→`、鼠标右键拖动、滚轮或手机横向滑动 360° 任意转身抛竿，落点按 `land.lakeSd(wx, wz) <= -1.5` 实时校验（近岸自动缩短至水面或提示转向开阔水面），动态 `g.zNear = boatEdgeDist(a) + 0.95`（舷侧 ~2.0 m、船头 ~3.4 m）。
  - **六大精工生态湖区（`world3.js`）**：十里荷湾（256×256 放射叶脉 PBR 浮叶/立叶 + 多层粉白渐变重瓣荷花/花苞 + 破旧木采莲栈）、跨峡古石拱桥（条石砌筑 PBR + 拱顶拱心石 + 青苔分水墩 + 石阶栏杆挂灯）、赤壁飞瀑（低矮融入山脊的 `detail=3` 赭红岩层峡谷 + 四层立体飞瀑帘 + 沸腾白沫潭环）、雪峰镜湖（冰川深渊 + 航标灯塔 + 暗礁）、沉木幽谷（`CatmullRomCurve3` 蜿蜒古枯木 + 东岸江南瓦顶亮灯木屋与双圈水车）、雾松孤屿（翘檐朱漆大牌坊「静水仙屿」+ 六角花岗石灯笼）。
  - **木舟船头提灯、3D 气象水浪与桨涡（`boat3.js` / `water3.js` / `sky3.js`）**：重做带铜法兰底座、锻铁鹅颈 S 卷撑架、钟摆六角青铜防风提灯（清透玻璃、铜油壶、双层摇曳火焰）；水面升级近密径向 3D 顶点波浪网（`W.waveHeight` 同步驱动木舟与浮漂起伏）、船首破浪领、船侧流沫、三组 V 形发散波与 8 槽持续旋绕桨涡（`uEddy`）；晴/云/雨/雷暴/雾/雪六类天气显著区分水面（暴风雨暗沉 3D 滚浪与浪尖自动白沫、雨天清晰涟漪雨圈、大雾乳白银雾、多云湖面云影、雪天冰蓝水面）。
  - **双手自然光影、船上零穿模抄网与手拎小鱼物理（`hands3.js` / `rig3.js` / `net3.js`）**：增强皮肤关节褶皱/底侧半球 AO 与线性空间自然暖肉粉指甲；修复 `fitFinger`（跳过指根 2.7 cm 软肉 + 1.8 mm 压陷容差 + 最小握度下限）与左手自然斜腕 `LGRIP`，彻底消除翘指；`boat3.clearHull` 含收起木桨/桨叉与船头提灯包络，`rig3.js` 船上抄网按 360° 朝向智能切换舷外水面上方/舱心正上方端网并同步 `NET.boatMode` 与 `net3.js` 动态 `bag.renderOrder`（空中 `1`/水下 `-3`），实现船上抄鱼与赏鱼零穿模、清晰兜底托鱼；手拎小鱼修正船上坐姿眼高偏移（`R3.origin.y + R3.EYE`）、动态捏线节点、指下头朝上尾朝下稳态悬垂、指尖弹性拉扯微颤（`FB.tugOff`）与上方自然悬链垂弧（`+13% + 16 cm`）。
- **全动作自然流畅重构与 3A 宋风唯美画面精雕（第二十五轮，`hands3.js` / `boat3.js` / `rig3.js` / `world3.js` / `sky3.js` / `water3.js` / `land3.js` / `flora3.js` / `fx3.js` / `post3.js`）**：
  - **全状态自然流畅动作与关节系统（`hands3.js` / `boat3.js` / `rig3.js`）**：`hands3.js` 升级前臂 45% Swing-Twist 旋前/旋后扭转分摊彻底消除腕部“糖纸拧绞”，`elbowAvoid()` 改为三阶连续精修（`0.17 → 0.032 → 0.008 rad`）+ 精确解析临界阻尼二阶弹簧（`ω=14, ζ=1.0`）+ 最短角弧收敛，叠加 `0.22 Hz ±4.5 mm` 呼吸律动；重构左手摇轮自然斜迎平腕（`-45.9° → -13.2°`，总腕角 **`13.3°`**）与抛竿离把动态前臂对齐平衡姿（`90.4° / 49.4° → 18.3° / 1.3°`），`rig3.js` 略微内收常规握竿（`gx = 0.16`）、升级渐进蓄力/五次 S 曲线抛竿/呼吸溜鱼，并彻底重构抄网左手（同源 2-bone IK 算左肘 + 正手实心满握 `pn = fPerp × pu` + 下网/赏鱼分相 `gamma ∈ [0.62 → 0.22]` 保全程指根紧贴竹杆 `dotAcrPu = 0.93–1.00`）与右手持竿（`GRIP.acr = [0.18, 0.80, 0.57]`），统一用 `placeOnCyl` + `fitFinger(minD=0.035, tol=2.5 mm)` 彻底消除空心圆环、小指浮离与食指悬空（船内赏鱼 **`15.8° / dotAcrPu 1.00 / 0.4 mm`**、右手持竿 **`14.7° / 0.3 mm`**）；`boat3.js` `evalOarCycle()` 改为 C∞ 连续椭圆谐波划桨同步驱动腰背前倾。
  - **3A 宋风唯美画面与动态交互（`world3.js` / `sky3.js` / `water3.js` / `land3.js` / `flora3.js` / `fx3.js` / `post3.js` / `hands3.js`）**：`sky3.js` 升级 Beer-Lambert 衰减 + Powder 边缘粉感 + Henyey-Greenstein 银边体积感晴空云层；`water3.js` 新增浅水双波焦散与碎金微芒星光；`land3.js` 新增远山低空青绿流岚，`flora3.js` 增添树冠暖金逆光透叶；`world3.js` 升级荷叶高细分波浪裙边（`NR=6, NA=32`）、日光次表面透光及**乌篷船动态株根分荷顶点着色器**（行舟过十里荷湾荷叶自动向船舷外分开微伏，100% 根治荷叶穿船头/穿抄网）；`hands3.js` 升级微米皮纹与指缘逆光暖红 SSS；`fx3.js` 新增 10 只单次 InstancedMesh GPU 扇翅滑翔白鹭与夏日浮金微尘；`post3.js` 在单通道内集成 6 次深度采样屏幕空间丁达尔体积光柱、柔和 S 曲线微对比、分时段暖金/清黛电影分离色调与 1-LSB 防色带抖动。跨湖实时压测稳锁 **`60 FPS`**（`avg 16.68 ms` / `p95 16.8 ms` / `max 21.6 ms` / 0 尖峰 / `59 → 59` 零运行时编译，三档画质切换与 2D 回归正常）。
- **划船与抄网手腕人体工学彻底重构（第二十四轮，`boat3.js` / `rig3.js` / `hands3.js`）**：
  - **平腕双桨握姿与同源二骨骼 IK（`boat3.js` / `hands3.js`）**：将木桨握点外移至与双肩等宽的 `±0.195 m`（`grip = -s * 0.470`，原 `±0.12 m` 过于内挤导致 `+43°` 侧扭）；`exportOarPose()` 废弃硬编码向下 `-23°` 掌向，改为与 `hands3` 同源的实时 2-bone IK（`a=0.32, b=0.27`）按前臂趋近方向动态绕桨杆解出平腕掌向 `dst.pn = (dst.ax × vFwdW) * side`（驱动期 0° 平腕、回桨羽化仅柔垂 ~5°），配合 `elbowAvoid` 平腕优先权重。实测拉水腕角由 `62.9° / 64.5°`（`-43.3°` 下折）骤降至 **`15.6° / 17.1°`**，空停 **`11.4° / 10.9°`**，回桨 **`15.3° / 15.6°`**，拇指贴合 `0.2 mm`。
  - **抄网左手半旋前正斜握与防翻掌限幅（`rig3.js` / `hands3.js`）**：定位并根治原左舷下网 `H.rollT` 未限幅引发 `-152°` 掌心朝天翻转（`hPnY = +0.67`）、左/右舷手位被 `clearHull` 隐形顶高 20 cm 以及负斜握角导致食指空悬尾帽三大病根。现统一采用左手（`hand = -1`）半旋前正斜握坐标系（`NET.pn` 恒朝内右偏下、`alpha ∈ [+0.36..+0.44]` 恒保食指与拇指朝前包紧竹柄），`H.rollT` 严格解剖限幅 `±14°`（`±0.24 rad`）；船上左右舷下网握点探出低舷外缘避开桨叉与收桨禁区（`±0.75/0.76 m, y = 0.48/0.46 m`，零隐形抬升），右舷顺势转体 `-53°` 对齐中右舷落网位。6 轮多角度+微距终验：左舷下网 **`10.7°`**（原翻掌 `-152°`）、右舷下网 **`15.6°`**（原 `77.7°`）、入舱赏鱼 **`15.9°–26.6°`**、栈桥下网 **`16.8°`**，全流程 `padGap = 0.9–1.0 mm / padFace = 0.99 / socketBendDeg = 0.0° / poleClips = []`，跨湖压测 **`59.8 FPS`**（`p95 16.8 ms`、0 尖峰、`57 → 57`、2D 回归正常）。
- **全动作真实世界物理逻辑重构：解剖级 3-DOF 拇指、右舷/全向船上抄网、全湖 66 组 3D 实体碰撞与抛投弹性反弹（第二十三轮，`hands3.js` / `rig3.js` / `world3.js` / `game.js`）**：
  - **解剖级 3 自由度拇指系统（`hands3.js`）**：废弃旧单轴侧扭 `setCurl('thumb')`（原导致握轮 65.3° 脱臼、握桨深埋木柄 -10.6 mm、握竿僵直），直接基于蒙皮指甲顶点建立真实 CMC 腕掌关节三轴（`cmcAbd` 外展 / `cmcOpp` 对掌 / `cmcPron` 旋前使指腹朝向柱面）+ 纯生理铰链 `pinchFlex1/2`（MCP 10°–28° / IP 10°–35°），新建 `fitThumbGrip` 五维蒙皮接触求解器并接入握竿/握轮/握双桨/握抄网杆与松手四元数平滑过渡（`slerpThumbQ`），全状态实测指腹间隙 `0.1–1.0 mm`、指腹朝向柱面 `0.67–0.89`、零穿模零脱臼。
  - **船上右舷与全向抄网自然转体生物力学（`rig3.js` / `game.js`）**：彻底修复鱼从船右侧上水时左手横跨胸口硬扯过右臂及倒折手腕的问题——`rig3.js` 抄鱼期自动将躯干顺滑转向抄网侧（右舷 `-48°` 面向右舷水面使左肩自然前探、左舷 `-5°` 顺势舒展），配合下网斜插握杆指根顺直过渡（`dipAlign`），右舷下网实测左腕角由 `76.9° → 33.6°`、起网 `21.6°`、入舱赏鱼 `19.2°`、全程 `socketBendDeg = 0.0° / poleClips = []`；`game.js` 增加乌篷封闭顶棚防穿抛保护（`|aimA| > 127°` 友好提示转向，杜绝鱼竿/鱼线隔着黑竹顶棚硬穿）。
  - **全湖 3D 实体碰撞引擎与真实 3D 弹道反弹（`world3.js` / `game.js` / `rig3.js`）**：在 `world3.js` 构建涵盖 66 组精确 3D OBB/圆柱/石拱桥拱洞的统一碰撞体库（四柱三间牌坊 4 根立柱+抱鼓石墩+主次楼额枋牌匾+三座飞檐屋顶、跨峡石拱桥拱圈/桥面/桥墩、赤壁峭崖与麓坡岩基加固、32 株沉木枯树、东岸江南古宅/茶廊/水车、雪峰航标灯塔与暗礁、孤屿亭/渡口与采莲栈），暴露 `W.raycastSeg` 与 `W.pushOut`；`game.js` 新增 3D 逐帧弹道碰撞反弹 `ballistic3D()`，抛向牌坊立柱/次楼额枋/屋檐或石拱桥面时真实清脆撞击并弹性反弹落水（宽阔牌坊明间 `y < 5.15 m` 与石桥拱洞可低抛干净穿过！）；`rig3.js` 鱼线节点与放生鱼、及 `game.js` 搏鱼轨迹同步避让全部 3D 实体。3 轮全动作+四季/六天气实景验证及跨湖压测锁定 **`60.0 FPS`**（`avg 16.68 ms`、`p95 16.8 ms`、`max 17.0 ms`、0 尖峰、`57 → 57` 零编译，2D 回归正常）。
- **船上抄网刚性共面、宽底平兜承托与中舱落地赏鱼（第二十二轮，`rig3.js` / `net3.js` / `fish3.js` / `boat3.js`）**：
  - **刚性共面零折断与自然下网动作（`rig3.js` / `boat3.js`）**：重写 `updateNet` 严格构造 3D 正交竹杆/藤圈坐标系（`NET.n ⊥ NET.d`，并在 `netClearPier` 后二次同步），下网/抄鱼/起网/赏鱼/轴向翻腕放鱼全流程 `socketBendDeg === 0.0°` 彻底消除“折断拿上来”的铰链观感；优化起手 `pick/back` 完整杆长与 `hn = btW(sd*0.54, 0.60, -0.52)` 舷侧自然探臂下网，校准 `boat3.clearHull` 真实收桨高度（`0.49–0.57 m`）消除隐形顶高，下网左腕角降至 `11.7°`、放鱼 `11.5°`，全流程 `poleClips = [] / bagClips = []`。
  - **宽底平兜与中舱蒲草席物理贴合（`net3.js` / `rig3.js` / `fish3.js` / `boat3.js`）**：将 60 cm 尖锥深袋重构为正宗宽底 U 形平兜（`NET_DP = 0.34 m`，兜底宽 `0.86·R ≈ 60 cm`），移除 `rig3` 反重力悬空弹簧并加入头尾水平整平，移除 `fish3` 沿 `zAx` 上抬偏置，`net3` 按侧躺鱼椭圆截面的真实垂向投影（`realMinY`）做柔和宽底承托；`boat3.clearHull` 放行中舱蒲草席面（`0.108 + pad`）配合 `showC = btW(0.06, 0.43, -0.68)`、`hd = btW(-0.28, 0.50, -0.06)` 与 `-0.78 rad` 俯视净空视角，实测 60 cm 大鱼稳卧宽底平兜正坐于蒲草席上（`gapMM = 9.7 mm`、`bagMinY = 0.156 m`、`wristDegL = 22.1°`），跨湖实时压测 **`59.9 FPS`**（`p95 = 16.8 ms`、`max = 17.1 ms`、`57 → 57` 零运行时编译，栈桥与 2D 回归正常）。
- **船上抄网零穿模、手肘全动作解剖、古典柳叶乌篷船与《燕云十六声》宋明古风世界（第二十一轮，`boat3.js` / `water3.js` / `rig3.js` / `hands3.js` / `world3.js` / `land3.js`）**：
  - **船上抄网零穿模（`boat3.js` / `rig3.js`）**：升级 `toLocal/toWorld` 精确矩阵变换，`clearHull` 纳入乌篷顶篷与渔灯禁区；船上抄鱼改走左前/右前低舷侧（`z = -1.36 m`）+ 两段式绕首引鱼 + 舷外垂直提网越舷再入开阔中舱赏鱼，实测全流程 `poleClips = []`、`bagClips = []`。
  - **手肘解剖与全动作流程（`hands3.js` / `rig3.js` / `boat3.js`）**：长柄斜握 `NET_GRIP` + `22°` 顺直转腕阈值 + 全状态左右臂 `elbowAvoid()` 惩罚折腕耸肘 + 划桨腰背俯仰联动 `oarPose.lean`，船上端网左腕偏折角由 ~100° 降至 **`24.0°`**、左肘稳落肩下 `16 cm`（`elbowLY = 0.67 < shLY = 0.83`）。
  - **宋明/绍兴柳叶新月乌篷船（`boat3.js` / `water3.js`）**：重构 `4.48 m × 1.36 m` 轻舟八尺低篷三扇（雕木前眉、内收卷起竹帘与绛红绸带、四格明瓦窗）、连续顺向曲面拼缝船头甲板、朱漆描金「鹢首祥云纹」船首牌、攒边门心板隔板与古铜铺首环、汝窑青瓷小酒壶与长竹篙；`water3.js` 改用吃水线精确弧形挖空消除翘首下矩形水洞。
  - **《燕云十六声》古风地标（`world3.js` / `land3.js`）**：新增 `buildCurvedChineseRoof`（反宇飞檐翘角+垂脊+鸱吻）、`buildSweepingHexRoof` 与 `buildDouGong`（三跳斗拱）并全量 `R3.mergeStatic` 静态合批；升级雾松孤屿**四柱三间三楼重檐斗拱大牌坊**、重檐反宇六角亭与 16 级青石古阶直抵临湖古渡口，赤壁飞瀑新增立于连贯丹霞赤岩柱肩上的**悬崖观瀑亭**与 34 株崖冠古松林海，东岸水乡增设临水古茶廊与粉墙月洞门，古石桥加建青石护岸驳墙。4 轮实机验收与跨湖实时压测 **`57.5 FPS`**（`p95 = 16.9 ms`、`0` 次 `>80 ms` 尖峰、`57 → 57` 零运行时编译，2D 回归正常）。
- **全湖闭环实景交叉验证与三轮写实精修（第二十轮，`hands3.js` / `boat3.js` / `water3.js` / `rig3.js` / `world3.js` / `land3.js`）**：
  - **解剖级握轮与握桨贴合（`hands3.js` / `boat3.js`）**：通过骨骼探针查明旧 `fitFinger` 上限 `2.25–2.38` 越过人体极限导致指尖倒卷穿掌背，现严格限定解剖弯曲区间（木桨 `[0.30..1.06]`、牛角摇把 `[0.45..1.24]`），配合 `fitPalm(..., true)`、精准空腔 `placeOnCyl`、完整外露粗麻缠柄与严格正交 `exportOarPose()`，微距实测握轮与握桨四指及拇指紧扣贴合。
  - **正宗古典绍兴平底方头乌篷船与 100% 零漏光（`boat3.js` / `water3.js`）**：重造无缝闭合平底方头老桐油杉木船壳（含实体封头与顶沿焊口，彻底根治夜间搭接缝漏光）、三节哑光烟熏粗横竹篾低拱乌篷（`roughness=0.90, envMapIntensity=0.16` 零皮革反光 + 台肩防漏风挡眉）、弯竹挑挂六角油纸渔灯、传统木插隔板与老木系缆桩，去除全部西式游艇铜件并精确收边船头甲板。
  - **全湖七大场景与停船稳线写实重构（`world3.js` / `land3.js` / `rig3.js`）**：荷湾彻底拆分独立纯绿荷梗材质并修正线性 RGB 顶点色（夜间绝不泛红/发荧光），按西湖真比例重塑 68% 高密度无缺口盾状大立叶海与柔美粉白花冠，春季改为自然橄榄细卷芽；统一垂柳与新建照片风松针枝卡（对齐 `flora3`）；重造层状赤水丹霞绝壁、非周期 FBM 多股丝绸飞瀑与贴底水雾；升级板根多叉银灰沉木、九宫木格窗江南民居、中式重檐青瓦古牌坊与海拔感知穿透暮岚的日照金山雪峰；`rig3.js` 增加停船刚性跟移与阻尼稳线（急停偏移 `0.000 m`）。全湖 3 轮 18 场景闭环实测与实时跨湖压测 **59.4 FPS**（p95 `16.8 ms`，`0` 次 `>80 ms` 尖峰，`57 → 57` 零运行时编译，2D 回归通过）。
- **江南小乌篷船、独立物理景深与全湖写实重造（第十九轮，新建 `js3d/post3.js`）**：升级为正宗绍兴双节黑漆竹编弧形**江南小乌篷船**（外层烟熏桐油黑竹篾 + 内衬暖金竹编 + 深框木格「明瓦」透光小窗 + 朝上连续实心舱底 + 前舱实木封闭隔板与暗门 + 靛青布边手工竹席 + 扩大 `water3.js` 船内挖空，100% 物理隔水零渗漏）；重修第一视角划船解剖（肘部自然微张 ~38°、前臂内聚、中立平直手腕与低饱和江南黛青粗织亚麻袖料）；全面参照现实风景重写七大场景（弧面蓬松拂水垂柳、115 m 宽六面赤水「绿色丹霞」层状峭壁多股丝绸飞瀑与丁达尔斜光束、东岸对称三叠马头墙「粉墙黛瓦」连体水乡民居与四级青石河埠石阶、雾松孤屿临湖重檐六角飞檐亭、喀纳斯/梅里「日照金山」暖金雪脊）；新建单通道线性 HDR 后处理 `js3d/post3.js`（24-bit `DepthTexture` + 分段有符号弥散圆 + 零前景/背景渗色保护 + 黄金角 Vogel 散景 + 线性 HDR 电影高光辉光 + 次像素 FXAA + 全状态智能动态拉焦；低档/手机端自动直通零开销），并在加载屏绑定 `FG.post.rt` 完成全量预编译。16 项自动化测试用例（含两轮视觉迭代）100% 通过，高画质跨湖实测 **59.8 FPS**（p95 **16.8 ms**，0 次 >80 ms 卡顿，`58 → 58` 零运行时编译）。
- **一键发布公网与局域网试玩**：`node tools/deploy.mjs` 将纯静态运行文件打包发布至 Cloudflare Pages（锁定 `wrangler@4.40.0` 经典 Pages，永久链接 `https://jingshui-chuidiao.pages.dev/`，无需后台常驻）；本地调试亦可 `node tools/serve.mjs [8080]` 提供带 Gzip 压缩的静态服务。
- **手机版适配（`R3.isMobile` + `html.mobile`）**：自动识别移动设备与粗指针触屏（支持 `?mobile=1/0` 覆盖）。包含竖屏动态扩大视场（`aspect < 1.08` 时自动扩至最高 74° 完整容纳手/竿/抄网/鱼）、多点触控分离（左/单指滑动湖面相对环顾，右下角圆形进度环按钮 `#btn-action` 专职按住蓄力/提竿/收线/继续，咬钩轻点湖面秒提竿，渔获卡片支持滑动旋转赏鱼+轻点关闭）、触觉震动（`navigator.vibrate`）、屏幕常亮（Wake Lock）以及竖屏/横屏 Safe Area 响应式 HUD。
- `HANDOFF.md` 是交接记录；`CREDITS.md` 是第三方素材与开源库许可清单；`docs/画面改造对比.html` + `docs/画面对比图/` 是各轮改前/改后截图对比页（`r5_*` 为第五轮，`r6_*` 为第六轮，依此类推到 `r13_*`、`r13b_*`、`r14_*`）。
- 测试脚本里抛竿后先设 `FG.game.wait=999; FG.game.nibT=999`，要咬钩时再设 `wait=0.01`（否则首抛几秒内就自己咬钩又跑掉）。
- **穿模检查**（第十三轮下半）：`tools/dev/clipprobe.js`。截图计划里 `step 60` 后插入该脚本，`CLIP.start(3)`，流程跑完 `CLIP.report()` 得到每对物体（手↔竿柄/钓车/网杆/鱼/袖子，鱼↔栈桥/网圈/袖子，网衣↔鱼/栈桥，浮漂↔栈桥……）的最深穿入毫米数、超过 3 mm 的次数和发生阶段。`CLIP.freezeOn(对名, 阈值米, 阶段)` 在第一次超阈值时冻结画面（再用 `FG_DBGCAM` 从各角度截图），`CLIP.freezeAt(n, pt)` 在第 n 次采样冻结，`CLIP.markNow([对名])` 打红点。plan 里可加 `seed` 让随机数可复现。改动手、竿、网、鱼的位置关系后，用固定的几组抓鱼流程整套重跑，比较前后数字。

## 架构

### 模块组织

每个 JS 文件是一个 IIFE，往全局命名空间 `window.FG` 上挂子对象，多数在**加载时**就取其他模块的引用，所以 `index.html` 里 `<script>` 的顺序就是依赖顺序：

`js/util → js/env → js/audio → js/fish → js/vendor/three.bundle → js3d/core3 → sky3 → land3 → water3 → flora3 → pier3 → boat3 → world3 → veg3 → rig3 → net3 → hands3 → fish3 → fx3 → post3 → js/ui → js/shop → js/game → js3d/main3`

- `js3d/net3.js` 在 index.html 里紧跟 rig3.js，但每帧的 update 顺序是 `rig → hands → fish3 → net`（`main3.js` 的 `MODS`；网衣要躲本帧的鱼身，网杆尾按本帧左手位置画）。`js/` 下仅保留 3D 游戏共用的核心逻辑模块（`util`、`env`、`audio`、`fish`、`ui`、`shop`、`game` 与 `vendor/three.bundle.js`），旧 2D 文件已彻底清理。
- 3D 版里 `FG.sky / FG.water / FG.land / FG.flora / FG.pier / FG.veg / FG.rig / FG.hands / FG.fish3 / FG.fx3` 由 `js3d/` 提供；`rig3.js` 另外设置 `FG.rod = {splash, ring, breach}`，`game.js` 照旧调用它。
- 模块间松耦合用 `util.js` 里的事件总线 `FG.on / FG.emit`：`weather`、`newday`、`thunder`。

### 3D 坐标与相机（`js3d/core3.js` 的 `FG.r3`）

- 世界单位米：x 右、y 上、-z 向前（湖的方向）。玩家眼睛在 `(0, R3.EYE=2.2, 0)`，栈桥面高 `R3.DECK=0.62`，水面 y=0。
- 玩法仍用 2D 版的 **(a 方位角弧度, z 离岸距离米)**：`R3.world(a, z, y, out)` → 世界坐标（`x = z·sin a, z_w = -z·cos a`）；`R3.polar(x, z)` 反算。
- 相机：竖直视场按 2D 版 `f = 0.95·H` 换算（约 55.5°），`BASE_PITCH = -0.13`（略低头，能看到手和桥面）；`cam.yaw/pitch/look` 仍来自 `FG.cam`（鼠标），`rig3` 再叠加头部动作（`headPitch/headYaw/headRoll/headDip`）。
- `R3.init`：ACES 色调映射、PCF 软阴影；`R3.resize` 后依次调用 `R3.onResize` 里的回调 `(W, H, dpr)`；`R3.updaters` 每帧调用。
- 加载工具：`R3.loadGLB(名字)`（GLTFLoader.parse + meshopt 解码）、`R3.loadTex(名字, {linear, clamp, flipY})`、`R3.bakeTex(size, 片元着色器, opt)`（GPU 烘焙平铺纹理）、`R3.GLSL_NOISE`（h21/vnoise/fbm 等着色器噪声）。
- `R3.hideInReflection`：画水面倒影时临时隐藏的物体（雨、雪粒子、鱼线）。
- **透明物体和水面的先后（第十四轮）**：水面 `renderOrder -1`，是透明材质但写深度；在它之后画的透明物体，水下部分会被深度挡掉看不见。会进水的透明物体要设 `renderOrder < -1`（网兜 -3、照片鱼的鳍 -2），水面再半透明盖上去；只在水面以上的（水花、雨雪）保持在后面画。
- **水下着色（第十一轮 + 浅水焦散）**：水面是半透明的（近处能看到水下），水下物体靠 `R3.underwater(mat)` 插的着色器按深度混水色并在浅水（`-1.3 m < y < 0`）叠阳光焦散波纹（`R3.UW = {uInvView, uUwCol, uUwK, uUwTime, uUwSun}`）。`R3.uwAll(root)` 遍历加上；main3 载入后调一次、之后每 90 帧补一次，`F3.make` 自动调。ShaderMaterial（水、天空、树）不处理（网衣 `net3` 为 `MeshStandardMaterial`，自动走 `R3.underwater`）。新写的普通材质不用管，自定义 ShaderMaterial 若会进水要自己加。

### 每帧流程（`js3d/main3.js`）

`env.update` → `updateCamera`（鼠标视角 + 头部动作 + 抖动）→ `autoScale` → `game.update` → `audio.update` → 各 3D 模块 `update(dt)`（顺序 `sky3, land, water, flora, pier, veg, rig, hands, fish3, fx3`）→ `R3.updaters` → `water.renderReflection()`（镜像相机 + 斜裁剪面渲染半分辨率倒影）→ 主渲染。HUD 每 0.25 秒 `ui.tick()`。

### 3D 各模块

- **天空 `sky3.js`**：云随风向飘（`uCloudOff` 在 CPU 按 `env.windX/windZ` 累加，`R3.windV` 共享给 fx3 的雨雪）；太阳最高高度乘 `env.sun.hk`（季节）；大球面着色器（按 `env.sky.top/hor` 渐变、太阳/月亮（含月相）、星星、高空淡卷云薄纱 + fbm 积云自阴影、分层太阳米氏光晕、雨雾闪电）。平行光白天跟太阳、夜里换成蓝色月光（2048 阴影，±7.2 m 紧致阴影视锥跟着玩家，清晰呈现手/竿/网/桥板阴影），同时导出 `FG.sky3.lightDir` 给 `flora3` 同步夜照方向；半球光夜里加蓝色保底；`FogExp2` 晴天很淡（0.0002），大雾 `+0.018·fog²`；夜里曝光 +1.1。晨昏时 `tame()` 保留暖金氛围同时收敛洋红。环境贴图 PMREM 最多每 2.5 秒重建。
- **地形 `land3.js`**：极坐标网格（前方约 220°，0.8 m–7 km，`NR=340 × NA=580`，近处 32 m 内保留完整水下湖底避免半透明岸线锯齿，远处不透明水面下剔除深水格；三角形按"从上看逆时针"排列，法线朝上）。`L.lakeSd(x,z)` 是湖的有符号距离（小湾椭圆 + 主湖椭圆 + 噪声），`L.height` 在岸线连续，外圈加丘陵（R>520）和远山（R>1300，脊状噪声，最高约 800 m）。材质是 MeshStandardMaterial + onBeforeCompile：顶点属性 `splat` 混合草地/泥岸/岩石/林下土四种照片纹理（各两尺度采样防重复），60–260 m 外换航拍贴图，700 m 外的远山按坡度和高度分带（森林→林线以上岩石→雪线，冬天雪线压低）；水线以上 0–32 cm 带常年水际毛细润湿变暗反光；色调映射前加分层空气透视（山岚低谷轻雾 + 向阳暖色米氏微光），**和 flora3 的树用同一公式**（改一个要改另一个，否则远树会比后面的山亮或暗）；季节色调/枯黄、雪、湿度由 uniform 控制，开局第一帧直接跳到目标值（`L.snap`）。
- **水面 `water3.js`**：半透明（`alpha = F + (1-F)·murk`，近处 murk 0.38）；风纹按 `env.windX/windZ` 有方向、按两层噪声成片出现（“风斑”，风大时到处都有）；五尺度平铺法线（含近处毛细微纹）+ 40 个波纹槽（`FG.water.ripple(a, z, size, life, amp)` / `rippleXZ`，带双谐波与噪点打散）、逆光浅水青绿次表面散射、三尺度雨点涟漪与微水冠、菲涅尔、双瓣太阳碎金波光与月夜银波、0.62× 镜面倒影（4× MSAA，树叶软边在倒影里也生效）；每帧同步 `R3.UW.uUwTime / uUwSun`。
- **树 `flora3.js`**：照片扫描树在 Blender 里离线烘成"冒名顶替"贴图集（彩色 + 法线，B 通道同时存 AO 和树叶遮罩），游戏里是绕竖轴朝向相机的实例化面片，按实时光照（白天太阳 / 夜晚月光）重新打光，季节换色（春季 `jacaranda_tree` 额外带粉紫花期染红 `uBloom`），冬天换无叶版本（蓝花楹冬天隐藏，冷杉常绿）。约 1.4 万棵（近岸、中景、远林带），种子 20261124 可复现。远处的处理（第六轮，修“像水墨画”）：按贴图缩小级数（`lod`）把透明度阈值从 0.5 放宽到 0.16，树冠不会被掏空；边缘做成 1 像素软边，走 alpha to coverage 抗锯齿（材质 `alphaToCoverage: true`，输出 alpha = 覆盖率）；40–260 m 外叠一个树冠球面法线（`uViewsF` 用来取单个视角内的横坐标），有向阳面/背阴面；每棵树按 `vRnd` 深浅和黄绿/蓝绿略不同；空气透视同 land3。
- **栈桥 `pier3.js`**：Poly Haven 模块化木栈桥。模型湖端最后一节是塌进水里的斜坡，所以按"顶面仍在桥面高度的木板顶点里 z 最小的"找平整桥面尽头，放在玩家前方 3.4 m；**加载时把桥头以外那段塌进水里的斜坡木板和顺坡长梁删掉**（第八轮：鱼就停在那片水面上，会穿过它），只留竖桩。湿度、积雪走 onBeforeCompile。**实体高度表**（第十三轮下半）：加载时把桥木扫成 1.5 cm 网格，`P.top(x,z)` / `P.topR(x,z,r)` / `P.solid(x,y,z)`（`P.solidReady` 后可用），网圈、网衣、鱼身、鱼线和浮漂都按它挡木头。尽头右侧有一根木杆挑着油灯：天黑（或雷雨、浓雾）点亮，是真的 `PointLight`（暖色、强度 45、20 m）+ 加色光晕 + 闪烁火苗。
- **植被 `veg3.js`**：程序生成的芦苇/香蒲簇；照片扫描草丛、灌木、蕨、石头按离岸距离撒成实例（数量 × `R3.quality`），按 `stiff` 区分 `customProgramCacheKey` 避免着色器碰撞，沿 `env.windX/windZ` 风向摆动、季节色、积雪。低矮草/蕨加入 `R3.hideInReflection`，18 m 外灌木/石头不投阴影，玩家正前方近处不放石头。
- **竿与轮 `rig3.js`**（第六轮重写物理部分；第九轮外形改成古典钓具）：湘妃竹竿（`bambooMat(base, spots, nodesM, key)` 着色器：纤维、竹节 `NODE_S`、泪斑，顶点属性 `aRod`=(沿竿长度 m, 绕一圈 0–1)；`RG.bambooMat / RG.cordTex` 导出给 net3 用）、麻绳缠柄 + 牛角尾帽 + 朱红箍、铜导线环、木制钓车（辐条木轮 `RG.crankArm` 按 `g.reelAngle` 转，牛角摇把 `RG.knob`，出线点 `RG.spool`）、丝线、鹅毛漂。竿身显示粗细用 `visR(s)`（竹节鼓起），**力学刚度仍用 `radiusAt(s)`**，两者不要混。
  - **竿**：变截面悬臂梁的大变形静力解（`solveRod`：从梢往根累加弯矩，`EI(s)=EI0·(r/0.0062)^3.2`、`EI0=40`、每节最多弯 14°、含自重），每帧 4 次迭代热启动；动态用“竿梢等效载荷振子” `rodDynamics`（2.4 Hz、阻尼比 `RG.rodZeta`：平时 0.2、鱼在水面 0.45、挂着鱼 0.7；握把加速度也会带动竿梢，抛竿的压弯和回弹就是这样来的）。载荷上限 `ROD_MAXF = 12 N`。**竿不再有任何“装饰性晃动”**，只随受力动。`RG.bendDeg` 是调试用的弯曲角。
  - **线**：一根位置约束软绳（`NM=44` 节主线 + 浮漂一节 + `NL=16` 节子线（第十轮补充：8→16，另加每 4 次迭代一次抗弯平滑，画线用 Catmull-Rom 细分 `SUBL=4`；手抓线后 `GRAB_I` 钉在拳心、线留 14%+30 cm 余量、不做绷紧拉直），铅坠 `SINK_I`、鱼钩 `HOOK_I`，只拉不推，40 次迭代 × 4 子步），按模式钉住端点：`free`（钓组挂在竿梢下 `DROP=0.75` m 自由晃）、`flight`（漂按 game.js 弹道飞，线从线杯放出）、`water`（漂在水面，多余的线贴水）、`fish`（漂被拖斜，张力越大越直）、`hang`（鱼嘴挂线端）。绷紧时（长度 / 直线距离 > 0.985）直接拉成直线，避免迭代收敛慢留下弯钩。拉力方向和大小作为 `Fext` 交给竿。
  - **浮漂**：`FS=0.85` 缩放、水线在漂身 0.205 处；远处略放大（`floatScaleAt`）。顶上夜光棒天黑变亮 + 光晕。
  - **鱼（`RG.fishB`，简称 FB）**：嘴 `m`、尾 `t` 两个质点（嘴 45% 尾 55% 质量）+ 刚体长度约束，水里有浮力和大阻尼。搏鱼末段（近或累）`mode='surface'`：浮在水面、越累越侧翻、甩尾打水。`landing/landed` 时 `mode='air'`：竿梢到鱼嘴是**有弹性、有阻尼的软绳**（鱼重下伸长约 12 cm，`kLine/cLine`），不是硬约束——硬约束会把鱼弹飞再掉回来；甩尾是鱼身内部力（动量守恒），鱼不会自己“游”上天；栈桥头只挡位置不注入速度；离水后滴水、甩水珠。
  - **提鱼与展示（照真人动作）**：`landing` 里一个连续扬竿（竿梢还在前方时把鱼竖直提出水，不会像钟摆荡过来）；`landed` 后竿竖到接近垂直、竿柄收回（`FB.landedT`），鱼荡到身前；左手离开摇把去抓**竿梢到鱼嘴这段绷直线上离左肩最近的点**（手臂最多伸 0.72 m；1.6 m 内开始伸手，2.2 s 还够不着就在手边强行抓）。抓在线上时鱼的重量 0.3 s 内转到手上、竿卸载弹直（`FB.ho`）；在线外抓时竿继续吃劲直到手把线收到 30 cm 内。之后倒手收线（`FB.hr` 每秒短 0.7 m，拳到鱼嘴是只拉不推的约束）到拳下 11.5 cm，再用 0.9 s 提到眼前（`FB.dispT`），竿放低偏右让开。`RG.pose.hold = {k 伸手进度, g 握拳进度, P 拳心, pn 掌心朝向, ax 线方向}` 给 hands3。
  - **第十三轮**：镜头低头绕脖子转（main3，支点眼后 7 cm 下 11 cm）；抄网展示时右手持竿放到腰侧；手拎小鱼展示拳在胸口高度。截图检查视角时用 `cam.tyaw/tpitch` 平滑转（身体朝向跟视角，直接设 `cam.yaw` 会甩飞手里的鱼）。
  - **第十二轮**：抄网时左手握杆尾、杆顺着前臂（`hn` = 左肩朝网圈伸 0.58 m，杆尾长由 `NET.poleL`/`NET.show` 决定）；展示时网圈低低端平在桥面上方、网兜摊在桥面上。袖管前臂段是直的（手模型前臂是直的，弯袖子会被皮肤穿出）。
  - 所有持竿姿势（idle / charging / casting / waiting / fighting / landing）都是身体坐标下的目标，经二阶弹簧 `Spring` 平滑逼近；`RG.headPitch / headYaw` 让视线跟着鱼。`FG.game.zNear = 4.6`（鱼被拖到的桥头距离）、`landDur = 2.9`（提鱼时长）由 rig3 在初始化时写进 game.js。
- **抄网 `net3.js` + rig3 的抄网块**（第七轮；第九轮外形改传统：带节竹竿、藤圈、麻绳防滑缠柄 `gripWrap`、车削圆弧牛角尾帽 `butt` + 铜箍 `buttBrass`、麻绳绑扎 `N.ties`、麻线网 `MESH = 0.032`，网色每帧按线性值 `setRGB` 设）：非杂物且 ≥ 0.5 kg（`netHeavy`）的鱼不硬提，`g.landDur=999`，由 rig3 的 `NET`（`RG.net`）驱动：`netTimeline` 管走/跪（`RG.bodyOff`，相机、肩膀、竿柄都加它；`bp()` 是身体坐标→世界）、`updateNet` 管网圈 `C`/法线 `n`/握点 `G`/连接座 `S`、入网判定 `inNet`、提起、展示（之后设 `g.landDone`）、放鱼（`FB.swim` 游走下潜，`FB.gone` 后不画）；`netPose` 管持竿姿势和视线；`netBowl` 把鱼两质点约束在网兜里。`net3.js` 只按这些位置画杆、网圈和网兜（网兜形状每帧算，包住鱼身）。放鱼走回期间 `g.busy=true`，`game.js` 在 idle 时忽略按键。 第八轮：网圈 R 0.35、兜深 0.6；网兜是 PBD 网衣（(12+1)×36 质点，只拉不推的经/纬/斜向约束，网圈一圈钉死，水中大阻力），绕 `FG.fish3.caps`（fish3 按画出来的弯曲给出的鱼身中线，4 点 3 段胶囊）推开、停在桥面上；网线在着色器里按网眼坐标画固定粗细，不用贴图。抄网点离桥头至少 R+0.25，提网先竖直提到兜底高过桥面再收回。网兜里鱼侧躺并蜷成 U 形（rig3 `FB.curlK`）。左手握杆用 `NET_GRIP`（`{ ac: [0.85, 0.50, 0.12], pn: [0.90, -0.44], po: [0, 0, 0] }`，右手握竿的精确镜像：掌心朝右偏下深包竹柄、食指/拇指靠前朝网圈、小指后自然露出约 7 cm 尾端与圆弧牛角尾帽）+ hands3 的掌心深坐与全顶点防穿模贴合；改握法时可用控制台 `FG.dbgGrip = {ac, pn, po}`、`FG.hands.holdFit = false` 实时微调。网兜着色器按每圈静止半径缩横向网眼坐标（顶点属性 `aCirc`），兜底网眼不再挤成一团。
- **手 `hands3.js`**（第十三轮下半 + 真人第一视角写实手势升级：握竿、握摇把、握网杆都按**真实蒙皮顶点**贴合——`fitPalm` 手掌及拇指整体退出障碍物，`fitFinger` 跳过指根关节附近 1.6 cm 指蹼软肉后从半握弯到皮肤刚碰到；障碍物是 `{type:'cyl'}` / `{type:'slab'}`，右手的 `rodObs` 含竿柄、钓车底座、木叉、木轮外圈；摇把握法只解一次；左手离开摇把先顺摇把滑出、再张手、再离开。`elbowAvoid` 选肘的位置时让开竿柄/网杆，左臂还限制手腕弯曲；握网杆时左手绕杆转（`H.rollT`），手腕不超过约 40° 偏折；杆和前臂接近平行时不转。袖口位置 `H.cuffL` 给 net3，连同尾帽长度一并避让袖口。**拎小鱼捏线手势**：构造时预计算长度匹配的腕掌关节（`thumb0`）精确对指轴 `pinchAx0/pinchAng0/pinchTf`，`setPinch` 使食指在上自然弓起、拇指指腹从下方精准贴合食指指腹捏住子线（`pinchGapMM ≈ 11 mm`，`lineErrMM = 0`）、中/无名/小指柔和递进收拢，配合 `rig3.js` 半旋前手腕朝向避免翻掌与手腕折角）：Blender Studio 的写实手模型（CC0），由 `tools/blender/rig_hand.py` 自动蒙皮导出 `assets/hand.js`。皮肤为暖肤色 `MeshPhysicalMaterial` + 自然半透明肉粉指甲（去粉笔死白）+ 皱纹 + 透光；袖子为细密户外棉麻平织哑光布纹与袖口收边压线。
- **照片皮肤的鱼（第十轮起；现在 15 种全部是照片皮肤；抠图选项另有 `anal` 腹线桥接、`nogreen` 去水草、`snout` 长吻、`desat` 降饱和、`rawbot` 腹线用实际轮廓）**：`tools/fish_photo.py` 从 `..\fishing_game_assets_raw\fish_photos\` 的真鱼侧面照片 / 图鉴画抠图、量出不含鳍的鱼身上下缘，打包成 `assets/fishphoto.js`（RGBA webp，A = 鳍遮罩；来源许可见每条 `src`）。`F3.init` 载入，`F3.make` 对有照片的鱼种走 `makePhoto`：按轮廓放样、照片侧面投影、背/腹按量出的颜色过渡（`patchPhoto`），鳍是中剖面整图面片。鳍面按是否在水面之上动态切换 `renderOrder`（空中/网中为 `2` 晚于水面 `-1`，防止湖水盖住鱼尾发虚；沉入水下为 `-2`），并在 `patchPhoto` 中做鳍条扎实透明层次与去白边处理。`F3.noPhoto = true` 切回程序画法。网兜碰撞用 `F3.caps.st` 与着色器完全一致的凹弧/行波公式推开网衣；放生游走（`FB.swim > 0`）时 `F3.update` 按 `xAx × up` 让鱼背朝上迅速翻正，并随转弯压坡疾游下潜。
- **立体鱼 `fish3.js`**（第八轮重做；第九轮对照实拍照片加细节：头部从吻端逐渐变宽、鳃盖后缘弧线 + 前鳃盖线 + 口裂（`uMouth`）、鳃盖区无鳞、鳞缘暗纹按 `scEdge` 加强、有细斑点的鱼底色少模糊并在背上补斑点、整体略偏暖）：`F3.make(sp, 体长米)` 按 `FG.fish.geom` 的轮廓放样鱼身（截面 `secZ`：体侧较平、腹部饱满；宽高比默认 `1 − 1.75·D`，可用 `ap.T` 覆盖；**三角形绕向朝外**——第八轮之前是反的，画的是内壁）。皮肤 `skinTex` 按（体长, 截面角）展开：体侧取模糊彩绘，朝上的面渐变到 `col.back`、朝下到 `col.belly`。背鳍、脂鳍、臀鳍、尾鳍、胸鳍、腹鳍用 `FG.fish.parts / tailOutline`（fish.js 导出）的鳍形做成真实鳍面（`finMesh`，UV 直接取彩绘），胸鳍腹鳍按张开角从体侧斜伸、绕鳍基线扇动；鳗形仍用中剖面鳍膜。鳞片在着色器里程序生成、按像素大小淡化防闪烁；鳃盖线、立体眼（贴在体表）；清漆湿亮，天光反射 envMapIntensity 0.4（太强会染成蓝灰）。`F3.update` 按 `rig.fishB` 的嘴/尾位置摆鱼：水面时按翻滚角侧翻；网兜里侧躺、U 形弯曲；空中侧面朝相机、绕线扭转（被手拎着时限制在约 ±30°）。调试：`F3._cache[鱼种id].skin` 是展开的皮肤贴图。杂物用几层贴片叠厚。
- **特效 `fx3.js`**：三层水花粒子池（实心晶莹高光水珠 + 随机旋转双层有机蕾丝白沫 + 细水雾薄纱，静止时跳过缓冲上传）`X.splash(a, z, s, kind)`（白沫按视角压扁、颜色跟天光）；`X.drop(x,y,z,vx,vy,vz,size)` 单颗水珠（鱼身滴水、甩水）；`X.breach` 让一条 3D 鱼跳出水面（结束时调用 `F3.dispose` 释放显存）；雨（随风倾斜）、雪、花瓣/落叶、萤火虫是跟着相机循环的点精灵（按分辨率和 dpr 缩放、走 ACES 色调映射）；闪电折线（`LineSegments` 含主干与分叉）。

### 素材管线（原始素材不在项目里）

- 原始素材在 `..\fishing_game_assets_raw\`（Poly Haven 模型和纹理、Blender 人体基础网格、`hand/hand_rig.glb`、`bake/` 树的烘焙中间文件），都不随游戏发布。
- 下载：`tools/ph_get.py`（模型）、`tools/ph_tex.py`（纹理），走 `curl --noproxy '*'`（代理太慢）。
- 打包：`tools/vendor/`（`npm i` 过的 three / esbuild / gltf-transform / meshoptimizer / sharp，约 67 MB，只给工具用）。`node pack.mjs <in.glb|gltf> <名字> [贴图上限=1024|keep] [减面比例=1] [误差=0.002] [meshopt=high|medium|noquant|none]` → `assets/<名字>.js`（默认开启 meshopt 压缩，`hand` 用 `noquant` 保持原始顶点坐标供皮肤着色器使用）；`node pack_img.mjs <图> <名字> [最大边] [质量] [lossless]` → webp data URL；`inspect.mjs` 看 glb 结构；`entry.js` 是 three 打包入口。
- Blender（`D:\luchenzhou\Blender\blender.exe`）脚本在 `tools/blender/`：`bake_tree.py` + `tree_post.py` 烘树（Cycles，多视角，输出彩色/法线贴图集和锚点 JSON），`rig_hand.py` 给手装骨骼，`decimate.py` 减面（gltf-transform 的减面对有 UV 缝的扫描模型不起作用，用这个）。
- 模型查看页：`tools/dev/view.html?a=名字`、`tools/dev/hand.html`。

### 环境（`env.js`）——渲染和音频的唯一数据源

- 时间：`HOUR_SEC = 15`（一昼夜 6 分钟）；季节 = `(day - 1) % 4`，**每过一天换一季**。
- 天气随机（第十一轮）：每次 `setWeather` 调 `rollVary` 随机 `env.vary {cloud, wind, fog, light, warm}`（雷暴/雨的风力范围收窄，总有风浪）；风向 `env.windDir`（换天气时转一个角度、平时慢漂），给出 `env.windX/windZ`；阵风 `env.gust` 含随机强风 `gustE`。
- 天气：`env.weather` 是离散状态，但它驱动的是连续参数 `env.p = { cloud, rain, fog, wind, snow, storm }`，每帧平滑逼近目标值。**画面和声音都应读 `env.p` 的连续值**，这样天气切换才是渐变的。冬季会自动把雨/雷暴改成雪，其他季节把雪改成多云。
- 光照：`computeSky()` 按时刻关键帧插值并叠加云/雨/雾/闪电，输出 `env.sky`（`top`、`hor`、`light`、`fogCol`、`day`、`night`、`twilight`）。各渲染模块用 `FG.tint(color, sky.light)` 给物体上光照色。另有 `env.sun / env.moon` 位置、`env.wet`（地面湿度）、`env.snowCover`（积雪）、`env.flash / env.bolt`（闪电）。
- 时段 id（`env.periodId()`）：`night / dawn / morning / noon / afternoon / dusk`，鱼种出没倍率按这些 id 写。

### 玩法状态机（`game.js`）

`title → idle → charging（蓄力）→ casting → waiting → bite → fighting → landing → landed → idle`；`waiting` 时点击进入 `retrieve`（空竿收线）；断线/脱钩/拖远走 `fail()` 进入 `recover`。

- 搏鱼/咬钩时 `#hint` 由 `main3.js` 的 `placeHint` 定位到线入水处上方（CSS `#hint.follow`），其他时候在底部。
- 输入统一成 `g.press()` / `g.release()`（鼠标左键与空格都走这里）。`ui.modal` 打开时 `press` 被忽略，`waiting` 的咬钩倒计时也会暂停。
- 搏鱼（第九轮重做，没有固定绿区）：鱼在 `run`（冲：拉力大，按住会断线，松手时渔轮卸力出线，卸力上限 `DRAG = 0.5`）/ `shake`（甩头：要稳住中等张力，松线脱钩计时加倍）/ `rest`（歇：按住收线）间切换（`nextPhase`），体力越高越容易再冲、冲得越久——开头费劲、后面轻松。体力消耗 ∝ 拉力 × 张力；张力 ≥1 持续 0.8 s 断线，≤0.1 累计 2.4 s 脱钩。HUD：张力条（灰→红）、鱼力条 `#fstam`、状态 `#fphase`（`ui.setFight` 收 stamina、phase）。
- `game.update` 不直接画东西，而是算出 `lift / bend / slack / cam.shake` 等平滑量和 `bob`（浮漂）状态，由 `rod.js` 读 `FG.game` 来画鱼竿、鱼线、浮漂和提起的鱼。
- 鱼被拖到的桥头距离 `g.zNear`（缺省 6.4）和提鱼时长 `g.landDur`（缺省 0.9 s）可由渲染模块覆盖：3D 版 rig3 设成 4.6 m / 2.9 s，2D 版不设。
- `g.reelAngle` 是摇把转角：收线和空竿收线时增加；鱼冲刺拉出线时**不倒转**（纺车轮有止逆，靠线杯打滑出线）。

### 鱼种（`fish.js`）——数据驱动

- `SPECIES` 数组就是全部内容：图鉴、选鱼概率、渔获卡片、绘制都从它生成，加鱼种只需加一条。
- 第十一轮起全是湖里真有的常见淡水鱼（第十二轮用户又要求去掉鳗鲡、加鲢鱼鳙鱼：不要形状古怪的鱼），不要加幻想鱼、海鱼；不再用 `glow`。
- `rar`：0–4 为普通→传说，`-1` 为杂物（`junk` 字段为 `'boot' | 'can' | 'weed'`，使用程序化矢量精细绘制）。
- `per / wea / sea` 分别按时段 id、天气 id、季节 id 给出现倍率（缺省为 1，设 0 即不出现）；`pick(dist)` 里稀有鱼随抛竿距离加权、杂物近岸更多。
- 外观：2D 版与杂物走 `fish.js` 程序化绘制（每种鱼的 `ap` 字段描述体型、配色和花纹，身体按尺寸缓存成精灵图，尾鳍每帧单独画）；3D 版的渔获卡片与图鉴优先调用 `FG.fish3.photoSprite(id)` 显示 `assets/fishphoto.js` 的真鱼写真抠图（未解锁显示同源真鱼剪影）。
- `FG.fish.draw(ctx, sp, cx, cy, L, t, sil)`：鱼头朝左、中心 (cx, cy)、全长 L 像素。它分多笔绘制，**不能拿它直接当 `destination-in` 遮罩**（会只剩最后一笔的交集），需要先画到离屏画布再用该画布当遮罩（见 `rod.js` 挂鱼部分）。`bounds(sp, L)` 返回外接框，卡片和图鉴用它居中。
- `roll()` 的 `k`（0–1）是该个体在本种重量区间里的位置，`tierOf(k)` 分出 小 / 中等 / 大 / 巨物 四档（`TIERS`），渔获卡片据此显示标签，巨物有金光；卡片上的鱼按真实体长缩放并配一把卷尺。
- `hint` 是图鉴里未解锁时显示的出没线索，改出没条件时要同步改它。

### 音频（`audio.js`）

没有任何音频文件，全部用 Web Audio 实时合成。`A.init()` 必须在用户手势后调用（开始按钮、canvas 的 pointerdown 与 Space 键都会调）。一次性音效在内部 `S` 对象里（含 `cast / splash / plop / bite / hook / click / snap / catch / junk / fail / ui / thunder / step / netSplash`），通过 `A.play(name, ...)` 播放；环境声层（水声、风、雨、蝉、蟋蟀、鸟、蛙、猫头鹰）在 `A.update` 里按 `env.p`、昼夜、季节每帧调音量；搏鱼时 `A.setTension` 控制鱼线吱呀声。

### 界面与存档（`ui.js` + `index.html` + `css/style.css`）

- HUD、渔获卡片、图鉴、帮助都是叠在 canvas 上的 DOM，`ui.js` 按 `index.html` 里的元素 id 直接取用，改 id 要两边一起改。
- 存档在 `localStorage` 键 `fg_fishing_v1`：`{ count, coins, dex: { [鱼种id]: { n, best } } }`。改存档结构时要兼容旧数据或换键名。

### 旧 2D 版的渲染（只给 `index_2d.html` 用，改 3D 版时不用看）

#### 模块组织

每个 `js/*.js` 是一个 IIFE，往全局命名空间 `window.FG` 上挂一个子对象（`FG.env`、`FG.audio`、`FG.fish`、`FG.sky`、`FG.water`、`FG.shore`、`FG.fx`、`FG.hands3d`、`FG.rod`、`FG.ui`、`FG.game`）。多数模块在**加载时**就解构 `FG` 上的函数或取其他模块的引用（如 `game.js` 顶部的 `const A = FG.audio`），所以 `index_2d.html` 里的 `<script>` 顺序就是依赖顺序：`util → env → scenery → audio → fish → sky → water → shore → fx → hands3d → rod → ui → game → main`。新增文件要按依赖插到正确位置。

模块间松耦合用 `util.js` 里的事件总线 `FG.on / FG.emit`，目前只有三个事件：`weather`、`newday`、`thunder`（env 发出，ui 弹提示、audio 播雷声）。

#### 伪 3D 坐标系（`util.js` 的 `FG.cam`）

没有真正的 3D。水面上的点用 **(a 水平方位角弧度, z 离岸距离米)** 表示：
- `cam.project(a, z)` → 屏幕 `{x, y, s}`；`cam.ax(a)` 只算 x；`cam.zAt(y)` 由屏幕 y 反推水面距离。
- `cam.hor` 是地平线屏幕 y，`cam.f = H * 0.95` 是焦距；`cam.yaw/pitch` 每帧向 `tyaw/tpitch`（鼠标位置决定）平滑逼近。另有 `cam.look/lookT`：玩法带来的额外抬眼（目前只有抛竿时视线跟着浮漂），`main.js` 把 `pitch + look` 限制在 ±0.11，因为全景贴图只预留了这么多俯仰。
- 远景（山脊、云、星星）只用方位角 `a`，按 `(a - yaw) * f` 平移。
- 玩法中的关键距离：抛竿落点 `z` 7–40 m（`game.js` 的 `cast`），方位角限制在 ±0.5；收到 3.4 m 上岸，被拖到 `failDist`（至少 46 m，远抛时为落点 + 16 m）外失败。
- 3D 版抛竿落点 6–40 m（第十四轮从 7 m 改；从人站的位置算，桥头在 3.4 m）。看渔获（`landed`）时鼠标视角范围放大、身体朝向锁住（rig3 `RG.byLock`），可以转头从不同角度看鱼。
- 抛竿飞行是真实弹道：`game.js` 的 `ballistic()` 带重力和二次空气阻力，阻力系数 `k = K0 + K1·x` 随飞出距离变大（模拟拖出去的鱼线越来越长），`K0 = 0.004, K1 = 0.0002`（按 8 g 钓组估算），出手高 `REL_H` = 3.2 m、出手角随距离 -8°→16°（近抛往前下方"打"出去），用二分法反求出手速度，结果存在 `bob.traj`（`pts` 为 [水平距离, 高度] 序列，`T` 为飞行时间）。实测：7 m 约 0.73 s；25 m 约 1.1 s；40 m 约 25 m/s、顶点 5.5 m、1.8 s（用户嫌原来 2.9 s 飞太久，改过一轮）。`rod.js` 按它插值画浮漂并加运动残影。
- 头部横移视差：`cam.px`（米）是头的横向偏移，`main.js` 每帧让它慢慢跟随 `yaw·0.12` 加呼吸晃动。`cam.ax(a, z)`、`cam.project`、`rod.js` 的 `proj/unproj` 都按 `-px·f/z` 平移，所以近处（栈桥、竿）比远处错动大；全景条在 `L.z` 设了距离时也按它平移（栈桥 3.2、岸 25，天空层各自设）。新画的有距离的东西要传 z 给 `cam.ax`。
- `rod.js` 的 `pxm(z)` 给出距离 z 处 1 米对应的像素数，浮漂、水花、鱼线、挂起的鱼都按它和真实尺寸缩放（挂鱼像素 ≈ 体长米 × f / 1.4）。

#### 每帧流程（`main.js`）

`env.update` → 相机平滑 → `scene.update`（后台分帧重建景物）→ `game.update` → `audio.update` → 按从远到近绘制：`sky.draw` → `water.draw`（内部先把 `sky.reflect`、`shore.reflect`、`shore.reflectLamp` 画进半分辨率倒影画布，逐行做波浪错位，再按菲涅尔系数叠到水面）→ `shore.drawBanks` → `fx.drawMid` → `shore.drawDock` → `rod.draw`（标题画面不画）→ `fx.drawFront`。HUD 文本每 0.25 秒 `ui.tick()` 刷新一次。

#### 预渲染景物（`scenery.js` + `util.js` 的 `FG.Lit`）

- 远山、林带、云、湖岸、树、芦苇、栈桥、波纹贴图等**静态景物不逐帧画**，而是由各模块用 `FG.scene.register(name, function* 生成器, seasonal)` 注册构建器，按「屏幕尺寸 + 季节」预渲染成离屏画布（结果在 `FG.scene.assets[name]`，各阶段耗时在 `FG.scene.buildMs`）。生成器里 `yield` 让出时间：开局 `buildAll` 一次建完（1280×720 约 0.75 秒，树最慢），之后换季或改窗口大小时在后台每帧最多 6 毫秒分帧重建，建好后整体替换，`seasonal=false` 的只随尺寸重建。
- `FG.Lit` 是「可重新打光的贴图」：保存固有色，`draw` 时按 `env.sky.light` 上光并按距离罩雾色（`relight` 的 haze 可以是一个数，也可以是按画布 y 变化的渐变节点数组），光照变化时最多每 0.12 秒重算一次。新加静态景物优先走这条路，而不是每帧 `FG.tint`。`new FG.Lit(src, soft)` 的 `soft=true` 用于边缘模糊过的贴图：上光时先用 `FG.opaqueCopy` 做一张不透明颜色副本再乘，避免半透明边缘发白。
- 景深：`S.dofPx(sp, z)` = `S.DOF.A·f·|1/z − 1/F|`（`A = 0.022`，对焦 20 m），小于 0.4 像素不模糊、最多 7 像素；树、芦苇、睡莲、栈桥、远山（far1/far2/mid）、远岸房屋层在**构建时**按各自距离模糊（栈桥 z=3 最糊，1080p 约 6 px；远山约 1 px）。晴天空气透视 beta 为 1/6000。
- 远景用 `S.pano / S.drawPano` 画成横向可平移的全景条，`drawPano` 支持绕某个屏幕 y 镜像，用于倒影。
- `util.js` 另有 `noise2 / fbm2`（二维噪声）和 `rng(seed)`（可复现随机数），程序化纹理都用它们，保证每次构建结果一致。

#### 手、竿柄与渔轮的 3D 渲染（`hands3d.js`）

- 用 WebGL2 片元着色器做距离场光线步进：每帧在 JS 里按姿态搭出一组「圆角锥 / 平头锥台」元素（端点 + 半径 + 材质 + 融合半径，最多 96 个，分成最多 6 组带包围球），着色器求交、算法线、软阴影、环境光遮蔽，材质有皮肤（带透光偏红）、指甲、袖子、EVA、金属、枪灰机身、线杯、碳素、金圈、黑塑料；最后 ACES 色调映射。
- 相机坐标：x 右、y 下、z 前（米），主点在屏幕中心、焦距 `cam.f`。`build(o)` 把 2D 的握点 `o.G`（屏幕，深度 0.43 m）和竿尖 `o.T` 反投影，求出竿轴 `eu`（竿长 2.1 m）、右 `es`、上 `en`，再绕竿轴翻 `rigRoll`（-0.45，让渔轮偏向左下、露出摇把一侧）。`R.at(u, s, n)` 是竿坐标系里的点。
- 手是骨架模型：`HAND` 存成年男性手的指根位置、指节长度和半径（手局部坐标 x 朝指尖、y 朝拇指侧、z 朝手背），`fingerPts` 按三个屈曲角逐节旋转，`buildHand(side, W, xh, zh, pose, arm)` 搭出整只手加前臂袖子。`gripSolve` 自动求三个屈曲角让指腹贴住圆柱（穿进去重罚、离开轻罚）：右手四指握竿柄圆柱，拇指朝 `aim` 点伸向竿顶；左手四指用固定卷曲角，拇指贴摇把手柄。`o.pose` 可覆盖 `psi / tilt / u0 / lift / taim / lidx / lf2` 调姿势，`H3.lastR / lastL` 返回求出的角度（原先给项目外的调试页 `shot/h3test/t.html` 用，该目录已不存在）。
- 渔轮挂在竿下方（`n = -0.066`），线杯朝竿尖；摇把在左侧（`-es`），在 (eu, en) 平面里按 `g.reelAngle` 转；手柄方向不变，所以左手主要跟着手柄平移、手腕微微屈伸。右手握在轮座上，轮脚夹在中指和无名指之间。
- `build` 返回 `F`（2D 竿身接上的屏幕点）和 `spool`（鱼线起点），`rod.js` 用它们接 2D 的竿身和鱼线。
- 性能（它是全游戏最重的部分，核显上曾只有 12–16 帧）：
  - 着色器 `FSsrc(MODE)` 有三种模式：0 单遍，1 低分辨率预通道（约 0.34×，往 RGBA16F 纹理写 `t / 阴影 / AO / alpha`），2 全分辨率精修（从邻域最小 t 起步只走 32 步，阴影和 AO 双线性读预通道）。有 `EXT_color_buffer_float` 时走两遍（`H3.twoPass`）。
  - `map()` 三级剔除：组包围球 → 每 4 个元素一簇的包围球（`uK`）→ 单元素（`bi > dg + 融合半径` 时跳过，对 smin 精确）。
  - 每个元素按细分小球投影出屏幕框写进模板缓冲，只有被盖到的像素才步进；近镜头（z 很小）的前臂用 AABB 8 角裁剪投影。
  - `H3.autoQ` 按帧率 EMA 调 `H3.quality`（0.25–1，分辨率 ∝ √quality），目标约 57 帧以上。
  - 调试：`H3.gpuTime = true` 后 `H3.gpuMs` 给出两遍各自的 GPU 毫秒，`H3.dims` 是两遍的像素尺寸，`H3.fps` 是帧率 EMA。
  - Iris Xe、1080p 实测约 50–56 帧（关掉手为稳定 60 帧）。
- `H3.ok` 为 false（不支持 WebGL2 或着色器编译失败）时 `rod.js` 走原来的 2D 贴图画法（`buildRig` / `buildLeft`），可在控制台 `FG.hands3d.ok=false` 强制查看。
- 调试：`build` 支持 `noHands`；`H3.orbit(P0, yaw, pitch, dist)` 把整个场景绕握点转到任意视角（单独测试页用，游戏里不调用）。

#### 手与鱼竿的 2D 退路（`rod.js`）

- 右手、竿柄、纺车轮是一张预渲染贴图（`buildRig`），左手是另外两张（`buildLeft`：A 层手背和握拳四指画在摇把手柄下面，B 层拇指压在手柄上面）。都用毫米坐标绘制，`ks = f / 430` 像素/毫米，屏幕尺寸或 dpr 变化时重建。右手坐标 u 沿竿、v 指向竿右侧；左手以手柄中心为原点，内部用 (a 沿手指, b 朝拇指侧)。`limb / limbPath / nail / creases / tube` 是画肢体和竿件的工具，`LU` 是光照方向（`buildLeft` 里临时换成左手坐标下的值）。
- 贴图上光统一走 `litMul`（先垫黑底、乘环境光、再按原透明度裁回）；直接在透明画布上 multiply 会让半透明边缘发白。
- 摇把臂、手柄、左手和左臂袖子按 `g.reelAngle` 实时绘制，袖子从手腕连到画面外的肘部。左手在 `charging / casting` 时移出画面（`left.vis`）。
- 挂在线上的鱼（`drawHungFish`）：先把上光后的鱼画进离屏画布并加湿亮高光，再按 2–3 像素宽的竖条整数对齐地错开（甩尾、近大远小），最后整体旋转挂到线上；竖条不重叠也不留缝，所以半透明鳍不会出现接缝线。转身时每一条按**椭圆截面**算投影宽度 `hypot(体高·cos, 体厚·sin)`（体厚取 `ap.T`，鳗形 0.85）：侧面压窄，空出来的部分用从边缘行拉伸出的背（或腹）色带填上（取样时跳过轮廓边，且画在侧面之后盖住接缝），再叠圆柱明暗：`sectionStrips(tw, spec)` 按真实椭圆截面（体厚比分 8 档）逐行求朝镜头面的法线，生成暗部（漫反射 + 轮廓转暗 + 背脊线）和高光两条查找条，逐列拉伸到该列投影宽度上（每档存 3 像素宽、取中间列，否则双线性会混出梳状细纹）。所以转到接近正背面时仍是有厚度的圆鱼而不是一张纸。每列轮廓用 `hungProfile()` 缓存。调试：控制台 `FG.dbgTw = 角度弧度` 固定转身角，`null` 恢复。杂物不走这条路。
