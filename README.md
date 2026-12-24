<p align="center">
  <img src="docs/images/banner.jpg" alt="Neon Coast City: the title screen over the Bay Bridge at blue hour" width="100%">
</p>

<h3 align="center">An open-world crime sandbox in full 3D, written in vanilla JavaScript and hand-written WebGL2.</h3>

<p align="center">
  <img alt="Vanilla JS" src="https://img.shields.io/badge/vanilla-JavaScript-f7df1e?style=flat-square&logo=javascript&logoColor=black">
  <img alt="WebGL2" src="https://img.shields.io/badge/renderer-WebGL2-990000?style=flat-square&logo=webgl&logoColor=white">
  <img alt="No dependencies" src="https://img.shields.io/badge/dependencies-0-ff4f8b?style=flat-square">
  <img alt="No build step" src="https://img.shields.io/badge/build%20step-none-b44cff?style=flat-square">
  <img alt="Tests" src="https://img.shields.io/badge/tests-82%20passing-29e6ff?style=flat-square">
</p>

<p align="center">
  <a href="#-quick-start">Quick start</a> ·
  <a href="#-controls">Controls</a> ·
  <a href="#-missions">Missions</a> ·
  <a href="#-cheat-codes">Cheats</a> ·
  <a href="#-under-the-hood">Under the hood</a> ·
  <a href="#-tests">Tests</a>
</p>

---

**Neon Coast City** is a third-person open-city game with a modern neon-Miami
look. You can steal cars, outrun the police and work through five missions
across a coastal city of glass towers, art-deco hotels, palm-lined beaches and
a bay bridge. The city cycles from sunrise to midnight.

There are no frameworks, libraries, build tools or asset files. Every
building, car, person, texture and sound is **generated procedurally when the
game starts**, from about 8,700 lines of plain JavaScript. Open `index.html`
and play.

> All names, characters and the city itself are original. The game was made
> 100% with a local AI agent.

## 📸 Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/images/on-foot-golden-hour.jpg" alt="On foot at golden hour, downtown crosswalk with HUD, radar and mission objective"></td>
    <td width="50%"><img src="docs/images/sunset-beach.jpg" alt="A sports car on the beach at sunset with animated sea and the pier"></td>
  </tr>
  <tr>
    <td align="center"><sub>Golden hour, on foot downtown</sub></td>
    <td align="center"><sub>Sunset on the beach</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/images/night-drive-downtown.jpg" alt="Driving a red sports car through downtown at night with lit windows and street lamps"></td>
    <td width="50%"><img src="docs/images/police-chase.jpg" alt="A four-star police chase at night, the street lit red by police light bars"></td>
  </tr>
  <tr>
    <td align="center"><sub>Night drive through downtown</sub></td>
    <td align="center"><sub>Four stars: the cops are coming</sub></td>
  </tr>
</table>

<sub>Every image above is a real in-game frame. The banner is the live title screen.</sub>

## ✨ Features

- 🌆 **A whole city, generated.** It is a 160×160-tile map built
  deterministically from a fixed seed, with districts: Downtown towers, Ocean
  Drive hotels, Palm Heights houses, the Port District, a park, a beach strip,
  the ocean and the Bay Bridge.
- 🚗 **Arcade driving.** Cars accelerate, brake, reverse and drift with the
  handbrake. They take collision damage, smoke when hurt and blow up
  cartoonishly. There are five car types: compact, sedan, sports, box truck
  and police cruiser.
- 🚨 **Wanted level (0–5 stars).** Crimes raise your heat. Cops spawn out of
  sight, then chase and ram you, and roadblocks appear at 3+ stars. Lose them
  and your heat cools off.
- 🧍 **A living street.** Traffic follows the road graph, slows down for turns
  and honks when it is blocked. Pedestrians wander, flee and get knocked down
  (cartoonish, no gore).
- 🌅 **Day and night.** A full cycle takes 6 minutes. The sun moves, shadows
  follow it, and windows, neon, street lamps and headlights switch on after
  dark.
- 🎬 **A cinematic title screen.** The real simulation runs behind the menu
  while a camera flies between shots: Ocean Drive at sunset, a drone over
  downtown, the bay bridge at blue hour.
- 🔊 **Procedural audio.** WebAudio synthesises the engine, siren, horn, radio
  and sound effects. Nothing is sampled.
- 💾 **Saves.** Your cash and mission progress persist in `localStorage`.

## 🚀 Quick start

The game needs a browser with **WebGL2** (any current Chrome, Edge, Firefox or
Safari). There is nothing to install.

```bash
git clone https://github.com/awenwijaya/theft-local-game.git
cd theft-local-game
open index.html            # macOS  (Linux: xdg-open index.html)
```

The game runs straight from `file://`. If you prefer a local server, it works
the same way:

```bash
python3 -m http.server 8000
# then visit http://localhost:8000
```

> **Tip:** browsers block audio until you interact with the page. Press
> **Enter** on the title screen and the sound comes on.

## 🎮 Controls

Click the game once to capture the mouse. **Esc** or **P** releases it and
pauses.

| Key | Action |
|---|---|
| **Mouse** | Look around / orbit the camera |
| **W A S D** / **Arrows** | Run (relative to the camera) / drive |
| **Shift** | Sprint |
| **E** | Enter a car, carjack (throws the driver out), exit |
| **Left click** / **J** | Punch |
| **Space** | Handbrake / drift |
| **V** / **Mouse wheel** | Camera distance (near / normal / far) |
| **H** | Horn |
| **M** | Toggle radar / full city map |
| **P** / **Esc** | Pause (Esc again while paused quits to the title) |
| **F** | FPS counter |
| **T** / **`** | Cheat console |

🎮 **Gamepad** (optional): the left stick moves, the right stick moves the
camera, **A** enters a car, **B** is the handbrake, **X** punches and **Y**
honks.

## 🎯 Missions

Missions unlock in order. To start one, stand on the **cyan marker**.

| # | Mission | Objective | Reward |
|:-:|---|---|--:|
| 1 | **Delivery Run** | Hit 3 checkpoints in 45 s | $250 |
| 2 | **Street Sweep** | Wreck 5 marked cars in 120 s | $400 |
| 3 | **Grand Theft Auto** | Steal the marked car and deliver it to the garage in 150 s | $600 |
| 4 | **Getaway** | Survive 30 s with two cops on your tail | $850 |
| 5 | **Kingpin's Ride** | The wanted level is forced to 4 stars. Survive 60 s | $1,100 |

**BUSTED:** a cop grabs you while you are on foot. You lose 15% of your cash
and respawn at the police station.<br>
**WASTED:** your health hits zero. You lose 10% of your cash and respawn at
the hospital.

### How heat works

| Crime | Heat |
|---|--:|
| Carjacking | +0.9 |
| Jacking a police car | +1.6 more |
| Running over or punching a pedestrian | +1.3 |

Heat turns into stars at the thresholds in `CFG.WANTED.STAR_THRESH`. It
starts to decay after 15 s without a crime, as long as no police officer can
see you.

## 🕹️ Cheat codes

While playing, press **T** (or **`**), type a code and press **Enter**. The
game pauses while the console is open, and **↑** recalls the last code. All
codes are original to this game.

<details>
<summary><b>Show all codes</b></summary>

| Code | Effect |
|---|---|
| `FULLHEAL` | Full health, repairs your car |
| `BIGBANK` | +$100,000 |
| `CLEANSLATE` | Clears the wanted level |
| `HEATWAVE` | Wanted level +2 stars |
| `TOUGHSKIN` | Invincibility on/off |
| `ZOOMZOOM` | Spawns a sports car |
| `CITYCAR` | Spawns a compact car |
| `HEAVYLOAD` | Spawns a box truck |
| `SIRENSONG` | Spawns a police cruiser |
| `NITRO` | Car boost on/off (more power and top speed) |
| `QUICKFEET` | Fast running on/off |
| `KABOOM` | Blows up every car near you |
| `HIGHNOON` / `GOLDENHOUR` / `MIDNIGHT` | Sets the time of day |
| `TIMEWARP` | Fast clock on/off (12×) |
| `BEACHDAY` / `DOWNTOWN` | Teleport |
| `CHEATLIST` | Shows every code |

</details>

## 🔧 Under the hood

Everything is generated at runtime. **There is not a single image, model or
audio file in the game.**

<details>
<summary><b>Renderer</b>: hand-written WebGL2 with HDR, shadows, bloom and ACES</summary>

- The pipeline is **HDR** (RGBA16F where supported) with **4× MSAA**, and the
  sun, sky and moon lighting is driven by the time of day.
- A **2048² shadow map** follows the camera. It is texel-snapped so shadows
  never shimmer, and 3×3 PCF softens the edges.
- Up to **12 dynamic point and spot lights** (headlights, police light bars,
  fires, explosion flashes) work alongside a baked street-light map at night.
- Distance fog takes the sky's colour. The post stack adds **bloom, ACES
  tone mapping**, colour grading, a vignette and film grain.
- **Dynamic resolution** drops only after sustained slow frames, and climbs
  back to full sharpness once frame times recover.

</details>

<details>
<summary><b>City, sea and ground</b>: procedural buildings, props and an animated ocean</summary>

- Each building lot becomes real 3D geometry: podium, tower and crown
  setbacks, glass curtain walls, art-deco hotels with neon tubes, offices,
  tile-roof houses and warehouses.
- Roofs carry HVAC units, cooling towers, solar panels, water tanks,
  helipads, rooftop pools and blinking aviation lights.
- Streets get curbs, lamps, traffic signals, benches, hydrants, palms,
  fountains, beach umbrellas and lifeguard huts. Hills spelling out
  **NEON COAST** surround the city.
- Lane markings, crosswalks, pavers, sand and grass are baked into
  near-camera ground textures, streamed in 256-unit chunks.
- The **sea** has animated waves, Fresnel sky reflection, sun and moon
  glitter, shoreline foam and a sandy floor visible in the shallows.

</details>

<details>
<summary><b>Cars and people</b>: lofted car bodies and IK-animated pedestrians</summary>

- Cars have lofted bodies with glass, working head, tail and brake lights,
  spinning and steering wheels, and body roll and pitch.
- People are smooth lathed figures with faces, varied hair, hats, sunglasses
  and outfits, in three levels of detail by distance.
- Walking and running use **inverse kinematics**. The stance foot stays
  planted and rolls from heel to toe, and walk, jog and sprint blend smoothly
  with speed, with lean, bounce and arm swing.
- Effects include tire smoke, skid marks, sparks, fireball explosions with
  scorch decals, and smoke and fire from wrecks.

</details>

<details>
<summary><b>Project layout</b>: 23 classic scripts, no modules, no bundler</summary>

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
docs/images/        README banner and screenshots
```

</details>

<details>
<summary><b>Design notes</b>: the trade-offs behind the code</summary>

- **The simulation is 2D and the view is 3D.** Physics, AI, missions and
  police work on the city map (x, y). The renderer lifts everything into 3D:
  map y becomes depth, and heights come from `Ground.heightAt`. 1 unit is
  10 cm.
- **The HUD is a 2D canvas** over the WebGL canvas. The DOM is used only for
  the title menu, overlays, mission banners and the cheat console.
- **Missions start when you linger on the marker** (~0.6 s) rather than on a
  key press, because E is already bound to entering a car.
- **Only world generation is seeded.** Traffic variety uses `Math.random`
  on purpose.
- **Violence stays cartoonish.** Pedestrians are knocked down and fade out,
  and cars blow out with smoke and a noise burst. There is no blood and no
  gore.
- **Saves** go to `localStorage` under the key `ncc_save_v1`. The title
  screen offers CONTINUE when a save exists.

</details>

## 🧪 Tests

```bash
node test/logic.test.js
```

The suite makes **82 assertions** and runs headless in Node, with no browser,
DOM or WebGL. Every module loads without touching the DOM until `init`. It
covers:

- math utilities and seeded-RNG determinism
- world determinism (the same seed builds the same city) and road-graph
  connectivity
- vehicle physics (no NaN, drift stability)
- the wanted level, police spawning, and player damage and car entry
- a full five-mission playthrough, including a path where a mission fails
- the 3D layer: matrices, ground heights, city mesh build, car and people
  models
- the camera, camera-relative movement, and every cheat

## ⚠️ Known limitations

- The game requires WebGL2. Without it, a message is shown instead of the
  game.
- Shadows reach about 60 m around the camera. The distance fog hides the
  unshadowed city beyond that.
- The camera collides only with buildings, not with lamp posts or trees.
- There is only one bridge. Parking across it can gridlock traffic for a
  while, until the AI eventually reverses out.
- There is no multiplayer, no cutscenes and no interiors.

---

<p align="center">
  <sub>Vanilla JavaScript, hand-written WebGL2 and a lot of neon.</sub>
</p>
