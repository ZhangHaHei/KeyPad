const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname,'../../main/assets/web/control-dock.js'),'utf8');
let count=0;
async function test(name,fn) { await fn(); count++; console.log('PASS '+name); }
function fixture() {
  const elements=new Map(),log=[];
  const element=id=>{
    if (!elements.has(id)) elements.set(id,{id,hidden:false,disabled:false,textContent:'',dataset:{},value:'',tagName:'DIV',
      classList:{add(){},remove(){},toggle(){}},replaceChildren(){},focus(){},get offsetWidth(){return 400;}});
    return elements.get(id);
  };
  const c={console,Promise,Map,Set,module:{exports:{}},setTimeout:fn=>{fn();return 1;},clearTimeout(){},queueMicrotask,
    window:{matchMedia:()=>({matches:false})},document:{getElementById:element,querySelectorAll:()=>[]},
    Appearance:{settings:{enabled:false,animationsEnabled:false}},
    Controller:{suspend(){log.push('suspend');},async enter(){log.push('resume');return true;},async exit(){log.push('exit');}},
    Modal:{open(id){log.push('modal:'+id);},close(id){log.push('hide:'+id);},top(){return 'control-dock';},focusTop(){}},
    Bridge:{async call(method,args){log.push(method);if(method==='getControlLayouts')return {selected:'a',previous:null,items:[{id:'a'},{id:'b'}],orientation:'portrait'};return {};}}};
  vm.createContext(c);vm.runInContext(source,c);
  const {ControlDock:d,DockGesture:g}=c.module.exports;
  d.phase='controlling'; d.render=()=>log.push('render');
  return {d,g,c,element,log};
}
(async()=>{
  await test('handle confirms only taps and dominant directional drags',()=>{
    const {g}=fixture(); assert.equal(g.result(0,28,1),true);assert.equal(g.result(29,28,1),false);
    assert.equal(g.result(0,-30,1),false);assert.equal(g.result(0,-28,-1),true);
    assert.equal(g.result(0,11,1),false);assert.equal(g.result(6,8,1),true);
    assert.equal(g.result(0,0,1,false),false);assert.equal(g.result(0,30,1,false),true);

  });
  await test('open invalidates local input and requests native release before thumbnail reads',async()=>{
    const {d,log}=fixture();await d.open();
    assert.deepEqual(log,['suspend','pauseController','modal:control-dock','getControlLayouts','render']);assert.equal(d.phase,'open');
  });
  await test('late open response after exit cannot resurrect dock',async()=>{
    const {d,c,log}=fixture();let resolve;
    c.Bridge.call=method=>{log.push(method);return new Promise(r=>resolve=r);};
    const opening=d.open();d.reset();resolve({});await opening;
    assert.equal(d.phase,'exited');assert.equal(log.includes('render'),false);
  });
  await test('pause failure leaves management visible and canvas blocked',async()=>{
    const {d,c,element,log}=fixture();c.Bridge.call=async()=>{throw Error('transport lost');};await d.open();
    assert.equal(d.phase,'open');assert.equal(element('pad').inert,true);assert.match(element('dock-error').textContent,/transport lost/);
    assert.equal(log.includes('resume'),false);
  });
  await test('opening requests release before reads and never waits for a presentation timer',async()=>{
    const {d,c,log,element}=fixture();
    c.Appearance.settings.animationsEnabled=true;
    c.setTimeout=()=>{throw Error('unexpected animation delay');};
    await d.open();
    assert.equal(d.phase,'open');
    assert.equal(element('dock-actions').hidden,false);
    assert.equal(element('dock-loading').hidden,true);
    assert.deepEqual(log,['suspend','pauseController','modal:control-dock','getControlLayouts','render']);
  });
  await test('reset during layout read prevents delayed dock reopening',async()=>{
    const {d,c,log}=fixture();let finish;
    c.Bridge.call=async method=>method==='getControlLayouts'?new Promise(resolve=>{finish=resolve;}):{};
    const opening=d.open();
    await new Promise(resolve=>setImmediate(resolve));
    d.reset();finish({});await opening;
    assert.equal(d.phase,'exited');assert.equal(log.includes('render'),false);
    assert.equal(d.data,null);
  });
  await test('same layout closes without persisting or replacing previous history',async()=>{
    const {d,log}=fixture();await d.open();log.length=0;await d.select('a');
    assert.equal(log.includes('switchControlLayout'),false);assert.equal(d.phase,'controlling');assert.equal(log.at(-1),'hide:control-dock');
  });
  await test('successful target commits once before fresh controller and close',async()=>{
    const {d,log}=fixture();await d.open();log.length=0;await d.select('b');
    assert.deepEqual(log,['switchControlLayout','resume','hide:control-dock']);assert.equal(d.recent[0],'b');
  });
  await test('failed selection keeps existing canvas disabled and dock open',async()=>{
    const {d,c,element,log}=fixture();await d.open();c.Bridge.call=async()=>{throw Error('disk full');};log.length=0;
    await d.select('b');assert.equal(d.phase,'open');assert.equal(element('pad').inert,true);assert.match(element('dock-error').textContent,/disk full/);assert.equal(log.includes('resume'),false);
  });
  await test('invalid target and duplicate opening cannot issue extra native operations',async()=>{
    const {d,log}=fixture();await d.open();log.length=0;await d.open();await d.select('deleted');assert.deepEqual(log,[]);
  });
  await test('closing consumes input until independent timer and native resume complete',async()=>{
    const {d,c,log}=fixture();await d.open();let timer,finish;
    c.setTimeout=fn=>{timer=fn;};c.Controller.enter=()=>new Promise(r=>finish=r);
    const closing=d.close();assert.equal(d.phase,'closing');assert.equal(log.includes('hide:control-dock'),false);
    await d.select('b');timer();await new Promise(resolve=>setImmediate(resolve));assert.equal(log.includes('hide:control-dock'),false);
    finish(true);await closing;assert.equal(d.phase,'controlling');assert.equal(log.at(-1),'hide:control-dock');
  });
  await test('rotation while open releases first and reloads paused orientation',async()=>{
    const {d,c,log}=fixture();await d.open();let options;c.Controller.enter=async value=>{options=value;return true;};log.length=0;
    await d.rotate();assert.equal(options.paused,true);assert.deepEqual(log,['suspend','pauseController','getControlLayouts','render']);assert.equal(d.phase,'open');
  });
  await test('closing settings returns to open dock without resuming input',async()=>{
    const {d,c,log}=fixture();await d.open();log.length=0;
    c.Settings={async open(){log.push('settings');}};
    await d.manage('settings');assert.equal(d.phase,'management');d.settingsClosed();
    assert.equal(d.phase,'open');assert.deepEqual(log,['settings','render']);
  });
  await test('editor return reloads saved controls paused before reopening dock',async()=>{
    const {d,c,log}=fixture();let paused;
    c.Controller.enter=async options=>{paused=options.paused;log.push('reload');return true;};
    await d.returnFromEditor();assert.equal(paused,true);assert.equal(d.phase,'open');
    assert.deepEqual(log,['reload','suspend','pauseController','modal:control-dock','getControlLayouts','render']);
  });
  console.log(count+' control dock regressions passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
