(function () {
  'use strict';
  const VX = globalThis.VX || (globalThis.VX = {});

  function list() {
    return VX.items.RECIPES.slice();
  }

  function byId(recipeId) {
    const found = VX.items.RECIPES.find((recipe) => recipe.id === recipeId);
    return found === undefined ? null : found;
  }

  // Room for the output: leftover space in non-full stacks of the same item
  // plus the empty slots. A tool slot holds one unit of a stack of one, so a
  // tool output only ever fits when an empty slot exists.
  function outputFits(inv, out) {
    const item = VX.items.get(out.item);
    let room = 0;
    for (const slot of inv.slots) {
      if (slot === null) room += item.stack;
      else if (slot.item === out.item && slot.count < item.stack) room += item.stack - slot.count;
    }
    return room >= out.count;
  }

  function canCraft(inv, recipeId, atWorkbench) {
    const recipe = byId(recipeId);
    if (recipe === null) return false;
    if (recipe.station === 'bench' && !atWorkbench) return false;
    for (const ing of recipe.in) {
      if (!VX.inventory.has(inv, ing.item, ing.count)) return false;
    }
    return outputFits(inv, recipe.out);
  }

  function craft(inv, recipeId, atWorkbench) {
    if (!canCraft(inv, recipeId, atWorkbench)) return false;
    const recipe = byId(recipeId);
    for (const ing of recipe.in) VX.inventory.takeItem(inv, ing.item, ing.count);
    VX.inventory.add(inv, recipe.out.item, recipe.out.count);
    return true;
  }

  VX.crafting = { list, byId, canCraft, craft };
})();