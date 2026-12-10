const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const choices = require('../../main/assets/web/key-choices.js');
const keys = ['WHEEL_UP','B','F12','ARROW_UP','CTRL','VOLUME_DOWN','NUM_1','A','1','ENTER',
  'MOUSE_LEFT','F2','RIGHT_SHIFT','MINUS','HOME','MUTE','F1','0','PRINT_SCREEN','UNKNOWN']
  .map(name => ({name,label:name.replaceAll('_',' ')}));
const grouped = choices.groups(keys);
const section = id => grouped.find(group => group.id === id).keys.map(key => key.name);
assert.deepEqual(section('letters'), ['A','B']);
assert.deepEqual(section('numbers'), ['0','1']);
assert.deepEqual(section('function'), ['F1','F2','F12','PRINT_SCREEN']);
assert.deepEqual(section('navigation'), ['ARROW_UP','HOME']);
assert.deepEqual(section('modifiers'), ['CTRL','RIGHT_SHIFT']);
assert.deepEqual(section('media'), ['MUTE','VOLUME_DOWN']);
assert.deepEqual(section('mouse'), ['MOUSE_LEFT','WHEEL_UP']);
assert.deepEqual(section('other'), ['UNKNOWN']);
assert.deepEqual(grouped.flatMap(group=>group.keys.map(key=>key.name)).sort(), keys.map(key=>key.name).sort());
assert.deepEqual(choices.groups([...keys].reverse()), grouped);
assert.deepEqual(choices.groups(keys,'arrow_up').flatMap(group=>group.keys.map(key=>key.name)), ['ARROW_UP']);
assert.deepEqual(choices.groups(keys,'音量').flatMap(group=>group.keys.map(key=>key.name)), ['MUTE','VOLUME_DOWN']);
assert.deepEqual(choices.groups(keys,'no match'), []);
assert.deepEqual(choices.groups(keys,'a').flatMap(group=>group.keys.map(key=>key.name)), ['A']);
assert.deepEqual(choices.groups(keys,'ａ').flatMap(group=>group.keys.map(key=>key.name)), ['A']);
assert.deepEqual(choices.exactMatches([{name:'SPACE',label:'Space'}],' ').map(key=>key.name), ['SPACE']);
assert.deepEqual(choices.exactMatches(keys,'回车').map(key=>key.name), ['ENTER']);
assert.deepEqual(choices.exactMatches(keys,'f12').map(key=>key.name), ['F12']);
assert.deepEqual(choices.exactMatches([{name:'NUM_ADD',label:'Num+'}],'+').map(key=>key.name), ['NUM_ADD']);
assert.equal(choices.shiftedAction('?'),'SHIFT+SLASH');
assert.deepEqual(choices.exactMatches(keys,'你好'), []);

// Verify labels before and after the native catalog loads, without starting the editor.
const context = {};
vm.createContext(context);
vm.runInContext(fs.readFileSync(require.resolve('../../main/assets/web/editor.js'),'utf8').split('const Editor =')[0] +
  '\nthis.picker = KeyPicker; this.slider = SliderView;', context);
for (const key of ['A','F1','F12']) assert.equal(context.slider.keySymbol(key),key);
context.picker.keys = [...keys,{name:'CAPS_LOCK',label:'Caps Lock'},{name:'NUM_ENTER',label:'Num Enter'}];
for (const [key,label] of [['A','A'],['F1','F1'],['CAPS_LOCK','Caps Lock'],['NUM_ENTER','Num Enter'],
  ['VOLUME_UP','+'],['VOLUME_DOWN','−'],['ARROW_LEFT','←'],['WHEEL_DOWN','↓'],['','—']]) {
  assert.equal(context.slider.keySymbol(key),label);
}
console.log('Key picker functional grouping, search, and slider label regressions passed');
