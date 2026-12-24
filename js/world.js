'use strict';
/* NEON COAST CITY - the map: a compressed island of Bali. Global World. Node-exportable.
   The coastline and the towns come from real longitude / latitude, squeezed
   onto 224x196 tiles with the busy south enlarged. Roads follow a 14-tile grid
   clipped to the land; the countryside is rice fields, volcanoes are solid.
   Relies on globals CFG and U (browser) which the test harness sets before require. */
var World = (function () {
  // Tile types
  var T = { GRASS: 0, ROAD: 1, SIDEWALK: 2, BUILDING: 3, WATER: 4, SAND: 5, PARK: 6, BRIDGE: 7, TREE: 8, MOUNT: 9, PADDY: 10 };
  var SOLID = [false, false, false, true, true, false, false, false, true, true, false]; // index = tile type
  var ROAD_PERIOD = 14;   // a road corridor every 14 tiles
  var ROAD_W = 2;         // road corridors are 2 tiles wide
  var BEACH = 100;        // land closer than this to the sea (world units) is beach
  var BRIDGE = { kx: 9, ky0: 9, ky1: 12 };   // toll road over Benoa bay (grid column, rows)

  var api = {};
  api.T = T;

  var tiles = null, height = null, solid = null;
  var W = 0, H = 0;
  var nodes = [], adj = [];
  var rng = null;
  var spawn = { x: 0, y: 0 }, hospital = { x: 0, y: 0 }, police = { x: 0, y: 0 };

  function idx(x, y) { return y * W + x; }
  function inBounds(x, y) { return x >= 0 && y >= 0 && x < W && y < H; }

  api.tileAt = function (x, y) { return inBounds(x, y) ? tiles[idx(x, y)] : T.WATER; };
  api.isSolidTile = function (x, y) { return inBounds(x, y) ? SOLID[tiles[idx(x, y)]] : true; };
  api.isSolidPx = function (px, py) {
    var tx = Math.floor(px / CFG.TILE), ty = Math.floor(py / CFG.TILE);
    if (api.isSolidTile(tx, ty)) return true;
    var L = api.wallsAt(tx, ty);
    for (var i = 0; i < L.length; i++) if (px >= L[i].x0 && px <= L[i].x1 && py >= L[i].y0 && py <= L[i].y1) return true;
    return false;
  };
  api.tileAtPx = function (px, py) { return api.tileAt(Math.floor(px / CFG.TILE), Math.floor(py / CFG.TILE)); };
  api.getWorldW = function () { return W * CFG.TILE; };
  api.getWorldH = function () { return H * CFG.TILE; };

  function nodePx(kx, ky) {
    return { x: (kx * ROAD_PERIOD + 1) * CFG.TILE, y: (ky * ROAD_PERIOD + 1) * CFG.TILE };
  }

  /* ---------------- geography ---------------- */

  // Piecewise linear longitude / latitude -> tiles.
  var LON = [[114.43, 8], [114.9, 52], [115.07, 78], [115.28, 150], [115.71, 214]];
  var LAT = [[-8.06, 8], [-8.45, 62], [-8.6, 92], [-8.7, 122], [-8.85, 186]];
  function warp(K, v) {
    var up = K[1][0] > K[0][0], i = 0;
    while (i < K.length - 2 && (up ? v > K[i + 1][0] : v < K[i + 1][0])) i++;
    return K[i][1] + (v - K[i][0]) / (K[i + 1][0] - K[i][0]) * (K[i + 1][1] - K[i][1]);
  }
  function ll(lon, lat) { return [warp(LON, lon), warp(LAT, lat)]; }

  // Coastline, clockwise from the north-west tip. The far south is in tiles so
  // that the Kuta isthmus and Benoa bay line up with the road grid.
  var COAST = [
    ll(114.44, -8.09), ll(114.52, -8.07), ll(114.65, -8.11), ll(114.8, -8.14), ll(114.93, -8.14), ll(115.02, -8.11),
    ll(115.09, -8.06), ll(115.21, -8.055), ll(115.34, -8.06), ll(115.45, -8.09), ll(115.55, -8.18), ll(115.63, -8.27),
    ll(115.71, -8.39), ll(115.68, -8.46), ll(115.62, -8.53), ll(115.57, -8.545), ll(115.51, -8.555), ll(115.45, -8.58),
    ll(115.4, -8.595), ll(115.35, -8.61), ll(115.29, -8.64),
    [149, 119], [148, 128], [143, 133], [134, 134], [122, 134], [120, 138], [119.5, 150], [121, 158], [133, 160],
    [134, 146], [138, 140], [146, 142], [149, 156], [151, 170], [149, 183], [141, 191], [118, 193], [98, 191],
    [84, 188], [78, 177], [86, 165], [97, 161], [102, 156], [101, 144], [101, 126], [100, 116],
    [96, 109], [84, 98], [76, 90], ll(114.99, -8.55), ll(114.9, -8.49), ll(114.8, -8.44), ll(114.62, -8.42),
    ll(114.5, -8.35), ll(114.45, -8.24), ll(114.43, -8.16)
  ];
  var ISLES = [[189, 137, 17, 12], [171, 128, 6, 6]];             // Nusa Penida, Lembongan: x, y, rx, ry
  var LAKES = [[176, 31, 3.5, 6], [113, 36.5, 8, 3.8]];           // Batur, Bratan
  // x, y, radius (tiles), height (units), terraced lower slopes. They sit between
  // the road corridors, so the network runs all the way round them.
  var MOUNTS = [
    { x: 183, y: 57, r: 12, h: 600, cone: true, terrace: true },  // Agung
    { x: 164, y: 31, r: 7, h: 330, cone: true },                  // Batur
    { x: 85, y: 43.5, r: 11.4, h: 480, terrace: true },           // Batukaru
    { x: 140, y: 29.5, r: 10.5, h: 380 },                         // the Kintamani ridge
    { x: 147.5, y: 63.5, r: 5.4, h: 85, terrace: true },          // Tegallalang terraces
    { x: 22, y: 35.4, r: 5.1, h: 190 }, { x: 31, y: 35.4, r: 5.1, h: 230 }, { x: 40, y: 35.4, r: 5.1, h: 260 },
    { x: 49, y: 35.4, r: 5.1, h: 280 }, { x: 58, y: 35.4, r: 5.1, h: 240 }, { x: 65, y: 35.4, r: 4, h: 170 },
    { x: 189, y: 137, r: 14, h: 150, isle: true }, { x: 171, y: 128, r: 3.4, h: 30, isle: true }
  ];
  var PLACES = [
    ['DENPASAR', 127, 106, 9, 'downtown'], ['DENPASAR', 128, 106, 17, 'midtown'],
    ['KUTA', 112, 129, 12, 'beach'], ['SEMINYAK', 109, 115, 9, 'beach'], ['CANGGU', 99, 104, 9, 'residential'],
    ['SANUR', 142, 121, 9, 'beach'], ['BENOA HARBOUR', 126, 131, 6, 'industrial'], ['JIMBARAN', 112, 159, 10, 'residential'],
    ['ULUWATU', 90, 177, 11, 'residential'], ['UNGASAN', 114, 178, 11, 'residential'], ['NUSA DUA', 141, 168, 14, 'beach'],
    ['UBUD', 144, 74, 11, 'desa'], ['GIANYAR', 158, 82, 8, 'desa'], ['KLUNGKUNG', 169, 77, 6, 'desa'],
    ['CANDIDASA', 192, 72, 7, 'desa'], ['AMLAPURA', 199, 62, 6, 'desa'], ['AMED', 199, 43, 8, 'desa'],
    ['SINGARAJA', 85, 18, 10, 'midtown'], ['LOVINA', 69, 25, 8, 'beach'], ['PEMUTERAN', 29, 21, 6, 'desa'],
    ['GILIMANUK', 13, 26, 8, 'desa'], ['NEGARA', 27, 50, 8, 'desa'], ['MEDEWI', 43, 55, 6, 'desa'],
    ['TABANAN', 97, 80, 9, 'desa'], ['TANAH LOT', 87, 94, 7, 'desa'], ['BEDUGUL', 113, 47, 9, 'desa'],
    ['KINTAMANI', 160, 48, 8, 'desa'], ['BESAKIH', 170, 62, 7, 'desa']
  ];

  var sdf = null;         // signed distance to the shore at tile corners, + inland

  function hash(x, y) {
    var h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  function vnoise(x, y) {
    var x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    return (hash(x0, y0) * (1 - fx) + hash(x0 + 1, y0) * fx) * (1 - fy) + (hash(x0, y0 + 1) * (1 - fx) + hash(x0 + 1, y0 + 1) * fx) * fy;
  }

  function coastDist(x, y) {        // tiles, + inside
    var inside = false, best = 1e9, n = COAST.length;
    for (var i = 0, j = n - 1; i < n; j = i++) {
      var a = COAST[i], b = COAST[j];
      if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
      var dx = b[0] - a[0], dy = b[1] - a[1];
      var t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy)));
      var ex = a[0] + dx * t - x, ey = a[1] + dy * t - y, d = ex * ex + ey * ey;
      if (d < best) best = d;
    }
    return (inside ? 1 : -1) * Math.sqrt(best);
  }
  function ellipse(e, x, y) { return (1 - Math.hypot((x - e[0]) / e[2], (y - e[1]) / e[3])) * Math.min(e[2], e[3]); }

  function buildShore() {
    sdf = new Float32Array((W + 1) * (H + 1));
    for (var y = 0; y <= H; y++) {
      for (var x = 0; x <= W; x++) {
        var k = y > 112 ? 0.5 : 1.5;                 // small bays and capes, calmer in the built-up south
        var qx = x + (vnoise(x * 0.16, y * 0.16) - 0.5) * 2 * k, qy = y + (vnoise(x * 0.16 + 40, y * 0.16) - 0.5) * 2 * k;
        var d = coastDist(qx, qy), i;
        for (i = 0; i < LAKES.length; i++) { var lk = -ellipse(LAKES[i], qx, qy); d = Math.min(d, lk > 0 ? lk * 2.4 : lk); }   // steep lake shores
        for (i = 0; i < ISLES.length; i++) d = Math.max(d, ellipse(ISLES[i], qx, qy));
        sdf[y * (W + 1) + x] = d * CFG.TILE;
      }
    }
  }
  function cornerD(cx, cy) { return sdf[cy * (W + 1) + cx]; }
  api.getShore = function () { return sdf; };
  // Signed distance to the shore in world units (+ on land), bilinear.
  api.shoreDist = function (px, py) {
    var x = Math.max(0, Math.min(W - 0.001, px / CFG.TILE)), y = Math.max(0, Math.min(H - 0.001, py / CFG.TILE));
    var x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
    return (cornerD(x0, y0) * (1 - fx) + cornerD(x0 + 1, y0) * fx) * (1 - fy) + (cornerD(x0, y0 + 1) * (1 - fx) + cornerD(x0 + 1, y0 + 1) * fx) * fy;
  };

  // Height of the volcanoes above the plain at a world point (0 on the flat).
  api.mountainAt = function (px, py) {
    var x = px / CFG.TILE, y = py / CFG.TILE, best = 0;
    for (var i = 0; i < MOUNTS.length; i++) {
      var m = MOUNTS[i], dx = x - m.x, dy = y - m.y;
      if (m.isle) dy *= 14 / 9;
      var d = Math.hypot(dx, dy);
      if (d > m.r) continue;
      var a = Math.atan2(dy, dx);
      // gullies running down the flanks, fading at the foot and the summit
      var e = 1 - d / m.r, ridge = (vnoise(a * 5 + 20, m.x) - 0.5) * 0.5 + (vnoise(a * 13 + 60, d * 0.35 + m.y) - 0.5) * 0.3;
      var h = m.h * (m.cone ? Math.pow(e, 1.45) : (m.isle ? Math.min(1, e * 2) : e * e * (3 - 2 * e))) * (1 + ridge * Math.min(1, e * 3) * (1 - e));
      if (m.cone && e > 0.93) h -= (e - 0.93) * m.h * 1.6;         // crater
      if (m.terrace) {
        var lim = Math.min(100, m.h);
        if (h < lim) { var st = h / 13, f = st - Math.floor(st); h = (Math.floor(st) + (f > 0.72 ? (f - 0.72) / 0.28 : 0)) * 13; }
      }
      if (h > best) best = h;
    }
    return best;
  };
  function inMount(x, y) {
    for (var i = 0; i < MOUNTS.length; i++) {
      var m = MOUNTS[i], dy = y - m.y;
      if (m.isle) dy *= 14 / 9;
      if (Math.hypot(x - m.x, dy) < m.r) return m;
    }
    return null;
  }

  /* ---------------- generation ---------------- */

  var bridges = [], parks = [], landmarks = [], runway = null;

  function minShore(x, y) { return Math.min(cornerD(x, y), cornerD(x + 1, y), cornerD(x, y + 1), cornerD(x + 1, y + 1)); }

  api.generate = function (seed) {
    W = CFG.WORLD_W; H = CFG.WORLD_H;
    tiles = new Uint8Array(W * H);
    height = new Uint8Array(W * H);
    solid = new Uint8Array(W * H);
    rng = U.makeRNG(seed >>> 0);
    bridges = []; parks = []; landmarks = []; runway = null;
    buildShore();

    // Pass 1: sea, beaches, mountains, plain
    var x, y, i, t;
    for (y = 0; y < H; y++) {
      for (x = 0; x < W; x++) {
        var d = minShore(x, y), mt = inMount(x + 0.5, y + 0.5);
        if (d < BEACH) {
          t = (cornerD(x, y) + cornerD(x + 1, y) + cornerD(x, y + 1) + cornerD(x + 1, y + 1)) / 4 < 0 ? T.WATER : T.SAND;
        } else t = mt ? T.MOUNT : T.GRASS;
        tiles[idx(x, y)] = t;
      }
    }

    buildRoads();        // pass 2: road graph, asphalt, sidewalks, toll bridge
    buildAirport();
    buildLots();         // pass 3: towns, villages, temples, rice fields

    for (i = 0; i < W * H; i++) solid[i] = SOLID[tiles[i]] ? 1 : 0;
    buildWalls();
    placePoints();
  };

  // The grid corridors that fit on dry flat land; towns keep every street, the
  // countryside a sparse connected network.
  function buildRoads() {
    nodes = []; adj = [];
    var P = ROAD_PERIOD, gx = Math.floor((W - 4) / P), gy = Math.floor((H - 4) / P), kx, ky, i;
    function free(x0, y0, x1, y1) {
      for (var y = y0; y < y1; y++) for (var x = x0; x < x1; x++) if (!inBounds(x, y) || tiles[idx(x, y)] !== T.GRASS) return false;
      return true;
    }
    var edges = [];
    function town(x, y) { var p = placeAt(x, y); return p && p[4] !== 'desa'; }
    for (ky = 1; ky <= gy; ky++) for (kx = 1; kx <= gx; kx++) {
      var x0 = kx * P, y0 = ky * P;
      if (!free(x0 - 1, y0 - 1, x0 + 3, y0 + 3)) continue;
      if (free(x0 - 1, y0 - 1, x0 + P + 3, y0 + 3)) edges.push({ a: kx + ',' + ky, b: (kx + 1) + ',' + ky, u: town(x0 + 8, y0), r: rng() });
      if (free(x0 - 1, y0 - 1, x0 + 3, y0 + P + 3)) edges.push({ a: kx + ',' + ky, b: kx + ',' + (ky + 1), u: town(x0, y0 + 8), r: rng() });
    }
    edges.push({ a: BRIDGE.kx + ',' + BRIDGE.ky0, b: BRIDGE.kx + ',' + BRIDGE.ky1, u: true, r: 0, bridge: true });
    // Kruskal: town streets first, then a random spanning tree, plus some extra loops
    var root = {};
    function find(a) { while (root[a] !== undefined && root[a] !== a) a = root[a]; return a; }
    edges.sort(function (p, q) { return (q.u ? 1 : 0) - (p.u ? 1 : 0) || p.r - q.r; });
    var kept = [];
    for (i = 0; i < edges.length; i++) {
      var e = edges[i], ra = find(e.a), rb = find(e.b);
      if (ra !== rb) { root[ra] = rb; kept.push(e); } else if (e.u || e.r > 0.3) kept.push(e);
    }
    // only the main network (drop isolated scraps); traffic turns round at road ends
    var size = {}, main = null;
    kept.forEach(function (e) { var r = find(e.a); size[r] = (size[r] || 0) + 1; if (main === null || size[r] > size[main]) main = r; });
    kept = kept.filter(function (e) { return find(e.a) === main; });
    var idAt = {};
    function node(k) {
      if (idAt[k] !== undefined) return idAt[k];
      var q = k.split(','), p = nodePx(+q[0], +q[1]);
      nodes.push({ x: p.x, y: p.y, kx: +q[0], ky: +q[1] }); adj.push([]);
      return (idAt[k] = nodes.length - 1);
    }
    kept.forEach(function (e) {
      var a = node(e.a), b = node(e.b), A = nodes[a], Bn = nodes[b];
      adj[a].push(b); adj[b].push(a);
      for (var y = A.ky * P; y < Bn.ky * P + 2; y++) for (var x = A.kx * P; x < Bn.kx * P + 2; x++) {
        var wet = tiles[idx(x, y)] === T.WATER || tiles[idx(x, y)] === T.SAND;
        tiles[idx(x, y)] = e.bridge && wet ? T.BRIDGE : T.ROAD;
      }
      if (e.bridge) {
        var s0 = -1, s1 = 0;
        for (y = A.ky * P; y < Bn.ky * P + 2; y++) if (tiles[idx(A.kx * P, y)] === T.BRIDGE || tiles[idx(A.kx * P + 1, y)] === T.BRIDGE) { if (s0 < 0) s0 = y; s1 = y + 1; }
        for (y = s0; y < s1; y++) tiles[idx(A.kx * P, y)] = tiles[idx(A.kx * P + 1, y)] = T.BRIDGE;
        bridges.push({ x: A.kx * P, y0: s0, y1: s1 });
      }
    });
    for (var ty = 1; ty < H - 1; ty++) for (var tx = 1; tx < W - 1; tx++) {
      if (tiles[idx(tx, ty)] !== T.GRASS) continue;
      for (i = 0; i < 9; i++) if (tiles[idx(tx + i % 3 - 1, ty + Math.floor(i / 3) - 1)] === T.ROAD) { tiles[idx(tx, ty)] = T.SIDEWALK; break; }
    }
  }

  // Ngurah Rai: the runway reaches out into the sea west of the isthmus.
  function buildAirport() {
    var lot = { id: 0, x0: 84, y0: 144, x1: 111, y1: 150, district: 'industrial', kind: 'runway', floors: 0, style: 'concrete', color: '#ffffff', seed: 1 };
    lots = [lot]; lotMap = new Int16Array(W * H).fill(-1);
    for (var y = lot.y0; y < lot.y1; y++) for (var x = lot.x0; x < lot.x1; x++) {
      var i = idx(x, y);
      if (tiles[i] === T.SIDEWALK || tiles[i] === T.ROAD) continue;
      tiles[i] = T.GRASS; lotMap[i] = 0;
    }
    runway = lot;
  }

  /* ---------------- lots + districts ---------------- */

  var lots = [], lotMap = null;

  // Best matching town at a tile (null in open country).
  function placeAt(x, y) {
    var best = null, bs = 1;
    for (var i = 0; i < PLACES.length; i++) {
      var p = PLACES[i], s = Math.hypot(x - p[1], y - p[2]) / p[3];
      if (s < bs) { bs = s; best = p; }
    }
    return best;
  }
  api.place = function (name) {     // town centre in world units
    for (var i = 0; i < PLACES.length; i++) if (PLACES[i][0] === name) return { x: PLACES[i][1] * CFG.TILE, y: PLACES[i][2] * CFG.TILE };
    return null;
  };
  api.districtAt = function (tx, ty) { var p = placeAt(tx, ty); return p ? p[4] : 'sawah'; };

  var DPARAMS = {
    downtown:    { max: 8, min: 4, keep: 0.35, alley: 0.30, open: 0.15, f0: 2, f1: 5 },
    midtown:     { max: 6, min: 3, keep: 0.30, alley: 0.35, open: 0.18, f0: 2, f1: 4 },
    beach:       { max: 6, min: 3, keep: 0.35, alley: 0.30, open: 0.34, f0: 2, f1: 4 },
    residential: { max: 5, min: 3, keep: 0.40, alley: 0.45, open: 0.42, f0: 1, f1: 2 },
    desa:        { max: 5, min: 3, keep: 0.40, alley: 0.35, open: 0.42, f0: 1, f1: 1 },
    industrial:  { max: 8, min: 4, keep: 0.45, alley: 0.30, open: 0.32, f0: 2, f1: 3 }
  };

  var PASTEL = ['#f7c6d0', '#bfe8dc', '#fbe2c4', '#cdd7f6', '#ffffff', '#f6cfb3',
                '#dccbf2', '#c4e9f4', '#f8f0da', '#ffd9e6', '#d3f0c8'];
  var BALI = ['#f3e6cf', '#e9d3b0', '#fff8ea', '#e3b48c', '#d99a72', '#efe0c0', '#cf8a63'];   // cream, sand and brick
  var GLASS = ['#a9c9e3', '#9fd6cf', '#b8c2cc', '#8fb5d9', '#c3d7e8'];
  var GOLD = ['#d9c08a', '#cbb382', '#e2cfa0'];
  var CONCRETE = ['#e4e0d8', '#d4cfc6', '#ece8df', '#cfd3d6'];
  var NEON = ['#ff3fa4', '#29e6ff', '#b35cff', '#46ff8a', '#ffb238', '#ff5a5a'];
  var HOTEL = ['MELATI', 'KAMBOJA', 'SEGARA', 'SURYA', 'CANDRA', 'JEPUN', 'OMBAK',
               'TIRTA', 'PADI', 'RATNA', 'SANTI', 'DEWATA', 'TERATAI', 'KELAPA'];

  // Which side of a lot faces a street: 0 south, 1 east, 2 north, 3 west.
  api.frontSide = function (lot) {
    var mx = Math.floor((lot.x0 + lot.x1) / 2), my = Math.floor((lot.y0 + lot.y1) / 2);
    var cand = [[mx, lot.y1, 0], [lot.x1, my, 1], [mx, lot.y0 - 1, 2], [lot.x0 - 1, my, 3]];
    for (var i = 0; i < cand.length; i++) {
      var t = api.tileAt(cand[i][0], cand[i][1]);
      if (t === T.SIDEWALK || t === T.ROAD || t === T.SAND) return cand[i][2];
    }
    return 0;
  };

  // Thin walls (temple courtyards): solid rectangles smaller than a tile, listed per tile.
  var walls = {}, NONE = [];
  api.TEMPLE = { inset: 6, gate: 37, half: 15 };      // wall inset, gate half width, half opening
  api.wallsAt = function (tx, ty) { return walls[ty * W + tx] || NONE; };
  function buildWalls() {
    walls = {};
    var TL = CFG.TILE, D = api.TEMPLE;
    function add(x0, y0, x1, y1) {
      for (var ty = Math.floor(y0 / TL); ty * TL < y1; ty++) for (var tx = Math.floor(x0 / TL); tx * TL < x1; tx++) {
        var k = ty * W + tx;
        (walls[k] = walls[k] || []).push({ x0: Math.max(x0, tx * TL), y0: Math.max(y0, ty * TL), x1: Math.min(x1, tx * TL + TL), y1: Math.min(y1, ty * TL + TL) });
      }
    }
    lots.forEach(function (lot) {
      if (lot.kind !== 'temple') return;
      var X0 = lot.x0 * TL + D.inset, Y0 = lot.y0 * TL + D.inset, X1 = lot.x1 * TL - D.inset, Y1 = lot.y1 * TL - D.inset;
      var f = api.frontSide(lot), S = [[X0, Y1, X1, Y1], [X1, Y0, X1, Y1], [X0, Y0, X1, Y0], [X0, Y0, X0, Y1]];
      for (var i = 0; i < 4; i++) {
        var s = S[i], hz = s[1] === s[3], cx = (X0 + X1) / 2, cy = (Y0 + Y1) / 2;
        if (i !== f) add(s[0] - 3, s[1] - 3, s[2] + 3, s[3] + 3);
        else if (hz) { add(s[0] - 3, s[1] - 4, cx - D.half, s[1] + 4); add(cx + D.half, s[1] - 4, s[2] + 3, s[1] + 4); }
        else { add(s[0] - 4, s[1] - 3, s[0] + 4, cy - D.half); add(s[0] - 4, cy + D.half, s[0] + 4, s[3] + 3); }
      }
    });
  }

  function pick(arr) { return arr[Math.floor(rng() * arr.length)]; }

  function makeLot(x0, y0, x1, y1, district) {
    var P = DPARAMS[district];
    var w = x1 - x0, h = y1 - y0;
    var lot = { id: lots.length, x0: x0, y0: y0, x1: x1, y1: y1, district: district,
                kind: 'building', floors: 1, style: 'deco', color: '#ffffff',
                neon: null, roof: 'flat', sign: null, seed: Math.floor(rng() * 1e9) };
    if (w >= 4 && h >= 4 && district !== 'industrial' && rng() < (district === 'desa' ? 0.2 : 0.07)) {
      lot.kind = 'temple';
    } else if (rng() < P.open || (district === 'downtown' && w * h <= 16 && rng() < 0.5)) {
      // open lot
      if (district === 'industrial' || district === 'midtown') lot.kind = rng() < 0.7 ? 'parking' : 'plaza';
      else if (district === 'downtown') lot.kind = 'plaza';
      else if (district === 'beach') lot.kind = rng() < 0.6 ? 'pool' : 'plaza';
      else lot.kind = rng() < 0.5 ? 'pool' : 'lawn';
    } else {
      var f = P.f0 + Math.floor(rng() * (P.f1 - P.f0 + 1));
      // bigger footprints downtown carry taller towers
      if (district === 'downtown') f = Math.round(f * (0.75 + Math.min(1, (w * h) / 60) * 0.45));
      lot.floors = Math.max(1, Math.min(36, f));
      var r = rng();
      if (district === 'downtown') {
        lot.style = r < 0.25 ? 'glass' : (r < 0.55 ? 'deco' : 'concrete');
      } else if (district === 'midtown') {
        lot.style = r < 0.4 ? 'deco' : (r < 0.7 ? 'concrete' : 'house');
      } else if (district === 'beach') {
        lot.style = r < 0.65 ? 'deco' : 'house';
      } else if (district === 'industrial') {
        lot.style = 'warehouse';
      } else {
        lot.style = 'house';
      }
      if (lot.style === 'glass') lot.color = pick(GLASS);
      else if (lot.style === 'glassGold') lot.color = pick(GOLD);
      else if (lot.style === 'concrete' || lot.style === 'warehouse') lot.color = pick(CONCRETE);
      else if (lot.style === 'house' || district === 'desa') lot.color = pick(BALI);
      else lot.color = pick(PASTEL);

      if (lot.style === 'deco' && rng() < 0.7) lot.neon = pick(NEON);
      else if (lot.style !== 'house' && lot.style !== 'warehouse' && rng() < 0.2) lot.neon = pick(NEON);

      if (lot.style === 'house') lot.roof = rng() < 0.93 ? 'hipTile' : 'hipShingle';
      else if (lot.style === 'warehouse') lot.roof = 'metal';
      else if (lot.style !== 'glass' && rng() < 0.5) lot.roof = 'hipTile';       // Balinese tiled roofs
      else if (lot.floors >= 22 && w >= 4 && h >= 4 && rng() < 0.45) lot.roof = 'helipad';
      else if ((district === 'beach' || lot.style === 'deco') && w >= 4 && h >= 4 && rng() < 0.45) lot.roof = 'pool';
      else if (rng() < 0.18) lot.roof = 'garden';
      else lot.roof = 'hvac';

      if (lot.style === 'deco' && (district === 'beach' || rng() < 0.3)) lot.sign = pick(HOTEL);
    }
    lots.push(lot);
    var solidLot = lot.kind === 'building';
    if (lot.kind === 'temple') {    // the pagoda in the middle is solid, the courtyard is open
      var mx = (x0 + x1) >> 1, my = (y0 + y1) >> 1;
      tiles[idx(mx, my)] = T.BUILDING; height[idx(mx, my)] = 2;
    }
    for (var yy = y0; yy < y1; yy++) {
      for (var xx = x0; xx < x1; xx++) {
        var i = idx(xx, yy);
        lotMap[i] = lot.id;
        if (solidLot) { tiles[i] = T.BUILDING; height[i] = lot.floors; }
      }
    }
  }

  function splitLot(x0, y0, x1, y1, district) {
    var P = DPARAMS[district];
    var w = x1 - x0, h = y1 - y0;
    var mustSplit = w > P.max || h > P.max;
    var canSplitX = w >= P.min * 2, canSplitY = h >= P.min * 2;
    if (!mustSplit && (!(canSplitX || canSplitY) || rng() < P.keep)) {
      makeLot(x0, y0, x1, y1, district);
      return;
    }
    var alongX = canSplitX && (!canSplitY || w > h || (w === h && rng() < 0.5));
    if (!alongX && !canSplitY) { makeLot(x0, y0, x1, y1, district); return; }
    var size = alongX ? w : h;
    var gap = (size >= P.min * 2 + 1 && rng() < P.alley) ? 1 : 0;
    var cut = P.min + Math.floor(rng() * (size - gap - P.min * 2 + 1));
    if (alongX) {
      splitLot(x0, y0, x0 + cut, y1, district);
      splitLot(x0 + cut + gap, y0, x1, y1, district);
    } else {
      splitLot(x0, y0, x1, y0 + cut, district);
      splitLot(x0, y0 + cut + gap, x1, y1, district);
    }
  }

  function buildLots() {
    var P = ROAD_PERIOD;
    function allGrass(x0, y0, x1, y1) {
      for (var y = y0; y < y1; y++) for (var x = x0; x < x1; x++) if (!inBounds(x, y) || tiles[idx(x, y)] !== T.GRASS || lotMap[idx(x, y)] >= 0) return false;
      return true;
    }
    function nearRoad(x0, y0, x1, y1) {
      for (var y = y0 - 1; y <= y1; y++) for (var x = x0 - 1; x <= x1; x++) if (inBounds(x, y) && tiles[idx(x, y)] === T.SIDEWALK) return true;
      return false;
    }
    var parkDone = false;
    for (var by = 0; by < Math.ceil(H / P); by++) {
      for (var bx = 0; bx < Math.ceil(W / P); bx++) {
        var x0 = bx * P + ROAD_W + 1, y0 = by * P + ROAD_W + 1, x1 = x0 + 11 - 0, y1 = y0 + 11;
        x1 = Math.min(W, (bx + 1) * P - 1); y1 = Math.min(H, (by + 1) * P - 1);
        var pl = placeAt((x0 + x1) / 2, (y0 + y1) / 2), kind = pl ? pl[4] : null;
        if (!kind) {                                        // countryside: the odd hamlet by the road
          if (rng() < 0.4) {
            var hx = rng() < 0.5 ? x0 : x1 - 5, hy = rng() < 0.5 ? y0 : y1 - 5;
            if (allGrass(hx, hy, hx + 5, hy + 5) && nearRoad(hx, hy, hx + 5, hy + 5)) splitLot(hx, hy, hx + 5, hy + 5, 'desa');
          }
          continue;
        }
        if (allGrass(x0, y0, x1, y1)) {
          if (!parkDone && kind === 'midtown' && pl[0] === 'DENPASAR') {        // the town square
            parkDone = true; parks.push({ bx: bx, by: by });
            for (var yy = y0 - 1; yy <= y1; yy++) for (var xx = x0 - 1; xx <= x1; xx++) {
              if (tiles[idx(xx, yy)] === T.GRASS) tiles[idx(xx, yy)] = xx > x0 && yy > y0 && rng() < 0.12 ? T.TREE : T.PARK;
            }
            continue;
          }
          if (kind === 'desa') {                            // villages keep a field in each block
            splitLot(x0, y0, x1, y0 + 5, kind); splitLot(x0, y1 - 5, x0 + 6, y1, kind);
          } else splitLot(x0, y0, x1, y1, kind);
          continue;
        }
        // blocks cut by the coast or a hillside: fill the quarters that fit
        var hw = Math.floor((x1 - x0) / 2), hh = Math.floor((y1 - y0) / 2);
        for (var q = 0; q < 4; q++) {
          var qx = q & 1 ? x1 - hw : x0, qy = q & 2 ? y1 - hh : y0;
          if (hw > 2 && hh > 2 && allGrass(qx, qy, qx + hw, qy + hh) && nearRoad(qx, qy, qx + hw, qy + hh)) splitLot(qx, qy, qx + hw, qy + hh, kind);
        }
      }
    }
    // what is left: rice fields in the lowlands, scrub and trees elsewhere (alleys stay in the towns)
    for (var y = 0; y < H; y++) for (var x = 0; x < W; x++) {
      var i = idx(x, y);
      if (tiles[i] !== T.GRASS || lotMap[i] >= 0) continue;
      var k = api.districtAt(x, y), wild = k === 'sawah' || k === 'desa';
      if (!wild && minShore(x, y) > 250) continue;
      var dry = y > 150 || x < 22 || minShore(x, y) < 150 || vnoise(x * 0.09, y * 0.09) > 0.66;
      if (wild && !dry) tiles[i] = T.PADDY;
      else tiles[i] = hash(x, y + 900) < (y < 60 ? 0.14 : 0.07) ? T.TREE : T.PARK;
    }
    landmarks = [
      { name: 'TANAH LOT', x: 81.5 * 32, y: 101 * 32, tiers: 5, r: 62, h: 26 },
      { name: 'ULUWATU', x: 75.5 * 32, y: 177 * 32, tiers: 3, r: 56, h: 60 },
      { name: 'ULUN DANU', x: 112 * 32, y: 37 * 32, tiers: 11, r: 30, h: 1.5 }
    ];
  }

  // Human-readable area name for a world pixel position (HUD + title).
  api.getDistrictName = function (px, py) {
    var x = px / CFG.TILE, y = py / CFG.TILE, i;
    for (i = 0; i < LAKES.length; i++) if (ellipse(LAKES[i], x, y) > -1.5) return i ? 'LAKE BRATAN' : 'LAKE BATUR';
    if (api.tileAt(Math.floor(x), Math.floor(y)) === T.BRIDGE) return 'BENOA TOLL ROAD';
    if (runway && x >= runway.x0 && x < runway.x1 && y >= runway.y0 && y < runway.y1) return 'NGURAH RAI AIRPORT';
    if (sdf && api.shoreDist(px, py) < 0) {
      if (x > 119 && x < 137 && y > 132 && y < 162) return 'BENOA BAY';
      return x > 150 && y > 60 ? 'BADUNG STRAIT' : (y < 40 ? 'BALI SEA' : 'INDIAN OCEAN');
    }
    var p = placeAt(x, y);
    if (p) return p[0];
    if (x > 172) return 'KARANGASEM';
    if (y < 30) return 'BULELENG';
    if (x < 62) return 'JEMBRANA';
    if (x < 108 && y < 100) return 'TABANAN REGENCY';
    if (x > 150) return y < 60 ? 'BANGLI' : 'GIANYAR REGENCY';
    return y < 60 ? 'BANGLI' : 'BADUNG';
  };

  api.getLots = function () { return lots; };
  api.getLotMap = function () { return lotMap; };
  api.lotAt = function (tx, ty) {
    if (!inBounds(tx, ty)) return null;
    var id = lotMap[idx(tx, ty)];
    return id >= 0 ? lots[id] : null;
  };
  api.ROAD_PERIOD = ROAD_PERIOD;
  api.ROAD_W = ROAD_W;
  api.BEACH = BEACH;
  api.getBridges = function () { return bridges; };
  api.getParks = function () { return parks; };
  api.getLandmarks = function () { return landmarks; };
  api.getRunway = function () { return runway; };
  api.getMounts = function () { return MOUNTS; };

  function placePoints() {
    function near(tx, ty) {
      var best = nodes[0], bd = Infinity;
      for (var i = 0; i < nodes.length; i++) {
        var d = U.dist2(nodes[i].x, nodes[i].y, tx * CFG.TILE, ty * CFG.TILE);
        if (d < bd) { bd = d; best = nodes[i]; }
      }
      return best;
    }
    var c = near(112, 127); spawn.x = c.x; spawn.y = c.y;                 // Kuta
    var h = near(127, 99); hospital.x = h.x; hospital.y = h.y;            // Denpasar
    var p = near(127, 113); police.x = p.x; police.y = p.y;
  }

  api.getSpawn = function () { return spawn; };
  api.getHospital = function () { return hospital; };
  api.getPoliceStation = function () { return police; };
  api.getNodes = function () { return nodes; };
  api.getAdj = function () { return adj; };
  api.getRNG = function () { return rng; };

  // Random walkable road/bridge/sidewalk tile centre (for spawns + missions).
  api.randomRoadPoint = function (rand) {
    var r = rand || rng;
    for (var tries = 0; tries < 400; tries++) {
      var x = Math.floor(r() * W), y = Math.floor(r() * H);
      if (!inBounds(x, y)) continue;
      var t = tiles[idx(x, y)];
      if (t === T.ROAD || t === T.BRIDGE || t === T.SIDEWALK) {
        return { x: (x + 0.5) * CFG.TILE, y: (y + 0.5) * CFG.TILE };
      }
    }
    return { x: spawn.x, y: spawn.y };
  };

  // Nearest walkable tile pixel to (px,py) - used to keep entities on land.
  api.nearestWalkable = function (px, py) {
    var tx = Math.floor(px / CFG.TILE), ty = Math.floor(py / CFG.TILE);
    if (!api.isSolidTile(tx, ty)) return { x: px, y: py };
    for (var rad = 1; rad < 20; rad++) {
      for (var dy = -rad; dy <= rad; dy++) {
        for (var dx = -rad; dx <= rad; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== rad) continue;
          var nx = tx + dx, ny = ty + dy;
          if (inBounds(nx, ny) && !SOLID[tiles[idx(nx, ny)]]) {
            return { x: (nx + 0.5) * CFG.TILE, y: (ny + 0.5) * CFG.TILE };
          }
        }
      }
    }
    return { x: spawn.x, y: spawn.y };
  };

  api.isDone = function () { return tiles !== null; };
  api.getWidth = function () { return W; };
  api.getHeight = function () { return H; };
  api.getSolid = function () { return solid; };
  api.getTiles = function () { return tiles; };
  api.getHeightMap = function () { return height; };

  return api;
})();

if (typeof module !== 'undefined' && module.exports) { module.exports = World; }