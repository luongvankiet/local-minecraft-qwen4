# Loamlands: goals

Loamlands is an original first-person voxel sandbox that runs in a browser from one HTML file. You walk over
generated terrain, dig blocks out and build with them. It is its own game: its own name, block set, colours and
interface. Do not copy the name, art, textures, creatures, sounds or interface look of any existing game.

## What the player gets
- A generated world that goes on as you walk: rolling hills, a few mountains with pale caps, lakes and a sea with
  sandy shores, scattered trees. The same seed always gives the same world. The seed comes from `?seed=` or is random.
- First-person movement: walk, sprint, jump, gravity, solid collision with blocks, slower movement in water, and a
  fly mode toggle.
- Aim at a block and see it outlined. Dig it out, or place the selected block against the face you aim at.
  A block is never placed inside the player.
- A hotbar of nine block kinds, chosen with the number keys or the wheel. Each kind has its own look.
- A day and night cycle: sky colour, sun direction, fog and light level change over a few minutes.
- A small heads-up display: crosshair, hotbar, and a line with frames per second, position and seed.
- A start screen that lists the controls. Clicking it starts play.
- Your changes to the world survive a page reload (localStorage, per seed). A key resets them.

## Technical rules
- No dependencies and no network: no libraries, no CDN, no image, font or sound files. Everything is drawn by code.
- WebGL2 written by hand. Blocks are coloured per vertex (procedural colour with a little variation per block and
  per face, and darker corners where blocks meet); no texture images.
- Classic scripts only (no ES modules, no bundler), so the page works when opened from disk (`file://`).
  Every file hangs its exports on one global object, `VX`, and must also load in Node (`require`) without touching
  `window` or `document` at load time, so pure logic can be tested with `node --test`.
- The world is stored in chunks that load and unload around the player; only faces that can be seen are meshed;
  meshing work per frame is bounded so movement stays smooth. Target: 60 frames per second on a laptop with a view
  distance of 6 chunks.
- Tests: `node --test tests/` covers the pure logic (terrain, chunk storage, meshing, collision, ray picking).
- `node tools/build.js` writes `dist/loamlands.html`, a single self-contained file with every script and style inlined.
- For automated checking the page exposes `VX.debug` (read the game state, move and turn the player, dig and place
  at the aimed block, step time) and it must be playable without pointer lock: when pointer lock is unavailable or
  `?nolock=1` is given, dragging the mouse turns the view.

## How it is built
1. One worker writes `CONTRACT.md` (the module contract), the shared base code and the page shell.
2. Five workers build the five parts at the same time, each in its own files, against the contract only.
3. One worker joins the parts into the running game and writes the build tool.
