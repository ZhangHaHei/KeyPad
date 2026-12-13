const TouchpadView = {
  render(el, control, editing = false) {
    el.classList.add('touchpad');
    el.setAttribute('aria-label', control.label);
    el.innerHTML = '<div class="touchpad-surface"><svg class="touchpad-traces" aria-hidden="true"></svg><span class="touchpad-scroll" aria-hidden="true"></span></div>' +
      '<div class="touchpad-mouse-keys"><div class="touchpad-mouse-key" data-mouse-button="left" role="button" aria-label="鼠标左键"><span class="mouse-key-face">左键</span></div>' +
      '<div class="touchpad-mouse-key" data-mouse-button="right" role="button" aria-label="鼠标右键"><span class="mouse-key-face">右键</span></div></div>';
    el.classList.toggle('mouse-keys-hidden', !control.touchpad.showMouseButtons);
    if (editing) {
      const label = document.createElement('span');
      label.className = 'touchpad-editor-label'; label.textContent = control.label;
      el.querySelector('.touchpad-surface').append(label);
    }
  },

  attach(el, control, controller) {
    const config = control.touchpad;
    if (controller.mouseSupported === false) {
      const warning = document.createElement('span'); warning.className = 'touchpad-editor-label';
      warning.textContent = '当前连接不支持鼠标，请重新连接设备';
      el.querySelector('.touchpad-surface').append(warning);
      el.setAttribute('aria-disabled','true');
      return { buttons: 0, sync() {}, destroy() {} };
    }
    const surface = el.querySelector('.touchpad-surface');
    const svg = el.querySelector('.touchpad-traces');
    const holders = new Map();
    const trails = new Map();
    const token = controller.sessionId;
    let failed = false, destroyed = false, inFlight = false, timer = null, fade = null;
    const reportIntervalMs = 8;
    let lastSentAt = -Infinity;
    let pending = { dx: 0, dy: 0, wheel: 0, hWheel: 0 };
    let panelActive = false;
    const ns = 'http://www.w3.org/2000/svg';
    const request = (action, payload = {}) => token == null ? Promise.resolve({ result: 'ACCEPTED' }) : Bridge.call('touchpadInput', { sessionId: token, controlId: control.id, action, ...payload });
    function fail() {
      if (destroyed || failed) return;
      failed = true;
      interaction.cancel();
      for (const id of holders.keys()) request('up', { pointerId: id, button: holders.get(id) }).catch(() => {});
      holders.clear(); sync();
    }
    function send(action, payload) {
      return request(action, payload).then(result => {
        if (result.result === 'DISCONNECTED') fail();
        return result;
      }).catch(() => { fail(); });
    }
    function discardMotion() {
      clearTimeout(timer); timer = null; pending = { dx: 0, dy: 0, wheel: 0, hWheel: 0 };
    }
    function scheduleMotion() {
      if (destroyed || failed || inFlight || timer !== null || (!pending.dx && !pending.dy && !pending.wheel && !pending.hWheel)) return;
      const wait = Math.max(0, reportIntervalMs - (performance.now() - lastSentAt));
      if (wait === 0) flush();
      else timer = setTimeout(flush, wait);
    }
    function flush() {
      clearTimeout(timer); timer = null;
      if (destroyed || inFlight) return;
      if (!pending.dx && !pending.dy && !pending.wheel && !pending.hWheel) return;
      const motion = pending; pending = { dx: 0, dy: 0, wheel: 0, hWheel: 0 };
      inFlight = true; lastSentAt = performance.now();
      send('move', motion).finally(() => {
        inFlight = false;
        if (panelActive) scheduleMotion();
      });
    }
    function endMotion() {
      flush(); discardMotion();
      if (!failed) send('end');
    }
    function draw(state) {
      panelActive = state.points.length > 0;
      clearTimeout(fade);
      svg.classList.remove('releasing');
      svg.replaceChildren();
      const enabled = config.showTouchTrace && document.documentElement.classList.contains('soft-hardware');
      if (enabled) {
        const activeIds = new Set(state.points.map(point => point.id));
        for (const id of trails.keys()) if (!activeIds.has(id)) trails.delete(id);
        for (const point of state.points) {
          const trail = trails.get(point.id) || [];
          trail.push({ x: point.x, y: point.y });
          if (trail.length > 8) trail.shift();
          trails.set(point.id, trail);
          const line = document.createElementNS(ns, 'polyline');
          line.setAttribute('points', trail.map(p => `${p.x},${p.y}`).join(' '));
          line.setAttribute('fill', 'none'); line.setAttribute('stroke-width', '4');
          line.setAttribute('stroke-linecap', 'round'); line.setAttribute('stroke-linejoin', 'round');
          const ring = document.createElementNS(ns, 'circle');
          ring.setAttribute('cx', point.x); ring.setAttribute('cy', point.y); ring.setAttribute('r', '18');
          const dot = document.createElementNS(ns, 'circle');
          dot.setAttribute('cx', point.x); dot.setAttribute('cy', point.y); dot.setAttribute('r', '5'); dot.classList.add('touchpad-dot');
          svg.append(line, ring, dot);
        }
      }
      if (state.mode !== 'scrolling') el.removeAttribute('data-scroll');
      if (!panelActive) trails.clear();
      sync();
    }
    const interaction = TouchpadInteraction({ config, leftHeld: () => Boolean(controller.localMouseButtons() & 1),
      onMove(dx, dy, wheel, hWheel = 0) {
        // One bounded aggregate and one request in flight prevent stale movement queues.
        pending.dx = Math.max(-4096, Math.min(4096, pending.dx + dx));
        pending.dy = Math.max(-4096, Math.min(4096, pending.dy + dy));
        pending.wheel = Math.max(-127, Math.min(127, pending.wheel + wheel));
        pending.hWheel = Math.max(-127, Math.min(127, pending.hWheel + hWheel));
        if (wheel) el.dataset.scroll = wheel > 0 ? 'up' : 'down';
        else if (hWheel) el.dataset.scroll = hWheel > 0 ? 'right' : 'left';
        scheduleMotion();
      },
      onTap(button) { flush(); discardMotion(); send('tap', { button }); },
      onDragStart(id) {
        flush(); discardMotion(); holders.set(id, 'left'); controller.updateMouseVisuals();
        send('dragDown', { pointerId: id, button: 'left' }).then(result => {
          if (result && result.result !== 'ACCEPTED') interaction.cancel();
        });
      },
      onDragEnd(id) {
        if (!holders.has(id)) return;
        flush(); discardMotion(); holders.delete(id); send('up', { pointerId: id, button: 'left' }); controller.updateMouseVisuals();
      },
      onAction(binding, count) { flush(); discardMotion(); send('gesture', { binding, count }); },
      onEnd: endMotion,
      onState: draw,
    });
    function local(event) {
      const r = surface.getBoundingClientRect();
      return [event.clientX - r.left - surface.clientLeft, event.clientY - r.top - surface.clientTop];
    }
    surface.addEventListener('pointerdown', event => {
      if (destroyed || failed || event.button !== 0) return;
      event.preventDefault(); event.stopPropagation();
      surface.setPointerCapture(event.pointerId);
      interaction.down(event.pointerId, ...local(event));
    });
    surface.addEventListener('pointermove', event => interaction.move(event.pointerId, ...local(event)));
    function finishPanel(event) {
      const previous = svg.cloneNode(true);
      interaction.up(event.pointerId, ...local(event), event.type !== 'pointerup');
      if (!panelActive && event.type === 'pointerup' && previous.childNodes.length) {
        svg.replaceChildren(...previous.childNodes); svg.classList.add('releasing');
        fade = setTimeout(() => svg.replaceChildren(), 180);
      }
    }
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) surface.addEventListener(type, finishPanel);
    for (const button of el.querySelectorAll('.touchpad-mouse-key')) {
      const name = button.dataset.mouseButton;
      const press = pointerId => {
        if (destroyed || failed) return;
        flush(); discardMotion(); holders.set(pointerId, name); controller.updateMouseVisuals();
        send('down', { pointerId, button: name }).then(result => {
          if (result && result.result !== 'ACCEPTED') { holders.delete(pointerId); controller.updateMouseVisuals(); }
        });
      };
      const release = pointerId => {
        if (!holders.delete(pointerId)) return;
        flush(); discardMotion(); send('up', { pointerId, button: name }); controller.updateMouseVisuals();
      };
      bindControlActivation(button, press, release);
      button.addEventListener('pointerdown', event => {
        if (destroyed || failed || event.button !== 0) return;
        event.preventDefault(); event.stopPropagation(); button.setPointerCapture(event.pointerId);
        press(event.pointerId);
      });
      for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
        button.addEventListener(type, event => release(event.pointerId));
    }
    function sync() {
      const bits = controller.localMouseButtons();
      el.classList.toggle('touchpad-dragging', Boolean(bits & 1) && panelActive);
      for (const key of el.querySelectorAll('.touchpad-mouse-key')) {
        const down = Boolean(bits & (key.dataset.mouseButton === 'left' ? 1 : 2));
        key.classList.toggle('mouse-down', down); key.setAttribute('aria-pressed', String(down));
      }
    }
    return {
      get buttons() { return [...holders.values()].reduce((bits, button) => bits | (button === 'left' ? 1 : 2), 0); },
      sync,
      destroy() {
        if (destroyed) return;
        destroyed = true; discardMotion(); interaction.cancel(); clearTimeout(fade); svg.replaceChildren();
        for (const [id, button] of holders) request('up', { pointerId: id, button }).catch(() => {});
        holders.clear(); el.classList.remove('touchpad-dragging'); el.removeAttribute('data-scroll');
        for (const key of el.querySelectorAll('.touchpad-mouse-key')) { key.classList.remove('mouse-down'); key.setAttribute('aria-pressed','false'); }
      },
    };
  },
};
