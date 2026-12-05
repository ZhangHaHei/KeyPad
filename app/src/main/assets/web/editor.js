// 编辑器：渲染按键、拖动移动，通过桥驱动原生 LayoutEditorState。
const Editor = {
  snap: false,
  drag: null,

  async enter() {
    try {
      const r = await Bridge.call('editorLoad');
      this.render(r.buttons);
      document.getElementById('editor-msg').textContent = '';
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
    if (save) {
      Bridge.call('editorSave').then(finish).catch(e => {
        document.getElementById('editor-msg').textContent = e.message;
      });
    } else {
      Bridge.call('editorCancel').then(finish);
    }
  },

  render(buttons) {
    const canvas = document.getElementById('editor-canvas');
    canvas.innerHTML = '';
    buttons.forEach(b => {
      const el = document.createElement('div');
      el.className = 'edit-key';
      el.textContent = b.label;
      el.dataset.id = b.id;
      el.dataset.x = b.x;
      el.dataset.y = b.y;
      el.dataset.width = b.width;
      el.dataset.height = b.height;
      this.place(el);
      el.addEventListener('pointerdown', (e) => this.down(e, b.id));
      canvas.appendChild(el);
    });
  },

  place(el) {
    el.style.left = (el.dataset.x * 100) + '%';
    el.style.top = (el.dataset.y * 100) + '%';
    el.style.width = (el.dataset.width * 100) + '%';
    el.style.height = (el.dataset.height * 100) + '%';
  },

  down(e, id) {
    e.preventDefault();
    const el = e.target;
    el.setPointerCapture(e.pointerId);
    const rect = document.getElementById('editor-canvas').getBoundingClientRect();
    Bridge.call('editorBeginDrag', { id });
    this.drag = {
      id,
      startX: parseFloat(el.dataset.x),
      startY: parseFloat(el.dataset.y),
      startPointerX: e.clientX,
      startPointerY: e.clientY,
      rectWidth: rect.width,
      rectHeight: rect.height,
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
    el.dataset.x = this.drag.startX + dx;
    el.dataset.y = this.drag.startY + dy;
    this.place(el);
    Bridge.call('editorMoveBy', { dx, dy, snap: this.snap });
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
    if (b) { el.dataset.x = b.x; el.dataset.y = b.y; this.place(el); }
  },
};

document.getElementById('editor-save').addEventListener('click', () => Editor.exit(true));
document.getElementById('editor-cancel').addEventListener('click', () => Editor.exit(false));
