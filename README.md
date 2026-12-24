# NEON COAST CITY

A complete, playable open-world crime sandbox in full 3D with a third-person
over-the-shoulder camera and a modern neon-Miami look. Vanilla HTML + CSS +
JavaScript only — no frameworks, no libraries, no build tools, no external
assets. The 3D renderer is hand-written WebGL2; every texture and model is
generated procedurally at start-up; all sound is procedural WebAudio (fails
silently if unavailable). Needs a browser with WebGL2 (any current Chrome,
Edge, Firefox or Safari).

All names, characters and the city itself are original.

## How to run

Option A — just open it:

```
open index.html          # macOS
xdg-open index.html      # Linux
```

Option B — serve it (identical result):

```
cd ~/Projects/neon-coast-city
python3 -m http.server 8000
# then visit http://localhost:8000
```

No installation step exists. The game runs from `file://` directly.

## Controls

Click the game once to capture the mouse (Esc / P releases it and pauses).

| Key | Action |
|---|---|
| Mouse | look around / orbit the camera |
| WASD / Arrows | run (relative to the camera) / drive |
| Shift | sprint |
| E | enter car, carjack (throws the driver out), exit car |
| Left click / J | punch |
| V / mouse wheel | camera distance (near / normal / far) |
| H | horn |
| Space | handbrake / drift |
| P / Esc | pause (Esc again while paused: quit to title) |
| M | toggle radar / full city map |
| F | toggle FPS counter |
| T or ` | open the cheat console (see below) |
| Arrows / W S + Enter | title menu (Continue / New Game / Controls) |

Gamepad (optional): left stick move, right stick camera, A enter, B handbrake,
X punch, Y horn.

## Cheats

Press **T** (or the backtick key) while playing, type a code and press
Enter. The game pauses while the console is open; ↑ recalls the last code.
The codes are original to this game.

| Code | Effect |
|---|---|
| FULLHEAL | full health, repairs your car |
| BIGBANK | +$100,000 |
| CLEANSLATE | clear the wanted level |
| HEATWAVE | wanted level +2 stars |
| TOUGHSKIN | invincibility on/off |
| ZOOMZOOM / CITYCAR / HEAVYLOAD / SIRENSONG | sports car / compact / box truck / police cruiser next to you |
| NITRO | car boost on/off (more power and top speed) |
| QUICKFEET | fast running on/off |
| KABOOM | blow up every car near you |
| HIGHNOON / GOLDENHOUR / MIDNIGHT | set the time of day |
| TIMEWARP | fast clock on/off (12x) |
| BEACHDAY / DOWNTOWN | teleport |
| CHEATLIST | show every code |

## Gameplay

- **City**: 160x160 tiles generated deterministically from a fixed seed —
  road grid with intersections, sidewalks, a park, a beach strip, ocean and
  one bridge. Each city block is split (BSP) into lots by district: glass
  towers downtown, art-deco hotels on Ocean Drive, tile-roof houses in Palm
  Heights, warehouses in the Port District, plus parking lots, plazas, lawns
  and pools. Buildings and water block movement; everything else is
  walkable/drivable.
- **Traffic & pedestrians**: AI traffic follows the road graph in the right
  lane, slows for sharp turns, honks when blocked and reverses out when stuck.
  Pedestrians wander sidewalks/parks/beach, flee fast cars and punches, get
  knocked down (cartoonish — no gore) and respawn. Cars and walkers that
  drift far away are quietly moved to just outside the view, so the streets
  around the player stay busy.
- **Cars**: arcade physics with acceleration, braking, reverse, drifting
  (handbrake breaks lateral traction), collision damage, smoke when hurting,
  and cartoonish blow-outs. Car ownership is neutral: whoever sets
  `throttle`/`steerInput` drives the car (player, traffic AI or police AI).
- **Wanted level (0-5 stars)**: heat rises from crimes — carjacking (+0.9),
  jacking a police car (+1.6 more), running over or punching pedestrians
  (+1.3). Stars convert from heat thresholds in `CFG.WANTED.STAR_THRESH`.
  Cops spawn off-screen and chase/ram; roadblocks appear at 3+ stars. Heat
  decays after 15 s without crime while out of police sight.
- **BUSTED**: a cop car grabs you while you are on foot for ~0.7 s.
  You lose 15% of your cash and respawn at the police station.
- **WASTED**: health reaches 0 (including from your own car blowing up).
  You lose 10% of your cash and respawn at the hospital.
- **Missions** (unlock in order; start by standing on the cyan marker):
  1. DELIVERY RUN — hit 3 checkpoints in 45 s. Reward $250.
  2. STREET SWEEP — wreck 5 marked cars in 120 s. Reward $400.
  3. GRAND THEFT AUTO — steal the marked car and deliver it to the garage in 150 s. Reward $600.
  4. GETAWAY — survive 30 s with two cops on your tail. Reward $850.
  5. KINGPIN'S RIDE — the wanted level is forced to 4 stars; survive 60 s. Reward $1100.
- **Saving**: cash and mission progress persist in `localStorage`
  (`ncc_save_v1`). The title screen offers CONTINUE when a save exists.
- **Day/night**: a 6-minute full cycle with keyed lighting (sunrise, noon,
  golden hour, dusk, night). The sun moves east to west and building, tree
  and palm shadows follow it; windows, neon, street lamps and headlights
  switch on as it gets dark.

## Graphics

Everything is generated at runtime — there are no image or model files.

- **Renderer** (`js/render.js`, `js/shaders.js`, `js/gl.js`): hand-written
  WebGL2. HDR (RGBA16F where supported) with 4x MSAA, physically-inspired
  sun / sky / moon lighting driven by the time of day, a 2048²
  shadow map that follows the camera (texel-snapped so shadows never
  shimmer, 3x3 PCF soft edges), up to 12 dynamic point / spot lights
  (headlights, police light bars, fires, explosion flashes) plus a baked
  street-light map at night, distance fog that takes the sky's colour,
  bloom, ACES tone mapping, colour grading, vignette and film grain.
  Dynamic resolution keeps the frame rate up on slower GPUs.
- **City** (`js/city3d.js`): every building lot of the deterministic city
  becomes real 3D geometry — podium / tower / crown setbacks, glass curtain
  walls, art-deco hotels with ledges and neon tubes, concrete offices,
  tile-roof houses, warehouses with skylights. Roofs carry HVAC units,
  cooling towers, solar panels, water tanks, stair housings, helipads,
  rooftop pools and gardens and blinking aviation lights. Streets get curbs,
  street lamps, traffic signals, benches, hydrants, bins, dumpsters,
  fountains, hedges, palms and trees, beach umbrellas and lifeguard huts.
  Hills with the "NEON COAST" letters surround the city.
- **Ground** (`js/ground.js`): lane markings, crosswalks, sidewalks, pavers,
  sand and grass are baked into detailed near-camera textures (streamed in
  256-unit chunks) over a low-resolution map of the whole city.
- **Facades & textures** (`js/tex3d.js`, `js/gfx.js`): procedural window
  grids with day and night (lit window) layers, ground-floor shop fronts,
  palm fronds, leaves, bark, signs and tiling noise materials.
- **Sea**: animated waves, Fresnel reflection of the sky, sun / moon glitter,
  shoreline foam and a visible sandy sea floor in the shallows.
- **Cars & people** (`js/models.js`): lofted car bodies per type (compact,
  sedan, sports, police, box truck) with glass, working head / tail / brake
  lights, light bars and spinning, steering wheels; body roll and pitch.
  People are smooth lathed figures (no boxes): shaped torso, pelvis, limbs,
  hands and shoes, a face with eyes, brows, nose, mouth and ears, and varied
  hair (short, long, bun, curly, bald), hats, sunglasses, tees, tank tops,
  long sleeves, pants, shorts and skirts. Punch and knock-down poses;
  three levels of detail by distance; pedestrians keep personal space
  instead of walking through each other.
- **Walking & running**: legs use a gait cycle with inverse kinematics.
  The stance foot stays planted (no sliding), rolls from heel to toe and
  pushes off; runners kick the heel up behind them. Walk, jog and sprint
  blend smoothly with speed (stride and cadence grow together), with
  forward lean, body bounce, hip and shoulder counter-rotation, bent arms
  pumping and fists. The player speeds up and slows down smoothly, and
  pedestrians walk at a normal pace and run when they flee.
- **Trees & props**: tree crowns are built from randomly tilted leaf cards
  with canopy-shaped normals, so they read as soft rounded masses; props
  right in front of the camera dissolve with a dithered fade instead of
  filling the screen.
- **Resolution**: dynamic resolution drops only after sustained slow frames
  and climbs back to full sharpness once frame times recover.
- **Effects**: tire smoke and skid marks, sparks, fireball explosions with
  scorch decals, smoke and fire from wrecks, contact shadows.
- **Title screen**: an original logo over a live attract mode — the real
  city simulation runs behind the menu while a cinematic camera dollies and
  flies between shots (Ocean Drive at sunset, a drone over downtown, downtown
  at night at street level, the bay bridge at blue hour, Palm Park in the
  morning).

## Tests

```
node test/logic.test.js
```

82 assertions covering: math utilities, seeded-RNG determinism, world
determinism (same seed = same city) and road-graph connectivity, beach/water/
bridge placement, vehicle physics (no NaN, drift stability), pedestrian API,
wanted-level thresholds, police spawning, player damage/enter-exit, and a
full five-mission playthrough including a fail path, plus the 3D layer
(matrix maths, ground heights, city mesh build, car and people models),
the third-person camera, camera-relative movement and every kind of cheat.
Runs headless in Node — no browser, DOM or WebGL needed (all modules load
without touching the DOM until `init`).

## Project layout

```
index.html          WebGL + HUD canvases, title screen, overlays; 23 script tags in dependency order
style.css           fullscreen canvases, title / menu / overlay / cheat console styling
js/config.js        all tuning constants (CFG)
js/util.js          math helpers, seeded RNG (mulberry32), spatial grid
js/world.js         deterministic city generation, districts, building lots, road graph
js/camera.js        third-person orbit camera, collision, cinematic shots, projection
js/gfx.js           procedural tiling materials (asphalt, concrete, sand, roofs...)
js/ground.js        ground heights, scenery placement, ground / light-map baking
js/gl.js            WebGL2 helpers: matrices, mesh builder, buffers, textures
js/tex3d.js         facade, foliage, sign and effect textures
js/city3d.js        builds the 3D city: buildings, roofs, props, terrain, ground mesh
js/models.js        car models, wheels, posed people
js/shaders.js       GLSL: lit, shadow, sky, sea, sprites, decals, markers, post
js/render.js        WebGL2 renderer: shadows, lights, sea, effects, bloom, grading
js/input.js         keyboard + optional gamepad
js/audio.js         procedural WebAudio (engine, siren, radio, one-shots)
js/player.js        on-foot movement, punch, enter/exit/carjack
js/vehicles.js      car pool, arcade physics, traffic AI, collisions
js/npc.js           pedestrians + traffic drivers
js/police.js        heat/stars, cop chase AI, roadblocks, busted
js/missions.js      the five missions as a pure state machine
js/hud.js           canvas HUD: rotating radar, health, cash, stars, clock, speedometer, objective
js/cheats.js        cheat console and codes
js/title.js         title menu, controls panel, attract-mode camera
js/game.js          fixed-step loop, states, transitions, save/load
test/logic.test.js  headless test suite (node test/logic.test.js)
```

## Design decisions & deviations (noted per the brief)

- **The simulation is still 2D.** Physics, AI, missions and police work on
  the city map (x, y); the renderer lifts everything into 3D (map y becomes
  depth, heights come from `Ground.heightAt`). 1 unit = 10 cm.
- **HUD is a 2D canvas over the WebGL canvas** (no DOM HUD elements). The
  DOM is used only for the title menu, pause/busted/wasted screens, mission
  banners and the cheat console.
- **Ground is baked into 256-unit texture chunks** (cache of 44, one bake
  per frame) so street markings stay sharp up close without a huge texture.
- **Missions start by lingering on the marker** (~0.6 s) instead of a key
  press, because E is already bound to enter/carjack and would conflict.
- **BUSTED/WASTED cash penalties** (15%/10%) are our choice; the spec did not
  fix amounts.
- **Traffic variety uses `Math.random`** (car placement, honks, turns). Only
  world generation must be seed-deterministic; traffic randomness is a feature.
- `js/vehicles.js` is ~450 lines, slightly over the ~400-line guideline;
  splitting it further was judged not worth the indirection.
- Violence stays cartoonish: peds are knocked down and fade out (then respawn
  far away), cars flash smoke and blow out with a noise burst. No blood, no gore.

## Known limitations

- Audio needs a user gesture (browser autoplay policy): press Enter on the
  title screen to unlock it.
- Requires WebGL2. Without it a message is shown instead of the game.
- Shadows reach about 60 m around the camera; beyond that the city is lit
  but unshadowed (hidden by distance fog).
- The camera only collides with buildings, not with lamp posts or trees.
- Single bridge can gridlock if the player parks across it (AI reverses out
  eventually).
- No multiplayer, no cutscenes, no interior spaces.