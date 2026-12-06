// 编辑器：渲染、点选、拖动/缩放、撤销/重置、网格、加删键、改键值/文字，通过桥驱动原生 LayoutEditorState。
const Editor = {
  snap: false,
  selectedId: null,
  drag: null,
  COLORS: ['#607254', '#a6593e', '#e8c79c', '#c5c6a0', '#d3a49b', '#857489', '#615147', '#223a49'],

  async enter() {
    try {
      if (this.drag) await this.finish(false);
      const r = await Bridge.call('editorLoad');
      this.orientation = r.orientation;
      this.selectedId = null;
      this.render(r.buttons);
      this.setMsg('');
      document.getElementById('home').hidden = true;
      document.getElementById('editor').hidden = false;
    } catch (e) {
      document.getElementById('status').textContent = '无法打开编辑器：' + e.message;
    }
  },

  exit(save) {
    const finish = () => {
      document.getElementById('editor').hidden = true;
      document.getElementById('home').hidden = false;
      if (typeof refreshStatus === 'function') refreshStatus();
    };
    if (save) Bridge.call('editorSave').then(finish).catch(e => this.setMsg(e.message));
    else Bridge.call('editorCancel').then(finish);
  },

  setMsg(m) { document.getElementById('editor-msg').textContent = m || ''; },

  render(buttons) {
    const canvas = document.getElementById('editor-canvas');
    canvas.innerHTML = '';
    buttons.forEach(b => {
      const el = document.createElement('div');
      el.className = 'edit-key';
      el.dataset.id = b.id;
      el.dataset.x = b.x; el.dataset.y = b.y;
      el.dataset.width = b.width; el.dataset.height = b.height;
      el.dataset.color = b.color;
      el.dataset.corner = b.corner;
      el.dataset.opacity = b.opacity;
      el.style.background = b.color;
      el.style.color = keyInk(b.color);
      el.style.borderRadius = (b.corner * 50) + '%';
      el.style.opacity = b.opacity;
      const label = document.createElement('span');
      label.className = 'edit-key-label';
      label.textContent = b.label;
      el.appendChild(label);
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
  },

  place(el) {
    el.style.left = (el.dataset.x * 100) + '%';
    el.style.top = (el.dataset.y * 100) + '%';
    el.style.width = (el.dataset.width * 100) + '%';
    el.style.height = (el.dataset.height * 100) + '%';
  },

  applySelection() {
    document.querySelectorAll('.edit-key').forEach(el => {
      el.classList.toggle('selected', el.dataset.id === this.selectedId);
    });
    const selected = Array.from(document.querySelectorAll('.edit-key')).some(el => el.dataset.id === this.selectedId);
    for (const button of document.querySelectorAll('#editor-fine button')) button.disabled = !selected;
  },

  down(e, el, id, mode) {
    if (this.drag || e.button !== 0) return;
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    this.selectedId = id;
    this.applySelection();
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
  },

  showStepLabels() {
    const size = document.getElementById('fine-mode').value === 'size';
    const labels = size ? ['宽−', '宽+', '高−', '高+'] : ['←', '→', '↑', '↓'];
    const names = size ? ['减小宽度', '增加宽度', '减小高度', '增加高度'] : ['左移', '右移', '上移', '下移'];
    document.querySelectorAll('#editor-fine button').forEach((button, i) => {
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

  async undo() { const r = await Bridge.call('editorUndo'); this.render(r.buttons); },
  async reset() { const r = await Bridge.call('editorReset'); this.render(r.buttons); },

  toggleGrid() {
    this.snap = !this.snap;
    document.getElementById('editor-canvas').classList.toggle('grid-on', this.snap);
    document.getElementById('editor-grid').setAttribute('aria-pressed', String(this.snap));
    document.getElementById('editor-grid').textContent = this.snap ? '网格：开' : '网格：关';
  },

  addKey() {
    this.pickKey(key => Bridge.call('editorAddKey', { key })
      .then(r => this.render(r.buttons)).catch(e => this.setMsg(e.message)));
  },

  removeKey() {
    if (!this.selectedId) { this.setMsg('请先点选一个按键'); return; }
    Bridge.call('editorRemove', { id: this.selectedId })
      .then(r => { this.selectedId = null; this.render(r.buttons); })
      .catch(e => this.setMsg(e.message));
  },

  setKey() {
    if (!this.selectedId) { this.setMsg('请先点选一个按键'); return; }
    this.pickKey(key => Bridge.call('editorSetKey', { id: this.selectedId, key })
      .then(r => this.render(r.buttons)).catch(e => this.setMsg(e.message)));
  },

  setLabel() {
    if (!this.selectedId) { this.setMsg('请先点选一个按键'); return; }
    const cur = document.querySelector(`.edit-key[data-id="${this.selectedId}"] .edit-key-label`);
    this.promptText(cur ? cur.textContent : '', label => Bridge.call('editorSetLabel', { id: this.selectedId, label })
      .then(r => this.render(r.buttons)).catch(e => this.setMsg(e.message)));
  },

  pickKey(callback) {
    const modal = document.getElementById('key-picker');
    const list = document.getElementById('key-picker-list');
    list.innerHTML = '';
    Bridge.call('listKeys').then(r => {
      r.keys.forEach(k => {
        const b = document.createElement('button');
        b.textContent = k.label;
        b.className = 'key-option';
        b.addEventListener('click', () => { modal.hidden = true; callback(k.name); });
        list.appendChild(b);
      });
      modal.hidden = false;
    });
  },

  openStyle() {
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
        if (current) this.setStyle(current.id, c, current.corner, current.opacity);
      });
      swatches.appendChild(s);
    });
    document.querySelectorAll('#shape-buttons button').forEach(b => {
      b.classList.toggle('active', parseFloat(b.dataset.corner) === key.corner);
    });
    document.querySelectorAll('#opacity-buttons button').forEach(b => {
      b.classList.toggle('active', parseFloat(b.dataset.opacity) === key.opacity);
    });
    document.getElementById('style-modal').hidden = false;
  },

  currentKey() {
    const el = document.querySelector(`.edit-key[data-id="${this.selectedId}"]`);
    if (!el) return null;
    return {
      id: el.dataset.id,
      color: el.dataset.color,
      corner: parseFloat(el.dataset.corner),
      opacity: parseFloat(el.dataset.opacity),
    };
  },

  setStyle(id, color, corner, opacity) {
    Bridge.call('editorSetStyle', { id, color, corner, opacity })
      .then(r => this.render(r.buttons))
      .catch(e => this.setMsg(e.message));
  },

  promptText(initial, callback) {
    const modal = document.getElementById('label-modal');
    const input = document.getElementById('label-input');
    input.value = initial;
    modal.hidden = false;
    document.getElementById('label-ok').onclick = () => { modal.hidden = true; callback(input.value.trim()); };
    document.getElementById('label-cancel').onclick = () => { modal.hidden = true; };
  },
};

document.getElementById('editor-save').addEventListener('click', () => Editor.exit(true));
document.getElementById('editor-cancel').addEventListener('click', () => Editor.exit(false));
document.getElementById('editor-undo').addEventListener('click', () => Editor.undo());
document.getElementById('editor-reset').addEventListener('click', () => Editor.reset());
document.getElementById('editor-grid').addEventListener('click', () => Editor.toggleGrid());
document.getElementById('fine-mode').addEventListener('change', () => Editor.showStepLabels());
document.querySelectorAll('#editor-fine button').forEach(button =>
  button.addEventListener('click', () => Editor.step(Number(button.dataset.step))));
Editor.showStepLabels();
document.getElementById('editor-add').addEventListener('click', () => Editor.addKey());
document.getElementById('editor-delete').addEventListener('click', () => Editor.removeKey());
document.getElementById('editor-setkey').addEventListener('click', () => Editor.setKey());
document.getElementById('editor-setlabel').addEventListener('click', () => Editor.setLabel());
document.getElementById('editor-style').addEventListener('click', () => Editor.openStyle());
document.getElementById('style-close').addEventListener('click', () => { document.getElementById('style-modal').hidden = true; });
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
document.getElementById('key-picker-cancel').addEventListener('click', () => { document.getElementById('key-picker').hidden = true; });
