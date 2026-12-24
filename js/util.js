'use strict';
/* NEON COAST CITY - math + collision helpers. Global U. Node-exportable for tests. */
var U = {
  clamp: function (v, a, b) { return v < a ? a : (v > b ? b : v); },
  lerp: function (a, b, t) { return a + (b - a) * t; },
  dist: function (ax, ay, bx, by) { var dx = bx - ax, dy = by - ay; return Math.sqrt(dx * dx + dy * dy); },
  dist2: function (ax, ay, bx, by) { var dx = bx - ax, dy = by - ay; return dx * dx + dy * dy; },
  angleTo: function (ax, ay, bx, by) { return Math.atan2(by - ay, bx - ax); },
  normAngle: function (a) {
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
  },
  // Deterministic PRNG (mulberry32). Same seed => same sequence.
  makeRNG: function (seed) {
    var s = seed >>> 0;
    return function () {
      s |= 0; s = (s + 0x6D2B79F5) | 0;
      var t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  },
  // Axis-aligned bounding box overlap. Rects given as x,y (top-left), w, h.
  aabb: function (ax, ay, aw, ah, bx, by, bw, bh) {
    return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
  },
  // Circle (cx,cy,r) vs rect (rx,ry,rw,rh).
  circleRect: function (cx, cy, r, rx, ry, rw, rh) {
    var nx = U.clamp(cx, rx, rx + rw);
    var ny = U.clamp(cy, ry, ry + rh);
    var dx = cx - nx, dy = cy - ny;
    return dx * dx + dy * dy <= r * r;
  },
  circleCircle: function (ax, ay, ar, bx, by, br) {
    var dx = bx - ax, dy = by - ay, r = ar + br;
    return dx * dx + dy * dy <= r * r;
  },
  // Rotate (x,y) by angle (radians), returns new object.
  rot: function (x, y, ang) {
    var c = Math.cos(ang), s = Math.sin(ang);
    return { x: x * c - y * s, y: x * s + y * c };
  },
  // Shortest signed difference between two angles.
  angleDiff: function (a, b) { return U.normAngle(b - a); },
  // Move value toward target at max step.
  approach: function (v, target, step) {
    if (v < target) return Math.min(v + step, target);
    if (v > target) return Math.max(v - step, target);
    return target;
  },
  // Uniform spatial hash grid for broad-phase neighbour queries.
  makeGrid: function (cell) {
    var g = { cell: cell || 96, map: {} };
    g.clear = function () { g.map = {}; };
    g.insert = function (obj, x, y) {
      var k = Math.floor(x / g.cell) + ',' + Math.floor(y / g.cell);
      (g.map[k] || (g.map[k] = [])).push(obj);
    };
    g.query = function (x, y, r, fn) {
      var c = g.cell;
      var x0 = Math.floor((x - r) / c), x1 = Math.floor((x + r) / c);
      var y0 = Math.floor((y - r) / c), y1 = Math.floor((y + r) / c);
      for (var cy = y0; cy <= y1; cy++) {
        for (var cx = x0; cx <= x1; cx++) {
          var arr = g.map[cx + ',' + cy];
          if (!arr) continue;
          for (var i = 0; i < arr.length; i++) fn(arr[i]);
        }
      }
    };
    return g;
  }
};

if (typeof module !== 'undefined' && module.exports) { module.exports = U; }