'use strict';

// `node --test tests/` hands the directory to the test runner, which runs it as
// one entry module. Requiring every test file here makes that command run the
// whole suite, and new test files are picked up automatically.
const fs = require('node:fs');
const path = require('node:path');

for (const name of fs.readdirSync(__dirname).sort()) {
  if (name.endsWith('.test.js')) require(path.join(__dirname, name));
}