(function () {
  'use strict';
  const VX = globalThis.VX || (globalThis.VX = {});

  const GRAVITY = 25;
  const JUMP_SPEED = 8.5;
  const WALK_SPEED = 4.5;
  const SPRINT_SPEED = 7.0;
  const FLY_SPEED = 10;
  const TERMINAL_FALL = -60;
  const WATER_GRAVITY = 7;
  const WATER_FALL = -4;
  const WATER_SPEED = 2.2;
  const SWIM_SPEED = 3.5;
  const MAX_SUBSTEP = 1 / 30;
  // Overlaps thinner than this count as touching, not penetration: a clamped
  // AABB edge can sit one ulp past a face, and treating that as solid makes
  // later axis moves clamp against the wall and throw the player up it.
  const TOUCH_EPS = 1e-9;

  function createPlayer(x, y, z) {
    return {
      x: x, y: y, z: z,
      vx: 0, vy: 0, vz: 0,
      yaw: 0, pitch: 0,
      onGround: false, inWater: false, flying: false
    };
  }

  // Move one axis by delta, clamp against solid blocks the AABB overlaps,
  // and report whether the move was blocked.
  function moveAxis(player, world, axis, delta) {
    if (delta === 0) return false;
    const P = VX.core.PLAYER;
    const half = P.width / 2;
    if (axis === 0) player.x += delta;
    else if (axis === 1) player.y += delta;
    else player.z += delta;

    const minX = player.x - half;
    const maxX = player.x + half;
    const minY = player.y;
    const maxY = player.y + P.height;
    const minZ = player.z - half;
    const maxZ = player.z + half;

    const x0 = Math.floor(minX), x1 = Math.floor(maxX);
    const y0 = Math.floor(minY), y1 = Math.floor(maxY);
    const z0 = Math.floor(minZ), z1 = Math.floor(maxZ);

    let blocked = false;
    let face = delta > 0 ? Infinity : -Infinity;
    for (let bx = x0; bx <= x1; bx++) {
      for (let by = y0; by <= y1; by++) {
        for (let bz = z0; bz <= z1; bz++) {
          if (!VX.blocks.isSolid(world.getBlock(bx, by, bz))) continue;
          if (!(minX < bx + 1 - TOUCH_EPS && maxX > bx + TOUCH_EPS &&
                minY < by + 1 - TOUCH_EPS && maxY > by + TOUCH_EPS &&
                minZ < bz + 1 - TOUCH_EPS && maxZ > bz + TOUCH_EPS)) continue;
          blocked = true;
          if (axis === 0) {
            if (delta > 0) { if (bx < face) face = bx; } else if (bx + 1 > face) face = bx + 1;
          } else if (axis === 1) {
            if (delta > 0) { if (by < face) face = by; } else if (by + 1 > face) face = by + 1;
          } else {
            if (delta > 0) { if (bz < face) face = bz; } else if (bz + 1 > face) face = bz + 1;
          }
        }
      }
    }

    if (!blocked) return false;
    if (axis === 0) player.x = delta > 0 ? face - half : face + half;
    else if (axis === 1) player.y = delta > 0 ? face - P.height : face;
    else player.z = delta > 0 ? face - half : face + half;
    return true;
  }

  // The swim-up push for jump held outside the water branch: it runs while the
  // feet are still in water, and while the player pushes into a bank, a solid
  // block just ahead at the feet with liquid one block below them. This carries
  // the feet over a bank at or one block above the water; a higher bank stays
  // out of reach, and open water has no wall to push on, so jump only bobs at
  // the surface.
  function swimUp(player, world, mx, mz) {
    const bx = Math.floor(player.x);
    const bz = Math.floor(player.z);
    const fy = Math.floor(player.y);
    if (VX.blocks.isLiquid(world.getBlock(bx, fy, bz))) return true;
    const half = VX.core.PLAYER.width / 2;
    const wx = Math.floor(player.x + mx * (half + TOUCH_EPS));
    const wz = Math.floor(player.z + mz * (half + TOUCH_EPS));
    if (!VX.blocks.isSolid(world.getBlock(wx, fy, wz))) return false;
    return VX.blocks.isLiquid(world.getBlock(bx, fy - 1, bz));
  }

  function substep(player, world, dt, input) {
    player.inWater = VX.blocks.isLiquid(
      world.getBlock(Math.floor(player.x), Math.floor(player.y + 0.9), Math.floor(player.z)));

    const sinYaw = Math.sin(player.yaw);
    const cosYaw = Math.cos(player.yaw);
    const along = input.forward - input.back;
    const across = input.right - input.left;
    let mx = -sinYaw * along + cosYaw * across;
    let mz = -cosYaw * along - sinYaw * across;
    const len = Math.sqrt(mx * mx + mz * mz);
    if (len > 1) {
      mx /= len;
      mz /= len;
    }

    let speed;
    if (player.flying) speed = FLY_SPEED;
    else if (player.inWater) speed = WATER_SPEED;
    else speed = input.sprint ? SPRINT_SPEED : WALK_SPEED;
    player.vx = mx * speed;
    player.vz = mz * speed;

    if (player.flying) {
      if (input.jump) player.vy = FLY_SPEED;
      else if (input.sprint) player.vy = -FLY_SPEED;
      else player.vy = 0;
    } else if (player.inWater) {
      player.vy -= WATER_GRAVITY * dt;
      if (player.vy < WATER_FALL) player.vy = WATER_FALL;
      if (input.jump) player.vy = SWIM_SPEED;
    } else if (input.jump && swimUp(player, world, mx, mz)) {
      player.vy = SWIM_SPEED;
    } else {
      player.vy -= GRAVITY * dt;
      if (player.vy < TERMINAL_FALL) player.vy = TERMINAL_FALL;
      if (player.onGround && input.jump) {
        player.vy = JUMP_SPEED;
        player.onGround = false;
      }
    }

    player.onGround = false;
    if (moveAxis(player, world, 0, player.vx * dt)) player.vx = 0;
    const vy = player.vy;
    if (moveAxis(player, world, 1, vy * dt)) {
      player.vy = 0;
      if (vy <= 0) player.onGround = true;
    }
    if (moveAxis(player, world, 2, player.vz * dt)) player.vz = 0;
  }

  function step(player, world, dt, input) {
    if (!(dt > 0)) return;
    let remaining = dt;
    while (remaining > 0) {
      const h = remaining > MAX_SUBSTEP ? MAX_SUBSTEP : remaining;
      substep(player, world, h, input);
      remaining -= h;
    }
  }

  function raycast(world, player, maxDist = 5) {
    const P = VX.core.PLAYER;
    const ox = player.x;
    const oy = player.y + P.eyeHeight;
    const oz = player.z;
    const cp = Math.cos(player.pitch);
    const dx = -Math.sin(player.yaw) * cp;
    const dy = Math.sin(player.pitch);
    const dz = -Math.cos(player.yaw) * cp;

    let bx = Math.floor(ox);
    let by = Math.floor(oy);
    let bz = Math.floor(oz);
    const start = world.getBlock(bx, by, bz);
    if (!VX.blocks.isAir(start) && !VX.blocks.isLiquid(start)) {
      return { x: bx, y: by, z: bz, nx: 0, ny: 0, nz: 0 };
    }

    const stepX = dx > 0 ? 1 : dx < 0 ? -1 : 0;
    const stepY = dy > 0 ? 1 : dy < 0 ? -1 : 0;
    const stepZ = dz > 0 ? 1 : dz < 0 ? -1 : 0;
    const tDeltaX = dx !== 0 ? Math.abs(1 / dx) : Infinity;
    const tDeltaY = dy !== 0 ? Math.abs(1 / dy) : Infinity;
    const tDeltaZ = dz !== 0 ? Math.abs(1 / dz) : Infinity;
    let tMaxX = dx !== 0 ? ((stepX > 0 ? bx + 1 : bx) - ox) / dx : Infinity;
    let tMaxY = dy !== 0 ? ((stepY > 0 ? by + 1 : by) - oy) / dy : Infinity;
    let tMaxZ = dz !== 0 ? ((stepZ > 0 ? bz + 1 : bz) - oz) / dz : Infinity;

    let nx = 0, ny = 0, nz = 0;
    for (;;) {
      let axis;
      let tNext;
      if (tMaxX <= tMaxY && tMaxX <= tMaxZ) { axis = 0; tNext = tMaxX; }
      else if (tMaxY <= tMaxZ) { axis = 1; tNext = tMaxY; }
      else { axis = 2; tNext = tMaxZ; }
      if (tNext > maxDist) return null;
      if (axis === 0) {
        bx += stepX; tMaxX += tDeltaX;
        nx = -stepX; ny = 0; nz = 0;
      } else if (axis === 1) {
        by += stepY; tMaxY += tDeltaY;
        nx = 0; ny = -stepY; nz = 0;
      } else {
        bz += stepZ; tMaxZ += tDeltaZ;
        nx = 0; ny = 0; nz = -stepZ;
      }
      const id = world.getBlock(bx, by, bz);
      if (!VX.blocks.isAir(id) && !VX.blocks.isLiquid(id)) {
        return { x: bx, y: by, z: bz, nx: nx, ny: ny, nz: nz };
      }
    }
  }

  VX.physics = {
    createPlayer: createPlayer,
    step: step,
    raycast: raycast
  };
})();