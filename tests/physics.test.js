'use strict';
const test = require('node:test');
const assert = require('node:assert');

require('../src/core.js');
require('../src/blocks.js');
require('../src/physics.js');
const core = globalThis.VX.core;
const physics = globalThis.VX.physics;

const half = core.PLAYER.width / 2;

function idleInput() {
  return { forward: false, back: false, left: false, right: false, jump: false, sprint: false };
}

// Solid stone below topY, air above; y outside 0..63 is air.
function flatWorld(topY) {
  return {
    getBlock(x, y, z) {
      if (y < 0 || y >= core.WORLD_HEIGHT) return 0;
      return y < topY ? 3 : 0;
    }
  };
}

// A pool: stone below y = 10, water filled up to y = 12, and a bank at
// x >= 5 whose top sits at bankTop. Mirrors the climbing probe.
function poolWorld(bankTop) {
  return {
    getBlock(x, y, z) {
      if (y < 0 || y >= core.WORLD_HEIGHT) return 0;
      if (y < 10) return 3;
      if (x >= 5) return y < bankTop ? 3 : 0;
      return y < 12 ? 9 : 0;
    }
  };
}

test('createPlayer returns the shared player shape', () => {
  const p = physics.createPlayer(1, 2, 3);
  assert.strictEqual(p.x, 1);
  assert.strictEqual(p.y, 2);
  assert.strictEqual(p.z, 3);
  assert.strictEqual(p.vx, 0);
  assert.strictEqual(p.vy, 0);
  assert.strictEqual(p.vz, 0);
  assert.strictEqual(p.yaw, 0);
  assert.strictEqual(p.pitch, 0);
  assert.strictEqual(p.onGround, false);
  assert.strictEqual(p.inWater, false);
  assert.strictEqual(p.flying, false);
});

test('player falls and lands on a flat world', () => {
  const world = flatWorld(20);
  const p = physics.createPlayer(0.5, 25, 0.5);
  const idle = idleInput();
  let minY = p.y;
  for (let i = 0; i < 300; i++) {
    physics.step(p, world, 1 / 60, idle);
    if (p.y < minY) minY = p.y;
  }
  assert.strictEqual(p.y, 20);
  assert.strictEqual(p.vy, 0);
  assert.strictEqual(p.onGround, true);
  assert.strictEqual(p.inWater, false);
  assert.ok(minY >= 20, 'never sank below the ground');
});

test('jump apex clears one block but not two', () => {
  const world = flatWorld(20);
  const p = physics.createPlayer(0.5, 20, 0.5);
  const jump = idleInput();
  jump.jump = true;
  let apex = p.y;
  for (let i = 0; i < 180; i++) {
    physics.step(p, world, 1 / 60, jump);
    if (p.y > apex) apex = p.y;
  }
  // A one-block step on the surface has its top at y = 21, a two-block step at y = 22.
  assert.ok(apex > 21, 'apex ' + apex + ' clears one block');
  assert.ok(apex < 22, 'apex ' + apex + ' does not clear two blocks');
});

test('walking into a wall stops', () => {
  const world = {
    getBlock(x, y, z) {
      if (y < 0 || y >= core.WORLD_HEIGHT) return 0;
      if (y < 20) return 3;
      if (x === 2 && y < 22) return 3;
      return 0;
    }
  };
  const p = physics.createPlayer(0.5, 20, 0.5);
  p.yaw = -Math.PI / 2;
  const input = idleInput();
  input.forward = true;
  let maxX = p.x;
  for (let i = 0; i < 120; i++) {
    physics.step(p, world, 1 / 60, input);
    if (p.x > maxX) maxX = p.x;
  }
  assert.strictEqual(p.x, 2 - half);
  assert.strictEqual(p.vx, 0);
  assert.ok(maxX <= 2 - half, 'never passed through the wall');
});

test('sliding along a wall does not stick', () => {
  const world = {
    getBlock(x, y, z) {
      if (y < 0 || y >= core.WORLD_HEIGHT) return 0;
      if (y < 20) return 3;
      if (x === 2 && y < 22) return 3;
      return 0;
    }
  };
  const p = physics.createPlayer(1.5, 20, 0.5);
  p.yaw = -Math.PI / 2;
  const input = idleInput();
  input.forward = true;
  input.right = true;
  for (let i = 0; i < 120; i++) {
    physics.step(p, world, 1 / 60, input);
    assert.ok(p.x <= 2 - half, 'never passed through the wall');
  }
  assert.strictEqual(p.x, 2 - half);
  assert.ok(p.z > 5, 'slid along the wall, z = ' + p.z);
  assert.strictEqual(p.vx, 0);
});

test('walking diagonally into a wall slides along it at every position', () => {
  function runCase(solid, startX, startZ, yaw, along, staysOnSide) {
    const world = {
      getBlock(x, y, z) {
        if (y < 0 || y >= core.WORLD_HEIGHT) return 0;
        if (y <= 9) return 3;
        return solid(x, z) ? 3 : 0;
      }
    };
    const p = physics.createPlayer(startX, 10, startZ);
    p.yaw = yaw;
    const input = idleInput();
    input.forward = true;
    let base = 0;
    for (let i = 0; i < 240; i++) {
      physics.step(p, world, 1 / 60, input);
      assert.ok(staysOnSide(p), 'player crossed the wall face');
      if (i === 119) base = along(p);
    }
    assert.strictEqual(p.y, 10);
    assert.strictEqual(p.onGround, true);
    const slid = Math.abs(along(p) - base);
    assert.ok(Math.abs(slid - 6.364) < 0.2, 'slid ' + slid + ' instead of about 6.364');
  }
  for (let W = -16; W <= 16; W++) {
    runCase((x, z) => x >= W, W - 2.5, 0.5, -Math.PI / 4, (p) => p.z, (p) => p.x <= W - half + 1e-9);
    runCase((x, z) => x <= W, W + 3.5, 0.5, Math.PI / 4, (p) => p.z, (p) => p.x >= W + 1 + half - 1e-9);
    runCase((x, z) => z <= W, 0.5, W + 3.5, -Math.PI / 4, (p) => p.x, (p) => p.z >= W + 1 + half - 1e-9);
    runCase((x, z) => z >= W, 0.5, W - 2.5, Math.PI * 0.75, (p) => p.x, (p) => p.z <= W - half + 1e-9);
  }
});

test('walking off a ledge makes the player fall', () => {
  const world = {
    getBlock(x, y, z) {
      if (y < 0 || y >= core.WORLD_HEIGHT) return 0;
      if (y < 20 && x < 2) return 3;
      return 0;
    }
  };
  const p = physics.createPlayer(0.5, 20, 0.5);
  p.yaw = -Math.PI / 2;
  const input = idleInput();
  input.forward = true;
  for (let i = 0; i < 120; i++) {
    physics.step(p, world, 1 / 60, input);
  }
  assert.ok(p.y < 20);
  assert.strictEqual(p.onGround, false);
  assert.ok(p.vy < 0);
});

test('standing still neither jitters nor sinks', () => {
  const world = flatWorld(20);
  const p = physics.createPlayer(0.5, 20, 0.5);
  const idle = idleInput();
  physics.step(p, world, 1 / 60, idle);
  for (let i = 0; i < 120; i++) {
    physics.step(p, world, 1 / 60, idle);
    assert.strictEqual(p.x, 0.5);
    assert.strictEqual(p.y, 20);
    assert.strictEqual(p.z, 0.5);
    assert.strictEqual(p.vx, 0);
    assert.strictEqual(p.vy, 0);
    assert.strictEqual(p.onGround, true);
  }
});

test('water slows horizontal movement', () => {
  const world = {
    getBlock(x, y, z) {
      if (y < 0 || y >= core.WORLD_HEIGHT) return 0;
      if (y < 18) return 3;
      if (y <= 30) return 9;
      return 0;
    }
  };
  const input = idleInput();
  input.forward = true;
  const swim = physics.createPlayer(0.5, 19, 0.5);
  physics.step(swim, world, 1 / 60, input);
  assert.strictEqual(swim.inWater, true);
  assert.strictEqual(swim.vz, -2.2);
  assert.strictEqual(swim.vx, 0);

  const sprint = idleInput();
  sprint.forward = true;
  sprint.sprint = true;
  const sprintSwim = physics.createPlayer(0.5, 19, 0.5);
  physics.step(sprintSwim, world, 1 / 60, sprint);
  assert.strictEqual(sprintSwim.vz, -2.2, 'sprint is ignored in water');

  const land = physics.createPlayer(0.5, 20, 0.5);
  for (let i = 0; i < 60; i++) physics.step(land, flatWorld(20), 1 / 60, input);
  const water = physics.createPlayer(0.5, 19, 0.5);
  for (let i = 0; i < 60; i++) physics.step(water, world, 1 / 60, input);
  const landDist = 0.5 - land.z;
  const waterDist = 0.5 - water.z;
  assert.ok(waterDist < landDist, 'water ' + waterDist + ' < land ' + landDist);
  assert.ok(Math.abs(waterDist - 2.2) < 1e-9);
  assert.ok(Math.abs(landDist - 4.5) < 1e-9);
});

function swimHold() {
  const input = idleInput();
  input.forward = true;
  input.jump = true;
  return input;
}

test('swimming into a bank level with the water climbs out', () => {
  const world = poolWorld(12);
  const p = physics.createPlayer(3.5, 10.0, 0.5);
  p.yaw = -Math.PI / 2;
  const hold = swimHold();
  for (let i = 0; i < 240; i++) physics.step(p, world, 1 / 60, hold);
  const none = idleInput();
  for (let i = 0; i < 60; i++) physics.step(p, world, 1 / 60, none);
  assert.ok(p.x > 5.3, 'ends past the bank edge, x = ' + p.x);
  assert.ok(Math.abs(p.y - 12) < 0.01, 'stands at the water top, y = ' + p.y);
  assert.strictEqual(p.onGround, true);
});

test('swimming into a bank one block above the water climbs out', () => {
  const world = poolWorld(13);
  const p = physics.createPlayer(3.5, 10.0, 0.5);
  p.yaw = -Math.PI / 2;
  const hold = swimHold();
  for (let i = 0; i < 240; i++) physics.step(p, world, 1 / 60, hold);
  const none = idleInput();
  for (let i = 0; i < 60; i++) physics.step(p, world, 1 / 60, none);
  assert.ok(p.x > 5.3, 'ends past the bank edge, x = ' + p.x);
  assert.ok(Math.abs(p.y - 13) < 0.01, 'stands on the bank, y = ' + p.y);
  assert.strictEqual(p.onGround, true);
});

test('a bank two blocks above the water stays out of reach', () => {
  const world = poolWorld(14);
  const p = physics.createPlayer(3.5, 10.0, 0.5);
  p.yaw = -Math.PI / 2;
  const hold = swimHold();
  let top = p.y;
  for (let i = 0; i < 240; i++) {
    physics.step(p, world, 1 / 60, hold);
    if (p.y > top) top = p.y;
  }
  const none = idleInput();
  for (let i = 0; i < 60; i++) physics.step(p, world, 1 / 60, none);
  assert.ok(top < 14, 'feet never reach the bank top, top = ' + top);
  assert.ok(!(p.x > 5.3 && Math.abs(p.y - 14) < 0.01 && p.onGround), 'does not end up standing on the bank');
});

test('holding jump in open water bobs at the surface', () => {
  const world = {
    getBlock(x, y, z) {
      if (y < 0 || y >= core.WORLD_HEIGHT) return 0;
      if (y < 10) return 3;
      return y < 12 ? 9 : 0;
    }
  };
  const p = physics.createPlayer(1.5, 10.5, 0.5);
  const jump = idleInput();
  jump.jump = true;
  let top = p.y;
  for (let i = 0; i < 300; i++) {
    physics.step(p, world, 1 / 60, jump);
    if (p.y > top) top = p.y;
  }
  assert.ok(top >= 12, 'bobs up to the surface, top = ' + top);
  assert.ok(top <= 12.6, 'never launched out of the water, top = ' + top);
});

test('flying moves at fly speed and ignores gravity', () => {
  const world = flatWorld(20);
  const p = physics.createPlayer(0.5, 30, 0.5);
  p.flying = true;
  const up = idleInput();
  up.jump = true;
  physics.step(p, world, 1 / 60, up);
  assert.strictEqual(p.vy, 10);
  physics.step(p, world, 1 / 60, idleInput());
  assert.strictEqual(p.vy, 0);
  const down = idleInput();
  down.sprint = true;
  physics.step(p, world, 1 / 60, down);
  assert.strictEqual(p.vy, -10);
});

test('step with dt <= 0 does nothing', () => {
  const world = flatWorld(20);
  const p = physics.createPlayer(0.5, 25, 0.5);
  const before = Object.assign({}, p);
  const input = idleInput();
  input.forward = true;
  physics.step(p, world, 0, input);
  physics.step(p, world, -1, input);
  assert.deepStrictEqual(p, before);
});

test('dt above 1/30 splits into substeps matching repeated small steps', () => {
  const world = flatWorld(20);
  const input = idleInput();
  input.forward = true;
  const split = physics.createPlayer(0.5, 20, 0.5);
  physics.step(split, world, 2 / 30, input);
  const small = physics.createPlayer(0.5, 20, 0.5);
  physics.step(small, world, 1 / 30, input);
  physics.step(small, world, 1 / 30, input);
  assert.deepStrictEqual(split, small);
});

test('raycast straight down hits the top face with normal (0, 1, 0)', () => {
  const world = flatWorld(20);
  const p = physics.createPlayer(0.5, 20, 0.5);
  p.pitch = -Math.PI / 2;
  const hit = physics.raycast(world, p);
  assert.ok(hit !== null);
  assert.strictEqual(hit.x, 0);
  assert.strictEqual(hit.y, 19);
  assert.strictEqual(hit.z, 0);
  assert.strictEqual(hit.nx, 0);
  assert.strictEqual(hit.ny, 1);
  assert.strictEqual(hit.nz, 0);
});

test('raycast through water skips it', () => {
  const world = {
    getBlock(x, y, z) {
      if (y < 0 || y >= core.WORLD_HEIGHT) return 0;
      if (y === 20) return 9;
      if (y < 20) return 3;
      return 0;
    }
  };
  const p = physics.createPlayer(0.5, 21, 0.5);
  p.pitch = -Math.PI / 2;
  const hit = physics.raycast(world, p);
  assert.ok(hit !== null);
  assert.strictEqual(hit.y, 19);
  assert.strictEqual(hit.ny, 1);
});

test('raycast hits the face entered and returns null beyond maxDist', () => {
  const world = {
    getBlock(x, y, z) {
      if (y < 0 || y >= core.WORLD_HEIGHT) return 0;
      if (y < 20) return 3;
      if (x === 2 && y < 22) return 3;
      return 0;
    }
  };
  const p = physics.createPlayer(0.5, 20, 0.5);
  p.yaw = -Math.PI / 2;
  const hit = physics.raycast(world, p);
  assert.ok(hit !== null);
  assert.strictEqual(hit.x, 2);
  assert.strictEqual(hit.y, 21);
  assert.strictEqual(hit.nx, -1);
  assert.strictEqual(hit.ny, 0);
  assert.strictEqual(hit.nz, 0);

  const air = { getBlock() { return 0; } };
  assert.strictEqual(physics.raycast(air, p), null);
  assert.strictEqual(physics.raycast(air, p, 50), null);
});

test('raycast starting inside a block returns it with a zero normal', () => {
  const world = {
    getBlock(x, y, z) {
      return y >= 0 && y < core.WORLD_HEIGHT ? 3 : 0;
    }
  };
  const p = physics.createPlayer(0.5, 20, 0.5);
  const hit = physics.raycast(world, p);
  assert.ok(hit !== null);
  assert.deepStrictEqual(hit, { x: 0, y: 21, z: 0, nx: 0, ny: 0, nz: 0 });
});