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
    style: {},
    children: [],
    listeners: {},
    appendChild(child) {
      this.children.push(child);
    },
    classList: { toggle() {} },
    addEventListener(type, fn) {
      (this.listeners[type] || (this.listeners[type] = [])).push(fn);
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
require('../src/world.js');
require('../src/mesher.js');
require('../src/physics.js');
require('../src/renderer.js');
require('../src/ui.js');
require('../src/main.js');

const VX = globalThis.VX;

function runFrames(count) {
  for (let i = 0; i < count; i++) {
    const batch = rafQueue;
    rafQueue = [];
    rafNow += 16.7;
    for (const cb of batch) cb(rafNow);
  }
}

const boot = VX.debug.getState();

test('boots with the seed from the query, streams chunks and draws while the start screen is up', () => {
  assert.strictEqual(boot.seed, VX.core.hashSeed('loamlands'));
  assert.strictEqual(boot.time, 0.3);
  assert.strictEqual(boot.fps, 0);
  assert.strictEqual(boot.selected, 0);
  assert.ok(boot.chunksLoaded >= 1);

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

test('digs and places through VX.debug and keeps meshes current', () => {
  const realBuild = VX.mesher.buildChunkMesh;
  let builds = 0;
  VX.mesher.buildChunkMesh = function (world, cx, cz) {
    builds++;
    return realBuild(world, cx, cz);
  };
  try {
    const p = VX.debug.getState().player;
    const bx = Math.floor(p.x);
    const bz = Math.floor(p.z);
    const by = Math.floor(p.y) - 1;

    VX.debug.setLook(0, -1.5);

    // The block under the feet is aimed at; its face neighbour is the feet
    // cell, so placing there is refused: a block never lands inside the player.
    assert.strictEqual(VX.debug.place(), false);

    assert.strictEqual(VX.debug.dig(), true);
    assert.strictEqual(builds, 1, 'the edited chunk is rebuilt with the edit, outside the budget');

    assert.strictEqual(VX.debug.place(), true);
    assert.strictEqual(builds, 2);

    assert.strictEqual(VX.debug.dig(), true);
    assert.strictEqual(builds, 3);

    const saved = JSON.parse(storage.getItem('loamlands:edits:' + boot.seed));
    assert.deepStrictEqual(saved, { [bx + ',' + by + ',' + bz]: 0 });

    // Neighbour meshes keep drawing until their rebuilds run within the budget.
    runFrames(10);
    assert.ok(builds >= 5, 'neighbour chunks rebuilt: ' + builds);
    assert.ok(gl.deleted > 0, 'replaced meshes are cleaned up');
  } finally {
    VX.mesher.buildChunkMesh = realBuild;
  }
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

  // Once the lock is back, a click digs the aimed block.
  VX.debug.setPosition(boot.player.x, boot.player.y, boot.player.z);
  VX.debug.setLook(0, -1.5);
  canvas.listeners.mousedown.at(-1)({ button: 0 });
  assert.strictEqual(doc.pointerLockElement, canvas);
  canvas.listeners.mousedown.at(-1)({ button: 0 });
  assert.notStrictEqual(storage.getItem('loamlands:edits:' + boot.seed), editsBefore);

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
  assert.strictEqual(VX.debug.dig(), true, 'dig still works through VX.debug without ui');

  const clearBefore = gl.counts.clear;
  runFrames(3);
  assert.ok(VX.debug.getState().chunksLoaded > s.chunksLoaded);
  assert.ok(gl.counts.clear > clearBefore, 'frames still draw');
});