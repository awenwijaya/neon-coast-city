'use strict';
/* NEON COAST CITY - exports the game's models and the Bali map for Unreal.
     node tools/unreal/export.js <unreal project dir>
   Runs the real game code (World, Ground, City3D, Models) without a browser and
   writes glTF binaries plus scene.json into <project>/Import:
     kit/*.glb     building kit parts (instanced by scene.json)
     map/*.glb     ground, terrain, roofs, plants, street furniture
     people/*.glb  skinned characters with Idle, Walk and Run
   glTF is y up in metres; the game is y up in units of 10 cm. */
const fs = require('fs'), path = require('path'), vm = require('vm');
const JS = path.join(__dirname, '..', '..', 'js'), OUT = path.join(process.argv[2] || '.', 'Import');
const box = vm.createContext({ console, atob, window: {}, navigator: {}, localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, performance: { now: () => 0 }, requestAnimationFrame: () => 0, setTimeout, clearTimeout });
for (const f of ['config', 'util', 'world', 'camera', 'gfx', 'ground', 'gl', 'tex3d', 'meshes', 'city3d', 'models']) vm.runInContext(fs.readFileSync(path.join(JS, f + '.js'), 'utf8'), box, { filename: f });
const { CFG, World, Ground, City3D, Models, GLU, Tex3D } = box, MESHES = vm.runInContext('MESHES', box);
for (const d of ['kit', 'map', 'people']) fs.mkdirSync(path.join(OUT, d), { recursive: true });
World.generate(CFG.SEED); Ground.init();
const signs = path.join(OUT, 'textures', 'signs.json');
Tex3D.signUV = fs.existsSync(signs) ? JSON.parse(fs.readFileSync(signs)) : {};

/* ---------------- glTF writer ---------------- */
class GLB {
  constructor() { this.j = { asset: { version: '2.0', generator: 'neon-coast-city' }, scene: 0, scenes: [{ nodes: [] }], nodes: [], meshes: [], materials: [], accessors: [], bufferViews: [], buffers: [{}] }; this.b = []; this.n = 0; this.mats = {}; }
  acc(arr, type, norm, minmax) {
    const comp = { Float32Array: 5126, Uint32Array: 5125, Uint16Array: 5123, Uint8Array: 5121 }[arr.constructor.name], w = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[type];
    const buf = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength), pad = (4 - buf.length % 4) % 4;
    this.j.bufferViews.push({ buffer: 0, byteOffset: this.n, byteLength: buf.length }); this.b.push(buf, Buffer.alloc(pad)); this.n += buf.length + pad;
    const a = { bufferView: this.j.bufferViews.length - 1, componentType: comp, count: arr.length / w, type };
    if (norm) a.normalized = true;
    if (minmax) { a.min = Array(w).fill(Infinity); a.max = Array(w).fill(-Infinity); for (let i = 0; i < arr.length; i++) { const k = i % w; if (arr[i] < a.min[k]) a.min[k] = arr[i]; if (arr[i] > a.max[k]) a.max[k] = arr[i]; } }
    this.j.accessors.push(a); return this.j.accessors.length - 1;
  }
  mat(name) { if (!(name in this.mats)) { this.mats[name] = this.j.materials.length; this.j.materials.push({ name, doubleSided: true, pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: 0.9 } }); } return this.mats[name]; }
  save(file) {
    this.j.buffers[0].byteLength = this.n;
    let t = Buffer.from(JSON.stringify(this.j)); t = Buffer.concat([t, Buffer.alloc((4 - t.length % 4) % 4, 32)]);
    const bin = Buffer.concat(this.b), h = Buffer.alloc(20), c = Buffer.alloc(8);
    h.write('glTF', 0); h.writeUInt32LE(2, 4); h.writeUInt32LE(28 + t.length + bin.length, 8); h.writeUInt32LE(t.length, 12); h.write('JSON', 16);
    c.writeUInt32LE(bin.length, 0); c.write('BIN\0', 4);
    fs.writeFileSync(path.join(OUT, file), Buffer.concat([h, t, c, bin]));
  }
}
const clamp8 = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));
/* Verts: get(i) -> [x,y,z, nx,ny,nz, u,v, r,g,b,a, material]; triangles are grouped into one primitive per material */
function prims(g, n, idx, get, skin) {
  const by = {}, V = new Array(n);
  for (let i = 0; i < idx.length; i += 3) { const m = (V[idx[i]] || (V[idx[i]] = get(idx[i])))[12]; (by[m] || (by[m] = [])).push(idx[i], idx[i + 1], idx[i + 2]); }
  return Object.keys(by).map((m) => {
    const map = new Map(), I = new Uint32Array(by[m].length), P = [], N = [], T = [], C = [], J = [], W = [];
    by[m].forEach((q, k) => {
      if (!map.has(q)) {
        const a = V[q] || (V[q] = get(q)), l = Math.hypot(a[3], a[4], a[5]) || 1; map.set(q, map.size);
        P.push(a[0] / 10, a[1] / 10, a[2] / 10); N.push(a[3] / l, a[4] / l, a[5] / l); T.push(a[6], a[7]); C.push(clamp8(a[8]), clamp8(a[9]), clamp8(a[10]), clamp8(a[11]));
        if (skin) { J.push(...skin.j(q)); W.push(...skin.w(q)); }
      }
      I[k] = map.get(q);
    });
    const at = { POSITION: g.acc(new Float32Array(P), 'VEC3', false, true), NORMAL: g.acc(new Float32Array(N), 'VEC3'), TEXCOORD_0: g.acc(new Float32Array(T), 'VEC2'), COLOR_0: g.acc(new Uint8Array(C), 'VEC4', true) };
    if (skin) { at.JOINTS_0 = g.acc(new Uint8Array(J), 'VEC4'); at.WEIGHTS_0 = g.acc(new Uint8Array(W), 'VEC4', true); }
    return { attributes: at, indices: g.acc(I, 'SCALAR'), material: g.mat(m) };
  });
}
function staticGLB(name, file, n, idx, get) { const g = new GLB(); g.j.meshes.push({ name, primitives: prims(g, n, idx, get) }); g.j.nodes.push({ name, mesh: 0 }); g.j.scenes[0].nodes = [0]; g.save(file); }
const matOf = (id) => id === 2 || id === 17 ? 'glass' : (id === 8 || id === 14 || id === 3 || id === 26 ? 'glow' : (id === 20 ? 'brick' : (id === 18 ? 'pool' : 'surface')));

/* ---------------- building kit ---------------- */
const bin = GLU.bin();
for (const k in MESHES.kit) {
  const r = MESHES.kit[k][0], p = new Int16Array(bin, r[2], r[0] * 3), q = new Int8Array(bin, r[3], r[0] * 3), c = new Uint8Array(bin, r[4], r[0] * 6), idx = new Uint16Array(bin, r[5], r[1]);
  // alpha 0 marks what takes the building's colour
  staticGLB('SM_' + k, 'kit/SM_' + k + '.glb', r[0], idx, (i) => { const m = c[i * 6 + 5]; return [p[i * 3] / 300, p[i * 3 + 1] / 300, p[i * 3 + 2] / 300, q[i * 3], q[i * 3 + 1], q[i * 3 + 2], c[i * 6] / 255, c[i * 6 + 1] / 255, c[i * 6 + 2] / 255, c[i * 6 + 3] / 255, c[i * 6 + 4] / 255, m > 127 ? 0 : 1, matOf(m & 127)]; });
}

/* ---------------- map ---------------- */
const res = City3D.build(), names = [], WW = World.getWorldW(), WH = World.getWorldH();
const TEX = { bark: 'T_bark', frond: 'T_frond', leaves: 'T_leaves', signs: 'T_signs' };
for (const b in res.batches) {
  const m = res.batches[b]; if (!m.i.length || b === 'helipad') continue;
  const s = b.split(':'), name = 'SM_map_' + b.replace(/:/g, '_'), tex = s[0] === 'roof' ? 'T_mat_' + s[1] : TEX[b], v = m.v;
  staticGLB(name, 'map/' + name + '.glb', m.n, m.i, (i) => { const o = i * 12, id = Math.floor(v[o + 11] + 0.01); return [...v.slice(o, o + 11), 1, b === 'leaves' && id === 16 ? 'T_canopy' : (tex || matOf(id))]; });
  names.push(name);
}
{ const m = res.ground.mesh, v = m.v; staticGLB('SM_map_ground', 'map/SM_map_ground.glb', m.n, m.i, (i) => { const o = i * 12; return [...v.slice(o, o + 6), v[o] / WW, v[o + 2] / WH, 1, 1, 1, 1, 'T_map']; }); names.push('SM_map_ground'); }

/* ---------------- people ---------------- */
const BONES = MESHES.people.bones, REST = MESHES.people.rest, NB = BONES.length;
const PARENT = { hips: 'root', chest: 'hips', neck: 'chest', head: 'neck' };
for (const s of 'LR') Object.assign(PARENT, { ['arm' + s]: 'chest', ['fore' + s]: 'arm' + s, ['hand' + s]: 'fore' + s, ['fing' + s]: 'hand' + s, ['tips' + s]: 'fing' + s, ['thigh' + s]: 'root', ['shin' + s]: 'thigh' + s, ['foot' + s]: 'shin' + s });
const order = ['root', ...BONES];
function quat(m) {   // column-major 3x3 -> xyzw
  const [a, b, c, d, e, f, g, h, i] = m, t = a + e + i; let q;
  if (t > 0) { const s = Math.sqrt(t + 1) * 2; q = [(f - h) / s, (g - c) / s, (b - d) / s, s / 4]; }
  else if (a > e && a > i) { const s = Math.sqrt(1 + a - e - i) * 2; q = [s / 4, (d + b) / s, (g + c) / s, (f - h) / s]; }
  else if (e > i) { const s = Math.sqrt(1 + e - a - i) * 2; q = [(d + b) / s, s / 4, (h + f) / s, (g - c) / s]; }
  else { const s = Math.sqrt(1 + i - a - e) * 2; q = [(g + c) / s, (h + f) / s, s / 4, (b - d) / s]; }
  const l = Math.hypot(...q); return q.map((x) => x / l);
}
function globals(sex, look, pose) {       // joint matrices of a pose: rotation (9) + position
  const d = new Models.Dyn(40000); Models.human(d, 0, 0, 0, 0, pose, look);
  const B = Models.boneMatrices, o = { root: { r: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 0] } };
  BONES.forEach((b, k) => { const m = Array.from(B.slice(k * 12, k * 12 + 12)), r = m.slice(0, 9), p = REST[sex][b]; o[b] = { r, t: [0, 1, 2].map((q) => r[q] * p[0] + r[q + 3] * p[1] + r[q + 6] * p[2] + m[9 + q]) }; });
  return o;
}
function local(G, b) {
  const c = G[b], p = G[PARENT[b]]; if (!p) return { q: [0, 0, 0, 1], t: [0, 0, 0] };
  const d = [0, 1, 2].map((k) => c.t[k] - p.t[k]), T = (v) => [0, 1, 2].map((k) => p.r[k * 3] * v[0] + p.r[k * 3 + 1] * v[1] + p.r[k * 3 + 2] * v[2]);
  return { t: T(d).map((x) => x / 10), q: quat([...T(c.r.slice(0, 3)), ...T(c.r.slice(3, 6)), ...T(c.r.slice(6, 9))]) };
}
const C = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255), dark = [0.02, 0.02, 0.025];
const lips = (s, f) => f ? [s[0] * 0.84, s[1] * 0.5, s[2] * 0.52] : [s[0] * 0.84, s[1] * 0.66, s[2] * 0.62];
const CAST = {
  Player: ['m', 'head eyes brows foreArm upperArm tee pants shoes hairShort', '#c98e66', '#16110e', '#1fa3a8', '#c8b48a', '#f2f2f2', '#1c1c1c'],
  Wayan: ['m', 'head eyes brows foreArm shirtLong sarong foot sandals udeng hairBuzz', '#b9784f', '#16110e', '#f2f2ee', '#5b4636', '#3a2a1c', '#f2f2ee'],
  Ketut: ['m', 'head eyes brows foreArm upperArm tee shorts leg shoes cap shades hairBuzz', '#8f5a3a', '#16110e', '#d9d9d4', '#3d4a3a', '#2f3e5a', '#c62f3a'],
  Komang: ['m', 'head eyes brows foreArm upperArm tank chestSkin shorts leg foot sandals hairCurly', '#d3a07a', '#2b1d15', '#46a06a', '#e8b04a', '#1c1c1c', '#1c1c1c'],
  Ayu: ['f', 'head eyes brows foreArm upperArm tee skirt leg foot sandals hairLong', '#dcae8c', '#2b1d15', '#f0c14a', '#5b2e3b', '#7a5a3a', '#1c1c1c'],
  Sari: ['f', 'head eyes brows foreArm shirtLong sarong foot sandals hairBun', '#c98e66', '#1d1612', '#e9b9c4', '#7a2f35', '#7a5a3a', '#1c1c1c'],
  Dewi: ['f', 'head eyes brows foreArm shirtLong pants shoes hairBob', '#dcae8c', '#4a3122', '#7a8fb5', '#1e1e22', '#c8b48a', '#1c1c1c']
};
for (const nm in CAST) {
  const [sex, parts, sk, hr, sh, pa, so, ha] = CAST[nm], s = C(sk), P = C(pa);
  const pal = [s, lips(s, sex === 'f'), C(hr), C('#e4dfd8'), C('#3b2616'), dark, C(sh), P, C(so), C('#ece9e2'), C(ha), P.map((x) => x * 0.42)];
  const look = Object.assign({}, Models.playerLook, { fem: sex === 'f', wide: 1, tall: 1, _w: null, _pal: null });
  const v = [], idx = [], J = [], W = [];
  for (const q of parts.split(' ')) {
    const r = MESHES.people.mesh[sex][0][q], base = v.length, n = r[0];
    const p = new Int16Array(bin, r[3], n * 3), nn = new Int8Array(bin, r[4], n * 3), sl = new Uint8Array(bin, r[5], n * 2), b = new Uint8Array(bin, r[6], n * 3), w = new Uint8Array(bin, r[7], n * 3), ii = new Uint16Array(bin, r[8], r[1]);
    for (let i = 0; i < n; i++) {
      const c = pal[sl[i * 2]], a = sl[i * 2 + 1] / 255 * 1.2, slot = sl[i * 2];
      v.push([p[i * 3] / 1500, p[i * 3 + 1] / 1500, p[i * 3 + 2] / 1500, nn[i * 3], nn[i * 3 + 1], nn[i * 3 + 2], 0, 0, c[0] * a, c[1] * a, c[2] * a, 1, slot < 2 ? 'skin' : (slot > 2 && slot < 6 ? 'eye' : (slot === 2 ? 'hair' : 'cloth'))]);
      J.push([b[i * 3] + 1, w[i * 3 + 1] ? b[i * 3 + 1] + 1 : 0, w[i * 3 + 2] ? b[i * 3 + 2] + 1 : 0, 0]); W.push([w[i * 3], w[i * 3 + 1], w[i * 3 + 2], 0]);
    }
    for (const i of ii) idx.push(i + base);
  }
  const g = new GLB(), rest = { root: { r: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 0] } }; BONES.forEach((b) => { rest[b] = { r: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: REST[sex][b] }; });
  g.j.meshes.push({ name: 'SK_' + nm, primitives: prims(g, v.length, idx, (i) => v[i], { j: (i) => J[i], w: (i) => W[i] }) });
  order.forEach((b) => { const l = local(rest, b); g.j.nodes.push({ name: b, translation: l.t, rotation: l.q, children: order.map((c, i) => PARENT[c] === b ? i : -1).filter((i) => i >= 0) }); });
  g.j.nodes.forEach((n) => { if (!n.children.length) delete n.children; });
  const ib = new Float32Array(16 * order.length); order.forEach((b, k) => { const t = rest[b].t; [0, 5, 10, 15].forEach((d) => { ib[k * 16 + d] = 1; }); for (let q = 0; q < 3; q++) ib[k * 16 + 12 + q] = -t[q] / 10; });
  g.j.skins = [{ name: 'SKEL_' + nm, joints: order.map((_, i) => i), skeleton: 0, inverseBindMatrices: g.acc(ib, 'MAT4') }];
  g.j.nodes.push({ name: 'SK_' + nm, mesh: 0, skin: 0 }); g.j.scenes[0].nodes = [0, order.length];
  g.j.animations = [['Idle', 0], ['Walk', 14], ['Run', 58]].map(([an, sp]) => {
    const cyc = Models.cycleLength(sp), dur = sp ? cyc / sp : 2, K = 24, ch = {}, tm = new Float32Array(K + 1);
    for (let k = 0; k <= K; k++) {
      tm[k] = dur * k / K;
      const G = globals(sex, look, { phase: k / K * Math.PI * 2, run: an === 'Run' ? 1 : 0, sprint: 0, punch: 0, down: 0, moving: sp ? 1 : 0, cycle: cyc, lod: 2 });
      if (!sp) { const y = 0.035 * Math.sin(k / K * Math.PI * 2); for (const b of BONES) if (!/thigh|shin|foot|hips/.test(b)) G[b].t[1] += y; }       // breathing
      order.forEach((b) => { const l = local(G, b), c = ch[b] || (ch[b] = { q: [], t: [] }), p = c.q.slice(-4); if (p.length && p.reduce((a, x, i) => a + x * l.q[i], 0) < 0) l.q = l.q.map((x) => -x); c.q.push(...l.q); c.t.push(...l.t); });
    }
    const A = { name: nm + '_' + an, samplers: [], channels: [] }, ti = g.acc(tm, 'SCALAR', false, true);
    order.forEach((b, i) => { for (const [k, pth, ty] of [['q', 'rotation', 'VEC4'], ['t', 'translation', 'VEC3']]) { A.channels.push({ sampler: A.samplers.length, target: { node: i, path: pth } }); A.samplers.push({ input: ti, output: g.acc(new Float32Array(ch[b][k]), ty), interpolation: 'LINEAR' }); } });
    return A;
  });
  g.save('people/' + nm + '.glb');
}

/* ---------------- scene ---------------- */
const sp = World.getSpawn();
fs.writeFileSync(path.join(OUT, 'scene.json'), JSON.stringify({ kit: res.kit, map: names, spawn: [sp.x, Ground.heightAt(sp.x, sp.y), sp.y], size: [WW, WH], water: Ground.WATER_LEVEL, lamps: res.lights.lamps.length, people: Object.keys(CAST) }));
let inst = 0; for (const k in res.kit) inst += res.kit[k].length / 12;
console.log('kit parts', Object.keys(MESHES.kit).length, 'instances', inst, '| map meshes', names.length, '| people', Object.keys(CAST).length, '->', OUT);
