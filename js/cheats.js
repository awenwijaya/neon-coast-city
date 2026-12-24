'use strict';
/* NEON COAST CITY - cheat console. Global Cheats.
   Press ` (backtick) or T while playing, type a code, press Enter.
   The game freezes while the console is open so typing never drives the car.
   All codes are original to this game. */
var Cheats = (function () {
  var api = {};
  var open = false, box = null, input = null, G = null, enabled = true;
  var hist = [];
  api.god = false;
  api.timeScale = 1;

  function toast(t) { if (typeof Hud !== 'undefined' && Hud.toast) Hud.toast(t, 3.5); }
  function ding() { if (typeof AudioSys !== 'undefined' && AudioSys.pickup) AudioSys.pickup(); }
  function pl() { return Player.p; }

  // A free spot for a new car next to the player (prefers road, never inside buildings).
  function carSpot() {
    var p = pl(), base = p.inCar ? p.inCar.angle : p.angle;
    // on foot: within the 52-unit reach of E; in a car: clear of the car itself
    var tries = [[36, 0], [40, 0.7], [40, -0.7], [38, 1.57], [38, -1.57], [44, 3.14], [48, 0]];
    var extra = p.inCar ? 45 : 0;
    for (var i = 0; i < tries.length; i++) {
      var a = base + tries[i][1], d = tries[i][0] + extra;
      var x = p.x + Math.cos(a) * d, y = p.y + Math.sin(a) * d;
      if (World.isSolidPx(x, y) || World.isSolidPx(x + 20, y) || World.isSolidPx(x - 20, y) ||
          World.isSolidPx(x, y + 20) || World.isSolidPx(x, y - 20)) continue;
      if (Vehicles.nearestCar(x, y, 34)) continue;
      return { x: x, y: y, a: base + Math.PI / 2 };
    }
    return null;
  }

  function spawn(type, label) {
    var s = carSpot();
    if (!s) return 'No room here for a ' + label;
    var c = Vehicles.spawnCar(type, s.x, s.y, s.a, type === 'police' ? { isPolice: true } : {});
    if (!c) return 'Too many cars around';
    c.isTraffic = false; c.ai = null; c.driver = null;
    return label + ' delivered';
  }

  function teleport(x, y) {
    var p = pl(), wp = World.nearestWalkable(x, y);
    if (p.inCar) { p.inCar.x = wp.x; p.inCar.y = wp.y; p.inCar.vx = 0; p.inCar.vy = 0; p.inCar.speed = 0; }
    p.x = wp.x; p.y = wp.y;
    Camera.snapTo(wp.x, wp.y);
  }

  var CODES = {
    FULLHEAL: { d: 'full health + repair', f: function () {
      var p = pl(); p.hp = CFG.PLAYER.MAXHP;
      if (p.inCar) { p.inCar.hp = p.inCar.maxHp; p.inCar.smoke = 0; }
      return 'Health restored';
    } },
    BIGBANK: { d: '+$100,000', f: function () { G.cash += 100000; return '+$100,000'; } },
    CLEANSLATE: { d: 'clear wanted level', f: function () {
      if (Police.clearWanted) Police.clearWanted(); return 'Wanted level cleared';
    } },
    HEATWAVE: { d: 'wanted level +2', f: function () {
      var th = CFG.WANTED.STAR_THRESH, s = Math.min(5, Police.getStars() + 2);
      Police.addHeat(Math.max(0.1, th[s] - Police.getHeat() + 0.1));
      return 'Wanted level raised';
    } },
    TOUGHSKIN: { d: 'invincible on/off', f: function () {
      api.god = !api.god; pl().god = api.god;
      return 'Invincibility ' + (api.god ? 'ON' : 'OFF');
    } },
    ZOOMZOOM: { d: 'sports car', f: function () { return spawn('sports', 'Sports car'); } },
    CITYCAR: { d: 'compact car', f: function () { return spawn('compact', 'Compact car'); } },
    HEAVYLOAD: { d: 'box truck', f: function () { return spawn('truck', 'Box truck'); } },
    SIRENSONG: { d: 'police cruiser', f: function () { return spawn('police', 'Police cruiser'); } },
    NITRO: { d: 'car boost on/off', f: function () {
      var c = pl().inCar;
      if (!c) return 'Get in a car first';
      c.boost = c.boost > 1 ? 1 : 1.6;
      return 'Nitro ' + (c.boost > 1 ? 'ON' : 'OFF');
    } },
    QUICKFEET: { d: 'fast running on/off', f: function () {
      var p = pl(); p.speedMul = p.speedMul > 1 ? 1 : 1.8;
      return 'Quick feet ' + (p.speedMul > 1 ? 'ON' : 'OFF');
    } },
    KABOOM: { d: 'blow up nearby cars', f: function () {
      var p = pl(), n = 0, cars = Vehicles.list;
      for (var i = 0; i < cars.length; i++) {
        var c = cars[i];
        if (!c.active || c === p.inCar || c.hp <= 0) continue;
        if (U.dist(c.x, c.y, p.x, p.y) > 480) continue;
        Vehicles.damage(c, c.hp + 1); n++;
      }
      return n ? n + ' cars destroyed' : 'No cars nearby';
    } },
    HIGHNOON: { d: 'time 12:00', f: function () { G.tod = 0.5; return 'Time set to 12:00'; } },
    GOLDENHOUR: { d: 'time 17:20', f: function () { G.tod = 0.722; return 'Time set to golden hour'; } },
    MIDNIGHT: { d: 'time 23:00', f: function () { G.tod = 0.958; return 'Time set to 23:00'; } },
    TIMEWARP: { d: 'fast clock on/off', f: function () {
      api.timeScale = api.timeScale > 1 ? 1 : 12;
      return 'Time warp ' + (api.timeScale > 1 ? 'ON' : 'OFF');
    } },
    BEACHDAY: { d: 'teleport to the beach', f: function () { var s = World.getSpawn(); teleport(s.x - 7.5 * CFG.TILE, s.y); return 'Welcome to Kuta beach'; } },
    DOWNTOWN: { d: 'teleport downtown', f: function () { var c = World.getHospital(); teleport(c.x, c.y); return 'Welcome to Denpasar'; } },
    CHEATLIST: { d: 'show every code', f: function () { return api.list().map(function (c) { return c[0]; }).join('  '); } }
  };

  api.list = function () {
    var out = [];
    for (var k in CODES) out.push([k, CODES[k].d]);
    return out;
  };

  // Runs a code; returns the message (also used by tests and the console).
  api.run = function (code) {
    var k = String(code || '').toUpperCase().replace(/[^A-Z]/g, '');
    var c = CODES[k];
    if (!c) return null;
    var msg = c.f();
    hist.unshift(k); if (hist.length > 8) hist.pop();
    return msg;
  };

  function build() {
    if (box || typeof document === 'undefined') return;
    box = document.createElement('div');
    box.id = 'cheat';
    box.className = 'hidden';
    box.innerHTML = '<span class="cheat-label">CHEAT</span><input id="cheat-input" type="text" maxlength="24" ' +
                    'autocomplete="off" spellcheck="false" placeholder="type a code, Enter">';
    document.body.appendChild(box);
    input = box.querySelector('input');
    input.addEventListener('keydown', function (e) {
      e.stopPropagation();
      if (e.key === 'Enter') {
        var v = input.value;
        var msg = api.run(v);
        if (msg) { toast('Cheat activated: ' + msg); ding(); }
        else if (v.trim()) toast('Unknown code "' + v.trim().toUpperCase() + '"');
        close();
      } else if (e.key === 'Escape') { close(); }
      else if (e.key === 'ArrowUp' && hist.length) { input.value = hist[0]; e.preventDefault(); }
    });
    input.addEventListener('keyup', function (e) { e.stopPropagation(); });
  }

  function openBox() {
    build();
    if (!box) return;
    open = true;
    if (typeof Input !== 'undefined' && Input.releaseAll) Input.releaseAll();
    box.className = '';
    input.value = '';
    if (document.pointerLockElement && document.exitPointerLock) document.exitPointerLock();
    setTimeout(function () { input.focus(); }, 0);
  }
  function close() {
    open = false;
    if (box) box.className = 'hidden';
    if (input) input.blur();
    var c = document.getElementById('game');
    if (c && c.requestPointerLock) { try { var r = c.requestPointerLock(); if (r && r.catch) r.catch(function () {}); } catch (e) { /* ignore */ } }
  }

  api.init = function (game) {
    G = game;
    if (typeof window === 'undefined' || !window.addEventListener) return;
    window.addEventListener('keydown', function (e) {
      if (open || !enabled || !G || G.state !== 'playing') return;
      if (e.code === 'Backquote' || e.code === 'KeyT') { e.preventDefault(); openBox(); }
    });
  };
  api.isOpen = function () { return open; };
  // Online play turns the console off (codes would only change your own screen, unfairly).
  api.setEnabled = function (on) { enabled = !!on; if (!enabled && open) close(); };
  api.update = function () {};

  return api;
})();
