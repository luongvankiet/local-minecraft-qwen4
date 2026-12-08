(function () {
  'use strict';
  const VX = globalThis.VX || (globalThis.VX = {});
  const blocks = VX.blocks;
  const items = VX.items;

  const SIZE = 16;

  // Mesher face shades, reused for the cube icon.
  const SHADE_RIGHT = 0.8;
  const SHADE_LEFT = 0.7;

  function shade(c, k) {
    return [
      Math.min(255, Math.round(c[0] * k)),
      Math.min(255, Math.round(c[1] * k)),
      Math.min(255, Math.round(c[2] * k))
    ];
  }

  function setPixel(pixels, x, y, rgb) {
    const i = (y * SIZE + x) * 4;
    pixels[i] = rgb[0];
    pixels[i + 1] = rgb[1];
    pixels[i + 2] = rgb[2];
    pixels[i + 3] = 255;
  }

  // One isometric cube for every block item: top face diamond in colors.top,
  // left and right faces shaded from colors.side.
  function blockIcon(pixels, colors) {
    for (let py = 0; py < SIZE; py++) {
      for (let px = 0; px < SIZE; px++) {
        const cx = px + 0.5;
        const cy = py + 0.5;
        let rgb = null;
        if (Math.abs(cx - 7.5) / 7 + Math.abs(cy - 5) / 3.5 <= 1) {
          rgb = colors.top;
        } else if (px <= 7 && cy > 5 + px / 2 && cy <= 11.5 + px / 2) {
          rgb = shade(colors.side, SHADE_LEFT);
        } else if (px >= 8 && px <= 14 && cy > 12 - px / 2 && cy <= 18.5 - px / 2) {
          rgb = shade(colors.side, SHADE_RIGHT);
        }
        if (rgb) setPixel(pixels, px, py, rgb);
      }
    }
  }

  // Diagonal stick: upper edge light, lower edge dark, both in wood tones.
  function stickIcon(pixels) {
    const wood = blocks.get(blocks.WOOD).colors;
    for (let x = 3; x <= 12; x++) setPixel(pixels, x, 15 - x, wood.top);
    for (let x = 4; x <= 12; x++) setPixel(pixels, x, 16 - x, wood.side);
  }

  // Tool pixel shapes. 'H'/'h' are the handle light and dark, 'A'/'e' the
  // head light and dark (tier colours).
  const AXE_GRID = [
    '................',
    '................',
    '..........AAe...',
    '.........AAAe...',
    '.........AAAAe..',
    '.........AAAe...',
    '.........Ae.....',
    '.........Hh.....',
    '........Hh......',
    '.......Hh.......',
    '......Hh........',
    '.....Hh.........',
    '....Hh..........',
    '...Hh...........',
    '................',
    '................'
  ];

  const PICK_GRID = [
    '................',
    '................',
    '......AAAAAAA...',
    '.....AAAAAAAAA..',
    '.....e...e...e..',
    '.........e......',
    '.........e......',
    '.........Hh.....',
    '........Hh......',
    '.......Hh.......',
    '......Hh........',
    '.....Hh.........',
    '....Hh..........',
    '...Hh...........',
    '................',
    '................'
  ];

  const SHOVEL_GRID = [
    '................',
    '................',
    '........AAA.....',
    '.......AAAAe....',
    '.......AAAAe....',
    '........AAe.....',
    '.........e......',
    '.........Hh.....',
    '........Hh......',
    '.......Hh.......',
    '......Hh........',
    '.....Hh.........',
    '....Hh..........',
    '...Hh...........',
    '................',
    '................'
  ];

  // Beef: a steak with a light fat cap, marbling and a dark bottom edge.
  const BEEF_GRID = [
    '................',
    '................',
    '................',
    '................',
    '................',
    '.....llllll.....',
    '....lbbbbbbl....',
    '...bbbbllbbbb...',
    '...bblbbblbbb...',
    '...bbbbbbbbbb...',
    '....dbbbbbbd....',
    '.....dddddd.....',
    '................',
    '................',
    '................',
    '................'
  ];

  // Pork: a smaller pink chop with a bone stub on the right.
  const PORK_GRID = [
    '................',
    '................',
    '................',
    '................',
    '................',
    '................',
    '.....lllll......',
    '....ppppppp.....',
    '...ppppppppooo..',
    '...pppppppp.....',
    '....dpppppd.....',
    '.....ddddd......',
    '................',
    '................',
    '................',
    '................'
  ];

  const HANDLE_LIGHT = blocks.get(blocks.WORKBENCH).colors.side;
  const HANDLE_DARK = blocks.get(blocks.WORKBENCH).colors.top;
  const WOOD_HEAD = {
    light: blocks.get(blocks.PLANKS).colors.top,
    dark: blocks.get(blocks.WOOD).colors.side
  };
  const STONE_HEAD = {
    light: blocks.get(blocks.STONE).colors.top,
    dark: shade(blocks.get(blocks.STONE).colors.top, SHADE_LEFT)
  };
  const BEEF_COLORS = { l: [204, 102, 84], b: [166, 64, 52], d: [128, 46, 38] };
  const PORK_COLORS = { l: [232, 160, 150], p: [212, 126, 118], d: [178, 98, 92], o: [238, 230, 214] };

  function toolColor(ch, tier) {
    const head = tier === 'stone' ? STONE_HEAD : WOOD_HEAD;
    if (ch === 'H') return HANDLE_LIGHT;
    if (ch === 'h') return HANDLE_DARK;
    return ch === 'A' ? head.light : head.dark;
  }

  function drawGrid(pixels, grid, colorFor) {
    for (let y = 0; y < SIZE; y++) {
      const row = grid[y];
      for (let x = 0; x < SIZE; x++) {
        const ch = row[x];
        if (ch !== '.') setPixel(pixels, x, y, colorFor(ch));
      }
    }
  }

  function data(itemId) {
    const pixels = new Uint8Array(SIZE * SIZE * 4);
    const item = items.get(itemId);
    if (!item) return { width: SIZE, height: SIZE, pixels };
    if (item.kind === 'block') {
      blockIcon(pixels, blocks.get(item.block).colors);
    } else if (item.kind === 'material') {
      stickIcon(pixels);
    } else if (item.kind === 'tool') {
      const grid = item.tool.type === 'axe' ? AXE_GRID
        : item.tool.type === 'pick' ? PICK_GRID
        : SHOVEL_GRID;
      drawGrid(pixels, grid, (ch) => toolColor(ch, item.tool.tier));
    } else if (item.kind === 'food') {
      if (itemId === items.BEEF) drawGrid(pixels, BEEF_GRID, (ch) => BEEF_COLORS[ch]);
      else drawGrid(pixels, PORK_GRID, (ch) => PORK_COLORS[ch]);
    }
    return { width: SIZE, height: SIZE, pixels };
  }

  function svg(itemId) {
    const { pixels } = data(itemId);
    let out = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="16" height="16" shape-rendering="crispEdges">';
    for (let y = 0; y < SIZE; y++) {
      let x = 0;
      while (x < SIZE) {
        const i = (y * SIZE + x) * 4;
        if (pixels[i + 3] === 0) {
          x++;
          continue;
        }
        let end = x + 1;
        while (end < SIZE) {
          const j = (y * SIZE + end) * 4;
          if (pixels[j + 3] !== 255 ||
              pixels[j] !== pixels[i] || pixels[j + 1] !== pixels[i + 1] || pixels[j + 2] !== pixels[i + 2]) break;
          end++;
        }
        out += '<rect x="' + x + '" y="' + y + '" width="' + (end - x) +
          '" height="1" fill="rgb(' + pixels[i] + ',' + pixels[i + 1] + ',' + pixels[i + 2] + ')"/>';
        x = end;
      }
    }
    return out + '</svg>';
  }

  VX.icons = { data, svg };
})();