// 栈桥：Poly Haven 照片扫描木栈桥（CC0）。玩家站在湖端，栈桥从脚下向身后的岸边延伸。
// 下雨变湿（变暗、反光），积雪落在朝上的木板上。
(function () {
  const T = THREE, FG = window.FG, R3 = FG.r3, env = FG.env, clamp = FG.clamp;
  const P = (FG.pier = {});
  // ---------- 栈桥实体高度表（第十三轮，防穿模）：按 1.5 cm 格子记录每一列木头的最高点和最低点 ----------
  // 木板并不是一个平面（高低差约 1–3 cm），以前鱼、网兜、网圈都按固定的 DECK 高度挡，凸起的木板会穿进鱼身、网兜里。
  // P.top(x, z) 这一列木头的顶面高度（没有木头返回 -Infinity）；P.solid(x, y, z) 这个点是否在木头里面；P.pushOut(v, r) 把一个半径 r 的点推到木头外面（往上）
  const SG = 0.015, SX0 = -1.8, SX1 = 1.8, SZ0 = -6.8, SZ1 = 1.4, SNX = Math.ceil((SX1 - SX0) / SG), SNZ = Math.ceil((SZ1 - SZ0) / SG);
  const sHi = new Float32Array(SNX * SNZ).fill(-Infinity), sLo = new Float32Array(SNX * SNZ).fill(Infinity);
  function buildSolid(o) {
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    const mark = (i, j, y) => { if (i < 0 || j < 0 || i >= SNX || j >= SNZ) return; const k = j * SNX + i; if (y > sHi[k]) sHi[k] = y; if (y < sLo[k]) sLo[k] = y; };
    o.traverse((m) => {
      if (!m.isMesh) return;
      const g = m.geometry, pa = g.attributes.position, ix = g.index ? g.index.array : null, n = ix ? ix.length : pa.count;
      for (let t = 0; t < n; t += 3) {
        a.fromBufferAttribute(pa, ix ? ix[t] : t).applyMatrix4(m.matrixWorld); b.fromBufferAttribute(pa, ix ? ix[t + 1] : t + 1).applyMatrix4(m.matrixWorld); c.fromBufferAttribute(pa, ix ? ix[t + 2] : t + 2).applyMatrix4(m.matrixWorld);
        if (Math.max(a.z, b.z, c.z) < SZ0 || Math.min(a.z, b.z, c.z) > 0.4) continue;
        // 三个顶点、三条边上的点（竖直的面在俯视图里是一条线，只能这样记）
        for (const [p, q] of [[a, b], [b, c], [c, a]]) { const ns = Math.max(1, Math.ceil(Math.hypot(q.x - p.x, q.z - p.z) / (SG * 0.5))); for (let k = 0; k <= ns; k++) { const s = k / ns; mark(Math.floor((p.x + (q.x - p.x) * s - SX0) / SG), Math.floor((p.z + (q.z - p.z) * s - SZ0) / SG), p.y + (q.y - p.y) * s); } }   // 每隔半个格子取一点（斜着的木桩在俯视图里是长条，取点太稀会漏格子）
        // 面内：格子中心落在三角形俯视投影里的，按平面插值高度
        const d = (b.x - a.x) * (c.z - a.z) - (c.x - a.x) * (b.z - a.z); if (Math.abs(d) < 1e-9) continue;
        const i0 = Math.floor((Math.min(a.x, b.x, c.x) - SX0) / SG), i1 = Math.floor((Math.max(a.x, b.x, c.x) - SX0) / SG);
        const j0 = Math.floor((Math.min(a.z, b.z, c.z) - SZ0) / SG), j1 = Math.floor((Math.max(a.z, b.z, c.z) - SZ0) / SG);
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
          const x = SX0 + (i + 0.5) * SG, z = SZ0 + (j + 0.5) * SG;
          const u = ((x - a.x) * (c.z - a.z) - (c.x - a.x) * (z - a.z)) / d, v = ((b.x - a.x) * (z - a.z) - (x - a.x) * (b.z - a.z)) / d;
          if (u < 0 || v < 0 || u + v > 1) continue;
          mark(i, j, a.y + (b.y - a.y) * u + (c.y - a.y) * v);
        }
      }
    });
    P.solidReady = true;
  }
  const cellK = (x, z) => { const i = Math.floor((x - SX0) / SG), j = Math.floor((z - SZ0) / SG); return i < 0 || j < 0 || i >= SNX || j >= SNZ ? -1 : j * SNX + i; };
  P.top = (x, z) => { const k = cellK(x, z); return k < 0 ? -Infinity : sHi[k]; };
  // 半径 r 范围内（3×3 格子以上取最大）最高的木头顶面：给有粗细的东西用
  P.topR = (x, z, r) => { let h = -Infinity; const n = Math.ceil((r || 0) / SG); for (let dj = -n; dj <= n; dj++) for (let di = -n; di <= n; di++) { const k = cellK(x + di * SG, z + dj * SG); if (k >= 0 && sHi[k] > h) h = sHi[k]; } return h; };
  P.solid = (x, y, z) => { const k = cellK(x, z); return k >= 0 && y < sHi[k] && y > sLo[k]; };
  P.init = function () {
    P.u = { uWet: { value: 0 }, uSnow: { value: 0 } };
    P.ready = R3.loadGLB('pier').then((g) => {
      const o = (P.obj = g.scene);
      // 找木板顶面高度（不算岸边那个高高的门架）
      o.updateMatrixWorld(true);
      // 岸端有一段上坡的引桥，所以按湖端那块木板来定桥面高度
      let box = null;
      o.traverse((m) => { if (m.isMesh && /plank/i.test(m.material.name)) { const b = new T.Box3().setFromObject(m); if (!box || b.min.z < box.min.z) box = b; } });
      // 模型湖端最后一节是塌进水里的斜坡，所以"桥面尽头"要按顶面还在桥面高度的木板顶点来找（z 最小的那个）
      let endZ = Infinity; const v = new T.Vector3();
      o.traverse((m) => {
        if (!m.isMesh || !/plank/i.test(m.material.name)) return;
        const pa = m.geometry.attributes.position;
        for (let i = 0; i < pa.count; i++) { v.fromBufferAttribute(pa, i).applyMatrix4(m.matrixWorld); if (v.y > box.max.y - 0.06 && v.z < endZ) endZ = v.z; }
      });
      // 平整桥面的尽头放在玩家前方 3.4 m（低头能看到脚下前方一段桥面），木板面放到 DECK 高度，左右居中
      o.position.set(-(box.min.x + box.max.x) / 2 - 0.15, R3.DECK - box.max.y, -endZ - 3.4);
      P.endZ = -3.4;
      // 去掉湖端塌进水里的那段斜坡木板（第八轮）：鱼就停在那片水面上，搏鱼、抄网、提鱼都会穿过它；只留下立在水里的旧桩子
      o.updateMatrixWorld(true);
      o.traverse((m) => {
        if (!m.isMesh) return;
        const plank = /plank/i.test(m.material.name), g0 = m.geometry, pa = g0.attributes.position, w = new T.Vector3(), keep = [], post = [], small = [];
        const ix = g0.index ? g0.index.array : null, nTri = (ix ? ix.length : pa.count) / 3;
        const W = new Float32Array(pa.count * 3); for (let i = 0; i < pa.count; i++) { w.fromBufferAttribute(pa, i).applyMatrix4(m.matrixWorld); W[i * 3] = w.x; W[i * 3 + 1] = w.y; W[i * 3 + 2] = w.z; }
        const ext = (a0, a1, a2, k) => Math.max(W[a0 * 3 + k], W[a1 * 3 + k], W[a2 * 3 + k]) - Math.min(W[a0 * 3 + k], W[a1 * 3 + k], W[a2 * 3 + k]);
        for (let t = 0; t < nTri; t++) {
          const a0 = ix ? ix[t * 3] : t * 3, a1 = ix ? ix[t * 3 + 1] : t * 3 + 1, a2 = ix ? ix[t * 3 + 2] : t * 3 + 2;
          const zmin = Math.min(W[a0 * 3 + 2], W[a1 * 3 + 2], W[a2 * 3 + 2]);
          if (zmin > P.endZ - 0.07) { keep.push(a0, a1, a2); continue; }
          if (plank) continue;                                                    // 斜坡木板全部去掉
          // 木桩/横梁：竖着的桩子保留；顺着斜坡伸进水里的长梁去掉（小的端面留着，看不出来）
          const ex = ext(a0, a1, a2, 0), ey = ext(a0, a1, a2, 1), ez = ext(a0, a1, a2, 2);
          if (ey > 0.2 && ez < 0.2 && ex < 0.25) { keep.push(a0, a1, a2); post.push(a0, a1, a2); }
          else if (ex < 0.2 && ey < 0.2 && ez < 0.2) small.push(a0, a1, a2);
        }
        // 小三角形（端面）只留贴着桩子的（桩顶/桩底）；长梁去掉后它的端面会孤零零浮在水面上，看着像两个黑圆片（第十三轮）
        for (let t = 0; t < small.length; t += 3) {
          let cx = 0, cy = 0, cz = 0; for (let j = 0; j < 3; j++) { cx += W[small[t + j] * 3] / 3; cy += W[small[t + j] * 3 + 1] / 3; cz += W[small[t + j] * 3 + 2] / 3; }
          let near = false;
          for (let q = 0; q < post.length && !near; q++) { const b = post[q] * 3; near = (W[b] - cx) ** 2 + (W[b + 1] - cy) ** 2 + (W[b + 2] - cz) ** 2 < 0.0225; }
          if (near) keep.push(small[t], small[t + 1], small[t + 2]);
        }
        g0.setIndex(keep);
      });
      buildSolid(o);
      o.traverse((m) => {
        if (!m.isMesh) return;
        m.castShadow = true; m.receiveShadow = true;
        const mt = m.material; mt.envMapIntensity = 0.6;
        mt.onBeforeCompile = (sh) => {
          Object.assign(sh.uniforms, P.u);
          sh.vertexShader = 'varying vec3 vWn2; varying vec3 vWp2;\n' + sh.vertexShader.replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n vWn2 = normalize(mat3(modelMatrix) * objectNormal); vWp2 = (modelMatrix * vec4(transformed, 1.)).xyz;');
          sh.fragmentShader = 'uniform float uWet, uSnow; varying vec3 vWn2; varying vec3 vWp2;\n' + sh.fragmentShader
            .replace('#include <map_fragment>', `#include <map_fragment>
              // 水线以上 0–36 cm 常年吃水润湿变暗 + 贴水处淡淡青苔痕迹，让木桩与湖水自然咬合
              float wLine = smoothstep(0.36, -0.02, vWp2.y);
              float moss = smoothstep(0.24, 0.02, vWp2.y) * smoothstep(-0.18, 0.04, vWp2.y);
              float effW = max(uWet, wLine * 0.88);
              float snowP = uSnow * smoothstep(0.6, 0.9, vWn2.y) * (1. - wLine);
              diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.68, 0.84, 0.58), moss * 0.42);
              diffuseColor.rgb *= 1. - 0.46 * effW;
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9, 0.92, 0.96), snowP);`)
            .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = mix(roughnessFactor, 0.22, effW * 0.82 * (1. - snowP));');
        };
      });
      R3.scene.add(o);
      // 灯笼：湖端右侧一根木杆挑着一盏油灯，天黑后点亮，是真的暖色点光源（照亮栈桥、手和近处水面）
      const hw = (box.max.x - box.min.x) / 2, lx = hw - 0.3, lz = P.endZ + 0.25;
      const lan = (P.lantern = new T.Group()); lan.position.set(lx, R3.DECK, lz); R3.scene.add(lan);
      const wood = new T.MeshStandardMaterial({ color: 0x4a3626, roughness: 0.85 }), iron = new T.MeshStandardMaterial({ color: 0x1c1c1e, roughness: 0.5, metalness: 0.7 });
      const add = (geo, mat, x, y, z) => { const m = new T.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; lan.add(m); return m; };
      add(new T.BoxGeometry(0.07, 1.5, 0.07), wood, 0, 0.75, 0);
      add(new T.BoxGeometry(0.04, 0.04, 0.32), wood, 0, 1.47, -0.14);
      add(new T.CylinderGeometry(0.003, 0.003, 0.12, 6), iron, 0, 1.39, -0.28);
      add(new T.CylinderGeometry(0.06, 0.075, 0.03, 12), iron, 0, 1.335, -0.28);
      add(new T.CylinderGeometry(0.07, 0.06, 0.025, 12), iron, 0, 1.14, -0.28);
      P.glassMat = new T.MeshStandardMaterial({ color: 0xffe2b0, emissive: 0xffa040, emissiveIntensity: 0, transparent: true, opacity: 0.55, roughness: 0.1 });
      add(new T.CylinderGeometry(0.055, 0.055, 0.17, 12, 1, true), P.glassMat, 0, 1.235, -0.28).castShadow = false;
      P.flameMat = new T.MeshBasicMaterial({ color: 0xffc070 });
      P.flame = add(new T.SphereGeometry(0.016, 8, 6).scale(1, 1.8, 1), P.flameMat, 0, 1.2, -0.28); P.flame.castShadow = false;
      const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.35)'); gr.addColorStop(0.6, 'rgba(255,255,255,0.08)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = gr; x.fillRect(0, 0, 64, 64); const ht = new T.CanvasTexture(c); ht.colorSpace = T.SRGBColorSpace;
      P.halo = new T.Sprite(new T.SpriteMaterial({ map: ht, color: 0xffb060, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false, fog: false }));
      P.halo.position.set(0, 1.23, -0.28); P.halo.scale.setScalar(0.9); lan.add(P.halo);
      // 挂在 R3.scene 根下并恒保持 visible=true（不随 P.lantern 远距隐藏），避免改变 NUM_POINT_LIGHTS 导致跨区着色器重编译卡顿
      P.light = new T.PointLight(0xffa050, 0, 20, 2); P.light.position.set(lx, R3.DECK + 1.23, lz - 0.28); R3.scene.add(P.light);
    });
  };
  P.update = function () {
    if (!P.u) return; P.u.uWet.value = env.wet; P.u.uSnow.value = env.snowCover * 0.9;
    // 划舟远离老栈桥 > 220 m 时自动隐藏 7.4 万面高精度栈桥，显著提升全湖航行帧率
    const dist = Math.hypot(R3.origin.x, R3.origin.z);
    const vis = dist < 220;
    if (P.obj) P.obj.visible = vis;
    if (P.lantern) P.lantern.visible = vis;
    if (!P.light) return;
    if (!vis) { P.light.intensity = 0; return; }
    // 天黑（含雷雨、浓雾的白天）点灯；火苗轻微闪烁（保持 P.light.visible 恒为 true，仅改 intensity）
    const lit = clamp((env.sky.night - 0.2) * 2.5 + (env.p.storm + env.p.fog) * 0.4, 0, 1), fl = 1 + 0.08 * Math.sin(env.t * 23) + 0.05 * Math.sin(env.t * 37.3);
    P.light.intensity = lit > 0.01 ? 45 * lit * fl : 0;
    P.glassMat.emissiveIntensity = 2.2 * lit * fl; P.flame.visible = lit > 0.05; P.flame.scale.y = fl;
    P.halo.material.opacity = 0.8 * lit * fl; P.halo.visible = lit > 0.01;
  };
})();
