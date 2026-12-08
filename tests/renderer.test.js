'use strict';
const test = require('node:test');
const assert = require('node:assert');

require('../src/core.js');
require('../src/blocks.js');
require('../src/renderer.js');
const renderer = globalThis.VX.renderer;

function assertClose(actual, expected, eps) {
  assert.strictEqual(actual.length, expected.length);
  for (let i = 0; i < actual.length; i++) {
    assert.ok(Math.abs(actual[i] - expected[i]) <= eps,
      `component ${i}: ${actual[i]} != ${expected[i]} (+/- ${eps})`);
  }
}

function applyView(m, p) {
  return [
    m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
    m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
    m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]
  ];
}

function project(m, p) {
  const x = m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12];
  const y = m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13];
  const z = m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14];
  const w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
  return [x / w, y / w, z / w];
}

test('renderer namespace exposes create', () => {
  assert.ok(renderer, 'VX.renderer missing');
  assert.strictEqual(typeof renderer.create, 'function');
});

test('create throws when no webgl2 context is available', () => {
  assert.throws(() => renderer.create({ getContext: () => null, width: 0, height: 0 }), (err) => {
    assert.ok(err instanceof Error);
    assert.strictEqual(err.message, 'WebGL2 is not available');
    return true;
  });
});

test('view direction at yaw 0 pitch 0 is north (-Z)', () => {
  assertClose(renderer.viewDirection(0, 0), [0, 0, -1], 1e-12);
});

test('view direction turns left as yaw increases', () => {
  assertClose(renderer.viewDirection(Math.PI / 2, 0), [-1, 0, 0], 1e-12);
  assertClose(renderer.viewDirection(Math.PI, 0), [0, 0, 1], 1e-12);
  assertClose(renderer.viewDirection(3 * Math.PI / 2, 0), [1, 0, 0], 1e-12);
});

test('view direction with pitch looks up and stays unit length', () => {
  assertClose(renderer.viewDirection(0, Math.PI / 4), [0, Math.SQRT1_2, -Math.SQRT1_2], 1e-12);
  for (const yaw of [0, 0.7, -1.9, 2.6]) {
    for (const pitch of [0, 0.5, -1.1, Math.PI / 2 - 0.02, -(Math.PI / 2 - 0.02)]) {
      const d = renderer.viewDirection(yaw, pitch);
      assert.ok(Math.abs(Math.hypot(d[0], d[1], d[2]) - 1) <= 1e-12, 'unit length');
    }
  }
});

test('view matrix maps the eye position to the origin', () => {
  const cam = { x: 12.5, y: 30.2, z: -7.75, yaw: 0.9, pitch: -0.4 };
  assertClose(applyView(renderer.viewMatrix(cam), [cam.x, cam.y, cam.z]), [0, 0, 0], 1e-5);
});

test('view matrix maps the view direction to negative z', () => {
  const cam = { x: 3, y: 20, z: -5, yaw: 0, pitch: 0 };
  const angles = [
    [0, 0], [Math.PI / 2, 0], [Math.PI, 0.3], [-Math.PI / 2, -0.7],
    [0.7, Math.PI / 2 - 0.02], [2.5, -(Math.PI / 2 - 0.02)]
  ];
  for (const angle of angles) {
    cam.yaw = angle[0];
    cam.pitch = angle[1];
    const m = renderer.viewMatrix(cam);
    const d = renderer.viewDirection(cam.yaw, cam.pitch);
    const p = [cam.x + d[0] * 7.3, cam.y + d[1] * 7.3, cam.z + d[2] * 7.3];
    assertClose(applyView(m, p), [0, 0, -7.3], 1e-5);
  }
});

test('view matrix keeps right and up on the view axes at yaw 0 pitch 0', () => {
  const cam = { x: 0, y: 1.62, z: 0, yaw: 0, pitch: 0 };
  const m = renderer.viewMatrix(cam);
  assertClose(applyView(m, [2, 1.62, 0]), [2, 0, 0], 1e-5);
  assertClose(applyView(m, [0, 4.62, 0]), [0, 3, 0], 1e-5);
  assertClose(applyView(m, [0, 1.62, -4]), [0, 0, -4], 1e-5);
});

test('camera basis is orthonormal and matches the view direction', () => {
  for (const yaw of [0, 0.7, -1.9, 2.6]) {
    for (const pitch of [0, 0.5, -1.1, Math.PI / 2 - 0.02]) {
      const b = renderer.cameraBasis(yaw, pitch);
      assertClose(b.forward, renderer.viewDirection(yaw, pitch), 1e-12);
      for (const v of [b.forward, b.right, b.up]) {
        assert.ok(Math.abs(Math.hypot(v[0], v[1], v[2]) - 1) <= 1e-12, 'unit length');
      }
      assert.ok(Math.abs(b.forward[0] * b.right[0] + b.forward[1] * b.right[1] + b.forward[2] * b.right[2]) <= 1e-12);
      assert.ok(Math.abs(b.forward[0] * b.up[0] + b.forward[1] * b.up[1] + b.forward[2] * b.up[2]) <= 1e-12);
      assert.ok(Math.abs(b.right[0] * b.up[0] + b.right[1] * b.up[1] + b.right[2] * b.up[2]) <= 1e-12);
    }
  }
  const flat = renderer.cameraBasis(0.4, 0);
  assertClose(flat.up, [0, 1, 0], 1e-12);
  assertClose(flat.right, [Math.cos(0.4), 0, -Math.sin(0.4)], 1e-12);
});

test('view matrix maps a camera-basis forward point to negative z', () => {
  const cam = { x: 4, y: 25, z: -9, yaw: 1.1, pitch: -0.6 };
  const b = renderer.cameraBasis(cam.yaw, cam.pitch);
  const p = [cam.x + b.forward[0] * 6, cam.y + b.forward[1] * 6, cam.z + b.forward[2] * 6];
  assertClose(applyView(renderer.viewMatrix(cam), p), [0, 0, -6], 1e-5);
  const u = [cam.x + b.up[0] * 3, cam.y + b.up[1] * 3, cam.z + b.up[2] * 3];
  assertClose(applyView(renderer.viewMatrix(cam), u), [0, 3, 0], 1e-5);
  const r = [cam.x + b.right[0] * 2, cam.y + b.right[1] * 2, cam.z + b.right[2] * 2];
  assertClose(applyView(renderer.viewMatrix(cam), r), [2, 0, 0], 1e-5);
});

test('perspective maps the near and far planes to NDC bounds', () => {
  const fovY = (70 * Math.PI) / 180;
  const m = renderer.perspective(fovY, 2, 0.1, 200);
  assert.strictEqual(m[11], -1);
  assert.strictEqual(m[15], 0);
  assert.ok(Math.abs(m[5] - 1 / Math.tan(fovY / 2)) <= 1e-6);
  assert.ok(Math.abs(m[0] - m[5] / 2) <= 1e-6);
  assertClose(project(m, [0, 0, -0.1]), [0, 0, -1], 1e-5);
  assertClose(project(m, [0, 0, -200]), [0, 0, 1], 1e-5);
});

test('daylight floor is at least 0.30 at night and 1.0 at noon', () => {
  assert.ok(renderer.daylight(0) >= 0.30, 'night floor must be at least 0.30');
  assert.ok(Math.abs(renderer.daylight(0) - renderer.daylight(0.05)) <= 1e-12, 'floor is flat around midnight');
  assert.ok(Math.abs(renderer.daylight(0.5) - 1) <= 1e-12);
  for (let i = 0; i < 1000; i++) {
    const d = renderer.daylight(i / 1000);
    assert.ok(d >= 0.30 - 1e-12 && d <= 1 + 1e-12, `daylight ${d} out of range`);
  }
});

test('sky colour matches the day and night anchors and stays in range', () => {
  assertClose(renderer.skyColor(0.5), [0.53, 0.81, 0.92], 1e-9);
  assertClose(renderer.skyColor(0), [0.03, 0.04, 0.08], 1e-9);
  for (let i = 0; i < 1000; i++) {
    const c = renderer.skyColor(i / 1000);
    for (const v of c) assert.ok(v >= 0 && v <= 1, `channel ${v} out of range`);
  }
});

test('sky zenith is above the horizon colour and darker than the day horizon', () => {
  for (let i = 0; i < 1000; i++) {
    const z = renderer.skyZenith(i / 1000);
    for (const v of z) assert.ok(v >= 0 && v <= 1, `channel ${v} out of range`);
  }
  const noonZ = renderer.skyZenith(0.5);
  assert.ok(noonZ[2] > noonZ[0], 'day zenith should be bluer than red');
  const noonH = renderer.skyColor(0.5);
  assert.ok(noonZ[0] + noonZ[1] + noonZ[2] < noonH[0] + noonH[1] + noonH[2], 'zenith darker than horizon at noon');
  const nightZ = renderer.skyZenith(0);
  const nightH = renderer.skyColor(0);
  assert.ok(nightZ[0] + nightZ[1] + nightZ[2] < nightH[0] + nightH[1] + nightH[2], 'zenith darker than horizon at night');
});

test('sky colour is warm near sunrise and sunset', () => {
  const dawn = renderer.skyColor(0.25);
  const dusk = renderer.skyColor(0.75);
  const noon = renderer.skyColor(0.5);
  assert.ok(dawn[0] > dawn[2], 'sunrise sky should be redder than blue');
  assert.ok(dusk[0] > dusk[2], 'sunset sky should be redder than blue');
  assert.ok(noon[2] > noon[0], 'day sky should be bluer than red');
});

test('light tint is neutral at noon, cool at night and warm at dawn and dusk', () => {
  assertClose(renderer.lightTint(0.5), [1, 1, 1], 1e-12);
  const night = renderer.lightTint(0);
  assert.ok(night[2] > night[1] && night[1] > night[0], 'night tint should lean blue');
  const dawn = renderer.lightTint(0.25);
  const dusk = renderer.lightTint(0.75);
  assert.ok(dawn[0] > dawn[2], 'dawn tint should lean red');
  assert.ok(dusk[0] > dusk[2], 'dusk tint should lean red');
  for (let i = 0; i < 1000; i++) {
    const t = renderer.lightTint(i / 1000);
    for (const v of t) assert.ok(v >= 0 && v <= 1, `channel ${v} out of range`);
  }
});

test('nightness is 0 at noon and 1 at midnight', () => {
  assert.ok(Math.abs(renderer.nightness(0.5)) <= 1e-12);
  assert.ok(Math.abs(renderer.nightness(0) - 1) <= 1e-12);
  for (let i = 0; i < 1000; i++) {
    const n = renderer.nightness(i / 1000);
    assert.ok(n >= 0 - 1e-12 && n <= 1 + 1e-12, `nightness ${n} out of range`);
  }
});

test('face light keeps the directional range and blends sun into moon at night', () => {
  assert.strictEqual(renderer.faceLight(1, 0, 0), 1);
  assert.strictEqual(renderer.faceLight(0, 0, 0), 0.6);
  assert.strictEqual(renderer.faceLight(-1, 0, 0), 0.6);
  assert.strictEqual(renderer.faceLight(0, 1, 0), 1);
  assert.strictEqual(renderer.faceLight(1, 1, 1), 1);
  assert.strictEqual(renderer.faceLight(-1, 0, 1), 1);
  assert.strictEqual(renderer.faceLight(1, 0, 1), 0.6);
  assert.ok(Math.abs(renderer.faceLight(0.5, 0, 0.5) - 0.7) <= 1e-12);
  for (let i = 0; i <= 100; i++) {
    const night = i / 100;
    for (let rawDot = -1; rawDot <= 1.0001; rawDot += 0.1) {
      const v = renderer.faceLight(rawDot, 0, night);
      assert.ok(v >= 0.6 - 1e-12 && v <= 1 + 1e-12, `face light ${v} out of range`);
    }
  }
});

test('night ground is moonlit: about 45 percent of day brightness, cool', () => {
  const tint = renderer.lightTint(0);
  const sunAtMidnight = renderer.sunDirection(0);
  const nightLight = renderer.daylight(0) *
    renderer.faceLight(sunAtMidnight[1], 0, renderer.nightness(0));
  const sunAtNoon = renderer.sunDirection(0.5);
  const dayLight = renderer.daylight(0.5) *
    renderer.faceLight(sunAtNoon[1], 0, renderer.nightness(0.5));
  for (let c = 0; c < 3; c++) {
    const ratio = nightLight * tint[c] / dayLight;
    assert.ok(ratio >= 0.40 && ratio <= 0.50,
      `channel ${c} night ratio ${ratio} is not about 45 percent`);
  }
  assert.ok(tint[2] > tint[1] && tint[1] > tint[0], 'night light stays cool');
});

test('sun direction is high at noon, below the horizon at midnight, unit length', () => {
  assert.ok(renderer.sunDirection(0.5)[1] > 0.9);
  assert.ok(renderer.sunDirection(0)[1] < -0.9);
  assert.ok(Math.abs(renderer.sunDirection(0.25)[1]) <= 1e-12);
  assert.ok(Math.abs(renderer.sunDirection(0.75)[1]) <= 1e-12);
  for (let i = 0; i < 100; i++) {
    const s = renderer.sunDirection(i / 100);
    assert.ok(Math.abs(Math.hypot(s[0], s[1], s[2]) - 1) <= 1e-12, 'unit length');
  }
});

test('held swing raises and lowers the item over 0..1', () => {
  assert.ok(Math.abs(renderer.swingAngle(0)) <= 1e-12);
  assert.ok(Math.abs(renderer.swingAngle(1)) <= 1e-12);
  assert.ok(renderer.swingAngle(0.5) > 0.9);
  for (let i = 0; i <= 100; i++) {
    const s = i / 100;
    const a = renderer.swingAngle(s);
    assert.ok(a >= 0 && a <= 1.0 + 1e-12, `swing angle ${a} out of range`);
    assert.ok(Math.abs(renderer.swingAngle(s) - renderer.swingAngle(1 - s)) <= 1e-12, 'swing is symmetric');
  }
});

test('held offset sits at the lower right in front of the camera', () => {
  const o = renderer.heldOffset(16 / 9);
  assert.ok(o[0] > 0, 'grip should be to the right');
  assert.ok(o[1] < 0, 'grip should be below the view centre');
  assert.ok(Math.abs(o[2] + 0.9) <= 1e-12, 'grip distance from the camera');
  const wide = renderer.heldOffset(3);
  assert.ok(wide[0] > o[0], 'grip moves right as the aspect grows');
  assert.strictEqual(wide[1], o[1]);
  assert.strictEqual(wide[2], o[2]);
});

test('damage scale clamps progress to 0..1', () => {
  assert.strictEqual(renderer.damageScale(-1), 0);
  assert.strictEqual(renderer.damageScale(0), 0);
  assert.strictEqual(renderer.damageScale(0.5), 0.5);
  assert.strictEqual(renderer.damageScale(1), 1);
  assert.strictEqual(renderer.damageScale(2), 1);
});

test('outline encloses the aimed block scaled 1.002 about its centre', () => {
  const positions = renderer.outlinePositions();
  const center = renderer.outlineCenter(3, 4, -5);
  const extent = new Array(6);
  for (let a = 0; a < 3; a++) {
    extent[2 * a] = Infinity;
    extent[2 * a + 1] = -Infinity;
  }
  for (let i = 0; i < positions.length; i += 3) {
    for (let a = 0; a < 3; a++) {
      const v = positions[i + a] + center[a];
      if (v < extent[2 * a]) extent[2 * a] = v;
      if (v > extent[2 * a + 1]) extent[2 * a + 1] = v;
    }
  }
  assertClose(extent, [
    3 - 0.001, 3 + 1.001,
    4 - 0.001, 4 + 1.001,
    -5 - 0.001, -5 + 1.001
  ], 1e-6);
});

test('day, sky and sun curves are continuous across the whole cycle', () => {
  const step = 0.001;
  let prevDay = renderer.daylight(0);
  let prevSky = renderer.skyColor(0);
  let prevSun = renderer.sunDirection(0);
  let prevZenith = renderer.skyZenith(0);
  let prevTint = renderer.lightTint(0);
  let prevNight = renderer.nightness(0);
  let prevTop = renderer.daylight(0) *
    renderer.faceLight(renderer.sunDirection(0)[1], 0, renderer.nightness(0));
  for (let i = 1; i <= 1000; i++) {
    const t = (i * step) % 1;
    const day = renderer.daylight(t);
    assert.ok(Math.abs(day - prevDay) <= 0.05, `daylight jump at t=${t}`);
    prevDay = day;
    const sky = renderer.skyColor(t);
    for (let c = 0; c < 3; c++) {
      assert.ok(Math.abs(sky[c] - prevSky[c]) <= 0.05, `sky jump at t=${t}`);
    }
    prevSky = sky;
    const sun = renderer.sunDirection(t);
    for (let c = 0; c < 3; c++) {
      assert.ok(Math.abs(sun[c] - prevSun[c]) <= 0.02, `sun jump at t=${t}`);
    }
    prevSun = sun;
    const zenith = renderer.skyZenith(t);
    for (let c = 0; c < 3; c++) {
      assert.ok(Math.abs(zenith[c] - prevZenith[c]) <= 0.05, `zenith jump at t=${t}`);
    }
    prevZenith = zenith;
    const tint = renderer.lightTint(t);
    for (let c = 0; c < 3; c++) {
      assert.ok(Math.abs(tint[c] - prevTint[c]) <= 0.05, `tint jump at t=${t}`);
    }
    prevTint = tint;
    const night = renderer.nightness(t);
    assert.ok(Math.abs(night - prevNight) <= 0.05, `nightness jump at t=${t}`);
    prevNight = night;
    const top = renderer.daylight(t) *
      renderer.faceLight(renderer.sunDirection(t)[1], 0, night);
    assert.ok(Math.abs(top - prevTop) <= 0.05, `top-face light jump at t=${t}`);
    prevTop = top;
  }
});

function makeGLStandIn() {
  const names = [
    'DEPTH_TEST', 'CULL_FACE', 'BACK', 'CCW', 'BLEND', 'SRC_ALPHA',
    'ONE_MINUS_SRC_ALPHA', 'VERTEX_SHADER', 'FRAGMENT_SHADER', 'COMPILE_STATUS',
    'LINK_STATUS', 'ARRAY_BUFFER', 'ELEMENT_ARRAY_BUFFER', 'STATIC_DRAW', 'FLOAT',
    'UNSIGNED_BYTE', 'UNSIGNED_INT', 'TRIANGLES', 'LINES', 'COLOR_BUFFER_BIT',
    'DEPTH_BUFFER_BIT'
  ];
  const gl = {
    draws: [],
    bufferBytes: new Map(),
    bufferContents: new Map(),
    vaoElement: new Map(),
    currentVAO: null,
    boundArray: null,
    boundElement: null,
    state: { depthTest: false, blend: false, depthMask: true },
    uniforms: {}
  };
  let bit = 0;
  for (const name of names) gl[name] = 1 << bit++;
  let nextId = 1;
  gl.createShader = () => ({ id: nextId++ });
  gl.createProgram = () => ({ id: nextId++ });
  gl.createVertexArray = () => ({ id: nextId++ });
  gl.createBuffer = () => ({ id: nextId++ });
  gl.shaderSource = () => {};
  gl.compileShader = () => {};
  gl.getShaderParameter = () => true;
  gl.getShaderInfoLog = () => '';
  gl.attachShader = () => {};
  gl.linkProgram = () => {};
  gl.getProgramParameter = () => true;
  gl.getProgramInfoLog = () => '';
  gl.deleteShader = () => {};
  gl.deleteProgram = () => {};
  gl.deleteVertexArray = () => {};
  gl.deleteBuffer = () => {};
  gl.getUniformLocation = (program, name) => ({ program, name });
  gl.getAttribLocation = (program, name) => name;
  gl.bindVertexArray = (vao) => {
    gl.currentVAO = vao;
  };
  gl.bindBuffer = (target, buffer) => {
    if (target === gl.ELEMENT_ARRAY_BUFFER) {
      gl.boundElement = buffer;
      if (gl.currentVAO !== null) gl.vaoElement.set(gl.currentVAO, buffer);
    } else {
      gl.boundArray = buffer;
    }
  };
  gl.bufferData = (target, data) => {
    const buffer = target === gl.ELEMENT_ARRAY_BUFFER ? gl.boundElement : gl.boundArray;
    gl.bufferBytes.set(buffer, data.byteLength);
    if (target === gl.ELEMENT_ARRAY_BUFFER) {
      gl.bufferContents.set(buffer, Uint32Array.from(data));
    }
  };
  gl.enableVertexAttribArray = () => {};
  gl.vertexAttribPointer = () => {};
  gl.viewport = () => {};
  gl.clearColor = () => {};
  gl.clear = () => {};
  gl.enable = (what) => {
    if (what === gl.DEPTH_TEST) gl.state.depthTest = true;
    if (what === gl.BLEND) gl.state.blend = true;
  };
  gl.disable = (what) => {
    if (what === gl.DEPTH_TEST) gl.state.depthTest = false;
    if (what === gl.BLEND) gl.state.blend = false;
  };
  gl.cullFace = () => {};
  gl.frontFace = () => {};
  gl.useProgram = () => {};
  gl.uniformMatrix4fv = () => {};
  gl.uniform3f = () => {};
  gl.uniform1f = (location, value) => {
    if (location && location.name) gl.uniforms[location.name] = value;
  };
  gl.depthMask = (flag) => {
    gl.state.depthMask = flag;
  };
  gl.blendFunc = () => {};
  gl.drawArrays = () => {};
  gl.drawElements = (mode, count, type, offset) => {
    const buffer = gl.vaoElement.get(gl.currentVAO);
    gl.draws.push({
      count,
      bytes: buffer === undefined ? 0 : gl.bufferBytes.get(buffer) || 0,
      contents: buffer === undefined ? null : gl.bufferContents.get(buffer) || null,
      depthTest: gl.state.depthTest,
      blend: gl.state.blend,
      depthMask: gl.state.depthMask,
      scale: gl.uniforms.uScale,
      alpha: gl.uniforms.uAlpha
    });
  };
  return gl;
}

test('every drawElements finds its own mesh element buffer in both views', () => {
  const gl = makeGLStandIn();
  const instance = renderer.create({ getContext: () => gl, width: 800, height: 600 });

  function mesh(indices, verts) {
    return {
      positions: new Float32Array(verts * 3),
      normals: new Float32Array(verts * 3),
      colors: new Uint8Array(verts * 3),
      indices: Uint32Array.from(indices)
    };
  }

  const opaque = mesh([0, 1, 2, 0, 2, 3], 4);
  const water = mesh([4, 5, 6, 4, 6, 7], 8);
  const chunk = { cx: 0, cz: 0, mesh: { opaque, water } };
  const figure = mesh([1, 0, 2, 1, 2, 0], 3);
  const held = mesh([8, 9, 10, 8, 10, 9, 11, 10, 9, 11, 9, 8], 12);

  const frames = [
    { view: 'first', progress: 0.5, heldItem: true },
    { view: 'third', progress: 0.5, heldItem: false },
    { view: 'first', progress: 1, heldItem: true },
    { view: 'third', progress: 0, heldItem: false }
  ];

  for (const f of frames) {
    gl.draws.length = 0;
    instance.drawFrame({
      time: 0.3,
      camera: { x: 8.5, y: 30.6, z: 8.5, yaw: 0.4, pitch: -0.2 },
      chunks: [chunk],
      figures: [{ mesh: figure, x: 9.5, y: 30, z: 6.5, yaw: 1.2 }],
      outline: { x: 8, y: 29, z: 5, progress: f.progress },
      view: f.view,
      held: f.heldItem ? { mesh: held, swing: 0.4 } : null
    });

    const expect = [
      { count: 6, mesh: opaque },
      { count: 6, mesh: water },
      { count: 6, mesh: figure }
    ];
    if (f.progress > 0) expect.push({ count: 36, overlay: true });
    if (f.heldItem) expect.push({ count: 12, mesh: held });

    assert.strictEqual(gl.draws.length, expect.length, 'draw count for view ' + f.view);
    for (let i = 0; i < expect.length; i++) {
      const draw = gl.draws[i];
      const want = expect[i];
      assert.ok(draw.bytes >= want.count * 4,
        `element buffer too small for draw ${i}: ${draw.bytes} bytes for ${want.count} indices`);
      if (want.overlay) {
        assert.ok(draw.contents && draw.contents.length === 36, 'overlay cube indices');
      } else {
        assert.ok(draw.contents, 'element buffer has contents');
        assert.deepStrictEqual(Array.from(draw.contents), Array.from(want.mesh.indices),
          `draw ${i} of view ${f.view} uses the wrong element buffer`);
      }
    }
  }
});

test('harvest damage overlay darkens the whole aimed block and respects depth', () => {
  const gl = makeGLStandIn();
  const instance = renderer.create({ getContext: () => gl, width: 800, height: 600 });

  function mesh(indices, verts) {
    return {
      positions: new Float32Array(verts * 3),
      normals: new Float32Array(verts * 3),
      colors: new Uint8Array(verts * 3),
      indices: Uint32Array.from(indices)
    };
  }

  const chunk = { cx: 0, cz: 0, mesh: { opaque: mesh([0, 1, 2, 0, 2, 3], 4), water: mesh([4, 5, 6, 4, 6, 7], 8) } };
  const held = mesh([8, 9, 10, 8, 10, 9, 11, 10, 9, 11, 9, 8], 12);

  const alphas = [];
  for (const progress of [0.1, 0.5, 1]) {
    gl.draws.length = 0;
    instance.drawFrame({
      time: 0.3,
      camera: { x: 8.5, y: 30.6, z: 8.5, yaw: 0.4, pitch: -0.2 },
      chunks: [chunk],
      outline: { x: 8, y: 29, z: 5, progress }
    });
    const overlay = gl.draws.find((d) => d.count === 36);
    assert.ok(overlay, 'overlay drawn for progress ' + progress);
    assert.ok(overlay.depthTest, 'overlay respects depth: depth test on');
    assert.ok(overlay.blend, 'overlay is translucent: blending on');
    assert.strictEqual(overlay.depthMask, false, 'overlay never writes depth');
    assert.ok(Math.abs(overlay.scale - 1.002) <= 1e-12, 'overlay covers the full block');
    alphas.push(overlay.alpha);
  }
  assert.ok(alphas[0] < 0.15, 'barely visible at 0.1');
  assert.ok(alphas[1] > 0.25, 'clearly visible at 0.5');
  assert.ok(alphas[0] < alphas[1] && alphas[1] < alphas[2], 'strength grows with progress');
  assert.ok(alphas[2] >= 0.5 && alphas[2] <= 0.85, 'strong at 1 but the block colour shows');

  gl.draws.length = 0;
  instance.drawFrame({
    time: 0.3,
    camera: { x: 8.5, y: 30.6, z: 8.5, yaw: 0.4, pitch: -0.2 },
    chunks: [chunk],
    outline: { x: 8, y: 29, z: 5, progress: 0.5 },
    held: { mesh: held, swing: 0.4 }
  });
  const heldDraw = gl.draws.find((d) => d.count === 12);
  assert.ok(heldDraw, 'held item still drawn');
  assert.strictEqual(heldDraw.blend, false, 'blending restored for the held item');
  assert.strictEqual(heldDraw.depthMask, true, 'depth mask restored for the held item');

  gl.draws.length = 0;
  instance.drawFrame({
    time: 0.3,
    camera: { x: 8.5, y: 30.6, z: 8.5, yaw: 0.4, pitch: -0.2 },
    chunks: [chunk],
    outline: { x: 8, y: 29, z: 5 }
  });
  assert.strictEqual(gl.draws.find((d) => d.count === 36), undefined, 'nothing extra without progress');
});