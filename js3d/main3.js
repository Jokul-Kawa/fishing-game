// 3D 版入口：初始化各模块、加载资源、主循环
(function () {
  const FG = window.FG, clamp = FG.clamp, R3 = FG.r3, cam = FG.cam, env = FG.env, game = FG.game, T = THREE;
  const canvas = document.getElementById('view');
  let last = 0, uiT = 0, errShown = false, ready = false;
  const MODS = ['sky3', 'land', 'water', 'flora', 'pier', 'boat', 'world', 'veg', 'rig', 'hands', 'fish3', 'net', 'fx3', 'post'];   // boat 置于 rig/hands 之前，world 更新六大奇观地标，net 置于 fish3 之后，post 负责光学景深与 HDR 高光辉光
  const mod = (n) => FG[n];

  let wakeLock = null;
  function reqWakeLock() {
    if (!R3.isMobile || !navigator.wakeLock) return;
    navigator.wakeLock.request('screen').then((w) => { wakeLock = w; }).catch(() => {});
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && game.state !== 'title') reqWakeLock(); });

  function startGame(silent) {
    if (game.state !== 'title') return;
    if (!silent) { FG.audio.init(); reqWakeLock(); }
    document.getElementById('title').classList.add('out');
    FG.ui.show();
    game.start();
  }

  // 头部晃动：呼吸 + 收线时身体轻微起伏
  const BASE_PITCH = -0.13;
  function updateCamera(dt) {
    if (game.state === 'title') { cam.tyaw = Math.sin(env.t * 0.12) * 0.22; cam.tpitch = 0.02; }
    const k = 1 - Math.exp(-dt * 6);
    cam.yaw += (cam.tyaw - cam.yaw) * k; cam.pitch += (cam.tpitch - cam.pitch) * k;
    const bt = FG.boat;
    const isRow = !!(bt && (bt.freeRow || bt.traveling));
    const localYaw = clamp(cam.yaw - (cam.aimYaw || 0), -1.6, 1.6);
    // 坐姿划船时不把身体左右平推 ±19 cm（只保留轻柔呼吸），防止转头看侧面时双肩被横拽穿帮
    const pxT = (isRow ? 0 : localYaw * 0.12) + 0.006 * Math.sin(env.t * 0.37) + 0.004 * Math.sin(env.t * 0.83 + 1);
    cam.px += (pxT - cam.px) * (1 - Math.exp(-dt * 2.2));
    if (game.state !== 'casting') cam.lookT = 0;
    cam.look = (cam.look || 0) + ((cam.lookT || 0) - (cam.look || 0)) * (1 - Math.exp(-dt * 4));
    const c = R3.camera, rig = FG.rig;
    const bob = 0.006 * Math.sin(env.t * 1.9) + (rig && rig.headDip ? rig.headDip : 0);
    const byaw = bt ? bt.boatYaw : 0;
    const faceYaw = byaw - (cam.aimYaw || 0);
    const ox = cam.px * Math.cos(faceYaw) + 0.02 * Math.sin(faceYaw), oz = -cam.px * Math.sin(faceYaw) + 0.02 * Math.cos(faceYaw);
    c.position.set(R3.origin.x + ox, R3.origin.y + R3.EYE + bob, R3.origin.z + oz);
    if (rig && rig.bodyOff) c.position.add(rig.bodyOff);   // 抄网时走到桥头、跪下
    const sh = cam.shake > 0.02 ? cam.shake : 0;
    const bPitch = bt ? bt.camPitch : 0, bRoll = bt ? bt.camRoll : 0;
    const minP = isRow ? -0.54 : game.state === 'landed' ? -0.42 : -0.24;
    const maxP = isRow ? 0.56 : game.state === 'landed' ? 0.42 : 0.28;
    c.rotation.set(BASE_PITCH + bPitch + FG.clamp(cam.pitch + cam.look, minP, maxP) + (rig && rig.headPitch || 0) + (Math.random() - 0.5) * sh * 0.006,
      byaw - cam.yaw + (rig && rig.headYaw || 0) + (Math.random() - 0.5) * sh * 0.006, bRoll + ((rig && rig.headRoll) || 0));
    // 第十三轮：低头是绕脖子转，不是绕眼珠转——眼睛会往前、往下移（脖子支点在眼睛后 7 cm、下 11 cm）。
    // 不这样做的话，跪着低头看网兜时两个肩膀/上臂就在镜头正下方，画面两边被两大块袖子占满
    { const P = c.rotation.x, yy = 0.11 * Math.cos(P) + 0.07 * Math.sin(P) - 0.11, zz = 0.11 * Math.sin(P) - 0.07 * Math.cos(P) + 0.07, Y = c.rotation.y;
      c.position.y += yy; c.position.x += zz * Math.sin(Y); c.position.z += zz * Math.cos(Y); }
    c.updateMatrixWorld();
  }

  // 自动调画质：长窗口稳态评估（持续 < 36 帧满 5 秒降档，持续 ≥ 56 帧满 16 秒恢复，12 秒冷却且划船/抛竿/搏鱼期不触发 resize 防止重分配卡顿！）
  let aqT = 0, aqLow = 0, aqHigh = 0, aqCool = 0;
  function autoScale(dt) {
    if (R3.t < 6 || document.hidden) return;
    if (aqCool > 0) { aqCool -= dt; return; }
    const busy = (game.state === 'casting' || game.state === 'fighting') || (FG.boat && (FG.boat.freeRow || FG.boat.traveling));
    if (busy) return;
    aqT += dt; if (aqT < 2.5) return; aqT = 0;
    const sc = R3.scale || 1;
    if (R3.fps < 36 && sc > 0.62) {
      aqHigh = 0; aqLow += 2.5;
      if (aqLow >= 5.0) {
        aqLow = 0; aqCool = 12; R3.scale = Math.max(0.60, sc - 0.14); R3.resize();
      }
    } else if (R3.fps >= 56 && sc < 0.99) {
      aqLow = 0; aqHigh += 2.5;
      if (aqHigh >= 16.0) {
        aqHigh = 0; aqCool = 12; R3.scale = Math.min(1, sc + 0.14); R3.resize();
      }
    } else { aqLow = 0; aqHigh = 0; }
  }

  // 第十轮：搏鱼时的提示（“鱼在冲！松手…”“按住收线”）不放在屏幕最底下，而是跟着线入水的地方（浮漂 / 水面上的鱼）浮在它上方，
  // 眼睛不用在画面和底部提示之间来回跳。其他时候（开局教学提示等）仍在底部。
  const hintEl = document.getElementById('hint'), hp = new THREE.Vector3(); let hx = -1, hy = -1, hOn = false;
  function placeHint(dt) {
    if (!hintEl) return;
    const st = game.state, follow = (st === 'fighting' || st === 'bite') && FG.rig && FG.rig.float;
    if (!follow) { if (hOn) { hOn = false; hintEl.classList.remove('follow'); hintEl.style.left = hintEl.style.top = ''; } return; }
    const FB = FG.rig.fishB;
    if (FB && FB.mode === 'surface') hp.copy(FB.m); else FG.rig.float.getWorldPosition(hp);
    hp.project(R3.camera);
    // 浮漂转到镜头后面时（hp.z > 1）退回屏幕底部显示，避免投影坐标反向飞到屏幕另一侧
    if (hp.z > 1) { if (hOn) { hOn = false; hintEl.classList.remove('follow'); hintEl.style.left = hintEl.style.top = ''; } return; }
    const W = canvas.clientWidth, H = canvas.clientHeight;
    const tx = clamp((hp.x + 1) / 2 * W, W * 0.18, W * 0.82), ty = clamp((1 - hp.y) / 2 * H - 46, H * 0.14, H * 0.62);
    if (!hOn || hx < 0) { hx = tx; hy = ty; } else { const k = 1 - Math.exp(-dt * 6); hx += (tx - hx) * k; hy += (ty - hy) * k; }
    hOn = true; hintEl.classList.add('follow'); hintEl.style.left = hx.toFixed(1) + 'px'; hintEl.style.top = hy.toFixed(1) + 'px';
  }
  function frame(now) {
    requestAnimationFrame(frame);
    if (!ready) { last = now; return; }
    const rawDt = (now - last) / 1000;
    const dt = Math.min(0.05, rawDt > 0 ? rawDt : 0.016);
    last = now;
    try {
      env.update(dt);
      R3.t += dt; R3.frame++;
      // 忽略切标签页回来等 > 0.25s 的单帧间隔，避免误拉低 fps 触发降画质
      const fdt = (now - (R3.lastNow || now - 16.7)) / 1000;
      if (fdt > 1e-3 && fdt < 0.25) R3.fps = R3.fps ? R3.fps + (1 / fdt - R3.fps) * 0.05 : 60;
      else if (!R3.fps) R3.fps = 60;
      R3.lastNow = now;
      updateCamera(dt);
      autoScale(dt);
      game.update(dt);
      if (DBG) { R3.camera.position.set(DBG[0], DBG[1], DBG[2]); R3.camera.lookAt(DBG[3], DBG[4], DBG[5]); R3.camera.updateMatrixWorld(); }
      FG.audio.update(dt);
      for (const n of MODS) if (mod(n) && mod(n).update) mod(n).update(dt);
      if (!DBG && FG.boat && (FG.boat.traveling || FG.boat.freeRow)) updateCamera(0); // 划船与航行中同步本帧最新船位到相机，消除 1 帧滞后抖动（不覆盖调试相机）
      if (FG.ui && FG.ui.setVoyage) FG.ui.setVoyage(FG.boat ? FG.boat.progress() : null);
      if (FG.ui && FG.ui.setRowBar) FG.ui.setRowBar(FG.boat);
      if (FG.ui && FG.ui.drawMinimap && (R3.frame % 10 === 0)) FG.ui.drawMinimap();
      for (const f of R3.updaters) f(dt, R3.t);
      // 倒影与阴影图错峰隔帧更新（偶数帧刷倒影、奇数帧刷阴影），确保每一帧 GPU 耗时平滑均衡，彻底告别大小帧锯齿卡顿！
      const reflRan = FG.water.renderReflection ? FG.water.renderReflection() : false;
      if (R3.renderer.shadowMap.enabled && (!reflRan || R3.frame <= 3)) R3.renderer.shadowMap.needsUpdate = true;
      R3.camera.updateMatrixWorld(); R3.UW.uInvView.value.copy(R3.camera.matrixWorld);
      if (!(FG.post && FG.post.render && FG.post.render())) R3.renderer.render(R3.scene, R3.camera);
      uiT -= dt;
      if (uiT <= 0) { uiT = 0.25; FG.ui.tick(); }
      placeHint(dt);
    } catch (e) {
      if (!errShown) { errShown = true; console.error(e); }
    }
  }

  // 启动
  R3.init(canvas);
  window.addEventListener('resize', () => R3.resize());
  window.addEventListener('orientationchange', () => setTimeout(() => R3.resize(), 120));
  const q = new URLSearchParams(location.search);
  if (q.has('day')) env.day = Math.max(1, parseInt(q.get('day'), 10) || 1);
  if (q.has('t')) env.time = FG.clamp(parseFloat(q.get('t')) || 0, 0, 23.99);
  if (q.has('w')) env.setWeather(q.get('w'), true);
  if (env.season.id === 'winter') env.snowCover = env.weather === 'snow' ? 0.9 : 0.5;
  if (env.weather === 'rain' || env.weather === 'storm') env.wet = 1;
  env.computeSky();

  // 调试：?dbgcam=x,y,z,看向x,y,z 用固定相机从旁边看手和竿；?fov=度
  let DBG = q.has('dbgcam') ? q.get('dbgcam').split(',').map(Number) : null;
  if (q.has('fov')) R3.onResize.push(() => { R3.camera.fov = +q.get('fov'); R3.camera.updateProjectionMatrix(); });
  window.FG_DBGCAM = (a) => { DBG = a; };
  const status = document.getElementById('load-status');
  const waits = [];
  for (const n of MODS) if (mod(n) && mod(n).init) {
    const r = mod(n).init();
    // 鱼写真贴图（~2 MB）在正常游玩时后台非阻塞加载；灌木草木 GLB 在加载屏内完成并统一预编译，彻底消灭开局后补编译卡顿
    if (n === 'fish3' && !q.has('auto')) continue;
    if (r && r.then) waits.push(r);
    if (mod(n).ready) waits.push(mod(n).ready);
  }
  FG.ui.init();
  if (FG.shop && FG.shop.init) FG.shop.init();
  game.init(canvas);
  R3.resize();
  const btn = document.getElementById('btn-start');
  btn.addEventListener('click', () => startGame(false));
  btn.disabled = true; if (status) status.textContent = '正在载入湖景…';
  let loadErr = false;
  Promise.all(waits).catch((e) => { loadErr = true; console.error(e); if (status) status.textContent = '部分资源载入失败：' + e.message; })
    .then(() => {
      // 在首次渲染前一次性挂水下着色 + 预编译全部着色器（含默认隐藏的抄网与六大远距地标！），彻底消灭航行靠近地标或首次抄鱼时的编译冻结卡顿
      R3.uwAll();
      updateCamera(0.016);
      for (const n of MODS) if (mod(n) && mod(n).update) mod(n).update(0.016);
      const ng = FG.net && FG.net.group;
      const prevNetVis = ng ? ng.visible : false;
      if (ng) ng.visible = true;
      const lms = (FG.world && FG.world.landmarks) || [];
      const prevLmVis = lms.map((lm) => { const v = lm.grp.visible; lm.grp.visible = true; return v; });
      // 主画面预编译：若开启独立光学景深后处理管线，绑定 FG.post.rt 预编译全部线性 HDR 场景变体 + 预编译后处理通道，零首帧/航行卡顿！
      if (FG.post && FG.post.active && FG.post.active()) {
        const fu = FG.flora && FG.flora.u;
        const prevA2C = fu && fu.uA2C ? fu.uA2C.value : 0;
        if (fu && fu.uA2C) fu.uA2C.value = 0;
        R3.renderer.setRenderTarget(FG.post.rt);
        try { R3.renderer.compile(R3.scene, R3.camera); } catch (e) {}
        R3.renderer.setRenderTarget(null);
        if (fu && fu.uA2C) fu.uA2C.value = prevA2C;
        try { R3.renderer.compile(FG.post.scene, FG.post.camera); } catch (e) {}
      } else {
        try { R3.renderer.compile(R3.scene, R3.camera); } catch (e) {}
      }
      // 同步预编译全湖所有地标/地形/树木在水面倒影 RenderTarget（线性色彩空间、无 ToneMapping + 地形 DoubleSide）下的着色器变体，彻底消灭划船靠近新湖湾时的倒影编译卡顿！
      if (FG.water && FG.water.rt && FG.water.mirror) {
        const lm = FG.land && FG.land.mat;
        const fu = FG.flora && FG.flora.u;
        const prevRT = R3.renderer.getRenderTarget();
        if (lm) lm.side = THREE.DoubleSide;
        if (fu && fu.uA2C) fu.uA2C.value = FG.water.rt.samples > 0 ? 1 : 0;
        R3.renderer.setRenderTarget(FG.water.rt);
        try { R3.renderer.compile(R3.scene, FG.water.mirror); } catch (e) {}
        R3.renderer.setRenderTarget(prevRT);
        if (fu && fu.uA2C) fu.uA2C.value = R3.hasAA ? 1 : 0;
        if (lm) lm.side = THREE.FrontSide;
        FG.water._reflReady = false;
        try { FG.water.renderReflection(); } catch (e) {}
      }
      if (ng) ng.visible = prevNetVis;
      lms.forEach((lm, i) => { lm.grp.visible = prevLmVis[i]; });
      ready = true; window.FG_READY = true; btn.disabled = false; if (status && !loadErr) status.textContent = '';
      if (q.has('auto')) startGame(true);
    });
  requestAnimationFrame(frame);
})();
