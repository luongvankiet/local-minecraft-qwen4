'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const { build } = require('../tools/build.js');

const ROOT = path.join(__dirname, '..');

test('build inlines every script and the stylesheet into dist/loamlands.html', () => {
  const dist = path.join(ROOT, 'dist', 'loamlands.html');
  execFileSync(process.execPath, [path.join(ROOT, 'tools', 'build.js')], { cwd: ROOT });

  const html = fs.readFileSync(dist, 'utf8');
  assert.ok(html.startsWith('<!DOCTYPE html>'));
  assert.strictEqual((html.match(/<script>/g) || []).length, 17, 'one inline script per src script');
  assert.strictEqual((html.match(/<style>/g) || []).length, 1);
  assert.ok(!html.includes('src="src/'));
  assert.ok(!html.includes('href="src/'));
  assert.ok(html.includes('VX.debug'), 'main.js inlined');
  assert.ok(html.includes('buildChunkMesh'), 'mesher and main inlined');
  assert.ok(html.includes('VX.ui = { create: create }'), 'ui.js inlined');
  assert.ok(html.includes('#crosshair'), 'ui.css inlined');
});

test('build lists missing files and writes nothing', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'loamlands-build-'));
  try {
    fs.writeFileSync(path.join(tmp, 'index.html'),
      '<link rel="stylesheet" href="src/ui.css">\n' +
      '<script src="src/core.js"></script>\n' +
      '<script src="src/nope.js"></script>\n');
    assert.throws(() => build(tmp), /nope\.js/);
    assert.strictEqual(fs.existsSync(path.join(tmp, 'dist')), false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});