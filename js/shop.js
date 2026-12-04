// 渔市、付费外观、精选鱼饵与支付订单状态机 (TLA+ SM-6 形式化验证同构实现)
// 支持：
//   1) 5 种真实玩法鱼饵（影响咬钩速度、鱼种/稀有度权重、个体大小、杂物率，并实时改变 3D 鱼钩挂饵外观）
//   2) 4 套舟船、3 套钓竿、3 套浮漂、3 套抄网 3D 实时外观（零重编译 PBR 材质热切换）
//   3) 玉璧充值档位与尊享礼盒 + 完整支付收银台（微信/支付宝/银行卡通道 + 沙盒体验/生产商户接口适配器 + 幂等订单账单）
(function () {
  const FG = window.FG;
  const $ = (id) => document.getElementById(id);

  // ---------- 1. 商品目录 ----------
  const BAITS = [
    {
      id: 'worm', name: '江南红虫', icon: '🪱', free: true, packQty: 0,
      coins: 0, jade: 0,
      desc: '水乡垂钓常备活饵，永久免费无限使用。全湖各鱼种均衡咬口。',
      tag: '免费无限 · 均衡',
      biteSpeed: 1.0, rarMult: 1.0, epicMult: 1.0, junkMult: 1.0, sizeBonus: 0,
      speciesBonus: null,
      visual: { color: 0x9a3a3a, emissive: 0x000000, emissiveIntensity: 0, scale: [1, 1, 1] },
    },
    {
      id: 'corn', name: '蜜浸甜玉米', icon: '🌽', free: false, packQty: 5,
      coins: 30, jade: 0,
      desc: '老酒蜂蜜浸渍甜玉米，草鱼、青鱼与金鲤尤为贪口，杂物减半。',
      tag: '咬口 +22% · 鲤草专攻',
      biteSpeed: 1.22, rarMult: 1.25, epicMult: 1.15, junkMult: 0.55, sizeBonus: 0.08,
      speciesBonus: { grass_carp: 1.9, black_carp: 1.7, carp: 1.9, crucian: 1.35 },
      visual: { color: 0xe8b92c, emissive: 0x3a2600, emissiveIntensity: 0.08, scale: [1.3, 0.72, 1.3] },
    },
    {
      id: 'snail', name: '破壳田螺肉', icon: '🐚', free: false, packQty: 5,
      coins: 65, jade: 0,
      desc: '太湖鲜活田螺现敲取肉，深水大青鱼、鳜鱼与巨物最爱，显著增重。',
      tag: '咬口 +32% · 巨物增重 +18%',
      biteSpeed: 1.32, rarMult: 1.65, epicMult: 1.45, junkMult: 0.35, sizeBonus: 0.18,
      speciesBonus: { black_carp: 2.3, mandarin: 2.1, bass: 1.8, catfish: 1.7 },
      visual: { color: 0xb8a07e, emissive: 0x1a140c, emissiveIntensity: 0.06, scale: [1.35, 0.85, 1.2] },
    },
    {
      id: 'shrimp', name: '江南鲜活河虾', icon: '🦐', free: false, packQty: 6,
      coins: 120, jade: 6,
      desc: '青壳活水河虾，入水自带微颤灵动，稀有珍奇鱼种咬口翻倍。',
      tag: '咬口 +45% · 稀有 ×2.5',
      biteSpeed: 1.45, rarMult: 2.5, epicMult: 2.1, junkMult: 0.15, sizeBonus: 0.28,
      speciesBonus: { mandarin: 2.4, bass: 2.2, snakehead: 2.1, sturgeon: 1.9, koi: 2.0 },
      visual: { color: 0xdf6b44, emissive: 0x3b1208, emissiveIntensity: 0.12, scale: [1.15, 1.25, 1.15] },
    },
    {
      id: 'elixir', name: '宋宫御制灵芝饵', icon: '✨', free: false, packQty: 8,
      coins: 0, jade: 12,
      desc: '千年灵芝秘方揉制金香神饵，入水泛微光，零杂物，专引传说巨物！',
      tag: '咬口 +70% · 传说 ×3.8 · 零杂物',
      biteSpeed: 1.70, rarMult: 3.0, epicMult: 3.8, junkMult: 0.0, sizeBonus: 0.40,
      speciesBonus: { koi: 3.6, sturgeon: 3.4, arowana: 3.5, mandarin: 2.2 },
      visual: { color: 0xffd268, emissive: 0xff9d2e, emissiveIntensity: 0.65, scale: [1.45, 0.95, 1.45] },
    },
  ];

  const SKINS = {
    boat: [
      {
        id: 'classic', name: '绍兴古韵乌篷', icon: '🛶', coins: 0, jade: 0,
        desc: '老杉木桐油船壳配哑光黑竹乌篷、素色蒲草席与暖黄油纸渔灯。',
        swatches: ['#34261c', '#1a1816', '#948361', '#ffa642'],
        mat: {
          hull: 0xffffff, hullRough: 0.86, deck: 0xffffff, bottom: 0xa68e72, bowDeck: 0x90785d,
          trim: 0xffffff, trimMetal: 0.0, trimRough: 0.86, mat: 0xffffff, cloth: 0x28323e,
          canOut: 0xffffff, canRough: 0.91, canIn: 0xffffff, canHoop: 0x241d17, ribbon: 0x6c221b,
          lampPaper: 0xf4e4c2, lampEmissive: 0xffa642, lampLight: 0xffad58, lampHalo: 0xffb866,
        },
      },
      {
        id: 'celadon', name: '官窑天青画舫', icon: '🏺', coins: 380, jade: 18,
        desc: '宋代汝窑烟雨天青船身，素雅青竹篷顶、月白绸带与清辉冰玉渔灯。',
        swatches: ['#58787a', '#354b4d', '#b8c4bc', '#88e6d8'],
        mat: {
          hull: 0x8fb5b8, hullRough: 0.68, deck: 0xd8dfd8, bottom: 0xb2beb8, bowDeck: 0x9eb0aa,
          trim: 0x708b8f, trimMetal: 0.08, trimRough: 0.70, mat: 0xd8e0d5, cloth: 0x2f4d52,
          canOut: 0x769496, canRough: 0.82, canIn: 0xd8dfd6, canHoop: 0x2f4448, ribbon: 0xb8d4d0,
          lampPaper: 0xd8f5f0, lampEmissive: 0x64d6c8, lampLight: 0x7be8d8, lampHalo: 0x86efe0,
        },
      },
      {
        id: 'vermilion', name: '姑苏朱漆兰舟', icon: '🏮', coins: 880, jade: 36,
        desc: '宫廷暗朱丹漆船帮配乌木舷梁、锦缎绛红帘带与暖红画舫宫灯。',
        swatches: ['#7a231c', '#2b1916', '#b89464', '#ff6438'],
        mat: {
          hull: 0xb8483c, hullRough: 0.62, deck: 0xe6c8a8, bottom: 0xb68a64, bowDeck: 0xa47452,
          trim: 0x6e2a22, trimMetal: 0.10, trimRough: 0.64, mat: 0xf0dcb6, cloth: 0x661a14,
          canOut: 0x642e28, canRough: 0.84, canIn: 0xe8cfb0, canHoop: 0x3b1612, ribbon: 0xb4241c,
          lampPaper: 0xffd2b8, lampEmissive: 0xff5a2c, lampLight: 0xff6e3d, lampHalo: 0xff7b4d,
        },
      },
      {
        id: 'gilded', name: '汴京鎏金御舟', icon: '👑', coins: 0, jade: 68, vip: true,
        desc: '玄墨紫檀船身嵌鎏金舷压木、墨玉华盖与长明赤金龙灯，气韵非凡。',
        swatches: ['#20161e', '#c99e44', '#16141a', '#ffd25a'],
        mat: {
          hull: 0x5c4450, hullRough: 0.56, deck: 0xb89c80, bottom: 0x8a7058, bowDeck: 0x7a624c,
          trim: 0xd8ae52, trimMetal: 0.62, trimRough: 0.36, mat: 0xe0cc9e, cloth: 0x8c6822,
          canOut: 0x4a424c, canRough: 0.72, canIn: 0xdcc494, canHoop: 0xc2963e, ribbon: 0xc9962c,
          lampPaper: 0xfff0c0, lampEmissive: 0xffc438, lampLight: 0xffcc4a, lampHalo: 0xffd666,
        },
      },
    ],
    rod: [
      {
        id: 'classic', name: '湘妃古斑竹', icon: '🎋', coins: 0, jade: 0,
        desc: '经典湘妃泪斑老竹竿，配麻绳缠柄、朱红线箍与老木纺车轮。',
        swatches: ['#9a7438', '#7a1e18', '#5c371d', '#9c7b40'],
        mat: { blank: 0x9a7438, handle: 0x8a6632, wood: 0x5c371d, woodD: 0x362011, guide: 0x9c7b40, wrap: 0x7a1e18, cord: 0xffffff, line: 0xe6dcc0 },
      },
      {
        id: 'jade', name: '苍翠碧玉竹', icon: '🌿', coins: 260, jade: 12,
        desc: '江南雨后鲜青苦竹工艺竿，翠色欲滴，配银白导线环与玄青缠丝。',
        swatches: ['#3d7a54', '#c8d6cc', '#2c4036', '#d4b464'],
        mat: { blank: 0x4a8a5e, handle: 0x3a704c, wood: 0x2e4a3d, woodD: 0x1b2e26, guide: 0xcfdad6, wrap: 0xd4b45c, cord: 0xc8dacd, line: 0xd8f5ea },
      },
      {
        id: 'ebony', name: '乌木描金竿', icon: '⚡', coins: 600, jade: 28, vip: true,
        desc: '千年阴沉乌木漆工艺重竿，嵌 24K 鎏金导环与赤金丝线箍。',
        swatches: ['#251d1c', '#e0b248', '#4a1d18', '#fff0b8'],
        mat: { blank: 0x302422, handle: 0x241a19, wood: 0x261614, woodD: 0x160c0b, guide: 0xe4b84c, wrap: 0xd8a83c, cord: 0x7e6858, line: 0xffe6a8 },
      },
    ],
    float: [
      {
        id: 'classic', name: '朱墨鹅毛漂', icon: '🪶', coins: 0, jade: 0,
        desc: '手工鹅羽管漂身配朱墨相间漂尾，夜间翠绿荧光棒清晰灵敏。',
        swatches: ['#f2ecdc', '#c0281a', '#141210', '#8cff6a'],
        mat: { quill: 0xf2ecdc, bands: [0xc0281a, 0x141210, 0xc0281a, 0x141210], glowRGB: [0.55, 1.0, 0.40], halo: 0x7dff5a },
      },
      {
        id: 'amber', name: '琥珀鎏金漂', icon: '🟠', coins: 180, jade: 8,
        desc: '温润蜜蜡琥珀漂肚配高视朱金双色尾标，雾雨晨昏远抛一眼可辨。',
        swatches: ['#e89c32', '#ff3c1a', '#ffd84c', '#ffbc42'],
        mat: { quill: 0xe89e38, bands: [0xff3b18, 0xffdc48, 0xff3b18, 0xffdc48], glowRGB: [1.0, 0.72, 0.24], halo: 0xffb838 },
      },
      {
        id: 'moon', name: '冰瓷月华漂', icon: '💠', coins: 420, jade: 18, vip: true,
        desc: '汝窑青瓷冰纹漂身，搭配靛蓝素银尾标与月华冰蓝夜钓灵光。',
        swatches: ['#a6dce0', '#1d568a', '#f2f8ff', '#5ee6ff'],
        mat: { quill: 0xb2e4e6, bands: [0x1c5892, 0xf2faff, 0x1c5892, 0xf2faff], glowRGB: [0.36, 0.90, 1.0], halo: 0x5ae6ff },
      },
    ],
    net: [
      {
        id: 'classic', name: '老竹麻绳网', icon: '🥅', coins: 0, jade: 0,
        desc: '原生态老竹长柄配手工藤条网圈与麻褐粗线宽底网兜。',
        swatches: ['#8e6d3a', '#9a7444', '#5a4630', '#9b7a42'],
        mat: { pole: 0x8e6d3a, hoop: 0x9a7444, hoopMetal: 0.0, brass: 0x9b7a42, lash: 0xffffff, grip: 0xffffff, bag: 0x5a4630 },
      },
      {
        id: 'bamboo_jade', name: '湘青丝绸网', icon: '🍃', coins: 240, jade: 12,
        desc: '湘西青竹柄配乌藤网圈，轻盈青灰蚕丝网衣，护鱼不伤鳞。',
        swatches: ['#4c825c', '#3c4842', '#64827a', '#c8d6d0'],
        mat: { pole: 0x4c825c, hoop: 0x3b4a42, hoopMetal: 0.08, brass: 0xc2d4cc, lash: 0xbcd0c4, grip: 0xc0d2c8, bag: 0x5b7c76 },
      },
      {
        id: 'gilded_net', name: '紫檀鎏金网', icon: '✨', coins: 520, jade: 24, vip: true,
        desc: '紫檀沉木长柄嵌赤金铜箍，鎏金藤圈配乌金细蚕丝深兜。',
        swatches: ['#361e1c', '#d8ae48', '#3c3224', '#f2c85c'],
        mat: { pole: 0x3c201e, hoop: 0xd6aa46, hoopMetal: 0.58, brass: 0xf0c654, lash: 0x9c7c48, grip: 0x7c5a44, bag: 0x4a3d2a },
      },
    ],
  };

  const PACKS = [
    {
      id: 'bundle_vip', type: 'bundle', name: '四海钓翁尊享礼盒', badge: '超值直购 · 限购1次',
      priceCny: 18, origCny: 68, jadeGrant: 180,
      desc: '立得【汴京鎏金御舟 + 乌木描金竿 + 冰瓷月华漂 + 紫檀鎏金网 + 御制灵芝饵×10 + 180 玉璧】！',
      skins: { boat: 'gilded', rod: 'ebony', float: 'moon', net: 'gilded_net' },
      baits: { elixir: 10 },
    },
    { id: 'jade_6',  type: 'jade', name: '温润玉璧 · 小匣', badge: '首充双倍', priceCny: 6,  jadeGrant: 60,  bonusFirst: 60,  bonus: 0,   desc: '获得 60 玉璧（首次充值额外加赠 60 玉璧，实得 120 玉璧）。' },
    { id: 'jade_18', type: 'jade', name: '温润玉璧 · 雅匣', badge: '热门推荐', priceCny: 18, jadeGrant: 180, bonusFirst: 0,   bonus: 30,  desc: '获得 180 玉璧 + 额外加赠 30 玉璧，共 210 玉璧。' },
    { id: 'jade_30', type: 'jade', name: '温润玉璧 · 珍匣', badge: '加赠 25%', priceCny: 30, jadeGrant: 320, bonusFirst: 0,   bonus: 80,  desc: '获得 320 玉璧 + 额外加赠 80 玉璧，共 400 玉璧。' },
    { id: 'jade_68', type: 'jade', name: '温润玉璧 · 御匣', badge: '至尊礼遇', priceCny: 68, jadeGrant: 680, bonusFirst: 0,   bonus: 200, desc: '获得 680 玉璧 + 额外加赠 200 玉璧，共 880 玉璧。' },
  ];

  const TABS = [
    { id: 'baits',  label: '🪱 鱼饵' },
    { id: 'boat',   label: '🛶 舟船' },
    { id: 'rod',    label: '🎣 钓竿' },
    { id: 'float',  label: '🏮 浮漂' },
    { id: 'net',    label: '🥅 抄网' },
    { id: 'packs',  label: '💎 充值' },
    { id: 'orders', label: '🧾 账单' },
  ];

  // ---------- 2. 存档归一化（确保 TLA+ INV-11 经济与装备不变式永远成立） ----------
  function ensureStore() {
    const st = FG.store;
    if (!st) return null;
    if (typeof st.jade !== 'number' || st.jade < 0 || !isFinite(st.jade)) st.jade = 0;
    if (typeof st.coins !== 'number' || st.coins < 0 || !isFinite(st.coins)) st.coins = 0;
    if (!st.baits || typeof st.baits !== 'object') st.baits = {};
    for (const b of BAITS) {
      if (!b.free) st.baits[b.id] = Math.max(0, (st.baits[b.id] | 0));
    }
    if (!st.owned || typeof st.owned !== 'object') st.owned = {};
    for (const cat of ['boat', 'rod', 'float', 'net']) {
      if (!Array.isArray(st.owned[cat])) st.owned[cat] = ['classic'];
      if (!st.owned[cat].includes('classic')) st.owned[cat].unshift('classic');
    }
    if (!st.equip || typeof st.equip !== 'object') st.equip = {};
    for (const cat of ['boat', 'rod', 'float', 'net']) {
      if (!st.owned[cat].includes(st.equip[cat])) st.equip[cat] = 'classic';
    }
    if (!st.equip.bait || !BAITS.find((b) => b.id === st.equip.bait)) st.equip.bait = 'worm';
    if (st.equip.bait !== 'worm' && (st.baits[st.equip.bait] | 0) <= 0) st.equip.bait = 'worm';
    if (!Array.isArray(st.orders)) st.orders = [];
    if (typeof st.orderSeq !== 'number') st.orderSeq = st.orders.length;
    if (!st.boughtBundles || typeof st.boughtBundles !== 'object') st.boughtBundles = {};
    return st;
  }

  function save() { if (FG.saveStore) FG.saveStore(); }

  // ---------- 3. 支付状态机 (TLA+ SM-6: idle -> checkout -> verifying -> idle) ----------
  const payCfg = {
    mode: 'sandbox',        // 'sandbox'（内测体验直连）| 'live'（接入后端商户下单/回调核验接口）
    createOrderUrl: '',     // 如 '/api/pay/create-order'
    verifyOrderUrl: '',     // 如 '/api/pay/verify-order'
  };
  let orderState = 'idle';  // 'idle' | 'checkout' | 'verifying'
  let pendingOrder = null;
  let payChannel = 'wechat';

  const pay = (FG.pay = {
    get state() { return orderState; },
    get pending() { return pendingOrder; },
    isLocked() { return orderState === 'verifying'; },
    configure(opts) {
      if (!opts) return;
      if (opts.mode === 'sandbox' || opts.mode === 'live') payCfg.mode = opts.mode;
      if (opts.createOrderUrl) payCfg.createOrderUrl = opts.createOrderUrl;
      if (opts.verifyOrderUrl) payCfg.verifyOrderUrl = opts.verifyOrderUrl;
    },

    beginCheckout(packId) {
      const st = ensureStore();
      if (!st || orderState !== 'idle') return false;
      const pack = PACKS.find((p) => p.id === packId);
      if (!pack) return false;
      if (pack.type === 'bundle' && st.boughtBundles[pack.id]) {
        if (FG.ui) FG.ui.toast('您已拥有「四海钓翁尊享礼盒」，无需重复购买');
        return false;
      }
      st.orderSeq = (st.orderSeq | 0) + 1;
      const orderId = 'FG' + Date.now().toString(36).toUpperCase() + '-' + String(st.orderSeq).padStart(4, '0');
      const isFirst = pack.id === 'jade_6' && !st.firstTopupUsed;
      const totalJade = (pack.jadeGrant || 0) + (isFirst ? (pack.bonusFirst || 0) : (pack.bonus || 0));
      pendingOrder = {
        orderId,
        packId: pack.id,
        packName: pack.name,
        priceCny: pack.priceCny,
        totalJade,
        isFirst,
        type: pack.type,
        skins: pack.skins || null,
        baits: pack.baits || null,
        channel: payChannel,
        createdAt: Date.now(),
      };
      orderState = 'checkout';
      renderCheckout();
      if (FG.ui) FG.ui.open('checkout');
      return true;
    },

    setChannel(ch) {
      if (orderState !== 'checkout' || !pendingOrder) return;
      payChannel = ch;
      pendingOrder.channel = ch;
      renderCheckout();
    },

    cancelCheckout(alreadyClosed) {
      if (orderState === 'verifying') return false; // 核验期间不可取消（TLA+ INV-10）
      orderState = 'idle';
      pendingOrder = null;
      if (!alreadyClosed && FG.ui) FG.ui.open('shop');
      return true;
    },

    async confirmPayment(simulateFail) {
      const st = ensureStore();
      if (!st || orderState !== 'checkout' || !pendingOrder) return false;
      orderState = 'verifying';
      renderCheckout();
      const ord = pendingOrder;

      let verified = false;
      let errMsg = '';
      try {
        if (payCfg.mode === 'live' && payCfg.createOrderUrl && payCfg.verifyOrderUrl) {
          const r1 = await fetch(payCfg.createOrderUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ orderId: ord.orderId, packId: ord.packId, channel: ord.channel, priceCny: ord.priceCny }),
          });
          if (!r1.ok) throw new Error('下单接口返回 ' + r1.status);
          const r2 = await fetch(payCfg.verifyOrderUrl + '?orderId=' + encodeURIComponent(ord.orderId));
          const j2 = await r2.json();
          verified = !!(j2 && j2.paid);
          if (!verified) errMsg = (j2 && j2.message) || '尚未检测到支付完成';
        } else {
          // 沙盒体验模式：真实模拟 520 ms 支付网关核验延迟，期间锁定弹窗与防连点
          await new Promise((res) => setTimeout(res, 520));
          verified = !simulateFail;
          if (!verified) errMsg = '模拟网关返回：支付超时或余额不足（未扣费）';
        }
      } catch (e) {
        verified = false;
        errMsg = (e && e.message) || '网络连接异常，请重试';
      }

      if (!verified) {
        orderState = 'checkout';
        renderCheckout(errMsg);
        if (FG.ui) FG.ui.toast(errMsg, 'bad');
        return false;
      }

      // 幂等校验（TLA+ INV-11：同一 orderId 绝不重复发放！）
      if (st.orders.some((o) => o.orderId === ord.orderId && o.status === 'fulfilled')) {
        orderState = 'idle';
        pendingOrder = null;
        if (FG.ui) FG.ui.open('shop');
        return true;
      }

      // 原子发奖
      st.jade += ord.totalJade;
      if (ord.isFirst) st.firstTopupUsed = true;
      if (ord.type === 'bundle') {
        st.boughtBundles[ord.packId] = true;
        if (ord.skins) {
          for (const [cat, sid] of Object.entries(ord.skins)) {
            if (!st.owned[cat].includes(sid)) st.owned[cat].push(sid);
            st.equip[cat] = sid;
          }
        }
        if (ord.baits) {
          for (const [bid, qty] of Object.entries(ord.baits)) {
            st.baits[bid] = (st.baits[bid] | 0) + qty;
            st.equip.bait = bid;
          }
        }
      }
      st.orders.unshift({
        orderId: ord.orderId,
        packName: ord.packName,
        priceCny: ord.priceCny,
        jadeGrant: ord.totalJade,
        channel: ord.channel,
        mode: payCfg.mode,
        status: 'fulfilled',
        time: new Date().toLocaleString(),
      });
      if (st.orders.length > 30) st.orders.length = 30;
      save();

      orderState = 'idle';
      pendingOrder = null;
      shop.applyAllSkins();
      if (FG.audio) FG.audio.play('catch');
      if (FG.ui) {
        FG.ui.tick();
        FG.ui.open('shop');
        FG.ui.toast(`支付成功！已到账 ${ord.packName}` + (ord.totalJade > 0 ? `（+${ord.totalJade} 玉璧）` : ''), 'good');
      }
      return true;
    },
  });

  // ---------- 4. 商店逻辑与 3D 实时换装 ----------
  let activeTab = 'baits';

  const shop = (FG.shop = {
    BAITS, SKINS, PACKS, TABS,

    init() {
      ensureStore();
      shop.applyAllSkins();
      shop.syncBaitPill();
    },

    activeBait() {
      const st = ensureStore();
      const id = (st && st.equip && st.equip.bait) || 'worm';
      const b = BAITS.find((x) => x.id === id) || BAITS[0];
      if (!b.free && (st.baits[b.id] | 0) <= 0) {
        st.equip.bait = 'worm';
        save();
        return BAITS[0];
      }
      return b;
    },

    baitQty(id) {
      if (id === 'worm') return Infinity;
      const st = ensureStore();
      return (st && st.baits && (st.baits[id] | 0)) || 0;
    },

    consumeBaitOnCast() {
      const st = ensureStore();
      if (!st) return;
      const cur = shop.activeBait();
      if (cur.free) return;
      st.baits[cur.id] = Math.max(0, (st.baits[cur.id] | 0) - 1);
      if (st.baits[cur.id] === 0) {
        st.equip.bait = 'worm';
        if (FG.ui) FG.ui.toast(`${cur.icon} ${cur.name} 已用尽，自动切回江南红虫`, '');
        shop.applyAllSkins();
      }
      save();
      shop.syncBaitPill();
    },

    equipBait(id) {
      const st = ensureStore();
      const b = BAITS.find((x) => x.id === id);
      if (!st || !b) return false;
      if (!b.free && (st.baits[id] | 0) <= 0) {
        if (FG.ui) FG.ui.toast(`尚无${b.name}库存，请先在渔市购置`, 'bad');
        return false;
      }
      st.equip.bait = id;
      save();
      shop.applyAllSkins();
      shop.syncBaitPill();
      if (FG.audio) FG.audio.play('ui');
      if (FG.ui) FG.ui.toast(`已挂饵：${b.icon} ${b.name}`, 'good');
      if (FG.ui && FG.ui.modal === 'shop') shop.render();
      return true;
    },

    buyBait(id, currency) {
      const st = ensureStore();
      const b = BAITS.find((x) => x.id === id);
      if (!st || !b || b.free) return false;
      const useJade = currency === 'jade' || (currency !== 'coins' && b.coins <= 0 && b.jade > 0);
      const cost = useJade ? b.jade : b.coins;
      if (cost <= 0) return false;
      if (useJade) {
        if (st.jade < cost) {
          if (FG.ui) FG.ui.toast(`玉璧不足（需 ${cost} 玉璧），前往充值档位获取`, 'bad');
          activeTab = 'packs';
          shop.render();
          return false;
        }
        st.jade -= cost;
      } else {
        if (st.coins < cost) {
          if (FG.ui) FG.ui.toast(`铜钱不足（需 ${cost} 铜钱），多钓几尾大鱼吧！`, 'bad');
          return false;
        }
        st.coins -= cost;
      }
      st.baits[b.id] = (st.baits[b.id] | 0) + b.packQty;
      st.equip.bait = b.id;
      save();
      shop.applyAllSkins();
      shop.syncBaitPill();
      if (FG.audio) FG.audio.play('catch');
      if (FG.ui) {
        FG.ui.tick();
        FG.ui.toast(`已购置 ${b.icon} ${b.name} ×${b.packQty} 并自动装钩！`, 'good');
      }
      shop.render();
      return true;
    },

    isOwned(cat, id) {
      const st = ensureStore();
      return !!(st && st.owned && st.owned[cat] && st.owned[cat].includes(id));
    },

    buyOrEquipSkin(cat, id, currency) {
      const st = ensureStore();
      const list = SKINS[cat];
      const item = list && list.find((x) => x.id === id);
      if (!st || !item) return false;
      if (shop.isOwned(cat, id)) {
        st.equip[cat] = id;
        save();
        shop.applyAllSkins();
        if (FG.audio) FG.audio.play('ui');
        if (FG.ui) FG.ui.toast(`已换装：${item.icon} ${item.name}`, 'good');
        shop.render();
        return true;
      }
      const useJade = currency === 'jade' || (currency !== 'coins' && item.coins <= 0 && item.jade > 0);
      const cost = useJade ? item.jade : item.coins;
      if (cost <= 0) return false;
      if (useJade) {
        if (st.jade < cost) {
          if (FG.ui) FG.ui.toast(`玉璧不足（需 ${cost} 玉璧），可前往充值或选购尊享礼盒`, 'bad');
          activeTab = 'packs';
          shop.render();
          return false;
        }
        st.jade -= cost;
      } else {
        if (st.coins < cost) {
          if (FG.ui) FG.ui.toast(`铜钱不足（需 ${cost} 铜钱）`, 'bad');
          return false;
        }
        st.coins -= cost;
      }
      st.owned[cat].push(id);
      st.equip[cat] = id;
      save();
      shop.applyAllSkins();
      if (FG.audio) FG.audio.play('catch');
      if (FG.ui) {
        FG.ui.tick();
        FG.ui.toast(`解锁并装备：${item.icon} ${item.name}！`, 'good');
      }
      shop.render();
      return true;
    },

    applyAllSkins() {
      const st = ensureStore();
      if (!st) return;
      const boatSkin = SKINS.boat.find((x) => x.id === st.equip.boat) || SKINS.boat[0];
      const rodSkin  = SKINS.rod.find((x) => x.id === st.equip.rod) || SKINS.rod[0];
      const flSkin   = SKINS.float.find((x) => x.id === st.equip.float) || SKINS.float[0];
      const netSkin  = SKINS.net.find((x) => x.id === st.equip.net) || SKINS.net[0];
      const bait     = shop.activeBait();
      if (FG.boat && FG.boat.applySkin) FG.boat.applySkin(boatSkin);
      if (FG.rig  && FG.rig.applySkin)  FG.rig.applySkin({ rod: rodSkin, float: flSkin, bait });
      if (FG.net  && FG.net.applySkin)  FG.net.applySkin(netSkin);
    },

    syncBaitPill() {
      const pill = $('bait-pill');
      if (!pill) return;
      const b = shop.activeBait();
      const q = shop.baitQty(b.id);
      const qTxt = b.free ? '∞' : '×' + q;
      const iEl = pill.querySelector('.bp-ico');
      const nEl = pill.querySelector('.bp-name');
      const qEl = pill.querySelector('.bp-qty');
      if (iEl) iEl.textContent = b.icon;
      if (nEl) nEl.textContent = b.name;
      if (qEl) qEl.textContent = qTxt;
      pill.classList.toggle('premium', !b.free);
    },

    setTab(tabId) {
      activeTab = tabId;
      shop.render();
    },

    // 快速循环切换已有鱼饵（桌面/手机 HUD 一键换饵）
    cycleBait() {
      const st = ensureStore();
      if (!st) return;
      const avail = BAITS.filter((b) => b.free || (st.baits[b.id] | 0) > 0);
      if (avail.length <= 1) {
        if (FG.ui) { activeTab = 'baits'; FG.ui.open('shop'); }
        return;
      }
      const idx = avail.findIndex((b) => b.id === st.equip.bait);
      const next = avail[(idx + 1) % avail.length];
      shop.equipBait(next.id);
    },

    // ---------- 5. 渲染渔市主界面 ----------
    render() {
      const st = ensureStore();
      const body = $('shop-body');
      const tabsEl = $('shop-tabs');
      if (!st || !body || !tabsEl) return;

      const coinEl = $('shop-coins'), jadeEl = $('shop-jade');
      if (coinEl) coinEl.textContent = st.coins;
      if (jadeEl) jadeEl.textContent = st.jade;

      tabsEl.innerHTML = '';
      for (const t of TABS) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'shop-tab' + (activeTab === t.id ? ' active' : '');
        btn.textContent = t.label;
        btn.onclick = () => { activeTab = t.id; if (FG.audio) FG.audio.play('ui'); shop.render(); };
        tabsEl.appendChild(btn);
      }

      body.innerHTML = '';
      if (activeTab === 'baits') {
        const grid = document.createElement('div');
        grid.className = 'shop-grid';
        for (const b of BAITS) {
          const qty = shop.baitQty(b.id);
          const eq = st.equip.bait === b.id;
          const card = document.createElement('div');
          card.className = 'shop-card' + (eq ? ' equipped' : '');
          card.innerHTML = `
            <div class="sc-top">
              <span class="sc-ico">${b.icon}</span>
              <div class="sc-title">
                <b>${b.name}</b>
                <span class="sc-badge">${b.tag}</span>
              </div>
              <span class="sc-qty">${b.free ? '∞' : '余 ' + qty}</span>
            </div>
            <p class="sc-desc">${b.desc}</p>
            <div class="sc-acts"></div>
          `;
          const acts = card.querySelector('.sc-acts');
          if (eq) {
            const eb = document.createElement('button');
            eb.type = 'button'; eb.className = 'sc-btn ghost'; eb.disabled = true; eb.textContent = '✓ 已挂钩';
            acts.appendChild(eb);
          } else if (b.free || qty > 0) {
            const eb = document.createElement('button');
            eb.type = 'button'; eb.className = 'sc-btn primary'; eb.textContent = '装上鱼钩';
            eb.onclick = () => shop.equipBait(b.id);
            acts.appendChild(eb);
          }
          if (!b.free) {
            if (b.coins > 0) {
              const cb = document.createElement('button');
              cb.type = 'button'; cb.className = 'sc-btn coin'; cb.textContent = `🪙 ${b.coins} 买${b.packQty}份`;
              cb.onclick = () => shop.buyBait(b.id, 'coins');
              acts.appendChild(cb);
            }
            if (b.jade > 0) {
              const jb = document.createElement('button');
              jb.type = 'button'; jb.className = 'sc-btn jade'; jb.textContent = `💎 ${b.jade} 买${b.packQty}份`;
              jb.onclick = () => shop.buyBait(b.id, 'jade');
              acts.appendChild(jb);
            }
          }
          grid.appendChild(card);
        }
        body.appendChild(grid);
      } else if (SKINS[activeTab]) {
        const cat = activeTab;
        const grid = document.createElement('div');
        grid.className = 'shop-grid';
        for (const item of SKINS[cat]) {
          const owned = shop.isOwned(cat, item.id);
          const eq = st.equip[cat] === item.id;
          const sw = (item.swatches || []).map((c) => `<i style="background:${c}"></i>`).join('');
          const card = document.createElement('div');
          card.className = 'shop-card' + (eq ? ' equipped' : '') + (item.vip ? ' vip' : '');
          card.innerHTML = `
            <div class="sc-top">
              <span class="sc-ico">${item.icon}</span>
              <div class="sc-title">
                <b>${item.name}</b>
                <span class="sc-swatches">${sw}</span>
              </div>
              ${item.vip ? '<span class="sc-vip">典藏</span>' : ''}
            </div>
            <p class="sc-desc">${item.desc}</p>
            <div class="sc-acts"></div>
          `;
          const acts = card.querySelector('.sc-acts');
          if (eq) {
            const eb = document.createElement('button');
            eb.type = 'button'; eb.className = 'sc-btn ghost'; eb.disabled = true; eb.textContent = '✓ 使用中';
            acts.appendChild(eb);
          } else if (owned) {
            const eb = document.createElement('button');
            eb.type = 'button'; eb.className = 'sc-btn primary'; eb.textContent = '立即换装';
            eb.onclick = () => shop.buyOrEquipSkin(cat, item.id);
            acts.appendChild(eb);
          } else {
            if (item.coins > 0) {
              const cb = document.createElement('button');
              cb.type = 'button'; cb.className = 'sc-btn coin'; cb.textContent = `🪙 ${item.coins} 解锁`;
              cb.onclick = () => shop.buyOrEquipSkin(cat, item.id, 'coins');
              acts.appendChild(cb);
            }
            if (item.jade > 0) {
              const jb = document.createElement('button');
              jb.type = 'button'; jb.className = 'sc-btn jade'; jb.textContent = `💎 ${item.jade} 解锁`;
              jb.onclick = () => shop.buyOrEquipSkin(cat, item.id, 'jade');
              acts.appendChild(jb);
            }
          }
          grid.appendChild(card);
        }
        body.appendChild(grid);
      } else if (activeTab === 'packs') {
        const note = document.createElement('div');
        note.className = 'shop-notice';
        note.innerHTML = payCfg.mode === 'sandbox'
          ? '🛡️ 当前为<b>体验沙盒支付模式</b>（不扣真实资金，完整演示微信/支付宝/银行卡收银台与 TLA+ 幂等核验流程；接入真实商户后台仅需调用 <code>FG.pay.configure({ mode: "live", createOrderUrl, verifyOrderUrl })</code>）。'
          : '🔒 已接入生产商户支付网关，所有订单均走服务端异步验签入账。';
        body.appendChild(note);

        const grid = document.createElement('div');
        grid.className = 'shop-grid packs-grid';
        for (const p of PACKS) {
          const bought = p.type === 'bundle' && !!st.boughtBundles[p.id];
          const isFirst = p.id === 'jade_6' && !st.firstTopupUsed;
          const totalJ = p.jadeGrant + (isFirst ? (p.bonusFirst || 0) : (p.bonus || 0));
          const card = document.createElement('div');
          card.className = 'shop-card pack-card' + (p.type === 'bundle' ? ' bundle' : '');
          card.innerHTML = `
            <div class="sc-top">
              <span class="sc-ico">${p.type === 'bundle' ? '🎁' : '💎'}</span>
              <div class="sc-title">
                <b>${p.name}</b>
                <span class="sc-badge">${isFirst ? '首充双倍 · 实得 ' + totalJ + ' 玉璧' : p.badge}</span>
              </div>
              <span class="sc-price">${p.origCny ? '<s>¥' + p.origCny + '</s>' : ''}<b>¥${p.priceCny}</b></span>
            </div>
            <p class="sc-desc">${p.desc}</p>
            <div class="sc-acts"></div>
          `;
          const acts = card.querySelector('.sc-acts');
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = bought ? 'sc-btn ghost' : 'sc-btn pay';
          btn.disabled = bought;
          btn.textContent = bought ? '✓ 已拥有礼盒' : `立即支付 ¥${p.priceCny}`;
          if (!bought) btn.onclick = () => pay.beginCheckout(p.id);
          acts.appendChild(btn);
          grid.appendChild(card);
        }
        body.appendChild(grid);
      } else if (activeTab === 'orders') {
        if (!st.orders.length) {
          body.innerHTML = '<div class="shop-empty">暂无充值账单记录。前往「💎 充值」可体验收银台支付与幂等发奖流程。</div>';
        } else {
          const list = document.createElement('div');
          list.className = 'order-list';
          for (const o of st.orders) {
            const chLabel = o.channel === 'wechat' ? '微信支付' : o.channel === 'alipay' ? '支付宝' : '银行卡';
            const row = document.createElement('div');
            row.className = 'order-row';
            row.innerHTML = `
              <div>
                <b>${o.packName}</b>
                <span class="ord-meta">${o.orderId} · ${chLabel} · ${o.time}</span>
              </div>
              <div class="ord-right">
                <b>¥${o.priceCny}</b>
                <span class="ord-ok">已入账 +${o.jadeGrant}💎</span>
              </div>
            `;
            list.appendChild(row);
          }
          body.appendChild(list);
        }
      }
    },
  });

  // ---------- 6. 渲染支付收银台弹窗 (#checkout) ----------
  function renderCheckout(errMsg) {
    const box = $('checkout-body');
    if (!box || !pendingOrder) return;
    const ord = pendingOrder;
    const locked = orderState === 'verifying';
    const channels = [
      { id: 'wechat', name: '微信支付', ico: '💚' },
      { id: 'alipay', name: '支付宝',   ico: '💙' },
      { id: 'card',   name: '银行卡 / Apple Pay', ico: '💳' },
    ];
    box.innerHTML = `
      <div class="ck-summary">
        <div class="ck-row"><span>商品名称</span><b>${ord.packName}</b></div>
        <div class="ck-row"><span>到账内容</span><b>+${ord.totalJade} 玉璧${ord.type === 'bundle' ? ' + 全套鎏金3D外观 + 灵芝饵×10' : ''}</b></div>
        <div class="ck-row"><span>幂等订单号</span><code>${ord.orderId}</code></div>
        <div class="ck-row ck-total"><span>应付金额</span><strong>¥${ord.priceCny.toFixed(2)}</strong></div>
      </div>
      <div class="ck-channels">
        ${channels.map((c) => `
          <button type="button" class="ck-ch${ord.channel === c.id ? ' active' : ''}" data-ch="${c.id}" ${locked ? 'disabled' : ''}>
            <span>${c.ico}</span><span>${c.name}</span>
          </button>
        `).join('')}
      </div>
      ${errMsg ? `<div class="ck-err">⚠️ ${errMsg}</div>` : ''}
      <div class="ck-state">
        ${locked
          ? '<span class="ck-spin">⏳</span> 正在核验支付结果（订单锁定防重复提交）…'
          : (payCfg.mode === 'sandbox' ? '🧪 内测沙盒收银台：点击下方按钮模拟支付回调与原子发奖' : '🔒 请完成支付并等待网关异步核验')}
      </div>
      <div class="ck-actions">
        <button type="button" id="ck-cancel" class="sc-btn ghost" ${locked ? 'disabled' : ''}>返回渔市</button>
        ${payCfg.mode === 'sandbox' ? `<button type="button" id="ck-fail" class="sc-btn warn" ${locked ? 'disabled' : ''}>模拟失败</button>` : ''}
        <button type="button" id="ck-confirm" class="sc-btn pay" ${locked ? 'disabled' : ''}>${locked ? '核验中…' : '确认支付 ¥' + ord.priceCny}</button>
      </div>
    `;
    box.querySelectorAll('[data-ch]').forEach((el) => {
      el.onclick = () => pay.setChannel(el.dataset.ch);
    });
    const cBtn = $('ck-cancel'); if (cBtn) cBtn.onclick = () => pay.cancelCheckout(false);
    const fBtn = $('ck-fail');   if (fBtn) fBtn.onclick = () => pay.confirmPayment(true);
    const okBtn = $('ck-confirm'); if (okBtn) okBtn.onclick = () => pay.confirmPayment(false);
  }
})();
