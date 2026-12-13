const assert = require('node:assert/strict');
const TouchpadInteraction = require('../../main/assets/web/touchpad.js');
let passed = 0;
function test(name, run) { run(); passed++; console.log('PASS',name); }
function setup(config={}) {
  let time=0,held=false,nextTimer=0;
  const moves=[],taps=[],actions=[],drag=[],timers=new Map();
  const pad=TouchpadInteraction({config,now:()=>time,leftHeld:()=>held,
    setTimeout:(fn,delay)=>{timers.set(++nextTimer,{fn,at:time+delay});return nextTimer;},clearTimeout:id=>timers.delete(id),
    onMove:(...args)=>moves.push(args),onTap:key=>taps.push(key),onAction:(...args)=>actions.push(args),
    onDragStart:id=>{held=true;drag.push(['down',id]);},onDragEnd:id=>{held=false;drag.push(['up',id]);}});
  return {pad,moves,taps,actions,drag,timers,hold:value=>{held=value;},advance(n){
    time+=n;
    for(const [id,task] of [...timers]) if(task.at<=time){timers.delete(id);task.fn();}
  }};
}
test('one stationary finger holds left after 500ms and releases only at its own lift',()=>{
  const t=setup({longPressToDrag:true});t.pad.down(1,0,0);t.advance(499);assert.equal(t.drag.length,0);
  t.advance(1);assert.deepEqual(t.drag,[['down',1]]);t.pad.move(1,.5,0);assert.deepEqual(t.moves,[[1.25,0,0]]);
  t.pad.up(1,.5,0);assert.deepEqual(t.drag,[['down',1],['up',1]]);assert.equal(t.taps.length,0);
});
test('short taps and double clicks stay immediate and never start a late hold',()=>{
  const t=setup({longPressToDrag:true});
  for(const id of [1,2]) {t.pad.down(id,0,0);t.advance(40);t.pad.up(id,0,0);}
  assert.deepEqual(t.taps,['left','left']);t.advance(1000);assert.equal(t.drag.length,0);assert.equal(t.timers.size,0);
});
test('early movement cancels the hold candidate and moves the cursor normally',()=>{
  const t=setup({longPressToDrag:true});t.pad.down(1,0,0);t.advance(200);t.pad.move(1,4,0);
  t.advance(600);t.pad.up(1,4,0);assert.deepEqual(t.moves,[[10,0,0]]);assert.equal(t.drag.length,0);assert.equal(t.taps.length,0);
});
test('long press is independent of tap-to-click and respects its own switch and external holds',()=>{
  const t=setup({longPressToDrag:true,tapToClick:false});t.pad.down(1,0,0);t.advance(500);assert.equal(t.drag.length,1);t.pad.up(1,0,0);
  for(const config of [{longPressToDrag:false},{longPressToDrag:true}]) {
    const other=setup(config);if(config.longPressToDrag)other.hold(true);
    other.pad.down(1,0,0);other.advance(800);other.pad.up(1,0,0);assert.equal(other.drag.length,0);
  }
});
test('a second finger cancels the pending timer and cannot arm it again on the remaining finger',()=>{
  const t=setup({longPressToDrag:true});t.pad.down(1,0,0);t.advance(250);t.pad.down(2,20,0);t.advance(600);
  t.pad.up(2,20,0);t.advance(600);assert.equal(t.drag.length,0);t.pad.up(1,0,0);assert.equal(t.taps.length,0);
});
test('cancellation clears pending and active holds and repeated cleanup releases exactly once',()=>{
  const t=setup({longPressToDrag:true});t.pad.down(1,0,0);t.pad.cancel();t.advance(600);assert.equal(t.drag.length,0);
  t.pad.down(2,0,0);t.advance(500);t.pad.cancel();t.pad.cancel();assert.deepEqual(t.drag,[['down',2],['up',2]]);
});
test('already queued timer callbacks cannot start a drag after cancellation',()=>{
  const t=setup({longPressToDrag:true});t.pad.down(1,0,0);const callback=[...t.timers.values()][0].fn;
  t.pad.cancel();callback();assert.equal(t.drag.length,0);
});
test('small stationary jitter reanchors the hold without a cursor jump',()=>{
  const t=setup({longPressToDrag:true});t.pad.down(1,0,0);t.pad.move(1,2,0);t.advance(500);
  assert.equal(t.moves.length,0);t.pad.move(1,3,0);assert.deepEqual(t.moves,[[2.5,0,0]]);t.pad.up(1,3,0);
});
test('an extra finger cancels an active synthetic hold and does not scroll or tap',()=>{
  const t=setup({longPressToDrag:true});t.pad.down(1,0,0);t.advance(500);t.pad.down(2,20,0);
  t.pad.move(2,20,100);t.pad.up(2,20,100);t.pad.up(1,0,0);
  assert.deepEqual(t.drag,[['down',1],['up',1]]);assert.equal(t.moves.length,0);assert.equal(t.taps.length,0);
});
test('horizontal scrolling locks its axis, follows natural direction and never moves cursor',()=>{
  for(const natural of [true,false]) {
    const t=setup({naturalScroll:natural});t.pad.down(1,0,0);t.pad.down(2,0,30);
    t.pad.move(1,32,0);t.pad.move(2,32,30);
    assert.equal(t.moves.reduce((s,m)=>s+(m[3]||0),0),natural?-2:2);
    assert.ok(t.moves.every(m=>m[0]===0&&m[1]===0&&m[2]===0));
    t.pad.move(1,32,50);t.pad.move(2,32,80);assert.ok(t.moves.every(m=>!m[2]));
    t.pad.up(1,32,50);t.pad.up(2,32,80);assert.equal(t.taps.length,0);
  }
});
test('disabling horizontal scrolling ignores a horizontal gesture without converting it to vertical',()=>{
  const t=setup({horizontalScroll:false});t.pad.down(1,0,0);t.pad.down(2,0,30);
  t.pad.move(1,40,0);t.pad.move(2,40,30);t.pad.up(1,40,0);t.pad.up(2,40,30);
  assert.equal(t.moves.length,0);assert.equal(t.taps.length,0);
});
test('pinch locks independently of scroll and emits configurable expansion/contraction bindings',()=>{
  const t=setup({pinchEnabled:true});t.pad.down(1,-30,0);t.pad.down(2,30,0);
  t.pad.move(1,-54,0);t.pad.move(2,54,0);
  assert.ok(t.actions.some(a=>a[0]==='pinchOut'));assert.equal(t.moves.length,0);
  t.pad.move(1,-20,0);t.pad.move(2,20,0);assert.ok(t.actions.some(a=>a[0]==='pinchIn'));
  t.pad.up(1,-20,0);t.pad.up(2,20,0);assert.equal(t.taps.length,0);
});
test('discrete pinch commands run at most once until both fingers lift',()=>{
  const t=setup({pinchEnabled:true,pinchOut:'ALT+TAB',pinchIn:'WIN+D'});
  for(let i=0;i<2;i++) {
    t.pad.down(1,-30,0);t.pad.down(2,30,0);
    for (const x of [60,100,130,45,20]) { t.pad.move(1,-x,0);t.pad.move(2,x,0); }
    t.pad.up(1,-20,0);t.pad.up(2,20,0);
  }
  assert.deepEqual(t.actions,[['pinchOut',1],['pinchOut',1]]);
});
test('a wheel pinch retains proportional steps',()=>{
  const t=setup({pinchEnabled:true,pinchOut:'CTRL+WHEEL_UP'});
  t.pad.down(1,-30,0);t.pad.down(2,30,0);
  t.pad.move(1,-80,0);t.pad.move(2,80,0);
  assert.ok(t.actions.some(([key,count])=>key==='pinchOut' && count>1));
});
test('ordinary two-finger translation is scroll even when pinch is enabled',()=>{
  const t=setup({pinchEnabled:true});t.pad.down(1,0,0);t.pad.down(2,30,0);
  t.pad.move(1,0,32);t.pad.move(2,30,32);
  assert.ok(t.moves.some(m=>m[2]));assert.equal(t.actions.length,0);
});
test('sequential horizontal contacts cannot turn parallel movement into alternating zoom actions',()=>{
  const t=setup({pinchEnabled:true});t.pad.down(1,-15,0);t.pad.down(2,15,0);t.advance(40);
  for(const dx of [14,28,44]) {t.pad.move(1,-15+dx,0);t.advance(.2);t.pad.move(2,15+dx,0);t.advance(35);}
  assert.ok(t.moves.some(m=>m[3]));assert.equal(t.actions.length,0);
});
test('a stationary second finger can still participate in a deliberate pinch',()=>{
  const t=setup({pinchEnabled:true});t.pad.down(1,-30,0);t.pad.down(2,30,0);
  t.pad.move(1,-45,0);assert.equal(t.actions.length,0);t.advance(21);t.pad.move(1,-60,0);
  assert.ok(t.actions.some(a=>a[0]==='pinchOut'));
});
test('pinch disabled leaves expansion unbound and cannot emit zoom actions',()=>{
  const t=setup();t.pad.down(1,-30,0);t.pad.down(2,30,0);t.pad.move(1,-60,0);t.pad.move(2,60,0);
  assert.equal(t.actions.length,0);
});
test('acceleration preserves low-speed gain, increases fast gain, and is off by default',()=>{
  function run(enabled,elapsed) {const t=setup({pointerAcceleration:enabled});t.pad.down(1,0,0);t.advance(elapsed);t.pad.move(1,10,0);return t.moves[0][0];}
  assert.equal(run(true,40),25);assert.ok(run(true,4)>25);assert.equal(run(false,4),25);
});
test('legacy three-finger mappings cannot trigger and additional contacts cancel until all lift',()=>{
  const t=setup({threeFinger:{right:'ALT+TAB'},longPressToDrag:true,pinchEnabled:true});
  t.pad.down(1,0,0);t.pad.down(2,20,0);t.pad.down(3,40,0);
  t.pad.move(1,40,0);t.pad.move(2,60,0);t.pad.move(3,80,0);
  t.pad.up(1,40,0);t.pad.up(2,60,0);t.pad.move(3,100,0);t.advance(600);t.pad.up(3,100,0);
  assert.equal(t.actions.length,0);assert.equal(t.moves.length,0);assert.equal(t.taps.length,0);assert.equal(t.drag.length,0);
  t.pad.down(4,0,0);t.advance(40);t.pad.up(4,0,0);assert.deepEqual(t.taps,['left']);
});
console.log(`${passed} touchpad advanced regressions passed`);
