(function () {
  'use strict';
  const VX = globalThis.VX || (globalThis.VX = {});

  const CONTROLS = [
    ['W/A/S/D or arrow keys', 'move'],
    ['Space', 'jump, swim up, fly up'],
    ['Shift', 'sprint, fly down'],
    ['F', 'toggle fly'],
    ['1-9 or mouse wheel', 'select block'],
    ['Hold left click', 'harvest the aimed block'],
    ['Right click', 'place the selected block'],
    ['E', 'bag screen'],
    ['V', 'first or third view'],
    ['M', 'sound on or off'],
    ['Backspace', 'reset all world edits']
  ];

  const RING_RADIUS = 18;
  const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
  const PICKUP_MS = 1200;
  const FELL_MS = 2500;

  // Pure screen logic, no DOM: what a slot cell shows, the bag click rule,
  // and which recipe cards a screen lists with what you have.
  function cellView(slot) {
    if (!slot) return null;
    const item = VX.items.get(slot.item);
    let wear = null;
    if (item && item.kind === 'tool' && slot.wear !== null && slot.wear !== undefined) {
      wear = slot.wear / item.tool.wear;
    }
    return { item: slot.item, count: slot.count, wear: wear };
  }

  function hotbarCells(inv) {
    const slots = inv && inv.slots ? inv.slots : [];
    const views = [];
    for (let i = 0; i < 9; i++) views.push(cellView(slots[i]));
    return views;
  }

  function slotClick(selected, index) {
    if (selected === null || selected === undefined) return { selected: index, from: null, to: null };
    if (selected === index) return { selected: null, from: null, to: null };
    return { selected: null, from: selected, to: index };
  }

  function recipeCards(recipes, inv, atWorkbench) {
    const station = atWorkbench ? 'bench' : 'hand';
    const list = recipes || [];
    const cards = [];
    for (let i = 0; i < list.length; i++) {
      const recipe = list[i];
      if (recipe.station !== station) continue;
      const needs = [];
      for (let n = 0; n < recipe.in.length; n++) {
        const ing = recipe.in[n];
        needs.push({ item: ing.item, need: ing.count, have: VX.inventory.count(inv, ing.item) });
      }
      cards.push({
        id: recipe.id,
        out: { item: recipe.out.item, count: recipe.out.count },
        needs: needs,
        canCraft: VX.crafting.canCraft(inv, recipe.id, atWorkbench)
      });
    }
    return cards;
  }

  function create(opts) {
    const core = VX.core;
    const blocks = VX.blocks;
    const canvas = opts.canvas;
    const hud = document.getElementById('hud');
    const crosshair = document.getElementById('crosshair');
    const hotbarEl = document.getElementById('hotbar');
    const info = document.getElementById('info');
    const startScreen = document.getElementById('start-screen');
    const ringEl = document.getElementById('progress-ring');
    const healthEl = document.getElementById('health-bar');
    const pickupEl = document.getElementById('pickup-note');
    const hurtEl = document.getElementById('hurt-flash');
    const bagEl = document.getElementById('bag-screen');
    const workbenchEl = document.getElementById('workbench-screen');
    const fellEl = document.getElementById('fell-screen');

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
    let inv = null;
    let bagSelection = null;
    let bagOpen = false;
    let workbenchOpen = false;
    let ringArc = null;
    let pickupTimer = null;
    let fellTimer = null;
    let holdActive = false;

    // With a hold callback registered the hold pair is the single dig trigger.
    const holdMode = typeof opts.onHoldStart === 'function' || typeof opts.onHoldEnd === 'function';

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

    const healthFill = document.createElement('div');
    healthFill.className = 'health-fill';
    healthEl.appendChild(healthFill);

    ringEl.innerHTML = '<svg viewBox="0 0 44 44" width="44" height="44">' +
      '<circle class="ring-track" cx="22" cy="22" r="18"></circle>' +
      '<circle class="ring-arc" cx="22" cy="22" r="18"></circle></svg>';

    const fellPanel = document.createElement('div');
    fellPanel.className = 'fell-panel';
    const fellTitle = document.createElement('h1');
    fellTitle.textContent = 'You fell';
    fellPanel.appendChild(fellTitle);
    fellEl.appendChild(fellPanel);

    function playUiClick() {
      const sound = VX.sound;
      if (sound && typeof sound.play === 'function') sound.play('uiClick');
    }

    function iconSvg(itemId) {
      if (VX.icons && typeof VX.icons.svg === 'function') return VX.icons.svg(itemId);
      return '';
    }

    function renderSlotCell(cell, view) {
      cell.style.backgroundColor = '';
      if (!view) {
        cell.innerHTML = '';
        return;
      }
      let html = '<span class="slot-icon">' + iconSvg(view.item) + '</span>';
      if (view.count > 1) html += '<span class="slot-count">' + view.count + '</span>';
      if (view.wear !== null) {
        html += '<span class="wear-bar"><span class="wear-fill" style="width:' +
          Math.round(view.wear * 100) + '%"></span></span>';
      }
      cell.innerHTML = html;
    }

    function renderHotbar() {
      const views = hotbarCells(inv);
      for (let i = 0; i < cells.length; i++) renderSlotCell(cells[i], views[i]);
    }

    function renderScreens() {
      if (!inv) return;
      for (let i = 0; i < 36; i++) {
        renderSlotCell(bagScreen.gridCells[i], cellView(inv.slots[i]));
        renderSlotCell(workbenchScreen.gridCells[i], cellView(inv.slots[i]));
      }
      renderCards();
      updatePicked();
    }

    function renderCards() {
      if (!inv) return;
      if (!VX.crafting || typeof VX.crafting.list !== 'function' || !VX.inventory) return;
      const recipes = VX.crafting.list();
      fillCards(bagScreen.cardsEl, recipeCards(recipes, inv, false), false);
      fillCards(workbenchScreen.cardsEl, recipeCards(recipes, inv, true), true);
    }

    function fillCards(container, cards, atWorkbench) {
      container.innerHTML = '';
      for (let i = 0; i < cards.length; i++) {
        const card = cards[i];
        const el = document.createElement('div');
        el.className = 'recipe-card' + (card.canCraft ? '' : ' dim');
        const result = document.createElement('div');
        result.className = 'card-result';
        const icon = document.createElement('span');
        icon.className = 'card-icon';
        icon.innerHTML = iconSvg(card.out.item);
        result.appendChild(icon);
        const name = document.createElement('span');
        name.className = 'card-name';
        name.textContent = VX.items.get(card.out.item).name;
        result.appendChild(name);
        if (card.out.count > 1) {
          const count = document.createElement('span');
          count.className = 'card-count';
          count.textContent = 'x' + card.out.count;
          result.appendChild(count);
        }
        el.appendChild(result);
        const needs = document.createElement('div');
        needs.className = 'card-needs';
        for (let n = 0; n < card.needs.length; n++) {
          const need = card.needs[n];
          const chip = document.createElement('div');
          chip.className = 'card-need';
          const needIcon = document.createElement('span');
          needIcon.className = 'need-icon';
          needIcon.innerHTML = iconSvg(need.item);
          chip.appendChild(needIcon);
          const label = document.createElement('span');
          label.className = 'need-count';
          label.textContent = need.have + '/' + need.need;
          chip.appendChild(label);
          needs.appendChild(chip);
        }
        el.appendChild(needs);
        el.addEventListener('click', function () {
          onCardClick(card, atWorkbench);
        });
        container.appendChild(el);
      }
    }

    function onCardClick(card, atWorkbench) {
      playUiClick();
      if (!card.canCraft) return;
      if (opts.onCraft) opts.onCraft(card.id, atWorkbench);
    }

    function onGridSlotClick(index) {
      playUiClick();
      const next = slotClick(bagSelection, index);
      bagSelection = next.selected;
      updatePicked();
      if (next.to !== null && opts.onSlotClick) opts.onSlotClick(next.from, next.to);
    }

    function updatePicked() {
      for (let i = 0; i < 36; i++) {
        bagScreen.gridCells[i].classList.toggle('picked', i === bagSelection);
        workbenchScreen.gridCells[i].classList.toggle('picked', i === bagSelection);
      }
    }

    function clearSelection() {
      bagSelection = null;
      updatePicked();
    }

    function buildScreen(el, titleText) {
      const screenPanel = document.createElement('div');
      screenPanel.className = 'panel';
      const screenTitle = document.createElement('h2');
      screenTitle.textContent = titleText;
      screenPanel.appendChild(screenTitle);
      const screenHint = document.createElement('p');
      screenHint.className = 'screen-hint';
      screenHint.textContent = 'Escape closes';
      screenPanel.appendChild(screenHint);
      const body = document.createElement('div');
      body.className = 'screen-body';
      screenPanel.appendChild(body);
      el.appendChild(screenPanel);

      const grid = document.createElement('div');
      grid.className = 'slot-grid';
      const gridCells = [];
      for (let i = 0; i < 36; i++) {
        const cell = document.createElement('div');
        cell.className = 'bag-slot' + (i < 9 ? ' hotbar-row' : '');
        cell.addEventListener('click', function () {
          onGridSlotClick(i);
        });
        grid.appendChild(cell);
        gridCells.push(cell);
      }
      body.appendChild(grid);

      const cardsEl = document.createElement('div');
      cardsEl.className = 'recipe-list';
      body.appendChild(cardsEl);
      return { gridCells: gridCells, cardsEl: cardsEl };
    }

    const bagScreen = buildScreen(bagEl, 'Bag');
    const workbenchScreen = buildScreen(workbenchEl, 'Workbench');

    function releasePointerLock() {
      if (typeof document.exitPointerLock === 'function') document.exitPointerLock();
    }

    function setBagOpen(open) {
      bagOpen = open;
      bagEl.hidden = !open;
      if (open) {
        releasePointerLock();
        renderScreens();
      } else {
        clearSelection();
      }
    }

    function setWorkbenchOpen(open) {
      workbenchOpen = open;
      workbenchEl.hidden = !open;
      if (open) {
        releasePointerLock();
        renderScreens();
      } else {
        clearSelection();
      }
    }

    function setInventory(next) {
      inv = next;
      renderHotbar();
      renderScreens();
      setSelected(ui.selected);
    }

    function healthColor(frac) {
      return 'hsl(' + Math.round(frac * 110) + ', 62%, 46%)';
    }

    function setHealth(health) {
      const frac = core.clamp(health / VX.items.MAX_HEALTH, 0, 1);
      healthFill.style.width = frac * 100 + '%';
      healthFill.style.backgroundColor = healthColor(frac);
      healthEl.hidden = false;
    }

    function setHarvestProgress(fraction) {
      if (fraction === null || fraction === undefined || fraction <= 0) {
        ringEl.hidden = true;
        return;
      }
      if (!ringArc) ringArc = ringEl.querySelector('.ring-arc');
      const frac = core.clamp(fraction, 0, 1);
      ringEl.hidden = false;
      ringArc.setAttribute('stroke-dasharray', RING_CIRCUMFERENCE * frac + ' ' + RING_CIRCUMFERENCE);
    }

    function setHurtFlash() {
      hurtEl.classList.remove('flash');
      void hurtEl.offsetWidth;
      hurtEl.classList.add('flash');
    }

    function showPickup(text) {
      pickupEl.textContent = text;
      pickupEl.hidden = false;
      if (pickupTimer !== null) clearTimeout(pickupTimer);
      pickupTimer = setTimeout(function () {
        pickupEl.hidden = true;
        pickupTimer = null;
      }, PICKUP_MS);
    }

    function showFell() {
      fellEl.hidden = false;
      if (fellTimer !== null) clearTimeout(fellTimer);
      fellTimer = setTimeout(function () {
        fellEl.hidden = true;
        fellTimer = null;
      }, FELL_MS);
    }

    function selectedName(index) {
      if (inv) {
        const slot = inv.slots[index];
        if (slot) {
          const item = VX.items.get(slot.item);
          if (item) return item.name;
        }
        return null;
      }
      return blocks.get(opts.hotbar[index]).name;
    }

    function setInfo(text) {
      info.textContent = text;
    }

    function setSelected(i) {
      const index = core.clamp(i, 0, cells.length - 1);
      for (let n = 0; n < cells.length; n++) {
        cells[n].classList.toggle('selected', n === index);
      }
      const name = selectedName(index);
      slotName.textContent = name === null ? '' : name;
      slotName.hidden = name === null;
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
        case 'KeyE':
          if (!e.repeat && opts.onBag) opts.onBag();
          break;
        case 'KeyV':
          if (!e.repeat && opts.onViewToggle) opts.onViewToggle();
          break;
        case 'KeyM':
          if (!e.repeat && opts.onSoundToggle) opts.onSoundToggle();
          break;
        case 'Escape':
          if (bagOpen) setBagOpen(false);
          if (workbenchOpen) setWorkbenchOpen(false);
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
        if (e.button === 0) {
          if (holdMode) {
            if (opts.onHoldStart) opts.onHoldStart();
            holdActive = true;
          } else {
            opts.onDig();
          }
        } else if (e.button === 2) {
          opts.onPlace();
        }
        return;
      }
      // Once the lock has worked, a click on the canvas asks for it again
      // instead of digging or dragging: free mouse-look returns, as in Minecraft.
      if (everLocked && tryPointerLock()) {
        swallowClick = true;
        return;
      }
      drag = { button: e.button, x: e.clientX, y: e.clientY, total: 0 };
      if (e.button === 0 && holdMode) {
        if (opts.onHoldStart) opts.onHoldStart();
        holdActive = true;
      }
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
      if (holdActive) {
        holdActive = false;
        if (opts.onHoldEnd) opts.onHoldEnd();
      }
      if (!drag) return;
      const held = drag;
      drag = null;
      if (held.total < 5) {
        if (held.button === 0) {
          if (!holdMode) opts.onDig();
        } else if (held.button === 2) {
          opts.onPlace();
        }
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
      setPlaying: setPlaying,
      setBagOpen: setBagOpen,
      setWorkbenchOpen: setWorkbenchOpen,
      setInventory: setInventory,
      setHealth: setHealth,
      setHarvestProgress: setHarvestProgress,
      setHurtFlash: setHurtFlash,
      showPickup: showPickup,
      showFell: showFell
    };

    setSelected(0);
    return ui;
  }

  VX.ui = { create: create };
  VX.ui.hotbarCells = hotbarCells;
  VX.ui.slotClick = slotClick;
  VX.ui.recipeCards = recipeCards;
})();