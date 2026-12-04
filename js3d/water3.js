// 水面：近密远疏 3D 真实顶点涌浪网格 + 平面镜倒影 + 全天气差异化水体光学（晴朗镜面/多云移动云影/雨点密集水环/暴雨白头大浪/浓雾水墨银幕/冰雪寒渊）+
// 第一视角船周破浪水流与船舷洗水白沫 + 桨叶入水涡旋白沫环 + 连续 V 形凯尔文船行尾迹 + 真实水深光学 + 岸际微浪 + 菲涅尔 + 日月碎光。
// 对外接口：FG.water.ripple(a, z, size, life, amp) / FG.water.rippleXZ(x, zw, ...) / FG.water.waveHeight(x, z, t)
(function () {
  const T = THREE, FG = window.FG, R3 = FG.r3, env = FG.env, clamp = FG.clamp;
  const W = (FG.water = {});
  const NR = 18; // 同时存在的活跃涟漪数（精简至 18 槽大幅降低水面全屏片元循环开销）
  const NW = 16; // 船行凯尔文尾迹轨迹点数（压缩到前 uWakeN 槽，停船后 0 循环开销）
  const NE = 8;  // 左右木桨入水/拉水滞留涡旋点（第一视角清晰可见桨涡向船后流过！）
  const rip = []; for (let i = 0; i < NR; i++) rip.push(new T.Vector4(0, 0, -99, 0));
  const ripB = []; for (let i = 0; i < NR; i++) ripB.push(new T.Vector2(1, 0));
  const ripAct = []; for (let i = 0; i < NR; i++) ripAct.push(new T.Vector4(0, 0, -99, 0));
  const ripBAct = []; for (let i = 0; i < NR; i++) ripBAct.push(new T.Vector2(1, 0));
  const wakeAct = []; for (let i = 0; i < NW; i++) wakeAct.push(new T.Vector4(0, 0, -999, 0));
  const eddyAct = []; for (let i = 0; i < NE; i++) eddyAct.push(new T.Vector4(0, 0, -999, 0));
  let ri = 0;

  W.ripple = function (a, z, size, life, amp) {
    const p = R3.world(a, z);
    rip[ri].set(p.x, p.z, R3.t, size || 1); ripB[ri].set(life || 1, amp == null ? 0.7 : amp);
    ri = (ri + 1) % NR;
  };
  W.rippleXZ = function (x, zw, size, life, amp) {
    rip[ri].set(x, zw, R3.t, size || 1); ripB[ri].set(life || 1, amp == null ? 0.7 : amp);
    ri = (ri + 1) % NR;
  };

  // CPU 侧与顶点着色器严格同公式的 3D 涌浪高度采样（供船体浮沉摇摆与浮漂随真实大浪起伏！）
  W.waveHeight = function (x, z, t) {
    const u = W.u; if (!u) return 0;
    const amp = u.uWaveAmp.value;
    if (amp < 0.002) return 0;
    const wdx = u.uWindDir.value.x, wdz = u.uWindDir.value.y;
    const qx = x * wdx + z * wdz, qy = -x * wdz + z * wdx;
    const w1 = Math.sin(qx * 0.42 - t * 2.15 + qy * 0.14);
    const w2 = Math.sin(qx * 0.78 - t * 3.05 - qy * 0.36 + 1.4) * 0.55;
    const w3 = Math.sin(qx * 1.35 - t * 4.25 + qy * 0.65 + 2.7) * 0.28;
    return (w1 + w2 + w3) * amp * 0.55;
  };

  // 构建近密远疏同心环 3D 水面网格（仅 ~2200 三角面，近处 0.6–4 m 密网格清晰承托暴风雨立体波浪，远处无缝延至 4.5 km）
  function buildRadialWaterGeo() {
    const radii = [
      0, 0.7, 1.5, 2.5, 3.8, 5.4, 7.5, 10.2, 13.8, 18.5, 24.5, 32,
      43, 58, 78, 106, 148, 210, 310, 460, 700, 1100, 1800, 2900, 4500,
    ];
    const NA = 48, NRing = radii.length;
    const pos = [], idx = [];
    pos.push(0, 0, 0);
    for (let r = 1; r < NRing; r++) {
      const R = radii[r];
      for (let i = 0; i < NA; i++) {
        const a = (i / NA) * Math.PI * 2;
        pos.push(Math.cos(a) * R, 0, Math.sin(a) * R);
      }
    }
    // 中心扇形
    for (let i = 0; i < NA; i++) {
      const a = 1 + i, b = 1 + ((i + 1) % NA);
      idx.push(0, b, a);
    }
    // 同心环带
    for (let r = 1; r < NRing - 1; r++) {
      const r0 = 1 + (r - 1) * NA, r1 = 1 + r * NA;
      for (let i = 0; i < NA; i++) {
        const i2 = (i + 1) % NA;
        const a = r0 + i, b = r0 + i2, c = r1 + i, d = r1 + i2;
        idx.push(a, b, c, b, d, c);
      }
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    return g;
  }

  const VS = `
    uniform mat4 uReflMat;
    uniform float uTime, uWaveAmp;
    uniform vec2 uWindDir, uEyeXZ;
    varying vec4 vRefl; varying vec3 vWorld; varying float vCrest;
    #include <fog_pars_vertex>
    void main(){
      vec4 wp = modelMatrix * vec4(position, 1.);
      float dCam = length(wp.xz - uEyeXZ);
      float wFade = smoothstep(320., 40., dCam);
      float h = 0., cr = 0.;
      if (uWaveAmp > 0.002 && wFade > 0.001) {
        vec2 wd = uWindDir, wc = vec2(-wd.y, wd.x);
        float qx = dot(wp.xz, wd), qy = dot(wp.xz, wc);
        float w1 = sin(qx * 0.42 - uTime * 2.15 + qy * 0.14);
        float w2 = sin(qx * 0.78 - uTime * 3.05 - qy * 0.36 + 1.4) * 0.55;
        float w3 = sin(qx * 1.35 - uTime * 4.25 + qy * 0.65 + 2.7) * 0.28;
        float s = w1 + w2 + w3;
        h = s * uWaveAmp * 0.55 * wFade;
        cr = clamp((s - 0.55) / 1.15, 0., 1.) * wFade;
      }
      wp.y += h;
      vWorld = wp.xyz;
      vCrest = cr;
      vRefl = uReflMat * wp;
      vec4 mvPosition = viewMatrix * wp;
      gl_Position = projectionMatrix * mvPosition;
      #include <fog_vertex>
    }`;

  const FS = `
    uniform sampler2D uRefl, uNorm, uLakeMap;
    uniform vec3 uSunDir, uSunCol, uMoonDir, uMoonCol, uSky, uHor, uDeep, uShallow, uEye;
    uniform float uTime, uWind, uRain, uStorm, uCloud, uFog, uSnow, uNight, uFlash, uSunVis, uMoonVis, uBoatSpd, uWaveAmp;
    uniform vec2 uWindDir, uMapMin, uMapMax, uBoatPos, uBoatFwd, uCloudOff;
    uniform vec4 uRip[${NR}]; uniform vec2 uRipB[${NR}]; uniform int uRipN;
    uniform vec4 uWake[${NW}]; uniform int uWakeN;
    uniform vec4 uEddy[${NE}]; uniform int uEddyN;
    varying vec4 vRefl; varying vec3 vWorld; varying float vCrest;
    #include <fog_pars_fragment>
    ${R3.GLSL_NOISE}
    // 雨点：高辨识度三尺度扩散同心水环 + 撞击瞬间晶莹微水冠（雨天/暴雨一眼入魂！）
    vec3 rainRings(vec2 p, float t){
      vec2 acc = vec2(0); float crown = 0.;
      for (int k = 0; k < 3; k++){
        float sc = k == 0 ? 2.1 : k == 1 ? 3.8 : 6.4;
        vec2 q = p * sc + float(k) * 7.3;
        vec2 i = floor(q), f = fract(q) - .5;
        float h = h21(i + float(k) * 13.);
        vec2 o = vec2(h21(i + 3.1), h21(i + 9.7)) - .5;
        float ph = fract(t * (0.95 + h * 0.65) + h);
        vec2 d = f - o * 0.58; float r = length(d);
        float R = ph * 0.48;
        float w = sin((r - R) * 52.) * smoothstep(0.11, 0., abs(r - R)) * (1. - ph);
        acc += normalize(d + 1e-4) * w * (k == 2 ? 0.62 : 1.15);
        crown += smoothstep(0.055, 0., r) * smoothstep(0.18, 0.0, ph) * (1. - ph * 3.5);
      }
      return vec3(acc, clamp(crown, 0., 1.));
    }
    void main(){
      vec3 V = normalize(uEye - vWorld);
      float dist = length(uEye - vWorld);
      vec2 p = vWorld.xz;

      // ---- 1. 全湖真实水深、离岸距离与生态水色采样 ----
      vec2 luv = (p - uMapMin) / (uMapMax - uMapMin);
      float inMap = step(0., luv.x) * step(luv.x, 1.) * step(0., luv.y) * step(luv.y, 1.);
      vec4 lm = texture2D(uLakeMap, clamp(luv, 0.002, 0.998));
      float lakeDepth = mix(6.5, lm.r * 8.5, inMap);
      float lakeSd = mix(-48., (lm.g - 0.5) * 160., inMap);
      float eco = mix(0.45, lm.b, inMap);

      // ---- 2. 风浪法线（晴/雾丝滑柔波 → 多云阵风波带 → 暴雨狂涛叠浪；远距自动省去高频采样提速）----
      float wind = 0.04 + uWind * (1.0 + 0.85 * uStorm) * (1. - 0.55 * uFog);
      vec2 wd = uWindDir, wc = vec2(-wd.y, wd.x);
      vec2 q = vec2(dot(p, wd), dot(p, wc));
      float wk = clamp(uWind + uStorm * 0.65, 0., 1.45);
      float pn = vnoise(q * vec2(0.03, 0.05) - vec2(uTime * (0.5 + 2.6 * wk), 0.)) * 0.62
               + vnoise(q * vec2(0.085, 0.13) - vec2(uTime * (0.8 + 3.4 * wk), 5.3)) * 0.38;
      float paw = smoothstep(0.64 - 0.45 * min(wk, 1.), 0.86 - 0.30 * min(wk, 1.), pn);
      float fade = 1. / (1. + dist * 0.012), fadeN = 1. / (1. + dist * 0.052), fadeCap = 1. / (1. + dist * 0.16);
      vec2 n1 = texture2D(uNorm, q * vec2(0.05, 0.03) - vec2(uTime * (0.02 + 0.06 * wk), uTime * 0.003)).xy * 2. - 1.;
      vec2 n2 = texture2D(uNorm, q * vec2(0.14, 0.08) - vec2(uTime * (0.04 + 0.10 * wk), -uTime * 0.008)).xy * 2. - 1.;
      vec2 n3 = texture2D(uNorm, q * vec2(0.44, 0.22) - vec2(uTime * (0.09 + 0.18 * wk), uTime * 0.02)).xy * 2. - 1.;
      vec2 n4 = vec2(0.), n5 = vec2(0.);
      if (dist < 48.) {
        n4 = texture2D(uNorm, q * vec2(1.15, 0.60) - vec2(uTime * (0.16 + 0.26 * wk), -uTime * 0.03)).xy * 2. - 1.;
        if (dist < 22.) n5 = texture2D(uNorm, q * vec2(2.9, 1.95) - vec2(uTime * (0.24 + 0.34 * wk), uTime * 0.07)).xy * 2. - 1.;
      }
      // 3D 顶点涌浪解析法线补强，让暴风雨浪峰立体光影极度震撼！
      vec2 swellSlope = vec2(0.);
      if (uWaveAmp > 0.015) {
        float dq1 = cos(q.x * 0.42 - uTime * 2.15 + q.y * 0.14) * 0.42;
        float dq2 = cos(q.x * 0.78 - uTime * 3.05 - q.y * 0.36 + 1.4) * 0.43;
        float dc1 = cos(q.x * 0.42 - uTime * 2.15 + q.y * 0.14) * 0.14;
        float dc2 = -cos(q.x * 0.78 - uTime * 3.05 - q.y * 0.36 + 1.4) * 0.20;
        swellSlope = vec2(dq1 + dq2, dc1 + dc2) * (uWaveAmp * 2.1) * fade;
      }
      float swell = 0.088 + 0.56 * wind;
      float chop = (0.145 + 2.40 * wind) * (0.28 + 1.15 * max(paw, min(wk, 1.) * 0.62));
      vec2 gq = swellSlope + (n1 * 0.56 + n2 * 0.42) * swell + (n2 * 0.28 + n3 * 0.56 * fade + n4 * 0.48 * fadeN + n5 * 0.32 * fadeCap) * chop;
      vec2 g = wd * gq.x + wc * gq.y;

      // ---- 3. 船体内部吃水挖空 + 船周破浪水流/船舷白沫洗水/第一视角清晰斜波 + 桨叶滞留涡旋 + 连续凯尔文尾迹 ----
      float foam = 0., boatAO = 1.;
      vec2 bd = p - uBoatPos;
      float bDist2 = dot(bd, bd);
      if (bDist2 < 81.) {
        vec2 bf = uBoatFwd, br = vec2(-bf.y, bf.x);
        float lz = dot(bd, bf), lx = dot(bd, br);
        // 精确按吃水线（y = 0）轮廓挖空船舱内部：仅在船底实际入水段（keel < 0.02）按平底折角吃水宽裁切，船首新月翘离水面处 100% 留白不露矩形洞！
        float uBoat = clamp((lz + 2.04) / 4.48, 0., 1.);
        float bowT = mix(1.0, 0.28, pow(clamp((uBoat - 0.42) / 0.58, 0., 1.), 1.48));
        float stnT = smoothstep(0., 0.36, uBoat) * 0.46 + 0.54;
        float topBeam = 0.68 * bowT * stnT;
        float keelY = -0.14 + 0.42 * pow(max(0., uBoat - 0.55) / 0.45, 1.95) + 0.20 * pow(max(0., 0.32 - uBoat) / 0.32, 1.80);
        float sheerY = 0.38 + 0.30 * pow(max(0., uBoat - 0.44) / 0.56, 1.85) + 0.17 * pow(max(0., 0.36 - uBoat) / 0.36, 1.72);
        float yfW = clamp((0.02 - keelY) / max(0.08, sheerY - keelY), 0., 1.);
        float xfW = yfW <= 0.06 ? sqrt(yfW / 0.06) * 0.68 : mix(0.68, 1.0, pow(clamp((yfW - 0.06) / 0.94, 0., 1.), 0.79));
        float waterBeam = topBeam * xfW;
        float cutW = max(0., waterBeam - 0.055) * smoothstep(0.02, -0.025, keelY);
        if (cutW > 0.04 && abs(lx) < cutW) discard;
        float hullR = length(vec2(lx / max(0.24, waterBeam + 0.14), (lz - 0.02) / 1.95));
        boatAO = mix(0.56, 1.0, smoothstep(0.86, 1.52, hullR));
        // 停船时的船舷水线柔澜
        float hug = exp(-pow((hullR - 1.06) / 0.26, 2.));
        vec2 outDir = normalize(br * (lx / 0.72) + bf * ((lz - 0.12) / 2.18) + 1e-4);
        g += outDir * sin((hullR - 1.0) * 26. - uTime * 3.4) * hug * 0.065;

        // 划船前行时的第一视角强写实破浪感（按 2.5–6 m/s 悠然划行速度精准标定！）
        float spdK = clamp(uBoatSpd / 3.2, 0., 1.45);
        if (spdK > 0.04) {
          float alx = abs(lx);
          // (a) 船首破浪白沫领 + 沿船体左右舷高速后流的水线翻花（在船上低头看船头与两侧，立刻感到船正在真实劈水滑行！）
          float flowOff = uTime * (2.2 + uBoatSpd * 1.45);
          float sideEdge = exp(-pow((alx - (waterBeam + 0.16)) / 0.24, 2.)) * smoothstep(-2.1, -0.8, lz) * smoothstep(2.45, 1.65, lz);
          float bowCollar = smoothstep(0.45, 1.95, lz) * smoothstep(2.65, 1.95, lz) * exp(-pow((alx - max(0.06, (2.25 - lz) * 0.42)) / 0.22, 2.));
          float lace1 = vnoise(vec2(lx * 4.5, lz * 3.4 + flowOff));
          float lace2 = vnoise(vec2(lx * 11.5, lz * 9.5 + flowOff * 1.55));
          float lace = lace1 * 0.58 + lace2 * 0.42;
          foam += (bowCollar * 1.15 + sideEdge * 0.72) * smoothstep(0.24, 0.70, lace) * spdK;
          // (b) 第一视角可见的三道清晰 V 字破浪斜波波列（从船首两侧 24° 优雅斜切向外推开，捕捉明亮天光与碎金反光！）
          float vLine = max(0., 2.28 - lz) * 0.46 + 0.16;
          float dV = alx - vLine;
          float vZone = smoothstep(2.65, 1.55, lz) * smoothstep(-4.8, 0.4, lz) * smoothstep(-0.25, 0.05, dV);
          float vTrain = exp(-dV * 0.78) * (sin(dV * 11.5 - uTime * (4.2 + uBoatSpd * 1.25)) + 0.35 * sin(dV * 23.0 - uTime * (8.0 + uBoatSpd * 2.1)));
          vec2 vDir = normalize(br * sign(lx + 1e-4) * 0.90 + bf * 0.44);
          g += vDir * vTrain * vZone * spdK * 0.44;
          // 首浪波峰轻挂一抹碎白沫
          foam += vZone * exp(-dV * 1.9) * smoothstep(0.42, 0.92, sin(dV * 11.5 - uTime * (4.2 + uBoatSpd * 1.25))) * smoothstep(0.38, 0.78, lace) * spdK * 0.55;
        }
      }

      // 桨叶入水/拉水滞留涡旋与蕾丝泡沫环（划过之后在船两侧向后缓缓散开，真实感拉满！）
      if (uEddyN > 0 && bDist2 < 400.) {
        for (int i = 0; i < ${NE}; i++) {
          if (i >= uEddyN) break;
          vec4 E = uEddy[i];
          float age = uTime - E.z;
          if (age < 0. || age > 4.2) continue;
          vec2 d = p - E.xy; float r = length(d);
          if (r > 3.2) continue;
          float dec = 1. - age / 4.2; dec *= dec;
          float rad = 0.22 + age * 0.55;
          float ringE = exp(-pow((r - rad) / (0.16 + age * 0.08), 2.));
          float waveE = sin((r - rad) * 20.) * ringE * dec * E.w;
          g += normalize(d + 1e-4) * waveE * 0.38;
          // 涡心旋转白沫斑（像真实木桨在湖面留下的涡流气泡圈）
          float ang = atan(d.y, d.x) + age * 1.8;
          float swirlN = vnoise(vec2(ang * 2.2, r * 4.5 - age * 1.2)) * 0.6 + vnoise(p * 5.2) * 0.4;
          float core = exp(-r * r / (0.14 + age * 0.16)) * dec;
          foam += (core * 0.55 + ringE * 0.26 * dec) * smoothstep(0.32, 0.78, swirlN) * E.w;
        }
      }

      // 连续凯尔文尾迹折线段（uWake 为新→旧有序航迹点，丝滑无断点）
      if (uWakeN > 1 && bDist2 < 2025.) {
        float wfN = vnoise(p * 1.7 + vec2(uTime * 0.16, -uTime * 0.12)) * 0.58
                  + vnoise(p * 4.8 - vec2(uTime * 0.30, uTime * 0.22)) * 0.42;
        float minD = 999., bestAge = 99., bestAmp = 0.;
        vec2 bestDir = vec2(0., 1.);
        for (int i = 0; i < ${NW - 1}; i++) {
          if (i + 1 >= uWakeN) break;
          vec4 A = uWake[i], B = uWake[i + 1];
          vec2 ab = B.xy - A.xy;
          float l2 = dot(ab, ab);
          if (l2 < 1e-4 || l2 > 45.) continue;
          float tSeg = clamp(dot(p - A.xy, ab) / l2, 0., 1.);
          vec2 diff = p - (A.xy + ab * tSeg);
          float d = length(diff);
          if (d < minD) {
            minD = d;
            bestAge = uTime - mix(A.z, B.z, tSeg);
            bestAmp = mix(A.w, B.w, tSeg);
            bestDir = d > 1e-4 ? diff / d : vec2(0., 1.);
          }
        }
        if (bestAge >= 0. && bestAge < 6.4 && minD < 10.) {
          float dec = 1. - bestAge / 6.4; dec *= dec;
          float wing = 0.52 + bestAge * (0.95 + 0.28 * bestAmp);
          float xw = minD - wing;
          float wEnv = exp(-xw * xw / (0.20 + 0.26 * bestAge)) * dec;
          float kWave = sin(xw * 8.4) + 0.32 * sin(xw * 16.8);
          float inner = smoothstep(wing, 0.15, minD) * dec * 0.38 * sin(minD * 10. - uTime * 3.8);
          g += bestDir * (kWave * wEnv * 0.36 + inner * 0.16) * bestAmp * fade;
          float sternF = smoothstep(0.55 + bestAge * 0.36, 0.0, minD) * dec * smoothstep(0.28, 0.72, wfN);
          float wingF = wEnv * smoothstep(0.44, 0.82, wfN) * smoothstep(0.22, 0.85, bestAmp) * 0.40;
          foam += (sternF * 0.46 + wingF) * bestAmp;
        }
      }

      // ---- 4. 暴风雨白头浪花（Whitecaps：沿真实 3D 浪峰与风向条纹自动生成！）+ 岸线微浪白边 ----
      if (uStorm > 0.05 || uWind > 0.55) {
        float stormF = max(uStorm, smoothstep(0.55, 1.0, uWind) * 0.6);
        float wcN = vnoise(q * vec2(0.28, 0.52) - vec2(uTime * 1.4, 0.)) * 0.6
                  + vnoise(q * vec2(0.95, 1.6) - vec2(uTime * 2.8, 0.)) * 0.4;
        float crestMask = smoothstep(0.32, 0.88, vCrest * 0.78 + paw * 0.42) * smoothstep(0.42, 0.82, wcN);
        float streak = smoothstep(0.68, 0.94, vnoise(vec2(q.x * 0.06 - uTime * 0.3, q.y * 0.38))) * uStorm * 0.24;
        foam += (crestMask * 0.78 + streak) * stormF * fade;
      }
      if (inMap > 0.5 && lakeSd > -3.2 && lakeSd < 0.55 && dist < 440.) {
        float sN = vnoise(p * 1.35 + vec2(uTime * 0.22, -uTime * 0.16)) * 0.6 + vnoise(p * 4.2 - uTime * 0.3) * 0.4;
        float lap = 0.5 + 0.5 * sin(lakeSd * 5.2 + uTime * 2.2 + sN * 3.8);
        float shMask = smoothstep(-2.6, -0.10, lakeSd) * smoothstep(0.42, -0.02, lakeSd);
        float shFade = smoothstep(440., 55., dist);
        // 紧贴水际的清亮浪花白线（5–420 m 清晰可辨，一眼区分湖面与岸线！）
        float rimLine = smoothstep(-1.25, -0.05, lakeSd) * smoothstep(0.32, -0.02, lakeSd) * (0.46 + 0.32 * lap);
        foam += (shMask * smoothstep(0.36, 0.80, sN * 0.65 + lap * 0.52) * (0.42 + 0.52 * min(wk, 1.2)) + rimLine * 0.55) * shFade;
      }

      // ---- 5. 强辨识度雨点涟漪水冠 + 玩法/桨叶涟漪（无逐槽噪声，高效顺滑） ----
      float rainCr = 0.;
      if (uRain > 0.01 && dist < 54.) {
        vec3 rr = rainRings(p, uTime);
        float rDistFade = smoothstep(54., 8., dist);
        g += rr.xy * (0.62 + 0.35 * uStorm) * uRain * rDistFade;
        rainCr = rr.z * uRain * smoothstep(32., 3., dist);
      }
      if (uRipN > 0) {
        for (int i = 0; i < ${NR}; i++){
          if (i >= uRipN) break;
          vec4 R = uRip[i]; float age = uTime - R.z;
          if (age < 0. || age > uRipB[i].x * 2.2) continue;
          vec2 d = p - R.xy; float r = length(d);
          float front = age * (0.55 + 0.35 * R.w);
          float x = r - front;
          if (abs(x) > 1.8) continue;
          float env = exp(-x * x / (0.045 + 0.085 * R.w)) * smoothstep(-0.2, 0.05, front - r + 0.6 * R.w + 0.3);
          float decay = (1. - age / (uRipB[i].x * 2.2)); decay *= decay;
          float wv = sin(x * 16. / (0.65 + 0.35 * R.w)) + 0.20 * sin(x * 32. / (0.65 + 0.35 * R.w));
          g += normalize(d + 1e-4) * wv * env * decay * uRipB[i].y * 0.48 / (1. + r * 0.72);
        }
      }

      vec3 N = normalize(vec3(-g.x, 1., -g.y));

      // ---- 6. 天气驱动反射、多云移动云影与菲涅尔 ----
      float cloudSh = 1.0;
      if (uCloud > 0.18) {
        float cn = vnoise(p * 0.0085 - uCloudOff * 18.) * 0.65 + vnoise(p * 0.022 - uCloudOff * 30.) * 0.35;
        float shMask = smoothstep(0.32, 0.72, cn) * clamp((uCloud - 0.15) * 1.25, 0., 1.) * (1. - uFog * 0.7);
        cloudSh = 1. - 0.42 * shMask;
      }

      vec2 ruv = vRefl.xy / vRefl.w;
      float reflDistort = (0.064 + 0.072 * min(wk, 1.3) + 0.055 * uRain + 0.065 * uStorm) / (1. + dist * 0.024);
      ruv += N.xz * reflDistort;
      // 3 采样微距横向柔化滤镜（仅 2 个相邻缓存采样）：彻底消除低分辨率倒影 RT 的块状锯齿，呈现丝绸般写实水波倒影！
      vec2 rc = clamp(ruv, 0.003, 0.997);
      float blurX = 0.0020 + 0.0018 * clamp(length(g) * 1.4 + uRain * 0.5, 0., 1.);
      vec3 refl = (texture2D(uRefl, rc).rgb * 0.50
                 + texture2D(uRefl, vec2(rc.x - blurX, rc.y)).rgb * 0.25
                 + texture2D(uRefl, vec2(rc.x + blurX, rc.y)).rgb * 0.25) * boatAO * cloudSh;
      float far = smoothstep(6., 55., dist);
      vec3 diffuseSky = mix(uHor, uSky, 0.30) * (0.94 - 0.18 * uStorm) * cloudSh;
      float shatter = clamp(paw * (0.24 + 0.55 * min(wk, 1.2)) * far + uRain * 0.46 + uStorm * 0.42 + uFog * 0.62, 0., 0.88);
      refl = mix(refl, diffuseSky, shatter);

      float cosi = clamp(dot(N, V), 0., 1.);
      // 保留至少 20–24% 澄澈湖水本色透出，避免远看低角度时草山绿倒影把湖面染成和陆地一模一样的绿色！
      float Fraw = clamp((0.02 + 0.98 * pow(1. - cosi, 5.)) * (1.04 - 0.16 * uRain - 0.12 * uStorm), 0., 1.);
      float F = Fraw * mix(0.76, 0.86, clamp(uFog + uNight * 0.45, 0., 1.));

      // ---- 7. 真实水深光学 + 清澈山湖碧蓝水色 + 近岸浅滩翡翠光泽 ----
      vec3 ecoShallow = mix(vec3(0.042, 0.128, 0.145), vec3(0.056, 0.126, 0.095), eco);
      vec3 ecoDeep = mix(vec3(0.011, 0.058, 0.108), vec3(0.018, 0.065, 0.078), eco);
      float depthMix = smoothstep(0.65, 5.8, lakeDepth);
      vec3 baseWater = mix(ecoShallow, ecoDeep, depthMix);
      // 紧邻岸线的浅滩碧绿透亮带（-11 m → 0 m），与岸边暖黄卵石沙岸形成鲜明冷暖对比！
      float shallowGlow = inMap * smoothstep(-12., -0.8, lakeSd) * smoothstep(0.3, -0.3, lakeSd) * (1. - uStorm * 0.6) * (1. - uNight * 0.7);
      baseWater = mix(baseWater, vec3(0.065, 0.185, 0.195), shallowGlow * 0.45);
      // 天气水色调校：细雨青灰沉静、暴雨铅绿森严、大雾银白水墨、降雪冰蓝寒冽
      baseWater = mix(baseWater, vec3(0.018, 0.040, 0.054), clamp(uRain * 0.62, 0., 0.62));
      baseWater = mix(baseWater, vec3(0.009, 0.026, 0.034), clamp(uStorm * 0.78, 0., 0.78));
      baseWater = mix(baseWater, vec3(0.048, 0.060, 0.068), clamp(uFog * 0.65, 0., 0.65));
      baseWater = mix(baseWater, vec3(0.022, 0.048, 0.082), clamp(uSnow * 0.60, 0., 0.60));
      vec3 body = baseWater * (0.30 + 0.78 * (uSky + uHor) * 0.5) * boatAO * cloudSh;

      float sss = pow(clamp(dot(V, -uSunDir + N * 0.5), 0., 1.), 2.8) * (0.35 + 0.65 * clamp(length(g) * 2.8, 0., 1.)) * uSunVis;
      body += mix(vec3(0.03, 0.16, 0.17), vec3(0.055, 0.17, 0.095), eco) * uSunCol * sss * (1. - 0.38 * depthMix) * (1. - 0.7 * uStorm);
      // 浅滩阳光焦散波纹（零额外贴图：双波相位干涉，近岸/荷湾/栈桥浅水波光粼粼如真玉！）
      if (dist < 42. && lakeDepth < 2.6 && uSunVis > 0.05) {
        vec2 cp = p * 2.35 + g * 1.25;
        float ca1 = sin(cp.x * 1.7 + uTime * 1.35 + sin(cp.y * 1.4 - uTime * 0.95));
        float ca2 = sin(cp.y * 1.9 - uTime * 1.15 + cos(cp.x * 1.6 + uTime * 1.05));
        float caust = pow(clamp(0.5 + 0.5 * ca1 * ca2, 0., 1.), 3.4);
        float cMask = smoothstep(2.6, 0.25, lakeDepth) * smoothstep(42., 6., dist) * (1. - uStorm * 0.8) * (1. - uFog * 0.7) * uSunVis * boatAO * cloudSh;
        body += uSunCol * vec3(0.42, 0.80, 0.70) * caust * cMask * 0.44;
      }

      float murkDepth = mix(0.24, 0.92, smoothstep(0.45, 5.0, lakeDepth));
      float murk = clamp(mix(murkDepth, 1.0, smoothstep(14., 42., dist)) + uStorm * 0.35 + uRain * 0.18 + uFog * 0.25, 0., 1.);
      float alpha = clamp(F + (1. - F) * murk + foam * 0.68, 0., 1.);
      vec3 col = (refl * F + body * (1. - F) * murk) / max(alpha - foam * 0.55, 1e-3);

      // 叠合有机蕾丝白沫（破浪、桨涡、白头浪、岸浪）
      foam = clamp(foam, 0., 0.92);
      if (foam > 0.005) {
        vec3 fLit = (uSky * 0.42 + uHor * 0.44 + uSunCol * uSunVis * 0.48 + uMoonCol * uMoonVis * 0.30) * mix(0.92, 0.44, uNight) * (0.7 + 0.3 * cloudSh);
        col = mix(col, fLit * 1.18, foam * 0.85);
      }

      // ---- 8. 3A 级碎金星芒微光、双瓣太阳波光、月夜银波、雨冠冷光与闪电水光 ----
      vec3 H = normalize(uSunDir + V);
      float ndh = max(dot(N, H), 0.);
      float r1 = 0.015 + 0.044 * wind + 0.038 * paw * min(wk, 1.);
      float r2 = 0.115 + 0.145 * wind + 0.08 * paw * min(wk, 1.);
      float a1 = r1 * r1, d1 = ndh * ndh * (a1 - 1.) + 1.;
      float a2 = r2 * r2, d2 = ndh * ndh * (a2 - 1.) + 1.;
      float spec1 = a1 / (3.14159 * d1 * d1);
      float spec2 = a2 / (3.14159 * d2 * d2);
      // 细碎晶莹日光微芒（触发后处理 HDR 电影星光柔晕，远近湖面碎金闪烁如 3A 实景！）
      float spkNoise = vnoise(p * 3.6 + g * 6.5 + vec2(uTime * 0.55, -uTime * 0.42));
      float glint = pow(ndh, 280.) * smoothstep(0.52, 0.92, spkNoise) * 4.2 * smoothstep(280., 10., dist);
      col += uSunCol * (spec1 * 0.11 + spec2 * 0.25 + glint) * uSunVis * (0.30 + 0.70 * F) * 2.35 * (1. - foam * 0.65) * boatAO * cloudSh;
      if (uMoonVis > 0.01) {
        vec3 Hm = normalize(uMoonDir + V);
        float mndh = max(dot(N, Hm), 0.), am = r1 * r1 * 1.7, dm = mndh * mndh * (am - 1.) + 1.;
        float mGlint = pow(mndh, 240.) * smoothstep(0.60, 0.95, spkNoise) * 1.4;
        col += uMoonCol * ((am / (3.14159 * dm * dm)) * 0.105 + mGlint) * uMoonVis * (0.35 + 0.65 * F) * boatAO;
      }
      col += (uSky * 0.75 + uHor * 0.65 + vec3(0.22)) * rainCr * 0.85;
      col += vec3(0.82, 0.88, 1.0) * uFlash * (0.35 + 0.45 * vCrest) * (0.35 + 0.65 * F);
      gl_FragColor = vec4(col, alpha);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      #include <fog_fragment>
    }`;

  W.init = function () {
    W.norm = R3.bakeTex(512, R3.GLSL_NOISE + `
      varying vec2 vUv;
      float fbmP4(vec2 p, float P){ float v = 0., a = .5; for (int i = 0; i < 4; i++){ v += a*vnoiseP(p, P); p *= 2.; P *= 2.; a *= .5; } return v; }
      float H(vec2 u){ return fbmP4(u * 8., 8.) * 0.7 + fbmP4(u * 16. + 3.3, 16.) * 0.3; }
      void main(){ float e = 1. / 512.; float h = H(vUv);
        float dx = (H(vUv + vec2(e, 0.)) - h) / e, dy = (H(vUv + vec2(0., e)) - h) / e;
        vec2 g = vec2(dx, dy) * 0.012; gl_FragColor = vec4(g * 0.5 + 0.5, 1., 1.); }`);

    const makeReflRT = (w, h) => {
      const p = R3.preset || R3.QUAL_PRESETS.high;
      const useByte = R3.isMobile || p.id === 'low';
      return new T.WebGLRenderTarget(w, h, { type: useByte ? T.UnsignedByteType : T.HalfFloatType, samples: R3.isMobile ? 0 : p.reflMsaa });
    };
    W.rt = makeReflRT(512, 288);
    W.mirror = new T.PerspectiveCamera();
    W.reflMat = new T.Matrix4();
    const fallbackLake = new T.DataTexture(new Uint8Array([160, 40, 128, 0]), 1, 1); fallbackLake.needsUpdate = true;
    const B = (FG.land && FG.land.MAP_BOUNDS) || { x0: -620, x1: 620, z0: -820, z1: 240 };
    const u = (W.u = {
      uRefl: { value: W.rt.texture }, uNorm: { value: W.norm }, uReflMat: { value: W.reflMat },
      uLakeMap: { value: (FG.land && FG.land.lakeMapTex) || fallbackLake },
      uMapMin: { value: new T.Vector2(B.x0, B.z0) }, uMapMax: { value: new T.Vector2(B.x1, B.z1) },
      uSunDir: FG.sky3.u.uSunDir, uSunCol: FG.sky3.u.uSunCol, uMoonDir: FG.sky3.u.uMoonDir, uMoonCol: FG.sky3.u.uMoonCol,
      uSky: FG.sky3.u.uTop, uHor: FG.sky3.u.uHor, uCloudOff: FG.sky3.u.uCloudOff,
      uDeep: { value: new T.Color(0.011, 0.038, 0.048) }, uShallow: { value: new T.Color(0.052, 0.068, 0.044) },
      uEye: { value: new T.Vector3() }, uEyeXZ: { value: new T.Vector2() },
      uTime: { value: 0 }, uWind: { value: 0 }, uWindDir: { value: new T.Vector2(0, -1) },
      uRain: { value: 0 }, uStorm: { value: 0 }, uCloud: { value: 0 }, uFog: { value: 0 }, uSnow: { value: 0 },
      uWaveAmp: { value: 0.01 },
      uNight: { value: 0 }, uFlash: { value: 0 }, uSunVis: { value: 1 }, uMoonVis: { value: 0 },
      uRip: { value: ripAct }, uRipB: { value: ripBAct }, uRipN: { value: 0 },
      uBoatPos: { value: new T.Vector2(-2.72, -2.55) }, uBoatFwd: { value: new T.Vector2(0, -1) }, uBoatSpd: { value: 0 },
      uWake: { value: wakeAct }, uWakeN: { value: 0 },
      uEddy: { value: eddyAct }, uEddyN: { value: 0 },
    });
    Object.assign(u, T.UniformsUtils.clone(T.UniformsLib.fog));
    W.mat = new T.ShaderMaterial({ uniforms: u, vertexShader: VS, fragmentShader: FS, fog: true, transparent: true });
    W.mesh = new T.Mesh(buildRadialWaterGeo(), W.mat);
    W.mesh.frustumCulled = false; W.mesh.renderOrder = -1;
    R3.scene.add(W.mesh);

    const resizeRefl = (w, h, dpr) => {
      const p = R3.preset || R3.QUAL_PRESETS.high;
      const rw = Math.max(240, (w * dpr * p.reflScale) | 0), rh = Math.max(135, (h * dpr * p.reflScale) | 0);
      W.rt.setSize(rw, rh);
    };
    R3.onResize.push(resizeRefl);
    R3.onQuality.push(() => {
      const old = W.rt; W.rt = makeReflRT(old.width, old.height);
      W.u.uRefl.value = W.rt.texture; old.dispose(); W._reflReady = false;
      resizeRefl(window.innerWidth, window.innerHeight, FG.cam.dpr || 1);
    });
  };

  const clipPlane = new T.Plane(), q4 = new T.Vector4();
  const v1 = new T.Vector3(), v2 = new T.Vector3(), v3 = new T.Vector3(), v4 = new T.Vector3(), v5 = new T.Vector3();
  W.renderReflection = function () {
    const p = R3.preset || R3.QUAL_PRESETS.high;
    if (W._reflReady && p.reflSkip > 1 && (R3.frame % p.reflSkip) !== 0) return false;
    W._reflReady = true;
    const cam = R3.camera, m = W.mirror, r = R3.renderer;
    cam.updateMatrixWorld();
    const pos = v1.setFromMatrixPosition(cam.matrixWorld);
    const dir = v2.set(0, 0, -1).transformDirection(cam.matrixWorld);
    const tgt = v3.copy(pos).add(dir);
    const up = v4.set(0, 1, 0).transformDirection(cam.matrixWorld);
    m.position.set(pos.x, -pos.y, pos.z); m.up.set(up.x, -up.y, up.z); m.lookAt(tgt.x, -tgt.y, tgt.z);
    m.fov = cam.fov; m.aspect = cam.aspect; m.near = cam.near; m.far = cam.far; m.updateProjectionMatrix();
    m.updateMatrixWorld(); m.matrixWorldInverse.copy(m.matrixWorld).invert();
    clipPlane.set(v5.set(0, 1, 0), 0.02).applyMatrix4(m.matrixWorldInverse);
    const c = q4.set(clipPlane.normal.x, clipPlane.normal.y, clipPlane.normal.z, clipPlane.constant);
    const P = m.projectionMatrix, e = P.elements;
    const qx = (Math.sign(c.x) + e[8]) / e[0], qy = (Math.sign(c.y) + e[9]) / e[5], qz = -1, qw = (1 + e[10]) / e[14];
    const s = 2 / (c.x * qx + c.y * qy + c.z * qz + c.w * qw);
    e[2] = c.x * s; e[6] = c.y * s; e[10] = c.z * s + 1; e[14] = c.w * s;
    m.projectionMatrixInverse.copy(P).invert();
    W.reflMat.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(P).multiply(m.matrixWorldInverse);

    W.mesh.visible = false;
    const hide = FG.r3.hideInReflection || [];
    for (const o of hide) o.userData._v = o.visible, o.visible = false;
    R3.UW.uInvView.value.copy(m.matrixWorld);
    const prevRT = r.getRenderTarget(), prevSh = r.shadowMap.autoUpdate;
    r.shadowMap.autoUpdate = false;
    const lm = FG.land && FG.land.mat; if (lm) lm.side = T.DoubleSide;
    const fu = FG.flora && FG.flora.u; if (fu && fu.uA2C) fu.uA2C.value = W.rt.samples > 0 ? 1 : 0;
    r.setRenderTarget(W.rt); r.clear(); r.render(R3.scene, m);
    if (fu && fu.uA2C) fu.uA2C.value = R3.hasAA ? 1 : 0;
    if (lm) lm.side = T.FrontSide;
    r.setRenderTarget(prevRT); r.shadowMap.autoUpdate = prevSh;
    for (const o of hide) o.visible = o.userData._v;
    W.mesh.visible = true;
    return true;
  };

  W.update = function (dt) {
    const u = W.u, p = env.p;
    if (FG.land && FG.land.lakeMapTex && u.uLakeMap.value !== FG.land.lakeMapTex) u.uLakeMap.value = FG.land.lakeMapTex;
    u.uTime.value = R3.t;
    u.uWind.value = p.wind * env.gust;
    u.uWindDir.value.set(env.windX, env.windZ);
    u.uRain.value = Math.max(p.rain, 0);
    u.uStorm.value = Math.max(p.storm || 0, 0);
    u.uCloud.value = clamp(p.cloud || 0, 0, 1);
    u.uFog.value = clamp(p.fog || 0, 0, 1);
    u.uSnow.value = Math.max(env.snowCover, p.snow || 0);
    u.uNight.value = env.sky.night; u.uFlash.value = env.flash;
    // 3D 涌浪波高随天气与风力强烈分化：晴/雾镜面 0.006 m → 多云 0.035 m → 细雨 0.07 m → 暴风雨 0.22 m 翻涌大浪！
    const targetWave = (0.006 + 0.055 * p.wind * env.gust + 0.045 * p.rain + 0.165 * (p.storm || 0)) * (1 - 0.65 * (p.fog || 0));
    u.uWaveAmp.value += (targetWave - u.uWaveAmp.value) * (1 - Math.exp(-dt * 2.5));

    u.uSunVis.value = FG.sky3.u.uSunVis.value * (1 - clamp((p.cloud - 0.35) * 1.65, 0, 1));
    u.uMoonVis.value = FG.sky3.u.uMoonVis.value * (1 - clamp((p.cloud - 0.35) * 1.5, 0, 1));
    u.uEye.value.copy(R3.camera.position);
    u.uEyeXZ.value.set(R3.camera.position.x, R3.camera.position.z);
    R3.UW.uUwCol.value.copy(u.uShallow.value).multiplyScalar(0.25 + 0.75 * ((u.uSky.value.r + u.uSky.value.g + u.uSky.value.b + u.uHor.value.r + u.uHor.value.g + u.uHor.value.b) / 6));
    R3.UW.uUwTime.value = R3.t;
    R3.UW.uUwSun.value = u.uSunVis.value * (1 - env.sky.night);

    let rn = 0; const now = R3.t;
    for (let i = 0; i < NR; i++) {
      const age = now - rip[i].z;
      if (age >= 0 && age <= ripB[i].x * 2.2) { ripAct[rn].copy(rip[i]); ripBAct[rn].copy(ripB[i]); rn++; }
    }
    u.uRipN.value = rn;

    const wk = FG.boat && FG.boat.wake;
    if (wk) {
      u.uBoatPos.value.set(wk.boatPos.x, wk.boatPos.z);
      u.uBoatFwd.value.copy(wk.boatFwd);
      u.uBoatSpd.value = wk.speed || 0;
      let wn = 0;
      for (let i = 0; i < wk.pts.length && wn < NW; i++) {
        const pt = wk.pts[i], age = now - pt.z;
        if (age >= 0 && age <= 6.4) wakeAct[wn++].copy(pt);
      }
      u.uWakeN.value = wn;
      let en = 0;
      if (wk.eddies) {
        for (let i = 0; i < wk.eddies.length && en < NE; i++) {
          const ep = wk.eddies[i], age = now - ep.z;
          if (age >= 0 && age <= 4.2) eddyAct[en++].copy(ep);
        }
      }
      u.uEddyN.value = en;
    }

    W.mesh.position.set(R3.camera.position.x, 0, R3.camera.position.z);
  };
})();
