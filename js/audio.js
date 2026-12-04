// 音效引擎：全部用 Web Audio API 实时合成（环境声 + 天气声 + 钓鱼音效）
(function () {
  const { clamp, rand } = FG;
  const A = (FG.audio = { ctx: null, ready: false, muted: false, volume: 0.85 });
  let ctx, master, white, brown, tens;
  const amb = {};
  const timers = { bird: 2, frog: 5, owl: 15 };

  function noiseBuffer(sec, type) {
    const n = (ctx.sampleRate * sec) | 0, b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0);
    let last = 0;
    for (let i = 0; i < n; i++) {
      const w = Math.random() * 2 - 1;
      if (type === 'brown') { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; } else d[i] = w;
    }
    // 首尾对齐，避免循环接缝处的爆音
    const diff = d[n - 1] - d[0];
    for (let i = 0; i < n; i++) d[i] -= (diff * i) / (n - 1);
    return b;
  }

  function filter(type, freq, q) {
    const f = ctx.createBiquadFilter();
    f.type = type; f.frequency.value = freq; if (q) f.Q.value = q;
    return f;
  }

  // 循环噪声层：buf → 若干滤波器 → 增益
  function loop(buf, filters) {
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    let node = src;
    const fs = filters.map((a) => { const f = filter(a[0], a[1], a[2]); node.connect(f); node = f; return f; });
    const g = ctx.createGain(); g.gain.value = 0;
    node.connect(g); g.connect(master); src.start();
    return { g, fs };
  }

  function envGain(t0, a, d, peak, dest) {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t0 + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + a + d);
    g.connect(dest || master);
    return g;
  }

  function tone(type, f0, f1, t0, dur, peak, dest, attack) {
    const o = ctx.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, t0);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
    const a = attack || Math.min(0.02, dur * 0.3);
    o.connect(envGain(t0, a, dur, peak, dest));
    o.start(t0); o.stop(t0 + a + dur + 0.05);
  }

  function burst(buf, t0, dur, peak, ftype, f0, f1, q, dest) {
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    const f = filter(ftype, f0, q);
    if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
    src.connect(f); f.connect(envGain(t0, Math.min(0.02, dur * 0.2), dur, peak, dest));
    src.start(t0, rand(0, 1)); src.stop(t0 + dur + 0.1);
  }

  function pan(v) {
    if (!ctx.createStereoPanner) return master;
    const p = ctx.createStereoPanner(); p.pan.value = clamp(v, -1, 1); p.connect(master);
    return p;
  }

  function click(t0, vol) {
    burst(white, t0, 0.014, vol, 'highpass', 2600, 2600, 0.7);
    tone('square', 1500, 900, t0, 0.012, vol * 0.35);
  }

  // 蟋蟀：高频正弦被两级方波门控
  function cricket(freq, rate, gate) {
    const o = ctx.createOscillator(); o.frequency.value = freq;
    const mk = (hz) => {
      const g = ctx.createGain(); g.gain.value = 0.5;
      const l = ctx.createOscillator(); l.type = 'square'; l.frequency.value = hz;
      const lg = ctx.createGain(); lg.gain.value = 0.5;
      l.connect(lg); lg.connect(g.gain); l.start();
      return g;
    };
    const g1 = mk(rate), g2 = mk(gate), out = ctx.createGain(); out.gain.value = 0;
    o.connect(g1); g1.connect(g2); g2.connect(out); out.connect(master); o.start();
    return out;
  }

  function bird() {
    const now = ctx.currentTime, d = pan(rand(-0.9, 0.9));
    const base = rand(2300, 4600), n = 2 + ((Math.random() * 4) | 0), vol = rand(0.02, 0.055), up = Math.random() < 0.5;
    let t = now;
    for (let i = 0; i < n; i++) {
      const dur = rand(0.05, 0.13), f0 = base * rand(0.9, 1.15);
      tone('sine', f0, up ? f0 * rand(1.15, 1.5) : f0 * rand(0.65, 0.9), t, dur, vol, d);
      t += dur + rand(0.03, 0.1);
    }
  }

  function frog() {
    const now = ctx.currentTime, d = pan(rand(-0.8, 0.8)), f = rand(95, 150), n = 1 + ((Math.random() * 3) | 0);
    for (let k = 0; k < n; k++) {
      const t0 = now + k * 0.34;
      const o = ctx.createOscillator(); o.type = 'sawtooth';
      o.frequency.setValueAtTime(f, t0); o.frequency.linearRampToValueAtTime(f * 1.25, t0 + 0.2);
      const bp = filter('bandpass', rand(700, 1100), 3);
      const trem = ctx.createGain(); trem.gain.value = 0.5;
      const am = ctx.createOscillator(); am.frequency.value = 26;
      const amg = ctx.createGain(); amg.gain.value = 0.5;
      am.connect(amg); amg.connect(trem.gain);
      o.connect(bp); bp.connect(trem); trem.connect(envGain(t0, 0.02, 0.2, 0.07, d));
      o.start(t0); am.start(t0); o.stop(t0 + 0.3); am.stop(t0 + 0.3);
    }
  }

  function owl() {
    const now = ctx.currentTime, d = pan(rand(-0.7, 0.7)), f = rand(360, 420);
    [[0, 0.22], [0.42, 0.16], [0.66, 0.4]].forEach((n) => tone('sine', f, f * 0.94, now + n[0], n[1], 0.05, d, 0.06));
  }

  // ---------- 一次性音效 ----------
  const S = {
    cast() {
      const now = ctx.currentTime;
      burst(white, now, 0.4, 0.3, 'bandpass', 500, 2600, 1.2);
      for (let i = 0; i < 16; i++) click(now + 0.06 + i * 0.028 + i * i * 0.0035, 0.05);
    },
    splash(size, panV) {
      size = size || 1;
      const now = ctx.currentTime, d = pan(panV || 0);
      burst(white, now, 0.45 * size + 0.15, 0.45 * size, 'lowpass', 3500, 350, 0.7, d);
      for (let i = 0; i < 4; i++) tone('sine', rand(250, 600), rand(700, 1300), now + rand(0.02, 0.25), rand(0.05, 0.12), 0.07 * size, d);
    },
    step() {
      const now = ctx.currentTime;
      burst(brown, now, 0.065, 0.15, 'lowpass', 260, 95, 0.9);
      tone('triangle', rand(125, 148), 68, now, 0.055, 0.085);
      burst(white, now + 0.006, 0.03, 0.025, 'bandpass', 640, 440, 2.2);
    },
    netSplash(size) {
      const s = clamp(size || 0.7, 0.3, 1.4), now = ctx.currentTime;
      burst(white, now, 0.2 + 0.16 * s, 0.24 * s, 'bandpass', 1500, 420, 0.85);
      burst(brown, now, 0.18 + 0.12 * s, 0.18 * s, 'lowpass', 580, 180, 0.7);
      for (let i = 0; i < 3; i++) tone('sine', rand(340, 600), rand(750, 1200), now + rand(0.02, 0.16), rand(0.04, 0.09), 0.045 * s);
    },
    oar(vol, panV) {
      const v = clamp(vol || 0.55, 0.2, 1), now = ctx.currentTime, d = pan(panV || 0);
      burst(brown, now, 0.42, 0.24 * v, 'lowpass', 460, 140, 0.8, d);
      burst(white, now + 0.04, 0.36, 0.12 * v, 'bandpass', 1100, 380, 1.0, d);
      for (let i = 0; i < 2; i++) tone('sine', rand(240, 380), rand(460, 720), now + 0.06 + i * 0.09, 0.08, 0.03 * v, d);
    },
    creak(vol) {
      const v = clamp(vol || 0.35, 0.1, 0.8), now = ctx.currentTime;
      tone('triangle', rand(165, 195), rand(135, 160), now, 0.16, 0.035 * v);
      burst(brown, now, 0.12, 0.045 * v, 'bandpass', 360, 260, 4.5);
    },
    boatStep(vol) {
      const v = clamp(vol || 0.6, 0.2, 1), now = ctx.currentTime;
      tone('sine', 110, 52, now, 0.11, 0.14 * v);
      burst(brown, now, 0.18, 0.18 * v, 'lowpass', 320, 110, 0.9);
      burst(white, now + 0.04, 0.22, 0.08 * v, 'bandpass', 950, 320, 0.9);
    },
    plop() { tone('sine', 520, 170, ctx.currentTime, 0.13, 0.16); },
    bite() {
      const now = ctx.currentTime;
      tone('triangle', 988, 988, now, 0.18, 0.28);
      tone('triangle', 1319, 1319, now + 0.1, 0.32, 0.28);
      S.splash(0.5);
    },
    hook() {
      const now = ctx.currentTime;
      tone('square', 220, 440, now, 0.12, 0.1);
      burst(white, now, 0.14, 0.22, 'highpass', 1500, 3000, 0.7);
    },
    click(vol) { click(ctx.currentTime, vol || 0.1); },
    snap() {
      const now = ctx.currentTime;
      burst(white, now, 0.1, 0.5, 'highpass', 2000, 4000, 0.7);
      tone('sawtooth', 900, 70, now, 0.28, 0.25);
    },
    catch(rar) {
      const now = ctx.currentTime, r = Math.max(0, rar | 0);
      const scale = [523.25, 659.25, 783.99, 1046.5, 1318.5, 1568, 2093];
      const n = 3 + r;
      for (let i = 0; i < n; i++) {
        const t = now + i * 0.09;
        tone('triangle', scale[i], scale[i], t, 0.5, 0.2);
        tone('sine', scale[i] * 2, scale[i] * 2, t, 0.35, 0.07);
      }
      if (r >= 3) for (let i = 0; i < 10; i++) tone('sine', rand(2000, 4200), rand(2000, 4200), now + n * 0.09 + i * 0.06, 0.2, 0.05, pan(rand(-0.8, 0.8)));
    },
    junk() {
      const now = ctx.currentTime;
      tone('triangle', 392, 370, now, 0.2, 0.16); tone('triangle', 294, 262, now + 0.16, 0.35, 0.16);
    },
    fail() {
      const now = ctx.currentTime;
      tone('triangle', 330, 311, now, 0.22, 0.18); tone('triangle', 247, 196, now + 0.2, 0.45, 0.18);
    },
    ui() { tone('sine', 1200, 1500, ctx.currentTime, 0.05, 0.1); },
    thunder(o) {
      const t0 = ctx.currentTime + o.delay, p = o.power, dur = 3 + p * 3;
      if (p > 0.7) burst(white, t0, 0.2, 0.5 * p, 'highpass', 900, 500, 0.5); // 近处的炸裂声
      const src = ctx.createBufferSource(); src.buffer = brown; src.loop = true;
      const f = filter('lowpass', 260 + 500 * p);
      f.frequency.setValueAtTime(260 + 500 * p, t0); f.frequency.exponentialRampToValueAtTime(70, t0 + 3.5);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(1.7 * p, t0 + 0.06);
      let tt = t0 + 0.06; // 隆隆起伏
      for (let i = 0; i < 6; i++) { tt += dur / 8; g.gain.linearRampToValueAtTime(p * rand(0.3, 1.1) * (1 - i / 7), tt); }
      g.gain.linearRampToValueAtTime(0.0001, t0 + dur);
      src.connect(f); f.connect(g); g.connect(master);
      src.start(t0, rand(0, 3)); src.stop(t0 + dur + 0.1);
    },
  };

  A.init = function () {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      ctx = A.ctx = new AC();
      master = ctx.createGain(); master.gain.value = A.muted ? 0 : A.volume;
      const comp = ctx.createDynamicsCompressor();
      master.connect(comp); comp.connect(ctx.destination);
      white = noiseBuffer(2, 'white'); brown = noiseBuffer(6, 'brown');

      amb.water = loop(brown, [['lowpass', 520]]);
      amb.lap = loop(white, [['bandpass', 900, 0.8]]);
      amb.wind = loop(white, [['bandpass', 400, 0.7], ['lowpass', 1800]]);
      amb.rain = loop(white, [['highpass', 1400], ['lowpass', 9000]]);
      amb.rainLow = loop(brown, [['bandpass', 320, 0.5]]);
      amb.waterfall = loop(brown, [['lowpass', 620]]);
      amb.waterfallHi = loop(white, [['bandpass', 1800, 0.6]]);
      amb.wheel = loop(white, [['bandpass', 920, 1.4]]);
      amb.cicada = loop(white, [['bandpass', 5600, 9]]);
      amb.cr1 = cricket(4400, 31, 1.7);
      amb.cr2 = cricket(4050, 27, 1.1);

      // 鱼线张力的吱呀声
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 200;
      const bp = filter('bandpass', 1300, 2.5), g = ctx.createGain(); g.gain.value = 0;
      o.connect(bp); bp.connect(g); g.connect(master); o.start();
      tens = { o, g };

      A.ready = true;
      if (ctx.state === 'suspended') ctx.resume();
    } catch (e) { A.ready = false; }
  };

  A.play = function (name, a, b) {
    if (!A.ready || !S[name]) return;
    try { S[name](a, b); } catch (e) { /* 忽略单次音效失败 */ }
  };

  A.setTension = function (t) {
    if (!A.ready) return;
    const now = ctx.currentTime;
    tens.g.gain.setTargetAtTime(t > 0.62 ? (t - 0.62) * 0.1 : 0, now, 0.05);
    tens.o.frequency.setTargetAtTime(180 + t * 520, now, 0.05);
  };

  A.toggleMute = function () {
    A.muted = !A.muted;
    if (A.ready) master.gain.setTargetAtTime(A.muted ? 0 : A.volume, ctx.currentTime, 0.05);
    return A.muted;
  };

  // 每帧根据环境调节各环境声层的音量
  A.update = function (dt) {
    if (!A.ready) return;
    const e = FG.env, p = e.p, now = ctx.currentTime, season = e.season.id;
    const day = e.sky.day, night = e.sky.night;
    const set = (g, v, tc) => g.gain.setTargetAtTime(Math.max(0, v), now, tc || 0.6);

    set(amb.water.g, 0.1 + p.wind * 0.1);
    set(amb.lap.g, (0.012 + p.wind * 0.02) * (0.6 + 0.4 * Math.sin(e.t * 0.9) * Math.sin(e.t * 0.37)), 0.2); // 水波轻拍
    set(amb.wind.g, Math.pow(p.wind, 1.4) * 0.2 * e.gust + p.snow * 0.02);
    amb.wind.fs[0].frequency.setTargetAtTime(280 + p.wind * 520 * e.gust, now, 0.5);
    set(amb.rain.g, p.rain * 0.2);
    set(amb.rainLow.g, p.rain * p.rain * 0.3);
    // 区域空间环境声：赤壁飞瀑轰鸣 + 东岸渔家木水车潺潺水声
    const wg = (FG.world && FG.world.waterfallGain) || 0;
    const vg = (FG.world && FG.world.villageGain) || 0;
    if (amb.waterfall) set(amb.waterfall.g, wg * 0.38, 0.25);
    if (amb.waterfallHi) set(amb.waterfallHi.g, wg * 0.16, 0.25);
    if (amb.wheel) set(amb.wheel.g, vg * 0.055 * (0.75 + 0.25 * Math.sin(e.t * 3.8)), 0.25);

    const calm = clamp(1 - p.rain * 2 - p.snow, 0, 1);
    const warm = season === 'winter' ? 0.12 : 1;
    set(amb.cr1, night * calm * warm * 0.018);
    set(amb.cr2, night * calm * warm * 0.012);
    set(amb.cicada.g, (season === 'summer' ? 1 : 0) * day * calm * 0.05 * (0.55 + 0.45 * Math.sin(e.t * 0.45)), 0.3);

    timers.bird -= dt;
    if (timers.bird <= 0) {
      timers.bird = (rand(1.2, 5) / (0.4 + e.sky.twilight * 1.2 + day * 0.6)) * (season === 'winter' ? 2.5 : 1);
      if (day > 0.35 && calm > 0.5) bird();
    }
    timers.frog -= dt;
    if (timers.frog <= 0) {
      timers.frog = rand(2.5, 8);
      if ((night > 0.5 || p.rain > 0.2) && season !== 'winter' && p.storm < 0.5) frog();
    }
    timers.owl -= dt;
    if (timers.owl <= 0) {
      timers.owl = rand(16, 36);
      if (night > 0.8 && calm > 0.5) owl();
    }
  };

  FG.on('thunder', (o) => A.play('thunder', o));
})();
