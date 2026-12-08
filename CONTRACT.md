# Loamlands module contract

Loamlands is an original browser voxel sandbox (see `GOALS.md`). This contract is the single source of truth for
six workers: the architect (this document, `src/core.js`, `src/blocks.js`, `index.html`), the builders of Parts 1-5,
and the integrator (Part 6). A worker who has read only `GOALS.md` and this file can build their part.
(changed in stage 2: the Stage 2 sections at the end extend this contract with Parts 7-17 and the stage 2 ownership
table in `## Stage 2: shared data`; a stage 2 worker reads the Stage 1 sections marked below plus their own section.)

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
  (changed in stage 2: also `VX.items`, `VX.inventory`, `VX.crafting`, `VX.harvest`, `VX.icons`, `VX.figures`,
  `VX.creatures`, `VX.vitals`, `VX.sound` — see `## Stage 2: shared data`.)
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
  (changed in stage 2: block ids are integers 0..11 — `planks` is 10, `workbench` is 11; item ids 0..20 —
  see `## Stage 2: shared data`.)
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
(changed in stage 2: the table has twelve entries — the base appends `planks` (id 10) and `workbench` (id 11),
both solid, opaque, not liquid, `hotbar: true`; `VX.blocks.HOTBAR` stays the nine stage 1 ids and is the creative
fallback only — see `## Stage 2: shared data`.)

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
  `vy = 3.5` (swim up). Outside water, `input.jump` also sets `vy = 3.5` while the block at the feet
  `(floor(x), floor(y), floor(z))` is liquid, or while the player pushes into a bank: the block just ahead of the
  body in the move direction at the feet level is solid and the block one below the feet block is liquid. This
  carries the feet over a bank at the water top or one block above it; a bank two blocks above the water stays out
  of reach, and open water has no wall to push on, so holding jump only bobs at the surface. Leaving water
  restores normal rules.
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
jump apex clears one block but not two; walking into a wall stops; water slows horizontal movement; swimming
into a bank level with the water and one block above it climbs out; a bank two blocks above the water stays out
of reach; holding jump in open water bobs at the surface; raycast straight down hits the top face with normal
`(0, 1, 0)`; raycast through water skips it; `dt` splitting matches a single small step.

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
(changed in stage 2: `frame` gains the optional fields `view`, `figures`, `held` and `outline.progress`, all with
defaults so the stage 1 shape above keeps working — see `## Part 15: renderer changes`.)

Behaviour:

- Sky: clear colour derived from `time`; day sky near `(0.53, 0.81, 0.92)` at noon, night near `(0.03, 0.04, 0.08)`,
  smooth dawn/dusk tinting. The curve is the renderer's own choice but must be continuous and periodic in `time`.
  (changed in stage 2: the sky gains a horizon-to-zenith gradient, a sun, a moon and a few stars —
  see `## Part 15: renderer changes`.)
- Light: the shader multiplies vertex colours by a daylight factor derived from `time` (about 0.25 at night, 1.0 at
  noon) and by a sun-direction term using the vertex normal; the sun direction is derived from `time` and is below
  the horizon at night.
  (changed in stage 2: the night floor rises and the sides must not be shaded twice — night is clearly playable in
  cool dim light and sides stay at no less than two thirds of their mesh colour in daylight —
  see `## Part 15: renderer changes`.)
- Fog: linear fog towards the sky colour, factor 0 at 24 blocks from the camera, factor 1 at
  `VIEW_DISTANCE * CHUNK_SIZE` (96) blocks.
  (changed in stage 2: fog starts at 48 blocks — see `## Part 15: renderer changes`.)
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
  (changed in stage 2: `opts` gains the optional callbacks `onHoldStart`, `onHoldEnd`, `onBag`, `onViewToggle`,
  `onSoundToggle`, `onSlotClick`, `onCraft` and the ui gains methods and screens — all optional, the object above
  keeps working unchanged — see `## Part 16: interface changes`.)

  Inside `create` it finds `#hud`, `#crosshair`, `#hotbar`, `#info`, `#start-screen` with
  `document.getElementById`, fills `#hotbar` with nine cells (background colour from `VX.blocks.get(id).colors.top`)
  and `#start-screen` with the title "Loamlands" and the controls list below, then registers listeners.
  (changed in stage 2: hotbar cells gain an icon, a count and a tool wear bar once `ui.setInventory` is called, and
  the screens the stage 2 ui fills live in the new containers listed in `## Part 16: interface changes`.)
- `ui.input` -> the shared input state object, all six booleans false.
- `ui.selected` -> int 0..8, starts at 0.
- `ui.setInfo(text)` -> void. Sets `#info` text content.
- `ui.setSelected(i)` -> void. Clamps to 0..8, updates the highlight, sets `ui.selected`. Does not call `onSelect`.
- `ui.setPlaying(playing)` -> void. `true` hides `#start-screen` and shows `#hud`; `false` does the reverse.

Controls (the start screen lists exactly these):
(changed in stage 2: the list also has the lines `E: bag screen`, `V: first or third view`,
`M: sound on or off` and `Hold left click: harvest the aimed block`; the dig line becomes hold wording —
see `## Part 16: interface changes`.)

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
    (changed in stage 2: dig becomes hold-to-harvest and place routes through the inventory — placing a block item
    consumes one, a selected food is eaten and a right click on a workbench opens the workbench screen —
    see `## Part 17: integration 2`.)
   - Mesh invalidation: when `world.setBlock` returns `true` for a block at `(x, y, z)`, delete the `meshCache`
     entry for chunk `(chunkIndex(x), chunkIndex(z))` and for all eight neighbouring chunks, diagonals included:
     face emission and corner darkening read blocks one step across a chunk border. Entries that are not loaded
     are skipped. Without this a dug or placed block would never show.
   - `onReset()`: `world.resetEdits()` and clear `meshCache` entirely (chunks regenerate as pure terrain).

### VX.debug (exact functions)
(changed in stage 2: extended by the functions of `## Part 17: integration 2`; the functions below keep their
names and behaviour, and `getState` gains extra fields without dropping any.)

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

(changed in stage 2: superseded by `## Stage 2 script order` at the end of this document.)

Scripts load in this order (this is the order in `index.html`):

1. `src/core.js`
2. `src/blocks.js`
3. `src/world.js`
4. `src/mesher.js`
5. `src/physics.js`
6. `src/renderer.js`
7. `src/ui.js`
8. `src/main.js`

## Stage 2: shared data

Stage 2 (survival and crafting, the `# Stage 2` section of `GOALS.md`) adds Parts 7-17 on top of the stage 1
build. The stage 1 text above stays valid except where a line is marked "changed in stage 2".

### Stage 2 file ownership

No file is owned by two parts. No stage 2 part edits `index.html`, `src/core.js`, `src/blocks.js`,
`src/items.js`, `src/world.js`, `src/mesher.js` or `src/physics.js`. Part 17 owns `src/main.js`.

| Part | Files |
|---|---|
| base (stage 2) | `CONTRACT.md`, `src/items.js`, the two new rows of `src/blocks.js`, `index.html`, `tests/items.test.js`, `tests/blocks.test.js`, `tests/build.test.js`, `tests/world.test.js` (unknown-id range only) |
| 7: inventory | `src/inventory.js`, `tests/inventory.test.js` |
| 8: crafting | `src/crafting.js`, `tests/crafting.test.js` |
| 9: harvesting | `src/harvest.js`, `tests/harvest.test.js` |
| 10: icons | `src/icons.js`, `tests/icons.test.js` |
| 11: figures | `src/figures.js`, `tests/figures.test.js` |
| 12: creatures | `src/creatures.js`, `tests/creatures.test.js` |
| 13: vitals | `src/vitals.js`, `tests/vitals.test.js` |
| 14: sound | `src/sound.js`, `tests/sound.test.js` |
| 15: renderer changes | `src/renderer.js`, `tests/renderer.test.js` |
| 16: interface changes | `src/ui.js`, `src/ui.css`, `tests/ui.test.js` |
| 17: integration 2 | `src/main.js`, `tests/main.test.js` |

Parts 7, 8, 9, 12 and 13 are pure logic, tested in Node. Parts 10, 11 and 14 keep everything except the actual
canvas, WebGL and audio calls in data and pure functions, tested in Node. Every file follows the stage 1
conventions: classic script IIFE, exports on `VX`, nothing touches `window`, `document`, `location`,
`localStorage`, WebGL or Web Audio at load time.

Every number two or more parts need lives in `src/items.js` or `src/blocks.js`; no part repeats one.
Constants only one part needs (movement speeds, spawn timers, UI timings) live in that part's file.

### Item ids and item table (`src/items.js`)

Blocks are items with the same id as their block (ids 1..11; id 0 is air and is not an item, `table[0]` is
`null`). Non-block items continue:

| id | name | kind |
|---|---|---|
| 12 | stick | material |
| 13 | wood axe | tool (axe, wood tier) |
| 14 | wood pick | tool (pick, wood tier) |
| 15 | wood shovel | tool (shovel, wood tier) |
| 16 | stone axe | tool (axe, stone tier) |
| 17 | stone pick | tool (pick, stone tier) |
| 18 | stone shovel | tool (shovel, stone tier) |
| 19 | beef | food |
| 20 | pork | food |

Table entries (`VX.items.table`, indexed by item id; `VX.items.get(id)` returns the entry or `null`):

```js
{ id, name, kind, stack, block, tool, food }
```

- `kind` is `'block' | 'tool' | 'material' | 'food'`.
- `stack` is the maximum units per slot: `VX.items.MAX_STACK = 99` for every kind except tools, which have
  `stack: 1`.
- `block` is the block id, present only for `kind: 'block'` (equal to the item id).
- `tool` is present only for tools: `{ type, tier, wear }` where `type` is `'axe' | 'pick' | 'shovel'`, `tier`
  is `'wood' | 'stone'` and `wear` is the starting durability (`VX.items.TOOL_WEAR`: wood 60, stone 180).
- `food` is present only for food: `{ heal }` with `heal = VX.items.FOOD_HEAL = 6`.

### Tool kinds, tiers, harvest times and drops

- Tool kinds and their blocks (`VX.items.TOOL_BLOCKS`): axe speeds up wood, planks, workbench and leaves;
  shovel speeds up grass, dirt, sand, gravel and snow; pick speeds up stone. A tool of tier `t` is
  `VX.items.TOOL_BONUS[t]` times faster than the hand on its blocks: wood 3, stone 6.
- Hand harvest times in seconds (`VX.items.HAND_TIME`, keyed by block id): leaves 0.4, snow 0.6, sand 0.9,
  grass 1.0, dirt 1.0, gravel 1.2, planks 2.4, workbench 2.4, wood 3.0, stone 7.0. A block id absent from
  the table (air, water) cannot be harvested.
- Helpers: `VX.items.toolMatches(toolId, blockId)` -> bool; `VX.items.harvestTime(blockId, toolId)` -> seconds
  or `null` when the block cannot be harvested; `VX.items.damageFor(toolId)` -> 1 by hand, 3 for any wood
  tool, 5 for any stone tool; `VX.items.dropsFor(blockId, x, y, z)` -> drop list (below).
- Drops: a block drops itself, except grass, which drops dirt (`VX.items.DROP_ITEM`). Leaves drop nothing but
  one stick for every fifth position: a stick when `VX.core.hashSeed(x + ',' + y + ',' + z) %
  VX.items.LEAF_STICK_EVERY === 0`, so the result is repeatable per position. Water and air drop nothing.

### Inventory data shape

Defined by Part 7, read by Parts 8, 13, 16 and 17:

```js
Inventory = { slots: Array(36) }          // slots 0..8 are the hotbar
Slot = { item: int, count: int, wear: int | null } | null
```

- `count` is 1..99. Tools never stack: a tool slot always has `count: 1`.
- `wear` is the remaining uses of a tool, starting at the item table's `wear`; `null` for every other item.
  A tool whose wear reaches 0 breaks: its slot becomes `null`.
- An empty slot is `null`.

### Recipe shape

Recipes are data in `VX.items.RECIPES` (base), the rules are Part 8:

```js
Recipe = { id: string, station: 'hand' | 'bench', out: { item, count }, in: [{ item, count }] }
```

By hand: 1 wood -> 3 planks; 1 planks -> 2 sticks; 5 planks -> 1 workbench.
At a workbench: axe = 3 head + 1 stick, pick = 3 head + 2 sticks, shovel = 1 head + 1 stick. The head is
planks for wood tools and stone for stone tools.

### Harvesting state object

Defined by Part 9, driven by Part 17:

```js
{ x: int, y: int, z: int, progress: float }   // the aimed block, seconds held on it
```

### Creature object

Defined by Part 12; Parts 13 and 17 read it and write the fields marked below:

```js
{
  id: int,                  // unique within the manager, increasing
  kind: 'murk' | 'cow' | 'pig',
  x, y, z,                  // feet position; y is the bottom of the creature
  yaw,                      // facing, the same convention as the player
  health,                   // current health points
  state: 'wander' | 'graze' | 'chase' | 'flee' | 'fade',
  stateTimer,               // seconds left in the current state
  dirTimer,                 // seconds until the next wander direction
  walkPhase,                // animation phase in radians, grows with movement
  hitTimer,                 // seconds until this murk may hit the player again (written by Part 17)
  flashTimer,               // seconds of hit flash left (written by Part 13)
  vocalTimer                // seconds until the next creature sound (Part 12 counts down, Part 17 resets)
}
```

### Vitals object

Defined by Part 13, owned by Part 17: `{ health, sinceHit, regenTimer, dead }`.

### Creative mode

`?creative=1` in `location.search`, read by Part 17 only:

- Creative gives every placeable block kind without limit: all table entries with `hotbar: true` except
  water, in id order — `[1, 2, 3, 4, 5, 6, 7, 8, 10, 11]`, ten kinds. The hotbar (slots 0..8) holds the first
  nine; the tenth, workbench (11), sits in bag slot 9 and is reached through the bag screen. Placing does not
  consume. The inventory object exists for `VX.debug` but survival rules never read it and it is never saved.
- Digging is instant: the aimed block is removed at once, with no harvest progress and no drops.
- Flying is allowed. In survival the F key does nothing and `player.flying` stays false.
- Murks and animals do not appear on their own. Creatures spawned through `VX.debug` behave normally.
- Nothing but `VX.debug` damages the player.

### What is saved and under which storage keys

| key | content | written by |
|---|---|---|
| `loamlands:seed` | the world seed (stage 1) | Part 17 |
| `loamlands:edits:${seed}` | world edits (stage 1) | Part 17 via `world.saveEdits` |
| `loamlands:inv:${seed}` | inventory JSON: `{ "slots": [Slot or null, x36] }` | Part 17 via `VX.inventory.save` |

All three follow the stage 1 rule: no-op when localStorage is unavailable or throws. The reset key
(Backspace, `VX.debug.resetEdits`) clears the world edits and the inventory key — changed in stage 2.

### Changes to stage 1 shared objects

- The `frame` object given to `renderer.drawFrame` gains optional fields, each with a default so the stage 1
  shape keeps working:
  - `frame.view`: `'first' | 'third'`, default `'first'`.
  - `frame.figures`: array of `{ mesh, x, y, z, yaw }` (meshes from Part 11), default `[]`.
  - `frame.held`: `{ mesh, swing } | null`, default `null`: the first-person held item, swing 0..1.
  - `frame.outline.progress`: 0..1, default 0 when missing: harvesting damage on the aimed block.
- The `opts` object given to `ui.create` gains optional callbacks; every stage 1 key keeps its meaning:
  - `onHoldStart()` / `onHoldEnd()`: dig button pressed / released (hold-to-harvest).
  - `onBag()`: E pressed (toggle the bag screen).
  - `onViewToggle()`: V pressed.
  - `onSoundToggle()`: M pressed.
  - `onSlotClick(from, to)`: bag slots clicked in that order.
  - `onCraft(recipeId, atWorkbench)`: a recipe card was clicked.
  All are optional: the stage 1 `src/main.js` passes only the stage 1 keys and must keep working unchanged.
- `VX.debug` keeps every stage 1 function with its name and behaviour; `getState` gains `health`, `view` and
  `mode` fields (see `## Part 17: integration 2`).
- The block table gains ids 10 and 11 (marked in the stage 1 block table section). `VX.blocks.HOTBAR` keeps
  the nine stage 1 ids; stage 2 hotbar contents come from the inventory (survival) or the creative kind list
  above.

### Who builds and who draws

- Figures: Part 11 builds every figure mesh (format in its section). Part 12 builds and draws nothing.
  Part 17 builds the figures for the visible creatures and the player, rebuilding a figure only when its pose
  changed, and passes them in `frame.figures` and `frame.held`. Part 15 draws them from reusable buffers; no
  other part draws figure meshes.
- Sound: Part 17 calls `VX.sound` for every effect except `uiClick`, which Part 16 calls (see Parts 14 and 16).

## Part 7: inventory

Files: `src/inventory.js`, `tests/inventory.test.js`. Pure logic, tested in Node. May call `VX.core` and
`VX.items`. Never calls other parts. Never touches the DOM or storage at load time; storage only inside
`save`/`load`/`clear`, guarded like `VX.world.saveEdits` (no-op when localStorage is missing or throws).

Exports on `VX.inventory`:

- `VX.inventory.create()` -> `Inventory`. Thirty-six slots, all `null`. The player starts with nothing.
- `VX.inventory.add(inv, itemId, count)` -> int. The number of units actually stored; `count <= 0` stores
  nothing and returns 0; the overflow beyond what fits is dropped. Unknown or null `itemId` stores nothing
  and returns 0. Placement
  order: first existing non-full stacks of the same item (stacks whose `wear` is `null`), then empty slots,
  both in slot order. Tools never merge into stacks: a tool always lands in an empty slot with `count: 1` and
  `wear` set from the item table. A stack that is already full (99) is skipped. Returns the units stored.
- `VX.inventory.transfer(inv, from, to)` -> void. The bag move rule: click one slot, then another.
  - `from === to`, either index invalid, or both slots `null`: nothing happens.
  - Target `null`: the whole stack moves to the target slot.
  - Same `item`, neither slot a tool, and the target is not full: merge into the target up to `MAX_STACK`;
    the remainder stays in the source slot.
  - Otherwise (different items, tools, or a full target): the two stacks swap.
- `VX.inventory.takeOne(inv, slot)` -> bool. Removes one unit from the slot (placing a block, eating food).
  When the count reaches 0 the slot becomes `null`. False when the slot is empty or the index is invalid.
  Tools are never taken by count: false when the slot holds a tool.
- `VX.inventory.takeItem(inv, itemId, count)` -> int. Removes up to `count` units of `item` from any slots,
  in slot order 0..35 (crafting consumes ingredients this way). Returns the number of units actually taken.
  Unknown or null `itemId`: 0. Crafting ingredients are stackable items, so tool slots are never touched.
- `VX.inventory.wearTool(inv, slot)` -> bool. Decrements the slot's `wear` by one (harvesting or hitting with
  a tool in hand). True when the wear reached 0: the tool breaks and the slot becomes `null`. False when the
  slot is empty, invalid, or holds a non-tool (nothing is decremented).
- `VX.inventory.count(inv, itemId)` -> int. The total units of that item across all slots (crafting checks
  and the recipe cards use it).
- `VX.inventory.has(inv, itemId, count)` -> bool. True when `count` units of `item` are available.
- `VX.inventory.save(inv, seed)` -> void. Writes `JSON.stringify({ slots: ... })` to the localStorage key
  `` `loamlands:inv:${seed}` ``. `null` slots serialize as `null`. No-op without localStorage or on error.
- `VX.inventory.load(inv, seed)` -> void. Reads that key and fills `inv.slots`. A value is accepted only when
  it parses to an object with a `slots` array of exactly 36 entries, each `null` or `{ item, count, wear }`
  with a known item id, `count` in 1..99 and `wear` `null` for non-tools and a non-negative integer for tools.
  Malformed JSON, a wrong shape or unknown items leave `inv` unchanged. No-op without localStorage.
- `VX.inventory.clear(seed)` -> void. Removes the storage key. Called by the reset path in Part 17.

Edge cases: invalid slot indices are ignored everywhere; `add` never mutates slots it did not fill;
`transfer` and `wearTool` never create slots; loading keeps tool wear exactly as saved.

Tests must cover: stacking and overflow in `add`; tools never stacking; the four `transfer` cases; `takeOne`
emptying a slot to `null`; `takeItem` across slots; `wearTool` breaking at 0 and refusing non-tools;
`count`/`has` across slots; `save`/`load` round trip with a fake `globalThis.localStorage`; malformed stored
data ignored; `clear` removes the key.

## Part 8: crafting

Files: `src/crafting.js`, `tests/crafting.test.js`. Pure logic, tested in Node. May call `VX.core`, `VX.items`
and `VX.inventory`. The recipe data lives in `VX.items.RECIPES`; this part holds the rules only.

Exports on `VX.crafting`:

- `VX.crafting.list()` -> `Recipe[]`. All recipes in table order (the interface draws cards from it). The
  returned array must not be mutated by callers; return a copy.
- `VX.crafting.byId(recipeId)` -> `Recipe | null`.
- `VX.crafting.canCraft(inv, recipeId, atWorkbench)` -> bool. True when:
  - the recipe exists;
  - the station fits: a `'hand'` recipe is craftable anywhere, a `'bench'` recipe only when `atWorkbench` is
    true;
  - the inventory holds every input: `VX.inventory.has(inv, ing.item, ing.count)` for each ingredient;
  - the output fits: there is room for `out.count` units of `out.item` (an existing non-full stack of the same
    item with room, or an empty slot; a tool output needs an empty slot because tools do not stack).
  Unknown recipe id: false. Nothing is changed.
- `VX.crafting.craft(inv, recipeId, atWorkbench)` -> bool. When `canCraft` is false: false, nothing changes.
  Otherwise: `VX.inventory.takeItem` each input ingredient, then `VX.inventory.add` the output with
  `out.count` (a tool output arrives with full wear, which `add` sets from the item table). Returns true.

Edge cases: crafting with the exact amounts works; one unit short of any ingredient fails and changes nothing;
the same recipe can be crafted repeatedly as long as materials last; a full inventory fails on the output-fit
check instead of losing the result.

Tests must cover: every recipe in `VX.items.RECIPES` is craftable when fed exactly its ingredients (hand
recipes with `atWorkbench` false and true, bench recipes only with true); bench recipes fail at hand; missing
or wrong amounts fail and leave the inventory untouched; tool outputs carry full wear; the output-fit rule when
the bag is full; `list` returns a copy; unknown ids return false/null.

## Part 9: harvesting

Files: `src/harvest.js`, `tests/harvest.test.js`. Pure logic, tested in Node. May call `VX.core`, `VX.items`
and `VX.blocks`. Times, tool tiers and the drops rule all come from `src/items.js`; this part holds the
hold-to-harvest state machine only.

Exports on `VX.harvest`:

- `VX.harvest.canHarvest(blockId)` -> bool. True for every block id in `VX.items.HAND_TIME`; false for air,
  water and unknown ids. Water cannot be harvested (the ray also skips it, so this is a guard, not a path).
- `VX.harvest.timeFor(blockId, toolId)` -> float seconds or `null`. Null when `!canHarvest(blockId)`.
  Otherwise `VX.items.harvestTime(blockId, toolId)`: the hand time, divided by the tier bonus when `toolId`
  is a tool that matches the block (`VX.items.toolMatches`), and the hand time otherwise (`toolId` null).
- `VX.harvest.drops(blockId, x, y, z)` -> `{ item: int, count: int }[]`. `VX.items.dropsFor(blockId, x, y, z)`
  unchanged: grass drops dirt, leaves drop one stick for every fifth position (repeatable), other harvestable
  blocks drop themselves, water and air drop nothing.
- `VX.harvest.createState()` -> `{ x: 0, y: 0, z: 0, progress: 0 }`, the harvesting state object.
- `VX.harvest.startAt(state, x, y, z)` -> void. Points the state at the block `(x, y, z)` and sets `progress`
  to 0. Part 17 calls this whenever the dig button is pressed on a new block: letting go, or aiming at another
  block, starts over.
- `VX.harvest.advance(state, dt, blockId, toolId)` -> `{ done: bool, fraction: float }`. Adds `dt` to
  `progress` (clamped at the block's time); `fraction = progress / time` in 0..1. `done` is true when
  `progress >= time` on this call and stays true only until the next `startAt` or `advance` with a new block.
  `dt <= 0` changes nothing and returns the current fraction. When `!canHarvest(blockId)` the state is left
  untouched and the result is `{ done: false, fraction: 0 }`.

Part 17 owns the lifecycle: while the dig button is held on the aimed block it calls `advance` every frame,
plays the harvest tick sound periodically, and on `done` removes the block, gives the drops to the inventory,
wears the tool in hand by one and saves. Part 9 never touches the world, the inventory or sound.

Edge cases: swapping tools mid-hold changes the remaining time (the new time applies to the accumulated
progress); a block harder than the held time shows `fraction` 1 only at completion; negative `dt` is ignored.

Tests must cover: the GOALS hand times for every harvestable block; wood axe on wood is 1.0 s, stone pick on
stone is 7/6 s, a mismatched tool leaves the hand time; drops (grass -> dirt, leaf stick repeatability and
rate, wood -> wood, water/air -> none); `advance` accumulating, clamping at `done`, ignoring `dt <= 0`, and
resetting via `startAt`; water never harvestable.

## Part 10: icons

Files: `src/icons.js`, `tests/icons.test.js`. May call `VX.core`, `VX.items` and `VX.blocks`. Everything except
the drawing data is pure and tested in Node; this part draws no canvas itself — the interface embeds the SVG
markup Part 16 asks for. No image files: every icon is drawn by code on a 16x16 pixel grid.

Exports on `VX.icons`:

- `VX.icons.data(itemId)` -> `{ width: 16, height: 16, pixels: Uint8Array }`. `pixels` is RGBA, 4 bytes per
  pixel, 4096 bytes total, row-major from the top-left. Deterministic: the same `itemId` always produces the
  same bytes. Unknown or null `itemId`: all bytes 0 (fully transparent).
- `VX.icons.svg(itemId)` -> string. Standalone SVG markup built from `data(itemId)`: an `<svg>` element with
  a 16x16 viewBox and one `<rect>` per run of same-coloured pixels in a row (runs may be merged; the worker
  may choose the exact shape). The markup is valid HTML fragment, safe for `innerHTML`, with no external
  references. Unknown or null `itemId`: a fully transparent 16x16 svg.

Drawing rules (the worker's discretion inside these bounds):

- Block items: a small cube in the block's own colours — top face in `colors.top`, sides shaded darker from
  `colors.side` (the same face shades as the mesher: +Y 1.00, +/-X 0.80, +/-Z 0.70), drawn isometrically or
  front-on; the worker picks one style and keeps it for all blocks.
- Stick: a diagonal pixel shape in brown tones.
- Tools: a handle plus a head, one silhouette per tool type (axe, pick, shovel); wood tiers in brown tones,
  stone tiers in grey tones, so the two tiers are distinguishable at 16x16.
- Beef and pork: small meat-coloured pixel shapes, distinct from each other.
- Every icon must be recognizable at 16x16 and must not be fully transparent for any item id 1..20.

Tests must cover: every item id 1..20 produces 16x16 data of 4096 bytes that is not fully transparent; two
calls for the same id return equal bytes; unknown ids (0, 21, -1, null) produce transparent data; `svg`
output starts with `<svg`, contains `viewBox="0 0 16 16"` and no `<image` or external reference; block icons
use the block's top colour somewhere in their pixels.

## Part 11: figures

Files: `src/figures.js`, `tests/figures.test.js`. Pure logic, tested in Node. May call `VX.core`, `VX.items`
and `VX.blocks`. This part builds the box figures of the player, the murk, the cow, the pig and the held item
as mesh data; Part 15 draws them. No DOM, no WebGL.

### Figure format

A `Figure` is mesh data in the chunk mesh layout, in metres:

```js
{
  positions: Float32Array,   // 3 floats per vertex, relative to the figure origin
  normals: Float32Array,     // 3 floats per vertex, unit face normal
  colors: Uint8Array,        // 3 bytes per vertex, RGB; base colour x face shade, no AO, no variation
  indices: Uint32Array       // triangles; per quad [v0, v1, v2, v0, v2, v3], CCW seen from outside
}
```

- Origin: the centre of the figure's footprint at its feet (`y = 0` is the feet, `x` and `z` centred on 0).
- Facing: -Z (north) at yaw 0, the world convention. Part 15 translates the figure by `(x, y, z)` and rotates
  it by `yaw` about +Y.
- Face shades are baked like the mesher: +Y 1.00, -Y 0.55, +/-X 0.80, +/-Z 0.70. Colours are integers 0..255.
- Every figure is built from axis-aligned boxes; a box contributes up to 6 quads. Limb rotation (swing) is
  applied to the box's vertices about the limb pivot before the faces are emitted.

### Exports

- `VX.figures.player(pose)` -> `Figure`. `pose`:

  ```js
  {
    walkPhase: float,   // radians; legs and arms swing about it
    sprint: bool,       // wider swing while sprinting
    swing: float,       // 0..1, the harvesting arm swing (right arm raises and comes down)
    flash: bool,        // true while the player was just hit: every colour lerps 0.6 toward white
    held: int | null    // item id held in the right hand, or null
  }
  ```

  Parts and sizes (metres; the worker may tune within these, the totals must hold): total height 1.8, matching
  `VX.core.PLAYER.height`; head a 0.5 cube on top; body 0.55 wide x 0.6 high x 0.3 deep below the head; two
  arms 0.15 x 0.6 x 0.15 hanging at the sides, pivoting at the shoulders; two legs 0.15 wide x 0.75 high
  pivoting at the hips. Own original colours (the worker picks the palette; not a copy of any other game's
  character). `walkPhase` swings the legs +-0.5 rad (sprint +-0.8) about the hip X axis and the arms opposite
  about the shoulder. `swing` rotates the right arm forward up to 1.2 rad. When `held` is a valid item id, the
  held-item mesh is attached at the right hand.
- `VX.figures.murk(pose)` -> `Figure`. `pose`: `{ walkPhase: float, flash: bool }`. A squat dark boxy body
  (at most 0.8 wide x 0.5 high x 0.6 deep, bottom at y 0.25) on four short legs (y 0..0.25), with two glowing
  eyes on the front face (bright yellow-green boxes slightly proud of the face). Total height at most 0.95,
  matching the movement height below. `flash` brightens toward white like the player's.
- `VX.figures.cow(pose)` -> `Figure`. `pose`: `{ walkPhase: float }`. Boxy body (at most 0.55 wide x 0.6 high
  x 1.1 long, front toward -Z), a head box at the front, four legs, small ears. Total height at most 1.4.
  White or grey body with a darker patch is allowed; legs the darkest.
- `VX.figures.pig(pose)` -> `Figure`. `pose`: `{ walkPhase: float }`. Like the cow but smaller: body at most
  0.5 wide x 0.5 high x 0.8 long, four short legs, a snout box at the front. Total height at most 1.1.
  Pink tones.
- `VX.figures.held(itemId)` -> `Figure`. The held item on its own, for the first-person view: a block item is
  a 0.4 cube in the block's colours; a tool is a handle box plus a head box in the tool's tier colours; the
  stick is a thin box; food is a small box. Origin at the grip point (the centre of the handle for tools, the
  bottom corner for blocks). Invalid or null `itemId`: a figure with all four arrays empty (the caller draws
  nothing).
- `VX.figures.burst(seed)` -> `Figure`. The murk's death burst: eight dark cubes (0.15 side) scattered within
  a radius of about 0.5 around the origin, positions deterministic from `seed` via `VX.core.mulberry32`.
  Part 17 draws it for about 0.6 s where the murk died.

All figures are deterministic: the same pose and arguments produce identical arrays.

Tests must cover: every figure has consistent array lengths (positions 3 per vertex, indices a multiple of 3,
indices in range), all values finite; the player figure is 1.8 high and its bounding box is at most 1.0 wide
in x and z; the murk at most 0.95 high, the cow 1.4, the pig 1.1; `flash: true` produces strictly brighter
colours than `flash: false` for the same pose; different `walkPhase` values produce different positions;
`held` for every item id 1..20 produces a non-empty figure except null; `held(null)` produces an empty figure;
`burst(1)` twice is identical and `burst(1)` differs from `burst(2)`; all poses used by the game (the values
Part 17 passes) produce valid figures.

## Part 12: creatures

Files: `src/creatures.js`, `tests/creatures.test.js`. Pure logic, tested in Node. May call `VX.core`,
`VX.items` and `VX.blocks`, and reads terrain only through `world.getBlock` (a stub with `getBlock` is enough
for tests). Never touches the DOM, never draws, never plays sound. Spawn limits, creature health, aggro range,
the hit pause and the flee time come from `src/items.js`; speeds and timers are module constants here.

The creature object is the shared shape in `## Stage 2: shared data`. Kinds: `'murk'`, `'cow'`, `'pig'`.
Movement heights and footprints (Part 13 uses them for the crosshair test, Part 11 matches them visually):
footprint 0.6 x 0.6; height murk 0.95, cow 1.4, pig 1.1.

Module constants (this part only): `MURK_WANDER_SPEED = 1.0`, `MURK_CHASE_SPEED = 2.6`,
`ANIMAL_WANDER_SPEED = 0.8`, `ANIMAL_FLEE_SPEED = 4.0`, `MURK_SPAWN_MIN = 20`, `MURK_SPAWN_MAX = 40`,
`ANIMAL_SPAWN_MIN = 16`, `ANIMAL_SPAWN_MAX = 32`, `MURK_SPAWN_EVERY = 1.5`, `ANIMAL_SPAWN_EVERY = 3.0`,
`MURK_SPAWN_CHANCE = 0.3`, `ANIMAL_SPAWN_CHANCE = 0.4`, `GROUP_MIN = 2`, `GROUP_MAX = 3`,
`FADE_TIME = 1.0`, `DESPAWN_DIST = 60`, night threshold: night is `Math.sin(TAU * (time - 0.25)) < -0.08`
(the same sun curve the renderer uses; `TAU = 2 * Math.PI`).

Exports on `VX.creatures`:

- `VX.creatures.create()` -> `Manager`: `{ list: [], nextId: 1, murkTimer: 0, animalTimer: 0 }`.
- `VX.creatures.isNight(time)` -> bool. The night test above.
- `VX.creatures.trySpawn(manager, world, player, time, rand, dt)` -> void. Counts `manager.murkTimer` and
  `manager.animalTimer` down by `dt`; when one reaches 0 it resets to its `EVERY` value and attempts a spawn:
  - Murks: only when `isNight(time)` and the murk count is below `VX.items.MURK_LIMIT`, and `rand() <
    MURK_SPAWN_CHANCE`. One murk per attempt, at a random angle and distance `MURK_SPAWN_MIN..MURK_SPAWN_MAX`
    from the player. Being at least 20 blocks away is what keeps murks from appearing right in view next to
    the player; no view-cone test is done.
  - Animals: by day and by night, when the animal count is below `VX.items.ANIMAL_LIMIT` and
    `rand() < ANIMAL_SPAWN_CHANCE`. A group of `GROUP_MIN..GROUP_MAX` animals of one kind (cow or pig, chosen
    by `rand`) at one spot, random angle, distance `ANIMAL_SPAWN_MIN..ANIMAL_SPAWN_MAX`.
  - Ground test for a candidate `(x, z)`: scan `y` from 63 down through `world.getBlock`; the first solid
    non-liquid block found at height `sy` must have the two blocks above it (`sy + 1`, `sy + 2`) non-solid and
    non-liquid, the column's surface block (its highest non-air block) must not be water, and the candidate
    must be at least 4 blocks from the player in xz. Try up to 8 candidates per
    attempt; when none qualifies, skip this spawn. New creatures get `health` from `VX.items` (murk 10, cow 8,
    pig 5), `state: 'wander'`, fresh timers, `hitTimer` and `flashTimer` 0, `vocalTimer` 2..8 (used for the
    animal sounds and the murk growls alike).
- `VX.creatures.step(manager, world, player, dt, time, rand)` -> void. Moves every creature:
  - Timers: `hitTimer`, `flashTimer`, `vocalTimer` count down, clamped at 0. `walkPhase` grows by
    `speed * dt * 4` while the creature moves.
  - Murks: when `!isNight(time)` and the state is not `'fade'`, the state becomes `'fade'` with
    `stateTimer = FADE_TIME`; fading murks stand still and are removed from `list` when `stateTimer` reaches 0
    ("at dawn the murks left fade away"). Otherwise a murk whose horizontal distance to the player is below
    `VX.items.MURK_AGGRO` is in `'chase'`: it moves toward the player at `MURK_CHASE_SPEED`. Otherwise it
    wanders at `MURK_WANDER_SPEED`, picking a new random yaw every 2..5 s (`dirTimer`, using `rand`). Murks
    never target animals; they chase the player position as it is.
  - Cows and pigs wander at `ANIMAL_WANDER_SPEED`, alternating with `'graze'` (standing still 1..3 s). When
    hit, Part 13 sets `state: 'flee'` and `stateTimer = VX.items.ANIMAL_FLEE_TIME`; during `'flee'` they run
    from the player at `ANIMAL_FLEE_SPEED` until `stateTimer` reaches 0, then wander again.
  - Movement and collision, per creature: attempt the move along `yaw`; the AABB (0.6 footprint, the kind's
    height) is tested against `world.getBlock` like the player's, axis by axis. A horizontal move into a column
    whose top is more than 1 block above the feet is refused (a wall), and a column whose surface is water is
    refused too, so land creatures never walk into water. Each step the feet settle onto the highest solid
    non-liquid block top under the footprint: they step up at most 1 block and fall at up to 12 blocks per
    second, so a creature never floats when the block under it is removed. When the horizontal move is blocked
    and no step is possible, the move stops and a wanderer re-rolls its direction. Creatures cannot pass
    through blocks, so walls and a roof keep a murk out.
  - Despawn: any creature more than `DESPAWN_DIST` from the player is removed (except murks in `'fade'`,
    which finish their fade first).
- `VX.creatures.resetVocal(creature, rand)` -> void. Sets `vocalTimer` to 4..8 s (the animal's low or grunt,
  or the murk's growl, just played). Part 17 calls this after playing a creature sound.
- `VX.creatures.sizeOf(kind)` -> `{ width, height }` or `null`. The footprint and movement height above
  (Part 13 uses it for the crosshair test); `null` for an unknown kind.

Determinism: with the same `rand` generator (e.g. `VX.core.mulberry32(seed)`) and the same inputs, spawning
and stepping are byte-identical.

Tests must cover (a stub `world` with `getBlock` over a flat or simple terrain): murks spawn only at night and
never above `MURK_LIMIT`; animals spawn by day too and never above `ANIMAL_LIMIT`; no spawn in water or with
no headroom; murks fade and are removed at dawn; a chasing murk closes distance and stops at a wall; a murk
hops a one-block step; animals flee after `state` is set to `'flee'` and return to wander; despawn beyond 60
blocks; `sizeOf` values; determinism with a seeded rand.

## Part 13: vitals

Files: `src/vitals.js`, `tests/vitals.test.js`. Pure logic, tested in Node. May call `VX.core`, `VX.items`,
`VX.blocks` and `VX.creatures.sizeOf`. Never touches the DOM, the world or the inventory. Damage values,
creature health, drops, the hit pause and the health maximum come from `src/items.js`; the regeneration
timing is a module constant here.

Module constants (this part only): `REGEN_DELAY = 10` (seconds without damage before health comes back),
`REGEN_EVERY = 4` (seconds per point), `REGEN_AMOUNT = 1`, `KNOCK_SPEED = 4.5` (m/s horizontal knock-back),
`KNOCK_UP = 3.0` (m/s up), `CREATURE_KNOCK = 0.35` (blocks a creature is pushed back when hit),
`FLASH_TIME = 0.25` (seconds of hit flash on a creature).

The vitals object (shared shape): `{ health, sinceHit, regenTimer, dead }`.

Exports on `VX.vitals`:

- `VX.vitals.create()` -> `{ health: VX.items.MAX_HEALTH, sinceHit: 0, regenTimer: 0, dead: false }`.
- `VX.vitals.update(v, dt)` -> void. `sinceHit += dt`. Regeneration: while `!dead` and `sinceHit >=
  REGEN_DELAY` and `health < MAX_HEALTH`, `regenTimer += dt`; at `regenTimer >= REGEN_EVERY` health goes up by
  `REGEN_AMOUNT` (clamped at the maximum) and `regenTimer` resets to 0. Any damage resets both timers.
- `VX.vitals.hitPlayer(v, player, amount, fromX, fromZ)` -> bool. True when this hit brings health to 0 and
  sets `dead`. Decrements `health` (never below 0), resets `sinceHit` and `regenTimer`, and knocks the player
  back: the horizontal direction from `(fromX, fromZ)` to the player sets `player.vx` and `player.vz` to
  `KNOCK_SPEED`, and `player.vy` is set to `KNOCK_UP`. A zero-length direction (hit from the player's own
  position) leaves the velocities unchanged. Part 17 uses this for a murk touching the player (amount
  `VX.items.MURK_DAMAGE`) and for `VX.debug.damagePlayer`.
- `VX.vitals.creatureInCrosshair(list, player, maxDist)` -> creature or `null`. Ray test from the eye
  `(player.x, player.y + eyeHeight, player.z)` along the player's view direction (the stage 1 ray direction
  formula), against each creature's AABB from `VX.creatures.sizeOf(creature.kind)` centred on its feet
  position. The nearest creature hit at a distance less than `maxDist` (default 5) wins; no creature or none
  that far: `null`. Part 17 passes the distance to the aimed block as `maxDist`, so a creature only counts
  when it is nearer than the block in front of it.
- `VX.vitals.hitCreature(creature, toolId, player)` -> `{ damage: int, tool: int | null, died: bool, drops: { item, count }[] }`.
  - `damage` is `VX.items.damageFor(toolId)`: 1 by hand, 3 for any wood tool, 5 for any stone tool.
  - `tool` is `toolId` when it is a tool id, else `null` (Part 17 wears the tool by one when `tool` is not
    null; a tool hit wears it exactly like harvesting).
  - The creature loses `damage` health, gets `flashTimer = FLASH_TIME` and is pushed `CREATURE_KNOCK` blocks
    horizontally away from the player (position only; collision is not re-checked for this small push).
  - When health reaches 0: `died` is true and `drops` are the kind's drops from `VX.items` — cow: 2 beef,
    pig: 1 pork, murk: nothing — otherwise `drops` is `[]`. Part 17 removes a dead creature from the manager
    and gives the drops to the inventory. Animals additionally get `state: 'flee'` and
    `stateTimer = VX.items.ANIMAL_FLEE_TIME` when they survive ("when hit they run from the player for a few
    seconds"); murks do not flee.
- `VX.vitals.canEat(inv, slot)` -> bool. True when the slot holds a food item (item kind `'food'`, read from
  the shared slot shape) and `health < VX.items.MAX_HEALTH`. Eating at full health does nothing.
- `VX.vitals.eat(v)` -> void. `health = min(MAX_HEALTH, health + VX.items.FOOD_HEAL)`. Part 17 consumes the
  food unit with `VX.inventory.takeOne` after `canEat`.
- `VX.vitals.respawn(v)` -> void. `health = MAX_HEALTH`, `dead = false`, `sinceHit = 0`, `regenTimer = 0`.
  Part 17 moves the player back to the spawn point; the inventory is kept.

Tests must cover: `update` regens only after the delay and only when not dead; damage resets the timers;
`hitPlayer` clamps at 0, returns true on the killing hit, knocks in the direction away from the source and
leaves velocities unchanged for a zero-length source; `creatureInCrosshair` picks the nearest of two
creatures, ignores creatures behind the player or beyond the distance, and returns null on an empty list;
`hitCreature` damages 1/3/5 by hand/wood/stone, sets the flash and flee (animals flee, murks do not), kills
at 0 health with the right drops; `canEat`/`eat` respect the full-health rule and the 20 cap; `respawn`
restores everything.

## Part 14: sound

Files: `src/sound.js`, `tests/sound.test.js`. May call `VX.core`. Everything except the actual Web Audio calls
is data and pure functions, tested in Node: the effect table, the enable flag and the distance volume are all
testable without an AudioContext. No sound files: every effect is synthesised in code.

Exports on `VX.sound`:

- `VX.sound.names` -> `string[]`. Every effect name:

  `step` (footstep; Part 17 plays it quicker when sprinting via `rate`), `tick` (harvest tick while holding),
  `break` (block breaking), `place` (block placed), `pickup` (item picked up), `craft` (crafting done),
  `toolBreak` (a tool broke), `hit` (a hit landed on a creature), `hurt` (the player was hurt),
  `fell` (the player fell), `eat` (eating), `growl` (a murk growls: near the player or when one dies),
  `murkDie` (a murk dies), `cowLow` (a cow lows now and then), `pigGrunt` (a pig grunts now and then),
  `uiClick` (soft click in the bag and recipe screens; Part 16 calls this one, every other effect is called
  by Part 17).

- `VX.sound.effects` -> object, name -> effect data: `{ duration: float seconds, wave: 'sine' | 'square' |
  'triangle' | 'sawtooth', freqFrom: float Hz, freqTo: float Hz, gain: float 0..1 }`. Pure data: every name
  in `names` has an entry, every duration is 0.05..0.6 s, every gain 0..1, and no two names share the same
  wave and frequency pair (each effect is distinct). Effects are short and distinct; none is harsh or loud
  (gains at or below 0.3).
- `VX.sound.init()` -> void. Creates the `AudioContext` on the first call (browsers need a user gesture
  first; Part 17 calls this from the start-screen click). Safe to call any number of times; no-op when Web
  Audio is unavailable. Never throws.
- `VX.sound.toggle()` -> bool. Flips the enabled flag and returns the new state. M presses this through
  Part 17. Works before `init`.
- `VX.sound.isEnabled()` -> bool. The enabled flag; true until the first `toggle`.
- `VX.sound.play(name, opts)` -> void. `opts` is optional: `{ volume: 0..1, rate: 0.5..2 }`. Plays the effect
  as a short synthesised blip: an oscillator at `freqFrom * rate` sliding to `freqTo * rate` over
  `duration / rate`, a gain envelope from `gain * volume` down to silence. No-op when disabled, when the
  name is unknown, before `init`, or when `AudioContext` is unavailable. Never throws.
- `VX.sound.volumeForDistance(d, maxDist)` -> float. Pure: `clamp(1 - d / maxDist, 0, 1)`; creature sounds
  (growl, cowLow, pigGrunt) use it so they are quieter with distance.

Tests must cover: every name has an effect entry with the ranges above and all pairs distinct; `toggle` flips
and reports; `isEnabled` starts true; `play` with any name, before `init`, is a silent no-op that does not
throw; `volumeForDistance` is 1 at distance 0, 0 at `maxDist` and beyond, linear between.

## Part 15: renderer changes

Files: `src/renderer.js`, `tests/renderer.test.js` (the stage 1 smoke test stays a smoke test). Edits the
stage 1 renderer. May call `VX.core` and `VX.blocks`. Touches WebGL only inside `create`, `resize`,
`drawFrame`; never at load time. Does not call any other part: figure meshes arrive through the `frame`
object, so nothing of Part 11 (or any other stage 2 part) needs to exist when this file loads or draws —
the stage 1 `src/main.js` and `tests/main.test.js` must keep working against this file unchanged.

### New `frame` fields (all optional, each with a default)

- `frame.view`: `'first' | 'third'`, default `'first'`.
- `frame.figures`: array of `{ mesh, x, y, z, yaw }`, default `[]`. Each `mesh` is a `Figure` from Part 11
  (positions relative to the figure origin, metres). Draw each translated by `(x, y, z)` and rotated by
  `yaw` about +Y, with the terrain shader (same daylight, sun and fog) after the chunk passes and before the
  outline. The renderer does not need to know what a figure is: it draws positions, normals, colors,
  indices like any chunk mesh. Cull back faces as usual.
- `frame.held`: `{ mesh, swing } | null`, default `null`. First-person held item: drawn in view space at the
  lower right of the screen (about a third of the viewport height across), rotated about the grip by the
  `swing` value 0..1 (the swing raises and lowers the item; the exact curve is the renderer's choice).
  Nothing is drawn in view space when `frame.view` is `'third'` (there the held item is part of the player
  figure, built by Part 17 and passed in `frame.figures`).
- `frame.outline.progress`: 0..1, default 0 when the field is missing (stage 1 callers pass no progress).
  Harvesting damage on the aimed block: as progress grows the outline shows it — the worker's choice of
  look, e.g. a dark overlay cube scaled by progress or the outline darkening; it must be clearly visible at
  0.5 and near-full at 1.

### Drawing figures

`frame.figures`, `frame.held` and the bursts are figure meshes. Part 15 draws them with dedicated reusable
buffers that it refills each frame (uploading the new positions, normals, colours and indices into the
existing buffers), never through the per-chunk mesh cache and never by creating and deleting a vertex array
and four buffers every frame. Chunk meshes keep the stage 1 per-object buffer cache; figures do not use it.

### Light and sky fixes (the goals' browser findings)

- Night must be clearly playable in cool dim light: the daylight floor at night rises from 0.25 to at least
  0.30, tinted cool (slightly blue). Dawn and dusk stay warm.
- Block sides were shaded twice (the mesher bakes face shade, the shader applied a sun term on top). In full
  daylight the four side faces must render at no less than about two thirds of their mesh colour: the shader's
  light factor on vertical faces must be raised (at least ~0.95 at daylight 1.0, or another compensation that
  meets the same floor). Top and bottom faces keep their full directional range.
- The sky gets a horizon-to-zenith gradient (drawn before the terrain, e.g. a sky dome or fullscreen quad),
  a sun disc, a moon disc and a few stars visible at night. The clear colour stays as the fog colour.
- Fog starts at 48 blocks (`FOG_NEAR = 48`), still reaching 1 at 96.

Everything else in the stage 1 renderer behaviour (outline, water pass, buffer cleanup and caching, camera
maths) stays as it is. `tests/renderer.test.js` stays a smoke test: require the file, assert `VX.renderer`
exists and `create` is a function; it may additionally assert the new pure helpers if the worker exports any,
but it never creates a canvas or calls into WebGL.

## Part 16: interface changes

Files: `src/ui.js`, `src/ui.css`, `tests/ui.test.js` (the stage 1 smoke test stays a smoke test). Edits the
stage 1 ui. May call `VX.core`, `VX.blocks`, `VX.items`, `VX.icons`, `VX.crafting` and `VX.inventory` (for the
recipe card counts), and calls `VX.sound.play('uiClick')` for the bag and recipe screen clicks. Touches the DOM
only inside `create` and the handlers it registers there; never at load time. Never edits `index.html`. No
stage 2 part needs to exist when this file loads: every `VX.items`/`VX.icons`/`VX.crafting`/`VX.inventory`/
`VX.sound` use happens inside `create`'s event paths and the methods below, and the stage 1 `src/main.js`
(which passes only the stage 1 `opts` keys and never calls the new methods) must keep working against this file
unchanged, with the hotbar and start screen looking as they do now.

### Containers (all in `index.html` now; this part fills and styles them)

- Inside `#hud`: `#progress-ring` (harvest progress ring at the crosshair, hidden until progress starts),
  `#health-bar` (health bar above the hotbar, hidden in creative mode), `#pickup-note` (the "+1 wood" note).
- Outside `#hud`: `#hurt-flash` (red flash over the screen edges), `#bag-screen` (bag panel, hidden),
  `#workbench-screen` (workbench panel, hidden), `#fell-screen` ("You fell" screen, hidden).
- `#hotbar` keeps its nine cells; each cell gains an icon, a count label and a tool wear bar.

### New optional `opts` callbacks (stage 1 `opts` keeps working unchanged)

- `onHoldStart()` / `onHoldEnd()`: the dig press (mouse button 0), in pointer-lock mode and in drag mode. A
  press begins on mousedown and ends on mouseup, however far the mouse moved: `onHoldStart()` fires on
  mousedown and `onHoldEnd()` on mouseup. When these hold callbacks are registered they are the single dig
  trigger and `onDig()` is not fired for the same press, so one press produces exactly one hold pair and never
  a second dig action. On mouseup the dig button fires `onHoldEnd()`; `onDig()` follows it only in the stage 1
  configuration, where no hold callback is registered and `onHoldEnd` does not exist — the two never fire for
  the same press. The click that only re-locks the pointer after Escape (the stage 1 `swallowClick` path)
  fires neither `onHoldStart` nor `onHoldEnd` nor `onDig`.
- `onBag()`: `KeyE` pressed (ignore `e.repeat`).
- `onViewToggle()`: `KeyV` pressed (ignore `e.repeat`).
- `onSoundToggle()`: `KeyM` pressed (ignore `e.repeat`).
- `onSlotClick(from, to)`: in the bag screen, the first clicked slot is kept selected, the next clicked slot
  is passed as `to` (Part 7's transfer rule decides what happens); clicking the same slot twice only clears
  the selection.
- `onCraft(recipeId, atWorkbench)`: a recipe card was clicked.

Every callback above is optional: when a callback is missing the key or click does nothing.

### New ui methods

- `ui.setBagOpen(open)` -> void. Shows or hides `#bag-screen`; closing also clears the slot selection.
  While the bag or workbench screen is open the game keeps running; opening a screen releases pointer lock
  so slots can be clicked; `Escape` closes an open screen.
- `ui.setWorkbenchOpen(open)` -> void. Same for `#workbench-screen`.
- `ui.setInventory(inv)` -> void. Renders the hotbar from `inv.slots[0..8]` (icon via `VX.icons.svg`, count
  when above 1, wear bar for tools as a thin bar under the icon, width = wear / starting wear) and the two
  screens' 36-slot grids (slot 0..8 marked as the hotbar row). Before the first call the hotbar keeps the
  stage 1 coloured cells, so the stage 1 game is unaffected.
- `ui.setHealth(health)` -> void. `#health-bar` fill width = `health / VX.items.MAX_HEALTH`; the bar turns
  from green to red as health drops (the worker's palette).
- `ui.setHarvestProgress(fraction)` -> void. 0..1: draws the ring at the crosshair (an SVG circle with a
  stroke-dasharray arc); hides the ring at 0 or when called with `null`.
- `ui.setHurtFlash()` -> void. Triggers the `#hurt-flash` red edge flash for about 0.4 s (CSS animation).
- `ui.showPickup(text)` -> void. Shows `#pickup-note` with the text (e.g. "+1 wood"), auto-hides after
  about 1.2 s; a new pickup replaces the current note and restarts the timer.
- `ui.showFell()` -> void. Shows `#fell-screen` with the words "You fell" for about 2.5 s, then hides it.
  Part 17 respawns the player on its own timer.

### Screens

- Bag screen: the title "Bag", the 36-slot grid (first row = hotbar slots), and the hand recipe cards from
  `VX.crafting.list()` filtered to `station: 'hand'`. Workbench screen: the title "Workbench" and the cards
  with `station: 'bench'`. Each card shows the result icon and name, each ingredient's icon with `have/need`
  counts (`VX.inventory.count` vs the recipe amount), and is dimmed when `VX.crafting.canCraft(inv, id,
  atWorkbench)` is false. Clicking an affordable card calls `onCraft(id, atWorkbench)`; a dimmed card does
  nothing.
- Every bag, workbench and card click plays `VX.sound.play('uiClick')` (guarded: only when `VX.sound` and
  its `play` exist, so the file works before Part 14 lands).
- Start screen controls list gains: `E: bag screen`, `V: first or third view`, `M: sound on or off`, and the
  dig line becomes `Hold left click: harvest the aimed block` (right click keeps "place the selected block").

`src/ui.css` styles all of the above: the ring at the crosshair, the health bar centred above the hotbar,
the hurt flash as a full-screen red-edged overlay, the two screens as panels over the canvas (slot grids and
recipe cards in the game's own plain style — a list of cards, not a crafting grid copy), the fell screen as
a dim full-screen panel, and the pickup note above the hotbar.

`tests/ui.test.js` stays a smoke test: require the file, assert `VX.ui` exists and `create` is a function;
it never touches the DOM.

## Part 17: integration 2

Files: `src/main.js`, `tests/main.test.js`. Owns `VX.debug`. Rewrites the stage 1 `src/main.js`, wiring
Parts 7-16 together; it contains no game rules of its own beyond the ordering and budgets below — every rule
lives in the part that owns it. The stage 1 startup, chunk streaming, mesh budgets and invalidation rules in
`## Part 6: integration` all still apply; what changes is listed here.

### Startup (additions to the stage 1 startup)

1. `creative = location.search contains 'creative=1'`.
2. `inv = VX.inventory.create()`; in survival `VX.inventory.load(inv, seed)`. In creative the inventory
   exists for `VX.debug` only and is never saved.
3. Hotbar selection: survival selects inventory slot `ui.selected` (0..8). In creative, slots 0..9 of `inv`
   are filled with the kind list `[1, 2, 3, 4, 5, 6, 7, 8, 10, 11]` (placeable kinds except water, from the
   `hotbar` table flags), one unit each: slots 0..8 are the hotbar and slot 9 holds the tenth kind (workbench)
   for the bag screen. `ui.setInventory(inv)` draws them; placing never consumes, so the counts stay 1 and
   the slots are never emptied. `VX.debug.give`/`getInventory` work on the same slots.
4. `vit = VX.vitals.create()`; `cre = VX.creatures.create()`; `harvestState = VX.harvest.createState()`;
   `holding = false`; `view = 'first'`; `heldMesh = null`, `heldSwing = 0`; `walkDist = 0` (footstep
   distance accumulator); `bursts = []` (murk death effects: `{ mesh, x, y, z, until }`).
5. `VX.sound.init()` is called from the start-screen click (`onStart`), the first user gesture.
6. The ui is created with the stage 1 `opts` keys plus `onHoldStart`, `onHoldEnd`, `onBag`, `onViewToggle`,
   `onSoundToggle`, `onSlotClick`, `onCraft`. The fallback shell when `VX.ui.create` throws keeps the stage 1
   behaviour and gains the same optional methods as no-ops where sensible.
7. `onFlyToggle`: in survival it does nothing (`player.flying` stays false); in creative it toggles as in
   stage 1.
8. `onReset`: `world.resetEdits()`, `VX.inventory.clear(seed)` (survival), clear `meshCache` and `stale`,
   reset the inventory to empty (survival).

### Each frame, in order

1. `dt`, `fps`, `state.time` advance and chunk streaming exactly as stage 1.
2. `VX.physics.step(player, world, dt, (started && !vit.dead) ? ui.input : noInput)`.
3. Creatures (skipped when not started):
   - `VX.creatures.trySpawn(cre, world, player, state.time, rand, dt)` and
     `VX.creatures.step(cre, world, player, dt, state.time, rand)`, where `rand` is
     `VX.core.mulberry32((seed + frameCount) >>> 0)` and `frameCount` is a counter raised once per frame.
     In creative, auto-spawn is skipped (no murks, no animals appear on their own); debug-spawned creatures
     still step.
   - Murk hits on the player: while `vit.dead` is true no hit lands (creatures keep moving); otherwise for
     each murk with `hitTimer <= 0` whose body is within 1.1 blocks of the player (xz distance to the
     creature centre below 1.1, or overlapping AABBs), call `VX.vitals.hitPlayer(vit, player,
     VX.items.MURK_DAMAGE, creature.x, creature.z)`, set `creature.hitTimer = VX.items.MURK_HIT_PAUSE`, play
     `hurt`, call `ui.setHurtFlash()`. When `hitPlayer` returns true (the player fell): play `fell`, call
     `ui.showFell()`, and after about 2.5 s set the player position back to the world spawn point, zero the
     velocities and call `VX.vitals.respawn(vit)`. The inventory is kept.
4. `VX.vitals.update(vit, dt)`.
5. Aim: `aim = VX.physics.raycast(world, player, 5)`. A creature may be hit only when it is nearer than the
   aimed block, so a creature behind the block cannot be hit and the aimed block can still be harvested. Part
   17 measures the distance from the eye to the aimed block's hit face (the raycast returns the hit block and
   the normal of the face it was entered through) and passes that distance as `maxDist`:
   `creature = VX.vitals.creatureInCrosshair(cre.list, player, aimHitDistance)`, or the full reach 5 when
   there is no aim.
6. Harvest hold (survival only): while `holding` and no creature is in the crosshair and there is an aim:
   - if the aim block differs from `harvestState.x/y/z`, `VX.harvest.startAt(harvestState, aim...)`.
   - `res = VX.harvest.advance(harvestState, dt, blockId, selectedToolId)`; `ui.setHarvestProgress(res.fraction)`;
     play `tick` about every 0.25 s of holding.
   - on `res.done`: `world.setBlock(aim..., AIR)`, `world.saveEdits()`, mesh invalidation as stage 1; play
     `break`; give each drop from `VX.harvest.drops` to the inventory (`VX.inventory.add`),
     `ui.showPickup('+N name')` and play `pickup` for each drop that fit; if a tool was in hand,
     `VX.inventory.wearTool(inv, slot)` — play `toolBreak` when it returns true. The hold does not stop: the
     player keeps the button down and the next aimed block starts from 0 (the first bullet's `startAt` runs
     once the aim moves to the block behind).
   - when `holding` and a creature is in the crosshair or the aim is lost: the hold stops without harvesting
     (`holding = false`, progress ring hidden).
7. The dig press, delivered by `onHoldStart()`; `onDig()` and `VX.debug.dig()` route to the same handler, so
   one press is exactly one action:
   - with a creature in the crosshair (both modes): hit it —
     `res = VX.vitals.hitCreature(creature, selectedToolId, player)`; if `res.tool`, wear it (`toolBreak`
     sound when it breaks); play `hit`; if `res.died`: remove the creature from `cre.list`, give each of its
     `drops` to the inventory with the pickup note and `pickup` sound (a murk has no drops), and for a murk
     also play `murkDie` and push a `{ mesh: VX.figures.burst(seed), x, y, z, until }` entry into `bursts`.
   - otherwise in survival: `holding = true`, `VX.harvest.startAt(harvestState, aim...)` when there is an
     aimed harvestable block (nothing starts on air or water).
   - otherwise in creative: remove the aimed block instantly (`world.setBlock` AIR, save, invalidate); no
     drops, no harvest state.
8. `onPlace()` (right click), routed in this order:
   - creative: place the selected kind at the aim face as stage 1 (never inside the player), no consumption.
   - survival:
     1. the selected slot holds food and `VX.vitals.canEat(inv, slot)`: `VX.inventory.takeOne`,
        `VX.vitals.eat(vit)`, play `eat`;
     2. the aimed block is a workbench: open the workbench screen (`ui.setWorkbenchOpen(true)`) and return;
     3. the selected item is a block item: place at the aim face under the stage 1 rules (never inside the
        player), and on a successful `world.setBlock` call `VX.inventory.takeOne(inv, slot)`, play `place`
        and save;
     4. otherwise (tools, sticks, empty slot, no aim): nothing happens.
9. Views and camera:
   - first view: camera at the eye, as stage 1; `frame.held` is set when the selected slot holds an item:
     `{ mesh: VX.figures.held(itemId), swing: holding ? harvest fraction : 0 }` (the mesh is rebuilt only
     when the selection or the harvest state changes, not every frame).
   - third view: camera 4.5 blocks back along the view direction from the eye and 0.4 above it, looking
     where the player looks; if a solid block is in the way, march back from the head in 0.25 steps
     (`world.getBlock` + `VX.blocks.isSolid`) and put the camera at the last free step, never closer than
     0.75 blocks behind the head.
   - figures in `frame.figures`: in third view the player figure
     (`VX.figures.player({ walkPhase, sprint, swing, flash, held })` — `walkPhase` from `walkDist`, `sprint`
     from input while moving, `swing` from the harvest fraction, `flash` while the hurt flash is showing,
     `held` the selected item id); every creature within `VIEW_DISTANCE * CHUNK_SIZE + 8` blocks of the
     camera gets its kind figure (`VX.figures.murk/cow/pig` with `walkPhase` and `flash` from `flashTimer`);
     `bursts` entries past their `until` time are dropped. In first view only creatures and bursts are drawn.
     Part 17 caches the player figure and each creature's figure and rebuilds one only when its pose changed
     since the last frame (for the player: `walkPhase`, `sprint`, `swing`, `flash`, `held`; for a creature:
     `walkPhase`, `flashTimer`), so the mesh arrays are not rebuilt while nothing moves; Part 15 still refills
     its reusable buffers each frame.
10. `renderer.drawFrame({ time, camera, chunks, outline: aim ? { x, y, z, progress: holding ? fraction : 0 } : null,
    view, figures, held })` — the stage 1 fields unchanged, the new ones from steps 9 and 6.
11. Ui updates: `ui.setInfo` keeps the stage 1 line format (seed, position, fps); `ui.setHealth(vit.health)`
    (skipped in creative); `ui.setInventory(inv)` whenever the inventory changed this frame (dirty flag);
    hotbar selection unchanged.
12. Sound (survival and creative): footsteps — accumulate horizontal distance while `player.onGround` and
    moving; play `step` every 2.2 blocks (every 1.5 when sprinting); creature vocals — for each creature with
    `vocalTimer <= 0` within 24 blocks: murk plays `growl`, cow `cowLow`, pig `pigGrunt`, each at
    `VX.sound.volumeForDistance(distance, 24)`, then `VX.creatures.resetVocal(creature, rand)`.
13. Saving: the inventory is saved (`VX.inventory.save(inv, seed)`) when the dirty flag is set and at most
    once per second; world edits save exactly as stage 1.

### Input handlers

One line per ui callback Part 17 registers (Part 16 fires them; see the Part 16 section):

- `onHoldStart()` / `onDig()`: the dig press (step 7). `onDig()` and `VX.debug.dig()` route to the same
  handler, so one press is exactly one action.
- `onHoldEnd()`: ends the harvest hold (`holding = false`, progress ring hidden); it does not undo a block
  that already broke.
- `onBag()`: toggles the bag screen with `ui.setBagOpen`; opening one screen closes the other (opening the bag
  closes the workbench screen and vice versa); plays `uiClick`.
- `onViewToggle()`: flips `view` between `'first'` and `'third'`; no sound.
- `onSoundToggle()`: calls `VX.sound.toggle()`; no sound.
- `onSlotClick(from, to)`: calls `VX.inventory.transfer(inv, from, to)` and marks the inventory dirty; the slot
  clicks already play `uiClick` (Part 16).
- `onCraft(recipeId, atWorkbench)`: calls `VX.crafting.craft(inv, recipeId, atWorkbench)`; on true, marks the
  inventory dirty and plays `craft`; on false, nothing.
- The workbench screen closes on its own when the player moves more than 5 blocks from the bench it was opened
  at: Part 17 records the bench block position when the screen opens and checks the distance each frame.

While `vit.dead` is true the dig and place handlers do nothing (the fall screen is up) and the player takes no
input (step 2); creatures keep moving (step 3).

### VX.debug (stage 2 additions; every stage 1 function keeps its name and behaviour)

`getState` gains the fields `health` (int), `view` (`'first' | 'third'`) and `mode`
(`'survival' | 'creative'`); no stage 1 field is dropped or renamed.

- `VX.debug.give(itemId, count)` -> void. Adds `count` units of `item` to the inventory
  (`VX.inventory.add`), in both modes.
- `VX.debug.getInventory()` -> `{ slots: (Slot | null)[36], selected }`. A copy of the inventory slots and
  the current selection.
- `VX.debug.harvest(seconds)` -> bool. Harvests the aimed block as if the dig button had been held for
  `seconds`: false when there is no aim, the block is not harvestable or `seconds` is below the block's time
  with the selected tool; true when it completes — the block is removed, drops go to the inventory, a tool in
  hand wears by one, edits save and meshes invalidate (same path as a real completed hold).
- `VX.debug.craft(recipeId, atWorkbench)` -> bool. `VX.crafting.craft(inv, recipeId, atWorkbench === true)`.
- `VX.debug.setBagOpen(open)` -> void. Opens or closes the bag screen.
- `VX.debug.setWorkbenchOpen(open)` -> void. Opens or closes the workbench screen.
- `VX.debug.setView(view)` -> void. `'first'` or `'third'`; any other value is ignored.
- `VX.debug.spawnCreature(kind, x, y, z)` -> `{ id, kind, x, y, z, health } | null`. Adds a creature of kind
  `'murk' | 'cow' | 'pig'` at the position with full health from `VX.items`; works in both modes (this is
  how murks appear in creative). Null for an unknown kind.
- `VX.debug.listCreatures()` -> `{ id, kind, x, y, z, health }[]`. One entry per creature in the manager.
- `VX.debug.hitCreature()` -> `{ damage, died } | null`. Hits the creature in the crosshair with the selected
  hotbar item (wear, drops and removal happen as in step 7); null when no creature is in the crosshair.
- `VX.debug.getHealth()` -> int. The player's current health.
- `VX.debug.setHealth(n)` -> void. Sets health clamped to 0..`VX.items.MAX_HEALTH`; does not trigger the fall
  flow (that only happens through `hitPlayer`).
- `VX.debug.damagePlayer(amount)` -> void. `VX.vitals.hitPlayer(vit, player, amount, player.x + 1, player.z)`;
  when health reaches 0 the fall flow runs (fell screen, respawn timer).
- `VX.debug.eat()` -> bool. Eats the selected hotbar item when it is food and health is below full
  (`canEat`, `takeOne`, `eat`); false otherwise.

Stage 1 debug functions (`getState`, `setTime`, `stepTime`, `setPosition`, `setLook`, `dig`, `place`,
`resetEdits`) keep their behaviour; `dig` and `place` route through the new handlers above.

`tests/main.test.js` keeps every stage 1 test (the game must boot, stream, dig, place, reset and survive a
broken ui exactly as before) and adds: `give` + `getInventory` round trip; `harvest(seconds)` breaking a
stone block only when the seconds cover its time and putting drops in the inventory; `craft('planks')` from
one wood; `setView` switching the frame view; `spawnCreature` + `listCreatures` + `hitCreature` killing a murk
(10 health: hand 1, wood tool 3, stone tool 5) and a cow dropping 2 beef; `damagePlayer` to 0 triggering the
fall and respawn at the spawn point with full health; `setHealth`/`getHealth`; `eat` at partial health.

## Stage 2 script order

(changed in stage 2: this replaces the stage 1 `## Script order` list; `index.html` already carries this order.)

Scripts load in this order:

1. `src/core.js`
2. `src/blocks.js`
3. `src/items.js`
4. `src/world.js`
5. `src/mesher.js`
6. `src/physics.js`
7. `src/renderer.js`
8. `src/ui.js`
9. `src/inventory.js`
10. `src/crafting.js`
11. `src/harvest.js`
12. `src/icons.js`
13. `src/figures.js`
14. `src/creatures.js`
15. `src/vitals.js`
16. `src/sound.js`
17. `src/main.js`

No file touches `window`, `document`, `location`, `localStorage`, WebGL or Web Audio at load time, so the
order above also loads in Node: Parts 7, 8, 9, 12 and 13 require only what they list under "may call", and
Parts 10, 11 and 14 load without any browser object. `src/main.js` stays last so the DOM is ready.
