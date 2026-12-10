const assert = require('node:assert/strict');
const TouchpadInteraction = require('../../main/assets/web/touchpad.js');
let passed = 0;
function test(name, run) { run(); passed++; console.log('PASS', name); }
function setup(config = {}) {
  let time = 0, left = false;
  const moves = [], taps = [], states = [];
  const pad = TouchpadInteraction({ config, now: () => time, leftHeld: () => left,
    onMove: (...args) => moves.push(args), onTap: key => taps.push(key), onState: s => states.push(s) });
  return { pad, moves, taps, states, advance: n => { time += n; }, hold: value => { left = value; } };
}
test('tap emits once on release and two taps are immediate independent clicks', () => {
  const t = setup(); t.pad.down(1,10,10); assert.equal(t.taps.length,0);
  t.advance(80); t.pad.up(1,10,10); assert.deepEqual(t.taps,['left']);
  t.advance(20); t.pad.down(2,10,10); t.advance(40); t.pad.up(2,10,10);
  assert.deepEqual(t.taps,['left','left']);
});
test('moving includes initial threshold distance and never clicks', () => {
  const t=setup(); t.pad.down(1,10,10); t.pad.move(1,12,10); assert.equal(t.moves.length,0);
  t.pad.move(1,20,12); t.pad.move(1,21,14); t.pad.up(1,21,14);
  assert.equal(t.moves.reduce((x,m)=>x+m[0],0),27.5); assert.equal(t.taps.length,0);
});
test('slow samples preserve fractional motion for the native accumulator', () => {
  const t=setup({pointerSensitivity:.5}); t.pad.down(1,0,0); t.pad.move(1,9,0);
  t.pad.move(1,9.5,0); assert.deepEqual(t.moves.at(-1),[.25,0,0]);
});
test('two finger tap waits for both releases and emits right only', () => {
  const t=setup(); t.pad.down(1,10,10); t.advance(40); t.pad.down(2,30,10);
  t.pad.up(1,10,10); assert.equal(t.taps.length,0); t.pad.up(2,30,10);
  assert.deepEqual(t.taps,['right']); assert.equal(t.moves.length,0);
});
test('late second finger, long hold and moved fingers cannot right click', () => {
  for(const mode of ['late','hold','move']) {
    const t=setup(); t.pad.down(1,0,0); t.advance(mode==='late'?150:10); t.pad.down(2,20,0);
    if(mode==='hold') t.advance(230); if(mode==='move') t.pad.move(2,40,0);
    t.pad.up(1,0,0); t.pad.up(2,mode==='move'?40:20,0); assert.equal(t.taps.length,0);
  }
});
test('two finger scroll resets baseline and reports no cursor motion', () => {
  const t=setup(); t.pad.down(1,0,0); t.pad.move(1,20,0); t.pad.down(2,50,200);
  t.moves.length=0; t.pad.move(1,20,32); t.pad.move(2,50,232);
  assert.equal(t.moves.reduce((sum,m)=>sum+m[2],0),2);
  assert.ok(t.moves.every(m=>m[0]===0&&m[1]===0));
  t.pad.up(2,50,232); t.pad.move(1,21,32);
  assert.deepEqual(t.moves.at(-1),[2.5,0,0]); t.pad.up(1,21,32); assert.equal(t.taps.length,0);
});
test('natural scroll reverses sign and signed remainder cancels', () => {
  const t=setup({naturalScroll:false}); t.pad.down(1,0,0); t.pad.down(2,20,0);
  t.pad.move(1,0,24); t.pad.move(2,20,24); assert.deepEqual(t.moves,[[0,0,-1]]);
  t.pad.move(1,0,8); t.pad.move(2,20,8); assert.equal(t.moves.length,1);
});
test('third finger cancels until every finger is lifted', () => {
  const t=setup(); t.pad.down(1,0,0); t.pad.down(2,10,0); t.pad.down(3,20,0);
  t.pad.up(3,20,0); t.pad.up(2,10,0); t.pad.move(1,100,100); t.pad.up(1,100,100);
  assert.equal(t.moves.length,0); assert.equal(t.taps.length,0);
  t.pad.down(4,0,0); t.pad.up(4,0,0); assert.deepEqual(t.taps,['left']);
});
test('cancel suppresses all subsequent clicks and movement until lift', () => {
  const t=setup(); t.pad.down(1,0,0); t.pad.down(2,20,0); t.pad.up(1,0,0,true);
  t.pad.move(2,200,200); t.pad.up(2,200,200); assert.equal(t.moves.length,0); assert.equal(t.taps.length,0);
});
test('held left permits single finger drag and suppresses tap and two finger actions', () => {
  const t=setup(); t.hold(true); t.pad.down(1,0,0); t.pad.move(1,20,0);
  assert.deepEqual(t.moves,[[50,0,0]]); t.pad.up(1,20,0); assert.equal(t.taps.length,0);
  t.pad.down(2,0,0); t.pad.down(3,20,0); t.pad.move(2,0,100); t.pad.up(2,0,100); t.pad.up(3,20,0);
  assert.equal(t.moves.length,1); assert.equal(t.taps.length,0);
});
test('config switches disable taps, and cancel forgets old contacts', () => {
  const t=setup({tapToClick:false,twoFingerRightClick:false});
  t.pad.down(1,0,0); t.pad.up(1,0,0); t.pad.down(2,0,0); t.pad.down(3,20,0);
  t.pad.up(2,0,0); t.pad.up(3,20,0); assert.equal(t.taps.length,0);
  t.pad.down(4,0,0); t.pad.cancel(); t.pad.move(4,100,100); assert.equal(t.moves.length,0);
});
test('final up position is processed once and a new contact cannot jump', () => {
  const t=setup(); t.pad.down(1,0,0); t.pad.up(1,10,0); assert.deepEqual(t.moves,[[25,0,0]]);
  t.pad.down(2,300,200); assert.equal(t.moves.length,1); t.pad.up(2,300,200);
});
test('precision motion starts after 3px without waiting for the old 8px threshold', () => {
  const t=setup(); t.pad.down(1,0,0); t.pad.move(1,3,0); assert.equal(t.moves.length,0);
  t.pad.move(1,3.2,0); assert.deepEqual(t.moves,[[8,0,0]]);
  t.pad.up(1,3.2,0); assert.equal(t.taps.length,0);
});
test('held-button drag sends subpixel motion immediately without a second dead zone', () => {
  const t=setup({pointerSensitivity:.5}); t.hold(true); t.pad.down(1,0,0);
  t.pad.move(1,.5,0); assert.deepEqual(t.moves,[[.25,0,0]]);
  t.pad.up(1,.5,0); assert.equal(t.taps.length,0);
});
test('two-finger tap keeps its tolerance after the first finger is lifted', () => {
  const t=setup(); t.pad.down(1,0,0); t.pad.down(2,20,0); t.pad.up(1,0,0);
  t.pad.move(2,24,0); t.pad.up(2,24,0);
  assert.deepEqual(t.taps,['right']); assert.equal(t.moves.length,0);
});
console.log(`${passed} touchpad gesture regressions passed`);
