'use strict';
/* NEON COAST CITY - player: on-foot movement, collision, punch, enter/exit vehicles. Global Player.
   Player is player one; Player.create(i) makes another independent player
   (split screen). Each player reads its own controller (api.pad, an
   Input.pad; none = the classic Input) and moves relative to its own camera
   (api.cam; none = Camera). */
var Player = (function () {
  function make(idx) {
    var p = {
      x: 0, y: 0, angle: 0, hp: 100, inCar: null, punchCd: 0, alive: true, hurtFlash: 0, vx: 0, vy: 0,
      idx: idx || 0, name: 'P' + ((idx || 0) + 1), color: '#1fa3a8', look: null,
      frozen: false,        // busted / respawning: no control
      downT: 0,             // knocked down by a car: lying on the ground
      kvx: 0, kvy: 0,       // knock-back slide
      lastHit: null         // { by, kind, t } for kill credit
    };
    var api = {};
    api.p = p;
    api.idx = p.idx;
    api.pad = null;
    api.cam = null;
    p.ctrl = api;
    var defPad = null;
    function pad() {
      if (api.pad) return api.pad;
      if (!defPad && typeof Input !== 'undefined' && Input.pad) defPad = Input.pad('all');
      return defPad;
    }
    function cam() { return api.cam || (typeof Camera !== 'undefined' ? Camera : null); }

    api.reset = function (x, y) {
      p.x = x; p.y = y; p.angle = 0;
      p.hp = CFG.PLAYER.MAXHP; p.inCar = null; p.punchCd = 0;
      p.alive = true; p.hurtFlash = 0; p.vx = 0; p.vy = 0;
      p.frozen = false; p.downT = 0; p.kvx = 0; p.kvy = 0; p.lastHit = null;
    };

    // Circle-vs-tiles walkability test.
    function canWalk(x, y, r) {
      var T = CFG.TILE;
      var minx = Math.floor((x - r) / T), maxx = Math.floor((x + r) / T);
      var miny = Math.floor((y - r) / T), maxy = Math.floor((y + r) / T);
      for (var ty = miny; ty <= maxy; ty++) {
        for (var tx = minx; tx <= maxx; tx++) {
          if (World.isSolidTile(tx, ty) && U.circleRect(x, y, r, tx * T, ty * T, T, T)) return false;
          var L = World.wallsAt(tx, ty);
          for (var i = 0; i < L.length; i++) if (U.circleRect(x, y, r, L[i].x0, L[i].y0, L[i].x1 - L[i].x0, L[i].y1 - L[i].y0)) return false;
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
      // other players (split screen partner, online players)
      if (typeof Game !== 'undefined' && Game.punchPlayers) Game.punchPlayers(api, p.x, p.y, p.angle, CFG.PLAYER.PUNCH_RANGE);
      if (typeof AudioSys !== 'undefined' && AudioSys.punch) AudioSys.punch();
    }

    api.update = function (dt, G) {
      var P = pad();
      if (p.hurtFlash > 0) p.hurtFlash -= dt;
      if (p.inCar && !p.inCar.active) { p.inCar = null; }          // car removed under us
      if (p.inCar) { p.x = p.inCar.x; p.y = p.inCar.y; }          // missions / police see the car
      if (!p.alive || p.frozen) {
        p.vx = p.vy = 0;
        if (p.inCar) { p.inCar.throttle = 0; p.inCar.steerInput = 0; p.inCar.handbrake = true; }
        return;
      }

      if (p.inCar) {
        p.vx = p.vy = 0;
        // Only set controls here; Vehicles.update() runs the physics for all cars.
        var c = p.inCar;
        c.throttle = P ? P.throttle() : 0;
        c.steerInput = P ? P.moveX() : 0;
        c.handbrake = P ? P.handbrake() : false;
        if (P && P.horn() && typeof AudioSys !== 'undefined' && AudioSys.horn) AudioSys.horn();
        return;
      }

      // knocked down by a car: slide, lie still, get back up
      if (p.downT > 0 || p.kvx || p.kvy) {
        var kd = Math.pow(0.04, dt);
        if (Math.abs(p.kvx) + Math.abs(p.kvy) > 1) moveWithCollision(p.x + p.kvx * dt, p.y + p.kvy * dt);
        p.kvx *= kd; p.kvy *= kd;
        if (Math.abs(p.kvx) + Math.abs(p.kvy) <= 1) { p.kvx = 0; p.kvy = 0; }
        if (p.downT > 0) { p.downT -= dt; p.vx = p.vy = 0; p.punchCd -= dt; return; }
      }

      var mv = P ? P.getMove() : { x: 0, y: 0 };
      var speed = (P && P.sprint() ? CFG.PLAYER.SPRINT : CFG.PLAYER.WALK) * (p.speedMul || 1);
      var tvx = 0, tvy = 0;
      if (mv.x !== 0 || mv.y !== 0) {
        // camera-relative: W runs away from the camera, A/D strafe around it
        var C = cam();
        var yaw = (C && typeof C.yaw === 'number') ? C.yaw : -Math.PI / 2;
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
      if (P && P.punch() && p.punchCd <= 0) punch();
    };

    // Did this player press "enter / exit car" (consumes the press)?
    api.wantsEnter = function () {
      var P = pad();
      var e = P ? P.enter() : false;
      return e && p.alive && !p.frozen && p.downT <= 0;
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
        c.driver = null; c.owner = null; c.throttle = 0; c.steer = 0; c.handbrake = false;
        p.inCar = null;
        return;
      }
      if (typeof Vehicles === 'undefined') return;
      var cars = Vehicles.list, best = null, bd = 1e9;
      for (var i = 0; i < cars.length; i++) {
        var c2 = cars[i];
        if (!c2.active || c2.remote) continue;                      // an online player's car
        if (c2.driver === 'player' && c2.owner && c2.owner !== api) continue;   // the other player's car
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
      best.owner = api;
      p.inCar = best;
      p.x = best.x; p.y = best.y;
      if (typeof AudioSys !== 'undefined' && AudioSys.enterCar) AudioSys.enterCar();
    };

    api.damage = function (amt) {
      if (p.god) return;
      p.hp -= amt;
      p.hurtFlash = 0.3;
      if (p.hp <= 0) { p.hp = 0; p.alive = false; }
    };

    // Hit by another player: damage + knock-back. kind 'car' knocks you flat.
    api.hit = function (amt, kx, ky, by, kind, time) {
      if (!p.alive || p.frozen) return;
      p.lastHit = { by: by, kind: kind || 'punch', t: time || 0 };
      api.damage(amt);
      if (p.inCar) return;
      p.kvx += kx || 0; p.kvy += ky || 0;
      if (kind === 'car') p.downT = Math.max(p.downT, 1.3);
    };

    api.getHp = function () { return p.hp; };
    api.isAlive = function () { return p.alive; };
    api.isInCar = function () { return !!p.inCar; };

    return api;
  }

  var main = make(0);
  main.create = make;
  return main;
})();
