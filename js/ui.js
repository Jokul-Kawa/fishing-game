// 界面：HUD、提示、渔获卡片、图鉴、本地存档
(function () {
  const $ = (id) => document.getElementById(id);
  const KEY = 'fg_fishing_v1';

  const store = (FG.store = {
    count: 0, coins: 0, jade: 0, dex: {},
    baits: {}, owned: { boat: ['classic'], rod: ['classic'], float: ['classic'], net: ['classic'] },
    equip: { bait: 'worm', boat: 'classic', rod: 'classic', float: 'classic', net: 'classic' },
    orders: [], orderSeq: 0, boughtBundles: {}, firstTopupUsed: false,
  });
  try {
    const d = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (d && typeof d === 'object') {
      store.count = d.count | 0;
      store.coins = Math.max(0, d.coins | 0);
      store.jade = Math.max(0, d.jade | 0);
      store.dex = d.dex || {};
      if (d.baits && typeof d.baits === 'object') store.baits = d.baits;
      if (d.owned && typeof d.owned === 'object') store.owned = d.owned;
      if (d.equip && typeof d.equip === 'object') store.equip = d.equip;
      if (Array.isArray(d.orders)) store.orders = d.orders;
      if (typeof d.orderSeq === 'number') store.orderSeq = d.orderSeq | 0;
      if (d.boughtBundles && typeof d.boughtBundles === 'object') store.boughtBundles = d.boughtBundles;
      store.firstTopupUsed = !!d.firstTopupUsed;
    }
  } catch (e) { /* 无法读取存档时从零开始 */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch (e) { /* 忽略 */ } };
  FG.saveStore = save;

  const fmtW = (w) => (w < 1 ? Math.round(w * 1000) + ' g' : w.toFixed(2) + ' kg');
  let lastHint = null, lastAlert = false, fightOn = false, powerOn = false;

  // ---------- 渔获卡片：鱼按真实体长缩放，下方配一把同比例的卷尺 ----------
  const CW = 360, CH = 200; // 卡片画布的逻辑尺寸（实际像素按 canvas.width 自动换算倍率）
  // 真实体长 → 画面长度：单调增长，大鱼适当压缩（约 16 cm → 65 px，150 cm → 320 px）
  const cardPx = (len) => Math.max(56, Math.min(320, 330 * Math.pow(len / 160, 0.7)));

  function drawRuler(g, rx, ry, ppc, len) {
    const major = [1, 2, 5, 10, 20, 25, 50, 100].find((m) => m * ppc >= 24) || 100;
    const minor = [1, 2, 5, 10, 20].find((m) => major % m === 0 && m * ppc >= 4) || major;
    let cm = Math.ceil(len / major) * major;
    if ((cm - len) * ppc < 10 && (cm + major) * ppc <= 344) cm += major;
    const w = cm * ppc, h = 20;
    // 尺身：黄色钢卷尺
    const bg = g.createLinearGradient(0, ry, 0, ry + h);
    bg.addColorStop(0, '#f6dc7c'); bg.addColorStop(0.5, '#e8c552'); bg.addColorStop(1, '#c9a43a');
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(rx + 1, ry + 2, w, h);
    g.fillStyle = bg; g.fillRect(rx, ry, w, h);
    g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(rx, ry, w, 1.5);
    // 刻度与数字
    g.strokeStyle = '#2a2108'; g.fillStyle = '#2a2108'; g.lineWidth = 1;
    g.font = '600 9.5px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    for (let v = 0; v <= cm + 1e-6; v += minor) {
      const x = Math.round(rx + v * ppc) + 0.5, isMaj = Math.abs(v % major) < 1e-6, isMid = !isMaj && Math.abs(v % (major / 2)) < 1e-6;
      const th = isMaj ? 9 : isMid ? 6.5 : 4;
      g.lineWidth = isMaj ? 1.2 : 0.8;
      g.beginPath(); g.moveTo(x, ry); g.lineTo(x, ry + th); g.stroke();
      if (isMaj && v > 0) { // 尺子末端的数字往里收，不出尺身
        const end = v > cm - minor / 2;
        g.textAlign = end ? 'right' : 'center'; g.fillText(String(v), end ? x - 2.5 : x, ry + h - 2.5);
      }
    }
    g.textAlign = 'left'; g.font = '600 8px system-ui, sans-serif';
    g.fillStyle = 'rgba(42,33,8,0.7)'; g.fillText('cm', rx + 3, ry + h - 3);
    // 0 点的金属挂钩
    g.fillStyle = '#9aa0a6'; g.fillRect(rx - 4, ry - 2, 4, h + 4);
    g.fillStyle = 'rgba(255,255,255,0.5)'; g.fillRect(rx - 4, ry - 2, 1.2, h + 4);
    // 鱼尾所在位置的标记
    const mx = rx + len * ppc;
    g.fillStyle = '#d6402f'; g.beginPath(); g.moveTo(mx, ry + 1); g.lineTo(mx - 4, ry - 6); g.lineTo(mx + 4, ry - 6); g.closePath(); g.fill();
    return w;
  }

  function drawCardFish(cv, c) {
    const sp = c.sp, g = cv.getContext('2d'), S = cv.width / CW;
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cv.width, cv.height);
    g.setTransform(S, 0, 0, S, 0, 0);
    if (sp.junk) { // 杂物不配尺子，居中摆放
      const L = 170, b = FG.fish.bounds(sp, L);
      FG.fish.draw(g, sp, CW / 2 - (b[0] + b[2]) / 2, CH / 2 - (b[1] + b[3]) / 2, L, 0);
      return;
    }
    const px = cardPx(c.len), ppc = px / c.len, ry = CH - 28;
    const ph = FG.fish3 && FG.fish3.photoSprite ? FG.fish3.photoSprite(sp.id) : null;
    const b = ph ? null : FG.fish.bounds(sp, px);
    // 先估算尺子长度以便居中
    const major = [1, 2, 5, 10, 20, 25, 50, 100].find((m) => m * ppc >= 24) || 100;
    let cm = Math.ceil(c.len / major) * major;
    if ((cm - c.len) * ppc < 10 && (cm + major) * ppc <= 344) cm += major;
    const rx = Math.round((CW - cm * ppc) / 2), cx = rx + px / 2;
    const top = 6, bot = ry - 10;
    let cy, phSc = 1, phX = 0, phY = 0;
    if (ph) {
      phSc = px / ((ph.L1 - ph.L0) * ph.W);
      const visH = (ph.box[3] - ph.box[1]) * phSc;
      // 极高体鱼若超出画布上下边界，按比例同步收尺子不太好，而是先确保上下留白（实际 320px 下高度均 < 145px）
      const visMidY = ((ph.box[1] + ph.box[3]) * 0.5) * phSc;
      cy = Math.max(top + visH * 0.5, Math.min(bot - visH * 0.5, (top + bot) * 0.5));
      phX = rx - ph.L0 * ph.W * phSc;
      phY = cy - visMidY;
    } else {
      cy = Math.max(top - b[1], Math.min(bot - b[3], (top + bot) / 2 - (b[1] + b[3]) / 2));
    }
    if (c.tier === 3) { // 巨物：背后一圈金色光芒（椭圆、向外渐隐，不碰到画布边）
      const Rx = Math.min(CW / 2 - 4, Math.max(px * 0.6 + 30, 100)), Ry = Math.min(cy - 2, ry - cy, 92);
      g.save(); g.translate(cx, cy); g.scale(1, Ry / Rx);
      const gr = g.createRadialGradient(0, 0, 0, 0, 0, Rx);
      gr.addColorStop(0, 'rgba(255,214,110,0.42)'); gr.addColorStop(0.5, 'rgba(255,190,80,0.14)'); gr.addColorStop(1, 'rgba(255,190,80,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(0, 0, Rx, 0, 7); g.fill();
      const rg = g.createRadialGradient(0, 0, Rx * 0.15, 0, 0, Rx);
      rg.addColorStop(0, 'rgba(255,230,150,0.2)'); rg.addColorStop(1, 'rgba(255,230,150,0)');
      g.fillStyle = rg;
      for (let i = 0; i < 16; i++) { g.rotate((Math.PI * 2) / 16); g.beginPath(); g.moveTo(0, 0); g.lineTo(Rx, -Rx * 0.06); g.lineTo(Rx, Rx * 0.06); g.closePath(); g.fill(); }
      g.restore();
    }
    // 鱼头、鱼尾到尺子的虚线引导
    g.save(); g.setLineDash([3, 3]); g.strokeStyle = 'rgba(255,255,255,0.28)'; g.lineWidth = 1;
    [rx, rx + px].forEach((x) => { g.beginPath(); g.moveTo(Math.round(x) + 0.5, cy); g.lineTo(Math.round(x) + 0.5, ry - 1); g.stroke(); });
    g.restore();
    if (ph) {
      g.save();
      g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
      g.shadowColor = 'rgba(0,0,0,0.42)'; g.shadowBlur = 10; g.shadowOffsetY = 4;
      g.drawImage(ph.cv, phX, phY, ph.W * phSc, ph.H * phSc);
      g.restore();
    } else {
      FG.fish.draw(g, sp, cx, cy, px, 0);
    }
    drawRuler(g, rx, ry, ppc, c.len);
  }

  const ui = (FG.ui = {
    modal: null,

    init() {
      $('btn-dex').onclick = () => ui.toggle('dex');
      $('btn-help').onclick = () => ui.toggle('help');
      $('btn-speed').onclick = () => ui.toggleSpeed();
      $('btn-weather').onclick = () => { if (FG.game && FG.game.state === 'title') return; FG.env.nextWeather(); FG.audio.play('ui'); };
      $('btn-mute').onclick = () => ui.toggleMute();
      const sBtn = $('btn-shop');
      if (sBtn) sBtn.onclick = () => ui.toggle('shop');
      const jBtn = $('st-jade-btn');
      if (jBtn) jBtn.onclick = () => { if (FG.shop) FG.shop.setTab('packs'); ui.open('shop'); };
      const topupBtn = $('btn-shop-topup');
      if (topupBtn) topupBtn.onclick = () => { if (FG.shop) FG.shop.setTab('packs'); };
      const bPill = $('bait-pill');
      if (bPill) bPill.onclick = () => {
        if (FG.game && FG.game.state === 'title') return;
        if (ui.modal) return;
        FG.audio.init();
        if (FG.shop) FG.shop.cycleBait();
      };
      // 手机端折叠快捷抽屉（点击 ☰ 展开/收起，点选任意项自动收起）
      const moreBtn = $('btn-more'), drawer = $('mob-drawer');
      const closeDrawer = () => { if (drawer) drawer.classList.add('hidden'); if (moreBtn) moreBtn.classList.remove('on'); };
      ui.closeDrawer = closeDrawer;
      if (moreBtn && drawer) {
        moreBtn.onclick = (e) => {
          e.stopPropagation();
          if (FG.game && FG.game.state === 'title') return;
          const open = drawer.classList.toggle('hidden') === false;
          moreBtn.classList.toggle('on', open);
          FG.audio.play('ui');
        };
        drawer.querySelectorAll('[data-proxy]').forEach((el) => {
          el.onclick = (e) => {
            e.stopPropagation();
            closeDrawer();
            const target = $(el.dataset.proxy);
            if (target) target.click();
          };
        });
        document.addEventListener('pointerdown', (e) => {
          if (!drawer.classList.contains('hidden') && !drawer.contains(e.target) && e.target !== moreBtn) closeDrawer();
        });
      }
      const qBtn = $('btn-qual');
      if (qBtn && FG.r3 && FG.r3.cycleQuality) {
        const syncQ = () => {
          const lb = (FG.r3.preset && FG.r3.preset.label) || '高';
          qBtn.textContent = lb;
          const mq = $('mob-qual-lbl'); if (mq) mq.textContent = lb;
        };
        syncQ();
        qBtn.onclick = () => {
          const p = FG.r3.cycleQuality();
          syncQ();
          const desc = p.id === 'high' ? '高（精细光影）' : p.id === 'med' ? '中（均衡流畅）' : '低（极致省电）';
          ui.toast('画质：' + desc);
          FG.audio.play('ui');
        };
      } else if (qBtn) {
        qBtn.classList.add('hidden');
      }
      const rBtn = $('btn-row');
      if (rBtn && FG.boat) {
        rBtn.onclick = () => {
          if (FG.game && FG.game.state === 'title') return;
          if (ui.modal) return;
          FG.audio.init();
          FG.audio.play('ui');
          FG.boat.toggleFreeRow();
        };
      } else if (rBtn) {
        rBtn.classList.add('hidden');
      }
      const bBtn = $('btn-boat');
      if (bBtn && FG.boat) {
        bBtn.onclick = () => ui.toggle('spots');
        const skipBtn = $('btn-voy-skip');
        if (skipBtn) skipBtn.onclick = () => { FG.boat.skip(); FG.audio.play('ui'); };
        const fishBtn = $('btn-row-fish');
        if (fishBtn) fishBtn.onclick = () => { FG.audio.init(); FG.audio.play('ui'); FG.boat.toggleFreeRow(); };
        const dockBtn = $('btn-row-dock');
        if (dockBtn) dockBtn.onclick = () => { FG.audio.init(); FG.audio.play('ui'); FG.boat.dockAtPier(); };
        const mini = $('minimap');
        if (mini) mini.onclick = () => ui.toggle('spots');
      } else if (bBtn) {
        bBtn.classList.add('hidden');
      }
      if (FG.r3 && FG.r3.isMobile) {
        const tips = document.querySelector('#title .tips');
        if (tips) tips.textContent = '滑动湖面环顾 · 按住右下角按钮抛竿 · 建议开启声音';
        const ctip = document.querySelector('.card-tip');
        if (ctip) ctip.textContent = '滑动可旋转赏鱼 · 轻点收下继续';
      }
      document.querySelectorAll('[data-close]').forEach((b) => (b.onclick = () => ui.close()));
      document.querySelectorAll('.modal').forEach((m) => m.addEventListener('pointerdown', (e) => { if (e.target === m) ui.close(); }));
      // 桌面端点击卡片直接继续；手机端由 game.js 区分「拖动旋转看鱼」和「轻点收下」
      if (!(FG.r3 && FG.r3.isMobile)) $('card').addEventListener('pointerdown', () => FG.game.press());

      FG.on('weather', (id) => { const w = FG.env.WEATHERS[id]; if (FG.game.state !== 'title') ui.toast(`天气转为 ${w.icon} ${w.name}`); });
      FG.on('newday', (d) => ui.toast(`第 ${d} 天 · ${FG.env.season.name}季来临`));
      ui.tick();
    },

    // 手机端右下角主操作钮动态状态同步
    setAction(mode, ico, txt, prog) {
      const btn = $('btn-action');
      if (!btn) return;
      if (btn._m !== mode) { btn._m = mode; btn.dataset.mode = mode; }
      const iEl = btn.querySelector('.act-ico'), tEl = btn.querySelector('.act-txt');
      if (iEl && iEl.textContent !== ico) iEl.textContent = ico;
      if (tEl && tEl.textContent !== txt) tEl.textContent = txt;
      btn.style.setProperty('--p', ((prog || 0) * 100).toFixed(1));
    },

    show() { $('hud').classList.remove('hidden'); },

    hint(text, alert) {
      if (text === lastHint && !!alert === lastAlert) return;
      lastHint = text; lastAlert = !!alert;
      const el = $('hint'); el.textContent = text || ''; el.classList.toggle('alert', !!alert);
    },

    toast(text, cls) {
      const el = document.createElement('div');
      el.className = 'toast' + (cls ? ' ' + cls : '');
      el.textContent = text;
      const box = $('toasts'); box.appendChild(el);
      while (box.children.length > 3) box.removeChild(box.firstChild);
      setTimeout(() => el.remove(), 3300);
    },

    setPower(v) {
      const on = v !== null;
      if (on !== powerOn) { powerOn = on; $('power').classList.toggle('hidden', !on); }
      if (on) $('power-fill').style.width = (v * 100).toFixed(1) + '%';
    },

    // o: { tension 0~1, frac 剩余距离比例, dist 米, danger }
    setFight(o) {
      const on = !!o;
      if (on !== fightOn) { fightOn = on; $('fight').classList.toggle('hidden', !on); }
      if (!on) return;
      $('tension-mark').style.left = (Math.min(1, o.tension) * 100).toFixed(1) + '%';
      $('dist-fill').style.width = (Math.max(0, Math.min(1, o.frac)) * 100).toFixed(1) + '%';
      $('dist-text').textContent = o.dist.toFixed(1) + ' m';
      $('fight').classList.toggle('danger', !!o.danger);
      if (o.stamina != null) {
        $('fstam-fill').style.width = (Math.max(0, Math.min(1, o.stamina)) * 100).toFixed(1) + '%';
        const ph = o.phase === 'run' ? '冲' : o.phase === 'shake' ? '甩头' : '歇';
        if ($('fphase').textContent !== ph) { $('fphase').textContent = ph; $('fphase').className = 'ph-' + (o.phase || 'rest'); }
      }
    },

    // 记录渔获，返回是否新发现 / 新纪录
    record(c) {
      const id = c.sp.id, e = store.dex[id];
      const isNew = !e, isRecord = !!e && c.weight > e.best;
      store.dex[id] = { n: (e ? e.n : 0) + 1, best: Math.max(e ? e.best : 0, c.weight) };
      store.count++; store.coins += c.value;
      save(); ui.tick();
      return { isNew, isRecord };
    },

    showCard(c, info) {
      const sp = c.sp, rar = FG.fish.rarOf(sp), card = $('card');
      card.style.setProperty('--rar', rar.color);
      const tag = $('card-tag');
      tag.textContent = info.isNew ? '新发现！' : '新纪录！';
      tag.classList.toggle('hidden', !(info.isNew || info.isRecord));
      $('card-rar').textContent = rar.name;
      // 体型档位：同种里按重量分小 / 中 / 大 / 巨物
      const tier = sp.junk ? -1 : FG.fish.tierOf(c.k);
      const tg = $('card-tier');
      if (tier >= 0) { const T = FG.fish.TIERS[tier]; tg.textContent = T.name; tg.className = 'tier ' + T.cls; }
      else tg.className = 'tier hidden';
      card.querySelector('.card-inner').classList.toggle('giant', tier === 3);
      $('card-name').textContent = sp.name;
      $('card-data').innerHTML = `<span>重量 <b>${fmtW(c.weight)}</b></span>` +
        (sp.junk ? '' : `<span>体长 <b>${c.len.toFixed(0)} cm</b></span>`) + `<span>价值 <b>+${c.value}</b></span>`;
      $('card-desc').textContent = sp.desc || '';
      drawCardFish($('card-fish'), { ...c, tier });
      const tBox = $('toasts'); if (tBox) tBox.innerHTML = '';
      card.classList.remove('hidden');
    },
    hideCard() { $('card').classList.add('hidden'); },

    renderDex() {
      const grid = $('dex-grid'), all = FG.fish.SPECIES;
      grid.innerHTML = '';
      let known = 0;
      for (const sp of all) {
        const e = store.dex[sp.id], rar = FG.fish.rarOf(sp);
        if (e) known++;
        const cell = document.createElement('div');
        cell.className = 'dex-cell' + (e ? '' : ' unknown');
        if (e) cell.style.setProperty('--rar', rar.color);
        // 图鉴里统一尺寸展示（2 倍像素，保证清晰），3D 版优先用真实鱼写真抠图，2D 版与杂物回退程序彩绘
        const cv = document.createElement('canvas'); cv.width = 440; cv.height = 220;
        const g = cv.getContext('2d'); g.setTransform(2, 0, 0, 2, 0, 0);
        const ph = !sp.junk && FG.fish3 && FG.fish3.photoSprite ? FG.fish3.photoSprite(sp.id) : null;
        if (ph) {
          const [bx0, by0, bx1, by1] = ph.box, bw = bx1 - bx0, bh = by1 - by0;
          const sc = Math.min(198 / bw, 94 / bh);
          const dw = bw * sc, dh = bh * sc;
          g.save(); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
          if (e) { g.shadowColor = 'rgba(0,0,0,0.38)'; g.shadowBlur = 6; g.shadowOffsetY = 2; }
          g.drawImage(e ? ph.cv : ph.sil, bx0, by0, bw, bh, 110 - dw / 2, 55 - dh / 2, dw, dh);
          g.restore();
        } else {
          const L0 = sp.junk ? 112 : 158, b = FG.fish.bounds(sp, L0);
          const f = Math.min(1, 98 / (b[3] - b[1]), 208 / (b[2] - b[0]));
          FG.fish.draw(g, sp, 110 - ((b[0] + b[2]) / 2) * f, 55 - ((b[1] + b[3]) / 2) * f, L0 * f, 0, !e);
        }
        cell.appendChild(cv);
        const add = (cls, text) => { const d = document.createElement('div'); d.className = cls; d.textContent = text; cell.appendChild(d); };
        add('nm', e ? sp.name : '？？？');
        add('rr', rar.name);
        if (e) add('st', `最大 ${fmtW(e.best)} · 共 ${e.n} 次`);
        add('ht', (e ? '' : '线索：') + sp.hint);
        grid.appendChild(cell);
      }
      $('dex-progress').textContent = `已发现 ${known} / ${all.length}`;
    },

    // 乘舟航行浮动进度栏
    setVoyage(info) {
      const el = $('voyage');
      if (!el) return;
      const on = !!info;
      if (el._on !== on) { el._on = on; el.classList.toggle('hidden', !on); }
      if (!on) return;
      const lbl = info.phase === 'boarding' ? `🥾 正在登舟 · 前往 ${info.destIcon} ${info.destName}`
        : info.phase === 'disembarking' ? `🪵 正在靠岸上桥 · ${info.destName}`
        : `🚣 正划向 ${info.destIcon} ${info.destName}`;
      const tEl = $('voy-title'), dEl = $('voy-dist'), fEl = $('voy-fill');
      if (tEl && tEl.textContent !== lbl) tEl.textContent = lbl;
      const dTxt = info.phase === 'boarding' ? '准备解缆' : info.phase === 'disembarking' ? '即将靠岸' : `剩余 ${info.distLeft} m`;
      if (dEl && dEl.textContent !== dTxt) dEl.textContent = dTxt;
      if (fEl) {
        const pw = (info.frac * 100).toFixed(1) + '%';
        if (fEl._w !== pw) { fEl._w = pw; fEl.style.width = pw; }
      }
    },

    // 自由划船状态栏、浅滩/偏航导航提示、按钮图标与手机虚拟摇杆/转向钮同步（带变更缓存避免每帧 DOM 抖动）
    setRowBar(bt) {
      const bar = $('rowbar'), rBtn = $('btn-row'), joy = $('joy'), dock = $('btn-row-dock');
      const pill = $('bait-pill'), mTurn = $('mob-turn');
      if (!bt) return;
      const inFree = !!bt.freeRow && !bt.traveling;
      const inTransit = inFree || !!bt.traveling;
      if (bar && bar._on !== inFree) { bar._on = inFree; bar.classList.toggle('hidden', !inFree); }
      if (joy) {
        const showJoy = inFree && FG.r3 && FG.r3.isMobile;
        if (joy._on !== showJoy) { joy._on = showJoy; joy.classList.toggle('hidden', !showJoy); }
      }
      if (pill) {
        const gSt = FG.game && FG.game.state;
        const showPill = !inTransit && (gSt === 'idle' || gSt === 'waiting');
        if (pill._on !== showPill) { pill._on = showPill; pill.classList.toggle('hidden', !showPill); }
      }
      if (mTurn) {
        const gSt = FG.game && FG.game.state;
        const showTurn = !!(FG.r3 && FG.r3.isMobile && bt.onBoard && !inTransit && (gSt === 'idle' || gSt === 'waiting'));
        if (mTurn._on !== showTurn) { mTurn._on = showTurn; mTurn.classList.toggle('hidden', !showTurn); }
      }
      if (rBtn) {
        const ico = bt.freeRow ? '🎣' : '🚣';
        if (rBtn._ico !== ico) {
          rBtn._ico = ico; rBtn.textContent = ico;
          rBtn.classList.toggle('on', !!bt.freeRow);
          rBtn.title = bt.freeRow ? '停桨原地钓鱼 (E)' : bt.onBoard ? '起桨自由游湖 (E)' : '登舟自由游湖 (E)';
        }
      }
      if (!inFree) return;
      const eco = bt.ecoAt ? bt.ecoAt() : null;
      const spEl = $('row-spot'), spdEl = $('row-spd'), tipEl = $('row-tip');
      const sTxt = eco ? `🚣 自由游湖 · ${eco.nearest.icon} ${eco.nearest.name}` : '🚣 自由游湖';
      if (spEl && spEl._t !== sTxt) { spEl._t = sTxt; spEl.textContent = sTxt; }
      const kts = ((bt.speed || 0) * 0.85).toFixed(1) + ' 节';
      if (spdEl && spdEl._t !== kts) { spdEl._t = kts; spdEl.textContent = kts; }
      if (tipEl) {
        const nw = bt.navWarn;
        const msg = (nw && nw.msg) || 'W/S 前划与倒桨 · A/D 单桨转向 · Shift 加速 · 鼠标自由赏景 · E 停桨钓鱼 · V 打开航图';
        const lvl = (nw && nw.level) || '';
        if (tipEl._t !== msg || tipEl._l !== lvl) {
          tipEl._t = msg; tipEl._l = lvl;
          tipEl.textContent = msg;
          tipEl.className = 'row-tip' + (lvl ? ' ' + lvl : '');
        }
      }
      if (dock) {
        const canD = !!(bt.canDockPier && bt.canDockPier());
        if (dock._on !== canD) { dock._on = canD; dock.classList.toggle('hidden', !canD); }
      }
    },

    // ---------- 闭环山水湖泊底图预渲染 + 实时小地图 & 交互式全湖航图 ----------
    _mapBase: null,
    _ensureMapBase() {
      if (ui._mapBase) return ui._mapBase;
      const land = FG.land;
      if (!land || !land.lakeMapData) return null;
      const N = land.lakeMapSize || 512, src = land.lakeMapData;
      const cv = document.createElement('canvas'); cv.width = N; cv.height = N;
      const g = cv.getContext('2d'), img = g.createImageData(N, N), d = img.data;
      for (let j = 0; j < N; j++) {
        for (let i = 0; i < N; i++) {
          const k = (j * N + i) * 4;
          const dep = src[k] / 255;       // 0..1 水深
          const sd = (src[k + 1] - 128) / 128; // >0 陆地, <0 水域
          const eco = src[k + 2] / 255;   // 生态水色
          const h = src[k + 3] / 255;     // 地形高度
          let r, gr, b;
          if (sd <= 0) {
            // 水域：浅湾碧翠 → 中深湖青 → 深渊黛蓝 + 优雅等深线
            const contour = (Math.abs((dep * 7) % 1 - 0.5) < 0.045) ? 1.08 : 1.0;
            r = (26 + (1 - dep) * (28 + eco * 18)) * contour;
            gr = (82 + (1 - dep) * (54 + eco * 26)) * contour;
            b = (118 + (1 - dep) * (28 - eco * 10) + dep * 16) * contour;
            // 高辨识度水岸亮青白边线
            if (sd > -0.032) { r += 62; gr += 78; b += 66; }
          } else {
            // 陆地：带坡度阴影的温润青褐山水底色（与碧蓝水域形成鲜明对比）
            const hL = i > 0 ? src[(j * N + i - 1) * 4 + 3] / 255 : h;
            const hU = j > 0 ? src[((j - 1) * N + i) * 4 + 3] / 255 : h;
            const shade = 0.84 + Math.max(-0.22, Math.min(0.28, (h - hL) * 4.5 + (h - hU) * 4.5));
            r = (48 + h * 46) * shade;
            gr = (54 + h * 40) * shade;
            b = (34 + h * 26) * shade;
            if (sd < 0.024) { r += 44; gr += 38; b += 20; }
          }
          d[k] = Math.min(255, Math.max(0, r | 0));
          d[k + 1] = Math.min(255, Math.max(0, gr | 0));
          d[k + 2] = Math.min(255, Math.max(0, b | 0));
          d[k + 3] = 255;
        }
      }
      g.putImageData(img, 0, 0);
      ui._mapBase = cv;
      return cv;
    },

    _worldToCanvas(wx, wz, W, H, pad) {
      const B = (FG.land && FG.land.MAP_BOUNDS) || { x0: -620, x1: 620, z0: -820, z1: 240 };
      const u = (wx - B.x0) / (B.x1 - B.x0);
      const v = (wz - B.z0) / (B.z1 - B.z0);
      return [pad + u * (W - pad * 2), pad + v * (H - pad * 2)];
    },

    _drawLakeOverlay(cv, isFull) {
      const base = ui._ensureMapBase(), bt = FG.boat;
      if (!base || !bt || !cv) return;
      const g = cv.getContext('2d'), W = cv.width, H = cv.height;
      g.clearRect(0, 0, W, H);
      // 仅裁剪湖泊有效核心区 [-460..460, -680..90]，让地图紧凑饱满无多余外边距
      const B = FG.land.MAP_BOUNDS;
      const vx0 = -470, vx1 = 470, vz0 = -660, vz1 = 80;
      const sx = ((vx0 - B.x0) / (B.x1 - B.x0)) * base.width;
      const sy = ((vz0 - B.z0) / (B.z1 - B.z0)) * base.height;
      const sw = ((vx1 - vx0) / (B.x1 - B.x0)) * base.width;
      const sh = ((vz1 - vz0) / (B.z1 - B.z0)) * base.height;
      g.drawImage(base, sx, sy, sw, sh, 0, 0, W, H);

      const toXY = (wx, wz) => [((wx - vx0) / (vx1 - vx0)) * W, ((wz - vz0) / (vz1 - vz0)) * H];

      // 推荐纯水航线（巡航中或手划接管导航中，清晰指示深水航道）
      if (bt.navPath && bt.navPath.length > 1) {
        g.save();
        g.strokeStyle = 'rgba(118, 245, 224, 0.78)';
        g.lineWidth = isFull ? 2.6 : 1.8;
        g.setLineDash(isFull ? [6, 4] : [3, 3]);
        g.beginPath();
        bt.navPath.forEach(([tx, tz], i) => {
          const [px, py] = toXY(tx, tz);
          if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
        });
        g.stroke();
        g.restore();
      }

      // 探索航迹（淡金虚线）
      if (bt.trail && bt.trail.length > 1) {
        g.save();
        g.strokeStyle = 'rgba(255, 224, 150, 0.55)';
        g.lineWidth = isFull ? 2.2 : 1.5;
        g.setLineDash(isFull ? [5, 4] : [3, 3]);
        g.beginPath();
        bt.trail.forEach(([tx, tz], i) => {
          const [px, py] = toXY(tx, tz);
          if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
        });
        g.stroke();
        g.restore();
      }

      // 全图额外标注沿途特色地标（古石拱桥、赤壁飞瀑、东岸水车、雾松孤岛）
      if (isFull) {
        g.save();
        g.font = '600 11px system-ui, sans-serif';
        g.textAlign = 'center';
        const extras = [
          ['🌉 古石拱桥', -258, -285],
          ['💦 飞瀑绝壁', -352, -512],
          ['🏠 渔家水车', 382, -285],
          ['🌲 雾松岛', 152, -238],
        ];
        for (const [label, ex, ez] of extras) {
          const [px, py] = toXY(ex, ez);
          g.fillStyle = 'rgba(10, 18, 28, 0.72)';
          const tw = g.measureText(label).width + 10;
          g.fillRect(px - tw / 2, py - 9, tw, 17);
          g.fillStyle = 'rgba(210, 232, 245, 0.92)';
          g.fillText(label, px, py + 3.5);
        }
        g.restore();
      }

      // 六大生态钓点气泡（大航图存下热点坐标供鼠标点击巡航）
      const hits = [];
      for (const sp of bt.SPOTS) {
        const [px, py] = toXY(sp.x, sp.z);
        const cur = sp.id === bt.spotId;
        const disc = !!(bt.discovered && bt.discovered[sp.id]);
        const r = isFull ? (cur ? 11 : 8.5) : (cur ? 4.5 : 3.2);
        g.save();
        g.beginPath(); g.arc(px, py, r + (isFull ? 3 : 1.5), 0, Math.PI * 2);
        g.fillStyle = cur ? 'rgba(255, 217, 138, 0.35)' : disc ? 'rgba(111, 220, 140, 0.24)' : 'rgba(255,255,255,0.16)';
        g.fill();
        g.beginPath(); g.arc(px, py, r, 0, Math.PI * 2);
        g.fillStyle = cur ? '#ffd98a' : disc ? '#6fdc8c' : '#9ab4c8';
        g.fill();
        g.lineWidth = isFull ? 2 : 1; g.strokeStyle = '#0e1a26'; g.stroke();
        if (isFull) {
          g.font = '600 12px "Noto Serif SC", serif';
          g.textAlign = 'center';
          const lbl = `${sp.icon} ${sp.name}`;
          const tw = g.measureText(lbl).width + 12;
          const ly = py - 18;
          g.fillStyle = cur ? 'rgba(44, 30, 6, 0.88)' : 'rgba(10, 18, 28, 0.82)';
          g.beginPath(); g.roundRect ? g.roundRect(px - tw / 2, ly - 10, tw, 20, 10) : g.rect(px - tw / 2, ly - 10, tw, 20);
          g.fill();
          g.strokeStyle = cur ? 'rgba(255,217,138,0.8)' : 'rgba(255,255,255,0.18)'; g.lineWidth = 1; g.stroke();
          g.fillStyle = cur ? '#ffe6a6' : '#f1f5f9';
          g.fillText(lbl, px, ly + 4);
          hits.push({ sp, px, py, r: 24 });
        }
        g.restore();
      }
      if (isFull) cv._spotHits = hits;

      // 实时木舟位置与船头航向箭头
      const bx = bt.onBoard || bt.traveling ? bt.wake.boatPos.x : 0;
      const bz = bt.onBoard || bt.traveling ? bt.wake.boatPos.z : 0;
      const [mx, my] = toXY(bx, bz);
      const yaw = bt.onBoard || bt.traveling ? bt.boatYaw : 0;
      g.save();
      g.translate(mx, my);
      // 船头方向：yaw=0 朝北 (-z → 画布 -y)，yaw>0 逆时针朝西 (-x → 画布 -x)
      g.rotate(-yaw);
      const sz = isFull ? 10 : 6.5;
      g.fillStyle = '#ff6b57';
      g.strokeStyle = '#fff5e0';
      g.lineWidth = isFull ? 2 : 1.5;
      g.beginPath();
      g.moveTo(0, -sz * 1.25);
      g.lineTo(sz * 0.72, sz * 0.95);
      g.lineTo(0, sz * 0.48);
      g.lineTo(-sz * 0.72, sz * 0.95);
      g.closePath();
      g.fill(); g.stroke();
      g.restore();

      // 指北标识 N
      g.save();
      g.font = isFull ? '700 13px system-ui' : '700 10px system-ui';
      g.fillStyle = 'rgba(255,217,138,0.82)';
      g.textAlign = 'center';
      g.fillText('北 N', isFull ? W - 26 : W * 0.5, isFull ? 22 : 14);
      g.restore();
    },

    drawMinimap(force) {
      const box = $('minimap'), cv = $('minimap-cv'), bt = FG.boat;
      if (!box || !cv || !bt) return;
      const show = FG.game && FG.game.state !== 'title';
      if (box._on !== show) { box._on = show; box.classList.toggle('hidden', !show); }
      if (!show) return;
      // 静止不动且未开航图时跳过重复 canvas 绘制，消除周期性 2D 画布合批微卡顿
      const bx = bt.onBoard || bt.traveling ? bt.wake.boatPos.x : 0;
      const bz = bt.onBoard || bt.traveling ? bt.wake.boatPos.z : 0;
      const by = bt.onBoard || bt.traveling ? bt.boatYaw : 0;
      const mvKey = `${(bx * 2) | 0},${(bz * 2) | 0},${(by * 20) | 0},${bt.spotId},${bt.navDest ? bt.navDest.id : ''},${ui.modal === 'spots' ? 1 : 0}`;
      if (!force && ui._mmKey === mvKey) return;
      ui._mmKey = mvKey;
      ui._drawLakeOverlay(cv, false);
      const eco = bt.ecoAt ? bt.ecoAt() : null;
      const lbl = $('minimap-lbl'), depEl = $('minimap-dep');
      if (lbl && eco) { const t = eco.nearest.icon + ' ' + eco.nearest.name; if (lbl._t !== t) { lbl._t = t; lbl.textContent = t; } }
      if (depEl && FG.land && FG.land.depth) {
        const d = FG.land.depth(FG.r3.origin.x, FG.r3.origin.z);
        const dt = bt.onBoard ? `水深 ${d.toFixed(1)} m` : '岸边栈桥';
        if (depEl._t !== dt) { depEl._t = dt; depEl.textContent = dt; }
      }
      if (ui.modal === 'spots') ui._drawLakeOverlay($('lake-map-cv'), true);
    },

    renderSpots() {
      const box = $('spots-list'), bt = FG.boat, mapCv = $('lake-map-cv');
      if (!box || !bt) return;
      const discN = Object.keys(bt.discovered || {}).length;
      const prog = $('spots-progress');
      if (prog) prog.textContent = `闭环山水大湖 · 已探访 ${discN} / ${bt.SPOTS.length} 处秘境`;
      if (mapCv) {
        ui._drawLakeOverlay(mapCv, true);
        if (!mapCv._bound) {
          mapCv._bound = true;
          mapCv.addEventListener('click', (e) => {
            const rect = mapCv.getBoundingClientRect();
            const mx = (e.clientX - rect.left) * (mapCv.width / rect.width);
            const my = (e.clientY - rect.top) * (mapCv.height / rect.height);
            for (const h of mapCv._spotHits || []) {
              if (Math.hypot(mx - h.px, my - h.py) <= h.r) {
                ui.close(); FG.audio.init(); FG.audio.play('ui');
                bt.goTo(h.sp.id);
                return;
              }
            }
          });
        }
      }
      box.innerHTML = '';
      for (const sp of bt.SPOTS) {
        const cur = sp.id === bt.spotId && !bt.freeRow;
        const disc = !!(bt.discovered && bt.discovered[sp.id]);
        const row = document.createElement('div');
        row.className = 'spot-card' + (cur ? ' active' : '');
        row.innerHTML = `
          <div class="spot-ico">${sp.icon}</div>
          <div class="spot-body">
            <div class="spot-head"><b>${sp.name}</b><span class="spot-dist">${sp.distLabel}${disc ? ' · 已探访' : ''}</span></div>
            <div class="spot-sub">${(sp.subBySeason && FG.env && FG.env.season && sp.subBySeason[FG.env.season.id]) || sp.sub}</div>
            <div class="spot-tag">${sp.tag}</div>
          </div>
          <button type="button" class="spot-go" ${cur ? 'disabled' : ''}>${cur ? '当前位置' : sp.onBoat ? '巡航前往' : '返岸停泊'}</button>
        `;
        const go = row.querySelector('.spot-go');
        if (!cur && go) {
          go.onclick = () => {
            ui.close();
            FG.audio.init();
            FG.audio.play('ui');
            bt.goTo(sp.id);
          };
        }
        box.appendChild(row);
      }
    },

    open(id) {
      const g = FG.game;
      // TLA+ INV-1 / INV-3 / INV-10：禁止标题页逃逸、禁止活跃垂钓/渔获卡片叠弹窗、禁止支付核验中强切
      if (g && g.state === 'title') return false;
      if (FG.pay && FG.pay.isLocked && FG.pay.isLocked()) {
        ui.toast('订单正在核验，请稍候…');
        return false;
      }
      if (id !== 'checkout' && g && g.canOpenModal && !g.canOpenModal()) {
        ui.toast('请先完成当前起鱼后再打开菜单', 'bad');
        return false;
      }
      if (g && g.clearInputs) g.clearInputs();
      if (ui.closeDrawer) ui.closeDrawer();
      ui.close(true);
      if (id === 'dex') ui.renderDex();
      if (id === 'spots') ui.renderSpots();
      if (id === 'shop' && FG.shop && FG.shop.render) FG.shop.render();
      const el = $(id);
      if (!el) return false;
      el.classList.remove('hidden');
      ui.modal = id;
      FG.audio.play('ui');
      return true;
    },
    close(forceInternal) {
      if (!ui.modal) return false;
      if (!forceInternal && FG.pay && FG.pay.isLocked && FG.pay.isLocked()) {
        ui.toast('支付核验中，请稍候…');
        return false;
      }
      const prev = ui.modal;
      $(prev).classList.add('hidden');
      ui.modal = null;
      if (!forceInternal && prev === 'checkout' && FG.pay && FG.pay.cancelCheckout) {
        FG.pay.cancelCheckout(true);
      }
      return true;
    },
    toggle(id) { if (ui.modal === id) ui.close(); else ui.open(id); },

    toggleSpeed() {
      const e = FG.env;
      e.timeScale = e.timeScale > 1 ? 1 : 12;
      $('btn-speed').classList.toggle('on', e.timeScale > 1);
      ui.toast(e.timeScale > 1 ? '时间加速 ×12' : '时间恢复正常');
      FG.audio.play('ui');
    },
    toggleMute() {
      const m = FG.audio.toggleMute();
      const ic = m ? '🔇' : '🔊';
      $('btn-mute').textContent = ic;
      const mm = $('mob-mute-lbl'); if (mm) mm.textContent = ic;
    },

    // 低频刷新的文本
    tick() {
      const e = FG.env;
      $('clock').textContent = e.clock();
      const spName = FG.boat && FG.boat.spot ? ' · ' + FG.boat.spot().name : '';
      $('dayline').textContent = `第 ${e.day} 天 · ${e.season.name} · ${e.period()}${spName}`;
      $('weather').textContent = e.weatherLabel();
      $('st-count').textContent = store.count;
      $('st-coin').textContent = store.coins;
      const sj = $('st-jade'); if (sj) sj.textContent = store.jade | 0;
      if (FG.shop && FG.shop.syncBaitPill) FG.shop.syncBaitPill();
    },
  });
})();
