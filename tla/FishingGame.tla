---------------------------- MODULE FishingGame ----------------------------
(*
 * 静水垂钓 (Still Water Fishing 3D) — 全系统隐式状态机 TLA+ 形式化验证模型
 *
 * 作者: Leslie Lamport TLA+ 形式化规约风格
 * 覆盖 6 个跨模块耦合状态机:
 *   SM-1 核心垂钓状态机      (js/game.js:  gameState, busy, down, bobOut, landDur)
 *   SM-2 乌篷船与航行状态机  (js3d/boat3.js: onBoard, traveling, freeRow, boatPhase, hasDest)
 *   SM-3 抄网与放鱼状态机    (js3d/rig3.js:  netState)
 *   SM-4 UI 弹窗与输入路由   (js/ui.js:      modal)
 *   SM-5 季节与天气状态机    (js/env.js:     season, weather)
 *   SM-6 渔市交易与支付状态机 (js/shop.js:    orderState, coins, jade, baitQty, activeBait, ownedSkins, paidOrderIds)
 *
 * 模型检验目标:
 *   1. 穷举全部可达状态，证明零安全不变式违例 (Safety Invariants)
 *   2. 证明无隐式死锁 / 软锁 (No Deadlock / No 999s landDur Softlock)
 *   3. 证明所有活跃度属性成立 (Liveness: 任何垂钓/航行/支付流程终能回到可玩态)
 *)

EXTENDS Integers, Sequences, FiniteSets, TLC

CONSTANTS
  MaxCoins,      \* 货币模型上界（保持状态空间有限且完备）
  MaxJade,       \* 玉璧模型上界
  MaxBait,       \* 付费鱼饵库存上界
  MaxOrders      \* 订单号集合上界（验证幂等防重复发奖）

VARIABLES
  \* --- SM-1: Core Fishing ---
  gameState,     \* {"title","idle","charging","casting","waiting","retrieve","bite","fighting","landing","landed"}
  busy,          \* BOOLEAN: 共享互斥锁（船行/登船/离船/放鱼期间阻止抛竿）
  down,          \* BOOLEAN: 玩家当前是否按住抛竿/收线键
  bobOut,        \* BOOLEAN: 浮漂是否在水面
  landDur,       \* {"normal","net999"}: 起鱼动画时长（修复前 net 强行中断会残留 net999 导致永久软锁！）

  \* --- SM-2: Boat & Navigation ---
  onBoard,       \* BOOLEAN: 是否在乌篷船上
  traveling,     \* BOOLEAN: 是否在自动航行/登船/离船过渡动画中
  freeRow,       \* BOOLEAN: 是否在自由手划漫游模式
  boatPhase,     \* {"idle","boarding","rowing","free","disembarking"}
  hasDest,       \* BOOLEAN: 自动巡航是否携带目标钓点 V.dest

  \* --- SM-3: Landing Net ---
  netState,      \* {"off","approach","captured","releasing"}

  \* --- SM-4: UI Modal ---
  modal,         \* {"none","spots","dex","help","shop","checkout"}

  \* --- SM-5: Season & Weather ---
  season,        \* {"spring","summer","autumn","winter"}
  weather,       \* {"clear","cloudy","rain","storm","fog","snow"}

  \* --- SM-6: Shop & Payment Transaction ---
  orderState,    \* {"idle","checkout","verifying","fulfilled","failed","cancelled"}
  orderSeq,      \* 0..MaxOrders: 当前单调递增订单流水号
  fulfilledIds,  \* SUBSET (1..MaxOrders): 已入账订单集合（验证幂等性）
  coins,         \* 0..MaxCoins
  jade,          \* 0..MaxJade
  baitQty,       \* 0..MaxBait: 当前精选付费鱼饵余量
  activeBait,    \* {"worm","premium"}: 当前装备鱼饵（worm 永久免费）
  ownedSkin      \* BOOLEAN: 是否已解锁付费船/具外观

vars == <<
  gameState, busy, down, bobOut, landDur,
  onBoard, traveling, freeRow, boatPhase, hasDest,
  netState, modal, season, weather,
  orderState, orderSeq, fulfilledIds, coins, jade, baitQty, activeBait, ownedSkin
>>

-----------------------------------------------------------------------------
(* 辅助谓词 *)

FishingActive == gameState \in {"charging", "casting", "bite", "fighting", "landing", "landed"}
BoatInTransit == traveling \/ freeRow \/ boatPhase # "idle"
ValidWeatherFor(s, w) ==
  IF s = "winter"
  THEN w \in {"clear", "cloudy", "fog", "snow"}
  ELSE w \in {"clear", "cloudy", "rain", "storm", "fog"}

SanitizeWeather(s, w) ==
  IF s = "winter" /\ w \in {"rain", "storm"} THEN "snow"
  ELSE IF s # "winter" /\ w = "snow" THEN "cloudy"
  ELSE w

-----------------------------------------------------------------------------
(* 初始状态 *)

Init ==
  /\ gameState    = "title"
  /\ busy         = FALSE
  /\ down         = FALSE
  /\ bobOut       = FALSE
  /\ landDur      = "normal"
  /\ onBoard      = FALSE
  /\ traveling    = FALSE
  /\ freeRow      = FALSE
  /\ boatPhase    = "idle"
  /\ hasDest      = FALSE
  /\ netState     = "off"
  /\ modal        = "none"
  /\ season       = "spring"
  /\ weather      = "clear"
  /\ orderState   = "idle"
  /\ orderSeq     = 0
  /\ fulfilledIds = {}
  /\ coins        = 2
  /\ jade         = 0
  /\ baitQty      = 0
  /\ activeBait   = "worm"
  /\ ownedSkin    = FALSE

-----------------------------------------------------------------------------
(* SM-1: 核心垂钓动作（加固后） *)

StartGame ==
  /\ gameState = "title"
  /\ modal = "none"
  /\ gameState' = "idle"
  /\ UNCHANGED <<busy, down, bobOut, landDur, onBoard, traveling, freeRow, boatPhase, hasDest,
                 netState, modal, season, weather, orderState, orderSeq, fulfilledIds, coins, jade, baitQty, activeBait, ownedSkin>>

\* 玩家按下抛竿/收线/提竿（受 modal / busy / boat / title 严格保护）
PressCharge ==
  /\ gameState = "idle"
  /\ modal = "none"
  /\ ~busy
  /\ ~BoatInTransit
  /\ netState = "off"
  /\ gameState' = "charging"
  /\ down' = TRUE
  /\ UNCHANGED <<busy, bobOut, landDur, onBoard, traveling, freeRow, boatPhase, hasDest,
                 netState, modal, season, weather, orderState, orderSeq, fulfilledIds, coins, jade, baitQty, activeBait, ownedSkin>>

\* 松开抛竿（必须 modal = "none" 且处于 charging；消耗 1 份付费鱼饵，耗尽自动回退红虫）
ReleaseCast ==
  /\ gameState = "charging"
  /\ down
  /\ modal = "none"
  /\ ~busy
  /\ ~BoatInTransit
  /\ gameState' = "casting"
  /\ down' = FALSE
  /\ IF activeBait = "premium" /\ baitQty > 0
     THEN /\ baitQty' = baitQty - 1
          /\ activeBait' = IF baitQty - 1 = 0 THEN "worm" ELSE "premium"
     ELSE /\ baitQty' = baitQty
          /\ activeBait' = "worm"
  /\ UNCHANGED <<busy, bobOut, landDur, onBoard, traveling, freeRow, boatPhase, hasDest,
                 netState, modal, season, weather, orderState, orderSeq, fulfilledIds, coins, jade, ownedSkin>>

CastSplash ==
  /\ gameState = "casting"
  /\ gameState' = "waiting"
  /\ bobOut' = TRUE
  /\ UNCHANGED <<busy, down, landDur, onBoard, traveling, freeRow, boatPhase, hasDest,
                 netState, modal, season, weather, orderState, orderSeq, fulfilledIds, coins, jade, baitQty, activeBait, ownedSkin>>

StartRetrieve ==
  /\ gameState = "waiting"
  /\ modal = "none"
  /\ ~busy
  /\ gameState' = "retrieve"
  /\ down' = TRUE
  /\ UNCHANGED <<busy, bobOut, landDur, onBoard, traveling, freeRow, boatPhase, hasDest,
                 netState, modal, season, weather, orderState, orderSeq, fulfilledIds, coins, jade, baitQty, activeBait, ownedSkin>>

FinishRetrieve ==
  /\ gameState = "retrieve"
  /\ gameState' = "idle"
  /\ bobOut' = FALSE
  /\ down' = FALSE
  /\ UNCHANGED <<busy, landDur, onBoard, traveling, freeRow, boatPhase, hasDest,
                 netState, modal, season, weather, orderState, orderSeq, fulfilledIds, coins, jade, baitQty, activeBait, ownedSkin>>

FishBite ==
  /\ gameState = "waiting"
  /\ bobOut
  /\ modal = "none"
  /\ gameState' = "bite"
  /\ UNCHANGED <<busy, down, bobOut, landDur, onBoard, traveling, freeRow, boatPhase, hasDest,
                 netState, modal, season, weather, orderState, orderSeq, fulfilledIds, coins, jade, baitQty, activeBait, ownedSkin>>

BiteMiss ==
  /\ gameState = "bite"
  /\ gameState' = "waiting"
  /\ UNCHANGED <<busy, down, bobOut, landDur, onBoard, traveling, freeRow, boatPhase, hasDest,
                 netState, modal, season, weather, orderState, orderSeq, fulfilledIds, coins, jade, baitQty, activeBait, ownedSkin>>

\* 提竿刺鱼（修复 VULN-08：移动端轻点刺鱼不再同帧清空 down）
HookFish ==
  /\ gameState = "bite"
  /\ modal = "none"
  /\ gameState' = "fighting"
  /\ down' = TRUE
  /\ UNCHANGED <<busy, bobOut, landDur, onBoard, traveling, freeRow, boatPhase, hasDest,
                 netState, modal, season, weather, orderState, orderSeq, fulfilledIds, coins, jade, baitQty, activeBait, ownedSkin>>

FightReleaseToggle ==
  /\ gameState = "fighting"
  /\ modal = "none"
  /\ down' = ~down
  /\ UNCHANGED <<gameState, busy, bobOut, landDur, onBoard, traveling, freeRow, boatPhase, hasDest,
                 netState, modal, season, weather, orderState, orderSeq, fulfilledIds, coins, jade, baitQty, activeBait, ownedSkin>>

FightLose ==
  /\ gameState = "fighting"
  /\ gameState' = "idle"
  /\ bobOut' = FALSE
  /\ down' = FALSE
  /\ UNCHANGED <<busy, landDur, onBoard, traveling, freeRow, boatPhase, hasDest,
                 netState, modal, season, weather, orderState, orderSeq, fulfilledIds, coins, jade, baitQty, activeBait, ownedSkin>>

\* 起鱼：分轻鱼（徒手拎线，landDur=normal）与重鱼（启用抄网，landDur=net999 且 netState=approach）
FightWinLight ==
  /\ gameState = "fighting"
  /\ gameState' = "landing"
  /\ bobOut' = FALSE
  /\ down' = FALSE
  /\ landDur' = "normal"
  /\ netState' = "off"
  /\ UNCHANGED <<busy, onBoard, traveling, freeRow, boatPhase, hasDest,
                 modal, season, weather, orderState, orderSeq, fulfilledIds, coins, jade, baitQty, activeBait, ownedSkin>>

FightWinHeavy ==
  /\ gameState = "fighting"
  /\ gameState' = "landing"
  /\ bobOut' = FALSE
  /\ down' = FALSE
  /\ landDur' = "net999"
  /\ netState' = "approach"
  /\ UNCHANGED <<busy, onBoard, traveling, freeRow, boatPhase, hasDest,
                 modal, season, weather, orderState, orderSeq, fulfilledIds, coins, jade, baitQty, activeBait, ownedSkin>>

\* 轻鱼起鱼完成（需要 landDur = "normal" 才不会软锁！）
LandingCompleteLight ==
  /\ gameState = "landing"
  /\ netState = "off"
  /\ landDur = "normal"
  /\ gameState' = "landed"
  /\ coins' = IF coins < MaxCoins THEN coins + 1 ELSE coins
  /\ UNCHANGED <<busy, down, bobOut, landDur, onBoard, traveling, freeRow, boatPhase, hasDest,
                 netState, modal, season, weather, orderState, orderSeq, fulfilledIds, jade, baitQty, activeBait, ownedSkin>>

\* 重鱼入网并端网展示完成
NetCaptureAndLand ==
  /\ gameState = "landing"
  /\ netState = "approach"
  /\ netState' = "captured"
  /\ gameState' = "landed"
  /\ coins' = IF coins < MaxCoins THEN coins + 1 ELSE coins
  /\ UNCHANGED <<busy, down, bobOut, landDur, onBoard, traveling, freeRow, boatPhase, hasDest,
                 modal, season, weather, orderState, orderSeq, fulfilledIds, jade, baitQty, activeBait, ownedSkin>>

\* 点击渔获卡片继续（修复 VULN-04：若抄网持鱼，立即同步设 busy=TRUE 与 netState="releasing"，消除 1 帧竞态窗口！）
DismissCard ==
  /\ gameState = "landed"
  /\ modal = "none"
  /\ gameState' = "idle"
  /\ IF netState = "captured"
     THEN /\ netState' = "releasing"
          /\ busy' = TRUE
     ELSE /\ netState' = "off"
          /\ busy' = FALSE
          /\ landDur' = "normal"
  /\ IF netState = "captured" THEN UNCHANGED landDur ELSE TRUE
  /\ UNCHANGED <<down, bobOut, onBoard, traveling, freeRow, boatPhase, hasDest,
                 modal, season, weather, orderState, orderSeq, fulfilledIds, coins, jade, baitQty, activeBait, ownedSkin>>

\* 抄网放鱼完成（netEnd 原子重置 netState, busy, landDur）
NetReleaseDone ==
  /\ netState = "releasing"
  /\ netState' = "off"
  /\ busy' = FALSE
  /\ landDur' = "normal"
  /\ UNCHANGED <<gameState, down, bobOut, onBoard, traveling, freeRow, boatPhase, hasDest,
                 modal, season, weather, orderState, orderSeq, fulfilledIds, coins, jade, baitQty, activeBait, ownedSkin>>

-----------------------------------------------------------------------------
(* SM-2: 乌篷船与航行动作（加固后：全受 title / modal / busy / net / fishing 门控） *)

\* 栈桥 -> 登船进入自由划船 (KeyE)
ToggleFreeRowFromPier ==
  /\ gameState \in {"idle", "waiting"}
  /\ modal = "none"
  /\ ~busy
  /\ netState = "off"
  /\ ~onBoard /\ ~traveling /\ ~freeRow /\ boatPhase = "idle"
  /\ gameState' = "idle"
  /\ bobOut' = FALSE
  /\ down' = FALSE
  /\ traveling' = TRUE
  /\ freeRow' = TRUE
  /\ boatPhase' = "boarding"
  /\ hasDest' = FALSE
  /\ busy' = TRUE
  /\ UNCHANGED <<landDur, onBoard, netState, modal, season, weather,
                 orderState, orderSeq, fulfilledIds, coins, jade, baitQty, activeBait, ownedSkin>>

\* 登船动画结束：有目标进 rowing，无目标进 free
BoardingComplete ==
  /\ traveling /\ boatPhase = "boarding"
  /\ onBoard' = TRUE
  /\ IF freeRow /\ ~hasDest
     THEN /\ traveling' = FALSE
          /\ boatPhase' = "free"
     ELSE /\ traveling' = TRUE
          /\ boatPhase' = "rowing"
  /\ UNCHANGED <<gameState, busy, down, bobOut, landDur, freeRow, hasDest,
                 netState, modal, season, weather, orderState, orderSeq, fulfilledIds, coins, jade, baitQty, activeBait, ownedSkin>>

\* 自动巡航途中按 E / WASD 接管手划（加固 VULN-07：必须 modal = "none"！）
TakeoverCruiseToFree ==
  /\ modal = "none"
  /\ traveling /\ boatPhase = "rowing"
  /\ traveling' = FALSE
  /\ freeRow' = TRUE
  /\ boatPhase' = "free"
  /\ hasDest' = FALSE
  /\ busy' = TRUE
  /\ UNCHANGED <<gameState, down, bobOut, landDur, onBoard,
                 netState, modal, season, weather, orderState, orderSeq, fulfilledIds, coins, jade, baitQty, activeBait, ownedSkin>>

\* 船上自由划船 -> 原地停桨钓鱼 (KeyE)
StopFreeRowToFish ==
  /\ modal = "none"
  /\ onBoard /\ ~traveling /\ freeRow /\ boatPhase = "free"
  /\ freeRow' = FALSE
  /\ boatPhase' = "idle"
  /\ busy' = FALSE
  /\ UNCHANGED <<gameState, down, bobOut, landDur, onBoard, traveling, hasDest,
                 netState, modal, season, weather, orderState, orderSeq, fulfilledIds, coins, jade, baitQty, activeBait, ownedSkin>>

\* 船上钓鱼 -> 起桨自由划船 (KeyE)
StartFreeRowOnBoat ==
  /\ gameState \in {"idle", "waiting"}
  /\ modal = "none"
  /\ ~busy
  /\ netState = "off"
  /\ onBoard /\ ~traveling /\ ~freeRow /\ boatPhase = "idle"
  /\ gameState' = "idle"
  /\ bobOut' = FALSE
  /\ down' = FALSE
  /\ freeRow' = TRUE
  /\ boatPhase' = "free"
  /\ busy' = TRUE
  /\ UNCHANGED <<landDur, onBoard, traveling, hasDest,
                 netState, modal, season, weather, orderState, orderSeq, fulfilledIds, coins, jade, baitQty, activeBait, ownedSkin>>

\* 航图选点自动巡航（关闭航图弹窗后启动，受 busy / netState / FishingActive 严格保护）
GoToLakeSpot ==
  /\ modal = "spots"
  /\ gameState \in {"idle", "waiting"}
  /\ ~busy \/ freeRow        \* 允许在自由划船时打开航图选点自动巡航，但绝不允许放鱼/过渡态打断
  /\ netState = "off"
  /\ ~traveling
  /\ gameState' = "idle"
  /\ bobOut' = FALSE
  /\ down' = FALSE
  /\ modal' = "none"
  /\ traveling' = TRUE
  /\ freeRow' = FALSE
  /\ hasDest' = TRUE
  /\ busy' = TRUE
  /\ IF ~onBoard
     THEN /\ boatPhase' = "boarding"
          /\ onBoard' = FALSE
     ELSE /\ boatPhase' = "rowing"
          /\ onBoard' = TRUE
  /\ UNCHANGED <<landDur, netState, season, weather,
                 orderState, orderSeq, fulfilledIds, coins, jade, baitQty, activeBait, ownedSkin>>

\* 自动巡航抵达湖心钓点或老栈桥（或点击“立即抵达” skip）
CruiseArriveLake ==
  /\ traveling /\ boatPhase = "rowing" /\ hasDest
  /\ traveling' = FALSE
  /\ freeRow' = FALSE
  /\ boatPhase' = "idle"
  /\ hasDest' = FALSE
  /\ busy' = FALSE
  /\ onBoard' = TRUE
  /\ UNCHANGED <<gameState, down, bobOut, landDur,
                 netState, modal, season, weather, orderState, orderSeq, fulfilledIds, coins, jade, baitQty, activeBait, ownedSkin>>

CruiseStartDisembark ==
  /\ traveling /\ boatPhase = "rowing" /\ hasDest
  /\ boatPhase' = "disembarking"
  /\ UNCHANGED <<gameState, busy, down, bobOut, landDur, onBoard, traveling, freeRow, hasDest,
                 netState, modal, season, weather, orderState, orderSeq, fulfilledIds, coins, jade, baitQty, activeBait, ownedSkin>>

\* 一键靠岸下船 (KeyF / 靠岸按钮，修复 VULN-03：严格门控 modal/traveling/fishing/netState！)
DockAtPier ==
  /\ modal = "none"
  /\ onBoard /\ ~traveling
  /\ netState = "off"
  /\ (freeRow \/ (gameState \in {"idle", "waiting"} /\ ~busy))
  /\ gameState' = "idle"
  /\ bobOut' = FALSE
  /\ down' = FALSE
  /\ freeRow' = FALSE
  /\ traveling' = TRUE
  /\ boatPhase' = "disembarking"
  /\ hasDest' = TRUE
  /\ busy' = TRUE
  /\ UNCHANGED <<landDur, onBoard, netState, modal, season, weather,
                 orderState, orderSeq, fulfilledIds, coins, jade, baitQty, activeBait, ownedSkin>>

DisembarkComplete ==
  /\ traveling /\ boatPhase = "disembarking"
  /\ onBoard' = FALSE
  /\ traveling' = FALSE
  /\ freeRow' = FALSE
  /\ boatPhase' = "idle"
  /\ hasDest' = FALSE
  /\ busy' = FALSE
  /\ UNCHANGED <<gameState, down, bobOut, landDur,
                 netState, modal, season, weather, orderState, orderSeq, fulfilledIds, coins, jade, baitQty, activeBait, ownedSkin>>

-----------------------------------------------------------------------------
(* SM-4: UI 弹窗路由（修复 VULN-01, VULN-02, VULN-05, VULN-06, VULN-10） *)

\* 打开任意非支付弹窗：仅允许在安全可中断态 {idle, charging, waiting} 打开；
\* 禁止在 title / casting / bite / fighting / landing / landed 打开（消除异步起鱼撞弹窗 & 搏鱼背后断线）；
\* 若正在 charging 则原子取消蓄力！
OpenModal(m) ==
  /\ m \in {"spots", "dex", "help", "shop"}
  /\ gameState \in {"idle", "charging", "waiting"}
  /\ modal = "none"
  /\ orderState = "idle"
  /\ modal' = m
  /\ IF gameState = "charging"
     THEN /\ gameState' = "idle"
          /\ down' = FALSE
     ELSE /\ gameState' = gameState
          /\ down' = FALSE
  /\ UNCHANGED <<busy, bobOut, landDur, onBoard, traveling, freeRow, boatPhase, hasDest,
                 netState, season, weather, orderState, orderSeq, fulfilledIds, coins, jade, baitQty, activeBait, ownedSkin>>

CloseModal ==
  /\ modal \in {"spots", "dex", "help", "shop"}
  /\ orderState = "idle"
  /\ modal' = "none"
  /\ UNCHANGED <<gameState, busy, down, bobOut, landDur, onBoard, traveling, freeRow, boatPhase, hasDest,
                 netState, season, weather, orderState, orderSeq, fulfilledIds, coins, jade, baitQty, activeBait, ownedSkin>>

-----------------------------------------------------------------------------
(* SM-5: 季节与天气状态机（修复 VULN-09：换季或设天气原子校验合法性） *)

AdvanceDay ==
  /\ LET nextS == CASE season = "spring" -> "summer"
                    [] season = "summer" -> "autumn"
                    [] season = "autumn" -> "winter"
                    [] OTHER             -> "spring"
     IN /\ season' = nextS
        /\ weather' = SanitizeWeather(nextS, weather)
  /\ UNCHANGED <<gameState, busy, down, bobOut, landDur, onBoard, traveling, freeRow, boatPhase, hasDest,
                 netState, modal, orderState, orderSeq, fulfilledIds, coins, jade, baitQty, activeBait, ownedSkin>>

SetWeather(w) ==
  /\ w \in {"clear", "cloudy", "rain", "storm", "fog", "snow"}
  /\ weather' = SanitizeWeather(season, w)
  /\ UNCHANGED <<gameState, busy, down, bobOut, landDur, onBoard, traveling, freeRow, boatPhase, hasDest,
                 netState, modal, season, orderState, orderSeq, fulfilledIds, coins, jade, baitQty, activeBait, ownedSkin>>

-----------------------------------------------------------------------------
(* SM-6: 渔市购买、装备与支付状态机 *)

\* 铜钱直接购买精选鱼饵（原子扣款 + 入库 + 防负余额）
BuyBaitWithCoins ==
  /\ modal = "shop"
  /\ orderState = "idle"
  /\ coins >= 1
  /\ baitQty < MaxBait
  /\ coins' = coins - 1
  /\ baitQty' = baitQty + 1
  /\ activeBait' = "premium"
  /\ UNCHANGED <<gameState, busy, down, bobOut, landDur, onBoard, traveling, freeRow, boatPhase, hasDest,
                 netState, modal, season, weather, orderState, orderSeq, fulfilledIds, jade, ownedSkin>>

\* 用玉璧解锁付费外观（原子扣玉璧 + 解锁）
UnlockSkinWithJade ==
  /\ modal = "shop"
  /\ orderState = "idle"
  /\ ~ownedSkin
  /\ jade >= 1
  /\ jade' = jade - 1
  /\ ownedSkin' = TRUE
  /\ UNCHANGED <<gameState, busy, down, bobOut, landDur, onBoard, traveling, freeRow, boatPhase, hasDest,
                 netState, modal, season, weather, orderState, orderSeq, fulfilledIds, coins, baitQty, activeBait>>

\* 发起人民币充值玉璧订单（进入 checkout，分配唯一递增订单号）
BeginPaymentCheckout ==
  /\ modal = "shop"
  /\ orderState = "idle"
  /\ orderSeq < MaxOrders
  /\ jade < MaxJade
  /\ modal' = "checkout"
  /\ orderState' = "checkout"
  /\ orderSeq' = orderSeq + 1
  /\ UNCHANGED <<gameState, busy, down, bobOut, landDur, onBoard, traveling, freeRow, boatPhase, hasDest,
                 netState, season, weather, fulfilledIds, coins, jade, baitQty, activeBait, ownedSkin>>

\* 确认支付 -> 进入核验态（锁按钮防连点）
ConfirmPayment ==
  /\ modal = "checkout"
  /\ orderState = "checkout"
  /\ orderState' = "verifying"
  /\ UNCHANGED <<gameState, busy, down, bobOut, landDur, onBoard, traveling, freeRow, boatPhase, hasDest,
                 netState, modal, season, weather, orderSeq, fulfilledIds, coins, jade, baitQty, activeBait, ownedSkin>>

\* 取消支付（仅允许在 checkout 态取消，核验途中不可强关破坏原子性）
CancelPayment ==
  /\ modal = "checkout"
  /\ orderState = "checkout"
  /\ orderState' = "idle"
  /\ modal' = "shop"
  /\ UNCHANGED <<gameState, busy, down, bobOut, landDur, onBoard, traveling, freeRow, boatPhase, hasDest,
                 netState, season, weather, orderSeq, fulfilledIds, coins, jade, baitQty, activeBait, ownedSkin>>

\* 支付核验成功：幂等校验 orderSeq \notin fulfilledIds 后原子发放玉璧并归位
PaymentVerifySuccess ==
  /\ modal = "checkout"
  /\ orderState = "verifying"
  /\ orderSeq \notin fulfilledIds
  /\ fulfilledIds' = fulfilledIds \cup {orderSeq}
  /\ jade' = IF jade < MaxJade THEN jade + 1 ELSE jade
  /\ orderState' = "idle"
  /\ modal' = "shop"
  /\ UNCHANGED <<gameState, busy, down, bobOut, landDur, onBoard, traveling, freeRow, boatPhase, hasDest,
                 netState, season, weather, orderSeq, coins, baitQty, activeBait, ownedSkin>>

\* 支付核验失败：绝不发放玉璧，退回 checkout 供重试或取消
PaymentVerifyFail ==
  /\ modal = "checkout"
  /\ orderState = "verifying"
  /\ orderState' = "checkout"
  /\ UNCHANGED <<gameState, busy, down, bobOut, landDur, onBoard, traveling, freeRow, boatPhase, hasDest,
                 netState, modal, season, weather, orderSeq, fulfilledIds, coins, jade, baitQty, activeBait, ownedSkin>>

-----------------------------------------------------------------------------
(* 系统总迁移关系 *)

Next ==
  \/ StartGame
  \/ PressCharge
  \/ ReleaseCast
  \/ CastSplash
  \/ StartRetrieve
  \/ FinishRetrieve
  \/ FishBite
  \/ BiteMiss
  \/ HookFish
  \/ FightReleaseToggle
  \/ FightLose
  \/ FightWinLight
  \/ FightWinHeavy
  \/ LandingCompleteLight
  \/ NetCaptureAndLand
  \/ DismissCard
  \/ NetReleaseDone
  \/ ToggleFreeRowFromPier
  \/ BoardingComplete
  \/ TakeoverCruiseToFree
  \/ StopFreeRowToFish
  \/ StartFreeRowOnBoat
  \/ GoToLakeSpot
  \/ CruiseArriveLake
  \/ CruiseStartDisembark
  \/ DockAtPier
  \/ DisembarkComplete
  \/ \E m \in {"spots", "dex", "help", "shop"} : OpenModal(m)
  \/ CloseModal
  \/ AdvanceDay
  \/ \E w \in {"clear", "cloudy", "rain", "storm", "fog", "snow"} : SetWeather(w)
  \/ BuyBaitWithCoins
  \/ UnlockSkinWithJade
  \/ BeginPaymentCheckout
  \/ ConfirmPayment
  \/ CancelPayment
  \/ PaymentVerifySuccess
  \/ PaymentVerifyFail

Fairness ==
  /\ WF_vars(CastSplash)
  /\ WF_vars(FinishRetrieve)
  /\ WF_vars(LandingCompleteLight)
  /\ WF_vars(NetCaptureAndLand)
  /\ WF_vars(NetReleaseDone)
  /\ WF_vars(BoardingComplete)
  /\ WF_vars(CruiseArriveLake)
  /\ WF_vars(DisembarkComplete)
  /\ WF_vars(PaymentVerifySuccess)

Spec == Init /\ [][Next]_vars /\ Fairness

-----------------------------------------------------------------------------
(* 12 条核心形式化安全不变式 (Safety Invariants) *)

TypeOK ==
  /\ gameState  \in {"title","idle","charging","casting","waiting","retrieve","bite","fighting","landing","landed"}
  /\ busy       \in BOOLEAN
  /\ down       \in BOOLEAN
  /\ bobOut     \in BOOLEAN
  /\ landDur    \in {"normal","net999"}
  /\ onBoard    \in BOOLEAN
  /\ traveling  \in BOOLEAN
  /\ freeRow    \in BOOLEAN
  /\ boatPhase  \in {"idle","boarding","rowing","free","disembarking"}
  /\ hasDest    \in BOOLEAN
  /\ netState   \in {"off","approach","captured","releasing"}
  /\ modal      \in {"none","spots","dex","help","shop","checkout"}
  /\ season     \in {"spring","summer","autumn","winter"}
  /\ weather    \in {"clear","cloudy","rain","storm","fog","snow"}
  /\ orderState \in {"idle","checkout","verifying","fulfilled","failed","cancelled"}
  /\ coins      \in 0..MaxCoins
  /\ jade       \in 0..MaxJade
  /\ baitQty    \in 0..MaxBait
  /\ activeBait \in {"worm","premium"}
  /\ ownedSkin  \in BOOLEAN

\* INV-1: 标题页隔离 — title 态绝不可打开弹窗、登舟或持网
InvTitleIsolation ==
  (gameState = "title") => (modal = "none" /\ ~onBoard /\ ~traveling /\ ~freeRow /\ netState = "off" /\ ~busy)

\* INV-2: 弹窗期禁止蓄力与粘键 — 打开任意弹窗时不得处于 charging 且 down 必为 FALSE
InvNoChargeOrStuckDownUnderModal ==
  (modal # "none") => (gameState # "charging" /\ ~down)

\* INV-3: 活跃垂钓与全屏弹窗互斥 — casting/bite/fighting/landing/landed 态不得叠开全屏弹窗
InvCardModalMutex ==
  (gameState \in {"casting", "bite", "fighting", "landing", "landed"}) => (modal = "none")

\* INV-4: 行船与活跃垂钓严格互斥 — 航行/自由划船/登离船时绝不可处于活跃垂钓态或浮漂入水
InvBoatFishingMutex ==
  BoatInTransit => (gameState = "idle" /\ ~bobOut /\ netState = "off")

\* INV-5: 消除 999 秒永久软锁 — 只要抄网未激活 (netState = "off")，landDur 必为 "normal"
InvNoLandDurSoftlock ==
  (netState = "off") => (landDur = "normal")

\* INV-6: busy 共享锁严格一致 — busy 精确等价于「行船中 OR 放鱼中」，绝不死锁或漏锁
InvBusyConsistent ==
  busy <=> (BoatInTransit \/ netState = "releasing")

\* INV-7: 船体阶段与布尔标志严格一致
InvBoatPhaseConsistent ==
  /\ (boatPhase = "idle")         => (~traveling /\ ~freeRow /\ ~hasDest)
  /\ (boatPhase = "boarding")     => (traveling /\ ~onBoard)
  /\ (boatPhase = "rowing")       => (traveling /\ onBoard /\ ~freeRow /\ hasDest)
  /\ (boatPhase = "free")         => (~traveling /\ onBoard /\ freeRow)
  /\ (boatPhase = "disembarking") => (traveling /\ onBoard /\ ~freeRow)

\* INV-8: 抄网生命周期一致 — 抄网激活时必对应合法垂钓阶段
InvNetLifecycleValid ==
  /\ (netState = "approach")  => (gameState = "landing" /\ landDur = "net999")
  /\ (netState = "captured")  => (gameState = "landed"  /\ landDur = "net999")
  /\ (netState = "releasing") => (gameState = "idle"    /\ busy)

\* INV-9: 季节-天气永不脱节（冬不下雨/雷暴，非冬不下雪）
InvSeasonWeatherValid ==
  ValidWeatherFor(season, weather)

\* INV-10: 支付弹窗与订单状态严格同步
InvPaymentModalSync ==
  (orderState # "idle") <=> (modal = "checkout")

\* INV-11: 钱包与库存非负且单调守恒（绝不凭空多发玉璧或穿负余额）
InvEconomyConservation ==
  /\ coins >= 0 /\ jade >= 0 /\ baitQty >= 0
  /\ (activeBait = "premium") => (baitQty > 0)
  /\ Cardinality(fulfilledIds) <= orderSeq
  /\ (ownedSkin => (Cardinality(fulfilledIds) >= 1))

\* INV-12: 浮漂入水一致性
InvBobberConsistent ==
  bobOut <=> (gameState \in {"waiting", "retrieve", "bite", "fighting"})

Safety ==
  /\ TypeOK
  /\ InvTitleIsolation
  /\ InvNoChargeOrStuckDownUnderModal
  /\ InvCardModalMutex
  /\ InvBoatFishingMutex
  /\ InvNoLandDurSoftlock
  /\ InvBusyConsistent
  /\ InvBoatPhaseConsistent
  /\ InvNetLifecycleValid
  /\ InvSeasonWeatherValid
  /\ InvPaymentModalSync
  /\ InvEconomyConservation
  /\ InvBobberConsistent

-----------------------------------------------------------------------------
(* 活跃度属性 (Liveness) *)

\* 任何正在执行的过渡态（放鱼/抛竿飞行/核验支付/登离船）终将完成
LivenessTransitCompletes ==
  /\ [](netState = "releasing" ~> netState = "off")
  /\ [](gameState = "casting"  ~> gameState = "waiting")
  /\ [](orderState = "verifying" ~> orderState \in {"idle", "checkout"})
  /\ [](boatPhase = "boarding" ~> boatPhase \in {"free", "rowing"})
  /\ [](boatPhase = "disembarking" ~> boatPhase = "idle")

=============================================================================
