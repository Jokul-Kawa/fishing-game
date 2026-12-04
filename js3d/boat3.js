// 传统手工木舟与自由划船/巡航系统：
// - 工艺级木舟：7 层阶梯搭接厚壁船壳（Clinker）、高精 PBR 木纹/法线/粗糙度贴图、吃水湿润/藻苔/雨雪着色器、
//   11 道弯肋骨 + 龙骨微湿反光舱底 + 7 条真留缝防滑格栅底部甲板 + 11 块拼缝船头甲板与前舱盖 + 立体盘绳/铸铜羊角/竹鱼篓/木水瓢/铁艺船头提灯、
//   随桨偏航实时联动的铸铜活桨叉 + 缝线皮革护套/挡环 + 连续放样勺面加强筋铜包边木桨叶。
// - 自由操控 + 航图自动巡航双模式：WASD/方向键/手机虚拟摇杆自由手划、左右单桨差速转向、随时停桨朝任意方向钓鱼、
//   基于 land3.lakeSd 的岸线/孤岛柔和防搁浅滑移、探索航迹记录、实时尾迹缓冲导出给 water3.js。
(function () {
  const T = THREE, FG = window.FG, R3 = FG.r3, env = FG.env, clamp = FG.clamp, lerp = FG.lerp, smooth = FG.smooth;

  // 六大特色生态湖区钓点（闭环大湖：老栈桥 ↔ 十里荷湾 ↔ [古石拱桥] ↔ 赤壁飞瀑 ↔ 雪峰镜湖 ↔ 沉木幽谷 ↔ 雾松孤屿 ↔ 老栈桥）
  const SPOTS = [
    {
      id: 'pier', name: '静水老栈桥', icon: '🪵',
      sub: '青苔老栈与暖黄油灯，避风幽湾适合悠然开竿',
      tag: '鲫鱼 / 白条 / 鲤鱼 · 全鱼种均衡',
      x: 0, z: 0, yaw: 0, onBoat: false, radius: 75,
      eco: 'shore', distLabel: '南湾起点',
      bonus: { crucian: 1.5, bleak: 1.5, carp: 1.3 },
      sizeBoost: 0,
    },
    {
      id: 'lotus_cove', name: '十里荷湾', icon: '🪷',
      sub: '西南清浅莲塘与芦苇迷宫，暗藏草丛伏击猎手',
      subBySeason: {
        spring: '西南清浅莲塘 · 春日新荷初露、嫩苇抽芽，草丛暗藏伏击猎手',
        summer: '西南清浅莲塘 · 盛夏粉荷映水、田田莲叶间暗藏伏击猎手',
        autumn: '西南清浅莲塘 · 秋水残荷结蓬、芦花摇曳，大物潜伏觅食',
        winter: '西南清浅莲塘 · 冬日枯荷听雪、静水幽深，耐寒底层鱼栖息',
      },
      tag: '黑鱼 / 草鱼 / 鲫鱼 / 鲶鱼 ↑↑',
      x: -235, z: -140, yaw: 0.35, onBoat: true, radius: 135,
      eco: 'lotus', distLabel: '西南浅湾',
      bonus: { snakehead: 3.0, grass: 2.4, crucian: 2.2, catfish: 2.0, bass: 1.7, carp: 1.4, trout: 0.15, pike: 0.15 },
      sizeBoost: 0.08,
    },
    {
      id: 'red_cliff', name: '赤壁飞瀑', icon: '🏞️',
      sub: '穿古石拱桥直抵西北绝壁，四十米白练飞瀑砸落活水深潭',
      tag: '虹鳟 / 翘嘴 / 鳜鱼 / 加州鲈 ↑↑',
      x: -275, z: -435, yaw: 0.65, onBoat: true, radius: 130,
      eco: 'cliff', distLabel: '西北峡湾',
      bonus: { trout: 3.4, culter: 2.8, mandarin: 2.4, bass: 2.3, snakehead: 0.25, crucian: 0.35 },
      sizeBoost: 0.15,
    },
    {
      id: 'snow_center', name: '雪峰镜湖', icon: '🏔️',
      sub: '全湖最深冰川镜渊，360° 雪山群峰倒影下潜伏巨型鱼王',
      tag: '巨型青鱼 / 狗鱼 / 鳙鱼 / 鲢鱼 ↑↑',
      x: 5, z: -520, yaw: 0.0, onBoat: true, radius: 170,
      eco: 'deep', distLabel: '北湖深渊',
      bonus: { blackcarp: 3.4, pike: 3.2, bighead: 2.8, silver: 2.6, culter: 1.6, bleak: 0.2, crucian: 0.2 },
      sizeBoost: 0.26,
    },
    {
      id: 'sunken_woods', name: '沉木幽谷', icon: '🍂',
      sub: '东南迷雾古枯林与渔家水车，半淹老树根间蛰伏底层巨鲶',
      tag: '鲶鱼 / 黑鱼 / 鳜鱼 / 大鲤鱼 ↑↑',
      x: 280, z: -355, yaw: -0.75, onBoat: true, radius: 145,
      eco: 'woods', distLabel: '东南幽湾',
      bonus: { catfish: 3.2, snakehead: 2.5, mandarin: 2.4, carp: 2.2, blackcarp: 1.9, grass: 1.8, bleak: 0.25 },
      sizeBoost: 0.19,
    },
    {
      id: 'mist_isle', name: '雾松孤屿', icon: '⛩️',
      sub: '环岛花岗松屿与朱漆水上古牌坊，薄雾缭绕的灵气稀客秘境',
      tag: '金鲤 / 鳜鱼 / 虹鳟 / 翘嘴 ↑↑',
      x: 108, z: -182, yaw: -0.58, onBoat: true, radius: 120,
      eco: 'isle', distLabel: '湖心环岛',
      bonus: { koi: 3.6, mandarin: 2.5, trout: 2.2, culter: 2.2, carp: 1.7, bass: 1.5 },
      sizeBoost: 0.16,
    },
  ];

  // 栈桥左侧停泊位（站桥向左可见木舟轻晃，缆绳连桥桩）
  const MOOR = { x: -2.72, z: -2.55, yaw: 0.08 };
  const BOAT_EYE_OFF = -1.04; // 坐于木舟中板真实眼高 1.16 m（平视湖景、下方视野完整纳入双手握双桨、船头甲板与舱底格栅）
  const SEAT_Z = 0.24;        // 玩家坐姿世界锚点在船局部的 z 坐标（正坐于主划手坐板中心）

  // 实时尾迹环缓冲（传给 water3.js 渲染连续 V 形凯尔文波浪 + 泡沫航迹 + 桨叶入水涡旋）
  const WAKE_MAX = 16;
  const wakePts = [];
  for (let i = 0; i < WAKE_MAX; i++) wakePts.push(new T.Vector4(0, 0, -999, 0));
  const OAR_MAX = 8;
  const oarEddies = [];
  for (let i = 0; i < OAR_MAX; i++) oarEddies.push(new T.Vector4(0, 0, -999, 0));

  const B = (FG.boat = {
    SPOTS,
    spotId: 'pier',
    nearSpotId: 'pier',
    onBoard: false,
    freeRow: false,     // true = 自由划船漫游模式（随时按 E 切回停舟钓鱼）
    traveling: false,   // true = 自动巡航或登/离舟过渡中
    phase: 'idle',      // idle | boarding | rowing | free | disembarking
    stowing: 0,         // 0 持竿钓鱼 → 1 钓竿稳放右舷托架、双手握桨
    deckY: 0.39,
    eyeOffY: 0,
    boatYaw: 0,
    camPitch: 0, camRoll: 0,
    boosting: false,
    speed: 0,
    // 自由手划输入状态（由 game.js 键盘/手机摇杆实时驱动）
    ctrl: { fwd: 0, turn: 0, boost: false },
    // 暴露给 water3.js 的船体、尾迹与桨叶涡旋数据
    wake: {
      pts: wakePts, count: 0,
      eddies: oarEddies, eddyCount: 0,
      boatPos: new T.Vector3(MOOR.x, 0, MOOR.z), boatFwd: new T.Vector2(0, -1),
      speed: 0, yaw: MOOR.yaw,
    },
    // 已探索区域与航迹（供航图绘制）
    discovered: { pier: true },
    trail: [],
    // 导出给 hands3.js 的精确世界坐标握桨矩阵（从左右木桨实时 matrixWorld 采样）
    oarPose: {
      on: 0,
      radius: 0.0155,
      L: { P: new T.Vector3(), ax: new T.Vector3(1, 0, 0), pn: new T.Vector3(0, -0.8, -0.6), up: new T.Vector3(0, 1, 0), mat: new T.Matrix4() },
      R: { P: new T.Vector3(), ax: new T.Vector3(-1, 0, 0), pn: new T.Vector3(0, -0.8, -0.6), up: new T.Vector3(0, 1, 0), mat: new T.Matrix4() },
    },
    rodRack: { pos: new T.Vector3(), dir: new T.Vector3(0, 0, -1), up: new T.Vector3(0, 1, 0), side: new T.Vector3(1, 0, 0) },
  });

  B.byId = (id) => SPOTS.find((s) => s.id === id) || SPOTS[0];
  B.spot = () => B.byId(B.spotId);
  B.worldPos = (out) => (out || new T.Vector3()).copy(V.pos);
  B.canDockPier = () => B.onBoard && !B.traveling && Math.hypot(V.pos.x - MOOR.x, V.pos.z - MOOR.z) < 22;

  // 连续生态区查询：按当前木舟世界坐标平滑融合各大钓点权重（全湖任何地方停桨都有符合地理环境的生态鱼群！）
  B.ecoAt = function (x, z) {
    if (x == null) { x = R3.origin.x; z = R3.origin.z; }
    let best = SPOTS[0], bestD = Infinity, wSum = 0;
    const weights = [];
    for (const s of SPOTS) {
      const d = Math.hypot(x - s.x, z - s.z);
      if (d < bestD) { bestD = d; best = s; }
      const w = Math.exp(-(d * d) / (s.radius * s.radius * 1.15));
      weights.push({ s, w, d });
      wSum += w;
    }
    return { nearest: best, dist: bestD, weights, wSum: wSum || 1 };
  };
  B.spotBonus = function (spId) {
    if (!B.onBoard) return (SPOTS[0].bonus && SPOTS[0].bonus[spId]) || 1;
    const eco = B.ecoAt(R3.origin.x, R3.origin.z);
    let acc = 0, wTot = 0;
    for (const it of eco.weights) {
      if (it.w < 0.02) continue;
      const b = (it.s.bonus && it.s.bonus[spId]) || 1;
      acc += b * it.w; wTot += it.w;
    }
    // 远离任何地标的开阔水域按水深给大鱼温和倾斜
    const base = wTot > 0.05 ? acc / wTot : 1;
    const dep = FG.land && FG.land.depth ? FG.land.depth(R3.origin.x, R3.origin.z) : 3;
    const deepF = smooth(clamp((dep - 4.2) / 3.8, 0, 1));
    if ((spId === 'blackcarp' || spId === 'pike' || spId === 'bighead' || spId === 'silver') && deepF > 0.1) return base * (1 + 0.35 * deepF);
    return base;
  };
  B.sizeBonus = function () {
    if (!B.onBoard) return 0;
    const eco = B.ecoAt(R3.origin.x, R3.origin.z);
    let acc = 0, wTot = 0;
    for (const it of eco.weights) { if (it.w > 0.02) { acc += (it.s.sizeBoost || 0) * it.w; wTot += it.w; } }
    const dep = FG.land && FG.land.depth ? FG.land.depth(R3.origin.x, R3.origin.z) : 3;
    const depBoost = clamp((dep - 2.5) / 6, 0, 1) * 0.14;
    return Math.max(wTot > 0.05 ? acc / wTot : 0, depBoost);
  };

  // ---------- 1. 高精程序 PBR 木材贴图（Diffuse + Normal + Roughness）与吃水湿润/雨雪着色器 ----------
  const boatU = { uWet: { value: 0 }, uSnow: { value: 0 }, uOarWetL: { value: 0 }, uOarWetR: { value: 0 } };

  function makeWoodPBR(opt) {
    const W = 512, H = 512;
    const cvC = document.createElement('canvas'); cvC.width = W; cvC.height = H;
    const cvH = document.createElement('canvas'); cvH.width = W; cvH.height = H;
    const cvR = document.createElement('canvas'); cvR.width = W; cvR.height = H;
    const gC = cvC.getContext('2d'), gH = cvH.getContext('2d'), gR = cvR.getContext('2d');
    const rnd = FG.rng(opt.seed || 77);
    const planks = opt.planks || 6, ph = H / planks;

    // 高度场像素与色彩底板
    gC.fillStyle = opt.base || '#6d4b2f'; gC.fillRect(0, 0, W, H);
    gH.fillStyle = '#909090'; gH.fillRect(0, 0, W, H);
    const baseR = Math.round(clamp(opt.rough || 0.72, 0.2, 0.98) * 255);
    gR.fillStyle = `rgb(${baseR},${baseR},${baseR})`; gR.fillRect(0, 0, W, H);

    // 逐块木板色差、顺直木纹纤维、暗色年轮与木节
    for (let p = 0; p < planks; p++) {
      const y0 = p * ph;
      const shade = (rnd() - 0.5) * 26;
      gC.fillStyle = shade > 0 ? `rgba(255,232,195,${shade / 255})` : `rgba(18,10,4,${-shade / 255})`;
      gC.fillRect(0, y0, W, ph);
      const rOff = Math.round(clamp(baseR + (rnd() - 0.5) * 28, 90, 245));
      gR.fillStyle = `rgb(${rOff},${rOff},${rOff})`; gR.fillRect(0, y0, W, ph);

      // 细密纵向纤维条纹
      const fibers = opt.fibers || 46;
      for (let i = 0; i < fibers; i++) {
        const yy = y0 + rnd() * ph;
        const dark = rnd() < 0.65;
        gC.strokeStyle = dark ? `rgba(22,12,5,${0.06 + rnd() * 0.14})` : `rgba(215,175,125,${0.04 + rnd() * 0.08})`;
        gC.lineWidth = 0.7 + rnd() * 2.1;
        const amp = (rnd() - 0.5) * 5.5;
        gC.beginPath(); gC.moveTo(0, yy);
        gC.bezierCurveTo(W * 0.33, yy + amp, W * 0.66, yy - amp * 0.7, W, yy + (rnd() - 0.5) * 2.5);
        gC.stroke();

        // 同步写进高度图生成真实木纹凹凸法线
        const hv = dark ? 115 + ((rnd() * 18) | 0) : 155 + ((rnd() * 20) | 0);
        gH.strokeStyle = `rgb(${hv},${hv},${hv})`;
        gH.lineWidth = gC.lineWidth;
        gH.beginPath(); gH.moveTo(0, yy);
        gH.bezierCurveTo(W * 0.33, yy + amp, W * 0.66, yy - amp * 0.7, W, yy);
        gH.stroke();
      }

      // 木节（每 2 块板随机点缀 1 个自然椭圆暗节）
      if (opt.knots && rnd() < 0.6) {
        const kx = 48 + rnd() * (W - 96), ky = y0 + ph * (0.25 + rnd() * 0.5);
        const kr = 4 + rnd() * 6;
        const gr = gC.createRadialGradient(kx, ky, 0.5, kx, ky, kr * 2.4);
        gr.addColorStop(0, 'rgba(24,12,5,0.72)'); gr.addColorStop(0.55, 'rgba(42,24,12,0.34)'); gr.addColorStop(1, 'rgba(42,24,12,0)');
        gC.save(); gC.translate(kx, ky); gC.scale(2.2, 0.75); gC.fillStyle = gr;
        gC.beginPath(); gC.arc(0, 0, kr * 2.4, 0, 7); gC.fill(); gC.restore();
      }

      // 拼缝凹槽（克制古朴麻灰暗缝：去掉亮白高光倒角与游艇铜铆钉，彻底杜绝夜间提灯斜照下木缝泛白像漏光！）
      if (planks > 1) {
        gC.fillStyle = 'rgba(14,8,4,0.48)'; gC.fillRect(0, y0, W, 2.2);
        gH.fillStyle = '#5a5a5a'; gH.fillRect(0, y0, W, 2.2);
        gR.fillStyle = '#ececec'; gR.fillRect(0, y0, W, 3.0);
      }
    }

    // 高度图转切线空间法线图
    const hImg = gH.getImageData(0, 0, W, H).data;
    const cvN = document.createElement('canvas'); cvN.width = W; cvN.height = H;
    const gN = cvN.getContext('2d'), nImg = gN.createImageData(W, H), nd = nImg.data;
    const str = opt.bump || 2.4;
    const hAt = (x, y) => hImg[(((y + H) % H) * W + ((x + W) % W)) * 4] / 255;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const dx = (hAt(x + 1, y) - hAt(x - 1, y)) * str;
        const dy = (hAt(x, y + 1) - hAt(x, y - 1)) * str;
        const nz = 1, l = Math.hypot(dx, dy, nz);
        const k = (y * W + x) * 4;
        nd[k] = Math.round((-dx / l * 0.5 + 0.5) * 255);
        nd[k + 1] = Math.round((dy / l * 0.5 + 0.5) * 255);
        nd[k + 2] = Math.round((nz / l * 0.5 + 0.5) * 255);
        nd[k + 3] = 255;
      }
    }
    gN.putImageData(nImg, 0, 0);

    const aniso = Math.min(R3.isMobile ? 2 : 6, R3.renderer.capabilities.getMaxAnisotropy());
    const mk = (cv, srgb) => {
      const t = new T.CanvasTexture(cv);
      t.wrapS = t.wrapT = T.RepeatWrapping;
      t.colorSpace = srgb ? T.SRGBColorSpace : T.NoColorSpace;
      t.anisotropy = aniso;
      return t;
    };
    return { map: mk(cvC, true), normalMap: mk(cvN, false), roughnessMap: mk(cvR, false) };
  }

  // 给船木材质挂吃水湿润变暗、藻苔水线（仅外壁 hull）、舱底阴暗层次、雨湿反光与冬季薄雪
  function patchBoatMat(mat, opt) {
    const o = opt || {};
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, boatU);
      sh.vertexShader = 'varying vec3 vBpW, vBpL, vBnW;\n' + sh.vertexShader
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n vBpW = (modelMatrix * vec4(transformed, 1.)).xyz; vBpL = transformed; vBnW = normalize(mat3(modelMatrix) * objectNormal);');
      sh.fragmentShader = 'uniform float uWet, uSnow, uOarWetL, uOarWetR; varying vec3 vBpW, vBpL, vBnW;\n' + sh.fragmentShader
        .replace('#include <map_fragment>', `#include <map_fragment>
          // 仅船壳外壁与桨叶走吃水线水湿；船舱内底甲板/坐板保持干爽实木质感（仅随降雨变湿）
          float wLine = ${o.hull ? 'smoothstep(0.22, -0.02, vBpW.y)' : '0.'};
          float algae = ${o.hull ? 'smoothstep(0.14, 0.01, vBpW.y) * smoothstep(-0.15, 0.02, vBpW.y)' : '0.'};
          ${o.oarSide ? `float oarWet = smoothstep(${o.oarSide > 0 ? '0.95, 1.55' : '-0.95, -1.55'}, vBpL.x) * max(smoothstep(0.15, -0.02, vBpW.y), ${o.oarSide > 0 ? 'uOarWetR' : 'uOarWetL'});` : 'float oarWet = 0.;'}
          float effW = max(max(uWet * 0.78, wLine * 0.88), oarWet * 0.90);
          float snowB = uSnow * smoothstep(0.62, 0.92, vBnW.y) * (1. - wLine) * ${o.noSnow ? '0.' : '0.85'};
          ${o.bilgeAO ? 'float bAO = mix(0.76, 1.0, smoothstep(-0.08, 0.36, vBpL.y)); diffuseColor.rgb *= bAO;' : ''}
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.66, 0.82, 0.56), algae * 0.42);
          diffuseColor.rgb *= 1. - 0.40 * effW;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.90, 0.93, 0.97), snowB);`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          roughnessFactor = mix(roughnessFactor, 0.20, effW * 0.80 * (1. - snowB));`);
    };
    mat.customProgramCacheKey = () => 'boat2_' + (o.hull ? 'h' : o.bilgeAO ? 'b' : o.oarSide ? ('o' + o.oarSide) : 'd');
    return mat;
  }

  function haloTex() {
    const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
    const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,224,148,1)'); gr.addColorStop(0.28, 'rgba(255,172,82,0.48)'); gr.addColorStop(1, 'rgba(255,140,50,0)');
    x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
    const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; return t;
  }

  // ---------- 2. 传统手工搭接木舟几何与精密内饰 ----------
  let boatGroup, oarL, oarR, oarLockL, oarLockR, oarGripL, oarGripR, oarTipL, oarTipR, oarShaftL, oarShaftR;
  let moorLine, moorGeo, lanSwingGrp, bowFlame, bowFlameCore, bowGlass, bowLight, bowHalo;
  const rackAnchor = new T.Object3D();

  // 正宗中国古典宋明/绍兴「轻舟八尺、低篷三扇」柳叶新月乌篷船剖面：u ∈ [0 船尾 +2.04, 1 船首 -2.44]；总长 4.48 m，中腹秀雅宽 1.36 m，
  // 吃水极浅、中帮低矮（0.38 m）而船首尾呈优美新月形轻盈高翘（首 0.68 m、尾 0.55 m），彻底摆脱高墙方盒与西式游艇比例！
  function hullSection(u) {
    const z = lerp(2.04, -2.44, u);
    const bowTaper = lerp(1.0, 0.28, Math.pow(clamp((u - 0.42) / 0.58, 0, 1), 1.48));
    const sternTaper = lerp(0.54, 1.0, smooth(clamp(u / 0.36, 0, 1)));
    const beam = 0.68 * bowTaper * sternTaper;
    const sheer = 0.38 + 0.30 * Math.pow(Math.max(0, u - 0.44) / 0.56, 1.85) + 0.17 * Math.pow(Math.max(0, 0.36 - u) / 0.36, 1.72);
    const keel = -0.14 + 0.42 * Math.pow(Math.max(0, u - 0.55) / 0.45, 1.95) + 0.20 * Math.pow(Math.max(0, 0.32 - u) / 0.32, 1.80);
    return { z, beam: Math.max(0.18, beam), sheer, keel };
  }

  // 根据局部 z 反算 u 与剖面（平底折角斜帮：精确匹配 4.48 m 柳叶新月船壳！）
  const sectionAtZ = (z) => hullSection(clamp((2.04 - z) / 4.48, 0, 1));
  const halfWidthAt = (z, y) => {
    const s = sectionAtZ(z);
    const yf = clamp((y - (s.keel + 0.029)) / Math.max(0.05, (s.sheer - 0.003) - (s.keel + 0.029)), 0, 1);
    const k = clamp((yf - 0.06) / 0.94, 0, 1);
    const xf = yf <= 0.06 ? Math.sqrt(yf / 0.06) * 0.68 : lerp(0.68, 1.0, Math.pow(Math.pow(k, 1 / 1.08), 0.85));
    return Math.max(0.14, s.beam * xf);
  };

  // 构建 100% 闭合无缝江南平底平帮乌篷船壳（平滑连续外壁 + 厚壁内壳 + 顶沿实体封口，彻底根治阶梯缝隙夜间漏光！）
  function buildClinkerHullGeo() {
    const NU = 34, NV = 14;
    const pos = [], uv = [], idx = [];
    // 传统江南平底斜帮剖面点：j ∈ [0..NV] 对应左舷顶 → 左底折角 → 船底中 → 右底折角 → 右舷顶
    const secPt = (s, v, thick) => {
      const av = Math.abs(v), sg = Math.sign(v);
      let xf, yf;
      if (av <= 0.34) {
        // 平缓船底（平底吃水浅，江南水乡乌篷特征）
        const k = av / 0.34;
        xf = k * 0.68;
        yf = k * k * 0.06;
      } else {
        // 微微外张的圆润斜帮木板
        const k = (av - 0.34) / 0.66;
        xf = lerp(0.68, 1.0, Math.pow(k, 0.85));
        yf = lerp(0.06, 1.0, Math.pow(k, 1.08));
      }
      const x = sg * Math.max(0, s.beam * xf - thick * (0.25 + 0.75 * av));
      const y = lerp(s.keel + thick * 0.85, s.sheer - thick * 0.08, yf);
      return [x, y];
    };

    // 1) 光滑连续平帮外壁（零搭接开缝、零漏光！）
    const outBase = pos.length / 3;
    for (let i = 0; i <= NU; i++) {
      const u = i / NU, s = hullSection(u);
      for (let j = 0; j <= NV; j++) {
        const v = (j / NV) * 2 - 1;
        const [x, y] = secPt(s, v, 0);
        pos.push(x, y, s.z);
        uv.push(u * 2.6, (j / NV) * 2.2);
      }
    }
    const stride = NV + 1;
    for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) {
      const a = outBase + i * stride + j, b = a + 1, c = a + stride, d = c + 1;
      idx.push(a, b, c, b, d, c); // 外法线朝外/朝下
    }

    // 2) 厚壁光滑内壳（内缩 3.4 cm，无任何缝隙裂纹！）
    const inBase = pos.length / 3;
    for (let i = 0; i <= NU; i++) {
      const u = i / NU, s = hullSection(u);
      for (let j = 0; j <= NV; j++) {
        const v = (j / NV) * 2 - 1;
        const [x, y] = secPt(s, v, 0.034);
        pos.push(x, y, s.z);
        uv.push(u * 2.4, (j / NV) * 1.8);
      }
    }
    for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) {
      const a = inBase + i * stride + j, b = a + 1, c = a + stride, d = c + 1;
      idx.push(a, c, b, b, c, d); // 内法线朝舱内/朝上
    }

    // 3) 船舷顶沿实体封口条（把外壁与内壁顶缘 100% 闭合焊接，杜绝任何角度缝隙透光！）
    for (const sideIdx of [0, NV]) {
      const capBase = pos.length / 3;
      const v = sideIdx === 0 ? -1 : 1;
      for (let i = 0; i <= NU; i++) {
        const u = i / NU, s = hullSection(u);
        const [xo, yo] = secPt(s, v, 0);
        const [xi, yi] = secPt(s, v, 0.034);
        pos.push(xo, yo, s.z, xi, yi, s.z);
        uv.push(u * 2.5, 0, u * 2.5, 0.15);
      }
      for (let i = 0; i < NU; i++) {
        const a = capBase + i * 2, b = a + 1, c = a + 2, d = a + 3;
        if (sideIdx === 0) idx.push(a, b, c, b, d, c);
        else idx.push(a, c, b, b, c, d);
      }
    }

    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }

  // 船首/船尾实体封头板（严格贴合方头 u=1 与平尾 u=0 剖面，100% 密闭不透光！）
  function buildEndTransomGeo(uEnd) {
    const s = hullSection(uEnd), sh = new T.Shape();
    const N = 14;
    for (let j = 0; j <= N; j++) {
      const v = (j / N) * 2 - 1, av = Math.abs(v), sg = Math.sign(v);
      let xf, yf;
      if (av <= 0.34) { const k = av / 0.34; xf = k * 0.68; yf = k * k * 0.06; }
      else { const k = (av - 0.34) / 0.66; xf = lerp(0.68, 1.0, Math.pow(k, 0.85)); yf = lerp(0.06, 1.0, Math.pow(k, 1.08)); }
      const x = sg * s.beam * xf, y = lerp(s.keel, s.sheer, yf);
      if (j === 0) sh.moveTo(x, y); else sh.lineTo(x, y);
    }
    sh.closePath();
    const g = new T.ExtrudeGeometry(sh, { depth: 0.044, bevelEnabled: false });
    g.translate(0, 0, s.z - (uEnd > 0.5 ? 0.012 : 0.032));
    return g;
  }

  // 江南传统手刨老桐油木桨（主桨杆止于 -0.39 m 绝不淹没握柄！粗糙麻绳缠柄直径精准 31.6 mm 与 hands3 毫米级贴合！）
  function buildOar(woodM, leatherM, trimM, ironM, ropeM, side) {
    const g = new T.Group();
    const s = side;

    // 1) 主木桨杆（仅从 -0.325 m 延伸至桨叶颈部 +0.995 m，不覆盖握柄段！）
    const shaftLen = 1.32;
    const shaftGeo = new T.CylinderGeometry(0.0168, 0.0185, shaftLen, 14).rotateZ(Math.PI / 2);
    const shaft = new T.Mesh(shaftGeo, woodM);
    shaft.position.x = s * 0.335;
    shaft.castShadow = true; shaft.receiveShadow = true;
    g.add(shaft);

    // 2) 素朴粗麻缠绕防滑握柄（半径 15.8 mm，-0.328..-0.552 m 完整外露 + 深木圆头挡球；握距 ±0.195 m 与双肩等宽，自然平腕不内挤！）
    const gripWrap = new T.Mesh(new T.CylinderGeometry(0.0156, 0.0160, 0.225, 14).rotateZ(Math.PI / 2), ropeM);
    gripWrap.position.x = -s * 0.440;
    gripWrap.castShadow = true; gripWrap.receiveShadow = true;
    g.add(gripWrap);
    const pommel = new T.Mesh(new T.SphereGeometry(0.0185, 12, 10).scale(0.85, 1, 1), trimM);
    pommel.position.x = -s * 0.564; g.add(pommel);
    const gripNeck = new T.Mesh(new T.TorusGeometry(0.0172, 0.0042, 7, 14).rotateY(Math.PI / 2), leatherM);
    gripNeck.position.x = -s * 0.326; g.add(gripNeck);

    // 3) 桨栓耐磨粗皮护套 + 防滑皮挡环 + 锻铁紧固箍（去亮金黄铜，回归传统朴拙！）
    const leather = new T.Mesh(new T.CylinderGeometry(0.022, 0.022, 0.16, 14).rotateZ(Math.PI / 2), leatherM);
    leather.position.x = s * 0.005; leather.castShadow = true; g.add(leather);
    const button = new T.Mesh(new T.TorusGeometry(0.024, 0.0072, 8, 16).rotateY(Math.PI / 2), leatherM);
    button.position.x = -s * 0.068; g.add(button);
    for (const bx of [-0.080, 0.084]) {
      const band = new T.Mesh(new T.TorusGeometry(0.0225, 0.0026, 6, 14).rotateY(Math.PI / 2), ironM);
      band.position.x = s * bx; g.add(band);
    }

    // 4) 连续放样立体勺形木桨叶（自然手刨桐油杉木）
    const NS = 16, NR = 14;
    const bPos = [], bUv = [], bIdx = [];
    for (let i = 0; i <= NS; i++) {
      const u = i / NS;
      const x = s * lerp(0.98, 1.88, u);
      const wFactor = u < 0.84 ? smooth(u / 0.68) : Math.sqrt(Math.max(0.02, 1 - Math.pow((u - 0.84) / 0.16, 2)));
      const halfW = lerp(0.0175, 0.076, wFactor);
      const thickBase = lerp(0.017, 0.0052, Math.pow(u, 0.65));
      const spineBoost = lerp(0.004, 0.008, smooth(u / 0.35)) * (1 - smooth((u - 0.65) / 0.35));
      const cupDepth = 0.012 * smooth(u / 0.4) * (1 - smooth((u - 0.85) / 0.15));
      for (let j = 0; j <= NR; j++) {
        const ang = (j / NR) * Math.PI * 2;
        const ca = Math.cos(ang), sa = Math.sin(ang);
        const pz = ca * halfW;
        const ridge = Math.exp(-ca * ca * 7.5) * spineBoost;
        const cup = (1 - ca * ca) * cupDepth;
        const py = sa * (thickBase + ridge) + (u > 0.12 ? cup * 0.55 : 0);
        bPos.push(x, py, pz);
        bUv.push(u * 1.4, j / NR);
      }
    }
    for (let i = 0; i < NS; i++) {
      for (let j = 0; j < NR; j++) {
        const a = i * (NR + 1) + j, b = a + 1, c = a + NR + 1, d = c + 1;
        if (s > 0) bIdx.push(a, b, c, b, d, c); else bIdx.push(a, c, b, b, c, d);
      }
    }
    const bladeGeo = new T.BufferGeometry();
    bladeGeo.setAttribute('position', new T.Float32BufferAttribute(bPos, 3));
    bladeGeo.setAttribute('uv', new T.Float32BufferAttribute(bUv, 2));
    bladeGeo.setIndex(bIdx);
    bladeGeo.computeVertexNormals();
    const blade = new T.Mesh(bladeGeo, woodM);
    blade.castShadow = true; blade.receiveShadow = true;
    g.add(blade);

    // 握点锚点：精准落在麻绳缠柄正中偏内段（-0.470，距挡球 9.4 cm、距船中轴 19.5 cm，双肩同宽舒展平腕！）
    const grip = new T.Object3D();
    grip.position.set(-s * 0.470, 0, 0);
    g.add(grip);
    const tip = new T.Object3D();
    tip.position.set(s * 1.72, 0, 0);
    g.add(tip);
    R3.mergeStatic(g);
    return { g, grip, tip, shaft: gripWrap };
  }

  // 程序化正宗绍兴横编老竹篾乌篷纹理（宽竹篾横铺 + 纵压经篾 + 烟煤桐油哑光沧桑刷痕，彻底告别反光“皮沙发/格子布”！）
  function makeWupengBambooPBR(opt) {
    const S = 256, cv = document.createElement('canvas'); cv.width = cv.height = S;
    const g = cv.getContext('2d'), rnd = FG.rng(opt.seed || 721);
    g.fillStyle = opt.base || '#1d1b19'; g.fillRect(0, 0, S, S);
    const stripH = opt.stripH || 10; // 宽横竹篾条
    const colW = opt.colW || 24;     // 纵向压篾编织周期
    for (let y = 0; y < S; y += stripH) {
      const row = (y / stripH) | 0;
      const tone = (rnd() - 0.5) * (opt.vary || 12);
      // 每一根竹篾条带轻微深浅与烟熏老旧过渡
      const br = clamp((opt.r0 || 30) + tone, 8, 220) | 0;
      const bg = clamp((opt.g0 || 28) + tone, 8, 210) | 0;
      const bb = clamp((opt.b0 || 25) + tone, 8, 195) | 0;
      g.fillStyle = `rgb(${br},${bg},${bb})`;
      g.fillRect(0, y, S, stripH - 1);
      // 细微顺竹纤维丝纹
      for (let f = 0; f < 3; f++) {
        const fy = y + 1 + rnd() * (stripH - 2);
        g.fillStyle = rnd() < 0.5 ? 'rgba(0,0,0,0.12)' : 'rgba(255,245,220,0.04)';
        g.fillRect(0, fy, S, 1);
      }
      // 压一挑二交叉纵篾节点阴影（传统篾席结构，柔和克制不显菱格皮革！）
      for (let x = ((row & 1) ? colW * 0.5 : 0); x < S; x += colW) {
        g.fillStyle = opt.cross || 'rgba(0,0,0,0.22)';
        g.fillRect(x, y, 5, stripH - 1);
      }
      // 竹篾横接缝
      g.fillStyle = opt.seam || 'rgba(0,0,0,0.48)';
      g.fillRect(0, y + stripH - 1, S, 1.2);
    }
    // 风雨烟熏老旧斑驳（打破电脑程序重复感，呈真实桐油旧竹篷质感）
    for (let i = 0; i < 65; i++) {
      const rx = rnd() * S, ry = rnd() * S, rad = 10 + rnd() * 26;
      g.fillStyle = rnd() < 0.5 ? 'rgba(12,10,8,0.07)' : 'rgba(95,82,66,0.04)';
      g.beginPath(); g.arc(rx, ry, rad, 0, Math.PI * 2); g.fill();
    }
    const map = new T.CanvasTexture(cv);
    map.colorSpace = T.SRGBColorSpace; map.wrapS = map.wrapT = T.RepeatWrapping;
    map.repeat.set(opt.rx || 3, opt.ry || 3); map.anisotropy = 4;

    const ncv = document.createElement('canvas'); ncv.width = ncv.height = S;
    const ng = ncv.getContext('2d'), src = g.getImageData(0, 0, S, S).data, dst = ng.createImageData(S, S);
    const lum = (i) => (src[i] * 0.3 + src[i + 1] * 0.59 + src[i + 2] * 0.11) / 255;
    const bump = opt.bump || 1.1; // 克制柔和凹凸，杜绝反光皮沙发颗粒感！
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const xm = (x - 1 + S) % S, xp = (x + 1) % S, ym = (y - 1 + S) % S, yp = (y + 1) % S;
      const dx = (lum((y * S + xp) * 4) - lum((y * S + xm) * 4)) * bump;
      const dy = (lum((yp * S + x) * 4) - lum((ym * S + x) * 4)) * bump;
      const il = 1 / Math.hypot(dx, dy, 1), k = (y * S + x) * 4;
      dst.data[k] = ((dx * il * 0.5 + 0.5) * 255) | 0;
      dst.data[k + 1] = ((-dy * il * 0.5 + 0.5) * 255) | 0;
      dst.data[k + 2] = ((il * 0.5 + 0.5) * 255) | 0;
      dst.data[k + 3] = 255;
    }
    ng.putImageData(dst, 0, 0);
    const normalMap = new T.CanvasTexture(ncv);
    normalMap.wrapS = normalMap.wrapT = T.RepeatWrapping;
    normalMap.repeat.set(opt.rx || 3, opt.ry || 3); normalMap.anisotropy = 4;
    return { map, normalMap };
  }

  // 宋明古风船首「鹢首祥云纹」朱漆描金纹饰贴图（典雅古朴，绝不艳俗！）
  function makeBowMotifTex() {
    const W = 256, H = 128, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const g = cv.getContext('2d');
    g.fillStyle = '#381612'; g.fillRect(0, 0, W, H);
    // 典雅双线古金边框与回字纹
    g.strokeStyle = '#9e7a3c'; g.lineWidth = 4; g.strokeRect(8, 8, W - 16, H - 16);
    g.strokeStyle = 'rgba(176,138,68,0.55)'; g.lineWidth = 2; g.strokeRect(16, 16, W - 32, H - 32);
    // 对称古典祥云与浪花纹饰
    g.strokeStyle = '#b48d48'; g.lineWidth = 3.2;
    for (const s of [-1, 1]) {
      g.beginPath();
      g.moveTo(W * 0.5, H * 0.50);
      g.bezierCurveTo(W * 0.5 + s * 28, H * 0.24, W * 0.5 + s * 66, H * 0.28, W * 0.5 + s * 86, H * 0.52);
      g.bezierCurveTo(W * 0.5 + s * 102, H * 0.68, W * 0.5 + s * 74, H * 0.80, W * 0.5 + s * 56, H * 0.64);
      g.stroke();
      g.beginPath(); g.arc(W * 0.5 + s * 36, H * 0.56, 11, 0, Math.PI * 1.45); g.stroke();
    }
    // 中心古铜圆镜意象
    g.fillStyle = '#a88240'; g.beginPath(); g.arc(W * 0.5, H * 0.50, 9, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#381612'; g.beginPath(); g.arc(W * 0.5, H * 0.50, 4.5, 0, Math.PI * 2); g.fill();
    const t = new T.CanvasTexture(cv); t.colorSpace = T.SRGBColorSpace; return t;
  }

  // 构建正宗绍兴古典三节低矮弧拱竹编乌篷（「轻舟八尺、低篷三扇」：低拱秀雅 + 雕花篷口木眉 + 卷起竹帘与绛红系带 + 花格明瓦窗！）
  function buildWupengCanopy(trimMat) {
    const grp = new T.Group();
    const outPBR = makeWupengBambooPBR({ seed: 701, base: '#1a1816', r0: 28, g0: 25, b0: 23, vary: 10, stripH: 8, colW: 24, seam: 'rgba(0,0,0,0.56)', cross: 'rgba(0,0,0,0.24)', rx: 3.8, ry: 2.6, bump: 1.05 });
    const inPBR  = makeWupengBambooPBR({ seed: 709, base: '#8e7754', r0: 148, g0: 124, b0: 86, vary: 14, stripH: 8, colW: 22, seam: 'rgba(42,28,14,0.34)', cross: 'rgba(60,42,20,0.16)', rx: 4.5, ry: 3.0, bump: 0.9 });
    const outMat = new T.MeshStandardMaterial({ ...outPBR, roughness: 0.91, metalness: 0.0, envMapIntensity: 0.14, side: T.FrontSide });
    const inMat  = new T.MeshStandardMaterial({ ...inPBR,  roughness: 0.90, metalness: 0.0, envMapIntensity: 0.20, side: T.FrontSide });
    const mingwaMat = new T.MeshStandardMaterial({ color: 0xcab996, roughness: 0.72, transparent: true, opacity: 0.62, side: T.DoubleSide });
    const hoopMat = new T.MeshStandardMaterial({ color: 0x241d17, roughness: 0.88, metalness: 0.0 });
    const ribbonM = new T.MeshStandardMaterial({ color: 0x6c221b, roughness: 0.90 });

    // 正宗绍兴低矮三节错叠乌篷（顶高仅 1.18 → 1.12 → 1.05 m，紧贴低帮轻舟、优雅贴水，彻底告别西式高大圆帐篷！）
    const sections = [
      { z0: 0.34, z1: 0.96, apex: 1.18, wScale: 1.01, ribs: [0.35, 0.65, 0.95] },
      { z0: 0.90, z1: 1.46, apex: 1.12, wScale: 0.96, ribs: [1.18, 1.45] },
      { z0: 1.40, z1: 1.94, apex: 1.05, wScale: 0.90, ribs: [1.67, 1.93] },
    ];
    const NA = 22, NZ = 7;
    for (const sec of sections) {
      const makeShell = (rOff, outward) => {
        const pos = [], uv = [], idx = [];
        for (let iz = 0; iz <= NZ; iz++) {
          const vz = iz / NZ, z = lerp(sec.z0, sec.z1, vz);
          const s = sectionAtZ(z);
          const hw = Math.max(0.36, (s.beam - 0.010) * sec.wScale) + rOff;
          const baseY = s.sheer + 0.006;
          const archH = Math.max(0.45, (sec.apex - baseY) + rOff);
          for (let ia = 0; ia <= NA; ia++) {
            const va = ia / NA, ang = lerp(Math.PI, 0, va);
            const x = Math.cos(ang) * hw;
            const y = baseY + Math.pow(Math.sin(ang), 0.70) * archH;
            pos.push(x, y, z);
            uv.push(va * 2.2, vz * 1.1);
          }
        }
        const stride = NA + 1;
        for (let iz = 0; iz < NZ; iz++) for (let ia = 0; ia < NA; ia++) {
          const a = iz * stride + ia, b = a + 1, c = a + stride, d = c + 1;
          if (outward) idx.push(a, c, b, b, c, d);
          else idx.push(a, b, c, b, d, c);
        }
        const g = new T.BufferGeometry();
        g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
        g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
        g.setIndex(idx); g.computeVertexNormals();
        return g;
      };
      const outer = new T.Mesh(makeShell(0.013, true), outMat);
      outer.castShadow = true; outer.receiveShadow = true; grp.add(outer);
      const inner = new T.Mesh(makeShell(-0.008, false), inMat);
      inner.receiveShadow = true; grp.add(inner);

      // 扁平破竹弓外压条（贴紧篷面，真实手工扎篾感）
      for (const rz of sec.ribs) {
        const s = sectionAtZ(rz), hw = Math.max(0.36, (s.beam - 0.010) * sec.wScale) + 0.017;
        const baseY = s.sheer + 0.006, archH = Math.max(0.45, (sec.apex - baseY) + 0.017);
        const pts = [];
        for (let k = 0; k <= 18; k++) {
          const ang = lerp(Math.PI, 0, k / 18);
          pts.push(new T.Vector3(Math.cos(ang) * hw, baseY + Math.pow(Math.sin(ang), 0.70) * archH, rz));
        }
        const rib = new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(pts), 20, 0.0095, 5, false), hoopMat);
        rib.castShadow = true; grp.add(rib);
      }
      // 篷脚压舷木条 + 经典绍兴雕木花格小明瓦窗（双横双竖古雅格栅，含蓄温润！）
      for (const side of [-1, 1]) {
        const rail = new T.Mesh(new T.BoxGeometry(0.026, 0.030, sec.z1 - sec.z0 + 0.03), hoopMat);
        const sMid = sectionAtZ((sec.z0 + sec.z1) * 0.5);
        const hwM = Math.max(0.36, (sMid.beam - 0.010) * sec.wScale);
        rail.position.set(side * hwM, sMid.sheer + 0.020, (sec.z0 + sec.z1) * 0.5);
        grp.add(rail);
        if (sec.z0 < 0.5) {
          const wz = (sec.z0 + sec.z1) * 0.52;
          const wf = new T.Group();
          wf.position.set(side * (hwM - 0.005), sMid.sheer + 0.145, wz);
          wf.rotation.z = side * 0.14;
          wf.add(new T.Mesh(new T.BoxGeometry(0.018, 0.120, 0.25), trimMat));
          wf.add(new T.Mesh(new T.BoxGeometry(0.021, 0.092, 0.21), mingwaMat));
          for (const dz of [-0.052, 0.0, 0.052]) {
            wf.add(new T.Mesh(new T.BoxGeometry(0.024, 0.098, 0.010), trimMat).translateZ(dz));
          }
          wf.add(new T.Mesh(new T.BoxGeometry(0.024, 0.010, 0.22), trimMat));
          grp.add(wf);
        }
      }
    }
    // 篷口精致雕木前眉拱 + 卷起手工细竹帘（配两道古风绛红绸系带！）
    {
      const s0 = sectionAtZ(0.34), hw0 = Math.max(0.36, (s0.beam - 0.010) * 1.01) + 0.016;
      const baseY0 = s0.sheer + 0.006, archH0 = 1.18 - baseY0 + 0.016;
      const bPts = [];
      for (let k = 0; k <= 18; k++) {
        const ang = lerp(Math.PI, 0, k / 18);
        bPts.push(new T.Vector3(Math.cos(ang) * hw0, baseY0 + Math.pow(Math.sin(ang), 0.70) * archH0, 0.336));
      }
      grp.add(new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(bPts), 20, 0.016, 6, false), trimMat));
      // 卷起竹帘卷筒（严丝合缝收于篷口顶拱内侧，两端绝不穿出乌篷外沿！）+ 两道绛红布带
      const blind = new T.Mesh(new T.CylinderGeometry(0.026, 0.026, hw0 * 1.16, 12).rotateZ(Math.PI / 2), inMat);
      blind.position.set(0, 1.06, 0.375); grp.add(blind);
      for (const rx of [-0.24, 0.24]) {
        const tie = new T.Mesh(new T.TorusGeometry(0.028, 0.0055, 6, 12).rotateY(Math.PI / 2), ribbonM);
        tie.position.set(rx, 1.06, 0.375); grp.add(tie);
        const tailR = new T.Mesh(new T.BoxGeometry(0.013, 0.085, 0.004), ribbonM);
        tailR.position.set(rx, 0.995, 0.365); grp.add(tailR);
      }
    }
    // 三节乌篷错叠台肩严密防漏风挡眉（封堵前节与后节弯月缝隙，任意俯视角度零透天光！）
    for (let si = 0; si < sections.length - 1; si++) {
      const sHi = sections[si], sLo = sections[si + 1];
      const zSeal = (sHi.z1 + sLo.z0) * 0.5;
      const sH = sectionAtZ(zSeal), baseY = sH.sheer + 0.006;
      const hwHi = Math.max(0.36, (sH.beam - 0.010) * sHi.wScale) + 0.012;
      const hwLo = Math.max(0.36, (sH.beam - 0.010) * sLo.wScale) - 0.012;
      const ahHi = Math.max(0.45, (sHi.apex - baseY) + 0.012), ahLo = Math.max(0.42, (sLo.apex - baseY) - 0.014);
      const pos = [], uv = [], idx = [];
      for (let ia = 0; ia <= NA; ia++) {
        const va = ia / NA, ang = lerp(Math.PI, 0, va), sPow = Math.pow(Math.sin(ang), 0.70);
        pos.push(Math.cos(ang) * hwHi, baseY + sPow * ahHi, zSeal);
        pos.push(Math.cos(ang) * hwLo, baseY + sPow * ahLo, zSeal);
        uv.push(va * 2.0, 0, va * 2.0, 0.22);
      }
      for (let ia = 0; ia < NA; ia++) {
        const a = ia * 2, b = a + 1, c = a + 2, d = a + 3;
        idx.push(a, b, c, b, d, c, a, c, b, b, c, d);
      }
      const cg = new T.BufferGeometry();
      cg.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
      cg.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
      cg.setIndex(idx); cg.computeVertexNormals();
      const collar = new T.Mesh(cg, outMat);
      collar.castShadow = true; grp.add(collar);
    }
    grp.userData.mats = { outMat, inMat, hoopMat, ribbonM };
    return grp;
  }

  function buildBoat() {
    boatGroup = new T.Group();
    // 正宗江南古风老杉木哑光桐油配色：彻底去除亮漆游艇光面与黄铜装饰，回归质朴典雅水乡木舟！
    const hullPBR = makeWoodPBR({ base: '#34261c', seed: 101, planks: 5, rough: 0.86, bump: 1.3, knots: true, rivets: false });
    const deckPBR = makeWoodPBR({ base: '#6e563d', seed: 202, planks: 5, rough: 0.86, bump: 1.3, knots: true, rivets: false });
    const trimPBR = makeWoodPBR({ base: '#2a1f16', seed: 303, planks: 3, rough: 0.84, bump: 1.1 });
    const oarPBR  = makeWoodPBR({ base: '#9e7d52', seed: 404, planks: 2, rough: 0.78, bump: 1.0, fibers: 52 });
    const matPBR  = makeWupengBambooPBR({ seed: 733, base: '#948361', r0: 152, g0: 136, b0: 98, vary: 10, stripH: 6, colW: 16, seam: 'rgba(48,36,18,0.22)', cross: 'rgba(48,36,18,0.12)', rx: 5, ry: 8, bump: 0.7 });

    const hullMat = patchBoatMat(new T.MeshStandardMaterial({ ...hullPBR, roughness: 0.86, envMapIntensity: 0.24 }), { hull: true });
    const deckMat = patchBoatMat(new T.MeshStandardMaterial({ ...deckPBR, roughness: 0.88, envMapIntensity: 0.26 }), { bilgeAO: true });
    const bottomDeckMat = patchBoatMat(new T.MeshStandardMaterial({ ...deckPBR, color: 0xa68e72, roughness: 0.88, envMapIntensity: 0.24 }), { bilgeAO: true });
    const bambooMatM = patchBoatMat(new T.MeshStandardMaterial({ ...matPBR, roughness: 0.92, envMapIntensity: 0.20 }), { bilgeAO: true });
    const trimMat = patchBoatMat(new T.MeshStandardMaterial({ ...trimPBR, roughness: 0.86, envMapIntensity: 0.22 }), { hull: false });
    const oarWoodL = patchBoatMat(new T.MeshStandardMaterial({ ...oarPBR, roughness: 0.78, envMapIntensity: 0.24 }), { oarSide: -1, noSnow: true });
    const oarWoodR = patchBoatMat(new T.MeshStandardMaterial({ ...oarPBR, roughness: 0.78, envMapIntensity: 0.24 }), { oarSide: 1, noSnow: true });
    const leatherMat = new T.MeshStandardMaterial({ color: 0x3b281a, roughness: 0.88 });
    const ironMat = new T.MeshStandardMaterial({ color: 0x262628, roughness: 0.68, metalness: 0.55 });
    const ropeMat = new T.MeshStandardMaterial({ map: FG.rig ? FG.rig.cordTex('#8c7350', '#5a462c') : null, color: 0x907855, roughness: 0.95 });

    // (1) 100% 闭合无缝江南平底平帮船壳 + 方头船首封头板 + 船尾封头板（彻底杜绝缝隙夜间漏光！）
    const hull = new T.Mesh(buildClinkerHullGeo(), hullMat);
    hull.castShadow = true; hull.receiveShadow = true;
    boatGroup.add(hull);
    const sternTransom = new T.Mesh(buildEndTransomGeo(0), trimMat);
    sternTransom.castShadow = true; sternTransom.receiveShadow = true;
    boatGroup.add(sternTransom);
    const bowTransom = new T.Mesh(buildEndTransomGeo(1), trimMat);
    bowTransom.castShadow = true; bowTransom.receiveShadow = true;
    boatGroup.add(bowTransom);

    // 粗朴老杉木厚实船舷压木（平顺贴合船帮顶沿）+ 船首方头横向厚木护梁
    for (const side of [-1, 1]) {
      const ptsIn = [];
      for (let i = 0; i <= 28; i++) {
        const u = i / 28, s = hullSection(u);
        ptsIn.push(new T.Vector3(side * (s.beam - 0.016), s.sheer + 0.008, s.z));
      }
      const gunwale = new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(ptsIn), 32, 0.028, 6, false), trimMat);
      gunwale.castShadow = true; gunwale.receiveShadow = true;
      boatGroup.add(gunwale);
    }
    const sBow = hullSection(1);
    const bowBeam = new T.Mesh(new T.BoxGeometry(sBow.beam * 2.02, 0.056, 0.068), trimMat);
    bowBeam.position.set(0, sBow.sheer + 0.008, sBow.z + 0.012);
    bowBeam.castShadow = true; boatGroup.add(bowBeam);

    // (2) 江南乌篷船滴水不漏平底实木舱底 + 严丝合缝素木活动舱板 + 手工蒲草席 + 古朴素木前舱隔板 + 紧贴斜帮肋木
    // 2.1 连续全封闭桐油实心底板（法线朝 +Y，y=+0.074 严格高于水面，内缩 3.8 cm 严密贴合内壳零外露）
    {
      const fPos = [], fUv = [], fIdx = [], NF = 22;
      for (let i = 0; i <= NF; i++) {
        const z = lerp(-1.26, 1.72, i / NF);
        const hw = Math.max(0.16, halfWidthAt(z, 0.085) - 0.038);
        fPos.push(-hw, 0.074, z, hw, 0.074, z);
        fUv.push(0, (i / NF) * 3.0, 1.2, (i / NF) * 3.0);
      }
      for (let i = 0; i < NF; i++) {
        const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
        fIdx.push(a, c, b, b, c, d);
      }
      const fGeo = new T.BufferGeometry();
      fGeo.setAttribute('position', new T.Float32BufferAttribute(fPos, 3));
      fGeo.setAttribute('uv', new T.Float32BufferAttribute(fUv, 2));
      fGeo.setIndex(fIdx); fGeo.computeVertexNormals();
      const solidFloor = new T.Mesh(fGeo, deckMat);
      solidFloor.receiveShadow = true;
      boatGroup.add(solidFloor);
    }

    // 2.2 紧贴斜帮内壁的 6 道老木肋梁（严丝合缝贴紧内壁曲线，绝不悬空乱戳！）
    for (let ri = 0; ri < 6; ri++) {
      const u = lerp(0.18, 0.72, ri / 5);
      const s = hullSection(u);
      for (const side of [-1, 1]) {
        const pts = [];
        for (let j = 0; j <= 5; j++) {
          const k = j / 5;
          const rx = Math.max(0.12, s.beam * lerp(0.68, 1.0, Math.pow(k, 0.85)) - 0.036);
          const ry = Math.max(0.080, lerp(s.keel + 0.04, s.sheer - 0.020, lerp(0.06, 1.0, Math.pow(k, 1.08))));
          pts.push(new T.Vector3(side * rx, ry, s.z));
        }
        const rib = new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(pts), 7, 0.011, 5, false), trimMat);
        rib.receiveShadow = true;
        boatGroup.add(rib);
      }
    }

    // 2.3 严丝合缝的江南活动素杉木舱底板（按纤细柳叶舱底精确收窄，绝不穿出折角船帮！）
    for (let i = -3; i <= 3; i++) {
      const xPos = i * 0.104;
      const outerX = Math.abs(xPos) + 0.052;
      let zFront = -1.20, zBack = 1.62;
      while (zFront < 0.2 && halfWidthAt(zFront, 0.095) - 0.044 < outerX) zFront += 0.06;
      while (zBack > 0.2 && halfWidthAt(zBack, 0.095) - 0.044 < outerX) zBack -= 0.06;
      const len = zBack - zFront;
      if (len < 0.45) continue;
      const slat = new T.Mesh(new T.BoxGeometry(0.100, 0.022, len), bottomDeckMat);
      slat.position.set(xPos, 0.088, (zFront + zBack) * 0.5);
      slat.receiveShadow = true;
      boatGroup.add(slat);
    }
    // 舱板朴素暗木指扣槽（替代西式黄铜拉环）
    const pullSlot = new T.Mesh(new T.BoxGeometry(0.048, 0.004, 0.022), trimMat);
    pullSlot.position.set(0, 0.100, -1.04); boatGroup.add(pullSlot);

    // 2.4 江南乌篷中舱手工素色蒲草席 + 靛青土布包边
    const clothEdgeM = new T.MeshStandardMaterial({ color: 0x28323e, roughness: 0.94 });
    const bamMatMesh = new T.Mesh(new T.BoxGeometry(0.64, 0.006, 0.84), bambooMatM);
    bamMatMesh.position.set(0, 0.103, -0.44);
    bamMatMesh.receiveShadow = true;
    boatGroup.add(bamMatMesh);
    for (const mz of [-0.86, -0.02]) {
      const matTrim = new T.Mesh(new T.BoxGeometry(0.66, 0.008, 0.024), clothEdgeM);
      matTrim.position.set(0, 0.104, mz); boatGroup.add(matTrim);
    }
    for (const mx of [-0.325, 0.325]) {
      const sideTrim = new T.Mesh(new T.BoxGeometry(0.018, 0.008, 0.86), clothEdgeM);
      sideTrim.position.set(mx, 0.104, -0.44); boatGroup.add(sideTrim);
    }

    // 2.5 古典中式「攒边门心板」前舱隔板 + 古铜小铺首拉环（宋明木作古韵，告别现代平板抽屉！）
    {
      const zBk = -1.24;
      const hwBot = halfWidthAt(zBk, 0.09) - 0.042;
      const hwTop = halfWidthAt(zBk, 0.39) - 0.038;
      const bSh = new T.Shape();
      bSh.moveTo(-hwBot, 0.08);
      bSh.lineTo(hwBot, 0.08);
      bSh.lineTo(hwTop, 0.40);
      bSh.lineTo(-hwTop, 0.40);
      bSh.closePath();
      const bulk = new T.Mesh(new T.ShapeGeometry(bSh, 4), deckMat);
      bulk.position.set(0, 0, zBk); bulk.receiveShadow = true; boatGroup.add(bulk);
      // 传统中式攒边门框与双开门心线脚
      for (const by of [0.12, 0.37]) {
        const wBar = (halfWidthAt(zBk, by) - 0.044) * 2;
        boatGroup.add(new T.Mesh(new T.BoxGeometry(wBar, 0.022, 0.016), trimMat).translateY(by).translateZ(zBk + 0.008));
      }
      for (const bx of [-0.30, 0.0, 0.30]) {
        boatGroup.add(new T.Mesh(new T.BoxGeometry(0.022, 0.26, 0.016), trimMat).translateX(bx).translateY(0.245).translateZ(zBk + 0.008));
      }
      const oldBronzeM = new T.MeshStandardMaterial({ color: 0x5c4a2e, roughness: 0.54, metalness: 0.62 });
      const pullPlate = new T.Mesh(new T.CylinderGeometry(0.020, 0.020, 0.006, 8).rotateX(Math.PI / 2), oldBronzeM);
      pullPlate.position.set(0, 0.245, zBk + 0.016); boatGroup.add(pullPlate);
      const pullRing = new T.Mesh(new T.TorusGeometry(0.016, 0.0035, 6, 12), oldBronzeM);
      pullRing.position.set(0, 0.232, zBk + 0.022); boatGroup.add(pullRing);
    }

    // (3) 素木坐板（托木严格内缩于内壁以内，绝不穿出船帮外侧！）
    function addThwart(z, depth, y) {
      const hw = halfWidthAt(z, y) - 0.044;
      for (const dz of [-depth * 0.26, depth * 0.26]) {
        const b = new T.Mesh(new T.BoxGeometry(hw * 2, 0.032, depth * 0.48), deckMat);
        b.position.set(0, y, z + dz); b.castShadow = true; b.receiveShadow = true;
        boatGroup.add(b);
      }
      const hwSup = halfWidthAt(z, y - 0.04) - 0.056;
      for (const side of [-1, 1]) {
        const sup = new T.Mesh(new T.BoxGeometry(0.040, 0.036, depth + 0.02), trimMat);
        sup.position.set(side * (hwSup - 0.022), y - 0.032, z); boatGroup.add(sup);
      }
    }
    addThwart(0.24, 0.34, 0.31);
    addThwart(1.26, 0.38, 0.32);

    // (3.5) 正宗绍兴低矮三节哑光黑竹乌篷（雕木前眉 + 卷起竹帘 + 花格明瓦窗！）
    const wupeng = buildWupengCanopy(trimMat);
    boatGroup.add(wupeng);

    // (4) 正宗江南顺向曲面拼缝老杉木船头甲板（连续弧面随新月翘首柔缓上扬，告别阶梯横条板！）+ 船首朱漆描金「鹢首祥云纹」古牌！
    const bowY0 = 0.39;
    const zBowStart = -1.24, zBowEnd = -2.41;
    const bowYAt = (z) => {
      const s = sectionAtZ(z);
      return s.sheer - 0.028;
    };
    let bowDeckMat = null;
    {
      const NZ = 14, NX = 8;
      const pos = [], uv = [], idx = [];
      for (let iz = 0; iz <= NZ; iz++) {
        const vz = iz / NZ, z = lerp(zBowStart, zBowEnd, vz);
        const y0 = bowYAt(z);
        const hw = Math.max(0.14, halfWidthAt(z, y0 - 0.015) - 0.036);
        for (let ix = 0; ix <= NX; ix++) {
          const vx = (ix / NX) * 2 - 1;
          // 轻微拱脊排水弧（中脊高 1.8 cm），顺向拼板纹路清晰优雅
          const camber = (1 - vx * vx) * 0.018;
          pos.push(vx * hw, y0 + camber, z);
          uv.push(vz * 1.9, (ix / NX) * 2.4);
        }
      }
      const stride = NX + 1;
      for (let iz = 0; iz < NZ; iz++) for (let ix = 0; ix < NX; ix++) {
        const a = iz * stride + ix, b = a + 1, c = a + stride, d = c + 1;
        idx.push(a, b, c, b, d, c);
      }
      const bdGeo = new T.BufferGeometry();
      bdGeo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
      bdGeo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
      bdGeo.setIndex(idx); bdGeo.computeVertexNormals();
      bowDeckMat = patchBoatMat(new T.MeshStandardMaterial({ ...deckPBR, color: 0x90785d, roughness: 0.90, envMapIntensity: 0.22 }), { bilgeAO: true });
      const bowDeckMesh = new T.Mesh(bdGeo, bowDeckMat);
      bowDeckMesh.castShadow = true; bowDeckMesh.receiveShadow = true;
      boatGroup.add(bowDeckMesh);
      // 顺向拼板深暗细缝压条（4 道典雅老杉木顺向接缝）
      for (const fx of [-0.55, -0.18, 0.18, 0.55]) {
        const sPts = [];
        for (let iz = 0; iz <= 8; iz++) {
          const z = lerp(zBowStart - 0.02, zBowEnd + 0.03, iz / 8), y0 = bowYAt(z);
          const hw = Math.max(0.14, halfWidthAt(z, y0 - 0.015) - 0.040);
          sPts.push(new T.Vector3(fx * hw, y0 + (1 - fx * fx) * 0.018 + 0.002, z));
        }
        boatGroup.add(new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(sPts), 10, 0.0032, 4, false), trimMat));
      }
    }
    const lipW = (halfWidthAt(zBowStart, bowY0) - 0.036) * 2;
    const coaming = new T.Mesh(new T.BoxGeometry(lipW, 0.044, 0.028), trimMat);
    coaming.position.set(0, bowY0 + 0.014, zBowStart + 0.012); coaming.castShadow = true; boatGroup.add(coaming);

    // 船首正前方朱漆描金「鹢首祥云」古风船首牌（绍兴/宋代古舟标志性图腾！）
    {
      const sB = hullSection(1);
      const motifMat = new T.MeshStandardMaterial({ map: makeBowMotifTex(), roughness: 0.72, metalness: 0.08 });
      const plaque = new T.Mesh(new T.BoxGeometry(sB.beam * 1.56, 0.16, 0.016), motifMat);
      plaque.position.set(0, sB.sheer - 0.11, sB.z - 0.018);
      boatGroup.add(plaque);
    }

    // 船头平嵌素木活舱盖（两道细木压条，贴合曲面甲板）
    const hatchY = bowYAt(-1.60) + 0.016;
    const hatch = new T.Mesh(new T.BoxGeometry(0.34, 0.012, 0.28), bottomDeckMat);
    hatch.position.set(0.04, hatchY, -1.60); hatch.rotation.x = 0.12; hatch.receiveShadow = true; boatGroup.add(hatch);
    for (const hz of [-1.50, -1.70]) {
      const batten = new T.Mesh(new T.BoxGeometry(0.33, 0.010, 0.022), trimMat);
      batten.position.set(0.04, bowYAt(hz) + 0.022, hz); boatGroup.add(batten);
    }

    // 质朴老木系缆桩 + 粗麻绳绕圈
    const bollardY = bowYAt(-2.04) + 0.04;
    const bollard = new T.Group(); bollard.position.set(-0.07, bollardY, -2.04);
    bollard.add(new T.Mesh(new T.CylinderGeometry(0.030, 0.036, 0.12, 8), trimMat));
    const bCross = new T.Mesh(new T.CylinderGeometry(0.012, 0.012, 0.14, 7).rotateZ(Math.PI / 2), trimMat);
    bCross.position.y = 0.028; bollard.add(bCross);
    const wrapRope = new T.Mesh(new T.TorusGeometry(0.038, 0.010, 6, 12).rotateX(Math.PI / 2), ropeMat);
    wrapRope.position.y = -0.008; bollard.add(wrapRope);
    boatGroup.add(bollard);

    const coilPts = [];
    for (let i = 0; i <= 44; i++) {
      const u = i / 44, ang = u * Math.PI * 2 * 3.4;
      const r = lerp(0.048, 0.105, u);
      const cz_ = -1.62 + Math.sin(ang) * r;
      coilPts.push(new T.Vector3(-0.22 + Math.cos(ang) * r, bowYAt(cz_) + 0.022, cz_));
    }
    const coil = new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(coilPts), 44, 0.0095, 6, false), ropeMat);
    coil.castShadow = true; coil.receiveShadow = true; boatGroup.add(coil);

    // (5) 燕云古风渔舟雅致小件：手工老竹鱼篓 + 宋风青瓷小酒壶 + 沿舷收放的长竹篙 + 老木舀水瓢
    const creel = new T.Group(); creel.position.set(-0.26, 0.23, 0.78); creel.rotation.y = 0.35;
    const creelMat = new T.MeshStandardMaterial({ map: FG.rig ? FG.rig.cordTex('#8c7048', '#564124') : null, color: 0x947952, roughness: 0.94, envMapIntensity: 0.22 });
    const cBody = new T.Mesh(new T.CylinderGeometry(0.095, 0.118, 0.25, 14), creelMat);
    cBody.castShadow = true; cBody.receiveShadow = true; creel.add(cBody);
    for (const ry of [-0.07, 0.05]) {
      const hoop = new T.Mesh(new T.TorusGeometry(ry < 0 ? 0.113 : 0.103, 0.006, 6, 14).rotateX(Math.PI / 2), trimMat);
      hoop.position.y = ry; creel.add(hoop);
    }
    const cNeck = new T.Mesh(new T.CylinderGeometry(0.072, 0.095, 0.055, 14), creelMat);
    cNeck.position.y = 0.148; creel.add(cNeck);
    const cRim = new T.Mesh(new T.TorusGeometry(0.073, 0.010, 7, 16).rotateX(Math.PI / 2), trimMat);
    cRim.position.y = 0.175; creel.add(cRim);
    const cBail = new T.Mesh(new T.TorusGeometry(0.078, 0.005, 6, 14, Math.PI), ropeMat);
    cBail.position.y = 0.175; cBail.rotation.x = 0.35; creel.add(cBail);
    boatGroup.add(creel);

    // 宋风天青汝窑小酒壶（温润低饱和哑光青釉，昼夜皆显古典雅趣、绝不夜光刺眼！）
    {
      const celadonM = new T.MeshStandardMaterial({ color: 0x5c726a, roughness: 0.36, metalness: 0.05, envMapIntensity: 0.30 });
      const jugProf = [[0, 0], [0.042, 0], [0.058, 0.05], [0.056, 0.11], [0.022, 0.165], [0.020, 0.205], [0.026, 0.22], [0.018, 0.22]].map((p) => new T.Vector2(p[0], p[1]));
      const jug = new T.Mesh(new T.LatheGeometry(jugProf, 14), celadonM);
      jug.position.set(-0.34, 0.100, -0.96); jug.castShadow = true; boatGroup.add(jug);
      const cork = new T.Mesh(new T.CylinderGeometry(0.015, 0.013, 0.025, 8), ropeMat);
      cork.position.set(-0.34, 0.326, -0.96); boatGroup.add(cork);
    }
    // 传统撑船老竹篙（顺左舷内侧收放，绍兴乌篷船灵魂配置！）
    {
      const puntingM = new T.MeshStandardMaterial({ color: 0x7a653e, roughness: 0.80, envMapIntensity: 0.22 });
      const punt = new T.Mesh(new T.CylinderGeometry(0.013, 0.016, 2.85, 8).rotateX(Math.PI / 2), puntingM);
      punt.position.set(-0.56, 0.34, 0.18); punt.rotation.y = 0.05; punt.rotation.x = -0.02;
      boatGroup.add(punt);
    }

    const bailer = new T.Group(); bailer.position.set(0.32, 0.145, -0.96); bailer.rotation.set(0.05, -0.55, 0.04);
    const bWall = new T.Mesh(new T.CylinderGeometry(0.068, 0.052, 0.075, 12, 1, true), trimMat);
    bWall.material = trimMat.clone(); bWall.material.side = T.DoubleSide;
    bailer.add(bWall);
    const bBot = new T.Mesh(new T.CircleGeometry(0.052, 12).rotateX(-Math.PI / 2), trimMat);
    bBot.position.y = -0.036; bailer.add(bBot);
    const bHandle = new T.Mesh(new T.CylinderGeometry(0.010, 0.012, 0.18, 8).rotateZ(Math.PI / 2), trimMat);
    bHandle.position.set(0.125, 0.02, 0); bailer.add(bHandle);
    boatGroup.add(bailer);

    // (6) 正宗中国古典「弯竹挑灯竿 + 深木格六角油纸暖光渔灯」（紧贴新月船首曲面安装！）
    const bambooPoleM = new T.MeshStandardMaterial({ color: 0x5c4a2e, roughness: 0.78, envMapIntensity: 0.22 });
    const lanWoodM = new T.MeshStandardMaterial({ color: 0x2b1d13, roughness: 0.84 });
    const tasselM = new T.MeshStandardMaterial({ color: 0x8b2820, roughness: 0.90 });
    const lanX = 0.20, lanBaseZ = -2.06, lanBaseY = bowYAt(lanBaseZ);
    const sockBlk = new T.Mesh(new T.BoxGeometry(0.064, 0.074, 0.064), trimMat);
    sockBlk.position.set(lanX, lanBaseY + 0.036, lanBaseZ); boatGroup.add(sockBlk);
    const polePts = [
      new T.Vector3(lanX, lanBaseY + 0.03, lanBaseZ),
      new T.Vector3(lanX + 0.01, lanBaseY + 0.30, lanBaseZ - 0.05),
      new T.Vector3(lanX + 0.02, lanBaseY + 0.56, lanBaseZ - 0.16),
      new T.Vector3(lanX + 0.02, lanBaseY + 0.64, lanBaseZ - 0.30),
      new T.Vector3(lanX + 0.02, lanBaseY + 0.59, lanBaseZ - 0.42),
    ];
    const poleCurve = new T.CatmullRomCurve3(polePts);
    const poleMesh = new T.Mesh(new T.TubeGeometry(poleCurve, 20, 0.009, 7, false), bambooPoleM);
    poleMesh.castShadow = true; boatGroup.add(poleMesh);
    // 三道竹节箍
    for (const uNode of [0.26, 0.52, 0.78]) {
      const np = poleCurve.getPoint(uNode);
      const nd = new T.Mesh(new T.SphereGeometry(0.0115, 7, 5), trimMat);
      nd.position.copy(np); boatGroup.add(nd);
    }
    const lanTip = polePts[4];

    // 独立钟摆古风六角木格油纸渔灯（素雅温润油纸透光，克制光晕绝不糊成大橙球！）
    lanSwingGrp = new T.Group();
    lanSwingGrp.position.copy(lanTip);
    const lanBody = new T.Group();
    lanBody.position.set(0, -0.17, 0);
    // 麻绳短吊线 + 古典六角深木檐帽
    lanBody.add(new T.Mesh(new T.CylinderGeometry(0.0022, 0.0022, 0.075, 5), ropeMat).translateY(0.135));
    lanBody.add(new T.Mesh(new T.ConeGeometry(0.078, 0.036, 6), lanWoodM).translateY(0.082));
    lanBody.add(new T.Mesh(new T.CylinderGeometry(0.064, 0.068, 0.014, 6), lanWoodM).translateY(0.060));
    lanBody.add(new T.Mesh(new T.CylinderGeometry(0.060, 0.052, 0.016, 6), lanWoodM).translateY(-0.076));
    // 六根深木直棂 + 中道木箍
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      lanBody.add(new T.Mesh(new T.BoxGeometry(0.008, 0.132, 0.008), lanWoodM).translateX(Math.cos(a) * 0.056).translateY(-0.008).translateZ(Math.sin(a) * 0.056));
    }
    // 底部古风暗红短灯穗
    lanBody.add(new T.Mesh(new T.CylinderGeometry(0.004, 0.011, 0.062, 6), tasselM).translateY(-0.115));
    R3.mergeStatic(lanBody);

    // 温润米黄熟宣油纸灯罩（夜晚透暖光不刺眼）
    const paperM = new T.MeshStandardMaterial({
      color: 0xf4e4c2, emissive: 0xffa642, emissiveIntensity: 0.12,
      roughness: 0.74, metalness: 0.0, transparent: true, opacity: 0.90, side: T.DoubleSide,
    });
    bowGlass = new T.Mesh(new T.CylinderGeometry(0.052, 0.048, 0.122, 6, 1, true), paperM);
    bowGlass.position.y = -0.008; lanBody.add(bowGlass);
    const flameOutM = new T.MeshBasicMaterial({ color: 0xffa842, transparent: true, opacity: 0.85 });
    bowFlame = new T.Mesh(new T.SphereGeometry(0.011, 7, 7).scale(0.8, 1.8, 0.8), flameOutM);
    bowFlame.position.y = -0.012; lanBody.add(bowFlame);
    const flameCoreM = new T.MeshBasicMaterial({ color: 0xfff0c2 });
    bowFlameCore = new T.Mesh(new T.SphereGeometry(0.006, 6, 6).scale(0.8, 1.6, 0.8), flameCoreM);
    bowFlameCore.position.y = -0.016; lanBody.add(bowFlameCore);
    bowLight = new T.PointLight(0xffad58, 0, 12, 1.9);
    bowLight.position.y = -0.012; lanBody.add(bowLight);
    bowHalo = new T.Sprite(new T.SpriteMaterial({ map: haloTex(), color: 0xffb866, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false, fog: false }));
    bowHalo.position.y = -0.012; bowHalo.scale.setScalar(0.32); lanBody.add(bowHalo);

    lanSwingGrp.add(lanBody);
    boatGroup.add(lanSwingGrp);

    // (7) 船舷老木桨墩 + 锻铁活桨叉（严丝合缝坐落于 0.38 m 秀雅低矮船舷之上！）
    const lockZ = -0.22;
    const makeLock = (side) => {
      const sL = sectionAtZ(lockZ);
      const x = side * (sL.beam - 0.012);
      const blk = new T.Mesh(new T.BoxGeometry(0.068, 0.130, 0.18), trimMat);
      blk.position.set(x, sL.sheer + 0.045, lockZ); blk.castShadow = true; boatGroup.add(blk);
      const plate = new T.Mesh(new T.BoxGeometry(0.052, 0.010, 0.13), ironMat);
      plate.position.set(x, sL.sheer + 0.112, lockZ); boatGroup.add(plate);
      const sock = new T.Mesh(new T.CylinderGeometry(0.017, 0.019, 0.040, 10), ironMat);
      sock.position.set(x, sL.sheer + 0.132, lockZ); boatGroup.add(sock);
      const swiv = new T.Group();
      swiv.position.set(x, sL.sheer + 0.168, lockZ);
      const pin = new T.Mesh(new T.CylinderGeometry(0.009, 0.010, 0.075, 8), ironMat);
      pin.position.y = -0.048; swiv.add(pin);
      const uRing = new T.Mesh(new T.TorusGeometry(0.030, 0.0068, 8, 16, Math.PI * 1.18).rotateZ(Math.PI * 0.91), ironMat);
      uRing.rotation.y = Math.PI / 2;
      swiv.add(uRing);
      boatGroup.add(swiv);
      return swiv;
    };
    oarLockL = makeLock(-1);
    oarLockR = makeLock(1);

    // 双支手刨桐油木桨（粗麻缠柄、精准枢轴！）
    const L = buildOar(oarWoodL, leatherMat, trimMat, ironMat, ropeMat, -1);
    const R = buildOar(oarWoodR, leatherMat, trimMat, ironMat, ropeMat, 1);
    oarL = L.g; oarGripL = L.grip; oarTipL = L.tip; oarShaftL = L.shaft;
    oarR = R.g; oarGripR = R.grip; oarTipR = R.tip; oarShaftR = R.shaft;
    oarL.rotation.order = 'YXZ';
    oarR.rotation.order = 'YXZ';
    oarL.position.set(-0.665, 0.555, lockZ);
    oarR.position.set(0.665, 0.555, lockZ);
    boatGroup.add(oarL, oarR);

    // (8) 右舷带皮垫的双叉竹竿托架（划船时湘妃竹竿安稳卡在两个托叉上）
    for (const rz of [-0.65, 0.15]) {
      const sr = sectionAtZ(rz);
      const x = sr.beam - 0.11;
      const fork = new T.Mesh(new T.TorusGeometry(0.024, 0.006, 6, 12, Math.PI).rotateZ(Math.PI), leatherMat);
      fork.position.set(x, sr.sheer + 0.085, rz); boatGroup.add(fork);
      const stem = new T.Mesh(new T.CylinderGeometry(0.007, 0.009, 0.08, 6), ironMat);
      stem.position.set(x, sr.sheer + 0.035, rz); boatGroup.add(stem);
    }
    rackAnchor.position.set(0.53, 0.48, -0.22);
    boatGroup.add(rackAnchor);

    // 合批全船静态构件（148+ 零散网格 → ~12 次绘制，同时完整保留双桨、活桨叉与摆动船头提灯的独立运动！）
    R3.mergeStatic(boatGroup, new Set([oarL, oarR, oarLockL, oarLockR, lanSwingGrp, rackAnchor]));

    // 保存全部外观可变材质引用（零重新编译着色器，支持渔市实时切换 4 套古风船舟皮肤！）
    const cm = (wupeng && wupeng.userData && wupeng.userData.mats) || {};
    B._skinMats = {
      hullMat, deckMat, bottomDeckMat, bowDeckMat, bambooMatM, trimMat, clothEdgeM,
      canOut: cm.outMat, canIn: cm.inMat, canHoop: cm.hoopMat, ribbonM: cm.ribbonM,
      bowGlassMat: paperM, bowLight, bowHaloMat: bowHalo.material, tasselM,
    };

    // 系船麻绳（停泊栈桥时连向栈桥左前木桩）
    moorGeo = new T.BufferGeometry().setAttribute('position', new T.BufferAttribute(new Float32Array(13 * 3), 3));
    moorLine = new T.Line(moorGeo, new T.LineBasicMaterial({ color: 0x8a6d4b }));
    R3.scene.add(moorLine);

    boatGroup.position.set(MOOR.x, 0, MOOR.z);
    boatGroup.rotation.y = MOOR.yaw;
    R3.scene.add(boatGroup);
    B.group = boatGroup;
    if (FG.shop && FG.shop.applyAllSkins) FG.shop.applyAllSkins();
  }

  // 实时切换乌篷船 3D 涂装皮肤（仅更新现有 PBR 材质属性，零几何重建、零着色器重编译！）
  B.applySkin = function (skin) {
    const m = B._skinMats;
    if (!m || !skin || !skin.mat) return;
    const s = skin.mat;
    if (m.hullMat && s.hull != null) { m.hullMat.color.setHex(s.hull); if (s.hullRough != null) m.hullMat.roughness = s.hullRough; }
    if (m.deckMat && s.deck != null) m.deckMat.color.setHex(s.deck);
    if (m.bottomDeckMat && s.bottom != null) m.bottomDeckMat.color.setHex(s.bottom);
    if (m.bowDeckMat && s.bowDeck != null) m.bowDeckMat.color.setHex(s.bowDeck);
    if (m.trimMat && s.trim != null) { m.trimMat.color.setHex(s.trim); if (s.trimMetal != null) m.trimMat.metalness = s.trimMetal; if (s.trimRough != null) m.trimMat.roughness = s.trimRough; }
    if (m.bambooMatM && s.mat != null) m.bambooMatM.color.setHex(s.mat);
    if (m.clothEdgeM && s.cloth != null) m.clothEdgeM.color.setHex(s.cloth);
    if (m.canOut && s.canOut != null) { m.canOut.color.setHex(s.canOut); if (s.canRough != null) m.canOut.roughness = s.canRough; }
    if (m.canIn && s.canIn != null) m.canIn.color.setHex(s.canIn);
    if (m.canHoop && s.canHoop != null) m.canHoop.color.setHex(s.canHoop);
    if (m.ribbonM && s.ribbon != null) m.ribbonM.color.setHex(s.ribbon);
    if (m.tasselM && s.ribbon != null) m.tasselM.color.setHex(s.ribbon);
    if (m.bowGlassMat && s.lampPaper != null) { m.bowGlassMat.color.setHex(s.lampPaper); if (s.lampEmissive != null) m.bowGlassMat.emissive.setHex(s.lampEmissive); }
    if (m.bowLight && s.lampLight != null) m.bowLight.color.setHex(s.lampLight);
    if (m.bowHaloMat && s.lampHalo != null) m.bowHaloMat.color.setHex(s.lampHalo);
  };

  // ---------- 3. 航行状态机、自由手划物理（含单桨差速与岸线防搁浅）与自动巡航 ----------
  const V = {
    dest: null, t: 0, dur: 1,
    curve: null, totalLen: 1, sDist: 0,
    // 左右桨独立相位与角度（支持自由转向时左右单桨差速划水！）
    phL: 0, phR: 0, wasDipL: false, wasDipR: false, wasLiftL: false, wasLiftR: false, wasCreak: false,
    wetL: 0, wetR: 0,
    stepPh: 0, wakeT: 0, trailT: 0, scrapeT: 0,
    pos: new T.Vector3(MOOR.x, 0, MOOR.z), yaw: MOOR.yaw,
    vel: 0, yawVel: 0, // 自由划船线速度（m/s）与角速度（rad/s）
    oarK: 0,           // 0 收桨钓鱼 → 1 展桨划行
    strokePh: 0,
    startOrigin: new T.Vector3(),
  };

  // 将世界坐标转换到船体局部坐标，及逆变换（采用精确 matrixWorld，含船体纵摇/横摇，供 rig3/net3 船上 360° 钓鱼与抄网绝对零穿模用！）
  const _invBoatM = new T.Matrix4();
  B.toLocal = function (wp, out) {
    out = out || new T.Vector3();
    if (!boatGroup) return out.copy(wp);
    _invBoatM.copy(boatGroup.matrixWorld).invert();
    return out.copy(wp).applyMatrix4(_invBoatM);
  };
  B.toWorld = function (lp, out) {
    out = out || new T.Vector3();
    if (!boatGroup) return out.copy(lp);
    return out.copy(lp).applyMatrix4(boatGroup.matrixWorld);
  };
  // 船体剖面与防穿模安全包络（含乌篷顶棚包络、船头甲板、船舷与船头渔灯，给定世界点 wp 与半径 pad 严格推出零穿模！）
  B.hullProfile = function (lz) {
    const s = sectionAtZ(lz);
    let deckTop = 0.08;
    if (lz < -1.24) deckTop = s.sheer - 0.02;
    else if (lz > 0.02 && lz < 0.48) deckTop = 0.34;
    else if (lz > 1.14) deckTop = 0.36;
    return { beam: s.beam + 0.05, sheer: s.sheer + 0.04, keel: s.keel, deckTop };
  };
  const _clL = new T.Vector3();
  B.clearHull = function (wp, pad, mode) {
    if (!boatGroup) return false;
    pad = pad || 0.06;
    B.toLocal(wp, _clL);
    const zMin = -2.42 - pad, zMax = 2.02 + pad;
    if (_clL.z < zMin || _clL.z > zMax) return false;
    const pr = B.hullProfile(clamp(_clL.z, -2.35, 1.95));
    const hw = pr.beam + pad;
    if (Math.abs(_clL.x) >= hw) return false;
    // 1) 乌篷黑竹顶棚实体禁入包络（z > 0.28 m）：抄网/网杆/鱼绝不穿入乌篷竹棚！
    const inCanopy = _clL.z > 0.28 - pad && _clL.z < 1.96 + pad;
    const sheerTop = pr.sheer + pad;
    const bowLanZone = _clL.z < -1.62 && _clL.x > -0.06 && _clL.x < 0.46;
    const oarStowZone = !B.freeRow && !B.traveling && Math.abs(_clL.x) > Math.max(0.42, pr.beam - 0.22) && _clL.z > -1.16 && _clL.z < 1.70;
    let topLimit = bowLanZone ? Math.max(sheerTop, 1.24 + pad) : sheerTop;
    if (oarStowZone) topLimit = Math.max(topLimit, (_clL.z > -0.36 && _clL.z < -0.08 ? 0.57 : 0.49) + pad);
    if (inCanopy) topLimit = Math.max(topLimit, 1.24 + pad);
    if (_clL.y >= topLimit) return false;
    // 在开阔中舱上方且处于 'above' 展示模式时：按实测舱底蒲草席顶面（y=0.106 m）与当前高度真实船帮内宽约束，让宽底平兜稳稳落坐于中舱席面上零悬浮、零穿帮！
    const innerHW = halfWidthAt(clamp(_clL.z, -2.35, 1.95), Math.max(0.10, _clL.y)) - 0.036 - pad;
    const inCockpit = _clL.z > -1.16 + pad && _clL.z < 0.20 - pad && Math.abs(_clL.x) < innerHW;
    if (mode === 'above' && inCockpit) {
      const floorLim = Math.max(0.108 + pad, pr.deckTop + pad);
      if (_clL.y >= floorLim) return false;
      _clL.y = floorLim;
      B.toWorld(_clL, wp);
      return true;
    }
    if (mode === 'above' || (_clL.y > pr.sheer - 0.10 && mode !== 'out' && !inCanopy)) {
      _clL.y = topLimit;
    } else {
      const penX = hw - Math.abs(_clL.x);
      const penF = Math.abs(_clL.z - zMin);
      const penB = Math.abs(zMax - _clL.z);
      const penCanF = inCanopy ? Math.abs(_clL.z - (0.28 - pad)) : 1e9;
      if (inCanopy && penCanF <= penX && penCanF < 0.45) {
        _clL.z = 0.28 - pad;
      } else if (penF <= penX && penF <= penB) {
        _clL.z = zMin;
      } else if (penB < penX && penB < penF) {
        _clL.z = zMax;
      } else {
        _clL.x = (_clL.x >= 0 ? 1 : -1) * hw;
      }
    }
    B.toWorld(_clL, wp);
    return true;
  };

  // 按顺序记录连续尾迹轨迹（始终维持新→旧有序队列，供 water3.js 做连续线段凯尔文波浪，彻底消除串珠圆点！）
  const lastWakeP = new T.Vector2(9999, 9999);
  function pushWake(x, z, spd) {
    if (Math.hypot(x - lastWakeP.x, z - lastWakeP.y) < 0.52) return;
    lastWakeP.set(x, z);
    for (let i = WAKE_MAX - 1; i > 0; i--) wakePts[i].copy(wakePts[i - 1]);
    wakePts[0].set(x, z, R3.t, clamp(spd / 4.2, 0.22, 1.40));
    B.wake.count = Math.min(WAKE_MAX, B.wake.count + 1);
  }
  function pushOarEddy(x, z, amp) {
    for (let i = OAR_MAX - 1; i > 0; i--) oarEddies[i].copy(oarEddies[i - 1]);
    oarEddies[0].set(x, z, R3.t, clamp(amp || 0.9, 0.3, 1.4));
    B.wake.eddyCount = Math.min(OAR_MAX, B.wake.eddyCount + 1);
  }
  function pushTrail(x, z) {
    const tr = B.trail;
    if (tr.length) {
      const last = tr[tr.length - 1];
      if (Math.hypot(x - last[0], z - last[1]) < 9) return;
    }
    tr.push([Math.round(x), Math.round(z)]);
    if (tr.length > 420) tr.shift();
  }

  // ---------- 全湖纯水域 A* 网格寻路与严苛水岸围栏（彻底杜绝任何穿陆地/跨半岛航线！）----------
  let navGrid = null;
  const NAV_NX = 180, NAV_NZ = 156;
  function navBounds() { return (FG.land && FG.land.MAP_BOUNDS) || { x0: -620, x1: 620, z0: -820, z1: 240 }; }
  function isObstacleAt(x, z, pad) {
    const p = pad || 2.2;
    // 老栈桥实体框（允许停泊位 (-2.72, -2.55) 及出湾通道，严禁穿越桥身）
    if (x > -1.75 - p * 0.25 && x < 2.25 + p * 0.25 && z > -4.5 && z < 9.0) return true;
    const obs = FG.world && FG.world.obstacles;
    if (obs) {
      for (let i = 0; i < obs.length; i++) {
        const o = obs[i], rr = o.r + p;
        const dx = x - o.x, dz = z - o.z;
        if (dx * dx + dz * dz < rr * rr) return true;
      }
    }
    return false;
  }
  function ensureNavGrid() {
    if (navGrid) return navGrid;
    const land = FG.land, MB = navBounds();
    const cellW = (MB.x1 - MB.x0) / NAV_NX, cellH = (MB.z1 - MB.z0) / NAV_NZ;
    const pass = new Uint8Array(NAV_NX * NAV_NZ);
    const cost = new Float32Array(NAV_NX * NAV_NZ);
    for (let j = 0; j < NAV_NZ; j++) {
      const wz = MB.z0 + (j + 0.5) * cellH;
      for (let i = 0; i < NAV_NX; i++) {
        const wx = MB.x0 + (i + 0.5) * cellW;
        const sd = land && land.lakeSd ? land.lakeSd(wx, wz) : -20;
        const k = j * NAV_NX + i;
        if (sd <= -5.2 && !isObstacleAt(wx, wz, 2.0)) {
          pass[k] = 1;
          // 靠近浅岸/窄湾加轻微软代价，使船天然走宽阔深水航道中央（同时保留完整通达性）
          cost[k] = sd > -14 ? 1.0 + ((sd + 14) / 8.8) * 1.6 : 1.0;
        }
      }
    }
    navGrid = { MB, cellW, cellH, pass, cost };
    return navGrid;
  }
  // 严格校验直线段是否全程位于安全水域（步长 2.4 m，绝不允许任何一点越过水岸线！）
  function isWaterSegment(ax, az, bx, bz, minSd) {
    const land = FG.land;
    if (!land || !land.lakeSd) return true;
    const dist = Math.hypot(bx - ax, bz - az);
    const steps = Math.max(2, Math.ceil(dist / 2.4));
    for (let i = 0; i <= steps; i++) {
      const u = i / steps, x = lerp(ax, bx, u), z = lerp(az, bz, u);
      if (land.lakeSd(x, z) > minSd) return false;
      if (isObstacleAt(x, z, 1.8)) return false;
    }
    return true;
  }
  // 强制将任意世界点推入安全水域内部（用于航线纠偏与双模式每帧水域硬围栏）
  function pushPointToWater(x, z, minSd) {
    const land = FG.land;
    if (!land || !land.lakeSd) return [x, z];
    for (let it = 0; it < 4; it++) {
      const sd = land.lakeSd(x, z);
      if (sd <= minSd) break;
      land.lakeGrad(x, z, grad);
      const pen = sd - minSd + 0.35;
      x -= grad.x * pen; z -= grad.z * pen;
    }
    return [x, z];
  }

  // 构建 100% 纯水域闭环巡航航道（A* 水域网格寻路 + 水域验证拉直 + 样条防越界校正）
  function buildWaterway(fromPos, fromOnBoat, toSpot) {
    const ng = ensureNavGrid();
    const { MB, cellW, cellH, pass, cost } = ng;
    const sx = fromOnBoat ? fromPos.x : MOOR.x, sz = fromOnBoat ? fromPos.z : MOOR.z;
    const ex = toSpot.onBoat ? toSpot.x : MOOR.x, ez = toSpot.onBoat ? toSpot.z : MOOR.z;
    const p0 = new T.Vector3(sx, 0, sz);
    const pEnd = new T.Vector3(ex, 0, ez);

    // 起点/终点若距离近且直连全程纯水，直接平滑出航
    if (isWaterSegment(sx, sz, ex, ez, -6.2)) {
      const mid = new T.Vector3((sx + ex) * 0.5, 0, (sz + ez) * 0.5);
      const curve = new T.CatmullRomCurve3([p0, mid, pEnd], false, 'centripetal', 0.4);
      return { curve, len: Math.max(4, curve.getLength()) };
    }

    const toCell = (wx, wz) => [
      clamp(Math.floor((wx - MB.x0) / cellW), 0, NAV_NX - 1),
      clamp(Math.floor((wz - MB.z0) / cellH), 0, NAV_NZ - 1),
    ];
    const cellPos = (i, j) => [MB.x0 + (i + 0.5) * cellW, MB.z0 + (j + 0.5) * cellH];
    const snapPass = (wx, wz) => {
      const [ci, cj] = toCell(wx, wz);
      if (pass[cj * NAV_NX + ci]) return [ci, cj];
      for (let r = 1; r <= 10; r++) {
        let best = null, bd = Infinity;
        for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
          const ni = ci + di, nj = cj + dj;
          if (ni < 0 || nj < 0 || ni >= NAV_NX || nj >= NAV_NZ) continue;
          if (!pass[nj * NAV_NX + ni]) continue;
          const [px, pz] = cellPos(ni, nj), d = Math.hypot(px - wx, pz - wz);
          if (d < bd) { bd = d; best = [ni, nj]; }
        }
        if (best) return best;
      }
      return [ci, cj];
    };

    // 从老栈桥出发先顺老栈桥湾中轴 (-3.2, -26) 驶出，返港亦顺此入湾
    const startSearchX = !fromOnBoat ? -3.0 : sx, startSearchZ = !fromOnBoat ? -26 : sz;
    const endSearchX = !toSpot.onBoat ? -3.0 : ex, endSearchZ = !toSpot.onBoat ? -26 : ez;
    const [si, sj] = snapPass(startSearchX, startSearchZ);
    const [ei, ej] = snapPass(endSearchX, endSearchZ);
    const sIdx = sj * NAV_NX + si, eIdx = ej * NAV_NX + ei;

    // 二叉堆优先队列 8 邻域 A*（严禁对角穿墙切角！）
    const N = NAV_NX * NAV_NZ;
    const gScore = new Float32Array(N).fill(1e9);
    const came = new Int32Array(N).fill(-1);
    const closed = new Uint8Array(N);
    const heapIdx = [], heapF = [];
    const hPush = (id, f) => {
      let k = heapIdx.length; heapIdx.push(id); heapF.push(f);
      while (k > 0) {
        const p = (k - 1) >> 1;
        if (heapF[p] <= f) break;
        heapIdx[k] = heapIdx[p]; heapF[k] = heapF[p]; k = p;
      }
      heapIdx[k] = id; heapF[k] = f;
    };
    const hPop = () => {
      const top = heapIdx[0];
      const lastId = heapIdx.pop(), lastF = heapF.pop();
      if (heapIdx.length) {
        let k = 0, len = heapIdx.length;
        while (true) {
          let l = k * 2 + 1, r = l + 1, s = k;
          if (l < len && heapF[l] < heapF[s]) s = l;
          if (r < len && heapF[r] < heapF[s]) s = r;
          if (s === k) break;
          heapIdx[k] = heapIdx[s]; heapF[k] = heapF[s]; k = s;
        }
        heapIdx[k] = lastId; heapF[k] = lastF;
      }
      return top;
    };
    const heur = (i, j) => Math.hypot(i - ei, j - ej);
    gScore[sIdx] = 0;
    hPush(sIdx, heur(si, sj));

    const DIRS = [
      [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
      [1, 1, 1.4142], [-1, 1, 1.4142], [1, -1, 1.4142], [-1, -1, 1.4142],
    ];
    let found = false;
    while (heapIdx.length) {
      const cur = hPop();
      if (cur === eIdx) { found = true; break; }
      if (closed[cur]) continue;
      closed[cur] = 1;
      const ci = cur % NAV_NX, cj = (cur / NAV_NX) | 0;
      const cg = gScore[cur];
      for (let d = 0; d < 8; d++) {
        const di = DIRS[d][0], dj = DIRS[d][1];
        const ni = ci + di, nj = cj + dj;
        if (ni < 0 || nj < 0 || ni >= NAV_NX || nj >= NAV_NZ) continue;
        const nIdx = nj * NAV_NX + ni;
        if (closed[nIdx] || !pass[nIdx]) continue;
        // 对角移动必须要求两个正交邻居也都是水域，杜绝贴岸切角！
        if (di !== 0 && dj !== 0 && (!pass[cj * NAV_NX + ni] || !pass[nj * NAV_NX + ci])) continue;
        const ngCost = cg + DIRS[d][2] * (0.5 * (cost[cur] + cost[nIdx]));
        if (ngCost < gScore[nIdx]) {
          gScore[nIdx] = ngCost; came[nIdx] = cur;
          hPush(nIdx, ngCost + heur(ni, nj));
        }
      }
    }

    // 还原网格路径
    const raw = [[sx, sz]];
    if (!fromOnBoat) raw.push([-3.0, -26]);
    if (found) {
      const rev = [];
      for (let c = eIdx; c >= 0; c = came[c]) {
        rev.push(cellPos(c % NAV_NX, (c / NAV_NX) | 0));
        if (c === sIdx) break;
      }
      rev.reverse();
      for (const p of rev) raw.push(p);
    }
    if (!toSpot.onBoat) raw.push([-3.0, -26]);
    raw.push([ex, ez]);

    // 视线水域拉直（String-Pulling）：只有整段 100% 满足 lakeSd <= -6.2 才合并节点，形成优雅自然的曲线航道
    const pulled = [raw[0]];
    let anchor = 0;
    while (anchor < raw.length - 1) {
      let far = raw.length - 1;
      for (; far > anchor + 1; far--) {
        if (isWaterSegment(raw[anchor][0], raw[anchor][1], raw[far][0], raw[far][1], -6.2)) break;
      }
      pulled.push(raw[far]);
      anchor = far;
    }

    // 过长直线段补插中点，避免 Catmull-Rom 过冲把弯道甩到岸边
    const dense = [pulled[0]];
    for (let i = 1; i < pulled.length; i++) {
      const a = pulled[i - 1], b = pulled[i], d = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const nSub = Math.max(1, Math.ceil(d / 34));
      for (let k = 1; k <= nSub; k++) dense.push([lerp(a[0], b[0], k / nSub), lerp(a[1], b[1], k / nSub)]);
    }
    const pts = dense.map(([x, z]) => {
      const [wx, wz] = pushPointToWater(x, z, -5.8);
      return new T.Vector3(wx, 0, wz);
    });
    // 保证头尾精准落位
    pts[0].copy(p0);
    pts[pts.length - 1].copy(pEnd);

    // 样条终检：采样 120 点验证绝无任何一点压岸，如有轻微弯道偏移立刻插入向水内纠偏锚点
    let curve = new T.CatmullRomCurve3(pts, false, 'centripetal', 0.35);
    const land = FG.land;
    if (land && land.lakeSd) {
      const fixed = [];
      const NS = Math.max(24, Math.min(140, Math.ceil(curve.getLength() / 8)));
      for (let i = 0; i <= NS; i++) {
        const pt = curve.getPointAt(i / NS);
        if (i > 0 && i < NS && land.lakeSd(pt.x, pt.z) > -5.2) {
          const [fx, fz] = pushPointToWater(pt.x, pt.z, -6.2);
          pt.set(fx, 0, fz);
        }
        fixed.push(pt);
      }
      curve = new T.CatmullRomCurve3(fixed, false, 'centripetal', 0.25);
    }
    return { curve, len: Math.max(4, curve.getLength()) };
  }
  B._buildWaterway = buildWaterway;

  // 把玩家视角/锚点同步到船内坐姿位置
  function syncOriginToBoat(heave) {
    const sx = V.pos.x + Math.sin(V.yaw) * SEAT_Z;
    const sz = V.pos.z + Math.cos(V.yaw) * SEAT_Z;
    B.eyeOffY = BOAT_EYE_OFF + heave;
    R3.origin.set(sx, B.eyeOffY, sz);
    R3.heading = V.yaw;
  }

  function finishArrival() {
    const dest = V.dest || SPOTS[0];
    B.spotId = dest.id;
    B.nearSpotId = dest.id;
    B.discovered[dest.id] = true;
    B.onBoard = !!dest.onBoat;
    B.traveling = false;
    B.freeRow = false;
    B.phase = 'idle';
    B.boosting = false;
    B.stowing = 0;
    B.oarPose.on = 0;
    V.oarK = 0; V.vel = 0; V.yawVel = 0;
    if (B.onBoard) {
      V.pos.set(dest.x, 0, dest.z);
      V.yaw = dest.yaw || 0;
      syncOriginToBoat(0);
    } else {
      V.pos.set(MOOR.x, 0, MOOR.z);
      V.yaw = MOOR.yaw;
      B.eyeOffY = 0;
      R3.origin.set(0, 0, 0);
      R3.heading = 0;
    }
    if (FG.game) {
      FG.game.busy = false;
      FG.game.zNear = B.onBoard ? 3.4 : 4.6;
    }
    if (FG.rig) {
      FG.rig.dynInit = false;
      if (FG.rig.net && FG.rig.net.on) { FG.rig.net.on = false; FG.rig.net.vis = false; FG.rig.net.relT = -1; FG.rig.bodyOff.set(0, 0, 0); if (FG.rig.fishB) FG.rig.fishB.gone = true; }
    }
    if (FG.audio) FG.audio.play('boatStep', 0.5);
    FG.water.rippleXZ(V.pos.x, V.pos.z, 1.3, 1.5, 0.7);
    if (FG.ui) {
      FG.ui.toast(`已抵达 ${dest.icon} ${dest.name} · 可直接下竿或按 E 自由划船`, 'good');
      FG.ui.tick();
    }
    B.navDest = null; B.navPath = null; B.navWarn = null;
    FG.emit('spot', dest);
  }

  // 统一 TLA+ 门控：校验当前是否允许从垂钓/静立切入划船、巡航或靠岸（消除 INV-1/4/5/6/8 全部竞态违例）
  function canBoardOrDepart(allowFreeRow, ignoreModal) {
    const g = FG.game;
    if (g && g.state === 'title') return false;
    if (!ignoreModal && FG.ui && FG.ui.modal) return false;
    if (FG.rig && FG.rig.net && FG.rig.net.on) {
      if (FG.ui) FG.ui.toast('请等待放鱼回水后再行船', 'bad');
      return false;
    }
    if (g && g.busy && !(allowFreeRow && B.freeRow)) {
      if (FG.ui) FG.ui.toast('当前动作尚未结束，请稍候', 'bad');
      return false;
    }
    if (g && g.state !== 'idle' && g.state !== 'waiting') {
      if (FG.ui) FG.ui.toast('请先完成当前起鱼后再行船', 'bad');
      return false;
    }
    if (g && g.state === 'waiting') { g.bob.out = false; g.state = 'idle'; g.down = false; }
    if (g) { g.down = false; g.landDur = 2.9; }
    return true;
  }

  // 一键在「栈桥 ↔ 登舟自由划船」或「船上自由划船 ↔ 原地停舟钓鱼」之间切换（快捷键 E 或 HUD 按钮）
  B.toggleFreeRow = function () {
    const g = FG.game;
    if (g && g.state === 'title') return false;
    if (FG.ui && FG.ui.modal) return false;
    if (B.traveling) {
      // 自动巡航途中按 E / 方向键 → 立刻切换为自由手划接管，并保留目标钓点与推荐航线供偏航提醒！
      if (B.phase === 'rowing') {
        B.navDest = V.dest || null;
        B.navPath = V.curve ? V.curve.getPoints(28).map((p) => [p.x, p.z]) : null;
        B.traveling = false;
        B.freeRow = true;
        B.phase = 'free';
        B.boosting = false;
        V.vel = Math.min(B.speed || 3.4, 3.8); V.yawVel = 0;
        if (g) g.busy = true;
        if (FG.ui) { FG.ui.toast(B.navDest ? `已接管双桨 · 可沿浅青航线划向 ${B.navDest.name}` : '已接管双桨 · WASD/方向键自由划船看风景'); FG.ui.tick(); }
        return true;
      }
      return false;
    }
    if (B.onBoard && B.freeRow) {
      // 自由划船中 → 停桨稳船，原地朝当前船头方向钓鱼！
      B.freeRow = false;
      B.phase = 'idle';
      B.boosting = false;
      B.navWarn = null;
      V.vel *= 0.25; V.yawVel = 0;
      if (g) { g.busy = false; g.down = false; g.zNear = 3.4; }
      if (FG.rig) FG.rig.dynInit = false;
      const eco = B.ecoAt(V.pos.x, V.pos.z);
      B.spotId = eco.nearest.id;
      if (FG.ui) {
        const dep = FG.land && FG.land.depth ? FG.land.depth(V.pos.x, V.pos.z).toFixed(1) : '3.0';
        FG.ui.toast(`停桨下竿 · ${eco.nearest.icon} ${eco.nearest.name}（水深 ${dep} m）`, 'good');
        FG.ui.tick();
      }
      return true;
    }
    if (!canBoardOrDepart(false, false)) return false;

    if (!B.onBoard) {
      // 站在老栈桥 → 登舟并直接进入自由划船漫游！
      V.dest = null;
      B.traveling = true;
      B.freeRow = true;
      B.phase = 'boarding';
      V.t = 0; V.stepPh = 0; V.boardSplash = false;
      if (g) g.busy = true;
      if (FG.ui) FG.ui.toast(R3.isMobile ? '登舟解缆 · 左下舵盘划船游湖（前推加速），点右下角停桨下竿' : '登舟解缆 · WASD/方向键自由游湖，按 E 随时停桨钓鱼');
      return true;
    }
    // 船上停泊钓鱼中 → 收起竹竿、起桨自由划船！
    B.freeRow = true;
    B.phase = 'free';
    V.vel = 0; V.yawVel = 0;
    if (g) g.busy = true;
    if (FG.audio) FG.audio.play('creak', 0.4);
    if (FG.ui) { FG.ui.toast(R3.isMobile ? '起桨启程 · 左下舵盘自由划船，点右下角停桨下竿' : '起桨启程 · WASD/方向键环湖漫游，按 E 停桨下竿'); FG.ui.tick(); }
    return true;
  };

  // 靠回老栈桥下船登桥（在栈桥 22 m 内一键上岸；受完整 TLA+ 状态门控保护）
  B.dockAtPier = function () {
    if (B.traveling) return false;
    if (!B.canDockPier()) return B.goTo('pier');
    if (!canBoardOrDepart(true, false)) return false;
    V.dest = SPOTS[0];
    B.freeRow = false;
    B.traveling = true;
    B.phase = 'disembarking';
    B.boosting = false;
    B.navWarn = null;
    V.t = 0; V.stepPh = 0;
    if (FG.game) FG.game.busy = true;
    if (FG.ui) FG.ui.toast('靠岸系缆 · 踏上静水老栈桥');
    return true;
  };

  // 从航图发起自动巡航前往指定钓点（途中可随时按方向键接管手划）
  B.goTo = function (spotId) {
    const dest = B.byId(spotId);
    if (!dest) return false;
    if (B.traveling) return false;
    if (dest.id === B.spotId && !B.freeRow && !dest.onBoat === !B.onBoard) return false;
    if (!canBoardOrDepart(true, true)) return false;
    const g = FG.game;
    const w = buildWaterway(V.pos, B.onBoard, dest);
    V.dest = dest;
    B.navDest = dest;
    B.navPath = w.curve ? w.curve.getPoints(28).map((p) => [p.x, p.z]) : null;
    V.curve = w.curve;
    V.totalLen = Math.max(10, w.len);
    V.sDist = 0;
    V.t = 0;
    V.phL = V.phR = 0; V.wasDipL = V.wasDipR = V.wasLiftL = V.wasLiftR = V.wasCreak = false;
    V.stepPh = 0; V.wakeT = 0;
    V.startOrigin.copy(R3.origin);
    B.traveling = true;
    B.freeRow = false;
    B.boosting = false;
    B.navWarn = null;
    if (g) g.busy = true;
    if (!B.onBoard && dest.onBoat) {
      B.phase = 'boarding';
      if (FG.ui) FG.ui.toast(`登舟启程 · 巡航前往 ${dest.name}`);
    } else {
      B.phase = 'rowing'; B.onBoard = true;
      if (FG.ui) FG.ui.toast(`起桨出发 · 巡航前往 ${dest.name}`);
    }
    return true;
  };

  B.boost = function (on) { B.boosting = !!(on && (B.traveling || B.freeRow)); };
  B.skip = function () { if (B.traveling && V.dest) { B.boosting = false; B.navWarn = null; finishArrival(); } };
  B.progress = function () {
    if (!B.traveling || !V.dest) return null;
    const frac = B.phase === 'boarding' ? 0.04 : B.phase === 'disembarking' ? 0.98 : clamp(V.sDist / V.totalLen, 0.04, 0.97);
    const distLeft = B.phase === 'disembarking' ? 0 : Math.max(0, Math.round(V.totalLen - V.sDist));
    return { destName: V.dest.name, destIcon: V.dest.icon, phase: B.phase, frac, distLeft, boosting: B.boosting };
  };

  // ---------- 4. 初始化 ----------
  const qBoatW = new T.Quaternion(), qHandLoc = new T.Quaternion(), eHandLoc = new T.Euler(0, 0, 0, 'YXZ');
  const vGripLoc = new T.Vector3(), vForeLoc = new T.Vector3(), vFwdW = new T.Vector3();
  const vShLoc = new T.Vector3(), vWrLoc = new T.Vector3(), vToC = new T.Vector3(), vPole = new T.Vector3(), vElLoc = new T.Vector3();
  function exportOarPose() {
    boatGroup.getWorldQuaternion(qBoatW);
    const lean = B.oarPose.lean || 0;
    const exportGrip = (gripObj, oarObj, side, dst) => {
      gripObj.getWorldPosition(dst.P);
      // 真实双桨平腕握姿：沿木桨杆中心轴线 (-side, 0, 0) 导出 dst.ax，
      // 再按与 hands3 二骨骼 IK (a=0.32, b=0.27) 完全同构的实时肘→腕前臂方向动态解算“零折腕”掌心法向 dst.pn！
      eHandLoc.set(0, oarObj.rotation.y, oarObj.rotation.z, 'YXZ');
      qHandLoc.setFromEuler(eHandLoc);
      qOar.copy(qBoatW).multiply(qHandLoc);
      dst.ax.set(-side, 0, 0).applyQuaternion(qOar).normalize();
      vGripLoc.copy(gripObj.position).applyQuaternion(qHandLoc).add(oarObj.position);
      vShLoc.set(0.21 * side, 0.83 - Math.abs(lean) * 0.012, SEAT_Z + 0.04 - lean * 0.085);
      vWrLoc.set(vGripLoc.x, vGripLoc.y + 0.032, vGripLoc.z + 0.055);
      const a = 0.32, b = 0.27;
      vToC.copy(vWrLoc).sub(vShLoc);
      const d = Math.min(a + b - 0.005, Math.max(0.12, vToC.length()));
      vToC.normalize();
      const cosA = clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1);
      const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
      // 放松微展双肘（外展 ~42°、略沉于腕下），与 hands3 划桨肘部代价函数完全同源
      vPole.set(0.68 * side, -0.72, 0.14).normalize();
      vPole.addScaledVector(vToC, -vPole.dot(vToC));
      if (vPole.lengthSq() < 1e-6) vPole.set(0, -1, 0); else vPole.normalize();
      vElLoc.copy(vShLoc).addScaledVector(vToC, cosA * a).addScaledVector(vPole, sinA * a);
      vForeLoc.copy(vWrLoc).sub(vElLoc);
      if (vForeLoc.lengthSq() < 1e-6) vForeLoc.set(0, 0, -1); else vForeLoc.normalize();
      vFwdW.copy(vForeLoc).applyQuaternion(qBoatW);
      vFwdW.addScaledVector(dst.ax, -vFwdW.dot(dst.ax));
      if (vFwdW.lengthSq() < 1e-6) vFwdW.set(0, 0, -1).applyQuaternion(qBoatW); else vFwdW.normalize();
      // 左手 (side=-1, hand=-1) 与右手 (side=+1, hand=+1) 统一正交公式：dst.pn = (dst.ax × vFwdW) * side → 掌心稳贴桨柄上缘！
      dst.pn.crossVectors(dst.ax, vFwdW).multiplyScalar(side).normalize();
      const fDrop = clamp(oarObj.rotation.x, 0, 0.75) * 0.12;
      if (fDrop > 1e-4) dst.pn.addScaledVector(vFwdW, -fDrop).normalize();
      dst.pn.addScaledVector(dst.ax, -dst.pn.dot(dst.ax)).normalize();
      dst.up.crossVectors(dst.ax, dst.pn).normalize();
      vAx.copy(dst.ax); vPn.copy(dst.pn); vUp.copy(dst.up);
      dst.mat.makeBasis(vAx, vPn, vUp).setPosition(dst.P);
    };
    exportGrip(oarGripL, oarL, -1, B.oarPose.L);
    exportGrip(oarGripR, oarR, 1, B.oarPose.R);
    B.oarPose.radius = 0.0158;
    B.oarPose.ready = true;
  }

  B.init = function () {
    buildBoat();
    // 启动时预导出一次木桨局部刚体握点，使 hands3 在加载界面即完成握桨蒙皮贴合求解（首次划桨 0 ms 零卡顿！）
    const zc = { sweep: 0, dip: 0, feather: 0 };
    applyOars(1, zc, zc);
    boatGroup.updateMatrixWorld(true);
    exportOarPose();
    applyOars(0, zc, zc);
    boatGroup.updateMatrixWorld(true);
  };

  // ---------- 5. 四相划桨机构 + 铸铜活桨叉联动 + 左右单桨差速 + 精确防搁浅碰撞 ----------
  const tmpP = new T.Vector3(), tmpT = new T.Vector3(), tmpW = new T.Vector3();
  const qOar = new T.Quaternion(), mOar = new T.Matrix4(), vAx = new T.Vector3(), vPn = new T.Vector3(), vUp = new T.Vector3();
  const grad = { x: 0, z: 0 };

  // 3A 级 C∞ 连续椭圆谐波划桨运动学（彻底告别分段折角顿挫！入水—拉水—提桨羽化—回桨连贯如流水画椭圆，腰背前倾同步联动！）
  function evalOarCycle(ph, effort) {
    const absE = Math.abs(effort);
    if (absE < 0.04) {
      // 轻漂滑行：桨叶平悬水面上方随波轻晃，双臂自然放松呼吸
      return { sweep: 0.025 * Math.sin(R3.t * 1.25), dip: 0.11 + 0.018 * Math.sin(R3.t * 1.38), feather: 0.48, thrust: 0, inWater: false };
    }
    const dir = effort >= 0 ? 1 : -1;
    const th = ph * Math.PI * 2 - 0.55;
    const c1 = Math.cos(th), s1 = Math.sin(th), c2 = Math.cos(2 * th), s2 = Math.sin(2 * th);
    const amp = 0.55 + 0.45 * absE;
    // 水平摆幅 [-0.22..+0.22] 与入水下探 [-0.25..+0.14] 构成 C∞ 连续椭圆环路（拉水稳深、回桨轻滑）
    const sweep = (-0.212 * c1 - 0.020 * s2) * dir * amp;
    const dip = -0.055 - 0.182 * s1 + 0.022 * c2;
    const feather = smooth(clamp((dip + 0.035) / 0.165, 0, 1)) * 0.66;
    const inWater = dip < -0.06;
    const drivePulse = Math.pow(Math.max(0, s1), 1.45);
    const thrust = (0.24 + 1.42 * drivePulse) * dir * absE;
    return { sweep, dip, feather, thrust, inWater };
  }

  function applyOars(k, cL, cR) {
    // k=0 顺低船舷内侧平收，k=1 展入锻铁活桨叉（严丝合缝匹配 0.38 m 低帮秀雅乌篷船！）
    const lockZ = -0.22;
    oarL.position.set(lerp(-0.56, -0.665, k), lerp(0.44, 0.555, k), lerp(-0.26, lockZ, k));
    oarR.position.set(lerp(0.56, 0.665, k), lerp(0.44, 0.555, k), lerp(-0.26, lockZ, k));

    const yL = lerp(1.55, cL.sweep, k);
    const zL = lerp(-0.04, -cL.dip, k);
    const xL = lerp(0.4, cL.feather * 0.78, k);
    oarL.rotation.set(xL, yL, zL, 'YXZ');

    const yR = lerp(-1.55, -cR.sweep, k);
    const zR = lerp(0.04, cR.dip, k);
    const xR = lerp(0.4, cR.feather * 0.78, k);
    oarR.rotation.set(xR, yR, zR, 'YXZ');

    // 活桨叉同步偏航角（收桨时回正顺船舷）
    if (oarLockL) oarLockL.rotation.y = lerp(0, cL.sweep, k);
    if (oarLockR) oarLockR.rotation.y = lerp(0, -cR.sweep, k);
  }

  function emitOarFX(side, tip, ph, eff, dt) {
    const absE = Math.abs(eff);
    if (absE < 0.08) return;
    const isL = side < 0;
    const dipFlag = isL ? 'wasDipL' : 'wasDipR', liftFlag = isL ? 'wasLiftL' : 'wasLiftR';
    if (ph >= 0.15 && ph < 0.30 && !V[dipFlag]) {
      V[dipFlag] = true; V[liftFlag] = false;
      if (isL || Math.abs(V.phL - V.phR) > 0.18) {
        if (FG.audio) FG.audio.play('oar', clamp(0.45 + 0.35 * absE, 0.3, 0.9), side * 0.45);
      }
      boatGroup.updateMatrixWorld(true);
      tip.getWorldPosition(tmpW);
      FG.water.rippleXZ(tmpW.x, tmpW.z, 1.15 + 0.35 * absE, 1.75, 1.05 * absE);
      pushOarEddy(tmpW.x, tmpW.z, 1.05 * absE);
      if (FG.fx3) FG.fx3.splashXZ && FG.fx3.splashXZ(tmpW.x, tmpW.z, 0.28 * absE);
      if (isL) V.wetL = 1; else V.wetR = 1;
    }
    if (ph >= 0.32 && ph < 0.54 && Math.random() < dt * 9 * absE) {
      // 拉水过程中桨叶搅出持续微涡涟漪与白沫涡心
      boatGroup.updateMatrixWorld(true);
      tip.getWorldPosition(tmpW);
      FG.water.rippleXZ(tmpW.x, tmpW.z, 0.72, 1.25, 0.62 * absE);
      pushOarEddy(tmpW.x, tmpW.z, 0.85 * absE);
      if (isL) V.wetL = 1; else V.wetR = 1;
    }
    if (ph >= 0.55 && ph < 0.72 && !V[liftFlag]) {
      V[liftFlag] = true;
      boatGroup.updateMatrixWorld(true);
      tip.getWorldPosition(tmpW);
      FG.water.rippleXZ(tmpW.x, tmpW.z, 0.95, 1.35, 0.72 * absE);
      pushOarEddy(tmpW.x, tmpW.z, 0.75 * absE);
      if (FG.fx3) {
        for (let d = 0; d < 9; d++) {
          FG.fx3.drop(
            tmpW.x + (Math.random() - 0.5) * 0.28, 0.14 + Math.random() * 0.24, tmpW.z + (Math.random() - 0.5) * 0.28,
            (Math.random() - 0.5) * 0.85, 0.48 + Math.random() * 0.82, (Math.random() - 0.5) * 0.85,
            0.008 + Math.random() * 0.008
          );
        }
      }
    }
    if (ph >= 0.76) {
      V[dipFlag] = false;
      if (isL && !V.wasCreak) { V.wasCreak = true; if (FG.audio) FG.audio.play('creak', 0.32); }
    } else if (ph < 0.2) {
      if (isL) V.wasCreak = false;
    }
  }

  // 岸线/孤岛/桥墩顺滑水域围栏碰撞解算（更贴近真实岸线 -2.5 m，切向滑行不卡死，并输出搁浅/避障提醒！）
  function resolveBoatCollision(nx, nz, dt) {
    const land = FG.land;
    let x = nx, z = nz, bumpedShore = false, bumpedObs = false;
    let normX = 0, normZ = 0; // 指向深水开阔方向
    // 1) 地形岸线与孤岛边界（同时校验船心 <= -2.5 m 与船首尖端 <= -1.2 m，确保船头尖绝不扎进干草坡里，稳停在清晰浅水岸际！）
    if (land && land.lakeSd) {
      const fxB = -Math.sin(V.yaw), fzB = -Math.cos(V.yaw);
      const minClear = -2.5, minBow = -1.2;
      for (let it = 0; it < 3; it++) {
        const sdC = land.lakeSd(x, z);
        const bx = x + fxB * 2.15, bz = z + fzB * 2.15;
        const sdB = land.lakeSd(bx, bz);
        if (sdC <= minClear && sdB <= minBow) break;
        if (sdB - minBow > sdC - minClear) {
          land.lakeGrad(bx, bz, grad);
          const pen = sdB - minBow + 0.06;
          x -= grad.x * pen * 1.05; z -= grad.z * pen * 1.05;
        } else {
          land.lakeGrad(x, z, grad);
          const pen = sdC - minClear + 0.06;
          x -= grad.x * pen * 1.05; z -= grad.z * pen * 1.05;
        }
        normX = -grad.x; normZ = -grad.z;
        bumpedShore = true;
      }
    }
    // 2) 老栈桥避让盒（防止船横穿老栈桥木桩，左侧留足离岸空间防出港误擦）
    if (x > -1.45 && x < 2.20 && z > -4.5 && z < 8.5) {
      const goL = x < 0.2;
      x = goL ? -1.45 : 2.20;
      normX = goL ? -1 : 1; normZ = 0;
      bumpedObs = true;
    }
    // 2.5) 地标障碍柱/桥墩/暗礁柔和圆碰撞避让（桥洞与牌坊中线畅通直穿）
    const obs = FG.world && FG.world.obstacles;
    if (obs) {
      for (let i = 0; i < obs.length; i++) {
        const o = obs[i], dx = x - o.x, dz = z - o.z, rr = o.r + 0.85;
        const d2 = dx * dx + dz * dz;
        if (d2 < rr * rr && d2 > 1e-6) {
          const d = Math.sqrt(d2), push = rr - d;
          const ux = dx / d, uz = dz / d;
          x += ux * push; z += uz * push;
          normX = ux; normZ = uz;
          bumpedObs = true;
        }
      }
    }
    // 3) 限制在全湖内区范围
    x = clamp(x, -560, 560); z = clamp(z, -760, 120);
    const bumped = bumpedShore || bumpedObs;
    if (bumped) {
      // 顺岸切向滑行并柔和自动偏转船首朝向深水（斜擦湾岸与孤岛丝滑滑开，绝不死卡凹湾！）
      const fx = -Math.sin(V.yaw), fz = -Math.cos(V.yaw);
      const rx = -fz, rz = fx;
      const headOn = Math.max(0, -(fx * normX + fz * normZ)); // 1=迎头顶岸, 0=平行贴岸
      const damp = 1 - dt * (0.25 + 2.1 * headOn);
      V.vel *= clamp(damp, 0.50, 0.99);
      if (headOn < 0.88 && Math.abs(V.vel) > 0.35) {
        const deepSide = (normX * rx + normZ * rz) >= 0 ? -1 : 1; // >0 深水在右 → yaw 减小(右转)
        V.yaw += deepSide * 0.52 * dt * (1 - headOn * 0.5);
      }
      V.scrapeT -= dt;
      if (V.scrapeT <= 0 && (Math.abs(V.vel) > 0.35 || headOn > 0.45)) {
        V.scrapeT = 1.0;
        if (FG.audio) FG.audio.play('boatStep', 0.38);
      }
      // 粘性搁浅计时器（1.7 秒防闪烁）：避免下帧退回 -2.56 m 后警告立刻消失导致玩家看不到搁浅提示！
      V.groundHold = 1.7;
      V.groundKind = bumpedShore ? 'shore' : 'obs';
      V.groundNormX = normX; V.groundNormZ = normZ;
    }
    V.lastBump = bumpedShore ? 'shore' : bumpedObs ? 'obs' : '';
    V.bumpNormX = normX; V.bumpNormZ = normZ;
    return [x, z];
  }

  B.update = function (dt) {
    if (!boatGroup) return;
    const t = R3.t, wind = 0.25 + env.p.wind * (env.gust || 1), storm = env.p.storm || 0;
    // 结合真实 3D 水面涌浪高度（暴风雨时船随大浪明显起伏纵摇横摇，晴天轻柔微晃）
    let waveHeave, waveRoll, wavePitch;
    if (FG.water && FG.water.waveHeight) {
      const wh = FG.water.waveHeight;
      const fx = -Math.sin(V.yaw), fz = -Math.cos(V.yaw), rx = -fz, rz = fx;
      const hC = wh(V.pos.x, V.pos.z, t);
      const hF = wh(V.pos.x + fx * 1.6, V.pos.z + fz * 1.6, t);
      const hB = wh(V.pos.x - fx * 1.4, V.pos.z - fz * 1.4, t);
      const hL = wh(V.pos.x - rx * 0.65, V.pos.z - rz * 0.65, t);
      const hR = wh(V.pos.x + rx * 0.65, V.pos.z + rz * 0.65, t);
      waveHeave = hC * 0.85 + (0.014 * Math.sin(t * 1.45) + 0.007 * Math.sin(t * 2.35 + 1.1)) * (0.55 + 0.45 * wind);
      wavePitch = clamp((hF - hB) / 3.0 * 0.72, -0.11, 0.11) + 0.009 * Math.sin(t * 1.65 + 2.0) * (0.6 + 0.4 * wind);
      waveRoll = clamp((hL - hR) / 1.3 * 0.58, -0.12, 0.12) + 0.014 * Math.sin(t * 1.25 + 0.6) * (0.6 + 0.5 * wind + 0.4 * storm);
    } else {
      waveHeave = (0.020 * Math.sin(t * 1.45) + 0.011 * Math.sin(t * 2.35 + 1.1)) * (0.65 + 0.55 * wind);
      waveRoll = (0.020 * Math.sin(t * 1.25 + 0.6) + 0.009 * Math.cos(t * 2.1)) * (0.65 + 0.6 * wind);
      wavePitch = (0.013 * Math.sin(t * 1.65 + 2.0)) * (0.65 + 0.5 * wind);
    }

    // 同步天气湿润/积雪与桨叶渐干
    boatU.uWet.value = env.wet;
    boatU.uSnow.value = env.snowCover;
    V.wetL = Math.max(0, V.wetL - dt * 0.14);
    V.wetR = Math.max(0, V.wetR - dt * 0.14);
    boatU.uOarWetL.value = V.wetL;
    boatU.uOarWetR.value = V.wetR;

    let extraPitch = 0, extraRoll = 0, extraHeave = 0, rowLook = 0;
    let cL = { sweep: 0, dip: 0.14, feather: 0.5, thrust: 0 }, cR = { sweep: 0, dip: 0.14, feather: 0.5, thrust: 0 };

    if (B.phase === 'boarding') {
      V.t += dt;
      const u = clamp(V.t / 1.85, 0, 1);
      const uMove = smooth(clamp(u / 0.78, 0, 1));
      const stepDip = Math.sin(Math.PI * clamp((u - 0.52) / 0.36, 0, 1));
      extraHeave = -0.092 * stepDip;
      extraRoll = -0.062 * stepDip;
      if (u < 0.62) {
        const prev = V.stepPh; V.stepPh += dt * Math.PI * 2.1;
        if (Math.floor(V.stepPh / Math.PI) > Math.floor(prev / Math.PI) && FG.audio) FG.audio.play('step', 0.6);
      }
      if (!V.boardSplash && u >= 0.60) {
        V.boardSplash = true;
        if (FG.audio) FG.audio.play('boatStep', 0.7);
        FG.water.rippleXZ(MOOR.x, MOOR.z, 1.4, 1.5, 0.75);
      }
      const seatX = MOOR.x + Math.sin(MOOR.yaw) * SEAT_Z, seatZ = MOOR.z + Math.cos(MOOR.yaw) * SEAT_Z;
      B.eyeOffY = lerp(0, BOAT_EYE_OFF, smooth(clamp((u - 0.25) / 0.58, 0, 1))) + extraHeave;
      R3.origin.set(lerp(0, seatX, uMove), B.eyeOffY, lerp(0, seatZ, uMove));
      R3.heading = lerp(0, MOOR.yaw, uMove);
      V.oarK = smooth(clamp((u - 0.58) / 0.38, 0, 1));
      B.stowing = smooth(clamp((u - 0.42) / 0.52, 0, 1));
      B.oarPose.on = V.oarK;
      applyOars(V.oarK, cL, cR);
      if (u >= 1) {
        B.onBoard = true; V.t = 0; V.boardSplash = false;
        if (B.freeRow && !V.dest) {
          B.traveling = false;
          B.phase = 'free';
          V.vel = 0; V.yawVel = 0;
        } else {
          B.phase = 'rowing';
        }
      }
    } else if (B.phase === 'free') {
      // ---- 自由手划漫游模式（WASD / 方向键 / 虚拟摇杆）----
      V.oarK += (1 - V.oarK) * (1 - Math.exp(-dt * 6));
      B.stowing = V.oarK;
      B.oarPose.on = V.oarK;
      const fwdIn = clamp(B.ctrl.fwd, -1, 1);
      const turnIn = clamp(B.ctrl.turn, -1, 1); // -1 左转(A), +1 右转(D)
      const boost = B.ctrl.boost || B.boosting;

      // 左右单桨差速分配：左转时右桨深划 + 左桨轻拖/微反划，真实拟真划船手感！
      let effL = clamp(fwdIn + turnIn * 0.85, -1, 1);
      let effR = clamp(fwdIn - turnIn * 0.85, -1, 1);
      if (Math.abs(fwdIn) < 0.05 && Math.abs(turnIn) > 0.05) {
        effL = turnIn * 0.78;
        effR = -turnIn * 0.78;
      }
      const boostK = boost ? 1.48 : 1.0;
      // 悠然手划桨频：常规约 2.8 秒一桨，按 Shift 快划约 1.9 秒一桨，告别快艇感！
      const cadL = Math.abs(effL) > 0.05 ? (0.31 + 0.08 * Math.abs(effL)) * boostK : 0;
      const cadR = Math.abs(effR) > 0.05 ? (0.31 + 0.08 * Math.abs(effR)) * boostK : 0;
      if (cadL > 0) V.phL = (V.phL + dt * cadL) % 1;
      if (cadR > 0) V.phR = (V.phR + dt * cadR) % 1;
      // 双桨同向时温柔同步相位，划起来齐整优美
      if (effL * effR > 0.15) {
        let dp = V.phL - V.phR;
        if (dp > 0.5) dp -= 1; if (dp < -0.5) dp += 1;
        V.phR = (V.phR + dp * Math.min(1, dt * 3.5) + 1) % 1;
      }

      cL = evalOarCycle(V.phL, effL);
      cR = evalOarCycle(V.phR, effR);
      applyOars(V.oarK, cL, cR);

      // 顺滑悠然木舟划行物理：边转向边前进（W+A / W+D）亦保持流畅滑行不掉速，起步跟手无阻滞！
      const avgThrust = (cL.thrust + cR.thrust) * 0.5;
      const diffTorque = (cR.thrust - cL.thrust) * 0.5; // 右桨用力 → 船头左偏（+yaw）
      const maxSpd = boost ? 6.6 : 4.0;
      const baseGlide = Math.abs(fwdIn) > 0.05 ? fwdIn * 0.68 : 0;
      const targetV = clamp(baseGlide + avgThrust * 0.48, -1.05, 1.18) * maxSpd;
      const pulling = Math.abs(avgThrust) > 0.30;
      const accel = Math.abs(fwdIn) > 0.05 ? (pulling ? 3.8 : 2.15) : 0.45;
      V.vel += (targetV - V.vel) * (1 - Math.exp(-dt * accel));
      const targetYawV = -turnIn * (boost ? 1.02 : 0.78) + diffTorque * 0.14;
      V.yawVel += (targetYawV - V.yawVel) * (1 - Math.exp(-dt * 5.0));
      V.yaw += V.yawVel * dt;
      while (V.yaw > Math.PI) V.yaw -= Math.PI * 2;
      while (V.yaw < -Math.PI) V.yaw += Math.PI * 2;

      const fx = -Math.sin(V.yaw), fz = -Math.cos(V.yaw);
      const [nx, nz] = resolveBoatCollision(V.pos.x + fx * V.vel * dt, V.pos.z + fz * V.vel * dt, dt);
      V.pos.x = nx; V.pos.z = nz;
      B.speed = Math.abs(V.vel);

      // 常驻防闪烁浅滩搁浅 / 触碰障碍 / 偏航智能提醒（无论前进/倒桨/转向或漂流触岸均清晰提示！）
      V.warnToastT = Math.max(0, (V.warnToastT || 0) - dt);
      V.groundHold = Math.max(0, (V.groundHold || 0) - dt);
      const land = FG.land;
      const curSd = land && land.lakeSd ? land.lakeSd(V.pos.x, V.pos.z) : -30;
      const curDep = land && land.depth ? land.depth(V.pos.x, V.pos.z) : 5;
      let navLvl = '', navMsg = '';
      if (V.groundHold > 0 || curSd > -3.4) {
        const rx = -fz, rz = fx;
        let gnx = V.groundNormX || 0, gnz = V.groundNormZ || 0;
        if (V.groundHold <= 0 && land && land.lakeGrad) {
          land.lakeGrad(V.pos.x, V.pos.z, grad);
          gnx = -grad.x; gnz = -grad.z;
        }
        const turnRight = (gnx * rx + gnz * rz) > 0;
        const escDir = R3.isMobile ? (turnRight ? '向右打舵' : '向左打舵') : (turnRight ? 'D 右转' : 'A 左转');
        const revHint = R3.isMobile ? '后拉倒桨' : 'S 倒桨';
        navLvl = 'alert';
        navMsg = V.groundHold > 0 && V.groundKind === 'obs'
          ? `⚠️ 船身触碰礁石/桥墩！请${escDir}或${revHint}绕开`
          : `⚠️ 浅滩搁浅（水深 ${curDep.toFixed(1)} m）！请${escDir}或${revHint}退回深水`;
        if (V.warnToastT <= 0 && (V.lastBump || curSd > -2.9)) {
          V.warnToastT = 3.6;
          if (FG.ui) FG.ui.toast(navMsg, 'bad');
        }
      } else {
        const sdAhead = land && land.lakeSd ? land.lakeSd(V.pos.x + fx * 12, V.pos.z + fz * 12) : -30;
        if (sdAhead > -3.0 && V.vel > 0.35) {
          land.lakeGrad(V.pos.x + fx * 8, V.pos.z + fz * 8, grad);
          const rx = -fz, rz = fx;
          const turnRight = (-grad.x * rx - grad.z * rz) > 0;
          navLvl = 'warn';
          navMsg = `⚠️ 前方浅滩（水深 ${curDep.toFixed(1)} m），建议按 ${turnRight ? 'D 右转' : 'A 左转'} 避开搁浅或按 E 停桨下竿`;
        } else if (B.navDest) {
          const dtx = B.navDest.x - V.pos.x, dtz = B.navDest.z - V.pos.z, distT = Math.hypot(dtx, dtz);
          if (distT < 34) {
            if (FG.ui) FG.ui.toast(`已抵达目标水域 · ${B.navDest.icon} ${B.navDest.name}，按 E 即可停桨下竿`, 'good');
            B.navDest = null; B.navPath = null;
          } else {
            // 若有推荐纯水路径则对准前方约 45 m 航路点，否则直指目标钓点
            let wx = B.navDest.x, wz = B.navDest.z;
            if (B.navPath && B.navPath.length > 1) {
              let bestI = 0, bestD = 1e9;
              for (let i = 0; i < B.navPath.length; i++) {
                const d2 = Math.hypot(B.navPath[i][0] - V.pos.x, B.navPath[i][1] - V.pos.z);
                if (d2 < bestD) { bestD = d2; bestI = i; }
              }
              const lookI = Math.min(B.navPath.length - 1, bestI + 2);
              wx = B.navPath[lookI][0]; wz = B.navPath[lookI][1];
            }
            const dirX = wx - V.pos.x, dirZ = wz - V.pos.z;
            const dl = Math.hypot(dirX, dirZ) || 1;
            const dotF = (fx * dirX + fz * dirZ) / dl;
            const rx = -fz, rz = fx;
            const crossR = (rx * dirX + rz * dirZ) / dl;
            const angErr = Math.atan2(crossR, dotF); // >0 目标在右, <0 目标在左
            if (Math.abs(angErr) > 0.78 && B.speed > 0.45) {
              navLvl = 'warn';
              const turnDir = angErr > 0 ? 'D 右转' : 'A 左转';
              navMsg = `🧭 已偏离前往 ${B.navDest.icon}${B.navDest.name} 航向（剩余 ${Math.round(distT)} m），建议按 ${turnDir} 修正`;
              if (V.warnToastT <= 0) {
                V.warnToastT = 6.5;
                if (FG.ui) FG.ui.toast(navMsg);
              }
            } else {
              navMsg = `🧭 航向良好 · 距 ${B.navDest.icon} ${B.navDest.name} 约 ${Math.round(distT)} m · 按 E 停桨钓鱼 · V 打开航图`;
            }
          }
        }
      }
      B.navWarn = { level: navLvl, msg: navMsg };

      const surge = (Math.abs(cL.thrust) + Math.abs(cR.thrust)) * 0.5;
      extraPitch = (0.018 * surge - 0.006) * V.oarK + clamp(V.vel * 0.003, -0.015, 0.024);
      extraRoll = clamp(-V.yawVel * 0.048, -0.055, 0.055) + (cL.dip - cR.dip) * 0.022;
      extraHeave = -0.010 * surge;
      rowLook = -0.10 * V.oarK; // 略微开阔平视，既看风景又见双桨与船头甲板
      syncOriginToBoat(waveHeave + extraHeave);

      emitOarFX(-1, oarTipL, V.phL, effL, dt);
      emitOarFX(1, oarTipR, V.phR, effR, dt);

      // 船首破浪尾迹与近身波纹（按悠然速度精调，第一视角船头与两侧水波鲜明灵动！）
      if (B.speed > 0.35) pushWake(V.pos.x, V.pos.z, B.speed);
      V.wakeT -= dt;
      if (V.wakeT <= 0 && B.speed > 0.45) {
        V.wakeT = clamp(0.42 / Math.max(1.2, B.speed), 0.11, 0.28);
        const bx = V.pos.x + fx * 2.02, bz = V.pos.z + fz * 2.02;
        FG.water.rippleXZ(bx, bz, 0.72 + B.speed * 0.06, 1.55, clamp(0.45 + B.speed * 0.09, 0.38, 0.92));
        // 船舷中前段两侧扩散细浪，让第一视角俯看船侧有明显流水前行感
        const rx = -fz, rz = fx;
        const sidePick = (R3.frame & 1) ? 1 : -1;
        FG.water.rippleXZ(V.pos.x + fx * 0.85 + rx * sidePick * 0.78, V.pos.z + fz * 0.85 + rz * sidePick * 0.78, 0.55, 1.15, clamp(0.32 + B.speed * 0.06, 0.28, 0.65));
      }
      V.trailT -= dt;
      if (V.trailT <= 0) {
        V.trailT = 0.6;
        pushTrail(V.pos.x, V.pos.z);
        const eco = B.ecoAt(V.pos.x, V.pos.z);
        if (eco.dist < eco.nearest.radius * 0.85) {
          if (B.nearSpotId !== eco.nearest.id) {
            B.nearSpotId = eco.nearest.id;
            B.spotId = eco.nearest.id;
            const firstVisit = !B.discovered[eco.nearest.id];
            B.discovered[eco.nearest.id] = true;
            if (FG.ui) {
              FG.ui.toast(firstVisit ? `发现新秘境 · ${eco.nearest.icon} ${eco.nearest.name}！` : `进入水域 · ${eco.nearest.icon} ${eco.nearest.name}`, firstVisit ? 'good' : '');
              FG.ui.tick();
            }
          }
        }
      }
    } else if (B.phase === 'rowing') {
      // ---- 航图自动巡航模式（纯水域 A* 航线 + 悠然桨频 + 每帧水域硬围栏；随时按 WASD 立即接管手划）----
      V.t += dt;
      const cadence = B.boosting ? 0.55 : 0.37;
      V.phL = V.phR = V.strokePh = (V.strokePh + dt * cadence) % 1;
      cL = evalOarCycle(V.phL, 1);
      cR = evalOarCycle(V.phR, 1);
      const surge = clamp(cL.thrust, 0.15, 1.55);

      const rem = Math.max(0, V.totalLen - V.sDist);
      const startK = smooth(clamp(V.t / 1.3, 0, 1));
      const endK = smooth(clamp(rem / 16, 0, 1));
      // 悠然巡航均速 ~4.8 m/s，按住加速 ~9.2 m/s（急于直达可点右上「立即抵达」）
      const baseSpd = (B.boosting ? 9.2 : 4.8) * (0.62 + 0.38 * surge) * startK * (0.22 + 0.78 * endK);
      V.sDist = Math.min(V.totalLen, V.sDist + baseSpd * dt);
      B.speed = baseSpd;
      const frac = clamp(V.sDist / V.totalLen, 0, 1);

      V.curve.getPointAt(frac, tmpP);
      V.curve.getTangentAt(frac, tmpT);
      // 自动巡航也强制套水域围栏保护（离起点/终点 > 5 m 时 100% 锁在水面内）
      if (V.sDist > 5 && rem > 5) {
        const [wx, wz] = pushPointToWater(tmpP.x, tmpP.z, -4.5);
        V.pos.set(wx, 0, wz);
      } else {
        V.pos.copy(tmpP);
      }
      const targetYaw = Math.atan2(-tmpT.x, -tmpT.z);
      let dyaw = targetYaw - V.yaw;
      while (dyaw > Math.PI) dyaw -= Math.PI * 2;
      while (dyaw < -Math.PI) dyaw += Math.PI * 2;
      V.yaw += dyaw * (1 - Math.exp(-dt * 4.5));

      const stowEnd = rem < 11 ? 1 - smooth(clamp(rem / 11, 0, 1)) : 0;
      V.oarK = 1 - stowEnd;
      B.stowing = V.oarK;
      B.oarPose.on = V.oarK;
      applyOars(V.oarK, cL, cR);

      extraPitch = (0.018 * surge - 0.007) * V.oarK;
      extraRoll = Math.sin(V.phL * Math.PI * 2) * 0.006 * V.oarK - clamp(dyaw * 0.10, -0.045, 0.045);
      extraHeave = -0.010 * surge * V.oarK;
      rowLook = -0.10 * V.oarK;
      syncOriginToBoat(waveHeave + extraHeave);

      if (V.oarK > 0.4) {
        emitOarFX(-1, oarTipL, V.phL, B.boosting ? 1.15 : 0.9, dt);
        emitOarFX(1, oarTipR, V.phR, B.boosting ? 1.15 : 0.9, dt);
      }
      if (baseSpd > 0.5) pushWake(V.pos.x, V.pos.z, baseSpd);
      V.wakeT -= dt;
      if (V.wakeT <= 0 && baseSpd > 0.8) {
        V.wakeT = B.boosting ? 0.12 : 0.19;
        const fx = -Math.sin(V.yaw), fz = -Math.cos(V.yaw), rx = -fz, rz = fx;
        FG.water.rippleXZ(V.pos.x + fx * 2.02, V.pos.z + fz * 2.02, 0.78 + baseSpd * 0.05, 1.65, 0.72);
        const sp = (R3.frame & 1) ? 1 : -1;
        FG.water.rippleXZ(V.pos.x + fx * 0.85 + rx * sp * 0.78, V.pos.z + fz * 0.85 + rz * sp * 0.78, 0.55, 1.2, 0.46);
      }
      V.trailT -= dt;
      if (V.trailT <= 0) { V.trailT = 0.6; pushTrail(V.pos.x, V.pos.z); }

      if (V.sDist >= V.totalLen - 0.05) {
        if (V.dest && !V.dest.onBoat) { B.phase = 'disembarking'; V.t = 0; V.stepPh = 0; }
        else finishArrival();
      }
    } else if (B.phase === 'disembarking') {
      V.t += dt;
      const u = clamp(V.t / 1.55, 0, 1);
      const uMove = smooth(u);
      const stepDip = Math.sin(Math.PI * clamp(u / 0.4, 0, 1));
      extraHeave = -0.07 * stepDip;
      if (u > 0.35) {
        const prev = V.stepPh; V.stepPh += dt * Math.PI * 2.1;
        if (Math.floor(V.stepPh / Math.PI) > Math.floor(prev / Math.PI) && FG.audio) FG.audio.play('step', 0.6);
      }
      V.pos.x = lerp(V.pos.x, MOOR.x, 1 - Math.exp(-dt * 4));
      V.pos.z = lerp(V.pos.z, MOOR.z, 1 - Math.exp(-dt * 4));
      V.yaw += (MOOR.yaw - V.yaw) * (1 - Math.exp(-dt * 4));
      const seatX = MOOR.x + Math.sin(MOOR.yaw) * SEAT_Z, seatZ = MOOR.z + Math.cos(MOOR.yaw) * SEAT_Z;
      B.eyeOffY = lerp(BOAT_EYE_OFF, 0, uMove);
      R3.origin.set(lerp(seatX, 0, uMove), B.eyeOffY, lerp(seatZ, 0, uMove));
      R3.heading = lerp(V.yaw, 0, uMove);
      V.oarK = 0; B.stowing = 0; B.oarPose.on = 0; applyOars(0, cL, cR);
      B.speed = 0;
      if (u >= 1) finishArrival();
    } else {
      // idle：停泊在栈桥旁，或停泊在湖中任意坐标/朝向随波轻晃钓鱼（不再强行把船头拧回正北！）
      V.oarK += (0 - V.oarK) * (1 - Math.exp(-dt * 7));
      B.stowing = V.oarK;
      B.oarPose.on = V.oarK;
      applyOars(V.oarK, cL, cR);
      if (B.onBoard) {
        // 停桨后余速自然归零
        if (Math.abs(V.vel) > 0.02) {
          V.vel *= Math.exp(-dt * 2.2);
          const fx = -Math.sin(V.yaw), fz = -Math.cos(V.yaw);
          const [nx, nz] = resolveBoatCollision(V.pos.x + fx * V.vel * dt, V.pos.z + fz * V.vel * dt, dt);
          V.pos.x = nx; V.pos.z = nz;
        } else V.vel = 0;
        B.speed = Math.abs(V.vel);
        syncOriginToBoat(waveHeave);
      } else {
        V.pos.set(MOOR.x, 0, MOOR.z);
        V.yaw = MOOR.yaw + 0.022 * Math.sin(t * 0.7);
        B.eyeOffY = 0; B.speed = 0;
        R3.origin.set(0, 0, 0);
        R3.heading = 0;
      }
    }

    // 应用船体位置、浮力与姿态
    boatGroup.position.set(V.pos.x, waveHeave + extraHeave, V.pos.z);
    boatGroup.rotation.set(wavePitch + extraPitch, V.yaw, waveRoll + extraRoll, 'YXZ');
    boatGroup.updateMatrixWorld(true);
    B.boatYaw = B.onBoard || B.traveling ? V.yaw : 0;
    B.deckY = boatGroup.position.y + 0.42;
    B.camPitch = (B.onBoard || B.traveling ? (wavePitch + extraPitch) * 0.62 : 0) + rowLook;
    B.camRoll = B.onBoard || B.traveling ? (waveRoll + extraRoll) * 0.52 : 0;

    // 同步尾迹船体参数给 water3.js（用于船体水线接触阴影 AO、船首破浪白沫、凯尔文波浪）
    B.wake.boatPos.copy(boatGroup.position);
    B.wake.boatFwd.set(-Math.sin(V.yaw), -Math.cos(V.yaw));
    B.wake.speed = B.speed;
    B.wake.yaw = V.yaw;

    // 从左右木桨实时 matrixWorld 导出严格刚性对齐的握点、桨柄轴向与掌心朝向给 hands3.js（同步导出划桨躯干前倾/后仰韵律 lean！）
    if (B.oarPose.on > 0.01) {
      exportOarPose();
      const act = Math.abs(V.vel) > 0.15 || B.traveling;
      const targetLean = act ? clamp(((cL.sweep + cR.sweep) * 0.5) / 0.215, -1, 1) * 0.80 : Math.sin(R3.t * 1.38) * 0.05;
      B.oarPose.lean = lerp(B.oarPose.lean || 0, targetLean, 1 - Math.exp(-dt * 7.5));
    } else {
      B.oarPose.lean = 0;
    }
    if (B.stowing > 0.01) {
      qOar.setFromEuler(boatGroup.rotation);
      rackAnchor.getWorldPosition(B.rodRack.pos);
      B.rodRack.dir.set(-0.06, 0.11, -0.992).normalize().applyQuaternion(qOar);
      B.rodRack.up.set(0, 1, 0).applyQuaternion(qOar).normalize();
      B.rodRack.side.crossVectors(B.rodRack.dir, B.rodRack.up).normalize();
      B.rodRack.up.crossVectors(B.rodRack.side, B.rodRack.dir).normalize();
    }

    // 停泊缆绳（仅停在老栈桥旁可见）
    moorLine.visible = !B.onBoard && !B.traveling;
    if (moorLine.visible) {
      const pa = moorGeo.attributes.position.array;
      const x0 = -1.25, y0 = 0.72, z0 = -3.35;
      const x1 = boatGroup.position.x - Math.sin(V.yaw) * 2.38, y1 = boatGroup.position.y + 0.62, z1 = boatGroup.position.z - Math.cos(V.yaw) * 2.38;
      for (let i = 0; i <= 12; i++) {
        const u = i / 12, sag = Math.sin(Math.PI * u) * 0.24;
        pa[i * 3] = lerp(x0, x1, u); pa[i * 3 + 1] = lerp(y0, y1, u) - sag; pa[i * 3 + 2] = lerp(z0, z1, u);
      }
      moorGeo.attributes.position.needsUpdate = true;
    }

    // 船头提灯随船晃与微风自然钟摆，双层暖焰昼夜/雾雨自动点亮摇曳
    if (lanSwingGrp) {
      const swayZ = -(waveRoll + extraRoll) * 0.88 + Math.sin(t * 2.4 + 0.5) * (0.025 + 0.04 * wind);
      const swayX = -(wavePitch + extraPitch) * 0.82 - clamp(B.speed * 0.022, 0, 0.16) + Math.cos(t * 2.1) * (0.018 + 0.03 * wind);
      lanSwingGrp.rotation.set(swayX, 0, swayZ);
    }
    const nightLit = clamp(env.sky.night * 1.4 + env.sky.twilight * 0.78 + env.p.fog * 0.65 + env.p.storm * 0.75 + env.p.rain * 0.35, 0, 1);
    const flk = 0.92 + 0.08 * Math.sin(t * 14.3) * Math.cos(t * 23.1);
    if (bowGlass) bowGlass.material.emissiveIntensity = 0.06 + 1.45 * nightLit * flk;
    if (bowFlame) {
      bowFlame.visible = nightLit > 0.08;
      bowFlame.scale.set(0.95 + 0.08 * Math.sin(t * 19), 0.88 + 0.22 * flk, 0.95 + 0.08 * Math.cos(t * 17));
    }
    if (bowFlameCore) {
      bowFlameCore.visible = nightLit > 0.08;
      bowFlameCore.scale.setScalar(0.92 + 0.14 * flk);
    }
    // 保持 bowLight.visible 恒为 true，仅调 intensity（柔和古风油纸暖光，绝不过曝发白或糊成橙球！）
    if (bowLight) bowLight.intensity = nightLit > 0.02 ? 7.8 * nightLit * flk : 0;
    if (bowHalo) { bowHalo.material.opacity = 0.36 * nightLit * flk; bowHalo.visible = nightLit > 0.02; }
  };
})();
