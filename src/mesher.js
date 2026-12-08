(function () {
  'use strict';
  const VX = globalThis.VX || (globalThis.VX = {});

  const CHUNK_SIZE = VX.core.CHUNK_SIZE;
  const WORLD_HEIGHT = VX.core.WORLD_HEIGHT;
  const WATER = VX.blocks.WATER;

  const PAD = CHUNK_SIZE + 2;
  const STEP_X = 1;
  const STEP_Z = PAD;
  const STEP_Y = PAD * PAD;
  const GRID_SIZE = STEP_Y * (WORLD_HEIGHT + 2);

  // Unit cube corners: c0 (0,0,0) .. c7 (0,1,1) per the contract numbering.
  const CORNER_X = [0, 1, 1, 0, 0, 1, 1, 0];
  const CORNER_Y = [0, 0, 1, 1, 0, 0, 1, 1];
  const CORNER_Z = [0, 0, 0, 0, 1, 1, 1, 1];
  const AXIS_COORDS = [CORNER_X, CORNER_Y, CORNER_Z];
  const AXIS_STEP = [STEP_X, STEP_Y, STEP_Z];

  // Face table: normal, shade, tangent axes (u, v), corner order per the contract.
  const FACE_DEFS = [
    [0, 1, 0, 1.0, 0, 2, 3, 7, 6, 2],
    [0, -1, 0, 0.55, 0, 2, 0, 1, 5, 4],
    [1, 0, 0, 0.8, 1, 2, 1, 2, 6, 5],
    [-1, 0, 0, 0.8, 1, 2, 0, 4, 7, 3],
    [0, 0, 1, 0.7, 0, 1, 4, 5, 6, 7],
    [0, 0, -1, 0.7, 0, 1, 1, 0, 3, 2]
  ];

  const FACES = FACE_DEFS.map((def) => {
    const nx = def[0];
    const ny = def[1];
    const nz = def[2];
    const corners = def.slice(6);
    const uAxis = def[4];
    const vAxis = def[5];
    return {
      nx, ny, nz,
      shade: def[3],
      nOff: nx * AXIS_STEP[0] + ny * AXIS_STEP[1] + nz * AXIS_STEP[2],
      uStep: AXIS_STEP[uAxis],
      vStep: AXIS_STEP[vAxis],
      corners,
      du: corners.map((c) => (AXIS_COORDS[uAxis][c] === 1 ? 1 : -1)),
      dv: corners.map((c) => (AXIS_COORDS[vAxis][c] === 1 ? 1 : -1))
    };
  });

  const AO_BRIGHTNESS = [0.5, 0.72, 0.87, 1.0];

  const TRANSPARENT = new Uint8Array(256);
  const OPAQUE = new Uint8Array(256);
  for (let id = 0; id < 256; id++) {
    TRANSPARENT[id] = VX.blocks.isTransparent(id) ? 1 : 0;
    OPAQUE[id] = VX.blocks.isSolid(id) && !VX.blocks.isTransparent(id) ? 1 : 0;
  }

  function hashInt(x, y, z, faceIndex) {
    let h = 2166136261 >>> 0;
    h = Math.imul(h ^ x, 16777619) >>> 0;
    h = Math.imul(h ^ y, 16777619) >>> 0;
    h = Math.imul(h ^ z, 16777619) >>> 0;
    h = Math.imul(h ^ faceIndex, 16777619) >>> 0;
    h ^= h >>> 16;
    h = Math.imul(h, 0x85ebca6b) >>> 0;
    h ^= h >>> 13;
    h = Math.imul(h, 0xc2b2ae35) >>> 0;
    h ^= h >>> 16;
    return h >>> 0;
  }

  function clampByte(v) {
    return v < 0 ? 0 : v > 255 ? 255 : v;
  }

  function buildChunkMesh(world, cx, cz) {
    const grid = new Uint8Array(GRID_SIZE);
    // The y = -1 layer reads as opaque: no faces are emitted at the world bottom.
    grid.fill(VX.blocks.STONE, 0, STEP_Y);

    const baseX = cx * CHUNK_SIZE;
    const baseZ = cz * CHUNK_SIZE;
    for (let y = 0; y < WORLD_HEIGHT; y++) {
      const layer = (y + 1) * STEP_Y;
      for (let pz = 0; pz < PAD; pz++) {
        const wz = baseZ + pz - 1;
        const row = layer + pz * STEP_Z;
        for (let px = 0; px < PAD; px++) {
          grid[row + px] = world.getBlock(baseX + px - 1, y, wz);
        }
      }
    }

    const opaque = { positions: [], normals: [], colors: [], indices: [] };
    const water = { positions: [], normals: [], colors: [], indices: [] };

    for (let y = 0; y < WORLD_HEIGHT; y++) {
      for (let z = 0; z < CHUNK_SIZE; z++) {
        let layer = (y + 1) * STEP_Y + (z + 1) * STEP_Z + 1;
        for (let x = 0; x < CHUNK_SIZE; x++, layer += STEP_X) {
          const id = grid[layer];
          if (id === 0) continue;
          const entry = VX.blocks.table[id];
          const isWater = id === WATER;

          for (let f = 0; f < 6; f++) {
            const face = FACES[f];
            const nIdx = layer + face.nOff;
            const nId = grid[nIdx];
            if (isWater ? nId !== 0 : TRANSPARENT[nId] === 0) continue;

            const mesh = isWater ? water : opaque;
            const base = f === 0 ? entry.colors.top : f === 1 ? entry.colors.bottom : entry.colors.side;
            const shade = face.shade;
            const variation = hashInt(baseX + x, y, baseZ + z, f) % 13 - 6;
            const waterTop = isWater && f === 0;
            const vBase = mesh.positions.length / 3;

            for (let k = 0; k < 4; k++) {
              const c = face.corners[k];
              const du = face.du[k];
              const dv = face.dv[k];
              const s1 = OPAQUE[grid[nIdx + du * face.uStep]];
              const s2 = OPAQUE[grid[nIdx + dv * face.vStep]];
              const cornerBlock = OPAQUE[grid[nIdx + du * face.uStep + dv * face.vStep]];
              const ao = s1 && s2 ? 0 : 3 - s1 - s2 - cornerBlock;
              const bright = AO_BRIGHTNESS[ao];
              const dy = CORNER_Y[c];
              mesh.positions.push(x + CORNER_X[c], waterTop && dy === 1 ? y + 0.875 : y + dy, z + CORNER_Z[c]);
              mesh.normals.push(face.nx, face.ny, face.nz);
              mesh.colors.push(
                clampByte(Math.round(base[0] * shade * bright) + variation),
                clampByte(Math.round(base[1] * shade * bright) + variation),
                clampByte(Math.round(base[2] * shade * bright) + variation)
              );
            }
            mesh.indices.push(vBase, vBase + 1, vBase + 2, vBase, vBase + 2, vBase + 3);
          }
        }
      }
    }

    return {
      opaque: toMesh(opaque),
      water: toMesh(water)
    };
  }

  function toMesh(b) {
    return {
      positions: Float32Array.from(b.positions),
      normals: Float32Array.from(b.normals),
      colors: Uint8Array.from(b.colors),
      indices: Uint32Array.from(b.indices)
    };
  }

  VX.mesher = { buildChunkMesh };
})();