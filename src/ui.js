(function () {
  'use strict';
  const VX = globalThis.VX || (globalThis.VX = {});

  const CONTROLS = [
    ['W/A/S/D or arrow keys', 'move'],
    ['Space', 'jump, swim up, fly up'],
    ['Shift', 'sprint, fly down'],
    ['F', 'toggle fly'],
    ['1-9 or mouse wheel', 'select block'],
    ['Left click', 'dig the aimed block'],
    ['Right click', 'place the selected block'],
    ['Backspace', 'reset all world edits']
  ];

  function create(opts) {
    const core = VX.core;
    const blocks = VX.blocks;
    const canvas = opts.canvas;
    const hud = document.getElementById('hud');
    const crosshair = document.getElementById('crosshair');
    const hotbarEl = document.getElementById('hotbar');
    const info = document.getElementById('info');
    const startScreen = document.getElementById('start-screen');

    const input = {
      forward: false,
      back: false,
      left: false,
      right: false,
      jump: false,
      sprint: false
    };

    let locked = false;
    let everLocked = false;
    let swallowClick = false;
    let drag = null;

    const cells = [];
    for (let i = 0; i < opts.hotbar.length; i++) {
      const entry = blocks.get(opts.hotbar[i]);
      const cell = document.createElement('div');
      cell.className = 'slot';
      cell.style.backgroundColor = 'rgb(' + entry.colors.top.join(', ') + ')';
      hotbarEl.appendChild(cell);
      cells.push(cell);
    }
    const slotName = document.createElement('div');
    slotName.className = 'slot-name';
    hotbarEl.appendChild(slotName);

    const panel = document.createElement('div');
    panel.className = 'panel';
    const title = document.createElement('h1');
    title.textContent = 'Loamlands';
    panel.appendChild(title);
    const controls = document.createElement('div');
    controls.className = 'controls';
    for (let i = 0; i < CONTROLS.length; i++) {
      const row = document.createElement('div');
      row.className = 'control';
      const key = document.createElement('span');
      key.className = 'key';
      key.textContent = CONTROLS[i][0] + ':';
      const action = document.createElement('span');
      action.textContent = ' ' + CONTROLS[i][1];
      row.appendChild(key);
      row.appendChild(action);
      controls.appendChild(row);
    }
    panel.appendChild(controls);
    const hint = document.createElement('p');
    hint.className = 'hint';
    hint.textContent = 'Click to start';
    panel.appendChild(hint);
    startScreen.appendChild(panel);

    function setInfo(text) {
      info.textContent = text;
    }

    function setSelected(i) {
      const index = core.clamp(i, 0, cells.length - 1);
      for (let n = 0; n < cells.length; n++) {
        cells[n].classList.toggle('selected', n === index);
      }
      slotName.textContent = blocks.get(opts.hotbar[index]).name;
      ui.selected = index;
    }

    function selectSlot(i) {
      setSelected(i);
      opts.onSelect(i);
    }

    function setPlaying(value) {
      hud.hidden = !value;
      startScreen.hidden = value;
    }

    function onKeyDown(e) {
      switch (e.code) {
        case 'KeyW':
        case 'ArrowUp':
          input.forward = true;
          break;
        case 'KeyS':
        case 'ArrowDown':
          input.back = true;
          break;
        case 'KeyA':
        case 'ArrowLeft':
          input.left = true;
          break;
        case 'KeyD':
        case 'ArrowRight':
          input.right = true;
          break;
        case 'Space':
          input.jump = true;
          e.preventDefault();
          break;
        case 'ShiftLeft':
        case 'ShiftRight':
          input.sprint = true;
          break;
        case 'KeyF':
          if (!e.repeat) opts.onFlyToggle();
          break;
        case 'Backspace':
          if (!e.repeat) opts.onReset();
          break;
      }
      if (e.code.length === 6 && e.code.slice(0, 5) === 'Digit') {
        const n = Number(e.code.slice(5));
        if (n >= 1 && n <= 9) selectSlot(n - 1);
      }
    }

    function onKeyUp(e) {
      switch (e.code) {
        case 'KeyW':
        case 'ArrowUp':
          input.forward = false;
          break;
        case 'KeyS':
        case 'ArrowDown':
          input.back = false;
          break;
        case 'KeyA':
        case 'ArrowLeft':
          input.left = false;
          break;
        case 'KeyD':
        case 'ArrowRight':
          input.right = false;
          break;
        case 'Space':
          input.jump = false;
          break;
        case 'ShiftLeft':
        case 'ShiftRight':
          input.sprint = false;
          break;
      }
    }

    function onBlur() {
      input.forward = false;
      input.back = false;
      input.left = false;
      input.right = false;
      input.jump = false;
      input.sprint = false;
    }

    function tryPointerLock() {
      if (location.search.indexOf('nolock=1') !== -1) return false;
      if (typeof canvas.requestPointerLock !== 'function') return false;
      try {
        const result = canvas.requestPointerLock();
        if (result && typeof result.catch === 'function') {
          result.catch(function () {});
        }
        return true;
      } catch (err) {
        locked = false;
        return false;
      }
    }

    function onPointerLockChange() {
      locked = document.pointerLockElement === canvas;
      if (locked) everLocked = true;
    }

    function onPointerLockError() {
      locked = false;
    }

    function onCanvasMouseDown(e) {
      if (locked) {
        if (e.button === 0) opts.onDig();
        else if (e.button === 2) opts.onPlace();
        return;
      }
      // Once the lock has worked, a click on the canvas asks for it again
      // instead of digging or dragging: free mouse-look returns, as in Minecraft.
      if (everLocked && tryPointerLock()) {
        swallowClick = true;
        return;
      }
      drag = { button: e.button, x: e.clientX, y: e.clientY, total: 0 };
    }

    function onMouseMove(e) {
      if (locked) {
        opts.onLook(e.movementX, e.movementY);
      } else if (drag) {
        const dx = e.clientX - drag.x;
        const dy = e.clientY - drag.y;
        drag.x = e.clientX;
        drag.y = e.clientY;
        drag.total += Math.abs(dx) + Math.abs(dy);
        opts.onLook(dx, dy);
      }
    }

    function onMouseUp() {
      if (swallowClick) {
        swallowClick = false;
        return;
      }
      if (!drag) return;
      const held = drag;
      drag = null;
      if (held.total < 5) {
        if (held.button === 0) opts.onDig();
        else if (held.button === 2) opts.onPlace();
      }
    }

    function onWheel(e) {
      e.preventDefault();
      if (e.deltaY > 0) {
        selectSlot((ui.selected + 1) % cells.length);
      } else if (e.deltaY < 0) {
        selectSlot((ui.selected + cells.length - 1) % cells.length);
      }
    }

    function onContextMenu(e) {
      e.preventDefault();
    }

    function onStartScreenClick() {
      setPlaying(true);
      opts.onStart();
      tryPointerLock();
    }

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    document.addEventListener('pointerlockchange', onPointerLockChange);
    document.addEventListener('pointerlockerror', onPointerLockError);
    canvas.addEventListener('mousedown', onCanvasMouseDown);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('contextmenu', onContextMenu);
    startScreen.addEventListener('click', onStartScreenClick);

    const ui = {
      input: input,
      selected: 0,
      setInfo: setInfo,
      setSelected: setSelected,
      setPlaying: setPlaying
    };

    setSelected(0);
    return ui;
  }

  VX.ui = { create: create };
})();