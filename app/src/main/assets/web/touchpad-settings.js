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
    const list = document.getElementById('touchpad-action-bindings');
    // Keep the picker opener connected across a save so focus can return to it.
    this.values ??= {};
    for (const [binding, label] of Object.entries(this.bindings)) {
      if (!this.values[binding]) {
        const button = document.createElement('button'); button.className = 'touchpad-binding';
        const title = document.createElement('strong'); title.textContent = label;
        this.values[binding] = document.createElement('span');
        button.append(title,this.values[binding]); button.onclick = () => this.pick(binding); list.append(button);
      }
      this.values[binding].textContent = this.label(this.action(control.touchpad,binding));
    }
  },
  open() { Modal.open('touchpad-actions'); this.refresh(); },
  pick(binding) {
    const control = Editor.currentKey(); if (!control?.touchpad) return;
    this.binding = binding;
    this.modifiers = new Set(this.action(control.touchpad,binding).split('+').slice(0,-1));
    const modifiers = document.getElementById('touchpad-action-modifiers');
    for (const extra of modifiers.querySelectorAll('[data-action-modifier^="RIGHT_"]')) extra.remove();
    for (const key of this.modifiers) {
      if (!key.startsWith('RIGHT_')) continue;
      const extra = document.createElement('button');
      extra.textContent = KeyPicker.label(key);
      extra.dataset.actionModifier = key;
      extra.onclick = () => this.toggleModifier(key);
      modifiers.append(extra);
    }
    document.getElementById('touchpad-action-title').textContent = this.bindings[binding];
    document.getElementById('touchpad-action-msg').textContent = '';
    const presets = document.getElementById('touchpad-action-presets'); presets.replaceChildren();
    for (const [name,action] of this.presets) {
      const button = document.createElement('button'); button.textContent = name; button.onclick = () => this.save(action); presets.append(button);
    }
    this.syncModifiers(); Modal.open('touchpad-action-picker');
  },
  toggleModifier(key) {
    const message = document.getElementById('touchpad-action-msg');
    message.textContent = '';
    if (this.modifiers.has(key)) this.modifiers.delete(key);
    else if (this.modifiers.size >= 4) { message.textContent = '最多选择 4 个修饰键'; return; }
    else this.modifiers.add(key);
    this.syncModifiers();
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
      Editor.render(result.buttons); Modal.close('touchpad-action-picker');
    } catch (error) { document.getElementById('touchpad-action-msg').textContent = error.message; }
    finally { buttons.forEach(button => { button.disabled = false; }); }
  },
};
document.getElementById('touchpad-actions-open').onclick = () => TouchpadSettings.open();
for (const button of document.querySelectorAll('[data-action-modifier]'))
  button.onclick = () => TouchpadSettings.toggleModifier(button.dataset.actionModifier);
document.getElementById('touchpad-action-key').onclick = () => KeyPicker.open(
  key => TouchpadSettings.save([...TouchpadSettings.modifiers,key].join('+')),
  null, false, key => EditorHelpers.validMainKey(key, 'touchpad', TouchpadSettings.modifiers.size > 0));
