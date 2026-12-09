// 布局管理：列表/切换/新建/复制/重命名/删除/导入导出，通过桥操作原生 LayoutCollection。
const Layouts = {
  deleteTarget: null,
  async open() {
    document.getElementById('layout-msg').textContent = '';
    await this.refresh();
    Modal.open('layout-manager');
  },

  close() { Modal.close('layout-manager'); },

  msg(m) { document.getElementById('layout-msg').textContent = m || ''; },

  async refresh() {
    const list = document.getElementById('layout-list');
    list.innerHTML = '';
    const r = await Bridge.call('listLayouts');
    document.getElementById('layout-delete').disabled = r.layouts.length <= 1;
    r.layouts.forEach(name => {
      const b = document.createElement('button');
      b.textContent = name + (name === r.selected ? '（当前）' : '');
      b.setAttribute('aria-current', String(name === r.selected));
      b.addEventListener('click', () => this.select(name));
      list.appendChild(b);
    });
  },

  async select(name) {
    try { await Bridge.call('selectLayout', { name }); this.msg(''); }
    catch (e) { this.msg(e.message); }
    await this.refresh();
    if (typeof refreshStatus === 'function') refreshStatus();
  },

  create() {
    this.pickTemplate(template =>
      this.promptName('新建布局 · ' + template, name =>
        Bridge.call('createLayout', { name, template })
          .then(() => { this.msg('已创建'); this.refresh(); refreshStatus(); })));
  },

  copy() {
    this.promptName('复制布局', name =>
      Bridge.call('copyLayout', { name })
        .then(() => { this.msg('已复制'); this.refresh(); refreshStatus(); }));
  },

  rename() {
    Bridge.call('listLayouts').then(r =>
      this.promptName('重命名布局', name =>
        Bridge.call('renameLayout', { name })
          .then(() => { this.msg('已重命名'); this.refresh(); refreshStatus(); }), r.selected));
  },

  async remove() {
    try {
      const r = await Bridge.call('listLayouts');
      if (r.layouts.length <= 1) { this.msg('至少保留一个布局'); return; }
      this.deleteTarget = r.selected;
      document.getElementById('layout-delete-description').textContent = `要删除「${r.selected}」及其横竖屏布局吗？删除后无法撤销。`;
      document.getElementById('layout-delete-msg').textContent = '';
      Modal.open('layout-delete-confirm');
    }
    catch (e) { this.msg(e.message); }
  },

  async confirmRemove() {
    const button = document.getElementById('layout-delete-yes');
    button.disabled = true;
    try {
      await Bridge.call('deleteLayout', { name: this.deleteTarget });
      Modal.close('layout-delete-confirm');
      this.deleteTarget = null;
      this.msg('布局已删除');
      await this.refresh();
      refreshStatus();
    } catch (e) { document.getElementById('layout-delete-msg').textContent = e.message; }
    finally { button.disabled = false; }
  },

  async exportJson() {
    try { await Bridge.call('exportLayouts'); this.msg('布局已导出到选择的位置'); }
    catch (e) { if (e.message !== '已取消文件选择') this.msg(e.message); }
  },

  async importJson() {
    try { const r = await Bridge.call('importLayouts'); this.msg(`已导入 ${r.count} 套布局，新布局已切换为当前布局`); this.refresh(); refreshStatus(); }
    catch (e) { if (e.message !== '已取消文件选择') this.msg(e.message); }
  },

  pickTemplate(callback) {
    const modal = document.getElementById('template-picker');
    const list = document.getElementById('template-list');
    list.innerHTML = '';
    ['方向键', 'WASD', '阅读', '空白'].forEach(t => {
      const b = document.createElement('button');
      b.textContent = t;
      b.addEventListener('click', () => { Modal.close('template-picker'); callback(t); });
      list.appendChild(b);
    });
    Modal.open('template-picker');
  },

  promptName(title, callback, initial) {
    const modal = document.getElementById('name-modal');
    document.getElementById('name-modal-title').textContent = title;
    const input = document.getElementById('name-input');
    input.value = initial || '';
    Modal.open('name-modal');
    document.getElementById('name-msg').textContent = '';
    document.getElementById('name-ok').onclick = async () => {
      const button = document.getElementById('name-ok');
      button.disabled = true;
      try { await callback(input.value.trim()); Modal.close('name-modal'); }
      catch (error) { document.getElementById('name-msg').textContent = error.message; }
      finally { button.disabled = false; }
    };
    document.getElementById('name-cancel').onclick = () => { Modal.close('name-modal'); };
  },
};

document.getElementById('layout-create').addEventListener('click', () => Layouts.create());
document.getElementById('layout-copy').addEventListener('click', () => Layouts.copy());
document.getElementById('layout-rename').addEventListener('click', () => Layouts.rename());
document.getElementById('layout-delete').addEventListener('click', () => Layouts.remove());
document.getElementById('layout-delete-yes').addEventListener('click', () => Layouts.confirmRemove());
document.getElementById('layout-delete-no').addEventListener('click', () => Modal.close('layout-delete-confirm'));
document.getElementById('layout-export').addEventListener('click', () => Layouts.exportJson());
document.getElementById('layout-import').addEventListener('click', () => Layouts.importJson());
