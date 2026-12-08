(function () {
  'use strict';
  const VX = globalThis.VX || (globalThis.VX = {});
  const core = VX.core;
  const blocks = VX.blocks;

  const CHUNK = core.CHUNK_SIZE;
  const HEIGHT = core.WORLD_HEIGHT;
  const SEA_LEVEL = core.SEA_LEVEL;
  const SNOW_LINE = 44;

  function mix32(h) {
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    return (h ^ (h >>> 16)) >>> 0;
  }

  function lattice01(seed, xi, zi) {
    const h = (seed ^ Math.imul(xi, 0x27d4eb2d) ^ Math.imul(zi, 0x9e3779b9)) >>> 0;
    return mix32(h) / 4294967296;
  }

  function valueNoise(x, z, freq, seed) {
    const xf = x * freq;
    const zf = z * freq;
    const xi = Math.floor(xf);
    const zi = Math.floor(zf);
    const tx = xf - xi;
    const tz = zf - zi;
    const u = tx * tx * (3 - 2 * tx);
    const v = tz * tz * (3 - 2 * tz);
    const a = lattice01(seed, xi, zi);
    const b = lattice01(seed, xi + 1, zi);
    const c = lattice01(seed, xi, zi + 1);
    const d = lattice01(seed, xi + 1, zi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }

  function fbm01(x, z, freq, seed) {
    let sum = 0;
    let amp = 1;
    let total = 0;
    let f = freq;
    for (let o = 0; o < 3; o++) {
      sum += amp * valueNoise(x, z, f, seed + o);
      total += amp;
      amp /= 2;
      f *= 2;
    }
    return sum / total;
  }

  function heightAt(seed, x, z) {
    const rolling = fbm01(x, z, 1 / 56, seed);
    const mask = valueNoise(x, z, 1 / 80, seed ^ 0x5f356495);
    const m = Math.max(0, mask - 0.5) / 0.5;
    const h = (SEA_LEVEL - 8) + rolling * 20 + m * m * 30;
    return core.clamp(Math.round(h), 1, HEIGHT - 1);
  }

  function treeHash(seed, x, z) {
    const h = (seed ^ Math.imul(x, 0x85ebca77) ^ Math.imul(z, 0xc2b2ae35)) >>> 0;
    return mix32(h);
  }

  function generateChunk(seed, cx, cz) {
    const data = new Uint8Array(CHUNK * CHUNK * HEIGHT);
    const x0 = cx * CHUNK;
    const z0 = cz * CHUNK;

    for (let lz = 0; lz < CHUNK; lz++) {
      const z = z0 + lz;
      for (let lx = 0; lx < CHUNK; lx++) {
        const x = x0 + lx;
        const h = heightAt(seed, x, z);
        const shore = h <= SEA_LEVEL + 1;
        const top = shore ? blocks.SAND : h >= SNOW_LINE ? blocks.SNOW : blocks.GRASS;
        for (let y = 0; y <= h; y++) {
          let id;
          if (y === h) {
            id = top;
          } else if (shore && y >= h - 2) {
            id = blocks.SAND;
          } else if (y > h - 4) {
            id = blocks.DIRT;
          } else {
            id = blocks.STONE;
          }
          data[(y * CHUNK + lz) * CHUNK + lx] = id;
        }
        if (h < SEA_LEVEL) {
          for (let y = h + 1; y <= SEA_LEVEL; y++) {
            data[(y * CHUNK + lz) * CHUNK + lx] = blocks.WATER;
          }
        }
      }
    }

    for (let bx = x0 - 3; bx <= x0 + CHUNK + 2; bx++) {
      for (let bz = z0 - 3; bz <= z0 + CHUNK + 2; bz++) {
        const th = treeHash(seed, bx, bz);
        if (th % 1000 >= 20) continue;
        const h = heightAt(seed, bx, bz);
        if (h <= SEA_LEVEL + 1 || h >= SNOW_LINE) continue;
        const trunkTop = h + 4 + ((th >>> 10) % 3);

        if (bx >= x0 && bx < x0 + CHUNK && bz >= z0 && bz < z0 + CHUNK) {
          const lx = bx - x0;
          const lz = bz - z0;
          for (let y = h + 1; y <= trunkTop; y++) {
            data[(y * CHUNK + lz) * CHUNK + lx] = blocks.WOOD;
          }
        }

        for (let dy = -2; dy <= 2; dy++) {
          const wy = trunkTop + dy;
          if (wy < 0 || wy >= HEIGHT) continue;
          for (let dz = -2; dz <= 2; dz++) {
            const wz = bz + dz;
            if (wz < z0 || wz >= z0 + CHUNK) continue;
            const lz = wz - z0;
            for (let dx = -2; dx <= 2; dx++) {
              if (dx * dx + dy * dy + dz * dz > 4) continue;
              const wx = bx + dx;
              if (wx < x0 || wx >= x0 + CHUNK) continue;
              const i = (wy * CHUNK + lz) * CHUNK + (wx - x0);
              if (data[i] === blocks.AIR) data[i] = blocks.LEAVES;
            }
          }
        }

        const capY = trunkTop + 3;
        if (capY < HEIGHT && bx >= x0 && bx < x0 + CHUNK && bz >= z0 && bz < z0 + CHUNK) {
          const i = (capY * CHUNK + (bz - z0)) * CHUNK + (bx - x0);
          if (data[i] === blocks.AIR) data[i] = blocks.LEAVES;
        }
      }
    }

    return data;
  }

  function create(seed) {
    const seedU = seed >>> 0;
    let cacheCx = NaN;
    let cacheCz = NaN;
    let cacheData = null;

    const world = {
      seed: seedU,
      chunks: new Map(),
      edits: new Map(),

      ensureChunk(cx, cz) {
        const key = core.chunkKey(cx, cz);
        let data = this.chunks.get(key);
        if (data === undefined) {
          data = generateChunk(seedU, cx, cz);
          if (this.edits.size > 0) {
            for (const [editKey, id] of this.edits) {
              const parts = editKey.split(',');
              const x = +parts[0];
              const y = +parts[1];
              const z = +parts[2];
              if (!Number.isInteger(x) || !Number.isInteger(y) || !Number.isInteger(z)) continue;
              if (core.chunkIndex(x) !== cx || core.chunkIndex(z) !== cz) continue;
              if (y < 0 || y >= HEIGHT) continue;
              data[(y * CHUNK + (z & 15)) * CHUNK + (x & 15)] = id;
            }
          }
          this.chunks.set(key, data);
        }
        return data;
      },

      getBlock(x, y, z) {
        x = Math.floor(x);
        y = Math.floor(y);
        z = Math.floor(z);
        if (y < 0 || y >= HEIGHT) return 0;
        const cx = x >> 4;
        const cz = z >> 4;
        let data = cacheData;
        if (data === null || cx !== cacheCx || cz !== cacheCz) {
          data = this.ensureChunk(cx, cz);
          cacheCx = cx;
          cacheCz = cz;
          cacheData = data;
        }
        return data[(y * CHUNK + (z & 15)) * CHUNK + (x & 15)];
      },

      setBlock(x, y, z, id) {
        x = Math.floor(x);
        y = Math.floor(y);
        z = Math.floor(z);
        if (y < 0 || y >= HEIGHT) return false;
        if (!blocks.get(id)) return false;
        if (this.getBlock(x, y, z) === id) return false;
        const data = this.ensureChunk(x >> 4, z >> 4);
        data[(y * CHUNK + (z & 15)) * CHUNK + (x & 15)] = id;
        this.edits.set(x + ',' + y + ',' + z, id);
        return true;
      },

      isLoaded(cx, cz) {
        return this.chunks.has(core.chunkKey(cx, cz));
      },

      unloadChunk(cx, cz) {
        this.chunks.delete(core.chunkKey(cx, cz));
        if (cx === cacheCx && cz === cacheCz) {
          cacheData = null;
        }
      },

      findSpawn() {
        for (let x = -64; x <= 64; x++) {
          for (let z = -64; z <= 64; z++) {
            const data = this.ensureChunk(x >> 4, z >> 4);
            const lx = x & 15;
            const lz = z & 15;
            let topY = -1;
            let topId = 0;
            for (let y = HEIGHT - 1; y >= 0; y--) {
              const id = data[(y * CHUNK + lz) * CHUNK + lx];
              if (id !== 0) {
                topY = y;
                topId = id;
                break;
              }
            }
            if (topId !== 0 && topId !== blocks.WATER && topY >= SEA_LEVEL + 1) {
              return { x: x + 0.5, y: topY + 1, z: z + 0.5 };
            }
          }
        }
        return { x: 0.5, y: SEA_LEVEL + 2, z: 0.5 };
      },

      saveEdits() {
        const ls = globalThis.localStorage;
        if (!ls) return;
        try {
          const obj = {};
          for (const [k, v] of this.edits) obj[k] = v;
          ls.setItem('loamlands:edits:' + seedU, JSON.stringify(obj));
        } catch (e) {}
      },

      loadEdits() {
        const ls = globalThis.localStorage;
        if (!ls) return;
        try {
          const text = ls.getItem('loamlands:edits:' + seedU);
          if (text === null || text === undefined) return;
          const obj = JSON.parse(text);
          if (obj === null || typeof obj !== 'object') return;
          for (const k of Object.keys(obj)) {
            const id = obj[k];
            if (Number.isInteger(id) && id >= 0 && id < blocks.table.length) {
              this.edits.set(k, id);
            }
          }
        } catch (e) {}
      },

      resetEdits() {
        this.edits.clear();
        try {
          const ls = globalThis.localStorage;
          if (ls) ls.removeItem('loamlands:edits:' + seedU);
        } catch (e) {}
        this.chunks.clear();
        cacheData = null;
      }
    };

    return world;
  }

  VX.world = {
    create,
    generateChunk
  };
})();