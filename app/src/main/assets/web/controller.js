// 控制器：渲染按键、处理指针事件、通过桥调用原生 KeyboardEngine。
const Controller = {
  sessionId: null,
  generation: 0,
  pointers: new Map(),

  async enter() {
    const generation = ++this.generation;
    try {
      const c = await Bridge.call('openController');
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
    const pad = document.getElementById('pad');
    pad.innerHTML = '';
    buttons.forEach(b => {
      const el = document.createElement('div');
      el.className = 'key';
      el.textContent = b.label;
      el.dataset.id = b.id;
      el.style.left = (b.x * 100) + '%';
      el.style.top = (b.y * 100) + '%';
      el.style.width = (b.width * 100) + '%';
      el.style.height = (b.height * 100) + '%';
      el.style.background = b.color;
      el.style.color = keyInk(b.color);
      el.style.borderRadius = (b.corner * 50) + '%';
      el.style.opacity = b.opacity;
      el.addEventListener('pointerdown', (e) => this.down(e, b.id));
      el.addEventListener('pointerup', (e) => this.up(e));
      el.addEventListener('pointercancel', (e) => this.up(e));
      el.addEventListener('lostpointercapture', (e) => this.up(e));
      pad.appendChild(el);
    });
  },

  down(e, buttonId) {
    if (this.sessionId == null || this.pointers.has(e.pointerId)) return;
    e.preventDefault();
    e.target.setPointerCapture(e.pointerId);
    e.target.classList.add('pressed');
    const sessionId = this.sessionId;
    this.pointers.set(e.pointerId, e.target);
    Bridge.call('pointerDown', { sessionId, pointerId: e.pointerId, buttonId }).then(r => {
      if (sessionId !== this.sessionId || !this.pointers.has(e.pointerId)) return;
      if (r.result !== 'ACCEPTED') this.up(e);
    });
  },

  up(e) {
    const key = this.pointers.get(e.pointerId);
    if (!key) return;
    this.pointers.delete(e.pointerId);
    if (![...this.pointers.values()].includes(key)) key.classList.remove('pressed');
    Bridge.call('pointerUp', { sessionId: this.sessionId, pointerId: e.pointerId });
  },

};
