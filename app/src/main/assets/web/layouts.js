// 布局管理：列表/切换/新建/复制/重命名/删除/导入导出，通过桥操作原生 LayoutCollection。
const Layouts = {
  async open() {
    document.getElementById('layout-msg').textContent = '';
    await this.refresh();
    document.getElementById('layout-manager').hidden = false;
  },

  close() { document.getElementById('layout-manager').hidden = true; },

  msg(m) { document.getElementById('layout-msg').textContent = m || ''; },

  async refresh() {
    const list = document.getElementById('layout-list');
    list.innerHTML = '';
    const r = await Bridge.call('listLayouts');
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
          .then(() => { this.msg('已创建'); this.refresh(); refreshStatus(); })
          .catch(e => this.msg(e.message))));
  },

  copy() {
    this.promptName('复制布局', name =>
      Bridge.call('copyLayout', { name })
        .then(() => { this.msg('已复制'); this.refresh(); refreshStatus(); })
        .catch(e => this.msg(e.message)));
  },

  rename() {
    Bridge.call('listLayouts').then(r =>
      this.promptName('重命名布局', name =>
        Bridge.call('renameLayout', { name })
          .then(() => { this.msg('已重命名'); this.refresh(); refreshStatus(); })
          .catch(e => this.msg(e.message)), r.selected));
  },

  async remove() {
    try { await Bridge.call('deleteLayout'); this.msg('已删除'); this.refresh(); refreshStatus(); }
    catch (e) { this.msg(e.message); }
  },

  async exportJson() {
    try { const r = await Bridge.call('exportLayouts'); this.msg('已导出到 ' + r.path); }
    catch (e) { this.msg(e.message); }
  },

  async importJson() {
    try { await Bridge.call('importLayouts'); this.msg('导入成功'); this.refresh(); refreshStatus(); }
    catch (e) { this.msg(e.message); }
  },

  pickTemplate(callback) {
    const modal = document.getElementById('template-picker');
    const list = document.getElementById('template-list');
    list.innerHTML = '';
    ['方向键', 'WASD', '阅读', '空白'].forEach(t => {
      const b = document.createElement('button');
      b.textContent = t;
      b.addEventListener('click', () => { modal.hidden = true; callback(t); });
      list.appendChild(b);
    });
    modal.hidden = false;
  },

  promptName(title, callback, initial) {
    const modal = document.getElementById('name-modal');
    document.getElementById('name-modal-title').textContent = title;
    const input = document.getElementById('name-input');
    input.value = initial || '';
    modal.hidden = false;
    document.getElementById('name-ok').onclick = () => { modal.hidden = true; callback(input.value.trim()); };
    document.getElementById('name-cancel').onclick = () => { modal.hidden = true; };
  },
};

document.getElementById('layout-manager-close').addEventListener('click', () => Layouts.close());
document.getElementById('layout-create').addEventListener('click', () => Layouts.create());
document.getElementById('layout-copy').addEventListener('click', () => Layouts.copy());
document.getElementById('layout-rename').addEventListener('click', () => Layouts.rename());
document.getElementById('layout-delete').addEventListener('click', () => Layouts.remove());
document.getElementById('layout-export').addEventListener('click', () => Layouts.exportJson());
document.getElementById('layout-import').addEventListener('click', () => Layouts.importJson());
document.getElementById('template-picker-cancel').addEventListener('click', () => { document.getElementById('template-picker').hidden = true; });
