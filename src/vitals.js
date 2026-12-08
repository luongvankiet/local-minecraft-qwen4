(function () {
  'use strict';
  const VX = globalThis.VX || (globalThis.VX = {});
  const core = VX.core;
  const items = VX.items;

  const REGEN_DELAY = 10;
  const REGEN_EVERY = 4;
  const REGEN_AMOUNT = 1;
  const KNOCK_SPEED = 4.5;
  const KNOCK_UP = 3.0;
  const CREATURE_KNOCK = 0.35;
  const FLASH_TIME = 0.25;

  function create() {
    return { health: items.MAX_HEALTH, sinceHit: 0, regenTimer: 0, dead: false };
  }

  function update(v, dt) {
    v.sinceHit += dt;
    if (v.dead) return;
    if (v.sinceHit >= REGEN_DELAY && v.health < items.MAX_HEALTH) {
      v.regenTimer += dt;
      if (v.regenTimer >= REGEN_EVERY) {
        v.health = Math.min(items.MAX_HEALTH, v.health + REGEN_AMOUNT);
        v.regenTimer = 0;
      }
    }
  }

  // A source at the player's own position gives no knock direction, so the
  // velocities stay as they are; health and the timers still change.
  function hitPlayer(v, player, amount, fromX, fromZ) {
    const before = v.health;
    v.health = Math.max(0, before - amount);
    v.sinceHit = 0;
    v.regenTimer = 0;
    const fell = v.health === 0 && before > 0;
    if (v.health === 0) v.dead = true;
    const dx = player.x - fromX;
    const dz = player.z - fromZ;
    const len = Math.hypot(dx, dz);
    if (len > 0) {
      player.vx = (dx / len) * KNOCK_SPEED;
      player.vz = (dz / len) * KNOCK_SPEED;
      player.vy = KNOCK_UP;
    }
    return fell;
  }

  // Distance from the ray origin to the box entry point, or null when the ray
  // misses or the box lies wholly behind the origin.
  function rayBoxDistance(ox, oy, oz, dx, dy, dz, minX, minY, minZ, maxX, maxY, maxZ) {
    const o = [ox, oy, oz];
    const d = [dx, dy, dz];
    const lo = [minX, minY, minZ];
    const hi = [maxX, maxY, maxZ];
    let tMin = -Infinity;
    let tMax = Infinity;
    for (let i = 0; i < 3; i++) {
      if (d[i] === 0) {
        if (o[i] < lo[i] || o[i] > hi[i]) return null;
      } else {
        let t1 = (lo[i] - o[i]) / d[i];
        let t2 = (hi[i] - o[i]) / d[i];
        if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
        if (t1 > tMin) tMin = t1;
        if (t2 < tMax) tMax = t2;
        if (tMin > tMax) return null;
      }
    }
    if (tMax < 0) return null;
    return tMin > 0 ? tMin : 0;
  }

  function creatureInCrosshair(list, player, maxDist = 5) {
    const eyeY = player.y + core.PLAYER.eyeHeight;
    const cp = Math.cos(player.pitch);
    const dx = -Math.sin(player.yaw) * cp;
    const dy = Math.sin(player.pitch);
    const dz = -Math.cos(player.yaw) * cp;
    let best = null;
    let bestDist = Infinity;
    for (const c of list) {
      const size = VX.creatures.sizeOf(c.kind);
      if (size === null) continue;
      const half = size.width / 2;
      const t = rayBoxDistance(player.x, eyeY, player.z, dx, dy, dz,
        c.x - half, c.y, c.z - half,
        c.x + half, c.y + size.height, c.z + half);
      if (t !== null && t < maxDist && t < bestDist) {
        bestDist = t;
        best = c;
      }
    }
    return best;
  }

  function hitCreature(creature, toolId, player) {
    const damage = items.damageFor(toolId);
    const held = items.get(toolId);
    const tool = held !== null && held.kind === 'tool' ? toolId : null;
    creature.health = Math.max(0, creature.health - damage);
    creature.flashTimer = FLASH_TIME;
    const dx = creature.x - player.x;
    const dz = creature.z - player.z;
    const len = Math.hypot(dx, dz);
    if (len > 0) {
      creature.x += (dx / len) * CREATURE_KNOCK;
      creature.z += (dz / len) * CREATURE_KNOCK;
    }
    const died = creature.health <= 0;
    let drops = [];
    if (died) {
      if (creature.kind === 'cow') drops = [{ item: items.COW_DROP.item, count: items.COW_DROP.count }];
      else if (creature.kind === 'pig') drops = [{ item: items.PIG_DROP.item, count: items.PIG_DROP.count }];
    } else if (creature.kind === 'cow' || creature.kind === 'pig') {
      creature.state = 'flee';
      creature.stateTimer = items.ANIMAL_FLEE_TIME;
    }
    return { damage, tool, died, drops };
  }

  // The contract gives canEat the slot signature only, so the full-health
  // guard belongs to the caller, which holds the vitals object.
  function canEat(inv, slot) {
    const s = inv.slots[slot];
    if (!s) return false;
    const it = items.get(s.item);
    return it !== null && it.kind === 'food';
  }

  function eat(v) {
    v.health = Math.min(items.MAX_HEALTH, v.health + items.FOOD_HEAL);
  }

  function respawn(v) {
    v.health = items.MAX_HEALTH;
    v.dead = false;
    v.sinceHit = 0;
    v.regenTimer = 0;
  }

  VX.vitals = {
    create,
    update,
    hitPlayer,
    creatureInCrosshair,
    hitCreature,
    canEat,
    eat,
    respawn
  };
})();