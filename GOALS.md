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

# Stage 2: survival and crafting

The first build is a free-building sandbox. Stage 2 turns it into a small survival game: you start with empty
hands, harvest wood from trees by hand, craft a workbench, and craft tools that harvest faster. The free-building
game stays available as creative mode (`?creative=1`). Everything stays original: own item names, own recipe
amounts, own interface look (recipe cards in a list, not a copy of any other game's crafting grid).

## What the player gets
- Harvesting takes time. Hold the dig button on a block; it shows growing damage and a progress ring at the
  crosshair; when the time is up the block breaks and its drop goes straight into the inventory, with a short
  "+1 wood" note. Letting go, or aiming at another block, starts over. Water cannot be harvested.
- Time by bare hand, in seconds: leaves 0.4, snow 0.6, sand 0.9, grass and dirt 1.0, gravel 1.2, planks 2.4,
  workbench 2.4, wood 3.0, stone 7.0.
- Drops: a block drops itself, except grass drops dirt, and leaves drop nothing but one stick for about one block
  in five (decided by the block's position, so it is repeatable).
- Inventory: 36 slots, the first 9 are the hotbar. Stacks hold up to 99; tools do not stack. Placing a block uses
  one from the selected hotbar slot. You start with nothing. Press E to open the bag: click a slot, then another, to
  move or merge stacks. The inventory is saved per seed with the world edits, and the reset key clears it too.
- New blocks: planks and workbench. New items: stick; axe, pick and shovel in wood and in stone.
- Crafting by hand (in the bag screen, anywhere): 1 wood -> 3 planks; 1 planks -> 2 sticks; 5 planks -> 1 workbench.
- Crafting at a workbench (use a placed workbench with the place button): axe = 3 head material + 1 stick;
  pick = 3 head material + 2 sticks; shovel = 1 head material + 1 stick. Head material is planks for wood tools and
  stone for stone tools.
- Tools: an axe speeds up wood, planks, workbench and leaves; a shovel grass, dirt, sand, gravel and snow; a pick
  stone. Wood tools are 3 times faster than the hand on their blocks, stone tools 6 times. Every block harvested
  with a tool in hand wears it by one; a wood tool lasts 60 blocks, a stone tool 180, then it breaks and disappears.
  The hotbar shows each tool's remaining wear as a small bar.
- Recipe cards show the result, what it needs and how many you have; a card you cannot afford is dimmed.
- Every item has its own small icon drawn by code (blocks as little cubes in their colours, tools and sticks as
  simple pixel shapes): no image files.
- Creative mode (`?creative=1`): as the first build: every block kind in the hotbar without limit, digging is
  instant, flying allowed. In survival flying is off.
- Light and sky (found in the first build in a real browser): night and dusk were nearly black and block sides were
  shaded twice. Night must be clearly playable in cool dim light, dawn and dusk warm, sides no darker than about two
  thirds of their mesh colour in daylight; the sky gets a horizon-to-zenith gradient, a sun, a moon and a few stars;
  fog starts at 48 blocks.

## How stage 2 is built
1. One worker extends `CONTRACT.md`, the shared base (new blocks, the item table) and the page shell.
2. Six workers build six parts at the same time, each in its own files: inventory, crafting, harvesting, item
   icons, the renderer changes, the interface changes.
3. One worker joins them into the game.
