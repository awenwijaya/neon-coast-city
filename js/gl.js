'use strict';
/* NEON COAST CITY - tiny WebGL2 toolkit. Global GLU.
   mat4 math (column-major Float32Array), shader programs, textures and an
   interleaved mesh builder. Nothing here touches the DOM at load time.

   World mapping used everywhere in 3D: X = world x (east), Y = up,
   Z = world y (south). 1 world unit = 10 cm (a car is 40 units long). */
var GLU = (function () {
  var api = {};

  /* ---------------- mat4 ---------------- */

  function m4() { var m = new Float32Array(16); m[0] = m[5] = m[10] = m[15] = 1; return m; }
  api.m4 = m4;

  api.identity = function (o) { o.fill(0); o[0] = o[5] = o[10] = o[15] = 1; return o; };

  api.mul = function (o, a, b) {
    var a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3], a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
    var a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11], a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];
    for (var i = 0; i < 4; i++) {
      var b0 = b[i * 4], b1 = b[i * 4 + 1], b2 = b[i * 4 + 2], b3 = b[i * 4 + 3];
      o[i * 4] = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
      o[i * 4 + 1] = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
      o[i * 4 + 2] = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
      o[i * 4 + 3] = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;
    }
    return o;
  };

  api.perspective = function (o, fovy, aspect, near, far) {
    var f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
    o.fill(0);
    o[0] = f / aspect; o[5] = f;
    o[10] = (far + near) * nf; o[11] = -1;
    o[14] = 2 * far * near * nf;
    return o;
  };

  api.ortho = function (o, l, r, b, t, n, f) {
    var lr = 1 / (l - r), bt = 1 / (b - t), nf = 1 / (n - f);
    o.fill(0);
    o[0] = -2 * lr; o[5] = -2 * bt; o[10] = 2 * nf; o[15] = 1;
    o[12] = (l + r) * lr; o[13] = (t + b) * bt; o[14] = (f + n) * nf;
    return o;
  };

  api.lookAt = function (o, e, c, up) {
    var zx = e[0] - c[0], zy = e[1] - c[1], zz = e[2] - c[2];
    var l = Math.hypot(zx, zy, zz) || 1; zx /= l; zy /= l; zz /= l;
    var xx = up[1] * zz - up[2] * zy, xy = up[2] * zx - up[0] * zz, xz = up[0] * zy - up[1] * zx;
    l = Math.hypot(xx, xy, xz) || 1; xx /= l; xy /= l; xz /= l;
    var yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
    o[0] = xx; o[1] = yx; o[2] = zx; o[3] = 0;
    o[4] = xy; o[5] = yy; o[6] = zy; o[7] = 0;
    o[8] = xz; o[9] = yz; o[10] = zz; o[11] = 0;
    o[12] = -(xx * e[0] + xy * e[1] + xz * e[2]);
    o[13] = -(yx * e[0] + yy * e[1] + yz * e[2]);
    o[14] = -(zx * e[0] + zy * e[1] + zz * e[2]);
    o[15] = 1;
    return o;
  };

  api.invert = function (o, a) {
    var a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3], a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
    var a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11], a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];
    var b00 = a00 * a11 - a01 * a10, b01 = a00 * a12 - a02 * a10, b02 = a00 * a13 - a03 * a10;
    var b03 = a01 * a12 - a02 * a11, b04 = a01 * a13 - a03 * a11, b05 = a02 * a13 - a03 * a12;
    var b06 = a20 * a31 - a21 * a30, b07 = a20 * a32 - a22 * a30, b08 = a20 * a33 - a23 * a30;
    var b09 = a21 * a32 - a22 * a31, b10 = a21 * a33 - a23 * a31, b11 = a22 * a33 - a23 * a32;
    var det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
    if (!det) return api.identity(o);
    det = 1 / det;
    o[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det;
    o[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
    o[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det;
    o[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
    o[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det;
    o[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
    o[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det;
    o[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
    o[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det;
    o[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
    o[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det;
    o[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
    o[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det;
    o[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
    o[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det;
    o[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
    return o;
  };

  // Model matrix: translate(x,y,z) * Ry(-heading) * Rz(pitch) * Rx(roll) * scale(s).
  // heading uses the 2D game convention (0 = +x/east, +PI/2 = +y/south), so a
  // mesh built facing +X in local space faces the car's heading in the world.
  api.model = function (o, x, y, z, heading, pitch, roll, s) {
    var cy = Math.cos(-heading), sy = Math.sin(-heading);
    var cp = Math.cos(pitch || 0), sp = Math.sin(pitch || 0);
    var cr = Math.cos(roll || 0), sr = Math.sin(roll || 0);
    s = s || 1;
    // R = Ry * Rz * Rx
    var r00 = cy * cp, r01 = cy * -sp * cr + sy * sr, r02 = cy * -sp * -sr + sy * cr;
    var r10 = sp, r11 = cp * cr, r12 = cp * -sr;
    var r20 = -sy * cp, r21 = -sy * -sp * cr + cy * sr, r22 = -sy * -sp * -sr + cy * cr;
    o[0] = r00 * s; o[1] = r10 * s; o[2] = r20 * s; o[3] = 0;
    o[4] = r01 * s; o[5] = r11 * s; o[6] = r21 * s; o[7] = 0;
    o[8] = r02 * s; o[9] = r12 * s; o[10] = r22 * s; o[11] = 0;
    o[12] = x; o[13] = y; o[14] = z; o[15] = 1;
    return o;
  };

  api.transformPoint = function (m, x, y, z, out) {
    var w = m[3] * x + m[7] * y + m[11] * z + m[15];
    out[0] = (m[0] * x + m[4] * y + m[8] * z + m[12]) / w;
    out[1] = (m[1] * x + m[5] * y + m[9] * z + m[13]) / w;
    out[2] = (m[2] * x + m[6] * y + m[10] * z + m[14]) / w;
    out[3] = w;
    return out;
  };

  /* ---------------- shaders ---------------- */

  function compile(gl, type, src, name) {
    var s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      var log = gl.getShaderInfoLog(s);
      var lines = src.split('\n').map(function (l, i) { return (i + 1) + ': ' + l; }).join('\n');
      throw new Error('shader ' + name + ' failed:\n' + log + '\n' + lines);
    }
    return s;
  }

  // Returns { prog, u: {uniformName: location}, a: attribute locations fixed by layout }.
  api.program = function (gl, vs, fs, name) {
    var p = gl.createProgram();
    gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vs, name + '.vs'));
    gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs, name + '.fs'));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('link ' + name + ': ' + gl.getProgramInfoLog(p));
    var u = {};
    var n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (var i = 0; i < n; i++) {
      var info = gl.getActiveUniform(p, i);
      var nm = info.name.replace(/\[0\]$/, '');
      u[nm] = gl.getUniformLocation(p, info.name);
    }
    return { prog: p, u: u, name: name };
  };

  /* ---------------- textures ---------------- */

  var aniso = null, maxAniso = 1;
  api.initExt = function (gl) {
    aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    if (aniso) maxAniso = gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT);
  };

  // opts: { repeat: true|false|'x', mips: true, aniso: n, nearest: false }
  api.texture = function (gl, src, opts, tex) {
    opts = opts || {};
    tex = tex || gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    var mips = opts.mips !== false;
    if (mips) gl.generateMipmap(gl.TEXTURE_2D);
    var wrapS = opts.repeat === true || opts.repeat === 'x' ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    var wrapT = opts.repeat === true || opts.repeat === 'y' ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrapS);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrapT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, opts.nearest ? gl.NEAREST : (mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, opts.nearest ? gl.NEAREST : gl.LINEAR);
    if (aniso && mips) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(maxAniso, opts.aniso || 8));
    return tex;
  };

  /* ---------------- mesh builder ---------------- */
  // Vertex layout (12 floats): pos3, normal3, uv2, color3, material1.

  var STRIDE = 12;
  api.STRIDE = STRIDE;

  function Mesh() { this.v = []; this.i = []; this.n = 0; }
  api.Mesh = Mesh;

  Mesh.prototype.vert = function (x, y, z, nx, ny, nz, u, v, c, m) {
    this.v.push(x, y, z, nx, ny, nz, u, v, c[0], c[1], c[2], m);
    return this.n++;
  };

  // Quad a-b-c-d (counter-clockwise seen from the front). uv: [u0,v0,u1,v1] or
  // an array of 4 [u,v] pairs. Normal is computed from the corners.
  Mesh.prototype.quad = function (a, b, c, d, col, mat, uv) {
    var ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    var vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    var nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    var l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    var t;
    if (!uv) t = [[0, 0], [1, 0], [1, 1], [0, 1]];
    else if (uv.length === 4 && typeof uv[0] === 'number') t = [[uv[0], uv[1]], [uv[2], uv[1]], [uv[2], uv[3]], [uv[0], uv[3]]];
    else t = uv;
    var i0 = this.vert(a[0], a[1], a[2], nx, ny, nz, t[0][0], t[0][1], col, mat);
    this.vert(b[0], b[1], b[2], nx, ny, nz, t[1][0], t[1][1], col, mat);
    this.vert(c[0], c[1], c[2], nx, ny, nz, t[2][0], t[2][1], col, mat);
    this.vert(d[0], d[1], d[2], nx, ny, nz, t[3][0], t[3][1], col, mat);
    this.i.push(i0, i0 + 1, i0 + 2, i0, i0 + 2, i0 + 3);
  };

  Mesh.prototype.tri = function (a, b, c, col, mat, uv) {
    var ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    var vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    var nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    var l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    var t = uv || [[0, 0], [1, 0], [0.5, 1]];
    var i0 = this.vert(a[0], a[1], a[2], nx, ny, nz, t[0][0], t[0][1], col, mat);
    this.vert(b[0], b[1], b[2], nx, ny, nz, t[1][0], t[1][1], col, mat);
    this.vert(c[0], c[1], c[2], nx, ny, nz, t[2][0], t[2][1], col, mat);
    this.i.push(i0, i0 + 1, i0 + 2);
  };

  // Axis-aligned box. faces bitmask: 1 -X, 2 +X, 4 -Y, 8 +Y, 16 -Z, 32 +Z (default all but bottom).
  // uvScale > 0 gives world-scaled UVs (units per texture repeat).
  Mesh.prototype.box = function (x0, y0, z0, x1, y1, z1, col, mat, faces, uvScale) {
    if (faces === undefined) faces = 63 & ~4;
    var k = uvScale ? 1 / uvScale : 0;
    function uv(a, b, c, d) { return k ? [a * k, b * k, c * k, d * k] : null; }
    if (faces & 32) this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], col, mat, uv(x0, y0, x1, y1));
    if (faces & 16) this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], col, mat, uv(x1, y0, x0, y1));
    if (faces & 2) this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], col, mat, uv(z1, y0, z0, y1));
    if (faces & 1) this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], col, mat, uv(z0, y0, z1, y1));
    if (faces & 8) this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], col, mat, uv(x0, z1, x1, z0));
    if (faces & 4) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], col, mat, uv(x0, z0, x1, z1));
  };

  // Vertical cylinder / cone frustum around (cx,cz). caps: 1 bottom, 2 top.
  Mesh.prototype.cyl = function (cx, cz, y0, y1, r0, r1, seg, col, mat, caps, colTop) {
    var i, a0, a1;
    for (i = 0; i < seg; i++) {
      a0 = i / seg * Math.PI * 2; a1 = (i + 1) / seg * Math.PI * 2;
      var c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
      var slope = (r0 - r1) / Math.max(0.001, y1 - y0);
      var b = this.n;
      var nl0 = Math.hypot(1, slope), nl1 = nl0;
      this.vert(cx + c0 * r0, y0, cz + s0 * r0, c0 / nl0, slope / nl0, s0 / nl0, i / seg, 0, col, mat);
      this.vert(cx + c1 * r0, y0, cz + s1 * r0, c1 / nl1, slope / nl1, s1 / nl1, (i + 1) / seg, 0, col, mat);
      this.vert(cx + c1 * r1, y1, cz + s1 * r1, c1 / nl1, slope / nl1, s1 / nl1, (i + 1) / seg, 1, colTop || col, mat);
      this.vert(cx + c0 * r1, y1, cz + s0 * r1, c0 / nl0, slope / nl0, s0 / nl0, i / seg, 1, colTop || col, mat);
      this.i.push(b, b + 2, b + 1, b, b + 3, b + 2);
    }
    if (caps & 2 && r1 > 0) {
      var ct = this.vert(cx, y1, cz, 0, 1, 0, 0.5, 0.5, colTop || col, mat);
      for (i = 0; i < seg; i++) {
        a0 = i / seg * Math.PI * 2; a1 = (i + 1) / seg * Math.PI * 2;
        var p0 = this.vert(cx + Math.cos(a0) * r1, y1, cz + Math.sin(a0) * r1, 0, 1, 0, 0, 0, colTop || col, mat);
        var p1 = this.vert(cx + Math.cos(a1) * r1, y1, cz + Math.sin(a1) * r1, 0, 1, 0, 0, 0, colTop || col, mat);
        this.i.push(ct, p1, p0);
      }
    }
    if (caps & 1 && r0 > 0) {
      var cb = this.vert(cx, y0, cz, 0, -1, 0, 0.5, 0.5, col, mat);
      for (i = 0; i < seg; i++) {
        a0 = i / seg * Math.PI * 2; a1 = (i + 1) / seg * Math.PI * 2;
        var q0 = this.vert(cx + Math.cos(a0) * r0, y0, cz + Math.sin(a0) * r0, 0, -1, 0, 0, 0, col, mat);
        var q1 = this.vert(cx + Math.cos(a1) * r0, y0, cz + Math.sin(a1) * r0, 0, -1, 0, 0, 0, col, mat);
        this.i.push(cb, q0, q1);
      }
    }
  };

  // Appends another mesh transformed by a model matrix (rotation + uniform scale).
  Mesh.prototype.append = function (src, m) {
    var base = this.n, v = src.v, o = [0, 0, 0, 0];
    for (var i = 0; i < v.length; i += STRIDE) {
      var x = v[i], y = v[i + 1], z = v[i + 2];
      var nx = v[i + 3], ny = v[i + 4], nz = v[i + 5];
      var px = m[0] * x + m[4] * y + m[8] * z + m[12];
      var py = m[1] * x + m[5] * y + m[9] * z + m[13];
      var pz = m[2] * x + m[6] * y + m[10] * z + m[14];
      var qx = m[0] * nx + m[4] * ny + m[8] * nz;
      var qy = m[1] * nx + m[5] * ny + m[9] * nz;
      var qz = m[2] * nx + m[6] * ny + m[10] * nz;
      var l = Math.hypot(qx, qy, qz) || 1;
      this.v.push(px, py, pz, qx / l, qy / l, qz / l, v[i + 6], v[i + 7], v[i + 8], v[i + 9], v[i + 10], v[i + 11]);
    }
    for (var j = 0; j < src.i.length; j++) this.i.push(src.i[j] + base);
    this.n += src.n;
    return o;
  };

  // Uploads a mesh into a VAO. Returns { vao, count, vbo, ibo }.
  api.upload = function (gl, mesh, dynamic) {
    var vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    var vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(mesh.v), dynamic ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
    var ibo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(mesh.i), dynamic ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
    api.layout(gl);
    gl.bindVertexArray(null);
    return { vao: vao, count: mesh.i.length, vbo: vbo, ibo: ibo };
  };

  api.layout = function (gl) {
    var S = STRIDE * 4;
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, S, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, S, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, S, 24);
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 3, gl.FLOAT, false, S, 32);
    gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 1, gl.FLOAT, false, S, 44);
  };

  // The binary part of js/meshes.js as one ArrayBuffer (decoded once).
  var binBuf = null;
  api.bin = function () {
    if (binBuf) return binBuf;
    var t = atob(MESHES.bin), u = new Uint8Array(t.length);
    for (var i = 0; i < t.length; i++) u[i] = t.charCodeAt(i);
    MESHES.bin = null;
    return (binBuf = u.buffer);
  };

  // Uploads a mesh of the building kit for instanced drawing. Instance layout
  // (12 floats): x y z scale | cos sin pitch length | r g b seed.
  api.KSTRIDE = 12;
  api.uploadKit = function (gl, r) {
    var bin = api.bin(), n = r[0], vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    function buf(data, loc, size, type, norm, stride, off) {
      if (data) { gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); }
      gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, type, norm, stride, off);
    }
    buf(new Int16Array(bin, r[2], n * 3), 0, 3, gl.SHORT, false, 6, 0);
    buf(new Int8Array(bin, r[3], n * 3), 1, 3, gl.BYTE, true, 3, 0);
    buf(new Uint8Array(bin, r[4], n * 6), 2, 2, gl.UNSIGNED_BYTE, true, 6, 0);
    buf(null, 3, 3, gl.UNSIGNED_BYTE, true, 6, 2);
    buf(null, 4, 1, gl.UNSIGNED_BYTE, false, 6, 5);
    var ib = gl.createBuffer(), S = api.KSTRIDE * 4;
    gl.bindBuffer(gl.ARRAY_BUFFER, ib);
    for (var k = 0; k < 3; k++) { gl.enableVertexAttribArray(5 + k); gl.vertexAttribPointer(5 + k, 4, gl.FLOAT, false, S, k * 16); gl.vertexAttribDivisor(5 + k, 1); }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(bin, r[5], r[1]), gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    var P = new Int16Array(bin, r[2], n * 3), rad = 0;
    for (var i = 0; i < n * 3; i += 3) rad = Math.max(rad, P[i] * P[i] + P[i + 1] * P[i + 1] + P[i + 2] * P[i + 2]);
    return { vao: vao, count: r[1], ib: ib, rad: Math.sqrt(rad) / 300 };
  };

  // Hex '#rrggbb' -> [r,g,b] in 0..1 (cached).
  var colCache = {};
  api.col = function (hex, f) {
    var k = hex + (f || '');
    var c = colCache[k];
    if (c) return c;
    var n = parseInt(hex.slice(1), 16);
    f = f || 1;
    c = [((n >> 16) & 255) / 255 * f, ((n >> 8) & 255) / 255 * f, (n & 255) / 255 * f];
    colCache[k] = c;
    return c;
  };

  return api;
})();
