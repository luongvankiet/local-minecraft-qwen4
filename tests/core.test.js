'use strict';
const test = require('node:test');
const assert = require('node:assert');

require('../src/core.js');
const core = globalThis.VX.core;

test('core constants', () => {
  assert.strictEqual(core.CHUNK_SIZE, 16);
  assert.strictEqual(core.WORLD_HEIGHT, 64);
  assert.strictEqual(core.SEA_LEVEL, 20);
  assert.strictEqual(core.VIEW_DISTANCE, 6);
  assert.strictEqual(core.DAY_LENGTH, 240);
  assert.strictEqual(core.PLAYER.width, 0.6);
  assert.strictEqual(core.PLAYER.height, 1.8);
  assert.strictEqual(core.PLAYER.eyeHeight, 1.62);
});

test('chunkIndex and localIndex agree for positive values', () => {
  for (const v of [0, 1, 15, 16, 17, 31, 32, 100]) {
    const cx = core.chunkIndex(v);
    assert.strictEqual(core.localIndex(v), v - cx * core.CHUNK_SIZE);
    assert.ok(core.localIndex(v) >= 0 && core.localIndex(v) < core.CHUNK_SIZE);
    assert.strictEqual(core.chunkIndex(core.localIndex(v) + cx * core.CHUNK_SIZE), cx);
  }
});

test('chunkIndex and localIndex handle negative values', () => {
  assert.strictEqual(core.chunkIndex(-1), -1);
  assert.strictEqual(core.localIndex(-1), 15);
  assert.strictEqual(core.chunkIndex(-16), -1);
  assert.strictEqual(core.localIndex(-16), 0);
  assert.strictEqual(core.chunkIndex(-17), -2);
  assert.strictEqual(core.localIndex(-17), 15);
  assert.strictEqual(core.chunkIndex(-32), -2);
});

test('chunkKey joins the two indices with a comma', () => {
  assert.strictEqual(core.chunkKey(0, 0), '0,0');
  assert.strictEqual(core.chunkKey(1, 2), '1,2');
  assert.strictEqual(core.chunkKey(-1, 0), '-1,0');
  assert.strictEqual(core.chunkKey(-3, -4), '-3,-4');
});

test('hashSeed is deterministic and returns a uint32', () => {
  for (const s of ['', 'a', 'loamlands', '12345', 'seed with spaces']) {
    const h = core.hashSeed(s);
    assert.ok(Number.isInteger(h) && h >= 0 && h <= 0xffffffff, 'uint32 range for ' + JSON.stringify(s));
    assert.strictEqual(core.hashSeed(s), h);
  }
  assert.strictEqual(core.hashSeed(123), core.hashSeed('123'));
  assert.notStrictEqual(core.hashSeed('abc'), core.hashSeed('abd'));
});

test('mulberry32 is deterministic and stays in [0, 1)', () => {
  const a = core.mulberry32(42);
  const b = core.mulberry32(42);
  for (let i = 0; i < 200; i++) {
    const va = a();
    const vb = b();
    assert.strictEqual(va, vb);
    assert.ok(va >= 0 && va < 1);
  }
  const c = core.mulberry32(43);
  assert.notStrictEqual(c(), a());
});

test('clamp bounds the value', () => {
  assert.strictEqual(core.clamp(5, 0, 10), 5);
  assert.strictEqual(core.clamp(-1, 0, 10), 0);
  assert.strictEqual(core.clamp(11, 0, 10), 10);
  assert.strictEqual(core.clamp(0, 0, 10), 0);
});