'use strict';
/* NEON COAST CITY - procedural textures for the 3D renderer. Global Tex3D.
   Facades (day albedo with a reflectivity alpha channel + a night emissive
   layer), foliage, neon sign atlas, light/particle sprites. Every texture is
   painted on a canvas at start-up; nothing is loaded from files.

   Facade layout (world units): one texture repeat is 256 wide. Upper floors
   tile every 4 storeys (4 x 34 = 136 tall); the ground floor (46 tall) has
   its own texture. Canvases are painted top-down (row 0 = top of the wall). */
var Tex3D = (function () {
  var api = {};
  var K = 2;                       // canvas px per world unit
  var FW = 256, FLOOR = 34, GF = 46, UPH = FLOOR * 4;
  api.FW = FW; api.FLOOR = FLOOR; api.GF = GF; api.UPH = UPH;
  api.facades = {};
  api.ready = false;

  function cv(w, h) { return Gfx.canvas(w * K, h * K); }
  function ctx2(c) { var x = c.getContext('2d'); x.setTransform(K, 0, 0, K, 0, 0); return x; }
  var css = function (r, g, b) { return Gfx.css(r, g, b); };

  // Copies the red channel of `refl` into the alpha channel of `col`.
  function withAlpha(col, refl) {
    var x = col.getContext('2d'), w = col.width, h = col.height;
    var a = x.getImageData(0, 0, w, h), b = refl.getContext('2d').getImageData(0, 0, w, h);
    for (var i = 0; i < a.data.length; i += 4) a.data[i + 3] = Math.max(1, b.data[i]);
    x.putImageData(a, 0, 0);
    return col;
  }

  function gray(v) { return css(v, v, v); }

  // A set of three canvases painted together: colour, reflectivity, emissive.
  function layer(w, h) {
    var c = cv(w, h), r = cv(w, h), e = cv(w, h);
    var L = { c: c, r: r, e: e, cx: ctx2(c), rx: ctx2(r), ex: ctx2(e) };
    L.ex.fillStyle = '#000'; L.ex.fillRect(0, 0, w, h);
    L.rx.fillStyle = gray(20); L.rx.fillRect(0, 0, w, h);
    return L;
  }
  function finish(L) { return { day: withAlpha(L.c, L.r), emis: L.e }; }

  function noiseWall(x, w, h, base, amt, seed) {
    x.fillStyle = base; x.fillRect(0, 0, w, h);
    var r = U.makeRNG(seed);
    for (var i = 0; i < w * h / 40; i++) {
      var v = (r() - 0.5) * amt;
      x.fillStyle = v > 0 ? 'rgba(255,255,255,' + v + ')' : 'rgba(0,0,0,' + (-v) + ')';
      x.fillRect(r() * w, r() * h, 1 + r() * 3, 1 + r() * 3);
    }
  }

  // Interior light colour for a window (night layer).
  function interior(r, warm) {
    var t = r();
    var b = 0.55 + r() * 0.45;
    if (warm || t < 0.55) return [255 * b, 214 * b, 158 * b];
    if (t < 0.85) return [214 * b, 230 * b, 255 * b];
    return [255 * b, 246 * b, 228 * b];
  }
  function litPane(x, X, Y, w, h, rgb, r) {
    var g = x.createLinearGradient(0, Y, 0, Y + h);
    g.addColorStop(0, css(rgb[0], rgb[1], rgb[2]));
    g.addColorStop(1, css(rgb[0] * 0.55, rgb[1] * 0.55, rgb[2] * 0.55));
    x.fillStyle = g; x.fillRect(X, Y, w, h);
    if (r() < 0.3) { // blinds
      x.fillStyle = 'rgba(0,0,0,0.35)';
      var bh = h * (0.2 + r() * 0.5);
      x.fillRect(X, Y, w, bh);
    }
    if (r() < 0.12) { // someone at the window
      x.fillStyle = 'rgba(0,0,0,0.5)';
      var sx = X + r() * (w - 4);
      x.fillRect(sx, Y + h * 0.35, 3.5, h * 0.65);
      x.beginPath(); x.arc(sx + 1.75, Y + h * 0.3, 1.8, 0, 6.283); x.fill();
    }
  }

  /* ---------------- upper floors ---------------- */

  function glassUpper(gold) {
    var L = layer(FW, UPH), r = U.makeRNG(gold ? 77 : 71);
    var cx = L.cx, rx = L.rx, ex = L.ex;
    var base = gold ? [138, 118, 82] : [70, 92, 112];
    for (var f = 0; f < 4; f++) {
      var y0 = f * FLOOR;
      for (var i = 0; i < 16; i++) {
        var x0 = i * 16, b = 0.88 + r() * 0.18;
        var g = cx.createLinearGradient(0, y0, 0, y0 + 27);
        g.addColorStop(0, css(base[0] * 1.25 * b, base[1] * 1.25 * b, base[2] * 1.25 * b));
        g.addColorStop(1, css(base[0] * 0.75 * b, base[1] * 0.75 * b, base[2] * 0.75 * b));
        cx.fillStyle = g; cx.fillRect(x0, y0, 16, 27);
        cx.fillStyle = gold ? css(70, 58, 40) : css(36, 46, 58);
        cx.fillRect(x0, y0 + 27, 16, 7);
        rx.fillStyle = gray(236); rx.fillRect(x0, y0, 16, 27);
        rx.fillStyle = gray(170); rx.fillRect(x0, y0 + 27, 16, 7);
        litPane(ex, x0 + 0.8, y0 + 0.8, 14.4, 25.4, interior(r), r);
      }
      cx.fillStyle = gold ? '#b39a62' : '#a9b4bf';
      cx.fillRect(0, y0 + 26.6, FW, 0.9); cx.fillRect(0, y0, FW, 0.5);
      rx.fillStyle = gray(70); rx.fillRect(0, y0 + 26.6, FW, 0.9);
    }
    for (var m = 0; m <= 16; m++) {
      cx.fillStyle = gold ? '#c3a86c' : '#b8c2cc'; cx.fillRect(m * 16 - 0.6, 0, 1.2, UPH);
      rx.fillStyle = gray(60); rx.fillRect(m * 16 - 0.6, 0, 1.2, UPH);
      ex.fillStyle = '#000'; ex.fillRect(m * 16 - 0.8, 0, 1.6, UPH);
    }
    return finish(L);
  }

  function concreteUpper() {
    var L = layer(FW, UPH), r = U.makeRNG(81);
    var cx = L.cx, rx = L.rx, ex = L.ex;
    noiseWall(cx, FW, UPH, '#e2ded6', 0.08, 82);
    for (var f = 0; f < 4; f++) {
      var y0 = f * FLOOR;
      cx.fillStyle = 'rgba(0,0,0,0.12)'; cx.fillRect(0, y0 + FLOOR - 3, FW, 3);
      cx.fillStyle = 'rgba(255,255,255,0.35)'; cx.fillRect(0, y0 + FLOOR - 3.6, FW, 0.6);
      for (var i = 0; i < 8; i++) {
        var x0 = i * 32 + 4, wy = y0 + 6, ww = 24, wh = 21;
        cx.fillStyle = '#5d636a'; cx.fillRect(x0 - 0.8, wy - 0.8, ww + 1.6, wh + 1.6);
        var g = cx.createLinearGradient(0, wy, 0, wy + wh);
        g.addColorStop(0, '#6f8494'); g.addColorStop(1, '#2c3a46');
        cx.fillStyle = g; cx.fillRect(x0, wy, ww, wh);
        cx.fillStyle = '#5d636a'; cx.fillRect(x0 + ww / 2 - 0.5, wy, 1, wh);
        cx.fillStyle = 'rgba(0,0,0,0.18)'; cx.fillRect(x0, wy + wh, ww, 1.5);
        rx.fillStyle = gray(200); rx.fillRect(x0, wy, ww, wh);
        litPane(ex, x0, wy, ww, wh, interior(r), r);
        ex.fillStyle = '#000'; ex.fillRect(x0 + ww / 2 - 0.6, wy, 1.2, wh);
      }
    }
    return finish(L);
  }

  function decoUpper() {
    var L = layer(FW, UPH), r = U.makeRNG(91);
    var cx = L.cx, rx = L.rx, ex = L.ex;
    noiseWall(cx, FW, UPH, '#f6f3ec', 0.06, 92);
    for (var p = 0; p < 4; p++) { // pilasters
      cx.fillStyle = 'rgba(255,255,255,0.7)'; cx.fillRect(p * 64 + 28, 0, 8, UPH);
      cx.fillStyle = 'rgba(0,0,0,0.06)'; cx.fillRect(p * 64 + 36, 0, 1.2, UPH);
    }
    for (var f = 0; f < 4; f++) {
      var y0 = f * FLOOR;
      cx.fillStyle = 'rgba(0,0,0,0.1)'; cx.fillRect(0, y0 + 6, FW, 3);           // eyebrow shadow
      cx.fillStyle = '#ffffff'; cx.fillRect(0, y0 + FLOOR - 2, FW, 2);            // floor band
      for (var i = 0; i < 16; i++) {
        if (i % 4 === 2 && f % 2 === 1) continue;
        var x0 = i * 16 + 3, wy = y0 + 10, ww = 10, wh = 17;
        if (i % 4 === 1 || i % 4 === 2) { x0 = i * 16 + (i % 4 === 1 ? 4 : 2); }
        cx.fillStyle = '#ffffff'; cx.fillRect(x0 - 1, wy - 1, ww + 2, wh + 2);
        var g = cx.createLinearGradient(0, wy, 0, wy + wh);
        g.addColorStop(0, '#4f7e8a'); g.addColorStop(1, '#1f3d47');
        cx.fillStyle = g; cx.fillRect(x0, wy, ww, wh);
        cx.fillStyle = '#ffffff'; cx.fillRect(x0, wy + wh * 0.45, ww, 0.7);
        rx.fillStyle = gray(170); rx.fillRect(x0, wy, ww, wh);
        var col = interior(r, r() < 0.7);
        if (r() < 0.15) col = [255 * 0.8, 150 * 0.8, 190 * 0.8];
        litPane(ex, x0, wy, ww, wh, col, r);
      }
    }
    return finish(L);
  }

  function houseUpper() {
    var L = layer(FW, UPH), r = U.makeRNG(101);
    var cx = L.cx, rx = L.rx, ex = L.ex;
    noiseWall(cx, FW, UPH, '#f4efe4', 0.07, 102);
    for (var f = 0; f < 4; f++) {
      var y0 = f * FLOOR;
      for (var i = 0; i < 4; i++) {
        var x0 = i * 64 + 22, wy = y0 + 8, ww = 20, wh = 20;
        cx.fillStyle = '#3a5747'; cx.fillRect(x0 - 8, wy, 6, wh); cx.fillRect(x0 + ww + 2, wy, 6, wh);   // shutters
        cx.fillStyle = 'rgba(0,0,0,0.25)';
        for (var s = 0; s < 6; s++) { cx.fillRect(x0 - 8, wy + 2 + s * 3, 6, 0.6); cx.fillRect(x0 + ww + 2, wy + 2 + s * 3, 6, 0.6); }
        cx.fillStyle = '#ffffff'; cx.fillRect(x0 - 1.5, wy - 1.5, ww + 3, wh + 3);
        var g = cx.createLinearGradient(0, wy, 0, wy + wh);
        g.addColorStop(0, '#6d8794'); g.addColorStop(1, '#2d3f48');
        cx.fillStyle = g; cx.fillRect(x0, wy, ww, wh);
        cx.fillStyle = '#ffffff'; cx.fillRect(x0 + ww / 2 - 0.6, wy, 1.2, wh); cx.fillRect(x0, wy + wh / 2 - 0.6, ww, 1.2);
        cx.fillStyle = '#ffffff'; cx.fillRect(x0 - 3, wy + wh + 1.5, ww + 6, 2);
        rx.fillStyle = gray(150); rx.fillRect(x0, wy, ww, wh);
        litPane(ex, x0, wy, ww, wh, interior(r, true), r);
        ex.fillStyle = '#000'; ex.fillRect(x0 + ww / 2 - 0.7, wy, 1.4, wh); ex.fillRect(x0, wy + wh / 2 - 0.7, ww, 1.4);
      }
    }
    return finish(L);
  }

  function warehouseUpper() {
    var L = layer(FW, UPH), r = U.makeRNG(111);
    var cx = L.cx, rx = L.rx, ex = L.ex;
    cx.fillStyle = '#d3d6d8'; cx.fillRect(0, 0, FW, UPH);
    for (var x = 0; x < FW; x += 4) {
      cx.fillStyle = 'rgba(0,0,0,0.1)'; cx.fillRect(x, 0, 1.4, UPH);
      cx.fillStyle = 'rgba(255,255,255,0.25)'; cx.fillRect(x + 2, 0, 0.8, UPH);
    }
    rx.fillStyle = gray(60); rx.fillRect(0, 0, FW, UPH);
    // rust streaks
    for (var s = 0; s < 14; s++) {
      var sx = r() * FW, sy = r() * UPH;
      var g = cx.createLinearGradient(0, sy, 0, sy + 30);
      g.addColorStop(0, 'rgba(130,80,40,0.25)'); g.addColorStop(1, 'rgba(130,80,40,0)');
      cx.fillStyle = g; cx.fillRect(sx, sy, 2 + r() * 3, 30);
    }
    // clerestory strip on the top storey of every repeat
    for (var i = 0; i < 16; i++) {
      var x0 = i * 16 + 2, wy = 10;
      cx.fillStyle = '#4b5a63'; cx.fillRect(x0, wy, 12, 8);
      cx.fillStyle = 'rgba(255,255,255,0.3)'; cx.fillRect(x0, wy, 12, 1);
      rx.fillStyle = gray(150); rx.fillRect(x0, wy, 12, 8);
      if (r() < 0.5) { ex.fillStyle = css(200, 210, 190); ex.fillRect(x0, wy, 12, 8); }
    }
    cx.fillStyle = 'rgba(0,0,0,0.12)'; cx.fillRect(0, UPH - 2, FW, 2);
    return finish(L);
  }

  /* ---------------- ground floors ---------------- */

  function lobbyGround(gold, stone) {
    var L = layer(FW, GF), r = U.makeRNG(gold ? 121 : 123);
    var cx = L.cx, rx = L.rx, ex = L.ex;
    cx.fillStyle = stone || '#2e3236'; cx.fillRect(0, 0, FW, GF);
    cx.fillStyle = 'rgba(255,255,255,0.12)'; cx.fillRect(0, 7, FW, 0.6);
    for (var i = 0; i < 8; i++) {
      var x0 = i * 32 + 1.5, y0 = 8, w = 29, h = 36;
      var g = cx.createLinearGradient(0, y0, 0, y0 + h);
      g.addColorStop(0, gold ? '#6e6248' : '#4f6170'); g.addColorStop(1, '#1d2329');
      cx.fillStyle = g; cx.fillRect(x0, y0, w, h);
      cx.fillStyle = 'rgba(0,0,0,0.35)';                                      // interior silhouettes
      if (r() < 0.6) cx.fillRect(x0 + 4 + r() * 10, y0 + h - 12, 10 + r() * 8, 12);
      cx.fillStyle = gold ? '#c9ad70' : '#a6b0b9'; cx.fillRect(x0 + w / 2 - 0.4, y0, 0.8, h);
      rx.fillStyle = gray(205); rx.fillRect(x0, y0, w, h);
      var col = r() < 0.75 ? [255, 238, 210] : (r() < 0.5 ? [140, 255, 236] : [255, 150, 205]);
      var eg = ex.createLinearGradient(0, y0, 0, y0 + h);
      eg.addColorStop(0, css(col[0], col[1], col[2])); eg.addColorStop(1, css(col[0] * 0.5, col[1] * 0.5, col[2] * 0.5));
      ex.fillStyle = eg; ex.fillRect(x0, y0, w, h);
      ex.fillStyle = 'rgba(0,0,0,0.5)'; ex.fillRect(x0 + w / 2 - 0.6, y0, 1.2, h);
    }
    for (var m = 0; m <= 8; m++) { cx.fillStyle = gold ? '#8c7a55' : '#3d4349'; cx.fillRect(m * 32 - 1.5, 0, 3, GF); }
    cx.fillStyle = '#55595e'; cx.fillRect(0, GF - 2, FW, 2);
    return finish(L);
  }

  function decoGround() {
    var L = layer(FW, GF), r = U.makeRNG(131);
    var cx = L.cx, rx = L.rx, ex = L.ex;
    noiseWall(cx, FW, GF, '#f6f3ec', 0.05, 132);
    var aw = [['#d62839', '#ffffff'], ['#1d78b5', '#ffffff'], ['#2a9d8f', '#f4f1de'], ['#f4a261', '#ffffff']];
    for (var b = 0; b < 4; b++) {
      var x0 = b * 64 + 6, w = 52;
      var a = aw[b % aw.length];
      for (var s = 0; s < 13; s++) { cx.fillStyle = a[s % 2]; cx.fillRect(x0 + s * 4, 3, 4, 8); }
      cx.fillStyle = 'rgba(0,0,0,0.18)'; cx.fillRect(x0, 11, w, 2);
      var g = cx.createLinearGradient(0, 13, 0, 42);
      g.addColorStop(0, '#5a7f86'); g.addColorStop(1, '#1d2c31');
      cx.fillStyle = g; cx.fillRect(x0 + 2, 14, w - 4, 29);
      cx.fillStyle = '#ffffff'; cx.fillRect(x0 + w / 2 - 0.6, 14, 1.2, 29);
      cx.fillStyle = 'rgba(0,0,0,0.3)'; cx.fillRect(x0 + 6, 30, 12, 13); cx.fillRect(x0 + 30, 33, 14, 10);
      rx.fillStyle = gray(190); rx.fillRect(x0 + 2, 14, w - 4, 29);
      var col = [255, 200 + r() * 40, 140 + r() * 40];
      var eg = ex.createLinearGradient(0, 14, 0, 43);
      eg.addColorStop(0, css(col[0], col[1], col[2])); eg.addColorStop(1, css(col[0] * 0.45, col[1] * 0.45, col[2] * 0.45));
      ex.fillStyle = eg; ex.fillRect(x0 + 2, 14, w - 4, 29);
    }
    cx.fillStyle = 'rgba(0,0,0,0.12)'; cx.fillRect(0, GF - 3, FW, 3);
    return finish(L);
  }

  function houseGround() {
    var L = layer(FW, GF), r = U.makeRNG(141);
    var cx = L.cx, rx = L.rx, ex = L.ex;
    noiseWall(cx, FW, GF, '#f4efe4', 0.07, 142);
    for (var i = 0; i < 4; i++) {
      var x0 = i * 64;
      if (i === 1) { // front door with a lamp
        cx.fillStyle = '#ffffff'; cx.fillRect(x0 + 22, 10, 20, 36);
        cx.fillStyle = '#6b3e26'; cx.fillRect(x0 + 24, 12, 16, 34);
        cx.fillStyle = 'rgba(0,0,0,0.2)'; cx.fillRect(x0 + 26, 15, 5, 12); cx.fillRect(x0 + 33, 15, 5, 12); cx.fillRect(x0 + 26, 30, 5, 12); cx.fillRect(x0 + 33, 30, 5, 12);
        cx.fillStyle = '#d9b44a'; cx.fillRect(x0 + 37, 29, 1.6, 1.6);
        ex.fillStyle = css(255, 210, 140); ex.beginPath(); ex.arc(x0 + 46, 16, 2, 0, 6.283); ex.fill();
        continue;
      }
      var wx = x0 + 22, wy = 14, ww = 20, wh = 20;
      cx.fillStyle = '#3a5747'; cx.fillRect(wx - 8, wy, 6, wh); cx.fillRect(wx + ww + 2, wy, 6, wh);
      cx.fillStyle = '#ffffff'; cx.fillRect(wx - 1.5, wy - 1.5, ww + 3, wh + 3);
      var g = cx.createLinearGradient(0, wy, 0, wy + wh);
      g.addColorStop(0, '#6d8794'); g.addColorStop(1, '#2d3f48');
      cx.fillStyle = g; cx.fillRect(wx, wy, ww, wh);
      cx.fillStyle = '#ffffff'; cx.fillRect(wx + ww / 2 - 0.6, wy, 1.2, wh); cx.fillRect(wx, wy + wh / 2 - 0.6, ww, 1.2);
      rx.fillStyle = gray(150); rx.fillRect(wx, wy, ww, wh);
      litPane(ex, wx, wy, ww, wh, interior(r, true), r);
    }
    cx.fillStyle = 'rgba(0,0,0,0.15)'; cx.fillRect(0, GF - 3, FW, 3);
    return finish(L);
  }

  function warehouseGround() {
    var L = layer(FW, GF), r = U.makeRNG(151);
    var cx = L.cx, rx = L.rx, ex = L.ex;
    cx.fillStyle = '#cdd0d2'; cx.fillRect(0, 0, FW, GF);
    for (var x = 0; x < FW; x += 4) { cx.fillStyle = 'rgba(0,0,0,0.1)'; cx.fillRect(x, 0, 1.4, GF); }
    rx.fillStyle = gray(60); rx.fillRect(0, 0, FW, GF);
    var doors = [16, 144];
    for (var d = 0; d < doors.length; d++) {
      var x0 = doors[d];
      cx.fillStyle = '#e9c046'; cx.fillRect(x0 - 2, 6, 2, 40); cx.fillRect(x0 + 52, 6, 2, 40);
      cx.fillStyle = '#8e9599'; cx.fillRect(x0, 8, 52, 38);
      for (var s = 0; s < 19; s++) { cx.fillStyle = 'rgba(0,0,0,0.18)'; cx.fillRect(x0, 9 + s * 2, 52, 0.6); }
      cx.fillStyle = 'rgba(0,0,0,0.3)'; cx.fillRect(x0, 6, 52, 2);
      ex.fillStyle = css(255, 200, 120); ex.fillRect(x0 + 22, 2, 8, 2);
    }
    cx.fillStyle = '#56616a'; cx.fillRect(100, 18, 14, 28);
    cx.fillStyle = 'rgba(0,0,0,0.25)'; cx.fillRect(0, GF - 3, FW, 3);
    if (r() < 2) { ex.fillStyle = css(255, 180, 100); ex.fillRect(104, 14, 6, 2); }
    return finish(L);
  }

  function buildFacades() {
    function set(up, gr, grid, ggrid) {
      return { up: up.day, upE: up.emis, gr: gr.day, grE: gr.emis, grid: grid, ggrid: ggrid };
    }
    api.facades.glass = set(glassUpper(false), lobbyGround(false), [16, 4], [8, 1]);
    api.facades.glassGold = set(glassUpper(true), lobbyGround(true, '#3a3226'), [16, 4], [8, 1]);
    api.facades.concrete = set(concreteUpper(), lobbyGround(false, '#55524c'), [8, 4], [8, 1]);
    api.facades.deco = set(decoUpper(), decoGround(), [16, 4], [4, 1]);
    api.facades.house = set(houseUpper(), houseGround(), [4, 4], [4, 1]);
    api.facades.warehouse = set(warehouseUpper(), warehouseGround(), [16, 4], [4, 1]);
  }

  /* ---------------- foliage + bark ---------------- */

  function buildFoliage() {
    // palm frond: rib along x, leaflets fanning out (alpha cut-out)
    var f = Gfx.canvas(256, 64), x = f.getContext('2d'), r = U.makeRNG(161);
    x.lineCap = 'round';
    for (var i = 0; i < 70; i++) {
      var t = i / 70, px = 8 + t * 240;
      var len = 26 * Math.sin(Math.min(1, t * 1.15) * Math.PI) + 4;
      for (var s = -1; s <= 1; s += 2) {
        var g = 90 + r() * 60;
        x.strokeStyle = css(40 + r() * 30, g, 30 + r() * 20);
        x.lineWidth = 2.2 + r();
        x.beginPath(); x.moveTo(px, 32); x.quadraticCurveTo(px + 6, 32 + s * len * 0.5, px + 12, 32 + s * len); x.stroke();
      }
    }
    x.strokeStyle = '#8a7a3a'; x.lineWidth = 2.5;
    x.beginPath(); x.moveTo(4, 32); x.lineTo(252, 32); x.stroke();
    api.frond = f;

    // broadleaf canopy card: clusters of leaves with a soft dark core
    var l = Gfx.canvas(256, 256), lx = l.getContext('2d');
    var rl = U.makeRNG(171);
    for (var k = 0; k < 900; k++) {
      var a = rl() * 6.283, d = Math.sqrt(rl()) * 110;
      var cx = 128 + Math.cos(a) * d, cy = 128 + Math.sin(a) * d * 0.95;
      var sh = 0.55 + (1 - d / 110) * 0.25 + rl() * 0.3 - (cy - 128) / 600;
      lx.fillStyle = css(48 * sh, 104 * sh, 38 * sh);
      lx.beginPath(); lx.ellipse(cx, cy, 5 + rl() * 5, 3 + rl() * 3, rl() * 6.283, 0, 6.283); lx.fill();
    }
    api.leaves = l;

    // palm trunk: ringed bark
    var b = Gfx.canvas(64, 256), bx = b.getContext('2d'), rb = U.makeRNG(181);
    bx.fillStyle = '#8b7355'; bx.fillRect(0, 0, 64, 256);
    for (var y = 0; y < 256; y += 8) {
      var v = 0.8 + rb() * 0.3;
      bx.fillStyle = css(120 * v, 98 * v, 70 * v); bx.fillRect(0, y, 64, 5);
      bx.fillStyle = 'rgba(40,30,20,0.4)'; bx.fillRect(0, y + 5, 64, 1.5);
    }
    api.bark = b;
  }

  /* ---------------- signs, decals, sprites ---------------- */

  var SIGN_ROWS = 16;
  function buildSigns() {
    var names = ['PALMS', 'CORAL', 'AZURE', 'SUNSET', 'MARLIN', 'FLAMINGO', 'LAGUNA',
                 'BREAKERS', 'TIDES', 'OCEANA', 'PELICAN', 'MAREA', 'SEABREEZE', 'COLONY', 'HOTEL', 'MOTEL'];
    var c = Gfx.canvas(1024, 64 * SIGN_ROWS), x = c.getContext('2d');
    api.signUV = {};
    x.textAlign = 'center'; x.textBaseline = 'middle';
    for (var i = 0; i < names.length; i++) {
      var y = i * 64 + 32;
      x.font = 'italic 900 50px "Avenir Next Condensed", "Arial Narrow", "Helvetica Neue", Arial, sans-serif';
      var w = Math.min(1000, x.measureText(names[i]).width + 30);
      x.shadowColor = 'rgba(255,255,255,0.9)'; x.shadowBlur = 8;
      x.fillStyle = '#ffffff'; x.fillText(names[i], 512, y);
      x.shadowBlur = 0;
      api.signUV[names[i]] = [(512 - w / 2) / 1024, i / SIGN_ROWS, (512 + w / 2) / 1024, (i + 1) / SIGN_ROWS, w / 64];
    }
    api.signs = c;
  }

  function buildDecals() {
    var c = Gfx.canvas(256, 256), x = c.getContext('2d');
    x.fillStyle = '#3f444a'; x.beginPath(); x.arc(128, 128, 124, 0, 6.283); x.fill();
    x.strokeStyle = '#f2c230'; x.lineWidth = 10; x.beginPath(); x.arc(128, 128, 102, 0, 6.283); x.stroke();
    x.fillStyle = '#f4f4f4'; x.font = 'bold 130px Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText('H', 128, 134);
    api.helipad = c;
  }

  function buildSprites() {
    // light glow: a tiny hot core with a soft inverse-square halo (reads as a bulb, not a ball)
    var g = Gfx.canvas(128, 128), x = g.getContext('2d'), im = x.createImageData(128, 128);
    for (var gy = 0; gy < 128; gy++) {
      for (var gx = 0; gx < 128; gx++) {
        var rr = Math.hypot(gx - 63.5, gy - 63.5) / 64;
        var a = rr >= 1 ? 0 : (1 / (1 + Math.pow(rr / 0.055, 2)) * 0.9 + 0.1 * Math.pow(1 - rr, 3)) * Math.pow(1 - rr, 1.5);
        var o = (gy * 128 + gx) * 4;
        im.data[o] = im.data[o + 1] = im.data[o + 2] = 255;
        im.data[o + 3] = Math.round(Math.min(1, a) * 255);
      }
    }
    x.putImageData(im, 0, 0);
    api.glow = g;
    // soft puff for smoke / fire / dust
    var p = Gfx.canvas(64, 64), px = p.getContext('2d'), r = U.makeRNG(191);
    for (var i = 0; i < 26; i++) {
      var a = r() * 6.283, d = r() * 12, rr = 8 + r() * 12;
      var pg = px.createRadialGradient(32 + Math.cos(a) * d, 32 + Math.sin(a) * d, 0, 32 + Math.cos(a) * d, 32 + Math.sin(a) * d, rr);
      pg.addColorStop(0, 'rgba(255,255,255,0.22)'); pg.addColorStop(1, 'rgba(255,255,255,0)');
      px.fillStyle = pg; px.fillRect(0, 0, 64, 64);
    }
    api.puff = p;
    var w = Gfx.canvas(4, 4), wx = w.getContext('2d');
    wx.fillStyle = '#fff'; wx.fillRect(0, 0, 4, 4);
    api.white = w;
  }

  api.init = function () {
    if (api.ready) return;
    buildFacades();
    buildFoliage();
    buildSigns();
    buildDecals();
    buildSprites();
    api.ready = true;
  };

  return api;
})();
