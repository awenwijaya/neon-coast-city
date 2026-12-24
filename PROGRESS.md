# NEON COAST CITY - PROGRESS

Last updated: 2026-12-24 (multiplayer: split screen + online)

## Phase status

- Phase 1 (plan): DONE - 18-file layout, deterministic seeded world, pure logic.
- Phase 2 (scaffold): DONE - index.html, style.css, js/config.js, js/util.js.
- Phase 3 (world): DONE - js/world.js, js/camera.js, js/render.js.
- Phase 4 (player/input/loop): DONE - js/player.js, js/input.js, js/game.js.
- Phase 5 (vehicles): DONE - js/vehicles.js (pool 60, arcade physics, traffic AI).
- Phase 6 (npc): DONE - js/npc.js (pool 96: walkers + traffic drivers).
- Phase 7 (police): DONE - js/police.js (heat/stars, chase AI, roadblocks, busted).
- Phase 8 (missions): DONE - js/missions.js (5 missions, pure state machine).
- Phase 9 (audio): DONE - js/audio.js (procedural WebAudio, silent failure).
- Phase 10 (tests): DONE - test/logic.test.js: **56 passed, 0 failed** (node).
- Phase 11 (manual review): DONE - see "Bugs found & fixed" below.
- Phase 12 (final checklist): see README.md + final report.
- Phase 13 (graphics overhaul + title screen, 2026-12-24): DONE - new
  js/gfx.js and js/title.js, js/render.js / js/hud.js / js/game.js /
  index.html / style.css rewritten, lot-based buildings in js/world.js.
  Tests: **61 passed, 0 failed**.
- Phase 14 (3D third-person, 2026-12-24): DONE - the top-down 2D view was
  replaced by a hand-written WebGL2 renderer and a third-person camera
  (mouse look, camera-relative movement, car chase cam). New js/gl.js,
  ground.js, tex3d.js, city3d.js, models.js, shaders.js; render.js,
  camera.js and title.js rewritten; input / player / hud / game adapted.
- Phase 15 (cheats, 2026-12-24): DONE - js/cheats.js, console on T or `,
  19 original codes. Tests: **82 passed, 0 failed**.
- Phase 16-18 (2026-12-24): DONE - graphics bug sweep and smooth people,
  judder fix (render interpolation), IK running animation (see below).
- Phase 19 (multiplayer, 2026-12-24): DONE - two-player split screen and
  online rooms (new js/net.js + server/server.js). Tests: **95 passed,
  0 failed** (incl. real-socket server tests).

- Phase 21 (Blender models, 2026-12-24): DONE in the browser game - people
  and buildings now come from js/meshes.js (see the end of this file).
  Tests: **99 passed, 0 failed**. Unreal project: imported and rendered.

## Files (all complete, no placeholders)

index.html, style.css, README.md, PROGRESS.md,
js/{config,util,world,camera,gfx,ground,gl,tex3d,meshes,city3d,models,shaders,render,
input,audio,player,vehicles,npc,police,missions,net,hud,cheats,title,game}.js,
server/server.js, test/logic.test.js

Script order in index.html (verified by test): config, util, world, camera,
gfx, ground, gl, tex3d, meshes, city3d, models, shaders, render, input, audio,
player, vehicles, npc, police, missions, net, hud, cheats, title, game.

## Key contracts (verified against source, not memory)

- CFG.WANTED: HEAT {pedestrian 1.3, cop 2.2, carjack 0.9, copCar 1.6,
  property 0.4}; STAR_THRESH [0,2,4.5,7.5,11,15] (index = stars);
  MAX_COPS [0,1,2,3,4,6] (per-star array); DECAY_DELAY 15; DECAY_RATE 0.4;
  ROADBLOCK_AT 3.
- World: generate(seed) is SYNCHRONOUS; tileAt(x,y) takes TILE coords;
  isSolidPx/tileAtPx/randomRoadPoint/nearestWalkable take pixels;
  getNodes() returns pixel coords {x,y,kx,ky}; getAdj() symmetric;
  bridge at tiles x=70..71; sand y>=142, water y>=148; spawn node (6,6),
  hospital (3,4), police station (8,4).
- Player.p = {x,y,angle,hp,inCar,punchCd,alive,hurtFlash}; game.js calls
  Player.tryEnterExit(G) on Input.enter(); punch heat is added by player.js
  (npc.js knockDown must NOT double-add - fixed).
- Input: wasPressed(code) is self-consuming; endFrame() clears per rendered
  frame; codes KeyW/A/S/D, Arrows, Shift*, Space, KeyE/J/H/P/M/F, Enter.
- Vehicles.update(dt, G) skips AI for driver==='player' cars; engine audio
  guarded when no player car; Game.onPlayerCarWrecked() called on player
  car blow-up (game.js implements it: 50 dmg + shake).
- AudioSys exports: init, setEnabled, isEnabled, setEngine, setSiren,
  setRadio, punch, horn, enterCar, crash, skid, pickup, money, fail, busted,
  wasted, star. (No 'honk' - npc.js fixed to use horn.)
- Police exports: init(rngFn), update(dt,G), reset(), addHeat, getStars,
  getHeat, isBusted, consumeBusted, canSee, spawnChaser(x,y,angle).
- Missions: idle->active->done; start by lingering 0.6 s on the start
  marker; api._debug() test hook; restore(completedArr) for saves.
- HUD is canvas-drawn (no DOM HUD); DOM #title (menu + controls panel),
  #overlay (pause/busted/wasted via className), #banner (mission results),
  #fade, #loading. Cash lives in game.js (G.cash), saved to
  localStorage ncc_save_v1 with mission completion flags.

## Bugs found & fixed (Phase 11 review + test-driven)

1. police.js: invalid hex literal `0xpolice` -> 0x9e3779b9 (parse error).
2. police.js: wrong player target fields (pl.car/player.dir) -> G.player
   + inCar handling; hoisted cars/i out of conditional (strict-mode
   ReferenceError when stars > 0).
3. police.js: local STAR_THRESH replaced with CFG.WANTED.STAR_THRESH
   semantics; MAX_COPS indexed per star (was Math.min(array, n) = NaN).
4. npc.js: bare `scatter(...)` call -> `api.scatter(...)` (ReferenceError
   on every punch/run-over - found by test suite).
5. npc.js: AudioSys.honk -> AudioSys.horn (method does not exist).
6. npc.js: punch heat double-add removed (player.js owns punch heat).
7. npc.js: api.init clears list (stale peds on re-init).
8. vehicles.js: player-car controls no longer zeroed by AI loop;
   lane offset uses forward bearing (right-hand traffic); collision-pair
   memo bounded (reset > 4096).
9. missions.js: DEFS missing `n` counts (checkpoints/targets/chasers never
   spawned - found by test suite).
10. missions.js: checkpoint marker pushed before consume check (stale
    marker for one frame; test loop re-stepped consumed cp).
11. game.js: Render.init() was never called (render.js defers T setup);
    siren audio + busted/wasted sounds wired in.
12. input.js: WASD vertical inverted - getMoveY gave +1 for W but screen
    y grows downward, so W walked the character DOWN (arrows were correct).
    Fixed + regression test "Input: WASD + arrows map to correct screen
    directions" (fires real handler events, asserts all 8 directions +
    facing angle). Verified in browser with trusted CDP key events:
    W/S/A/D/arrows all move the correct way, 150 px/s walk.

## Phase 13 - graphics overhaul & title screen

- World: per-tile random buildings replaced by BSP lots per block with
  districts (downtown, midtown, beach, residential, industrial). Lot =
  {x0,y0,x1,y1 tiles, kind building|parking|plaza|pool|lawn, floors 1-36,
  style glass|glassGold|deco|concrete|house|warehouse, color, neon, roof,
  sign, seed}. New exports: getDistrictName, getLots, getLotMap, lotAt.
- Gfx: procedural noise materials, baked facades (day + night window
  layers), per-box roofs (lazy), car sprites, glow / headlight sprites,
  palms and trees.
- Render: ground baked in 256 px chunks (LRU 110); perspective buildings
  (camera height 1500 / zoom, walls drawn far->near, then roofs by height,
  stacked podium/tower/crown boxes); keyed day/night lighting; soft shadow
  mask at 1/3 resolution; cloud shadows; additive lights; particles; post
  (vignette, grain, CSS grading).
- Title: DOM menu over the live simulation with scripted camera shots.
- Ambient population: Vehicles.setAmbient / NPC.setAmbient recycle far-away
  traffic and walkers to just outside the view (enabled by game.js init).
  TRAFFIC_COUNT 30, PED_COUNT 58, vehicle pool 72.

Bugs fixed in this phase:
13. Title screen was never visible: #overlay kept its "hidden" class
    (opacity 0). Replaced by the new DOM title screen.
14. CONTINUE never restored mission progress: Missions.restore() ran before
    Missions.init(), which wiped it. Order fixed in game.js startGame.
15. City looked like a random mosaic (every tile its own building height).
    Fixed by lot-based generation.
16. Escape was consumed globally before the title menu could use it; now
    only handled while playing/paused.

## Phase 14 - 3D third-person

- Coordinates: 3D X = map x, Y = up, Z = map y; 1 unit = 10 cm; car
  heading a faces (cos a, sin a). Camera.yaw -pi/2 looks north; pitch > 0
  looks down. Movement on foot is camera-relative (player.js).
- Render.frame({tod, cars, peds, player, markers, hurt, desat}) draws one
  frame; Render.update(dt, cars) advances effects; Render.inView(x,y,h,r)
  is the frustum test used by traffic / walker / police spawners so
  nothing pops in on screen.
- Pipeline: shadow map (2048, texel-snapped ortho around the camera) ->
  MSAA HDR scene (sky, ground chunks + far ground, city batches culled by
  1024-unit sectors, cars, people, water, sprites, decals, markers) ->
  resolve -> bloom (3 levels) -> composite (ACES, grade, vignette, grain).
- City geometry: ~650k vertices in ~30 batches, built in ~0.3 s.
- Title: Camera.setShot(eye, target, fov) driven by 5 scripted shots.

Bugs fixed in this phase:
17. Sky shader reused the key-light colour uniform for the sun glow (glow
    went blue-white at night). Split into uSkySun / uSunCol.
18. Camera collision treated water and tree tiles as walls (camera dived
    into the player over the beach). Only BUILDING tiles block it now.
19. Ground.heightAt crashed when called before Ground.init (camera test).
20. Dynamic people index buffer was bound while another VAO could be bound
    (would replace that VAO's index buffer). Bound to its own VAO now.
21. Terrain cells straddled the city edge (overlapping edge roads); grid
    now starts at -8960 so cell edges land on the city edges.
22. Cheat-spawned cars appeared outside the 52-unit enter reach.

## Phase 15 - cheats

- Cheats.run(code) returns the message or null; console is a DOM input
  (#cheat) that stops key propagation; Input ignores keys typed into an
  INPUT; game.js freezes the simulation while it is open.
- Hooks: Player.p.god (Player.damage ignores damage), Player.p.speedMul,
  car.boost (vehicles.js stepCar), Cheats.timeScale (clock speed),
  Police.clearWanted().

## Phase 16 - graphics bug sweep & smooth characters

- (Replaced in phase 21 by Blender meshes.) People rewritten in js/models.js: Dyn.lathe(m, rings, seg, ...) sweeps
  elliptical rings [y, rx, rz, cx, cz] with analytic normals. Profiles in PR
  (torso/pelvis M+F, head, hair styles, face parts, sleeves, hands, legs,
  shoes). LOD 0/1/2 by Manhattan distance (<520, <1300, else); player is
  always LOD 0. Old boxy figures were removed.
- Shoulders: torso upper rings widened and arm / sleeve top domes lowered
  so the deltoid line is continuous (no "puffed sleeve" bump).
- NPC.separate(): sort-and-sweep personal space (5.6 units) between
  walkers and against the player on foot; head-on walkers sidestep.
- Lit shader: uNearFade dithered fade for props near the camera (cars 20,
  people 9, city props 26); foliage (id 10) keeps its own normals on both
  faces and alpha-tests harder when a card is seen edge-on.
- Trees (city3d.js treeAt): 7 clusters x 4 randomly tilted cards with
  normals pointing out of the crown (no visible cross-planes).
- Lamp glow sprite: small hot core + soft halo (was a large white ball);
  far sprites boost alpha when clamped to the minimum pixel size.
- Shadows: slope-scaled, light-facing normal offset (uSunDir in litVS).
- Awnings: underside lowered and inset (was coplanar -> z-fighting
  checkerboard); top split into 8 stripes.
- Dynamic resolution: hysteresis with a 45 s cap after a drop, recovers
  +0.1 after 6 s of fast frames; gaps > 250 ms ignored.

## Phase 17 - judder fix

- Cause: fixed 60 Hz simulation drawn without interpolation. On 120 Hz
  (ProMotion) screens frames alternate 0 / 1 steps, and at 60 Hz rAF jitter
  gives 0 / 2 steps, so the player, cars and the camera following them
  moved in jerks and the whole city looked like it was shaking.
- game.js: snapState() before every step stores _ix/_iy/_ia on Player.p,
  Vehicles.list and NPC.list; frame() blends prev -> current by
  acc / FIXED_DT before Camera.update + render, then restoreState() puts
  the real state back. Moves > 60 units in one step (respawn / recycle)
  are not blended. The cheat console no longer zeroes acc.
- camera.js clearDist(): the first blocked 5-unit sample is refined by a
  7-step bisection, so the collision distance is continuous (it used to
  jump in 5-unit steps next to walls).
- Measured with Game._frame (headless): high-frequency jitter of the drawn
  position 2.0 -> 0.000 at 120 Hz (on foot and driving); camera rotating
  next to a wall: no pull-in jump above 1.5 units per frame.

## Phase 18 - running animation

- models.js: legs are now driven by a gait cycle and 2-bone IK instead of
  sine swings. Each foot follows a path: planted on the ground during
  stance (heel strike -> flat -> heel rise -> toe-off), then a Hermite
  swing with a heel kick for runners. Models.cycleLength(v) gives the
  stride length for a speed, from a cadence table (walk ~115, jog ~178,
  sprint ~246 steps per minute). IK reach is soft-limited so a leg eases
  into full extension instead of snapping straight.
- Walk, jog and sprint blend continuously from the drawn speed
  (pose.run 16-32 units/s, pose.sprint 58-82); pose.moving (0.8-14) blends
  to the idle stance. Running adds forward lean, a double-bounce body bob,
  hip / chest counter-rotation with the head held steady, bent elbows
  pumping with the opposite leg, and fists.
- render.js: gait() keeps per-character state (smoothed speed, phase), and
  the phase advances by distance travelled, so feet don't slide. The
  player uses PLG (not PL: that name is the point-light array).
- player.js: velocity eases in and out (vx / vy) instead of jumping to full
  speed, and analog stick magnitude is kept. Pedestrians walk at
  1.3-1.8 m/s and run (~5.8 m/s) when fleeing.
- Torso shoulder rings widened so the sleeve no longer pokes through the
  chest when the arms pump.
- Measured: stance foot slip 0.000 per frame for walk and jog; per-frame
  pose steps through idle -> jog -> sprint -> stop at 120 Hz: moving
  <= 0.11, run <= 0.11, sprint <= 0.04 (no pops); no joint acceleration
  spikes above ~5x the cycle mean.

## Phase 19 - multiplayer (split screen + online)

- Factories: Player.create(idx), Camera.create(), Input.pad('all'|'p1'|'p2').
  The globals Player / Camera stay player one / the main camera. A player
  controller has .pad, .cam, .seq (its own busted / wasted sequence), and
  p.ctrl points back to it.
- Camera view registry: Camera.setViews([...]), anyInView, anyInRect,
  shakeAt(amt, x, y) (distance-faded when there are 2+ views). Traffic,
  pedestrians and cops spawn / recycle against every player and view.
- render.js: Render.frame({ views: [{ cam, rect, hurt, desat }] }) draws
  each view into its viewport of the shared MSAA buffer (own shadow pass,
  chunks, lights); car and people poses are built once; bloom once, then
  the composite per view (uRect).
- hud.js: Hud.draw(G, w, h, views) clips per view (own radar with other
  players as arrows, name tags via cam.projectPoint, split death banners)
  and draws the online layer once (status, kill feed, chat, Tab board).
- game.js: G.mode single | split | online; G.players = local players' p.
  Split: shared cash, missions and wanted level; a respawn there calls
  Police.clearWanted() (not reset) so the partner's chase doesn't vanish.
  Police.takeBusted() says who got busted. PvP: Game.punchPlayers,
  run-overs (car of a local player faster than CFG.MP.CAR_HIT_SPEED), hits
  credited for 8 s (lastHit).
- net.js: each client simulates its own city; players' state goes out at
  20 Hz, remote players are drawn 120 ms in the past. Remote cars are proxy
  cars in Vehicles.list (remote: true, driver 'remote', no local physics,
  infinite mass in collisions). Parked cars are seeded (parkIdx), so key
  pN is the same car everywhere. Attacker detects the hit, victim applies
  it and reports its death; server keeps kills / deaths and the clock.
  Online: cheats off (Cheats.setEnabled), pause doesn't stop the sim
  (Input.setSuppressed).
- server/server.js: zero-dependency HTTP + RFC 6455 WebSocket. Serves only
  index.html, style.css, js/*.js, docs/images; WebSocket at /ws; rooms of
  CFG.MP.MAX_PLAYERS; sanitises every message; rate limits; idle and
  hello timeouts (browser pongs to the server's pings keep hidden tabs
  connected).
- Existing bugs fixed on the way: Player.p.x/y not following the car while
  driving (markers, checkpoints, garage and police sight used a stale
  spot); gamepad A toggled the car every frame while held; gamepad B left
  the handbrake stuck; gamepad triggers ignored; Police.reset() removed a
  police car the player was driving; edge presses lost on frames that ran
  no simulation step; a key held when the cheat console opened stayed
  down (Input.releaseAll).

## Known bugs

- None open. (Test suite: 95/95 passing as of this update.)

## Verification status

- 2026-12-24 (multiplayer): node test/logic.test.js 95 passed, 0 failed.
  Headless Chrome (CDP, one browser per client) against
  node server/server.js: title menu (Split Screen / Online), split screen
  (two views, tags, radars, P2 punch, pause, quit to title), online with two
  clients (see each other, punch -> 86 hp, wasted + kill feed + scores,
  chat, parked car p3 driven as a proxy on the other screen, Tab board,
  leave), zero JS errors. GPU (ANGLE/Metal, M1 Max) 1280x720: single 16.7
  ms, split 16.7 ms (p95 17.0), split at night 16.7 ms (p95 17.4).

- 2026-12-24 (phase 16): node --check clean on all js files; node
  test/logic.test.js 82 passed, 0 failed. Headless Chrome screenshots at
  1440x900 DPR 1.5-2: Palm Heights, Port District, Palm Park (trees), Ocean
  Drive dusk and night, Midtown midnight (lamp glows), downtown awnings,
  pedestrian lineup front / side / walk, punch and knock-down. Zero JS
  exceptions; 16.7 ms frames at render scale 1.0, render CPU ~0.4 ms.

- 2026-12-24 (3D + cheats): node --check clean on all 23 js files; node
  test/logic.test.js 82 passed, 0 failed. Headless Chrome (CDP, GPU via
  ANGLE/Metal) at 1280x720: zero JS exceptions or shader errors, ~16.7 ms
  per frame (vsync-capped 60 fps), 4x MSAA HDR. Screenshots checked:
  all five title shots, controls + cheats panel, downtown at 11:00 / 17:00 /
  22:00, Sunrise Beach at noon (palm and umbrella shadows), driving a
  sports car, night with police, KABOOM explosions, cheat console typing
  BIGBANK -> +$100,000.

- 2026-12-24: node --check clean on all 16 js files; node
  test/logic.test.js 61 passed, 0 failed. Headless Chrome (CDP) screenshots,
  zero JS exceptions: title (with and without a save), controls panel,
  downtown at noon / afternoon / sunset / night, Ocean Drive, Palm Heights,
  night driving with a police chase, pause, explosion, wasted. Simulation +
  render about 2.2 ms per frame at 1280x720 (headless).
- node --check: clean on all 15 js files (2026-12-17).
- node test/logic.test.js: 56 passed, 0 failed (2026-12-17).
- Browser smoke test (real Chromium, localhost:8000): PASS -
  loads with zero JS errors; Enter starts the game; 44 cars + 52 peds
  spawn; walking, car entry, driving (with collision damage), exiting all
  work; addHeat(11.5) -> 4 stars -> 4 cop cars spawn and chase; canvas
  renders (83 distinct color buckets, 100% non-black); pause/resume, M/F
  toggles work; BUSTED flow (cop grab -> overlay -> respawn at police
  station, stars cleared); WASTED flow (hp 0 -> respawn at hospital);
  25+ sim-seconds with zero NaN entities; day/night cycle advances.
  Note: headless tabs freeze requestAnimationFrame; verified via the
  Game._frame(dt) debug hook (documented in game.js).

## Bali map (2026-12-24)

- World.generate now builds a stylised Bali (224x204 tiles). It replaces the
  old city; World.SAND_Y / WATER_Y / BRIDGE_X are gone.
- Coastline: lon/lat points warped to tiles -> signed distance to the shore
  at every tile corner (getShore, shoreDist; > 0 inland). Beach profile,
  water depth, foam and sea-bed colour all come from it (Ground.shoreH, the
  uShore R16F texture in the water shader; keep both profiles in step).
- New tiles: MOUNT (solid, height from World.mountainAt), PADDY (walkable).
  New lot kinds: temple, runway. Thin walls smaller than a tile are listed
  by World.wallsAt and used by the player, cars and isSolidPx.
- Multiplayer protocol is 2, because the map differs from protocol 1.
- Bug fixed: pow() of a negative in the mission-marker shader (MSAA
  extrapolation) gave NaN pixels that bloom spread into black squares.
- Bug fixed: hydrants, bins and street trees were never placed (the
  "away from corners" test could not be true on any sidewalk tile).
- Checked: test/logic.test.js 97 passed; headless Chrome (Metal), 60 fps at
  1280x720: title shots, Kuta, Agung, Tanah Lot, bridge, airport, big map,
  split screen, two online clients.

## Phase 21 - Blender models

- tools/blender: people.py + buildings.py -> npz -> pack.py -> js/meshes.js
  (3.7 MB, base64, so index.html still works from file://). Do not edit it by
  hand; run build.sh.
- People: pieces per sex and LOD (0/1/2), up to 3 bones per vertex, skinned on
  the CPU in Dyn.skin. Gait and IK are unchanged. LOD distances 170/620
  (pedestrians) and 230/800 (players). A look is a list of pieces (wardrobe()).
- Buildings: City3D collects res.kit[part] = 12 floats per instance (x y z
  scale, cos sin pitch length, r g b seed). render.js drawKit culls and draws
  them instanced, LOD1 beyond 640 and in the shadow pass. Lots with styles
  other than house/deco/concrete still use the old facade textures.
- Shader ids: 17 window, 19 plaster, 20 brick, 21 skin, 22 cloth, 23 eyes,
  24 hair, 25 wood, 26 shop interior.
- Unreal: tools/unreal/export.js -> glTF + scene.json, import.py -> /Game/Neon
  and /Game/Maps/Bali. Export textures (Import/textures) were dumped once from
  the running game; export.js does not make them.
- Unreal: Nanite is off for all meshes (it dropped the palm leaves). Pictures:
  tools/unreal/shot.py in -game -RenderOffscreen; a scene capture in a
  commandlet has no sky light, so shadows come out black.
- Pitfall: with rendering on and no Xcode Metal Toolchain, UnrealEditor-Cmd
  quits early with exit code 0. Check the log for "NEON DONE".
