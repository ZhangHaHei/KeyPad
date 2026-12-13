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
        addEventListener(name, listener) { listeners[name] = listener; },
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
  return { controller: Controller, state: ControlState, element, calls, bindControlActivation };
}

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
