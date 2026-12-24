'use strict';
/* NEON COAST CITY - WebGL2 third-person renderer. Global Render.
   Passes per frame:
     1. shadow map (sun / moon, 2048, orthographic box around the camera target)
     2. HDR scene into a multisampled buffer: sky, city batches (frustum-culled
        per sector), terrain, ground (high-res chunk textures near the camera,
        one low-res map beyond), cars, people, water, decals, markers,
        particles and light glows
     3. bloom (3 blurred mips) + ACES tone map + grade + vignette
   Split screen: passes 1-2 run once per view into its own part of the frame
   (each with its camera, frustum, ground chunks and lights); people and car
   poses are built once, bloom runs once and the composite runs per view (so
   each half has its own vignette, hurt flash and desaturation).
   Nothing touches WebGL or the DOM until init(). */
var Render = (function () {
  var api = {};
  var gl = null, canvas = null, ready = false, failed = false;
  var cssW = 2, cssH = 2, dpr = 1, rscale = 1, RW = 2, RH = 2, maxScale = 1.5;
  var time = 0;
  var P = {}, TX = {}, FB = {};
  var hdr = false, samples = 4;
  var city = [], ground = null, terrain = null;
  var carGL = {}, wheelGL = null, chevGL = null, markGL = null, waterGL = null;
  var dynP = null, dynGL = null, sprGL = null, decGL = null;
  var lights = null;
  var SHADOW = 2048;
  var ww = 7168, wh = 6528, shoreTex = null;
  var M = {};
  var frameMs = 16, slowT = 0, fastT = 0, graceT = 4, capScale = 1, capT = 0;
  var NEAR_FADE = 26, DYN_MAX = 160000, cpuMs = 0;

  /* ---------------- lighting ---------------- */

  // [tod, sun rgb, zenith, horizon, ambient, night, fog mult, exposure]
  var KEYS = [
    [0.000, [0, 0, 0], [0.004, 0.006, 0.016], [0.022, 0.03, 0.06], [0.035, 0.045, 0.08], 1, 1.0, 2.1],
    [0.205, [0, 0, 0], [0.006, 0.009, 0.024], [0.04, 0.04, 0.075], [0.04, 0.05, 0.085], 1, 1.0, 2.0],
    [0.240, [0.5, 0.16, 0.08], [0.05, 0.07, 0.16], [0.6, 0.32, 0.22], [0.1, 0.1, 0.14], 0.75, 1.25, 1.45],
    [0.270, [1.9, 1.0, 0.58], [0.12, 0.2, 0.4], [0.95, 0.66, 0.46], [0.2, 0.2, 0.24], 0.22, 1.35, 1.05],
    [0.320, [2.6, 2.2, 1.7], [0.13, 0.3, 0.68], [0.65, 0.72, 0.82], [0.3, 0.33, 0.4], 0, 1.0, 0.86],
    [0.500, [3.1, 2.95, 2.7], [0.09, 0.25, 0.68], [0.55, 0.68, 0.86], [0.33, 0.38, 0.48], 0, 0.85, 0.8],
    [0.640, [3.0, 2.6, 2.05], [0.11, 0.27, 0.66], [0.66, 0.7, 0.76], [0.32, 0.34, 0.4], 0, 0.95, 0.82],
    [0.700, [2.7, 1.65, 0.9], [0.14, 0.22, 0.48], [1.0, 0.64, 0.4], [0.28, 0.24, 0.26], 0.08, 1.3, 0.9],
    [0.740, [1.5, 0.6, 0.25], [0.09, 0.11, 0.28], [1.0, 0.42, 0.22], [0.2, 0.15, 0.19], 0.45, 1.4, 1.08],
    [0.770, [0.3, 0.07, 0.03], [0.035, 0.045, 0.13], [0.42, 0.2, 0.26], [0.1, 0.09, 0.15], 0.8, 1.2, 1.45],
    [0.810, [0, 0, 0], [0.008, 0.012, 0.04], [0.07, 0.06, 0.12], [0.05, 0.055, 0.1], 1, 1.0, 1.85],
    [1.000, [0, 0, 0], [0.004, 0.006, 0.016], [0.022, 0.03, 0.06], [0.035, 0.045, 0.08], 1, 1.0, 2.1]
  ];
  var MOON = (function () { var v = [0.22, 0.45, 0.86], l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l]; })();

  var Lt = {
    tod: 0, sun: 0, emis: 0, haze: 0, tint: [255, 255, 255],
    sunDir: [0, 1, 0], skySun: [0, 0, 0], keyDir: [0, 1, 0], keyCol: [0, 0, 0],
    zen: [0, 0, 0], hor: [0, 0, 0], amb: [0, 0, 0], night: 0, fogD: 0, expo: 1, litFrac: 0.5
  };
  function lerp3(o, a, b, t) { o[0] = a[0] + (b[0] - a[0]) * t; o[1] = a[1] + (b[1] - a[1]) * t; o[2] = a[2] + (b[2] - a[2]) * t; }
  function lightOf(tod) { return 0.5 - 0.5 * Math.cos(tod * Math.PI * 2); }
  api.lightOf = lightOf;

  function computeLight(tod) {
    tod = ((tod % 1) + 1) % 1;
    var a = KEYS[0], b = KEYS[1];
    for (var i = 0; i < KEYS.length - 1; i++) {
      if (tod >= KEYS[i][0] && tod <= KEYS[i + 1][0]) { a = KEYS[i]; b = KEYS[i + 1]; break; }
    }
    var t = (tod - a[0]) / Math.max(1e-6, b[0] - a[0]);
    t = t * t * (3 - 2 * t);
    lerp3(Lt.skySun, a[1], b[1], t);
    lerp3(Lt.zen, a[2], b[2], t);
    lerp3(Lt.hor, a[3], b[3], t);
    lerp3(Lt.amb, a[4], b[4], t);
    Lt.night = a[5] + (b[5] - a[5]) * t;
    Lt.fogD = (a[6] + (b[6] - a[6]) * t) / 5200;
    Lt.expo = a[7] + (b[7] - a[7]) * t;
    Lt.tod = tod;
    // sun path: rises in the east, passes over the ocean (south), sets in the west
    var th = (tod - 0.235) / 0.54 * Math.PI;
    var st = Math.sin(th);
    var thc = Math.max(0, Math.min(Math.PI, th));
    var e = Math.max(-0.2, st) * 1.1;
    var hx = Math.cos(thc), hz = 0.5 * Math.sin(thc), hl = Math.hypot(hx, hz) || 1;
    Lt.sunDir[0] = hx / hl * Math.cos(e); Lt.sunDir[1] = Math.sin(e); Lt.sunDir[2] = hz / hl * Math.cos(e);
    var moonF = Math.max(0, Math.min(1, -st * 5));
    var sunF = st > 0 ? Math.min(1, st / 0.06) : 0;
    var kd = st > 0 ? Lt.sunDir : MOON;
    Lt.keyDir[0] = kd[0]; Lt.keyDir[1] = kd[1]; Lt.keyDir[2] = kd[2];
    Lt.keyCol[0] = Lt.skySun[0] * sunF + 0.12 * moonF;
    Lt.keyCol[1] = Lt.skySun[1] * sunF + 0.15 * moonF;
    Lt.keyCol[2] = Lt.skySun[2] * sunF + 0.26 * moonF;
    Lt.sun = Math.min(1, Lt.skySun[1] / 2.5);
    Lt.emis = Lt.night;
    var hr = tod * 24;
    Lt.litFrac = hr > 17 || hr < 1 ? 0.55 : (hr < 5 ? 0.55 - (hr - 1) * 0.07 : 0.3);
    // legacy fields (2D-era helpers)
    Lt.tint[0] = Math.min(255, 60 + 200 * Lt.sun); Lt.tint[1] = Lt.tint[0]; Lt.tint[2] = Math.min(255, 110 + 150 * Lt.sun);
  }
  api.getLight = function () { return Lt; };

  /* ---------------- GL helpers ---------------- */

  function use(p) { gl.useProgram(p.prog); return p; }
  function u1f(p, n, v) { var l = p.u[n]; if (l) gl.uniform1f(l, v); }
  function u1i(p, n, v) { var l = p.u[n]; if (l) gl.uniform1i(l, v); }
  function u2f(p, n, a, b) { var l = p.u[n]; if (l) gl.uniform2f(l, a, b); }
  function u3v(p, n, v) { var l = p.u[n]; if (l) gl.uniform3fv(l, v); }
  function u4f(p, n, a, b, c, d) { var l = p.u[n]; if (l) gl.uniform4f(l, a, b, c, d); }
  function uM(p, n, m) { var l = p.u[n]; if (l) gl.uniformMatrix4fv(l, false, m); }
  function bindTex(unit, tex) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex); }

  function makeTex(w, h, internal, format, type) {
    var t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }
  function fboTex(tex) {
    var f = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return f;
  }

  /* ---------------- framebuffers ---------------- */

  function freeFB() {
    if (!FB.ms) return;
    gl.deleteFramebuffer(FB.ms); gl.deleteRenderbuffer(FB.msCol); gl.deleteRenderbuffer(FB.msDep);
    if (FB.res) { gl.deleteFramebuffer(FB.res); gl.deleteTexture(FB.resTex); }
    for (var i = 0; FB.bl && i < FB.bl.length; i++) { gl.deleteFramebuffer(FB.bl[i].f); gl.deleteTexture(FB.bl[i].t); }
    FB.ms = null; FB.res = null; FB.bl = null;
  }

  function buildFB() {
    freeFB();
    var colFmt = hdr ? gl.RGBA16F : gl.RGBA8;
    FB.ms = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, FB.ms);
    FB.msCol = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, FB.msCol);
    if (samples > 1) gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, colFmt, RW, RH);
    else gl.renderbufferStorage(gl.RENDERBUFFER, colFmt, RW, RH);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, FB.msCol);
    FB.msDep = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, FB.msDep);
    if (samples > 1) gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.DEPTH_COMPONENT24, RW, RH);
    else gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, RW, RH);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, FB.msDep);
    var ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    if (!ok && (hdr || samples > 1)) {
      if (hdr) hdr = false; else samples = 0;     // fall back: 8-bit colour, then no MSAA
      return buildFB();
    }
    var tf = hdr ? gl.RGBA16F : gl.RGBA8, tt = hdr ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;
    FB.resTex = makeTex(RW, RH, tf, gl.RGBA, tt);
    FB.res = fboTex(FB.resTex);
    FB.bl = [];
    var w = RW, h = RH;
    for (var i = 0; i < 3; i++) {
      w = Math.max(1, w >> 1); h = Math.max(1, h >> 1);
      for (var k = 0; k < 2; k++) {
        var t = makeTex(w, h, tf, gl.RGBA, tt);
        FB.bl.push({ t: t, f: fboTex(t), w: w, h: h });
      }
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  function buildShadow() {
    TX.shadow = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, TX.shadow);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SHADOW, SHADOW);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
    FB.shadow = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, FB.shadow);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, TX.shadow, 0);
    gl.drawBuffers([gl.NONE]);
    gl.readBuffer(gl.NONE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /* ---------------- textures ---------------- */

  function buildTextures() {
    var t = function (src, o) { return GLU.texture(gl, src, o); };
    TX.white = t(Tex3D.white, { mips: false });
    TX.fac = {};
    for (var st in Tex3D.facades) {
      var f = Tex3D.facades[st];
      TX.fac[st] = {
        up: t(f.up, { repeat: true, aniso: 12 }), upE: t(f.upE, { repeat: true }),
        gr: t(f.gr, { repeat: 'x', aniso: 12 }), grE: t(f.grE, { repeat: 'x' })
      };
    }
    TX.mat = {};
    for (var k in Gfx.mat) TX.mat[k] = t(Gfx.mat[k], { repeat: true, aniso: 12 });
    TX.bark = t(Tex3D.bark, { repeat: true });
    TX.frond = t(Tex3D.frond, {});
    TX.leaves = t(Tex3D.leaves, { repeat: true });
    TX.helipad = t(Tex3D.helipad, {});
    TX.signs = t(Tex3D.signs, {});
    TX.glow = t(Tex3D.glow, {});
    TX.puff = t(Tex3D.puff, {});
    TX.far = t(Ground.bakeFar(0.4), { aniso: 16 });
    TX.light = t(Ground.bakeLights(0.25), {});
  }

  /* ---------------- static city ---------------- */

  // Re-orders a batch's triangles into ~1 km sectors with bounding boxes so
  // each can be frustum-culled (geometry outside the city goes in big edge sectors).
  function sectorize(m) {
    var S = 1024, v = m.v, I = m.i, buckets = {}, keys = [];
    for (var t = 0; t < I.length; t += 3) {
      var a = I[t] * 12, b = I[t + 1] * 12, c = I[t + 2] * 12;
      var cx = (v[a] + v[b] + v[c]) / 3, cz = (v[a + 2] + v[b + 2] + v[c + 2]) / 3;
      var sx = Math.max(-2, Math.min(8, Math.floor(cx / S))), sz = Math.max(-2, Math.min(8, Math.floor(cz / S)));
      var key = (sx + 2) * 16 + (sz + 2);
      var bk = buckets[key];
      if (!bk) { bk = buckets[key] = { idx: [], min: [1e9, 1e9, 1e9], max: [-1e9, -1e9, -1e9] }; keys.push(key); }
      bk.idx.push(I[t], I[t + 1], I[t + 2]);
      for (var q = 0; q < 3; q++) {
        var o = I[t + q] * 12;
        for (var d = 0; d < 3; d++) {
          var val = v[o + d];
          if (val < bk.min[d]) bk.min[d] = val;
          if (val > bk.max[d]) bk.max[d] = val;
        }
      }
    }
    var all = [], out = [];
    for (var i = 0; i < keys.length; i++) {
      var B = buckets[keys[i]];
      out.push({ start: all.length, count: B.idx.length, min: B.min, max: B.max });
      for (var j = 0; j < B.idx.length; j++) all.push(B.idx[j]);
    }
    m.i = all;
    return out;
  }

  function batchInfo(name) {
    var p = name.split(':');
    if (p[0] === 'fac') {
      var f = Tex3D.facades[p[1]], up = p[2] === 'up', tx = TX.fac[p[1]];
      return { mode: 1, tex: up ? tx.up : tx.gr, texE: up ? tx.upE : tx.grE, grid: up ? f.grid : f.ggrid, cull: true };
    }
    if (p[0] === 'roof') return { mode: 0, tex: TX.mat[p[1]] || TX.white, cull: true };
    switch (name) {
      case 'bark': return { mode: 0, tex: TX.bark, cull: true, fade: true };
      case 'frond': return { mode: 0, tex: TX.frond, cull: false, alpha: true, fade: true };
      case 'leaves': return { mode: 0, tex: TX.leaves, cull: false, alpha: true, fade: true };
      case 'helipad': return { mode: 0, tex: TX.helipad, cull: false, alpha: true, noShadow: true };
      case 'signs': return { mode: 0, tex: TX.signs, cull: false, noShadow: true, fade: true };
      case 'terrain': return { mode: 3, tex: TX.mat.concrete || TX.white, cull: false };
    }
    return { mode: 0, tex: TX.white, cull: false, fade: true };     // 'plain' street furniture
  }

  // small ornaments are not drawn beyond these distances
  var KIT_FAR = { ridge: 2600, eave: 1500, celedu: 2200, band: 2600, dish: 1400, acBig: 1800, coping: 2600, awning: 3200 };
  var KIT_NEAR = 640, kitParts = [], kitTris = 0;
  function buildCity() {
    var res = City3D.build();
    lights = res.lights;
    city = [];
    var order = Object.keys(res.batches).sort(function (a, b) {
      return (batchInfo(a).alpha ? 1 : 0) - (batchInfo(b).alpha ? 1 : 0);   // opaque first
    });
    for (var i = 0; i < order.length; i++) {
      var name = order[i], m = res.batches[name];
      if (!m || !m.i.length) continue;
      var info = batchInfo(name);
      var sectors = name === 'terrain' ? null : sectorize(m);
      var up = GLU.upload(gl, m);
      if (name === 'terrain') terrain = { gl: up, info: info };
      else city.push({ name: name, gl: up, info: info, sectors: sectors });
      res.batches[name] = null;
    }
    // Blender building kit: every part drawn instanced, two levels of detail
    kitParts = [];
    for (var kn in res.kit) {
      var rec = MESHES.kit[kn], d = new Float32Array(res.kit[kn]);
      if (!rec) throw new Error('kit part missing: ' + kn);
      kitParts.push({ name: kn, d: d, n: d.length / GLU.KSTRIDE, lod: [GLU.uploadKit(gl, rec[0]), GLU.uploadKit(gl, rec[1])],
                      buf: [new Float32Array(d.length), new Float32Array(d.length)], cnt: [0, 0], far: KIT_FAR[kn] || 1e9 });
    }
    var g = res.ground;
    ground = { gl: GLU.upload(gl, g.mesh), ranges: g.ranges, count: g.mesh.i.length };
  }

  /* ---------------- models + dynamic buffers ---------------- */

  var QUADS = 6000, quadIBO = null;
  function quadIndexBuffer() {
    var I = new Uint32Array(QUADS * 6);
    for (var q = 0; q < QUADS; q++) {
      var b = q * 4, o = q * 6;
      I[o] = b; I[o + 1] = b + 1; I[o + 2] = b + 2; I[o + 3] = b; I[o + 4] = b + 2; I[o + 5] = b + 3;
    }
    quadIBO = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, quadIBO);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, I, gl.STATIC_DRAW);
  }

  function dynVAO(floats, ibo) {
    var vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    var vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, floats * 4, gl.DYNAMIC_DRAW);
    if (!ibo) ibo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    GLU.layout(gl);
    gl.bindVertexArray(null);
    return { vao: vao, vbo: vbo, ibo: ibo };
  }

  var sprV = null, decV = null;
  function buildModels() {
    var types = ['compact', 'sedan', 'sports', 'police', 'truck'];
    for (var i = 0; i < types.length; i++) {
      var c = Models.car(types[i]);
      carGL[types[i]] = { gl: GLU.upload(gl, c.body), spec: c };
    }
    wheelGL = GLU.upload(gl, Models.wheel());
    var ch = new GLU.Mesh();
    ch.cyl(0, 0, 0, 12, 0, 8, 4, [1, 1, 1], 9, 2);
    chevGL = GLU.upload(gl, ch);
    var mk = new GLU.Mesh();
    mk.cyl(0, 0, 0, 1, 1, 1, 40, [1, 1, 1], 0, 0);
    markGL = GLU.upload(gl, mk);
    // sea: a fine grid over the island (only cells that touch water) and a coarse ring around it
    var wm = new GLU.Mesh(), L = Ground.WATER_LEVEL, TL = CFG.TILE, SD = World.getShore(), WS = World.getWidth() + 1, C4 = 4;
    function sea(x0, z0, x1, z1) { wm.quad([x0, L, z1], [x1, L, z1], [x1, L, z0], [x0, L, z0], [1, 1, 1], 0); }
    for (var gz = 0; gz < World.getHeight(); gz += C4) for (var gx = 0; gx < World.getWidth(); gx += C4) {
      var wet = false;
      for (var cz = 0; cz <= C4 && !wet; cz++) for (var cx = 0; cx <= C4; cx++) if (SD[(gz + cz) * WS + gx + cx] < 60) { wet = true; break; }
      if (wet) sea(gx * TL, gz * TL, (gx + C4) * TL, (gz + C4) * TL);
    }
    var BX = [-14000, -9000, -4000, 0, ww / 2, ww, ww + 4000, ww + 9000, ww + 14000], BZ = [-14000, -9000, -4000, 0, wh / 2, wh, wh + 4000, wh + 9000, wh + 14000];
    for (gz = 0; gz < 8; gz++) for (gx = 0; gx < 8; gx++) {
      if (BX[gx] >= 0 && BX[gx + 1] <= ww && BZ[gz] >= 0 && BZ[gz + 1] <= wh) continue;
      sea(BX[gx], BZ[gz], BX[gx + 1], BZ[gz + 1]);
    }
    // shore distance for the water shader (depth, foam)
    shoreTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, shoreTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, WS, World.getHeight() + 1, 0, gl.RED, gl.FLOAT, SD);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    waterGL = GLU.upload(gl, wm);
    dynP = new Models.Dyn(DYN_MAX);
    dynGL = dynVAO(DYN_MAX * 12, null);
    quadIndexBuffer();
    sprGL = dynVAO(QUADS * 4 * 12, quadIBO);
    decGL = dynVAO(QUADS * 4 * 12, quadIBO);
    sprV = new Float32Array(QUADS * 4 * 12);
    decV = new Float32Array(QUADS * 4 * 12);
  }

  /* ---------------- programs ---------------- */

  function buildPrograms() {
    P.lit = GLU.program(gl, SH.litVS, SH.litFS, 'lit');
    P.kit = GLU.program(gl, SH.kitVS, SH.litFS, 'kit');
    P.kitShadow = GLU.program(gl, SH.kitShadowVS, SH.shadowFS, 'kitShadow');
    P.shadow = GLU.program(gl, SH.shadowVS, SH.shadowFS, 'shadow');
    P.sky = GLU.program(gl, SH.skyVS, SH.skyFS, 'sky');
    P.water = GLU.program(gl, SH.waterVS, SH.waterFS, 'water');
    P.sprite = GLU.program(gl, SH.spriteVS, SH.spriteFS, 'sprite');
    P.decal = GLU.program(gl, SH.decalVS, SH.decalFS, 'decal');
    P.mark = GLU.program(gl, SH.markVS, SH.markFS, 'mark');
    P.bright = GLU.program(gl, SH.fsVS, SH.brightFS, 'bright');
    P.blur = GLU.program(gl, SH.fsVS, SH.blurFS, 'blur');
    P.down = GLU.program(gl, SH.fsVS, SH.downFS, 'down');
    P.comp = GLU.program(gl, SH.fsVS, SH.compFS, 'comp');
    P.emptyVAO = gl.createVertexArray();
  }

  /* ---------------- init / resize ---------------- */

  function showError(msg) {
    var ld = typeof document !== 'undefined' && document.getElementById('loading');
    if (ld) {
      ld.style.display = 'flex'; ld.style.opacity = '1';
      ld.innerHTML = '<div class="ld-logo">NEON COAST CITY</div><div class="ld-text" style="max-width:640px;text-align:center;line-height:1.6">' + msg + '</div>';
    }
  }

  function init() {
    if (ready || failed) return;
    if (typeof document === 'undefined') return;
    canvas = document.getElementById('game');
    if (!canvas) return;
    try {
      gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false,
                                         premultipliedAlpha: false, powerPreference: 'high-performance' });
    } catch (e) { gl = null; }
    if (!gl) { failed = true; showError('This game needs WebGL 2 (a recent Chrome, Edge, Firefox or Safari).'); return; }
    try {
      GLU.initExt(gl);
      hdr = !!gl.getExtension('EXT_color_buffer_float');
      samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES) || 0);
      ww = World.getWorldW(); wh = World.getWorldH();
      Gfx.init();
      Ground.init();
      Tex3D.init();
      buildPrograms();
      buildTextures();
      buildCity();
      buildModels();
      buildShadow();
      ['V', 'P', 'VP', 'IVP', 'LV', 'LP', 'SVP', 'w', 'wl', 'I'].forEach(function (k) { M[k] = GLU.m4(); });
      ready = true;
      api.resize(cssW, cssH, dpr);
      canvas.addEventListener('webglcontextlost', function (e) { e.preventDefault(); ready = false; showError('Graphics context lost - reload the page.'); });
    } catch (err) {
      failed = true;
      if (typeof console !== 'undefined') console.error(err);
      showError('Graphics failed to start: ' + (err && err.message ? err.message.split('\n')[0] : err));
    }
  }
  api.init = init;

  api.resize = function (w, h, ratio) {
    cssW = w; cssH = h; dpr = ratio || 1;
    if (!gl || failed) return;
    var s = Math.min(dpr, maxScale) * rscale;
    RW = Math.max(2, Math.floor(w * s)); RH = Math.max(2, Math.floor(h * s));
    canvas.width = RW; canvas.height = RH;
    canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
    if (ready) buildFB();
  };

  /* ---------------- frustum ---------------- */

  var planes = new Float32Array(24), splanes = new Float32Array(24);
  function extractPlanes(m, out) {
    for (var i = 0; i < 6; i++) {
      var row = i >> 1, s = (i & 1) ? -1 : 1;
      var a = m[3] + s * m[row], b = m[7] + s * m[4 + row], c = m[11] + s * m[8 + row], d = m[15] + s * m[12 + row];
      var l = Math.hypot(a, b, c) || 1;
      out[i * 4] = a / l; out[i * 4 + 1] = b / l; out[i * 4 + 2] = c / l; out[i * 4 + 3] = d / l;
    }
  }
  function boxVisible(pl, mn, mx) {
    for (var i = 0; i < 6; i++) {
      var a = pl[i * 4], b = pl[i * 4 + 1], c = pl[i * 4 + 2], d = pl[i * 4 + 3];
      var x = a > 0 ? mx[0] : mn[0], y = b > 0 ? mx[1] : mn[1], z = c > 0 ? mx[2] : mn[2];
      if (a * x + b * y + c * z + d < 0) return false;
    }
    return true;
  }
  function sphereVisible(pl, x, y, z, r) {
    for (var i = 0; i < 6; i++) {
      if (pl[i * 4] * x + pl[i * 4 + 1] * y + pl[i * 4 + 2] * z + pl[i * 4 + 3] < -r) return false;
    }
    return true;
  }
  // World (x, y = map y) inside the last rendered view?
  api.inView = function (x, y, h, r) { return ready ? sphereVisible(planes, x, h || 10, y, r || 30) : false; };
  // ... inside the view last drawn for this camera (split screen keeps one frustum per camera)
  api.inViewOf = function (cam, x, y, h, r) {
    if (!ready) return false;
    return sphereVisible(cam && cam._planes ? cam._planes : planes, x, h || 10, y, r || 30);
  };

  /* ---------------- views ---------------- */

  var VIEWS = [], nViews = 0, FULL = [0, 0, 1, 1], UP = [0, 1, 0];
  function viewSlot(i) {
    return VIEWS[i] || (VIEWS[i] = {
      V: GLU.m4(), P: GLU.m4(), VP: GLU.m4(), IVP: GLU.m4(), planes: new Float32Array(24),
      eye: [0, 0, 0], at: [0, 0, 0], R: [1, 0, 0], U: [0, 1, 0], F: [0, 0, -1],
      need: [], px: [0, 0, 2, 2], fov: 1
    });
  }
  // rect: [x, y, w, h] as fractions of the screen, y from the top.
  function setupView(v, cam, rect) {
    var x0 = Math.round(rect[0] * RW), x1 = Math.round((rect[0] + rect[2]) * RW);
    var y1 = Math.round((1 - rect[1]) * RH), y0 = Math.round((1 - rect[1] - rect[3]) * RH);
    v.px[0] = x0; v.px[1] = y0; v.px[2] = Math.max(1, x1 - x0); v.px[3] = Math.max(1, y1 - y0);
    for (var k = 0; k < 3; k++) { v.eye[k] = cam.eye[k]; v.at[k] = cam.at[k]; }
    v.fov = cam.fov || 1.0;
    GLU.lookAt(v.V, v.eye, v.at, UP);
    GLU.perspective(v.P, v.fov, v.px[2] / v.px[3], 2, 22000);
    GLU.mul(v.VP, v.P, v.V);
    GLU.invert(v.IVP, v.VP);
    extractPlanes(v.VP, v.planes);
    var V = v.V;
    v.R[0] = V[0]; v.R[1] = V[4]; v.R[2] = V[8];
    v.U[0] = V[1]; v.U[1] = V[5]; v.U[2] = V[9];
    v.F[0] = -V[2]; v.F[1] = -V[6]; v.F[2] = -V[10];
    if (!cam._planes) cam._planes = new Float32Array(24);
    cam._planes.set(v.planes);
  }
  // Points the shared drawing code (matrices, frustum, eye, ground chunks) at view v.
  function useView(v) {
    M.V.set(v.V); M.P.set(v.P); M.VP.set(v.VP); M.IVP.set(v.IVP);
    planes.set(v.planes);
    for (var k = 0; k < 3; k++) { eye[k] = v.eye[k]; camR[k] = v.R[k]; camU[k] = v.U[k]; camF[k] = v.F[k]; }
    camTX = v.at[0]; camTZ = v.at[2];
    needList = v.need;
  }
  function nearViews(x, z, d) {
    if (!nViews) return Math.abs(x - camTX) <= d && Math.abs(z - camTZ) <= d;
    for (var i = 0; i < nViews; i++) {
      var a = VIEWS[i].at;
      if (Math.abs(x - a[0]) <= d && Math.abs(z - a[2]) <= d) return true;
    }
    return false;
  }

  /* ---------------- ground chunk cache ---------------- */

  var CH = 256, chunks = {}, chunkN = 0, MAXC = 44, needList = [], frameNo = 0, warm = true;
  function chunkKey(cx, cy) { return cx * 1000 + cy; }

  function updateChunks(ex, ez, fx, fz, out, budget) {
    needList = out;
    var R = 820, nx = Math.ceil(ww / CH), ny = Math.ceil(wh / CH);
    var cx0 = ex + fx * 260, cz0 = ez + fz * 260;      // bias ahead of the camera
    needList.length = 0;
    var x0 = Math.max(0, Math.floor((cx0 - R) / CH)), x1 = Math.min(nx - 1, Math.floor((cx0 + R) / CH));
    var y0 = Math.max(0, Math.floor((cz0 - R) / CH)), y1 = Math.min(ny - 1, Math.floor((cz0 + R) / CH));
    for (var cy = y0; cy <= y1; cy++) for (var cx = x0; cx <= x1; cx++) {
      var d = Math.hypot((cx + 0.5) * CH - cx0, (cy + 0.5) * CH - cz0);
      if (d > R + 130 || !ground.ranges[chunkKey(cx, cy)]) continue;
      needList.push({ cx: cx, cy: cy, d: d });
    }
    needList.sort(function (a, b) { return a.d - b.d; });
    for (var i = 0; i < needList.length; i++) {
      var n = needList[i], k = chunkKey(n.cx, n.cy), c = chunks[k];
      if (c) { c.last = frameNo; continue; }
      if (budget <= 0) continue;
      budget--;
      var cv = Ground.bakeChunk(n.cx, n.cy, 2);
      chunks[k] = { tex: GLU.texture(gl, cv, { aniso: 16 }), last: frameNo, cx: n.cx, cy: n.cy };
      chunkN++;
    }
    var cap = MAXC * Math.max(1, nViews);
    if (chunkN > cap) {
      var arr = [];
      for (var key in chunks) arr.push(chunks[key]);
      arr.sort(function (a, b) { return a.last - b.last; });
      for (var j = 0; j < arr.length && chunkN > cap; j++) {
        if (arr[j].last === frameNo) break;
        gl.deleteTexture(arr[j].tex);
        delete chunks[chunkKey(arr[j].cx, arr[j].cy)];
        chunkN--;
      }
    }
  }
  // After a teleport / respawn: bake the nearby ground right away.
  api.warmChunks = function () { warm = true; graceT = Math.max(graceT, 2); };

  /* ---------------- per-frame light list ---------------- */

  var PL = new Float32Array(48), PC = new Float32Array(48), PD = new Float32Array(48), npl = 0;
  var cand = [];
  function addLight(x, y, z, rad, r, g, b, cone, dx, dy, dz, prio) {
    cand.push({ x: x, y: y, z: z, rad: rad, r: r, g: g, b: b, cone: cone, dx: dx, dy: dy, dz: dz, prio: prio });
  }
  function sirenPhase() { return (time * 3.2) % 1 < 0.5 ? 1 : 0; }
  function policeActive(c) { return !!(c.ai && c.ai.kind === 'police'); }

  var parts = [], MAXP = 700, skids = [], SKN = 700, skHead = 0, scorch = [];

  function collectLights(cars, tx, tz) {
    cand.length = 0;
    var night = Lt.night, i;
    for (i = 0; i < cars.length; i++) {
      var c = cars[i];
      if (!c.active) continue;
      var d = Math.hypot(c.x - tx, c.y - tz);
      if (d > 1400) continue;
      var fx = Math.cos(c.angle), fz = Math.sin(c.angle), h = (c._gh || 0);
      if (c.hp <= 0) {
        var fl = 0.75 + 0.25 * Math.sin(time * 23 + c._id) * Math.sin(time * 7.3);
        addLight(c.x + fx * c.len * 0.3, h + 14, c.y + fz * c.len * 0.3, 190, 3.2 * fl, 1.3 * fl, 0.35 * fl, -2, 0, 0, 0, d * 0.7);
        continue;
      }
      if (night > 0.2 && (c.driver || c.ai)) {
        addLight(c.x + fx * c.len * 0.55, h + 6, c.y + fz * c.len * 0.55, 330, 2.6 * night, 2.35 * night, 2.0 * night, 0.8, fx, -0.12, fz, d);
      }
      if (c.isPolice && policeActive(c)) {
        var ph = sirenPhase();
        addLight(c.x, h + 22, c.y, 220, ph ? 3.2 : 0.1, 0.1, ph ? 0.1 : 3.4, -2, 0, 0, 0, d * 0.8);
      }
    }
    for (i = 0; i < parts.length; i++) {
      var p = parts[i];
      if (p.life <= 0 || p.k !== 4) continue;
      var f = p.life / p.max;
      addLight(p.x, p.z + 20, p.y, 650, 9 * f, 5 * f, 2 * f, -2, 0, 0, 0, -1);
    }
    cand.sort(function (a, b) { return a.prio - b.prio; });
    npl = Math.min(12, cand.length);
    for (i = 0; i < npl; i++) {
      var L = cand[i], o = i * 4;
      PL[o] = L.x; PL[o + 1] = L.y; PL[o + 2] = L.z; PL[o + 3] = L.rad;
      PC[o] = L.r; PC[o + 1] = L.g; PC[o + 2] = L.b; PC[o + 3] = L.cone;
      var dl = Math.hypot(L.dx, L.dy, L.dz) || 1;
      PD[o] = L.dx / dl; PD[o + 1] = L.dy / dl; PD[o + 2] = L.dz / dl; PD[o + 3] = 0;
    }
  }

  /* ---------------- particles, skids, decals ---------------- */

  var spawnN = 0;
  function spawn(kind, x, y, z, vx, vy, vz, life, size, grow) {
    var p = null;
    if (parts.length < MAXP) { p = {}; parts.push(p); }
    else {
      for (var i = 0; i < 16 && !p; i++) { spawnN = (spawnN + 1) % MAXP; if (parts[spawnN].life <= 0) p = parts[spawnN]; }
      if (!p) { spawnN = (spawnN + 1) % MAXP; p = parts[spawnN]; }
    }
    p.k = kind; p.x = x; p.y = y; p.z = z; p.vx = vx; p.vy = vy; p.vz = vz;
    p.life = life; p.max = life; p.size = size; p.grow = grow; p.rot = Math.random() * 6.283;
  }
  function gh(x, y) { return World.getTiles() ? Ground.heightAt(x, y) : 0; }

  api.fxExplode = function (x, y) {
    var h = gh(x, y) + 8;
    spawn(4, x, y, h, 0, 0, 0, 0.4, 150, 90);
    for (var i = 0; i < 30; i++) {
      var a = Math.random() * 6.283, s = 20 + Math.random() * 90;
      spawn(1, x, y, h, Math.cos(a) * s, Math.sin(a) * s, 30 + Math.random() * 90, 0.45 + Math.random() * 0.6, 12 + Math.random() * 14, 26);
    }
    for (var j = 0; j < 24; j++) {
      var b = Math.random() * 6.283, t = 10 + Math.random() * 50;
      spawn(3, x, y, h + 6, Math.cos(b) * t, Math.sin(b) * t, 20 + Math.random() * 40, 2.2 + Math.random() * 2, 16 + Math.random() * 12, 30);
    }
    for (var k = 0; k < 40; k++) {
      var c = Math.random() * 6.283, u = 60 + Math.random() * 220;
      spawn(2, x, y, h, Math.cos(c) * u, Math.sin(c) * u, 60 + Math.random() * 240, 0.6 + Math.random() * 0.8, 1.2, 0);
    }
    scorch.push({ x: x, y: y, r: 38, h: h - 8 });
    if (scorch.length > 24) scorch.shift();
  };

  api.fxSpark = function (x, y, n) {
    var h = gh(x, y) + 7;
    for (var k = 0; k < (n || 8); k++) {
      var c = Math.random() * 6.283, u = 60 + Math.random() * 160;
      spawn(2, x, y, h, Math.cos(c) * u, Math.sin(c) * u, 30 + Math.random() * 110, 0.25 + Math.random() * 0.35, 0.9, 0);
    }
  };

  function addSkid(x0, y0, x1, y1, w, h) {
    var s = skids[skHead] || (skids[skHead] = {});
    s.x0 = x0; s.y0 = y0; s.x1 = x1; s.y1 = y1; s.w = w; s.t = time; s.h = h;
    skHead = (skHead + 1) % SKN;
  }

  var camTX = 0, camTZ = 0;
  // Per-frame effect simulation (real dt): smoke / fire / sparks / skid marks.
  api.update = function (dt, cars) {
    time += dt;
    var i;
    for (i = 0; i < parts.length; i++) {
      var p = parts[i];
      if (p.life <= 0) continue;
      p.life -= dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.k === 2) {
        p.vz -= 420 * dt;
        var g = gh(p.x, p.y);
        if (p.z < g) { p.z = g; p.vz = -p.vz * 0.35; p.vx *= 0.6; p.vy *= 0.6; }
      } else if (p.k === 0 || p.k === 3) p.vz += (14 - p.vz) * Math.min(1, dt * 0.8);
      else if (p.k === 1) p.vz += (40 - p.vz) * Math.min(1, dt * 2);
      var drag = p.k === 2 ? 0.5 : 0.25;
      p.vx *= Math.pow(drag, dt); p.vy *= Math.pow(drag, dt);
      p.size += p.grow * dt;
    }
    if (!cars || !ready) return;
    for (i = 0; i < cars.length; i++) {
      var c = cars[i];
      if (!c.active) continue;
      if (!nearViews(c.x, c.y, 1600)) { c._skA = null; continue; }
      var hx = Math.cos(c.angle), hy = Math.sin(c.angle);
      var fx = c.x + hx * c.len * 0.36, fy = c.y + hy * c.len * 0.36, h = (c._gh || 0);
      if (c.hp <= 0) {
        if (Math.random() < dt * 26) spawn(1, fx + (Math.random() - 0.5) * 10, fy + (Math.random() - 0.5) * 10, h + 10, (Math.random() - 0.5) * 10, (Math.random() - 0.5) * 10, 30 + Math.random() * 30, 0.5 + Math.random() * 0.4, 8 + Math.random() * 7, 8);
        if (Math.random() < dt * 12) spawn(3, fx, fy, h + 16, 6 + Math.random() * 8, -4 - Math.random() * 6, 25, 3 + Math.random() * 2, 12, 20);
      } else if (c.smoke > 0.05 && Math.random() < dt * (4 + c.smoke * 16)) {
        spawn(0, fx, fy, h + 10, 4 + Math.random() * 6, -2 - Math.random() * 4, 18, 1.6 + Math.random(), 6, 12 + c.smoke * 10);
      }
      var lat = -c.vx * hy + c.vy * hx;
      var slip = Math.abs(lat) > 75 || (c.handbrake && Math.abs(c.speed) > 70) || (c.throttle < 0 && c.speed > 150);
      var rx = c.x - hx * c.len * 0.3, ry = c.y - hy * c.len * 0.3;
      var ox = -hy * c.wid * 0.38, oy = hx * c.wid * 0.38;
      if (slip) {
        if (c._skA) {
          addSkid(c._skA[0], c._skA[1], rx + ox, ry + oy, 3.2, h);
          addSkid(c._skA[2], c._skA[3], rx - ox, ry - oy, 3.2, h);
          if (Math.random() < dt * 20) spawn(5, rx, ry, h + 2, (Math.random() - 0.5) * 16, (Math.random() - 0.5) * 16, 8, 1.2 + Math.random(), 7, 20);
        }
        c._skA = c._skA || [0, 0, 0, 0];
        c._skA[0] = rx + ox; c._skA[1] = ry + oy; c._skA[2] = rx - ox; c._skA[3] = ry - oy;
      } else c._skA = null;
    }
  };

  /* ---------------- dynamic geometry builders ---------------- */

  var sprN = 0, decN = 0;
  var camR = [1, 0, 0], camU = [0, 1, 0], camF = [0, 0, -1], eye = [0, 0, 0];
  var CORN = [[-1, -1, 0, 1], [1, -1, 1, 1], [1, 1, 1, 0], [-1, 1, 0, 0]];

  function sprite(x, y, z, size, r, g, b, a, rot) {
    if (sprN >= QUADS) return;
    var o = sprN * 48, c = Math.cos(rot || 0), s = Math.sin(rot || 0);
    for (var k = 0; k < 4; k++) {
      var px = CORN[k][0], py = CORN[k][1];
      sprV[o] = x; sprV[o + 1] = y; sprV[o + 2] = z;
      sprV[o + 3] = px * c - py * s; sprV[o + 4] = px * s + py * c; sprV[o + 5] = size;
      sprV[o + 6] = CORN[k][2]; sprV[o + 7] = CORN[k][3];
      sprV[o + 8] = r; sprV[o + 9] = g; sprV[o + 10] = b; sprV[o + 11] = a;
      o += 12;
    }
    sprN++;
  }

  // Ground quad centred at (x,z), oriented by angle; alpha < 0 = radial falloff.
  function decal(x, y, z, len, wid, ang, r, g, b, a) {
    if (decN >= QUADS) return;
    var o = decN * 48, c = Math.cos(ang), s = Math.sin(ang);
    for (var k = 0; k < 4; k++) {
      var lx = CORN[k][0] * len, lz = CORN[k][1] * wid;
      decV[o] = x + lx * c - lz * s; decV[o + 1] = y; decV[o + 2] = z + lx * s + lz * c;
      decV[o + 3] = 0; decV[o + 4] = 1; decV[o + 5] = 0;
      decV[o + 6] = (CORN[k][0] + 1) / 2; decV[o + 7] = (CORN[k][1] + 1) / 2;
      decV[o + 8] = r; decV[o + 9] = g; decV[o + 10] = b; decV[o + 11] = a;
      o += 12;
    }
    decN++;
  }

  function inFront(x, y, z, maxD) {
    var dx = x - eye[0], dy = y - eye[1], dz = z - eye[2];
    if (dx * dx + dy * dy + dz * dz > maxD * maxD) return false;
    return dx * camF[0] + dy * camF[1] + dz * camF[2] > -20;
  }

  var POSE = { phase: 0, run: 0, sprint: 0, cycle: 16, punch: 0, down: 0, moving: 0, lod: 0 };
  var peopleDt = 0, pplFrame = 0;
  // Visible in any view? (people are posed once and drawn in every view)
  function visAny(x, y, z, r, maxD) {
    for (var i = 0; i < nViews; i++) {
      var v = VIEWS[i], dx = x - v.eye[0], dy = y - v.eye[1], dz = z - v.eye[2];
      if (dx * dx + dy * dy + dz * dz > maxD * maxD) continue;
      if (dx * v.F[0] + dy * v.F[1] + dz * v.F[2] <= -20) continue;
      if (sphereVisible(v.planes, x, y, z, r)) return true;
    }
    return false;
  }
  function eyeDist(x, z) {
    var best = Infinity;
    for (var i = 0; i < nViews; i++) {
      var d = Math.abs(x - VIEWS[i].eye[0]) + Math.abs(z - VIEWS[i].eye[2]);
      if (d < best) best = d;
    }
    return best;
  }
  function ss(a, b, v) { var t = (v - a) / (b - a); t = t < 0 ? 0 : (t > 1 ? 1 : t); return t * t * (3 - 2 * t); }
  // Gait state from how far the (interpolated) body moved this frame: smoothed
  // ground speed picks walk / jog / sprint, distance drives the step phase.
  function gait(g, x, y, ph0) {
    if (g._lx === undefined) { g._lx = x; g._ly = y; g._ph = ph0 || 0; g._spd = 0; }
    var dx = x - g._lx, dy = y - g._ly, d = Math.sqrt(dx * dx + dy * dy);
    g._lx = x; g._ly = y;
    if (d > 30 || g._fr !== pplFrame - 1) d = -1;        // teleport, or was off screen last frame
    g._fr = pplFrame;
    if (d < 0) { d = 0; peopleDtSkip = true; } else peopleDtSkip = false;
    var fdt = peopleDt;
    if (fdt > 0 && !peopleDtSkip) {
      var v = Math.min(160, d / fdt);
      g._spd += (v - g._spd) * (1 - Math.exp(-fdt * 9));
    }
    var cyc = Models.cycleLength(g._spd);
    g._ph += Math.PI * 2 * d / cyc;
    if (g._ph > 1e4) g._ph -= Math.PI * 2 * 1000;
    POSE.phase = g._ph; POSE.cycle = cyc;
    POSE.moving = ss(0.8, 14, g._spd);
    POSE.run = ss(16, 32, g._spd);                       // people break into a run above ~2 m/s
    POSE.sprint = ss(58, 82, g._spd);
  }
  var peopleDtSkip = false;
  function buildPeople(o) {
    pplFrame++;
    dynP.reset();
    var peds = o.peds || [], i;
    for (i = 0; i < peds.length; i++) {
      var p = peds[i];
      if (!p.active || p.car) continue;
      if (p.down && p.fade <= 0.05) continue;
      var h = gh(p.x, p.y);
      if (!visAny(p.x, h + 9, p.y, 14, 1700)) continue;
      var look = Models.look(p, p.color);
      gait(p, p.x, p.y, look.ph);
      POSE.punch = 0; POSE.down = p.down ? 1 : 0;
      var ce = eyeDist(p.x, p.y);
      POSE.lod = ce < 170 ? 0 : (ce < 620 ? 1 : 2);
      Models.human(dynP, p.x, h, p.y, p.dir, POSE, look);
      decal(p.x, h + 0.06, p.y, 6, 6, 0, 0, 0, 0, -0.35);
    }
    // players: local ones (Player.p) and online ones, each with its own gait state
    var pls = o.players || (o.player ? [o.player] : []);
    for (i = 0; i < pls.length; i++) {
      var pl = pls[i];
      if (!pl || pl.inCar) continue;
      var ph = gh(pl.x, pl.y);
      var pg = pl._g || (pl._g = { _lx: undefined, _ly: 0, _ph: 0, _spd: 0 });
      gait(pg, pl.x, pl.y, 0);
      var flat = !pl.alive || pl.downT > 0;
      if (flat) POSE.moving = 0;
      var pc = CFG.PLAYER.PUNCH_CD - (pl.punchCd || 0);
      POSE.punch = !flat && pc >= 0 && pc < 0.3 ? Math.sin(pc / 0.3 * Math.PI) : 0;
      POSE.down = flat ? 1 : 0;
      var pd = eyeDist(pl.x, pl.y);
      if (pd > 2600 && !visAny(pl.x, ph + 9, pl.y, 14, 2600)) continue;
      POSE.lod = pd < 230 ? 0 : (pd < 800 ? 1 : 2);
      Models.human(dynP, pl.x, ph, pl.y, pl.angle, POSE, pl.look || Models.playerLook);
      decal(pl.x, ph + 0.06, pl.y, 7, 7, 0, 0, 0, 0, -0.4);
    }
    if (dynP.nv) {
      gl.bindVertexArray(dynGL.vao);          // index-buffer binding is VAO state
      gl.bindBuffer(gl.ARRAY_BUFFER, dynGL.vbo);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, dynP.v, 0, dynP.nv * 12);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, dynGL.ibo);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, dynP.i.subarray(0, dynP.ni), gl.DYNAMIC_DRAW);
      gl.bindVertexArray(null);
    }
  }

  var sprSeg = { glowEnd: 0, smokeEnd: 0, fireEnd: 0 };
  var tp = [0, 0, 0, 0];
  function buildSprites(o) {
    sprN = 0;
    var night = Lt.night, i, L;
    if (night > 0.05) {
      var lc = night * 2.2;
      for (i = 0; i < lights.lamps.length; i++) {
        L = lights.lamps[i];
        if (!inFront(L[0], L[1], L[2], 4200)) continue;
        sprite(L[0], L[1] - 1.5, L[2], 11, 1.0 * lc, 0.7 * lc, 0.42 * lc, 1, 0);
      }
    }
    for (i = 0; i < lights.aviation.length; i++) {
      L = lights.aviation[i];
      var on = ((time * 0.7 + L[0] * 0.013 + L[2] * 0.007) % 1 + 1) % 1 > 0.82;
      if (!on || !inFront(L[0], L[1], L[2], 9000)) continue;
      sprite(L[0], L[1], L[2], 6, 4 + night * 6, 0.12, 0.08, 1, 0);
    }
    var cars = o.cars || [];
    for (i = 0; i < cars.length; i++) {
      var c = cars[i];
      if (!c.active || c.hp <= 0 || !c._vis) continue;
      var spec = carGL[c.type] ? carGL[c.type].spec : null;
      if (!spec) continue;
      var m = c._m, lit = c.driver || c.ai;
      if (night > 0.2 && lit) {
        for (var k = 0; k < spec.head.length; k++) {
          GLU.transformPoint(m, spec.head[k][0], spec.head[k][1], spec.head[k][2], tp);
          sprite(tp[0], tp[1], tp[2], 5.5, 2.2 * night, 2.05 * night, 1.8 * night, 1, 0);
        }
      }
      var brake = (c.throttle < 0 && c.speed > 5) || c.handbrake;
      if ((night > 0.2 && lit) || brake) {
        for (var t2 = 0; t2 < spec.tail.length; t2++) {
          GLU.transformPoint(m, spec.tail[t2][0], spec.tail[t2][1], spec.tail[t2][2], tp);
          var bi = (brake ? 2.2 : 0) + night * 0.8;
          sprite(tp[0], tp[1], tp[2], brake ? 4.5 : 3.5, bi, 0.04 * bi, 0.03 * bi, 1, 0);
        }
      }
      if (c.isPolice && policeActive(c) && spec.siren.length) {
        var ph = sirenPhase(), sp = spec.siren[ph ? 0 : 1];
        GLU.transformPoint(m, sp[0], sp[1], sp[2], tp);
        if (ph) sprite(tp[0], tp[1], tp[2], 12, 6, 0.2, 0.15, 1, 0);
        else sprite(tp[0], tp[1], tp[2], 12, 0.2, 0.6, 7, 1, 0);
      }
    }
    sprSeg.glowEnd = sprN;
    var amb = Lt.amb, key = Lt.keyCol;
    var lr = amb[0] * 1.3 + key[0] * 0.45, lg = amb[1] * 1.3 + key[1] * 0.45, lb = amb[2] * 1.3 + key[2] * 0.45;
    for (i = 0; i < parts.length; i++) {
      var p = parts[i];
      if (p.life <= 0 || (p.k !== 0 && p.k !== 3 && p.k !== 5)) continue;
      if (!inFront(p.x, p.z, p.y, 2500)) continue;
      var f = p.life / p.max;
      var base = p.k === 3 ? 0.035 : (p.k === 5 ? 0.35 : 0.28);
      var al = (p.k === 3 ? 0.75 : (p.k === 5 ? 0.35 : 0.5)) * Math.min(1, f * 1.6) * Math.min(1, (1 - f) * 8);
      var tb = p.k === 5 ? 0.78 : 1;
      sprite(p.x, p.z, p.y, p.size, base * lr, base * lg * (p.k === 5 ? 0.92 : 1), base * lb * tb, al, p.rot + time * 0.2);
    }
    sprSeg.smokeEnd = sprN;
    for (i = 0; i < parts.length; i++) {
      var q = parts[i];
      if (q.life <= 0 || (q.k !== 1 && q.k !== 2 && q.k !== 4)) continue;
      if (!inFront(q.x, q.z, q.y, 2500)) continue;
      var fq = q.life / q.max;
      if (q.k === 1) sprite(q.x, q.z, q.y, q.size, 4.5 * fq, 1.8 * fq * fq, 0.4 * fq * fq * fq, 1, q.rot);
      else if (q.k === 4) sprite(q.x, q.z, q.y, q.size, 9 * fq, 6 * fq, 3 * fq, 1, 0);
      else sprite(q.x, q.z, q.y, 1.4, 6 * fq, 3.5 * fq, 1.2 * fq, 1, 0);
    }
    sprSeg.fireEnd = sprN;
    if (sprN) {
      gl.bindBuffer(gl.ARRAY_BUFFER, sprGL.vbo);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, sprV, 0, sprN * 48);
    }
  }

  var decBase = 0;
  function buildDecals(o) {
    var i;
    decN = decBase;
    for (i = 0; i < skids.length; i++) {
      var s = skids[i], age = time - s.t;
      if (age > 30) continue;
      var mx = (s.x0 + s.x1) / 2, mz = (s.y0 + s.y1) / 2;
      if (Math.abs(mx - eye[0]) > 1500 || Math.abs(mz - eye[2]) > 1500) continue;
      var dx = s.x1 - s.x0, dz = s.y1 - s.y0, len = Math.hypot(dx, dz);
      if (len < 0.01 || len > 60) continue;
      decal(mx, s.h + 0.05, mz, len / 2 + 0.8, s.w / 2, Math.atan2(dz, dx), 0.008, 0.008, 0.008, 0.55 * (1 - age / 30));
    }
    for (i = 0; i < scorch.length; i++) {
      var sc = scorch[i];
      decal(sc.x, sc.h + 0.07, sc.y, sc.r, sc.r, 0, 0.01, 0.008, 0.006, -0.85);
    }
    var cars = o.cars || [];
    for (i = 0; i < cars.length; i++) {
      var c = cars[i];
      if (!c.active || !c._vis) continue;
      decal(c.x, (c._gh || 0) + 0.08, c.y, c.len * 0.62, c.wid * 0.72, c.angle, 0, 0, 0, -0.6);
    }
    if (decN) {
      gl.bindBuffer(gl.ARRAY_BUFFER, decGL.vbo);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, decV, 0, decN * 48);
    }
  }

  /* ---------------- drawing ---------------- */

  function litFrameUniforms(p, shadowOn) {
    uM(p, 'uVP', M.VP);
    uM(p, 'uShadowVP', M.SVP);
    u3v(p, 'uCamPos', eye);
    u3v(p, 'uSunDir', Lt.keyDir);
    u3v(p, 'uSunCol', Lt.keyCol);
    u3v(p, 'uSkySun', Lt.skySun);
    u3v(p, 'uSunDisc', Lt.sunDir);
    u3v(p, 'uAmb', Lt.amb);
    u3v(p, 'uZen', Lt.zen);
    u3v(p, 'uHor', Lt.hor);
    u1f(p, 'uNight', Lt.night);
    u1f(p, 'uTime', time);
    u1f(p, 'uFogD', Lt.fogD);
    u1f(p, 'uLitFrac', Lt.litFrac);
    u1f(p, 'uShadowOn', shadowOn ? 1 : 0);
    u1f(p, 'uWet', 0);
    u2f(p, 'uWorld', ww, wh);
    // traffic signals: 18 s cycle, north/south first (0 red, 1 yellow, 2 green)
    var cyc = time % 18, ns = cyc < 7 ? 2 : (cyc < 9 ? 1 : 0), ew = cyc < 9 ? 0 : (cyc < 16 ? 2 : 1);
    u2f(p, 'uSig', ns, ew);
    if (p.u.uPL) gl.uniform4fv(p.u.uPL, PL);
    if (p.u.uPC) gl.uniform4fv(p.u.uPC, PC);
    if (p.u.uPD) gl.uniform4fv(p.u.uPD, PD);
    u1i(p, 'uNPL', npl);
    u1i(p, 'uTex', 0); u1i(p, 'uTexE', 1); u1i(p, 'uLightMap', 2); u1i(p, 'uShadow', 3);
  }

  function drawCity(p, pl, shadowPass) {
    for (var i = 0; i < city.length; i++) {
      var b = city[i], inf = b.info;
      if (shadowPass && inf.noShadow) continue;
      var any = false;
      for (var s = 0; s < b.sectors.length; s++) {
        var sec = b.sectors[s];
        if (!boxVisible(pl, sec.min, sec.max)) continue;
        if (!any) {
          any = true;
          gl.bindVertexArray(b.gl.vao);
          bindTex(0, inf.tex);
          if (shadowPass) u1i(p, 'uAlpha', inf.alpha ? 1 : 0);
          else {
            if (inf.cull) gl.enable(gl.CULL_FACE); else gl.disable(gl.CULL_FACE);
            u1i(p, 'uMode', inf.mode);
            u1f(p, 'uNearFade', inf.fade ? NEAR_FADE : 0);
            if (inf.mode === 1) { bindTex(1, inf.texE); u4f(p, 'uParam', inf.grid[0], inf.grid[1], 0, 0); }
            else u4f(p, 'uParam', 0, 0, 0, 0);
          }
        }
        gl.drawElements(gl.TRIANGLES, sec.count, gl.UNSIGNED_INT, sec.start * 4);
      }
    }
    gl.disable(gl.CULL_FACE);
  }

  // Collects the visible instances of each kit part and draws them. The shadow
  // pass always takes the simple meshes.
  function drawKit(p, pl, shadowPass) {
    var S = GLU.KSTRIDE;
    if (!shadowPass) { u1i(p, 'uMode', 0); u1f(p, 'uNearFade', 0); u4f(p, 'uParam', 0, 0, 0, 0); kitTris = 0; }
    bindTex(0, TX.white);
    gl.disable(gl.CULL_FACE);
    for (var i = 0; i < kitParts.length; i++) {
      var k = kitParts[i], d = k.d, c0 = 0, c1 = 0, rad = k.lod[0].rad, far2 = k.far * k.far, near = KIT_NEAR + rad;
      for (var j = 0, o = 0; j < k.n; j++, o += S) {
        var dx = d[o] - eye[0], dz = d[o + 2] - eye[2], q = dx * dx + dz * dz;
        if (q > far2 || !sphereVisible(pl, d[o], d[o + 1], d[o + 2], rad * d[o + 3] * 1.1)) continue;
        var lo = shadowPass || q > near * near, b = k.buf[lo ? 1 : 0], t = lo ? c1 : c0;
        for (var e = 0; e < S; e++) b[t + e] = d[o + e];
        if (lo) c1 += S; else c0 += S;
      }
      for (var l = 0; l < 2; l++) {
        var n = l ? c1 : c0;
        if (!n) continue;
        gl.bindBuffer(gl.ARRAY_BUFFER, k.lod[l].ib);
        gl.bufferData(gl.ARRAY_BUFFER, k.buf[l], gl.DYNAMIC_DRAW, 0, n);
        gl.bindVertexArray(k.lod[l].vao);
        gl.drawElementsInstanced(gl.TRIANGLES, k.lod[l].count, gl.UNSIGNED_SHORT, 0, n / S);
        if (!shadowPass) kitTris += k.lod[l].count / 3 * n / S;
      }
    }
    gl.bindVertexArray(null);
  }

  function carModel(c) {
    var h = gh(c.x, c.y);
    c._gh = c._gh === undefined || Math.abs(c._gh - h) > 8 ? h : c._gh + (h - c._gh) * 0.25;
    var v = CFG.VEH[c.type] || CFG.VEH.sedan;
    var sp = c.speed || 0;
    var rollT = -(c.steerInput || 0) * U.clamp(sp / v.maxSpeed, -1, 1) * 0.045;
    var pitchT = (c.throttle < 0 && sp > 10 ? -0.018 : (c.throttle > 0 && sp < v.maxSpeed * 0.6 ? 0.012 : 0));
    c._roll = (c._roll || 0) + (rollT - (c._roll || 0)) * 0.12;
    c._pitch = (c._pitch || 0) + (pitchT - (c._pitch || 0)) * 0.1;
    if (c.hp <= 0) { c._roll = 0.02; c._pitch = -0.01; }
    if (!c._m) c._m = GLU.m4();
    GLU.model(c._m, c.x, c._gh, c.y, c.angle, c._pitch, c._roll, 1);
    return c._m;
  }

  function drawCars(p, cars, pl, shadowPass, dt) {
    for (var i = 0; i < cars.length; i++) {
      var c = cars[i];
      if (!c.active || !c._m) continue;
      var g = carGL[c.type] || carGL.sedan;
      if (!shadowPass) {
        c._vis = false;
        if (Math.abs(c.x - eye[0]) > 3500 || Math.abs(c.y - eye[2]) > 3500) continue;
        if (!sphereVisible(pl, c.x, c._gh + 8, c.y, c.len * 0.7)) continue;
        c._vis = true;
      } else if (!sphereVisible(pl, c.x, (c._gh || 0) + 8, c.y, c.len * 0.7)) continue;
      uM(p, 'uModel', c._m);
      gl.bindVertexArray(g.gl.vao);
      if (!shadowPass) {
        var wreck = c.hp <= 0;
        if (c._colHex !== c.color) { c._col = GLU.col(c.color || '#888888'); c._colHex = c.color; }
        u3v(p, 'uTint', wreck ? [0.09, 0.085, 0.08] : c._col);
        var lit = !wreck && (c.driver || c.ai) ? 1 : 0;
        var brake = !wreck && ((c.throttle < 0 && c.speed > 5) || c.handbrake) ? 1 : 0;
        var rev = !wreck && c.speed < -5 && c.throttle < 0 ? 1 : 0;
        var siren = !wreck && c.isPolice && policeActive(c) ? 1 : 0;
        u4f(p, 'uParam', lit * Math.min(1, Lt.night * 1.6), brake, rev, siren);
      }
      gl.drawElements(gl.TRIANGLES, g.gl.count, gl.UNSIGNED_INT, 0);
      if (shadowPass) continue;
      var spec = g.spec;
      c._spin = (c._spin || 0) + (c.speed || 0) * dt / spec.wr;
      var steerA = (c.steerInput || 0) * 0.45;
      gl.bindVertexArray(wheelGL.vao);
      u4f(p, 'uParam', 0, 0, 0, 0);
      for (var w = 0; w < spec.wheels.length; w++) {
        var wd = spec.wheels[w];
        GLU.model(M.wl, wd[0], spec.wr, wd[1], wd[2] ? steerA : 0, -c._spin, 0, spec.wr);
        GLU.mul(M.w, c._m, M.wl);
        uM(p, 'uModel', M.w);
        gl.drawElements(gl.TRIANGLES, wheelGL.count, gl.UNSIGNED_INT, 0);
      }
    }
  }

  function drawGround(p) {
    u1i(p, 'uMode', 2);
    uM(p, 'uModel', M.I);
    gl.bindVertexArray(ground.gl.vao);
    gl.enable(gl.CULL_FACE);
    var mn = [0, -30, 0], mx = [0, 3, 0];
    for (var i = 0; i < needList.length; i++) {
      var n = needList[i], k = chunkKey(n.cx, n.cy), c = chunks[k], r = ground.ranges[k];
      if (!c || !r) continue;
      mn[0] = n.cx * CH; mn[2] = n.cy * CH; mx[0] = mn[0] + CH; mx[2] = mn[2] + CH;
      if (!boxVisible(planes, mn, mx)) continue;
      bindTex(0, c.tex);
      u4f(p, 'uChunk', n.cx * CH, n.cy * CH, 1 / CH, 1 / CH);
      gl.drawElements(gl.TRIANGLES, r[1], gl.UNSIGNED_INT, r[0] * 4);
    }
    // everything else from the low-res map (equal depth -> the near chunks win)
    bindTex(0, TX.far);
    u4f(p, 'uChunk', 0, 0, 1 / ww, 1 / wh);
    gl.drawElements(gl.TRIANGLES, ground.count, gl.UNSIGNED_INT, 0);
    gl.disable(gl.CULL_FACE);
  }

  function setupShadow(tx, ty, tz) {
    var R = 620, D = 4000, ld = Lt.keyDir, ox = ww / 2, oz = wh / 2;
    var up = Math.abs(ld[1]) > 0.98 ? [0, 0, 1] : [0, 1, 0];
    GLU.lookAt(M.LV, [ox + ld[0] * D, ld[1] * D, oz + ld[2] * D], [ox, 0, oz], up);
    var m = M.LV;
    var px = m[0] * tx + m[4] * ty + m[8] * tz + m[12];
    var py = m[1] * tx + m[5] * ty + m[9] * tz + m[13];
    var pz = m[2] * tx + m[6] * ty + m[10] * tz + m[14];
    var texel = 2 * R / SHADOW;
    px = Math.floor(px / texel) * texel; py = Math.floor(py / texel) * texel;   // no shimmering
    GLU.ortho(M.LP, px - R, px + R, py - R, py + R, -pz - 2600, -pz + 2600);
    GLU.mul(M.SVP, M.LP, M.LV);
  }

  function renderShadow(o) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, FB.shadow);
    gl.viewport(0, 0, SHADOW, SHADOW);
    gl.depthMask(true);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS);
    gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(2.0, 3.0);
    var p = use(P.shadow);
    uM(p, 'uVP', M.SVP);
    uM(p, 'uModel', M.I);
    u1i(p, 'uTex', 0);
    extractPlanes(M.SVP, splanes);
    drawCity(p, splanes, true);
    u1i(p, 'uAlpha', 0);
    drawCars(p, o.cars || [], splanes, true, 0);
    if (dynP.ni) {
      uM(p, 'uModel', M.I);
      gl.bindVertexArray(dynGL.vao);
      gl.drawElements(gl.TRIANGLES, dynP.ni, gl.UNSIGNED_INT, 0);
    }
    p = use(P.kitShadow);
    uM(p, 'uVP', M.SVP); u1i(p, 'uTex', 0); u1i(p, 'uAlpha', 0);
    drawKit(p, splanes, true);
    gl.disable(gl.POLYGON_OFFSET_FILL);
  }

  function fullscreen() { gl.bindVertexArray(P.emptyVAO); gl.drawArrays(gl.TRIANGLES, 0, 3); }

  function bloomAndComposite(vs, hurt, desat) {
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, FB.ms);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, FB.res);
    gl.blitFramebuffer(0, 0, RW, RH, 0, 0, RW, RH, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    var B = FB.bl, p;
    gl.bindFramebuffer(gl.FRAMEBUFFER, B[0].f); gl.viewport(0, 0, B[0].w, B[0].h);
    p = use(P.bright); u1i(p, 'uTex', 0); bindTex(0, FB.resTex);
    u2f(p, 'uTexel', 1 / RW, 1 / RH); u1f(p, 'uThresh', hdr ? 1.05 : 0.8);
    fullscreen();
    for (var lv = 0; lv < 3; lv++) {
      var a = B[lv * 2], b = B[lv * 2 + 1];
      if (lv > 0) {
        var prev = B[(lv - 1) * 2];
        gl.bindFramebuffer(gl.FRAMEBUFFER, a.f); gl.viewport(0, 0, a.w, a.h);
        p = use(P.down); u1i(p, 'uTex', 0); bindTex(0, prev.t); u2f(p, 'uTexel', 0.5 / prev.w, 0.5 / prev.h);
        fullscreen();
      }
      p = use(P.blur); u1i(p, 'uTex', 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, b.f); gl.viewport(0, 0, b.w, b.h);
      bindTex(0, a.t); u2f(p, 'uDir', 1.4 / a.w, 0); fullscreen();
      gl.bindFramebuffer(gl.FRAMEBUFFER, a.f); gl.viewport(0, 0, a.w, a.h);
      bindTex(0, b.t); u2f(p, 'uDir', 0, 1.4 / a.h); fullscreen();
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    p = use(P.comp);
    u1i(p, 'uScene', 0); u1i(p, 'uB1', 1); u1i(p, 'uB2', 2); u1i(p, 'uB3', 3);
    bindTex(0, FB.resTex); bindTex(1, B[0].t); bindTex(2, B[2].t); bindTex(3, B[4].t);
    u1f(p, 'uExpo', Lt.expo); u1f(p, 'uBloom', hdr ? 0.09 : 0.25);
    u1f(p, 'uTime', time); u1f(p, 'uScale', 1);
    for (var vi = 0; vi < nViews; vi++) {
      var v = VIEWS[vi], src = vs ? vs[vi] : null;
      gl.viewport(v.px[0], v.px[1], v.px[2], v.px[3]);
      u4f(p, 'uRect', v.px[0] / RW, v.px[1] / RH, v.px[2] / RW, v.px[3] / RH);
      u1f(p, 'uHurt', (src ? src.hurt : hurt) || 0);
      u1f(p, 'uDesat', (src ? src.desat : desat) || 0);
      fullscreen();
    }
    gl.viewport(0, 0, RW, RH);
  }

  /* ---------------- frame ---------------- */

  var lastNow = 0, lastTime = 0;
  // o: { tod, peds, cars, players, markers, hurt, desat,
  //      views: [{ cam, rect: [x, y, w, h] (screen fractions, y from top), hurt, desat }] }
  // Without views the whole screen shows Camera (o.player alone still works too).
  api.frame = function (o) {
    if (!ready) return;
    o = o || {};
    var now = (typeof performance !== 'undefined') ? performance.now() : 0;
    var fms = lastNow ? now - lastNow : 0;
    if (lastNow && fms < 250) frameMs = frameMs * 0.95 + fms * 0.05;   // ignore tab switches
    lastNow = now;
    adaptResolution(Math.min(fms, 100) / 1000);
    var dt = Math.max(0, Math.min(0.1, time - lastTime)); lastTime = time;
    peopleDt = dt;

    computeLight(o.tod === undefined ? 0.5 : o.tod);
    var vs = o.views && o.views.length ? o.views : null, vi;
    nViews = vs ? vs.length : 1;
    for (vi = 0; vi < nViews; vi++) setupView(viewSlot(vi), vs ? vs[vi].cam : Camera, vs ? vs[vi].rect : FULL);
    frameNo++;

    var cars = o.cars || [];
    for (var i = 0; i < cars.length; i++) if (cars[i].active) carModel(cars[i]);
    decN = 0;
    buildPeople(o);
    decBase = decN;

    var shadowOn = Lt.keyCol[0] + Lt.keyCol[1] + Lt.keyCol[2] > 0.05;
    var budget = warm ? 12 : 1;
    warm = false;
    for (vi = 0; vi < nViews; vi++) {
      var v = VIEWS[vi];
      useView(v);
      var fl = Math.hypot(camF[0], camF[2]) || 1;
      updateChunks(eye[0], eye[2], camF[0] / fl, camF[2] / fl, v.need, budget);
      collectLights(cars, v.at[0], v.at[2]);
      if (shadowOn) {
        setupShadow(v.at[0] + camF[0] / fl * 220, v.at[1], v.at[2] + camF[2] / fl * 220);
        renderShadow(o);
      }
      drawView(o, v, vi === 0 ? dt : 0, shadowOn);
    }

    bloomAndComposite(vs, o.hurt, o.desat);
    var t1 = (typeof performance !== 'undefined') ? performance.now() : 0;
    cpuMs = cpuMs * 0.9 + (t1 - now) * 0.1;
  };

  // The HDR scene for one view, into its part of the multisampled buffer.
  function drawView(o, v, dt, shadowOn) {
    var cars = o.cars || [];
    // main pass: sky
    gl.bindFramebuffer(gl.FRAMEBUFFER, FB.ms);
    gl.viewport(v.px[0], v.px[1], v.px[2], v.px[3]);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(v.px[0], v.px[1], v.px[2], v.px[3]);
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.DEPTH_TEST);
    var p = use(P.sky);
    uM(p, 'uInvVP', M.IVP); u3v(p, 'uCamPos', eye);
    u3v(p, 'uZen', Lt.zen); u3v(p, 'uHor', Lt.hor); u3v(p, 'uSkySun', Lt.skySun); u3v(p, 'uSunDisc', Lt.sunDir);
    u3v(p, 'uAmb', Lt.amb); u3v(p, 'uMoonDir', MOON);
    u1f(p, 'uNight', Lt.night); u1f(p, 'uTime', time); u1f(p, 'uCloud', 0.35);
    fullscreen();

    // opaque world
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS);
    p = use(P.kit);
    litFrameUniforms(p, shadowOn);
    bindTex(2, TX.light);
    bindTex(3, TX.shadow);
    u3v(p, 'uTint', [1, 1, 1]);
    drawKit(p, planes, false);
    p = use(P.lit);
    litFrameUniforms(p, shadowOn);
    bindTex(2, TX.light);
    bindTex(3, TX.shadow);
    uM(p, 'uModel', M.I);
    u3v(p, 'uTint', [1, 1, 1]);
    drawCity(p, planes, false);
    u1f(p, 'uNearFade', 0);
    u1i(p, 'uMode', 3); u4f(p, 'uParam', 0, 0, 0, 0);
    bindTex(0, terrain.info.tex);
    gl.bindVertexArray(terrain.gl.vao);
    gl.drawElements(gl.TRIANGLES, terrain.gl.count, gl.UNSIGNED_INT, 0);
    drawGround(p);
    u1i(p, 'uMode', 0);
    bindTex(0, TX.white);
    u1f(p, 'uNearFade', 20);
    drawCars(p, cars, planes, false, dt);
    u1f(p, 'uNearFade', 9);
    uM(p, 'uModel', M.I);
    u3v(p, 'uTint', [1, 1, 1]);
    u4f(p, 'uParam', 0, 0, 0, 0);
    if (dynP.ni) {
      gl.bindVertexArray(dynGL.vao);
      gl.drawElements(gl.TRIANGLES, dynP.ni, gl.UNSIGNED_INT, 0);
    }
    u1f(p, 'uNearFade', 0);
    var marks = o.markers || [];
    gl.bindVertexArray(chevGL.vao);
    for (var mi = 0; mi < marks.length; mi++) {
      var mk = marks[mi], mh = gh(mk.x, mk.y);
      GLU.model(M.w, mk.x, mh + 44 + Math.sin(time * 2.4 + mi) * 3, mk.y, time * 1.6, 0, 0, 1);
      uM(p, 'uModel', M.w);
      u3v(p, 'uTint', GLU.col(mk.color || '#00e5ff'));
      gl.drawElements(gl.TRIANGLES, chevGL.count, gl.UNSIGNED_INT, 0);
    }

    // translucent: water, decals, marker beams, particles, glows
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    gl.depthMask(false);
    p = use(P.water);
    uM(p, 'uVP', M.VP); uM(p, 'uShadowVP', M.SVP);
    u3v(p, 'uCamPos', eye); u3v(p, 'uAmb', Lt.amb); u3v(p, 'uSunDir', Lt.keyDir); u3v(p, 'uSunCol', Lt.keyCol);
    u3v(p, 'uZen', Lt.zen); u3v(p, 'uHor', Lt.hor); u3v(p, 'uSkySun', Lt.skySun); u3v(p, 'uSunDisc', Lt.sunDir);
    u1f(p, 'uTime', time); u1f(p, 'uNight', Lt.night); u1f(p, 'uFogD', Lt.fogD);
    bindTex(4, shoreTex); u1i(p, 'uShore', 4); u1f(p, 'uLevel', Ground.WATER_LEVEL);
    u1i(p, 'uLightMap', 2); u2f(p, 'uWorld', ww, wh);
    u1i(p, 'uShadow', 3); u1f(p, 'uShadowOn', shadowOn ? 1 : 0);
    gl.bindVertexArray(waterGL.vao);
    gl.drawElements(gl.TRIANGLES, waterGL.count, gl.UNSIGNED_INT, 0);

    buildDecals(o);
    if (decN) {
      gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(-1.0, -4.0);
      p = use(P.decal);
      uM(p, 'uVP', M.VP); u3v(p, 'uCamPos', eye); u1f(p, 'uFogD', Lt.fogD);
      gl.bindVertexArray(decGL.vao);
      gl.drawElements(gl.TRIANGLES, decN * 6, gl.UNSIGNED_INT, 0);
      gl.disable(gl.POLYGON_OFFSET_FILL);
    }

    gl.blendFunc(gl.ONE, gl.ONE);
    if (marks.length) {
      p = use(P.mark);
      uM(p, 'uVP', M.VP); u1f(p, 'uTime', time); u1f(p, 'uH', 90);
      gl.bindVertexArray(markGL.vao);
      for (var mj = 0; mj < marks.length; mj++) {
        var m2 = marks[mj], pulse = 1 + 0.05 * Math.sin(time * 5);
        u4f(p, 'uMk', m2.x, gh(m2.x, m2.y) + 0.2, m2.y, m2.r * pulse);
        var mc = GLU.col(m2.color || '#00e5ff');
        u3v(p, 'uColor', [Math.pow(mc[0], 2.2), Math.pow(mc[1], 2.2), Math.pow(mc[2], 2.2)]);
        gl.drawElements(gl.TRIANGLES, markGL.count, gl.UNSIGNED_INT, 0);
      }
    }

    buildSprites(o);
    if (sprN) {
      p = use(P.sprite);
      uM(p, 'uVP', M.VP); u3v(p, 'uCamR', camR); u3v(p, 'uCamU', camU); u3v(p, 'uCamPos', eye);
      u1f(p, 'uFogD', Lt.fogD); u1i(p, 'uTex', 0);
      gl.bindVertexArray(sprGL.vao);
      if (sprSeg.glowEnd) {
        u1i(p, 'uAdd', 1); u1f(p, 'uMinPx', 0.0016 * (v.fov || 1));
        bindTex(0, TX.glow);
        gl.drawElements(gl.TRIANGLES, sprSeg.glowEnd * 6, gl.UNSIGNED_INT, 0);
      }
      u1f(p, 'uMinPx', 0);
      if (sprSeg.smokeEnd > sprSeg.glowEnd) {
        gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
        u1i(p, 'uAdd', 0); bindTex(0, TX.puff);
        gl.drawElements(gl.TRIANGLES, (sprSeg.smokeEnd - sprSeg.glowEnd) * 6, gl.UNSIGNED_INT, sprSeg.glowEnd * 24);
      }
      if (sprSeg.fireEnd > sprSeg.smokeEnd) {
        gl.blendFunc(gl.ONE, gl.ONE);
        u1i(p, 'uAdd', 1); bindTex(0, TX.puff);
        gl.drawElements(gl.TRIANGLES, (sprSeg.fireEnd - sprSeg.smokeEnd) * 6, gl.UNSIGNED_INT, sprSeg.smokeEnd * 24);
      }
    }
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
  }

  // Drops the internal resolution when frames are slow and raises it again
  // once there is headroom (a failed level is not retried for 45 s).
  function adaptResolution(dts) {
    if (graceT > 0) { graceT -= dts; slowT = 0; fastT = 0; return; }   // loading / teleport hitches
    if (capT > 0) { capT -= dts; if (capT <= 0) capScale = 1; }
    if (frameMs > 27) { slowT += dts; fastT = 0; }
    else {
      slowT = Math.max(0, slowT - dts * 0.5);
      fastT = frameMs < 18.5 ? fastT + dts : 0;
    }
    if (slowT > 2.5 && rscale > 0.6) {
      capScale = rscale - 0.01; capT = 45;
      rscale = Math.max(0.6, rscale - 0.15);
      slowT = 0; fastT = 0; graceT = 1;
      api.resize(cssW, cssH, dpr);
    } else if (fastT > 6 && rscale < Math.min(1, capScale) - 0.001) {
      rscale = Math.min(1, capScale, rscale + 0.1);
      fastT = 0; graceT = 1;
      api.resize(cssW, cssH, dpr);
    }
  }

  api.isReady = function () { return ready; };
  api.failed = function () { return failed; };
  api.getTime = function () { return time; };
  api.setQuality = function (q) { maxScale = q; rscale = 1; if (ready) api.resize(cssW, cssH, dpr); };
  api.shade = function (hex, f) { return Gfx.shade(hex, f); };
  api.stats = function () {
    return { RW: RW, RH: RH, hdr: hdr, samples: samples, chunks: chunkN, sprites: sprN, decals: decN,
             people: dynP ? dynP.nv : 0, ms: frameMs, cpu: cpuMs, scale: rscale };
  };

  return api;
})();
