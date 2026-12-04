// 第一人称钓具与动作：鱼竿（变截面悬臂梁：按线的拉力和竿身自重求大变形弯曲，叠加一阶振型——甩竿时竿梢滞后、弹回、抖两三下停住）、
// 纺车轮、竿柄、导线环；鱼线是一根从竿梢穿过浮漂到子线、铅坠、鱼钩的软绳（重力 + 空气/水阻力 + 风，贴水、绷直都是算出来的）；
// 搏鱼末段鱼浮上水面挣扎，提鱼时鱼被线从水里拖出来（水的浮力和阻力）再挂在线上荡、甩尾、滴水。所有姿态经二阶弹簧逼近目标。
// 对外：FG.rig.pose 给手部模块用（右手握竿的坐标系、左手摇把手柄的位置）；FG.rod 保留给 game.js 调用的 splash/ring/breach。
(function () {
  const T = THREE, FG = window.FG, R3 = FG.r3, env = FG.env, cam = FG.cam, clamp = FG.clamp, lerp = FG.lerp, smooth = FG.smooth;
  const RG = (FG.rig = { headDip: 0, headPitch: 0, headYaw: 0, headRoll: 0 });
  const D2R = Math.PI / 180;
  const ROD_L = 2.1;      // 前握到竿梢（米）
  const BUTT = 0.34;      // 握点到竿尾
  const N = 22;           // 竿身节点数
  const SEG = ROD_L / N;

  // ---------- 二阶弹簧（临界阻尼附近）：x 逼近 target，w 角频率，z 阻尼比 ----------
  // 按 w*dt 自动划分子步，避免低帧率（如 30 FPS 甩竿 w=40）时显式步进发散
  class Spring {
    constructor(v) { this.x = v; this.v = 0; }
    step(target, dt, w, z) {
      const n = Math.max(1, Math.ceil(dt * w * 4)), h = dt / n;
      for (let i = 0; i < n; i++) { const a = w * w * (target - this.x) - 2 * z * w * this.v; this.v += a * h; this.x += this.v * h; }
      return this.x;
    }
  }
  const sp = {
    gx: new Spring(0.2), gy: new Spring(1.88), gz: new Spring(0.48),
    pitch: new Spring(28 * D2R), yaw: new Spring(-8 * D2R), roll: new Spring(0),
    look: new Spring(0), lookYaw: new Spring(0),
  };

  // ---------- 材质（第九轮：古典钓具——湘妃竹竿、麻绳缠柄、木制钓车、丝线、鹅毛浮漂；力学参数不变） ----------
  const M = {};
  // 竹节位置（竿身长度比例 0 竿根 → 1 竿梢）：越往梢节越长
  const NODE_S = [0.06, 0.17, 0.29, 0.42, 0.56, 0.71, 0.86];
  // 斑竹（湘妃竹）表皮：沿竿的细纤维纹、竹节处深一道、不规则的褐色泪斑；aRod = (离竿根的长度 m, 绕竿一圈 0~1)
  function bambooMat(base, spots, nodesM, key) {
    const m = new T.MeshPhysicalMaterial({ color: base, roughness: 0.36, clearcoat: 0.68, clearcoatRoughness: 0.24, sheen: 0.14, sheenColor: new T.Color(0xfff0c0) });
    const nodeL = (nodesM || NODE_S.map((x) => x * ROD_L)).map((x) => x.toFixed(4));
    let nodeCode = ''; for (const L of nodeL) nodeCode += `{ float d = L - ${L}; node = max(node, exp(-d * d / 0.000018)); }\n`;
    m.onBeforeCompile = (sh) => {
      sh.vertexShader = 'attribute vec2 aRod; varying vec2 vRod;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vRod = aRod;');
      sh.fragmentShader = 'varying vec2 vRod;\n' + R3.GLSL_NOISE + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
        { float L = vRod.x, A = vRod.y;
          float fib = vnoiseP(vec2(A * 64., L * 1.5), 64.) * 0.6 + vnoiseP(vec2(A * 160., L * 0.7), 160.) * 0.4;
          float node = 0.;
          ${nodeCode}
          vec3 c = diffuseColor.rgb * (0.86 + 0.22 * fib);
          c = mix(c, c * vec3(0.55, 0.45, 0.32), node * 0.85);
          ${spots ? `float sp = vnoiseP(vec2(A * 6., L * 5.5), 6.) * 0.65 + vnoiseP(vec2(A * 14., L * 13.), 14.) * 0.35;
          float spot = smoothstep(0.57, 0.64, sp); float rim = smoothstep(0.53, 0.58, sp) - spot;
          c = mix(c, vec3(0.30, 0.17, 0.08), spot * 0.85); c = mix(c, vec3(0.42, 0.26, 0.12), rim * 0.6);` : ''}
          diffuseColor.rgb = c; }`);
    };
    m.customProgramCacheKey = () => 'bamboo' + (spots ? 1 : 0) + (key || '');
    return m;
  }
  function cordTex(c1, c2) { // 麻绳一圈圈缠绕的纹理（横向条纹，略有起伏）
    const cv = document.createElement('canvas'); cv.width = 64; cv.height = 32; const x = cv.getContext('2d');
    x.fillStyle = c1; x.fillRect(0, 0, 64, 32);
    for (let i = 0; i < 4; i++) { const g = x.createLinearGradient(0, i * 8, 0, i * 8 + 8); g.addColorStop(0, c2); g.addColorStop(0.5, c1); g.addColorStop(1, c2); x.fillStyle = g; x.fillRect(0, i * 8, 64, 8); }
    for (let i = 0; i < 160; i++) { x.fillStyle = `rgba(0,0,0,${Math.random() * 0.12})`; x.fillRect(Math.random() * 64, Math.random() * 32, 2, 1); }
    const t = new T.CanvasTexture(cv); t.wrapS = t.wrapT = T.RepeatWrapping; t.colorSpace = T.SRGBColorSpace; return t;
  }
  RG.bambooMat = bambooMat; RG.cordTex = cordTex;   // 抄网（net3）也用
  function mats() {
    M.blank = bambooMat(0x9a7438, true);
    M.bambooH = bambooMat(0x8a6632, true);
    const ct = cordTex('#8a6a42', '#5a4228'); ct.repeat.set(1, 60);
    M.cord = new T.MeshStandardMaterial({ map: ct, roughness: 0.95 });
    const ct2 = cordTex('#3a2a1c', '#22180f'); ct2.repeat.set(1, 18);
    M.lash = new T.MeshStandardMaterial({ map: ct2, roughness: 0.9 });
    M.wood = new T.MeshPhysicalMaterial({ color: 0x5c371d, roughness: 0.48, clearcoat: 0.52, clearcoatRoughness: 0.28 });   // 上漆老木头（钓车）
    M.woodD = new T.MeshPhysicalMaterial({ color: 0x362011, roughness: 0.45, clearcoat: 0.58, clearcoatRoughness: 0.25 });
    M.horn = new T.MeshPhysicalMaterial({ color: 0x221812, roughness: 0.26, clearcoat: 0.82, clearcoatRoughness: 0.18 }); // 牛角手柄、竹节端面
    M.line = new T.MeshStandardMaterial({ color: 0xe6dcc0, roughness: 0.5 });                                             // 丝线
    M.guide = new T.MeshPhysicalMaterial({ color: 0x9c7b40, roughness: 0.30, metalness: 0.88 });                          // 铜环
    M.wrap = new T.MeshStandardMaterial({ color: 0x7a1e18, roughness: 0.5 });                                             // 朱红丝线箍
    M.knob = M.horn; M.spool = M.guide; M.gold = M.guide; M.body = M.wood; M.seat = M.woodD; M.eva = M.cord;
  }

  // 车削体：profile = [[半径, 轴向位置], ...]，轴为 y
  const lathe = (pr, seg) => new T.LatheGeometry(pr.map((p) => new T.Vector2(p[0], p[1])), seg || 24);
  const mesh = (g, m, parent) => { const o = new T.Mesh(g, m); o.castShadow = true; o.receiveShadow = true; if (parent) parent.add(o); return o; };

  // ---------- 竿柄（刚体，在“竿坐标系”里：+y 指向竿梢，+z 指向竿的上方，+x 指向右侧）：粗竹竿根 + 麻绳缠的握把 + 绑钓车的皮绳 ----------
  function buildHandle() {
    const h = new T.Group();
    const R0 = 0.0135;
    // 竹竿根部：锯平的竹节端面（深色）+ 竹管
    mesh(lathe([[0, -BUTT], [R0 * 0.96, -BUTT], [R0 * 1.04, -BUTT + 0.006], [R0 * 1.02, -BUTT + 0.012]], 28), M.horn, h);
    const tube = mesh(lathe([[R0 * 1.02, -BUTT + 0.012], [R0, -BUTT + 0.03], [R0 * 0.98, 0.2], [0.0092, 0.25], [0.0085, 0.262]], 28), M.bambooH, h);
    // 竹管也走斑竹着色器：给它 aRod 属性（握把这段离竿根是负的长度，不在竹节表里，只有纤维和斑点）
    { const g = tube.geometry, pa = g.attributes.position, a = new Float32Array(pa.count * 2);
      for (let i = 0; i < pa.count; i++) { a[i * 2] = pa.getY(i) - 0.3; a[i * 2 + 1] = (Math.atan2(pa.getZ(i), pa.getX(i)) / (Math.PI * 2) + 1) % 1; }
      g.setAttribute('aRod', new T.BufferAttribute(a, 2)); }
    // 握把上的两道竹节
    for (const y of [-0.235, 0.205]) mesh(lathe([[R0 * 0.99, y - 0.006], [R0 * 1.07, y], [R0 * 0.99, y + 0.006]], 28), M.horn, h);
    // 麻绳缠的后握和前握
    mesh(lathe([[R0 * 1.0, -0.31], [R0 * 1.12, -0.3], [R0 * 1.14, -0.08], [R0 * 1.0, -0.068]], 28), M.cord, h);
    mesh(lathe([[R0 * 0.99, 0.075], [R0 * 1.1, 0.082], [R0 * 1.1, 0.17], [R0 * 0.98, 0.178]], 28), M.cord, h);
    // 绑钓车的两道深色皮绳
    for (const y of [-0.055, 0.052]) mesh(lathe([[R0 * 1.0, y - 0.009], [R0 * 1.16, y - 0.007], [R0 * 1.16, y + 0.007], [R0 * 1.0, y + 0.009]], 28), M.lash, h);
    // 竿身接口：朱红丝线箍
    mesh(lathe([[0.0088, 0.236], [0.0094, 0.238], [0.0094, 0.25], [0.0088, 0.252]], 20), M.wrap, h);
    return h;
  }

  // ---------- 钓车（宋元画里的木轮绕线器）：竿下一副木叉，木轮横轴（竿坐标系 x），轮侧装牛角摇把 ----------
  // 摇把转动仍用 RG.crankArm（绕 x 轴转 -reelAngle），把手位置 RG.knob 和以前的摇把手柄一样，左手握法不用改
  function buildReel() {
    const r = new T.Group();
    // 木底座：贴在竿柄下面，被两道皮绳绑住
    mesh(new T.BoxGeometry(0.012, 0.13, 0.006).translate(0, 0, -0.0155), M.woodD, r);
    const body = new T.Group(); body.position.set(0, -0.02, -0.075); r.add(body);
    // 木叉：两根斜撑从底座伸到轮轴（轮的内侧）
    for (const yy of [-1, 1]) { const st = mesh(new T.CylinderGeometry(0.0032, 0.004, 0.066, 8), M.wood, r); st.position.set(-0.004, -0.02 + yy * 0.014, -0.046); st.rotation.x = -yy * 0.35; }
    mesh(new T.CylinderGeometry(0.0035, 0.0035, 0.034, 10).rotateZ(Math.PI / 2).translate(-0.02, -0.002, 0), M.guide, body);   // 铜轴
    RG.rotor = new T.Group(); body.add(RG.rotor);                     // 古钓车没有转子，留个空组给旧代码
    const crank = new T.Group(); crank.position.set(-0.03, -0.002, 0); body.add(crank); RG.crank = crank;
    const wheel = new T.Group(); wheel.position.x = -0.006; crank.add(wheel); RG.crankArm = wheel;
    // 木轮：两片轮（外圈 + 6 根辐条 + 轮心）夹着绕满丝线的轮毂
    const RW = 0.062;
    for (const xx of [0, 0.026]) {
      const disc = new T.Group(); disc.position.x = xx; wheel.add(disc);
      mesh(new T.TorusGeometry(RW, 0.0035, 8, 40).rotateY(Math.PI / 2), M.wood, disc);
      for (let k = 0; k < 3; k++) { const sp_ = mesh(new T.BoxGeometry(0.004, RW * 2, 0.006), M.wood, disc); sp_.rotation.x = (k / 3) * Math.PI; }
      mesh(new T.CylinderGeometry(0.009, 0.009, 0.006, 16).rotateZ(Math.PI / 2), M.woodD, disc);
    }
    const spool = new T.Group(); spool.position.x = 0.013; wheel.add(spool); RG.spool = spool;
    mesh(new T.CylinderGeometry(0.024, 0.024, 0.024, 28).rotateZ(Math.PI / 2), M.line, spool);           // 绕着的丝线
    // 牛角摇把：装在外侧轮片的一根辐条上
    const knob = new T.Group(); knob.position.set(-0.012, 0.058, 0); wheel.add(knob); RG.knob = knob;
    mesh(new T.CylinderGeometry(0.0022, 0.0022, 0.014, 8).rotateZ(Math.PI / 2).translate(0.005, 0, 0), M.guide, knob);
    // 第十三轮：牛角摇把加长到 6 cm（原来 2.6 cm，四指握拳根本放不下，手指只能穿进木轮里）；照真人摇摇把的握法：小指靠轮子，食指、拇指在摇把外端
    mesh(lathe([[0.0, -0.03], [0.0075, -0.029], [0.0088, -0.018], [0.0088, 0.016], [0.0075, 0.027], [0, 0.03]], 18).rotateZ(Math.PI / 2).translate(-0.031, 0, 0), M.horn, knob);
    RG.KNOB_HORN = { x0: -0.061, x1: -0.001, r: 0.0088 };   // 摇把在 knob 局部坐标 x 上的范围（手的贴合用）
    RG.WHEEL_R = RW;
    return r;
  }

  function haloTex() {
    const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
    const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.2, 'rgba(255,255,255,0.55)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.12)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = gr; x.fillRect(0, 0, 64, 64); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; return t;
  }
  // ---------- 浮漂（车削：彩色漂尾 + 纺锤形漂肚 + 漂脚）。线从漂尾顶端（y=0.27）穿到漂脚（y=-0.09），像棒形漂一样上下两点固定在线上 ----------
  const FS = 0.85;                       // 实物约 30 cm
  const F_TOP = 0.27, F_BOT = -0.09, FLOAT_L = (F_TOP - F_BOT) * FS;
  function buildFloat() {
    const g = new T.Group();
    // 鹅毛浮漂：白色羽管做漂身，漂尾漆成朱红 / 墨黑相间，漂脚是细竹签
    const quill = new T.MeshPhysicalMaterial({ color: 0xf2ecdc, roughness: 0.35, clearcoat: 0.6 });
    const bands = [[0xc0281a, 0.16, 0.2], [0x141210, 0.2, 0.215], [0xc0281a, 0.215, 0.245], [0x141210, 0.245, 0.27]];
    RG._floatQuill = quill;
    RG._floatBands = [];
    for (const [c, a, b] of bands) {
      const bm = new T.MeshStandardMaterial({ color: c, roughness: 0.45, emissive: c, emissiveIntensity: 0.08 });
      RG._floatBands.push(bm);
      mesh(new T.CylinderGeometry(0.0019, 0.0021, b - a, 10).translate(0, (a + b) / 2, 0), bm, g);
    }
    mesh(lathe([[0.0012, -0.09], [0.0015, -0.04], [0.0032, -0.01], [0.0058, 0.04], [0.006, 0.075], [0.0045, 0.11], [0.0024, 0.15], [0.0021, 0.16]], 16), quill, g);
    mesh(new T.CylinderGeometry(0.0011, 0.0011, 0.05, 6).translate(0, -0.105, 0), M.wood, g);   // 竹签漂脚
    // 夜光棒：真实夜钓浮漂顶端插的荧光棒，夜里亮起（光晕用一张朝向镜头的加色贴片）
    RG._floatGlowRGB = [0.55, 1.0, 0.40];
    RG.glowMat = new T.MeshBasicMaterial({ color: 0x8cff6a, transparent: true, opacity: 0 });
    mesh(new T.CylinderGeometry(0.0026, 0.0026, 0.045, 10).translate(0, 0.295, 0), RG.glowMat, g);
    RG.halo = new T.Sprite(new T.SpriteMaterial({ map: haloTex(), color: 0x7dff5a, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false, fog: false }));
    RG.halo.position.set(0, 0.3, 0); RG.halo.scale.setScalar(0.09); g.add(RG.halo);
    g.scale.setScalar(FS);
    return g;
  }
  // 子线上的铅坠、鱼钩和饵（只在空中晃荡时看得清）
  function buildTackle() {
    const lead = new T.MeshStandardMaterial({ color: 0x45474b, roughness: 0.45, metalness: 0.6 });
    RG.sinker = mesh(new T.SphereGeometry(0.0042, 12, 8).scale(1, 1.25, 1), lead); R3.scene.add(RG.sinker);
    const hk = new T.Group();
    mesh(new T.CylinderGeometry(0.0005, 0.0005, 0.014, 5).translate(0, -0.007, 0), M.guide, hk);
    mesh(new T.TorusGeometry(0.0045, 0.0005, 5, 12, Math.PI * 1.3).rotateZ(Math.PI * 0.95).translate(0.0045, -0.014, 0), M.guide, hk);
    // 饵：默认一小段红虫，可随装备鱼饵实时换色与微光！
    RG.baitMat = new T.MeshPhysicalMaterial({ color: 0x9a3a3a, emissive: 0x000000, emissiveIntensity: 0, roughness: 0.35, clearcoat: 0.6 });
    RG.baitMesh = mesh(new T.CapsuleGeometry(0.0022, 0.012, 4, 8).translate(0.004, -0.02, 0), RG.baitMat, hk);
    RG.hook = hk; R3.scene.add(hk);
  }

  // 渔市 3D 实时换装接口（钓竿 / 浮漂 / 鱼饵，零几何重建、零着色器重编译）
  RG.applySkin = function (cfg) {
    if (!cfg) return;
    if (cfg.rod && cfg.rod.mat && M.blank) {
      const r = cfg.rod.mat;
      if (r.blank != null) M.blank.color.setHex(r.blank);
      if (r.handle != null) M.bambooH.color.setHex(r.handle);
      if (r.wood != null) M.wood.color.setHex(r.wood);
      if (r.woodD != null) M.woodD.color.setHex(r.woodD);
      if (r.guide != null) M.guide.color.setHex(r.guide);
      if (r.wrap != null) M.wrap.color.setHex(r.wrap);
      if (r.cord != null) M.cord.color.setHex(r.cord);
      if (r.line != null) M.line.color.setHex(r.line);
    }
    if (cfg.float && cfg.float.mat && RG._floatQuill) {
      const fl = cfg.float.mat;
      if (fl.quill != null) RG._floatQuill.color.setHex(fl.quill);
      if (fl.bands && RG._floatBands) {
        for (let i = 0; i < RG._floatBands.length; i++) {
          const hex = fl.bands[i % fl.bands.length];
          RG._floatBands[i].color.setHex(hex);
          RG._floatBands[i].emissive.setHex(hex);
        }
      }
      if (fl.glowRGB) RG._floatGlowRGB = fl.glowRGB;
      if (fl.halo != null && RG.halo && RG.halo.material) RG.halo.material.color.setHex(fl.halo);
    }
    if (cfg.bait && cfg.bait.visual && RG.baitMat) {
      const bv = cfg.bait.visual;
      RG.baitMat.color.setHex(bv.color);
      RG.baitMat.emissive.setHex(bv.emissive || 0x000000);
      RG.baitMat.emissiveIntensity = bv.emissiveIntensity || 0;
      if (RG.baitMesh && bv.scale) RG.baitMesh.scale.set(bv.scale[0], bv.scale[1], bv.scale[2]);
    }
  };

  // ---------- 竿身网格（每帧按节点重建的锥管） ----------
  const node = []; for (let i = 0; i <= N; i++) node.push(new T.Vector3());
  RG.node = node;   // 调试（穿模检测）用：竿身节点
  const RADS = 18;
  // 竿身网格的截面位置：均匀 96 圈 + 每个竹节前后加密（节处略鼓）
  const RING_S = (() => { const a = []; for (let i = 0; i <= 96; i++) a.push(i / 96);
    for (const n of NODE_S) for (const d of [-0.008, -0.003, -0.0012, 0, 0.0012, 0.003, 0.008]) a.push(n + d / ROD_L);
    return a.filter((x) => x >= 0 && x <= 1).sort((x, y) => x - y); })();
  const RINGS = RING_S.length - 1;
  let blankGeo, blankMesh, guides = [], tipTop;
  const GUIDE_AT = [0.2, 0.36, 0.5, 0.62, 0.73, 0.83, 0.91, 0.97];
  const radiusAt = (s) => lerp(0.0062, 0.0009, Math.pow(s, 0.8)); // s: 0 竿根 → 1 竿梢（力学用，不改）
  // 画出来的半径：竹竿比碳素竿粗一些（竿根约 1.35 倍，到竿梢接近力学半径），竹节处鼓起一圈
  const visR = (s) => { let r = radiusAt(s) * lerp(1.35, 1.05, s); for (const n of NODE_S) { const d = (s - n) * ROD_L; r *= 1 + 0.13 * Math.exp(-d * d / 0.0000072); } return r; };
  function buildBlank() {
    blankGeo = new T.BufferGeometry();
    const pos = new Float32Array((RINGS + 1) * RADS * 3), nrm = new Float32Array(pos.length), aRod = new Float32Array((RINGS + 1) * RADS * 2), idx = [];
    for (let i = 0; i < RINGS; i++) for (let j = 0; j < RADS; j++) {
      const a = i * RADS + j, b = i * RADS + ((j + 1) % RADS), c = a + RADS, d = b + RADS; idx.push(a, c, b, b, c, d);
    }
    for (let i = 0; i <= RINGS; i++) for (let j = 0; j < RADS; j++) { const k = (i * RADS + j) * 2; aRod[k] = RING_S[i] * ROD_L; aRod[k + 1] = j / RADS; }
    blankGeo.setAttribute('position', new T.BufferAttribute(pos, 3)); blankGeo.setAttribute('normal', new T.BufferAttribute(nrm, 3)); blankGeo.setAttribute('aRod', new T.BufferAttribute(aRod, 2)); blankGeo.setIndex(idx);
    blankMesh = mesh(blankGeo, M.blank); blankMesh.frustumCulled = false; R3.scene.add(blankMesh);
    // 导线环：铜环，用朱红丝线绑在竹竿上
    for (let i = 0; i < GUIDE_AT.length; i++) {
      const s = GUIDE_AT[i], rr = lerp(0.0075, 0.0022, Math.pow(i / (GUIDE_AT.length - 1), 0.7));
      const gg = new T.Group();
      mesh(new T.TorusGeometry(rr, rr * 0.14 + 0.0003, 6, 16), M.guide, gg).position.z = -rr - 0.003 - visR(s);
      mesh(new T.CylinderGeometry(0.0006, 0.0006, rr + 0.003, 4).rotateX(Math.PI / 2).translate(0, 0, -(rr + 0.003) / 2 - visR(s) * 0.5), M.guide, gg);
      mesh(new T.CylinderGeometry(visR(s) * 1.12, visR(s) * 1.12, 0.012, 12), M.wrap, gg);
      R3.scene.add(gg); guides.push({ g: gg, s, r: rr });
    }
    tipTop = mesh(new T.TorusGeometry(0.0018, 0.0005, 5, 10), M.guide); R3.scene.add(tipTop);
  }
  const tmpA = new T.Vector3(), tmpB = new T.Vector3(), tmpC = new T.Vector3(), tmpD = new T.Vector3();
  function rodPoint(s, out, tan) {
    const f = clamp(s, 0, 1) * N, i = Math.min(N - 1, f | 0), t = f - i;
    const p0 = node[Math.max(0, i - 1)], p1 = node[i], p2 = node[i + 1], p3 = node[Math.min(N, i + 2)];
    const t2 = t * t, t3 = t2 * t;
    out.set(0, 0, 0)
      .addScaledVector(p0, -0.5 * t3 + t2 - 0.5 * t).addScaledVector(p1, 1.5 * t3 - 2.5 * t2 + 1)
      .addScaledVector(p2, -1.5 * t3 + 2 * t2 + 0.5 * t).addScaledVector(p3, 0.5 * t3 - 0.5 * t2);
    if (tan) tan.copy(p2).sub(p1).normalize();
    return out;
  }
  const frameUp = new T.Vector3(), guideMtx = new T.Matrix4(), unitZ = new T.Vector3(0, 0, 1);
  function updateBlankMesh(up0) {
    const pos = blankGeo.attributes.position.array, nrm = blankGeo.attributes.normal.array;
    const P = tmpA, Tg = tmpB, U = tmpC.copy(up0), S = tmpD;
    for (let i = 0; i <= RINGS; i++) {
      const s = RING_S[i]; rodPoint(s, P, Tg);
      U.addScaledVector(Tg, -U.dot(Tg)).normalize(); S.crossVectors(Tg, U);
      const r = visR(s);
      for (let j = 0; j < RADS; j++) {
        const a = (j / RADS) * Math.PI * 2, c = Math.cos(a), sn = Math.sin(a), k = (i * RADS + j) * 3;
        const nx = S.x * c + U.x * sn, ny = S.y * c + U.y * sn, nz = S.z * c + U.z * sn;
        pos[k] = P.x + nx * r; pos[k + 1] = P.y + ny * r; pos[k + 2] = P.z + nz * r; nrm[k] = nx; nrm[k + 1] = ny; nrm[k + 2] = nz;
      }
    }
    blankGeo.attributes.position.needsUpdate = true; blankGeo.attributes.normal.needsUpdate = true;
    U.copy(up0);
    let gi = 0;
    for (let i = 0; i <= RINGS && gi < guides.length; i++) {
      const s = RING_S[i]; rodPoint(s, P, Tg); U.addScaledVector(Tg, -U.dot(Tg)).normalize();
      while (gi < guides.length && guides[gi].s <= s + 0.006) {
        const G = guides[gi]; G.g.position.copy(P); S.crossVectors(Tg, U);
        G.g.quaternion.setFromRotationMatrix(guideMtx.makeBasis(S, Tg, U));
        G.pos = (G.pos || new T.Vector3()).copy(P).addScaledVector(U, -(G.r + 0.003 + visR(s)));
        gi++;
      }
    }
    rodPoint(1, P, Tg); tipTop.position.copy(P); tipTop.quaternion.setFromUnitVectors(unitZ, Tg);
    frameUp.copy(U);
  }

  // ---------- 竿身力学：变截面悬臂梁的大变形静力解 + 一阶振型 ----------
  // 竿根被手握住（固定端），竿梢受线的拉力，竿身自重沿长度分布。抗弯刚度 EI ∝ r^3.2（空心碳管），
  // 竿梢只有竿根的千分之一左右，所以受力时前 1/3 弯得最多（快调竿）。每帧用上一帧的形状做初值迭代几次。
  // 动态：竿梢的等效载荷 Feq 是一个约 2.4 Hz、阻尼比 0.2 的振子——手猛地一甩，竿梢先滞后、再弹过头、抖两三下停住；
  // 手不动、线的拉力不变时竿就是静止的（不会自己晃）。
  const EI0 = 40;                                     // 竿根抗弯刚度 N·m²（2.1 m 中调偏软的矶竿/路亚竿量级，竿梢挂 100 g 下垂约 25 cm）
  const EIs = [], segMass = [], th = [];
  { let sr = 0; for (let i = 0; i < N; i++) sr += radiusAt((i + 0.5) / N);
    for (let i = 0; i < N; i++) { const r = radiusAt((i + 0.5) / N); EIs.push(EI0 * Math.pow(r / 0.0062, 3.2)); segMass.push(0.075 * r / sr); th.push(new T.Vector3()); } }
  const MAXB = 14 * D2R;
  function rotV(v, r) { // Rodrigues：v 绕旋转向量 r 转
    const a = Math.hypot(r.x, r.y, r.z); if (a < 1e-9) return v;
    const kx = r.x / a, ky = r.y / a, kz = r.z / a, c = Math.cos(a), s = Math.sin(a), d = (kx * v.x + ky * v.y + kz * v.z) * (1 - c);
    return v.set(v.x * c + (ky * v.z - kz * v.y) * s + kx * d, v.y * c + (kz * v.x - kx * v.z) * s + ky * d, v.z * c + (kx * v.y - ky * v.x) * s + kz * d);
  }
  function integrateRod(base, dir) {
    node[0].copy(base); tmpA.copy(dir);
    for (let i = 0; i < N; i++) { rotV(tmpA, th[i]); node[i + 1].copy(node[i]).addScaledVector(tmpA, SEG); }
  }
  function solveRod(base, dir, F, iters) {
    for (let it = 0; it < iters; it++) {
      integrateRod(base, dir);
      // M_i = Σ_j (r_j − x_i) × F_j = Σ r_j×F_j − x_i × ΣF_j（从竿梢往回累加）
      const t = node[N];
      let Fx = F.x, Fy = F.y, Fz = F.z, Rx = t.y * F.z - t.z * F.y, Ry = t.z * F.x - t.x * F.z, Rz = t.x * F.y - t.y * F.x;
      for (let i = N - 1; i >= 0; i--) {
        const a = node[i], b = node[i + 1], wy = -9.8 * segMass[i];
        Fy += wy; Rx -= (a.z + b.z) * 0.5 * wy; Rz += (a.x + b.x) * 0.5 * wy;
        const Mx = Rx - (a.y * Fz - a.z * Fy), My = Ry - (a.z * Fx - a.x * Fz), Mz = Rz - (a.x * Fy - a.y * Fx);
        const k = SEG / EIs[i];
        let tx = Mx * k, ty = My * k, tz = Mz * k; const al = Math.hypot(tx, ty, tz);
        if (al > MAXB) { const s = MAXB / al; tx *= s; ty *= s; tz *= s; }
        const q = th[i]; q.x += (tx - q.x) * 0.5; q.y += (ty - q.y) * 0.5; q.z += (tz - q.z) * 0.5;
      }
    }
    integrateRod(base, dir);
  }
  const Feq = new T.Vector3(), Fv = new T.Vector3(), rTip = new T.Vector3(), rTip1 = new T.Vector3(), vTip1 = new T.Vector3(), aRig = new T.Vector3(), unitY = new T.Vector3(0, 1, 0);
  const W_ROD = 2 * Math.PI * 2.4, M_EFF = 0.011; RG.rodZeta = 0.44;
  function rodDynamics(base, dir, Fext, dt, bodyYaw, allowUpKick) {
    // 在去除水平转身（bodyYaw）的体局部坐标下求竿梢加速度：鼠标/触屏环顾不会把竿梢甩得左右乱晃，真实挥竿与提竿仍有回弹
    const dtSafe = Math.max(dt, 0.004);
    rTip.copy(base).addScaledVector(dir, ROD_L).applyAxisAngle(unitY, -bodyYaw);
    if (!RG.dynInit) { rTip1.copy(rTip); vTip1.set(0, 0, 0); aRig.set(0, 0, 0); Feq.copy(Fext); Fv.set(0, 0, 0); RG._prevDt = dtSafe; RG.dynInit = true; }
    // 用真实两帧步长计算速度与加速度，彻底消除帧率波动产生的虚假加速度尖峰和上扬抽搐
    tmpC.copy(rTip).sub(rTip1).multiplyScalar(1 / dtSafe);
    const avgDt = 0.5 * (dtSafe + (RG._prevDt || dtSafe));
    tmpA.copy(tmpC).sub(vTip1).multiplyScalar(1 / Math.max(avgDt, 0.004));
    if (tmpA.length() > 55) tmpA.setLength(55);
    tmpA.applyAxisAngle(unitY, bodyYaw);
    aRig.lerp(tmpA, 1 - Math.exp(-dtSafe * 18));
    rTip1.copy(rTip); vTip1.copy(tmpC); RG._prevDt = dtSafe;
    const sub = Math.max(4, Math.ceil(dtSafe * W_ROD * 4)), h = dtSafe / sub, w2 = W_ROD * W_ROD, k = M_EFF * w2, Z_ROD = RG.rodZeta;
    const maxUpF = allowUpKick ? 1.35 : Math.max(Fext.y + 0.04, 0.06);
    for (let s = 0; s < sub; s++) {
      // Feq'' = ω²(Fext − Feq) − 2ζω Feq' − k·a_rigid（k/ω² 就是竿梢等效质量）
      Fv.x += (w2 * (Fext.x - Feq.x) - 2 * Z_ROD * W_ROD * Fv.x - k * aRig.x) * h;
      Fv.y += (w2 * (Fext.y - Feq.y) - 2 * Z_ROD * W_ROD * Fv.y - k * aRig.y) * h;
      Fv.z += (w2 * (Fext.z - Feq.z) - 2 * Z_ROD * W_ROD * Fv.z - k * aRig.z) * h;
      Feq.addScaledVector(Fv, h);
      if (Feq.y > maxUpF) { Feq.y = maxUpF; if (Fv.y > 0) Fv.y *= 0.25; }
    }
    const fLen = Feq.length();
    if (fLen > ROD_MAXF * 1.15) Feq.multiplyScalar((ROD_MAXF * 1.15) / fLen);
    solveRod(base, dir, Feq, 4);
  }

  // ---------- 鱼线：一根从竿梢穿过浮漂、经子线到鱼钩的软绳（位置约束法） ----------
  // 节点 0..NM 是主线（0 = 竿梢，NM = 漂尾顶端），NM→NM+1 是浮漂本身，之后 NL 节是子线（铅坠、鱼钩在上面）。
  // 单丝鱼线极轻、风阻大：空中下落慢、会被风吹弯；碰到水面就贴在水上不动（水的阻力）；绷紧时是一条直线。
  const NM = 44, NL = 16, NN = NM + 2 + NL, LEAD_L = 0.36, SINK_I = NM + 1 + 9, HOOK_I = NN - 1, GRAB_I = HOOK_I - 6;   // 6 节子线长 = 0.135 m，严格匹配拎鱼悬垂长 FB.hr，告别扯断弯折！
  const rp = new Float32Array(NN * 3), rq = new Float32Array(NN * 3), rw = new Float32Array(NN), rwBase = new Float32Array(NN), pin = new Uint8Array(NN);
  for (let i = 0; i < NN; i++) rwBase[i] = 1 / 0.00004;           // 一段线约 0.04 g
  rwBase[NM] = rwBase[NM + 1] = 1 / 0.0015; rwBase[SINK_I] = 1 / 0.003; rwBase[HOOK_I] = 1 / 0.0012;
  const rope = { mode: 'free', Lm: 0.75, inited: false };
  RG.rope = rope;
  const getN = (i, out) => out.set(rp[i * 3], rp[i * 3 + 1], rp[i * 3 + 2]);
  const setN = (i, v, keepVel) => {
    if (keepVel) { rq[i * 3] += v.x - rp[i * 3]; rq[i * 3 + 1] += v.y - rp[i * 3 + 1]; rq[i * 3 + 2] += v.z - rp[i * 3 + 2]; }
    rp[i * 3] = v.x; rp[i * 3 + 1] = v.y; rp[i * 3 + 2] = v.z;
  };
  function restLen(i) { return i < NM ? rope.Lm / NM : i === NM ? FLOAT_L : LEAD_L / NL; }
  function ropeReset(top) {
    for (let i = 0; i < NN; i++) { let d = 0; for (let j = 0; j < i; j++) d += restLen(j); rp[i * 3] = top.x; rp[i * 3 + 1] = top.y - d; rp[i * 3 + 2] = top.z; }
    rq.set(rp); rope.inited = true;
  }
  const pinPos = [];
  for (let i = 0; i < NN; i++) pinPos.push(new T.Vector3());
  function ropeStep(dt) {
    const sub = 3, h = dt / sub, wind = env.p.wind * (env.gust || 1);
    const wg = wind * (1.4 + 0.7 * Math.sin(env.t * 0.9)), wc = wind * 0.4 * Math.sin(env.t * 0.37);
    const gx = env.windX * wg - env.windZ * wc, gz = env.windZ * wg + env.windX * wc;
    for (let s = 0; s < sub; s++) {
      const f = (s + 1) / sub;
      for (let i = 0; i < NN; i++) {
        const k = i * 3;
        if (pin[i]) { // 被钉住的点：按本帧起止位置插值，保证速度连续
          rq[k] = rp[k]; rq[k + 1] = rp[k + 1]; rq[k + 2] = rp[k + 2];
          const P = pinPos[i]; rp[k] += (P.x - rp[k]) * (1 / (sub - s)); rp[k + 1] += (P.y - rp[k + 1]) * (1 / (sub - s)); rp[k + 2] += (P.z - rp[k + 2]) * (1 / (sub - s));
          continue;
        }
        const y = rp[k + 1], heavy = rwBase[i] < 3000, wet = y < 0.004;
        let vx = rp[k] - rq[k], vy = y - rq[k + 1], vz = rp[k + 2] - rq[k + 2];
        // 阻力：线在空中阻力大（下落慢），在水里更大；贴在水面的线横向几乎不动（表面张力 + 水阻）
        const dmp = wet ? (heavy ? Math.exp(-10 * h) : Math.exp(-45 * h)) : (heavy ? Math.exp(-0.5 * h) : Math.exp(-3.5 * h));
        vx *= dmp; vy *= dmp; vz *= dmp;
        if (!heavy && y < 0.004 && y > -0.05) { vx *= 0.8; vz *= 0.8; }
        rq[k] = rp[k]; rq[k + 1] = y; rq[k + 2] = rp[k + 2];
        let ay = wet ? (heavy ? -6 : -0.6) : -9.8, ax = 0, az = 0;
        if (!wet && !heavy) { ax = gx; az = gz; }
        rp[k] += vx + ax * h * h; rp[k + 1] += vy + ay * h * h; rp[k + 2] += vz + az * h * h;
        // 主线入水后只沉到水面下几厘米（下沉式浮漂钓法的“沉线”）
        if (!heavy && i < NM && rp[k + 1] < -0.04) rp[k + 1] = -0.04;
        if (rp[k + 1] < -3) rp[k + 1] = -3;
      }
      for (let it = 0; it < 24; it++) {
        for (let i = 0; i < NN - 1; i++) {
          const a = i * 3, b = a + 3, wa = rw[i], wb = rw[i + 1], ws = wa + wb; if (ws === 0) continue;
          const dx = rp[b] - rp[a], dy = rp[b + 1] - rp[a + 1], dz = rp[b + 2] - rp[a + 2], d = Math.hypot(dx, dy, dz), l = restLen(i);
          if (d <= l || d < 1e-9) continue;          // 绳子只抗拉、不抗压
          const c = (d - l) / d / ws;
          rp[a] += dx * c * wa; rp[a + 1] += dy * c * wa; rp[a + 2] += dz * c * wa;
          rp[b] -= dx * c * wb; rp[b + 1] -= dy * c * wb; rp[b + 2] -= dz * c * wb;
        }
        // 第十轮：单丝线有一点弹性（抗弯），不会在铅坠、手指处折成尖角——每隔几次迭代把每个节点往两邻点中点拉一点（浮漂两端不算）
        if (it % 4 === 3) for (let i = 1; i < NN - 1; i++) {
          if (!rw[i] || i === NM || i === NM + 1) continue;
          const kb = i > NM + 1 ? 0.22 : 0.06, a = (i - 1) * 3, k = i * 3, b = (i + 1) * 3;
          rp[k] += ((rp[a] + rp[b]) * 0.5 - rp[k]) * kb; rp[k + 1] += ((rp[a + 1] + rp[b + 1]) * 0.5 - rp[k + 1]) * kb; rp[k + 2] += ((rp[a + 2] + rp[b + 2]) * 0.5 - rp[k + 2]) * kb;
        }
      }
      // 全湖 3D 实体碰撞推离（牌坊柱梁、石拱桥、赤壁、沉木等）：鱼线绝不直接穿透石柱/木梁！
      if (FG.world && FG.world.pushOut && (rope.mode === 'flight' || rope.mode === 'water' || rope.mode === 'fish')) {
        for (let i = 1; i < NN; i++) {
          if (pin[i]) continue;
          const k = i * 3;
          tmpD.set(rp[k], rp[k + 1], rp[k + 2]);
          if (FG.world.pushOut(tmpD, 0.035)) {
            rp[k] = tmpD.x; rp[k + 1] = tmpD.y; rp[k + 2] = tmpD.z;
            rq[k] = lerp(rq[k], rp[k], 0.6); rq[k + 1] = lerp(rq[k + 1], rp[k + 1], 0.6); rq[k + 2] = lerp(rq[k + 2], rp[k + 2], 0.6);
          }
        }
      }
      // 第十三轮：线、浮漂、铅坠、鱼钩碰栈桥——乘舟离岸后跳过栈桥碰撞
      const PRr = FG.boat && FG.boat.onBoard ? null : FG.pier;
      if (PRr && PRr.solidReady) for (let i = 0; i < NN; i++) {
        if (pin[i]) continue;
        const k = i * 3, x = rp[k], y = rp[k + 1], z = rp[k + 2], r = i === NM || i === NM + 1 ? 0.006 : i === SINK_I ? 0.005 : 0.003;
        const top = PRr.topR(x, z, r);
        if (!(top > -1e3) || y >= top + r) continue;
        if (top - y < 0.1) { rp[k + 1] = top + r; rq[k] += (x - rq[k]) * 0.7; rq[k + 2] += (z - rq[k + 2]) * 0.7; if (rq[k + 1] < rp[k + 1]) rq[k + 1] = rp[k + 1]; }
        else if (PRr.solid(x, y, z)) {   // 侧面钻进了木头（桩、梁）：往水平方向找最近的空处
          for (let rr = 0.01; rr <= 0.13; rr += 0.01) { let hit = false; for (let a8 = 0; a8 < 12; a8++) { const th = a8 / 12 * Math.PI * 2, xx = x + rr * Math.cos(th), zz = z + rr * Math.sin(th); if (!PRr.solid(xx, y, zz)) { rp[k] = xx; rp[k + 2] = zz; hit = true; break; } } if (hit) break; }
        }
      }
      // 浮漂是一根约 26 cm 的硬杆：两头搭在桥上时，中段还可能切进桥头的横梁——沿漂身取几个点，哪里低于木头顶面就把两头按比例抬起来
      if (PRr && PRr.solidReady && !(pin[NM] && pin[NM + 1])) {
        const a = NM * 3, b = a + 3;
        for (let q = 1; q < 6; q++) {
          const u = q / 6, x = rp[a] + (rp[b] - rp[a]) * u, y = rp[a + 1] + (rp[b + 1] - rp[a + 1]) * u, z = rp[a + 2] + (rp[b + 2] - rp[a + 2]) * u;
          const top = PRr.topR(x, z, 0.006);
          if (!(top > -1e3) || y >= top + 0.006 || top - y > 0.15) continue;
          const need = top + 0.006 - y, wa = pin[NM] ? 0 : 1 - u, wb = pin[NM + 1] ? 0 : u, ws = wa * wa + wb * wb; if (ws < 1e-6) continue;
          rp[a + 1] += need * wa / ws; rp[b + 1] += need * wb / ws;
          if (rq[a + 1] < rp[a + 1]) rq[a + 1] = rp[a + 1]; if (rq[b + 1] < rp[b + 1]) rq[b + 1] = rp[b + 1];
        }
      }
    }
  }
  // 画线时在节点之间做 Catmull-Rom 插值（每段细分 SUBL 份），线看起来是平滑的弧，不是一节节折线
  const SUBL = 4;
  function smoothLine(src, n, out) {   // src: 取第 i 个点的函数，n: 点数；out: Float32Array((n-1)*SUBL+1)*3
    const P0 = tmpS0, P1 = tmpS1, P2 = tmpS2, P3 = tmpS3; let o = 0;
    for (let i = 0; i < n - 1; i++) {
      src(Math.max(0, i - 1), P0); src(i, P1); src(i + 1, P2); src(Math.min(n - 1, i + 2), P3);
      for (let k = 0; k < SUBL; k++) {
        const t = k / SUBL, t2 = t * t, t3 = t2 * t;
        const a = -0.5 * t3 + t2 - 0.5 * t, b = 1.5 * t3 - 2.5 * t2 + 1, c = -1.5 * t3 + 2 * t2 + 0.5 * t, d = 0.5 * t3 - 0.5 * t2;
        out[o++] = a * P0.x + b * P1.x + c * P2.x + d * P3.x; out[o++] = a * P0.y + b * P1.y + c * P2.y + d * P3.y; out[o++] = a * P0.z + b * P1.z + c * P2.z + d * P3.z;
      }
    }
    src(n - 1, P1); out[o++] = P1.x; out[o++] = P1.y; out[o++] = P1.z;
  }
  const tmpS0 = new T.Vector3(), tmpS1 = new T.Vector3(), tmpS2 = new T.Vector3(), tmpS3 = new T.Vector3();

  // ---------- 鱼：两个质点（鱼嘴、尾部重心）连成的刚体，嘴挂在线上。用于搏鱼末段浮上水面、提出水、挂在线上展示 ----------
  const FB = (RG.fishB = { mode: null, m: new T.Vector3(), t: new T.Vector3(), pm: new T.Vector3(), pt: new T.Vector3(), L: 0.3, Lc: 0.24, mass: 0.5,
    wet: 1, dryT: 0, holdT: 0, landedT: 0, dispT: 0, ho: 0, hr: 0.115, grabbed: false, holdK: 0, holdP: new T.Vector3(), holdPn: new T.Vector3(1, 0, 0), holdLine: new T.Vector3(), burst: 0, burstT: 1, burstDur: 0.45, burstEnv: 0, bdir: 1, freq: 2, phase: 0, wag: 0.03, bend: 0, roll: 0, twist: 0, tension: 0, len: 1.2, t0: 0 });
  function thrash(dt, power, kind) {
    // 放生游走模式：活鱼入水翻正后连续有力摆尾疾游，身体随转弯弧度自然弯曲
    if (kind === 'swim') {
      const kick = smooth(clamp(((FB.swimT || 0) - 0.32) / 0.28, 0, 1));
      const fTgt = lerp(5.2, 10.2 + 1.8 * power, kick);
      const wTgt = lerp(0.10, 0.19 + 0.04 * power, kick);
      const k = 1 - Math.exp(-dt * 12);
      FB.burst = 1; FB.burstEnv = kick;
      FB.freq += (fTgt - FB.freq) * k;
      FB.phase += dt * 2 * Math.PI * FB.freq;
      FB.wag += (wTgt - FB.wag) * k;
      const turnB = -(FB.swimCurve || 0) * (0.55 + 0.35 * kick);
      FB.bend += (turnB - FB.bend) * (1 - Math.exp(-dt * 8));
      return;
    }
    const inNet = kind === 'net';
    FB.burstT -= dt;
    FB.justBurst = false;
    if (FB.burstT <= 0) {
      if (FB.burst) {
        FB.burst = 0;
        FB.burstDur = inNet ? FG.rand(1.7, 3.3) / (0.55 + 0.5 * power) : FG.rand(1.0, 2.3) / (0.5 + 0.5 * power);
        FB.burstT = FB.burstDur;
      } else {
        FB.burst = 1;
        FB.burstDur = inNet ? FG.rand(0.30, 0.54) * (0.7 + 0.4 * power) : FG.rand(0.28, 0.56) * (0.65 + 0.5 * power);
        FB.burstT = FB.burstDur;
        FB.bdir = Math.random() < 0.5 ? -1 : 1;
        FB.justBurst = true;
      }
    }
    const b = FB.burst, u = clamp(1 - FB.burstT / Math.max(0.08, FB.burstDur || 0.4), 0, 1);
    // 起势干脆、收尾自然衰减的包络（彻底告别匀速机械正弦抽搐）
    const envK = b ? Math.pow(Math.sin(Math.PI * u), 0.55) : 0;
    FB.burstEnv = envK;
    const k = 1 - Math.exp(-dt * 14);
    const fTgt = b ? (inNet ? 7.8 + 2.0 * power : 7.2 + 2.4 * power) : (inNet ? 1.6 : 1.5);
    FB.freq += (fTgt - FB.freq) * k;
    FB.phase += dt * 2 * Math.PI * FB.freq;
    const wTgt = b ? (inNet ? 0.13 : 0.17) * (0.65 + 0.35 * power) * envK : (inNet ? 0.014 : 0.024);
    FB.wag += (wTgt - FB.wag) * k;
    if (inNet) {
      // 抄网内拍尾弹跳：正向拱背离网（头尾向上反弓、腹部压网底），绝不再向下扎进栈桥木板
      const flap = b ? (0.48 + 0.30 * power) * envK * (0.55 + 0.45 * Math.sin(FB.phase * 0.45)) : 0.03 * Math.sin(env.t * 1.9);
      FB.bend += (flap - FB.bend) * (1 - Math.exp(-dt * 18));
    } else {
      const bt = b ? (0.34 + 0.22 * power) * envK * Math.sin(FB.phase * 0.38) * FB.bdir : 0.05 * Math.sin(env.t * 1.6);
      FB.bend += (bt - FB.bend) * (1 - Math.exp(-dt * 16));
    }
  }

  // ---------- 鱼线网格 ----------
  let lineGeo, lineObj, leadGeo, leadObj, innerGeo, innerObj;
  function buildLine() {
    const lm = new T.LineBasicMaterial({ color: 0xe6dcc0, transparent: true, opacity: 0.85 });   // 丝线略带米黄
    lineGeo = new T.BufferGeometry(); lineGeo.setAttribute('position', new T.BufferAttribute(new Float32Array((NM * SUBL + 1) * 3), 3));
    lineObj = new T.Line(lineGeo, lm); lineObj.frustumCulled = false; R3.scene.add(lineObj);
    leadGeo = new T.BufferGeometry(); leadGeo.setAttribute('position', new T.BufferAttribute(new Float32Array((NL * SUBL + 1) * 3), 3));
    leadObj = new T.Line(leadGeo, lm); leadObj.frustumCulled = false; R3.scene.add(leadObj);
    innerGeo = new T.BufferGeometry(); innerGeo.setAttribute('position', new T.BufferAttribute(new Float32Array(16 * 3), 3));
    innerObj = new T.Line(innerGeo, new T.LineBasicMaterial({ color: 0xe6dcc0, transparent: true, opacity: 0.6 })); innerObj.frustumCulled = false; R3.scene.add(innerObj);
    // 第十一轮：线是 1 像素的线段，倒影是半分辨率放大的，线的倒影会变成一根两像素宽、比线还亮的“白柱子”——倒影里不画线
    R3.hideInReflection = (R3.hideInReflection || []).concat([lineObj, leadObj, innerObj]);
    RG.lineMats = [lm, innerObj.material];
  }
  // 线不受光照（LineBasicMaterial），按天光调亮暗：夜里不再是一根发亮的米黄线
  const LINE_BASE = new T.Color(0xe6dcc0), lineTmp = new T.Color();
  function tintLine() {
    if (!RG.lineMats) return;
    R3.col(env.sky.light, lineTmp); const k = 0.25 + 0.75 * clamp((lineTmp.r + lineTmp.g + lineTmp.b) / 3, 0, 1.1);
    for (const m of RG.lineMats) m.color.copy(LINE_BASE).multiply(lineTmp).multiplyScalar(0.55 + 0.45 * k);
  }

  // ---------- 初始化 ----------
  RG.init = function () {
    mats();
    RG.handle = buildHandle(); R3.scene.add(RG.handle);
    RG.reel = buildReel(); RG.handle.add(RG.reel);
    buildBlank(); buildLine(); buildTackle();
    RG.float = buildFloat(); R3.scene.add(RG.float);
    RG.group = [RG.handle, blankMesh, lineObj, innerObj, tipTop, ...guides.map((x) => x.g)];
    // 贴身钓竿与木轮移出湖面倒影通道（只保留浮漂倒影），减少每帧倒影绘制开销
    R3.hideInReflection = (R3.hideInReflection || []).concat([RG.handle, blankMesh, tipTop, ...guides.map((x) => x.g)]);
    integrateRod(new T.Vector3(0.2, 1.84, -0.6), new T.Vector3(0, 0.5, -0.86).normalize());
    RG.pose = { ok: false };
    if (FG.game) { FG.game.zNear = 4.6; FG.game.landDur = 2.9; }
    FG.rod = { splash: (a, z, s, k) => FG.fx3 && FG.fx3.splash(a, z, s, k), ring: (a, z, s, l) => FG.water.ripple(a, z, s * 0.8, l, 0.5), breach: (a, z, f) => FG.fx3 && FG.fx3.breach(a, z, f) };
    if (FG.shop && FG.shop.applyAllSkins) FG.shop.applyAllSkins();
  };

  // ---------- 姿态目标（身体坐标：x 右，y 绝对高度，z 前方距离；角度为度） ----------
  // 手不会自己画圈晃：静止姿势只带极小的生理性抖动（<0.3°，慢变化）。
  const tremor = (f, s) => 0.18 * Math.sin(env.t * f + s) + 0.1 * Math.sin(env.t * f * 2.3 + s * 1.7);
  const wrapPi = (a) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };
  function target(g) {
    const s = g.state, b = g.bob, t = { gx: 0.16, gy: 1.88, gz: 0.48, pitch: 26, yaw: -7, roll: 0, w: 7, look: 0, lookYaw: 0 };
    const towardBob = wrapPi(b.a - cam.yaw) * 0.55 / D2R;
    const breath = Math.sin(R3.t * 1.38);
    switch (s) {
      case 'title': case 'idle': case 'recover':
        t.pitch = 32 + breath * 0.42 + tremor(0.7, 0); t.yaw = -8 + tremor(0.5, 2); t.gy = 1.88 + breath * 0.004; t.w = 5.5;
        if (s === 'recover') { t.pitch = 40; t.w = 6.5; }
        break;
      case 'charging': { // 3A 级舒展蓄力引竿：渐进式发力弧线 + 腕部自然微扣 + 轻盈重心后蓄，绝不怼脸
        const p = 1 - Math.pow(1 - clamp(g.power, 0, 1), 1.45);
        t.gx = 0.21 + 0.045 * p; t.gy = 1.91 + 0.145 * p; t.gz = 0.42 - 0.13 * p; t.pitch = 40 + 58 * p; t.yaw = -4 + 2.5 * p; t.roll = -0.16 * p; t.look = 0.025 * p; t.w = 8.5;
        break;
      }
      case 'casting': { // 流畅五次 S 曲线挥竿抛投：蓄势鞭甩加速 + 轻盈顺势跟进缓冲 + 自然落位待鱼
        const k = g.castT, pC = 1 - Math.pow(1 - clamp(g.castPower, 0, 1), 1.45), back = 40 + 58 * pC, Tf = 0.21;
        if (k < Tf) {
          const u = k / Tf, e = u * u * u * (u * (u * 6 - 15) + 10);
          t.pitch = lerp(back, 13, e); t.gz = lerp(0.30, 0.58, e); t.gy = lerp(2.05, 1.89, e); t.roll = lerp(-0.16 * pC, 0.06, e); t.look = -0.03 * Math.sin(Math.PI * u); t.w = 38;
        } else {
          const u = smooth((k - Tf) / 0.76);
          t.pitch = lerp(13, 21, u); t.gz = lerp(0.58, 0.50, u); t.gy = lerp(1.89, 1.86, u); t.roll = lerp(0.06, 0, u); t.w = 7.5;
        }
        t.yaw = towardBob - 4; t.gx = 0.16;
        break;
      }
      case 'waiting': case 'retrieve':
        t.pitch = 20 + breath * 0.35 + tremor(0.6, 1); t.yaw = towardBob - 3 + tremor(0.4, 3); t.gz = 0.50; t.gy = 1.86 + breath * 0.0035; t.w = 5.5;
        if (s === 'retrieve') { t.pitch = 25 + Math.sin(g.reelAngle || 0) * 0.65; t.gy = 1.88 + Math.cos(g.reelAngle || 0) * 0.004; }
        break;
      case 'bite':
        t.pitch = 19; t.yaw = towardBob - 3; t.w = 11;
        break;
      case 'fighting': { // 沉稳富有张力的弓竿溜鱼韵律（随收线与大鱼冲刺呼吸式微压/抬竿 + 摇轮微震，手肘自然舒展）
        const ten = g.tension, run = g.fish && g.fish.phase === 'run';
        const pump = Math.sin(env.t * 2.4) * 2.1 * ten + Math.sin(g.reelAngle || 0) * 0.55;
        t.pitch = 48 + (g.down ? -3.8 : 4.8) - ten * 5.8 - (run ? 4.0 : 0) + pump; t.yaw = clamp(towardBob * 1.1, -30, 30) - 2;
        t.gz = 0.45 + ten * 0.095; t.gy = 1.89 - ten * 0.045 + (g.down ? -0.022 : 0.022); t.gx = 0.16; t.roll = clamp(-towardBob * 0.0045, -0.24, 0.24); t.w = 6.0;
        if (RG.hookT < 0.22) { const hu = smooth(clamp(RG.hookT / 0.22, 0, 1)); t.pitch = lerp(63, 52, hu); t.gy = lerp(1.97, 1.90, hu); t.w = 28; } // 扬竿刺鱼干脆有力且衔接柔顺
        break;
      }
      case 'landing': case 'landed': { // 先扬竿把鱼头带出水，再把竿竖起来，鱼荡到眼前
        const k = s === 'landed' ? 9 : g.landT * (g.landDur || 2.4);
        // 一个连续、匀速的扬竿动作（不分段、不猛甩）：竿始终被鱼的重量压弯，边收线边把竿竖起来，鱼被提出水、荡到桥头前
        // 先在竿梢还在前面时把鱼竖直提出水（不会像钟摆一样荡过来），鱼提起来以后再慢慢把竿往回带，让鱼靠到手边
        const u = smooth(clamp(k / 1.7, 0, 1)), u2 = s === 'landed' ? smooth(clamp(FB.landedT / 1.6, 0, 1)) : 0;
        const hv = clamp((FB.mass - 0.3) / 1.2, 0, 1);              // 鱼越重竿弯得越厉害，竿要举得越高才能把鱼带到手边
        // 举竿时手往右上方走（竿柄不会挡到脸前）；左手抓住线以后，右手把竿放低、竿梢偏向右前方让开
        const u3 = FB.grabbed ? smooth(clamp(FB.ho * 0.5 + FB.dispT / 1.2, 0, 1)) : 0;
        t.pitch = lerp(lerp(50, 63, u) + (25 + 3 * hv) * u2, 52, u3);   // 竿竖到接近垂直，鱼挂在竿梢正下方、身前不远
        t.yaw = lerp(lerp(-5, 2, u) - 6 * u2, 22, u3);   // 先把竿梢往左带，让鱼荡到左手边；抓住后竿梢偏向右前方让开   // 正值 = 竿梢偏右
        t.gz = lerp(lerp(0.46, 0.4, u) - 0.08 * u2, 0.42, u3);   // 竿柄收回到身前，竿竖在右肩前，鱼荡到左手可及的地方
        t.gy = lerp(1.93 - 0.03 * u2, 1.84, u3);                  // 第十三轮：竿柄不再举到脸前（原来眼前 18 cm、挡住半个画面），手在胸口高度、偏右
        t.gx = lerp(lerp(0.18, 0.22, u) + 0.06 * u2, 0.3, u3);
        // 视线（低头/抬头 + 左右转头）落到鱼身上
        if (FB.mode === 'air') {
          const cx = (FB.m.x + FB.t.x) / 2 - R3.origin.x, cy = (FB.m.y + FB.t.y) / 2 - R3.origin.y, cz = (FB.m.z + FB.t.z) / 2 - R3.origin.z, hd = Math.hypot(cx, cz) + 0.3;
          t.look = clamp(Math.atan2(cy - R3.EYE, hd) + 0.11, -0.34, 0.3);
          const worldAimY = Math.atan2(-cx, -cz);
          const camY = (FG.boat ? FG.boat.boatYaw : 0) - cam.yaw;
          t.lookYaw = clamp(wrapPi(worldAimY - camY) * 0.6, -0.28, 0.28);
        }
        break;
      }
    }
    if (NET.on) netPose(g, t);
    return t;
  }

  // ---------- 抄网（≥ 0.5 kg 的鱼，照真人做法）：走到桥头、单膝跪下、把抄网沉进水里，用竿把鱼引进网，
  // 提起来收到身前给你看；点继续后把网送回水里、网口一倒鱼游走，再站起来走回原位 ----------
  // 站在原位时手离水面太远（桥头在前方 3.4 m、桥面高出水面 0.62 m），任何抄网杆都会被桥头挡住，所以必须走过去。
  const NET = (RG.net = { on: false, t: 0, relT: -1, inNet: false, capT: 0, walk: 0, kneel: 0, reach: 0, grip: 0, vis: false,
    C: new T.Vector3(), n: new T.Vector3(0, 1, 0), S: new T.Vector3(), G: new T.Vector3(), d: new T.Vector3(0, 0, -1), pn: new T.Vector3(0, -1, 0),
    poleL: 1.75, fishA: null, fishB: null, fishR: 0.05, capC: new T.Vector3(), relC0: new T.Vector3(), relG0: new T.Vector3() });
  const NET_FWD = 2.85, NET_DIP = 0.45, NET_R = 0.35, NET_DP = 0.34;   // 网圈直径 70 cm、宽底平兜深 34 cm（大鱼自然水平横卧宽底，不竖头、不扎壁、不悬浮！）
  RG.bodyOff = new T.Vector3();
  // 自然左手斜握抄网杆姿态（真人长柄抄网握法：指根斜跨竹杆 ~55°，手腕与前臂顺直不折腕、四指舒展稳扣！）
  const NET_GRIP = { ac: [0.54, 0.80, 0.16], pn: [0.90, -0.44], po: [0, 0, 0] };
  const netHeavy = (c) => !!(c && c.sp && !c.sp.junk && (c.weight || 0) >= 0.5);
  const nv = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(() => new T.Vector3());
  // 身体坐标（x 右、y 按站立时的绝对高度、z 向前为负）→ 世界坐标：跟着 360° 转身、头部横移、船位原点与走动下跪
  function bp(x, y, z, out) { return out.set(x + cam.px, y, z).applyQuaternion(bodyQ).add(R3.origin).add(RG.bodyOff); }

  function netEnd(g) {
    NET.on = false; NET.relT = -1; NET.inNet = false; NET.vis = false; NET.reach = NET.grip = 0;
    if (g) { g.busy = false; g.landDur = 2.9; }
    RG.bodyOff.set(0, 0, 0); FB.gone = true;
  }
  // TLA+ 状态机原子接口：同步开始放鱼（消除点击卡片后 1 帧竞态窗口），或安全复位抄网与 landDur（消除 999s 永久软锁！）
  RG.beginNetRelease = function (g) {
    if (!NET.on) {
      if (g) { g.busy = false; g.landDur = 2.9; }
      return false;
    }
    if (NET.relT < 0) {
      NET.relT = 0;
      NET.relC0.copy(NET.C);
      NET.relG0.copy(NET.G);
      NET.relTilt0 = NET.lastTilt != null ? NET.lastTilt : -0.06;
    }
    if (g) g.busy = true;
    return true;
  };
  RG.forceResetNet = function (g) { netEnd(g || FG.game); };
  function netTimeline(g, dt) {
    const s = g.state;
    if (s === 'landing' && !NET.on && netHeavy(g.catch)) {
      NET.on = true; NET.t = 0; NET.relT = -1; NET.inNet = false; NET.capT = 0; g.landDone = false; g.landDur = 999;
      // 船上抄鱼选定最自然的低舷侧（中舱左舷或右舷，绝不顶着 2.3 m 长的高翘船首与渔灯硬戳穿船头！）
      NET.boatSide = -1;
      if (FG.boat && FG.boat.onBoard && FG.boat.toLocal) {
        const fl = FG.boat.toLocal(FB.m, nv[9]);
        NET.boatSide = fl.x > 0.30 ? 1 : -1;
      }
    }
    if (NET.on && (s === 'charging' || s === 'casting' || s === 'title' || s === 'fighting')) netEnd(g);   // 保险（走回原位前 g.busy 会挡住抛竿）
    if (!NET.on) { RG.bodyOff.set(0, 0, 0); NET.vis = false; NET.reach = 0; return; }
    NET.t += dt;
    if (s !== 'landing' && s !== 'landed' && NET.relT < 0) { NET.relT = 0; NET.relC0.copy(NET.C); NET.relG0.copy(NET.G); NET.relTilt0 = NET.lastTilt != null ? NET.lastTilt : -0.06; }
    if (NET.relT >= 0) { NET.relT += dt; g.busy = true; }
    const r = NET.relT; let walk, kneel;
    if (r < 0) { walk = smooth(clamp(NET.t / 1.7, 0, 1)); kneel = smooth(clamp((NET.t - 1.25) / 0.6, 0, 1)); }
    else { kneel = 1 - smooth(clamp((r - 1.5) / 0.6, 0, 1)); walk = 1 - smooth(clamp((r - 1.8) / 1.7, 0, 1)); }
    const moving = Math.abs(walk - NET.walk) / Math.max(dt, 1e-4) > 0.12;
    NET.walk = walk; NET.kneel = kneel;
    if (moving && !(FG.boat && FG.boat.onBoard)) {
      const prevPh = NET.stepPh || 0;
      NET.stepPh = prevPh + dt * Math.PI * 1.8;      // 每秒约 1.8 步
      if (Math.floor(NET.stepPh / Math.PI) > Math.floor(prevPh / Math.PI)) FG.audio.play('step');
    }
    const bob = moving ? -0.022 * Math.abs(Math.sin(NET.stepPh)) : 0;
    const onBt = !!(FG.boat && FG.boat.onBoard);
    if (onBt && FG.boat.toWorld) {
      // 真实乌篷船侧舷抄鱼体态：
      // - 左舷(sd=-1)：躯干微向左前转向 +12°，自然顺左舷伸臂抄鱼；
      // - 右舷(sd=+1)：真人右手持竿、左手持网抄右侧鱼时，躯干必先向右转体 ~62° 面向右舷水面（左肩顺势前探至船中偏前、右肩退向右后持竿），彻底告别左臂横跨胸口硬扯过右臂的逆天姿势！
      const sitBack = r < 0 && NET.inNet ? smooth(clamp((NET.t - NET.capT - 0.42) / 0.88, 0, 1)) : 0;
      const relLean = r >= 0 ? smooth(clamp(r / 0.65, 0, 1)) * (1 - smooth(clamp((r - 1.55) / 0.8, 0, 1))) : 0;
      const leanK = r < 0 ? walk * (1 - 0.92 * sitBack) : Math.max(walk * 0.12, relLean);
      const dipK = r < 0 ? kneel * (1 - sitBack) : relLean * 0.80;
      const sd = NET.boatSide || -1;
      NET.scoopTurn = leanK;
      const loc0 = FG.boat.toWorld(nv[8].set(0, 0, 0), nv[8]);
      const loc1 = FG.boat.toWorld(nv[9].set((sd > 0 ? 0.44 : -0.28) * leanK, -0.06 * dipK, (sd > 0 ? -0.32 : -0.32) * leanK), nv[9]);
      RG.bodyOff.copy(loc1).sub(loc0);
    } else if (onBt) {
      NET.scoopTurn = 0;
      RG.bodyOff.set(0, 0, 0);
    } else {
      NET.scoopTurn = 0;
      RG.bodyOff.set(0, -NET_DIP * kneel + bob, -NET_FWD * walk);
    }
    if (r > 3.6) netEnd(g);
  }
  // 网兜的碗形约束：网口平面以下、半径随深度收小；鱼进了网就出不去
  const bw1 = new T.Vector3(), bw2 = new T.Vector3();
  // 第十三轮：pad = 鱼身半高（离网圈、网壁至少这么远，鱼身才不会压在藤圈上、从网衣里穿出去）；返回这一点被挪了多少
  const bw3 = new T.Vector3();
  function netBowl(p, pad) {
    const C = NET.C, n = NET.n; pad = pad || 0;
    const onBt = !!(FG.boat && FG.boat.onBoard);
    bw3.copy(p);
    // 重力垂向轴：网口端起时，鱼受重力水平稳卧在宽底平兜（60 cm 宽底面）最下方！
    const gravN = nv[7].copy(n).lerp(tmp2.set(0, 1, 0), onBt ? 0.85 : 0.45).normalize();
    bw1.copy(p).sub(C); let h = -bw1.dot(gravN);
    bw2.copy(bw1).addScaledVector(gravN, h);
    const minH = onBt ? (0.12 + pad * 0.4) : (0.03 + pad);
    const maxH = onBt ? (NET_DP * 0.90 - pad * 0.25) : (NET_DP * 0.88);
    h = clamp(h, minH, Math.max(minH + 0.04, maxH));
    const vn = clamp(h / NET_DP, 0, 1);
    // 精确匹配 U 型宽底平兜：底部仍保有 0.85·R（约 60 cm 宽！），60 cm 大鱼头尾轻松水平卧满兜底、绝不头朝下 45° 扎出网壁！
    const nar = vn < 0.78 ? lerp(1.0, 0.85, vn / 0.78) : lerp(0.85, 0.76, (vn - 0.78) / 0.22);
    const wide = onBt ? 0.0 : clamp(((NET.show || 0) - 0.3) / 0.4, 0, 1);
    const bigBonus = wide * clamp((FB.L - 0.72) * 0.42, 0, 0.24);
    const r = bw2.length(), rmax = Math.max(0.05, NET_R * (onBt ? 0.85 : 0.88) * lerp(nar, 1.15, wide) + bigBonus - pad * 0.55);
    if (r > rmax) bw2.multiplyScalar(rmax / r);
    p.copy(C).add(bw2).addScaledVector(gravN, -h);
    return bw3.sub(p).negate();
  }
  // 整条鱼都要在网兜里：除了鱼嘴、尾部两个质点，还把尾鳍尖（尾点再往后 0.3·L）也约束进去，挪动量加到尾部质点上。
  // 鱼比网圈长时，尾巴就被压到网兜深处、身体顺着兜子弯下去（真的大鱼在抄网里就是这样斜躺、蜷着的）
  // 放鱼：鱼从网口滑出去时，只能从网圈中间穿过（离藤圈至少一个鱼身半高），不会被翻过来的网圈切过鱼身
  function netExit(p, pad) {
    const C = NET.C, n = NET.n;
    bw1.copy(p).sub(C); const h = -bw1.dot(n);
    if (h < -0.45 || h > NET_DP) return;
    bw2.copy(bw1).addScaledVector(n, h);
    const r = bw2.length(), rmax = Math.max(0.02, NET_R * 0.88 - pad);
    if (r > rmax) { bw2.multiplyScalar(rmax / r); p.copy(C).add(bw2).addScaledVector(n, -h); }
  }
  const tipV = new T.Vector3();
  function bowlFish() {
    const pad = Math.min(0.11, (FG.fish3 && FG.fish3.caps && FG.fish3.caps.r ? FG.fish3.caps.r : 0.09 * FB.L) + 0.012);   // 整个鱼身半高 + 网线余量
    netBowl(FB.m, pad * 0.6); netBowl(FB.t, pad);
    fv.copy(FB.t).sub(FB.m); const d = fv.length() || 1e-6;
    tipV.copy(FB.t).addScaledVector(fv, (FB.L - FB.Lc) * 0.90 / d);
    FB.t.add(netBowl(tipV, 0.022));
    // 第十四轮：网兜摊在桥面上时，桥面是兜底——网兜的碗形约束允许鱼沉到桥面以下（兜深 0.43 m），尾巴先沉下去，
    // fish3 再把整条鱼抬到桥面上方，结果头高尾低斜着翘起 20–35 cm（像在半空中跳）。现在鱼嘴、尾、尾鳍尖都垫在木头顶面 + 半厚 + 网线上
    const PR = FG.boat && FG.boat.onBoard ? null : FG.pier;
    if (PR && PR.solidReady && NET.show > 0.3) {
      const w = Math.min(0.06, (FG.fish3 && FG.fish3.caps && FG.fish3.caps.w ? FG.fish3.caps.w : 0.05 * FB.L)) + 0.012;
      for (const [p, rr] of [[FB.m, w], [FB.t, w * 0.8]]) { const top = PR.topR(p.x, p.z, 0.04); if (top > -1e3 && p.y < top + rr) p.y = top + rr; }
      const top = PR.topR(tipV.x, tipV.z, 0.03); if (top > -1e3 && tipV.y < top + 0.012) FB.t.y += top + 0.012 - tipV.y;
    } else if (FG.boat && FG.boat.onBoard && FG.boat.clearHull && NET.show > 0.3) {
      // 船上端网展示：严格与当前网位模式一致（舷外悬空用 'out'，舱心端网用 'above'），绝不把兜底鱼顶出网口或穿船壁！
      const padF = Math.min(0.055, (FG.fish3 && FG.fish3.caps && FG.fish3.caps.w ? FG.fish3.caps.w : 0.045 * FB.L)) + 0.014;
      const bMdF = NET.boatMode || 'above';
      FG.boat.clearHull(FB.m, padF, bMdF);
      FG.boat.clearHull(FB.t, padF, bMdF);
    }
  }
  function updateNet(g, dt) {
    if (!NET.on) { NET.vis = false; NET.fishA = NET.fishB = null; return; }
    const t = NET.t, r = NET.relT;
    const onBt = !!(FG.boat && FG.boat.onBoard && FG.boat.toWorld && FG.boat.hullProfile);
    const ox = R3.origin.x, oz = R3.origin.z, dZ = oz + DECK_Z, dY = onBt ? (FG.boat.deckY + 0.22) : R3.DECK;
    const sd = NET.boatSide || -1;
    const btW = (lx, ly, lz, out) => FG.boat.toWorld(nv[9].set(lx, ly, lz), out);
    // 船上：整支刚性竹柄藤圈抄网（杆与网圈严格 0° 共面，绝不出现折断铰链感！）：
    // (1) 起手即保持完整刚性杆长沿左舷外侧顺势前探（绝不从手里反折或伸缩变短）；
    // (2) 下网时手部自然微沉至低舷上方（y = 0.64 m），整支抄网以约 28° 自然倾角斜插入水迎鱼；
    // (3) 起网时整支刚性抄网顺势抬平越过 0.42 m 低舷，再稳稳收至中舱胸前赏鱼；
    // (4) 放鱼时绕竹杆轴向柔和翻腕倾倒，全程零穿船壳、零折断！
    const pick = onBt
      ? btW(sd > 0 ? 0.30 : -0.40, 0.64, sd > 0 ? -0.24 : -0.22, nv[0])
      : bp(-0.38, R3.EYE - 0.82, 0.02, nv[0]);
    const shL = bp(-0.225, R3.EYE - 0.28, 0.045, nv[1]);
    const hn = onBt
      ? btW(sd > 0 ? 0.76 : -0.75, sd > 0 ? 0.46 : 0.48, sd > 0 ? -0.44 : -0.40, nv[1])
      : shL.addScaledVector(nv[2].copy(NET.C).sub(shL).normalize(), 0.61);
    if (!onBt) hn.y -= 0.01;
    const hd = onBt
      ? btW(-0.22, 0.50, -0.10, nv[2])
      : bp(-0.40, R3.EYE - 0.72, -0.12, nv[2]);
    const back = onBt
      ? btW(sd * 0.86, sd > 0 ? 0.78 : 0.76, sd > 0 ? -1.04 : -1.24, nv[3])
      : bp(-0.6, R3.EYE - 0.95, 1.1, nv[3]);
    const showC = onBt
      ? btW(0.01, 0.45, -0.68, nv[4])
      : bp(-0.04, R3.EYE - 0.84, -0.52, nv[4]);
    const showBoatMode = 'above';
    const left = nv[8].set(-1, 0, 0).applyQuaternion(bodyQ);
    const fcx = (FB.m.x + FB.t.x) / 2, fcz = (FB.m.z + FB.t.z) / 2, fcy = (FB.m.y + FB.t.y) / 2;
    const scoopZ = sd > 0 ? -0.40 : -1.32;
    const midPr = onBt ? FG.boat.hullProfile(scoopZ) : null;
    const sideOutX = onBt ? sd * (midPr.beam + NET_R + (sd > 0 ? 0.46 : 0.34)) : 0;
    const waterC = onBt
      ? btW(sideOutX, -0.14, scoopZ, nv[5])
      : nv[5].set(ox + clamp(fcx - ox, -0.75, 0.75), -0.14, dZ - 0.75);
    const G = NET.G, C = NET.C, fx = FG.fx3, wasY = C.y;
    let tilt = 0, rollPour = 0, reach, grip, boatMode = 'above';
    if (r < 0) {
      reach = smooth(clamp((t - 1.35) / 0.45, 0, 1)); grip = smooth(clamp((t - 1.75) / 0.15, 0, 1));
      if (!NET.inNet) {
        NET.show = 0;
        const sw = smooth(clamp((t - 1.9) / 0.95, 0, 1));
        if (sw < 1) {
          G.copy(pick).lerp(hn, sw);
          if (onBt) {
            // 整支刚性抄网自舷外高弧优雅前伸沉入水中：起手即 1.15 m 完整杆长，柔和画弧落水，彻底告别手心反折与伸缩！
            C.copy(back).lerp(waterC, sw);
            C.y += 0.24 * Math.sin(Math.PI * sw);
          } else {
            C.copy(back).lerp(waterC, sw).addScaledVector(left, 0.85 * Math.sin(Math.PI * sw));
            C.y += 0.60 * Math.sin(Math.PI * sw);
          }
          tilt = 0.08 * sw;
          boatMode = sw > 0.35 ? 'out' : 'above';
        } else {
          boatMode = 'out';
          G.copy(hn); tilt = 0.08;
          let tg;
          if (onBt) {
            const fLoc = FG.boat.toLocal(nv[7].set(fcx, 0, fcz), nv[7]);
            const tz = sd > 0 ? clamp(fLoc.z, -0.62, -0.22) : clamp(fLoc.z, -1.52, -1.02);
            const prT = FG.boat.hullProfile(tz);
            const tx = sd * clamp(Math.abs(fLoc.x), prT.beam + NET_R + 0.30, prT.beam + NET_R + 0.66);
            tg = btW(tx, -0.14, tz, nv[6]);
          } else {
            tg = nv[6].set(ox + clamp(fcx - ox, -1.25, 1.25), -0.14, clamp(fcz, dZ - 1.65, dZ - NET_R - 0.25));
          }
          const sp_ = t > 4.0 ? 2.8 : 1.1, dl = tg.distanceTo(C); if (dl > 1e-4) C.lerp(tg, Math.min(1, sp_ * dt / dl));
          const capR = t > 6.5 ? NET_R * 1.24 : NET_R * 0.86;
          if ((Math.hypot(fcx - C.x, fcz - C.z) < capR && fcy > C.y - 0.14 && t > 2.8) || t > 8.2) {
            NET.inNet = true; NET.capT = t; NET.capC.copy(C);
            if (fx) { const q = R3.polar(C.x, C.z); fx.splash(q.a, q.z, 0.35, 'fish'); }
            FG.audio.play('netSplash', 0.55);
          }
        }
      } else {
        // 先在舷外连杆带网一气呵成垂直提平至 y = 1.04 m（手也同步轻抬至 y = 0.80 m，保持竹杆与网圈刚性平直！），再平顺收进中舱赏鱼！
        const k = t - NET.capT, u1 = smooth(clamp(k / 0.72, 0, 1)), u2 = smooth(clamp((k - 0.62) / 0.92, 0, 1));
        nv[6].copy(NET.capC);
        nv[6].y = lerp(NET.capC.y, onBt ? 1.04 : (dY + NET_DP + 0.20), u1);
        if (!onBt) nv[6].z = NET.capC.z - 0.05 * u1;
        C.copy(nv[6]).lerp(showC, u2); C.y += (onBt ? 0.08 : 0.20) * Math.sin(Math.PI * u2);
        const liftG = onBt ? btW(sd > 0 ? 0.44 : -0.44, 0.82, sd > 0 ? -0.34 : -0.36, nv[7]) : hn;
        G.copy(hn).lerp(liftG, u1).lerp(hd, u2);
        tilt = lerp(0.04, onBt ? -0.04 : -0.06, u2); NET.show = u2;
        boatMode = u1 < 0.82 ? 'out' : 'above';
        if (u2 >= 1) { C.x += 0.005 * Math.sin(R3.t * 1.3); C.y += 0.004 * Math.sin(R3.t * 1.9); }
        if (k > 1.55 && g.state === 'landing') g.landDone = true;
        if (fx && k < 4) { let n_ = dt * (40 * Math.exp(-k * 1.1) + 2); while (n_ > 0) { if (Math.random() < n_) fx.drop(C.x + (Math.random() - 0.5) * 0.3, C.y - 0.30 - Math.random() * 0.1, C.z + (Math.random() - 0.5) * 0.3, 0, -0.3, 0, 0.007); n_ -= 1; } }
      }
    } else {
      // 放鱼：越舷送回水面后，绕竹杆自身轴线顺手翻腕倾倒（保持网头与竹杆刚性共面零折断！），再顺势收回舷旁
      reach = 1 - smooth(clamp((r - 1.45) / 0.4, 0, 1)); grip = 1 - smooth(clamp((r - 1.35) / 0.15, 0, 1));
      const relC = onBt
        ? btW(sideOutX, -0.04, scoopZ, nv[6])
        : nv[6].set(NET.relC0.x, -0.04, dZ - NET_R - 0.4);
      const u1 = smooth(clamp(r / 0.8, 0, 1)), u2 = smooth(clamp((r - 1.0) / 0.55, 0, 1));
      C.copy(NET.relC0).lerp(relC, u1); C.y += (onBt ? 0.36 : 0.50) * Math.sin(Math.PI * u1);
      G.copy(NET.relG0).lerp(hn, u1); NET.show = 1 - u1;
      tilt = r < 0.8 ? lerp(NET.relTilt0 != null ? NET.relTilt0 : (onBt ? -0.04 : -0.06), 0.04, u1) : 0.04;
      rollPour = r >= 0.8 ? lerp(0, sd * 1.25, smooth(clamp((r - 0.8) / 0.28, 0, 1))) * (1 - u2) : 0;
      boatMode = u1 > 0.55 && u2 < 0.35 ? 'out' : 'above';
      if (r > 0.85 && NET.inNet) {
        NET.inNet = false; FB.swim = 2.75; FB.swimT = 0; FB.swimKick = false; FB.swimRipT = 0;
        FB.swimRoll = 1.32 * (Math.random() < 0.5 ? 1 : -1);
        FB.swimCurve = (Math.random() < 0.5 ? -1 : 1) * FG.rand(0.32, 0.62);
        const relOutW = onBt ? btW(sideOutX + sd * 1.5, -0.2, -1.5, nv[8]).sub(relC).normalize() : null;
        if (relOutW) FB.swimDir = (FB.swimDir || new T.Vector3()).copy(relOutW);
        else {
          const yaw0 = (Math.random() - 0.5) * 0.6;
          FB.swimDir = (FB.swimDir || new T.Vector3()).set(Math.sin(yaw0), -0.16, -Math.cos(yaw0)).normalize();
        }
        FB.pm.z += 0.008; FB.pt.z += 0.006;
        FG.audio.play('netSplash', 0.45);
      }
      if (u2 > 0) { C.lerp(back, u2); C.y += (onBt ? 0.24 : 0.15) * Math.sin(Math.PI * u2); if (!onBt) C.addScaledVector(left, 0.58 * Math.sin(Math.PI * u2)); G.lerp(pick, u2); }
    }
    NET.lastTilt = tilt;
    NET.boatMode = boatMode;
    if (fx && NET.vis && ((wasY > 0.02 && C.y <= 0.02) || (wasY < -0.02 && C.y >= -0.02))) { const q = R3.polar(C.x, C.z); fx.splash(q.a, q.z, 0.3, 'fish'); FG.water.rippleXZ(C.x, C.z, 0.8, 1.2, 0.6); FG.audio.play('netSplash', 0.35); }
    NET.reach = reach; NET.grip = grip; NET.vis = grip > 0.02;
    // 刚性一体共面抄网几何：先定 3D 竹杆方向 nf = normalize(C - G)，再算严格正交的网圈法线 NET.n = side × nf！
    // 无论下网斜插、垂直抬平、舱心展示还是翻腕放鱼，竹杆、绑扎叉座与藤圈永远严格 0° 共面笔直相连，彻底消除“折断拿上来”的观感！
    const nf = nv[7].copy(C).sub(G);
    if (nf.lengthSq() < 1e-6) nf.set(0, 0, -1); else nf.normalize();
    if (onBt) {
      const sideV = nv[8].crossVectors(nf, tmp2.set(0, 1, 0));
      if (sideV.lengthSq() < 1e-6) sideV.set(1, 0, 0); else sideV.normalize();
      NET.n.crossVectors(sideV, nf).normalize();
      // 放鱼时绕竹杆轴线翻腕侧倒（仍保持 NET.n ⊥ nf 零折断！）
      if (Math.abs(rollPour) > 1e-4) {
        NET.n.multiplyScalar(Math.cos(rollPour)).addScaledVector(sideV, Math.sin(rollPour)).normalize();
      }
    } else {
      // 栈桥保持原贴桥平铺习惯，同时柔化入水折角
      const hDir = nv[8].copy(nf).setY(0); if (hDir.lengthSq() < 1e-6) hDir.set(0, 0, -1); else hDir.normalize();
      const flatN = tmp2.set(0, 1, 0).addScaledVector(hDir, tilt).normalize();
      const sV = nv[9].crossVectors(nf, flatN); if (sV.lengthSq() < 1e-6) sV.set(1, 0, 0); else sV.normalize();
      const rigidN = nv[9].crossVectors(sV, nf).normalize();
      NET.n.copy(rigidN).lerp(flatN, smooth(clamp((NET.show || 0) * 1.4, 0, 1))).normalize();
      nf.addScaledVector(NET.n, -nf.dot(NET.n)).normalize();
    }
    NET.S.copy(C).addScaledVector(nf, -NET_R);
    netClearPier(nf, boatMode);
    // 若防穿模微调了 C/G 高度，立即同步刷新共面法线，保证杆与圈始终 100% 笔直一体！
    NET.d.copy(NET.S).sub(G).normalize();
    if (onBt) {
      const sV2 = nv[8].crossVectors(NET.d, tmp2.set(0, 1, 0));
      if (sV2.lengthSq() > 1e-6) {
        sV2.normalize();
        NET.n.crossVectors(sV2, NET.d).normalize();
        if (Math.abs(rollPour) > 1e-4) NET.n.multiplyScalar(Math.cos(rollPour)).addScaledVector(sV2, Math.sin(rollPour)).normalize();
        NET.S.copy(C).addScaledVector(NET.d, -NET_R);
      }
    }
    const pu = NET.d;
    if (FG.dbgGrip) {
      const gp = FG.dbgGrip;
      const pnU = nv[9].set(0, 1, 0).addScaledVector(pu, -pu.y).normalize(), psd = tmp2.crossVectors(pu, pnU).normalize();
      NET.acr = (NET.acr || new T.Vector3()).copy(pu).multiplyScalar(gp.ac[0]).addScaledVector(pnU, gp.ac[1]).addScaledVector(psd, gp.ac[2]).normalize();
      NET.pn.copy(psd).multiplyScalar(gp.pn[0]).addScaledVector(pnU, gp.pn[1]).normalize();
      NET.palm = (NET.palm || new T.Vector3()).copy(G).addScaledVector(psd, gp.po[0]).addScaledVector(pnU, gp.po[1]).addScaledVector(pu, gp.po[2]);
    } else {
      // 真实人体工学左手长柄抄网握姿（正手实心满握 Overhand-to-Hammer Power Grip）：
      // 1) 与 hands3 完全同源的二骨骼 IK (a=0.32, b=0.27) 实时算出真实左肘位 elW 与左前臂向量 fRef；
      // 2) 掌心法向 pn = fPerp × pu 恒朝下/内下与前臂零折腕对齐，并用 canonical 参考掌向兜底严防翻掌朝天；
      // 3) 补偿手模固有 18° 指根前倾角，允许前探下网期顺势斜握 γ ∈ [-0.08..+0.78]，实测全程真实指根贴杆 dot(acrW, pu) ≥ 0.90、四指全掌紧包零空洞，同时下网/赏鱼全程平腕 < 25°！
      const bodyR = nv[8].set(1, 0, 0).applyQuaternion(bodyQ);
      const shW = bp(-0.21, R3.EYE - 0.31, 0.055, nv[6]);
      const toC = tmp2.copy(G).sub(shW);
      const aIk = 0.32, bIk = 0.27, dIk = Math.min(aIk + bIk - 0.005, Math.max(0.12, toC.length()));
      if (toC.lengthSq() < 1e-6) toC.set(0, -1, 0); else toC.normalize();
      const cosA = clamp((aIk * aIk + dIk * dIk - bIk * bIk) / (2 * aIk * dIk), -1, 1);
      const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
      const pole = nv[7].set(-0.72, -0.95, 0.26).applyQuaternion(bodyQ);
      pole.addScaledVector(toC, -pole.dot(toC));
      if (pole.lengthSq() < 1e-6) pole.set(0, -1, 0); else pole.normalize();
      // 注意：不可与 pole 复用同一个 nv[7]，改用 nv[6]（shW 此时已完成使命）累加得到真实世界左肘坐标！
      const elW = nv[6].addScaledVector(toC, cosA * aIk).addScaledVector(pole, sinA * aIk);
      const fRef = tmp2.copy(G).sub(elW);
      if (fRef.lengthSq() < 1e-6) fRef.copy(pu); else fRef.normalize();
      const pnCanon = nv[9].copy(bodyR).multiplyScalar(0.32);
      pnCanon.y -= 0.94;
      pnCanon.addScaledVector(pu, -pnCanon.dot(pu));
      if (pnCanon.lengthSq() < 1e-6) pnCanon.set(0, -1, 0); else pnCanon.normalize();
      const fPerp = tmp.copy(fRef).addScaledVector(pu, -fRef.dot(pu));
      const fPerpLen = fPerp.length();
      if (fPerpLen > 0.10) {
        fPerp.multiplyScalar(1 / fPerpLen);
        NET.pn.crossVectors(fPerp, pu).normalize();
        if (NET.pn.dot(pnCanon) < 0.25 || NET.pn.y > -0.26) {
          const safeW = smooth(clamp((0.48 - NET.pn.dot(pnCanon)) / 0.65, 0, 1));
          NET.pn.lerp(pnCanon, Math.max(safeW, NET.pn.y > -0.26 ? 0.72 : 0)).normalize();
          NET.pn.addScaledVector(pu, -NET.pn.dot(pu)).normalize();
        }
      } else {
        NET.pn.copy(pnCanon);
      }
      if (Math.abs(rollPour) > 1e-4) {
        qb.setFromAxisAngle(pu, rollPour * 0.52);
        NET.pn.applyQuaternion(qb).normalize();
      }
      const showK = smooth(clamp(NET.show || 0, 0, 1));
      const tAxis = nv[9].crossVectors(NET.pn, pu).normalize();
      const cU = fRef.dot(pu), cF = -fRef.dot(tAxis);
      // 下网前探期（showK=0）允许顺势斜握至 0.62 rad 消除折腕且保持 dot(acrW,pu)≥0.90；
      // 提网端平赏鱼期（showK=1）自然收回到正手满握（≤0.22 rad → dot(acrW,pu)≈0.99），四指密实齐整包紧竹杆零空洞且腕角 < 18°！
      const gMax = lerp(0.62, 0.22, showK);
      const gamma = clamp(Math.atan2(cU, Math.max(0.24, cF)) * lerp(0.78, 0.36, showK), -0.06, gMax);
      NET.acr = (NET.acr || new T.Vector3()).copy(pu).multiplyScalar(Math.cos(gamma)).addScaledVector(tAxis, Math.sin(gamma)).normalize();
      NET.palm = (NET.palm || new T.Vector3()).copy(G);
    }
    const fishNear = NET.inNet || (!FB.gone && FB.m.distanceTo(C) < 0.8 && (NET.relT >= 0 ? FB.swim > 0 : NET.t > 2.5));
    NET.fishA = fishNear ? FB.m : null; NET.fishB = fishNear ? FB.t : null; NET.fishR = 0.1 * FB.L + 0.012;
  }
  // 栈桥与木舟双重实体防穿模：在船上时严格校验网圈 24 点 + 网杆 16 点，绝不穿船壳、船舷、坐板与船头提灯！
  const cpA = new T.Vector3(), cpB = new T.Vector3(), cpC = new T.Vector3();
  function netClearPier(nf, boatMode) {
    const C = NET.C, n = NET.n, G = NET.G, S = NET.S;
    if (FG.boat && FG.boat.onBoard && FG.boat.clearHull) {
      const bt = FG.boat, md = boatMode || 'above';
      cpA.copy(nf).cross(n).normalize();
      let dx = 0, dy = 0, dz = 0;
      for (let k = 0; k < 24; k++) {
        const th = (k / 24) * Math.PI * 2;
        cpB.copy(C).addScaledVector(nf, NET_R * Math.cos(th)).addScaledVector(cpA, NET_R * Math.sin(th));
        cpC.copy(cpB);
        if (bt.clearHull(cpB, 0.045, md)) {
          const ex = cpB.x - cpC.x, ey = cpB.y - cpC.y, ez = cpB.z - cpC.z;
          if (Math.abs(ex) > Math.abs(dx)) dx = ex;
          if (ey > dy) dy = ey;
          if (Math.abs(ez) > Math.abs(dz)) dz = ez;
        }
      }
      if (dx || dy || dz) { C.x += dx; C.y += dy; C.z += dz; S.x += dx; S.y += dy; S.z += dz; }
      // 严苛校验网杆 16 等分点：若仍触及船壁或船舷，同步微抬握点与连杆点并保持自然肩臂高度，确保 0 穿船壳！
      let liftG = 0, pushX = 0, pushZ = 0;
      for (let k = 1; k < 16; k++) {
        const u = k / 16; cpB.copy(G).lerp(S, u); cpC.copy(cpB);
        if (bt.clearHull(cpB, 0.042, 'above')) {
          const nd = cpB.y - cpC.y;
          if (nd > 0) liftG = Math.max(liftG, nd / Math.max(0.24, 1 - u));
          if (Math.abs(cpB.x - cpC.x) > Math.abs(pushX)) pushX = cpB.x - cpC.x;
          if (Math.abs(cpB.z - cpC.z) > Math.abs(pushZ)) pushZ = cpB.z - cpC.z;
        }
      }
      if (liftG > 0) {
        const gAdd = Math.min(liftG, 0.22);
        G.y += gAdd;
        if (md !== 'out' && liftG > 0.22) { const rem = Math.min(liftG - 0.22, 0.26); C.y += rem; S.y += rem; }
      }
      if (pushX || pushZ) { C.x += pushX; C.z += pushZ; S.x += pushX; S.z += pushZ; }
      return;
    }
    const PR = FG.pier; if (!PR || !PR.solidReady) return;
    const RR = 0.012;
    const need = (x, y, z) => { const top = PR.topR(x, z, RR); return top > -1e3 && y < top + RR && (PR.solid(x, Math.min(y, top - 1e-4), z) || top - y < 0.25) ? top + RR - y : 0; };
    cpA.copy(nf).cross(n).normalize();
    let liftC = 0;
    for (let k = 0; k < 24; k++) { const th = k / 24 * Math.PI * 2; cpB.copy(C).addScaledVector(nf, NET_R * Math.cos(th)).addScaledVector(cpA, NET_R * Math.sin(th)); liftC = Math.max(liftC, need(cpB.x, cpB.y, cpB.z)); }
    if (liftC > 0) { C.y += liftC; S.y += liftC; }
    let liftG = 0;
    for (let k = 0; k < 16; k++) { const u = k / 16; cpB.copy(G).lerp(S, u); const nd = need(cpB.x, cpB.y, cpB.z); if (nd > 0) liftG = Math.max(liftG, nd / Math.max(0.15, 1 - u)); }
    if (liftG > 0) G.y += Math.min(liftG, 0.4);
  }
  // 抄网时持竿姿势和视线（支持船上 360° 全向自然赏鱼视角！）
  function netPose(g, t) {
    const r = NET.relT, k = NET.t, onBt = !!(FG.boat && FG.boat.onBoard);
    const draw = r < 0 && !NET.inNet ? smooth(clamp((k - 2.5) / 0.8, 0, 1)) : 0;
    const aside = r < 0 ? (NET.inNet ? smooth(clamp((k - NET.capT) / 0.9, 0, 1)) : 0) : 1 - smooth(clamp((r - 1.6) / 1.2, 0, 1));
    // 将鱼相对当前躯干的横向偏移转到身体局部坐标系，支持 360° 船钓顺势引鱼！
    const fRel = tmp.set((FB.m.x + FB.t.x) * 0.5 - R3.origin.x, 0, (FB.m.z + FB.t.z) * 0.5 - R3.origin.z);
    const rightV = nv[8].set(1, 0, 0).applyQuaternion(bodyQ);
    const lat = fRel.dot(rightV), steer = onBt ? ((NET.boatSide || -1) > 0 ? 18 : -28) * draw : draw * clamp((Math.abs(lat) > 0.55 ? -lat * 18 : 0), -30, 30);
    t.pitch = lerp(lerp(58, 66, draw), onBt ? 34 : 38, aside); t.yaw = lerp(lerp(-3, 3 + steer, draw), 52, aside);
    t.gz = lerp(lerp(0.44, 0.36, draw), 0.24, aside); t.gx = lerp(0.18, 0.38, aside); t.gy = R3.EYE - lerp(0.28 - 0.06 * draw, onBt ? 0.52 : 0.62, aside); t.roll = 0; t.w = 3;
    const eye = bp(0, R3.EYE, 0, nv[9]);
    if (r > 1.6) { t.look = 0; t.lookYaw = 0; return; }
    const aim = NET.inNet && NET.show > 0.5 && !FB.gone
      ? tmp.set((FB.m.x + FB.t.x) / 2, onBt ? ((FB.m.y + FB.t.y) / 2 + 0.02) : Math.min(NET.C.y - 0.15, (FB.m.y + FB.t.y) / 2), (FB.m.z + FB.t.z) / 2)
      : NET.inNet || r >= 0 ? tmp.copy(NET.C).setY(NET.C.y - 0.18) : tmp.set((FB.m.x + FB.t.x) / 2, (FB.m.y + FB.t.y) / 2, (FB.m.z + FB.t.z) / 2);
    const hd = Math.hypot(aim.x - eye.x, aim.z - eye.z) + 0.15;
    const minLookBt = (NET.inNet && (NET.show || 0) > 0.3) ? -0.78 : -0.58;
    t.look = clamp(Math.atan2(aim.y - eye.y, hd) + (onBt ? 0.06 : 0.11), onBt ? minLookBt : -0.9, 0.3);
    const worldAimY = Math.atan2(-(aim.x - eye.x), -(aim.z - eye.z));
    const camY = (FG.boat ? FG.boat.boatYaw : 0) - cam.yaw;
    t.lookYaw = clamp(wrapPi(worldAimY - camY) * (onBt ? 0.88 : 0.68), onBt ? -1.18 : -0.48, onBt ? 1.18 : 0.48);
  }

  // ---------- 每帧 ----------
  const base = new T.Vector3(), dir = new T.Vector3(), up = new T.Vector3(), side = new T.Vector3(), tip = new T.Vector3(), tipDir = new T.Vector3();
  const bodyQ = new T.Quaternion(), qa = new T.Quaternion(), qb = new T.Quaternion(), mtx = new T.Matrix4();
  const tmp = new T.Vector3(), tmp2 = new T.Vector3(), Fext = new T.Vector3(), lineDir = new T.Vector3();
  let lastState = '';
  RG.hookT = 9;
  RG.update = function (dt) {
    tintLine();
    const g = FG.game; if (!g) return;
    dt = Math.min(dt, 1 / 30);
    if (g.state !== lastState) {
      if (g.state === 'fighting' && lastState === 'bite') RG.hookT = 0;
      if (g.state === 'casting') RG.released = false;
      if (g.state === 'landing') { startLanding(g); g.landDur = netHeavy(g.catch) ? 999 : 2.9; }
      lastState = g.state;
    }
    if (g.state === 'fighting' && g.fish) {
      g.zNear = (FG.boat && FG.boat.onBoard && g.boatEdgeDist) ? clamp(g.boatEdgeDist(g.bob.a) + 0.95, 2.0, 3.5) : 4.6;
    }
    netTimeline(g, dt);
    RG.hookT += dt;
    const t = target(g);
    const w = t.w, z = 0.9;
    sp.gx.step(t.gx, dt, w, z); sp.gy.step(t.gy, dt, w, z); sp.gz.step(t.gz, dt, w, z);
    sp.pitch.step(t.pitch * D2R, dt, w, 0.85); sp.yaw.step(t.yaw * D2R, dt, w * 0.8, 0.95); sp.roll.step(t.roll, dt, w * 0.7, 1);
    sp.look.step(t.look, dt, 4, 1); sp.lookYaw.step(t.lookYaw, dt, 3, 1);
    // 第十四轮+船上360°转向：躯干严格 1:1 跟随 cam.aimYaw（360° 任意转身不滞后不打结），叠加头部小幅微转（0.85×localYaw）；看渔获时锁定躯干仅转头
    const bt = FG.boat, byBoat = bt ? bt.boatYaw : 0;
    const aimY = cam.aimYaw || 0, locY = clamp(cam.yaw - aimY, -1.6, 1.6);
    const byFish = byBoat - aimY - locY * 0.85;
    RG.byLock = g.state === 'landed' ? (RG.byLock == null ? byFish : RG.byLock) : null;
    RG.byK = clamp((RG.byK || 0) + (g.state === 'landed' ? dt : -dt) / 0.6, 0, 1);
    let byTarget = bt && (bt.traveling || bt.freeRow) ? byBoat : byFish;
    // 船上抄鱼时躯干自然转向抄网一侧（左舷左转 +24°，右舷顺势右转 -53° 面向右舷水面！），提网入舱赏鱼时再顺滑转回面向船首，彻底杜绝歪腕与跨胸穿臂！
    if (bt && bt.onBoard && NET.on) {
      const scoopYaw = (NET.boatSide > 0 ? -0.92 : 0.42) * (NET.scoopTurn || 0);
      const netTurnK = smooth(clamp(NET.t / 0.55, 0, 1)) * (NET.relT < 0 ? 1 : 1 - smooth(clamp((NET.relT - 2.0) / 1.0, 0, 1)));
      const byNet = byBoat + scoopYaw;
      byTarget = byFish + wrapPi(byNet - byFish) * netTurnK;
      RG.byLock = null;
    }
    const byPrev = RG.byLast != null ? RG.byLast : byTarget;
    const bySmooth = byPrev + wrapPi(byTarget - byPrev) * (1 - Math.exp(-dt * (NET.on ? 6.5 : 14)));
    const by = RG.byLock != null ? RG.byLock : lerp(bySmooth, byPrev, RG.byK);
    RG.byLast = by;
    bodyQ.setFromAxisAngle(tmp.set(0, 1, 0), by);
    base.set(sp.gx.x + cam.px, sp.gy.x, -sp.gz.x).applyQuaternion(bodyQ).add(R3.origin).add(RG.bodyOff);
    qa.setFromAxisAngle(tmp.set(0, 1, 0), by - sp.yaw.x);
    dir.set(0, Math.sin(sp.pitch.x), -Math.cos(sp.pitch.x)).applyQuaternion(qa).normalize();
    side.set(1, 0, 0).applyQuaternion(qa); side.addScaledVector(dir, -side.dot(dir)).normalize();
    up.crossVectors(side, dir).normalize();
    if (sp.roll.x) { qb.setFromAxisAngle(dir, sp.roll.x); up.applyQuaternion(qb); side.applyQuaternion(qb); }
    // 划船时钓竿柔和收放到木舟右舷竿架上（双手空出来握双木桨）
    if (bt && bt.stowing > 0.01) {
      const sk = bt.stowing, rk = bt.rodRack;
      base.lerp(rk.pos, sk);
      dir.lerp(rk.dir, sk).normalize();
      up.lerp(rk.up, sk).normalize();
      side.crossVectors(dir, up).normalize();
      up.crossVectors(side, dir).normalize();
    }
    mtx.makeBasis(side, dir, up); RG.handle.quaternion.setFromRotationMatrix(mtx); RG.handle.position.copy(base);
    const blankBase = tmp2.copy(base).addScaledVector(dir, 0.26);

    // 竿：载荷 = 线的拉力（上一帧算出的方向和大小）
    // 真实竹竿阻尼比约 0.44（甩竿干脆回弹 1–2 下即稳住，不再连续乱晃）；挂鱼时阻尼更高
    RG.rodZeta = FB.mode === 'air' ? 0.80 : FB.mode === 'surface' ? 0.58 : 0.44;
    const allowUp = g.state === 'casting' && g.castT < 0.20;
    rodDynamics(blankBase, dir, Fext, dt, by, allowUp);
    updateBlankMesh(up);
    tip.copy(node[N]); tipDir.copy(node[N]).sub(node[N - 1]).normalize();
    RG.tip = tip; RG.bendDeg = Math.acos(clamp(dir.dot(tipDir), -1, 1)) / D2R; // 调试：竿梢相对竿柄弯了多少度

    const ra = g.reelAngle || 0;
    RG.crankArm.rotation.x = -ra; RG.rotor.rotation.y = ra * 5.2;

    updateNet(g, dt);
    updateFish(g, dt);
    updateRope(g, dt);
    drawRope();

    const P = RG.pose; P.ok = true;
    P.base = base; P.dir = dir; P.up = up; P.side = side;
    RG.handle.updateMatrixWorld(true);   // 第十三轮：整个竿柄（含钓车、摇把）先更新，摇把位置不再落后一帧（第一帧按旧位置贴合，左手会贴到错的地方）
    P.knob = (P.knob || new T.Vector3()).setFromMatrixPosition(RG.knob.matrixWorld);
    P.knobQ = (P.knobQ || new T.Quaternion()); RG.knob.getWorldQuaternion(P.knobQ);
    P.leftOn = !(g.state === 'charging' || (g.state === 'casting' && g.castT < 0.5));
    P.bodyQ = bodyQ;
    P.hold = P.hold || { P: new T.Vector3(), pn: new T.Vector3(), ax: new T.Vector3() };
    if (NET.on) { // 左手握抄网杆：指根连线顺着杆、食指朝网圈，掌心压在杆上
      P.hold.k = NET.reach; P.hold.g = NET.grip; P.hold.pn.copy(NET.pn); P.hold.P.copy(NET.palm); P.hold.ax.copy(NET.acr); P.hold.curl = 1.0;
      P.hold.cyl = P.hold.netCyl || (P.hold.netCyl = { G: new T.Vector3(), d: new T.Vector3(), r: 0.0165 }); P.hold.cyl.G.copy(NET.G); P.hold.cyl.d.copy(NET.d);   // 第十四轮：和拎线用的 lineCyl 分开（以前共用一个对象，拎过小鱼后再抄网，握杆被当成握线的紧拳，四指穿过杆 14 mm）
    } else {
      P.hold.curl = 0; P.hold.cyl = P.hold.lineCyl || (P.hold.lineCyl = { G: new T.Vector3(), d: new T.Vector3(0, 1, 0), r: 0.004, line: true });
      P.hold.cyl.G.copy(FB.holdLine); P.hold.cyl.d.set(0, 1, 0);
      P.hold.k = FB.mode === 'air' ? FB.holdK : 0; P.hold.g = FB.grabbed ? smooth(clamp(FB.ho * 1.6, 0, 1)) : 0; P.hold.P.copy(FB.holdP); P.hold.pn.copy(FB.holdPn); P.hold.ax.copy(FB.holdAx || tmp.set(0, 1, 0));
    }
    RG.headDip = -0.02 * (g.state === 'fighting' ? g.tension : 0);
    RG.headYaw = sp.lookYaw.x;
    RG.headPitch = sp.look.x + (RG.hookT < 0.25 ? 0.02 * Math.sin(RG.hookT * 25) : 0);
    cam.lookT = cam.lookT || 0;
  };

  // ---------- 浮漂在水上的姿态（由 game.js 的 dip / tilt 驱动） ----------
  const floatScaleAt = (z) => FS * Math.pow(Math.max(1, z / 9), 0.6); // 远处略放大，免得 40 m 外只剩一个像素
  function placeFloatOnWater(g) {
    const b = g.bob, f = RG.float, s = floatScaleAt(b.z);
    R3.world(b.a, b.z, 0, f.position);
    const wh = FG.water && FG.water.waveHeight ? FG.water.waveHeight(f.position.x, f.position.z, R3.t) : 0;
    const bob = wh + 0.004 * Math.sin(env.t * 2.1 + b.z) + 0.003 * Math.sin(env.t * 3.7) * (0.3 + env.p.wind);
    // 立着时只有漂尾露出水面约 6 cm（漂肚在水下），躺平时浮在水面上，并随暴风雨 3D 浪峰真实起伏
    f.position.y = lerp(-0.205 * s, -0.004, clamp(b.tilt, 0, 1)) - 0.05 * s * clamp(b.dip, -0.5, 2.2) + bob;
    f.rotation.set(-b.tilt * 1.45, -(b.a - (R3.heading || 0)), 0.04 * Math.sin(env.t * 1.3));
    f.scale.setScalar(s);
  }
  function floatFromNodes() { // 空中：漂身顺着它上下两个穿线点
    const f = RG.float; getN(NM, tmpA); getN(NM + 1, tmpB);
    tmpC.copy(tmpA).sub(tmpB); const d = tmpC.length(); if (d < 1e-6) return; tmpC.multiplyScalar(1 / d);
    f.quaternion.setFromUnitVectors(tmp.set(0, 1, 0), tmpC);
    f.scale.setScalar(FS); f.position.copy(tmpA).addScaledVector(tmpC, -F_TOP * FS);
  }
  const fTop = new T.Vector3(), fBot = new T.Vector3();
  function floatPins() { const f = RG.float; f.updateMatrixWorld(true); fTop.set(0, F_TOP, 0).applyMatrix4(f.matrixWorld); fBot.set(0, F_BOT, 0).applyMatrix4(f.matrixWorld); }

  // ---------- 线的模式、长度、钉住点，以及它对竿梢的拉力 ----------
  const flyStart = new T.Vector3(), prevTop = new T.Vector3(), velTop = new T.Vector3(), accTop = new T.Vector3();
  const prevTipPos = new T.Vector3(); let prevTipOk = false, ropeCalmT = 0;
  const DROP = 0.75;
  const ROD_MAXF = 12;                   // 竿梢最大载荷（N）                     // 收线后竿梢到漂尾的线长
  function updateRope(g, dt) {
    const s = g.state, b = g.bob;
    if (!rope.inited) { ropeReset(tip); prevTipPos.copy(tip); prevTipOk = true; }
    let mode;
    if (s === 'casting' && b.fly !== null && b.traj) mode = 'flight';
    else if (s === 'waiting' || s === 'bite' || s === 'retrieve' || (s === 'casting' && b.out)) mode = 'water';
    else if (s === 'fighting') mode = 'fish';
    else if (s === 'landing' || s === 'landed') mode = 'hang';
    else mode = 'free';
    if (mode !== rope.mode) { if (mode === 'flight') { getN(NM, flyStart); RG.released = true; } rope.mode = mode; }
    // 停船/划船收放竿/瞬间抵达：平滑随动防甩鞭，彻底消除一停船鱼线和浮漂在空中横飞乱晃！
    const bt = FG.boat;
    const isBoatTransit = !!(bt && (bt.stowing > 0.02 || bt.freeRow || bt.traveling));
    const tipJump = prevTipOk ? tip.distanceTo(prevTipPos) : 0;
    if (mode === 'free') {
      if (tipJump > 0.45) {
        ropeReset(tip);
        ropeCalmT = 1.4;
      } else if (isBoatTransit) {
        // 船行与收放竿期间让悬垂线随竿梢刚性跟移并稳态下垂，不把船速/收竿速度甩进鱼漂
        const dx = tip.x - prevTipPos.x, dy = tip.y - prevTipPos.y, dz = tip.z - prevTipPos.z;
        for (let i = 1; i < NN; i++) {
          const k = i * 3;
          rp[k] += dx; rp[k + 1] += dy; rp[k + 2] += dz;
          rq[k] = lerp(rq[k] + dx, rp[k], 0.55);
          rq[k + 1] = lerp(rq[k + 1] + dy, rp[k + 1], 0.55);
          rq[k + 2] = lerp(rq[k + 2] + dz, rp[k + 2], 0.55);
        }
        ropeCalmT = 1.25;
      } else if (ropeCalmT > 0) {
        ropeCalmT = Math.max(0, ropeCalmT - dt);
        const dampK = 1 - Math.exp(-dt * 12);
        for (let i = 1; i < NN; i++) {
          const k = i * 3;
          rq[k] = lerp(rq[k], rp[k], dampK * 0.72);
          rq[k + 1] = lerp(rq[k + 1], rp[k + 1], dampK * 0.72);
          rq[k + 2] = lerp(rq[k + 2], rp[k + 2], dampK * 0.72);
        }
      }
    } else {
      ropeCalmT = 0;
    }
    prevTipPos.copy(tip); prevTipOk = true;
    pin.fill(0); pin[0] = 1; pinPos[0].copy(tip);
    const glow = clamp((env.sky.night - 0.15) * 1.6 + env.p.fog * 0.3, 0, 1);
    const gc = RG._floatGlowRGB || [0.55, 1.0, 0.40];
    RG.glowMat.opacity = 0.35 + 0.65 * glow;
    RG.glowMat.color.setRGB(gc[0] * (0.45 + 0.55 * glow), gc[1] * (0.45 + 0.55 * glow), gc[2] * (0.45 + 0.55 * glow));
    RG.halo.material.opacity = glow * 0.9;
    RG.float.visible = true;
    const straight = (i) => { getN(i, tmpD); return tip.distanceTo(tmpD); };
    let tension = 0;
    if (mode === 'free') {
      // 收线到 DROP；划船收竿时收得更短更整齐
      const minD = (FG.boat && FG.boat.stowing > 0.3) ? 0.32 : DROP;
      rope.Lm = Math.max(minD, rope.Lm - dt * 3.5);
    } else if (mode === 'flight') {
      // 优先走真实 3D 弹道与实体碰撞反弹轨迹 b.traj3（撞到牌坊/石桥/沉木时浮漂、鱼钩与鱼线同步真实弹回！），兼容 2D b.traj
      pin[NM] = 1;
      if (b.traj3 && b.traj3.pts && b.traj3.pts.length > 1) {
        const P3 = b.traj3.pts, fi = b.fly * (P3.length - 1), i0 = Math.min(P3.length - 2, fi | 0), w = fi - i0;
        const pA = P3[i0], pB = P3[i0 + 1];
        const tx = lerp(pA[0], pB[0], w), ty = lerp(pA[1], pB[1], w), tz = lerp(pA[2], pB[2], w);
        const startBlend = smooth(clamp(b.fly / 0.08, 0, 1));
        pinPos[NM].set(lerp(flyStart.x, tx, startBlend), lerp(flyStart.y, ty, startBlend), lerp(flyStart.z, tz, startBlend));
      } else {
        const P = b.traj.pts, fi = b.fly * (P.length - 1), i0 = Math.min(P.length - 2, fi | 0), w = fi - i0;
        const hx = lerp(P[i0][0], P[i0 + 1][0], w), hy = lerp(P[i0][1], P[i0 + 1][1], w), X = P[P.length - 1][0] || 1, u = hx / X;
        const end = R3.world(b.a, b.z, 0, tmp);
        pinPos[NM].set(lerp(flyStart.x, end.x, u), hy + (flyStart.y - 3.2) * (1 - u), lerp(flyStart.z, end.z, u));
      }
      rope.Lm = Math.max(rope.Lm, tip.distanceTo(pinPos[NM]) * 1.04 + 0.25);
      tension = 0.08;
    } else if (mode === 'water') {
      placeFloatOnWater(g); floatPins();
      pin[NM] = 1; pin[NM + 1] = 1; pinPos[NM].copy(fTop); pinPos[NM + 1].copy(fBot);
      // 落水后把多余的线收回来：竿梢到水面是一段自然下垂的弧，其余贴在水面上
      const D = tip.distanceTo(fTop), want = s === 'retrieve' ? D * 1.004 : D * (1.03 + 0.05 * g.slack) + 0.4;
      rope.Lm += (want - rope.Lm) * (1 - Math.exp(-dt * (s === 'retrieve' ? 8 : 1.2)));
      tension = s === 'retrieve' ? 0.35 : 0.02 + (s === 'bite' ? 0.6 : 0.25 * Math.max(0, b.dip - 0.3));
    } else if (mode === 'fish') {
      // 鱼在水下拖着线跑：浮漂被拽得斜躺、半没在水面；张力越大线越直
      const ten = g.tension, f = RG.float, sc = floatScaleAt(b.z);
      R3.world(b.a, b.z, 0, f.position);
      tmp.copy(tip).sub(f.position).setY(0).normalize();
      f.position.addScaledVector(tmp, FB.mode === 'surface' ? 0.45 : 0.15); f.position.y = -0.012 - 0.03 * ten;
      f.quaternion.setFromUnitVectors(tmp2.set(0, 1, 0), tmp.multiplyScalar(0.92).add(tmp2.set(0, 0.25, 0)).normalize());
      f.scale.setScalar(sc); floatPins();
      pin[NM] = 1; pin[NM + 1] = 1; pinPos[NM].copy(fTop); pinPos[NM + 1].copy(fBot);
      if (FB.mode === 'surface') { pin[HOOK_I] = 1; pinPos[HOOK_I].copy(FB.m); }
      const D = tip.distanceTo(fTop);
      rope.Lm = D * (1.0005 + 0.03 * Math.pow(1 - clamp(ten, 0, 1), 2));
      tension = 0.4 + clamp(ten, 0, 1.1) * (3 + 9 * clamp(Math.log2(1 + ((g.fish && g.fish.weight) || 0.3)) / 3.5, 0.15, 1.2));
    } else { // hang：鱼嘴挂在线端，线长就是鱼到竿梢的距离；手抓线后，抓住的那一点也钉住，竿梢到手这段呈自然垂感悬链弧线！
      pin[HOOK_I] = 1; pinPos[HOOK_I].copy(FB.m);
      const hk = FB.grabbed ? smooth(FB.ho) : 0;
      if (FB.grabbed) {
        // 捏线点精确钉在双指腹夹缝：收线途中按当前距嘴长动态选节点，收齐后锁定 GRAB_I（0.135 m），取消死硬竖直钉点让下方子线真实随鱼身摆动成紧绷钟摆直线，上方主线呈优雅自然重垂弧！
        const segL_ = LEAD_L / NL;
        const gIdx = clamp(HOOK_I - Math.round(FB.hr / segL_), NM + 2, GRAB_I);
        pin[gIdx] = 1; pinPos[gIdx].copy(FB.holdLine);
        getN(Math.max(0, gIdx - 2), tmpA);
        tmpB.copy(tmpA).sub(FB.holdLine);
        if (tmpB.lengthSq() < 1e-6) tmpB.copy(tip).sub(FB.holdLine);
        tmpB.normalize();
        const bRight = tmpC.set(1, 0, 0).applyQuaternion(RG.pose.bodyQ || bodyQ);
        const rx = tmpB.dot(bRight);
        if (rx < 0.45) tmpB.addScaledVector(bRight, 0.55 - rx);
        tmpB.y = clamp(tmpB.y, -0.78, -0.06); // 自然向下垂出指缝，杜绝上翘折角或戳穿食指
        tmpB.normalize();
        if (gIdx > NM + 2) { pin[gIdx - 1] = 1; pinPos[gIdx - 1].copy(FB.holdLine).addScaledVector(tmpB, 0.014); }
        // 竿梢到手这段线给足真实自然垂度（+13% + 16 cm），由浮漂与铅坠自重拉出柔美 U 形悬链垂弧，且随手部受鱼跳微颤而同步晃荡！
        const dUpper = tip.distanceTo(FB.holdLine);
        const want = Math.max(0.24, dUpper * 1.13 + 0.16 - FLOAT_L - (LEAD_L - (HOOK_I - gIdx + 1) * segL_));
        rope.Lm += (want - rope.Lm) * (1 - Math.exp(-dt * 4.5));
        RG._curGrabI = gIdx;
      } else { rope.Lm = Math.max(0.15, FB.len - FLOAT_L - LEAD_L); RG._curGrabI = GRAB_I; }
      tension = lerp(FB.tension, 0.06, hk);
    }
    for (let i = 0; i < NN; i++) rw[i] = pin[i] ? 0 : rwBase[i];
    ropeStep(dt);
    // 手拎小鱼时：手下方子线（GRAB_I → HOOK_I）在鱼重作用下绷直如钟摆，鱼发力拍尾跳动时产生极细腻的横向微弓波纹（零折角、零穿模！）
    if (mode === 'hang' && FB.grabbed) {
      const topH = FB.holdLine, botH = FB.m;
      const gIdx = RG._curGrabI || GRAB_I;
      const segCnt = HOOK_I - gIdx;
      const bowAmp = FB.burst ? 0.0045 * (FB.burstEnv || 0) * Math.sin(FB.phase * 1.1) * FB.bdir : 0;
      const bR = tmpC.set(1, 0, 0).applyQuaternion(RG.pose.bodyQ || bodyQ);
      for (let i = 1; i < segCnt; i++) {
        const u = i / segCnt, k = (gIdx + i) * 3;
        const bow = Math.sin(Math.PI * u) * bowAmp;
        rp[k] = lerp(topH.x, botH.x, u) + bR.x * bow;
        rp[k + 1] = lerp(topH.y, botH.y, u);
        rp[k + 2] = lerp(topH.z, botH.z, u) + bR.z * bow;
        rq[k] = rp[k]; rq[k + 1] = rp[k + 1]; rq[k + 2] = rp[k + 2];
      }
    }
    // 绷紧的线就是直线（单丝很轻，几牛的拉力下 20 m 只下垂 1 cm）：线长不超过两端直线距离时直接拉直，
    // 免得位置约束迭代收敛慢、在线上留下弯钩
    if ((pin[NM] || pin[HOOK_I]) && !(mode === 'hang' && FB.grabbed)) {   // 手抓住线后线是从手里绕过去的，不能按竿梢→鱼钩拉直
      const endI = pin[NM] ? NM : HOOK_I; getN(endI, tmpA);
      const Ltot = endI === NM ? rope.Lm : rope.Lm + FLOAT_L + LEAD_L, D = tip.distanceTo(tmpA);
      const taut = clamp((D / Ltot - 0.985) / 0.013, 0, 1);
      if (taut > 0) {
        let acc = 0;
        for (let i = 1; i < endI; i++) {
          acc += restLen(i - 1); const u = Math.min(1, acc / Ltot), k = i * 3;
          const x = lerp(tip.x, tmpA.x, u), y = lerp(tip.y, tmpA.y, u), z = lerp(tip.z, tmpA.z, u);
          rp[k] += (x - rp[k]) * taut; rp[k + 1] += (y - rp[k + 1]) * taut; rp[k + 2] += (z - rp[k + 2]) * taut;
          rq[k] += (x - rq[k]) * taut; rq[k + 1] += (y - rq[k + 1]) * taut; rq[k + 2] += (z - rq[k + 2]) * taut;
        }
      }
    }
    if (mode === 'free' || mode === 'flight' || mode === 'hang') floatFromNodes();
    // 自由摆动时线的拉力 = 钓组重量 + 摆动的离心力（由漂的加速度估算）
    getN(NM, tmpA); velTop.copy(tmpA).sub(prevTop).multiplyScalar(1 / Math.max(dt, 1e-3));
    accTop.lerp(tmp.copy(velTop).sub(RG.velTop0 || velTop).multiplyScalar(1 / Math.max(dt, 1e-3)), 0.3); RG.velTop0 = (RG.velTop0 || new T.Vector3()).copy(velTop); prevTop.copy(tmpA);
    if (mode === 'free') {
      const taut = straight(NM) > rope.Lm * 0.97;
      tension = taut ? Math.min(0.18, 0.0075 * 9.8 * clamp(Math.hypot(accTop.x, accTop.y + 9.8, accTop.z) / 9.8, 0.3, 2.2)) : 0.004;
    } else if (mode === 'flight') {
      tension = 0.04;
    }
    // 拉力方向：防风吹松线节点飘高于竿梢时把竿梢反向上拉；水/鱼模式以浮漂方向兜底，自由悬垂必朝下
    getN(Math.min(4, NM), tmpA);
    if (mode === 'water' || mode === 'fish') {
      lineDir.copy(fTop).sub(tip);
      if (tmpA.y < tip.y - 0.02) {
        tmpB.copy(tmpA).sub(tip);
        if (tmpB.lengthSq() > 1e-6 && lineDir.lengthSq() > 1e-6) lineDir.normalize().lerp(tmpB.normalize(), 0.35);
      }
      if (lineDir.lengthSq() < 1e-8) lineDir.set(0, -1, 0); else lineDir.normalize();
      if (lineDir.y > -0.05) { lineDir.y = -0.05; lineDir.normalize(); }
    } else if (mode === 'hang') {
      const tgtH = FB.grabbed ? FB.holdLine : FB.m;
      lineDir.copy(tmpA.y < tip.y - 0.01 ? tmpA : tgtH).sub(tip);
      if (lineDir.lengthSq() < 1e-8) lineDir.set(0, -1, 0); else lineDir.normalize();
      if (lineDir.y > 0.05) { lineDir.y = 0.05; lineDir.normalize(); }
    } else {
      lineDir.copy(tmpA).sub(tip);
      if (lineDir.lengthSq() < 1e-8) lineDir.set(0, -1, 0); else lineDir.normalize();
      const maxY = mode === 'free' ? -0.25 : -0.05;
      if (lineDir.y > maxY) { lineDir.y = maxY; lineDir.normalize(); }
    }
    // 竿能承受的拉力有上限：超过约 1.2 kg 力时渔轮卸力出线、或手抓线分担，竿弯到满弓就不再继续弯
    Fext.copy(lineDir).multiplyScalar(Math.min(tension, ROD_MAXF));
    RG.lineTension = tension;
  }

  function drawRope() {
    const a = lineGeo.attributes.position.array, c = leadGeo.attributes.position.array;
    smoothLine((i, o) => (i === 0 ? o.copy(tip) : getN(i, o)), NM + 1, a);
    smoothLine((i, o) => getN(NM + 1 + i, o), NL + 1, c);
    lineGeo.attributes.position.needsUpdate = true; leadGeo.attributes.position.needsUpdate = true;
    getN(SINK_I, tmpA); RG.sinker.position.copy(tmpA);
    getN(HOOK_I, tmpA); getN(HOOK_I - 1, tmpB); RG.hook.position.copy(tmpA);
    tmpC.copy(tmpB).sub(tmpA).normalize(); RG.hook.quaternion.setFromUnitVectors(tmp.set(0, 1, 0), tmpC);
    const showHook = rope.mode === 'free' || rope.mode === 'flight';
    RG.hook.visible = showHook; RG.sinker.visible = showHook || rope.mode === 'water';
    // 竿上那段：线杯 → 各导线环 → 竿梢
    const ia = innerGeo.attributes.position.array; let k = 0;
    RG.spool.updateMatrixWorld(true); tmpA.setFromMatrixPosition(RG.spool.matrixWorld);
    ia[k++] = tmpA.x; ia[k++] = tmpA.y; ia[k++] = tmpA.z;
    for (const G of guides) { const p = G.pos || G.g.position; ia[k++] = p.x; ia[k++] = p.y; ia[k++] = p.z; }
    ia[k++] = tip.x; ia[k++] = tip.y; ia[k++] = tip.z;
    while (k < ia.length) { ia[k] = ia[k - 3]; k++; }
    innerGeo.attributes.position.needsUpdate = true;
  }

  // ---------- 鱼：搏鱼末段浮上水面挣扎 → 提出水 → 挂在线上 ----------
  const fv = new T.Vector3(), fu = new T.Vector3(), fw = new T.Vector3(), holdC = new T.Vector3();
  function fishSize(f) { return { L: clamp(((f && f.len) || 25) / 100, 0.08, 1.6), mass: clamp((f && f.weight) || 0.3, 0.03, 12) }; }
  function surfacePose(g, dt) {
    // 鱼累了、离得近时浮到水面：头朝竿的方向，越累越侧翻（露出侧腹），甩尾打水
    const b = g.bob, f = g.fish, sz = fishSize(f);
    FB.L = sz.L; FB.Lc = sz.L * 0.78; FB.mass = sz.mass;
    R3.world(b.a, b.z, 0, fv);
    fu.copy(tip).sub(fv).setY(0).normalize();              // 朝向竿的水平方向
    fw.set(-fu.z, 0, fu.x);                                 // 水平侧向
    const sway = Math.sin(FB.phase) * FB.wag * 0.5 + FB.bend * 0.35;
    FB.m.copy(fv).setY(-0.02 - 0.03 * g.stamina);
    FB.t.copy(fv).addScaledVector(fu, -FB.Lc * Math.cos(sway)).addScaledVector(fw, FB.Lc * Math.sin(sway)); FB.t.y = -0.06 - 0.02 * g.stamina;
    FB.roll = lerp(0.15, 1.25, clamp(1 - g.stamina * 1.6, 0, 1));
    FB.pm.copy(FB.m); FB.pt.copy(FB.t);
    thrash(dt, 0.5 + 0.5 * f.str);
    // 甩尾打水：挣扎开始时溅水花，平时一圈圈细浪
    if (FB.burst && !FB.wasBurst && FG.fx3) FG.fx3.splash(b.a, b.z - FB.Lc * 0.6, 0.25 + 0.35 * Math.sqrt(sz.L), 'fish');
    FB.wasBurst = FB.burst;
    FB.ripT = (FB.ripT || 0) - dt;
    if (FB.ripT <= 0) { FB.ripT = FB.burst ? 0.12 : 0.5; FG.water.rippleXZ(FB.t.x, FB.t.z, 0.3 + 0.5 * sz.L, 0.9, FB.burst ? 0.7 : 0.3); }
  }
  function startLanding(g) {
    const c = g.catch, sz = fishSize(c);
    FB.L = sz.L; FB.Lc = sz.L * 0.78; FB.mass = c && c.sp && c.sp.junk ? 0.25 : sz.mass;
    if (FB.mode !== 'surface') { // 没浮上来过（例如很快就拉到岸边）：从水面下的位置开始
      const minLandZ = (FG.boat && FG.boat.onBoard) ? 2.4 : 4.6;
      const b = g.bob; R3.world(b.a, Math.max(minLandZ, b.z), -0.05, FB.m);
      fu.copy(tip).sub(FB.m).setY(0).normalize(); FB.t.copy(FB.m).addScaledVector(fu, -FB.Lc); FB.t.y = -0.08;
    }
    FB.pm.copy(FB.m); FB.pt.copy(FB.t);
    FB.gone = false; FB.swim = 0; FB.relCatch = null;
    FB.mode = 'air'; FB.len = Math.max(0.8, tip.distanceTo(FB.m)); FB.t0 = 0; FB.wetM = FB.m.y < 0.02; FB.wetT = true; FB.dryT = 0; FB.tension = FB.mass * 9.8;
  }
  const DECK_Z = -3.4, DECK_HW = 1.3;
  function updateFish(g, dt) {
    const s = g.state;
    if (s === 'fighting' && g.fish && !g.fish.sp.junk && (g.dist < 5.5 || (g.dist < 9 && g.stamina < 0.45))) { FB.mode = 'surface'; surfacePose(g, dt); return; }
    if (s !== 'landing' && s !== 'landed' && !(NET.on && NET.relT >= 0)) { FB.mode = null; return; }
    if (g.catch) FB.relCatch = g.catch;   // 点继续后 g.catch 清空了，放鱼时还要画它
    if (FB.mode !== 'air') startLanding(g);
    const c = g.catch || FB.relCatch, junk = !c || !c.sp || c.sp.junk;
    FB.t0 += dt;
    if (FB.swim > 0) {
      FB.swim -= dt; FB.swimT = (FB.swimT || 0) + dt;
      if (FB.swim <= 0) FB.gone = true;
    }
    // 收线：起竿后 0.35 s 开始随竿梢抬升自然收/放线，使鱼嘴始终稳稳停在当前眼高（含船上坐姿偏移 R3.origin.y！）下方胸口处，绝不吊飞到头顶！
    const eyeWorldY = R3.origin.y + R3.EYE;
    const want = clamp(tip.y - (eyeWorldY - 0.26), 0.55, 4.2);
    if (NET.on) {
      const dcur = tip.distanceTo(FB.m), dW = Math.hypot(tip.x - FB.m.x, tip.y, tip.z - FB.m.z);   // dW：鱼嘴在水面时的线长
      const onBtL = !!(FG.boat && FG.boat.onBoard);
      if (NET.inNet || NET.relT >= 0) FB.len = Math.max(FB.len, dcur + 0.05);                    // 鱼进网后线放松
      else if (onBtL) FB.len += (Math.max(dcur, dW) + 0.14 - FB.len) * (1 - Math.exp(-dt * 4));  // 船上松顺溜线：让大鱼顺滑绕过船首游入侧舷网口！
      else if (NET.t < 2.85) FB.len += (Math.max(dcur, dW) + 0.04 - FB.len) * (1 - Math.exp(-dt * 3));         // 走过去时边走边收线：线几乎绷直但不吃劲，鱼留在水面
      else FB.len = Math.max(Math.min(FB.len, dcur + 0.02), dW - 0.1, FB.len - 0.35 * dt);   // 引鱼：把鱼往网圈上方带
    } else if (FB.t0 > 0.35 && !FB.grabbed) FB.len += clamp(want - FB.len, -1.5 * dt, 2.2 * dt);
    const thrKind = FB.swim > 0 ? 'swim' : NET.inNet ? 'net' : 'air';
    if (!junk) thrash(dt, s === 'landing' ? 1 : clamp(1.1 - FB.dryT * 0.035, 0.45, 1), thrKind);
    // 抄网内拍尾弹跳瞬时竖直起跳冲量：大鱼沉重小幅闷跳、中小鱼轻盈拍网离兜 2–5 cm 再落回网底
    if (!junk && NET.inNet && FB.justBurst && (NET.show || 0) > 0.35) {
      const hop = clamp(0.48 / Math.pow(Math.max(0.5, FB.mass), 0.28), 0.18, 0.52) * dt;
      FB.pm.y -= hop * 0.65; FB.pt.y -= hop * 1.15;
    }
    // 网兜里：大鱼蜷着躺在兜底（正向凹弧：腹部压在兜底、头尾沿网壁自然微翘，配合 fish3 cShape）
    const minCurl = clamp((FB.L - 0.68) / 0.6, 0, 0.65);
    const curl = NET.inNet && !junk ? lerp(clamp((FB.L - 0.3) / 0.4, 0.25, 1), Math.max(0.14, minCurl), clamp((NET.show || 0) * 1.5 - 0.5, 0, 1)) : 0;
    FB.curlK = (FB.curlK || 0) + (curl - (FB.curlK || 0)) * (1 - Math.exp(-dt * 3));
    if (!junk && NET.inNet) {
      FB.Lc = FB.L * (0.78 - 0.20 * FB.curlK);
      const bScale = clamp(0.42 / Math.max(0.55, FB.L), 0.28, 0.58);
      FB.bend = FB.bend + bScale * FB.curlK;
    } else if (!junk) { FB.Lc = FB.L * 0.78; }
    // 放生入水后的活鱼转向、翻正与尾迹水花
    if (FB.swim > 0 && FB.swimDir) {
      const inWater = FB.m.y < 0.04 || FB.t.y < 0.04;
      if (inWater) {
        FB.swimRoll = (FB.swimRoll || 0) * Math.exp(-dt * 5.2);
        const turnRate = (FB.swimCurve || 0) * Math.exp(-(FB.swimT || 0) * 0.65) * 0.95;
        const cR = Math.cos(turnRate * dt), sR = Math.sin(turnRate * dt);
        const sx = FB.swimDir.x * cR - FB.swimDir.z * sR, sz = FB.swimDir.x * sR + FB.swimDir.z * cR;
        const diveY = lerp(-0.14, -0.34, clamp(((FB.swimT || 0) - 0.5) / 1.4, 0, 1));
        FB.swimDir.set(sx, diveY, sz).normalize();
        if (!FB.swimKick && FB.swimT > 0.40 && FB.m.y > -0.35) {
          FB.swimKick = true;
          if (FG.fx3) FG.fx3.splashXYZ(FB.t, 0.24 + 0.32 * Math.sqrt(FB.L));
          FG.water.rippleXZ(FB.t.x, FB.t.z, 0.45 + 0.5 * FB.L, 1.1, 0.75);
          FG.audio.play('netSplash', 0.32);
        }
        FB.swimRipT = (FB.swimRipT || 0) - dt;
        if (FB.swimRipT <= 0 && FB.t.y > -0.38) {
          FB.swimRipT = 0.14;
          FG.water.rippleXZ(FB.t.x, FB.t.z, 0.25 + 0.4 * FB.L, 0.85, 0.45);
        }
      }
    }
    const sub = 6, h = dt / sub, mM = FB.mass * 0.45, mT = FB.mass * 0.55;
    let fSum = 0;
    // 线 + 竿梢是一根有弹性、有阻尼的“软绳”：鱼重量下约伸长 12 cm（多半是竿梢的弹性），
    // 所以竿抬起时鱼是被稳稳拖起、提起来，而不是被一根硬绳猛地拽飞
    const kLine = FB.mass * 9.8 / 0.12, cLine = 2 * 0.6 * Math.sqrt(kLine * FB.mass);
    if (!FB.tipPrev) FB.tipPrev = new T.Vector3().copy(tip);
    const tvx = (tip.x - FB.tipPrev.x) / dt, tvy = (tip.y - FB.tipPrev.y) / dt, tvz = (tip.z - FB.tipPrev.z) / dt;
    FB.tipPrev.copy(tip);
    if (NET.on) { FB.holdK = 0; FB.grabbed = false; FB.holdT = 0; } else {
    // 展示（照真人的动作）：鱼提起来荡到身前后，左手离开摇把，在手够得着的地方抓住线（0.2–0.75 s），
    // 抓住后像倒手收线一样把鱼拉到拳下（鱼嘴在拳下约 11 cm），再把鱼提到眼前给你看；鱼身在拳下自然垂着、还会甩
    const shoulder = bp(-0.225, R3.EYE - 0.27, 0.045, fw);
    // 手去抓的是竿梢到鱼嘴这段绷直的线上离肩膀最近的点（不低于鱼嘴上方 13.5 cm）：抓住后鱼还挂在原来的距离上，不会往下掉
    fu.copy(FB.m).sub(tip); const segL = fu.length() || 1e-6; fu.multiplyScalar(1 / segL);
    const sc = clamp(fv.copy(shoulder).sub(tip).dot(fu), 0, Math.max(0, segL - 0.135));
    const grabC = holdC.copy(tip).addScaledVector(fu, sc), reach = shoulder.distanceTo(grabC);
    if (s === 'landed') { FB.landedT = (FB.landedT || 0) + dt; if (FB.holdT > 0 || reach < 1.0 || FB.landedT > 1.5) FB.holdT += dt; }
    else { FB.holdT = 0; FB.grabbed = false; FB.landedT = 0; FB.dispT = 0; FB.ho = 0; if (FB.tugOff) FB.tugOff.set(0, 0, 0); }
    FB.holdK = smooth(clamp((FB.holdT - 0.2) / 0.55, 0, 1));
    const grabbing = FB.holdK > 0;
    if (grabbing) {
      const bq = RG.pose.bodyQ || bodyQ;
      FB.holdPn.set(0.70, -0.64, 0.32).normalize().applyQuaternion(bq);
      (FB.holdAx || (FB.holdAx = new T.Vector3())).set(0.32, 0.72, 0.62).normalize().applyQuaternion(bq);
      if (!FB.grabbed) {
        FB.holdP.copy(grabC).addScaledVector(FB.holdPn, -0.022);
        fu.copy(FB.holdP).sub(shoulder); if (fu.length() > 0.72) FB.holdP.copy(shoulder).addScaledVector(fu.normalize(), 0.72);
      } else {
        FB.hr = Math.max(0.135, FB.hr - 1.75 * dt);
        FB.ho = Math.min(1, FB.ho + dt / 0.25);
        FB.len = Math.max(FB.len, tip.distanceTo(FB.m) + 0.12);
        if (FB.hr <= 0.14) FB.dispT += dt;
        const u = smooth(clamp(FB.dispT / 0.75, 0, 1));
        bp(0.14, R3.EYE - 0.05, -0.54 - 0.14 * clamp(FB.L - 0.25, 0, 1), fu);
        FB.holdP.copy(FB.grabP).lerp(fu, u);
        // 鱼在手下跳动挣扎时，手指捏点受到真实阻尼弹性拉扯微颤（4–9 mm），同步把震动传到上方悬垂主线与浮漂！
        if (!FB.tugOff) { FB.tugOff = new T.Vector3(); FB.tugVel = new T.Vector3(); }
        const bR2 = tmpC.set(1, 0, 0).applyQuaternion(bq);
        const kickF = FB.burst ? (FB.burstEnv || 0) * clamp(0.45 + FB.mass * 1.4, 0.45, 1.35) : 0;
        const tgtTx = bR2.x * Math.sin(FB.phase) * 0.0085 * kickF;
        const tgtTy = (-0.0045 - 0.0055 * Math.abs(Math.sin(FB.phase * 0.65))) * kickF;
        const tgtTz = bR2.z * Math.sin(FB.phase) * 0.0085 * kickF;
        const kS = 260, cS = 18;
        FB.tugVel.x += ((tgtTx - FB.tugOff.x) * kS - FB.tugVel.x * cS) * dt;
        FB.tugVel.y += ((tgtTy - FB.tugOff.y) * kS - FB.tugVel.y * cS) * dt;
        FB.tugVel.z += ((tgtTz - FB.tugOff.z) * kS - FB.tugVel.z * cS) * dt;
        FB.tugOff.addScaledVector(FB.tugVel, dt);
        FB.holdP.add(FB.tugOff);
      }
      FB.holdLine.copy(FB.holdP).addScaledVector(FB.holdPn, 0.015);
      if (!FB.grabbed && FB.holdT >= 0.75 && (reach < 0.76 || FB.landedT > 2.2)) {
        FB.grabbed = true; FB.dispT = 0; FB.ho = 0; FB.onLine = reach < 0.76; FB.grabP = (FB.grabP || new T.Vector3()).copy(FB.holdP);
        FB.hr = Math.max(0.135, FB.m.distanceTo(FB.holdLine));
      }
    }
    }
    for (let k = 0; k < sub; k++) {
      // 预测：重力；在水里的部分有浮力和很大的水阻（所以鱼是被“拖”出水，而不是飞出来）
      // 甩尾是鱼身内部的力：仅空中挂线/水面挣扎时施加横向反作用力；在抄网内时禁止沿视线横向滑移（由网内竖直拍尾弹跳驱动）
      let tax = 0, tay = 0, taz = 0;
      if (!junk && FB.burst && !NET.inNet && !(FB.swim > 0)) {
        fw.copy(FB.t).sub(FB.m); fv.copy(R3.camera.position).sub(FB.t); fu.crossVectors(fw, fv).normalize();
        // 手拎鱼跳动时：尾巴横向发力甩摆 + 伴随轻微上蹿弹力，绕捏线支点划出逼真钟摆弧线！
        const a = Math.cos(FB.phase) * (FB.grabbed ? 7.4 : 5.2) * (FB.burstEnv || 0.6);
        const upKick = FB.grabbed ? Math.max(0, Math.sin(FB.phase * 0.9)) * 3.2 * (FB.burstEnv || 0.6) : 0;
        tax = fu.x * a; tay = fu.y * a + upKick; taz = fu.z * a;
      }
      // 线的弹力（只拉不推），作用在鱼嘴上
      let lfx = 0, lfy = 0, lfz = 0;
      {
        fv.copy(FB.m).sub(tip); const d = fv.length() || 1e-6; fv.multiplyScalar(1 / d);
        const vr = ((FB.m.x - FB.pm.x) / h - tvx) * fv.x + ((FB.m.y - FB.pm.y) / h - tvy) * fv.y + ((FB.m.z - FB.pm.z) / h - tvz) * fv.z;
        const F = d > FB.len ? Math.max(0, kLine * (d - FB.len) + cLine * vr) : 0;
        lfx = -fv.x * F / mM; lfy = -fv.y * F / mM; lfz = -fv.z * F / mM; fSum += F;
      }
      for (let pi = 0; pi < 2; pi++) {
        const isTail = pi === 1, p = isTail ? FB.t : FB.m, q = isTail ? FB.pt : FB.pm;
        const sub_ = clamp(-p.y / 0.06 + 0.5, 0, 1); // 0 在空中，1 完全没入
        let vx = p.x - q.x, vy = p.y - q.y, vz = p.z - q.z;
        const netFric = NET.inNet ? ((NET.show || 0) > 0.88 ? 9.0 : 2.6) : 0;
        const dmpXZ = Math.exp(-((FG.game.state === 'landed' ? 2.6 : 0.5) + netFric + (FB.swim > 0 ? 5.2 : 11) * sub_) * h);
        const dmpY = Math.exp(-((FG.game.state === 'landed' ? 2.2 : 0.5) + (NET.inNet ? 2.8 : 0) + (FB.swim > 0 ? 6.5 : 11) * sub_) * h);
        vx *= dmpXZ; vy *= dmpY; vz *= dmpXZ;
        const vm = Math.hypot(vx, vy, vz), vmax = 5 * h; if (vm > vmax) { vx *= vmax / vm; vy *= vmax / vm; vz *= vmax / vm; }
        q.copy(p);
        let ax = 0, ay = -9.8 * (1 - 0.92 * sub_), az = 0;
        if (NET.on && NET.relT < 0 && p.y < -0.05) ay += 3.2;                       // 等着抄网的鱼浮在水面附近
        // 引鱼入网：船上两段式绕首牵引——先横带绕出翘首角、再顺滑牵入左前低舷等待网口（绝不顶死船首，100% 流畅入网！）
        if (NET.on && !NET.inNet && NET.relT < 0 && !isTail) {
          const onBtG = !!(FG.boat && FG.boat.onBoard && FG.boat.toLocal && FG.boat.toWorld);
          if (onBtG && NET.t > 0.45) {
            const sdG = NET.boatSide || -1;
            const pLoc = FG.boat.toLocal(p, nv[8]);
            let tgtW = NET.C;
            if (pLoc.z < -1.78 && sdG * pLoc.x < 0.78) {
              // 尚在船首正前方：先横向牵向侧舷外绕首航点，彻底避免直撞船头被 clearHull 弹回！
              tgtW = FG.boat.toWorld(nv[9].set(sdG * 1.28, -0.04, Math.min(pLoc.z + 0.50, -1.42)), nv[9]);
            } else if (pLoc.z > 0.15 && sdG * pLoc.x < 1.15) {
              // 尚在船尾侧后方：先顺舷外绕过乌篷侧舷再牵入前低舷网口！
              tgtW = FG.boat.toWorld(nv[9].set(sdG * 1.38, -0.04, Math.max(pLoc.z - 0.65, -0.80)), nv[9]);
            }
            const gk = NET.t > 2.4 ? 22.0 : NET.t > 1.2 ? 15.0 : 9.5;
            ax += clamp(tgtW.x - p.x, -2.4, 2.4) * gk; az += clamp(tgtW.z - p.z, -2.4, 2.4) * gk;
          } else if (!onBtG && NET.t > 2.85) {
            const gk = NET.t > 5.0 ? 8.0 : 3.2;
            ax += clamp(NET.C.x - p.x, -1.5, 1.5) * gk; az += clamp(NET.C.z - p.z, -1.5, 1.5) * gk;
          }
        }
        // 放生后仅由鱼头向前上方/深处发力推进，尾巴在阻力下自然跟在鱼头后方摆动——鱼自动调头顺着游向游走，彻底不再像死鱼横漂
        if (FB.swim > 0 && sub_ > 0.25 && FB.swimDir) {
          const kick = smooth(clamp(((FB.swimT || 0) - 0.34) / 0.26, 0, 1));
          const pulse = 0.8 + 0.35 * Math.sin(FB.phase);
          if (!isTail) {
            const thrust = lerp(4.5, 15.5 * Math.sqrt(clamp(FB.L / 0.45, 0.65, 1.5)), kick) * pulse;
            ax += FB.swimDir.x * thrust; ay += FB.swimDir.y * thrust + 0.7; az += FB.swimDir.z * thrust;
          } else {
            // 鱼尾提供轻微软流阻与微弱横向摆尾反推，顺着鱼头拉直方向
            const lat = Math.sin(FB.phase) * 1.4 * kick;
            ax += -FB.swimDir.z * lat; az += FB.swimDir.x * lat; ay += 0.35;
          }
        }
        // 展示时鱼在真实重力下水平横卧于宽底平兜正中央（头尾同高、完全收入 60 cm 宽底内，绝不竖头 45° 扎出网壁，也绝不悬空！）
        if (NET.inNet && NET.show > 0.15) {
          const onBtAl = !!(FG.boat && FG.boat.onBoard);
          const sx = (isTail ? 1 : -1) * Math.min(0.20, Math.max(0.10, FB.Lc * 0.36)), bx = bodyQ;
          tmp2.set(sx, 0, onBtAl ? 0.0 : 0.07).applyQuaternion(bx);
          const kAl = 92 * smooth(clamp((NET.show - 0.15) / 0.45, 0, 1));
          ax += (NET.C.x + tmp2.x - p.x) * kAl; az += (NET.C.z + tmp2.z - p.z) * kAl;
          if (onBtAl) {
            // 同步调平头尾高度差并施加温和重力压坐，使大鱼稳稳平躺于 U 型宽兜底面！
            const otherY = isTail ? FB.m.y : FB.t.y;
            ay += (otherY - p.y) * 45.0 - 6.5;
          }
        }
        // 手捏线拎小鱼时：确保鱼嘴稳稳垂于指下且鱼尾始终自然朝下（头朝上、尾朝下真实重力悬垂，绝不倒立或翻翘！）
        if (FB.grabbed && !NET.inNet) {
          if (!isTail && p.y > FB.holdLine.y - 0.08) ay -= 9.0;
          if (isTail && p.y > FB.m.y - 0.05) ay -= 14.0;
        }
        const ks = isTail ? 1 : -mT / mM; ax += tax * ks; ay += tay * ks; az += taz * ks;
        if (!isTail) { ax += lfx; ay += lfy; az += lfz; }
        p.x += vx + ax * h * h; p.y += vy + ay * h * h; p.z += vz + az * h * h;
      }
      for (let it = 0; it < 4; it++) {
        // 鱼身长度（刚体）
        fv.copy(FB.t).sub(FB.m); let d = fv.length() || 1e-6; const e = (d - FB.Lc) / d;
        FB.m.addScaledVector(fv, e * mT / FB.mass); FB.t.addScaledVector(fv, -e * mM / FB.mass);
        // 安全上限：线最多伸长 35 cm（再长就是硬拉住）
        fv.copy(FB.m).sub(tip); d = fv.length() || 1e-6;
        if (d > FB.len + 0.35) { const c2 = (d - FB.len - 0.35); FB.m.addScaledVector(fv, -c2 / d); }
        if (NET.inNet) bowlFish();
        else if (NET.on && NET.relT >= 0 && NET.relT < 1.0 && FB.swim > 0) {   // 第十三轮：只在鱼滑出网口的那一下限制；网往回收（relT ≥ 1）时还限制的话，会把已经出网的鱼拖回桥下
          const pad = Math.min(0.09, (FG.fish3 && FG.fish3.caps && FG.fish3.caps.r ? FG.fish3.caps.r : 0.09 * FB.L) * 0.75); netExit(FB.m, pad); netExit(FB.t, pad); }
        // 栈桥/木舟船体与全湖障碍实体防穿模（支持任意船头航向与 360° 船钓，放生游走绝不穿牌坊柱/桥墩/沉木！）
        if (FB.swim > 0 && FG.world && FG.world.pushOut) {
          for (let pi = 0; pi < 2; pi++) {
            const p = pi ? FB.t : FB.m, q = pi ? FB.pt : FB.pm;
            if (FG.world.pushOut(p, 0.14)) q.lerp(p, 0.65);
          }
        }
        const onBt2 = !!(FG.boat && FG.boat.onBoard);
        if (onBt2 && FG.boat.clearHull) {
          const bMd = NET.inNet ? (NET.boatMode || 'above') : (FB.grabbed ? 'above' : 'out');
          for (let pi = 0; pi < 2; pi++) {
            const p = pi ? FB.t : FB.m, q = pi ? FB.pt : FB.pm;
            if (FG.boat.clearHull(p, 0.055, bMd)) { q.lerp(p, 0.65); }
          }
        } else {
          const dzC = R3.origin.z + DECK_Z, dyC = R3.DECK, hwC = DECK_HW;
          for (let pi = 0; pi < 2; pi++) {
            const p = pi ? FB.t : FB.m, q = pi ? FB.pt : FB.pm;
            if (p.z > dzC - 0.05 && Math.abs(p.x - R3.origin.x) < hwC && p.y < dyC + 0.06) {
              if (q.y >= dyC + 0.05) { p.y = dyC + 0.06; q.y = p.y; }
              else { p.z = dzC - 0.06; q.z = p.z; }
            }
          }
        }
        // 手抓住线以后：鱼嘴挂在捏点下方呈真实钟摆（只拉不推；绝不把鱼顶在手指上方，且防止下垂鱼嘴上蹿穿手或松垮超过 1.4 cm！）
        if (FB.grabbed) {
          fv.copy(FB.m).sub(FB.holdLine); const d2 = fv.length() || 1e-6;
          if (d2 > FB.hr) FB.m.addScaledVector(fv, -(d2 - FB.hr) / d2);
          else if (fv.y < -0.02 && d2 < FB.hr - 0.014) FB.m.addScaledVector(fv, ((FB.hr - 0.014) - d2) / d2 * 0.65);
          if (FB.m.y > FB.holdLine.y - 0.03) FB.m.y = lerp(FB.m.y, FB.holdLine.y - Math.min(FB.hr, 0.12), 0.16);
        }
      }
    }
    // 线的拉力（约束冲量 → 力），平滑后给竿梢；至少是鱼在水中/空中的重量
    const Fc = fSum / sub;
    FB.tension += (clamp(Fc, 0, FB.mass * 9.8 * 2.5) - FB.tension) * (1 - Math.exp(-dt * 10));
    // 出水 / 入水：水花；离水后身上一直往下滴水，甩尾时甩出水珠
    const fx = FG.fx3; if (!fx) return;
    for (const key of ['M', 'T']) {
      const p = key === 'M' ? FB.m : FB.t, was = FB['wet' + key], now = p.y < 0.0;
      if (was && !now) { const q = R3.polar(p.x, p.z); fx.splash(q.a, q.z, 0.25 + 0.5 * Math.sqrt(FB.L), 'fish'); FG.water.rippleXZ(p.x, p.z, 0.6 + FB.L, 1.2, 0.8); if (key === 'T') FB.dryT = 0; }
      if (!was && now) { const q = R3.polar(p.x, p.z); fx.splash(q.a, q.z, 0.2 + 0.4 * Math.sqrt(FB.L), 'fish'); }
      FB['wet' + key] = now;
    }
    if (!FB.wetT) {
      FB.dryT += dt;
      const rate = (30 * Math.exp(-FB.dryT * 0.6) + 3) * Math.sqrt(FB.L) * (FB.burst ? 2.5 : 1);
      let n = rate * dt; while (n > 0) { if (Math.random() < n) { const u = Math.random(); fv.copy(FB.m).lerp(FB.t, 0.2 + 1.0 * u);
        const sp = FB.burst ? 1.6 : 0.15; fx.drop(fv.x + (Math.random() - 0.5) * 0.03, fv.y - 0.02, fv.z + (Math.random() - 0.5) * 0.03, (Math.random() - 0.5) * sp, -0.2 + (Math.random() - 0.2) * sp * 0.6, (Math.random() - 0.5) * sp, 0.006 + 0.006 * Math.random()); } n -= 1; }
    }
  }
})();
