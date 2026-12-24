'use strict';
/* NEON COAST CITY - pedestrians + traffic drivers. Global NPC.
   Peds wander sidewalks/parks/beach, flee from fast cars and punches,
   get knocked down (cartoonish, no gore) and fade out, then respawn.
   Traffic drivers are ped slots attached to traffic cars (hidden while
   driving); carjacking ejects them via NPC.ejectDriver(car, G). */
var NPC = (function () {
  var api = {};
  var list = [];
  var POOL = 96;              // 52 walkers + 26 traffic drivers + slack
  var rng = null;
  var playerRef = null;       // player one (set by game.js)
  var players = [];           // every local player (split screen = 2)

  api.list = list;

  // Shirt colours (pure visuals): everyday clothing tones with a few beach brights.
  var COLORS = ['#f2f2ee', '#1f2a44', '#c0392b', '#e9c46a', '#2a9d8f', '#f4a3b5',
                '#6c757d', '#1b1b1f', '#7fb3d5', '#e76f51', '#9b8ec4', '#f7f1e3', '#3d6b4f'];

  function makePed() {
    return {
      active: false, x: 0, y: 0,
      dir: 0, speed: 26,
      state: 'walk',          // walk | flee | down
      dirT: 0, fleeT: 0,
      threatX: 0, threatY: 0,
      down: false, fade: 1, downT: 0,
      color: '#ff2d95',
      car: null,              // car being driven (traffic driver)
      hitCd: 0,               // run-over re-hit cooldown
      wanderT: 0
    };
  }

  function nextFree() {
    for (var i = 0; i < list.length; i++) if (!list[i].active && !list[i].car) return list[i];
    return null;
  }

  function farFromPlayers(x, y, minDist) {
    for (var i = 0; i < players.length; i++) {
      if (U.dist2(x, y, players[i].x, players[i].y) < minDist * minDist) return false;
    }
    return true;
  }

  function spawnWalkable(p, farFromX, farFromY, minDist) {
    var tiles = World.getTiles();
    var W = World.getWidth(), H = World.getHeight();
    for (var tries = 0; tries < 300; tries++) {
      var tx = Math.floor(rng() * W), ty = Math.floor(rng() * H);
      var t = tiles[ty * W + tx];
      if (t !== World.T.SIDEWALK && t !== World.T.PARK && t !== World.T.SAND) continue;
      var px = (tx + 0.5) * CFG.TILE, py = (ty + 0.5) * CFG.TILE;
      if (minDist && farFromX !== undefined &&
          U.dist2(px, py, farFromX, farFromY) < minDist * minDist) continue;
      if (minDist && !farFromPlayers(px, py, minDist)) continue;
      p.x = px; p.y = py;
      return true;
    }
    return false;
  }

  var ambient = false, recycleT = 0;
  api.setAmbient = function (on) { ambient = !!on; };

  // Walkable tile in a ring around (cx,cy), outside the current view.
  function spawnNear(p, cx, cy, minD, maxD) {
    var tiles = World.getTiles(), W = World.getWidth(), H = World.getHeight();
    for (var tries = 0; tries < 60; tries++) {
      var a = rng() * Math.PI * 2, d = minD + rng() * (maxD - minD);
      var px = cx + Math.cos(a) * d, py = cy + Math.sin(a) * d;
      var tx = Math.floor(px / CFG.TILE), ty = Math.floor(py / CFG.TILE);
      if (tx < 0 || ty < 0 || tx >= W || ty >= H) continue;
      var t = tiles[ty * W + tx];
      if (t !== World.T.SIDEWALK && t !== World.T.PARK && t !== World.T.SAND) continue;
      if (Camera.anyInRect(px, py, 40)) continue;
      if (Camera.anyInView(px, py, 1600)) continue;
      if (!farFromPlayers(px, py, minD * 0.9)) continue;
      p.x = (tx + 0.5) * CFG.TILE; p.y = (ty + 0.5) * CFG.TILE;
      return true;
    }
    return false;
  }

  var recycleRR = 0;
  function recyclePeds() {
    if (!players.length) return;
    for (var i = 0; i < list.length; i++) {
      var p = list[i];
      if (!p.active || p.car || p.down) continue;
      if (!farFromPlayers(p.x, p.y, 1450)) continue;
      var a = players[recycleRR++ % players.length];
      if (spawnNear(p, a.x, a.y, 480, 1150)) {
        p.state = 'walk'; p.dir = rng() * Math.PI * 2; p._lx = p.x; p._ly = p.y;
      }
    }
  }

  api.init = function (rngFn, player) {
    rng = rngFn || U.makeRNG(CFG.SEED ^ 0x9e37);
    playerRef = player || null;
    players = playerRef ? [playerRef] : [];
    list.length = 0;
    for (var i = 0; i < POOL; i++) {
      var p = makePed();
      list.push(p);
    }
    // walkers
    var spawned = 0;
    for (i = 0; i < list.length && spawned < CFG.PED_COUNT; i++) {
      var q = list[i];
      if (spawnWalkable(q, playerRef ? playerRef.x : undefined, playerRef ? playerRef.y : undefined, 200)) {
        q.active = true;
        q.state = 'walk';
        q.dir = rng() * Math.PI * 2;
        q.speed = 13 + rng() * 5;            // 1.3 - 1.8 m/s: a real walking pace
        q.color = COLORS[Math.floor(rng() * COLORS.length)];
        q.dirT = 1 + rng() * 3;
        spawned++;
      }
    }
    // traffic drivers: attach a hidden ped to every driverless traffic car
    var cars = Vehicles.list;
    for (i = 0; i < cars.length; i++) {
      var c = cars[i];
      if (c.active && c.isTraffic && !c.driver) {
        var d = nextFree();
        if (d) {
          d.car = c;
          d.active = false;      // hidden while driving
          d.state = 'walk';
          d.color = COLORS[Math.floor(rng() * COLORS.length)];
          c.driver = d;
        }
      }
    }
  };

  api.setPlayer = function (pl) { playerRef = pl; players = pl ? [pl] : []; };
  // Every local player: walkers recycle around, respawn away from and step aside for all of them.
  api.setPlayers = function (list2) {
    players = (list2 || []).slice();
    playerRef = players[0] || null;
  };

  function freePed(p) {
    if (p.car) { p.car.driver = null; p.car = null; }
    p.active = false;
    p.down = false;
    p.fade = 1;
    p.state = 'walk';
  }

  api.knockDown = function (p, vx, vy, byPlayer) {
    if (!p.active || p.down || p.car) return;
    p.state = 'down';
    p.down = true;
    p.fade = 1;
    p.downT = 2.2;
    p.kx = vx; p.ky = vy;
    if (byPlayer && typeof Police !== 'undefined' && Police.addHeat) {
      Police.addHeat(CFG.WANTED.HEAT.pedestrian);
    }
    // nearby peds panic
    api.scatter(p.x, p.y, 140);
  };

  api.scatter = function (x, y, radius) {
    for (var i = 0; i < list.length; i++) {
      var p = list[i];
      if (!p.active || p.down || p.car) continue;
      var d2 = U.dist2(p.x, p.y, x, y);
      if (d2 > radius * radius) continue;
      p.state = 'flee';
      p.fleeT = 2 + rng() * 2;
      p.threatX = x; p.threatY = y;
    }
  };

  // Melee punch: returns true if a ped was hit. Cone check in front of (x,y,angle).
  api.punchAt = function (x, y, angle, range, damage) {
    var hit = false;
    var cosA = Math.cos(angle), sinA = Math.sin(angle);
    for (var i = 0; i < list.length; i++) {
      var p = list[i];
      if (!p.active || p.down || p.car) continue;
      var dx = p.x - x, dy = p.y - y;
      var d = Math.sqrt(dx * dx + dy * dy);
      if (d > range + 8) continue;
      // must be roughly in front
      if (d > 1) {
        var dot = (dx / d) * cosA + (dy / d) * sinA;
        if (dot < 0.2) continue;
      }
      // heat for punching is added by player.js (it owns the punch event);
      // knockDown here must NOT double-add it.
      api.knockDown(p, dx * 3, dy * 3, false);
      hit = true;
    }
    if (hit && typeof AudioSys !== 'undefined' && AudioSys.punch) AudioSys.punch();
    return hit;
  };

  // Eject the driver of a car (carjack or car destroyed). G optional (for threat pos).
  api.ejectDriver = function (car, G) {
    if (!car || !car.driver || car.driver === 'player') return;
    var p = car.driver;
    car.driver = null;
    if (!p.car || p.car !== car) return;   // not a ped driver
    p.car = null;
    p.active = true;
    p.state = 'flee';
    p.fleeT = 4;
    var side = car.angle + Math.PI / 2;
    p.x = car.x + Math.cos(side) * (car.wid + 10);
    p.y = car.y + Math.sin(side) * (car.wid + 10);
    var w = World.nearestWalkable(p.x, p.y);
    p.x = w.x; p.y = w.y;
    var tx = (G && G.player) ? G.player.x : car.x;
    var ty = (G && G.player) ? G.player.y : car.y;
    p.threatX = tx; p.threatY = ty;
    if (typeof AudioSys !== 'undefined' && AudioSys.horn) AudioSys.horn();
  };

  function solidAhead(p, dist) {
    var nx = p.x + Math.cos(p.dir) * dist;
    var ny = p.y + Math.sin(p.dir) * dist;
    return World.isSolidPx(nx, ny);
  }

  function steerAvoid(p, dt) {
    // if blocked ahead, try turning; if all blocked, reverse direction
    if (!solidAhead(p, 14)) return;
    var tried = 0;
    while (tried < 4) {
      p.dir += (Math.PI / 2) * (0.9 + rng() * 0.4) * (rng() < 0.5 ? 1 : -1);
      if (!solidAhead(p, 14)) break;
      tried++;
    }
    if (tried >= 4) p.dir += Math.PI;
  }

  function fleeFromCar(p, dt) {
    // flee when a fast car is close and closing
    var cars = Vehicles.list;
    for (var i = 0; i < cars.length; i++) {
      var c = cars[i];
      if (!c.active || c.hp <= 0) continue;
      var dx = p.x - c.x, dy = p.y - c.y;
      var d2 = dx * dx + dy * dy;
      if (d2 > 110 * 110) continue;
      if (Math.abs(c.speed) < 70) continue;
      // closing? car velocity toward ped
      var cs = Math.sqrt(c.speed * c.speed) || 1;
      var cvx = Math.cos(c.angle) * c.speed, cvy = Math.sin(c.angle) * c.speed;
      var d = Math.sqrt(d2) || 1;
      var closing = (cvx * dx + cvy * dy) / d;
      if (closing > 20) {
        p.state = 'flee';
        p.fleeT = Math.max(p.fleeT, 1.6);
        p.threatX = c.x; p.threatY = c.y;
        return;
      }
    }
  }

  function runOverCheck(p) {
    if (p.hitCd > 0) return;
    var cars = Vehicles.list;
    for (var i = 0; i < cars.length; i++) {
      var c = cars[i];
      if (!c.active || c.hp <= 0) continue;
      if (Math.abs(c.speed) < 60) continue;
      var rr = c.len * 0.45 + 7;
      if (U.dist2(p.x, p.y, c.x, c.y) > rr * rr) continue;
      // knock the ped along the car's heading (cartoonish launch)
      var vx = Math.cos(c.angle) * c.speed * 0.5;
      var vy = Math.sin(c.angle) * c.speed * 0.5;
      api.knockDown(p, vx, vy, c.driver === 'player');
      p.hitCd = 1;
      return;
    }
  }

  api.update = function (dt) {
    if (ambient) { recycleT -= dt; if (recycleT <= 0) { recycleT = 0.5; recyclePeds(); } }
    for (var i = 0; i < list.length; i++) {
      var p = list[i];
      if (!p.active && !p.car) continue;

      // traffic driver attached to a car that vanished
      if (p.car && (!p.car.active || p.car.hp <= 0)) {
        p.car = null;
        continue;
      }
      // hidden while driving: ride along (position kept for eject)
      if (p.car) {
        p.x = p.car.x; p.y = p.car.y;
        continue;
      }
      if (!p.active) continue;

      if (p.hitCd > 0) p.hitCd -= dt;

      if (p.state === 'down') {
        // slide to a stop, then fade out
        p.x += (p.kx || 0) * dt;
        p.y += (p.ky || 0) * dt;
        p.kx = (p.kx || 0) * Math.pow(0.02, dt);
        p.ky = (p.ky || 0) * Math.pow(0.02, dt);
        p.downT -= dt;
        if (p.downT < 0.8) p.fade = Math.max(0, p.downT / 0.8);
        if (p.downT <= 0) {
          // respawn far from the player
          var px = playerRef ? playerRef.x : World.getSpawn().x;
          var py = playerRef ? playerRef.y : World.getSpawn().y;
          if (spawnWalkable(p, px, py, 500)) {
            p.active = true; p.down = false; p.fade = 1; p.state = 'walk';
            p.dir = rng() * Math.PI * 2;
            p.color = COLORS[Math.floor(rng() * COLORS.length)];
          } else {
            freePed(p);
          }
        }
        continue;
      }

      if (p.state === 'flee') {
        p.fleeT -= dt;
        if (p.fleeT <= 0) { p.state = 'walk'; continue; }
        var fa = U.angleTo(p.threatX, p.threatY, p.x, p.y);
        p.dir = fa;
        var fs = 44 + p.speed;                // fleeing: a proper run (about 5.8 m/s)
        var nx = p.x + Math.cos(p.dir) * fs * dt;
        var ny = p.y + Math.sin(p.dir) * fs * dt;
        if (World.isSolidPx(nx, ny)) {
          steerAvoid(p, dt);
        } else {
          p.x = nx; p.y = ny;
        }
        runOverCheck(p);
        continue;
      }

      // walk
      p.dirT -= dt;
      if (p.dirT <= 0) {
        p.dirT = 1.5 + rng() * 3.5;
        if (rng() < 0.35) p.dir += (rng() - 0.5) * Math.PI;
      }
      fleeFromCar(p, dt);
      if (p.state === 'flee') continue;

      var nx2 = p.x + Math.cos(p.dir) * p.speed * dt;
      var ny2 = p.y + Math.sin(p.dir) * p.speed * dt;
      if (World.isSolidPx(nx2, ny2)) {
        steerAvoid(p, dt);
      } else {
        p.x = nx2; p.y = ny2;
      }
      runOverCheck(p);
    }
    separate();
  };

  // Personal space: walkers never stand inside each other (or inside the player).
  // Pool is small, so a sort-and-sweep along x is plenty.
  var SEP = 5.6, sweep = [];
  function sepOk(p, x, y) { return !World.isSolidPx(x, y); }
  function separate() {
    sweep.length = 0;
    for (var i = 0; i < list.length; i++) {
      var q = list[i];
      if (q.active && !q.car && q.state !== 'down') sweep.push(q);
    }
    sweep.sort(function (u, v) { return u.x - v.x; });
    for (var a = 0; a < sweep.length; a++) {
      var A = sweep[a];
      for (var b = a + 1; b < sweep.length; b++) {
        var B = sweep[b], dx = B.x - A.x;
        if (dx >= SEP) break;
        var dy = B.y - A.y;
        if (dy >= SEP || dy <= -SEP) continue;
        var d2 = dx * dx + dy * dy;
        if (d2 >= SEP * SEP) continue;
        var d = Math.sqrt(d2), nx, ny;
        if (d < 1e-3) { nx = Math.cos(A.dir + 1.57); ny = Math.sin(A.dir + 1.57); d = 0; }
        else { nx = dx / d; ny = dy / d; }
        var push = (SEP - d) * 0.5;
        if (sepOk(A, A.x - nx * push, A.y - ny * push)) { A.x -= nx * push; A.y -= ny * push; }
        if (sepOk(B, B.x + nx * push, B.y + ny * push)) { B.x += nx * push; B.y += ny * push; }
        // walking straight into each other: both sidestep to their right
        if (A.state === 'walk' && B.state === 'walk' && Math.cos(A.dir - B.dir) < -0.5) {
          A.dir += 0.35; B.dir += 0.35;
        }
      }
    }
    for (var pi = 0; pi < players.length; pi++) {
      var pl = players[pi];
      if (!pl || pl.inCar || pl.car) continue;
      for (var k = 0; k < sweep.length; k++) {
        var P = sweep[k], ex = P.x - pl.x, ey = P.y - pl.y, e2 = ex * ex + ey * ey;
        if (e2 >= SEP * SEP) continue;
        var e = Math.sqrt(e2) || 1e-3, f = SEP - e;
        var qx = P.x + ex / e * f, qy = P.y + ey / e * f;
        if (sepOk(P, qx, qy)) { P.x = qx; P.y = qy; }
      }
    }
  }

  api.nearest = function (x, y, r) {
    var best = null, bd = r * r;
    for (var i = 0; i < list.length; i++) {
      var p = list[i];
      if (!p.active || p.down || p.car) continue;
      var d2 = U.dist2(x, y, p.x, p.y);
      if (d2 < bd) { bd = d2; best = p; }
    }
    return best;
  };

  return api;
})();

if (typeof module !== 'undefined' && module.exports) { module.exports = NPC; }