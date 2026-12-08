(function () {
  'use strict';
  const VX = globalThis.VX || (globalThis.VX = {});
  const core = VX.core;
  const blocks = VX.blocks;
  const items = VX.items;

  // Face table from the chunk mesh layout: normal, baked shade, corner order.
  // Corner indices reference the eight corners of a box, c_i where i = x + 2y + 4z:
  // c0 (0,0,0), c1 (1,0,0), c2 (1,1,0), c3 (0,1,0), c4 (0,0,1), c5 (1,0,1), c6 (1,1,1), c7 (0,1,1).
  const FACES = [
    { normal: [0, 1, 0], shade: 1.00, corners: [3, 7, 6, 2] },
    { normal: [0, -1, 0], shade: 0.55, corners: [0, 1, 5, 4] },
    { normal: [1, 0, 0], shade: 0.80, corners: [1, 2, 6, 5] },
    { normal: [-1, 0, 0], shade: 0.80, corners: [0, 4, 7, 3] },
    { normal: [0, 0, 1], shade: 0.70, corners: [4, 5, 6, 7] },
    { normal: [0, 0, -1], shade: 0.70, corners: [1, 0, 3, 2] }
  ];

  const FLASH_AMOUNT = 0.6;

  // Original palette; every channel stays below 251 so a hit flash is
  // strictly brighter on every channel.
  const PALETTE = {
    playerHead: [222, 184, 148],
    playerBody: [70, 126, 112],
    playerLeg: [90, 74, 60],
    murkBody: [46, 50, 60],
    murkLeg: [36, 40, 48],
    murkEye: [200, 240, 100],
    cowBody: [235, 233, 228],
    cowPatch: [76, 68, 62],
    pigBody: [230, 160, 158],
    pigSnout: [214, 128, 126],
    handle: [140, 108, 68],
    woodHead: [164, 132, 84],
    stoneHead: [126, 126, 130],
    beef: [170, 74, 62],
    pork: [216, 128, 122]
  };

  function newBuilder() {
    return { pos: [], nrm: [], col: [], idx: [], n: 0, flash: false };
  }

  function baseColor(color, faceIndex) {
    if (Array.isArray(color)) return color;
    return faceIndex === 0 ? color.top : faceIndex === 1 ? color.bottom : color.side;
  }

  // Adds one axis-aligned box as up to six quads. When pivot and angle are
  // given, the box is a limb: its corners are rotated about the pivot around
  // the X axis (swing in the figure's facing plane) before faces are emitted.
  function addBox(b, x0, y0, z0, x1, y1, z1, color, pivot, angle) {
    const corners = [
      [x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0],
      [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]
    ];
    const c = pivot && angle !== 0 ? Math.cos(angle) : 1;
    const s = pivot && angle !== 0 ? Math.sin(angle) : 0;
    if (pivot && angle !== 0) {
      const py = pivot[1];
      const pz = pivot[2];
      for (const p of corners) {
        const dy = p[1] - py;
        const dz = p[2] - pz;
        p[1] = py + dy * c - dz * s;
        p[2] = pz + dy * s + dz * c;
      }
    }
    for (let f = 0; f < 6; f++) {
      const face = FACES[f];
      // The face normal turns with the limb, so winding and lighting stay
      // correct after the swing.
      const normal = [face.normal[0],
        face.normal[1] * c - face.normal[2] * s,
        face.normal[1] * s + face.normal[2] * c];
      let base = baseColor(color, f);
      if (b.flash) {
        base = [
          base[0] + (255 - base[0]) * FLASH_AMOUNT,
          base[1] + (255 - base[1]) * FLASH_AMOUNT,
          base[2] + (255 - base[2]) * FLASH_AMOUNT
        ];
      }
      const v0 = b.n;
      for (const ci of face.corners) {
        const p = corners[ci];
        b.pos.push(p[0], p[1], p[2]);
        b.nrm.push(normal[0], normal[1], normal[2]);
        b.col.push(
          core.clamp(Math.round(base[0] * face.shade), 0, 255),
          core.clamp(Math.round(base[1] * face.shade), 0, 255),
          core.clamp(Math.round(base[2] * face.shade), 0, 255)
        );
      }
      b.idx.push(v0, v0 + 1, v0 + 2, v0, v0 + 2, v0 + 3);
      b.n += 4;
    }
  }

  function finish(b) {
    return {
      positions: new Float32Array(b.pos),
      normals: new Float32Array(b.nrm),
      colors: new Uint8Array(b.col),
      indices: new Uint32Array(b.idx)
    };
  }

  // Held-item shapes in the item's own frame, origin at the grip point:
  // the bottom corner for a block cube, the centre of the handle for a tool,
  // the centre for a stick or a piece of food.
  function heldShapes(itemId) {
    const it = items.get(itemId);
    if (!it) return null;
    if (it.kind === 'block') {
      const bc = blocks.get(it.block).colors;
      return [{ min: [0, 0, 0], max: [0.4, 0.4, 0.4], color: { top: bc.top, side: bc.side, bottom: bc.bottom } }];
    }
    if (it.kind === 'tool') {
      const shapes = [{ min: [-0.04, -0.25, -0.04], max: [0.04, 0.25, 0.04], color: PALETTE.handle }];
      const head = it.tool.tier === 'wood' ? PALETTE.woodHead : PALETTE.stoneHead;
      if (it.tool.type === 'axe') {
        shapes.push({ min: [-0.05, 0.13, -0.24], max: [0.05, 0.33, -0.04], color: head });
      } else if (it.tool.type === 'pick') {
        shapes.push({ min: [-0.14, 0.15, -0.05], max: [0.14, 0.27, 0.05], color: head });
      } else {
        shapes.push({ min: [-0.10, 0.12, -0.03], max: [0.10, 0.30, 0.03], color: head });
      }
      return shapes;
    }
    if (it.kind === 'material') {
      return [{ min: [-0.04, -0.18, -0.04], max: [0.04, 0.18, 0.04], color: PALETTE.handle }];
    }
    if (it.id === items.BEEF) {
      return [{ min: [-0.11, -0.08, -0.14], max: [0.11, 0.08, 0.14], color: PALETTE.beef }];
    }
    return [{ min: [-0.12, -0.07, -0.12], max: [0.12, 0.07, 0.12], color: PALETTE.pork }];
  }

  // Player proportions, in metres. The contract's part sizes (head 0.5,
  // body 0.6, legs 0.75) add up to 1.85, so the legs are 0.7 to hold the
  // required total height of 1.8; see the CONTRACT NOTE in the report.
  const HIP_Y = 0.7;
  const BODY_TOP = 1.3;
  const HEAD_SIZE = 0.5;
  const BODY_HW = 0.275;
  const BODY_HD = 0.15;
  const ARM_W = 0.15;
  const ARM_LEN = 0.6;
  const ARM_TOP = 1.28;
  const ARM_IN = 0.285;
  const LEG_W = 0.15;
  const HAND = [ARM_IN + ARM_W / 2, ARM_TOP - ARM_LEN, 0];
  const SHOULDER_R = [HAND[0], ARM_TOP, 0];
  const SHOULDER_L = [-HAND[0], ARM_TOP, 0];

  function player(pose) {
    const walkPhase = pose.walkPhase || 0;
    const sprint = !!pose.sprint;
    const swing = pose.swing || 0;
    const flash = !!pose.flash;
    const held = pose.held == null ? null : pose.held;

    const amp = sprint ? 0.8 : 0.5;
    const s = Math.sin(walkPhase);
    // The harvest swing raises the right arm and brings it back down over
    // 0..1, reaching its full 1.2 rad at mid-swing.
    const raise = Math.sin(swing * Math.PI) * 1.2;
    const armR = amp * s + raise;

    const b = newBuilder();
    b.flash = flash;

    addBox(b, -BODY_HW, HIP_Y, -BODY_HD, BODY_HW, BODY_TOP, BODY_HD, PALETTE.playerBody, null, 0);
    addBox(b, -HEAD_SIZE / 2, BODY_TOP, -HEAD_SIZE / 2, HEAD_SIZE / 2, BODY_TOP + HEAD_SIZE, HEAD_SIZE / 2,
      PALETTE.playerHead, null, 0);

    const legX = BODY_HW - LEG_W / 2;
    addBox(b, -BODY_HW, 0, -LEG_W / 2, -BODY_HW + LEG_W, HIP_Y, LEG_W / 2,
      PALETTE.playerLeg, [-legX, HIP_Y, 0], amp * s);
    addBox(b, BODY_HW - LEG_W, 0, -LEG_W / 2, BODY_HW, HIP_Y, LEG_W / 2,
      PALETTE.playerLeg, [legX, HIP_Y, 0], -amp * s);

    addBox(b, -ARM_IN - ARM_W, ARM_TOP - ARM_LEN, -ARM_W / 2, -ARM_IN, ARM_TOP, ARM_W / 2,
      PALETTE.playerBody, SHOULDER_L, -amp * s);
    addBox(b, ARM_IN, ARM_TOP - ARM_LEN, -ARM_W / 2, ARM_IN + ARM_W, ARM_TOP, ARM_W / 2,
      PALETTE.playerBody, SHOULDER_R, armR);

    if (held !== null && items.get(held)) {
      const shapes = heldShapes(held);
      // A block cube is held so the cube surrounds the hand; anything else
      // is gripped at its origin, which sits at the hand.
      const off = items.get(held).kind === 'block' ? [0.1, 0.45, -0.2] : HAND;
      for (const sh of shapes) {
        addBox(b,
          sh.min[0] + off[0], sh.min[1] + off[1], sh.min[2] + off[2],
          sh.max[0] + off[0], sh.max[1] + off[1], sh.max[2] + off[2],
          sh.color, SHOULDER_R, armR);
      }
    }

    return finish(b);
  }

  const MURK_BODY = [-0.4, 0.25, -0.3, 0.4, 0.75, 0.3];
  const MURK_LEG_HALF = 0.06;
  const MURK_LEG_X = 0.28;
  const MURK_LEG_Z = 0.18;

  function murk(pose) {
    const walkPhase = pose.walkPhase || 0;
    const flash = !!pose.flash;
    const b = newBuilder();
    b.flash = flash;

    addBox(b, MURK_BODY[0], MURK_BODY[1], MURK_BODY[2], MURK_BODY[3], MURK_BODY[4], MURK_BODY[5],
      PALETTE.murkBody, null, 0);

    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const cx = sx * MURK_LEG_X;
        const cz = sz * MURK_LEG_Z;
        const angle = 0.35 * Math.sin(walkPhase + (sx * sz > 0 ? 0 : Math.PI));
        addBox(b, cx - MURK_LEG_HALF, 0, cz - MURK_LEG_HALF,
          cx + MURK_LEG_HALF, 0.25, cz + MURK_LEG_HALF,
          PALETTE.murkLeg, [cx, 0.25, cz], angle);
      }
    }

    addBox(b, -0.20, 0.52, -0.35, -0.10, 0.62, -0.30, PALETTE.murkEye, null, 0);
    addBox(b, 0.10, 0.52, -0.35, 0.20, 0.62, -0.30, PALETTE.murkEye, null, 0);

    return finish(b);
  }

  function addQuadrupedLegs(b, walkPhase, half, cx, cz, topY, amp, color) {
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const lx = sx * cx;
        const lz = sz * cz;
        const angle = amp * Math.sin(walkPhase + (sx * sz > 0 ? 0 : Math.PI));
        addBox(b, lx - half, 0, lz - half, lx + half, topY, lz + half, color, [lx, topY, lz], angle);
      }
    }
  }

  function cow(pose) {
    const walkPhase = pose.walkPhase || 0;
    const b = newBuilder();

    addQuadrupedLegs(b, walkPhase, 0.07, 0.17, 0.40, 0.5, 0.35, PALETTE.cowPatch);
    addBox(b, -0.275, 0.5, -0.55, 0.275, 1.1, 0.55, PALETTE.cowBody, null, 0);
    addBox(b, -0.15, 1.1, -0.2, 0.15, 1.12, 0.2, PALETTE.cowPatch, null, 0);
    addBox(b, 0.275, 0.65, -0.15, 0.295, 0.95, 0.15, PALETTE.cowPatch, null, 0);
    addBox(b, -0.17, 0.68, -0.92, 0.17, 1.08, -0.50, PALETTE.cowBody, null, 0);
    addBox(b, -0.25, 0.98, -0.80, -0.17, 1.08, -0.70, PALETTE.cowPatch, null, 0);
    addBox(b, 0.17, 0.98, -0.80, 0.25, 1.08, -0.70, PALETTE.cowPatch, null, 0);

    return finish(b);
  }

  function pig(pose) {
    const walkPhase = pose.walkPhase || 0;
    const b = newBuilder();

    addQuadrupedLegs(b, walkPhase, 0.05, 0.16, 0.28, 0.35, 0.3, PALETTE.pigSnout);
    addBox(b, -0.25, 0.35, -0.4, 0.25, 0.85, 0.4, PALETTE.pigBody, null, 0);
    addBox(b, -0.15, 0.55, -0.62, 0.15, 0.85, -0.38, PALETTE.pigBody, null, 0);
    addBox(b, -0.08, 0.60, -0.72, 0.08, 0.72, -0.62, PALETTE.pigSnout, null, 0);
    addBox(b, -0.21, 0.78, -0.52, -0.15, 0.85, -0.46, PALETTE.pigSnout, null, 0);
    addBox(b, 0.15, 0.78, -0.52, 0.21, 0.85, -0.46, PALETTE.pigSnout, null, 0);

    return finish(b);
  }

  function held(itemId) {
    const b = newBuilder();
    const shapes = itemId == null ? null : heldShapes(itemId);
    if (shapes) {
      for (const sh of shapes) {
        addBox(b, sh.min[0], sh.min[1], sh.min[2], sh.max[0], sh.max[1], sh.max[2], sh.color, null, 0);
      }
    }
    return finish(b);
  }

  function burst(seed) {
    const rand = core.mulberry32(seed);
    const b = newBuilder();
    for (let i = 0; i < 8; i++) {
      const angle = rand() * 2 * Math.PI;
      const dist = rand() * 0.5;
      const height = 0.1 + rand() * 0.4;
      const cx = Math.cos(angle) * dist;
      const cz = Math.sin(angle) * dist;
      addBox(b, cx - 0.075, height - 0.075, cz - 0.075,
        cx + 0.075, height + 0.075, cz + 0.075, PALETTE.murkBody, null, 0);
    }
    return finish(b);
  }

  VX.figures = {
    player,
    murk,
    cow,
    pig,
    held,
    burst
  };
})();