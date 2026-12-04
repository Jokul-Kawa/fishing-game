// 独立光学景深（DoF）+ 线性 HDR 电影高光辉光 + 次像素抗锯齿（FXAA）单通道后处理管线
// 在高/中画质桌面端启用：场景渲染至线性 HalfFloat HDR + 24-bit DepthTexture 离屏缓冲，
// 单次全屏通道完成物理散景景深、零渗色前景/背景保护、高光柔光辉光、暗角与 ACES Filmic 色调映射；
// 低画质或手机端自动直通主画布零开销，确保全端流畅稳定不掉帧。
(function () {
  const T = THREE, FG = window.FG, R3 = FG.r3, env = FG.env, clamp = FG.clamp;
  const P = (FG.post = {});

  const VS = `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = vec4(position.xy, 0.0, 1.0);
    }`;

  function buildFS(taps) {
    return `
      precision highp float;
      uniform sampler2D tColor, tDepth;
      uniform vec2 uInvRes;
      uniform float uNear, uFar;
      uniform float uFocusNear, uFocusFar, uFarSpan;
      uniform float uNearStr, uFarStr, uMaxRadius;
      uniform float uBloomStr, uVignette, uDofOn;
      uniform vec2 uSunUV;
      uniform float uSunShaft;
      uniform vec3 uSunTint, uGradeWarm, uGradeCool;
      varying vec2 vUv;

      float getLinearDepth(float rawZ) {
        if (rawZ >= 0.99998) return uFar;
        return (uNear * uFar) / max(1e-4, uFar - rawZ * (uFar - uNear));
      }

      // 物理薄透镜分段有符号弥散圆（CoC）：
      // [uFocusNear, uFocusFar] 为绝对清晰焦段（0 模糊，确保主角/船内/地标锐利写实），
      // 近景（< uFocusNear）返回负 CoC，远景（> uFocusFar）按双曲线光学规律平滑过渡至正 CoC。
      float calcCoC(float d) {
        if (d < uFocusNear) {
          float k = clamp((uFocusNear - d) / max(0.22, uFocusNear - 0.14), 0.0, 1.0);
          return -k * k * uNearStr;
        }
        if (d > uFocusFar) {
          float k = clamp((d - uFocusFar) / (d + uFarSpan), 0.0, 1.0);
          return k * uFarStr;
        }
        return 0.0;
      }

      float luma(vec3 c) {
        return dot(c, vec3(0.2126, 0.7152, 0.0722));
      }

      // 轻量次像素 Luma-FXAA（弥补离屏 DepthTexture RT 无法开 MSAA 的细线锯齿，鱼线/鱼竿/木舟肋骨清晰利落）
      vec3 sampleFXAA(vec2 uv, vec3 cM) {
        vec2 dx = vec2(uInvRes.x, 0.0), dy = vec2(0.0, uInvRes.y);
        vec3 cNW = texture2D(tColor, uv - dx - dy).rgb;
        vec3 cNE = texture2D(tColor, uv + dx - dy).rgb;
        vec3 cSW = texture2D(tColor, uv - dx + dy).rgb;
        vec3 cSE = texture2D(tColor, uv + dx + dy).rgb;
        float lM  = luma(cM);
        float lNW = luma(cNW), lNE = luma(cNE), lSW = luma(cSW), lSE = luma(cSE);
        float lMin = min(lM, min(min(lNW, lNE), min(lSW, lSE)));
        float lMax = max(lM, max(max(lNW, lNE), max(lSW, lSE)));
        float range = lMax - lMin;
        if (range < max(0.035, lMax * 0.095)) return cM;
        vec2 dir = vec2(-((lNW + lNE) - (lSW + lSE)), (lNW + lSW) - (lNE + lSE));
        float dirReduce = max((lNW + lNE + lSW + lSE) * 0.03125, 1.0 / 128.0);
        float rcpDirMin = 1.0 / (min(abs(dir.x), abs(dir.y)) + dirReduce);
        dir = clamp(dir * rcpDirMin, vec2(-4.0), vec2(4.0)) * uInvRes;
        vec3 rgbA = 0.5 * (
          texture2D(tColor, uv + dir * (1.0 / 3.0 - 0.5)).rgb +
          texture2D(tColor, uv + dir * (2.0 / 3.0 - 0.5)).rgb
        );
        vec3 rgbB = rgbA * 0.5 + 0.25 * (
          texture2D(tColor, uv + dir * -0.5).rgb +
          texture2D(tColor, uv + dir *  0.5).rgb
        );
        float lB = luma(rgbB);
        return (lB < lMin || lB > lMax) ? rgbA : rgbB;
      }

      void main() {
        vec3 rawC = texture2D(tColor, vUv).rgb;
        vec3 sharpC = sampleFXAA(vUv, rawC);
        float cDepth = getLinearDepth(texture2D(tDepth, vUv).r);
        float cCoc = calcCoC(cDepth);
        float absCoc = abs(cCoc);

        // 1. 黄金角 Vogel 圆盘散景景深（带前景/背景双向防渗色权重 + HDR 高光光学光斑权重）
        vec3 col = sharpC;
        float aspect = uInvRes.x / max(1e-6, uInvRes.y); // H / W
        // 检查邻近 4 点是否含大散景前景，防止近景虚化边缘在焦点背景处截断
        float maxRadPx = uMaxRadius / max(1e-6, uInvRes.y);
        float probeR = min(maxRadPx * 0.48, 7.0);
        float nearProbe = 0.0;
        if (uDofOn > 0.5) {
          float n1 = calcCoC(getLinearDepth(texture2D(tDepth, vUv + vec2( probeR,  0.0) * uInvRes).r));
          float n2 = calcCoC(getLinearDepth(texture2D(tDepth, vUv + vec2(-probeR,  0.0) * uInvRes).r));
          float n3 = calcCoC(getLinearDepth(texture2D(tDepth, vUv + vec2( 0.0,  probeR) * uInvRes).r));
          float n4 = calcCoC(getLinearDepth(texture2D(tDepth, vUv + vec2( 0.0, -probeR) * uInvRes).r));
          nearProbe = max(0.0, -min(min(n1, n2), min(n3, n4)));
        }
        float effCoc = max(absCoc, nearProbe * 0.72);
        if (uDofOn > 0.5 && effCoc > 0.025) {
          float radius = effCoc * uMaxRadius;
          vec2 scale = vec2(radius * aspect, radius);
          vec3 acc = sharpC * 1.15;
          float wSum = 1.15;
          // 屏幕空间轻相位抖动消除低采样同心环
          float jitter = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) * 6.283185;
          const float GOLDEN = 2.39996323;
          const float FTAPS = ${taps}.0;
          for (int i = 0; i < ${taps}; i++) {
            float fi = float(i) + 0.5;
            float r = sqrt(fi / FTAPS);
            float ang = fi * GOLDEN + jitter;
            vec2 suv = clamp(vUv + vec2(cos(ang), sin(ang)) * r * scale, vec2(0.001), vec2(0.999));
            float sDepth = getLinearDepth(texture2D(tDepth, suv).r);
            float sCoc = calcCoC(sDepth);
            float sAbs = abs(sCoc);
            // 防渗色核心保护：
            // (a) 采样点在中心更近且自身清晰（如船舷/手部/鱼竿），绝不渗漏到虚化的远景湖面；
            // (b) 中心本身是清晰前景且采样点是更远的背景，绝不把远景湖面糊到清晰鱼身/船桨上！
            float w = 1.0;
            if (sDepth < cDepth - 0.06) {
              w = smoothstep(0.03, 0.22, max(0.0, -sCoc));
            } else if (cDepth < sDepth - 0.06 && absCoc < 0.08) {
              w = 0.02;
            } else {
              w = smoothstep(0.0, max(0.06, effCoc * 0.75), sAbs + 0.04);
            }
            vec3 sCol = texture2D(tColor, suv).rgb;
            // HDR 高光圆形散景提亮（日光碎金、灯火、红灯笼自然晕开成电影光斑）
            float sLum = luma(sCol);
            float bokehBoost = 1.0 + 0.55 * clamp(sLum - 0.88, 0.0, 2.2) * smoothstep(0.08, 0.45, sAbs);
            w *= bokehBoost;
            acc += sCol * w;
            wSum += w;
          }
          vec3 dofCol = acc / max(wSum, 1e-4);
          col = mix(sharpC, dofCol, smoothstep(0.025, 0.14, effCoc));
        }

        // 2. 柔和电影级线性 HDR 高光辉光（仅提取 lum > 1.02 的真实光源/碎金水光/灯火，绝不让白墙/雾气发脏）
        if (uBloomStr > 0.005) {
          vec3 bAcc = vec3(0.0);
          const float B_ANG = 0.78539816; // pi/4
          for (int i = 0; i < 8; i++) {
            float a = float(i) * B_ANG + 0.3927;
            float ring = mod(float(i), 2.0) < 0.5 ? 5.5 : 12.5;
            vec2 off = vec2(cos(a), sin(a)) * ring * uInvRes;
            vec3 bc = texture2D(tColor, clamp(vUv + off, vec2(0.002), vec2(0.998))).rgb;
            float bl = luma(bc);
            float knee = smoothstep(1.00, 2.25, bl);
            bAcc += bc * knee * (1.0 / (1.0 + bl * 0.25));
          }
          col += (bAcc * 0.125) * uBloomStr * vec3(1.05, 0.99, 0.92);
        }

        // 2.5 屏幕空间深度感知丁达尔体积光柱（6 次极速深度采样：绕过远山、牌坊、石桥与垂柳洒下唯美暖阳晨暮光束！）
        if (uSunShaft > 0.004) {
          vec2 toSun = uSunUV - vUv;
          float sunDist = length(toSun * vec2(1.0 / max(aspect, 0.5), 1.0));
          float radial = exp(-sunDist * 1.75) * smoothstep(1.45, 0.04, sunDist);
          if (radial > 0.004) {
            vec2 stepUv = toSun * (0.68 / 6.0);
            float jitS = fract(sin(dot(gl_FragCoord.xy, vec2(37.17, 91.73))) * 43758.5453);
            vec2 suv = vUv + stepUv * jitS;
            float occ = 0.0, decay = 1.0, wTot = 0.0;
            for (int i = 0; i < 6; i++) {
              vec2 csuv = clamp(suv, vec2(0.002), vec2(0.998));
              float dz = texture2D(tDepth, csuv).r;
              occ += step(0.994, dz) * decay;
              wTot += decay;
              decay *= 0.78;
              suv += stepUv;
            }
            float shaft = (occ / max(wTot, 1e-4)) * radial * uSunShaft;
            col += uSunTint * shaft;
          }
        }

        // 3. 克制电影镜头暗角（增强第一人称纵深沉浸感，不压暗 UI 四角）
        vec2 vc = (vUv - 0.5) * vec2(1.16, 1.0);
        float vig = 1.0 - smoothstep(0.46, 1.38, length(vc)) * uVignette;
        col *= vig;

        gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
        #include <tonemapping_fragment>
        // 4. 3A 宋风青绿电影调色：柔和 S 曲线微对比 + 高光暖金/阴影清黛分离色调 + 保护肤色的轻量自然鲜活度
        {
          vec3 g = gl_FragColor.rgb;
          float gl = luma(g);
          vec3 scurve = g * g * (3.0 - 2.0 * g);
          g = mix(g, scurve, 0.16);
          float hiW = smoothstep(0.30, 0.88, gl);
          float loW = smoothstep(0.44, 0.04, gl);
          g *= mix(vec3(1.0), uGradeWarm, hiW * 0.14);
          g = mix(g, g * uGradeCool + uGradeCool * 0.014, loW * 0.16);
          float maxC = max(g.r, max(g.g, g.b)), minC = min(g.r, min(g.g, g.b));
          float sat = (maxC - minC) / max(maxC, 1e-4);
          float vib = 0.11 * (1.0 - smoothstep(0.35, 0.85, sat));
          g = mix(vec3(gl), g, 1.0 + vib);
          gl_FragColor.rgb = max(g, vec3(0.0));
        }
        #include <colorspace_fragment>
        // 1-LSB 屏幕防色带微抖动（彻底消除晴空与山岚 8-bit 色阶断层）
        gl_FragColor.rgb += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
      }`;
  }

  // 运行时平滑焦段状态
  let curFocusNear = 2.6, curFocusFar = 260.0, curFarSpan = 340.0;
  let curNearStr = 0.36, curFarStr = 0.42, curMaxRad = 0.0044;
  let curBloom = 0.14;
  const tmpV = new T.Vector3(), tmpSunP = new T.Vector3(), tmpCamF = new T.Vector3();

  P.debugOverride = null; // 供自动测试脚本覆盖验证光学景深参数

  function shouldEnable() {
    if (R3.isMobile) return false;
    const p = R3.preset || R3.QUAL_PRESETS.high;
    if (p.id === 'low') return false;
    // 需要支持 WebGL2 DepthTexture + HalfFloat 渲染目标
    const caps = R3.renderer && R3.renderer.capabilities;
    if (!caps || !caps.isWebGL2) return false;
    return true;
  }

  function makeRT(w, h) {
    const dt = new T.DepthTexture(Math.max(1, w), Math.max(1, h));
    dt.type = T.UnsignedIntType;
    dt.format = T.DepthFormat;
    dt.minFilter = T.NearestFilter;
    dt.magFilter = T.NearestFilter;
    const rt = new T.WebGLRenderTarget(Math.max(1, w), Math.max(1, h), {
      type: T.HalfFloatType,
      colorSpace: T.LinearSRGBColorSpace,
      minFilter: T.LinearFilter,
      magFilter: T.LinearFilter,
      depthBuffer: true,
      stencilBuffer: false,
      depthTexture: dt,
      samples: 0,
    });
    return rt;
  }

  function buildMaterial(tierId) {
    const taps = tierId === 'med' ? 8 : 14;
    if (P.mat && P._taps === taps) return;
    const old = P.mat;
    P._taps = taps;
    P.mat = new T.ShaderMaterial({
      uniforms: P.u,
      vertexShader: VS,
      fragmentShader: buildFS(taps),
      depthTest: false,
      depthWrite: false,
      toneMapped: true,
    });
    if (P.quad) P.quad.material = P.mat;
    if (old) old.dispose();
  }

  P.init = function () {
    P.enabled = shouldEnable();
    const dpr = FG.cam.dpr || 1;
    const rw = Math.max(1, Math.round(window.innerWidth * dpr));
    const rh = Math.max(1, Math.round(window.innerHeight * dpr));
    P.rt = makeRT(rw, rh);
    P.u = {
      tColor: { value: P.rt.texture },
      tDepth: { value: P.rt.depthTexture },
      uInvRes: { value: new T.Vector2(1 / rw, 1 / rh) },
      uNear: { value: R3.camera.near },
      uFar: { value: R3.camera.far },
      uFocusNear: { value: curFocusNear },
      uFocusFar: { value: curFocusFar },
      uFarSpan: { value: curFarSpan },
      uNearStr: { value: curNearStr },
      uFarStr: { value: curFarStr },
      uMaxRadius: { value: curMaxRad },
      uBloomStr: { value: curBloom },
      uVignette: { value: 0.11 },
      uDofOn: { value: 1.0 },
      uSunUV: { value: new T.Vector2(0.5, 0.5) },
      uSunShaft: { value: 0.0 },
      uSunTint: { value: new T.Color(1.0, 0.88, 0.68) },
      uGradeWarm: { value: new T.Color(1.06, 1.01, 0.94) },
      uGradeCool: { value: new T.Color(0.92, 0.98, 1.05) },
    };
    P.scene = new T.Scene();
    P.camera = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    buildMaterial((R3.preset && R3.preset.id) || 'high');
    P.quad = new T.Mesh(new T.PlaneGeometry(2, 2), P.mat);
    P.quad.frustumCulled = false;
    P.scene.add(P.quad);

    const onResize = (w, h, dprNow) => {
      const nw = Math.max(1, Math.round(w * (dprNow || 1)));
      const nh = Math.max(1, Math.round(h * (dprNow || 1)));
      if (P.rt && (P.rt.width !== nw || P.rt.height !== nh)) {
        P.rt.setSize(nw, nh);
        P.u.tColor.value = P.rt.texture;
        P.u.tDepth.value = P.rt.depthTexture;
      }
      P.u.uInvRes.value.set(1 / nw, 1 / nh);
    };
    R3.onResize.push(onResize);
    R3.onQuality.push((preset) => {
      P.enabled = shouldEnable();
      if (P.enabled) buildMaterial(preset.id);
      onResize(window.innerWidth, window.innerHeight, FG.cam.dpr || 1);
    });
  };

  P.active = function () {
    return !!(P.enabled && P.rt && P.mat);
  };

  // 智能电影对焦（Rack-Focus）：按当前垂钓状态、俯仰视角与主景距离平滑拉焦
  P.update = function (dt) {
    if (!P.u) return;
    const st = FG.game ? FG.game.state : 'idle';
    const camPos = R3.camera.position;
    const pitch = R3.camera.rotation.x; // 向下低头为负值（如 -0.58）
    const isRow = !!(FG.boat && (FG.boat.freeRow || FG.boat.traveling));
    const sky = env.sky || {};
    const duskOrNight = clamp((1.0 - (sky.sunVis || 0)) * 0.75 + (sky.night || 0) * 0.45 + (env.weather === 'fog' ? 0.15 : 0), 0, 1);

    let tFN = 3.2, tFF = 240.0, tFS = 380.0;
    let tNS = 0.28, tFS_str = 0.36, tMR = 0.0044;
    let tBloom = 0.13 + duskOrNight * 0.11;

    if (st === 'landed') {
      // 特写赏鱼人像模式：鱼身与手掌绝对锐利，身后整片湖光山色化作奶油电影散景！
      let fd = 0.72;
      if (FG.fish3 && FG.fish3.root) {
        FG.fish3.root.getWorldPosition(tmpV);
        const d = camPos.distanceTo(tmpV);
        if (d > 0.2 && d < 4.0) fd = d;
      }
      tFN = Math.max(0.28, fd - 0.32);
      tFF = fd + 0.55;
      tFS = 3.2;
      tNS = 0.35;
      tFS_str = 0.96;
      tMR = 0.0112;
      tBloom = 0.15 + duskOrNight * 0.10;
    } else if (st === 'landing') {
      // 抄网起鱼近景对焦
      tFN = 0.48; tFF = 3.4; tFS = 14.0;
      tNS = 0.32; tFS_str = 0.76; tMR = 0.0078;
    } else if (st === 'waiting' || st === 'bite' || st === 'fighting') {
      // 垂钓对焦浮漂/搏鱼目标：近端鱼竿/手柔和立体、浮漂前后水域锐利、极远山岚微柔
      let bd = 14.0;
      if (FG.rig && FG.rig.float) {
        FG.rig.float.getWorldPosition(tmpV);
        const d = camPos.distanceTo(tmpV);
        if (d > 1.5 && d < 80) bd = d;
      }
      tFN = Math.max(1.1, bd * 0.35);
      tFF = Math.max(24.0, bd * 4.5);
      tFS = 160.0;
      tNS = 0.22;
      tFS_str = 0.44;
      tMR = 0.0052;
    } else if (pitch < -0.28) {
      // 低头细赏乌篷船舱底/双手/船桨/竹席：焦点平滑拉近至双手与船舱（0.35–2.6 m 绝对锐利），远处湖面微散景！
      const dk = clamp((-pitch - 0.28) / 0.34, 0, 1);
      tFN = 0.30;
      tFF = 2.8 + (1 - dk) * 35.0;
      tFS = 14.0 + (1 - dk) * 140.0;
      tNS = 0.12;
      tFS_str = 0.35 + dk * 0.45;
      tMR = 0.0042 + dk * 0.0030;
    } else {
      // 漫游观景 / 自由划舟超焦距电影光学：6m–280m 全部湖景地标（荷塘、石桥、瀑布、民居、孤屿、雪峰）纤毫毕现，
      // 仅对 < 0.72m 极近船篷/袖口边缘与 > 300m 远山天际赋予克制自然的空气光学纵深！
      tFN = isRow ? 0.85 : 1.25;
      tFF = 240.0;
      tFS = 420.0;
      tNS = isRow ? 0.20 : 0.24;
      tFS_str = 0.38;
      tMR = 0.0044;
    }

    if (P.debugOverride) {
      const o = P.debugOverride;
      if (o.focusNear != null) tFN = o.focusNear;
      if (o.focusFar != null) tFF = o.focusFar;
      if (o.farSpan != null) tFS = o.farSpan;
      if (o.nearStr != null) tNS = o.nearStr;
      if (o.farStr != null) tFS_str = o.farStr;
      if (o.maxRadius != null) tMR = o.maxRadius;
      if (o.bloomStr != null) tBloom = o.bloomStr;
    }

    const k = dt > 0 ? (1 - Math.exp(-dt * 4.8)) : 1;
    curFocusNear += (tFN - curFocusNear) * k;
    curFocusFar += (tFF - curFocusFar) * k;
    curFarSpan += (tFS - curFarSpan) * k;
    curNearStr += (tNS - curNearStr) * k;
    curFarStr += (tFS_str - curFarStr) * k;
    curMaxRad += (tMR - curMaxRad) * k;
    curBloom += (tBloom - curBloom) * k;

    P.u.uNear.value = R3.camera.near;
    P.u.uFar.value = R3.camera.far;
    P.u.uFocusNear.value = curFocusNear;
    P.u.uFocusFar.value = curFocusFar;
    P.u.uFarSpan.value = curFarSpan;
    P.u.uNearStr.value = curNearStr;
    P.u.uFarStr.value = curFarStr;
    P.u.uMaxRadius.value = curMaxRad;
    P.u.uBloomStr.value = curBloom;

    // 同步丁达尔体积光柱（太阳位于镜头前方视野时按天气/晨昏/雾度自然浮现）与分时段 3A 电影色调分级
    const skyU = FG.sky3 && FG.sky3.u;
    if (skyU) {
      const sDir = skyU.uSunDir.value;
      R3.camera.getWorldDirection(tmpCamF);
      const facing = tmpCamF.dot(sDir);
      const sunVis = skyU.uSunVis.value || 0;
      const p = env.p || {};
      if (facing > 0.05 && sunVis > 0.02) {
        tmpSunP.copy(camPos).addScaledVector(sDir, 1000).project(R3.camera);
        P.u.uSunUV.value.set(tmpSunP.x * 0.5 + 0.5, tmpSunP.y * 0.5 + 0.5);
        const twBoost = 1.0 + (sky.twilight || 0) * 1.25 + (p.fog || 0) * 0.45;
        const clearK = (1.0 - clamp((p.storm || 0) * 1.1 + (p.rain || 0) * 0.65 + (p.cloud || 0) * 0.50, 0, 0.92));
        P.u.uSunShaft.value = clamp(Math.pow(facing, 1.55) * sunVis * clearK * twBoost * 0.34, 0, 0.46);
        P.u.uSunTint.value.copy(skyU.uSunCol.value).multiplyScalar(1.22);
      } else {
        P.u.uSunShaft.value = 0;
      }
      const tw = sky.twilight || 0, nt = sky.night || 0;
      P.u.uGradeWarm.value.setRGB(
        1.05 + tw * 0.12 - nt * 0.08,
        1.01 - tw * 0.02 - nt * 0.03,
        0.95 - tw * 0.14 + nt * 0.10
      );
      P.u.uGradeCool.value.setRGB(
        0.92 - nt * 0.06,
        0.98 - nt * 0.02,
        1.05 + nt * 0.08
      );
    }
  };

  P.render = function () {
    if (!P.active()) return false;
    const r = R3.renderer;
    const fu = FG.flora && FG.flora.u;
    const prevA2C = fu && fu.uA2C ? fu.uA2C.value : 0;
    // 离屏 DepthTexture RT 不带 MSAA，关闭树木 alphaToCoverage 改走干净硬裁 + 后处理 FXAA 柔边，彻底杜绝树冠黑边
    if (fu && fu.uA2C) fu.uA2C.value = 0;
    r.setRenderTarget(P.rt);
    r.render(R3.scene, R3.camera);
    if (fu && fu.uA2C) fu.uA2C.value = prevA2C;
    r.setRenderTarget(null);
    r.render(P.scene, P.camera);
    return true;
  };
})();
