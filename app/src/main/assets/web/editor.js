// 编辑器：渲染、点选、拖动/缩放、撤销/重置、网格、加删键、改键值/文字，通过桥驱动原生 LayoutEditorState。
const Editor = {
  snap: false,
  selectedId: null,
  drag: null,
  COLORS: ['#223a49', '#4a6b52', '#6b4a4a', '#4a5570', '#6b604a', '#544a70', '#3a3a3a', '#704a63'],

  async enter() {
    try {
      const r = await Bridge.call('editorLoad');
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
  },

  down(e, el, id, mode) {
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    this.selectedId = id;
    this.applySelection();
    Bridge.call('editorBeginDrag', { id });
    const rect = document.getElementById('editor-canvas').getBoundingClientRect();
    this.drag = {
      id, mode,
      startX: parseFloat(el.dataset.x), startY: parseFloat(el.dataset.y),
      startW: parseFloat(el.dataset.width), startH: parseFloat(el.dataset.height),
      startPointerX: e.clientX, startPointerY: e.clientY,
      rectWidth: rect.width, rectHeight: rect.height,
    };
    const move = (ev) => this.move(ev, el);
    const up = (ev) => this.up(ev, el, move, up);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  },

  move(e, el) {
    if (!this.drag) return;
    const dx = (e.clientX - this.drag.startPointerX) / this.drag.rectWidth;
    const dy = (e.clientY - this.drag.startPointerY) / this.drag.rectHeight;
    if (this.drag.mode === 'resize') {
      el.dataset.width = this.drag.startW + dx;
      el.dataset.height = this.drag.startH + dy;
      this.place(el);
      Bridge.call('editorResizeBy', { dw: dx, dh: dy, minW: 44 / this.drag.rectWidth, minH: 44 / this.drag.rectHeight });
    } else {
      el.dataset.x = this.drag.startX + dx;
      el.dataset.y = this.drag.startY + dy;
      this.place(el);
      Bridge.call('editorMoveBy', { dx, dy, snap: this.snap });
    }
  },

  async up(e, el, move, up) {
    el.removeEventListener('pointermove', move);
    el.removeEventListener('pointerup', up);
    el.removeEventListener('pointercancel', up);
    if (!this.drag) return;
    const dragId = this.drag.id;
    this.drag = null;
    const r = await Bridge.call('editorFinishDrag', { commit: true });
    const b = r.buttons.find(x => x.id === dragId);
    if (b) { el.dataset.x = b.x; el.dataset.y = b.y; el.dataset.width = b.width; el.dataset.height = b.height; this.place(el); }
  },

  async undo() { const r = await Bridge.call('editorUndo'); this.render(r.buttons); },
  async reset() { const r = await Bridge.call('editorReset'); this.render(r.buttons); },

  toggleGrid() {
    this.snap = !this.snap;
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
      s.addEventListener('click', () => this.setStyle(key.id, c, key.corner, key.opacity));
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
