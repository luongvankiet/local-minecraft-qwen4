'use strict';
const test = require('node:test');
const assert = require('node:assert');

require('../src/core.js');
require('../src/blocks.js');
require('../src/items.js');
require('../src/inventory.js');
const blocks = globalThis.VX.blocks;
const items = globalThis.VX.items;
const inventory = globalThis.VX.inventory;

const SLOTS = 36;

function fakeLocalStorage() {
  const store = new Map();
  return {
    getItem(k) {
      return store.has(k) ? store.get(k) : null;
    },
    setItem(k, v) {
      store.set(k, String(v));
    },
    removeItem(k) {
      store.delete(k);
    }
  };
}

// tests/index.js requires every test file in one process, and main.test.js
// leaves a storage on globalThis, so every test restores what it replaced.
// Passing undefined removes localStorage for the duration of fn.
function withLocalStorage(ls, fn) {
  const previous = globalThis.localStorage;
  try {
    if (ls === undefined) {
      delete globalThis.localStorage;
    } else {
      globalThis.localStorage = ls;
    }
    fn();
  } finally {
    globalThis.localStorage = previous;
  }
}

function slot(item, count, wear = null) {
  return { item, count, wear };
}

function storedJson(index, value) {
  const slots = new Array(SLOTS).fill(null);
  slots[index] = value;
  return JSON.stringify({ slots });
}

test('create makes thirty-six empty slots', () => {
  const inv = inventory.create();
  assert.strictEqual(inv.slots.length, SLOTS);
  for (const s of inv.slots) assert.strictEqual(s, null);
});

test('add fills stacks to the limit and drops the overflow', () => {
  const inv = inventory.create();
  assert.strictEqual(inventory.add(inv, blocks.DIRT, 5), 5);
  assert.deepStrictEqual(inv.slots[0], slot(blocks.DIRT, 5));

  assert.strictEqual(inventory.add(inv, blocks.DIRT, 94), 94);
  assert.strictEqual(inv.slots[0].count, items.MAX_STACK);
  assert.strictEqual(inv.slots[1], null);

  assert.strictEqual(inventory.add(inv, blocks.DIRT, 150), 150);
  assert.strictEqual(inv.slots[1].count, items.MAX_STACK);
  assert.strictEqual(inv.slots[2].count, 51);

  for (let i = 3; i < SLOTS; i++) {
    assert.strictEqual(inventory.add(inv, blocks.STONE, items.MAX_STACK), items.MAX_STACK);
  }

  // One slot has room for one unit: the rest of the ten is dropped
  inv.slots[35] = slot(items.BEEF, 98);
  assert.strictEqual(inventory.add(inv, items.BEEF, 10), 1);
  assert.strictEqual(inv.slots[35].count, items.MAX_STACK);

  // Every slot full: nothing more fits
  assert.strictEqual(inventory.add(inv, blocks.DIRT, 48), 48);
  assert.strictEqual(inv.slots[2].count, items.MAX_STACK);
  assert.strictEqual(inventory.add(inv, blocks.DIRT, 5), 0);
  assert.strictEqual(inventory.add(inv, blocks.STONE, 5), 0);
});

test('add merges into existing stacks before empty slots and skips full ones', () => {
  const inv = inventory.create();
  inv.slots[5] = slot(blocks.DIRT, 50);
  assert.strictEqual(inventory.add(inv, blocks.DIRT, 60), 60);
  assert.strictEqual(inv.slots[5].count, items.MAX_STACK);
  assert.deepStrictEqual(inv.slots[0], slot(blocks.DIRT, 11));
  assert.strictEqual(inv.slots[1], null);
  assert.strictEqual(inv.slots[6], null);

  const inv2 = inventory.create();
  inv2.slots[0] = slot(blocks.DIRT, items.MAX_STACK);
  inv2.slots[3] = slot(blocks.DIRT, 20);
  assert.strictEqual(inventory.add(inv2, blocks.DIRT, 30), 30);
  assert.strictEqual(inv2.slots[0].count, items.MAX_STACK);
  assert.strictEqual(inv2.slots[3].count, 50);
  assert.strictEqual(inv2.slots[1], null);
});

test('add ignores non-positive counts and unknown item ids', () => {
  const inv = inventory.create();
  assert.strictEqual(inventory.add(inv, blocks.DIRT, 0), 0);
  assert.strictEqual(inventory.add(inv, blocks.DIRT, -3), 0);
  assert.strictEqual(inventory.add(inv, 0, 5), 0);
  assert.strictEqual(inventory.add(inv, 21, 5), 0);
  assert.strictEqual(inventory.add(inv, 99, 5), 0);
  assert.strictEqual(inventory.add(inv, null, 5), 0);
  assert.strictEqual(inventory.add(inv, undefined, 5), 0);
  assert.strictEqual(inventory.add(inv, '1', 5), 0);
  for (const s of inv.slots) assert.strictEqual(s, null);
});

test('tools never stack and land with their starting wear', () => {
  const inv = inventory.create();
  assert.strictEqual(inventory.add(inv, items.WOOD_AXE, 1), 1);
  assert.deepStrictEqual(inv.slots[0], slot(items.WOOD_AXE, 1, items.TOOL_WEAR.wood));
  assert.strictEqual(inventory.add(inv, items.WOOD_AXE, 1), 1);
  assert.deepStrictEqual(inv.slots[1], slot(items.WOOD_AXE, 1, items.TOOL_WEAR.wood));
  assert.strictEqual(inv.slots[0].count, 1);

  const inv2 = inventory.create();
  assert.strictEqual(inventory.add(inv2, items.STONE_PICK, 3), 3);
  for (const i of [0, 1, 2]) {
    assert.deepStrictEqual(inv2.slots[i], slot(items.STONE_PICK, 1, items.TOOL_WEAR.stone));
  }
});

test('transfer ignores same, invalid and both-empty slot pairs', () => {
  const inv = inventory.create();
  inv.slots[0] = slot(blocks.DIRT, 5);
  inventory.transfer(inv, 0, 0);
  assert.deepStrictEqual(inv.slots[0], slot(blocks.DIRT, 5));
  for (const bad of [-1, 36, 1.5, NaN, null, undefined, '0']) {
    inventory.transfer(inv, bad, 0);
    inventory.transfer(inv, 0, bad);
    inventory.transfer(inv, bad, 35);
    assert.deepStrictEqual(inv.slots[0], slot(blocks.DIRT, 5));
    assert.strictEqual(inv.slots[35], null);
  }
  inventory.transfer(inv, 4, 5);
  assert.strictEqual(inv.slots[4], null);
  assert.strictEqual(inv.slots[5], null);
});

test('transfer moves a whole stack into an empty target', () => {
  const inv = inventory.create();
  inv.slots[2] = slot(blocks.STONE, 40);
  inventory.transfer(inv, 2, 9);
  assert.deepStrictEqual(inv.slots[9], slot(blocks.STONE, 40));
  assert.strictEqual(inv.slots[2], null);
  assert.strictEqual(inv.slots.length, SLOTS);
});

test('transfer merges same-item stacks up to the stack limit', () => {
  const inv = inventory.create();
  inv.slots[0] = slot(blocks.DIRT, 90);
  inv.slots[1] = slot(blocks.DIRT, 30);
  inventory.transfer(inv, 0, 1);
  assert.strictEqual(inv.slots[1].count, items.MAX_STACK);
  assert.strictEqual(inv.slots[0].count, 21);

  const inv2 = inventory.create();
  inv2.slots[0] = slot(blocks.DIRT, 5);
  inv2.slots[1] = slot(blocks.DIRT, 10);
  inventory.transfer(inv2, 0, 1);
  assert.strictEqual(inv2.slots[1].count, 15);
  assert.strictEqual(inv2.slots[0], null);
});

test('transfer swaps different items, tools and full targets', () => {
  const inv = inventory.create();
  inv.slots[0] = slot(blocks.DIRT, 5);
  inv.slots[1] = slot(blocks.STONE, 7);
  inventory.transfer(inv, 0, 1);
  assert.deepStrictEqual(inv.slots[0], slot(blocks.STONE, 7));
  assert.deepStrictEqual(inv.slots[1], slot(blocks.DIRT, 5));

  const inv2 = inventory.create();
  inv2.slots[0] = slot(items.WOOD_AXE, 1, 30);
  inv2.slots[1] = slot(items.WOOD_AXE, 1, 60);
  inventory.transfer(inv2, 0, 1);
  assert.deepStrictEqual(inv2.slots[0], slot(items.WOOD_AXE, 1, 60));
  assert.deepStrictEqual(inv2.slots[1], slot(items.WOOD_AXE, 1, 30));

  const inv3 = inventory.create();
  inv3.slots[0] = slot(blocks.DIRT, 5);
  inv3.slots[1] = slot(blocks.DIRT, items.MAX_STACK);
  inventory.transfer(inv3, 0, 1);
  assert.strictEqual(inv3.slots[1].count, 5);
  assert.strictEqual(inv3.slots[0].count, items.MAX_STACK);
});

test('takeOne removes one unit and empties the slot at zero', () => {
  const inv = inventory.create();
  inv.slots[0] = slot(blocks.DIRT, 2);
  assert.strictEqual(inventory.takeOne(inv, 0), true);
  assert.strictEqual(inv.slots[0].count, 1);
  assert.strictEqual(inventory.takeOne(inv, 0), true);
  assert.strictEqual(inv.slots[0], null);
  assert.strictEqual(inventory.takeOne(inv, 0), false);
  assert.strictEqual(inventory.takeOne(inv, -1), false);
  assert.strictEqual(inventory.takeOne(inv, 36), false);
  assert.strictEqual(inventory.takeOne(inv, 1.5), false);

  inv.slots[2] = slot(items.WOOD_SHOVEL, 1, items.TOOL_WEAR.wood);
  assert.strictEqual(inventory.takeOne(inv, 2), false);
  assert.deepStrictEqual(inv.slots[2], slot(items.WOOD_SHOVEL, 1, items.TOOL_WEAR.wood));
});

test('takeItem removes across slots in slot order and never touches tools', () => {
  const inv = inventory.create();
  inv.slots[0] = slot(blocks.DIRT, 3);
  inv.slots[5] = slot(blocks.DIRT, 4);
  inv.slots[9] = slot(blocks.STONE, 10);
  assert.strictEqual(inventory.takeItem(inv, blocks.DIRT, 6), 6);
  assert.strictEqual(inv.slots[0], null);
  assert.strictEqual(inv.slots[5].count, 1);
  assert.deepStrictEqual(inv.slots[9], slot(blocks.STONE, 10));

  assert.strictEqual(inventory.takeItem(inv, blocks.DIRT, 10), 1);
  assert.strictEqual(inv.slots[5], null);

  assert.strictEqual(inventory.takeItem(inv, 99, 5), 0);
  assert.strictEqual(inventory.takeItem(inv, null, 5), 0);
  assert.strictEqual(inventory.takeItem(inv, blocks.DIRT, 0), 0);
  assert.strictEqual(inventory.takeItem(inv, blocks.DIRT, -2), 0);

  inv.slots[2] = slot(items.WOOD_PICK, 1, items.TOOL_WEAR.wood);
  assert.strictEqual(inventory.takeItem(inv, items.WOOD_PICK, 1), 0);
  assert.deepStrictEqual(inv.slots[2], slot(items.WOOD_PICK, 1, items.TOOL_WEAR.wood));
});

test('wearTool decrements wear and breaks the tool at zero', () => {
  const inv = inventory.create();
  inv.slots[0] = slot(items.WOOD_AXE, 1, items.TOOL_WEAR.wood);
  assert.strictEqual(inventory.wearTool(inv, 0), false);
  assert.strictEqual(inv.slots[0].wear, items.TOOL_WEAR.wood - 1);

  inv.slots[1] = slot(items.WOOD_AXE, 1, 3);
  assert.strictEqual(inventory.wearTool(inv, 1), false);
  assert.strictEqual(inv.slots[1].wear, 2);
  assert.strictEqual(inventory.wearTool(inv, 1), false);
  assert.strictEqual(inv.slots[1].wear, 1);
  assert.strictEqual(inventory.wearTool(inv, 1), true);
  assert.strictEqual(inv.slots[1], null);

  const stone = inventory.create();
  stone.slots[0] = slot(items.STONE_PICK, 1, items.TOOL_WEAR.stone);
  for (let i = 0; i < items.TOOL_WEAR.stone - 1; i++) {
    assert.strictEqual(inventory.wearTool(stone, 0), false);
  }
  assert.strictEqual(stone.slots[0].wear, 1);
  assert.strictEqual(inventory.wearTool(stone, 0), true);
  assert.strictEqual(stone.slots[0], null);
});

test('wearTool refuses empty, invalid and non-tool slots', () => {
  const inv = inventory.create();
  inv.slots[0] = slot(blocks.DIRT, 5);
  assert.strictEqual(inventory.wearTool(inv, 0), false);
  assert.deepStrictEqual(inv.slots[0], slot(blocks.DIRT, 5));
  assert.strictEqual(inventory.wearTool(inv, 1), false);
  assert.strictEqual(inventory.wearTool(inv, -1), false);
  assert.strictEqual(inventory.wearTool(inv, 36), false);
});

test('count and has total across slots', () => {
  const inv = inventory.create();
  inv.slots[0] = slot(blocks.DIRT, 40);
  inv.slots[20] = slot(blocks.DIRT, 59);
  inv.slots[35] = slot(items.BEEF, 2);
  assert.strictEqual(inventory.count(inv, blocks.DIRT), 99);
  assert.strictEqual(inventory.count(inv, items.BEEF), 2);
  assert.strictEqual(inventory.count(inv, items.STICK), 0);
  assert.strictEqual(inventory.count(inv, 99), 0);
  assert.strictEqual(inventory.has(inv, blocks.DIRT, 99), true);
  assert.strictEqual(inventory.has(inv, blocks.DIRT, 100), false);
  assert.strictEqual(inventory.has(inv, items.STICK, 1), false);

  inv.slots[3] = slot(items.STONE_AXE, 1, items.TOOL_WEAR.stone - 1);
  assert.strictEqual(inventory.count(inv, items.STONE_AXE), 1);
  assert.strictEqual(inventory.has(inv, items.STONE_AXE, 1), true);
});

test('save and load round-trip the inventory data', () => {
  withLocalStorage(fakeLocalStorage(), () => {
    const ls = globalThis.localStorage;
    const inv = inventory.create();
    inventory.add(inv, blocks.DIRT, 99);
    inventory.add(inv, items.BEEF, 2);
    inventory.add(inv, items.WOOD_AXE, 1);
    inventory.add(inv, items.STONE_PICK, 1);
    inv.slots[4] = slot(items.STONE_AXE, 1, 1);
    inventory.save(inv, 123);

    const stored = JSON.parse(ls.getItem('loamlands:inv:123'));
    assert.ok(Array.isArray(stored.slots));
    assert.strictEqual(stored.slots.length, SLOTS);
    assert.strictEqual(stored.slots[35], null);

    const loaded = inventory.create();
    inventory.load(loaded, 123);
    assert.deepStrictEqual(loaded.slots, inv.slots);

    const axe = loaded.slots.find((s) => s !== null && s.item === items.WOOD_AXE);
    assert.strictEqual(axe.wear, items.TOOL_WEAR.wood);
    const lowWear = loaded.slots.find((s) => s !== null && s.item === items.STONE_AXE);
    assert.strictEqual(lowWear.wear, 1);

    inventory.save(inv, 124);
    const other = inventory.create();
    inventory.load(other, 124);
    assert.deepStrictEqual(other.slots, inv.slots);
  });
});

test('load ignores malformed stored data and leaves the inventory unchanged', () => {
  const bad = [
    '{{{ not json',
    'null',
    '42',
    '"text"',
    '[]',
    JSON.stringify({ slots: new Array(35).fill(null) }),
    JSON.stringify({ slots: new Array(37).fill(null) }),
    JSON.stringify({ slots: 'no' }),
    JSON.stringify({ notSlots: [] }),
    storedJson(5, 7),
    storedJson(5, slot(0, 1)),
    storedJson(5, slot(21, 1)),
    storedJson(5, slot(99, 1)),
    storedJson(5, slot(blocks.DIRT, 0)),
    storedJson(5, slot(blocks.DIRT, items.MAX_STACK + 1)),
    storedJson(5, slot(blocks.DIRT, 1.5)),
    storedJson(5, { item: blocks.DIRT, count: 5 }),
    storedJson(5, slot(blocks.DIRT, 5, 3)),
    storedJson(5, slot(items.WOOD_AXE, 1)),
    storedJson(5, slot(items.WOOD_AXE, 2, items.TOOL_WEAR.wood)),
    storedJson(5, slot(items.WOOD_AXE, 1, 0)),
    storedJson(5, slot(items.WOOD_AXE, 1, -1)),
    storedJson(5, slot(items.WOOD_AXE, 1, 2.5)),
    storedJson(5, slot(items.WOOD_AXE, 1, 'x'))
  ];
  withLocalStorage(fakeLocalStorage(), () => {
    const ls = globalThis.localStorage;
    for (const text of bad) {
      ls.setItem('loamlands:inv:7', text);
      const inv = inventory.create();
      inv.slots[0] = slot(blocks.DIRT, 3);
      inventory.load(inv, 7);
      assert.deepStrictEqual(inv.slots[0], slot(blocks.DIRT, 3), 'unchanged for: ' + text);
      assert.strictEqual(inv.slots[1], null, 'unchanged for: ' + text);
    }
  });
});

test('load without a stored key leaves the inventory unchanged', () => {
  withLocalStorage(fakeLocalStorage(), () => {
    const inv = inventory.create();
    inv.slots[0] = slot(blocks.DIRT, 7);
    inventory.load(inv, 'missing');
    assert.deepStrictEqual(inv.slots[0], slot(blocks.DIRT, 7));
  });
});

test('save, load and clear are no-ops without localStorage or on storage errors', () => {
  withLocalStorage(undefined, () => {
    const inv = inventory.create();
    inventory.add(inv, blocks.DIRT, 3);
    inventory.save(inv, 5);
    const other = inventory.create();
    inventory.load(other, 5);
    inventory.clear(5);
    assert.strictEqual(other.slots[0], null);
  });
  withLocalStorage({
    getItem() { throw new Error('boom'); },
    setItem() { throw new Error('boom'); },
    removeItem() { throw new Error('boom'); }
  }, () => {
    const inv = inventory.create();
    inventory.add(inv, blocks.DIRT, 3);
    inventory.save(inv, 9);
    const other = inventory.create();
    inventory.load(other, 9);
    inventory.clear(9);
    assert.strictEqual(other.slots[0], null);
  });
});

test('clear removes the storage key and leaves other keys alone', () => {
  withLocalStorage(fakeLocalStorage(), () => {
    const ls = globalThis.localStorage;
    const inv = inventory.create();
    inventory.add(inv, blocks.DIRT, 3);
    inventory.save(inv, 42);
    inventory.save(inv, 43);
    assert.ok(ls.getItem('loamlands:inv:42') !== null);
    inventory.clear(42);
    assert.strictEqual(ls.getItem('loamlands:inv:42'), null);
    assert.ok(ls.getItem('loamlands:inv:43') !== null);
  });
});