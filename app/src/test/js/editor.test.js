const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const rules = require('../../main/assets/web/editor-helpers.js');

// Exercise the actual panel handlers with a small DOM and no native host.
function fixture() {
  const elements = new Map();
  const create = () => ({
    classList:new Set(),
    dataset:{}, value:'', hidden:true, listeners:{},
    addEventListener(type,fn){ this.listeners[type]=fn; },
    setAttribute(name,value){ this[name]=value; },
    removeAttribute(name){ delete this[name]; },
    getAttribute(name){ return this[name]; },
    children:[],
    querySelectorAll(selector){
      if(selector==='[data-action-modifier^="RIGHT_"]')return this.children.filter(child=>child.dataset.actionModifier?.startsWith('RIGHT_'));
      return [];
    },
    replaceChildren(){this.children.length=0;}, append(...children){this.children.push(...children);},
    appendChild(child){this.children.push(child);}, focus(){context.document.activeElement=this;}, scrollIntoView(){},
    getBoundingClientRect(){ return {width:400,height:700}; },
  });
  const get = id => {
    if (!elements.has(id)) elements.set(id, Object.assign(create(),{id}));
    return elements.get(id);
  };
  Object.assign(get('slider-step'), {min:'4',max:'128'});
  get('showMouseButtons').type='checkbox';
  for (const name of ['pointerSensitivity','scrollStepDp']) get(name).dataset.touchpadSetting=name;
  const stack=[];
  const context = {
    EditorHelpers:rules,
    window:{innerWidth:400,innerHeight:800,showAppMessage(){}},
    document:{
      getElementById:get, createElement:create,
      querySelector(selector) {
        const key=selector.match(/data-touchpad-setting="([^"]+)"/);
        return key ? get(key[1]) : null;
      },
      querySelectorAll(selector) {
        if (selector==='#slider-settings input[type=number]') return [get('slider-step')];
        if (selector==='#touchpad-settings input[type=number]') return [get('pointerSensitivity'),get('scrollStepDp')];
        return [];
      },
    },
    ChoicePicker:{sync(){}},
    Modal:{
      open(id){stack.push(id);get(id).hidden=false;},
      close(id){assert.equal(stack.pop(),id);get(id).hidden=true;},
    },
  };
  vm.createContext(context);
  for (const file of ['editor','touchpad-settings','action-editor']) {
    const source=fs.readFileSync(path.join(__dirname,'../../main/assets/web',file+'.js'),'utf8');
    vm.runInContext(source,context,{filename:file+'.js'});
  }
  const state=vm.runInContext('({Editor,KeyPicker,ActionEditor,SliderView,TouchpadSettings})',context);
  state.KeyPicker.keys=[{name:'CTRL',label:'Ctrl'}];
  return {...state,get,context,stack};
}

test('new ordinary key supersedes old selection, including duplicate labels', async () => {
  const {Editor,context}=fixture();
  const a={id:'a',label:'B'}, b={id:'b',label:'B'};
  Editor.buttons=[a]; Editor.selectedId=a.id;
  Editor.pickKey=callback=>callback('B');
  Editor.render=()=>{};
  context.Bridge={call:async()=>({buttons:[a,b]})};
  Editor.addKey();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(Editor.selectedId,'b');
  assert.equal(rules.newId([], {selectedId:'c'}),'c');
});

test('back protects a modified sequence and leaves the clean editor immediately', () => {
  const {ActionEditor,get,stack}=fixture();
  ActionEditor.open('macro');
  ActionEditor.requestClose();
  assert.deepEqual(stack,[]);
  ActionEditor.open('macro');
  get('action-step-add').onclick();
  ActionEditor.requestClose();
  assert.equal(stack.at(-1),'editor-draft-confirm');
  get('editor-draft-stay').onclick();
  assert.equal(ActionEditor.steps.length,2);
  ActionEditor.requestClose();
  get('editor-draft-discard').onclick();
  assert.deepEqual(stack,[]);
});

test('a cleared macro interval survives a redraw and requires an explicit valid value before save', async () => {
  const {ActionEditor,Editor,get,context,stack}=fixture();
  const saved=[];
  context.Bridge={call:async(name,payload)=>{saved.push({name,payload});return {buttons:[]};}};
  Editor.render=()=>{};
  ActionEditor.open('macro');
  get('action-step-add').onclick();
  assert.equal(context.document.activeElement,ActionEditor.rows[1].choose);
  const interval=ActionEditor.rows[0].delayMs;
  interval.value=''; interval.oninput();
  ActionEditor.render();
  const redrawn=ActionEditor.rows[0].delayMs;
  assert.equal(redrawn.value,'');
  await ActionEditor.save();
  assert.equal(redrawn['aria-invalid'],'true');
  assert.equal(context.document.activeElement,redrawn);
  assert.match(get('action-editor-msg').textContent,/第 1 步的间隔/);
  assert.equal(stack.at(-1),'action-editor');
  redrawn.value='4.5'; redrawn.oninput();
  await ActionEditor.save();
  assert.equal(saved.length,0);
  redrawn.value='0'; redrawn.oninput();
  await ActionEditor.save();
  assert.equal(saved[0].name,'editorSetAction');
  assert.equal(saved[0].payload.actions[0].delayMs,0);
  assert.equal(saved[0].payload.actions[1].delayMs,0);
  assert.deepEqual(stack,[]);
});

test('name, step count, individual durations and total duration are validated without leaving the draft', async () => {
  const {ActionEditor,get,context,stack}=fixture();
  ActionEditor.open('macro');
  get('action-name').value='  ';
  await ActionEditor.save();
  assert.equal(context.document.activeElement,get('action-name'));
  get('action-name').value='长动作';
  ActionEditor.steps=[]; ActionEditor.render();
  await ActionEditor.save();
  assert.equal(context.document.activeElement,get('action-step-add'));
  ActionEditor.steps=Array.from({length:6},()=>({action:'SPACE',holdMs:2000,delayMs:5000}));
  ActionEditor.render();
  const first=ActionEditor.rows[0].holdMs;
  first.value='19'; first.oninput();
  await ActionEditor.save();
  assert.equal(context.document.activeElement,first);
  first.value='2000'; first.oninput();
  await ActionEditor.save();
  assert.match(get('action-editor-msg').textContent,/37000/);
  assert.equal(stack.at(-1),'action-editor');
});

test('a saved automatic chord follows its action, a manual name survives', () => {
  for (const [label,expected] of [['Ctrl + C','Ctrl + B'],['加粗','加粗']]) {
    const {ActionEditor,KeyPicker,get}=fixture();
    ActionEditor.open('chord',{id:'1',label,actions:[{action:'CTRL+C'}]});
    const opener=ActionEditor.rows[0].choose;
    ActionEditor.pick(0);
    KeyPicker.open=(callback,current,describe,allowed)=>{
      assert.equal(current,'C');
      assert.equal(allowed('WHEEL_UP'),false);
      assert.equal(allowed('B'),true);
      callback('B');
    };
    get('keyboard-action-main').onclick();
    assert.equal(get('action-name').value,expected);
    assert.equal(ActionEditor.rows[0].choose,opener);
    assert.equal(opener.textContent,'Ctrl + B');
    assert.equal(ActionEditor.steps[0].action,'CTRL+B');
  }
});

test('imported right modifiers can be removed and pinch mapping updates keep the original opener', () => {
  const {Editor,TouchpadSettings,ActionEditor,get}=fixture();
  const touchpad={pinchOut:'RIGHT_CTRL+WHEEL_UP'};
  Editor.currentKey=()=>({touchpad});
  TouchpadSettings.open();
  const opener=get('touchpad-action-bindings').children[0];
  opener.onclick();
  const right=get('touchpad-action-modifiers').children[0];
  assert.equal(right.dataset.actionModifier,'RIGHT_CTRL');
  right.onclick();
  assert.equal(TouchpadSettings.modifiers.size,0);
  touchpad.pinchOut='WHEEL_DOWN';
  TouchpadSettings.refresh();
  assert.equal(get('touchpad-action-bindings').children[0],opener);
  assert.equal(opener.children[1].textContent,'WHEEL DOWN');
  ActionEditor.open('chord',{id:'a',label:'复制',actions:[{action:'RIGHT_CTRL+C'}]});
  ActionEditor.pick(0);
  const toggles=get('keyboard-action-modifiers').children;
  const ctrl=toggles.find(button=>button.dataset.modifier==='RIGHT_CTRL');
  assert.equal(ctrl['aria-pressed'],'true');
  ctrl.onclick();
  assert.equal(ctrl['aria-pressed'],'false');
});

test('keyboard focus follows the binding when a slider or gesture mapping is changed or cleared', () => {
  const {Editor,get,context}=fixture();
  const slider={id:'s',label:'音量',slider:{positive:'VOLUME_UP',step:16,axis:'vertical',invert:false}};
  const gesture={id:'g',label:'手势区',gestures:{up:'A'}};
  Editor.buttons=[slider,gesture];
  Editor.selectedId='s';
  Editor.renderSliderSettings();
  const sliders=get('slider-bindings');
  sliders.children[0].children[2].focus();
  slider.slider.positive='';
  Editor.renderSliderSettings();
  assert.equal(context.document.activeElement,sliders.children[0].children[1]);
  Editor.selectedId='g';
  Editor.renderGestures();
  const gestures=get('gesture-directions');
  gestures.children[0].children[1].focus();
  gesture.gestures.up='B';
  Editor.renderGestures();
  assert.equal(context.document.activeElement,gestures.children[0].children[1]);
  assert.match(context.document.activeElement['aria-label'],/上滑，B/);
});

test('step draft survives re-render and rotation; back checks dirty and invalid values', async () => {
  const {Editor,get,stack,SliderView}=fixture();
  const item={id:'s',label:'PPT 音量',slider:{step:16,axis:'vertical',invert:false}};
  assert.equal(SliderView.displayName(item),'PPT 音量');
  Editor.selectedId=item.id; Editor.buttons=[item]; Editor.currentKey=()=>item;
  Editor.openSlider();
  const input=get('slider-step');
  input.value='24';
  item.slider.invert=true;
  Editor.renderSliderSettings();
  Editor.orientation='landscape';
  Editor.renderSliderSettings();
  assert.equal(input.value,'24');
  Editor.requestSettingsClose('slider-settings');
  assert.equal(stack.at(-1),'editor-draft-confirm');
  get('editor-draft-stay').onclick();
  input.value='';
  await Editor.applyNumbers('slider-settings',true);
  assert.equal(input['aria-invalid'],'true');
  assert.equal(stack.at(-1),'slider-settings');
  input.value='24';
  Editor.setSlider=async changes=>{ Object.assign(item.slider,changes); return true; };
  await Editor.applyNumbers('slider-settings');
  assert.equal(item.slider.step,24);
  Editor.requestSettingsClose('slider-settings');
  assert.deepEqual(stack,[]);
});

test('touchpad drafts survive re-render and native float precision does not trigger false changes', () => {
  const {Editor,get,stack}=fixture();
  const touchpad={pointerSensitivity:Math.fround(1.3),scrollStepDp:16};
  Editor.currentKey=()=>({label:'触控板',touchpad,width:.8,height:.7});
  Editor.openTouchpad(true);
  assert.equal(get('pointerSensitivity').value,'1.3');
  Editor.requestSettingsClose('touchpad-settings');
  assert.deepEqual(stack,[]);
  Editor.openTouchpad();
  get('pointerSensitivity').value='2.4'; get('scrollStepDp').value='21';
  Editor.renderTouchpadSettings();
  assert.equal(get('pointerSensitivity').value,'2.4');
  assert.equal(get('scrollStepDp').value,'21');
  Editor.requestSettingsClose('touchpad-settings');
  assert.equal(stack.at(-1),'editor-draft-confirm');
});

test('touchpad size advice uses controller geometry and respects hidden mouse buttons', () => {
  const {Editor,get}=fixture();
  const pad={label:'触控板',width:.8,height:.23,touchpad:{showMouseButtons:true}};
  Editor.currentKey=()=>pad;
  Editor.openTouchpad();
  const warning=get('touchpad-size-warning');
  assert.equal(warning.hidden,true); // 184px in the controller, only 161px in the editor.
  pad.height=.14;
  pad.touchpad.showMouseButtons=false;
  Editor.renderTouchpadSettings();
  assert.equal(warning.hidden,false);
  assert.doesNotMatch(warning.textContent,/左右键/);
});

test('Tab and Shift+Tab are not recorded into an empty search box', () => {
  const input=fixture().get('key-search');
  for (const shiftKey of [false,true]) {
    input.listeners.keydown({key:'Tab',shiftKey,currentTarget:input,preventDefault:()=>assert.fail()});
    assert.equal(input.value,'');
  }
});

test('context-specific wheel bindings and inverted horizontal directions', () => {
  assert.equal(rules.validMainKey('WHEEL_UP','macro',true),true);
  assert.equal(rules.validMainKey('WHEEL_UP','touchpad',true),true);
  assert.equal(rules.validMainKey('VOLUME_UP','chord',true),false);
  assert.equal(rules.validMainKey('VOLUME_UP','macro',false),true);
  assert.notEqual(rules.binding('WHEEL_UP'),rules.binding('ARROW_UP'));
  assert.deepEqual(rules.sliderRows({axis:'horizontal',invert:true})[0],['positive','向左滑']);
  assert.deepEqual(rules.sliderRows({axis:'vertical',invert:false})[0],['positive','向上滑']);
});

test('overlapping pads and the hidden corner are detected, touching edges are valid', () => {
  const pad={x:.02,y:.02,width:.85,height:.70};
  const corner=rules.entrance({dockEntryVisible:false},'portrait',400,800,{position:()=>({})});
  assert.equal(rules.overlaps(pad,{...pad}),true);
  assert.equal(rules.overlaps(pad,{...pad,x:.87}),false);
  assert.equal(rules.overlaps(corner,{x:.92,y:0,width:.08,height:.04}),true);
});

test('editor load errors are visible from home and from the dock', async () => {
  const {Editor,get,context}=fixture();
  context.Bridge={call:async()=>{ throw new Error('读取失败'); }};
  assert.equal(await Editor.enter(),false);
  assert.equal(get('home-warning').hidden,false);
  assert.match(get('home-warning').textContent,/读取失败/);
  let message;
  context.window.showAppMessage=text=>{message=text;};
  Editor.returnToController=true;
  assert.equal(await Editor.enter(),false);
  assert.match(message,/读取失败/);
});
