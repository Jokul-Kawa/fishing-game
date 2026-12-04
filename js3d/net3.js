// 抄网（第九轮改成古典样式：竹竿、藤圈、麻线网兜）：竹竿 + 圆形网圈 + 网兜。动作和物理（什么时候拿网、网圈放在哪、鱼在不在兜里）由 rig3 的 RG.net 决定，
// 这里负责按那些位置把网画出来：杆子按“抓握点 → 网圈连接座”自动伸缩；
// 网兜是一块真正模拟的网衣（第八轮）：(NV+1) 圈 × NT 个质点，相邻质点之间是只拉不推的网线（经向、纬向、斜向），
// 网圈上一圈钉死；受重力下坠、在水里有很大的阻力（拖动时向后飘）；被鱼身（胶囊体）撑开、包住鱼；搭在栈桥上时停在桥面、不穿进桥头。
// 网线不用贴图，而是在着色器里按网眼坐标画固定粗细的菱形网线（远处自动淡成半透明），所以网衣怎么拉伸、堆叠都不会出现粗黑条。
(function () {
  const T = THREE, FG = window.FG, R3 = FG.r3, clamp = FG.clamp;
  const N = (FG.net = { R: 0.35, Dp: 0.34 });
  const NV = 16, NT = 56;                          // 网兜：网圈下 NV 圈，每圈 NT 个点（第十三轮 12×36 → 16×56：网格太粗时，两个质点之间那块网面会从鱼身里穿过去）
  const MESH = 0.032;                              // 网眼边长约 3.2 cm（麻线网，比尼龙网粗疏）
  const DECK = 0.62, DECK_Z = -3.4, DECK_HW = 1.3;
  let group, pole = [], rings = [], butt, buttBrass, gripWrap, spreader, hoop, bag, bagGeo, bagMat;
  const Y = new T.Vector3(0, 1, 0), Z = new T.Vector3(0, 0, 1);
  const a = new T.Vector3(), b = new T.Vector3(), d = new T.Vector3(), e1 = new T.Vector3(), e2 = new T.Vector3(), gd = new T.Vector3();
  let inited = false;

  // 网衣质点
  const NP = (NV + 1) * NT, X = new Float32Array(NP * 3), Q = new Float32Array(NP * 3), Xc = X;
  let cA, cB, cL, nCons = 0;                       // 压平为定型数组，减少 PBD 内循环间接寻址
  const ON = new Float32Array(NP * 3), ONc = ON;              // 每个质点的网兜外法线（指向兜外）：鱼身只能把网衣往兜外推（第十三轮）
  const ringR = [], ringD = [];                    // 正宗宽底平兜（U 型桶状抄网，深度 34 cm、兜底宽达 60 cm）：大鱼平躺兜底不竖头、不扎网壁、不拖尖锥空袋！
  for (let i = 0; i <= NV; i++) {
    const v = i / NV;
    if (v <= 0.72) {
      const k = v / 0.72;
      ringR.push(N.R * (1.0 - 0.14 * k * k));
      ringD.push(N.Dp * (0.94 * k));
    } else {
      const k = (v - 0.72) / 0.28;
      ringR.push(N.R * Math.max(0.05, 0.86 * Math.cos(k * Math.PI * 0.48)));
      ringD.push(N.Dp * (0.94 + 0.06 * Math.sin(k * Math.PI * 0.5)));
    }
  }
  const id = (i, j) => i * NT + ((j + NT) % NT);
  const restP = (i, j, out) => { const th = (j / NT) * Math.PI * 2; return out.set(ringR[i] * Math.cos(th), -ringD[i], ringR[i] * Math.sin(th)); };
  {
    const p = new T.Vector3(), q = new T.Vector3(), tmp = [];
    const add = (i0, j0, i1, j1, k) => { restP(i0, j0, p); restP(i1, j1, q); tmp.push(id(i0, j0), id(i1, j1), p.distanceTo(q) * k); };
    for (let i = 0; i <= NV; i++) for (let j = 0; j < NT; j++) {
      if (i > 0) add(i, j, i, j + 1, 1.0);                  // 纬向（一圈）
      if (i < NV) { add(i, j, i + 1, j, 1.03); add(i, j, i + 1, j + 1, 1.03); add(i, j + 1, i + 1, j, 1.03); }   // 紧实有张力的麻绳网壁，托起大鱼呈真实垂坠绷直感！
    }
    nCons = tmp.length / 3; cA = new Int32Array(nCons); cB = new Int32Array(nCons); cL = new Float32Array(nCons);
    for (let i = 0; i < nCons; i++) { cA[i] = tmp[i * 3]; cB[i] = tmp[i * 3 + 1]; cL[i] = tmp[i * 3 + 2]; }
  }
  // 弧长 → 网眼坐标（经向）
  const arcV = [0]; for (let i = 1; i <= NV; i++) arcV.push(arcV[i - 1] + Math.hypot(ringR[i] - ringR[i - 1], ringD[i] - ringD[i - 1]) * 1.1);

  N.init = function () {
    group = new T.Group(); group.visible = false; R3.scene.add(group);
    // 第九轮：古典抄网——整根竹竿（带竹节）、藤条弯成的网圈、麻绳绑扎、麻线网兜
    const POLE_NOM = 2.2;                                          // 竹竿名义长度（竹节位置按它算）
    const bamboo = FG.rig.bambooMat(0x8e6d3a, false, [0.12, 0.5, 0.86, 1.2, 1.52, 1.82, 2.08], 'net');
    const ct = FG.rig.cordTex('#7a5a36', '#4a3420'); ct.repeat.set(1, 14);
    const lash = new T.MeshStandardMaterial({ map: ct, roughness: 0.95 });
    const rattan = new T.MeshPhysicalMaterial({ color: 0x9a7444, roughness: 0.5, clearcoat: 0.35, clearcoatRoughness: 0.5 });
    const horn = new T.MeshPhysicalMaterial({ color: 0x241a12, roughness: 0.28, clearcoat: 0.75, clearcoatRoughness: 0.2 });
    const brass = new T.MeshPhysicalMaterial({ color: 0x9b7a42, roughness: 0.32, metalness: 0.88 });
    const gc = FG.rig.cordTex('#785a38', '#4c3620'); gc.repeat.set(1, 28);
    const gripMat = new T.MeshStandardMaterial({ map: gc, roughness: 0.92 });
    // 竹竿：一根略带锥度的圆管（根粗梢细），aRod = (沿竿长度, 绕一圈)
    const pg = new T.CylinderGeometry(0.0135, 0.0175, 1, 18, 40, false).translate(0, 0.5, 0);
    { const P = pg.attributes.position, uv = pg.attributes.uv, ar = new Float32Array(P.count * 2);
      for (let i = 0; i < P.count; i++) { ar[i * 2] = P.getY(i) * POLE_NOM; ar[i * 2 + 1] = uv.getX(i); }
      pg.setAttribute('aRod', new T.BufferAttribute(ar, 2)); }
    const pm = new T.Mesh(pg, bamboo); pm.userData.r = 1; pm.castShadow = true; group.add(pm); pole.push(pm);
    // 绑扎：竿头两道麻绳（连接网圈的地方），竿中一道
    const cyl = new T.CylinderGeometry(1, 1, 1, 16, 1, false).translate(0, 0.5, 0);
    for (let i = 0; i < 3; i++) { const m = new T.Mesh(cyl, lash); m.castShadow = true; group.add(m); rings.push(m); }
    // 手握区麻绳防滑缠柄（与湘妃竹钓竿统一风格）
    gripWrap = new T.Mesh(cyl, gripMat); gripWrap.castShadow = true; group.add(gripWrap);
    // 车削圆弧牛角尾帽 + 铜箍（替代原平顶圆柱端面，近距离无辐射三角面片感）
    const buttProf = [
      [0.0, -0.026], [0.008, -0.025], [0.0145, -0.021], [0.0182, -0.014], [0.0186, -0.004], [0.018, 0.004], [0.0174, 0.006]
    ].map((p) => new T.Vector2(p[0], p[1]));
    butt = new T.Mesh(new T.LatheGeometry(buttProf, 24), horn); butt.castShadow = true; group.add(butt);
    buttBrass = new T.Mesh(new T.CylinderGeometry(0.0182, 0.0184, 0.007, 20).translate(0, 0.0085, 0), brass); buttBrass.castShadow = true; group.add(buttBrass);
    // 竿头到网圈的“叉”：藤条两头并拢绑在竿头上（短锥 + 麻绳）
    spreader = new T.Mesh(new T.CylinderGeometry(0.014, 0.019, 0.12, 12).translate(0, 0.06, 0), lash); spreader.castShadow = true; group.add(spreader);
    hoop = new T.Mesh(new T.TorusGeometry(N.R, 0.0095, 10, 96), rattan); hoop.castShadow = true; group.add(hoop);
    // 网圈上的几道细麻绳绑扎（网衣挂在藤圈上）
    const tieG = new T.TorusGeometry(0.0125, 0.0035, 6, 12);
    N.ties = [];
    for (let i = 0; i < 12; i++) { const m = new T.Mesh(tieG, lash); group.add(m); N.ties.push(m); }
    // 网兜网格：(NV+1) × (NT+1)，最后一列和第一列重合（贴图接缝）
    bagGeo = new T.BufferGeometry();
    const nv = (NV + 1) * (NT + 1), pos = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), idx = [];
    const around = Math.round((2 * Math.PI * N.R) / MESH);
    for (let i = 0; i <= NV; i++) for (let j = 0; j <= NT; j++) { const k = i * (NT + 1) + j; uv[k * 2] = (j / NT) * around; uv[k * 2 + 1] = arcV[i] / MESH; }
    for (let i = 0; i < NV; i++) for (let j = 0; j < NT; j++) { const p = i * (NT + 1) + j, q = p + NT + 1; idx.push(p, q, p + 1, p + 1, q, q + 1); }
    // 第十四轮：每圈的周长比例（静止形状的圈半径 / 网圈半径）。以前每一圈都画同样多的网眼，兜底那几圈周长只有网圈的几分之一，
    // 网眼挤成一团（摊在桥面上像蜘蛛网中心）。真网织的时候越往兜底网眼数越少，网眼大小基本不变——着色器里按这个比例缩横向的网眼坐标
    const circ = new Float32Array(nv); for (let i = 0; i <= NV; i++) for (let j = 0; j <= NT; j++) circ[i * (NT + 1) + j] = ringR[i] / N.R;
    bagGeo.setAttribute('aCirc', new T.BufferAttribute(circ, 1));
    bagGeo.setAttribute('position', new T.BufferAttribute(pos, 3)); bagGeo.setAttribute('uv', new T.BufferAttribute(uv, 2)); bagGeo.setIndex(idx);
    bagMat = new T.MeshStandardMaterial({ color: 0x5a4630, transparent: true, side: T.DoubleSide, depthWrite: false, roughness: 0.8, alphaTest: 0.01 });
    // 菱形网线：线宽约为网眼的 7%；一个网眼在屏幕上小于约 3 像素时，线淡成均匀的半透明（不会闪、不会出摩尔纹）
    bagMat.onBeforeCompile = (sh) => {
      sh.vertexShader = 'attribute float aCirc; varying vec2 vNet;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vNet = vec2(uv.x * aCirc, uv.y);');
      sh.fragmentShader = 'varying vec2 vNet;\n' + sh.fragmentShader.replace('#include <alphatest_fragment>', `
        { vec2 q = vec2(vNet.x + vNet.y, vNet.x - vNet.y) * 0.5; float cov = 0., knot = 1.;
          for (int k = 0; k < 2; k++) {
            float x = k == 0 ? q.x : q.y, fw = fwidth(x), dist = abs(fract(x + 0.5) - 0.5), w = 0.138;
            float c = clamp((w * 0.5 - dist) / max(fw, 1e-4) + 0.5, 0., 1.);
            c = mix(c, w * 1.15, smoothstep(0.18, 0.6, fw));
            cov = 1. - (1. - cov) * (1. - c); knot *= c;
          }
          diffuseColor.a *= cov; diffuseColor.rgb *= 1. - 0.45 * knot; diffuseColor.rgb *= 0.85 + 0.3 * fract(sin(dot(floor(q), vec2(12.9898, 78.233))) * 43758.5); }
        #include <alphatest_fragment>`);
    };
    bagMat.customProgramCacheKey = () => 'netbag';
    bag = N.bag = new T.Mesh(bagGeo, bagMat); bag.frustumCulled = false; bag.renderOrder = -3;   // 第十四轮：要在水面（-1）之前画。水面是透明物体但写深度，以前网兜（3）在它之后画，水下的部分全被深度挡掉（网在水里看不见网兜）
    bag.castShadow = false; group.add(bag);
    N.group = group;
    N._mats = { bamboo, lash, rattan, horn, brass, gripMat, bagMat };
    inited = true;
    if (FG.shop && FG.shop.applyAllSkins) FG.shop.applyAllSkins();
  };

  // 实时切换抄网 3D 外观皮肤（零重编译）
  N.applySkin = function (skin) {
    const m = N._mats;
    if (!m || !skin || !skin.mat) return;
    const s = skin.mat;
    if (m.bamboo && s.pole != null) m.bamboo.color.setHex(s.pole);
    if (m.rattan && s.hoop != null) { m.rattan.color.setHex(s.hoop); if (s.hoopMetal != null) m.rattan.metalness = s.hoopMetal; }
    if (m.brass && s.brass != null) m.brass.color.setHex(s.brass);
    if (m.lash && s.lash != null) m.lash.color.setHex(s.lash);
    if (m.gripMat && s.grip != null) m.gripMat.color.setHex(s.grip);
    if (m.bagMat && s.bag != null) m.bagMat.color.setHex(s.bag);
  };

  const place = (m, p0, dir, len, r) => { m.position.copy(p0); m.quaternion.setFromUnitVectors(Y, dir); m.scale.set(r, len, r); };

  // 网圈的两个方向（在网口平面里）
  function hoopFrame(n) { e1.set(1, 0, 0); if (Math.abs(e1.dot(n)) > 0.9) e1.set(0, 0, 1); e1.addScaledVector(n, -e1.dot(n)).normalize(); e2.crossVectors(n, e1); }
  // 按静止形状把整块网衣挂到当前网圈下（第一次出现时）
  function resetCloth(C, n) {
    hoopFrame(n); gd.copy(n).multiplyScalar(-0.4).add(a.set(0, -0.6, 0)).normalize();
    for (let i = 0; i <= NV; i++) for (let j = 0; j < NT; j++) {
      const th = (j / NT) * Math.PI * 2, k = id(i, j) * 3;
      b.copy(C).addScaledVector(e1, ringR[i] * Math.cos(th)).addScaledVector(e2, ringR[i] * Math.sin(th)).addScaledVector(gd, ringD[i]);
      X[k] = Q[k] = b.x; X[k + 1] = Q[k + 1] = b.y; X[k + 2] = Q[k + 2] = b.z;
    }
  }

  // 一个点离开鱼身：fish3 给出画出来的鱼身中线（吻端 → 中段 → 尾柄 → 尾鳍末端，已含弯曲），每段一根胶囊，越往后越细
  const CAP_R = [1, 0.95, 0.55];
  // 第十轮：鱼侧躺时是扁的——沿体侧法线方向只按鱼的半厚度推开，鱼身平面内才按半体高推开（以前是一根粗圆管，网衣被撑成一根“香肠”裹住鱼，像模子里倒出来的）
  const en_ = new T.Vector3(), rp_ = new T.Vector3();
  // 第十三轮：按 fish3 给的真实轮廓站点（cp.st）推开——每段是一节椭圆截面的锥台（半高 h、半厚 w 沿体轴线性变化），外加 8.5 mm 余量（网线粗细 + 网格弦高，减少网线切入鱼侧）
  const FM = 0.0085, ax_ = new T.Vector3(), nn_ = new T.Vector3(), cc_ = new T.Vector3(), ey_ = new T.Vector3();
  function pushFishProf(k, cp, X = Xc, ON = ONc) {
    const S = cp.st, n = cp.nst;
    fp.set(X[k], X[k + 1], X[k + 2]);
    for (let i = 0; i < n - 1; i++) {
      const A = S[i], B = S[i + 1];
      ax_.copy(B.c).sub(A.c); const L = ax_.length(); if (L < 1e-5) continue; ax_.multiplyScalar(1 / L);
      const hm = Math.max(A.h, B.h) + FM;
      cc_.copy(fp).sub(A.c); const t = cc_.dot(ax_); if (t < -hm || t > L + hm) continue;
      const u = clamp(t / L, 0, 1);
      d.copy(A.c).addScaledVector(ax_, u * L);
      const h = A.h + (B.h - A.h) * u + FM, w = Math.max(0.003, A.w + (B.w - A.w) * u) + FM;
      nn_.copy(A.n).lerp(B.n, u); nn_.addScaledVector(ax_, -nn_.dot(ax_)).normalize();
      cc_.copy(fp).sub(d);
      const al = cc_.dot(ax_); if ((u === 0 && al < 0) || (u === 1 && al > 0)) continue;    // 两端外面不算（端面由下一段/鱼嘴处理）
      cc_.addScaledVector(ax_, -al);
      const rn = cc_.dot(nn_); rp_.copy(cc_).addScaledVector(nn_, -rn); const rl = rp_.length();
      const q = (rn / w) * (rn / w) + (rl / h) * (rl / h);
      if (q < 1) {
        // 沿网兜外法线方向走出椭圆截面（解二次方程）；外法线几乎顺着体轴时才退回“最近的方向”
        ey_.crossVectors(ax_, nn_);
        const px = rn, py = cc_.dot(ey_), ox = ON[k] * nn_.x + ON[k + 1] * nn_.y + ON[k + 2] * nn_.z, oy = ON[k] * ey_.x + ON[k + 1] * ey_.y + ON[k + 2] * ey_.z;
        const A2 = (ox / w) * (ox / w) + (oy / h) * (oy / h), B2 = 2 * (px * ox / (w * w) + py * oy / (h * h)), C2 = q - 1;
        const sOut = A2 > 0.15 / (h * h) ? (-B2 + Math.sqrt(B2 * B2 - 4 * A2 * C2)) / (2 * A2) : 1e9;
        if (sOut < Math.max(w, 0.02) * 2.5) {   // 外法线几乎贴着鱼身表面时，沿它走出去要走很远（会把网衣推进桥板里），改走最近的方向
          X[k] += ON[k] * sOut; X[k + 1] += ON[k + 1] * sOut; X[k + 2] += ON[k + 2] * sOut;
        } else {
          if (q < 1e-8) cc_.copy(nn_).multiplyScalar(-w); else cc_.multiplyScalar(1 / Math.sqrt(q));
          fp.copy(d).add(cc_).addScaledVector(ax_, al);
          X[k] = fp.x; X[k + 1] = fp.y; X[k + 2] = fp.z;
        }
        fp.set(X[k], X[k + 1], X[k + 2]);
      }
    }
  }
  function pushFishCaps(k, cp) {
    if (cp.nst > 1) { pushFishProf(k, cp); return; }
    if (!cp.n) { for (let s = 0; s < 3; s++) pushFish(k, cp.p[s], cp.p[s + 1], cp.r * CAP_R[s], true); return; }
    for (let s = 0; s < 3; s++) {
      const A = cp.p[s], B = cp.p[s + 1], b = cp.r * CAP_R[s], a = Math.max(0.006, cp.w * CAP_R[s]);
      fa.copy(B).sub(A); const L2 = fa.lengthSq() || 1e-6;
      fp.set(X[k], X[k + 1], X[k + 2]);
      const u = clamp(cc_.copy(fp).sub(A).dot(fa) / L2, 0, 1);
      d.copy(A).addScaledVector(fa, u); fp.sub(d);
      const rn = fp.dot(cp.n); rp_.copy(fp).addScaledVector(cp.n, -rn); const rl = rp_.length();
      const q = (rn / a) * (rn / a) + (rl / b) * (rl / b);
      if (q < 1) {
        if (q < 1e-6) { fp.copy(cp.n).multiplyScalar(-a); }                       // 正好在中线上：往鱼下面（体侧法线反向）推
        else fp.multiplyScalar(1 / Math.sqrt(q));
        X[k] = d.x + fp.x; X[k + 1] = d.y + fp.y; X[k + 2] = d.z + fp.z;
      }
    }
  }
  // 第十三轮：网格一格约 4 cm，鱼尾柄、尾鳍比网格细，能从四个质点中间穿出去而一个质点都碰不到。
  // 所以再按“格子”查一遍：每个三角形取重心和三条边中点，哪个点在鱼身里，就把这个三角形的（非钉死的）顶点一起往外挪
  const XS = new Float32Array(3), OS = new Float32Array(3), CW = [[1 / 3, 1 / 3, 1 / 3], [0.5, 0.5, 0], [0.5, 0, 0.5], [0, 0.5, 0.5]];
  function cellPass(cp) {
    const S = cp.st, n = cp.nst; let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (let i = 0; i < n; i++) { const c = S[i].c, m = Math.max(S[i].h, S[i].w) + 0.03; x0 = Math.min(x0, c.x - m); x1 = Math.max(x1, c.x + m); y0 = Math.min(y0, c.y - m); y1 = Math.max(y1, c.y + m); z0 = Math.min(z0, c.z - m); z1 = Math.max(z1, c.z + m); }
    const tri = [0, 0, 0];
    for (let i = 0; i < NV; i++) for (let j = 0; j < NT; j++) {
      const a = id(i, j) * 3, b = id(i + 1, j) * 3, c = id(i, j + 1) * 3, e = id(i + 1, j + 1) * 3;
      const mx = (X[a] + X[b] + X[c] + X[e]) * 0.25, my = (X[a + 1] + X[b + 1] + X[c + 1] + X[e + 1]) * 0.25, mz = (X[a + 2] + X[b + 2] + X[c + 2] + X[e + 2]) * 0.25;
      if (mx < x0 || mx > x1 || my < y0 || my > y1 || mz < z0 || mz > z1) continue;
      for (let t = 0; t < 2; t++) {
        if (t === 0) { tri[0] = a; tri[1] = b; tri[2] = c; } else { tri[0] = c; tri[1] = b; tri[2] = e; }
        for (const w of CW) {
          let fw = 0;
          for (let v = 0; v < 3; v++) { XS[v] = 0; OS[v] = 0; }
          for (let q = 0; q < 3; q++) { const k = tri[q]; for (let v = 0; v < 3; v++) { XS[v] += X[k + v] * w[q]; OS[v] += ON[k + v] * w[q]; } if (k >= NT * 3) fw += w[q]; }
          if (fw < 0.2) continue;
          const ol = Math.hypot(OS[0], OS[1], OS[2]) || 1; OS[0] /= ol; OS[1] /= ol; OS[2] /= ol;
          const sx = XS[0], sy = XS[1], sz = XS[2];
          pushFishProf(0, cp, XS, OS);
          const dx = (XS[0] - sx) / fw, dy = (XS[1] - sy) / fw, dz = (XS[2] - sz) / fw;
          if (dx * dx + dy * dy + dz * dz < 1e-10) continue;
          for (let q = 0; q < 3; q++) { const k = tri[q]; if (k < NT * 3 || !w[q]) continue; X[k] += dx; X[k + 1] += dy; X[k + 2] += dz; }
        }
      }
    }
  }
  // 第十三轮：网格跨过桥边（一个顶点在桥面上、一个垂在桥边外）时，三角形中间会切进木板的棱角。按格子取点查一遍，低于木头顶面（6 cm 以内）就把这个三角形抬上去
  function pierCellPass() {
    const tri = [0, 0, 0];
    for (let i = 0; i < NV; i++) for (let j = 0; j < NT; j++) {
      const a = id(i, j) * 3, b = id(i + 1, j) * 3, c = id(i, j + 1) * 3, e = id(i + 1, j + 1) * 3;
      const ylo = Math.min(X[a + 1], X[b + 1], X[c + 1], X[e + 1]);
      if (ylo > 0.75 || ylo < -0.3) continue;
      const mx = (X[a] + X[b] + X[c] + X[e]) * 0.25, mz = (X[a + 2] + X[b + 2] + X[c + 2] + X[e + 2]) * 0.25;
      if (mx < -2.3 || mx > 2.3 || mz < -4.2 || mz > 1.2) continue;
      for (let t = 0; t < 2; t++) {
        if (t === 0) { tri[0] = a; tri[1] = b; tri[2] = c; } else { tri[0] = c; tri[1] = b; tri[2] = e; }
        for (const w of CW) {
          let x = 0, y = 0, z = 0, fw = 0;
          for (let q = 0; q < 3; q++) { const k = tri[q]; x += X[k] * w[q]; y += X[k + 1] * w[q]; z += X[k + 2] * w[q]; if (k >= NT * 3) fw += w[q]; }
          if (fw < 0.2) continue;
          const top = PR.top(x, z);
          if (!(top > -1e3) || y >= top + PM || top - y > 0.06) continue;
          const need = (top + PM - y) / fw;
          for (let q = 0; q < 3; q++) { const k = tri[q]; if (k < NT * 3 || !w[q]) continue; X[k + 1] += need; if (Q[k + 1] < X[k + 1] - 0.02) Q[k + 1] = X[k + 1] - 0.02; }
        }
      }
    }
  }
  // 一个点离开鱼身胶囊（嘴 A → 尾 B，半径 rf，尾柄细一些）
  const fa = new T.Vector3(), fp = new T.Vector3();
  function pushFish(k, A, B, rf, seg) {
    fa.copy(B).sub(A); const L2 = fa.lengthSq() || 1e-6;
    fp.set(X[k], X[k + 1], X[k + 2]);
    const u = seg ? clamp(cc_.copy(fp).sub(A).dot(fa) / L2, 0, 1) : clamp(cc_.copy(fp).sub(A).dot(fa) / L2, -0.08, 1.38);   // 尾点之后还有尾柄和尾鳍（约 0.3 个首尾距离）
    const rr = seg ? rf : rf * (u < 0 ? 0.8 : u < 0.8 ? 1 : u < 1 ? 0.6 : 0.4);
    d.copy(A).addScaledVector(fa, u); fp.sub(d); const dl = fp.length();
    if (dl < rr) { if (dl > 1e-5) fp.multiplyScalar(rr / dl); else fp.set(0, -rr, 0); X[k] = d.x + fp.x; X[k + 1] = d.y + fp.y; X[k + 2] = d.z + fp.z; }
  }

  // 网衣质点离开栈桥木头：离顶面近（< 6 cm）就放到顶面上 + 网线半粗，否则在附近 6 cm 内找一列没有木头的地方横着推过去
  const PM = 0.005;
  function pierPush(k) {
    const x = X[k], y = X[k + 1], z = X[k + 2];
    if (x < -2.2 || x > 2.2 || z < -4.1 || z > 1.1 || y > 0.85) return;
    const top = PR.topR(x, z, 0.004);
    if (!(top > -1e3) || y >= top + PM) return;
    if (top - y < 0.06) { X[k + 1] = top + PM; Q[k] += (X[k] - Q[k]) * 0.6; Q[k + 2] += (X[k + 2] - Q[k + 2]) * 0.6; return; }
    if (!PR.solid(x, y, z)) return;
    // 第十三轮：网圈已经在桥面上方时，钻到桥面底下的网衣（提网时从桥头底下被拖进去的）直接翻到桥面上——它连着上面的网圈，往旁边推只会被拉回来
    if (hoopOver) { X[k + 1] = top + PM; Q[k] = X[k]; Q[k + 1] = X[k + 1]; Q[k + 2] = X[k + 2]; return; }
    let best = 1e9, bx = 0, bz = 0;
    const rMax = Math.min(0.451, (top - y) * 0.6);   // 往上翻出去更近时就往上（往旁边推出去的点会被网圈拉回桥底下）
    for (let r = 0.015; r <= rMax && best > 1e8; r += r < 0.12 ? 0.015 : 0.03) for (let a = 0; a < 24; a++) {
      const th = a / 24 * Math.PI * 2, xx = x + r * Math.cos(th), zz = z + r * Math.sin(th);
      if (!PR.solid(xx, y, zz)) { best = r; bx = xx; bz = zz; break; }
    }
    if (best < 1e8) { X[k] = bx; X[k + 2] = bz; } else { X[k + 1] = top + PM; Q[k + 1] = X[k + 1]; }
  }
  let hoopOver = false;
  let PR = null;
  N.update = function (dt) {
    PR = FG.pier;
    if (!inited) return;
    const RN = FG.rig && FG.rig.net;
    if (!RN || !RN.vis) { group.visible = false; N.was = false; return; }
    group.visible = true;
    const G = RN.G, S = RN.S, C = RN.C, n = RN.n;
    hoopOver = false; if (PR && PR.solidReady) { const tc = PR.top(C.x, C.z); hoopOver = tc > 0.3 && C.y > tc + 0.02; }   // 网圈正下方是桥面（不是水、不是水下桩）
    // 杆：握点后面再留 0.42 m 杆尾（夹在小臂下），总长按需要伸缩（真实的抄网杆是 3 节伸缩）
    d.copy(S).sub(G); const gs = d.length() || 1e-3; d.multiplyScalar(1 / gs);
    const tail = 0.072;   // 小指外留一截自然握柄尾端，不戳进手腕和袖口
    a.copy(G).addScaledVector(d, -tail);
    { const HL = FG.hands && FG.hands.L, hd = FG.rig && FG.rig.pose && FG.rig.pose.hold;
      if (HL && hd && hd.cyl && hd.k > 0.9 && (hd.g || 0) > 0.6) {
        const ti = HL.B[HL.F.index.names[0]].getWorldPosition(b).sub(G).dot(d), tp = HL.B[HL.F.pinky.names[0]].getWorldPosition(b).sub(G).dot(d);
        const t0 = Math.min(ti, tp) - 0.070;
        if (t0 > -0.28 && t0 < gs - 0.2) {
          let tt = FG.hands.holdButt != null ? Math.max(t0, Math.min(FG.hands.holdButt, Math.max(ti, tp) - 0.015)) : t0;
          const cf = FG.hands.cuffL;
          if (cf) {
            const tMax = Math.max(ti, tp) + 0.02, R = cf.r + 0.018;
            const inCuff = (t) => { b.copy(G).addScaledVector(d, t).sub(cf.p); const ax_ = b.dot(cf.d); if (ax_ > -0.004) return false; b.addScaledVector(cf.d, -ax_); return b.length() < R; };
            while (tt < tMax && (inCuff(tt) || inCuff(tt - 0.026))) tt += 0.004;
          }
          a.copy(G).addScaledVector(d, tt);
        }
      } }
    const total = a.distanceTo(S);
    (N.poleA || (N.poleA = new T.Vector3())).copy(a); (N.poleB || (N.poleB = new T.Vector3())).copy(S);   // 杆的两端（给手臂避让、穿模检测用）
    place(pole[0], a, d, total, 1);
    const LS = [[total - 0.16, 0.05, 0.0158], [total - 0.04, 0.04, 0.0158], [total * 0.45, 0.035, 0.0175]];
    rings.forEach((m, i) => place(m, b.copy(a).addScaledVector(d, LS[i][0]), d, LS[i][1], LS[i][2]));
    const gwLen = Math.min(0.20, Math.max(0.05, Math.min(total * 0.26, total - 0.13)));
    place(gripWrap, b.copy(a).addScaledVector(d, 0.012), d, gwLen, 0.018);
    butt.position.copy(a); butt.quaternion.setFromUnitVectors(Y, d); butt.scale.setScalar(1);
    buttBrass.position.copy(a); buttBrass.quaternion.setFromUnitVectors(Y, d); buttBrass.scale.setScalar(1);
    spreader.position.copy(S).addScaledVector(d, -0.115); spreader.quaternion.setFromUnitVectors(Y, d);
    hoop.position.copy(C); hoop.quaternion.setFromUnitVectors(Z, n);
    hoopFrame(n);
    N.ties.forEach((m, i) => { const th = ((i + 0.5) / N.ties.length) * Math.PI * 2;
      m.position.copy(C).addScaledVector(e1, N.R * Math.cos(th)).addScaledVector(e2, N.R * Math.sin(th));
      b.copy(e1).multiplyScalar(-Math.sin(th)).addScaledVector(e2, Math.cos(th));   // 网圈切线：绑扎圈套在藤条上
      m.quaternion.setFromUnitVectors(Z, b); });

    // ---------- 网衣模拟（AABB 快速剔除 + 分层碰撞，单帧 CPU 从 ~15ms 压至 <1.8ms） ----------
    if (!N.was) resetCloth(C, n);
    N.was = true;
    hoopFrame(n);
    const A = RN.fishA, B = RN.fishB, rf = (RN.fishR || 0.05) * 0.8;
    const cp = A && B && FG.fish3 && FG.fish3.caps && FG.fish3.caps.on ? FG.fish3.caps : null;
    // 预计算鱼身轮廓包围盒与精确最低接触面 realMinY（按侧躺鱼椭圆半厚 w 与半高 h 的真实竖向投影，误差 < 2 mm！）
    let fx0 = 1e9, fx1 = -1e9, fy0 = 1e9, fy1 = -1e9, fz0 = 1e9, fz1 = -1e9, realMinY = 1e9;
    if (cp && cp.nst > 1) {
      for (let i = 0; i < cp.nst; i++) {
        const Si = cp.st[i], sc = Si.c, sm = Math.max(Si.h, Si.w) + 0.025;
        if (sc.x - sm < fx0) fx0 = sc.x - sm; if (sc.x + sm > fx1) fx1 = sc.x + sm;
        if (sc.y - sm < fy0) fy0 = sc.y - sm; if (sc.y + sm > fy1) fy1 = sc.y + sm;
        if (sc.z - sm < fz0) fz0 = sc.z - sm; if (sc.z + sm > fz1) fz1 = sc.z + sm;
        const eyY = Math.sqrt(Math.max(0, 1 - Si.n.y * Si.n.y - Si.ax.y * Si.ax.y));
        const extY = Math.hypot(Si.h * eyY, Si.w * Si.n.y);
        if (sc.y - extY < realMinY) realMinY = sc.y - extY;
      }
    }
    const usePier = !!(PR && PR.solidReady && !(FG.boat && FG.boat.onBoard));
    const sub = 2, h = Math.min(dt, 1 / 30) / sub;
    const airDmp = RN.inNet ? 5.2 : 1.8;          // 湿网衣兜住鱼时高阻尼贴身承托，不再像弹簧蹦床一样乱颤
    const gAir = RN.inNet && (RN.show || 0) < 0.5 ? 11.2 : 9.8;
    const iters = RN.inNet ? 7 : 5;
    for (let s = 0; s < sub; s++) {
      for (let p = NT; p < NP; p++) {
        const k = p * 3, y = X[k + 1], wet = y < 0;
        const dmp = Math.exp(-h * (wet ? 14 : airDmp));
        const vx = (X[k] - Q[k]) * dmp, vy = (X[k + 1] - Q[k + 1]) * dmp, vz = (X[k + 2] - Q[k + 2]) * dmp;
        Q[k] = X[k]; Q[k + 1] = X[k + 1]; Q[k + 2] = X[k + 2];
        X[k] += vx; X[k + 1] += vy - (wet ? 9.8 * 0.12 : gAir) * h * h; X[k + 2] += vz;   // 湿尼龙在水里几乎不沉
      }
      // 网圈上的一圈钉死
      for (let j = 0; j < NT; j++) {
        const th = (j / NT) * Math.PI * 2, k = j * 3;
        b.copy(C).addScaledVector(e1, N.R * Math.cos(th)).addScaledVector(e2, N.R * Math.sin(th));
        X[k] = Q[k] = b.x; X[k + 1] = Q[k + 1] = b.y; X[k + 2] = Q[k + 2] = b.z;
      }
      // 网兜外法线：经向 × 纬向切线，朝向“离开网口轴线 + 朝兜底”那一侧
      if (cp) {
        for (let i = 1; i <= NV; i++) for (let j = 0; j < NT; j++) {
          const p = id(i, j) * 3, a1 = id(i, j + 1) * 3, a0 = id(i, j - 1) * 3, b1 = id(Math.min(NV, i + 1), j) * 3, b0 = id(i - 1, j) * 3;
          const tx = X[a1] - X[a0], ty = X[a1 + 1] - X[a0 + 1], tz = X[a1 + 2] - X[a0 + 2], mx = X[b1] - X[b0], my = X[b1 + 1] - X[b0 + 1], mz = X[b1 + 2] - X[b0 + 2];
          let nx = ty * mz - tz * my, ny = tz * mx - tx * mz, nz = tx * my - ty * mx;
          const rx = X[p] - C.x, ry = X[p + 1] - C.y, rz = X[p + 2] - C.z, rh = rx * n.x + ry * n.y + rz * n.z;
          const ox = rx - n.x * rh - n.x * 0.3, oy = ry - n.y * rh - n.y * 0.3, oz = rz - n.z * rh - n.z * 0.3;
          if (nx * ox + ny * oy + nz * oz < 0) { nx = -nx; ny = -ny; nz = -nz; }
          const l = Math.hypot(nx, ny, nz) || 1; ON[p] = nx / l; ON[p + 1] = ny / l; ON[p + 2] = nz / l;
        }
      }
      // 鱼在空中网兜里时：受鱼体真实重量绷直贴合！消除鱼腹下方空荡荡垂挂的“空气空袋”，网底紧贴托住鱼身、侧壁绷出自然受重锥面！
      const cradleActive = !!(RN.inNet && cp && cp.nst > 1 && realMinY < 1e8 && C.y > 0.08 && !usePier);
      const fishCx = cradleActive ? (fx0 + fx1) * 0.5 : C.x;
      const fishCz = cradleActive ? (fz0 + fz1) * 0.5 : C.z;
      const fishFloorY = cradleActive ? (realMinY - 0.008) : -1e9;
      for (let it = 0; it < iters; it++) {
        for (let c = 0; c < nCons; c++) {
          const p0 = cA[c], p1 = cB[c], i0 = p0 * 3, i1 = p1 * 3, rest = cL[c];
          const dx = X[i1] - X[i0], dy = X[i1 + 1] - X[i0 + 1], dz = X[i1 + 2] - X[i0 + 2], dl = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (dl <= rest || dl < 1e-7) continue;                      // 网线只拉不推
          const w0 = p0 < NT ? 0 : 1, w1 = p1 < NT ? 0 : 1, ws = w0 + w1; if (!ws) continue;
          const f = (dl - rest) / dl / ws;
          X[i0] += dx * f * w0; X[i0 + 1] += dy * f * w0; X[i0 + 2] += dz * f * w0;
          X[i1] -= dx * f * w1; X[i1 + 1] -= dy * f * w1; X[i1 + 2] -= dz * f * w1;
        }
        if (cradleActive && it >= iters - 3) {
          for (let i = 1; i <= NV; i++) {
            for (let j = 0; j < NT; j++) {
              const k = id(i, j) * 3;
              const drx = X[k] - C.x, drz = X[k + 2] - C.z;
              // 宽底平兜承托：绝不向内收窄挤坏鱼身，仅轻柔托起超出鱼腹底面的多余下垂，呈现平整饱满的宽底承重网兜！
              const bowlFloor = fishFloorY + Math.min(0.035, (drx * drx + drz * drz) * 0.22);
              if (X[k + 1] < bowlFloor) {
                X[k + 1] += (bowlFloor - X[k + 1]) * 0.65;
                Q[k + 1] += (X[k + 1] - Q[k + 1]) * 0.65;
              }
            }
          }
        }
        if (it >= iters - 2) {
          const bt = FG.boat && FG.boat.onBoard ? FG.boat : null;
          const bMode = bt ? (RN.boatMode || ((RN.inNet || (RN.show || 0) > 0.25 || RN.relT >= 0) ? 'above' : 'out')) : 'out';
          for (let p = NT; p < NP; p++) {
            const k = p * 3;
            if (bt && bt.clearHull) {
              fp.set(X[k], X[k + 1], X[k + 2]);
              if (bt.clearHull(fp, 0.018, bMode)) {
                X[k] = fp.x; X[k + 1] = fp.y; X[k + 2] = fp.z;
                Q[k] += (X[k] - Q[k]) * 0.55; Q[k + 1] += (X[k + 1] - Q[k + 1]) * 0.55; Q[k + 2] += (X[k + 2] - Q[k + 2]) * 0.55;
              }
            } else if (usePier) pierPush(k);
            else if (Math.abs(X[k]) < DECK_HW && X[k + 2] > DECK_Z - 0.012 && X[k + 1] < DECK + 0.01 && X[k + 1] > DECK - 0.16) {
              if (DECK + 0.01 - X[k + 1] < X[k + 2] - (DECK_Z - 0.012)) { X[k + 1] = DECK + 0.01; Q[k] += (X[k] - Q[k]) * 0.6; Q[k + 2] += (X[k + 2] - Q[k + 2]) * 0.6; }
              else X[k + 2] = DECK_Z - 0.012;
            }
            if (A && B) {
              if (cp) {
                if (cp.nst <= 1 || (X[k] >= fx0 && X[k] <= fx1 && X[k + 1] >= fy0 && X[k + 1] <= fy1 && X[k + 2] >= fz0 && X[k + 2] <= fz1)) pushFishCaps(k, cp);
              } else pushFish(k, A, B, rf);
            }
          }
        }
      }
    }
    if (cp && cp.nst > 1) cellPass(cp);
    if (usePier) { pierCellPass(); for (let p = NT; p < NP; p++) pierPush(p * 3); }   // 最后再挡一次木头：桥板优先
    else if (FG.boat && FG.boat.onBoard && FG.boat.clearHull) {
      const bt = FG.boat, bMode = RN.boatMode || ((RN.inNet || (RN.show || 0) > 0.25 || RN.relT >= 0) ? 'above' : 'out');
      for (let p = NT; p < NP; p++) {
        const k = p * 3; fp.set(X[k], X[k + 1], X[k + 2]);
        if (bt.clearHull(fp, 0.016, bMode)) { X[k] = fp.x; X[k + 1] = fp.y; X[k + 2] = fp.z; }
      }
    }
    // 写进网格
    const P = bagGeo.attributes.position.array;
    for (let i = 0; i <= NV; i++) for (let j = 0; j <= NT; j++) { const s = id(i, j) * 3, t = (i * (NT + 1) + j) * 3; P[t] = X[s]; P[t + 1] = X[s + 1]; P[t + 2] = X[s + 2]; }
    bagGeo.attributes.position.needsUpdate = true; bagGeo.computeVertexNormals();
    // 动态切换网兜渲染顺序：入水时在半透明水面（-1）之前画（-3）以透视水下网袋；提离水面凌空端网时在水面之后画（1），彻底避免远处湖水倒影盖过空中网衣！
    bag.renderOrder = C.y > 0.08 ? 1 : -3;
    // 湿了颜色更深、更亮；保持足够麻绳温润明度，赏鱼时能清晰看到菱形网兜稳托鱼身
    const wet = clamp(-C.y / 0.15 + 0.5, 0, 1);
    N.wetK = Math.max(wet, (N.wetK || 0) - dt * 0.05);
    bagMat.color.setRGB(0.28, 0.21, 0.13).multiplyScalar(1 - 0.28 * N.wetK); bagMat.roughness = 0.78 - 0.30 * N.wetK;
  };
})();
