'use strict';
const test = require('node:test');
const assert = require('node:assert');

require('../src/core.js');
require('../src/blocks.js');
require('../src/items.js');
require('../src/harvest.js');
const blocks = globalThis.VX.blocks;
const items = globalThis.VX.items;
const harvest = globalThis.VX.harvest;

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, a + ' !~= ' + b);

// src/inventory.js is an empty shell in this tree, so the wear tests use this
// stand-in, which follows the Part 7 wearTool rule.
function makeToolInv(itemId) {
  const slots = new Array(36).fill(null);
  slots[0] = { item: itemId, count: 1, wear: items.get(itemId).tool.wear };
  return { slots };
}

function wearTool(inv, slot) {
  const s = inv.slots[slot];
  if (!s) return false;
  const it = items.get(s.item);
  if (!it || it.kind !== 'tool') return false;
  s.wear -= 1;
  if (s.wear === 0) {
    inv.slots[slot] = null;
    return true;
  }
  return false;
}

test('canHarvest is true for every harvestable block and false otherwise', () => {
  for (const id of [blocks.GRASS, blocks.DIRT, blocks.STONE, blocks.SAND, blocks.GRAVEL,
                    blocks.WOOD, blocks.LEAVES, blocks.SNOW, blocks.PLANKS, blocks.WORKBENCH]) {
    assert.strictEqual(harvest.canHarvest(id), true);
  }
  assert.strictEqual(harvest.canHarvest(blocks.AIR), false);
  assert.strictEqual(harvest.canHarvest(blocks.WATER), false);
  assert.strictEqual(harvest.canHarvest(items.STICK), false);
  assert.strictEqual(harvest.canHarvest(99), false);
  assert.strictEqual(harvest.canHarvest(-1), false);
});

test('hand times match the goals for every harvestable block', () => {
  close(harvest.timeFor(blocks.LEAVES, null), 0.4);
  close(harvest.timeFor(blocks.SNOW, null), 0.6);
  close(harvest.timeFor(blocks.SAND, null), 0.9);
  close(harvest.timeFor(blocks.GRASS, null), 1.0);
  close(harvest.timeFor(blocks.DIRT, null), 1.0);
  close(harvest.timeFor(blocks.GRAVEL, null), 1.2);
  close(harvest.timeFor(blocks.PLANKS, null), 2.4);
  close(harvest.timeFor(blocks.WORKBENCH, null), 2.4);
  close(harvest.timeFor(blocks.WOOD, null), 3.0);
  close(harvest.timeFor(blocks.STONE, null), 7.0);
  assert.strictEqual(harvest.timeFor(blocks.WATER, null), null);
  assert.strictEqual(harvest.timeFor(blocks.AIR, null), null);
  assert.strictEqual(harvest.timeFor(items.STICK, null), null);
});

test('wood tools are three times faster on their blocks and stone tools six', () => {
  close(harvest.timeFor(blocks.WOOD, items.WOOD_AXE), 3.0 / 3);
  close(harvest.timeFor(blocks.PLANKS, items.WOOD_AXE), 2.4 / 3);
  close(harvest.timeFor(blocks.WORKBENCH, items.WOOD_AXE), 2.4 / 3);
  close(harvest.timeFor(blocks.LEAVES, items.WOOD_AXE), 0.4 / 3);
  close(harvest.timeFor(blocks.WOOD, items.STONE_AXE), 3.0 / 6);
  close(harvest.timeFor(blocks.PLANKS, items.STONE_AXE), 2.4 / 6);
  close(harvest.timeFor(blocks.WORKBENCH, items.STONE_AXE), 2.4 / 6);
  close(harvest.timeFor(blocks.LEAVES, items.STONE_AXE), 0.4 / 6);
  close(harvest.timeFor(blocks.GRASS, items.WOOD_SHOVEL), 1.0 / 3);
  close(harvest.timeFor(blocks.DIRT, items.WOOD_SHOVEL), 1.0 / 3);
  close(harvest.timeFor(blocks.SAND, items.WOOD_SHOVEL), 0.9 / 3);
  close(harvest.timeFor(blocks.GRAVEL, items.WOOD_SHOVEL), 1.2 / 3);
  close(harvest.timeFor(blocks.SNOW, items.WOOD_SHOVEL), 0.6 / 3);
  close(harvest.timeFor(blocks.GRASS, items.STONE_SHOVEL), 1.0 / 6);
  close(harvest.timeFor(blocks.DIRT, items.STONE_SHOVEL), 1.0 / 6);
  close(harvest.timeFor(blocks.SAND, items.STONE_SHOVEL), 0.9 / 6);
  close(harvest.timeFor(blocks.GRAVEL, items.STONE_SHOVEL), 1.2 / 6);
  close(harvest.timeFor(blocks.SNOW, items.STONE_SHOVEL), 0.6 / 6);
  close(harvest.timeFor(blocks.STONE, items.WOOD_PICK), 7.0 / 3);
  close(harvest.timeFor(blocks.STONE, items.STONE_PICK), 7.0 / 6);
});

test('a mismatched tool or item leaves the hand time in both tiers', () => {
  assert.strictEqual(harvest.timeFor(blocks.STONE, items.WOOD_AXE), 7.0);
  assert.strictEqual(harvest.timeFor(blocks.STONE, items.STONE_AXE), 7.0);
  assert.strictEqual(harvest.timeFor(blocks.STONE, items.WOOD_SHOVEL), 7.0);
  assert.strictEqual(harvest.timeFor(blocks.STONE, items.STONE_SHOVEL), 7.0);
  assert.strictEqual(harvest.timeFor(blocks.WOOD, items.WOOD_PICK), 3.0);
  assert.strictEqual(harvest.timeFor(blocks.WOOD, items.STONE_PICK), 3.0);
  assert.strictEqual(harvest.timeFor(blocks.WOOD, items.WOOD_SHOVEL), 3.0);
  assert.strictEqual(harvest.timeFor(blocks.WOOD, items.STONE_SHOVEL), 3.0);
  assert.strictEqual(harvest.timeFor(blocks.LEAVES, items.WOOD_PICK), 0.4);
  assert.strictEqual(harvest.timeFor(blocks.LEAVES, items.STONE_SHOVEL), 0.4);
  assert.strictEqual(harvest.timeFor(blocks.DIRT, items.WOOD_AXE), 1.0);
  assert.strictEqual(harvest.timeFor(blocks.DIRT, items.STONE_PICK), 1.0);
  assert.strictEqual(harvest.timeFor(blocks.WOOD, items.STICK), 3.0);
  assert.strictEqual(harvest.timeFor(blocks.STONE, items.BEEF), 7.0);
});

test('grass drops dirt and every other harvestable block drops itself', () => {
  assert.deepStrictEqual(harvest.drops(blocks.GRASS, 3, 10, -2), [{ item: blocks.DIRT, count: 1 }]);
  for (const id of [blocks.DIRT, blocks.STONE, blocks.SAND, blocks.GRAVEL, blocks.WOOD,
                    blocks.SNOW, blocks.PLANKS, blocks.WORKBENCH]) {
    assert.deepStrictEqual(harvest.drops(id, 1, 5, 1), [{ item: id, count: 1 }]);
  }
  assert.deepStrictEqual(harvest.drops(blocks.WATER, 1, 5, 1), []);
  assert.deepStrictEqual(harvest.drops(blocks.AIR, 1, 5, 1), []);
});

test('leaves drop one stick for every fifth position, repeatable', () => {
  let sticks = 0;
  const total = 500;
  for (let i = 0; i < total; i++) {
    const drops = harvest.drops(blocks.LEAVES, i, 20, -i);
    assert.deepStrictEqual(drops, harvest.drops(blocks.LEAVES, i, 20, -i), 'repeatable per position');
    if (drops.length === 1) {
      assert.deepStrictEqual(drops, [{ item: items.STICK, count: 1 }]);
      sticks++;
    } else {
      assert.deepStrictEqual(drops, []);
    }
  }
  assert.ok(sticks > total / 10 && sticks < total / 3, 'about one leaf block in five: ' + sticks);
});

test('drops are the item table drops unchanged', () => {
  const ids = [blocks.GRASS, blocks.DIRT, blocks.STONE, blocks.SAND, blocks.GRAVEL, blocks.WOOD,
               blocks.LEAVES, blocks.SNOW, blocks.PLANKS, blocks.WORKBENCH, blocks.WATER, blocks.AIR];
  for (const id of ids) {
    for (let i = 0; i < 20; i++) {
      assert.deepStrictEqual(harvest.drops(id, i, 30, -i), items.dropsFor(id, i, 30, -i));
    }
  }
});

test('createState is the harvesting state object', () => {
  assert.deepStrictEqual(harvest.createState(), { x: 0, y: 0, z: 0, progress: 0 });
});

test('startAt points at the block and starting over resets progress', () => {
  const state = harvest.createState();
  harvest.startAt(state, 4, 12, -3);
  assert.deepStrictEqual([state.x, state.y, state.z], [4, 12, -3]);
  assert.strictEqual(state.progress, 0);

  harvest.advance(state, 2.0, blocks.WOOD, null);
  assert.ok(state.progress > 0);

  // the aim moves to another block: Part 17 calls startAt again
  harvest.startAt(state, 5, 12, -3);
  assert.strictEqual(state.progress, 0);
  assert.deepStrictEqual([state.x, state.y, state.z], [5, 12, -3]);

  // the button is released and pressed again on the same block
  harvest.advance(state, 1.5, blocks.WOOD, null);
  harvest.startAt(state, 5, 12, -3);
  assert.strictEqual(state.progress, 0);

  const res = harvest.advance(state, 0.5, blocks.WOOD, null);
  assert.strictEqual(res.done, false);
  close(res.fraction, 0.5 / 3.0);
});

test('advance accumulates progress and the fraction tracks it', () => {
  const state = harvest.createState();
  harvest.startAt(state, 1, 2, 3);
  let res = harvest.advance(state, 1.0, blocks.WOOD, null);
  assert.strictEqual(res.done, false);
  close(res.fraction, 1.0 / 3.0);
  close(state.progress, 1.0);
  res = harvest.advance(state, 1.0, blocks.WOOD, null);
  close(res.fraction, 2.0 / 3.0);
  assert.strictEqual(res.done, false);
});

test('advance clamps at done and stays done until startAt', () => {
  const state = harvest.createState();
  harvest.startAt(state, 1, 2, 3);
  harvest.advance(state, 2.5, blocks.WOOD, null);
  const res = harvest.advance(state, 5.0, blocks.WOOD, null);
  assert.strictEqual(res.done, true);
  assert.strictEqual(res.fraction, 1);
  assert.strictEqual(state.progress, 3.0);
  const again = harvest.advance(state, 0.1, blocks.WOOD, null);
  assert.strictEqual(again.done, true);
  assert.strictEqual(again.fraction, 1);
  harvest.startAt(state, 9, 9, 9);
  const fresh = harvest.advance(state, 0.1, blocks.WOOD, null);
  assert.strictEqual(fresh.done, false);
  close(fresh.fraction, 0.1 / 3.0);
});

test('a block harder than the held time shows fraction 1 only at completion', () => {
  const state = harvest.createState();
  harvest.startAt(state, 0, 40, 0);
  let res = harvest.advance(state, 6.9, blocks.STONE, null);
  assert.strictEqual(res.done, false);
  close(res.fraction, 6.9 / 7.0);
  res = harvest.advance(state, 0.1, blocks.STONE, null);
  assert.strictEqual(res.done, true);
  assert.strictEqual(res.fraction, 1);
});

test('dt <= 0 changes nothing and returns the current fraction', () => {
  const state = harvest.createState();
  harvest.startAt(state, 1, 1, 1);
  harvest.advance(state, 0.4, blocks.DIRT, null);
  let res = harvest.advance(state, 0, blocks.DIRT, null);
  assert.strictEqual(state.progress, 0.4);
  assert.strictEqual(res.done, false);
  close(res.fraction, 0.4);
  res = harvest.advance(state, -0.5, blocks.DIRT, null);
  assert.strictEqual(state.progress, 0.4);
  close(res.fraction, 0.4);
});

test('water, air and unknown blocks leave the state untouched', () => {
  const state = harvest.createState();
  harvest.startAt(state, 1, 20, 1);
  harvest.advance(state, 2.0, blocks.STONE, null);
  assert.ok(state.progress > 0);
  for (const id of [blocks.WATER, blocks.AIR, 99]) {
    const res = harvest.advance(state, 2.0, id, null);
    assert.deepStrictEqual(res, { done: false, fraction: 0 });
    assert.strictEqual(state.progress, 2.0);
    assert.deepStrictEqual([state.x, state.y, state.z], [1, 20, 1]);
  }
});

test('a faster tool swapped in mid-hold finishes the block', () => {
  const state = harvest.createState();
  harvest.startAt(state, 0, 40, 0);
  harvest.advance(state, 5.0, blocks.STONE, null);
  const res = harvest.advance(state, 0.016, blocks.STONE, items.STONE_PICK);
  assert.strictEqual(res.done, true);
  assert.strictEqual(res.fraction, 1);
  assert.strictEqual(state.progress, 7.0 / 6);
});

test('a completed harvest wears the tool in hand: wood axe breaks after 60 blocks', () => {
  const inv = makeToolInv(items.WOOD_AXE);
  const state = harvest.createState();
  const time = harvest.timeFor(blocks.WOOD, items.WOOD_AXE);
  let used = 0;
  let broke = false;
  while (!broke) {
    harvest.startAt(state, used, 0, 0);
    const res = harvest.advance(state, time, blocks.WOOD, items.WOOD_AXE);
    assert.strictEqual(res.done, true);
    assert.deepStrictEqual(harvest.drops(blocks.WOOD, used, 0, 0), [{ item: blocks.WOOD, count: 1 }]);
    used++;
    broke = wearTool(inv, 0);
    assert.ok(used <= items.TOOL_WEAR.wood, 'the tool outlives its wear');
  }
  assert.strictEqual(used, items.TOOL_WEAR.wood);
  assert.strictEqual(inv.slots[0], null);
});

test('a stone pick breaks after 180 stone blocks', () => {
  const inv = makeToolInv(items.STONE_PICK);
  const state = harvest.createState();
  const time = harvest.timeFor(blocks.STONE, items.STONE_PICK);
  let used = 0;
  let broke = false;
  while (!broke) {
    harvest.startAt(state, used, 0, 0);
    const res = harvest.advance(state, time, blocks.STONE, items.STONE_PICK);
    assert.strictEqual(res.done, true);
    used++;
    broke = wearTool(inv, 0);
    assert.ok(used <= items.TOOL_WEAR.stone, 'the tool outlives its wear');
  }
  assert.strictEqual(used, items.TOOL_WEAR.stone);
  assert.strictEqual(inv.slots[0], null);
});

test('wearing refuses empty slots and non-tools and harvesting by hand never wears', () => {
  const inv = makeToolInv(items.WOOD_AXE);
  inv.slots[1] = { item: blocks.DIRT, count: 5, wear: null };
  assert.strictEqual(wearTool(inv, 5), false);
  assert.strictEqual(wearTool(inv, 1), false);
  assert.strictEqual(inv.slots[1].count, 5);
  assert.strictEqual(inv.slots[0].wear, items.TOOL_WEAR.wood);

  const state = harvest.createState();
  harvest.startAt(state, 0, 0, 0);
  const res = harvest.advance(state, harvest.timeFor(blocks.WOOD, null), blocks.WOOD, null);
  assert.strictEqual(res.done, true);
  assert.strictEqual(inv.slots[0].wear, items.TOOL_WEAR.wood);
});