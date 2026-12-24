'use strict';
/* NEON COAST CITY - procedural 3D models. Global Models.
   Cars: lofted low-poly bodies per type (compact, sedan, sports, police,
   box truck) built facing +X with +Z to the right, wheels separate so they
   can steer and spin. People: jointed box figures posed every frame into a
   dynamic vertex buffer (walk / run cycles, punch, knocked down).

   Car material ids: 1 paint (uniform colour x vertex colour), 2 glass,
   3 headlight, 4 tail light, 5 siren red, 6 siren blue, 0 plain. */
var Models = (function () {
  var api = {};
  var C = function (hex, f) { return GLU.col(hex, f); };
  var cache = {};

  /* ---------------- cars ---------------- */

  var SPEC = {
    compact: { h: 14.5, belt: [9.2, 8.6], clear: 2.2, cab: [0.2, 0.02, -0.38, -0.47], wr: 3.2, wb: 0.3 },
    sedan:   { h: 14.6, belt: [9.6, 8.6], clear: 2.2, cab: [0.18, 0.02, -0.22, -0.34], wr: 3.4, wb: 0.31 },
    sports:  { h: 11.6, belt: [7.6, 6.4], clear: 1.8, cab: [0.12, -0.06, -0.2, -0.36], wr: 3.5, wb: 0.31 },
    police:  { h: 14.8, belt: [9.6, 8.6], clear: 2.4, cab: [0.18, 0.02, -0.22, -0.34], wr: 3.4, wb: 0.31 },
    truck:   { h: 34, belt: [14, 14], clear: 3.6, cab: [0, 0, 0, 0], wr: 4.6, wb: 0.32 }
  };
  api.SPEC = SPEC;

  // Lofted lower body: stations [x, halfWidth, yBottom, yTop]; colours per segment.
  function loft(m, st, ch, segCol, mat) {
    var polys = [];
    for (var i = 0; i < st.length; i++) {
      var s = st[i], hw = s[1], y0 = s[2], yT = s[3], c = Math.min(ch, (yT - y0) / 2);
      polys.push([[-hw, y0], [hw, y0], [hw, yT - c], [hw - c, yT], [-hw + c, yT], [-hw, yT - c]]);
    }
    var dark = C('#151617');
    for (i = 0; i < st.length - 1; i++) {
      var a = polys[i], b = polys[i + 1], xa = st[i][0], xb = st[i + 1][0];
      for (var k = 0; k < 6; k++) {
        var k2 = (k + 1) % 6;
        var col = k === 0 ? dark : (segCol ? segCol(i, k) : C('#ffffff'));
        m.quad([xa, a[k][1], a[k][0]], [xb, b[k][1], b[k][0]], [xb, b[k2][1], b[k2][0]], [xa, a[k2][1], a[k2][0]], col, k === 0 ? 0 : mat);
      }
    }
    var first = polys[0], last = polys[polys.length - 1], x0 = st[0][0], x1 = st[st.length - 1][0];
    for (k = 1; k < 5; k++) {
      m.tri([x0, first[0][1], first[0][0]], [x0, first[k][1], first[k][0]], [x0, first[k + 1][1], first[k + 1][0]], segCol ? segCol(-1, k) : C('#ffffff'), mat);
      m.tri([x1, last[0][1], last[0][0]], [x1, last[k + 1][1], last[k + 1][0]], [x1, last[k][1], last[k][0]], segCol ? segCol(99, k) : C('#ffffff'), mat);
    }
  }

  function lightQuad(m, x, y0, y1, za, zb, facing, mat, col) {
    if (facing > 0) m.quad([x, y0, zb], [x, y0, za], [x, y1, za], [x, y1, zb], col, mat);
    else m.quad([x, y0, za], [x, y0, zb], [x, y1, zb], [x, y1, za], col, mat);
  }

  function buildCar(type) {
    var v = CFG.VEH[type] || CFG.VEH.sedan, sp = SPEC[type] || SPEC.sedan;
    var L = v.len, W = v.wid, hw = W / 2, m = new GLU.Mesh();
    var white = C('#ffffff'), glass = C('#1b2530'), black = C('#121314');
    var out = { len: L, wid: W, h: sp.h, wr: sp.wr, wheels: [], head: [], tail: [], siren: [] };

    if (type === 'truck') {
      var cabL = 16, xc = L / 2 - cabL;
      // cargo box
      m.box(-L / 2, sp.clear + 1.5, -hw, xc - 0.6, 33, hw, C('#f1f1ee'), 0, 63);
      m.box(-L / 2 - 0.3, sp.clear + 1.5, -hw + 1, -L / 2, 31, hw - 1, C('#c9c9c4'), 0, 1);
      m.box(-L / 2, sp.clear, -hw + 0.5, xc, sp.clear + 1.6, hw - 0.5, black, 0, 63);
      // cab (paint)
      loft(m, [[xc, hw - 0.6, sp.clear, 24], [L / 2 - 3, hw - 0.4, sp.clear, 24], [L / 2, hw - 1, sp.clear + 0.5, 21]], 2.2, null, 1);
      m.quad([L / 2 - 2.6, 13.5, hw - 1.6], [L / 2 - 2.6, 13.5, -hw + 1.6], [L / 2 - 3.6, 22.5, -hw + 2], [L / 2 - 3.6, 22.5, hw - 2], glass, 2);
      lightQuad(m, xc + 3, 13, 21, xc + 3, xc + 11, 1, 2, glass);
      m.quad([xc + 3, 13, hw - 0.35], [xc + 11, 13, hw - 0.35], [xc + 11, 21, hw - 0.35], [xc + 3, 21, hw - 0.35], glass, 2);
      m.quad([xc + 11, 13, -hw + 0.35], [xc + 3, 13, -hw + 0.35], [xc + 3, 21, -hw + 0.35], [xc + 11, 21, -hw + 0.35], glass, 2);
      lightQuad(m, L / 2 + 0.05, 6, 9, hw - 5, hw - 1.6, 1, 3, white);
      lightQuad(m, L / 2 + 0.05, 6, 9, -hw + 1.6, -hw + 5, 1, 3, white);
      lightQuad(m, L / 2 + 0.05, 5, 10, -hw + 6, hw - 6, 1, 0, black);
      lightQuad(m, -L / 2 - 0.35, 5, 8, -hw + 1, -hw + 4, -1, 4, white);
      lightQuad(m, -L / 2 - 0.35, 5, 8, hw - 4, hw - 1, -1, 4, white);
      out.head = [[L / 2 + 1, 7.5, hw - 3.3], [L / 2 + 1, 7.5, -hw + 3.3]];
      out.tail = [[-L / 2 - 1, 6.5, -hw + 2.5], [-L / 2 - 1, 6.5, hw - 2.5]];
      out.wheels = [[L / 2 - 8, hw - 2, 1], [L / 2 - 8, -hw + 2, 1], [-L / 2 + 10, hw - 2, 0], [-L / 2 + 10, -hw + 2, 0], [-L / 2 + 19, hw - 2, 0], [-L / 2 + 19, -hw + 2, 0]];
      out.body = m;
      return out;
    }

    var bR = sp.belt[0], bF = sp.belt[1], y0 = sp.clear;
    var police = type === 'police';
    var stations = [
      [-L / 2, hw - 1.2, y0 + 0.8, bR - 1.4],
      [-L / 2 + 2.6, hw, y0, bR],
      [-L * 0.1, hw, y0, (bR + bF) / 2 + 0.3],
      [L / 2 - 3.4, hw, y0, bF],
      [L / 2, hw - 1.4, y0 + 0.8, bF - 2.4]
    ];
    var segCol = null;
    if (police) {
      segCol = function (i, k) {
        if (k === 3 || k === 4) { if (i === 0 || i >= 2) return black; } // trunk / hood tops
        if (i === -1 || i === 99) return black;
        return white;
      };
    }
    loft(m, stations, 1.8, segCol, 1);
    // greenhouse
    var xa = L * sp.cab[0], xb = L * sp.cab[1], xc2 = L * sp.cab[2], xd = L * sp.cab[3];
    var yB = (bR + bF) / 2 + 0.2, yR = sp.h, wB = hw - 1.3, wR = hw - (type === 'sports' ? 3.6 : 3.1);
    m.quad([xa, yB, wB], [xa, yB, -wB], [xb, yR, -wR], [xb, yR, wR], glass, 2);                 // windshield
    m.quad([xc2, yR, wR], [xb, yR, wR], [xb, yR, -wR], [xc2, yR, -wR], white, 1);               // roof
    m.quad([xd, yB, -wB], [xd, yB, wB], [xc2, yR, wR], [xc2, yR, -wR], glass, 2);              // rear window
    m.quad([xd, yB, wB], [xa, yB, wB], [xb, yR, wR], [xc2, yR, wR], glass, 2);                 // right windows
    m.quad([xa, yB, -wB], [xd, yB, -wB], [xc2, yR, -wR], [xb, yR, -wR], glass, 2);             // left windows
    // pillars (body colour) splitting the side glass
    var pm = (xa + xd) / 2 - 1, pw = 1.2;
    var pz0 = wB + 0.06, pz1 = wR + 0.06;
    m.quad([pm, yB, pz0], [pm + pw, yB, pz0], [pm + pw + (xb - xa) * 0 , yR, pz1], [pm, yR, pz1], police ? black : white, 1);
    m.quad([pm + pw, yB, -pz0], [pm, yB, -pz0], [pm, yR, -pz1], [pm + pw, yR, -pz1], police ? black : white, 1);
    // lamps, grille, bumpers
    var fx = L / 2 + 0.06, rx = -L / 2 - 0.06, hwF = hw - 1.4, hwR = hw - 1.2;
    var ly0 = bF - 4.6, ly1 = bF - 2.9;
    lightQuad(m, fx, ly0, ly1, hwF - 4.2, hwF - 0.6, 1, 3, white);
    lightQuad(m, fx, ly0, ly1, -hwF + 0.6, -hwF + 4.2, 1, 3, white);
    lightQuad(m, fx, y0 + 1.2, ly0 - 0.4, -hwF + 3, hwF - 3, 1, 0, black);
    lightQuad(m, rx, bR - 4.2, bR - 2.4, -hwR + 0.6, -hwR + 4.4, -1, 4, white);
    lightQuad(m, rx, bR - 4.2, bR - 2.4, hwR - 4.4, hwR - 0.6, -1, 4, white);
    lightQuad(m, rx, y0 + 1.4, y0 + 2.6, -hwR + 1, hwR - 1, -1, 0, C('#2a2b2d'));
    out.head = [[L / 2 + 0.8, (ly0 + ly1) / 2, hwF - 2.4], [L / 2 + 0.8, (ly0 + ly1) / 2, -hwF + 2.4]];
    out.tail = [[-L / 2 - 0.8, bR - 3.3, -hwR + 2.5], [-L / 2 - 0.8, bR - 3.3, hwR - 2.5]];
    // side mirrors
    m.box(xa - 1.4, yB, wB + 0.2, xa + 0.2, yB + 1.6, wB + 2, white, 1, 63);
    m.box(xa - 1.4, yB, -wB - 2, xa + 0.2, yB + 1.6, -wB - 0.2, white, 1, 63);
    if (type === 'sports') {
      m.box(-L / 2 + 0.5, bR, -0.8 - hw + 3, -L / 2 + 1.6, bR + 2.4, -hw + 3.6, black, 0, 63);
      m.box(-L / 2 + 0.5, bR, hw - 3.6, -L / 2 + 1.6, bR + 2.4, hw - 2.2, black, 0, 63);
      m.box(-L / 2 - 0.6, bR + 2.4, -hw + 1, -L / 2 + 3.4, bR + 3.1, hw - 1, white, 1, 63);
    }
    if (police) {
      var by = yR, bx0 = (xb + xc2) / 2 - 2.6, bx1 = bx0 + 5.2;
      m.box(bx0, by, -wR + 1, bx1, by + 0.6, wR - 1, C('#222222'), 0, 63);
      m.box(bx0 + 0.3, by + 0.6, -wR + 1.2, bx1 - 0.3, by + 2.2, -0.3, C('#ffffff'), 5, 63);
      m.box(bx0 + 0.3, by + 0.6, 0.3, bx1 - 0.3, by + 2.2, wR - 1.2, C('#ffffff'), 6, 63);
      m.box(bx0 + 0.3, by + 0.6, -0.3, bx1 - 0.3, by + 2.2, 0.3, C('#dddddd'), 0, 63);
      out.siren = [[(bx0 + bx1) / 2, by + 1.6, -wR / 2], [(bx0 + bx1) / 2, by + 1.6, wR / 2]];
    }
    var wx = L * sp.wb, wz = hw - 1.5;
    out.wheels = [[wx, wz, 1], [wx, -wz, 1], [-wx, wz, 0], [-wx, -wz, 0]];
    // dark wheel wells
    for (var w = 0; w < 4; w++) {
      var q = out.wheels[w], s = q[1] > 0 ? 1 : -1, zz = s * (hw + 0.04), r = sp.wr + 0.7;
      if (s > 0) m.quad([q[0] - r, 0.3, zz], [q[0] + r, 0.3, zz], [q[0] + r * 0.7, sp.wr * 2 + 0.6, zz], [q[0] - r * 0.7, sp.wr * 2 + 0.6, zz], black, 0);
      else m.quad([q[0] + r, 0.3, zz], [q[0] - r, 0.3, zz], [q[0] - r * 0.7, sp.wr * 2 + 0.6, zz], [q[0] + r * 0.7, sp.wr * 2 + 0.6, zz], black, 0);
    }
    out.body = m;
    return out;
  }

  // Wheel with its axle along Z, centred at the origin.
  var wheelMesh = null;
  api.wheel = function () {
    if (wheelMesh) return wheelMesh;
    var t = new GLU.Mesh();
    t.cyl(0, 0, -1.6, 1.6, 1, 1, 14, C('#18191b'), 0, 3);
    t.cyl(0, 0, 1.62, 1.7, 0.62, 0.62, 14, C('#b9bec4'), 0, 2);
    t.cyl(0, 0, -1.7, -1.62, 0.62, 0.62, 14, C('#b9bec4'), 0, 1);
    var m = new GLU.Mesh();
    // Rx(+90deg) turns the Y axis into Z
    m.append(t, GLU.model(GLU.m4(), 0, 0, 0, 0, 0, Math.PI / 2, 1));
    wheelMesh = m;
    return m;
  };

  api.car = function (type) {
    return cache[type] || (cache[type] = buildCar(type));
  };

  /* ---------------- people ---------------- */

  // Dynamic mesh with typed arrays, rebuilt every frame.
  function Dyn(maxVerts) {
    this.v = new Float32Array(maxVerts * 12);
    this.i = new Uint32Array(maxVerts * 6);
    this.nv = 0; this.ni = 0; this.max = maxVerts; this.maxI = maxVerts * 6;
  }
  api.Dyn = Dyn;
  Dyn.prototype.reset = function () { this.nv = 0; this.ni = 0; };

  // Box in the space of matrix m (rotation + translation).
  Dyn.prototype.box = function (m, x0, y0, z0, x1, y1, z1, col, mat) {
    if (this.nv + 24 > this.max || this.ni + 36 > this.maxI) return;
    var F = [
      [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], 0, 0, 1],
      [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], 0, 0, -1],
      [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], 1, 0, 0],
      [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], -1, 0, 0],
      [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], 0, 1, 0],
      [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], 0, -1, 0]
    ];
    var v = this.v, I = this.i;
    for (var f = 0; f < 6; f++) {
      var q = F[f];
      var nx = m[0] * q[4] + m[4] * q[5] + m[8] * q[6];
      var ny = m[1] * q[4] + m[5] * q[5] + m[9] * q[6];
      var nz = m[2] * q[4] + m[6] * q[5] + m[10] * q[6];
      var base = this.nv;
      for (var k = 0; k < 4; k++) {
        var p = q[k], o = this.nv * 12;
        v[o] = m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12];
        v[o + 1] = m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13];
        v[o + 2] = m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14];
        v[o + 3] = nx; v[o + 4] = ny; v[o + 5] = nz;
        v[o + 6] = 0; v[o + 7] = 0;
        v[o + 8] = col[0]; v[o + 9] = col[1]; v[o + 10] = col[2]; v[o + 11] = mat;
        this.nv++;
      }
      I[this.ni++] = base; I[this.ni++] = base + 1; I[this.ni++] = base + 2;
      I[this.ni++] = base; I[this.ni++] = base + 2; I[this.ni++] = base + 3;
    }
  };

  // Generic flat quad (used for skid marks, decals, marker rings...).
  Dyn.prototype.quad = function (a, b, c, d, n, col, mat) {
    if (this.nv + 4 > this.max || this.ni + 6 > this.maxI) return;
    var v = this.v, base = this.nv, P = [a, b, c, d], UV = [[0, 0], [1, 0], [1, 1], [0, 1]];
    for (var k = 0; k < 4; k++) {
      var o = this.nv * 12;
      v[o] = P[k][0]; v[o + 1] = P[k][1]; v[o + 2] = P[k][2];
      v[o + 3] = n[0]; v[o + 4] = n[1]; v[o + 5] = n[2];
      v[o + 6] = UV[k][0]; v[o + 7] = UV[k][1];
      v[o + 8] = col[0]; v[o + 9] = col[1]; v[o + 10] = col[2]; v[o + 11] = mat;
      this.nv++;
    }
    var I = this.i;
    I[this.ni++] = base; I[this.ni++] = base + 1; I[this.ni++] = base + 2;
    I[this.ni++] = base; I[this.ni++] = base + 2; I[this.ni++] = base + 3;
  };

  var TRIG = {};
  function trig(seg) {
    var t = TRIG[seg];
    if (!t) {
      t = TRIG[seg] = { c: new Float32Array(seg), s: new Float32Array(seg) };
      for (var j = 0; j < seg; j++) { var a = j / seg * Math.PI * 2; t.c[j] = Math.cos(a); t.s[j] = Math.sin(a); }
    }
    return t;
  }

  // Smooth surface of revolution around the local Y axis of matrix m.
  // R is a flat list of rings [y, rx, rz, cx, cz]: half-size along X / Z and
  // centre offset. A ring of radius 0 closes that end. Normals come from the
  // profile slope, so limbs, heads and torsos shade smoothly. sx / sz scale
  // the ring sizes (body build). Rings may run up or down the Y axis.
  Dyn.prototype.lathe = function (m, R, seg, col, mat, sx, sz) {
    var nr = R.length / 5;
    if (this.nv + nr * seg > this.max || this.ni + (nr - 1) * seg * 6 > this.maxI) return;
    sx = sx || 1; sz = sz || 1;
    var T = trig(seg), v = this.v, I = this.i, base = this.nv;
    var dir = R[(nr - 1) * 5] >= R[0] ? 1 : -1;
    var m0 = m[0], m1 = m[1], m2 = m[2], m4 = m[4], m5 = m[5], m6 = m[6];
    var m8 = m[8], m9 = m[9], m10 = m[10], m12 = m[12], m13 = m[13], m14 = m[14];
    var cr = col[0], cg = col[1], cb = col[2];
    var i, j;
    for (i = 0; i < nr; i++) {
      var o = i * 5, y = R[o], rx = R[o + 1] * sx, rz = R[o + 2] * sz, cx = R[o + 3] * sx, cz = R[o + 4] * sz;
      var a = i > 0 ? o - 5 : o, b = i < nr - 1 ? o + 5 : o;
      var dy = R[b] - R[a], drx = 0, drz = 0, dcx = 0, dcz = 0;
      if (dy > 1e-6 || dy < -1e-6) {
        drx = (R[b + 1] - R[a + 1]) * sx / dy; drz = (R[b + 2] - R[a + 2]) * sz / dy;
        dcx = (R[b + 3] - R[a + 3]) * sx / dy; dcz = (R[b + 4] - R[a + 4]) * sz / dy;
      }
      var pole = rx < 1e-4 && rz < 1e-4, pn = (i === 0 ? -1 : 1) * dir;
      for (j = 0; j < seg; j++) {
        var c = T.c[j], s = T.s[j];
        var px = cx + rx * c, pz = cz + rz * s, nx, ny, nz;
        if (pole) { nx = 0; ny = pn; nz = 0; }
        else {
          var ax = drx * c + dcx, az = drz * s + dcz;
          nx = rz * c; ny = -az * rx * s - ax * rz * c; nz = rx * s;
        }
        var wx = m0 * nx + m4 * ny + m8 * nz, wy = m1 * nx + m5 * ny + m9 * nz, wz = m2 * nx + m6 * ny + m10 * nz;
        var il = 1 / (Math.sqrt(wx * wx + wy * wy + wz * wz) || 1);
        var k = this.nv * 12;
        v[k] = m0 * px + m4 * y + m8 * pz + m12;
        v[k + 1] = m1 * px + m5 * y + m9 * pz + m13;
        v[k + 2] = m2 * px + m6 * y + m10 * pz + m14;
        v[k + 3] = wx * il; v[k + 4] = wy * il; v[k + 5] = wz * il;
        v[k + 6] = 0; v[k + 7] = 0;
        v[k + 8] = cr; v[k + 9] = cg; v[k + 10] = cb; v[k + 11] = mat;
        this.nv++;
      }
    }
    for (i = 0; i < nr - 1; i++) {
      var r0 = base + i * seg, r1 = r0 + seg;
      for (j = 0; j < seg; j++) {
        var j1 = j + 1 === seg ? 0 : j + 1;
        var p00 = r0 + j, p01 = r0 + j1, p10 = r1 + j, p11 = r1 + j1;
        if (dir > 0) {
          I[this.ni++] = p00; I[this.ni++] = p10; I[this.ni++] = p11;
          I[this.ni++] = p00; I[this.ni++] = p11; I[this.ni++] = p01;
        } else {
          I[this.ni++] = p00; I[this.ni++] = p11; I[this.ni++] = p10;
          I[this.ni++] = p00; I[this.ni++] = p01; I[this.ni++] = p11;
        }
      }
    }
  };

  // 4x4 helpers on scratch matrices
  var S = [];
  for (var si = 0; si < 16; si++) S.push(GLU.m4());
  function joint(out, parent, tx, ty, tz, rotZ, rotX, rotY) {
    // out = parent * T(tx,ty,tz) * Ry(-rotY) * Rz(rotZ) * Rx(rotX)
    var l = S[15];
    GLU.model(l, tx, ty, tz, rotY || 0, rotZ || 0, rotX || 0, 1);
    return GLU.mul(out, parent, l);
  }

  /* Body profiles (units of 10 cm, rings [y, rx, rz, cx, cz]).
     Local axes: +X forward, +Y up, +Z to the body's right. */
  function P() { return new Float32Array(Array.prototype.slice.call(arguments)); }
  var PR = {
    pelvisM: P(-1.1, 0, 0, 0, 0, -0.95, 0.72, 1.24, 0, 0, -0.4, 1.0, 1.66, -0.04, 0, 0.4, 0.99, 1.6, 0, 0,
               1.2, 0.95, 1.46, 0.03, 0, 1.45, 0.9, 1.4, 0.03, 0),
    pelvisF: P(-1.1, 0, 0, 0, 0, -0.95, 0.74, 1.3, 0, 0, -0.4, 1.04, 1.8, -0.06, 0, 0.4, 0.98, 1.66, 0, 0,
               1.2, 0.86, 1.32, 0.03, 0, 1.45, 0.82, 1.26, 0.03, 0),
    torsoM: P(-0.62, 1.0, 1.56, 0.02, 0, -0.5, 1.09, 1.66, 0.02, 0, 0.4, 1.01, 1.54, 0.03, 0, 1.5, 1.07, 1.6, 0.08, 0,
              2.5, 1.14, 1.72, 0.1, 0, 3.4, 1.06, 1.86, 0.05, 0, 3.9, 0.92, 1.8, 0, 0, 4.22, 0.72, 1.42, -0.03, 0,
              4.45, 0.52, 0.82, -0.02, 0, 4.58, 0.42, 0.55, 0, 0, 4.64, 0, 0, 0, 0),
    torsoF: P(-0.62, 0.96, 1.52, 0.02, 0, -0.5, 1.03, 1.62, 0.02, 0, 0.4, 0.9, 1.36, 0.03, 0, 1.4, 0.93, 1.34, 0.06, 0,
              2.25, 1.16, 1.48, 0.17, 0, 2.85, 1.14, 1.54, 0.15, 0, 3.45, 0.96, 1.66, 0.04, 0, 3.9, 0.84, 1.62, 0, 0,
              4.2, 0.66, 1.28, -0.03, 0, 4.42, 0.48, 0.76, -0.02, 0, 4.56, 0.4, 0.52, 0, 0, 4.62, 0, 0, 0, 0),
    neck: P(-0.3, 0.46, 0.48, 0, 0, 0.5, 0.43, 0.45, 0.04, 0, 1.05, 0.42, 0.44, 0.08, 0),
    head: P(-0.2, 0, 0, 0.3, 0, -0.06, 0.48, 0.45, 0.3, 0, 0.28, 0.8, 0.66, 0.2, 0, 0.72, 0.96, 0.78, 0.1, 0,
            1.16, 1.02, 0.83, 0.05, 0, 1.56, 1.02, 0.85, 0, 0, 1.92, 0.86, 0.73, -0.04, 0, 2.16, 0.52, 0.46, -0.07, 0,
            2.26, 0, 0, -0.08, 0),
    hairCap: P(-0.12, 1.06, 0.9, 0, 0, 0.2, 1.1, 0.92, 0, 0, 0.55, 1.0, 0.85, -0.02, 0, 0.8, 0.76, 0.66, -0.04, 0,
               0.96, 0.38, 0.34, -0.05, 0, 1.0, 0, 0, -0.05, 0),
    hairLong: P(1.9, 0.5, 0.82, -0.45, 0, 1.2, 0.56, 0.93, -0.62, 0, 0.2, 0.44, 0.91, -0.72, 0, -0.7, 0.3, 0.82, -0.7, 0,
                -0.92, 0, 0, -0.68, 0),
    bun: P(1.72, 0, 0, -0.8, 0, 1.92, 0.34, 0.34, -0.86, 0, 2.18, 0.3, 0.3, -0.86, 0, 2.34, 0, 0, -0.82, 0),
    brim: P(-0.03, 0, 0, 0.35, 0, 0, 0.62, 0.72, 0.35, 0, 0.05, 0.62, 0.72, 0.35, 0, 0.08, 0, 0, 0.35, 0),
    eye: P(-0.08, 0, 0, 0, 0, 0, 0.1, 0.14, 0, 0, 0.08, 0, 0, 0, 0),
    iris: P(-0.05, 0, 0, 0, 0, 0, 0.05, 0.065, 0, 0, 0.05, 0, 0, 0, 0),
    brow: P(-0.04, 0, 0, 0, 0, 0, 0.07, 0.19, 0, 0, 0.04, 0, 0, 0, 0),
    nose: P(0.72, 0, 0, 1.05, 0, 0.8, 0.17, 0.13, 1.06, 0, 1.0, 0.12, 0.09, 1.02, 0, 1.16, 0.07, 0.07, 1.0, 0,
            1.2, 0, 0, 0.99, 0),
    mouth: P(-0.04, 0, 0, 0, 0, 0, 0.06, 0.22, 0, 0, 0.04, 0, 0, 0, 0),
    ear: P(-0.2, 0, 0, 0, 0, 0, 0.2, 0.1, 0, 0, 0.25, 0, 0, -0.02, 0),
    lens: P(-0.13, 0, 0, 0, 0, -0.1, 0.06, 0.19, 0, 0, 0.08, 0.06, 0.2, 0, 0, 0.12, 0, 0, 0, 0),
    bridge: P(-0.03, 0, 0, 0, 0, 0, 0.03, 0.12, 0, 0, 0.03, 0, 0, 0, 0),
    upperArm: P(0.3, 0, 0, 0, 0, 0.22, 0.3, 0.32, 0, 0, 0.0, 0.5, 0.5, 0, 0, -0.8, 0.5, 0.48, 0.02, 0,
                -2.0, 0.45, 0.43, 0, 0, -2.95, 0.4, 0.4, 0, 0, -3.15, 0, 0, 0, 0),
    sleeve: P(0.36, 0, 0, 0, 0, 0.28, 0.34, 0.36, 0, 0, 0.02, 0.55, 0.55, 0, 0, -0.9, 0.57, 0.55, 0.02, 0,
              -1.5, 0.57, 0.55, 0.02, 0, -1.55, 0.47, 0.45, 0.02, 0),
    longSleeve: P(0.36, 0, 0, 0, 0, 0.28, 0.34, 0.36, 0, 0, 0.02, 0.55, 0.55, 0, 0, -1.0, 0.56, 0.54, 0.02, 0,
                  -2.2, 0.51, 0.49, 0, 0, -3.0, 0.46, 0.46, 0, 0, -3.2, 0, 0, 0, 0),
    forearm: P(0.3, 0, 0, 0, 0, 0.15, 0.38, 0.38, 0, 0, -0.4, 0.42, 0.41, 0.02, 0, -1.5, 0.36, 0.33, 0, 0,
               -2.5, 0.27, 0.26, 0, 0, -2.7, 0, 0, 0, 0),
    forearmSleeve: P(0.35, 0, 0, 0, 0, 0.2, 0.46, 0.46, 0, 0, -0.4, 0.5, 0.49, 0.02, 0, -1.5, 0.44, 0.42, 0, 0,
                     -2.25, 0.38, 0.37, 0, 0, -2.3, 0.3, 0.29, 0, 0),
    hand: P(0.1, 0, 0, 0, 0, 0, 0.26, 0.17, 0, 0, -0.4, 0.4, 0.17, 0.03, 0, -0.9, 0.37, 0.15, 0.04, 0,
            -1.25, 0.22, 0.12, 0.05, 0, -1.4, 0, 0, 0.05, 0),
    fist: P(0.1, 0, 0, 0, 0, 0, 0.3, 0.24, 0, 0, -0.35, 0.38, 0.3, 0.03, 0, -0.75, 0.32, 0.27, 0.04, 0,
            -0.85, 0, 0, 0.04, 0),
    thighPants: P(0.6, 0.7, 0.7, 0, 0, 0, 0.9, 0.88, 0.05, 0, -1.6, 0.86, 0.83, 0.08, 0, -3.2, 0.7, 0.67, 0.05, 0,
                  -4.35, 0.62, 0.61, 0.02, 0),
    shinPants: P(0.25, 0.62, 0.61, 0.02, 0, -1.4, 0.63, 0.6, 0, 0, -3.4, 0.58, 0.56, 0, 0, -4.1, 0.57, 0.56, 0.02, 0),
    thighSkin: P(0.6, 0.68, 0.68, 0, 0, 0, 0.86, 0.84, 0.05, 0, -1.6, 0.78, 0.75, 0.08, 0, -3.2, 0.6, 0.58, 0.05, 0,
                 -4.35, 0.5, 0.5, 0.02, 0),
    shinSkin: P(0.2, 0.5, 0.5, 0, 0, -0.5, 0.54, 0.51, -0.05, 0, -1.5, 0.59, 0.52, -0.12, 0, -2.8, 0.42, 0.4, -0.04, 0,
                -4.0, 0.33, 0.33, 0, 0, -4.25, 0, 0, 0, 0),
    shorts: P(0.6, 0.74, 0.74, 0, 0, 0, 0.96, 0.94, 0.05, 0, -1.2, 0.93, 0.9, 0.07, 0, -2.2, 0.9, 0.86, 0.08, 0,
              -2.26, 0.8, 0.78, 0.08, 0),
    skirt: P(1.45, 0.88, 1.3, 0.03, 0, 0.6, 1.0, 1.62, 0, 0, -0.5, 1.22, 1.86, -0.02, 0, -2.4, 1.5, 2.08, -0.02, 0,
             -2.5, 1.42, 2.0, -0.02, 0),
    // shoes run along +Y of a frame turned to point forward; +X of that frame points down
    shoe: P(-0.88, 0, 0, 0.3, 0, -0.78, 0.42, 0.4, 0.32, 0, -0.35, 0.58, 0.5, 0.22, 0, 0.55, 0.55, 0.52, 0.25, 0,
            1.45, 0.42, 0.55, 0.38, 0, 2.1, 0.3, 0.46, 0.46, 0, 2.38, 0, 0, 0.5, 0),
    sole: P(-0.92, 0, 0, 0.68, 0, -0.84, 0.12, 0.42, 0.68, 0, 0.5, 0.12, 0.56, 0.68, 0, 1.6, 0.12, 0.58, 0.68, 0,
            2.3, 0.1, 0.45, 0.7, 0, 2.46, 0, 0, 0.7, 0)
  };

  // segment counts per level of detail: torso, head, limbs, hands, feet, face bits
  var LOD = [
    { t: 14, h: 14, l: 10, hd: 7, f: 9, x: 6, face: true, sole: true },
    { t: 9, h: 9, l: 6, hd: 5, f: 6, x: 0, face: false, sole: false },
    { t: 6, h: 6, l: 4, hd: 0, f: 4, x: 0, face: false, sole: false }
  ];

  var SKIN = ['#f3d4bb', '#e7b994', '#d39a72', '#b9784f', '#8f5a3a', '#6a4430', '#f6dcc4', '#c58a63'];
  var HAIR = ['#16110e', '#2b1d15', '#4a3122', '#6b4a2b', '#a7783f', '#d2b06a', '#7d7d7d', '#e6e0d4', '#5a2a1a'];
  var PANTS = ['#2d3a4f', '#1e1e22', '#c8b48a', '#4b5d73', '#f2f2ee', '#3d4a3a', '#6b4f3a', '#24324a', '#8a9aa8', '#5b2e3b'];
  var SHOES = ['#f2f2f2', '#1c1c1c', '#7a5a3a', '#2f3e5a', '#d94f4f', '#e8e2d0'];
  var IRIS = ['#3b2616', '#2a1a10', '#4a6b8a', '#4f6b3a', '#6b4a2b'];
  var HATS = ['#1c1c1c', '#c62f3a', '#1f4f8f', '#f2f2ee', '#2f6b4a', '#e8b04a'];

  var SHADE = C('#0e0f12');
  function pick(a, r) { return a[Math.floor(r() * a.length)]; }
  function tone(c, f) { return [c[0] * f, c[1] * f, c[2] * f]; }

  api.look = function (p, shirt) {
    if (p._look) return p._look;
    var r = Math.random, fem = r() < 0.45;
    var skin = C(pick(SKIN, r));
    var hairStyle = fem ? (r() < 0.6 ? 2 : (r() < 0.5 ? 3 : 0)) : (r() < 0.12 ? 4 : (r() < 0.2 ? 5 : 0));
    var bottom = fem ? (r() < 0.3 ? 2 : (r() < 0.45 ? 1 : 0)) : (r() < 0.35 ? 1 : 0);   // 0 pants 1 shorts 2 skirt
    p._look = {
      fem: fem, skin: skin, lips: [skin[0] * 0.78, skin[1] * 0.55, skin[2] * 0.52],
      hair: C(pick(HAIR, r)), hairStyle: hairStyle,
      iris: C(pick(IRIS, r)), white: C('#e9e4dc', 0.85),
      pants: C(pick(PANTS, r)), shoes: C(pick(SHOES, r)), sole: C('#f0eee8'),
      shirt: C(shirt || '#888888'), sleeves: fem && r() < 0.3 ? 0 : (r() < 0.22 ? 2 : 1),   // 0 tank, 1 tee, 2 long
      bottom: bottom, hat: !fem && r() < 0.16, hatCol: C(pick(HATS, r)), shades: r() < 0.18,
      wide: fem ? 0.92 + r() * 0.1 : 0.96 + r() * 0.14, tall: fem ? 0.93 + r() * 0.08 : 0.97 + r() * 0.09,
      ph: r() * 6.283
    };
    return p._look;
  };
  api.playerLook = (function () {
    var skin = C('#c98e66');
    return {
      fem: false, skin: skin, lips: [skin[0] * 0.78, skin[1] * 0.55, skin[2] * 0.52],
      hair: C('#16110e'), hairStyle: 0, iris: C('#2a1a10'), white: C('#e9e4dc', 0.85),
      pants: C('#c8b48a'), shoes: C('#f2f2f2'), sole: C('#f0eee8'), shirt: C('#1fa3a8'), sleeves: 1, bottom: 0,
      hat: false, hatCol: C('#1c1c1c'), shades: false, wide: 1.04, tall: 1.03, ph: 0
    };
  })();

  // Poses a person into dyn. pose: { phase, run (0..1), punch (0..1), down (0..1), moving, lod 0..2 }
  /* ---------------- locomotion ----------------
     The gait is driven by distance: pose.phase advances 2*PI per pose.cycle
     units travelled, so the stance foot moves back exactly as fast as the body
     moves forward and stays planted at any speed. Each leg follows an ankle
     path (planted stance with heel-strike / toe-off roll, then a Hermite swing
     arc with a high heel kick when running) solved with 2-bone IK. Walk, jog
     and sprint blend continuously through pose.run / pose.sprint, and the
     whole pose eases into the idle stance through pose.moving (0..1). */
  var TAU = Math.PI * 2, THIGH = 4.25, SHIN = 4.0, HIP_Y = 9.05, ANKLE_Y = 0.8;
  function lerp(a, b, t) { return a + (b - a) * t; }
  function sstep(t) { t = t < 0 ? 0 : (t > 1 ? 1 : t); return t * t * (3 - 2 * t); }
  // cadence (gait cycles per second) against ground speed (units per second)
  var CAD_V = [0, 10, 15, 22, 35, 52, 70, 86, 110], CAD_F = [0.78, 0.88, 0.96, 1.1, 1.3, 1.48, 1.78, 2.05, 2.25];
  api.cycleLength = function (v) {
    if (!(v > 0)) return 12;
    var i = 1;
    while (i < CAD_V.length - 1 && v > CAD_V[i]) i++;
    var t = Math.min(1, (v - CAD_V[i - 1]) / (CAD_V[i] - CAD_V[i - 1]));
    return Math.max(12, v / (CAD_F[i - 1] + (CAD_F[i] - CAD_F[i - 1]) * t));
  };
  var GT = { x: 0, y: 0, p: 0 }, IK = { hip: 0, knee: 0 };
  // share of the cycle each foot is on the ground
  function stanceFrac(r, sp) { return lerp(0.58, lerp(0.25, 0.21, sp), r); }
  // body bounce: walkers are lowest with both feet down, runners at mid-stance
  // (and highest in the flight phase)
  function bobAt(uR, r, sp, ds) {
    var bw = -0.48 - 0.26 * Math.cos(2 * TAU * uR);
    var br = -(0.72 + 0.15 * sp) - (0.4 + 0.22 * sp) * Math.cos(2 * TAU * (uR - ds * 0.5));
    return lerp(bw, br, r);
  }
  // Ankle target for one leg at cycle position u (0 = heel strike): x ahead of
  // the hip, y lift above the planted height, p foot pitch (+ toes up).
  function legPath(u, cyc, r, sp, ds) {
    var Sl = ds * cyc, xtd = Sl * lerp(0.43, 0.42, r), xto = xtd - Sl;
    var pTD = lerp(0.26, 0.1, r), pTO = lerp(-0.95, -0.85, r);
    var hTD = 0.6 * Math.sin(pTD), hTO = 1.7 * Math.sin(-pTO);
    if (u < ds) {
      var k = u / ds;
      GT.x = xtd - u * cyc;
      var kr = (k - 0.5) / 0.5;                               // heel rise speeds up into toe-off
      GT.p = k < 0.25 ? pTD * (1 - sstep(k / 0.25)) : (k > 0.5 ? pTO * kr * kr : 0);
      GT.y = GT.p > 0 ? 0.6 * Math.sin(GT.p) : 1.7 * Math.sin(-GT.p);   // heel / toe pivot
      return;
    }
    var w = (u - ds) / (1 - ds), span = (1 - ds) * cyc, w2 = w * w, w3 = w2 * w;
    var m0 = -span, m1 = -span * lerp(0.85, 0.7, r);        // tangents: lift off / land without a jolt
    GT.x = (2 * w3 - 3 * w2 + 1) * xto + (w3 - 2 * w2 + w) * m0 + (-2 * w3 + 3 * w2) * xtd + (w3 - w2) * m1;
    // swing lift: a smooth bump peaking mid-swing for walkers, early (heel kick) for runners
    var iw = 1 - w, bump = lerp(4 * w * iw, 6.75 * w * iw * iw, r);
    GT.y = hTO * iw * iw + hTD * w2 + (lerp(1.3, 3.4, r) + 1.9 * sp) * bump;
    GT.p = lerp(pTO, pTD, sstep(w / 0.85));
  }
  // Thigh / knee angles that put the ankle at (tx forward, ty up) from the hip.
  function solveLeg(tx, ty) {
    var d = Math.sqrt(tx * tx + ty * ty), dm = THIGH + SHIN - 0.01, d0 = dm - 0.25;
    // soft reach limit: the leg eases into full extension instead of snapping straight
    if (d > d0) d = d0 + (dm - d0) * (1 - Math.exp(-(d - d0) / (dm - d0)));
    if (d < 1.2) d = 1.2;
    var cb = (THIGH * THIGH + d * d - SHIN * SHIN) / (2 * THIGH * d);
    var ck = (THIGH * THIGH + SHIN * SHIN - d * d) / (2 * THIGH * SHIN);
    IK.hip = Math.atan2(tx, -ty) + Math.acos(cb > 1 ? 1 : (cb < -1 ? -1 : cb));
    IK.knee = Math.PI - Math.acos(ck > 1 ? 1 : (ck < -1 ? -1 : ck));
  }

  api.human = function (dyn, x, y, z, heading, pose, look) {
    var L = LOD[pose.lod || 0];
    var s = look.tall, wd = look.wide, fem = look.fem;
    var down = pose.down || 0, punch = pose.punch || 0;
    var mv = pose.moving === true ? 1 : (+pose.moving || 0);
    if (down) mv = 0;
    var r = pose.run || 0, sp = (pose.sprint || 0) * r, cyc = pose.cycle || 16;
    var uR = (pose.phase || 0) / TAU; uR -= Math.floor(uR);
    var ds = stanceFrac(r, sp);
    var legF = Math.cos(TAU * uR) * mv;                      // +1: right leg forward
    var bob = lerp(-0.08, bobAt(uR, r, sp, ds), mv);
    var lean = mv * (lerp(0.05, 0.17, r) + 0.1 * sp);
    var root = S[0];
    GLU.model(root, x, y + down * 1.2 + bob * (1 - down), z, heading, -down * Math.PI / 2, 0, s);

    // legs: ankle path -> 2-bone IK (feet stay planted during stance)
    var hipZ = 0.8 * wd;
    for (var side = -1; side <= 1; side += 2) {
      var u = side > 0 ? uR : uR + 0.5; u -= Math.floor(u);
      legPath(u, cyc, r, sp, ds);
      var fp = GT.p * mv;
      solveLeg(GT.x * mv, ANKLE_Y + GT.y * mv - HIP_Y - bob);
      var hipA = IK.hip, kneeA = IK.knee;
      var hip = joint(S[1], root, 0, HIP_Y, side * hipZ, hipA, -side * 0.025, 0);
      var kn = joint(S[2], hip, 0, -THIGH, 0, -kneeA, 0, 0);
      if (look.bottom === 0) {
        dyn.lathe(hip, PR.thighPants, L.l, look.pants, 0, 1, wd);
        dyn.lathe(kn, PR.shinPants, L.l, look.pants, 0);
      } else {
        dyn.lathe(hip, PR.thighSkin, L.l, look.skin, 0, 1, wd);
        if (look.bottom === 1) dyn.lathe(hip, PR.shorts, L.l, look.pants, 0, 1, wd);
        dyn.lathe(kn, PR.shinSkin, L.l, look.skin, 0);
      }
      var foot = joint(S[3], kn, 0, -SHIN, 0, -Math.PI / 2 + fp - hipA + kneeA, 0, 0);
      dyn.lathe(foot, PR.shoe, L.f, look.shoes, 0);
      if (L.sole) dyn.lathe(foot, PR.sole, L.f, look.sole, 0);
    }

    // pelvis + torso (counter-twisting while walking, twisting into a punch)
    var hipYaw = -legF * lerp(0.1, 0.11, r), gaitChest = legF * lerp(0.22, 0.26, r);
    var hips = joint(S[4], root, 0, HIP_Y, 0, -lean * 0.45, 0, hipYaw);
    dyn.lathe(hips, fem ? PR.pelvisF : PR.pelvisM, L.t, look.pants, 0, 1, wd);
    if (look.bottom === 2) dyn.lathe(hips, PR.skirt, L.t, look.pants, 0, 1, wd);
    var chest = joint(S[5], hips, 0, 1.2, 0, -lean * 0.55, 0, gaitChest - punch * 0.4);
    dyn.lathe(chest, fem ? PR.torsoF : PR.torsoM, L.t, look.shirt, 0, 1, wd);

    // neck + head (the head keeps looking ahead)
    var neck = joint(S[6], chest, 0.02, 4.4, 0, lean * 0.35, 0, 0);
    dyn.lathe(neck, PR.neck, L.l, look.skin, 0);
    var head = joint(S[7], neck, 0.06, 0.86, 0, lean * 0.45, 0, -(hipYaw + gaitChest) * 0.85 + punch * 0.3);
    dyn.lathe(head, PR.head, L.h, look.skin, 0);
    if (L.face) {
      var fx = S[12];
      for (var e = -1; e <= 1; e += 2) {
        if (!look.shades) {
          joint(fx, head, 0.93, 1.12, e * 0.34, 0, 0, 0);
          dyn.lathe(fx, PR.eye, L.x, look.white, 0);
          joint(fx, head, 1.0, 1.12, e * 0.34, 0, 0, 0);
          dyn.lathe(fx, PR.iris, L.x, look.iris, 0);
        }
        joint(fx, head, 0.97, 1.33, e * 0.34, 0, e * 0.12, 0);
        dyn.lathe(fx, PR.brow, L.x, look.hair, 0);
        joint(fx, head, -0.02, 1.05, e * 0.8, 0, 0, 0);
        dyn.lathe(fx, PR.ear, L.x, look.skin, 0);
      }
      dyn.lathe(head, PR.nose, L.x, look.skin, 0);
      joint(fx, head, 0.98, 0.5, 0, 0, 0, 0);
      dyn.lathe(fx, PR.mouth, L.x, look.lips, 0);
      if (look.shades) {
        for (var gs = -1; gs <= 1; gs += 2) {
          joint(fx, head, 1.0, 1.14, gs * 0.34, 0, 0, gs * 0.32);     // turned to follow the face
          dyn.lathe(fx, PR.lens, L.x + 2, SHADE, 0);
        }
        joint(fx, head, 1.07, 1.17, 0, 0, 0, 0);
        dyn.lathe(fx, PR.bridge, 4, SHADE, 0);
      }
    }
    // hair / cap: a cap-shaped shell tilted back so the hairline sits high at the front
    var hs = look.hairStyle, hairM = S[8];
    if (look.hat) {
      joint(hairM, head, -0.12, 1.46, 0, 0.38, 0, 0);
      dyn.lathe(hairM, PR.hairCap, L.h, look.hatCol, 0, 1.06, 1.06);
      joint(hairM, head, 0.72, 2.0, 0, 0.1, 0, 0);
      dyn.lathe(hairM, PR.brim, L.h, look.hatCol, 0);
    } else if (hs !== 4) {
      var big = hs === 5 ? 1.16 : 1;
      joint(hairM, head, -0.12, 1.42 + (big - 1) * 0.6, 0, 0.38, 0, 0);
      dyn.lathe(hairM, PR.hairCap, L.h, look.hair, 0, big, big);
      if (hs === 2) dyn.lathe(head, PR.hairLong, L.t, look.hair, 0);
      if (hs === 3) dyn.lathe(head, PR.bun, L.l, look.hair, 0);
    }

    // arms
    var shZ = (fem ? 1.66 : 1.86) * wd, splay = fem ? 0.1 : 0.07;
    for (var a = -1; a <= 1; a += 2) {
      var isPunch = a > 0 && punch > 0, guard = a < 0 && punch > 0;
      // arms swing against the legs; runners bend the elbows ~90 deg and pump across the body
      var fwdA = -a * legF, amp = lerp(0.32, 0.62 + 0.2 * sp, r);
      var swingA = lerp(0, 0.12, r) * mv + amp * fwdA * (fwdA < 0 ? lerp(0.9, 0.7, r) : 1);
      var elbowA = lerp(0.12, lerp(0.2 + 0.2 * Math.max(0, fwdA), 1.45 + 0.3 * fwdA + 0.15 * sp, r), mv);
      var shR = isPunch ? 1.5 * punch : (guard ? 0.5 : swingA);
      var shX = isPunch ? a * 0.18 * punch : -a * splay + a * 0.22 * r * Math.max(0, fwdA);
      var sh = joint(S[9], chest, 0, 3.68, a * shZ, shR, shX, 0);
      var elR = isPunch ? 0.08 : (guard ? 1.7 : elbowA);
      var el = joint(S[10], sh, 0, -2.95, 0, elR, 0, 0);
      dyn.lathe(sh, PR.upperArm, L.l, look.sleeves === 2 ? look.shirt : look.skin, 0);
      if (look.sleeves === 1) dyn.lathe(sh, PR.sleeve, L.l, look.shirt, 0);
      if (look.sleeves === 2) {
        dyn.lathe(sh, PR.longSleeve, L.l, look.shirt, 0);
        dyn.lathe(el, PR.forearmSleeve, L.l, look.shirt, 0);
      }
      dyn.lathe(el, PR.forearm, L.l, look.skin, 0);
      if (L.hd) {
        var wr = joint(S[11], el, 0, -2.55, 0, isPunch ? 0 : 0.1 + 0.1 * r * mv, 0, 0);
        dyn.lathe(wr, isPunch || guard || r * mv > 0.45 ? PR.fist : PR.hand, L.hd, look.skin, 0);
      }
    }
  };

  return api;
})();
