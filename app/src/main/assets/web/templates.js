const Templates = {
  async open() { Modal.open('template-manager');await this.refresh(); },
  message(value) { document.getElementById('template-manager-msg').textContent=value || ''; },
  async refresh() {
    const list=document.getElementById('template-manager-list');list.replaceChildren();
    try {
      const {items}=await Bridge.call('listTemplates');this.message(items.length?'':'还没有模板，可添加当前布局。');
      for(const item of items) {
        const row=document.createElement('div');row.className='template-item';
        const title=document.createElement('strong');title.textContent=item.name;row.append(title);
        const tools=document.createElement('div');tools.className='sheet-actions sheet-actions-three';
        for(const [label,action] of [['使用',()=>this.use(item)],['重命名',()=>this.rename(item)],['删除',()=>this.remove(item)]]) {
          const button=document.createElement('button');button.textContent=label;button.onclick=action;if(label==='使用')button.classList.add('primary');if(label==='删除')button.classList.add('sheet-danger');tools.append(button);
        }
        row.append(tools);list.append(row);
      }
    } catch(e){this.message(e.message);}
  },
  saveCurrent() {
    Layouts.promptName('保存当前布局为模板',name=>Bridge.call('saveTemplate',{name}).then(()=>{Layouts.msg('模板已保存');this.refresh();}));
  },
  rename(item) {
    Layouts.promptName('重命名模板',name=>Bridge.call('renameTemplate',{templateId:item.id,name}).then(()=>this.refresh()),item.name);
  },
  remove(item) {
    document.getElementById('template-remove-name').textContent='删除「'+item.name+'」？';Modal.open('template-remove-confirm');
    document.getElementById('template-remove-yes').onclick=async()=>{
      const button=document.getElementById('template-remove-yes');button.disabled=true;
      try {await Bridge.call('deleteTemplate',{templateId:item.id});Modal.close('template-remove-confirm');await this.refresh();}
      catch(e){Modal.close('template-remove-confirm');this.message(e.message);}
      finally {button.disabled=false;}
    };
  },
  use(item) {
    Layouts.promptName('用模板新建布局',name=>Bridge.call('createLayout',{name,templateId:item.id}).then(()=>{Layouts.refresh();refreshStatus();Layouts.msg('已从模板创建布局');}),item.name);
  },
};
document.getElementById('layout-save-template').onclick=()=>Templates.saveCurrent();
document.getElementById('layout-manage-templates').onclick=()=>Templates.open();
document.getElementById('template-save-current').onclick=()=>Templates.saveCurrent();
