const ActionEditor = {
  open(kind, control=null) {
    this.kind=kind;this.id=control?.id || '';this.named=Boolean(control);
    document.getElementById('action-name').oninput=()=>{this.named=true;};
    this.steps=JSON.parse(JSON.stringify(control?.actions || [{action:kind==='chord'?'CTRL+C':'SPACE',holdMs:60,delayMs:100}]));
    document.getElementById('action-name').value=control?.label || (kind==='chord'?'Ctrl + C':'顺序宏');
    document.getElementById('action-editor-title').textContent=kind==='chord'?'组合键':'顺序宏';
    document.getElementById('action-help').textContent=kind==='chord'?'按住时同时按下这些键，松手释放。应用后保存布局。':'轻点后顺序执行一次；再次触发会重新开始。打开控制舱、退出或断线会停止。应用后保存布局。';
    document.getElementById('action-step-add').hidden=kind==='chord';
    document.getElementById('action-editor-msg').textContent='';this.render();Modal.open('action-editor');
  },
  render() {
    const list=document.getElementById('action-steps');list.replaceChildren();
    this.steps.forEach((step,index)=>{
      const card=document.createElement('div');card.className='action-step';
      const choose=document.createElement('button');choose.textContent=(this.kind==='macro'?(index+1)+'. ':'')+TouchpadSettings.label(step.action);
      choose.onclick=()=>this.pick(index);card.append(choose);
      if(this.kind==='macro') {
        const fields=document.createElement('div');fields.className='action-timing';
        for(const [key,title,min,max] of [['holdMs','按住（毫秒）',20,2000],['delayMs','后续间隔（毫秒）',0,5000]]) {
          const label=document.createElement('label');label.textContent=title;
          const input=document.createElement('input');Object.assign(input,{type:'number',min,max,step:10,value:step[key]});input.inputMode='numeric';input.setAttribute('aria-label',`步骤 ${index+1} ${title}`);
          if(key==='delayMs' && index===this.steps.length-1){input.value=0;input.disabled=true;}
          input.oninput=()=>{step[key]=Number(input.value);};label.append(input);fields.append(label);
        }
        card.append(fields);
        const tools=document.createElement('div');tools.className='sheet-actions sheet-actions-three';
        for(const [title,delta] of [['上移',-1],['下移',1],['删除',0]]) {
          const button=document.createElement('button');button.textContent=title;if(!delta)button.classList.add('sheet-danger');
          button.disabled=delta<0?index===0:delta>0?index===this.steps.length-1:false;
          button.onclick=()=>{if(!delta)this.steps.splice(index,1);else [this.steps[index],this.steps[index+delta]]=[this.steps[index+delta],this.steps[index]];this.render();};tools.append(button);
        }
        card.append(tools);
      }
      list.append(card);
    });
    document.getElementById('action-step-add').disabled=this.steps.length>=32;
  },
  pick(index) {
    this.picking=index;this.modifiers=new Set(this.steps[index].action.split('+').slice(0,-1));
    this.main=this.steps[index].action.split('+').at(-1);
    const list=document.getElementById('keyboard-action-modifiers');list.replaceChildren();
    for(const key of ['CTRL','SHIFT','ALT','WIN']) {
      const button=document.createElement('button');button.textContent=KeyPicker.label(key);button.dataset.modifier=key;
      button.setAttribute('aria-pressed',String(this.modifiers.has(key)));
      button.onclick=()=>{if(this.modifiers.has(key))this.modifiers.delete(key);else this.modifiers.add(key);button.setAttribute('aria-pressed',String(this.modifiers.has(key)));};list.append(button);
    }
    document.getElementById('keyboard-action-error').textContent='';Modal.open('keyboard-action-picker');
  },
  async save() {
    const button=document.getElementById('action-save');button.disabled=true;
    try {
      const actions=this.steps.map((step,index)=>({...step,delayMs:index===this.steps.length-1?0:step.delayMs}));
      const r=await Bridge.call('editorSetAction',{id:this.id,kind:this.kind,label:document.getElementById('action-name').value.trim(),actions});
      Editor.selectedId=r.selectedId;Editor.render(r.buttons);Modal.close('action-editor');
    } catch(e){document.getElementById('action-editor-msg').textContent=e.message;}
    finally {button.disabled=false;}
  },
};
document.getElementById('keyboard-action-main').onclick=()=>KeyPicker.open(key=>{
  if(key.startsWith('MOUSE_')){document.getElementById('keyboard-action-error').textContent='请选择键盘按键或滚轮动作';return;}
  if(ActionEditor.kind==='chord' && !ActionEditor.modifiers.size){document.getElementById('keyboard-action-error').textContent='组合键至少选择一个修饰键';return;}
  ActionEditor.steps[ActionEditor.picking].action=[...ActionEditor.modifiers,key].join('+');
  if(ActionEditor.kind==='chord' && !ActionEditor.named)document.getElementById('action-name').value=TouchpadSettings.label(ActionEditor.steps[0].action).slice(0,24);
  ActionEditor.render();Modal.close('keyboard-action-picker');
},ActionEditor.main);
document.getElementById('action-save').onclick=()=>ActionEditor.save();
document.getElementById('action-step-add').onclick=()=>{ActionEditor.steps.push({action:'SPACE',holdMs:60,delayMs:100});ActionEditor.render();};
for(const kind of ['chord','macro'])document.getElementById('editor-add-'+kind).onclick=()=>{Modal.close('editor-add-sheet');ActionEditor.open(kind);};
