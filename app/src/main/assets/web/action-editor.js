const ActionEditor = {
  open(kind, control=null) {
    this.kind=kind;this.id=control?.id || '';
    this.named = kind !== 'chord' || !EditorHelpers.automaticChord(control, action=>TouchpadSettings.label(action));
    this.steps=JSON.parse(JSON.stringify(control?.actions || [{action:kind==='chord'?'CTRL+C':'SPACE',holdMs:60,delayMs:100}]));
    document.getElementById('action-name').value=control?.label || (kind==='chord'?'Ctrl + C':'顺序宏');
    document.getElementById('action-name').removeAttribute('aria-invalid');
    this.baseline=this.snapshot();
    document.getElementById('action-name').oninput=event=>{
      event.target.removeAttribute('aria-invalid');
      document.getElementById('action-editor-msg').textContent='';
      this.named=this.kind!=='chord' || event.target.value!==TouchpadSettings.label(this.steps[0].action).slice(0,24);
    };
    document.getElementById('action-editor-title').textContent=kind==='chord'?'组合键':'顺序宏';
    document.getElementById('action-help').textContent=kind==='chord'?'按住时同时按下这些键，松手释放。应用后保存布局。':'轻点后顺序执行一次；再次触发会重新开始。打开控制舱、退出或断线会停止。应用后保存布局。';
    document.getElementById('action-step-add').hidden=kind==='chord';
    document.getElementById('action-editor-msg').textContent='';this.render();Modal.open('action-editor');
  },
  snapshot() {
    return JSON.stringify([document.getElementById('action-name').value,this.steps]);
  },
  requestClose() {
    if (document.getElementById('action-save').disabled) return;
    if (this.snapshot()===this.baseline) { Modal.close('action-editor'); return; }
    Editor.confirmDraft('应用修改后的'+(this.kind==='chord'?'组合键':'顺序宏')+'？',
      ()=>this.save(), ()=>Modal.close('action-editor'));
  },
  stepLabel(index) {
    return (this.kind==='macro' ? (index+1)+'. ' : '') + TouchpadSettings.label(this.steps[index].action);
  },
  render(focusIndex = null) {
    document.getElementById('action-editor-msg').textContent='';
    const list=document.getElementById('action-steps');list.replaceChildren();
    this.rows=[];
    this.steps.forEach((step,index)=>{
      const card=document.createElement('div');card.className='action-step';
      const choose=document.createElement('button');choose.textContent=this.stepLabel(index);
      this.rows.push({choose});
      choose.onclick=()=>this.pick(index);card.append(choose);
      if(this.kind==='macro') {
        const fields=document.createElement('div');fields.className='action-timing';
        for(const [key,title,min,max] of [['holdMs','按住（毫秒）',20,2000],['delayMs','后续间隔（毫秒）',0,5000]]) {
          const label=document.createElement('label');label.textContent=title;
          const input=document.createElement('input');Object.assign(input,{type:'number',min,max,step:1,value:step[key] ?? ''});input.inputMode='numeric';input.setAttribute('aria-label',`步骤 ${index+1} ${title}`);
          this.rows[index][key]=input;
          if(key==='delayMs' && index===this.steps.length-1){input.value=0;input.disabled=true;}
          input.oninput=()=>{
            step[key]=input.value==='' ? null : Number(input.value);
            input.removeAttribute('aria-invalid');
            document.getElementById('action-editor-msg').textContent='';
          };
          label.append(input);fields.append(label);
        }
        card.append(fields);
        const tools=document.createElement('div');tools.className='sheet-actions sheet-actions-three';
        for(const [title,delta] of [['上移',-1],['下移',1],['删除',0]]) {
          const button=document.createElement('button');button.textContent=title;if(!delta)button.classList.add('sheet-danger');
          button.setAttribute('aria-label',title+'第 '+(index+1)+' 步');
          button.disabled=delta<0?index===0:delta>0?index===this.steps.length-1:false;
          button.onclick=()=>{
            if(!delta)this.steps.splice(index,1);
            else [this.steps[index],this.steps[index+delta]]=[this.steps[index+delta],this.steps[index]];
            this.render(Math.min(index+delta,this.steps.length-1));
          };tools.append(button);
        }
        card.append(tools);
      }
      list.append(card);
    });
    document.getElementById('action-step-add').disabled=this.steps.length>=32;
    if(focusIndex!==null)(this.rows[focusIndex]?.choose || document.getElementById('action-step-add')).focus();
  },
  pick(index) {
    this.picking=index;this.modifiers=new Set(this.steps[index].action.split('+').slice(0,-1));
    this.main=this.steps[index].action.split('+').at(-1);
    const list=document.getElementById('keyboard-action-modifiers');list.replaceChildren();
    // Imported actions can also contain right-hand modifiers. Keep those editable.
    for(const key of new Set(['CTRL','SHIFT','ALT','WIN',...this.modifiers])) {
      const button=document.createElement('button');button.textContent=KeyPicker.label(key);button.dataset.modifier=key;
      button.setAttribute('aria-pressed',String(this.modifiers.has(key)));
      button.onclick=()=>{
        const error=document.getElementById('keyboard-action-error');
        error.textContent='';
        if(this.modifiers.has(key))this.modifiers.delete(key);
        else if(this.modifiers.size>=4){error.textContent='最多选择 4 个修饰键';return;}
        else this.modifiers.add(key);
        button.setAttribute('aria-pressed',String(this.modifiers.has(key)));
      };list.append(button);
    }
    document.getElementById('keyboard-action-error').textContent='';Modal.open('keyboard-action-picker');
  },
  invalid(message, target) {
    document.getElementById('action-editor-msg').textContent=message;
    window.showAppMessage(message);
    if(target.type==='number' || target.id==='action-name')target.setAttribute('aria-invalid','true');
    target.focus();
  },
  async save() {
    const button=document.getElementById('action-save');
    if(button.disabled)return;
    const name=document.getElementById('action-name');
    const label=name.value.trim();
    if(!label)return this.invalid('请输入动作名称',name);
    if(!this.steps.length)return this.invalid('请至少添加一个步骤',document.getElementById('action-step-add'));
    const actions=this.steps.map((step,index)=>({...step,delayMs:index===this.steps.length-1?0:step.delayMs}));
    if(this.kind==='macro') {
      let total=0;
      for(const [index,{holdMs,delayMs}] of actions.entries()) {
        const row=this.rows[index];
        if(!Number.isInteger(holdMs) || holdMs<20 || holdMs>2000)
          return this.invalid(`第 ${index+1} 步的按住时间应为 20 至 2000 毫秒的整数`,row.holdMs);
        if(!Number.isInteger(delayMs) || delayMs<0 || delayMs>5000)
          return this.invalid(`第 ${index+1} 步的间隔应为 0 至 5000 毫秒的整数`,row.delayMs);
        total+=holdMs+delayMs;
      }
      if(total>30000)return this.invalid(`当前总时长 ${total} 毫秒，请缩短至 30000 毫秒以内`,this.rows[0].choose);
    }
    button.disabled=true;
    try {
      const r=await Bridge.call('editorSetAction',{id:this.id,kind:this.kind,label,actions});
      Editor.selectedId=r.selectedId;Editor.render(r.buttons);Modal.close('action-editor');
    } catch(e){document.getElementById('action-editor-msg').textContent=e.message;}
    finally {button.disabled=false;}
  },
};
document.getElementById('keyboard-action-main').onclick=()=>{
  const modified=ActionEditor.modifiers.size>0;
  const error=document.getElementById('keyboard-action-error');
  if(ActionEditor.kind==='chord' && !modified){error.textContent='组合键至少选择一个修饰键';return;}
  error.textContent='';
  KeyPicker.open(key=>{
    const index=ActionEditor.picking;
    ActionEditor.steps[index].action=[...ActionEditor.modifiers,key].join('+');
    const label=ActionEditor.stepLabel(index);
    if(ActionEditor.kind==='chord' && !ActionEditor.named)document.getElementById('action-name').value=label.slice(0,24);
    // Change the opener in place so closing the picker restores focus to this step.
    ActionEditor.rows[index].choose.textContent=label;
    Modal.close('keyboard-action-picker');
  },ActionEditor.main,false,key=>EditorHelpers.validMainKey(key,ActionEditor.kind,modified));
};
document.getElementById('action-save').onclick=()=>ActionEditor.save();
document.getElementById('action-step-add').onclick=()=>{ActionEditor.steps.push({action:'SPACE',holdMs:60,delayMs:100});ActionEditor.render(ActionEditor.steps.length-1);};
for(const kind of ['chord','macro'])document.getElementById('editor-add-'+kind).onclick=()=>{Modal.close('editor-add-sheet');ActionEditor.open(kind);};
