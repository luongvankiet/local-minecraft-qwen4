'use strict';
const test = require('node:test');
const assert = require('node:assert');

require('../src/core.js');
require('../src/blocks.js');
require('../src/items.js');
require('../src/figures.js');
const blocks = globalThis.VX.blocks;
const items = globalThis.VX.items;
const figures = globalThis.VX.figures;

const EPS = 1e-6;

function bounds(f) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < f.positions.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const v = f.positions[i + k];
      if (v < min[k]) min[k] = v;
      if (v > max[k]) max[k] = v;
    }
  }
  return { min, max };
}

// A figure is valid mesh data: consistent typed-array lengths, finite values,
// indices in range and in [v0, v1, v2, v0, v2, v3] quads, every quad a closed
// rectangle, and every triangle wound counter-clockwise seen from outside
// (its geometric normal agrees with the stored face normal).
function assertValidFigure(f, label) {
  assert.ok(f.positions instanceof Float32Array, label + ': positions are Float32Array');
  assert.ok(f.normals instanceof Float32Array, label + ': normals are Float32Array');
  assert.ok(f.colors instanceof Uint8Array, label + ': colors are Uint8Array');
  assert.ok(f.indices instanceof Uint32Array, label + ': indices are Uint32Array');
  assert.strictEqual(f.positions.length % 3, 0, label + ': positions are 3 floats per vertex');
  assert.strictEqual(f.normals.length, f.positions.length, label + ': normals match positions');
  assert.strictEqual(f.colors.length, f.positions.length, label + ': colors match positions');
  assert.strictEqual(f.indices.length % 3, 0, label + ': indices are a multiple of 3');
  const vcount = f.positions.length / 3;
  for (const v of f.positions) assert.ok(Number.isFinite(v), label + ': finite position');
  for (const v of f.normals) assert.ok(Number.isFinite(v), label + ': finite normal');
  for (const i of f.indices) assert.ok(i >= 0 && i < vcount, label + ': index in range');

  for (let q = 0; q < f.indices.length; q += 6) {
    const i = f.indices;
    assert.strictEqual(i[q], i[q + 3], label + ': quad starts and ends at v0');
    assert.strictEqual(i[q + 2], i[q + 4], label + ': quad uses v0, v2 diagonal');
    const p = (vi) => [f.positions[vi * 3], f.positions[vi * 3 + 1], f.positions[vi * 3 + 2]];
    const a = p(i[q]);
    const b = p(i[q + 1]);
    const c = p(i[q + 2]);
    const d = p(i[q + 5]);
    const sub = (u, v) => [u[0] - v[0], u[1] - v[1], u[2] - v[2]];
    const dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
    const len = (u) => Math.sqrt(dot(u, u));
    const e1 = sub(b, a);
    const e2 = sub(c, b);
    const e3 = sub(d, c);
    const e4 = sub(a, d);
    assert.ok(Math.abs(dot(e1, e2)) < 1e-4, label + ': quad corner is square');
    assert.ok(Math.abs(dot(e2, e3)) < 1e-4, label + ': quad corner is square');
    assert.ok(Math.abs(len(e1) - len(e3)) < 1e-4, label + ': quad sides match');
    assert.ok(Math.abs(len(e2) - len(e4)) < 1e-4, label + ': quad sides match');
  }

  for (let t = 0; t < f.indices.length; t += 3) {
    const p = (vi) => [f.positions[vi * 3], f.positions[vi * 3 + 1], f.positions[vi * 3 + 2]];
    const a = p(f.indices[t]);
    const b = p(f.indices[t + 1]);
    const c = p(f.indices[t + 2]);
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const cross = [
      e1[1] * e2[2] - e1[2] * e2[1],
      e1[2] * e2[0] - e1[0] * e2[2],
      e1[0] * e2[1] - e1[1] * e2[0]
    ];
    const n0 = [f.normals[f.indices[t] * 3], f.normals[f.indices[t] * 3 + 1], f.normals[f.indices[t] * 3 + 2]];
    assert.ok(Math.abs(Math.sqrt(n0[0] * n0[0] + n0[1] * n0[1] + n0[2] * n0[2]) - 1) < EPS,
      label + ': normals are unit');
    const dot = cross[0] * n0[0] + cross[1] * n0[1] + cross[2] * n0[2];
    assert.ok(dot > EPS, label + ': winding is counter-clockwise seen from outside');
  }
}

// The transform Part 15 applies: rotate about +Y by yaw, then translate.
function place(f, x, y, z, yaw) {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const out = new Float32Array(f.positions.length);
  for (let i = 0; i < f.positions.length; i += 3) {
    const px = f.positions[i];
    const py = f.positions[i + 1];
    const pz = f.positions[i + 2];
    out[i] = px * c + pz * s + x;
    out[i + 1] = py + y;
    out[i + 2] = -px * s + pz * c + z;
  }
  return out;
}

function boundsOfArray(arr) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < arr.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const v = arr[i + k];
      if (v < min[k]) min[k] = v;
      if (v > max[k]) max[k] = v;
    }
  }
  return { min, max };
}

function sameArrays(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

const REST_PLAYER = { walkPhase: 0, sprint: false, swing: 0, flash: false, held: null };

test('every figure is valid mesh data', () => {
  const list = [
    ['player rest', figures.player(REST_PLAYER)],
    ['player mid-stride', figures.player({ walkPhase: 1.1, sprint: true, swing: 0.5, flash: true, held: items.WOOD_AXE })],
    ['murk rest', figures.murk({ walkPhase: 0, flash: false })],
    ['murk flashing', figures.murk({ walkPhase: 2.2, flash: true })],
    ['cow rest', figures.cow({ walkPhase: 0 })],
    ['cow stride', figures.cow({ walkPhase: 4.4 })],
    ['pig rest', figures.pig({ walkPhase: 0 })],
    ['pig stride', figures.pig({ walkPhase: 5.1 })]
  ];
  for (let id = 1; id <= 20; id++) list.push(['held ' + id, figures.held(id)]);
  list.push(['held null', figures.held(null)]);
  for (const seed of [0, 1, 2, 42, 12345]) list.push(['burst ' + seed, figures.burst(seed)]);
  for (const [label, f] of list) assertValidFigure(f, label);
});

test('the player figure is 1.8 high and at most 1.0 wide in x and z', () => {
  const p = figures.player(REST_PLAYER);
  const { min, max } = bounds(p);
  assert.ok(Math.abs(min[1]) < EPS, 'feet at y 0');
  assert.ok(Math.abs(max[1] - 1.8) < EPS, 'height is 1.8');
  assert.ok(max[0] - min[0] <= 1.0 + EPS, 'x width at most 1.0');
  assert.ok(max[2] - min[2] <= 1.0 + EPS, 'z depth at most 1.0');

  // Held items keep the figure inside the same footprint.
  for (let id = 1; id <= 20; id++) {
    const f = figures.player({ walkPhase: 0, sprint: false, swing: 0, flash: false, held: id });
    const b = bounds(f);
    assert.ok(b.max[0] - b.min[0] <= 1.0 + EPS, 'held ' + id + ' keeps x width');
    assert.ok(b.max[2] - b.min[2] <= 1.0 + EPS, 'held ' + id + ' keeps z depth');
    assert.ok(b.max[0] <= 0.5 + EPS && b.min[0] >= -0.5 - EPS, 'held ' + id + ' stays near the body');
  }
  const swinging = figures.player({ walkPhase: 3.14, sprint: true, swing: 1, flash: false, held: null });
  const sb = bounds(swinging);
  assert.ok(sb.max[2] - sb.min[2] <= 1.0 + EPS, 'full swing keeps z depth');
});

test('creature heights match their movement heights', () => {
  const murk = bounds(figures.murk({ walkPhase: 0, flash: false }));
  assert.ok(Math.abs(murk.min[1]) < EPS, 'murk feet at y 0');
  assert.ok(murk.max[1] <= 0.95 + EPS, 'murk at most 0.95 high');
  assert.ok(murk.max[0] - murk.min[0] <= 0.8 + EPS, 'murk at most 0.8 wide');
  // The body is 0.6 deep; the eyes sit slightly proud of the front face.
  assert.ok(murk.max[2] - murk.min[2] <= 0.65 + EPS, 'murk body 0.6 deep plus proud eyes');

  const cow = bounds(figures.cow({ walkPhase: 0 }));
  assert.ok(Math.abs(cow.min[1]) < EPS, 'cow feet at y 0');
  assert.ok(cow.max[1] <= 1.4 + EPS, 'cow at most 1.4 high');
  // The body is 0.55 wide; the darker patch sits slightly proud of it.
  assert.ok(cow.max[0] - cow.min[0] <= 0.6 + EPS, 'cow body 0.55 wide plus proud patch');

  const pig = bounds(figures.pig({ walkPhase: 0 }));
  assert.ok(Math.abs(pig.min[1]) < EPS, 'pig feet at y 0');
  assert.ok(pig.max[1] <= 1.1 + EPS, 'pig at most 1.1 high');
  assert.ok(pig.max[0] - pig.min[0] <= 0.5 + EPS, 'pig body at most 0.5 wide');
});

test('the hit flash makes every colour strictly brighter', () => {
  for (const build of [
    (flash) => figures.player({ walkPhase: 0.7, sprint: true, swing: 0.3, flash, held: items.STONE_PICK }),
    (flash) => figures.murk({ walkPhase: 1.9, flash })
  ]) {
    const plain = build(false);
    const flashed = build(true);
    assert.strictEqual(plain.colors.length, flashed.colors.length);
    let brighter = 0;
    for (let i = 0; i < plain.colors.length; i++) {
      assert.ok(flashed.colors[i] >= plain.colors[i], 'flash never darkens');
      if (flashed.colors[i] > plain.colors[i]) brighter++;
    }
    assert.ok(brighter === plain.colors.length, 'every colour channel is strictly brighter');
  }
});

test('different walk phases move the limbs', () => {
  for (const build of [
    (p) => figures.player({ walkPhase: p, sprint: false, swing: 0, flash: false, held: null }),
    (p) => figures.murk({ walkPhase: p, flash: false }),
    (p) => figures.cow({ walkPhase: p }),
    (p) => figures.pig({ walkPhase: p })
  ]) {
    assert.ok(!sameArrays(build(0).positions, build(1.1).positions), 'positions change with walkPhase');
  }

  // At a quarter stride the left foot is forward (towards -Z) and the right
  // foot back, swinging from the hip pivot.
  const p = figures.player({ walkPhase: Math.PI / 2, sprint: false, swing: 0, flash: false, held: null });
  const b = bounds(p);
  assert.ok(b.min[2] < -0.3, 'one foot swings forward');
  assert.ok(b.max[2] > 0.3, 'the other foot swings back');
  const sprint = figures.player({ walkPhase: Math.PI / 2, sprint: true, swing: 0, flash: false, held: null });
  assert.ok(bounds(sprint).min[2] < b.min[2], 'sprinting swings wider');

  // The harvest swing raises the right arm: the hand reaches well forward.
  const rest = figures.player({ walkPhase: 0, sprint: false, swing: 0, flash: false, held: null });
  const swinging = figures.player({ walkPhase: 0, sprint: false, swing: 0.5, flash: false, held: null });
  assert.ok(bounds(swinging).min[2] < bounds(rest).min[2] - 0.2, 'the harvesting arm swings forward');

  // The murk's four short legs swing from their hips too.
  const murk = figures.murk({ walkPhase: Math.PI / 2, flash: false });
  let footMin = Infinity;
  let footMax = -Infinity;
  for (let i = 0; i < murk.positions.length; i += 3) {
    if (murk.positions[i + 1] < 0.2) {
      if (murk.positions[i + 2] < footMin) footMin = murk.positions[i + 2];
      if (murk.positions[i + 2] > footMax) footMax = murk.positions[i + 2];
    }
  }
  assert.ok(footMin < -0.1 && footMax > 0.1, 'murk legs stride fore and aft');
});

test('held figures cover every item and reject invalid ids', () => {
  for (let id = 1; id <= 20; id++) {
    const f = figures.held(id);
    assert.ok(f.indices.length > 0, 'held ' + id + ' is not empty');
    assert.ok(f.positions.length > 0);
  }
  for (const bad of [null, undefined, 0, -1, 21, 99.5]) {
    const f = figures.held(bad);
    assert.strictEqual(f.positions.length, 0, 'held ' + bad + ' has no positions');
    assert.strictEqual(f.normals.length, 0);
    assert.strictEqual(f.colors.length, 0);
    assert.strictEqual(f.indices.length, 0);
  }

  // A block held item is a 0.4 cube in the block's colours, origin at the
  // bottom corner of the grip.
  const grass = figures.held(blocks.GRASS);
  const gb = bounds(grass);
  for (let k = 0; k < 3; k++) {
    assert.ok(Math.abs(gb.min[k]) < EPS, 'block cube corner at the origin');
    assert.ok(Math.abs(gb.max[k] - 0.4) < EPS, 'block cube side 0.4');
  }
  const colorsOf = blocks.get(blocks.GRASS).colors;
  const shadeOf = (n) =>
    n[1] === 1 ? 1.00 : n[1] === -1 ? 0.55 : n[0] !== 0 ? 0.80 : 0.70;
  const seen = { top: 0, bottom: 0, side: 0 };
  for (let q = 0; q < grass.indices.length; q += 6) {
    const vi = grass.indices[q];
    const n = [grass.normals[vi * 3], grass.normals[vi * 3 + 1], grass.normals[vi * 3 + 2]];
    const base = n[1] === 1 ? colorsOf.top : n[1] === -1 ? colorsOf.bottom : colorsOf.side;
    const shade = shadeOf(n);
    const expected = [
      Math.round(base[0] * shade), Math.round(base[1] * shade), Math.round(base[2] * shade)
    ];
    for (let k = 0; k < 4; k++) {
      const cj = grass.indices[q + k];
      assert.deepStrictEqual(
        [grass.colors[cj * 3], grass.colors[cj * 3 + 1], grass.colors[cj * 3 + 2]], expected);
    }
    if (n[1] === 1) seen.top++;
    else if (n[1] === -1) seen.bottom++;
    else seen.side++;
  }
  assert.deepStrictEqual(seen, { top: 1, bottom: 1, side: 4 }, 'every face uses the block colour');

  // A tool is gripped at the centre of its handle: the handle hangs 0.25
  // below the origin.
  for (const id of [items.WOOD_AXE, items.STONE_PICK, items.WOOD_SHOVEL]) {
    const tb = bounds(figures.held(id));
    assert.ok(Math.abs(tb.min[1] + 0.25) < EPS, 'tool handle centred on the grip');
  }

  // The stick is a thin box and the food small boxes.
  const stick = bounds(figures.held(items.STICK));
  assert.ok(stick.max[0] - stick.min[0] <= 0.08 + EPS, 'the stick is thin');
  for (const id of [items.BEEF, items.PORK]) {
    const fb = bounds(figures.held(id));
    assert.ok(fb.max[0] - fb.min[0] <= 0.24 + EPS && fb.max[1] - fb.min[1] <= 0.16 + EPS,
      'food is a small box');
  }

  // The player holds a valid item in the right hand.
  const holding = figures.player({ walkPhase: 0, sprint: false, swing: 0, flash: false, held: items.STICK });
  assert.ok(!sameArrays(holding.positions, figures.player(REST_PLAYER).positions),
    'the held item changes the player figure');
});

test('face shades are baked like the mesher', () => {
  // Every quad of the player head (the 0.5 cube from y 1.3 to 1.8) carries
  // one base colour times the shade of its face normal.
  const p = figures.player(REST_PLAYER);
  const head = [222, 184, 148];
  const shadeOf = (n) =>
    n[1] === 1 ? 1.00 : n[1] === -1 ? 0.55 : n[0] !== 0 ? 0.80 : 0.70;
  let quads = 0;
  for (let q = 0; q < p.indices.length; q += 6) {
    const i = p.indices[q];
    const n = [p.normals[i * 3], p.normals[i * 3 + 1], p.normals[i * 3 + 2]];
    let inHead = true;
    for (let k = 0; k < 4; k++) {
      const vi = p.indices[q + k] * 3;
      const x = p.positions[vi];
      const y = p.positions[vi + 1];
      const z = p.positions[vi + 2];
      if (y < 1.3 - EPS || y > 1.8 + EPS || x < -0.25 - EPS || x > 0.25 + EPS ||
        z < -0.25 - EPS || z > 0.25 + EPS) {
        inHead = false;
        break;
      }
    }
    if (!inHead) continue;
    quads++;
    const shade = shadeOf(n);
    for (let k = 0; k < 4; k++) {
      const vi = p.indices[q + k];
      assert.deepStrictEqual(
        [p.colors[vi * 3], p.colors[vi * 3 + 1], p.colors[vi * 3 + 2]],
        [Math.round(head[0] * shade), Math.round(head[1] * shade), Math.round(head[2] * shade)],
        'head face shade for normal ' + n.join(','));
    }
  }
  assert.strictEqual(quads, 6, 'the head is a closed cube of six quads');
});

// The centre of the vertices at foot level: the origin is the centre of the
// footprint, while heads, eyes and snouts reach past it towards -Z.
function footCentre(f) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < f.positions.length; i += 3) {
    if (f.positions[i + 1] > 0.02) continue;
    if (f.positions[i] < minX) minX = f.positions[i];
    if (f.positions[i] > maxX) maxX = f.positions[i];
    if (f.positions[i + 2] < minZ) minZ = f.positions[i + 2];
    if (f.positions[i + 2] > maxZ) maxZ = f.positions[i + 2];
  }
  return [(minX + maxX) / 2, (minZ + maxZ) / 2];
}

// The same for a placed position array whose feet sit at y = feetY.
function footCentreOfArray(arr, feetY) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < arr.length; i += 3) {
    if (arr[i + 1] > feetY + 0.02) continue;
    if (arr[i] < minX) minX = arr[i];
    if (arr[i] > maxX) maxX = arr[i];
    if (arr[i + 2] < minZ) minZ = arr[i + 2];
    if (arr[i + 2] > maxZ) maxZ = arr[i + 2];
  }
  return [(minX + maxX) / 2, (minZ + maxZ) / 2];
}

test('figures stand on their feet and face the given yaw', () => {
  const cases = [
    ['player', figures.player(REST_PLAYER), 0.25],
    ['murk', figures.murk({ walkPhase: 0, flash: false }), 0.35],
    ['cow', figures.cow({ walkPhase: 0 }), 0.92],
    ['pig', figures.pig({ walkPhase: 0 }), 0.72]
  ];
  for (const [label, f, front] of cases) {
    // At the rest pose the feet are centred on the origin and the front
    // faces -Z.
    const rest = bounds(f);
    assert.ok(Math.abs(rest.min[1]) < EPS, label + ': feet at y 0');
    const [cx, cz] = footCentre(f);
    assert.ok(Math.abs(cx) < EPS, label + ': footprint centred in x');
    assert.ok(Math.abs(cz) < EPS, label + ': footprint centred in z');
    assert.ok(Math.abs(rest.min[2] + front) < EPS, label + ': front at -Z');

    // Placed by Part 15 at (10, 5, -3) and turned left a quarter turn: the
    // feet stay on the ground, the footprint stays centred, and the front
    // now points west (-X), the yaw convention.
    const placed = place(f, 10, 5, -3, Math.PI / 2);
    const pb = boundsOfArray(placed);
    assert.ok(Math.abs(pb.min[1] - 5) < EPS, label + ': feet on the ground');
    const [pcx, pcz] = footCentreOfArray(placed, 5);
    assert.ok(Math.abs(pcx - 10) < EPS, label + ': footprint centred in x');
    assert.ok(Math.abs(pcz + 3) < EPS, label + ': footprint centred in z');
    assert.ok(Math.abs(pb.min[0] - (10 - front)) < EPS, label + ': faces the yaw');
  }
});

test('the murk burst is eight cubes, deterministic per seed', () => {
  const a = figures.burst(1);
  const b = figures.burst(1);
  const c = figures.burst(2);
  assert.ok(sameArrays(a.positions, b.positions) && sameArrays(a.colors, b.colors)
    && sameArrays(a.indices, b.indices), 'burst(1) is identical');
  assert.ok(!sameArrays(a.positions, c.positions), 'burst(1) differs from burst(2)');
  assert.strictEqual(a.indices.length, 8 * 36, 'eight cubes of six faces');
  const bb = bounds(a);
  assert.ok(bb.max[0] <= 0.6 && bb.min[0] >= -0.6, 'scattered within about 0.5');
  assert.ok(bb.max[2] <= 0.6 && bb.min[2] >= -0.6);
  assert.ok(bb.max[1] <= 0.6 && bb.min[1] >= 0, 'above the death point');
});

test('every figure is deterministic for the same inputs', () => {
  const poses = [
    () => figures.player({ walkPhase: 2.3, sprint: true, swing: 0.6, flash: true, held: items.BEEF }),
    () => figures.murk({ walkPhase: 0.9, flash: true }),
    () => figures.cow({ walkPhase: 3.3 }),
    () => figures.pig({ walkPhase: 3.3 }),
    () => figures.held(items.STONE_SHOVEL),
    () => figures.burst(99)
  ];
  for (const build of poses) {
    const a = build();
    const b = build();
    assert.ok(a.positions.length > 0);
    assert.ok(sameArrays(a.positions, b.positions), 'same inputs, same positions');
    assert.ok(sameArrays(a.normals, b.normals), 'same inputs, same normals');
    assert.ok(sameArrays(a.colors, b.colors), 'same inputs, same colors');
    assert.ok(sameArrays(a.indices, b.indices), 'same inputs, same indices');
  }
});

test('all poses the game passes produce valid figures', () => {
  const phases = [0, 0.7, 1.57, 2.5, 4.2, 5.9, 100.5];
  const heldIds = [null, 1, 6, 9, 12, 13, 16, 18, 19, 20];
  for (const walkPhase of phases) {
    for (const sprint of [false, true]) {
      for (const swing of [0, 0.25, 0.5, 0.75, 1]) {
        for (const flash of [false, true]) {
          for (const held of heldIds) {
            assertValidFigure(
              figures.player({ walkPhase, sprint, swing, flash, held }),
              'player pose ' + walkPhase + ',' + sprint + ',' + swing + ',' + flash + ',' + held);
          }
        }
      }
    }
    assertValidFigure(figures.murk({ walkPhase, flash: true }), 'murk pose ' + walkPhase);
    assertValidFigure(figures.cow({ walkPhase }), 'cow pose ' + walkPhase);
    assertValidFigure(figures.pig({ walkPhase }), 'pig pose ' + walkPhase);
  }
});