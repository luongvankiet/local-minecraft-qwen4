'use strict';
const test = require('node:test');
const assert = require('node:assert');

require('../src/core.js');
require('../src/blocks.js');
require('../src/world.js');
const core = globalThis.VX.core;
const blocks = globalThis.VX.blocks;
const world = globalThis.VX.world;

const SNOW_LINE = 44;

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

test('generateChunk is deterministic for the same seed and coordinates', () => {
  const a = world.generateChunk(12345, 3, -2);
  const b = world.generateChunk(12345, 3, -2);
  assert.ok(a instanceof Uint8Array);
  assert.strictEqual(a.length, 16 * 64 * 16);
  assert.deepStrictEqual(a, b);

  const c = world.generateChunk(12346, 3, -2);
  assert.notDeepStrictEqual(a, c);
});

test('ensureChunk returns pure terrain when there are no edits', () => {
  const w = world.create(7);
  assert.strictEqual(w.seed, 7);
  assert.strictEqual(w.isLoaded(0, 0), false);
  const data = w.ensureChunk(0, 0);
  assert.strictEqual(w.isLoaded(0, 0), true);
  assert.deepStrictEqual(data, world.generateChunk(7, 0, 0));
  assert.strictEqual(w.chunks.get(core.chunkKey(0, 0)), data);
});

test('getBlock and setBlock work across chunk borders', () => {
  const w = world.create(7);
  const y = 40;
  assert.strictEqual(w.setBlock(15, y, 0, blocks.STONE), true);
  assert.strictEqual(w.setBlock(16, y, 0, blocks.SAND), true);
  assert.strictEqual(w.setBlock(-1, y, 0, blocks.DIRT), true);
  assert.strictEqual(w.setBlock(0, y, 15, blocks.WOOD), true);
  assert.strictEqual(w.setBlock(0, y, 16, blocks.GRAVEL), true);
  assert.strictEqual(w.getBlock(15, y, 0), blocks.STONE);
  assert.strictEqual(w.getBlock(16, y, 0), blocks.SAND);
  assert.strictEqual(w.getBlock(-1, y, 0), blocks.DIRT);
  assert.strictEqual(w.getBlock(0, y, 15), blocks.WOOD);
  assert.strictEqual(w.getBlock(0, y, 16), blocks.GRAVEL);
  assert.strictEqual(w.chunks.size, 4);
});

test('getBlock returns air outside the vertical range and never throws', () => {
  const w = world.create(7);
  assert.strictEqual(w.getBlock(0, -1, 0), 0);
  assert.strictEqual(w.getBlock(0, core.WORLD_HEIGHT, 0), 0);
  assert.strictEqual(w.getBlock(0, 1000, 0), 0);
  for (const [x, z] of [[0, 0], [-1, 15], [15, -1], [-16, -16], [100, -200], [-33, 77]]) {
    for (let y = 0; y < core.WORLD_HEIGHT; y += 7) {
      const id = w.getBlock(x, y, z);
      assert.ok(Number.isInteger(id) && id >= 0 && id < blocks.table.length);
    }
  }
});

test('setBlock rejects unknown ids and unchanged blocks', () => {
  const w = world.create(7);
  const y = 40;
  assert.strictEqual(w.setBlock(0, y, 0, 10), false);
  assert.strictEqual(w.setBlock(0, y, 0, -1), false);
  const current = w.getBlock(0, y, 0);
  assert.strictEqual(w.setBlock(0, y, 0, current), false);
  assert.strictEqual(w.edits.size, 0);
});

test('edits survive unloadChunk and regeneration', () => {
  const w = world.create(7);
  const x = 5, y = 40, z = 5;
  const newId = w.getBlock(x, y, z) === blocks.STONE ? blocks.DIRT : blocks.STONE;
  assert.strictEqual(w.setBlock(x, y, z, newId), true);
  assert.strictEqual(w.edits.get(x + ',' + y + ',' + z), newId);
  w.unloadChunk(0, 0);
  assert.strictEqual(w.isLoaded(0, 0), false);
  assert.strictEqual(w.edits.size, 1);
  const data = w.ensureChunk(0, 0);
  assert.strictEqual(w.getBlock(x, y, z), newId);
  assert.strictEqual(data[(y * 16 + (z & 15)) * 16 + (x & 15)], newId);
  assert.notDeepStrictEqual(data, world.generateChunk(7, 0, 0));
});

test('saveEdits, loadEdits and resetEdits round-trip through localStorage', () => {
  const ls = fakeLocalStorage();
  globalThis.localStorage = ls;
  try {
    const w = world.create(99);
    const newId = w.getBlock(3, 30, -4) === blocks.SAND ? blocks.STONE : blocks.SAND;
    assert.strictEqual(w.setBlock(3, 30, -4, newId), true);
    w.saveEdits();
    const key = 'loamlands:edits:99';
    assert.deepStrictEqual(JSON.parse(ls.getItem(key)), { '3,30,-4': newId });

    const w2 = world.create(99);
    w2.loadEdits();
    assert.strictEqual(w2.edits.get('3,30,-4'), newId);
    assert.strictEqual(w2.getBlock(3, 30, -4), newId);

    w2.unloadChunk(0, -1);
    w2.resetEdits();
    assert.strictEqual(w2.edits.size, 0);
    assert.strictEqual(ls.getItem(key), null);
    assert.strictEqual(w2.chunks.size, 0);
    assert.strictEqual(w2.isLoaded(0, 0), false);
    assert.strictEqual(w2.getBlock(3, 30, -4), world.generateChunk(99, 0, -1)[(30 * 16 + (-4 & 15)) * 16 + (3 & 15)]);
  } finally {
    delete globalThis.localStorage;
  }
});

test('storage calls are no-ops without localStorage and ignore malformed JSON', () => {
  const w = world.create(5);
  w.saveEdits();
  w.loadEdits();
  w.resetEdits();

  globalThis.localStorage = fakeLocalStorage();
  try {
    globalThis.localStorage.setItem('loamlands:edits:5', '{{{ not json');
    w.loadEdits();
    assert.strictEqual(w.edits.size, 0);
    globalThis.localStorage.setItem('loamlands:edits:5', JSON.stringify({ '1,2,3': blocks.SAND, '4,5,6': 'x' }));
    w.loadEdits();
    assert.strictEqual(w.edits.size, 1);
    assert.strictEqual(w.edits.get('1,2,3'), blocks.SAND);
  } finally {
    delete globalThis.localStorage;
  }
});

test('findSpawn returns a position above non-water terrain', () => {
  for (const seed of [7, 123, 999]) {
    const w = world.create(seed);
    const s = w.findSpawn();
    const bx = Math.floor(s.x);
    const bz = Math.floor(s.z);
    const by = Math.floor(s.y);
    assert.strictEqual(s.x, bx + 0.5);
    assert.strictEqual(s.z, bz + 0.5);
    assert.ok(by >= core.SEA_LEVEL + 2);
    assert.strictEqual(w.getBlock(bx, by, bz), 0);
    const below = w.getBlock(bx, by - 1, bz);
    assert.notStrictEqual(below, 0);
    assert.notStrictEqual(below, blocks.WATER);
    assert.ok(by - 1 >= core.SEA_LEVEL + 1);
  }
});

test('terrain follows the layer, water and shore rules', () => {
  const w = world.create(7);
  let waterSeen = 0, sandSeen = 0, grassSeen = 0, woodSeen = 0, leavesSeen = 0;
  for (let cx = -2; cx < 2; cx++) {
    for (let cz = -2; cz < 2; cz++) {
      const data = w.ensureChunk(cx, cz);
      const x0 = cx * 16;
      const z0 = cz * 16;
      for (let lz = 0; lz < 16; lz++) {
        for (let lx = 0; lx < 16; lx++) {
          const at = (y) => data[(y * 16 + lz) * 16 + lx];
          let surface = -1;
          let hasWood = false;
          for (let y = 0; y < core.WORLD_HEIGHT; y++) {
            const id = at(y);
            if (id === blocks.WATER) {
              assert.ok(y <= core.SEA_LEVEL, 'water above sea level');
              waterSeen++;
            }
            if (id === blocks.WOOD) hasWood = true;
            if (id === blocks.LEAVES) leavesSeen++;
            if (id !== 0 && id !== blocks.WATER && id !== blocks.WOOD && id !== blocks.LEAVES) {
              surface = y;
            }
          }
          if (surface < 0) continue;
          if (at(surface) === blocks.GRASS) grassSeen++;
          if (hasWood) {
            assert.strictEqual(at(surface), blocks.GRASS, 'trees only on grass');
            assert.ok(surface > core.SEA_LEVEL + 1, 'trees only above sea level');
            woodSeen++;
          }
          if (surface >= SNOW_LINE) {
            assert.strictEqual(at(surface), blocks.SNOW, 'snow caps');
          } else if (surface <= core.SEA_LEVEL + 1) {
            assert.strictEqual(at(surface), blocks.SAND, 'shore surface is sand');
            if (surface >= 2) {
              assert.strictEqual(at(surface - 1), blocks.SAND);
              assert.strictEqual(at(surface - 2), blocks.SAND);
              sandSeen++;
            }
          } else {
            assert.strictEqual(at(surface - 1), blocks.DIRT);
            assert.strictEqual(at(surface - 2), blocks.DIRT);
            assert.strictEqual(at(surface - 3), blocks.DIRT);
            assert.strictEqual(at(0), blocks.STONE);
          }
        }
      }
    }
  }
  assert.ok(waterSeen > 0 && sandSeen > 0 && grassSeen > 0 && woodSeen > 0 && leavesSeen > 0);
});

test('snow appears on high columns and stays above the snow line', () => {
  let snowSeen = 0;
  for (let cx = -16; cx < 16; cx++) {
    for (let cz = -16; cz < 16; cz++) {
      const data = world.generateChunk(7, cx, cz);
      for (let lz = 0; lz < 16; lz++) {
        for (let lx = 0; lx < 16; lx++) {
          let surface = -1;
          for (let y = core.WORLD_HEIGHT - 1; y >= 0; y--) {
            const id = data[(y * 16 + lz) * 16 + lx];
            if (id !== 0 && id !== blocks.WATER && id !== blocks.WOOD && id !== blocks.LEAVES) {
              surface = y;
              break;
            }
          }
          if (surface >= SNOW_LINE) {
            assert.strictEqual(data[(surface * 16 + lz) * 16 + lx], blocks.SNOW);
            snowSeen++;
          }
        }
      }
    }
  }
  assert.ok(snowSeen > 0, 'expected snow-capped columns for seed 7');
});