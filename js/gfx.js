'use strict';
/* NEON COAST CITY - procedural texture helpers. Global Gfx.
   Everything is generated at runtime from code (no image files): colour
   helpers, tileable value noise and the ground / roof materials used by
   ground.js and tex3d.js. Nothing touches the DOM until Gfx.init(). */
var Gfx = (function () {
  var api = {};
  var D = 2;                      // texture density: texture px per world unit
  api.D = D;
  api.ready = false;

  var scratch = null;             // context used to create patterns
  api.mat = {};                   // name -> canvas (256x256 = 128 world units)
  api.pat = {};                   // name -> CanvasPattern (world-scaled)

  /* ---------------- small helpers ---------------- */

  function canvas(w, h) {
    var c = document.createElement('canvas');
    c.width = Math.max(1, Math.ceil(w));
    c.height = Math.max(1, Math.ceil(h));
    return c;
  }
  api.canvas = canvas;

  function rgb(hex) {
    if (hex.charAt(0) !== '#') return [128, 128, 128];
    if (hex.length === 4) hex = '#' + hex[1] + hex[1] + hex[2] + hex[2] + hex[3] + hex[3];
    var n = parseInt(hex.slice(1, 7), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function css(r, g, b, a) {
    r = Math.max(0, Math.min(255, r | 0)); g = Math.max(0, Math.min(255, g | 0)); b = Math.max(0, Math.min(255, b | 0));
    return a === undefined ? 'rgb(' + r + ',' + g + ',' + b + ')' : 'rgba(' + r + ',' + g + ',' + b + ',' + a + ')';
  }
  function shade(hex, f) { var c = rgb(hex); return css(c[0] * f, c[1] * f, c[2] * f); }
  function mix(a, b, t) {
    var x = rgb(a), y = rgb(b);
    return css(x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t);
  }
  api.rgb = rgb; api.css = css; api.shade = shade; api.mix = mix;

  // Integer hash -> [0,1). Stable across chunks (position-based randomness).
  function hash(x, y, s) {
    var h = (x | 0) * 374761393 + (y | 0) * 668265263 + (s | 0) * 1442695041;
    h = (h ^ (h >>> 13)) * 1274126177;
    h = h ^ (h >>> 16);
    return (h >>> 0) / 4294967296;
  }
  api.hash = hash;

  // Periodic (tileable) fractal value noise, values 0..1.
  function pnoise(N, base, oct, seed) {
    var out = new Float32Array(N * N), amp = 1, tot = 0;
    for (var o = 0; o < oct; o++) {
      var c = base * Math.pow(2, o);
      if (c > N) break;
      var r = U.makeRNG((seed + o * 7919) >>> 0), lat = new Float32Array(c * c);
      for (var i = 0; i < c * c; i++) lat[i] = r();
      var step = N / c;
      for (var y = 0; y < N; y++) {
        var gy = y / step, y0 = Math.floor(gy), fy = gy - y0;
        fy = fy * fy * (3 - 2 * fy);
        var r0 = (y0 % c) * c, r1 = ((y0 + 1) % c) * c;
        for (var x = 0; x < N; x++) {
          var gx = x / step, x0 = Math.floor(gx), fx = gx - x0;
          fx = fx * fx * (3 - 2 * fx);
          var xa = x0 % c, xb = (x0 + 1) % c;
          var v = (lat[r0 + xa] * (1 - fx) + lat[r0 + xb] * fx) * (1 - fy) +
                  (lat[r1 + xa] * (1 - fx) + lat[r1 + xb] * fx) * fy;
          out[y * N + x] += v * amp;
        }
      }
      tot += amp; amp *= 0.5;
    }
    for (var k = 0; k < out.length; k++) out[k] /= tot;
    return out;
  }
  api.pnoise = pnoise;

  function pixelTex(N, fn) {
    var c = canvas(N, N), x = c.getContext('2d');
    var img = x.createImageData(N, N), d = img.data, col = [0, 0, 0, 255];
    for (var y = 0; y < N; y++) {
      for (var xx = 0; xx < N; xx++) {
        var i = y * N + xx;
        col[3] = 255;
        fn(xx, y, i, col);
        d[i * 4] = col[0]; d[i * 4 + 1] = col[1]; d[i * 4 + 2] = col[2]; d[i * 4 + 3] = col[3];
      }
    }
    x.putImageData(img, 0, 0);
    return c;
  }
  api.pixelTex = pixelTex;

  function smooth(a, b, v) { var t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); }
  api.smooth = smooth;

  /* ---------------- ground + roof materials ---------------- */

  function buildMaterials() {
    var N = 256, M = api.mat;
    var n1 = pnoise(N, 4, 5, 11), n2 = pnoise(N, 32, 2, 12), n3 = pnoise(N, 64, 2, 13);
    var r = U.makeRNG(17);

    M.asphalt = pixelTex(N, function (x, y, i, c) {
      var g = r();
      var v = 0.74 + n1[i] * 0.34 + (n2[i] - 0.5) * 0.14 + (g - 0.5) * 0.18;
      if (g > 0.988) v += 0.42; else if (g < 0.008) v -= 0.3;
      c[0] = 60 * v; c[1] = 62 * v; c[2] = 67 * v;
    });
    M.lot = pixelTex(N, function (x, y, i, c) {
      var g = r();
      var v = 0.8 + n1[i] * 0.28 + (g - 0.5) * 0.16;
      if (g > 0.99) v += 0.3;
      c[0] = 84 * v; c[1] = 86 * v; c[2] = 90 * v;
    });
    M.concrete = pixelTex(N, function (x, y, i, c) {
      var g = r();
      var v = 0.9 + n1[i] * 0.14 + (n3[i] - 0.5) * 0.06 + (g - 0.5) * 0.07;
      if (g < 0.004) v -= 0.15;
      c[0] = 206 * v; c[1] = 201 * v; c[2] = 192 * v;
    });
    M.alley = pixelTex(N, function (x, y, i, c) {
      var g = r();
      var v = 0.8 + n1[i] * 0.22 + (g - 0.5) * 0.1;
      c[0] = 150 * v; c[1] = 146 * v; c[2] = 140 * v;
    });
    M.grass = pixelTex(N, function (x, y, i, c) {
      var g = r();
      var t = n1[i] * 0.7 + n3[i] * 0.45 - 0.15 + (g - 0.5) * 0.22;
      c[0] = 50 + t * 52; c[1] = 92 + t * 62; c[2] = 36 + t * 30;
    });
    var nS = pnoise(N, 8, 4, 31);
    M.sand = pixelTex(N, function (x, y, i, c) {
      var g = r();
      var rip = Math.sin(y * 0.55 + nS[i] * 26) * 0.018;
      var v = 0.93 + n1[i] * 0.09 + rip + (g - 0.5) * 0.07;
      c[0] = 238 * v; c[1] = 219 * v; c[2] = 175 * v;
    });
    M.gravel = pixelTex(N, function (x, y, i, c) {
      var g = r();
      var v = 0.7 + n2[i] * 0.2 + g * 0.3;
      c[0] = 128 * v; c[1] = 127 * v; c[2] = 124 * v;
    });
    M.membrane = pixelTex(N, function (x, y, i, c) {
      var g = r();
      var v = 0.93 + n1[i] * 0.07 + (g - 0.5) * 0.04;
      if (y % 48 < 2) v -= 0.05;
      c[0] = 232 * v; c[1] = 230 * v; c[2] = 225 * v;
    });
    M.darkRoof = pixelTex(N, function (x, y, i, c) {
      var g = r();
      var v = 0.85 + n1[i] * 0.2 + (g - 0.5) * 0.12;
      if (x % 64 < 2) v -= 0.06;
      c[0] = 86 * v; c[1] = 90 * v; c[2] = 96 * v;
    });
    M.metal = pixelTex(N, function (x, y, i, c) {
      var rib = x % 12;
      var v = 0.86 + (rib < 2 ? 0.16 : (rib < 4 ? -0.1 : 0)) + n1[i] * 0.1 + (r() - 0.5) * 0.04;
      var rust = smooth(0.62, 0.9, n2[i]) * 0.25;
      c[0] = 176 * v + rust * 50; c[1] = 182 * v - rust * 10; c[2] = 186 * v - rust * 40;
    });

    // bricks / pavers (plazas)
    var pv = canvas(N, N), px = pv.getContext('2d');
    var pr = U.makeRNG(41), pcol = ['#cda27c', '#bd8f69', '#d9b690', '#b17e5c', '#c79a72'];
    px.fillStyle = '#8f7864'; px.fillRect(0, 0, N, N);
    for (var row = 0; row < N / 8; row++) {
      var off = (row % 2) * 8;
      for (var col = -1; col < N / 16 + 1; col++) {
        px.fillStyle = pcol[Math.floor(pr() * pcol.length)];
        px.fillRect(col * 16 + off + 0.6, row * 8 + 0.6, 14.8, 6.8);
      }
    }
    M.pavers = pv;
    // travertine squares (pool decks)
    var tv = canvas(N, N), tx = tv.getContext('2d');
    tx.fillStyle = '#c9bea9'; tx.fillRect(0, 0, N, N);
    for (var ty = 0; ty < N / 32; ty++) {
      for (var txx = 0; txx < N / 32; txx++) {
        var vv = 0.94 + pr() * 0.08;
        tx.fillStyle = css(236 * vv, 228 * vv, 212 * vv);
        tx.fillRect(txx * 32 + 0.8, ty * 32 + 0.8, 30.4, 30.4);
      }
    }
    M.travertine = tv;
    // terracotta barrel tiles
    var tc = canvas(N, N), tcx = tc.getContext('2d');
    tcx.fillStyle = '#7d3a22'; tcx.fillRect(0, 0, N, N);
    for (var tr = 0; tr < N / 10 + 1; tr++) {
      for (var tcc = -1; tcc < N / 12 + 1; tcc++) {
        var tv2 = 0.85 + pr() * 0.3;
        var gx = tcc * 12 + (tr % 2) * 6, gy = tr * 10;
        var grd = tcx.createLinearGradient(gx, 0, gx + 12, 0);
        grd.addColorStop(0, css(150 * tv2, 66 * tv2, 40 * tv2));
        grd.addColorStop(0.45, css(214 * tv2, 112 * tv2, 70 * tv2));
        grd.addColorStop(1, css(140 * tv2, 60 * tv2, 36 * tv2));
        tcx.fillStyle = grd;
        tcx.fillRect(gx + 0.5, gy, 11, 9.4);
      }
    }
    M.terracotta = tc;
    // asphalt shingles
    var sh = canvas(N, N), shx = sh.getContext('2d');
    shx.fillStyle = '#3c3e43'; shx.fillRect(0, 0, N, N);
    for (var sr = 0; sr < N / 10; sr++) {
      for (var sc = -1; sc < N / 16 + 1; sc++) {
        var sv = 60 + pr() * 34;
        shx.fillStyle = css(sv, sv + 2, sv + 6);
        shx.fillRect(sc * 16 + (sr % 2) * 8 + 0.5, sr * 10, 15, 8.6);
      }
    }
    M.shingle = sh;

    // animated-water overlays: thin bright crest lines (transparent elsewhere)
    function waves(seed, scale) {
      var nw = pnoise(N, 4, 4, seed);
      return pixelTex(N, function (x, y, i, c) {
        var t = nw[i] * scale, f = t - Math.floor(t);
        var a = Math.max(0, 1 - Math.min(f, 1 - f) * 2 / 0.11);
        c[0] = 235; c[1] = 250; c[2] = 255; c[3] = a * a * 150;
      });
    }
    M.wavesA = waves(61, 7);
    M.wavesB = waves(67, 5);
    // Patterns: texture px -> world px (density D), anchored at world origin.
    for (var k in M) {
      var p = scratch.createPattern(M[k], 'repeat');
      if (p && p.setTransform && typeof DOMMatrix !== 'undefined') {
        p.setTransform(new DOMMatrix([1 / D, 0, 0, 1 / D, 0, 0]));
      }
      api.pat[k] = p;
    }
  }

  /* ---------------- small painters used by ground.js ---------------- */

  function poolAt(x, px, py, pw, ph) {
    x.fillStyle = '#f3f1ec'; x.fillRect(px - 2, py - 2, pw + 4, ph + 4);
    var g = x.createLinearGradient(px, py, px + pw, py + ph);
    g.addColorStop(0, '#5fd7e4'); g.addColorStop(1, '#1d9cc0');
    x.fillStyle = g; x.fillRect(px, py, pw, ph);
    x.save(); x.beginPath(); x.rect(px, py, pw, ph); x.clip();
    x.globalAlpha = 0.55; x.fillStyle = api.pat.wavesA; x.fillRect(px, py, pw, ph); x.globalAlpha = 1;
    x.fillStyle = 'rgba(0,40,60,0.18)'; x.fillRect(px, py, pw, 2);
    x.restore();
  }
  api.poolAt = poolAt;

  function lounger(x, lx, ly, r) {
    x.fillStyle = 'rgba(0,0,0,0.22)'; x.fillRect(lx + 1, ly + 1, 4, 9);
    x.fillStyle = '#fafafa'; x.fillRect(lx, ly, 4, 9);
    x.fillStyle = r() < 0.5 ? '#2a9d8f' : '#e76f51'; x.fillRect(lx + 0.6, ly + 0.6, 2.8, 3);
  }
  api.lounger = lounger;

  /* ---------------- init ---------------- */

  api.init = function () {
    if (api.ready) return;
    scratch = canvas(4, 4).getContext('2d');
    buildMaterials();
    api.ready = true;
  };

  return api;
})();
