# Loamlands

A small Minecraft-like voxel sandbox that runs from one HTML file, written entirely by a local model:
**Qwen4 35B (IQ3_S quant, 1M-token context) running in the Splash app on an M5 Max MacBook Pro with 64 GB.**
No cloud model wrote any of the code, and there are no dependencies: hand-written WebGL2, no libraries, no image,
font or sound files.

Loamlands is its own game (own name, look and code). It is not affiliated with Minecraft, Mojang or Microsoft.

## Play

- Open `dist/loamlands.html` after `node tools/build.js`, or open `index.html` directly.
- `?seed=anything` picks a world, `?nolock=1` plays by dragging the mouse instead of locking the pointer.
- W/A/S/D move, Space jump, Shift sprint, F fly, 1-9 or wheel select a block, left click dig, right click place,
  Backspace resets your edits.

## How it was built

Several Qwen4 workers ran at the same time on one laptop, each in its own clone of this repository:

1. One worker wrote `CONTRACT.md` (the module contract), the shared base and the page shell from `GOALS.md`.
2. Five workers built five parts at once, each seeing only the contract: world and terrain, chunk mesher, physics
   and ray picking, WebGL2 renderer, input and heads-up display.
3. One worker joined the parts in `src/main.js` and wrote the build tool.

The joined game ran on its first build. Each `feat:` commit in the history is one worker's part; `fix:` commits are
that worker's answer to a review finding. A cloud model (Claude) acted as lead only: it wrote `GOALS.md` and the
short task briefs, reviewed every diff, and sent review findings back. It wrote none of the game.

## Develop

```bash
node --test tests/
node tools/build.js
```
