// Exercise the real sheet callbacks with an in-memory document and a non-writing bridge.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const elements = new Map(), calls = [], stack = [];
let focused;
function node(tag) {
  return {
    tag, children: [], textContent: '', classList: { add() {} }, dataset: {},
    setAttribute(k,v) { this[k] = v; }, removeAttribute(k) { delete this[k]; },
    append(...children) { this.children.push(...children); },
    replaceChildren(...children) { this.children = children; },
    scrollIntoView() {}, before() {}, focus() { focused = this; },
    select() { this.selected = true; }, click() { this.clicked = true; },
    insertAdjacentHTML() {},
    querySelector(query) {
      if (query === 'span') return node('span');
      const children = this.children.flatMap(child => [child, ...child.children]);
      return children.find(child => query === 'button' ? child.tag === 'button' : child['aria-current'] === 'true');
    },
  };
}
function element(id) {
  if (!elements.has(id)) elements.set(id, node(id));
  return elements.get(id);
}
const fixture = {
  token: 'preview-token', count: 1, skipped: 2, selectedName: '阅读（2）',
  renamed: [{from:'阅读',to:'阅读（2）'}],
};
const context = {
  document: { body: node('body'), createElement: node, getElementById: element },
  DockThumbnails: { svg: () => node('svg') },
  Modal: {
    stack,
    top: () => stack.at(-1)?.id,
    open(id) { stack.push({ id }); },
    close(id) {
      assert.equal(stack.pop().id, id);
      if (id === 'layout-import-confirm') context.Layouts.importClosed();
    },
  },
  refreshStatus() {},
  Bridge: { async call(type, data) {
    calls.push([type, data]);
    if (type === 'importLayouts') return fixture;
    if (type === 'getControlLayouts' || type === 'listLayouts') return {
      items: [{id:'1', name:'阅读',buttons:[]}, {id:'2', name:'阅读',buttons:[{}]}],
      selected:'2', orientation:'portrait',
    };
    if (type === 'listTemplates') return {items: [{id:'t', name:'演示'}]};
    if (type === 'createLayout' && !data.name) throw new Error('请输入名称');
    return {};
  }},
};
vm.createContext(context);
for (const name of ['layouts','templates']) {
  const src = fs.readFileSync(path.join(__dirname, '../../main/assets/web/',name+'.js'),'utf8');
  vm.runInContext(src,context);
}
vm.runInContext('Object.assign(globalThis,{Layouts,Templates})',context);

function delayNext(type) {
  const normal = context.Bridge.call;
  let finish;
  context.Bridge.call = (request, payload) => {
    if (request !== type) return normal(request, payload);
    context.Bridge.call = normal;
    return new Promise(resolve => { finish = resolve; });
  };
  return value => finish(value);
}

(async () => {
  const {Layouts, Templates, Modal} = context;
  await Layouts.open();
  const selected = () => element('layout-list').querySelector('[aria-current="true"]');
  assert.equal(selected().children[1].children[0].textContent, '阅读 · 2/2');
  assert.match(selected().children[1].children[1].textContent, /竖屏 1 个控件/);
  await Layouts.remove();
  assert.equal(element('layout-delete-preview').children[0].tag, 'svg');
  assert.equal(element('layout-delete-preview').children[1].children[0].textContent,'阅读 · 2/2');
  element('layout-delete-no').onclick();
  await Layouts.importJson();
  assert.equal(Modal.top(), 'layout-import-confirm');
  assert.match(element('import-renamed').children[0].textContent,/阅读（2）/);
  assert.match(element('import-skipped').textContent,/2/);
  element('import-cancel').onclick();
  assert.equal(calls.at(-1)[0],'cancelImportLayouts');
  assert.equal(calls.at(-1)[1].token,fixture.token);
  assert.ok(calls.every(([name]) => name !== 'confirmImportLayouts'));
  await Layouts.importJson();
  await Layouts.confirmImport();
  assert.equal(Modal.top(),'layout-manager');
  assert.equal(calls.filter(([type])=>type==='confirmImportLayouts').length,1);
  assert.equal(calls.filter(([type])=>type==='cancelImportLayouts').length,1);
  assert.equal(focused, selected());
  await Templates.open();
  Templates.saveCurrent();
  element('name-input').value = '演示';
  await element('name-ok').onclick();
  assert.equal(Modal.top(),'template-manager');
  assert.equal(element('template-manager-msg').textContent, '已保存模板「演示」');
  Templates.use({id:'t',name:'演示'});
  element('name-input').value = ' ';
  await element('name-ok').onclick();
  assert.equal(Modal.top(),'name-modal');
  assert.match(element('name-msg').textContent,/请输入名称/);
  element('name-input').value = '阅读';
  await element('name-ok').onclick();
  assert.equal(Modal.top(),'layout-manager');
  assert.match(element('layout-msg').textContent,/已创建并选中「阅读」/);
  assert.equal(focused, selected());
  Templates.saveCurrent();
  element('name-input').value = '幻灯片';
  await element('name-ok').onclick();
  assert.equal(Modal.top(),'layout-manager');
  assert.equal(element('layout-msg').textContent,'已保存模板「幻灯片」');

  await Layouts.rename();
  const input = element('name-input');
  assert.equal(focused, input);
  assert.equal(input.selected, true);
  input.onkeydown({ key:'Enter', isComposing:true });
  input.onkeydown({ key:'Enter', keyCode:229 });
  assert.ok(!element('name-ok').clicked);
  input.onkeydown({ key:'Enter', preventDefault() {} });
  assert.ok(element('name-ok').clicked);
  await element('name-ok').onclick();
  assert.equal(calls.find(([request]) => request === 'renameLayout')[1].layoutId, '2');

  // The same modal ID after leaving and returning is a new interaction.
  for (const [read, open, data] of [
    ['listLayouts', () => Layouts.rename(), {}],
    ['getControlLayouts', () => Layouts.remove(), { items: [{}, {}] }],
    ['listTemplates', () => Layouts.pickTemplate(() => {}), { items: [] }],
    ['importLayouts', () => Layouts.importJson(), { ...fixture, token:'stale-preview' }],
  ]) {
    const reply = delayNext(read);
    const task = open();
    Layouts.close();
    await Layouts.open();
    reply(data);
    await task;
    assert.equal(Modal.top(), 'layout-manager');
    assert.equal(element('layout-msg').textContent, '');
  }
  assert.equal(calls.at(-1)[0], 'cancelImportLayouts');
  assert.equal(calls.at(-1)[1].token, 'stale-preview');
  assert.equal(Layouts.importPlan, null);

  const save = delayNext('copyLayout');
  Layouts.copy();
  element('name-input').value = '副本';
  const pendingSave = element('name-ok').onclick();
  element('name-cancel').onclick();
  Layouts.copy();
  element('name-input').value = '另一份';
  save({});
  await pendingSave;
  assert.equal(Modal.top(),'name-modal');
  assert.equal(element('name-input').value, '另一份');
  assert.equal(element('name-ok').disabled, false);
  element('name-cancel').onclick();

  const list = delayNext('listTemplates');
  const pendingList = Templates.open();
  Modal.close('template-manager');
  await Templates.open();
  list({items: [{id:'old',name:'旧模板'}]});
  await pendingList;
  assert.equal(element('template-manager-list').children.length, 1);
  assert.equal(element('template-manager-list').children[0].children[0].textContent, '演示');
  assert.equal(element('template-manager-list')['aria-busy'], undefined);

  const remove = delayNext('deleteTemplate');
  Templates.remove({id:'a',displayName:'甲'});
  const pendingRemove = element('template-remove-yes').onclick();
  element('template-remove-no').onclick();
  Templates.remove({id:'b',displayName:'乙'});
  remove({});
  await pendingRemove;
  assert.equal(Modal.top(), 'template-remove-confirm');
  assert.match(element('template-remove-name').textContent, /乙/);
  console.log('Layout and template sheet regressions passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
