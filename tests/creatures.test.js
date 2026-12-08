'use strict';
const test = require('node:test');
const assert = require('node:assert');

require('../src/core.js');
require('../src/blocks.js');
require('../src/items.js');
require('../src/creatures.js');
const core = globalThis.VX.core;
const blocks = globalThis.VX.blocks;
const items = globalThis.VX.items;
const creatures = globalThis.VX.creatures;

const TAU = 2 * Math.PI;
const NIGHT = 0.1;
const DAY = 0.5;
const GROUND_TOP = 10; // ground fills y 0..9, so the surface is y 10 and feet rest at 10

function makeWorld() {
  const cells = new Map();
  return {
    set(x, y, z, id) {
      cells.set(x + ',' + y + ',' + z, id);
    },
    getBlock(x, y, z) {
      if (y < 0 || y >= core.WORLD_HEIGHT) return blocks.AIR;
      const id = cells.get(x + ',' + y + ',' + z);
      return id === undefined ? blocks.AIR : id;
    }
  };
}

function fill(world, x0, x1, z0, z1, y0, y1, id) {
  for (let x = x0; x <= x1; x++) {
    for (let z = z0; z <= z1; z++) {
      for (let y = y0; y <= y1; y++) world.set(x, y, z, id);
    }
  }
}

function flatWorld() {
  const world = makeWorld();
  fill(world, -40, 40, -40, 40, 0, GROUND_TOP - 1, blocks.STONE);
  return world;
}

function playerAt(x, z, y) {
  return {
    x, y: y === undefined ? GROUND_TOP : y, z,
    yaw: 0, pitch: 0, vx: 0, vy: 0, vz: 0,
    onGround: true, inWater: false, flying: false
  };
}

function makeCreature(kind, id, x, z, over) {
  return Object.assign({
    id, kind,
    x, y: GROUND_TOP, z,
    yaw: 0,
    health: kind === 'murk' ? items.MURK_HEALTH : kind === 'cow' ? items.COW_HEALTH : items.PIG_HEALTH,
    state: 'wander',
    stateTimer: 0,
    dirTimer: 3,
    walkPhase: 0,
    hitTimer: 0,
    flashTimer: 0,
    vocalTimer: 5
  }, over);
}

function distXZ(ax, az, bx, bz) {
  return Math.sqrt((ax - bx) * (ax - bx) + (az - bz) * (az - bz));
}

function isBlockCenter(v) {
  return Math.abs(v % 1) === 0.5;
}

function near(a, b, tol, what) {
  assert.ok(Math.abs(a - b) <= tol, (what || 'value') + ': ' + a + ' is not within ' + tol + ' of ' + b);
}

test('create returns the empty manager shape', () => {
  assert.deepStrictEqual(creatures.create(), { list: [], nextId: 1, murkTimer: 0, animalTimer: 0 });
});

test('isNight follows the sun curve and the -0.08 threshold', () => {
  assert.strictEqual(creatures.isNight(0), true); // midnight
  assert.strictEqual(creatures.isNight(0.5), false); // noon
  assert.strictEqual(creatures.isNight(0.25), false); // sunrise
  assert.strictEqual(creatures.isNight(0.75), false); // sunset
  // The time where sin(TAU * (t - 0.25)) is exactly -0.08 on the way into night.
  const edge = 0.25 + (Math.PI + Math.asin(0.08)) / TAU;
  assert.strictEqual(creatures.isNight(edge - 1e-6), false);
  assert.strictEqual(creatures.isNight(edge + 1e-6), true);
  for (let t = 0; t < 1; t += 0.001) {
    assert.strictEqual(creatures.isNight(t), Math.sin(TAU * (t - 0.25)) < -0.08, 'time ' + t);
  }
});

test('sizeOf gives the 0.6 footprint and the kind heights, null for unknown kinds', () => {
  assert.deepStrictEqual(creatures.sizeOf('murk'), { width: 0.6, height: 0.95 });
  assert.deepStrictEqual(creatures.sizeOf('cow'), { width: 0.6, height: 1.4 });
  assert.deepStrictEqual(creatures.sizeOf('pig'), { width: 0.6, height: 1.1 });
  assert.strictEqual(creatures.sizeOf('dragon'), null);
  assert.strictEqual(creatures.sizeOf(), null);
});

test('resetVocal sets the vocal timer to 4..8 seconds', () => {
  const rand = core.mulberry32(7);
  for (let i = 0; i < 20; i++) {
    const cow = makeCreature('cow', 1, 0.5, 0.5);
    creatures.resetVocal(cow, rand);
    assert.ok(cow.vocalTimer >= 4 && cow.vocalTimer <= 8, 'vocalTimer ' + cow.vocalTimer);
  }
});

test('hit, flash and vocal timers count down and clamp at 0', () => {
  const world = flatWorld();
  const player = playerAt(0.5, 0.5);
  const manager = creatures.create();
  const cow = makeCreature('cow', 1, 10.5, 0.5, {
    state: 'graze', stateTimer: 100, hitTimer: 0.5, flashTimer: 0.2, vocalTimer: 0.1
  });
  manager.list.push(cow);
  creatures.step(manager, world, player, 1, DAY, core.mulberry32(1));
  assert.strictEqual(cow.hitTimer, 0);
  assert.strictEqual(cow.flashTimer, 0);
  assert.strictEqual(cow.vocalTimer, 0);
  assert.strictEqual(cow.walkPhase, 0); // a grazing animal stands still
});

test('murks spawn only at night, 20..40 blocks out, with the fresh shared fields', () => {
  const world = flatWorld();
  const player = playerAt(0.5, 0.5);

  const dayManager = creatures.create();
  const dayRand = core.mulberry32(3);
  for (let i = 0; i < 600; i++) creatures.trySpawn(dayManager, world, player, DAY, dayRand, 1 / 60);
  assert.strictEqual(dayManager.list.filter(c => c.kind === 'murk').length, 0, 'no murks by day');

  const manager = creatures.create();
  const rand = core.mulberry32(42);
  let spawned = 0;
  for (let i = 0; i < 4000 && spawned < 3; i++) {
    const before = manager.list.length;
    creatures.trySpawn(manager, world, player, NIGHT, rand, 1 / 60);
    if (manager.list.length <= before) continue;
    spawned++;
    const c = manager.list[manager.list.length - 1];
    assert.strictEqual(c.kind, 'murk');
    assert.strictEqual(c.health, items.MURK_HEALTH);
    assert.strictEqual(c.state, 'wander');
    assert.strictEqual(c.stateTimer, 0);
    assert.strictEqual(c.hitTimer, 0);
    assert.strictEqual(c.flashTimer, 0);
    assert.ok(c.vocalTimer >= 2 && c.vocalTimer <= 8, 'vocalTimer ' + c.vocalTimer);
    assert.ok(c.dirTimer > 0 && c.dirTimer <= 5, 'dirTimer ' + c.dirTimer);
    assert.strictEqual(c.y, GROUND_TOP);
    assert.ok(isBlockCenter(c.x) && isBlockCenter(c.z), 'spawn on block centres');
    const d = distXZ(c.x, c.z, player.x, player.z);
    assert.ok(d >= creatures.MURK_SPAWN_MIN - 0.8, 'murk too close: ' + d);
    assert.ok(d <= creatures.MURK_SPAWN_MAX + 0.8, 'murk too far: ' + d);
  }
  assert.strictEqual(spawned, 3);
});

test('spawn timers reset to their every values when they reach zero', () => {
  const world = flatWorld();
  const player = playerAt(0.5, 0.5);
  const manager = creatures.create();
  creatures.trySpawn(manager, world, player, DAY, core.mulberry32(131), 1 / 60);
  assert.strictEqual(manager.murkTimer, creatures.MURK_SPAWN_EVERY);
  assert.strictEqual(manager.animalTimer, creatures.ANIMAL_SPAWN_EVERY);
});

test('the murk count never passes MURK_LIMIT', () => {
  const world = flatWorld();
  const player = playerAt(0.5, 0.5);
  const manager = creatures.create();
  const rand = core.mulberry32(9);
  let max = 0;
  for (let i = 0; i < 20000; i++) {
    creatures.trySpawn(manager, world, player, NIGHT, rand, 1 / 60);
    const n = manager.list.filter(c => c.kind === 'murk').length;
    assert.ok(n <= items.MURK_LIMIT, 'murk overflow: ' + n);
    max = Math.max(max, n);
  }
  assert.strictEqual(max, items.MURK_LIMIT, 'a long night fills the limit');
});

test('animals spawn by day and by night in groups of 2..3 of one kind, never above ANIMAL_LIMIT', () => {
  const kindsSeen = new Set();
  for (const time of [DAY, NIGHT]) {
    for (let seed = 11; seed <= 16; seed++) {
      const world = flatWorld();
      const player = playerAt(0.5, 0.5);
      const manager = creatures.create();
      const rand = core.mulberry32(seed);
      let groups = 0;
      let prev = 0;
      for (let i = 0; i < 6000; i++) {
        creatures.trySpawn(manager, world, player, time, rand, 1 / 60);
        const animals = manager.list.filter(c => c.kind !== 'murk');
        assert.ok(animals.length <= items.ANIMAL_LIMIT, 'animal overflow: ' + animals.length);
        const fresh = manager.list.slice(prev).filter(c => c.kind !== 'murk');
        if (fresh.length > 0) {
          assert.ok(fresh.length === creatures.GROUP_MIN || fresh.length === creatures.GROUP_MAX,
            'group size ' + fresh.length);
          const kinds = new Set(fresh.map(c => c.kind));
          assert.strictEqual(kinds.size, 1, 'a group mixes kinds');
          kindsSeen.add(fresh[0].kind);
          for (const c of fresh) {
            assert.strictEqual(c.x, fresh[0].x, 'group members share one spot');
            assert.strictEqual(c.z, fresh[0].z);
            assert.strictEqual(c.health, c.kind === 'cow' ? items.COW_HEALTH : items.PIG_HEALTH);
            const d = distXZ(c.x, c.z, player.x, player.z);
            assert.ok(d >= creatures.ANIMAL_SPAWN_MIN - 0.8 && d <= creatures.ANIMAL_SPAWN_MAX + 0.8,
              'animal distance ' + d);
          }
          groups++;
        }
        prev = manager.list.length;
      }
      assert.ok(groups >= 2, 'expected groups, got ' + groups);
    }
  }
  assert.ok(kindsSeen.has('cow'), 'cows appear');
  assert.ok(kindsSeen.has('pig'), 'pigs appear');
});

test('no spawn in water, without ground or under water', () => {
  const player = playerAt(0.5, 0.5);

  const water = makeWorld(); // ground under a water surface
  fill(water, -40, 40, -40, 40, 0, GROUND_TOP - 1, blocks.STONE);
  fill(water, -40, 40, -40, 40, GROUND_TOP, GROUND_TOP, blocks.WATER);

  const air = makeWorld(); // nothing to stand on

  const flooded = makeWorld(); // ground with water above it: no headroom
  fill(flooded, -40, 40, -40, 40, 0, GROUND_TOP - 1, blocks.STONE);
  fill(flooded, -40, 40, -40, 40, GROUND_TOP, GROUND_TOP + 1, blocks.WATER);

  for (const world of [water, air, flooded]) {
    const manager = creatures.create();
    const rand = core.mulberry32(5);
    for (let i = 0; i < 4000; i++) creatures.trySpawn(manager, world, player, NIGHT, rand, 1 / 60);
    assert.strictEqual(manager.list.length, 0, 'nothing spawns on this world');
  }
});

test('murks fade at dawn, stand still and are removed after FADE_TIME', () => {
  const world = flatWorld();
  const player = playerAt(0.5, 0.5);
  const manager = creatures.create();
  const rand = core.mulberry32(21);
  const murk = makeCreature('murk', 1, 10.5, 0.5);
  manager.list.push(murk);

  creatures.step(manager, world, player, 0.5, NIGHT, rand);
  assert.notStrictEqual(murk.state, 'fade', 'no fade at night');

  creatures.step(manager, world, player, 1 / 60, DAY, rand);
  assert.strictEqual(murk.state, 'fade');
  assert.ok(murk.stateTimer > 0 && murk.stateTimer <= creatures.FADE_TIME);

  const x = murk.x;
  const z = murk.z;
  for (let i = 0; i < 30; i++) creatures.step(manager, world, player, 1 / 60, DAY, rand);
  assert.strictEqual(murk.x, x, 'a fading murk stands still');
  assert.strictEqual(murk.z, z);
  assert.ok(manager.list.includes(murk), 'still fading');

  for (let i = 0; i < 60; i++) creatures.step(manager, world, player, 1 / 60, DAY, rand);
  assert.strictEqual(manager.list.length, 0, 'removed once the fade runs out');
});

test('a fading murk finishes its fade instead of despawning, and far creatures despawn', () => {
  const world = flatWorld();
  const player = playerAt(0.5, 0.5);
  const manager = creatures.create();
  const rand = core.mulberry32(22);

  const murk = makeCreature('murk', 1, 10.5, 0.5);
  manager.list.push(murk);
  creatures.step(manager, world, player, 1 / 60, DAY, rand); // the fade starts
  assert.strictEqual(murk.state, 'fade');
  player.x = 200; // now far beyond the despawn distance
  creatures.step(manager, world, player, 0.5, DAY, rand);
  assert.ok(manager.list.includes(murk), 'the fade finishes before despawn');
  for (let i = 0; i < 60; i++) creatures.step(manager, world, player, 1 / 60, DAY, rand);
  assert.strictEqual(manager.list.length, 0);

  const cow = makeCreature('cow', 2, 59.5, 0.5); // 59 blocks out: stays
  const pig = makeCreature('pig', 3, 61.5, 0.5); // 61 blocks out: goes
  manager.list.push(cow, pig);
  creatures.step(manager, world, playerAt(0.5, 0.5), 1 / 60, DAY, rand);
  assert.ok(manager.list.includes(cow), 'inside the despawn distance stays');
  assert.ok(!manager.list.includes(pig), 'beyond the despawn distance goes');
});

test('a murk chases the player inside MURK_AGGRO and wanders beyond it', () => {
  const world = flatWorld();
  const player = playerAt(0.5, 0.5);
  const manager = creatures.create();
  const rand = core.mulberry32(31);
  const murk = makeCreature('murk', 1, 10.5, 0.5); // 10 blocks out, inside the aggro range
  manager.list.push(murk);

  creatures.step(manager, world, player, 1 / 60, NIGHT, rand);
  assert.strictEqual(murk.state, 'chase');
  for (let i = 0; i < 60; i++) creatures.step(manager, world, player, 1 / 60, NIGHT, rand);

  const total = 61 / 60; // the probe step plus the 60 steps
  near(distXZ(murk.x, murk.z, player.x, player.z), 10 - creatures.MURK_CHASE_SPEED * total, 0.01, 'closed distance');
  near(murk.walkPhase, creatures.MURK_CHASE_SPEED * total * 4, 0.01, 'walkPhase');

  const far = makeCreature('murk', 2, 30.5, 0.5); // 30 blocks out, beyond the aggro range
  manager.list.push(far);
  creatures.step(manager, world, player, 1 / 60, NIGHT, rand);
  assert.strictEqual(far.state, 'wander');
});

test('murks never target animals', () => {
  const world = flatWorld();
  const player = playerAt(40.5, 0.5); // far away: no aggro
  const manager = creatures.create();
  const murk = makeCreature('murk', 1, 0.5, 0.5);
  const cow = makeCreature('cow', 2, 1.5, 0.5); // right next to the murk
  manager.list.push(murk, cow);
  creatures.step(manager, world, player, 1 / 60, NIGHT, core.mulberry32(121));
  assert.strictEqual(murk.state, 'wander');
});

test('a murk hops a one-block step', () => {
  const world = makeWorld();
  fill(world, -20, 20, -20, 2, 0, GROUND_TOP - 1, blocks.STONE); // top 10
  fill(world, -20, 20, 3, 20, 0, GROUND_TOP, blocks.STONE); // top 11
  const player = playerAt(0.5, 6.5, GROUND_TOP + 1);
  const manager = creatures.create();
  const murk = makeCreature('murk', 1, 0.5, 1.5);
  manager.list.push(murk);
  for (let i = 0; i < 120; i++) creatures.step(manager, world, player, 1 / 60, NIGHT, core.mulberry32(41));
  assert.ok(murk.z > 3.5, 'the murk got over the step: z = ' + murk.z);
  assert.strictEqual(murk.y, GROUND_TOP + 1, 'feet on the higher ground');
});

test('a creature never floats when the ground under it is removed', () => {
  const world = flatWorld();
  const player = playerAt(0.5, 0.5);
  const manager = creatures.create();
  const cow = makeCreature('cow', 1, 5.5, 0.5, { state: 'graze', stateTimer: 100 });
  manager.list.push(cow);
  world.set(5, GROUND_TOP - 1, 0, blocks.AIR); // the block the cow stands on is gone
  creatures.step(manager, world, player, 1 / 2, DAY, core.mulberry32(42));
  assert.strictEqual(cow.y, GROUND_TOP - 1, 'the cow fell onto the ground below');

  // A fall is capped at 12 blocks per second: from 3 blocks up it takes a while.
  const manager2 = creatures.create();
  const cow2 = makeCreature('cow', 2, 15.5, 0.5, { state: 'graze', stateTimer: 100, y: GROUND_TOP + 3 });
  manager2.list.push(cow2);
  creatures.step(manager2, world, player, 1 / 60, DAY, core.mulberry32(43));
  near(cow2.y, GROUND_TOP + 3 - 12 / 60, 1e-9, 'fell at the capped speed');
  for (let i = 0; i < 60; i++) creatures.step(manager2, world, player, 1 / 60, DAY, core.mulberry32(43));
  assert.strictEqual(cow2.y, GROUND_TOP, 'landed, not floating');
});

test('a chasing murk hops the step, walks around the tree and reaches the player', () => {
  const world = makeWorld();
  fill(world, -12, 12, -12, 2, 0, GROUND_TOP - 1, blocks.STONE); // low ground, top 10
  fill(world, -12, 12, 3, 12, 0, GROUND_TOP, blocks.STONE); // high ground, top 11
  fill(world, 3, 3, 5, 5, GROUND_TOP, GROUND_TOP + 2, blocks.WOOD); // trunk
  fill(world, 3, 3, 5, 5, GROUND_TOP + 3, GROUND_TOP + 4, blocks.LEAVES); // leaves
  const player = playerAt(5.5, 8.5, GROUND_TOP + 1);
  const manager = creatures.create();
  const murk = makeCreature('murk', 1, 0.5, -1.5);
  manager.list.push(murk);

  let minDist = Infinity;
  let climbed = false;
  let enteredTree = false;
  for (let i = 0; i < 8 * 60; i++) {
    creatures.step(manager, world, player, 1 / 60, NIGHT, core.mulberry32(51));
    minDist = Math.min(minDist, distXZ(murk.x, murk.z, player.x, player.z));
    if (murk.y === GROUND_TOP + 1) climbed = true;
    if (Math.abs(murk.x - 3.5) < 0.5 && Math.abs(murk.z - 5.5) < 0.5) enteredTree = true;
    if (minDist < 0.5) break;
  }
  assert.ok(climbed, 'the murk hopped the one-block step');
  assert.ok(!enteredTree, 'the murk never passed through the tree');
  assert.ok(minDist < 0.6, 'the murk reached the player around the tree, minDist = ' + minDist);
});

test('a wall keeps a chasing murk out: an enclosed murk settles and never moves again', () => {
  const world = flatWorld();
  const player = playerAt(5.5, 0.5);
  const manager = creatures.create();
  const murk = makeCreature('murk', 1, 0.5, 0.5);
  manager.list.push(murk);
  for (const cell of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
    fill(world, cell[0], cell[0], cell[1], cell[1], GROUND_TOP, GROUND_TOP + 1, blocks.STONE);
  }
  const rand = core.mulberry32(61);
  for (let i = 0; i < 60; i++) creatures.step(manager, world, player, 1 / 60, NIGHT, rand); // settles
  const x = murk.x;
  const z = murk.z;
  const y = murk.y;
  for (let i = 0; i < 120; i++) creatures.step(manager, world, player, 1 / 60, NIGHT, rand);
  assert.strictEqual(murk.x, x, 'no jitter against the wall');
  assert.strictEqual(murk.z, z);
  assert.strictEqual(murk.y, y);
  assert.ok(distXZ(murk.x, murk.z, player.x, player.z) > 1, 'kept out');
});

test('a chasing murk never crosses a long wall and slides one way only', () => {
  const world = flatWorld();
  fill(world, -15, 15, 5, 5, GROUND_TOP, GROUND_TOP + 1, blocks.STONE);
  const player = playerAt(0.5, 7.5);
  const manager = creatures.create();
  const murk = makeCreature('murk', 1, 0.5, 3.5);
  manager.list.push(murk);
  const rand = core.mulberry32(71);
  let prevX = murk.x;
  let crossed = false;
  let reversed = false;
  let sign = 0; // the slide keeps one direction; noise does not count
  for (let i = 0; i < 3 * 60; i++) {
    creatures.step(manager, world, player, 1 / 60, NIGHT, rand);
    if (murk.z + 0.3 >= 5) crossed = true;
    const step = murk.x - prevX;
    if (step > 1e-9) {
      if (sign < 0) reversed = true;
      sign = 1;
    } else if (step < -1e-9) {
      if (sign > 0) reversed = true;
      sign = -1;
    }
    prevX = murk.x;
  }
  assert.ok(!crossed, 'the murk never got past the wall');
  assert.ok(!reversed, 'the murk slid one way only');
  assert.ok(distXZ(murk.x, murk.z, player.x, player.z) > 1, 'kept out');
});

test('a ceiling too low for the creature stops it', () => {
  // A slab one block above the floor: a cow (1.4 tall) cannot pass under,
  // a murk (0.95) fits through the one-block gap.
  const world = flatWorld();
  fill(world, -10, 10, 4, 5, GROUND_TOP + 1, GROUND_TOP + 1, blocks.STONE);
  const player = playerAt(0.5, 15.5); // south of the slab, inside the murk's aggro range
  const manager = creatures.create();
  const cow = makeCreature('cow', 1, 0.5, 2.5);
  manager.list.push(cow);
  for (let i = 0; i < 2 * 60; i++) {
    cow.yaw = Math.PI; // face south, toward the slab
    cow.dirTimer = 99;
    creatures.step(manager, world, player, 1 / 60, DAY, core.mulberry32(81));
  }
  assert.ok(cow.z + 0.3 < 4, 'the cow stopped before the slab: z = ' + cow.z);

  const manager2 = creatures.create();
  const murk = makeCreature('murk', 2, 0.5, 2.5);
  manager2.list.push(murk);
  for (let i = 0; i < 2 * 60; i++) creatures.step(manager2, world, player, 1 / 60, NIGHT, core.mulberry32(82));
  assert.ok(murk.z > 5.5, 'the murk walked under the slab: z = ' + murk.z);
});

test('creatures walk under a canopy that leaves room for their height', () => {
  const world = makeWorld();
  fill(world, -12, 12, -12, 12, 0, GROUND_TOP - 1, blocks.STONE); // floor, top 10
  fill(world, -12, 12, -12, 12, GROUND_TOP + 2, GROUND_TOP + 3, blocks.LEAVES); // canopy two blocks up
  const player = playerAt(0.5, 40.5); // far away
  const manager = creatures.create();
  const cow = makeCreature('cow', 1, 0.5, 0.5);
  manager.list.push(cow);
  for (let i = 0; i < 10 * 60; i++) {
    cow.yaw = 0; // face north
    cow.dirTimer = 99;
    creatures.step(manager, world, player, 1 / 60, DAY, core.mulberry32(141));
  }
  assert.ok(cow.z < -3, 'the cow walked under the canopy: z = ' + cow.z);
  assert.strictEqual(cow.y, GROUND_TOP, 'feet stay on the floor');
});

test('a creature steps up one block when the canopy leaves headroom', () => {
  const world = makeWorld();
  fill(world, -12, 12, -12, 2, 0, GROUND_TOP - 1, blocks.STONE); // low floor, top 10
  fill(world, -12, 12, 3, 12, 0, GROUND_TOP, blocks.STONE); // one block higher, top 11
  fill(world, -12, 12, -12, 12, GROUND_TOP + 3, GROUND_TOP + 4, blocks.LEAVES); // canopy
  const player = playerAt(0.5, 8.5, GROUND_TOP + 1);
  const manager = creatures.create();
  const murk = makeCreature('murk', 1, 0.5, 1.5);
  manager.list.push(murk);
  for (let i = 0; i < 2 * 60; i++) creatures.step(manager, world, player, 1 / 60, NIGHT, core.mulberry32(151));
  assert.ok(murk.z > 3.5, 'the murk got over the step: z = ' + murk.z);
  assert.strictEqual(murk.y, GROUND_TOP + 1, 'feet on the higher floor');
});

test('creatures spawn on the ground, never on trees', () => {
  const world = makeWorld();
  fill(world, -40, 40, -40, 40, 0, GROUND_TOP - 1, blocks.STONE); // floor, top 10
  fill(world, -40, 40, -40, 40, GROUND_TOP + 3, GROUND_TOP + 4, blocks.LEAVES); // canopy with room below
  fill(world, 20, 20, 20, 20, GROUND_TOP, GROUND_TOP + 2, blocks.WOOD); // trunk through the canopy
  const player = playerAt(0.5, 0.5);
  const manager = creatures.create();
  const rand = core.mulberry32(161);
  for (let i = 0; i < 4000; i++) creatures.trySpawn(manager, world, player, NIGHT, rand, 1 / 60);
  assert.ok(manager.list.length > 0, 'creatures spawn under a canopy with room below');
  for (const c of manager.list) {
    const below = world.getBlock(Math.floor(c.x), c.y - 1, Math.floor(c.z));
    assert.ok(below !== blocks.LEAVES && below !== blocks.WOOD, 'spawned on a tree');
    assert.strictEqual(c.y, GROUND_TOP, 'spawned on the floor');
  }
});

test('land creatures never walk into water', () => {
  const world = flatWorld();
  fill(world, -10, 10, 4, 5, GROUND_TOP, GROUND_TOP, blocks.WATER);
  const player = playerAt(0.5, 7.5);
  const manager = creatures.create();
  const murk = makeCreature('murk', 1, 0.5, 2.5);
  manager.list.push(murk);
  for (let i = 0; i < 3 * 60; i++) creatures.step(manager, world, player, 1 / 60, NIGHT, core.mulberry32(91));
  assert.ok(murk.z + 0.3 < 4, 'the murk stopped at the water edge: z = ' + murk.z);
});

test('an animal flees after a hit and returns to wander', () => {
  const world = flatWorld();
  const player = playerAt(0.5, 0.5);
  const manager = creatures.create();
  const cow = makeCreature('cow', 1, 5.5, 0.5);
  manager.list.push(cow);

  // The hit, applied as Part 13 applies it.
  cow.state = 'flee';
  cow.stateTimer = items.ANIMAL_FLEE_TIME;
  const rand = core.mulberry32(101);
  creatures.step(manager, world, player, 1, DAY, rand);
  near(cow.x, 5.5 + creatures.ANIMAL_FLEE_SPEED, 0.02, 'ran away from the player');
  assert.strictEqual(cow.state, 'flee');
  for (let i = 0; i < 30; i++) creatures.step(manager, world, player, 1 / 60, DAY, rand);
  assert.strictEqual(cow.state, 'flee', 'still fleeing while the timer runs');
  for (let i = 0; i < 120; i++) creatures.step(manager, world, player, 1 / 60, DAY, rand);
  assert.strictEqual(cow.state, 'wander', 'back to wandering after the flee time');
});

test('animals alternate wander and graze, standing still while grazing', () => {
  const world = flatWorld();
  const player = playerAt(0.5, 0.5);
  const manager = creatures.create();
  const cow = makeCreature('cow', 1, 10.5, 0.5, { dirTimer: 0.01 });
  manager.list.push(cow);
  const rand = core.mulberry32(111);
  creatures.step(manager, world, player, 0.1, DAY, rand);
  assert.strictEqual(cow.state, 'graze');
  assert.ok(cow.stateTimer >= 1 && cow.stateTimer <= 3, 'graze time ' + cow.stateTimer);
  const x = cow.x;
  const z = cow.z;
  creatures.step(manager, world, player, 0.5, DAY, rand);
  assert.strictEqual(cow.x, x, 'stands still while grazing');
  assert.strictEqual(cow.z, z);
  assert.strictEqual(cow.walkPhase, 0);
  for (let i = 0; i < 240; i++) creatures.step(manager, world, player, 1 / 60, DAY, rand);
  assert.strictEqual(cow.state, 'wander', 'wanders again after grazing');
});

test('the same inputs give the same result', () => {
  function run(seed) {
    const world = flatWorld();
    const player = playerAt(0.5, 0.5);
    const manager = creatures.create();
    const rand = core.mulberry32(seed);
    for (let i = 0; i < 600; i++) { // 10 s of night
      creatures.trySpawn(manager, world, player, NIGHT, rand, 1 / 60);
      creatures.step(manager, world, player, 1 / 60, NIGHT, rand);
    }
    for (let i = 0; i < 300; i++) { // 5 s of day: murks fade, animals stay
      creatures.trySpawn(manager, world, player, DAY, rand, 1 / 60);
      creatures.step(manager, world, player, 1 / 60, DAY, rand);
    }
    return manager;
  }
  const a = run(1234);
  const b = run(1234);
  assert.deepStrictEqual(a.list, b.list);
  assert.strictEqual(a.nextId, b.nextId);
  assert.strictEqual(a.murkTimer, b.murkTimer);
  assert.strictEqual(a.animalTimer, b.animalTimer);
  assert.ok(a.list.length > 0, 'the run actually produced creatures');
});

test('one big step resolves like several small ones', () => {
  function chase(framing) {
    const world = flatWorld();
    const player = playerAt(0.5, 0.5);
    const manager = creatures.create();
    const murk = makeCreature('murk', 1, 10.5, 0.5);
    manager.list.push(murk);
    const rand = core.mulberry32(7);
    if (framing === 'big') {
      creatures.step(manager, world, player, 1, NIGHT, rand);
    } else {
      for (let i = 0; i < 60; i++) creatures.step(manager, world, player, 1 / 60, NIGHT, rand);
    }
    return murk;
  }
  const big = chase('big');
  const small = chase('small');
  near(big.x, small.x, 1e-6, 'x');
  near(big.z, small.z, 1e-6, 'z');
  near(big.y, small.y, 1e-9, 'y');
  near(big.walkPhase, small.walkPhase, 1e-6, 'walkPhase');
  near(distXZ(big.x, big.z, 0.5, 0.5), 10 - creatures.MURK_CHASE_SPEED, 0.01, 'closed distance');

  // Falling resolves the same way in both framings.
  function fall(framing) {
    const world = flatWorld();
    const player = playerAt(0.5, 0.5);
    const manager = creatures.create();
    const cow = makeCreature('cow', 1, 5.5, 0.5, { state: 'graze', stateTimer: 100, y: GROUND_TOP + 3 });
    manager.list.push(cow);
    world.set(5, GROUND_TOP - 1, 0, blocks.AIR);
    if (framing === 'big') {
      creatures.step(manager, world, player, 1, DAY, core.mulberry32(8));
    } else {
      for (let i = 0; i < 60; i++) creatures.step(manager, world, player, 1 / 60, DAY, core.mulberry32(8));
    }
    return cow;
  }
  near(fall('big').y, fall('small').y, 1e-9, 'fell height');
});