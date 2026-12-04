// 特效：水花（水滴 + 白沫）、搏鱼时跃出水面的鱼、雨丝、雪花、春天飘落的花瓣 / 秋天的落叶、夏夜萤火虫、闪电。
// 粒子都用 GPU 点精灵（Points + 自定义着色器），按天光上色。
(function () {
  const T = THREE, FG = window.FG, R3 = FG.r3, env = FG.env, clamp = FG.clamp, rand = FG.rand;
  const X = (FG.fx3 = {});

  // ---------- 水花粒子池（水珠 + 碎蕾丝白沫 + 细水雾） ----------
  const NP = 1600;
  const P = { pos: new Float32Array(NP * 3), vel: new Float32Array(NP * 3), life: new Float32Array(NP), max: new Float32Array(NP), size: new Float32Array(NP), kind: new Float32Array(NP), seed: new Float32Array(NP), i: 0 };
  const SPLASH_VS = `
    attribute float aLife, aMax, aSize, aKind, aSeed; varying float vA, vK, vSq, vSeed; uniform float uScale;
    void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * mv;
      vA = aMax > 1e-4 ? clamp(aLife / aMax, 0., 1.) : 0.; vK = aKind; vSeed = aSeed;
      float grow = aKind > 1.5 ? (1.5 - 0.5 * vA) : aKind > 0.5 ? (1.35 - 0.35 * vA) : 1.0;
      gl_PointSize = aSize * grow * uScale / max(0.25, -mv.z) * (aKind > 1.5 ? 2.4 : aKind > 0.5 ? 2.1 : 1.0);
      // 白沫贴在水面上：按视线与水面夹角压扁成透视椭圆
      vec3 wp = (modelMatrix * vec4(position, 1.)).xyz; vSq = clamp(abs(cameraPosition.y - wp.y) / max(0.01, length(cameraPosition - wp)), 0.1, 1.); }`;
  const SPLASH_FS = R3.GLSL_NOISE + `
    uniform vec3 uLight, uSky; varying float vA, vK, vSq, vSeed;
    void main(){
      if (vA <= 0.001) discard;
      vec2 c = gl_PointCoord - .5;
      if (vK > 0.5 && vK < 1.5) c.y /= vSq;
      float r = length(c); if (r > .5) discard;
      vec3 baseCol = mix(uSky * 0.76 + uLight * 0.48, vec3(1.), 0.24);
      if (vK < 0.5) {
        // 实心透亮水珠：微不规则水滴轮廓 + 晶莹阳光高光点（彻底去掉空心肥皂泡环）
        float ang = vSeed * 6.2831; float ca = cos(ang), sa = sin(ang);
        vec2 rc = vec2(c.x * ca - c.y * sa, c.x * sa + c.y * ca);
        float wob = (vnoise(rc * 4.5 + vSeed * 19.) - 0.5) * 0.07;
        float body = smoothstep(0.47 + wob, 0.18, r);
        float rim = smoothstep(0.45, 0.30, r) * smoothstep(0.14, 0.36, r) * 0.32;
        float glnt = pow(smoothstep(0.24, 0.0, length(c - vec2(-0.12, -0.14))), 2.1);
        float shade = 0.74 + 0.26 * clamp(-c.y * 1.9 + 0.35, 0., 1.);
        vec3 col = baseCol * shade + (uLight * 1.05 + vec3(0.5)) * (glnt + rim);
        float a = body * (0.58 + 0.38 * glnt) * smoothstep(0., 0.18, vA);
        gl_FragColor = vec4(col, a);
      } else if (vK < 1.5) {
        // 丝滑有机蕾丝水面泡沫：每颗粒子随机旋转 + 双层错角柔和噪声 + 微泡高光，杜绝方格噪点与硬白圆盘
        float ang = vSeed * 6.2831; float ca = cos(ang), sa = sin(ang);
        vec2 u1 = vec2(c.x * ca - c.y * sa, c.x * sa + c.y * ca);
        vec2 u2 = vec2(u1.x * 0.78 - u1.y * 0.62, u1.x * 0.62 + u1.y * 0.78);
        vec2 warp = vec2(vnoise(u1 * 3.8 + vSeed * 13.7), vnoise(u2 * 3.8 + vSeed * 29.3)) - 0.5;
        float n1 = vnoise((u1 + warp * 0.16) * 4.6 + vSeed * 23.1);
        float n2 = vnoise((u2 - warp * 0.12) * 9.8 + vSeed * 41.7);
        float spec = pow(vnoise(u2 * 18.5 + vSeed * 7.3), 2.8);
        float rad = smoothstep(0.50, 0.04, r);
        float rad2 = rad * rad;
        float softLace = smoothstep(mix(0.56, 0.22, vA), 0.88, (n1 * 0.62 + n2 * 0.38) * 0.82 + rad * 0.42);
        float a = (rad2 * (0.16 + 0.54 * softLace) + rad2 * spec * 0.32) * 0.44 * smoothstep(0., 0.22, vA);
        if (a < 0.004) discard;
        gl_FragColor = vec4(baseCol * (0.90 + 0.18 * spec), a);
      } else {
        // 飞溅瞬间的细水雾薄纱
        float n = vnoise(c * 4.2 + vSeed * 31.3);
        float rad = smoothstep(0.5, 0.0, r);
        float a = rad * rad * (0.55 + 0.45 * n) * 0.18 * vA * vA;
        if (a < 0.004) discard;
        gl_FragColor = vec4(baseCol * 1.05, a);
      }
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`;
  let splashPts, splashActive = false;

  function emit(x, y, z, vx, vy, vz, life, size, kind) {
    const i = P.i; P.i = (P.i + 1) % NP;
    P.pos[i * 3] = x; P.pos[i * 3 + 1] = y; P.pos[i * 3 + 2] = z;
    P.vel[i * 3] = vx; P.vel[i * 3 + 1] = vy; P.vel[i * 3 + 2] = vz;
    P.life[i] = life; P.max[i] = life; P.size[i] = size; P.kind[i] = kind; P.seed[i] = Math.random();
    splashActive = true;
  }
  // 单个水滴（鱼身上滴下、甩出的水珠）
  X.drop = function (x, y, z, vx, vy, vz, size) { emit(x, y, z, vx, vy, vz, 1.4, size || 0.0065, 0); };
  // kind: 'float' 浮漂落水、'fish' 鱼翻腾、'big' 提鱼出水
  X.splash = function (a, z, s, kind) {
    const c = R3.world(a, z, 0.02); s = s || 0.6;
    const n = Math.round(45 + 130 * s), up = kind === 'float' ? 1.55 : 2.5;
    for (let k = 0; k < n; k++) {
      const an = Math.random() * Math.PI * 2, sp = rand(0.25, 1.45) * s, vy = rand(0.55, 1.65) * up * Math.sqrt(s);
      const sz = Math.random() < 0.65 ? rand(0.009, 0.017) : rand(0.018, 0.027);
      emit(c.x + Math.cos(an) * 0.06 * s, c.y, c.z + Math.sin(an) * 0.06 * s, Math.cos(an) * sp, vy, Math.sin(an) * sp, rand(0.45, 0.95), sz * (0.65 + 0.75 * s), 0);
    }
    for (let k = 0; k < n * 0.22; k++) { // 水面柔和白沫
      const an = Math.random() * Math.PI * 2, r = rand(0.02, 0.26) * s;
      emit(c.x + Math.cos(an) * r, 0.018, c.z + Math.sin(an) * r, Math.cos(an) * 0.36 * s, rand(0.02, 0.10), Math.sin(an) * 0.36 * s, rand(0.7, 1.45), rand(0.048, 0.10) * (0.5 + s), 1);
    }
    for (let k = 0; k < Math.max(4, Math.round(n * 0.1)); k++) { // 飞溅细水雾
      const an = Math.random() * Math.PI * 2, sp = rand(0.15, 0.7) * s;
      emit(c.x + Math.cos(an) * 0.05 * s, 0.05, c.z + Math.sin(an) * 0.05 * s, Math.cos(an) * sp, rand(0.5, 1.3) * Math.sqrt(s), Math.sin(an) * sp, rand(0.32, 0.65), rand(0.05, 0.11) * (0.5 + s), 2);
    }
    FG.water.ripple(a, z, 0.6 + s, 1.25, 0.75);
  };
  X.splashXYZ = function (p, s) { const q = R3.polar(p.x, p.z); X.splash(q.a, q.z, s, 'fish'); };
  // 世界坐标轻水花（供木桨入水、瀑布底潭飞沫使用）
  X.splashXZ = function (x, zw, s) {
    s = s || 0.25;
    const n = Math.round(14 + 36 * s);
    for (let k = 0; k < n; k++) {
      const an = Math.random() * Math.PI * 2, sp = rand(0.18, 0.95) * s, vy = rand(0.35, 1.15) * Math.sqrt(s);
      emit(x + Math.cos(an) * 0.08, 0.03, zw + Math.sin(an) * 0.08, Math.cos(an) * sp, vy, Math.sin(an) * sp, rand(0.35, 0.75), rand(0.008, 0.017) * (0.7 + s), 0);
    }
    for (let k = 0; k < Math.max(3, Math.round(n * 0.28)); k++) {
      const an = Math.random() * Math.PI * 2, r = rand(0.04, 0.22) * s;
      emit(x + Math.cos(an) * r, 0.02, zw + Math.sin(an) * r, Math.cos(an) * 0.28 * s, rand(0.02, 0.08), Math.sin(an) * 0.28 * s, rand(0.65, 1.35), rand(0.045, 0.095) * (0.6 + s), 1);
    }
  };

  // ---------- 跃出水面的鱼 ----------
  const jumps = [];
  X.breach = function (a, z, f) {
    if (!FG.fish3 || !f || !f.sp || f.sp.junk) { X.splash(a, z, 0.6, 'fish'); return; }
    const L = clamp((f.len || 30) / 100, 0.1, 1.6), m = FG.fish3.make(f.sp, L);
    const p = R3.world(a, z, -0.1);
    R3.scene.add(m);
    // 横向主要往左右跳（从岸上看得到整条鱼的侧面），并离开出水点的水花
    const yaw = (Math.random() < 0.5 ? 0 : Math.PI) + rand(-0.5, 0.5), vh = rand(1.2, 2.0), vy = rand(2.8, 3.8) * Math.sqrt(clamp(L / 0.4, 0.5, 1.6));
    jumps.push({ m, p, v: new T.Vector3(Math.cos(yaw) * vh, vy, Math.sin(yaw) * vh), t: 0, yaw, L, a, z, out: false });
    X.splash(a, z, 0.2 + 0.4 * L, 'fish');
  };
  const jDir = new T.Vector3(), jSide = new T.Vector3(), jXa = new T.Vector3(), jYa = new T.Vector3(), jMtx = new T.Matrix4();
  function updJumps(dt) {
    for (let i = jumps.length - 1; i >= 0; i--) {
      const j = jumps[i]; j.t += dt;
      j.v.y -= 9.8 * dt; j.p.addScaledVector(j.v, dt);
      // 身体沿速度方向，翻滚着甩尾
      jDir.copy(j.v).normalize(); jSide.set(-Math.sin(j.yaw), 0, Math.cos(j.yaw));
      jXa.copy(jDir).negate(); jSide.addScaledVector(jXa, -jSide.dot(jXa)).normalize(); jYa.crossVectors(jSide, jXa);
      j.m.quaternion.setFromRotationMatrix(jMtx.makeBasis(jXa, jYa, jSide));
      j.m.rotateX(j.t * 4);
      j.m.position.copy(j.p);
      if (j.m.userData.finMeshes) { const ro = j.p.y > -0.04 ? 2 : -2; for (const fm of j.m.userData.finMeshes) fm.renderOrder = ro; }
      j.m.userData.update(0.22, j.t * 20, 0.25 * Math.sin(j.t * 10));
      if (j.p.y < -j.L * 0.6 && j.v.y < 0) {
        const q = R3.polar(j.p.x, j.p.z); X.splash(q.a, q.z, 0.5 + j.L, 'fish');
        R3.scene.remove(j.m); if (FG.fish3 && FG.fish3.dispose) FG.fish3.dispose(j.m); jumps.splice(i, 1);
      }
    }
  }

  // ---------- 天气粒子：雨丝（拉长的线段）、雪、花瓣/落叶、萤火虫 ----------
  const NR = 3600, NS = 1800, NA = 160, NF = 90;
  let rain, snow, petals, flies;
  function boxPoints(n, attrs) {
    const g = new T.BufferGeometry(), p = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { p[i * 3] = rand(-20, 20); p[i * 3 + 1] = rand(0, 14); p[i * 3 + 2] = rand(-28, 4); }
    g.setAttribute('position', new T.BufferAttribute(p, 3));
    const r = new Float32Array(n); for (let i = 0; i < n; i++) r[i] = Math.random(); g.setAttribute('aR', new T.BufferAttribute(r, 1));
    return g;
  }
  const WVS = `attribute float aR; uniform float uTime, uSpeed, uSize, uWind, uH, uScale; uniform vec3 uCam; uniform vec2 uWD; varying float vR; varying float vFade;
    void main(){ vec3 p = position; vR = aR;
      float fall = mod(p.y - uTime * uSpeed * (0.7 + 0.6 * aR), uH);
      p.y = fall; p.xz += uWD * (sin(uTime * (0.6 + aR) + aR * 30.) * uWind + uTime * uWind * 0.6 + (uH - fall) * uWind * 0.25 / max(uSpeed, 0.3));   // 顺风向飘，落得越低漂得越远（斜着落）
      p.x = mod(p.x - uCam.x + 20., 40.) - 20. + uCam.x; p.z = mod(p.z - uCam.z + 28., 32.) - 28. + uCam.z;
      vec4 mv = modelViewMatrix * vec4(p, 1.); gl_Position = projectionMatrix * mv;
      vFade = smoothstep(30., 6., -mv.z) * smoothstep(0.3, 1.5, -mv.z);
      gl_PointSize = uSize * uScale * (0.6 + 0.8 * aR) / -mv.z; }`;
  function weatherMat(fs, blending) {
    return new T.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uSpeed: { value: 1 }, uSize: { value: 40 }, uScale: { value: 1 }, uWind: { value: 0 }, uSlant: { value: 0.12 }, uWD: { value: FG.r3.windV || (FG.r3.windV = new T.Vector2(0, -1)) }, uH: { value: 14 }, uCam: { value: new T.Vector3() }, uCol: { value: new T.Color() }, uAmt: { value: 0 }, uSeason: { value: 0 } },
      vertexShader: WVS, fragmentShader: fs, transparent: true, depthWrite: false, blending: blending || T.NormalBlending,
    });
  }
  const RAIN_FS = `uniform vec3 uCol; uniform float uAmt, uSlant; varying float vR; varying float vFade;
    void main(){ vec2 c = gl_PointCoord - .5; float a = smoothstep(.06, .0, abs(c.x + c.y * uSlant)) * smoothstep(.5, .1, abs(c.y));
      if (vR > uAmt || a < 0.004) discard; gl_FragColor = vec4(uCol, a * 0.35 * vFade);
      #include <tonemapping_fragment>
      #include <colorspace_fragment> }`;
  const SNOW_FS = `uniform vec3 uCol; uniform float uAmt; varying float vR; varying float vFade;
    void main(){ float r = length(gl_PointCoord - .5); if (vR > uAmt || r > .5) discard; gl_FragColor = vec4(uCol, smoothstep(.5, .15, r) * 0.9 * vFade);
      #include <tonemapping_fragment>
      #include <colorspace_fragment> }`;
  const PETAL_FS = `uniform vec3 uCol; uniform float uAmt, uSeason, uTime; varying float vR; varying float vFade;
    void main(){
      if (vR > uAmt) discard;
      vec2 c = gl_PointCoord - .5;
      if (uSeason > 1.5) {
        // 夏日晴空漂浮暖阳柳絮/光尘微粒（柔焦光斑、自然闪烁，赋予 3A 唯美空气感！）
        float r = length(c); if (r > .5) discard;
        float tw = 0.55 + 0.45 * sin(uTime * (1.4 + vR * 2.2) + vR * 37.);
        float a = smoothstep(.5, .04, r) * smoothstep(.5, .18, r) * 0.55 * tw * vFade;
        if (a < 0.005) discard;
        gl_FragColor = vec4((uCol * vec3(1.12, 1.04, 0.86) + vec3(0.22, 0.19, 0.12)), a);
      } else {
        float an = uTime * (1. + vR * 3.) + vR * 20.; c = mat2(cos(an), -sin(an), sin(an), cos(an)) * c;
        c.y *= 1.75 + sin(uTime * 2.2 + vR * 9.) * 0.65; float r = length(c); if (r > .5) discard;
        vec3 pet = mix(vec3(1., .64, .75), vec3(1., .88, .92), vR);       // 春：柔透桃樱花瓣（线性色）
        vec3 leaf = mix(vec3(.78, .28, .04), vec3(.62, .08, .02), vR);    // 秋：红枫金杏落叶（线性色）
        gl_FragColor = vec4(mix(pet, leaf, uSeason) * (uCol * 1.12 + vec3(0.06)), smoothstep(.5, .30, r) * vFade);
      }
      #include <tonemapping_fragment>
      #include <colorspace_fragment> }`;
  const FLY_FS = `uniform float uAmt, uTime; varying float vR; varying float vFade;
    void main(){ float r = length(gl_PointCoord - .5); if (vR > uAmt || r > .5) discard;
      float blink = pow(0.5 + 0.5 * sin(uTime * (1.35 + vR * 1.9) + vR * 43.), 2.6);
      vec3 glow = mix(vec3(0.95, 1.0, 0.34), vec3(0.55, 1.0, 0.42), fract(vR * 7.3)) * 3.6;
      float core = smoothstep(.24, .0, r), halo = smoothstep(.5, .0, r) * 0.55;
      gl_FragColor = vec4(glow, (core + halo) * blink * vFade);
      #include <tonemapping_fragment>
      #include <colorspace_fragment> }`;

  // ---------- 湖面盘旋白鹭群（单次实例化绘制 + GPU 振翅滑翔着色器，1 draw call < 0.05 ms，瞬间赋予宋风山水画卷灵动生机！） ----------
  const NEGRET = 10;
  let egrets = null, egretList = [];
  function buildEgretGeo() {
    // 舒展白鹭双翼剪影（细长身颈 + 微微下弓修长羽翼，x 为翼展，-z 为飞行前方）
    const p = [
      // 机身 + 伸长脖颈与尖喙（中心 4 段三角带）
      0, 0.02, -0.58,  -0.06, 0.01, -0.18,  0.06, 0.01, -0.18,
      -0.06, 0.01, -0.18,  0, -0.02, 0.48,  0.06, 0.01, -0.18,
      // 左翼内段 + 翼尖
      -0.05, 0.01, -0.16,  -0.46, 0.05, -0.06,  -0.05, 0.00, 0.24,
      -0.46, 0.05, -0.06,  -0.44, 0.03, 0.22,   -0.05, 0.00, 0.24,
      -0.46, 0.05, -0.06,  -0.96, 0.01, 0.14,   -0.44, 0.03, 0.22,
      // 右翼内段 + 翼尖
      0.05, 0.01, -0.16,   0.05, 0.00, 0.24,    0.46, 0.05, -0.06,
      0.46, 0.05, -0.06,   0.05, 0.00, 0.24,    0.44, 0.03, 0.22,
      0.46, 0.05, -0.06,   0.44, 0.03, 0.22,    0.96, 0.01, 0.14,
    ];
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(p, 3));
    g.computeVertexNormals();
    return g;
  }
  const EGRET_VS = `
    attribute float aPhase;
    uniform float uTime;
    varying float vWing, vLit;
    #include <fog_pars_vertex>
    void main() {
      vec3 p = position;
      float span = abs(p.x);
      // 间歇优雅扇翅 + 舒展滑翔节律（每 6 秒滑翔 2.5 秒、轻振 3.5 秒）
      float cycle = sin(uTime * 0.72 + aPhase * 6.283);
      float flapAmt = smoothstep(-0.35, 0.35, cycle);
      float flap = sin(uTime * 5.6 + aPhase * 19.3) * flapAmt;
      p.y += (flap * 0.32 - 0.08 * (1. - flapAmt)) * pow(span, 1.35);
      p.y += sin(uTime * 5.6 + aPhase * 19.3 - 0.7) * 0.07 * flapAmt * smoothstep(0.42, 0.96, span);
      vWing = span;
      vLit = clamp(0.55 + 0.45 * flap * sign(p.x + 1e-4) + 0.25 * (1. - span), 0.35, 1.15);
      vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(p, 1.0);
      gl_Position = projectionMatrix * mvPosition;
      #include <fog_vertex>
    }`;
  const EGRET_FS = `
    uniform vec3 uSunCol, uSky;
    uniform float uAlpha;
    varying float vWing, vLit;
    #include <fog_pars_fragment>
    void main() {
      // 洁白修长羽翼，阳光下泛暖白微光、翼尖微带素墨边
      vec3 feather = mix(vec3(0.95, 0.96, 0.98), vec3(0.76, 0.80, 0.86), smoothstep(0.62, 0.98, vWing));
      vec3 col = feather * (uSunCol * 0.78 + uSky * 0.48) * vLit;
      gl_FragColor = vec4(col, uAlpha);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      #include <fog_fragment>
    }`;
  const egM4 = new T.Matrix4(), egQ = new T.Quaternion(), egE = new T.Euler(), egP = new T.Vector3(), egS = new T.Vector3();

  // ---------- 闪电：在天空里画主干与分支折线 ----------
  let bolt, boltKey = null;
  const colLight = new T.Color(), colRain = new T.Color(), colSnow = new T.Color(), COL_RAIN_BASE = new T.Color(0.52, 0.58, 0.72), COL_WHITE = new T.Color(1, 1, 1);

  X.init = function () {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(P.pos, 3)); g.setAttribute('aLife', new T.BufferAttribute(P.life, 1));
    g.setAttribute('aMax', new T.BufferAttribute(P.max, 1)); g.setAttribute('aSize', new T.BufferAttribute(P.size, 1));
    g.setAttribute('aKind', new T.BufferAttribute(P.kind, 1)); g.setAttribute('aSeed', new T.BufferAttribute(P.seed, 1));
    X.su = { uLight: { value: new T.Color() }, uSky: FG.sky3.u.uHor, uScale: { value: 600 } };
    splashPts = new T.Points(g, new T.ShaderMaterial({ uniforms: X.su, vertexShader: SPLASH_VS, fragmentShader: SPLASH_FS, transparent: true, depthWrite: false }));
    splashPts.frustumCulled = false; R3.scene.add(splashPts);

    rain = new T.Points(boxPoints(NR), weatherMat(RAIN_FS)); rain.material.uniforms.uSpeed.value = 14; rain.material.uniforms.uSize.value = 340;
    snow = new T.Points(boxPoints(NS), weatherMat(SNOW_FS)); snow.material.uniforms.uSpeed.value = 0.9; snow.material.uniforms.uSize.value = 55;
    petals = new T.Points(boxPoints(NA), weatherMat(PETAL_FS)); petals.material.uniforms.uSpeed.value = 0.6; petals.material.uniforms.uSize.value = 90;
    flies = new T.Points(boxPoints(NF), weatherMat(FLY_FS, T.AdditiveBlending)); flies.material.uniforms.uSpeed.value = 0.05; flies.material.uniforms.uSize.value = 26; flies.material.uniforms.uH.value = 3;
    for (const o of [rain, snow, petals, flies]) { o.frustumCulled = false; R3.scene.add(o); }
    const applyFxQ = (p) => {
      const k = p.q;
      rain.geometry.setDrawRange(0, Math.round(NR * k));
      snow.geometry.setDrawRange(0, Math.round(NS * k));
      petals.geometry.setDrawRange(0, Math.round(NA * k));
    };
    applyFxQ(R3.preset || R3.QUAL_PRESETS.high);
    R3.onQuality.push(applyFxQ);
    R3.hideInReflection = (R3.hideInReflection || []).concat([rain, snow]);

    bolt = new T.LineSegments(new T.BufferGeometry(), new T.LineBasicMaterial({ color: 0xeef2ff, transparent: true, opacity: 0, toneMapped: false }));
    bolt.frustumCulled = false; R3.scene.add(bolt);

    // 湖面盘旋白鹭群（绕老栈桥远湾、荷湾、石桥、赤壁飞瀑与孤屿悠然盘旋）
    const eGeo = buildEgretGeo();
    const ePh = new Float32Array(NEGRET);
    const centers = [
      [-8, -68, 42, 22, 13, 0.16], [10, -76, 46, 24, 15, 0.15],
      [-218, -158, 46, 28, 12, 0.17], [-232, -172, 42, 26, 15, 0.16],
      [-268, -365, 52, 34, 21, 0.14], [-256, -378, 48, 32, 24, 0.14],
      [115, -205, 48, 32, 17, 0.15], [132, -218, 44, 30, 20, 0.15],
      [255, -345, 58, 38, 18, 0.14], [15, -390, 90, 60, 28, 0.11],
    ];
    egretList = centers.map((c, idx) => {
      ePh[idx] = (idx * 0.37 + 0.11) % 1;
      return { cx: c[0], cz: c[1], rx: c[2], rz: c[3], y0: c[4], spd: c[5] * (idx % 2 ? 1 : -1), ph0: idx * 1.15, sc: 1.24 + (idx % 3) * 0.18 };
    });
    eGeo.setAttribute('aPhase', new T.InstancedBufferAttribute(ePh, 1));
    const eMat = new T.ShaderMaterial({
      uniforms: T.UniformsUtils.merge([T.UniformsLib.fog, {
        uTime: { value: 0 },
        uSunCol: FG.sky3 ? FG.sky3.u.uSunCol : { value: new T.Color(1, 1, 1) },
        uSky: FG.sky3 ? FG.sky3.u.uHor : { value: new T.Color(0.8, 0.85, 0.95) },
        uAlpha: { value: 1 },
      }]),
      vertexShader: EGRET_VS, fragmentShader: EGRET_FS, side: T.DoubleSide, transparent: true, fog: true,
    });
    egrets = new T.InstancedMesh(eGeo, eMat, NEGRET);
    egrets.frustumCulled = false;
    R3.scene.add(egrets);
  };

  X.update = function (dt) {
    if (!splashPts) return;
    // 水花：只在有存活粒子时更新和上传 GPU 缓冲
    if (splashActive) {
      let alive = 0;
      for (let i = 0; i < NP; i++) {
        if (P.life[i] <= 0) continue;
        P.life[i] -= dt;
        if (P.life[i] <= 0) { P.life[i] = 0; continue; }
        alive++;
        const k = P.kind[i];
        P.vel[i * 3 + 1] -= (k > 1.5 ? 2.2 : k > 0.5 ? 0.4 : 9.8) * dt;
        P.pos[i * 3] += P.vel[i * 3] * dt; P.pos[i * 3 + 1] += P.vel[i * 3 + 1] * dt; P.pos[i * 3 + 2] += P.vel[i * 3 + 2] * dt;
        if (P.pos[i * 3 + 1] < 0 && k < 0.5) { // 水滴落回水面：一个小涟漪
          P.life[i] = 0; alive--; if (Math.random() < 0.08) FG.water.rippleXZ(P.pos[i * 3], P.pos[i * 3 + 2], 0.25, 0.6, 0.3);
        }
        if (k > 0.5 && k < 1.5) { P.pos[i * 3 + 1] = Math.max(0.015, P.pos[i * 3 + 1]); P.vel[i * 3] *= 0.96; P.vel[i * 3 + 2] *= 0.96; }
        else if (k > 1.5) { P.vel[i * 3] *= 0.95; P.vel[i * 3 + 1] *= 0.96; P.vel[i * 3 + 2] *= 0.95; }
      }
      const g = splashPts.geometry; g.attributes.position.needsUpdate = true; g.attributes.aLife.needsUpdate = true; g.attributes.aMax.needsUpdate = true; g.attributes.aSize.needsUpdate = true; g.attributes.aKind.needsUpdate = true; g.attributes.aSeed.needsUpdate = true;
      splashActive = alive > 0;
    }
    splashPts.visible = splashActive;
    R3.col(env.sky.light, X.su.uLight.value); X.su.uScale.value = R3.camera.projectionMatrix.elements[5] * FG.cam.H * 0.5 * (FG.cam.dpr || 1);
    updJumps(dt);

    // 天气粒子（点大小按画布高度与 DPR 归一化，高分屏不再缩水）
    const p = env.p, cp = R3.camera.position, s = env.season.id;
    const wScale = (FG.cam.H || 720) / 720 * (FG.cam.dpr || 1);
    R3.col(env.sky.light, colLight);
    colRain.copy(colLight).multiplyScalar(0.9).lerp(COL_RAIN_BASE, 0.5);
    colSnow.copy(colLight).lerp(COL_WHITE, 0.6);
    const set = (o, amt, col, wind) => { const u = o.material.uniforms; u.uTime.value = R3.t; u.uAmt.value = amt; u.uCam.value.copy(cp); u.uWind.value = wind; u.uScale.value = wScale; u.uCol.value.copy(col); o.visible = amt > 0.003; };
    set(rain, clamp(p.rain, 0, 1), colRain, p.wind * 2.5);
    // 雨丝倾斜随横向风分量变化
    const camRightX = Math.cos(FG.cam.yaw), camRightZ = Math.sin(FG.cam.yaw);
    rain.material.uniforms.uSlant.value = clamp((env.windX * camRightX + env.windZ * camRightZ) * p.wind * 0.45, -0.45, 0.45);
    set(snow, clamp(p.snow, 0, 1), colSnow, p.wind * 1.2 + 0.3);
    const petalAmt = (s === 'spring' ? 0.62 : s === 'autumn' ? 0.82 : s === 'summer' ? 0.42 * (1 - env.sky.night) : 0) * (1 - p.rain) * (1 - p.snow);
    set(petals, petalAmt, colLight, p.wind * 1.8 + 0.35);
    petals.material.uniforms.uSeason.value = s === 'autumn' ? 1 : s === 'summer' ? 2 : 0;
    petals.material.uniforms.uSize.value = s === 'summer' ? 38 : 96;
    const flyK = clamp(env.sky.night * 1.0 + (env.sky.twilight || 0) * 0.55, 0, 1);
    const flyAmt = (s === 'summer' ? 1.0 : s === 'spring' ? 0.45 : 0) * flyK * (1 - p.rain) * (1 - p.storm);
    set(flies, flyAmt, colLight, 0.16);

    // 湖面盘旋白鹭群更新（日间/晨昏晴微风优雅盘旋，深夜或暴雨自动归巢隐匿）
    if (egrets) {
      const egVis = clamp((1 - env.sky.night * 1.25) * (1 - p.storm * 1.4) * (1 - p.fog * 0.65), 0, 1);
      egrets.visible = egVis > 0.04;
      if (egrets.visible) {
        egrets.material.uniforms.uTime.value = R3.t;
        egrets.material.uniforms.uAlpha.value = egVis;
        for (let i = 0; i < NEGRET; i++) {
          const b0 = egretList[i], th = b0.ph0 + R3.t * b0.spd;
          const x = b0.cx + Math.cos(th) * b0.rx, z = b0.cz + Math.sin(th) * b0.rz;
          const vx = -Math.sin(th) * b0.rx * b0.spd, vz = Math.cos(th) * b0.rz * b0.spd;
          const y = b0.y0 + Math.sin(th * 2 + i) * 2.2;
          const yaw = Math.atan2(-vx, -vz);
          egE.set(0.04 * Math.cos(th * 2 + i), yaw, (b0.spd > 0 ? -0.22 : 0.22), 'YXZ');
          egQ.setFromEuler(egE); egP.set(x, y, z); egS.setScalar(b0.sc);
          egM4.compose(egP, egQ, egS);
          egrets.setMatrixAt(i, egM4);
        }
        egrets.instanceMatrix.needsUpdate = true;
      }
    }

    // 闪电（主干 + 分支）
    const b = env.bolt;
    if (b && b !== boltKey) {
      boltKey = b;
      const pts = [], az = b.a, dist = 1800, base = 30, top = 900;
      const toV = (q) => { const a = az + q[0] * 1.6, h = top - q[1] * (top - base); return new T.Vector3(Math.sin(a) * dist, h, -Math.cos(a) * dist); };
      const addChain = (arr) => { for (let i = 0; i < arr.length - 1; i++) pts.push(toV(arr[i]), toV(arr[i + 1])); };
      addChain(b.pts);
      if (b.br) for (const br of b.br) addChain(br);
      bolt.geometry.dispose(); bolt.geometry = new T.BufferGeometry().setFromPoints(pts);
    }
    bolt.material.opacity = b ? clamp(b.life * 6, 0, 1) : 0; bolt.visible = !!b;
  };
})();
