'use strict';
/* NEON COAST CITY - third-person camera. Global Camera.
   - On foot: orbit camera over the shoulder, mouse / pointer-lock look,
     soft auto-follow when running forward with no mouse input.
   - In a car: chase camera that swings back behind the car, widens the
     field of view with speed and lags a little on hard turns.
   - Never clips into buildings (ray march against the lot boxes).
   - Cinematic shots for the title screen (setShot).
   The old 2D API (snapTo, follow, viewRect, getX/getY, worldToScreen...)
   is kept for the game logic that still asks "what is around the camera". */
var Camera = (function () {
  var views = [];                  // cameras on screen now (split screen = 2)

  function make() {
    var api = {};
    var viewW = 1280, viewH = 720;
    api.eye = [0, 200, 400];
    api.at = [0, 0, 0];
    api.fov = 1.0;
    api.yaw = -Math.PI / 2;          // camera looks along (cos yaw, sin yaw) on the map
    api.pitch = 0.28;                // > 0 looks down
    api.x = 0; api.y = 0; api.zoom = 1;

    var tx = 0, ty = 0, th = 16;     // smoothed look-at target (map x, map y, height)
    var dist = 50, distCur = 50, preset = 1, wheel = 1;
    var shake = 0, sx = 0, sy = 0, sz = 0;
    var lastLook = 99, cine = false;
    var PRESETS = [0.7, 1, 1.5];

    function groundAt(x, y) {
      return (typeof Ground !== 'undefined' && World.getTiles && World.getTiles()) ? Ground.heightAt(x, y) : 0;
    }
    function wrap(a) { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; }
    function approach(a, b, k) { return a + wrap(b - a) * k; }

    api.resize = function (w, h) { viewW = w; viewH = h; };
    api.addShake = function (amt) { shake = Math.min(shake + amt * 0.35, 9); };
    api.setZoom = function () {};                       // 2D leftover (no-op)
    api.getZoom = function () { return 1; };
    api.getX = function () { return tx; };
    api.getY = function () { return ty; };

    // Mouse look (pixels).
    api.look = function (dx, dy) {
      api.yaw = wrap(api.yaw + dx * 0.0024);
      api.pitch = U.clamp(api.pitch + dy * 0.0022, -0.3, 1.2);
      lastLook = 0;
    };
    api.cycle = function () { preset = (preset + 1) % PRESETS.length; return preset; };
    api.zoomBy = function (d) { wheel = U.clamp(wheel * (d > 0 ? 1.12 : 1 / 1.12), 0.6, 2.2); };

    function place() {
      var cp = Math.cos(api.pitch), sp = Math.sin(api.pitch);
      var fx = Math.cos(api.yaw) * cp, fz = Math.sin(api.yaw) * cp;
      api.at[0] = tx + sx; api.at[1] = th + sy; api.at[2] = ty + sz;
      api.eye[0] = tx - fx * distCur + sx;
      api.eye[1] = th + sp * distCur + sy;
      api.eye[2] = ty - fz * distCur + sz;
      var g = groundAt(api.eye[0], api.eye[2]) + 3;
      if (api.eye[1] < g) api.eye[1] = g;
      api.x = tx; api.y = ty;
    }

    // Is the point (x, y, h) inside a building?
    function blocked(x, y, h) {
      if (typeof World === 'undefined' || !World.getTiles || !World.getTiles()) return false;
      var T = CFG.TILE, ttx = Math.floor(x / T), tty = Math.floor(y / T);
      var tt = World.tileAt(ttx, tty);
      if (tt === World.T.MOUNT) return h < groundAt(x, y) + 4;
      if (tt !== World.T.BUILDING) return false;
      var boxes = typeof City3D !== 'undefined' && City3D.boxesAt ? City3D.boxesAt(ttx, tty) : null;
      if (!boxes) return h < 40;
      for (var i = 0; i < boxes.length; i++) {
        var b = boxes[i];
        if (x >= b.x0 - 2 && x <= b.x1 + 2 && y >= b.y0 - 2 && y <= b.y1 + 2 && h < b.h1 + 10) return true;
      }
      return false;
    }

    // Shortest camera distance (from the target) that keeps the eye out of buildings.
    function clearDist(want) {
      var cp = Math.cos(api.pitch), sp = Math.sin(api.pitch);
      var fx = Math.cos(api.yaw) * cp, fz = Math.sin(api.yaw) * cp;
      for (var t = 8; t <= want + 4.99; t += 5) {
        var tt = Math.min(t, want + 3);
        if (blocked(tx - fx * tt, ty - fz * tt, th + sp * tt)) {
          // refine the hit so the distance changes smoothly as the camera moves
          // (coarse 5-unit steps made the camera jump in and out near walls)
          var lo = Math.max(0, t - 5), hi = tt;
          for (var k = 0; k < 7; k++) {
            var mid = (lo + hi) * 0.5;
            if (blocked(tx - fx * mid, ty - fz * mid, th + sp * mid)) hi = mid; else lo = mid;
          }
          return Math.max(8, Math.min(want, lo - 3));
        }
      }
      return want;
    }

    api.snapTo = function (x, y) {
      cine = false;
      tx = x; ty = y; th = groundAt(x, y) + 17;
      distCur = Math.min(dist, clearDist(dist));
      place();
      if (typeof Render !== 'undefined' && Render.warmChunks) Render.warmChunks();
    };

    // Legacy 2D follow: smooth target tracking (kept for tests / tools).
    api.follow = function (fx, fy, speed, dt) {
      var k = 1 - Math.pow(0.001, dt || 0.016);
      tx += (fx - tx) * k; ty += (fy - ty) * k;
      th = groundAt(tx, ty) + 17;
      place();
    };

    // Third-person update, once per rendered frame. pl = Player.p
    // pad: the player's controller (Input.pad); without one the classic Input is read.
    api.update = function (dt, pl, pad) {
      cine = false;
      lastLook += dt;
      var md = pad ? pad.look() : (typeof Input !== 'undefined' && Input.mouseDelta ? Input.mouseDelta() : null);
      if (md && (md.x || md.y)) api.look(md.x, md.y);
      var car = pl.inCar, gx, gy, gz, want, fovT, kPos;
      if (car) {
        var spd = Math.abs(car.speed || 0);
        gx = car.x; gy = car.y;
        gz = (car._gh || groundAt(car.x, car.y)) + (car.type === 'truck' ? 30 : 15);
        want = car.len * 1.55 + 36;
        fovT = 1.0 + Math.min(0.2, spd / 1700);
        if (lastLook > 1.1 && spd > 15) {
          var k = 1 - Math.exp(-dt * (1.2 + spd / 120));
          api.yaw = approach(api.yaw, car.angle, k);
          api.pitch += (0.2 - api.pitch) * (1 - Math.exp(-dt * 1.5));
        }
        kPos = 1 - Math.exp(-dt * 14);
      } else {
        gx = pl.x; gy = pl.y; gz = groundAt(pl.x, pl.y) + 16.5;
        want = 44;
        fovT = 0.98;
        var my = pad ? pad.moveY() : (typeof Input !== 'undefined' ? Input.getMoveY() : 0);
        var mx = pad ? pad.moveX() : (typeof Input !== 'undefined' ? Input.getMoveX() : 0);
        if (lastLook > 2.5 && my < 0 && Math.abs(mx) < 0.1 && pl.alive) {
          api.yaw = approach(api.yaw, pl.angle, 1 - Math.exp(-dt * 0.9));
        }
        kPos = 1 - Math.exp(-dt * 18);
      }
      if (!pl.alive || pl.frozen) { api.yaw = wrap(api.yaw + dt * 0.25); want *= 1.6; }
      dist = want * PRESETS[preset] * wheel;
      // snap on teleports (respawn, entering a car far away...)
      if (Math.abs(gx - tx) > 400 || Math.abs(gy - ty) > 400) { tx = gx; ty = gy; th = gz; distCur = dist; if (typeof Render !== 'undefined' && Render.warmChunks) Render.warmChunks(); }
      tx += (gx - tx) * kPos; ty += (gy - ty) * kPos; th += (gz - th) * kPos;
      api.fov += (fovT - api.fov) * (1 - Math.exp(-dt * 3));
      // shake
      if (shake > 0) {
        shake = Math.max(0, shake - dt * 14);
        sx = (Math.random() * 2 - 1) * shake; sy = (Math.random() * 2 - 1) * shake * 0.6; sz = (Math.random() * 2 - 1) * shake;
      } else { sx = sy = sz = 0; }
      // collision: pull in fast, ease back out slowly
      var free = clearDist(dist);
      if (free < distCur) distCur = free;
      else distCur += (free - distCur) * (1 - Math.exp(-dt * 2.0));
      place();
    };

    // Cinematic: explicit eye + look-at point (map coordinates: x, height, y).
    api.setShot = function (ex, eh, ey, ax, ah, ay, fov) {
      cine = true;
      api.eye[0] = ex; api.eye[1] = eh; api.eye[2] = ey;
      api.at[0] = ax; api.at[1] = ah; api.at[2] = ay;
      api.fov = fov || 0.9;
      tx = ax; ty = ay; th = ah;
      api.yaw = Math.atan2(ay - ey, ax - ex);
      api.x = tx; api.y = ty;
    };
    api.isCinematic = function () { return cine; };

    // Rough "around the camera" area for spawning / despawning logic.
    api.viewRect = function (margin) {
      var m = margin || 0, R = 560;
      return { left: tx - R - m, top: ty - R - m, right: tx + R + m, bottom: ty + R + m };
    };

    // Could the player see a point at map (x, y)? Used to keep spawns out of sight.
    api.inView = function (x, y, maxD) {
      var dx = x - api.eye[0], dy = y - api.eye[2], d = Math.sqrt(dx * dx + dy * dy);
      if (d > (maxD || 3200)) return false;
      if (d < 70) return true;
      if (typeof Render !== 'undefined' && Render.isReady && Render.isReady()) {
        return Render.inViewOf ? Render.inViewOf(api, x, y, 10, 40) : Render.inView(x, y, 10, 40);
      }
      var a = Math.abs(wrap(Math.atan2(dy, dx) - api.yaw));
      return a < api.fov * 0.95 + 0.15;
    };

    // Projects a map point (ground level) to screen pixels.
    function project(wx, wy) {
      var e = api.eye, c = api.at;
      var fx = c[0] - e[0], fy = c[1] - e[1], fz = c[2] - e[2], fl = Math.hypot(fx, fy, fz) || 1;
      fx /= fl; fy /= fl; fz /= fl;
      var rx = -fz, rz = fx, rl = Math.hypot(rx, rz) || 1; rx /= rl; rz /= rl;
      var ux = -rz * fy, uy = rz * fx - rx * fz, uz = rx * fy;
      var px = wx - e[0], py = groundAt(wx, wy) - e[1], pz = wy - e[2];
      var zf = px * fx + py * fy + pz * fz;
      if (zf < 1) zf = 1;
      var f = (viewH / 2) / Math.tan(api.fov / 2);
      return [viewW / 2 + (px * rx + pz * rz) / zf * f, viewH / 2 - (px * ux + py * uy + pz * uz) / zf * f];
    }
    api.worldToScreenX = function (wx, wy) { return project(wx, wy === undefined ? ty : wy)[0]; };
    api.worldToScreenY = function (wy, wx) { return project(wx === undefined ? tx : wx, wy)[1]; };
    api.screenToWorldX = function () { return tx; };
    api.screenToWorldY = function () { return ty; };

    // Projects a map point at height h to [screen x, screen y, depth]; null when
    // behind the camera. Used for name tags over other players.
    api.projectPoint = function (wx, wy, h) {
      var e = api.eye, c = api.at;
      var fx = c[0] - e[0], fy = c[1] - e[1], fz = c[2] - e[2], fl = Math.hypot(fx, fy, fz) || 1;
      fx /= fl; fy /= fl; fz /= fl;
      var rx = -fz, rz = fx, rl = Math.hypot(rx, rz) || 1; rx /= rl; rz /= rl;
      var ux = -rz * fy, uy = rz * fx - rx * fz, uz = rx * fy;
      var px = wx - e[0], py = h - e[1], pz = wy - e[2];
      var zf = px * fx + py * fy + pz * fz;
      if (zf < 4) return null;
      var f = (viewH / 2) / Math.tan(api.fov / 2);
      return [viewW / 2 + (px * rx + pz * rz) / zf * f, viewH / 2 - (px * ux + py * uy + pz * uz) / zf * f, zf];
    };
    api.viewSize = function () { return [viewW, viewH]; };

    return api;
  }

  var main = make();
  main.create = make;                        // another independent camera (split screen)
  main.views = views;
  // The cameras the game is drawing; spawners keep new cars / people out of all of them.
  main.setViews = function (list) {
    views.length = 0;
    for (var i = 0; list && i < list.length; i++) views.push(list[i]);
  };
  function active() { return views.length ? views : [main]; }
  main.anyInView = function (x, y, maxD) {
    var L = active();
    for (var i = 0; i < L.length; i++) if (L[i].inView(x, y, maxD)) return true;
    return false;
  };
  main.anyInRect = function (x, y, margin) {
    var L = active();
    for (var i = 0; i < L.length; i++) {
      var r = L[i].viewRect(margin);
      if (x > r.left && x < r.right && y > r.top && y < r.bottom) return true;
    }
    return false;
  };
  // A crash or explosion at map (x, y): with one camera it simply shakes (as
  // before); with several, each shakes by how close the event is to it.
  main.shakeAt = function (amt, x, y) {
    if (views.length <= 1 || x === undefined) { main.addShake(amt); return; }
    for (var i = 0; i < views.length; i++) {
      var c = views[i], d = Math.hypot(c.getX() - x, c.getY() - y);
      var f = d < 400 ? 1 : Math.max(0, 1 - (d - 400) / 1200);
      if (f > 0) c.addShake(amt * f);
    }
  };
  return main;
})();
