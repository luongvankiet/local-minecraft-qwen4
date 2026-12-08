(function () {
  'use strict';
  const VX = globalThis.VX || (globalThis.VX = {});

  function block(id, name, solid, transparent, liquid, top, side, bottom, hotbar) {
    return { id, name, solid, transparent, liquid, colors: { top, side, bottom }, hotbar };
  }

  const table = [
    block(0, 'air', false, true, false, [0, 0, 0], [0, 0, 0], [0, 0, 0], false),
    block(1, 'grass', true, false, false, [107, 166, 72], [125, 142, 72], [121, 85, 61], true),
    block(2, 'dirt', true, false, false, [123, 90, 64], [123, 90, 64], [123, 90, 64], true),
    block(3, 'stone', true, false, false, [126, 126, 130], [126, 126, 130], [126, 126, 130], true),
    block(4, 'sand', true, false, false, [222, 205, 148], [222, 205, 148], [214, 196, 138], true),
    block(5, 'gravel', true, false, false, [140, 133, 126], [140, 133, 126], [132, 125, 118], true),
    block(6, 'wood', true, false, false, [164, 132, 84], [106, 80, 54], [164, 132, 84], true),
    block(7, 'leaves', true, true, false, [64, 118, 56], [64, 118, 56], [58, 108, 50], true),
    block(8, 'snow', true, false, false, [240, 244, 247], [228, 233, 238], [210, 216, 222], true),
    block(9, 'water', false, true, true, [46, 102, 160], [46, 102, 160], [42, 92, 146], true),
    block(10, 'planks', true, false, false, [178, 143, 94], [164, 129, 80], [152, 118, 72], true),
    block(11, 'workbench', true, false, false, [120, 92, 60], [142, 110, 74], [108, 80, 52], true)
  ];

  const HOTBAR = [1, 2, 3, 4, 5, 6, 7, 8, 9];

  VX.blocks = {
    table,
    HOTBAR,
    AIR: 0,
    GRASS: 1,
    DIRT: 2,
    STONE: 3,
    SAND: 4,
    GRAVEL: 5,
    WOOD: 6,
    LEAVES: 7,
    SNOW: 8,
    WATER: 9,
    PLANKS: 10,
    WORKBENCH: 11,

    get(id) {
      return table[id];
    },

    isAir(id) {
      const b = table[id];
      return !!b && b.id === 0;
    },

    isSolid(id) {
      const b = table[id];
      return !!b && b.solid;
    },

    isTransparent(id) {
      const b = table[id];
      return !!b && b.transparent;
    },

    isLiquid(id) {
      const b = table[id];
      return !!b && b.liquid;
    }
  };
})();