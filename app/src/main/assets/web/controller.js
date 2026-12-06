// 控制器：渲染按键、处理指针事件、通过桥调用原生 KeyboardEngine。
const Controller = {
  sessionId: null,
  vibrate: false,

  async enter() {
    try {
      const c = await Bridge.call('openController');
      this.sessionId = c.sessionId;
      this.render(c.buttons);
      this.syncVibrate();
      document.getElementById('home').hidden = true;
      document.getElementById('controller').hidden = false;
    } catch (e) {
      openConnection();
      document.getElementById('status').textContent = '无法进入控制器：' + e.message;
    }
  },

  async syncVibrate() {
    const s = await Bridge.call('getStatus');
    this.vibrate = !!s.vibrate;
    document.getElementById('vibrate-toggle').textContent = this.vibrate ? '震动开' : '震动关';
  },

  toggleVibrate() {
    this.vibrate = !this.vibrate;
    Bridge.call('setVibrate', { enabled: this.vibrate });
    document.getElementById('vibrate-toggle').textContent = this.vibrate ? '震动开' : '震动关';
  },

  exit() {
    if (this.sessionId != null) Bridge.call('closeController');
    this.sessionId = null;
    document.getElementById('controller').hidden = true;
    document.getElementById('home').hidden = false;
    if (typeof refreshStatus === 'function') refreshStatus();
  },

  render(buttons) {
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
      pad.appendChild(el);
    });
  },

  down(e, buttonId) {
    e.preventDefault();
    e.target.setPointerCapture(e.pointerId);
    e.target.classList.add('pressed');
    Bridge.call('pointerDown', { sessionId: this.sessionId, pointerId: e.pointerId, buttonId });
  },

  up(e) {
    e.target.classList.remove('pressed');
    Bridge.call('pointerUp', { sessionId: this.sessionId, pointerId: e.pointerId });
  },

  releaseAll() {
    Bridge.call('releaseAll', { sessionId: this.sessionId });
    document.querySelectorAll('#pad .key.pressed').forEach(el => el.classList.remove('pressed'));
  },
};

document.getElementById('release-all').addEventListener('click', () => Controller.releaseAll());
document.getElementById('vibrate-toggle').addEventListener('click', () => Controller.toggleVibrate());
document.getElementById('exit-controller').addEventListener('click', () => Controller.exit());
