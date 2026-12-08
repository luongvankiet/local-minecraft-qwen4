(function () {
  'use strict';
  const VX = globalThis.VX || (globalThis.VX = {});

  const core = {
    CHUNK_SIZE: 16,
    WORLD_HEIGHT: 64,
    SEA_LEVEL: 20,
    VIEW_DISTANCE: 6,
    DAY_LENGTH: 240,
    PLAYER: { width: 0.6, height: 1.8, eyeHeight: 1.62 },

    chunkIndex(v) {
      return Math.floor(v / core.CHUNK_SIZE);
    },

    localIndex(v) {
      return v - Math.floor(v / core.CHUNK_SIZE) * core.CHUNK_SIZE;
    },

    chunkKey(cx, cz) {
      return cx + ',' + cz;
    },

    hashSeed(text) {
      const s = String(text);
      let h = 0x811c9dc5;
      for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 0x01000193) >>> 0;
      }
      return h >>> 0;
    },

    mulberry32(seed) {
      let a = seed >>> 0;
      return function () {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    },

    clamp(v, lo, hi) {
      return v < lo ? lo : v > hi ? hi : v;
    }
  };

  VX.core = core;
})();