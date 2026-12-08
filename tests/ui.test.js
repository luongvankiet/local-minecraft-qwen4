'use strict';
const test = require('node:test');
const assert = require('node:assert');

require('../src/core.js');
require('../src/blocks.js');
require('../src/items.js');
require('../src/ui.js');

// The stage 1 smoke test stays a smoke test: it never touches the DOM.
test('VX.ui exists with a create function', () => {
  assert.ok(globalThis.VX.ui);
  assert.strictEqual(typeof globalThis.VX.ui.create, 'function');
});

// Stand-ins for the parts the recipe card logic calls: only the methods the
// contract says Part 16 may use. Saved and restored so other test files keep
// the real namespaces.
function withStands(inventory, crafting, fn) {
  const VX = globalThis.VX;
  const hadInv = Object.prototype.hasOwnProperty.call(VX, 'inventory');
  const hadCraft = Object.prototype.hasOwnProperty.call(VX, 'crafting');
  const oldInv = VX.inventory;
  const oldCraft = VX.crafting;
  VX.inventory = inventory;
  VX.crafting = crafting;
  try {
    fn();
  } finally {
    if (hadInv) VX.inventory = oldInv;
    else delete VX.inventory;
    if (hadCraft) VX.crafting = oldCraft;
    else delete VX.crafting;
  }
}

function countStand(slots) {
  return {
    count(inv, itemId) {
      let total = 0;
      for (const slot of inv.slots) {
        if (slot && slot.item === itemId) total += slot.count;
      }
      return total;
    }
  };
}

function canCraftStand(affordable) {
  return {
    canCraft(inv, recipeId, atWorkbench) {
      return affordable.has(recipeId + '|' + atWorkbench);
    }
  };
}

function emptyInv() {
  return { slots: new Array(36).fill(null) };
}

test('hotbarCells shows what each of the nine hotbar slots holds', () => {
  const ui = globalThis.VX.ui;
  const views = ui.hotbarCells(emptyInv());
  assert.strictEqual(views.length, 9);
  assert.ok(views.every((v) => v === null));

  const inv = emptyInv();
  inv.slots[0] = { item: 6, count: 5, wear: null };
  inv.slots[1] = { item: 13, count: 1, wear: 30 };
  inv.slots[8] = { item: 17, count: 1, wear: 90 };
  const filled = ui.hotbarCells(inv);
  assert.deepStrictEqual(filled[0], { item: 6, count: 5, wear: null });
  assert.deepStrictEqual(filled[1], { item: 13, count: 1, wear: 0.5 });
  assert.deepStrictEqual(filled[8], { item: 17, count: 1, wear: 0.5 });
  assert.strictEqual(filled[2], null);
});

test('slotClick keeps the first slot selected, pairs the next and clears on the same slot', () => {
  const ui = globalThis.VX.ui;
  assert.deepStrictEqual(ui.slotClick(null, 5), { selected: 5, from: null, to: null });
  assert.deepStrictEqual(ui.slotClick(5, 5), { selected: null, from: null, to: null });
  assert.deepStrictEqual(ui.slotClick(5, 12), { selected: null, from: 5, to: 12 });
});

test('pipStates marks each of the ten pips full, half or empty', () => {
  const ui = globalThis.VX.ui;
  assert.deepStrictEqual(ui.pipStates(20), new Array(10).fill('full'));
  assert.deepStrictEqual(ui.pipStates(15), [
    'full', 'full', 'full', 'full', 'full', 'full', 'full', 'half', 'empty', 'empty'
  ]);
  assert.deepStrictEqual(ui.pipStates(3), [
    'full', 'half', 'empty', 'empty', 'empty', 'empty', 'empty', 'empty', 'empty', 'empty'
  ]);
  assert.deepStrictEqual(ui.pipStates(0), new Array(10).fill('empty'));
});

test('the wear bar colour and width follow the wear fraction', () => {
  const ui = globalThis.VX.ui;
  assert.strictEqual(ui.wearWidth(1), 1);
  assert.strictEqual(ui.wearWidth(0.5), 0.5);
  assert.strictEqual(ui.wearColor(1), 'hsl(110, 70%, 46%)');
  assert.strictEqual(ui.wearColor(0.5), 'hsl(55, 70%, 46%)');
  assert.strictEqual(ui.wearColor(0), 'hsl(0, 70%, 46%)');
});

test('recipeCards lists one station with have/need counts and affordability', () => {
  const ui = globalThis.VX.ui;
  const recipes = globalThis.VX.items.RECIPES;
  const inv = emptyInv();
  inv.slots[0] = { item: 6, count: 1, wear: null };

  const stands = {
    inventory: countStand(inv),
    crafting: canCraftStand(new Set(['planks|false', 'wood_axe|true']))
  };

  withStands(stands.inventory, stands.crafting, () => {
    const hand = ui.recipeCards(recipes, inv, false);
    assert.deepStrictEqual(hand.map((c) => c.id), ['planks', 'sticks', 'workbench']);
    assert.deepStrictEqual(hand[0], {
      id: 'planks',
      out: { item: 10, count: 3 },
      needs: [{ item: 6, need: 1, have: 1 }],
      canCraft: true
    });
    assert.deepStrictEqual(hand[1].needs, [{ item: 10, need: 1, have: 0 }]);
    assert.strictEqual(hand[1].canCraft, false);
    assert.strictEqual(hand[2].canCraft, false);

    const bench = ui.recipeCards(recipes, inv, true);
    assert.deepStrictEqual(bench.map((c) => c.id),
      ['wood_axe', 'wood_pick', 'wood_shovel', 'stone_axe', 'stone_pick', 'stone_shovel']);
    assert.strictEqual(bench[0].canCraft, true);
    assert.strictEqual(bench[1].canCraft, false);
    assert.deepStrictEqual(bench[0].needs, [
      { item: 10, need: 3, have: 0 },
      { item: 12, need: 1, have: 0 }
    ]);
  });
});