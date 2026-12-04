// 工具函数、事件总线与相机（全局命名空间 FG）
(function () {
  const FG = (window.FG = {});

  FG.clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  FG.lerp = (a, b, t) => a + (b - a) * t;
  FG.smooth = (t) => { t = FG.clamp(t, 0, 1); return t * t * (3 - 2 * t); };
  FG.step = (a, b, x) => FG.smooth((x - a) / (b - a));
  FG.rand = (a, b) => (b === undefined ? Math.random() * (a === undefined ? 1 : a) : a + Math.random() * (b - a));
  FG.pick = (arr) => arr[(Math.random() * arr.length) | 0];

  // 颜色：统一用 [r, g, b] 数组
  FG.hex = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  FG.mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  FG.mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
  FG.tint = (a, l) => [(a[0] * l[0]) / 255, (a[1] * l[1]) / 255, (a[2] * l[2]) / 255];
  FG.rgb = (c, al) => {
    const r = FG.clamp(c[0], 0, 255) | 0, g = FG.clamp(c[1], 0, 255) | 0, b = FG.clamp(c[2], 0, 255) | 0;
    return al === undefined ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${FG.clamp(al, 0, 1).toFixed(3)})`;
  };

  // 一维值噪声
  const hash = (n) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
  FG.hash = hash;
  FG.noise1 = (x) => { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return hash(i) + (hash(i + 1) - hash(i)) * u; };
  FG.fbm = (x, oct) => {
    let v = 0, a = 0.5, s = 0;
    for (let i = 0; i < (oct || 4); i++) { v += FG.noise1(x) * a; s += a; x = x * 2.03 + 17.3; a *= 0.5; }
    return v / s;
  };

  // 二维值噪声（整数哈希，比 sin 哈希快，适合预渲染时逐像素调用）
  const ih = (x, y, s) => {
    let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1442695041)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  FG.noise2 = (x, y, s) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const a = ih(xi, yi, s | 0), b = ih(xi + 1, yi, s | 0), c = ih(xi, yi + 1, s | 0), d = ih(xi + 1, yi + 1, s | 0);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
  FG.fbm2 = (x, y, oct, s) => {
    let v = 0, a = 0.5, t = 0;
    for (let i = 0; i < oct; i++) { v += FG.noise2(x, y, (s | 0) + i * 17) * a; t += a; x = x * 2.03 + 5.1; y = y * 2.03 + 1.7; a *= 0.5; }
    return v / t;
  };
  // 可复现的随机数（同一种子每次生成同样的树、石头）
  FG.rng = (seed) => {
    let a = seed >>> 0;
    const r = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    r.range = (lo, hi) => lo + r() * (hi - lo);
    return r;
  };
  FG.canvas = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return c; };

  // 可重新打光的贴图：src 存固有色（白天正午下的颜色），out 是乘上环境光、再罩上大气雾后的结果。
  // 光照变化很慢，所以只在颜色真的变了且距上次至少 0.12 秒时才重算。
  // 不透明颜色副本：把每个半透明像素的透明度设为 1、颜色保持原样（getImageData 给的是未预乘的颜色）
  FG.opaqueCopy = (src) => {
    const c = FG.canvas(src.width, src.height), g = c.getContext('2d');
    const im = src.getContext('2d').getImageData(0, 0, src.width, src.height), d = im.data;
    for (let i = 3; i < d.length; i += 4) if (d[i]) d[i] = 255;
    g.putImageData(im, 0, 0);
    return c;
  };
  // soft=true：贴图有大片半透明边（景深虚化过的）。直接在半透明像素上做 multiply 会把边缘冲成光照色（发白），
  // 所以先用不透明颜色副本乘光照，再按原透明度裁回
  FG.Lit = class {
    constructor(src, soft) { this.src = src; this.col = soft ? FG.opaqueCopy(src) : null; this.out = FG.canvas(src.width, src.height); this.g = this.out.getContext('2d'); this.key = ''; this.t = -1; }
    // haze：数字 = 整张均匀雾量；数组 = 竖直方向的 [画布内 y 像素, 雾量] 渐变节点
    relight(light, hazeCol, haze, now) {
      const q = (c) => ((c[0] / 3) | 0) + ',' + ((c[1] / 3) | 0) + ',' + ((c[2] / 3) | 0);
      const hk = typeof haze === 'number' ? haze.toFixed(2) : haze.map((s) => s[1].toFixed(2)).join('/');
      const key = q(light) + '|' + q(hazeCol) + '|' + hk;
      if (key === this.key || (this.t >= 0 && now - this.t < 0.12 && this.key)) return;
      this.key = key; this.t = now;
      const g = this.g, w = this.out.width, h = this.out.height;
      g.globalCompositeOperation = 'copy'; g.drawImage(this.col || this.src, 0, 0);
      g.globalCompositeOperation = 'multiply'; g.fillStyle = FG.rgb(light); g.fillRect(0, 0, w, h);
      g.globalCompositeOperation = 'destination-in'; g.drawImage(this.src, 0, 0);
      g.globalCompositeOperation = 'source-atop';
      if (typeof haze === 'number') { if (haze > 0.004) { g.fillStyle = FG.rgb(hazeCol, haze); g.fillRect(0, 0, w, h); } }
      else {
        const gr = g.createLinearGradient(0, 0, 0, h);
        for (const s of haze) gr.addColorStop(FG.clamp(s[0] / h, 0, 1), FG.rgb(hazeCol, s[1]));
        g.fillStyle = gr; g.fillRect(0, 0, w, h);
      }
      g.globalCompositeOperation = 'source-over';
    }
  };

  // 按权重随机
  FG.weighted = (items, wf) => {
    let tot = 0;
    const ws = items.map((it) => { const w = Math.max(0, wf(it)); tot += w; return w; });
    if (tot <= 0) return null;
    let r = Math.random() * tot;
    for (let i = 0; i < items.length; i++) { r -= ws[i]; if (r <= 0) return items[i]; }
    return items[items.length - 1];
  };

  // 事件总线
  const handlers = {};
  FG.on = (n, fn) => { (handlers[n] = handlers[n] || []).push(fn); };
  FG.emit = (n, d) => { (handlers[n] || []).forEach((fn) => fn(d)); };

  // 第一人称相机：a 为水平方位角（弧度），z 为水面上的距离（米）
  FG.cam = {
    W: 0, H: 0, f: 0, hor: 0,
    yaw: 0, pitch: 0, tyaw: 0, tpitch: 0,
    camH: 2.2, // 眼睛距水面高度
    shake: 0,
    // px：眼睛的横向平移（米，向右为正）。转头时头会跟着平移几厘米，近处景物因此相对远景错动（运动视差）。
    // 凡是知道距离 z 的投影都要减去 px·f/z；不传 z 视为无穷远
    px: 0,
    ax(a, z) { return this.W / 2 + (a - this.yaw) * this.f - (z ? (this.px * this.f) / z : 0); },
    project(a, z) {
      const s = this.f / z;
      return { x: this.W / 2 + (a - this.yaw) * this.f - this.px * s, y: this.hor + this.camH * s, s };
    },
    // 屏幕 y → 水面距离
    zAt(y) { return (this.camH * this.f) / Math.max(1, y - this.hor); },
  };
})();
