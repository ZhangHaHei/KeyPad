// 控制器：渲染按键、处理指针事件、通过桥调用原生 KeyboardEngine。
const Controller = {
  sessionId: null,
  generation: 0,
  pointers: new Map(),
  feedbackTimers: new Map(),
  feedbackVersions: new WeakMap(),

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
    this.pointers.clear();
    this.clearGestureFeedback();
    const pad = document.getElementById('pad');
    pad.innerHTML = '';
    buttons.forEach(b => {
      const el = document.createElement('div');
      el.className = 'key';
      if (b.kind === 'gesture') {
        el.classList.add('gesture-zone');
        const name = document.createElement('span');
        name.textContent = b.label;
        const feedback = document.createElement('small');
        feedback.className = 'gesture-feedback';
        feedback.textContent = '↑ ↓ ← → 滑动后抬手';
        feedback.setAttribute('aria-live', 'polite');
        el.append(name, feedback);
      } else el.textContent = b.label;
      el.dataset.id = b.id;
      el.style.left = (b.x * 100) + '%';
      el.style.top = (b.y * 100) + '%';
      el.style.width = (b.width * 100) + '%';
      el.style.height = (b.height * 100) + '%';
      el.style.background = b.color;
      el.style.color = keyInk(b.color);
      el.style.borderRadius = (b.corner * 50) + '%';
      el.style.opacity = b.opacity;
      el.addEventListener('pointerdown', (e) => this.down(e, b, el));
      el.addEventListener('pointermove', (e) => this.move(e));
      el.addEventListener('pointerup', (e) => this.up(e));
      el.addEventListener('pointercancel', (e) => this.up(e));
      el.addEventListener('lostpointercapture', (e) => this.up(e));
      pad.appendChild(el);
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

  move(e) {
    const touch = this.pointers.get(e.pointerId);
    if (!touch || touch.button.kind !== 'gesture') return;
    const direction = this.direction(e.clientX - touch.x, e.clientY - touch.y);
    if (!direction) { this.showFeedback(touch.el, '↑ ↓ ← → 滑动后抬手'); return; }
    const key = touch.button.gestures?.[direction];
    const arrow = GestureDirections.find(item => item.name === direction).arrow;
    this.showFeedback(touch.el, arrow + ' ' + (key ? KeyPicker.label(key) : '未绑定'));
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
          const arrow = GestureDirections.find(item => item.name === result.direction)?.arrow || '';
          this.showFeedback(touch.el, arrow + ' ' + (result.label || KeyPicker.label(result.key)), true);
        } else this.showFeedback(touch.el, result.result === 'ROLLOVER_LIMIT' ? '已达同时按键上限' : '该方向未触发');
        this.resetFeedbackLater(touch.el);
      }).catch(() => {
        if (generation !== this.generation || !touch.el.isConnected ||
            this.feedbackVersions.get(touch.el) !== touch.feedbackVersion) return;
        this.showFeedback(touch.el, '手势发送失败');
        this.resetFeedbackLater(touch.el);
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
    this.showFeedback(el, '↑ ↓ ← → 滑动后抬手');
    el.classList.remove('tracking');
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
