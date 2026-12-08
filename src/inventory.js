(function () {
  'use strict';
  const VX = globalThis.VX || (globalThis.VX = {});
  const items = VX.items;

  const SLOTS = 36;

  function itemOf(itemId) {
    return Number.isInteger(itemId) ? items.get(itemId) : null;
  }

  function validIndex(index) {
    return Number.isInteger(index) && index >= 0 && index < SLOTS;
  }

  function invKey(seed) {
    return 'loamlands:inv:' + seed;
  }

  function create() {
    return { slots: new Array(SLOTS).fill(null) };
  }

  // Same-item non-full stacks merge first, then empty slots, both in slot
  // order. Tool slots have a non-null wear, so tools never merge: each one
  // lands in an empty slot with count 1 and its starting wear.
  function add(inv, itemId, count) {
    const item = itemOf(itemId);
    if (item === null || !(count > 0)) return 0;
    const slots = inv.slots;
    let left = count;
    for (let i = 0; i < slots.length && left > 0; i++) {
      const slot = slots[i];
      if (slot === null || slot.item !== itemId || slot.wear !== null) continue;
      const room = item.stack - slot.count;
      if (room <= 0) continue;
      const take = Math.min(room, left);
      slot.count += take;
      left -= take;
    }
    for (let i = 0; i < slots.length && left > 0; i++) {
      if (slots[i] !== null) continue;
      const take = Math.min(item.stack, left);
      slots[i] = { item: itemId, count: take, wear: item.kind === 'tool' ? item.tool.wear : null };
      left -= take;
    }
    return count - left;
  }

  function transfer(inv, from, to) {
    if (!validIndex(from) || !validIndex(to) || from === to) return;
    const slots = inv.slots;
    const source = slots[from];
    const target = slots[to];
    if (source === null && target === null) return;
    if (target === null) {
      slots[to] = source;
      slots[from] = null;
      return;
    }
    if (source.item === target.item && source.wear === null && target.wear === null &&
        target.count < items.MAX_STACK) {
      const move = Math.min(items.MAX_STACK - target.count, source.count);
      target.count += move;
      source.count -= move;
      if (source.count === 0) slots[from] = null;
    } else {
      slots[to] = source;
      slots[from] = target;
    }
  }

  function takeOne(inv, slot) {
    if (!validIndex(slot)) return false;
    const entry = inv.slots[slot];
    if (entry === null || entry.wear !== null) return false;
    entry.count -= 1;
    if (entry.count === 0) inv.slots[slot] = null;
    return true;
  }

  function takeItem(inv, itemId, count) {
    if (itemOf(itemId) === null || !(count > 0)) return 0;
    const slots = inv.slots;
    let left = count;
    for (let i = 0; i < slots.length && left > 0; i++) {
      const slot = slots[i];
      if (slot === null || slot.item !== itemId || slot.wear !== null) continue;
      const take = Math.min(slot.count, left);
      slot.count -= take;
      left -= take;
      if (slot.count === 0) slots[i] = null;
    }
    return count - left;
  }

  function wearTool(inv, slot) {
    if (!validIndex(slot)) return false;
    const entry = inv.slots[slot];
    if (entry === null || entry.wear === null) return false;
    entry.wear -= 1;
    if (entry.wear <= 0) {
      inv.slots[slot] = null;
      return true;
    }
    return false;
  }

  function count(inv, itemId) {
    let total = 0;
    for (const slot of inv.slots) {
      if (slot !== null && slot.item === itemId) total += slot.count;
    }
    return total;
  }

  function has(inv, itemId, units) {
    return count(inv, itemId) >= units;
  }

  function save(inv, seed) {
    const ls = globalThis.localStorage;
    if (!ls) return;
    try {
      ls.setItem(invKey(seed), JSON.stringify({ slots: inv.slots }));
    } catch (e) {}
  }

  function load(inv, seed) {
    const ls = globalThis.localStorage;
    if (!ls) return;
    let text;
    try {
      text = ls.getItem(invKey(seed));
    } catch (e) {
      return;
    }
    if (text === null || text === undefined) return;
    let obj;
    try {
      obj = JSON.parse(text);
    } catch (e) {
      return;
    }
    if (obj === null || typeof obj !== 'object' || !Array.isArray(obj.slots)) return;
    if (obj.slots.length !== SLOTS) return;
    const slots = new Array(SLOTS);
    for (let i = 0; i < SLOTS; i++) {
      const raw = obj.slots[i];
      if (raw === null) {
        slots[i] = null;
        continue;
      }
      if (typeof raw !== 'object') return;
      const item = itemOf(raw.item);
      if (item === null) return;
      if (!Number.isInteger(raw.count) || raw.count < 1 || raw.count > items.MAX_STACK) return;
      if (item.kind === 'tool') {
        // The shared data shape allows no other tool slot: count is always 1
        // and a tool whose wear reaches 0 has already broken.
        if (raw.count !== 1 || !Number.isInteger(raw.wear) || raw.wear < 1) return;
        slots[i] = { item: raw.item, count: raw.count, wear: raw.wear };
      } else {
        if (raw.wear !== null) return;
        slots[i] = { item: raw.item, count: raw.count, wear: null };
      }
    }
    inv.slots = slots;
  }

  function clear(seed) {
    try {
      const ls = globalThis.localStorage;
      if (ls) ls.removeItem(invKey(seed));
    } catch (e) {}
  }

  VX.inventory = {
    create,
    add,
    transfer,
    takeOne,
    takeItem,
    wearTool,
    count,
    has,
    save,
    load,
    clear
  };
})();