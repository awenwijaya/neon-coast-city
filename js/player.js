'use strict';
/* NEON COAST CITY - player: on-foot movement, collision, punch, enter/exit vehicles. Global Player. */
var Player = (function () {
  var p = { x: 0, y: 0, angle: 0, hp: 100, inCar: null, punchCd: 0, alive: true, hurtFlash: 0, vx: 0, vy: 0 };
  var api = {};
  api.p = p;

  api.reset = function (x, y) {
    p.x = x; p.y = y; p.angle = 0;
    p.hp = CFG.PLAYER.MAXHP; p.inCar = null; p.punchCd = 0;
    p.alive = true; p.hurtFlash = 0; p.vx = 0; p.vy = 0;
  };

  // Circle-vs-tiles walkability test.
  function canWalk(x, y, r) {
    var T = CFG.TILE;
    var minx = Math.floor((x - r) / T), maxx = Math.floor((x + r) / T);
    var miny = Math.floor((y - r) / T), maxy = Math.floor((y + r) / T);
    for (var ty = miny; ty <= maxy; ty++) {
      for (var tx = minx; tx <= maxx; tx++) {
        if (World.isSolidTile(tx, ty) && U.circleRect(x, y, r, tx * T, ty * T, T, T)) return false;
      }
    }
    return true;
  }
  api.canWalk = canWalk;

  // Move with axis-separated collision so the player slides along walls.
  function moveWithCollision(nx, ny) {
    var r = CFG.PLAYER.RADIUS;
    if (canWalk(nx, ny, r)) { p.x = nx; p.y = ny; return; }
    if (canWalk(nx, p.y, r)) { p.x = nx; return; }
    if (canWalk(p.x, ny, r)) { p.y = ny; }
  }

  function punch() {
    p.punchCd = CFG.PLAYER.PUNCH_CD;
    if (typeof NPC !== 'undefined' && NPC.punchAt) {
      var hit = NPC.punchAt(p.x, p.y, p.angle, CFG.PLAYER.PUNCH_RANGE, CFG.PLAYER.PUNCH_DAMAGE);
      if (hit && typeof Police !== 'undefined' && Police.addHeat) Police.addHeat(CFG.WANTED.HEAT.pedestrian);
    }
    if (typeof AudioSys !== 'undefined' && AudioSys.punch) AudioSys.punch();
  }

  api.update = function (dt, G) {
    if (p.hurtFlash > 0) p.hurtFlash -= dt;
    if (!p.alive) { p.vx = p.vy = 0; return; }

    if (p.inCar) {
      p.vx = p.vy = 0;
      // Only set controls here; Vehicles.update() runs the physics for all cars.
      var c = p.inCar;
      var up = Input.isDown('KeyW') || Input.isDown('ArrowUp');
      var dn = Input.isDown('KeyS') || Input.isDown('ArrowDown');
      c.throttle = up ? 1 : (dn ? -1 : 0);
      c.steerInput = Input.getMoveX();
      c.handbrake = Input.handbrake();
      if (Input.horn() && typeof AudioSys !== 'undefined' && AudioSys.horn) AudioSys.horn();
      return;
    }

    var mv = Input.getMove();
    var speed = (Input.sprint() ? CFG.PLAYER.SPRINT : CFG.PLAYER.WALK) * (p.speedMul || 1);
    var tvx = 0, tvy = 0;
    if (mv.x !== 0 || mv.y !== 0) {
      // camera-relative: W runs away from the camera, A/D strafe around it
      var yaw = (typeof Camera !== 'undefined' && typeof Camera.yaw === 'number') ? Camera.yaw : -Math.PI / 2;
      var fx = Math.cos(yaw), fy = Math.sin(yaw), rx = -fy, ry = fx;
      var wx = fx * -mv.y + rx * mv.x, wy = fy * -mv.y + ry * mv.x;
      var wl = Math.sqrt(wx * wx + wy * wy) || 1;
      wx /= wl; wy /= wl;
      var want = Math.atan2(wy, wx);
      var da = want - p.angle;
      while (da > Math.PI) da -= Math.PI * 2;
      while (da < -Math.PI) da += Math.PI * 2;
      p.angle += da * Math.min(1, dt * 12);
      var mag = Math.min(1, wl);                      // analog stick: partial tilt walks
      tvx = wx * speed * mag; tvy = wy * speed * mag;
    }
    // ease into and out of a run (the gait animation follows the real speed)
    var acc = 1 - Math.exp(-dt * (tvx || tvy ? 5 : 8));
    p.vx += (tvx - p.vx) * acc; p.vy += (tvy - p.vy) * acc;
    if (p.vx * p.vx + p.vy * p.vy > 0.01) {
      var ox = p.x, oy = p.y;
      moveWithCollision(p.x + p.vx * dt, p.y + p.vy * dt);
      if (p.x === ox) p.vx = 0;                       // blocked: no running on the spot
      if (p.y === oy) p.vy = 0;
    } else { p.vx = 0; p.vy = 0; }
    p.punchCd -= dt;
    if (Input.punch() && p.punchCd <= 0) punch();
  };

  // Enter / exit the nearest vehicle.
  api.tryEnterExit = function (G) {
    if (p.inCar) {
      var c = p.inCar;
      var side = c.angle + Math.PI / 2;
      var ex = c.x + Math.cos(side) * (c.wid + 16);
      var ey = c.y + Math.sin(side) * (c.wid + 16);
      var wp = World.nearestWalkable(ex, ey);
      p.x = wp.x; p.y = wp.y;
      c.driver = null; c.throttle = 0; c.steer = 0; c.handbrake = false;
      p.inCar = null;
      return;
    }
    if (typeof Vehicles === 'undefined') return;
    var cars = Vehicles.list, best = null, bd = 1e9;
    for (var i = 0; i < cars.length; i++) {
      var c2 = cars[i];
      if (!c2.active) continue;
      var d = U.dist(p.x, p.y, c2.x, c2.y);
      if (d < bd && d < 52) { bd = d; best = c2; }
    }
    if (!best) return;
    if (best.driver && best.driver !== 'player') {
      var wasPolice = best.isPolice;
      if (typeof NPC !== 'undefined' && NPC.ejectDriver) NPC.ejectDriver(best, G);
      best.isTraffic = false;
      best.driver = 'player';
      if (typeof Police !== 'undefined' && Police.addHeat) {
        Police.addHeat(CFG.WANTED.HEAT.carjack);
        if (wasPolice) Police.addHeat(CFG.WANTED.HEAT.copCar);
      }
    } else {
      best.driver = 'player';
    }
    p.inCar = best;
    if (typeof AudioSys !== 'undefined' && AudioSys.enterCar) AudioSys.enterCar();
  };

  api.damage = function (amt) {
    if (p.god) return;
    p.hp -= amt;
    p.hurtFlash = 0.3;
    if (p.hp <= 0) { p.hp = 0; p.alive = false; }
  };

  api.getHp = function () { return p.hp; };
  api.isAlive = function () { return p.alive; };
  api.isInCar = function () { return !!p.inCar; };

  return api;
})();