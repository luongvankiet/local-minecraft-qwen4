(function () {
  'use strict';
  const VX = globalThis.VX || (globalThis.VX = {});
  const core = VX.core;
  const blocks = VX.blocks;

  const STICK = 12;
  const WOOD_AXE = 13;
  const WOOD_PICK = 14;
  const WOOD_SHOVEL = 15;
  const STONE_AXE = 16;
  const STONE_PICK = 17;
  const STONE_SHOVEL = 18;
  const BEEF = 19;
  const PORK = 20;

  const MAX_STACK = 99;
  const MAX_HEALTH = 20;
  const FOOD_HEAL = 6;

  // Hand harvest times in seconds, keyed by block id. Blocks absent from
  // this table (air, water) cannot be harvested.
  const HAND_TIME = {
    1: 1.0,
    2: 1.0,
    3: 7.0,
    4: 0.9,
    5: 1.2,
    6: 3.0,
    7: 0.4,
    8: 0.6,
    10: 2.4,
    11: 2.4
  };

  const TOOL_BONUS = { wood: 3, stone: 6 };

  const TOOL_BLOCKS = {
    axe: [blocks.WOOD, blocks.LEAVES, blocks.PLANKS, blocks.WORKBENCH],
    shovel: [blocks.GRASS, blocks.DIRT, blocks.SAND, blocks.GRAVEL, blocks.SNOW],
    pick: [blocks.STONE]
  };

  const TOOL_WEAR = { wood: 60, stone: 180 };

  const DAMAGE = { hand: 1, wood: 3, stone: 5 };

  // A block drops itself, except grass which drops dirt. Leaves drop one
  // stick for every LEAF_STICK_EVERY-th position hash, so it is repeatable.
  const DROP_ITEM = { [blocks.GRASS]: blocks.DIRT };
  const LEAF_STICK_EVERY = 5;

  const MURK_HEALTH = 10;
  const MURK_DAMAGE = 3;
  const COW_HEALTH = 8;
  const PIG_HEALTH = 5;
  const MURK_LIMIT = 6;
  const ANIMAL_LIMIT = 8;
  const MURK_AGGRO = 16;
  const MURK_HIT_PAUSE = 0.8;
  const ANIMAL_FLEE_TIME = 3;

  const COW_DROP = { item: BEEF, count: 2 };
  const PIG_DROP = { item: PORK, count: 1 };

  function tool(id, name, type, tier) {
    return { id, name, kind: 'tool', stack: 1, tool: { type, tier, wear: TOOL_WEAR[tier] } };
  }

  function food(id, name) {
    return { id, name, kind: 'food', stack: MAX_STACK, food: { heal: FOOD_HEAL } };
  }

  const table = new Array(21);
  table[0] = null;
  for (let id = 1; id <= blocks.WORKBENCH; id++) {
    const b = blocks.get(id);
    table[id] = { id, name: b.name, kind: 'block', stack: MAX_STACK, block: id };
  }
  table[STICK] = { id: STICK, name: 'stick', kind: 'material', stack: MAX_STACK };
  table[WOOD_AXE] = tool(WOOD_AXE, 'wood axe', 'axe', 'wood');
  table[WOOD_PICK] = tool(WOOD_PICK, 'wood pick', 'pick', 'wood');
  table[WOOD_SHOVEL] = tool(WOOD_SHOVEL, 'wood shovel', 'shovel', 'wood');
  table[STONE_AXE] = tool(STONE_AXE, 'stone axe', 'axe', 'stone');
  table[STONE_PICK] = tool(STONE_PICK, 'stone pick', 'pick', 'stone');
  table[STONE_SHOVEL] = tool(STONE_SHOVEL, 'stone shovel', 'shovel', 'stone');
  table[BEEF] = food(BEEF, 'beef');
  table[PORK] = food(PORK, 'pork');

  const RECIPES = [
    { id: 'planks', station: 'hand', out: { item: blocks.PLANKS, count: 3 }, in: [{ item: blocks.WOOD, count: 1 }] },
    { id: 'sticks', station: 'hand', out: { item: STICK, count: 2 }, in: [{ item: blocks.PLANKS, count: 1 }] },
    { id: 'workbench', station: 'hand', out: { item: blocks.WORKBENCH, count: 1 }, in: [{ item: blocks.PLANKS, count: 5 }] },
    { id: 'wood_axe', station: 'bench', out: { item: WOOD_AXE, count: 1 }, in: [{ item: blocks.PLANKS, count: 3 }, { item: STICK, count: 1 }] },
    { id: 'wood_pick', station: 'bench', out: { item: WOOD_PICK, count: 1 }, in: [{ item: blocks.PLANKS, count: 3 }, { item: STICK, count: 2 }] },
    { id: 'wood_shovel', station: 'bench', out: { item: WOOD_SHOVEL, count: 1 }, in: [{ item: blocks.PLANKS, count: 1 }, { item: STICK, count: 1 }] },
    { id: 'stone_axe', station: 'bench', out: { item: STONE_AXE, count: 1 }, in: [{ item: blocks.STONE, count: 3 }, { item: STICK, count: 1 }] },
    { id: 'stone_pick', station: 'bench', out: { item: STONE_PICK, count: 1 }, in: [{ item: blocks.STONE, count: 3 }, { item: STICK, count: 2 }] },
    { id: 'stone_shovel', station: 'bench', out: { item: STONE_SHOVEL, count: 1 }, in: [{ item: blocks.STONE, count: 1 }, { item: STICK, count: 1 }] }
  ];

  function get(id) {
    const it = table[id];
    return it === undefined ? null : it;
  }

  function toolMatches(toolId, blockId) {
    const it = get(toolId);
    if (!it || it.kind !== 'tool') return false;
    return TOOL_BLOCKS[it.tool.type].indexOf(blockId) !== -1;
  }

  function harvestTime(blockId, toolId) {
    const base = HAND_TIME[blockId];
    if (base === undefined) return null;
    if (toolMatches(toolId, blockId)) return base / TOOL_BONUS[get(toolId).tool.tier];
    return base;
  }

  function damageFor(toolId) {
    const it = get(toolId);
    if (it && it.kind === 'tool') return DAMAGE[it.tool.tier];
    return DAMAGE.hand;
  }

  function dropsFor(blockId, x, y, z) {
    if (HAND_TIME[blockId] === undefined) return [];
    if (blockId === blocks.LEAVES) {
      const hit = core.hashSeed(x + ',' + y + ',' + z) % LEAF_STICK_EVERY === 0;
      return hit ? [{ item: STICK, count: 1 }] : [];
    }
    return [{ item: DROP_ITEM[blockId] || blockId, count: 1 }];
  }

  VX.items = {
    table,
    RECIPES,

    STICK,
    WOOD_AXE,
    WOOD_PICK,
    WOOD_SHOVEL,
    STONE_AXE,
    STONE_PICK,
    STONE_SHOVEL,
    BEEF,
    PORK,

    MAX_STACK,
    MAX_HEALTH,
    FOOD_HEAL,
    HAND_TIME,
    TOOL_BONUS,
    TOOL_BLOCKS,
    TOOL_WEAR,
    DAMAGE,
    DROP_ITEM,
    LEAF_STICK_EVERY,

    MURK_HEALTH,
    MURK_DAMAGE,
    COW_HEALTH,
    PIG_HEALTH,
    MURK_LIMIT,
    ANIMAL_LIMIT,
    MURK_AGGRO,
    MURK_HIT_PAUSE,
    ANIMAL_FLEE_TIME,
    COW_DROP,
    PIG_DROP,

    get,
    toolMatches,
    harvestTime,
    damageFor,
    dropsFor
  };
})();