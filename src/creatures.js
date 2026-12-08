(function () {
  'use strict';
  const VX = globalThis.VX || (globalThis.VX = {});

  const TAU = 2 * Math.PI;

  const MURK_WANDER_SPEED = 1.0;
  const MURK_CHASE_SPEED = 2.6;
  const ANIMAL_WANDER_SPEED = 0.8;
  const ANIMAL_FLEE_SPEED = 4.0;
  const MURK_SPAWN_MIN = 20;
  const MURK_SPAWN_MAX = 40;
  const ANIMAL_SPAWN_MIN = 16;
  const ANIMAL_SPAWN_MAX = 32;
  const MURK_SPAWN_EVERY = 1.5;
  const ANIMAL_SPAWN_EVERY = 3.0;
  const MURK_SPAWN_CHANCE = 0.3;
  const ANIMAL_SPAWN_CHANCE = 0.4;
  const GROUP_MIN = 2;
  const GROUP_MAX = 3;
  const FADE_TIME = 1.0;
  const DESPAWN_DIST = 60;

  // A wandering creature picks a new yaw every 2..5 s; animals graze 1..3 s.
  const DIR_MIN = 2;
  const DIR_MAX = 5;
  const GRAZE_MIN = 1;
  const GRAZE_MAX = 3;
  const VOCAL_MIN = 2;
  const VOCAL_MAX = 8;
  const RESET_VOCAL_MIN = 4;
  const RESET_VOCAL_MAX = 8;
  const SPAWN_TRIES = 8;
  const SPAWN_MIN_PLAYER_DIST = 4;

  // Movement: the whole creature step runs in substeps of at most this length,
  // so one big dt resolves like several small ones. The fall cap keeps feet
  // from teleporting down; the epsilon keeps a feet value sitting exactly on a
  // block top from reading as penetration.
  const MAX_SUBSTEP = 1 / 30;
  const FALL_SPEED = 12;
  const TOUCH_EPS = 1e-9;
  const FOOTPRINT = 0.6;
  const HALF = FOOTPRINT / 2;
  // When a move displaces less than this fraction of its length the creature
  // counts as blocked. A directed creature needs real progress along its aim
  // (PROGRESS_FRAC) to count the aim as open, and less along its current
  // heading (SLIDE_FRAC) to keep sliding around an obstacle; a blocked
  // directed creature deflects its aim by NUDGE radians to arc around it.
  const STUCK_FRACTION = 0.0025;
  const PROGRESS_FRAC = 0.5;
  const SLIDE_FRAC = 0.05;
  const NUDGE = 0.35;

  const SIZES = {
    murk: { width: FOOTPRINT, height: 0.95 },
    cow: { width: FOOTPRINT, height: 1.4 },
    pig: { width: FOOTPRINT, height: 1.1 }
  };

  function create() {
    return { list: [], nextId: 1, murkTimer: 0, animalTimer: 0 };
  }

  function isNight(time) {
    return Math.sin(TAU * (time - 0.25)) < -0.08;
  }

  function sizeOf(kind) {
    const s = SIZES[kind];
    return s ? { width: s.width, height: s.height } : null;
  }

  function healthOf(kind) {
    if (kind === 'murk') return VX.items.MURK_HEALTH;
    if (kind === 'cow') return VX.items.COW_HEALTH;
    return VX.items.PIG_HEALTH;
  }

  function countKind(manager, kind) {
    let n = 0;
    for (const c of manager.list) if (c.kind === kind) n++;
    return n;
  }

  function countAnimals(manager) {
    let n = 0;
    for (const c of manager.list) if (c.kind !== 'murk') n++;
    return n;
  }

  // Scans a column top down: the surface is the highest non-air block, and the
  // step is the top of the highest solid non-liquid block at or below the feet
  // (a block the creature can stand on or step onto); blocks above the step
  // height, a canopy or a roof, are skipped. Each is -1 when the column has
  // none in reach.
  function scanColumn(world, x, z, feetY) {
    let surface = -1;
    let step = -1;
    const limit = feetY + TOUCH_EPS;
    for (let y = VX.core.WORLD_HEIGHT - 1; y >= 0; y--) {
      const id = world.getBlock(x, y, z);
      if (surface < 0 && id !== VX.blocks.AIR) surface = id;
      if (step < 0 && y <= limit && VX.blocks.isSolid(id) && !VX.blocks.isLiquid(id)) step = y + 1;
      if (surface >= 0 && step >= 0) break;
    }
    return { surface, step };
  }

  // The ground test for a spawn candidate column: the ground is the highest
  // solid non-liquid block that is not leaves or wood, so creatures never
  // land on trees; it needs two clear blocks above it, the column surface must
  // not be water, and the candidate must sit at least 4 blocks from the player.
  // Returns the ground block y, or -1 when the column fails.
  function groundOk(world, x, z, player) {
    let surface = -1;
    let ground = -1;
    for (let y = VX.core.WORLD_HEIGHT - 1; y >= 0; y--) {
      const id = world.getBlock(x, y, z);
      if (surface < 0 && id !== VX.blocks.AIR) surface = id;
      if (ground < 0 && VX.blocks.isSolid(id) && !VX.blocks.isLiquid(id) &&
          id !== VX.blocks.LEAVES && id !== VX.blocks.WOOD) {
        ground = y;
      }
      if (surface >= 0 && ground >= 0) break;
    }
    if (ground < 0) return -1;
    if (surface === VX.blocks.WATER) return -1;
    const above1 = world.getBlock(x, ground + 1, z);
    const above2 = world.getBlock(x, ground + 2, z);
    if (VX.blocks.isSolid(above1) || VX.blocks.isLiquid(above1)) return -1;
    if (VX.blocks.isSolid(above2) || VX.blocks.isLiquid(above2)) return -1;
    const dx = x + 0.5 - player.x;
    const dz = z + 0.5 - player.z;
    if (Math.sqrt(dx * dx + dz * dz) < SPAWN_MIN_PLAYER_DIST) return -1;
    return ground;
  }

  // Tries up to SPAWN_TRIES candidates around the player and returns the first
  // column that passes the ground test, as { x, y, z } block-centre floats.
  function findSpot(world, player, rand, minDist, maxDist) {
    for (let i = 0; i < SPAWN_TRIES; i++) {
      const angle = rand() * TAU;
      const dist = minDist + rand() * (maxDist - minDist);
      const x = Math.floor(player.x + Math.cos(angle) * dist);
      const z = Math.floor(player.z + Math.sin(angle) * dist);
      const ground = groundOk(world, x, z, player);
      if (ground >= 0) {
        return { x: x + 0.5, y: ground + 1, z: z + 0.5 };
      }
    }
    return null;
  }

  function newCreature(manager, kind, x, y, z, rand) {
    return {
      id: manager.nextId++,
      kind,
      x, y, z,
      yaw: rand() * TAU,
      health: healthOf(kind),
      state: 'wander',
      stateTimer: 0,
      dirTimer: DIR_MIN + rand() * (DIR_MAX - DIR_MIN),
      walkPhase: 0,
      hitTimer: 0,
      flashTimer: 0,
      vocalTimer: VOCAL_MIN + rand() * (VOCAL_MAX - VOCAL_MIN)
    };
  }

  function trySpawn(manager, world, player, time, rand, dt) {
    manager.murkTimer -= dt;
    if (manager.murkTimer <= 0) {
      manager.murkTimer = MURK_SPAWN_EVERY;
      if (isNight(time) && countKind(manager, 'murk') < VX.items.MURK_LIMIT &&
          rand() < MURK_SPAWN_CHANCE) {
        const spot = findSpot(world, player, rand, MURK_SPAWN_MIN, MURK_SPAWN_MAX);
        if (spot) manager.list.push(newCreature(manager, 'murk', spot.x, spot.y, spot.z, rand));
      }
    }
    manager.animalTimer -= dt;
    if (manager.animalTimer <= 0) {
      manager.animalTimer = ANIMAL_SPAWN_EVERY;
      if (countAnimals(manager) < VX.items.ANIMAL_LIMIT && rand() < ANIMAL_SPAWN_CHANCE) {
        const count = GROUP_MIN + Math.floor(rand() * (GROUP_MAX - GROUP_MIN + 1));
        const kind = rand() < 0.5 ? 'cow' : 'pig';
        // A group never pushes the count above the limit: the attempt is
        // skipped when the whole group would not fit.
        if (countAnimals(manager) + count <= VX.items.ANIMAL_LIMIT) {
          const spot = findSpot(world, player, rand, ANIMAL_SPAWN_MIN, ANIMAL_SPAWN_MAX);
          if (spot) {
            for (let i = 0; i < count; i++) {
              manager.list.push(newCreature(manager, kind, spot.x, spot.y, spot.z, rand));
            }
          }
        }
      }
    }
  }

  // Moves one axis by delta. Refused when any column under the candidate
  // footprint has its surface water, or when the body at the feet the creature
  // would stand on there — after a one-block step — would intersect a solid
  // block: walls, trunks and ceilings too low for the creature stop it,
  // canopies and roofs that leave room for its height do not.
  function moveAxis(c, world, axis, delta) {
    if (delta === 0) return false;
    const nx = axis === 0 ? c.x + delta : c.x;
    const nz = axis === 2 ? c.z + delta : c.z;
    const x0 = Math.floor(nx - HALF);
    const x1 = Math.floor(nx + HALF);
    const z0 = Math.floor(nz - HALF);
    const z1 = Math.floor(nz + HALF);
    let step = -1;
    for (let bx = x0; bx <= x1; bx++) {
      for (let bz = z0; bz <= z1; bz++) {
        const col = scanColumn(world, bx, bz, c.y);
        if (col.surface === VX.blocks.WATER) return true;
        if (col.step > step) step = col.step;
      }
    }
    const feet = step > c.y ? step : c.y;
    const minY = feet;
    const maxY = feet + SIZES[c.kind].height;
    const minX = nx - HALF;
    const maxX = nx + HALF;
    const minZ = nz - HALF;
    const maxZ = nz + HALF;
    const y0 = Math.floor(minY);
    const y1 = Math.floor(maxY - TOUCH_EPS);
    for (let bx = x0; bx <= x1; bx++) {
      for (let bz = z0; bz <= z1; bz++) {
        for (let by = y0; by <= y1; by++) {
          const id = world.getBlock(bx, by, bz);
          if (!VX.blocks.isSolid(id) || VX.blocks.isLiquid(id)) continue;
          if (minX < bx + 1 - TOUCH_EPS && maxX > bx + TOUCH_EPS &&
              minY < by + 1 - TOUCH_EPS && maxY > by + TOUCH_EPS &&
              minZ < bz + 1 - TOUCH_EPS && maxZ > bz + TOUCH_EPS) {
            return true;
          }
        }
      }
    }
    c.x = nx;
    c.z = nz;
    return false;
  }

  // Settles the feet onto the highest solid non-liquid top under the footprint
  // that the creature can stand on (at most one block above the feet): up at
  // most one block, down at up to FALL_SPEED per second. Canopies above the
  // step height are not support, so a creature under a tree settles on the
  // forest floor and never floats when the ground under it is removed.
  function settle(c, world, h) {
    const x0 = Math.floor(c.x - HALF);
    const x1 = Math.floor(c.x + HALF);
    const z0 = Math.floor(c.z - HALF);
    const z1 = Math.floor(c.z + HALF);
    let support = -1;
    for (let bx = x0; bx <= x1; bx++) {
      for (let bz = z0; bz <= z1; bz++) {
        const step = scanColumn(world, bx, bz, c.y).step;
        if (step > support) support = step;
      }
    }
    if (support < 0) return;
    if (support > c.y) {
      c.y = support;
    } else if (support < c.y) {
      c.y = Math.max(support, c.y - FALL_SPEED * h);
    }
  }

  // A directed creature (chasing murk, fleeing animal) tries the aim first and
  // faces it when the way makes real progress. When the aim is blocked it keeps
  // its heading while that still slides somewhere, so it moves around the
  // obstacle in one consistent direction instead of pressing into it, and turns
  // with a fixed deflection of the aim when the heading is blocked too. A fully
  // enclosed creature cannot move in any direction and stays where it is.
  function directedMove(c, world, dist, aimX, aimZ) {
    const aimYaw = Math.atan2(-aimX, -aimZ);
    let x0 = c.x;
    let z0 = c.z;
    moveAxis(c, world, 0, aimX * dist);
    moveAxis(c, world, 2, aimZ * dist);
    let dx = c.x - x0;
    let dz = c.z - z0;
    if (dx * aimX + dz * aimZ >= dist * PROGRESS_FRAC) {
      c.yaw = aimYaw;
      return;
    }
    c.x = x0;
    c.z = z0;
    const hx = -Math.sin(c.yaw);
    const hz = -Math.cos(c.yaw);
    x0 = c.x;
    z0 = c.z;
    moveAxis(c, world, 0, hx * dist);
    moveAxis(c, world, 2, hz * dist);
    dx = c.x - x0;
    dz = c.z - z0;
    if (dx * hx + dz * hz >= dist * SLIDE_FRAC) return;
    c.x = x0;
    c.z = z0;
    c.yaw = aimYaw + NUDGE;
    moveAxis(c, world, 0, -Math.sin(c.yaw) * dist);
    moveAxis(c, world, 2, -Math.cos(c.yaw) * dist);
  }

  // A wanderer keeps its yaw. When the move is fully blocked it stops and
  // picks a new random yaw.
  function wanderMove(c, world, dist, rand) {
    const x0 = c.x;
    const z0 = c.z;
    moveAxis(c, world, 0, -Math.sin(c.yaw) * dist);
    moveAxis(c, world, 2, -Math.cos(c.yaw) * dist);
    const dx = c.x - x0;
    const dz = c.z - z0;
    if (dx * dx + dz * dz < dist * dist * STUCK_FRACTION) {
      c.yaw = rand() * TAU;
    }
  }

  function updateCreature(c, world, player, h, night, rand) {
    if (c.hitTimer > 0) c.hitTimer = Math.max(0, c.hitTimer - h);
    if (c.flashTimer > 0) c.flashTimer = Math.max(0, c.flashTimer - h);
    if (c.vocalTimer > 0) c.vocalTimer = Math.max(0, c.vocalTimer - h);

    let speed = 0;
    let directed = false;
    let aimX = 0;
    let aimZ = 0;

    if (c.kind === 'murk') {
      if (!night && c.state !== 'fade') {
        c.state = 'fade';
        c.stateTimer = FADE_TIME;
      }
      if (c.state === 'fade') {
        c.stateTimer -= h;
      } else {
        const dx = player.x - c.x;
        const dz = player.z - c.z;
        const dist = Math.sqrt(dx * dx + dz * dz);
        if (dist < VX.items.MURK_AGGRO) {
          c.state = 'chase';
          speed = MURK_CHASE_SPEED;
          directed = true;
          if (dist > 1e-9) {
            aimX = dx / dist;
            aimZ = dz / dist;
          }
        } else {
          c.state = 'wander';
          c.dirTimer -= h;
          if (c.dirTimer <= 0) {
            c.yaw = rand() * TAU;
            c.dirTimer = DIR_MIN + rand() * (DIR_MAX - DIR_MIN);
          }
          speed = MURK_WANDER_SPEED;
        }
      }
    } else {
      if (c.state === 'flee') {
        c.stateTimer -= h;
        if (c.stateTimer <= 0) {
          c.state = 'wander';
          c.yaw = rand() * TAU;
          c.dirTimer = DIR_MIN + rand() * (DIR_MAX - DIR_MIN);
        } else {
          speed = ANIMAL_FLEE_SPEED;
          directed = true;
          const dx = c.x - player.x;
          const dz = c.z - player.z;
          const dist = Math.sqrt(dx * dx + dz * dz);
          if (dist > 1e-9) {
            aimX = dx / dist;
            aimZ = dz / dist;
          }
        }
      } else if (c.state === 'graze') {
        c.stateTimer -= h;
        if (c.stateTimer <= 0) {
          c.state = 'wander';
          c.yaw = rand() * TAU;
          c.dirTimer = DIR_MIN + rand() * (DIR_MAX - DIR_MIN);
        }
      } else {
        c.dirTimer -= h;
        if (c.dirTimer <= 0) {
          c.state = 'graze';
          c.stateTimer = GRAZE_MIN + rand() * (GRAZE_MAX - GRAZE_MIN);
        } else {
          c.state = 'wander';
          speed = ANIMAL_WANDER_SPEED;
        }
      }
    }

    if (speed > 0) {
      const dist = speed * h;
      if (directed) directedMove(c, world, dist, aimX, aimZ);
      else wanderMove(c, world, dist, rand);
      c.walkPhase += speed * h * 4;
    }
    settle(c, world, h);
  }

  function step(manager, world, player, dt, time, rand) {
    if (!(dt > 0)) return;
    const night = isNight(time);
    let remaining = dt;
    while (remaining > 0) {
      const h = remaining > MAX_SUBSTEP ? MAX_SUBSTEP : remaining;
      remaining -= h;
      for (const c of manager.list) updateCreature(c, world, player, h, night, rand);
      for (let i = manager.list.length - 1; i >= 0; i--) {
        const c = manager.list[i];
        if (c.kind === 'murk' && c.state === 'fade') {
          if (c.stateTimer <= 0) manager.list.splice(i, 1);
          continue;
        }
        const dx = c.x - player.x;
        const dz = c.z - player.z;
        if (Math.sqrt(dx * dx + dz * dz) > DESPAWN_DIST) manager.list.splice(i, 1);
      }
    }
  }

  function resetVocal(creature, rand) {
    creature.vocalTimer = RESET_VOCAL_MIN + rand() * (RESET_VOCAL_MAX - RESET_VOCAL_MIN);
  }

  VX.creatures = {
    create,
    isNight,
    trySpawn,
    step,
    resetVocal,
    sizeOf,

    MURK_WANDER_SPEED,
    MURK_CHASE_SPEED,
    ANIMAL_WANDER_SPEED,
    ANIMAL_FLEE_SPEED,
    MURK_SPAWN_MIN,
    MURK_SPAWN_MAX,
    ANIMAL_SPAWN_MIN,
    ANIMAL_SPAWN_MAX,
    MURK_SPAWN_EVERY,
    ANIMAL_SPAWN_EVERY,
    MURK_SPAWN_CHANCE,
    ANIMAL_SPAWN_CHANCE,
    GROUP_MIN,
    GROUP_MAX,
    FADE_TIME,
    DESPAWN_DIST
  };
})();