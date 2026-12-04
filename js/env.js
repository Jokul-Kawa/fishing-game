// 环境系统：昼夜循环、四季、天气状态机、闪电
(function () {
  const { clamp, lerp, mix, mul, step, smooth, rand, weighted } = FG;

  const HOUR_SEC = 15; // 现实 15 秒 = 游戏 1 小时，一昼夜 6 分钟

  const WEATHERS = {
    clear:  { name: '晴朗', icon: '☀️', cloud: 0.12, rain: 0,    fog: 0, wind: 0.15, snow: 0, storm: 0 },
    cloudy: { name: '多云', icon: '⛅', cloud: 0.6,  rain: 0,    fog: 0, wind: 0.3,  snow: 0, storm: 0 },
    rain:   { name: '下雨', icon: '🌧️', cloud: 0.92, rain: 0.55, fog: 0.12, wind: 0.42, snow: 0, storm: 0 },
    storm:  { name: '雷暴', icon: '⛈️', cloud: 1,    rain: 1,    fog: 0.1, wind: 0.95, snow: 0, storm: 1 },
    fog:    { name: '大雾', icon: '☁️', cloud: 0.5,  rain: 0,    fog: 1, wind: 0.05, snow: 0, storm: 0 },
    snow:   { name: '降雪', icon: '🌨️', cloud: 0.88, rain: 0,    fog: 0.18, wind: 0.22, snow: 1, storm: 0 },
  };
  const ORDER = ['clear', 'cloudy', 'rain', 'storm', 'fog', 'snow'];

  const SEASONS = [
    { id: 'spring', name: '春', w: { clear: 4, cloudy: 3, rain: 3, storm: 1, fog: 2 } },
    { id: 'summer', name: '夏', w: { clear: 5, cloudy: 2, rain: 2, storm: 3, fog: 0.5 } },
    { id: 'autumn', name: '秋', w: { clear: 4, cloudy: 3, rain: 2, storm: 0.5, fog: 3 } },
    { id: 'winter', name: '冬', w: { clear: 3, cloudy: 3, snow: 5, fog: 2 } },
  ];

  // 天空关键帧：[小时, 天顶色, 地平线色, 环境光]
  const SKY = [
    [0,    '#050814', '#0e1a36', '#46568a'],
    [4.5,  '#0a1030', '#27305c', '#4c5c92'],
    [5.6,  '#27356b', '#f0895a', '#b99392'],
    [6.6,  '#4b8fd8', '#fbd49a', '#f3dcc0'],
    [9,    '#3b88dc', '#c9e6f6', '#ffffff'],
    [15,   '#3683d6', '#c4e2f4', '#ffffff'],
    [17.4, '#3d74c2', '#f6cf8e', '#ffe4bc'],
    [18.6, '#2c3a78', '#ff7b3c', '#e3a088'],
    [19.6, '#141a42', '#6b3c6c', '#726e9e'],
    [21,   '#060a1a', '#101c3a', '#46568a'],
    [24,   '#050814', '#0e1a36', '#46568a'],
  ].map((k) => [k[0], FG.hex(k[1]), FG.hex(k[2]), FG.hex(k[3])]);

  const gray = (c, k) => { const l = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11; return mix(c, [l * 0.92, l * 0.96, l * 1.02], k); };

  function makeBolt() {
    const pts = [[0, 0]];
    let x = 0;
    for (let i = 1; i <= 14; i++) { x += rand(-0.035, 0.035); pts.push([x, (i / 14) * rand(0.94, 1)]); }
    const br = [];
    for (let k = 0; k < 2; k++) {
      const s = 3 + ((Math.random() * 7) | 0), b = [pts[s].slice()];
      let bx = pts[s][0], by = pts[s][1];
      const dir = Math.random() < 0.5 ? -1 : 1;
      for (let i = 0; i < 5; i++) { bx += dir * rand(0.01, 0.04); by += rand(0.02, 0.06); b.push([bx, by]); }
      br.push(b);
    }
    return { a: FG.cam.yaw + rand(-0.75, 0.75), pts, br, life: 0.24 };
  }

  const initWindDir = Math.random() * Math.PI * 2;
  const env = (FG.env = {
    WEATHERS, SEASONS,
    time: 6.0, day: 1, timeScale: 1, t: 0,
    weather: 'clear', weatherTimer: 55,
    p: { cloud: 0.12, rain: 0, fog: 0, wind: 0.15, snow: 0, storm: 0 },
    gust: 1, wet: 0, snowCover: 0,
    // 第十一轮：天气不再千篇一律。每次换天气随机一组偏差（云量、风力、薄雾、光照强弱和冷暖），
    // 风向慢慢漂移、换天气时转向；云、雨雪、水面风纹都按 windDir 走
    vary: { cloud: 0, wind: 1, fog: 0, light: 1, warm: 0 },
    windDir: initWindDir, windDirT: initWindDir, windX: Math.sin(initWindDir), windZ: -Math.cos(initWindDir),   // windDir：风吹往的方向（世界 xz 平面的方位角，0 = -z 湖心方向）
    gustE: 0, gustT: 4, gustPh: [Math.random() * 9, Math.random() * 9, Math.random() * 9],
    flash: 0, bolt: null, boltTimer: 5,
    sky: { top: [0, 0, 0], hor: [0, 0, 0], light: [255, 255, 255], fogCol: [200, 205, 212], day: 1, night: 0, twilight: 0 },
    sun: { vis: true, a: 0, alt: 0 },
    moon: { vis: false, a: 0, alt: 0, phase: 0 },

    get season() { return SEASONS[(this.day - 1) % 4]; },

    periodId() {
      const t = this.time;
      if (t < 5) return 'night';
      if (t < 7) return 'dawn';
      if (t < 11) return 'morning';
      if (t < 14) return 'noon';
      if (t < 17.5) return 'afternoon';
      if (t < 19.5) return 'dusk';
      return 'night';
    },
    period() {
      return { night: this.time < 5 ? '深夜' : '夜晚', dawn: '黎明', morning: '上午', noon: '正午', afternoon: '下午', dusk: '黄昏' }[this.periodId()];
    },
    clock() {
      const h = Math.floor(this.time), m = Math.floor((this.time - h) * 60);
      return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m;
    },
    weatherLabel() {
      const w = WEATHERS[this.weather];
      const icon = this.weather === 'clear' && this.sky.night > 0.6 ? '🌙' : w.icon;
      return icon + ' ' + w.name;
    },

    sanitizeWeather(id) {
      const sea = this.season.id;
      if (sea === 'winter' && (id === 'rain' || id === 'storm')) return 'snow';
      if (sea !== 'winter' && id === 'snow') return 'cloudy';
      return WEATHERS[id] ? id : 'clear';
    },

    setWeather(id, instant) {
      if (!WEATHERS[id]) return;
      id = this.sanitizeWeather(id);
      this.weather = id;
      this.weatherTimer = rand(50, 95);
      this.rollVary(id);
      if (instant) {
        const tg = WEATHERS[id], v = this.vary;
        this.p.cloud = clamp(tg.cloud + v.cloud, 0, 1);
        this.p.wind = clamp(tg.wind * v.wind, 0.04, 1.1);
        this.p.fog = clamp(tg.fog + v.fog, 0, 1);
        this.p.rain = tg.rain; this.p.snow = tg.snow; this.p.storm = tg.storm;
        this.windDir = this.windDirT; this.windX = Math.sin(this.windDir); this.windZ = -Math.cos(this.windDir);
      }
      FG.emit('weather', id);
    },
    rollVary(id) {
      const v = this.vary, mist = (this.time > 4.5 && this.time < 8.5) ? 0.35 : 0.12;
      v.cloud = id === 'clear' ? rand(-0.12, 0.3) : id === 'cloudy' ? rand(-0.25, 0.3) : id === 'fog' ? rand(-0.3, 0.3) : rand(-0.12, 0.06);
      v.wind = id === 'storm' ? rand(0.9, 1.15) : id === 'rain' ? rand(0.75, 1.6) : id === 'fog' ? rand(0.4, 1.6) : rand(0.45, 1.9);   // 雷暴、下雨总是有风浪
      v.fog = (id === 'clear' || id === 'cloudy') && Math.random() < mist ? rand(0.12, 0.35) : id === 'fog' ? rand(-0.35, 0) : rand(0, 0.1);
      v.light = rand(0.86, 1.12); v.warm = rand(-1, 1);
      this.windDirT = this.windDir + rand(-1.4, 1.4);          // 天气锋面过境：风向转一个角度
    },
    // 手动切换到下一种当前季节允许的天气（N 键），避免切到禁用天气被下一帧二次覆盖、跳过大雾/晴朗
    nextWeather() {
      const valid = this.season.id === 'winter' ? ['clear', 'cloudy', 'fog', 'snow'] : ['clear', 'cloudy', 'rain', 'storm', 'fog'];
      const i = valid.indexOf(this.weather);
      this.setWeather(valid[(i + 1) % valid.length]);
    },
    randomWeather() {
      const w = this.season.w;
      const ids = Object.keys(w).filter((id) => id !== this.weather);
      this.setWeather(weighted(ids, (id) => w[id]) || 'clear');
    },

    update(dt) {
      this.t += dt;
      this.time += (dt / HOUR_SEC) * this.timeScale;
      if (this.time >= 24) {
        this.time -= 24;
        this.day++;
        const fixedW = this.sanitizeWeather(this.weather);
        if (fixedW !== this.weather) this.setWeather(fixedW);
        FG.emit('newday', this.day);
      }

      // 天气自动变化
      this.weatherTimer -= dt * (this.timeScale > 1 ? 2.5 : 1);
      if (this.weatherTimer <= 0) this.randomWeather();
      // 兜底守卫（与 TLA+ INV-9 严格同步）
      const cleanW = this.sanitizeWeather(this.weather);
      if (cleanW !== this.weather) this.setWeather(cleanW);

      // 参数平滑过渡
      const tg = WEATHERS[this.weather], k = 1 - Math.exp(-dt / 5), v = this.vary, t = this.t;
      // 同一种天气里云量也会慢慢起伏（云团飘过）
      const tgv = {
        cloud: clamp(tg.cloud + v.cloud + 0.08 * Math.sin(t * 0.021 + 1.3) * Math.sin(t * 0.0067), 0, 1),
        wind: clamp(tg.wind * v.wind, 0.04, 1.1),
        fog: clamp(tg.fog + v.fog, 0, 1),
        rain: tg.rain, snow: tg.snow, storm: tg.storm,
      };
      for (const key in this.p) this.p[key] += (tgv[key] - this.p[key]) * k;
      // 阵风：几个不同周期的起伏 + 偶尔一阵突然的强风
      const ph = this.gustPh;
      this.gustT -= dt;
      if (this.gustT <= 0) { this.gustT = rand(6, 22); this.gustE = rand(0.25, 0.7) * (0.5 + this.p.wind); }
      this.gustE *= Math.exp(-dt / 3.5);
      this.gust = Math.max(0.35, 0.8 + 0.2 * Math.sin(t * 0.31 + ph[0]) + 0.12 * Math.sin(t * 1.37 + ph[1]) + 0.08 * Math.sin(t * 0.073 + ph[2]) + this.gustE);
      // 风向：朝目标慢慢转，再叠一点来回摆动
      this.windDir += (this.windDirT - this.windDir) * (1 - Math.exp(-dt / 25));
      const wd = this.windDir + 0.25 * Math.sin(t * 0.017 + ph[1]) + 0.08 * Math.sin(t * 0.11 + ph[2]);
      this.windX = Math.sin(wd); this.windZ = -Math.cos(wd);

      // 地面潮湿 / 积雪
      this.wet = clamp(this.wet + (this.p.rain > 0.15 ? dt / 8 : -dt / 45), 0, 1);
      // 积雪：下雪时变厚；冬天不下雪也会留着一层斑驳的残雪，其他季节较快融化
      if (this.p.snow > 0.3) this.snowCover = Math.min(1, this.snowCover + dt / 25);
      else if (this.season.id === 'winter') this.snowCover += (0.5 - this.snowCover) * Math.min(1, dt / 40);
      else this.snowCover = Math.max(0, this.snowCover - dt / 50);

      // 闪电
      this.flash = Math.max(0, this.flash - dt * 3.2);
      if (this.bolt) { this.bolt.life -= dt; if (this.bolt.life <= 0) this.bolt = null; }
      if (this.p.storm > 0.55) {
        this.boltTimer -= dt;
        if (this.boltTimer <= 0) {
          this.boltTimer = rand(4, 12);
          const near = Math.random();
          this.flash = 0.55 + near * 0.45;
          this.bolt = makeBolt();
          FG.emit('thunder', { delay: lerp(2.4, 0.2, near), power: 0.45 + near * 0.55 });
        }
      }

      this.computeSky();
    },

    computeSky() {
      const tm = this.time, p = this.p;
      let i = 0;
      while (i < SKY.length - 2 && tm >= SKY[i + 1][0]) i++;
      const u = smooth((tm - SKY[i][0]) / (SKY[i + 1][0] - SKY[i][0]));
      let top = mix(SKY[i][1], SKY[i + 1][1], u);
      let hor = mix(SKY[i][2], SKY[i + 1][2], u);
      let light = mix(SKY[i][3], SKY[i + 1][3], u);

      const day = step(5.2, 7, tm) * (1 - step(18.2, 20, tm));
      const twilight = clamp(Math.max(1 - Math.abs(tm - 6) / 1.3, 1 - Math.abs(tm - 18.6) / 1.4), 0, 1);

      // 云量让天空灰化，雨和雷暴压暗
      const g = clamp((p.cloud - 0.35) / 0.6, 0, 1);
      const dark = 1 - 0.5 * p.storm - 0.16 * p.rain * (1 - p.storm) - 0.08 * g;
      top = mul(gray(top, g * 0.85), dark);
      hor = mul(gray(hor, g * 0.8), dark);
      light = mul(gray(light, g * 0.6), 1 - 0.36 * p.storm - 0.14 * p.rain * (1 - p.storm) - 0.1 * g);

      // 雾
      const fogCol = mul(mix([206, 212, 218], hor, 0.3), 0.3 + 0.7 * day);
      top = mix(top, fogCol, p.fog * 0.72);
      hor = mix(hor, fogCol, p.fog * 0.9);

      // 预渲染的景物按不含闪电的光照上色（闪电由 fx 的全屏泛光表现，避免每次闪电都重算贴图）
      const lightBase = light, horBase = hor;

      // 闪电照亮
      if (this.flash > 0) {
        const f = this.flash * 0.7;
        light = mix(light, [255, 255, 255], f);
        top = mix(top, [190, 200, 235], f * 0.6);
        hor = mix(hor, [210, 215, 240], f * 0.5);
      }

      // 每次天气的光照强弱、冷暖略有不同（只影响直射/环境光，不改天色关键帧）
      const vl = this.vary.light * (1 - 0.15 * Math.max(0, 1 - day)), vw = this.vary.warm * 0.07 * day;
      light = [light[0] * vl * (1 + vw), light[1] * vl * (1 + vw * 0.2), light[2] * vl * (1 - vw * 1.2)];
      const s = this.sky;
      s.top = top; s.hor = hor; s.light = light; s.fogCol = fogCol; s.lightBase = lightBase; s.horBase = horBase;
      s.day = day; s.night = 1 - day; s.twilight = twilight;

      // 日月位置
      const ss = (tm - 5.4) / (19.1 - 5.4);
      this.sun.vis = ss > -0.04 && ss < 1.04;
      this.sun.a = lerp(-0.8, 0.8, ss);
      this.sun.alt = Math.sin(Math.PI * clamp(ss, 0, 1));
      this.sun.hk = [0.85, 1.05, 0.78, 0.6][(this.day - 1) % 4];   // 太阳最高高度随季节：夏高冬低
      const mt = ((tm - 18.8 + 24) % 24) / 10.8;
      this.moon.vis = mt >= -0.02 && mt <= 1.02;
      this.moon.a = lerp(-0.7, 0.75, mt);
      this.moon.alt = Math.sin(Math.PI * clamp(mt, 0, 1));
      this.moon.phase = ((this.day - 1) % 8) / 8;
    },
  });
})();
