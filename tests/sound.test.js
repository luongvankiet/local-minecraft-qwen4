'use strict';
const test = require('node:test');
const assert = require('node:assert');

require('../src/core.js');

const SOUND_PATH = require.resolve('../src/sound.js');

// Re-runs the module so each test starts from a fresh enabled flag and no
// AudioContext, whatever order the suite runs in.
function freshSound() {
  delete require.cache[SOUND_PATH];
  require('../src/sound.js');
  return globalThis.VX.sound;
}

function makeParam() {
  return {
    events: [],
    setValueAtTime(value, time) {
      this.events.push({ method: 'setValueAtTime', value, time });
    },
    linearRampToValueAtTime(value, time) {
      this.events.push({ method: 'linearRampToValueAtTime', value, time });
    },
    exponentialRampToValueAtTime(value, time) {
      this.events.push({ method: 'exponentialRampToValueAtTime', value, time });
    }
  };
}

// A stand-in AudioContext that records every node and automation event; the
// module is the only caller, so the tests read the schedule back from it.
function installFakeAudio() {
  const contexts = [];
  function FakeAudioContext() {
    const ctx = {
      currentTime: 1.5,
      state: 'running',
      resume() {
        return Promise.resolve();
      },
      destination: { kind: 'destination' },
      oscillators: [],
      gains: [],
      createOscillator() {
        const osc = {
          type: 'sine',
          frequency: makeParam(),
          connects: [],
          startedAt: null,
          stoppedAt: null,
          connect(node) {
            this.connects.push(node);
          },
          start(time) {
            this.startedAt = time;
          },
          stop(time) {
            this.stoppedAt = time;
          }
        };
        ctx.oscillators.push(osc);
        return osc;
      },
      createGain() {
        const gain = {
          gain: makeParam(),
          connects: [],
          connect(node) {
            this.connects.push(node);
          }
        };
        ctx.gains.push(gain);
        return gain;
      }
    };
    contexts.push(ctx);
    return ctx;
  }
  globalThis.AudioContext = FakeAudioContext;
  return { contexts };
}

function withRandom(value, fn) {
  const original = Math.random;
  Math.random = () => value;
  try {
    fn();
  } finally {
    Math.random = original;
  }
}

const GOALS_NAMES = [
  'step', 'tick', 'break', 'place', 'pickup', 'craft', 'toolBreak', 'hit',
  'hurt', 'fell', 'eat', 'growl', 'murkDie', 'cowLow', 'pigGrunt', 'uiClick'
];

test('names lists every effect and every name has an entry with the contract keys', () => {
  const sound = freshSound();
  assert.deepStrictEqual(sound.names, GOALS_NAMES);
  assert.strictEqual(new Set(sound.names).size, sound.names.length);
  assert.deepStrictEqual(Object.keys(sound.effects).sort(), [...sound.names].sort());
  for (const name of sound.names) {
    assert.deepStrictEqual(
      Object.keys(sound.effects[name]).sort(),
      ['duration', 'freqFrom', 'freqTo', 'gain', 'wave']
    );
  }
});

test('every effect is short, quiet and in range', () => {
  const sound = freshSound();
  for (const name of sound.names) {
    const fx = sound.effects[name];
    assert.ok(Number.isFinite(fx.duration) && fx.duration >= 0.05 && fx.duration <= 0.6,
      name + ' duration in 0.05..0.6');
    assert.ok(Number.isFinite(fx.gain) && fx.gain >= 0 && fx.gain <= 0.3,
      name + ' gain in 0..0.3');
    assert.ok(['sine', 'square', 'triangle', 'sawtooth'].includes(fx.wave),
      name + ' wave');
    assert.ok(Number.isFinite(fx.freqFrom) && fx.freqFrom > 0, name + ' freqFrom');
    assert.ok(Number.isFinite(fx.freqTo) && fx.freqTo > 0, name + ' freqTo');
  }
});

test('no two effects share a wave and frequency pair', () => {
  const sound = freshSound();
  const seen = new Set();
  for (const name of sound.names) {
    const fx = sound.effects[name];
    const key = fx.wave + ':' + fx.freqFrom + ':' + fx.freqTo;
    assert.ok(!seen.has(key), name + ' repeats ' + key);
    seen.add(key);
  }
});

test('isEnabled starts true and toggle flips and reports the new state', () => {
  const sound = freshSound();
  assert.strictEqual(sound.isEnabled(), true);
  assert.strictEqual(sound.toggle(), false);
  assert.strictEqual(sound.isEnabled(), false);
  assert.strictEqual(sound.toggle(), true);
  assert.strictEqual(sound.isEnabled(), true);
});

test('loading the module does not touch the audio system', () => {
  const fake = installFakeAudio();
  try {
    const sound = freshSound();
    assert.strictEqual(fake.contexts.length, 0);
    assert.strictEqual(typeof sound.init, 'function');
  } finally {
    delete globalThis.AudioContext;
  }
});

test('play before init is a silent no-op that does not throw', () => {
  const fake = installFakeAudio();
  try {
    const sound = freshSound();
    for (const name of sound.names) {
      sound.play(name);
      sound.play(name, { volume: 0.5, rate: 1.5 });
    }
    sound.play('nope');
    assert.strictEqual(fake.contexts.length, 0);
  } finally {
    delete globalThis.AudioContext;
  }
});

test('init creates the AudioContext once and repeated calls are safe', () => {
  const fake = installFakeAudio();
  try {
    const sound = freshSound();
    sound.init();
    sound.init();
    sound.init();
    assert.strictEqual(fake.contexts.length, 1);
    const ctx = fake.contexts[0];
    sound.play('step');
    assert.strictEqual(ctx.oscillators.length, 1);
  } finally {
    delete globalThis.AudioContext;
  }
});

test('init and play are no-ops when Web Audio is unavailable or fails', () => {
  delete globalThis.AudioContext;
  const sound = freshSound();
  assert.ok(globalThis.AudioContext === undefined);
  sound.init();
  sound.play('step');
  sound.toggle();
  sound.play('step');
  assert.strictEqual(sound.isEnabled(), false);

  let attempts = 0;
  globalThis.AudioContext = function BrokenAudioContext() {
    attempts++;
    throw new Error('no context for you');
  };
  try {
    const other = freshSound();
    other.init();
    other.init();
    assert.strictEqual(attempts, 2);
    other.play('step');
    assert.strictEqual(other.isEnabled(), true);
  } finally {
    delete globalThis.AudioContext;
  }
});

test('play after init schedules a blip that starts and ends at silence', () => {
  const fake = installFakeAudio();
  try {
    const sound = freshSound();
    sound.init();
    const ctx = fake.contexts[0];
    const fx = sound.effects.step;
    withRandom(0.5, () => sound.play('step'));

    assert.strictEqual(ctx.oscillators.length, 1);
    assert.strictEqual(ctx.gains.length, 1);
    const osc = ctx.oscillators[0];
    const gain = ctx.gains[0];

    assert.strictEqual(osc.type, fx.wave);
    const t0 = ctx.currentTime;
    assert.deepStrictEqual(osc.frequency.events, [
      { method: 'setValueAtTime', value: fx.freqFrom, time: t0 },
      { method: 'exponentialRampToValueAtTime', value: fx.freqTo, time: t0 + fx.duration }
    ]);

    const events = gain.gain.events;
    assert.ok(events[0].value <= 0.001, 'starts at silence');
    assert.strictEqual(events[0].time, t0);
    assert.strictEqual(events[1].method, 'linearRampToValueAtTime');
    assert.ok(Math.abs(events[1].value - fx.gain) < 1e-9, 'peaks at the effect gain');
    assert.ok(events[2].method === 'exponentialRampToValueAtTime' && events[2].value <= 0.001,
      'ends at silence');
    assert.strictEqual(events[2].time, t0 + fx.duration);

    assert.strictEqual(osc.startedAt, t0);
    assert.strictEqual(osc.stoppedAt, t0 + fx.duration);
    assert.strictEqual(osc.connects[0], gain);
    assert.strictEqual(gain.connects[0], ctx.destination);
  } finally {
    delete globalThis.AudioContext;
  }
});

test('play applies volume and rate, clamped to the contract ranges', () => {
  const fake = installFakeAudio();
  try {
    const sound = freshSound();
    sound.init();
    const ctx = fake.contexts[0];
    const fx = sound.effects.step;
    withRandom(0.5, () => sound.play('step', { volume: 0.5, rate: 2 }));
    const t0 = ctx.currentTime;
    assert.deepStrictEqual(ctx.oscillators[0].frequency.events, [
      { method: 'setValueAtTime', value: fx.freqFrom * 2, time: t0 },
      { method: 'exponentialRampToValueAtTime', value: fx.freqTo * 2, time: t0 + fx.duration / 2 }
    ]);
    assert.ok(Math.abs(ctx.gains[0].gain.events[1].value - fx.gain * 0.5) < 1e-9);
    assert.strictEqual(ctx.oscillators[0].stoppedAt, t0 + fx.duration / 2);

    withRandom(0.5, () => sound.play('tick', { volume: 3, rate: 10 }));
    assert.deepStrictEqual(ctx.oscillators[1].frequency.events[0].value, sound.effects.tick.freqFrom * 2);
    assert.strictEqual(ctx.gains[1].gain.events[1].value, sound.effects.tick.gain);
  } finally {
    delete globalThis.AudioContext;
  }
});

test('repeated plays vary pitch a little so they do not grate', () => {
  const fake = installFakeAudio();
  try {
    const sound = freshSound();
    sound.init();
    const ctx = fake.contexts[0];
    withRandom(0, () => sound.play('step'));
    withRandom(1, () => sound.play('step'));
    const low = ctx.oscillators[0].frequency.events[0].value;
    const high = ctx.oscillators[1].frequency.events[0].value;
    const base = sound.effects.step.freqFrom;
    assert.notStrictEqual(low, high);
    assert.ok(low >= base * 0.96 && low <= base);
    assert.ok(high >= base && high <= base * 1.04);
  } finally {
    delete globalThis.AudioContext;
  }
});

test('play is a no-op when disabled or the name is unknown', () => {
  const fake = installFakeAudio();
  try {
    const sound = freshSound();
    sound.init();
    const ctx = fake.contexts[0];
    assert.strictEqual(sound.toggle(), false);
    sound.play('step');
    assert.strictEqual(ctx.oscillators.length, 0);
    assert.strictEqual(sound.toggle(), true);
    sound.play('nope');
    assert.strictEqual(ctx.oscillators.length, 0);
  } finally {
    delete globalThis.AudioContext;
  }
});

test('volumeForDistance is 1 at zero, 0 at maxDist and beyond, linear between', () => {
  const sound = freshSound();
  assert.strictEqual(sound.volumeForDistance(0, 24), 1);
  assert.strictEqual(sound.volumeForDistance(24, 24), 0);
  assert.strictEqual(sound.volumeForDistance(40, 24), 0);
  assert.strictEqual(sound.volumeForDistance(12, 24), 0.5);
  assert.strictEqual(sound.volumeForDistance(6, 24), 0.75);
  assert.strictEqual(sound.volumeForDistance(-4, 24), 1);
});