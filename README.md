# Loamlands

A small Minecraft-like voxel survival game that runs from one HTML file, with every line of game code written by
a local model: **Qwen4 35B (IQ3_S quant, 16.6 GB) running in the Splash app on an M5 Max MacBook Pro with 64 GB**,
set to a 1M-token context and eight requests at once.

Play it: https://minecraft-clone.luongvankiet-97.workers.dev

No dependencies: hand-written WebGL2, no libraries, no image, font or sound files. Blocks, icons, creatures and
sound effects are all made in code.

Loamlands is its own game (own name, look, recipes and creatures). It is not affiliated with Minecraft, Mojang or
Microsoft.

## What is in it

- A generated world that goes on as you walk (hills, mountains, lakes, sea, trees), the same for the same seed.
- Survival: you start with empty hands. Harvest wood from trees by holding the dig button, craft planks, sticks
  and a workbench, then craft an axe, pick and shovel in wood and in stone. The right tool harvests faster and
  wears out.
- A 36-slot bag with a nine-slot hotbar, saved with the world.
- First view and third view.
- Day and night. At night murks come for you; you have 20 health, and you can fight back.
- Cows and pigs to hunt for beef and pork, which give health back.
- Sound effects made with Web Audio.
- The free-building sandbox is still there as creative mode.

## Play

- Open `dist/loamlands.html` after `node tools/build.js`, or open `index.html` directly.
- `?seed=anything` picks a world, `?creative=1` is free building, `?nolock=1` plays by dragging the mouse instead
  of locking the pointer.
- W/A/S/D move, Space jump or swim up, Shift sprint, 1-9 or wheel select a slot.
- Hold left click to harvest; left click hits a creature in the crosshair.
- Right click places the selected block, eats the selected food, or opens a workbench you aim at.
- E opens the bag (hand recipes are there), V switches view, M switches sound, F flies in creative mode,
  Backspace resets the world and the bag.

Recipes: 1 wood → 3 planks; 1 planks → 2 sticks; 5 planks → 1 workbench. At the workbench: axe = 3 planks or
stone + 1 stick, pick = 3 + 2 sticks, shovel = 1 + 1 stick.

## How it was built

Several Qwen4 workers ran at the same time on one laptop, each in its own clone of this repository and its own
agent session (OpenCode). They never saw each other's work, only the contract.

Stage 1, the sandbox (55 minutes from goals to playable):

1. One worker wrote `CONTRACT.md` (the module contract), the shared base and the page shell from `GOALS.md`.
2. Five workers built five parts at once: world and terrain, chunk mesher, physics and ray picking, WebGL2
   renderer, input and heads-up display.
3. One worker joined the parts in `src/main.js` and wrote the build tool.

Stage 2, survival (2 hours 48 minutes to the first joined game, 3 hours 44 minutes with every fix):

1. One worker extended the contract, the base (new blocks, the item table) and the page shell.
2. Ten workers built ten parts, eight at a time: inventory, crafting, harvesting, item icons, figures, creatures,
   health and fighting, sound, renderer changes, interface changes.
3. One worker joined them.

Each `feat:` commit in the history is one worker's part; each `fix:` commit is that worker's answer to a review
finding. A cloud model (Claude) acted as lead only: it wrote `GOALS.md`, the short task briefs, the acceptance
checks and this README, reviewed every diff, played the game in a browser, and sent findings back in words. It
wrote none of the game code, the tests or the contract.

## Numbers

Measured on the laptop during the build.

| | Stage 1 | Stage 2 |
|---|---|---|
| Workers at once | 5 | 8 |
| Parts built in the wave | 5 | 10 |
| Wave wall time | 29 min | 70 min |
| Combined speed with every slot busy | 245 tokens/s (5 in flight) | 289 tokens/s (8 in flight) |
| One worker alone | 101–105 tokens/s | 108 tokens/s |
| Largest context one session used | 118,184 tokens | 723,409 tokens |
| Tests | 74 | 258 |

Both stages together: 5,590 lines of JS and CSS, 5,675 lines of tests, one 173 KB HTML file.
Stage 2 took 633 model requests and 1.96 million generated tokens, 86% of them thinking.

It was not clean. The joined game ran on its first build both times, but playing it found real bugs that had
passed the workers' own tests: creatures spawning on treetops, a WebGL buffer mix-up that left every creature
invisible, food that could only be eaten while aiming at a block, a player who could not climb out of water. Each
went back to the worker that owned the file and was fixed in one round. Several rounds were lost to a failure
where the model thinks for 20–30 thousand tokens and then answers nothing, and two long rounds were lost to
mistakes in the lead's own test probes.

## Develop

```bash
node --test tests/
node tools/build.js
```
