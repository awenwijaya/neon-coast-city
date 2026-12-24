'use strict';
/* NEON COAST CITY - HUD drawn on its own 2D canvas over the 3D view.
   Global Hud: circular radar with blips, health, cash, clock, wanted stars,
   objective + timer, speedometer, district names, hint toasts, FPS.
   Multiplayer: one HUD per split-screen view, name tags and radar blips for
   the other players, per-view WASTED / BUSTED banners, and for online play
   the chat log, kill feed, connection line and the Tab scoreboard. */
var Hud = (function () {
  var api = {};
  var ctx = null;
  var map = null;            // offscreen city map, MAPS px per tile
  var MAPS = 3;
  var bigMap = false;
  var showFps = false;
  var fpsVal = 0;
  var visible = true;
  var cashShown = 0, cashGain = 0, cashGainT = 0, lastCash = null;
  var toastText = '', toastT = 0;
  var FONT = '"Avenir Next Condensed", "Avenir Next", "Arial Narrow", "Roboto Condensed", "Helvetica Neue", Arial, sans-serif';

  api.init = function (mainCtx) {
    ctx = mainCtx;
    buildMap();
  };

  api.setFps = function (v) { fpsVal = v; };
  api.toggleFps = function () { showFps = !showFps; };
  api.toggleMinimap = function () { bigMap = !bigMap; };
  api.setVisible = function (v) { visible = !!v; if (v) { lastCash = null; VS.length = 0; } };
  api.toast = function (text, dur) { toastText = text; toastT = dur || 4; };

  function buildMap() {
    var w = World.getWidth(), h = World.getHeight();
    map = document.createElement('canvas');
    map.width = w * MAPS; map.height = h * MAPS;
    var m = map.getContext('2d');
    var tiles = World.getTiles(), T = World.T;
    var cols = {};
    cols[T.GRASS] = '#3a5a44';
    cols[T.ROAD] = '#a7afbb';
    cols[T.SIDEWALK] = '#5d6878';
    cols[T.BUILDING] = '#3b4658';
    cols[T.WATER] = '#1f6c97';
    cols[T.SAND] = '#cdb886';
    cols[T.PARK] = '#3f7d4a';
    cols[T.BRIDGE] = '#a7afbb';
    cols[T.TREE] = '#356c3e';
    cols[T.MOUNT] = '#5d5a45';
    cols[T.PADDY] = '#6f9a48';
    m.fillStyle = '#2b3442'; m.fillRect(0, 0, map.width, map.height);
    for (var y = 0; y < h; y++) {
      for (var x = 0; x < w; x++) {
        var t = tiles[y * w + x];
        var c = cols[t];
        if (t === T.GRASS && !World.lotAt(x, y)) c = '#4a5566';
        m.fillStyle = c || '#000';
        m.fillRect(x * MAPS, y * MAPS, MAPS, MAPS);
      }
    }
    // building outlines for a crisper map
    var lots = World.getLots();
    m.strokeStyle = 'rgba(0,0,0,0.35)'; m.lineWidth = 1;
    for (var i = 0; i < lots.length; i++) {
      var L = lots[i];
      if (L.kind !== 'building') continue;
      m.strokeRect(L.x0 * MAPS + 0.5, L.y0 * MAPS + 0.5, (L.x1 - L.x0) * MAPS - 1, (L.y1 - L.y0) * MAPS - 1);
    }
  }

  function text(str, x, y, size, color, align, weight, italic) {
    ctx.font = (italic ? 'italic ' : '') + (weight || 700) + ' ' + size + 'px ' + FONT;
    ctx.textAlign = align || 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(3, size * 0.16);
    ctx.strokeStyle = 'rgba(0,0,0,0.75)';
    ctx.strokeText(str, x, y);
    ctx.fillStyle = color;
    ctx.fillText(str, x, y);
  }

  function star(cx, cy, r, filled, alpha) {
    ctx.beginPath();
    for (var i = 0; i < 10; i++) {
      var a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.45 : r;
      if (i === 0) ctx.moveTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
      else ctx.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
    }
    ctx.closePath();
    ctx.lineJoin = 'round';
    if (filled) {
      ctx.globalAlpha = alpha;
      ctx.lineWidth = 3.5; ctx.strokeStyle = 'rgba(0,0,0,0.8)'; ctx.stroke();
      var g = ctx.createLinearGradient(cx, cy - r, cx, cy + r);
      g.addColorStop(0, '#fff1a8'); g.addColorStop(0.5, '#f7c948'); g.addColorStop(1, '#d68f1a');
      ctx.fillStyle = g; ctx.fill();
      ctx.globalAlpha = 1;
    } else {
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.stroke();
      ctx.lineWidth = 1.4; ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.stroke();
    }
  }

  function clock(tod) {
    var hrs = tod * 24, h = Math.floor(hrs), m = Math.floor((hrs - h) * 60);
    var ap = h >= 12 ? 'PM' : 'AM', h12 = h % 12 || 12;
    return h12 + ':' + (m < 10 ? '0' : '') + m + ' ' + ap;
  }

  function money(v) {
    var s = String(Math.abs(Math.round(v)));
    return '$' + s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }

  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  /* ---------------- radar ---------------- */

  function drawRadar(G, w, h, dt, V) {
    var p = V.ctrl.p, cam = V.cam;
    var car = p.inCar;
    var px = car ? car.x : p.x, py = car ? car.y : p.y;
    var R = bigMap ? Math.min(w, h) * 0.36 : 78;
    var cx = bigMap ? w / 2 : 22 + R, cy = bigMap ? h / 2 : h - 40 - R;
    var range = bigMap ? World.getWorldW() * 0.55 : 1300;   // world px from centre to rim
    // the small radar turns with the camera (camera forward = up)
    var rot = bigMap || typeof cam.yaw !== 'number' ? 0 : -(cam.yaw + Math.PI / 2);
    var rc = Math.cos(rot), rs = Math.sin(rot);
    var k = R / range;                                       // screen px per world px
    var mapK = MAPS / CFG.TILE;                              // map px per world px
    var mx = bigMap ? World.getWorldW() / 2 : px, my = bigMap ? World.getWorldH() / 2 : py;

    ctx.save();
    // backing + rim
    ctx.beginPath(); ctx.arc(cx, cy, R + 5, 0, 6.283);
    ctx.fillStyle = 'rgba(8,12,20,0.72)'; ctx.fill();
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, 6.283); ctx.clip();
    ctx.globalAlpha = 0.92;
    var srcR = range * mapK * (rot ? 1.42 : 1);
    ctx.save();
    ctx.translate(cx, cy); ctx.rotate(rot);
    var dR = R * (rot ? 1.42 : 1);
    ctx.drawImage(map, mx * mapK - srcR, my * mapK - srcR, srcR * 2, srcR * 2, -dR, -dR, dR * 2, dR * 2);
    ctx.restore();
    ctx.globalAlpha = 1;
    var rg = ctx.createRadialGradient(cx, cy, R * 0.55, cx, cy, R);
    rg.addColorStop(0, 'rgba(0,0,0,0)'); rg.addColorStop(1, 'rgba(0,0,0,0.45)');
    ctx.fillStyle = rg; ctx.fillRect(cx - R, cy - R, R * 2, R * 2);

    function toR(wx, wy) {
      var dx = (wx - mx) * k, dy = (wy - my) * k;
      return [cx + dx * rc - dy * rs, cy + dx * rs + dy * rc];
    }
    function clampEdge(q, pad) {
      var dx = q[0] - cx, dy = q[1] - cy, d = Math.sqrt(dx * dx + dy * dy), lim = R - pad;
      if (d > lim) { q[0] = cx + dx / d * lim; q[1] = cy + dy / d * lim; return true; }
      return false;
    }
    ctx.restore();

    // mission markers (clamped to the rim when far away)
    var marks = Missions.getMarkers();
    for (var i = 0; i < marks.length; i++) {
      var m = marks[i], q = toR(m.x, m.y);
      var edge = clampEdge(q, 6);
      ctx.beginPath(); ctx.arc(q[0], q[1], edge ? 4.5 : 5.5, 0, 6.283);
      ctx.fillStyle = m.color; ctx.fill();
      ctx.lineWidth = 1.6; ctx.strokeStyle = 'rgba(0,0,0,0.85)'; ctx.stroke();
    }
    // police blips
    var cars = Vehicles.list, flash = Math.sin(G.time * 12) > 0;
    for (i = 0; i < cars.length; i++) {
      var c = cars[i];
      if (!c.active || !c.isPolice) continue;
      var pq = toR(c.x, c.y);
      if (clampEdge(pq, 5) && !bigMap) { /* still show on rim */ }
      ctx.fillStyle = flash ? '#ff3b4f' : '#3b6bff';
      ctx.beginPath(); ctx.arc(pq[0], pq[1], 3.6, 0, 6.283); ctx.fill();
      ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(0,0,0,0.8)'; ctx.stroke();
    }
    // other players: an arrow in their colour, pointing where they face
    // (pinned to the rim when far; a dot would read as a mission marker)
    var others = V.others || [];
    for (i = 0; i < others.length; i++) {
      var o = others[i], oq = toR(o.x, o.y);
      clampEdge(oq, 7);
      ctx.save();
      ctx.translate(oq[0], oq[1]); ctx.rotate((o.inCar ? o.inCar.angle : o.angle || 0) + rot);
      ctx.beginPath(); ctx.moveTo(7.5, 0); ctx.lineTo(-5, -5.5); ctx.lineTo(-2, 0); ctx.lineTo(-5, 5.5); ctx.closePath();
      ctx.fillStyle = o.alive ? o.color : 'rgba(150,150,150,0.9)'; ctx.fill();
      ctx.lineWidth = 1.6; ctx.strokeStyle = '#ffffff'; ctx.stroke();
      ctx.restore();
    }
    // player arrow
    var me = toR(px, py), ang = (car ? car.angle : p.angle) + rot;
    ctx.save();
    ctx.translate(me[0], me[1]); ctx.rotate(ang);
    ctx.beginPath(); ctx.moveTo(8, 0); ctx.lineTo(-5.5, -5.5); ctx.lineTo(-2.5, 0); ctx.lineTo(-5.5, 5.5); ctx.closePath();
    ctx.fillStyle = '#ffffff'; ctx.fill();
    ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(0,0,0,0.85)'; ctx.stroke();
    ctx.restore();

    // rim + north
    ctx.beginPath(); ctx.arc(cx, cy, R + 1.5, 0, 6.283);
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, R + 4.5, 0, 6.283);
    ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.stroke();
    var nx = cx + rs * (R + 1), ny = cy - rc * (R + 1);
    ctx.beginPath(); ctx.arc(nx, ny, 8, 0, 6.283);
    ctx.fillStyle = '#121822'; ctx.fill();
    text('N', nx, ny + 4.5, 11, '#ffffff', 'center', 800);

    // split screen: whose half this is, above the radar
    if (V.label && !bigMap) text(V.label, cx, cy - R - 14, 16, p.color || '#ffffff', 'center', 900, true);

    if (!bigMap) {
      // health + stamina-style bar beneath the radar
      var bw = R * 2, bx = cx - R, by = cy + R + 14;
      var frac = U.clamp(V.ctrl.getHp() / CFG.PLAYER.MAXHP, 0, 1);
      roundRect(bx - 2, by - 2, bw + 4, 10, 4);
      ctx.fillStyle = 'rgba(8,12,20,0.75)'; ctx.fill();
      var col = frac > 0.5 ? '#4fd36b' : (frac > 0.25 ? '#f2c14e' : '#ff4a5a');
      if (frac > 0) {
        roundRect(bx, by, Math.max(4, bw * frac), 6, 3);
        var hg = ctx.createLinearGradient(0, by, 0, by + 6);
        hg.addColorStop(0, col); hg.addColorStop(1, Gfx.shade(col, 0.7));
        ctx.fillStyle = hg; ctx.fill();
      }
    }
  }

  /* ---------------- main draw ---------------- */

  var lastT = 0, VS = [];
  // views: [{ x, y, w, h (CSS px), ctrl (Player controller), cam, seq, label, others }]
  // Without views: one full-screen HUD for Player / Camera (single player, tests).
  api.draw = function (G, w, h, views) {
    if (!ctx || !visible || G.state === 'title') return;
    var dt = Math.min(0.1, Math.max(0, G.time - lastT)); lastT = G.time;
    if (!views) views = [{ x: 0, y: 0, w: w, h: h, ctrl: Player, cam: Camera, seq: null, others: [] }];
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    var split = views.length > 1;
    // cash counter animation (shared by every view)
    if (lastCash === null) { lastCash = G.cash; cashShown = G.cash; }
    if (G.cash !== lastCash) {
      var diff = G.cash - lastCash;
      if (diff > 0) { cashGain = diff; cashGainT = 2.5; }
      lastCash = G.cash;
    }
    cashShown += (G.cash - cashShown) * Math.min(1, dt * 6);
    if (Math.abs(G.cash - cashShown) < 1) cashShown = G.cash;
    if (cashGainT > 0) cashGainT -= dt;
    for (var vi = 0; vi < views.length; vi++) {
      var V = views[vi];
      ctx.save();
      ctx.beginPath(); ctx.rect(V.x, V.y, V.w, V.h); ctx.clip();
      ctx.translate(V.x, V.y);
      drawView(G, V, V.w, V.h, dt, VS[vi] || (VS[vi] = { district: '', districtT: 0 }), split);
      ctx.restore();
    }
    if (split) {
      // seam between the two halves
      for (var s2 = 1; s2 < views.length; s2++) {
        var sy = views[s2].y;
        ctx.fillStyle = 'rgba(0,0,0,0.85)'; ctx.fillRect(0, sy - 2, w, 4);
        ctx.fillStyle = 'rgba(255,111,165,0.55)'; ctx.fillRect(0, sy - 0.5, w, 1);
      }
    }
    drawGlobal(G, w, h, dt);
  };

  function drawView(G, V, w, h, dt, st, split) {
    var p = V.ctrl.p;
    drawTags(V, w, h);
    drawRadar(G, w, h, dt, V);

    // --- top-right: clock, cash, wanted level ---
    var rx = w - 26;
    text(clock(G.tod), rx, 34, 18, 'rgba(255,255,255,0.92)', 'right', 600);
    text(money(cashShown), rx, 72, 38, '#7ee08a', 'right', 800, true);
    if (cashGainT > 0) {
      ctx.globalAlpha = Math.min(1, cashGainT);
      text('+' + money(cashGain), rx, 98, 20, '#b8ffc2', 'right', 700, true);
      ctx.globalAlpha = 1;
    }
    var stars = Police.getStars();
    var seen = Police.canSee ? Police.canSee(p) : false;
    var blink = (seen && stars > 0) ? 0.45 + 0.55 * (Math.sin(G.time * 10) > 0 ? 1 : 0) : 1;
    for (var i = 0; i < 5; i++) {
      star(rx - 12 - (4 - i) * 30, 126, 12, i < stars, i < stars ? blink : 1);
    }

    // --- objective + timer (bottom centre, subtitle style) ---
    var obj = Missions.getObjective();
    var tl = Missions.timeLeft ? Missions.timeLeft() : 0;
    if (obj) {
      ctx.font = '600 21px ' + FONT;
      var tw = ctx.measureText(obj).width;
      var g = ctx.createLinearGradient(w / 2 - tw / 2 - 60, 0, w / 2 + tw / 2 + 60, 0);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.2, 'rgba(0,0,0,0.5)');
      g.addColorStop(0.8, 'rgba(0,0,0,0.5)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.fillRect(w / 2 - tw / 2 - 60, h - 74, tw + 120, 36);
      text(obj, w / 2, h - 49, 21, '#ffffff', 'center', 600);
    }
    if (tl > 0) {
      var mm = Math.floor(tl / 60), ss = Math.floor(tl % 60);
      var low = tl < 10;
      text(mm + ':' + (ss < 10 ? '0' : '') + ss, w / 2, 50, 34, low ? '#ff6b6b' : '#ffffff', 'center', 800);
    }

    // --- speedometer (bottom-right, in a car) ---
    var by = h - 34;
    if (p.inCar) {
      var c = p.inCar, v = CFG.VEH[c.type] || CFG.VEH.sedan;
      var kmh = Math.round(Math.abs(c.speed) * 0.62);
      var gx = w - 90, gy = h - 78, gr = 54;
      var f = U.clamp(Math.abs(c.speed) / v.maxSpeed, 0, 1);
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(gx, gy, gr, Math.PI * 0.8, Math.PI * 2.2);
      ctx.lineWidth = 8; ctx.strokeStyle = 'rgba(8,12,20,0.6)'; ctx.stroke();
      if (f > 0.005) {
        ctx.beginPath(); ctx.arc(gx, gy, gr, Math.PI * 0.8, Math.PI * (0.8 + 1.4 * f));
        var sg = ctx.createLinearGradient(gx - gr, 0, gx + gr, 0);
        sg.addColorStop(0, '#5ee7ff'); sg.addColorStop(0.7, '#ffd166'); sg.addColorStop(1, '#ff5a5a');
        ctx.lineWidth = 5; ctx.strokeStyle = sg; ctx.stroke();
      }
      text(String(kmh), gx, gy + 12, 40, '#ffffff', 'center', 800, true);
      text('KM/H', gx, gy + 32, 13, 'rgba(255,255,255,0.75)', 'center', 700);
      var dmg = U.clamp(c.hp / c.maxHp, 0, 1);
      roundRect(gx - 40, gy + 42, 80, 5, 2.5); ctx.fillStyle = 'rgba(8,12,20,0.7)'; ctx.fill();
      roundRect(gx - 40, gy + 42, Math.max(3, 80 * dmg), 5, 2.5);
      ctx.fillStyle = dmg > 0.4 ? '#9fb3c8' : '#ff7a45'; ctx.fill();
      by = h - 160;
    }

    // --- district name (on change) ---
    var dn = World.getDistrictName(p.x, p.y);
    if (dn !== st.district) { st.district = dn; st.districtT = 4; }
    if (st.districtT > 0) {
      st.districtT -= dt;
      ctx.globalAlpha = Math.min(1, st.districtT, (4 - st.districtT) * 3);
      text(st.district, w - 26, by, 30, '#ffffff', 'right', 800, true);
      ctx.globalAlpha = 1;
    }

    // --- WASTED / BUSTED for this half (single player uses the DOM overlay) ---
    if (split && V.seq) deathBanner(V.seq, w, h);
  }

  /* ---------------- name tags over other players ---------------- */

  function drawTags(V, w, h) {
    var others = V.others || [], cam = V.cam;
    if (!cam || !cam.projectPoint) return;
    for (var i = 0; i < others.length; i++) {
      var o = others[i];
      var gx = o.inCar ? o.inCar.x : o.x, gy = o.inCar ? o.inCar.y : o.y;
      var gz = (typeof Ground !== 'undefined' && World.getTiles && World.getTiles()) ? Ground.heightAt(gx, gy) : 0;
      var q = cam.projectPoint(gx, gy, gz + (o.inCar ? 34 : 25));
      if (!q || q[2] > 1800 || q[0] < -60 || q[0] > w + 60 || q[1] < -30 || q[1] > h + 30) continue;
      var size = U.clamp(15 - q[2] / 160, 10, 15);
      ctx.globalAlpha = U.clamp(1.6 - q[2] / 1200, 0.35, 1);
      text(o.name, q[0], q[1], size, o.color, 'center', 800);
      // health pip
      var bw = 34, fr = U.clamp(o.hp / CFG.PLAYER.MAXHP, 0, 1);
      ctx.fillStyle = 'rgba(8,12,20,0.75)'; ctx.fillRect(q[0] - bw / 2 - 1, q[1] + 4, bw + 2, 5);
      ctx.fillStyle = fr > 0.5 ? '#4fd36b' : (fr > 0.25 ? '#f2c14e' : '#ff4a5a');
      ctx.fillRect(q[0] - bw / 2, q[1] + 5, bw * fr, 3);
      ctx.globalAlpha = 1;
    }
  }

  function deathBanner(seq, w, h) {
    var a = Math.min(1, seq.t * 2.5), busted = seq.kind === 'busted';
    ctx.globalAlpha = a;
    var bh = Math.min(120, h * 0.26), by = h * 0.5 - bh / 2;
    var g = ctx.createLinearGradient(0, by, 0, by + bh);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.15, 'rgba(0,0,0,0.62)');
    g.addColorStop(0.85, 'rgba(0,0,0,0.62)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(0, by, w, bh);
    var size = Math.min(84, h * 0.17);
    ctx.save();
    ctx.shadowColor = busted ? 'rgba(80,140,255,0.6)' : 'rgba(255,40,60,0.55)'; ctx.shadowBlur = 24;
    text(busted ? 'BUSTED' : 'WASTED', w / 2, h * 0.5 + size * 0.32, size, busted ? '#8fc3ff' : '#ff3b4a', 'center', 900, true);
    ctx.restore();
    if (seq.sub) text(seq.sub.toUpperCase(), w / 2, h * 0.5 + size * 0.32 + 26, 15, 'rgba(255,255,255,0.85)', 'center', 700);
    ctx.globalAlpha = 1;
  }

  /* ---------------- full-screen layer: toast, FPS, online ---------------- */

  function drawGlobal(G, w, h, dt) {
    // --- hint toast (top-left) ---
    if (toastT > 0) {
      toastT -= dt;
      var a = Math.min(1, toastT * 2, (5 - toastT) * 4);
      ctx.globalAlpha = Math.max(0, a);
      ctx.font = '600 17px ' + FONT;
      var ww = ctx.measureText(toastText).width + 36;
      roundRect(22, 22, ww, 44, 6); ctx.fillStyle = 'rgba(8,12,20,0.78)'; ctx.fill();
      ctx.fillStyle = '#29e6ff'; ctx.fillRect(22, 22, 4, 44);
      ctx.fillStyle = '#ffffff'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText(toastText, 40, 45);
      ctx.globalAlpha = 1;
    }

    if (showFps) text(fpsVal + ' FPS', 24, toastT > 0 ? 92 : 34, 14, '#9cff8a', 'left', 700);
    if (typeof Net !== 'undefined' && Net.isOnline && Net.isOnline()) drawOnline(G, w, h, dt);
  }

  /* ---------------- online: chat, kill feed, scoreboard ---------------- */

  function drawOnline(G, w, h, dt) {
    var now = Net.now();
    // connection line (top centre, small)
    var sc = Net.getScores();
    var line = 'ONLINE  \u00b7  ' + Net.roomName() + '  \u00b7  ' + sc.length + ' player' + (sc.length === 1 ? '' : 's') + '  \u00b7  ' + Net.getPing() + ' ms';
    ctx.globalAlpha = 0.85;
    text(line, w / 2, 22, 13, 'rgba(255,255,255,0.8)', 'center', 700);
    ctx.globalAlpha = 1;

    // kill feed / join-leave (right, under the wanted stars)
    var feed = Net.getFeed(), fy = 160;
    for (var i = 0; i < feed.length; i++) {
      var f = feed[i], age = (now - f.t) / 1000;
      if (age > 7) continue;
      ctx.globalAlpha = U.clamp(7 - age, 0, 1);
      text(f.text, w - 26, fy, 15, f.color || '#ffffff', 'right', 700);
      fy += 21;
    }
    ctx.globalAlpha = 1;

    // chat log (left, above the radar); everything while typing, recent lines otherwise
    var chat = Net.getChat(), open = Net.isChatOpen(), cy = h - 238;
    ctx.font = '600 15px ' + FONT;
    for (var c = chat.length - 1, n = 0; c >= 0 && n < 8; c--) {
      var m = chat[c], ca = (now - m.t) / 1000;
      if (!open && ca > 12) continue;
      ctx.globalAlpha = open ? 1 : U.clamp(12 - ca, 0, 1);
      var who = m.name + ': ';
      ctx.font = '800 15px ' + FONT;
      var ww = ctx.measureText(who).width;
      text(who, 24, cy, 15, m.color || '#ffd27a', 'left', 800);
      text(m.text, 24 + ww, cy, 15, '#ffffff', 'left', 600);
      cy -= 20; n++;
    }
    ctx.globalAlpha = 1;
    if (!open && chat.length === 0 && (now - Net.joinedAt()) < 15000) {
      text('Enter: chat   \u00b7   Tab: players', 24, cy, 13, 'rgba(255,255,255,0.6)', 'left', 600);
    }

    if (Input.isDown('Tab')) scoreboard(sc, w, h);
  }

  function scoreboard(sc, w, h) {
    var rows = sc.slice().sort(function (a, b) { return (b.k - a.k) || (a.d - b.d); });
    var bw = 460, rh = 30, bh = 74 + rows.length * rh, bx = w / 2 - bw / 2, by = Math.max(40, h / 2 - bh / 2);
    roundRect(bx, by, bw, bh, 8); ctx.fillStyle = 'rgba(8,10,20,0.86)'; ctx.fill();
    ctx.fillStyle = '#ff6fa5'; ctx.fillRect(bx, by, bw, 3);
    text('PLAYERS  \u00b7  ' + Net.roomName().toUpperCase(), bx + 22, by + 34, 18, '#ffffff', 'left', 800, true);
    var hy = by + 58;
    text('KILLS', bx + bw - 170, hy, 12, 'rgba(255,255,255,0.55)', 'right', 700);
    text('DEATHS', bx + bw - 95, hy, 12, 'rgba(255,255,255,0.55)', 'right', 700);
    text('PING', bx + bw - 22, hy, 12, 'rgba(255,255,255,0.55)', 'right', 700);
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i], y = hy + 26 + i * rh, me = r.id === Net.myId();
      if (me) { ctx.fillStyle = 'rgba(255,255,255,0.07)'; ctx.fillRect(bx + 10, y - 20, bw - 20, rh - 2); }
      ctx.beginPath(); ctx.arc(bx + 30, y - 5, 6, 0, 6.283); ctx.fillStyle = r.color; ctx.fill();
      text(r.name + (me ? '  (you)' : ''), bx + 46, y, 16, '#ffffff', 'left', me ? 800 : 600);
      text(String(r.k), bx + bw - 170, y, 16, '#7ee08a', 'right', 800);
      text(String(r.d), bx + bw - 95, y, 16, '#ff8a8a', 'right', 800);
      text(r.ping >= 0 ? String(r.ping) : '-', bx + bw - 22, y, 15, 'rgba(255,255,255,0.75)', 'right', 600);
    }
  }

  return api;
})();
