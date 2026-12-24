'use strict';
/* NEON COAST CITY - vehicle pool, arcade physics, traffic AI. Global Vehicles.
   Cars are driven by whatever sets throttle/steerInput/handbrake:
   a local player (via player.js), traffic AI (here), or police AI (police.js).
   Online, another player's car is a proxy (remote: true, driver 'remote'):
   net.js moves it, it skips physics here and acts as an immovable obstacle. */
var Vehicles = (function () {
  var api = {};
  var list = [];
  var grid = null;          // spatial hash of active cars, rebuilt each update
  var crashSndCd = 0;       // global crash-sound cooldown
  var POOL = 96;
  var ambient = false, recycleT = 0;   // keep traffic around the player (game only)

  api.list = list;

  function makeSlot() {
    return {
      active: false, type: 'compact', x: 0, y: 0, angle: 0,
      vx: 0, vy: 0, speed: 0,
      len: 34, wid: 18, color: '#4da3ff',
      hp: 80, maxHp: 80, smoke: 0,
      driver: null,        // null | 'player' | 'remote' | ped object
      owner: null,         // the local Player controller driving it
      remote: false, remoteOwner: null, netKey: null, parkIdx: -1,
      isPolice: false, isTraffic: false,
      throttle: 0, steerInput: 0, handbrake: false,
      ai: null,            // { kind, update(car, dt, G) }
      honk: 0, stuck: 0, revT: 0,
      _id: 0
    };
  }

  // Realistic factory paints (police keep their livery colour).
  var PAINT = ['#e9e9e6', '#1a1b1e', '#a2a9b0', '#5a5f66', '#7a1418', '#1f3a5f', '#2e5339',
               '#c9b58e', '#b3241d', '#dfe3e6', '#27486b', '#6b4b34', '#3f6f8f', '#8c8f93'];
  var SPORT = ['#c1121f', '#f2b705', '#ff6a00', '#111214', '#f4f4f2', '#0b4aa2', '#6d1f8f', '#0f7d5c'];
  var TRUCKP = ['#f4f4f2', '#b3241d', '#1f3a5f', '#2e5339', '#e0a21a'];
  function paintFor(type) {
    if (type === 'police') return CFG.VEH.police.color;
    var pal = type === 'sports' ? SPORT : (type === 'truck' ? TRUCKP : PAINT);
    return pal[Math.floor(Math.random() * pal.length)];
  }

  function nextId() { nextId._n = (nextId._n || 0) + 1; return nextId._n; }

  api.spawnCar = function (type, x, y, angle, opts) {
    var c = null;
    for (var i = 0; i < list.length; i++) {
      if (!list[i].active) { c = list[i]; break; }
    }
    if (!c) {
      if (list.length >= POOL) return null;
      c = makeSlot();
      c._id = nextId();
      list.push(c);
    }
    var v = CFG.VEH[type] || CFG.VEH.compact;
    c.active = true;
    c.type = type;
    c.x = x; c.y = y; c.angle = angle || 0;
    c.vx = 0; c.vy = 0; c.speed = 0;
    c.len = v.len; c.wid = v.wid;
    c.color = (opts && opts.color) || paintFor(type);
    c.hp = v.hp; c.maxHp = v.hp; c.smoke = 0;
    c.driver = (opts && opts.driver) || null;
    c.isPolice = !!(opts && opts.isPolice);
    c.isTraffic = !!(opts && opts.isTraffic);
    c.throttle = 0; c.steerInput = 0; c.handbrake = false;
    c.ai = (opts && opts.ai) || null;
    c.honk = 0; c.stuck = 0; c.revT = 0;
    c.owner = null; c.remote = false; c.remoteOwner = null; c.netKey = null;
    c.parkIdx = (opts && opts.parkIdx !== undefined) ? opts.parkIdx : -1;
    c.boost = 1; c._skA = null;
    return c;
  };

  api.destroyCar = function (c) {
    if (!c) return;
    c.active = false;
    c.driver = null;
    c.owner = null;
    c.remote = false;
    c.ai = null;
    c.throttle = 0; c.steerInput = 0;
  };

  api.nearestCar = function (x, y, maxD) {
    var best = null, bestD = (maxD || 60) * (maxD || 60);
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (!c.active) continue;
      var d2 = U.dist2(x, y, c.x, c.y);
      if (d2 < bestD) { bestD = d2; best = c; }
    }
    return best;
  };

  api.playerCar = function () {
    for (var i = 0; i < list.length; i++) {
      if (list[i].active && list[i].driver === 'player') return list[i];
    }
    return null;
  };
  api.findParked = function (idx) {
    for (var i = 0; i < list.length; i++) {
      if (list[i].active && list[i].parkIdx === idx) return list[i];
    }
    return null;
  };
  api.setType = function (c, type) {
    var v = CFG.VEH[type];
    if (!v || c.type === type) return;
    c.type = type; c.len = v.len; c.wid = v.wid; c.maxHp = v.hp;
  };

  api.honk = function () {
    var c = api.playerCar();
    if (!c) return;
    c.honk = 0.5;
    AudioSys.horn();
  };

  api.damage = function (c, amount) {
    if (!c.active || c.remote) return;           // an online player's car takes damage on their screen
    var wasAlive = c.hp > 0;
    c.hp -= amount;
    if (c.hp <= 0) {
      if (wasAlive && typeof Render !== 'undefined' && Render.fxExplode) Render.fxExplode(c.x, c.y);
      // Cartoonish blow-up: car is disabled, smokes out, driver ejected if any.
      c.hp = 0;
      c.smoke = 1;
      if (c.driver && c.driver !== 'player' && typeof NPC !== 'undefined') {
        NPC.ejectDriver(c, null);
      }
      if (c.driver === 'player' && typeof Game !== 'undefined') {
        Game.onPlayerCarWrecked(c);
      }
      AudioSys.crash(1);
      Camera.shakeAt(8, c.x, c.y);
    }
  };

  /* ---------------- physics ---------------- */

  function collideTiles(c) {
    var TILE = CFG.TILE;
    var r = c.wid * 0.55;
    var off = c.len * 0.32;
    var hx = Math.cos(c.angle), hy = Math.sin(c.angle);
    for (var s = -1; s <= 1; s += 2) {
      var px = c.x + hx * off * s, py = c.y + hy * off * s;
      var tx = Math.floor(px / TILE), ty = Math.floor(py / TILE);
      for (var dy = -1; dy <= 1; dy++) {
        for (var dx = -1; dx <= 1; dx++) {
          var gx = tx + dx, gy = ty + dy;
          var L = World.isSolidTile(gx, gy) ? [{ x0: gx * TILE, y0: gy * TILE, x1: gx * TILE + TILE, y1: gy * TILE + TILE }] : World.wallsAt(gx, gy);
          for (var w = 0; w < L.length; w++) {
          var nx = U.clamp(px, L[w].x0, L[w].x1), ny = U.clamp(py, L[w].y0, L[w].y1);
          var ddx = px - nx, ddy = py - ny;
          var d2 = ddx * ddx + ddy * ddy;
          if (d2 > r * r) continue;
          var ux, uy, push;
          if (d2 < 0.0001) {
            // probe center inside the tile: push back along -heading
            ux = -hx; uy = -hy; push = r;
          } else {
            var d = Math.sqrt(d2);
            ux = ddx / d; uy = ddy / d; push = r - d;
          }
          c.x += ux * push; c.y += uy * push;
          var vn = c.vx * ux + c.vy * uy;
          if (vn < 0) {
            c.vx -= (1 + CFG.COLLIDE_BOUNCE) * vn * ux;
            c.vy -= (1 + CFG.COLLIDE_BOUNCE) * vn * uy;
            var impact = -vn;
            if (impact > 80) {
              api.damage(c, (impact - 80) * 0.07);
              if (crashSndCd <= 0) {
                AudioSys.crash(U.clamp(impact / 300, 0.3, 1));
                Camera.shakeAt(U.clamp(impact / 40, 1, 7), c.x, c.y);
                crashSndCd = 0.15;
              }
            }
          }
          }
        }
      }
    }
    // keep inside world
    var ww = World.getWorldW(), wh = World.getWorldH();
    if (c.x < 4) { c.x = 4; if (c.vx < 0) c.vx = 0; }
    if (c.x > ww - 4) { c.x = ww - 4; if (c.vx > 0) c.vx = 0; }
    if (c.y < 4) { c.y = 4; if (c.vy < 0) c.vy = 0; }
    if (c.y > wh - 4) { c.y = wh - 4; if (c.vy > 0) c.vy = 0; }
  }

  function stepCar(c, dt) {
    var v = CFG.VEH[c.type] || CFG.VEH.compact;
    var boost = c.boost || 1;                        // NITRO cheat
    var hx = Math.cos(c.angle), hy = Math.sin(c.angle);
    var fwd = c.vx * hx + c.vy * hy;
    var lat = -c.vx * hy + c.vy * hx;

    // steering (needs speed; flips in reverse)
    var sp = U.clamp(Math.abs(fwd) / 130, 0, 1);
    var dir = fwd < -1 ? -1 : 1;
    c.angle = U.normAngle(c.angle + c.steerInput * v.steer * sp * dir * dt);

    // engine / brakes / reverse
    if (c.throttle > 0) {
      fwd += v.accel * boost * c.throttle * dt * Math.max(0.15, 1 - Math.max(0, fwd) / (v.maxSpeed * boost));
      if (fwd > v.maxSpeed * boost) fwd = v.maxSpeed * boost;
    } else if (c.throttle < 0) {
      if (fwd > 8) fwd -= v.brake * -c.throttle * dt;
      else {
        fwd = Math.max(fwd - v.accel * 0.55 * -c.throttle * dt, -v.reverse);
      }
    }

    // longitudinal drag (handbrake scrubs speed)
    var fr = c.handbrake ? CFG.DRIFT_FRICTION : CFG.FRICTION;
    fwd *= Math.pow(fr, dt * 60);
    if (c.throttle === 0 && Math.abs(fwd) < 1.5) fwd = 0;

    // lateral grip: handbrake breaks traction -> drift
    var keep = c.handbrake ? 0.93 : (1 - v.grip) * 0.5 + 0.06;
    lat *= Math.pow(keep, dt * 60);
    if (Math.abs(lat) > 260) lat = lat > 0 ? 260 : -260;
    if (!c.handbrake && Math.abs(lat) > 90 && Math.abs(fwd) > 60) AudioSys.skid();

    // recompose world velocity along the NEW heading
    hx = Math.cos(c.angle); hy = Math.sin(c.angle);
    c.vx = hx * fwd - hy * lat;
    c.vy = hy * fwd + hx * lat;
    c.speed = fwd;

    c.x += c.vx * dt;
    c.y += c.vy * dt;
    collideTiles(c);

    // damage smoke + honk timer
    if (c.hp < v.hp * 0.4) c.smoke = Math.min(1, c.smoke + dt * 0.4);
    else c.smoke = Math.max(0, c.smoke - dt * 0.15);
    if (c.honk > 0) c.honk -= dt;
    if (c.hp <= 0) { c.throttle = 0; c.steerInput = 0; c.handbrake = false; }
  }

  function collideCars() {
    grid.clear();
    var i, c;
    for (i = 0; i < list.length; i++) {
      c = list[i];
      if (!c.active) continue;
      grid.insert(c, c.x, c.y);
    }
    var handled = {};
    var handledN = 0;
    for (i = 0; i < list.length; i++) {
      c = list[i];
      if (!c.active || c.hp <= 0) continue;
      var ra = (c.len + c.wid) * 0.30;
      grid.query(c.x, c.y, ra + 40, function (b) {
        if (b === c || !b.active || b.hp <= 0) return;
        if (handled[c._id + ':' + b._id] || handled[b._id + ':' + c._id]) return;
        if (handledN > 4096) { handled = {}; handledN = 0; }
        handled[c._id + ':' + b._id] = true;
        handledN++;
        if (c.remote && b.remote) return;          // two online players: their screens decide
        var rb = (b.len + b.wid) * 0.30;
        var dx = b.x - c.x, dy = b.y - c.y;
        var d2 = dx * dx + dy * dy;
        var rr = ra + rb;
        if (d2 >= rr * rr || d2 < 0.0001) return;
        var d = Math.sqrt(d2);
        var ux = dx / d, uy = dy / d;
        var overlap = rr - d;
        // an online player's car is an immovable obstacle here (their own screen
        // moves it); the local car bounces off it like off a heavy wall
        var ma = c.remote ? 1e6 : CFG.VEH[c.type].mass, mb = b.remote ? 1e6 : CFG.VEH[b.type].mass;
        var total = ma + mb;
        // separate
        c.x -= ux * overlap * (mb / total);
        c.y -= uy * overlap * (mb / total);
        b.x += ux * overlap * (ma / total);
        b.y += uy * overlap * (ma / total);
        // impulse along normal
        var rvx = b.vx - c.vx, rvy = b.vy - c.vy;
        var vn = rvx * ux + rvy * uy;
        if (vn >= 0) return; // separating
        var e = 0.35;
        var j = -(1 + e) * vn / (1 / ma + 1 / mb);
        c.vx -= (j / ma) * ux; c.vy -= (j / ma) * uy;
        b.vx += (j / mb) * ux; b.vy += (j / mb) * uy;
        var impact = -vn;
        if (impact > 60) {
          api.damage(c, (impact - 60) * 0.05);
          api.damage(b, (impact - 60) * 0.05);
          if (crashSndCd <= 0) {
            AudioSys.crash(U.clamp(impact / 300, 0.3, 1));
            Camera.shakeAt(U.clamp(impact / 50, 1, 6), c.x, c.y);
            crashSndCd = 0.15;
          }
        }
      });
    }
  }

  /* ---------------- traffic AI ---------------- */

  function pickNext(c, nodes, adj) {
    var ai = c.ai;
    var cur = ai.node, nxt = ai.next;
    var opts = adj[nxt];
    var choices = [];
    for (var i = 0; i < opts.length; i++) {
      if (opts[i] !== cur) choices.push(opts[i]);
    }
    if (choices.length === 0) choices.push(cur); // dead end: U-turn
    ai.node = nxt;
    ai.next = choices[Math.floor(Math.random() * choices.length)];
    ai.wait = Math.random() < 0.12 ? 0.6 + Math.random() * 1.2 : 0;
  }

  function trafficUpdate(c, dt, G) {
    var ai = c.ai;
    var nodes = World.getNodes(), adj = World.getAdj();
    if (!nodes.length) { c.throttle = 0; return; }
    if (ai.node === undefined || ai.node === null || !adj[ai.node]) {
      // (re)acquire a node
      var bi = 0, bd = Infinity;
      for (var i = 0; i < nodes.length; i++) {
        var d2 = U.dist2(c.x, c.y, nodes[i].x, nodes[i].y);
        if (d2 < bd) { bd = d2; bi = i; }
      }
      ai.node = bi;
      ai.next = adj[bi][Math.floor(Math.random() * adj[bi].length)];
    }
    if (ai.wait > 0) {
      ai.wait -= dt;
      c.throttle = U.approach(c.throttle, 0, dt * 2);
      c.steerInput = 0;
      return;
    }
    var tgt = nodes[ai.next];
    if (!tgt) { c.throttle = 0; return; }

    // aim at a right-hand lane offset from the target node
    var dirA = U.angleTo(nodes[ai.node].x, nodes[ai.node].y, tgt.x, tgt.y);
    var off = CFG.LANE_OFFSET;
    var ax = tgt.x + Math.cos(dirA + Math.PI / 2) * off;
    var ay = tgt.y + Math.sin(dirA + Math.PI / 2) * off;
    var desired = U.angleTo(c.x, c.y, ax, ay);
    var diff = U.angleDiff(c.angle, desired);
    c.steerInput = U.clamp(diff * 2.4, -1, 1);

    // slow for sharp turns ahead: turn angle at the target node
    var distNode = U.dist(c.x, c.y, tgt.x, tgt.y);
    var arriveA = U.angleTo(nodes[ai.node].x, nodes[ai.node].y, tgt.x, tgt.y);
    var outA = arriveA, bestD = Infinity;
    var optsN = adj[ai.next] || [];
    for (var k = 0; k < optsN.length; k++) {
      if (optsN[k] === ai.node) continue;
      var a2 = U.angleTo(tgt.x, tgt.y, nodes[optsN[k]].x, nodes[optsN[k]].y);
      var dd = Math.abs(U.angleDiff(arriveA, a2));
      if (dd < bestD) { bestD = dd; outA = a2; }
    }
    var turnSharp = Math.abs(U.angleDiff(arriveA, outA));
    var base = 0.55;
    if (distNode < 130 && turnSharp > 0.9) base = 0.22;

    // avoid cars directly ahead
    var hx = Math.cos(c.angle), hy = Math.sin(c.angle);
    var blocked = false;
    grid.query(c.x + hx * 55, c.y + hy * 55, 42, function (o) {
      if (o === c || !o.active) return;
      var rel = (o.x - c.x) * hx + (o.y - c.y) * hy;
      if (rel > 0 && rel < 60) blocked = true;
    });
    if (blocked) {
      c.throttle = U.approach(c.throttle, -0.4, dt * 3);
      if (Math.abs(c.speed) < 8) {
        if (c.honk <= 0 && Math.random() < dt * 0.4) { c.honk = 0.4; AudioSys.horn(); }
      }
    } else {
      c.throttle = U.approach(c.throttle, base, dt * 1.5);
    }

    // unstick: if crawling for a while, reverse briefly
    if (Math.abs(c.speed) < 6 && c.throttle > 0.1) c.stuck += dt; else c.stuck = 0;
    if (c.stuck > 2.5) {
      c.revT = 0.9;
      c.stuck = 0;
    }
    if (c.revT > 0) {
      c.revT -= dt;
      c.throttle = -0.7;
      c.steerInput = -c.steerInput;
    }

    if (distNode < 20) pickNext(c, nodes, adj);
  }

  /* ---------------- lifecycle ---------------- */

  api.init = function () {
    list.length = 0;
    grid = U.makeGrid(96);
    crashSndCd = 0;
    var nodes = World.getNodes();
    var spawn = World.getSpawn();
    var i, n;

    // traffic cars on random nodes, away from the player spawn
    for (i = 0; i < CFG.TRAFFIC_COUNT; i++) {
      var tries = 0;
      do {
        n = nodes[Math.floor(Math.random() * nodes.length)];
        tries++;
      } while (n && U.dist(n.x, n.y, spawn.x, spawn.y) < 260 && tries < 30);
      if (!n) continue;
      var types = ['compact', 'sedan', 'sports', 'truck'];
      var t = types[Math.floor(Math.random() * types.length)];
      var toNext = U.angleTo(n.x, n.y, spawn.x, spawn.y);
      var car = api.spawnCar(t, n.x, n.y, toNext, { isTraffic: true });
      if (car) {
        car.ai = { kind: 'traffic', node: null, next: null, wait: 0 };
        trafficUpdate(car, 0.016, null); // acquire a node immediately
        car.throttle = 0.4;
      }
    }

    // parked cars along road corridors (carjack targets)
    var rand = U.makeRNG(CFG.SEED ^ 0x5eed);
    var parked = 0, guard = 0;
    while (parked < 18 && guard < 600) {
      guard++;
      var p = World.randomRoadPoint(rand);
      var tx = Math.floor(p.x / CFG.TILE), ty = Math.floor(p.y / CFG.TILE);
      if (World.tileAt(tx, ty) !== World.T.ROAD) continue;
      if (U.dist(p.x, p.y, spawn.x, spawn.y) < 120) continue;
      var vert = (tx % 14) < 2;
      var ang = vert ? (rand() < 0.5 ? Math.PI / 2 : -Math.PI / 2) : (rand() < 0.5 ? 0 : Math.PI);
      var pt = ['compact', 'sedan', 'sports', 'truck'][Math.floor(rand() * 4)];
      // colour from the seeded RNG too: every online client sees the same parked cars
      var pal = pt === 'sports' ? SPORT : (pt === 'truck' ? TRUCKP : PAINT);
      var pcol = pal[Math.floor(rand() * pal.length)];
      var pc = api.spawnCar(pt, p.x, p.y, ang, { color: pcol, parkIdx: parked });
      if (pc) parked++;
    }
  };

  api.setAmbient = function (on) { ambient = !!on; };

  // Moves far-away traffic to a road segment just outside the view so the
  // streets around the player stay busy (a fixed pool feels like a full city).
  var recycleRR = 0;
  function nearestD2(pls, x, y) {
    var best = Infinity;
    for (var i = 0; i < pls.length; i++) { var d = U.dist2(x, y, pls[i].x, pls[i].y); if (d < best) best = d; }
    return best;
  }
  function recycleTraffic(G) {
    if (!G || !G.player) return;
    var pls = G.players && G.players.length ? G.players : [G.player];
    var nodes = World.getNodes(), adj = World.getAdj();
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (!c.active || !c.isTraffic || !c.ai || c.ai.kind !== 'traffic' || c.driver === 'player' || c.hp <= 0) continue;
      if (nearestD2(pls, c.x, c.y) < 1700 * 1700) continue;
      if (Camera.anyInRect(c.x, c.y, 90)) continue;
      if (Camera.anyInView(c.x, c.y, 3000)) continue;
      // respawn ahead of the players in turn, so each split-screen half has traffic
      var anchor = pls[recycleRR++ % pls.length], px = anchor.x, py = anchor.y;
      for (var t = 0; t < 30; t++) {
        var a = Math.floor(Math.random() * nodes.length), nb = adj[a];
        if (!nb || !nb.length) continue;
        var b = nb[Math.floor(Math.random() * nb.length)];
        var f = 0.3 + Math.random() * 0.4;
        var dirA = U.angleTo(nodes[a].x, nodes[a].y, nodes[b].x, nodes[b].y);
        var x = nodes[a].x + (nodes[b].x - nodes[a].x) * f + Math.cos(dirA + Math.PI / 2) * CFG.LANE_OFFSET;
        var y = nodes[a].y + (nodes[b].y - nodes[a].y) * f + Math.sin(dirA + Math.PI / 2) * CFG.LANE_OFFSET;
        var d2 = U.dist2(x, y, px, py);
        if (d2 > 1350 * 1350 || nearestD2(pls, x, y) < 600 * 600) continue;
        if (Camera.anyInRect(x, y, 90)) continue;
        if (Camera.anyInView(x, y, 3000)) continue;
        if (api.nearestCar(x, y, 50)) continue;
        c.x = x; c.y = y; c.angle = dirA; c.vx = Math.cos(dirA) * 60; c.vy = Math.sin(dirA) * 60; c.speed = 60;
        c.ai.node = a; c.ai.next = b; c.ai.wait = 0; c.stuck = 0; c.revT = 0; c._skA = null;
        break;
      }
    }
  }

  api.update = function (dt, G) {
    crashSndCd -= dt;
    if (ambient) { recycleT -= dt; if (recycleT <= 0) { recycleT = 0.4; recycleTraffic(G); } }
    var i, c;
    // AI controllers (skipped when a player is driving)
    for (i = 0; i < list.length; i++) {
      c = list[i];
      if (!c.active) continue;
      if (c.driver === 'player' || c.remote) continue; // controls come from player.js / net.js
      if (c.ai && c.ai.update) { c.ai.update(c, dt, G); continue; }
      if (c.ai && c.ai.kind === 'traffic') trafficUpdate(c, dt, G);
      else if (c.driver === null) { c.throttle = 0; c.steerInput = 0; }
    }
    // physics
    for (i = 0; i < list.length; i++) {
      c = list[i];
      if (c.active && !c.remote) stepCar(c, dt);
    }
    collideCars();
    // engine audio: the loudest local player's car
    var rev = -1;
    for (i = 0; i < list.length; i++) {
      c = list[i];
      if (!c.active || c.driver !== 'player') continue;
      rev = Math.max(rev, Math.abs(c.speed) / (CFG.VEH[c.type] || CFG.VEH.sedan).maxSpeed);
    }
    if (rev >= 0) AudioSys.setEngine(rev, true);
    else AudioSys.setEngine(0, false);
  };

  api.reset = function () {
    for (var i = 0; i < list.length; i++) api.destroyCar(list[i]);
    api.init();
  };

  return api;
})();

if (typeof module !== 'undefined' && module.exports) { module.exports = Vehicles; }