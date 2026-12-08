(function () {
  'use strict';
  const VX = globalThis.VX || (globalThis.VX = {});
  const core = VX.core;

  const TAU = Math.PI * 2;
  const FOV_Y = (70 * Math.PI) / 180;
  const NEAR = 0.1;
  const FAR = 200;
  const FOG_NEAR = 24;
  const FOG_FAR = core.VIEW_DISTANCE * core.CHUNK_SIZE;
  const WATER_ALPHA = 0.7;
  const OUTLINE_SCALE = 1.002;
  const OUTLINE_COLOR = [0.04, 0.04, 0.04];

  const DAY_SKY = [0.53, 0.81, 0.92];
  const NIGHT_SKY = [0.03, 0.04, 0.08];
  const DAWN_SKY = [0.93, 0.55, 0.34];
  const NIGHT_DAYLIGHT = 0.25;
  const SUN_TILT_Z = 0.45;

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
uniform vec3 uFogColor;
uniform float uFogNear;
uniform float uFogFar;
uniform float uOpacity;
out vec4 fragColor;
void main() {
  float sun = max(dot(normalize(vNormal), uSunDir), 0.0);
  float light = uDaylight * (0.6 + 0.4 * sun);
  vec3 rgb = vColor * light;
  float fog = clamp((distance(vWorld, uCamPos) - uFogNear) / (uFogFar - uFogNear), 0.0, 1.0);
  fragColor = vec4(mix(rgb, uFogColor, fog), uOpacity);
}
`;

  const LINE_VERT = `#version 300 es
in vec3 aPosition;
uniform mat4 uProj;
uniform mat4 uView;
uniform vec3 uOffset;
void main() {
  gl_Position = uProj * uView * vec4(aPosition + uOffset, 1.0);
}
`;

  const LINE_FRAG = `#version 300 es
precision highp float;
uniform vec3 uColor;
out vec4 fragColor;
void main() {
  fragColor = vec4(uColor, 1.0);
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
      data[i++] = a[0];
      data[i++] = a[1];
      data[i++] = a[2];
      data[i++] = b[0];
      data[i++] = b[1];
      data[i++] = b[2];
    }
    return data;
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

  function create(canvas) {
    const gl = canvas.getContext('webgl2', { antialias: false });
    if (!gl) throw new Error('WebGL2 is not available');

    const terrainProgram = createProgram(gl, TERRAIN_VERT, TERRAIN_FRAG);
    const lineProgram = createProgram(gl, LINE_VERT, LINE_FRAG);
    const tu = uniformMap(gl, terrainProgram, [
      'uProj', 'uView', 'uChunkOffset', 'uCamPos', 'uSunDir',
      'uDaylight', 'uFogColor', 'uFogNear', 'uFogFar', 'uOpacity'
    ]);
    const ta = attributeMap(gl, terrainProgram, ['aPosition', 'aNormal', 'aColor']);
    const lu = uniformMap(gl, lineProgram, ['uProj', 'uView', 'uOffset', 'uColor']);
    const la = attributeMap(gl, lineProgram, ['aPosition']);

    const outlineVao = gl.createVertexArray();
    const outlineBuffer = gl.createBuffer();
    gl.bindVertexArray(outlineVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, outlineBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, outlinePositions(), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(la.aPosition);
    gl.vertexAttribPointer(la.aPosition, 3, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    const meshes = new Map();
    let viewportWidth = canvas.width;
    let viewportHeight = canvas.height;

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

    function drawFrame(frame) {
      const sky = skyColor(frame.time);
      const sun = sunDirection(frame.time);
      const day = daylight(frame.time);
      const cam = frame.camera;

      gl.clearColor(sky[0], sky[1], sky[2], 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

      const proj = perspective(FOV_Y, viewportWidth / viewportHeight, NEAR, FAR);
      const view = viewMatrix(cam);

      gl.enable(gl.DEPTH_TEST);
      gl.enable(gl.CULL_FACE);
      gl.cullFace(gl.BACK);
      gl.frontFace(gl.CCW);

      gl.useProgram(terrainProgram);
      gl.uniformMatrix4fv(tu.uProj, false, proj);
      gl.uniformMatrix4fv(tu.uView, false, view);
      gl.uniform3f(tu.uCamPos, cam.x, cam.y, cam.z);
      gl.uniform3f(tu.uSunDir, sun[0], sun[1], sun[2]);
      gl.uniform1f(tu.uDaylight, day);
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

      if (frame.outline) {
        const o = frame.outline;
        const center = outlineCenter(o.x, o.y, o.z);
        gl.useProgram(lineProgram);
        gl.uniformMatrix4fv(lu.uProj, false, proj);
        gl.uniformMatrix4fv(lu.uView, false, view);
        gl.uniform3f(lu.uOffset, center[0], center[1], center[2]);
        gl.uniform3f(lu.uColor, OUTLINE_COLOR[0], OUTLINE_COLOR[1], OUTLINE_COLOR[2]);
        gl.bindVertexArray(outlineVao);
        gl.drawArrays(gl.LINES, 0, 24);
      }

      for (const entry of meshes) {
        if (!inFrame.has(entry[0])) {
          gl.deleteVertexArray(entry[1].vao);
          for (const buffer of entry[1].buffers) gl.deleteBuffer(buffer);
          meshes.delete(entry[0]);
        }
      }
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
    daylight,
    skyColor,
    sunDirection,
    outlineCenter,
    outlinePositions
  };
})();