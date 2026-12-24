'use strict';
/* NEON COAST CITY - wanted level + police. Global Police.
   Heat rises from crimes, converts to stars (0-5). Cops spawn off-screen,
   chase and ram; roadblocks appear at 3+ stars. Heat decays once you are
   out of police sight for a while. Busted = caught on foot. */
var Police = (function () {
  var api = {};
  var heat = 0;
  var stars = 0;
  var time = 0;
  var lastCrimeT = -999;
  var lastSeenT = -999;
  var spawnT = 0;
  var bustedT = 0;
  var bustedFlag = false;
  var rng = null;
  var roadblocks = [];   // parked cop cars used as roadblocks

  // CFG.WANTED.STAR_THRESH has 6 entries; index = star level (heat >= thresh[i]).
  function starsFromHeat(h) {
    var th = CFG.WANTED.STAR_THRESH;
    var s = 0;
    for (var i = 0; i < th.length; i++) if (h >= th[i]) s = i;
    return s;
  }

  api.addHeat = function (n) {
    heat = Math.min(16, heat + n);
    lastCrimeT = time;
    var ns = starsFromHeat(heat);
    if (ns > stars) {
      stars = ns;
      if (typeof AudioSys !== 'undefined' && AudioSys.star) AudioSys.star();
    } else {
      stars = ns;
    }
  };

  api.getStars = function () { return stars; };
  // Cheat: forget every crime (cops already on the road give up on their own).
  api.clearWanted = function () {
    heat = 0; stars = 0; lastCrimeT = -999; bustedT = 0; bustedFlag = false;
    clearRoadblocks();
  };
  api.getHeat = function () { return heat; };
  api.isBusted = function () { return bustedFlag; };

  api.consumeBusted = function () {
    var b = bustedFlag;
    bustedFlag = false;
    bustedT = 0;
    return b;
  };

  // Any cop car close enough to "see" the player (drives star flicker + decay)
  api.canSee = function (player) {
    var cars = Vehicles.list;
    for (var i = 0; i < cars.length; i++) {
      var c = cars[i];
      if (!c.active || !c.isPolice || c.hp <= 0) continue;
      if (U.dist2(c.x, c.y, player.x, player.y) < 340 * 340) return true;
    }
    return false;
  };

  function activeCops() {
    var n = 0;
    var cars = Vehicles.list;
    for (var i = 0; i < cars.length; i++) {
      var c = cars[i];
      if (c.active && c.isPolice && c.hp > 0 && c.ai && c.ai.kind === 'police') n++;
    }
    return n;
  }

  function offScreen(x, y) {
    var v = Camera.viewRect(220);
    if (Camera.inView && Camera.inView(x, y, 2600)) return false;
    return x < v.left || x > v.right || y < v.top || y > v.bottom;
  }

  function copAI(car, dt, G) {
    var pl = G.player;
    var tx = pl.inCar ? pl.inCar.x : pl.x;
    var ty = pl.inCar ? pl.inCar.y : pl.y;
    var d = U.dist(car.x, car.y, tx, ty);
    var desired = U.angleTo(car.x, car.y, tx, ty);
    var diff = U.angleDiff(car.angle, desired);
    car.steerInput = U.clamp(diff * 2.2, -1, 1);

    // obstacle avoidance unless close enough to ram
    if (d > 130) {
      var px = car.x + Math.cos(car.angle) * 46;
      var py = car.y + Math.sin(car.angle) * 46;
      if (World.isSolidPx(px, py)) {
        car.steerInput = U.clamp(car.steerInput + (car._id % 2 ? 0.9 : -0.9), -1, 1);
        car.throttle = 0.45;
      } else {
        car.throttle = 1;
      }
    } else {
      car.throttle = 1; // ram
    }

    // stuck recovery: reverse out briefly
    if (Math.abs(car.speed) < 18 && car.throttle > 0.4) car.stuck += dt;
    else car.stuck = 0;
    if (car.stuck > 2.2) { car.revT = 0.9; car.stuck = 0; }
    if (car.revT > 0) {
      car.revT -= dt;
      car.throttle = -1;
      car.steerInput = -car.steerInput;
    }
  }

  function roadblockAI(car) {
    car.throttle = 0;
    car.steerInput = 0;
    car.handbrake = true;
  }

  // Spawn a single chasing cop car (used by spawnCop and the GETAWAY mission).
  api.spawnChaser = function (x, y, angle) {
    return Vehicles.spawnCar('police', x, y, angle || 0, {
      isPolice: true,
      ai: { kind: 'police', update: copAI }
    });
  };

  function spawnCop(player) {
    var nodes = World.getNodes();
    var best = null, bestD = -1;
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      var d = U.dist(n.x, n.y, player.x, player.y);
      if (d < 650 || d > 1300) continue;
      if (!offScreen(n.x, n.y)) continue;
      // prefer nodes far from other cops (spread the chase)
      var score = d + (i % 7) * 30;
      if (score > bestD) { bestD = score; best = n; }
    }
    if (!best) return;
    var ang = U.angleTo(best.x, best.y, player.x, player.y);
    Vehicles.spawnCar('police', best.x, best.y, ang, {
      isPolice: true,
      ai: { kind: 'police', update: copAI }
    });
  }

  function spawnRoadblock(player) {
    if (roadblocks.length >= 2) return;
    var nodes = World.getNodes();
    var headA = player.inCar ? player.inCar.angle : player.angle;
    var best = null, bestD = -1;
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      var d = U.dist(n.x, n.y, player.x, player.y);
      if (d < 420 || d > 800) continue;
      if (!offScreen(n.x, n.y)) continue;
      // roughly ahead of the player's heading
      var a = U.angleTo(player.x, player.y, n.x, n.y);
      var ahead = Math.abs(U.angleDiff(headA, a));
      if (ahead > 1.1) continue;
      if (d > bestD) { bestD = d; best = n; }
    }
    if (!best) return;
    // park perpendicular to the road direction
    var roadA = U.angleTo(best.x, best.y, player.x, player.y);
    var c = Vehicles.spawnCar('police', best.x, best.y, roadA + Math.PI / 2, {
      isPolice: true,
      ai: { kind: 'roadblock', update: roadblockAI }
    });
    if (c) { c.throttle = 0; c.speed = 0; roadblocks.push(c); }
  }

  function clearRoadblocks() {
    for (var i = 0; i < roadblocks.length; i++) {
      var c = roadblocks[i];
      if (c.active) { c.active = false; }
    }
    roadblocks.length = 0;
  }

  api.update = function (dt, G) {
    time += dt;
    var player = G.player;
    var cars = Vehicles.list;
    var i;

    // heat decay: only after DECAY_DELAY without a crime AND out of sight
    var seen = api.canSee(player);
    if (seen) lastSeenT = time;
    if (!seen && time - lastCrimeT > CFG.WANTED.DECAY_DELAY) {
      heat = Math.max(0, heat - CFG.WANTED.DECAY_RATE * dt);
      var ns = starsFromHeat(heat);
      if (ns !== stars) stars = ns;
    }

    // spawn / cull cop cars to match the star level
    var maxCops = CFG.WANTED.MAX_COPS[stars] || 0;
    var want = stars === 0 ? 0 : Math.min(maxCops, stars + 1);
    spawnT -= dt;
    if (spawnT <= 0) {
      spawnT = 1.3;
      if (activeCops() < want) spawnCop(player);
    }
    if (stars === 0 && activeCops() > 0) {
      // chase over: cops give up and despawn off-screen
      var cars = Vehicles.list;
      for (var i = 0; i < cars.length; i++) {
        var c = cars[i];
        if (c.active && c.isPolice && c.hp > 0 &&
            U.dist2(c.x, c.y, player.x, player.y) > 900 * 900) {
          c.active = false;
        }
      }
    }

    // roadblocks at high stars
    if (stars >= CFG.WANTED.ROADBLOCK_AT) {
      spawnRoadblock(player);
    } else if (roadblocks.length) {
      clearRoadblocks();
    }
    // drop dead roadblocks
    for (i = roadblocks.length - 1; i >= 0; i--) {
      if (!roadblocks[i].active || roadblocks[i].hp <= 0) roadblocks.splice(i, 1);
    }

    // BUSTED: on foot, grabbed by a cop
    if (!player.inCar && player.hp > 0) {
      var grabbed = false;
      for (i = 0; i < cars.length; i++) {
        var k = cars[i];
        if (!k.active || !k.isPolice || k.hp <= 0) continue;
        if (U.dist2(k.x, k.y, player.x, player.y) < 42 * 42) { grabbed = true; break; }
      }
      if (grabbed) bustedT += dt; else bustedT = 0;
      if (bustedT > 0.7 && !bustedFlag) {
        bustedFlag = true;
        if (typeof AudioSys !== 'undefined') {
          if (AudioSys.busted) AudioSys.busted();
          if (AudioSys.setSiren) AudioSys.setSiren(0);
        }
      }
    } else {
      bustedT = 0;
    }
  };

  api.init = function (rngFn) {
    rng = rngFn || U.makeRNG(CFG.SEED ^ 0x9e3779b9);
    heat = 0; stars = 0; time = 0;
    lastCrimeT = -999; lastSeenT = -999;
    spawnT = 0; bustedT = 0; bustedFlag = false;
    roadblocks.length = 0;
  };

  // Called on respawn: wipe heat and every cop car.
  api.reset = function () {
    heat = 0; stars = 0;
    lastCrimeT = -999; lastSeenT = -999;
    bustedT = 0; bustedFlag = false;
    clearRoadblocks();
    var cars = Vehicles.list;
    for (var i = 0; i < cars.length; i++) {
      var c = cars[i];
      if (c.active && c.isPolice) c.active = false;
    }
  };

  return api;
})();

if (typeof module !== 'undefined' && module.exports) { module.exports = Police; }