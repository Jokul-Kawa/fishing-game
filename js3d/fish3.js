// 3D 鱼：体形按 fish.js 的 geom 轮廓生成椭圆截面鱼身；皮肤不再直接贴卡通彩绘（大鳞片 + 描边会显得像纸片），
// 而是：① 把彩绘模糊成“底色”，保留每种鱼的配色分区、斑点和色带；② 鳞片在着色器里按真实数量程序生成（鲤鱼一侧约 35 枚一行），
// 每枚鳞片有起伏、鳞缘暗纹和各自略不同的反光，按屏幕上的大小抗锯齿，转动时不会闪；③ 立体眼睛（虹膜 + 瞳孔 + 角膜高光）；
// ④ 背鳍、臀鳍、尾鳍是半透明鳍膜（只保留身体轮廓以外的部分，不和鱼身抢深度）；胸鳍、腹鳍是从体侧伸出来的独立鳍片，会扇动。
// 材质：湿润清漆高光 + 银色鱼的虹彩；动画在顶点着色器里：沿体长的 S 形摆尾 + 整体 C 形甩动。
(function () {
  const T = THREE, FG = window.FG, R3 = FG.r3, clamp = FG.clamp, lerp = FG.lerp;
  const F3 = (FG.fish3 = {});
  const cache = {};
  F3._cache = cache;   // 调试用

  // 彩绘：原图（鳍、杂物用）+ 模糊底色（鱼身用）+ 只剩鳍的图（鳍膜用）
  function paint(sp) {
    if (cache[sp.id]) return cache[sp.id];
    const Lpx = 900, b = FG.fish.bounds(sp, Lpx), pad = 24;
    const W = Math.ceil(b[2] - b[0] + pad * 2), H = Math.ceil(b[3] - b[1] + pad * 2);
    const cv = FG.canvas(W, H), cx = -b[0] + pad, cy = -b[1] + pad, g = cv.getContext('2d');
    FG.fish.draw(g, sp, cx, cy, Lpx, 0, false);
    const im = g.getImageData(0, 0, W, H).data;
    const tex = new T.CanvasTexture(cv); tex.colorSpace = T.SRGBColorSpace; tex.anisotropy = 8;
    const P = { cv, tex, W, H, cx, cy, Lpx, alpha: im };
    if (!sp.junk) {
      // 模糊底色：canvas 的 blur 在预乘空间里做，读回来是按不透明度归一化的颜色，轮廓边上不会发黑
      const bc = FG.canvas(W, H), bg = bc.getContext('2d');
      // 有细斑点的鱼（虹鳟、鲈）只轻微模糊，不然斑点会被抹掉（真鱼的斑点从背到体侧都很清楚）
      const fine = (sp.ap.pat || []).some((q) => q.t === 'spots');
      bg.filter = fine ? 'blur(2.5px)' : 'blur(9px)'; bg.drawImage(cv, 0, 0); bg.filter = 'none';
      const bd = bg.getImageData(0, 0, W, H);
      for (let i = 0; i < W * H; i++) bd.data[i * 4 + 3] = bd.data[i * 4 + 3] > 2 ? 255 : 0;
      bg.putImageData(bd, 0, 0);
      // 轮廓外再往外扩几圈颜色，免得贴图采样到透明区
      bg.globalCompositeOperation = 'destination-over'; bg.filter = 'blur(6px)'; bg.drawImage(bc, 0, 0); bg.filter = 'none'; bg.globalCompositeOperation = 'source-over';
      P.bimg = bg.getImageData(0, 0, W, H).data;
      P.btex = new T.CanvasTexture(bc); P.btex.colorSpace = T.SRGBColorSpace; P.btex.anisotropy = 8;
    }
    return (cache[sp.id] = P);
  }

  // 体形：沿体长的站点 → 椭圆截面。返回像素坐标的轮廓 [{x, t, b, k}]（t 上缘 y，b 下缘 y，k 厚度比）
  function profile(sp, P) {
    const ap = sp.ap, st = [];
    if (ap.long) { // 鳗形：从彩绘透明度里量出每一列的上下缘
      const { W, H, cx, cy, alpha } = P;
      for (let x = 0; x < W; x += 6) {
        let t = -1, bb = -1;
        for (let y = 0; y < H; y++) if (alpha[(y * W + x) * 4 + 3] > 140) { if (t < 0) t = y; bb = y; }
        if (t >= 0 && bb - t > 2) st.push({ x: x - cx, t: t - cy, b: bb - cy, k: 0.85 });
      }
      return st;
    }
    const g = FG.fish.geom(ap, P.Lpx), thick = clamp(ap.T || (1.0 - 1.75 * ap.D), 0.38, 0.72);   // 宽高比：修长的鱼（草鱼、鲈）身体更圆，高背的鱼（鲫）更侧扁
    const t0 = g.T(0), b0 = g.B(0), ym = (t0 + b0) / 2, h0 = (b0 - t0) / 2, bul = g.bulge + g.jaw * 0.6;
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI / 2, f = Math.sin(a); st.push({ x: g.X(0) - bul * Math.cos(a), t: ym - h0 * f, b: ym + h0 * f, k: thick * lerp(0.45, 0.72, i / 6) }); }   // 吻端：从上看是尖的
    const N = 48;
    for (let i = 0; i <= N; i++) {
      const u = Math.pow(i / N, 1.25);
      // 厚度：头部圆、躯干扁、尾柄最扁
      const k = thick * (u < 0.3 ? lerp(0.72, 1, FG.smooth(u / 0.3)) : lerp(1, 0.45, Math.pow((u - 0.3) / 0.7, 1.4)));   // 头部从吻端往后逐渐变宽，到鳃盖后才最宽（以前头比身子还胖，像子弹头）
      st.push({ x: g.X(u), t: g.T(u), b: g.B(u), k });
    }
    return st;
  }
  // 站点表里按 x 插值出该处的上缘、下缘、厚度比
  function stAt(st, x) {
    if (x <= st[0].x) return st[0];
    for (let i = 1; i < st.length; i++) if (st[i].x >= x) { const a = st[i - 1], b = st[i], u = (x - a.x) / Math.max(1e-6, b.x - a.x); return { x, t: lerp(a.t, b.t, u), b: lerp(a.b, b.b, u), k: lerp(a.k, b.k, u) }; }
    return st[st.length - 1];
  }

  // 只剩鳍的图：把身体轮廓以内（向内缩 2 px）挖掉
  function finCanvas(P, st) {
    const c = FG.canvas(P.W, P.H), g = c.getContext('2d'); g.drawImage(P.cv, 0, 0);
    g.globalCompositeOperation = 'destination-out'; g.beginPath();
    g.moveTo(st[0].x + P.cx, (st[0].t + st[0].b) / 2 + P.cy);
    for (const s of st) g.lineTo(s.x + P.cx, s.t + P.cy + 2);
    for (let i = st.length - 1; i >= 0; i--) g.lineTo(st[i].x + P.cx, st[i].b + P.cy - 2);
    g.closePath(); g.fill(); g.globalCompositeOperation = 'source-over';
    const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; return t;
  }
  // 眼睛：虹膜 + 瞳孔贴图
  const eyeTexCache = {};
  function eyeTex(gold) {
    const key = gold ? 'g' : 's'; if (eyeTexCache[key]) return eyeTexCache[key];
    const S = 64, c = FG.canvas(S, S), q = c.getContext('2d'), gr = q.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
    gr.addColorStop(0, '#050505'); gr.addColorStop(0.46, '#070707'); gr.addColorStop(0.5, gold ? '#6a4a16' : '#3a3e44');
    gr.addColorStop(0.62, gold ? '#d6a640' : '#b8c0c8'); gr.addColorStop(0.9, gold ? '#8a6420' : '#6c737b'); gr.addColorStop(1, '#202020');
    q.fillStyle = gr; q.fillRect(0, 0, S, S);
    const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; return (eyeTexCache[key] = t);
  }

  // 截面形状：比椭圆“方”一点（体侧较平）、腹部比背脊饱满。sa = sin(角)：+1 背脊，-1 腹部
  const secZ = (ca, sa, w) => Math.sign(ca) * Math.pow(Math.abs(ca), 0.8) * w * (1 - 0.12 * sa);
  // 体表某点（彩绘像素坐标 x, y）的半宽
  function surfZ(st, x, y) { const s = stAt(st, x), yc = (s.t + s.b) / 2, hh = Math.max(0.5, (s.b - s.t) / 2), sa = clamp((yc - y) / hh, -0.98, 0.98); return secZ(Math.sqrt(1 - sa * sa), sa, hh * s.k); }

  // 鱼身贴图：按（沿体长, 截面角）展开。体侧取模糊彩绘（保留配色分区、斑纹、侧线），越往背脊越接近 back 色、越往腹部越接近 belly 色——
  // 不再把彩绘的上下边缘（描边）拉伸到背上和肚子上
  function skinTex(sp, P, st, head, blen, sc) {
    if (P.skin) return P.skin;
    const BW = 512, BH = 256, cv = FG.canvas(BW, BH), q = cv.getContext('2d'), im = q.createImageData(BW, BH), o = im.data;
    const src = P.bimg, W = P.W, H = P.H, cb = sp.colr.back, cl = sp.colr.belly;
    for (let i = 0; i < BW; i++) {
      const px = (head + ((i + 0.5) / BW) * blen) / sc, s = stAt(st, px), yc = (s.t + s.b) / 2, hh = (s.b - s.t) / 2;
      const ix = clamp(Math.round(px + P.cx), 0, W - 1);
      for (let j = 0; j < BH; j++) {
        const a = ((j + 0.5) / BH) * Math.PI * 2, sa = Math.sin(a), ca = Math.abs(Math.cos(a));
        // 侧面看到的是彩绘在同一高度的颜色；朝上的面（从上往下看到的背）逐渐换成背色，朝下的面换成腹色
        const iy = clamp(Math.round(yc - sa * hh * 0.95 + P.cy), 0, H - 1), k = (iy * W + ix) * 4;
        const wf = 1 - (sa > 0 ? 0.92 * FG.smooth((sa - 0.3) / 0.55) : 0.6 * FG.smooth((-sa - 0.55) / 0.4)), tb = sa > 0 ? cb : cl, d = (j * BW + i) * 4;
        for (let c = 0; c < 3; c++) o[d + c] = tb[c] + (src[k + c] - tb[c]) * wf;
        void ca;
        o[d + 3] = 255;
      }
    }
    q.putImageData(im, 0, 0);
    // 斑点鱼（虹鳟、鲈）：背上也撒斑点——真鱼背部的斑点最密，上面换成背色时会把彩绘里的斑点盖掉
    for (const pt of sp.ap.pat || []) if (pt.t === 'spots') {
      let sd = 7; const rnd = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
      const c = pt.col || '#1b1d18', n = Math.round((pt.n || 40) * 2.4);
      q.fillStyle = c; q.globalAlpha = (pt.a || 0.8) * 0.9;
      for (let i = 0; i < n; i++) {
        const u = lerp(pt.u ? pt.u[0] : 0.1, pt.u ? pt.u[1] : 0.9, rnd()), a = lerp(0.22, 0.78, rnd()) * Math.PI;   // 背上半圈（体侧上部到背脊再到另一侧）
        const rr = lerp(pt.r[0], pt.r[1], rnd()) * BW * 1.05;
        q.beginPath(); q.ellipse(u * BW, (a / (Math.PI * 2)) * BH, rr, rr * 0.9, 0, 0, Math.PI * 2); q.fill();
      }
      q.globalAlpha = 1;
    }
    const t = new T.CanvasTexture(cv); t.colorSpace = T.SRGBColorSpace; t.flipY = false; t.anisotropy = 8;
    return (P.skin = t);
  }
  // 鳍：在彩绘坐标里的“鳍基线 → 鳍缘”网格（rows 行），map3 把彩绘坐标映射到三维；UV 直接取彩绘，所以鳍条、斑点、颜色和图鉴里一样
  function finMesh(P, geo, rows, map3) {
    const pos = [], uv = [], idx = [], n = geo.n, U = (x) => (x + P.cx) / P.W, V = (y) => 1 - (y + P.cy) / P.H;
    for (let i = 0; i <= n; i++) for (let r = 0; r <= rows; r++) {
      const v = r / rows, b = geo.base[i], e = geo.out[i], x = lerp(b[0], e[0], v), y = lerp(b[1], e[1], v);
      const p = map3(x, y, v, i); pos.push(p[0], p[1], p[2]); uv.push(U(x), V(y));
    }
    for (let i = 0; i < n; i++) for (let r = 0; r < rows; r++) { const a = i * (rows + 1) + r, b = a + 1, c = a + rows + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
    const gg = new T.BufferGeometry(); gg.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); gg.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); gg.setIndex(idx); gg.computeVertexNormals();
    return gg;
  }

  // ---------- 着色器补丁 ----------
  const VSX = `
    uniform float uWag, uPhase, uBend, uHead, uLen;
    attribute vec2 aBody; varying vec2 vBody; varying float vXn;
  `;
  const FSX = `
    uniform vec3 uScaleN; uniform vec4 uMouth; uniform float uLenS; varying vec2 vBody; varying float vXn;
    float fh21(vec2 p){ p = fract(p * vec2(234.34, 435.345)); p += dot(p, p + 34.23); return fract(p.x * p.y); }
    vec3 fishBump(vec3 sp, vec3 sn, vec2 dH, float fd){
      vec3 sx = dFdx(sp), sy = dFdy(sp), r1 = cross(sy, sn), r2 = cross(sn, sx); float det = dot(sx, r1) * fd;
      vec3 gr = sign(det) * (dH.x * r1 + dH.y * r2); return normalize(abs(det) * sn - gr);
    }
  `;
  function patch(m, isBody) {
    m.userData.u = { uWag: { value: 0 }, uPhase: { value: 0 }, uBend: { value: 0 }, uHead: { value: 0 }, uLen: { value: 1 }, uScaleN: { value: new T.Vector3(0, 0, 0.25) }, uLenS: { value: 0.3 }, uMouth: { value: new T.Vector4(0.05, -0.1, 0.25, 0.3) } };
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, m.userData.u);
      sh.vertexShader = VSX + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        float xn = clamp((transformed.x - uHead) / uLen, 0., 1.2); vXn = xn; vBody = ${isBody ? 'aBody' : 'vec2(xn, 0.)'};
        // 摆尾：鳃后平滑起波的真实行波；弯曲采用以躯干重心（xn=0.36）为谷底的凹弧（在抄网里腹部贴网底、头尾自然上翘，且吻端 xn=0 精确固定）
        float amp = smoothstep(0.0, 0.22, xn) * mix(0.18, 1.0, xn * xn);
        float cShape = (xn - 0.36) * (xn - 0.36) - 0.1296;
        float wave = sin(xn * 6.0 - uPhase) * uWag * amp + uBend * cShape;
        transformed.z += wave * uLen;
        transformed.x -= abs(wave) * uLen * 0.22 * xn;`);
      if (!isBody) return;
      // 鳞片：uScaleN = (沿体长枚数, 一圈的行数, 鳃盖后缘位置)。按屏幕上一枚鳞片占几个像素淡入，太小就不画（避免闪烁）
      sh.fragmentShader = FSX + sh.fragmentShader
        .replace('#include <map_fragment>', `#include <map_fragment>
          // 鳃盖后缘是向后凸的弧线（中间最靠后，上下往前收，下半收得更多）；前面还有一道淡的前鳃盖线
          float saB = sin(vBody.y * 6.2831853);
          float gx = uScaleN.z - 0.035 * saB * saB - (saB < 0. ? 0.03 * saB * saB : 0.);
          diffuseColor.rgb *= vec3(1.05, 1.0, 0.86);   // 稍微偏暖：天光从上面照，背会被染成蓝灰，真鱼看起来是橄榄色、古铜色
          float scOn = uScaleN.x > 0.5 ? smoothstep(gx, gx + 0.03, vBody.x) * (1. - smoothstep(0.9, 0.97, vBody.x)) : 0.;
          vec2 cc = vec2(vBody.x * uScaleN.x, vBody.y * uScaleN.y);
          float row = floor(cc.y); cc.x += 0.5 * mod(row, 2.);
          vec2 cf = fract(cc), cid = vec2(floor(cc.x), row);
          float pxc = 1. / max(1e-4, max(fwidth(cc.x), fwidth(cc.y)));
          scOn *= smoothstep(2.5, 7., pxc);
          float aa = clamp(1.5 / pxc, 0.02, 0.3);
          float dsc0 = 0.; float dsc = length(vec2(cf.x - 0.05, (cf.y - 0.5) * 1.1));
          float rimOut = smoothstep(0.9 - aa, 0.9 + aa, dsc);           // 越过鳞片游离缘 → 下一枚鳞片
          float pig = smoothstep(0.72, 0.88, dsc) * (1. - rimOut);        // 鳞缘色素暗纹
          float rnd = fh21(cid);
          diffuseColor.rgb *= 1. + scOn * ((rnd - 0.5) * 0.12 - pig * uMouth.z);   // 鳞缘暗纹强度按鱼种（鲤、草鱼的鳞网很明显）
          // 鳃盖后缘：一道细暗纹
          float gill = uScaleN.x > 0.5 ? exp(-pow((vBody.x - gx) / 0.006, 2.)) : 0.;
          float pre = uScaleN.x > 0.5 ? exp(-pow((vBody.x - gx + 0.05 + 0.02 * saB) / 0.004, 2.)) * smoothstep(0.75, 0.2, abs(saB)) : 0.;
          diffuseColor.rgb *= 1. - gill * 0.45 - pre * 0.15;
          // 嘴：从吻端往后一道口裂（略向下斜），两侧对称
          { float mL = uMouth.x, ms = uMouth.y - uMouth.w * vBody.x / max(mL, 1e-3) * 0.25;
            float mouth = exp(-pow((saB - ms) / 0.035, 2.)) * (1. - smoothstep(mL * 0.75, mL, vBody.x)) * step(0.0, cos(vBody.y * 6.2831853) * cos(vBody.y * 6.2831853) - 0.05);
            diffuseColor.rgb *= 1. - mouth * 0.6; }
          // 鳃盖区域（头部）没有鳞，表面更光滑一点
          float headZ = 1. - smoothstep(gx - 0.01, gx + 0.01, vBody.x);
          // 鳞片起伏的梯度：在鳞片坐标里解析求导，再乘上鳞片坐标的屏幕导数（不对 fract 求导，格子边界不会出亮线）
          vec2 gsc = vec2(cf.x - 0.05, (cf.y - 0.5) * 1.21) / max(dsc, 1e-3) / 0.9 * (1. - rimOut) * scOn;
          vec2 dHs = vec2(dot(gsc, vec2(dFdx(cc.x), dFdx(vBody.y * uScaleN.y))), dot(gsc, vec2(dFdy(cc.x), dFdy(vBody.y * uScaleN.y))));
          float cellM = 1. / max(uScaleN.x, 1.);`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          roughnessFactor = clamp(roughnessFactor * (1. + scOn * (rnd - 0.5) * 0.5) * (1. - 0.25 * headZ) + pig * scOn * 0.15, 0.05, 1.);`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          { vec2 dG = vec2(dFdx(vBody.x), dFdy(vBody.x)) * (-2. * (vBody.x - gx) / (0.006 * 0.006)) * gill * 0.0012;
            normal = fishBump(-vViewPosition, normal, dHs * uLenS * cellM * 0.35 + dG * uLenS, faceDirection); }`);
    };
    m.customProgramCacheKey = () => 'fish' + (isBody ? 'B' : 'F');
    return m;
  }

  // ---------- 第十轮：照片皮肤的鱼（真鱼侧面照片 / 图鉴画，tools/fish_photo.py 打包成 assets/fishphoto.js） ----------
  // 鱼身按照片量出的上下缘放样（不含鳍），侧面直接投影照片；背和肚子（照片看不到的面）渐变成照片里量出的背色、腹色；
  // 鳍（照片轮廓减去鱼身）做成中剖面上的半透明鳍面，用同一张图的透明通道。没有照片的鱼种仍用下面的程序画法。
  F3.photo = {};
  F3.init = function () {
    F3.ready = R3.script('assets/fishphoto.js').then(() => Promise.all(Object.entries((window.FGA && FGA.fishphoto) || {}).map(([id, rec]) => new Promise((ok) => {
      const im = new Image();
      im.onload = () => { const t = new T.Texture(im); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4; t.needsUpdate = true; F3.photo[id] = { rec, tex: t }; ok(); };
      im.onerror = () => ok(); im.src = rec.img;
    })))).then(() => { if (FG.ui && FG.ui.modal === 'dex') FG.ui.renderDex(); }).catch(() => {});
    return F3.ready;
  };
  const VSP = `uniform float uWag, uPhase, uBend, uHead, uLen; attribute float aSa; varying float vSa; varying vec2 vFishUv;\n`;
  function patchPhoto(m, isBody, back, belly) {
    m.userData.u = { uWag: { value: 0 }, uPhase: { value: 0 }, uBend: { value: 0 }, uHead: { value: 0 }, uLen: { value: 1 }, uBack: { value: new T.Color().setRGB(back[0] / 255, back[1] / 255, back[2] / 255, T.SRGBColorSpace) }, uBelly: { value: new T.Color().setRGB(belly[0] / 255, belly[1] / 255, belly[2] / 255, T.SRGBColorSpace) } };
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, m.userData.u);
      sh.vertexShader = VSP + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        ${isBody ? 'vSa = aSa; vFishUv = uv;' : 'vSa = 0.; vFishUv = uv;'}
        float xn = clamp((transformed.x - uHead) / uLen, 0., 1.2);
        float amp = smoothstep(0.0, 0.22, xn) * mix(0.18, 1.0, xn * xn);
        float cShape = (xn - 0.36) * (xn - 0.36) - 0.1296;
        float wave = sin(xn * 6.0 - uPhase) * uWag * amp + uBend * cShape;
        transformed.z += wave * uLen;
        transformed.x -= abs(wave) * uLen * 0.22 * xn;`);
      if (!isBody) {
        sh.fragmentShader = 'varying vec2 vFishUv;\n' + sh.fragmentShader
          .replace('#include <map_fragment>', `#include <map_fragment>
            // 真实鱼尾/鱼鳍透明层次：保留 1 px 柔和羽化边，将原本发虚的 62% 幽灵半透提升至扎实鳍条 + 柔透鳍膜，并消除边缘泛白
            float a0 = diffuseColor.a;
            float edge = smoothstep(0.04, 0.24, a0);
            float finCore = smoothstep(0.28, 0.82, a0);
            float ray = 0.5 + 0.5 * sin(vFishUv.y * 190. + vFishUv.x * 38.);
            float baseOp = mix(0.84, 0.97, finCore) - (1. - finCore) * 0.08 * (1. - ray);
            diffuseColor.a = clamp(edge * baseOp, 0., 1.);
            diffuseColor.rgb *= mix(0.84, 1.0, smoothstep(0.08, 0.45, a0));`);
        return;
      }
      sh.fragmentShader = 'uniform vec3 uBack, uBelly; varying float vSa; varying vec2 vFishUv;\n' + sh.fragmentShader
        .replace('#include <map_fragment>', `#include <map_fragment>
          // 照片只有侧面：越朝上越换成背色、越朝下越换成腹色（照片边缘那一圈的明暗/描边不拉伸到背上）
          diffuseColor.rgb = mix(diffuseColor.rgb, uBack, smoothstep(0.72, 0.97, vSa) * 0.9);
          diffuseColor.rgb = mix(diffuseColor.rgb, uBelly, smoothstep(0.78, 0.98, -vSa) * 0.85);`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          // 湿润鱼鳞细微反光起伏，避免照片贴图在高光下发平
          float scGl = sin(vFishUv.x * 240.) * sin(vFishUv.y * 95.) * smoothstep(0.24, 0.30, vFishUv.x);
          roughnessFactor = clamp(roughnessFactor + scGl * 0.07, 0.14, 0.65);`);
    };
    m.customProgramCacheKey = () => 'fishP' + (isBody ? 'B2' : 'F2');
    return m;
  }
  function makePhoto(sp, lenM, PH) {
    const R = PH.rec, ar = R.H / R.W, L0 = R.L[0], L1 = R.L[1], s = lenM / (L1 - L0), xm = (L0 + L1) / 2;
    const N = R.top.length, b0 = R.body[0], b1 = R.body[1];
    const ys0 = (R.top[0] + R.bot[0]) / 2;                               // 吻端高度 = 原点（鱼嘴挂在线上的点）
    const X = (u) => (u - xm) * s, Y = (v) => -(v - ys0) * s;
    let Dmax = 0; for (let i = 0; i < N; i++) Dmax = Math.max(Dmax, R.bot[i] - R.top[i]);
    const ap = sp.ap || {}, thick = clamp(ap.T || (1.0 - 1.75 * Dmax / (L1 - L0)), 0.38, 0.72);
    // 站点：吻端前一个收口点 + 照片量出的 N 个 + 尾柄后一个收口点
    const st = [];
    st.push({ u: b0 - 0.004, t: R.top[0] + (R.bot[0] - R.top[0]) * 0.5, b: R.top[0] + (R.bot[0] - R.top[0]) * 0.5 + 1e-4, k: thick * 0.3 });
    for (let i = 0; i < N; i++) {
      const f = i / (N - 1), u = b0 + (b1 - b0) * f;
      const k = thick * (f < 0.3 ? lerp(0.5, 1, FG.smooth(f / 0.3)) : lerp(1, 0.42, Math.pow((f - 0.3) / 0.7, 1.4)));
      st.push({ u, t: R.top[i], b: R.bot[i], k });
    }
    const lt = st[st.length - 1]; st.push({ u: b1 + 0.006, t: (lt.t + lt.b) / 2 - (lt.b - lt.t) * 0.1, b: (lt.t + lt.b) / 2 + (lt.b - lt.t) * 0.1, k: lt.k * 0.6 });
    const RS = 40, pos = [], uv = [], sa_ = [], idx = [];
    for (const q of st) {
      const yc = (q.t + q.b) / 2, hh = Math.max(1e-5, (q.b - q.t) / 2), w = hh * q.k;
      for (let j = 0; j <= RS; j++) {
        const a = (j / RS) * Math.PI * 2, sa = Math.sin(a), vy = yc - sa * hh;
        pos.push(X(q.u), Y(vy), secZ(Math.cos(a), sa, w) * s);
        uv.push(q.u, 1 - (yc - sa * hh * 0.96) / ar); sa_.push(sa);
      }
    }
    for (let i = 0; i < st.length - 1; i++) for (let j = 0; j < RS; j++) { const a = i * (RS + 1) + j, b = a + 1, c = a + RS + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
    const bg = new T.BufferGeometry();
    bg.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); bg.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); bg.setAttribute('aSa', new T.Float32BufferAttribute(sa_, 1)); bg.setIndex(idx); bg.computeVertexNormals();
    const grp = new T.Group();
    const isSilv = !!(ap.sheen || /bleak|culter|silver|crucian|trout/.test(sp.id));
    const bodyM = patchPhoto(new T.MeshPhysicalMaterial({ map: PH.tex, roughness: 0.34, metalness: isSilv ? 0.14 : 0.04, specularIntensity: 0.85, clearcoat: 0.72, clearcoatRoughness: 0.10, envMapIntensity: 0.45, iridescence: isSilv ? 0.26 : 0.06, iridescenceIOR: 1.45 }), true, R.back, R.belly);
    const mb = new T.Mesh(bg, bodyM); mb.castShadow = true; grp.add(mb);
    // 鳍面：整张照片放在中剖面上，透明通道只留鳍；沿体长细分，跟着摆尾弯；renderOrder 按是否在水面之上动态切换（避免水面反画在空中鱼尾上）
    const finM = patchPhoto(new T.MeshPhysicalMaterial({ map: PH.tex, transparent: true, alphaTest: 0.05, depthWrite: false, side: T.DoubleSide, roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.22, envMapIntensity: 0.22 }), false, R.back, R.belly);
    const fg = new T.PlaneGeometry(s, ar * s, 64, 8); fg.translate(X(0.5), Y(ar / 2), 0);
    const mf = new T.Mesh(fg, finM); mf.renderOrder = 2; mf.castShadow = true; grp.add(mf);
    const mats = [bodyM, finM]; for (const m of mats) { m.userData.u.uHead.value = -lenM / 2; m.userData.u.uLen.value = lenM; }
    // 第十三轮（防穿模）：真实鱼身轮廓（每隔几个站点取一个：中心 x、y，半高 h，半厚 w，局部坐标），网兜按它包鱼——
    // 以前用 3 段等粗胶囊、中线放在吻端高度，鱼背、鱼腹、尾鳍都会从网衣里穿出来
    const prof = [], stepI = Math.max(1, Math.round(st.length / 14));
    for (let i = 0; i < st.length; i += stepI) { const q = st[i]; prof.push({ x: X(q.u), y: Y((q.t + q.b) / 2), h: (q.b - q.t) / 2 * s, w: (q.b - q.t) / 2 * q.k * s }); }
    { const q = st[st.length - 1]; prof.push({ x: X(q.u), y: Y((q.t + q.b) / 2), h: (q.b - q.t) / 2 * s, w: (q.b - q.t) / 2 * q.k * s }); }
    // 尾鳍：从尾柄末端到鱼尾尖，薄片，展开高度约为最大体高的 0.55 倍
    { const yT = prof[prof.length - 1].y, xe = X(L1); if (xe > prof[prof.length - 1].x + 0.005) { prof.push({ x: (prof[prof.length - 1].x + xe) / 2, y: yT, h: Dmax * s * 0.4, w: 0.004 }); prof.push({ x: xe, y: yT, h: Dmax * s * 0.55, w: 0.003 }); } }
    grp.userData = {
      len: lenM, mats, head: -lenM / 2, fins: [], finMeshes: [mf], blen: lenM, halfH: Dmax * s * 0.5, halfW: Dmax * s * 0.5 * thick, photo: true, prof,
      update(wag, phase, bend) { for (const m of this.mats) { const u = m.userData.u; u.uWag.value = wag; u.uPhase.value = phase; u.uBend.value = bend; } },
    };
    return grp;
  }

  // 供渔获卡片 / 图鉴使用的真鱼抠图精灵（合并照片 RGB + 鱼身多边形遮罩 + 鳍透明通道，按鱼种懒生成并缓存）
  const spriteCache = {};
  F3.photoSprite = function (id) {
    if (F3.noPhoto || !F3.photo[id] || !R3.renderer) return null;
    if (spriteCache[id]) return spriteCache[id];
    const PH = F3.photo[id], R = PH.rec, W = 512, H = Math.max(8, Math.round(R.H * (W / R.W)));
    const mcv = FG.canvas(W, H), mg = mcv.getContext('2d');
    const N = R.top.length, b0 = R.body[0], b1 = R.body[1];
    mg.fillStyle = '#fff'; mg.beginPath();
    mg.moveTo(b0 * W, ((R.top[0] + R.bot[0]) * 0.5) * W);
    for (let i = 0; i < N; i++) mg.lineTo((b0 + (b1 - b0) * (i / (N - 1))) * W, R.top[i] * W);
    mg.lineTo(b1 * W, ((R.top[N - 1] + R.bot[N - 1]) * 0.5) * W);
    for (let i = N - 1; i >= 0; i--) mg.lineTo((b0 + (b1 - b0) * (i / (N - 1))) * W, R.bot[i] * W);
    mg.closePath(); mg.fill();
    const maskTex = new T.CanvasTexture(mcv); maskTex.colorSpace = T.NoColorSpace; maskTex.generateMipmaps = false; maskTex.minFilter = T.LinearFilter; maskTex.needsUpdate = true;
    const rt = new T.WebGLRenderTarget(W, H, { type: T.UnsignedByteType, depthBuffer: false, stencilBuffer: false });
    const mat = new T.ShaderMaterial({
      uniforms: { tPhoto: { value: PH.tex }, tBody: { value: maskTex } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = vec2(uv.x, 1.0 - uv.y); gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `uniform sampler2D tPhoto, tBody; varying vec2 vUv;
        vec3 linToSrgb(vec3 c){ c = max(c, vec3(0.0)); return mix(c * 12.92, pow(c, vec3(1.0 / 2.4)) * 1.055 - 0.055, step(vec3(0.0031308), c)); }
        void main(){ vec4 p = texture2D(tPhoto, vUv); float b = texture2D(tBody, vUv).r;
          gl_FragColor = vec4(linToSrgb(p.rgb), clamp(max(p.a, b), 0.0, 1.0)); }`,
      blending: T.NoBlending, depthTest: false, depthWrite: false,
    });
    const geo = new T.PlaneGeometry(2, 2), qm = new T.Mesh(geo, mat), sc = new T.Scene();
    qm.frustumCulled = false; sc.add(qm);
    const ortho = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const r = R3.renderer, prevRT = r.getRenderTarget();
    r.setRenderTarget(rt); r.clear(); r.render(sc, ortho);
    const px = new Uint8Array(W * H * 4);
    r.readRenderTargetPixels(rt, 0, 0, W, H, px);
    r.setRenderTarget(prevRT);
    rt.dispose(); maskTex.dispose(); mat.dispose(); geo.dispose();
    const cv = FG.canvas(W, H), g = cv.getContext('2d'), sil = FG.canvas(W, H), sg = sil.getContext('2d');
    const im = new ImageData(new Uint8ClampedArray(px.buffer), W, H);
    const sim = sg.createImageData(W, H), sd = sim.data;
    let x0 = W, y0 = H, x1 = 0, y1 = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const k = (y * W + x) * 4, a = px[k + 3];
      sd[k] = 52; sd[k + 1] = 66; sd[k + 2] = 86; sd[k + 3] = a;
      if (a > 16) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    if (x1 <= x0) { x0 = 0; y0 = 0; x1 = W - 1; y1 = H - 1; }
    g.putImageData(im, 0, 0); sg.putImageData(sim, 0, 0);
    return (spriteCache[id] = { cv, sil, W, H, L0: R.L[0], L1: R.L[1], box: [x0, y0, x1 + 1, y1 + 1] });
  };

  // 释放单条鱼的几何与材质（共享贴图由缓存复用，不释放），避免每钓一条鱼 / 每次跃水泄漏 GPU 显存
  F3.dispose = function (grp) {
    if (!grp) return;
    grp.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) { for (const m of Array.isArray(o.material) ? o.material : [o.material]) m.dispose(); }
    });
  };
  // 生成一条 3D 鱼（长度 lenM 米），头朝 -x、背朝 +y、左侧面朝 +z
  F3.make = function (sp, lenM) { const g = make0(sp, lenM); R3.uwAll(g); return g; };   // 水下按深度着色（core3 R3.underwater）
  function make0(sp, lenM) {
    if (!sp.junk && F3.photo[sp.id] && !F3.noPhoto) return makePhoto(sp, lenM, F3.photo[sp.id]);
    const grp = new T.Group();
    if (sp.junk) { // 杂物：几层贴图叠出一点厚度
      const P = paint(sp), sc = lenM / P.Lpx;
      const mat = new T.MeshStandardMaterial({ map: P.tex, alphaTest: 0.5, side: T.DoubleSide, roughness: 0.7 });
      for (let i = 0; i < 6; i++) { const q = new T.Mesh(new T.PlaneGeometry(P.W * sc, P.H * sc), mat); q.position.z = (i - 2.5) * lenM * 0.012; q.castShadow = true; grp.add(q); }
      grp.userData = { len: lenM, junk: true, update() {} };
      return grp;
    }
    const ap = sp.ap, P = paint(sp), sc = lenM / P.Lpx, st = profile(sp, P);
    const RS = 40, pos = [], uv = [], body = [], idx = [];
    const head = st[0].x * sc, tail = (P.W - P.cx) * sc, blen = tail - head;
    for (let i = 0; i < st.length; i++) {
      const s = st[i], yc = (s.t + s.b) / 2, hh = Math.max(0.5, (s.b - s.t) / 2), w = hh * s.k;
      for (let j = 0; j <= RS; j++) {
        const a = (j / RS) * Math.PI * 2, sa = Math.sin(a), y = yc - sa * hh, z = secZ(Math.cos(a), sa, w);
        const bu = (s.x * sc - head) / blen;
        pos.push(s.x * sc, -y * sc, z * sc); uv.push(bu, j / RS); body.push(bu, j / RS);
      }
    }
    for (let i = 0; i < st.length - 1; i++) for (let j = 0; j < RS; j++) { const a = i * (RS + 1) + j, b = a + 1, c = a + RS + 1, d = c + 1; idx.push(a, c, b, b, c, d); }   // 绕向朝外（以前反了：画出来的是鱼身内壁，从上面看到的是肚子内侧）
    const bg = new T.BufferGeometry();
    bg.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); bg.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    bg.setAttribute('aBody', new T.Float32BufferAttribute(body, 2)); bg.setIndex(idx);
    bg.computeVertexNormals();
    const glow = sp.glow ? new T.Color(sp.glow) : null;
    const silver = !!ap.sheen || /bleak|moon|ice/.test(sp.id);
    // 鳞片数：按彩绘里的鳞片半径换算成真实的侧线鳞数（鲤 ~30、草鱼 ~35、鳊白条 ~60、鲈 ~80、鳜/虹鳟 >110），无鳞鱼为 0
    const Ns = ap.scale ? clamp(1.25 / ap.scale, 18, 140) : 0;
    let per = 0; for (let i = 6; i < st.length - 6; i++) { const s = st[i], hh = (s.b - s.t) / 2, w = hh * s.k; per += Math.PI * (3 * (hh + w) - Math.sqrt((3 * hh + w) * (hh + 3 * w))); }
    per = per / Math.max(1, st.length - 12) * sc;
    const Nr = Math.max(8, Math.round(Ns * per / blen * 1.05));
    const gillU = ap.long ? 0.12 : clamp(((ap.eye ? ap.eye.u : 0.09) + 0.13), 0.12, 0.35);
    const skin = skinTex(sp, P, st, head, blen, sc);
    const bodyM = patch(new T.MeshPhysicalMaterial({
      map: skin, roughness: 0.38, metalness: silver ? 0.3 : 0.04, specularIntensity: 0.9,
      clearcoat: 0.45, clearcoatRoughness: 0.12, envMapIntensity: 0.4, iridescence: silver ? 0.4 : 0, iridescenceIOR: 1.5,   // 天光反射太强会把整条鱼染成蓝灰色
      emissive: glow || 0x000000, emissiveMap: glow ? skin : null, emissiveIntensity: glow ? 0.35 : 0,
    }), true);
    bodyM.userData.u.uScaleN.value.set(Ns, Nr, gillU); bodyM.userData.u.uLenS.value = blen;
    { const mo = ap.mouth || {}; bodyM.userData.u.uMouth.value.set((mo.gape || 0.05) * (mo.big ? 1.1 : 1.4) + 0.012, -0.12 - (mo.y || 0) * 1.6, 0.14 + 0.62 * (ap.scEdge || 0.2), mo.tilt || 0.25); }
    const mb = new T.Mesh(bg, bodyM); mb.castShadow = true; mb.receiveShadow = false; grp.add(mb);
    const mats = [bodyM], fins = [], finMeshes = [];
    const finOpt = { map: P.tex, transparent: true, alphaTest: 0.04, depthWrite: false, side: T.DoubleSide, roughness: 0.45, clearcoat: 0.4, clearcoatRoughness: 0.2,
      emissive: glow || 0x000000, emissiveMap: glow ? P.tex : null, emissiveIntensity: glow ? 0.4 : 0 };
    if (ap.long) {
      // 鳗形：鳍是贯穿全身的窄带，仍用中剖面上的鳍膜
      const finM = patch(new T.MeshPhysicalMaterial(Object.assign({}, finOpt, { map: finCanvas(P, st) })), false);
      const fg = new T.PlaneGeometry(P.W * sc, P.H * sc, 48, 4); fg.translate((P.W / 2 - P.cx) * sc, -(P.H / 2 - P.cy) * sc, 0);
      const mf = new T.Mesh(fg, finM); mf.renderOrder = 2; grp.add(mf); mats.push(finM); finMeshes.push(mf);
    } else {
      // 背鳍、脂鳍、臀鳍、尾鳍：按图鉴里同样的鳍形做成真实的鳍面（在中剖面上，鳍基埋进身体里），会跟着摆尾
      const pr = FG.fish.parts(sp, P.Lpx), g0 = pr.g;
      const finM = patch(new T.MeshPhysicalMaterial(finOpt), false); mats.push(finM);
      const mid = (x, y, v) => [x * sc, -y * sc, 0];
      const add = (gg, m, ro) => { const me = new T.Mesh(gg, m); me.renderOrder = ro; grp.add(me); finMeshes.push(me); return me; };
      for (const d of pr.dors) add(finMesh(P, d.geo, 5, mid), finM, 2);
      if (pr.anal) add(finMesh(P, pr.anal.geo, 5, mid), finM, 2);
      if (pr.adip) add(finMesh(P, pr.adip, 3, mid), finM, 2);
      const tl = FG.fish.tailOutline(g0, ap), N = tl.pts.length, tgeo = { n: N - 1, base: [], out: [] };
      for (let k = 0; k < N; k++) { tgeo.base.push([g0.xp - 0.14 * tl.T, g0.yc + lerp(-tl.hp, tl.hp, k / (N - 1)) * 0.9]); tgeo.out.push([g0.xp + tl.pts[k][0], g0.yc + tl.pts[k][1]]); }
      add(finMesh(P, tgeo, 6, mid), finM, 2);
      // 胸鳍、腹鳍：从体侧鳍基处向外斜伸（张开角 splay），绕鳍基线扇动
      const fm = new T.MeshPhysicalMaterial(finOpt);
      const side = (geo, sd, splay, flapA) => {
        const b0 = geo.base[0], b1 = geo.base[geo.n], cx = (b0[0] + b1[0]) / 2, cy = (b0[1] + b1[1]) / 2, cz = sd * surfZ(st, cx, cy) * 0.94;
        const gg = finMesh(P, geo, 4, (x, y, v, i) => {
          const b = geo.base[i], dx = x - b[0], dy = y - b[1], dl = Math.hypot(dx, dy), zb = sd * surfZ(st, b[0], b[1]) * 0.94;
          return [(x - cx) * sc, -(b[1] + dy * Math.cos(splay) - cy) * sc, (zb + sd * dl * Math.sin(splay) - cz) * sc];
        });
        const piv = new T.Group(); piv.position.set(cx * sc, -cy * sc, cz * sc); const me = new T.Mesh(gg, fm); me.renderOrder = 2; piv.add(me); grp.add(piv); finMeshes.push(me);
        const ax = new T.Vector3((b1[0] - b0[0]) * sc, -(b1[1] - b0[1]) * sc, 0).normalize();
        fins.push({ piv, ax, side: sd, amp: flapA, ph: Math.random() * 6 });
      };
      for (const sd of [1, -1]) { side(pr.pect, sd, 0.55, 0.35); side(pr.pelv, sd, 0.42, 0.2); }
    }
    // 眼睛：虹膜/瞳孔圆片 + 鼓起的透明角膜
    if (ap.eye && !ap.long) {
      const g0 = FG.fish.geom(ap, P.Lpx), e = ap.eye, [ex, ey] = g0.P(e.u, e.v), r = Math.max(1.5, e.r * g0.Lb * 0.82);
      const zs = surfZ(st, ex, ey);
      const gold = /carp|crucian|koi|grass|dragon|mandarin/.test(sp.id);
      const iris = new T.MeshPhysicalMaterial({ map: eyeTex(gold), roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.02 });
      const cornea = new T.MeshPhysicalMaterial({ color: 0x0a0c0e, roughness: 0.03, metalness: 0, clearcoat: 1, clearcoatRoughness: 0, transparent: true, opacity: 0.25, depthWrite: false });
      for (const sd of [1, -1]) {
        const eg = new T.Group(); eg.position.set(ex * sc, -ey * sc, sd * (zs - r * 0.02) * sc);   // 虹膜贴在体表上，角膜鼓出体表
        if (sd < 0) eg.rotation.y = Math.PI;
        const d = new T.Mesh(new T.CircleGeometry(r * sc, 24), iris); d.position.z = r * 0.05 * sc; eg.add(d);
        const dome = new T.Mesh(new T.SphereGeometry(r * sc * 1.02, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2).scale(1, 1, 0.45), cornea); dome.renderOrder = 4; eg.add(dome);
        grp.add(eg);
      }
    }
    for (const m of mats) { m.userData.u.uHead.value = head; m.userData.u.uLen.value = blen; }
    grp.userData = {
      len: lenM, mats, head, fins, finMeshes, blen, halfH: (ap.D || 0.2) * lenM * 0.5,
      // wag 摆幅、phase 相位、bend 弯曲（单位：体长）
      update(wag, phase, bend) {
        for (const m of this.mats) { const u = m.userData.u; u.uWag.value = wag; u.uPhase.value = phase; u.uBend.value = bend; }
        const flap = clamp(wag * 3, 0.15, 1);
        for (const f of this.fins) { f.ph += 0.016 * (3 + 9 * flap); f.piv.quaternion.setFromAxisAngle(f.ax, f.side * f.amp * flap * Math.sin(f.ph)); }
      },
    };
    return grp;
  }

  // ---------- 摆放：搏鱼末段浮在水面上 / 提出水后挂在线上（位置来自 rig3 的两质点鱼身 FG.rig.fishB） ----------
  let hung = null, hungId = '';
  const xAx = new T.Vector3(), yAx = new T.Vector3(), zAx = new T.Vector3(), tmp = new T.Vector3(), up = new T.Vector3(0, 1, 0), m4 = new T.Matrix4(), qTw = new T.Quaternion();
  let twist = 0;
  F3.update = function (dt) {
    const g = FG.game, rg = FG.rig; if (!g || !rg || !rg.fishB) return;
    const FB = rg.fishB, c = FB.gone ? null : FB.mode === 'surface' ? g.fish : FB.mode === 'air' ? (g.catch || FB.relCatch) : null;   // relCatch：放回水里时还要画
    if (F3.caps) F3.caps.on = false;
    if (!c || !c.sp) { if (hung) hung.visible = false; return; }
    const key = c.sp.id + ':' + (c.len || 0);
    if (key !== hungId) {
      if (hung) { R3.scene.remove(hung); F3.dispose(hung); }
      const lenM = c.sp.junk ? 0.28 : clamp((c.len || 25) / 100, 0.08, 1.6);
      hung = F3.make(c.sp, lenM); R3.scene.add(hung); hungId = key;
    }
    hung.visible = true;
    const ud = hung.userData;
    xAx.copy(FB.t).sub(FB.m); if (xAx.lengthSq() < 1e-8) xAx.set(1, 0, 0); xAx.normalize();   // 头 → 尾 = 鱼的 +x
    if (FB.mode === 'surface') {
      // 水平侧向与竖直之间按 roll 插值：xAx × up 使 roll=0 时背朝 +y 正着游，roll→π/2 时侧翻露出侧腹
      tmp.crossVectors(xAx, up);
      if (tmp.lengthSq() < 1e-6) tmp.set(-1, 0, 0); else tmp.normalize();
      zAx.copy(tmp).multiplyScalar(Math.cos(FB.roll)).addScaledVector(up, Math.sin(FB.roll));
    } else if (FB.swim > 0) {
      // 放生入水游走：从入水瞬间的侧躺迅速翻正为背朝上（xAx × up → yAx=+up），并随转弯微微压坡侧倾，彻底告别死鱼侧漂/翻肚
      tmp.crossVectors(xAx, up);
      if (tmp.lengthSq() < 1e-6) tmp.set(-1, 0, 0); else tmp.normalize();
      const bank = clamp((FB.swimCurve || 0) * 0.32, -0.22, 0.22) * (1 - clamp(Math.abs(FB.swimRoll || 0) / 1.2, 0, 1));
      const r = (FB.swimRoll || 0) + bank;
      zAx.copy(tmp).multiplyScalar(Math.cos(r)).addScaledVector(up, Math.sin(r));
      twist = 0;
    } else if (rg.net && rg.net.inNet) {
      // 躺在网兜里：鱼侧躺顺着网兜微倾朝向双眼（船上端网时完整清晰呈现光泽侧腹）
      zAx.copy(rg.net.n).lerp(up, FG.boat && FG.boat.onBoard ? 0.22 : 0.5);
      if (zAx.dot(tmp.copy(R3.camera.position).sub(FB.m)) < 0) zAx.negate();
      twist = 0;
    } else {
      // 挂着：侧面大致朝向镜头，绕线慢慢转、挣扎时扭身；手捏线展示时稳定露出完整侧身（±15° 柔和微晃）
      const held = FB.holdK || 0;
      twist += dt * (0.45 * Math.cos(FG.env.t * 0.8) + (FB.burst ? lerp(1.9, 0.65, held) * Math.sin(FB.phase * 0.35) : 0));
      const lim = lerp(1.15, 0.24, held);
      twist *= Math.exp(-dt * (0.5 + 2.4 * held));
      zAx.copy(R3.camera.position).sub(FB.m);
      qTw.setFromAxisAngle(xAx, clamp(twist, -lim, lim)); zAx.applyQuaternion(qTw);
    }
    zAx.addScaledVector(xAx, -zAx.dot(xAx)).normalize();
    yAx.crossVectors(zAx, xAx);
    m4.makeBasis(xAx, yAx, zAx); hung.quaternion.setFromRotationMatrix(m4);
    if (rg.net && rg.net.inNet) {
      // 网兜里按 m..t 中点实打实贴网底摆放（移除额外 +zAx 抬升偏移，让鱼体中腹直接压坐在网底承托面上，彻底告别“悬浮半空”感！）
      hung.position.copy(FB.m).lerp(FB.t, 0.5).addScaledVector(xAx, -((ud.head || -ud.len / 2) + FB.Lc * 0.5));
    } else {
      hung.position.copy(FB.m).addScaledVector(xAx, -(ud.head || -ud.len / 2));
    }
    // 鱼尾/鱼鳍渲染顺序按水面动态切换：在空中或抄网抬出水面时 renderOrder=2（晚于水面 -1，防止湖水反盖住鱼尾发虚）；完全沉入水下时 -2（被水面半透覆盖）
    if (ud.finMeshes) {
      const subVis = (FB.mode === 'surface' && Math.max(FB.m.y, FB.t.y) < 0.03) || (FB.swim > 0 && Math.max(FB.m.y, FB.t.y) < -0.02);
      const ro = subVis ? -2 : 2;
      for (const fm of ud.finMeshes) fm.renderOrder = ro;
    }
    // 第十三轮：先把本帧的摆尾 / 弯曲写进着色器参数，下面的轮廓站点要用同一组值（以前用的是上一帧的，甩尾时尾巴和网衣差 2–3 cm）
    if (!ud.junk) {
      const disp = !(rg.net && rg.net.inNet) && !(FB.swim > 0) && (FB.holdK || 0) > 0.5 ? FB.holdK : 0;
      ud.update(FB.wag * lerp(1, 0.55, disp), FB.phase, FB.bend * lerp(1, 0.35, disp));
    }
    // 给网兜用的鱼身中线（按画出来的弯曲算：吻端、身体中段、尾鳍末端），网衣绕着它包
    if (!ud.junk && ud.head != null) {
      hung.updateMatrixWorld(true);
      const bl = ud.blen, cp = F3.caps || (F3.caps = { p: [new T.Vector3(), new T.Vector3(), new T.Vector3(), new T.Vector3()], r: 0.05 });
      const u = ud.mats[0].userData.u;
      [0, 0.35, 0.7, 1].forEach((xn, i) => {
        const cS = (xn - 0.36) * (xn - 0.36) - 0.1296;
        const off = u.uBend.value * cS * bl;
        cp.p[i].set(ud.head + xn * bl - Math.abs(off) * 0.22 * xn, 0, off).applyMatrix4(hung.matrixWorld);
      });
      cp.r = ud.halfH; cp.w = ud.halfW || ud.halfH * 0.45; cp.n = cp.n || new T.Vector3(); cp.n.copy(zAx); cp.on = true;   // n：体侧法线（鱼侧躺时朝上），w：半厚度
      // 真实轮廓站点（按着色器同样的摆尾/弯曲公式算到世界坐标）：c 中心、h 半高、w 半厚、n 体侧法线、ax 沿体轴
      if (ud.prof) {
        const P = ud.prof, S = cp.st || (cp.st = P.map(() => ({ c: new T.Vector3(), n: new T.Vector3(), ax: new T.Vector3(), h: 0, w: 0 })));
        const hd = u.uHead.value, L = u.uLen.value;
        for (let i = 0; i < P.length; i++) {
          const xn = clamp((P[i].x - hd) / L, 0, 1.2);
          const sm = clamp(xn / 0.22, 0, 1), amp = (sm * sm * (3 - 2 * sm)) * lerp(0.18, 1.0, xn * xn);
          const cS = (xn - 0.36) * (xn - 0.36) - 0.1296;
          const wave = Math.sin(xn * 6.0 - u.uPhase.value) * u.uWag.value * amp + u.uBend.value * cS;
          S[i].c.set(P[i].x - Math.abs(wave) * L * 0.22 * xn, P[i].y, wave * L).applyMatrix4(hung.matrixWorld); S[i].h = P[i].h; S[i].w = P[i].w;
        }
        yAx.set(0, 1, 0).transformDirection(hung.matrixWorld);
        for (let i = 0; i < P.length; i++) {
          const a = S[Math.max(0, i - 1)].c, b = S[Math.min(P.length - 1, i + 1)].c;
          S[i].ax.copy(b).sub(a).normalize(); S[i].n.crossVectors(S[i].ax, yAx).normalize();
        }
        cp.nst = P.length;
        // 第十三轮：鱼身最低点不低于下面木头的顶面（躺在网兜里时还要垫着网线 1.2 cm）。以前只挡鱼嘴、鱼尾两个质点，
        // 鱼身中段、宽厚的大鱼会沉进木板 2 cm 多；网衣被木板顶上来又被鱼身推下去，就穿进鱼肚子里
        const PR = FG.boat && FG.boat.onBoard ? null : FG.pier;
        if (PR && PR.solidReady) {
          const mg = rg.net && rg.net.inNet ? 0.012 : 0.003; let lift = 0;
          for (let i = 0; i < P.length; i++) {
            const Si = S[i], yp = tmp.copy(yAx).addScaledVector(Si.ax, -yAx.dot(Si.ax)).normalize();
            const ext = Math.hypot(Si.h * yp.y, Si.w * Si.n.y), top = PR.topR(Si.c.x, Si.c.z, Math.max(Si.h, Si.w));
            if (top > -1e3 && Si.c.y - ext < top + mg && Si.c.y > top - 0.25) lift = Math.max(lift, top + mg - (Si.c.y - ext));
          }
          if (lift > 0) {
            hung.position.y += lift; hung.updateMatrixWorld(true);
            for (let i = 0; i < P.length; i++) S[i].c.y += lift;
            for (const p of cp.p) p.y += lift;
            for (const q of [FB.m, FB.t, FB.pm, FB.pt]) if (q) q.y += lift;   // 物理质点一起抬，不产生速度
          }
        }
      } else cp.nst = 0;
    }
  };
})();
