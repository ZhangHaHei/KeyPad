let pollTimer = null;
let connectionState = '';
let currentHasMappings = false;
let currentConnectionId = 0;
let currentHost = '';
let messageTimer;
window.showAppMessage = (text, duration = 3600) => {
  const el = document.getElementById('app-message');
  clearTimeout(messageTimer);
  el.hidden = !text;
  el.textContent = text;
  if (text) messageTimer = setTimeout(() => { el.hidden = true; }, duration);
};
let statusRequest = 0;
const Modal = {
  stack: [],
  open(id) {
    const el = document.getElementById(id);
    this.stack = this.stack.filter(entry => entry.id !== id);
    this.stack.push({ id, opener: document.activeElement });
    el.style.zIndex = String(10 + this.stack.length);
    el.hidden = false;
    this.syncFocus();
  },
  close(id) {
    const index = this.stack.findIndex(entry => entry.id === id);
    const entry = this.stack[index];
    const top = index === this.stack.length - 1;
    if (index >= 0) this.stack.splice(index, 1);
    document.getElementById(id).hidden = true;
    if (id === 'layout-import-confirm') Layouts.importClosed();
    if (id === 'settings-sheet') ControlDock.settingsClosed();
    this.syncFocus(false);
    if (top && entry?.opener?.isConnected && !entry.opener.closest('[inert]')) entry.opener.focus();
    else if (top && this.top()) this.focusTop();
  },
  top() { return this.stack.at(-1)?.id; },
  focusTop() {
    const modal = document.getElementById(this.top());
    const target = modal?.querySelector('h3') || modal?.querySelector('button, input, [role="listbox"]');
    if (target) { target.setAttribute('tabindex', '-1'); target.focus(); }
  },
  syncFocus(move = true) {
    const top = this.top();
    for (const el of document.querySelectorAll('#home, #controller, #editor, .modal')) {
      el.inert = Boolean(top && el.id !== top);
    }
    if (move && top) this.focusTop();
  },
};

const ChoicePicker = {
  init() {
    for (const select of document.querySelectorAll('select')) {
      const trigger = document.createElement('button');
      trigger.type = 'button';
      trigger.className = 'choice-trigger';
      trigger.setAttribute('aria-haspopup', 'dialog');
      trigger.setAttribute('aria-label', select.getAttribute('aria-label') || select.parentElement.querySelector('span')?.textContent || '选择');
      select.hidden = true;
      select.after(trigger);
      select.addEventListener('change', () => this.sync(select));
      trigger.addEventListener('click', () => this.open(select));
      this.sync(select);
    }
  },
  sync(select) {
    const trigger = select.nextElementSibling;
    if (!trigger?.classList.contains('choice-trigger')) return;
    trigger.textContent = select.selectedOptions[0]?.textContent || '选择主题';
    const label = select.getAttribute('aria-label') || select.parentElement.querySelector('span')?.textContent || '选择';
    trigger.setAttribute('aria-label', label + '，' + trigger.textContent);
    trigger.disabled = select.disabled;
  },
  open(select) {
    if (select.disabled) return;
    this.sync(select);
    const title = select.getAttribute('aria-label') || select.parentElement.querySelector('span')?.textContent || '选择';
    document.getElementById('choice-title').textContent = title;
    document.getElementById('choice-sheet').classList.toggle('theme-choice', select.id === 'appearance-theme');
    const options = document.getElementById('choice-options');
    options.replaceChildren();
    options.classList.toggle('theme-options', select.id === 'appearance-theme');
    for (const option of select.options) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'choice-option';
      button.setAttribute('aria-current', String(option.value === select.value));
      if (select.id === 'appearance-theme') {
        const theme = Appearance.themes[option.value];
        if (theme) {
          const preview = document.createElement('span');
          preview.className = 'theme-preview';
          preview.style.background = theme.background;
          for (const color of [theme.keyFace, theme.gestureFace, theme.sliderFace]) {
            const swatch = document.createElement('i');
            swatch.style.background = color;
            preview.append(swatch);
          }
          button.append(preview);
        }
      }
      const name = document.createElement('span');
      name.textContent = option.textContent;
      button.append(name);
      button.addEventListener('click', () => {
        if (select.value !== option.value) {
          select.value = option.value;
          select.dispatchEvent(new Event('change', { bubbles: true }));
        }
        this.sync(select);
        Modal.close('choice-sheet');
      });
      options.append(button);
    }
    Modal.open('choice-sheet');
  },
};

const Settings = {
  async open() {
    Modal.open('settings-sheet');
    document.getElementById('settings-msg').textContent = '';
    this.setDisabled(true);
    try {
      const [settings, layouts] = await Promise.all([Bridge.call('getSettings'), Bridge.call('listLayouts')]);
      this.render(settings);
      QuickSwitch.options(layouts);
    }
    catch (e) { document.getElementById('settings-msg').textContent = '读取失败：' + e.message; }
    finally { this.setDisabled(false); }
  },
  setDisabled(disabled) {
    QuickSwitch.disable(disabled);
    for (const id of ['key-vibrate', 'gesture-vibrate', 'dock-entry-visible', 'dock-haptic']) {
      const input = document.getElementById(id);
      input.disabled = disabled;
      if (input.tagName === 'SELECT') ChoicePicker.sync(input);
    }
  },
  render(settings) {
    Appearance.apply(settings.appearance);
    ControlDock.configure(settings);
    document.getElementById('key-vibrate').checked = settings.keyVibrate;
    document.getElementById('gesture-vibrate').checked = settings.gestureVibrate;
  },
  async change(key, input) {
    this.setDisabled(true);
    document.getElementById('settings-msg').textContent = '';
    try { this.render(await Bridge.call('setSettings', { [key]: input.checked })); }
    catch (e) {
      input.checked = !input.checked;
      document.getElementById('settings-msg').textContent = '保存失败：' + e.message;
    } finally { this.setDisabled(false); }
  },
};

window.KeyPadNavigation = {
  busy: false,
  async handleBack() {
    if (this.busy) return true;
    this.busy = true;
    try {
      const top = Modal.top();
      if (top) {
        if (top === 'control-dock') await ControlDock.close();
        else if (top === 'layout-picker') await LayoutPicker.close();
        else if (top === 'connection-sheet') closeConnection();
        else if (top === 'action-editor') ActionEditor.requestClose();
        else if (top === 'slider-settings' || top === 'touchpad-settings') Editor.requestSettingsClose(top);
        else Modal.close(top);
        return true;
      }
      if (!document.getElementById('controller').hidden) {
        await Controller.exit();
        return true;
      }
      if (!document.getElementById('editor').hidden) {
        if (Editor.previewing) await Editor.togglePreview(false);
        else await this.requestEditorExit();
        return true;
      }
      return false;
    } finally { this.busy = false; }
  },
  async requestEditorExit() {
    if (Editor.drag) await Editor.finish(false);
    const state = await Bridge.call('editorDirty');
    if (state.dirty) Modal.open('editor-leave');
    else await Editor.exit(false);
  },
  macroProgress(session, step, total) {
    if (session === Controller.sessionId) ControlState.progress(step, total);
  },
  onConnectionChanged() { refreshStatus(); },
  onInputSuspended() { ControlDock.handleGesture?.cancel(false); Controller.suspend(); },
  onInputResumed() {
    if (!document.getElementById('controller').hidden && ControlDock.phase === 'controlling' && !Modal.top()) Controller.enter();
  },
};
const stateLabels = {
  DISABLED: '尚未连接', PERMISSION_REQUIRED: '需要授权', UNSUPPORTED: '设备不支持',
  REGISTERING: '正在启用', READY: '等待连接', CONNECTING: '正在连接',
  CONNECTED: '已连接', DISCONNECTING: '正在断开', ERROR: '连接异常',
};

function openConnection() {
  document.getElementById('connection-error').textContent = '';
  document.getElementById('connection-sheet').classList.toggle('from-dock', Modal.stack.some(entry => entry.id === 'control-dock'));
  Modal.open('connection-sheet');
}

function closeConnection() {
  Modal.close('connection-sheet');
}

function keyInk(color) {
  const channels = [1, 3, 5].map(i => {
    const v = parseInt(color.slice(i, i + 2), 16) / 255;
    return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
  });
  const lum = channels[0] * .2126 + channels[1] * .7152 + channels[2] * .0722;
  return lum > .18 ? '#191612' : '#fffcf4';
}

function setStatusText(id, text) {
  const el = document.getElementById(id);
  if (el.textContent !== text) el.textContent = text;
}

async function refreshStatus() {
  const el = document.getElementById('status');
  if (!el) return;
  try {
    const request = ++statusRequest;
    const s = await Bridge.call('getStatus');
    if (request !== statusRequest) return;
    const previousState = connectionState;
    connectionState = s.state;
    currentHasMappings = s.hasMappings;
    const connected = s.state === 'CONNECTED';
    currentConnectionId = connected ? s.connectionId : 0;
    currentHost = connected ? (s.hostName || '已连接的电脑') : '';
    const host = document.getElementById('home-host');
    host.hidden = !connected;
    if (host.textContent !== currentHost) host.textContent = currentHost;
    document.getElementById('preview-controller').hidden = connected;
    ControlState.connectionChanged(currentConnectionId, currentHost, s.state);
    ControlDock.status(s.state);
    const label = stateLabels[s.state] || s.state;
    if (el.textContent !== s.detail) el.textContent = s.detail;
    const next = document.getElementById('pairing-next');
    const hint = s.discoverySeconds > 0 ? '在电脑的蓝牙设置中添加这部手机，并核对配对码。剩余 ' + s.discoverySeconds + ' 秒。'
      : s.permissionDenied ? '请允许附近设备权限。若没有出现授权窗口，可前往系统设置。'
      : s.state === 'READY' ? '第一次使用？让新电脑发现手机，再从电脑端添加。'
      : s.state === 'CONNECTING' ? '关闭面板后仍会继续尝试连接。' : '';
    next.hidden = !hint;
    if (next.textContent !== hint) next.textContent = hint;
    document.getElementById('cancel-connect').hidden = s.state !== 'CONNECTING';
    document.getElementById('permission-settings').hidden = !s.permissionDenied;
    if (s.state !== 'READY') {
      showDeviceList(false);
    }
    setStatusText('connection-label', label);
    document.getElementById('connection-chip').classList.toggle('connected', connected);
    const warning = document.getElementById('home-warning');
    if (s.layoutWarning) { setStatusText('home-warning', s.layoutWarning); warning.hidden = false; }
    setStatusText('current-layout', s.layoutName);
    if (document.getElementById('editor').hidden)
      setStatusText('editor-name', s.layoutName);
    setStatusText('key-count', s.keyCount + ' 个控件');
    setStatusText('start-label', connected ? (s.hasMappings ? '进入控制器' : '配置控件') : '连接设备');
    document.getElementById('disconnect').hidden = !connected;
    document.getElementById('list-devices').disabled = s.state !== 'READY';
    document.getElementById('discoverable').disabled = s.state !== 'READY' || s.discoverySeconds > 0;
    document.getElementById('discoverable').hidden = connected;
    document.getElementById('enable').hidden = ['READY','CONNECTING','CONNECTED','DISCONNECTING'].includes(s.state);
    const enter = document.getElementById('enter-controller');
    if (enter) enter.disabled = ['REGISTERING','CONNECTING','DISCONNECTING'].includes(s.state);
    if (connected && previousState !== 'CONNECTED' && Modal.stack.some(entry => entry.id === 'connection-sheet'))
      closeConnection();
  } catch (e) {
    el.textContent = '错误：' + e.message;
  }
}

function startPolling() {
  if (pollTimer) return;
  pollTimer = setInterval(refreshStatus, 500);
}

async function connectionAction(type) {
  const error = document.getElementById('connection-error');
  error.textContent = '';
  try { await Bridge.call(type); }
  catch (e) { error.textContent = e.message; }
  await refreshStatus();
}

async function listDevices() {
  const box = document.getElementById('devices');
  try {
    const r = await Bridge.call('listPairedDevices');
    box.innerHTML = '';
    r.devices.forEach(d => {
      const b = document.createElement('button');
      const duplicate = r.devices.filter(device => device.name === d.name).length > 1;
      b.textContent = d.name + (duplicate ? ' · ' + d.address.slice(-5) : '');
      b.dataset.address = d.address;
      b.addEventListener('click', () => connectDevice(d.address));
      box.appendChild(b);
    });
    if (r.devices.length === 0) box.textContent = '没有已配对设备，请先从 Windows 添加手机';
  } catch (e) {
    box.textContent = '错误：' + e.message;
  }
}

function showDeviceList(expanded) {
  document.getElementById('devices').hidden = !expanded;
  document.getElementById('list-devices').setAttribute('aria-expanded', String(expanded));
  setStatusText('list-devices', expanded ? '收起设备列表' : '选择已配对设备');
}

async function toggleDevices() {
  const expand = document.getElementById('devices').hidden;
  if (expand) await listDevices();
  showDeviceList(expand);
}

async function connectDevice(address) {
  const box = document.getElementById('devices');
  try {
    await Bridge.call('connect', { address });
    box.innerHTML = '';
    showDeviceList(false);
    refreshStatus();
  } catch (e) {
    box.textContent = '连接失败：' + e.message;
  }
}

for (const [id, type] of Object.entries({
  enable: 'enable', discoverable: 'discoverable', disconnect: 'disconnect',
  'cancel-connect': 'cancelConnect', 'permission-settings': 'openAppSettings',
})) document.getElementById(id).addEventListener('click', () => connectionAction(type));
document.getElementById('list-devices').addEventListener('click', toggleDevices);
document.getElementById('connection-chip').addEventListener('click', openConnection);
document.getElementById('open-settings').addEventListener('click', () => Settings.open());
const settingHelp = {
  longPressDrag: ['长按拖拽', '开启后，单指在触控板上停留约半秒，即按住鼠标左键；继续滑动可拖动或选择文字，抬起手指后释放。提前移动则正常移动光标，不会开始拖拽。无需双击，隐藏左右键后也可使用。'],
  appearance: ['主题与控件样式', '开启后，主题会改变界面、按键、手势区和滑条的颜色与质感。手动设置的控件颜色优先。关闭后使用布局原有颜色。'],
  motion: ['触摸动效', '开启后，按键按下与松开有下沉回弹效果，手势轨迹会跟随并淡出，滑条刻度会短暂亮起。关闭后操作状态仍会立即显示。动效也遵循系统的减少动态效果设置。'],
};
for (const button of document.querySelectorAll('[data-setting-help]')) {
  button.addEventListener('click', () => {
    const [title, description] = settingHelp[button.dataset.settingHelp];
    document.getElementById('setting-help-title').textContent = title;
    document.getElementById('setting-help-text').textContent = description;
    Modal.open('setting-help');
    document.getElementById('setting-help-title').focus();
  });
}
document.getElementById('key-vibrate').addEventListener('change', e => Settings.change('keyVibrate', e.target));
document.getElementById('gesture-vibrate').addEventListener('change', e => Settings.change('gestureVibrate', e.target));
document.getElementById('editor-leave-stay').addEventListener('click', () => Modal.close('editor-leave'));
document.getElementById('editor-leave-save').addEventListener('click', () => {
  Modal.close('editor-leave'); Editor.exit(true);
});
document.getElementById('editor-leave-discard').addEventListener('click', () => {
  Modal.close('editor-leave'); Editor.exit(false);
});
bindConnectionAction(document.getElementById('enter-controller'), () => [connectionState, currentConnectionId, currentHasMappings].join(':'), () => {
  if (connectionState !== 'CONNECTED') {
    openConnection();
    if (connectionState === 'READY' && document.getElementById('devices').hidden) toggleDevices();
  } else if (!currentHasMappings) Editor.enter();
  else Controller.start(currentConnectionId);
});
document.getElementById('preview-controller').addEventListener('click', () => Controller.preview());
ControlState.init();
ControlDock.init();
QuickSwitch.init();
LayoutPicker.init();

document.getElementById('edit-layout').addEventListener('click', () => Editor.enter());
document.getElementById('manage-layouts').addEventListener('click', () => Layouts.open());

for (const modal of document.querySelectorAll('.modal')) {
  let startedOnBackdrop = false;
  modal.addEventListener('pointerdown', event => {
    startedOnBackdrop = event.target === modal;
  });
  modal.addEventListener('click', event => {
    if (startedOnBackdrop && event.target === modal && Modal.top() === modal.id)
      window.KeyPadNavigation.handleBack();
    startedOnBackdrop = false;
  });
}
document.addEventListener('keydown', event => {
  const top = Modal.top();
  if (!top) return;
  if (event.key === 'Escape') { event.preventDefault(); window.KeyPadNavigation.handleBack(); return; }
  if (event.key !== 'Tab') return;
  const modal = document.getElementById(top);
  const targets = [...modal.querySelectorAll('button:not(:disabled), input:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])')]
    .filter(el => !el.hidden && el.getClientRects().length);
  if (!targets.length) { event.preventDefault(); Modal.focusTop(); return; }
  const first = targets[0], last = targets.at(-1);
  if (!targets.includes(document.activeElement)) {
    event.preventDefault(); (event.shiftKey ? last : first).focus();
  } else if (event.shiftKey && document.activeElement === first) {
    event.preventDefault(); last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault(); first.focus();
  }
});

ChoicePicker.init();
startPolling();
refreshStatus();
Appearance.init();

// Accept the same upward home gesture when it starts just above the system gesture bar.
let homeSwipe = null;
document.addEventListener('touchstart', event => {
  if (event.touches.length !== 1 || document.getElementById('home').hidden || Modal.top()) {
    homeSwipe = null;
    return;
  }
  const touch = event.changedTouches[0];
  if (event.target === document.getElementById('home') && document.documentElement.scrollHeight <= window.innerHeight + 1 && touch.clientY >= window.innerHeight - 40)
    homeSwipe = { id: touch.identifier, x: touch.clientX, y: touch.clientY };
}, { passive: true });
document.addEventListener('touchmove', event => {
  if (document.getElementById('home').hidden || Modal.top()) {
    homeSwipe = null;
    return;
  }
  if (!homeSwipe) return;
  const touch = [...event.changedTouches].find(point => point.identifier === homeSwipe.id);
  if (!touch) return;
  if (Math.abs(touch.clientX - homeSwipe.x) > 60) { homeSwipe = null; return; }
  if (homeSwipe.y - touch.clientY >= 80) {
    homeSwipe = null;
    Bridge.call('goHome').catch(() => {});
  }
}, { passive: true });
for (const name of ['touchend', 'touchcancel'])
  document.addEventListener(name, () => { homeSwipe = null; }, { passive: true });

// 横竖屏切换：重新加载当前视图（控制器重开会话，编辑器切换到对应方向的草稿）
let currentOrientation = KeyPadViewport.orientation();
function handleOrientationChange() {
  const o = KeyPadViewport.orientation();
  if (o === currentOrientation) return;
  currentOrientation = o;
  if (Modal.top() === 'choice-sheet') Modal.close('choice-sheet');
  if (!document.getElementById('controller').hidden) ControlDock.rotate();
  else if (!document.getElementById('editor').hidden) Editor.enter(true);
}
window.addEventListener('resize', handleOrientationChange);
window.addEventListener('keypad-insets', handleOrientationChange);
