'use strict';
/* NEON COAST CITY - main game: fixed-step loop, game states, 3D render +
   2D HUD canvases, third-person camera, title screen, busted/wasted
   sequences, save/load. Global Game. Loaded last.

   Modes (G.mode):
     single  one player, keyboard + mouse (+ gamepad)
     split   two players on one screen, top / bottom halves, shared crew
             cash, missions and wanted level
     online  one player here, others over the network (net.js), each client
             running its own city */
var Game = (function () {
  var api = {};
  var canvas = null, hud = null, ctx = null, dpr = 1;
  var viewW = 0, viewH = 0;
  var MP = CFG.MP;

  var G = {
    player: null,        // player one (Player.p)
    players: [],         // every local player's p (split screen = 2)
    time: 0,
    tod: 0.56,           // time of day 0..1 (starts mid-afternoon, golden hour soon)
    cash: 0,
    mode: 'single',      // single | split | online
    state: 'title'       // title | starting | playing | paused
  };

  var locals = [];              // Player controllers on this screen
  var views = [];               // { ctrl, cam, rect, x, y, w, h, rv, hv }
  var p2 = null, cam2 = null;   // the split-screen partner (made once, reused)

  var acc = 0, lastNow = 0;
  var fpsFrames = 0, fpsTime = 0;
  var pendingSave = null;       // loaded save, applied on start
  var titleTod = 0.7;
  var wasLocked = false;
  var bannerTimer = null;
  var deathOverlay = null;      // single-player WASTED / BUSTED overlay, restored after a pause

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
  function setGrade(kind) {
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
  function online() { return G.mode === 'online' && typeof Net !== 'undefined' && Net.isOnline(); }

  /* ---------------- players + views ---------------- */

  // Split screen: player one on top, player two below.
  var RECTS = { 1: [[0, 0, 1, 1]], 2: [[0, 0, 1, 0.5], [0, 0.5, 1, 0.5]] };

  function layoutViews() {
    var R = RECTS[views.length] || RECTS[1];
    for (var i = 0; i < views.length; i++) {
      var v = views[i], r = R[i];
      v.rect = r;
      v.x = Math.round(r[0] * viewW); v.y = Math.round(r[1] * viewH);
      v.w = Math.round(r[2] * viewW); v.h = Math.round(r[3] * viewH);
      v.cam.resize(v.w, v.h);
    }
    if (!views.length) Camera.resize(viewW, viewH);
  }

  function setupLocals(mode) {
    G.mode = mode;
    locals = [Player];
    Player.pad = mode === 'split' ? Input.pad('p1') : null;
    Player.cam = Camera;
    var p = Player.p;
    if (mode === 'online') {
      p.name = Net.myName(); p.color = Net.myColor();
      p.look = Models.playerVariant(p.name, p.color);
      // cheats stay offline: an invincible player would spoil the fun for everyone
      p.god = false; p.speedMul = 1;
      if (typeof Cheats !== 'undefined') { Cheats.god = false; Cheats.timeScale = 1; }
    } else {
      p.name = 'P1'; p.color = MP.SPLIT_COLORS[0]; p.look = null;
    }
    if (mode === 'split') {
      if (!p2) { p2 = Player.create(1); cam2 = Camera.create(); }
      p2.pad = Input.pad('p2'); p2.cam = cam2;
      p2.p.name = 'P2'; p2.p.color = MP.SPLIT_COLORS[1];
      p2.p.look = Models.playerVariant('P2 of the crew', MP.SPLIT_COLORS[1]);
      locals.push(p2);
    }
    Input.setSplit(mode === 'split');
    if (typeof Cheats !== 'undefined' && Cheats.setEnabled) Cheats.setEnabled(mode !== 'online');
    G.player = Player.p;
    G.players = locals.map(function (c) { return c.p; });
    views = locals.map(function (c) { return { ctrl: c, cam: c.cam || Camera, rect: null, x: 0, y: 0, w: 0, h: 0, rv: {}, hv: {} }; });
    for (var i = 0; i < locals.length; i++) locals[i].seq = null;
    Camera.setViews(locals.length > 1 ? views.map(function (v) { return v.cam; }) : []);
    layoutViews();
    if (typeof NPC !== 'undefined' && NPC.setPlayers) NPC.setPlayers(G.players);
  }

  // Back to the title: one player, no split, no network.
  function teardownLocals() {
    if (typeof Net !== 'undefined') Net.disconnect();
    locals = [Player];
    Player.pad = null; Player.cam = Camera; Player.seq = null;
    Player.p.look = null; Player.p.name = 'P1'; Player.p.color = MP.SPLIT_COLORS[0];
    Input.setSplit(false); Input.setSuppressed(false);
    if (typeof Cheats !== 'undefined' && Cheats.setEnabled) Cheats.setEnabled(true);
    G.mode = 'single';
    G.player = Player.p; G.players = [Player.p];
    views = [];
    Camera.setViews([]);
    layoutViews();
    if (typeof NPC !== 'undefined' && NPC.setPlayers) NPC.setPlayers(G.players);
  }

  function spawnPoint(base, i) {
    return i ? World.nearestWalkable(base.x + i * 26, base.y + 6) : base;
  }

  /* ---------------- state transitions ---------------- */

  function setPaused(on) {
    if (on && G.state === 'playing') {
      G.state = 'paused';
      showOverlay('PAUSED', online() ? 'P  resume        ESC  leave the game\nyou are still in the city while paused'
                                     : 'P  resume        ESC  quit to title', 'paused');
      setGrade('paused');
      unlockPointer();
      if (online()) Input.setSuppressed(true);         // the city keeps going online
      else if (typeof AudioSys !== 'undefined' && AudioSys.setEngine) AudioSys.setEngine(0, false);
    } else if (!on && G.state === 'paused') {
      G.state = 'playing';
      Input.setSuppressed(false);
      hideOverlay();
      setGrade('play');
      if (deathOverlay && Player.seq) showOverlay(deathOverlay[0], deathOverlay[1], deathOverlay[2]);
      lockPointer();
    }
  }

  function quitToTitle() {
    saveGame();
    unlockPointer();
    hideOverlay();
    deathOverlay = null;
    G.state = 'title';
    if (typeof AudioSys !== 'undefined') {
      if (AudioSys.setSiren) AudioSys.setSiren(false, 0);
      if (AudioSys.setEngine) AudioSys.setEngine(0, false);
    }
    Police.reset();
    teardownLocals();
    setGrade('title');
    Title.show(!!pendingSave);
    if (typeof Hud !== 'undefined' && Hud.setVisible) Hud.setVisible(false);
  }

  // mode: 'continue' keeps the save, 'new' starts fresh; 'split' and 'online'
  // play on with the saved crew cash and mission progress.
  function startGame(mode) {
    if (G.state !== 'title') return;
    G.state = 'starting';
    setFade(true);
    if (typeof AudioSys !== 'undefined') AudioSys.init();
    setTimeout(function () {
      var save = mode === 'new' ? null : pendingSave;
      setupLocals(mode === 'split' ? 'split' : (mode === 'online' ? 'online' : 'single'));
      var sp = World.getSpawn(), i;
      for (i = 0; i < locals.length; i++) {
        var pt = spawnPoint(sp, i);
        locals[i].reset(pt.x, pt.y);
      }
      G.cash = (save && typeof save.cash === 'number') ? save.cash : 0;
      G.time = 0;
      G.tod = 0.56;
      Vehicles.init();
      if (typeof Net !== 'undefined') Net.resetWorld();
      NPC.init(U.makeRNG(CFG.SEED ^ 0x9e37), Player.p);
      NPC.setPlayers(G.players);
      Police.init();
      Missions.init();
      // restore AFTER init (init clears the completed flags)
      if (save && save.completed && Missions.restore) Missions.restore(save.completed);
      if (mode === 'new') saveGame();
      for (i = 0; i < views.length; i++) {
        var c = views[i].cam;
        c.yaw = -Math.PI / 2; c.pitch = 0.26;
        c.snapTo(locals[i].p.x, locals[i].p.y);
      }
      Title.hide();
      hideOverlay();
      deathOverlay = null;
      setGrade('play');
      if (typeof Hud !== 'undefined' && Hud.setVisible) Hud.setVisible(true);
      G.state = 'playing';
      acc = 0;
      setFade(false);
      var next;
      if (G.mode === 'split') next = 'P1: WASD + mouse, E car, J punch   \u00b7   P2: arrows, Enter car, / punch, R.Shift sprint (or a gamepad)';
      else if (G.mode === 'online') next = 'Online in room "' + Net.roomName() + '" as ' + Net.myName() + '   \u00b7   Enter: chat   \u00b7   Tab: players';
      else next = Missions.allDone && Missions.allDone() ? 'Every job is done. The city is yours.'
                                                       : 'Click to look around with the mouse - walk into the cyan marker to take a job';
      if (Hud.toast) Hud.toast(next, 7);
      lockPointer();
    }, 650);
  }

  // Online: connect first (the title panel shows progress), start once welcomed.
  api.connectOnline = function (opts, onStatus) {
    Net.connect(opts, function (st, msg) {
      if (st === 'online') {
        if (onStatus) onStatus('online', '');
        if (G.state === 'title') startGame('online');
        return;
      }
      if (st === 'lost' && (G.state === 'playing' || G.state === 'paused')) {
        // keep playing on our own
        G.mode = 'single';
        if (typeof Cheats !== 'undefined' && Cheats.setEnabled) Cheats.setEnabled(true);
        Input.setSuppressed(false);
        if (Hud.toast) Hud.toast((msg || 'Connection lost') + ' - playing offline', 6);
        return;
      }
      if (onStatus) onStatus('error', msg);
    });
  };

  function doBusted(ctrl) {
    var p = ctrl.p;
    ctrl.seq = { kind: 'busted', t: 0, sub: '' };
    p.frozen = true;
    if (typeof AudioSys !== 'undefined' && AudioSys.busted) AudioSys.busted();
    var loss = Math.floor(G.cash * 0.15);
    G.cash -= loss;
    saveGame();
    if (p.inCar) { var c = p.inCar; c.driver = null; c.owner = null; c.throttle = 0; p.inCar = null; }
    var sub = 'The cops got you.' + (loss > 0 ? '   -$' + loss : '');
    if (locals.length === 1) { deathOverlay = ['BUSTED', sub, 'busted']; showOverlay('BUSTED', sub, 'busted'); setGrade('dead'); }
    else ctrl.seq.sub = p.name + ' got busted' + (loss > 0 ? '   -$' + loss : '');
  }

  function doWasted(ctrl) {
    var p = ctrl.p;
    ctrl.seq = { kind: 'wasted', t: 0, sub: '' };
    if (typeof AudioSys !== 'undefined' && AudioSys.wasted) AudioSys.wasted();
    var loss = Math.floor(G.cash * 0.10);
    G.cash -= loss;
    saveGame();
    // who did it? (a hit in the last 8 s gets the credit)
    var lh = p.lastHit, by = lh && G.time - lh.t < 8 ? lh : null;
    var sub = 'You flatlined.' + (loss > 0 ? '   -$' + loss + ' hospital bill' : '');
    if (by && by.by && by.by.p) sub = by.by.p.name + (by.kind === 'car' ? ' ran you over.' : ' knocked you out.');
    else if (by && typeof by.by === 'number' && Net.remoteById(by.by)) sub = Net.remoteById(by.by).name + (by.kind === 'car' ? ' ran you over.' : ' knocked you out.');
    if (locals.length === 1) { deathOverlay = ['WASTED', sub, 'wasted']; showOverlay('WASTED', sub, 'wasted'); setGrade('dead'); }
    else {
      ctrl.seq.sub = sub;
      if (by && by.by && by.by.p && Hud.toast) Hud.toast(by.by.p.name + ' wasted ' + p.name, 4);
    }
    if (online()) Net.sendDied(by && typeof by.by === 'number' ? by.by : 0, by ? by.kind : '');
  }

  function respawn(ctrl) {
    var kind = ctrl.seq ? ctrl.seq.kind : 'wasted';
    ctrl.seq = null;
    // one player: the chase ends; split screen: the crew's heat cools (the
    // partner may still be out there, so cop cars give up instead of vanishing)
    if (locals.length === 1) Police.reset(); else Police.clearWanted();
    var base = (kind === 'busted') ? World.getPoliceStation() : World.getHospital();
    var pt = spawnPoint(base, ctrl.idx);
    ctrl.reset(pt.x, pt.y);
    var cam = ctrl.cam || Camera;
    cam.pitch = 0.26;
    cam.snapTo(pt.x, pt.y);
    if (locals.length === 1) { deathOverlay = null; hideOverlay(); setGrade('play'); }
  }

  // Called by vehicles.js when a car a local player drives is destroyed.
  api.onPlayerCarWrecked = function (car) {
    if (G.state !== 'playing' && G.state !== 'paused') return;
    for (var i = 0; i < locals.length; i++) {
      var c = locals[i];
      if (car && c.p.inCar !== car) continue;
      if (!car && i > 0) break;
      c.damage(50);
      (c.cam || Camera).addShake(12);
      return;
    }
  };

  /* ---------------- player vs player ---------------- */

  // Everyone an attacker can hurt: the other local player and online players.
  var tgt = [];
  function targetsFor(attacker) {
    tgt.length = 0;
    for (var i = 0; i < locals.length; i++) if (locals[i] !== attacker) tgt.push(locals[i].p);
    if (online()) for (var j = 0; j < Net.list.length; j++) if (Net.list[j].seen) tgt.push(Net.list[j]);
    return tgt;
  }
  function hitTarget(p, dmg, kx, ky, attacker, kind) {
    if (p.remote) Net.sendHit(p, dmg, kx, ky, kind);
    else p.ctrl.hit(dmg, kx, ky, attacker, kind, G.time);
  }

  // A punch from attacker (a Player controller) at (x, y) facing ang.
  api.punchPlayers = function (attacker, x, y, ang, range) {
    if (G.state !== 'playing' && G.state !== 'paused') return false;
    var ca = Math.cos(ang), sa = Math.sin(ang), hit = false;
    var L = targetsFor(attacker);
    for (var i = 0; i < L.length; i++) {
      var p = L[i];
      if (!p.alive || p.inCar || p.frozen) continue;
      var dx = p.x - x, dy = p.y - y, d = Math.sqrt(dx * dx + dy * dy);
      if (d > range + 10) continue;
      if (d > 1 && (dx / d) * ca + (dy / d) * sa < 0.2) continue;
      hitTarget(p, MP.PUNCH_DAMAGE, ca * 60, sa * 60, attacker, 'punch');
      hit = true;
    }
    if (hit && typeof Police !== 'undefined') Police.addHeat(CFG.WANTED.HEAT.pedestrian);
    return hit;
  };

  // Cars local players drive knock other players flat (the driver's screen decides).
  function carHitsPlayers(dt) {
    var cars = Vehicles.list, i, j;
    for (i = 0; i < locals.length; i++) if (locals[i].p._carCd > 0) locals[i].p._carCd -= dt;
    for (i = 0; i < cars.length; i++) {
      var c = cars[i];
      if (!c.active || c.driver !== 'player' || !c.owner || c.hp <= 0) continue;
      var spd = Math.abs(c.speed);
      if (spd < MP.CAR_HIT_SPEED) continue;
      var L = targetsFor(c.owner), rr = c.len * 0.45 + 9;
      for (j = 0; j < L.length; j++) {
        var p = L[j];
        if (!p.alive || p.inCar || p.frozen) continue;
        if ((p.remote ? p.hitCd : p._carCd) > 0) continue;
        if (U.dist2(p.x, p.y, c.x, c.y) > rr * rr) continue;
        var dmg = U.clamp(spd * 0.28, MP.CAR_HIT_MIN, MP.CAR_HIT_MAX);
        var hx = Math.cos(c.angle) * (c.speed >= 0 ? 1 : -1), hy = Math.sin(c.angle) * (c.speed >= 0 ? 1 : -1);
        hitTarget(p, dmg, hx * spd * 0.6, hy * spd * 0.6, c.owner, 'car');
        if (p.remote) p.hitCd = 1; else p._carCd = 1;
        Police.addHeat(CFG.WANTED.HEAT.pedestrian);
        if (typeof AudioSys !== 'undefined' && AudioSys.punch) AudioSys.punch();
        (c.owner.cam || Camera).addShake(3);
      }
    }
  }

  // Hits other online players landed on us.
  function applyNetHits() {
    var hits = Net.takeHits();
    for (var i = 0; i < hits.length; i++) {
      var h = hits[i];
      Player.hit(h.dmg, h.kx, h.ky, h.from, h.k, G.time);
      Camera.addShake(h.k === 'car' ? 7 : 2);
      if (typeof AudioSys !== 'undefined' && AudioSys.punch) AudioSys.punch();
    }
  }

  // The other players a view's HUD shows (name tags, radar).
  api.othersFor = function (ctrl) {
    var out = [];
    for (var i = 0; i < locals.length; i++) if (locals[i] !== ctrl) out.push(locals[i].p);
    if (online()) for (var j = 0; j < Net.list.length; j++) if (Net.list[j].seen) out.push(Net.list[j]);
    return out;
  };

  /* ---------------- simulation step (fixed dt) ---------------- */

  function step(dt) {
    G.time += dt;
    var nt = online() ? Net.tod() : null;
    if (nt !== null) G.tod = nt;
    else {
      var warp = typeof Cheats !== 'undefined' ? Cheats.timeScale : 1;
      G.tod = (G.tod + dt * warp / CFG.DAY_LENGTH) % 1;
    }
    var i, c;
    if (online()) { Net.preStep(dt, Player.p); applyNetHits(); }

    for (i = 0; i < locals.length; i++) {
      c = locals[i];
      c.update(dt, G);
      if (c.wantsEnter()) c.tryEnterExit(G);
    }

    Vehicles.update(dt, G);
    for (i = 0; i < locals.length; i++) {
      var p = locals[i].p;
      if (p.inCar) { p.x = p.inCar.x; p.y = p.inCar.y; }       // missions / police / HUD see the car
    }
    carHitsPlayers(dt);
    NPC.update(dt);
    Police.update(dt, G);
    Missions.update(dt, G);
    if (online()) Net.postStep(dt, Player.p);

    // siren audio follows the chase
    if (typeof AudioSys !== 'undefined' && AudioSys.setSiren) {
      var chasing = false;
      if (Police.getStars() > 0) for (i = 0; i < locals.length; i++) if (Police.canSee(locals[i].p)) chasing = true;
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

    // busted / wasted, per player
    var who = Police.takeBusted ? Police.takeBusted() : null;
    if (who && who.ctrl && !who.ctrl.seq && who.alive) doBusted(who.ctrl);
    for (i = 0; i < locals.length; i++) {
      c = locals[i];
      if (!c.seq && !c.p.alive) doWasted(c);
      if (c.seq) { c.seq.t += dt; if (c.seq.t > 3.2) respawn(c); }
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

  function hurtOf(p) {
    var hp = p.hp, hurt = Math.max(0, p.hurtFlash || 0) * 0.8;
    if (hp < 30 && hp > 0) hurt = Math.max(hurt, (0.18 + 0.12 * Math.sin(G.time * 5)) * (1 - hp / 30));
    return hurt;
  }

  var drawList = [], rviews = [], hviews = [];
  function render() {
    var inGame = G.state === 'playing' || G.state === 'paused';
    var i;
    drawList.length = 0; rviews.length = 0; hviews.length = 0;
    if (inGame) {
      for (i = 0; i < locals.length; i++) drawList.push(locals[i].p);
      if (online()) for (i = 0; i < Net.list.length; i++) if (Net.list[i].seen) drawList.push(Net.list[i]);
      for (i = 0; i < views.length; i++) {
        var v = views[i], c = v.ctrl, seq = c.seq;
        var rv = v.rv;
        rv.cam = v.cam; rv.rect = v.rect; rv.hurt = hurtOf(c.p); rv.desat = seq ? Math.min(0.85, seq.t * 1.5) : 0;
        rviews.push(rv);
        var hv = v.hv;
        hv.x = v.x; hv.y = v.y; hv.w = v.w; hv.h = v.h; hv.ctrl = c; hv.cam = v.cam; hv.seq = seq;
        hv.label = views.length > 1 ? c.p.name : ''; hv.others = api.othersFor(c);
        hviews.push(hv);
      }
    }
    Render.frame({
      tod: inGame ? G.tod : titleTod,
      peds: NPC.list,
      cars: Vehicles.list,
      players: drawList,
      markers: inGame ? Missions.getMarkers() : [],
      views: inGame ? rviews : null
    });
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, viewW, viewH);
    if (inGame) Hud.draw(G, viewW, viewH, hviews);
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
    layoutViews();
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
  function eachPerson(fn, a, b) {
    for (var i = 0; i < locals.length; i++) fn(locals[i].p, 'angle', a, b);
    if (typeof Net !== 'undefined') for (var j = 0; j < Net.list.length; j++) fn(Net.list[j], 'angle', a, b);
  }
  function snapState() {
    var i, L;
    eachPerson(snapOne);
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
    eachPerson(blendOne, k);
    L = Vehicles.list; for (i = 0; i < L.length; i++) blendOne(L[i], 'angle', k);
    L = NPC.list; for (i = 0; i < L.length; i++) blendOne(L[i], 'dir', k);
  }
  function restoreState() {
    if (!interpOn) return;
    interpOn = false;
    var i, L;
    eachPerson(restoreOne);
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

    var inGame = G.state === 'playing' || G.state === 'paused';
    // frame-level input (edge-triggered, runs once per rendered frame)
    if (G.state !== 'title') {
      if (Input.toggleFps()) Hud.toggleFps();
      if (Input.toggleMinimap()) Hud.toggleMinimap();
    }
    var pausePressed = Input.pause();
    for (var pi = 0; pi < locals.length; pi++) {
      var pd = locals[pi].pad;
      if (pd && pd.pausePressed && pd.pausePressed()) pausePressed = true;
    }
    if (pausePressed && inGame) setPaused(G.state === 'playing');
    if (inGame && Input.wasPressed('Escape')) {
      if (G.state === 'playing') setPaused(true);
      else quitToTitle();
    }
    if (G.state === 'playing' && online() && !Net.isChatOpen() && Input.wasPressed('Enter')) Net.openChat();

    var ranStep = false;
    if (G.state === 'title' || G.state === 'starting') {
      if (G.state === 'title') titleTod = Title.update(dt);
      acc += dt;
      var ts = 0;
      while (acc >= CFG.FIXED_DT && ts < 3) { snapState(); stepTitle(CFG.FIXED_DT); acc -= CFG.FIXED_DT; ts++; }
      if (ts === 3) acc = 0;
    } else if (typeof Cheats !== 'undefined' && Cheats.isOpen()) {
      // cheat console open: the world holds still (acc is kept, so the
      // interpolated pose does not jump back a step)
    } else if (G.state === 'playing' || (G.state === 'paused' && online())) {
      // fixed-step simulation (online the city keeps going behind the pause menu)
      acc += dt;
      var steps = 0;
      while (acc >= CFG.FIXED_DT && steps < 5) {
        snapState();
        step(CFG.FIXED_DT);
        acc -= CFG.FIXED_DT;
        steps++;
      }
      if (steps === 5) acc = 0;  // spiral-of-death guard
      ranStep = steps > 0;
    }

    // draw the world between the last two simulation steps
    blendState(Math.max(0, Math.min(1, acc / CFG.FIXED_DT)));

    // cameras: once per rendered frame (mouse look stays smooth at any frame rate)
    if (G.state === 'playing') {
      for (var vi = 0; vi < views.length; vi++) {
        var v = views[vi], pad = v.ctrl.pad || Input.pad('all');
        if (pad.cameraCycle()) v.cam.cycle();
        var wh = pad.wheel();
        if (wh) v.cam.zoomBy(wh);
        v.cam.update(dt, v.ctrl.p, pad);
      }
    } else if (Input.mouseDelta) Input.mouseDelta();

    if (G.state !== 'paused' || online()) Render.update(dt, Vehicles.list);
    render();
    restoreState();
    // Edge presses (E, punch...) are read by the simulation: on a fast screen a
    // frame may run no step, so keep them for the next frame that does.
    if (ranStep || G.state !== 'playing') Input.endFrame();
  }

  // Debug/test hooks: run exactly one frame with a fixed dt (seconds), start a
  // mode, set up the local players without the DOM, run one simulation step.
  api._frame = function (dt) { frame(dt || 1 / 60); };
  api._start = function (mode) { startGame(mode || 'new'); };
  api._setup = function (mode) { setupLocals(mode || 'single'); G.state = 'playing'; };
  api._teardown = function () { teardownLocals(); G.state = 'title'; };
  api._step = function (dt) { step(dt || CFG.FIXED_DT); };
  api.locals = function () { return locals; };

  api.init = function () {
    canvas = document.getElementById('game');
    hud = document.getElementById('hud');
    if (!canvas || !hud) return;
    ctx = hud.getContext('2d');
    G.player = Player.p;
    G.players = [Player.p];
    locals = [Player];

    World.generate(CFG.SEED);
    resize();
    if (Render.init) Render.init();
    if (Render.failed && Render.failed()) return;
    canvas.addEventListener('click', function () { if (G.state === 'playing') lockPointer(); });
    document.addEventListener('pointerlockchange', function () {
      // the browser releases the pointer on Esc: treat that as a pause, like a console game
      // (not when Esc just closed the chat box)
      var chatting = typeof Net !== 'undefined' && (Net.isChatOpen() || Net.now() - Net.chatClosedAt() < 400);
      if (!document.pointerLockElement && G.state === 'playing' && wasLocked && !chatting) setPaused(true);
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

    Title.init(function (act, opts, onStatus) {
      if (act === 'online') api.connectOnline(opts, onStatus);
      else startGame(act);
    });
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
