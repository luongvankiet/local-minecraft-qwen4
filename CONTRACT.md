# Loamlands module contract

Loamlands is an original browser voxel sandbox (see `GOALS.md`). This contract is the single source of truth for
six workers: the architect (this document, `src/core.js`, `src/blocks.js`, `index.html`), the builders of Parts 1-5,
and the integrator (Part 6). A worker who has read only `GOALS.md` and this file can build their part.

File ownership (no file is owned by two parts; Parts 1-5 never edit `index.html`, `src/core.js`, `src/blocks.js`):

| Part | Files |
|---|---|
| base (architect) | `CONTRACT.md`, `src/core.js`, `src/blocks.js`, `index.html`, `package.json`, `tests/index.js`, `tests/core.test.js`, `tests/blocks.test.js` |
| 1: world | `src/world.js`, `tests/world.test.js` |
| 2: mesher | `src/mesher.js`, `tests/mesher.test.js` |
| 3: physics | `src/physics.js`, `tests/physics.test.js` |
| 4: renderer | `src/renderer.js`, `tests/renderer.test.js` |
| 5: ui | `src/ui.js`, `src/ui.css`, `tests/ui.test.js` |
| 6: integration | `src/main.js`, `tools/build.js` |

## Conventions

- Every source file is a classic script wrapped in an IIFE that hangs its exports on one global object `VX`:

  ```js
  (function () {
    'use strict';
    const VX = globalThis.VX || (globalThis.VX = {});
    // definitions and VX.<namespace> = ...
  })();
  ```

- Namespaces: `VX.core`, `VX.blocks`, `VX.world`, `VX.mesher`, `VX.physics`, `VX.renderer`, `VX.ui`, `VX.debug`.
- No file touches `window`, `document`, `location`, `localStorage` or WebGL at load time. DOM and storage access
  happens only inside exported functions, so every file loads in Node with `require`. Parts 1-3 are pure logic and
  must run and be testable in Node.
- Tests load a file with `require('../src/<file>.js')` and then use `globalThis.VX.<namespace>`. A test file requires
  the src files it needs, `src/core.js` and `src/blocks.js` first.
- The suite runs with `node --test tests/`. This Node version hands a directory argument to the runner as a single
  entry module, so `tests/index.js` (base-owned) requires every `*.test.js` in the directory. A new test file only
  needs to end in `.test.js`; nothing registers it by hand.
- Coordinate system: right-handed, +X east, +Y up, +Z south (north is -Z). 1 unit = 1 block = 1 metre. The block
  with integer coordinates `(x, y, z)` occupies the cube `[x, x+1) x [y, y+1) x [z, z+1)`. `y` ranges 0..63,
  `y = 0` is the bottom layer of the world.
- Angles are radians. `yaw = 0` faces north (-Z); increasing yaw turns left (north -> west -> south -> east).
  `pitch > 0` looks up and is clamped to `(-pi/2 + 0.02, pi/2 - 0.02)`.
- Units: time in seconds (float). The day/night cycle uses a normalised time value in `[0, 1)`.
- Naming: files lowercase; constants `SCREAMING_SNAKE_CASE`; functions and variables `camelCase`. Block ids are
  integers 0..9. Chunk keys are strings `"cx,cz"`.
- All logic in Parts 1-3 is deterministic: same inputs produce exactly the same outputs.

## Shared data

### Chunks and coordinates

- `VX.core.CHUNK_SIZE = 16` (x and z), `VX.core.WORLD_HEIGHT = 64` (y is 0..63), `VX.core.SEA_LEVEL = 20`,
  `VX.core.VIEW_DISTANCE = 6` chunks, `VX.core.DAY_LENGTH = 240` seconds.
- A chunk's blocks are a `Uint8Array` of `16 * 64 * 16 = 16384` entries, one block id per entry.
  Index formula: `index = (y * CHUNK_SIZE + lz) * CHUNK_SIZE + lx`.
- World coordinate `(x, y, z)` is always integer blocks. Chunk of a column: `cx = Math.floor(x / 16)`,
  `cz = Math.floor(z / 16)`. Local coordinate: `lx = x - cx * 16`, `lz = z - cz * 16`; both are 0..15, also for
  negative world coordinates. `y` needs no conversion: every chunk spans the full height.
  `VX.core.chunkIndex(v)` and `VX.core.localIndex(v)` implement this for x or z.
- Chunk key: `VX.core.chunkKey(cx, cz)` returns `` `${cx},${cz}` ``. Loaded chunks live in a
  `Map<string, Uint8Array>` keyed by that string.
- `VX.core.hashSeed(text)` turns any string or number into a uint32 seed (FNV-1a).
  `VX.core.mulberry32(seed)` returns a deterministic `[0, 1)` generator. `VX.core.clamp(v, lo, hi)` bounds a value.

### Block table (`src/blocks.js`)

`VX.blocks.table` is an array of ten entries indexed by id. Each entry:

```js
{ id, name, solid, transparent, liquid, colors: { top, side, bottom }, hotbar }
```

`colors` are `[r, g, b]` integers 0..255; `top` colours the +Y face, `bottom` the -Y face, `side` all four sides.

| id | name | solid | transparent | liquid | hotbar |
|---|---|---|---|---|---|
| 0 | air | no | yes | no | no |
| 1 | grass | yes | no | no | yes |
| 2 | dirt | yes | no | no | yes |
| 3 | stone | yes | no | no | yes |
| 4 | sand | yes | no | no | yes |
| 5 | gravel | yes | no | no | yes |
| 6 | wood | yes | no | no | yes |
| 7 | leaves | yes | yes | no | yes |
| 8 | snow | yes | no | no | yes |
| 9 | water | no | yes | yes | yes |

- `solid` blocks movement and stops the ray. `transparent` means neighbouring faces are meshed (air, leaves, water).
  `liquid` means the player passes through it, movement is slower in it, and the ray ignores it.
- `VX.blocks.HOTBAR` is `[1, 2, 3, 4, 5, 6, 7, 8, 9]` (nine kinds, in hotbar order).
- Constants `VX.blocks.AIR .. VX.blocks.WATER` equal the ids.
- Helpers: `VX.blocks.get(id)` returns the entry or `undefined` for unknown ids; `isAir`, `isSolid`,
  `isTransparent`, `isLiquid` return `false` for unknown ids.

### Chunk mesh layout

`VX.mesher.buildChunkMesh` returns `{ opaque: Mesh, water: Mesh }`. Each `Mesh` is a plain object with four typed
arrays; the two meshes are independent:

- `positions`: `Float32Array`, 3 floats per vertex `(x, y, z)` in chunk-local coordinates (block corners; x and z in
  0..16, y in 0..64). Water top faces sit at `y + 0.875` instead of `y + 1`.
- `normals`: `Float32Array`, 3 floats per vertex, the unit face normal (same for all four vertices of a face).
- `colors`: `Uint8Array`, 3 bytes per vertex, RGB. Already multiplied by face shade and corner-darkening (AO) and
  offset by the per-block/per-face variation, clamped to 0..255. No further shading is baked in.
- `indices`: `Uint32Array`, triangles. Per face the two triangles are `[v0, v1, v2, v0, v2, v3]` over the four
  vertices in the order given below. Winding is counter-clockwise seen from outside the face, so the renderer can
  enable back-face culling with CCW front faces.
- An empty mesh has all four arrays of length 0. The result is never `null` and both keys always exist.
- The renderer draws a chunk by translating it by `(cx * 16, 0, cz * 16)`.

Corner numbering of the unit cube of a block at local origin:
`c0 = (0,0,0)`, `c1 = (1,0,0)`, `c2 = (1,1,0)`, `c3 = (0,1,0)`, `c4 = (0,0,1)`, `c5 = (1,0,1)`, `c6 = (1,1,1)`,
`c7 = (0,1,1)`.

| faceIndex | face | normal | corner order |
|---|---|---|---|
| 0 | top (+Y) | (0, 1, 0) | c3, c7, c6, c2 |
| 1 | bottom (-Y) | (0, -1, 0) | c0, c1, c5, c4 |
| 2 | +X | (1, 0, 0) | c1, c2, c6, c5 |
| 3 | -X | (-1, 0, 0) | c0, c4, c7, c3 |
| 4 | +Z | (0, 0, 1) | c4, c5, c6, c7 |
| 5 | -Z | (0, 0, -1) | c1, c0, c3, c2 |

### Player state object

Created by `VX.physics.createPlayer`, mutated by `VX.physics.step`, read by renderer and ui callers:

```js
{
  x, y, z,        // position of the feet: x, z are the centre of the 0.6 x 0.6 footprint, y is the feet height
  vx, vy, vz,     // velocity in m/s
  yaw, pitch,     // radians, see Conventions
  onGround,       // true when standing on a solid block
  inWater,        // true when the body centre block is liquid
  flying          // fly mode toggle state
}
```

- Axis-aligned bounding box: `[x - 0.3, x + 0.3] x [y, y + 1.8] x [z - 0.3, z + 0.3]`.
- Eye position: `(x, y + eyeHeight, z)`.
- Dimensions come from `VX.core.PLAYER = { width: 0.6, height: 1.8, eyeHeight: 1.62 }`.

### Input state object

Produced by Part 5, consumed by Part 3:

```js
{ forward, back, left, right, jump, sprint }   // six booleans, all false at start
```

`jump` means jump / swim up / fly up. `sprint` means sprint while walking, fly down while flying.

### Day/night time value

- `state.time` is in `[0, 1)`: `0` midnight, `0.25` sunrise, `0.5` noon, `0.75` sunset. One full cycle takes
  `VX.core.DAY_LENGTH = 240` seconds. Part 6 advances it and wraps it; Part 4 derives sky colour, sun direction,
  fog and light level from it; `VX.debug` can set and step it. The game starts at `time = 0.3` (morning).

## Part 1: world

Files: `src/world.js`, `tests/world.test.js`. May call `VX.core` and `VX.blocks`. Never calls other parts.

Exports on `VX.world`:

- `VX.world.create(seed)` -> `World`. `seed` is a uint32. Returns a new world object (fields below).
- `VX.world.generateChunk(seed, cx, cz)` -> `Uint8Array(16384)`. Pure terrain for one chunk, no edits applied.
  Deterministic: same `seed`, `cx`, `cz` produce identical arrays.

The `World` object returned by `create`:

- Fields: `seed` (uint32), `chunks` (`Map<string, Uint8Array>` of loaded chunks, key `chunkKey(cx, cz)`),
  `edits` (`Map<string, int>`, key `` `${x},${y},${z}` `` in world coordinates, value block id).
- `ensureChunk(cx, cz)` -> `Uint8Array`. Generates the chunk with `generateChunk` if not loaded, applies every
  entry of `edits` whose coordinates fall in this chunk, stores it, returns it.
- `getBlock(x, y, z)` -> int. Ensures the chunk containing `(x, z)` then reads it. `y < 0` or `y >= WORLD_HEIGHT`
  returns `0` (air). Never throws for any integer coordinates. Repeated reads must be cheap: the mesher calls
  `getBlock` several hundred thousand times per chunk, so within one chunk the read path must not build key
  strings, allocate objects or arrays, or do any other per-call work beyond the block lookup. The implementation
  is free to choose how (caching, index arithmetic, ...); only this requirement is fixed.
- `setBlock(x, y, z, id)` -> bool. `id` must be a table id and different from the current block, otherwise returns
  `false`. Otherwise writes the block (ensuring the chunk), records the edit in `edits`, returns `true`. Edits
  survive `unloadChunk`: a regenerated chunk replays them.
- `isLoaded(cx, cz)` -> bool.
- `unloadChunk(cx, cz)` -> void. Removes the chunk from `chunks`. Edits are kept.
- `findSpawn()` -> `{ x, y, z }` floats. Scans columns `x = -64..64` (outer loop), `z = -64..64` (inner loop).
  First column whose topmost non-air block is not water and sits at `y >= SEA_LEVEL + 1` gives
  `{ x: colX + 0.5, y: topY + 1, z: colZ + 0.5 }`. If no column qualifies, `{ x: 0.5, y: SEA_LEVEL + 2, z: 0.5 }`.
- `saveEdits()` -> void. Writes `JSON.stringify` of `edits` as a plain object (`{"x,y,z": id}`) to localStorage
  key `` `loamlands:edits:${seed}` ``. No-op when localStorage is unavailable or throws (Node, private mode).
- `loadEdits()` -> void. Reads that key when present and fills `edits`. Malformed JSON is ignored. No-op without
  localStorage.
- `resetEdits()` -> void. Clears `edits`, removes the storage key, and clears all loaded chunks from `chunks` so
  they regenerate as pure terrain.

Terrain rules (the worker may tune constants inside these rules):

- Layered value noise seeded with `seed`, two or three octaves. Base terrain roughly `SEA_LEVEL - 8` to
  `SEA_LEVEL + 12`; a low-frequency mask raises a few mountains to about y = 52.
- Water: where the terrain surface is below `SEA_LEVEL`, fill blocks `surface + 1 .. SEA_LEVEL` with water.
- Sandy shores: a column whose surface block is water or whose surface `y` is in `SEA_LEVEL - 2 .. SEA_LEVEL + 1`
  gets sand for its top three solid blocks.
- Snow caps: `SNOW_LINE = 44` (module constant in `src/world.js`). Surface blocks at `y >= SNOW_LINE` are snow.
- Ground layers: surface block (grass on land, sand on shores, snow on caps), three dirt blocks below, stone below
  that down to y = 0.
- Trees: a deterministic per-column hash of `(seed, x, z)` decides candidacy; density about 2% of columns whose
  surface is grass above sea level. Trunk height 4..6 from the same hash, `wood`. Canopy: `leaves` in a radius-2
  ball around the trunk top plus one leaf above it. When generating chunk `(cx, cz)`, consider trunk bases in the
  expanded range `[cx * 16 - 3, cx * 16 + 18]` on both axes and write only the blocks that fall inside this
  chunk, so canopies crossing a chunk border are identical from both sides.

Tests must cover: determinism (same seed produces identical chunks), `getBlock`/`setBlock` across chunk borders,
edits surviving `unloadChunk` + regeneration, `saveEdits`/`loadEdits`/`resetEdits` with a fake
`globalThis.localStorage`, `findSpawn` returning a position above non-water terrain.

## Part 2: mesher

Files: `src/mesher.js`, `tests/mesher.test.js`. May call `VX.core`, `VX.blocks`, and `world.getBlock` only.
Never mutates the world. Deterministic: the same world state produces byte-identical arrays.

- `VX.mesher.buildChunkMesh(world, cx, cz)` -> `{ opaque: Mesh, water: Mesh }` per the mesh layout above.
  Reads every block of the chunk through `world.getBlock` in world coordinates (this also reads neighbour chunks
  across the border).

Face emission rules:

- Non-water block: a face is emitted when the neighbouring block satisfies `VX.blocks.isTransparent(id)` — air,
  leaves and water all qualify, so a face between two leaves IS emitted. A neighbour with `y < 0` counts as
  opaque (no faces at the world bottom); a neighbour with `y >= WORLD_HEIGHT` counts as air (top faces are
  emitted).
- Water: a face is emitted only when the neighbour satisfies `VX.blocks.isAir(id)`. The top face (neighbour above
  is air) is lowered to `y + 0.875`. Side and bottom faces are full height. Water goes into the `water` mesh,
  everything else into `opaque`.
- Base colour for a face: `colors.top` for faceIndex 0, `colors.bottom` for faceIndex 1, `colors.side` otherwise.

Shading (baked into `colors`):

- Face shade by normal: +Y 1.00, -Y 0.55, +/-X 0.80, +/-Z 0.70.
- Corner darkening (AO), per vertex: let `N` be the neighbouring cell in front of the face, and `u`, `v` the two
  tangent axes of the face. A vertex sits at tangent coordinates `(tu, tv)`, each 0 or 1, relative to the block
  origin along `u` and `v`. Set `du = tu === 1 ? +1 : -1` and `dv = tv === 1 ? +1 : -1`. Sample
  `side1 = N + du` along `u`, `side2 = N + dv` along `v`, `cornerBlock = N + du + dv` (unit steps); each sample
  counts 1 when that block is opaque, meaning `VX.blocks.isSolid(id) && !VX.blocks.isTransparent(id)`. Air,
  leaves and water never count, so leaves do not darken corners.
  `ao = (side1 && side2) ? 0 : 3 - side1 - side2 - cornerBlock`.
  Brightness by ao: `[0.5, 0.72, 0.87, 1.0][ao]`. Samples with `y < 0` count as opaque, `y >= WORLD_HEIGHT` as air.
- Variation: `var = hashInt(x, y, z, faceIndex) % 13 - 6`, an integer in -6..+6, where `hashInt` is any
  deterministic hash of its four integer arguments that returns an integer in `0 .. 2^32 - 1` (same inputs, same
  output). `x, y, z` are world coordinates, `faceIndex` per the face table.
- Final colour per channel: `clamp(Math.round(base * faceShade * aoBrightness) + var, 0, 255)`.

Tests must cover (a stub `world` object with only `getBlock` is enough): a lone block in air produces 6 faces,
24 vertices, 12 indices; two adjacent blocks produce 10 faces; two adjacent leaves emit the faces between them;
hidden faces are removed; the world bottom emits no faces; water top faces sit at 0.875; output is byte-identical
across two calls.

## Part 3: physics

Files: `src/physics.js`, `tests/physics.test.js`. May call `VX.core`, `VX.blocks`, and `world.getBlock` only.
Pure logic, no DOM. Deterministic.

Exports on `VX.physics`:

- `VX.physics.createPlayer(x, y, z)` -> player object (the shared player state shape) with `vx = vy = vz = 0`,
  `yaw = 0`, `pitch = 0`, `onGround = inWater = flying = false`.
- `VX.physics.step(player, world, dt, input)` -> void, mutates `player`. `dt` in seconds; values above `1/30` are
  split into substeps of at most `1/30` each, applied in order. `dt <= 0` does nothing. `input` is the shared
  input state object.
- `VX.physics.raycast(world, player, maxDist)` -> `{ x, y, z, nx, ny, nz }` or `null`. `maxDist` defaults to 5.
  Returns the first hit block coordinates plus the hit face normal pointing back towards the ray origin.

Behaviour:

- Constants (module-level in `src/physics.js`): `GRAVITY = 25` m/s^2, `JUMP_SPEED = 8.5`, `WALK_SPEED = 4.5`,
  `SPRINT_SPEED = 7.0`, `FLY_SPEED = 10`, terminal fall speed `-60`.
- Movement frame: forward = `(-sin(yaw), 0, -cos(yaw))`, right = `(cos(yaw), 0, -sin(yaw))`.
  `moveVec = forward * (input.forward - input.back) + right * (input.right - input.left)`; normalised when longer
  than 1. Horizontal velocity is set directly to `moveVec * speed` (no acceleration model).
- Walking: `vy -= GRAVITY * dt`, clamped at `-60`. If `onGround` and `input.jump`: `vy = JUMP_SPEED`,
  `onGround = false`.
- Flying (`player.flying` true): no gravity; horizontal speed `FLY_SPEED`; `input.jump` sets `vy = +FLY_SPEED`,
  `input.sprint` sets `vy = -FLY_SPEED`, otherwise `vy = 0`.
- Water: `inWater` is true when the block at `(floor(x), floor(y + 0.9), floor(z))` is liquid. In water: gravity
  is 7, fall speed clamped at `-4`, horizontal speed target 2.2 (sprint ignored), and `input.jump` sets
  `vy = 3.5` (swim up). Leaving water restores normal rules.
- Collision: move one axis at a time in the order x, y, z. After adding `v * dt` on an axis, find all solid blocks
  (`VX.blocks.isSolid`; water is not solid, leaves are solid) intersecting the player AABB and clamp the position
  to the block face, zeroing that velocity component. `onGround` is set false before the y move of each substep
  and true only if the y move was downward (`vy <= 0`) and blocked. No auto step-up: one-block ledges are jumped.
- Raycast: origin is the eye `(x, y + eyeHeight, z)`; direction is
  `(-sin(yaw) * cos(pitch), sin(pitch), -cos(yaw) * cos(pitch))`. Walk the grid with the Amanatides-Woo DDA up
  to `maxDist`. Air and liquid blocks are skipped; the first other block hit is returned with the normal of the
  face it was entered through. If the ray starts inside a target block, that block is returned with normal
  `(0, 0, 0)`. No hit within `maxDist` returns `null`.

Tests must cover (a stub `world` with only `getBlock` is enough): a player falls and lands on a flat world;
jump apex clears one block but not two; walking into a wall stops; water slows horizontal movement; raycast
straight down hits the top face with normal `(0, 1, 0)`; raycast through water skips it; `dt` splitting matches a
single small step.

## Part 4: renderer

Files: `src/renderer.js`, `tests/renderer.test.js`. May call `VX.core` and `VX.blocks`. Touches WebGL only inside
`create`, `resize`, `drawFrame`; never at load time. Does not call Parts 1-3, 5 or 6.

Exports on `VX.renderer`:

- `VX.renderer.create(canvas)` -> renderer object. Obtains a `webgl2` context (`{ antialias: false }`); throws
  `Error('WebGL2 is not available')` when the context is null. All shader, buffer and state setup happens here.
- `renderer.resize(width, height)` -> void. Sets `canvas.width`/`canvas.height` to these values and updates the
  viewport.
- `renderer.drawFrame(frame)` -> void, draws one frame.

The `frame` object:

```js
{
  time,                                  // day/night time in [0, 1)
  camera: { x, y, z, yaw, pitch },       // eye position and angles
  chunks: [ { cx, cz, mesh } ],          // mesh objects from Part 2, positions chunk-local
  outline: { x, y, z } | null            // aimed block in world coordinates
}
```

Behaviour:

- Sky: clear colour derived from `time`; day sky near `(0.53, 0.81, 0.92)` at noon, night near `(0.03, 0.04, 0.08)`,
  smooth dawn/dusk tinting. The curve is the renderer's own choice but must be continuous and periodic in `time`.
- Light: the shader multiplies vertex colours by a daylight factor derived from `time` (about 0.25 at night, 1.0 at
  noon) and by a sun-direction term using the vertex normal; the sun direction is derived from `time` and is below
  the horizon at night.
- Fog: linear fog towards the sky colour, factor 0 at 24 blocks from the camera, factor 1 at
  `VIEW_DISTANCE * CHUNK_SIZE` (96) blocks.
- Camera: perspective projection, 70 degree vertical field of view, near 0.1, far 200; view matrix from camera
  yaw/pitch.
- Opaque pass: depth test on, back-face culling on with CCW front faces (mesh winding is already CCW-outward).
  Each chunk is drawn translated by `(cx * 16, 0, cz * 16)`. GL buffers are cached per mesh object (for example a
  `Map` keyed by the mesh object) so unchanged meshes are not re-uploaded every frame.
- Buffer cleanup: at the end of `drawFrame`, delete the GL objects of every cached mesh that is not present in
  this frame's `frame.chunks` and drop it from the cache. Chunk unloading and edit invalidation remove meshes from
  `frame.chunks`, so walking and editing must not leak GPU memory.
- Water pass: after opaque, blending `SRC_ALPHA, ONE_MINUS_SRC_ALPHA`, alpha 0.7, depth mask off, same culling.
- Outline: when `outline` is not null, draw the 12 edges of the unit cube at `(x, y, z)`, scaled by 1.002 about
  its centre, colour `(0.04, 0.04, 0.04)`, depth test on, drawn last.
- `drawFrame` allocates no new GL objects for meshes it has already uploaded.

`tests/renderer.test.js` is a smoke test only: require the file, assert `VX.renderer` exists and `create` is a
function. It never creates a canvas or calls into WebGL.

## Part 5: ui

Files: `src/ui.js`, `src/ui.css`, `tests/ui.test.js`. May call `VX.core` and `VX.blocks`. Touches the DOM only
inside `create` and the event handlers it registers there; never at load time. Never edits `index.html`; all
markup it needs already exists as empty containers.

Exports on `VX.ui`:

- `VX.ui.create(opts)` -> ui object. `opts`:

  ```js
  {
    canvas,        // the HTMLCanvasElement with id "canvas"
    hotbar,        // array of 9 block ids, usually VX.blocks.HOTBAR
    onStart,       // () -> void, start screen was clicked
    onDig,         // () -> void, dig the aimed block
    onPlace,       // () -> void, place the selected block
    onLook,        // (dx, dy) -> void, raw mouse pixel deltas since the last event
    onSelect,      // (index) -> void, hotbar selection changed (0..8)
    onFlyToggle,   // () -> void, F pressed
    onReset        // () -> void, Backspace pressed
  }
  ```

  Inside `create` it finds `#hud`, `#crosshair`, `#hotbar`, `#info`, `#start-screen` with
  `document.getElementById`, fills `#hotbar` with nine cells (background colour from `VX.blocks.get(id).colors.top`)
  and `#start-screen` with the title "Loamlands" and the controls list below, then registers listeners.
- `ui.input` -> the shared input state object, all six booleans false.
- `ui.selected` -> int 0..8, starts at 0.
- `ui.setInfo(text)` -> void. Sets `#info` text content.
- `ui.setSelected(i)` -> void. Clamps to 0..8, updates the highlight, sets `ui.selected`. Does not call `onSelect`.
- `ui.setPlaying(playing)` -> void. `true` hides `#start-screen` and shows `#hud`; `false` does the reverse.

Controls (the start screen lists exactly these):

- W/A/S/D or arrow keys: move
- Space: jump, swim up, fly up
- Shift: sprint, fly down
- F: toggle fly
- 1-9 or mouse wheel: select block
- Left click: dig the aimed block
- Right click: place the selected block
- Backspace: reset all world edits
- Click to start

Behaviour:

- Keys are tracked on `window` keydown/keyup by `e.code`: `KeyW`/`ArrowUp` -> forward, `KeyS`/`ArrowDown` -> back,
  `KeyA`/`ArrowLeft` -> left, `KeyD`/`ArrowRight` -> right, `Space` -> jump (call `preventDefault`),
  `ShiftLeft`/`ShiftRight` -> sprint. keyup clears the flag; a `window` blur clears all six flags.
- `Digit1`..`Digit9` call `setSelected(n - 1)` and `onSelect(n - 1)`. `KeyF` calls `onFlyToggle()` and `Backspace`
  calls `onReset()`; both ignore `e.repeat`.
- Wheel over the canvas: `deltaY > 0` selects the next slot, `< 0` the previous one, wrapping, via `setSelected`
  and `onSelect`; call `preventDefault`.
- Starting: a click on `#start-screen` calls `setPlaying(true)` then `onStart()`, then tries
  `canvas.requestPointerLock()`. The game runs in drag mode when `location.search` contains `nolock=1`, when
  `requestPointerLock` is missing, or when the lock is refused: the call throws, the promise it returns rejects,
  or a `pointerlockerror` event fires.
- Losing the lock: when `pointerlockchange` reports the canvas is no longer `document.pointerLockElement` while
  the game is playing (Escape), ui falls back to drag mode without showing the start screen; look, dig and place
  continue under the drag rules below.
- Pointer-lock mode: `mousemove` deltas (`movementX`, `movementY`) go to `onLook(dx, dy)` per event. `mousedown`:
  button 0 -> `onDig()`, button 2 -> `onPlace()`.
- Drag mode: `mousedown` on the canvas records the position and a movement total; `mousemove` while held sends the
  per-event deltas to `onLook`; `mouseup` with a total movement under 5 pixels fires `onDig()` (button 0) or
  `onPlace()` (button 2).
- `contextmenu` on the canvas is always prevented.
- Sensitivity is applied by Part 6, not here: `onLook` receives raw pixels.
- `src/ui.css` makes the page fill the window with no margins and no scrollbars (`html, body` margin 0,
  `overflow: hidden`) and the canvas a block element filling the viewport (100% width and height). It also styles
  the crosshair (centred on the canvas), the hotbar (nine cells bottom-centre, selected cell highlighted), the
  info line (top-left), and the start screen (full-screen panel over the canvas). The page stays usable without
  it, but the part must ship it.

`tests/ui.test.js` is a smoke test only: require the file, assert `VX.ui` exists and `create` is a function. It
never touches the DOM. Input behaviour is exercised by the integrator in the browser.

## Part 6: integration

Files: `src/main.js`, `tools/build.js`. Owns `VX.debug`. Wires Parts 1-5 together; contains no game rules of its
own beyond the ordering and budgets below. `src/main.js` runs at load: its script tag is last, so the DOM is ready.

### Startup

1. Seed: if `?seed=` is present in `location.search`, use `VX.core.hashSeed(text)`; otherwise read the stored seed
   from localStorage key `loamlands:seed`; if absent, pick `(Math.random() * 4294967296) >>> 0` and store it. The
   chosen seed is always saved back to `loamlands:seed` so a reload keeps the same world.
2. `world = VX.world.create(seed)`; `world.loadEdits()`; `spawn = world.findSpawn()`;
   `player = VX.physics.createPlayer(spawn.x, spawn.y, spawn.z)`.
3. `renderer = VX.renderer.create(document.getElementById('canvas'))`;
   `ui = VX.ui.create({ canvas, hotbar: VX.blocks.HOTBAR, onStart, onDig, onPlace, onLook, onSelect, onFlyToggle, onReset })`.
4. `state = { time: 0.3, seed, fps: 0 }`. `meshCache = new Map()` keyed by `chunkKey(cx, cz)`.
5. `onLook(dx, dy)`: `player.yaw -= dx * 0.0025`; `player.pitch -= dy * 0.0025`, clamped to `+/- (pi/2 - 0.02)`.
6. `onFlyToggle()`: `player.flying = !player.flying`; when enabling, `player.vy = 0`.
7. Window `resize`: set `canvas.width/height` to `clientWidth/clientHeight`, then `renderer.resize` with the same.
8. Run that sizing once at startup, before the first frame, so `drawFrame` never runs on an unsized canvas.

### Each frame (requestAnimationFrame)

1. `dt = clamp((now - last) / 1000, 0, 0.1)`; update `fps` as an exponential moving average (`dt > 0` only).
2. `state.time = (state.time + dt / DAY_LENGTH) % 1`.
3. Chunk loading around the player chunk `(pcx, pcz) = (chunkIndex(player.x), chunkIndex(player.z))`:
   - Candidates: every `(cx, cz)` with Chebyshev distance `<= VIEW_DISTANCE`, nearest first (ties by key).
   - Load budget: call `world.ensureChunk` for at most 2 unloaded candidates per frame.
   - Unload: any loaded chunk with Chebyshev distance `> VIEW_DISTANCE + 1` is unloaded via
     `world.unloadChunk` and removed from `meshCache`.
   - Mesh budget: for loaded candidates missing a `meshCache` entry, mesh at most 2 per frame, nearest first, with
     `VX.mesher.buildChunkMesh(world, cx, cz)` and store the result.
4. `VX.physics.step(player, world, dt, ui.input)`.
5. `aim = VX.physics.raycast(world, player, 5)`.
6. `renderer.drawFrame({ time: state.time, camera: { x: player.x, y: player.y + PLAYER.eyeHeight, z: player.z,
   yaw: player.yaw, pitch: player.pitch }, chunks: [...meshCache entries as { cx, cz, mesh }],
   outline: aim ? { x: aim.x, y: aim.y, z: aim.z } : null })`.
7. `ui.setInfo(...)`: a line with the seed, the player position to one decimal, and `fps` rounded.
8. Dig/place handlers, both re-raycast at action time:
   - `onDig()`: with an aim, `world.setBlock(aim.x, aim.y, aim.z, VX.blocks.AIR)` then `world.saveEdits()`.
   - `onPlace()`: with an aim, target = block + normal; `id = VX.blocks.HOTBAR[ui.selected]`; do nothing when the
     target cube intersects the player AABB (a block is never placed inside the player); otherwise
     `world.setBlock(target, id)` then `world.saveEdits()`.
   - Mesh invalidation: when `world.setBlock` returns `true` for a block at `(x, y, z)`, delete the `meshCache`
     entry for chunk `(chunkIndex(x), chunkIndex(z))` and for all eight neighbouring chunks, diagonals included:
     face emission and corner darkening read blocks one step across a chunk border. Entries that are not loaded
     are skipped. Without this a dug or placed block would never show.
   - `onReset()`: `world.resetEdits()` and clear `meshCache` entirely (chunks regenerate as pure terrain).

### VX.debug (exact functions)

- `VX.debug.getState()` -> `{ seed, time, fps, chunksLoaded, selected, player: { x, y, z, yaw, pitch, onGround,
  inWater, flying } }`.
- `VX.debug.setTime(t)` -> void. Sets `state.time`, wrapped into `[0, 1)`.
- `VX.debug.stepTime(seconds)` -> void. Advances `state.time` by `seconds`, wrapped.
- `VX.debug.setPosition(x, y, z)` -> void. Sets the player position, zeroes velocities.
- `VX.debug.setLook(yaw, pitch)` -> void. Sets the player angles.
- `VX.debug.dig()` -> bool. Calls the `onDig` handler above, so it invalidates meshes the same way; true when a
  block was removed.
- `VX.debug.place()` -> bool. Calls the `onPlace` handler above; false when there is no aim or the target is
  inside the player.
- `VX.debug.resetEdits()` -> void. Same as `onReset`.

### Build tool

`node tools/build.js` reads `index.html`, replaces every `<script src="src/X.js"></script>` with the file content
inlined in a `<script>` tag, replaces the `<link rel="stylesheet" href="src/ui.css">` with the file content inlined
in a `<style>` tag, and writes `dist/loamlands.html` (creating `dist/`). When any referenced file is missing it
lists them and exits 1. Node builtins only; it never modifies `index.html`.

## Script order

Scripts load in this order (this is the order in `index.html`):

1. `src/core.js`
2. `src/blocks.js`
3. `src/world.js`
4. `src/mesher.js`
5. `src/physics.js`
6. `src/renderer.js`
7. `src/ui.js`
8. `src/main.js`
