// 控制器：渲染按键、处理指针事件、通过桥调用原生 KeyboardEngine。
const Controller = {
  sessionId: null,
  generation: 0,
  pointers: new Map(),
  feedbackTimers: new Map(),
  feedbackVersions: new WeakMap(),
  sliderControls: new Set(),

  async enter() {
    const generation = ++this.generation;
    try {
      const [c] = await Promise.all([Bridge.call('openController'), KeyPicker.load().catch(() => [])]);
      if (generation !== this.generation) return;
      this.sessionId = c.sessionId;
      this.render(c.buttons);
      document.getElementById('home').hidden = true;
      document.getElementById('controller').hidden = false;
    } catch (e) {
      if (generation !== this.generation) return;
      document.getElementById('controller').hidden = true;
      document.getElementById('home').hidden = false;
      openConnection();
      document.getElementById('status').textContent = '无法进入控制器：' + e.message;
    }
  },

  suspend() {
    this.generation++;
    this.destroySliderControls();
    this.sessionId = null;
    this.pointers.clear();
    this.clearGestureFeedback();
    document.querySelectorAll('#pad .key.pressed').forEach(el => el.classList.remove('pressed'));
  },

  async exit() {
    this.suspend();
    await Bridge.call('closeController');
    document.getElementById('controller').hidden = true;
    document.getElementById('home').hidden = false;
    if (typeof refreshStatus === 'function') refreshStatus();
  },

  render(buttons) {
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
      } else if (b.kind === 'relative_slider') SliderView.render(el, b);
      else {
        const face = document.createElement('span');
        face.className = 'key-surface';
        face.textContent = b.label;
        el.append(face);
      }
      if (b.kind === 'gesture') {
        for (const name of ['touch-tail', 'touch-halo']) {
          const mark = document.createElement('i'); mark.className = name;
          mark.setAttribute('aria-hidden', 'true'); el.append(mark);
        }
        el.addEventListener('pointermove', event => {
          if (this.pointers.has(event.pointerId)) this.trackTouch(el, event);
        });
      }
      el.dataset.id = b.id;
      el.style.left = (b.x * 100) + '%';
      el.style.top = (b.y * 100) + '%';
      el.style.width = (b.width * 100) + '%';
      el.style.height = (b.height * 100) + '%';
      el.style.background = b.color;
      el.style.color = keyInk(b.color);
      el.style.borderRadius = (b.corner * 50) + '%';
      el.style.opacity = b.opacity;
      if (b.kind === 'relative_slider') this.attachSlider(el, b);
      else {
        el.addEventListener('pointerdown', (e) => this.down(e, b, el));
        el.addEventListener('pointerup', (e) => this.up(e));
        el.addEventListener('pointercancel', (e) => this.up(e));
        el.addEventListener('lostpointercapture', (e) => this.up(e));
      }
      pad.appendChild(el);
    });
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
      Bridge.call('sliderEnd', { ...request, cancelled }).catch(() => {});
    };
    const interaction = RelativeSliderInteraction({
      axis: button.slider.axis, step: button.slider.step, invert: button.slider.invert,
      onStep: (action, count) => {
        if (!active || generation !== this.generation) return;
        const operation = epoch;
        Bridge.call('sliderStep', { ...active, action, count }).then(result => {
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
          el.querySelector('.slider-feedback').textContent = result.label || KeyPicker.label(button.slider[action]);
          resetTimer = setTimeout(() => { if (operation === epoch) reset(); }, 180);
        }).catch(() => {
          if (operation !== epoch || generation !== this.generation) return;
          interaction.stop(); end(); reset();
        });
      },
    });
    el.addEventListener('pointerdown', event => {
      if (active || this.sessionId == null || event.button !== 0) return;
      const rect = el.getBoundingClientRect();
      if (!interaction.pointerDown(event.pointerId, event.clientX, event.clientY, rect)) return;
      event.preventDefault();
      el.setPointerCapture(event.pointerId);
      epoch++;
      reset();
      const operation = epoch;
      const request = { sessionId: this.sessionId, controlId: button.id, pointerId: event.pointerId };
      active = request;
      Bridge.call('sliderBegin', request).then(result => {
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
    if (this.sessionId == null || this.pointers.has(e.pointerId)) return;
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    const sessionId = this.sessionId;
    const feedbackVersion = (this.feedbackVersions.get(el) || 0) + 1;
    this.feedbackVersions.set(el, feedbackVersion);
    this.pointers.set(e.pointerId, { el, button, x: e.clientX, y: e.clientY, sessionId, feedbackVersion });
    if (button.kind === 'gesture') {
      this.trackTouch(el, e);
      this.clearFeedback(el);
      el.classList.add('tracking');
      return;
    }
    el.classList.add('pressed');
    Bridge.call('pointerDown', { sessionId, pointerId: e.pointerId, buttonId: button.id }).then(r => {
      if (sessionId !== this.sessionId || !this.pointers.has(e.pointerId)) return;
      if (r.result !== 'ACCEPTED') this.up(e);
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
    const stillTouched = [...this.pointers.values()].some(pointer => pointer.el === touch.el);
    if (touch.button.kind === 'gesture') {
      if (!stillTouched) touch.el.classList.remove('tracking');
      const dx = e.clientX - touch.x;
      const dy = e.clientY - touch.y;
      if (e.type !== 'pointerup' || touch.sessionId !== this.sessionId || !this.direction(dx, dy)) {
        if (!stillTouched) this.clearFeedback(touch.el);
        return;
      }
      const generation = this.generation;
      Bridge.call('gestureInput', { sessionId: touch.sessionId, regionId: touch.button.id, dx, dy }).then(result => {
        if (generation !== this.generation || !touch.el.isConnected ||
            this.feedbackVersions.get(touch.el) !== touch.feedbackVersion) return;
        if (result.result === 'ACCEPTED') {
          touch.el.dataset.directionSymbol = { up: '↑', down: '↓', left: '←', right: '→' }[this.direction(dx, dy)];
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
    Bridge.call('pointerUp', { sessionId: touch.sessionId, pointerId: e.pointerId });
  },

  showFeedback(el, message, accepted = false) {
    clearTimeout(this.feedbackTimers.get(el));
    this.feedbackTimers.delete(el);
    el.classList.toggle('gesture-accepted', accepted);
    el.querySelector('.gesture-feedback').textContent = message;
  },

  clearFeedback(el) {
    delete el.dataset.directionSymbol;
    this.showFeedback(el, '');
    el.classList.remove('tracking');
  },

  trackTouch(el, event) {
    const rect = el.getBoundingClientRect();
    el.style.setProperty('--tail-x', el.style.getPropertyValue('--touch-x') || (event.clientX - rect.left) + 'px');
    el.style.setProperty('--tail-y', el.style.getPropertyValue('--touch-y') || (event.clientY - rect.top) + 'px');
    el.style.setProperty('--touch-x', (event.clientX - rect.left) + 'px');
    el.style.setProperty('--touch-y', (event.clientY - rect.top) + 'px');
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
    document.querySelectorAll('#pad .gesture-zone').forEach(el => this.clearFeedback(el));
  },
};
