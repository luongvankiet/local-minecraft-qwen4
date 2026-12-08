'use strict';
const test = require('node:test');
const assert = require('node:assert');

require('../src/core.js');
require('../src/blocks.js');
require('../src/items.js');
const blocks = globalThis.VX.blocks;
const items = globalThis.VX.items;

test('table covers every item id and block items mirror the block names', () => {
  assert.strictEqual(items.table.length, 21);
  assert.strictEqual(items.get(0), null);
  for (let id = 1; id <= blocks.WORKBENCH; id++) {
    const it = items.get(id);
    assert.ok(it, 'item ' + id + ' exists');
    assert.strictEqual(it.kind, 'block');
    assert.strictEqual(it.name, blocks.get(id).name);
    assert.strictEqual(it.block, id);
    assert.strictEqual(it.stack, items.MAX_STACK);
  }
  assert.strictEqual(items.get(21), null);
  assert.strictEqual(items.get(-1), null);
});

test('tools do not stack, carry kind, tier and wear', () => {
  const woodAxe = items.get(items.WOOD_AXE);
  assert.strictEqual(woodAxe.name, 'wood axe');
  assert.strictEqual(woodAxe.kind, 'tool');
  assert.strictEqual(woodAxe.stack, 1);
  assert.strictEqual(woodAxe.tool.type, 'axe');
  assert.strictEqual(woodAxe.tool.tier, 'wood');
  assert.strictEqual(woodAxe.tool.wear, 60);

  const stonePick = items.get(items.STONE_PICK);
  assert.strictEqual(stonePick.tool.type, 'pick');
  assert.strictEqual(stonePick.tool.tier, 'stone');
  assert.strictEqual(stonePick.tool.wear, 180);

  for (const id of [items.WOOD_SHOVEL, items.STONE_AXE, items.STONE_SHOVEL]) {
    assert.strictEqual(items.get(id).kind, 'tool');
  }
  assert.strictEqual(items.get(items.STICK).kind, 'material');
  assert.strictEqual(items.get(items.STICK).stack, items.MAX_STACK);
});

test('food items heal six', () => {
  assert.strictEqual(items.get(items.BEEF).kind, 'food');
  assert.strictEqual(items.get(items.PORK).food.heal, 6);
  assert.strictEqual(items.FOOD_HEAL, 6);
});

test('hand harvest times match the goals', () => {
  assert.deepStrictEqual(items.HAND_TIME, {
    1: 1.0, 2: 1.0, 3: 7.0, 4: 0.9, 5: 1.2,
    6: 3.0, 7: 0.4, 8: 0.6, 10: 2.4, 11: 2.4
  });
  assert.strictEqual(items.harvestTime(blocks.WATER, null), null);
  assert.strictEqual(items.harvestTime(blocks.AIR, null), null);
  assert.strictEqual(items.harvestTime(blocks.STONE, null), 7.0);
});

test('tools speed up their blocks by tier and leave others alone', () => {
  const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, a + ' !~= ' + b);
  close(items.harvestTime(blocks.WOOD, items.WOOD_AXE), 1.0);
  close(items.harvestTime(blocks.WOOD, items.STONE_AXE), 0.5);
  close(items.harvestTime(blocks.STONE, items.STONE_PICK), 7.0 / 6);
  assert.strictEqual(items.harvestTime(blocks.STONE, items.WOOD_AXE), 7.0);
  close(items.harvestTime(blocks.DIRT, items.WOOD_SHOVEL), 1.0 / 3);
  close(items.harvestTime(blocks.LEAVES, items.STONE_AXE), 0.4 / 6);
  close(items.harvestTime(blocks.PLANKS, items.WOOD_AXE), 0.8);
  close(items.harvestTime(blocks.WORKBENCH, items.WOOD_AXE), 0.8);
  close(items.harvestTime(blocks.SNOW, items.WOOD_SHOVEL), 0.2);
  assert.strictEqual(items.harvestTime(blocks.GRAVEL, items.WOOD_PICK), 1.2);
});

test('damage is one by hand, three for wood, five for stone', () => {
  assert.strictEqual(items.damageFor(null), 1);
  assert.strictEqual(items.damageFor(items.WOOD_AXE), 3);
  assert.strictEqual(items.damageFor(items.STONE_PICK), 5);
  assert.strictEqual(items.damageFor(items.STICK), 1);
});

test('drops follow the rule: grass drops dirt, leaves drop a stick one position in five', () => {
  assert.deepStrictEqual(items.dropsFor(blocks.GRASS, 3, 10, -2), [{ item: blocks.DIRT, count: 1 }]);
  assert.deepStrictEqual(items.dropsFor(blocks.WOOD, 1, 5, 1), [{ item: blocks.WOOD, count: 1 }]);
  assert.deepStrictEqual(items.dropsFor(blocks.WATER, 1, 5, 1), []);
  assert.deepStrictEqual(items.dropsFor(blocks.AIR, 1, 5, 1), []);

  let sticks = 0;
  const total = 500;
  for (let i = 0; i < total; i++) {
    const drops = items.dropsFor(blocks.LEAVES, i, 20, -i);
    assert.deepStrictEqual(drops, items.dropsFor(blocks.LEAVES, i, 20, -i), 'repeatable per position');
    if (drops.length === 1) {
      assert.strictEqual(drops[0].item, items.STICK);
      sticks++;
    } else {
      assert.deepStrictEqual(drops, []);
    }
  }
  assert.ok(sticks > total / 10 && sticks < total / 3, 'about one leaf block in five: ' + sticks);
});

test('recipes hold the goals amounts and name real items', () => {
  assert.strictEqual(items.RECIPES.length, 9);
  const byId = {};
  for (const r of items.RECIPES) {
    byId[r.id] = r;
    assert.ok(items.get(r.out.item), 'output item of ' + r.id + ' exists');
    for (const ing of r.in) assert.ok(items.get(ing.item), 'input item of ' + r.id + ' exists');
    assert.ok(r.station === 'hand' || r.station === 'bench');
  }
  assert.deepStrictEqual(byId.planks.in, [{ item: blocks.WOOD, count: 1 }]);
  assert.strictEqual(byId.planks.out.count, 3);
  assert.deepStrictEqual(byId.sticks.in, [{ item: blocks.PLANKS, count: 1 }]);
  assert.strictEqual(byId.sticks.out.item, items.STICK);
  assert.strictEqual(byId.sticks.out.count, 2);
  assert.deepStrictEqual(byId.workbench.in, [{ item: blocks.PLANKS, count: 5 }]);
  assert.deepStrictEqual(byId.wood_axe.in, [{ item: blocks.PLANKS, count: 3 }, { item: items.STICK, count: 1 }]);
  assert.deepStrictEqual(byId.wood_pick.in, [{ item: blocks.PLANKS, count: 3 }, { item: items.STICK, count: 2 }]);
  assert.deepStrictEqual(byId.wood_shovel.in, [{ item: blocks.PLANKS, count: 1 }, { item: items.STICK, count: 1 }]);
  assert.deepStrictEqual(byId.stone_axe.in, [{ item: blocks.STONE, count: 3 }, { item: items.STICK, count: 1 }]);
  assert.strictEqual(byId.wood_axe.station, 'bench');
  assert.strictEqual(byId.stone_shovel.station, 'bench');
  assert.strictEqual(byId.planks.station, 'hand');
});

test('shared numbers match the goals', () => {
  assert.strictEqual(items.MAX_STACK, 99);
  assert.strictEqual(items.MAX_HEALTH, 20);
  assert.strictEqual(items.MURK_HEALTH, 10);
  assert.strictEqual(items.COW_HEALTH, 8);
  assert.strictEqual(items.PIG_HEALTH, 5);
  assert.strictEqual(items.MURK_LIMIT, 6);
  assert.strictEqual(items.ANIMAL_LIMIT, 8);
  assert.strictEqual(items.MURK_AGGRO, 16);
  assert.deepStrictEqual(items.COW_DROP, { item: items.BEEF, count: 2 });
  assert.deepStrictEqual(items.PIG_DROP, { item: items.PORK, count: 1 });
});