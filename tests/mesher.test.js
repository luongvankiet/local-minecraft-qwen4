'use strict';
const test = require('node:test');
const assert = require('node:assert');

require('../src/core.js');
require('../src/blocks.js');
require('../src/mesher.js');
const blocks = globalThis.VX.blocks;
const mesher = globalThis.VX.mesher;

const FACE_SHADES = [1.0, 0.55, 0.8, 0.8, 0.7, 0.7];

function blockWorld(entries) {
  const map = new Map();
  for (const [x, y, z, id] of entries) map.set(x + ',' + y + ',' + z, id);
  return {
    getBlock(x, y, z) {
      const id = map.get(x + ',' + y + ',' + z);
      return id === undefined ? blocks.AIR : id;
    }
  };
}

// The same hash the mesher uses for per-block/per-face colour variation.
function hashInt(x, y, z, faceIndex) {
  let h = 2166136261 >>> 0;
  h = Math.imul(h ^ x, 16777619) >>> 0;
  h = Math.imul(h ^ y, 16777619) >>> 0;
  h = Math.imul(h ^ z, 16777619) >>> 0;
  h = Math.imul(h ^ faceIndex, 16777619) >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

function shadedColor(base, shade, ao, variation) {
  return base.map((c) => Math.min(255, Math.max(0, Math.round(c * shade * ao) + variation)));
}

function faceVertices(mesh, ny, py) {
  const out = [];
  const n = mesh.normals;
  const p = mesh.positions;
  const c = mesh.colors;
  for (let v = 0; v < n.length; v += 3) {
    if (n[v + 1] === ny && p[v + 1] === py) {
      out.push([c[v], c[v + 1], c[v + 2]]);
    }
  }
  return out;
}

function verticesWithNormalAtX(mesh, nx, ny, nz, px) {
  let count = 0;
  const n = mesh.normals;
  const p = mesh.positions;
  for (let v = 0; v < n.length; v += 3) {
    if (n[v] === nx && n[v + 1] === ny && n[v + 2] === nz && p[v] === px) count++;
  }
  return count;
}

test('a lone block in air produces 6 faces, 24 vertices and 12 triangles', () => {
  const world = blockWorld([[5, 10, 5, blocks.GRASS]]);
  const mesh = mesher.buildChunkMesh(world, 0, 0);
  assert.strictEqual(mesh.opaque.positions.length, 72);
  assert.strictEqual(mesh.opaque.normals.length, 72);
  assert.strictEqual(mesh.opaque.colors.length, 72);
  // 6 faces x 2 triangles x 3 indices per the mesh layout.
  assert.strictEqual(mesh.opaque.indices.length, 36);
  assert.strictEqual(mesh.water.positions.length, 0);
  assert.strictEqual(mesh.water.normals.length, 0);
  assert.strictEqual(mesh.water.colors.length, 0);
  assert.strictEqual(mesh.water.indices.length, 0);

  // The top face uses the contract corner order c3, c7, c6, c2.
  assert.deepStrictEqual(
    Array.from(mesh.opaque.positions.slice(0, 12)),
    [5, 11, 5, 5, 11, 6, 6, 11, 6, 6, 11, 5]
  );

  // Every face winds counter-clockwise seen from outside the face.
  const p = mesh.opaque.positions;
  const idx = mesh.opaque.indices;
  const n = mesh.opaque.normals;
  for (let f = 0; f < 6; f++) {
    const a = idx[f * 6] * 3;
    const b = idx[f * 6 + 1] * 3;
    const c = idx[f * 6 + 2] * 3;
    const ax = p[b] - p[a];
    const ay = p[b + 1] - p[a + 1];
    const az = p[b + 2] - p[a + 2];
    const bx = p[c] - p[a];
    const by = p[c + 1] - p[a + 1];
    const bz = p[c + 2] - p[a + 2];
    const dot = (ay * bz - az * by) * n[a] + (az * bx - ax * bz) * n[a + 1] + (ax * by - ay * bx) * n[a + 2];
    assert.ok(dot > 0, 'face ' + f + ' winds outward');
  }
});

test('two adjacent blocks produce 10 faces', () => {
  const world = blockWorld([[5, 10, 5, blocks.STONE], [6, 10, 5, blocks.STONE]]);
  const mesh = mesher.buildChunkMesh(world, 0, 0);
  assert.strictEqual(mesh.opaque.positions.length, 40 * 3);
  assert.strictEqual(mesh.opaque.indices.length, 60);
  // The shared face is gone: no +-X face at x = 6, one on each outer side.
  assert.strictEqual(verticesWithNormalAtX(mesh.opaque, 1, 0, 0, 6), 0);
  assert.strictEqual(verticesWithNormalAtX(mesh.opaque, -1, 0, 0, 6), 0);
  assert.strictEqual(verticesWithNormalAtX(mesh.opaque, 1, 0, 0, 7), 4);
  assert.strictEqual(verticesWithNormalAtX(mesh.opaque, -1, 0, 0, 5), 4);
});

test('two adjacent leaves emit the faces between them', () => {
  const world = blockWorld([[5, 10, 5, blocks.LEAVES], [6, 10, 5, blocks.LEAVES]]);
  const mesh = mesher.buildChunkMesh(world, 0, 0);
  assert.strictEqual(mesh.opaque.indices.length, 72);
  // The face between the leaves exists on both sides at x = 6.
  assert.strictEqual(verticesWithNormalAtX(mesh.opaque, 1, 0, 0, 6), 4);
  assert.strictEqual(verticesWithNormalAtX(mesh.opaque, -1, 0, 0, 6), 4);
});

test('hidden faces are removed', () => {
  const world = {
    getBlock(x, y, z) {
      return y >= 0 && y < 64 ? blocks.STONE : blocks.AIR;
    }
  };
  const mesh = mesher.buildChunkMesh(world, 0, 0);
  // A solid chunk exposes only the top layer: 256 faces instead of 16384 * 6.
  assert.strictEqual(mesh.opaque.indices.length, 256 * 6);
  const n = mesh.opaque.normals;
  for (let v = 0; v < n.length; v += 3) {
    assert.strictEqual(n[v], 0);
    assert.strictEqual(n[v + 1], 1);
    assert.strictEqual(n[v + 2], 0);
  }
  assert.strictEqual(mesh.water.indices.length, 0);
});

test('the world bottom emits no faces', () => {
  const world = blockWorld([[5, 0, 5, blocks.STONE]]);
  const mesh = mesher.buildChunkMesh(world, 0, 0);
  assert.strictEqual(mesh.opaque.indices.length, 30);
  const n = mesh.opaque.normals;
  for (let v = 0; v < n.length; v += 3) {
    assert.notStrictEqual(n[v + 1], -1);
  }
});

test('water top faces sit at 0.875', () => {
  const world = blockWorld([[2, 10, 3, blocks.WATER]]);
  const mesh = mesher.buildChunkMesh(world, 0, 0);
  assert.strictEqual(mesh.water.indices.length, 36);
  assert.strictEqual(mesh.opaque.indices.length, 0);
  let lowered = 0;
  let full = 0;
  const p = mesh.water.positions;
  for (let v = 1; v < p.length; v += 3) {
    if (p[v] === 10.875) lowered++;
    else if (p[v] === 10 || p[v] === 11) full++;
  }
  assert.strictEqual(lowered, 4);
  assert.strictEqual(full, 20);
});

test('water emits a face only towards air', () => {
  const world = blockWorld([[2, 10, 3, blocks.WATER], [3, 10, 3, blocks.STONE]]);
  const mesh = mesher.buildChunkMesh(world, 0, 0);
  assert.strictEqual(mesh.water.indices.length, 30);
});

test('output is byte-identical across two calls', () => {
  const world = blockWorld([
    [5, 10, 5, blocks.GRASS],
    [6, 10, 5, blocks.WATER],
    [6, 11, 5, blocks.LEAVES]
  ]);
  const a = mesher.buildChunkMesh(world, 0, 0);
  const b = mesher.buildChunkMesh(world, 0, 0);
  for (const key of ['opaque', 'water']) {
    assert.deepStrictEqual(a[key].positions, b[key].positions);
    assert.deepStrictEqual(a[key].normals, b[key].normals);
    assert.deepStrictEqual(a[key].colors, b[key].colors);
    assert.deepStrictEqual(a[key].indices, b[key].indices);
  }
});

test('face colours follow the shading formula', () => {
  const world = blockWorld([[5, 10, 5, blocks.GRASS]]);
  const mesh = mesher.buildChunkMesh(world, 0, 0);
  const entry = blocks.get(blocks.GRASS);
  const colors = mesh.opaque.colors;
  for (let f = 0; f < 6; f++) {
    const base = f === 0 ? entry.colors.top : f === 1 ? entry.colors.bottom : entry.colors.side;
    const variation = hashInt(5, 10, 5, f) % 13 - 6;
    const expected = shadedColor(base, FACE_SHADES[f], 1.0, variation);
    for (let k = 0; k < 4; k++) {
      const v = (f * 4 + k) * 3;
      assert.deepStrictEqual([colors[v], colors[v + 1], colors[v + 2]], expected);
    }
  }
});

test('corner darkening counts only opaque neighbours', () => {
  const stone = blocks.get(blocks.STONE);
  const topVariation = hashInt(5, 10, 5, 0) % 13 - 6;

  // A stone one step diagonally above the +X side darkens the matching corners.
  const one = blockWorld([[5, 10, 5, blocks.STONE], [6, 11, 5, blocks.STONE]]);
  const meshOne = mesher.buildChunkMesh(one, 0, 0);
  const topOne = faceVertices(meshOne.opaque, 1, 11);
  assert.strictEqual(topOne.length, 4);
  assert.deepStrictEqual(topOne[0], shadedColor(stone.colors.top, 1.0, 1.0, topVariation));
  assert.deepStrictEqual(topOne[1], shadedColor(stone.colors.top, 1.0, 1.0, topVariation));
  assert.deepStrictEqual(topOne[2], shadedColor(stone.colors.top, 1.0, 0.87, topVariation));
  assert.deepStrictEqual(topOne[3], shadedColor(stone.colors.top, 1.0, 0.87, topVariation));

  // Two opaque neighbours meeting at one corner drop it to the darkest step.
  const two = blockWorld([
    [5, 10, 5, blocks.STONE],
    [6, 11, 5, blocks.STONE],
    [5, 11, 6, blocks.STONE]
  ]);
  const meshTwo = mesher.buildChunkMesh(two, 0, 0);
  const topTwo = faceVertices(meshTwo.opaque, 1, 11);
  assert.strictEqual(topTwo.length, 4);
  assert.deepStrictEqual(topTwo[2], shadedColor(stone.colors.top, 1.0, 0.5, topVariation));

  // Leaves never darken corners.
  const leaves = blockWorld([[5, 10, 5, blocks.STONE], [6, 11, 5, blocks.LEAVES]]);
  const meshLeaves = mesher.buildChunkMesh(leaves, 0, 0);
  const topLeaves = faceVertices(meshLeaves.opaque, 1, 11);
  assert.strictEqual(topLeaves.length, 4);
  for (const color of topLeaves) {
    assert.deepStrictEqual(color, shadedColor(stone.colors.top, 1.0, 1.0, topVariation));
  }
});

test('faces are read across chunk borders', () => {
  const alone = blockWorld([[-16, 10, 5, blocks.STONE]]);
  const meshAlone = mesher.buildChunkMesh(alone, -1, 0);
  assert.strictEqual(meshAlone.opaque.indices.length, 36);
  let minX = Infinity;
  for (let v = 0; v < meshAlone.opaque.positions.length; v += 3) {
    minX = Math.min(minX, meshAlone.opaque.positions[v]);
  }
  assert.strictEqual(minX, 0);

  // The neighbour sits in chunk (-2, 0) and hides the -X face.
  const withNeighbour = blockWorld([[-16, 10, 5, blocks.STONE], [-17, 10, 5, blocks.STONE]]);
  const meshNeighbour = mesher.buildChunkMesh(withNeighbour, -1, 0);
  assert.strictEqual(meshNeighbour.opaque.indices.length, 30);
});

test('an empty chunk yields empty meshes', () => {
  const mesh = mesher.buildChunkMesh(blockWorld([]), 0, 0);
  for (const key of ['opaque', 'water']) {
    assert.strictEqual(mesh[key].positions.length, 0);
    assert.strictEqual(mesh[key].normals.length, 0);
    assert.strictEqual(mesh[key].colors.length, 0);
    assert.strictEqual(mesh[key].indices.length, 0);
  }
});

test('a full chunk meshes quickly', () => {
  const world = {
    getBlock(x, y, z) {
      return y >= 0 && y < 64 ? blocks.STONE : blocks.AIR;
    }
  };
  const start = process.hrtime.bigint();
  mesher.buildChunkMesh(world, 0, 0);
  const elapsedMs = Number(process.hrtime.bigint() - start) / 1e6;
  assert.ok(elapsedMs < 500, 'meshing a chunk took ' + elapsedMs + 'ms');
});