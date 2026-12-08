'use strict';
const test = require('node:test');
const assert = require('node:assert');

require('../src/core.js');
require('../src/blocks.js');
require('../src/ui.js');

test('VX.ui exists with a create function', () => {
  assert.ok(globalThis.VX.ui);
  assert.strictEqual(typeof globalThis.VX.ui.create, 'function');
});