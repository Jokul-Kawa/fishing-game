// 3D 渲染核心：渲染器、场景、相机、坐标换算、资源加载、画质档位
// 世界坐标（米）：x 向右，y 向上，-z 是玩家面朝的湖心方向；玩家站在栈桥尽头，脚下原点，水面 y = 0。
// 玩法坐标 (a 方位角, z 离脚距离) ↔ 世界坐标：x = z·sin a，z_w = -z·cos a。
(function () {
  const T = THREE, FG = window.FG;
  const R3 = (FG.r3 = {
    T, renderer: null, scene: null, camera: null,
    EYE: 2.2,            // 眼睛离水面高度（栈桥面 0.62 m + 身高眼位 1.58 m）
    DECK: 0.62,          // 栈桥面高度
    origin: new T.Vector3(0, 0, 0), // 玩家/船体在湖面上的世界锚点（栈桥时为原点，乘舟出湖时随船移动）
    heading: 0,          // 当前基准朝向（栈桥=0 朝北 -z，乘舟时=船首航向 boatYaw，支持全湖任意朝向停桨钓鱼）
    quality: 1,          // 1 高 / 0.75 中 / 0.5 低：影响分辨率、倒影分辨率、草的数量
    t: 0, frame: 0,
    updaters: [],        // 每帧回调 (dt, t)
  });

  // sRGB 0–255 数组 → 线性 THREE.Color
  R3.col = (c, out) => (out || new T.Color()).setRGB(c[0] / 255, c[1] / 255, c[2] / 255, T.SRGBColorSpace);
  R3.world = (a, z, y, out) => {
    const ang = a - (R3.heading || 0);
    return (out || new T.Vector3()).set(R3.origin.x + z * Math.sin(ang), y || 0, R3.origin.z - z * Math.cos(ang));
  };
  R3.polar = (x, zw) => {
    const dx = x - R3.origin.x, dz = zw - R3.origin.z;
    let a = Math.atan2(dx, -dz) + (R3.heading || 0);
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return { a, z: Math.hypot(dx, dz) };
  };

  // ---------- 水下着色（第十一轮）----------
  // 水面改成半透明后，水下的东西（网圈、网兜、水面下的鱼、浮漂下半截、湖底）要按在水下的深度往水的颜色里混：
  // 越深越看不清。做法：给普通材质的着色器插一段——顶点算世界高度 vUwY，片元在色调映射前按 exp(深度×uUwK) 混 uUwCol。
  // uInvView 是“当前相机”的逆视图矩阵（画倒影时换成镜像相机的）。
  R3.UW = { uInvView: { value: new T.Matrix4() }, uUwCol: { value: new T.Color(0.02, 0.03, 0.025) }, uUwK: { value: 2.4 }, uUwTime: { value: 0 }, uUwSun: { value: 1 } };
  R3.underwater = function (mat) {
    if (!mat || mat.userData.uw || mat.isShaderMaterial || mat.isRawShaderMaterial || mat.isPointsMaterial || mat.isSpriteMaterial) return;
    mat.userData.uw = true;
    const prev = mat.onBeforeCompile, key = (mat.customProgramCacheKey ? mat.customProgramCacheKey() : '') + '|uw2';
    mat.onBeforeCompile = function (sh, r) {
      if (prev) prev.call(this, sh, r);
      if (sh.vertexShader.indexOf('#include <project_vertex>') < 0 || sh.fragmentShader.indexOf('#include <tonemapping_fragment>') < 0) return;
      sh.uniforms.uInvView = R3.UW.uInvView; sh.uniforms.uUwCol = R3.UW.uUwCol; sh.uniforms.uUwK = R3.UW.uUwK;
      sh.uniforms.uUwTime = R3.UW.uUwTime; sh.uniforms.uUwSun = R3.UW.uUwSun;
      sh.vertexShader = 'uniform mat4 uInvView; varying vec3 vUwP;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n vUwP = (uInvView * mvPosition).xyz;');
      sh.fragmentShader = 'uniform vec3 uUwCol; uniform float uUwK, uUwTime, uUwSun; varying vec3 vUwP;\n' + sh.fragmentShader.replace('#include <tonemapping_fragment>',
        `if (vUwP.y < 0.) {
          float uwFade = exp(vUwP.y * uUwK);
          if (uUwSun > 0.05 && vUwP.y > -1.3) {
            vec2 cp = vUwP.xz * 2.8;
            float c1 = sin(cp.x * 1.9 + uUwTime * 1.7 + sin(cp.y * 1.6 - uUwTime * 1.2));
            float c2 = cos(cp.y * 2.1 - uUwTime * 1.4 + cos(cp.x * 1.7 + uUwTime * 1.5));
            float ca = pow(clamp(0.5 + 0.5 * (c1 * c2), 0., 1.), 3.5);
            gl_FragColor.rgb += vec3(0.09, 0.12, 0.08) * ca * uUwSun * uwFade * smoothstep(0., -0.04, vUwP.y);
          }
          gl_FragColor.rgb = mix(gl_FragColor.rgb, uUwCol, 1. - uwFade);
        }\n#include <tonemapping_fragment>`);
    };
    mat.customProgramCacheKey = () => key;
    mat.needsUpdate = true;
  };
  R3.uwAll = function (root) {
    (root || R3.scene).traverse((o) => { if (!o.material) return; for (const m of Array.isArray(o.material) ? o.material : [o.material]) R3.underwater(m); });
  };

  R3.QUAL_PRESETS = {
    high: { id: 'high', label: '高', q: 0.92, vegQ: 0.72, maxDpr: 1.0,  reflScale: 0.34, reflSkip: 2, reflMsaa: 0, shadow: 1024, shadowOn: true },
    med:  { id: 'med',  label: '中', q: 0.64, vegQ: 0.40, maxDpr: 0.88, reflScale: 0.26, reflSkip: 3, reflMsaa: 0, shadow: 1024, shadowOn: true },
    low:  { id: 'low',  label: '低', q: 0.42, vegQ: 0.20, maxDpr: 0.75, reflScale: 0.20, reflSkip: 4, reflMsaa: 0, shadow: 512,  shadowOn: false },
  };
  // 移动端专属性能档位（严控手机 GPU 像素填充率、倒影频次与植被实例数，确保竖屏/横屏稳 55–60 FPS 且低发热）
  R3.MOBILE_PRESETS = {
    high: { id: 'high', label: '高', q: 0.84, vegQ: 0.46, maxDpr: 1.25, reflScale: 0.24, reflSkip: 3, reflMsaa: 0, shadow: 512,  shadowOn: true },
    med:  { id: 'med',  label: '中', q: 0.62, vegQ: 0.26, maxDpr: 1.05, reflScale: 0.18, reflSkip: 4, reflMsaa: 0, shadow: 512,  shadowOn: false },
    low:  { id: 'low',  label: '低', q: 0.42, vegQ: 0.14, maxDpr: 0.88, reflScale: 0.14, reflSkip: 5, reflMsaa: 0, shadow: 512,  shadowOn: false },
  };
  R3.presets = () => (R3.isMobile ? R3.MOBILE_PRESETS : R3.QUAL_PRESETS);
  R3.onQuality = [];
  const Q_KEY = 'fg_quality_v1';

  // 静态几何体合批工具：将 group 下同材质、同阴影属性的静态 Mesh 合并为单个 BufferGeometry，成倍削减 Draw Calls
  R3.mergeStatic = function (root, skipSet) {
    root.updateMatrixWorld(true);
    const invRoot = new T.Matrix4().copy(root.matrixWorld).invert();
    const buckets = new Map();
    const toRemove = [];
    const skip = skipSet || new Set();
    const isSkipped = (o) => {
      let p = o;
      while (p && p !== root) { if (skip.has(p)) return true; p = p.parent; }
      return false;
    };
    root.traverse((o) => {
      if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || isSkipped(o) || Array.isArray(o.material)) return;
      const g = o.geometry;
      if (!g || !g.attributes || !g.attributes.position) return;
      const hasCol = !!g.attributes.color;
      const key = `${o.material.uuid}|${o.castShadow ? 1 : 0}|${o.receiveShadow ? 1 : 0}|${hasCol ? 1 : 0}`;
      let b = buckets.get(key);
      if (!b) { b = { mat: o.material, cast: o.castShadow, recv: o.receiveShadow, hasCol, items: [] }; buckets.set(key, b); }
      b.items.push(o);
    });
    const mRel = new T.Matrix4(), nMat = new T.Matrix3(), v = new T.Vector3();
    for (const b of buckets.values()) {
      if (b.items.length < 2) continue;
      let totalV = 0, totalI = 0;
      for (const o of b.items) {
        const g = o.geometry, n = g.attributes.position.count;
        totalV += n;
        totalI += g.index ? g.index.count : n;
      }
      const pos = new Float32Array(totalV * 3), nrm = new Float32Array(totalV * 3), uv = new Float32Array(totalV * 2);
      const col = b.hasCol ? new Float32Array(totalV * 3) : null;
      const idx = totalV > 65535 ? new Uint32Array(totalI) : new Uint16Array(totalI);
      let vo = 0, io = 0;
      for (const o of b.items) {
        const g = o.geometry;
        if (!g.attributes.normal) g.computeVertexNormals();
        const pa = g.attributes.position, na = g.attributes.normal, ua = g.attributes.uv, ca = g.attributes.color;
        const n = pa.count;
        mRel.multiplyMatrices(invRoot, o.matrixWorld);
        nMat.getNormalMatrix(mRel);
        for (let i = 0; i < n; i++) {
          v.fromBufferAttribute(pa, i).applyMatrix4(mRel);
          pos[(vo + i) * 3] = v.x; pos[(vo + i) * 3 + 1] = v.y; pos[(vo + i) * 3 + 2] = v.z;
          v.fromBufferAttribute(na, i).applyMatrix3(nMat).normalize();
          nrm[(vo + i) * 3] = v.x; nrm[(vo + i) * 3 + 1] = v.y; nrm[(vo + i) * 3 + 2] = v.z;
          if (ua) { uv[(vo + i) * 2] = ua.getX(i); uv[(vo + i) * 2 + 1] = ua.getY(i); }
          if (col && ca) { col[(vo + i) * 3] = ca.getX(i); col[(vo + i) * 3 + 1] = ca.getY(i); col[(vo + i) * 3 + 2] = ca.getZ(i); }
        }
        const flip = mRel.determinant() < 0;
        if (g.index) {
          const gi = g.index.array;
          for (let i = 0; i < gi.length; i += 3) {
            if (flip) { idx[io++] = gi[i] + vo; idx[io++] = gi[i + 2] + vo; idx[io++] = gi[i + 1] + vo; }
            else { idx[io++] = gi[i] + vo; idx[io++] = gi[i + 1] + vo; idx[io++] = gi[i + 2] + vo; }
          }
        } else {
          for (let i = 0; i < n; i += 3) {
            if (flip) { idx[io++] = vo + i; idx[io++] = vo + i + 2; idx[io++] = vo + i + 1; }
            else { idx[io++] = vo + i; idx[io++] = vo + i + 1; idx[io++] = vo + i + 2; }
          }
        }
        vo += n;
        toRemove.push(o);
      }
      const mg = new T.BufferGeometry();
      mg.setAttribute('position', new T.BufferAttribute(pos, 3));
      mg.setAttribute('normal', new T.BufferAttribute(nrm, 3));
      mg.setAttribute('uv', new T.BufferAttribute(uv, 2));
      if (col) mg.setAttribute('color', new T.BufferAttribute(col, 3));
      mg.setIndex(new T.BufferAttribute(idx, 1));
      mg.computeBoundingSphere();
      const mm = new T.Mesh(mg, b.mat);
      mm.castShadow = b.cast; mm.receiveShadow = b.recv;
      root.add(mm);
    }
    for (const o of toRemove) {
      if (o.parent) o.parent.remove(o);
      if (o.geometry) o.geometry.dispose();
    }
    return root;
  };

  R3.init = function (canvas) {
    const q = new URLSearchParams(location.search);
    const uaMob = /Android|iPhone|iPad|iPod|Mobile|HarmonyOS/i.test(navigator.userAgent || '');
    const coarse = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches && Math.min(screen.width || 999, screen.height || 999) <= 960);
    R3.isMobile = q.has('mobile') ? q.get('mobile') !== '0' : q.has('m') ? q.get('m') !== '0' : (uaMob || coarse);
    document.documentElement.classList.toggle('mobile', !!R3.isMobile);
    // 默认画质：支持 ?q=、本地持久化，以及按手机/核心数智能选档
    let tier = null;
    if (q.has('q')) {
      const qv = parseFloat(q.get('q'));
      tier = qv < 0.6 ? 'low' : qv < 0.88 ? 'med' : 'high';
    } else {
      try { const saved = localStorage.getItem(Q_KEY); if (saved && R3.QUAL_PRESETS[saved]) tier = saved; } catch (e) {}
    }
    const PSET = R3.presets();
    if (!tier) {
      const cores = navigator.hardwareConcurrency || 8, mem = navigator.deviceMemory || 8;
      if (R3.isMobile) tier = (cores <= 4 || mem <= 3) ? 'low' : 'med';
      else tier = (cores <= 4 && mem <= 4) ? 'med' : 'high';
    }
    R3.tier = tier;
    R3.preset = PSET[tier];
    R3.quality = q.has('q') ? FG.clamp(parseFloat(q.get('q')) || 1, 0.4, 1) : R3.preset.q;
    // 高/中档启用主画布硬件抗锯齿（低档关闭）；阴影改为隔帧与倒影错峰更新（shadowMap.autoUpdate = false），彻底消除偶发帧时间锯齿卡顿！
    const r = (R3.renderer = new T.WebGLRenderer({ canvas, antialias: tier !== 'low' && !R3.isMobile, powerPreference: 'high-performance', stencil: false }));
    // 首次启动未手动锁定画质且非 ?auto/?q 时，检测核显/软渲染器并智能切换至流畅中档
    if (!q.has('q') && !q.has('auto') && !R3.isMobile) {
      let savedTier = null;
      try { savedTier = localStorage.getItem(Q_KEY); } catch (e) {}
      if (!savedTier) {
        try {
          const gl = r.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info');
          const ren = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '') : '';
          if (/Intel|UHD|Iris|HD Graphics|Vega|Radeon\(TM\) Graphics|SwiftShader/i.test(ren)) {
            R3.tier = 'med'; R3.preset = PSET.med; R3.quality = R3.preset.q;
          }
        } catch (e) {}
      }
    }
    const ctxAttr = r.getContext().getContextAttributes && r.getContext().getContextAttributes();
    R3.hasAA = !!(ctxAttr && ctxAttr.antialias);
    r.outputColorSpace = T.SRGBColorSpace;
    r.toneMapping = T.ACESFilmicToneMapping; r.toneMappingExposure = 1.0;
    r.shadowMap.enabled = R3.preset.shadowOn; r.shadowMap.type = R3.isMobile ? T.PCFShadowMap : T.PCFSoftShadowMap;
    r.shadowMap.autoUpdate = false; r.shadowMap.needsUpdate = true;
    R3.scene = new T.Scene();
    R3.camera = new T.PerspectiveCamera(55, 16 / 9, 0.03, 9000);
    R3.camera.rotation.order = 'YXZ';
    R3.scene.add(R3.camera); // 手和竿挂在相机下（第一人称）
    R3.resize();
  };

  R3.setQuality = function (tierId, persist) {
    const p = R3.presets()[tierId]; if (!p) return;
    R3.tier = p.id; R3.preset = p; R3.quality = p.q; R3.scale = 1;
    if (persist) { try { localStorage.setItem(Q_KEY, p.id); } catch (e) {} }
    if (R3.renderer) {
      R3.renderer.shadowMap.enabled = p.shadowOn;
      R3.renderer.shadowMap.needsUpdate = true;
      if (FG.sky3 && FG.sky3.sun) {
        const sun = FG.sky3.sun;
        sun.castShadow = p.shadowOn;
        if (sun.shadow.mapSize.x !== p.shadow) {
          sun.shadow.mapSize.set(p.shadow, p.shadow);
          if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
        }
      }
      R3.scene.traverse((o) => { if (o.material) { for (const m of Array.isArray(o.material) ? o.material : [o.material]) m.needsUpdate = true; } });
    }
    R3.resize();
    for (const f of R3.onQuality) f(p);
  };
  R3.cycleQuality = function () {
    const order = ['high', 'med', 'low'];
    const next = order[(order.indexOf(R3.tier || 'high') + 1) % order.length];
    R3.setQuality(next, true);
    return R3.preset;
  };

  R3.resize = function () {
    const cam = FG.cam, W = window.innerWidth, H = window.innerHeight;
    const p = R3.preset || R3.presets().high;
    const dpr = Math.min(window.devicePixelRatio || 1, p.maxDpr) * (R3.scale || 1); // scale：自动降画质时的渲染分辨率倍率
    R3.renderer.setPixelRatio(dpr); R3.renderer.setSize(W, H, false);
    cam.W = W; cam.H = H; cam.f = H * 0.95; cam.dpr = dpr;
    const aspect = W / Math.max(1, H);
    // 桌面/横屏保持 55.4° 竖直视场；竖屏手机自动平滑展宽视场至最多 74°，保证鱼竿、双手、抄网与渔获不被左右裁切
    const baseFov = (2 * Math.atan(0.5 / 0.95) * 180) / Math.PI;
    R3.camera.fov = aspect < 1.08 ? FG.clamp(baseFov * Math.pow(1.08 / Math.max(aspect, 0.44), 0.34), baseFov, 74) : baseFov;
    R3.camera.aspect = aspect; R3.camera.updateProjectionMatrix();
    for (const f of R3.onResize) f(W, H, dpr);
  };
  R3.onResize = [];

  // ---------- 资源：assets/<名字>.js 里是 base64 的 glb（file:// 下不能 fetch，只能用 script 标签） ----------
  const loading = {};
  R3.script = (src) => loading[src] || (loading[src] = new Promise((ok, bad) => {
    const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => bad(new Error('加载失败 ' + src));
    document.head.appendChild(s);
  }));
  R3.b64 = (s) => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u.buffer; };
  const gltfCache = {};
  let sharedGLTF = null;
  R3.loadGLB = (name) => gltfCache[name] || (gltfCache[name] = R3.script('assets/' + name + '.js').then(() => new Promise((ok, bad) => {
    if (!sharedGLTF) { sharedGLTF = new T.GLTFLoader(); sharedGLTF.setMeshoptDecoder(T.MeshoptDecoder); }
    sharedGLTF.parse(R3.b64(window.FGA[name]), '', ok, bad); delete window.FGA[name];
  })));
  // 贴图：assets/<名字>.js 里是 data URL（webp/png）；优先走异步 img.decode() 避免阻塞主线程，解码后释放 base64 省内存
  const texCache = {};
  R3.loadTex = (name, opt) => {
    const key = name + (opt ? JSON.stringify(opt) : '');
    return texCache[key] || (texCache[key] = R3.script('assets/' + name + '.js').then(() => new Promise((ok, bad) => {
      const img = new Image();
      const finish = () => {
        const t = new T.Texture(img); t.needsUpdate = true;
        t.colorSpace = opt && opt.linear ? T.NoColorSpace : T.SRGBColorSpace;
        t.wrapS = t.wrapT = (opt && opt.clamp) ? T.ClampToEdgeWrapping : T.RepeatWrapping;
        t.anisotropy = Math.min(R3.isMobile ? 2 : 4, R3.renderer.capabilities.getMaxAnisotropy());
        t.generateMipmaps = true; t.minFilter = T.LinearMipmapLinearFilter;
        if (opt && opt.flipY === false) t.flipY = false;
        if (window.FGA) delete window.FGA[name];
        ok(t);
      };
      img.onload = () => (img.decode ? img.decode().then(finish, finish) : finish());
      img.onerror = bad; img.src = window.FGA[name];
    })));
  };

  // 用着色器一次性生成贴图（噪声法线图等），比 JS 逐像素快得多
  R3.bakeTex = function (size, frag, opt) {
    const rt = new T.WebGLRenderTarget(size, size, { type: (opt && opt.float) ? T.HalfFloatType : T.UnsignedByteType, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter, magFilter: T.LinearFilter, wrapS: T.RepeatWrapping, wrapT: T.RepeatWrapping });
    const m = new T.ShaderMaterial({ uniforms: (opt && opt.uniforms) || {}, vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader: frag });
    const q = new T.Mesh(new T.PlaneGeometry(2, 2), m), s = new T.Scene(); s.add(q);
    const r = R3.renderer, prev = r.getRenderTarget();
    r.setRenderTarget(rt); r.render(s, R3.camera); r.setRenderTarget(prev);
    m.dispose(); q.geometry.dispose();
    rt.texture.colorSpace = (opt && opt.srgb) ? T.SRGBColorSpace : T.NoColorSpace;
    return rt.texture;
  };

  // GLSL 公共函数：哈希、值噪声、fbm（可平铺版本按周期 p 取模）
  R3.GLSL_NOISE = `
    float h21(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
    float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.-2.*f);
      return mix(mix(h21(i), h21(i+vec2(1,0)), u.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), u.x), u.y); }
    float vnoiseP(vec2 p, float P){ vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.-2.*f);
      return mix(mix(h21(mod(i,P)), h21(mod(i+vec2(1,0),P)), u.x), mix(h21(mod(i+vec2(0,1),P)), h21(mod(i+vec2(1,1),P)), u.x), u.y); }
    float fbm(vec2 p){ float v = 0., a = .5; for (int i = 0; i < 6; i++){ v += a*vnoise(p); p = p*2.03 + 17.1; a *= .5; } return v; }
    float fbmP(vec2 p, float P){ float v = 0., a = .5; for (int i = 0; i < 6; i++){ v += a*vnoiseP(p, P); p *= 2.; P *= 2.; a *= .5; } return v; }
  `;
})();
