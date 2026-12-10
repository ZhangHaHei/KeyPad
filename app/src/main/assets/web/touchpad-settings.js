const TouchpadSettings = {
  binding: null,
  modifiers: new Set(),
  bindings: { pinchOut: '双指展开', pinchIn: '双指捏合' },
  presets: [
    ['不绑定', ''], ['放大', 'CTRL+WHEEL_UP'], ['缩小', 'CTRL+WHEEL_DOWN'],
    ['任务视图', 'WIN+TAB'], ['显示桌面', 'WIN+D'], ['切换应用', 'ALT+TAB'],
    ['上一个桌面', 'CTRL+WIN+ARROW_LEFT'], ['下一个桌面', 'CTRL+WIN+ARROW_RIGHT'],
  ],
  action(config, binding) { return config[binding] || ''; },
  label(action) { return action ? action.split('+').map(key => KeyPicker.label(key)).join(' + ') : '不绑定'; },
  refresh() {
    if (document.getElementById('touchpad-actions').hidden) return;
    const control = Editor.currentKey();
    if (!control?.touchpad) { Modal.close('touchpad-actions'); return; }
    const list = document.getElementById('touchpad-action-bindings'); list.replaceChildren();
    for (const [binding, label] of Object.entries(this.bindings)) {
      const button = document.createElement('button'); button.className = 'touchpad-binding';
      const title = document.createElement('strong'); title.textContent = label;
      const value = document.createElement('span'); value.textContent = this.label(this.action(control.touchpad,binding));
      button.append(title,value); button.onclick = () => this.pick(binding); list.append(button);
    }
  },
  open() { Modal.open('touchpad-actions'); this.refresh(); },
  pick(binding) {
    const control = Editor.currentKey(); if (!control?.touchpad) return;
    this.binding = binding;
    this.modifiers = new Set(this.action(control.touchpad,binding).split('+').slice(0,-1));
    document.getElementById('touchpad-action-title').textContent = this.bindings[binding];
    document.getElementById('touchpad-action-msg').textContent = '';
    const presets = document.getElementById('touchpad-action-presets'); presets.replaceChildren();
    for (const [name,action] of this.presets) {
      const button = document.createElement('button'); button.textContent = name; button.onclick = () => this.save(action); presets.append(button);
    }
    this.syncModifiers(); Modal.open('touchpad-action-picker');
  },
  syncModifiers() {
    for (const button of document.querySelectorAll('[data-action-modifier]'))
      button.setAttribute('aria-pressed',String(this.modifiers.has(button.dataset.actionModifier)));
    const prefix = [...this.modifiers].map(key => KeyPicker.label(key)).join(' + ');
    document.getElementById('touchpad-action-key').textContent = prefix ? prefix + ' + 选择按键' : '选择按键或滚轮';
  },
  async save(action) {
    const control = Editor.currentKey(); if (!control?.touchpad) return;
    const buttons = [...document.querySelectorAll('#touchpad-action-picker button')]; buttons.forEach(button => { button.disabled = true; });
    try {
      const changes = { [this.binding]: action };
      const result = await Bridge.call('editorSetTouchpad', { id: control.id, config: changes });
      Editor.render(result.buttons); this.refresh(); Modal.close('touchpad-action-picker');
    } catch (error) { document.getElementById('touchpad-action-msg').textContent = error.message; }
    finally { buttons.forEach(button => { button.disabled = false; }); }
  },
};
document.getElementById('touchpad-actions-open').onclick = () => TouchpadSettings.open();
for (const button of document.querySelectorAll('[data-action-modifier]')) button.onclick = () => {
  const key = button.dataset.actionModifier;
  if (TouchpadSettings.modifiers.has(key)) TouchpadSettings.modifiers.delete(key); else TouchpadSettings.modifiers.add(key);
  TouchpadSettings.syncModifiers();
};
document.getElementById('touchpad-action-key').onclick = () => KeyPicker.open(key => TouchpadSettings.save([...TouchpadSettings.modifiers,key].join('+')));
