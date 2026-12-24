'use strict';
/* NEON COAST CITY - ground layer for the 3D city. Global Ground.
   - Places street furniture and vegetation deterministically (lamps, palms,
     trees, umbrellas, hydrants, signals...) for city3d.js to build as meshes.
   - Paints the flat ground (asphalt, markings, sidewalks, sand, lots) into
     canvases: high-resolution 256-unit chunks near the camera, one low-res
     map of the whole city, and a night light map from the street lamps.
   - Knows the ground height (curbs, beach slope, sea bed).
   Nothing touches the DOM until init / bake calls. */
var Ground = (function () {
  var api = {};
  var T = null, TILE = CFG.TILE;
  var CH = 256;                  // chunk size in world units
  var CURB = 1.6;                // sidewalks / lots sit this much above the road
  var WATER_LEVEL = -1.2;
  api.CH = CH;
  api.CURB = CURB;
  api.WATER_LEVEL = WATER_LEVEL;

  var buckets = {};              // chunk key -> lots touching the chunk
  var S = null;                  // scenery lists
  api.scenery = null;

  function key(cx, cy) { return cx * 1000 + cy; }
  function addLot(L) {
    var cx0 = Math.floor(L.x0 * TILE / CH), cy0 = Math.floor(L.y0 * TILE / CH);
    var cx1 = Math.floor((L.x1 * TILE - 1) / CH), cy1 = Math.floor((L.y1 * TILE - 1) / CH);
    for (var cy = cy0; cy <= cy1; cy++) for (var cx = cx0; cx <= cx1; cx++) {
      var k = key(cx, cy);
      (buckets[k] || (buckets[k] = [])).push(L);
    }
  }

  /* ---------------- heights ---------------- */

  // Beach profile by distance to the shore (d > 0 inland, < 0 at sea).
  function shoreH(d) {
    if (d >= 96) return CURB;
    if (d >= 0) { var t = 1 - d / 96; return CURB - (CURB + 3) * t * t; }
    return Math.max(-26, -3 + d * 0.12);
  }
  api.shoreH = shoreH;
  api.sandAt = function (x, y) { return shoreH(World.shoreDist(x, y)); };

  // Base height of a tile (sand / sea use the shore distance per corner instead).
  function tileH(t) {
    if (t === T.ROAD || t === T.BRIDGE) return 0;
    return CURB;
  }
  api.tileH = function (tx, ty) { if (!T) T = World.T; return tileH(World.tileAt(tx, ty)); };
  api.isSloped = function (t) { return t === T.SAND || t === T.WATER; };

  // Ground height under a world point (for cars, people, props).
  api.heightAt = function (x, y) {
    if (!T) T = World.T;
    var t = World.tileAtPx(x, y);
    if (t === T.SAND || t === T.WATER) return Math.max(api.sandAt(x, y), WATER_LEVEL);
    if (t === T.MOUNT) return CURB + World.mountainAt(x, y);
    return tileH(t);
  };

  /* ---------------- scenery placement ---------------- */

  function h(x, y, s) { return Gfx.hash(x, y, s); }

  function buildScenery() {
    buckets = {};
    S = api.scenery = { palms: [], trees: [], lamps: [], umbrellas: [], huts: [], dumpsters: [],
                        benches: [], fountains: [], hedges: [], hydrants: [], bins: [], signals: [],
                        planters: [], towels: [], penjors: [], temples: [], flags: [] };
    var W = World.getWidth(), H = World.getHeight(), tiles = World.getTiles();
    var P = World.ROAD_PERIOD;
    var lots = World.getLots();
    var i, tx, ty;
    for (i = 0; i < lots.length; i++) addLot(lots[i]);

    function palm(x, y, s) {
      S.palms.push({ x: x, y: y, h: 70 + h(x | 0, y | 0, 3) * 45, s: (0.85 + h(x | 0, y | 0, 6) * 0.3) * (s || 1),
                     lean: (h(x | 0, y | 0, 5) - 0.5) * 0.5, rot: h(x | 0, y | 0, 7) * 6.283, v: Math.floor(h(x | 0, y | 0, 4) * 4) });
    }
    function tree(x, y, s) {
      S.trees.push({ x: x, y: y, s: s || (0.85 + h(x | 0, y | 0, 5) * 0.4), v: Math.floor(h(x | 0, y | 0, 3) * 4), rot: h(x | 0, y | 0, 4) * 6.283 });
    }

    for (ty = 0; ty < H; ty++) {
      for (tx = 0; tx < W; tx++) {
        var t = tiles[ty * W + tx];
        var rx = tx % P, ry = ty % P;
        var px = tx * TILE, py = ty * TILE;
        if (t === T.TREE) tree(px + 16 + (h(tx, ty, 1) - 0.5) * 10, py + 16 + (h(tx, ty, 2) - 0.5) * 10, 1 + h(tx, ty, 8) * 0.5);
        if (t === T.SIDEWALK) {
          // street lamps, alternating sides, away from intersections
          var lamp = null;
          if ((rx === P - 1 || rx === 2) && (ry === 5 || ry === 10)) {
            var west = rx === P - 1;   // sidewalk west of a vertical road -> arm points east
            lamp = { x: west ? px + TILE - 5 : px + 5, y: py + 16, ax: west ? 1 : -1, ay: 0 };
          } else if ((ry === P - 1 || ry === 2) && (rx === 7 || rx === 11)) {
            var north = ry === P - 1;
            lamp = { x: px + 16, y: north ? py + TILE - 5 : py + 5, ax: 0, ay: north ? 1 : -1 };
          }
          if (lamp) { lamp.hx = lamp.x + lamp.ax * 22; lamp.hy = lamp.y + lamp.ay * 22; S.lamps.push(lamp); }
          var nearRoad = roadSide(tx, ty);
          var alongR = nearRoad && nearRoad[0] ? ry : rx, midBlock = alongR > 2 && alongR < P - 1;   // away from the corners
          var hv = h(tx, ty, 21);
          if (!lamp && nearRoad && midBlock) {
            if (hv < 0.035) S.hydrants.push({ x: px + 16 + nearRoad[0] * 10, y: py + 16 + nearRoad[1] * 10 });
            else if (hv > 0.955) S.bins.push({ x: px + 16 + nearRoad[0] * 9, y: py + 16 + nearRoad[1] * 9, r: h(tx, ty, 22) * 6.283 });
          }
          // penjor: the curved bamboo poles arching over village roads
          if (!lamp && nearRoad && midBlock) {
            var pd = World.districtAt(tx, ty);
            if (alongR % 4 === 0 && h(tx, ty, 51) < (pd === 'desa' ? 0.8 : (pd === 'sawah' ? 0.12 : 0.22))) {
              S.penjors.push({ x: px + 16 + nearRoad[0] * 11, y: py + 16 + nearRoad[1] * 11, r: Math.atan2(nearRoad[1], nearRoad[0]) });
            }
          }
          // street trees in the leafy districts
          if (!lamp && nearRoad && midBlock && (tx + ty) % 3 === 0) {
            var d = districtAt(tx, ty);
            if ((d === 'residential' || d === 'desa') && h(tx, ty, 23) < 0.6) tree(px + 16 - nearRoad[0] * 4, py + 16 - nearRoad[1] * 4, 0.7 + h(tx, ty, 24) * 0.3);
            else if ((d === 'midtown' || d === 'beach') && h(tx, ty, 23) < 0.35) palm(px + 16 - nearRoad[0] * 4, py + 16 - nearRoad[1] * 4, 0.85);
          }
        }
        // coconut palms: along the back of the beaches and scattered over the countryside
        if (t === T.SAND && h(tx, ty, 9) < 0.4 && World.shoreDist(px + 16, py + 16) > 78) palm(px + 16, py + 14 + h(tx, ty, 9) * 10, 1.1);
        if (t === T.PARK && h(tx, ty, 33) < 0.1) palm(px + 16, py + 16, 1);
        if (t === T.PADDY && h(tx, ty, 33) < 0.016) palm(px + 16, py + 16, 1);
        if (t === T.SAND) sandScenery(tx, ty, px, py);
        if (t === T.GRASS && !World.lotAt(tx, ty) && h(tx, ty, 41) < 0.09) {
          S.dumpsters.push({ x: px + 15, y: py + 10, c: h(tx, ty, 41) < 0.045 ? '#2f6b45' : '#2d4a7a', r: h(tx, ty, 42) < 0.5 ? 0 : Math.PI / 2 });
        }
        if (t === T.BRIDGE && ty % 5 === 0) {
          var bw = tx % P === 0;
          S.lamps.push({ x: bw ? px - 2 : px + TILE + 2, y: py + 16, ax: bw ? 1 : -1, ay: 0, hx: bw ? px + 20 : px + TILE - 20, hy: py + 16, bridge: true });
        }
      }
    }
    // signals at intersections (two diagonal corners each)
    var nd = World.getNodes(), ad = World.getAdj();
    for (i = 0; i < nd.length; i++) {
      var kx = nd[i].kx, ky = nd[i].ky, town = World.districtAt(kx * P, ky * P);
      if (ad[i].length < 3 || town === 'sawah' || town === 'desa') continue;
      var ix = kx * P * TILE, iy = ky * P * TILE;
      if (World.tileAt(kx * P - 1, ky * P - 1) === T.SIDEWALK) S.signals.push({ x: ix - 5, y: iy - 5, dx: 1, dy: -1 });
      if (World.tileAt(kx * P + 2, ky * P + 2) === T.SIDEWALK) S.signals.push({ x: ix + 2 * TILE + 5, y: iy + 2 * TILE + 5, dx: -1, dy: 1 });
    }
    // lot furniture (plazas, gardens)
    for (i = 0; i < lots.length; i++) lotLayout(lots[i], palm, tree);
    // park: central fountain + benches along the ring path
    var pk = parkBlocks();
    for (i = 0; i < pk.length; i++) {
      var b = pk[i];
      if (b.fountain) S.fountains.push({ x: b.mx, y: b.my, r: 22, park: true });
      for (var bn = 0; bn < 6; bn++) {
        var a = bn / 6 * Math.PI * 2 + 0.4;
        S.benches.push({ x: b.mx + Math.cos(a) * (b.s * 0.33 + 12), y: b.my + Math.sin(a) * (b.s * 0.3 + 12), r: a + Math.PI / 2 });
      }
    }
  }

  // Unit vector from a sidewalk tile toward an adjacent road (or null).
  function roadSide(tx, ty) {
    if (isRoadT(World.tileAt(tx, ty - 1))) return [0, -1];
    if (isRoadT(World.tileAt(tx, ty + 1))) return [0, 1];
    if (isRoadT(World.tileAt(tx - 1, ty))) return [-1, 0];
    if (isRoadT(World.tileAt(tx + 1, ty))) return [1, 0];
    return null;
  }

  function districtAt(tx, ty) { return World.districtAt(tx, ty); }

  function sandScenery(tx, ty, px, py) {
    var hv = h(tx, ty, 31), d = World.shoreDist(px + 16, py + 16), k = World.districtAt(tx, ty);
    if (d < 40 || d > 90) return;
    if (hv < (k === 'beach' ? 0.2 : 0.03)) {
      var r = U.makeRNG(Math.floor(hv * 1e9));
      var ux = px + 8 + r() * 16, uy = py + 8 + r() * 16;
      var tc = ['#e63946', '#1d78b5', '#f4d35e', '#2a9d8f', '#ff8fab', '#ffffff'];
      for (var n = 0; n < 2; n++) {
        if (r() < 0.6) S.towels.push({ x: ux + 7 + n * 9, y: uy - 4, c: tc[Math.floor(r() * tc.length)], stripe: r() < 0.5 });
      }
      var cols = [['#ffffff', '#e63946'], ['#ffffff', '#1d78b5'], ['#f4d35e', '#ffffff'], ['#ffffff', '#2a9d8f'], ['#ff8fab', '#ffffff']];
      S.umbrellas.push({ x: ux, y: uy, r: 16, c: cols[Math.floor(r() * cols.length)], tilt: (r() - 0.5) * 0.3 });
    } else if (k === 'beach' && hv > 0.985) S.huts.push({ x: px + 16, y: py + 14 });
  }

  function parkBlocks() {
    var P = World.ROAD_PERIOD, out = [], L = World.getParks();
    for (var i = 0; i < L.length; i++) {
      var X0 = (L[i].bx * P + 2) * TILE, Y0 = (L[i].by * P + 2) * TILE, Sz = (P - 2) * TILE;
      out.push({ X0: X0, Y0: Y0, s: Sz, mx: X0 + Sz / 2, my: Y0 + Sz / 2, fountain: i === 0 });
    }
    return out;
  }

  // Deterministic layout of an open lot; the painter and the 3D builder share it.
  function lotLayout(lot, palm, tree) {
    if (lot.kind === 'building' || lot.kind === 'runway') return;
    var X0 = lot.x0 * TILE, Y0 = lot.y0 * TILE, X1 = lot.x1 * TILE, Y1 = lot.y1 * TILE;
    var w = X1 - X0, hh = Y1 - Y0;
    var r = U.makeRNG((lot.seed ^ 0x77) >>> 0);
    var g = lot._g = { stains: [] };
    if (lot.kind === 'temple') {
      S.temples.push(lot);
      for (var fp = 0; fp < 2; fp++) if (r() < 0.8) { var qa = fp ? X1 - 18 : X0 + 18; (r() < 0.5 ? palm : tree)(qa, Y0 + 18, 0.8); }
    } else if (lot.kind === 'parking') {
      for (var o = 0; o < 4; o++) g.stains.push([X0 + 20 + r() * (w - 40), Y0 + 20 + r() * (hh - 40), 5 + r() * 5, r() * 3]);
    } else if (lot.kind === 'plaza') {
      if (w >= 128 && hh >= 128 && r() < 0.6) {
        g.fountain = { x: X0 + w / 2, y: Y0 + hh / 2, r: Math.min(w, hh) * 0.18 };
        S.fountains.push(g.fountain);
      }
      var nP = 2 + Math.floor(r() * 4);
      g.planters = [];
      for (var p = 0; p < nP; p++) {
        var pl = { x: X0 + 16 + r() * (w - 32), y: Y0 + 16 + r() * (hh - 32) };
        if (g.fountain && Math.hypot(pl.x - g.fountain.x, pl.y - g.fountain.y) < g.fountain.r + 20) continue;
        g.planters.push(pl);
        S.planters.push(pl);
        tree(pl.x, pl.y, 0.7 + r() * 0.3);
      }
      for (var bn = 0; bn < 3; bn++) {
        S.benches.push({ x: X0 + 18 + r() * (w - 36), y: Y0 + 12 + r() * (hh - 24), r: r() < 0.5 ? 0 : Math.PI / 2 });
      }
      if (lot.district !== 'industrial' && r() < 0.5) palm(X0 + 10 + r() * (w - 20), Y0 + 10 + r() * (hh - 20));
    } else {
      // gardens: lawn, hedge ring, maybe a pool with loungers and an umbrella
      S.hedges.push({ x0: X0 + 1, y0: Y0 + 1, x1: X1 - 1, y1: Y1 - 1 });
      if (lot.kind === 'pool') {
        var pw = Math.max(24, w * (0.4 + r() * 0.2)), ph = Math.max(18, hh * (0.3 + r() * 0.2));
        g.pool = { x: X0 + (w - pw) / 2, y: Y0 + (hh - ph) / 2, w: pw, h: ph };
        g.loungerSeed = Math.floor(r() * 1e9);
        if (r() < 0.7) {
          var cols = [['#ffffff', '#e63946'], ['#ffffff', '#1d78b5'], ['#f4d35e', '#ffffff'], ['#ffffff', '#2a9d8f']];
          S.umbrellas.push({ x: g.pool.x - 4, y: g.pool.y + ph + 12, r: 13, c: cols[Math.floor(r() * cols.length)], tilt: 0 });
        }
      }
      var nt = Math.floor(r() * 3);
      for (var tt = 0; tt < nt; tt++) {
        var qx = X0 + 14 + r() * (w - 28), qy = Y0 + 14 + r() * (hh - 28);
        if (g.pool && qx > g.pool.x - 12 && qx < g.pool.x + g.pool.w + 12 && qy > g.pool.y - 12 && qy < g.pool.y + g.pool.h + 24) continue;
        if (lot.district === 'beach' || r() < 0.4) palm(qx, qy); else tree(qx, qy);
      }
    }
  }

  /* ---------------- chunk painting ---------------- */

  function tileType(tx, ty) { return World.tileAt(tx, ty); }

  // Paints the flat ground of chunk (cx,cy) at k canvas px per world unit.
  api.bakeChunk = function (cx, cy, k) {
    var c = Gfx.canvas(CH * k, CH * k), x = c.getContext('2d');
    x.setTransform(k, 0, 0, k, -cx * CH * k, -cy * CH * k);
    paintArea(x, cx * CH, cy * CH, CH, CH, true);
    return c;
  };

  // Whole-city low-resolution ground (for everything beyond the chunk cache).
  api.bakeFar = function (k) {
    var ww = World.getWorldW(), wh = World.getWorldH();
    var c = Gfx.canvas(ww * k, wh * k), x = c.getContext('2d');
    x.setTransform(k, 0, 0, k, 0, 0);
    paintArea(x, 0, 0, ww, wh, false);
    return c;
  };

  function paintArea(x, X, Y, Wd, Ht, detail) {
    var W = World.getWidth(), H = World.getHeight();
    var tx0 = Math.max(0, Math.floor(X / TILE) - 1), ty0 = Math.max(0, Math.floor(Y / TILE) - 1);
    var tx1 = Math.min(W - 1, Math.floor((X + Wd) / TILE)), ty1 = Math.min(H - 1, Math.floor((Y + Ht) / TILE));
    var P = World.ROAD_PERIOD;
    var pat = Gfx.pat, tx, ty, t, px, py;

    // --- pass A: base materials ---
    for (ty = ty0; ty <= ty1; ty++) {
      for (tx = tx0; tx <= tx1; tx++) {
        t = tileType(tx, ty); px = tx * TILE; py = ty * TILE;
        var fs;
        switch (t) {
          case T.ROAD: case T.BRIDGE: fs = pat.asphalt; break;
          case T.SIDEWALK: fs = pat.concrete; break;
          case T.SAND: case T.WATER: fs = pat.sand; break;
          case T.PARK: case T.TREE: case T.MOUNT: fs = pat.grass; break;
          case T.PADDY: fs = '#5f8f3a'; break;
          case T.BUILDING: fs = pat.concrete; break;
          default: {
            var lot = World.lotAt(tx, ty);
            if (!lot) fs = pat.alley;
            else if (lot.kind === 'parking') fs = pat.lot;
            else if (lot.kind === 'plaza' || lot.kind === 'temple') fs = pat.pavers;
            else if (lot.kind === 'runway') fs = pat.asphalt;
            else fs = pat.grass;
          }
        }
        x.fillStyle = fs; x.fillRect(px, py, TILE, TILE);
        if (t === T.PARK || t === T.TREE) { x.fillStyle = 'rgba(20,70,10,0.08)'; x.fillRect(px, py, TILE, TILE); }
      }
    }
    // wet sand and the sea bed (seen through the shallow water), by distance to the shore
    var ST = detail ? 8 : 32;
    for (ty = ty0; ty <= ty1; ty++) {
      for (tx = tx0; tx <= tx1; tx++) {
        t = tileType(tx, ty);
        if (t !== T.SAND && t !== T.WATER) continue;
        for (var oy = 0; oy < TILE; oy += ST) for (var ox = 0; ox < TILE; ox += ST) {
          var dd = World.shoreDist(tx * TILE + ox + ST / 2, ty * TILE + oy + ST / 2);
          if (dd > 100) continue;
          var a = dd > 0 ? 0.5 * (1 - dd / 100) : Math.min(0.85, 0.5 - dd * 0.002), m = U.clamp(-dd / 200, 0, 1);
          x.fillStyle = 'rgba(' + Math.round(96 - 66 * m) + ',' + Math.round(82 - 12 * m) + ',' + Math.round(58 + 22 * m) + ',' + a.toFixed(3) + ')';
          x.fillRect(tx * TILE + ox, ty * TILE + oy, ST, ST);
        }
      }
    }
    // --- pass B: per-tile details ---
    for (ty = ty0; ty <= ty1; ty++) {
      for (tx = tx0; tx <= tx1; tx++) {
        t = tileType(tx, ty); px = tx * TILE; py = ty * TILE;
        if (t === T.ROAD) roadDetails(x, tx, ty, px, py, P);
        else if (t === T.BRIDGE) bridgeDetails(x, tx, ty, px, py);
        else if (t === T.PADDY) paddyDetails(x, tx, ty, px, py, detail);
        else if (!detail) continue;
        else if (t === T.SIDEWALK) sidewalkDetails(x, tx, ty, px, py);
        else if (t === T.SAND) sandDetails(x, tx, ty, px, py);
        else if (t === T.GRASS && !World.lotAt(tx, ty)) alleyDetails(x, tx, ty, px, py);
      }
    }

    // --- pass C: lot grounds, park ---
    var seen = {};
    var cx0 = Math.floor(X / CH) - 1, cy0 = Math.floor(Y / CH) - 1;
    var cx1 = Math.floor((X + Wd) / CH), cy1 = Math.floor((Y + Ht) / CH);
    for (var cy = cy0; cy <= cy1; cy++) {
      for (var cx = cx0; cx <= cx1; cx++) {
        var ls = buckets[key(cx, cy)];
        if (!ls) continue;
        for (var li = 0; li < ls.length; li++) {
          if (seen[ls[li].id]) continue;
          seen[ls[li].id] = 1;
          lotGround(x, ls[li]);
        }
      }
    }
    parkGround(x, X, Y, Wd, Ht);
    if (detail) {
      // beach towels
      for (var i = 0; i < S.towels.length; i++) {
        var tw = S.towels[i];
        if (tw.x < X - 20 || tw.x > X + Wd + 20 || tw.y < Y - 20 || tw.y > Y + Ht + 20) continue;
        x.fillStyle = 'rgba(0,0,0,0.12)'; x.fillRect(tw.x + 0.8, tw.y + 0.8, 7, 14);
        x.fillStyle = tw.c; x.fillRect(tw.x, tw.y, 7, 14);
        x.fillStyle = tw.stripe ? 'rgba(255,255,255,0.7)' : 'rgba(0,0,0,0.2)';
        x.fillRect(tw.x, tw.y + 3, 7, 1.6); x.fillRect(tw.x, tw.y + 9, 7, 1.6);
      }
    }
  }

  function roadDetails(x, tx, ty, px, py, P) {
    var rx = tx % P, ry = ty % P;
    var vert = rx < 2, horiz = ry < 2;
    var h = Gfx.hash(tx, ty, 11);
    if (vert && horiz) {
      x.fillStyle = 'rgba(255,255,255,0.035)'; x.fillRect(px, py, TILE, TILE);
      if (h < 0.08) manhole(x, px + 16, py + 16);
      return;
    }
    var Y = '#e9c046', Wt = 'rgba(240,240,236,0.9)';
    // tyre wear
    x.fillStyle = 'rgba(0,0,0,0.07)';
    if (vert) { x.fillRect(px + 6, py, 6, TILE); x.fillRect(px + 20, py, 6, TILE); }
    else { x.fillRect(px, py + 6, TILE, 6); x.fillRect(px, py + 20, TILE, 6); }
    if (vert) {
      var cxl = (tx - rx + 1) * TILE;
      var cwA = ry === 2, cwB = ry === P - 1;
      var y0 = py, y1 = py + TILE;
      if (cwA) y0 = py + 18; if (cwB) y1 = py + 14;
      x.fillStyle = Y;
      if (rx === 0) x.fillRect(cxl - 3.2, y0, 1.8, y1 - y0); else x.fillRect(cxl + 1.4, y0, 1.8, y1 - y0);
      x.fillStyle = Wt;
      if (rx === 0) x.fillRect(px + 3, y0, 1.5, y1 - y0); else x.fillRect(px + TILE - 4.5, y0, 1.5, y1 - y0);
      if (cwA || cwB) {
        var zy = cwA ? py + 2 : py + 16;
        x.fillStyle = 'rgba(242,242,238,0.92)';
        for (var s = 0; s < 5; s++) x.fillRect(px + 2.5 + s * 6, zy, 3.4, 13);
        x.fillStyle = Wt;
        if (cwA && rx === 1) x.fillRect(px, py + 18.5, TILE - 2, 2.4);
        if (cwB && rx === 0) x.fillRect(px + 2, py + 11, TILE - 2, 2.4);
      }
    } else {
      var cyl = (ty - ry + 1) * TILE;
      var cwL = rx === 2, cwR = rx === P - 1;
      var x0 = px, x1 = px + TILE;
      if (cwL) x0 = px + 18; if (cwR) x1 = px + 14;
      x.fillStyle = Y;
      if (ry === 0) x.fillRect(x0, cyl - 3.2, x1 - x0, 1.8); else x.fillRect(x0, cyl + 1.4, x1 - x0, 1.8);
      x.fillStyle = Wt;
      if (ry === 0) x.fillRect(x0, py + 3, x1 - x0, 1.5); else x.fillRect(x0, py + TILE - 4.5, x1 - x0, 1.5);
      if (cwL || cwR) {
        var zx = cwL ? px + 2 : px + 16;
        x.fillStyle = 'rgba(242,242,238,0.92)';
        for (var s2 = 0; s2 < 5; s2++) x.fillRect(zx, py + 2.5 + s2 * 6, 13, 3.4);
        x.fillStyle = Wt;
        if (cwL && ry === 0) x.fillRect(px + 18.5, py + 2, 2.4, TILE - 2);
        if (cwR && ry === 1) x.fillRect(px + 11, py, 2.4, TILE - 2);
      }
    }
    if (h < 0.04) manhole(x, px + 16, py + (vert ? 10 : 16));
    else if (h > 0.93) { // asphalt patch / oil stain
      x.fillStyle = h > 0.97 ? 'rgba(0,0,0,0.14)' : 'rgba(255,255,255,0.04)';
      x.beginPath(); x.ellipse(px + 8 + h * 14, py + 10 + h * 10, 6 + h * 4, 4, h * 3, 0, 6.283); x.fill();
    }
  }

  function manhole(x, mx, my) {
    x.fillStyle = 'rgba(0,0,0,0.35)'; x.beginPath(); x.arc(mx, my, 5.2, 0, 6.283); x.fill();
    x.fillStyle = '#4b4c4f'; x.beginPath(); x.arc(mx, my, 4.4, 0, 6.283); x.fill();
    x.strokeStyle = 'rgba(0,0,0,0.4)'; x.lineWidth = 0.5;
    for (var i = -2; i <= 2; i++) { x.beginPath(); x.moveTo(mx - 3.6, my + i * 1.5); x.lineTo(mx + 3.6, my + i * 1.5); x.stroke(); }
  }

  function isRoadT(t) { return t === T.ROAD || t === T.BRIDGE; }

  function sidewalkDetails(x, tx, ty, px, py) {
    x.fillStyle = 'rgba(0,0,0,0.09)';
    x.fillRect(px, py, TILE, 0.6); x.fillRect(px, py, 0.6, TILE);
    x.fillRect(px + 16, py, 0.5, TILE); x.fillRect(px, py + 16, TILE, 0.5);
    var n = isRoadT(tileType(tx, ty - 1)), s = isRoadT(tileType(tx, ty + 1));
    var w = isRoadT(tileType(tx - 1, ty)), e = isRoadT(tileType(tx + 1, ty));
    var cc = '#e4e0d8', gut = 'rgba(0,0,0,0.38)';
    if (n) { x.fillStyle = cc; x.fillRect(px, py, TILE, 2.6); x.fillStyle = gut; x.fillRect(px, py - 1.4, TILE, 1.4); }
    if (s) { x.fillStyle = cc; x.fillRect(px, py + TILE - 2.6, TILE, 2.6); x.fillStyle = gut; x.fillRect(px, py + TILE, TILE, 1.4); }
    if (w) { x.fillStyle = cc; x.fillRect(px, py, 2.6, TILE); x.fillStyle = gut; x.fillRect(px - 1.4, py, 1.4, TILE); }
    if (e) { x.fillStyle = cc; x.fillRect(px + TILE - 2.6, py, 2.6, TILE); x.fillStyle = gut; x.fillRect(px + TILE, py, 1.4, TILE); }
    var h = Gfx.hash(tx, ty, 21);
    if (h < 0.05 && (n || s || w || e)) { // storm drain on the curb
      x.fillStyle = '#2b2c2e';
      if (n) x.fillRect(px + 10, py - 1.2, 10, 2.4); else if (s) x.fillRect(px + 10, py + TILE - 1.2, 10, 2.4);
      else if (w) x.fillRect(px - 1.2, py + 10, 2.4, 10); else x.fillRect(px + TILE - 1.2, py + 10, 2.4, 10);
    } else if (h > 0.985) {
      x.fillStyle = 'rgba(70,55,40,0.12)'; x.beginPath(); x.arc(px + 12, py + 18, 4, 0, 6.283); x.fill();
    }
  }

  // Rice: each field is one growth stage (flooded, young, green, ripe) behind earth bunds.
  var RICE = ['#7f9a86', '#7fae45', '#5c9c34', '#4f8f30', '#6aa53a', '#b9a94a'];
  function paddyDetails(x, tx, ty, px, py, detail) {
    var fx = Math.floor(tx / 3), fy = Math.floor((ty + (fx % 2)) / 2), v = Math.floor(Gfx.hash(fx, fy, 61) * RICE.length);
    x.fillStyle = RICE[v]; x.fillRect(px, py, TILE, TILE);
    if (detail) {
      x.fillStyle = v === 0 ? 'rgba(70,120,40,0.55)' : 'rgba(20,50,0,0.22)';
      for (var r = 2; r < TILE; r += 4) x.fillRect(px, py + r, TILE, v === 0 ? 0.8 : 1.6);        // planted rows
      if (v === 0) { x.fillStyle = 'rgba(190,215,225,0.35)'; x.fillRect(px, py, TILE, TILE); }
    }
    x.fillStyle = '#6f6a3c';
    if (tx % 3 === 0) x.fillRect(px, py, 3, TILE);
    if ((ty + (fx % 2)) % 2 === 0) x.fillRect(px, py, TILE, 3);
  }

  function bridgeDetails(x, tx, ty, px, py) {
    var overWater = World.shoreDist(px, py) < 0;
    if (tx % World.ROAD_PERIOD === 0) {
      x.fillStyle = '#e9c046';
      x.fillRect(px + TILE - 3.2, py, 1.8, TILE);
      x.fillStyle = 'rgba(240,240,236,0.9)'; x.fillRect(px + 6, py, 1.5, TILE);
      if (overWater) { x.fillStyle = 'rgba(0,10,30,0.22)'; x.fillRect(px - 9, py, 6, TILE); }
      x.fillStyle = '#d8d4cb'; x.fillRect(px - 3, py, 5, TILE);
      x.fillStyle = 'rgba(0,0,0,0.25)'; x.fillRect(px + 2, py, 1, TILE);
    } else {
      x.fillStyle = '#e9c046'; x.fillRect(px + 1.4, py, 1.8, TILE);
      x.fillStyle = 'rgba(240,240,236,0.9)'; x.fillRect(px + TILE - 7.5, py, 1.5, TILE);
      if (overWater) { x.fillStyle = 'rgba(0,10,30,0.32)'; x.fillRect(px + TILE + 3, py, 18, TILE); }
      x.fillStyle = '#d8d4cb'; x.fillRect(px + TILE - 2, py, 5, TILE);
      x.fillStyle = 'rgba(255,255,255,0.4)'; x.fillRect(px + TILE - 2, py, 1, TILE);
    }
  }

  function sandDetails(x, tx, ty, px, py) {
    var hv = Gfx.hash(tx, ty, 31);
    if (hv > 0.97 && World.shoreDist(px, py) > 40) { // footprints
      x.fillStyle = 'rgba(120,100,70,0.18)';
      for (var f = 0; f < 5; f++) { x.beginPath(); x.ellipse(px + 6 + f * 5, py + 10 + (f % 2) * 5, 1.4, 2.2, 0.3, 0, 6.283); x.fill(); }
    }
  }

  function alleyDetails(x, tx, ty, px, py) {
    x.fillStyle = 'rgba(0,0,0,0.08)';
    x.fillRect(px, py, TILE, 0.6); x.fillRect(px, py, 0.6, TILE);
    var hv = Gfx.hash(tx, ty, 41);
    if (hv > 0.92) { x.fillStyle = 'rgba(0,0,0,0.1)'; x.beginPath(); x.ellipse(px + 16, py + 16, 9, 5, hv * 4, 0, 6.283); x.fill(); }
  }

  function lotGround(x, lot) {
    if (lot.kind === 'runway') { runwayGround(x, lot); return; }
    if (lot.kind === 'building' || !lot._g) return;
    var X0 = lot.x0 * TILE, Y0 = lot.y0 * TILE, X1 = lot.x1 * TILE, Y1 = lot.y1 * TILE;
    var w = X1 - X0, hh = Y1 - Y0, g = lot._g, i;
    if (lot.kind === 'parking') {
      x.strokeStyle = '#d6d2ca'; x.lineWidth = 3; x.strokeRect(X0 + 1.5, Y0 + 1.5, w - 3, hh - 3);
      x.fillStyle = 'rgba(245,245,240,0.85)';
      var horiz = w >= hh, D2 = 40, SW = 24;
      if (horiz) {
        for (var sx = X0 + 8; sx <= X1 - 8; sx += SW) { x.fillRect(sx, Y0 + 4, 1.4, D2); if (hh > 110) x.fillRect(sx, Y1 - 4 - D2, 1.4, D2); }
      } else {
        for (var sy = Y0 + 8; sy <= Y1 - 8; sy += SW) { x.fillRect(X0 + 4, sy, D2, 1.4); if (w > 110) x.fillRect(X1 - 4 - D2, sy, D2, 1.4); }
      }
      for (i = 0; i < g.stains.length; i++) {
        var st = g.stains[i];
        x.fillStyle = 'rgba(0,0,0,0.12)';
        x.beginPath(); x.ellipse(st[0], st[1], st[2], 3, st[3], 0, 6.283); x.fill();
      }
    } else if (lot.kind === 'temple') {
      x.fillStyle = 'rgba(90,60,45,0.18)'; x.fillRect(X0, Y0, w, hh);
    } else if (lot.kind === 'plaza') {
      x.strokeStyle = 'rgba(70,55,40,0.35)'; x.lineWidth = 1; x.strokeRect(X0 + 0.5, Y0 + 0.5, w - 1, hh - 1);
      if (g.fountain) {
        x.fillStyle = '#d9d2c3'; x.beginPath(); x.arc(g.fountain.x, g.fountain.y, g.fountain.r + 8, 0, 6.283); x.fill();
      }
      for (i = 0; i < (g.planters || []).length; i++) {
        x.fillStyle = 'rgba(0,0,0,0.12)'; x.beginPath(); x.arc(g.planters[i].x, g.planters[i].y, 14, 0, 6.283); x.fill();
      }
    } else {
      x.fillStyle = 'rgba(255,255,255,0.045)';
      for (var s2 = 0; s2 < w; s2 += 16) x.fillRect(X0 + s2, Y0, 8, hh);
      x.strokeStyle = '#2c5a24'; x.lineWidth = 6; x.strokeRect(X0 + 3, Y0 + 3, w - 6, hh - 6);
      if (g.pool) {
        var pl = g.pool;
        x.fillStyle = Gfx.pat.travertine; x.fillRect(pl.x - 8, pl.y - 8, pl.w + 16, pl.h + 22);
        Gfx.poolAt(x, pl.x, pl.y, pl.w, pl.h);
        var r = U.makeRNG(g.loungerSeed >>> 0);
        for (var l = 0; l < Math.floor(pl.w / 10); l++) Gfx.lounger(x, pl.x + 2 + l * 10, pl.y + pl.h + 3, r);
      }
    }
  }

  function runwayGround(x, lot) {
    var X0 = lot.x0 * TILE, Y0 = lot.y0 * TILE, X1 = lot.x1 * TILE - TILE, Y1 = lot.y1 * TILE, my = (Y0 + Y1) / 2, i;
    x.fillStyle = 'rgba(245,245,240,0.92)';
    x.fillRect(X0 + 10, Y0 + 10, X1 - X0 - 20, 2.5); x.fillRect(X0 + 10, Y1 - 12.5, X1 - X0 - 20, 2.5);
    for (i = X0 + 150; i < X1 - 70; i += 60) x.fillRect(i, my - 1.5, 32, 3);
    for (i = 0; i < 8; i++) x.fillRect(X0 + 22, Y0 + 22 + i * 20, 46, 9);
    x.save(); x.translate(X0 + 105, my); x.rotate(Math.PI / 2);
    x.font = '700 46px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('09', 0, 0);
    x.restore();
  }

  function parkGround(x, AX, AY, AW, AH) {
    var L = parkBlocks();
    for (var pi = 0; pi < L.length; pi++) {
      {
        var X0 = L[pi].X0, Y0 = L[pi].Y0, Sz = L[pi].s;
        if (X0 > AX + AW + 20 || X0 + Sz < AX - 20 || Y0 > AY + AH + 20 || Y0 + Sz < AY - 20) continue;
        var mx = X0 + Sz / 2, my = Y0 + Sz / 2;
        x.lineCap = 'round'; x.lineJoin = 'round';
        for (var pass = 0; pass < 2; pass++) {
          x.strokeStyle = pass ? '#d8ccb0' : 'rgba(90,75,50,0.45)';
          x.lineWidth = pass ? 9 : 11.5;
          x.beginPath(); x.ellipse(mx, my, Sz * 0.33, Sz * 0.3, 0, 0, 6.283); x.stroke();
          x.beginPath();
          x.moveTo(X0 + 4, Y0 + 4); x.quadraticCurveTo(mx - 40, my + 30, mx, my);
          x.quadraticCurveTo(mx + 50, my - 20, X0 + Sz - 4, Y0 + Sz - 4);
          x.moveTo(X0 + Sz - 4, Y0 + 4); x.quadraticCurveTo(mx + 20, my - 50, mx, my);
          x.quadraticCurveTo(mx - 30, my + 40, X0 + 4, Y0 + Sz - 4);
          x.stroke();
        }
        x.fillStyle = '#d8ccb0'; x.beginPath(); x.arc(mx, my, 30, 0, 6.283); x.fill();
        if (L[pi].fountain) {
          x.fillStyle = '#cfc8b8'; x.beginPath(); x.arc(mx, my, 22, 0, 6.283); x.fill();
          var g = x.createRadialGradient(mx, my, 0, mx, my, 18);
          g.addColorStop(0, '#9be7ee'); g.addColorStop(1, '#2b9fc2');
          x.fillStyle = g; x.beginPath(); x.arc(mx, my, 18, 0, 6.283); x.fill();
          x.fillStyle = 'rgba(255,255,255,0.85)'; x.beginPath(); x.arc(mx, my, 4, 0, 6.283); x.fill();
        } else {
          x.strokeStyle = 'rgba(90,75,50,0.35)'; x.lineWidth = 1; x.beginPath(); x.arc(mx, my, 30, 0, 6.283); x.stroke();
        }
      }
    }
  }

  /* ---------------- night light map ---------------- */

  // Warm pools of light under every street lamp plus storefront spill, at k px
  // per world unit. The renderer adds it to anything near the ground at night.
  api.bakeLights = function (k) {
    var ww = World.getWorldW(), wh = World.getWorldH();
    var c = Gfx.canvas(ww * k, wh * k), x = c.getContext('2d');
    x.fillStyle = '#000'; x.fillRect(0, 0, c.width, c.height);
    x.setTransform(k, 0, 0, k, 0, 0);
    x.globalCompositeOperation = 'lighter';
    var i;
    for (i = 0; i < S.lamps.length; i++) {
      var L = S.lamps[i], R = 120;
      var g = x.createRadialGradient(L.hx, L.hy, 0, L.hx, L.hy, R);
      g.addColorStop(0, 'rgba(255,196,128,0.95)');
      g.addColorStop(0.35, 'rgba(255,170,100,0.45)');
      g.addColorStop(1, 'rgba(255,150,80,0)');
      x.fillStyle = g; x.fillRect(L.hx - R, L.hy - R, R * 2, R * 2);
    }
    // storefronts: glow spilling onto the sidewalk in front of shops and lobbies
    var lots = World.getLots();
    for (i = 0; i < lots.length; i++) {
      var lo = lots[i];
      if (lo.kind !== 'building' || lo.style === 'warehouse') continue;
      var col = lo.style === 'house' ? 'rgba(255,190,120,' : (lo.style === 'deco' ? 'rgba(255,170,190,' : 'rgba(200,220,255,');
      var a = lo.style === 'house' ? 0.18 : 0.32;
      var X0 = lo.x0 * TILE, Y0 = lo.y0 * TILE, X1 = lo.x1 * TILE, Y1 = lo.y1 * TILE, D = 40;
      var sides = [[X0, Y0, X1, Y0, 0, -1], [X0, Y1, X1, Y1, 0, 1], [X0, Y0, X0, Y1, -1, 0], [X1, Y0, X1, Y1, 1, 0]];
      for (var s = 0; s < 4; s++) {
        var sd = sides[s];
        var mtx = Math.floor((sd[0] + sd[2]) / 2 / TILE + sd[4] * 0.6), mty = Math.floor((sd[1] + sd[3]) / 2 / TILE + sd[5] * 0.6);
        var nt = World.tileAt(mtx, mty);
        if (nt !== T.SIDEWALK) continue;
        var gx0 = sd[0], gy0 = sd[1], gx1 = sd[0] + sd[4] * D, gy1 = sd[1] + sd[5] * D;
        var lg = x.createLinearGradient(gx0, gy0, gx1, gy1);
        lg.addColorStop(0, col + a + ')'); lg.addColorStop(1, col + '0)');
        x.fillStyle = lg;
        x.fillRect(Math.min(sd[0], sd[2] + sd[4] * D), Math.min(sd[1], sd[3] + sd[5] * D),
                   Math.abs(sd[2] - sd[0]) + Math.abs(sd[4]) * D, Math.abs(sd[3] - sd[1]) + Math.abs(sd[5]) * D);
      }
    }
    x.globalCompositeOperation = 'source-over';
    return c;
  };

  /* ---------------- init ---------------- */

  api.init = function () {
    T = World.T;
    buildScenery();
  };

  return api;
})();
