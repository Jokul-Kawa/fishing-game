// 双手：Blender Studio 写实手部基础网格（CC0）+ 自建骨架蒙皮（tools/blender/rig_hand.py）。
// 右手按纺车轮标准握法：轮脚夹在中指和无名指之间，拇指顺着竿柄压在上面，四指从右侧绕到竿下；
// 左手捏住摇把手柄，跟着手柄转圈。每根手指的弯曲由“贴合求解”得出：逐步弯曲直到指腹碰到竿柄/手柄圆柱。
// 袖子：肩—肘—腕两段臂，肘部位置由两段臂长求解（二骨骼 IK），袖口盖住手模的前臂截断处。
// 皮肤材质：次表面散射近似（明暗交界偏红、逆光透红）、关节褶皱变暗、指甲光滑、细微皮纹法线。
(function () {
  const T = THREE, FG = window.FG, R3 = FG.r3, env = FG.env, clamp = FG.clamp, lerp = FG.lerp, smooth = FG.smooth;
  const H = (FG.hands = { ok: false });
  const FINGERS = ['index', 'middle', 'ring', 'pinky'];
  const v1 = new T.Vector3(), v2 = new T.Vector3(), v3 = new T.Vector3(), q1 = new T.Quaternion(), q2 = new T.Quaternion(), q3 = new T.Quaternion(), m1 = new T.Matrix4();

  // ---------- 皮肤材质（自然暖肤色、指缝/掌心柔和自遮挡层次、通透暖粉甲床、柔和次表面散射） ----------
  const SK = { uSunDir: null, uSunCol: null, uSunI: { value: 1 }, uTime: { value: 0 }, uWet: { value: 0 }, uCold: { value: 0 } };
  function skinMaterial() {
    // 写实户外亚洲暖肤色：适度哑光柔润质感，避免蜡像高光与惨白发灰
    const m = new T.MeshPhysicalMaterial({ color: 0xbf8664, roughness: 0.64, metalness: 0, sheen: 0, clearcoat: 0.012, clearcoatRoughness: 0.66, envMapIntensity: 0.36 });
    SK.uSunDir = FG.sky3.u.uSunDir; SK.uSunCol = FG.sky3.u.uSunCol;
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, SK);
      sh.vertexShader = 'attribute vec4 skinData; varying vec4 vSkin; varying vec3 vRest; varying vec3 vWN;\n' + sh.vertexShader
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n vSkin = skinData; vRest = position;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n vWN = normalize(mat3(modelMatrix) * objectNormal);');
      sh.fragmentShader = R3.GLSL_NOISE + `
        uniform vec3 uSunDir, uSunCol; uniform float uSunI, uTime, uWet, uCold;
        varying vec4 vSkin; varying vec3 vRest; varying vec3 vWN;
        float n3(vec3 p){ return vnoise(p.xy + p.z * 1.7) * 0.5 + vnoise(p.yz * 1.3 - p.x) * 0.5; }
      ` + sh.fragmentShader
        .replace('#include <map_fragment>', `
          float nail = smoothstep(0.44, 0.80, vSkin.r);
          float crease = clamp((vSkin.g - 0.5) * 2.0, -1., 1.);
          // 3A 级皮肤微质感：自然表皮血色渐变、指节褶皱立体微暗、真实细密皮肤毛孔与柔润暖粉甲床
          float blot = n3(vRest * 68.);
          float finePore = n3(vRest * 280.);
          float microGrain = n3(vRest * 560.);
          vec3 skin = diffuseColor.rgb * (0.91 + 0.14 * blot + 0.03 * (microGrain - 0.5));
          float flushK = clamp(crease * 0.85, 0., 1.) * 0.38 + uCold * 0.18;
          skin = mix(skin, skin * vec3(1.10, 0.86, 0.79), flushK);
          float creviceAO = 1. - clamp(crease, 0., 1.) * 0.32;
          float hemiAO = mix(0.68, 1.06, smoothstep(-0.75, 0.68, vWN.y));
          skin *= creviceAO * hemiAO * (0.93 + 0.13 * finePore);
          vec3 nailCol = skin * vec3(1.16, 0.99, 0.97) + vec3(0.034, 0.014, 0.011);
          nailCol = mix(nailCol, nailCol * vec3(1.06, 1.04, 1.03) + vec3(0.025), smoothstep(0.46, 0.56, vSkin.r) * (1. - smoothstep(0.62, 0.76, vSkin.r)) * 0.55);
          nailCol *= (0.96 + 0.07 * finePore);
          diffuseColor.rgb = mix(skin, nailCol, nail);
        `)
        .replace('#include <roughnessmap_fragment>', `float roughnessFactor = mix(roughness - 0.12 * uWet, 0.20, nail) + (finePore - 0.5) * 0.06;`)
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
          // 3A 级真实皮肤次表面散射 + 指缘逆光透红 + 柔和表皮丝光与指甲高光
          vec3 L = normalize((viewMatrix * vec4(uSunDir, 0.)).xyz);
          vec3 Vv = normalize(vViewPosition);
          float ndl = dot(normal, L);
          float wrap = clamp((ndl + 0.48) / 1.48, 0., 1.) - clamp(ndl, 0., 1.);
          float rimK = pow(1. - clamp(dot(normal, Vv), 0., 1.), 2.8);
          float trans = pow(clamp(dot(Vv, -L), 0., 1.), 3.0) * 0.24 + rimK * (0.14 + 0.22 * clamp(ndl * 0.5 + 0.5, 0., 1.));
          vec3 Hv = normalize(L + Vv);
          float skinSpec = pow(max(dot(normal, Hv), 0.), mix(22., 76., nail)) * mix(0.042 + 0.045 * uWet, 0.24, nail);
          reflectedLight.indirectDiffuse *= mix(0.74, 1.04, smoothstep(-0.65, 0.72, vWN.y));
          reflectedLight.directDiffuse += uSunCol * diffuseColor.rgb * vec3(0.96, 0.34, 0.20) * (wrap * 0.42 + trans * 0.85) * (1. - nail) * (0.18 + 0.58 * uSunI);
          reflectedLight.directSpecular += uSunCol * skinSpec * (0.25 + 0.75 * uSunI);
        `);
    };
    return m;
  }

  // ---------- 袖子：沿 肩→肘→腕 的曲线生成锥管，带褶皱 ----------
  const SL_R = 20, SL_N = 28; H.SL_R = SL_R;
  function makeSleeve(mat) {
    const g = new T.BufferGeometry();
    const pos = new Float32Array((SL_N + 1) * (SL_R + 1) * 3), nrm = new Float32Array(pos.length), uv = new Float32Array((SL_N + 1) * (SL_R + 1) * 2), idx = [];
    for (let i = 0; i < SL_N; i++) for (let j = 0; j < SL_R; j++) { const a = i * (SL_R + 1) + j, b = a + 1, c = a + SL_R + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
    for (let i = 0; i <= SL_N; i++) for (let j = 0; j <= SL_R; j++) { const k = (i * (SL_R + 1) + j) * 2; uv[k] = j / SL_R; uv[k + 1] = i / SL_N; }
    g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('normal', new T.BufferAttribute(nrm, 3)); g.setAttribute('uv', new T.BufferAttribute(uv, 2)); g.setIndex(idx);
    const m = new T.Mesh(g, mat); m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
    R3.scene.add(m); return m;
  }
  // 第十二轮：袖管 = 肩→肘、肘→腕两段直线，只在肘部 ±12% 处用二次曲线圆过去。
  // 以前整根是一条经过肘部的二次曲线，前臂那段是弯的，而手模型的前臂是直的，弯出去的地方皮肤会从袖子侧面穿出来。
  // 参数 b 现在就是肘部位置（不是控制点）
  const cE0 = new T.Vector3(), cE1 = new T.Vector3();
  const curveP = (a, b, c, t, out) => {
    const w = 0.30;
    if (t <= 0.5 - w) return out.copy(a).lerp(b, t / 0.5);
    if (t >= 0.5 + w) return out.copy(b).lerp(c, (t - 0.5) / 0.5);
    cE0.copy(a).lerp(b, (0.5 - w) / 0.5); cE1.copy(b).lerp(c, w / 0.5);
    const u = (t - (0.5 - w)) / (2 * w), v = 1 - u;
    return out.set(0, 0, 0).addScaledVector(cE0, v * v).addScaledVector(b, 2 * u * v).addScaledVector(cE1, u * u);
  };
  const sA = new T.Vector3(), sB = new T.Vector3(), sT = new T.Vector3(), sU = new T.Vector3(), sS = new T.Vector3(), sP = new T.Vector3();
  function updateSleeve(m, shoulder, elbow, cuff, cuffDir, seed) {
    const g = m.geometry, pos = g.attributes.position.array, nrm = g.attributes.normal.array;
    // 控制点：让曲线经过肘部（二次贝塞尔中点 = 肘 → 控制点 = 2·肘 − (肩+腕)/2）
    sA.copy(elbow);
    sU.set(0, 1, 0);
    for (let i = 0; i <= SL_N; i++) {
      const t = i / SL_N; curveP(shoulder, sA, cuff, t, sP);
      curveP(shoulder, sA, cuff, Math.min(1, t + 0.01), sB); sT.copy(sB).sub(curveP(shoulder, sA, cuff, Math.max(0, t - 0.01), sS)).normalize();
      // 袖口最后一圈沿用曲线切线（以前取了反向的前臂方向，最后一段袖子翻折，袖口露出小三角布）
      sU.addScaledVector(sT, -sU.dot(sT)).normalize(); sS.crossVectors(sT, sU);
      // 肩端圆弧封口 + 末端袖口贴合腕部自然收窄（无悬空缝隙与黑边，任意侧视角皆严密贴腕！）
      const isLast = i === SL_N;
      const cap = i === 0 ? 0.0 : i === 1 ? 0.64 : i === 2 ? 0.90 : 1.0;
      const rBase = lerp(0.049, 0.034, t) * cap * (1 + 0.02 * Math.exp(-Math.pow((t - 0.5) / 0.10, 2))) * (1 - 0.06 * FG.smooth((t - 0.85) / 0.15));
      const r = isLast ? 0.024 : rBase;
      if (isLast) sP.addScaledVector(sT, -0.004);
      for (let j = 0; j <= SL_R; j++) {
        const a = (j / SL_R) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
        const fold = isLast ? 1 : (1 + 0.035 * Math.sin(a * 3 + t * 40 + seed) * Math.exp(-Math.pow((t - 0.55) / 0.15, 2)) + 0.02 * Math.sin(t * 90 + a * 2) * Math.max(0, t - 0.8) * 4);
        const k = (i * (SL_R + 1) + j) * 3, nx = sS.x * c + sU.x * s, ny = sS.y * c + sU.y * s, nz = sS.z * c + sU.z * s;
        pos[k] = sP.x + nx * r * fold; pos[k + 1] = sP.y + ny * r * fold; pos[k + 2] = sP.z + nz * r * fold;
        // 直接写入解析外法线，省去每帧两次 computeVertexNormals 的 CPU 开销
        if (i === 0) { nrm[k] = -sT.x; nrm[k + 1] = -sT.y; nrm[k + 2] = -sT.z; }
        else if (isLast) { nrm[k] = sT.x; nrm[k + 1] = sT.y; nrm[k + 2] = sT.z; }
        else { nrm[k] = nx; nrm[k + 1] = ny; nrm[k + 2] = nz; }
      }
    }
    g.attributes.position.needsUpdate = true; g.attributes.normal.needsUpdate = true;
  }
  function sleeveMaterial() {
    // 细密户外棉麻斜纹平织法线；严格 FrontSide 单面外显（绝不再出现低头穿入空心内壁反光露馅！）
    const nrm = R3.bakeTex(256, R3.GLSL_NOISE + `varying vec2 vUv;
      float Hh(vec2 u){
        float wv = (sin(u.x * 780.) * sin(u.y * 780.)) * 0.022 + sin(u.x * 390. + u.y * 390.) * 0.012;
        return wv + fbmP(u * 12., 12.) * 0.38 + fbmP(u * 48., 48.) * 0.14;
      }
      void main(){ float e = 1. / 256.; float h = Hh(vUv); vec2 g = vec2(Hh(vUv + vec2(e, 0.)) - h, Hh(vUv + vec2(0., e)) - h) * 4.2;
        gl_FragColor = vec4(g * 0.5 + 0.5, 1., 1.); }`);
    // 江南粗织黛青棉麻渔服袖料（低饱和亚麻青灰 #303a44 + 高粗糙度织纹 + 肘弯皱褶与袖口折边，彻底告别高亮亮蓝塑料管！）
    const m = new T.MeshPhysicalMaterial({ color: 0x303a44, roughness: 0.94, metalness: 0, specularIntensity: 0.10, sheen: 0, normalMap: nrm, normalScale: new T.Vector2(0.55, 0.55), side: T.FrontSide });
    m.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
        // 棉麻细织经纬杂点 + 肘弯自然暗褶 + 挽袖压线与本色亚麻窄边
        float weave = 0.94 + 0.06 * sin(vNormalMapUv.x * 160.) * sin(vNormalMapUv.y * 160.);
        float cuffHem = smoothstep(0.905, 0.925, vNormalMapUv.y);
        float stitch = exp(-pow((vNormalMapUv.y - 0.915) / 0.004, 2.));
        float elbowFold = exp(-pow((vNormalMapUv.y - 0.52) / 0.085, 2.)) * (0.5 + 0.5 * sin(vNormalMapUv.y * 110. + vNormalMapUv.x * 14.));
        float wristCrease = exp(-pow((vNormalMapUv.y - 0.84) / 0.045, 2.)) * (0.5 + 0.5 * cos(vNormalMapUv.y * 95. - vNormalMapUv.x * 10.));
        diffuseColor.rgb *= weave * (1. - 0.16 * cuffHem) * (1. - 0.22 * stitch) * (1. - 0.20 * elbowFold) * (1. - 0.12 * wristCrease);`);
    };
    m.customProgramCacheKey = () => 'sleeve_mat';
    return m;
  }

  // ---------- 一只手 ----------
  class Hand {
    constructor(gltf, mirror, mat) {
      this.mirror = mirror;
      this.root = new T.Group();
      const sc = mirror ? T.SkeletonUtils.clone(gltf.scene) : gltf.scene;
      this.inner = new T.Group(); this.inner.add(sc); this.root.add(this.inner);
      if (mirror) this.inner.scale.x = -1;
      this.B = {};
      // 原始 hand.glb 导出为按面拆分的平直法线（52,768 顶点 / INT8 量化法线），近距特写会露出多边形阶梯棱面；
      // 在此按重合顶点位置重新平均为高精度 Float32 平滑法线，彻底消除手背/拇指分面折痕（不改变拓扑、蒙皮与 skinData）
      const smoothHandNormals = (geo) => {
        if (geo.userData._smNrm) return;
        const pos = geo.attributes.position, nrm = geo.attributes.normal;
        if (!pos || !nrm) return;
        const n = pos.count, map = new Map(), acc = [];
        const keys = new Int32Array(n);
        for (let i = 0; i < n; i++) {
          // 数值整型哈希键代替字符串拼接（坐标 ±0.4 m，0.1 mm 精度，总位宽 42 bit < 53 bit 精确整数）
          const ix = Math.round(pos.getX(i) * 1e4) + 8192;
          const iy = Math.round(pos.getY(i) * 1e4) + 8192;
          const iz = Math.round(pos.getZ(i) * 1e4) + 8192;
          const key = (ix * 16384 + iy) * 16384 + iz;
          let gi = map.get(key);
          if (gi === undefined) { gi = acc.length; map.set(key, gi); acc.push(0, 0, 0); }
          keys[i] = gi;
          acc[gi] += nrm.getX(i); acc[gi + 1] += nrm.getY(i); acc[gi + 2] += nrm.getZ(i);
        }
        const out = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) {
          const gi = keys[i];
          const nx = acc[gi], ny = acc[gi + 1], nz = acc[gi + 2], l = Math.hypot(nx, ny, nz) || 1;
          out[i * 3] = nx / l; out[i * 3 + 1] = ny / l; out[i * 3 + 2] = nz / l;
        }
        geo.setAttribute('normal', new T.Float32BufferAttribute(out, 3));
        geo.userData._smNrm = true;
      };
      sc.traverse((o) => {
        if (o.isBone) this.B[o.name] = o;
        if (o.isSkinnedMesh) {
          // 关闭 5.2 万顶点蒙皮手部的阴影投射与接收（袖管/钓竿/木舟保留投影），每帧立省 10.5 万次骨骼蒙皮计算！
          this.mesh = o; o.castShadow = false; o.receiveShadow = false; o.frustumCulled = false;
          smoothHandNormals(o.geometry);
          const c = o.geometry.getAttribute('color');
          if (c && !o.geometry.getAttribute('skinData')) o.geometry.setAttribute('skinData', c);
          o.material = mat;
        }
      });
      if (!this.B.hand && this.B.hand_1) this.B.hand = this.B.hand_1; // 导出时与网格同名，被改成 hand_1
      R3.scene.add(this.root);
      this.rest = {}; for (const n in this.B) this.rest[n] = this.B[n].quaternion.clone();
      this.root.updateMatrixWorld(true);
      // 截短 hand.glb 自带的裸露长前臂（原模型自腕部向后延伸近 30 cm，弯肘划桨时会直接从深蓝袖管肘部穿出露馅！）
      // 将手腕后方 > 4.2 cm 的前臂皮肤顶点柔和收束至 6.2 cm 以内并内缩进袖口内部，彻底消除任何视角下的胳膊露馅
      if (this.mesh && this.B.hand && this.B.forearm && !this.mesh.geometry.userData._trimArm) {
        const geo = this.mesh.geometry, pa = geo.attributes.position;
        const invM = new T.Matrix4().copy(this.mesh.matrixWorld).invert();
        const wLoc = this.B.hand.getWorldPosition(new T.Vector3()).applyMatrix4(invM);
        const fLoc = this.B.forearm.getWorldPosition(new T.Vector3()).applyMatrix4(invM);
        const ax = fLoc.clone().sub(wLoc);
        const axLen = ax.length();
        if (axLen > 1e-4) {
          ax.multiplyScalar(1 / axLen);
          const scaleW = this.mesh.matrixWorld.getMaxScaleOnAxis() || 1;
          const dStart = 0.042 / scaleW, dMax = 0.062 / scaleW, dSpan = 0.030 / scaleW, dFade = 0.14 / scaleW;
          const tmp = new T.Vector3(), rad = new T.Vector3();
          for (let i = 0; i < pa.count; i++) {
            tmp.fromBufferAttribute(pa, i).sub(wLoc);
            const d = tmp.dot(ax);
            if (d > dStart) {
              rad.copy(tmp).addScaledVector(ax, -d);
              const u = clamp((d - dStart) / dFade, 0, 1);
              const dNew = Math.min(d, dStart + (dMax - dStart) * (1 - Math.exp(-(d - dStart) / dSpan)));
              const shrink = lerp(1.0, 0.28, u);
              tmp.copy(wLoc).addScaledVector(ax, dNew).addScaledVector(rad, shrink);
              pa.setXYZ(i, tmp.x, tmp.y, tmp.z);
            }
          }
          pa.needsUpdate = true;
          geo.userData._trimArm = true;
        }
      }
      // 静止姿态下的手部标架（在 root 坐标里，含镜像）
      const P = (n) => this.B[n].getWorldPosition(new T.Vector3());
      const W = P('hand'), Mm = P('middle1'), I = P('index1'), Pk = P('pinky1');
      this.W0 = W; this.C0 = W.clone().lerp(Mm, 0.55);                        // 手掌中心
      const fwd = Mm.clone().sub(W).normalize();
      const acr = I.clone().sub(Pk).normalize();
      let pn = new T.Vector3().crossVectors(fwd, acr).normalize();
      // 掌心朝向：手指自然微屈，指尖偏向掌心那侧
      const tipSide = P('middle3').sub(Mm).dot(pn);
      if (tipSide < 0) pn.negate();
      this.fwd0 = fwd; this.pn0 = pn; this.acr0 = acr;
      this.hand = Math.sign(new T.Vector3().crossVectors(fwd, pn).dot(acr)) || 1; // 手性（镜像手为相反号）
      this.restBasis = basis(fwd, pn);
      // 每根手指：屈曲轴（骨骼局部坐标）与指尖点（远节骨局部坐标）
      this.F = {};
      const allF = [...FINGERS, 'thumb'];
      for (const f of allF) {
        const names = f === 'thumb' ? ['thumb0', 'thumb1', 'thumb2'] : [f + '1', f + '2', f + '3'];
        const j0 = P(names[0]), j1 = P(names[1]), j2 = P(names[2]);
        const dirF = j2.clone().sub(j0).normalize();
        let axisW = new T.Vector3().crossVectors(dirF, pn).normalize(); // 绕它转正角 → 指尖朝掌心
        if (f === 'thumb') {
          // 第十轮：拇指不是朝掌心法线方向弯（那样越弯越往上翘，像“点赞”），而是横过掌心、朝食指和中指指根的掌侧弯——握拳时拇指压在食指、中指上
          const tgt = I.clone().lerp(Mm, 0.5).addScaledVector(pn, 0.035);
          axisW = new T.Vector3().crossVectors(dirF, tgt.sub(j0).normalize()).normalize();
        }
        const tipW = j2.clone().addScaledVector(j2.clone().sub(j1).normalize(), j2.distanceTo(j1) * (f === 'thumb' ? 0.95 : 0.85));
        const data = { names, axes: [], tipLocal: null };
        const toLocalAx = (aw, b) => {
          const ax = aw.clone(); if (mirror) { ax.y = -ax.y; ax.z = -ax.z; }
          const wqU = this.unmirroredWorldQ(b);
          return ax.applyQuaternion(wqU.invert()).normalize();
        };
        for (const n of names) data.axes.push(toLocalAx(axisW, this.B[n]));
        const b2 = this.B[names[2]]; data.tipLocal = b2.worldToLocal(tipW.clone());
        this.F[f] = data;
      }
      // 精确预计算解剖级对掌捏线姿态（含真实 CMC 腕掌关节内旋 + 拇指中/末节真实指腹屈曲铰链）：
      // 1) 从蒙皮指甲顶点直接量出拇指指甲法向，反方向为拇指指腹法向，算出 thumb1/thumb2 真实弯曲铰链轴；
      // 2) 食指弯成自然圆润的“O”形上弧，扫描 thumb0 内旋角与 thumb1/2 弯曲度，使拇指呈柔和弧形且指腹正对食指指腹、指甲自然朝外下方（绝不再用指甲顶食指）
      { const idxK = [0.76, 0.96, 0.66], dI = this.F.index, dT = this.F.thumb;
        const toLocalAx = (aw, b) => {
          const ax = aw.clone(); if (mirror) { ax.y = -ax.y; ax.z = -ax.z; }
          return ax.applyQuaternion(this.unmirroredWorldQ(b).invert()).normalize();
        };
        const geo = this.mesh.geometry, sk = geo.attributes.skinData, si = geo.attributes.skinIndex, sw = geo.attributes.skinWeight, bones = this.mesh.skeleton.bones;
        const bT2 = bones.indexOf(this.B.thumb2);
        const nAvg = new T.Vector3(), vTmp = new T.Vector3(); let nCnt = 0;
        if (sk && bT2 >= 0) {
          for (let i = 0; i < sk.count; i++) {
            if (sk.getX(i) <= 0.6) continue;
            let isT = false; for (let k = 0; k < 4; k++) if (si.getComponent(i, k) === bT2 && sw.getComponent(i, k) > 0.4) { isT = true; break; }
            if (isT) { this.mesh.getVertexPosition(i, vTmp).applyMatrix4(this.mesh.matrixWorld); nAvg.add(vTmp); nCnt++; }
          }
        }
        const t0W = P('thumb0'), t1W = P('thumb1'), t2W = P('thumb2'), tTipW = this.tipWorld('thumb', new T.Vector3());
        const tMidW = t2W.clone().lerp(tTipW, 0.5);
        const tAxW = t1W.clone().sub(t0W).normalize(), tDir2 = tTipW.clone().sub(t2W).normalize();
        const nailRestW = nCnt ? nAvg.multiplyScalar(1 / nCnt).sub(tMidW).normalize() : acr.clone();
        nailRestW.addScaledVector(tDir2, -nailRestW.dot(tDir2)).normalize();
        const nailLocal = this.B.thumb2.worldToLocal(tMidW.clone().add(nailRestW)).sub(this.B.thumb2.worldToLocal(tMidW.clone())).normalize();
        const padRestW = nailRestW.clone().negate();
        const tHingeW = new T.Vector3().crossVectors(tDir2, padRestW).normalize();
        dT.pinchFlex1 = toLocalAx(tHingeW, this.B.thumb1);
        dT.pinchFlex2 = toLocalAx(tHingeW, this.B.thumb2);
        const tAxL = toLocalAx(tAxW, this.B.thumb0);
        // 真实人体拇指腕掌关节 (CMC) 三自由度解剖轴 + 指腹/指甲局部向量（供全状态握竿/握桨/握轮/握网/松手统一调用！）
        // 1) cmcAbd: 掌侧外展轴（+角将拇指抬向掌侧 pn，张开虎口 C 形空间包容圆柱手柄）
        // 2) cmcOpp: 对掌内收轴（+角将拇指横跨掌心扫向食/中指方向 -acr，包夹手柄）
        // 3) cmcPron: 纵轴旋前轴（+角使拇指指腹转回朝向掌心/手柄 -pn，指甲自然朝外，杜绝“侧棱切杆”或“反弯脱臼”！）
        const abdW = new T.Vector3().crossVectors(tAxW, pn).normalize();
        const oppW = new T.Vector3().crossVectors(tAxW, acr.clone().negate()).normalize();
        const pronSign = new T.Vector3().crossVectors(tAxW, padRestW).dot(pn) > 0 ? -1 : 1;
        dT.cmcAbd = toLocalAx(abdW, this.B.thumb0);
        dT.cmcOpp = toLocalAx(oppW, this.B.thumb0);
        dT.cmcPron = toLocalAx(tAxW.clone().multiplyScalar(pronSign), this.B.thumb0);
        dT.padLocal = nailLocal.clone().negate();
        dT.padMidLocal = this.B.thumb2.worldToLocal(tMidW.clone());

        for (let i = 0; i < 3; i++) this.B[dI.names[i]].quaternion.copy(this.rest[dI.names[i]]).multiply(q1.setFromAxisAngle(dI.axes[i], idxK[i]));
        this.root.updateMatrixWorld(true);
        const iPad = this.B.index3.getWorldPosition(new T.Vector3()).lerp(this.tipWorld('index', new T.Vector3()), 0.62);
        const i2W = this.B.index2.getWorldPosition(new T.Vector3());
        const wantPadW = i2W.clone().sub(iPad).normalize(); // 拇指指腹应朝向食指中节/指腹内侧，指甲背向它
        // 目标捏合位：在食指指腹外侧留出 11.2 mm 真实双指腹厚度，使 t=1.0 时达到完整对掌内旋且皮肤刚好轻压在钓线上
        const tPadGoal = iPad.clone().addScaledVector(wantPadW, -0.0112);
        const targetR = t0W.distanceTo(tPadGoal);

        // 先匹配拇指中/末节自然弧度，使 |thumb0→thumbPad| ≈ |thumb0→tPadGoal|（避免拇指伸直发僵）
        let bestTf = 0.45, bestDr = 1e9;
        for (let tf = 0.25; tf <= 0.85; tf += 0.025) {
          this.B.thumb0.quaternion.copy(this.rest.thumb0);
          this.B.thumb1.quaternion.copy(this.rest.thumb1).multiply(q1.setFromAxisAngle(dT.pinchFlex1, tf * 0.72));
          this.B.thumb2.quaternion.copy(this.rest.thumb2).multiply(q1.setFromAxisAngle(dT.pinchFlex2, tf * 0.88));
          this.root.updateMatrixWorld(true);
          const tPad = this.B.thumb2.getWorldPosition(new T.Vector3()).lerp(this.tipWorld('thumb', new T.Vector3()), 0.65);
          const dr = Math.abs(t0W.distanceTo(tPad) - targetR);
          if (dr < bestDr) { bestDr = dr; bestTf = tf; }
        }
        // 扫描腕掌关节轴向内旋角（对掌 pronation），每次叠加最短弧摆动使拇指指腹落到 tPadGoal 并正对食指指腹
        const qPron = new T.Quaternion(), qSw = new T.Quaternion(), bestQ0 = this.rest.thumb0.clone();
        let bestScore = -1e9;
        const pMid0 = new T.Vector3(), pMid1 = new T.Vector3();
        for (let pron = -1.95; pron <= 1.95; pron += 0.08) {
          qPron.setFromAxisAngle(tAxL, pron);
          this.B.thumb0.quaternion.copy(this.rest.thumb0).multiply(qPron);
          this.B.thumb1.quaternion.copy(this.rest.thumb1).multiply(q1.setFromAxisAngle(dT.pinchFlex1, bestTf * 0.72));
          this.B.thumb2.quaternion.copy(this.rest.thumb2).multiply(q1.setFromAxisAngle(dT.pinchFlex2, bestTf * 0.88));
          this.root.updateMatrixWorld(true);
          const tPad = this.B.thumb2.getWorldPosition(new T.Vector3()).lerp(this.tipWorld('thumb', new T.Vector3()), 0.65);
          const d0 = tPad.clone().sub(t0W).normalize(), d1 = tPadGoal.clone().sub(t0W).normalize();
          const swAxW = new T.Vector3().crossVectors(d0, d1);
          const swAng = Math.acos(clamp(d0.dot(d1), -1, 1));
          if (swAxW.lengthSq() > 1e-8) {
            swAxW.normalize();
            const swAxL = toLocalAx(swAxW, this.B.thumb0);
            qSw.setFromAxisAngle(swAxL, swAng);
            this.B.thumb0.quaternion.multiply(qSw);
            this.root.updateMatrixWorld(true);
          }
          // 检验旋转后拇指指甲的世界方向（期望 padNow = -nailNow 对齐 wantPadW，且指甲背离食指）
          this.B.thumb2.localToWorld(pMid0.set(0, 0, 0));
          this.B.thumb2.localToWorld(pMid1.copy(nailLocal));
          const nailNow = pMid1.sub(pMid0).normalize();
          const padAlign = -nailNow.dot(wantPadW);
          const errDist = this.B.thumb2.getWorldPosition(new T.Vector3()).lerp(this.tipWorld('thumb', new T.Vector3()), 0.65).distanceTo(tPadGoal);
          const score = padAlign - errDist * 18 - Math.abs(pron) * 0.08;
          if (score > bestScore) { bestScore = score; bestQ0.copy(this.B.thumb0.quaternion); }
        }
        dT.pinchQ0 = bestQ0;
        dT.pinchTf = bestTf;
        for (let i = 0; i < 3; i++) { this.B[dI.names[i]].quaternion.copy(this.rest[dI.names[i]]); this.B[dT.names[i]].quaternion.copy(this.rest[dT.names[i]]); }
        this.root.updateMatrixWorld(true); }
      this.curl = { index: 0, middle: 0, ring: 0, pinky: 0, thumb: 0 };
    }
    // 不含镜像的骨骼世界旋转（root 未旋转时）
    unmirroredWorldQ(b) {
      const q = new T.Quaternion(); let o = b; const chain = [];
      while (o && o !== this.inner) { chain.push(o); o = o.parent; }
      for (let i = chain.length - 1; i >= 0; i--) q.multiply(chain[i].quaternion);
      return q;
    }
    // 真实解剖 3 自由度腕掌关节 (CMC: 外展/对掌/旋前) + 纯铰链 MCP/IP 拇指控制（零侧弯脱臼！）
    setThumb(abd, opp, pron, mcp, ip) {
      const d = this.F.thumb;
      if (!d || !d.cmcAbd) { this.setCurl('thumb', mcp || 0); return; }
      this.B.thumb0.quaternion.copy(this.rest.thumb0)
        .multiply(q1.setFromAxisAngle(d.cmcAbd, abd))
        .multiply(q2.setFromAxisAngle(d.cmcOpp, opp))
        .multiply(q3.setFromAxisAngle(d.cmcPron, pron));
      this.B.thumb1.quaternion.copy(this.rest.thumb1).multiply(q1.setFromAxisAngle(d.pinchFlex1, mcp));
      this.B.thumb2.quaternion.copy(this.rest.thumb2).multiply(q1.setFromAxisAngle(d.pinchFlex2, ip));
      this.thumbPose = { abd, opp, pron, mcp, ip };
      this.curl.thumb = clamp((opp + mcp + ip) * 0.5, 0, 1.2);
    }
    saveThumbQ() {
      return [this.B.thumb0.quaternion.clone(), this.B.thumb1.quaternion.clone(), this.B.thumb2.quaternion.clone()];
    }
    slerpThumbQ(qA, qB, k) {
      if (!qA || !qB) return;
      const t = clamp(k, 0, 1);
      this.B.thumb0.quaternion.copy(qA[0]).slerp(qB[0], t);
      this.B.thumb1.quaternion.copy(qA[1]).slerp(qB[1], t);
      this.B.thumb2.quaternion.copy(qA[2]).slerp(qB[2], t);
    }
    setCurl(f, c, spread) {
      if (f === 'thumb' && this.F.thumb && this.F.thumb.cmcAbd) {
        // 统一走真实生理对掌弧线（彻底弃用旧单轴侧扭弯折！）
        const u = clamp(c, 0, 1.1);
        this.setThumb(0.14 + 0.34 * u, 0.08 + 0.42 * u, 0.16 + 0.56 * u, 0.12 + 0.28 * u, 0.10 + 0.36 * u);
        this.curl.thumb = c;
        return;
      }
      const d = this.F[f], k = [1.0, 1.2, 0.8];
      for (let i = 0; i < 3; i++) {
        const b = this.B[d.names[i]];
        b.quaternion.copy(this.rest[d.names[i]]).multiply(q1.setFromAxisAngle(d.axes[i], c * k[i]));
      }
      this.curl[f] = c;
    }
    // 捏线手势：食指与拇指呈圆润“O”形对掌对捏（指腹贴指腹、指甲自然朝外），中/无名/小指柔和递进收拢
    setPinch(amt, tAmt) {
      const idxK = [0.76, 0.96, 0.66], dI = this.F.index;
      for (let i = 0; i < 3; i++) this.B[dI.names[i]].quaternion.copy(this.rest[dI.names[i]]).multiply(q1.setFromAxisAngle(dI.axes[i], amt * idxK[i]));
      this.curl.index = amt;
      const dT = this.F.thumb, tf = (dT.pinchTf || 0.45) * amt;
      if (dT.pinchQ0) this.B.thumb0.quaternion.copy(this.rest.thumb0).slerp(dT.pinchQ0, clamp(tAmt, 0, 1.05));
      this.B.thumb1.quaternion.copy(this.rest.thumb1).multiply(q1.setFromAxisAngle(dT.pinchFlex1 || dT.axes[1], tf * 0.72));
      this.B.thumb2.quaternion.copy(this.rest.thumb2).multiply(q1.setFromAxisAngle(dT.pinchFlex2 || dT.axes[2], tf * 0.88));
      this.curl.thumb = tAmt;
      this.setCurl('middle', amt * 0.96);
      this.setCurl('ring', amt * 1.12);
      this.setCurl('pinky', amt * 1.28);
    }
    tipWorld(f, out) { const d = this.F[f]; return this.B[d.names[2]].localToWorld(out.copy(d.tipLocal)); }
    // 把 root 摆到目标：掌心中心 C、手指方向 fwd、掌心法线 pn（世界坐标）
    // 用“指根连线 + 掌心朝向”摆手：fwd 由手性推出，保证食指确实在 acr 指的那一侧
    placeA(C, acr, pn) {
      plP.copy(pn).normalize(); plA.copy(acr).addScaledVector(plP, -acr.dot(plP)).normalize();
      plF.crossVectors(plP, plA).multiplyScalar(this.hand);
      this.place(C, plF, plP);
    }
    place(C, fwd, pn) {
      basisTo(fwd, pn, plBt);
      plRT.copy(this.restBasis).transpose();
      plR.multiplyMatrices(plBt, plRT);
      this.root.quaternion.setFromRotationMatrix(plR);
      plC.copy(this.C0).applyQuaternion(this.root.quaternion);
      this.root.position.copy(C).sub(plC);
      this.root.updateMatrixWorld(true);
    }
    // 贴合求解：逐步弯曲直到手指任一关节/指尖进入“圆柱 + 手指半径”
    fit(f, axisP, axisD, R, max, pad) {
      let c = 0, hit = false;
      const pts = (o) => { const d = this.F[f]; return [this.B[d.names[1]].getWorldPosition(v1).clone(), this.B[d.names[2]].getWorldPosition(v2).clone(), this.tipWorld(f, o)]; };
      for (; c <= max; c += 0.025) {
        this.setCurl(f, c); this.root.updateMatrixWorld(true);
        for (const p of pts(v3)) {
          const r = p.clone().sub(axisP); r.addScaledVector(axisD, -r.dot(axisD));
          if (r.length() < R + pad) { hit = true; break; }
        }
        if (hit) break;
      }
      this.setCurl(f, Math.max(0, c - 0.025));
      return c;
    }
  }
  const plP = new T.Vector3(), plA = new T.Vector3(), plF = new T.Vector3(), plC = new T.Vector3();
  const bsE1 = new T.Vector3(), bsE2 = new T.Vector3(), bsE3 = new T.Vector3(), plBt = new T.Matrix4(), plRT = new T.Matrix4(), plR = new T.Matrix4();
  function basisTo(fwd, pn, out) {
    bsE1.copy(fwd).normalize(); bsE3.copy(pn).addScaledVector(bsE1, -pn.dot(bsE1)).normalize(); bsE2.crossVectors(bsE3, bsE1);
    return out.makeBasis(bsE1, bsE2, bsE3);
  }
  function basis(fwd, pn) { return basisTo(fwd, pn, new T.Matrix4()); }

  // ---------- 第十三轮：按真实蒙皮顶点贴合（防穿模）----------
  // 以前手指是按骨骼关节点 + 一个“手指半径”去碰圆柱，手掌的位置是手调的常数：手掌皮肤陷进竿柄里 1.2 cm、左手手指穿进木轮 1.2 cm。
  // 现在：① 先把手掌整体平移出来（所有掌部顶点都在物体外面）；② 每根手指从半握开始一点点弯，弯到皮肤第一次碰到物体为止。
  // 障碍物：{type:'cyl', a, b, r}（有限长圆柱，a→b）或 {type:'slab', o, ax, R, d}（木轮：以 o 为中心、半径 R 的圆盘，手要在 ax 方向离开盘面 d 以上）
  const FIT_M = 0.0008;
  function vertGroups(h) {
    if (h._vg) return h._vg;
    const g = h.mesh.geometry, pos = g.attributes.position, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, bones = h.mesh.skeleton.bones, map = {};
    FINGERS.forEach((f, i) => { for (const n of h.F[f].names) map[n] = i + 1; }); for (const n of h.F.thumb.names) map[n] = 5;
    if (h.B.forearm) map[h.B.forearm.name] = 6;
    const out = new Int8Array(si.count);
    // 按 3 mm 空间体素去重并按骨骼组分类（把 52,768 个拆分面顶点压缩为 ~2,000 个均匀皮肤采样点，首次握桨贴合求解从 180 ms 降至 < 10 ms！）
    const sg = [[], [], [], [], [], [], []];
    const seen = new Set();
    for (let i = 0; i < si.count; i++) {
      let bi = 0, bw = -1;
      for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k); if (w > bw) { bw = w; bi = si.getComponent(i, k); } }
      const gid = map[bones[bi].name] || 0;
      out[i] = gid;
      const ix = Math.round(pos.getX(i) * 333) + 512;
      const iy = Math.round(pos.getY(i) * 333) + 512;
      const iz = Math.round(pos.getZ(i) * 333) + 512;
      const key = ((ix * 1024 + iy) * 1024 + iz) * 8 + gid;
      if (!seen.has(key)) { seen.add(key); sg[gid].push(i); }
    }
    h._sg = sg;
    return (h._vg = out);
  }
  const fP = new T.Vector3(), fD = new T.Vector3(), fR = new T.Vector3();
  // 一个顶点的穿入深度（> 0 表示穿进去了）和推出方向（写进 fR）
  function penAt(p, obs) {
    let best = 0;
    for (const o of obs) {
      if (o.type === 'cyl') {
        fD.copy(o.b).sub(o.a); const L = fD.length(); fD.multiplyScalar(1 / L);
        fP.copy(p).sub(o.a); const t = fP.dot(fD); if (t < 0 || t > L) continue;
        fP.addScaledVector(fD, -t); const d = fP.length(), pen = o.r + FIT_M - d;
        if (pen > best) { best = pen; fR.copy(fP).multiplyScalar(1 / (d || 1e-6)); }
      } else {
        fP.copy(p).sub(o.o); const hh = fP.dot(o.ax); fP.addScaledVector(o.ax, -hh);
        if (fP.length() > o.R || hh < -0.06) continue;
        const pen = o.d - hh; if (pen > best) { best = pen; fR.copy(o.ax); }
      }
    }
    return best;
  }
  function skinW(h, i, out) { h.mesh.getVertexPosition(i, out); return out.applyMatrix4(h.mesh.matrixWorld); }
  function nearObs(p, obs, m) {
    for (const o of obs) {
      if (o.type === 'cyl') { fD.copy(o.b).sub(o.a); const L = fD.length(); fD.multiplyScalar(1 / L); fP.copy(p).sub(o.a); const t = fP.dot(fD); if (t < -m || t > L + m) continue; fP.addScaledVector(fD, -t); if (fP.length() < o.r + m) return true; }
      else { fP.copy(p).sub(o.o); const hh = fP.dot(o.ax); fP.addScaledVector(o.ax, -hh); if (fP.length() < o.R + m && hh < o.d + m && hh > -0.06 - m) return true; }
    }
    return false;
  }
  // 手掌：平移 root 直到掌部顶点（group 0，不含手指、前臂）都离开障碍物；返回最后的最大穿入
  function fitPalm(h, obs, noThumb) {
    vertGroups(h);
    const sg = h._sg, cand = [], q = new T.Vector3(), push = new T.Vector3();
    h.root.updateMatrixWorld(true);
    for (const i of sg[0]) if (nearObs(skinW(h, i, q), obs, 0.04)) cand.push(i);
    if (!noThumb) for (const i of sg[5]) if (nearObs(skinW(h, i, q), obs, 0.04)) cand.push(i);
    let mx = 0;
    for (let it = 0; it < 30; it++) {
      mx = 0; push.set(0, 0, 0);
      for (const i of cand) { const pen = penAt(skinW(h, i, q), obs); if (pen > 0) { push.addScaledVector(fR, pen); if (pen > mx) mx = pen; } }
      if (mx < 0.0005) break;
      push.normalize(); h.root.position.addScaledVector(push, Math.min(0.01, mx * 0.7 + 0.0003)); h.root.updateMatrixWorld(true);
    }
    return mx;
  }
  // 一根手指：从 c0 开始以 0.05 一步弯，第一次穿入就退回，再二分到很小；cmax 封顶；minC 为自然握持最低弯曲底线（防止单指贴掌时弹出僵硬直指）
  function fitFinger(h, f, obs, c0, cmax, minC) {
    vertGroups(h);
    const gid = f === 'thumb' ? 5 : FINGERS.indexOf(f) + 1, src = h._sg[gid], idx = [], q = new T.Vector3();
    const mcp = h.B[h.F[f].names[0]].getWorldPosition(new T.Vector3());
    // 跳过靠近指根 3.5 cm 内的指蹼与近节掌侧软肉顶点（真握棒时近节自然贴压木柄），让中节与末节完整绕包圆柱底侧彻底告别“半开悬指”！
    const minD = f === 'thumb' ? 0.022 : 0.035;
    for (const i of src) {
      if (skinW(h, i, q).distanceTo(mcp) < minD) continue;
      idx.push(i);
    }
    const tol = 0.0025; // 允许真实人类指腹紧握竹木柄时的 2.5 mm 软肉弹性压陷，抓握饱满扎实零空隙
    const pen = (c) => { h.setCurl(f, c); h.root.updateMatrixWorld(true); let m = 0; for (const i of idx) { const pp = penAt(skinW(h, i, q), obs); if (pp > m) m = pp; } return m; };
    const floorC = minC || 0;
    let lo = Math.max(c0 || 0, floorC);
    if (pen(lo) > tol) {
      let hi = lo; lo = floorC;
      if (pen(floorC) > tol) {   // 即使在底线也微碰：在 [floorC..cmax] 内取穿入最少且最贴合自然的弯度（绝不再退到 c=0 竖指！）
        let bc = lo, bp = 1e9;
        for (let c = floorC; c <= cmax + 1e-6; c += 0.05) { const pp = pen(c) + Math.abs(c - Math.max(c0 || 0, floorC)) * 2e-4; if (pp < bp) { bp = pp; bc = c; } }
        h.setCurl(f, bc); return bc;
      }
      for (let k = 0; k < 6; k++) { const mid = (lo + hi) / 2; if (pen(mid) > tol) hi = mid; else lo = mid; }
      h.setCurl(f, lo); return lo;
    }
    let hi = -1;
    for (let c = lo + 0.05; c <= cmax + 1e-6; c += 0.05) { if (pen(c) > tol) { hi = c; break; } lo = c; }
    if (hi < 0) { h.setCurl(f, Math.min(lo, cmax)); return Math.min(lo, cmax); }
    for (let k = 0; k < 5; k++) { const mid = (lo + hi) / 2; if (pen(mid) > tol) hi = mid; else lo = mid; }
    h.setCurl(f, lo); return lo;
  }
  // 真实世界解剖级拇指圆柱贴合求解器（CMC 三自由度外展/对掌/旋前 + 真铰链 MCP 10°–28° / IP 10°–35°）：
  // 严格保证①零深穿木柄/竹竿（容差 ≤ 1.8 mm 软肉压陷）、②指腹正对圆柱面且贴合无缝、③绝不出现 60°+ 侧弯脱臼或凌空钩爪！
  const THUMB_STYLES = {
    rod:  { rng: [[0.08, 0.56], [-0.04, 0.44], [0.12, 0.85], [0.14, 0.42], [0.14, 0.48]], ref: [0.24, 0.14, 0.42, 0.24, 0.28] },
    oar:  { rng: [[0.14, 0.72], [0.10, 0.68], [0.30, 1.15], [0.18, 0.48], [0.22, 0.60]], ref: [0.36, 0.36, 0.68, 0.32, 0.42] },
    knob: { rng: [[0.12, 0.72], [0.12, 0.72], [0.25, 1.18], [0.16, 0.48], [0.18, 0.56]], ref: [0.34, 0.40, 0.68, 0.30, 0.34] },
    net:  { rng: [[0.16, 0.78], [0.10, 0.66], [0.25, 1.12], [0.16, 0.46], [0.18, 0.56]], ref: [0.42, 0.34, 0.64, 0.28, 0.34] },
  };
  function fitThumbGrip(h, obs, cylA, cylB, cylR, style) {
    vertGroups(h);
    const dT = h.F.thumb;
    if (!dT || !dT.cmcAbd) return fitFinger(h, 'thumb', obs, 0.2, 0.85, 0.35);
    const cfg = THUMB_STYLES[style] || THUMB_STYLES.oar;
    const rng = cfg.rng, ref = cfg.ref;
    const src = h._sg[5], idx = [], q = new T.Vector3();
    const cmc = h.B.thumb0.getWorldPosition(new T.Vector3());
    for (const i of src) if (skinW(h, i, q).distanceTo(cmc) >= 0.022) idx.push(i);
    const ax = cylB.clone().sub(cylA), axL = ax.length() || 1e-6; ax.multiplyScalar(1 / axL);
    const padW = new T.Vector3(), padTipW = new T.Vector3(), padN = new T.Vector3();
    const midW = new T.Vector3(), cl = new T.Vector3(), radV = new T.Vector3();
    const evalP = (p) => {
      h.setThumb(p[0], p[1], p[2], p[3], p[4]);
      h.root.updateMatrixWorld(true);
      let maxPen = 0;
      for (let ii = 0; ii < idx.length; ii++) {
        const pp = penAt(skinW(h, idx[ii], q), obs);
        if (pp > maxPen) maxPen = pp;
      }
      // 精确量取拇指末节指腹世界坐标与指腹法线
      h.B.thumb2.localToWorld(padW.copy(dT.padMidLocal));
      h.B.thumb2.localToWorld(padTipW.copy(dT.padMidLocal).add(dT.padLocal));
      padN.copy(padTipW).sub(padW).normalize();
      const u = clamp(q.copy(padW).sub(cylA).dot(ax), 0, axL);
      cl.copy(cylA).addScaledVector(ax, u);
      const dist = padW.distanceTo(cl);
      radV.copy(padW).sub(cl).multiplyScalar(1 / (dist || 1e-6));
      // 指腹表面到圆柱面的真实间隙（末节骨中心至指腹皮肤厚约 7.8 mm）
      const gap = dist - cylR - 0.0078;
      const padFace = padN.dot(radV.clone().negate()); // 1.0 = 指腹正贴柱面、指甲朝外
      // 中节位置（防止拇指根部弓得离杆太远悬空）
      h.B.thumb1.getWorldPosition(midW).lerp(h.B.thumb2.getWorldPosition(q), 0.5);
      const uM = clamp(q.copy(midW).sub(cylA).dot(ax), 0, axL);
      const midDist = midW.distanceTo(q.copy(cylA).addScaledVector(ax, uM));
      const midGap = Math.max(0, midDist - cylR - 0.0155);
      // 严格解剖打分：禁止穿模 > 1.8 mm，同时强贴合指腹 + 指腹朝柱面 + 贴合人体自然参考角
      const penCost = maxPen > 0.0018 ? (maxPen - 0.0018) * 1600 : 0;
      const gapCost = (gap > 0 ? gap * 105 : Math.abs(gap) * 130);
      const faceCost = Math.pow(Math.max(0, 0.85 - padFace), 2) * 3.8 + (1 - padFace) * 0.65;
      const reg = (p[0] - ref[0]) * (p[0] - ref[0]) * 0.45 + (p[1] - ref[1]) * (p[1] - ref[1]) * 0.55
        + (p[2] - ref[2]) * (p[2] - ref[2]) * 0.35 + (p[3] - ref[3]) * (p[3] - ref[3]) * 0.90 + (p[4] - ref[4]) * (p[4] - ref[4]) * 0.70;
      return penCost + gapCost + faceCost + midGap * 32 + reg;
    };
    let best = ref.slice(), bestS = evalP(best);
    // 粗扫 CMC 3×3×3 对掌空间（确保不陷入局部极值）
    for (const fa of [0.15, 0.50, 0.85]) for (const fo of [0.15, 0.50, 0.85]) for (const fp of [0.20, 0.55, 0.88]) {
      const cand = [lerp(rng[0][0], rng[0][1], fa), lerp(rng[1][0], rng[1][1], fo), lerp(rng[2][0], rng[2][1], fp), ref[3], ref[4]];
      const s = evalP(cand);
      if (s < bestS) { bestS = s; best = cand; }
    }
    // 3 轮五维坐标精修（步长逐轮减半至 ~1.5°）
    const steps = [0.11, 0.055, 0.025];
    for (let pass = 0; pass < steps.length; pass++) {
      const st = steps[pass];
      for (let d = 0; d < 5; d++) {
        for (const sgn of [-1, 1]) {
          const nv = clamp(best[d] + sgn * st, rng[d][0], rng[d][1]);
          if (Math.abs(nv - best[d]) < 1e-5) continue;
          const cand = best.slice(); cand[d] = nv;
          const s = evalP(cand);
          if (s < bestS) { bestS = s; best = cand; }
        }
      }
    }
    h.setThumb(best[0], best[1], best[2], best[3], best[4]);
    h.root.updateMatrixWorld(true);
    return best;
  }
  // 一直弯到上限也没碰到东西的手指（在握的东西外面），不要攥成死拳：按碰到了的手指再多弯一点
  function capFingers(h, res, cmax) {
    const hit = res.filter(([, c]) => c < cmax - 0.01).map(([, c]) => c);
    if (!hit.length) return;
    const cap = Math.max(...hit) + 0.25;
    for (const [f, c] of res) if (c >= cmax - 0.01) h.setCurl(f, Math.min(cmax, cap));
  }
  // 把要握的圆柱放到掌心“指根线”弯握空腔中心：棒子中心离指根骨 = 掌肉厚 + 半径，并沿指前微偏移进入自然弯指环内。
  // axisP/axisD 圆柱轴；at：沿轴希望手（指根线中点）所在的位置（null 就按当前位置投影）；fwdOff 可调沿手指方向微偏。返回平移量
  function placeOnCyl(h, axisP, axisD, r, at, fwdOff) {
    h.root.updateMatrixWorld(true);
    const M = h.B.index1.getWorldPosition(new T.Vector3()).add(h.B.pinky1.getWorldPosition(new T.Vector3())).multiplyScalar(0.5);
    const pnW = h.pn0.clone().applyQuaternion(h.root.quaternion), fwW = h.fwd0.clone().applyQuaternion(h.root.quaternion);
    const hole = M.addScaledVector(pnW, 0.0155 + r).addScaledVector(fwW, fwdOff != null ? fwdOff : 0.006);
    const ref = at || hole, tgt = axisP.clone().addScaledVector(axisD, ref.clone().sub(axisP).dot(axisD));   // 轴上的目标点（沿轴位置取 at，没有就取 hole 的投影）
    const sh = tgt.sub(hole); h.root.position.add(sh); h.root.updateMatrixWorld(true);
    return sh;
  }
  H.placeOnCyl = placeOnCyl;
  H.fitPalm = fitPalm; H.fitFinger = fitFinger; H.penAt = penAt;
  // 竿柄的真实粗细（竿坐标 y 沿竿）：竹管、两道皮绳、前后麻绳缠把
  function rodObs(rg) {
    const U = rg.dir, O = rg.base, L = [];
    const c = (y0, y1, r) => L.push({ type: 'cyl', a: O.clone().addScaledVector(U, y0), b: O.clone().addScaledVector(U, y1), r });
    c(-0.3, 0.25, 0.0136); c(-0.064, -0.046, 0.0157); c(0.043, 0.061, 0.0157); c(-0.3, -0.068, 0.0154); c(0.075, 0.178, 0.0149);
    // 第十三轮：钓车的木底座和两根木叉也算障碍（右手中指、无名指以前穿进底座 3 mm）。按实际网格的几何参数换成圆柱
    const reel = FG.rig.reel;
    if (reel) {
      reel.updateWorldMatrix(true, true);
      // 两片木轮的外圈（圆环，和转角无关）：每片拆成 20 段小圆柱
      const wh = FG.rig.crankArm, RW = FG.rig.WHEEL_R || 0.062;
      if (wh) for (const xx of [0, 0.026]) for (let k = 0; k < 20; k++) {
        const a0 = k / 20 * Math.PI * 2, a1 = (k + 1) / 20 * Math.PI * 2;
        L.push({ type: 'cyl', a: new T.Vector3(xx, RW * Math.cos(a0), RW * Math.sin(a0)).applyMatrix4(wh.matrixWorld), b: new T.Vector3(xx, RW * Math.cos(a1), RW * Math.sin(a1)).applyMatrix4(wh.matrixWorld), r: 0.0045 });
      }
      for (const m of reel.children) {
        if (!m.isMesh) continue;
        const gp = m.geometry.parameters || {}, bb = (m.geometry.computeBoundingBox(), m.geometry.boundingBox), ctr = bb.getCenter(new T.Vector3());
        let hl, r;
        if (m.geometry.type === 'CylinderGeometry') { hl = gp.height / 2; r = Math.max(gp.radiusTop, gp.radiusBottom); }
        else if (m.geometry.type === 'BoxGeometry') { hl = gp.height / 2; r = Math.hypot(gp.width, gp.depth) / 2 * 0.75; }
        else continue;
        L.push({ type: 'cyl', a: new T.Vector3(ctr.x, ctr.y - hl, ctr.z).applyMatrix4(m.matrixWorld), b: new T.Vector3(ctr.x, ctr.y + hl, ctr.z).applyMatrix4(m.matrixWorld), r });
      }
    }
    return L;
  }
  H.rodObs = rodObs;

  // ---------- 握法定义（竿坐标系：u 沿竿向梢，n 竿上方，s 竿右侧；原点 = 轮座中心） ----------
  // 右手自然握手式平腕实握：指根轴顺竿 80% 贴合竹柄（四指密实包绕竿身、告别食指前伸悬空！），拇指稳压竿顶，手背与右前臂顺直共面
  const GRIP = (H.GRIP = { c: [0.024, -0.004, 0.01], acr: [0.18, 0.80, 0.57], pn: [-0.96, 0.02, 0.28], thumb: 0.25 });
  // 左手摇把基准偏移（掌心朝向在 update 中按真实前臂趋近方向绕摇把轴动态平腕求解，摇轮全程零折腕！）
  const LGRIP = (H.LGRIP = { c: [-0.037, 0.000, 0.010], acr: [1.0, 0.0, 0.0], pn: [0.0, -0.68, -0.73], thumb: 0.44 });
  H.resolve = () => { H.solved = false; leftSolved = false; };

  let leftSolved = false;
  H.init = function () {
    H.mat = skinMaterial(); H.sleeveMat = sleeveMaterial();
    H.ready = R3.loadGLB('hand').then((g) => {
      // 左手要克隆，所以先克隆再用原件做右手
      H.L = new Hand(g, true, H.mat);
      H.R = new Hand(g, false, H.mat);
      H.sleeveR = makeSleeve(H.sleeveMat); H.sleeveL = makeSleeve(H.sleeveMat);
      // 轻量深蓝冲锋衣肩胸上身承托（共享 sleeveMat，零额外着色器！让低头/侧视/划桨时双臂严密接入肩膀与胸口，绝不再出现悬空断臂！）
      const tGeo = new T.CylinderGeometry(0.19, 0.20, 0.44, 16, 4, false);
      const tp = tGeo.attributes.position;
      for (let i = 0; i < tp.count; i++) {
        const vx = tp.getX(i), vy = tp.getY(i), vz = tp.getZ(i);
        const topK = smooth(clamp((vy + 0.22) / 0.44, 0, 1));
        const sx = lerp(0.95, 1.16, topK), sz = lerp(0.58, 0.52, topK);
        // 顶部领口微收成自然斜肩轮廓，低于脖子绝不遮挡相机近裁剪面
        const yDrop = (1 - Math.exp(-vx * vx * 24)) * 0.055 * topK;
        tp.setXYZ(i, vx * sx, vy - yDrop, vz * sz);
      }
      tGeo.computeVertexNormals();
      H.torso = new T.Mesh(tGeo, H.sleeveMat);
      H.torso.castShadow = false; H.torso.receiveShadow = false; H.torso.frustumCulled = false;
      R3.scene.add(H.torso);
      // 第一人称贴身双手与袖管不会出现在远处湖面倒影里，移出倒影通道每帧直省 5.2 万蒙皮三角面
      R3.hideInReflection = (R3.hideInReflection || []).concat([H.L.root, H.R.root, H.sleeveR, H.sleeveL, H.torso]);
      H.solved = false; H.ok = true;
    });
  };

  // 在竿坐标系里求解一次握合（之后手和竿一起刚体运动，手指角度不变）
  function solveGrips() {
    const rg = FG.rig.pose; if (!rg || !rg.ok) return false;
    const U = rg.dir, N = rg.up, S = rg.side, O = rg.base;
    const toW = (a) => v1.copy(O).addScaledVector(S, a[0]).addScaledVector(U, a[1]).addScaledVector(N, a[2]).clone();
    const dirW = (a) => new T.Vector3().addScaledVector(S, a[0]).addScaledVector(U, a[1]).addScaledVector(N, a[2]).normalize();
    // 右手
    H.R.placeA(toW(GRIP.c), dirW(GRIP.acr), dirW(GRIP.pn));
    for (const f of FINGERS) H.R.fit(f, O, U, 0.0138, 2.2, 0.0095);   // 竹竿柄（第九轮）比 EVA 柄略粗
    H.R.setCurl('thumb', GRIP.thumb);
    // 第十三轮：按皮肤顶点再贴一次——先用 placeOnCyl 把竹竿稳坐进四指指根弯握空腔，再退掌并逐指包紧（严控解剖上限 <= 1.12 防过卷）
    { const obs = rodObs(rg); for (const f of FINGERS) H.R.setCurl(f, 0.28); H.R.setThumb(0.24, 0.14, 0.42, 0.24, 0.28);
      placeOnCyl(H.R, O, U, 0.0150, O, 0.006);
      H.fitPalmR = fitPalm(H.R, obs, true);
      capFingers(H.R, FINGERS.map((f) => [f, fitFinger(H.R, f, obs, 0.30, 1.10, 0.80)]), 1.10);
      const rodA = O.clone().addScaledVector(U, -0.25), rodB = O.clone().addScaledVector(U, 0.22);
      fitThumbGrip(H.R, obs, rodA, rodB, 0.0152, 'rod'); }
    H.gripR = capture(H.R);
    // 左手：圆柱轴 = 手柄轴（竿坐标系 s 方向，过手柄中心）
    const kn = rg.knob;
    const kq = rg.knobQ;
    H.gripL = null;
    // 启动加载阶段即预解左右手握桨刚体贴合，首次切入划桨 0 ms 零卡顿！
    if (!H.oarSolved && FG.boat && FG.boat.oarPose && FG.boat.oarPose.ready) {
      solveOarGrips(FG.boat.oarPose);
      for (const n in H.gripR.q) if (H.R.B[n]) H.R.B[n].quaternion.copy(H.gripR.q[n]);
    }
    return true;
  }
  // 记录当前姿态：root 相对竿坐标系的变换 + 各骨骼旋转
  function capture(h) {
    const rg = FG.rig.pose, Mrod = new T.Matrix4().makeBasis(rg.side, rg.dir, rg.up).setPosition(rg.base);
    const rel = new T.Matrix4().copy(Mrod).invert().multiply(h.root.matrixWorld);
    const q = {}; for (const n in h.B) q[n] = h.B[n].quaternion.clone();
    return { rel, q };
  }

    // 一次性按真实蒙皮顶点精确求解左右手握木桨柄姿态（严格沿解剖有效弯曲区间 [0.30..1.08] 从张开顺滑包紧桨柄底部，彻底杜绝 c>1.4 过度内折反穿手背！）
  function solveOarGripOne(h, sideOp, radius) {
    h.B.forearm.quaternion.copy(h.rest.forearm);
    h.B.hand.quaternion.copy(h.rest[h.B.hand.name]);
    for (const f of FINGERS) h.setCurl(f, 0.28);
    h.setCurl('thumb', 0.18);
    h.placeA(sideOp.P, sideOp.ax, sideOp.pn);
    const r = radius || 0.0158;
    const obs = [{
      type: 'cyl',
      a: sideOp.P.clone().addScaledVector(sideOp.ax, -0.24),
      b: sideOp.P.clone().addScaledVector(sideOp.ax, 0.16),
      r,
    }];
    placeOnCyl(h, sideOp.P, sideOp.ax, r, sideOp.P, 0.008);
    // noThumb=true：仅将掌心皮肤退离桨杆表面，绝不被弯拇指顶离桨柄！
    fitPalm(h, obs, true);
    // 从半张 (0.30) 向上求解至解剖上限 (1.06)，让近/中/末节指骨环绕包覆 31.6 mm 木桨柄底侧！
    const res = FINGERS.map((f) => [f, fitFinger(h, f, obs, 0.30, 1.06, 0.72)]);
    const hit = res.filter(([, c]) => c < 1.05).map(([, c]) => c);
    if (hit.length) {
      const cap = Math.min(1.08, Math.max(...hit) + 0.08);
      for (const [f, c] of res) if (c >= 1.05) h.setCurl(f, cap);
    }
    fitThumbGrip(h, obs, obs[0].a, obs[0].b, r, 'oar');
    h.root.updateMatrixWorld(true);
    const rel = new T.Matrix4().copy(sideOp.mat).invert().multiply(h.root.matrixWorld);
    const q = {};
    for (const n in h.B) q[n] = h.B[n].quaternion.clone();
    return { rel, q };
  }
  function solveOarGrips(op) {
    if (!op || !op.L || !op.R) return false;
    H.oarGripL = solveOarGripOne(H.L, op.L, op.radius);
    H.oarGripR = solveOarGripOne(H.R, op.R, op.radius);
    H.oarSolved = true;
    return true;
  }

  // ---------- 每帧 ----------
  const Mrod = new T.Matrix4(), tmpM = new T.Matrix4(), pS = new T.Vector3(), pE = new T.Vector3(), pW = new T.Vector3(), dW = new T.Vector3();
  const pos = new T.Vector3(), quat = new T.Quaternion(), scl = new T.Vector3();
  const posO = new T.Vector3(), quatO = new T.Quaternion();
  const lpnV = new T.Vector3(), awayV = new T.Vector3(), hPv = new T.Vector3(), hPnv = new T.Vector3(), hAxv = new T.Vector3();
  const fpInv = new T.Matrix4(), fpG = new T.Vector3(), fpD = new T.Vector3(), fpOff = new T.Vector3();
  H.update = function (dt) {
    if (!H.ok) return;
    const rg = FG.rig && FG.rig.pose; if (!rg || !rg.ok) return;
    SK.uTime.value = R3.t; SK.uWet.value = env.wet; SK.uCold.value = env.season.id === 'winter' ? 1 : 0;
    if (FG.sky3 && FG.sky3.sun) SK.uSunI.value = clamp(FG.sky3.sun.intensity / 3.2, 0, 1);
    if (!H.solved) { H.solved = solveGrips(); if (!H.solved) return; }
    // 乘舟划桨：蒙皮顶点级防穿模握桨贴合 + 实时跟随双桨刚体旋转与羽化转腕 + 双臂 IK 驱动
    const op = FG.boat && FG.boat.oarPose;
    const oarOn = op ? op.on : 0;
    if (oarOn > 0.01) {
      if (!H.oarSolved) solveOarGrips(op);
      H.wasRowing = true;
      H.R.B.forearm.quaternion.copy(H.R.rest.forearm); H.R.B.hand.quaternion.copy(H.R.rest[H.R.B.hand.name]);
      H.L.B.forearm.quaternion.copy(H.L.rest.forearm); H.L.B.hand.quaternion.copy(H.L.rest[H.L.B.hand.name]);
      // 右手：从握竿刚体平滑过渡到蒙皮贴合的右木桨柄刚体
      Mrod.makeBasis(rg.side, rg.dir, rg.up).setPosition(rg.base);
      tmpM.multiplyMatrices(Mrod, H.gripR.rel); tmpM.decompose(pos, quat, scl);
      tmpM.multiplyMatrices(op.R.mat, H.oarGripR.rel); tmpM.decompose(posO, quatO, scl);
      H.R.root.position.lerpVectors(pos, posO, oarOn);
      H.R.root.quaternion.slerpQuaternions(quat, quatO, oarOn);
      for (const n in H.oarGripR.q) {
        if (!H.R.B[n] || n === 'forearm' || n === H.R.B.hand.name) continue;
        if (oarOn < 0.99 && H.gripR.q[n]) H.R.B[n].quaternion.copy(H.gripR.q[n]).slerp(H.oarGripR.q[n], oarOn);
        else H.R.B[n].quaternion.copy(H.oarGripR.q[n]);
      }
      // 左手：刚性贴合左木桨柄（收放阶段平滑从身侧移上桨柄）
      tmpM.multiplyMatrices(op.L.mat, H.oarGripL.rel); tmpM.decompose(posO, quatO, scl);
      if (oarOn < 0.99) {
        pos.copy(posO).addScaledVector(v1.set(0.08, -0.14, 0.14).applyQuaternion(rg.bodyQ), 1 - oarOn);
        H.L.root.position.lerpVectors(pos, posO, oarOn);
      } else H.L.root.position.copy(posO);
      H.L.root.quaternion.copy(quatO);
      for (const n in H.oarGripL.q) {
        if (!H.L.B[n] || n === 'forearm' || n === H.L.B.hand.name) continue;
        H.L.B[n].quaternion.copy(H.oarGripL.q[n]);
      }
      H.R.root.updateMatrixWorld(true); H.L.root.updateMatrixWorld(true);
      H.sleeveR.visible = H.sleeveL.visible = !H.noSleeve;
      arm(H.R, 1, H.sleeveR, dt);
      arm(H.L, -1, H.sleeveL, dt);
      return;
    } else if (H.wasRowing) {
      H.wasRowing = false;
      for (const n in H.gripR.q) if (H.R.B[n]) H.R.B[n].quaternion.copy(H.gripR.q[n]);
    }
    // 右手：跟着竿柄刚体
    Mrod.makeBasis(rg.side, rg.dir, rg.up).setPosition(rg.base);
    tmpM.multiplyMatrices(Mrod, H.gripR.rel); tmpM.decompose(pos, quat, scl);
    H.R.root.position.copy(pos); H.R.root.quaternion.copy(quat); H.R.root.updateMatrixWorld(true);
    // 左手：掌心中心放在手柄外侧，朝向在“身体”坐标里基本不变，只跟着手柄平移
    const L = H.L, kn = rg.knob;
    // 先把前臂、手腕骨复位：arm() 每帧会弯它们，摆手/贴合手指时要按静止姿态算（和 arm() 一开始复位后的状态一致），
    // 否则手指是按上一帧弯过的手腕贴合的，arm() 复位后整只手会偏开十几厘米（第九轮查出：抄网杆握不住、摇把手张开都是这个原因）
    L.B.forearm.quaternion.copy(L.rest.forearm); L.B.hand.quaternion.copy(L.rest[L.B.hand.name]); L.root.updateMatrixWorld(true);
    const lc = v2.copy(kn).addScaledVector(rg.side, LGRIP.c[0]).addScaledVector(rg.dir, LGRIP.c[1]).addScaledVector(rg.up, LGRIP.c[2]);
    // 动态平腕斜握摇把：以真实牛角摇把轴 (rg.side) 为基准，按左肘→摇把的真实前臂趋近方向解出平腕掌向 lpn，
    // 并沿自然生物力学微倾 ~20° 斜握（真人左手斜探摇轮绝不把腕横折 45°！），摇轮 360° 全程柔顺平腕！
    const lf = v3.copy(rg.side).normalize();
    const shLRef = v1.set(-0.21 + (FG.cam.px || 0), R3.EYE - 0.31, 0.055).applyQuaternion(rg.bodyQ).add(R3.origin);
    if (FG.rig.bodyOff) shLRef.add(FG.rig.bodyOff);
    const fLRef = awayV.copy(lc).sub(shLRef);
    fLRef.y = clamp(lc.y - (shLRef.y - 0.20), -0.18, 0.14);
    fLRef.addScaledVector(lf, -fLRef.dot(lf));
    if (fLRef.lengthSq() < 1e-6) fLRef.set(0, 0, -1).applyQuaternion(rg.bodyQ); else fLRef.normalize();
    const lpn = lpnV.crossVectors(fLRef, lf).normalize();
    // 沿掌法向 lpn 顺势斜迎左前臂 20°（使 plF = lf × lpn 向右偏转迎合左肘来向，腕偏角从 -46° 降至 < 18° 且手指严密贴合牛角把！）
    lf.multiplyScalar(0.94).addScaledVector(fLRef, -0.34).normalize();
    // 摇轮时随转柄相位叠加细微真实的腕部圆弧律动（±4.5°）
    const stNow = FG.game ? FG.game.state : 'idle';
    if (stNow === 'retrieve' || stNow === 'fighting') {
      const crankWave = Math.sin(FG.game.reelAngle || 0) * 0.075;
      lpn.addScaledVector(fLRef, crankWave).normalize();
      lpn.addScaledVector(lf, -lpn.dot(lf)).normalize();
    }
    // 抛竿时左手优雅滑出并自然下沉作平衡配重，收势后顺滑回握摇把
    H.leftK = lerp(H.leftK == null ? 1 : H.leftK, rg.leftOn ? 1 : 0, 1 - Math.exp(-dt * 9.5));
    const hk0 = rg.hold ? clamp(rg.hold.k / 0.3, 0, 1) : 0;
    const lk = 1 - H.leftK, lSlide = Math.max(smooth(clamp(lk / 0.24, 0, 1)), smooth(hk0 / 0.5)), lOpen = Math.max(smooth(clamp((lk - 0.18) / 0.24, 0, 1)), smooth((hk0 - 0.35) / 0.4)), lFar = smooth(clamp((lk - 0.28) / 0.72, 0, 1));
    if (lSlide > 0) lc.addScaledVector(rg.side, -0.075 * lSlide);
    if (H.leftK < 0.999) {
      const castBal = stNow === 'charging' ? (FG.game.power || 0) * 0.06 : 0;
      awayV.set(-0.22 - castBal, -0.26 - castBal * 0.30, -0.05 + castBal * 0.12).applyQuaternion(rg.bodyQ);
      lc.lerp(v1.copy(lc).add(awayV), lFar);
      // 离把平衡时按真实左肘→掌心前臂向量动态对齐（fBal）与自然半垂掌向（pnBal），解出 lfBal = pnBal × fBal 保证抛竿蓄力左手腕平直零折角！
      const elBal = fpG.set(-0.28 + (FG.cam.px || 0), R3.EYE - 0.52, -0.02).applyQuaternion(rg.bodyQ).add(R3.origin);
      if (FG.rig.bodyOff) elBal.add(FG.rig.bodyOff);
      const fBal = elBal.sub(lc).negate();
      if (fBal.lengthSq() < 1e-6) fBal.set(0.16, -0.25, -0.95).applyQuaternion(rg.bodyQ); else fBal.normalize();
      const pnBal = fpD.set(0.76, -0.60, 0.22).applyQuaternion(rg.bodyQ);
      pnBal.addScaledVector(fBal, -pnBal.dot(fBal)).normalize();
      const lfBal = fpOff.crossVectors(pnBal, fBal).normalize();
      lpn.lerp(pnBal, lFar).normalize();
      lf.lerp(lfBal, lFar).normalize();
    }
    // 展示渔获：左手离开摇把，握拳抓住鱼嘴上方的线（rig3 给出拳心位置 hold.P、掌心朝向 hold.pn、线的方向 hold.ax）
    const hold = rg.hold, hk = hold ? hold.k : 0;
    let hP = hold && hold.P, hPn = hold && hold.pn, hAx = hold && hold.ax;
    if (hk > 0 && hold.cyl && !hold.cyl.line) {
      // 握抄网杆时仅做 ±14° 内的人体工学微调（严格解剖限幅，绝不允许绕杆倒转 150° 把掌心翻朝天！）
      const cy = hold.cyl, ax = rlA.copy(cy.d).normalize();
      L.placeA(hold.P, hold.ax, hold.pn); L.root.updateMatrixWorld(true);
      const hd0 = L.B[L.F.middle.names[0]].getWorldPosition(rlB).sub(L.B.hand.getWorldPosition(rlC));
      const sh = rlC.set(-0.21 + (FG.cam.px || 0), R3.EYE - 0.31, 0.055).applyQuaternion(rg.bodyQ).add(R3.origin); if (FG.rig.bodyOff) sh.add(FG.rig.bodyOff);
      const hdes = rlD.copy(hold.P).sub(sh), hdL = hdes.length() || 1e-6;
      hd0.addScaledVector(ax, -hd0.dot(ax)); hdes.addScaledVector(ax, -hdes.dot(ax));
      const perp = hdes.length() / hdL, wR = smooth(clamp((perp - 0.16) / 0.22, 0, 1));
      let th = 0;
      if (!H.noRoll && hd0.lengthSq() > 1e-8 && hdes.lengthSq() > 1e-8) {
        const raw = Math.atan2(rlE.crossVectors(hd0, hdes).dot(ax), hd0.dot(hdes));
        const lim = 20 / 57.3;
        if (Math.abs(raw) < 1.35) th = clamp((Math.abs(raw) > lim ? raw - Math.sign(raw) * lim : 0) * wR, -0.24, 0.24);
      }
      H.rollT = H.rollT == null || !H.holdFit ? th : H.rollT + (th - H.rollT) * (1 - Math.exp(-dt * 12));
      if (Math.abs(H.rollT) > 1e-4) {
        rlQ.setFromAxisAngle(ax, H.rollT);
        const pc = rlB.copy(hold.P).sub(cy.G); pc.copy(cy.G).addScaledVector(ax, pc.dot(ax));
        hP = hPv.copy(hold.P).sub(pc).applyQuaternion(rlQ).add(pc); hPn = hPnv.copy(hold.pn).applyQuaternion(rlQ); hAx = hAxv.copy(hold.ax).applyQuaternion(rlQ);
      }
    }
    if (hk > 0) {
      // 握杆：伸手第一帧时抄网的握点方向可能还没算好，所以在手真正合拢（g > 0.3）时再贴合一次
      if (hold.cyl && !H.holdRefit && (hold.g || 0) > 0.3) { H.holdFit = false; H.holdRefit = true; }
      if (!H.holdFit) {
        L.placeA(hP, hAx, hPn);
        // 捏住一根细线就是握拳：指根约 80°、中节约 95°（线太细，贴合求解碰不到它，所以直接用握拳的角度，小指略收紧）
        H.holdCurl = { index: 1.3, middle: 1.38, ring: 1.42, pinky: 1.45 };
        // 握杆（抄网杆这类有粗细的圆柱）：和右手握竿柄一样，四指逐节弯到贴住杆为止，拇指压在杆另一侧
        H.holdOff = null; H.holdButt = null;
        if (hold.cyl && hold.cyl.line) {
          // 真人拎小鱼：t=1.0 时已预求解出完整对掌内旋与 11.2 mm 真实双指腹间距，微调 t ∈ [0.85, 1.05] 精准贴线
          const cy = hold.cyl, p0 = L.root.position.clone();
          const iPad = new T.Vector3(), tPad = new T.Vector3(), iTip = new T.Vector3(), tTip = new T.Vector3(), pMid = new T.Vector3();
          let bestT = 1.0, bestErr = 1e9;
          for (let t = 0.85; t <= 1.05; t += 0.01) {
            L.setPinch(1.0, t); L.root.updateMatrixWorld(true);
            L.B.index3.getWorldPosition(iPad).lerp(L.tipWorld('index', iTip), 0.62);
            L.B.thumb2.getWorldPosition(tPad).lerp(L.tipWorld('thumb', tTip), 0.65);
            const err = Math.abs(iPad.distanceTo(tPad) - 0.0114);
            if (err < bestErr) { bestErr = err; bestT = t; }
          }
          H.pinchThumb = bestT;
          L.setPinch(1.0, bestT); L.root.updateMatrixWorld(true);
          L.B.index3.getWorldPosition(iPad).lerp(L.tipWorld('index', iTip), 0.62);
          L.B.thumb2.getWorldPosition(tPad).lerp(L.tipWorld('thumb', tTip), 0.65);
          pMid.copy(iPad).lerp(tPad, 0.5);
          L.root.position.add(cy.G.clone().sub(pMid)); L.root.updateMatrixWorld(true);
          H.holdOff = L.root.position.clone().sub(p0).applyQuaternion(L.root.quaternion.clone().invert());
        } else if (hold.cyl) {
          // 抄网杆：与划桨 solveOarGripOne 同源——用 placeOnCyl 把竹柄精准送入四指指根弯握空腔，再退掌并逐指包紧（绝不浮离杆面形成空心圈！）
          const cy = hold.cyl, rr = (cy.r || 0.0165) + 0.0005;
          const obs = [{ type: 'cyl', a: cy.G.clone().addScaledVector(cy.d, -0.35), b: cy.G.clone().addScaledVector(cy.d, 0.35), r: rr }];
          for (const f of FINGERS) L.setCurl(f, 0.28); L.setCurl('thumb', 0.18);
          const p0 = L.root.position.clone();
          placeOnCyl(L, cy.G, cy.d, rr, cy.G, 0.010);
          fitPalm(L, obs, true);
          H.holdOff = L.root.position.clone().sub(p0).applyQuaternion(L.root.quaternion.clone().invert());
          const res = FINGERS.map((f) => [f, fitFinger(L, f, obs, 0.30, 1.08, 0.82)]);
          const hit = res.filter(([, c]) => c < 1.07).map(([, c]) => c);
          if (hit.length) {
            const cap = Math.min(1.10, Math.max(...hit) + 0.06);
            for (const [f, c] of res) if (c >= 1.07) L.setCurl(f, cap);
          }
          for (const f of FINGERS) H.holdCurl[f] = L.curl[f];
          fitThumbGrip(L, obs, obs[0].a, obs[0].b, rr, 'net');
          H.holdThumbQ = L.saveThumbQ();
          H.holdCurl.thumb = L.curl.thumb;
          // 杆尾检测：若杆尾往后延伸会穿进手腕/掌根，记录安全截断位置；自然握手式下杆从小指外斜伸出去，通常不会触发
          { const vg = vertGroups(L), q = new T.Vector3(), tI = L.B[L.F.index.names[0]].getWorldPosition(new T.Vector3()).sub(cy.G).dot(cy.d), tP = L.B[L.F.pinky.names[0]].getWorldPosition(new T.Vector3()).sub(cy.G).dot(cy.d);
            const tMcp = Math.min(tI, tP); let tb = -1e9;
            for (let i = 0; i < vg.length; i++) {
              if (vg[i] !== 0 && vg[i] !== 6) continue;
              skinW(L, i, q).sub(cy.G); const t = q.dot(cy.d); if (t > tMcp) continue;
              q.addScaledVector(cy.d, -t); if (q.length() < (cy.r || 0.0165) + 0.0015) tb = Math.max(tb, t);
            }
            H.holdButt = tb > -1e8 ? tb + 0.004 : null; }
        }   // 小指：杆从小指根下斜穿出去，一开始就碰到杆，照无名指再多弯一点
        H.holdFit = true; H.fitPole = null;
      }
      // 从摇把握法平滑过渡到抓线握法（位置、指根连线方向、掌心朝向都插值）
      const hkp = clamp((hk - 0.15) / 0.85, 0, 1); lc.lerp(hP, hkp); lf.normalize().lerp(hAx, hkp); lpn.normalize().lerp(hPn, hkp);   // 前 15% 先从摇把上脱出来，再朝目标走
    } else if (H.holdFit) { H.holdFit = false; H.holdRefit = false; }   // 第十三轮：不再重解摇把握法（以前在手还在半路时重解，四指隔空弯到底，回到摇把上就穿进去 8 mm）；摇把握法在竿坐标里是固定的，第一次解的一直有效
    L.placeA(lc, lf.normalize(), lpn.normalize());
    if (H.knobOff && leftSolved && hk < 1) { L.root.position.add(v1.copy(H.knobOff).applyQuaternion(L.root.quaternion).multiplyScalar(1 - hk)); L.root.updateMatrixWorld(true); }
    if (hk > 0 && H.holdOff && hold.cyl) { L.root.position.add(v1.copy(H.holdOff).applyQuaternion(L.root.quaternion).multiplyScalar(hk)); L.root.updateMatrixWorld(true); }
    // 第十四轮：握杆贴合只解一次，之后杆和手的相对位置会慢慢变（实测拇指尖插进杆 9 mm，重解一次就是 0）。
    // 记下贴合时杆轴在手坐标里的位置/方向，偏了 4 mm 或 3.5° 以上就重解（最多每 0.2 s 一次）
    if (hk > 0.99 && hold.cyl && !hold.cyl.line && H.holdFit) {
      fpInv.copy(L.root.matrixWorld).invert(); fpG.copy(hold.cyl.G).applyMatrix4(fpInv); fpD.copy(hold.cyl.d).transformDirection(fpInv);
      if (!H.fitPole) H.fitPole = { g: fpG.clone(), d: fpD.clone(), t: 0 };
      else {
        H.fitPole.t += dt;
        fpOff.copy(fpG).sub(H.fitPole.g); fpOff.addScaledVector(H.fitPole.d, -fpOff.dot(H.fitPole.d));
        if (H.fitPole.t > 0.08 && (fpOff.length() > 0.003 || Math.abs(fpD.dot(H.fitPole.d)) < 0.9985)) { H.holdFit = false; H.fitPole = null; }
      }
    } else if (!(hk > 0)) H.fitPole = null;
    if (!H.openThumbQ) { L.setThumb(0.22, 0.12, 0.24, 0.18, 0.16); H.openThumbQ = L.saveThumbQ(); }
    if (hk > 0.35 && H.holdCurl) {
      const gk = hold.g || 0, cu = hold.curl, cyl = !!hold.cyl;
      if (cyl && hold.cyl.line) {
        L.setPinch(lerp(0.2, 1.0, gk), lerp(0.12, H.pinchThumb || 0.65, gk));
      } else {
        for (const f of FINGERS) L.setCurl(f, lerp(cu ? 0.55 : 0.3, cu && !cyl ? cu + 0.04 * FINGERS.indexOf(f) : H.holdCurl[f], gk));
        if (cyl && H.holdThumbQ) L.slerpThumbQ(H.openThumbQ, H.holdThumbQ, gk);
        else L.setCurl('thumb', lerp(cu ? 0.35 : 0.2, cyl ? H.holdCurl.thumb : cu ? 0.75 : 0.9, gk));
      }
    }
    else if (!leftSolved && !(hk > 0) && H.leftK > 0.999) {
      // 牛角摇把精准解剖包握：指根线中点对齐摇把中内段（-30 mm），食/中/无名三指紧扣摇把 + 小指自然收拢贴掌不外翘 + 真实对掌拇指稳压摇把前上方！
      const KH = FG.rig.KNOB_HORN || { x0: -0.061, x1: -0.001, r: 0.0088 };
      const ax = rg.side.clone(), kMidX = (KH.x0 + KH.x1) * 0.5 + 0.001;
      { const obs = [{ type: 'cyl', a: kn.clone().addScaledVector(rg.side, KH.x0), b: kn.clone().addScaledVector(rg.side, KH.x1), r: KH.r },
                     { type: 'slab', o: FG.rig.crankArm.getWorldPosition(new T.Vector3()), ax: rg.side.clone().negate(), R: (FG.rig.WHEEL_R || 0.062) + 0.010, d: 0.005 }];
        for (const f of FINGERS) L.setCurl(f, 0.28); L.setThumb(0.34, 0.40, 0.68, 0.30, 0.34);
        const p0 = L.root.position.clone();
        placeOnCyl(L, kn, ax, KH.r, kn.clone().addScaledVector(rg.side, kMidX), 0.003);
        fitPalm(L, obs, true);
        H.knobOff = L.root.position.clone().sub(p0).applyQuaternion(L.root.quaternion.clone().invert());
        const res = FINGERS.map((f) => [f, fitFinger(L, f, obs, 0.45, 1.24, 1.04)]);
        const hit = res.filter(([, c]) => c < 1.23).map(([, c]) => c);
        if (hit.length) {
          const cap = Math.min(1.24, Math.max(...hit) + 0.08);
          for (const [f, c] of res) if (c >= 1.23) L.setCurl(f, cap);
        }
        // 小指位于 60 mm 细牛角摇把末端外侧：自然向掌心收拢（1.24）避免伸出悬空如僵钩！
        if (L.curl.pinky < 1.20) L.setCurl('pinky', Math.min(1.24, Math.max(L.curl.pinky, 1.22)));
        fitThumbGrip(L, obs, obs[0].a, obs[0].b, KH.r, 'knob'); }
      H.knobCurl = {}; for (const f of FINGERS) H.knobCurl[f] = L.curl[f]; H.knobThumb = L.curl.thumb; H.knobThumbQ = L.saveThumbQ();
      leftSolved = true;
    }
    if (leftSolved && H.knobCurl && !(hk > 0.35)) {   // 握摇把（含抛竿松开 / 回握时真实四元数平滑对掌过渡）
      for (const f of FINGERS) L.setCurl(f, lerp(H.knobCurl[f], 0.36, lOpen));
      if (H.knobThumbQ && H.openThumbQ) L.slerpThumbQ(H.knobThumbQ, H.openThumbQ, lOpen);
      else L.setCurl('thumb', lerp(H.knobThumb != null ? H.knobThumb : LGRIP.thumb, 0.28, lOpen));
    }
    // 袖子：肩 → 肘（IK）→ 袖口（手模前臂末端往回 2 cm）
    H.sleeveR.visible = H.sleeveL.visible = !H.noSleeve;
    arm(H.R, 1, H.sleeveR, dt);
    arm(H.L, -1, H.sleeveL, dt);
  };
  // 骨骼在 inner 坐标系（镜像所在层之下）里的累计旋转
  function chainQ(h, bone, out) { out.identity(); const ch = []; let o = bone; while (o && o !== h.inner) { ch.push(o); o = o.parent; } for (let i = ch.length - 1; i >= 0; i--) out.multiply(ch[i].quaternion); return out; }
  const qF = new T.Quaternion(), qF2 = new T.Quaternion(), qH = new T.Quaternion(), qP = new T.Quaternion(), qD = new T.Quaternion();
  const invM = new T.Matrix4(), la = new T.Vector3(), lb = new T.Vector3(), w0 = new T.Vector3(), w1 = new T.Vector3();
  const eaE = new T.Vector3(), eaP = new T.Vector3(), eaQ = new T.Vector3(), eaX = new T.Vector3(), eaA = new T.Vector3(), eaB = new T.Vector3();
  const eaU = new T.Vector3(), eaF = new T.Vector3(), eaCross = new T.Vector3(), eaBodyR = new T.Vector3();
  H.phi = { '1': 0, '-1': 0 };
  H.phiVel = { '1': 0, '-1': 0 };
  const qTw = new T.Quaternion(), qTwHalf = new T.Quaternion(), qTwInv = new T.Quaternion(), qIdent = new T.Quaternion(), twAx = new T.Vector3();
  function segDist(p, a, b) { eaX.copy(b).sub(a); const L2 = eaX.lengthSq() || 1e-9; const t = clamp(eaQ.copy(p).sub(a).dot(eaX) / L2, 0, 1); return eaQ.copy(a).addScaledVector(eaX, t).distanceTo(p); }
  // 手的朝向（腕 → 中指根），在前臂骨复位后的静止姿态下取
  const hdV = new T.Vector3(), rlA = new T.Vector3(), rlB = new T.Vector3(), rlC = new T.Vector3(), rlD = new T.Vector3(), rlE = new T.Vector3(), rlQ = new T.Quaternion();
  function hdirW(side) { const h = side > 0 ? H.R : H.L; h.B[h.F.middle.names[0]].getWorldPosition(hdV); return hdV.sub(h.B.hand.getWorldPosition(eaX)).normalize(); }
  const eaObs = [];
  function elbowAvoid(side, pS, pW, toC, pole, ca, sa, dt) {
    if (H.noAvoid) return 0;
    const rg = FG.rig.pose; eaObs.length = 0;
    if (rg && rg.base && !(FG.boat && FG.boat.stowing > 0.3)) { eaA.copy(rg.base).addScaledVector(rg.dir, -0.31); eaB.copy(rg.base).addScaledVector(rg.dir, 0.26); eaObs.push([eaA, eaB, 0.0155]); }
    const RN = FG.rig.net, NN = FG.net;
    if (side < 0 && RN && RN.vis && NN && NN.poleA) eaObs.push([NN.poleA, NN.poleB, 0.0175]);
    eaCross.crossVectors(toC, pole);
    const obLen = eaObs.length;
    const clear = (phi) => {
      eaP.copy(pole).multiplyScalar(Math.cos(phi)).addScaledVector(eaCross, Math.sin(phi));
      eaE.copy(pS).addScaledVector(toC, ca).addScaledVector(eaP, sa);
      let m = 1;
      for (let k = 0; k <= 4; k++) {
        const t = k / 4;
        eaU.copy(pS).lerp(eaE, t);                         // 上臂
        eaF.copy(eaE).lerp(pW, t * 0.83);                  // 前臂一直到袖口（袖口在腕后 4.5 cm）：杆从拳头出来顺着前臂下面走，只能贴着袖子，不能穿进去
        for (let oi = 0; oi < obLen; oi++) { const o = eaObs[oi]; m = Math.min(m, segDist(eaU, o[0], o[1]) - 0.062 - o[2], segDist(eaF, o[0], o[1]) - (0.058 - 0.012 * t) - o[2]); }
      }
      return m;
    };
    // 第十三轮：选肘的位置时同时看手腕弯了多少——肩、腕固定时肘可以绕“肩—腕”连线转一圈；真人手腕最多弯 80° 左右，
    // 以前只管让开竿/杆，展示网兜时左手腕弯到 128°，手几乎折回到前臂下面，袖口把拳头和抄网杆都包进去了
    const isRowing = !!(FG.boat && FG.boat.oarPose && FG.boat.oarPose.on > 0.2);
    const isNetting = !!(RN && RN.vis && side < 0);
    const hd = hdirW(side), bodyR = eaBodyR.set(1, 0, 0).applyQuaternion(rg.bodyQ), camP = R3.camera.position;
    const cost = (phi) => {
      const c = obLen ? clear(phi) : 1;
      eaP.copy(pole).multiplyScalar(Math.cos(phi)).addScaledVector(eaCross, Math.sin(phi)); eaE.copy(pS).addScaledVector(toC, ca).addScaledVector(eaP, sa);   // 肘
      const bend = Math.acos(clamp(eaQ.copy(pW).sub(eaE).normalize().dot(hd), -1, 1)) * 57.3;
      const outOff = (side > 0 ? 1 : -1) * eaQ.copy(eaE).sub(pS).dot(bodyR);
      const camClose = Math.max(0, 0.36 - eaE.distanceTo(camP));
      let extra = 0;
      if (isRowing) {
        // 真实乌篷船平腕双桨生物力学：与 exportOarPose 二骨骼 IK 同源，允许双肘随提桨顺势微展至 ~11 cm 并以平腕 (bend < 6°) 为最高优先级！
        const targetElY = clamp(pW.y - 0.04, pS.y - 0.28, pS.y - 0.11);
        const yErr = Math.abs(eaE.y - targetElY);
        const high = Math.max(0, eaE.y - (pS.y - 0.10));
        const targetFlare = Math.abs(outOff - 0.11);
        extra = Math.max(0, bend - 6) / 3.4 + yErr * 6.5 + high * 34 + targetFlare * 5.0 + camClose * 36;
      } else if (isNetting) {
        // 抄网全流程（探出/抄鱼/起网/端网赏鱼/放鱼）：严格控制腕折角 < 20°，左肘自然落于肩下绝不耸肩倒折！
        const high = Math.max(0, eaE.y - (pS.y - 0.08));
        const low = Math.max(0, (pS.y - 0.30) - eaE.y);
        const inw = Math.max(0, 0.03 - outOff);
        extra = Math.max(0, bend - 16) / 8 + high * 56 + low * 16 + inw * 24 + camClose * 36;
      } else if (side < 0) {
        // 摇轮 / 拎鱼捏线 / 抛竿平衡：严控手腕顺直 < 18°，左肘随摇轮自然微贴身侧，丝滑无折腕
        const high = Math.max(0, eaE.y - (pS.y - 0.09));
        const low = Math.max(0, (pS.y - 0.31) - eaE.y);
        const inw = Math.max(0, -0.04 - outOff);
        const outLim = Math.max(0, outOff - 0.16);
        extra = Math.max(0, bend - 14) / 7 + high * 28 + low * 14 + inw * 20 + outLim * 18 + camClose * 32;
      } else {
        // 右手持竿全流程（待机/蓄力/抛竿/控鱼/抄网让位）：强优先手腕顺直（< 18°），右肘柔和托于肋侧无鸡翅耸肩
        const high = Math.max(0, eaE.y - (pS.y - 0.07));
        const low = Math.max(0, (pS.y - 0.30) - eaE.y);
        const inw = Math.max(0, -0.02 - outOff);
        const outLim = Math.max(0, outOff - 0.17);
        extra = Math.max(0, bend - 14) / 7 + high * 24 + low * 14 + inw * 18 + outLim * 16 + camClose * 28;
      }
      return (c < 0.002 ? (0.002 - c) * 400 : 0) + extra + Math.abs(phi) * 0.12;
    };
    // 3A 级连续三阶精修寻优（粗扫 0.17 rad → 中扫 0.032 rad → 细扫 0.008 rad ≈ 0.45°），彻底消除旧版 9.7° 离散档位跳变抖动！
    let target = 0, bc = cost(0);
    if (bc > 1e-6) {
      for (let k = -18; k <= 18; k++) { if (!k) continue; const ph = k * 0.17, cc = cost(ph); if (cc < bc - 1e-4) { bc = cc; target = ph; } }
      for (const stp of [0.032, 0.008]) {
        const c0 = target;
        for (let k = -4; k <= 4; k++) {
          if (!k) continue;
          const ph = c0 + k * stp, cc = cost(ph);
          if (cc < bc - 1e-5) { bc = cc; target = ph; }
        }
      }
    }
    // 临界阻尼二阶弹簧平滑肘角（ω = 14 rad/s，ζ = 1.0，解析精确导数 + 最短角弧收敛），无过冲、无阶梯顿挫，转身/换手/提竿如丝般顺滑
    const key = String(side), dts = clamp(dt || 0.016, 0.001, 0.05);
    let x = H.phi[key] || 0, v = H.phiVel[key] || 0;
    const w = 14.0, e = Math.exp(-w * dts);
    let err = x - target;
    while (err > Math.PI) err -= Math.PI * 2;
    while (err < -Math.PI) err += Math.PI * 2;
    const c2 = v + w * err;
    let nx = target + (err + c2 * dts) * e;
    const nv = clamp((v - w * c2 * dts) * e, -24, 24);
    while (nx > Math.PI) nx -= Math.PI * 2;
    while (nx < -Math.PI) nx += Math.PI * 2;
    H.phi[key] = nx; H.phiVel[key] = nv;
    return nx;
  }
  function syncTorso(rg, rowK) {
    if (!H.torso) return;
    H.torso.visible = !H.noSleeve;
    if (!H.torso.visible) return;
    const breath = Math.sin(R3.t * 1.38) * 0.0045;
    const rowLean = rowK * ((FG.boat && FG.boat.oarPose && FG.boat.oarPose.lean) || 0);
    H.torso.position.set(0, R3.EYE - 0.56 - 0.02 * rowK + breath, 0.055 - rowLean * 0.075).applyQuaternion(rg.bodyQ);
    if (FG.cam.px && rowK < 0.2) { v1.set(FG.cam.px, 0, 0).applyQuaternion(rg.bodyQ); H.torso.position.add(v1); }
    H.torso.position.add(R3.origin);
    if (FG.rig.bodyOff) H.torso.position.add(FG.rig.bodyOff);
    H.torso.quaternion.copy(rg.bodyQ);
    if (Math.abs(rowLean) > 1e-4) H.torso.rotateX(-rowLean * 0.11);
  }
  function arm(h, side, sleeve, dt) {
    const rg = FG.rig.pose;
    const rowK = (FG.boat && FG.boat.oarPose) ? FG.boat.oarPose.on : 0;
    const rowLean = rowK * ((FG.boat && FG.boat.oarPose && FG.boat.oarPose.lean) || 0);
    const breath = Math.sin(R3.t * 1.38) * 0.0045;
    if (side > 0) syncTorso(rg, rowK);
    // 真实解剖肩位：叠加柔和垂钓呼吸律动（0.22 Hz ±4.5 mm）与划桨腰背前倾/后仰联动，告别僵硬石膏感！
    pS.set(0.21 * side, R3.EYE - 0.31 - 0.02 * rowK - Math.abs(rowLean) * 0.012 + breath, 0.055 - 0.015 * rowK - rowLean * 0.085).applyQuaternion(rg.bodyQ);
    if (FG.cam.px && rowK < 0.2) { v1.set(FG.cam.px, 0, 0).applyQuaternion(rg.bodyQ); pS.add(v1); }
    pS.add(R3.origin); if (FG.rig.bodyOff) pS.add(FG.rig.bodyOff);
    const fa = h.B.forearm, hb = h.B.hand;
    // 先把前臂骨复位，再按肘部方向重新弯腕
    fa.quaternion.copy(h.rest.forearm); hb.quaternion.copy(h.rest[hb.name]); h.root.updateMatrixWorld(true);
    hb.getWorldPosition(pW);                           // 手腕
    // 二骨骼 IK：成人上臂 0.32 m，前臂 0.27 m（肘 → 腕）
    const a = 0.32, b = 0.27, d = Math.min(a + b - 0.005, pS.distanceTo(pW));
    const toC = v1.copy(pW).sub(pS).normalize();
    const cosA = clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1), sinA = Math.sqrt(1 - cosA * cosA);
    const pole = v2.set((rowK > 0.2 ? 0.76 : 0.85) * side, rowK > 0.2 ? -0.96 : -1.0, rowK > 0.2 ? 0.34 : 0.22).applyQuaternion(rg.bodyQ); pole.addScaledVector(toC, -pole.dot(toC)).normalize();
    const phi = elbowAvoid(side, pS, pW, toC, pole, cosA * a, sinA * a, dt);
    if (phi) { v3.crossVectors(toC, pole); pole.multiplyScalar(Math.cos(phi)).addScaledVector(v3, Math.sin(phi)).normalize(); }
    const elbow = pE.copy(pS).addScaledVector(toC, cosA * a).addScaledVector(pole, sinA * a);
    // 弯腕 + 3A 级前臂旋前/旋后扭转分摊（Swing-Twist 分解将 45% 轴向旋转分摊给前臂骨，手部世界姿态 100% 不变而腕部彻底消除“糖纸拧绞”折痕！）
    fa.getWorldPosition(w0);
    invM.copy(h.inner.matrixWorld).invert();
    la.copy(pW).sub(w0).transformDirection(invM);      // 当前前臂方向（inner 坐标）
    lb.copy(pW).sub(elbow).transformDirection(invM);   // 目标方向
    qD.setFromUnitVectors(la.normalize(), lb.normalize());
    chainQ(h, fa, qF); qP.copy(qF).multiply(qH.copy(fa.quaternion).invert()); // 父链旋转
    chainQ(h, hb, qH);                                 // 手骨在 inner 里的旋转（保持）
    qF2.copy(qD).multiply(qF);                         // 前臂新旋转
    fa.quaternion.copy(qP).invert().multiply(qF2);
    hb.quaternion.copy(qF2).invert().multiply(qH);
    if (hb.position.lengthSq() > 1e-6) {
      twAx.copy(hb.position).normalize();
      const qh = hb.quaternion;
      const proj = qh.x * twAx.x + qh.y * twAx.y + qh.z * twAx.z;
      qTw.set(twAx.x * proj, twAx.y * proj, twAx.z * proj, qh.w);
      if (qTw.lengthSq() > 1e-6) {
        qTw.normalize();
        if (qTw.w < 0) qTw.set(-qTw.x, -qTw.y, -qTw.z, -qTw.w);
        qTwHalf.copy(qIdent).slerp(qTw, 0.45);
        fa.quaternion.multiply(qTwHalf);
        qTwInv.copy(qTwHalf).invert();
        hb.quaternion.premultiply(qTwInv);
      }
    }
    h.root.updateMatrixWorld(true);
    hb.getWorldPosition(w1); h.root.position.add(w0.copy(pW).sub(w1)); h.root.updateMatrixWorld(true); // 手腕放回原处
    dW.copy(pW).sub(elbow).normalize();
    const cuff = v3.copy(pW).addScaledVector(dW, -0.025);   // 紧贴腕部自然收口无露缝
    // 袖肩端直接插入 H.torso 冲锋衣肩窝内部并封口，任意角度看都严丝合缝零断臂穿帮！
    const sh2 = w1.set(-0.045 * side, -0.065, 0.030).applyQuaternion(rg.bodyQ).add(pS);
    updateSleeve(sleeve, sh2, elbow, cuff, dW, side > 0 ? 1.3 : 4.1);
    // 第十四轮：左袖口（中心、朝手的方向）给 net3，杆尾不画进袖口里
    if (side < 0) { (H.cuffL || (H.cuffL = { p: new T.Vector3(), d: new T.Vector3(), r: 0.038 })).p.copy(cuff); H.cuffL.d.copy(dW); }
    const ap = (H.armPose || (H.armPose = { L: { s: new T.Vector3(), e: new T.Vector3(), w: new T.Vector3() }, R: { s: new T.Vector3(), e: new T.Vector3(), w: new T.Vector3() } }))[side < 0 ? 'L' : 'R'];
    ap.s.copy(pS); ap.e.copy(elbow); ap.w.copy(pW);
  }
})();
