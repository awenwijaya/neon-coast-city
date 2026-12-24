<p align="center">
  <img src="docs/images/banner.jpg" alt="Neon Coast City: the logo over a Kuta shopping street at night" width="100%">
</p>

<h3 align="center">An open-world crime sandbox in full 3D, written in vanilla JavaScript and hand-written WebGL2.</h3>

<p align="center">
  <img alt="Vanilla JS" src="https://img.shields.io/badge/vanilla-JavaScript-f7df1e?style=flat-square&logo=javascript&logoColor=black">
  <img alt="WebGL2" src="https://img.shields.io/badge/renderer-WebGL2-990000?style=flat-square&logo=webgl&logoColor=white">
  <img alt="No dependencies" src="https://img.shields.io/badge/dependencies-0-ff4f8b?style=flat-square">
  <img alt="No build step" src="https://img.shields.io/badge/build%20step-none-b44cff?style=flat-square">
  <img alt="Tests" src="https://img.shields.io/badge/tests-99%20passing-29e6ff?style=flat-square">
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

**Neon Coast City** is a third-person open-city game set on a neon-lit island
inspired by Bali. You can steal cars, outrun the police and work through five missions
across a tropical island of beach towns, temples, rice fields and volcanoes,
with a toll road over the bay. The city cycles from sunrise to midnight.

There are no frameworks or libraries, and nothing to build. The people and the
Balinese buildings are **modelled in Blender** and packed into one script,
`js/meshes.js`; the island, cars, textures and sounds are generated when the
game starts, all in plain JavaScript. Open `index.html` and play.

> All names, characters and the city itself are original. The game was made
> 100% with a local AI agent.

## 📸 Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/images/people.jpg" alt="Seven townspeople in T-shirts, shorts, sarongs and skirts at a crossing"></td>
    <td width="50%"><img src="docs/images/temple.jpg" alt="A walled temple with a split gate and a many-tiered meru"></td>
  </tr>
  <tr>
    <td align="center"><sub>The people of Kuta</sub></td>
    <td align="center"><sub>A village temple</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/images/kuta-night.jpg" alt="Shops with striped awnings and lit windows at night"></td>
    <td width="50%"><img src="docs/images/aerial.jpg" alt="Tiled roofs, palms and the beach from the air, volcanoes behind"></td>
  </tr>
  <tr>
    <td align="center"><sub>Kuta after dark</sub></td>
    <td align="center"><sub>The town from above</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/images/village.jpg" alt="A village road lined with bamboo penjor, a volcano behind"></td>
    <td width="50%"><img src="docs/images/tanah-lot.jpg" alt="The Tanah Lot sea temple at sunset"></td>
  </tr>
  <tr>
    <td align="center"><sub>A village road under the penjor</sub></td>
    <td align="center"><sub>Tanah Lot at sunset</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/images/police-chase.jpg" alt="Police cars with flashing lights racing through Benoa at night"></td>
    <td width="50%"><img src="docs/images/split-screen.jpg" alt="Two players on one screen in Kuta"></td>
  </tr>
  <tr>
    <td align="center"><sub>Four stars in Benoa</sub></td>
    <td align="center"><sub>Split screen</sub></td>
  </tr>
</table>

<sub>Every image is rendered by the game itself. The camera was placed by hand, the
people were lined up for their picture, and the banner is the title screen
without its menu.</sub>

## ✨ Features

- 🌴 **The whole island of Bali, generated.** A stylised 224×204-tile map
  built from code: the real outline of the coast, Kuta and Denpasar streets,
  Ubud's rice fields, the airport runway in the sea, the Benoa toll road,
  Mount Agung and Batur with its lake, Nusa Penida, and the sea temples of
  Tanah Lot and Uluwatu. Villages have walled temples with split gates,
  many-tiered meru and bamboo penjor along the road.
- 🏛️ **Balinese architecture.** Buildings are put together from 37 parts
  modelled in Blender: carved brick walls, shuttered windows, balconies,
  shopfronts and little warung, tiled roofs with carved ridge ends, split
  gates and meru towers. Windows light up room by room at night.
- 🚗 **Arcade driving.** Cars accelerate, brake, reverse and drift with the
  handbrake. They take collision damage, smoke when hurt and blow up
  cartoonishly. There are five car types: compact, sedan, sports, box truck
  and police cruiser.
- 🚨 **Wanted level (0–5 stars).** Crimes raise your heat. Cops spawn out of
  sight, then chase and ram you, and roadblocks appear at 3+ stars. Lose them
  and your heat cools off.
- 🧍 **A living street.** Everyone has a real face and hands, one of six
  hairstyles or a shaved head, and clothes from tank tops to sarong and udeng. Traffic follows the road graph, slows down for turns
  and honks when it is blocked. Pedestrians wander, flee and get knocked down
  (cartoonish, no gore).
- 🌅 **Day and night.** A full cycle takes 6 minutes. The sun moves, shadows
  follow it, and windows, neon, street lamps and headlights switch on after
  dark.
- 🎬 **A cinematic title screen.** The real simulation runs behind the menu
  while a camera flies between shots: Kuta beach at sunset, Mount Agung at
  sunrise, Denpasar by night, the Benoa toll road, Tanah Lot.
- 🔊 **Procedural audio.** WebAudio synthesises the engine, siren, horn, radio
  and sound effects. Nothing is sampled.
- 💾 **Saves.** Your cash and mission progress persist in `localStorage`.
- 👥 **Multiplayer, two ways.** **Split screen** puts two players on one
  screen (top and bottom halves) as a crew that shares cash, jobs and the
  wanted level. **Online** puts up to 16 players in a room through a tiny
  zero-dependency Node server, with name tags, radar arrows, chat, a kill
  feed and a scoreboard. Punch your friends or run them over.

## 🚀 Quick start

The game needs a browser with **WebGL2** (any current Chrome, Edge, Firefox or
Safari). There is nothing to install.

```bash
git clone https://github.com/awenwijaya/neon-coast-city.git
cd neon-coast-city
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

### 👥 Playing together

**Split screen** needs nothing extra: pick **SPLIT SCREEN** on the title
screen. Player one uses WASD and the mouse, player two the arrow keys (see
[Controls](#-controls)). Gamepads work too: one pad goes to player two, two
pads give each player their own.

**Online** needs one computer to run the server. It needs Node 18 or newer,
and nothing to install:

```bash
node server/server.js              # port 8080; or: --port 9000, PORT=9000
```

It prints the addresses to open, for example `http://192.168.1.5:8080`.
Everyone opens that address in a browser, picks **ONLINE**, chooses a name
and a room, and presses **CONNECT**. Players in the same room see each
other. The server also serves the game, so friends don't need a copy.

- Same Wi-Fi or LAN: use the LAN address the server prints.
- Over the internet: forward the port on your router, or run the server on
  a host. Behind HTTPS, the server address must start with `wss://`.
- A link can pick the room: `http://host:8080/?room=friday`.
- Opened from `file://`, the game still plays online: enter the server
  address, e.g. `192.168.1.5:8080`, in the panel.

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
| **M** | Toggle radar / full island map |
| **P** / **Esc** | Pause (Esc again while paused quits to the title) |
| **F** | FPS counter |
| **T** / **`** | Cheat console (not online) |

🎮 **Gamepad** (optional): the left stick moves and steers, the right stick
moves the camera, **RT / LT** are gas and brake, **A** enters a car, **B** is
the handbrake, **X** punches, **Y** honks, **RB** changes the camera and
**Start** pauses.

**Split screen**

| | Player 1 (top) | Player 2 (bottom) |
|---|---|---|
| Move / drive | **W A S D** | **Arrows** |
| Sprint / handbrake | **Left Shift** / **Space** | **Right Shift** |
| Enter / exit a car | **E** | **Enter** |
| Punch | **J**, **Q** or left click | **/**, **'** or **Numpad 0** |
| Horn | **H** | **.** |
| Camera distance | **V** / wheel | **,** |
| Look around | Mouse | Right stick (gamepad) |

**Online**: **Enter** opens the chat, and holding **Tab** shows the players
and their scores. Pausing doesn't stop the city: you stay in it, so find a
quiet corner first.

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

People and buildings come from `js/meshes.js`, made in Blender. Everything else
is generated at runtime: **there is not a single image or audio file in the
game.**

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
<summary><b>City, sea and ground</b>: modular buildings, props and an animated ocean</summary>

- Each wall is laid out from **32-unit modules**, one per map tile and floor:
  houses, shops with awnings and signs, and small offices. About 11,000 parts
  are drawn with **GPU instancing**, culled per part, with a simpler version
  far away and in shadows.
- Plaster, brick and wood grain are computed in the shader, so walls stay
  sharp up close without texture files.
- Hip roofs get ridge caps, eave tiles and carved corners. Flat roofs carry
  AC units, solar panels, water tanks, dishes and rooftop pools.
- Streets get curbs, lamps, traffic signals, benches, hydrants, palms,
  fountains, beach umbrellas and lifeguard huts. Volcanoes rise
  from terraced slopes, with Java and Lombok on the horizon.
- Lane markings, crosswalks, pavers, sand and grass are baked into
  near-camera ground textures, streamed in 256-unit chunks.
- The **sea** has animated waves, Fresnel sky reflection, sun and moon
  glitter, shoreline foam and a sandy floor visible in the shallows.

</details>

<details>
<summary><b>Cars and people</b>: lofted car bodies and skinned, IK-animated people</summary>

- Cars have lofted bodies with glass, working head, tail and brake lights,
  spinning and steering wheels, and body roll and pitch.
- People are **skinned meshes** with a 20-bone skeleton, fingers included.
  Bodies, hair and clothes are separate pieces, mixed into a new look for
  every pedestrian, in three levels of detail by distance.
- Walking and running use **inverse kinematics**. The stance foot stays
  planted and rolls from heel to toe, and walk, jog and sprint blend smoothly
  with speed, with lean, bounce and arm swing.
- Effects include tire smoke, skid marks, sparks, fireball explosions with
  scorch decals, and smoke and fire from wrecks.

</details>

<details>
<summary><b>Project layout</b>: 25 classic scripts, no modules, no bundler</summary>

```
index.html          WebGL + HUD canvases, title screen, overlays; 25 script tags in dependency order
style.css           fullscreen canvases, title / menu / overlay / cheat console styling
js/config.js        all tuning constants (CFG)
js/util.js          math helpers, seeded RNG (mulberry32), spatial grid
js/world.js         the Bali map: coastline, volcanoes, towns, building lots, road graph
js/camera.js        third-person orbit camera, collision, cinematic shots, projection
js/gfx.js           procedural tiling materials (asphalt, concrete, sand, roofs...)
js/ground.js        ground heights, scenery placement, ground / light-map baking
js/gl.js            WebGL2 helpers: matrices, mesh builder, buffers, textures
js/tex3d.js         facade, foliage, sign and effect textures
js/meshes.js        generated: people and building kit from Blender (do not edit)
js/city3d.js        builds the 3D city: places the building kit, roofs, props, terrain, ground mesh
js/models.js        car models, wheels; skins and poses the people
js/shaders.js       GLSL: lit, shadow, sky, sea, sprites, decals, markers, post
js/render.js        WebGL2 renderer: shadows, lights, sea, effects, bloom, grading
js/input.js         keyboard + gamepads, split-screen pads (P1 / P2)
js/audio.js         procedural WebAudio (engine, siren, radio, one-shots)
js/player.js        on-foot movement, punch, enter/exit/carjack
js/vehicles.js      car pool, arcade physics, traffic AI, collisions
js/npc.js           pedestrians + traffic drivers
js/police.js        heat/stars, cop chase AI, roadblocks, busted
js/missions.js      the five missions as a pure state machine
js/net.js           online client: WebSocket, remote players, proxy cars, chat
js/hud.js           canvas HUD per view: radar, health, cash, stars, speedometer, name tags, online layer
js/cheats.js        cheat console and codes
js/title.js         title menu, controls + online panels, attract-mode camera
js/game.js          fixed-step loop, states, modes (single / split / online), save/load
server/server.js    online room server + static file server (Node, zero dependencies)
test/logic.test.js  headless test suite (node test/logic.test.js)
tools/blender/      Blender scripts that make js/meshes.js
tools/unreal/       export to glTF and the Unreal Engine importer
docs/images/        README banner and screenshots
```

</details>

<details>
<summary><b>Models</b>: rebuilding them in Blender, and the Unreal version</summary>

You only need this to change the models. Blender 5 makes `js/meshes.js`:

```
tools/blender/build.sh human_base_meshes_bundle.blend
```

The bodies start from the
[Human Base Meshes bundle](https://www.blender.org/download/demo-files/)
(realistic bodies by Dan Ulrich, CC0). Clothes, hair, the rig weights and the
37 building parts are made by the scripts in `tools/blender`.

The same models, map and walk cycles can go into an Unreal Engine 5.9 project
that has the Python plugin enabled. It is a level to look at, not a playable
port:

```
node tools/unreal/export.js <project dir>
UnrealEditor-Cmd <project>.uproject -run=pythonscript -script=tools/unreal/import.py -AllowCommandletRendering
```

The importer worked if its log ends with `NEON DONE`. Textures are read from
`<project dir>/Import/textures`. On a Mac, Unreal also needs Xcode's Metal
Toolchain (`xcodebuild -downloadComponent MetalToolchain`).
`tools/unreal/shot.py` photographs the level.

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
- **Split screen draws the city once per view.** Each view gets its own
  viewport, shadow pass, ground chunks and lights. Bloom runs once, and the
  final pass runs per view, so each half can flash red or fade grey on its
  own.
- **Online, each browser runs its own city.** Only players and the cars they
  drive go over the wire, 20 times a second, and remote players are drawn
  120 ms in the past so they move smoothly. Parked cars come from the seed,
  so a parked car someone takes is the same car on every screen. Whoever
  throws the punch or drives the car decides the hit, and the victim's own
  game applies it. The server relays messages, keeps scores and the clock,
  and sends nothing but the game's own files.

</details>

## 🧪 Tests

```bash
node test/logic.test.js
```

The suite runs **99 tests** headless in Node, with no browser, DOM or WebGL.
Every module loads without touching the DOM until `init`. It covers:

- math utilities and seeded-RNG determinism
- world determinism (the same seed builds the same city) and road-graph
  connectivity
- vehicle physics (no NaN, drift stability)
- the wanted level, police spawning, and player damage and car entry
- a full five-mission playthrough, including a path where a mission fails
- the 3D layer: matrices, ground heights, city mesh build, car and people
  models
- the camera, camera-relative movement, and every cheat
- split screen: separate pads and cameras, punches and run-overs between the
  players, per-player busted and wasted, either player starting a job
- online: remote-player interpolation, proxy cars, hits and the kill feed,
  plus a real server on a random port (only the game's files are served;
  rooms, state relay, hits, deaths, scores, chat, version check). These
  server tests need Node 22+ and are skipped on older versions.

## ⚠️ Known limitations

- The game requires WebGL2. Without it, a message is shown instead of the
  game.
- Shadows reach about 60 m around the camera. The distance fog hides the
  unshadowed city beyond that.
- The camera collides only with buildings, not with lamp posts or trees.
- The map is a caricature: distances are squeezed so that a drive across
  the island takes minutes, and Nusa Penida has no road to it.
- There is only one bridge. Parking across it can gridlock traffic for a
  while, until the AI eventually reverses out.
- There are no cutscenes and no interiors.
- Online, only players and the cars they drive are shared. Traffic,
  pedestrians, cops and the wanted level are each player's own, so a car
  crash or a chase looks different on every screen.
- Online play trusts the players. There are no accounts and no anti-cheat,
  so play with people you know.
- The server has no NAT traversal. Over the internet it needs a forwarded
  port or a host with a public address.

---

<p align="center">
  <sub>Vanilla JavaScript, hand-written WebGL2 and a lot of neon.</sub>
</p>
