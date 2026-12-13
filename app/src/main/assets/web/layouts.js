// Layouts, templates and backups are separate collections. Only a confirmed import writes data.
const Layouts = {
  deleteTarget: null,
  importPlan: null,

  async open() {
    this.msg('');
    Modal.open('layout-manager');
    await this.refresh();
  },

  close() { Modal.close('layout-manager'); },

  // A sheet may close and reopen with the same ID before the bridge replies.
  // Only the newest read from this particular opening can launch a child sheet.
  beginAction() {
    const owner = Modal.stack.at(-1);
    const action = this.action = {};
    return () => action === this.action && owner === Modal.stack.at(-1);
  },

  msg(text) {
    const status = document.getElementById('layout-msg');
    status.textContent = text;
    if (text && Modal.top() === 'layout-manager') status.scrollIntoView({ block: 'nearest' });
  },

  // Duplicate names are allowed for manually created layouts. Add an ordinal to
  // the presentation only, and always use the stable ID to select or delete.
  entries(items) {
    const counts = new Map(), seen = new Map();
    for (const item of items) counts.set(item.name, (counts.get(item.name) || 0) + 1);
    return items.map(item => {
      const ordinal = (seen.get(item.name) || 0) + 1;
      seen.set(item.name, ordinal);
      const total = counts.get(item.name);
      return { ...item, displayName: total === 1 ? item.name : item.name + ' · ' + ordinal + '/' + total };
    });
  },

  describe(item, orientation, current = false) {
    const container = document.createElement('span');
    container.className = 'layout-description';
    const name = document.createElement('strong');
    name.textContent = item.displayName;
    const detail = document.createElement('small');
    detail.textContent = (current ? '✓ 当前 · ' : '') + (orientation === 'landscape' ? '横屏 ' : '竖屏 ') + item.buttons.length + ' 个控件';
    container.append(name, detail);
    return [DockThumbnails.svg(item, orientation), container];
  },

  async refresh(focus = false, message = '') {
    const list = document.getElementById('layout-list');
    const request = this.request = (this.request || 0) + 1;
    list.setAttribute('aria-busy', 'true');
    list.inert = true;
    try {
      const data = await Bridge.call('getControlLayouts');
      if (request !== this.request) return;
      const rows = [];
      document.getElementById('layout-delete').disabled = data.items.length <= 1;
      for (const item of this.entries(data.items)) {
        const current = item.id === data.selected;
        const row = document.createElement('div');
        row.className = 'layout-row';
        const button = document.createElement('button');
        button.className = 'layout-select';
        button.setAttribute('aria-current', String(current));
        button.append(...this.describe(item, data.orientation, current));
        button.onclick = () => { if (!current) this.select(item.id); };
        row.append(button);
        if (current) {
          const edit = document.createElement('button');
          edit.className = 'layout-edit';
          edit.textContent = '编辑';
          edit.setAttribute('aria-label', '编辑布局 ' + item.displayName);
          edit.onclick = () => { this.close(); Editor.enter(); };
          row.append(edit);
        }
        rows.push(row);
      }
      list.replaceChildren(...rows);
      list.inert = false;
      if (Modal.top() === 'layout-manager') {
        const selected = list.querySelector('[aria-current="true"]');
        if (focus) selected?.focus({ preventScroll: true });
        selected?.scrollIntoView({ block: 'nearest' });
        if (message) this.msg(message);
      }
    } catch (error) {
      if (request !== this.request) return;
      list.replaceChildren();
      this.msg((message ? message + '。' : '') + '布局读取失败，请重新打开列表。' + error.message);
    } finally {
      if (request === this.request) list.removeAttribute('aria-busy');
    }
  },

  changed(message) {
    refreshStatus();
    return this.refresh(true, message);
  },

  async syncAfterDismiss() {
    // A write may already have succeeded when Back dismissed its form.
    refreshStatus();
    if (Modal.stack.some(entry => entry.id === 'template-manager')) await Templates.refresh();
    if (Modal.stack.some(entry => entry.id === 'layout-manager')) await this.refresh();
  },

  async select(layoutId) {
    const active = this.beginAction();
    try {
      await Bridge.call('selectLayout', { layoutId });
      if (!active()) { await this.syncAfterDismiss(); return; }
      this.msg('');
      await this.changed('');
    } catch (error) { if (active()) this.msg('切换失败。' + error.message); }
  },

  create() {
    this.pickTemplate(template =>
      this.promptName('新建布局 · ' + template.displayName, name =>
        Bridge.call('createLayout', { name, ...(template.id ? {templateId: template.id} : {template: '空白'}) }),
        '', name => this.changed('已创建并选中「' + name + '」')));
  },

  copy() {
    this.promptName('复制布局', name => Bridge.call('copyLayout', { name }),
      '', name => this.changed('已复制并选中「' + name + '」'));
  },

  async rename() {
    const active = this.beginAction();
    try {
      const data = await Bridge.call('listLayouts');
      if (!active()) return;
      this.promptName('重命名布局', name => Bridge.call('renameLayout', { layoutId: data.selected, name }),
        data.items.find(item => item.id === data.selected)?.name, name => this.changed('已重命名为「' + name + '」'));
    } catch (error) { if (active()) this.msg(error.message); }
  },

  async remove() {
    const active = this.beginAction();
    try {
      const data = await Bridge.call('getControlLayouts');
      if (!active()) return;
      if (data.items.length <= 1) { this.msg('至少保留一个布局'); return; }
      const current = this.entries(data.items).find(item => item.id === data.selected);
      this.deleteTarget = data.selected;
      document.getElementById('layout-delete-preview').replaceChildren(...this.describe(current, data.orientation));
      document.getElementById('layout-delete-description').textContent = '将删除这套布局的横屏和竖屏内容，删除后无法撤销。';
      document.getElementById('layout-delete-msg').textContent = '';
      Modal.open('layout-delete-confirm');
    } catch (error) { if (active()) this.msg(error.message); }
  },

  async confirmRemove() {
    const owner = Modal.stack.at(-1);
    const button = document.getElementById('layout-delete-yes');
    button.disabled = true;
    try {
      await Bridge.call('deleteLayout', { layoutId: this.deleteTarget });
      if (owner !== Modal.stack.at(-1)) { await this.syncAfterDismiss(); return; }
      Modal.close('layout-delete-confirm');
      this.deleteTarget = null;
      await this.changed('布局已删除');
    } catch (error) {
      if (owner === Modal.stack.at(-1)) document.getElementById('layout-delete-msg').textContent = error.message;
    }
    finally { button.disabled = false; }
  },

  async exportJson() {
    const active = this.beginAction();
    this.msg('');
    try { await Bridge.call('exportLayouts'); if (active()) this.msg('已导出全部布局'); }
    catch (error) { if (active() && error.message !== '已取消文件选择') this.msg(error.message); }
  },

  async importJson() {
    const active = this.beginAction();
    this.msg('');
    try {
      const plan = await Bridge.call('importLayouts');
      if (!active()) {
        await Bridge.call('cancelImportLayouts', { token: plan.token });
        return;
      }
      this.importPlan = plan;
      document.getElementById('import-summary').textContent = '将新增 ' + plan.count + ' 套布局，原有布局不变。导入后选中「' + plan.selectedName + '」。';
      const names = document.getElementById('import-renamed');
      names.replaceChildren();
      for (const {from, to} of plan.renamed) {
        const row = document.createElement('li');
        row.textContent = '「' + from + '」改为「' + to + '」';
        names.append(row);
      }
      document.getElementById('import-duplicates').hidden = plan.renamed.length === 0;
      document.getElementById('import-skipped').textContent = plan.skipped ?
        '已停用的文字控件将跳过，横竖屏共 ' + plan.skipped + ' 个。' : '';
      document.getElementById('import-msg').textContent = '';
      Modal.open('layout-import-confirm');
    } catch (error) { if (active() && error.message !== '已取消文件选择') this.msg(error.message); }
  },

  importClosed() {
    const plan = this.importPlan;
    this.importPlan = null;
    if (plan) Bridge.call('cancelImportLayouts', { token: plan.token }).catch(() => {});
  },

  async confirmImport() {
    const plan = this.importPlan;
    if (!plan) return;
    const confirm = document.getElementById('import-confirm');
    const cancel = document.getElementById('import-cancel');
    confirm.disabled = cancel.disabled = true;
    try {
      await Bridge.call('confirmImportLayouts', { token: plan.token });
      if (this.importPlan === plan) {
        this.importPlan = null;
        Modal.close('layout-import-confirm');
        await this.changed('已导入 ' + plan.count + ' 套布局，当前为「' + plan.selectedName + '」');
      } else await this.syncAfterDismiss();
    } catch (error) {
      if (this.importPlan === plan) document.getElementById('import-msg').textContent = error.message;
    } finally { confirm.disabled = cancel.disabled = false; }
  },

  async pickTemplate(callback) {
    const active = this.beginAction();
    const list = document.getElementById('template-list');
    list.replaceChildren();
    try {
      const {items} = await Bridge.call('listTemplates');
      if (!active()) return;
      for (const item of this.entries(items.length ? items : [{ id: null, name: '空白' }])) {
        const button = document.createElement('button');
        button.textContent = item.displayName;
        button.onclick = () => { Modal.close('template-picker'); callback(item); };
        list.append(button);
      }
      Modal.open('template-picker');
    } catch (error) { if (active()) this.msg('模板读取失败。' + error.message); }
  },

  promptName(title, save, initial, afterSave) {
    this.action = null;
    document.getElementById('name-modal-title').textContent = title;
    const input = document.getElementById('name-input');
    input.value = initial || '';
    input.setAttribute('aria-label', title);
    input.setAttribute('aria-describedby', 'name-msg');
    input.setAttribute('enterkeyhint', 'done');
    Modal.open('name-modal');
    const owner = Modal.stack.at(-1);
    const message = document.getElementById('name-msg');
    message.textContent = '';
    input.focus();
    input.select();
    const button = document.getElementById('name-ok');
    input.onkeydown = event => {
      if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229) return;
      event.preventDefault();
      if (!event.repeat && !button.disabled) button.click();
    };
    input.oninput = () => { message.textContent = ''; };
    button.onclick = async () => {
      const name = input.value.trim();
      button.disabled = true;
      try {
        await save(name);
        if (owner !== Modal.stack.at(-1)) { await this.syncAfterDismiss(); return; }
        Modal.close('name-modal');
        await afterSave(name);
      } catch (error) {
        if (owner === Modal.stack.at(-1)) {
          message.textContent = error.message;
          input.focus();
        }
      }
      finally { button.disabled = false; }
    };
    document.getElementById('name-cancel').onclick = () => Modal.close('name-modal');
  },
};

document.getElementById('layout-create').onclick = () => Layouts.create();
document.getElementById('layout-copy').onclick = () => Layouts.copy();
document.getElementById('layout-rename').onclick = () => Layouts.rename();
document.getElementById('layout-delete').onclick = () => Layouts.remove();
document.getElementById('layout-delete-yes').onclick = () => Layouts.confirmRemove();
document.getElementById('layout-delete-no').onclick = () => Modal.close('layout-delete-confirm');
document.getElementById('layout-export').onclick = () => Layouts.exportJson();
document.getElementById('layout-import').onclick = () => Layouts.importJson();
document.getElementById('import-cancel').onclick = () => Modal.close('layout-import-confirm');
document.getElementById('import-confirm').onclick = () => Layouts.confirmImport();
