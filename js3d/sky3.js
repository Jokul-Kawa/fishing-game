// 天空与光照：天空穹顶（渐变 + 日月 + 星空 + 体积感云层 + 闪电）、太阳/月光平行光（带阴影）、半球环境光、
// 雾（空气透视）、以及每隔几秒用天空重建一次的环境贴图（PBR 材质的反射和漫反射环境光）。
// 颜色全部来自 env.sky / env.p，所以天气、昼夜都是连续渐变的。
(function () {
  const T = THREE, FG = window.FG, R3 = FG.r3, env = FG.env, clamp = FG.clamp;
  const S = (FG.sky3 = {});
  const tmp = new T.Vector3();

  const VS = `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.); gl_Position = p.xyww; }`;
  const FS = R3.GLSL_NOISE + `
    uniform vec3 uTop, uHor, uFogCol, uSunDir, uSunCol, uMoonDir, uMoonCol;
    uniform vec2 uCloudOff;
    uniform float uTime, uCloud, uFog, uNight, uDay, uRain, uStorm, uFlash, uMoonPhase, uWind, uSunVis, uMoonVis, uGround;
    varying vec3 vDir;
    // 星星：方向空间里的格点哈希
    float stars(vec3 d){
      vec3 p = d * 260.; vec3 i = floor(p); vec3 f = fract(p) - .5;
      float h = fract(sin(dot(i, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
      float s = smoothstep(.985, 1., h) * smoothstep(.36, .0, length(f));
      float tw = .6 + .4 * sin(uTime * (2. + h * 9.) + h * 40.);
      return s * tw * (0.4 + 1.6 * fract(h * 91.7));
    }
    float fbm4(vec2 p){ float v = 0., a = .5; for (int i = 0; i < 4; i++){ v += a*vnoise(p); p = p*2.03 + 17.1; a *= .5; } return v; }
    vec3 cloudLayer(vec3 d, vec3 skyCol, out float alpha){
      alpha = 0.;
      if (d.y < 0.005) return vec3(0);
      // 3A 级体积感积云：Beer-Lambert 光学衰减 + Powder 边缘粉感 + Henyey-Greenstein 银边前向散射
      vec2 uv = d.xz / (d.y + 0.06) * 1.6 - uCloudOff;
      vec2 w = vec2(fbm4(uv * 0.55 + 3.1), fbm4(uv * 0.55 + 8.7));
      float n = fbm4(uv * 0.9 + w * 1.4);
      float detail = fbm4(uv * 3.7 - w);
      float cov = mix(0.67, 0.18, uCloud);
      float baseD = n * 0.80 + detail * 0.30;
      float dens = smoothstep(cov, cov + 0.26, baseD);
      vec2 toSun = normalize(uSunDir.xz + 1e-4) * 0.20;
      float n2 = fbm4((uv + toSun) * 0.9 + w * 1.4) * 0.80 + detail * 0.30;
      float od = max(0., (n2 - baseD) * 3.8 + dens * 0.44);
      float beer = exp(-od * 1.38);
      float powder = 1. - exp(-dens * 3.6);
      float cosT = clamp(dot(d, uSunDir), -1., 1.);
      float hg = 0.26 + 0.78 * pow(max(cosT, 0.), 5.) + 1.65 * pow(max(cosT, 0.), 24.) * (1. - dens * 0.58);
      float shade = clamp(mix(0.24, 1.10, beer * (0.45 + 0.55 * powder)), 0.22, 1.18);
      vec3 lit = uSunCol * (0.68 + 0.98 * shade) + uSunCol * hg * 1.05 * uSunVis * (1. - uStorm * 0.65);
      vec3 amb = mix(uHor * vec3(0.86, 0.94, 1.10), uTop * vec3(0.84, 0.94, 1.16), 0.55) * 0.94;
      vec3 c = mix(amb, lit, 0.48 + 0.50 * uDay);
      c = mix(c, c * vec3(0.50, 0.54, 0.63), clamp(uCloud - 0.5, 0., 1.) * 1.2 + uStorm * 0.45);
      c += vec3(0.75, 0.78, 0.95) * uFlash * dens;
      // 地平线大气远景融合，远云自然晕入山岚不生硬截断
      float horizonFade = smoothstep(0.0, 0.14, d.y);
      c = mix(uHor * 1.02, c, smoothstep(0.01, 0.22, d.y));
      alpha = dens * horizonFade * (0.50 + 0.50 * uCloud);
      return c;
    }
    void main(){
      vec3 d = normalize(vDir);
      float y = d.y;
      // 天空底色：地平线 → 天顶，指数过渡；地平线下面接近地面雾色（被山挡住，不常露出）
      float t = pow(clamp(y, 0., 1.), 0.45);
      vec3 col = mix(uHor, uTop, t);
      // 太阳一侧的地平线更亮（分层米氏散射光晕，晨昏更具大气层次）
      float sd = max(dot(d, uSunDir), 0.);
      col += uSunCol * (pow(sd, 3.2) * 0.14 + pow(sd, 14.) * 0.26 + pow(sd, 96.) * 0.52) * uSunVis * (1. - 0.68 * uCloud);
      // 高空淡卷云薄纱（晴天与晨昏增加天空纵深，不遮挡星月）
      if (y > 0.02) {
        vec2 cuv = d.xz / (y + 0.14) * 0.75 - uCloudOff * 0.45;
        float ci = fbm4(vec2(cuv.x * 1.4 + fbm4(cuv * 0.7) * 0.9, cuv.y * 3.2)) * smoothstep(0.02, 0.25, y);
        float ciMask = smoothstep(0.56, 0.84, ci) * (1. - 0.65 * uCloud) * (1. - 0.8 * uNight) * (1. - uFog);
        vec3 ciCol = mix(uHor * 1.15, uSunCol * 1.25, 0.35 + 0.45 * pow(sd, 2.));
        col = mix(col, ciCol, ciMask * 0.34);
      }
      // 夜空星星
      col += vec3(0.9, 0.95, 1.1) * stars(d) * uNight * (1. - uCloud) * smoothstep(0.02, 0.2, y) * (1. - uFog);
      // 月亮：圆盘 + 相位 + 光晕
      float md = dot(d, uMoonDir);
      if (uMoonVis > 0.) {
        float r = acos(clamp(md, -1., 1.));
        float disk = smoothstep(0.0115, 0.0098, r);
        vec3 mr = normalize(cross(uMoonDir, vec3(0, 1, 0)));
        vec3 mu = cross(mr, uMoonDir);
        vec2 mp = vec2(dot(d - uMoonDir, mr), dot(d - uMoonDir, mu)) / 0.0105;
        float ph = uMoonPhase * 6.2832;
        float lit = smoothstep(-0.15, 0.15, mp.x * cos(ph) + sqrt(max(0., 1. - dot(mp, mp))) * sin(ph) + 0.25);
        float maria = fbm(mp * 3. + 5.) * 0.25;
        col = mix(col, uMoonCol * (0.35 + 0.65 * lit) * (1. - maria), disk * uMoonVis * (1. - uCloud * 0.8));
        col += uMoonCol * pow(max(md, 0.), 900.) * 0.4 * uMoonVis * (1. - uCloud * 0.7);
      }
      // 太阳圆盘
      float sun = smoothstep(0.9997, 0.99985, sd);
      col += uSunCol * sun * 14. * uSunVis * (1. - smoothstep(0.35, 0.85, uCloud));
      // 云
      float ca; vec3 cc = cloudLayer(d, col, ca);
      col = mix(col, cc, ca);
      // 阴雨的整体灰幕
      col = mix(col, uHor * 0.95, clamp(uRain * 0.35 + uStorm * 0.2, 0., 0.6) * smoothstep(-0.05, 0.5, 1. - y));
      // 雾：天空整体趋向雾色，越近地平线越浓
      col = mix(col, uFogCol, uFog * (0.55 + 0.45 * (1. - t)));
      // 地平线以下
      col = mix(col, uHor * 0.6, smoothstep(0.0, -0.08, y) * uGround);
      col += vec3(0.6, 0.62, 0.8) * uFlash * 0.35;
      gl_FragColor = vec4(col, 1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`;

  S.init = function () {
    const sc = R3.scene;
    S.u = {
      uTop: { value: new T.Color() }, uHor: { value: new T.Color() }, uFogCol: { value: new T.Color() },
      uSunDir: { value: new T.Vector3(0, 1, 0) }, uSunCol: { value: new T.Color() },
      uMoonDir: { value: new T.Vector3(0, 1, 0) }, uMoonCol: { value: new T.Color(0.9, 0.92, 1) },
      uTime: { value: 0 }, uCloud: { value: 0 }, uFog: { value: 0 }, uNight: { value: 0 }, uDay: { value: 1 },
      uRain: { value: 0 }, uStorm: { value: 0 }, uFlash: { value: 0 }, uMoonPhase: { value: 0.5 }, uWind: { value: 0 }, uCloudOff: { value: new T.Vector2() },
      uSunVis: { value: 1 }, uMoonVis: { value: 0 }, uGround: { value: 1 },
    };
    S.mat = new T.ShaderMaterial({ uniforms: S.u, vertexShader: VS, fragmentShader: FS, side: T.BackSide, depthWrite: false, toneMapped: true });
    S.dome = new T.Mesh(new T.SphereGeometry(5000, 48, 24), S.mat);
    S.dome.renderOrder = -10; S.dome.frustumCulled = false;
    sc.add(S.dome);

    // 太阳光（近处阴影：手、竿、栈桥、芦苇），分辨率按当前画质档位设定
    const qp = R3.preset || R3.QUAL_PRESETS.high;
    const sun = (S.sun = new T.DirectionalLight(0xffffff, 3));
    sun.castShadow = !!qp.shadowOn;
    sun.shadow.mapSize.set(qp.shadow, qp.shadow);
    const sc2 = sun.shadow.camera; sc2.left = -7.2; sc2.right = 7.2; sc2.top = 7.2; sc2.bottom = -7.2; sc2.near = 1; sc2.far = 75;
    sun.shadow.bias = -0.00035; sun.shadow.normalBias = 0.016; sun.shadow.radius = 2.0;
    sc.add(sun); sc.add(sun.target);
    S.hemi = new T.HemisphereLight(0xbfd8ff, 0x3b3a2a, 0.6); sc.add(S.hemi);
    sc.fog = new T.FogExp2(0xc8d2dc, 0.0004);

    // 环境贴图：只放天空穹顶的小场景，PMREM 预滤波
    S.envScene = new T.Scene();
    S.envDome = new T.Mesh(new T.SphereGeometry(100, 32, 16), S.mat);
    S.envScene.add(S.envDome);
    S.pmrem = new T.PMREMGenerator(R3.renderer);
    S.envT = 0; S.envKey = '';
  };

  const tmpG = new T.Color(), tmpH = new T.Color(), tmpL = new T.Color(), NIGHT_FLOOR = new T.Color(0.10, 0.13, 0.22);
  S.lightDir = new T.Vector3(0, 1, 0);
  function tame(c, tw) {
    const l = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
    c.lerp(tmpG.setRGB(l, l, l), 0.22 * tw);
    if (c.r > c.g) { c.b *= 1 - 0.32 * tw; c.g *= 1 + 0.20 * tw; }
    return c;
  }
  // 太阳/月亮方向：方位角 a（0 = 正前方，正值偏右），高度用 alt（0–1）映射到 0–58°
  function dirOf(a, alt, out) {
    const el = Math.max(-0.12, alt) * 1.01;
    return out.set(Math.sin(a) * Math.cos(el), Math.sin(el), -Math.cos(a) * Math.cos(el)).normalize();
  }

  S.update = function (dt) {
    const u = S.u, sky = env.sky, p = env.p;
    u.uTime.value = env.t;
    R3.col(sky.top, u.uTop.value); R3.col(sky.hor, u.uHor.value); R3.col(sky.fogCol, u.uFogCol.value);
    // 晨昏的天色在 2D 版里偏洋红，3D 里大面积铺开太艳：降一点饱和度，并往橙色偏（少蓝、略加绿）
    const tw = sky.twilight || 0;
    if (tw > 0) for (const c of [u.uTop.value, u.uHor.value, u.uFogCol.value]) tame(c, tw);
    const sunEl = env.sun.vis ? env.sun.alt * (env.sun.hk || 1) : -0.2;
    dirOf(env.sun.a, sunEl * 1.0, u.uSunDir.value);
    dirOf(env.moon.a, env.moon.vis ? env.moon.alt * 0.9 : -0.3, u.uMoonDir.value);
    // 太阳颜色：贴地时偏橙红，高空近白；用 env.sky.light 统一亮度与天气
    const low = clamp(1 - u.uSunDir.value.y * 2.2, 0, 1);
    const sc = R3.col(sky.light, u.uSunCol.value);
    sc.g *= 1 - 0.35 * low; sc.b *= 1 - 0.65 * low;
    u.uCloud.value = p.cloud; u.uFog.value = p.fog; u.uNight.value = sky.night; u.uDay.value = sky.day;
    u.uRain.value = p.rain; u.uStorm.value = p.storm; u.uFlash.value = env.flash; u.uWind.value = p.wind;
    (R3.windV || (R3.windV = new T.Vector2())).set(env.windX, env.windZ);
    { const sp = (0.004 + 0.022 * p.wind * env.gust) * dt * (env.timeScale > 1 ? 3 : 1); u.uCloudOff.value.x += env.windX * sp; u.uCloudOff.value.y += env.windZ * sp; }
    u.uMoonPhase.value = env.moon.phase; u.uSunVis.value = env.sun.vis ? clamp(env.sun.alt * 6, 0, 1) : 0;
    u.uMoonVis.value = env.moon.vis ? clamp(env.moon.alt * 6, 0, 1) * sky.night : 0;

    // 平行光：白天跟太阳，夜里换成月光（蓝、弱），晨昏交接时二者交叉
    const sunUp = clamp(u.uSunDir.value.y * 5, 0, 1) * (env.sun.vis ? 1 : 0);
    const moonUp = clamp(u.uMoonDir.value.y * 5, 0, 1) * u.uMoonVis.value;
    const useSun = sunUp >= moonUp * 0.25;
    const L = S.sun, dir = useSun ? u.uSunDir.value : u.uMoonDir.value;
    S.lightDir.copy(dir);
    const cloudDim = 1 - 0.80 * clamp((p.cloud - 0.25) / 0.65, 0, 1) - 0.22 * p.fog - 0.15 * (p.storm || 0);
    if (useSun) { L.color.copy(sc); L.intensity = 2.95 * sunUp * Math.max(0.08, cloudDim); }
    else { L.color.setRGB(0.55, 0.65, 0.95); L.intensity = (0.25 + 0.75 * moonUp) * (1 - 0.7 * p.cloud) * 0.8; }
    L.intensity += 4.5 * env.flash;
    const eye = R3.camera.position;
    L.target.position.set(eye.x, 0.5, eye.z - 1.5);
    L.position.copy(L.target.position).addScaledVector(dir, 40);
    // 半球天光与湖草漫反射补光：大幅抬升晴日背光山坡与峡壁的青岚环境通透度，彻底消灭逆光黑糊死影！
    R3.col(sky.top, S.hemi.color).lerp(R3.col(sky.hor, tmpH), 0.46); if (tw > 0) tame(S.hemi.color, tw);
    if (p.storm > 0.05) S.hemi.color.multiplyScalar(1 - 0.34 * p.storm);
    S.hemi.groundColor.setRGB(0.27, 0.31, 0.26).multiply(R3.col(sky.light, tmpL));
    S.hemi.intensity = (0.90 + 0.44 * clamp(p.cloud - 0.3, 0, 1) - 0.32 * (p.storm || 0) + 0.7 * env.flash + 0.75 * sky.night);
    // 夜里给半球光一点保底的蓝色月夜光，不然近处景物全黑
    if (sky.night > 0) S.hemi.color.lerp(NIGHT_FLOOR, sky.night * 0.6);

    // 雾：各天气层次拉满——晴天通透蓝岚、雨天湿润灰雾、暴风雨厚重暗雨幕、大雾 60–110 m 烟波水墨、雪天清冽寒岚
    const f = R3.scene.fog;
    f.color.copy(u.uHor.value).lerp(u.uFogCol.value, clamp(p.fog * 1.2 + 0.28, 0, 1));
    if (p.storm > 0.05) f.color.multiplyScalar(1 - 0.28 * p.storm);
    f.density = 0.00024 + 0.00145 * p.rain + 0.0018 * (p.storm || 0) + 0.00105 * p.snow + 0.025 * p.fog * p.fog;

    // 曝光：夜里抬亮，暴风雨微压暗营造压迫感
    R3.renderer.toneMappingExposure = 1.02 + 1.05 * sky.night - 0.14 * (p.storm || 0) * (1 - sky.night);

    // 环境贴图：仅在重大昼夜/大雾跨越（色差 >= 64/255）且间隔 >= 45 s、非划船/抛竿/搏鱼期才重建；平时靠半球光与 environmentIntensity 零开销平滑过渡，彻底消灭周期性卡顿！
    S.envT -= dt;
    const busyAct = (FG.game && (FG.game.state === 'casting' || FG.game.state === 'fighting'))
      || (FG.boat && (FG.boat.freeRow || FG.boat.traveling));
    if (!S.envRT || (S.envT <= 0 && !busyAct)) {
      const key = `${sky.top[0] >> 6},${sky.top[1] >> 6},${sky.top[2] >> 6}|${sky.hor[0] >> 6},${sky.hor[1] >> 6},${sky.hor[2] >> 6}|${Math.round(p.cloud * 2)}${Math.round(p.fog * 2)}`;
      if (!S.envRT || key !== S.envKey) {
        S.envT = R3.isMobile ? 60 : 45; S.envKey = key;
        const g = u.uGround.value; u.uGround.value = 1; u.uFlash.value = 0;
        const old = S.envRT; S.envRT = S.pmrem.fromScene(S.envScene, 0, 0.1, 200);
        R3.scene.environment = S.envRT.texture;
        if (old) old.dispose();
        u.uGround.value = g; u.uFlash.value = env.flash;
      } else S.envT = 8.0;
    }
    R3.scene.environmentIntensity = (0.86 + 0.22 * (1 - p.storm * 0.5)) * (1 - 0.38 * sky.night);
    S.dome.position.copy(eye);
  };
})();
