'use strict';
/* NEON COAST CITY - the five story missions. Global Missions.
   Pure state machine: idle -> active -> done. Markers/objectives are exposed
   for the HUD and game.js to draw. Missions unlock in order; rewards come
   from CFG.MISSION_CASH. Start a mission by lingering on its start marker. */
var Missions = (function () {
  var api = {};

  var DEFS = [
    { name: 'DELIVERY RUN',     time: 45,  kind: 'checkpoints', n: 3,
      brief: 'Hit all 3 checkpoints before time runs out.' },
    { name: 'STREET SWEEP',     time: 120, kind: 'sweep',       n: 5,
      brief: 'Wreck all 5 marked cars.' },
    { name: 'GRAND THEFT AUTO', time: 150, kind: 'gta',         n: 1,
      brief: 'Steal the marked car and deliver it to the garage.' },
    { name: 'GETAWAY',          time: 30,  kind: 'escape',      n: 2,
      brief: 'Outrun the cops for 30 seconds. Do not get busted.' },
    { name: "KINGPIN'S RIDE",   time: 60,  kind: 'kingpin',     n: 4,
      brief: 'Survive 60 seconds at 4 stars.' }
  ];

  var state = 'idle';            // idle | active | done
  var completed = [false, false, false, false, false];
  var unlocked = 0;              // first mission not yet completed
  var active = null;             // runtime data for the current mission
  var lastResult = null;         // {success, mission, cash, text}
  var markers = [];              // [{x, y, r, color}] rebuilt each frame
  var starts = [];               // start marker per mission {x, y}
  var rng = null;
  var dwellT = 0;

  api.list = DEFS;
  api.getState = function () { return state; };
  api.getActiveIndex = function () { return active ? active.index : -1; };
  api.getObjective = function () { return objectiveText(); };
  api.timeLeft = function () { return active ? Math.max(0, active.t) : 0; };
  api.getMarkers = function () { return markers; };
  api.getStarts = function () { return starts; };
  api.isCompleted = function (i) { return completed[i]; };
  api.allDone = function () { return unlocked >= DEFS.length; };

  /* ---------------- setup ---------------- */

  function pickNode(fromX, fromY, minD, maxD, taken) {
    var nodes = World.getNodes();
    var best = null, bestScore = -1;
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      var d = U.dist(n.x, n.y, fromX, fromY);
      if (d < minD || d > maxD) continue;
      var ok = true;
      for (var j = 0; j < taken.length; j++) {
        if (U.dist2(n.x, n.y, taken[j].x, taken[j].y) < 380 * 380) { ok = false; break; }
      }
      if (!ok) continue;
      var score = rng() * 1000 + d * 0.1;
      if (score > bestScore) { bestScore = score; best = n; }
    }
    return best;
  }

  api.init = function () {
    rng = U.makeRNG(CFG.SEED ^ 0x31da);
    state = 'idle';
    completed = [false, false, false, false, false];
    unlocked = 0;
    active = null;
    lastResult = null;
    markers = [];
    starts = [];
    dwellT = 0;

    var spawn = World.getSpawn();
    var taken = [];
    for (var i = 0; i < DEFS.length; i++) {
      var n = pickNode(spawn.x, spawn.y, 420, 4000, taken) ||
              World.getNodes()[Math.floor(rng() * World.getNodes().length)];
      starts.push({ x: n.x, y: n.y });
      taken.push(n);
    }
  };

  api.reset = function () { api.init(); };

  /* ---------------- mission lifecycle ---------------- */

  function begin(index, G) {
    var def = DEFS[index];
    active = {
      index: index, def: def, t: def.time,
      cps: [], cpIndex: 0,
      targets: [], killed: 0,
      car: null, garage: null,
      chasers: [],
      started: 0
    };
    var s = starts[index];

    if (def.kind === 'checkpoints') {
      var taken = [s];
      for (var i = 0; i < def.n; i++) {
        var n = pickNode(s.x, s.y, 350, 1600, taken);
        if (!n) n = World.getNodes()[Math.floor(rng() * World.getNodes().length)];
        active.cps.push({ x: n.x, y: n.y });
        taken.push(n);
      }
    } else if (def.kind === 'sweep') {
      var takenS = [s];
      for (i = 0; i < def.n; i++) {
        var ns = pickNode(s.x, s.y, 260, 1500, takenS);
        if (!ns) continue;
        var car = Vehicles.spawnCar('sedan', ns.x, ns.y, rng() * Math.PI * 2, {});
        if (car) {
          car.color = ['#ff2d95', '#00e5ff', '#39ff14', '#b026ff', '#ffd166'][i % 5];
          car.m = { target: true, dead: false };
          active.targets.push(car);
          takenS.push(ns);
        }
      }
    } else if (def.kind === 'gta') {
      var nc = pickNode(s.x, s.y, 500, 1800, [s]);
      if (!nc) nc = World.getNodes()[Math.floor(rng() * World.getNodes().length)];
      active.car = Vehicles.spawnCar('sports', nc.x, nc.y, rng() * Math.PI * 2, {});
      if (active.car) {
        active.car.color = '#ff2d95';
        active.car.m = { missionCar: true };
      }
      var ng = pickNode(nc.x, nc.y, 500, 1800, [s, nc]);
      if (!ng) ng = World.getNodes()[Math.floor(rng() * World.getNodes().length)];
      active.garage = { x: ng.x, y: ng.y };
    } else if (def.kind === 'escape') {
      for (i = 0; i < def.n; i++) {
        var a = rng() * Math.PI * 2;
        var cx = s.x + Math.cos(a) * 560, cy = s.y + Math.sin(a) * 560;
        var w = World.nearestWalkable(cx, cy);
        if (typeof Police !== 'undefined' && Police.spawnChaser) {
          active.chasers.push(Police.spawnChaser(w.x, w.y, U.angleTo(w.x, w.y, s.x, s.y)));
        }
      }
    } else if (def.kind === 'kingpin') {
      // force the wanted level up to 4 stars
      if (typeof Police !== 'undefined') {
        var need = CFG.WANTED.STAR_THRESH[4] + 0.5 - Police.getHeat();
        if (need > 0) Police.addHeat(need);
      }
    }

    state = 'active';
    dwellT = 0;
    if (typeof AudioSys !== 'undefined' && AudioSys.star) AudioSys.star();
  }

  function finish(success) {
    var index = active.index;
    var def = DEFS[index];
    // cleanup mission cars that are no longer needed
    var i;
    if (def.kind === 'sweep') {
      for (i = 0; i < active.targets.length; i++) {
        var tc = active.targets[i];
        if (tc.active && tc.hp > 0 && !tc.m.dead) tc.active = false;
      }
    }
    if (def.kind === 'escape') {
      for (i = 0; i < active.chasers.length; i++) {
        var ch = active.chasers[i];
        if (ch && ch.active) ch.active = false;
      }
    }

    if (success) {
      completed[index] = true;
      if (index === unlocked) unlocked = index + 1;
      lastResult = {
        success: true, mission: index, cash: CFG.MISSION_CASH[index],
        text: def.name + ' COMPLETE  +$' + CFG.MISSION_CASH[index]
      };
      if (typeof AudioSys !== 'undefined' && AudioSys.money) AudioSys.money();
    } else {
      lastResult = {
        success: false, mission: index, cash: 0,
        text: def.name + ' FAILED'
      };
      if (typeof AudioSys !== 'undefined' && AudioSys.fail) AudioSys.fail();
    }
    active = null;
    state = 'done';
    markers = [];
  }

  api.takeResult = function () { return lastResult; };
  api._debug = function () { return active; };  // test hook: live mission state
  api.getCompleted = function () { return completed.slice(); };
  api.restore = function (arr) {
    if (!arr || !arr.length) return;
    for (var i = 0; i < arr.length && i < completed.length; i++) completed[i] = !!arr[i];
    unlocked = 0;
    while (unlocked < completed.length && completed[unlocked]) unlocked++;
  };
  api.dismissResult = function () {
    lastResult = null;
    if (state === 'done') state = 'idle';
  };

  /* ---------------- per-frame ---------------- */

  function objectiveText() {
    if (state === 'done' && lastResult) return lastResult.text;
    if (state === 'active' && active) {
      var d = active.def;
      var extra = '';
      if (d.kind === 'checkpoints') extra = ' (' + active.cpIndex + '/' + d.n + ')';
      if (d.kind === 'sweep') extra = ' (' + active.killed + '/' + d.n + ')';
      if (d.kind === 'escape' || d.kind === 'kingpin') {
        extra = ' (' + Math.ceil(Math.max(0, d.time - active.t)) + 's)';
      }
      return d.name + extra + ' - ' + Math.ceil(active.t) + 's';
    }
    if (!api.allDone()) {
      return DEFS[unlocked].name + ': drive to the marker';
    }
    return 'All missions complete - free roam';
  }

  // Split screen: either player can start a job, hit a checkpoint or deliver the car.
  function crew(G) { return G.players && G.players.length ? G.players : [G.player]; }
  function anyNear(G, x, y, r) {
    var L = crew(G);
    for (var i = 0; i < L.length; i++) {
      var p = L[i];
      if (p && !p.frozen && p.hp > 0 && U.dist2(p.x, p.y, x, y) < r * r) return true;
    }
    return false;
  }

  api.update = function (dt, G) {
    markers.length = 0;

    if (state === 'done') return;

    if (state === 'idle') {
      if (api.allDone()) return;
      var s = starts[unlocked];
      markers.push({ x: s.x, y: s.y, r: 46, color: '#00e5ff' });
      if (anyNear(G, s.x, s.y, 46)) {
        dwellT += dt;
        if (dwellT > 0.6) begin(unlocked, G);
      } else {
        dwellT = 0;
      }
      return;
    }

    // --- active ---
    var def = active.def;
    var i;

    if (def.kind === 'checkpoints') {
      var cp = active.cps[active.cpIndex];
      if (cp) {
        if (anyNear(G, cp.x, cp.y, 46)) {
          active.cpIndex++;
          if (typeof AudioSys !== 'undefined' && AudioSys.pickup) AudioSys.pickup();
          if (active.cpIndex >= def.n) { finish(true); return; }
          cp = active.cps[active.cpIndex];
        }
        // push the CURRENT (possibly just-advanced) checkpoint marker
        if (cp) markers.push({ x: cp.x, y: cp.y, r: 42, color: '#00e5ff' });
      }
      active.t -= dt;
      if (active.t <= 0) { finish(false); return; }
      return;
    }

    if (def.kind === 'sweep') {
      for (i = 0; i < active.targets.length; i++) {
        var tc = active.targets[i];
        if (!tc.m || tc.m.dead) continue;
        if (!tc.active || tc.hp <= 0) {
          tc.m.dead = true;
          active.killed++;
          if (typeof AudioSys !== 'undefined' && AudioSys.pickup) AudioSys.pickup();
        } else {
          markers.push({ x: tc.x, y: tc.y, r: 40, color: '#ff2d95' });
        }
      }
      if (active.killed >= def.n) { finish(true); return; }
      active.t -= dt;
      if (active.t <= 0) { finish(false); return; }
      return;
    }

    if (def.kind === 'gta') {
      var mc = active.car;
      if (!mc || !mc.active || mc.hp <= 0) { finish(false); return; }
      markers.push({ x: mc.x, y: mc.y, r: 40, color: '#ff2d95' });
      markers.push({ x: active.garage.x, y: active.garage.y, r: 46, color: '#39ff14' });
      var L = crew(G), delivered = false;
      for (i = 0; i < L.length; i++) {
        if (L[i] && L[i].inCar === mc &&
            U.dist2(L[i].x, L[i].y, active.garage.x, active.garage.y) < 70 * 70) delivered = true;
      }
      if (delivered) { finish(true); return; }
      active.t -= dt;
      if (active.t <= 0) { finish(false); return; }
      return;
    }

    if (def.kind === 'escape' || def.kind === 'kingpin') {
      // survival missions: t counts down from def.time
      active.t -= dt;
      if (typeof Police !== 'undefined' && Police.isBusted && Police.isBusted()) {
        finish(false);
        return;
      }
      if (def.kind === 'escape') {
        for (i = 0; i < active.chasers.length; i++) {
          var ch = active.chasers[i];
          if (ch && ch.active) markers.push({ x: ch.x, y: ch.y, r: 34, color: '#4da3ff' });
        }
      }
      if (active.t <= 0) { finish(true); return; }
      return;
    }
  };

  return api;
})();

if (typeof module !== 'undefined' && module.exports) { module.exports = Missions; }