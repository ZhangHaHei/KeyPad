// Coordinates are local CSS pixels in an unscaled SVG, just like pointer events.
const GestureTrace = {
  start(el, event) {
    if (!document.documentElement.classList.contains('soft-hardware')) return null;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.classList.add('gesture-trace');
    svg.setAttribute('aria-hidden', 'true');
    svg.innerHTML = '<line stroke-width="6" stroke-linecap="round"/><g><circle r="20" fill-opacity=".22" stroke-width="1.2"/><circle r="6"/></g>';
    el.append(svg);
    const rect = svg.getBoundingClientRect();
    const trace = { svg, rect, line: svg.firstElementChild, tip: svg.lastElementChild };
    this.move(trace, event);
    trace.line.setAttribute('x1', trace.line.getAttribute('x2'));
    trace.line.setAttribute('y1', trace.line.getAttribute('y2'));
    return trace;
  },

  move(trace, event) {
    if (!trace) return;
    const { rect, line, tip } = trace;
    const x = Math.max(0, Math.min(rect.width, event.clientX - rect.left));
    const y = Math.max(0, Math.min(rect.height, event.clientY - rect.top));
    line.setAttribute('x2', x);
    line.setAttribute('y2', y);
    tip.setAttribute('transform', `translate(${x} ${y})`);
  },

  end(trace, event) {
    if (!trace) return;
    if (event.type !== 'pointerup') { trace.svg.remove(); return; }
    this.move(trace, event);
    trace.svg.classList.add('releasing');
    setTimeout(() => trace.svg.remove(), 180);
  },
};

// 控制器：渲染按键、处理指针事件、通过桥调用原生 KeyboardEngine。
const Controller = {
  sessionId: null,
  generation: 0,
  pointers: new Map(),
  feedbackTimers: new Map(),
  feedbackVersions: new WeakMap(),
  sliderControls: new Set(),
  touchpadControls: new Set(),

  previewOnly: true,
  approvedConnection: 0,
  hasMappings: false,

  start(connectionId) {
    if (!connectionId || this.entering) return;
    this.previewOnly = false;
    this.approvedConnection = connectionId;
    return this.enter();
  },

  preview() {
    if (this.entering) return;
    this.previewOnly = true;
    this.approvedConnection = 0;
    return this.enter();
  },

  // Capture the mode with each input; deferred callbacks must never consult a later session.
  input(type, payload, local = { result: 'ACCEPTED' }) {
    return payload.sessionId == null ? Promise.resolve(local) : Bridge.call(type, payload);
  },

  async enter({ paused = false, quick = '', target } = {}) {
    this.suspend();
    this.entering = true;
    const generation = ++this.generation;
    try {
      const preview = this.previewOnly;
      const connectionId = this.approvedConnection;
      const [c, settings] = await Promise.all([
        Bridge.call('openController', { paused, preview, connectionId, quick, target }),
        quick ? ControlDock.settings : Bridge.call('getSettings'),
        quick ? null : KeyPicker.load().catch(() => []),
      ]);
      if (generation !== this.generation) return;
      this.sessionId = preview || paused || !connectionId || this.approvedConnection !== connectionId ? null : c.sessionId;
      this.hasMappings = c.hasMappings;
      this.buttons = c.buttons;
      this.mouseSupported = preview || c.mouseSupported !== false;
      this.layoutId = c.layoutId; this.layoutName = c.layoutName;
      ControlDock.configure(c.quick ? {...settings,quick:c.quick} : settings);
      const fade = quick && QuickSwitch.capture();
      this.render(c.buttons);
      if (quick) QuickSwitch.present(fade, c.layoutName, quick);
      document.getElementById('home-warning').hidden = true;
      document.getElementById('home').hidden = true;
      document.getElementById('controller').hidden = false;
      document.getElementById('pad').inert = paused || (!preview && this.sessionId == null);
      ControlDock.entered(c, paused);
      ControlState.render();
      if (!paused && !quick) ControlState.showPreviewTip();
      return true;
    } catch (e) {
      if (generation !== this.generation) return;
      if (quick) {
        ControlDock.handleGesture?.cancel(false);
        const restored = await this.enter();
        if (restored) ControlDock.handleMessage('快切失败：' + e.message);
        return false;
      }
      ControlDock.reset();
      this.suspend();
      Bridge.call('closeController').catch(() => {});
      document.getElementById('controller').hidden = true;
      document.getElementById('home').hidden = false;
      const warning = document.getElementById('home-warning');
      warning.textContent = '无法进入控制器：' + e.message;
      warning.hidden = false;
      return false;
    } finally { if (generation === this.generation) this.entering = false; }
  },

  suspend() {
    ControlDock.handleGesture?.cancelTap?.();
    if (typeof QuickSwitch !== 'undefined') QuickSwitch.cleanup();
    this.generation++;
    this.entering = false;
    ControlState.macro = null;
    document.getElementById('control-tip').hidden = true;
    document.getElementById('pad').inert = true;
    this.destroyTouchpads();
    this.destroySliderControls();
    this.sessionId = null;
    this.pointers.clear();
    this.clearGestureFeedback();
    document.querySelectorAll('#pad .key.pressed').forEach(el => el.classList.remove('pressed'));
  },

  async exit() {
    ControlDock.reset();
    this.suspend();
    this.previewOnly = true;
    this.approvedConnection = 0;
    await Bridge.call('closeController');
    document.getElementById('controller').hidden = true;
    document.getElementById('home').hidden = false;
    if (typeof refreshStatus === 'function') refreshStatus();
  },

  render(buttons) {
    this.destroyTouchpads();
    this.destroySliderControls();
    this.pointers.clear();
    this.clearGestureFeedback();
    const pad = document.getElementById('pad');
    pad.innerHTML = '';
    buttons.forEach(b => {
      const el = document.createElement('div');
      el.className = 'key';
      if (b.kind === 'gesture') {
        el.classList.add('gesture-zone');
        el.setAttribute('aria-label', b.label);
        const feedback = document.createElement('small');
        feedback.className = 'gesture-feedback';
        feedback.setAttribute('aria-live', 'polite');
        el.append(feedback);
        el.addEventListener('pointermove', event => {
          const touch = this.pointers.get(event.pointerId);
          if (touch?.el !== el) return;
          GestureTrace.move(touch.trace, event);
          if (!touch.trace || this.feedbackVersions.get(el) !== touch.feedbackVersion) return;
          const direction = this.direction(event.clientX - touch.x, event.clientY - touch.y);
          this.setGestureDirection(el, b.gestures?.[direction] ? direction : null);
        });
      } else if (b.kind === 'touchpad') TouchpadView.render(el, b);
      else if (b.kind === 'relative_slider') SliderView.render(el, b);
      else {
        const face = document.createElement('span');
        face.className = 'key-surface';
        face.textContent = b.label;
        el.append(face);
        const detail = b.kind === 'chord' ? TouchpadSettings.label(b.actions[0].action) :
          b.kind === 'macro' ? '顺序宏' : EditorHelpers.binding(b.key, KeyPicker.label(b.key));
        // A symbol alone (e.g. ↑) may be skipped under some speech settings.
        el.setAttribute('aria-label', detail === b.label || detail.startsWith(b.label + ' ') ?
          detail : b.label + '，' + detail);
        const localEvent = (pointerId, type) => ({pointerId, type, keyboard: true, clientX: 0, clientY: 0});
        bindControlActivation(el,
          id => this.down(localEvent(id, 'pointerdown'), b, el),
          (id, cancel) => this.up(localEvent(id, cancel ? 'pointercancel' : 'pointerup')));
      }
      el.dataset.id = b.id;
      el.style.left = (b.x * 100) + '%';
      el.style.top = (b.y * 100) + '%';
      el.style.width = (b.width * 100) + '%';
      el.style.height = (b.height * 100) + '%';
      ControlStyle.apply(el, b);
      if (b.kind === 'touchpad') this.touchpadControls.add(TouchpadView.attach(el, b, this));
      else if (b.kind === 'relative_slider') this.attachSlider(el, b);
      else {
        el.addEventListener('pointerdown', (e) => this.down(e, b, el));
        el.addEventListener('pointerup', (e) => this.up(e));
        el.addEventListener('pointercancel', (e) => this.up(e));
        el.addEventListener('lostpointercapture', (e) => this.up(e));
      }
      pad.appendChild(el);
    });
  },

  localMouseButtons() {
    let bits = 0;
    for (const pointer of this.pointers.values()) {
      if (pointer.button.key === 'MOUSE_LEFT') bits |= 1;
      if (pointer.button.key === 'MOUSE_RIGHT') bits |= 2;
    }
    for (const pad of this.touchpadControls) bits |= pad.buttons;
    return bits;
  },
  updateMouseVisuals() { for (const pad of this.touchpadControls) pad.sync(); },
  destroyTouchpads() {
    for (const pad of this.touchpadControls) pad.destroy();
    this.touchpadControls.clear();
  },

  destroySliderControls() {
    for (const destroy of this.sliderControls) destroy();
    this.sliderControls.clear();
  },

  attachSlider(el, button) {
    let active = null;
    let epoch = 0;
    let resetTimer = null;
    const generation = this.generation;
    const reset = () => {
      clearTimeout(resetTimer);
      resetTimer = null;
      el.classList.remove('slider-triggered');
      for (const zone of el.querySelectorAll('.slider-zone')) zone.classList.remove('slider-active');
      el.querySelector('.slider-feedback').textContent = '';
    };
    const end = (cancelled = true) => {
      if (!active) return;
      const request = active;
      active = null;
      this.input('sliderEnd', { ...request, cancelled }).catch(() => {});
    };
    const interaction = RelativeSliderInteraction({
      axis: button.slider.axis, step: button.slider.step, invert: button.slider.invert,
      onStep: (action, count) => {
        if (!active || generation !== this.generation) return;
        const operation = epoch;
        this.input('sliderStep', { ...active, action, count }, { accepted: button.slider[action] ? count : 0 }).then(result => {
          if (operation !== epoch || generation !== this.generation || !el.isConnected) return;
          if (result.result === 'DISCONNECTED') {
            interaction.stop(); end(); reset(); return;
          }
          if (!(result.accepted > 0)) return;
          reset();
          el.classList.add('slider-triggered');
          for (const zone of el.querySelectorAll('.slider-zone')) {
            zone.classList.toggle('slider-active', zone.dataset.action === action);
          }
          el.querySelector('.slider-feedback').textContent = SliderView.symbol(button.slider, action);
          resetTimer = setTimeout(() => { if (operation === epoch) reset(); }, 160);
        }).catch(() => {
          if (operation !== epoch || generation !== this.generation) return;
          interaction.stop(); end(); reset();
        });
      },
    });
    el.addEventListener('pointerdown', event => {
      if (active || (!this.previewOnly && this.sessionId == null) || event.button !== 0) return;
      const rect = el.getBoundingClientRect();
      if (!interaction.pointerDown(event.pointerId, event.clientX, event.clientY, rect)) return;
      event.preventDefault();
      el.setPointerCapture(event.pointerId);
      epoch++;
      reset();
      const operation = epoch;
      const request = { sessionId: this.sessionId, controlId: button.id, pointerId: event.pointerId };
      active = request;
      this.input('sliderBegin', request).then(result => {
        if (operation !== epoch || generation !== this.generation) return;
        if (result.result !== 'ACCEPTED') { interaction.stop(); end(); reset(); }
      }).catch(() => {
        if (operation !== epoch || generation !== this.generation) return;
        interaction.stop(); end(); reset();
      });
    });
    el.addEventListener('pointermove', event => interaction.pointerMove(event.pointerId, event.clientX, event.clientY));
    const finish = event => {
      if (!active || active.pointerId !== event.pointerId) return;
      if (event.type === 'pointerup') interaction.pointerUp(event.pointerId, event.clientX, event.clientY);
      else {
        epoch++;
        interaction.pointerCancel(event.pointerId);
        reset();
      }
      end(event.type !== 'pointerup');
    };
    for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(event, finish);
    this.sliderControls.add(() => {
      epoch++;
      interaction.destroy();
      end();
      reset();
    });
  },

  down(e, button, el) {
    if ((!this.previewOnly && this.sessionId == null) || this.pointers.has(e.pointerId)) return;
    if (!e.keyboard) {
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
    }
    const sessionId = this.sessionId;
    const feedbackVersion = (this.feedbackVersions.get(el) || 0) + 1;
    this.feedbackVersions.set(el, feedbackVersion);
    const touch = { el, button, x: e.clientX, y: e.clientY, sessionId, feedbackVersion };
    this.pointers.set(e.pointerId, touch);
    this.updateMouseVisuals();
    if (button.kind === 'gesture') {
      el.querySelectorAll('.gesture-trace.releasing').forEach(trace => trace.remove());
      this.clearFeedback(el);
      touch.trace = GestureTrace.start(el, e);
      el.classList.add('tracking');
      return;
    }
    el.classList.add('pressed');
    if (button.kind === 'macro') return;
    this.input('pointerDown', { sessionId, pointerId: e.pointerId, buttonId: button.id }).then(r => {
      if (this.pointers.get(e.pointerId) !== touch) return;
      if (r.result !== 'ACCEPTED') this.up(e);
    }).catch(() => {
      if (this.pointers.get(e.pointerId) === touch) this.up(e);
    });
  },

  direction(dx, dy) {
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 24) return null;
    if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? 'right' : 'left';
    return dy >= 0 ? 'down' : 'up';
  },

  up(e) {
    const touch = this.pointers.get(e.pointerId);
    if (!touch) return;
    this.pointers.delete(e.pointerId);
    this.updateMouseVisuals();
    const stillTouched = [...this.pointers.values()].some(pointer => pointer.el === touch.el);
    if (touch.button.kind === 'gesture') {
      GestureTrace.end(touch.trace, e);
      if (!stillTouched) touch.el.classList.remove('tracking');
      if (this.feedbackVersions.get(touch.el) === touch.feedbackVersion) this.setGestureDirection(touch.el, null);
      const dx = e.clientX - touch.x;
      const dy = e.clientY - touch.y;
      if (e.type !== 'pointerup' || touch.sessionId !== this.sessionId || !this.direction(dx, dy)) {
        if (!stillTouched) this.clearFeedback(touch.el);
        return;
      }
      const generation = this.generation;
      const direction = this.direction(dx, dy);
      const key = touch.button.gestures?.[direction];
      this.input('gestureInput', { sessionId: touch.sessionId, regionId: touch.button.id, dx, dy },
        { result: key ? 'ACCEPTED' : 'IGNORED', direction, key }).then(result => {
        if (generation !== this.generation || !touch.el.isConnected ||
            this.feedbackVersions.get(touch.el) !== touch.feedbackVersion) return;
        if (result.result === 'ACCEPTED') {
          this.setGestureDirection(touch.el, result.direction);
          this.showFeedback(touch.el, result.label || KeyPicker.label(result.key), true);
        } else this.clearFeedback(touch.el);
        this.resetFeedbackLater(touch.el);
      }).catch(() => {
        if (generation !== this.generation || !touch.el.isConnected ||
            this.feedbackVersions.get(touch.el) !== touch.feedbackVersion) return;
        this.clearFeedback(touch.el);
      });
      return;
    }
    if (!stillTouched) touch.el.classList.remove('pressed');
    if (touch.button.kind === 'macro') {
      if (e.type === 'pointerup' && touch.sessionId === this.sessionId && Math.hypot(e.clientX-touch.x,e.clientY-touch.y)<=12)
        this.input('macroInput', { sessionId: touch.sessionId, buttonId: touch.button.id })
          .then(r => { if (r.result !== 'ACCEPTED') window.showAppMessage('顺序宏未启动，请检查连接'); })
          .catch(() => window.showAppMessage('顺序宏未启动，请检查连接'));
      return;
    }
    this.input('pointerUp', { sessionId: touch.sessionId, pointerId: e.pointerId }).catch(() => {
      if (touch.sessionId === this.sessionId) ControlDock.open();
    });
  },

  showFeedback(el, message, accepted = false) {
    clearTimeout(this.feedbackTimers.get(el));
    this.feedbackTimers.delete(el);
    el.classList.toggle('gesture-accepted', accepted);
    el.querySelector('.gesture-feedback').textContent = message;
  },

  clearFeedback(el) {
    this.setGestureDirection(el, null);
    this.showFeedback(el, '');
  },

  setGestureDirection(el, direction) {
    if (el.dataset.direction === (direction || undefined)) return;
    if (direction) {
      el.dataset.direction = direction;
    } else {
      delete el.dataset.direction;
    }
  },

  resetFeedbackLater(el) {
    this.feedbackTimers.set(el, setTimeout(() => {
      this.feedbackTimers.delete(el);
      if (el.isConnected && ![...this.pointers.values()].some(pointer => pointer.el === el)) this.clearFeedback(el);
    }, 650));
  },

  clearGestureFeedback() {
    for (const timer of this.feedbackTimers.values()) clearTimeout(timer);
    this.feedbackTimers.clear();
    document.querySelectorAll('#pad .gesture-zone').forEach(el => {
      el.classList.remove('tracking');
      el.querySelectorAll('.gesture-trace').forEach(trace => trace.remove());
      this.clearFeedback(el);
    });
  },
};
