// 编辑器：渲染、点选、拖动/缩放、撤销/重置、网格、加删键、改键值/文字，通过桥驱动原生 LayoutEditorState。
const GestureDirections = [
  { name: 'up', arrow: '↑', label: '上滑' }, { name: 'down', arrow: '↓', label: '下滑' },
  { name: 'left', arrow: '←', label: '左滑' }, { name: 'right', arrow: '→', label: '右滑' },
];

const KeyPicker = {
  keys: null,
  callback: null,
  async load() {
    if (!this.keys) this.keys = (await Bridge.call('listKeys')).keys;
    return this.keys;
  },
  label(name) { return this.keys?.find(key => key.name === name)?.label || name.replaceAll('_', ' '); },
  async open(callback, current = null, describe = false, allowed = null) {
    this.current = current;
    this.describe = describe;
    this.allowed = allowed;
    this.callback = callback;
    document.getElementById('key-search').value = '';
    Modal.open('key-picker');
    document.getElementById('key-picker-msg').textContent = '正在读取按键…';
    try {
      await this.load();
      this.render();
    } catch (e) { document.getElementById('key-picker-msg').textContent = e.message; }
  },
  render() {
    const query = document.getElementById('key-search').value;
    const list = document.getElementById('key-picker-list');
    list.replaceChildren();
    const keys = (this.keys || []).filter(key => !this.allowed || this.allowed(key.name));
    const groups = KeyChoices.groups(keys, query);
    for (const group of groups) {
      const section = document.createElement('section');
      section.className = 'key-picker-group';
      const heading = document.createElement('h4');
      heading.id = 'key-group-' + group.id;
      heading.textContent = group.title;
      section.setAttribute('aria-labelledby', heading.id);
      const grid = document.createElement('div');
      grid.className = 'key-picker-grid';
      for (const key of group.keys) {
        const button = document.createElement('button');
        button.textContent = this.describe ? EditorHelpers.binding(key.name, key.label) : key.label;
        button.setAttribute('aria-label', EditorHelpers.binding(key.name, key.label));
        button.setAttribute('aria-current', String(key.name === this.current));
        button.dataset.key = key.name;
        button.addEventListener('click', () => { Modal.close('key-picker'); this.callback(key.name); });
        grid.appendChild(button);
      }
      section.append(heading, grid);
      list.appendChild(section);
    }
    const exact = KeyChoices.exactMatches(keys, query);
    const shifted = KeyChoices.shiftedAction(query);
    const unavailable = this.allowed && !exact.length && KeyChoices.exactMatches(this.keys || [], query).length;
    document.getElementById('key-picker-msg').textContent = unavailable ? '这个按键不能用于当前动作，请选择普通键' :
      exact.length ? '已匹配，点按下方按键即可设置' :
      groups.length ? '' : shifted ? '该字符需要组合键：' + shifted.split('+').map(key=>this.label(key)).join(' + ') : '没有匹配的按键，请尝试键名';
  },
};

const SliderView = {
  icons: { volume: '♫', scroll: '↕', seek: '↔', choice: '⇄', zoom: '⌕', adjust: '⇅' },
  names: { volume: '音量', scroll: '文档滚动', seek: '视频进度', choice: '选项切换', zoom: '图片缩放', adjust: '调节' },
  keySymbol(key) {
    if (!key) return '—';
    const symbols = { VOLUME_UP: '+', VOLUME_DOWN: '−', MUTE: '⊘', WHEEL_UP: '↑', WHEEL_DOWN: '↓',
      ARROW_UP: '↑', ARROW_DOWN: '↓', ARROW_LEFT: '←', ARROW_RIGHT: '→', SPACE: '␣', ENTER: '↵',
      BACKSPACE: '⌫', DELETE: '⌦', ESC: '⎋', TAB: '⇥', SHIFT: '⇧', CTRL: '⌃', ALT: '⌥', WIN: '⊞' };
    if (symbols[key]) return symbols[key];
    return KeyPicker.label(key);
  },
  symbol(slider, action) { return this.keySymbol(slider[action]); },
  displayName(button) {
    const fallback = this.names[button.slider.icon] || '相对滑条';
    return button.label || fallback;
  },
  render(el, button) {
    const slider = button.slider;
    el.classList.add('relative-slider');
    el.classList.toggle('axis-horizontal', slider.axis === 'horizontal');
    const name = this.displayName(button);
    el.setAttribute('aria-label', name.endsWith('滑条') ? name : name + '滑条');
    const firstAction = slider.axis === 'horizontal' ? 'negative' : 'positive';
    const lastAction = firstAction === 'positive' ? 'negative' : 'positive';
    for (const original of [firstAction, 'center', lastAction]) {
      const action = original === 'center' || !slider.invert ? original : original === 'positive' ? 'negative' : 'positive';
      const zone = document.createElement('span');
      zone.className = 'slider-zone slider-' + original;
      zone.dataset.action = action;
      if (original === 'center') {
        const icon = document.createElement('span');
        icon.className = 'slider-icon';
        icon.textContent = this.icons[slider.icon] || '●';
        zone.append(icon);
      } else {
        zone.textContent = this.symbol(slider, action);
      }
      el.appendChild(zone);
    }
    const feedback = document.createElement('small');
    feedback.className = 'slider-feedback';
    feedback.setAttribute('aria-live', 'polite');
    el.appendChild(feedback);
  },
};

const Editor = {
  buttons: [],
  snap: false,
  selectedId: null,
  drag: null,
  conflictsFrame: 0,
  previewing: false,
  COLORS: ['#607254', '#a6593e', '#e8c79c', '#c5c6a0', '#d3a49b', '#857489', '#615147', '#223a49'],

  async enter(preserveSelection = false) {
    try {
      if (this.drag) await this.finish(false);
      // Do not begin a native editing session if the key library cannot load.
      await Promise.all([KeyPicker.load(), Bridge.call('getSettings').then(s => { this.dockSettings = s; }).catch(() => {})]);
      const r = await Bridge.call('editorLoad');
      this.orientation = r.orientation;
      document.getElementById('editor-name').textContent = r.layoutName;
      document.getElementById('editor-orientation').textContent = r.orientation === 'landscape' ? '横屏布局' : '竖屏布局';
      this.selectedId = preserveSelection && r.buttons.some(button => button.id === this.selectedId) ? this.selectedId : null;
      this.render(r.buttons);
      this.setMsg('');
      document.getElementById('home-warning').hidden = true;
      document.getElementById('home').hidden = true;
      document.getElementById('editor').hidden = false;
      return true;
    } catch (e) {
      const message = '无法打开编辑器，请重试。' + e.message;
      if (preserveSelection) this.setMsg(message);
      else if (this.returnToController) window.showAppMessage(message);
      else {
        const warning = document.getElementById('home-warning');
        warning.textContent = message;
        warning.hidden = false;
      }
      return false;
    }
  },

  async exit(save) {
    const finish = () => {
      document.getElementById('editor').hidden = true;
      document.getElementById('home').hidden = false;
      if (typeof refreshStatus === 'function') refreshStatus();
    };
    try {
      if (this.drag) await this.finish(false);
      await Bridge.call(save ? 'editorSave' : 'editorCancel');
      this.previewing = false;
      document.getElementById('editor').classList.remove('previewing');
      document.getElementById('editor-preview-exit').hidden = true;
      if (this.returnToController) {
        this.returnToController = false;
        document.getElementById('editor').hidden = true;
        await ControlDock.returnFromEditor();
      } else finish();
    } catch (e) { this.setMsg(e.message); }
  },

  setMsg(m) { document.getElementById('editor-msg').textContent = m || ''; },

  confirmDraft(title, apply, discard) {
    const id = 'editor-draft-confirm';
    document.getElementById('editor-draft-title').textContent = title;
    document.getElementById('editor-draft-apply').onclick = () => { Modal.close(id); apply(); };
    document.getElementById('editor-draft-discard').onclick = () => { Modal.close(id); discard(); };
    document.getElementById('editor-draft-stay').onclick = () => Modal.close(id);
    Modal.open(id);
  },

  async togglePreview(show = !this.previewing) {
    if (show === this.previewing) return;
    try { await Bridge.call('setEditorPreview', { enabled: show }); }
    catch (e) { this.setMsg(e.message); return; }
    this.previewing = show;
    document.getElementById('editor').classList.toggle('previewing', show);
    document.getElementById('editor-preview-exit').hidden = !show;
    document.getElementById(show ? 'editor-preview-exit' : 'editor-preview').focus();
  },

  render(buttons) {
    this.buttons = buttons;
    const canvas = document.getElementById('editor-canvas');
    canvas.innerHTML = '';
    const entrance = document.createElement('div');
    entrance.className = 'editor-entrance';
    entrance.setAttribute('aria-hidden','true');
    canvas.appendChild(entrance);
    buttons.forEach(b => {
      const el = document.createElement('div');
      el.className = 'edit-key';
      if (b.kind === 'gesture') el.classList.add('gesture-zone');
      el.dataset.id = b.id;
      el.dataset.x = b.x; el.dataset.y = b.y;
      el.dataset.width = b.width; el.dataset.height = b.height;
      el.dataset.color = b.color;
      el.dataset.corner = b.corner;
      el.dataset.opacity = b.opacity;
      el.dataset.customColor = String(!!b.customColor);
      ControlStyle.apply(el, b);
      if (b.kind === 'touchpad') TouchpadView.render(el, b, true);
      else if (b.kind === 'relative_slider') SliderView.render(el, b);
      else {
        const label = document.createElement('span');
        label.className = 'edit-key-label';
        label.textContent = b.label;
        el.appendChild(label);
      }
      if (b.kind === 'gesture') {
        const hint = document.createElement('small');
        hint.className = 'gesture-hint';
        const mapped = GestureDirections.filter(d => b.gestures?.[d.name]);
        hint.textContent = mapped.length ? mapped.map(d => d.arrow + ' ' + KeyPicker.label(b.gestures[d.name])).join(' · ') : '未设置手势';
        el.appendChild(hint);
      }
      const handle = document.createElement('span');
      handle.className = 'edit-key-handle';
      el.appendChild(handle);
      this.place(el);
      el.addEventListener('pointerdown', (e) => this.down(e, el, b.id, 'move'));
      handle.addEventListener('pointerdown', (e) => { e.stopPropagation(); this.down(e, el, b.id, 'resize'); });
      el.addEventListener('pointermove', e => this.move(e));
      const end = e => {
        if (this.drag?.pointerId !== e.pointerId || this.drag.el !== el) return;
        if (e.type === 'pointerup') this.move(e);
        this.finish(e.type === 'pointerup');
      };
      for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(event, end);
      canvas.appendChild(el);
    });
    this.applySelection();
    this.renderControlList();
    Bridge.call('editorDirty').then(state => { document.getElementById('editor-undo').disabled = !state.canUndo; }).catch(() => {});

    this.markConflicts();
    if (!document.getElementById('slider-settings').hidden) this.renderSliderSettings();
    if (!document.getElementById('touchpad-settings').hidden) this.renderTouchpadSettings();
    if (!document.getElementById('style-modal').hidden) {
      if (this.currentKey()) this.refreshStyle();
      else Modal.close('style-modal');
    }
  },

  renderControlList() {
    const list = document.getElementById('editor-control-list');
    list.replaceChildren();
    for (const [index,control] of this.buttons.entries()) {
      const button = document.createElement('button');
      button.textContent = (index + 1) + ' · ' + this.describeControl(control);
      button.setAttribute('aria-current', String(control.id === this.selectedId));
      button.onclick = () => { this.selectedId = control.id; this.applySelection(true); };
      list.append(button);
    }
  },

  describeControl(control) {
    if (control.kind === 'relative_slider') return SliderView.displayName(control);
    const action = control.kind === 'key' ? KeyPicker.label(control.key) :
      control.kind === 'chord' ? TouchpadSettings.label(control.actions[0].action) : '';
    return action && action !== control.label ? control.label + ' · ' + action : control.label;
  },

  place(el) {
    el.style.left = (el.dataset.x * 100) + '%';
    el.style.top = (el.dataset.y * 100) + '%';
    el.style.width = (el.dataset.width * 100) + '%';
    el.style.height = (el.dataset.height * 100) + '%';
  },

  applySelection(fromList = false) {
    document.querySelectorAll('.edit-key').forEach(el => {
      el.classList.toggle('selected', el.dataset.id === this.selectedId);
      el.classList.toggle('from-list', fromList && el.dataset.id === this.selectedId);
    });
    const selected = Array.from(document.querySelectorAll('.edit-key')).some(el => el.dataset.id === this.selectedId);
    for (const button of document.querySelectorAll('#editor-fine button[data-step]')) button.disabled = !selected;
    for (const id of ['editor-setkey', 'editor-setlabel', 'editor-style', 'editor-delete'])
      document.getElementById(id).disabled = !selected;
    const key = this.buttons.find(button => button.id === this.selectedId);
    document.querySelectorAll('#editor-control-list button').forEach((button,i) =>
      button.setAttribute('aria-current', String(this.buttons[i]?.id === this.selectedId)));
    document.getElementById('editor-selection').textContent = key
      ? '正在编辑 ' + this.describeControl(key)
      : '点选控件编辑 · 横竖屏位置和尺寸分别保存';
    const kind = key?.kind;
    const remove = document.getElementById('editor-delete');
    const shared = kind && kind !== 'key';
    remove.textContent = shared ? '双向删除' : '删除';
    remove.setAttribute('aria-label', shared ? '从横竖屏移除选中控件' : '从当前方向移除选中按键');
    document.getElementById('editor-setkey').textContent = kind === 'gesture' ? '手势映射' : ['chord','macro'].includes(kind) ? '动作设置' : kind === 'touchpad' ? '触控板设置' : kind === 'relative_slider' ? '滑条设置' : '改映射';
  },

  markConflicts() {
    const entrance = document.querySelector('#editor-canvas .editor-entrance');
    if (!entrance) return;
    const dock = EditorHelpers.entrance(this.dockSettings || ControlDock.settings, this.orientation,
      window.innerWidth, window.innerHeight, DockGesture);
    Object.assign(entrance.dataset, dock);
    this.place(entrance);
    const keys = [...document.querySelectorAll('#editor-canvas .edit-key')];
    const rects = keys.map(el => {
      const { x, y, width, height } = el.dataset;
      return { x: +x, y: +y, width: +width, height: +height };
    });
    const button = this.buttons.map(b => ['key','chord','macro'].includes(b.kind));
    const warnings = [];
    const nearDock = rects.findIndex(rect => EditorHelpers.overlaps(rect, dock));
    if (nearDock >= 0) warnings.push('「' + this.buttons[nearDock].label + '」与' +
      (dock.hidden ? '右上角长按区' : '控制舱入口') + '重叠，可移动控件或调整入口。');
    keys.forEach(el => el.classList.remove('collision','obstructed'));
    let pairs = 0;
    let firstOverlap = '';
    for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) {
      if (!EditorHelpers.overlaps(rects[i], rects[j])) continue;
      if (button[i] && button[j]) {
        keys[i].classList.add('collision'); keys[j].classList.add('collision'); pairs++;
      } else {
        const under = button[i] ? j : i;
        keys[under].classList.add('obstructed');
        if (!firstOverlap) firstOverlap = '「' + this.buttons[under].label + '」有遮挡，可从控件列表选中后移开，也可保留叠放。';
      }
    }
    if (firstOverlap) warnings.push(firstOverlap);
    if (pairs) warnings.unshift('有 ' + pairs + ' 处按键重叠，移开标记的按键后才能保存。');
    const message = document.getElementById('editor-conflicts');
    if (this.drag) return; // Reflowing the toolbar mid-drag would also resize the canvas.
    const text = warnings.join(' ');
    message.classList.toggle('advisory', pairs === 0);
    if (message.textContent !== text) message.textContent = text;
  },

  scheduleConflicts() {
    if (this.conflictsFrame) return;
    this.conflictsFrame = requestAnimationFrame(() => {
      this.conflictsFrame = 0;
      this.markConflicts();
    });
  },

  down(e, el, id, mode) {
    if (this.drag || e.button !== 0) return;
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    this.selectedId = id;
    this.applySelection(el.classList.contains('from-list'));
    Bridge.call('editorBeginDrag', { id, orientation: this.orientation });
    const rect = document.getElementById('editor-canvas').getBoundingClientRect();
    this.drag = {
      id, mode, el, pointerId: e.pointerId, orientation: this.orientation,
      startX: parseFloat(el.dataset.x), startY: parseFloat(el.dataset.y),
      startW: parseFloat(el.dataset.width), startH: parseFloat(el.dataset.height),
      startPointerX: e.clientX, startPointerY: e.clientY,
      lastX: e.clientX, lastY: e.clientY,
      rectWidth: rect.width, rectHeight: rect.height,
    };
  },

  move(e) {
    const drag = this.drag;
    if (!drag || e.pointerId !== drag.pointerId || (e.clientX === drag.lastX && e.clientY === drag.lastY)) return;
    drag.lastX = e.clientX;
    drag.lastY = e.clientY;
    const dx = (e.clientX - drag.startPointerX) / drag.rectWidth;
    const dy = (e.clientY - drag.startPointerY) / drag.rectHeight;
    const { el, orientation } = drag;
    if (drag.mode === 'resize') {
      const minW = Math.min(drag.startW, 44 / drag.rectWidth);
      const minH = Math.min(drag.startH, 44 / drag.rectHeight);
      el.dataset.width = Math.min(1 - drag.startX, Math.max(minW, drag.startW + dx));
      el.dataset.height = Math.min(1 - drag.startY, Math.max(minH, drag.startH + dy));
      Bridge.call('editorResizeBy', { dw: dx, dh: dy, minW, minH, orientation });
    } else {
      const align = n => this.snap ? Math.round(n * 40) / 40 : n;
      el.dataset.x = Math.min(1 - drag.startW, Math.max(0, align(drag.startX + dx)));
      el.dataset.y = Math.min(1 - drag.startH, Math.max(0, align(drag.startY + dy)));
      Bridge.call('editorMoveBy', { dx, dy, snap: this.snap, orientation });
    }
    this.place(el);
    this.scheduleConflicts();
  },

  async finish(commit) {
    const { id, el, orientation } = this.drag;
    this.drag = null;
    const r = await Bridge.call('editorFinishDrag', { commit, orientation });
    this.updateGeometry(el, r.buttons.find(b => b.id === id));
  },

  updateGeometry(el, button) {
    if (!el.isConnected || !button || this.drag?.el === el) return;
    for (const field of ['x', 'y', 'width', 'height']) el.dataset[field] = button[field];
    this.place(el);
    this.markConflicts();
    Bridge.call('editorDirty').then(state => { document.getElementById('editor-undo').disabled = !state.canUndo; }).catch(() => {});
  },

  showStepLabels() {
    const size = document.getElementById('fine-mode').value === 'size';
    const labels = size ? ['宽−', '宽+', '高−', '高+'] : ['←', '→', '↑', '↓'];
    const names = size ? ['减小宽度', '增加宽度', '减小高度', '增加高度'] : ['左移', '右移', '上移', '下移'];
    document.querySelectorAll('#editor-fine button[data-step]').forEach((button, i) => {
      button.textContent = labels[i];
      button.setAttribute('aria-label', names[i] + ' 1%');
    });
  },

  async step(i) {
    const el = document.querySelector('.edit-key.selected');
    if (this.drag || !el) return;
    const rect = document.getElementById('editor-canvas').getBoundingClientRect();
    const [x, y] = [[-1,0], [1,0], [0,-1], [0,1]][i];
    const id = el.dataset.id;
    try {
      const r = await Bridge.call('editorStep', { id, orientation: this.orientation, x, y,
        size: document.getElementById('fine-mode').value === 'size', minW: 44 / rect.width, minH: 44 / rect.height });
      this.updateGeometry(el, r.buttons.find(b => b.id === id));
    } catch (e) { this.setMsg(e.message); }
  },

  async undo() {
    try {
      const r = await Bridge.call('editorUndo');
      if (!r.buttons.some(b=>b.id===this.selectedId)) this.selectedId = null;
      this.render(r.buttons);
      this.setMsg('已撤销上一步');
    } catch (e) { this.setMsg(e.message); }
  },
  reset() {
    const direction = this.orientation === 'landscape' ? '横屏' : '竖屏';
    document.querySelector('#editor-reset-confirm p').textContent =
      '恢复本次编辑前的' + direction + '排布。组合键、顺序宏、手势区、滑条、触控板的增删和共用设置也会在两个方向恢复。可撤销。';
    document.getElementById('editor-reset-msg').textContent = '';
    Modal.open('editor-reset-confirm');
  },

  toggleGrid() {
    this.snap = !this.snap;
    document.getElementById('editor-canvas').classList.toggle('grid-on', this.snap);
    document.getElementById('editor-grid').setAttribute('aria-pressed', String(this.snap));
    document.getElementById('editor-grid').textContent = this.snap ? '网格：开' : '网格：关';
  },

  addKey() {
    this.pickKey(key => Bridge.call('editorAddKey', { key })
      .then(r => {
        this.selectedId = EditorHelpers.newId(this.buttons, r);
        this.setMsg('');
        this.render(r.buttons);
      }).catch(e => this.setMsg(e.message)));
  },

  async addGesture() {
    try {
      const r = await Bridge.call('editorAddGesture');
      this.selectedId = EditorHelpers.newId(this.buttons, r);
      this.render(r.buttons);
      this.openGestures();
    } catch (e) { this.setMsg(e.message); }
  },

  pickSliderPreset() {
    const list = document.getElementById('slider-preset-list');
    list.replaceChildren();
    document.getElementById('slider-preset-msg').textContent = '';
    for (const [preset, name] of [['volume','音量'],['scroll','文档滚动'],['seek','视频进度'],['choice','选项切换'],['zoom','图片缩放 · 需设置映射'],['custom','自定义 · 需设置映射']]) {
      const button = document.createElement('button');
      button.textContent = name;
      button.dataset.preset = preset;
      button.addEventListener('click', async () => {
        try {
          const result = await Bridge.call('editorAddSlider', { preset });
          this.selectedId = EditorHelpers.newId(this.buttons, result);
          this.render(result.buttons);
          Modal.close('slider-presets');
          this.openSlider();
        } catch (e) { document.getElementById('slider-preset-msg').textContent = e.message; }
      });
      list.appendChild(button);
    }
    Modal.open('slider-presets');
  },

  async addTouchpad(copy = false) {
    try {
      const r = await Bridge.call(copy ? 'editorCopyTouchpad' : 'editorAddTouchpad', { id: this.selectedId });
      this.selectedId = r.selectedId; this.render(r.buttons);
      if (copy) Modal.close('touchpad-settings');
      this.openTouchpad();
    } catch (error) {
      if (copy) document.getElementById('touchpad-settings-msg').textContent = error.message;
      else this.setMsg(error.message);
    }
  },
  openTouchpad(appearance = false) {
    Modal.open('touchpad-settings');
    document.getElementById('touchpad-settings-msg').textContent = '';
    this.renderTouchpadSettings(true);
    const heading = document.getElementById(appearance ? 'touchpad-appearance' : 'touchpad-settings-title');
    heading.focus();
    heading.scrollIntoView({block:'start'});
  },
  renderTouchpadSettings(initial = false) {
    const control = this.currentKey();
    if (!control?.touchpad) { Modal.close('touchpad-settings'); return; }
    document.getElementById('touchpad-settings-title').textContent = control.label;
    for (const [key,value] of Object.entries(control.touchpad)) {
      const input = document.querySelector('#touchpad-settings [data-touchpad-setting="'+key+'"]');
      if (!input) continue;
      if (input.type === 'checkbox') input.checked = value;
      else if (initial) {
        input.value = EditorHelpers.numberText(value);
        input.removeAttribute('aria-invalid');
      }
    }
    // Evaluate the full-screen controller, not the shortened editor canvas.
    const showButtons = control.touchpad.showMouseButtons;
    const small = control.width * window.innerWidth < 180 || control.height * window.innerHeight < (showButtons ? 180 : 120);
    const warning = document.getElementById('touchpad-size-warning');
    const covered = document.querySelector('.edit-key.selected')?.classList.contains('obstructed');
    warning.hidden = !small && !covered;
    warning.textContent = [
      small ? showButtons ? '触控板较小，建议放大后检查左右键能否点按。' : '触控板较小，建议放大以留出滑动空间。' : '',
      covered ? '其他控件挡住了触控板，返回画布后可调整位置或保留叠放。' : '',
    ].filter(Boolean).join(' ');
    if (typeof TouchpadSettings !== 'undefined') TouchpadSettings.refresh();
    document.getElementById('touchpad-actions-open').textContent =
      control.touchpad.pinchEnabled ? '捏合动作' : '预设捏合动作（手势未开启）';
  },
  async setTouchpad(changes) {
    const control = this.currentKey();
    if (!control?.touchpad) return;
    const message = document.getElementById('touchpad-settings-msg');
    try {
      const r = await Bridge.call('editorSetTouchpad', { id: control.id, config: changes });
      message.textContent = ''; this.render(r.buttons);
      return true;
    } catch (error) { message.textContent = error.message; this.renderTouchpadSettings(); return false; }
  },

  openSlider() {
    Modal.open('slider-settings');
    document.getElementById('slider-settings-msg').textContent = '';
    this.renderSliderSettings(true);
  },

  renderSliderSettings(initial = false) {
    const control = this.buttons.find(button => button.id === this.selectedId);
    if (!control?.slider) return;
    document.getElementById('slider-settings-title').textContent = SliderView.displayName(control) + ' · ' + (this.orientation === 'landscape' ? '横屏' : '竖屏');
    const slider = control.slider;
    document.getElementById('slider-axis').value = slider.axis;
    if (initial) {
      document.getElementById('slider-step').value = EditorHelpers.numberText(slider.step);
      document.getElementById('slider-step').removeAttribute('aria-invalid');
    }
    document.getElementById('slider-invert').checked = slider.invert;
    document.getElementById('slider-haptic').checked = slider.haptic;
    document.getElementById('slider-icon').value = slider.icon;
    ChoicePicker.sync(document.getElementById('slider-axis'));
    ChoicePicker.sync(document.getElementById('slider-icon'));
    const list = document.getElementById('slider-bindings');
    const focused = document.activeElement?.dataset.sliderAction || document.activeElement?.dataset.clearSliderAction;
    list.replaceChildren();
    for (const [action, label] of EditorHelpers.sliderRows(slider)) {
      const row = document.createElement('div');
      row.className = 'gesture-binding';
      const name = document.createElement('span');
      name.textContent = label;
      const bind = document.createElement('button');
      bind.textContent = slider[action] ? EditorHelpers.binding(slider[action], KeyPicker.label(slider[action])) : '未设置';
      bind.setAttribute('aria-label', label + '，' + bind.textContent + '，点按选择按键');
      bind.dataset.sliderAction = action;
      bind.addEventListener('click', () => KeyPicker.open(key => this.setSlider({ [action]: key }), slider[action], true));
      const clear = document.createElement('button');
      clear.textContent = '清空';
      clear.setAttribute('aria-label', '清空' + label + '映射');
      clear.dataset.clearSliderAction = action;
      clear.disabled = !slider[action];
      clear.addEventListener('click', () => this.setSlider({ [action]: '' }));
      row.append(name, bind, clear);
      list.appendChild(row);
      if (focused === action) bind.focus();
    }
  },

  async setSlider(values) {
    const message = document.getElementById('slider-settings-msg');
    message.textContent = '';
    try {
      const result = await Bridge.call('editorSetSlider', { id: this.selectedId, ...values });
      this.render(result.buttons);
      return true;
    } catch (e) { message.textContent = e.message; this.renderSliderSettings(); return false; }
  },

  // Number inputs are the draft. Updating a switch, mapping or orientation must
  // never replace an in-progress value, including a temporarily empty field.
  numericFields(panel) {
    return [...document.querySelectorAll('#' + panel + ' input[type=number]')];
  },
  requestSettingsClose(panel) {
    if (this.applyingNumbers) return;
    const key = this.currentKey();
    const config = key?.slider || key?.touchpad;
    const changed = config && this.numericFields(panel).some(input =>
      input.value === '' || Math.fround(input.value) !== Math.fround(config[input.dataset.touchpadSetting || 'step']));
    if (!changed) { Modal.close(panel); return; }
    this.confirmDraft('应用修改的数值？其余设置将保留。',
      () => this.applyNumbers(panel, true), () => Modal.close(panel));
  },
  async applyNumbers(panel, close = false) {
    if (this.applyingNumbers) return;
    const message = document.getElementById(panel + '-msg');
    const changes = {};
    for (const input of this.numericFields(panel)) {
      const value = Number(input.value);
      if (!input.value || !Number.isFinite(value) || value < Number(input.min) || value > Number(input.max)) {
        const label = input.getAttribute('aria-label') || '每步距离';
        const error = label + '请输入 ' + input.min + ' 至 ' + input.max + ' 之间的数值';
        message.textContent = error;
        input.setAttribute('aria-invalid','true');
        window.showAppMessage(error);
        input.focus();
        return;
      }
      input.removeAttribute('aria-invalid');
      changes[input.dataset.touchpadSetting || 'step'] = value;
    }
    this.applyingNumbers = true;
    try {
      const ok = panel === 'slider-settings' ? await this.setSlider(changes) : await this.setTouchpad(changes);
      if (!ok) return;
      if (close) Modal.close(panel);
      else window.showAppMessage('数值已应用，保存布局后生效。');
    } finally { this.applyingNumbers = false; }
  },

  async openGestures() {
    if (this.buttons.find(button => button.id === this.selectedId)?.kind !== 'gesture') return;
    Modal.open('gesture-mapping');
    document.getElementById('gesture-mapping-msg').textContent = '';
    this.renderGestures();
    try { await KeyPicker.load(); this.renderGestures(); }
    catch (e) { document.getElementById('gesture-mapping-msg').textContent = e.message; }
  },

  renderGestures() {
    const region = this.buttons.find(button => button.id === this.selectedId);
    if (!region) return;
    document.getElementById('gesture-mapping-title').textContent = region.label + ' · 手势映射';
    const list = document.getElementById('gesture-directions');
    const focused = document.activeElement?.dataset.direction || document.activeElement?.dataset.clearDirection;
    list.replaceChildren();
    for (const direction of GestureDirections) {
      const row = document.createElement('div');
      row.className = 'gesture-binding';
      const label = document.createElement('span');
      label.textContent = direction.arrow + ' ' + direction.label;
      const key = region.gestures?.[direction.name] || '';
      const bind = document.createElement('button');
      bind.textContent = key ? EditorHelpers.binding(key, KeyPicker.label(key)) : '选择按键';
      bind.setAttribute('aria-label', direction.label + '，' + bind.textContent + (key ? '，点按更改映射' : ''));
      bind.dataset.direction = direction.name;
      bind.addEventListener('click', () => KeyPicker.open(value => this.setGesture(region.id, direction.name, value),key));
      const clear = document.createElement('button');
      clear.textContent = '清空';
      clear.disabled = !key;
      clear.setAttribute('aria-label', '清空' + direction.label + '映射');
      clear.dataset.clearDirection = direction.name;
      clear.addEventListener('click', () => this.setGesture(region.id, direction.name, ''));
      row.append(label, bind, clear);
      list.appendChild(row);
      if (focused === direction.name) bind.focus();
    }
  },

  async setGesture(id, direction, key) {
    try {
      const r = await Bridge.call('editorSetGesture', { id, direction, key });
      this.render(r.buttons);
      this.renderGestures();
      document.getElementById('gesture-mapping-msg').textContent = '';
    } catch (e) { document.getElementById('gesture-mapping-msg').textContent = e.message; }
  },

  removeKey() {
    if (!this.selectedId) { this.setMsg('请先点选一个按键'); return; }
    const shared = this.currentKey()?.kind !== 'key';
    Bridge.call('editorRemove', { id: this.selectedId })
      .then(r => {
        this.selectedId = null;
        this.render(r.buttons);
        this.setMsg((shared ? '已从横竖屏移除' : '已从当前方向移除') + '，可点撤销恢复');
      })
      .catch(e => this.setMsg(e.message));
  },

  setKey() {
    if (!this.selectedId) { this.setMsg('请先点选一个按键'); return; }
    if (this.buttons.find(button => button.id === this.selectedId)?.kind === 'gesture') { this.openGestures(); return; }
    if (this.buttons.find(button => button.id === this.selectedId)?.kind === 'relative_slider') { this.openSlider(); return; }
    if (this.currentKey()?.kind === 'touchpad') { this.openTouchpad(); return; }
    if (['chord','macro'].includes(this.currentKey()?.kind)) { ActionEditor.open(this.currentKey().kind,this.currentKey()); return; }
    const current = this.currentKey();
    KeyPicker.open(key => {
      if (key === current.key) return;
      Bridge.call('editorSetKey', { id: current.id, key })
        .then(r => this.render(r.buttons)).catch(e => this.setMsg(e.message));
    },current.key);
  },

  setLabel() {
    if (!this.selectedId) { this.setMsg('请先点选一个按键'); return; }
    const current = this.buttons.find(button => button.id === this.selectedId);
    const currentLabel = current?.kind === 'relative_slider' ? SliderView.displayName(current) : current?.label || '';
    this.promptText(currentLabel, label => Bridge.call('editorSetLabel', { id: this.selectedId, label })
      .then(r => this.render(r.buttons)).catch(e => this.setMsg(e.message)));
  },

  pickKey(callback) {
    KeyPicker.open(callback);
  },

  openStyle() {
    if (this.currentKey()?.kind === 'touchpad') { this.openTouchpad(true); return; }
    if (!this.selectedId) { this.setMsg('请先点选一个按键'); return; }
    const key = this.currentKey();
    if (!key) return;
    const swatches = document.getElementById('color-swatches');
    swatches.innerHTML = '';
    this.COLORS.forEach(c => {
      const s = document.createElement('button');
      s.className = 'swatch';
      s.style.background = c;
      s.setAttribute('aria-label', '颜色 ' + c);
      s.addEventListener('click', () => {
        const current = this.currentKey();
        if (current) this.setStyle(current.id, c, current.corner, current.opacity, true);
      });
      swatches.appendChild(s);
    });
    this.refreshStyle();
    document.getElementById('style-msg').textContent = '';
    Modal.open('style-modal');
  },

  refreshStyle() {
    const key = this.currentKey();
    if (!key) return;
    document.getElementById('style-follow-theme').setAttribute('aria-pressed', String(!key.customColor));
    document.querySelectorAll('#color-swatches button').forEach((button,index) => {
      button.setAttribute('aria-pressed', String(key.customColor && this.COLORS[index].toLowerCase() === key.color.toLowerCase()));
    });
    document.querySelectorAll('#shape-buttons button').forEach(b => {
      b.classList.toggle('active', Math.abs(parseFloat(b.dataset.corner) - key.corner) < .00001);
      b.setAttribute('aria-pressed', String(b.classList.contains('active')));
    });
    document.querySelectorAll('#opacity-buttons button').forEach(b => {
      b.classList.toggle('active', Math.abs(parseFloat(b.dataset.opacity) - key.opacity) < .00001);
      b.setAttribute('aria-pressed', String(b.classList.contains('active')));
    });
  },

  currentKey() {
    // Imported identifiers can include quotes and other CSS selector syntax.
    const el = document.querySelector('.edit-key.selected');
    if (!el || el.dataset.id !== this.selectedId) return null;
    return {
      ...this.buttons.find(button => button.id === this.selectedId),
      id: el.dataset.id,
      x: +el.dataset.x, y: +el.dataset.y,
      width: +el.dataset.width, height: +el.dataset.height,
      color: el.dataset.color,
      corner: parseFloat(el.dataset.corner),
      opacity: parseFloat(el.dataset.opacity),
      customColor: el.dataset.customColor === 'true',
    };
  },

  async setStyle(id, color, corner, opacity, customColor = this.currentKey()?.customColor || false) {
    const current = this.currentKey();
    if (current && current.color === color && Math.abs(current.corner-corner)<.00001 && Math.abs(current.opacity-opacity)<.00001 && current.customColor===customColor) return;
    const buttons = [...document.querySelectorAll('#style-modal button')];
    buttons.forEach(button => { button.disabled = true; });
    document.getElementById('style-msg').textContent = '';
    try {
      const result = await Bridge.call('editorSetStyle', { id, color, corner, opacity, customColor });
      this.render(result.buttons);
    } catch (error) { document.getElementById('style-msg').textContent = error.message; }
    finally { buttons.forEach(button => { button.disabled = false; }); }
  },

  promptText(initial, callback) {
    const modal = document.getElementById('label-modal');
    const input = document.getElementById('label-input');
    input.value = initial;
    Modal.open('label-modal');
    document.getElementById('label-ok').onclick = () => { Modal.close('label-modal'); callback(input.value.trim()); };
    document.getElementById('label-cancel').onclick = () => { Modal.close('label-modal'); };
  },
};

document.getElementById('editor-save').addEventListener('click', () => Editor.exit(true));
document.getElementById('editor-cancel').addEventListener('click', () => window.KeyPadNavigation.requestEditorExit());
document.getElementById('editor-preview').addEventListener('click', () => Editor.togglePreview(true));
document.getElementById('editor-preview-exit').addEventListener('click', () => Editor.togglePreview(false));
document.getElementById('editor-undo').addEventListener('click', () => Editor.undo());
document.getElementById('editor-reset-yes').addEventListener('click', async () => {
  try { const r = await Bridge.call('editorReset'); Modal.close('editor-reset-confirm'); Editor.render(r.buttons); Editor.setMsg('已重置，可点撤销恢复'); }
  catch (e) { document.getElementById('editor-reset-msg').textContent = e.message; }
});
document.getElementById('editor-reset').addEventListener('click', () => Editor.reset());
document.getElementById('editor-grid').addEventListener('click', () => Editor.toggleGrid());
document.getElementById('fine-mode').addEventListener('change', () => Editor.showStepLabels());
document.querySelectorAll('#editor-fine button[data-step]').forEach(button =>
  button.addEventListener('click', () => Editor.step(Number(button.dataset.step))));
Editor.showStepLabels();
document.getElementById('editor-add').addEventListener('click', () => Modal.open('editor-add-sheet'));
document.getElementById('editor-add-key').addEventListener('click', () => { Modal.close('editor-add-sheet'); Editor.addKey(); });
document.getElementById('editor-add-gesture').addEventListener('click', () => { Modal.close('editor-add-sheet'); Editor.addGesture(); });
document.getElementById('editor-add-touchpad').addEventListener('click', () => { Modal.close('editor-add-sheet'); Editor.addTouchpad(); });
document.querySelectorAll('#touchpad-settings input[type=checkbox]').forEach(input => {
  input.addEventListener('change', () => Editor.setTouchpad({ [input.dataset.touchpadSetting]: input.checked }));
});
document.getElementById('touchpad-apply').addEventListener('click', () => Editor.applyNumbers('touchpad-settings'));
document.getElementById('editor-add-slider').addEventListener('click', () => { Modal.close('editor-add-sheet'); Editor.pickSliderPreset(); });
document.getElementById('slider-axis').addEventListener('change', event => Editor.setSlider({ axis: event.target.value }));
document.getElementById('slider-invert').addEventListener('change', event => Editor.setSlider({ invert: event.target.checked }));
document.getElementById('slider-haptic').addEventListener('change', event => Editor.setSlider({ haptic: event.target.checked }));
document.getElementById('slider-icon').addEventListener('change', event => Editor.setSlider({ icon: event.target.value }));
document.getElementById('slider-step-apply').addEventListener('click', () => Editor.applyNumbers('slider-settings'));
document.getElementById('key-search').addEventListener('input', () => KeyPicker.render());
document.getElementById('key-search').addEventListener('keydown', event => {
  if (event.isComposing || event.keyCode === 229 || event.currentTarget.value) return;
  const key = { Enter: 'ENTER', Backspace: 'BACKSPACE' }[event.key];
  if (!key) return;
  event.preventDefault();
  event.currentTarget.value = KeyPicker.label(key);
  KeyPicker.render();
});
document.getElementById('editor-delete').addEventListener('click', () => Editor.removeKey());
document.getElementById('editor-setkey').addEventListener('click', () => Editor.setKey());
document.getElementById('editor-setlabel').addEventListener('click', () => Editor.setLabel());
document.getElementById('editor-style').addEventListener('click', () => Editor.openStyle());
document.getElementById('style-follow-theme').addEventListener('click', () => {
  const key = Editor.currentKey();
  if (key) Editor.setStyle(key.id, key.color, key.corner, key.opacity, false);
});
document.querySelectorAll('#shape-buttons button').forEach(b => {
  b.addEventListener('click', () => {
    const key = Editor.currentKey();
    if (key) Editor.setStyle(key.id, key.color, parseFloat(b.dataset.corner), key.opacity);
  });
});
document.querySelectorAll('#opacity-buttons button').forEach(b => {
  b.addEventListener('click', () => {
    const key = Editor.currentKey();
    if (key) Editor.setStyle(key.id, key.color, key.corner, parseFloat(b.dataset.opacity));
  });
});
