(function () {
  'use strict';
  const VX = globalThis.VX || (globalThis.VX = {});
  const core = VX.core;

  const TAU = Math.PI * 2;
  const FOV_Y = (70 * Math.PI) / 180;
  const NEAR = 0.1;
  const FAR = 200;
  const FOG_NEAR = 48;
  const FOG_FAR = core.VIEW_DISTANCE * core.CHUNK_SIZE;
  const WATER_ALPHA = 0.7;
  const OUTLINE_SCALE = 1.002;
  const OUTLINE_COLOR = [0.04, 0.04, 0.04];
  const DAMAGE_COLOR = [0.02, 0.02, 0.03];
  const DAMAGE_ALPHA = 0.75;

  const DAY_SKY = [0.53, 0.81, 0.92];
  const NIGHT_SKY = [0.03, 0.04, 0.08];
  const DAWN_SKY = [0.93, 0.55, 0.34];
  const DAY_ZENITH = [0.16, 0.42, 0.82];
  const NIGHT_ZENITH = [0.01, 0.015, 0.04];
  const DUSK_ZENITH = [0.42, 0.26, 0.48];
  const NIGHT_DAYLIGHT = 0.49;
  const SUN_TILT_Z = 0.45;

  const SWING_ANGLE = 1.0;
  const HELD_NDC_X = 0.62;
  const HELD_NDC_Y = -0.58;
  const HELD_DEPTH = 0.9;
  const HELD_BASE_YAW = -0.55;
  const HELD_BASE_PITCH = 0.35;

  const TERRAIN_VERT = `#version 300 es
in vec3 aPosition;
in vec3 aNormal;
in vec3 aColor;
uniform mat4 uProj;
uniform mat4 uView;
uniform vec3 uChunkOffset;
out vec3 vWorld;
out vec3 vNormal;
out vec3 vColor;
void main() {
  vec3 world = aPosition + uChunkOffset;
  vWorld = world;
  vNormal = aNormal;
  vColor = aColor;
  gl_Position = uProj * uView * vec4(world, 1.0);
}
`;

  const TERRAIN_FRAG = `#version 300 es
precision highp float;
in vec3 vWorld;
in vec3 vNormal;
in vec3 vColor;
uniform vec3 uCamPos;
uniform vec3 uSunDir;
uniform float uDaylight;
uniform float uNight;
uniform vec3 uTint;
uniform vec3 uFogColor;
uniform float uFogNear;
uniform float uFogFar;
uniform float uOpacity;
out vec4 fragColor;
void main() {
  vec3 n = normalize(vNormal);
  float rawDot = dot(n, uSunDir);
  float sunLight = 0.6 + 0.4 * max(rawDot, 0.0);
  float moonLight = 0.6 + 0.4 * max(-rawDot, 0.0);
  float dirLight = mix(sunLight, moonLight, uNight);
  float vertical = 1.0 - abs(n.y);
  float faceLight = mix(dirLight, 1.0, vertical);
  vec3 rgb = vColor * (uDaylight * faceLight) * uTint;
  float fog = clamp((distance(vWorld, uCamPos) - uFogNear) / (uFogFar - uFogNear), 0.0, 1.0);
  fragColor = vec4(mix(rgb, uFogColor, fog), uOpacity);
}
`;

  const SKY_VERT = `#version 300 es
in vec2 aPos;
uniform vec3 uFwd;
uniform vec3 uRight;
uniform vec3 uUp;
uniform float uScaleX;
uniform float uScaleY;
out vec3 vRay;
void main() {
  vRay = uFwd + uRight * (aPos.x * uScaleX) + uUp * (aPos.y * uScaleY);
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

  const SKY_FRAG = `#version 300 es
precision highp float;
in vec3 vRay;
uniform vec3 uHorizon;
uniform vec3 uZenith;
uniform vec3 uSunDir;
uniform vec3 uMoonDir;
uniform float uNight;
out vec4 fragColor;

float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}

float starField(vec3 d) {
  vec3 p = d * 36.0;
  vec3 id = floor(p);
  vec3 f = fract(p);
  vec3 center = vec3(0.5);
  float h = hash13(id);
  if (h < 0.99) return 0.0;
  float r = length(f - center);
  float disk = 1.0 - smoothstep(0.03, 0.22, r);
  return disk * (0.55 + 0.45 * (h - 0.99) / 0.01);
}

void main() {
  vec3 d = normalize(vRay);
  float g = smoothstep(0.0, 0.55, d.y);
  vec3 sky = mix(uHorizon, uZenith, g);

  float sunDot = clamp(dot(d, uSunDir), 0.0, 1.0);
  float sunVis = smoothstep(-0.10, 0.0, uSunDir.y);
  sky += vec3(1.0, 0.93, 0.80) * smoothstep(0.9990, 0.9996, sunDot) * sunVis;
  sky += vec3(1.0, 0.88, 0.70) * pow(sunDot, 400.0) * 0.30 * sunVis;

  float moonDot = clamp(dot(d, uMoonDir), 0.0, 1.0);
  float moonVis = smoothstep(-0.10, 0.0, -uSunDir.y);
  sky += vec3(0.72, 0.76, 0.86) * smoothstep(0.9994, 0.9997, moonDot) * moonVis;

  float starMask = uNight * smoothstep(-0.02, 0.15, d.y);
  sky += vec3(0.85, 0.90, 1.0) * starField(d) * starMask * 0.9;

  fragColor = vec4(sky, 1.0);
}
`;

  const LINE_VERT = `#version 300 es
in vec3 aPosition;
uniform mat4 uProj;
uniform mat4 uView;
uniform vec3 uOffset;
uniform float uScale;
void main() {
  gl_Position = uProj * uView * vec4(aPosition * uScale + uOffset, 1.0);
}
`;

  const LINE_FRAG = `#version 300 es
precision highp float;
uniform vec3 uColor;
uniform float uAlpha;
out vec4 fragColor;
void main() {
  fragColor = vec4(uColor, uAlpha);
}
`;

  function smoothstep(edge0, edge1, x) {
    const t = core.clamp((x - edge0) / (edge1 - edge0), 0, 1);
    return t * t * (3 - 2 * t);
  }

  function sunElevation(time) {
    return Math.sin(TAU * (time - 0.25));
  }

  function viewDirection(yaw, pitch) {
    const cp = Math.cos(pitch);
    return [-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp];
  }

  function cameraBasis(yaw, pitch) {
    const cp = Math.cos(pitch);
    const sp = Math.sin(pitch);
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);
    return {
      forward: [-sy * cp, sp, -cy * cp],
      right: [cy, 0, -sy],
      up: [sy * sp, cp, cy * sp]
    };
  }

  function sunDirection(time) {
    const a = TAU * (time - 0.25);
    const x = Math.cos(a);
    const y = Math.sin(a);
    const inv = 1 / Math.hypot(x, y, SUN_TILT_Z);
    return [x * inv, y * inv, SUN_TILT_Z * inv];
  }

  function daylight(time) {
    return NIGHT_DAYLIGHT + (1 - NIGHT_DAYLIGHT) * smoothstep(-0.15, 0.35, sunElevation(time));
  }

  function nightness(time) {
    return 1 - smoothstep(-0.12, 0.3, sunElevation(time));
  }

  function skyColor(time) {
    const elev = sunElevation(time);
    const k = smoothstep(-0.12, 0.3, elev);
    const horizon = Math.max(0, 1 - Math.abs(elev) / 0.3);
    const tint = horizon * horizon * 0.4;
    const rgb = [
      NIGHT_SKY[0] + (DAY_SKY[0] - NIGHT_SKY[0]) * k,
      NIGHT_SKY[1] + (DAY_SKY[1] - NIGHT_SKY[1]) * k,
      NIGHT_SKY[2] + (DAY_SKY[2] - NIGHT_SKY[2]) * k
    ];
    return [
      rgb[0] + (DAWN_SKY[0] - rgb[0]) * tint,
      rgb[1] + (DAWN_SKY[1] - rgb[1]) * tint,
      rgb[2] + (DAWN_SKY[2] - rgb[2]) * tint
    ];
  }

  function skyZenith(time) {
    const elev = sunElevation(time);
    const k = smoothstep(-0.12, 0.3, elev);
    const w = Math.max(0, 1 - Math.abs(elev) / 0.3);
    const t = w * w * 0.35;
    const base = [
      NIGHT_ZENITH[0] + (DAY_ZENITH[0] - NIGHT_ZENITH[0]) * k,
      NIGHT_ZENITH[1] + (DAY_ZENITH[1] - NIGHT_ZENITH[1]) * k,
      NIGHT_ZENITH[2] + (DAY_ZENITH[2] - NIGHT_ZENITH[2]) * k
    ];
    return [
      base[0] + (DUSK_ZENITH[0] - base[0]) * t,
      base[1] + (DUSK_ZENITH[1] - base[1]) * t,
      base[2] + (DUSK_ZENITH[2] - base[2]) * t
    ];
  }

  function lightTint(time) {
    const elev = sunElevation(time);
    const night = nightness(time);
    const w = Math.max(0, 1 - Math.abs(elev) / 0.22);
    const warm = w * w;
    return [
      core.clamp(1 - 0.15 * night + 0.20 * warm, 0, 1),
      core.clamp(1 - 0.08 * night - 0.04 * warm, 0, 1),
      core.clamp(1 - 0.18 * warm, 0, 1)
    ];
  }

  function faceLight(rawDot, vertical, night) {
    const sunLight = 0.6 + 0.4 * Math.max(rawDot, 0);
    const moonLight = 0.6 + 0.4 * Math.max(-rawDot, 0);
    const dirLight = sunLight + (moonLight - sunLight) * night;
    return dirLight + (1 - dirLight) * vertical;
  }

  function swingAngle(swing) {
    return Math.sin(core.clamp(swing, 0, 1) * Math.PI) * SWING_ANGLE;
  }

  function heldOffset(aspect) {
    const tanHalf = Math.tan(FOV_Y / 2);
    return [
      HELD_NDC_X * tanHalf * aspect * HELD_DEPTH,
      HELD_NDC_Y * tanHalf * HELD_DEPTH,
      -HELD_DEPTH
    ];
  }

  function damageScale(progress) {
    return core.clamp(progress, 0, 1);
  }

  function perspective(fovY, aspect, near, far) {
    const f = 1 / Math.tan(fovY / 2);
    const m = new Float32Array(16);
    m[0] = f / aspect;
    m[5] = f;
    m[10] = (far + near) / (near - far);
    m[11] = -1;
    m[14] = (2 * far * near) / (near - far);
    return m;
  }

  function viewMatrix(cam) {
    const cy = Math.cos(cam.yaw);
    const sy = Math.sin(cam.yaw);
    const cp = Math.cos(cam.pitch);
    const sp = Math.sin(cam.pitch);
    const fx = -sy * cp;
    const fy = sp;
    const fz = -cy * cp;
    const rx = cy;
    const ry = 0;
    const rz = -sy;
    const ux = sy * sp;
    const uy = cp;
    const uz = cy * sp;
    const m = new Float32Array(16);
    m[0] = rx;
    m[1] = ux;
    m[2] = -fx;
    m[3] = 0;
    m[4] = ry;
    m[5] = uy;
    m[6] = -fy;
    m[7] = 0;
    m[8] = rz;
    m[9] = uz;
    m[10] = -fz;
    m[11] = 0;
    m[12] = -(rx * cam.x + ry * cam.y + rz * cam.z);
    m[13] = -(ux * cam.x + uy * cam.y + uz * cam.z);
    m[14] = fx * cam.x + fy * cam.y + fz * cam.z;
    m[15] = 1;
    return m;
  }

  function outlineCenter(x, y, z) {
    return [x + 0.5, y + 0.5, z + 0.5];
  }

  function outlinePositions() {
    const h = 0.5 * OUTLINE_SCALE;
    const corners = [
      [-h, -h, -h], [h, -h, -h], [h, h, -h], [-h, h, -h],
      [-h, -h, h], [h, -h, h], [h, h, h], [-h, h, h]
    ];
    const edges = [
      [0, 1], [1, 5], [5, 4], [4, 0],
      [3, 2], [2, 6], [6, 7], [7, 3],
      [0, 3], [1, 2], [5, 6], [4, 7]
    ];
    const data = new Float32Array(edges.length * 6);
    let i = 0;
    for (const edge of edges) {
      const a = corners[edge[0]];
      const b = corners[edge[1]];
      for (let k = 0; k < 3; k++) {
        data[i++] = a[k];
        data[i++] = b[k];
      }
    }
    return data;
  }

  function overlayCube() {
    const corners = [
      [-0.5, -0.5, -0.5], [0.5, -0.5, -0.5], [0.5, 0.5, -0.5], [-0.5, 0.5, -0.5],
      [-0.5, -0.5, 0.5], [0.5, -0.5, 0.5], [0.5, 0.5, 0.5], [-0.5, 0.5, 0.5]
    ];
    const faces = [
      3, 7, 6, 3, 6, 2,
      0, 1, 5, 0, 5, 4,
      1, 2, 6, 1, 6, 5,
      0, 4, 7, 0, 7, 3,
      4, 5, 6, 4, 6, 7,
      1, 0, 3, 1, 3, 2
    ];
    const positions = new Float32Array(24);
    const indices = new Uint32Array(36);
    for (let c = 0; c < 8; c++) {
      positions[c * 3] = corners[c][0];
      positions[c * 3 + 1] = corners[c][1];
      positions[c * 3 + 2] = corners[c][2];
    }
    for (let i = 0; i < 36; i++) indices[i] = faces[i];
    return { positions, indices };
  }

  function compileShader(gl, type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader);
      gl.deleteShader(shader);
      throw new Error('shader compile failed: ' + log);
    }
    return shader;
  }

  function createProgram(gl, vertSource, fragSource) {
    const vert = compileShader(gl, gl.VERTEX_SHADER, vertSource);
    const frag = compileShader(gl, gl.FRAGMENT_SHADER, fragSource);
    const program = gl.createProgram();
    gl.attachShader(program, vert);
    gl.attachShader(program, frag);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(program);
      gl.deleteProgram(program);
      throw new Error('program link failed: ' + log);
    }
    gl.deleteShader(vert);
    gl.deleteShader(frag);
    return program;
  }

  function uniformMap(gl, program, names) {
    const out = {};
    for (const name of names) out[name] = gl.getUniformLocation(program, name);
    return out;
  }

  function attributeMap(gl, program, names) {
    const out = {};
    for (const name of names) out[name] = gl.getAttribLocation(program, name);
    return out;
  }

  const MESH_MIN_VERTS = 256;
  const MESH_MIN_INDICES = 1536;

  function createMeshBufferSet(gl, attribs) {
    const vao = gl.createVertexArray();
    const position = gl.createBuffer();
    const normal = gl.createBuffer();
    const color = gl.createBuffer();
    const indices = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, position);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(MESH_MIN_VERTS * 3), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(attribs.aPosition);
    gl.vertexAttribPointer(attribs.aPosition, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, normal);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(MESH_MIN_VERTS * 3), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(attribs.aNormal);
    gl.vertexAttribPointer(attribs.aNormal, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, color);
    gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array(MESH_MIN_VERTS * 3), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(attribs.aColor);
    gl.vertexAttribPointer(attribs.aColor, 3, gl.UNSIGNED_BYTE, true, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(MESH_MIN_INDICES), gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    return {
      vao,
      position,
      normal,
      color,
      indices,
      data: {
        positions: new Float32Array(MESH_MIN_VERTS * 3),
        normals: new Float32Array(MESH_MIN_VERTS * 3),
        colors: new Uint8Array(MESH_MIN_VERTS * 3),
        indices: new Uint32Array(MESH_MIN_INDICES),
        vertexCap: MESH_MIN_VERTS,
        indexCap: MESH_MIN_INDICES
      }
    };
  }

  function ensureMeshCapacity(gl, set, verts, idxCount) {
    if (verts <= set.data.vertexCap && idxCount <= set.data.indexCap) return;
    set.data.vertexCap = Math.max(verts, set.data.vertexCap * 2);
    set.data.indexCap = Math.max(idxCount, set.data.indexCap * 2);
    set.data.positions = new Float32Array(set.data.vertexCap * 3);
    set.data.normals = new Float32Array(set.data.vertexCap * 3);
    set.data.colors = new Uint8Array(set.data.vertexCap * 3);
    set.data.indices = new Uint32Array(set.data.indexCap);
    gl.bindVertexArray(set.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, set.position);
    gl.bufferData(gl.ARRAY_BUFFER, set.data.positions, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, set.normal);
    gl.bufferData(gl.ARRAY_BUFFER, set.data.normals, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, set.color);
    gl.bufferData(gl.ARRAY_BUFFER, set.data.colors, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, set.indices);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, set.data.indices, gl.STATIC_DRAW);
  }

  function refillMeshBuffers(gl, set, verts, idxCount) {
    gl.bindVertexArray(set.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, set.position);
    gl.bufferData(gl.ARRAY_BUFFER, set.data.positions.subarray(0, verts * 3), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, set.normal);
    gl.bufferData(gl.ARRAY_BUFFER, set.data.normals.subarray(0, verts * 3), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, set.color);
    gl.bufferData(gl.ARRAY_BUFFER, set.data.colors.subarray(0, verts * 3), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, set.indices);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, set.data.indices.subarray(0, idxCount), gl.STATIC_DRAW);
  }

  function create(canvas) {
    const gl = canvas.getContext('webgl2', { antialias: false });
    if (!gl) throw new Error('WebGL2 is not available');

    const terrainProgram = createProgram(gl, TERRAIN_VERT, TERRAIN_FRAG);
    const skyProgram = createProgram(gl, SKY_VERT, SKY_FRAG);
    const lineProgram = createProgram(gl, LINE_VERT, LINE_FRAG);
    const tu = uniformMap(gl, terrainProgram, [
      'uProj', 'uView', 'uChunkOffset', 'uCamPos', 'uSunDir',
      'uDaylight', 'uNight', 'uTint', 'uFogColor', 'uFogNear', 'uFogFar', 'uOpacity'
    ]);
    const ta = attributeMap(gl, terrainProgram, ['aPosition', 'aNormal', 'aColor']);
    const skyU = uniformMap(gl, skyProgram, [
      'uFwd', 'uRight', 'uUp', 'uScaleX', 'uScaleY', 'uHorizon', 'uZenith',
      'uSunDir', 'uMoonDir', 'uNight'
    ]);
    const skyA = attributeMap(gl, skyProgram, ['aPos']);
    const lu = uniformMap(gl, lineProgram, ['uProj', 'uView', 'uOffset', 'uColor', 'uScale', 'uAlpha']);
    const la = attributeMap(gl, lineProgram, ['aPosition']);

    const skyVao = gl.createVertexArray();
    const skyBuffer = gl.createBuffer();
    gl.bindVertexArray(skyVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, skyBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(skyA.aPos);
    gl.vertexAttribPointer(skyA.aPos, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    const overlayVao = gl.createVertexArray();
    const overlayBuffer = gl.createBuffer();
    const overlayIndexBuffer = gl.createBuffer();
    const cube = overlayCube();
    gl.bindVertexArray(overlayVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, overlayBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, cube.positions, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(la.aPosition);
    gl.vertexAttribPointer(la.aPosition, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, overlayIndexBuffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, cube.indices, gl.STATIC_DRAW);
    gl.bindVertexArray(null);

    const outlineVao = gl.createVertexArray();
    const outlineBuffer = gl.createBuffer();
    gl.bindVertexArray(outlineVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, outlineBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, outlinePositions(), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(la.aPosition);
    gl.vertexAttribPointer(la.aPosition, 3, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    const figureSet = createMeshBufferSet(gl, ta);
    const heldSet = createMeshBufferSet(gl, ta);

    const meshes = new Map();
    let viewportWidth = canvas.width;
    let viewportHeight = canvas.height;

    function drawSky(sky, zenith, sun, night, cam, aspect) {
      const basis = cameraBasis(cam.yaw, cam.pitch);
      const tanHalf = Math.tan(FOV_Y / 2);
      gl.useProgram(skyProgram);
      gl.disable(gl.DEPTH_TEST);
      gl.depthMask(false);
      gl.uniform1f(skyU.uScaleX, tanHalf * aspect);
      gl.uniform1f(skyU.uScaleY, tanHalf);
      gl.uniform3f(skyU.uFwd, basis.forward[0], basis.forward[1], basis.forward[2]);
      gl.uniform3f(skyU.uRight, basis.right[0], basis.right[1], basis.right[2]);
      gl.uniform3f(skyU.uUp, basis.up[0], basis.up[1], basis.up[2]);
      gl.uniform3f(skyU.uHorizon, sky[0], sky[1], sky[2]);
      gl.uniform3f(skyU.uZenith, zenith[0], zenith[1], zenith[2]);
      gl.uniform3f(skyU.uSunDir, sun[0], sun[1], sun[2]);
      gl.uniform3f(skyU.uMoonDir, -sun[0], -sun[1], -sun[2]);
      gl.uniform1f(skyU.uNight, night);
      gl.bindVertexArray(skyVao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    function drawFrame(frame) {
      const sky = skyColor(frame.time);
      const zenith = skyZenith(frame.time);
      const sun = sunDirection(frame.time);
      const day = daylight(frame.time);
      const tint = lightTint(frame.time);
      const night = nightness(frame.time);
      const cam = frame.camera;
      const view = frame.view === 'third' ? 'third' : 'first';
      const figures = frame.figures || [];
      const held = view === 'first' ? frame.held || null : null;
      const aspect = viewportWidth / viewportHeight;

      gl.clearColor(sky[0], sky[1], sky[2], 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

      drawSky(sky, zenith, sun, night, cam, aspect);

      const proj = perspective(FOV_Y, aspect, NEAR, FAR);
      const viewMat = viewMatrix(cam);

      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);
      gl.enable(gl.CULL_FACE);
      gl.cullFace(gl.BACK);
      gl.frontFace(gl.CCW);

      gl.useProgram(terrainProgram);
      gl.uniformMatrix4fv(tu.uProj, false, proj);
      gl.uniformMatrix4fv(tu.uView, false, viewMat);
      gl.uniform3f(tu.uCamPos, cam.x, cam.y, cam.z);
      gl.uniform3f(tu.uSunDir, sun[0], sun[1], sun[2]);
      gl.uniform1f(tu.uDaylight, day);
      gl.uniform1f(tu.uNight, night);
      gl.uniform3f(tu.uTint, tint[0], tint[1], tint[2]);
      gl.uniform3f(tu.uFogColor, sky[0], sky[1], sky[2]);
      gl.uniform1f(tu.uFogNear, FOG_NEAR);
      gl.uniform1f(tu.uFogFar, FOG_FAR);

      const inFrame = new Set();

      gl.disable(gl.BLEND);
      gl.depthMask(true);
      gl.uniform1f(tu.uOpacity, 1);
      for (const chunk of frame.chunks) {
        const mesh = chunk.mesh.opaque;
        inFrame.add(mesh);
        let entry = meshes.get(mesh);
        if (!entry) {
          entry = uploadMesh(mesh);
          meshes.set(mesh, entry);
        }
        gl.uniform3f(tu.uChunkOffset, chunk.cx * core.CHUNK_SIZE, 0, chunk.cz * core.CHUNK_SIZE);
        gl.bindVertexArray(entry.vao);
        gl.drawElements(gl.TRIANGLES, entry.count, gl.UNSIGNED_INT, 0);
      }

      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      gl.uniform1f(tu.uOpacity, WATER_ALPHA);
      for (const chunk of frame.chunks) {
        const mesh = chunk.mesh.water;
        inFrame.add(mesh);
        let entry = meshes.get(mesh);
        if (!entry) {
          entry = uploadMesh(mesh);
          meshes.set(mesh, entry);
        }
        gl.uniform3f(tu.uChunkOffset, chunk.cx * core.CHUNK_SIZE, 0, chunk.cz * core.CHUNK_SIZE);
        gl.bindVertexArray(entry.vao);
        gl.drawElements(gl.TRIANGLES, entry.count, gl.UNSIGNED_INT, 0);
      }
      gl.depthMask(true);
      gl.disable(gl.BLEND);
      gl.uniform1f(tu.uOpacity, 1);

      let figVerts = 0;
      let figIdx = 0;
      for (const figure of figures) {
        const mesh = figure.mesh;
        if (mesh.indices.length === 0) continue;
        figVerts += mesh.positions.length / 3;
        figIdx += mesh.indices.length;
      }
      if (figIdx > 0) {
        ensureMeshCapacity(gl, figureSet, figVerts, figIdx);
        let v = 0;
        let ii = 0;
        for (const figure of figures) {
          const mesh = figure.mesh;
          if (mesh.indices.length === 0) continue;
          const cy = Math.cos(figure.yaw);
          const sy = Math.sin(figure.yaw);
          const base = v;
          for (let k = 0; k < mesh.positions.length; k += 3) {
            const px = mesh.positions[k];
            const py = mesh.positions[k + 1];
            const pz = mesh.positions[k + 2];
            figureSet.data.positions[v * 3] = cy * px + sy * pz + figure.x;
            figureSet.data.positions[v * 3 + 1] = py + figure.y;
            figureSet.data.positions[v * 3 + 2] = -sy * px + cy * pz + figure.z;
            figureSet.data.normals[v * 3] = cy * mesh.normals[k] + sy * mesh.normals[k + 2];
            figureSet.data.normals[v * 3 + 1] = mesh.normals[k + 1];
            figureSet.data.normals[v * 3 + 2] = -sy * mesh.normals[k] + cy * mesh.normals[k + 2];
            figureSet.data.colors[v * 3] = mesh.colors[k];
            figureSet.data.colors[v * 3 + 1] = mesh.colors[k + 1];
            figureSet.data.colors[v * 3 + 2] = mesh.colors[k + 2];
            v++;
          }
          for (let k = 0; k < mesh.indices.length; k++) {
            figureSet.data.indices[ii++] = mesh.indices[k] + base;
          }
        }
        refillMeshBuffers(gl, figureSet, v, ii);
        gl.uniform3f(tu.uChunkOffset, 0, 0, 0);
        gl.bindVertexArray(figureSet.vao);
        gl.drawElements(gl.TRIANGLES, ii, gl.UNSIGNED_INT, 0);
      }

      if (frame.outline) {
        const o = frame.outline;
        const center = outlineCenter(o.x, o.y, o.z);
        gl.useProgram(lineProgram);
        gl.uniformMatrix4fv(lu.uProj, false, proj);
        gl.uniformMatrix4fv(lu.uView, false, viewMat);
        gl.uniform3f(lu.uOffset, center[0], center[1], center[2]);
        gl.uniform1f(lu.uScale, 1);
        gl.uniform3f(lu.uColor, OUTLINE_COLOR[0], OUTLINE_COLOR[1], OUTLINE_COLOR[2]);
        gl.uniform1f(lu.uAlpha, 1);
        gl.bindVertexArray(outlineVao);
        gl.drawArrays(gl.LINES, 0, 24);

        const progress = o.progress === undefined ? 0 : o.progress;
        if (progress > 0) {
          gl.uniform1f(lu.uScale, OUTLINE_SCALE);
          gl.uniform3f(lu.uColor, DAMAGE_COLOR[0], DAMAGE_COLOR[1], DAMAGE_COLOR[2]);
          gl.uniform1f(lu.uAlpha, DAMAGE_ALPHA * damageScale(progress));
          gl.enable(gl.BLEND);
          gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
          gl.depthMask(false);
          gl.bindVertexArray(overlayVao);
          gl.drawElements(gl.TRIANGLES, 36, gl.UNSIGNED_INT, 0);
          gl.depthMask(true);
          gl.disable(gl.BLEND);
        }
      }

      if (held && held.mesh.indices.length > 0) {
        const mesh = held.mesh;
        const verts = mesh.positions.length / 3;
        ensureMeshCapacity(gl, heldSet, verts, mesh.indices.length);
        const basis = cameraBasis(cam.yaw, cam.pitch);
        const offset = heldOffset(aspect);
        const swing = HELD_BASE_PITCH + swingAngle(held.swing);
        const ca = Math.cos(swing);
        const sa = Math.sin(swing);
        const cb = Math.cos(HELD_BASE_YAW);
        const sb = Math.sin(HELD_BASE_YAW);
        for (let k = 0; k < mesh.positions.length; k += 3) {
          const px = mesh.positions[k];
          const py = mesh.positions[k + 1];
          const pz = mesh.positions[k + 2];
          const wx = cb * px + sb * pz + offset[0];
          const wy = sa * sb * px + ca * py - sa * cb * pz + offset[1];
          const wz = -ca * sb * px + sa * py + ca * cb * pz + offset[2];
          heldSet.data.positions[k] = cam.x + basis.right[0] * wx + basis.up[0] * wy - basis.forward[0] * wz;
          heldSet.data.positions[k + 1] = cam.y + basis.right[1] * wx + basis.up[1] * wy - basis.forward[1] * wz;
          heldSet.data.positions[k + 2] = cam.z + basis.right[2] * wx + basis.up[2] * wy - basis.forward[2] * wz;
          heldSet.data.normals[k] = basis.right[0] * mesh.normals[k] + basis.up[0] * mesh.normals[k + 1] - basis.forward[0] * mesh.normals[k + 2];
          heldSet.data.normals[k + 1] = basis.right[1] * mesh.normals[k] + basis.up[1] * mesh.normals[k + 1] - basis.forward[1] * mesh.normals[k + 2];
          heldSet.data.normals[k + 2] = basis.right[2] * mesh.normals[k] + basis.up[2] * mesh.normals[k + 1] - basis.forward[2] * mesh.normals[k + 2];
          heldSet.data.colors[k] = mesh.colors[k];
          heldSet.data.colors[k + 1] = mesh.colors[k + 1];
          heldSet.data.colors[k + 2] = mesh.colors[k + 2];
        }
        for (let k = 0; k < mesh.indices.length; k++) {
          heldSet.data.indices[k] = mesh.indices[k];
        }
        refillMeshBuffers(gl, heldSet, verts, mesh.indices.length);
        gl.useProgram(terrainProgram);
        gl.uniform3f(tu.uChunkOffset, 0, 0, 0);
        gl.clear(gl.DEPTH_BUFFER_BIT);
        gl.enable(gl.DEPTH_TEST);
        gl.depthMask(true);
        gl.bindVertexArray(heldSet.vao);
        gl.drawElements(gl.TRIANGLES, mesh.indices.length, gl.UNSIGNED_INT, 0);
      }

      for (const entry of meshes) {
        if (!inFrame.has(entry[0])) {
          gl.deleteVertexArray(entry[1].vao);
          for (const buffer of entry[1].buffers) gl.deleteBuffer(buffer);
          meshes.delete(entry[0]);
        }
      }
    }

    function uploadMesh(mesh) {
      const vao = gl.createVertexArray();
      const position = gl.createBuffer();
      const normal = gl.createBuffer();
      const color = gl.createBuffer();
      const indices = gl.createBuffer();
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, position);
      gl.bufferData(gl.ARRAY_BUFFER, mesh.positions, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(ta.aPosition);
      gl.vertexAttribPointer(ta.aPosition, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, normal);
      gl.bufferData(gl.ARRAY_BUFFER, mesh.normals, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(ta.aNormal);
      gl.vertexAttribPointer(ta.aNormal, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, color);
      gl.bufferData(gl.ARRAY_BUFFER, mesh.colors, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(ta.aColor);
      gl.vertexAttribPointer(ta.aColor, 3, gl.UNSIGNED_BYTE, true, 0, 0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      return { vao, buffers: [position, normal, color, indices], count: mesh.indices.length };
    }

    return {
      resize(width, height) {
        canvas.width = width;
        canvas.height = height;
        gl.viewport(0, 0, width, height);
        viewportWidth = width;
        viewportHeight = height;
      },
      drawFrame
    };
  }

  VX.renderer = {
    create,
    viewDirection,
    viewMatrix,
    perspective,
    cameraBasis,
    daylight,
    skyColor,
    skyZenith,
    lightTint,
    nightness,
    faceLight,
    sunDirection,
    swingAngle,
    heldOffset,
    outlineCenter,
    outlinePositions,
    damageScale
  };
})();