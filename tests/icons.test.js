'use strict';
const test = require('node:test');
const assert = require('node:assert');

require('../src/core.js');
require('../src/blocks.js');
require('../src/items.js');
require('../src/icons.js');
const blocks = globalThis.VX.blocks;
const items = globalThis.VX.items;
const icons = globalThis.VX.icons;

const ITEM_IDS = [];
for (let id = 1; id <= 20; id++) ITEM_IDS.push(id);

function pixelKey(pixels) {
  return pixels.join(',');
}

function opaquePixels(pixels) {
  let n = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] !== 0) n++;
  }
  return n;
}

function iconColors(pixels) {
  const set = new Set();
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] !== 0) set.add(pixels[i] + ',' + pixels[i + 1] + ',' + pixels[i + 2]);
  }
  return set;
}

function at(pixels, x, y) {
  const i = (y * 16 + x) * 4;
  return [pixels[i], pixels[i + 1], pixels[i + 2], pixels[i + 3]];
}

function shade(c, k) {
  return [
    Math.min(255, Math.round(c[0] * k)),
    Math.min(255, Math.round(c[1] * k)),
    Math.min(255, Math.round(c[2] * k))
  ];
}

function isBrown(rgb) {
  return rgb[0] > rgb[1] && rgb[1] > rgb[2];
}

function isGrey(rgb) {
  return Math.max(rgb[0], rgb[1], rgb[2]) - Math.min(rgb[0], rgb[1], rgb[2]) <= 6;
}

const HANDLE_LIGHT = blocks.get(blocks.WORKBENCH).colors.side;
const HANDLE_DARK = blocks.get(blocks.WORKBENCH).colors.top;
const WOOD_HEAD_LIGHT = blocks.get(blocks.PLANKS).colors.top;
const WOOD_HEAD_DARK = blocks.get(blocks.WOOD).colors.side;
const STONE_HEAD_LIGHT = blocks.get(blocks.STONE).colors.top;
const STONE_HEAD_DARK = shade(blocks.get(blocks.STONE).colors.top, 0.7);

test('every item id 1..20 gives 16x16 data of 1024 RGBA bytes that is not fully transparent', () => {
  for (const id of ITEM_IDS) {
    const d = icons.data(id);
    assert.strictEqual(d.width, 16, 'width of item ' + id);
    assert.strictEqual(d.height, 16, 'height of item ' + id);
    assert.ok(d.pixels instanceof Uint8Array, 'pixels of item ' + id);
    assert.strictEqual(d.pixels.length, 16 * 16 * 4, 'bytes of item ' + id);
    assert.ok(opaquePixels(d.pixels) > 0, 'item ' + id + ' has visible pixels');
  }
});

test('data is deterministic: two calls for the same id return equal bytes', () => {
  for (const id of ITEM_IDS) {
    const a = icons.data(id);
    const b = icons.data(id);
    assert.notStrictEqual(a.pixels, b.pixels, 'each call builds its own array');
    assert.strictEqual(pixelKey(a.pixels), pixelKey(b.pixels), 'item ' + id);
  }
});

test('unknown ids produce fully transparent data', () => {
  for (const id of [0, 21, -1, null]) {
    const d = icons.data(id);
    assert.strictEqual(d.width, 16);
    assert.strictEqual(d.height, 16);
    assert.strictEqual(d.pixels.length, 16 * 16 * 4);
    for (let i = 0; i < d.pixels.length; i++) {
      assert.strictEqual(d.pixels[i], 0, 'byte ' + i + ' of id ' + String(id));
    }
  }
});

test('all twenty icons are distinct from each other', () => {
  const seen = new Set();
  for (const id of ITEM_IDS) {
    const key = pixelKey(icons.data(id).pixels);
    assert.ok(!seen.has(key), 'item ' + id + ' duplicates another icon');
    seen.add(key);
  }
  assert.strictEqual(seen.size, 20);
});

test('block icons use the block top colour and only its mesher shades of side', () => {
  for (let id = 1; id <= blocks.WORKBENCH; id++) {
    const colors = blocks.get(id).colors;
    const allowed = [
      colors.top.join(','),
      shade(colors.side, 0.8).join(','),
      shade(colors.side, 0.7).join(',')
    ];
    const used = iconColors(icons.data(id).pixels);
    assert.ok(used.size >= 2, 'block ' + id + ' shows more than one face');
    for (const c of used) {
      assert.ok(allowed.includes(c), 'block ' + id + ' colour ' + c + ' is not from the block table');
    }
    assert.ok(used.has(colors.top.join(',')), 'block ' + id + ' uses its top colour');
  }
});

test('the stick icon is a diagonal shape in wood tones', () => {
  const wood = blocks.get(blocks.WOOD).colors;
  const { pixels } = icons.data(items.STICK);
  for (const c of iconColors(pixels)) {
    const rgb = c.split(',').map(Number);
    assert.ok(isBrown(rgb), 'stick colour ' + c + ' is brown');
    assert.ok(c === wood.top.join(',') || c === wood.side.join(','), 'stick colour ' + c + ' comes from the wood block');
  }
  assert.deepStrictEqual(at(pixels, 3, 12).slice(0, 3), wood.top, 'stick starts low-left');
  assert.deepStrictEqual(at(pixels, 12, 3).slice(0, 3), wood.top, 'stick ends high-right');
});

test('tool heads show the tier: wood tools all brown, stone tools brown and grey', () => {
  const woodIds = [items.WOOD_AXE, items.WOOD_PICK, items.WOOD_SHOVEL];
  const stoneIds = [items.STONE_AXE, items.STONE_PICK, items.STONE_SHOVEL];
  for (const id of woodIds.concat(stoneIds)) {
    const pixels = icons.data(id).pixels;
    for (const c of iconColors(pixels)) {
      const rgb = c.split(',').map(Number);
      if (id <= items.WOOD_SHOVEL) {
        assert.ok(isBrown(rgb), 'wood tool ' + id + ' colour ' + c + ' is brown');
      } else {
        assert.ok(isBrown(rgb) || isGrey(rgb), 'stone tool ' + id + ' colour ' + c + ' is brown or grey');
      }
    }
  }
  for (const id of woodIds) {
    const used = iconColors(icons.data(id).pixels);
    assert.ok(used.has(HANDLE_LIGHT.join(',')) && used.has(HANDLE_DARK.join(',')), 'tool ' + id + ' has a two-tone handle');
    assert.ok(used.has(WOOD_HEAD_LIGHT.join(',')), 'wood tool ' + id + ' head is plank-toned');
  }
  for (const id of stoneIds) {
    const used = iconColors(icons.data(id).pixels);
    assert.ok(used.has(STONE_HEAD_LIGHT.join(',')), 'stone tool ' + id + ' head is stone-toned');
    assert.ok(used.has(STONE_HEAD_DARK.join(',')), 'stone tool ' + id + ' head has its dark edge');
  }
});

test('the three tool types have their own silhouette and the tiers differ', () => {
  const axe = pixelKey(icons.data(items.WOOD_AXE).pixels);
  const pick = pixelKey(icons.data(items.WOOD_PICK).pixels);
  const shovel = pixelKey(icons.data(items.WOOD_SHOVEL).pixels);
  assert.notStrictEqual(axe, pick);
  assert.notStrictEqual(axe, shovel);
  assert.notStrictEqual(pick, shovel);
  assert.notStrictEqual(axe, pixelKey(icons.data(items.STONE_AXE).pixels));
  assert.notStrictEqual(pick, pixelKey(icons.data(items.STONE_PICK).pixels));
  assert.notStrictEqual(shovel, pixelKey(icons.data(items.STONE_SHOVEL).pixels));
});

test('beef and pork are meat-coloured and distinct from each other', () => {
  for (const id of [items.BEEF, items.PORK]) {
    for (const c of iconColors(icons.data(id).pixels)) {
      const rgb = c.split(',').map(Number);
      assert.ok(rgb[0] > rgb[1] && rgb[0] > rgb[2], 'food ' + id + ' colour ' + c + ' is meat-toned');
    }
  }
  assert.notStrictEqual(
    pixelKey(icons.data(items.BEEF).pixels),
    pixelKey(icons.data(items.PORK).pixels));
});

test('svg markup is a standalone fragment with no image or external references', () => {
  for (const id of ITEM_IDS.concat([0, 21, -1, null])) {
    const svg = icons.svg(id);
    assert.ok(svg.startsWith('<svg'), 'svg for id ' + String(id));
    assert.ok(svg.includes('viewBox="0 0 16 16"'), 'svg for id ' + String(id) + ' has the 16x16 viewBox');
    assert.ok(svg.endsWith('</svg>'), 'svg for id ' + String(id) + ' is closed');
    assert.ok(!svg.includes('<image'), 'svg for id ' + String(id) + ' has no image element');
    assert.ok(!svg.includes('href'), 'svg for id ' + String(id) + ' has no href');
    assert.ok(!svg.includes('xlink'), 'svg for id ' + String(id) + ' has no xlink');
    assert.ok(!svg.includes('url('), 'svg for id ' + String(id) + ' has no url reference');
    assert.strictEqual(icons.svg(id), svg, 'svg for id ' + String(id) + ' is deterministic');
  }
});

test('svg covers exactly the opaque pixels of data within the 16x16 grid', () => {
  const rectRe = /<rect x="(\d+)" y="(\d+)" width="(\d+)" height="(\d+)" fill="rgb\((\d+),(\d+),(\d+)\)"\/>/g;
  for (const id of ITEM_IDS) {
    const svg = icons.svg(id);
    const pixels = icons.data(id).pixels;
    let area = 0;
    let m;
    while ((m = rectRe.exec(svg)) !== null) {
      const x = Number(m[1]);
      const y = Number(m[2]);
      const w = Number(m[3]);
      const h = Number(m[4]);
      assert.ok(x >= 0 && y >= 0 && x + w <= 16 && y + h <= 16, 'rect of item ' + id + ' stays in the grid');
      area += w * h;
    }
    assert.strictEqual(area, opaquePixels(pixels), 'svg area of item ' + id + ' matches its pixels');
  }
});

test('svg for an unknown id is a fully transparent 16x16 svg', () => {
  for (const id of [0, 21, -1, null]) {
    const svg = icons.svg(id);
    assert.ok(svg.startsWith('<svg'));
    assert.ok(svg.includes('viewBox="0 0 16 16"'));
    assert.ok(!svg.includes('<rect'), 'svg for id ' + String(id) + ' has no rects');
  }
});