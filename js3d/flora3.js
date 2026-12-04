// 植被：树用 Blender 光线追踪预渲染的“可重新打光贴图卡”（照片扫描树 → 固有色 + 法线 + AO + 叶子遮罩，3 个视角），
// 圆柱朝向公告板，按实时日光/天光重新打光；季节变叶色（秋天每棵树随机偏橙红），冬天换成光秃版本，逆光时叶子透光发亮，
// 风吹摇摆，积雪落在朝上的面上。全部树一种一次绘制（实例化），几千棵也很便宜。
(function () {
  const T = THREE, FG = window.FG, R3 = FG.r3, env = FG.env, clamp = FG.clamp;
  const F = (FG.flora = {});

  // 树种：名字、视角数、真实高度范围（米）、是否落叶、权重
  F.SPECIES = [
    { id: 'island_tree_01', h: [10, 16], decid: true, w: 3 },
    { id: 'tree_small_02', h: [5, 8], decid: true, w: 2 },
    { id: 'island_tree_02', h: [6, 9], decid: true, w: 1.2 },
    { id: 'jacaranda_tree', h: [9, 13], decid: true, nobare: true, w: 1 },  // 枝干贴图里带叶簇，做不出光秃版：冬天直接不出现
    { id: 'fir_tree_01', h: [13, 22], decid: false, w: 2.5 },
  ];

  const VS = `
    attribute vec3 iPos; attribute vec4 iData; // iData: x 高度(米)  y 视角  z 镜像(±1)  w 随机数
    uniform float uAspect, uViews, uTime, uWind; uniform float uAnchor[4];
    varying vec2 vUv; varying vec3 vR, vU, vF, vWp; varying float vRnd, vMirror, vH;
    #include <fog_pars_vertex>
    void main(){
      float H = iData.x, W = H * uAspect;
      vec3 toCam = cameraPosition - iPos; toCam.y = 0.; vec3 F = normalize(toCam);
      vec3 U = vec3(0, 1, 0); vec3 R = normalize(cross(U, F));
      vec2 c = position.xy;                   // x ∈ [-.5,.5]，y ∈ [0,1]
      float y = (c.y - 0.02) * H;
      // 风：越高摆得越多，带一点不同步的抖动
      float sway = (sin(uTime * 0.9 + iData.w * 40.) * 0.6 + sin(uTime * 2.3 + iData.w * 17.) * 0.25) * uWind * 0.012 * H;
      int vi = int(iData.y + 0.5);
      float ax = c.x + 0.5 - uAnchor[vi];    // 以树干为锚点
      vec3 wp = iPos + R * (ax * W * iData.z) + U * y + R * sway * c.y * c.y;
      vUv = vec2((iData.y + c.x + 0.5) / uViews, c.y);
      vR = R * iData.z; vU = U; vF = F; vWp = wp; vRnd = iData.w; vMirror = iData.z; vH = H;
      vec4 mvPosition = viewMatrix * vec4(wp, 1.);
      gl_Position = projectionMatrix * mvPosition;
      #include <fog_vertex>
    }`;
  const FS = `
    uniform sampler2D tCol, tNrm, tColB, tNrmB;
    uniform vec3 uSunDir, uSunCol, uSky, uGround, uLeafTint, uAutumnA, uAutumnB;
    uniform float uSunI, uAmb, uBare, uAutumn, uSnow, uBloom, uHasBloom, uWet, uFlash, uNoBare, uA2C;
    uniform vec2 uTexSize; uniform float uViewsF;
    varying vec2 vUv; varying vec3 vR, vU, vF, vWp; varying float vRnd, vMirror, vH;
    #include <fog_pars_fragment>
    float hsh(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main(){
      vec4 c = texture2D(tCol, vUv), n = texture2D(tNrm, vUv);
      // 冬天：按每棵树的随机数分批落叶（过渡期间有的树先秃）
      float bare = step(vRnd * 0.85 + 0.1, uBare);
      if (bare > 0.5) { if (uNoBare > 0.5) discard; c = texture2D(tColB, vUv); n = texture2D(tNrmB, vUv); }
      // 远处贴图被逐级缩小后，叶簇边缘的透明度被平均掉，固定 0.5 阈值会把树冠“掏空”成稀疏的笔触（看起来像水墨画）。
      // 按缩小级数降低阈值，保持树冠的覆盖面积不变
      vec2 tsz = vUv * uTexSize; float lod = max(0., 0.5 * log2(max(dot(dFdx(tsz), dFdx(tsz)), dot(dFdy(tsz), dFdy(tsz)))));
      // 有 MSAA 时走 alphaToCoverage 1px 软边；无 MSAA（如中/低档倒影或低档主画布）走干净硬裁，防止半透明像素变黑块描边
      float thr = mix(0.5, 0.16, smoothstep(0.5, 3.5, lod));
      float cov = clamp((c.a - thr) / max(fwidth(c.a), 1e-4) + 0.5, 0., 1.);
      if (uA2C > 0.5) { if (cov < 0.02) discard; }
      else { if (c.a < thr) discard; cov = 1.; }
      c.rgb /= max(c.a, 0.28); // webp 把全透明像素的颜色清零了：按覆盖率还原，避免边缘发黑
      float leaf = step(0.5, n.b), ao = leaf > 0.5 ? (n.b - 0.55) / 0.45 : n.b / 0.45;
      vec2 nxy = n.xy * 2. - 1.; float nz = sqrt(max(0., 1. - dot(nxy, nxy)));
      vec3 N = normalize(vR * nxy.x + vU * nxy.y + vF * nz);
      // 远处法线贴图也被平均成“正对镜头”，整棵树一片平：叠一个树冠球面法线，让向阳面亮、背阴面暗，有体积
      float dist = length(cameraPosition - vWp);
      float farK = smoothstep(40., 260., dist) * leaf;
      vec2 lc = vec2((fract(vUv.x * uViewsF) - 0.5) * 2., (vUv.y - 0.62) * 2.4);   // vR 已含镜像，贴图横坐标正好对应 vR
      vec3 Ns = normalize(vR * lc.x + vU * lc.y + vF * sqrt(max(0.05, 1. - dot(lc, lc))));
      N = normalize(mix(N, Ns, farK * 0.75));
      vec3 alb = c.rgb; // 贴图标记为 sRGB，采样时已自动转成线性
      // 叶色：季节色调；秋天每棵树在黄—橙红之间随机
      // 每棵树叶色、明暗略有差别（真实林子里有黄绿、蓝绿、深浅不一的树冠）
      vec3 tint = uLeafTint * mix(vec3(0.82, 0.86, 0.9), vec3(1.18, 1.14, 0.92), fract(vRnd * 13.7)) * (0.85 + 0.3 * fract(vRnd * 29.3));
      vec3 aut = mix(uAutumnA, uAutumnB, fract(vRnd * 7.31));
      tint = mix(tint, aut, uAutumn * smoothstep(0.1, 0.4, fract(vRnd * 3.7) + uAutumn * 0.6));
      float lum = dot(alb, vec3(0.3, 0.59, 0.11));
      vec3 leafCol = mix(alb * tint, vec3(lum) * tint * 2.2, uAutumn * 0.6);
      // 开花的树（蓝花楹）春天紫花换成樱粉
      float blm = uBloom * uHasBloom * smoothstep(0.02, 0.35, alb.b - alb.g * 0.45 + 0.15);
      leafCol = mix(leafCol, vec3(0.92, 0.62, 0.72) * (0.55 + 0.75 * lum), blm * 0.75);
      alb = mix(alb, leafCol, leaf);
      // 3A 级林木光照：柔和叶片包裹漫反射 + 树冠金边边缘光（Rim Catchlight）+ 逆光翡翠透射，让远近山林葱郁立体如画！
      vec3 L = uSunDir;
      float ndl = dot(N, L);
      float diff = mix(max(ndl, 0.), max(ndl * 0.58 + 0.42, 0.), leaf);
      float selfSh = mix(0.50, 1.04, smoothstep(0.05, 0.92, vUv.y)) * mix(0.56, 1.04, ao);
      vec3 V = normalize(cameraPosition - vWp);
      float back = pow(clamp(dot(-V, L), 0., 1.), 2.6) * leaf;
      float crownRim = pow(1. - clamp(dot(N, V), 0., 1.), 2.4) * smoothstep(0.35, 0.95, vUv.y) * max(ndl * 0.5 + 0.5, 0.) * leaf;
      vec3 amb = mix(uGround, uSky, N.y * 0.5 + 0.5) * uAmb;
      vec3 col = alb * (uSunCol * uSunI * diff * selfSh + amb * (0.38 + 0.62 * ao))
               + alb * uSunCol * uSunI * (back * 1.12 + crownRim * 0.42) * vec3(1.06, 1.08, 0.66);
      // 积雪：朝上的面盖白
      float sn = uSnow * smoothstep(0.35, 0.8, N.y) * (1. - leaf * (1. - bare) * 0.5);
      col = mix(col, (uSunCol * uSunI * max(ndl, 0.) + amb) * 0.9, sn);
      col *= 1. - 0.25 * uWet;
      // 分层空气透视（与 land3 完全同公式）：远树随青蓝山岚和向阳微光融进远景，不再与山体脱节
      float sunG = pow(max(dot(-V, L), 0.), 5.) * 0.30;
      float val = exp(-max(0., vWp.y) / 135.);
      float haze = clamp((1. - exp(-dist / 4400.)) * (0.62 + 0.44 * val), 0., 0.86) * (1. - 0.6 * uFlash);
      vec3 hzCol = fogColor * vec3(0.56, 0.62, 0.72) + uSunCol * sunG * 0.24;
      col = mix(col, hzCol, haze);
      col += alb * vec3(0.8, 0.85, 1.) * uFlash;
      gl_FragColor = vec4(col, cov);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      #include <fog_fragment>
    }`;

  const SEASON = {
    spring: { tint: [0.95, 1.12, 0.75], autumn: 0, bare: 0, bloom: 1 },
    summer: { tint: [0.78, 0.95, 0.68], autumn: 0, bare: 0, bloom: 0 },
    autumn: { tint: [1.0, 0.9, 0.55], autumn: 1, bare: 0.12, bloom: 0 },
    winter: { tint: [0.8, 0.75, 0.6], autumn: 0.4, bare: 1.0, bloom: 0 },
  };

  F.init = function () {
    F.u = {
      uSunDir: { value: new T.Vector3(0, 1, 0) }, uSunCol: { value: new T.Color(1, 1, 1) },
      uSky: { value: new T.Color() }, uGround: { value: new T.Color() },
      uSunI: { value: 1 }, uAmb: { value: 1 }, uTime: { value: 0 }, uWind: { value: 0 },
      uLeafTint: { value: new T.Color(1, 1, 1) }, uAutumnA: { value: new T.Color(1.6, 1.15, 0.25) }, uAutumnB: { value: new T.Color(1.7, 0.55, 0.18) },
      uAutumn: { value: 0 }, uBare: { value: 0 }, uBloom: { value: 0 }, uSnow: { value: 0 }, uWet: { value: 0 }, uFlash: { value: 0 },
      uA2C: { value: R3.hasAA ? 1 : 0 },
    };
    F.groups = []; F.bareLoaded = false; F.bareLoading = false;
    const needBareNow = env.season.id === 'autumn' || env.season.id === 'winter';
    const jobs = F.SPECIES.map((sp) => Promise.all([
      R3.loadTex('tree_' + sp.id + '_col', { clamp: true }), R3.loadTex('tree_' + sp.id + '_nrm', { clamp: true, linear: true }),
      needBareNow && sp.decid && !sp.nobare ? R3.loadTex('tree_' + sp.id + '_bare_col', { clamp: true }) : null,
      needBareNow && sp.decid && !sp.nobare ? R3.loadTex('tree_' + sp.id + '_bare_nrm', { clamp: true, linear: true }) : null,
      R3.script('assets/tree_' + sp.id + '_info.js'),
    ]).then(([c, n, cb, nb]) => { sp.tex = [c, n, cb || c, nb || n]; sp.info = window.FGA['tree_' + sp.id + '_info']; }));
    if (needBareNow) F.bareLoaded = true;
    R3.onQuality.push((p) => { for (const m of F.groups) m.geometry.instanceCount = Math.max(1, Math.round((m.userData.baseCount || m.geometry.instanceCount) * p.q)); });
    F.ready = Promise.all(jobs).then(() => F.scatter());
  };
  // 懒加载冬季光秃树贴图（~7.5 MB）：春夏启动不加载，进入秋冬自动后台加载并无缝切换
  F.ensureBare = function () {
    if (F.bareLoaded) return Promise.resolve(true);
    if (F._barePromise) return F._barePromise;
    F.bareLoading = true;
    F._barePromise = Promise.all(F.SPECIES.map((sp) => {
      if (!sp.decid || sp.nobare) return null;
      return Promise.all([
        R3.loadTex('tree_' + sp.id + '_bare_col', { clamp: true }),
        R3.loadTex('tree_' + sp.id + '_bare_nrm', { clamp: true, linear: true }),
      ]).then(([cb, nb]) => {
        sp.tex[2] = cb; sp.tex[3] = nb;
        for (const m of F.groups) {
          if (m.userData.spId === sp.id) { m.material.uniforms.tColB.value = cb; m.material.uniforms.tNrmB.value = nb; }
        }
      });
    })).then(() => { F.bareLoaded = true; return true; }).catch(() => { F.bareLoading = false; F._barePromise = null; return false; });
    return F._barePromise;
  };

  // 在 360° 闭环大湖四周、湖心孤岛及群山丘陵上按生态群落撒树
  F.scatter = function () {
    const rnd = FG.rng(20261124), land = FG.land;
    const per = F.SPECIES.map(() => []);
    const wsum = F.SPECIES.reduce((s, x) => s + x.w, 0);
    const pickSp = (r) => { let t = r * wsum; for (let i = 0; i < F.SPECIES.length; i++) { t -= F.SPECIES[i].w; if (t <= 0) return i; } return 0; };
    const tryAt = (x, z, k, forceSp) => {
      const d = land.lakeSd(x, z);
      if (d < 2.6) return false;
      if (Math.abs(x) < 6.5 && z > -5 && z < 16) return false;       // 栈桥与引桥留空
      if (Math.hypot(x + 258, z + 285) < 34 && Math.abs(z + 285) < 12) return false; // 石拱桥桥面通道留空
      if (Math.hypot(x + 368, z + 520) < 22) return false;           // 赤壁瀑布水帘处不长树
      const h = land.height(x, z);
      if (h > 270) return false;                                     // 雪线以上不长树
      // 陡崖岩壁（特别是赤壁垂直岩面）少长树，只留崖顶危松
      const hx = land.height(x + 3, z) - h, hz = land.height(x, z + 3) - h;
      const slope = Math.hypot(hx, hz) / 3;
      if (slope > 1.05) return false;
      const forest = FG.fbm2(x * 0.018, z * 0.018, 3, 55);
      const dens = clamp(1.25 - d / 75, 0.36, 1) * clamp((forest - 0.34) * 3.4, 0.10, 1);
      if (forceSp == null && rnd() > dens * k) return false;
      let si = forceSp != null ? forceSp : pickSp(rnd());
      if (forceSp == null) {
        if (h > 55 || z < -540) { if (rnd() < 0.68) si = 4; }                       // 北岸雪山脚与高坡多苍翠冷杉
        else if (x < -120 && z > -310 && rnd() < 0.28) si = 3;                      // 西南荷湾/古桥岸多春花蓝花楹
        else if (x < -180 && z < -340 && rnd() < 0.58) si = 4;                      // 西北赤壁峡湾多青松冷杉
        else if (x > 160 && z < -200 && rnd() < 0.42) si = (rnd() < 0.5 ? 0 : 1);   // 东南幽谷多层次落叶阔叶林
      }
      const sp = F.SPECIES[si], H = sp.h[0] + (sp.h[1] - sp.h[0]) * rnd();
      per[si].push(x, h - 0.18, z, H, (rnd() * sp.info.views) | 0, rnd() < 0.5 ? -1 : 1, rnd());
      return true;
    };
    // 1) 老栈桥湾近岸主角树（360° 环绕栈桥湾，回头也能看到满山树林）
    for (let i = 0; i < 540; i++) {
      const a = rnd() * Math.PI * 2, r = 13 + Math.pow(rnd(), 1.35) * 115;
      tryAt(Math.sin(a) * r, -Math.cos(a) * r, 1);
    }
    // 2) 全大湖 360° 环岸林带（精简远岸重叠、保留茂密环湖林线，大幅降低过绘）
    for (let i = 0; i < 10800; i++) {
      const a = rnd() * Math.PI * 2, r = 80 + Math.pow(rnd(), 0.85) * 920;
      tryAt(Math.sin(a) * r, -320 - Math.cos(a) * r, 1);
    }
    // 3) 湖周群山远景林带（360° 远山林海）
    for (let i = 0; i < 11800; i++) {
      const a = rnd() * Math.PI * 2, r = 620 + rnd() * 1350;
      tryAt(Math.sin(a) * r, -320 - Math.cos(a) * r, 0.90);
    }
    // 4) 湖心雾松孤岛 (152, -238) 与西青石小屿 (-96, -245) 丰茂青松冷杉林冠（覆盖岛坡告别光秃感）
    for (let i = 0; i < 68; i++) {
      const a = rnd() * Math.PI * 2, r = 2.5 + rnd() * 26;
      tryAt(152 + Math.cos(a) * r, -238 + Math.sin(a) * r, 1, rnd() < 0.70 ? 4 : rnd() < 0.5 ? 2 : 0);
    }
    for (let i = 0; i < 28; i++) {
      const a = rnd() * Math.PI * 2, r = 2 + rnd() * 17;
      tryAt(-96 + Math.cos(a) * r, -245 + Math.sin(a) * r, 1, rnd() < 0.6 ? 4 : 1);
    }
    // 5) 古石桥两岸桥头迎宾花树与垂岸古木
    for (let i = 0; i < 26; i++) {
      const side = i < 13 ? -1 : 1;
      const x = -258 + side * (22 + rnd() * 34), z = -285 + (rnd() - 0.5) * 42;
      tryAt(x, z, 1, rnd() < 0.45 ? 3 : 0);
    }
    for (let si = 0; si < F.SPECIES.length; si++) F.makeGroup(F.SPECIES[si], per[si]);
    F.count = per.reduce((s, a) => s + a.length / 7, 0);
  };

  F.makeGroup = function (sp, arr) {
    const total = arr.length / 7; if (!total) return;
    // 按 4 象限分块 + 精确包围球视锥剔除（每帧与倒影通道自动跳过视野后方 60–75% 的树林，同树种共享材质零着色器膨胀！）
    const u = Object.assign({}, F.u, T.UniformsUtils.clone(T.UniformsLib.fog), {
      tCol: { value: sp.tex[0] }, tNrm: { value: sp.tex[1] }, tColB: { value: sp.tex[2] }, tNrmB: { value: sp.tex[3] },
      uAspect: { value: sp.info.w / sp.info.h }, uViews: { value: sp.info.views }, uNoBare: { value: sp.nobare ? 1 : 0 }, uHasBloom: { value: sp.id === 'jacaranda_tree' ? 1 : 0 },
      uAnchor: { value: [0, 1, 2, 3].map((i) => (sp.info.anchors[i] == null ? 0.5 : sp.info.anchors[i])) },
      uTexSize: { value: new T.Vector2(sp.tex[0].image.width, sp.tex[0].image.height) }, uViewsF: { value: sp.info.views },
    });
    const m = new T.ShaderMaterial({ uniforms: u, vertexShader: VS, fragmentShader: FS, fog: true, side: T.DoubleSide, alphaToCoverage: true });
    const q = new T.PlaneGeometry(1, 1, 1, 2); q.translate(0, 0.5, 0);
    const quads = [[], [], [], []];
    for (let i = 0; i < total; i++) {
      const k = i * 7, x = arr[k], z = arr[k + 2];
      const qi = (x >= 0 ? 1 : 0) + (z >= -320 ? 2 : 0);
      const dst = quads[qi];
      for (let j = 0; j < 7; j++) dst.push(arr[k + j]);
    }
    for (const qa of quads) {
      const n = qa.length / 7; if (!n) continue;
      const g = new T.InstancedBufferGeometry();
      g.index = q.index; g.attributes.position = q.attributes.position; g.attributes.uv = q.attributes.uv;
      const P = new Float32Array(n * 3), D = new Float32Array(n * 4);
      let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, z0 = 1e9, z1 = -1e9;
      for (let i = 0; i < n; i++) {
        const k = i * 7, x = qa[k], y = qa[k + 1], z = qa[k + 2], h = qa[k + 3];
        P[i * 3] = x; P[i * 3 + 1] = y; P[i * 3 + 2] = z;
        D[i * 4] = h; D[i * 4 + 1] = qa[k + 4]; D[i * 4 + 2] = qa[k + 5]; D[i * 4 + 3] = qa[k + 6];
        if (x - h < x0) x0 = x - h; if (x + h > x1) x1 = x + h;
        if (y < y0) y0 = y; if (y + h > y1) y1 = y + h;
        if (z - h < z0) z0 = z - h; if (z + h > z1) z1 = z + h;
      }
      g.setAttribute('iPos', new T.InstancedBufferAttribute(P, 3)); g.setAttribute('iData', new T.InstancedBufferAttribute(D, 4));
      g.instanceCount = Math.max(1, Math.round(n * R3.quality));
      const cx = (x0 + x1) * 0.5, cy = (y0 + y1) * 0.5, cz = (z0 + z1) * 0.5;
      g.boundingSphere = new T.Sphere(new T.Vector3(cx, cy, cz), Math.hypot(x1 - cx, y1 - cy, z1 - cz) + 25);
      const mesh = new T.Mesh(g, m); mesh.frustumCulled = true; mesh.userData.baseCount = n; mesh.userData.spId = sp.id;
      R3.scene.add(mesh); F.groups.push(mesh);
    }
  };

  F.update = function (dt) {
    if (!F.u) return;
    if (!F.bareLoaded && (env.season.id === 'autumn' || env.season.id === 'winter')) F.ensureBare();
    const u = F.u, sky = env.sky, S = SEASON[env.season.id], k = F.snap ? 1 - Math.exp(-dt * 0.4) : 1; F.snap = true;
    u.uTime.value = R3.t; u.uWind.value = 0.2 + env.p.wind * env.gust * 1.6;
    const lt = u.uLeafTint.value; lt.r += (S.tint[0] - lt.r) * k; lt.g += (S.tint[1] - lt.g) * k; lt.b += (S.tint[2] - lt.b) * k;
    u.uAutumn.value += (S.autumn - u.uAutumn.value) * k; u.uBare.value += (S.bare - u.uBare.value) * k; u.uBloom.value += (S.bloom - u.uBloom.value) * k;
    // 光照与 sky3 的主平行光（白天太阳 / 夜间蓝月光）及半球光保持一致
    const sun = FG.sky3.sun, hemi = FG.sky3.hemi;
    u.uSunI.value = sun.intensity * 0.32; u.uSunDir.value.copy(FG.sky3.lightDir || FG.sky3.u.uSunDir.value); u.uSunCol.value.copy(sun.color);
    u.uSky.value.copy(hemi.color); u.uGround.value.copy(hemi.groundColor).multiplyScalar(1.6); u.uAmb.value = hemi.intensity * 0.9;
    u.uSnow.value = env.snowCover; u.uWet.value = env.wet; u.uFlash.value = env.flash * 0.6;
  };
})();
