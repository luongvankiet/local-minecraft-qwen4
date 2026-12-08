(function () {
  'use strict';
  const VX = globalThis.VX || (globalThis.VX = {});
  const core = VX.core;
  const blocks = VX.blocks;
  const items = VX.items;

  const PITCH_LIMIT = Math.PI / 2 - 0.02;
  const LOOK_SPEED = 0.0025;
  const LOAD_BUDGET = 2;
  const MESH_BUDGET = 2;
  const MESH_BUDGET_MS = 8;
  const REACH = 5;

  const TICK_EVERY = 0.25;
  const STEP_DIST = 2.2;
  const SPRINT_STEP_DIST = 1.5;
  const STEP_RATE_SPRINT = 1.5;
  const WALK_PHASE_PER_METER = 2.5;
  const FIGURE_RANGE = core.VIEW_DISTANCE * core.CHUNK_SIZE + 8;
  const BURST_TIME = 0.6;
  const FELL_RESPAWN = 2.5;
  const HURT_FLASH = 0.4;
  const INV_SAVE_EVERY = 1;
  const BENCH_CLOSE_DIST = 5;
  const MURK_TOUCH_DIST = 1.1;
  const VOCAL_DIST = 24;
  const THIRD_BACK = 4.5;
  const THIRD_UP = 0.4;
  const THIRD_STEP = 0.25;
  const THIRD_MIN = 0.75;

  const creative = location.search.indexOf('creative=1') !== -1;

  function readStored(key) {
    try {
      const ls = globalThis.localStorage;
      return ls === null || ls === undefined ? null : ls.getItem(key);
    } catch (e) {
      return null;
    }
  }

  function writeStored(key, value) {
    try {
      const ls = globalThis.localStorage;
      if (ls !== null && ls !== undefined) ls.setItem(key, value);
    } catch (e) {}
  }

  function chosenSeed() {
    const match = /[?&]seed=([^&]*)/.exec(location.search);
    let seed;
    if (match) {
      seed = core.hashSeed(match[1]);
    } else {
      const stored = readStored('loamlands:seed');
      const n = stored === null ? NaN : Number(stored);
      seed = Number.isInteger(n) && n >= 0 && n < 4294967296 ? n >>> 0 : (Math.random() * 4294967296) >>> 0;
    }
    writeStored('loamlands:seed', String(seed));
    return seed;
  }

  const seed = chosenSeed();
  const world = VX.world.create(seed);
  world.loadEdits();
  const spawn = world.findSpawn();
  const player = VX.physics.createPlayer(spawn.x, spawn.y, spawn.z);

  const canvas = document.getElementById('canvas');
  const renderer = VX.renderer.create(canvas);

  const state = { time: 0.3, seed, fps: 0 };
  const meshCache = new Map();
  const stale = new Set();
  let started = false;
  let last = null;
  let frameCount = 0;
  let gameTime = 0;

  // Creative holds every placeable kind except water, one unit each: slots
  // 0..8 are the hotbar and slot 9 carries the tenth kind for the bag screen.
  const inv = VX.inventory.create();
  if (creative) {
    for (const entry of blocks.table) {
      if (entry.hotbar && entry.id !== blocks.AIR && !entry.liquid) VX.inventory.add(inv, entry.id, 1);
    }
  } else {
    VX.inventory.load(inv, seed);
  }

  const vit = VX.vitals.create();
  const cre = VX.creatures.create();
  const harvestState = VX.harvest.createState();
  let holding = false;
  let holdFraction = 0;
  let tickTimer = 0;
  let view = 'first';
  let walkDist = 0;
  let stepAccum = 0;
  const bursts = [];
  let invUiDirty = false;
  let invSaveDirty = false;
  let invSaveTimer = 0;
  let bagOpen = false;
  let workbenchOpen = false;
  let benchPos = null;
  let fellTimer = -1;
  let hurtFlashTime = 0;

  let playerPose = null;
  let playerMesh = null;
  const creatureMeshes = new Map();
  let heldItemId;
  let heldMesh = null;

  const noInput = { forward: false, back: false, left: false, right: false, jump: false, sprint: false };

  function onLook(dx, dy) {
    player.yaw -= dx * LOOK_SPEED;
    player.pitch = core.clamp(player.pitch - dy * LOOK_SPEED, -PITCH_LIMIT, PITCH_LIMIT);
  }

  function onFlyToggle() {
    if (!creative) return;
    player.flying = !player.flying;
    if (player.flying) player.vy = 0;
  }

  function onStart() {
    started = true;
    VX.sound.init();
  }

  function onSelect() {}

  function selectedItemId() {
    const slot = inv.slots[ui.selected];
    return slot === null ? null : slot.item;
  }

  function hitsPlayer(bx, by, bz) {
    const P = core.PLAYER;
    const half = P.width / 2;
    return bx < player.x + half && bx + 1 > player.x - half &&
      by < player.y + P.height && by + 1 > player.y &&
      bz < player.z + half && bz + 1 > player.z - half;
  }

  // An edit must not make a chunk flash away: the edited chunk is rebuilt at
  // once, outside the frame budget, and every meshed neighbour keeps its old
  // mesh until its rebuild happens in the frame mesh pass.
  function invalidateAround(x, z) {
    const cx = core.chunkIndex(x);
    const cz = core.chunkIndex(z);
    const key = core.chunkKey(cx, cz);
    stale.delete(key);
    if (meshCache.has(key)) {
      meshCache.set(key, { cx, cz, mesh: VX.mesher.buildChunkMesh(world, cx, cz) });
    }
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dz === 0) continue;
        const nx = cx + dx;
        const nz = cz + dz;
        const nkey = core.chunkKey(nx, nz);
        if (world.isLoaded(nx, nz) && meshCache.has(nkey)) stale.add(nkey);
      }
    }
  }

  function faceDistance(aim) {
    const fx = aim.x + 0.5 + aim.nx * 0.5;
    const fy = aim.y + 0.5 + aim.ny * 0.5;
    const fz = aim.z + 0.5 + aim.nz * 0.5;
    const dx = fx - player.x;
    const dy = fy - (player.y + core.PLAYER.eyeHeight);
    const dz = fz - player.z;
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
  }

  // A creature only counts when it is nearer than the aimed block, so a
  // creature behind the block cannot be hit; with no aim the full reach is used.
  function creatureInAim(aim) {
    const maxDist = aim === null ? REACH : faceDistance(aim);
    return VX.vitals.creatureInCrosshair(cre.list, player, maxDist);
  }

  function touchesPlayer(creature) {
    const dx = player.x - creature.x;
    const dz = player.z - creature.z;
    if (Math.sqrt(dx * dx + dz * dz) < MURK_TOUCH_DIST) return true;
    const size = VX.creatures.sizeOf(creature.kind);
    const P = core.PLAYER;
    const half = size.width / 2;
    const phalf = P.width / 2;
    return creature.x - half < player.x + phalf && creature.x + half > player.x - phalf &&
      creature.y < player.y + P.height && creature.y + size.height > player.y &&
      creature.z - half < player.z + phalf && creature.z + half > player.z - phalf;
  }

  function startFall() {
    VX.sound.play('fell');
    ui.showFell();
    fellTimer = FELL_RESPAWN;
  }

  function setBagScreen(open) {
    bagOpen = open;
    if (open) {
      workbenchOpen = false;
      benchPos = null;
      ui.setWorkbenchOpen(false);
    }
    ui.setBagOpen(open);
  }

  function setWorkbenchScreen(open) {
    workbenchOpen = open;
    if (open) {
      bagOpen = false;
      ui.setBagOpen(false);
      const aim = VX.physics.raycast(world, player, REACH);
      benchPos = aim === null ? null : { x: aim.x, y: aim.y, z: aim.z };
    } else {
      benchPos = null;
    }
    ui.setWorkbenchOpen(open);
  }

  function onBag() {
    setBagScreen(!bagOpen);
    VX.sound.play('uiClick');
  }

  function onViewToggle() {
    view = view === 'first' ? 'third' : 'first';
  }

  function onSoundToggle() {
    VX.sound.toggle();
  }

  function onSlotClick(from, to) {
    VX.inventory.transfer(inv, from, to);
    invUiDirty = true;
    invSaveDirty = true;
  }

  function craftNow(recipeId, atWorkbench) {
    if (!VX.crafting.craft(inv, recipeId, atWorkbench)) return false;
    invUiDirty = true;
    invSaveDirty = true;
    VX.sound.play('craft');
    return true;
  }

  function onCraft(recipeId, atWorkbench) {
    craftNow(recipeId, atWorkbench);
  }

  function onHoldEnd() {
    holding = false;
    holdFraction = 0;
    ui.setHarvestProgress(0);
  }

  function wearHeldTool() {
    const slot = ui.selected;
    const sel = inv.slots[slot];
    if (sel === null || sel.wear === null) return;
    if (VX.inventory.wearTool(inv, slot)) {
      invUiDirty = true;
      invSaveDirty = true;
      VX.sound.play('toolBreak');
    }
  }

  function giveDrops(drops) {
    for (const drop of drops) {
      const stored = VX.inventory.add(inv, drop.item, drop.count);
      if (stored > 0) {
        invUiDirty = true;
        invSaveDirty = true;
        ui.showPickup('+' + stored + ' ' + items.get(drop.item).name);
        VX.sound.play('pickup');
      }
    }
  }

  // The shared path of a completed hold and VX.debug.harvest: the block goes,
  // its drops are given, the tool in hand wears and the edit saves.
  function breakAimedBlock(x, y, z, blockId) {
    world.setBlock(x, y, z, blocks.AIR);
    world.saveEdits();
    invalidateAround(x, z);
    VX.sound.play('break');
    giveDrops(VX.harvest.drops(blockId, x, y, z));
    wearHeldTool();
  }

  function hitCreatureNow(creature) {
    const res = VX.vitals.hitCreature(creature, selectedItemId(), player);
    if (res.tool !== null) wearHeldTool();
    VX.sound.play('hit');
    if (res.died) {
      const index = cre.list.indexOf(creature);
      if (index !== -1) cre.list.splice(index, 1);
      giveDrops(res.drops);
      if (creature.kind === 'murk') {
        VX.sound.play('murkDie');
        bursts.push({ mesh: VX.figures.burst(seed), x: creature.x, y: creature.y, z: creature.z,
          until: gameTime + BURST_TIME });
      }
    }
    return res;
  }

  // One dig press is exactly one action: a creature in the crosshair is hit,
  // otherwise the hold starts in survival and the block breaks at once in creative.
  function onDigPress() {
    if (vit.dead) return false;
    const aim = VX.physics.raycast(world, player, REACH);
    const creature = creatureInAim(aim);
    if (creature !== null) {
      hitCreatureNow(creature);
      return true;
    }
    if (creative) {
      if (aim === null) return false;
      if (!world.setBlock(aim.x, aim.y, aim.z, blocks.AIR)) return false;
      world.saveEdits();
      invalidateAround(aim.x, aim.z);
      return true;
    }
    if (aim === null) return false;
    const blockId = world.getBlock(aim.x, aim.y, aim.z);
    if (!VX.harvest.canHarvest(blockId)) return false;
    holding = true;
    holdFraction = 0;
    tickTimer = 0;
    VX.harvest.startAt(harvestState, aim.x, aim.y, aim.z);
    return true;
  }

  function placeAt(aim, slot, consume) {
    const sel = inv.slots[slot];
    if (sel === null) return false;
    const item = items.get(sel.item);
    if (item === null || item.kind !== 'block') return false;
    const tx = aim.x + aim.nx;
    const ty = aim.y + aim.ny;
    const tz = aim.z + aim.nz;
    if (hitsPlayer(tx, ty, tz)) return false;
    if (!world.setBlock(tx, ty, tz, sel.item)) return false;
    world.saveEdits();
    invalidateAround(tx, tz);
    VX.sound.play('place');
    if (consume) {
      VX.inventory.takeOne(inv, slot);
      invUiDirty = true;
      invSaveDirty = true;
    }
    return true;
  }

  function onPlacePress() {
    if (vit.dead) return false;
    const slot = ui.selected;
    const sel = inv.slots[slot];
    // Eating needs no aim: food goes down wherever the player looks. canEat
    // only says the slot holds food, so the full-health guard lives here.
    if (!creative && sel !== null) {
      const item = items.get(sel.item);
      if (item !== null && item.kind === 'food' && VX.vitals.canEat(inv, slot) &&
          vit.health < items.MAX_HEALTH) {
        VX.inventory.takeOne(inv, slot);
        VX.vitals.eat(vit);
        invUiDirty = true;
        invSaveDirty = true;
        VX.sound.play('eat');
        return true;
      }
    }
    const aim = VX.physics.raycast(world, player, REACH);
    if (aim === null) return false;
    if (creative) return placeAt(aim, ui.selected, false);
    if (world.getBlock(aim.x, aim.y, aim.z) === blocks.WORKBENCH) {
      setWorkbenchScreen(true);
      return true;
    }
    if (sel !== null) {
      const item = items.get(sel.item);
      if (item !== null && item.kind === 'block') return placeAt(aim, slot, true);
    }
    return false;
  }

  function onReset() {
    world.resetEdits();
    if (!creative) {
      VX.inventory.clear(seed);
      for (let i = 0; i < inv.slots.length; i++) inv.slots[i] = null;
      invUiDirty = true;
      invSaveDirty = false;
    }
    meshCache.clear();
    stale.clear();
  }

  // The game must keep running when the DOM is not as expected: a broken ui
  // falls back to this shell so VX.debug stays usable.
  function createUi() {
    try {
      return VX.ui.create({
        canvas,
        hotbar: blocks.HOTBAR,
        onStart,
        onDig: onDigPress,
        onPlace: onPlacePress,
        onLook,
        onSelect,
        onFlyToggle,
        onReset,
        onHoldStart: onDigPress,
        onHoldEnd,
        onBag,
        onViewToggle,
        onSoundToggle,
        onSlotClick,
        onCraft
      });
    } catch (err) {
      return {
        input: { forward: false, back: false, left: false, right: false, jump: false, sprint: false },
        selected: 0,
        setInfo() {},
        setSelected(i) {
          this.selected = core.clamp(i, 0, blocks.HOTBAR.length - 1);
        },
        setPlaying() {},
        setBagOpen() {},
        setWorkbenchOpen() {},
        setInventory() {},
        setHealth() {},
        setHarvestProgress() {},
        setHurtFlash() {},
        showPickup() {},
        showFell() {}
      };
    }
  }

  const ui = createUi();
  ui.setInventory(inv);

  function handleResize() {
    canvas.width = canvas.clientWidth;
    canvas.height = canvas.clientHeight;
    renderer.resize(canvas.width, canvas.height);
  }

  function candidates(pcx, pcz) {
    const out = [];
    for (let dz = -core.VIEW_DISTANCE; dz <= core.VIEW_DISTANCE; dz++) {
      for (let dx = -core.VIEW_DISTANCE; dx <= core.VIEW_DISTANCE; dx++) {
        out.push({
          cx: pcx + dx,
          cz: pcz + dz,
          key: core.chunkKey(pcx + dx, pcz + dz),
          d: Math.max(Math.abs(dx), Math.abs(dz))
        });
      }
    }
    out.sort((a, b) => a.d - b.d || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    return out;
  }

  // Mesh one chunk and return the frame budget left: a mesh that alone takes
  // over MESH_BUDGET_MS eats the whole budget so the frame stays smooth.
  function meshChunk(cx, cz, budget) {
    const t0 = performance.now();
    const mesh = VX.mesher.buildChunkMesh(world, cx, cz);
    meshCache.set(core.chunkKey(cx, cz), { cx, cz, mesh });
    return performance.now() - t0 > MESH_BUDGET_MS ? 0 : budget - 1;
  }

  function streamChunks() {
    const pcx = core.chunkIndex(player.x);
    const pcz = core.chunkIndex(player.z);
    const list = candidates(pcx, pcz);

    let loadBudget = LOAD_BUDGET;
    for (const c of list) {
      if (loadBudget === 0) break;
      if (!world.isLoaded(c.cx, c.cz)) {
        world.ensureChunk(c.cx, c.cz);
        loadBudget--;
      }
    }

    for (const [key] of world.chunks) {
      const parts = key.split(',');
      const cx = Number(parts[0]);
      const cz = Number(parts[1]);
      if (Math.max(Math.abs(cx - pcx), Math.abs(cz - pcz)) > core.VIEW_DISTANCE + 1) {
        world.unloadChunk(cx, cz);
        meshCache.delete(key);
        stale.delete(key);
      }
    }

    let meshBudget = MESH_BUDGET;
    if (stale.size > 0) {
      const pending = [];
      for (const key of stale) {
        const parts = key.split(',');
        const cx = Number(parts[0]);
        const cz = Number(parts[1]);
        pending.push({ key, cx, cz, d: Math.max(Math.abs(cx - pcx), Math.abs(cz - pcz)) });
      }
      pending.sort((a, b) => a.d - b.d || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
      for (const p of pending) {
        if (meshBudget === 0) break;
        meshBudget = meshChunk(p.cx, p.cz, meshBudget);
        stale.delete(p.key);
      }
    }

    for (const c of list) {
      if (meshBudget === 0) break;
      if (!meshCache.has(c.key)) meshBudget = meshChunk(c.cx, c.cz, meshBudget);
    }
  }

  function isSprinting() {
    return started && !vit.dead && ui.input.sprint &&
      (ui.input.forward || ui.input.back || ui.input.left || ui.input.right);
  }

  function playerFigure() {
    const pose = {
      walkPhase: walkDist * WALK_PHASE_PER_METER,
      sprint: isSprinting(),
      swing: holding ? holdFraction : 0,
      flash: hurtFlashTime > 0,
      held: selectedItemId()
    };
    if (playerPose === null || playerPose.walkPhase !== pose.walkPhase ||
        playerPose.sprint !== pose.sprint || playerPose.swing !== pose.swing ||
        playerPose.flash !== pose.flash || playerPose.held !== pose.held) {
      playerPose = pose;
      playerMesh = VX.figures.player(pose);
    }
    return playerMesh;
  }

  function creatureFigure(creature) {
    let entry = creatureMeshes.get(creature.id);
    const flash = creature.flashTimer > 0;
    if (entry === undefined || entry.walkPhase !== creature.walkPhase || entry.flash !== flash) {
      const pose = { walkPhase: creature.walkPhase, flash };
      const mesh = creature.kind === 'murk' ? VX.figures.murk(pose)
        : creature.kind === 'cow' ? VX.figures.cow(pose)
        : VX.figures.pig(pose);
      entry = { walkPhase: creature.walkPhase, flash, mesh };
      creatureMeshes.set(creature.id, entry);
    }
    return entry.mesh;
  }

  function heldFigure() {
    const itemId = selectedItemId();
    if (heldItemId !== itemId) {
      heldItemId = itemId;
      heldMesh = itemId === null ? null : VX.figures.held(itemId);
    }
    return heldMesh;
  }

  function cameraFor() {
    const ex = player.x;
    const ey = player.y + core.PLAYER.eyeHeight;
    const ez = player.z;
    if (view === 'first') return { x: ex, y: ey, z: ez, yaw: player.yaw, pitch: player.pitch };

    const cp = Math.cos(player.pitch);
    const dx = -Math.sin(player.yaw) * cp;
    const dy = Math.sin(player.pitch);
    const dz = -Math.cos(player.yaw) * cp;

    // March back from the head and stop at the last free step; the camera
    // never comes closer than 0.75 blocks behind the head.
    let free = THIRD_BACK;
    for (let s = THIRD_STEP; s <= THIRD_BACK; s += THIRD_STEP) {
      const px = ex - dx * s;
      const py = ey - dy * s;
      const pz = ez - dz * s;
      if (blocks.isSolid(world.getBlock(Math.floor(px), Math.floor(py), Math.floor(pz)))) {
        free = s - THIRD_STEP;
        break;
      }
    }
    const dist = Math.max(THIRD_MIN, free);
    return {
      x: ex - dx * dist,
      y: ey - dy * dist + THIRD_UP,
      z: ez - dz * dist,
      yaw: player.yaw,
      pitch: player.pitch
    };
  }

  function frame(now) {
    requestAnimationFrame(frame);
    if (last === null) last = now;
    const dt = core.clamp((now - last) / 1000, 0, 0.1);
    last = now;
    if (dt > 0) {
      const instant = 1 / dt;
      state.fps = state.fps > 0 ? state.fps + (instant - state.fps) * 0.1 : instant;
    }
    state.time = (state.time + dt / core.DAY_LENGTH) % 1;
    gameTime += dt;
    frameCount++;
    hurtFlashTime = Math.max(0, hurtFlashTime - dt);

    streamChunks();

    const beforeX = player.x;
    const beforeZ = player.z;
    VX.physics.step(player, world, dt, started && !vit.dead ? ui.input : noInput);

    const moved = Math.sqrt((player.x - beforeX) * (player.x - beforeX) +
      (player.z - beforeZ) * (player.z - beforeZ));

    if (started) {
      const rand = VX.core.mulberry32((seed + frameCount) >>> 0);
      if (!creative) VX.creatures.trySpawn(cre, world, player, state.time, rand, dt);
      VX.creatures.step(cre, world, player, dt, state.time, rand);

      if (!vit.dead) {
        for (const creature of cre.list) {
          if (creature.kind !== 'murk' || creature.hitTimer > 0) continue;
          if (!touchesPlayer(creature)) continue;
          const fell = VX.vitals.hitPlayer(vit, player, items.MURK_DAMAGE, creature.x, creature.z);
          creature.hitTimer = items.MURK_HIT_PAUSE;
          VX.sound.play('hurt');
          ui.setHurtFlash();
          hurtFlashTime = HURT_FLASH;
          if (fell) startFall();
        }
      }

      for (const creature of cre.list) {
        if (creature.vocalTimer > 0) continue;
        const dx = creature.x - player.x;
        const dy = creature.y - player.y;
        const dz = creature.z - player.z;
        const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (dist > VOCAL_DIST) continue;
        const name = creature.kind === 'murk' ? 'growl' : creature.kind === 'cow' ? 'cowLow' : 'pigGrunt';
        VX.sound.play(name, { volume: VX.sound.volumeForDistance(dist, VOCAL_DIST) });
        VX.creatures.resetVocal(creature, rand);
      }
    }

    if (vit.dead && fellTimer >= 0) {
      fellTimer -= dt;
      if (fellTimer <= 0) {
        fellTimer = -1;
        player.x = spawn.x;
        player.y = spawn.y;
        player.z = spawn.z;
        player.vx = 0;
        player.vy = 0;
        player.vz = 0;
        VX.vitals.respawn(vit);
      }
    }

    VX.vitals.update(vit, dt);

    const aim = VX.physics.raycast(world, player, REACH);
    const creature = creatureInAim(aim);

    if (!creative && holding) {
      if (creature !== null || aim === null) {
        holding = false;
        holdFraction = 0;
        ui.setHarvestProgress(0);
      } else {
        const blockId = world.getBlock(aim.x, aim.y, aim.z);
        if (aim.x !== harvestState.x || aim.y !== harvestState.y || aim.z !== harvestState.z) {
          VX.harvest.startAt(harvestState, aim.x, aim.y, aim.z);
        }
        const res = VX.harvest.advance(harvestState, dt, blockId, selectedItemId());
        holdFraction = res.fraction;
        ui.setHarvestProgress(res.fraction);
        tickTimer += dt;
        if (tickTimer >= TICK_EVERY) {
          tickTimer = 0;
          VX.sound.play('tick');
        }
        if (res.done) {
          breakAimedBlock(aim.x, aim.y, aim.z, blockId);
          // The hold does not stop: the broken block is air, so the next aim
          // is another block and the aim check above starts the hold over.
          holdFraction = 0;
          ui.setHarvestProgress(0);
        }
      }
    }

    if (workbenchOpen && benchPos !== null) {
      const dx = player.x - benchPos.x - 0.5;
      const dy = player.y - benchPos.y - 0.5;
      const dz = player.z - benchPos.z - 0.5;
      if (Math.sqrt(dx * dx + dy * dy + dz * dz) > BENCH_CLOSE_DIST) {
        setWorkbenchScreen(false);
      }
    }

    for (let i = bursts.length - 1; i >= 0; i--) {
      if (bursts[i].until <= gameTime) bursts.splice(i, 1);
    }

    const cam = cameraFor();
    const figures = [];
    if (view === 'third') {
      figures.push({ mesh: playerFigure(), x: player.x, y: player.y, z: player.z, yaw: player.yaw });
    }
    if (creatureMeshes.size > 0) {
      const alive = new Set();
      for (const c of cre.list) alive.add(c.id);
      for (const id of creatureMeshes.keys()) {
        if (!alive.has(id)) creatureMeshes.delete(id);
      }
    }
    for (const c of cre.list) {
      const dx = c.x - cam.x;
      const dy = c.y - cam.y;
      const dz = c.z - cam.z;
      if (dx * dx + dy * dy + dz * dz > FIGURE_RANGE * FIGURE_RANGE) continue;
      figures.push({ mesh: creatureFigure(c), x: c.x, y: c.y, z: c.z, yaw: c.yaw });
    }
    for (const burst of bursts) {
      figures.push({ mesh: burst.mesh, x: burst.x, y: burst.y, z: burst.z, yaw: 0 });
    }

    let held = null;
    if (view === 'first') {
      const mesh = heldFigure();
      if (mesh !== null && mesh.indices.length > 0) {
        held = { mesh, swing: holding ? holdFraction : 0 };
      }
    }

    renderer.drawFrame({
      time: state.time,
      camera: cam,
      chunks: Array.from(meshCache.values()),
      outline: aim !== null ? { x: aim.x, y: aim.y, z: aim.z, progress: holding ? holdFraction : 0 } : null,
      view,
      figures,
      held
    });

    ui.setInfo('seed ' + seed + '  x ' + player.x.toFixed(1) + '  y ' + player.y.toFixed(1) +
      '  z ' + player.z.toFixed(1) + '  ' + Math.round(state.fps) + ' fps');
    if (!creative) ui.setHealth(vit.health);
    if (invUiDirty) {
      ui.setInventory(inv);
      invUiDirty = false;
    }

    if (started && !vit.dead && player.onGround && moved > 0) {
      walkDist += moved;
      stepAccum += moved;
      const sprinting = ui.input.sprint;
      if (stepAccum >= (sprinting ? SPRINT_STEP_DIST : STEP_DIST)) {
        stepAccum = 0;
        VX.sound.play('step', { rate: sprinting ? STEP_RATE_SPRINT : 1 });
      }
    }

    invSaveTimer += dt;
    if (!creative && invSaveDirty && invSaveTimer >= INV_SAVE_EVERY) {
      VX.inventory.save(inv, seed);
      invSaveDirty = false;
      invSaveTimer = 0;
    }
  }

  window.addEventListener('resize', handleResize);
  handleResize();
  requestAnimationFrame(frame);

  VX.debug = {
    getState() {
      return {
        seed,
        time: state.time,
        fps: state.fps,
        chunksLoaded: world.chunks.size,
        selected: ui.selected,
        health: vit.health,
        view,
        mode: creative ? 'creative' : 'survival',
        player: {
          x: player.x,
          y: player.y,
          z: player.z,
          yaw: player.yaw,
          pitch: player.pitch,
          onGround: player.onGround,
          inWater: player.inWater,
          flying: player.flying
        }
      };
    },

    setTime(t) {
      state.time = ((t % 1) + 1) % 1;
    },

    stepTime(seconds) {
      state.time = ((state.time + seconds) % 1 + 1) % 1;
    },

    setPosition(x, y, z) {
      player.x = x;
      player.y = y;
      player.z = z;
      player.vx = 0;
      player.vy = 0;
      player.vz = 0;
    },

    setLook(yaw, pitch) {
      player.yaw = yaw;
      player.pitch = pitch;
    },

    dig() {
      return onDigPress();
    },

    place() {
      return onPlacePress();
    },

    resetEdits() {
      onReset();
    },

    give(itemId, count) {
      const stored = VX.inventory.add(inv, itemId, count);
      if (stored > 0) {
        invUiDirty = true;
        invSaveDirty = true;
      }
    },

    getInventory() {
      return {
        slots: inv.slots.map((slot) => (slot === null ? null : { item: slot.item, count: slot.count, wear: slot.wear })),
        selected: ui.selected
      };
    },

    harvest(seconds) {
      if (vit.dead) return false;
      const aim = VX.physics.raycast(world, player, REACH);
      if (aim === null) return false;
      const blockId = world.getBlock(aim.x, aim.y, aim.z);
      if (!VX.harvest.canHarvest(blockId)) return false;
      const time = VX.harvest.timeFor(blockId, selectedItemId());
      if (!(seconds >= time)) return false;
      breakAimedBlock(aim.x, aim.y, aim.z, blockId);
      return true;
    },

    craft(recipeId, atWorkbench) {
      return craftNow(recipeId, atWorkbench === true);
    },

    setBagOpen(open) {
      setBagScreen(!!open);
    },

    setWorkbenchOpen(open) {
      setWorkbenchScreen(!!open);
    },

    setView(next) {
      if (next === 'first' || next === 'third') view = next;
    },

    spawnCreature(kind, x, y, z) {
      let health;
      if (kind === 'murk') health = items.MURK_HEALTH;
      else if (kind === 'cow') health = items.COW_HEALTH;
      else if (kind === 'pig') health = items.PIG_HEALTH;
      else return null;
      const rand = VX.core.mulberry32((seed + cre.nextId) >>> 0);
      const creature = {
        id: cre.nextId++,
        kind,
        x, y, z,
        yaw: rand() * 2 * Math.PI,
        health,
        state: 'wander',
        stateTimer: 0,
        dirTimer: 2 + rand() * 3,
        walkPhase: 0,
        hitTimer: 0,
        flashTimer: 0,
        vocalTimer: 2 + rand() * 6
      };
      cre.list.push(creature);
      return { id: creature.id, kind, x, y, z, health };
    },

    listCreatures() {
      return cre.list.map((c) => ({ id: c.id, kind: c.kind, x: c.x, y: c.y, z: c.z, health: c.health }));
    },

    hitCreature() {
      if (vit.dead) return null;
      const aim = VX.physics.raycast(world, player, REACH);
      const creature = creatureInAim(aim);
      if (creature === null) return null;
      const res = hitCreatureNow(creature);
      return { damage: res.damage, died: res.died };
    },

    getHealth() {
      return vit.health;
    },

    setHealth(n) {
      vit.health = core.clamp(n, 0, items.MAX_HEALTH);
    },

    damagePlayer(amount) {
      const fell = VX.vitals.hitPlayer(vit, player, amount, player.x + 1, player.z);
      if (fell) startFall();
    },

    eat() {
      if (vit.dead) return false;
      const slot = ui.selected;
      if (!VX.vitals.canEat(inv, slot)) return false;
      if (vit.health >= items.MAX_HEALTH) return false;
      VX.inventory.takeOne(inv, slot);
      VX.vitals.eat(vit);
      invUiDirty = true;
      invSaveDirty = true;
      VX.sound.play('eat');
      return true;
    }
  };
})();