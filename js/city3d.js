'use strict';
/* NEON COAST CITY - builds the static 3D city once at start-up. Global City3D.
   Output (no GL calls here, just vertex data):
   - batches: texture key -> GLU.Mesh (buildings, roofs, props, foliage, terrain)
   - ground:  one mesh of every city tile (curbs, beach slope, bridge causeway)
              with an index range per 256-unit chunk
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
  var lights = null;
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

  function walls(lot, b, tint, seed) {
    var st = lot.style;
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
    var m = batch('roof:' + key), o = 4;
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
      p.box(ap[0], y, ap[1], ap[0] + aw, y + ah, ap[1] + ad, C('#c0c4c7'), 0);
      p.cyl(ap[0] + aw * 0.6, ap[1] + ad / 2, y + ah, y + ah + 0.8, Math.min(aw, ad) * 0.32, Math.min(aw, ad) * 0.32, 10, C('#40464b'), 0, 2);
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
      var sw = Math.min(w * 0.45, 70), sp = spot(sw, 30);
      if (sp) {
        for (var rw = 0; rw < 3; rw++) {
          var z0 = sp[1] + rw * 10;
          p.quad([sp[0], y + 1.5, z0 + 8], [sp[0] + sw, y + 1.5, z0 + 8], [sp[0] + sw, y + 4.5, z0], [sp[0], y + 4.5, z0], C('#1d2c4d'), 2);
        }
      }
    }
    if (r() < 0.45) { // water tank on legs
      var tp = spot(16, 16);
      if (tp) {
        var tx = tp[0] + 8, tz = tp[1] + 8, tr = 6 + r() * 2;
        for (var lg = 0; lg < 4; lg++) {
          var la = lg * Math.PI / 2 + 0.78;
          p.box(tx + Math.cos(la) * tr * 0.7 - 0.6, y, tz + Math.sin(la) * tr * 0.7 - 0.6, tx + Math.cos(la) * tr * 0.7 + 0.6, y + 7, tz + Math.sin(la) * tr * 0.7 + 0.6, C('#4a4a4a'), 0);
        }
        p.cyl(tx, tz, y + 7, y + 20, tr, tr, 12, C('#7c5d42'), 0, 1);
        p.cyl(tx, tz, y + 20, y + 25, tr + 0.6, 0, 12, C('#5f4632'), 0, 0);
      }
    }
    if (top && lot.floors >= 24 && r() < 0.6) { // antenna mast
      var ax = b.x0 + w * (0.3 + r() * 0.4), az = b.y0 + d * (0.3 + r() * 0.4), ah2 = 50 + r() * 90;
      p.cyl(ax, az, y, y + ah2, 1.4, 0.5, 6, C('#c9ced2'), 0, 0);
      p.box(ax - 0.9, y + ah2, az - 0.9, ax + 0.9, y + ah2 + 1.8, az + 0.9, C('#ff2a2a'), 15);
      lights.aviation.push([ax, y + ah2 + 1, az]);
    }
  }

  // Which side of a lot faces the street (prefers the beach / south).
  function frontSide(lot) {
    var T = World.T;
    var mx = Math.floor((lot.x0 + lot.x1) / 2), my = Math.floor((lot.y0 + lot.y1) / 2);
    var cand = [[mx, lot.y1, 0], [lot.x1, my, 1], [mx, lot.y0 - 1, 2], [lot.x0 - 1, my, 3]];
    for (var i = 0; i < cand.length; i++) {
      var t = World.tileAt(cand[i][0], cand[i][1]);
      if (t === T.SIDEWALK || t === T.ROAD || t === T.SAND) return cand[i][2];
    }
    return 0;
  }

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

  function decoLedges(b, col) {
    var m = batch('plain'), o = 2.6;
    var floors = Math.round((b.h1 - GF) / FLOOR);
    for (var k = 1; k <= floors; k++) {
      var y = GF + k * FLOOR - 2.2;
      if (y < b.h0 + 2 || y > b.h1 - 4) continue;
      m.box(b.x0 - o, y, b.y1, b.x1 + o, y + 1.4, b.y1 + o, col, 0, 63);
      m.box(b.x0 - o, y, b.y0 - o, b.x1 + o, y + 1.4, b.y0, col, 0, 63);
      m.box(b.x0 - o, y, b.y0, b.x0, y + 1.4, b.y1, col, 0, 63);
      m.box(b.x1, y, b.y0, b.x1 + o, y + 1.4, b.y1, col, 0, 63);
    }
  }

  function awnings(lot, b) {
    if (b.h0 > 0) return;
    var m = batch('plain');
    var cols = ['#d62839', '#1d78b5', '#2a9d8f', '#f4a261', '#ffffff'];
    var S = sides(b);
    for (var i = 0; i < 4; i++) {
      var s = S[i];
      var tx = Math.floor((s[0] + s[2]) / 2 / TILE + s[4] * 0.6), ty = Math.floor((s[1] + s[3]) / 2 / TILE + s[5] * 0.6);
      if (World.tileAt(tx, ty) !== World.T.SIDEWALK) continue;
      var len = Math.abs(s[2] - s[0]) + Math.abs(s[3] - s[1]);
      var dx = (s[2] - s[0]) / len, dz = (s[3] - s[1]) / len;
      var ox = s[4] * 9, oz = s[5] * 9, white = C('#f4f1ea');
      for (var a = 6; a + 52 <= len; a += 64) {
        var col = C(cols[(lot.seed + a) % cols.length]);
        var striped = col !== white && ((lot.seed + a) & 1);
        // canvas top in stripes, a darker underside a little below it (never coplanar), striped valance
        for (var k = 0; k < 8; k++) {
          var c0 = a + k * 6.5, c1 = c0 + 6.5, sc = striped && (k & 1) ? white : col;
          var ax = s[0] + dx * c0, az = s[1] + dz * c0, bx = s[0] + dx * c1, bz = s[1] + dz * c1;
          m.quad([ax + ox, 34, az + oz], [bx + ox, 34, bz + oz], [bx, 40, bz], [ax, 40, az], sc, 0);
          m.quad([ax + ox, 31, az + oz], [bx + ox, 31, bz + oz], [bx + ox, 34, bz + oz], [ax + ox, 34, az + oz], sc, 0);
        }
        var ux = s[0] + dx * a, uz = s[1] + dz * a, vx = s[0] + dx * (a + 52), vz = s[1] + dz * (a + 52);
        var ix = -s[4] * 0.35, iz = -s[5] * 0.35;
        m.quad([ux, 39.4, uz], [vx, 39.4, vz], [vx + ox + ix, 33.4, vz + oz + iz], [ux + ox + ix, 33.4, uz + oz + iz],
               [col[0] * 0.55, col[1] * 0.55, col[2] * 0.55], 0);
      }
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
      if (st === 'deco') decoLedges(b, C('#ffffff'));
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
    if (st === 'deco' || (st === 'concrete' && r() < 0.4)) awnings(lot, boxes[0]);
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
  }
  function isPlanter(t) {
    var S = Ground.scenery.planters;
    for (var i = 0; i < S.length; i++) if (Math.abs(S[i].x - t.x) < 0.01 && Math.abs(S[i].y - t.y) < 0.01) return true;
    return false;
  }

  /* ---------------- bridge, edges ---------------- */

  function bridgeAndEdges() {
    var p = batch('plain');
    var BX = World.BRIDGE_X * TILE, Z0 = World.SAND_Y * TILE, ZE = World.getWorldH();
    var concrete = C('#cfcac0'), rail = C('#e6e3dc');
    for (var s = 0; s < 2; s++) {
      var x = s ? BX + 2 * TILE : BX;
      var o = s ? 1 : -1;
      p.box(Math.min(x, x + o * 2.5), 0, Z0, Math.max(x, x + o * 2.5), 6, ZE, concrete, 0, 63);
      for (var z = Z0 + 8; z < ZE; z += 24) p.box(x + o * 1.25 - 0.8, 6, z - 0.8, x + o * 1.25 + 0.8, 12, z + 0.8, rail, 0);
      p.box(Math.min(x, x + o * 2.5), 11, Z0, Math.max(x, x + o * 2.5), 12.6, ZE, rail, 0, 63);
    }
    // road closed barrier at the end of the bridge
    for (var b = 0; b < 4; b++) {
      var bx = BX + 4 + b * 15;
      p.box(bx, 0, ZE - 10, bx + 12, 9, ZE - 7, C(b % 2 ? '#ffffff' : '#e63946'), 0, 63);
      p.box(bx + 1, 0, ZE - 9.5, bx + 2, 9, ZE - 7.5, C('#333333'), 0);
    }
    // causeway continues into the haze beyond the city limit
    p.box(BX - 2.5, -40, ZE, BX + 2 * TILE + 2.5, 0, ZE + 2600, C('#6f6b66'), 0, 63);
    // jersey barriers along the north, west and east city limits
    var ww = World.getWorldW(), lim = World.SAND_Y * TILE;
    var jb = C('#c9c5bc');
    p.box(-6, 0, -6, ww + 6, 8, -1, jb, 0, 63);
    p.box(-6, 0, -1, -1, 8, lim, jb, 0, 63);
    p.box(ww + 1, 0, -1, ww + 6, 8, lim, jb, 0, 63);
  }

  /* ---------------- terrain beyond the city ---------------- */

  var tn = null;
  function L(i, j) { return tn[(((i % 64) + 64) % 64) * 64 + (((j % 64) + 64) % 64)]; }
  function tnoise(x, z) {
    // smooth value noise from a 64x64 lattice, 4 octaves
    var v = 0, a = 1, tot = 0, f = 1 / 1400;
    for (var o = 0; o < 4; o++) {
      var gx = x * f, gz = z * f, x0 = Math.floor(gx), z0 = Math.floor(gz), fx = gx - x0, fz = gz - z0;
      fx = fx * fx * (3 - 2 * fx); fz = fz * fz * (3 - 2 * fz);
      var n0 = L(x0, z0) * (1 - fx) + L(x0 + 1, z0) * fx, n1 = L(x0, z0 + 1) * (1 - fx) + L(x0 + 1, z0 + 1) * fx;
      v += (n0 * (1 - fz) + n1 * fz) * a; tot += a; a *= 0.5; f *= 2.1;
    }
    return v / tot;
  }

  function terrainH(x, z) {
    var ww = World.getWorldW(), Zs = World.WATER_Y * TILE;
    var dx = Math.max(0, -x, x - ww), dz = Math.max(0, -z);
    var d = Math.hypot(dx, dz);
    var base = z > Zs - 96 ? Ground.sandH(z) : CURB;
    if (z > Zs) base -= (z - Zs) * 0.2;
    var hill = Gfx.smooth(60, 1700, d) * (220 + 1100 * tnoise(x + 9000, z + 9000)) + Gfx.smooth(0, 400, d) * 14;
    return base + hill;
  }
  api.terrainH = terrainH;

  function terrain() {
    var r = U.makeRNG(4242);
    tn = new Float32Array(64 * 64);
    for (var i = 0; i < tn.length; i++) tn[i] = r();
    var m = batch('terrain');
    var ww = World.getWorldW(), wh = World.WATER_Y * TILE;
    var X0 = -8960, X1 = ww + 8960, Z0 = -8960, Z1 = wh + 7000, STEP = 160;   // cell edges on the city edges
    var nx = Math.ceil((X1 - X0) / STEP), nz = Math.ceil((Z1 - Z0) / STEP);
    var hs = new Float32Array((nx + 1) * (nz + 1));
    var x, z, j;
    for (j = 0; j <= nz; j++) for (i = 0; i <= nx; i++) hs[j * (nx + 1) + i] = terrainH(X0 + i * STEP, Z0 + j * STEP);
    var base = m.n;
    for (j = 0; j <= nz; j++) {
      for (i = 0; i <= nx; i++) {
        x = X0 + i * STEP; z = Z0 + j * STEP;
        var hh = hs[j * (nx + 1) + i];
        var hl = hs[j * (nx + 1) + Math.max(0, i - 1)], hr = hs[j * (nx + 1) + Math.min(nx, i + 1)];
        var hd = hs[Math.max(0, j - 1) * (nx + 1) + i], hu = hs[Math.min(nz, j + 1) * (nx + 1) + i];
        var gx = (hl - hr) / (2 * STEP), gz = (hd - hu) / (2 * STEP), gl = Math.hypot(gx, 1, gz);
        var slope = 1 - 1 / gl;
        var n = tnoise(x * 3.1, z * 3.1);
        var col;
        if (hh < -1) col = [0.62, 0.56, 0.42];
        else if (hh < 8) col = [0.78, 0.7, 0.5];
        else {
          var g = Math.min(1, hh / 900);
          col = [0.42 + n * 0.12 + slope * 0.25 + g * 0.1, 0.46 + n * 0.1 - g * 0.05, 0.28 + slope * 0.12];
        }
        m.vert(x, hh, z, gx / gl, 1 / gl, gz / gl, x / 300, z / 300, col, 0);
      }
    }
    for (j = 0; j < nz; j++) {
      for (i = 0; i < nx; i++) {
        var xa = X0 + i * STEP, za = Z0 + j * STEP;
        // skip cells completely inside the city
        if (xa >= 0 && xa + STEP <= ww && za >= 0 && za + STEP <= wh + 140) continue;
        var a = base + j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
        m.i.push(a, c, b, b, c, d);
      }
    }
    // scattered trees on the hills
    for (var t = 0; t < 520; t++) {
      x = X0 + r() * (X1 - X0); z = Z0 + r() * (Z1 - Z0);
      if (x > -150 && x < ww + 150 && z > -150) continue;
      var th = terrainH(x, z);
      if (th < 10) continue;
      treeAt(x, th - 1, z, 1.6 + r() * 1.4, Math.floor(r() * 4), r() * 6);
    }
    hillSign();
  }

  // Giant white letters on the northern hills (an original landmark).
  function hillSign() {
    var F = {
      N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
      E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
      O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
      C: ['01111', '10000', '10000', '10000', '10000', '10000', '01111'],
      A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
      S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
      T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
      ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000']
    };
    var word = 'NEON COAST', px = 16, gap = 30;
    var total = word.length * (5 * px + gap);
    var cx = World.getWorldW() * 0.42, cz = -1500;
    var m = batch('plain'), white = C('#f4f4f0');
    for (var k = 0; k < word.length; k++) {
      var g = F[word[k]];
      var lx0 = cx - total / 2 + k * (5 * px + gap);
      for (var row = 0; row < 7; row++) {
        for (var col = 0; col < 5; col++) {
          if (g[row][col] !== '1') continue;
          var x = lx0 + col * px;
          var gy = terrainH(x + px / 2, cz);
          var y1 = gy + (7 - row) * px + 20, y0 = y1 - px;
          m.box(x, y0, cz, x + px, y1, cz + 6, white, 0, 63);
          if (row === 6) m.box(x + px * 0.3, gy - 10, cz + 6, x + px * 0.7, y0, cz + 9, C('#888888'), 0);
        }
      }
    }
  }

  /* ---------------- ground tiles ---------------- */

  // One mesh with every tile at its height plus curb / causeway side faces.
  // UVs come from world position in the shader, so only positions + normals matter.
  function ground() {
    var W = World.getWidth(), Hh = World.getHeight(), T = World.T;
    var Zs = World.WATER_Y * TILE, deepRow = World.WATER_Y + 6;
    var m = new GLU.Mesh(), white = [1, 1, 1];
    var perChunk = {};
    function inMesh(tx, ty) {
      if (tx < 0 || ty < 0 || tx >= W || ty >= Hh) return false;
      return ty < deepRow || World.tileAt(tx, ty) === T.BRIDGE;
    }
    function cornerH(tx, ty, cx, cz) {   // height of tile (tx,ty) at world corner (cx,cz)
      var t = World.tileAt(tx, ty);
      if (t === T.BRIDGE) return 0;
      if (t === T.SAND || t === T.WATER) return Ground.sandH(cz);
      return Ground.tileH(tx, ty);
    }
    function outsideH(cz) { return cz > Zs - 96 ? Ground.sandH(cz) : CURB; }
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
          if (n[0] < 0 || n[0] >= W || n[1] < 0) { na = outsideH(n[3]); nbh = outsideH(n[5]); }
          else if (!inMesh(n[0], n[1])) { na = -26; nbh = -26; }
          else { na = cornerH(n[0], n[1], n[2], n[3]); nbh = cornerH(n[0], n[1], n[4], n[5]); }
          if (ha > na + 0.05 || hb > nbh + 0.05) {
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
    B = {};
    lights = { lamps: [], aviation: [], fountains: [] };
    templates();
    var lots = World.getLots();
    for (var i = 0; i < lots.length; i++) if (lots[i].kind === 'building') building(lots[i]);
    scenery();
    bridgeAndEdges();
    terrain();
    var g = ground();
    return { batches: B, ground: g, lights: lights };
  };

  // Building boxes for camera collision (2D footprint + height).
  api.boxesAt = function (tx, ty) {
    var lot = World.lotAt(tx, ty);
    return lot && lot.boxes ? lot.boxes : null;
  };

  return api;
})();
