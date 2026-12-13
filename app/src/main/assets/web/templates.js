const Templates = {
  async open() {
    Layouts.action = null;
    this.message('');
    Modal.open('template-manager');
    await this.refresh();
  },

  message(text) {
    const status = document.getElementById('template-manager-msg');
    status.textContent = text;
    if (text && Modal.top() === 'template-manager') status.scrollIntoView({ block: 'nearest' });
  },

  async refresh(message = '', focusId = null) {
    const list = document.getElementById('template-manager-list');
    const request = this.request = (this.request || 0) + 1;
    list.setAttribute('aria-busy', 'true');
    const status = document.getElementById('template-manager-msg');
    list.before(status);
    list.replaceChildren();
    try {
      const data = await Bridge.call('listTemplates');
      if (request !== this.request) return;
      const items = Layouts.entries(data.items);
      let target;
      for (const [index, item] of items.entries()) {
        const row = document.createElement('div');
        row.className = 'template-item';
        const title = document.createElement('strong');
        title.textContent = item.displayName;
        const tools = document.createElement('div');
        tools.className = 'sheet-actions sheet-actions-three';
        const actions = [
          ['用它新建', () => this.use(item)],
          ['重命名', () => this.rename(item)],
          ['删除', () => this.remove(item, items[index + 1]?.id || items[index - 1]?.id)],
        ];
        for (const [label, action] of actions) {
          const button = document.createElement('button');
          button.textContent = label;
          button.setAttribute('aria-label', label + ' · ' + item.displayName);
          button.onclick = action;
          if (label === '用它新建') button.classList.add('primary');
          if (label === '删除') button.classList.add('sheet-danger');
          tools.append(button);
        }
        row.append(title, tools);
        list.append(row);
        if (message && (focusId ? item.id === focusId : item === items.at(-1))) target = row;
      }
      if (message && Modal.top() === 'template-manager') {
        if (target) target.before(status);
        (target?.querySelector('button') || document.getElementById('template-save-current')).focus();
      }
      this.message(message || (items.length ? '' : '还没有模板，可添加当前布局。'));
    } catch (error) {
      if (request === this.request) this.message((message ? message + '。' : '') + '模板读取失败。' + error.message);
    } finally {
      if (request === this.request) list.removeAttribute('aria-busy');
    }
  },

  saveCurrent() {
    const inManager = Modal.top() === 'template-manager';
    Layouts.promptName('保存当前布局为模板', name => Bridge.call('saveTemplate', { name }), '', name => {
      const message = '已保存模板「' + name + '」';
      if (inManager) return this.refresh(message);
      else Layouts.msg(message);
    });
  },

  rename(item) {
    Layouts.promptName('重命名模板', name => Bridge.call('renameTemplate', { templateId: item.id, name }),
      item.name, name => this.refresh('已重命名为「' + name + '」', item.id));
  },

  remove(item, neighborId) {
    document.getElementById('template-remove-name').textContent = '删除「' + item.displayName + '」？';
    Modal.open('template-remove-confirm');
    const owner = Modal.stack.at(-1);
    const button = document.getElementById('template-remove-yes');
    button.onclick = async () => {
      button.disabled = true;
      try {
        await Bridge.call('deleteTemplate', { templateId: item.id });
        if (owner !== Modal.stack.at(-1)) { await this.refresh(); return; }
        Modal.close('template-remove-confirm');
        await this.refresh('已删除模板「' + item.displayName + '」', neighborId);
      } catch (error) {
        if (owner !== Modal.stack.at(-1)) return;
        Modal.close('template-remove-confirm');
        this.message(error.message);
      }
      finally { button.disabled = false; }
    };
  },

  use(item) {
    Layouts.promptName('用模板新建布局', name => Bridge.call('createLayout', { name, templateId: item.id }),
      item.name, name => {
        Modal.close('template-manager');
        return Layouts.changed('已创建并选中「' + name + '」');
      });
  },
};

document.getElementById('template-manager-title').textContent = '管理模板';
document.getElementById('template-remove-no').onclick = () => Modal.close('template-remove-confirm');
document.getElementById('layout-save-template').onclick = () => Templates.saveCurrent();
document.getElementById('layout-manage-templates').onclick = () => Templates.open();
document.getElementById('template-save-current').onclick = () => Templates.saveCurrent();
