// Only explicit actions grant control. Polling and focus changes may revoke it.
const ControlState = {
  connectionId: 0,
  host: '',
  lastHost: '',
  macro: null,

  init() {
    // Pointer handlers own these surfaces. WebView can still vibrate on long
    // press even if pointerdown or contextmenu was cancelled. Stop the native
    // gesture at touchstart without blocking clicks or selection elsewhere.
    const suppressLongPress = event => {
      if (event.cancelable) event.preventDefault();
    };
    for (const id of ['pad', 'dock-entrance', 'dock-corner', 'dock-close']) {
      document.getElementById(id).addEventListener('touchstart', suppressLongPress, { passive: false });
    }

    const action = document.getElementById('control-action');
    bindConnectionAction(action, () => action.dataset.task + ':' + this.connectionId, async () => {
      if (Controller.entering || ControlDock.phase !== 'controlling' || ControlDock.temporary || Modal.top()) return;
      const task = action.dataset.task;
      if (task === 'start') {
        if (this.connectionId) await Controller.start(this.connectionId);
      } else if (task === 'stop') {
        const sessionId = Controller.sessionId;
        if (this.macro && sessionId != null) {
          try { await Bridge.call('stopMacro', { sessionId }); }
          catch (e) { window.showAppMessage('未能停止，请打开控制舱暂停输入'); }
        }
      } else {
        await ControlDock.open();
        if (ControlDock.phase !== 'open') return;
        if (task === 'edit') await ControlDock.manage('edit');
        if (task === 'connect') openConnection();
      }
    });
  },

  showPreviewTip() {
    if (!Controller.previewOnly || !Controller.hasMappings || this.connectionId ||
        ControlDock.settings.dockEntryVisible === false) return;
    try {
      const quick = ControlDock.settings.quick;
      const key = quick?.target ? 'quickTipSeen' : 'dockTipSeen';
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, '1');
    } catch { return; }
    const tip = document.getElementById('control-tip');
    const q = ControlDock.settings.quick;
    tip.textContent = q?.target && (q.tap || q.hold)
      ? [q.tap && '轻点切换', '双击选布局', q.hold && '按住临时用', '内滑开舱'].filter(Boolean).join(' · ')
      : '轻点开舱 · 双击选布局';
    tip.hidden = false;
    setTimeout(() => { tip.hidden = true; }, 5500);
  },

  connectionChanged(id, host, state) {
    if (this.connectionId === id && this.host === host && this.state === state) return;
    if (this.connectionId !== id && typeof ControlDock !== 'undefined' && ControlDock.temporary)
      ControlDock.handleGesture.cancel();
    this.connectionId = id;
    this.host = host;
    this.state = state;
    if (host) this.lastHost = host;
    if (Controller.approvedConnection && Controller.approvedConnection !== id) {
      Controller.approvedConnection = 0;
      if (Controller.sessionId != null) Controller.suspend();
    }
    this.render();
  },

  progress(step, total) {
    this.macro = step ? {step, total} : null;
    this.render();
  },

  render() {
    if (document.getElementById('controller').hidden) return;
    const banner = document.getElementById('control-notice');
    const state = document.getElementById('control-state');
    const action = document.getElementById('control-action');
    let text, label, task;
    if (!Controller.hasMappings) {
      text = '当前方向还没有可用的控件';
      label = '配置控件'; task = 'edit';
    } else if (this.macro) {
      text = '顺序宏 · ' + this.macro.step + ' / ' + this.macro.total;
      label = '停止'; task = 'stop';
    } else if (Controller.previewOnly || Controller.sessionId == null) {
      if (this.connectionId) {
        text = (Controller.previewOnly ? '仅预览' : '输入已暂停') + ' · ' + this.host;
        label = '开始控制'; task = 'start';
      } else if (Controller.previewOnly) {
        text = '仅预览 · 不发送';
        label = '控制舱'; task = 'dock';
      } else {
        text = this.state === 'CONNECTING' ? '正在重新连接…' :
          (this.lastHost ? '已断开 · ' + this.lastHost : '连接已断开');
        label = '查看连接'; task = 'connect';
      }
    }
    banner.hidden = !text;
    if (task !== 'dock') document.getElementById('control-tip').hidden = true;
    if (!text) return;
    state.textContent = text;
    if (action.textContent !== label) action.textContent = label;
    action.dataset.task = task;
    action.hidden = Boolean(ControlDock.temporary);
    action.setAttribute('aria-label', task === 'start' ? '开始控制 ' + this.host : label);
    // Do not move the user's keys. Choose the less occupied edge opposite the handle.
    const edge = document.getElementById('dock-entrance').dataset.edge;
    const keys = Controller.buttons || [];
    const occupied = top => keys.reduce((n, b) =>
      n + ((top ? b.y : 1 - b.y - b.height) < .12 ? b.width : 0), 0);
    // With equal occupancy, keep the touchpad's bottom mouse buttons clear.
    const preferTop = keys.some(b => b.kind === 'touchpad' && b.touchpad?.showMouseButtons);
    const top = occupied(true), bottom = occupied(false);
    banner.classList.toggle('at-top', edge === 'bottom' ||
      (edge !== 'top' && (top < bottom || (preferTop && top === bottom))));
  },
};

// The target host and the action can change between pressing and releasing a button.
function bindConnectionAction(button, intent, activate) {
  let pressed;
  button.addEventListener('pointerdown', () => { pressed = intent(); });
  button.addEventListener('keydown', e => {
    if (!e.repeat && (e.key === 'Enter' || e.key === ' ')) pressed = intent();
    if (e.repeat && e.key === 'Enter') e.preventDefault();
  });
  button.addEventListener('pointercancel', () => { pressed = undefined; });
  button.addEventListener('click', () => {
    const original = pressed;
    pressed = undefined;
    if (original !== undefined && original !== intent()) return;
    return activate();
  });
}

// Keyboard events, accessibility clicks and touch must not generate duplicate presses.
// Use a separate positive ID range: native negative IDs are reserved for pulses.
let nextKeyboardPointer = 0x40000000;
function bindControlActivation(el, down, up) {
  const id = nextKeyboardPointer++;
  let held = null;
  const release = cancelled => {
    if (!held) return;
    held = null;
    up(id, cancelled);
  };
  el.tabIndex = 0;
  el.setAttribute('role', 'button');
  el.addEventListener('keydown', e => {
    if (e.key !== ' ' && e.key !== 'Enter') return;
    e.preventDefault();
    if (held || e.repeat) return;
    held = e.key;
    down(id);
  });
  el.addEventListener('keyup', e => {
    if (held !== e.key) return;
    e.preventDefault();
    release(false);
  });
  el.addEventListener('blur', () => release(true));
  el.addEventListener('click', e => {
    if (e.detail !== 0 || held || e.pointerType) return;
    down(id);
    up(id, false);
  });
}
