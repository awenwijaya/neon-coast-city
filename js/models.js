'use strict';
/* NEON COAST CITY - procedural 3D models. Global Models.
   Cars: lofted low-poly bodies per type (compact, sedan, sports, police,
   box truck) built facing +X with +Z to the right, wheels separate so they
   can steer and spin. People: bodies, clothes and hair modelled in Blender
   (js/meshes.js, made by tools/blender), skinned on the CPU every frame into a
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

  // 4x4 helpers on scratch matrices
  var S = [];
  for (var si = 0; si < 16; si++) S.push(GLU.m4());
  function joint(out, parent, tx, ty, tz, rotZ, rotX, rotY) {
    // out = parent * T(tx,ty,tz) * Ry(-rotY) * Rz(rotZ) * Rx(rotX)
    var l = S[15];
    GLU.model(l, tx, ty, tz, rotY || 0, rotZ || 0, rotX || 0, 1);
    return GLU.mul(out, parent, l);
  }

  /* ---- Blender meshes ----
     Pieces are stored in a rest pose (arms down, legs straight) in game units,
     x forward, y up, z to the right, with up to three bones per vertex. */
  var PPL = null, NB = 20, BN = {}, INV = 1 / 1500;
  var SEX = null;
  function loadPeople() {
    var P = MESHES.people, bin = GLU.bin();
    PPL = { m: [{}, {}, {}], f: [{}, {}, {}] };
    P.bones.forEach(function (b, i) { BN[b] = i; });
    NB = P.bones.length;
    for (var sx in PPL) for (var l = 0; l < 3; l++) for (var n in P.mesh[sx][l]) {
      var r = P.mesh[sx][l][n];
      PPL[sx][l][n] = {
        n: r[0], ni: r[1], one: r[2],
        p: new Int16Array(bin, r[3], r[0] * 3), q: new Int8Array(bin, r[4], r[0] * 3),
        s: new Uint8Array(bin, r[5], r[0] * 2), b: new Uint8Array(bin, r[6], r[0] * 3),
        w: new Uint8Array(bin, r[7], r[0] * 3), i: new Uint16Array(bin, r[8], r[1])
      };
    }
    SEX = P.rest;
  }

  // bone matrices of the current person, 12 floats each (3 columns + translation)
  var BM = new Float32Array(24 * 12);
  api.boneMatrices = BM;                 // read by tools/unreal/export.js
  function setBone(i, j, r, wd) {        // joint matrix * translate(-rest joint)
    var o = i * 12, x = -r[0], y = -r[1], z = -r[2] * wd;
    BM[o] = j[0]; BM[o + 1] = j[1]; BM[o + 2] = j[2];
    BM[o + 3] = j[4]; BM[o + 4] = j[5]; BM[o + 5] = j[6];
    BM[o + 6] = j[8]; BM[o + 7] = j[9]; BM[o + 8] = j[10];
    BM[o + 9] = j[0] * x + j[4] * y + j[8] * z + j[12];
    BM[o + 10] = j[1] * x + j[5] * y + j[9] * z + j[13];
    BM[o + 11] = j[2] * x + j[6] * y + j[10] * z + j[14];
  }

  // material per colour slot: skin, lips, hair, eye white, iris, dark, shirt, pants, shoes, sole, hat, trim
  var SLOT_MAT = [21, 21, 24, 23, 23, 23, 22, 22, 22, 22, 22, 22];

  // Skins one piece into the buffer. zs widens the build.
  Dyn.prototype.skin = function (g, pal, zs) {
    if (this.nv + g.n > this.max || this.ni + g.ni > this.maxI) return;
    var v = this.v, I = this.i, base = this.nv, o = base * 12;
    var P = g.p, Q = g.q, S = g.s, B = g.b, W = g.w, M = BM, ks = INV * zs;
    for (var i = 0, a = 0; i < g.n; i++, a += 3, o += 12) {
      var x = P[a] * INV, y = P[a + 1] * INV, z = P[a + 2] * ks, nx = Q[a], ny = Q[a + 1], nz = Q[a + 2];
      var k = B[a] * 12, m0, m1, m2, m3, m4, m5, m6, m7, m8, m9, m10, m11;
      if (i < g.one) {
        m0 = M[k]; m1 = M[k + 1]; m2 = M[k + 2]; m3 = M[k + 3]; m4 = M[k + 4]; m5 = M[k + 5];
        m6 = M[k + 6]; m7 = M[k + 7]; m8 = M[k + 8]; m9 = M[k + 9]; m10 = M[k + 10]; m11 = M[k + 11];
      } else {
        var u = W[a] / 255, k1 = B[a + 1] * 12, u1 = W[a + 1] / 255, k2 = B[a + 2] * 12, u2 = W[a + 2] / 255;
        m0 = M[k] * u + M[k1] * u1 + M[k2] * u2; m1 = M[k + 1] * u + M[k1 + 1] * u1 + M[k2 + 1] * u2;
        m2 = M[k + 2] * u + M[k1 + 2] * u1 + M[k2 + 2] * u2; m3 = M[k + 3] * u + M[k1 + 3] * u1 + M[k2 + 3] * u2;
        m4 = M[k + 4] * u + M[k1 + 4] * u1 + M[k2 + 4] * u2; m5 = M[k + 5] * u + M[k1 + 5] * u1 + M[k2 + 5] * u2;
        m6 = M[k + 6] * u + M[k1 + 6] * u1 + M[k2 + 6] * u2; m7 = M[k + 7] * u + M[k1 + 7] * u1 + M[k2 + 7] * u2;
        m8 = M[k + 8] * u + M[k1 + 8] * u1 + M[k2 + 8] * u2; m9 = M[k + 9] * u + M[k1 + 9] * u1 + M[k2 + 9] * u2;
        m10 = M[k + 10] * u + M[k1 + 10] * u1 + M[k2 + 10] * u2; m11 = M[k + 11] * u + M[k1 + 11] * u1 + M[k2 + 11] * u2;
      }
      v[o] = m0 * x + m3 * y + m6 * z + m9; v[o + 1] = m1 * x + m4 * y + m7 * z + m10; v[o + 2] = m2 * x + m5 * y + m8 * z + m11;
      var wx = m0 * nx + m3 * ny + m6 * nz, wy = m1 * nx + m4 * ny + m7 * nz, wz = m2 * nx + m5 * ny + m8 * nz;
      var il = 1 / (Math.sqrt(wx * wx + wy * wy + wz * wz) || 1);
      v[o + 3] = wx * il; v[o + 4] = wy * il; v[o + 5] = wz * il;
      var sl = S[i * 2], sh = S[i * 2 + 1] * 0.0047059, c = pal[sl];      // 1.2 / 255
      v[o + 6] = 0; v[o + 7] = 0; v[o + 8] = c[0] * sh; v[o + 9] = c[1] * sh; v[o + 10] = c[2] * sh; v[o + 11] = SLOT_MAT[sl];
    }
    for (var j = 0, J = g.i, t = this.ni; j < g.ni; j++) I[t + j] = J[j] + base;
    this.nv += g.n; this.ni += g.ni;
  };

  // The list of pieces a look wears, near to far.
  function wardrobe(k) {
    var w = ['head', 'eyes', 'brows', 'foreArm'];
    if (k.sleeves === 2) w.push('shirtLong');
    else { w.push('upperArm', k.sleeves ? 'tee' : 'tank'); if (!k.sleeves) w.push('chestSkin'); }
    w.push(['pants', 'shorts', 'skirt', 'sarong'][k.bottom]);
    if (k.bottom === 1 || k.bottom === 2) w.push('leg');
    if (k.sandals) w.push('foot', 'sandals'); else w.push('shoes');
    var H = ['hairShort', 'hairCurly', 'hairLong', 'hairBun', null, 'hairBob', 'hairBuzz'][k.hairStyle];
    if (k.hat && (H === 'hairShort' || H === 'hairCurly')) H = 'hairBuzz';
    if (H) w.push(H);
    if (k.hat) w.push(k.hat === 2 ? 'udeng' : 'cap');
    if (k.shades) w.push('shades');
    return w;
  }
  var HEADW = { head: 1, eyes: 1, brows: 1, hairShort: 1, hairCurly: 1, hairLong: 1, hairBun: 1, hairBob: 1, hairBuzz: 1, cap: 1, udeng: 1, shades: 1 };

  var SKIN = ['#dcae8c', '#d3a07a', '#c98e66', '#b9784f', '#a4683f', '#8f5a3a', '#6f4830', '#e2b898'];
  // hair colours; the fair ones only go with fair skin
  var HAIR = ['#16110e', '#1d1612', '#2b1d15', '#3a261a', '#4a3122', '#5a2a1a', '#8a8684', '#8a6238', '#b08d52'];
  function hairFor(skin, r) { return C(HAIR[Math.floor(r() * (skin[0] > 0.8 ? HAIR.length : 5))]); }
  var PANTS = ['#2d3a4f', '#1e1e22', '#c8b48a', '#4b5d73', '#f2f2ee', '#3d4a3a', '#6b4f3a', '#24324a', '#8a9aa8', '#5b2e3b'];
  var SARONG = ['#5b4636', '#7a2f35', '#2f4a63', '#c9a24a', '#3d5a45', '#6a3f63'], KEBAYA = ['#f2f2ee', '#f4e3b5', '#e9b9c4', '#b9d8d0', '#ffffff'];
  var SHOES = ['#f2f2f2', '#1c1c1c', '#7a5a3a', '#2f3e5a', '#d94f4f', '#e8e2d0'];
  var IRIS = ['#3b2616', '#2a1a10', '#4a6b8a', '#4f6b3a', '#6b4a2b'];
  var HATS = ['#1c1c1c', '#c62f3a', '#1f4f8f', '#f2f2ee', '#2f6b4a', '#e8b04a'];

  var SHADE = C('#0e0f12'), WHITE = C('#e4dfd8'), SOLE = C('#ece9e2');
  function pick(a, r) { return a[Math.floor(r() * a.length)]; }

  // hairStyle 0 short, 1 curly, 2 long, 3 bun, 4 bald, 5 bob, 6 buzz cut
  // sleeves 0 tank top, 1 T-shirt, 2 long; bottom 0 pants, 1 shorts, 2 skirt, 3 sarong; hat 1 cap, 2 udeng
  api.look = function (p, shirt) {
    if (p._look) return p._look;
    var r = Math.random, fem = r() < 0.48, h = r();
    var skin = C(pick(SKIN, r)), local = r() < 0.2;                // some are dressed for the temple
    var hairStyle = fem ? (h < 0.4 ? 2 : (h < 0.65 ? 3 : (h < 0.9 ? 5 : 1))) : (h < 0.5 ? 0 : (h < 0.72 ? 6 : (h < 0.92 ? 1 : 4)));
    var bottom = local ? 3 : (fem ? (r() < 0.32 ? 2 : (r() < 0.45 ? 1 : 0)) : (r() < 0.4 ? 1 : 0));
    p._look = {
      fem: fem, skin: skin, lips: lipsOf(skin, fem),
      hair: hairFor(skin, r), hairStyle: hairStyle, iris: C(pick(IRIS, r)),
      pants: C(pick(local ? SARONG : PANTS, r)), shoes: C(pick(SHOES, r)),
      shirt: C(local ? pick(KEBAYA, r) : (shirt || '#888888')), sleeves: local ? 2 : (r() < (fem ? 0.3 : 0.14) ? 0 : (r() < 0.22 ? 2 : 1)),
      bottom: bottom, sandals: local || (bottom && r() < 0.6), hat: fem ? 0 : (local ? 2 : (r() < 0.18 ? 1 : 0)),
      hatCol: C(local ? pick(['#f2f2ee', '#c9a24a', '#8c2f39'], r) : pick(HATS, r)), shades: !local && r() < 0.18,
      wide: fem ? 0.93 + r() * 0.1 : 0.9 + r() * 0.12, tall: fem ? 0.93 + r() * 0.06 : 0.97 + r() * 0.08,
      ph: r() * 6.283
    };
    return p._look;
  };
  function lipsOf(s, fem) { return fem ? [s[0] * 0.84, s[1] * 0.5, s[2] * 0.52] : [s[0] * 0.84, s[1] * 0.66, s[2] * 0.62]; }
  // A player character for multiplayer: the protagonist's build with a shirt
  // in the player's colour and skin / hair / pants picked from a seed string,
  // so every client draws the same person for the same name.
  api.playerVariant = function (seed, shirt) {
    var h = 2166136261;
    var str = String(seed || '');
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    var r = U.makeRNG(h >>> 0), base = api.playerLook;
    var skin = C(pick(SKIN, r));
    var lk = {};
    for (var k in base) lk[k] = base[k];
    lk.skin = skin; lk.lips = lipsOf(skin, false); lk._w = lk._pal = null;
    lk.hair = hairFor(skin, r); lk.pants = C(pick(PANTS, r)); lk.shoes = C(pick(SHOES, r));
    lk.iris = C(pick(IRIS, r));
    lk.hairStyle = [0, 1, 6][Math.floor(r() * 3)];
    lk.hat = r() < 0.3 ? 1 : 0; lk.hatCol = C(pick(HATS, r)); lk.shades = r() < 0.3;
    lk.shirt = C(shirt || '#1fa3a8');
    lk.wide = 0.92 + r() * 0.1; lk.tall = 0.98 + r() * 0.07;
    return lk;
  };
  api.playerLook = (function () {
    var skin = C('#c98e66');
    return {
      fem: false, skin: skin, lips: lipsOf(skin, false),
      hair: C('#16110e'), hairStyle: 0, iris: C('#3b2616'),
      pants: C('#c8b48a'), shoes: C('#f2f2f2'), shirt: C('#1fa3a8'), sleeves: 1, bottom: 0,
      sandals: false, hat: 0, hatCol: C('#1c1c1c'), shades: false, wide: 0.95, tall: 1.03, ph: 0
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
    if (!PPL) loadPeople();
    var s = look.tall, wd = look.wide, fem = look.fem, sx = fem ? 'f' : 'm', R = SEX[sx];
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
    var hipZ = R.thighR[2] * wd;
    for (var side = -1; side <= 1; side += 2) {
      var u = side > 0 ? uR : uR + 0.5, sd = side > 0 ? 'R' : 'L'; u -= Math.floor(u);
      legPath(u, cyc, r, sp, ds);
      var fp = GT.p * mv;
      solveLeg(GT.x * mv, ANKLE_Y + GT.y * mv - HIP_Y - bob);
      var hipA = IK.hip, kneeA = IK.knee;
      var hip = joint(S[1], root, 0, HIP_Y, side * hipZ, hipA, -side * 0.025, 0);
      var kn = joint(S[2], hip, 0, -THIGH, 0, -kneeA, 0, 0);
      var foot = joint(S[3], kn, 0, -SHIN, 0, fp - hipA + kneeA, 0, 0);
      setBone(BN['thigh' + sd], hip, R['thigh' + sd], wd);
      setBone(BN['shin' + sd], kn, R['shin' + sd], wd);
      setBone(BN['foot' + sd], foot, R['foot' + sd], wd);
    }

    // pelvis + torso (counter-twisting while walking, twisting into a punch)
    var hipYaw = -legF * lerp(0.1, 0.11, r), gaitChest = legF * lerp(0.22, 0.26, r);
    var hips = joint(S[4], root, 0, HIP_Y, 0, -lean * 0.45, 0, hipYaw);
    setBone(BN.hips, hips, R.hips, wd);
    var chest = joint(S[5], hips, 0, R.chest[1] - R.hips[1], 0, -lean * 0.55, 0, gaitChest - punch * 0.4);
    setBone(BN.chest, chest, R.chest, wd);
    // neck + head (the head keeps looking ahead)
    var neck = joint(S[6], chest, R.neck[0] - R.chest[0], R.neck[1] - R.chest[1], 0, lean * 0.35, 0, 0);
    setBone(BN.neck, neck, R.neck, wd);
    var head = joint(S[7], neck, R.head[0] - R.neck[0], R.head[1] - R.neck[1], 0, lean * 0.45, 0, -(hipYaw + gaitChest) * 0.85 + punch * 0.3);
    setBone(BN.head, head, R.head, wd);

    // arms
    var splay = fem ? 0.17 : 0.13;
    for (var a = -1; a <= 1; a += 2) {
      var q = a > 0 ? 'R' : 'L', A = R['arm' + q], isPunch = a > 0 && punch > 0, guard = a < 0 && punch > 0;
      // arms swing against the legs; runners bend the elbows ~90 deg and pump across the body
      var fwdA = -a * legF, amp = lerp(0.32, 0.62 + 0.2 * sp, r);
      var swingA = lerp(0, 0.12, r) * mv + amp * fwdA * (fwdA < 0 ? lerp(0.9, 0.7, r) : 1);
      var elbowA = lerp(0.16, lerp(0.2 + 0.2 * Math.max(0, fwdA), 1.45 + 0.3 * fwdA + 0.15 * sp, r), mv);
      var shR = isPunch ? 1.5 * punch : (guard ? 0.5 : swingA);
      var shX = isPunch ? a * 0.18 * punch : -a * splay + a * 0.22 * r * Math.max(0, fwdA);
      var sh = joint(S[9], chest, A[0] - R.chest[0], A[1] - R.chest[1], A[2] * wd, shR, shX, 0);
      var elR = isPunch ? 0.08 : (guard ? 1.7 : elbowA);
      var el = joint(S[10], sh, 0, -2.95, 0, elR, a * splay * 0.75, 0);
      var wr = joint(S[11], el, 0, -2.55, 0, isPunch ? 0 : 0.06 + 0.1 * r * mv, 0, 0);
      setBone(BN['arm' + q], sh, A, wd); setBone(BN['fore' + q], el, R['fore' + q], wd); setBone(BN['hand' + q], wr, R['hand' + q], wd);
      // fingers: loosely curled at rest, a fist when running or punching
      var fist = isPunch || guard ? 1 : sstep((r * mv - 0.2) / 0.5), H = R['hand' + q], F = R['fing' + q], G = R['tips' + q];
      var f1 = joint(S[12], wr, F[0] - H[0], F[1] - H[1], (F[2] - H[2]) * wd, 0, a * lerp(0.22, 1.35, fist), 0);
      var f2 = joint(S[13], f1, G[0] - F[0], G[1] - F[1], (G[2] - F[2]) * wd, 0, a * lerp(0.3, 1.5, fist), 0);
      setBone(BN['fing' + q], f1, F, wd); setBone(BN['tips' + q], f2, G, wd);
    }

    var W = look._w || (look._w = wardrobe(look));
    var pal = look._pal || (look._pal = [look.skin, look.lips, look.hair, WHITE, look.iris, SHADE, look.shirt, look.pants, look.shoes, SOLE, look.hatCol,
                                         [look.pants[0] * 0.45, look.pants[1] * 0.4, look.pants[2] * 0.38]]);
    var set = PPL[sx][pose.lod || 0], hw = 1 + (wd - 1) * 0.4;
    for (var i = 0; i < W.length; i++) { var g = set[W[i]]; if (g) dyn.skin(g, pal, HEADW[W[i]] ? hw : wd); }
  };

  return api;
})();
