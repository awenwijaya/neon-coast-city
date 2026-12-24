'use strict';
/* NEON COAST CITY - deterministic procedural city. Global World. Node-exportable.
   Relies on globals CFG and U (browser) which the test harness sets before require. */
var World = (function () {
  // Tile types
  var T = { GRASS: 0, ROAD: 1, SIDEWALK: 2, BUILDING: 3, WATER: 4, SAND: 5, PARK: 6, BRIDGE: 7, TREE: 8 };
  var SOLID = [false, false, false, true, true, false, false, false, true]; // index = tile type
  var ROAD_PERIOD = 14;   // a road corridor every 14 tiles
  var ROAD_W = 2;         // road corridors are 2 tiles wide
  var SAND_Y = 142, WATER_Y = 148;
  var BRIDGE_KX = 5;      // vertical road column used as the bridge (x = 5*14 = 70)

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
  api.isSolidPx = function (px, py) { return api.isSolidTile(Math.floor(px / CFG.TILE), Math.floor(py / CFG.TILE)); };
  api.tileAtPx = function (px, py) { return api.tileAt(Math.floor(px / CFG.TILE), Math.floor(py / CFG.TILE)); };
  api.getWorldW = function () { return W * CFG.TILE; };
  api.getWorldH = function () { return H * CFG.TILE; };

  function nodePx(kx, ky) {
    return { x: (kx * ROAD_PERIOD + 1) * CFG.TILE, y: (ky * ROAD_PERIOD + 1) * CFG.TILE };
  }

  api.generate = function (seed) {
    W = CFG.WORLD_W; H = CFG.WORLD_H;
    tiles = new Uint8Array(W * H);
    height = new Uint8Array(W * H);
    solid = new Uint8Array(W * H);
    rng = U.makeRNG(seed >>> 0);

    var x, y, i;
    // Pass 1: grass everywhere
    for (i = 0; i < W * H; i++) tiles[i] = T.GRASS;

    // Pass 2: road grid
    for (y = 0; y < H; y++) {
      for (x = 0; x < W; x++) {
        if ((x % ROAD_PERIOD < ROAD_W) || (y % ROAD_PERIOD < ROAD_W)) tiles[idx(x, y)] = T.ROAD;
      }
    }

    // Pass 3: sidewalks adjacent to roads
    var dir = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (y = 0; y < H; y++) {
      for (x = 0; x < W; x++) {
        if (tiles[idx(x, y)] !== T.GRASS) continue;
        for (var d = 0; d < 4; d++) {
          var nx = x + dir[d][0], ny = y + dir[d][1];
          if (inBounds(nx, ny) && tiles[idx(nx, ny)] === T.ROAD) { tiles[idx(x, y)] = T.SIDEWALK; break; }
        }
      }
    }

    // Pass 4: beach + water (overwrites roads there)
    for (y = 0; y < H; y++) {
      for (x = 0; x < W; x++) {
        if (y >= WATER_Y) tiles[idx(x, y)] = T.WATER;
        else if (y >= SAND_Y) tiles[idx(x, y)] = T.SAND;
      }
    }

    // Pass 5: bridge over the water on the chosen column
    var bx = BRIDGE_KX * ROAD_PERIOD;
    for (y = SAND_Y; y < H; y++) {
      tiles[idx(bx, y)] = T.BRIDGE;
      tiles[idx(bx + 1, y)] = T.BRIDGE;
    }

    // Pass 6: park district (block interior, non-road tiles become park + trees)
    var px0 = 2 * ROAD_PERIOD + ROAD_W, px1 = 4 * ROAD_PERIOD;
    var py0 = 1 * ROAD_PERIOD + ROAD_W, py1 = 3 * ROAD_PERIOD;
    for (y = py0; y < py1; y++) {
      for (x = px0; x < px1; x++) {
        if (tiles[idx(x, y)] === T.ROAD) continue;
        tiles[idx(x, y)] = T.PARK;
        if (rng() < 0.16) tiles[idx(x, y)] = T.TREE;
      }
    }

    // Pass 7: block interiors are split into rectangular lots (BSP). Most lots
    // become solid buildings with a single height; the rest stay walkable
    // (parking, plazas, lawns). Gaps between lots become service alleys.
    buildLots();

    // Solid map
    for (i = 0; i < W * H; i++) solid[i] = SOLID[tiles[i]] ? 1 : 0;

    buildRoadGraph();
    placePoints();
  };

  /* ---------------- lots + districts ---------------- */

  var lots = [], lotMap = null;

  // District of a block (block coords). Downtown towers around the centre,
  // beachfront hotels on the last row before the sand, warehouses east,
  // houses everywhere else.
  function districtOf(bx, by) {
    var dx = bx - 6.2, dy = by - 4.4;
    var d = Math.sqrt(dx * dx + dy * dy);
    if (d < 2.0) return 'downtown';
    if (by >= 9) return 'beach';
    if (d < 3.6) return 'midtown';
    if (bx >= 10) return 'industrial';
    return 'residential';
  }

  var DPARAMS = {
    downtown:    { max: 10, min: 4, keep: 0.45, alley: 0.25, open: 0.12, f0: 14, f1: 34 },
    midtown:     { max: 6,  min: 3, keep: 0.30, alley: 0.35, open: 0.20, f0: 5,  f1: 13 },
    beach:       { max: 6,  min: 3, keep: 0.35, alley: 0.30, open: 0.30, f0: 4,  f1: 15 },
    residential: { max: 5,  min: 3, keep: 0.40, alley: 0.45, open: 0.40, f0: 1,  f1: 3 },
    industrial:  { max: 8,  min: 4, keep: 0.45, alley: 0.30, open: 0.32, f0: 2,  f1: 4 }
  };

  var PASTEL = ['#f7c6d0', '#bfe8dc', '#fbe2c4', '#cdd7f6', '#ffffff', '#f6cfb3',
                '#dccbf2', '#c4e9f4', '#f8f0da', '#ffd9e6', '#d3f0c8'];
  var GLASS = ['#a9c9e3', '#9fd6cf', '#b8c2cc', '#8fb5d9', '#c3d7e8'];
  var GOLD = ['#d9c08a', '#cbb382', '#e2cfa0'];
  var CONCRETE = ['#e4e0d8', '#d4cfc6', '#ece8df', '#cfd3d6'];
  var NEON = ['#ff3fa4', '#29e6ff', '#b35cff', '#46ff8a', '#ffb238', '#ff5a5a'];
  var HOTEL = ['PALMS', 'CORAL', 'AZURE', 'SUNSET', 'MARLIN', 'FLAMINGO', 'LAGUNA',
               'BREAKERS', 'TIDES', 'OCEANA', 'PELICAN', 'MAREA', 'SEABREEZE', 'COLONY'];

  function pick(arr) { return arr[Math.floor(rng() * arr.length)]; }

  function makeLot(x0, y0, x1, y1, district) {
    var P = DPARAMS[district];
    var w = x1 - x0, h = y1 - y0;
    var lot = { id: lots.length, x0: x0, y0: y0, x1: x1, y1: y1, district: district,
                kind: 'building', floors: 1, style: 'deco', color: '#ffffff',
                neon: null, roof: 'flat', sign: null, seed: Math.floor(rng() * 1e9) };
    if (rng() < P.open || (district === 'downtown' && w * h <= 16 && rng() < 0.5)) {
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
        lot.style = r < 0.55 ? 'glass' : (r < 0.72 ? 'glassGold' : 'concrete');
      } else if (district === 'midtown') {
        lot.style = r < 0.55 ? 'deco' : (r < 0.8 ? 'concrete' : 'glass');
      } else if (district === 'beach') {
        lot.style = r < 0.8 ? 'deco' : 'glass';
      } else if (district === 'industrial') {
        lot.style = 'warehouse';
      } else {
        lot.style = 'house';
      }
      if (lot.style === 'glass') lot.color = pick(GLASS);
      else if (lot.style === 'glassGold') lot.color = pick(GOLD);
      else if (lot.style === 'concrete' || lot.style === 'warehouse') lot.color = pick(CONCRETE);
      else lot.color = pick(PASTEL);

      if (lot.style === 'deco' && rng() < 0.7) lot.neon = pick(NEON);
      else if (lot.style !== 'house' && lot.style !== 'warehouse' && rng() < 0.2) lot.neon = pick(NEON);

      if (lot.style === 'house') lot.roof = rng() < 0.75 ? 'hipTile' : 'hipShingle';
      else if (lot.style === 'warehouse') lot.roof = 'metal';
      else if (lot.floors >= 22 && w >= 4 && h >= 4 && rng() < 0.45) lot.roof = 'helipad';
      else if ((district === 'beach' || lot.style === 'deco') && w >= 4 && h >= 4 && rng() < 0.45) lot.roof = 'pool';
      else if (rng() < 0.18) lot.roof = 'garden';
      else lot.roof = 'hvac';

      if (lot.style === 'deco' && (district === 'beach' || rng() < 0.3)) lot.sign = pick(HOTEL);
    }
    lots.push(lot);
    var solidLot = lot.kind === 'building';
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
    lots = [];
    lotMap = new Int16Array(W * H);
    for (var i = 0; i < lotMap.length; i++) lotMap[i] = -1;
    var nbx = Math.ceil(W / ROAD_PERIOD), nby = Math.ceil(H / ROAD_PERIOD);
    for (var by = 0; by < nby; by++) {
      for (var bx = 0; bx < nbx; bx++) {
        var x0 = bx * ROAD_PERIOD + ROAD_W + 1, y0 = by * ROAD_PERIOD + ROAD_W + 1;
        var x1 = Math.min(W, (bx + 1) * ROAD_PERIOD - 1), y1 = Math.min(H, (by + 1) * ROAD_PERIOD - 1);
        if (x1 - x0 < 2 || y1 - y0 < 2) continue;
        var allGrass = true;
        for (var yy = y0; yy < y1 && allGrass; yy++) {
          for (var xx = x0; xx < x1; xx++) {
            if (tiles[idx(xx, yy)] !== T.GRASS) { allGrass = false; break; }
          }
        }
        if (!allGrass) continue;
        splitLot(x0, y0, x1, y1, districtOf(bx, by));
      }
    }
  }

  var DNAMES = { downtown: 'DOWNTOWN', midtown: 'MIDTOWN', beach: 'OCEAN DRIVE',
                 residential: 'PALM HEIGHTS', industrial: 'PORT DISTRICT' };

  // Human-readable area name for a world pixel position (HUD + title).
  api.getDistrictName = function (px, py) {
    var tx = Math.floor(px / CFG.TILE), ty = Math.floor(py / CFG.TILE);
    if (ty >= WATER_Y) return 'CORAL BAY';
    if (ty >= SAND_Y) return 'SUNRISE BEACH';
    if (tx >= 2 * ROAD_PERIOD && tx < 4 * ROAD_PERIOD + ROAD_W && ty >= ROAD_PERIOD && ty < 3 * ROAD_PERIOD + ROAD_W) return 'PALM PARK';
    var bx = Math.floor(tx / ROAD_PERIOD), by = Math.floor(ty / ROAD_PERIOD);
    return DNAMES[districtOf(bx, by)];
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
  api.SAND_Y = SAND_Y;
  api.WATER_Y = WATER_Y;
  api.BRIDGE_X = BRIDGE_KX * ROAD_PERIOD;

  function buildRoadGraph() {
    nodes = []; adj = [];
    var gxc = Math.floor((W - ROAD_W) / ROAD_PERIOD);
    var gyc = Math.floor((H - ROAD_W) / ROAD_PERIOD);
    var kx, ky;
    var idAt = {};
    for (ky = 0; ky <= gyc; ky++) {
      for (kx = 0; kx <= gxc; kx++) {
        var tx = kx * ROAD_PERIOD, ty = ky * ROAD_PERIOD;
        if (!inBounds(tx, ty)) continue;
        if (tiles[idx(tx, ty)] === T.ROAD) {
          var p = nodePx(kx, ky);
          idAt[kx + ',' + ky] = nodes.length;
          nodes.push({ x: p.x, y: p.y, kx: kx, ky: ky });
          adj.push([]);
        }
      }
    }
    function link(a, b) { if (a !== undefined && b !== undefined) { adj[a].push(b); adj[b].push(a); } }
    for (ky = 0; ky <= gyc; ky++) {
      for (kx = 0; kx <= gxc; kx++) {
        var a = idAt[kx + ',' + ky];
        if (a === undefined) continue;
        // horizontal neighbour (only if the span between is all road)
        var bR = idAt[(kx + 1) + ',' + ky];
        if (bR !== undefined && spanIsRoad(kx * ROAD_PERIOD, ky * ROAD_PERIOD, (kx + 1) * ROAD_PERIOD, ky * ROAD_PERIOD, true)) link(a, bR);
        var bD = idAt[kx + ',' + (ky + 1)];
        if (bD !== undefined && spanIsRoad(kx * ROAD_PERIOD, ky * ROAD_PERIOD, kx * ROAD_PERIOD, (ky + 1) * ROAD_PERIOD, false)) link(a, bD);
      }
    }
  }

  // Check every tile along the corridor between two intersections is road.
  function spanIsRoad(x0, y0, x1, y1, horiz) {
    var step = ROAD_PERIOD, t;
    if (horiz) {
      for (var x = x0; x <= x1; x++) {
        for (t = 0; t < ROAD_W; t++) if (tiles[idx(x, y0 + t)] !== T.ROAD) return false;
      }
    } else {
      for (var y = y0; y <= y1; y++) {
        for (t = 0; t < ROAD_W; t++) if (tiles[idx(x0 + t, y)] !== T.ROAD) return false;
      }
    }
    return true;
  }

  function placePoints() {
    var c = nodePx(6, 6); spawn.x = c.x; spawn.y = c.y;
    var h = nodePx(3, 4); hospital.x = h.x; hospital.y = h.y;
    var p = nodePx(8, 4); police.x = p.x; police.y = p.y;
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