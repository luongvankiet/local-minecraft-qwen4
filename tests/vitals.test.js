'use strict';
const test = require('node:test');
const assert = require('node:assert');

require('../src/core.js');
require('../src/blocks.js');
require('../src/items.js');
require('../src/creatures.js');
require('../src/physics.js');

// src/creatures.js is a shell in this tree; the stand-in carries only
// sizeOf, the one method Part 13 may call, with the contract values.
if (!globalThis.VX.creatures) {
  globalThis.VX.creatures = {
    sizeOf(kind) {
      if (kind === 'murk') return { width: 0.6, height: 0.95 };
      if (kind === 'cow') return { width: 0.6, height: 1.4 };
      if (kind === 'pig') return { width: 0.6, height: 1.1 };
      return null;
    }
  };
}

require('../src/vitals.js');

const VX = globalThis.VX;
const blocks = VX.blocks;
const items = VX.items;
const physics = VX.physics;
const vitals = VX.vitals;

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, a + ' !~= ' + b);

function creature(kind, x, y, z, health) {
  return {
    id: 1, kind, x, y, z, yaw: 0,
    health, state: 'wander', stateTimer: 0, dirTimer: 0,
    walkPhase: 0, hitTimer: 0, flashTimer: 0, vocalTimer: 0
  };
}

test('create starts at full health and alive', () => {
  const v = vitals.create();
  assert.strictEqual(v.health, items.MAX_HEALTH);
  assert.deepStrictEqual(v, { health: 20, sinceHit: 0, regenTimer: 0, dead: false });
});

test('health comes back one point every four seconds after ten quiet seconds', () => {
  const v = vitals.create();
  v.health = 10;
  for (let i = 0; i < 9; i++) vitals.update(v, 1);
  assert.strictEqual(v.health, 10);
  assert.strictEqual(v.regenTimer, 0);
  vitals.update(v, 1);
  assert.strictEqual(v.sinceHit, 10);
  assert.strictEqual(v.regenTimer, 1);
  assert.strictEqual(v.health, 10);
  for (let i = 0; i < 3; i++) vitals.update(v, 1);
  assert.strictEqual(v.health, 11);
  assert.strictEqual(v.regenTimer, 0);
  for (let i = 0; i < 4; i++) vitals.update(v, 1);
  assert.strictEqual(v.health, 12);
});

test('a long quiet step gives one point, and just short of the delay gives none', () => {
  const v = vitals.create();
  v.health = 10;
  vitals.update(v, 10);
  assert.strictEqual(v.health, 11);
  assert.strictEqual(v.regenTimer, 0);
  const w = vitals.create();
  w.health = 10;
  w.sinceHit = 0;
  vitals.update(w, 9.999);
  assert.strictEqual(w.health, 10);
  assert.strictEqual(w.regenTimer, 0);
});

test('regen stops at the maximum', () => {
  const v = vitals.create();
  v.health = 19;
  vitals.update(v, 14);
  assert.strictEqual(v.health, 20);
  vitals.update(v, 20);
  assert.strictEqual(v.health, 20);
  assert.strictEqual(v.regenTimer, 0);
});

test('a dead player does not regen', () => {
  const v = vitals.create();
  v.health = 5;
  v.dead = true;
  vitals.update(v, 60);
  assert.strictEqual(v.health, 5);
  assert.strictEqual(v.regenTimer, 0);
});

test('a hit restarts the quiet clock', () => {
  const player = physics.createPlayer(0, 20, 0);
  const v = vitals.create();
  v.health = 15;
  for (let i = 0; i < 12; i++) vitals.update(v, 1);
  assert.strictEqual(v.regenTimer, 3);
  assert.strictEqual(v.health, 15);
  vitals.hitPlayer(v, player, 3, 5, 0);
  assert.strictEqual(v.health, 12);
  assert.strictEqual(v.sinceHit, 0);
  assert.strictEqual(v.regenTimer, 0);
  for (let i = 0; i < 12; i++) vitals.update(v, 1);
  assert.strictEqual(v.regenTimer, 3);
  assert.strictEqual(v.health, 12);
});

test('the pause between murk hits is the shared 0.8 s', () => {
  assert.strictEqual(items.MURK_HIT_PAUSE, 0.8);
});

test('hitPlayer takes health down and the killing hit reports the fall', () => {
  const player = physics.createPlayer(0, 20, 0);
  const v = vitals.create();
  assert.strictEqual(vitals.hitPlayer(v, player, items.MURK_DAMAGE, 5, 0), false);
  assert.strictEqual(v.health, 17);
  assert.strictEqual(v.dead, false);
  assert.strictEqual(vitals.hitPlayer(v, player, 17, 5, 0), true);
  assert.strictEqual(v.health, 0);
  assert.strictEqual(v.dead, true);
  vitals.hitPlayer(v, player, 3, 5, 0);
  assert.strictEqual(v.health, 0);
});

test('hitPlayer knocks the player away from the source', () => {
  const v = vitals.create();
  const p = physics.createPlayer(0, 20, 0);
  vitals.hitPlayer(v, p, 3, 2, 0);
  close(p.vx, -4.5);
  close(p.vz, 0);
  close(p.vy, 3.0);
  const q = physics.createPlayer(0, 20, 0);
  vitals.hitPlayer(v, q, 3, 3, 4);
  close(q.vx, -2.7);
  close(q.vz, -3.6);
  close(q.vy, 3.0);
  const r = physics.createPlayer(0, 20, 0);
  vitals.hitPlayer(v, r, 3, 0, -2);
  close(r.vx, 0);
  close(r.vz, 4.5);
});

test('a hit from the player position leaves the velocities alone', () => {
  const player = physics.createPlayer(0, 20, 0);
  player.vx = 1;
  player.vy = 2;
  player.vz = 3;
  const v = vitals.create();
  vitals.hitPlayer(v, player, 3, 0, 0);
  assert.strictEqual(player.vx, 1);
  assert.strictEqual(player.vy, 2);
  assert.strictEqual(player.vz, 3);
  assert.strictEqual(v.health, 17);
});

test('hits do one damage by hand and three or five by tool tier', () => {
  const player = physics.createPlayer(0, 20, 0);
  for (const id of [items.WOOD_AXE, items.WOOD_PICK, items.WOOD_SHOVEL]) {
    const c = creature('murk', 2, 20, 0, items.MURK_HEALTH);
    const res = vitals.hitCreature(c, id, player);
    assert.strictEqual(res.damage, 3);
    assert.strictEqual(res.tool, id);
    assert.strictEqual(c.health, items.MURK_HEALTH - 3);
  }
  for (const id of [items.STONE_AXE, items.STONE_PICK, items.STONE_SHOVEL]) {
    const c = creature('murk', 2, 20, 0, items.MURK_HEALTH);
    const res = vitals.hitCreature(c, id, player);
    assert.strictEqual(res.damage, 5);
    assert.strictEqual(res.tool, id);
    assert.strictEqual(c.health, items.MURK_HEALTH - 5);
  }
  const hand = creature('murk', 2, 20, 0, items.MURK_HEALTH);
  const res = vitals.hitCreature(hand, null, player);
  assert.strictEqual(res.damage, 1);
  assert.strictEqual(res.tool, null);
  assert.strictEqual(hand.health, items.MURK_HEALTH - 1);
  for (const id of [items.STICK, items.BEEF, blocks.WOOD]) {
    const c = creature('murk', 2, 20, 0, items.MURK_HEALTH);
    const r = vitals.hitCreature(c, id, player);
    assert.strictEqual(r.damage, 1);
    assert.strictEqual(r.tool, null);
  }
});

test('a murk has ten health and drops nothing', () => {
  assert.strictEqual(items.MURK_HEALTH, 10);
  const player = physics.createPlayer(0, 20, 0);
  const c = creature('murk', 2, 20, 0, items.MURK_HEALTH);
  for (let i = 0; i < 9; i++) {
    assert.strictEqual(vitals.hitCreature(c, null, player).died, false);
  }
  assert.strictEqual(c.health, 1);
  const last = vitals.hitCreature(c, null, player);
  assert.strictEqual(last.died, true);
  assert.strictEqual(c.health, 0);
  assert.deepStrictEqual(last.drops, []);
});

test('wood tools kill a murk in four hits and stone in two', () => {
  const player = physics.createPlayer(0, 20, 0);
  const wood = creature('murk', 2, 20, 0, items.MURK_HEALTH);
  for (let i = 0; i < 3; i++) vitals.hitCreature(wood, items.WOOD_AXE, player);
  assert.strictEqual(wood.health, 1);
  assert.strictEqual(vitals.hitCreature(wood, items.WOOD_AXE, player).died, true);
  const stone = creature('murk', 2, 20, 0, items.MURK_HEALTH);
  vitals.hitCreature(stone, items.STONE_PICK, player);
  assert.strictEqual(stone.health, 5);
  assert.strictEqual(vitals.hitCreature(stone, items.STONE_PICK, player).died, true);
});

test('a surviving murk flashes and is knocked back but does not flee', () => {
  const player = physics.createPlayer(0, 20, 0);
  const c = creature('murk', 2, 20, 0, items.MURK_HEALTH);
  c.state = 'chase';
  const res = vitals.hitCreature(c, null, player);
  assert.strictEqual(res.died, false);
  assert.strictEqual(c.flashTimer, 0.25);
  close(c.x, 2.35);
  assert.strictEqual(c.z, 0);
  assert.strictEqual(c.y, 20);
  assert.strictEqual(c.state, 'chase');
  assert.strictEqual(c.stateTimer, 0);
});

test('a cow has eight health, drops two beef and flees when hit', () => {
  assert.strictEqual(items.COW_HEALTH, 8);
  assert.strictEqual(items.ANIMAL_FLEE_TIME, 3);
  const player = physics.createPlayer(0, 20, 0);
  const c = creature('cow', 2, 20, 0, items.COW_HEALTH);
  const res = vitals.hitCreature(c, items.STONE_PICK, player);
  assert.strictEqual(res.died, false);
  assert.strictEqual(c.health, 3);
  assert.strictEqual(c.state, 'flee');
  assert.strictEqual(c.stateTimer, 3);
  const last = vitals.hitCreature(c, items.STONE_PICK, player);
  assert.strictEqual(last.died, true);
  assert.deepStrictEqual(last.drops, [{ item: items.BEEF, count: 2 }]);
  assert.strictEqual(c.state, 'flee');
});

test('a pig has five health and drops one pork', () => {
  assert.strictEqual(items.PIG_HEALTH, 5);
  const player = physics.createPlayer(0, 20, 0);
  const c = creature('pig', 2, 20, 0, items.PIG_HEALTH);
  const res = vitals.hitCreature(c, items.WOOD_AXE, player);
  assert.strictEqual(res.died, false);
  assert.strictEqual(c.health, 2);
  assert.strictEqual(c.state, 'flee');
  const last = vitals.hitCreature(c, items.WOOD_AXE, player);
  assert.strictEqual(last.died, true);
  assert.deepStrictEqual(last.drops, [{ item: items.PORK, count: 1 }]);
  const stone = creature('pig', 2, 20, 0, items.PIG_HEALTH);
  assert.strictEqual(vitals.hitCreature(stone, items.STONE_PICK, player).died, true);
  const hand = creature('pig', 2, 20, 0, items.PIG_HEALTH);
  for (let i = 0; i < 4; i++) vitals.hitCreature(hand, null, player);
  assert.strictEqual(hand.health, 1);
  assert.strictEqual(vitals.hitCreature(hand, null, player).died, true);
});

test('a killing blow does not set flee', () => {
  const player = physics.createPlayer(0, 20, 0);
  const c = creature('pig', 2, 20, 0, items.PIG_HEALTH);
  const res = vitals.hitCreature(c, items.STONE_PICK, player);
  assert.strictEqual(res.died, true);
  assert.strictEqual(c.state, 'wander');
  assert.strictEqual(c.stateTimer, 0);
});

test('creatureInCrosshair finds nothing on an empty list', () => {
  const player = physics.createPlayer(0, 20, 0);
  assert.strictEqual(vitals.creatureInCrosshair([], player), null);
});

test('creatureInCrosshair picks the nearest of two creatures', () => {
  const player = physics.createPlayer(0, 20, 0);
  const near = creature('murk', 0, 21, -2, 10);
  const far = creature('cow', 0, 21, -4, 8);
  assert.strictEqual(vitals.creatureInCrosshair([far, near], player), near);
  assert.strictEqual(vitals.creatureInCrosshair([near, far], player), near);
});

test('creatures behind the player or off the view line are ignored', () => {
  const player = physics.createPlayer(0, 20, 0);
  const behind = creature('murk', 0, 21, 2, 10);
  assert.strictEqual(vitals.creatureInCrosshair([behind], player), null);
  const side = creature('cow', 2, 21, -2, 8);
  assert.strictEqual(vitals.creatureInCrosshair([side], player), null);
});

test('creatureInCrosshair follows the yaw', () => {
  const player = physics.createPlayer(0, 20, 0);
  player.yaw = Math.PI / 2;
  const west = creature('murk', -2, 21, 0, 10);
  const east = creature('murk', 2, 21, 0, 10);
  assert.strictEqual(vitals.creatureInCrosshair([east], player), null);
  assert.strictEqual(vitals.creatureInCrosshair([west], player), west);
});

test('creatureInCrosshair follows the pitch', () => {
  const player = physics.createPlayer(0, 20, 0);
  const low = creature('murk', 0, 20, -2, 10);
  assert.strictEqual(vitals.creatureInCrosshair([low], player), null);
  player.pitch = -0.5;
  assert.strictEqual(vitals.creatureInCrosshair([low], player), low);
});

test('creatureInCrosshair respects the distance limit', () => {
  const player = physics.createPlayer(0, 20, 0);
  const near = creature('murk', 0, 21, -4.9, 10);
  const inside = creature('murk', 0, 21, -5.299999, 10);
  const outside = creature('murk', 0, 21, -5.300001, 10);
  assert.strictEqual(vitals.creatureInCrosshair([near], player), near);
  assert.strictEqual(vitals.creatureInCrosshair([inside], player), inside);
  assert.strictEqual(vitals.creatureInCrosshair([outside], player), null);
});

test('a creature past the aimed block is not in the crosshair', () => {
  const player = physics.createPlayer(0, 20, 0);
  const before = creature('murk', 0, 21, -2, 10);
  const after = creature('murk', 0, 21, -4, 10);
  assert.strictEqual(vitals.creatureInCrosshair([before], player, 3), before);
  assert.strictEqual(vitals.creatureInCrosshair([after], player, 3), null);
});

test('canEat accepts only food slots', () => {
  const inv = { slots: new Array(36).fill(null) };
  inv.slots[0] = { item: items.BEEF, count: 2, wear: null };
  inv.slots[1] = { item: items.PORK, count: 1, wear: null };
  inv.slots[2] = { item: items.WOOD_AXE, count: 1, wear: 60 };
  inv.slots[3] = { item: items.STICK, count: 5, wear: null };
  inv.slots[4] = { item: blocks.WOOD, count: 9, wear: null };
  assert.strictEqual(vitals.canEat(inv, 0), true);
  assert.strictEqual(vitals.canEat(inv, 1), true);
  assert.strictEqual(vitals.canEat(inv, 2), false);
  assert.strictEqual(vitals.canEat(inv, 3), false);
  assert.strictEqual(vitals.canEat(inv, 4), false);
  assert.strictEqual(vitals.canEat(inv, 5), false);
  assert.strictEqual(vitals.canEat(inv, -1), false);
  assert.strictEqual(vitals.canEat(inv, 36), false);
});

test('eating gives six health back, never above twenty', () => {
  assert.strictEqual(items.FOOD_HEAL, 6);
  const v = vitals.create();
  v.health = 10;
  vitals.eat(v);
  assert.strictEqual(v.health, 16);
  v.health = 16;
  vitals.eat(v);
  assert.strictEqual(v.health, 20);
  vitals.eat(v);
  assert.strictEqual(v.health, 20);
});

test('respawn restores full health after the fall', () => {
  const player = physics.createPlayer(0, 20, 0);
  const v = vitals.create();
  assert.strictEqual(vitals.hitPlayer(v, player, 20, 5, 0), true);
  assert.strictEqual(v.dead, true);
  assert.strictEqual(v.health, 0);
  vitals.respawn(v);
  assert.deepStrictEqual(v, { health: 20, sinceHit: 0, regenTimer: 0, dead: false });
});