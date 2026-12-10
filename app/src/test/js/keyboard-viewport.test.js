const assert=require('node:assert/strict');
const {keyboardViewportGeometry:g}=require('../../main/assets/web/keyboard-viewport.js');
assert.deepEqual(g(800,300,{offsetTop:0,height:500}),{top:0,bottom:300});
assert.deepEqual(g(500,0,{offsetTop:0,height:500}),{top:0,bottom:0});
assert.deepEqual(g(800,300,{offsetTop:40,height:460}),{top:40,bottom:300});
assert.deepEqual(g(800,0,null),{top:0,bottom:0});
assert.deepEqual(g(300,500,null),{top:0,bottom:300});
console.log('5 keyboard viewport geometry regressions passed');
