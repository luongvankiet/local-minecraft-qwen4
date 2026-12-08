(function () {
  'use strict';
  const VX = globalThis.VX || (globalThis.VX = {});
  const core = VX.core;
  const blocks = VX.blocks;

  const PITCH_LIMIT = Math.PI / 2 - 0.02;
  const LOOK_SPEED = 0.0025;
  const LOAD_BUDGET = 2;
  const MESH_BUDGET = 2;
  const MESH_BUDGET_MS = 8;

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

  const noInput = { forward: false, back: false, left: false, right: false, jump: false, sprint: false };

  function onLook(dx, dy) {
    player.yaw -= dx * LOOK_SPEED;
    player.pitch = core.clamp(player.pitch - dy * LOOK_SPEED, -PITCH_LIMIT, PITCH_LIMIT);
  }

  function onFlyToggle() {
    player.flying = !player.flying;
    if (player.flying) player.vy = 0;
  }

  function onStart() {
    started = true;
  }

  function onSelect() {}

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

  function onDig() {
    const aim = VX.physics.raycast(world, player, 5);
    if (!aim) return false;
    if (!world.setBlock(aim.x, aim.y, aim.z, blocks.AIR)) return false;
    world.saveEdits();
    invalidateAround(aim.x, aim.z);
    return true;
  }

  function onPlace() {
    const aim = VX.physics.raycast(world, player, 5);
    if (!aim) return false;
    const tx = aim.x + aim.nx;
    const ty = aim.y + aim.ny;
    const tz = aim.z + aim.nz;
    if (hitsPlayer(tx, ty, tz)) return false;
    if (!world.setBlock(tx, ty, tz, blocks.HOTBAR[ui.selected])) return false;
    world.saveEdits();
    invalidateAround(tx, tz);
    return true;
  }

  function onReset() {
    world.resetEdits();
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
        onDig,
        onPlace,
        onLook,
        onSelect,
        onFlyToggle,
        onReset
      });
    } catch (err) {
      return {
        input: { forward: false, back: false, left: false, right: false, jump: false, sprint: false },
        selected: 0,
        setInfo() {},
        setSelected(i) {
          this.selected = core.clamp(i, 0, blocks.HOTBAR.length - 1);
        },
        setPlaying() {}
      };
    }
  }

  const ui = createUi();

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

    streamChunks();
    VX.physics.step(player, world, dt, started ? ui.input : noInput);
    const aim = VX.physics.raycast(world, player, 5);
    renderer.drawFrame({
      time: state.time,
      camera: { x: player.x, y: player.y + core.PLAYER.eyeHeight, z: player.z, yaw: player.yaw, pitch: player.pitch },
      chunks: Array.from(meshCache.values()),
      outline: aim ? { x: aim.x, y: aim.y, z: aim.z } : null
    });
    ui.setInfo('seed ' + seed + '  x ' + player.x.toFixed(1) + '  y ' + player.y.toFixed(1) +
      '  z ' + player.z.toFixed(1) + '  ' + Math.round(state.fps) + ' fps');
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
      return onDig();
    },

    place() {
      return onPlace();
    },

    resetEdits() {
      onReset();
    }
  };
})();