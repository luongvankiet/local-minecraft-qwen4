'use strict';
const test = require('node:test');
const assert = require('node:assert');

// Stand-ins for the browser environment src/main.js needs while it loads.
let rafQueue = [];
let rafNow = 0;

function makeElement(id) {
  return {
    id: id || '',
    hidden: false,
    className: '',
    textContent: '',
    innerHTML: '',
    style: {},
    children: [],
    listeners: {},
    appendChild(child) {
      this.children.push(child);
    },
    classList: { toggle() {}, add() {}, remove() {} },
    addEventListener(type, fn) {
      (this.listeners[type] || (this.listeners[type] = [])).push(fn);
    },
    querySelector() {
      return { setAttribute() {} };
    },
    clientWidth: 1280,
    clientHeight: 720
  };
}

const GL_CONSTANTS = [
  'DEPTH_TEST', 'CULL_FACE', 'BACK', 'CCW', 'BLEND', 'SRC_ALPHA', 'ONE_MINUS_SRC_ALPHA',
  'VERTEX_SHADER', 'FRAGMENT_SHADER', 'COMPILE_STATUS', 'LINK_STATUS',
  'ARRAY_BUFFER', 'ELEMENT_ARRAY_BUFFER', 'STATIC_DRAW', 'FLOAT', 'UNSIGNED_BYTE', 'UNSIGNED_INT',
  'TRIANGLES', 'LINES', 'COLOR_BUFFER_BIT', 'DEPTH_BUFFER_BIT'
];

const GL_METHODS = [
  'createShader', 'shaderSource', 'compileShader', 'getShaderParameter', 'getShaderInfoLog',
  'createProgram', 'attachShader', 'linkProgram', 'getProgramParameter', 'getProgramInfoLog',
  'deleteShader', 'deleteProgram', 'getUniformLocation', 'getAttribLocation',
  'createVertexArray', 'createBuffer', 'bindVertexArray', 'bindBuffer', 'bufferData',
  'enableVertexAttribArray', 'vertexAttribPointer', 'deleteVertexArray', 'deleteBuffer',
  'viewport', 'clearColor', 'clear', 'enable', 'disable', 'cullFace', 'frontFace',
  'useProgram', 'uniformMatrix4fv', 'uniform3f', 'uniform1f', 'depthMask', 'blendFunc',
  'drawElements', 'drawArrays'
];

function makeGL() {
  let nextId = 1;
  const gl = { calls: [], counts: Object.create(null), deleted: 0 };
  for (const name of GL_CONSTANTS) gl[name] = nextId++;
  for (const name of GL_METHODS) {
    gl[name] = function (...args) {
      gl.calls.push(name);
      gl.counts[name] = (gl.counts[name] || 0) + 1;
      if (name === 'getShaderParameter' || name === 'getProgramParameter') return true;
      if (name === 'deleteBuffer' || name === 'deleteVertexArray') gl.deleted++;
      if (name === 'createShader' || name === 'createProgram' ||
          name === 'createVertexArray' || name === 'createBuffer') return { glHandle: nextId++ };
      return null;
    };
  }
  return gl;
}

function makeStorage() {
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

const gl = makeGL();
const storage = makeStorage();
const canvas = makeElement('canvas');
canvas.width = 0;
canvas.height = 0;
canvas.getContext = function (type) {
  return type === 'webgl2' ? gl : null;
};

globalThis.window = {
  listeners: {},
  addEventListener(type, fn) {
    (this.listeners[type] || (this.listeners[type] = [])).push(fn);
  },
  innerWidth: 1280,
  innerHeight: 720
};
globalThis.location = { search: '?seed=loamlands&nolock=1' };
globalThis.localStorage = storage;
const elements = { canvas };
globalThis.document = {
  listeners: {},
  pointerLockElement: null,
  getElementById(id) {
    if (!elements[id]) elements[id] = makeElement(id);
    return elements[id];
  },
  createElement() {
    return makeElement();
  },
  addEventListener(type, fn) {
    (this.listeners[type] || (this.listeners[type] = [])).push(fn);
  }
};

let lockRequests = 0;
let lockGranted = false;
canvas.requestPointerLock = function () {
  lockRequests++;
  if (lockGranted) {
    globalThis.document.pointerLockElement = canvas;
    for (const fn of globalThis.document.listeners.pointerlockchange || []) fn();
  }
};
globalThis.requestAnimationFrame = function (cb) {
  rafQueue.push(cb);
  return rafQueue.length;
};

require('../src/core.js');
require('../src/blocks.js');
require('../src/items.js');
require('../src/world.js');
require('../src/mesher.js');
require('../src/physics.js');
require('../src/renderer.js');
require('../src/ui.js');
require('../src/inventory.js');
require('../src/crafting.js');
require('../src/harvest.js');
require('../src/icons.js');
require('../src/figures.js');
require('../src/creatures.js');
require('../src/vitals.js');
require('../src/sound.js');
require('../src/main.js');

const VX = globalThis.VX;
const boot = VX.debug.getState();
let treeSpot = null;

function runFrames(count) {
  for (let i = 0; i < count; i++) {
    const batch = rafQueue;
    rafQueue = [];
    rafNow += 16.7;
    for (const cb of batch) cb(rafNow);
  }
}

function runUntil(predicate, maxFrames) {
  for (let i = 0; i < maxFrames; i++) {
    runFrames(1);
    if (predicate()) return true;
  }
  return false;
}

function angleTo(eyeX, eyeY, eyeZ, tx, ty, tz) {
  const dx = tx - eyeX;
  const dy = ty - eyeY;
  const dz = tz - eyeZ;
  const horiz = Math.hypot(dx, dz);
  return { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, horiz) };
}

function countItem(itemId) {
  return VX.inventory.count(VX.debug.getInventory(), itemId);
}

// A creature sitting at the player's feet, aimed at straight down, is always
// in the crosshair and takes no knock-back (the hit direction has zero
// length), so hit loops are fully deterministic.
function lookDownAtFeet() {
  VX.debug.setLook(0, -1.5);
}

function aimAtCreature(id) {
  const creature = VX.debug.listCreatures().find((c) => c.id === id);
  assert.ok(creature, 'creature ' + id + ' is still there');
  const p = VX.debug.getState().player;
  const ang = angleTo(p.x, p.y + VX.core.PLAYER.eyeHeight, p.z, creature.x, creature.y + 0.4, creature.z);
  VX.debug.setLook(ang.yaw, ang.pitch);
}

// Scans the pure terrain around the spawn for a trunk block the player can
// stand near with clear sight, using a separate world for the sight check.
function findTreeHarvest() {
  const seed = boot.seed;
  const px = boot.player.x;
  const pz = boot.player.z;
  const probe = VX.world.create(seed);
  const pcx = Math.floor(px / 16);
  const pcz = Math.floor(pz / 16);
  const woods = [];
  for (let dz = -2; dz <= 2; dz++) {
    for (let dx = -2; dx <= 2; dx++) {
      const data = VX.world.generateChunk(seed, pcx + dx, pcz + dz);
      const ox0 = (pcx + dx) * 16;
      const oz0 = (pcz + dz) * 16;
      for (let i = 0; i < data.length; i++) {
        if (data[i] !== VX.blocks.WOOD) continue;
        const x = ox0 + (i % 16);
        const z = oz0 + (Math.floor(i / 16) % 16);
        const y = Math.floor(i / 256);
        const d = Math.hypot(x + 0.5 - px, z + 0.5 - pz);
        if (d <= 30) woods.push({ x, y, z, d });
      }
    }
  }
  woods.sort((a, b) => a.d - b.d);
  const offsets = [];
  for (let ox = -3; ox <= 3; ox++) {
    for (let oz = -3; oz <= 3; oz++) {
      const d = Math.hypot(ox, oz);
      if (d < 1.5 || d > 3.5 || (ox === 0 && oz === 0)) continue;
      offsets.push([ox, oz]);
    }
  }
  for (const wood of woods.slice(0, 40)) {
    for (const [ox, oz] of offsets) {
      const colX = wood.x + ox;
      const colZ = wood.z + oz;
      let surfaceY = -1;
      for (let y = 63; y >= 0; y--) {
        if (probe.getBlock(colX, y, colZ) !== 0) {
          surfaceY = y;
          break;
        }
      }
      if (surfaceY < 0) continue;
      const surfaceId = probe.getBlock(colX, surfaceY, colZ);
      if (!VX.blocks.isSolid(surfaceId) || VX.blocks.isLiquid(surfaceId)) continue;
      if (probe.getBlock(colX, surfaceY + 1, colZ) !== 0) continue;
      if (probe.getBlock(colX, surfaceY + 2, colZ) !== 0) continue;
      const standY = surfaceY + 1;
      if (Math.abs(standY - wood.y) > 3) continue;
      const standX = wood.x + 0.5 + ox;
      const standZ = wood.z + 0.5 + oz;
      const ang = angleTo(standX, standY + VX.core.PLAYER.eyeHeight, standZ,
        wood.x + 0.5, wood.y + 0.5, wood.z + 0.5);
      const hit = VX.physics.raycast(probe,
        { x: standX, y: standY, z: standZ, yaw: ang.yaw, pitch: ang.pitch }, 5);
      if (hit === null || hit.x !== wood.x || hit.y !== wood.y || hit.z !== wood.z) continue;
      return { standX, standY, standZ, yaw: ang.yaw, pitch: ang.pitch, target: wood };
    }
  }
  return null;
}

test('boots in survival mode, streams chunks and draws while the start screen is up', () => {
  assert.strictEqual(boot.seed, VX.core.hashSeed('loamlands'));
  assert.strictEqual(boot.time, 0.3);
  assert.strictEqual(boot.fps, 0);
  assert.strictEqual(boot.selected, 0);
  assert.strictEqual(boot.mode, 'survival');
  assert.strictEqual(boot.health, VX.items.MAX_HEALTH);
  assert.strictEqual(boot.view, 'first');
  assert.ok(boot.chunksLoaded >= 1);
  assert.deepStrictEqual(VX.debug.getInventory().slots, new Array(36).fill(null));

  const clearBefore = gl.counts.clear || 0;
  runFrames(300);

  const s = VX.debug.getState();
  assert.ok(s.time > 0.3 && s.time < 0.4, 'day advances: ' + s.time);
  assert.ok(s.fps > 0 && s.fps < 120, 'fps tracked: ' + s.fps);
  assert.ok(s.chunksLoaded > 150, 'chunks streamed in: ' + s.chunksLoaded);
  assert.strictEqual(gl.counts.clear - clearBefore, 300, 'one clear per frame');
  assert.ok(gl.counts.viewport >= 1, 'canvas sized before the first frame');
  assert.ok(gl.counts.drawElements > 0, 'chunks drawn');
  assert.strictEqual(gl.deleted, 0, 'nothing to clean up while just streaming');

  // The player does not move until the game is started.
  assert.strictEqual(s.player.x, boot.player.x);
  assert.strictEqual(s.player.y, boot.player.y);
  assert.strictEqual(s.player.z, boot.player.z);
});

test('harvests wood from a tree by holding the dig button', () => {
  treeSpot = findTreeHarvest();
  assert.ok(treeSpot, 'a tree with clear sight of a trunk is found near the spawn');
  VX.debug.setPosition(treeSpot.standX, treeSpot.standY, treeSpot.standZ);
  VX.debug.setLook(treeSpot.yaw, treeSpot.pitch);
  runFrames(2);

  assert.strictEqual(VX.debug.dig(), true, 'the press starts a hold on the trunk');
  // Wood takes 3.0 s by hand; 200 frames of 16.7 ms cover it.
  runFrames(200);

  const inv = VX.debug.getInventory();
  const woodSlot = inv.slots.findIndex((s) => s !== null && s.item === VX.blocks.WOOD);
  assert.strictEqual(woodSlot, 0, 'the wood lands in the first empty slot');
  assert.strictEqual(inv.slots[0].count, 1);

  const edits = JSON.parse(storage.getItem('loamlands:edits:' + boot.seed));
  const key = treeSpot.target.x + ',' + treeSpot.target.y + ',' + treeSpot.target.z;
  assert.strictEqual(edits[key], 0, 'the trunk block is dug out and the edit saved');
});
test('crafts planks, sticks and a workbench by hand and places the workbench', () => {
  assert.strictEqual(VX.debug.craft('planks', false), true);
  assert.strictEqual(countItem(VX.blocks.PLANKS), 3);
  assert.strictEqual(VX.debug.craft('sticks', false), true);
  assert.strictEqual(countItem(VX.items.STICK), 2);

  VX.debug.give(VX.blocks.WOOD, 1);
  assert.strictEqual(VX.debug.craft('planks', false), true);
  assert.strictEqual(countItem(VX.blocks.PLANKS), 5);
  assert.strictEqual(VX.debug.craft('workbench', false), true);
  assert.strictEqual(countItem(VX.blocks.WORKBENCH), 1);

  let placed = false;
  for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    VX.debug.setLook(yaw, -0.5);
    if (VX.debug.place()) {
      placed = true;
      break;
    }
  }
  assert.ok(placed, 'the workbench places on the ground in front');
  assert.strictEqual(countItem(VX.blocks.WORKBENCH), 0, 'placing consumes one workbench');

  const edits = JSON.parse(storage.getItem('loamlands:edits:' + boot.seed));
  const benchKey = Object.keys(edits).find((k) => edits[k] === VX.blocks.WORKBENCH);
  assert.ok(benchKey, 'the placed workbench is in the saved edits');

  // Right-clicking the placed workbench opens the workbench screen.
  const parts = benchKey.split(',').map(Number);
  const bx = parts[0];
  const by = parts[1];
  const bz = parts[2];
  const p = VX.debug.getState().player;
  let opened = false;
  for (const dp of [0, -0.15, 0.15, -0.3, 0.3]) {
    const ang = angleTo(p.x, p.y + VX.core.PLAYER.eyeHeight, p.z, bx + 0.5, by + 0.5, bz + 0.5);
    VX.debug.setLook(ang.yaw, ang.pitch + dp);
    if (VX.debug.place()) {
      opened = !elements['workbench-screen'].hidden;
      if (opened) break;
    }
  }
  assert.ok(opened, 'the workbench screen opens on the placed bench');
  VX.debug.setWorkbenchOpen(false);
  assert.ok(elements['workbench-screen'].hidden);
});

test('a murk in the crosshair is hit by hand until it is gone', () => {
  const p = VX.debug.getState().player;
  const spawned = VX.debug.spawnCreature('murk', p.x, p.y, p.z);
  assert.ok(spawned, 'the murk spawns at the given position');
  assert.strictEqual(spawned.health, VX.items.MURK_HEALTH);
  assert.strictEqual(VX.debug.spawnCreature('dragon', p.x, p.y, p.z), null, 'an unknown kind is refused');

  lookDownAtFeet();
  let hits = 0;
  let died = false;
  while (!died) {
    const res = VX.debug.hitCreature();
    assert.ok(res, 'the murk stays in the crosshair');
    assert.strictEqual(res.damage, 1, 'a bare hand does 1 damage');
    died = res.died;
    hits++;
    assert.ok(hits <= 20, 'the murk does not take longer than its health');
  }
  assert.strictEqual(hits, VX.items.MURK_HEALTH, 'ten points of damage kill the murk');
  assert.ok(!VX.debug.listCreatures().some((c) => c.id === spawned.id), 'the dead murk is removed');
});

test('a cow hit by hand drops two beef into the bag', () => {
  const p = VX.debug.getState().player;
  const spawned = VX.debug.spawnCreature('cow', p.x, p.y, p.z);
  assert.strictEqual(spawned.health, VX.items.COW_HEALTH);

  lookDownAtFeet();
  let hits = 0;
  let died = false;
  while (!died) {
    const res = VX.debug.hitCreature();
    assert.ok(res);
    assert.strictEqual(res.damage, 1);
    died = res.died;
    hits++;
    assert.ok(hits <= 20);
  }
  assert.strictEqual(hits, VX.items.COW_HEALTH);
  assert.ok(!VX.debug.listCreatures().some((c) => c.id === spawned.id));
  assert.strictEqual(countItem(VX.items.BEEF), 2, 'the cow drops 2 beef');
  assert.strictEqual(countItem(VX.items.PORK), 0);
});

test('food in the selected slot is eaten and gives health back', () => {
  VX.debug.setHealth(10);
  assert.strictEqual(VX.debug.eat(), true);
  assert.strictEqual(VX.debug.getHealth(), 10 + VX.items.FOOD_HEAL);
  assert.strictEqual(countItem(VX.items.BEEF), 1);
  assert.strictEqual(VX.debug.eat(), true, 'eating works below full health');
  assert.strictEqual(VX.debug.getHealth(), VX.items.MAX_HEALTH);
  assert.strictEqual(countItem(VX.items.BEEF), 0, 'both beef are eaten');
  assert.strictEqual(VX.debug.eat(), false, 'nothing is eaten at full health');
  assert.strictEqual(VX.debug.getInventory().slots[0], null, 'the emptied slot is cleared');
});

test('food is eaten with no block in reach', () => {
  VX.debug.give(VX.items.BEEF, 1);
  VX.debug.setHealth(8);
  // The feet sit on the world's top layer, so looking straight up finds no
  // block within reach whatever the terrain below.
  VX.debug.setPosition(boot.player.x, VX.core.WORLD_HEIGHT - 1, boot.player.z);
  VX.debug.setLook(0, Math.PI / 2 - 0.02);
  const before = VX.debug.getInventory().slots[0];
  assert.ok(before !== null && before.item === VX.items.BEEF);
  assert.strictEqual(VX.debug.place(), true, 'the press eats with no block in reach');
  assert.strictEqual(VX.debug.getHealth(), 8 + VX.items.FOOD_HEAL);
  assert.strictEqual(countItem(VX.items.BEEF), 0);
  assert.strictEqual(VX.debug.getInventory().slots[0], null);
});

test('crafts a wood axe at the workbench', () => {
  assert.strictEqual(VX.debug.craft('wood_axe', false), false, 'a bench recipe fails at hand');
  VX.debug.give(VX.blocks.WOOD, 1);
  assert.strictEqual(VX.debug.craft('planks', false), true);
  assert.strictEqual(VX.debug.craft('wood_axe', true), true);
  const inv = VX.debug.getInventory();
  assert.strictEqual(inv.selected, 0);
  const axe = inv.slots[0];
  assert.strictEqual(axe.item, VX.items.WOOD_AXE);
  assert.strictEqual(axe.count, 1);
  assert.strictEqual(axe.wear, VX.items.TOOL_WEAR.wood);
});

test('wood harvests three times faster with the axe and the axe wears', () => {
  VX.debug.setPosition(treeSpot.standX, treeSpot.standY, treeSpot.standZ);
  // The trunk continues above the harvested block; find one with clear sight.
  const probe = VX.world.create(boot.seed);
  let upper = null;
  for (let dy = 1; dy <= 5 && upper === null; dy++) {
    const t = { x: treeSpot.target.x, y: treeSpot.target.y + dy, z: treeSpot.target.z };
    if (probe.getBlock(t.x, t.y, t.z) !== VX.blocks.WOOD) continue;
    const ang = angleTo(treeSpot.standX, treeSpot.standY + VX.core.PLAYER.eyeHeight, treeSpot.standZ,
      t.x + 0.5, t.y + 0.5, t.z + 0.5);
    const hit = VX.physics.raycast(probe,
      { x: treeSpot.standX, y: treeSpot.standY, z: treeSpot.standZ, yaw: ang.yaw, pitch: ang.pitch }, 5);
    if (hit !== null && hit.x === t.x && hit.y === t.y && hit.z === t.z) upper = { t, ang };
  }
  assert.ok(upper, 'the trunk continues above the harvested block');
  VX.debug.setLook(upper.ang.yaw, upper.ang.pitch);

  assert.strictEqual(VX.debug.dig(), true, 'the press starts a hold on the trunk');
  runFrames(40);
  assert.strictEqual(countItem(VX.blocks.WOOD), 0, '0.67 s in, the block is not broken yet');
  runFrames(40);
  assert.strictEqual(countItem(VX.blocks.WOOD), 1, 'the wood axe finishes the block within 1.34 s');
  assert.strictEqual(VX.debug.getInventory().slots[0].wear, VX.items.TOOL_WEAR.wood - 1,
    'harvesting wears the axe by one');
});

test('a cow hit with the wood axe takes 3 damage per hit and the axe wears', () => {
  const p = VX.debug.getState().player;
  const spawned = VX.debug.spawnCreature('cow', p.x, p.y, p.z);
  assert.strictEqual(spawned.health, VX.items.COW_HEALTH);

  lookDownAtFeet();
  let hits = 0;
  let died = false;
  while (!died) {
    aimAtCreature(spawned.id);
    const res = VX.debug.hitCreature();
    assert.ok(res);
    assert.strictEqual(res.damage, VX.items.DAMAGE.wood);
    died = res.died;
    hits++;
    assert.ok(hits <= 20);
  }
  assert.strictEqual(hits, 3, '3 + 3 + 3 covers the cow 8 health');
  assert.strictEqual(countItem(VX.items.BEEF), 2, 'the cow drops 2 beef');
  assert.strictEqual(VX.debug.getInventory().slots[0].wear, VX.items.TOOL_WEAR.wood - 4,
    'the axe wore by one per hit and one per harvest');
});

test('murks appear at night and can hurt the player', () => {
  const startScreen = elements['start-screen'];
  startScreen.listeners.click.at(-1)();
  VX.debug.setTime(0);

  const found = runUntil(() => VX.debug.listCreatures().some((c) => c.kind === 'murk'), 3000);
  assert.ok(found, 'a murk appears at night');
  const murk = VX.debug.listCreatures().find((c) => c.kind === 'murk');

  VX.debug.setHealth(VX.items.MAX_HEALTH);
  VX.debug.setPosition(murk.x + 0.5, murk.y, murk.z);
  runFrames(2);
  assert.strictEqual(VX.debug.getHealth(), VX.items.MAX_HEALTH - VX.items.MURK_DAMAGE,
    'the murk touch hits the player');
});

test('cows and pigs appear by day and the murks left fade at dawn', () => {
  VX.debug.setTime(0.5);
  const found = runUntil(() => VX.debug.listCreatures().some((c) => c.kind === 'cow' || c.kind === 'pig'), 3000);
  assert.ok(found, 'an animal appears by day');
  runFrames(90);
  assert.ok(!VX.debug.listCreatures().some((c) => c.kind === 'murk'), 'the murks left fade at dawn');
});

test('the player falls at zero health and respawns at the spawn with the bag kept', () => {
  VX.debug.setTime(0.5);
  const before = VX.debug.getInventory();
  VX.debug.damagePlayer(VX.items.MAX_HEALTH);
  assert.strictEqual(VX.debug.getHealth(), 0);
  assert.strictEqual(elements['fell-screen'].hidden, false, 'the fell screen is up');
  runFrames(170);
  const s = VX.debug.getState();
  assert.strictEqual(s.health, VX.items.MAX_HEALTH);
  assert.strictEqual(s.player.x, boot.player.x);
  assert.strictEqual(s.player.y, boot.player.y);
  assert.strictEqual(s.player.z, boot.player.z);
  assert.deepStrictEqual(VX.debug.getInventory(), before, 'the inventory is kept');
});

test('setView switches between first and third view', () => {
  VX.debug.setView('third');
  assert.strictEqual(VX.debug.getState().view, 'third');
  runFrames(300);
  VX.debug.setView('first');
  assert.strictEqual(VX.debug.getState().view, 'first');
  runFrames(300);
  VX.debug.setView('side');
  assert.strictEqual(VX.debug.getState().view, 'first', 'an unknown view is ignored');
});

test('setTime, stepTime, setPosition, setLook and resetEdits behave as specified', () => {
  VX.debug.setTime(-0.25);
  assert.strictEqual(VX.debug.getState().time, 0.75);
  VX.debug.setTime(1.25);
  assert.strictEqual(VX.debug.getState().time, 0.25);
  VX.debug.stepTime(0.25);
  assert.strictEqual(VX.debug.getState().time, 0.5);
  VX.debug.stepTime(-0.75);
  assert.strictEqual(VX.debug.getState().time, 0.75);

  VX.debug.setPosition(10.5, 40, -3.5);
  const p = VX.debug.getState().player;
  assert.strictEqual(p.x, 10.5);
  assert.strictEqual(p.y, 40);
  assert.strictEqual(p.z, -3.5);

  VX.debug.setLook(1.2, -0.3);
  const q = VX.debug.getState().player;
  assert.strictEqual(q.yaw, 1.2);
  assert.strictEqual(q.pitch, -0.3);

  VX.debug.resetEdits();
  assert.strictEqual(storage.getItem('loamlands:edits:' + boot.seed), null);
  assert.strictEqual(storage.getItem('loamlands:inv:' + boot.seed), null, 'the bag key clears too');
  assert.deepStrictEqual(VX.debug.getInventory().slots, new Array(36).fill(null), 'the bag empties');
  assert.strictEqual(VX.debug.getState().chunksLoaded, 0, 'edits reset regenerates from pure terrain');
  runFrames(3);
  assert.ok(VX.debug.getState().chunksLoaded > 0, 'streaming resumes after reset');
});

test('a lost pointer lock is regained by the next canvas click', () => {
  const doc = globalThis.document;
  const startScreen = doc.getElementById('start-screen');
  globalThis.location.search = '?seed=loamlands';

  // Clicking the start screen captures the pointer, as in Minecraft.
  lockGranted = true;
  startScreen.listeners.click.at(-1)();
  assert.strictEqual(lockRequests, 1);
  assert.strictEqual(doc.pointerLockElement, canvas);

  // Losing the lock (Escape) leaves the game up; the start screen stays hidden.
  doc.pointerLockElement = null;
  for (const fn of doc.listeners.pointerlockchange || []) fn();
  assert.strictEqual(startScreen.hidden, true);

  // The next canvas click asks for the lock again and does not dig.
  const editsBefore = storage.getItem('loamlands:edits:' + boot.seed);
  canvas.listeners.mousedown.at(-1)({ button: 0, clientX: 400, clientY: 300 });
  assert.strictEqual(lockRequests, 2);
  window.listeners.mouseup.at(-1)();
  assert.strictEqual(storage.getItem('loamlands:edits:' + boot.seed), editsBefore);

  // Once the lock is back, holding the dig button harvests the aimed block.
  VX.debug.setPosition(boot.player.x, boot.player.y, boot.player.z);
  VX.debug.setLook(0, -1.5);
  canvas.listeners.mousedown.at(-1)({ button: 0 });
  assert.strictEqual(doc.pointerLockElement, canvas);
  canvas.listeners.mousedown.at(-1)({ button: 0 });
  runFrames(70);
  assert.notStrictEqual(storage.getItem('loamlands:edits:' + boot.seed), editsBefore,
    'the held dig breaks the aimed block');

  globalThis.location.search = '?seed=loamlands&nolock=1';
});

test('the game keeps running when VX.ui.create throws', () => {
  rafQueue.length = 0;
  delete require.cache[require.resolve('../src/main.js')];
  const realCreate = VX.ui.create;
  VX.ui.create = function () {
    throw new Error('ui broken in this browser');
  };
  try {
    require('../src/main.js');
  } finally {
    VX.ui.create = realCreate;
  }

  const s = VX.debug.getState();
  assert.strictEqual(s.seed, VX.core.hashSeed('loamlands'));
  assert.strictEqual(s.selected, 0);
  assert.ok(s.chunksLoaded >= 1);

  VX.debug.setLook(0, -1.5);
  assert.strictEqual(VX.debug.dig(), true, 'the dig press works through VX.debug without ui');
  const editsBefore = storage.getItem('loamlands:edits:' + boot.seed);
  runFrames(70);
  assert.notStrictEqual(storage.getItem('loamlands:edits:' + boot.seed), editsBefore,
    'the held dig breaks the aimed block without ui');

  const clearBefore = gl.counts.clear;
  runFrames(3);
  assert.ok(VX.debug.getState().chunksLoaded > s.chunksLoaded);
  assert.ok(gl.counts.clear > clearBefore, 'frames still draw');
});

test('creative mode gives every kind, digs instantly and keeps the bag out of storage', () => {
  rafQueue.length = 0;
  globalThis.location.search = '?seed=loamlands&creative=1&nolock=1';
  delete require.cache[require.resolve('../src/main.js')];
  require('../src/main.js');

  const s = VX.debug.getState();
  assert.strictEqual(s.mode, 'creative');
  assert.strictEqual(s.health, VX.items.MAX_HEALTH);
  elements['health-bar'].hidden = true;

  const kinds = [1, 2, 3, 4, 5, 6, 7, 8, 10, 11];
  const inv = VX.debug.getInventory();
  for (let i = 0; i < kinds.length; i++) {
    assert.strictEqual(inv.slots[i].item, kinds[i]);
    assert.strictEqual(inv.slots[i].count, 1);
  }
  assert.strictEqual(inv.slots[10], null);

  // Digging is instant: no hold, no frames.
  VX.debug.setLook(0, -1.5);
  const editsBefore = storage.getItem('loamlands:edits:' + boot.seed);
  assert.strictEqual(VX.debug.dig(), true);
  assert.notStrictEqual(storage.getItem('loamlands:edits:' + boot.seed), editsBefore);

  // Placing never consumes.
  let placed = false;
  for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    VX.debug.setLook(yaw, -0.5);
    if (VX.debug.place()) {
      placed = true;
      break;
    }
  }
  assert.ok(placed, 'placing works in creative');
  assert.strictEqual(VX.debug.getInventory().slots[0].count, 1);

  // Flying is allowed in creative only.
  for (const fn of window.listeners.keydown || []) fn({ code: 'KeyF', repeat: false });
  assert.strictEqual(VX.debug.getState().player.flying, true);
  for (const fn of window.listeners.keydown || []) fn({ code: 'KeyF', repeat: false });
  assert.strictEqual(VX.debug.getState().player.flying, false);

  // Murks and animals do not appear on their own.
  elements['start-screen'].listeners.click.at(-1)();
  VX.debug.setTime(0);
  runFrames(300);
  assert.deepStrictEqual(VX.debug.listCreatures(), []);
  assert.strictEqual(elements['health-bar'].hidden, true, 'the health bar stays hidden in creative');

  // Debug-spawned creatures still behave normally.
  const p = VX.debug.getState().player;
  const spawned = VX.debug.spawnCreature('murk', p.x, p.y, p.z);
  assert.ok(spawned);
  assert.strictEqual(VX.debug.listCreatures().length, 1);

  // The creative bag is never saved.
  const invKey = 'loamlands:inv:' + boot.seed;
  const before = storage.getItem(invKey);
  VX.debug.give(VX.items.BEEF, 2);
  runFrames(70);
  assert.strictEqual(storage.getItem(invKey), before, 'the creative bag is never saved');
});
