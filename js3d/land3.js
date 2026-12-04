// 地形：360° 完整闭环大湖、多生态湖湾、湖心孤岛、赤壁峭壁与四周环抱远山的一体高度场。
// 网格结构：内区覆盖全湖 1240×1060 m 的精密网格（全湖岸线、海峡、孤岛、栈桥湾统一高密度），
// 外圈由内区四条边界直接无缝径向外扩至 7.5 km 远山，360° 任意位置自由划船环顾零穿帮。
// 同时烘焙 512×512 全湖水深/离岸/水质生态图（L.lakeMapTex / L.lakeMapData），供水面真实水深光学与实时湖域航图共用。
(function () {
  const T = THREE, FG = window.FG, R3 = FG.r3, env = FG.env, clamp = FG.clamp, smooth = FG.smooth;
  const L = (FG.land = {});

  // 全湖内区边界（同时作为 lakeMap 纹理与航图的世界映射区间）
  L.MAP_BOUNDS = { x0: -620, x1: 620, z0: -820, z1: 240 };

  // ---------- 闭环大湖的形状（有符号距离，岸上为正，水域为负，单位米） ----------
  const ell = (x, z, cx, cz, rx, rz) => (Math.hypot((x - cx) / rx, (z - cz) / rz) - 1) * Math.min(rx, rz);
  const smin = (a, b, k) => { const h = clamp(0.5 + (0.5 * (b - a)) / k, 0, 1); return b + (a - b) * h - k * h * (1 - h); };
  const smax = (a, b, k) => -smin(-a, -b, k);

  L.lakeSd = function (x, z) {
    const bay = ell(x, z, 1.5, -68, 28, 76);                 // 静水老栈桥南湾（z≈+8 为岸端，宽敞深水直通主湖）
    const bayMouth = ell(x, z, 0, -124, 58, 38);             // 南湾豁口宽阔水道（彻底打通栈桥湾↔主湖/荷湾/东水道，绝无暗沙卡口）
    const main = ell(x, z, 0, -370, 340, 245);               // 开阔主湖盆（雪峰镜湖深渊）
    const lotus = ell(x, z, -245, -145, 138, 105);           // 西南十里荷湾
    const westPass = ell(x, z, -110, -135, 92, 58);          // 栈桥湾出湾向西入荷湾宽水道
    const strait = ell(x, z, -258, -285, 38, 95);            // 古石拱桥海峡水道
    const cliffBay = ell(x, z, -275, -435, 125, 100);        // 西北赤壁飞瀑峡湾
    const woods = ell(x, z, 285, -345, 140, 130);            // 东南沉木迷雾幽谷
    const eastReturn = ell(x, z, 145, -150, 120, 100);       // 东归渡/环岛南水道

    let d = smin(bay, bayMouth, 22);
    d = smin(d, main, 30);
    d = smin(d, lotus, 26);
    d = smin(d, westPass, 26);
    d = smin(d, strait, 18);
    d = smin(d, cliffBay, 26);
    d = smin(d, woods, 30);
    d = smin(d, eastReturn, 28);

    // 古石桥海峡两侧收束岬角：桥台实打实立于两岸，中间保留 ~32 m 宽深水桥洞水道
    d = smax(d, -ell(x, z, -304, -285, 31, 32), 9);
    d = smax(d, -ell(x, z, -210, -285, 33, 32), 9);

    // 湖心雾松孤岛（自然形成环岛闭环航道）
    d = smax(d, -ell(x, z, 152, -238, 32, 27), 8);
    // 主湖偏西青石小屿（双水道层次感）
    d = smax(d, -ell(x, z, -96, -245, 22, 18), 7);

    // 自然岸线噪声（栈桥湾、石桥海峡、孤岛处衰减以保证精确通航）
    const nearPier = smooth(Math.hypot(x, z) / 28);
    const nearStrait = smooth(Math.hypot(x + 258, z + 285) / 52);
    const nearIsle = smooth(Math.hypot(x - 152, z + 238) / 50);
    const nAmp = 0.30 + 0.70 * Math.min(nearPier, nearStrait, nearIsle);
    d += ((FG.noise2(x * 0.014, z * 0.014, 3) - 0.5) * 18 + (FG.noise2(x * 0.055, z * 0.055, 5) - 0.5) * 4.0) * nAmp;
    return d;
  };

  // 解析岸线梯度（指向陆地方向），用于船体柔和防搁浅滑移与岸边布置
  L.lakeGrad = function (x, z, out) {
    const e = 0.8;
    const gx = L.lakeSd(x + e, z) - L.lakeSd(x - e, z);
    const gz = L.lakeSd(x, z + e) - L.lakeSd(x, z - e);
    const len = Math.hypot(gx, gz) || 1;
    out = out || { x: 0, z: 0 };
    out.x = gx / len; out.z = gz / len;
    return out;
  };

  // 真实水深（米）：浅湾荷塘 1.5–3.2 m 清澈见底，湖心深渊 6.5–8.5 m 幽深沉静
  L.depth = function (x, z) {
    const d = L.lakeSd(x, z);
    if (d >= 0) return 0;
    const lotusShallow = Math.exp(-((x + 240) ** 2 + (z + 145) ** 2) / (155 * 155));
    const woodsShallow = Math.exp(-((x - 285) ** 2 + (z + 350) ** 2) / (145 * 145));
    const maxD = 8.4 - 4.8 * lotusShallow - 2.6 * woodsShallow;
    return Math.min(maxD, (-d) * (0.14 - 0.05 * lotusShallow)) + 0.08;
  };

  const ridged = (x, z, s) => {
    let v = 0, a = 0.5, t = 0;
    for (let i = 0; i < 6; i++) {
      const n = 1 - Math.abs(FG.noise2(x, z, s + i * 7) * 2 - 1);
      v += n * n * a; t += a; x = x * 2.07 + 3.1; z = z * 2.07 + 1.3; a *= 0.5;
    }
    return v / t;
  };

  // 西北赤壁峭壁强度（供高度场与着色器红岩染色共用）
  L.cliffWeight = function (x, z) {
    const dx = (x + 382) / 115, dz = (z + 522) / 100;
    return Math.exp(-(dx * dx + dz * dz));
  };

  L.height = function (x, z) {
    const d = L.lakeSd(x, z);
    if (d < 0) return -L.depth(x, z);

    // 基础岸坡：水线边缘先明快抬升再舒缓展开
    let h = -0.04 + 0.34 * smooth(d / 1.3) + 0.62 * smooth(d / 9.5);
    h += smooth((d - 3.5) / 72) * (2.2 + 16 * FG.fbm2(x * 0.006, z * 0.006, 4, 11));
    h += (FG.fbm2(x * 0.14, z * 0.14, 3, 21) - 0.5) * 0.52 * smooth(d / 6);

    // 湖心雾松孤岛 & 西青石小屿自然花岗岩隆起
    const isleK = Math.exp(-((x - 152) ** 2 + (z + 238) ** 2) / (36 * 36));
    if (isleK > 0.02) h += isleK * smooth(d / 5) * (6.2 + 2.8 * FG.fbm2(x * 0.08, z * 0.08, 3, 61));
    const midK = Math.exp(-((x + 96) ** 2 + (z + 245) ** 2) / (26 * 26));
    if (midK > 0.02) h += midK * smooth(d / 4) * (4.4 + 2.0 * FG.fbm2(x * 0.09, z * 0.09, 3, 67));

    // 古石桥两岸桥台微抬，顺接石拱桥面
    const bAbut = Math.exp(-((z + 285) ** 2) / (30 * 30)) * (Math.exp(-((x + 286) ** 2) / (26 * 26)) + Math.exp(-((x + 230) ** 2) / (26 * 26)));
    if (bAbut > 0.02) h += bAbut * smooth(d / 2.2) * 2.4;

    // 西北赤壁飞瀑峭壁：临水陡然拔起 42–56 m 的壮阔绝壁
    const cw = L.cliffWeight(x, z);
    if (cw > 0.01) {
      const cliffRise = smooth(d / 9.5);
      const strata = 0.85 + 0.30 * FG.fbm2(x * 0.028, z * 0.028, 4, 71);
      h += cw * cliffRise * 52 * strata;
    }

    // 360° 环湖林丘与宏伟远山（以大湖几何中心 (0, -320) 为圆心，北面雪峰最高，东西南三面环山无死角）
    const R = Math.hypot(x, z + 320);
    const northBoost = 0.72 + 0.45 * smooth((-z - 250) / 900); // 北岸雪峰更巍峨，南面略舒缓不压抑栈桥
    const hill = smooth((R - 540) / 480);
    if (hill > 0) h += hill * (24 + 92 * FG.fbm2(x * 0.0024, z * 0.0024, 4, 31)) * (0.78 + 0.32 * northBoost);
    const m = smooth((R - 1220) / 1480);
    if (m > 0) {
      h += m * (145 + 680 * ridged(x * 0.00078, z * 0.00078, 41)) * (0.62 + 0.68 * FG.noise2(x * 0.00032, z * 0.00032, 9)) * northBoost;
    }
    return h;
  };
  L.cut = 0;

  // 烘焙 512×512 全湖水深/离岸/水质图（~10ms CPU，一次性生成，供 water3 真实水深光学 + UI 实时湖泊航图共用）
  L.bakeLakeMap = function () {
    const N = 512, B = L.MAP_BOUNDS;
    const data = new Uint8Array(N * N * 4);
    for (let j = 0; j < N; j++) {
      const v = j / (N - 1);
      const z = B.z0 + v * (B.z1 - B.z0);
      for (let i = 0; i < N; i++) {
        const u = i / (N - 1);
        const x = B.x0 + u * (B.x1 - B.x0);
        const sd = L.lakeSd(x, z);
        const dep = sd < 0 ? L.depth(x, z) : 0;
        const k = (j * N + i) * 4;
        // R: 归一化水深 [0..8.5m] -> [0..255]
        data[k] = Math.round(clamp(dep / 8.5, 0, 1) * 255);
        // G: 有符号离岸距离 [-80..+80m] -> [0..255]（128 为水岸线）
        data[k + 1] = Math.round(clamp(0.5 + sd / 160, 0, 1) * 255);
        // B: 生态水色倾向（0=深渊冰川青蓝, 128=中性清湖, 255=荷湾/幽谷翠绿）
        const kLotus = Math.exp(-((x + 240) ** 2 + (z + 145) ** 2) / (180 * 180));
        const kWoods = Math.exp(-((x - 285) ** 2 + (z + 350) ** 2) / (170 * 170));
        const kSnow = Math.exp(-((x - 5) ** 2 + (z + 520) ** 2) / (230 * 230));
        const kCliff = Math.exp(-((x + 275) ** 2 + (z + 435) ** 2) / (165 * 165));
        const eco = clamp(0.48 + 0.45 * kLotus + 0.30 * kWoods - 0.36 * kSnow - 0.16 * kCliff, 0, 1);
        data[k + 2] = Math.round(eco * 255);
        // A: 地形高度编码 [0..60m] -> [0..255]（给航图画立体山影等高线）
        const h = sd > 0 ? L.height(x, z) : 0;
        data[k + 3] = Math.round(clamp(h / 55, 0, 1) * 255);
      }
    }
    const tex = new T.DataTexture(data, N, N, T.RGBAFormat);
    tex.magFilter = T.LinearFilter;
    tex.minFilter = T.LinearFilter;
    tex.wrapS = T.ClampToEdgeWrapping;
    tex.wrapT = T.ClampToEdgeWrapping;
    tex.needsUpdate = true;
    L.lakeMapTex = tex;
    L.lakeMapData = data;
    L.lakeMapSize = N;
  };

  const VSX = `
    attribute vec4 splat;
    varying vec4 vSplat; varying vec3 vWp; varying vec3 vWn;
  `;
  const FSX = `
    uniform sampler2D tGrassD, tGrassN, tForD, tForN, tMudD, tMudN, tRockD, tRockN, tFarD, tFarN, tDryD, tDryN;
    uniform float uSnow, uWet, uDry, uSeasonHue, uTime;
    uniform vec3 uGrassTint, uSunDir, uSunCol;
    varying vec4 vSplat; varying vec3 vWp; varying vec3 vWn;
    float lh21(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
    float lvn(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.-2.*f);
      return mix(mix(lh21(i), lh21(i+vec2(1,0)), u.x), mix(lh21(i+vec2(0,1)), lh21(i+vec2(1,1)), u.x), u.y); }
    vec4 tri(sampler2D t, vec2 p, float s){ return mix(texture2D(t, p * s), texture2D(t, p * s * 0.37 + 0.31), 0.5 * lvn(p * 0.05)); }
  `;

  L.init = function () {
    const U = {
      uSnow: { value: 0 }, uWet: { value: 0 }, uDry: { value: 0 }, uSeasonHue: { value: 0 }, uTime: { value: 0 },
      uGrassTint: { value: new T.Color(1, 1, 1) },
      uSunDir: FG.sky3 ? FG.sky3.u.uSunDir : { value: new T.Vector3(0, 1, 0) },
      uSunCol: FG.sky3 ? FG.sky3.u.uSunCol : { value: new T.Color(1, 1, 1) },
    };
    const texNames = { tGrass: 'sparse_grass', tFor: 'forrest_ground_01', tMud: 'brown_mud_leaves_01', tRock: 'rocky_terrain_02', tFar: 'aerial_grass_rock', tDry: 'withered_grass' };
    const blank = new T.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1); blank.needsUpdate = true;
    for (const k in texNames) { U[k + 'D'] = { value: blank }; U[k + 'N'] = { value: blank }; }
    L.u = U;
    L.ready = Promise.all(Object.entries(texNames).flatMap(([k, n]) => [
      R3.loadTex('tx_' + n + '_d').then((t) => (U[k + 'D'].value = t)),
      R3.loadTex('tx_' + n + '_n', { linear: true }).then((t) => (U[k + 'N'].value = t)),
    ]));

    const mat = (L.mat = new T.MeshStandardMaterial({ roughness: 0.92, metalness: 0, color: 0xffffff }));
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = VSX + sh.vertexShader.replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
        vSplat = splat; vWp = (modelMatrix * vec4(transformed, 1.)).xyz; vWn = normalize(mat3(modelMatrix) * objectNormal);`)
        .replace('#include <begin_vertex>', '#include <begin_vertex>');
      sh.fragmentShader = FSX + sh.fragmentShader
        .replace('#include <map_fragment>', `
          vec2 P = vWp.xz;
          float dist = length(vWp - cameraPosition);
          vec4 sp = vSplat; // x 草地  y 岸边沙砾/泥岸  z 岩石  w 林下土
          float far = smoothstep(75., 290., dist);
          vec2 cd = (P - vec2(-372., -516.)) / vec2(142., 122.);
          float redCliff = exp(-dot(cd, cd)) * smoothstep(0.4, 4.2, vWp.y);
          float strata = 0.80 + 0.34 * sin(vWp.y * 0.68 + lvn(P * 0.045) * 4.5);
          float cliffRock = clamp(redCliff * (0.72 + 0.85 * sp.z), 0., 0.98);
          vec3 near = vec3(0.);
          if (far < 0.99) {
            // 燕云宋风青绿水岸：润泽翠苔青草与温润石岸层次，抑枯黄、提青翠与墨韵对比
            vec3 lushMod = mix(vec3(0.70, 0.97, 0.72), vec3(1.0), uDry);
            vec3 cG = tri(tGrassD, P, 0.22).rgb * uGrassTint * lushMod;
            vec3 cD = tri(tDryD, P, 0.22).rgb;
            cG = mix(cG, cD * vec3(1.05, 0.96, 0.80), uDry);
            vec3 cF = tri(tForD, P, 0.25).rgb * mix(vec3(0.76, 0.94, 0.75), vec3(1.0), uDry);
            vec3 cM = tri(tMudD, P, 0.3).rgb;
            vec3 cR = tri(tRockD, P, 0.06).rgb;
            cR = mix(cR, cR * vec3(1.56, 0.80, 0.52) * strata, clamp(redCliff * 0.96, 0., 0.96));
            near = mix(cG * sp.x + cM * sp.y + cR * sp.z + cF * sp.w, cR * 0.96, cliffRock * 0.88);
          }
          vec3 cFar = vec3(0.);
          if (far > 0.01) {
            // 中远坡宋画青绿山林基底（层峦叠翠、石青黛绿深浅错落，与3D苍松垂柳自然相融）
            vec3 farPatch = mix(vec3(0.52, 0.80, 0.60), vec3(0.78, 0.94, 0.72), lvn(P * 0.018));
            cFar = texture2D(tFarD, P * 0.012).rgb * mix(uGrassTint * farPatch, vec3(0.98, 0.86, 0.64), uDry * 0.82);
            vec3 cFarR = texture2D(tRockD, P * 0.004).rgb * 1.15;
            cFarR = mix(cFarR, cFarR * vec3(1.50, 0.82, 0.55) * strata, clamp(redCliff * 0.92, 0., 0.92));
            cFar = mix(cFar, cFarR, max(sp.z, cliffRock * 0.85));
          }
          vec3 albedo = mix(near, cFar, far);
          albedo *= 0.82 + 0.36 * lvn(P * 0.013);
          // 远山（0.75–1.65 km 外）：精细花岗岩峭脊 + 雪沟纹理 + 针叶林带 + 真实喀纳斯「日照金山」暖金阳坡/靛蓝阴坡！
          float mtn = smoothstep(760., 1650., dist);
          float peakAlpen = 0.0;
          float peakSnowK = 0.0;
          float peakLitK = 0.0;
          if (mtn > 0.) {
            float slope = 1. - vWn.y;
            float nz1 = lvn(P * 0.0045), nz2 = lvn(P * 0.019), nz3 = lvn(P * 0.056);
            float nz = nz1 * 0.52 + nz2 * 0.33 + nz3 * 0.15;
            float crag = abs(nz2 * 2. - 1.) * 0.6 + abs(nz3 * 2. - 1.) * 0.4;
            vec3 forest = vec3(0.040, 0.088, 0.048) * (0.58 + 0.82 * nz) * mix(vec3(1.), uGrassTint, 0.65);
            forest = mix(forest, vec3(0.11, 0.09, 0.052), uDry * 0.6);
            vec3 rock = mix(vec3(0.10, 0.12, 0.17), vec3(0.25, 0.26, 0.29), crag) * (0.72 + 0.56 * nz3);
            float rk = clamp(smoothstep(0.30, 0.60, slope + (nz - 0.5) * 0.34) + smoothstep(240., 430., vWp.y + (nz1 - 0.5) * 140.), 0., 1.);
            vec3 m = mix(forest, rock, rk);
            float line = mix(360., 130., uSnow);
            float gullySnow = smoothstep(line, line + 125., vWp.y + (nz1 - 0.5) * 165. - crag * 62.);
            float slopeHold = smoothstep(0.62, 0.24, slope - (0.5 - nz2) * 0.18);
            float sn = clamp(gullySnow * slopeHold, 0., 1.);
            float lowSun = smoothstep(0.38, 0.04, uSunDir.y) * smoothstep(-0.04, 0.04, uSunDir.y);
            float litFace = smoothstep(-0.14, 0.46, dot(vWn, uSunDir));
            peakAlpen = lowSun * litFace * sn * mtn;
            peakSnowK = sn * mtn;
            peakLitK = litFace;
            vec3 shadowSnow = mix(vec3(0.62, 0.74, 0.90), vec3(0.42, 0.54, 0.78), lowSun * 0.82);
            vec3 litSnow = mix(vec3(0.95, 0.97, 1.0), vec3(1.28, 0.74, 0.42), lowSun * 0.92);
            vec3 snowCol = mix(shadowSnow, litSnow, litFace) * (0.84 + 0.20 * nz2);
            m = mix(m, snowCol, sn);
            albedo = mix(albedo, m, mtn);
          }
          // 精致贴水鹅卵石浅砂岸线（收窄至 0.06–0.72 m，让孤岛与缓坡迅速衔接苍翠草木，告别光秃秃的土馒头！）
          float dryBeach = smoothstep(0.06, 0.18, vWp.y) * smoothstep(0.76, 0.28, vWp.y) * clamp(sp.y * 1.25 + 0.16, 0., 1.) * (1. - mtn) * (1. - cliffRock * 0.85);
          float pebN = 0.84 + 0.32 * lvn(P * 1.35);
          albedo = mix(albedo, vec3(0.34, 0.29, 0.22) * pebN, dryBeach * 0.52);
          float shoreWet = smoothstep(0.20, -0.02, vWp.y) * (1. - mtn);
          float effWet = max(uWet, shoreWet * 0.88);
          albedo *= 1. - 0.38 * effWet * (1. - sp.z * 0.45);
          // 西北赤壁丹霞峭壁暖赭水波漫反射补光（配合高天光半球补光，丹霞绝壁清晰温润不黑糊！）
          float sunLum = clamp((uSunCol.r + uSunCol.g + uSunCol.b) * 0.33, 0.10, 1.0);
          albedo += vec3(0.115, 0.052, 0.028) * redCliff * strata * sunLum * (1. - mtn);
          float snowAmt = uSnow * smoothstep(0.55, 0.85, vWn.y + (lvn(P * 0.4) - 0.5) * 0.35);
          albedo = mix(albedo, vec3(0.92, 0.94, 0.98), snowAmt);
          diffuseColor.rgb *= albedo;
        `)
        .replace('#include <roughnessmap_fragment>', `float roughnessFactor = roughness * (1. - 0.58 * effWet) * (1. - 0.3 * snowAmt);`)
        .replace('#include <normal_fragment_maps>', `
          vec3 wn = vWn;
          if (far < 0.98 && snowAmt < 0.95) {
            vec3 nG = tri(tGrassN, P, 0.22).xyz * 2. - 1., nM = tri(tMudN, P, 0.3).xyz * 2. - 1., nR = tri(tRockN, P, 0.06).xyz * 2. - 1., nF = tri(tForN, P, 0.25).xyz * 2. - 1.;
            vec3 nn = nG * sp.x + nM * sp.y + nR * sp.z + nF * sp.w;
            nn.xy *= (1. - far) * (1. - snowAmt * 0.8);
            wn = normalize(vWn + vec3(nn.x, 0., -nn.y) * 0.9);
          }
          normal = normalize((viewMatrix * vec4(wn, 0.)).xyz);
        `)
        // 3A 宋风青绿山水空气透视 + 贴水流动山谷薄岚 + 高海拔日照金山（远山与低谷雾霭分层如画！）
        .replace('#include <tonemapping_fragment>', `
          { vec3 Vh = normalize(vWp - cameraPosition);
            float sunG = pow(max(dot(Vh, uSunDir), 0.), 4.5) * 0.34;
            float val = exp(-max(0., vWp.y) / 145.);
            float hz = (1. - exp(-dist / 4900.)) * (0.32 + 0.68 * val);
            // 远岸贴水流动薄雾带（110 m 以外沿水际低谷缓缓游走，增添《燕云》国风烟波意境，绝不遮挡近景！）
            float wispN = lvn(vWp.xz * 0.0085 - vec2(uTime * 0.032, -uTime * 0.018)) * 0.65 + lvn(vWp.xz * 0.021 + vec2(uTime * 0.015, uTime * 0.024)) * 0.35;
            float valleyMist = smoothstep(105., 340., dist) * smoothstep(34., 1.5, vWp.y) * smoothstep(-1.5, 1.5, vWp.y) * smoothstep(0.32, 0.85, wispN) * 0.24;
            vec3 hzCol = fogColor * vec3(0.55, 0.67, 0.77) + uSunCol * sunG * 0.32;
            vec3 mistCol = mix(fogColor * vec3(0.84, 0.90, 0.96), uSunCol * 0.95 + fogColor * 0.35, sunG);
            gl_FragColor.rgb = mix(gl_FragColor.rgb, hzCol, clamp(hz, 0., 0.72));
            gl_FragColor.rgb = mix(gl_FragColor.rgb, mistCol, clamp(valleyMist, 0., 0.34));
            gl_FragColor.rgb += vec3(0.62, 0.25, 0.10) * peakAlpen * (1. - uWet * 0.55);
            gl_FragColor.rgb = mix(gl_FragColor.rgb, gl_FragColor.rgb * vec3(0.72, 0.82, 1.06), peakSnowK * (1. - peakLitK) * 0.44); }
          #include <tonemapping_fragment>`)
        .replace('#include <fog_fragment>', `
          #ifdef USE_FOG
            #ifdef FOG_EXP2
              float altClear = 1. - smoothstep(140., 460., vWp.y) * mtn * 0.64;
              float effFogD = vFogDepth * altClear;
              float fogFactor = 1.0 - exp( - fogDensity * fogDensity * effFogD * effFogD );
            #else
              float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
            #endif
            fogFactor = min(fogFactor, mix(1.0, 0.62, smoothstep(170., 440., vWp.y) * mtn));
            vec3 effFogCol = fogColor + vec3(0.24, 0.10, 0.05) * peakAlpen * 0.5;
            gl_FragColor.rgb = mix( gl_FragColor.rgb, effFogCol, fogFactor );
          #endif`);
    };

    L.bakeLakeMap();
    L.build();
  };

  // 双区零裂缝地形构建：
  // 1) 内区正方形网格覆盖全湖 1240×1060 m（全湖每个钓点、岛屿、海峡、栈桥湾统一高精采样）
  // 2) 外圈 360° 径向外扩裙边，直接复接内区边界顶点延伸至 7.5 km 远山，零缝隙且全周群山环绕
  L.build = function () {
    const lo = R3.isMobile || R3.quality < 0.75;
    const B = L.MAP_BOUNDS;
    const NX = lo ? 128 : 176;
    const NZ = lo ? 112 : 152;
    const NR = lo ? 20 : 28;
    const RMAX = 7500;
    const cx = (B.x0 + B.x1) * 0.5, cz = (B.z0 + B.z1) * 0.5;

    // 内区顶点数 + 外圈裙边顶点数
    const innerN = (NX + 1) * (NZ + 1);
    const perim = [];
    // 按顺时针（俯视）收集内区外边框顶点索引，保证外圈三角形法线朝上
    for (let i = 0; i < NX; i++) perim.push(i);                              // 北边 z=z0, x: x0→x1
    for (let j = 0; j < NZ; j++) perim.push(j * (NX + 1) + NX);              // 东边 x=x1, z: z0→z1
    for (let i = NX; i > 0; i--) perim.push(NZ * (NX + 1) + i);              // 南边 z=z1, x: x1→x0
    for (let j = NZ; j > 0; j--) perim.push(j * (NX + 1));                   // 西边 x=x0, z: z1→z0
    const P = perim.length;
    const totalV = innerN + NR * P;

    const pos = new Float32Array(totalV * 3);
    const spl = new Float32Array(totalV * 4);

    // 1) 填充内区顶点（全湖统一 ~5.6m 格距，完整保留湖底与岸坡，水下无空洞）
    for (let j = 0; j <= NZ; j++) {
      const z = B.z0 + (j / NZ) * (B.z1 - B.z0);
      for (let i = 0; i <= NX; i++) {
        const x = B.x0 + (i / NX) * (B.x1 - B.x0);
        const k = j * (NX + 1) + i;
        pos[k * 3] = x; pos[k * 3 + 1] = L.height(x, z); pos[k * 3 + 2] = z;
      }
    }

    // 2) 填充外圈 360° 远山裙边顶点（逐环指数外扩至 RMAX，平滑过渡成外圆）
    for (let r = 1; r <= NR; r++) {
      const t = r / NR;
      const expand = Math.pow(t, 2.25); // 近缓远快
      const roundK = smooth(t * 2.2);   // 迅速过渡到光滑圆形远山边界
      for (let p = 0; p < P; p++) {
        const bi = perim[p];
        const bx = pos[bi * 3], bz = pos[bi * 3 + 2];
        const dx = bx - cx, dz = bz - cz;
        const r0 = Math.hypot(dx, dz) || 1;
        const ux = dx / r0, uz = dz / r0;
        const targetR = r0 + (RMAX - r0) * expand;
        const scale = targetR / r0;
        const rx = cx + dx * scale, rz = cz + dz * scale;
        const cx2 = cx + ux * targetR, cz2 = cz + uz * targetR;
        const x = rx + (cx2 - rx) * roundK;
        const z = rz + (cz2 - rz) * roundK;
        const k = innerN + (r - 1) * P + p;
        pos[k * 3] = x; pos[k * 3 + 1] = L.height(x, z); pos[k * 3 + 2] = z;
      }
    }

    // 3) 组装三角形索引（从上往下看逆时针，确保法线朝上 +Y）
    const idx = [];
    for (let j = 0; j < NZ; j++) {
      for (let i = 0; i < NX; i++) {
        const a = j * (NX + 1) + i;       // (x0, z0) 北西
        const b = a + 1;                  // (x1, z0) 北东
        const c = a + (NX + 1);           // (x0, z1) 南西
        const d = c + 1;                  // (x1, z1) 南东
        // (a→c→b) 叉乘 (0,0,+dz)×(+dx,0,0) = (0,+dz*dx,0) 朝上！
        idx.push(a, c, b, b, c, d);
      }
    }
    for (let r = 0; r < NR; r++) {
      for (let p = 0; p < P; p++) {
        const p2 = (p + 1) % P;
        const inA = r === 0 ? perim[p] : innerN + (r - 1) * P + p;
        const inB = r === 0 ? perim[p2] : innerN + (r - 1) * P + p2;
        const outA = innerN + r * P + p;
        const outB = innerN + r * P + p2;
        // 俯视顺时针边界：inA→inB 沿边顺时针，inA→outA 向外，(inA→inB)×(inA→outA) 朝 +Y
        idx.push(inA, inB, outA, inB, outB, outA);
      }
    }

    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();

    // 4) 顶点混合权重 splat：草地 / 泥岸 / 岩石 / 林下土
    const nrm = g.attributes.normal.array;
    for (let k = 0; k < totalV; k++) {
      const x = pos[k * 3], h = pos[k * 3 + 1], z = pos[k * 3 + 2];
      const d = L.lakeSd(x, z), ny = nrm[k * 3 + 1];
      let mud = clamp(1 - (d - 0.15) / 2.8, 0, 1) * (h < 1.6 ? 1 : 0);
      let rock = clamp((0.86 - ny) / 0.18, 0, 1) + clamp((h - 155) / 195, 0, 1) * 0.6;
      const cw = L.cliffWeight(x, z);
      if (cw > 0.04 && d > 0) rock = clamp(rock + cw * smooth((h - 0.5) / 4.0) * 1.15, 0, 1);
      rock = clamp(rock + (FG.noise2(x * 0.05, z * 0.05, 77) - 0.7) * 1.5 * (h > 3 ? 1 : 0), 0, 1);
      let forest = clamp((FG.fbm2(x * 0.02, z * 0.02, 3, 55) - 0.42) * 3, 0, 1) * clamp((d - 6) / 12, 0, 1);
      let grass = 1;
      const w = [grass * (1 - mud) * (1 - rock) * (1 - forest), mud * (1 - rock), rock, forest * (1 - rock) * (1 - mud)];
      const tot = w[0] + w[1] + w[2] + w[3] || 1;
      spl[k * 4] = w[0] / tot; spl[k * 4 + 1] = w[1] / tot; spl[k * 4 + 2] = w[2] / tot; spl[k * 4 + 3] = w[3] / tot;
    }
    g.setAttribute('splat', new T.BufferAttribute(spl, 4));
    if (L.mesh) { R3.scene.remove(L.mesh); L.mesh.geometry.dispose(); }
    L.mesh = new T.Mesh(g, L.mat);
    L.mesh.receiveShadow = true;
    L.mesh.frustumCulled = false;
    R3.scene.add(L.mesh);
  };

  const SEASON_TINT = { spring: [0.88, 1.12, 0.72], summer: [0.78, 1.02, 0.6], autumn: [1.1, 0.95, 0.62], winter: [0.95, 0.9, 0.8] };
  const SEASON_DRY = { spring: 0, summer: 0.1, autumn: 0.65, winter: 0.95 };
  L.update = function (dt) {
    const u = L.u, s = env.season.id, k = L.snap ? 1 - Math.exp(-dt * 0.5) : 1; L.snap = true;
    const tt = SEASON_TINT[s];
    u.uGrassTint.value.r += (tt[0] - u.uGrassTint.value.r) * k; u.uGrassTint.value.g += (tt[1] - u.uGrassTint.value.g) * k; u.uGrassTint.value.b += (tt[2] - u.uGrassTint.value.b) * k;
    u.uDry.value += (SEASON_DRY[s] - u.uDry.value) * k;
    u.uSnow.value = env.snowCover; u.uWet.value = env.wet; u.uTime.value = R3.t;
  };
})();
