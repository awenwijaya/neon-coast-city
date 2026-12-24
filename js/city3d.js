'use strict';
/* NEON COAST CITY - builds the static 3D city once at start-up. Global City3D.
   Output (no GL calls here, just vertex data):
   - batches: texture key -> GLU.Mesh (buildings, roofs, props, foliage, terrain)
   - ground:  one mesh of every city tile (curbs, beach slope, bridge causeway)
              with an index range per 256-unit chunk
   - kit:     part name -> instances of the Blender building kit (js/meshes.js)
   - lights:  street-lamp heads, aviation lights, fountains (for sprites / fx)

   Material ids (vertex attribute, see render.js shader):
   0 plain, 2 glass, 7 facade (+seed in the fraction), 8 emissive (neon / lamp),
   10 foliage (alpha-tested), 11-13 traffic signal red/yellow/green,
   14 neon sign text, 15 blinking aviation light, 16 dense foliage (hedge),
   18 pool water. */
var City3D = (function () {
  var api = {};
  var TILE = CFG.TILE;
  var FW, FLOOR, GF, UPH, CURB;
  var B = {};
  var lights = null, K = {};
  var C = function (hex, f) { return GLU.col(hex, f); };

  function batch(name) { return B[name] || (B[name] = new GLU.Mesh()); }
  function fh(f) { return GF + (f - 1) * FLOOR; }
  var M4 = null;

  /* ---------------- generic shapes ---------------- */

  // Tube through ring centres (array of [x,y,z]) with radii; v follows height.
  function tube(m, pts, radii, sides, col, mat, vScale) {
    var base = m.n;
    for (var i = 0; i < pts.length; i++) {
      for (var s = 0; s <= sides; s++) {
        var a = s / sides * Math.PI * 2, c = Math.cos(a), sn = Math.sin(a);
        m.vert(pts[i][0] + c * radii[i], pts[i][1], pts[i][2] + sn * radii[i], c, 0, sn,
               s / sides, pts[i][1] / (vScale || 32), col, mat);
      }
    }
    var row = sides + 1;
    for (var j = 0; j < pts.length - 1; j++) {
      for (var k = 0; k < sides; k++) {
        var a0 = base + j * row + k, b0 = a0 + 1, a1 = a0 + row, b1 = a1 + 1;
        m.i.push(a0, a1, b0, b0, a1, b1);
      }
    }
  }

  // Box between two points on the ground plane (oriented along A->B).
  function beam(m, ax, az, bx, bz, y0, y1, half, col, mat) {
    var dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz) || 1;
    var t = new GLU.Mesh();
    t.box(0, y0, -half, L, y1, half, col, mat, 63);
    m.append(t, GLU.model(M4, ax, 0, az, Math.atan2(dz, dx), 0, 0, 1));
  }

  // One instance of a kit part: position, heading as a unit vector, colour,
  // night-light seed, scale, pitch and a stretch along the part's length.
  function kit(name, x, y, z, dx, dz, col, seed, s, pitch, len) {
    (K[name] || (K[name] = [])).push(x, y, z, s || 1, dx, dz, pitch || 0, len || 1, col ? col[0] : 1, col ? col[1] : 1, col ? col[2] : 1, seed || 0);
  }

  function place(m, tmpl, x, y, z, heading, s) { m.append(tmpl, GLU.model(M4, x, y, z, heading || 0, 0, 0, s || 1)); }

  /* ---------------- buildings ---------------- */

  function makeBoxes(lot) {
    var X0 = lot.x0 * TILE, Y0 = lot.y0 * TILE, X1 = lot.x1 * TILE, Y1 = lot.y1 * TILE;
    var W = X1 - X0, Hh = Y1 - Y0;
    var r = U.makeRNG(((lot.seed >>> 0) ^ 0xb0c5) >>> 0);
    var st = lot.style;
    var tall = lot.floors >= 12 && (st === 'glass' || st === 'glassGold' || st === 'concrete' || st === 'deco');
    if (!tall || W < 160 || Hh < 160 || r() > 0.85) {
      return [{ x0: X0, y0: Y0, x1: X1, y1: Y1, h0: 0, h1: fh(lot.floors), roof: lot.roof, top: true, idx: 0 }];
    }
    var pod = st === 'deco' ? 2 + Math.floor(r() * 2) : 3 + Math.floor(r() * 4);
    var ins = st === 'deco' ? 14 : (W >= 256 && Hh >= 256 ? 30 : 22);
    var il = Math.round(ins * (0.5 + r())), ir = Math.round(ins * (0.5 + r()));
    var it = Math.round(ins * (0.5 + r())), ib = Math.round(ins * (0.5 + r()));
    var boxes = [{ x0: X0, y0: Y0, x1: X1, y1: Y1, h0: 0, h1: fh(pod), roof: 'terrace', top: false, idx: 0 }];
    var tx0 = X0 + il, ty0 = Y0 + it, tx1 = X1 - ir, ty1 = Y1 - ib;
    if (lot.floors >= 22 && r() < 0.55) {
      var cf = 3 + Math.floor(r() * 4), ci = Math.round(10 + r() * 14);
      boxes.push({ x0: tx0, y0: ty0, x1: tx1, y1: ty1, h0: fh(pod), h1: fh(lot.floors - cf), roof: 'ledge', top: false, idx: 1 });
      boxes.push({ x0: tx0 + ci, y0: ty0 + ci, x1: tx1 - ci, y1: ty1 - ci, h0: fh(lot.floors - cf), h1: fh(lot.floors), roof: lot.roof, top: true, idx: 2 });
    } else {
      boxes.push({ x0: tx0, y0: ty0, x1: tx1, y1: ty1, h0: fh(pod), h1: fh(lot.floors), roof: lot.roof, top: true, idx: 1 });
    }
    return boxes;
  }

  // The four walls of a box, counter-clockwise seen from outside, starting south.
  function sides(b) {
    return [[b.x0, b.y1, b.x1, b.y1, 0, 1], [b.x1, b.y1, b.x1, b.y0, 1, 0],
            [b.x1, b.y0, b.x0, b.y0, 0, -1], [b.x0, b.y0, b.x0, b.y1, -1, 0]];
  }

  var ACCENT = ['#c8323f', '#1d6fa8', '#23897d', '#e08a3c', '#7a4a8c', '#3d7a45', '#d9a73a', '#2f3b4a'];
  function isStreet(s) {
    var tx = Math.floor((s[0] + s[2]) / 2 / TILE + s[4] * 0.6), ty = Math.floor((s[1] + s[3]) / 2 / TILE + s[5] * 0.6);
    var t = World.tileAt(tx, ty);
    return t === World.T.SIDEWALK || t === World.T.ROAD;
  }
  // Walls assembled from the kit, one module per map tile and floor.
  function kitWalls(lot, b, tint) {
    var r = U.makeRNG(((lot.seed >>> 0) ^ 0xb11d) >>> 0), st = lot.style, S = sides(b), front = frontSide(lot);
    var floors = Math.max(1, Math.round((b.h1 - GF) / FLOOR) + 1), house = st === 'house';
    var modern = r() < 0.45, bal = house ? 0.55 : (r() < 0.6 ? 0.7 : 0.25), base = lot.style === 'concrete';
    for (var i = 0; i < 4; i++) {
      var s = S[i], len = Math.abs(s[2] - s[0]) + Math.abs(s[3] - s[1]), n = Math.round(len / TILE), k = len / n / TILE;
      var dx = (s[2] - s[0]) / len, dz = (s[3] - s[1]) / len, street = i === front || isStreet(s), door = Math.floor(n / 2);
      var brand = C(ACCENT[Math.floor(r() * ACCENT.length)]);
      for (var f = 0; f < floors; f++) for (var j = 0; j < n; j++) {
        var x = s[0] + dx * j * TILE * k, z = s[1] + dz * j * TILE * k, y = f ? fh(f) : 0, part, col = tint, q = r();
        if (!f) {
          if (house) part = i === front && j === door ? 'hgDoor' : (q < 0.74 ? 'hgWin' : 'hgPlain');
          else if (!street) part = q < 0.55 ? 'hgWin' : 'hgPlain';
          else {
            col = base ? brand : C(ACCENT[Math.floor(r() * ACCENT.length)]);
            part = base ? 'sgLobby' : (j > 0 && j < n - 1 && q < 0.42 ? 'sgWarung' : (q < 0.84 ? 'sgGlass' : 'sgRoll'));
            if (!base && r() < 0.5) kit('awning', x, 0, z, dx, dz, C(ACCENT[Math.floor(r() * ACCENT.length)]), 0, 1, 0, k);
          }
        } else if (house) part = street && (j === door || (n > 4 && q < 0.2)) && r() < bal ? 'huBal' : (q > 0.84 && i !== front ? 'huAC' : 'huWin');
        else if (base) part = q < 0.75 ? 'suFin' : 'suWin';
        else part = street && r() < bal ? 'suBal' : (!street && q < 0.3 ? 'suAC' : (modern && q < 0.8 ? 'suFin' : 'suWin'));
        kit(part, x, y, z, dx, dz, col, r(), 1, 0, k);
      }
      for (f = 0; f < floors; f++) kit((house ? 'hc' : 'sc') + (f ? 'U' : 'G'), s[0], f ? fh(f) : 0, s[1], dx, dz, null, 0);
      for (j = 0; j < n; j++) if (house) kit('band', s[0] + dx * j * TILE * k, b.h1, s[1] + dz * j * TILE * k, dx, dz, null, 0, 1, 0, k);
    }
  }
  // Coping stones on top of a flat roof's parapet.
  function coping(b, y) {
    var S = sides(b);
    for (var i = 0; i < 4; i++) {
      var s = S[i], len = Math.abs(s[2] - s[0]) + Math.abs(s[3] - s[1]), n = Math.round(len / TILE), k = len / n / TILE;
      for (var j = 0; j < n; j++) kit('coping', s[0] + (s[2] - s[0]) * j / n, y, s[1] + (s[3] - s[1]) * j / n, (s[2] - s[0]) / len, (s[3] - s[1]) / len, null, 0, 1, 0, k);
    }
  }
  // Tile caps laid from one point to another, along ridges and hips.
  function ridge(a, b) {
    var dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], h = Math.hypot(dx, dz), L = Math.hypot(h, dy);
    if (L < 2) return;
    var n = Math.max(1, Math.round(L / 8)), p = Math.atan2(dy, h);
    for (var i = 0; i < n; i++) kit('ridge', a[0] + dx * i / n, a[1] + dy * i / n - 0.3, a[2] + dz * i / n, dx / h, dz / h, null, 0, 1, p, L / n / 8);
  }

  function walls(lot, b, tint, seed) {
    var st = lot.style;
    if (b.h0 < 1 && (st === 'house' || st === 'deco' || st === 'concrete')) return kitWalls(lot, b, tint);
    var up = batch('fac:' + st + ':up'), gr = batch('fac:' + st + ':gr');
    var u = (lot.seed % 8) * 32;
    var S = sides(b), mat = 7 + seed;
    for (var i = 0; i < 4; i++) {
      var s = S[i], len = Math.abs(s[2] - s[0]) + Math.abs(s[3] - s[1]);
      var u0 = u / FW, u1 = (u + len) / FW;
      var A0 = [s[0], 0, s[1]], B0 = [s[2], 0, s[3]];
      if (b.h0 < 1) {
        gr.quad([s[0], 0, s[1]], [s[2], 0, s[3]], [s[2], GF, s[3]], [s[0], GF, s[1]], tint, mat,
                [[u0, 1], [u1, 1], [u1, 0], [u0, 0]]);
      }
      var ya = Math.max(b.h0, GF), yb = b.h1;
      if (yb > ya + 0.5) {
        var va = -(ya - GF) / UPH, vb = -(yb - GF) / UPH;
        up.quad([A0[0], ya, A0[2]], [B0[0], ya, B0[2]], [B0[0], yb, B0[2]], [A0[0], yb, A0[2]], tint, mat,
                [[u0, va], [u1, va], [u1, vb], [u0, vb]]);
      }
      u += len;
    }
  }

  function roofTop(b, key, tint, y) {
    var m = batch('roof:' + key), k = 1 / 128;
    m.quad([b.x0, y, b.y1], [b.x1, y, b.y1], [b.x1, y, b.y0], [b.x0, y, b.y0], tint, 0,
           [[b.x0 * k, b.y1 * k], [b.x1 * k, b.y1 * k], [b.x1 * k, b.y0 * k], [b.x0 * k, b.y0 * k]]);
  }

  function parapet(b, y, col, t, hgt) {
    var m = batch('plain');
    m.box(b.x0, y, b.y0, b.x1, y + hgt, b.y0 + t, col, 0);
    m.box(b.x0, y, b.y1 - t, b.x1, y + hgt, b.y1, col, 0);
    m.box(b.x0, y, b.y0 + t, b.x0 + t, y + hgt, b.y1 - t, col, 0);
    m.box(b.x1 - t, y, b.y0 + t, b.x1, y + hgt, b.y1 - t, col, 0);
  }

  function hipRoof(b, y, key, tint) {
    var m = batch('roof:' + key), o = 10;
    var x0 = b.x0 - o, x1 = b.x1 + o, z0 = b.y0 - o, z1 = b.y1 + o;
    var w = x1 - x0, d = z1 - z0, k = 1 / 128;
    var pitch = 0.62;
    if (w >= d) {
      var hw = d / 2, rh = y + hw * pitch, zm = (z0 + z1) / 2;
      var sl = Math.hypot(hw, hw * pitch);
      m.quad([x0, y, z1], [x1, y, z1], [x1 - hw, rh, zm], [x0 + hw, rh, zm], tint, 0,
             [[x0 * k, 0], [x1 * k, 0], [(x1 - hw) * k, sl * k], [(x0 + hw) * k, sl * k]]);
      m.quad([x1, y, z0], [x0, y, z0], [x0 + hw, rh, zm], [x1 - hw, rh, zm], tint, 0,
             [[x1 * k, 0], [x0 * k, 0], [(x0 + hw) * k, sl * k], [(x1 - hw) * k, sl * k]]);
      m.tri([x1, y, z1], [x1, y, z0], [x1 - hw, rh, zm], tint, 0, [[z1 * k, 0], [z0 * k, 0], [zm * k, sl * k]]);
      m.tri([x0, y, z0], [x0, y, z1], [x0 + hw, rh, zm], tint, 0, [[z0 * k, 0], [z1 * k, 0], [zm * k, sl * k]]);
    } else {
      var hd = w / 2, rh2 = y + hd * pitch, xm = (x0 + x1) / 2;
      var sl2 = Math.hypot(hd, hd * pitch);
      m.quad([x1, y, z1], [x1, y, z0], [xm, rh2, z0 + hd], [xm, rh2, z1 - hd], tint, 0,
             [[z1 * k, 0], [z0 * k, 0], [(z0 + hd) * k, sl2 * k], [(z1 - hd) * k, sl2 * k]]);
      m.quad([x0, y, z0], [x0, y, z1], [xm, rh2, z1 - hd], [xm, rh2, z0 + hd], tint, 0,
             [[z0 * k, 0], [z1 * k, 0], [(z1 - hd) * k, sl2 * k], [(z0 + hd) * k, sl2 * k]]);
      m.tri([x0, y, z1], [x1, y, z1], [xm, rh2, z1 - hd], tint, 0, [[x0 * k, 0], [x1 * k, 0], [xm * k, sl2 * k]]);
      m.tri([x1, y, z0], [x0, y, z0], [xm, rh2, z0 + hd], tint, 0, [[x1 * k, 0], [x0 * k, 0], [xm * k, sl2 * k]]);
    }
    // ridge caps, upswept hip ends, carved crowns and the tile ends along the eaves
    var ra = w >= d ? [x0 + d / 2, y + d / 2 * pitch, (z0 + z1) / 2] : [(x0 + x1) / 2, y + w / 2 * pitch, z0 + w / 2];
    var rb = w >= d ? [x1 - d / 2, ra[1], ra[2]] : [ra[0], ra[1], z1 - w / 2];
    ridge(ra, rb);
    ridge([x0, y, z0], ra); ridge([x1, y, z1], rb);
    if (w >= d) { ridge([x0, y, z1], ra); ridge([x1, y, z0], rb); } else { ridge([x1, y, z0], ra); ridge([x0, y, z1], rb); }
    var q = Math.SQRT1_2;
    kit('celedu', x0 + 2, y + 1, z0 + 2, -q, -q, null, 0); kit('celedu', x1 - 2, y + 1, z0 + 2, q, -q, null, 0);
    kit('celedu', x0 + 2, y + 1, z1 - 2, -q, q, null, 0); kit('celedu', x1 - 2, y + 1, z1 - 2, q, q, null, 0);
    kit('murda', ra[0], ra[1], ra[2], 1, 0, null, 0);
    if (Math.hypot(rb[0] - ra[0], rb[2] - ra[2]) > 14) kit('murda', rb[0], rb[1], rb[2], 1, 0, null, 0);
    var E = sides({ x0: x0, y0: z0, x1: x1, y1: z1 });
    for (var e = 0; e < 4; e++) {
      var g = E[e], gl = Math.abs(g[2] - g[0]) + Math.abs(g[3] - g[1]), gn = Math.round(gl / 32);
      for (var j = 0; j < gn; j++) kit('eave', g[0] + (g[2] - g[0]) * j / gn, y - 0.1, g[1] + (g[3] - g[1]) * j / gn, (g[2] - g[0]) / gl, (g[3] - g[1]) / gl, null, 0, 1, 0, gl / gn / 32);
    }
    // soffit (underside of the eaves) and a fascia board
    var p = batch('plain'), sc = C('#e8e2d6');
    p.quad([x0, y - 0.01, z0], [x1, y - 0.01, z0], [x1, y - 0.01, z1], [x0, y - 0.01, z1], C('#b9b2a5'), 0);
    p.box(x0, y - 1.6, z1 - 0.6, x1, y, z1, sc, 0, 32 | 4); p.box(x0, y - 1.6, z0, x1, y, z0 + 0.6, sc, 0, 16 | 4);
    p.box(x1 - 0.6, y - 1.6, z0, x1, y, z1, sc, 0, 2 | 4); p.box(x0, y - 1.6, z0, x0 + 0.6, y, z1, sc, 0, 1 | 4);
  }

  function gableMetal(b, y, tint) {
    var m = batch('roof:metal'), p = batch('plain');
    var w = b.x1 - b.x0, d = b.y1 - b.y0, k = 1 / 128, rise = Math.min(w, d) * 0.12;
    var wall = C('#c9ccce');
    if (w >= d) {
      var zm = (b.y0 + b.y1) / 2, yr = y + rise;
      m.quad([b.x0 - 2, y, b.y1 + 2], [b.x1 + 2, y, b.y1 + 2], [b.x1 + 2, yr, zm], [b.x0 - 2, yr, zm], tint, 0,
             [[b.x0 * k, 0], [b.x1 * k, 0], [b.x1 * k, d / 2 * k], [b.x0 * k, d / 2 * k]]);
      m.quad([b.x1 + 2, y, b.y0 - 2], [b.x0 - 2, y, b.y0 - 2], [b.x0 - 2, yr, zm], [b.x1 + 2, yr, zm], tint, 0,
             [[b.x1 * k, 0], [b.x0 * k, 0], [b.x0 * k, d / 2 * k], [b.x1 * k, d / 2 * k]]);
      p.tri([b.x1, y, b.y1], [b.x1, y, b.y0], [b.x1, yr, zm], wall, 0);
      p.tri([b.x0, y, b.y0], [b.x0, y, b.y1], [b.x0, yr, zm], wall, 0);
      for (var s = b.x0 + 30; s < b.x1 - 30; s += 64) { // skylights
        p.quad([s, y + rise * 0.3 + 0.3, b.y1 - d * 0.18], [s + 22, y + rise * 0.3 + 0.3, b.y1 - d * 0.18],
               [s + 22, y + rise * 0.7 + 0.3, zm + d * 0.12], [s, y + rise * 0.7 + 0.3, zm + d * 0.12], C('#a8c4d4'), 2);
      }
    } else {
      var xm = (b.x0 + b.x1) / 2, yr2 = y + rise;
      m.quad([b.x1 + 2, y, b.y1 + 2], [b.x1 + 2, y, b.y0 - 2], [xm, yr2, b.y0 - 2], [xm, yr2, b.y1 + 2], tint, 0,
             [[b.y1 * k, 0], [b.y0 * k, 0], [b.y0 * k, w / 2 * k], [b.y1 * k, w / 2 * k]]);
      m.quad([b.x0 - 2, y, b.y0 - 2], [b.x0 - 2, y, b.y1 + 2], [xm, yr2, b.y1 + 2], [xm, yr2, b.y0 - 2], tint, 0,
             [[b.y0 * k, 0], [b.y1 * k, 0], [b.y1 * k, w / 2 * k], [b.y0 * k, w / 2 * k]]);
      p.tri([b.x0, y, b.y1], [b.x1, y, b.y1], [xm, yr2, b.y1], wall, 0);
      p.tri([b.x1, y, b.y0], [b.x0, y, b.y0], [xm, yr2, b.y0], wall, 0);
    }
  }

  // Rooftop equipment placed without overlaps.
  function roofProps(lot, b, y, r) {
    var p = batch('plain');
    var w = b.x1 - b.x0, d = b.y1 - b.y0, ins = 4;
    var occ = [];
    function free(x, z, bw, bd) {
      if (x < b.x0 + ins || z < b.y0 + ins || x + bw > b.x1 - ins || z + bd > b.y1 - ins) return false;
      for (var i = 0; i < occ.length; i++) {
        var o = occ[i];
        if (x < o[0] + o[2] + 3 && x + bw + 3 > o[0] && z < o[1] + o[3] + 3 && z + bd + 3 > o[1]) return false;
      }
      return true;
    }
    function spot(bw, bd, tries) {
      for (var t = 0; t < (tries || 14); t++) {
        var x = b.x0 + ins + r() * (w - bw - ins * 2), z = b.y0 + ins + r() * (d - bd - ins * 2);
        if (free(x, z, bw, bd)) { occ.push([x, z, bw, bd]); return [x, z]; }
      }
      return null;
    }
    var kind = b.roof, top = b.top;
    if (kind === 'helipad' && top) {
      var hr = Math.min(w, d) * 0.34, hx = (b.x0 + b.x1) / 2, hz = (b.y0 + b.y1) / 2;
      batch('helipad').quad([hx - hr, y + 0.3, hz + hr], [hx + hr, y + 0.3, hz + hr], [hx + hr, y + 0.3, hz - hr], [hx - hr, y + 0.3, hz - hr], C('#ffffff'), 10,
                            [[0, 1], [1, 1], [1, 0], [0, 0]]);
      occ.push([hx - hr, hz - hr, hr * 2, hr * 2]);
      for (var hl = 0; hl < 8; hl++) {
        var ha = hl / 8 * Math.PI * 2;
        p.box(hx + Math.cos(ha) * hr * 0.95 - 0.8, y, hz + Math.sin(ha) * hr * 0.95 - 0.8, hx + Math.cos(ha) * hr * 0.95 + 0.8, y + 1, hz + Math.sin(ha) * hr * 0.95 + 0.8, C('#6dff9a'), 8);
      }
    }
    if (kind === 'pool' || (kind === 'terrace' && lot.style === 'deco' && w > 90 && d > 70 && r() < 0.5)) {
      var pw = Math.max(20, w * (0.36 + r() * 0.18)), pd = Math.max(14, d * (0.26 + r() * 0.14));
      var px = b.x0 + (w - pw) / 2, pz = b.y0 + (d - pd) / 2;
      p.box(px - 10, y, pz - 10, px + pw + 10, y + 0.6, pz + pd + 16, C('#ddd3bf'), 0, 8);
      p.box(px, y + 0.3, pz, px + pw, y + 0.65, pz + pd, C('#2fb4d0'), 18, 8);
      occ.push([px - 10, pz - 10, pw + 20, pd + 26]);
      for (var l = 0; l < Math.floor(pw / 10); l++) {
        p.box(px + 2 + l * 10, y + 0.6, pz + pd + 5, px + 6 + l * 10, y + 2.2, pz + pd + 14, C('#f5f5f2'), 0);
      }
    }
    if (kind === 'garden' || kind === 'terrace') {
      for (var g = 0; g < 2 + Math.floor(w * d / 14000); g++) {
        var at = spot(16, 16);
        if (!at) continue;
        p.box(at[0], y, at[1], at[0] + 16, y + 5, at[1] + 16, C('#9a8a76'), 0);
        treeAt(at[0] + 8, y + 5, at[1] + 8, 0.45 + r() * 0.2, Math.floor(r() * 4), r() * 6);
      }
    }
    if (kind === 'pool') return;
    // stair / elevator housing
    if (kind !== 'terrace') {
      var bw = Math.min(w * 0.4, 18 + r() * 26), bd = Math.min(d * 0.4, 14 + r() * 20);
      var hp = spot(bw, bd, 20);
      if (hp) {
        var hh = 14 + r() * 8;
        p.box(hp[0], y, hp[1], hp[0] + bw, y + hh, hp[1] + bd, C(lot.style === 'deco' ? '#efe9de' : '#b9b8b2'), 0);
        p.box(hp[0] - 1, y + hh, hp[1] - 1, hp[0] + bw + 1, y + hh + 1.2, hp[1] + bd + 1, C('#8d8f91'), 0);
      }
    }
    var area = w * d;
    var n = (kind === 'terrace' ? 1 : 2) + Math.floor(area / (kind === 'hvac' ? 5000 : 10000));
    for (var k = 0; k < n; k++) {
      var aw = 9 + r() * 8, ad = 8 + r() * 6, ah = 6 + r() * 4;
      var ap = spot(aw, ad);
      if (!ap) continue;
      kit('acBig', ap[0] + aw / 2, y, ap[1] + ad / 2, r() < 0.5 ? 1 : -1, 0, null, 0, Math.min(aw / 12, ad / 9) * 0.95);
    }
    if (area > 14000 && kind !== 'terrace') {
      var nt = 2 + Math.floor(r() * 2), ct = spot(12 * nt, 24, 20);
      if (ct) {
        p.box(ct[0], y, ct[1], ct[0] + 12 * nt, y + 10, ct[1] + 24, C('#9aa2a8'), 0);
        for (var c2 = 0; c2 < nt; c2++) for (var c3 = 0; c3 < 2; c3++) {
          p.cyl(ct[0] + 6 + c2 * 12, ct[1] + 6 + c3 * 12, y + 10, y + 12.5, 5, 5.4, 10, C('#3c4247'), 0, 2);
        }
      }
    }
    if (area > 9000 && r() < 0.4 && top) { // solar panels (reflective)
      var sw = Math.min(w * 0.45, 70), sp = spot(sw, 18);
      if (sp) {
        for (var rw = 0; rw + 21 <= sw; rw += 23) kit('solar', sp[0] + rw + 10.5, y, sp[1] + 9, 1, 0, null, 0);
      }
    }
    if (r() < 0.7) { // water tank on legs
      var tp = spot(16, 16);
      if (tp) {
        kit('tank', tp[0] + 8, y, tp[1] + 8, 1, 0, C(['#e07b2e', '#2f6fb0', '#c9ccd0', '#2f7d5a'][Math.floor(r() * 4)]), 0);
      }
    }
    if (r() < 0.5) { var dp = spot(8, 8); if (dp) kit('dish', dp[0] + 4, y, dp[1] + 4, 0.8, 0.6, null, 0); }
    if (top && lot.floors >= 24 && r() < 0.6) { // antenna mast
      var ax = b.x0 + w * (0.3 + r() * 0.4), az = b.y0 + d * (0.3 + r() * 0.4), ah2 = 50 + r() * 90;
      p.cyl(ax, az, y, y + ah2, 1.4, 0.5, 6, C('#c9ced2'), 0, 0);
      p.box(ax - 0.9, y + ah2, az - 0.9, ax + 0.9, y + ah2 + 1.8, az + 0.9, C('#ff2a2a'), 15);
      lights.aviation.push([ax, y + ah2 + 1, az]);
    }
  }

  // Which side of a lot faces the street (prefers the beach / south).
  function frontSide(lot) { return World.frontSide(lot); }

  function neonTubes(lot, b, col) {
    var m = batch('plain'), y = b.h1 - 3, o = 0.8, t = 0.7;
    m.box(b.x0 - o, y - t, b.y1, b.x1 + o, y + t, b.y1 + o + t, col, 8);
    m.box(b.x0 - o, y - t, b.y0 - o - t, b.x1 + o, y + t, b.y0, col, 8);
    m.box(b.x0 - o - t, y - t, b.y0, b.x0, y + t, b.y1, col, 8);
    m.box(b.x1, y - t, b.y0, b.x1 + o + t, y + t, b.y1, col, 8);
    if (lot.style === 'deco') {
      var f = frontSide(lot);
      var S = sides(b)[f];
      var ya = GF + 2, yb = b.h1 - 4;
      var nx = S[4], nz = S[5];
      for (var e = 0; e < 2; e++) {
        var cx = e ? S[2] : S[0], cz = e ? S[3] : S[1];
        var ix = cx === b.x0 ? -1 : 1, iz = cz === b.y0 ? -1 : 1;
        m.box(cx + ix * 0.2 - 0.7 + nx * 0.5, ya, cz + iz * 0.2 - 0.7 + nz * 0.5, cx + ix * 0.2 + 0.7 + nx * 0.5, yb, cz + iz * 0.2 + 0.7 + nz * 0.5, col, 8);
      }
    }
  }

  function hotelSign(lot, b, col) {
    var uv = Tex3D.signUV[lot.sign];
    if (!uv) return;
    var S = sides(b)[frontSide(lot)];
    var len = Math.abs(S[2] - S[0]) + Math.abs(S[3] - S[1]);
    var sh = U.clamp(12 + lot.floors * 1.4, 18, 34), sw = sh * uv[4];
    if (sw > len * 0.92) { sw = len * 0.92; sh = sw / uv[4]; }
    var dx = (S[2] - S[0]) / len, dz = (S[3] - S[1]) / len;
    var mx = (S[0] + S[2]) / 2 - S[4] * 3, mz = (S[1] + S[3]) / 2 - S[5] * 3;
    var y0 = b.h1 + 4, y1 = y0 + sh;
    var ax = mx - dx * sw / 2, az = mz - dz * sw / 2, bx = mx + dx * sw / 2, bz = mz + dz * sw / 2;
    batch('signs').quad([ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az], col, 14,
                        [[uv[0], uv[3]], [uv[2], uv[3]], [uv[2], uv[1]], [uv[0], uv[1]]]);
    var p = batch('plain'), back = C('#2a2c30');
    p.quad([bx - S[4] * 0.6, y0, bz - S[5] * 0.6], [ax - S[4] * 0.6, y0, az - S[5] * 0.6], [ax - S[4] * 0.6, y1, az - S[5] * 0.6], [bx - S[4] * 0.6, y1, bz - S[5] * 0.6], back, 0);
    for (var k = 0; k < 3; k++) {
      var f = 0.15 + k * 0.35, px = ax + (bx - ax) * f - S[4] * 1.5, pz = az + (bz - az) * f - S[5] * 1.5;
      p.box(px - 0.6, b.h1, pz - 0.6, px + 0.6, y1, pz + 0.6, C('#4a4d52'), 0);
    }
  }

  function building(lot) {
    var boxes = lot.boxes = makeBoxes(lot);
    var r = U.makeRNG(((lot.seed >>> 0) ^ 0x3d) >>> 0);
    var st = lot.style, tint = C(lot.color);
    var seed = ((lot.seed % 997) / 997) * 0.9;
    var pc = st === 'deco' ? C('#fbfaf7') : (st === 'concrete' ? C('#d8d4cc') : C('#aab2b9'));
    for (var i = 0; i < boxes.length; i++) {
      var b = boxes[i];
      walls(lot, b, tint, seed);
      var y = b.h1;
      if (st !== 'house' && b.top && lot.roof === 'hipTile') {      // tiled Balinese roof on shops and hotels
        hipRoof(b, y, 'terracotta', C('#ffffff'));
        continue;
      }
      if (st === 'house') {
        hipRoof(b, y, lot.roof === 'hipShingle' ? 'shingle' : 'terracotta', C('#ffffff'));
        continue;
      }
      if (st === 'warehouse') {
        gableMetal(b, y, C('#ffffff'));
        continue;
      }
      var rk = (st === 'glass' || st === 'glassGold') ? (r() < 0.45 ? 'darkRoof' : (r() < 0.5 ? 'membrane' : 'gravel'))
             : (st === 'concrete' ? (r() < 0.5 ? 'gravel' : 'membrane') : 'membrane');
      roofTop(b, rk, st === 'deco' ? [tint[0] * 0.35 + 0.65, tint[1] * 0.35 + 0.65, tint[2] * 0.35 + 0.65] : C('#ffffff'), y);
      parapet(b, y, pc, 2, st === 'deco' ? 5 : 3.5);
      if (st === 'deco' || st === 'concrete') coping(b, y + (st === 'deco' ? 4 : 2.5));
      roofProps(lot, b, y, r);
      if (b.top) {
        if (lot.neon) neonTubes(lot, b, C(lot.neon));
        if (lot.sign) hotelSign(lot, b, C(lot.neon || '#ff3fa4'));
        if (lot.floors >= 18) {
          var cs = [[b.x0 + 2, b.y0 + 2], [b.x1 - 2, b.y0 + 2], [b.x0 + 2, b.y1 - 2], [b.x1 - 2, b.y1 - 2]];
          for (var c = 0; c < 4; c++) {
            batch('plain').box(cs[c][0] - 0.8, y + 3.5, cs[c][1] - 0.8, cs[c][0] + 0.8, y + 5, cs[c][1] + 0.8, C('#ff2a2a'), 15);
            lights.aviation.push([cs[c][0], y + 4.5, cs[c][1]]);
          }
        }
      }
    }
  }

  /* ---------------- street furniture + vegetation ---------------- */

  var T_LAMP = null, T_BRIDGELAMP = null, T_BENCH = null, T_HYD = null, T_BIN = null;
  function templates() {
    function lamp(hgt) {
      var m = new GLU.Mesh(), pole = C('#41464b');
      m.cyl(0, 0, 0, 5, 2.2, 1.6, 8, pole, 0, 2);
      m.cyl(0, 0, 5, hgt, 1.2, 0.9, 8, pole, 0, 0);
      m.box(-0.8, hgt - 2, -0.8, 22, hgt, 0.8, pole, 0, 63);
      m.box(17, hgt - 3, -2.6, 27, hgt - 0.5, 2.6, C('#2c3034'), 0, 63);
      m.quad([17.4, hgt - 3.05, -2.2], [26.6, hgt - 3.05, -2.2], [26.6, hgt - 3.05, 2.2], [17.4, hgt - 3.05, 2.2], C('#ffe1ad'), 8);
      return m;
    }
    T_LAMP = lamp(60);
    T_BRIDGELAMP = lamp(72);
    var b = new GLU.Mesh(), wood = C('#8a5a3a'), iron = C('#2b2e31');
    b.box(-9, 4, -3, 9, 4.8, 3, wood, 0, 63);
    b.box(-9, 5.2, 2.4, 9, 10, 3.2, wood, 0, 63);
    b.box(-8, 0, -2.6, -7, 4, 2.6, iron, 0, 63); b.box(7, 0, -2.6, 8, 4, 2.6, iron, 0, 63);
    T_BENCH = b;
    var h = new GLU.Mesh(), red = C('#c0262c');
    h.cyl(0, 0, 0, 5, 1.6, 1.6, 8, red, 0, 0);
    h.cyl(0, 0, 5, 6.4, 1.8, 0.6, 8, red, 0, 2);
    h.box(-2.6, 2.6, -0.6, 2.6, 3.6, 0.6, red, 0, 63);
    T_HYD = h;
    var bn = new GLU.Mesh();
    bn.cyl(0, 0, 0, 8, 2.6, 2.8, 10, C('#2f4f3b'), 0, 2, C('#1f2f25'));
    T_BIN = bn;
  }

  function palmAt(x, y0, z, p) {
    var bark = batch('bark'), fr = batch('frond');
    var hgt = p.h * p.s, n = 7, pts = [], radii = [];
    var lx = Math.cos(p.rot) * p.lean * hgt * 0.35, lz = Math.sin(p.rot) * p.lean * hgt * 0.35;
    for (var i = 0; i <= n; i++) {
      var t = i / n;
      pts.push([x + lx * t * t, y0 + t * hgt, z + lz * t * t]);
      radii.push((2.6 - 1.1 * t) * p.s);
    }
    tube(bark, pts, radii, 7, C('#ffffff'), 0, 26);
    var top = pts[n];
    bark.cyl(top[0], top[2], top[1] - 2, top[1] + 2.5, 2.4 * p.s, 1.2 * p.s, 7, C('#6f6a3a'), 0, 2);
    var nf = 9 + p.v, L = (34 + p.v * 3) * p.s, W = 13 * p.s;
    var green = C('#ffffff');
    for (var f = 0; f < nf; f++) {
      var a = p.rot + f / nf * Math.PI * 2 + Math.sin(f * 7.3) * 0.25;
      var lift = 0.55 + Math.sin(f * 3.1) * 0.25;
      var dx = Math.cos(a), dz = Math.sin(a), sx = -dz, sz = dx;
      var prev = null;
      for (var j = 0; j <= 5; j++) {
        var t2 = j / 5;
        var cx = top[0] + dx * L * t2, cz = top[2] + dz * L * t2;
        var cy = top[1] + L * (lift * 0.45 * t2 - 0.62 * t2 * t2);
        var droop = W * 0.25;
        var row = [[cx - sx * W / 2, cy - droop, cz - sz * W / 2], [cx, cy, cz], [cx + sx * W / 2, cy - droop, cz + sz * W / 2], t2];
        if (prev) {
          fr.quad(prev[0], row[0], row[1], prev[1], green, 10, [[prev[3], 0], [t2, 0], [t2, 0.5], [prev[3], 0.5]]);
          fr.quad(prev[1], row[1], row[2], prev[2], green, 10, [[prev[3], 0.5], [t2, 0.5], [t2, 1], [prev[3], 1]]);
        }
        prev = row;
      }
    }
  }

  function treeAt(x, y0, z, s, v, rot) {
    var p = batch('plain'), lv = batch('leaves');
    var th = 16 * s;
    p.cyl(x, z, y0, y0 + th + 6 * s, 2.2 * s, 1.4 * s, 7, C('#5b4636'), 0, 0);
    var R = 15 * s, cy = y0 + th + R * 0.65;
    var cl = [[0, 0.25, 0, 1], [0.55, 0, 0.1, 0.75], [-0.5, -0.05, 0.35, 0.72], [0.1, 0.05, -0.6, 0.74], [-0.2, -0.2, -0.1, 0.7],
              [0.3, 0.35, 0.45, 0.6], [-0.35, 0.4, -0.35, 0.6]];
    var tints = ['#c9e0b0', '#ffffff', '#dfe8c2', '#e6f0d0'];
    var tint = C(tints[v % tints.length]);
    var hr = U.makeRNG(((Math.floor(x * 7.3) * 73856093) ^ (Math.floor(z * 3.7) * 19349663) ^ v) >>> 0);
    for (var c = 0; c < cl.length; c++) {
      var ox = (cl[c][0] * Math.cos(rot) - cl[c][2] * Math.sin(rot)) * R, oz = (cl[c][0] * Math.sin(rot) + cl[c][2] * Math.cos(rot)) * R;
      var px = x + ox, py = cy + cl[c][1] * R, pz = z + oz, rr = R * cl[c][3];
      // leaf cards at random tilts; normals point out of the canopy so the crown shades as one soft mass
      for (var k = 0; k < 4; k++) {
        var th2 = hr() * Math.PI * 2, el = (hr() - 0.5) * 2.4;
        var nx = Math.cos(el) * Math.cos(th2), ny = Math.sin(el), nz = Math.cos(el) * Math.sin(th2);
        var ax = -nz, az = nx, al = Math.hypot(ax, az) || 1; ax /= al; az /= al;          // in-plane axis 1 (horizontal)
        var bx = ny * az, by = nz * ax - nx * az, bz = -ny * ax;                         // axis 2 = n x a
        var spin = hr() * Math.PI * 2, cs = Math.cos(spin), sn = Math.sin(spin);
        var ux = (ax * cs + bx * sn) * rr, uy = (by * sn) * rr, uz = (az * cs + bz * sn) * rr;
        var vx = (bx * cs - ax * sn) * rr, vy = (by * cs) * rr, vz = (bz * cs - az * sn) * rr;
        var base = lv.n, Q = [[-1, -1, 0, 0], [1, -1, 1, 0], [1, 1, 1, 1], [-1, 1, 0, 1]];
        for (var q = 0; q < 4; q++) {
          var qx = px + ux * Q[q][0] + vx * Q[q][1], qy = py + uy * Q[q][0] + vy * Q[q][1], qz = pz + uz * Q[q][0] + vz * Q[q][1];
          var sx = qx - x, sy = (qy - cy) * 1.25 + R * 0.15, sz = qz - z, sl = Math.hypot(sx, sy, sz) || 1;
          lv.vert(qx, qy, qz, sx / sl, sy / sl, sz / sl, Q[q][2], Q[q][3], tint, 10);
        }
        lv.i.push(base, base + 1, base + 2, base, base + 2, base + 3);
      }
    }
  }

  function umbrellaAt(u, y0) {
    var m = batch('plain'), R = u.r, top = y0 + 24, rim = y0 + 19.5;
    m.cyl(u.x, u.y, y0, top + 1, 0.5, 0.5, 6, C('#f2f2f2'), 0, 0);
    var seg = 8;
    for (var i = 0; i < seg; i++) {
      var a0 = i / seg * Math.PI * 2, a1 = (i + 1) / seg * Math.PI * 2;
      var col = C(u.c[i % 2]), under = C(u.c[i % 2], 0.75);
      var p0 = [u.x + Math.cos(a0) * R, rim, u.y + Math.sin(a0) * R], p1 = [u.x + Math.cos(a1) * R, rim, u.y + Math.sin(a1) * R];
      m.tri([u.x, top, u.y], p1, p0, col, 0);
      m.tri([u.x, top - 0.3, u.y], [p0[0], p0[1] - 0.3, p0[2]], [p1[0], p1[1] - 0.3, p1[2]], under, 0);
    }
  }

  function hutAt(h, y0) {
    var m = batch('plain'), x = h.x, z = h.y;
    var wood = C('#e8e2d6'), red = C('#e94f37');
    for (var i = 0; i < 4; i++) {
      var lx = x + (i % 2 ? 9 : -9), lz = z + (i < 2 ? 7 : -7);
      m.box(lx - 0.9, y0, lz - 0.9, lx + 0.9, y0 + 14, lz + 0.9, wood, 0);
    }
    m.box(x - 11, y0 + 14, z - 9, x + 11, y0 + 15, z + 9, wood, 0);
    m.box(x - 9, y0 + 15, z - 7, x + 9, y0 + 27, z + 7, C('#f4d35e'), 0);
    m.box(x - 7, y0 + 19, z + 7, x + 7, y0 + 25, z + 7.3, C('#2d3f48'), 2, 32);
    m.cyl(x, z, y0 + 27, y0 + 33, 13.5, 0, 4, red, 0, 1);
    beam(m, x, z + 9, x, z + 24, y0 + 0.2, y0 + 1.2, 3.5, wood, 0);
  }

  function fountainAt(f, y0) {
    var m = batch('plain'), r = f.r;
    var stone = C('#d9d2c3');
    m.cyl(f.x, f.y, y0, y0 + 6, r + 3, r + 3, 24, stone, 0, 0);
    m.cyl(f.x, f.y, y0 + 6, y0 + 7, r + 3.6, r + 3.6, 24, C('#ece6d8'), 0, 2);
    m.cyl(f.x, f.y, y0 + 4.5, y0 + 4.6, r, r, 24, C('#2aa6c4'), 18, 2);
    m.cyl(f.x, f.y, y0, y0 + 16, 2.6, 2, 10, stone, 0, 0);
    m.cyl(f.x, f.y, y0 + 14, y0 + 16, 2, 8, 14, stone, 0, 2, C('#ece6d8'));
    m.cyl(f.x, f.y, y0 + 16, y0 + 16.1, 7, 7, 14, C('#4fc4dc'), 18, 2);
    lights.fountains.push([f.x, y0 + 17, f.y, r]);
  }

  function signalAt(s, y0) {
    var m = batch('plain'), pole = C('#3a3e42'), head = C('#2a2a24');
    var x = s.x, z = s.y;
    m.cyl(x, z, y0, y0 + 54, 1.3, 1.1, 8, pole, 0, 0);
    // mast arm across the road (along x) with a head facing the cross traffic on z
    var ex = x + s.dx * 36;
    beam(m, x, z, ex, z, y0 + 50, y0 + 52, 0.8, pole, 0);
    sigHead(m, ex, y0 + 40, z, 0, s.dy, 0);
    sigHead(m, x, y0 + 30, z + s.dy * 2.4, -s.dx, 0, 1);
  }
  // Signal head at (x,y,z) facing (fx, fz); axis 0 = north/south traffic, 1 = east/west.
  function sigHead(m, x, y, z, fx, fz, axis) {
    m.box(x - 2.2, y, z - 2.2, x + 2.2, y + 11, z + 2.2, C('#2a2a24'), 0, 63);
    var cols = [11, 12, 13];
    for (var i = 0; i < 3; i++) {
      var ly = y + 8.6 - i * 3.3, w = 1.3;
      var c = [axis, 0, 0];
      if (fz !== 0) {
        var zz = z + fz * 2.25;
        if (fz > 0) m.quad([x - w, ly - w, zz], [x + w, ly - w, zz], [x + w, ly + w, zz], [x - w, ly + w, zz], c, cols[i]);
        else m.quad([x + w, ly - w, zz], [x - w, ly - w, zz], [x - w, ly + w, zz], [x + w, ly + w, zz], c, cols[i]);
      } else {
        var xx = x + fx * 2.25;
        if (fx > 0) m.quad([xx, ly - w, z + w], [xx, ly - w, z - w], [xx, ly + w, z - w], [xx, ly + w, z + w], c, cols[i]);
        else m.quad([xx, ly - w, z - w], [xx, ly - w, z + w], [xx, ly + w, z + w], [xx, ly + w, z - w], c, cols[i]);
      }
    }
  }

  function hedgeRing(h, y0) {
    var m = batch('leaves'), t = 5, hh = 9, col = C('#ffffff');
    m.box(h.x0, y0, h.y0, h.x1, y0 + hh, h.y0 + t, col, 16, 63, 40);
    m.box(h.x0, y0, h.y1 - t, h.x1, y0 + hh, h.y1, col, 16, 63, 40);
    m.box(h.x0, y0, h.y0 + t, h.x0 + t, y0 + hh, h.y1 - t, col, 16, 63, 40);
    m.box(h.x1 - t, y0, h.y0 + t, h.x1, y0 + hh, h.y1 - t, col, 16, 63, 40);
  }

  function scenery() {
    var S = Ground.scenery, i, H = Ground.heightAt;
    var p = batch('plain');
    for (i = 0; i < S.lamps.length; i++) {
      var L = S.lamps[i], y0 = L.bridge ? 0 : H(L.x, L.y);
      var hd = Math.atan2(L.ay, L.ax);
      place(p, L.bridge ? T_BRIDGELAMP : T_LAMP, L.x, y0, L.y, hd);
      var hy = (L.bridge ? 72 : 60) - 3.4;
      L.hx = L.x + L.ax * 22; L.hy = L.y + L.ay * 22;
      lights.lamps.push([L.hx, y0 + hy, L.hy]);
    }
    for (i = 0; i < S.palms.length; i++) palmAt(S.palms[i].x, H(S.palms[i].x, S.palms[i].y) - 0.5, S.palms[i].y, S.palms[i]);
    for (i = 0; i < S.trees.length; i++) {
      var t = S.trees[i];
      treeAt(t.x, H(t.x, t.y) + (isPlanter(t) ? 6 : 0) - 0.3, t.y, t.s, t.v, t.rot);
    }
    for (i = 0; i < S.umbrellas.length; i++) umbrellaAt(S.umbrellas[i], H(S.umbrellas[i].x, S.umbrellas[i].y) - 1);
    for (i = 0; i < S.huts.length; i++) hutAt(S.huts[i], H(S.huts[i].x, S.huts[i].y));
    for (i = 0; i < S.dumpsters.length; i++) {
      var d = S.dumpsters[i], t2 = new GLU.Mesh(), dc = C(d.c);
      t2.box(-8, 1.2, -5.5, 8, 12, 5.5, dc, 0, 63);
      t2.box(-8.4, 12, -6, 8.4, 13, 5.2, C(d.c, 0.7), 0, 63);
      t2.box(-7, 0, -4.5, -5, 1.2, -2.5, C('#222222'), 0); t2.box(5, 0, 2.5, 7, 1.2, 4.5, C('#222222'), 0);
      place(p, t2, d.x, H(d.x, d.y), d.y, d.r);
    }
    for (i = 0; i < S.benches.length; i++) place(p, T_BENCH, S.benches[i].x, H(S.benches[i].x, S.benches[i].y), S.benches[i].y, S.benches[i].r);
    for (i = 0; i < S.hydrants.length; i++) place(p, T_HYD, S.hydrants[i].x, CURB, S.hydrants[i].y, 0);
    for (i = 0; i < S.bins.length; i++) place(p, T_BIN, S.bins[i].x, CURB, S.bins[i].y, S.bins[i].r);
    for (i = 0; i < S.fountains.length; i++) fountainAt(S.fountains[i], H(S.fountains[i].x, S.fountains[i].y));
    for (i = 0; i < S.planters.length; i++) p.box(S.planters[i].x - 11, CURB, S.planters[i].y - 11, S.planters[i].x + 11, CURB + 6, S.planters[i].y + 11, C('#b9ad99'), 0);
    for (i = 0; i < S.signals.length; i++) signalAt(S.signals[i], CURB);
    for (i = 0; i < S.hedges.length; i++) hedgeRing(S.hedges[i], CURB);
    for (i = 0; i < S.penjors.length; i++) penjorAt(S.penjors[i], CURB);
    for (i = 0; i < S.temples.length; i++) templeAt(S.temples[i]);
  }
  function isPlanter(t) {
    var S = Ground.scenery.planters;
    for (var i = 0; i < S.length; i++) if (Math.abs(S[i].x - t.x) < 0.01 && Math.abs(S[i].y - t.y) < 0.01) return true;
    return false;
  }

  /* ---------------- bridge, edges ---------------- */

  function bridgeAndEdges() {
    var p = batch('plain'), concrete = C('#cfcac0'), rail = C('#e6e3dc');
    World.getBridges().forEach(function (b) {
      var X = b.x * TILE, Z0 = b.y0 * TILE, ZE = b.y1 * TILE;
      for (var s = 0; s < 2; s++) {
        var x = s ? X + 2 * TILE : X, o = s ? 1 : -1;
        p.box(Math.min(x, x + o * 2.5), -5, Z0, Math.max(x, x + o * 2.5), 6, ZE, concrete, 0, 63);
        for (var z = Z0 + 8; z < ZE; z += 24) p.box(x + o * 1.25 - 0.8, 6, z - 0.8, x + o * 1.25 + 0.8, 12, z + 0.8, rail, 0);
        p.box(Math.min(x, x + o * 2.5), 11, Z0, Math.max(x, x + o * 2.5), 12.6, ZE, rail, 0, 63);
      }
    });
    airport();
    World.getLandmarks().forEach(rockTemple);
  }

  /* ---------------- Bali: temples, meru, penjor, airport ---------------- */

  // Meru: a pagoda with an odd number of black thatched roofs.
  function meruAt(x, z, y0, tiers, s, dx, dz) {
    if (dx === undefined) { dx = 1; dz = 0; }
    kit('meruBase', x, y0, z, dx, dz, null, 0, s);
    var y = y0 + 26 * s, rs = 0;
    for (var i = 0; i < tiers; i++) {
      var k = 1 - i / tiers * 0.68;
      if (i) { var bs = 0.62 * s * k; kit('meruBody', x, y, z, dx, dz, null, 0, bs); y += 5.6 * bs; }
      rs = 1.7 * s * k;
      kit('meruRoof', x, y + 1.6 * rs, z, dx, dz, null, 0, rs);
      y += (i === tiers - 1 ? 9 : 6) * rs;
    }
    kit('meruTop', x, y, z, dx, dz, null, 0, 0.9 * s);
  }

  function templeAt(lot) {
    var X0 = lot.x0 * TILE + 6, Z0 = lot.y0 * TILE + 6, X1 = lot.x1 * TILE - 6, Z1 = lot.y1 * TILE - 6;
    var p = batch('plain'), f = frontSide(lot), G = World.TEMPLE.gate;
    var cx = (X0 + X1) / 2, cz = (Z0 + Z1) / 2;
    var S = [[X0, Z1, X1, Z1], [X1, Z0, X1, Z1], [X0, Z0, X1, Z0], [X0, Z0, X0, Z1]];
    function post(x, z) { kit('tPost', x, CURB, z, 1, 0, null, 0); }
    function wall(x0, z0, x1, z1) {
      var L = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(L / 16)), dx = (x1 - x0) / L, dz = (z1 - z0) / L;
      for (var j = 0; j < n; j++) {
        kit('tWall', x0 + (x1 - x0) * j / n, CURB, z0 + (z1 - z0) * j / n, dx, dz, null, 0, 1, 0, L / n / 16);
        if (j && j % 4 === 0) post(x0 + (x1 - x0) * j / n, z0 + (z1 - z0) * j / n);
      }
    }
    post(X0, Z0); post(X1, Z0); post(X0, Z1); post(X1, Z1);
    var F = [[0, 1], [1, 0], [0, -1], [-1, 0]][f], ax = F[1], az = -F[0];         // out of the gate, and along that wall
    for (var i = 0; i < 4; i++) {
      var s = S[i], hz = s[1] === s[3];
      if (i !== f) { wall(s[0], s[1], s[2], s[3]); continue; }
      if (hz) { wall(s[0], s[1], cx - G, s[1]); wall(cx + G, s[1], s[2], s[1]); } else { wall(s[0], s[1], s[0], cz - G); wall(s[0], cz + G, s[0], s[3]); }
      // candi bentar: the split gate, two mirrored halves with sheer inner faces
      var gx = hz ? cx : s[0], gz = hz ? s[1] : cz, H = World.TEMPLE.half + 1;
      kit('bentar', gx + ax * H, CURB, gz + az * H, ax, az, null, 0, 0.92);
      kit('bentar', gx - ax * H, CURB, gz - az * H, -ax, -az, null, 0, 0.92);
    }
    var r = U.makeRNG((lot.seed ^ 0xba11) >>> 0);
    meruAt((((lot.x0 + lot.x1) >> 1) + 0.5) * TILE, (((lot.y0 + lot.y1) >> 1) + 0.5) * TILE, CURB, 3 + 2 * Math.floor(r() * 4), 1, ax, az);
    // small shrines and ceremonial umbrellas along the back
    for (i = 0; i < 4; i++) {
      var qx = X0 + 20 + (X1 - X0 - 40) * i / 3, qz = f === 2 ? Z1 - 18 : Z0 + 18;
      if (i % 3 === 0) { qz = f === 2 ? Z1 - 34 : Z0 + 34; }
      kit('padma', qx, CURB, qz, f === 2 ? -1 : 1, 0, null, 0, 0.68);
      tedung(p, qx + 11, qz, i & 1 ? '#f2c230' : '#f5f3ec');
    }
  }
  function tedung(p, x, z, col) {
    p.cyl(x, z, CURB, CURB + 27, 0.5, 0.5, 5, C('#7a4a26'), 0, 0);
    p.cyl(x, z, CURB + 21, CURB + 22.5, 7, 7, 12, C(col, 0.85), 0, 0);
    p.cyl(x, z, CURB + 22.5, CURB + 26, 7, 0.4, 12, C(col), 0, 0);
  }

  function penjorAt(q, y0) {
    var p = batch('plain'), dx = Math.cos(q.r), dz = Math.sin(q.r), pts = [], rad = [], n = 9;
    for (var i = 0; i <= n; i++) {      // straight stem, tip bowing over the road
      var t = i / n, o = 30 * Math.pow(t, 3.2);
      pts.push([q.x + dx * o, y0 + 84 * t - 22 * Math.pow(t, 6), q.y + dz * o]);
      rad.push(1.3 - t);
    }
    tube(p, pts, rad, 5, C('#d8b85a'), 0, 32);
    for (i = 3; i < n; i++) {
      var a = pts[i], c = C(i & 1 ? '#f3e7a6' : '#e8c64a');
      p.box(a[0] - 0.4, a[1] - 7, a[2] - 0.4, a[0] + 0.4, a[1], a[2] + 0.4, c, 0);
      p.box(a[0] - 1.6, a[1] - 9, a[2] - 1.6, a[0] + 1.6, a[1] - 6, a[2] + 1.6, c, 0);
    }
    var e = pts[n];
    p.box(e[0] - 0.3, e[1] - 16, e[2] - 0.3, e[0] + 0.3, e[1], e[2] + 0.3, C('#f3e7a6'), 0);
    p.cyl(e[0], e[2], e[1] - 21, e[1] - 15, 2.6, 0.6, 6, C('#f0d060'), 0, 1);
    p.box(q.x - 3, y0 + 10, q.y - 3, q.x + 3, y0 + 17, q.y + 3, C('#e9d48a'), 0);
  }

  // Sea temples: Tanah Lot and Uluwatu on their rocks, Ulun Danu on the lake.
  function rockTemple(L) {
    var m = batch('plain'), r = U.makeRNG(Math.floor(L.x * 7 + L.y)), sides = 18, rows = 5, ring = [];
    for (var j = 0; j <= rows; j++) {
      ring[j] = [];
      for (var i = 0; i < sides; i++) {
        var a = i / sides * Math.PI * 2, t = j / rows, q = L.r * (1.15 - 0.28 * t + 0.1 * Math.sin(t * 9)) * (0.9 + r() * 0.2);
        ring[j].push([L.x + Math.cos(a) * q, -26 + (L.h + 26) * t + (j && j < rows ? (r() - 0.5) * 5 : 0), L.y + Math.sin(a) * q]);
      }
    }
    for (j = 0; j < rows; j++) for (i = 0; i < sides; i++) {
      var n = (i + 1) % sides, g = 0.75 + r() * 0.35;
      m.quad(ring[j][n], ring[j][i], ring[j + 1][i], ring[j + 1][n], C(j === rows - 1 ? '#6f7d4a' : '#6e6257', g), 0);
    }
    for (i = 0; i < sides; i++) m.tri([L.x, L.h, L.y], ring[rows][(i + 1) % sides], ring[rows][i], C(L.h < 5 ? '#b5ab95' : '#6d8a45'), 0);
    meruAt(L.x, L.y, L.h, L.tiers, 1);
    if (L.r > 40) { meruAt(L.x + 27, L.y - 14, L.h, 3, 0.62); meruAt(L.x - 27, L.y - 10, L.h, 1, 0.7); treeAt(L.x - 18, L.h, L.y + 26, 0.8, 1, 1); treeAt(L.x + 26, L.h, L.y + 18, 0.7, 2, 2); }
  }

  function airport() {
    var R = World.getRunway();
    if (!R) return;
    var p = batch('plain'), z = R.y0 * TILE, y = CURB;
    for (var i = 0; i < 2; i++) {
      var m = new GLU.Mesh(), white = C('#f3f5f7'), tail = C(i ? '#1f7a8c' : '#d1495b'), k = 1;
      m.box(-95, 13, -9, 72, 31, 9, white, 0, 63);                       // fuselage, nose at +x
      m.box(72, 15, -7, 84, 28, 7, white, 0, 63); m.box(84, 17, -4, 91, 25, 4, white, 0, 63);
      m.box(72, 24, -6, 82, 28.3, 6, C('#26323d'), 2, 63);
      for (var w = 0; w < 14; w++) m.box(-78 + w * 10, 23, -9.3, -74 + w * 10, 26, 9.3, C('#2c3a48'), 2, 63);
      for (var o = -1; o <= 1; o += 2) {
        m.quad([22, 16, o * 8], [-14, 16, o * 8], [-42, 20, o * 78], [-28, 20, o * 78], C('#dfe4e8'), 0);
        m.quad([-14, 15.6, o * 8], [22, 15.6, o * 8], [-28, 19.6, o * 78], [-42, 19.6, o * 78], C('#b9c0c6'), 0);
        m.box(-12, 9, o * 30 - 5, 12, 17, o * 30 + 5, tail, 0, 63);
        m.box(-94, 27, Math.min(0, o * 30), -80, 28.5, Math.max(0, o * 30), C('#dfe4e8'), 0, 63);
        m.box(-22, 0, o * 9 - 2, -16, 14, o * 9 + 2, C('#30343a'), 0, 63);
      }
      m.box(-95, 30, -1.2, -76, 58, 1.2, tail, 0, 63);
      m.box(60, 0, -1.5, 64, 14, 1.5, C('#30343a'), 0, 63);
      place(p, m, (R.x0 + 8 + i * 9) * TILE, y, z + 42, i ? 0 : 0.03, k);
    }
    // control tower
    var tx = (R.x1 - 3) * TILE, tz = z - 34, ty = Ground.heightAt(tx, tz);
    p.cyl(tx, tz, ty - 4, ty + 118, 11, 8, 14, C('#e9e4d8'), 0, 0);
    p.cyl(tx, tz, ty + 118, ty + 134, 13, 18, 14, C('#35505c'), 2, 0);
    p.cyl(tx, tz, ty + 134, ty + 138, 20, 18, 14, C('#b5573a'), 0, 2);
    p.cyl(tx, tz, ty + 138, ty + 166, 1, 0.5, 6, C('#d9dde0'), 0, 0);
    p.box(tx - 1, ty + 166, tz - 1, tx + 1, ty + 168, tz + 1, C('#ff2a2a'), 15);
    lights.aviation.push([tx, ty + 167, tz]);
  }

  /* ---------------- volcanoes + islands on the horizon ---------------- */

  var FAR = [ { x: -3600, z: 1500, r: 2300, h: 1000 }, { x: -5600, z: 300, r: 2400, h: 1300 },      // Java
              { x: 13200, z: 2600, r: 3000, h: 1700 }, { x: 14600, z: 4800, r: 2600, h: 600 } ];     // Lombok
  function farH(x, z) {
    var best = -30;
    for (var i = 0; i < FAR.length; i++) {
      var f = FAR[i], e = 1 - Math.hypot(x - f.x, z - f.z) / f.r;
      if (e > -0.2) best = Math.max(best, f.h * Math.pow(Math.max(0, e), 1.6) * (0.8 + 0.4 * Gfx.hash(Math.floor(x / 320), Math.floor(z / 320), 5)) - 12 + e * 60);
    }
    return best;
  }

  // Grid patch with smooth normals; keep(x, z) picks cells, hf the height.
  function patch(x0, z0, nx, nz, st, hf, keep, colour) {
    var m = batch('terrain'), hs = new Float32Array((nx + 1) * (nz + 1)), id = new Int32Array((nx + 1) * (nz + 1)).fill(-1), i, j;
    for (j = 0; j <= nz; j++) for (i = 0; i <= nx; i++) hs[j * (nx + 1) + i] = hf(x0 + i * st, z0 + j * st);
    function vert(i, j) {
      var q = j * (nx + 1) + i;
      if (id[q] >= 0) return id[q];
      var gx = (hs[j * (nx + 1) + Math.max(0, i - 1)] - hs[j * (nx + 1) + Math.min(nx, i + 1)]) / (2 * st);
      var gz = (hs[Math.max(0, j - 1) * (nx + 1) + i] - hs[Math.min(nz, j + 1) * (nx + 1) + i]) / (2 * st);
      var l = Math.hypot(gx, 1, gz), x = x0 + i * st, z = z0 + j * st;
      id[q] = m.n;
      m.vert(x, hs[q], z, gx / l, 1 / l, gz / l, x / 300, z / 300, colour(hs[q], 1 - 1 / l, x, z), 0);
      return id[q];
    }
    for (j = 0; j < nz; j++) for (i = 0; i < nx; i++) {
      if (!keep(x0 + (i + 0.5) * st, z0 + (j + 0.5) * st)) continue;
      var a = vert(i, j), b = vert(i + 1, j), c = vert(i, j + 1), d = vert(i + 1, j + 1);
      m.i.push(a, c, b, b, c, d);
    }
  }

  function terrain() {
    var T = World.T;
    function solidAt(x, z) { return World.tileAtPx(x, z) === T.MOUNT; }
    World.getMounts().forEach(function (M) {
      var fine = M.terrace ? 8 : 4, st = TILE / fine, x0 = Math.floor(M.x - M.r - 1) * TILE, z0 = Math.floor(M.y - M.r - 1) * TILE, n = Math.ceil(M.r * 2 + 3) * fine;
      patch(x0, z0, n, n, st, function (x, z) {
        // the foot meets the plain exactly where the tiles change
        return solidAt(x - 1, z - 1) && solidAt(x + 1, z - 1) && solidAt(x - 1, z + 1) && solidAt(x + 1, z + 1) ? CURB + World.mountainAt(x, z) : CURB;
      }, function (x, z) {
        if (!solidAt(x, z)) return false;
        var own = Math.hypot(x / TILE - M.x, z / TILE - M.y);          // overlapping hills: nearest summit owns the cell
        return World.getMounts().every(function (o) { return o === M || Math.hypot(x / TILE - o.x, z / TILE - o.y) >= own; });
      }, function (h, slope, x, z) {
        var n = Gfx.hash(Math.floor(x / 24), Math.floor(z / 24), 8);
        if (M.terrace && h < Math.min(100, M.h)) {                     // rice terraces: bright treads, earthy risers
          if (slope > 0.12) return [0.2 + n * 0.05, 0.31, 0.12];
          return Math.floor(h / 13) % 3 === 0 ? [0.42, 0.56, 0.2] : [0.26 + n * 0.08, 0.5 + n * 0.08, 0.14];
        }
        var k = M.cone ? Gfx.smooth(M.h * 0.42, M.h * 0.75, h + n * 40) : Gfx.smooth(M.h * 0.8, M.h * 1.6, h);
        var f = [0.15 + n * 0.07, 0.3 + n * 0.09, 0.11], rock = [0.34 + n * 0.08, 0.3 + n * 0.06, 0.27 + n * 0.05];
        return [f[0] + (rock[0] - f[0]) * k, f[1] + (rock[1] - f[1]) * k, f[2] + (rock[2] - f[2]) * k];
      });
    });
    patch(-8960, -3200, 24, 24, 320, farH, function (x, z) { return x < -900 && farH(x, z) > -28; }, function (h) { return h < 6 ? [0.6, 0.55, 0.42] : [0.2, 0.3, 0.2]; });
    patch(9600, -1600, 26, 32, 320, farH, function (x, z) { return farH(x, z) > -28; }, function (h) { return h < 6 ? [0.6, 0.55, 0.42] : [0.2, 0.3, 0.2]; });
    // forest on the lower slopes
    var r = U.makeRNG(4242);
    World.getMounts().forEach(function (M) {
      var cnt = Math.round(M.r * M.r * (M.terrace ? 0.25 : 0.9));
      for (var t = 0; t < cnt; t++) {
        var a = r() * 6.283, d = M.r * (0.45 + 0.52 * Math.sqrt(r())), x = (M.x + Math.cos(a) * d) * TILE, z = (M.y + Math.sin(a) * d) * TILE;
        if (!solidAt(x, z)) continue;
        treeAt(x, Ground.heightAt(x, z) - 1.5, z, 0.9 + r() * 0.8, Math.floor(r() * 4), r() * 6);
      }
    });
  }

  /* ---------------- ground tiles ---------------- */

  // One mesh with every tile at its height plus curb / causeway side faces.
  // UVs come from world position in the shader, so only positions + normals matter.
  function ground() {
    var W = World.getWidth(), Hh = World.getHeight(), T = World.T;
    var SD = World.getShore();
    function sh(cx, cz) { return Ground.shoreH(SD[Math.round(cz / TILE) * (W + 1) + Math.round(cx / TILE)]); }
    var m = new GLU.Mesh(), white = [1, 1, 1];
    var perChunk = {};
    function inMesh(tx, ty) {
      if (tx < 0 || ty < 0 || tx >= W || ty >= Hh) return false;
      var t = World.tileAt(tx, ty);
      if (t === T.MOUNT) return false;                      // terrain() draws the slopes
      return t !== T.WATER || SD[ty * (W + 1) + tx] > -260;   // the deep sea hides its bed
    }
    function cornerH(tx, ty, cx, cz) {   // height of tile (tx,ty) at world corner (cx,cz)
      var t = World.tileAt(tx, ty);
      if (t === T.BRIDGE) return 0;
      if (t === T.SAND || t === T.WATER) return sh(cx, cz);
      if (t === T.MOUNT) return CURB;
      return Ground.tileH(tx, ty);
    }
    for (var ty = 0; ty < Hh; ty++) {
      for (var tx = 0; tx < W; tx++) {
        if (!inMesh(tx, ty)) continue;
        var k = Math.floor(tx / 8) * 1000 + Math.floor(ty / 8);
        var idx = perChunk[k] || (perChunk[k] = []);
        var x0 = tx * TILE, z0 = ty * TILE, x1 = x0 + TILE, z1 = z0 + TILE;
        var h00 = cornerH(tx, ty, x0, z0), h10 = cornerH(tx, ty, x1, z0), h01 = cornerH(tx, ty, x0, z1), h11 = cornerH(tx, ty, x1, z1);
        var before = m.i.length;
        m.quad([x0, h01, z1], [x1, h11, z1], [x1, h10, z0], [x0, h00, z0], white, 0);
        // side faces where this tile is higher than its neighbour
        var nb = [[tx + 1, ty, x1, z1, x1, z0], [tx, ty - 1, x1, z0, x0, z0], [tx - 1, ty, x0, z0, x0, z1], [tx, ty + 1, x0, z1, x1, z1]];
        for (var s = 0; s < 4; s++) {
          var n = nb[s];
          var ha = cornerH(tx, ty, n[2], n[3]), hb = cornerH(tx, ty, n[4], n[5]);
          var na, nbh;
          if (n[0] < 0 || n[0] >= W || n[1] < 0) { na = ha; nbh = hb; }
          else if (World.tileAt(n[0], n[1]) === T.MOUNT) { na = cornerH(n[0], n[1], n[2], n[3]); nbh = na; }
          else if (!inMesh(n[0], n[1])) { na = -26; nbh = -26; }
          else { na = cornerH(n[0], n[1], n[2], n[3]); nbh = cornerH(n[0], n[1], n[4], n[5]); }
          if (ha > na + 0.05 || hb > nbh + 0.05) {
            if (ha <= na + 0.001) ha = na + 0.001;      // keep the normal defined on wedge-shaped faces
            m.quad([n[2], na, n[3]], [n[4], nbh, n[5]], [n[4], hb, n[5]], [n[2], ha, n[3]], white, 0);
          } else if ((n[0] < 0 || n[0] >= W || n[1] < 0) && (na > ha + 0.05 || nbh > hb + 0.05)) {
            m.quad([n[4], hb, n[5]], [n[2], ha, n[3]], [n[2], na, n[3]], [n[4], nbh, n[5]], white, 0);
          }
        }
        for (var q = before; q < m.i.length; q++) idx.push(m.i[q]);
        m.i.length = before;
      }
    }
    // concatenate chunk index lists
    var all = [], ranges = {};
    for (var key in perChunk) {
      ranges[key] = [all.length, perChunk[key].length];
      var l = perChunk[key];
      for (var j = 0; j < l.length; j++) all.push(l[j]);
    }
    m.i = all;
    return { mesh: m, ranges: ranges };
  }

  /* ---------------- build ---------------- */

  api.build = function () {
    FW = Tex3D.FW; FLOOR = Tex3D.FLOOR; GF = Tex3D.GF; UPH = Tex3D.UPH; CURB = Ground.CURB;
    M4 = GLU.m4();
    B = {}; K = {};
    lights = { lamps: [], aviation: [], fountains: [] };
    templates();
    var lots = World.getLots();
    for (var i = 0; i < lots.length; i++) if (lots[i].kind === 'building') building(lots[i]);
    scenery();
    bridgeAndEdges();
    terrain();
    var g = ground();
    return { batches: B, ground: g, lights: lights, kit: K };
  };

  // Building boxes for camera collision (2D footprint + height).
  api.boxesAt = function (tx, ty) {
    var lot = World.lotAt(tx, ty);
    return lot && lot.boxes ? lot.boxes : null;
  };

  return api;
})();
