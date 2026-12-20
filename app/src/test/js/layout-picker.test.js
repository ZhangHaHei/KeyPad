const assert = require('node:assert/strict');
const test = require('node:test');
const vm = require('node:vm');
const fs = require('node:fs');
const source = fs.readFileSync(require.resolve('../../main/assets/web/layout-picker.js'),'utf8');

function fixture() {
  const events = [];
  const dock = {phase:'controlling', revision:0, recent:[], layoutItems:[{id:'a'}, {id:'b'}],
    cancelSnapAnimation(){}, handleGesture:{cancelTap(){}}, handleMessage(){events.push('error');}};
  let finishPause;
  const paused = new Promise(resolve=>{finishPause=resolve;});
  const context = {
    ControlDock:dock, Layouts:{entries:items=>items},
    Controller:{layoutId:'a',suspend(){events.push('suspend')},async enter(){events.push('resume');return true;}},
    Bridge:{async call(method,args){
      events.push(method);
      if(method==='pauseController')return paused;
      assert.equal(args.layoutId,'b');
    }},
    Modal:{open(){events.push('show')},top:()=>'layout-picker',close(){events.push('hide')}},
    QuickSwitch:{present(){events.push('feedback')}}, clearInterval,
  };
  const picker = vm.runInNewContext(source+'\nLayoutPicker',context);
  Object.assign(picker,{list:{classList:{toggle(){}}},render(){},position(){},capture(){}});
  picker.open(1,10,10);
  return {picker,dock,events,finishPause,context};
}

test('picker blocks input before showing and serializes a fast selection behind native pause',async()=>{
  const {picker,events,finishPause,dock}=fixture();
  const done=picker.close('b');
  await picker.close('b');
  assert.deepEqual(events,['suspend','pauseController','show']);
  finishPause();await done;
  assert.deepEqual(events.slice(3),['switchControlLayout','resume','hide','feedback']);
  assert.equal(dock.phase,'controlling');
});
test('cancel and selecting the current row never write history',async()=>{
  for(const target of [null,'a']){
    const {picker,events,finishPause}=fixture();
    finishPause();await picker.close(target);
    assert.deepEqual(events,['suspend','pauseController','show','resume','hide']);
  }
});
test('an invalidated picker cannot switch layouts or reopen control',async()=>{
  const {picker,dock,events,finishPause}=fixture();
  const done=picker.close('b');
  ++dock.revision;dock.phase='exited';
  finishPause();await done;
  assert.deepEqual(events,['suspend','pauseController','show']);
});
test('a failed switch resumes the old selection and reports without a success hint',async()=>{
  const {picker,context,events,finishPause,dock}=fixture();
  context.Bridge.call=async()=>{throw Error('unavailable')};
  finishPause();await picker.close('b');
  assert.deepEqual(events.slice(3),['resume','hide','error']);
  assert.equal(dock.recent.length,0);
});
