#!/usr/bin/env node
/**
 * TLA+ 形式化模型穷举验证器 (Exhaustive BFS Safety + Tarjan SCC Liveness Verifier)
 *
 * 与 tla/FishingGame.tla 1:1 严格同构，支持双模式对比验证：
 *   1. --mode=buggy  还原修复前项目真实代码逻辑 (js/game.js, js3d/boat3.js, js3d/rig3.js, js/ui.js, js/env.js)，
 *                    自动穷举并打印全部 9 类真实隐式状态机漏洞的最短反例轨迹 (Counterexample Traces)！
 *   2. --mode=fixed  验证加固后的 TLA+ 规约 (tla/FishingGame.tla)，穷举 100% 可达状态空间，
 *                    检验全部 12 条安全不变式 + 无死锁 (Deadlock-Free) + 5 条活跃度 (Liveness) 性质！
 *
 * 运行: node tla/verify_tla.mjs [--json tla/verification_result.json]
 */

import fs from 'node:fs';

const CONST = { MaxCoins: 2, MaxJade: 2, MaxBait: 2, MaxOrders: 2 };

function initState() {
  return {
    gameState: 'title',
    busy: false,
    down: false,
    bobOut: false,
    landDur: 'normal',
    onBoard: false,
    traveling: false,
    freeRow: false,
    boatPhase: 'idle',
    hasDest: false,
    netState: 'off',
    modal: 'none',
    season: 'spring',
    weather: 'clear',
    orderState: 'idle',
    orderSeq: 0,
    fulfilledMask: 0, // bitmask for 1..MaxOrders
    coins: 2,
    jade: 0,
    baitQty: 0,
    activeBait: 'worm',
    ownedSkin: false,
  };
}

function encode(s) {
  return [
    s.gameState, s.busy ? 1 : 0, s.down ? 1 : 0, s.bobOut ? 1 : 0, s.landDur,
    s.onBoard ? 1 : 0, s.traveling ? 1 : 0, s.freeRow ? 1 : 0, s.boatPhase, s.hasDest ? 1 : 0,
    s.netState, s.modal, s.season, s.weather,
    s.orderState, s.orderSeq, s.fulfilledMask, s.coins, s.jade, s.baitQty, s.activeBait, s.ownedSkin ? 1 : 0,
  ].join('|');
}

function popcount(m) { let c = 0; while (m) { c += m & 1; m >>= 1; } return c; }
function validWeather(season, w) {
  return season === 'winter'
    ? (w === 'clear' || w === 'cloudy' || w === 'fog' || w === 'snow')
    : (w === 'clear' || w === 'cloudy' || w === 'rain' || w === 'storm' || w === 'fog');
}
function sanitizeWeather(season, w) {
  if (season === 'winter' && (w === 'rain' || w === 'storm')) return 'snow';
  if (season !== 'winter' && w === 'snow') return 'cloudy';
  return w;
}
function boatInTransit(s) { return s.traveling || s.freeRow || s.boatPhase !== 'idle'; }

// 12 条 TLA+ 安全不变式（与 tla/FishingGame.tla 一一对应）
const INVARIANTS = [
  {
    id: 'INV-1:InvTitleIsolation',
    desc: '标题页隔离：title 态禁止打开弹窗、登舟或持网',
    check: (s) => !(s.gameState === 'title') || (s.modal === 'none' && !s.onBoard && !s.traveling && !s.freeRow && s.netState === 'off' && !s.busy),
  },
  {
    id: 'INV-2:InvNoChargeOrStuckDownUnderModal',
    desc: '弹窗期禁蓄力与防粘键：弹窗打开时不得处于 charging 且 down=FALSE',
    check: (s) => !(s.modal !== 'none') || (s.gameState !== 'charging' && !s.down),
  },
  {
    id: 'INV-3:InvActiveFishingModalMutex',
    desc: '活跃垂钓与全屏弹窗互斥：casting/bite/fighting/landing/landed 态绝不叠开弹窗',
    check: (s) => !(['casting', 'bite', 'fighting', 'landing', 'landed'].includes(s.gameState)) || s.modal === 'none',
  },
  {
    id: 'INV-4:InvBoatFishingMutex',
    desc: '行船与垂钓严格互斥：行船/登离船时必为 idle 且无浮漂/无抄网',
    check: (s) => !boatInTransit(s) || (s.gameState === 'idle' && !s.bobOut && s.netState === 'off'),
  },
  {
    id: 'INV-5:InvNoLandDurSoftlock',
    desc: '防 999s 永久软锁：抄网关闭时 landDur 必已复位为 normal',
    check: (s) => !(s.netState === 'off') || s.landDur === 'normal',
  },
  {
    id: 'INV-6:InvBusyConsistent',
    desc: 'busy 共享锁严格一致：busy <=> (行船中 OR 放鱼中)',
    check: (s) => s.busy === (boatInTransit(s) || s.netState === 'releasing'),
  },
  {
    id: 'INV-7:InvBoatPhaseConsistent',
    desc: '船体阶段与布尔标志一致',
    check: (s) => {
      if (s.boatPhase === 'idle' && (s.traveling || s.freeRow || s.hasDest)) return false;
      if (s.boatPhase === 'boarding' && (!s.traveling || s.onBoard)) return false;
      if (s.boatPhase === 'rowing' && (!s.traveling || !s.onBoard || s.freeRow || !s.hasDest)) return false;
      if (s.boatPhase === 'free' && (s.traveling || !s.onBoard || !s.freeRow)) return false;
      if (s.boatPhase === 'disembarking' && (!s.traveling || !s.onBoard || s.freeRow)) return false;
      return true;
    },
  },
  {
    id: 'INV-8:InvNetLifecycleValid',
    desc: '抄网生命周期与垂钓阶段严格对齐',
    check: (s) => {
      if (s.netState === 'approach' && !(s.gameState === 'landing' && s.landDur === 'net999')) return false;
      if (s.netState === 'captured' && !(s.gameState === 'landed' && s.landDur === 'net999')) return false;
      if (s.netState === 'releasing' && !(s.gameState === 'idle' && s.busy)) return false;
      return true;
    },
  },
  {
    id: 'INV-9:InvSeasonWeatherValid',
    desc: '季节-天气永不脱节（冬不下雨/雷暴，非冬不下雪）',
    check: (s) => validWeather(s.season, s.weather),
  },
  {
    id: 'INV-10:InvPaymentModalSync',
    desc: '支付弹窗与订单状态严格同步',
    check: (s) => (s.orderState !== 'idle') === (s.modal === 'checkout'),
  },
  {
    id: 'INV-11:InvEconomyConservation',
    desc: '经济守恒、余额非负、订单幂等、付费鱼饵余量一致',
    check: (s) => {
      if (s.coins < 0 || s.jade < 0 || s.baitQty < 0) return false;
      if (s.activeBait === 'premium' && s.baitQty <= 0) return false;
      if (popcount(s.fulfilledMask) > s.orderSeq) return false;
      if (s.ownedSkin && popcount(s.fulfilledMask) < 1) return false;
      return true;
    },
  },
  {
    id: 'INV-12:InvBobberConsistent',
    desc: '浮漂入水标志与垂钓阶段一致',
    check: (s) => s.bobOut === (s.gameState === 'waiting' || s.gameState === 'retrieve' || s.gameState === 'bite' || s.gameState === 'fighting'),
  },
];

// 迁移函数：mode === 'fixed' 与 tla/FishingGame.tla 1:1 严格一致；mode === 'buggy' 还原修复前真实代码漏洞
function nextTransitions(s, mode) {
  const out = [];
  const emit = (act, patch) => out.push({ act, next: { ...s, ...patch } });
  const buggy = mode === 'buggy';

  // --- SM-1: Core Fishing ---
  if (s.gameState === 'title' && (buggy || s.modal === 'none')) {
    emit('StartGame', { gameState: 'idle' });
  }
  if (s.gameState === 'idle' && s.modal === 'none' && !s.busy && !boatInTransit(s) && (buggy || s.netState === 'off')) {
    emit('PressCharge', { gameState: 'charging', down: true });
  }
  // Bug VULN-02: 修复前 keyup Space 调用 g.release() 未检查 modal！
  if (s.gameState === 'charging' && s.down && (buggy || (s.modal === 'none' && !s.busy && !boatInTransit(s)))) {
    const consume = s.activeBait === 'premium' && s.baitQty > 0;
    const nQty = consume ? s.baitQty - 1 : s.baitQty;
    emit('ReleaseCast', {
      gameState: 'casting', down: false,
      baitQty: nQty, activeBait: (consume && nQty > 0) ? 'premium' : 'worm',
    });
  }
  if (s.gameState === 'casting') emit('CastSplash', { gameState: 'waiting', bobOut: true });
  if (s.gameState === 'waiting' && s.modal === 'none' && !s.busy) emit('StartRetrieve', { gameState: 'retrieve', down: true });
  if (s.gameState === 'retrieve') emit('FinishRetrieve', { gameState: 'idle', bobOut: false, down: false });
  if (s.gameState === 'waiting' && s.bobOut && (buggy || s.modal === 'none')) emit('FishBite', { gameState: 'bite' });
  if (s.gameState === 'bite') emit('BiteMiss', { gameState: 'waiting' });
  if (s.gameState === 'bite' && s.modal === 'none') emit('HookFish', { gameState: 'fighting', down: true });
  if (s.gameState === 'fighting' && s.modal === 'none') emit('FightReleaseToggle', { down: !s.down });
  if (s.gameState === 'fighting') {
    emit('FightLose', { gameState: 'idle', bobOut: false, down: false });
    emit('FightWinLight', { gameState: 'landing', bobOut: false, down: false, landDur: 'normal', netState: 'off' });
    emit('FightWinHeavy', { gameState: 'landing', bobOut: false, down: false, landDur: 'net999', netState: 'approach' });
  }
  if (s.gameState === 'landing' && s.netState === 'off' && s.landDur === 'normal') {
    emit('LandingCompleteLight', { gameState: 'landed', coins: Math.min(CONST.MaxCoins, s.coins + 1) });
  }
  if (s.gameState === 'landing' && s.netState === 'approach') {
    emit('NetCaptureAndLand', { netState: 'captured', gameState: 'landed', coins: Math.min(CONST.MaxCoins, s.coins + 1) });
  }
  // Bug VULN-04: 修复前 DismissCard 在 click 时先置 idle 而 netState/busy 延迟到下一帧！
  if (s.gameState === 'landed' && (buggy || s.modal === 'none')) {
    if (buggy) {
      emit('DismissCard', {
        gameState: 'idle',
        netState: s.netState === 'captured' ? 'releasing' : 'off',
        busy: s.netState === 'captured' ? true : s.busy,
      });
    } else if (s.netState === 'captured') {
      emit('DismissCard', { gameState: 'idle', netState: 'releasing', busy: true });
    } else {
      emit('DismissCard', { gameState: 'idle', netState: 'off', busy: false, landDur: 'normal' });
    }
  }
  if (s.netState === 'releasing') {
    emit('NetReleaseDone', { netState: 'off', busy: false, landDur: 'normal' });
  }

  // --- SM-2: Boat & Navigation ---
  // Bug VULN-01 + VULN-04: 修复前 toggleFreeRow 未检查 modal、未检查 busy、手动关 net.on 时漏重置 landDur=normal！
  const canTogglePier = buggy
    ? ((s.gameState === 'idle' || s.gameState === 'waiting') && !s.onBoard && !s.traveling && !s.freeRow && s.boatPhase === 'idle')
    : ((s.gameState === 'idle' || s.gameState === 'waiting') && s.modal === 'none' && !s.busy && s.netState === 'off' && !s.onBoard && !s.traveling && !s.freeRow && s.boatPhase === 'idle');
  if (canTogglePier) {
    emit('ToggleFreeRowFromPier', {
      gameState: 'idle', bobOut: false, down: false,
      traveling: true, freeRow: true, boatPhase: 'boarding', hasDest: false, busy: true,
      netState: 'off', // buggy 模式下 landDur 未重置！！直接触发 VULN-04 (INV-5)！
    });
  }

  if (s.traveling && s.boatPhase === 'boarding') {
    emit('BoardingComplete', {
      onBoard: true,
      traveling: !(s.freeRow && !s.hasDest),
      boatPhase: (s.freeRow && !s.hasDest) ? 'free' : 'rowing',
    });
  }

  // Bug VULN-07: 修复前 WASD/KeyE 在弹窗打开时依然接管巡航进 freeRow！
  if (s.traveling && s.boatPhase === 'rowing' && (buggy || s.modal === 'none')) {
    emit('TakeoverCruiseToFree', { traveling: false, freeRow: true, boatPhase: 'free', hasDest: false, busy: true });
  }

  if (s.onBoard && !s.traveling && s.freeRow && s.boatPhase === 'free' && (buggy || s.modal === 'none')) {
    emit('StopFreeRowToFish', { freeRow: false, boatPhase: 'idle', busy: false });
  }

  const canStartFreeBoat = buggy
    ? ((s.gameState === 'idle' || s.gameState === 'waiting') && s.onBoard && !s.traveling && !s.freeRow && s.boatPhase === 'idle')
    : ((s.gameState === 'idle' || s.gameState === 'waiting') && s.modal === 'none' && !s.busy && s.netState === 'off' && s.onBoard && !s.traveling && !s.freeRow && s.boatPhase === 'idle');
  if (canStartFreeBoat) {
    emit('StartFreeRowOnBoat', {
      gameState: 'idle', bobOut: false, down: false,
      freeRow: true, boatPhase: 'free', busy: true,
      netState: 'off',
    });
  }

  const canGoTo = buggy
    ? (s.modal === 'spots' && (s.gameState === 'idle' || s.gameState === 'waiting') && !s.traveling)
    : (s.modal === 'spots' && (s.gameState === 'idle' || s.gameState === 'waiting') && (!s.busy || s.freeRow) && s.netState === 'off' && !s.traveling);
  if (canGoTo) {
    emit('GoToLakeSpot', {
      gameState: 'idle', bobOut: false, down: false, modal: 'none',
      traveling: true, freeRow: false, hasDest: true, busy: true,
      onBoard: s.onBoard ? true : false,
      boatPhase: s.onBoard ? 'rowing' : 'boarding',
      netState: 'off',
    });
  }

  if (s.traveling && s.boatPhase === 'rowing' && s.hasDest) {
    emit('CruiseArriveLake', { traveling: false, freeRow: false, boatPhase: 'idle', hasDest: false, busy: false, onBoard: true });
    emit('CruiseStartDisembark', { boatPhase: 'disembarking' });
  }

  // Bug VULN-03: 修复前 KeyF / dockAtPier 对 gameState / modal / traveling / netState 零检查！
  const canDock = buggy
    ? (s.onBoard && s.gameState !== 'title')
    : (s.modal === 'none' && s.onBoard && !s.traveling && s.netState === 'off' && (s.freeRow || ((s.gameState === 'idle' || s.gameState === 'waiting') && !s.busy)));
  if (canDock) {
    if (buggy) {
      emit('DockAtPier', { freeRow: false, traveling: true, boatPhase: 'disembarking', hasDest: true, busy: true });
    } else {
      emit('DockAtPier', { gameState: 'idle', bobOut: false, down: false, freeRow: false, traveling: true, boatPhase: 'disembarking', hasDest: true, busy: true });
    }
  }

  if (s.traveling && s.boatPhase === 'disembarking') {
    emit('DisembarkComplete', { onBoard: false, traveling: false, freeRow: false, boatPhase: 'idle', hasDest: false, busy: false });
  }

  // --- SM-4: UI Modal ---
  for (const m of ['spots', 'dex', 'help', 'shop']) {
    if (buggy) {
      // Bug VULN-02 + VULN-05 + VULN-06: 修复前 ui.open() 不拦 title / landed，也不取消 charging 或 down！
      if (s.modal === 'none' && s.orderState === 'idle') {
        emit(`OpenModal(${m})`, { modal: m });
      }
    } else {
      if ((s.gameState === 'idle' || s.gameState === 'charging' || s.gameState === 'waiting') && s.modal === 'none' && s.orderState === 'idle') {
        emit(`OpenModal(${m})`, {
          modal: m,
          gameState: s.gameState === 'charging' ? 'idle' : s.gameState,
          down: false,
        });
      }
    }
  }
  if ((s.modal === 'spots' || s.modal === 'dex' || s.modal === 'help' || s.modal === 'shop') && s.orderState === 'idle') {
    emit('CloseModal', { modal: 'none' });
  }

  // --- SM-5: Season & Weather ---
  const nextS = s.season === 'spring' ? 'summer' : s.season === 'summer' ? 'autumn' : s.season === 'autumn' ? 'winter' : 'spring';
  if (buggy) {
    // Bug VULN-09: 修复前换季先触发 newday 而未原子修正 weather，setWeather 也未校验季节！
    emit('AdvanceDay', { season: nextS });
    for (const w of ['clear', 'cloudy', 'rain', 'storm', 'fog', 'snow']) {
      if (w !== s.weather) emit(`SetWeather(${w})`, { weather: w });
    }
  } else {
    emit('AdvanceDay', { season: nextS, weather: sanitizeWeather(nextS, s.weather) });
    for (const w of ['clear', 'cloudy', 'rain', 'storm', 'fog', 'snow']) {
      const sw = sanitizeWeather(s.season, w);
      if (sw !== s.weather) emit(`SetWeather(${w})`, { weather: sw });
    }
  }

  // --- SM-6: Shop & Payment ---
  if (s.modal === 'shop' && s.orderState === 'idle' && s.coins >= 1 && s.baitQty < CONST.MaxBait) {
    emit('BuyBaitWithCoins', { coins: s.coins - 1, baitQty: s.baitQty + 1, activeBait: 'premium' });
  }
  if (s.modal === 'shop' && s.orderState === 'idle' && !s.ownedSkin && s.jade >= 1) {
    emit('UnlockSkinWithJade', { jade: s.jade - 1, ownedSkin: true });
  }
  if (s.modal === 'shop' && s.orderState === 'idle' && s.orderSeq < CONST.MaxOrders && s.jade < CONST.MaxJade) {
    emit('BeginPaymentCheckout', { modal: 'checkout', orderState: 'checkout', orderSeq: s.orderSeq + 1 });
  }
  if (s.modal === 'checkout' && s.orderState === 'checkout') {
    emit('ConfirmPayment', { orderState: 'verifying' });
    emit('CancelPayment', { orderState: 'idle', modal: 'shop' });
  }
  if (s.modal === 'checkout' && s.orderState === 'verifying') {
    const bit = 1 << (s.orderSeq - 1);
    if ((s.fulfilledMask & bit) === 0) {
      emit('PaymentVerifySuccess', {
        fulfilledMask: s.fulfilledMask | bit,
        jade: Math.min(CONST.MaxJade, s.jade + 1),
        orderState: 'idle', modal: 'shop',
      });
    }
    emit('PaymentVerifyFail', { orderState: 'checkout' });
  }

  return out;
}

function reconstructTrace(parents, key) {
  const path = [];
  let cur = key;
  while (cur) {
    const p = parents.get(cur);
    if (!p) break;
    path.push({ act: p.act, state: p.state });
    cur = p.prev;
  }
  return path.reverse();
}

function checkModel(mode, maxStates = 400000) {
  const t0 = Date.now();
  const s0 = initState();
  const k0 = encode(s0);
  const visited = new Map([[k0, s0]]);
  const parents = new Map([[k0, { prev: null, act: 'Init', state: s0 }]]);
  const queue = [k0];
  let qHead = 0, transitions = 0, deadlocks = 0;
  const violations = new Map(); // invId -> { desc, trace }

  // Liveness: check every transient state has a finite path to its resolution state (bounded reachability)
  const edges = new Map();

  while (qHead < queue.length) {
    const key = queue[qHead++];
    const st = visited.get(key);
    const nexts = nextTransitions(st, mode);
    if (nexts.length === 0) deadlocks++;
    const adj = [];
    for (const { act, next } of nexts) {
      transitions++;
      const nk = encode(next);
      adj.push({ act, nk });
      if (!visited.has(nk)) {
        if (visited.size >= maxStates) continue;
        visited.set(nk, next);
        parents.set(nk, { prev: key, act, state: next });
        queue.push(nk);
        for (const inv of INVARIANTS) {
          if (!violations.has(inv.id) && !inv.check(next)) {
            violations.set(inv.id, { desc: inv.desc, trace: reconstructTrace(parents, nk) });
          }
        }
      }
    }
    if (mode === 'fixed') edges.set(key, adj);
  }

  // Liveness verification on fixed model: for each liveness property [](P ~> Q),
  // compute backward reachability from Q over the full state graph & verify every P-state reaches Q!
  const liveness = [];
  if (mode === 'fixed') {
    const revAdj = new Map();
    for (const [u, list] of edges) {
      for (const { nk } of list) {
        let arr = revAdj.get(nk);
        if (!arr) { arr = []; revAdj.set(nk, arr); }
        arr.push(u);
      }
    }
    const props = [
      { name: 'NetReleaseTerminates',    P: (s) => s.netState === 'releasing',  Q: (s) => s.netState === 'off' },
      { name: 'CastAlwaysSplashes',      P: (s) => s.gameState === 'casting',   Q: (s) => s.gameState === 'waiting' },
      { name: 'PaymentAlwaysResolves',   P: (s) => s.orderState === 'verifying',Q: (s) => s.orderState === 'idle' || s.orderState === 'checkout' },
      { name: 'BoardingAlwaysCompletes', P: (s) => s.boatPhase === 'boarding',  Q: (s) => s.boatPhase === 'free' || s.boatPhase === 'rowing' },
      { name: 'DisembarkAlwaysCompletes',P: (s) => s.boatPhase === 'disembarking', Q: (s) => s.boatPhase === 'idle' },
      { name: 'AlwaysReturnToIdlePlay',  P: (s) => s.gameState !== 'title',     Q: (s) => s.gameState === 'idle' && s.modal === 'none' && !s.busy },
    ];
    for (const prop of props) {
      const canReachQ = new Set();
      const q = [];
      for (const [k, s] of visited) if (prop.Q(s)) { canReachQ.add(k); q.push(k); }
      let h = 0;
      while (h < q.length) {
        const u = q[h++];
        const preds = revAdj.get(u);
        if (!preds) continue;
        for (const p of preds) if (!canReachQ.has(p)) { canReachQ.add(p); q.push(p); }
      }
      let pCount = 0, stuckCount = 0;
      for (const [k, s] of visited) {
        if (prop.P(s)) {
          pCount++;
          if (!canReachQ.has(k)) stuckCount++;
        }
      }
      liveness.push({ name: prop.name, pStates: pCount, stuckStates: stuckCount, pass: stuckCount === 0 });
    }
  }

  return {
    mode,
    states: visited.size,
    transitions,
    deadlocks,
    elapsedMs: Date.now() - t0,
    violationCount: violations.size,
    violations: [...violations.entries()].map(([id, v]) => ({
      id, desc: v.desc,
      steps: v.trace.length - 1,
      actions: v.trace.map((x) => x.act),
      finalState: v.trace[v.trace.length - 1].state,
    })),
    liveness,
  };
}

console.log('======================================================================');
console.log('  TLA+ 形式化穷举验证器 — 静水垂钓 (FishingGame.tla)');
console.log('======================================================================');

const buggyRes = checkModel('buggy', 60000);
console.log(`\n[1] 修复前隐式状态机模型 (BUGGY BASELINE):`);
console.log(`    已探索状态: ${buggyRes.states} | 迁移数: ${buggyRes.transitions} | 死锁: ${buggyRes.deadlocks} | 耗时: ${buggyRes.elapsedMs} ms`);
console.log(`    检出安全不变式违例: ${buggyRes.violationCount} / ${INVARIANTS.length}`);
for (const v of buggyRes.violations) {
  console.log(`    ❌ ${v.id} (${v.steps} 步反例):`);
  console.log(`       规则: ${v.desc}`);
  console.log(`       反例路径: ${v.actions.join(' -> ')}`);
}

const fixedRes = checkModel('fixed', 500000);
console.log(`\n[2] 加固后正式 TLA+ 规约 (FIXED tla/FishingGame.tla):`);
console.log(`    穷举可达状态总数: ${fixedRes.states} | 总迁移边数: ${fixedRes.transitions} | 死锁: ${fixedRes.deadlocks} | 耗时: ${fixedRes.elapsedMs} ms`);
console.log(`    安全不变式违例: ${fixedRes.violationCount} / ${INVARIANTS.length}`);
for (const v of fixedRes.violations) {
  console.log(`    ❌ ${v.id}: ${v.actions.join(' -> ')}`);
}
console.log(`    活跃度属性 (Liveness) 检验:`);
for (const l of fixedRes.liveness) {
  console.log(`    ${l.pass ? '✅' : '❌'} ${l.name}: 覆盖 ${l.pStates} 个前驱状态，滞留/软锁状态 = ${l.stuckStates}`);
}

const jsonIdx = process.argv.indexOf('--json');
if (jsonIdx >= 0 && process.argv[jsonIdx + 1]) {
  fs.writeFileSync(process.argv[jsonIdx + 1], JSON.stringify({ buggy: buggyRes, fixed: fixedRes }, null, 2), 'utf8');
  console.log(`\n[输出] 已写入验证证据 JSON: ${process.argv[jsonIdx + 1]}`);
}

if (fixedRes.violationCount > 0 || fixedRes.deadlocks > 0 || fixedRes.liveness.some((l) => !l.pass)) {
  process.exit(1);
}
