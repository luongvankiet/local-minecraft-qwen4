'use strict';
const test = require('node:test');
const assert = require('node:assert');

require('../src/blocks.js');
const blocks = globalThis.VX.blocks;

function isRgb(c) {
  return Array.isArray(c) && c.length === 3 && c.every((n) => Number.isInteger(n) && n >= 0 && n <= 255);
}

test('table has twelve blocks with contiguous ids', () => {
  assert.strictEqual(blocks.table.length, 12);
  blocks.table.forEach((b, i) => {
    assert.strictEqual(b.id, i);
    assert.strictEqual(typeof b.name, 'string');
    assert.strictEqual(typeof b.solid, 'boolean');
    assert.strictEqual(typeof b.transparent, 'boolean');
    assert.strictEqual(typeof b.liquid, 'boolean');
    assert.ok(isRgb(b.colors.top), 'top colour of ' + b.name);
    assert.ok(isRgb(b.colors.side), 'side colour of ' + b.name);
    assert.ok(isRgb(b.colors.bottom), 'bottom colour of ' + b.name);
    assert.strictEqual(typeof b.hotbar, 'boolean');
  });
});

test('block flags match the intended kinds', () => {
  const air = blocks.get(0);
  assert.strictEqual(air.name, 'air');
  assert.strictEqual(air.solid, false);
  assert.strictEqual(air.transparent, true);
  assert.strictEqual(air.liquid, false);

  const water = blocks.get(9);
  assert.strictEqual(water.name, 'water');
  assert.strictEqual(water.solid, false);
  assert.strictEqual(water.transparent, true);
  assert.strictEqual(water.liquid, true);

  const leaves = blocks.get(7);
  assert.strictEqual(leaves.solid, true);
  assert.strictEqual(leaves.transparent, true);
  assert.strictEqual(leaves.liquid, false);

  for (const id of [1, 2, 3, 4, 5, 6, 8, 10, 11]) {
    const b = blocks.get(id);
    assert.strictEqual(b.solid, true, b.name + ' is solid');
    assert.strictEqual(b.transparent, false, b.name + ' is opaque');
    assert.strictEqual(b.liquid, false, b.name + ' is not liquid');
  }
});

test('id constants match the table', () => {
  assert.strictEqual(blocks.AIR, 0);
  assert.strictEqual(blocks.GRASS, 1);
  assert.strictEqual(blocks.DIRT, 2);
  assert.strictEqual(blocks.STONE, 3);
  assert.strictEqual(blocks.SAND, 4);
  assert.strictEqual(blocks.GRAVEL, 5);
  assert.strictEqual(blocks.WOOD, 6);
  assert.strictEqual(blocks.LEAVES, 7);
  assert.strictEqual(blocks.SNOW, 8);
  assert.strictEqual(blocks.WATER, 9);
  assert.strictEqual(blocks.PLANKS, 10);
  assert.strictEqual(blocks.WORKBENCH, 11);
});

test('hotbar holds nine block ids and the stage 2 blocks join the placeable set', () => {
  assert.strictEqual(blocks.HOTBAR.length, 9);
  for (const id of blocks.HOTBAR) {
    const b = blocks.get(id);
    assert.ok(b, 'hotbar id ' + id + ' exists');
    assert.notStrictEqual(b.id, 0, 'hotbar never holds air');
    assert.strictEqual(b.hotbar, true);
  }
  const inHotbar = blocks.table.filter((b) => b.hotbar).map((b) => b.id);
  assert.deepStrictEqual(inHotbar.slice().sort((a, b) => a - b),
    blocks.HOTBAR.concat([blocks.PLANKS, blocks.WORKBENCH]).sort((a, b) => a - b));
});

test('get and predicate helpers handle unknown ids', () => {
  assert.strictEqual(blocks.get(99), undefined);
  assert.strictEqual(blocks.get(-1), undefined);
  assert.strictEqual(blocks.isAir(0), true);
  assert.strictEqual(blocks.isAir(99), false);
  assert.strictEqual(blocks.isSolid(3), true);
  assert.strictEqual(blocks.isSolid(0), false);
  assert.strictEqual(blocks.isTransparent(9), true);
  assert.strictEqual(blocks.isTransparent(3), false);
  assert.strictEqual(blocks.isLiquid(9), true);
  assert.strictEqual(blocks.isLiquid(0), false);
});