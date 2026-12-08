(function () {
  'use strict';
  const VX = globalThis.VX || (globalThis.VX = {});
  const core = VX.core;
  const items = VX.items;

  // True for every block id in the hand-time table; air, water and unknown
  // ids are not harvestable.
  function canHarvest(blockId) {
    return items.HAND_TIME[blockId] !== undefined;
  }

  function timeFor(blockId, toolId) {
    if (!canHarvest(blockId)) return null;
    return items.harvestTime(blockId, toolId);
  }

  function drops(blockId, x, y, z) {
    return items.dropsFor(blockId, x, y, z);
  }

  function createState() {
    return { x: 0, y: 0, z: 0, progress: 0 };
  }

  function startAt(state, x, y, z) {
    state.x = x;
    state.y = y;
    state.z = z;
    state.progress = 0;
  }

  function advance(state, dt, blockId, toolId) {
    if (!canHarvest(blockId)) return { done: false, fraction: 0 };
    const time = timeFor(blockId, toolId);
    if (dt > 0) state.progress = core.clamp(state.progress + dt, 0, time);
    // done stays true while the block is complete, so a faster tool swapped in
    // mid-hold finishes the block on the next call; startAt starts over.
    return { done: state.progress >= time, fraction: state.progress / time };
  }

  VX.harvest = {
    canHarvest,
    timeFor,
    drops,
    createState,
    startAt,
    advance
  };
})();