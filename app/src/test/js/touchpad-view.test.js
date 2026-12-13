const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const TouchpadInteraction = require('../../main/assets/web/touchpad.js');

class Element {
  constructor() {
    this.listeners = {}; this.dataset = {}; this.childNodes = []; this.clientLeft = this.clientTop = 0;
    const classes = new Set();
    this.classList = { add: n => classes.add(n), remove: n => classes.delete(n), contains: n => classes.has(n),
      toggle(n, on) { if (on) classes.add(n); else classes.delete(n); } };
  }
  addEventListener(type, listener) { this.listeners[type] = listener; }
  setAttribute() {}
  removeAttribute(name) { if (name === 'data-scroll') delete this.dataset.scroll; }
  setPointerCapture() {}
  getBoundingClientRect() { return { left: 0, top: 0 }; }
  replaceChildren(...children) { this.childNodes = children; }
  cloneNode() { const copy = new Element(); copy.childNodes = [...this.childNodes]; return copy; }
  fire(type, id = 1, x = 0, y = 0) {
    this.listeners[type]?.({ type, pointerId: id, clientX: x, clientY: y, button: 0, preventDefault() {}, stopPropagation() {} });
  }
}
function setup(config = {}, sessionId = 7) {
  const el = new Element(), surface = new Element(), svg = new Element(), left = new Element(), right = new Element();
  left.dataset.mouseButton = 'left'; right.dataset.mouseButton = 'right';
  el.querySelector = selector => selector === '.touchpad-surface' ? surface : svg;
  el.querySelectorAll = () => [left, right];
  const requests = [], moves = [], timers = new Map(); let nextTimer = 0, rejectAction = '', clock = 0;
  const context = { TouchpadInteraction: options => TouchpadInteraction({ ...options, now: () => clock, setTimeout: (fn,delay) => context.setTimeout(fn,delay), clearTimeout: id => context.clearTimeout(id) }), document: { documentElement: new Element() },
    performance: { now: () => clock },
    setTimeout(fn,delay) { timers.set(++nextTimer, {fn,at:clock+delay}); return nextTimer; }, clearTimeout(id) { timers.delete(id); },
    Bridge: { call(type, args) {
      requests.push({ ...args });
      if (args.action === rejectAction) return Promise.reject(new Error('bridge failed'));
      if (args.action === 'move') return new Promise(resolve => moves.push(resolve));
      return Promise.resolve({ result: 'ACCEPTED' });
    } },
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(require.resolve('../../main/assets/web/control-state.js'), 'utf8'), context);
  vm.runInContext(fs.readFileSync(require.resolve('../../main/assets/web/touchpad-view.js'), 'utf8') + '\nglobalThis.view = TouchpadView;', context);
  let pad;
  const controller = { sessionId, localMouseButtons: () => pad?.buttons || 0, updateMouseVisuals: () => pad?.sync() };
  pad = context.view.attach(el, { id: 'pad', touchpad: { showTouchTrace: false, ...config } }, controller);
  return { el, surface, left, right, pad, requests, moves, timers,
    tick(ms = 8) { clock += ms; for (const [id,task] of [...timers]) if(task.at<=clock) {timers.delete(id);task.fn();} },
    reject(action) { rejectAction = action; } };
}
const settle = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
let passed = 0;
async function test(name, run) { await run(); passed++; console.log('PASS', name); }
(async () => {
  await test('a preview simulates buttons and drag locally without contacting the input bridge', async () => {
    const t = setup({longPressToDrag:true}, null);
    t.left.fire('pointerdown', 2);
    assert.equal(t.pad.buttons, 1);
    t.left.fire('pointerup', 2);
    t.surface.fire('pointerdown', 1);
    t.tick(500);
    assert.equal(t.pad.buttons, 1);
    t.surface.fire('pointermove', 1, 30);
    t.tick();
    t.surface.fire('pointerup', 1, 30);
    await settle();
    t.pad.destroy();
    assert.equal(t.pad.buttons, 0);
    assert.equal(t.requests.length, 0);
  });
  await test('long press holds after the timer and cancellation releases its own pointer once', async () => {
    const t = setup({longPressToDrag:true});
    t.surface.fire('pointerdown',1); t.tick(499); assert.equal(t.pad.buttons,0);
    t.tick(1); assert.equal(t.pad.buttons,1);
    assert.equal(t.requests.filter(r=>r.action==='dragDown').length,1);
    t.surface.fire('pointermove',1,1); assert.equal(t.pad.buttons,1);
    t.surface.fire('pointercancel',1,1); t.surface.fire('lostpointercapture',1,1);
    assert.equal(t.pad.buttons,0); assert.equal(t.requests.filter(r=>r.action==='up').length,1); t.pad.destroy();
  });
  await test('destroy clears the pending long-press timer before it can reach native input', async () => {
    const t = setup({longPressToDrag:true});t.surface.fire('pointerdown',1);t.pad.destroy();t.tick(600);
    assert.equal(t.requests.filter(r=>r.action==='dragDown').length,0);assert.equal(t.pad.buttons,0);
  });
  await test('first motion sends immediately and later samples wait only for the report interval', async () => {
    const t = setup(); t.surface.fire('pointerdown'); t.surface.fire('pointermove', 1, 4);
    assert.equal(t.moves.length, 1); assert.equal(t.timers.size, 0);
    t.moves[0]({ result: 'ACCEPTED' }); await settle();
    t.surface.fire('pointermove', 1, 5); assert.equal(t.moves.length, 1); assert.equal(t.timers.size, 1);
    t.surface.fire('pointermove', 1, 6); assert.equal(t.timers.size, 1);
    t.tick(); assert.equal(t.moves.length, 2); t.pad.destroy();
  });
  await test('motion is bounded and only one bridge movement request is in flight', async () => {
    const t = setup(); t.surface.fire('pointerdown'); t.surface.fire('pointermove', 1, 20); t.tick();
    for (let x = 40; x < 20000; x += 20) t.surface.fire('pointermove', 1, x);
    t.tick(); assert.equal(t.moves.length, 1);
    t.moves[0]({ result: 'ACCEPTED' }); await settle(); t.tick();
    assert.equal(t.moves.length, 2); assert.equal(t.requests.filter(r => r.action === 'move')[1].dx, 4096);
    t.pad.destroy();
  });
  await test('releasing a button while a move is in flight discards stale pending movement', async () => {
    const t = setup(); t.left.fire('pointerdown', 2); t.surface.fire('pointerdown', 1);
    t.surface.fire('pointermove', 1, 20); t.tick(); t.surface.fire('pointermove', 1, 40);
    t.left.fire('pointerup', 2); assert.equal(t.requests.at(-1).action, 'up');
    t.moves[0]({ result: 'ACCEPTED' }); await settle(); t.tick();
    assert.equal(t.moves.length, 1); assert.equal(t.pad.buttons, 0); t.pad.destroy();
  });
  await test('ending a gesture drops unsent backlog and cannot replay it on a later contact', async () => {
    const t = setup(); t.surface.fire('pointerdown'); t.surface.fire('pointermove', 1, 20); t.tick();
    t.surface.fire('pointermove', 1, 40); t.surface.fire('pointerup', 1, 40);
    assert.equal(t.requests.at(-1).action, 'end');
    t.moves[0]({ result: 'ACCEPTED' }); await settle(); t.tick();
    assert.equal(t.moves.length, 1); t.surface.fire('pointerdown', 3, 100); t.tick();
    assert.equal(t.moves.length, 1); t.pad.destroy();
  });
  await test('lost capture releases an independent button once and clears its pressed appearance', async () => {
    const t = setup(); t.right.fire('pointerdown', 2);
    assert.equal(t.pad.buttons, 2); assert.ok(t.right.classList.contains('mouse-down'));
    t.right.fire('pointercancel', 2); t.right.fire('lostpointercapture', 2);
    assert.equal(t.requests.filter(r => r.action === 'up').length, 1);
    assert.equal(t.pad.buttons, 0); assert.ok(!t.right.classList.contains('mouse-down')); t.pad.destroy();
  });
  await test('scroll direction feedback clears when two fingers become one', async () => {
    const t = setup(); t.surface.fire('pointerdown', 1); t.surface.fire('pointerdown', 2, 20);
    t.surface.fire('pointermove', 1, 0, 40); t.surface.fire('pointermove', 2, 20, 40);
    assert.equal(t.el.dataset.scroll, 'up');
    t.surface.fire('pointerup', 2, 20, 40);
    assert.equal(t.el.dataset.scroll, undefined); t.pad.destroy();
  });
  await test('bridge failure cancels motion and releases held sources without a recursive failure loop', async () => {
    const t = setup(); t.left.fire('pointerdown', 2); await settle(); t.reject('move');
    t.surface.fire('pointerdown'); t.surface.fire('pointermove', 1, 20); t.tick(); await settle();
    assert.equal(t.pad.buttons, 0); assert.equal(t.requests.filter(r => r.action === 'up').length, 1);
    assert.ok(t.requests.length < 8); t.pad.destroy();
  });
  await test('destroy during a held drag releases sources and late responses cannot resume input', async () => {
    const t = setup(); t.left.fire('pointerdown', 2); t.surface.fire('pointerdown');
    t.surface.fire('pointermove', 1, 20); t.tick(); t.surface.fire('pointermove', 1, 40);
    t.pad.destroy(); t.pad.destroy(); assert.equal(t.requests.filter(r => r.action === 'up').length, 1);
    t.moves[0]({ result: 'ACCEPTED' }); await settle(); t.tick();
    assert.equal(t.moves.length, 1); assert.equal(t.pad.buttons, 0);
  });
  console.log(`${passed} touchpad transport regressions passed`);
})().catch(error => { console.error(error); process.exitCode = 1; });
