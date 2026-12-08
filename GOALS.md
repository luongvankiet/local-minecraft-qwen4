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
- New blocks: planks and workbench. New items: stick; axe, pick and shovel in wood and in stone; beef and pork.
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

## First and third view (added by the owner while stage 2 was being designed)
- V switches between first view (through the player's eyes, as now) and third view (the camera behind and a little
  above the player, about 4.5 blocks back, looking where the player looks). In third view the camera never goes
  inside terrain: when a block is in the way it moves closer to the player.
- In third view you see the player: an original simple figure built from a few boxes (head, body, two arms, two
  legs) in its own colours, facing where the player faces. Legs and arms swing while walking, faster when
  sprinting; the arm swings while harvesting; the figure holds the selected tool or block in its hand.
- In first view the selected tool or block shows at the lower right of the screen and swings while harvesting.
- Aiming, harvesting and placing work the same in both views: the aimed block is the one the player looks at, and
  the crosshair marks it.
- The figure and the held item are drawn by code like everything else: no image or model files, and no imitation
  of another game's character.

## Night creatures (added by the owner while stage 2 was being designed)
- At night, creatures called murks appear on land in the dark, some way from the player (never in view right next
  to the player, never in water, never in creative mode unless asked for through `VX.debug`). There are at most
  six at a time. A murk is an original creature: a squat dark boxy body on short legs with two glowing eyes, drawn by
  code, not an imitation of another game's monsters.
- A murk wanders until the player is within about 16 blocks, then comes for the player: it walks around trees,
  hops up one-block steps, and cannot pass through blocks, so walls and a roof keep it out. On touching the player
  it hits (with a pause between hits) and knocks the player back a little.
- The player has health (20 points), shown as a bar above the hotbar; being hit flashes the screen edge red. Health
  comes back slowly when no murk has hit for a while. At zero the player falls: a short "You fell" screen, then
  back at the spawn point with full health; the inventory is kept.
- The player can fight back: the dig button on a murk hits it (a murk in the crosshair within reach is hit instead
  of harvesting the block behind it). Bare hand does 1 damage, any wood tool 3, any stone tool 5, and a hit with a
  tool wears it by one. A murk has 10 health, is knocked back and flashes when hit, and bursts into a few dark
  cubes when it dies. It drops nothing.
- At dawn the murks left fade away. Day is safe.
- In third view the player sees all of this from behind; murks are drawn in both views.

## Animals and food (added by the owner while stage 2 was being designed)
- Cows and pigs live on grassland, by day and by night, in small groups, at most eight animals near the player.
  They appear out of sight, some way from the player, never in water. They wander and stop to graze; when hit they
  run from the player for a few seconds. They are simple boxy figures in the game's own style, drawn by code.
- The player hunts them with the dig button, like fighting a murk (same damage by hand and by tool, same tool wear,
  knocked back and flashing when hit). A cow has 8 health and drops 2 beef; a pig has 5 health and drops 1 pork.
  The drop goes straight into the inventory with the pickup note.
- Food: with beef or pork in the selected hotbar slot and health below full, the place button eats one and gives
  back 6 health (not above 20). Food stacks like other items and has its own icon. Murks do not attack animals.

## Sound (added by the owner while stage 2 was being designed)
- Sound effects made in code with Web Audio: no sound files. Sound starts with the first click (browsers need a
  click first) and M switches it off and on.
- Effects: footsteps while walking (quicker when sprinting, none in the air), a tick while harvesting, a block
  breaking, a block placed, an item picked up, crafting, a tool breaking, a hit landing, the player hurt, the player
  falling, eating, a murk growling when one is near and when it dies, a cow lowing and a pig grunting now and then
  (quieter with distance), a soft click in the bag and recipe screens. Each effect is short and distinct; none is
  harsh or loud.

## How stage 2 is built
1. One worker extends `CONTRACT.md`, the shared base (new blocks, the item table) and the page shell.
2. Ten workers build ten parts, each in its own files, as many at the same time as the engine takes (eight):
   inventory, crafting, harvesting, item icons, figures (player, murk, cow, pig, held item), creatures (murks and
   animals), health and fighting, sound, the renderer changes, the interface changes.
3. One worker joins them into the game.
