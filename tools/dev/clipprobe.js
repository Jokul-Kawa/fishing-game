// 穿模检测（第十三轮）：在游戏里每隔几帧测一次“谁穿进了谁”，记录每一对物体的最大穿入深度（米）和发生时的状态。
// 用法（截图计划里）：先插入本脚本，再 CLIP.start(每几帧测一次)；流程跑完后 CLIP.report() 返回 JSON 字符串。
// 方法：A 取顶点（手是蒙皮后的真实顶点；鱼按着色器里的摆尾/弯曲在 CPU 上重算；网衣按三角形细分取点），
//       B 是封闭网格（逐个子网格做射线奇偶判断，深度 = 6 个方向第一次碰到表面的最短距离）或解析形状（竿轴圆柱、网圈圆环、桥面盒子、袖管）。
(function () {
  const T = THREE, FG = window.FG, R3 = FG.r3;
  const C = (window.CLIP = { rec: {}, n: 0, every: 4, on: false, worst: [], marks: {} });
  const v = new T.Vector3(), w = new T.Vector3(), q = new T.Vector3();

  // ---------- 取顶点 ----------
  function fishVerts(mesh, stride) {
    const g = mesh.geometry, pa = g.attributes.position, u = mesh.material.userData.u, out = [];
    mesh.updateMatrixWorld(true);
    for (let i = 0; i < pa.count; i += stride) {
      v.fromBufferAttribute(pa, i);
      if (u) {
        const xn = Math.min(1.2, Math.max(0, (v.x - u.uHead.value) / u.uLen.value));
        const wave = Math.sin(xn * 5.2 - u.uPhase.value) * u.uWag.value * xn * xn + u.uBend.value * xn * xn;
        v.z += wave * u.uLen.value; v.x -= Math.abs(wave) * u.uLen.value * 0.25 * xn;
      }
      out.push(v.clone().applyMatrix4(mesh.matrixWorld));
    }
    return out;
  }
  function skinVerts(sm, stride) {
    const out = [], pa = sm.geometry.attributes.position;
    for (let i = 0; i < pa.count; i += stride) { sm.getVertexPosition(i, v); out.push(v.clone().applyMatrix4(sm.matrixWorld)); }
    return out;
  }
  function plainVerts(m, stride) {
    const out = [], pa = m.geometry.attributes.position; m.updateMatrixWorld(true);
    for (let i = 0; i < pa.count; i += stride) out.push(v.fromBufferAttribute(pa, i).applyMatrix4(m.matrixWorld).clone());
    return out;
  }
  // 网衣：每个三角形取 3 顶点 + 重心 + 3 边中点（网线是连续的面，三角形中间穿过鱼身也算穿模）
  function clothPts(mesh) {
    const g = mesh.geometry, P = g.attributes.position.array, I = g.index.array, out = [];
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
      for (const [x, y, z] of [[1, 0, 0], [0.5, 0.5, 0], [0.5, 0, 0.5], [0, 0.5, 0.5], [1 / 3, 1 / 3, 1 / 3]])
        out.push(new T.Vector3(P[a] * x + P[b] * y + P[c] * z, P[a + 1] * x + P[b + 1] * y + P[c + 1] * z, P[a + 2] * x + P[b + 2] * y + P[c + 2] * z));
    }
    return out;
  }

  // ---------- 封闭网格（世界坐标三角形，按 xz 网格分桶加速）----------
  const CELL = 0.03;
  function triSoup(meshes, vertFn) {
    const list = [];
    for (const m of meshes) {
      const g = m.geometry; if (!g || !g.attributes.position) continue;
      const W = vertFn ? vertFn(m) : plainVerts(m, 1), I = g.index ? g.index.array : null, n = I ? I.length : W.length;
      const tri = new Float32Array(n * 3); const bb = new T.Box3();
      for (let k = 0; k < n; k++) { const p = W[I ? I[k] : k]; tri[k * 3] = p.x; tri[k * 3 + 1] = p.y; tri[k * 3 + 2] = p.z; bb.expandByPoint(p); }
      const grid = new Map();
      for (let k = 0; k < tri.length; k += 9) {
        const x0 = Math.floor(Math.min(tri[k], tri[k + 3], tri[k + 6]) / CELL), x1 = Math.floor(Math.max(tri[k], tri[k + 3], tri[k + 6]) / CELL);
        const z0 = Math.floor(Math.min(tri[k + 2], tri[k + 5], tri[k + 8]) / CELL), z1 = Math.floor(Math.max(tri[k + 2], tri[k + 5], tri[k + 8]) / CELL);
        for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) { const key = x * 100003 + z; let c = grid.get(key); if (!c) grid.set(key, (c = [])); c.push(k); }
      }
      bb.expandByScalar(1e-4);
      list.push({ tri, bb, grid, name: m.name });
    }
    return list;
  }
  const e1 = new T.Vector3(), e2 = new T.Vector3(), pv = new T.Vector3(), tv = new T.Vector3(), qv = new T.Vector3();
  const UP = new T.Vector3(0.0003, 1, 0.0002).normalize(), DN = new T.Vector3(-0.0002, -1, 0.0003).normalize();
  function rayCount(o, d, tri, ks) {
    let cnt = 0;
    for (const k of ks) {
      e1.set(tri[k + 3] - tri[k], tri[k + 4] - tri[k + 1], tri[k + 5] - tri[k + 2]);
      e2.set(tri[k + 6] - tri[k], tri[k + 7] - tri[k + 1], tri[k + 8] - tri[k + 2]);
      pv.crossVectors(d, e2); const det = e1.dot(pv); if (Math.abs(det) < 1e-14) continue;
      const inv = 1 / det; tv.set(o.x - tri[k], o.y - tri[k + 1], o.z - tri[k + 2]);
      const uu = tv.dot(pv) * inv; if (uu < 0 || uu > 1) continue;
      qv.crossVectors(tv, e1); const vv = d.dot(qv) * inv; if (vv < 0 || uu + vv > 1) continue;
      if (e2.dot(qv) * inv > 1e-7) cnt++;
    }
    return cnt;
  }
  const TA = new T.Triangle(), cp_ = new T.Vector3();
  function nearDist(p, s) {   // 到附近三角形的最短距离（搜 5×5 个格子，最多约 6 cm）
    const cx = Math.floor(p.x / CELL), cz = Math.floor(p.z / CELL); let best = 0.06; const seen = new Set();
    for (let x = cx - 2; x <= cx + 2; x++) for (let z = cz - 2; z <= cz + 2; z++) {
      const c = s.grid.get(x * 100003 + z); if (!c) continue;
      for (const k of c) { if (seen.has(k)) continue; seen.add(k); const t = s.tri;
        TA.a.set(t[k], t[k + 1], t[k + 2]); TA.b.set(t[k + 3], t[k + 4], t[k + 5]); TA.c.set(t[k + 6], t[k + 7], t[k + 8]);
        TA.closestPointToPoint(p, cp_); const d = cp_.distanceTo(p); if (d < best) best = d; }
    }
    return best;
  }
  // 点在不在某个封闭子网格里（竖直向上、向下两条射线都是奇数次穿过）；在里面就返回穿入深度
  function depthIn(p, soup) {
    let best = 0;
    for (const s of soup) {
      if (!s.bb.containsPoint(p)) continue;
      const ks = s.grid.get(Math.floor(p.x / CELL) * 100003 + Math.floor(p.z / CELL)); if (!ks) continue;
      if ((rayCount(p, UP, s.tri, ks) & 1) && (rayCount(p, DN, s.tri, ks) & 1)) best = Math.max(best, nearDist(p, s));
    }
    return best;
  }

  // ---------- 解析形状 ----------
  // 线段胶囊（a→b，半径 r）：返回穿入深度
  function capsuleDepth(p, a, b, r) {
    w.copy(b).sub(a); const L2 = w.lengthSq() || 1e-9; const u = Math.min(1, Math.max(0, q.copy(p).sub(a).dot(w) / L2));
    const d = q.copy(a).addScaledVector(w, u).distanceTo(p); return Math.max(0, r - d);
  }
  // 竿柄 + 竿身（来自 rig3：握把是圆柱轴 base + dir·s，竿身是 node 链）
  function rodSegs() {
    const P = FG.rig.pose, segs = [];
    if (!P || !P.base) return segs;
    // 握把：竿尾（-0.31）到竿身接口（0.26），竹管半径 0.0135（不算麻绳）
    segs.push([P.base.clone().addScaledVector(P.dir, -0.3), P.base.clone().addScaledVector(P.dir, 0.25), 0.0128, 'rodHandle']);
    return segs;
  }
  function sleeveTube(m) {   // 从袖子网格里还原中线和每圈半径
    const pa = m.geometry.attributes.position.array, ring = (FG.hands.SL_R || 20) + 1, rows = pa.length / 3 / ring, cs = [];
    for (let i = 0; i < rows; i++) {
      const c = new T.Vector3(); for (let j = 0; j < ring - 1; j++) { const k = (i * ring + j) * 3; c.x += pa[k]; c.y += pa[k + 1]; c.z += pa[k + 2]; }
      c.multiplyScalar(1 / (ring - 1)); let r = 0;
      for (let j = 0; j < ring - 1; j++) { const k = (i * ring + j) * 3; r += Math.hypot(pa[k] - c.x, pa[k + 1] - c.y, pa[k + 2] - c.z); }
      cs.push([c, r / (ring - 1)]);
    }
    return cs;
  }
  function tubeDepth(p, cs, skipEnd) {
    let best = 0;
    for (let i = 0; i < cs.length - 1 - (skipEnd || 0); i++) best = Math.max(best, capsuleDepth(p, cs[i][0], cs[i + 1][0], Math.min(cs[i][1], cs[i + 1][1]) * 0.9));
    return best;
  }

  // ---------- 记录 ----------
  function phase() {
    const g = FG.game, N = FG.rig.net, FB = FG.rig.fishB;
    let s = g.state;
    if (N && N.on) s = 'net:' + (N.relT >= 0 ? 'release' : N.inNet ? (N.show > 0.5 ? 'show' : 'lift') : 'scoop');
    else if (s === 'landed') s = 'landed:' + (FB.grabbed ? (FB.dispT > 0.9 ? 'show' : 'pull') : FB.holdK > 0 ? 'reach' : 'swing');
    return s;
  }
  function put(pair, d, info) {
    let pt = null, hits = null; if (Array.isArray(d)) { pt = d[1]; hits = d[2]; d = d[0]; }
    if (hits && hits.length) (C.marks[pair] = C.marks[pair] || []).push(...hits);
    if (!(d > 0)) return;
    const r = C.rec[pair] || (C.rec[pair] = { max: 0, at: '', frames: 0, sum: 0, byPhase: {} });
    const ph = phase();
    if (d > 0.003) { r.frames++; r.byPhase[ph] = Math.max(r.byPhase[ph] || 0, +d.toFixed(4)); }
    if (C.fz && !C.frozen && pair === C.fz.pair && d > C.fz.thr && (!C.fz.ph || ph.indexOf(C.fz.ph) >= 0)) { C.frozen = { pair, d, ph, pt: pt && pt.toArray(), frame: C.n }; window.__frozen = true; }
    if (d > r.max) { r.max = d; r.at = ph + ' @frame ' + C.n + (info ? ' ' + info : ''); r.pt = pt && pt.toArray().map((x) => +x.toFixed(3)); r.frame = C.n; }
  }
  const maxOver = (pts, fn) => { let m = 0, at = null; const hits = C.mark ? [] : null; for (const p of pts) { const d = fn(p); if (d > m) { m = d; at = p; } if (hits && d > 0.002) hits.push(p.toArray()); } return [m, at, hits]; };

  C.sample = function () {
    const rg = FG.rig, H = FG.hands, F3 = FG.fish3, g = FG.game;
    R3.scene.updateMatrixWorld(true);
    const handR = H.R && H.R.mesh && H.R.root.visible !== false ? skinVerts(H.R.mesh, 3) : [];
    const handL = H.L && H.L.mesh && H.L.root.visible !== false && H.L.mesh.visible !== false ? skinVerts(H.L.mesh, 3) : [];
    // 鱼（只取身体，不含鳍片）
    let fish = null, fishSoup = null;
    const hung = (() => { let h = null; R3.scene.children.forEach((o) => { if (o.userData && o.userData.mats && o.visible) h = o; }); return h; })();
    if (hung && !hung.userData.junk) {
      const body = hung.children.find((m) => m.isMesh && !m.material.transparent);
      if (body) { fish = fishVerts(body, 2); fishSoup = triSoup([body], (m) => fishVerts(m, 1)); }
    }
    // 栈桥（静态，缓存）
    if (!C.pier) { const ms = []; R3.scene.traverse((o) => { if (o.isMesh && /pier/i.test((o.parent && o.parent.name) || '') ) ms.push(o); }); C.pier = triSoup(ms); }
    const pierNear = (pts) => maxOver(pts, (p) => (p.z < 0.6 && p.z > -6.5 && Math.abs(p.x) < 1.6 && p.y < 1.3 && p.y > -1 ? depthIn(p, C.pier) : 0));
    // 竿身 node 链
    const rodNodes = (rg.node || []).filter(Boolean);
    const rs = rodSegs();
    // 抄网
    const N = rg.net, net = FG.net, netOn = N && N.vis;
    let cloth = [], poleA = null, poleB = null;
    if (netOn) {
      const bag = net.bag;
      if (bag && bag.parent.visible) cloth = clothPts(bag);
      const d = new T.Vector3().copy(N.S).sub(N.G).normalize();
      poleA = net.poleA ? net.poleA.clone() : N.G.clone().addScaledVector(d, -0.1); poleB = net.poleB ? net.poleB.clone() : N.S.clone();   // 用 net3 实际画出来的杆两端
    }
    const sleR = H.sleeveR && H.sleeveR.visible ? sleeveTube(H.sleeveR) : null, sleL = H.sleeveL && H.sleeveL.visible ? sleeveTube(H.sleeveL) : null;

    // 1 手 ↔ 竿柄
    for (const [nm, pts] of [['handR', handR], ['handL', handL]]) {
      for (const [a, b, r, sn] of rs) put(nm + '→' + sn, maxOver(pts, (p) => capsuleDepth(p, a, b, r)));
      if (rodNodes.length > 2) put(nm + '→rodBlank', maxOver(pts, (p) => { let m = 0; for (let i = 1; i < rodNodes.length; i++) m = Math.max(m, capsuleDepth(p, rodNodes[i - 1], rodNodes[i], 0.006)); return m; }));
    }
    // 2 左手 ↔ 钓车（各子网格是封闭体）
    if (rg.reel && handL.length) { if (!C.reelMeshes) { C.reelMeshes = []; rg.reel.traverse((o) => { if (o.isMesh) C.reelMeshes.push(o); }); } const rsp = triSoup(C.reelMeshes); put('handL→reel', maxOver(handL, (p) => depthIn(p, rsp))); put('handR→reel', maxOver(handR, (p) => depthIn(p, rsp))); }
    // 3 手 ↔ 网杆
    if (netOn) { put('handL→netPole', maxOver(handL, (p) => capsuleDepth(p, poleA, poleB, 0.0145))); put('handR→netPole', maxOver(handR, (p) => capsuleDepth(p, poleA, poleB, 0.0145))); }
    // 4 手 ↔ 鱼、鱼 ↔ 手
    if (fishSoup) { put('handL→fish', maxOver(handL, (p) => depthIn(p, fishSoup))); put('handR→fish', maxOver(handR, (p) => depthIn(p, fishSoup))); }
    // 5 手 ↔ 栈桥
    put('handL→pier', pierNear(handL)); put('handR→pier', pierNear(handR));
    // 6 左右手互穿
    if (handL.length && handR.length && !C.noHH) { const sR = triSoup([H.R.mesh], (m) => skinVerts(m, 1)); put('handL→handR', maxOver(handL.filter((_, i) => i % 3 === 0), (p) => depthIn(p, sR))); }
    // 7 鱼 ↔ 栈桥、网圈、网杆、竿、袖子
    if (fish) {
      put('fish→pier', pierNear(fish));
      if (netOn) {
        hoopFrame(N.n);
        put('fish→hoop', maxOver(fish, (p) => { v.copy(p).sub(N.C); const h = v.dot(N.n); w.copy(v).addScaledVector(N.n, -h); const rr = w.length() - net.R; return Math.max(0, 0.0095 - Math.hypot(rr, h)); }));
        put('fish→netPole', maxOver(fish, (p) => capsuleDepth(p, poleA, poleB, 0.016)));
      }
      if (rodNodes.length > 2) put('fish→rodBlank', maxOver(fish, (p) => { let m = 0; for (let i = 1; i < rodNodes.length; i++) m = Math.max(m, capsuleDepth(p, rodNodes[i - 1], rodNodes[i], 0.006)); return m; }));
      for (const [a, b, r, sn] of rs) put('fish→' + sn, maxOver(fish, (p) => capsuleDepth(p, a, b, r)));
      if (sleR) put('fish→sleeveR', maxOver(fish, (p) => tubeDepth(p, sleR)));
      if (sleL) put('fish→sleeveL', maxOver(fish, (p) => tubeDepth(p, sleL)));
    }
    // 8 网衣 ↔ 鱼、栈桥
    if (cloth.length) {
      if (fishSoup) { put('netCloth→fish', maxOver(cloth, (p) => depthIn(p, fishSoup))); }
      put('netCloth→pier', pierNear(cloth.filter((_, i) => i % 2 === 0)));
    }
    // 9 竿、网杆、网圈 ↔ 栈桥
    if (rodNodes.length) put('rodBlank→pier', pierNear(rodNodes));
    if (rs.length) { const pts = []; for (let k = 0; k <= 12; k++) pts.push(rs[0][0].clone().lerp(rs[0][1], k / 12)); put('rodHandle→pier', pierNear(pts)); }
    if (netOn) {
      const pts = []; for (let k = 0; k <= 30; k++) pts.push(poleA.clone().lerp(poleB, k / 30));
      hoopFrame(N.n); for (let k = 0; k < 48; k++) { const th = (k / 48) * Math.PI * 2; pts.push(N.C.clone().addScaledVector(E1, net.R * Math.cos(th)).addScaledVector(E2, net.R * Math.sin(th))); }
      put('netFrame→pier', pierNear(pts));
    }
    // 10 竿 / 网杆 穿过袖子（袖子最后一圈 = 袖口，手在那里，不算）
    for (const [sn, cs] of [['sleeveR', sleR], ['sleeveL', sleL]]) {
      if (!cs) continue;
      const rp = []; for (const [a, b] of rs) for (let k = 0; k <= 16; k++) rp.push(a.clone().lerp(b, k / 16));
      for (let i = 0; i < rodNodes.length; i += 2) rp.push(rodNodes[i]);
      put('rod→' + sn, maxOver(rp, (p) => tubeDepth(p, cs, 2)));
      if (netOn) { const pp = []; for (let k = 0; k <= 30; k++) pp.push(poleA.clone().lerp(poleB, k / 30)); put('netPole→' + sn, maxOver(pp, (p) => tubeDepth(p, cs, 2))); }
    }
    // 12 浮漂 ↔ 栈桥（漂的上下两端 + 中点）
    if (rg.float && rg.float.visible) { const f = rg.float, pts = []; f.updateMatrixWorld(true); for (const y of [-0.09, 0.0, 0.09, 0.18, 0.27]) pts.push(new T.Vector3(0, y, 0).applyMatrix4(f.matrixWorld)); put('float→pier', pierNear(pts)); }
    // 13 袖子 ↔ 栈桥（跪下时）
    for (const [sn, cs] of [['sleeveR', sleR], ['sleeveL', sleL]]) if (cs) { const pts = []; for (const [c, r] of cs) { pts.push(c.clone().add(new T.Vector3(0, -r, 0))); } put(sn + '→pier', pierNear(pts)); }
    // 14 网衣 ↔ 袖子、手
    if (cloth.length) {
      if (sleL) put('netCloth→sleeveL', maxOver(cloth, (p) => tubeDepth(p, sleL)));
      if (sleR) put('netCloth→sleeveR', maxOver(cloth, (p) => tubeDepth(p, sleR)));
      if (handL.length && !C.noClothHand) { const sL = triSoup([H.L.mesh], (m) => skinVerts(m, 1)); put('netCloth→handL', maxOver(cloth.filter((_, i) => i % 2 === 0), (p) => depthIn(p, sL))); }
    }
    // 11 一只手穿进另一只袖子
    if (sleL) put('handR→sleeveL', maxOver(handR, (p) => tubeDepth(p, sleL, 2)));
    if (sleR) put('handL→sleeveR', maxOver(handL, (p) => tubeDepth(p, sleR, 2)));
    C.n++;
    if (C.fzAt && !C.frozen && C.n >= C.fzAt.n) { C.frozen = { pair: 'at', d: 0, ph: '', pt: C.fzAt.pt, frame: C.n }; window.__frozen = true; }
  };
  const E1 = new T.Vector3(), E2 = new T.Vector3();
  function hoopFrame(n) { E1.set(1, 0, 0); if (Math.abs(E1.dot(n)) > 0.9) E1.set(0, 0, 1); E1.addScaledVector(n, -E1.dot(n)).normalize(); E2.crossVectors(n, E1); }

  let fc = 0;
  C.t0 = 0; C.ms = 0;
  C.start = function (every) { C.every = every || 4; if (C.on) return; C.on = true; R3.updaters.push(() => { if (!C.on) return; if (++fc % C.every) return; try { const t0 = performance.now(); C.sample(); } catch (e) { C.err = String(e && e.stack || e); } }); };
  C.report = function () {
    const o = {}; Object.keys(C.rec).sort((a, b) => C.rec[b].max - C.rec[a].max).forEach((k) => { const r = C.rec[k]; o[k] = { maxMM: +(r.max * 1000).toFixed(1), at: r.at, pt: r.pt, frames: r.frames, byPhaseMM: Object.fromEntries(Object.entries(r.byPhase).map(([p, d]) => [p, +(d * 1000).toFixed(1)])) }; });
    return JSON.stringify({ samples: C.n, err: C.err || null, rec: o }, null, 1);
  };
})();
// 把记录下来的穿模点画成小红点（只看某几对：CLIP.showMarks(['handR→rodHandle'])），CLIP.clearMarks() 清掉
(function () {
  const C = window.CLIP, T = THREE, R3 = FG.r3; let grp = null;
  C.showMarks = function (pairs, size) {
    if (grp) R3.scene.remove(grp); grp = new T.Group(); R3.scene.add(grp);
    const g = new T.SphereGeometry(size || 0.0025, 6, 4), m = new T.MeshBasicMaterial({ color: 0xff0000, depthTest: false }); 
    let n = 0; for (const k of pairs || Object.keys(C.marks)) for (const p of C.marks[k] || []) { const s = new T.Mesh(g, m); s.position.fromArray(p); s.renderOrder = 99; grp.add(s); n++; }
    return n;
  };
  C.clearMarks = function () { C.marks = {}; if (grp) R3.scene.remove(grp); grp = null; };
  // 单帧：标出这一帧所有穿模点
  C.markNow = function (pairs) { C.mark = true; C.marks = {}; C.sample(); C.mark = false; return C.showMarks(pairs); };
})();
// 抓现场：某一对穿模深度第一次超过 thr（米）时冻结游戏（之后截图计划里的 step 都不再推进），方便对着那一帧拍照
(function () {
  const C = window.CLIP;
  C.freezeOn = function (pair, thr, ph) { C.fz = { pair, thr, ph }; };
  C.freezeAt = function (n, pt) { C.fzAt = { n, pt }; };   // 在第 n 次采样时冻结（拍改前 / 改后同一瞬间的对比图），pt = 镜头对准的点
  const put0 = C._put;
})();
