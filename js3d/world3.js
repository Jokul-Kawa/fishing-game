// 闭环大湖六大特色钓点与沿途环湖实景地标（高精程序 PBR 贴图 + 精细雕塑建模 + 静态合批 + 实例化 + 视距剔除）：
// 1) 十里荷湾：真实叶脉法线起伏碗状浮荷叶 + 亭亭玉立高杆立叶 + 雕塑级多层渐变粉荷/花苞/莲蓬 + 朽木采莲小栈残桥 + 芦苇香蒲迷宫
// 2) 跨峡古石拱桥：青石条砌缝 PBR 法线纹理 + 阶梯石拱桥面 + 雕花望柱石栏 + 分水尖桥墩 + 悬廊风灯（20 m 宽 × 7.5 m 高桥洞可划舟直穿）
// 3) 赤壁飞瀑：赤褐砂岩陡崖峡谷 + 两级跌水岩台 + 三层曲面飞泻动态水帘 + 潭底沸腾白沫环 + 翻滚水雾 + 危崖古松
// 4) 雪峰镜湖：随浪呼吸暖灯古木航标塔 + 冰川花岗岩暗礁群
// 5) 沉木幽谷：带根盘与树皮 PBR 的半淹枯木古林 + 东岸小青瓦挑檐吊脚渔家木屋（木格暖窗/临水廊台/竹水槽/转动木水车与垂瀑水帘）
// 6) 雾松孤屿：环岛花岗岩松屿 + 飞檐斗拱金匾朱漆水上大牌坊（「静水仙屿」）+ 六角石灯笼 + 环岛轻雾
(function () {
  const T = THREE, FG = window.FG, R3 = FG.r3, env = FG.env, clamp = FG.clamp, lerp = FG.lerp, smooth = FG.smooth;
  const W = (FG.world = {
    landmarks: [],
    obstacles: [],       // 桥墩、牌坊柱、暗礁等圆形碰撞避让 { x, z, r }
    colliders: [],       // 全湖 3D 实体碰撞体（牌坊柱梁顶、石拱桥拱圈/桥面、赤壁丹霞、沉木枯树、灯塔、亭台、水乡建筑）
    waterfallGain: 0,    // 实时瀑布声强 (0..1)
    villageGain: 0,      // 水车潺潺声强 (0..1)
    ecoMix: { lotus: 0, cliff: 0, deep: 0, woods: 0, isle: 0 },
  });

  // ---------- 全湖统一 3D 实体碰撞与射线检测引擎（零分配高速 AABB 粗筛 + OBB / 圆柱 / 石拱桥精准求交与推出） ----------
  function addBoxCol(cx, cy, cz, hx, hy, hz, yaw, mat, name) {
    const c = Math.cos(yaw || 0), s = Math.sin(yaw || 0);
    const rx = Math.abs(c) * hx + Math.abs(s) * hz;
    const rz = Math.abs(s) * hx + Math.abs(c) * hz;
    W.colliders.push({
      type: 'obb', cx, cy, cz, hx, hy, hz, c, s, mat: mat || 'wood', name: name || '建筑',
      x0: cx - rx, x1: cx + rx, y0: cy - hy, y1: cy + hy, z0: cz - rz, z1: cz + rz,
    });
  }
  function addGroupBoxCol(gx, gy, gz, gYaw, lx, ly, lz, hx, hy, hz, mat, name) {
    const c = Math.cos(gYaw || 0), s = Math.sin(gYaw || 0);
    addBoxCol(gx + lx * c + lz * s, gy + ly, gz - lx * s + lz * c, hx, hy, hz, gYaw || 0, mat, name);
  }
  function addCylCol(cx, y0, y1, cz, r, mat, name) {
    W.colliders.push({
      type: 'cyl', cx, y0, y1, cz, r, mat: mat || 'wood', name: name || '障碍',
      x0: cx - r, x1: cx + r, z0: cz - r, z1: cz + r,
    });
  }
  function addBridgeArchCol(cx, cz, spanHalf, deckW, archR, archYFn, deckYFn) {
    const hz = deckW * 0.5 + 0.18;
    W.colliders.push({
      type: 'bridge', cx, cz, spanHalf, hz, archR, archYFn, deckYFn, mat: 'stone', name: '石拱桥',
      x0: cx - spanHalf, x1: cx + spanHalf, y0: -2.5, y1: 10.2, z0: cz - hz, z1: cz + hz,
    });
  }

  // 线段 p0→p1 对全湖 3D 实体（含地标、地形、栈桥与船篷）做精确射线检测，返回最早碰撞点与法线
  function rayOBB(col, p0, p1) {
    const dx0 = p0.x - col.cx, dz0 = p0.z - col.cz, dx1 = p1.x - col.cx, dz1 = p1.z - col.cz;
    const lx0 = dx0 * col.c - dz0 * col.s, ly0 = p0.y - col.cy, lz0 = dx0 * col.s + dz0 * col.c;
    const lx1 = dx1 * col.c - dz1 * col.s, ly1 = p1.y - col.cy, lz1 = dx1 * col.s + dz1 * col.c;
    const vx = lx1 - lx0, vy = ly1 - ly0, vz = lz1 - lz0;
    let tmin = 0, tmax = 1, hitAx = -1, hitSgn = 0;
    const axes = [[lx0, vx, col.hx, 0], [ly0, vy, col.hy, 1], [lz0, vz, col.hz, 2]];
    for (let i = 0; i < 3; i++) {
      const o = axes[i][0], d = axes[i][1], h = axes[i][2];
      if (Math.abs(d) < 1e-8) {
        if (o < -h || o > h) return null;
      } else {
        let t1 = (-h - o) / d, t2 = (h - o) / d, sg = -1;
        if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; sg = 1; }
        if (t1 > tmin) { tmin = t1; hitAx = i; hitSgn = sg; }
        if (t2 < tmax) tmax = t2;
        if (tmin > tmax) return null;
      }
    }
    if (tmin < 0 || tmin > 1) return null;
    let nx = 0, ny = 0, nz = 0;
    if (hitAx === 0) nx = hitSgn; else if (hitAx === 1) ny = hitSgn; else if (hitAx === 2) nz = hitSgn;
    else {
      // 起点已在盒内：沿最近面推出
      const px = col.hx - Math.abs(lx0), py = col.hy - Math.abs(ly0), pz = col.hz - Math.abs(lz0);
      if (px <= py && px <= pz) nx = lx0 >= 0 ? 1 : -1;
      else if (py <= px && py <= pz) ny = ly0 >= 0 ? 1 : -1;
      else nz = lz0 >= 0 ? 1 : -1;
    }
    return {
      t: tmin,
      nx: nx * col.c + nz * col.s, ny, nz: -nx * col.s + nz * col.c,
      mat: col.mat, name: col.name,
    };
  }
  function rayCyl(col, p0, p1) {
    const ox = p0.x - col.cx, oz = p0.z - col.cz;
    const vx = p1.x - p0.x, vy = p1.y - p0.y, vz = p1.z - p0.z;
    const a = vx * vx + vz * vz, b = 2 * (ox * vx + oz * vz), c = ox * ox + oz * oz - col.r * col.r;
    let bestT = 2, nx = 0, ny = 0, nz = 0;
    if (a > 1e-8) {
      const disc = b * b - 4 * a * c;
      if (disc >= 0) {
        const sq = Math.sqrt(disc);
        const t1 = (-b - sq) / (2 * a);
        if (t1 >= 0 && t1 <= 1) {
          const y1 = p0.y + vy * t1;
          if (y1 >= col.y0 && y1 <= col.y1) {
            bestT = t1;
            const hx = ox + vx * t1, hz = oz + vz * t1, hl = Math.hypot(hx, hz) || 1;
            nx = hx / hl; ny = 0; nz = hz / hl;
          }
        }
      }
    }
    // 顶/底端面求交（防止从正上方落进圆柱内部）
    if (Math.abs(vy) > 1e-7) {
      for (const [yc, sgn] of [[col.y1, 1], [col.y0, -1]]) {
        const tc = (yc - p0.y) / vy;
        if (tc >= 0 && tc <= 1 && tc < bestT) {
          const hx = ox + vx * tc, hz = oz + vz * tc;
          if (hx * hx + hz * hz <= col.r * col.r) { bestT = tc; nx = 0; ny = sgn; nz = 0; }
        }
      }
    }
    if (bestT > 1) return null;
    return { t: bestT, nx, ny, nz, mat: col.mat, name: col.name };
  }
  function bridgeSolidAt(col, x, y, z) {
    const lx = x - col.cx, lz = z - col.cz;
    if (Math.abs(lx) > col.spanHalf || Math.abs(lz) > col.hz) return false;
    const topY = col.deckYFn(lx) + 1.15;
    if (y > topY || y < -2.5) return false;
    if (Math.abs(lx) < col.archR - 0.15 && y < col.archYFn(lx) - 0.08) return false;
    return true;
  }
  function rayBridge(col, p0, p1) {
    const NS = 14;
    for (let i = 1; i <= NS; i++) {
      const t = i / NS;
      const x = lerp(p0.x, p1.x, t), y = lerp(p0.y, p1.y, t), z = lerp(p0.z, p1.z, t);
      if (bridgeSolidAt(col, x, y, z)) {
        const tp = (i - 1) / NS;
        const lx = x - col.cx, lz = z - col.cz;
        let nx = 0, ny = 0, nz = 0;
        const topY = col.deckYFn(lx) + 1.15;
        if (Math.abs(lz) > col.hz - 0.35) nz = lz >= 0 ? 1 : -1;
        else if (y > topY - 0.35) ny = 1;
        else if (Math.abs(lx) < col.archR) {
          const ay = col.archYFn(lx);
          if (Math.abs(y - ay) < 0.65) {
            const slope = (col.archYFn(lx + 0.25) - col.archYFn(lx - 0.25)) / 0.5;
            const nl = Math.hypot(slope, 1); nx = slope / nl; ny = -1 / nl;
          } else nx = lx >= 0 ? -1 : 1;
        } else nx = lx >= 0 ? 1 : -1;
        return { t: (tp + t) * 0.5, nx, ny, nz, mat: 'stone', name: '石拱桥' };
      }
    }
    return null;
  }
  W.raycastSeg = function (p0, p1, hitOut) {
    const sx0 = Math.min(p0.x, p1.x), sx1 = Math.max(p0.x, p1.x);
    const sy0 = Math.min(p0.y, p1.y), sy1 = Math.max(p0.y, p1.y);
    const sz0 = Math.min(p0.z, p1.z), sz1 = Math.max(p0.z, p1.z);
    let best = null;
    for (let i = 0; i < W.colliders.length; i++) {
      const col = W.colliders[i];
      if (sx1 < col.x0 || sx0 > col.x1 || sy1 < col.y0 || sy0 > col.y1 || sz1 < col.z0 || sz0 > col.z1) continue;
      let h = null;
      if (col.type === 'obb') h = rayOBB(col, p0, p1);
      else if (col.type === 'cyl') h = rayCyl(col, p0, p1);
      else if (col.type === 'bridge') h = rayBridge(col, p0, p1);
      if (h && (!best || h.t < best.t)) best = h;
    }
    // 兼顾老栈桥木桩/桥面与陆地坡面碰撞（确保鱼钩绝不穿透陆地山包或栈桥！）
    if (FG.pier && FG.pier.solidReady && sx1 > -2.0 && sx0 < 2.0 && sz1 > -4.2 && sz0 < 2.0 && sy0 < 1.2) {
      for (let i = 1; i <= 6; i++) {
        const t = i / 6;
        if (best && t >= best.t) break;
        const x = lerp(p0.x, p1.x, t), y = lerp(p0.y, p1.y, t), z = lerp(p0.z, p1.z, t);
        if (FG.pier.solid(x, y, z)) {
          best = { t: (i - 0.5) / 6, nx: 0, ny: 1, nz: 0, mat: 'wood', name: '老栈桥' };
          break;
        }
      }
    }
    if (FG.land && FG.land.height && sy0 < 48) {
      for (let i = 1; i <= 4; i++) {
        const t = i / 4;
        if (best && t >= best.t) break;
        const x = lerp(p0.x, p1.x, t), y = lerp(p0.y, p1.y, t), z = lerp(p0.z, p1.z, t);
        if (y > 0.05) {
          const gh = FG.land.height(x, z);
          if (gh > 0.12 && y <= gh + 0.04) {
            const gx = (FG.land.height(x + 0.6, z) - FG.land.height(x - 0.6, z)) / 1.2;
            const gz = (FG.land.height(x, z + 0.6) - FG.land.height(x, z - 0.6)) / 1.2;
            const nl = Math.hypot(gx, 1, gz) || 1;
            best = { t: (i - 0.5) / 4, nx: -gx / nl, ny: 1 / nl, nz: -gz / nl, mat: 'rock', name: '岸坡礁石' };
            break;
          }
        }
      }
    }
    if (!best) return null;
    const out = hitOut || { point: new T.Vector3(), normal: new T.Vector3() };
    out.t = best.t;
    out.point.set(lerp(p0.x, p1.x, best.t), lerp(p0.y, p1.y, best.t), lerp(p0.z, p1.z, best.t));
    out.normal.set(best.nx, best.ny, best.nz).normalize();
    out.mat = best.mat;
    out.name = best.name;
    return out;
  };
  // 鱼线/鱼体点位防穿模推出（高速 AABB 粗筛，单帧 <0.04 ms）
  W.pushOut = function (p, pad) {
    pad = pad || 0.04;
    let hit = false;
    for (let i = 0; i < W.colliders.length; i++) {
      const col = W.colliders[i];
      if (p.x < col.x0 - pad || p.x > col.x1 + pad || p.y < col.y0 - pad || p.y > col.y1 + pad || p.z < col.z0 - pad || p.z > col.z1 + pad) continue;
      if (col.type === 'cyl') {
        const dx = p.x - col.cx, dz = p.z - col.cz, d = Math.hypot(dx, dz), rr = col.r + pad;
        if (d < rr) {
          const s = d > 1e-5 ? rr / d : 1;
          p.x = col.cx + (d > 1e-5 ? dx * s : rr); p.z = col.cz + (d > 1e-5 ? dz * s : 0);
          hit = true;
        }
      } else if (col.type === 'obb') {
        const dx = p.x - col.cx, dz = p.z - col.cz;
        const lx = dx * col.c - dz * col.s, ly = p.y - col.cy, lz = dx * col.s + dz * col.c;
        const px = col.hx + pad - Math.abs(lx), py = col.hy + pad - Math.abs(ly), pz = col.hz + pad - Math.abs(lz);
        if (px > 0 && py > 0 && pz > 0) {
          let nlx = lx, nly = ly, nlz = lz;
          if (px <= py && px <= pz) nlx = (lx >= 0 ? 1 : -1) * (col.hx + pad);
          else if (pz <= px && pz <= py) nlz = (lz >= 0 ? 1 : -1) * (col.hz + pad);
          else nly = (ly >= 0 ? 1 : -1) * (col.hy + pad);
          p.x = col.cx + nlx * col.c + nlz * col.s; p.y = col.cy + nly; p.z = col.cz - nlx * col.s + nlz * col.c;
          hit = true;
        }
      } else if (col.type === 'bridge' && bridgeSolidAt(col, p.x, p.y, p.z)) {
        const lz = p.z - col.cz;
        p.z = col.cz + (lz >= 0 ? 1 : -1) * (col.hz + pad);
        hit = true;
      }
    }
    return hit;
  };

  // ---------- 共享程序贴图工具（轻量 256×256 烘焙，大幅提升写实材质观感且零外部体积开销） ----------
  function haloTex() {
    const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
    const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,224,148,1)'); gr.addColorStop(0.28, 'rgba(255,172,82,0.48)'); gr.addColorStop(1, 'rgba(255,140,50,0)');
    x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
    const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; return t;
  }

  function mistTex() {
    const c = document.createElement('canvas'); c.width = 128; c.height = 128; const g = c.getContext('2d');
    const gr = g.createRadialGradient(64, 64, 2, 64, 64, 62);
    gr.addColorStop(0, 'rgba(235,244,252,0.34)');
    gr.addColorStop(0.35, 'rgba(225,238,248,0.18)');
    gr.addColorStop(0.70, 'rgba(218,232,245,0.05)');
    gr.addColorStop(1, 'rgba(215,230,245,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; return t;
  }

  function heightToNormal(cvH, strength) {
    const W = cvH.width, H = cvH.height, src = cvH.getContext('2d').getImageData(0, 0, W, H).data;
    const cvN = document.createElement('canvas'); cvN.width = W; cvN.height = H;
    const gN = cvN.getContext('2d'), dst = gN.createImageData(W, H), d = dst.data;
    const hAt = (x, y) => src[(((y + H) % H) * W + ((x + W) % W)) * 4] / 255;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const dx = (hAt(x + 1, y) - hAt(x - 1, y)) * strength;
      const dy = (hAt(x, y + 1) - hAt(x, y - 1)) * strength;
      const l = Math.hypot(dx, dy, 1), k = (y * W + x) * 4;
      d[k] = Math.round((-dx / l * 0.5 + 0.5) * 255);
      d[k + 1] = Math.round((dy / l * 0.5 + 0.5) * 255);
      d[k + 2] = Math.round((1 / l * 0.5 + 0.5) * 255);
      d[k + 3] = 255;
    }
    gN.putImageData(dst, 0, 0);
    return cvN;
  }

  function mkTex(cv, srgb, repX, repY) {
    const t = new T.CanvasTexture(cv);
    t.wrapS = t.wrapT = T.RepeatWrapping;
    t.colorSpace = srgb ? T.SRGBColorSpace : T.NoColorSpace;
    if (repX) t.repeat.set(repX, repY || repX);
    t.anisotropy = Math.min(R3.isMobile ? 2 : 4, R3.renderer.capabilities.getMaxAnisotropy());
    return t;
  }

  // (A) 荷叶写实 PBR 贴图（真实西湖荷叶：绒面疏水青碧粉绿 + 柔和内凹放射细脉 + 克制淡绿叶脐，去刺眼亮黄辐条与硬边！）
  function makeLotusLeafPBR() {
    const S = 256, cx = S / 2, cy = S / 2;
    const cvC = document.createElement('canvas'); cvC.width = cvC.height = S;
    const cvH = document.createElement('canvas'); cvH.width = cvH.height = S;
    const gC = cvC.getContext('2d'), gH = cvH.getContext('2d');
    const gr = gC.createRadialGradient(cx, cy, 3, cx, cy, S * 0.49);
    gr.addColorStop(0.0, '#7e9658');
    gr.addColorStop(0.07, '#4f7344');
    gr.addColorStop(0.42, '#3d6338');
    gr.addColorStop(0.84, '#2f532c');
    gr.addColorStop(0.95, '#3b5c34');
    gr.addColorStop(1.0, '#4a5a32');
    gC.fillStyle = gr; gC.fillRect(0, 0, S, S);
    gH.fillStyle = '#808080'; gH.fillRect(0, 0, S, S);

    // 绒面荷叶细微自然斑驳（模拟真实荷叶蜡质疏水表层柔和哑光）
    const rnd = FG.rng(301);
    for (let i = 0; i < 480; i++) {
      const a = rnd() * 6.28, r = rnd() * S * 0.47;
      gC.fillStyle = rnd() < 0.5 ? 'rgba(22,44,20,0.09)' : 'rgba(98,128,84,0.08)';
      gC.beginPath(); gC.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 3 + rnd() * 10, 0, 7); gC.fill();
    }
    // 22 条柔和微凸主放射叶脉 + 远端分叉细脉（低对比自然融进叶面，绝非亮黄车轮辐条！）
    const N = 22;
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2 + (rnd() - 0.5) * 0.08;
      const rMid = S * (0.28 + rnd() * 0.06), rEnd = S * 0.48;
      const mx = cx + Math.cos(a) * rMid, my = cy + Math.sin(a) * rMid;
      gC.strokeStyle = 'rgba(118,144,88,0.28)'; gC.lineWidth = 1.5;
      gC.beginPath(); gC.moveTo(cx, cy); gC.lineTo(mx, my); gC.stroke();
      gH.strokeStyle = '#9e9e9e'; gH.lineWidth = 1.6;
      gH.beginPath(); gH.moveTo(cx, cy); gH.lineTo(mx, my); gH.stroke();
      for (const da of [-0.10, 0.10]) {
        const ex = cx + Math.cos(a + da) * rEnd, ey = cy + Math.sin(a + da) * rEnd;
        gC.strokeStyle = 'rgba(104,132,80,0.18)'; gC.lineWidth = 0.9;
        gC.beginPath(); gC.moveTo(mx, my); gC.lineTo(ex, ey); gC.stroke();
        gH.strokeStyle = '#909090'; gH.lineWidth = 1.0;
        gH.beginPath(); gH.moveTo(mx, my); gH.lineTo(ex, ey); gH.stroke();
      }
    }
    // 柔和微小淡绿叶脐
    gC.fillStyle = '#8aa064'; gC.beginPath(); gC.arc(cx, cy, 3.6, 0, 7); gC.fill();
    gH.fillStyle = '#626262'; gH.beginPath(); gH.arc(cx, cy, 4.5, 0, 7); gH.fill();

    const map = mkTex(cvC, true), normalMap = mkTex(heightToNormal(cvH, 1.4), false);
    map.wrapS = map.wrapT = T.ClampToEdgeWrapping;
    normalMap.wrapS = normalMap.wrapT = T.ClampToEdgeWrapping;
    return { map, normalMap };
  }

  // (B) 古青石砌块 PBR 贴图（错缝条石 + 深色灰缝 + 岁月水渍苔痕 + 法线凹凸，供古石拱桥与石灯笼）
  function makeAshlarStonePBR() {
    const S = 256, cvC = document.createElement('canvas'), cvH = document.createElement('canvas');
    cvC.width = cvC.height = cvH.width = cvH.height = S;
    const gC = cvC.getContext('2d'), gH = cvH.getContext('2d'), rnd = FG.rng(509);
    gC.fillStyle = '#4c4e48'; gC.fillRect(0, 0, S, S);
    gH.fillStyle = '#222222'; gH.fillRect(0, 0, S, S);
    const rows = 8, rh = S / rows;
    for (let r = 0; r < rows; r++) {
      const cols = 4, cw = S / cols, off = (r % 2) * (cw * 0.5);
      for (let c = -1; c <= cols; c++) {
        const x = c * cw + off + 2, y = r * rh + 2, w = cw - 4, h = rh - 4;
        const v = 130 + ((rnd() - 0.5) * 40) | 0;
        const moss = rnd() < 0.25 ? 16 : 0;
        gC.fillStyle = `rgb(${v - moss * 0.5},${v + 2 + moss * 0.4},${v - 5 - moss * 0.6})`;
        gC.fillRect(x, y, w, h);
        const hv = 165 + ((rnd() - 0.5) * 35) | 0;
        gH.fillStyle = `rgb(${hv},${hv},${hv})`;
        gH.fillRect(x + 1, y + 1, w - 2, h - 2);
        // 石块表面微凿纹与风化斑点
        for (let k = 0; k < 14; k++) {
          const sx = x + rnd() * w, sy = y + rnd() * h;
          gC.fillStyle = rnd() < 0.5 ? 'rgba(25,26,22,0.14)' : 'rgba(225,222,210,0.12)';
          gC.fillRect(sx, sy, 2 + rnd() * 6, 1.5 + rnd() * 3);
        }
      }
    }
    // 竖向雨水流渍
    for (let i = 0; i < 16; i++) {
      const sx = rnd() * S, sw = 4 + rnd() * 14;
      const gr = gC.createLinearGradient(0, 0, 0, S);
      gr.addColorStop(0, 'rgba(32,42,26,0.22)'); gr.addColorStop(0.5, 'rgba(30,36,24,0.08)'); gr.addColorStop(1, 'rgba(28,34,22,0.18)');
      gC.fillStyle = gr; gC.fillRect(sx, 0, sw, S);
    }
    return { map: mkTex(cvC, true, 1, 1), normalMap: mkTex(heightToNormal(cvH, 2.8), false, 1, 1) };
  }

  // (C) 沧桑老树皮 / 枯木 / 渔家木墙 PBR 贴图
  function makeTimberBarkPBR(baseHex, seed) {
    const S = 256, cvC = document.createElement('canvas'), cvH = document.createElement('canvas');
    cvC.width = cvC.height = cvH.width = cvH.height = S;
    const gC = cvC.getContext('2d'), gH = cvH.getContext('2d'), rnd = FG.rng(seed || 719);
    gC.fillStyle = baseHex || '#4a3a2b'; gC.fillRect(0, 0, S, S);
    gH.fillStyle = '#808080'; gH.fillRect(0, 0, S, S);
    for (let i = 0; i < 120; i++) {
      const x = rnd() * S, w = 1 + rnd() * 4.5, dark = rnd() < 0.55;
      gC.fillStyle = dark ? `rgba(18,12,8,${0.12 + rnd() * 0.25})` : `rgba(165,140,110,${0.06 + rnd() * 0.14})`;
      gC.fillRect(x, 0, w, S);
      const hv = dark ? 52 + ((rnd() * 35) | 0) : 165 + ((rnd() * 40) | 0);
      gH.fillStyle = `rgb(${hv},${hv},${hv})`;
      gH.fillRect(x, 0, w, S);
    }
    for (let i = 0; i < 65; i++) {
      gC.fillStyle = 'rgba(22,16,10,0.22)';
      gC.fillRect(rnd() * S, rnd() * S, 3 + rnd() * 12, 1 + rnd() * 2);
    }
    return { map: mkTex(cvC, true, 1, 1), normalMap: mkTex(heightToNormal(cvH, 2.5), false, 1, 1) };
  }

  // (D) 江南小青瓦屋顶 PBR 贴图
  function makeRoofTilePBR() {
    const S = 256, cvC = document.createElement('canvas'), cvH = document.createElement('canvas');
    cvC.width = cvC.height = cvH.width = cvH.height = S;
    const gC = cvC.getContext('2d'), gH = cvH.getContext('2d'), rnd = FG.rng(823);
    const cols = 16, cw = S / cols, rows = 10, rh = S / rows;
    for (let c = 0; c < cols; c++) {
      const x0 = c * cw;
      const g = gC.createLinearGradient(x0, 0, x0 + cw, 0);
      g.addColorStop(0, '#22262b'); g.addColorStop(0.45, '#464d54'); g.addColorStop(1, '#1e2226');
      gC.fillStyle = g; gC.fillRect(x0, 0, cw, S);
      const gh = gH.createLinearGradient(x0, 0, x0 + cw, 0);
      gh.addColorStop(0, '#303030'); gh.addColorStop(0.5, '#e0e0e0'); gh.addColorStop(1, '#303030');
      gH.fillStyle = gh; gH.fillRect(x0, 0, cw, S);
    }
    for (let r = 0; r < rows; r++) {
      const y = r * rh;
      gC.fillStyle = 'rgba(10,12,15,0.55)'; gC.fillRect(0, y, S, 2.5);
      gH.fillStyle = '#181818'; gH.fillRect(0, y, S, 2.5);
      for (let c = 0; c < cols; c++) {
        if (rnd() < 0.22) {
          gC.fillStyle = 'rgba(58,76,42,0.22)'; // 瓦缝青苔
          gC.fillRect(c * cw, y, cw, rh * 0.5);
        }
      }
    }
    return { map: mkTex(cvC, true, 3, 2), normalMap: mkTex(heightToNormal(cvH, 3.0), false, 3, 2) };
  }

  // (E) 水上大牌坊金字墨漆匾额贴图（宋明古韵描金云框 + 楷书金字）
  function makePlaqueTex(text, vertical) {
    const cv = document.createElement('canvas');
    cv.width = vertical ? 160 : 512; cv.height = vertical ? 320 : 160;
    const g = cv.getContext('2d');
    g.fillStyle = '#181412'; g.fillRect(0, 0, cv.width, cv.height);
    g.strokeStyle = '#d4a64a'; g.lineWidth = vertical ? 8 : 10;
    g.strokeRect(8, 8, cv.width - 16, cv.height - 16);
    g.strokeStyle = '#8c6422'; g.lineWidth = 3;
    g.strokeRect(18, 18, cv.width - 36, cv.height - 36);
    // 四角古云回纹
    g.fillStyle = '#c9973e';
    for (const [cx, cy] of [[24, 24], [cv.width - 24, 24], [24, cv.height - 24], [cv.width - 24, cv.height - 24]]) {
      g.fillRect(cx - 5, cy - 5, 10, 10);
    }
    g.fillStyle = '#f2cc6e';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    if (vertical) {
      g.font = '700 66px "STKaiti", "KaiTi", "Noto Serif SC", serif';
      const chars = [...text];
      chars.forEach((ch, idx) => g.fillText(ch, cv.width * 0.5, 92 + idx * 124));
    } else {
      g.font = '700 72px "STKaiti", "KaiTi", "Noto Serif SC", serif';
      g.fillText(text, 256, 84);
    }
    const t = new T.CanvasTexture(cv); t.colorSpace = T.SRGBColorSpace; return t;
  }

  // (F) 燕云宋明古建筑核心构件：真曲率「反宇飞檐翘角」歇山/庑殿屋顶、六角攒尖飞檐顶、三层斗拱
  function buildCurvedChineseRoof(spanX, depthZ, ridgeH, flareX, flareY, roofM, ridgeM, goldM) {
    const grp = new T.Group();
    const NX = 16, NV = 8, thick = 0.14;
    const roofPt = (ux, v, side) => {
      const au = Math.abs(ux);
      const cornerK = Math.pow(au, 2.2) * Math.pow(v, 1.55);
      const x = ux * (spanX * 0.5 + flareX * Math.pow(v, 1.32) * Math.pow(au, 1.55));
      const z = side * (depthZ * 0.5 * v + flareX * 0.24 * cornerK);
      const y = ridgeH * Math.pow(1 - v, 1.48) + flareY * cornerK;
      return [x, y, z];
    };
    const pos = [], uv = [], idx = [];
    const addSlope = (side, isBot) => {
      const base = pos.length / 3;
      for (let ix = 0; ix <= NX; ix++) {
        const ux = (ix / NX) * 2 - 1;
        for (let iv = 0; iv <= NV; iv++) {
          const v = iv / NV;
          const [x, y, z] = roofPt(ux, v, side);
          pos.push(x, isBot ? y - thick : y, z);
          uv.push((ix / NX) * Math.max(1.5, spanX * 0.42), v * Math.max(1.0, depthZ * 0.42));
        }
      }
      const stride = NV + 1;
      for (let ix = 0; ix < NX; ix++) {
        for (let iv = 0; iv < NV; iv++) {
          const a = base + ix * stride + iv, b = a + 1, c = a + stride, d = c + 1;
          const flip = (side < 0) !== isBot;
          if (!flip) idx.push(a, b, c, b, d, c);
          else idx.push(a, c, b, b, c, d);
        }
      }
    };
    addSlope(1, false); addSlope(1, true);
    addSlope(-1, false); addSlope(-1, true);
    // 封堵前后檐口边缘（仰视无薄片感！）
    for (const side of [-1, 1]) {
      const eBase = pos.length / 3;
      for (let ix = 0; ix <= NX; ix++) {
        const ux = (ix / NX) * 2 - 1;
        const [x, y, z] = roofPt(ux, 1, side);
        pos.push(x, y, z, x, y - thick, z);
        uv.push((ix / NX) * 3, 0, (ix / NX) * 3, 0.2);
      }
      for (let ix = 0; ix < NX; ix++) {
        const a = eBase + ix * 2, b = a + 1, c = a + 2, d = a + 3;
        if (side > 0) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d);
      }
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx); geo.computeVertexNormals();
    const slab = new T.Mesh(geo, roofM);
    slab.castShadow = true; slab.receiveShadow = true;
    grp.add(slab);

    // 封山三角墙板（两侧山花不透空）
    for (const sx of [-1, 1]) {
      const sh = new T.Shape();
      sh.moveTo(-depthZ * 0.48, -thick * 0.8);
      sh.lineTo(depthZ * 0.48, -thick * 0.8);
      sh.lineTo(0, ridgeH - thick * 0.4);
      sh.closePath();
      const gbl = new T.Mesh(new T.ShapeGeometry(sh).rotateY(sx > 0 ? Math.PI * 0.5 : -Math.PI * 0.5), ridgeM);
      gbl.position.x = sx * (spanX * 0.485);
      grp.add(gbl);
    }

    // 正脊 + 四道优美上翘垂脊/戗脊（TubeGeometry 严密贴合飞檐曲线）+ 两端古风鸱吻瑞兽！
    grp.add(new T.Mesh(new T.BoxGeometry(spanX + 0.16, 0.22, 0.24), ridgeM).translateY(ridgeH + 0.08));
    if (goldM) grp.add(new T.Mesh(new T.BoxGeometry(spanX + 0.06, 0.06, 0.14), goldM).translateY(ridgeH + 0.20));
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const pts = [];
        for (let k = 0; k <= 8; k++) {
          const v = k / 8;
          const [rx, ry, rz] = roofPt(sx, v, sz);
          pts.push(new T.Vector3(rx, ry + 0.045, rz));
        }
        grp.add(new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(pts), 10, 0.058, 5, false), ridgeM));
      }
      // 鸱吻龙尾（优雅向内勾翘）
      const cwPts = [
        new T.Vector3(sx * (spanX * 0.49), ridgeH + 0.12, 0),
        new T.Vector3(sx * (spanX * 0.50 + 0.08), ridgeH + 0.36, 0),
        new T.Vector3(sx * (spanX * 0.47), ridgeH + 0.56, 0),
      ];
      grp.add(new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(cwPts), 8, 0.095, 6, false), ridgeM));
      if (goldM) grp.add(new T.Mesh(new T.SphereGeometry(0.085, 6, 5), goldM).translateX(sx * (spanX * 0.47)).translateY(ridgeH + 0.56));
    }
    return grp;
  }

  function buildSweepingHexRoof(rBot, rTop, h, flareUp, roofM, ridgeM) {
    const grp = new T.Group();
    const NU = 4, NV = 7, thick = 0.12;
    const hexPt = (s, u, v) => {
      const a0 = (s / 6) * Math.PI * 2, a1 = ((s + 1) / 6) * Math.PI * 2;
      const dx = lerp(Math.cos(a0), Math.cos(a1), u), dz = lerp(Math.sin(a0), Math.sin(a1), u);
      const edgeK = Math.pow(Math.abs(u * 2 - 1), 2.1);
      const r = lerp(rTop, rBot, Math.pow(v, 0.88)) * (1 + 0.11 * edgeK * Math.pow(v, 1.45));
      const y = h * Math.pow(1 - v, 1.55) + flareUp * edgeK * Math.pow(v, 1.72);
      return [dx * r, y, dz * r];
    };
    const pos = [], uv = [], idx = [];
    for (let s = 0; s < 6; s++) {
      for (const isBot of [false, true]) {
        const base = pos.length / 3;
        for (let iv = 0; iv <= NV; iv++) {
          const v = iv / NV;
          for (let iu = 0; iu <= NU; iu++) {
            const u = iu / NU;
            const [x, y, z] = hexPt(s, u, v);
            pos.push(x, isBot ? y - thick : y, z);
            uv.push(u * Math.max(1.2, rBot * 0.45), v * Math.max(1.2, h * 0.65));
          }
        }
        const stride = NU + 1;
        for (let iv = 0; iv < NV; iv++) {
          for (let iu = 0; iu < NU; iu++) {
            const a = base + iv * stride + iu, b = a + 1, c = a + stride, d = c + 1;
            if (!isBot) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d);
          }
        }
      }
      // 封堵六面檐口边条
      const eBase = pos.length / 3;
      for (let iu = 0; iu <= NU; iu++) {
        const [x, y, z] = hexPt(s, iu / NU, 1);
        pos.push(x, y, z, x, y - thick, z);
        uv.push((iu / NU) * 2, 0, (iu / NU) * 2, 0.2);
      }
      for (let iu = 0; iu < NU; iu++) {
        const a = eBase + iu * 2, b = a + 1, c = a + 2, d = a + 3;
        idx.push(a, c, b, b, c, d);
      }
      // 六道上翘六角戗脊（TubeGeometry，勾勒出极富张力的宋明飞檐轮廓！）
      const rPts = [];
      for (let k = 0; k <= 8; k++) {
        const [rx, ry, rz] = hexPt(s, 0, k / 8);
        rPts.push(new T.Vector3(rx, ry + 0.04, rz));
      }
      grp.add(new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(rPts), 10, 0.055, 5, false), ridgeM));
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx); geo.computeVertexNormals();
    const slab = new T.Mesh(geo, roofM);
    slab.castShadow = true; slab.receiveShadow = true;
    grp.add(slab);
    return grp;
  }

  function buildDouGong(cedarM, goldM) {
    const g = new T.Group();
    // 坐斗 → 华拱+泥道拱 → 令拱+出挑耍头（经典宋明三跳斗拱层次光影）
    g.add(new T.Mesh(new T.BoxGeometry(0.24, 0.14, 0.24), cedarM));
    g.add(new T.Mesh(new T.BoxGeometry(0.56, 0.11, 0.14), cedarM).translateY(0.12));
    g.add(new T.Mesh(new T.BoxGeometry(0.14, 0.11, 0.62), cedarM).translateY(0.12));
    g.add(new T.Mesh(new T.BoxGeometry(0.76, 0.12, 0.16), cedarM).translateY(0.25));
    g.add(new T.Mesh(new T.BoxGeometry(0.14, 0.12, 0.92), cedarM).translateY(0.25));
    if (goldM) g.add(new T.Mesh(new T.BoxGeometry(0.32, 0.06, 0.32), goldM).translateY(0.06));
    return g;
  }

  // 共享写实岩石 PBR 材质（直接复用 Poly Haven tx_rocky_terrain_02_d / _n）
  const rockMats = [];
  function makeRockMat(opt) {
    const o = opt || {};
    const m = new T.MeshStandardMaterial({
      color: o.color || 0xffffff,
      vertexColors: !!o.vertexColors,
      roughness: o.roughness != null ? o.roughness : 0.92,
      metalness: 0.02,
      envMapIntensity: o.envMapIntensity != null ? o.envMapIntensity : 0.36,
    });
    rockMats.push({ m, rep: o.rep || 1.8 });
    return m;
  }
  function bindRockTextures() {
    return Promise.all([
      R3.loadTex('tx_rocky_terrain_02_d'),
      R3.loadTex('tx_rocky_terrain_02_n', { linear: true }),
    ]).then(([td, tn]) => {
      for (const it of rockMats) {
        const d = td.clone(); d.needsUpdate = true; d.repeat.set(it.rep, it.rep);
        const n = tn.clone(); n.needsUpdate = true; n.repeat.set(it.rep, it.rep);
        it.m.map = d; it.m.normalMap = n; it.m.normalScale = new T.Vector2(1.15, 1.15);
        it.m.needsUpdate = true;
      }
    }).catch(() => {});
  }

  // 雕塑级柔润层理湖岸花岗岩/丹霞赤壁巨石（柔和地质层理与浑圆风化边缘，告别尖刺黑面低模感！）
  function buildOrganicRock(sx, sy, sz, seed, wetCollar, redTint, detail) {
    const g = new T.IcosahedronGeometry(1, detail != null ? detail : 3);
    const pa = g.attributes.position, col = new Float32Array(pa.count * 3), uv = new Float32Array(pa.count * 2);
    for (let i = 0; i < pa.count; i++) {
      const vx = pa.getX(i), vy = pa.getY(i), vz = pa.getZ(i);
      // 真实风化花岗岩/丹霞岩块：带微裂理棱面与水平层阶，克制青苔点缀，彻底告别光滑绿色软龟壳！
      const n1 = FG.fbm2(vx * 1.65 + seed, vz * 1.65 + seed * 1.7, 3, 7);
      const n2 = FG.noise2(vx * 2.8 + vy * 2.2, vz * 2.8 + seed, 19);
      const facet = 1.0 - 0.14 * Math.abs(n2 * 2 - 1);
      const strata = redTint ? (0.90 + 0.14 * Math.sin(vy * 9.5 + n1 * 2.6)) : (0.95 + 0.08 * Math.sin(vy * 6.4 + n1 * 2.0));
      const k = (0.82 + 0.24 * n1 + 0.08 * n2) * strata * facet;
      const flatY = vy > 0.42 ? 0.42 + (vy - 0.42) * 0.48 : vy;
      const x = vx * sx * k, y = flatY * sy * k, z = vz * sz * k;
      pa.setXYZ(i, x, y, z);
      uv[i * 2] = (Math.atan2(vz, vx) / (Math.PI * 2) + 0.5) * 2.4;
      uv[i * 2 + 1] = (vy * 0.5 + 0.5) * 2.0;
      const moss = smooth(clamp((vy - 0.46) / 0.34, 0, 1)) * smooth(clamp((n1 - 0.46) / 0.34, 0, 1));
      const wet = wetCollar ? smooth(clamp((0.36 - (y + sy * 0.06)) / 0.62, 0, 1)) : 0;
      let r = lerp(0.58, 0.84, n2), gr = lerp(0.58, 0.83, n2), b = lerp(0.55, 0.79, n2);
      if (redTint) {
        const stBand = 0.80 + 0.28 * Math.sin(vy * 10.5 + n2 * 2.8);
        r *= 1.48 * stBand; gr *= 0.78 * stBand; b *= 0.54 * stBand;
      }
      r = lerp(r, 0.26, moss * 0.52); gr = lerp(gr, 0.42, moss * 0.52); b = lerp(b, 0.20, moss * 0.52);
      const dk = 1 - 0.38 * wet;
      col[i * 3] = r * dk; col[i * 3 + 1] = gr * dk; col[i * 3 + 2] = b * dk;
    }
    g.setAttribute('color', new T.BufferAttribute(col, 3));
    g.setAttribute('uv', new T.BufferAttribute(uv, 2));
    g.computeVertexNormals();
    return g;
  }

  // 写实照片风苍松针叶枝片（对齐 flora3 照片林木画风，彻底替换低模绿蘑菇球！）
  let pineLeafMat, pineCardGeo;
  function getPineLeafMat() {
    if (pineLeafMat) return pineLeafMat;
    const S = 256, cv = document.createElement('canvas'); cv.width = S; cv.height = S;
    const g = cv.getContext('2d');
    g.clearRect(0, 0, S, S);
    const rnd = FG.rng(4917);
    // 中心深褐老松枝干 + 向四周呈扇状自然散射的细密针叶簇（低饱和真实松绿 #24341e → #485b37）
    g.strokeStyle = 'rgba(56, 44, 32, 0.85)';
    g.lineWidth = 5;
    g.beginPath(); g.moveTo(S * 0.5, S * 0.92); g.lineTo(S * 0.5, S * 0.38); g.stroke();
    for (let k = 0; k < 5; k++) {
      const a = -Math.PI * 0.85 + (k / 4) * Math.PI * 0.70;
      g.lineWidth = 2.6;
      g.beginPath(); g.moveTo(S * 0.5, S * 0.55);
      g.lineTo(S * 0.5 + Math.cos(a) * 66, S * 0.55 + Math.sin(a) * 58);
      g.stroke();
    }
    const tufts = 22;
    for (let t = 0; t < tufts; t++) {
      const ang = (t / tufts) * Math.PI * 2 + rnd() * 0.3;
      const dist = t < 6 ? 18 + rnd() * 28 : 42 + rnd() * 56;
      const cx = S * 0.5 + Math.cos(ang) * dist * 1.05;
      const cy = S * 0.50 + Math.sin(ang) * dist * 0.82;
      const nNeedles = 26 + ((rnd() * 14) | 0);
      for (let i = 0; i < nNeedles; i++) {
        const na = (i / nNeedles) * Math.PI * 2 + (rnd() - 0.5) * 0.3;
        const len = 12 + rnd() * 18;
        const shade = 0.65 + rnd() * 0.52;
        const r = Math.round(38 * shade + rnd() * 12);
        const gr = Math.round(58 * shade + rnd() * 16);
        const b = Math.round(32 * shade + rnd() * 10);
        g.strokeStyle = `rgba(${r},${gr},${b},${(0.74 + rnd() * 0.24).toFixed(2)})`;
        g.lineWidth = 1.6 + rnd() * 1.1;
        g.beginPath(); g.moveTo(cx, cy);
        g.lineTo(cx + Math.cos(na) * len, cy + Math.sin(na) * len * 0.88);
        g.stroke();
      }
    }
    const tex = new T.CanvasTexture(cv); tex.colorSpace = T.SRGBColorSpace;
    pineLeafMat = new T.MeshStandardMaterial({ map: tex, color: 0x9aa88c, roughness: 0.90, alphaTest: 0.34, side: T.DoubleSide, envMapIntensity: 0.20 });
    return pineLeafMat;
  }
  function getPineCardGeo() {
    if (pineCardGeo) return pineCardGeo;
    const g = new T.PlaneGeometry(1, 1, 3, 3);
    const pa = g.attributes.position;
    for (let i = 0; i < pa.count; i++) {
      const x = pa.getX(i), y = pa.getY(i);
      const r2 = x * x + y * y;
      // 微拱平展松盖枝片，俯仰各角度都有立体层次
      pa.setZ(i, 0.16 * (0.35 - r2));
    }
    g.rotateX(-Math.PI * 0.5);
    g.computeVertexNormals();
    pineCardGeo = g;
    return g;
  }
  function buildPineCanopy(rnd) {
    const grp = new T.Group(), mat = getPineLeafMat(), geo = getPineCardGeo();
    const vGeo = new T.PlaneGeometry(1, 1);
    const tiers = [
      [0.0, 2.7, 0.0, 3.8, 3.5], [-1.3, 3.0, 0.6, 2.8, 2.6], [1.4, 3.2, -0.5, 2.7, 2.5],
      [-0.4, 3.8, -0.4, 3.2, 3.0], [1.0, 4.1, 0.5, 2.5, 2.4],
      [-0.7, 4.7, 0.2, 2.4, 2.2], [0.2, 5.2, -0.1, 2.0, 1.9],
    ];
    for (const [x, y, z, sx, sz] of tiers) {
      // 水平蓬松松针枝片 + 竖向交叉冠层卡（确保低角度远眺崖顶古松与 flora3 照片林木一样饱满立体，绝不成扁黑横杠！）
      for (let k = 0; k < 2; k++) {
        const m = new T.Mesh(geo, mat);
        m.position.set(x + (rnd() - 0.5) * 0.35, y + k * 0.22, z + (rnd() - 0.5) * 0.35);
        m.scale.set(sx * (0.9 + rnd() * 0.2), 1, sz * (0.9 + rnd() * 0.2));
        m.rotation.set((rnd() - 0.5) * 0.38 + (k ? 0.24 : -0.16), rnd() * 6.28, (rnd() - 0.5) * 0.32);
        grp.add(m);
      }
      const vm = new T.Mesh(vGeo, mat);
      vm.position.set(x, y + 0.45, z);
      vm.scale.set(sx * 0.85, sx * 0.52, 1);
      vm.rotation.y = rnd() * 3.14;
      grp.add(vm);
    }
    return grp;
  }

  // 江南临水垂柳（完全对齐 flora3 照片扫描写实林木画风：低饱和自然橄榄柳绿 + 温润灰褐裂纹老柳皮 + 柔和空气透视，零荧光绿/零黑棍割裂感！）
  let willowLeafMat;
  function getWillowLeafMat() {
    if (willowLeafMat) return willowLeafMat;
    const S = 256, cv = document.createElement('canvas'); cv.width = S; cv.height = S;
    const g = cv.getContext('2d');
    g.clearRect(0, 0, S, S);
    const rnd = FG.rng(6123);
    // 1) 拱形上缘柔和蓬松柳冠剪影（完全采用真实照片写实橄榄柳绿 #4d5f39 → #758657，与 flora3 照片林浑然一体！）
    for (let s = 0; s < 30; s++) {
      const u = (s + 0.5) / 30;
      const arch = Math.sin(u * Math.PI);
      const x0 = 16 + u * (S - 32) + (rnd() - 0.5) * 8;
      const yStart = 10 + (1 - arch) * 62 + rnd() * 16;
      const len = (96 + arch * 132) * (0.74 + rnd() * 0.34);
      const sway = (u - 0.5) * 20 + (rnd() - 0.5) * 16;
      g.strokeStyle = 'rgba(72, 82, 54, 0.65)';
      g.lineWidth = 1.0;
      g.beginPath(); g.moveTo(x0, yStart);
      g.quadraticCurveTo(x0 + sway * 0.55, yStart + len * 0.5, x0 + sway, Math.min(S - 4, yStart + len));
      g.stroke();
      const step = 5.0 + rnd() * 2.5;
      for (let d = 3; d < len; d += step) {
        const f = d / len;
        const bx = x0 + sway * (f * 0.9 + 0.1 * Math.sin(f * 3.14));
        const by = yStart + d;
        if (by > S - 3) break;
        const side = (((d / step) | 0) & 1) ? 1 : -1;
        // 真实照片低饱和自然柳绿（顶部深灰橄榄、中梢淡雅灰绿微暖，彻底告别高饱和荧光卡通绿！）
        const rC = Math.round(lerp(66, 108, f) + (rnd() - 0.5) * 14);
        const gC = Math.round(lerp(82, 122, f) + (rnd() - 0.5) * 14);
        const bC = Math.round(lerp(52, 74, f) + (rnd() - 0.5) * 10);
        const aC = (0.72 + rnd() * 0.24) * (1 - 0.30 * f * f);
        g.fillStyle = `rgba(${rC},${gC},${bC},${aC.toFixed(2)})`;
        const lw = 4.8 + rnd() * 3.2, lh = 1.25 + rnd() * 0.75;
        g.beginPath();
        g.ellipse(bx + side * (2.4 + rnd() * 2.2), by, lw, lh, side * (0.74 + rnd() * 0.35), 0, Math.PI * 2);
        g.fill();
      }
    }
    const tex = new T.CanvasTexture(cv); tex.colorSpace = T.SRGBColorSpace;
    willowLeafMat = new T.MeshStandardMaterial({ map: tex, color: 0xa2ae8e, roughness: 0.88, alphaTest: 0.34, side: T.DoubleSide, envMapIntensity: 0.22 });
    return willowLeafMat;
  }

  let willowBarkMat, willowDrapeGeo;
  function getWillowDrapeGeo() {
    if (willowDrapeGeo) return willowDrapeGeo;
    const g = new T.PlaneGeometry(1, 1, 3, 6);
    const pa = g.attributes.position;
    for (let i = 0; i < pa.count; i++) {
      const vx = pa.getX(i), vy = pa.getY(i);
      const f = 0.5 - vy;
      const archOut = Math.sin(f * Math.PI * 0.85) * 0.22 - vx * vx * 0.18;
      pa.setXYZ(i, vx * (0.78 + 0.34 * Math.sin(f * Math.PI)), vy, archOut);
    }
    g.computeVertexNormals();
    willowDrapeGeo = g;
    return g;
  }

  function buildWeepingWillow(barkM, rnd, leanDir) {
    if (!willowBarkMat) {
      // 真实风化灰褐粗皮老柳干（与 flora3 照片扫描树干同色温亮度，绝非死黑圆柱棍！）
      willowBarkMat = new T.MeshStandardMaterial({ map: sharedBark.map, normalMap: sharedBark.normalMap, color: 0x9c9282, roughness: 0.94, envMapIntensity: 0.24 });
    }
    const grp = new T.Group(), leafM = getWillowLeafMat(), dGeo = getWillowDrapeGeo();
    const ang = leanDir != null ? leanDir : rnd() * 6.28;
    const lean = 1.05 + rnd() * 0.85, H = 4.2 + rnd() * 1.4;
    // 自然弯曲多节沧桑老柳干 + 根盘微展 + 一支侧倾老杈（真实古柳形态，不再像单根光滑黑棍！）
    const trunkPts = [
      new T.Vector3(0, -0.45, 0),
      new T.Vector3(Math.cos(ang) * lean * 0.25, H * 0.30, Math.sin(ang) * lean * 0.25),
      new T.Vector3(Math.cos(ang + 0.22) * lean * 0.68, H * 0.68, Math.sin(ang + 0.22) * lean * 0.68),
      new T.Vector3(Math.cos(ang) * lean, H, Math.sin(ang) * lean),
    ];
    const tCurve = new T.CatmullRomCurve3(trunkPts);
    const tGeo = new T.TubeGeometry(tCurve, 9, 0.24, 7, false);
    const tp = tGeo.attributes.position;
    for (let i = 0; i < tp.count; i++) {
      const f = clamp((tp.getY(i) + 0.45) / (H + 0.45), 0, 1);
      const ct = tCurve.getPoint(f), tap = lerp(1.52, 0.42, Math.pow(f, 0.70));
      const gnarled = 1 + 0.08 * Math.sin(f * 18 + tp.getX(i) * 9);
      tp.setXYZ(i, ct.x + (tp.getX(i) - ct.x) * tap * gnarled, tp.getY(i), ct.z + (tp.getZ(i) - ct.z) * tap * gnarled);
    }
    tGeo.computeVertexNormals();
    grp.add(new T.Mesh(tGeo, willowBarkMat));

    // 7 根 360° 伞形错落老枝 + 柔和羽叶垂幕（与周围照片林带色调、通透度、雾气融合完全一致！）
    const topP = trunkPts[3];
    for (let b = 0; b < 7; b++) {
      const ba = ang + (b / 7) * Math.PI * 2 + (rnd() - 0.5) * 0.42;
      const bl = 1.9 + rnd() * 1.5, bh = 1.1 + rnd() * 1.2;
      const startF = 0.72 + (b % 3) * 0.10;
      const p0 = tCurve.getPoint(startF);
      const p1 = p0.clone().add(new T.Vector3(Math.cos(ba) * bl * 0.55, bh * 0.92, Math.sin(ba) * bl * 0.55));
      const p2 = p0.clone().add(new T.Vector3(Math.cos(ba) * bl, bh * 0.34, Math.sin(ba) * bl));
      const bCurve = new T.CatmullRomCurve3([p0, p1, p2]);
      grp.add(new T.Mesh(new T.TubeGeometry(bCurve, 5, 0.072, 5, false), willowBarkMat));
      for (let c = 0; c < 4; c++) {
        const cf = 0.25 + (c / 3) * 0.75;
        const cp = bCurve.getPoint(cf);
        const dropW = 1.85 + rnd() * 0.90;
        const dropH = (2.0 + cf * 1.65) + rnd() * 1.15;
        const drape = new T.Mesh(dGeo, leafM);
        drape.scale.set(dropW, dropH, dropW * 0.7);
        drape.position.set(cp.x + (rnd() - 0.5) * 0.5, cp.y - dropH * 0.36 + (1 - cf) * 0.35, cp.z + (rnd() - 0.5) * 0.5);
        drape.rotation.y = ba + (c - 1.5) * 0.75 + (rnd() - 0.5) * 0.4;
        drape.rotation.x = 0.08 + rnd() * 0.14;
        grp.add(drape);
      }
    }
    for (let k = 0; k < 4; k++) {
      const cap = new T.Mesh(dGeo, leafM);
      cap.scale.set(2.5 + rnd() * 0.8, 2.1 + rnd() * 0.6, 1.8);
      cap.position.set(topP.x + (rnd() - 0.5) * 0.9, topP.y + 0.50 + rnd() * 0.5, topP.z + (rnd() - 0.5) * 0.9);
      cap.rotation.y = (k / 4) * Math.PI + rnd() * 0.4;
      grp.add(cap);
    }
    return grp;
  }

  // 真实赤水丹霞层状绝壁（锐利水平红砂岩沉积阶 + 垂直节理裂隙 + 自然缓接山坡，彻底消除对称棕色橡皮泥圆疙瘩！）
  function buildDanxiaCliffWall(w, h, d, seed) {
    const g = new T.BoxGeometry(w, h, d, 18, 22, 6);
    const pa = g.attributes.position, col = new Float32Array(pa.count * 3);
    for (let i = 0; i < pa.count; i++) {
      const vx = pa.getX(i), vy = pa.getY(i), vz = pa.getZ(i);
      const nx = vx / (w * 0.5), ny = vy / (h * 0.5), nz = vz / (d * 0.5);
      const nBig = FG.fbm2(vx * 0.065 + seed, vy * 0.050 + seed * 1.3, 3, 17);
      const nFine = FG.noise2(vx * 0.24 + seed, vy * 0.18 + seed * 0.7, 29);
      const fissure = Math.abs(FG.noise2(vx * 0.16 + seed * 2.1, vy * 0.03 + seed, 43) * 2 - 1);
      // 真实赤水丹霞阶梯水平岩层（阶面硬朗外挑 + 凹槽深暗阴影）+ 垂直节理崩裂沟
      const rawStep = Math.sin(vy * 0.78 + nBig * 2.8);
      const ledge = Math.sign(rawStep) * Math.pow(Math.abs(rawStep), 0.62) * 1.15 + Math.sin(vy * 1.9 + nFine * 1.6) * 0.36;
      const crackIn = smooth(clamp((0.28 - fissure) / 0.26, 0, 1)) * 2.1;
      // 顶部不对称崎岖岩脊并顺后坡自然埋入山体，两侧柔和楔入地形绝不悬空成圆团！
      const topRidge = ny > 0.35 ? (nBig - 0.45) * h * 0.18 - Math.pow(Math.abs(nx), 2.4) * h * 0.14 : 0;
      const backSink = nz < 0 ? Math.abs(nz) * 3.5 : 0;
      const sideBlend = 1 - 0.18 * Math.pow(Math.abs(nx), 2.2);
      // 崖底顺势外展稳稳扎入山脚与水面（真实丹霞麓坡岩基，绝不出现底部倒悬空洞露绿坡！）
      const baseFlare = smooth(clamp((-ny - 0.32) / 0.68, 0, 1));
      const x = vx * (1 - 0.12 * smooth(clamp((ny - 0.35) / 0.65, 0, 1)) + 0.16 * baseFlare) + (nBig - 0.5) * 2.4;
      const y = vy + topRidge + (nFine - 0.5) * 1.1 - baseFlare * 2.6;
      const z = vz * sideBlend + (nz > 0 ? (ledge * 1.45 - crackIn + (nBig - 0.5) * 3.4 + baseFlare * 3.8) : -backSink);
      pa.setXYZ(i, x, y, z);
      // 真实赤水丹霞色谱（线性 RGB：赤褐/赭红/暗铁灰层理 + 裂隙暗缝 + 崖顶/湿阶苍翠苔蕨）
      const band = 0.64 + 0.44 * (0.5 + 0.5 * Math.sin(vy * 0.85 + nBig * 3.4));
      const darkFissure = 1 - 0.52 * smooth(clamp((0.28 - fissure) / 0.26, 0, 1));
      const mossTop = smooth(clamp((ny - 0.56) / 0.36, 0, 1)) * (0.65 + 0.35 * nFine);
      const mossLedge = smooth(clamp((ledge - 0.55) / 0.45, 0, 1)) * (0.42 + 0.38 * nBig) * (1 - smooth(clamp((-ny - 0.45) / 0.4, 0, 1)));
      const moss = clamp(mossTop + mossLedge, 0, 0.90);
      const wet = smooth(clamp((-ny - 0.50) / 0.48, 0, 1));
      let r = 0.58 * band * (0.82 + 0.28 * nFine) * darkFissure;
      let gr = 0.24 * band * (0.82 + 0.28 * nFine) * darkFissure;
      let b = 0.14 * band * (0.82 + 0.28 * nFine) * darkFissure;
      r = lerp(r, 0.12, moss);
      gr = lerp(gr, 0.23, moss);
      b = lerp(b, 0.09, moss);
      const dk = 1 - 0.36 * wet;
      col[i * 3] = r * dk; col[i * 3 + 1] = gr * dk; col[i * 3 + 2] = b * dk;
    }
    g.setAttribute('color', new T.BufferAttribute(col, 3));
    g.computeVertexNormals();
    return g;
  }

  // 粉墙黛瓦传统江南白灰墙纹理（温润陈年米灰粉墙 + 檐下雨水暗痕 + 墙基水渍青苔，告别刺眼刷白新房！）
  function makePlasterWallTex() {
    const S = 256, cv = document.createElement('canvas'); cv.width = cv.height = S;
    const g = cv.getContext('2d');
    const gr = g.createLinearGradient(0, 0, 0, S);
    gr.addColorStop(0, '#c8c3b8'); gr.addColorStop(0.14, '#dfdad0'); gr.addColorStop(0.68, '#d5cfc2'); gr.addColorStop(0.86, '#a5a192'); gr.addColorStop(1, '#686b5c');
    g.fillStyle = gr; g.fillRect(0, 0, S, S);
    const rnd = FG.rng(3311);
    for (let i = 0; i < 460; i++) {
      const x = rnd() * S, y = rnd() * S, r = 4 + rnd() * 22;
      g.fillStyle = y > S * 0.68 ? `rgba(66, 74, 54, ${0.04 + rnd() * 0.06})` : `rgba(126, 120, 108, ${0.025 + rnd() * 0.045})`;
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
    // 江南烟雨竖向微暗雨渍
    for (let i = 0; i < 38; i++) {
      const x = rnd() * S, len = 28 + rnd() * 90;
      g.strokeStyle = `rgba(88, 86, 78, ${0.04 + rnd() * 0.06})`;
      g.lineWidth = 1.5 + rnd() * 3.5;
      g.beginPath(); g.moveTo(x, 0); g.lineTo(x + (rnd() - 0.5) * 4, len); g.stroke();
    }
    const t = new T.CanvasTexture(cv); t.colorSpace = T.SRGBColorSpace; t.wrapS = T.RepeatWrapping; t.wrapT = T.ClampToEdgeWrapping;
    return t;
  }

  // 可复用点亮灯笼数组（夜晚/晨昏/雾雨同步点亮闪烁）
  const lamps = [];
  let sharedHalo, sharedMist, sharedAshlar, sharedBark, sharedRoof, sharedPlaster;

  function addLampGlow(parent, x, y, z, radius, h, maxInt, maxHalo, pulse, skipSet) {
    const mat = new T.MeshStandardMaterial({ color: 0xffe4aa, emissive: 0xff9a38, emissiveIntensity: 0.25, roughness: 0.32 });
    const mesh = new T.Mesh(new T.CylinderGeometry(radius, radius * 0.94, h, 8), mat);
    mesh.position.set(x, y, z); parent.add(mesh);
    if (skipSet) skipSet.add(mesh);
    // 不在地标 Group 内各自建 PointLight（否则地标距离剔除会改变全场景 NUM_POINT_LIGHTS，引发 1.4–2.9 s 着色器重编译冻结！）
    // 改由挂在 R3.scene 根部的单盏常驻 W.sharedLamp 实时跟随距离玩家最近的亮灯地标，全湖恒定 NUM_POINT_LIGHTS === 3！
    const halo = new T.Sprite(new T.SpriteMaterial({ map: sharedHalo, color: 0xffb866, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false, fog: false }));
    halo.position.set(x, y, z); halo.scale.setScalar(maxHalo || 1.4); parent.add(halo);
    lamps.push({ mesh, halo, wp: new T.Vector3(), maxInt: maxInt || 0, maxHalo: maxHalo || 1.4, pulse: pulse || 0 });
    return mesh;
  }

  // ---------- 1. 十里荷湾（正宗西湖盾状波浪荷叶 + 独立翠绿微弯荷梗 + 雕塑级柔和粉白重瓣荷花 + 采莲残栈）----------
  // 真实荷花盾状圆叶（Nelumbo nucifera 绝无睡莲 V 形缺口！波浪起伏柔裙边 + 内凹叶脐，叶柄独立用绿梗材质绝不染黄！）
  function buildLotusLeafGeo(radius, cupDepth, waveAmp, stemH) {
    const NR = 6, NA = 32;
    const pos = [], uv = [], idx = [];
    const topY = stemH || 0;
    // 叶脐中心微微下凹
    pos.push(0, topY - cupDepth * 0.42, 0);
    uv.push(0.5, 0.5);
    for (let r = 1; r <= NR; r++) {
      const rf = r / NR;
      for (let i = 0; i <= NA; i++) {
        const u = i / NA, a = u * Math.PI * 2;
        // 真实荷叶天然 9 瓣波浪褶皱裙边（中央平展微凹、外缘柔美高低起伏，绝非僵硬平圆盘！）
        const ruffle = (Math.sin(a * 6 + 0.3) * 0.55 + Math.cos(a * 9 - 0.7) * 0.30 + Math.sin(a * 13 + 1.1) * 0.15) * waveAmp * Math.pow(rf, 1.8);
        const rad = radius * rf * (1 + 0.055 * Math.sin(a * 5 + 0.4) + 0.025 * Math.cos(a * 8));
        // 真实浅漏斗荷叶剖面：中段轻仰、最外沿柔顺下垂/波浪微卷
        const cup = (Math.pow(rf, 1.35) - 0.30 * Math.pow(rf, 3.2) - 0.18) * cupDepth;
        const y = topY + cup + ruffle;
        pos.push(Math.cos(a) * rad, y, Math.sin(a) * rad);
        uv.push(0.5 + Math.cos(a) * rf * 0.47, 0.5 + Math.sin(a) * rf * 0.47);
      }
    }
    const stride = NA + 1;
    for (let i = 0; i < NA; i++) idx.push(0, 1 + i + 1, 1 + i);
    for (let r = 1; r < NR; r++) {
      const b0 = 1 + (r - 1) * stride, b1 = 1 + r * stride;
      for (let i = 0; i < NA; i++) idx.push(b0 + i, b0 + i + 1, b1 + i, b0 + i + 1, b1 + i + 1, b1 + i);
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }

  // 独立翠绿微弯自然荷梗几何（专供立叶叶柄与荷花/花苞花梗复用，与粉红花瓣材质 100% 物理分离，昼夜皆为纯正自然绿荷梗！）
  function buildLotusStemGeo(stemH, rBot, rTop, bendAmp) {
    const NS = 6, NK = 5;
    const pos = [], idx = [];
    for (let k = 0; k <= NK; k++) {
      const fy = k / NK, y = lerp(-0.14, stemH, fy);
      const leanX = Math.sin(fy * Math.PI * 0.85) * (bendAmp || 0.038);
      const leanZ = Math.sin(fy * Math.PI) * (bendAmp || 0.038) * 0.35;
      const rad = lerp(rBot || 0.0115, rTop || 0.0085, fy);
      for (let j = 0; j < NS; j++) {
        const a = (j / NS) * Math.PI * 2;
        pos.push(leanX + Math.cos(a) * rad, y, leanZ + Math.sin(a) * rad);
      }
    }
    for (let k = 0; k < NK; k++) for (let j = 0; j < NS; j++) {
      const j2 = (j + 1) % NS, a = k * NS + j, b = k * NS + j2, c = a + NS, d = b + NS;
      idx.push(a, c, b, b, c, d);
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }

  // 雕塑级纯花冠荷花几何（仅含自然奶白→西湖胭脂粉渐变勺形花瓣 + 金黄花蕊 + 嫩绿小莲蓬，花梗已独立分离永不泛红！）
  function buildSculptedLotusGeo(isBud) {
    const pos = [], col = [], idx = [];
    const addPetal = (ringYaw, tilt, len, wid, cup, cBase, cTip, yOff, ox, oz) => {
      const rows = [
        [0.0, 0.24, 0.00],
        [0.36, 0.94, cup * 0.95],
        [0.74, 0.82, cup],
        [1.00, 0.04, cup * 0.14],
      ];
      const base = pos.length / 3;
      const cy = Math.cos(ringYaw), sy = Math.sin(ringYaw), ct = Math.cos(tilt), st = Math.sin(tilt);
      for (let r = 0; r < rows.length; r++) {
        const [v, wf, cf] = rows[r];
        const l = v * len, hw = wf * wid * 0.5;
        const cr = lerp(cBase[0], cTip[0], Math.pow(v, 0.85));
        const cg = lerp(cBase[1], cTip[1], Math.pow(v, 0.85));
        const cb = lerp(cBase[2], cTip[2], Math.pow(v, 0.85));
        for (let s = -1; s <= 1; s++) {
          const lx = s * hw;
          const lz = cf * (1 - s * s * 0.78);
          const ly = l;
          const ry = ly * ct - lz * st + yOff;
          const rz = ly * st + lz * ct + 0.015;
          const wx = lx * cy + rz * sy + ox, wz = -lx * sy + rz * cy + oz;
          pos.push(wx, ry, wz);
          col.push(cr, cg, cb);
        }
      }
      for (let r = 0; r < 3; r++) {
        const a = base + r * 3, b = a + 3;
        idx.push(a, a + 1, b, a + 1, b + 1, b, a + 1, a + 2, b + 1, a + 2, b + 2, b + 1);
      }
    };

    const stemH = isBud ? 0.58 : 0.66;
    const tipOx = Math.sin(0.85 * Math.PI) * 0.034, tipOz = 0;
    // 顶部青绿萼片托底（真实线性 RGB，自然衔接独立翠绿花梗）
    for (let k = 0; k < 4; k++) {
      addPetal((k / 4) * Math.PI * 2 + 0.3, 1.35, 0.046, 0.030, 0.010, [0.06, 0.14, 0.035], [0.09, 0.20, 0.045], stemH - 0.006, tipOx, tipOz);
    }

    // 真实西湖红莲线性 RGB 配色（sRGB 奶白/胭脂粉准确换算至线性空间：白日清新柔美，午夜呈自然沉静月下暗粉绝不发荧光！）
    // 并且花冠按真实植物学 22–26 cm 比例雕琢，亭亭玉立于 55–70 cm 大立叶丛间！
    if (isBud) {
      for (let k = 0; k < 6; k++) {
        addPetal((k / 6) * Math.PI * 2, 0.18, 0.120, 0.066, 0.028, [0.46, 0.39, 0.34], [0.44, 0.068, 0.125], stemH, tipOx, tipOz);
      }
    } else {
      for (let k = 0; k < 8; k++) {
        addPetal((k / 8) * Math.PI * 2, 1.04, 0.132, 0.076, 0.025, [0.54, 0.45, 0.42], [0.48, 0.088, 0.155], stemH, tipOx, tipOz);
      }
      for (let k = 0; k < 7; k++) {
        addPetal(((k + 0.5) / 7) * Math.PI * 2, 0.65, 0.120, 0.068, 0.026, [0.58, 0.49, 0.46], [0.50, 0.115, 0.195], stemH + 0.007, tipOx, tipOz);
      }
      for (let k = 0; k < 6; k++) {
        addPetal((k / 6) * Math.PI * 2 + 0.2, 0.32, 0.098, 0.056, 0.023, [0.58, 0.48, 0.24], [0.52, 0.165, 0.245], stemH + 0.012, tipOx, tipOz);
      }
      // 嫩绿中央小莲蓬 + 暖金雄蕊环
      const pb = pos.length / 3, NP = 8;
      pos.push(tipOx, stemH + 0.052, tipOz); col.push(0.24, 0.32, 0.05);
      for (let j = 0; j < NP; j++) {
        const a = (j / NP) * Math.PI * 2;
        pos.push(tipOx + Math.cos(a) * 0.032, stemH + 0.048, tipOz + Math.sin(a) * 0.032); col.push(0.62, 0.36, 0.025);
        pos.push(tipOx + Math.cos(a) * 0.016, stemH + 0.012, tipOz + Math.sin(a) * 0.016); col.push(0.11, 0.19, 0.03);
      }
      for (let j = 0; j < NP; j++) {
        const j2 = (j + 1) % NP, t0 = pb + 1 + j * 2, t1 = pb + 1 + j2 * 2;
        idx.push(pb, t1, t0, t0, t1, t0 + 1, t1, t1 + 1, t0 + 1);
      }
    }

    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }

  // 春季初露嫩卷荷尖几何（「小荷才露尖尖角」：真实线性 RGB 橄榄青与微红铜边卷叶芽尖，纤细柔弯，绝非亮荧光绿方块！）
  function buildLotusShootGeo() {
    const pos = [], col = [], idx = [];
    const NS = 6, NK = 8;
    const base = 0;
    for (let k = 0; k <= NK; k++) {
      const f = k / NK;
      const y = lerp(-0.14, 0.32, f);
      const lean = Math.sin(f * Math.PI * 0.78) * 0.048 + f * f * 0.024;
      const rad = f < 0.52 ? lerp(0.0068, 0.0056, f / 0.52) : (0.0058 + Math.sin(((f - 0.52) / 0.48) * Math.PI) * 0.0125) * (1 - 0.88 * Math.pow(Math.max(0, (f - 0.74) / 0.26), 1.3));
      // 准确线性 RGB：下段暗橄榄绿茎 → 上段春嫩青褐微带古铜边卷叶尖
      const cr = lerp(0.055, 0.185, f), cg = lerp(0.115, 0.235, f), cb = lerp(0.028, 0.052, f);
      for (let s = 0; s <= NS; s++) {
        const a = (s / NS) * Math.PI * 2;
        pos.push(lean + Math.cos(a) * rad, y, Math.sin(a) * rad);
        col.push(cr, cg, cb);
      }
    }
    const stride = NS + 1;
    for (let k = 0; k < NK; k++) for (let s = 0; s < NS; s++) {
      const a = base + k * stride + s, b = a + 1, c = a + stride, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
    g.setIndex(idx); g.computeVertexNormals();
    return g;
  }

  // 秋冬老熟莲蓬几何（「留得枯荷听雨声」：低垂微折枯茎 + 倒圆台莲蓬头与莲子顶面）
  function buildLotusPodGeo() {
    const pos = [], col = [], idx = [];
    const NS = 6, NK = 6;
    const stemH = 0.74;
    for (let k = 0; k <= NK; k++) {
      const f = k / NK;
      const y = lerp(-0.10, stemH, f);
      const bend = Math.sin(f * Math.PI * 0.9) * 0.09 + f * f * 0.08;
      const rad = lerp(0.011, 0.008, f);
      for (let s = 0; s <= NS; s++) {
        const a = (s / NS) * Math.PI * 2;
        pos.push(bend + Math.cos(a) * rad, y, Math.sin(a) * rad);
        col.push(0.28, 0.25, 0.13);
      }
    }
    const stride = NS + 1;
    for (let k = 0; k < NK; k++) for (let s = 0; s < NS; s++) {
      const a = k * stride + s, b = a + 1, c = a + stride, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    // 莲蓬倒锥托（微微俯垂）
    const pBase = pos.length / 3, PN = 8, px0 = 0.11, py0 = stemH - 0.02;
    const rings = [[0, 0.012, 0.34, 0.30, 0.14], [0.055, 0.068, 0.42, 0.34, 0.14], [0.072, 0.064, 0.24, 0.20, 0.10], [0.072, 0.004, 0.16, 0.14, 0.08]];
    for (let r = 0; r < rings.length; r++) {
      const [dy, rad, cr, cg, cb] = rings[r];
      for (let s = 0; s <= PN; s++) {
        const a = (s / PN) * Math.PI * 2;
        const lx = Math.cos(a) * rad, ly = dy, lz = Math.sin(a) * rad;
        // 莲蓬微前倾 28°
        pos.push(px0 + lx * 0.88 + ly * 0.47, py0 + ly * 0.88 - lx * 0.47, lz);
        col.push(cr, cg, cb);
      }
    }
    const ps = PN + 1;
    for (let r = 0; r < rings.length - 1; r++) for (let s = 0; s < PN; s++) {
      const a = pBase + r * ps + s, b = a + 1, c = a + ps, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
    g.setIndex(idx); g.computeVertexNormals();
    return g;
  }

  let lotusSeasonState = null, lastLotusSeason = '';
  const lotusBoatU = { uBoatPos: { value: new T.Vector3(0, 0, 9999) }, uBoatFwd: { value: new T.Vector2(0, -1) } };
  function applyLotusSeason(seasonId) {
    if (!lotusSeasonState || seasonId === lastLotusSeason) return;
    lastLotusSeason = seasonId;
    const s = lotusSeasonState;
    // 用 InstancedMesh.count = 0 隐藏（保持 .visible=true，确保开屏预编译后全年四季切换 0 ms 零着色器重编译！）
    if (seasonId === 'spring') {
      // 春：小荷才露尖尖角——嫩绿小浮叶 + 初露卷叶荷尖，绝无盛夏大荷花！
      s.springPadIM.count = s.nSpringPad;
      s.shootIM.count = s.nShoot;
      s.padIM.count = 0;
      s.tallIM.count = 0;
      s.tallStemIM.count = 0;
      s.bloomIM.count = 0;
      s.bloomStemIM.count = 0;
      s.budIM.count = 0;
      s.budStemIM.count = 0;
      s.podIM.count = 0;
      s.springPadMat.color.setHex(0x98b470);
      s.accentMat.color.setHex(0xffffff);
      if (s.reedMat) s.reedMat.color.setHex(0x88a268);
      if (willowLeafMat) willowLeafMat.color.setHex(0x9eaa86);
    } else if (seasonId === 'summer') {
      // 夏：接天莲叶无穷碧，映日荷花别样红——田田大荷叶 + 独立绿梗托起粉荷花苞（绝无红杆子！）
      s.springPadIM.count = 0;
      s.shootIM.count = 0;
      s.padIM.count = s.nPad;
      s.tallIM.count = s.nTall;
      s.tallStemIM.count = s.nTall;
      s.bloomIM.count = s.nBloom;
      s.bloomStemIM.count = s.nBloom;
      s.budIM.count = s.nBud;
      s.budStemIM.count = s.nBud;
      s.podIM.count = 0;
      s.padMat.color.setHex(0xffffff);
      s.stemMat.color.setHex(0x4a6434);
      if (s.reedMat) s.reedMat.color.setHex(0x7c965c);
      if (willowLeafMat) willowLeafMat.color.setHex(0x889872);
    } else if (seasonId === 'autumn') {
      // 秋：秋水残荷——荷花谢尽，莲叶泛黄微卷，85 株成熟金褐莲蓬随风摇曳！
      s.springPadIM.count = 0;
      s.shootIM.count = 0;
      s.padIM.count = Math.round(s.nPad * 0.65);
      s.tallIM.count = Math.round(s.nTall * 0.55);
      s.tallStemIM.count = Math.round(s.nTall * 0.55);
      s.bloomIM.count = 0;
      s.bloomStemIM.count = 0;
      s.budIM.count = 0;
      s.budStemIM.count = 0;
      s.podIM.count = s.nPod;
      s.padMat.color.setHex(0xb8964e);
      s.stemMat.color.setHex(0x6e6036);
      s.accentMat.color.setHex(0xc8aa64);
      if (s.reedMat) s.reedMat.color.setHex(0xb89a5c);
      if (willowLeafMat) willowLeafMat.color.setHex(0xb8a05e);
    } else {
      // 冬：枯荷听雪——绿叶凋尽，唯余稀疏深褐枯枝残蓬立于寒水！
      s.springPadIM.count = 0;
      s.shootIM.count = 0;
      s.padIM.count = 0;
      s.tallIM.count = 0;
      s.tallStemIM.count = 0;
      s.bloomIM.count = 0;
      s.bloomStemIM.count = 0;
      s.budIM.count = 0;
      s.budStemIM.count = 0;
      s.podIM.count = Math.round(s.nPod * 0.52);
      s.accentMat.color.setHex(0x7c6a58);
      if (s.reedMat) s.reedMat.color.setHex(0x8e8474);
      if (willowLeafMat) willowLeafMat.color.setHex(0x7c786c);
    }
  }

  function buildLotusCove(cx, cz) {
    const grp = new T.Group(), rnd = FG.rng(8811), land = FG.land, skip = new Set();
    const leafPBR = makeLotusLeafPBR();
    // 3A 级绒面疏水荷叶/荷花/荷梗材质：
    // 1) 顶点着色器按株根实时感知乌篷船位姿，船过荷丛时整株荷叶/荷梗柔顺向船舷外侧分开并微伏，100% 杜绝荷叶穿船头与穿抄网！
    // 2) 片元着色器保留哑光防塑料白边 + 日光穿透叶片/花瓣的次表面透光（夜间自动归零）！
    const addLotusShader = (mat, tintVec, key) => {
      mat.onBeforeCompile = (sh) => {
        sh.uniforms.uBoatPos = lotusBoatU.uBoatPos;
        sh.uniforms.uBoatFwd = lotusBoatU.uBoatFwd;
        sh.vertexShader = 'uniform vec3 uBoatPos; uniform vec2 uBoatFwd;\n' + sh.vertexShader.replace('#include <project_vertex>', `
          vec4 mvPosition = vec4( transformed, 1.0 );
          #ifdef USE_INSTANCING
            mvPosition = instanceMatrix * mvPosition;
          #endif
          vec4 wpLotus = modelMatrix * mvPosition;
          {
            #ifdef USE_INSTANCING
              vec2 instXZ = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xz;
            #else
              vec2 instXZ = wpLotus.xz;
            #endif
            vec2 dB = instXZ - uBoatPos.xz;
            if (dot(dB, dB) < 25.0) {
              vec2 bf = uBoatFwd, br = vec2(-bf.y, bf.x);
              float lz = dot(dB, bf), lx = dot(dB, br);
              float inLen = smoothstep(-3.05, -2.05, lz) * smoothstep(3.25, 2.10, lz);
              float sideHalf = mix(1.78, 1.28, smoothstep(0.55, 2.65, lz));
              float pushK = smoothstep(sideHalf, 0.15, abs(lx)) * inLen;
              if (pushK > 0.001) {
                float sgn = lx >= 0.0 ? 1.0 : -1.0;
                float hK = clamp((wpLotus.y + 0.10) / 0.52, 0.28, 1.20);
                wpLotus.xz += br * (sgn * pushK * 1.32 * hK);
                wpLotus.y -= pushK * (0.46 * hK + 0.14);
              }
            }
          }
          mvPosition = viewMatrix * wpLotus;
          gl_Position = projectionMatrix * mvPosition;
        `);
        if (tintVec && FG.sky3 && FG.sky3.u) {
          sh.uniforms.uSunDir = FG.sky3.u.uSunDir;
          sh.uniforms.uSunCol = FG.sky3.u.uSunCol;
          sh.uniforms.uSunVis = FG.sky3.u.uSunVis;
          sh.fragmentShader = 'uniform vec3 uSunDir, uSunCol; uniform float uSunVis;\n' + sh.fragmentShader
            .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
              vec3 lView = normalize((viewMatrix * vec4(uSunDir, 0.)).xyz);
              float backL = pow(clamp(dot(normalize(vViewPosition), -lView), 0., 1.), 2.4);
              float wrapL = clamp(dot(normal, lView) * 0.5 + 0.5, 0., 1.);
              reflectedLight.directDiffuse += diffuseColor.rgb * uSunCol * ${tintVec} * (backL * 0.54 + wrapL * 0.15) * uSunVis;
            `);
        }
      };
      mat.customProgramCacheKey = () => key;
    };
    const padMat = new T.MeshStandardMaterial({
      map: leafPBR.map, normalMap: leafPBR.normalMap, normalScale: new T.Vector2(0.55, 0.55),
      color: 0xffffff, roughness: 0.78, metalness: 0.0, side: T.DoubleSide, envMapIntensity: 0.24,
    });
    addLotusShader(padMat, 'vec3(0.78, 1.18, 0.35)', 'lotus_pad_boat_sss');
    const springPadMat = padMat.clone();
    addLotusShader(springPadMat, 'vec3(0.78, 1.18, 0.35)', 'lotus_pad_boat_sss');
    // 独立纯正翠绿哑光荷梗材质（专供立叶柄与花梗使用，绝对不会变成红色/粉色/亮黄色！）
    const stemMat = new T.MeshStandardMaterial({
      color: 0x4a6434, roughness: 0.86, metalness: 0.0, envMapIntensity: 0.18,
    });
    addLotusShader(stemMat, null, 'lotus_stem_boat');
    // 正宗西湖盾状无缺口大荷叶：浮叶轻波展平，挺水立叶 55–75 cm 伞状成片密集簇拥（「接天莲叶无穷碧」！）
    const padGeo = buildLotusLeafGeo(0.36, 0.022, 0.018, 0);
    const tallLeafGeo = buildLotusLeafGeo(0.40, 0.075, 0.040, 0.48);
    const tallStemGeo = buildLotusStemGeo(0.46, 0.010, 0.008, 0.036);

    const pads = [], talls = [];
    // 1) 西湖团簇式密集近景荷丛（16 个地下藕茎群落，立叶占 68% 形成层次错落的碧绿伞盖，绝不稀疏插棍！）
    const clusterCenters = [];
    for (let c = 0; c < 16; c++) {
      const side = c % 2 === 0 ? -1 : 1;
      const ang = side * (0.20 + (c / 16) * 1.06) - 0.32;
      const r = 6.5 + (c % 5) * 4.8 + rnd() * 3.2;
      const kx = cx + Math.sin(ang) * r, kz = cz - Math.cos(ang) * r;
      if (land && land.lakeSd(kx, kz) > -2.0) continue;
      clusterCenters.push({ x: kx, z: kz, rad: 2.6 + rnd() * 2.5 });
    }
    for (let i = 0; i < 340; i++) {
      const cl = clusterCenters.length ? clusterCenters[i % clusterCenters.length] : { x: cx - 10, z: cz - 12, rad: 8 };
      const a = rnd() * Math.PI * 2, d = Math.pow(rnd(), 0.78) * cl.rad;
      const x = cl.x + Math.cos(a) * d, z = cl.z + Math.sin(a) * d;
      if (land && land.lakeSd(x, z) > -1.4) continue;
      if (rnd() < 0.68) talls.push({ x, z, s: 0.80 + rnd() * 0.56, h: 0.78 + rnd() * 0.92, rot: rnd() * 6.28 });
      else pads.push({ x, z, s: 0.78 + rnd() * 0.82, rot: rnd() * 6.28 });
    }
    // 2) 外围十里荷湾成片绿意群落
    for (let i = 0; i < 240; i++) {
      const ang = rnd() * Math.PI * 2, r = 22 + Math.pow(rnd(), 0.8) * 62;
      const x = cx + Math.cos(ang) * r, z = cz + Math.sin(ang) * r;
      if (Math.abs(x + 258) < 13 && z < -195) continue;
      if (land && land.lakeSd(x, z) > -2.0) continue;
      if (FG.noise2(x * 0.06, z * 0.06, 21) < 0.34) continue;
      if (rnd() < 0.58) talls.push({ x, z, s: 0.82 + rnd() * 0.62, h: 0.76 + rnd() * 0.86, rot: rnd() * 6.28 });
      else pads.push({ x, z, s: 0.82 + rnd() * 0.92, rot: rnd() * 6.28 });
    }

    const m4 = new T.Matrix4(), q = new T.Quaternion(), e = new T.Euler(), sc = new T.Vector3(), p = new T.Vector3(), col = new T.Color();
    const padIM = new T.InstancedMesh(padGeo, padMat, pads.length);
    pads.forEach((it, i) => {
      e.set((rnd() - 0.5) * 0.04, it.rot, (rnd() - 0.5) * 0.04); q.setFromEuler(e);
      sc.set(it.s, 1, it.s); p.set(it.x, 0.015 + rnd() * 0.008, it.z);
      m4.compose(p, q, sc); padIM.setMatrixAt(i, m4);
      col.setRGB(0.84 + rnd() * 0.22, 0.88 + rnd() * 0.18, 0.82 + rnd() * 0.18);
      padIM.setColorAt(i, col);
    });
    padIM.receiveShadow = true; grp.add(padIM);

    // 春季嫩小浮叶（0.34× 小钱叶）
    const nSpringPad = Math.min(125, pads.length);
    const springPadIM = new T.InstancedMesh(padGeo, springPadMat, nSpringPad);
    for (let i = 0; i < nSpringPad; i++) {
      const it = pads[i];
      e.set((rnd() - 0.5) * 0.04, it.rot, (rnd() - 0.5) * 0.04); q.setFromEuler(e);
      const ss = it.s * (0.28 + rnd() * 0.16);
      sc.set(ss, 0.6, ss); p.set(it.x, 0.014 + rnd() * 0.006, it.z);
      m4.compose(p, q, sc); springPadIM.setMatrixAt(i, m4);
      col.setRGB(0.80 + rnd() * 0.18, 0.90 + rnd() * 0.14, 0.66 + rnd() * 0.16);
      springPadIM.setColorAt(i, col);
    }
    springPadIM.receiveShadow = true; grp.add(springPadIM);

    const tallIM = new T.InstancedMesh(tallLeafGeo, padMat, talls.length);
    const tallStemIM = new T.InstancedMesh(tallStemGeo, stemMat, talls.length);
    talls.forEach((it, i) => {
      e.set((rnd() - 0.5) * 0.26, it.rot, (rnd() - 0.5) * 0.26); q.setFromEuler(e);
      sc.set(it.s, it.h, it.s); p.set(it.x, 0, it.z);
      m4.compose(p, q, sc); tallIM.setMatrixAt(i, m4); tallStemIM.setMatrixAt(i, m4);
      col.setRGB(0.84 + rnd() * 0.20, 0.90 + rnd() * 0.16, 0.82 + rnd() * 0.16);
      tallIM.setColorAt(i, col);
    });
    tallIM.receiveShadow = true; grp.add(tallIM, tallStemIM);

    // 春季嫩芽荷尖（82 株）+ 秋冬成熟/枯萎莲蓬（88 株）
    const accentMat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, side: T.DoubleSide, envMapIntensity: 0.26 });
    addLotusShader(accentMat, null, 'lotus_accent_boat');
    const shootGeo = buildLotusShootGeo();
    const podGeo = buildLotusPodGeo();
    const anchors = talls.length >= 50 ? talls : pads;
    const nShoot = Math.min(82, anchors.length), nPod = Math.min(88, anchors.length);
    const shootIM = new T.InstancedMesh(shootGeo, accentMat, nShoot);
    for (let i = 0; i < nShoot; i++) {
      const ref = anchors[i % anchors.length];
      e.set((rnd() - 0.5) * 0.18, rnd() * 6.28, (rnd() - 0.5) * 0.18); q.setFromEuler(e);
      const ss = 0.72 + rnd() * 0.65;
      sc.set(ss, 0.65 + rnd() * 0.75, ss);
      p.set(ref.x + (rnd() - 0.5) * 0.5, 0, ref.z + (rnd() - 0.5) * 0.5);
      m4.compose(p, q, sc); shootIM.setMatrixAt(i, m4);
    }
    const podIM = new T.InstancedMesh(podGeo, accentMat, nPod);
    for (let i = 0; i < nPod; i++) {
      const ref = anchors[i % anchors.length];
      e.set((rnd() - 0.5) * 0.34, rnd() * 6.28, (rnd() - 0.5) * 0.34); q.setFromEuler(e);
      const ps = 0.85 + rnd() * 0.45;
      sc.set(ps, 0.72 + rnd() * 0.46, ps);
      p.set(ref.x + (rnd() - 0.5) * 0.55, 0, ref.z + (rnd() - 0.5) * 0.55);
      m4.compose(p, q, sc); podIM.setMatrixAt(i, m4);
    }
    grp.add(shootIM, podIM);

    // 盛夏自然西湖荷花（82 株）+ 胭脂花骨朵（52 株）：点缀在茂密碧绿立叶海之上，加阳光穿透花瓣的温润胭脂透光，零夜间自发光！
    const flowerMat = new T.MeshStandardMaterial({
      vertexColors: true, roughness: 0.66, side: T.DoubleSide, envMapIntensity: 0.18,
    });
    addLotusShader(flowerMat, 'vec3(1.22, 0.68, 0.78)', 'lotus_flower_boat_sss');
    const bloomGeo = buildSculptedLotusGeo(false);
    const bloomStemGeo = buildLotusStemGeo(0.66, 0.010, 0.0075, 0.034);
    const budGeo = buildSculptedLotusGeo(true);
    const budStemGeo = buildLotusStemGeo(0.58, 0.009, 0.007, 0.034);
    const nBloom = Math.min(82, anchors.length), nBud = Math.min(52, anchors.length);
    const bloomIM = new T.InstancedMesh(bloomGeo, flowerMat, nBloom);
    const bloomStemIM = new T.InstancedMesh(bloomStemGeo, stemMat, nBloom);
    const budIM = new T.InstancedMesh(budGeo, flowerMat, nBud);
    const budStemIM = new T.InstancedMesh(budStemGeo, stemMat, nBud);
    const tints = [
      [1.00, 0.94, 0.96], // 温润西湖粉红荷
      [1.02, 0.88, 0.84], // 淡雅珊瑚粉荷
      [0.98, 0.98, 1.00], // 清雅玉白胭脂尖荷
    ];
    for (let i = 0; i < nBloom; i++) {
      const ref = anchors[(i * 3) % anchors.length];
      e.set((rnd() - 0.5) * 0.12, rnd() * 6.28, (rnd() - 0.5) * 0.12); q.setFromEuler(e);
      const fs = 0.88 + rnd() * 0.30;
      const fh = 1.08 + rnd() * 0.42;
      sc.set(fs, fh, fs);
      p.set(ref.x + (rnd() - 0.5) * 0.45, 0, ref.z + (rnd() - 0.5) * 0.45);
      m4.compose(p, q, sc); bloomIM.setMatrixAt(i, m4); bloomStemIM.setMatrixAt(i, m4);
      const tc = tints[i % tints.length];
      col.setRGB(tc[0], tc[1], tc[2]); bloomIM.setColorAt(i, col);
    }
    for (let i = 0; i < nBud; i++) {
      const ref = anchors[(i * 4 + 1) % anchors.length];
      e.set((rnd() - 0.5) * 0.14, rnd() * 6.28, (rnd() - 0.5) * 0.14); q.setFromEuler(e);
      const fs = 0.84 + rnd() * 0.30;
      const fh = 1.02 + rnd() * 0.40;
      sc.set(fs, fh, fs);
      p.set(ref.x + (rnd() - 0.5) * 0.45, 0, ref.z + (rnd() - 0.5) * 0.45);
      m4.compose(p, q, sc); budIM.setMatrixAt(i, m4); budStemIM.setMatrixAt(i, m4);
      const tc = tints[i % tints.length];
      col.setRGB(tc[0], tc[1], tc[2]); budIM.setColorAt(i, col);
    }
    grp.add(bloomIM, bloomStemIM, budIM, budStemIM);
    for (const im of [padIM, springPadIM, tallIM, tallStemIM, shootIM, podIM, bloomIM, bloomStemIM, budIM, budStemIM]) {
      im.computeBoundingSphere();
      im.frustumCulled = false;
    }
    R3.hideInReflection = (R3.hideInReflection || []).concat([padIM, springPadIM, tallIM, tallStemIM, shootIM, podIM, bloomIM, bloomStemIM, budIM, budStemIM]);
    lotusSeasonState = {
      padIM, springPadIM, tallIM, tallStemIM, shootIM, podIM, bloomIM, bloomStemIM, budIM, budStemIM,
      padMat, springPadMat, stemMat, accentMat, reedMat: null,
      nPad: pads.length, nSpringPad, nTall: talls.length, nShoot, nPod, nBloom, nBud,
    };

    // 写实朽木采莲小栈残桥（带桩基、横梁、错缝老木板、小青瓦灯亭，替代原来孤零零的几根竖棍）
    const dockWoodM = new T.MeshStandardMaterial({ map: sharedBark.map, normalMap: sharedBark.normalMap, color: 0x8b755d, roughness: 0.90 });
    const darkWoodM = new T.MeshStandardMaterial({ map: sharedBark.map, normalMap: sharedBark.normalMap, color: 0x524234, roughness: 0.92 });
    const roofTileM = new T.MeshStandardMaterial({ map: sharedRoof.map, normalMap: sharedRoof.normalMap, roughness: 0.86 });
    const dock = new T.Group();
    dock.position.set(cx + 16.5, 0, cz - 14.5);
    dock.rotation.y = -0.58;
    // 双排 6 根沧桑木桩 + 底部纵梁
    for (let k = 0; k < 4; k++) {
      const dz = -k * 2.1;
      for (const sx of [-0.95, 0.95]) {
        const ph = 1.65 + (k === 0 && sx > 0 ? 1.55 : rnd() * 0.25);
        const post = new T.Mesh(new T.CylinderGeometry(0.085, 0.115, ph, 8), darkWoodM);
        post.position.set(sx, ph * 0.5 - 0.65, dz);
        post.rotation.set((rnd() - 0.5) * 0.06, 0, (rnd() - 0.5) * 0.06);
        dock.add(post);
      }
      const cross = new T.Mesh(new T.BoxGeometry(2.15, 0.12, 0.14), darkWoodM);
      cross.position.set(0, 0.54, dz); dock.add(cross);
    }
    for (const sx of [-0.82, 0.82]) {
      const stringer = new T.Mesh(new T.BoxGeometry(0.11, 0.12, 6.6), darkWoodM);
      stringer.position.set(sx, 0.64, -3.15); dock.add(stringer);
    }
    // 16 块错落有致的老松木桥板（几块微倾缺角显岁月沧桑）
    for (let i = 0; i < 16; i++) {
      if (i === 13) continue; // 留一处残缺更添水墨古意
      const pz = 0.25 - i * 0.42;
      const plank = new T.Mesh(new T.BoxGeometry(2.02 + (rnd() - 0.5) * 0.12, 0.055, 0.34), dockWoodM);
      plank.position.set((rnd() - 0.5) * 0.06, 0.72 + (rnd() - 0.5) * 0.015, pz);
      plank.rotation.set((rnd() - 0.5) * 0.03, (rnd() - 0.5) * 0.02, (rnd() - 0.5) * 0.03);
      dock.add(plank);
    }
    // 桥头小青瓦引航灯柱（挑檐雨盖 + 暖光悬灯）
    const lRoof = new T.Mesh(new T.ConeGeometry(0.46, 0.24, 4).rotateY(Math.PI / 4), roofTileM);
    lRoof.position.set(0.95, 2.52, 0); dock.add(lRoof);
    addLampGlow(dock, 0.95, 2.22, 0, 0.11, 0.24, 22, 1.45, 0, skip);
    grp.add(dock);
    W.obstacles.push({ x: cx + 16.5, z: cz - 14.5, r: 2.6 });
    addGroupBoxCol(cx + 18, 0, cz - 12, -0.52, 0, 0.35, -3.15, 1.15, 0.95, 3.45, 'wood', '采莲栈');
    addCylCol(cx + 18 + 0.95 * Math.cos(-0.52), -0.5, 2.75, cz - 12 - 0.95 * Math.sin(-0.52), 0.28, 'wood', '采莲栈灯柱');

    // 散落水际的系舟旧木桩群
    for (const [dx, dz] of [[-14, -17], [-16.2, -18.5], [-24, -12], [22, -24], [-34, -36]]) {
      const h = 1.0 + rnd() * 0.7;
      const st = new T.Mesh(new T.CylinderGeometry(0.065, 0.095, h, 7), darkWoodM);
      st.position.set(cx + dx, h * 0.35 - 0.25, cz + dz);
      st.rotation.set((rnd() - 0.5) * 0.14, rnd() * 6, (rnd() - 0.5) * 0.14);
      grp.add(st);
    }

    // 荷湾外围摇曳芦苇与香蒲群
    const rPos = [], rNrm = [], rCol = [], rIdx = [];
    for (let b = 0; b < 9; b++) {
      const ba = (b / 9) * 6.28 + rnd() * 0.4, br = rnd() * 0.24, bx = Math.cos(ba) * br, bz = Math.sin(ba) * br;
      const H = 1.3 + rnd() * 0.95, lean = 0.18 + rnd() * 0.32, dir = rnd() * 6.28, w0 = 0.017;
      const base = rPos.length / 3, S = 3;
      for (let i = 0; i <= S; i++) {
        const u = i / S, y = H * u, bend = lean * u * u * H, ww = w0 * (1 - u * 0.85);
        const px = bx + Math.cos(dir) * bend, pz = bz + Math.sin(dir) * bend;
        const sx = -Math.sin(dir) * ww, sz = Math.cos(dir) * ww;
        rPos.push(px - sx, y, pz - sz, px + sx, y, pz + sz);
        rNrm.push(Math.cos(dir), 0.35, Math.sin(dir), Math.cos(dir), 0.35, Math.sin(dir));
        const cr = lerp(0.18, 0.46, u), cg = lerp(0.26, 0.52, u), cb = lerp(0.10, 0.20, u);
        rCol.push(cr, cg, cb, cr, cg, cb);
        if (i < S) { const k = base + i * 2; rIdx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
      }
    }
    const reedGeo = new T.BufferGeometry();
    reedGeo.setAttribute('position', new T.Float32BufferAttribute(rPos, 3));
    reedGeo.setAttribute('normal', new T.Float32BufferAttribute(rNrm, 3));
    reedGeo.setAttribute('color', new T.Float32BufferAttribute(rCol, 3));
    reedGeo.setIndex(rIdx);
    const reedMat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, side: T.DoubleSide });
    lotusSeasonState.reedMat = reedMat;
    const reedIM = new T.InstancedMesh(reedGeo, reedMat, 105);
    let ri = 0;
    for (let i = 0; i < 380 && ri < 105; i++) {
      const a = rnd() * 6.28, r = 13 + rnd() * 66;
      const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
      if (Math.abs(x + 258) < 14 && z < -190) continue;
      if (land && land.lakeSd(x, z) > -0.5) continue;
      e.set(0, rnd() * 6.28, 0); q.setFromEuler(e); sc.setScalar(0.85 + rnd() * 0.65); p.set(x, -0.1, z);
      m4.compose(p, q, sc); reedIM.setMatrixAt(ri++, m4);
    }
    reedIM.count = ri; grp.add(reedIM);

    R3.mergeStatic(grp, skip);
    R3.scene.add(grp);
    W.landmarks.push({ id: 'lotus_cove', x: cx, z: cz, rVis: 290, grp });
  }

  // ---------- 2. 跨峡古石拱桥（青石条砌缝 PBR + 阶梯拱桥面 + 雕花望柱栏板 + 分水尖桥墩 + 廊灯，147 → ~6 次绘制！）----------
  function buildStoneBridge(cx, cz) {
    const grp = new T.Group(), skip = new Set();
    grp.position.set(cx, 0, cz);
    const ashlarM = new T.MeshStandardMaterial({ map: sharedAshlar.map, normalMap: sharedAshlar.normalMap, normalScale: new T.Vector2(1.15, 1.15), color: 0xdedcd4, roughness: 0.88, envMapIntensity: 0.36 });
    const darkStoneM = new T.MeshStandardMaterial({ map: sharedAshlar.map, normalMap: sharedAshlar.normalMap, normalScale: new T.Vector2(1.1, 1.1), color: 0xa4a69e, roughness: 0.90, envMapIntensity: 0.32 });
    const mossStoneM = new T.MeshStandardMaterial({ map: sharedAshlar.map, normalMap: sharedAshlar.normalMap, normalScale: new T.Vector2(1.0, 1.0), color: 0x8ea082, roughness: 0.94, envMapIntensity: 0.30 });
    const woodM = new T.MeshStandardMaterial({ map: sharedBark.map, normalMap: sharedBark.normalMap, color: 0x5c3c24, roughness: 0.85 });
    const bronzeM = new T.MeshStandardMaterial({ color: 0x3b352a, roughness: 0.48, metalness: 0.72 });

    const spanHalf = 20, deckW = 5.4, archR = 10.8;
    const archY = (x) => {
      const ax = Math.abs(x);
      if (ax >= archR) return -2.2;
      return 0.6 + Math.sqrt(Math.max(0, archR * archR - ax * ax)) * 0.64;
    };
    const deckY = (x) => 2.6 + 5.85 * Math.pow(Math.cos(clamp(x / spanHalf, -1, 1) * Math.PI * 0.5), 1.35);

    const sh = new T.Shape(), NS = 32;
    sh.moveTo(-spanHalf, -2.5);
    for (let i = 0; i <= NS; i++) { const x = lerp(-spanHalf, spanHalf, i / NS); sh.lineTo(x, deckY(x)); }
    sh.lineTo(spanHalf, -2.5); sh.lineTo(archR, -2.5);
    for (let i = NS; i >= 0; i--) { const x = lerp(-archR, archR, i / NS); sh.lineTo(x, archY(x)); }
    sh.lineTo(-archR, -2.5); sh.closePath();
    const bodyGeo = new T.ExtrudeGeometry(sh, { depth: deckW, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.06, bevelSegments: 2 });
    bodyGeo.translate(0, 0, -deckW * 0.5);
    // 缩放 ExtrudeGeometry UV 到世界米尺度，让砌石块比例真实清晰
    const uv = bodyGeo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 0.22, uv.getY(i) * 0.22);
    const body = new T.Mesh(bodyGeo, ashlarM);
    body.castShadow = true; body.receiveShadow = true;
    grp.add(body);

    // 两侧立面拱券青石楔块（Voussoirs）+ 拱顶主锁石（Keystone）
    for (const sz of [-deckW * 0.5 - 0.08, deckW * 0.5 + 0.08]) {
      for (let i = 0; i <= 18; i++) {
        const u = i / 18, x = lerp(-archR + 0.25, archR - 0.25, u), y = archY(x);
        const ang = Math.atan2(archY(x + 0.3) - archY(x - 0.3), 0.6);
        const isKey = i === 9;
        const blk = new T.Mesh(new T.BoxGeometry(isKey ? 1.28 : 1.15, isKey ? 0.82 : 0.56, isKey ? 0.42 : 0.30), isKey ? mossStoneM : i % 2 === 0 ? darkStoneM : ashlarM);
        blk.position.set(x, y + (isKey ? 0.22 : 0.16), sz); blk.rotation.z = ang;
        grp.add(blk);
      }
    }

    // 两岸迎水分水尖石墩（Cutwaters）与水际青苔基础
    for (const sx of [-12.6, 12.6]) {
      for (const sz of [-deckW * 0.5 - 0.65, deckW * 0.5 + 0.65]) {
        const cut = new T.Mesh(new T.CylinderGeometry(1.1, 1.5, 4.2, 5), mossStoneM);
        cut.position.set(sx, 0.3, sz); cut.rotation.y = Math.PI / 5; grp.add(cut);
        const capC = new T.Mesh(new T.ConeGeometry(1.22, 0.72, 5), darkStoneM);
        capC.position.set(sx, 2.75, sz); capC.rotation.y = Math.PI / 5; grp.add(capC);
      }
    }

    // 桥面青石步级、压顶栏板、浮雕寻杖望柱与莲花柱头
    for (let i = 0; i < 24; i++) {
      const x = lerp(-spanHalf + 1.0, spanHalf - 1.0, (i + 0.5) / 24);
      const tread = new T.Mesh(new T.BoxGeometry(1.55, 0.14, deckW - 0.7), darkStoneM);
      tread.position.set(x, deckY(x) + 0.04, 0); grp.add(tread);
    }
    for (const sz of [-deckW * 0.5 + 0.24, deckW * 0.5 - 0.24]) {
      for (let i = 0; i < 16; i++) {
        const x0 = lerp(-spanHalf + 1.2, spanHalf - 1.2, i / 16), x1 = lerp(-spanHalf + 1.2, spanHalf - 1.2, (i + 1) / 16);
        const xm = (x0 + x1) * 0.5, ym = (deckY(x0) + deckY(x1)) * 0.5;
        const ang = Math.atan2(deckY(x1) - deckY(x0), x1 - x0), len = Math.hypot(x1 - x0, deckY(x1) - deckY(x0));
        const baseR = new T.Mesh(new T.BoxGeometry(len, 0.22, 0.34), darkStoneM);
        baseR.position.set(xm, ym + 0.12, sz); baseR.rotation.z = ang; grp.add(baseR);
        const rail = new T.Mesh(new T.BoxGeometry(len, 0.58, 0.20), ashlarM);
        rail.position.set(xm, ym + 0.48, sz); rail.rotation.z = ang; grp.add(rail);
        const cap = new T.Mesh(new T.BoxGeometry(len + 0.08, 0.14, 0.36), darkStoneM);
        cap.position.set(xm, ym + 0.84, sz); cap.rotation.z = ang; grp.add(cap);
      }
      for (let i = 0; i <= 8; i++) {
        const x = lerp(-spanHalf + 1.2, spanHalf - 1.2, i / 8), y = deckY(x);
        const post = new T.Mesh(new T.BoxGeometry(0.36, 1.18, 0.36), darkStoneM);
        post.position.set(x, y + 0.58, sz); grp.add(post);
        const lotusCap = new T.Mesh(new T.CylinderGeometry(0.16, 0.23, 0.16, 8), ashlarM);
        lotusCap.position.set(x, y + 1.22, sz); grp.add(lotusCap);
        const ball = new T.Mesh(new T.SphereGeometry(0.17, 8, 6).scale(1, 1.25, 1), ashlarM);
        ball.position.set(x, y + 1.40, sz); grp.add(ball);
      }
    }
    // 桥洞两侧四盏雕木悬挑古灯（带六角铜帽与温暖光晕）
    for (const lx of [-10.2, 10.2]) {
      for (const lz of [-deckW * 0.5 - 0.52, deckW * 0.5 + 0.52]) {
        const y = deckY(lx) - 0.25;
        const arm = new T.Mesh(new T.BoxGeometry(0.12, 0.12, 0.92), woodM);
        arm.position.set(lx, y + 0.38, lz * 0.88); grp.add(arm);
        const lCap = new T.Mesh(new T.ConeGeometry(0.28, 0.16, 6), bronzeM);
        lCap.position.set(lx, y + 0.17, lz); grp.add(lCap);
        const lBot = new T.Mesh(new T.CylinderGeometry(0.18, 0.14, 0.08, 6), bronzeM);
        lBot.position.set(lx, y - 0.24, lz); grp.add(lBot);
        addLampGlow(grp, lx, y - 0.04, lz, 0.15, 0.34, lx < 0 && lz > 0 ? 34 : 0, 1.9, 0, skip);
      }
    }

    // 桥壁轻盈细藤与两岸桥头迎风垂柳（克制纤细古藤，绝不成坨挂在桥拱下）
    const willowM = getWillowLeafMat();
    for (const sz of [-deckW * 0.5 - 0.16, deckW * 0.5 + 0.16]) {
      for (const [ix, wI, hI] of [[-14.2, 0.82, 1.5], [-8.8, 0.72, 1.25], [8.6, 0.76, 1.35], [14.6, 0.85, 1.65]]) {
        const iy = deckY(ix) - 0.25;
        const ivy = new T.Mesh(new T.PlaneGeometry(wI, hI), willowM);
        ivy.position.set(ix, iy - hI * 0.40, sz);
        grp.add(ivy);
      }
    }
    const landB = FG.land, rndB = FG.rng(6641);
    for (const [wx, wz, ld] of [[-24, 10, -0.35], [24, 11, Math.PI + 0.35], [-23, -12, 0.45], [23, -11, Math.PI - 0.45]]) {
      const wy = landB ? Math.max(0.25, landB.height(cx + wx, cz + wz) - 0.25) : 0.6;
      const wl = buildWeepingWillow(woodM, rndB, ld);
      wl.position.set(wx, wy, wz); wl.scale.setScalar(1.05 + rndB() * 0.22);
      grp.add(wl);
    }

    // 两岸桥头青石护岸驳墙（顺滑扎入两岸山坡与水际，建筑与山水浑然天成！）
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const wingWall = new T.Mesh(new T.BoxGeometry(6.8, 4.2, 1.05), mossStoneM);
        wingWall.position.set(sx * (spanHalf + 1.8), 0.75, sz * (deckW * 0.5 + 1.65));
        wingWall.rotation.y = -sx * sz * 0.36;
        grp.add(wingWall);
        const wingCap = new T.Mesh(new T.BoxGeometry(7.1, 0.24, 1.28), darkStoneM);
        wingCap.position.set(sx * (spanHalf + 1.8), 2.92, sz * (deckW * 0.5 + 1.65));
        wingCap.rotation.y = -sx * sz * 0.36;
        grp.add(wingCap);
      }
    }

    W.obstacles.push({ x: cx - 13.5, z: cz, r: 3.4 }, { x: cx + 13.5, z: cz, r: 3.4 });
    addBridgeArchCol(cx, cz, spanHalf, deckW, archR, archY, deckY);
    R3.mergeStatic(grp, skip);
    R3.scene.add(grp);
    W.landmarks.push({ id: 'stone_bridge', x: cx, z: cz, rVis: 380, grp });
  }

  // ---------- 3. 赤壁飞瀑（丹霞峡谷自然扇展飞瀑 + 双层丝绸白练水帘 + 44 m 翡翠沸腾白沫潭 + 翻涌水雾 + 轻柔日照彩虹）----------
  let wfMat, wfPoolMat, wfRainbowMat, wfRayMat, wfCliffMats = [], wfMists = [], wfRipT = 0;
  const WF_POS = new T.Vector3(-348, 0, -498);
  function buildRedCliffWaterfall() {
    const grp = new T.Group(), rnd = FG.rng(5519), skip = new Set();

    // 一体化自然扇展飞瀑 GLSL：顶部随崖口自然收束、下部奔涌舒展；连续丝绸清翠水芯 + 高速细腻白练丝缕 + 两级跌水白沫爆发（彻底告别方块柱状与黑缝！）
    wfMat = new T.ShaderMaterial({
      transparent: true, depthWrite: false, side: T.DoubleSide, fog: true,
      uniforms: Object.assign(T.UniformsUtils.clone(T.UniformsLib.fog), {
        uTime: { value: 0 },
        uCol: { value: new T.Color(0.90, 0.96, 1.0) },
        uSunK: { value: 1.0 },
      }),
      vertexShader: `
        varying vec2 vUv; varying float vDepth;
        #include <fog_pars_vertex>
        void main(){
          vUv = uv;
          vec3 pos = position;
          // 宽阔雄浑的赤水丹霞阶梯叠瀑轮廓（崖口宽展倾泻、绝不尖收成白圆锥！）
          float fanScale = mix(1.12, 0.90, smoothstep(0.0, 0.95, uv.y));
          pos.x *= fanScale;
          float lipCurve = smoothstep(0.86, 1.0, uv.y) * -2.6;
          float ledge1 = exp(-pow((uv.y - 0.58) / 0.085, 2.)) * 2.35;
          float ledge2 = exp(-pow((uv.y - 0.26) / 0.085, 2.)) * 2.65;
          float fallArc = sin(uv.y * 3.14159) * 3.2 + (1. - uv.y) * 7.8 + ledge1 + ledge2 + lipCurve;
          float bulge = (1. - pow((uv.x - 0.5) * 2., 2.)) * 1.5;
          pos.z += fallArc + bulge;
          vDepth = bulge;
          vec4 mvPosition = modelViewMatrix * vec4(pos, 1.);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: R3.GLSL_NOISE + `
        uniform float uTime, uSunK; uniform vec3 uCol;
        varying vec2 vUv; varying float vDepth;
        #include <fog_pars_fragment>
        void main(){
          vec2 u = vUv;
          // 宽平崎岖的自然岩槛崖口（多股银练从苔岩口齐落，彻底消除火箭头尖顶！）
          float topProfile = 0.96 + 0.035 * sin(u.x * 16.0 + 0.7) + 0.02 * cos(u.x * 31.0);
          float topFade = smoothstep(topProfile, topProfile - 0.06, u.y);
          float edgeNoise = (vnoise(vec2(u.x * 10., u.y * 5. + uTime * 1.7)) - 0.5) * 0.08;
          float edgeX = smoothstep(0.01, 0.12, u.x + edgeNoise) * smoothstep(0.99, 0.88, u.x + edgeNoise);
          if (edgeX * topFade < 0.01) discard;
          // 真实非周期多尺度有机分股飞瀑（领域扭曲 FBM 水带，彻底消除等距正弦条形码感！主瀑宽厚奔涌、边瀑轻纱细缕、落潭沸沫弥漫！）
          float accel = 1.0 + (1. - u.y) * 1.30;
          float warp = (vnoise(vec2(u.x * 7.5, u.y * 3.8 + uTime * 1.7)) - 0.5) * 0.052;
          float nMacro = vnoise(vec2((u.x + warp) * 6.5 + 1.4, u.y * 1.2 + 0.3));
          float nMid   = vnoise(vec2((u.x - warp * 0.7) * 15.0 + 4.1, u.y * 2.4 + uTime * 1.1));
          float nFine  = vnoise(vec2((u.x + warp * 0.5) * 32.0 + 2.3, u.y * 5.2 * accel + uTime * 4.6));
          float streamBands = smoothstep(0.16, 0.76, nMacro * 0.58 + nMid * 0.42 + 0.12 * sin(u.x * 3.14159));
          float s1 = nFine;
          float s2 = vnoise(vec2((u.x - warp * 0.6) * 74. + 2.7, u.y * 12.5 * accel + uTime * 8.4));
          float s3 = vnoise(vec2((u.x + warp * 0.4) * 18. - 1.3, u.y * 3.4 + uTime * 3.1));
          float silky = s1 * 0.44 + s2 * 0.38 + s3 * 0.18;
          float lipGloss = smoothstep(0.76, 0.95, u.y);
          float hit1 = exp(-pow((u.y - 0.58) / 0.085, 2.)) * 0.68;
          float hit2 = exp(-pow((u.y - 0.24) / 0.085, 2.)) * 0.76;
          float botFoam = smoothstep(0.28, 0.0, u.y) * 0.94;
          float foamBoost = hit1 + hit2 + botFoam;
          float alpha = edgeX * topFade * clamp(streamBands * (0.38 + silky * 0.48) + foamBoost * 0.44, 0., 0.94);
          if (alpha < 0.04) discard;
          vec3 lipJade = uCol * vec3(0.36, 0.76, 0.84);
          vec3 coreCol = mix(uCol * vec3(0.56, 0.82, 0.92), lipJade, lipGloss * 0.72);
          vec3 foamCol = uCol * vec3(1.10, 1.14, 1.18);
          float spark = pow(clamp(s2 * s1 * 1.55, 0., 1.), 2.6) * uSunK * 0.42;
          vec3 waterTint = mix(coreCol, foamCol, smoothstep(0.24, 0.76, silky * streamBands + foamBoost * 0.88)) + vec3(spark);
          gl_FragColor = vec4(waterTint, alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });

    // 瀑布落潭翡翠充气沸腾白沫环（44 × 30 m 大尺度涌浪白环 + 中心翡翠激流光泽）
    wfPoolMat = new T.ShaderMaterial({
      transparent: true, depthWrite: false, fog: true,
      uniforms: Object.assign(T.UniformsUtils.clone(T.UniformsLib.fog), {
        uTime: { value: 0 },
        uCol: { value: new T.Color(0.92, 0.97, 1.0) },
      }),
      vertexShader: `
        varying vec2 vUv;
        #include <fog_pars_vertex>
        void main(){
          vUv = uv * 2. - 1.;
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: R3.GLSL_NOISE + `
        uniform float uTime; uniform vec3 uCol; varying vec2 vUv;
        #include <fog_pars_fragment>
        void main(){
          float r = length(vUv); if (r > 1.) discard;
          float ang = atan(vUv.y, vUv.x);
          float n1 = vnoise(vec2(ang * 5.2, r * 7.5 - uTime * 2.5));
          float n2 = vnoise(vec2(vUv.x * 9. + uTime * 0.45, vUv.y * 9. - uTime * 0.55));
          float ring = smoothstep(0.96, 0.14, r) * (0.45 + 0.55 * sin(r * 22. - uTime * 7.2 + n1 * 3.4));
          float boil = smoothstep(0.58, 0.0, r) * (0.65 + 0.35 * n2);
          float jadeHalo = smoothstep(0.92, 0.18, r) * (1. - boil * 0.5);
          float foamA = clamp((boil * 0.92 + ring * 0.62) * smoothstep(1.0, 0.42, r) * (0.52 + 0.48 * n1), 0., 0.92);
          float a = max(foamA, jadeHalo * 0.32 * smoothstep(1.0, 0.55, r));
          if (a < 0.02) discard;
          vec3 col = mix(uCol * vec3(0.36, 0.82, 0.88), uCol * 1.18, clamp(foamA / max(a, 0.01), 0., 1.));
          gl_FragColor = vec4(col, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });

    // 日照水雾七彩微虹（晴朗白天随阳光清晰浮现于飞瀑潭雾上方，如临仙境！）
    wfRainbowMat = new T.ShaderMaterial({
      transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending, fog: true,
      uniforms: Object.assign(T.UniformsUtils.clone(T.UniformsLib.fog), { uOp: { value: 0.28 } }),
      vertexShader: `
        varying vec2 vUv;
        #include <fog_pars_vertex>
        void main(){
          vUv = uv;
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: `
        uniform float uOp; varying vec2 vUv;
        #include <fog_pars_fragment>
        void main(){
          vec2 p = vec2(vUv.x * 2. - 1., vUv.y);
          float r = length(p);
          float band = smoothstep(0.68, 0.78, r) * smoothstep(0.98, 0.88, r);
          float endFade = smoothstep(0.02, 0.28, vUv.y);
          float t = clamp((r - 0.72) / 0.22, 0., 1.);
          vec3 spec = 0.5 + 0.5 * cos(6.28318 * (t * 0.82 + vec3(0.0, 0.33, 0.67)));
          float a = band * endFade * uOp;
          if (a < 0.005) discard;
          gl_FragColor = vec4(spec * 0.85, a);
          #include <fog_fragment>
        }`,
    });

    const wfGrp = new T.Group();
    wfGrp.position.set(-364, 0, -516);
    wfGrp.rotation.y = Math.atan2(275 - 364, 435 - 516) + Math.PI;
    // 燕云宋画级「赤壁飞瀑大峡谷」：宏伟连续 38.5 m 多股银练主宽帘 + 左右伴瀑自苍苔岩峡口自然倾泻，彻底消除上层生硬白三角片！
    const mainSheet = new T.Mesh(new T.PlaneGeometry(28.5, 38.5, 28, 32), wfMat);
    mainSheet.position.set(-0.5, 18.6, 3.0); wfGrp.add(mainSheet); skip.add(mainSheet);
    const sideSheet = new T.Mesh(new T.PlaneGeometry(13.5, 31.5, 14, 20), wfMat);
    sideSheet.position.set(18.8, 15.0, 7.2); sideSheet.rotation.y = -0.22; wfGrp.add(sideSheet); skip.add(sideSheet);
    const leftRibbon = new T.Mesh(new T.PlaneGeometry(11.2, 29.8, 12, 18), wfMat);
    leftRibbon.position.set(-18.2, 14.2, 6.2); leftRibbon.rotation.y = 0.24; wfGrp.add(leftRibbon); skip.add(leftRibbon);

    // 极淡雅空灵的日照水雾微虹（似有若无的真水雾折射，绝不抢眼成彩虹贴纸）
    const rainbowMesh = new T.Mesh(new T.PlaneGeometry(46, 17), wfRainbowMat);
    rainbowMesh.position.set(4.5, 6.6, 18.2);
    wfGrp.add(rainbowMesh); skip.add(rainbowMesh);

    // 温润赤褐立体层理马蹄形丹霞绝壁峡谷（提亮赭红暖岩质感告别黑泥团，高耸 46 m 主峡谷 + 左右连贯合抱峭壁！）
    const redCliffMat = makeRockMat({ color: 0xf4e4d6, vertexColors: true, roughness: 0.86, rep: 3.6, envMapIntensity: 0.34 });
    const wetCliffMat = makeRockMat({ color: 0xead8c8, vertexColors: true, roughness: 0.54, rep: 3.0, envMapIntensity: 0.46 });
    redCliffMat.emissive = new T.Color(0x6e3016); redCliffMat.emissiveIntensity = 0.20;
    wetCliffMat.emissive = new T.Color(0x4c200e); wetCliffMat.emissiveIntensity = 0.16;
    wfCliffMats = [redCliffMat, wetCliffMat];
    const cliffWalls = [
      [0.0,   24.0, -10.5, 64, 48, 22, 0.0,   7,  false], // 高崖源瀑上层连绵丹霞主峰
      [0.0,   19.5, -4.5,  58, 41, 18, 0.0,   11, true],  // 瀑布正后方连绵湿润层理赤壁
      [-33.5, 18.0,  1.5,  44, 38, 19, 0.30,  23, false], // 左翼错叠红崖绝壁
      [32.0,  18.5,  6.5,  48, 39, 20, -0.26, 37, false], // 右翼连绵饱满前探丹霞峭壁
      [-60.0, 13.0, 10.5,  38, 28, 18, 0.54,  51, false], // 左外翼缓接山体红崖
      [58.0,  15.5, 19.5,  46, 34, 21, -0.40, 67, false], // 右侧前探饱满红崖（连贯自然）
    ];
    const wfYaw = wfGrp.rotation.y;
    for (const [rx, ry, rz, w, h, d, ryRot, sd, isWet] of cliffWalls) {
      const cw = new T.Mesh(buildDanxiaCliffWall(w, h, d, sd), isWet ? wetCliffMat : redCliffMat);
      cw.position.set(rx, ry, rz); cw.rotation.y = ryRot; wfGrp.add(cw);
      const cwC = Math.cos(wfYaw), cwS = Math.sin(wfYaw);
      addBoxCol(-364 + rx * cwC + rz * cwS, ry, -516 - rx * cwS + rz * cwC, w * 0.44, h * 0.48, d * 0.44, wfYaw + ryRot, 'rock', '赤壁峭崖');
    }
    // 嵌于峭壁岩隙的自然湿润跌水岩台（承托主/伴瀑跌落）+ 左侧从潭面拔地而起的连贯丹霞赤岩观瀑石柱岩肩！
    for (const [rx, ry, rz, sx, sy, sz, sd] of [
      [-1.0, 38.2, -1.2, 16.0, 4.6, 6.2, 19], [18.5, 30.2, 3.6, 6.8, 3.6, 4.6, 29], [-18.0, 28.6, 3.0, 6.4, 3.4, 4.4, 31],
      [-2.0, 20.5, 2.2, 8.2, 2.8, 4.4, 41], [4.5, 10.0, 4.6, 8.8, 2.9, 4.5, 47],
    ]) {
      const shelf = new T.Mesh(buildOrganicRock(sx, sy, sz, sd, true, true, 3), wetCliffMat);
      shelf.position.set(rx, ry, rz); wfGrp.add(shelf);
    }
    const pavButtress = new T.Mesh(buildDanxiaCliffWall(17.5, 31.0, 14.0, 53), redCliffMat);
    pavButtress.position.set(-32.2, 13.8, 10.8); pavButtress.rotation.y = 0.34; wfGrp.add(pavButtress);

    // 燕云宋风点睛奇观：「悬崖观瀑亭」（雄踞左侧前探丹霞悬崖石肩，1.38 倍恢弘比例 + 悬空寺式斜撑木牛腿稳稳扎入崖壁 + 反宇飞檐六角亭 + 朱漆斗拱暖灯！）
    {
      const wfCedarM = new T.MeshStandardMaterial({ color: 0x86281a, roughness: 0.64, envMapIntensity: 0.34 });
      const wfGoldM = new T.MeshStandardMaterial({ color: 0xd4aa4e, roughness: 0.40, metalness: 0.68 });
      const wfRoofM = new T.MeshStandardMaterial({ map: sharedRoof.map, normalMap: sharedRoof.normalMap, color: 0x505a64, roughness: 0.74 });
      const wfStoneM = new T.MeshStandardMaterial({ map: sharedAshlar.map, normalMap: sharedAshlar.normalMap, color: 0xbcbeb4, roughness: 0.90 });
      const wfDarkWoodM = new T.MeshStandardMaterial({ map: sharedBark.map, normalMap: sharedBark.normalMap, color: 0x422e1e, roughness: 0.86 });
      const cliffPav = new T.Group();
      cliffPav.position.set(-32.0, 29.8, 13.6);
      cliffPav.rotation.y = 0.44;
      cliffPav.scale.setScalar(1.38);
      // 悬空寺式斜插崖壁的厚实木牛腿斜撑与青石须弥台基（严密扎根丹霞岩肩，零凌空断柱！）
      for (const sx of [-2.0, 0, 2.0]) {
        const brace = new T.Mesh(new T.CylinderGeometry(0.16, 0.20, 4.6, 7), wfDarkWoodM);
        brace.position.set(sx, -2.1, 0.85); brace.rotation.x = 0.56; cliffPav.add(brace);
      }
      cliffPav.add(new T.Mesh(new T.CylinderGeometry(3.45, 4.15, 1.85, 6), wfStoneM).translateY(-0.52));
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2, px = Math.cos(a) * 2.55, pz = Math.sin(a) * 2.55;
        cliffPav.add(new T.Mesh(new T.CylinderGeometry(0.14, 0.16, 3.65, 8), wfCedarM).translateX(px).translateY(2.15).translateZ(pz));
        cliffPav.add(new T.Mesh(new T.CylinderGeometry(0.24, 0.28, 0.28, 8), wfStoneM).translateX(px).translateY(0.45).translateZ(pz));
        const a2 = ((k + 1) / 6) * Math.PI * 2;
        const mx = (px + Math.cos(a2) * 2.55) * 0.5, mz = (pz + Math.sin(a2) * 2.55) * 0.5;
        const rail = new T.Mesh(new T.BoxGeometry(2.45, 0.15, 0.24), wfCedarM);
        rail.position.set(mx, 1.10, mz); rail.rotation.y = -a - Math.PI / 6; cliffPav.add(rail);
        const dg = buildDouGong(wfCedarM, wfGoldM);
        dg.scale.setScalar(0.78);
        dg.position.set(px, 3.90, pz); dg.rotation.y = -a; cliffPav.add(dg);
      }
      const hexTop = buildSweepingHexRoof(4.48, 0.14, 2.42, 0.58, wfRoofM, wfRoofM);
      hexTop.position.y = 4.02; cliffPav.add(hexTop);
      cliffPav.add(new T.Mesh(new T.SphereGeometry(0.26, 8, 6).scale(1, 1.85, 1), wfGoldM).translateY(6.70));
      addLampGlow(cliffPav, 0, 3.20, 0, 0.22, 0.40, 26, 2.4, 0, skip);
      wfGrp.add(cliffPav);
    }

    // 苍翠巍峨 34 株峡谷崖冠与双翼古松林海（高大 2.1–2.9 倍松冠连绵铺满整个崖顶与左右山肩，彻底消除光秃黄土山脊！）
    const barkWfM = new T.MeshStandardMaterial({ map: sharedBark.map, normalMap: sharedBark.normalMap, color: 0x6c5e4e, roughness: 0.94 });
    const topPines = [
      [-56, 26.5, 8, 2.35, 0.18], [-46, 31.5, 4, 2.55, 0.16], [-38, 35.5, 0, 2.65, 0.15],
      [-26, 39.0, -4, 2.75, 0.12], [-15, 43.2, -9, 2.85, 0.08], [-4, 45.0, -11, 2.95, -0.05],
      [8, 44.5, -10, 2.90, -0.08], [19, 42.2, -7, 2.80, -0.12], [29, 39.0, -2, 2.70, -0.14],
      [38, 36.2, 4, 2.65, -0.16], [49, 32.5, 10, 2.60, -0.18], [60, 28.5, 16, 2.55, -0.16],
      [72, 24.0, 22, 2.45, -0.15], [84, 19.5, 28, 2.35, -0.12], [96, 16.5, 34, 2.20, -0.10],
      [-66, 21.0, 14, 2.30, 0.18], [-76, 17.0, 20, 2.15, 0.16],
      // 崖顶后排高岗松林（彻底遮住背后黄土山顶！）
      [-20, 44.5, -18, 2.85, 0.08], [-6, 46.8, -19, 2.95, 0.02], [10, 46.0, -18, 2.90, -0.06],
      [25, 42.5, -14, 2.75, -0.10], [42, 37.5, -4, 2.65, -0.14], [56, 33.0, 6, 2.55, -0.16],
      // 悬崖绝壁探身古松（护佑悬崖观瀑亭与瀑布左右岩缝，宋画青绿山水气韵！）
      [-40, 29.8, 12, 1.95, 0.24], [-24, 30.2, 9, 1.75, 0.22], [-26, 20.5, 7, 1.55, 0.24],
      [27, 28.5, 8, 1.85, -0.24], [38, 21.0, 13, 1.75, -0.22], [15, 37.5, -2, 2.25, -0.12],
      [-11, 38.2, -3, 2.30, 0.08], [3, 38.0, -2, 2.25, -0.06], [46, 27.5, 14, 2.20, -0.16],
      [-46, 23.0, 10, 2.10, 0.20], [66, 22.0, 20, 2.15, -0.15],
    ];
    for (const [px, py, pz, sc, lean] of topPines) {
      const pg = new T.Group(); pg.position.set(px, py, pz); pg.scale.setScalar(sc);
      const tr = new T.Mesh(new T.CylinderGeometry(0.13, 0.28, 4.6, 7), barkWfM); tr.position.y = 2.1; tr.rotation.z = lean; pg.add(tr);
      const can = buildPineCanopy(rnd); can.position.set(-lean * 2.0, 0.18, 0); pg.add(can);
      wfGrp.add(pg);
    }
    // 晴朗日照下穿过峡谷水雾的柔和丁达尔斜射光束（严格换行 #include，零着色器报错！）
    wfRayMat = new T.ShaderMaterial({
      transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending, fog: true,
      uniforms: Object.assign(T.UniformsUtils.clone(T.UniformsLib.fog), { uOp: { value: 0.14 } }),
      vertexShader: `
        varying vec2 vUv;
        #include <fog_pars_vertex>
        void main(){
          vUv = uv;
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: `
        uniform float uOp;
        varying vec2 vUv;
        #include <fog_pars_fragment>
        void main(){
          float beam = smoothstep(0.0, 0.45, vUv.x) * smoothstep(1.0, 0.55, vUv.x);
          float vFade = smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.25, vUv.y);
          float streak = 0.65 + 0.35 * sin(vUv.x * 18.8 + 0.5);
          float a = beam * vFade * streak * uOp;
          if (a < 0.004) discard;
          gl_FragColor = vec4(1.0, 0.94, 0.80, a);
          #include <fog_fragment>
        }`,
    });
    const ray1 = new T.Mesh(new T.PlaneGeometry(20, 46), wfRayMat);
    ray1.position.set(-4, 22, 13.5); ray1.rotation.z = -0.34; wfGrp.add(ray1); skip.add(ray1);
    const ray2 = new T.Mesh(new T.PlaneGeometry(16, 42), wfRayMat);
    ray2.position.set(11, 20, 15.5); ray2.rotation.z = -0.32; wfGrp.add(ray2); skip.add(ray2);
    // 58 × 36 m 精准对准瀑底冲击线的沸腾翡翠白沫激浪环（彻底柔化瀑布入水硬切线！）
    const poolMesh = new T.Mesh(new T.PlaneGeometry(58, 36).rotateX(-Math.PI / 2), wfPoolMat);
    poolMesh.position.set(0.5, 0.08, 12.6); wfGrp.add(poolMesh); skip.add(poolMesh);
    // 直接挂在 wfGrp 瀑布落水线 + 中层跌水台上的 16 团升腾云雾水汽（瀑水轰鸣入雾极具燕云山水气势！）
    wfMists = [];
    for (let i = 0; i < 16; i++) {
      const mistM = new T.SpriteMaterial({ map: sharedMist, color: 0xf4f8fc, transparent: true, opacity: i < 12 ? 0.74 : 0.56, depthWrite: false });
      const sp = new T.Sprite(mistM);
      const isUpper = i >= 12;
      const x0 = isUpper ? (i - 13.5) * 7.5 : (i - 5.5) * 4.4;
      const y0 = isUpper ? 28.0 + (i % 2) * 3.2 : 1.5 + (i % 3) * 2.1;
      const z0 = isUpper ? 2.2 + (i % 2) * 1.4 : 12.2 + (i % 4) * 1.8;
      sp.position.set(x0, y0, z0);
      sp.scale.set(isUpper ? 16 : 19 + (i % 3) * 6, isUpper ? 7.5 : 9.2 + (i % 2) * 3.4, 1);
      sp.userData = { x0, y0, z0, ph: i * 0.31 };
      wfGrp.add(sp); wfMists.push(sp); skip.add(sp);
    }
    grp.add(wfGrp);
    R3.hideInReflection = (R3.hideInReflection || []).concat(wfMists, [rainbowMesh, ray1, ray2]);

    // 潭边左右两侧巍峨半没水苔藓赤岩巨石（高细分柔和风化岩面 + 水雾柔融，绝无低模棱角高光！）
    const boulders = [
      [-322, 0.2, -504, 6.2, 3.6, 5.2, 1], [-364, 0.4, -476, 6.8, 3.9, 5.6, 2],
      [-308, -0.1, -474, 5.0, 2.6, 4.4, 4], [-352, -0.2, -468, 4.2, 2.3, 3.8, 5],
    ];
    for (const [bx, by, bz, sx, sy, sz, sd] of boulders) {
      const rk = new T.Mesh(buildOrganicRock(sx, sy, sz, sd * 5.1, true, true, 4), wetCliffMat);
      rk.position.set(bx, by, bz); grp.add(rk);
      W.obstacles.push({ x: bx, z: bz, r: Math.max(sx, sz) * 0.78 });
    }

    R3.mergeStatic(grp, skip);
    R3.scene.add(grp);
    W.landmarks.push({ id: 'red_cliff', x: -315, z: -475, rVis: 480, grp });
  }

  // ---------- 4. 雪峰镜湖（古木航标灯塔 + 风化冰川花岗岩暗礁）----------
  let buoyGrp;
  function buildSnowCenter(cx, cz) {
    const grp = new T.Group(), skip = new Set();
    const woodM = new T.MeshStandardMaterial({ map: sharedBark.map, normalMap: sharedBark.normalMap, color: 0x6a4e36, roughness: 0.88 });
    const rockM = makeRockMat({ vertexColors: true, roughness: 0.92, rep: 1.6 });
    buoyGrp = new T.Group(); buoyGrp.position.set(cx - 11, 0, cz - 24);
    const baseB = new T.Mesh(new T.CylinderGeometry(0.76, 0.90, 0.65, 10), woodM); baseB.position.y = 0.05; buoyGrp.add(baseB);
    const mast = new T.Mesh(new T.CylinderGeometry(0.09, 0.13, 3.4, 8), woodM); mast.position.y = 1.7; buoyGrp.add(mast);
    const crossBar = new T.Mesh(new T.BoxGeometry(0.95, 0.10, 0.10), woodM); crossBar.position.y = 2.85; buoyGrp.add(crossBar);
    const capB = new T.Mesh(new T.ConeGeometry(0.28, 0.20, 6), new T.MeshStandardMaterial({ color: 0x26282a, roughness: 0.65, metalness: 0.5 })); capB.position.y = 3.70; buoyGrp.add(capB);
    addLampGlow(buoyGrp, 0, 3.42, 0, 0.16, 0.36, 26, 2.1, 1, skip);
    R3.mergeStatic(buoyGrp, skip);
    grp.add(buoyGrp); skip.add(buoyGrp);
    W.obstacles.push({ x: cx - 11, z: cz - 24, r: 1.7 });
    addCylCol(cx - 11, -0.5, 3.85, cz - 24, 0.92, 'wood', '航标灯塔');

    const shoals = [[16, -28, 3.2, 1.05, 11], [21.5, -31, 2.4, 0.72, 17], [12.5, -34, 1.8, 0.48, 23], [24, -25, 1.5, 0.38, 29]];
    for (const [dx, dz, r, h, sd] of shoals) {
      const m = new T.Mesh(buildOrganicRock(r * 1.18, h + 0.38, r * 0.96, sd, true, false, 2), rockM);
      m.position.set(cx + dx, h * 0.15 - 0.15, cz + dz); m.rotation.y = dx; grp.add(m);
      W.obstacles.push({ x: cx + dx, z: cz + dz, r: r * 1.05 });
      addCylCol(cx + dx, -0.5, h + 0.35, cz + dz, r * 1.02, 'rock', '冰川暗礁');
    }
    R3.mergeStatic(grp, skip);
    R3.scene.add(grp);
    W.landmarks.push({ id: 'snow_center', x: cx, z: cz, rVis: 380, grp });
  }

  // ---------- 5. 沉木幽谷 & 东岸小青瓦渔家吊脚楼与转动水车（162 → ~9 次绘制！）----------
  let waterWheel, woodsMists = [], wheelPos = new T.Vector3(380, 0, -280);
  function buildSunkenWoods(cx, cz) {
    const grp = new T.Group(), rnd = FG.rng(9127), land = FG.land, skip = new Set();
    const deadWoodM = new T.MeshStandardMaterial({ map: sharedBark.map, normalMap: sharedBark.normalMap, color: 0x6c5e4e, roughness: 0.94 });
    const wetWoodM = new T.MeshStandardMaterial({ map: sharedBark.map, normalMap: sharedBark.normalMap, color: 0x3b3328, roughness: 0.48, envMapIntensity: 0.55 });
    const roofM = new T.MeshStandardMaterial({ map: sharedRoof.map, normalMap: sharedRoof.normalMap, roughness: 0.86 });
    const wallM = new T.MeshStandardMaterial({ map: sharedBark.map, normalMap: sharedBark.normalMap, color: 0x8a6948, roughness: 0.90 });
    const trimM = new T.MeshStandardMaterial({ color: 0x382416, roughness: 0.82 });

    // 32 株真实风化银灰枯柏/水杉沉木（带放射状板根入水 + 曲折多杈一级/二级分叉枝梢 + 湿润暗色水渍脚，彻底告别直角黑天线木棍！）
    const silverWoodM = new T.MeshStandardMaterial({ map: sharedBark.map, normalMap: sharedBark.normalMap, color: 0xa69c8e, roughness: 0.94, envMapIntensity: 0.24 });
    let cnt = 0;
    for (let i = 0; i < 160 && cnt < 32; i++) {
      const a = rnd() * 6.28, r = 20 + rnd() * 72;
      const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
      if (land && land.lakeSd(x, z) > -2.5) continue;
      const H = 3.2 + rnd() * 5.4, rad = 0.16 + rnd() * 0.20;
      const tg = new T.Group(); tg.position.set(x, -0.5, z);
      const leanX = (rnd() - 0.5) * 1.45, leanZ = (rnd() - 0.5) * 1.45;
      const midTwistX = (rnd() - 0.5) * 0.65, midTwistZ = (rnd() - 0.5) * 0.65;
      const tCurve = new T.CatmullRomCurve3([
        new T.Vector3(0, 0, 0),
        new T.Vector3(leanX * 0.22 + midTwistX * 0.5, H * 0.32, leanZ * 0.22 + midTwistZ * 0.5),
        new T.Vector3(leanX * 0.62 - midTwistX * 0.35, H * 0.68, leanZ * 0.62 - midTwistZ * 0.35),
        new T.Vector3(leanX, H, leanZ),
      ]);
      const tGeo = new T.TubeGeometry(tCurve, 10, rad * 0.84, 7, false);
      const tpa = tGeo.attributes.position;
      for (let vi = 0; vi < tpa.count; vi++) {
        const vy = tpa.getY(vi), fy = clamp(vy / H, 0, 1);
        const ct = tCurve.getPoint(fy);
        const knot = 1 + 0.12 * Math.sin(fy * 16 + i);
        const taper = lerp(1.52, 0.22, Math.pow(fy, 0.68)) * knot;
        tpa.setXYZ(vi, ct.x + (tpa.getX(vi) - ct.x) * taper, vy, ct.z + (tpa.getZ(vi) - ct.z) * taper);
      }
      tGeo.computeVertexNormals();
      tg.add(new T.Mesh(tGeo, silverWoodM));
      // 4 道放射状自然板根脊 + 浸水深湿水渍基座
      const base = new T.Mesh(new T.CylinderGeometry(rad * 1.05, rad * 1.85, 1.15, 7), wetWoodM);
      base.position.y = 0.44; tg.add(base);
      for (let rb = 0; rb < 4; rb++) {
        const ra = (rb / 4) * Math.PI * 2 + rnd() * 0.6;
        const rCurve = new T.CatmullRomCurve3([
          new T.Vector3(Math.cos(ra) * rad * 0.4, 1.05, Math.sin(ra) * rad * 0.4),
          new T.Vector3(Math.cos(ra) * rad * 1.5, 0.52, Math.sin(ra) * rad * 1.5),
          new T.Vector3(Math.cos(ra) * rad * 2.4, 0.02, Math.sin(ra) * rad * 2.4),
        ]);
        tg.add(new T.Mesh(new T.TubeGeometry(rCurve, 4, rad * 0.28, 5, false), wetWoodM));
      }
      // 3–5 条上扬盘曲的主干枯枝 + 二级细杈（自然树冠分叉节奏，绝非水平直角细棍！）
      const nb = 3 + ((rnd() * 3) | 0);
      const baseAz = rnd() * 6.28;
      for (let b = 0; b < nb; b++) {
        const fy = 0.36 + (b / nb) * 0.48 + rnd() * 0.06;
        const p0 = tCurve.getPoint(clamp(fy, 0.25, 0.90));
        const az = baseAz + (b / nb) * Math.PI * 2 + (rnd() - 0.5) * 0.72;
        const bLen = 1.15 + rnd() * 2.15, upB = 0.95 + rnd() * 1.85;
        const p1 = new T.Vector3(p0.x + Math.cos(az) * bLen * 0.46, p0.y + upB * 0.52, p0.z + Math.sin(az) * bLen * 0.46);
        const p2 = new T.Vector3(p0.x + Math.cos(az + 0.38) * bLen, p0.y + upB, p0.z + Math.sin(az + 0.38) * bLen);
        const bCurve = new T.CatmullRomCurve3([p0, p1, p2]);
        const bGeo = new T.TubeGeometry(bCurve, 6, rad * 0.30, 5, false);
        const bpa = bGeo.attributes.position;
        for (let vi = 0; vi < bpa.count; vi++) {
          const ring = Math.floor(vi / 6) / 6;
          const ct = bCurve.getPoint(clamp(ring, 0, 1));
          const tap = lerp(1.18, 0.22, ring);
          bpa.setXYZ(vi, ct.x + (bpa.getX(vi) - ct.x) * tap, ct.y + (bpa.getY(vi) - ct.y) * tap, ct.z + (bpa.getZ(vi) - ct.z) * tap);
        }
        bGeo.computeVertexNormals();
        tg.add(new T.Mesh(bGeo, silverWoodM));
        // 二级枯杈分枝
        const twAz = az + (b % 2 === 0 ? 0.65 : -0.65);
        const twLen = 0.55 + rnd() * 0.95;
        const twCurve = new T.CatmullRomCurve3([
          p1,
          new T.Vector3(p1.x + Math.cos(twAz) * twLen * 0.55, p1.y + 0.42 + rnd() * 0.55, p1.z + Math.sin(twAz) * twLen * 0.55),
          new T.Vector3(p1.x + Math.cos(twAz + 0.3) * twLen, p1.y + 0.75 + rnd() * 0.72, p1.z + Math.sin(twAz + 0.3) * twLen),
        ]);
        tg.add(new T.Mesh(new T.TubeGeometry(twCurve, 4, rad * 0.11, 4, false), silverWoodM));
      }
      grp.add(tg);
      if (rad > 0.28) W.obstacles.push({ x, z, r: rad + 0.35 });
      addCylCol(x + leanX * 0.35, -0.6, H - 0.2, z + leanZ * 0.35, rad * 1.15 + 0.16, 'wood', '古沉木');
      cnt++;
    }

    // 漂浮幽谷低雾带
    const mistM = new T.SpriteMaterial({ map: sharedMist, transparent: true, opacity: 0.56, depthWrite: false });
    woodsMists = [];
    for (let i = 0; i < 7; i++) {
      const sp = new T.Sprite(mistM);
      const a = (i / 7) * 6.28, r = 18 + (i % 3) * 18;
      sp.position.set(cx + Math.cos(a) * r, 1.3 + (i % 2) * 0.9, cz + Math.sin(a) * r);
      sp.scale.set(26 + (i % 3) * 8, 5.2 + (i % 2) * 1.8, 1);
      sp.userData = { x0: sp.position.x, ph: i * 1.1 };
      grp.add(sp); woodsMists.push(sp); skip.add(sp);
    }

    // 东岸正宗江南「粉墙黛瓦」临水古民居（三叠马头墙 + 温润米白灰墙 + 黛瓦翘檐 + 临水美人靠木廊 + 朱红灯笼 + 垂柳水车！）
    let vx = 385, vz = -285;
    if (land && land.lakeSd) {
      for (let sx = 320; sx <= 480; sx += 2) {
        if (land.lakeSd(sx, -285) >= 3.5) { vx = sx; vz = -285; break; }
      }
    }
    const vh = land ? Math.max(0.45, land.height(vx, vz)) : 0.8;
    const plasterM = new T.MeshStandardMaterial({ map: sharedPlaster, color: 0xe6e0d4, roughness: 0.92, envMapIntensity: 0.28 });
    const slateRoofM = new T.MeshStandardMaterial({ map: sharedRoof.map, normalMap: sharedRoof.normalMap, color: 0x363b42, roughness: 0.78 });
    const redLanMat = new T.MeshStandardMaterial({ color: 0xd63222, emissive: 0xff4518, emissiveIntensity: 0.42, roughness: 0.42 });
    const cabin = new T.Group(); cabin.position.set(vx, vh, vz); cabin.rotation.y = -Math.PI * 0.52;
    // 青石河埠护岸长驳 + 亲水石阶水埠头 + 临水悬挑老木观湖平台（建筑自然生根于江南青石驳岸，绝不孤立飘在荒沙坡上！）
    const stoneBankM = new T.MeshStandardMaterial({ map: sharedAshlar.map, normalMap: sharedAshlar.normalMap, color: 0x9b9e96, roughness: 0.92 });
    const baseStone = new T.Mesh(new T.BoxGeometry(22.0, 2.2, 6.2), stoneBankM);
    baseStone.position.set(1.2, -0.55, 0.6); cabin.add(baseStone);
    // 亲水青石台阶水埠头（三级石阶直没湖面，乌篷船停靠感拉满！）
    for (let st = 0; st < 4; st++) {
      const step = new T.Mesh(new T.BoxGeometry(3.2, 0.24, 0.65), stoneBankM);
      step.position.set(5.4, 0.32 - st * 0.24, 3.6 + st * 0.52); cabin.add(step);
    }
    for (const px of [-3.6, -1.2, 1.2, 3.6]) {
      const pile = new T.Mesh(new T.CylinderGeometry(0.14, 0.17, 2.5, 7), wetWoodM);
      pile.position.set(px, -0.70, 3.85); cabin.add(pile);
    }
    const deck = new T.Mesh(new T.BoxGeometry(8.0, 0.22, 7.0), wetWoodM);
    deck.position.set(0, 0.54, 0.8); cabin.add(deck);
    // 临水前廊美人靠护栏与深棕木廊柱 + 檐下挑梁
    for (const rx of [-3.7, -1.85, 0, 1.85, 3.7]) {
      const rp = new T.Mesh(new T.BoxGeometry(0.13, 1.02, 0.13), trimM);
      rp.position.set(rx, 1.12, 4.10); cabin.add(rp);
      if (Math.abs(rx) > 3.2 || Math.abs(rx) < 0.1) {
        const ep = new T.Mesh(new T.CylinderGeometry(0.11, 0.12, 3.55, 7), trimM);
        ep.position.set(rx, 2.35, 3.98); cabin.add(ep);
      }
    }
    const topRail = new T.Mesh(new T.BoxGeometry(7.6, 0.10, 0.18), trimM); topRail.position.set(0, 1.60, 4.10); cabin.add(topRail);
    const benchRail = new T.Mesh(new T.BoxGeometry(7.6, 0.08, 0.34), wallM); benchRail.position.set(0, 1.02, 3.94); cabin.add(benchRail);
    // 主楼二层江南粉墙 + 两侧对称标志性三叠阶梯「马头墙」配黛瓦翘顶 + 东侧连体矮厢房与黛瓦粉墙院落！
    const house = new T.Mesh(new T.BoxGeometry(7.4, 4.5, 4.8), plasterM); house.position.set(0, 2.86, 0.15); cabin.add(house);
    for (const side of [-1, 1]) {
      const gx = side * 3.84;
      const steps = [[0.15, 5.4, 5.2], [0.15, 3.9, 6.1], [0.15, 2.2, 6.9]];
      for (const [gz, gw, gh] of steps) {
        const mw = new T.Mesh(new T.BoxGeometry(0.34, gh, gw), plasterM);
        mw.position.set(gx, gh * 0.5 + 0.54, gz); cabin.add(mw);
        const cap = new T.Mesh(new T.BoxGeometry(0.62, 0.18, gw + 0.42), slateRoofM);
        cap.position.set(gx, gh + 0.64, gz); cabin.add(cap);
      }
    }
    // 右侧连体一层江南偏房（升级真曲率反宇飞檐黛瓦顶）与古典粉墙「月洞门」水乡小院！
    const wing = new T.Mesh(new T.BoxGeometry(4.8, 2.75, 4.0), plasterM);
    wing.position.set(6.3, 1.92, -0.35); cabin.add(wing);
    const wingRoof = buildCurvedChineseRoof(5.3, 5.1, 1.15, 0.45, 0.24, slateRoofM, slateRoofM, null);
    wingRoof.position.set(6.3, 3.15, -0.35); cabin.add(wingRoof);
    const wingWin = new T.Mesh(new T.BoxGeometry(1.1, 0.9, 0.12), trimM); wingWin.position.set(6.3, 2.05, 1.66); cabin.add(wingWin);
    const wingGlowM = new T.MeshStandardMaterial({ color: 0xffdf9c, emissive: 0xff9a34, emissiveIntensity: 0.3 });
    const wingGlow = new T.Mesh(new T.PlaneGeometry(0.92, 0.72), wingGlowM); wingGlow.position.set(6.3, 2.05, 1.73); cabin.add(wingGlow); skip.add(wingGlow);
    lamps.push({ mesh: wingGlow, halo: null, wp: new T.Vector3(), maxInt: 0, maxHalo: 0, pulse: 0 });
    // 古典江南粉墙「月洞门」院墙 + 黛瓦墙帽（围合江南水院意境）
    {
      const ywSh = new T.Shape();
      ywSh.moveTo(-2.7, 0); ywSh.lineTo(2.7, 0); ywSh.lineTo(2.7, 2.2); ywSh.lineTo(-2.7, 2.2); ywSh.closePath();
      const hole = new T.Path(); hole.absarc(0, 1.02, 0.78, 0, Math.PI * 2, true);
      ywSh.holes.push(hole);
      const ywGeo = new T.ExtrudeGeometry(ywSh, { depth: 0.28, bevelEnabled: false });
      ywGeo.translate(0, 0, -0.14);
      const moonWall = new T.Mesh(ywGeo, plasterM);
      moonWall.position.set(10.0, 0.48, 1.25); cabin.add(moonWall);
      const yardCap = new T.Mesh(new T.BoxGeometry(5.65, 0.18, 0.54), slateRoofM);
      yardCap.position.set(10.0, 2.74, 1.25); cabin.add(yardCap);
    }
    // 临水左侧悬挑「美人靠古茶廊」（踏水木桩 + 飞檐黛瓦长顶 + 朱栏宫灯，宋风江南枕河茶肆韵味！）
    {
      const tea = new T.Group(); tea.position.set(-7.2, 0.0, 3.0);
      for (const tx of [-2.4, 0, 2.4]) for (const tz of [-1.2, 1.2]) {
        tea.add(new T.Mesh(new T.CylinderGeometry(0.11, 0.14, 2.4, 7), wetWoodM).translateX(tx).translateY(-0.62).translateZ(tz));
      }
      tea.add(new T.Mesh(new T.BoxGeometry(5.4, 0.18, 3.0), wetWoodM).translateY(0.54));
      for (const tx of [-2.4, 0, 2.4]) {
        tea.add(new T.Mesh(new T.CylinderGeometry(0.10, 0.11, 2.75, 7), trimM).translateX(tx).translateY(1.92).translateZ(1.32));
        tea.add(new T.Mesh(new T.CylinderGeometry(0.10, 0.11, 2.75, 7), trimM).translateX(tx).translateY(1.92).translateZ(-1.32));
      }
      tea.add(new T.Mesh(new T.BoxGeometry(5.2, 0.10, 0.16), trimM).translateY(1.48).translateZ(1.36));
      tea.add(new T.Mesh(new T.BoxGeometry(5.2, 0.08, 0.30), wallM).translateY(0.96).translateZ(1.20));
      const teaRoof = buildCurvedChineseRoof(5.6, 3.6, 1.02, 0.62, 0.34, slateRoofM, slateRoofM, null);
      teaRoof.position.y = 3.22; tea.add(teaRoof);
      const tLan = new T.Mesh(new T.SphereGeometry(0.15, 8, 6).scale(1, 1.24, 1), redLanMat);
      tLan.position.set(0, 2.75, 1.32); tea.add(tLan); skip.add(tLan);
      addLampGlow(tea, 0, 2.75, 1.32, 0.09, 0.20, 0, 1.9, 0, skip);
      cabin.add(tea);
    }
    // 亲水青石水埠旁老旧系舟木桩
    for (const [sx, sz] of [[3.5, 5.2], [7.2, 5.5], [7.8, 4.4]]) {
      const mk = new T.Mesh(new T.CylinderGeometry(0.07, 0.09, 1.65, 7), wetWoodM);
      mk.position.set(sx, -0.08, sz); mk.rotation.z = (sx - 5.5) * 0.03; cabin.add(mk);
    }

    // 主楼黛瓦真曲率「反宇飞檐」双坡翘角屋顶 + 白灰正脊线
    const mainHouseRoof = buildCurvedChineseRoof(8.0, 9.4, 1.62, 0.68, 0.34, slateRoofM, slateRoofM, null);
    mainHouseRoof.position.set(0, 4.96, 0.55); cabin.add(mainHouseRoof);
    const whiteTrim = new T.Mesh(new T.BoxGeometry(7.9, 0.10, 0.30), plasterM); whiteTrim.position.set(0, 6.50, 0.55); cabin.add(whiteTrim);
    // 一层雕花木门与古雅江南九宫细木花格窗（带青瓦挑窗檐 + 温润琥珀内透窗纸，告别生硬大黄方块！）+ 廊檐双盏江南朱红宫灯
    const door = new T.Mesh(new T.BoxGeometry(1.22, 2.20, 0.10), trimM); door.position.set(0, 1.72, 2.58); cabin.add(door);
    for (const [wx, wy] of [[-2.1, 2.25], [2.1, 2.25], [-1.8, 4.15], [1.8, 4.15]]) {
      const frame = new T.Mesh(new T.BoxGeometry(1.28, 1.10, 0.14), trimM); frame.position.set(wx, wy, 2.56); cabin.add(frame);
      const sill = new T.Mesh(new T.BoxGeometry(1.42, 0.08, 0.24), trimM); sill.position.set(wx, wy - 0.56, 2.62); cabin.add(sill);
      const wEave = new T.Mesh(new T.BoxGeometry(1.48, 0.08, 0.36), slateRoofM);
      wEave.position.set(wx, wy + 0.60, 2.70); wEave.rotation.x = 0.28; cabin.add(wEave);
      const winM = new T.MeshStandardMaterial({ color: 0xf2c882, emissive: 0xd87a24, emissiveIntensity: 0.22 });
      const win = new T.Mesh(new T.PlaneGeometry(1.08, 0.92), winM);
      win.position.set(wx, wy, 2.63); cabin.add(win); skip.add(win);
      lamps.push({ mesh: win, halo: null, wp: new T.Vector3(), maxInt: 0, maxHalo: 0, pulse: 0 });
      // 精致 3×3 江南雕花木窗棂
      for (const dy of [-0.16, 0.16]) {
        cabin.add(new T.Mesh(new T.BoxGeometry(1.10, 0.042, 0.06), trimM).translateX(wx).translateY(wy + dy).translateZ(2.64));
      }
      for (const dx of [-0.26, 0.0, 0.26]) {
        cabin.add(new T.Mesh(new T.BoxGeometry(0.042, 0.94, 0.06), trimM).translateX(wx + dx).translateY(wy).translateZ(2.64));
      }
    }
    const eaveBeam = new T.Mesh(new T.BoxGeometry(7.6, 0.14, 0.16), trimM); eaveBeam.position.set(0, 4.02, 3.98); cabin.add(eaveBeam);
    for (const lx of [-2.4, 2.4]) {
      const rod = new T.Mesh(new T.CylinderGeometry(0.022, 0.022, 0.56, 6), trimM);
      rod.position.set(lx, 3.74, 3.98); cabin.add(rod);
      const capT = new T.Mesh(new T.CylinderGeometry(0.14, 0.16, 0.06, 8), trimM); capT.position.set(lx, 3.50, 3.98); cabin.add(capT);
      const capB = new T.Mesh(new T.CylinderGeometry(0.13, 0.10, 0.06, 8), trimM); capB.position.set(lx, 3.06, 3.98); cabin.add(capB);
      const rLan = new T.Mesh(new T.SphereGeometry(0.18, 10, 8).scale(1, 1.24, 1), redLanMat);
      rLan.position.set(lx, 3.28, 3.98); cabin.add(rLan); skip.add(rLan);
      addLampGlow(cabin, lx, 3.28, 3.98, 0.10, 0.22, lx < 0 ? 30 : 0, 2.2, 0, skip);
    }
    // 屋旁双株婀娜拂水垂柳 + 驳岸苍翠山石衬底
    for (const [wx, wz, ld, sc] of [[-7.6, 2.4, 1.35, 1.15], [10.6, 2.8, 1.75, 1.12]]) {
      const wl = buildWeepingWillow(wetWoodM, rnd, ld);
      wl.position.set(wx, -0.1, wz); wl.scale.setScalar(sc);
      cabin.add(wl);
    }
    const bankRockM = makeRockMat({ vertexColors: true, roughness: 0.90, rep: 1.8 });
    for (const [rx, rz, sx, sy, sz, sd] of [[-8.5, 3.2, 2.4, 1.2, 1.9, 2], [11.5, 3.0, 2.8, 1.3, 2.1, 5], [-5.2, 4.1, 1.8, 0.9, 1.5, 7]]) {
      const brk = new T.Mesh(buildOrganicRock(sx, sy, sz, sd * 4.3, true, false, 2), bankRockM);
      brk.position.set(rx, -0.25, rz); cabin.add(brk);
    }

    // 侧挂缓慢转动的木水车（双道木轮圈 + 10 组幅条与水斗 + 引水木槽）
    const chute = new T.Mesh(new T.BoxGeometry(0.50, 0.22, 2.8), wetWoodM);
    chute.position.set(-4.05, 2.65 - vh, 0.5); chute.rotation.x = 0.18; cabin.add(chute);
    waterWheel = new T.Group();
    waterWheel.position.set(-4.05, 0.85 - vh, 1.7);
    for (const ox of [-0.24, 0.24]) {
      const rim = new T.Mesh(new T.TorusGeometry(1.75, 0.075, 6, 20), wetWoodM);
      rim.rotation.y = Math.PI / 2; rim.position.x = ox; waterWheel.add(rim);
    }
    const hub = new T.Mesh(new T.CylinderGeometry(0.18, 0.18, 0.85, 10).rotateZ(Math.PI / 2), trimM);
    waterWheel.add(hub);
    for (let k = 0; k < 10; k++) {
      const ang = (k / 10) * Math.PI * 2;
      const spoke = new T.Mesh(new T.BoxGeometry(0.10, 3.45, 0.08), deadWoodM);
      spoke.rotation.x = ang; waterWheel.add(spoke);
      const paddle = new T.Mesh(new T.BoxGeometry(0.58, 0.26, 0.06), wetWoodM);
      paddle.position.set(0, Math.cos(ang) * 1.72, Math.sin(ang) * 1.72);
      paddle.rotation.x = ang; waterWheel.add(paddle);
    }
    R3.mergeStatic(waterWheel);
    cabin.add(waterWheel); skip.add(waterWheel);
    wheelPos.set(vx - 3.8, 0, vz);
    grp.add(cabin);
    // 东岸水乡古宅、古茶廊与转动水车 3D 实体碰撞体
    addGroupBoxCol(vx, vh, vz, cabin.rotation.y, 0, 3.2, 0.4, 4.3, 3.4, 3.9, 'wood', '江南水乡古宅');
    addGroupBoxCol(vx, vh, vz, cabin.rotation.y, -7.2, 2.0, 3.0, 2.9, 2.2, 1.9, 'wood', '临水古茶廊');
    addGroupBoxCol(vx, vh, vz, cabin.rotation.y, 6.3, 2.2, -0.35, 2.8, 2.1, 2.5, 'stone', '水乡厢房');
    addGroupBoxCol(vx, vh, vz, cabin.rotation.y, -4.05, 0.85 - vh, 1.7, 0.55, 1.85, 1.85, 'wood', '木水车');

    R3.mergeStatic(grp, skip);
    R3.scene.add(grp);
    W.landmarks.push({ id: 'sunken_woods', x: cx + 25, z: cz + 15, rVis: 360, grp });
  }

  // ---------- 6. 雾松孤屿（花岗松林孤岛 + 飞檐斗拱金匾朱漆大牌坊 + 雕花六角石灯笼，74 → ~9 次绘制！）----------
  let isleMists = [];
  function buildMistIsle(ix, iz) {
    const grp = new T.Group(), rnd = FG.rng(4421), land = FG.land, skip = new Set();
    const rockM = makeRockMat({ color: 0xc8cac0, vertexColors: true, roughness: 0.90, rep: 2.2 });
    const barkM = new T.MeshStandardMaterial({ map: sharedBark.map, normalMap: sharedBark.normalMap, color: 0x6c5e4e, roughness: 0.94 });
    const cedarM = new T.MeshStandardMaterial({ color: 0x7e2519, roughness: 0.66, envMapIntensity: 0.34 });
    const goldM = new T.MeshStandardMaterial({ color: 0xd0a246, roughness: 0.40, metalness: 0.68 });
    const roofM = new T.MeshStandardMaterial({ map: sharedRoof.map, normalMap: sharedRoof.normalMap, color: 0x525d68, roughness: 0.74, envMapIntensity: 0.38 });
    const stoneM = new T.MeshStandardMaterial({ map: sharedAshlar.map, normalMap: sharedAshlar.normalMap, color: 0xbcbeb4, roughness: 0.90 });

    // 紧贴孤岛水际线与西南前坡的苍白太湖/花岗岩嶙峋叠石层（明亮青灰岩面 + 丰富山石轮廓，彻底告别平滑绿土馒头！）
    const rimRocks = [
      [-28, 15, 4.6, 2.8, 3.8, 1], [29, 9, 4.4, 2.6, 3.6, 2],
      [-14, -25, 4.6, 2.8, 3.8, 3], [19, -23, 4.2, 2.5, 3.5, 4],
      [6, 26, 4.8, 2.6, 3.8, 5], [-31, -5, 4.2, 2.4, 3.4, 6],
      [-20, 20, 5.2, 3.2, 4.2, 7], [23, 18, 4.6, 2.8, 3.8, 8],
      // 西南迎客山坡两侧护阶叠石（左右错落夹侍 16 级青石登山古阶，绝不遮埋石阶！）
      [-20, 15, 5.4, 3.2, 4.4, 9], [4, 17, 5.2, 3.0, 4.2, 10],
      [-23, 8, 5.2, 3.4, 4.2, 11], [14, 13, 5.0, 2.9, 4.0, 12],
      [1, 23, 5.0, 2.5, 3.8, 13], [12, 21, 4.8, 2.4, 3.6, 14],
    ];
    for (const [dx, dz, sx, sy, sz, sd] of rimRocks) {
      const th = land ? land.height(ix + dx, iz + dz) : 0;
      const isSlope = sd >= 9;
      const y = isSlope ? Math.max(0.3, th - 1.55) : Math.min(0.20, th - 0.35);
      const rk = new T.Mesh(buildOrganicRock(sx, sy, sz, sd * 3.7, !isSlope, false, 4), rockM);
      rk.position.set(ix + dx, y, iz + dz); rk.receiveShadow = true; grp.add(rk);
    }

    // 14 株葱郁环坡古松（左右错落烘托山顶重檐六角亭，正西南中轴敞亮通透一览全亭风华！）
    const pines = [
      [-15, -5, 1.65, 0.16], [11, -7, 1.72, -0.14], [-21, 5, 1.42, 0.22],
      [16, 5, 1.48, -0.20], [1, -15, 1.58, 0.08], [14, 14, 1.38, -0.18],
      [-20, -8, 1.38, 0.20], [19, -5, 1.36, -0.18], [-12, -13, 1.45, 0.14],
      [8, 18, 1.25, -0.22], [-23, 12, 1.28, 0.22], [22, 11, 1.32, -0.20],
      [-8, -12, 1.48, 0.12], [6, -12, 1.52, -0.12],
    ];
    for (const [dx, dz, sc, lean] of pines) {
      const py = land ? Math.max(1.2, land.height(ix + dx, iz + dz) - 0.3) : 2.5;
      const pg = new T.Group(); pg.position.set(ix + dx, py, iz + dz); pg.scale.setScalar(sc);
      const tr = new T.Mesh(new T.CylinderGeometry(0.15, 0.32, 4.8, 8), barkM); tr.position.y = 2.2; tr.rotation.z = lean; pg.add(tr);
      const can = buildPineCanopy(rnd); can.position.set(-lean * 2.4, 0.2, 0); pg.add(can);
      grp.add(pg);
    }
    // 临水四株婀娜江南垂柳环抱孤屿青石岸坡，柔化坡线更添西湖烟柳意境！
    for (const [dx, dz, ld, sc] of [[-24, 14, 2.4, 1.22], [18, 18, 0.8, 1.18], [8, 24, 1.4, 1.12], [-27, 2, 2.9, 1.15]]) {
      const py = land ? Math.max(0.2, land.height(ix + dx, iz + dz) - 0.2) : 0.4;
      const wl = buildWeepingWillow(barkM, rnd, ld);
      wl.position.set(ix + dx, py, iz + dz); wl.scale.setScalar(sc);
      grp.add(wl);
    }

    // 燕云宋明古韵宏伟水上「四柱三间三楼重檐斗拱大牌坊」（宽阔明间 9.8 m 游舟直穿 + 两侧次间 + 须弥座抱鼓石 + 镂空花板 + 11 组三跳斗拱 + 真曲率反宇飞檐三楼 + 金匾「静水仙屿」与圣旨竖碑「仙境」+ 四盏悬檐朱红宫灯！）
    const gx = ix - 36, gz = iz + 34, gRot = 0.56;
    const gate = new T.Group(); gate.position.set(gx, 0, gz); gate.rotation.y = gRot;
    const darkCedarM = new T.MeshStandardMaterial({ color: 0x461912, roughness: 0.74, envMapIntensity: 0.28 });
    const archLanMat = new T.MeshStandardMaterial({ color: 0xd63222, emissive: 0xff4c1a, emissiveIntensity: 0.45, roughness: 0.42 });
    const mainHalf = 4.9, sideX = 8.5;
    const colSpecs = [
      { x: -sideX, h: 6.45, rT: 0.21, rB: 0.27 },
      { x: -mainHalf, h: 8.65, rT: 0.26, rB: 0.34 },
      { x:  mainHalf, h: 8.65, rT: 0.26, rB: 0.34 },
      { x:  sideX, h: 6.45, rT: 0.21, rB: 0.27 },
    ];
    for (const cs of colSpecs) {
      const colP = new T.Mesh(new T.CylinderGeometry(cs.rT, cs.rB, cs.h, 12), cedarM);
      colP.position.set(cs.x, cs.h * 0.5 - 0.5, 0); gate.add(colP);
      // 须弥青石阶梯座 + 前后雕石抱鼓石夹杆墩（古典牌坊灵魂细节！）
      gate.add(new T.Mesh(new T.BoxGeometry(1.18, 0.95, 1.52), stoneM).translateX(cs.x).translateY(-0.08));
      gate.add(new T.Mesh(new T.BoxGeometry(0.92, 0.52, 1.18), stoneM).translateX(cs.x).translateY(0.55));
      for (const sz of [-0.72, 0.72]) {
        const drum = new T.Mesh(new T.CylinderGeometry(0.38, 0.40, 0.30, 12).rotateZ(Math.PI / 2), stoneM);
        drum.position.set(cs.x, 0.92, sz); gate.add(drum);
        const drumStem = new T.Mesh(new T.BoxGeometry(0.32, 0.78, 0.42), stoneM);
        drumStem.position.set(cs.x, 0.62, sz * 0.65); gate.add(drumStem);
      }
      gate.add(new T.Mesh(new T.TorusGeometry(cs.rB + 0.015, 0.036, 6, 14).rotateX(Math.PI / 2), goldM).translateX(cs.x).translateY(1.22));
      const wx = gx + cs.x * Math.cos(gRot), wz = gz - cs.x * Math.sin(gRot);
      W.obstacles.push({ x: wx, z: wz, r: Math.abs(cs.x) < 6 ? 1.05 : 0.95 });
      // 牌坊实体立柱 + 须弥青石抱鼓石基座 3D 碰撞体（鱼钩撞柱必反弹，中间宽阔明间门洞 y < 5.15 m 可低抛穿洞而过！）
      addCylCol(wx, -0.5, cs.h - 0.3, wz, cs.rB + 0.14, 'wood', '牌坊立柱');
      addGroupBoxCol(gx, 0, gz, gRot, cs.x, 0.48, 0, 0.64, 0.78, 0.92, 'stone', '牌坊石墩');
    }
    // (1) 中央明间：小额枋 + 镂空雕花板 + 大额枋 + 雀替 + 5 组三跳斗拱 + 「静水仙屿」横匾 & 「仙境」竖碑 + 真曲率反宇飞檐主楼！
    gate.add(new T.Mesh(new T.BoxGeometry(mainHalf * 2 + 0.6, 0.36, 0.42), cedarM).translateY(5.68));
    gate.add(new T.Mesh(new T.BoxGeometry(mainHalf * 2 + 0.8, 0.44, 0.48), cedarM).translateY(6.98));
    // 镂空花板格栅（上下额枋之间精致雕花格眼，告别空白单柱！）
    gate.add(new T.Mesh(new T.BoxGeometry(mainHalf * 2 - 0.5, 0.94, 0.14), darkCedarM).translateY(6.32));
    for (let kx = -4.0; kx <= 4.01; kx += 1.0) {
      if (Math.abs(kx) < 1.55) continue;
      gate.add(new T.Mesh(new T.BoxGeometry(0.09, 0.92, 0.22), goldM).translateX(kx).translateY(6.32));
    }
    // 柱侧雕花云纹雀替（精巧克制）
    for (const sx of [-mainHalf, mainHalf]) {
      const sgn = Math.sign(sx);
      gate.add(new T.Mesh(new T.BoxGeometry(0.95, 0.42, 0.24), cedarM).translateX(sx - sgn * 0.64).translateY(5.32));
      gate.add(new T.Mesh(new T.BoxGeometry(0.58, 0.20, 0.26), goldM).translateX(sx - sgn * 0.55).translateY(5.26));
    }
    // 5 组三跳斗拱承托主楼飞檐
    for (const bx of [-4.9, -2.45, 0, 2.45, 4.9]) {
      const dg = buildDouGong(cedarM, goldM);
      dg.position.set(bx, 7.28, 0); gate.add(dg);
    }
    // 牌坊明间上层花板与「仙境」御赐竖碑 + 正反「静水仙屿」金字墨漆大匾
    const plaqueMat = new T.MeshStandardMaterial({ map: makePlaqueTex('静水仙屿', false), roughness: 0.38, metalness: 0.18 });
    gate.add(new T.Mesh(new T.BoxGeometry(2.85, 0.96, 0.24), plaqueMat).translateY(6.32));
    const vPlaqueMat = new T.MeshStandardMaterial({ map: makePlaqueTex('仙境', true), roughness: 0.36, metalness: 0.20 });
    gate.add(new T.Mesh(new T.BoxGeometry(0.84, 1.38, 0.24), vPlaqueMat).translateY(7.82));
    const mainArchRoof = buildCurvedChineseRoof(11.6, 3.25, 1.52, 1.25, 0.62, roofM, roofM, goldM);
    mainArchRoof.position.set(0, 7.66, 0); gate.add(mainArchRoof);
    // (2) 左右次间：错落低一层次楼（小额枋 + 花板 + 大额枋 + 3 组斗拱 + 真曲率反宇飞檐次楼，四柱三间三楼恢弘气势！）
    for (const side of [-1, 1]) {
      const cxBay = side * (mainHalf + sideX) * 0.5;
      const bayW = sideX - mainHalf;
      gate.add(new T.Mesh(new T.BoxGeometry(bayW + 0.3, 0.28, 0.34), cedarM).translateX(cxBay).translateY(4.52));
      gate.add(new T.Mesh(new T.BoxGeometry(bayW + 0.5, 0.36, 0.40), cedarM).translateX(cxBay).translateY(5.52));
      gate.add(new T.Mesh(new T.BoxGeometry(bayW - 0.35, 0.72, 0.12), darkCedarM).translateX(cxBay).translateY(5.02));
      for (const ox of [-0.95, 0, 0.95]) {
        gate.add(new T.Mesh(new T.BoxGeometry(0.08, 0.70, 0.18), goldM).translateX(cxBay + ox).translateY(5.02));
      }
      for (const ox of [-1.45, 0, 1.45]) {
        const dg = buildDouGong(cedarM, goldM);
        dg.scale.setScalar(0.82);
        dg.position.set(cxBay + ox, 5.76, 0); gate.add(dg);
      }
      const sideArchRoof = buildCurvedChineseRoof(bayW + 1.15, 2.55, 1.06, 0.78, 0.40, roofM, roofM, goldM);
      sideArchRoof.position.set(cxBay, 6.06, 0); gate.add(sideArchRoof);
      // 檐下四盏朱红古宫灯（主楼两侧 + 次楼外端，夜色与暮霭中倒映湖面美如画卷！）
      for (const [lx, ly, hasLight] of [[side * 5.65, 7.12, side < 0], [side * 9.15, 5.58, false]]) {
        gate.add(new T.Mesh(new T.CylinderGeometry(0.022, 0.022, 0.58, 6), darkCedarM).translateX(lx).translateY(ly + 0.36));
        const rLan = new T.Mesh(new T.SphereGeometry(0.20, 10, 8).scale(1, 1.25, 1), archLanMat);
        rLan.position.set(lx, ly, 0); gate.add(rLan); skip.add(rLan);
        addLampGlow(gate, lx, ly, 0, 0.11, 0.24, hasLight ? 30 : 0, 2.2, 0, skip);
      }
    }
    grp.add(gate);
    // 牌坊上方额枋、镂空花板、金匾「静水仙屿」、圣旨竖碑与三座重檐反宇飞檐屋顶完整 3D 实体碰撞体（精准留空三座门洞！）
    addGroupBoxCol(gx, 0, gz, gRot, 0, 6.45, 0, mainHalf + 0.45, 1.15, 0.42, 'wood', '牌坊额枋牌匾');
    addGroupBoxCol(gx, 0, gz, gRot, 0, 8.48, 0, 6.85, 0.92, 1.72, 'roof', '牌坊主楼飞檐');
    for (const side of [-1, 1]) {
      const cxBay = side * (mainHalf + sideX) * 0.5;
      const bayW = sideX - mainHalf;
      addGroupBoxCol(gx, 0, gz, gRot, cxBay, 5.10, 0, bayW * 0.5 + 0.25, 0.78, 0.38, 'wood', '牌坊次楼额枋');
      addGroupBoxCol(gx, 0, gz, gRot, cxBay, 6.62, 0, bayW * 0.5 + 1.05, 0.66, 1.38, 'roof', '牌坊次楼飞檐');
    }

    // 孤屿西南临湖崖顶主角「重檐反宇飞檐六角亭」（真曲率起翘飞檐 + 六组斗拱 + 镂空挂落 + 16 级连贯盘山青石古阶直抵临湖古渡口！）
    const pavX = ix - 5, pavZ = iz + 9;
    const pavY = land ? Math.max(5.4, land.height(pavX, pavZ) + 1.15) : 7.0;
    const pav = new T.Group(); pav.position.set(pavX, pavY, pavZ);
    // 两层高耸青石须弥台基直抵山坡，绝不悬空
    pav.add(new T.Mesh(new T.CylinderGeometry(4.35, 5.55, 4.2, 6), stoneM).translateY(-1.25));
    pav.add(new T.Mesh(new T.CylinderGeometry(3.85, 4.15, 0.56, 6), stoneM).translateY(0.88));
    // 16 级首尾无缝衔接的青石盘山古阶（从亭台正门直达西南湖岸青石古渡口，配雕石望柱与压顶石栏，绝不悬空断节！）
    const dkX = ix - 16.5, dkZ = iz + 21.8;
    const stairAng = Math.atan2(dkX - pavX, dkZ - pavZ);
    for (let st = 0; st < 16; st++) {
      const u = st / 15;
      const sx = lerp(-2.4, dkX - pavX + 1.2, u);
      const sz = lerp(3.4, dkZ - pavZ - 1.4, u);
      const sy = lerp(0.76, 0.86 - pavY, u);
      const step = new T.Mesh(new T.BoxGeometry(2.55, 0.52, 1.15), stoneM);
      step.position.set(sx, sy, sz); step.rotation.y = stairAng; pav.add(step);
      if (st % 3 === 1) {
        for (const side of [-1, 1]) {
          const bx = sx + Math.cos(stairAng) * side * 1.28, bz = sz - Math.sin(stairAng) * side * 1.28;
          pav.add(new T.Mesh(new T.BoxGeometry(0.24, 0.96, 0.24), stoneM).translateX(bx).translateY(sy + 0.62).translateZ(bz));
          pav.add(new T.Mesh(new T.SphereGeometry(0.14, 7, 6), stoneM).translateX(bx).translateY(sy + 1.16).translateZ(bz));
        }
      }
    }
    // 孤屿西南湖岸青石古渡口 + 引航木灯柱（石阶尽头优雅衔接湖面，如临江南仙屿古渡！）
    const isleDock = new T.Group();
    isleDock.position.set(dkX, 0, dkZ); isleDock.rotation.y = stairAng;
    isleDock.add(new T.Mesh(new T.BoxGeometry(4.4, 1.35, 5.4), stoneM).translateY(0.08));
    isleDock.add(new T.Mesh(new T.BoxGeometry(4.6, 0.18, 5.6), stoneM).translateY(0.82));
    for (const [px, pz] of [[-2.05, 2.55], [2.05, 2.55]]) {
      isleDock.add(new T.Mesh(new T.CylinderGeometry(0.10, 0.12, 2.4, 7), barkM).translateX(px).translateY(1.75).translateZ(pz));
    }
    const dkLampRoof = buildSweepingHexRoof(0.55, 0.04, 0.38, 0.10, roofM, roofM);
    dkLampRoof.position.set(2.05, 3.05, 2.55); isleDock.add(dkLampRoof);
    addLampGlow(isleDock, 2.05, 2.72, 2.55, 0.12, 0.24, 0, 1.8, 0, skip);
    grp.add(isleDock);
    W.obstacles.push({ x: dkX, z: dkZ, r: 3.4 });
    addGroupBoxCol(dkX, 0, dkZ, stairAng, 0, 0.42, 0, 2.35, 0.72, 2.85, 'stone', '孤屿古渡口');

    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2, px = Math.cos(a) * 3.2, pz = Math.sin(a) * 3.2;
      pav.add(new T.Mesh(new T.CylinderGeometry(0.16, 0.18, 4.05, 8), cedarM).translateX(px).translateY(2.98).translateZ(pz));
      pav.add(new T.Mesh(new T.CylinderGeometry(0.28, 0.34, 0.36, 8), stoneM).translateX(px).translateY(1.18).translateZ(pz));
      // 柱顶斗拱承托重檐下飞檐
      const dg = buildDouGong(cedarM, goldM);
      dg.scale.setScalar(0.82);
      dg.position.set(px, 4.94, pz); dg.rotation.y = -a; pav.add(dg);
      // 美人靠朱漆栏杆 + 上檐雕花挂落横枋（留正面入口）
      const a2 = ((k + 1) / 6) * Math.PI * 2;
      const mx = (px + Math.cos(a2) * 3.2) * 0.5, mz = (pz + Math.sin(a2) * 3.2) * 0.5;
      const eFrieze = new T.Mesh(new T.BoxGeometry(3.15, 0.28, 0.16), darkCedarM);
      eFrieze.position.set(mx, 4.58, mz); eFrieze.rotation.y = -a - Math.PI / 6; pav.add(eFrieze);
      if (k !== 1) {
        const bar = new T.Mesh(new T.BoxGeometry(3.05, 0.16, 0.28), cedarM);
        bar.position.set(mx, 1.72, mz); bar.rotation.y = -a - Math.PI / 6; pav.add(bar);
        const lowBar = new T.Mesh(new T.BoxGeometry(3.05, 0.10, 0.16), cedarM);
        lowBar.position.set(mx, 1.32, mz); lowBar.rotation.y = -a - Math.PI / 6; pav.add(lowBar);
      }
    }
    // 双层真曲率「反宇飞檐」重檐六角攒尖顶 + 鎏金葫芦宝顶 + 亭心暖灯
    const lowEave = buildSweepingHexRoof(5.85, 2.38, 1.98, 0.58, roofM, roofM);
    lowEave.position.y = 4.98; pav.add(lowEave);
    const midDrum = new T.Mesh(new T.CylinderGeometry(2.35, 2.45, 0.98, 6), cedarM);
    midDrum.position.y = 6.95; pav.add(midDrum);
    const topEave = buildSweepingHexRoof(4.02, 0.16, 2.28, 0.46, roofM, roofM);
    topEave.position.y = 7.36; pav.add(topEave);
    const finial = new T.Mesh(new T.SphereGeometry(0.30, 8, 6).scale(1, 1.85, 1), goldM);
    finial.position.y = 10.02; pav.add(finial);
    addLampGlow(pav, 0, 4.22, 0, 0.22, 0.40, 28, 2.2, 0, skip);
    grp.add(pav);
    addCylCol(pavX, pavY - 2.5, pavY + 9.8, pavZ, 4.4, 'wood', '孤屿六角亭');

    // 岛岸两座雕花六角古石灯笼（带火袋六柱镂空）
    for (const [dx, dz] of [[-18, 22], [20, -18]]) {
      const py = land ? Math.max(0.3, land.height(ix + dx, iz + dz)) : 0.4;
      const lamp = new T.Group(); lamp.position.set(ix + dx, py, iz + dz);
      lamp.add(new T.Mesh(new T.CylinderGeometry(0.50, 0.66, 0.62, 6), stoneM));
      lamp.add(new T.Mesh(new T.CylinderGeometry(0.19, 0.24, 1.42, 6), stoneM).translateY(0.95));
      lamp.add(new T.Mesh(new T.CylinderGeometry(0.52, 0.38, 0.20, 6), stoneM).translateY(1.72));
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        lamp.add(new T.Mesh(new T.CylinderGeometry(0.032, 0.036, 0.48, 5), stoneM).translateX(Math.cos(a) * 0.31).translateY(2.04).translateZ(Math.sin(a) * 0.31));
      }
      lamp.add(new T.Mesh(new T.ConeGeometry(0.76, 0.44, 6), stoneM).translateY(2.50));
      lamp.add(new T.Mesh(new T.SphereGeometry(0.13, 8, 6), stoneM).translateY(2.76));
      addLampGlow(lamp, 0, 2.04, 0, 0.22, 0.42, dx < 0 ? 34 : 22, 1.9, 0, skip);
      grp.add(lamp);
    }

    // 环岛轻纱云雾带
    const mistM = new T.SpriteMaterial({ map: sharedMist, transparent: true, opacity: 0.60, depthWrite: false });
    isleMists = [];
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * 6.28, r = 34 + (i % 2) * 8;
      const sp = new T.Sprite(mistM);
      sp.position.set(ix + Math.cos(a) * r, 1.2 + (i % 2) * 0.8, iz + Math.sin(a) * r);
      sp.scale.set(24 + (i % 3) * 6, 4.8 + (i % 2) * 1.4, 1);
      sp.userData = { x0: sp.position.x, ph: i * 1.2 };
      grp.add(sp); isleMists.push(sp); skip.add(sp);
    }

    // 主湖偏西青石小屿引航小石灯
    const midLamp = new T.Group();
    const my = land ? Math.max(0.4, land.height(-96, -228)) : 0.5;
    midLamp.position.set(-96, my, -228);
    midLamp.add(new T.Mesh(new T.CylinderGeometry(0.32, 0.44, 1.6, 6), stoneM));
    midLamp.add(new T.Mesh(new T.ConeGeometry(0.50, 0.32, 6), stoneM).translateY(1.36));
    addLampGlow(midLamp, 0, 1.02, 0, 0.16, 0.28, 0, 1.4, 0, skip);
    grp.add(midLamp);

    R3.mergeStatic(grp, skip);
    R3.scene.add(grp);
    W.landmarks.push({ id: 'mist_isle', x: ix, z: iz, rVis: 420, grp });
  }

  W.init = function () {
    sharedHalo = haloTex();
    sharedMist = mistTex();
    sharedAshlar = makeAshlarStonePBR();
    sharedBark = makeTimberBarkPBR('#4c3c2c', 719);
    sharedRoof = makeRoofTilePBR();
    sharedPlaster = makePlasterWallTex();
    buildLotusCove(-235, -140);
    buildStoneBridge(-258, -285);
    buildRedCliffWaterfall();
    buildSnowCenter(5, -520);
    buildSunkenWoods(280, -355);
    buildMistIsle(152, -238);
    // 老栈桥南湾两岸拂水江南垂柳（开局第一眼即呈诗意江南湖湾画境！）
    const pierGrp = new T.Group(), rndP = FG.rng(7011), landP = FG.land;
    const pBarkM = new T.MeshStandardMaterial({ map: sharedBark.map, normalMap: sharedBark.normalMap, color: 0x523f2c, roughness: 0.92 });
    for (const [wx, wz, ld, sc] of [[-17, -14, -0.15, 1.15], [16, -16, Math.PI + 0.18, 1.22], [-22, -46, -0.05, 1.18], [21, -48, Math.PI + 0.08, 1.10]]) {
      const wy = landP ? Math.max(0.15, landP.height(wx, wz) - 0.25) : 0.4;
      const wl = buildWeepingWillow(pBarkM, rndP, ld);
      wl.position.set(wx, wy, wz); wl.scale.setScalar(sc);
      pierGrp.add(wl);
    }
    R3.mergeStatic(pierGrp);
    R3.scene.add(pierGrp);
    W.landmarks.push({ id: 'pier_willows', x: 0, z: -20, rVis: 280, grp: pierGrp });

    // 荷湾南岸迎风垂柳（春夏秋冬皆有江南西湖十里荷湾意韵）
    const lcGrp = new T.Group(), rndL = FG.rng(7022);
    for (const [wx, wz, ld] of [[-175, -86, -2.1], [-278, -68, -1.2], [-312, -148, 0.2]]) {
      const wy = landP ? Math.max(0.15, landP.height(wx, wz) - 0.25) : 0.5;
      const wl = buildWeepingWillow(pBarkM, rndL, ld);
      wl.position.set(wx, wy, wz); wl.scale.setScalar(1.15);
      lcGrp.add(wl);
    }
    R3.mergeStatic(lcGrp);
    R3.scene.add(lcGrp);
    W.landmarks.push({ id: 'lotus_willows', x: -235, z: -120, rVis: 310, grp: lcGrp });

    // 统一挂一盏常驻场景级 PointLight 供全湖地标灯火复用（恒 visible=true，零着色器重编译）
    W.sharedLamp = new T.PointLight(0xffaa50, 0, 32, 1.5);
    W.sharedLamp.position.set(0, -100, 0);
    R3.scene.add(W.sharedLamp);
    R3.scene.updateMatrixWorld(true);
    for (const lp of lamps) if (lp.mesh && lp.wp) lp.mesh.getWorldPosition(lp.wp);
    W.ready = bindRockTextures();
    W.update(0.016);
  };

  W.update = function (dt) {
    const t = R3.t, px = R3.origin.x, pz = R3.origin.z;
    if (env && env.season) applyLotusSeason(env.season.id);
    if (FG.boat && FG.boat.wake && FG.boat.wake.boatPos) {
      lotusBoatU.uBoatPos.value.copy(FG.boat.wake.boatPos);
      const by = FG.boat.boatYaw || 0;
      lotusBoatU.uBoatFwd.value.set(-Math.sin(by), -Math.cos(by));
    }
    for (const lm of W.landmarks) {
      const d = Math.hypot(lm.x - px, lm.z - pz);
      lm.grp.visible = d < (lm.rVis || 360);
    }

    const nightLit = clamp(env.sky.night * 1.45 + env.sky.twilight * 0.75 + env.p.fog * 0.6 + env.p.storm * 0.7, 0, 1);
    const flk = 0.92 + 0.08 * Math.sin(t * 7.3) * Math.cos(t * 11.1);
    let bestLamp = null, bestD2 = 95 * 95, bestMul = 1;
    for (const lp of lamps) {
      const pMul = lp.pulse ? (0.45 + 0.55 * (0.5 + 0.5 * Math.sin(t * 2.2))) : flk;
      if (lp.mesh) lp.mesh.material.emissiveIntensity = 0.16 + 3.0 * nightLit * pMul;
      if (lp.halo) lp.halo.material.opacity = 0.82 * nightLit * pMul;
      if (lp.maxInt > 0 && nightLit > 0.02) {
        const dx = lp.wp.x - px, dz = lp.wp.z - pz, d2 = dx * dx + dz * dz;
        if (d2 < bestD2) { bestD2 = d2; bestLamp = lp; bestMul = pMul; }
      }
    }
    if (W.sharedLamp) {
      if (bestLamp) {
        W.sharedLamp.position.copy(bestLamp.wp);
        W.sharedLamp.intensity = bestLamp.maxInt * nightLit * bestMul;
      } else {
        W.sharedLamp.intensity = 0;
      }
    }

    const wfDist = Math.hypot(WF_POS.x - px, WF_POS.z - pz);
    W.waterfallGain = clamp(1 - wfDist / 260, 0, 1);
    W.waterfallGain *= W.waterfallGain;
    if (wfMat) {
      wfMat.uniforms.uTime.value = t;
      const sky = env.sky;
      const cr = clamp((sky.light[0] / 255) * 0.92 + 0.14, 0.18, 1.1);
      const cg = clamp((sky.light[1] / 255) * 0.95 + 0.16, 0.22, 1.12);
      const cb = clamp((sky.light[2] / 255) * 1.00 + 0.18, 0.26, 1.15);
      wfMat.uniforms.uCol.value.setRGB(cr, cg, cb);
      const sunK = clamp((1 - env.sky.night) * (1 - env.p.cloud * 0.75) * (1 - env.p.fog * 0.9), 0, 1);
      wfMat.uniforms.uSunK.value = sunK;
      if (wfPoolMat) { wfPoolMat.uniforms.uTime.value = t; wfPoolMat.uniforms.uCol.value.setRGB(cr, cg, cb); }
      if (wfRainbowMat) wfRainbowMat.uniforms.uOp.value = sunK * 0.055;
      if (wfRayMat) wfRayMat.uniforms.uOp.value = sunK * 0.13;
      const dayLit = clamp(1 - env.sky.night * 0.92, 0.04, 1.0);
      for (let i = 0; i < wfCliffMats.length; i++) wfCliffMats[i].emissiveIntensity = (i === 0 ? 0.15 : 0.13) * dayLit;
    }
    if (wfDist < 380) {
      for (const sp of wfMists) {
        const ph = (t * 0.32 + sp.userData.ph) % 1;
        sp.position.set(sp.userData.x0 + Math.sin(t * 0.65 + sp.userData.ph * 6) * 2.2, sp.userData.y0 + ph * 6.4, sp.userData.z0 + Math.cos(t * 0.55 + sp.userData.ph * 6) * 1.8);
        sp.material.opacity = 0.78 * Math.sin(ph * Math.PI);
      }
      wfRipT -= dt;
      if (wfRipT <= 0 && wfDist < 220) {
        wfRipT = 0.32;
        FG.water.rippleXZ(WF_POS.x + (Math.random() - 0.5) * 9, WF_POS.z + (Math.random() - 0.5) * 7, 2.4, 1.9, 1.0);
        if (wfDist < 120 && FG.fx3 && FG.fx3.splashXZ) FG.fx3.splashXZ(WF_POS.x + (Math.random() - 0.5) * 6, WF_POS.z + (Math.random() - 0.5) * 4, 0.50);
      }
    }

    if (buoyGrp) {
      const wind = 0.5 + env.p.wind * 1.2;
      buoyGrp.rotation.z = 0.06 * wind * Math.sin(t * 1.4);
      buoyGrp.rotation.x = 0.045 * wind * Math.cos(t * 1.1);
    }
    const whDist = Math.hypot(wheelPos.x - px, wheelPos.z - pz);
    W.villageGain = clamp(1 - whDist / 130, 0, 1);
    if (waterWheel && whDist < 340) waterWheel.rotation.x -= dt * 0.62;

    for (const sp of isleMists) sp.position.x = sp.userData.x0 + Math.sin(t * 0.16 + sp.userData.ph) * 4.2;
    for (const sp of woodsMists) sp.position.x = sp.userData.x0 + Math.sin(t * 0.14 + sp.userData.ph) * 5.2;
  };
})();
