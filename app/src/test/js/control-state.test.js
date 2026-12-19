const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

function fixture() {
  const nodes = new Map(), calls = [];
  function element(id) {
    if (!nodes.has(id)) {
      const listeners = {};
      nodes.set(id, {
        dataset: {}, classList: { toggle() {}, add() {}, remove() {} },
        setAttribute(name, value) { this[name] = value; },
        listenerOptions: {},
        addEventListener(name, listener, options) {
          listeners[name] = listener;
          this.listenerOptions[name] = options;
        },
        fire(name, event = {}) { return listeners[name]({ preventDefault() {}, ...event }); },
      });
    }
    return nodes.get(id);
  }
  const context = vm.createContext({
    document: { getElementById: element, querySelectorAll: () => [] },
    Modal: { top: () => null }, KeyPicker: { load: async () => [] },
    ControlDock: { phase: 'controlling', configure() {}, settings: {}, entered() {} },
    Bridge: { async call(name, args) {
      calls.push([name, args]);
      // Even a bridge that returns a token for a preview may not trigger input.
      return name === 'openController' ? { sessionId: 71, buttons: [], hasMappings: true } : { result: 'ACCEPTED' };
    }},
  });
  for (const file of ['control-state.js','controller.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../../main/assets/web', file), 'utf8'), context);
  }
  const { Controller, ControlState, bindControlActivation } =
    vm.runInContext('({Controller, ControlState, bindControlActivation})', context);
  ControlState.init();
  return { controller: Controller, state: ControlState, element, calls, bindControlActivation, context };
}

test('WebView long press is suppressed only on pointer-driven controls', () => {
  const { element } = fixture();
  for (const id of ['pad', 'dock-entrance', 'dock-corner', 'dock-close']) {
    const surface = element(id);
    assert.equal(surface.listenerOptions.touchstart.passive, false);
    for (const cancelable of [true, false]) {
      let prevented = false;
      surface.fire('touchstart', { cancelable, preventDefault() { prevented = true; } });
      assert.equal(prevented, cancelable);
    }
  }
  for (const id of ['controller', 'control-action', 'label-input', 'key-search', 'name-input']) {
    assert.equal('touchstart' in element(id).listenerOptions, false);
  }
});

test('release supersedes a late hold response without arming preview or painting the wrong layer', async () => {
  const { controller, context, element } = fixture();
  const shown = [];
  context.QuickSwitch = { cleanup(){}, capture(){}, present(_,name){shown.push(name);} };
  let resolveHold;
  const reply = layoutName => ({ layoutName, sessionId: 75, buttons: [], hasMappings: true });
  context.Bridge.call = (method, args) => {
    assert.equal(method,'openController');
    assert.equal(args.preview,true);
    return args.quick === 'hold' ? new Promise(r=>{resolveHold=r;}) : Promise.resolve(reply('五键'));
  };
  const hold = controller.enter({quick:'hold',target:'mouse'});
  assert.equal(element('pad').inert,true);
  await controller.enter({quick:'return'});
  resolveHold(reply('鼠标'));
  await hold;
  assert.deepEqual(shown,['五键']);
  assert.equal(controller.sessionId,null);
  assert.equal(element('pad').inert,false);
});

test('failed quick selection reopens current mapping and leaves no stale contacts', async () => {
  const { controller, context, element } = fixture();
  await controller.preview();
  context.ControlDock.handleMessage = text => { element('warning').textContent=text; };
  const original = context.Bridge.call;
  context.Bridge.call = async (type,args) => {
    if (args?.quick==='tap') throw new Error('目标已删除');
    return original(type,args);
  };
  controller.pointers.set(14,{});
  await controller.enter({quick:'tap',target:'deleted'});
  assert.equal(controller.pointers.size,0);
  assert.equal(controller.sessionId,null);
  assert.equal(element('pad').inert,false);
  assert.match(element('warning').textContent,/目标已删除/);
});

test('reopening preview or connecting during an existing press never authorizes input', async () => {
  const { controller, state, element, calls } = fixture();
  await controller.preview();
  const action = element('control-action');
  action.fire('pointerdown');
  state.connectionChanged(3, '电脑', 'CONNECTED');
  await action.fire('click');
  await controller.enter({ paused: true });
  await controller.enter();
  assert.equal(controller.sessionId, null);
  assert.equal(action.dataset.task, 'start');
  const e = { pointerId: 4, keyboard: true };
  controller.down(e, { kind: 'key', id: 'k' }, element('k'));
  controller.up(e);
  assert.equal(calls.filter(([type]) => type.startsWith('pointer')).length, 0);
  assert.ok(calls.filter(([type]) => type === 'openController').every(([,p]) => p.preview && !p.connectionId));
  await action.fire('click');
  assert.equal(controller.sessionId, 71);
  controller.down(e, { kind: 'key', id: 'k' }, element('k'));
  controller.up(e);
  assert.deepEqual(calls.slice(-2).map(([name]) => name), ['pointerDown','pointerUp']);
  state.connectionChanged(4, '电脑', 'CONNECTED');
  assert.equal(controller.sessionId, null);
  assert.equal(controller.approvedConnection, 0);
  assert.equal(element('pad').inert, true);
  await controller.enter();
  assert.equal(controller.sessionId, null);
});

test('macro progress attaches stop to the current session and vanishes on disconnect', async () => {
  const { controller, state, calls, element } = fixture();
  state.connectionChanged(8, '电脑', 'CONNECTED');
  await controller.start(8);
  state.progress(2, 3);
  assert.match(element('control-state').textContent, /2 \/ 3/);
  await element('control-action').fire('click');
  assert.equal(calls.at(-1)[0], 'stopMacro');
  assert.equal(calls.at(-1)[1].sessionId, 71);
  state.connectionChanged(0, '', 'READY');
  assert.equal(state.macro, null);
  assert.match(element('control-state').textContent, /断开.*电脑/);
  assert.equal(element('control-action').dataset.task, 'connect');
});

test('discrete controls ignore repeats and pointer clicks, release on blur and allow assistive clicks', () => {
  const { element, bindControlActivation } = fixture();
  const key = element('key'), events = [];
  bindControlActivation(key, id => events.push(['down',id]), (id, cancel) => events.push(['up',id,cancel]));
  assert.equal(key.role, 'button');
  assert.equal(key.tabIndex, 0);
  key.fire('keydown', { key:'Enter' });
  key.fire('keydown', { key:'Enter', repeat:true });
  key.fire('blur');
  key.fire('keyup', { key:'Enter' });
  key.fire('click', { detail:1, pointerType:'touch' });
  key.fire('click', { detail:0 });
  key.fire('keydown', { key:' ' });
  key.fire('keyup', { key:' ' });
  const id = events[0][1];
  assert.deepEqual(events, [['down',id],['up',id,true],['down',id],['up',id,false],['down',id],['up',id,false]]);
});
