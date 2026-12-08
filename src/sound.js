(function () {
  'use strict';
  const VX = globalThis.VX || (globalThis.VX = {});
  const core = VX.core;

  const names = [
    'step', 'tick', 'break', 'place', 'pickup', 'craft', 'toolBreak', 'hit',
    'hurt', 'fell', 'eat', 'growl', 'murkDie', 'cowLow', 'pigGrunt', 'uiClick'
  ];

  // duration in seconds, wave shape, pitch slide in Hz, peak gain. Gains stay
  // at or below 0.3; the harsh waves (sawtooth, square) only appear low and
  // short, for growls, grunts and a tool cracking.
  const effects = {
    step: { duration: 0.08, wave: 'sine', freqFrom: 170, freqTo: 85, gain: 0.10 },
    tick: { duration: 0.05, wave: 'triangle', freqFrom: 850, freqTo: 640, gain: 0.07 },
    break: { duration: 0.30, wave: 'triangle', freqFrom: 320, freqTo: 65, gain: 0.24 },
    place: { duration: 0.08, wave: 'sine', freqFrom: 210, freqTo: 320, gain: 0.15 },
    pickup: { duration: 0.12, wave: 'sine', freqFrom: 660, freqTo: 990, gain: 0.15 },
    craft: { duration: 0.20, wave: 'triangle', freqFrom: 420, freqTo: 700, gain: 0.18 },
    toolBreak: { duration: 0.22, wave: 'sawtooth', freqFrom: 240, freqTo: 60, gain: 0.15 },
    hit: { duration: 0.08, wave: 'sine', freqFrom: 220, freqTo: 110, gain: 0.18 },
    hurt: { duration: 0.18, wave: 'triangle', freqFrom: 340, freqTo: 170, gain: 0.20 },
    fell: { duration: 0.45, wave: 'sine', freqFrom: 480, freqTo: 90, gain: 0.20 },
    eat: { duration: 0.16, wave: 'triangle', freqFrom: 250, freqTo: 160, gain: 0.11 },
    growl: { duration: 0.45, wave: 'sawtooth', freqFrom: 95, freqTo: 52, gain: 0.12 },
    murkDie: { duration: 0.50, wave: 'sawtooth', freqFrom: 150, freqTo: 38, gain: 0.16 },
    cowLow: { duration: 0.50, wave: 'triangle', freqFrom: 145, freqTo: 95, gain: 0.13 },
    pigGrunt: { duration: 0.12, wave: 'square', freqFrom: 190, freqTo: 130, gain: 0.09 },
    uiClick: { duration: 0.05, wave: 'sine', freqFrom: 1250, freqTo: 950, gain: 0.06 }
  };

  // Envelope floor: gains below this are silence, and starting and ending at
  // the floor keeps every effect from clicking at its start or end.
  const FLOOR = 0.0001;
  const ATTACK = 0.008;
  // Pitch varies a little per play so repeated effects (footsteps, harvest
  // ticks) do not grate.
  const VARIATION = 0.08;

  let ctx = null;
  let enabled = true;

  function init() {
    if (ctx) return;
    const Ctor = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!Ctor) return;
    try {
      ctx = new Ctor();
    } catch (err) {
      ctx = null;
      return;
    }
    if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      const p = ctx.resume();
      if (p && typeof p.catch === 'function') p.catch(function () {});
    }
  }

  function toggle() {
    enabled = !enabled;
    return enabled;
  }

  function isEnabled() {
    return enabled;
  }

  function play(name, opts) {
    if (!enabled || !ctx) return;
    const fx = effects[name];
    if (!fx) return;
    const volume = core.clamp(opts && opts.volume !== undefined ? opts.volume : 1, 0, 1);
    const rate = core.clamp(opts && opts.rate !== undefined ? opts.rate : 1, 0.5, 2);
    const t0 = ctx.currentTime;
    const dur = fx.duration / rate;
    const vary = 1 + (Math.random() - 0.5) * VARIATION;
    const peak = Math.max(FLOOR, fx.gain * volume);
    const attack = Math.min(ATTACK, dur * 0.25);

    const osc = ctx.createOscillator();
    osc.type = fx.wave;
    osc.frequency.setValueAtTime(fx.freqFrom * rate * vary, t0);
    osc.frequency.exponentialRampToValueAtTime(fx.freqTo * rate * vary, t0 + dur);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(FLOOR, t0);
    gain.gain.linearRampToValueAtTime(peak, t0 + attack);
    gain.gain.exponentialRampToValueAtTime(FLOOR, t0 + dur);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + dur);
  }

  function volumeForDistance(d, maxDist) {
    return core.clamp(1 - d / maxDist, 0, 1);
  }

  VX.sound = {
    names,
    effects,
    init,
    toggle,
    isEnabled,
    play,
    volumeForDistance
  };
})();