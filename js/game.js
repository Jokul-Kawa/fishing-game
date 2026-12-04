// 钓鱼玩法：抛竿 → 等待 → 咬钩 → 搏鱼 → 上岸
(function () {
  const { clamp, lerp, rand } = FG;
  const cam = FG.cam, env = FG.env, A = FG.audio;

  const g = (FG.game = {
    state: 'title',
    power: 0, pdir: 1, castPower: 0, castT: 0, casts: 0,
    lift: 0, bend: 0, slack: 0.6, reelAngle: 0,
    bob: { a: 0, z: 10, out: false, dip: 0, dipV: 0, fly: null, tilt: 0, tiltV: 0, side: 1, layT: 0 },
    flyT: 1, failDist: 46,
    wait: 0, nibT: 0, biteT: 0,
    fish: null, catch: null, landT: 0,
    tension: 0, dist: 0, startDist: 1, stamina: 1, down: false,
    snapT: 0, slackT: 0, clickT: 0, rippleT: 0, timer: 0,
  });

  const wrapPi = (a) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };
  const panOf = (a) => clamp(wrapPi(a - cam.yaw) * 1.5, -1, 1);
  const onBoatFish = () => !!(FG.boat && FG.boat.onBoard && !FG.boat.freeRow && !FG.boat.traveling);
  // 沿船身局部方位角 a（0=船首, ±π/2=两舷, π=船尾）的船壳外缘离坐点距离（米）
  g.boatEdgeDist = function (a) {
    const ca = Math.cos(a), sa = Math.sin(a);
    const rx = 0.80, rz = ca >= 0 ? 2.50 : 1.72;
    return 1 / Math.hypot(sa / rx, ca / rz);
  };
  // 栈桥挡住了 6 m 以内的水面：搏鱼最后几米在画面上压缩到桥头之外（逻辑距离 g.dist 不变）
  // zNear：鱼能被拉到的最近可见距离（2D 版栈桥挡着是 6.4 m；3D 版栈桥尽头 3.4 m，设为 4.6；船钓按方位角动态贴近船舷）
  const zVis = (d) => (d >= 9 ? d : lerp(g.zNear || 6.4, 9, clamp((d - 3.4) / (9 - 3.4), 0, 1)));
  // 鱼的「体型」系数（用于水花）与「分量」系数（用于竿弯）
  const sizeOf = (f) => clamp(((f && f.len) || 20) / 45, 0.3, 3);
  const weightOf = (f) => clamp(Math.log2(1 + ((f && f.weight) || 0.3)) / 3.5, 0.15, 1.2);
  const fx = () => FG.rod || {};

  function scheduleBite(first) {
    const p = env.p;
    let w = first ? rand(2.5, 4.5) : rand(4, 11);
    w *= 1 - 0.3 * p.rain;             // 雨天鱼更活跃
    w *= 1 - 0.25 * env.sky.twilight;  // 晨昏是窗口期
    if (p.storm > 0.5) w *= 0.8;
    const bait = FG.shop && FG.shop.activeBait ? FG.shop.activeBait() : null;
    if (bait && bait.biteSpeed) w /= bait.biteSpeed;
    g.wait = Math.max(1.2, w); g.nibT = rand(1.1, Math.min(2.8, g.wait * 0.65));
  }

  // 弹道积分：竿尖出手高度约 3.2 m（眼高 2.2 m + 竿尖举过头顶），返回每 1/120 s 一个 [水平距离, 高度] 采样。
  // 阻力 ∝ 速度²，系数 = 浮漂钓组本身（K0）+ 已放出的线（K1 × 飞出距离）：线越放越长、拖拽越大，后半程减速。
  // K0 按 8 g 左右的浮漂 + 铅坠估算：k = ½ρ·Cd·A / m ≈ 0.5×1.2×0.5×1e-4 / 0.008 ≈ 0.004（原先 0.012 偏大，飞得太飘太久）
  const K0 = 0.004, K1 = 0.0002, BDT = 1 / 120, REL_H = 3.2;
  function ballistic(v, th, h0) {
    let x = 0, h = h0 != null ? h0 : REL_H, vx = v * Math.cos(th), vy = v * Math.sin(th);
    const pts = [[0, h]];
    for (let i = 0; i < 1200 && h > 0; i++) {
      for (let s = 0; s < 4; s++) { // 细分积分步长，结果更稳
        const sp = Math.hypot(vx, vy), d = BDT / 4, k = K0 + K1 * x;
        vx -= k * sp * vx * d; vy -= (9.8 + k * sp * vy) * d; x += vx * d; h += vy * d;
      }
      pts.push([x, Math.max(0, h)]);
    }
    return { pts, x, T: (pts.length - 1) * BDT };
  }
  // 真实 3D 抛投弹道与全湖实体碰撞反弹（牌坊柱梁顶、石拱桥拱圈/桥面、赤壁、沉木、灯塔、屋檐、栈桥与岸坡）：
  // 飞行途中每步精准射线求交，撞击实体后按真实材质弹性系数偏折反弹、自然下落入水或弹回，绝不穿墙越柱！
  function ballistic3D(startW, dirX, dirZ, v0, th, onBt) {
    let px = startW.x, py = startW.y, pz = startW.z;
    let vx = v0 * Math.cos(th) * dirX, vy = v0 * Math.sin(th), vz = v0 * Math.cos(th) * dirZ;
    let dist = 0, bounces = 0, hitEv = null;
    const pts = [[px, py, pz]];
    const p0 = new THREE.Vector3(), p1 = new THREE.Vector3(), hBuf = { point: new THREE.Vector3(), normal: new THREE.Vector3() };
    const sub = 2, hdt = BDT / sub;
    for (let i = 0; i < 960 && py > 0; i++) {
      for (let s = 0; s < sub; s++) {
        p0.set(px, py, pz);
        const sp = Math.hypot(vx, vy, vz), k = K0 + K1 * dist;
        vx -= k * sp * vx * hdt; vy -= (9.8 + k * sp * vy) * hdt; vz -= k * sp * vz * hdt;
        px += vx * hdt; py += vy * hdt; pz += vz * hdt;
        dist += Math.hypot(vx, vz) * hdt;
        p1.set(px, py, pz);
        if (i >= 3 && FG.world && FG.world.raycastSeg) {
          const hit = FG.world.raycastSeg(p0, p1, hBuf);
          if (hit) {
            px = hit.point.x + hit.normal.x * 0.05;
            py = hit.point.y + hit.normal.y * 0.05;
            pz = hit.point.z + hit.normal.z * 0.05;
            const nx = hit.normal.x, ny = hit.normal.y, nz = hit.normal.z;
            const vn = vx * nx + vy * ny + vz * nz;
            if (!hitEv) {
              hitEv = { t: (i + (s + hit.t) / sub) * BDT, x: hit.point.x, y: hit.point.y, z: hit.point.z, nx, ny, nz, mat: hit.mat, name: hit.name, played: false };
            }
            if (vn < 0) {
              const rest = (hit.mat === 'stone' || hit.mat === 'rock') ? 0.36 : 0.28;
              const vtx = vx - vn * nx, vty = vy - vn * ny, vtz = vz - vn * nz;
              const reb = Math.max(1.25, -vn * rest);
              vx = vtx * 0.52 + nx * reb;
              vy = vty * 0.52 + ny * Math.max(0.45, -vn * rest);
              vz = vtz * 0.52 + nz * reb;
            }
            bounces++;
            if (bounces >= 3) { vx *= 0.2; vz *= 0.2; }
          }
        }
        if (py <= 0) { py = 0; break; }
      }
      pts.push([px, Math.max(0, py), pz]);
    }
    const endX = px, endZ = pz;
    let landedWater = true;
    if (FG.land && FG.land.lakeSd && FG.land.lakeSd(endX, endZ) > -0.45) landedWater = false;
    if (onBt && FG.boat && FG.boat.toLocal) {
      const lp = FG.boat.toLocal(p0.set(endX, 0.2, endZ), p1);
      if (lp.z > -2.5 && lp.z < 2.1 && Math.abs(lp.x) < 0.95) landedWater = false;
    }
    if (FG.world && FG.world.obstacles) {
      for (let i = 0; i < FG.world.obstacles.length; i++) {
        const o = FG.world.obstacles[i];
        if (Math.hypot(endX - o.x, endZ - o.z) < o.r + 0.25) { landedWater = false; break; }
      }
    }
    return { pts, T: (pts.length - 1) * BDT, endX, endZ, hit: hitEv, landedWater };
  }

  const isMob = () => !!(FG.r3 && FG.r3.isMobile);
  const vibe = (pat) => { if (isMob() && navigator.vibrate) { try { navigator.vibrate(pat); } catch (e) {} } };
  let lastDangerVibe = 0;

  function cast() {
    const b = g.bob, onBt = onBoatFish();
    const castPwr = Math.max(0.08, g.power);
    // 落点方位与距离：栈桥限制前方 ±0.5 rad；乘舟停泊时支持 360° 任意方向抛竿，只要落点在水面范围内！
    const aimA = onBt ? wrapPi(cam.yaw + rand(-0.018, 0.018)) : clamp(cam.yaw + rand(-0.02, 0.02), -0.5, 0.5);
    const minDist = onBt ? Math.max(4.6, g.boatEdgeDist(aimA) + 2.2) : 6;
    let aimZ = clamp(minDist + (40 - minDist) * Math.pow(castPwr, 1.4) + rand(-0.4, 0.4), minDist, 40);

    // 乘舟乌篷顶棚实景防穿模：船尾 z > 0.28 m 为封闭黑竹乌篷（背后正后方 |aimA| > 127° 无法隔着竹篷挥竿甩线！）
    if (onBt && Math.abs(aimA) > 2.22) {
      g.state = 'idle'; g.power = 0;
      FG.ui.setPower(null);
      FG.ui.toast('身后为乌篷顶棚，请面向船首或两侧开阔水面抛竿（或按 E 划转船身）', 'bad');
      return;
    }

    // 乘舟抛竿纯岸坡兜底：若面前 4 m 内直接顶岸则提示转向；若是水中建筑/牌坊/石桥/沉木则放行真实 3D 弹道，让鱼钩真实撞击并弹落！
    if (onBt && FG.r3 && FG.land && FG.land.lakeSd) {
      const has3DCol = !!(FG.world && FG.world.raycastSeg);
      const wpNear = FG.r3.world(aimA, minDist, 0);
      if (!has3DCol) {
        const isWaterAt = (z) => {
          const wp = FG.r3.world(aimA, z, 0);
          if (FG.land.lakeSd(wp.x, wp.z) > -1.5) return false;
          const obs = FG.world && FG.world.obstacles;
          if (obs) for (let i = 0; i < obs.length; i++) if (Math.hypot(wp.x - obs[i].x, wp.z - obs[i].z) < obs[i].r + 0.6) return false;
          return true;
        };
        if (!isWaterAt(aimZ)) {
          let foundZ = -1;
          for (let z = aimZ - 1.2; z >= minDist - 0.5; z -= 1.0) if (isWaterAt(z)) { foundZ = z; break; }
          if (foundZ < 0) {
            g.state = 'idle'; g.power = 0; FG.ui.setPower(null);
            FG.ui.toast('前方为岸边或障碍，请转向水面方向抛竿（A/D 或右键拖动转向）', 'bad');
            return;
          }
          aimZ = foundZ;
        }
      } else if (FG.land.lakeSd(wpNear.x, wpNear.z) > -0.6) {
        g.state = 'idle'; g.power = 0; FG.ui.setPower(null);
        FG.ui.toast('正前方紧贴岸坡，请转向开阔水面抛竿（A/D 或右键拖动转向）', 'bad');
        return;
      }
    }

    g.castPower = castPwr; g.castT = 0; g.state = 'casting'; g.casts++;
    if (FG.shop && FG.shop.consumeBaitOnCast) FG.shop.consumeBaitOnCast();
    vibe(18);
    b.a = aimA;
    b.z = aimZ;
    if (onBt) g.zNear = clamp(g.boatEdgeDist(b.a) + 0.95, 2.0, 3.5);
    // 真实抛射：按落点反解出手速度。竿尖在头顶约 3.2 m（船上坐姿约 2.16 m）出手，近抛平直“打”出，远抛抬至 16°。
    const relH = (FG.r3 && FG.r3.origin) ? Math.max(1.8, REL_H + FG.r3.origin.y) : REL_H;
    const D = Math.max(2.2, b.z - 2.4), th = lerp(-8, 16, clamp((D - 4) / 30, 0, 1)) * Math.PI / 180;
    let lo = 2, hi = 90, tr = null;
    for (let i = 0; i < 26; i++) { const v = (lo + hi) / 2; tr = ballistic(v, th, relH); if (tr.x < D) lo = v; else hi = v; }
    b.traj = ballistic(lo, th, relH);
    b.traj3 = null;
    if (FG.r3 && FG.world && FG.world.raycastSeg) {
      const stW = FG.r3.world(aimA, 2.4, relH);
      const enW = FG.r3.world(aimA, b.z, 0);
      const dx = enW.x - stW.x, dz = enW.z - stW.z, dl = Math.hypot(dx, dz) || 1;
      const t3 = ballistic3D(stW, dx / dl, dz / dl, lo, th, onBt);
      b.traj3 = t3;
      const pol = FG.r3.polar(t3.endX, t3.endZ);
      b.a = pol.a; b.z = Math.max(2.0, pol.z);
      g.flyT = t3.T;
    } else {
      g.flyT = b.traj.T;
    }
    b.fly = null; b.out = false; b.dip = 0; b.dipV = 0; b.tilt = 0; b.tiltV = 0; b.layT = 0;
    FG.ui.setPower(null); A.play('cast');
  }

  function bite() {
    const b = g.bob;
    g.fish = FG.fish.roll(FG.fish.pick(b.z));
    g.state = 'bite'; g.biteT = lerp(1.5, 0.85, g.fish.str);
    FG.water.ripple(b.a, b.z, 1.1, 1.1, 0.9);
    if (fx().ring) fx().ring(b.a, b.z, 0.8, 1.2);
    A.play('bite');
    vibe([35, 35, 55]);
  }

  function hook() {
    const f = g.fish, b = g.bob;
    g.state = 'fighting'; g.down = true;
    g.tension = 0.45; g.dist = g.startDist = b.z; g.stamina = 1;
    g.failDist = Math.max(46, g.startDist + 16);   // 远抛中鱼时也留出足够的放线余量
    b.side = Math.random() < 0.5 ? -1 : 1;
    if (fx().splash) fx().splash(b.a, b.z, 0.35 + 0.35 * sizeOf(f), 'fish');
    g.snapT = 0; g.slackT = 0; g.clickT = 0; g.rippleT = 0; g.wkA = b.a; g.wkZ = b.z; g.wakeD = 0;
    f.a = b.a; f.baseA = b.a; f.phase = 'run'; f.pt = rand(1.5, 3) * (0.7 + 0.6 * f.str); f.runK = 1; f.t = 0; f.dir = Math.random() < 0.5 ? -1 : 1;   // 刚中鱼：第一下冲得最猛
    A.play('hook'); A.play('splash', 0.4 + 0.4 * f.str, panOf(b.a));
    vibe(45);
    FG.ui.toast('中鱼了！');
  }

  function fail(kind) {
    g.state = 'recover'; g.timer = 1.1; g.bob.out = false; g.fish = null; g.down = false;
    A.setTension(0); FG.ui.setFight(null);
    if (kind === 'snap') { A.play('snap'); FG.ui.toast('绷得太紧，线断了！', 'bad'); }
    else if (kind === 'slack') { A.play('fail'); FG.ui.toast('线太松，鱼脱钩了…', 'bad'); }
    else { A.play('fail'); FG.ui.toast('鱼把线全拖走了…', 'bad'); }
  }

  // 鱼的下一个动作：体力越足越常冲、冲得越久；冲完常会甩头；没力气时基本只是歇着、偶尔挣一下
  function nextPhase(f, S, str) {
    const prev = f.phase;
    if (prev === 'run') {
      if (Math.random() < 0.3 + 0.25 * S) { f.phase = 'shake'; f.pt = rand(0.8, 1.6); }
      else { f.phase = 'rest'; f.pt = rand(1.2, 2.4) * (1.4 - 0.6 * S); }
      return;
    }
    if (prev === 'shake') { f.phase = 'rest'; f.pt = rand(1.0, 2.0) * (1.4 - 0.6 * S); return; }
    if (Math.random() < 0.2 + 0.8 * S) {
      f.phase = 'run'; f.pt = rand(1.0, 2.4) * (0.45 + 0.9 * S) * (0.7 + 0.6 * str); f.dir = Math.random() < 0.5 ? -1 : 1;
      f.runK = S < 0.15 ? 0.6 : 1;
      const b = g.bob, sz = sizeOf(f);
      A.play('splash', 0.3 + 0.4 * str * (0.4 + 0.6 * S), panOf(b.a)); FG.water.ripple(b.a, b.z, (1 + str) * Math.sqrt(sz), 1.2, 0.8);
      // 大鱼冲刺时常会翻出水面：露出尾鳍或脊背（越有劲越常见）
      if (fx().breach && f.len >= 28 && Math.random() < (0.35 + 0.15 * sz) * (0.4 + 0.6 * S)) fx().breach(b.a, b.z, f);
      else if (fx().splash) fx().splash(b.a, b.z, 0.25 + 0.3 * sz, 'fish');
    } else { f.phase = 'rest'; f.pt = rand(0.8, 1.6); }
  }

  function land() {
    const sz = sizeOf(g.fish);
    g.catch = g.fish; g.fish = null;
    g.state = 'landing'; g.landT = 0; g.landDone = false; g.down = false;
    FG.water.ripple(g.bob.a, g.zNear || 6.4, 1.2 + 0.5 * sz, 1.4, 0.9);
    if (fx().splash) fx().splash(g.bob.a, g.zNear || 6.4, 0.5 + 0.5 * sz, 'fish');
    g.bob.out = false;
    A.setTension(0); A.play('splash', 0.9, panOf(g.bob.a));
    FG.ui.setFight(null);
  }

  g.start = function () { g.state = 'idle'; };

  // TLA+ 状态机安全辅助：取消蓄力、清空按住态与行船键位、校验弹窗准入（INV-1/2/3/6）
  g.cancelCharge = function () {
    if (g.state === 'charging') {
      g.state = 'idle';
      g.power = 0;
      g.pdir = 1;
      if (FG.ui && FG.ui.setPower) FG.ui.setPower(null);
    }
    g.down = false;
  };
  g.canOpenModal = function () {
    return g.state === 'idle' || g.state === 'charging' || g.state === 'waiting';
  };
  g.clearInputs = function () {
    g.cancelCharge();
    if (FG.boat) {
      FG.boat.boost(false);
      if (FG.boat.ctrl) { FG.boat.ctrl.fwd = 0; FG.boat.ctrl.turn = 0; FG.boat.ctrl.boost = false; }
    }
    if (g._resetKeys) g._resetKeys();
  };

  g.press = function () {
    if (g.state === 'title') return;
    if (FG.ui.modal) return;
    if (FG.boat && (FG.boat.traveling || FG.boat.freeRow)) {
      if (FG.boat.freeRow && isMob()) { FG.boat.toggleFreeRow(); return; } // 手机端右下角按钮在划船时直接切「停桨下竿」
      FG.boat.boost(true); return;
    }
    switch (g.state) {
      case 'idle':
        if (g.busy || (FG.rig && FG.rig.net && FG.rig.net.on)) break; // 放鱼回水/走回原位时禁止抛竿
        g.state = 'charging'; g.power = 0; g.pdir = 1; g.down = true;
        break;
      case 'waiting': g.state = 'retrieve'; g.down = true; break;
      case 'bite': hook(); break;
      case 'fighting': g.down = true; break;
      case 'landed':
        if (g.timer <= 0) {
          FG.ui.hideCard();
          g.catch = null;
          g.state = 'idle';
          g.down = false;
          // 同步激活放鱼互斥锁（消除 1 帧竞态窗口与 999s 软锁）
          if (FG.rig && FG.rig.beginNetRelease) FG.rig.beginNetRelease(g);
          A.play('ui');
        }
        break;
    }
  };

  g.release = function () {
    if (FG.boat && (FG.boat.traveling || FG.boat.freeRow)) { FG.boat.boost(false); g.down = false; return; }
    // TLA+ INV-2：弹窗打开期间松开按键绝不穿透抛竿！
    if (FG.ui.modal) { g.cancelCharge(); return; }
    if (g.state === 'charging') cast();
    g.down = false;
  };

  g.update = function (dt) {
    const ui = FG.ui, b = g.bob;
    let liftT = 0, bendT = 0, dipT = 0, shakeT = 0, slackT = 0.6, tiltT = 0;
    g.timer -= dt;

    switch (g.state) {
      case 'title': ui.hint(''); break;

      case 'idle': {
        const trav = FG.boat && FG.boat.traveling;
        const frow = FG.boat && FG.boat.freeRow;
        if (trav) {
          ui.hint('');
          if (ui.setAction) ui.setAction(FG.boat.boosting ? 'charging' : 'idle', '🚣', FG.boat.boosting ? '加速中' : '按住快划', FG.boat.boosting ? 1 : 0);
        } else if (frow) {
          ui.hint('');
          if (ui.setAction) ui.setAction('idle', '🎣', '停桨下竿', 0);
        } else {
          const onBt = FG.boat && FG.boat.onBoard;
          ui.hint(g.busy ? '正在放鱼回水…' : isMob() ? (onBt ? '滑动湖面 360° 环顾转向 · 按住右下角抛竿' : '滑动湖面环顾 · 按住右下角抛竿')
            : onBt ? '按住左键/空格抛竿 · A/D 或右键拖动 360° 转向 · E 起桨游湖 · V 航图' : '按住左键 / 空格抛竿 · 按 E 登舟自由游湖 · 按 V 查航图');
          if (ui.setAction) ui.setAction(g.busy ? 'busy' : 'idle', g.busy ? '🌊' : '🎣', g.busy ? '放生中' : '按住抛竿', 0);
        }
        break;
      }

      case 'charging':
        g.power += g.pdir * dt * 0.85;
        if (g.power >= 1) { g.power = 1; g.pdir = -1; } else if (g.power <= 0) { g.power = 0; g.pdir = 1; }
        liftT = 0.25 + 0.75 * g.power;
        ui.setPower(g.power); ui.hint('松开抛竿！');
        if (ui.setAction) ui.setAction('charging', '🚀', '松开抛出', g.power);
        break;

      case 'casting': {
        // 时间线（秒）：0~0.16 竿从后扬猛甩到前压，0.12 出漂；之后竿慢慢回到平举，漂按抛物线飞 flyT 秒
        g.castT += dt;
        const k = g.castT, back = 0.25 + 0.75 * g.castPower;
        liftT = k < 0.16 ? lerp(back, -0.75, k / 0.16) : lerp(-0.75, 0.05, FG.smooth((k - 0.16) / 0.6));
        b.fly = k < 0.12 ? null : clamp((k - 0.12) / g.flyT, 0, 1);
        // 视线跟着漂走：出手时抬眼，随漂下落慢慢回到平视；若飞行中撞击牌坊/桥拱/树木/山石，实时触发撞击清脆声效与微粒弹飞！
        if (b.fly !== null) {
          if (b.traj3 && b.traj3.hit && !b.traj3.hit.played && (k - 0.12) >= b.traj3.hit.t) {
            const hh = b.traj3.hit; hh.played = true;
            A.play('click', 0.45); A.play('plop', 0.35);
            if (FG.fx3 && FG.fx3.drop) {
              for (let di = 0; di < 5; di++) {
                FG.fx3.drop(hh.x, hh.y, hh.z, hh.nx * (1.2 + Math.random() * 1.4) + (Math.random() - 0.5), hh.ny * 1.2 + 0.6 + Math.random() * 0.8, hh.nz * (1.2 + Math.random() * 1.4) + (Math.random() - 0.5), 0.012);
              }
            }
            ui.toast(`鱼钩撞到${hh.name}弹回！`, 'bad');
          }
          const P = b.traj.pts, fi = b.fly * (P.length - 1), i0 = Math.min(P.length - 2, fi | 0), w = fi - i0;
          const fz = 2.4 + lerp(P[i0][0], P[i0 + 1][0], w), fh = lerp(P[i0][1], P[i0 + 1][1], w);
          cam.lookT = clamp(0.4 * (fh - cam.camH) / fz, 0, 0.075);
        }
        ui.hint('');
        if (ui.setAction) ui.setAction('busy', '〰️', '抛竿中', 0);
        if (k >= 0.12 + g.flyT) { // 落水：先平躺在水面上，再被铅坠拉得立起来；若撞障碍后弹落干岸/岩面则自动收回不穿模
          if (b.traj3 && !b.traj3.landedWater) {
            b.fly = null; b.out = false;
            g.state = 'recover'; g.timer = 0.72;
            A.play('click', 0.28);
            ui.toast(b.traj3.hit ? `鱼钩撞到${b.traj3.hit.name}后未能入水，已自动收回` : '鱼钩落到岸边障碍，已自动收回', 'bad');
            break;
          }
          b.fly = null; b.out = true; b.dip = 0; b.dipV = 0;
          b.tilt = 1; b.tiltV = 0; b.layT = 0.35; b.side = Math.random() < 0.5 ? -1 : 1;
          FG.water.ripple(b.a, b.z, 0.9, 1.3, 0.8); FG.water.ripple(b.a, b.z, 0.5, 0.9, 0.6);
          if (fx().splash) fx().splash(b.a, b.z, 0.75, 'float');
          A.play('splash', 0.5, panOf(b.a));
          ui.toast(b.traj3 && b.traj3.hit ? `撞到${b.traj3.hit.name}弹落水面 ${Math.round(b.z)} m` : `抛出 ${Math.round(b.z)} m`);
          g.state = 'waiting'; scheduleBite(g.casts === 1);
        }
        break;
      }

      case 'waiting':
        if (!ui.modal) { g.wait -= dt; g.nibT -= dt; } // 翻看图鉴 / 帮助时不会错过咬钩
        if (g.nibT <= 0 && g.wait > 0.5) { // 试探性的轻咬
          const soon = g.wait < 3;
          g.nibT = soon ? rand(0.5, 1.1) : rand(2, 4.5);
          if (soon || Math.random() < 0.4) {
            b.dipV += rand(2.5, 4.5); FG.water.ripple(b.a, b.z, 0.4, 0.8, 0.5); A.play('plop');
            if (fx().ring) fx().ring(b.a, b.z, 0.35, 0.9);
          }
        }
        liftT = 0.05;
        ui.hint(isMob() ? '静待鱼儿上钩… 点击右下角收线' : '静待鱼儿上钩… 点击可收线');
        if (ui.setAction) ui.setAction('waiting', '🔄', '收线', 0);
        if (!ui.modal && g.wait <= 0) bite();
        break;

      case 'bite':
        if (!ui.modal) g.biteT -= dt;
        dipT = 1; liftT = -0.12; bendT = 0.25; slackT = 0;
        ui.hint(isMob() ? '咬钩了！快点提竿！' : '咬钩了！快点击提竿！', true);
        if (ui.setAction) ui.setAction('bite', '❗', '提竿！', 1);
        if (!ui.modal && g.biteT <= 0) {
          g.fish = null; g.state = 'waiting'; scheduleBite(false);
          A.play('plop'); ui.toast('慢了一步，鱼儿溜走了…', 'bad');
        }
        break;

      case 'fighting': {
        if (ui.modal) { A.setTension(0); break; } // 打开图鉴 / 帮助时暂停搏鱼，避免误触断线或脱钩
        // 搏鱼（第九轮重做，照真实遛鱼的节奏）：
        //  · 鱼在「冲 run / 甩头 shake / 歇 rest」之间切换。刚中鱼时体力足，冲得又猛又久；越遛越累，冲刺越来越短、越来越弱，最后几乎不反抗——先难后易。
        //  · 按住 = 抬竿收线（给鱼加压）；松开 = 放低竿、渔轮卸力出线（拉力超过卸力值时线被拉走，张力被卸力封顶）。
        //  · 冲刺时死拉会断线，要松手让它拖着卸力跑——鱼顶着卸力跑最耗体力；鱼一停就要按住收线，松着不管线会松、鱼会缓过劲、久了脱钩。
        //  · 甩头时张力一跳一跳，要保持适中的压力：全松容易脱钩，死拉容易拉豁嘴。
        const f = g.fish, str = f.str || 0.4, S = g.stamina;
        if (!isFinite(f.a)) f.a = b.a || 0;
        if (!f.dir) f.dir = 1;
        if (!isFinite(f.pt)) f.pt = 1.5;
        f.pt -= dt; f.t = (f.t || 0) + dt;
        if (f.pt <= 0) nextPhase(f, S, str);
        const run = f.phase === 'run', shake = f.phase === 'shake';
        let pull;
        if (run) pull = (0.5 + 0.75 * str) * (0.3 + 0.7 * S) * (f.runK || 1);
        else if (shake) pull = (0.22 + 0.28 * str) * (0.45 + 0.55 * S) * (0.55 + 0.45 * Math.sin(f.t * 17));
        else pull = 0.06 + 0.1 * str * S;
        pull = Math.max(0, pull);
        const DRAG = 0.5;                              // 卸力：拉力超过它，线就从渔轮上被拉走
        let Tt;
        if (g.down) { // 抬竿收线
          Tt = pull + 0.3 + 0.08 * str;
          const gain = 3.8 * (1 - pull / 0.62);        // 鱼拉得比收线还狠时，反而被拉走一点
          g.dist -= gain * dt;
          const spin = clamp(gain / 3.8, 0, 1);
          g.reelAngle += dt * 14 * spin;
          g.clickT -= dt * spin;
          if (g.clickT <= 0) { g.clickT = 0.075; A.play('click', 0.07); }
        } else {      // 放低竿、卸力出线
          if (pull > DRAG) Tt = DRAG * 0.95 + (pull - DRAG) * 0.15; else Tt = pull * 0.9;
          const out = Math.max(0, pull - 0.1) * 2.8;
          g.dist += out * dt;
          if (out > 0.4) { // 鱼拉着线走：渔轮卸力的嗞嗞声
            g.clickT -= dt * out * 0.6;
            if (g.clickT <= 0) { g.clickT = 0.05; A.play('click', 0.035); }
          }
        }
        // 张力跟随：线和竿有弹性，不是瞬间变化
        g.tension += (Tt - g.tension) * (1 - Math.exp(-dt * 5));
        g.tension = clamp(g.tension, 0, 1.15);

        // 体力：鱼顶着张力用力时消耗最多；歇着又没人拉它（线松）会慢慢缓过来
        const effort = pull * clamp(g.tension / 0.55, 0, 1.4);
        g.stamina = clamp(S - dt * (0.012 + 0.2 * effort) / (0.6 + str * 2.2) + (!run && g.tension < 0.15 ? 0.03 * dt : 0), 0, 1);

        // 鱼左右游窜（船钓围绕当前抛竿方向 ±0.52 rad 自由搏斗并自动避开湖岸，不再强锁回正北！）
        const onBtF = onBoatFish();
        const da = f.dir * (run ? 0.09 : shake ? 0.03 : 0.015) * dt * (0.5 + str);
        f.a = wrapPi(f.a + da);
        if (onBtF) {
          const baseA = f.baseA != null ? f.baseA : b.a;
          const rel = wrapPi(f.a - baseA);
          if (rel > 0.52 || rel < -0.52) { f.a = wrapPi(baseA + clamp(rel, -0.52, 0.52)); f.dir *= -1; }
          if (Math.abs(f.a) > 2.24) { f.a = Math.sign(f.a) * 2.24; f.dir *= -1; } // 防止鱼游入船尾乌篷正后方导致鱼线穿篷
          if (FG.r3 && FG.land && FG.land.lakeSd) {
            const wp = FG.r3.world(f.a, zVis(g.dist), 0);
            let blocked = FG.land.lakeSd(wp.x, wp.z) > -1.3;
            if (!blocked && FG.world && FG.world.obstacles) {
              const obs = FG.world.obstacles;
              for (let oi = 0; oi < obs.length; oi++) {
                if (Math.hypot(wp.x - obs[oi].x, wp.z - obs[oi].z) < obs[oi].r + 0.65) { blocked = true; break; }
              }
            }
            if (blocked) { f.a = wrapPi(f.a - da * 2); f.dir *= -1; }
          }
          g.zNear = clamp(g.boatEdgeDist(f.a) + 0.95, 2.0, 3.5);
        } else {
          if (f.a > 0.5 || f.a < -0.5) { f.a = clamp(f.a, -0.5, 0.5); f.dir *= -1; }
        }
        b.a = f.a; b.z = zVis(g.dist);

        g.rippleT -= dt;
        if (g.rippleT <= 0) { g.rippleT = run ? 0.18 : shake ? 0.12 : 0.4; FG.water.ripple(b.a, b.z, (0.4 + pull * 0.8) * Math.sqrt(sizeOf(f)), 0.9, 0.5); }
        // 第十一轮：鱼拖着线在水下游，线入水处沿路径留下一串细浪（连起来就是一道 V 形尾迹）；
        // 冲刺开始时水面鼓起一团翻花，近处甩头会把水面搅破
        const mv = Math.hypot((b.a - (g.wkA == null ? b.a : g.wkA)) * b.z, b.z - (g.wkZ == null ? b.z : g.wkZ));
        g.wkA = b.a; g.wkZ = b.z; g.wakeD = (g.wakeD || 0) + mv;
        if (g.wakeD > 0.16) { g.wakeD = 0; FG.water.ripple(b.a, b.z, 0.3 + 0.35 * clamp(pull, 0, 1), 0.75, 0.35 + 0.45 * clamp(pull, 0, 1)); }
        if (f.phase !== f.lastPh) {
          if (run) { FG.water.ripple(b.a, b.z, 1.3 + 0.6 * str, 1.5, 1); FG.water.ripple(b.a + 0.01, b.z - 0.3, 0.8, 1.1, 0.8); if (g.dist < 16 && fx().splash && Math.random() < 0.6) fx().splash(b.a, b.z, 0.25 + 0.35 * str, 'fish'); }
          f.lastPh = f.phase;
        }
        if (shake && g.dist < 11) { g.shkT = (g.shkT || 0) - dt; if (g.shkT <= 0) { g.shkT = rand(0.25, 0.6); FG.water.ripple(b.a, b.z, 0.6, 0.9, 0.8); if (fx().splash && Math.random() < 0.5) fx().splash(b.a, b.z, 0.15 + 0.2 * str, 'fish'); } }

        // 竿弯随张力和鱼重变化：同样的张力，大鱼把竿压得更弯
        liftT = 0.3 + 0.25 * g.tension; bendT = clamp(0.15 + g.tension * (0.45 + 0.75 * weightOf(f)), 0, 1.3);
        dipT = 0.4 + g.tension * 0.6; tiltT = 0.7;
        slackT = clamp(1 - g.tension * 2.5, 0, 1);
        shakeT = Math.max(0, g.tension - 0.8) * 2 + (run ? 0.25 * str : shake ? 0.35 * str : 0);
        A.setTension(g.tension);
        const danger = g.tension > 0.88, slackW = g.tension < 0.12;
        if (danger && env.t - lastDangerVibe > 0.42) { lastDangerVibe = env.t; vibe(18); }
        ui.setFight({ tension: g.tension, frac: (g.dist - 3.4) / Math.max(1, g.startDist - 3.4), dist: Math.max(0, g.dist - 3.4), danger, stamina: S, phase: f.phase });
        ui.hint(danger ? '太紧了！快松手！' : slackW && !run ? '线松了，快收线！'
          : run ? '鱼在冲！松手，让它拖着卸力跑' : shake ? '鱼在甩头：稳住，别全松也别死拉'
          : S < 0.18 ? '鱼没力气了，收线把它拉过来' : '鱼停下了，按住收线', danger);
        if (ui.setAction) {
          const m = danger ? 'danger' : run ? 'run' : 'fighting';
          const lbl = danger ? '快松手！' : run ? '松手卸力' : g.down ? '收线中…' : '按住收线';
          ui.setAction(m, danger ? '⚠️' : run ? '✋' : '⚡', lbl, clamp(g.tension, 0, 1));
        }

        if (g.tension >= 1) { g.snapT += dt; if (g.snapT > 0.8) { fail('snap'); break; } }   // 超过断线拉力 0.8 秒才断，给玩家看到红色警告后松手的时间
        else g.snapT = Math.max(0, g.snapT - dt * 0.5);
        if (g.tension <= 0.1) { g.slackT += dt * (shake ? 2 : 1); if (g.slackT > 2.4) { fail('slack'); break; } }   // 甩头时线一松最容易脱钩
        else g.slackT = Math.max(0, g.slackT - dt * 2);
        if (g.dist > g.failDist) { fail('far'); break; }
        if (g.dist <= 3.4) land();
        break;
      }

      case 'landing': {
        // 鱼越长，竿抬得越高；竿弯随鱼重
        const c = g.catch, lm = c && c.len ? c.len / 100 : 0.25;
        g.landT += dt / (g.landDur || 0.9); // 3D 版把鱼拖到岸边、提出水、荡到眼前要好几秒
        liftT = 0.55 + clamp((lm - 0.2) * 0.45, 0, 0.35); bendT = 0.1 + 0.55 * weightOf(c); ui.hint('');
        if (ui.setAction) ui.setAction('busy', '🐟', '起鱼中…', 0);
        if (g.landT >= 1 || g.landDone) {   // landDone：3D 版抄网时由动作决定什么时候算“上岸”
          g.landT = 1; g.landDone = false; g.state = 'landed'; g.timer = 0.5;
          const c = g.catch, info = ui.record(c);
          ui.showCard(c, info);
          A.play(c.sp.junk ? 'junk' : 'catch', c.sp.rar);
          vibe([25, 35, 45]);
        }
        break;
      }

      case 'landed': {
        const c = g.catch, lm = c && c.len ? c.len / 100 : 0.25;
        liftT = 0.55 + clamp((lm - 0.2) * 0.45, 0, 0.35); bendT = 0.1 + 0.55 * weightOf(c); ui.hint('');
        if (ui.setAction) ui.setAction('landed', '✓', '收下继续', 0);
        break;
      }

      case 'retrieve': // 空竿收线
        b.z -= dt * 24; g.reelAngle += dt * 22; liftT = 0.2; slackT = 0.1; tiltT = 0.85; dipT = -0.2;
        g.clickT -= dt; if (g.clickT <= 0) { g.clickT = 0.05; A.play('click', 0.05); }
        g.rippleT -= dt; if (g.rippleT <= 0) { g.rippleT = 0.09; if (fx().ring) fx().ring(b.a, b.z + 0.25, 0.3, 0.9); }
        ui.hint('');
        if (ui.setAction) ui.setAction('busy', '🔄', '收线中', 0);
        if (b.z <= (g.zNear || 6.4)) { b.out = false; g.state = 'idle'; } // 再近就被栈桥挡住了，直接提出水面
        break;

      case 'recover':
        liftT = 0.15; ui.hint('');
        if (ui.setAction) ui.setAction('busy', '🎣', '整理钓组', 0);
        if (g.timer <= 0) g.state = 'idle';
        break;
    }

    // 船上垂钓时 A/D 或左右方向键驱动 360° 自由转身（随时面向任意水面抛竿）
    if (onBoatFish() && g.state !== 'landed' && g.state !== 'landing') {
      const turn = (g._turnKey || 0);
      if (Math.abs(turn) > 0.01) {
        cam.aimYaw = (cam.aimYaw || 0) + turn * dt * 1.55;
        cam.tyaw = cam.aimYaw + (cam.localYaw || 0);
      }
    } else if (!onBoatFish()) {
      cam.aimYaw = 0;
    }

    // 平滑过渡
    const ease = (r) => 1 - Math.exp(-dt * r);
    g.lift += (liftT - g.lift) * ease(g.state === 'casting' ? 20 : 7);
    g.bend += (bendT - g.bend) * ease(10);
    g.slack += (slackT - g.slack) * ease(6);
    cam.shake += (shakeT - cam.shake) * ease(8);
    b.dipV += ((dipT - b.dip) * 60 - b.dipV * 9) * dt; // 浮漂的弹簧阻尼
    b.dip += b.dipV * dt;
    // 浮漂倾倒程度（0 立漂，1 平躺）：入水后先平躺片刻，再被铅坠拉起，略有过冲
    if (b.layT > 0) {
      b.layT -= dt; tiltT = 1;
      if (b.layT <= 0) b.dipV += 2.6; // 立起来时往下一扎，再弹回
    }
    b.tiltV += ((tiltT - b.tilt) * 40 - b.tiltV * 6) * dt;
    b.tilt += b.tiltV * dt;
  };

  g.init = function (canvas) {
    const mob = isMob();
    const rowKeys = { w: 0, s: 0, a: 0, d: 0, shift: 0 };
    const syncRowKeys = () => {
      const bt = FG.boat;
      g._turnKey = (rowKeys.d ? 1 : 0) - (rowKeys.a ? 1 : 0);
      if (!bt || !bt.ctrl) return;
      bt.ctrl.fwd = (rowKeys.w ? 1 : 0) - (rowKeys.s ? 1 : 0);
      bt.ctrl.turn = g._turnKey;
      bt.ctrl.boost = !!rowKeys.shift;
    };
    const isRowingView = () => !!(FG.boat && (FG.boat.freeRow || FG.boat.traveling));
    let rDrag = false, rLastX = 0;

    const look = (e) => {
      if (FG.ui.modal || !cam.W || !cam.H) return;
      // 自由划船/巡航时大幅放宽环顾角度（左右 ±120°、上下宽幅俯仰），轻松仰望瀑布/石桥、低头细赏船底甲板与双桨！
      if (isRowingView()) {
        cam.aimYaw = 0;
        cam.localYaw = (e.clientX / cam.W - 0.5) * 4.0;
        cam.tyaw = cam.localYaw;
        cam.tpitch = (0.48 - e.clientY / cam.H) * 1.32;
        return;
      }
      // 船上停泊垂钓：右键拖动可 360° 自由转身，平时鼠标微移控制头部小幅环顾，叠加在 cam.aimYaw 上实现全向精准抛竿！
      const wide = g.state === 'landed' ? 1 : 0;
      if (onBoatFish()) {
        if (rDrag && g.state !== 'landed' && g.state !== 'landing') {
          const dx = e.clientX - rLastX; rLastX = e.clientX;
          cam.aimYaw = (cam.aimYaw || 0) + dx * (3.6 / Math.max(480, cam.W));
        } else {
          rLastX = e.clientX;
        }
        cam.localYaw = (e.clientX / cam.W - 0.5) * (0.95 + 0.85 * wide);
        cam.tyaw = (cam.aimYaw || 0) + cam.localYaw;
        cam.tpitch = (0.5 - e.clientY / cam.H) * (0.28 + 0.48 * wide);
        return;
      }
      // 看渔获时视角范围放大（左右约 ±50°、上下约 ±20°），平时保持稳重垂钓视角
      cam.aimYaw = 0;
      cam.localYaw = (e.clientX / cam.W - 0.5) * (0.9 + 0.9 * wide);
      cam.tyaw = cam.localYaw;
      cam.tpitch = (0.5 - e.clientY / cam.H) * (0.22 + 0.5 * wide);
    };

    if (mob) {
      // 手机端：多点触控分离——左下角虚拟舵盘摇杆(#joy)专职自由划船，单指滑动湖面环顾，右下角 #btn-action 专职钓鱼/停桨
      const actBtn = document.getElementById('btn-action');
      const cardEl = document.getElementById('card');
      const joyEl = document.getElementById('joy');
      const joyKnob = document.getElementById('joy-knob');
      let lookPid = null, lx = 0, ly = 0, lDist = 0, lT0 = 0, lFromCard = false;
      let actPid = null, joyPid = null, joyCx = 0, joyCy = 0;

      if (joyEl) {
        const updateJoy = (cx, cy) => {
          const R = 42, dx = cx - joyCx, dy = cy - joyCy;
          const d = Math.hypot(dx, dy), cl = Math.min(d, R);
          const nx = d > 1e-3 ? (dx / d) * (cl / R) : 0, ny = d > 1e-3 ? (dy / d) * (cl / R) : 0;
          const boosting = (cl / R) > 0.85 && ny < -0.45;
          if (joyKnob) joyKnob.style.transform = `translate(${(nx * R).toFixed(1)}px, ${(ny * R).toFixed(1)}px)`;
          joyEl.classList.toggle('boosting', boosting);
          if (FG.boat && FG.boat.ctrl) {
            FG.boat.ctrl.fwd = clamp(-ny * 1.15, -1, 1);
            FG.boat.ctrl.turn = clamp(nx * 1.15, -1, 1);
            FG.boat.ctrl.boost = boosting;
          }
        };
        joyEl.addEventListener('pointerdown', (e) => {
          e.preventDefault(); e.stopPropagation();
          if (joyPid !== null) return;
          joyPid = e.pointerId;
          try { joyEl.setPointerCapture(e.pointerId); } catch (err) {}
          const r = joyEl.getBoundingClientRect();
          joyCx = r.left + r.width * 0.5; joyCy = r.top + r.height * 0.5;
          A.init();
          updateJoy(e.clientX, e.clientY);
        });
        joyEl.addEventListener('pointermove', (e) => { if (e.pointerId === joyPid) updateJoy(e.clientX, e.clientY); });
        const endJoy = (e) => {
          if (e.pointerId !== joyPid) return;
          joyPid = null;
          joyEl.classList.remove('boosting');
          if (joyKnob) joyKnob.style.transform = 'translate(0px, 0px)';
          if (FG.boat && FG.boat.ctrl) { FG.boat.ctrl.fwd = 0; FG.boat.ctrl.turn = 0; FG.boat.ctrl.boost = false; }
        };
        joyEl.addEventListener('pointerup', endJoy);
        joyEl.addEventListener('pointercancel', endJoy);
      }

      // 手机端船上停泊垂钓 360° 快转按钮（按住顺滑左/右转身找鱼点，比单指反复滑动更跟手）
      const bindTurn = (id, dir) => {
        const btn = document.getElementById(id);
        if (!btn) return;
        const setDir = (on) => { g._turnKey = on ? dir : 0; btn.classList.toggle('pressed', !!on); };
        btn.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); A.init(); setDir(true); });
        btn.addEventListener('pointerup', (e) => { e.stopPropagation(); setDir(false); });
        btn.addEventListener('pointercancel', () => setDir(false));
        btn.addEventListener('pointerleave', () => setDir(false));
      };
      bindTurn('btn-turn-l', -1);
      bindTurn('btn-turn-r', 1);

      if (actBtn) {
        actBtn.addEventListener('pointerdown', (e) => {
          e.preventDefault(); e.stopPropagation();
          if (actPid !== null) return;
          actPid = e.pointerId;
          try { actBtn.setPointerCapture(e.pointerId); } catch (err) {}
          actBtn.classList.add('pressed');
          A.init();
          g.press();
        });
        const endAct = (e) => {
          if (e.pointerId !== actPid) return;
          actPid = null;
          actBtn.classList.remove('pressed');
          g.release();
        };
        actBtn.addEventListener('pointerup', endAct);
        actBtn.addEventListener('pointercancel', endAct);
      }

      const startDrag = (e, fromCard) => {
        if (FG.ui.modal || lookPid !== null) return;
        if (actBtn && (e.target === actBtn || actBtn.contains(e.target))) return;
        if (joyEl && (e.target === joyEl || joyEl.contains(e.target))) return;
        lookPid = e.pointerId; lx = e.clientX; ly = e.clientY; lDist = 0; lT0 = performance.now(); lFromCard = !!fromCard;
        A.init();
      };
      canvas.addEventListener('pointerdown', (e) => startDrag(e, false));
      if (cardEl) cardEl.addEventListener('pointerdown', (e) => startDrag(e, true));

      window.addEventListener('pointermove', (e) => {
        if (e.pointerId !== lookPid || FG.ui.modal || !cam.W || !cam.H) return;
        const dx = e.clientX - lx, dy = e.clientY - ly;
        lx = e.clientX; ly = e.clientY;
        lDist += Math.hypot(dx, dy);
        const rowV = isRowingView();
        const wide = g.state === 'landed' ? 1 : 0;
        const onBtM = onBoatFish();
        const maxY = rowV ? 2.1 : (0.45 + 0.45 * wide);
        const maxP = rowV ? 0.72 : (0.16 + 0.24 * wide);
        const sens = (rowV || onBtM ? 2.1 : 1.35) / Math.max(320, Math.min(cam.W, cam.H));
        if (onBtM && !wide) {
          // 船上钓鱼支持手机单指 360° 无限横滑转身，朝任意水面抛竿！
          cam.aimYaw = (cam.aimYaw || 0) + dx * sens;
          cam.localYaw = 0;
          cam.tyaw = cam.aimYaw;
        } else {
          cam.tyaw = clamp(cam.tyaw + dx * sens * (1 + 0.4 * wide), -maxY, maxY);
          cam.localYaw = cam.tyaw - (cam.aimYaw || 0);
        }
        cam.tpitch = clamp(cam.tpitch - dy * sens * (0.65 + 0.35 * wide), rowV ? -0.78 : -maxP, maxP);
      });

      const endDrag = (e) => {
        if (e.pointerId !== lookPid) return;
        const tap = lDist < 14 && (performance.now() - lT0) < 320;
        const fromCard = lFromCard;
        lookPid = null; lFromCard = false;
        if (!tap || FG.ui.modal) return;
        // 修复 VULN-08：移动端轻点水面提竿刺鱼不再同帧清空 g.down（避免起手瞬时泄力）
        if (g.state === 'bite') g.press();
        else if (fromCard && g.state === 'landed') g.press();
      };
      window.addEventListener('pointerup', endDrag);
      window.addEventListener('pointercancel', endDrag);
      window.addEventListener('blur', () => {
        lookPid = null; actPid = null; joyPid = null;
        if (actBtn) actBtn.classList.remove('pressed');
        if (joyKnob) joyKnob.style.transform = 'translate(0px, 0px)';
        if (FG.boat && FG.boat.ctrl) { FG.boat.ctrl.fwd = 0; FG.boat.ctrl.turn = 0; FG.boat.ctrl.boost = false; }
        g.release();
      });
    } else {
      window.addEventListener('pointermove', look);
      canvas.addEventListener('pointerdown', (e) => {
        if (e.button === 2) { rDrag = true; rLastX = e.clientX; return; }
        if (e.button > 0) return;
        look(e);
        A.init();
        g.press();
      });
      window.addEventListener('pointerup', (e) => { if (e.button === 2) { rDrag = false; return; } g.release(); });
      window.addEventListener('pointercancel', () => { rDrag = false; g.release(); });
      canvas.addEventListener('wheel', (e) => {
        if (FG.ui.modal || !onBoatFish() || g.state === 'landed' || g.state === 'landing') return;
        e.preventDefault();
        cam.aimYaw = (cam.aimYaw || 0) + Math.sign(e.deltaY) * 0.22;
        cam.tyaw = cam.aimYaw + (cam.localYaw || 0);
      }, { passive: false });
      window.addEventListener('blur', () => { rDrag = false; rowKeys.w = rowKeys.s = rowKeys.a = rowKeys.d = rowKeys.shift = 0; syncRowKeys(); g.release(); });
    }
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    g._resetKeys = () => {
      rowKeys.w = rowKeys.s = rowKeys.a = rowKeys.d = rowKeys.shift = 0;
      syncRowKeys();
    };

    const setMoveKey = (code, down) => {
      const bt = FG.boat;
      let hit = true;
      if (code === 'KeyW' || code === 'ArrowUp') rowKeys.w = down;
      else if (code === 'KeyS' || code === 'ArrowDown') rowKeys.s = down;
      else if (code === 'KeyA' || code === 'ArrowLeft') rowKeys.a = down;
      else if (code === 'KeyD' || code === 'ArrowRight') rowKeys.d = down;
      else if (code === 'ShiftLeft' || code === 'ShiftRight') rowKeys.shift = down;
      else hit = false;
      if (!hit) return false;
      // 自动巡航途中按任意方向键，立即无缝接管为自由手划（弹窗打开时禁止接管 — TLA+ VULN-07）
      if (down && !(FG.ui && FG.ui.modal) && bt && bt.phase === 'rowing' && code !== 'ShiftLeft' && code !== 'ShiftRight') bt.toggleFreeRow();
      syncRowKeys();
      return true;
    };

    window.addEventListener('keydown', (e) => {
      if (e.repeat) { if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault(); return; }
      const ui = FG.ui;
      if (e.code === 'Escape') { ui.close(); return; }
      if (g.state === 'title') return;
      // TLA+ VULN-01 / INV-2：全屏弹窗打开时仅响应同弹窗关闭快捷键，屏蔽全部垂钓/行船/切景指令！
      if (ui.modal) {
        if (e.code === 'KeyB' && ui.modal === 'dex') ui.close();
        else if (e.code === 'KeyH' && ui.modal === 'help') ui.close();
        else if (e.code === 'KeyV' && ui.modal === 'spots') ui.close();
        else if (e.code === 'KeyP' && ui.modal === 'shop') ui.close();
        return;
      }
      if (setMoveKey(e.code, 1)) {
        if (e.code.startsWith('Arrow')) e.preventDefault();
        A.init();
        return;
      }
      switch (e.code) {
        case 'Space': e.preventDefault(); A.init(); g.press(); break;
        case 'KeyE': if (FG.boat) { A.init(); FG.boat.toggleFreeRow(); } break;
        case 'KeyF': if (FG.boat && FG.boat.canDockPier && FG.boat.canDockPier()) { A.init(); FG.boat.dockAtPier(); } break;
        case 'KeyB': ui.toggle('dex'); break;
        case 'KeyH': ui.toggle('help'); break;
        case 'KeyP': ui.toggle('shop'); break;
        case 'KeyT': ui.toggleSpeed(); break;
        case 'KeyN': env.nextWeather(); A.play('ui'); break;
        case 'KeyQ': { const b = document.getElementById('btn-qual'); if (b) b.click(); break; }
        case 'KeyV': { const b = document.getElementById('btn-boat'); if (b && !b.classList.contains('hidden')) b.click(); break; }
        case 'KeyM': ui.toggleMute(); break;
      }
    });
    window.addEventListener('keyup', (e) => {
      if (setMoveKey(e.code, 0)) return;
      if (e.code === 'Space') g.release();
    });
  };
})();
