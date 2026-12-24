'use strict';
/* NEON COAST CITY - main game: fixed-step loop, game states, 3D render +
   2D HUD canvases, third-person camera, title screen, busted/wasted
   sequences, save/load. Global Game. Loaded last. */
var Game = (function () {
  var api = {};
  var canvas = null, hud = null, ctx = null, dpr = 1;
  var viewW = 0, viewH = 0;

  var G = {
    player: null,        // Player.p
    time: 0,
    tod: 0.56,           // time of day 0..1 (starts mid-afternoon, golden hour soon)
    cash: 0,
    state: 'title'       // title | starting | playing | paused | busted | wasted
  };

  var acc = 0, lastNow = 0;
  var seqT = 0;                 // busted/wasted sequence timer
  var fpsFrames = 0, fpsTime = 0;
  var pendingSave = null;       // loaded save, applied on start
  var titleTod = 0.7;
  var wasLocked = false;
  var bannerTimer = null;

  /* ---------------- save / load ---------------- */

  function saveGame() {
    try {
      var data = {
        cash: G.cash,
        completed: (typeof Missions !== 'undefined') ? Missions.getCompleted() : []
      };
      localStorage.setItem(CFG.SAVE_KEY, JSON.stringify(data));
      pendingSave = data;
    } catch (e) { /* storage unavailable - play without saves */ }
  }

  function loadSave() {
    try {
      var raw = localStorage.getItem(CFG.SAVE_KEY);
      if (!raw) return;
      pendingSave = JSON.parse(raw);
    } catch (e) { pendingSave = null; }
  }

  /* ---------------- DOM overlays ---------------- */

  function el(id) { return document.getElementById(id); }

  function showOverlay(title, sub, kind) {
    var o = el('overlay');
    if (!o) return;
    var t = el('overlay-title'), s = el('overlay-text');
    if (t) t.textContent = title;
    if (s) s.textContent = sub || '';
    o.className = kind || '';
    o.style.display = 'flex';
  }

  function hideOverlay() {
    var o = el('overlay');
    if (o) { o.style.display = 'none'; o.className = 'hidden'; }
  }

  function banner(title, sub, good) {
    var b = el('banner');
    if (!b) return;
    el('banner-title').textContent = title;
    el('banner-sub').textContent = sub || '';
    b.className = 'show ' + (good ? 'good' : 'bad');
    if (bannerTimer) clearTimeout(bannerTimer);
    bannerTimer = setTimeout(function () { b.className = ''; }, 3200);
  }

  // Colour grading lives in the composite shader; CSS only blurs the pause screen.
  var grade = 'title';
  function setGrade(kind) {
    grade = kind;
    if (!canvas) return;
    canvas.style.filter = kind === 'paused' ? 'blur(5px) saturate(0.7) brightness(0.6)' : 'none';
    if (hud) hud.style.filter = kind === 'paused' ? 'blur(3px) brightness(0.6)' : 'none';
  }

  function lockPointer() {
    if (!canvas || !canvas.requestPointerLock || document.pointerLockElement === canvas) return;
    try { var r = canvas.requestPointerLock(); if (r && r.catch) r.catch(function () {}); } catch (e) { /* not allowed now */ }
  }
  function unlockPointer() {
    if (document.pointerLockElement && document.exitPointerLock) document.exitPointerLock();
  }

  function setFade(on) { var f = el('fade'); if (f) f.style.opacity = on ? '1' : '0'; }

  /* ---------------- state transitions ---------------- */

  function setPaused(on) {
    if (on && G.state === 'playing') {
      G.state = 'paused';
      showOverlay('PAUSED', 'P  resume        ESC  quit to title', 'paused');
      setGrade('paused');
      unlockPointer();
      if (typeof AudioSys !== 'undefined' && AudioSys.setEngine) AudioSys.setEngine(0, false);
    } else if (!on && G.state === 'paused') {
      G.state = 'playing';
      hideOverlay();
      setGrade('play');
      lockPointer();
    }
  }

  function quitToTitle() {
    saveGame();
    unlockPointer();
    hideOverlay();
    G.state = 'title';
    if (typeof AudioSys !== 'undefined') {
      if (AudioSys.setSiren) AudioSys.setSiren(false, 0);
      if (AudioSys.setEngine) AudioSys.setEngine(0, false);
    }
    Police.reset();
    setGrade('title');
    Title.show(!!pendingSave);
    if (typeof Hud !== 'undefined' && Hud.setVisible) Hud.setVisible(false);
  }

  // mode: 'continue' keeps the save, 'new' starts fresh.
  function startGame(mode) {
    if (G.state !== 'title') return;
    G.state = 'starting';
    setFade(true);
    if (typeof AudioSys !== 'undefined') AudioSys.init();
    setTimeout(function () {
      var save = mode === 'continue' ? pendingSave : null;
      var sp = World.getSpawn();
      Player.reset(sp.x, sp.y);
      G.cash = (save && typeof save.cash === 'number') ? save.cash : 0;
      G.time = 0;
      G.tod = 0.56;
      Vehicles.init();
      NPC.init(U.makeRNG(CFG.SEED ^ 0x9e37), Player.p);
      Police.init();
      Missions.init();
      // restore AFTER init (init clears the completed flags)
      if (save && save.completed && Missions.restore) Missions.restore(save.completed);
      if (mode === 'new') saveGame();
      Camera.yaw = -Math.PI / 2; Camera.pitch = 0.26;
      Camera.snapTo(sp.x, sp.y);
      Title.hide();
      hideOverlay();
      setGrade('play');
      if (typeof Hud !== 'undefined' && Hud.setVisible) Hud.setVisible(true);
      G.state = 'playing';
      acc = 0;
      setFade(false);
      var next = Missions.allDone && Missions.allDone() ? 'Every job is done. The city is yours.'
                                                       : 'Click to look around with the mouse - walk into the cyan marker to take a job';
      if (Hud.toast) Hud.toast(next, 6);
      lockPointer();
    }, 650);
  }

  function doBusted() {
    G.state = 'busted';
    seqT = 0;
    if (typeof AudioSys !== 'undefined' && AudioSys.busted) AudioSys.busted();
    var loss = Math.floor(G.cash * 0.15);
    G.cash -= loss;
    saveGame();
    showOverlay('BUSTED', 'The cops got you.' + (loss > 0 ? '   -$' + loss : ''), 'busted');
    if (Player.p.inCar) { Player.p.inCar.driver = null; Player.p.inCar.throttle = 0; Player.p.inCar = null; }
    setGrade('dead');
  }

  function doWasted() {
    G.state = 'wasted';
    seqT = 0;
    if (typeof AudioSys !== 'undefined' && AudioSys.wasted) AudioSys.wasted();
    var loss = Math.floor(G.cash * 0.10);
    G.cash -= loss;
    saveGame();
    showOverlay('WASTED', 'You flatlined.' + (loss > 0 ? '   -$' + loss + ' hospital bill' : ''), 'wasted');
    setGrade('dead');
  }

  function respawn() {
    Police.reset();
    var pt = (G.state === 'busted') ? World.getPoliceStation() : World.getHospital();
    Player.reset(pt.x, pt.y);
    Camera.pitch = 0.26;
    Camera.snapTo(pt.x, pt.y);
    G.state = 'playing';
    hideOverlay();
    setGrade('play');
  }

  // Called by vehicles.js when the player's car is destroyed.
  api.onPlayerCarWrecked = function () {
    if (G.state !== 'playing') return;
    Player.damage(50);
    Camera.addShake(12);
    if (!Player.isAlive()) doWasted();
  };

  /* ---------------- simulation step (fixed dt) ---------------- */

  function step(dt) {
    G.time += dt;
    var warp = typeof Cheats !== 'undefined' ? Cheats.timeScale : 1;
    G.tod = (G.tod + dt * warp / CFG.DAY_LENGTH) % 1;

    Player.update(dt, G);
    if (Input.enter()) Player.tryEnterExit(G);

    Vehicles.update(dt, G);
    NPC.update(dt);
    Police.update(dt, G);
    Missions.update(dt, G);

    // siren audio follows the chase
    if (typeof AudioSys !== 'undefined' && AudioSys.setSiren) {
      var chasing = Police.getStars() > 0 && Police.canSee(Player.p);
      AudioSys.setSiren(chasing, Police.getStars() / 5);
    }

    // mission result banner
    var res = Missions.takeResult();
    if (res) {
      if (res.success) {
        G.cash += res.cash;
        saveGame();
      }
      banner(res.text, res.success ? (Missions.allDone && Missions.allDone() ? 'All jobs complete' : 'Next job unlocked') : 'Try again', res.success);
      Missions.dismissResult();
    }


    // busted / wasted checks
    if (G.state === 'playing') {
      if (Police.isBusted()) { doBusted(); return; }
      if (!Player.isAlive()) { doWasted(); return; }
    } else if (G.state === 'busted' || G.state === 'wasted') {
      seqT += dt;
      if (seqT > 3.2) respawn();
    }
  }

  // Title / attract mode: the city lives on (traffic + pedestrians) behind the menu.
  function stepTitle(dt) {
    G.time += dt;
    Player.p.x = Camera.getX(); Player.p.y = Camera.getY();
    Vehicles.update(dt, G);
    NPC.update(dt);
  }

  /* ---------------- render ---------------- */

  function render() {

    var inGame = G.state === 'playing' || G.state === 'paused' || G.state === 'busted' || G.state === 'wasted';
    var hp = Player.getHp ? Player.getHp() : 100;
    var dead = G.state === 'busted' || G.state === 'wasted';
    var hurt = 0;
    if (inGame) {
      hurt = Math.max(0, Player.p.hurtFlash || 0) * 0.8;
      if (hp < 30 && hp > 0) hurt = Math.max(hurt, (0.18 + 0.12 * Math.sin(G.time * 5)) * (1 - hp / 30));
    }
    Render.frame({
      tod: inGame ? G.tod : titleTod,
      peds: NPC.list,
      cars: Vehicles.list,
      player: inGame ? Player.p : null,
      markers: inGame ? Missions.getMarkers() : [],
      hurt: hurt,
      desat: dead ? Math.min(0.85, seqT * 1.5) : 0
    });
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, viewW, viewH);
    if (inGame) Hud.draw(G, viewW, viewH);
  }

  /* ---------------- main loop ---------------- */

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    viewW = window.innerWidth;
    viewH = window.innerHeight;
    hud.width = Math.floor(viewW * dpr);
    hud.height = Math.floor(viewH * dpr);
    hud.style.width = viewW + 'px';
    hud.style.height = viewH + 'px';
    Camera.resize(viewW, viewH);
    if (Render.resize) Render.resize(viewW, viewH, dpr);
  }

  function loop(now) {
    requestAnimationFrame(loop);
    frame((now - lastNow) / 1000);
    lastNow = now;
  }

  /* ---------------- render interpolation ----------------
     The simulation runs at a fixed 60 Hz. A rendered frame usually falls
     between two steps (and on 120 Hz screens or with jittery frame timing a
     frame may get 0 or 2 steps), so drawing the raw state makes everything,
     and the camera that follows it, judder. Before each step we remember the
     previous pose; for drawing we blend prev -> current by the leftover time,
     then put the real state back before the next simulation step. */
  var interpOn = false, TELEPORT = 60;
  function lerpAngle(a, b, k) {
    var d = b - a;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return a + d * k;
  }
  function snapOne(o, ak) { o._ix = o.x; o._iy = o.y; o._ia = o[ak]; }
  function snapState() {
    var i, L;
    snapOne(Player.p, 'angle');
    L = Vehicles.list; for (i = 0; i < L.length; i++) snapOne(L[i], 'angle');
    L = NPC.list; for (i = 0; i < L.length; i++) snapOne(L[i], 'dir');
  }
  function blendOne(o, ak, k) {
    o._rx = o.x; o._ry = o.y; o._ra = o[ak];
    if (o._ix === undefined) return;
    var dx = o.x - o._ix, dy = o.y - o._iy;
    if (dx > TELEPORT || dx < -TELEPORT || dy > TELEPORT || dy < -TELEPORT) return;   // respawn / recycle
    o.x = o._ix + dx * k; o.y = o._iy + dy * k;
    if (o._ia !== undefined) o[ak] = lerpAngle(o._ia, o[ak], k);
  }
  function restoreOne(o, ak) { o.x = o._rx; o.y = o._ry; o[ak] = o._ra; }
  function blendState(k) {
    var i, L;
    interpOn = true;
    blendOne(Player.p, 'angle', k);
    L = Vehicles.list; for (i = 0; i < L.length; i++) blendOne(L[i], 'angle', k);
    L = NPC.list; for (i = 0; i < L.length; i++) blendOne(L[i], 'dir', k);
  }
  function restoreState() {
    if (!interpOn) return;
    interpOn = false;
    var i, L;
    restoreOne(Player.p, 'angle');
    L = Vehicles.list; for (i = 0; i < L.length; i++) restoreOne(L[i], 'angle');
    L = NPC.list; for (i = 0; i < L.length; i++) restoreOne(L[i], 'dir');
  }

  // One rendered frame. Extracted so headless tests can pump via Game._frame().
  function frame(dt) {
    if (dt > CFG.MAX_FRAME_TIME) dt = CFG.MAX_FRAME_TIME;
    if (dt < 0) dt = 0;

    // FPS meter
    fpsFrames++;
    fpsTime += dt;
    if (fpsTime >= 1) {
      Hud.setFps(Math.round(fpsFrames / fpsTime));
      fpsFrames = 0;
      fpsTime = 0;
    }

    Input.update();  // gamepad poll

    // frame-level input (edge-triggered, runs once per rendered frame)
    if (G.state !== 'title') {
      if (Input.toggleFps()) Hud.toggleFps();
      if (Input.toggleMinimap()) Hud.toggleMinimap();
    }
    if (Input.pause() && (G.state === 'playing' || G.state === 'paused')) {
      setPaused(G.state === 'playing');
    }
    if ((G.state === 'playing' || G.state === 'paused') && Input.wasPressed('Escape')) {
      if (G.state === 'playing') setPaused(true);
      else if (G.state === 'paused') quitToTitle();
    }

    if (G.state === 'title' || G.state === 'starting') {
      if (G.state === 'title') titleTod = Title.update(dt);
      acc += dt;
      var ts = 0;
      while (acc >= CFG.FIXED_DT && ts < 3) { snapState(); stepTitle(CFG.FIXED_DT); acc -= CFG.FIXED_DT; ts++; }
      if (ts === 3) acc = 0;
    } else if (typeof Cheats !== 'undefined' && Cheats.isOpen()) {
      // cheat console open: the world holds still (acc is kept, so the
      // interpolated pose does not jump back a step)
    } else if (G.state === 'playing' || G.state === 'busted' || G.state === 'wasted') {
      // fixed-step simulation
      acc += dt;
      var steps = 0;
      while (acc >= CFG.FIXED_DT && steps < 5) {
        snapState();
        step(CFG.FIXED_DT);
        acc -= CFG.FIXED_DT;
        steps++;
      }
      if (steps === 5) acc = 0;  // spiral-of-death guard
    }

    // draw the world between the last two simulation steps
    blendState(Math.max(0, Math.min(1, acc / CFG.FIXED_DT)));

    // camera: once per rendered frame (mouse look stays smooth at any frame rate)
    if (G.state === 'playing' || G.state === 'busted' || G.state === 'wasted') {
      if (Input.cameraCycle && Input.cameraCycle()) Camera.cycle();
      var wh = Input.wheel ? Input.wheel() : 0;
      if (wh) Camera.zoomBy(wh);
      Camera.update(dt, Player.p);
    } else if (Input.mouseDelta) Input.mouseDelta();

    if (G.state !== 'paused') Render.update(dt, Vehicles.list);
    render();
    restoreState();
    Input.endFrame();
  }

  // Debug/test hook: run exactly one frame with a fixed dt (seconds).
  api._frame = function (dt) { frame(dt || 1 / 60); };
  api._start = function (mode) { startGame(mode || 'new'); };

  api.init = function () {
    canvas = document.getElementById('game');
    hud = document.getElementById('hud');
    if (!canvas || !hud) return;
    ctx = hud.getContext('2d');
    G.player = Player.p;

    World.generate(CFG.SEED);
    resize();
    if (Render.init) Render.init();
    if (Render.failed && Render.failed()) return;
    canvas.addEventListener('click', function () { if (G.state === 'playing') lockPointer(); });
    document.addEventListener('pointerlockchange', function () {
      // the browser releases the pointer on Esc: treat that as a pause, like a console game
      if (!document.pointerLockElement && G.state === 'playing' && wasLocked) setPaused(true);
      wasLocked = !!document.pointerLockElement;
    });
    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) setPaused(true);
    });

    loadSave();
    Input.init();
    if (typeof Cheats !== 'undefined') Cheats.init(G);
    Hud.init(ctx);
    if (Hud.setVisible) Hud.setVisible(false);

    // keep traffic + pedestrians around the camera, and the city alive behind the title
    if (Vehicles.setAmbient) Vehicles.setAmbient(true);
    if (NPC.setAmbient) NPC.setAmbient(true);
    var sp = World.getSpawn();
    Player.reset(sp.x, sp.y);
    Vehicles.init();
    NPC.init(U.makeRNG(CFG.SEED ^ 0x9e37), Player.p);

    Title.init(function (act) { startGame(act); });
    Title.show(!!pendingSave);
    setGrade('title');
    hideOverlay();
    var ld = el('loading');
    if (ld) { ld.style.opacity = '0'; setTimeout(function () { ld.style.display = 'none'; }, 700); }

    lastNow = performance.now();
    requestAnimationFrame(loop);
  };

  api.G = G;
  api.toast = function (t, d) { if (Hud.toast) Hud.toast(t, d); };
  return api;
})();

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { setTimeout(function () { Game.init(); }, 30); });
  } else {
    setTimeout(function () { Game.init(); }, 30);
  }
}
