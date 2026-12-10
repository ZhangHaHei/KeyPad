const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const app=fs.readFileSync(path.join(__dirname,'../../main/assets/web/app.js'),'utf8');
const source=app.slice(app.indexOf('window.KeyPadNavigation = {'),app.indexOf('const stateLabels ='));
function fixture(top=null){
  const log=[];
  const context={window:{},document:{getElementById:id=>({hidden:id!=='controller'})},
    Modal:{top:()=>top,close:id=>log.push('modal:'+id)},
    Controller:{exit:async()=>log.push('home'),suspend(){}},
    ControlDock:{close:async()=>log.push('dock-close'),open:async()=>log.push('dock-open')},
    closeConnection:()=>log.push('connection-close')};
  vm.createContext(context);vm.runInContext(source,context);
  return {nav:context.window.KeyPadNavigation,log};
}
(async()=>{
  let f=fixture();assert.equal(await f.nav.handleBack(),true);assert.deepEqual(f.log,['home']);
  f=fixture('control-dock');await f.nav.handleBack();assert.deepEqual(f.log,['dock-close']);
  f=fixture('settings-sheet');await f.nav.handleBack();assert.deepEqual(f.log,['modal:settings-sheet']);
  console.log('3 dock navigation regressions passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
