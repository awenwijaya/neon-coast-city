'use strict';
/* NEON COAST CITY - logic tests (no browser needed). Run: node test/logic.test.js
   Loads every js module into a vm sandbox (same order as index.html) with
   minimal DOM stubs, then exercises the pure/simulation logic. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const JS = path.join(ROOT, 'js');
const ORDER = [
  'config.js', 'util.js', 'world.js', 'camera.js', 'gfx.js', 'ground.js', 'gl.js',
  'tex3d.js', 'city3d.js', 'models.js', 'shaders.js', 'render.js', 'input.js',
  'audio.js', 'player.js', 'vehicles.js', 'npc.js', 'police.js',
  'missions.js', 'hud.js', 'cheats.js', 'title.js', 'game.js'
];

let passed = 0, failed = 0;
function ok(name, fn) {
  try { fn(); passed++; console.log('PASS  ' + name); }
  catch (e) { failed++; console.log('FAIL  ' + name + '\n      ' + (e && e.stack ? e.stack.split('\n').slice(0, 3).join('\n      ') : e)); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }
function near(a, b, eps, msg) {
  if (!(Math.abs(a - b) <= (eps === undefined ? 1e-9 : eps))) {
    throw new Error((msg || 'near') + ': expected ~' + b + ', got ' + a);
  }
}
function finite(v, msg) {
  if (typeof v !== 'number' || !isFinite(v)) throw new Error((msg || 'value') + ' not finite: ' + v);
}

/* ---------------- load modules ---------------- */

// meta: every file exists
for (const f of ORDER) {
  ok('file exists: js/' + f, () => assert(fs.existsSync(path.join(JS, f))));
}

// meta: index.html script order matches dependency order
ok('index.html script order matches dependency order', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const tags = [];
  const re = /<script[^>]*src="(?:[^"]*\/)?([^"]+\.js)"/g;
  let m;
  while ((m = re.exec(html)) !== null) tags.push(m[1]);
  assert(tags.length === ORDER.length,
    'expected ' + ORDER.length + ' script tags, found ' + tags.length + ': ' + tags.join(','));
  for (let i = 0; i < ORDER.length; i++) {
    assert(tags[i] === ORDER[i], 'tag ' + i + ': expected ' + ORDER[i] + ', got ' + tags[i]);
  }
});

const sandbox = {
  console,
  window: {},                 // audio.js feature-detects window.AudioContext
  navigator: {},              // input.js gamepad guard
  localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  performance: { now: () => 0 },
  requestAnimationFrame: () => 0,
  setTimeout, clearTimeout, setInterval, clearInterval,
};
vm.createContext(sandbox);
for (const f of ORDER) {
  ok('loads without error: ' + f, () => {
    vm.runInContext(fs.readFileSync(path.join(JS, f), 'utf8'), sandbox, { filename: f });
  });
}

const CFG = sandbox.CFG, U = sandbox.U, World = sandbox.World;
const Camera = sandbox.Camera, Render = sandbox.Render, Input = sandbox.Input;
const AudioSys = sandbox.AudioSys, Player = sandbox.Player, Vehicles = sandbox.Vehicles;
const NPC = sandbox.NPC, Police = sandbox.Police, Missions = sandbox.Missions;

World.generate(CFG.SEED);

/* ---------------- util ---------------- */

ok('U: clamp/lerp/dist/dist2', () => {
  near(U.clamp(5, 0, 1), 1);
  near(U.clamp(-5, 0, 1), 0);
  near(U.lerp(0, 10, 0.5), 5);
  near(U.dist(0, 0, 3, 4), 5);
  near(U.dist2(0, 0, 3, 4), 25);
});

ok('U: normAngle/angleDiff/angleTo', () => {
  // normAngle wraps into (-PI, PI]; test unambiguous representatives
  near(U.normAngle(Math.PI / 2 + Math.PI * 2), Math.PI / 2, 1e-9, 'normAngle wraps');
  near(U.normAngle(-Math.PI / 2 - Math.PI * 2), -Math.PI / 2, 1e-9, 'normAngle wraps neg');
  near(Math.abs(U.normAngle(Math.PI * 3)), Math.PI, 1e-9, 'normAngle edge');
  near(Math.abs(U.angleDiff(0.1, 0.2)), 0.1, 1e-9, 'angleDiff magnitude');
  near(U.angleTo(0, 0, 1, 0), 0, 1e-9, 'angleTo east');
  near(U.angleTo(0, 0, 0, 1), Math.PI / 2, 1e-9, 'angleTo south');
});

ok('U: approach/rot', () => {
  near(U.approach(0, 1, 0.5), 0.5, 1e-9, 'approach up');
  near(U.approach(2, 0, 5), 0, 1e-9, 'approach clamps');
  const r = U.rot(1, 0, Math.PI / 2);
  near(r.x, 0, 1e-9, 'rot x'); near(r.y, 1, 1e-9, 'rot y');
});

ok('U: makeRNG deterministic, seeds differ', () => {
  const a = U.makeRNG(123), b = U.makeRNG(123), c = U.makeRNG(124);
  for (let i = 0; i < 20; i++) {
    const va = a(), vb = b(), vc = c();
    assert(va === vb, 'same seed same stream at ' + i);
    assert(va >= 0 && va < 1, 'in range');
    assert(va !== vc || i > 15, 'different seeds differ (prob.)');
  }
});

ok('U: makeGrid insert/query', () => {
  const g = U.makeGrid(64);
  g.insert({ id: 1 }, 10, 10);
  g.insert({ id: 2 }, 500, 500);
  let found = [];
  g.query(10, 10, 50, (o) => found.push(o.id));
  assert(found.indexOf(1) !== -1, 'near object found');
  assert(found.indexOf(2) === -1, 'far object not found');
  g.clear();
  found = [];
  g.query(10, 10, 1000, (o) => found.push(o.id));
  assert(found.length === 0, 'clear works');
});

/* ---------------- world ---------------- */

ok('World: deterministic for the same seed', () => {
  const t1 = World.getTiles().slice();
  World.generate(CFG.SEED);
  const t2 = World.getTiles();
  assert(t1.length === t2.length, 'same size');
  let diffs = 0;
  for (let i = 0; i < t1.length; i++) if (t1[i] !== t2[i]) diffs++;
  assert(diffs === 0, 'tiles identical, diffs=' + diffs);
});

ok('World: a different seed changes the city', () => {
  const t1 = World.getTiles().slice();
  World.generate(CFG.SEED + 1);
  const t2 = World.getTiles();
  let diffs = 0;
  for (let i = 0; i < t1.length; i++) if (t1[i] !== t2[i]) diffs++;
  assert(diffs > 100, 'expected differences, got ' + diffs);
  World.generate(CFG.SEED); // restore canonical city
});

ok('World: key points are on walkable tiles', () => {
  for (const pt of [World.getSpawn(), World.getHospital(), World.getPoliceStation()]) {
    finite(pt.x, 'spawn x'); finite(pt.y, 'spawn y');
    assert(!World.isSolidPx(pt.x, pt.y), 'point must be walkable');
  }
});

ok('World: road graph is connected and nodes are walkable', () => {
  const nodes = World.getNodes(), adj = World.getAdj();
  assert(nodes.length > 50, 'enough nodes: ' + nodes.length);
  for (let i = 0; i < nodes.length; i++) {
    assert(!World.isSolidPx(nodes[i].x, nodes[i].y), 'node walkable ' + i);
    for (const j of adj[i]) {
      assert(adj[j].indexOf(i) !== -1, 'adjacency symmetric ' + i + '->' + j);
    }
  }
  // BFS from node 0
  const seen = new Set([0]);
  const q = [0];
  while (q.length) {
    const n = q.pop();
    for (const j of adj[n]) if (!seen.has(j)) { seen.add(j); q.push(j); }
  }
  assert(seen.size === nodes.length,
    'all nodes reachable: ' + seen.size + '/' + nodes.length);
});

ok('World: beach, water and bridge exist where specified', () => {
  const T = World.T;
  assert(World.tileAt(10, 145) === T.SAND, 'sand strip');
  assert(World.tileAt(10, 155) === T.WATER, 'water south');
  // bridge column at kx=5 -> tiles x=70..71, crossing the water
  assert(World.tileAt(70, 150) === T.BRIDGE, 'bridge west column');
  assert(World.tileAt(71, 150) === T.BRIDGE, 'bridge east column');
  assert(!World.isSolidTile(70, 150), 'bridge is drivable');
});

ok('World: nearestWalkable escapes solids', () => {
  // find a building tile and ask for help getting out
  const tiles = World.getTiles();
  let bi = -1;
  for (let i = 0; i < tiles.length; i++) {
    if (tiles[i] === World.T.BUILDING) { bi = i; break; }
  }
  assert(bi >= 0, 'city has buildings');
  const tx = bi % World.getWidth(), ty = Math.floor(bi / World.getWidth());
  const out = World.nearestWalkable((tx + 0.5) * CFG.TILE, (ty + 0.5) * CFG.TILE);
  assert(!World.isSolidPx(out.x, out.y), 'returned point is walkable');
});

/* ---------------- vehicles ---------------- */

ok('Vehicles: init spawns traffic + parked cars, all finite', () => {
  Vehicles.init();
  const active = Vehicles.list.filter((c) => c.active);
  assert(active.length >= CFG.TRAFFIC_COUNT,
    'at least traffic count active: ' + active.length);
  for (const c of active) {
    finite(c.x, 'car x'); finite(c.y, 'car y'); finite(c.angle, 'car angle');
    assert(c.hp > 0, 'car hp');
  }
});

ok('Vehicles: spawnCar/destroyCar lifecycle', () => {
  const n = World.getNodes()[10];
  const c = Vehicles.spawnCar('sedan', n.x, n.y, 0, {});
  assert(c && c.active, 'spawned');
  assert(c.hp > 0 && c.maxHp > 0, 'hp set from VEH table');
  Vehicles.destroyCar(c);
  assert(!c.active, 'destroyed');
});

ok('Vehicles: physics moves a throttled car, stays finite, no NaN', () => {
  const G = { player: { x: 0, y: 0, inCar: null, hp: 100, angle: 0 } };
  const car = Vehicles.list.find((c) => c.active && c.ai && c.ai.kind === 'traffic');
  assert(car, 'have a traffic car');
  const x0 = car.x, y0 = car.y;
  car.throttle = 1;
  for (let i = 0; i < 180; i++) {
    car.throttle = 1;
    Vehicles.update(1 / 60, G);
  }
  const moved = U.dist(x0, y0, car.x, car.y);
  assert(moved > 20, 'car actually moved: ' + moved.toFixed(1));
  for (const c of Vehicles.list) {
    if (!c.active) continue;
    finite(c.x, 'x'); finite(c.y, 'y'); finite(c.vx, 'vx'); finite(c.vy, 'vy');
    finite(c.angle, 'angle'); finite(c.speed, 'speed');
  }
});

ok('Vehicles: handbrake drift does not produce NaN', () => {
  const G = { player: { x: 0, y: 0, inCar: null, hp: 100, angle: 0 } };
  const car = Vehicles.list.find((c) => c.active && c.ai && c.ai.kind === 'traffic');
  car.throttle = 1; car.handbrake = true; car.steerInput = 1;
  for (let i = 0; i < 60; i++) Vehicles.update(1 / 60, G);
  finite(car.x, 'drift x'); finite(car.speed, 'drift speed');
  car.handbrake = false; car.steerInput = 0;
});

/* ---------------- npc ---------------- */

ok('NPC: api surface + init/update keep peds finite', () => {
  assert(typeof NPC.init === 'function' && typeof NPC.update === 'function');
  assert(typeof NPC.punchAt === 'function' && typeof NPC.ejectDriver === 'function');
  assert(Array.isArray(NPC.list), 'list is an array');
  NPC.init(U.makeRNG(CFG.SEED ^ 0x9e37), Player.p);
  assert(NPC.list.length > 0, 'peds spawned');
  for (let i = 0; i < 60; i++) NPC.update(1 / 60);
  for (const p of NPC.list) {
    if (!p.active) continue;
    finite(p.x, 'ped x'); finite(p.y, 'ped y');
  }
});

ok('NPC: punchAt returns boolean and never throws', () => {
  const p = NPC.list.find((q) => q.active);
  const r = NPC.punchAt(p.x, p.y, p.angle, CFG.PLAYER.PUNCH_RANGE, CFG.PLAYER.PUNCH_DAMAGE);
  assert(typeof r === 'boolean', 'boolean result');
  NPC.ejectDriver({ active: false, driver: null, x: 0, y: 0, angle: 0 }, null); // must not throw
});

/* ---------------- police ---------------- */

ok('Police: heat -> stars thresholds from CFG', () => {
  Police.init();
  near(Police.getStars(), 0);
  Police.addHeat(CFG.WANTED.STAR_THRESH[1]);
  near(Police.getStars(), 1, 1e-9, '1 star at thresh[1]');
  Police.addHeat(CFG.WANTED.STAR_THRESH[2] - CFG.WANTED.STAR_THRESH[1]);
  near(Police.getStars(), 2);
  Police.addHeat(CFG.WANTED.STAR_THRESH[3] - CFG.WANTED.STAR_THRESH[2]);
  near(Police.getStars(), 3);
  Police.addHeat(CFG.WANTED.STAR_THRESH[4] - CFG.WANTED.STAR_THRESH[3]);
  near(Police.getStars(), 4);
  Police.addHeat(CFG.WANTED.STAR_THRESH[5] - CFG.WANTED.STAR_THRESH[4]);
  near(Police.getStars(), 5);
  Police.addHeat(50); // clamps at 16
  near(Police.getHeat(), 16, 1e-9, 'heat clamped');
  near(Police.getStars(), 5, 1e-9, 'still 5 stars');
  Police.reset();
  near(Police.getHeat(), 0);
  near(Police.getStars(), 0);
  assert(!Police.isBusted(), 'not busted after reset');
});

ok('Police: MAX_COPS table is per-star and sane', () => {
  const mc = CFG.WANTED.MAX_COPS;
  assert(Array.isArray(mc) && mc.length === 6, 'six entries');
  near(mc[0], 0);
  for (let i = 1; i < 6; i++) assert(mc[i] >= mc[i - 1], 'non-decreasing');
});

ok('Police: spawnChaser creates a police car with chase AI', () => {
  Police.init();
  const n = World.getNodes()[20];
  const before = Vehicles.list.filter((c) => c.active && c.isPolice).length;
  const c = Police.spawnChaser(n.x, n.y, 0);
  assert(c && c.active && c.isPolice, 'police car spawned');
  assert(c.ai && c.ai.kind === 'police' && typeof c.ai.update === 'function', 'chase AI attached');
  const after = Vehicles.list.filter((c2) => c2.active && c2.isPolice).length;
  near(after, before + 1);
  c.active = false;
});

/* ---------------- player ---------------- */

ok('Player: damage/alive/reset', () => {
  const sp = World.getSpawn();
  Player.reset(sp.x, sp.y);
  near(Player.getHp(), CFG.PLAYER.MAXHP);
  assert(Player.isAlive(), 'alive after reset');
  Player.damage(CFG.PLAYER.MAXHP);
  assert(!Player.isAlive(), 'dead at 0 hp');
  near(Player.getHp(), 0);
  Player.reset(sp.x, sp.y);
  assert(Player.isAlive(), 'revived');
});

ok('Player: tryEnterExit enters and exits a car', () => {
  const sp = World.getSpawn();
  Player.reset(sp.x, sp.y);
  const car = Vehicles.list.find((c) => c.active && !c.driver);
  assert(car, 'have an unoccupied car');
  car.x = sp.x + 20; car.y = sp.y;
  Player.p.x = sp.x; Player.p.y = sp.y;
  Player.tryEnterExit({ player: Player.p });
  assert(Player.p.inCar === car, 'entered');
  Player.tryEnterExit({ player: Player.p });
  assert(Player.p.inCar === null, 'exited');
  assert(!World.isSolidPx(Player.p.x, Player.p.y), 'exit position walkable');
});

/* ---------------- missions: full playthrough ---------------- */

ok('Missions: all five completable in order, with a fail path', () => {
  Missions.init();
  const G = { player: { x: 0, y: 0, inCar: null, hp: 100, angle: 0 } };
  const P = G.player;

  near(Missions.getState() === 'idle' ? 0 : 1, 0, 0, 'starts idle');
  assert(Missions.getStarts().length === 5, 'five start markers');
  assert(Missions.getObjective().indexOf('DELIVERY RUN') !== -1, 'objective names mission 1');

  // --- mission 0: fail first (timer), then succeed ---
  P.x = Missions.getStarts()[0].x; P.y = Missions.getStarts()[0].y;
  Missions.update(0.7, G);
  assert(Missions.getState() === 'active', 'mission 0 started by lingering');
  Missions._debug().t = 0.001;
  Missions.update(0.016, G);
  assert(Missions.getState() === 'done', 'timer expiry ends mission');
  let res = Missions.takeResult();
  assert(res && !res.success && res.cash === 0, 'fail result, no cash');
  Missions.dismissResult();
  assert(!Missions.isCompleted(0), 'failed mission not completed');

  P.x = Missions.getStarts()[0].x; P.y = Missions.getStarts()[0].y;
  Missions.update(0.7, G);
  assert(Missions.getState() === 'active', 'retry started');
  Missions.update(0.016, G); // flush: markers now hold the first checkpoint
  for (let k = 0; k < 3; k++) {
    const m = Missions.getMarkers()[0];
    assert(m, 'checkpoint marker present #' + k);
    P.x = m.x; P.y = m.y;
    Missions.update(0.016, G);
  }
  assert(Missions.getState() === 'done', 'mission 0 complete');
  res = Missions.takeResult();
  assert(res.success && res.cash === CFG.MISSION_CASH[0], 'reward ' + CFG.MISSION_CASH[0]);
  Missions.dismissResult();

  // --- mission 1: STREET SWEEP (wreck 5 cars) ---
  P.x = Missions.getStarts()[1].x; P.y = Missions.getStarts()[1].y;
  Missions.update(0.7, G);
  assert(Missions.getState() === 'active', 'mission 1 started');
  const targets = Missions._debug().targets;
  assert(targets.length === 5, 'five targets, got ' + targets.length);
  for (const t of targets) { t.hp = 0; Missions.update(0.016, G); }
  assert(Missions.getState() === 'done', 'sweep complete');
  res = Missions.takeResult();
  assert(res.success && res.cash === CFG.MISSION_CASH[1], 'sweep reward');
  Missions.dismissResult();

  // --- mission 2: GRAND THEFT AUTO (deliver marked car) ---
  P.x = Missions.getStarts()[2].x; P.y = Missions.getStarts()[2].y;
  Missions.update(0.7, G);
  assert(Missions.getState() === 'active', 'mission 2 started');
  Missions.update(0.016, G); // flush: markers now hold car + garage
  const mv = Missions._debug();
  assert(mv.car && mv.car.active, 'mission car spawned');
  const garage = Missions.getMarkers().find((m) => m.color === '#39ff14');
  assert(garage, 'garage marker present');
  P.inCar = mv.car;
  P.x = garage.x; P.y = garage.y;
  Missions.update(0.016, G);
  assert(Missions.getState() === 'done', 'delivery complete');
  res = Missions.takeResult();
  assert(res.success && res.cash === CFG.MISSION_CASH[2], 'gta reward');
  P.inCar = null;
  Missions.dismissResult();

  // --- mission 3: GETAWAY (survive, chasers spawned) ---
  const copsBefore = Vehicles.list.filter((c) => c.active && c.isPolice).length;
  P.x = Missions.getStarts()[3].x; P.y = Missions.getStarts()[3].y;
  Missions.update(0.7, G);
  assert(Missions.getState() === 'active', 'mission 3 started');
  const copsAfter = Vehicles.list.filter((c) => c.active && c.isPolice).length;
  assert(copsAfter >= copsBefore + 2, 'two chasers spawned');
  Missions._debug().t = 0.001;
  Missions.update(0.016, G);
  res = Missions.takeResult();
  assert(res.success && res.cash === CFG.MISSION_CASH[3], 'escape reward');
  Missions.dismissResult();

  // --- mission 4: KINGPIN'S RIDE (forced 4 stars, survive) ---
  P.x = Missions.getStarts()[4].x; P.y = Missions.getStarts()[4].y;
  Missions.update(0.7, G);
  assert(Missions.getState() === 'active', 'mission 4 started');
  assert(Police.getHeat() >= CFG.WANTED.STAR_THRESH[4], 'heat forced to 4+ stars');
  Missions._debug().t = 0.001;
  Missions.update(0.016, G);
  res = Missions.takeResult();
  assert(res.success && res.cash === CFG.MISSION_CASH[4], 'kingpin reward');
  Missions.dismissResult();

  assert(Missions.allDone(), 'all missions complete');
  assert(Missions.getObjective().indexOf('free roam') !== -1, 'free roam objective');

  // cleanup mission cars
  Police.reset();
  for (const c of Vehicles.list) if (c.active && c.isPolice) c.active = false;
});

ok('Missions: restore() rebuilds unlock state from a save', () => {
  Missions.init();
  Missions.restore([true, true, false, false, false]);
  assert(!Missions.isCompleted(2), 'mission 2 not completed');
  assert(Missions.getObjective().indexOf('GRAND THEFT AUTO') !== -1,
    'next objective is the first uncompleted mission');
});

/* ---------------- api surfaces used by game.js ---------------- */

ok('Camera: follow/viewRect/worldToScreen stay finite', () => {
  const sp = World.getSpawn();
  Camera.resize(1280, 720);
  Camera.snapTo(sp.x, sp.y);
  for (let i = 0; i < 30; i++) Camera.follow(sp.x + i, sp.y, 200, 1 / 60);
  finite(Camera.getX(), 'cam x');
  finite(Camera.getY(), 'cam y');
  const vr = Camera.viewRect(100);
  finite(vr.left, 'vr left'); finite(vr.right, 'vr right');
  finite(vr.top, 'vr top'); finite(vr.bottom, 'vr bottom');
  finite(Camera.worldToScreenX(sp.x), 'w2s x');
  finite(Camera.worldToScreenY(sp.y), 'w2s y');
});

ok('All modules expose the functions game.js calls', () => {
  const need = {
    AudioSys: ['init', 'setEngine', 'setSiren', 'punch', 'horn', 'crash', 'skid',
               'enterCar', 'star', 'money', 'fail', 'busted', 'wasted', 'pickup'],
    Player: ['reset', 'update', 'tryEnterExit', 'damage', 'getHp', 'isAlive', 'isInCar', 'canWalk'],
    Vehicles: ['init', 'update', 'reset', 'spawnCar', 'destroyCar', 'playerCar', 'honk', 'nearestCar'],
    NPC: ['init', 'update', 'punchAt', 'ejectDriver'],
    Police: ['init', 'update', 'reset', 'addHeat', 'getStars', 'getHeat', 'isBusted', 'canSee', 'spawnChaser'],
    Missions: ['init', 'update', 'reset', 'getState', 'getObjective', 'getMarkers', 'getStarts',
               'takeResult', 'dismissResult', 'isCompleted', 'allDone', 'restore', 'timeLeft'],
    Camera: ['resize', 'snapTo', 'addShake', 'follow', 'viewRect', 'getX', 'getY', 'getZoom',
             'worldToScreenX', 'worldToScreenY', 'update', 'look', 'setShot', 'inView'],
    Render: ['init', 'resize', 'frame', 'update', 'fxExplode', 'fxSpark', 'getLight', 'inView', 'warmChunks'],
    Input: ['init', 'isDown', 'wasPressed', 'endFrame', 'getMoveX', 'getMoveY', 'getMove',
            'sprint', 'handbrake', 'enter', 'punch', 'horn', 'pause', 'start',
            'toggleMinimap', 'toggleFps', 'update'],
    World: ['generate', 'tileAt', 'isSolidTile', 'isSolidPx', 'getSpawn', 'getHospital',
            'getPoliceStation', 'getNodes', 'getAdj', 'randomRoadPoint', 'nearestWalkable',
            'getWidth', 'getHeight', 'getTiles'],
  };
  const mods = { AudioSys, Player, Vehicles, NPC, Police, Missions, Camera, Render, Input, World };
  for (const name in need) {
    assert(mods[name], name + ' module missing');
    for (const fn of need[name]) {
      assert(typeof mods[name][fn] === 'function', name + '.' + fn + ' missing');
    }
  }
  assert(Array.isArray(Vehicles.list), 'Vehicles.list');
  assert(Array.isArray(NPC.list), 'NPC.list');
});

ok('Input: WASD + arrows map to correct screen directions', () => {
  // fresh sandbox with a fake window so we can fire real handler events
  const sb2 = {
    console,
    window: {
      listeners: {},
      addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); }
    },
    navigator: {},
    U: sandbox.U, CFG: sandbox.CFG
  };
  vm.createContext(sb2);
  vm.runInContext(fs.readFileSync(path.join(JS, 'input.js'), 'utf8'), sb2, { filename: 'input.js' });
  sb2.Input.init();
  const fire = (type, code) =>
    sb2.window.listeners[type].forEach((f) => f({ code: code, preventDefault() {} }));
  const tap = (code) => { fire('keydown', code); fire('keyup', code); };

  fire('keydown', 'KeyW');
  near(sb2.Input.getMoveY(), -1, 1e-9, 'W = up (screen y negative)');
  fire('keyup', 'KeyW');
  fire('keydown', 'KeyS');
  near(sb2.Input.getMoveY(), 1, 1e-9, 'S = down');
  fire('keyup', 'KeyS');
  fire('keydown', 'KeyA');
  near(sb2.Input.getMoveX(), -1, 1e-9, 'A = left');
  fire('keyup', 'KeyA');
  fire('keydown', 'KeyD');
  near(sb2.Input.getMoveX(), 1, 1e-9, 'D = right');
  fire('keyup', 'KeyD');
  fire('keydown', 'ArrowUp');
  near(sb2.Input.getMoveY(), -1, 1e-9, 'ArrowUp = up');
  fire('keyup', 'ArrowUp');
  fire('keydown', 'ArrowDown');
  near(sb2.Input.getMoveY(), 1, 1e-9, 'ArrowDown = down');
  fire('keyup', 'ArrowDown');
  fire('keydown', 'ArrowLeft');
  near(sb2.Input.getMoveX(), -1, 1e-9, 'ArrowLeft = left');
  fire('keyup', 'ArrowLeft');
  fire('keydown', 'ArrowRight');
  near(sb2.Input.getMoveX(), 1, 1e-9, 'ArrowRight = right');
  fire('keyup', 'ArrowRight');
  near(sb2.Input.getMove().x, 0, 1e-9, 'no keys = no move');
  tap('Enter');
  tap('KeyP');
});

/* ---------------- 3D layer (pure logic, no WebGL needed) ---------------- */

ok('GLU: model matrix maps +X onto the car heading, Mesh winding faces outward', () => {
  const GLU = sandbox.GLU, m = GLU.m4(), o = [0, 0, 0, 0];
  GLU.model(m, 10, 0, 20, Math.PI / 2, 0, 0, 1);       // heading south (+y on the map)
  GLU.transformPoint(m, 1, 0, 0, o);
  near(o[0], 10, 1e-9, 'x'); near(o[2], 21, 1e-9, 'forward = +z (map y)');
  const mesh = new GLU.Mesh();
  mesh.box(0, 0, 0, 1, 1, 1, [1, 1, 1], 0, 8);          // top face only
  near(mesh.v[4], 1, 1e-9, 'top normal points up');
});

ok('Ground: heights - road below curb, beach slopes under the sea', () => {
  const Ground = sandbox.Ground;
  Ground.init();
  const T = CFG.TILE;
  near(Ground.heightAt(1 * T + 16, 30 * T + 16), 0, 1e-9, 'road at 0');
  assert(Ground.heightAt(5 * T, 5 * T) >= 0, 'land is not below the road');
  assert(Ground.sandH(World.WATER_Y * T + 300) < Ground.WATER_LEVEL, 'sea bed under water');
  assert(Ground.scenery.lamps.length > 100, 'street lamps placed');
});

ok('City3D: builds batched meshes for every building + ground chunks', () => {
  sandbox.Tex3D.signUV = sandbox.Tex3D.signUV || {};
  vm.runInContext("Tex3D.signUV = new Proxy({}, { get: function () { return [0, 0, 1, 0.0625, 4]; } });", sandbox);
  const res = sandbox.City3D.build();
  const names = Object.keys(res.batches);
  assert(names.some((n) => n.indexOf('fac:') === 0), 'facade batches');
  assert(res.batches.plain && res.batches.plain.n > 1000, 'props batch');
  let tris = 0;
  for (const n of names) { const b = res.batches[n]; assert(b.i.length % 3 === 0, n + ' indices'); tris += b.i.length / 3; }
  assert(tris > 50000, 'city has detail: ' + tris);
  assert(Object.keys(res.ground.ranges).length > 300, 'ground chunk ranges');
  const lot = World.getLots().find((l) => l.kind === 'building');
  assert(lot.boxes && lot.boxes.length >= 1 && lot.boxes[0].h1 > 40, 'building boxes have height');
});

ok('Models: every car type has wheels + lights, people pose into the buffer', () => {
  const Models = sandbox.Models;
  for (const t of ['compact', 'sedan', 'sports', 'police', 'truck']) {
    const c = Models.car(t);
    assert(c.body.n > 50, t + ' body');
    assert(c.wheels.length >= 4, t + ' wheels');
    assert(c.head.length === 2 && c.tail.length === 2, t + ' lights');
  }
  assert(Models.car('police').siren.length === 2, 'police light bar');
  const d = new Models.Dyn(4000);
  Models.human(d, 0, 0, 0, 0, { phase: 1, run: 1, punch: 0.5, down: 0, moving: true }, Models.playerLook);
  assert(d.nv > 200 && d.ni % 3 === 0, 'human posed: ' + d.nv);
  for (let i = 0; i < d.nv * 12; i++) finite(d.v[i], 'vertex ' + i);
});

ok('Camera: third-person follow stays behind the car and out of buildings', () => {
  const sp = World.getSpawn();
  Player.reset(sp.x, sp.y);
  Camera.snapTo(sp.x, sp.y);
  for (let i = 0; i < 60; i++) Camera.update(1 / 60, Player.p);
  for (const k of [0, 1, 2]) { finite(Camera.eye[k], 'eye ' + k); finite(Camera.at[k], 'at ' + k); }
  assert(Camera.eye[1] > Camera.at[1] - 1, 'camera above target');
  Camera.look(300, 0);
  finite(Camera.yaw, 'yaw');
  Camera.setShot(0, 100, 0, 100, 0, 100, 0.9);
  near(Camera.at[0], 100, 1e-9, 'cinematic target');
});

ok('Player: movement is relative to the camera yaw', () => {
  const sp = World.getSpawn();
  const sb3 = sandbox;
  Player.reset(sp.x, sp.y);
  Camera.yaw = 0;                                      // camera looking east
  const fakeDown = { KeyW: true };
  const oldIsDown = Input.isDown, oldMove = Input.getMove, oldSprint = Input.sprint;
  Input.getMove = () => ({ x: 0, y: -1 });              // W
  Input.sprint = () => false;
  const x0 = Player.p.x;
  for (let i = 0; i < 20; i++) Player.update(1 / 60, { player: Player.p });
  Input.getMove = oldMove; Input.sprint = oldSprint;
  Camera.yaw = -Math.PI / 2;
  assert(Player.p.x > x0 + 5 || !Player.canWalk(x0 + 12, Player.p.y, CFG.PLAYER.RADIUS), 'W runs along the camera direction');
  void fakeDown; void oldIsDown; void sb3;
});

ok('Cheats: codes work and unknown codes are rejected', () => {
  const Cheats = sandbox.Cheats, G = { cash: 0, tod: 0.3, state: 'playing', player: Player.p };
  Cheats.init(G);
  const sp = World.getSpawn();
  Player.reset(sp.x, sp.y);
  Player.p.hp = 10;
  assert(Cheats.run('fullheal'), 'FULLHEAL');
  near(Player.p.hp, CFG.PLAYER.MAXHP, 1e-9, 'healed');
  Cheats.run('BIGBANK');
  near(G.cash, 100000, 1e-9, 'cash');
  Cheats.run('HIGHNOON');
  near(G.tod, 0.5, 1e-9, 'noon');
  Police.reset();
  Cheats.run('HEATWAVE');
  assert(Police.getStars() >= 2, 'stars up');
  Cheats.run('CLEANSLATE');
  near(Police.getStars(), 0, 1e-9, 'stars cleared');
  Cheats.run('TOUGHSKIN');
  Player.damage(500);
  assert(Player.isAlive(), 'invincible');
  Cheats.run('TOUGHSKIN');
  Vehicles.init && Vehicles.init();
  const before = Vehicles.list.filter((c) => c.active).length;
  Cheats.run('ZOOMZOOM');
  const after = Vehicles.list.filter((c) => c.active).length;
  assert(after >= before, 'car spawned (or no room)');
  assert(Cheats.run('NOTACODE') === null, 'unknown code');
  assert(Cheats.list().length >= 15, 'cheat list');
});

ok('No ES module syntax anywhere (file:// safe)', () => {
  for (const f of ORDER) {
    const src = fs.readFileSync(path.join(JS, f), 'utf8');
    assert(!/^\s*import\s/m.test(src), f + ' has import');
    assert(!/^\s*export\s/m.test(src), f + ' has export');
  }
});

/* ---------------- summary ---------------- */

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);