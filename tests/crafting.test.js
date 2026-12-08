'use strict';
const test = require('node:test');
const assert = require('node:assert');

require('../src/core.js');
require('../src/blocks.js');
require('../src/items.js');

const blocks = globalThis.VX.blocks;
const items = globalThis.VX.items;

// Stand-in for Part 7: src/inventory.js is an empty shell in this part's tree,
// so the tests supply the three methods crafting calls, following the Part 7
// rules: stacks first then empty slots, tools land in an empty slot with the
// table wear, takeItem walks slots 0..35.
const inventory = {
  add(inv, itemId, count) {
    const item = items.get(itemId);
    if (item === null || count <= 0) return 0;
    let left = count;
    for (const slot of inv.slots) {
      if (left === 0) break;
      if (slot !== null && slot.item === itemId && slot.wear === null && slot.count < item.stack) {
        const move = Math.min(item.stack - slot.count, left);
        slot.count += move;
        left -= move;
      }
    }
    for (let i = 0; i < inv.slots.length && left > 0; i++) {
      if (inv.slots[i] === null) {
        const move = Math.min(item.stack, left);
        inv.slots[i] = { item: itemId, count: move, wear: item.kind === 'tool' ? item.tool.wear : null };
        left -= move;
      }
    }
    return count - left;
  },

  takeItem(inv, itemId, count) {
    if (items.get(itemId) === null || count <= 0) return 0;
    let left = count;
    for (let i = 0; i < inv.slots.length && left > 0; i++) {
      const slot = inv.slots[i];
      if (slot !== null && slot.item === itemId) {
        const move = Math.min(slot.count, left);
        slot.count -= move;
        left -= move;
        if (slot.count === 0) inv.slots[i] = null;
      }
    }
    return count - left;
  },

  has(inv, itemId, count) {
    let total = 0;
    for (const slot of inv.slots) {
      if (slot !== null && slot.item === itemId) total += slot.count;
    }
    return total >= count;
  }
};

globalThis.VX.inventory = inventory;
require('../src/crafting.js');
const crafting = globalThis.VX.crafting;

function makeInv() {
  return { slots: new Array(36).fill(null) };
}

function give(inv, itemId, count) {
  assert.strictEqual(inventory.add(inv, itemId, count), count);
}

function snapshot(inv) {
  return JSON.parse(JSON.stringify(inv.slots));
}

function totalOf(inv, itemId) {
  let total = 0;
  for (const slot of inv.slots) {
    if (slot !== null && slot.item === itemId) total += slot.count;
  }
  return total;
}

function slotOf(inv, itemId) {
  return inv.slots.find((slot) => slot !== null && slot.item === itemId) || null;
}

test('the recipe table holds exactly the goals recipes and amounts', () => {
  const expected = {
    planks: { id: 'planks', station: 'hand', out: { item: blocks.PLANKS, count: 3 }, in: [{ item: blocks.WOOD, count: 1 }] },
    sticks: { id: 'sticks', station: 'hand', out: { item: items.STICK, count: 2 }, in: [{ item: blocks.PLANKS, count: 1 }] },
    workbench: { id: 'workbench', station: 'hand', out: { item: blocks.WORKBENCH, count: 1 }, in: [{ item: blocks.PLANKS, count: 5 }] },
    wood_axe: { id: 'wood_axe', station: 'bench', out: { item: items.WOOD_AXE, count: 1 }, in: [{ item: blocks.PLANKS, count: 3 }, { item: items.STICK, count: 1 }] },
    wood_pick: { id: 'wood_pick', station: 'bench', out: { item: items.WOOD_PICK, count: 1 }, in: [{ item: blocks.PLANKS, count: 3 }, { item: items.STICK, count: 2 }] },
    wood_shovel: { id: 'wood_shovel', station: 'bench', out: { item: items.WOOD_SHOVEL, count: 1 }, in: [{ item: blocks.PLANKS, count: 1 }, { item: items.STICK, count: 1 }] },
    stone_axe: { id: 'stone_axe', station: 'bench', out: { item: items.STONE_AXE, count: 1 }, in: [{ item: blocks.STONE, count: 3 }, { item: items.STICK, count: 1 }] },
    stone_pick: { id: 'stone_pick', station: 'bench', out: { item: items.STONE_PICK, count: 1 }, in: [{ item: blocks.STONE, count: 3 }, { item: items.STICK, count: 2 }] },
    stone_shovel: { id: 'stone_shovel', station: 'bench', out: { item: items.STONE_SHOVEL, count: 1 }, in: [{ item: blocks.STONE, count: 1 }, { item: items.STICK, count: 1 }] }
  };
  assert.strictEqual(items.RECIPES.length, 9);
  for (const id of Object.keys(expected)) {
    assert.deepStrictEqual(crafting.byId(id), expected[id], 'recipe ' + id);
  }
});

test('list returns every recipe in table order and hands out a copy', () => {
  const list = crafting.list();
  assert.strictEqual(list.length, items.RECIPES.length);
  assert.deepStrictEqual(list.map((recipe) => recipe.id), items.RECIPES.map((recipe) => recipe.id));
  assert.notStrictEqual(list, items.RECIPES);

  list.push({ id: 'fake', station: 'hand', out: { item: blocks.DIRT, count: 1 }, in: [] });
  list[0] = null;
  assert.strictEqual(items.RECIPES.length, 9);
  assert.strictEqual(items.RECIPES[0].id, 'planks');

  assert.deepStrictEqual(crafting.list(), items.RECIPES);
  assert.notStrictEqual(crafting.list(), crafting.list());
});

test('byId returns null for unknown ids', () => {
  assert.strictEqual(crafting.byId('planks').id, 'planks');
  assert.strictEqual(crafting.byId('nope'), null);
  assert.strictEqual(crafting.byId(null), null);
  assert.strictEqual(crafting.byId(undefined), null);
  assert.strictEqual(crafting.byId(7), null);
});

test('every recipe crafts with exactly its ingredients', () => {
  for (const recipe of items.RECIPES) {
    const stations = recipe.station === 'hand' ? [false, true] : [true];
    for (const atWorkbench of stations) {
      const inv = makeInv();
      for (const ing of recipe.in) give(inv, ing.item, ing.count);

      assert.strictEqual(crafting.canCraft(inv, recipe.id, atWorkbench), true, recipe.id);
      assert.strictEqual(crafting.craft(inv, recipe.id, atWorkbench), true, recipe.id + ' at workbench ' + atWorkbench);

      for (const ing of recipe.in) {
        assert.strictEqual(totalOf(inv, ing.item), 0, recipe.id + ' consumed ' + ing.item);
      }
      assert.strictEqual(totalOf(inv, recipe.out.item), recipe.out.count, recipe.id + ' output amount');

      const outSlot = slotOf(inv, recipe.out.item);
      assert.ok(outSlot, recipe.id + ' output is in the bag');
      const outItem = items.get(recipe.out.item);
      if (outItem.kind === 'tool') {
        assert.strictEqual(outSlot.count, 1, recipe.id + ' tool count');
        assert.strictEqual(outSlot.wear, outItem.tool.wear, recipe.id + ' full wear');
      } else {
        assert.strictEqual(outSlot.wear, null);
      }
    }
  }
});

test('bench recipes fail at hand and change nothing', () => {
  for (const recipe of items.RECIPES) {
    if (recipe.station !== 'bench') continue;
    const inv = makeInv();
    for (const ing of recipe.in) give(inv, ing.item, ing.count);
    const before = snapshot(inv);
    assert.strictEqual(crafting.canCraft(inv, recipe.id, false), false, recipe.id);
    assert.strictEqual(crafting.craft(inv, recipe.id, false), false, recipe.id);
    assert.deepStrictEqual(snapshot(inv), before);
  }
});

test('one unit short of any ingredient fails and leaves the bag untouched', () => {
  for (const recipe of items.RECIPES) {
    const atWorkbench = recipe.station === 'bench';
    for (let i = 0; i < recipe.in.length; i++) {
      const inv = makeInv();
      for (let j = 0; j < recipe.in.length; j++) {
        const amount = j === i ? recipe.in[j].count - 1 : recipe.in[j].count;
        if (amount > 0) give(inv, recipe.in[j].item, amount);
      }
      const before = snapshot(inv);
      assert.strictEqual(crafting.canCraft(inv, recipe.id, atWorkbench), false,
        recipe.id + ' short of ' + recipe.in[i].item);
      assert.strictEqual(crafting.craft(inv, recipe.id, atWorkbench), false);
      assert.deepStrictEqual(snapshot(inv), before);
    }

    const empty = makeInv();
    assert.strictEqual(crafting.canCraft(empty, recipe.id, atWorkbench), false, recipe.id + ' on an empty bag');
    assert.strictEqual(crafting.craft(empty, recipe.id, atWorkbench), false);
    assert.deepStrictEqual(empty.slots, new Array(36).fill(null));
  }
});

test('a full bag fails the output-fit check instead of losing the result', () => {
  const inv = makeInv();
  for (let i = 0; i < 35; i++) give(inv, blocks.DIRT, 99);
  give(inv, blocks.WOOD, 1);
  assert.strictEqual(inventory.has(inv, blocks.WOOD, 1), true, 'ingredients are there');
  const before = snapshot(inv);
  assert.strictEqual(crafting.canCraft(inv, 'planks', false), false);
  assert.strictEqual(crafting.craft(inv, 'planks', false), false);
  assert.deepStrictEqual(snapshot(inv), before);
  assert.strictEqual(totalOf(inv, blocks.PLANKS), 0);
});

test('a tool output needs an empty slot even with the ingredients in hand', () => {
  const inv = makeInv();
  give(inv, blocks.PLANKS, 3);
  give(inv, items.STICK, 1);
  for (let i = 2; i < 36; i++) give(inv, blocks.DIRT, 99);
  const before = snapshot(inv);
  assert.strictEqual(crafting.canCraft(inv, 'wood_axe', true), false);
  assert.strictEqual(crafting.craft(inv, 'wood_axe', true), false);
  assert.deepStrictEqual(snapshot(inv), before);

  inv.slots[35] = null;
  assert.strictEqual(crafting.canCraft(inv, 'wood_axe', true), true);
  assert.strictEqual(crafting.craft(inv, 'wood_axe', true), true);
  const axe = slotOf(inv, items.WOOD_AXE);
  assert.ok(axe);
  assert.strictEqual(axe.count, 1);
  assert.strictEqual(axe.wear, items.TOOL_WEAR.wood);
  assert.strictEqual(totalOf(inv, blocks.PLANKS), 0);
  assert.strictEqual(totalOf(inv, items.STICK), 0);
});

test('an existing non-full stack of the output gives the room', () => {
  const inv = makeInv();
  give(inv, blocks.PLANKS, 96);
  give(inv, blocks.WOOD, 1);
  for (let i = 2; i < 36; i++) give(inv, blocks.DIRT, 99);
  assert.strictEqual(crafting.canCraft(inv, 'planks', false), true);
  assert.strictEqual(crafting.craft(inv, 'planks', false), true);
  assert.strictEqual(slotOf(inv, blocks.PLANKS).count, 99);
  assert.strictEqual(totalOf(inv, blocks.WOOD), 0);
});

test('output room counts every stack and empty slot, not just any stack', () => {
  const inv = makeInv();
  give(inv, blocks.PLANKS, 98);
  give(inv, blocks.WOOD, 1);
  for (let i = 2; i < 36; i++) give(inv, blocks.DIRT, 99);
  assert.strictEqual(crafting.canCraft(inv, 'planks', false), false, 'one unit of room is not three');
  assert.strictEqual(crafting.craft(inv, 'planks', false), false);
  assert.strictEqual(totalOf(inv, blocks.PLANKS), 98);

  inv.slots[35] = null;
  assert.strictEqual(crafting.canCraft(inv, 'planks', false), true);
  assert.strictEqual(crafting.craft(inv, 'planks', false), true);
  assert.strictEqual(totalOf(inv, blocks.PLANKS), 101);
  assert.strictEqual(totalOf(inv, blocks.WOOD), 0);
});

test('the same recipe crafts again while materials last', () => {
  const inv = makeInv();
  give(inv, blocks.WOOD, 2);
  assert.strictEqual(crafting.craft(inv, 'planks', false), true);
  assert.strictEqual(crafting.craft(inv, 'planks', false), true);
  assert.strictEqual(totalOf(inv, blocks.PLANKS), 6);
  assert.strictEqual(totalOf(inv, blocks.WOOD), 0);

  assert.strictEqual(crafting.craft(inv, 'planks', false), false);
  assert.strictEqual(totalOf(inv, blocks.PLANKS), 6);
  assert.strictEqual(totalOf(inv, blocks.WOOD), 0);
});

test('unknown recipe ids fail and change nothing', () => {
  const inv = makeInv();
  give(inv, blocks.WOOD, 1);
  const before = snapshot(inv);
  assert.strictEqual(crafting.canCraft(inv, 'nope', false), false);
  assert.strictEqual(crafting.canCraft(inv, 'nope', true), false);
  assert.strictEqual(crafting.craft(inv, 'nope', false), false);
  assert.strictEqual(crafting.craft(inv, 'nope', true), false);
  assert.deepStrictEqual(snapshot(inv), before);
});